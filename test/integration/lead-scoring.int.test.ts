/**
 * Predicted lead value: rule-based scores until enough leads are marked, a model trained on the workspace's own
 * Qualified / Won vs Lost leads after that, the API, and the optional early "predicted value" conversion
 * (labeled in the log, skipped or restated once the real outcome arrives, never counted twice).
 */
import { deliverConversion, scoreLeads, scoreNewLeads, trainWorkspaceModel } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS, MIN_LABELED_LEADS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const { connection } = await createConnection(org.id, { workspaceId: workspace.id, mode: "DEMO" });
  return { owner, org, workspace, connection, base: `/api/workspaces/${workspace.id}` };
}
type Setup = Awaited<ReturnType<typeof setup>>;

let n = 0;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const lead = (s: Setup, data: Partial<{ status: "NEW" | "CONTACTED" | "QUALIFIED" | "WON" | "LOST"; value: number; source: string; phone: string | null; email: string | null; gclid: string; platform: "META" | null }> = {}) =>
  prisma.lead.create({
    data: {
      orgId: s.org.id,
      workspaceId: s.workspace.id,
      connectionId: data.platform === null ? null : s.connection.id,
      platform: data.platform === undefined ? "META" : data.platform,
      externalId: `lead-${++n}`,
      name: `Lead ${n}`,
      email: data.email === undefined ? `lead${n}@example.com` : data.email,
      phone: data.phone === undefined ? "+91 98765 43210" : data.phone,
      source: data.source ?? null,
      gclid: data.gclid ?? null,
      status: data.status ?? "NEW",
      value: data.value ?? null,
      fields: {},
      createdTime: new Date(),
    },
  });

/** Calls mostly turn into customers; leads without a phone mostly don't. */
async function history(s: Setup, count: number) {
  for (let i = 0; i < count; i++) {
    const good = i % 2 === 0;
    const flip = i % 9 === 0;
    const status = good !== flip ? (i % 4 === 0 ? "WON" : "QUALIFIED") : "LOST";
    await lead(s, good ? { status, source: "Phone call", value: status === "WON" ? 20_000 : undefined } : { status, phone: null });
  }
}

describe("scoring", () => {
  it("scores with the rules until enough leads are marked, with reasons and no predicted value yet", async () => {
    const s = await setup();
    const fresh = await lead(s);
    expect(await scoreNewLeads()).toEqual({ scored: 1 });
    const scored = await prisma.lead.findUniqueOrThrow({ where: { id: fresh.id } });
    expect(scored.score).toBeGreaterThanOrEqual(0);
    expect(scored.score).toBeLessThanOrEqual(100);
    expect(scored.scoreSource).toBe("rules");
    expect(scored.predictedValue).toBeNull();
    expect((scored.scoreReasons as { label: string }[]).length).toBeGreaterThan(0);
    expect(await scoreNewLeads()).toEqual({ scored: 0 });

    await history(s, MIN_LABELED_LEADS - 6);
    const { model } = await trainWorkspaceModel(s.workspace.id);
    expect(model.kind).toBe("rules");
  });

  it("trains on the workspace's marked leads and ranks the kind that wins higher", async () => {
    const s = await setup();
    await history(s, 60);
    const call = await lead(s, { source: "Phone call" });
    const noPhone = await lead(s, { phone: null });
    const { model, rescored } = await trainWorkspaceModel(s.workspace.id);
    expect(model.kind).toBe("model");
    expect(model.labeled).toBe(60);
    expect(Number(model.avgWonValue)).toBe(20_000);
    expect(rescored).toBeGreaterThanOrEqual(2);

    const [a, b] = await Promise.all([call, noPhone].map((l) => prisma.lead.findUniqueOrThrow({ where: { id: l.id } })));
    expect(a!.scoreSource).toBe("model");
    expect(a!.score!).toBeGreaterThan(b!.score!);
    expect(Number(a!.predictedValue)).toBe(Math.round((a!.score! / 100) * 20_000));
    expect((a!.scoreReasons as { label: string }[]).map((r) => r.label)).toContain("Phoned in");

    // The inbox and lead sheet get the score.
    const list = await (await as(s.owner)).get(`${s.base}/leads?platform=META&from=${day(-1)}&to=${day(1)}&pageSize=100`);
    expect(list.status).toBe(200);
    const dto = (list.body.leads as { id: string; score: number; predictedValue: number; scoreSource: string }[]).find((l) => l.id === call.id);
    expect(dto).toMatchObject({ score: a!.score, predictedValue: Number(a!.predictedValue), scoreSource: "model" });
  });
});

describe("API", () => {
  it("shows the model, saves the settings with an audit entry and retrains on request", async () => {
    const s = await setup();
    const client = await as(s.owner);
    const get = await client.get(`${s.base}/lead-scoring`);
    expect(get.status).toBe(200);
    expect(get.body).toMatchObject({ kind: "rules", labeled: 0, minLabeled: MIN_LABELED_LEADS, sendPredicted: false, predictedEventName: "QualifiedPredicted", googleStage: "WON", minScore: 0 });
    expect(get.body.topFeatures.length).toBeGreaterThan(0);

    const patch = await client.patch(`${s.base}/lead-scoring`).send({ sendPredicted: true, minScore: 40, predictedEventName: "LikelyBuyer" });
    expect(patch.status).toBe(200);
    expect(patch.body).toMatchObject({ sendPredicted: true, minScore: 40, predictedEventName: "LikelyBuyer" });
    expect(await prisma.auditLog.findFirst({ where: { action: "lead_scoring.settings_changed" } })).toMatchObject({ changes: expect.objectContaining({ sendPredicted: { from: null, to: true } }) });
    expect((await client.patch(`${s.base}/lead-scoring`).send({ minScore: 500 })).status).toBe(422);

    await history(s, 40);
    const retrain = await client.post(`${s.base}/lead-scoring/retrain`);
    expect(retrain.status).toBe(200);
    expect(retrain.body).toMatchObject({ kind: "model", labeled: 40, avgWonValue: 20_000 });
    expect(retrain.body.trainedAt).not.toBeNull();
  });

  it("lets analysts look but not change", async () => {
    const s = await setup();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const client = await as(analyst);
    expect((await client.get(`${s.base}/lead-scoring`)).status).toBe(200);
    expect((await client.patch(`${s.base}/lead-scoring`).send({ sendPredicted: true })).status).toBe(403);
    expect((await client.post(`${s.base}/lead-scoring/retrain`)).status).toBe(403);
  });
});

describe("predicted value conversions", () => {
  async function metaOn(s: Setup) {
    const client = await as(s.owner);
    expect((await client.put(`${s.base}/conversions/destination`).send({ connectionId: s.connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true })).status).toBe(200);
    expect((await client.post(`${s.base}/conversions/toggle`).send({ enabled: true })).status).toBe(200);
    return client;
  }
  const sendPredicted = (s: Setup, extra: Record<string, unknown> = {}) =>
    prisma.leadScoreModel.upsert({ where: { workspaceId: s.workspace.id }, create: { workspaceId: s.workspace.id, avgWonValue: 10_000, sendPredicted: true, ...extra }, update: { avgWonValue: 10_000, sendPredicted: true, ...extra } });

  it("sends nothing unless the workspace turned it on", async () => {
    const s = await setup();
    await metaOn(s);
    await prisma.leadScoreModel.create({ data: { workspaceId: s.workspace.id, avgWonValue: 10_000 } });
    const l = await lead(s);
    await scoreLeads(s.workspace.id, [l.id]);
    expect(Number((await prisma.lead.findUniqueOrThrow({ where: { id: l.id } })).predictedValue)).toBeGreaterThan(0);
    expect(await prisma.conversionEvent.count()).toBe(0);
  });

  it("sends Meta its own predicted event once, labeled in the log, and skips it when the real stage comes first", async () => {
    const s = await setup();
    const client = await metaOn(s);
    await sendPredicted(s);
    const l = await lead(s);
    await scoreLeads(s.workspace.id, [l.id]);
    await scoreLeads(s.workspace.id, [l.id]);

    const rows = await prisma.conversionEvent.findMany({ where: { leadId: l.id } });
    expect(rows).toHaveLength(1);
    const scored = await prisma.lead.findUniqueOrThrow({ where: { id: l.id } });
    expect(rows[0]).toMatchObject({ predicted: true, eventId: `${l.id}-PREDICTED`, eventName: "QualifiedPredicted", status: "QUEUED" });
    expect((rows[0]!.payload as { custom_data: { value: number } }).custom_data.value).toBe(Number(scored.predictedValue));

    const log = await client.get(`${s.base}/conversions/events`);
    expect((log.body.events ?? log.body).find((e: { id: string }) => e.id === rows[0]!.id)).toMatchObject({ predicted: true });

    expect((await client.patch(`${s.base}/leads/${l.id}`).send({ status: "QUALIFIED" })).status).toBe(200);
    expect(await prisma.conversionEvent.findUniqueOrThrow({ where: { id: rows[0]!.id } })).toMatchObject({ status: "SKIPPED" });
    expect(await prisma.conversionEvent.findFirst({ where: { leadId: l.id, stage: "QUALIFIED", predicted: false } })).not.toBeNull();
  });

  it("respects the minimum score", async () => {
    const s = await setup();
    await metaOn(s);
    await sendPredicted(s, { minScore: 100 });
    const l = await lead(s);
    await scoreLeads(s.workspace.id, [l.id]);
    expect(await prisma.conversionEvent.count()).toBe(0);
  });

  it("sends Google the Won conversion early under the same order id, then restates it with the real value", async () => {
    const s = await setup();
    const client = await as(s.owner);
    const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "GOOGLE", mode: "DEMO", externalUserId: "sample-google", accessTokenEnc: "x" } });
    const account = await prisma.adAccount.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, connectionId: conn.id, platform: "GOOGLE", externalId: "1234567890", name: "Google", currency: "INR", status: "ACTIVE" } });
    expect((await client.put(`${s.base}/conversions/google`).send({ adAccountId: account.id, conversionActionId: "987654321", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAccepted: true })).status).toBe(200);
    await sendPredicted(s);
    const l = await lead(s, { platform: null, gclid: "Cj0KCQ-gclid" });
    await scoreLeads(s.workspace.id, [l.id]);

    const early = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: l.id } });
    expect(early).toMatchObject({ predicted: true, eventId: `${l.id}-WON`, stage: "WON", eventName: "Converted (predicted)" });
    expect(await deliverConversion(early.id)).toBe("SENT");

    expect((await client.patch(`${s.base}/leads/${l.id}`).send({ status: "WON", value: 5000 })).status).toBe(200);
    const rows = await prisma.conversionEvent.findMany({ where: { leadId: l.id }, orderBy: { createdAt: "asc" } });
    // No second Won conversion: the real value restates the predicted one.
    expect(rows.map((r) => r.eventId)).toEqual([`${l.id}-WON`, `${l.id}-WON-v`]);
    expect(rows[1]!.predicted).toBe(false);
    expect(rows[1]!.payload).toMatchObject({ adjust_order_id: `${l.id}-WON`, custom_data: { value: 5000 } });
  });

  describe("when the lead is then lost", () => {
    async function googleOn(s: Setup) {
      const client = await as(s.owner);
      const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "GOOGLE", mode: "DEMO", externalUserId: "sample-google", accessTokenEnc: "x" } });
      const account = await prisma.adAccount.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, connectionId: conn.id, platform: "GOOGLE", externalId: "1234567890", name: "Google", currency: "INR", status: "ACTIVE" } });
      expect((await client.put(`${s.base}/conversions/google`).send({ adAccountId: account.id, conversionActionId: "987654321", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAccepted: true })).status).toBe(200);
      await sendPredicted(s);
      return client;
    }
    async function predictedSent(s: Setup) {
      const l = await lead(s, { platform: null, gclid: "Cj0KCQ-gclid" });
      await scoreLeads(s.workspace.id, [l.id]);
      const early = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: l.id, predicted: true } });
      expect(await deliverConversion(early.id)).toBe("SENT");
      return { l, early };
    }

    it("Data Manager (no retractions): restates the predicted conversion's value to 0, recorded in the Conversions log", async () => {
      const s = await setup();
      const client = await googleOn(s);
      const { l, early } = await predictedSent(s);
      expect((await client.patch(`${s.base}/leads/${l.id}`).send({ status: "LOST" })).status).toBe(200);
      const back = await prisma.conversionEvent.findUniqueOrThrow({ where: { destinationId_eventId: { destinationId: early.destinationId, eventId: `${l.id}-WON-x` } } });
      expect(back).toMatchObject({ predicted: true, stage: "WON", status: "QUEUED", eventName: "Converted (predicted) (retraction)" });
      expect(back.payload).toMatchObject({ adjust_order_id: `${l.id}-WON`, retract: true, gclid: "Cj0KCQ-gclid", custom_data: { value: 0 } });
      expect(await deliverConversion(back.id)).toBe("SENT");
      const log = await client.get(`${s.base}/conversions/events`);
      expect((log.body.events ?? log.body).find((e: { id: string }) => e.id === back.id)).toMatchObject({ predicted: true });
      // Once only.
      expect((await client.patch(`${s.base}/leads/${l.id}`).send({ status: "CONTACTED" })).status).toBe(200);
      expect((await client.patch(`${s.base}/leads/${l.id}`).send({ status: "LOST" })).status).toBe(200);
      expect(await prisma.conversionEvent.count({ where: { leadId: l.id, eventId: { endsWith: "-x" } } })).toBe(1);
    });

    it("legacy Google Ads API: a retraction that waits until the conversion is a day old", async () => {
      const s = await setup();
      const client = await googleOn(s);
      await prisma.workspace.update({ where: { id: s.workspace.id }, data: { googleUploadApi: "GOOGLE_ADS" } });
      const { l, early } = await predictedSent(s);
      expect((await client.patch(`${s.base}/leads/${l.id}`).send({ status: "LOST" })).status).toBe(200);
      const back = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: l.id, eventId: `${l.id}-WON-x` } });
      expect(await deliverConversion(back.id)).toBe("QUEUED");
      await prisma.conversionEvent.update({ where: { id: early.id }, data: { sentAt: new Date(Date.now() - 25 * 3600_000) } });
      expect(await deliverConversion(back.id)).toBe("SENT");
    });

    it("takes nothing back for a lead that really reached the stage, skips a predicted one still waiting, and logs that Meta can't retract", async () => {
      const s = await setup();
      const client = await googleOn(s);
      const { l: real } = await predictedSent(s);
      expect((await client.patch(`${s.base}/leads/${real.id}`).send({ status: "WON" })).status).toBe(200);
      expect((await client.patch(`${s.base}/leads/${real.id}`).send({ status: "LOST" })).status).toBe(200);
      expect(await prisma.conversionEvent.count({ where: { leadId: real.id, eventId: { endsWith: "-x" } } })).toBe(0);

      const waiting = await lead(s, { platform: null, gclid: "Cj0-other" });
      await scoreLeads(s.workspace.id, [waiting.id]);
      expect((await client.patch(`${s.base}/leads/${waiting.id}`).send({ status: "LOST" })).status).toBe(200);
      expect(await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: waiting.id, eventId: `${waiting.id}-WON` } })).toMatchObject({ status: "SKIPPED" });

      const t = await setup();
      const meta = await metaOn(t);
      await sendPredicted(t);
      const m = await lead(t);
      await scoreLeads(t.workspace.id, [m.id]);
      const sent = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: m.id, predicted: true } });
      expect(await deliverConversion(sent.id)).toBe("SENT");
      expect((await meta.patch(`${t.base}/leads/${m.id}`).send({ status: "LOST" })).status).toBe(200);
      expect(await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: m.id, eventId: `${m.id}-PREDICTED-x` } })).toMatchObject({ status: "SKIPPED", error: expect.stringMatching(/can't take back/) });
    });
  });
});
