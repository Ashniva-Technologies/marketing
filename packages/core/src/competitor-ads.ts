/**
 * Competitor ads from the Meta Ad Library.
 *
 * What the API allows (developers.facebook.com/docs/graph-api/reference/ads_archive, archived-ad):
 *  - Commercial ads come back only when they reached an EU country. Outside the EU the API returns ads about
 *    social issues, elections or politics only, so for India, the UK, the US and everywhere else we show a link to
 *    the public Ad Library search instead. Nothing is ever scraped.
 *  - Per ad: text (bodies, link titles / descriptions / captions), languages, Page, platforms, creation and
 *    delivery start / stop times, and EU reach. No image or video files: tags are read from the text only.
 *  - The call needs a user access token from someone who confirmed their identity for the Ad Library API; we use
 *    the workspace's connected Meta login. A sample (DEMO) login returns sample ads for local testing.
 */
import { isAdLibraryAccessError, isConnectorError, searchAdLibrary, type AdLibrarySearch, type LibraryAd } from "@ashniva/connectors";
import { prisma, type Competitor } from "@ashniva/db";
import {
  COMPETITOR_MAX,
  adLibraryAdUrl,
  adLibrarySearchUrl,
  addDays,
  isEuCountry,
  normalizeTags,
  parsePageId,
  tagKeys,
  tagValueLabel,
  type CompetitorAdDTO,
  type CompetitorDTO,
  type CompetitorInput,
  type CompetitorRefreshDTO,
  type CompetitorSetupDTO,
  type CompetitorsDTO,
  type CreativeTagDimension,
} from "@ashniva/shared";
import { clip } from "./ai-metered";
import { isOrgLocked } from "./entitlements";
import { notify } from "./notifications";
import { getConnectorAuth } from "./tokens";

/** Days of delivery history read on each check. */
export const COMPETITOR_LOOKBACK_DAYS = 90;
/** An ad counts as new for this long after we first saw it. */
export const NEW_AD_DAYS = 7;
/** Competitors are checked by the worker at most this often. */
export const COMPETITOR_CHECK_EVERY_MS = 20 * 60 * 60 * 1000;
export const AD_LIBRARY_DOCS_URL = "https://www.facebook.com/ads/library/api/";

export class CompetitorError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type AdLibraryFetcher = (token: string, q: AdLibrarySearch) => Promise<LibraryAd[]>;
let fetcherOverride: AdLibraryFetcher | null = null;
/** Swaps the Ad Library call (tests). */
export function setAdLibraryFetcher(fn: AdLibraryFetcher | null) {
  fetcherOverride = fn;
}

const apiVersion = () => process.env.META_API_VERSION || "v26.0";

const ACCESS_HINT =
  "Meta refused the Ad Library API for this login. The person whose Meta login is connected must confirm their identity at facebook.com/ID and open the Ad Library API page once with the same account; then check again.";

export const SETUP_STEPS = [
  "Connect a Meta login in Integrations (the same one you use for ads is fine).",
  "The person who connected it confirms their identity for ads about social issues, elections or politics at facebook.com/ID (Meta asks this for Ad Library API access; it takes up to a few days).",
  "They open facebook.com/ads/library/api once with the same account and accept the terms.",
  "Add competitors with their Facebook Page ID (from the Page's About section, or the Ad Library URL's view_all_page_id) and EU countries where they advertise.",
  "Countries outside the EU (India, the UK, the US…) only get a link to the public Ad Library: Meta's API returns their commercial ads only when they reached the EU.",
];

// ───────── The Meta login ─────────

/** The workspace's Meta login used for the Ad Library API (a live one first; the sample login gives sample ads). */
async function metaLogin(workspaceId: string) {
  const conns = await prisma.platformConnection.findMany({
    where: { platform: "META", status: "ACTIVE", adAccounts: { some: { workspaceId } } },
    orderBy: { createdAt: "asc" },
  });
  return conns.find((c) => c.mode === "LIVE") ?? conns[0] ?? null;
}

// ───────── Sample ads (DEMO login) ─────────

const SAMPLE_HOOKS = [
  { body: "Festive sale is live! Flat 40% off on everything. Shop now before stocks run out.", title: "Flat 40% off: today only", cta: "Shop now" },
  { body: "No-cost EMI from ₹999/month. Upgrade your home without the wait.", title: "No-cost EMI available", cta: "Learn more" },
  { body: "\"Best purchase this year\" — 12,000+ happy customers rated us 4.8★.", title: "Rated 4.8★ by 12,000 customers", cta: "Shop now" },
  { body: "Tired of slow delivery? Get it tomorrow, free, anywhere in the city.", title: "Free next-day delivery", cta: "Order now" },
  { body: "Naya collection aa gaya hai! Dekho aur apna favourite chuno.", title: "New collection is here", cta: "See more" },
  { body: "Book a free consultation with our experts. Limited slots this week.", title: "Free expert consultation", cta: "Book now" },
];

function hashNum(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic sample ads: a few long-running ones, plus one new ad per competitor each week. */
export function sampleLibraryAds(competitor: Pick<Competitor, "id" | "name">, countries: string[], now = new Date()): LibraryAd[] {
  const week = Math.floor(now.getTime() / (7 * 86_400_000));
  const base = hashNum(competitor.name);
  const out: LibraryAd[] = [];
  for (let i = 0; i < 3; i++) {
    const h = SAMPLE_HOOKS[(base + i) % SAMPLE_HOOKS.length]!;
    out.push(sampleAd(competitor, `${base}${i}`, h, addDays(now.toISOString().slice(0, 10), -(30 + i * 9)), i === 2 ? addDays(now.toISOString().slice(0, 10), -5) : null, countries));
  }
  const h = SAMPLE_HOOKS[(base + week) % SAMPLE_HOOKS.length]!;
  out.push(sampleAd(competitor, `${base}w${week}`, h, addDays(now.toISOString().slice(0, 10), -1), null, countries));
  return out;
}

function sampleAd(c: Pick<Competitor, "name">, id: string, h: (typeof SAMPLE_HOOKS)[number], start: string, stop: string | null, countries: string[]): LibraryAd {
  return {
    libraryId: `sample-${hashNum(`${c.name}|${id}`)}`,
    pageId: null,
    pageName: c.name,
    bodies: [h.body],
    titles: [h.title],
    descriptions: [`${c.name} — official store`],
    captions: [`${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}.example`],
    languages: [/[ā-ž]|hai|dekho/i.test(h.body) ? "hi" : "en"],
    platforms: ["FACEBOOK", "INSTAGRAM"],
    createdAt: `${start}T08:00:00+0000`,
    startedAt: `${start}T08:00:00+0000`,
    stoppedAt: stop ? `${stop}T08:00:00+0000` : null,
    euReach: countries.some(isEuCountry) ? 1000 + (hashNum(id) % 40_000) : null,
  };
}

// ───────── Competitors CRUD ─────────

function cleanInput(input: Partial<CompetitorInput>) {
  const pageIds = input.pageIds?.map((p) => parsePageId(p));
  if (pageIds?.some((p) => !p)) throw new CompetitorError(422, "A Page ID must be a number (or a Facebook page / Ad Library link that has one).");
  return {
    ...(input.name !== undefined ? { name: clip(input.name, 120) } : {}),
    ...(input.website !== undefined ? { website: input.website ? clip(input.website, 300) : null } : {}),
    ...(pageIds ? { pageIds: [...new Set(pageIds as string[])] } : {}),
    ...(input.searchTerms !== undefined ? { searchTerms: input.searchTerms ? clip(input.searchTerms, 100) : null } : {}),
    ...(input.countries ? { countries: [...new Set(input.countries.map((c) => c.toUpperCase()))] } : {}),
    ...(input.active !== undefined ? { active: input.active } : {}),
  };
}

export async function createCompetitor(workspaceId: string, input: CompetitorInput, userId: string | null, source: "MANUAL" | "ONBOARDING" = "MANUAL") {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { orgId: true } });
  if ((await prisma.competitor.count({ where: { workspaceId } })) >= COMPETITOR_MAX) throw new CompetitorError(422, `A workspace can track up to ${COMPETITOR_MAX} competitors.`);
  const data = cleanInput(input);
  const clash = await prisma.competitor.findFirst({ where: { workspaceId, name: { equals: data.name!, mode: "insensitive" } }, select: { id: true } });
  if (clash) throw new CompetitorError(409, "You already track a competitor with this name.");
  return prisma.competitor.create({ data: { ...data, name: data.name!, orgId: ws.orgId, workspaceId, source, createdById: userId } });
}

export async function updateCompetitor(workspaceId: string, id: string, input: Partial<CompetitorInput>) {
  const c = await prisma.competitor.findFirst({ where: { id, workspaceId } });
  if (!c) throw new CompetitorError(404, "Competitor not found.");
  const data = cleanInput(input);
  if (data.name && data.name.toLowerCase() !== c.name.toLowerCase()) {
    const clash = await prisma.competitor.findFirst({ where: { workspaceId, name: { equals: data.name, mode: "insensitive" }, id: { not: id } }, select: { id: true } });
    if (clash) throw new CompetitorError(409, "You already track a competitor with this name.");
  }
  const searchChanged = (data.pageIds && data.pageIds.join() !== c.pageIds.join()) || (data.searchTerms !== undefined && data.searchTerms !== c.searchTerms) || (data.countries && data.countries.join() !== c.countries.join());
  // A different search: the next check is a fresh baseline, not a flood of "new" ads.
  const updated = await prisma.competitor.update({ where: { id }, data: { ...data, ...(searchChanged ? { lastCheckedAt: null, lastError: null } : {}) } });
  return { before: c, after: updated };
}

export async function deleteCompetitor(workspaceId: string, id: string) {
  const c = await prisma.competitor.findFirst({ where: { id, workspaceId } });
  if (!c) throw new CompetitorError(404, "Competitor not found.");
  await prisma.competitor.delete({ where: { id } });
  return c;
}

/** Names from the client onboarding form (J1) that aren't tracked yet. */
async function onboardingCompetitors(workspaceId: string) {
  const ob = await prisma.clientOnboarding.findUnique({ where: { workspaceId }, select: { competitors: true } });
  const list = Array.isArray(ob?.competitors) ? (ob!.competitors as { name?: unknown; website?: unknown }[]) : [];
  const tracked = new Set((await prisma.competitor.findMany({ where: { workspaceId }, select: { name: true } })).map((c) => c.name.toLowerCase()));
  const seen = new Set<string>();
  const out: { name: string; website: string | null }[] = [];
  for (const x of list) {
    const name = typeof x?.name === "string" ? clip(x.name, 120) : "";
    if (!name || tracked.has(name.toLowerCase()) || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, website: typeof x.website === "string" && x.website ? clip(x.website, 300) : null });
  }
  return out;
}

/** Tracks every onboarding competitor not tracked yet, in the client's country (from onboarding) or India. */
export async function importOnboardingCompetitors(workspaceId: string, userId: string | null) {
  const names = await onboardingCompetitors(workspaceId);
  const profile = await prisma.clientBusinessProfile.findUnique({ where: { workspaceId }, select: { country: true } });
  const country = profile?.country && /^[A-Z]{2}$/i.test(profile.country) ? profile.country.toUpperCase() : "IN";
  const created: Competitor[] = [];
  for (const n of names) {
    try {
      created.push(await createCompetitor(workspaceId, { name: n.name, website: n.website, pageIds: [], searchTerms: null, countries: [country], active: true }, userId, "ONBOARDING"));
    } catch (err) {
      if (err instanceof CompetitorError && err.status === 422) break;
      if (!(err instanceof CompetitorError)) throw err;
    }
  }
  return created;
}

// ───────── Checking the Ad Library ─────────

const toDate = (s: string | null) => {
  if (!s) return null;
  const d = new Date(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Reads one competitor's ads in its EU countries and stores them. Ads found on a competitor's first check are
 * the baseline (not "new"); later ones are new until the weekly digest has mentioned them.
 */
export async function checkCompetitor(competitorId: string, now = new Date()): Promise<{ found: number; newAds: number; error: string | null; skipped?: string }> {
  const c = await prisma.competitor.findUniqueOrThrow({ where: { id: competitorId } });
  const eu = c.countries.filter(isEuCountry);
  if (!eu.length) {
    await prisma.competitor.update({ where: { id: c.id }, data: { lastCheckedAt: now, lastError: null } });
    return { found: 0, newAds: 0, error: null, skipped: "no EU country" };
  }
  const login = await metaLogin(c.workspaceId);
  if (!login) {
    const error = "Connect a Meta login in this workspace to read the Ad Library.";
    await prisma.competitor.update({ where: { id: c.id }, data: { lastError: error } });
    return { found: 0, newAds: 0, error };
  }
  const firstCheck = !c.lastCheckedAt;
  const q: AdLibrarySearch = {
    countries: eu,
    pageIds: c.pageIds,
    searchTerms: c.pageIds.length ? null : c.searchTerms || c.name,
    deliveredSince: addDays(now.toISOString().slice(0, 10), -COMPETITOR_LOOKBACK_DAYS),
  };
  let ads: LibraryAd[];
  try {
    if (login.mode === "DEMO") ads = sampleLibraryAds(c, eu, now);
    else {
      const auth = await getConnectorAuth(login);
      ads = fetcherOverride ? await fetcherOverride(auth.accessToken, q) : await searchAdLibrary(auth.accessToken, apiVersion(), q);
    }
  } catch (err) {
    const error = isAdLibraryAccessError(err) ? ACCESS_HINT : isConnectorError(err) ? clip(err.message, 300) : "The Ad Library couldn't be read. Try again later.";
    if (!isConnectorError(err)) console.error("[competitors] check failed", c.id, err);
    await prisma.competitor.update({ where: { id: c.id }, data: { lastError: error, lastCheckedAt: firstCheck ? null : c.lastCheckedAt } });
    return { found: 0, newAds: 0, error };
  }
  // A keyword search also matches other advertisers mentioning the name: keep the competitor's own Pages.
  if (!c.pageIds.length) {
    const want = (c.name || "").toLowerCase();
    ads = ads.filter((a) => !a.pageName || a.pageName.toLowerCase().includes(want) || want.includes(a.pageName.toLowerCase()));
  }
  let newAds = 0;
  for (const a of ads) {
    const stopped = toDate(a.stoppedAt);
    const data = {
      pageId: a.pageId,
      pageName: a.pageName ? clip(a.pageName, 200) : null,
      bodies: a.bodies,
      titles: a.titles,
      descriptions: a.descriptions,
      captions: a.captions,
      languages: a.languages,
      platforms: a.platforms,
      startedAt: toDate(a.startedAt),
      stoppedAt: stopped,
      adCreatedAt: toDate(a.createdAt),
      active: !stopped || stopped > now,
      countries: eu,
      euReach: a.euReach,
      lastSeenAt: now,
    };
    const existing = await prisma.competitorAd.findUnique({ where: { competitorId_libraryId: { competitorId: c.id, libraryId: a.libraryId } }, select: { id: true } });
    if (existing) await prisma.competitorAd.update({ where: { id: existing.id }, data });
    else {
      await prisma.competitorAd.create({ data: { ...data, competitorId: c.id, workspaceId: c.workspaceId, libraryId: a.libraryId, firstSeenAt: now, digestedAt: firstCheck ? now : null } });
      if (!firstCheck) newAds++;
    }
  }
  await prisma.competitor.update({ where: { id: c.id }, data: { lastCheckedAt: now, lastError: null } });
  return { found: ads.length, newAds, error: null };
}

/** Checks every active competitor of a workspace now. */
export async function refreshWorkspaceCompetitors(workspaceId: string, now = new Date()): Promise<CompetitorRefreshDTO> {
  const list = await prisma.competitor.findMany({ where: { workspaceId, active: true }, select: { id: true, name: true } });
  const out: CompetitorRefreshDTO = { checked: 0, found: 0, newAds: 0, errors: [] };
  for (const c of list) {
    const r = await checkCompetitor(c.id, now);
    if (r.skipped) continue;
    out.checked++;
    out.found += r.found;
    out.newAds += r.newAds;
    if (r.error && !out.errors.includes(r.error)) out.errors.push(r.error);
  }
  return out;
}

/** Worker: competitors not checked for ~a day (active plans only), a bounded number per run. */
export async function competitorsTick(now = new Date(), max = 60) {
  const due = await prisma.competitor.findMany({
    where: { active: true, workspace: { archivedAt: null }, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now.getTime() - COMPETITOR_CHECK_EVERY_MS) } }] },
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
    take: max,
    select: { id: true, workspace: { select: { org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  });
  const run = { checked: 0, newAds: 0, failed: 0 };
  for (const c of due) {
    if (isOrgLocked(c.workspace.org, now)) continue;
    const r = await checkCompetitor(c.id, now).catch((err: unknown) => {
      console.error("[competitors] check failed", c.id, err);
      return { found: 0, newAds: 0, error: "failed" as string | null };
    });
    run.checked++;
    run.newAds += r.newAds;
    if (r.error) run.failed++;
  }
  return run;
}

// ───────── Weekly digest ─────────

/** One alert per workspace with competitor ads first seen since the last digest. Marks them as told. */
export async function sendCompetitorDigests(now = new Date()) {
  const fresh = await prisma.competitorAd.findMany({
    where: { digestedAt: null, competitor: { active: true, workspace: { archivedAt: null } } },
    select: { id: true, workspaceId: true, titles: true, bodies: true, competitor: { select: { name: true, orgId: true } } },
    orderBy: { firstSeenAt: "asc" },
  });
  const byWs = new Map<string, typeof fresh>();
  for (const a of fresh) byWs.set(a.workspaceId, [...(byWs.get(a.workspaceId) ?? []), a]);
  let sent = 0;
  for (const [workspaceId, ads] of byWs) {
    const perCompetitor = new Map<string, typeof ads>();
    for (const a of ads) perCompetitor.set(a.competitor.name, [...(perCompetitor.get(a.competitor.name) ?? []), a]);
    const lines = [...perCompetitor.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 8)
      .map(([name, list]) => `${name}: ${list.length} new ${list.length === 1 ? "ad" : "ads"}${list[0] ? ` — “${clip(list[0].titles[0] || list[0].bodies[0] || "", 90)}”` : ""}`);
    const n = ads.length;
    await notify({
      orgId: ads[0]!.competitor.orgId,
      workspaceId,
      type: "creative.competitor_digest",
      title: `${n} new competitor ${n === 1 ? "ad" : "ads"} this week`,
      body: lines.join("\n"),
      link: `/w/${workspaceId}/creative-insights?tab=competitors`,
      roles: ["OWNER", "ADMIN", "MANAGER"],
    });
    await prisma.competitorAd.updateMany({ where: { id: { in: ads.map((a) => a.id) } }, data: { digestedAt: now } });
    sent++;
  }
  return { sent, ads: fresh.length };
}

// ───────── Read ─────────

const isBaseline = (a: { firstSeenAt: Date; digestedAt: Date | null }) => Boolean(a.digestedAt && a.digestedAt.getTime() === a.firstSeenAt.getTime());

function countriesOf(c: Competitor) {
  const query = c.searchTerms || c.name;
  const pageId = c.pageIds[0] ?? null;
  return c.countries.map((country) => ({ country, coverage: isEuCountry(country) ? ("api" as const) : ("link_only" as const), libraryUrl: adLibrarySearchUrl({ country, pageId, query }) }));
}

export async function competitorSetup(workspaceId: string): Promise<CompetitorSetupDTO> {
  const login = await metaLogin(workspaceId);
  const problem = await prisma.competitor.findFirst({ where: { workspaceId, lastError: ACCESS_HINT }, select: { id: true } });
  return { metaConnected: Boolean(login), sample: login?.mode === "DEMO", accessProblem: problem ? ACCESS_HINT : null, steps: SETUP_STEPS, docsUrl: AD_LIBRARY_DOCS_URL };
}

export async function listCompetitors(workspaceId: string, now = new Date()): Promise<CompetitorsDTO> {
  const list = await prisma.competitor.findMany({ where: { workspaceId }, orderBy: { name: "asc" } });
  const newSince = new Date(now.getTime() - NEW_AD_DAYS * 86_400_000);
  const counts = await prisma.competitorAd.groupBy({ by: ["competitorId", "active"], where: { workspaceId }, _count: { _all: true } });
  // Ads from a competitor's first check are the baseline (digestedAt == firstSeenAt): never "new".
  const recent = await prisma.competitorAd.findMany({ where: { workspaceId, firstSeenAt: { gte: newSince } }, select: { competitorId: true, firstSeenAt: true, digestedAt: true } });
  const newCount = new Map<string, number>();
  for (const r of recent) if (!isBaseline(r)) newCount.set(r.competitorId, (newCount.get(r.competitorId) ?? 0) + 1);
  const tagRows = await prisma.creativeTagging.findMany({ where: { workspaceId, competitorAdId: { not: null }, status: "DONE" }, select: { tags: true } });
  const tally = new Map<string, number>();
  for (const t of tagRows) for (const k of tagKeys(normalizeTags(t.tags))) tally.set(k, (tally.get(k) ?? 0) + 1);
  const competitors: CompetitorDTO[] = list.map((c) => {
    const all = counts.filter((x) => x.competitorId === c.id);
    return {
      id: c.id,
      name: c.name,
      website: c.website,
      pageIds: c.pageIds,
      searchTerms: c.searchTerms,
      countries: countriesOf(c),
      source: c.source as CompetitorDTO["source"],
      active: c.active,
      lastCheckedAt: c.lastCheckedAt?.toISOString() ?? null,
      lastError: c.lastError,
      ads: all.reduce((s, x) => s + x._count._all, 0),
      activeAds: all.filter((x) => x.active).reduce((s, x) => s + x._count._all, 0),
      newAds: newCount.get(c.id) ?? 0,
      createdAt: c.createdAt.toISOString(),
    };
  });
  return {
    competitors,
    setup: await competitorSetup(workspaceId),
    onboardingSuggestions: await onboardingCompetitors(workspaceId),
    tagSummary: [...tally.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([key, ads]) => {
        const [d, v] = key.split(":") as [CreativeTagDimension, string];
        return { key, label: `${tagValueLabel(d, v)}`, ads };
      }),
  };
}

export async function listCompetitorAds(workspaceId: string, opts: { competitorId?: string; onlyNew?: boolean; activeOnly?: boolean; limit?: number } = {}, now = new Date()): Promise<CompetitorAdDTO[]> {
  if (opts.competitorId) {
    const c = await prisma.competitor.findFirst({ where: { id: opts.competitorId, workspaceId }, select: { id: true } });
    if (!c) throw new CompetitorError(404, "Competitor not found.");
  }
  const newSince = new Date(now.getTime() - NEW_AD_DAYS * 86_400_000);
  const rows = await prisma.competitorAd.findMany({
    where: {
      workspaceId,
      ...(opts.competitorId ? { competitorId: opts.competitorId } : {}),
      ...(opts.activeOnly ? { active: true } : {}),
      ...(opts.onlyNew ? { firstSeenAt: { gte: newSince } } : {}),
    },
    include: { competitor: { select: { name: true } }, tagging: { select: { status: true, tags: true } } },
    orderBy: [{ firstSeenAt: "desc" }, { startedAt: "desc" }],
    take: Math.min(opts.limit ?? 100, 300),
  });
  return rows
    .map((a) => ({
      id: a.id,
      competitorId: a.competitorId,
      competitorName: a.competitor.name,
      libraryId: a.libraryId,
      pageName: a.pageName,
      bodies: a.bodies,
      titles: a.titles,
      descriptions: a.descriptions,
      captions: a.captions,
      languages: a.languages,
      platforms: a.platforms,
      libraryUrl: a.libraryId.startsWith("sample-") ? adLibrarySearchUrl({ country: a.countries[0] ?? "DE", query: a.competitor.name }) : adLibraryAdUrl(a.libraryId),
      startedAt: a.startedAt?.toISOString() ?? null,
      stoppedAt: a.stoppedAt?.toISOString() ?? null,
      active: a.active,
      countries: a.countries,
      euReach: a.euReach,
      firstSeenAt: a.firstSeenAt.toISOString(),
      // New = first seen this week and not part of the competitor's first (baseline) check.
      isNew: a.firstSeenAt >= newSince && !isBaseline(a),
      tags: normalizeTags(a.tagging?.tags),
      tagStatus: (a.tagging?.status as CompetitorAdDTO["tagStatus"]) ?? "UNTAGGED",
    }))
    .filter((a) => !opts.onlyNew || a.isNew);
}
