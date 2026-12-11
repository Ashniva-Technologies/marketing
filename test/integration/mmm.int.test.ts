/**
 * Marketing mix model: the "not enough data" state, a run on synthetic spend and leads where Meta drives most of the
 * leads, offline channel entries (validation, audit, delete), the budget split and permissions.
 */
import { localDay, runMmm } from "@ashniva/core";
import { mmmRandom, type MmmOverviewDTO } from "@ashniva/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { currency: "INR", timezone: "Asia/Kolkata" } });
  return { owner, org, workspace, base: `/api/workspaces/${workspace.id}/mmm` };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** `days` days ending yesterday: Meta ₹500–3,000/day (≈ 1 lead per ₹250 with saturation), Google ₹200–1,000/day (weak), base 6 leads. */
async function seed(s: Setup, days: number) {
  const rand = mmmRandom(7);
  const { adAccount: meta } = await createConnection(s.org.id, { workspaceId: s.workspace.id, platform: "META" });
  const { adAccount: google } = await createConnection(s.org.id, { workspaceId: s.workspace.id, platform: "GOOGLE" });
  const mc = await prisma.campaign.create({ data: { adAccountId: meta.id, platform: "META", externalId: "m1", name: "Meta leads", status: "ACTIVE" } });
  const gc = await prisma.campaign.create({ data: { adAccountId: google.id, platform: "GOOGLE", externalId: "g1", name: "Search", status: "ACTIVE" } });
  const yesterday = addDays(localDay(new Date(), "Asia/Kolkata"), -1);
  const metrics = [];
  const leads = [];
  let n = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(yesterday, -(days - 1 - i));
    const ms = Math.round(500 + 2500 * ((Math.floor(i / 10) % 3) / 2) + 300 * rand());
    const gs = Math.round(200 + 800 * rand());
    metrics.push(
      { date: new Date(`${day}T00:00:00Z`), level: "CAMPAIGN" as const, entityId: mc.id, adAccountId: meta.id, campaignId: mc.id, platform: "META" as const, impressions: 10_000, clicks: 100, spend: ms, conversions: 0, conversionValue: 0 },
      { date: new Date(`${day}T00:00:00Z`), level: "CAMPAIGN" as const, entityId: gc.id, adAccountId: google.id, campaignId: gc.id, platform: "GOOGLE" as const, impressions: 2000, clicks: 50, spend: gs, conversions: 0, conversionValue: 0 },
    );
    const count = Math.max(0, Math.round(6 + 14 * (ms / (ms + 1500)) + 1 * (gs / (gs + 600)) + (rand() - 0.5) * 2));
    for (let k = 0; k < count; k++) leads.push({ orgId: s.org.id, workspaceId: s.workspace.id, platform: (k % 3 === 0 ? "GOOGLE" : "META") as "META" | "GOOGLE", externalId: `L${n++}`, status: "NEW" as const, fields: {}, createdTime: new Date(`${day}T06:30:00Z`) });
  }
  await prisma.metricDaily.createMany({ data: metrics });
  await prisma.lead.createMany({ data: leads });
}

describe("marketing mix model", () => {
  it("says clearly when there isn't enough data", async () => {
    const s = await setup();
    await seed(s, 40);
    const api = await as(s.owner);
    const queued = await api.post(`${s.base}/run`).send({ outcome: "leads", days: 365 });
    expect(queued.status).toBe(202);
    expect(await runMmm(queued.body.id)).toBe("insufficient");
    const o = (await api.get(s.base)).body as MmmOverviewDTO;
    expect(o.latest?.status).toBe("insufficient");
    expect(o.latest?.error).toMatch(/90/);
    expect((await api.post(`${s.base}/allocate`).send({ dailyBudget: 3000 })).status).toBe(400);
  });

  it("fits on synthetic data, credits Meta most, and splits a budget inside the bounds", async () => {
    const s = await setup();
    await seed(s, 150);
    const api = await as(s.owner);
    const queued = await api.post(`${s.base}/run`).send({ outcome: "leads", days: 180 });
    expect(await runMmm(queued.body.id)).toBe("done");
    // The request is in the audit log.
    expect(await prisma.auditLog.count({ where: { action: "mmm.run_requested" } })).toBe(1);

    const o = (await api.get(s.base)).body as MmmOverviewDTO;
    const model = o.latest!.result!.model;
    const meta = model.channels.find((c) => c.key === "META")!;
    const google = model.channels.find((c) => c.key === "GOOGLE");
    expect(meta.contribution).toBeGreaterThan(google?.contribution ?? 0);
    expect(meta.contributionLow).toBeLessThanOrEqual(meta.contribution);
    expect(meta.contributionHigh).toBeGreaterThanOrEqual(meta.contribution);
    expect(meta.curve.length).toBeGreaterThan(5);
    expect(model.fit.r2).toBeGreaterThan(0.3);
    expect(o.latest!.result!.comparison.some((c) => c.key === "META" && c.attributedShare != null)).toBe(true);

    const split = await api.post(`${s.base}/allocate`).send({ dailyBudget: 3000, bounds: [{ key: "META", min: 500, max: 2500 }] });
    expect(split.status).toBe(200);
    const total = split.body.channels.reduce((x: number, c: { suggested: number }) => x + c.suggested, 0);
    expect(total).toBeCloseTo(3000, 0);
    const m = split.body.channels.find((c: { key: string }) => c.key === "META");
    expect(m.suggested).toBeGreaterThanOrEqual(500);
    expect(m.suggested).toBeLessThanOrEqual(2500);
  }, 60_000);

  it("keeps offline channel spend, with validation, audit and permissions", async () => {
    const s = await setup();
    const api = await as(s.owner);
    const bad = await api.post(`${s.base}/offline-spend`).send({ channel: "TV", startDate: "2026-10-10", endDate: "2026-10-01", amount: 50000 });
    expect(bad.status).toBe(422);
    const ok = await api.post(`${s.base}/offline-spend`).send({ channel: "TV", startDate: "2026-10-01", endDate: "2026-10-14", amount: 140000, note: "Diwali spot" });
    expect(ok.status).toBe(201);
    expect(ok.body.amount).toBe(140000);
    expect(await prisma.auditLog.count({ where: { action: "mmm.offline_spend_added" } })).toBe(1);

    const client = await createUser();
    await addMember(s.org.id, client, "CLIENT", [s.workspace.id]);
    const c = await as(client);
    const seen = (await c.get(s.base)).body as MmmOverviewDTO;
    expect(seen.canEdit).toBe(false);
    expect(seen.offline).toHaveLength(1);
    expect((await c.post(`${s.base}/offline-spend`).send({ channel: "Print", startDate: "2026-10-01", endDate: "2026-10-02", amount: 10 })).status).toBe(403);
    expect((await c.post(`${s.base}/run`).send({})).status).toBe(403);
    expect((await c.delete(`${s.base}/offline-spend/${ok.body.id}`)).status).toBe(403);

    expect((await api.delete(`${s.base}/offline-spend/${ok.body.id}`)).status).toBe(204);
    expect(await prisma.mmmOfflineSpend.count()).toBe(0);
  });
});
