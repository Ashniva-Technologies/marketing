/**
 * Server-side tracking: the first-party visitor cookie, client IPs through a site's own trusted proxy only,
 * events from a site's backend with a per-site secret, website events to Meta (deduplicated with the pixel on
 * the event id), and bot, spam and excluded-visitor filtering with its per-day count.
 */
import { deliverConversion, sha256, sharedRedis, WEBSITE_EVENT_HOLD_MS } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countFiltered, dailyHash, localDay, resetBursts } from "../../apps/api/src/lib/site-filter";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  resetBursts();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
});

const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
// Filtered visits are counted per day in the workspace's time zone (the factory's workspaces are in India).
const today = () => localDay("Asia/Kolkata");
const V = { v: "visitor0001", s: "session0001" };

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const res = await (await as(owner)).post(`${base}/site/properties`).send({ name: "Acme", domain: "acme.com" });
  expect(res.status).toBe(201);
  const site = res.body as { id: string; publicKey: string };
  return { owner, ...made, base, site, settings: `${base}/site/properties/${site.id}/server-side` };
}
type S = Awaited<ReturnType<typeof setup>>;

function send(key: string, events: object[], headers: Record<string, string> = {}) {
  return anon().then((a) => {
    let r = a.post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain");
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return r.send(JSON.stringify({ k: key, e: events }));
  });
}

async function turnOnMeta(s: S) {
  const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
  await prisma.conversionDestination.create({
    data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "META", connectionId: connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true, privacyAckAt: new Date() },
  });
  const res = await (await as(s.owner)).patch(s.settings).send({ metaWebsiteEvents: true });
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ metaWebsiteEvents: true, metaDestinationEnabled: true });
}

const filtered = async (s: S) => (await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/filtered?from=${today()}&to=${today()}`)).body as { bots: number; spam: number; excluded: number; total: number };

describe("first-party mode", () => {
  it("sets an HttpOnly 13-month visitor cookie on same-origin requests only, and uses it for events", async () => {
    const s = await setup();
    const a = await anon();
    const first = await a.get(`/api/collect/id?k=${s.site.publicKey}&v=fromstorage01`).set("Sec-Fetch-Site", "same-origin").set("Referer", "https://acme.com/");
    expect(first.body).toEqual({ v: "fromstorage01" });
    const cookie = String(first.headers["set-cookie"]);
    expect(cookie).toMatch(/^_ash_vid=fromstorage01; Path=\/; Max-Age=34128000; HttpOnly; SameSite=Lax; Secure/);
    expect(first.headers["cache-control"]).toBe("no-store");

    // The cookie wins over what the script has in storage (Safari cleared it), and is refreshed.
    const again = await a.get(`/api/collect/id?k=${s.site.publicKey}&v=newstorage999`).set("Sec-Fetch-Site", "same-origin").set("Cookie", "_ash_vid=fromstorage01");
    expect(again.body).toEqual({ v: "fromstorage01" });
    expect(String(again.headers["set-cookie"])).toContain("_ash_vid=fromstorage01");

    // Cross-site (third-party) or an unknown key: no cookie at all.
    const cross = await a.get(`/api/collect/id?k=${s.site.publicKey}&v=fromstorage01`).set("Sec-Fetch-Site", "cross-site");
    expect(cross.body).toEqual({ v: null });
    expect(cross.headers["set-cookie"]).toBeUndefined();
    expect((await a.get(`/api/collect/id?k=pk_live_nope000000&v=x1234567890`).set("Sec-Fetch-Site", "same-origin")).body).toEqual({ v: null });

    expect((await send(s.site.publicKey, [{ t: "pageview", v: "newstorage999", s: "session0001", p: "/" }], { Cookie: "_ash_vid=fromstorage01", "Sec-Fetch-Site": "same-origin" })).status).toBe(204);
    const row = await prisma.siteEvent.findFirstOrThrow({ where: { propertyId: s.site.id } });
    expect(row.visitorId).toBe("fromstorage01");
  });

  it("believes X-Forwarded-For only from the site's listed proxies", async () => {
    const s = await setup();
    const a = await as(s.owner);
    // The visitor 203.0.113.50 is the team's office; the site's proxy is 198.51.100.7.
    expect((await a.patch(s.settings).send({ excludedIps: ["203.0.113.50"] })).status).toBe(200);
    const proxied = { "X-Forwarded-For": "203.0.113.50, 198.51.100.7", "Sec-Fetch-Site": "same-origin" };

    // Proxy not listed: the forwarded address is not believed, so the visit counts.
    await send(s.site.publicKey, [{ t: "pageview", ...V, p: "/" }], proxied);
    expect(await prisma.siteEvent.count()).toBe(1);

    expect((await a.patch(s.settings).send({ trustedProxies: ["198.51.100.0/24"] })).status).toBe(200);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/" }], proxied);
    expect(await prisma.siteEvent.count()).toBe(1);
    expect(await filtered(s)).toEqual({ bots: 0, spam: 0, excluded: 1, total: 1 });

    // A visitor who forges the header directly, without the proxy, is not excluded or trusted either.
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0003", s: "session0003", p: "/" }], { "X-Forwarded-For": "203.0.113.50, 192.0.2.9" });
    expect(await prisma.siteEvent.count()).toBe(2);
  });

  it("believes the visitor address only from a proxy that sends the site's proxy secret", async () => {
    const s = await setup();
    const a = await as(s.owner);
    expect((await a.patch(s.settings).send({ excludedIps: ["203.0.113.50"] })).status).toBe(200);
    // The office 203.0.113.50 visits through a Cloudflare Worker (104.16.1.1): anyone's Worker could send that.
    const viaWorker = (secret?: string) => ({ "X-Forwarded-For": "203.0.113.50, 104.16.1.1", "Sec-Fetch-Site": "same-origin", ...(secret ? { "X-Ashniva-Proxy": secret } : {}) });

    const made = await a.post(`${s.settings}/proxy-secret`);
    expect(made.status).toBe(201);
    const secret = made.body.secret as string;
    expect(secret).toMatch(/^px_/);
    expect((await a.get(s.settings)).body.proxySecretReady).toBe(true);
    expect((await prisma.siteProperty.findUniqueOrThrow({ where: { id: s.site.id } })).proxySecretHash).toBe(sha256(secret));

    // Without the secret, or with a wrong one, the forwarded address is not believed: the visit counts.
    await send(s.site.publicKey, [{ t: "pageview", ...V, p: "/" }], viaWorker());
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/" }], viaWorker("px_guessedguessedguessed"));
    expect(await prisma.siteEvent.count()).toBe(2);
    // With it, the office address is known and left out.
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0003", s: "session0003", p: "/" }], viaWorker(secret));
    expect(await prisma.siteEvent.count()).toBe(2);
    expect((await filtered(s)).excluded).toBe(1);

    // Replacing it stops the old one at once; removing it too.
    const next = (await a.post(`${s.settings}/proxy-secret`)).body.secret as string;
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0004", s: "session0004", p: "/" }], viaWorker(secret));
    expect(await prisma.siteEvent.count()).toBe(3);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0005", s: "session0005", p: "/" }], viaWorker(next));
    expect(await prisma.siteEvent.count()).toBe(3);
    expect((await a.delete(`${s.settings}/proxy-secret`)).status).toBe(204);
    expect((await a.get(s.settings)).body.proxySecretReady).toBe(false);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0006", s: "session0006", p: "/" }], viaWorker(next));
    expect(await prisma.siteEvent.count()).toBe(4);
  });

  it("validates the settings and keeps them to people who manage integrations", async () => {
    const s = await setup();
    const a = await as(s.owner);
    expect((await a.patch(s.settings).send({ trustedProxies: ["not-an-ip"] })).status).toBe(422);
    expect((await a.patch(s.settings).send({ excludedIps: ["cloudflare"] })).status).toBe(422);
    // Any Cloudflare customer can send from Cloudflare's addresses: the proxy secret replaces the old keyword.
    expect((await a.patch(s.settings).send({ trustedProxies: ["cloudflare"] })).status).toBe(422);
    expect((await a.patch(s.settings).send({ firstPartyPath: "/a/b" })).status).toBe(422);
    const ok = await a.patch(s.settings).send({ firstPartyPath: "/_a", trustedProxies: ["2001:db8::/32"], excludedReferrers: ["https://www.Rival.com/page"] });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ firstPartyPath: "/_a", trustedProxies: ["2001:db8::/32"], excludedReferrers: ["rival.com"], secretReady: false, proxySecretReady: false });

    const viewer = await createUser();
    await addMember(s.org.id, viewer, "ANALYST", [s.workspace.id]);
    const v = await as(viewer);
    expect((await v.get(s.settings)).status).toBe(200);
    expect((await v.patch(s.settings).send({ metaWebsiteEvents: true })).status).toBe(403);
    expect((await v.post(`${s.settings}/secret`)).status).toBe(403);
    expect((await v.post(`${s.settings}/proxy-secret`)).status).toBe(403);

    const stranger = await createUser();
    const other = await createOrg(stranger);
    expect((await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/server-side`)).status).toBe(404);
  });
});

describe("events from the site's backend", () => {
  it("needs the site's secret, stores pageviews and leads, and stops working once the secret is replaced", async () => {
    const s = await setup();
    const a = await anon();
    const body = {
      events: [
        { type: "pageview", url: "https://acme.com/offer?utm_source=facebook&utm_medium=paid&fbclid=FbClick12345", visitorId: "cookievisitor1", ip: "203.0.113.20", userAgent: AGENT, referrer: "https://m.facebook.com/" },
        { type: "lead", url: "https://acme.com/thanks", visitorId: "cookievisitor1", ip: "203.0.113.20", userAgent: AGENT, email: "Riya@Example.com", value: 500 },
        { type: "event", url: "https://acme.com/x", visitorId: "cookievisitor1", ip: "203.0.113.20", userAgent: AGENT },
        { type: "pageview", url: "https://acme.com/", ip: "203.0.113.21", userAgent: "Googlebot/2.1 (+http://www.google.com/bot.html)" },
        { type: "pageview", url: "https://acme.com/", ip: "203.0.113.21", userAgent: AGENT, time: 1_000_000_000 },
      ],
    };
    expect((await a.post("/api/collect/server").send(body)).status).toBe(401);
    expect((await a.post("/api/collect/server").set("Authorization", "Bearer ss_live_wrongwrongwrongwrong").send(body)).status).toBe(401);

    const made = await (await as(s.owner)).post(`${s.settings}/secret`);
    expect(made.status).toBe(201);
    const secret = made.body.secret as string;
    expect(secret).toMatch(/^ss_live_/);
    expect((await prisma.siteProperty.findUniqueOrThrow({ where: { id: s.site.id } })).serverSecretHash).not.toContain(secret);

    const res = await a.post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send(body);
    expect(res.status).toBe(200);
    // The unnamed event and the 2001 pageview are refused; the crawler is filtered.
    expect(res.body).toEqual({ accepted: 2, filtered: 1, rejected: 2 });

    const pv = await prisma.siteEvent.findFirstOrThrow({ where: { type: "pageview" } });
    expect(pv).toMatchObject({ visitorId: "cookievisitor1", path: "/offer", utmSource: "facebook", channel: "paid", clickIdType: "fbclid", clickId: "FbClick12345", referrerHost: "m.facebook.com", browser: "Chrome" });
    const lead = await prisma.siteEvent.findFirstOrThrow({ where: { type: "event" } });
    expect(lead).toMatchObject({ name: "lead", props: { value: 500 }, sessionId: pv.sessionId });
    expect(await prisma.siteIdentity.count({ where: { visitorId: "cookievisitor1" } })).toBe(1);
    expect(await filtered(s)).toMatchObject({ bots: 1, total: 1 });

    // The X-Ashniva-Secret header works too; a replaced secret does not.
    expect((await a.post("/api/collect/server").set("X-Ashniva-Secret", secret).send({ events: [body.events[0]] })).status).toBe(200);
    await (await as(s.owner)).post(`${s.settings}/secret`);
    expect((await a.post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send(body)).status).toBe(401);
    expect((await a.post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send({ events: [] })).status).toBe(401);
  });
});

describe("website events to Meta", () => {
  it("sends leads with the pixel's event id once, with hashed contact details, and drops the IP once sent", async () => {
    const s = await setup();
    await turnOnMeta(s);
    const ip = { "X-Forwarded-For": "203.0.113.77" };
    await send(s.site.publicKey, [{ t: "pageview", ...V, p: "/", us: "facebook", ci: "fbclid", cv: "FbClickAbcdef123", r: "" }], ip);
    await send(s.site.publicKey, [
      { t: "event", ...V, n: "form_submit", p: "/contact", pr: { form: "contact" } },
      { t: "event", ...V, n: "lead", p: "/contact", eid: "lead-evt-001", fbp: "fb.1.1700000000000.1234567890" },
      { t: "identify", ...V, em: " Riya@Example.com ", ph: "+91 98765 43210" },
    ], ip);
    // The pixel's twin arriving again (another tab, a resend, or the site's server) is not a second lead.
    await send(s.site.publicKey, [{ t: "event", ...V, n: "lead", p: "/contact", pr: { eid: "lead-evt-001" } }], ip);
    const secret = (await (await as(s.owner)).post(`${s.settings}/secret`)).body.secret as string;
    await (await anon()).post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send({ events: [{ type: "lead", url: "https://acme.com/contact", visitorId: V.v, eventId: "lead-evt-001", ip: "203.0.113.77", userAgent: AGENT }] });

    const rows = await prisma.conversionEvent.findMany();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row).toMatchObject({ eventId: "lead-evt-001", eventName: "Lead", leadId: null, status: "QUEUED", simulated: true });
    expect(row.matchKeys).toEqual(expect.arrayContaining(["email", "phone", "fbc", "fbp", "ip_ua"]));
    const payload = row.payload as Record<string, any>;
    expect(payload).toMatchObject({ action_source: "website", event_name: "Lead", event_id: "lead-evt-001", event_source_url: "https://acme.com/contact" });
    expect(payload.user_data.client_ip_address).toBe("203.0.113.77");
    expect(payload.user_data.client_user_agent).toBe(AGENT);
    expect(payload.user_data.fbp).toBe("fb.1.1700000000000.1234567890");
    expect(payload.user_data.fbc).toMatch(/^fb\.1\.\d+\.FbClickAbcdef123$/);
    expect(payload.user_data.em[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(payload)).not.toContain("Riya");
    expect(JSON.stringify(payload)).not.toContain("98765");

    expect(await deliverConversion(row.id)).toBe("SENT");
    const sent = await prisma.conversionEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect((sent.payload as Record<string, any>).user_data.client_ip_address).toBeUndefined();
    expect((sent.payload as Record<string, any>).user_data.client_user_agent).toBe(AGENT);

    const settings = await (await as(s.owner)).get(s.settings);
    expect(settings.body.metaEvents7d).toBe(1);
    expect(row).toMatchObject({ propertyId: s.site.id, sessionId: V.s });

    // Another site in the same workspace has its own count.
    const other = await (await as(s.owner)).post(`${s.base}/site/properties`).send({ name: "Beta", domain: "beta.com" });
    expect((await (await as(s.owner)).get(`${s.base}/site/properties/${other.body.id}/server-side`)).body.metaEvents7d).toBe(0);

    // The Conversions event log shows it as a website event, not a lead stage.
    const log = await (await as(s.owner)).get(`/api/workspaces/${s.workspace.id}/conversions/events`);
    expect(log.body[0]).toMatchObject({ source: "website", leadName: "Website visitor", eventName: "Lead" });
  });

  describe("one lead per visit, across batches", () => {
    const formSubmit = { t: "event", ...V, n: "form_submit", p: "/contact", pr: { form: "contact" } };
    const ownLead = (eid: string) => ({ t: "event", ...V, n: "lead", p: "/thanks", eid, fbp: "fb.1.1700000000000.1234567890" });
    const identify = { t: "identify", ...V, em: "riya@example.com" };

    it("an automatic form submit waits, and the page's own lead with the pixel's id takes its place", async () => {
      const s = await setup();
      await turnOnMeta(s);
      await send(s.site.publicKey, [formSubmit, identify]);
      const auto = await prisma.conversionEvent.findFirstOrThrow();
      expect(auto).toMatchObject({ eventId: `${V.s}-Lead`, eventName: "Lead", status: "QUEUED" });
      // Held back for a while, in case the page's own lead follows.
      expect(await deliverConversion(auto.id)).toBe("QUEUED");

      await send(s.site.publicKey, [ownLead("lead-evt-777")]);
      const rows = await prisma.conversionEvent.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: auto.id, eventId: "lead-evt-777", status: "QUEUED" });
      expect((rows[0]!.payload as Record<string, any>)).toMatchObject({ event_id: "lead-evt-777", event_source_url: "https://acme.com/thanks", user_data: { fbp: "fb.1.1700000000000.1234567890" } });
      // It no longer waits, and a second automatic submit in the visit adds nothing.
      expect(await deliverConversion(auto.id)).toBe("SENT");
      await send(s.site.publicKey, [formSubmit]);
      expect(await prisma.conversionEvent.count()).toBe(1);
    });

    it("the page's own lead first: the automatic form submit after it is dropped", async () => {
      const s = await setup();
      await turnOnMeta(s);
      await send(s.site.publicKey, [ownLead("lead-evt-888"), identify]);
      await send(s.site.publicKey, [formSubmit]);
      const rows = await prisma.conversionEvent.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.eventId).toBe("lead-evt-888");
    });

    it("once the automatic one has gone to Meta, the page's own lead is not sent as a second one", async () => {
      const s = await setup();
      await turnOnMeta(s);
      await send(s.site.publicKey, [formSubmit, identify]);
      const auto = await prisma.conversionEvent.findFirstOrThrow();
      await prisma.conversionEvent.update({ where: { id: auto.id }, data: { createdAt: new Date(Date.now() - WEBSITE_EVENT_HOLD_MS - 1000) } });
      expect(await deliverConversion(auto.id)).toBe("SENT");
      await send(s.site.publicKey, [ownLead("lead-evt-999")]);
      const rows = await prisma.conversionEvent.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ eventId: `${V.s}-Lead`, status: "SENT" });
    });

    it("a later visit is a new lead, and the site's server can still pair with the pixel on its id", async () => {
      const s = await setup();
      await turnOnMeta(s);
      await send(s.site.publicKey, [formSubmit, identify]);
      await send(s.site.publicKey, [{ ...formSubmit, s: "session0002" }]);
      expect(await prisma.conversionEvent.count()).toBe(2);
      const secret = (await (await as(s.owner)).post(`${s.settings}/secret`)).body.secret as string;
      const server = { type: "lead", url: "https://acme.com/contact", visitorId: V.v, sessionId: "session0003", eventId: "pixel-555", email: "riya@example.com", ip: "203.0.113.77", userAgent: AGENT };
      await (await anon()).post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send({ events: [server] });
      await (await anon()).post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send({ events: [server] });
      expect(await prisma.conversionEvent.count({ where: { eventId: "pixel-555" } })).toBe(1);
      expect(await prisma.conversionEvent.count()).toBe(3);
    });
  });

  it("sends the phone with the workspace's country code, and keeps only hashes of it", async () => {
    const s = await setup();
    await turnOnMeta(s);
    await send(s.site.publicKey, [{ t: "identify", ...V, ph: "098765 43210" }]);
    const identity = await prisma.siteIdentity.findFirstOrThrow();
    // Last 10 digits for matching leads, and digits with India's code (the workspace's time zone) for Meta.
    expect(identity).toMatchObject({ phoneHash: sha256("9876543210"), metaPhoneHash: sha256("919876543210"), emailHash: null });
    await send(s.site.publicKey, [{ t: "event", ...V, n: "lead", p: "/", eid: "lead-ph-1" }]);
    const row = await prisma.conversionEvent.findFirstOrThrow();
    expect((row.payload as Record<string, any>).user_data.ph).toEqual([sha256("919876543210")]);
    expect(row.matchKeys).toContain("phone");
    expect(JSON.stringify(await prisma.siteIdentity.findMany())).not.toContain("98765");
  });

  it("sends a purchase from the server with its value, one per visit and name without an id, and nothing for unknown visitors or when off", async () => {
    const s = await setup();
    await turnOnMeta(s);
    // Anonymous visitor with no email, phone, Meta cookie or ad click: not identified, nothing sent.
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0009", s: "session0009", p: "/" }, { t: "event", v: "visitor0009", s: "session0009", n: "lead", p: "/" }]);
    expect(await prisma.conversionEvent.count()).toBe(0);

    // Two form submits in one visit are one lead.
    await send(s.site.publicKey, [{ t: "event", ...V, n: "form_submit", p: "/", pr: { form: "a" } }, { t: "identify", ...V, em: "a@b.co" }]);
    await send(s.site.publicKey, [{ t: "event", ...V, n: "form_submit", p: "/", pr: { form: "a" } }]);
    expect(await prisma.conversionEvent.count()).toBe(1);

    const secret = (await (await as(s.owner)).post(`${s.settings}/secret`)).body.secret as string;
    await (await anon()).post("/api/collect/server").set("Authorization", `Bearer ${secret}`).send({
      events: [{ type: "purchase", url: "https://acme.com/paid", visitorId: V.v, email: "a@b.co", value: 2499, currency: "inr", ip: "203.0.113.8", userAgent: AGENT, fbc: "fb.1.1700000000000.AbCdEfGhIjKl" }],
    });
    const purchase = await prisma.conversionEvent.findFirstOrThrow({ where: { eventName: "Purchase" } });
    expect((purchase.payload as Record<string, any>).custom_data).toEqual({ value: 2499, currency: "INR" });
    expect((purchase.payload as Record<string, any>).user_data.fbc).toBe("fb.1.1700000000000.AbCdEfGhIjKl");

    await (await as(s.owner)).patch(s.settings).send({ metaWebsiteEvents: false });
    await send(s.site.publicKey, [{ t: "event", ...V, n: "lead", p: "/", eid: "another-001" }]);
    expect(await prisma.conversionEvent.count()).toBe(2);
  });
});

describe("bot and spam filtering", () => {
  it("leaves out crawlers, automated browsers, referrer spam, instant visits and bursts, and counts them", async () => {
    const s = await setup();
    const k = s.site.publicKey;
    await (await as(s.owner)).patch(s.settings).send({ excludedReferrers: ["rival.com"] });
    await (await anon()).post("/api/collect").set("User-Agent", "Mozilla/5.0 (compatible; Googlebot/2.1)").set("Origin", "https://acme.com").send(JSON.stringify({ k, e: [{ t: "pageview", ...V, p: "/" }] }));
    await send(k, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/", bf: 1 }]);
    await send(k, [{ t: "pageview", v: "visitor0003", s: "session0003", p: "/", r: "https://semalt.com/crawler" }]);
    await send(k, [{ t: "pageview", v: "visitor0004", s: "session0004", p: "/", r: "https://www.rival.com/" }]);
    await send(k, [{ t: "pageview", v: "visitor0005", s: "session0005", p: "/" }, { t: "leave", v: "visitor0005", s: "session0005", p: "/", ms: 10, sc: 0 }]);
    // A real visit still counts.
    await send(k, [{ t: "pageview", v: "visitor0006", s: "session0006", p: "/", r: "https://google.com/" }, { t: "leave", v: "visitor0006", s: "session0006", p: "/", ms: 9000, sc: 50 }]);
    expect(await prisma.siteEvent.count()).toBe(2);
    expect(await filtered(s)).toEqual({ bots: 3, spam: 2, excluded: 0, total: 5 });

    // One address and browser sending pageviews faster than a person can.
    const burst = { "X-Forwarded-For": "198.51.100.66" };
    for (let i = 0; i < 7; i++) {
      await send(k, Array.from({ length: 20 }, (_, j) => ({ t: "pageview", v: `burstvisitor${i}${j}`.padEnd(12, "0"), s: `burstsession${i}${j}`.padEnd(12, "0"), p: "/" })), burst);
    }
    const kept = await prisma.siteEvent.count({ where: { visitorId: { startsWith: "burst" } } });
    expect(kept).toBe(120);
    expect((await filtered(s)).bots).toBe(3 + 20);
    // Someone else on another address is not affected.
    await send(k, [{ t: "pageview", v: "visitor0007", s: "session0007", p: "/" }], { "X-Forwarded-For": "198.51.100.67" });
    expect(await prisma.siteEvent.count({ where: { visitorId: "visitor0007" } })).toBe(1);
    // Nothing about the addresses themselves is stored.
    expect(JSON.stringify(await prisma.siteFilteredDay.findMany())).not.toContain("198.51");
    // The count is shared through Redis, so another API instance (or this one after a restart) keeps blocking.
    const redis = sharedRedis();
    const key = `site:burst:${dailyHash(s.site.id, "198.51.100.66", AGENT).slice(0, 40)}`;
    expect(Number(await redis.get(`${key}:n`))).toBeGreaterThan(120);
    expect(await redis.pttl(`${key}:b`)).toBeGreaterThan(9 * 60_000);
    resetBursts();
    await send(k, [{ t: "pageview", v: "burstvisitorX", s: "burstsessionX", p: "/" }], burst);
    expect(await prisma.siteEvent.count({ where: { visitorId: "burstvisitorX" } })).toBe(0);
  });

  it("counts filtered visits on the workspace's own day, the days the Overview's range covers", async () => {
    const s = await setup();
    vi.useFakeTimers({ toFake: ["Date"] });
    // 20:00 UTC on 1 March is 01:30 on 2 March in India.
    vi.setSystemTime(new Date("2026-03-01T20:00:00Z"));
    await countFiltered(s.site.id, "bots", 2, "Asia/Kolkata");
    vi.useRealTimers();
    const days = await prisma.siteFilteredDay.findMany({ where: { propertyId: s.site.id } });
    expect(days.map((d) => d.day.toISOString().slice(0, 10))).toEqual(["2026-03-02"]);
    const range = (from: string, to: string) => as(s.owner).then((a) => a.get(`${s.base}/site/properties/${s.site.id}/filtered?from=${from}&to=${to}`));
    expect((await range("2026-03-02", "2026-03-02")).body.bots).toBe(2);
    expect((await range("2026-03-01", "2026-03-01")).body.bots).toBe(0);
  });
});

describe("the script in first-party mode", () => {
  it("sends to the site's own path, takes the cookie's visitor id, and reports automation and Meta cookies", async () => {
    const s = await setup();
    const { JSDOM } = (await import("jsdom")) as unknown as { JSDOM: new (html: string, opts: object) => { window: Record<string, any> } };
    const script = await (await anon()).get("/api/a.js");
    const sent: { url: string; body: string; init?: Record<string, unknown> }[] = [];
    const dom = new JSDOM(`<!doctype html><html><head></head><body><script data-key="${s.site.publicKey}" data-api="https://app.example/api/collect" data-endpoint="/_a">${script.text}</script></body></html>`, {
      url: "https://acme.com/pricing",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      beforeParse(w: Record<string, any>) {
        Object.defineProperty(w.navigator, "webdriver", { get: () => true });
        w.document.cookie = "_fbp=fb.1.1700000000000.1234567890";
        w.fetch = async (url: string, init?: { body?: string }) => {
          sent.push({ url, body: init?.body ?? "", init });
          return { json: async () => (url.includes("/_a/collect/id") ? { v: "cookievisitor1" } : {}) };
        };
      },
    });
    const w = dom.window;
    await new Promise((r) => setTimeout(r, 50));
    w.ashniva("event", "lead", { eid: "lead-evt-xyz" });
    await new Promise((r) => setTimeout(r, 1800));
    const id = sent.find((x) => x.url.startsWith("https://acme.com/_a/collect/id?"));
    expect(id).toBeTruthy();
    expect(id!.init).toMatchObject({ credentials: "same-origin" });
    const collects = sent.filter((x) => x.url === "https://acme.com/_a/collect");
    expect(collects.length).toBeGreaterThan(0);
    const events = collects.flatMap((x) => (JSON.parse(x.body) as { e: Record<string, any>[] }).e);
    expect(events.every((e) => e.bf === 1)).toBe(true);
    const lead = events.find((e) => e.n === "lead")!;
    expect(lead).toMatchObject({ v: "cookievisitor1", fbp: "fb.1.1700000000000.1234567890", pr: { eid: "lead-evt-xyz" } });
    expect(sent.some((x) => x.url.startsWith("https://app.example"))).toBe(false);
    w.close();
  });
});
