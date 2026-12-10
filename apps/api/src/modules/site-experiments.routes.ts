/**
 * A/B tests on a tracked website. Managers create and run them; anyone who can read the site's data sees the results.
 * The script gets running tests inline in a.js?k=<key> and through /api/collect/config (see activeExperiments) and
 * tags the page views of the page under test with `<experimentId>:<variant>`, or, when the page view went out before
 * it knew, sends an "ab_view" event with the tag; a conversion is the test's goal reached by that visitor after they
 * first saw the page.
 */
import { audit } from "@ashniva/core";
import { prisma, Prisma, type SiteExperiment, type SiteProperty } from "@ashniva/db";
import {
  EXPERIMENT_EVENT_GOAL_LABELS,
  EXPERIMENT_VARIANT_KEYS,
  EXPERIMENTS_PER_SITE_MAX,
  createExperimentSchema,
  experimentResults,
  experimentVerdict,
  experimentWinnerSchema,
  updateExperimentSchema,
  type ExperimentStatus,
  type ExperimentVariantDTO,
  type ExperimentVariantInput,
  type ExperimentVariantKey,
  type SiteExperimentDTO,
  type SiteGoal,
  type TrackerExperiment,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { landingAddressMap } from "../lib/landing";
import { requirePermission } from "../middleware/auth";

export const siteExperimentsRouter = Router({ mergeParams: true });

const n = (v: unknown) => Number(v ?? 0);
const pageLike = (s: string) => (s === "/" ? "/" : `${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
const normPath = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

// ───────── What the script is served ─────────

const served = new Map<string, { list: TrackerExperiment[]; expires: number }>();

/** Running tests of a site, in the script's compact shape. Cached for 30 seconds, and dropped at once when a test changes. */
export async function activeExperiments(propertyId: string): Promise<TrackerExperiment[]> {
  const hit = served.get(propertyId);
  if (hit && hit.expires > Date.now()) return hit.list;
  const rows = await prisma.siteExperiment.findMany({ where: { propertyId, status: "running" }, orderBy: { createdAt: "asc" }, take: EXPERIMENTS_PER_SITE_MAX });
  // Landing pages: a test of /p/<site>/<page> runs on the workspace's verified custom domains too.
  const property = rows.length ? await prisma.siteProperty.findUnique({ where: { id: propertyId }, select: { workspaceId: true } }) : null;
  const addresses = property ? await landingAddressMap(property.workspaceId) : null;
  const list: TrackerExperiment[] = rows.map((x) => {
    const aliases = addresses?.aliases(x.path) ?? [];
    return {
      id: x.id,
      p: x.path,
      ...(aliases.length ? { a: aliases } : {}),
      v: variantsOf(x).map((v) => {
        const ra = aliases.length && v.redirect ? addresses!.redirect(v.redirect) : null;
        return {
          k: v.key,
          w: v.weight,
          ...(v.redirect ? { r: v.redirect } : {}),
          ...(ra ? { ra } : {}),
          ...(v.changes.length ? { c: v.changes.map((c) => ({ s: c.selector, k: c.kind, v: c.value })) } : {}),
        };
      }),
    };
  });
  if (served.size > 2000) served.clear();
  served.set(propertyId, { list, expires: Date.now() + 30_000 });
  return list;
}

const forget = (propertyId: string) => served.delete(propertyId);

// ───────── Helpers ─────────

async function propertyOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

async function experimentOf(req: Request, p: SiteProperty) {
  const x = await prisma.siteExperiment.findFirst({ where: { id: String(req.params.experimentId), propertyId: p.id } });
  if (!x) throw notFound("Test");
  return x;
}

const variantsOf = (x: SiteExperiment) => (x.variants as unknown as ExperimentVariantDTO[] | null) ?? [];
const goalsOf = (p: SiteProperty) => (p.goals as SiteGoal[] | null) ?? [];

function goalLabel(goal: string, p: SiteProperty) {
  if (goal.startsWith("goal:")) return goalsOf(p).find((g) => g.id === goal.slice(5))?.name ?? "A goal that was removed";
  return EXPERIMENT_EVENT_GOAL_LABELS[goal as keyof typeof EXPERIMENT_EVENT_GOAL_LABELS] ?? goal;
}

/** Same site only: a path, or a full address on the site's own domain or a subdomain. */
function checkRedirect(redirect: string, p: SiteProperty, path: string) {
  const own = p.domain.replace(/:\d+$/, "").toLowerCase();
  let url: URL;
  try {
    url = new URL(redirect, `https://${own}`);
  } catch {
    throw badRequest("That redirect address could not be read.");
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!/^https?:$/.test(url.protocol) || redirect.startsWith("//") || (host !== own && !host.endsWith(`.${own}`))) throw badRequest(`A variant can only send visitors to pages on ${own}.`);
  if ((host === own || url.hostname.toLowerCase() === `www.${own}`) && normPath(url.pathname) === normPath(path)) throw badRequest("A variant cannot send visitors to the page under test.");
}

function checkInput(p: SiteProperty, input: { path: string; goal: string; variants: ExperimentVariantInput[] }) {
  if (input.goal.startsWith("goal:") && !goalsOf(p).some((g) => g.id === input.goal.slice(5))) throw badRequest("That goal no longer exists. Pick another.");
  for (const v of input.variants) if (v.redirect) checkRedirect(v.redirect, p, input.path);
}

const keyed = (vs: ExperimentVariantInput[]): ExperimentVariantDTO[] => vs.map((v, i) => ({ ...v, key: EXPERIMENT_VARIANT_KEYS[i]! }));

/** Visitors who saw each variant (first exposure, a tagged page view or a late ab_view, wins) and how many of them reached the goal afterwards. */
async function resultsOf(x: SiteExperiment, p: SiteProperty) {
  const variants = variantsOf(x);
  const counts = new Map<string, { visitors: number; conversions: number }>();
  if (x.startedAt) {
    const until = x.endedAt ?? new Date(Date.now() + 86_400_000);
    let goalSql: Prisma.Sql | null = null;
    if (x.goal.startsWith("goal:")) {
      const g = goalsOf(p).find((goal) => goal.id === x.goal.slice(5));
      if (g) goalSql = g.type === "page" ? Prisma.sql`g.type = 'pageview' AND g.path LIKE ${pageLike(g.match)} AND g."createdAt" > x.at` : Prisma.sql`g.type = 'event' AND g.name = ${g.match} AND g."createdAt" >= x.at`;
    } else goalSql = Prisma.sql`g.type = 'event' AND g.name = ${x.goal} AND g."createdAt" >= x.at`;
    const rows = await prisma.$queryRaw<{ v: string | null; visitors: bigint; conversions: bigint }[]>`
      WITH x AS (
        SELECT "visitorId", min("createdAt") AS at, (array_agg(substring(props->>'exp' from ${`${x.id}:([a-d])`}) ORDER BY "createdAt"))[1] AS v
        FROM site_events
        WHERE "propertyId" = ${p.id} AND (type = 'pageview' OR (type = 'event' AND name = 'ab_view')) AND "createdAt" >= ${x.startedAt} AND "createdAt" < ${until} AND props->>'exp' LIKE ${`%${x.id}:%`}
        GROUP BY "visitorId")
      SELECT v, count(*) AS visitors,
        ${goalSql
          ? Prisma.sql`count(*) FILTER (WHERE EXISTS (SELECT 1 FROM site_events g WHERE g."propertyId" = ${p.id} AND g."visitorId" = x."visitorId" AND g."createdAt" < ${until} AND ${goalSql}))`
          : Prisma.sql`0`} AS conversions
      FROM x GROUP BY v`;
    for (const r of rows) if (r.v) counts.set(r.v, { visitors: n(r.visitors), conversions: n(r.conversions) });
  }
  const results = experimentResults(variants.map((v) => ({ key: v.key, name: v.name, ...(counts.get(v.key) ?? { visitors: 0, conversions: 0 }) })));
  return { results, verdict: experimentVerdict(results) };
}

async function toDTO(x: SiteExperiment, p: SiteProperty): Promise<SiteExperimentDTO> {
  const { results, verdict } = await resultsOf(x, p);
  return {
    id: x.id,
    name: x.name,
    path: x.path,
    goal: x.goal,
    goalLabel: goalLabel(x.goal, p),
    status: x.status as ExperimentStatus,
    variants: variantsOf(x),
    winnerKey: (x.winnerKey as ExperimentVariantKey | null) ?? null,
    startedAt: x.startedAt?.toISOString() ?? null,
    endedAt: x.endedAt?.toISOString() ?? null,
    createdAt: x.createdAt.toISOString(),
    results,
    verdict,
  };
}

async function log(req: Request, p: SiteProperty, x: SiteExperiment, action: string) {
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: `site.experiment_${action}`, entityType: "site", entityId: p.id, entityName: `${p.name}: ${x.name}`, ip: req.ip });
}

// ───────── Routes ─────────

const base = "/site/properties/:propertyId/experiments";

siteExperimentsRouter.get(base, requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  const list = await prisma.siteExperiment.findMany({ where: { propertyId: p.id }, orderBy: { createdAt: "desc" } });
  res.json(await Promise.all(list.map((x) => toDTO(x, p))));
});

siteExperimentsRouter.get(`${base}/:experimentId`, requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  res.json(await toDTO(await experimentOf(req, p), p));
});

siteExperimentsRouter.post(base, requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(createExperimentSchema, req.body);
  const p = await propertyOf(req);
  checkInput(p, input);
  if ((await prisma.siteExperiment.count({ where: { propertyId: p.id, status: { not: "stopped" } } })) >= EXPERIMENTS_PER_SITE_MAX) throw badRequest(`A site can have ${EXPERIMENTS_PER_SITE_MAX} tests that are not stopped. Stop one you are done with.`);
  const x = await prisma.siteExperiment.create({
    data: { propertyId: p.id, name: input.name, path: input.path, goal: input.goal, variants: keyed(input.variants) as unknown as Prisma.InputJsonValue, createdById: req.userId },
  });
  await log(req, p, x, "created");
  res.status(201).json(await toDTO(x, p));
});

siteExperimentsRouter.patch(`${base}/:experimentId`, requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(updateExperimentSchema, req.body);
  const p = await propertyOf(req);
  const x = await experimentOf(req, p);
  // Changing who sees what mid-test would mix the results, so only a draft's page and variants can change.
  if (x.status !== "draft" && (input.path !== undefined || input.variants !== undefined)) throw badRequest("Once a test has started only its name and goal can change. Make a new test instead.");
  checkInput(p, { path: input.path ?? x.path, goal: input.goal ?? x.goal, variants: input.variants ?? variantsOf(x) });
  const updated = await prisma.siteExperiment.update({
    where: { id: x.id },
    data: {
      ...(input.name ? { name: input.name } : {}),
      ...(input.path ? { path: input.path } : {}),
      ...(input.goal ? { goal: input.goal } : {}),
      ...(input.variants ? { variants: keyed(input.variants) as unknown as Prisma.InputJsonValue } : {}),
    },
  });
  forget(p.id);
  await log(req, p, updated, "updated");
  res.json(await toDTO(updated, p));
});

const MOVES: Record<"start" | "pause" | "stop", { from: ExperimentStatus[]; to: ExperimentStatus }> = {
  start: { from: ["draft", "paused"], to: "running" },
  pause: { from: ["running"], to: "paused" },
  stop: { from: ["draft", "running", "paused"], to: "stopped" },
};

for (const move of ["start", "pause", "stop"] as const) {
  siteExperimentsRouter.post(`${base}/:experimentId/${move}`, requirePermission("campaigns:edit"), async (req, res) => {
    const p = await propertyOf(req);
    const x = await experimentOf(req, p);
    const rule = MOVES[move];
    if (!rule.from.includes(x.status as ExperimentStatus)) throw badRequest(`This test is ${x.status}, so it cannot be ${move === "stop" ? "stopped" : move === "pause" ? "paused" : "started"}.`);
    if (move === "start") checkInput(p, { path: x.path, goal: x.goal, variants: variantsOf(x) });
    const updated = await prisma.siteExperiment.update({
      where: { id: x.id },
      data: { status: rule.to, ...(move === "start" && !x.startedAt ? { startedAt: new Date() } : {}), ...(move === "stop" ? { endedAt: new Date() } : {}) },
    });
    forget(p.id);
    await log(req, p, updated, move === "start" ? "started" : move === "pause" ? "paused" : "stopped");
    res.json(await toDTO(updated, p));
  });
}

/** Records the winner and stops the test, so every visitor sees the original page again until the site is changed. */
siteExperimentsRouter.post(`${base}/:experimentId/winner`, requirePermission("campaigns:edit"), async (req, res) => {
  const { key } = parse(experimentWinnerSchema, req.body);
  const p = await propertyOf(req);
  const x = await experimentOf(req, p);
  if (!x.startedAt) throw badRequest("Start the test before picking a winner.");
  if (!variantsOf(x).some((v) => v.key === key)) throw badRequest("This test has no such variant.");
  const updated = await prisma.siteExperiment.update({ where: { id: x.id }, data: { status: "stopped", winnerKey: key, endedAt: x.endedAt ?? new Date() } });
  forget(p.id);
  await log(req, p, updated, "winner");
  res.json(await toDTO(updated, p));
});

siteExperimentsRouter.delete(`${base}/:experimentId`, requirePermission("campaigns:edit"), async (req, res) => {
  const p = await propertyOf(req);
  const x = await experimentOf(req, p);
  await prisma.siteExperiment.delete({ where: { id: x.id } });
  forget(p.id);
  await log(req, p, x, "deleted");
  res.status(204).end();
});
