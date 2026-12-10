/**
 * Incrementality: geo holdout tests (create, start, stop, read the lift) and conversion lift studies
 * from the platforms (typed in or imported from a CSV), next to what was attributed.
 * Mounted under /api/workspaces/:workspaceId after loadWorkspace.
 */
import { GeoTestError, audit, endGeoTest, geoTestResult, leadRegions, startGeoTest, toGeoTestDTO, type Actor } from "@ashniva/core";
import { num, prisma, type GeoTest, type LiftStudy } from "@ashniva/db";
import {
  PLATFORMS,
  REGION_LEVELS,
  geoTestSchema,
  liftStudySchema,
  liftVerdict,
  parseLiftCsv,
  studyResult,
  type LiftStudyDTO,
  type LiftStudyInput,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const incrementalityRouter = Router({ mergeParams: true });

const MAX_TESTS = 50;
const MAX_STUDIES = 200;
const DAY = 86_400_000;
const date = (iso: string) => new Date(`${iso}T00:00:00Z`);
const actorOf = (req: Request): Actor => ({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId ?? null, ip: req.ip });

incrementalityRouter.get("/incrementality/regions", requirePermission("data:view"), async (req, res) => {
  const { level } = parse(z.object({ level: z.enum(REGION_LEVELS).default("state") }), req.query);
  res.json(await leadRegions(req.workspace!.id, level));
});

// ───────── Geo holdout tests ─────────

async function findTest(req: Request) {
  const t = await prisma.geoTest.findFirst({ where: { id: String(req.params.testId), workspaceId: req.workspace!.id } });
  if (!t) throw notFound("Test");
  return t;
}

/** Live numbers while a test runs (or before it starts, to check the regions); the frozen ones after. */
const resultOf = async (t: GeoTest) => (t.status === "COMPLETED" && t.result ? (t.result as never) : t.status === "CANCELLED" ? ((t.result as never) ?? null) : await geoTestResult(t));

incrementalityRouter.get("/geo-tests", requirePermission("data:view"), async (req, res) => {
  const tests = await prisma.geoTest.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { createdAt: "desc" }, take: MAX_TESTS });
  res.json(tests.map((t) => toGeoTestDTO(t, (t.result as never) ?? null)));
});

async function assertCampaigns(workspaceId: string, ids: string[]) {
  if (!ids.length) return;
  const n = await prisma.campaign.count({ where: { id: { in: ids }, adAccount: { workspaceId } } });
  if (n !== new Set(ids).size) throw badRequest("Some of the picked campaigns aren't in this workspace.");
}

const testData = (input: z.infer<typeof geoTestSchema>) => ({
  name: input.name,
  regionLevel: input.regionLevel,
  testRegions: input.testRegions,
  controlRegions: input.controlRegions,
  campaignIds: [...new Set(input.campaignIds)],
  metric: input.metric,
  startDate: date(input.startDate),
  endDate: date(input.endDate),
  preDays: input.preDays,
  applyMode: input.applyMode,
});

incrementalityRouter.post("/geo-tests", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(geoTestSchema, req.body ?? {});
  const ws = req.workspace!;
  if ((await prisma.geoTest.count({ where: { workspaceId: ws.id } })) >= MAX_TESTS) throw badRequest(`A workspace can keep at most ${MAX_TESTS} tests. Delete old ones first.`);
  if (input.applyMode !== "manual" && !input.campaignIds.length) throw badRequest("Pick the campaigns to switch off in the test regions, or choose to do it yourself.");
  await assertCampaigns(ws.id, input.campaignIds);
  const t = await prisma.geoTest.create({ data: { orgId: req.org!.id, workspaceId: ws.id, createdById: req.userId, ...testData(input) } });
  await audit({ orgId: req.org!.id, workspaceId: ws.id, userId: req.userId, action: "geo_test.created", entityType: "geo_test", entityId: t.id, entityName: t.name, changes: { testRegions: { from: null, to: t.testRegions }, controlRegions: { from: null, to: t.controlRegions } }, ip: req.ip });
  res.status(201).json(toGeoTestDTO(t, null));
});

incrementalityRouter.get("/geo-tests/:testId", requirePermission("data:view"), async (req, res) => {
  const t = await findTest(req);
  res.json(toGeoTestDTO(t, await resultOf(t)));
});

incrementalityRouter.put("/geo-tests/:testId", requirePermission("campaigns:edit"), async (req, res) => {
  const t = await findTest(req);
  if (t.status !== "DRAFT" && t.status !== "SCHEDULED") throw badRequest("A test can't be changed once it has started. Stop it and create a new one.");
  const input = parse(geoTestSchema, req.body ?? {});
  if (input.applyMode !== "manual" && !input.campaignIds.length) throw badRequest("Pick the campaigns to switch off in the test regions, or choose to do it yourself.");
  await assertCampaigns(t.workspaceId, input.campaignIds);
  const updated = await prisma.geoTest.update({ where: { id: t.id }, data: { ...testData(input), status: "DRAFT" } });
  await audit({ orgId: req.org!.id, workspaceId: t.workspaceId, userId: req.userId, action: "geo_test.updated", entityType: "geo_test", entityId: t.id, entityName: updated.name, ip: req.ip });
  res.json(toGeoTestDTO(updated, null));
});

incrementalityRouter.post("/geo-tests/:testId/start", requirePermission("campaigns:edit"), async (req, res) => {
  const t = await findTest(req);
  try {
    const started = await startGeoTest(t.id, actorOf(req));
    res.json(toGeoTestDTO(started, null));
  } catch (err) {
    if (err instanceof GeoTestError) throw badRequest(err.message);
    throw err;
  }
});

/** Ends a test now: `completed` keeps the result as final, `cancelled` marks it abandoned. Either way the holdout is undone. */
incrementalityRouter.post("/geo-tests/:testId/end", requirePermission("campaigns:edit"), async (req, res) => {
  const t = await findTest(req);
  const { reason } = parse(z.object({ reason: z.enum(["completed", "cancelled"]).default("completed") }), req.body ?? {});
  if (t.status === "COMPLETED" || t.status === "CANCELLED") throw badRequest("This test has already ended.");
  const ended = await endGeoTest(t.id, actorOf(req), t.status === "RUNNING" ? reason : "cancelled");
  res.json(toGeoTestDTO(ended, (ended.result as never) ?? null));
});

incrementalityRouter.delete("/geo-tests/:testId", requirePermission("campaigns:edit"), async (req, res) => {
  const t = await findTest(req);
  if (t.status === "RUNNING") throw badRequest("Stop the test first, so the regions are switched back on.");
  await prisma.geoTest.delete({ where: { id: t.id } });
  await audit({ orgId: req.org!.id, workspaceId: t.workspaceId, userId: req.userId, action: "geo_test.deleted", entityType: "geo_test", entityId: t.id, entityName: t.name, ip: req.ip });
  res.status(204).end();
});

// ───────── Conversion lift studies ─────────

const studyRow = (s: LiftStudy): LiftStudyInput => ({
  name: s.name,
  platform: s.platform,
  studyId: s.studyId,
  startDate: s.startDate.toISOString().slice(0, 10),
  endDate: s.endDate.toISOString().slice(0, 10),
  campaigns: s.campaigns,
  testConversions: s.testConversions,
  controlConversions: s.controlConversions,
  testSize: s.testSize,
  controlSize: s.controlSize,
  incrementalConversions: s.incrementalConversions,
  liftPct: s.liftPct,
  lowPct: s.lowPct,
  highPct: s.highPct,
  confidencePct: s.confidencePct,
  attributedConversions: s.attributedConversions,
  spend: s.spend,
});

/** A study next to what was attributed in its dates: leads from that platform and the platform's own conversions. */
async function toStudyDTO(s: LiftStudy, workspaceId: string): Promise<LiftStudyDTO> {
  const row = studyRow(s);
  const r = studyResult(row);
  const range = { gte: s.startDate, lt: new Date(s.endDate.getTime() + DAY) };
  const [attributedLeads, conv] = await Promise.all([
    prisma.lead.count({ where: { workspaceId, platform: s.platform, createdTime: range } }),
    prisma.metricDaily.aggregate({ where: { level: "CAMPAIGN", platform: s.platform, adAccount: { workspaceId }, date: { gte: s.startDate, lte: s.endDate } }, _sum: { conversions: true } }),
  ]);
  const platformConversions = Math.round(num(conv._sum.conversions) * 100) / 100;
  const attributed = s.attributedConversions ?? (platformConversions || null);
  const range95 = r.low != null && r.high != null;
  return {
    ...row,
    id: s.id,
    source: s.source === "csv" ? "csv" : "manual",
    createdAt: s.createdAt.toISOString(),
    result: {
      ...r,
      verdict: r.lift == null ? null : liftVerdict("conversions", r.lift, range95 ? r.low : null, range95 ? r.high : null).replace(/^Ads brought/, "The study says ads brought"),
    },
    attributedLeads,
    platformConversions,
    incrementalShare: r.incremental != null && attributed ? Math.round((r.incremental / attributed) * 1000) / 1000 : null,
  };
}

const studyData = (input: LiftStudyInput) => ({
  ...input,
  startDate: date(input.startDate),
  endDate: date(input.endDate),
});

incrementalityRouter.get("/lift-studies", requirePermission("data:view"), async (req, res) => {
  const list = await prisma.liftStudy.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { startDate: "desc" }, take: MAX_STUDIES });
  res.json(await Promise.all(list.map((s) => toStudyDTO(s, req.workspace!.id))));
});

async function roomFor(workspaceId: string, n: number) {
  if ((await prisma.liftStudy.count({ where: { workspaceId } })) + n > MAX_STUDIES) throw badRequest(`A workspace can keep at most ${MAX_STUDIES} lift studies.`);
}

incrementalityRouter.post("/lift-studies", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(liftStudySchema, req.body ?? {});
  await roomFor(req.workspace!.id, 1);
  const s = await prisma.liftStudy.create({ data: { orgId: req.org!.id, workspaceId: req.workspace!.id, createdById: req.userId, source: "manual", ...studyData(input) } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lift_study.created", entityType: "lift_study", entityId: s.id, entityName: s.name, ip: req.ip });
  res.status(201).json(await toStudyDTO(s, req.workspace!.id));
});

/** Imports studies from CSV text. Rows that don't parse are reported back and skipped. */
incrementalityRouter.post("/lift-studies/import", requirePermission("campaigns:edit"), async (req, res) => {
  const { csv, platform } = parse(z.object({ csv: z.string().min(1, "Paste or upload the CSV").max(500_000), platform: z.enum(PLATFORMS).default("META") }), req.body ?? {});
  const { rows, errors } = parseLiftCsv(csv);
  if (!rows.length) throw badRequest(errors[0] ?? "No studies found in the file.", { csv: errors.slice(0, 20) });
  await roomFor(req.workspace!.id, rows.length);
  const created = [];
  for (const r of rows) created.push(await prisma.liftStudy.create({ data: { orgId: req.org!.id, workspaceId: req.workspace!.id, createdById: req.userId, source: "csv", ...studyData({ ...r, platform }) } }));
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lift_study.imported", entityType: "lift_study", entityName: `${created.length} studies`, changes: { studies: { from: null, to: created.map((c) => c.name) } }, ip: req.ip });
  res.status(201).json({ imported: created.length, errors, studies: await Promise.all(created.map((s) => toStudyDTO(s, req.workspace!.id))) });
});

incrementalityRouter.delete("/lift-studies/:studyId", requirePermission("campaigns:edit"), async (req, res) => {
  const s = await prisma.liftStudy.findFirst({ where: { id: String(req.params.studyId), workspaceId: req.workspace!.id } });
  if (!s) throw notFound("Lift study");
  await prisma.liftStudy.delete({ where: { id: s.id } });
  await audit({ orgId: req.org!.id, workspaceId: s.workspaceId, userId: req.userId, action: "lift_study.deleted", entityType: "lift_study", entityId: s.id, entityName: s.name, ip: req.ip });
  res.status(204).end();
});

