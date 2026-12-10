/**
 * "Why did this change?": the change in a KPI split across campaigns (own rate vs budget mix), the drivers ranked
 * by contribution, signals from the audit log, the AI narrative (stubbed, with the number check falling back to the
 * template) and the copilot tool. AI is never called: the model call is replaced.
 */
import { copilotContext, runCopilotTool, setRootCauseAi, type RootCauseAi } from "@ashniva/core";
import type { RcaResultDTO } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

const FROM = "2026-11-08";
const TO = "2026-11-14";
const BEFORE = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07"];
const AFTER = ["2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"];

beforeEach(async () => {
  await resetDb();
});
afterEach(() => {
  setRootCauseAi(null);
  vi.restoreAllMocks();
});

/** Two Meta campaigns, ₹1,000 + ₹500 a day. "Diwali leads" goes from 10 to 5 leads a day; "Brand" stays at 5. */
async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { currency: "INR", timezone: "Asia/Kolkata" } });
  const { adAccount } = await createConnection(org.id, { workspaceId: workspace.id, platform: "META" });
  const diwali = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c1", name: "Diwali leads", status: "ACTIVE" } });
  const brand = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: "c2", name: "Brand", status: "ACTIVE" } });
  const rows = [];
  for (const day of [...BEFORE, ...AFTER]) {
    for (const [c, spend] of [[diwali, 1000], [brand, 500]] as const) {
      rows.push({ date: new Date(`${day}T00:00:00Z`), level: "CAMPAIGN" as const, entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META" as const, impressions: 10_000, clicks: 200, spend, conversions: 0, conversionValue: 0 });
    }
  }
  await prisma.metricDaily.createMany({ data: rows });
  let n = 0;
  const leads = [];
  for (const day of [...BEFORE, ...AFTER]) {
    const diwaliLeads = BEFORE.includes(day) ? 10 : 5;
    for (const [c, count] of [[diwali, diwaliLeads], [brand, 5]] as const) {
      for (let i = 0; i < count; i++) {
        leads.push({ orgId: org.id, workspaceId: workspace.id, platform: "META" as const, externalId: `L${n++}`, campaignId: c.id, campaignName: c.name, status: "NEW" as const, fields: {}, createdTime: new Date(`${day}T08:00:00Z`) });
      }
    }
  }
  await prisma.lead.createMany({ data: leads });
  return { owner, org, workspace, diwali, brand, base: `/api/workspaces/${workspace.id}` };
}

describe("root cause analysis", () => {
  it("splits a CPL rise across campaigns and ranks the campaign that got worse first", async () => {
    const s = await setup();
    const res = await (await as(s.owner)).get(`${s.base}/root-cause?metric=cpl&from=${FROM}&to=${TO}`);
    expect(res.status).toBe(200);
    const r = res.body as RcaResultDTO;
    // Before: ₹10,500 / 105 leads = ₹100. After: ₹10,500 / 70 = ₹150.
    expect(r.before).toBeCloseTo(100, 6);
    expect(r.after).toBeCloseTo(150, 6);
    expect(r.changePct).toBeCloseTo(50, 1);
    expect(r.compare).toEqual({ from: "2026-11-01", to: "2026-11-07" });
    const campaign = r.breakdowns.find((b) => b.key === "campaign")!;
    const sum = campaign.decomposition.segments.reduce((x, g) => x + g.contribution, 0) + campaign.decomposition.residual;
    expect(sum).toBeCloseTo(50, 6);
    expect(campaign.decomposition.segments[0]!.label).toBe("Diwali leads");
    const top = r.drivers.find((d) => d.kind === "segment")!;
    expect(top.title).toContain("Diwali leads");
    expect(top.direction).toBe("worse");
    expect(r.verdict).toBe("Cost per lead went up 50% (₹100.00 → ₹150.00).");
  });

  it("lists budget changes from the activity log as signals and checks permissions", async () => {
    const s = await setup();
    await prisma.auditLog.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, userId: s.owner.id, action: "campaign.budget_changed", entityType: "campaign", entityId: s.diwali.id, entityName: "Diwali leads", changes: { dailyBudget: { from: 1500, to: 1000 } }, createdAt: new Date("2026-11-08T05:00:00Z") } });
    const r = (await (await as(s.owner)).get(`${s.base}/root-cause?metric=cpl&from=${FROM}&to=${TO}`)).body as RcaResultDTO;
    expect(r.signals.some((x) => x.kind === "change" && x.title.includes("Diwali leads"))).toBe(true);

    const stranger = await createUser();
    expect((await (await as(stranger)).get(`${s.base}/root-cause?metric=cpl&from=${FROM}&to=${TO}`)).status).toBe(404);
    const viewer = await createUser();
    await addMember(s.org.id, viewer, "CLIENT", [s.workspace.id]);
    expect((await (await as(viewer)).get(`${s.base}/root-cause?metric=nonsense&from=${FROM}&to=${TO}`)).status).toBe(422);
  });

  it("uses the AI narrative when its numbers come from the analysis, else the template", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const good: RootCauseAi = vi.fn(async () => ({ data: { text: "CPL rose 50% to ₹150. Diwali leads drove most of it." }, model: "stub", inputTokens: 500, outputTokens: 80 })) as unknown as RootCauseAi;
    setRootCauseAi(good);
    const ok = await api.post(`${s.base}/root-cause/narrative`).send({ metric: "cpl", from: FROM, to: TO });
    expect(ok.status).toBe(200);
    expect(ok.body.narrative.source).toBe("AI");
    expect(ok.body.narrative.text).toContain("Diwali leads");
    expect(good).toHaveBeenCalledOnce();

    setRootCauseAi(vi.fn(async () => ({ data: { text: "CPL rose 73% because of a ₹9,999 overspend." }, model: "stub", inputTokens: 500, outputTokens: 80 })) as unknown as RootCauseAi);
    const bad = await api.post(`${s.base}/root-cause/narrative`).send({ metric: "cpl", from: FROM, to: TO });
    expect(bad.body.narrative.source).toBe("TEMPLATE");
    expect(bad.body.narrative.fallbackReason).toMatch(/numbers/);
    expect(bad.body.narrative.text).toContain("Diwali leads");
  });

  it("answers through the copilot tool", async () => {
    const s = await setup();
    const ctx = await copilotContext({ userId: s.owner.id, workspaceId: s.workspace.id, now: new Date("2026-11-15T06:00:00Z") });
    const out = await runCopilotTool(ctx, "explain_change", { metric: "cpl", from: FROM, to: TO });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(JSON.stringify(out.data)).toContain("Diwali leads");
    expect(out.chart).not.toBeNull();
  });
});
