/**
 * Geo holdout tests: switch ads off in the test regions (pause the campaigns, or exclude the regions where
 * the platform's API allows it; exact manual steps otherwise), switch them back on at the end, and measure
 * leads per region per day from the leads' own form answers (city / state / country) and phone codes.
 * Site analytics stores no visitor location, so leads are the only regional source.
 */
import { num, prisma, type GeoTest, type Prisma } from "@ashniva/db";
import {
  LIFT_METRIC_LABELS,
  addDays,
  bootstrapLift,
  geoGuard,
  geoLift,
  liftVerdict,
  manualHoldoutSteps,
  regionOfLead,
  type GeoApplyMode,
  type GeoTestActionDTO,
  type GeoTestDTO,
  type GeoTestResultDTO,
  type GeoTestStatus,
  type LiftMetric,
  type RegionLevel,
  type RegionOptionsDTO,
} from "@ashniva/shared";
import { audit } from "./audit";
import { campaignWithConnection, changeCampaignStatus, type Actor } from "./campaign-actions";
import { connectors } from "./connectors";
import { localDayOf } from "./budget-optimizer";
import { todayIn } from "./reports";
import { getConnectorAuth } from "./tokens";

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

function leadAmount(metric: LiftMetric, l: { status: string; value: Prisma.Decimal | null }): number {
  if (metric === "leads") return 1;
  if (metric === "qualified") return l.status === "QUALIFIED" || l.status === "WON" ? 1 : 0;
  if (metric === "won") return l.status === "WON" ? 1 : 0;
  return l.status === "WON" && l.value != null ? num(l.value) : 0;
}

/** Leads (or sales) per day in the test and control regions, before and during the test, and the lift. */
export async function geoTestResult(test: GeoTest): Promise<GeoTestResultDTO> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: test.workspaceId }, select: { timezone: true } });
  const level = test.regionLevel as RegionLevel;
  const metric = test.metric as LiftMetric;
  const start = isoDay(test.startDate);
  const end = isoDay(test.endDate);
  const preFrom = addDays(start, -test.preDays);
  // Only full days: up to yesterday, or the test's end.
  const yesterday = addDays(todayIn(ws.timezone), -1);
  const lastDay = test.endedAt ? (localDayOf(ws.timezone, test.endedAt) < end ? addDays(localDayOf(ws.timezone, test.endedAt), -1) : end) : end < yesterday ? end : yesterday;

  const days: GeoTestResultDTO["days"] = [];
  for (let d = preFrom; d <= lastDay && d <= end; d = addDays(d, 1)) days.push({ date: d, period: d < start ? "pre" : "during", test: 0, control: 0 });
  const index = new Map(days.map((d, i) => [d.date, i]));
  const test_ = new Set(test.testRegions);
  const control = new Set(test.controlRegions);
  let unknownRegion = 0;
  const leads = await prisma.lead.findMany({
    where: { workspaceId: test.workspaceId, createdTime: { gte: new Date(Date.parse(`${preFrom}T00:00:00Z`) - DAY), lt: new Date(Date.parse(`${lastDay}T00:00:00Z`) + 2 * DAY) } },
    select: { createdTime: true, fields: true, phone: true, status: true, value: true },
  });
  for (const l of leads) {
    const i = index.get(localDayOf(ws.timezone, l.createdTime));
    if (i == null) continue;
    const region = regionOfLead(level, l.fields, l.phone);
    if (!region) {
      unknownRegion++;
      continue;
    }
    const amount = leadAmount(metric, l);
    if (test_.has(region)) days[i]!.test += amount;
    else if (control.has(region)) days[i]!.control += amount;
  }
  const pre = days.filter((d) => d.period === "pre");
  const during = days.filter((d) => d.period === "during");
  const series = { testPre: pre.map((d) => d.test), controlPre: pre.map((d) => d.control), testDuring: during.map((d) => d.test), controlDuring: during.map((d) => d.control) };
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
  const totals = { testPre: sum(series.testPre), controlPre: sum(series.controlPre), testDuring: sum(series.testDuring), controlDuring: sum(series.controlDuring) };
  const word = LIFT_METRIC_LABELS[metric].word;
  const base = { metric, days, totals, unknownRegion };
  const guard = geoGuard(series, word);
  const point = guard ? null : geoLift(series);
  if (!point) {
    return { ...base, ready: false, message: guard ?? "Not enough data to measure yet.", lift: null, low: null, high: null, incremental: null, testIndex: null, controlIndex: null, verdict: null };
  }
  const ci = bootstrapLift(series);
  const r4 = (v: number) => Math.round(v * 10_000) / 10_000;
  return {
    ...base,
    ready: true,
    message: null,
    lift: r4(point.lift),
    low: ci ? r4(ci.low) : null,
    high: ci ? r4(ci.high) : null,
    incremental: Math.round(point.incremental * 100) / 100,
    testIndex: r4(point.testIndex),
    controlIndex: r4(point.controlIndex),
    verdict: liftVerdict(word, point.lift, ci?.low ?? null, ci?.high ?? null),
  };
}

export function toGeoTestDTO(t: GeoTest, result: GeoTestResultDTO | null): GeoTestDTO {
  return {
    id: t.id,
    name: t.name,
    status: t.status as GeoTestStatus,
    regionLevel: t.regionLevel as RegionLevel,
    testRegions: t.testRegions,
    controlRegions: t.controlRegions,
    campaignIds: t.campaignIds,
    metric: t.metric as LiftMetric,
    startDate: isoDay(t.startDate),
    endDate: isoDay(t.endDate),
    preDays: t.preDays,
    applyMode: (["exclude", "pause", "manual"].includes(t.applyMode) ? t.applyMode : "manual") as GeoApplyMode,
    actions: ((t.actions as unknown as GeoTestActionDTO[]) ?? []).map(({ restore: _restore, ...a }) => a),
    startedAt: t.startedAt?.toISOString() ?? null,
    endedAt: t.endedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    result,
  };
}

/** Switches the ads off in the test regions for each campaign of the test. Each step is audited. */
async function applyHoldout(test: GeoTest, actor: Actor): Promise<GeoTestActionDTO[]> {
  const campaigns = await prisma.campaign.findMany({ where: { id: { in: test.campaignIds } }, include: campaignWithConnection });
  const level = test.regionLevel as RegionLevel;
  const from = isoDay(test.startDate);
  const to = isoDay(test.endDate);
  const out: GeoTestActionDTO[] = [];
  for (const c of campaigns) {
    const steps = manualHoldoutSteps(c.platform, c.name, test.testRegions, level, from, to);
    const base = { campaignId: c.id, campaignName: c.name, platform: c.platform, steps, restored: false };
    if (test.applyMode === "manual") {
      out.push({ ...base, kind: "manual", ok: true, error: null });
      continue;
    }
    try {
      if (test.applyMode === "pause") {
        const changed = await changeCampaignStatus(c, "PAUSED", { ...actor, via: `Geo test: ${test.name}` });
        // Already paused before the test: nothing to undo at the end.
        out.push({ ...base, kind: "paused", ok: true, error: null, restored: !changed });
        continue;
      }
      const connector = connectors().get(c.platform, c.adAccount.connection.mode);
      if (!connector.setCampaignLocationExclusions) {
        out.push({ ...base, kind: "manual", ok: true, error: "This platform's API can't exclude places, so follow these steps." });
        continue;
      }
      // The connector hands back the original targeting (or what it added) so the end of the test restores exactly that.
      const restore = await connector.setCampaignLocationExclusions(
        await getConnectorAuth(c.adAccount.connection),
        { externalId: c.adAccount.externalId, currency: c.adAccount.currency, meta: c.adAccount.meta as Record<string, unknown> | null },
        { externalId: c.externalId, raw: c.raw as Record<string, unknown> | null },
        { level, names: test.testRegions },
      );
      await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "campaign.locations_excluded", entityType: "campaign", entityId: c.id, entityName: c.name, changes: { excluded: { from: null, to: test.testRegions }, via: { from: null, to: `Geo test: ${test.name}` } } });
      out.push({ ...base, kind: "excluded", ok: true, error: null, restore: restore ?? null });
    } catch (err) {
      // e.g. UNSUPPORTED for an Advantage+ shopping or Smart campaign: the platform's exact reason, then the manual steps.
      const reason = (err instanceof Error ? err.message : String(err)).trim();
      out.push({ ...base, kind: "manual", ok: false, error: `${reason}${/[.!?]$/.test(reason) ? "" : "."} Follow these steps instead.` });
    }
  }
  return out;
}

/** Undoes what the app did at the start (resumes paused campaigns, removes the excluded places). */
async function restoreHoldout(test: GeoTest, actor: Actor): Promise<GeoTestActionDTO[]> {
  const actions = (test.actions as unknown as GeoTestActionDTO[]) ?? [];
  const out: GeoTestActionDTO[] = [];
  for (const a of actions) {
    if (a.restored || !a.ok || a.kind === "manual") {
      out.push(a);
      continue;
    }
    const c = await prisma.campaign.findUnique({ where: { id: a.campaignId }, include: campaignWithConnection });
    if (!c) {
      out.push({ ...a, restored: true, error: "The campaign is gone." });
      continue;
    }
    try {
      if (a.kind === "paused") await changeCampaignStatus(c, "ACTIVE", { ...actor, via: `Geo test ended: ${test.name}` });
      else {
        const connector = connectors().get(c.platform, c.adAccount.connection.mode);
        await connector.setCampaignLocationExclusions?.(
          await getConnectorAuth(c.adAccount.connection),
          { externalId: c.adAccount.externalId, currency: c.adAccount.currency, meta: c.adAccount.meta as Record<string, unknown> | null },
          { externalId: c.externalId, raw: c.raw as Record<string, unknown> | null },
          null,
          a.restore ?? null,
        );
        await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "campaign.locations_restored", entityType: "campaign", entityId: c.id, entityName: c.name, changes: { excluded: { from: test.testRegions, to: null }, via: { from: null, to: `Geo test ended: ${test.name}` } } });
      }
      out.push({ ...a, restored: true, error: null, restore: null });
    } catch (err) {
      out.push({ ...a, error: `Couldn't undo: ${err instanceof Error ? err.message : String(err)}. Undo it on the platform.` });
    }
  }
  return out;
}

export class GeoTestError extends Error {}

/** Starts a test: now when its first day has come, else it waits (SCHEDULED) and the worker starts it. */
export async function startGeoTest(testId: string, actor: Actor, now = new Date()): Promise<GeoTest> {
  const test = await prisma.geoTest.findUniqueOrThrow({ where: { id: testId } });
  if (test.status !== "DRAFT" && test.status !== "SCHEDULED") throw new GeoTestError("This test has already started.");
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: test.workspaceId }, select: { timezone: true } });
  const today = localDayOf(ws.timezone, now);
  if (isoDay(test.endDate) < today) throw new GeoTestError("The test's last day has passed. Change the dates first.");
  if (isoDay(test.startDate) > today) {
    const t = await prisma.geoTest.update({ where: { id: test.id }, data: { status: "SCHEDULED" } });
    await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "geo_test.scheduled", entityType: "geo_test", entityId: t.id, entityName: t.name });
    return t;
  }
  // Claimed first, so the worker and a person can't both apply it.
  const claimed = await prisma.geoTest.updateMany({ where: { id: test.id, status: { in: ["DRAFT", "SCHEDULED"] } }, data: { status: "RUNNING", startedAt: now } });
  if (!claimed.count) throw new GeoTestError("This test has already started.");
  const actions = await applyHoldout(test, actor);
  const t = await prisma.geoTest.update({ where: { id: test.id }, data: { actions: actions as unknown as Prisma.InputJsonValue } });
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: "geo_test.started", entityType: "geo_test", entityId: t.id, entityName: t.name, changes: { testRegions: { from: null, to: t.testRegions }, actions: { from: null, to: actions.map((a) => `${a.campaignName}: ${a.kind}${a.ok ? "" : " (failed)"}`) } } });
  return t;
}

/** Ends a test (finished or stopped early): undoes the holdout and keeps the final result. */
export async function endGeoTest(testId: string, actor: Actor, reason: "completed" | "cancelled", now = new Date()): Promise<GeoTest> {
  const test = await prisma.geoTest.findUniqueOrThrow({ where: { id: testId } });
  if (test.status === "COMPLETED" || test.status === "CANCELLED") return test;
  const claimed = await prisma.geoTest.updateMany({ where: { id: test.id, status: test.status }, data: { status: reason === "completed" ? "COMPLETED" : "CANCELLED", endedAt: now } });
  if (!claimed.count) return prisma.geoTest.findUniqueOrThrow({ where: { id: testId } });
  const actions = test.status === "RUNNING" ? await restoreHoldout(test, actor) : ((test.actions as unknown as GeoTestActionDTO[]) ?? []);
  const ended = await prisma.geoTest.update({ where: { id: test.id }, data: { actions: actions as unknown as Prisma.InputJsonValue } });
  const result = test.status === "RUNNING" ? await geoTestResult(ended) : null;
  const t = await prisma.geoTest.update({ where: { id: test.id }, data: { result: (result ?? undefined) as unknown as Prisma.InputJsonValue | undefined } });
  await audit({ orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, action: reason === "completed" ? "geo_test.completed" : "geo_test.cancelled", entityType: "geo_test", entityId: t.id, entityName: t.name, changes: result?.verdict ? { verdict: { from: null, to: result.verdict } } : undefined });
  return t;
}

/** The worker's pass: start tests whose first day has come and finish those past their last day. */
export async function runDueGeoTests(now = new Date()) {
  const open = await prisma.geoTest.findMany({ where: { status: { in: ["SCHEDULED", "RUNNING"] } }, include: { workspace: { select: { timezone: true, orgId: true } } } });
  let started = 0;
  let ended = 0;
  for (const t of open) {
    const today = localDayOf(t.workspace.timezone, now);
    const actor: Actor = { orgId: t.orgId, workspaceId: t.workspaceId, userId: null, via: "Geo test schedule" };
    try {
      if (t.status === "SCHEDULED" && isoDay(t.startDate) <= today) {
        await startGeoTest(t.id, actor, now);
        started++;
      } else if (t.status === "RUNNING" && isoDay(t.endDate) < today) {
        await endGeoTest(t.id, actor, "completed", now);
        ended++;
      }
    } catch {
      // Tried again on the next pass.
    }
  }
  return { started, ended };
}

/** Regions the workspace's leads came from in the last 90 days, most leads first, to pick test and control groups. */
export async function leadRegions(workspaceId: string, level: RegionLevel, now = new Date()): Promise<RegionOptionsDTO> {
  const leads = await prisma.lead.findMany({ where: { workspaceId, createdTime: { gte: new Date(now.getTime() - 90 * DAY) } }, select: { fields: true, phone: true }, take: 20_000 });
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const l of leads) {
    const r = regionOfLead(level, l.fields, l.phone);
    if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
    else unknown++;
  }
  return { level, regions: [...counts.entries()].map(([name, n]) => ({ name, leads: n })).sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name)), unknown };
}
