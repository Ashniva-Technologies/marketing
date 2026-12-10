/**
 * Call tracking: connecting Exotel / Twilio, tracking numbers (per source and a DNI pool on a website), signed and
 * confirmed webhooks, leads (one per phone), missed-call alerts, the recording proxy, AI transcript + score (which
 * qualifies the lead) and calls per campaign. Every provider and AI call is a stub; nothing leaves the test.
 */
import { createHmac } from "node:crypto";
import { processCallAi, setCallAi, sweepCallAi, type AiJsonCall } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

const TW_SID = `AC${"a".repeat(32)}`;
const TW_TOKEN = "twilio-auth-token-0001";
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";
const today = () => new Date().toISOString().slice(0, 10);

let fetchMock: ReturnType<typeof vi.fn>;
/** Exotel's Call Details API, by CallSid */
let exotelCalls: Record<string, object>;

beforeEach(async () => {
  await resetDb();
  exotelCalls = {};
  fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(`https://api.twilio.com/2010-04-01/Accounts/${TW_SID}.json`)) return Response.json({ sid: TW_SID });
    if (/^https:\/\/api\.twilio\.com\/.*\/Recordings\/RE1\.mp3$/.test(url)) return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": "audio/mpeg", "content-length": "4" } });
    const ex = /^https:\/\/api\.in\.exotel\.com\/v1\/Accounts\/acme1\/Calls(?:\/([^/.]+)\.json)?/.exec(url);
    if (ex) {
      const auth = new Headers(init?.headers).get("authorization");
      if (auth !== `Basic ${Buffer.from("exo-key:exo-token").toString("base64")}`) return new Response("{}", { status: 401 });
      if (!ex[1]) return Response.json({ Calls: [] });
      const call = exotelCalls[ex[1]];
      return call ? Response.json({ Call: call }) : new Response("{}", { status: 404 });
    }
    return new Response("not stubbed", { status: 599 });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setCallAi({});
  delete process.env.AI_PROVIDER;
  process.env.AI_API_KEY = "";
});

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  return { owner, ...made, base };
}
type S = Awaited<ReturnType<typeof setup>>;

async function connectTwilio(s: S) {
  const res = await (await as(s.owner)).put(`${s.base}/calls/provider`).send({ provider: "twilio", accountSid: TW_SID, secret: TW_TOKEN });
  expect(res.status).toBe(201);
  expect(res.body.webhookPaths.events).toMatch(/^\/api\/inbound\/telephony\/ct_live_/);
  return res.body.webhookPaths as { events: string; voice: string };
}

/** Twilio's X-Twilio-Signature for a form POST to WEB_URL + path. */
function sign(path: string, params: Record<string, string>) {
  const data = `http://localhost:3100${path}` + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", TW_TOKEN).update(data).digest("base64");
}
async function twilio(path: string, params: Record<string, string>, signature = sign(path, params)) {
  return (await anon()).post(path).type("form").set("X-Twilio-Signature", signature).send(params);
}

describe("connecting a provider and tracking numbers", () => {
  it("checks the credentials, keeps the secret encrypted and only lets admins manage numbers", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const bad = await a.put(`${s.base}/calls/provider`).send({ provider: "exotel", accountSid: "acme1", apiKey: "exo-key", secret: "wrong", apiHost: "api.in.exotel.com" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/rejected/);
    await connectTwilio(s);
    const row = await prisma.callProvider.findFirstOrThrow();
    expect(row.secretEnc).not.toContain(TW_TOKEN);
    expect((await a.get(`${s.base}/calls/provider`)).body).toMatchObject({ connected: true, provider: "twilio", accountSid: TW_SID });
    expect((await a.get(`${s.base}/calls/provider`)).body.webhookPaths).toBeUndefined();

    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).post(`${s.base}/calls/numbers`).send({ number: "+91 80 4000 2222" })).status).toBe(403);
    const add = await a.post(`${s.base}/calls/numbers`).send({ number: "+91 80 4000 2222", label: "Meta ads", platform: "META", utmSource: "facebook" });
    expect(add.status).toBe(201);
    expect((await a.post(`${s.base}/calls/numbers`).send({ number: "080 4000 2222" })).status).toBe(400);
    expect((await a.post(`${s.base}/calls/numbers`).send({ number: "+91 80 4000 3333", kind: "pool" })).status).toBe(422);
    // AI needs a provider that can hear audio (none is configured in tests).
    expect((await a.patch(`${s.base}/calls/settings`).send({ aiEnabled: true })).status).toBe(400);
    expect((await a.patch(`${s.base}/calls/settings`).send({ forwardTo: "+91 98100 00001", missedCallAlert: true })).body.forwardTo).toBe("+91 98100 00001");
    expect(await prisma.auditLog.count({ where: { action: { startsWith: "calls." } } })).toBeGreaterThanOrEqual(3);
  });
});

describe("Twilio webhooks", () => {
  it("refuses unsigned calls, forwards with TwiML, and turns a missed call into a lead and an alert", async () => {
    const s = await setup();
    const hooks = await connectTwilio(s);
    const a = await as(s.owner);
    await a.patch(`${s.base}/calls/settings`).send({ forwardTo: "+91 98100 00001" });
    await a.post(`${s.base}/calls/numbers`).send({ number: "+91 80 4000 2222", label: "Meta ads", platform: "META" });

    const ring = { AccountSid: TW_SID, CallSid: "CA1", From: "+919811122334", To: "+918040002222", CallStatus: "ringing", Direction: "inbound" };
    expect((await twilio(hooks.voice, ring, "forged")).status).toBe(401);
    expect(await prisma.call.count()).toBe(0);
    const voice = await twilio(hooks.voice, ring);
    expect(voice.status).toBe(200);
    expect(voice.text).toContain("<Dial action=\"http://localhost:3100/api/inbound/telephony/");
    expect(voice.text).toContain("<Number>+919810000001</Number>");
    expect(voice.text).toContain('record="record-from-answer-dual"');

    // The <Dial action>: nobody picked up.
    const done = await twilio(hooks.events, { ...ring, CallStatus: "in-progress", DialCallStatus: "no-answer", DialCallDuration: "0" });
    expect(done.status).toBe(200);
    // Then the caller's own leg ends "completed": that must not turn the missed call into an answered one.
    await twilio(hooks.events, { ...ring, CallStatus: "completed", CallDuration: "25" });
    const call = await prisma.call.findFirstOrThrow();
    expect(call).toMatchObject({ status: "missed", answered: false, platform: "META", sourceLabel: "Meta ads", verified: true, newLead: true });
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: call.leadId! } });
    expect(lead).toMatchObject({ source: "Phone call", platform: "META", phone: "+919811122334" });
    const alert = await prisma.notification.findFirstOrThrow({ where: { type: "lead_sla.missed_call" } });
    expect(alert.title).toContain("Missed call");
    expect(alert.link).toBe(`/w/${s.workspace.id}/leads/calls?call=${call.id}`);

    // The same caller again, answered and recorded: the same lead.
    const again = { ...ring, CallSid: "CA2", From: "09811122334" };
    await twilio(hooks.voice, again);
    await twilio(hooks.events, { ...again, CallStatus: "in-progress", DialCallStatus: "completed", DialCallDuration: "95" });
    await twilio(hooks.events, { AccountSid: TW_SID, CallSid: "CA2", RecordingSid: "RE1", RecordingStatus: "completed", RecordingUrl: `https://api.twilio.com/2010-04-01/Accounts/${TW_SID}/Recordings/RE1` });
    const second = await prisma.call.findFirstOrThrow({ where: { externalId: "CA2" } });
    expect(second).toMatchObject({ status: "answered", durationSec: 95, leadId: lead.id, newLead: false });
    expect(second.recordingUrl).toContain("/Recordings/RE1");
    expect(await prisma.lead.count()).toBe(1);
    expect(await prisma.notification.count({ where: { type: "lead_sla.missed_call" } })).toBe(1);
    // Outgoing calls are not tracked; a call from another Twilio account is refused.
    expect((await twilio(hooks.events, { ...ring, CallSid: "CA3", Direction: "outbound-api" })).body.status).toBe("ignored");
    expect((await twilio(hooks.events, { ...ring, CallSid: "CA4", AccountSid: `AC${"b".repeat(32)}` })).status).toBe(403);

    // The list: full numbers and the recording for members who manage leads; masked for analysts.
    const list = await a.get(`${s.base}/calls?from=${today()}&to=${today()}`);
    expect(list.body.totals).toMatchObject({ calls: 2, answered: 1, missed: 1 });
    expect(list.body.calls[0]).toMatchObject({ from: "09811122334", hasRecording: true });
    expect(JSON.stringify(list.body)).not.toContain("api.twilio.com");
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const masked = await (await as(analyst)).get(`${s.base}/calls?from=${today()}&to=${today()}`);
    expect(masked.body.calls[0].from).toBe("••••2334");
    expect((await (await as(analyst)).get(`${s.base}/calls/${second.id}/recording`)).status).toBe(403);

    const audio = await a.get(`${s.base}/calls/${second.id}/recording`);
    expect(audio.status).toBe(200);
    expect(audio.headers["content-type"]).toBe("audio/mpeg");
    const [url, init] = fetchMock.mock.calls.find(([u]) => String(u).includes("/Recordings/RE1"))!;
    expect(String(url)).toMatch(/RE1\.mp3$/);
    expect(new Headers((init as RequestInit).headers).get("authorization")).toBe(`Basic ${Buffer.from(`${TW_SID}:${TW_TOKEN}`).toString("base64")}`);
  });
});

describe("Exotel webhooks", () => {
  it("confirms each call with Exotel's Call Details API and the listed source IPs", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const con = await a.put(`${s.base}/calls/provider`).send({ provider: "exotel", accountSid: "acme1", apiKey: "exo-key", secret: "exo-token", apiHost: "api.in.exotel.com" });
    expect(con.status).toBe(201);
    const hooks = con.body.webhookPaths as { events: string; voice: string };
    await a.patch(`${s.base}/calls/settings`).send({ forwardTo: "+91 98100 00001" });
    await a.post(`${s.base}/calls/numbers`).send({ number: "080 4000 5555", label: "Google search", platform: "GOOGLE" });

    // Passthru (GET) for a call Exotel doesn't know: refused.
    const forged = await (await anon()).get(`${hooks.events}?CallSid=fake1&CallFrom=09811100000&CallTo=08040005555&Direction=incoming&DialCallStatus=completed`);
    expect(forged.status).toBe(401);
    expect(await prisma.call.count()).toBe(0);

    exotelCalls.ex1 = {
      Sid: "ex1",
      From: "09811100000",
      To: "08040005555",
      PhoneNumberSid: "08040005555",
      Status: "completed",
      StartTime: "2026-12-09 10:30:00",
      Duration: "70",
      RecordingUrl: "https://recordings.exotel.com/acme1/ex1.mp3",
      Direction: "inbound",
      Details: { ConversationDuration: 52, Leg2Status: "completed" },
    };
    const connect = await (await anon()).get(`${hooks.voice}?CallSid=ex1&CallFrom=09811100000&CallTo=08040005555`);
    expect(connect.body).toEqual({ fetch_after_attempt: false, destination: { numbers: ["+919810000001"] } });
    const ok = await (await anon()).get(`${hooks.events}?CallSid=ex1&CallFrom=09811100000&CallTo=08040005555&Direction=incoming`);
    expect(ok.status).toBe(200);
    const call = await prisma.call.findFirstOrThrow();
    expect(call).toMatchObject({ provider: "exotel", status: "answered", durationSec: 52, verified: true, platform: "GOOGLE", recordingUrl: "https://recordings.exotel.com/acme1/ex1.mp3" });
    // IST wall-clock time
    expect(call.startedAt.toISOString()).toBe("2026-12-09T05:00:00.000Z");

    await a.patch(`${s.base}/calls/settings`).send({ allowedIps: "203.0.113.0/24" });
    expect((await (await anon()).get(`${hooks.events}?CallSid=ex1&CallFrom=09811100000`)).status).toBe(403);
  });
});

describe("dynamic number insertion", () => {
  it("credits a call to the visit that was shown the pool number, with its Google click", async () => {
    const s = await setup();
    const a = await as(s.owner);
    await connectTwilio(s);
    const hooks = (await a.post(`${s.base}/calls/provider/webhook`)).body.webhookPaths as { events: string; voice: string };
    const site = (await a.post(`${s.base}/site/properties`).send({ name: "Acme", domain: "acme.com" })).body as { id: string; publicKey: string };
    await a.patch(`${s.base}/site/properties/${site.id}/calls/settings`).send({ mainNumber: "+91 80 4000 1111", selector: "" });
    const { connection, adAccount } = await createConnection(s.org.id, { platform: "GOOGLE", workspaceId: s.workspace.id });
    const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "GOOGLE", externalId: "c-1", name: "Diwali Search", status: "ACTIVE" } });
    await prisma.metricDaily.create({ data: { date: new Date(`${today()}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, adAccountId: adAccount.id, campaignId: campaign.id, platform: "GOOGLE", spend: 900 } });
    void connection;

    const pool = await a.post(`${s.base}/calls/numbers`).send({ number: "+91 80 4000 7777", label: "Website pool", kind: "pool", propertyId: site.id });
    expect(pool.status).toBe(201);
    expect(await prisma.siteCallNumber.count({ where: { propertyId: site.id, archivedAt: null } })).toBe(1);

    const V = { v: "visitor0001", s: "session0001" };
    await (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain")
      .send(JSON.stringify({ k: site.publicKey, e: [{ t: "pageview", ...V, p: "/", us: "google", um: "cpc", uc: "Diwali Search", ci: "gclid", cv: "gclid-abc" }] }));
    const shown = await (await anon()).post("/api/collect/calls").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain")
      .send(JSON.stringify({ k: site.publicKey, ...V, us: "google", um: "cpc", uc: "Diwali Search", ci: "gclid" }));
    expect(shown.body.num).toBe("+91 80 4000 7777");

    const params = { AccountSid: TW_SID, CallSid: "CA9", From: "+919822233344", To: "+918040007777", CallStatus: "in-progress", Direction: "inbound", DialCallStatus: "completed", DialCallDuration: "60" };
    expect((await twilio(hooks.events, params)).status).toBe(200);
    const call = await prisma.call.findFirstOrThrow();
    expect(call).toMatchObject({ sessionId: "session0001", clickIdType: "gclid", clickId: "gclid-abc", platform: "GOOGLE", campaignId: campaign.id, campaignName: "Diwali Search" });
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: call.leadId! } });
    expect(lead).toMatchObject({ gclid: "gclid-abc", platform: "GOOGLE", campaignId: campaign.id });
    expect(await prisma.siteIdentity.count({ where: { propertyId: site.id, visitorId: "visitor0001" } })).toBe(1);

    await prisma.call.update({ where: { id: call.id }, data: { qualified: true } });
    const report = await a.get(`${s.base}/calls/by-campaign?from=${today()}&to=${today()}`);
    expect(report.status).toBe(200);
    expect(report.body.rows[0]).toMatchObject({ campaignId: campaign.id, calls: 1, answered: 1, qualified: 1, spend: 900, costPerQualifiedCall: 900 });

    // Removing the pool number takes it off the website too.
    expect((await a.delete(`${s.base}/calls/numbers/${pool.body.id}`)).status).toBe(204);
    expect(await prisma.siteCallNumber.count({ where: { propertyId: site.id, archivedAt: null } })).toBe(0);
  });
});

describe("AI transcript and score", () => {
  it("transcribes, scores, charges tokens and qualifies the lead; lasting problems stop without retrying", async () => {
    process.env.AI_PROVIDER = "GEMINI";
    process.env.AI_API_KEY = "test-key";
    const s = await setup();
    const hooks = await connectTwilio(s);
    const a = await as(s.owner);
    expect((await a.patch(`${s.base}/calls/settings`).send({ aiEnabled: true, qualifyLeads: true })).status).toBe(200);
    await a.post(`${s.base}/calls/numbers`).send({ number: "+91 80 4000 2222", platform: "META" });

    const transcribe = vi.fn(async () => ({ text: "Caller: Hi, what is the price of the 2BHK? Business: 60 lakh. Caller: Can I visit Saturday?", model: "gemini-test", inputTokens: 3000, outputTokens: 40 }));
    const score = vi.fn(async () => ({
      data: { intent: "2BHK price and site visit", qualified: true, summary: "Asked the price and booked a Saturday visit.", sentiment: "positive", outcome: "booked", nextStep: "Confirm the visit on WhatsApp." },
      model: "gemini-test",
      inputTokens: 500,
      outputTokens: 80,
    }));
    setCallAi({ transcribe, score: score as unknown as AiJsonCall });

    const base = { AccountSid: TW_SID, CallSid: "CA7", From: "+919833344455", To: "+918040002222", Direction: "inbound" };
    await twilio(hooks.events, { ...base, CallStatus: "in-progress", DialCallStatus: "completed", DialCallDuration: "120" });
    await twilio(hooks.events, { AccountSid: TW_SID, CallSid: "CA7", RecordingSid: "RE1", RecordingStatus: "completed", RecordingUrl: `https://api.twilio.com/2010-04-01/Accounts/${TW_SID}/Recordings/RE1` });
    const call = await prisma.call.findFirstOrThrow();
    expect(call.aiStatus).toBe("queued");

    expect(await processCallAi(call.id)).toBe("done");
    expect(transcribe).toHaveBeenCalledWith(expect.objectContaining({ mimeType: "audio/mpeg", seconds: 120 }));
    const scored = await prisma.call.findUniqueOrThrow({ where: { id: call.id } });
    expect(scored).toMatchObject({ aiStatus: "done", qualified: true, outcome: "booked", sentiment: "positive", nextStep: "Confirm the visit on WhatsApp." });
    expect(scored.transcript).toContain("2BHK");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: call.leadId! } })).status).toBe("QUALIFIED");
    const ledger = await prisma.aiTokenLedger.findMany({ where: { type: "USAGE" } });
    expect(ledger.map((l) => l.feature).sort()).toEqual(["calls.score", "calls.transcribe"]);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "lead.status_changed" } })).changes).toMatchObject({ source: { to: "AI call scoring" } });

    // Transcript only for members who manage leads.
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).get(`${s.base}/calls/${call.id}`)).body).toMatchObject({ summary: "Asked the price and booked a Saturday visit.", transcript: null });

    // Out of tokens: skipped with the reason, not retried.
    await prisma.organization.update({ where: { id: s.org.id }, data: { aiTokenBalance: 10 } });
    const rescore = await a.post(`${s.base}/calls/${call.id}/score`);
    expect(rescore.status).toBe(202);
    expect(await processCallAi(call.id)).toBe("skipped");
    expect((await prisma.call.findUniqueOrThrow({ where: { id: call.id } })).aiError).toMatch(/AI tokens/);

    // A passing provider error throws (the worker retries) until the last try, then the call is marked failed.
    await prisma.organization.update({ where: { id: s.org.id }, data: { aiTokenBalance: 100_000 } });
    await prisma.call.update({ where: { id: call.id }, data: { aiStatus: "queued", aiAttempts: 0, transcript: null } });
    setCallAi({ transcribe: vi.fn(async () => Promise.reject(new Error("socket hang up"))), score: score as unknown as AiJsonCall });
    await expect(processCallAi(call.id)).rejects.toThrow("socket hang up");
    expect(await processCallAi(call.id, { finalAttempt: true })).toBe("failed");

    // Stuck in the queue: the sweep queues it again.
    await prisma.call.update({ where: { id: call.id }, data: { aiStatus: "queued", aiAttempts: 1 } });
    await prisma.$executeRaw`UPDATE calls SET "updatedAt" = ${new Date(Date.now() - 3_600_000)} WHERE id = ${call.id}`;
    expect((await sweepCallAi()).requeued).toBe(1);
  });
});
