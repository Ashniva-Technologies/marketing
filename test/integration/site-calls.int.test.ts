/**
 * Call and WhatsApp tracking: click events, tracking numbers per source, the provider's call log
 * (matched back to the visit that was shown the number, with a lead), the report, and the script itself.
 */
import { sha256 } from "@ashniva/core";
import { beforeEach, describe, expect, it } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";
const today = () => new Date().toISOString().slice(0, 10);

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const res = await (await as(owner)).post(`${base}/site/properties`).send({ name: "Acme", domain: "acme.com" });
  expect(res.status).toBe(201);
  return { owner, ...made, base, site: res.body as { id: string; publicKey: string } };
}
type S = Awaited<ReturnType<typeof setup>>;

async function send(key: string, events: object[]) {
  return (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain").send(JSON.stringify({ k: key, e: events }));
}
async function showNumber(key: string, visit: object, origin = "https://acme.com") {
  const res = await (await anon()).post("/api/collect/calls").set("User-Agent", AGENT).set("Origin", origin).set("Content-Type", "text/plain").send(JSON.stringify({ k: key, ...visit }));
  expect(res.status).toBe(200);
  return res.body as { main?: string; num?: string; sel?: string };
}
const visitOf = (n: number, extra: object = {}) => ({ v: `visitor${n.toString().padStart(4, "0")}`, s: `session${n.toString().padStart(4, "0")}`, ...extra });

async function configure(s: S) {
  const a = await as(s.owner);
  expect((await a.patch(`${s.base}/site/properties/${s.site.id}/calls/settings`).send({ mainNumber: "+91 80 4000 1111", selector: "" })).status).toBe(200);
  const add = async (body: object) => {
    const r = await a.post(`${s.base}/site/properties/${s.site.id}/calls/numbers`).send(body);
    expect(r.status).toBe(201);
    return r.body as { id: string; number: string };
  };
  const google = await add({ number: "+91 80 4000 2222", label: "Google ads", matchSource: "google" });
  const meta = await add({ number: "+91 80 4000 3333", label: "Meta", matchSource: "facebook" });
  const rest = await add({ number: "+91 80 4000 4444", label: "Everyone else" });
  const hook = await a.post(`${s.base}/site/properties/${s.site.id}/calls/webhook`);
  expect(hook.status).toBe(201);
  return { google, meta, rest, token: hook.body.token as string };
}
const calls = (token: string) => `/api/inbound/calls/${token}`;

describe("call and WhatsApp clicks", () => {
  it("stores them, treats them as real activity and keeps forged phone calls out", async () => {
    const s = await setup();
    const V = { v: "visitor0001", s: "session0001" };
    await send(s.site.publicKey, [
      { t: "pageview", ...V, p: "/", us: "google", um: "cpc", r: "" },
      { t: "event", ...V, n: "call_click", p: "/", us: "google", um: "cpc", ci: null, pr: { num: "+918040001111", host: null } },
      { t: "event", ...V, n: "whatsapp_click", p: "/pricing", pr: { num: "918040001111", host: "wa.me" } },
      { t: "event", ...V, n: "call_click", p: "/", pr: { num: "9".repeat(30), host: null } },
      { t: "event", ...V, n: "call", p: "/", pr: { answered: true, sec: 90 } },
    ]);
    // A visit that only clicked a call button did not bounce.
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/" }, { t: "event", v: "visitor0002", s: "session0002", n: "call_click", p: "/", pr: { num: "+918040001111", host: null } }]);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0003", s: "session0003", p: "/" }]);
    const names = (await prisma.siteEvent.findMany({ where: { type: "event" }, orderBy: { createdAt: "asc" } })).map((e) => e.name);
    expect(names.filter((x) => x === "call_click")).toHaveLength(2);
    expect(names).toContain("whatsapp_click");
    expect(names).not.toContain("call");
    expect((await prisma.siteEvent.findFirstOrThrow({ where: { name: "call_click", sessionId: "session0001" } })).utmSource).toBe("google");

    const a = await as(s.owner);
    await a.patch(`${s.base}/site/properties/${s.site.id}`).send({ goals: [{ id: "g1", name: "Call taps", type: "event", match: "call_click" }] });
    const o = await a.get(`${s.base}/site/properties/${s.site.id}/overview?from=${today()}&to=${today()}`);
    expect(o.body.goals[0]).toMatchObject({ conversions: 2 });
    expect(o.body.kpis.bounceRate).toBeCloseTo(1 / 3);
  });
});

describe("tracking numbers", () => {
  it("are managed by owners, with sensible checks", async () => {
    const s = await setup();
    const c = await configure(s);
    const a = await as(s.owner);
    const url = `${s.base}/site/properties/${s.site.id}/calls`;
    const list = await a.get(`${url}/settings`);
    expect(list.body).toMatchObject({ mainNumber: "+91 80 4000 1111", webhookReady: true });
    expect(list.body.numbers).toHaveLength(3);
    expect((await a.post(`${url}/numbers`).send({ number: "080-4000-2222" })).status).toBe(400);
    expect((await a.post(`${url}/numbers`).send({ number: "+91 80 4000 1111" })).status).toBe(400);
    expect((await a.post(`${url}/numbers`).send({ number: "abc" })).status).toBe(422);
    expect((await a.patch(`${url}/numbers/${c.rest.id}`).send({ label: "General" })).body.label).toBe("General");
    expect((await a.delete(`${url}/numbers/${c.rest.id}`)).status).toBe(204);
    expect((await a.get(`${url}/settings`)).body.numbers).toHaveLength(2);

    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const b = await as(analyst);
    expect((await b.get(`${url}/settings`)).status).toBe(200);
    expect((await b.post(`${url}/numbers`).send({ number: "+91 80 4000 9999" })).status).toBe(403);
    expect((await b.post(`${url}/webhook`)).status).toBe(403);
  });

  it("are handed out by source and stay the same for a visit", async () => {
    const s = await setup();
    const c = await configure(s);
    const k = s.site.publicKey;
    const g = await showNumber(k, { ...visitOf(1), us: "Google", um: "cpc" });
    expect(g).toMatchObject({ main: "+91 80 4000 1111", num: c.google.number });
    expect((await showNumber(k, { ...visitOf(1), us: "facebook" })).num).toBe(c.google.number);
    expect((await showNumber(k, { ...visitOf(2), us: "facebook", um: "paid_social" })).num).toBe(c.meta.number);
    // No rule matches: the general number.
    expect((await showNumber(k, { ...visitOf(3), r: "https://news.example/story" })).num).toBe(c.rest.number);
    expect(await prisma.siteCallAssignment.count()).toBe(3);
  });

  it("are not shown without a main number, to other websites, to crawlers or on a removed site", async () => {
    const s = await setup();
    const a = await as(s.owner);
    await a.post(`${s.base}/site/properties/${s.site.id}/calls/numbers`).send({ number: "+91 80 4000 2222" });
    expect(await showNumber(s.site.publicKey, visitOf(1))).toEqual({});
    await a.patch(`${s.base}/site/properties/${s.site.id}/calls/settings`).send({ mainNumber: "+91 80 4000 1111" });
    expect(await showNumber(s.site.publicKey, visitOf(1), "https://evil.example")).toEqual({});
    const bot = await (await anon()).post("/api/collect/calls").set("User-Agent", "Googlebot/2.1").set("Origin", "https://acme.com").set("Content-Type", "text/plain").send(JSON.stringify({ k: s.site.publicKey, ...visitOf(2) }));
    expect(bot.body).toEqual({});
    expect((await showNumber(s.site.publicKey, visitOf(3))).num).toBe("+91 80 4000 2222");
    expect((await (await anon()).post("/api/collect/calls").set("Content-Type", "text/plain").send("nope")).status).toBe(400);
  });
});

describe("the call log webhook", () => {
  it("refuses a wrong address and the old address after a new one is made", async () => {
    const s = await setup();
    const c = await configure(s);
    expect((await (await anon()).post(calls("cw_live_nothing")).send({ from: "1", to: "2" })).status).toBe(401);
    expect((await (await anon()).get(calls(c.token))).status).toBe(200);
    const fresh = await (await as(s.owner)).post(`${s.base}/site/properties/${s.site.id}/calls/webhook`);
    expect((await (await anon()).post(calls(c.token)).send({ from: "9876543210", to: c.google.number })).status).toBe(401);
    expect((await (await anon()).post(calls(fresh.body.token)).send({ from: "9876543210", to: c.google.number })).status).toBe(201);
    // Only a hash is stored.
    const row = await prisma.siteProperty.findFirstOrThrow();
    expect(row.callTokenHash).toBe(sha256(fresh.body.token));
  });

  it("ties a call to the visit that was shown the number, with a lead that the visit traces back to", async () => {
    const s = await setup();
    const c = await configure(s);
    const k = s.site.publicKey;
    await send(k, [{ t: "pageview", ...visitOf(1), p: "/landing", us: "google", um: "cpc", uc: "winter-sale", ci: "gclid", cv: "x", r: "" }]);
    await showNumber(k, { ...visitOf(1), us: "google", um: "cpc", uc: "winter-sale", ci: "gclid" });

    // Exotel style: form encoded, other field names.
    const res = await (await anon()).post(calls(c.token)).type("form").send({ CallSid: "abc123", CallFrom: "09876543210", CallTo: c.google.number.replace(/\D/g, ""), Status: "completed", DialCallDuration: "75", Direction: "incoming", StartTime: new Date().toISOString() });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "logged", matched: true });

    const call = await prisma.siteCall.findFirstOrThrow();
    expect(call).toMatchObject({ answered: true, durationSec: 75, visitorId: "visitor0001", sessionId: "session0001", externalId: "abc123" });
    expect(call.fromMasked).toBe("••••3210");
    const ev = await prisma.siteEvent.findFirstOrThrow({ where: { name: "call" } });
    expect(ev).toMatchObject({ visitorId: "visitor0001", sessionId: "session0001", type: "event" });
    const lead = await prisma.lead.findFirstOrThrow();
    expect(lead).toMatchObject({ source: "Phone call", phone: "09876543210", campaignName: "winter-sale", status: "NEW", workspaceId: s.workspace.id });
    expect(call.leadId).toBe(lead.id);
    expect(await prisma.siteIdentity.count({ where: { visitorId: "visitor0001", phoneHash: sha256("9876543210") } })).toBe(1);

    // The lead's journey now shows the visit that made the call.
    const j = await (await as(s.owner)).get(`${s.base}/site/leads/${lead.id}/journey`);
    expect(j.body).toMatchObject({ found: true, firstChannel: "paid", firstCampaign: "winter-sale" });
    expect(j.body.events.map((e: { name: string | null }) => e.name)).toContain("call");

    // The provider retries: stored once.
    const again = await (await anon()).post(calls(c.token)).send({ CallSid: "abc123", CallFrom: "09876543210", CallTo: c.google.number });
    expect(again.body).toEqual({ status: "duplicate" });
    expect(await prisma.siteCall.count()).toBe(1);
    expect(await prisma.lead.count()).toBe(1);
  });

  it("sends a caller's new lead to Meta and Google, tied to the ad click of the visit that made the call", async () => {
    const s = await setup();
    const c = await configure(s);
    const k = s.site.publicKey;
    const meta = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "META", mode: "DEMO", externalUserId: "sample-meta", accessTokenEnc: "x" } });
    const google = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "GOOGLE", mode: "DEMO", externalUserId: "sample-google", accessTokenEnc: "x" } });
    const dest = (platform: "META" | "GOOGLE", connectionId: string) =>
      prisma.conversionDestination.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform, connectionId, datasetId: "123456789", mappings: {}, enabled: true, privacyAckAt: new Date() } });
    await dest("META", meta.id);
    await dest("GOOGLE", google.id);

    await send(k, [{ t: "pageview", ...visitOf(1), p: "/", us: "google", um: "cpc", ci: "gclid", cv: "Cj0-call-gclid", r: "" }]);
    await showNumber(k, { ...visitOf(1), us: "google", um: "cpc", ci: "gclid" });
    await send(k, [{ t: "pageview", ...visitOf(2), p: "/", us: "facebook", um: "paid", ci: "fbclid", cv: "IwAR-call", r: "" }]);
    await showNumber(k, { ...visitOf(2), us: "facebook", um: "paid", ci: "fbclid" });
    const at = new Date(Date.now() - 60_000);
    const ring = (id: string, from: string, to: string) => anon().then((x) => x.post(calls(c.token)).send({ CallSid: id, From: from, To: to, CallStatus: "completed", CallDuration: 30, StartTime: at.toISOString() }));
    expect((await ring("g-1", "+91 98111 22222", c.google.number)).body).toMatchObject({ matched: true });
    expect((await ring("m-1", "098222 33333", c.meta.number)).body).toMatchObject({ matched: true });
    // No visit, so no ad click to tie it to: nothing is sent.
    expect((await ring("x-1", "+91 98333 44444", "+91 80 4000 1111")).body).toMatchObject({ matched: false });

    const rows = await prisma.conversionEvent.findMany({ include: { destination: true } });
    expect(rows).toHaveLength(2);
    const g = rows.find((r) => r.destination.platform === "GOOGLE")!;
    const m = rows.find((r) => r.destination.platform === "META")!;
    const leadOf = async (phone: string) => (await prisma.lead.findFirstOrThrow({ where: { phone } })).id;
    expect(g).toMatchObject({ leadId: await leadOf("+91 98111 22222"), stage: "NEW", status: "QUEUED", matchKeys: ["gclid"] });
    expect(g.payload).toMatchObject({ gclid: "Cj0-call-gclid" });
    expect(Math.abs(g.eventTime.getTime() - at.getTime())).toBeLessThan(1000);
    expect(m).toMatchObject({ leadId: await leadOf("098222 33333"), stage: "NEW", status: "QUEUED" });
    expect(m.matchKeys).toEqual(expect.arrayContaining(["phone", "fbc"]));
    expect((m.payload as { user_data: { fbc?: string } }).user_data.fbc).toMatch(/^fb\.1\.\d+\.IwAR-call$/);
  });

  it("understands JSON from other providers, and links a caller who is already a lead", async () => {
    const s = await setup();
    const c = await configure(s);
    const existing = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:1", fields: {}, createdTime: new Date(), phone: "+91 98765 43210", name: "Rahul" } });
    // Knowlarity style
    const k1 = await (await anon()).post(calls(c.token)).send({ customer_number: "+919876543210", knowlarity_number: c.meta.number, call_duration: "0", business_call_type: "Missed", uuid: "k-1", start_time: "2026-12-09 10:30:00" });
    expect(k1.status).toBe(201);
    expect(k1.body).toMatchObject({ matched: false, leadId: existing.id });
    // Twilio style, nested under data, and time as unix seconds
    const t1 = await (await anon()).post(calls(c.token)).send({ data: { CallSid: "CA1", From: "+14155550123", To: c.rest.number, CallStatus: "no-answer", CallDuration: 0, Timestamp: Math.floor(Date.now() / 1000) } });
    expect(t1.status).toBe(201);
    const rows = await prisma.siteCall.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.answered)).toEqual([false, false]);
    expect(await prisma.lead.count()).toBe(2);
    expect((await prisma.lead.findFirstOrThrow({ where: { source: "Phone call" } })).fields).toMatchObject({ "Call answered": ["no"] });
  });

  it("reads Exotel's Passthru GET, Twilio's form status callback and Knowlarity's fields as their docs name them", async () => {
    const s = await setup();
    const c = await configure(s);
    const a = await anon();
    // Exotel Passthru: GET with query parameters; CallType is the outcome, CallStatus only the live state.
    const exo = await a.get(calls(c.token)).query({ CallSid: "exo-1", CallFrom: "09876500001", CallTo: "08040002222", From: "09876500001", To: "08040002222", Direction: "incoming", CallStatus: "in-progress", CallType: "call-attempt", DialCallDuration: "0", StartTime: "2026-12-09 10:30:00" });
    expect(exo.status).toBe(200);
    expect(exo.body).toMatchObject({ status: "logged" });
    const exoDone = await a.get(calls(c.token)).query({ CallSid: "exo-2", From: "09876500002", To: "08040002222", Direction: "incoming", CallType: "completed", DialCallStatus: "completed", DialCallDuration: "42" });
    expect(exoDone.body).toMatchObject({ status: "logged" });
    // Twilio status callback: form encoded; Duration is minutes, CallDuration seconds.
    const tw = await a.post(calls(c.token)).type("form").send({ CallSid: "CA9", AccountSid: "AC1", From: "+14155550199", To: c.rest.number.replace(/\D/g, ""), Caller: "+14155550199", Called: c.rest.number, CallStatus: "completed", Direction: "inbound", Duration: "2", CallDuration: "75", Timestamp: new Date().toUTCString() });
    expect(tw.status).toBe(201);
    // Knowlarity: dispnumber is the number called, destination the agent's phone; an unknown status falls back to talk time.
    const kn = await a.post(calls(c.token)).send({ uuid: "kn-1", caller_id: "+919876500003", dispnumber: c.meta.number, destination: "+919999900000", call_duration: "31", business_call_type: "Phone" });
    expect(kn.status).toBe(201);
    const by = async (id: string) => prisma.siteCall.findFirstOrThrow({ where: { externalId: id } });
    expect(await by("exo-1")).toMatchObject({ answered: false, durationSec: 0, toNumber: "08040002222" });
    expect(await by("exo-2")).toMatchObject({ answered: true, durationSec: 42 });
    expect(await by("CA9")).toMatchObject({ answered: true, durationSec: 75 });
    expect(await by("kn-1")).toMatchObject({ answered: true, durationSec: 31, toNumber: c.meta.number });
    // A bare GET is still the address check.
    expect((await a.get(calls(c.token))).body).toMatchObject({ status: "ok" });
  });

  it("reads Exotel's and Knowlarity's zone-less times as IST, even on a UTC server, so a late callback keeps its time", async () => {
    const s = await setup();
    const c = await configure(s);
    const tz = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      const at = Date.now() - 2 * 3_600_000;
      const ist = new Date(at + 330 * 60_000).toISOString().slice(0, 19).replace("T", " ");
      const a = await anon();
      await a.get(calls(c.token)).query({ CallSid: "exo-late", CallFrom: "09876500001", CallTo: "08040002222", Direction: "incoming", CallType: "completed", DialCallDuration: "20", StartTime: ist, CurrentTime: ist });
      await a.post(calls(c.token)).send({ uuid: "kn-late", customer_number: "+919876500004", knowlarity_number: c.meta.number, call_duration: "12", start_time: ist });
      for (const id of ["exo-late", "kn-late"]) {
        const row = await prisma.siteCall.findFirstOrThrow({ where: { externalId: id } });
        expect(Math.abs(row.calledAt.getTime() - at), id).toBeLessThan(1000);
      }
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });

  it("logs calls to the main number or from a hidden number without a visit, and ignores outgoing calls", async () => {
    const s = await setup();
    const c = await configure(s);
    const a = await anon();
    const main = await a.post(calls(c.token)).send({ from: "9876500000", to: "+91 80 4000 1111", duration: 30, id: "m1" });
    expect(main.body).toMatchObject({ status: "logged", matched: false });
    const hidden = await a.post(calls(c.token)).send({ to: c.google.number, answered: "true", id: "h1" });
    expect(hidden.body).toMatchObject({ matched: false, leadId: null });
    expect((await prisma.siteCall.findFirstOrThrow({ where: { externalId: "h1" } })).answered).toBe(true);
    expect((await a.post(calls(c.token)).send({ from: c.google.number, to: "9876500000", direction: "outbound" })).body.status).toBe("ignored");
    expect((await a.post(calls(c.token)).send({ from: "9876500000" })).status).toBe(400);
    expect((await a.post(calls(c.token)).send({})).status).toBe(400);
    expect(await prisma.siteEvent.count({ where: { name: "call" } })).toBe(0);
    expect(await prisma.siteCall.count()).toBe(2);
  });

  it("does not credit a call to a visit that saw the number long before", async () => {
    const s = await setup();
    const c = await configure(s);
    await showNumber(s.site.publicKey, { ...visitOf(1), us: "google" });
    await prisma.siteCallAssignment.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 3_600_000) } });
    const res = await (await anon()).post(calls(c.token)).send({ from: "9876543210", to: c.google.number, id: "late" });
    expect(res.body.matched).toBe(false);
  });
});

describe("the Calls & WhatsApp report", () => {
  it("counts taps and calls by source, and the pages the taps happened on", async () => {
    const s = await setup();
    const c = await configure(s);
    const k = s.site.publicKey;
    await send(k, [
      { t: "pageview", ...visitOf(1), p: "/", us: "google", um: "cpc", uc: "winter", ci: "gclid", r: "" },
      { t: "event", ...visitOf(1), n: "call_click", p: "/", pr: { num: "+918040002222", host: null } },
      { t: "event", ...visitOf(1), n: "whatsapp_click", p: "/pricing", pr: { num: null, host: "wa.me" } },
      { t: "pageview", ...visitOf(2), p: "/", r: "" },
      { t: "event", ...visitOf(2), n: "call_click", p: "/", pr: { num: "+918040001111", host: null } },
    ]);
    await showNumber(k, { ...visitOf(1), us: "google", um: "cpc", uc: "winter", ci: "gclid" });
    await (await anon()).post(calls(c.token)).send({ from: "9876543210", to: c.google.number, status: "completed", duration: 40, id: "r1" });
    await (await anon()).post(calls(c.token)).send({ from: "9876500001", to: "+91 80 4000 1111", duration: 0, id: "r2" });

    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/calls/report?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ callClicks: 2, whatsappClicks: 1, calls: 2, answered: 1, unmatched: 1 });
    expect(res.body.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "winter", callClicks: 1, whatsappClicks: 1, calls: 1, answered: 1 }),
      expect.objectContaining({ label: "Direct", callClicks: 1, calls: 0 }),
      expect.objectContaining({ label: "Unknown source", calls: 1 }),
    ]));
    expect(res.body.pages).toEqual(expect.arrayContaining([{ path: "/", callClicks: 2, whatsappClicks: 0 }, { path: "/pricing", callClicks: 0, whatsappClicks: 1 }]));
    expect(res.body.recent).toHaveLength(2);
    expect(res.body.recent.find((r: { answered: boolean }) => r.answered)).toMatchObject({ label: "winter", from: "••••3210" });
  });

  it("is never readable from another organization", async () => {
    const s = await setup();
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const res = await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/calls/report?from=${today()}&to=${today()}`);
    expect(res.status).toBe(404);
  });
});

describe("the script in a page", () => {
  async function page(html: string, fetchStub: (url: string, init?: { body?: string }) => unknown) {
    const { JSDOM } = (await import("jsdom")) as unknown as { JSDOM: new (html: string, opts: object) => { window: Record<string, any> } };
    const script = await (await anon()).get("/api/a.js");
    const sent: { url: string; body: string }[] = [];
    const dom = new JSDOM(`<!doctype html><html><head></head><body>${html}<script data-key="pk_live_testkey0001" data-api="http://localhost/api/collect">${script.text}</script></body></html>`, {
      url: "https://acme.com/?utm_source=google&utm_medium=cpc&utm_campaign=winter&gclid=g1",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      beforeParse(w: Record<string, any>) {
        w.fetch = async (url: string, init?: { body?: string }) => {
          sent.push({ url, body: init?.body ?? "" });
          const out = fetchStub(url, init);
          return { json: async () => out };
        };
      },
    });
    return { w: dom.window, sent, doc: dom.window.document as Document };
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("swaps the main number, in text and phone links, for this visit's tracking number", async () => {
    const { doc, sent } = await page(`<p id="a">Call us: +91 80 4000 1111</p><a id="b" href="tel:+918040001111">080 4000 1111</a><a id="c" href="tel:+912222222222">Other</a><p>Ref 123456789012345</p>`, (url) =>
      url.endsWith("/collect/calls") ? { main: "+91 80 4000 1111", sel: "", num: "+91 80 4000 2222" } : {},
    );
    await wait(500);
    expect(sent.some((x) => x.url.endsWith("/api/collect/calls") && JSON.parse(x.body).us === "google" && JSON.parse(x.body).ci === "gclid")).toBe(true);
    expect(doc.getElementById("a")!.textContent).toBe("Call us: +91 80 4000 2222");
    expect(doc.getElementById("b")!.getAttribute("href")).toBe("tel:+918040002222");
    expect(doc.getElementById("b")!.textContent).toBe("+91 80 4000 2222");
    expect(doc.getElementById("c")!.getAttribute("href")).toBe("tel:+912222222222");
  });

  it("swaps only what a selector names, whatever the text says", async () => {
    const { doc } = await page(`<a id="x" class="cta" href="tel:08040001111">Call now</a><p class="phone">1800 000</p><p id="o">+91 80 4000 1111</p>`, () => ({ main: "+91 80 4000 1111", sel: ".cta, .phone", num: "+91 80 4000 2222" }));
    await wait(500);
    expect(doc.getElementById("x")!.getAttribute("href")).toBe("tel:+918040002222");
    expect(doc.querySelector(".phone")!.textContent).toBe("+91 80 4000 2222");
    expect(doc.getElementById("o")!.textContent).toBe("+91 80 4000 1111");
  });

  it("reports taps on phone and WhatsApp links, and nothing else", async () => {
    const { doc, w, sent } = await page(`<a id="t" href="tel:+91 98765 43210">Call</a><a id="w" href="https://wa.me/919876543210?text=hello+there">Chat</a><a id="o" href="https://example.org/">Other</a>`, () => ({}));
    await wait(100);
    for (const id of ["t", "w", "o"]) doc.getElementById(id)!.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(100);
    const events = sent.filter((x) => x.url.endsWith("/api/collect")).flatMap((x) => (JSON.parse(x.body) as { e: { n?: string; pr?: Record<string, unknown>; us?: string }[] }).e).filter((e) => e.n === "call_click" || e.n === "whatsapp_click");
    expect(events.map((e) => e.n)).toEqual(["call_click", "whatsapp_click"]);
    expect(events[0]).toMatchObject({ us: "google", pr: { num: "+919876543210", host: null } });
    expect(events[1]!.pr).toEqual({ num: "919876543210", host: "wa.me" });
    // Nothing from the message text leaves the page.
    expect(JSON.stringify(events)).not.toContain("hello");
  });
});
