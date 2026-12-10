/**
 * Data-driven attribution (Markov and Shapley) in the multi-touch report: learned from paths that ended in
 * a lead and from visitors' paths that didn't, a clear message when there isn't enough data, and the
 * rule-based models unchanged.
 */
import { sha256 } from "@ashniva/core";
import { beforeEach, describe, expect, it } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const weekAgo = () => new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10);

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const res = await (await as(owner)).post(`${base}/site/properties`).send({ name: "Acme", domain: "acme.com" });
  expect(res.status).toBe(201);
  const site = res.body as { id: string };
  const touch = (visitorId: string, sessionId: string, hoursAgo: number, extra: Record<string, string | null>) =>
    prisma.siteEvent.create({ data: { propertyId: site.id, visitorId, sessionId, type: "pageview", path: "/", createdAt: new Date(Date.now() - hoursAgo * 3_600_000), ...extra } });
  const PAID = { channel: "paid", utmSource: "google", utmMedium: "cpc", utmCampaign: "winter", clickIdType: "gclid", clickId: "x" };
  const SOCIAL = { channel: "social", referrerHost: "l.instagram.com" };
  /** `n` people who became leads: Google ad then a direct visit (first `paidFirst` of them) or Instagram only. */
  const converters = async (n: number, paidFirst: number) => {
    for (let i = 0; i < n; i++) {
      const v = `conv${String(i).padStart(4, "0")}`;
      if (i < paidFirst) {
        await touch(v, `${v}-a`, 30, PAID);
        await touch(v, `${v}-b`, 10, { channel: "direct" });
      } else await touch(v, `${v}-a`, 20, SOCIAL);
      const email = `${v}@example.com`;
      await prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId: v, emailHash: sha256(email) } });
      await prisma.lead.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, externalId: `crm:${v}`, fields: {}, createdTime: new Date(), email, status: i % 4 === 0 ? "WON" : "NEW", ...(i % 4 === 0 ? { value: 1000 } : {}) } });
    }
  };
  /** Visitors who never became a lead. */
  const browsers = async (n: number, extra: Record<string, string | null>) => {
    for (let i = 0; i < n; i++) await touch(`browse-${extra.channel}-${i}`, `browse-${extra.channel}-${i}-s`, 15, extra);
  };
  const api = await as(owner);
  const report = (query: string) => api.get(`${base}/site/properties/${site.id}/multitouch?from=${weekAgo()}&to=${today()}&${query}`);
  return { converters, browsers, report, PAID, SOCIAL };
}

type Row = { label: string; leads: number; won: number; wonValue: number };
const sum = (rows: Row[], k: keyof Row) => Math.round(rows.reduce((s, r) => s + (r[k] as number), 0) * 100) / 100;

describe("data-driven attribution", () => {
  it("learns channel weights from converting and non-converting paths (Markov)", async () => {
    const s = await setup();
    await s.converters(24, 12);
    await s.browsers(40, s.PAID);
    await s.browsers(5, s.SOCIAL);
    const res = await s.report("model=markov&by=channel");
    expect(res.status).toBe(200);
    expect(res.body.model).toBe("markov");
    const dd = res.body.dataDriven;
    expect(dd).toMatchObject({ ready: true, message: null, converting: 24, nonConverting: 45, method: "markov" });
    expect(dd.weights.reduce((a: number, w: { share: number }) => a + w.share, 0)).toBeCloseTo(1, 3);
    // Every traced lead is shared out in full, with its won value.
    expect(sum(res.body.rows, "leads")).toBeCloseTo(24, 1);
    expect(sum(res.body.rows, "wonValue")).toBeCloseTo(6000, 0);
    expect(res.body.totals.matched).toBe(24);
  });

  it("works for campaigns with Shapley, exact for a few", async () => {
    const s = await setup();
    await s.converters(24, 12);
    await s.browsers(10, s.SOCIAL);
    const res = await s.report("model=shapley&by=campaign");
    expect(res.status).toBe(200);
    expect(res.body.dataDriven).toMatchObject({ ready: true, method: "exact", converting: 24, nonConverting: 10 });
    const labels = res.body.rows.map((r: Row) => r.label);
    expect(labels).toEqual(expect.arrayContaining(["winter", "Instagram", "Direct"]));
    expect(sum(res.body.rows, "leads")).toBeCloseTo(24, 1);
  });

  it("says plainly when there isn't enough data, and keeps the rule-based models", async () => {
    const s = await setup();
    await s.converters(5, 3);
    const res = await s.report("model=markov&by=channel");
    expect(res.status).toBe(200);
    expect(res.body.rows).toEqual([]);
    expect(res.body.dataDriven).toMatchObject({ ready: false, converting: 5 });
    expect(res.body.dataDriven.message).toMatch(/at least 20 leads with tracked visits.*5 so far/);
    // The paths and totals still show.
    expect(res.body.totals.matched).toBe(5);
    expect(res.body.paths.length).toBeGreaterThan(0);

    const linear = await s.report("model=linear&by=channel");
    expect(linear.body.dataDriven).toBeNull();
    expect(sum(linear.body.rows, "leads")).toBeCloseTo(5, 1);
    expect((await s.report("model=nonsense")).status).toBe(422);
  });
});
