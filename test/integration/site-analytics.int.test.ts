/**
 * Website analytics: the script's events land on the right site, other sites and bots are ignored,
 * reports add up, funnels count in order, and a lead's visits are found by the email they typed.
 */
import { pageFetchDeps, clearPageTextCache } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const res = await (await as(owner)).post(`${base}/site/properties`).send({ name: "Acme", domain: "https://www.acme.com/pricing" });
  expect(res.status).toBe(201);
  return { owner, ...made, base, site: res.body as { id: string; publicKey: string; domain: string } };
}

const today = () => new Date().toISOString().slice(0, 10);
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";

async function send(key: string, events: object[], opts: { origin?: string; agent?: string } = {}) {
  const req = (await anon()).post("/api/collect").set("User-Agent", opts.agent ?? AGENT).set("Content-Type", "text/plain");
  if (opts.origin !== "none") req.set("Origin", opts.origin ?? "https://acme.com");
  return req.send(JSON.stringify({ k: key, e: events }));
}

const V1 = "visitor0001";
const S1 = "session0001";
const view = (path: string, extra: object = {}) => ({ t: "pageview", v: V1, s: S1, p: path, ti: path, r: "", w: 1280, ...extra });

describe("setting up a site", () => {
  it("keeps just the host of the address and gives a public key", async () => {
    const { site } = await setup();
    expect(site.domain).toBe("acme.com");
    expect(site.publicKey).toMatch(/^pk_live_/);
  });

  it("is for owners and admins to change, and anyone allowed to see data may read it", async () => {
    const s = await setup();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`${s.base}/site/properties`)).status).toBe(200);
    expect((await a.post(`${s.base}/site/properties`).send({ name: "Other", domain: "other.com" })).status).toBe(403);
    expect((await a.delete(`${s.base}/site/properties/${s.site.id}`)).status).toBe(403);
  });

  it("refuses an address that is not a website", async () => {
    const s = await setup();
    const res = await (await as(s.owner)).post(`${s.base}/site/properties`).send({ name: "Bad", domain: "not a site" });
    expect(res.status).toBe(422);
  });

  it("never shows one workspace's sites to another organization", async () => {
    const s = await setup();
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const res = await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/overview?from=${today()}&to=${today()}`);
    expect(res.status).toBe(404);
  });
});

describe("collecting events", () => {
  it("stores page views with the channel worked out from the campaign tags", async () => {
    const s = await setup();
    const res = await send(s.site.publicKey, [view("/landing?email=a@b.com", { us: "google", um: "cpc", uc: "winter", ci: "gclid", cv: "abc" })]);
    expect(res.status).toBe(204);
    const row = await prisma.siteEvent.findFirstOrThrow();
    // The query string is dropped, since it can carry personal details.
    expect(row).toMatchObject({ path: "/landing", channel: "paid", utmCampaign: "winter", clickIdType: "gclid", device: "desktop", browser: "Chrome" });
  });

  it("answers the browser's preflight so any website can send", async () => {
    const res = await (await anon()).options("/api/collect").set("Origin", "https://acme.com").set("Access-Control-Request-Method", "POST");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
  });

  it("serves the script", async () => {
    const res = await (await anon()).get("/api/a.js");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("javascript");
    expect(() => new Function(res.text)).not.toThrow();
  });

  it("accepts subdomains but quietly drops other sites and crawlers", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/a")], { origin: "https://shop.acme.com" });
    await send(s.site.publicKey, [view("/b")], { origin: "https://evil.example" });
    await send(s.site.publicKey, [view("/c")], { agent: "Googlebot/2.1" });
    expect((await prisma.siteEvent.findMany()).map((e) => e.path)).toEqual(["/a"]);
  });

  it("rejects an unknown key and unreadable events", async () => {
    const s = await setup();
    expect((await send("pk_live_doesnotexist12345", [view("/")])).status).toBe(404);
    expect((await send(s.site.publicKey, [{ t: "pageview", v: "x", s: "y" }])).status).toBe(400);
    expect((await (await anon()).post("/api/collect").set("Origin", "https://acme.com").send("not json")).status).toBe(400);
  });

  it("stops after the site is removed", async () => {
    const s = await setup();
    await (await as(s.owner)).delete(`${s.base}/site/properties/${s.site.id}`);
    expect((await send(s.site.publicKey, [view("/")])).status).toBe(404);
  });

  it("keeps events from one batch in the order they happened", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/first", { o: 5000 }), view("/second", { o: 1000 })]);
    const rows = await prisma.siteEvent.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.path)).toEqual(["/first", "/second"]);
  });
});

describe("reports", () => {
  it("adds up visitors, sessions, pages, channels and goals", async () => {
    const s = await setup();
    const a = await as(s.owner);
    await a.patch(`${s.base}/site/properties/${s.site.id}`).send({ goals: [{ id: "g1", name: "Thanks", type: "page", match: "/thank-you" }, { id: "g2", name: "Form", type: "event", match: "form_submit" }] });
    await send(s.site.publicKey, [
      view("/", { us: "google", um: "cpc" }),
      { t: "leave", v: V1, s: S1, p: "/", ms: 8000, sc: 60 },
      view("/thank-you"),
      { t: "event", v: V1, s: S1, n: "form_submit", p: "/" },
    ]);
    // A second visitor who leaves after one page.
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/", r: "https://www.google.com/search?q=x", w: 400 }]);

    const res = await a.get(`${s.base}/site/properties/${s.site.id}/overview?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body.kpis).toMatchObject({ visitors: 2, sessions: 2, pageviews: 3, bounceRate: 0.5, goalConversions: 2 });
    expect(res.body.channels).toEqual(expect.arrayContaining([{ channel: "paid", sessions: 1, visitors: 1 }, { channel: "organic", sessions: 1, visitors: 1 }]));
    expect(res.body.pages[0]).toMatchObject({ path: "/", views: 2, avgEngagedSec: 8, avgScrollPct: 60 });
    expect(res.body.goals).toEqual([{ id: "g1", name: "Thanks", conversions: 1, rate: 0.5 }, { id: "g2", name: "Form", conversions: 1, rate: 0.5 }]);
    expect(res.body.devices).toEqual(expect.arrayContaining([{ device: "mobile", sessions: 1 }]));
  });

  it("refuses impossible dates", async () => {
    const s = await setup();
    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/overview?from=2026-13-45&to=2026-13-46`);
    expect(res.status).toBe(422);
  });

  it("counts sessions through funnel steps in order", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/"), view("/pricing"), { t: "event", v: V1, s: S1, n: "form_submit", p: "/pricing" }]);
    // Skips the pricing page.
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/" }, { t: "event", v: "visitor0002", s: "session0002", n: "form_submit", p: "/" }]);
    // Sends the form before ever seeing pricing.
    await send(s.site.publicKey, [{ t: "event", v: "visitor0003", s: "session0003", n: "form_submit", p: "/" }, { t: "pageview", v: "visitor0003", s: "session0003", p: "/pricing" }]);

    const res = await (await as(s.owner)).post(`${s.base}/site/properties/${s.site.id}/funnel?from=${today()}&to=${today()}`).send({
      steps: [{ label: "Home", type: "page", match: "/" }, { label: "Pricing", type: "page", match: "/pricing" }, { label: "Form", type: "event", match: "form_submit" }],
    });
    expect(res.status).toBe(200);
    expect(res.body.steps.map((x: { sessions: number }) => x.sessions)).toEqual([2, 1, 1]);
    expect(res.body.steps[1].dropoffPct).toBe(50);
    expect((await (await as(s.owner)).post(`${s.base}/site/properties/${s.site.id}/funnel?from=${today()}&to=${today()}`).send({ steps: [{ label: "One", type: "page", match: "/" }] })).status).toBe(422);
  });

  it("reports who is on the site right now", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/live")]);
    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/realtime`);
    expect(res.body.activeVisitors).toBe(1);
    expect(res.body.pages).toEqual([{ path: "/live", visitors: 1 }]);
  });
});

describe("a lead's journey", () => {
  async function leadWith(s: Awaited<ReturnType<typeof setup>>, contact: { email?: string; phone?: string }) {
    return prisma.lead.create({
      data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, fields: {}, createdTime: new Date(), ...contact },
    });
  }

  it("finds the visits of whoever typed the lead's email or phone into a form, however it was written", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/", { us: "google", um: "cpc", uc: "winter", ci: "gclid", cv: "x" }), { t: "event", v: V1, s: S1, n: "form_submit", p: "/" }, { t: "identify", v: V1, s: S1, em: "Rahul@Example.com", ph: "+91 98765 43210" }]);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/other" }]);

    const byEmail = await leadWith(s, { email: "rahul@example.com" });
    const byPhone = await leadWith(s, { phone: "098765-43210" });
    const stranger = await leadWith(s, { email: "nobody@example.com" });
    const a = await as(s.owner);

    for (const lead of [byEmail, byPhone]) {
      const res = await a.get(`${s.base}/site/leads/${lead.id}/journey`);
      expect(res.body).toMatchObject({ found: true, visitors: 1, sessions: 1, firstChannel: "paid", firstCampaign: "winter" });
      expect(res.body.events.map((e: { path: string | null }) => e.path)).toEqual(["/", "/"]);
      expect(res.body.intent).toMatchObject({ level: "cold", score: 0 });
    }
    expect((await a.get(`${s.base}/site/leads/${stranger.id}/journey`)).body).toMatchObject({ found: false, events: [], intent: null });
  });

  it("stores only hashes of what was typed", async () => {
    const s = await setup();
    await send(s.site.publicKey, [{ t: "identify", v: V1, s: S1, em: "secret@example.com", ph: "9876543210" }]);
    const dump = JSON.stringify(await prisma.siteIdentity.findMany());
    expect(dump).not.toContain("secret@example.com");
    expect(dump).not.toContain("9876543210");
  });

  it("is not found for a lead in another workspace", async () => {
    const s = await setup();
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const foreign = await prisma.lead.create({ data: { orgId: other.org.id, workspaceId: other.workspace.id, externalId: "x1", fields: {}, createdTime: new Date() } });
    expect((await (await as(s.owner)).get(`${s.base}/site/leads/${foreign.id}/journey`)).status).toBe(404);
  });
});

describe("clicks, problems and speed", () => {
  const click = (path: string, x: number, y: number, sel: string, txt: string | null, extra: object = {}) => ({ t: "click", v: V1, s: S1, p: path, pr: { x, y, sel, txt, vw: 1280 }, ...extra });
  const ev = (name: string, path: string, pr: object, v = V1, s = S1) => ({ t: "event", v, s, n: name, p: path, pr });

  it("gathers clicks into a heatmap with the most clicked elements and scroll depth", async () => {
    const s = await setup();
    await send(s.site.publicKey, [
      view("/"),
      click("/", 50.2, 410, "button#buy", "Buy now"),
      click("/", 50.9, 415, "button#buy", "Buy now"),
      click("/", 10, 90, "a.logo", null),
      ev("rage_click", "/", { x: 50, y: 410, sel: "button#buy" }),
      { t: "leave", v: V1, s: S1, p: "/", ms: 4000, sc: 80 },
    ]);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/", w: 400 }, { t: "leave", v: "visitor0002", s: "session0002", p: "/", ms: 1000, sc: 30 }]);

    const a = await as(s.owner);
    const res = await a.get(`${s.base}/site/properties/${s.site.id}/heatmap?from=${today()}&to=${today()}&path=/`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ path: "/", views: 2, totalClicks: 3, maxY: 415 });
    expect(res.body.cells.reduce((n: number, c: { n: number }) => n + c.n, 0)).toBe(3);
    expect(res.body.elements[0]).toMatchObject({ selector: "button#buy", text: "Buy now", clicks: 2, rage: 1 });
    expect(res.body.scroll).toMatchObject({ leaves: 2, p25: 100, p50: 50, p75: 50, p100: 0 });
    // The mobile visitor never clicked.
    const mobile = await a.get(`${s.base}/site/properties/${s.site.id}/heatmap?from=${today()}&to=${today()}&path=/&device=mobile`);
    expect(mobile.body.totalClicks).toBe(0);
  });

  it("lists rage clicks, errors and speed, and counts frustrated visits", async () => {
    const s = await setup();
    await send(s.site.publicKey, [
      view("/checkout"),
      ev("rage_click", "/checkout", { x: 40, y: 300, sel: "button#pay" }),
      ev("js_error", "/checkout", { msg: "x is undefined", src: "app.js", line: 12 }),
      ev("web_vitals", "/checkout", { lcp: 3200, cls: 0.05, fcp: 1200, inp: 250, ttfb: 400 }),
    ]);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/checkout" }, ev("web_vitals", "/checkout", { lcp: 1800, cls: 0.01, fcp: 900, inp: 120, ttfb: 300 }, "visitor0002", "session0002")]);

    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/experience?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sessions: 2, frustratedSessions: 1 });
    expect(res.body.rage[0]).toMatchObject({ path: "/checkout", selector: "button#pay", count: 1 });
    expect(res.body.errors[0]).toMatchObject({ message: "x is undefined", file: "app.js", count: 1 });
    expect(res.body.vitals[0]).toMatchObject({ path: "/checkout", samples: 2, cls: 0.04 });
    expect(res.body.vitalsOverall.lcp).toBe(2850);
  });

  it("does not let speed readings or problems count as engagement or show in the live feed", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/"), ev("web_vitals", "/", { lcp: 1000 })]);
    const a = await as(s.owner);
    const overview = await a.get(`${s.base}/site/properties/${s.site.id}/overview?from=${today()}&to=${today()}`);
    expect(overview.body.kpis.bounceRate).toBe(1);
    const live = await a.get(`${s.base}/site/properties/${s.site.id}/realtime`);
    expect(live.body.recent.map((e: { name: string | null }) => e.name)).not.toContain("web_vitals");
    expect(live.body.recent).toHaveLength(1);
  });

  it("keeps problems and speed for data viewers only on this workspace", async () => {
    const s = await setup();
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const a = await as(stranger);
    expect((await a.get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/heatmap?from=${today()}&to=${today()}`)).status).toBe(404);
    expect((await a.get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/experience?from=${today()}&to=${today()}`)).status).toBe(404);
  });
});

describe("forms and recordings", () => {
  const ev = (name: string, pr: object, v = V1, s = S1) => ({ t: "event", v, s, n: name, p: "/contact", pr });
  const field = (f: string, i: number, extra: object = {}, v = V1, s = S1) => ev("form_field", { form: "contact", field: f, i, ms: 4000, fix: 0, blank: false, err: false, ...extra }, v, s);

  it("reports completion and where people give up, without any typed values", async () => {
    const s = await setup();
    // Visitor 1 finishes the form.
    await send(s.site.publicKey, [view("/contact"), ev("form_start", { form: "contact" }), field("name", 0), field("phone", 1, { ms: 8000, fix: 2 }), ev("form_submit", { form: "contact" })]);
    // Visitors 2 and 3 stop at phone.
    for (const [v, ss] of [["visitor0002", "session0002"], ["visitor0003", "session0003"]] as const) {
      await send(s.site.publicKey, [{ t: "pageview", v, s: ss, p: "/contact" }, ev("form_start", { form: "contact" }, v, ss), field("name", 0, {}, v, ss), field("phone", 1, { blank: true, err: true, ms: 2000 }, v, ss)]);
    }
    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/forms?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body.forms[0]).toMatchObject({ path: "/contact", form: "contact", starts: 3, submits: 1, abandons: 2 });
    expect(res.body.forms[0].completionRate).toBeCloseTo(1 / 3);
    const [name, phone] = res.body.selected.fields;
    expect(name.field).toBe("name");
    expect(phone).toMatchObject({ field: "phone", sessions: 3, leftHere: 2 });
    expect(phone.leftHereRate).toBe(1);
    expect(phone.blankRate).toBeCloseTo(2 / 3);
    expect(phone.errorRate).toBeCloseTo(2 / 3);
    expect(JSON.stringify(res.body)).not.toContain("@");
  });

  it("keeps field activity out of the live feed and the bounce rate", async () => {
    const s = await setup();
    await send(s.site.publicKey, [view("/contact"), field("name", 0), ev("form_error", { form: "contact", field: "name" })]);
    const a = await as(s.owner);
    const overview = await a.get(`${s.base}/site/properties/${s.site.id}/overview?from=${today()}&to=${today()}`);
    expect(overview.body.kpis.bounceRate).toBe(1);
    const live = await a.get(`${s.base}/site/properties/${s.site.id}/realtime`);
    expect(live.body.recent).toHaveLength(1);
  });

  const chunk = (key: string, session: string, events: object[], opts: { origin?: string } = {}) =>
    anon().then((c) => c.post("/api/collect/replay").set("User-Agent", AGENT).set("Origin", opts.origin ?? "https://acme.com").set("Content-Type", "text/plain").send(JSON.stringify({ k: key, s: session, v: V1, e: events })));
  const rr = (type: number, extra: object = {}) => ({ type, timestamp: Date.now(), data: {}, ...extra });

  it("records nothing until it is switched on, then stores, lists, plays and deletes recordings", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const cfg = (origin = "https://acme.com") => anon().then((c) => c.get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", origin));
    expect((await cfg()).body).toMatchObject({ replay: false, pct: 0 });
    await chunk(s.site.publicKey, S1, [rr(4), rr(2)]);
    expect(await prisma.siteReplayChunk.count()).toBe(0);

    const on = await a.patch(`${s.base}/site/properties/${s.site.id}`).send({ replayEnabled: true, replaySamplePct: 50 });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ replayEnabled: true, replaySamplePct: 50 });
    expect((await cfg()).body).toMatchObject({ replay: true, pct: 50 });
    expect((await cfg("https://evil.example")).body).toMatchObject({ replay: false, pct: 0 });

    expect((await chunk(s.site.publicKey, S1, [rr(4), rr(2)])).status).toBe(204);
    expect((await chunk(s.site.publicKey, S1, [rr(3)])).status).toBe(204);
    expect((await chunk(s.site.publicKey, "session0002", [rr(2)], { origin: "https://evil.example" })).status).toBe(204);
    expect(await prisma.siteReplayChunk.count()).toBe(2);
    expect((await chunk(s.site.publicKey, S1, [{ type: 3 }])).status).toBe(400);

    await send(s.site.publicKey, [view("/"), ev("rage_click", { x: 1, y: 1, sel: "a" })]);
    const list = await a.get(`${s.base}/site/properties/${s.site.id}/replays?from=${today()}&to=${today()}`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ sessionId: S1, pages: 1, firstPath: "/", frustrated: true, converted: false });

    const one = await a.get(`${s.base}/site/properties/${s.site.id}/replays/${S1}`);
    expect(one.status).toBe(200);
    expect(one.body.events.map((e: { type: number }) => e.type)).toEqual([4, 2, 3]);

    // Another organization cannot see it.
    const stranger = await createUser();
    const other = await createOrg(stranger);
    expect((await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/replays/${S1}`)).status).toBe(404);

    expect((await a.delete(`${s.base}/site/properties/${s.site.id}/replays/${S1}`)).status).toBe(204);
    expect((await a.get(`${s.base}/site/properties/${s.site.id}/replays/${S1}`)).status).toBe(404);
  });

  it("serves the recorder and the cleanup removes old recordings", async () => {
    const s = await setup();
    const js = await (await anon()).get("/api/r.js");
    expect(js.status).toBe(200);
    expect(js.type).toContain("javascript");
    expect(js.text).toContain("rrwebRecord");

    await prisma.siteProperty.update({ where: { id: s.site.id }, data: { replayEnabled: true } });
    const old = new Date(Date.now() - 40 * 86_400_000);
    await prisma.siteReplayChunk.create({ data: { propertyId: s.site.id, sessionId: "old00000001", firstAt: 1n, lastAt: 2n, events: 1, data: Buffer.from("x"), createdAt: old } });
    await prisma.siteReplayChunk.create({ data: { propertyId: s.site.id, sessionId: "new00000001", firstAt: 1n, lastAt: 2n, events: 1, data: Buffer.from("x") } });
    const { pruneSiteData } = await import("@ashniva/core");
    expect((await pruneSiteData()).replays).toBe(1);
    expect((await prisma.siteReplayChunk.findMany()).map((c) => c.sessionId)).toEqual(["new00000001"]);
  });
});

describe("ads and leads, returning visitors, what to fix", () => {
  const lead = (s: Awaited<ReturnType<typeof setup>>, contact: { email?: string; phone?: string }, status: "NEW" | "WON" = "NEW") =>
    prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, fields: {}, createdTime: new Date(), status, ...contact } });

  it("credits leads to the campaign that first brought the visitor and the one just before they became a lead", async () => {
    const s = await setup();
    const day = (p: string, o: number, v: string, ss: string, extra: object) => ({ t: "pageview", v, s: ss, p, o, ...extra });
    // Visitor 1: first from a Meta campaign, later came back from Google, then left their email.
    await send(s.site.publicKey, [
      day("/", 2_000_000, V1, "sessionAAA1", { us: "facebook", um: "paid_social", uc: "diwali", r: "" }),
      day("/", 1_000_000, V1, "sessionAAA2", { us: "google", um: "cpc", uc: "winter", r: "" }),
      { t: "identify", v: V1, s: "sessionAAA2", em: "a@example.com" },
    ]);
    await send(s.site.publicKey, [day("/", 0, "visitor0002", "sessionBBB1", { us: "facebook", um: "paid_social", uc: "diwali", r: "" })]);
    await lead(s, { email: "a@example.com" }, "WON");
    await lead(s, { email: "nobody@example.com" });

    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/attribution?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ leads: 2, matched: 1, unmatched: 1 });
    const by = Object.fromEntries(res.body.rows.map((r: { label: string }) => [r.label, r]));
    expect(by.diwali).toMatchObject({ visits: 2, firstTouchLeads: 1, lastTouchLeads: 0, won: 1 });
    expect(by.winter).toMatchObject({ visits: 1, firstTouchLeads: 0, lastTouchLeads: 1 });
  });

  it("shows how many of a week's new visitors came back", async () => {
    const s = await setup();
    const week = 7 * 86_400_000;
    await send(s.site.publicKey, [
      { t: "pageview", v: V1, s: "sessionAAA1", p: "/", o: 3_000_000 },
      { t: "pageview", v: "visitor0002", s: "sessionBBB1", p: "/", o: 3_000_000 },
    ]);
    void week;
    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/cohorts?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body.cohorts).toHaveLength(1);
    expect(res.body.cohorts[0].size).toBe(2);
    expect(res.body.cohorts[0].returned).toEqual([]);
  });

  it("points at the form that loses people, and stays quiet when there is nothing to say", async () => {
    const s = await setup();
    const a = await as(s.owner);
    expect((await a.get(`${s.base}/site/properties/${s.site.id}/insights?from=${today()}&to=${today()}`)).body).toEqual([]);
    for (let i = 0; i < 6; i++) {
      const v = `visitor10${i}`;
      const ss = `session10${i}`;
      await send(s.site.publicKey, [
        { t: "pageview", v, s: ss, p: "/contact" },
        { t: "event", v, s: ss, n: "form_start", p: "/contact", pr: { form: "contact" } },
        { t: "event", v, s: ss, n: "form_field", p: "/contact", pr: { form: "contact", field: "budget", i: 3, ms: 3000, fix: 0, blank: true, err: false } },
        ...(i === 0 ? [{ t: "event", v, s: ss, n: "form_submit", p: "/contact", pr: { form: "contact" } }] : []),
      ]);
    }
    const res = await a.get(`${s.base}/site/properties/${s.site.id}/insights?from=${today()}&to=${today()}`);
    expect(res.body[0]).toMatchObject({ level: "high", tab: "forms" });
    expect(res.body[0].title).toContain("17%");
    expect(res.body[0].detail).toContain("budget");
  });

  it("keeps these reports to the workspace's own site", async () => {
    const s = await setup();
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const a = await as(stranger);
    for (const r of ["attribution", "cohorts", "insights"]) expect((await a.get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/${r}?from=${today()}&to=${today()}`)).status).toBe(404);
  });
});

describe("links for clients", () => {
  async function shared() {
    const s = await setup();
    await send(s.site.publicKey, [view("/", { us: "google", um: "cpc", uc: "winter" })]);
    const made = await (await as(s.owner)).post(`${s.base}/site/properties/${s.site.id}/shares`).send({ name: "For Acme", expiresInDays: 30 });
    expect(made.status).toBe(201);
    return { ...s, share: made.body as { id: string; token: string; expiresAt: string } };
  }
  const get = async (path: string) => (await anon()).get(path);

  it("lets anyone with the link read the summary reports, with no sign-in", async () => {
    const s = await shared();
    const info = await get(`/api/share/site/${s.share.token}/info`);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ domain: "acme.com", name: "For Acme" });
    expect(info.headers["x-robots-tag"]).toBe("noindex");
    const overview = await get(`/api/share/site/${s.share.token}/overview?from=${today()}&to=${today()}`);
    expect(overview.status).toBe(200);
    expect(overview.body.kpis.visitors).toBe(1);
    for (const r of ["attribution", "insights", "experience", "cohorts", "forms"]) expect((await get(`/api/share/site/${s.share.token}/${r}?from=${today()}&to=${today()}`)).status).toBe(200);
  });

  it("never exposes recordings, the live feed, leads or settings through a link", async () => {
    const s = await shared();
    for (const r of ["realtime", "replays", "shares", "properties", `leads/x/journey`]) expect((await get(`/api/share/site/${s.share.token}/${r}`)).status).toBe(404);
    expect((await (await anon()).delete(`/api/share/site/${s.share.token}/overview`)).status).toBe(404);
  });

  it("stops working when revoked or expired, and a wrong token finds nothing", async () => {
    const s = await shared();
    expect((await get(`/api/share/site/${"x".repeat(32)}/info`)).status).toBe(404);
    expect((await get(`/api/share/site/short/info`)).status).toBe(404);
    await prisma.siteShare.update({ where: { id: s.share.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await get(`/api/share/site/${s.share.token}/info`)).status).toBe(404);
    await prisma.siteShare.update({ where: { id: s.share.id }, data: { expiresAt: null } });
    expect((await get(`/api/share/site/${s.share.token}/info`)).status).toBe(200);
    expect((await (await as(s.owner)).delete(`${s.base}/site/properties/${s.site.id}/shares/${s.share.id}`)).status).toBe(204);
    expect((await get(`/api/share/site/${s.share.token}/info`)).status).toBe(404);
  });

  it("is managed by owners and admins only, within their own workspace", async () => {
    const s = await shared();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`${s.base}/site/properties/${s.site.id}/shares`)).status).toBe(403);
    expect((await a.post(`${s.base}/site/properties/${s.site.id}/shares`).send({})).status).toBe(403);
    const stranger = await createUser();
    const other = await createOrg(stranger);
    expect((await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/shares`)).status).toBe(404);
    const list = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/shares`);
    expect(list.body).toHaveLength(1);
  });
});

describe("watching a lead's visit", () => {
  it("lists the lead's recorded visits, and only theirs", async () => {
    const s = await setup();
    await prisma.siteProperty.update({ where: { id: s.site.id }, data: { replayEnabled: true } });
    await send(s.site.publicKey, [view("/"), { t: "identify", v: V1, s: S1, em: "rahul@example.com" }]);
    await send(s.site.publicKey, [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/" }]);
    const now = Date.now();
    for (const [session, start] of [[S1, now - 20_000], ["session0002", now - 10_000]] as const) {
      await prisma.siteReplayChunk.create({ data: { propertyId: s.site.id, sessionId: session, firstAt: BigInt(start), lastAt: BigInt(start + 5000), events: 1, data: Buffer.from("x") } });
    }
    const lead = await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:1", fields: {}, createdTime: new Date(), email: "Rahul@Example.com" } });
    const res = await (await as(s.owner)).get(`${s.base}/site/leads/${lead.id}/journey`);
    expect(res.body.recordings).toEqual([{ propertyId: s.site.id, sessionId: S1, startedAt: new Date(now - 20_000).toISOString(), durationSec: 5 }]);
  });
});

describe("badly formed events", () => {
  it("cannot break the reports: events with the wrong value types are dropped", async () => {
    const s = await setup();
    const bad = (name: string, pr: object) => ({ t: "event", v: V1, s: S1, n: name, p: "/contact", pr });
    await send(s.site.publicKey, [
      view("/contact"),
      bad("form_field", { form: "contact", field: "name", i: 0, ms: "abc", fix: 0, blank: "maybe", err: false }),
      bad("web_vitals", { lcp: "slow", cls: 0 }),
      bad("rage_click", { x: "left", y: 1, sel: "a" }),
      bad("js_error", { msg: 5 }),
      { t: "click", v: V1, s: S1, p: "/contact", pr: { x: "10", y: 20, sel: "a" } },
      bad("form_start", { form: "contact" }),
      bad("my_own_event", { anything: "goes" }),
    ]);
    const kept = await prisma.siteEvent.findMany({ where: { propertyId: s.site.id }, select: { name: true, type: true } });
    expect(kept.map((k) => k.name ?? k.type).sort()).toEqual(["form_start", "my_own_event", "pageview"]);
    const a = await as(s.owner);
    for (const r of ["forms", "experience", "insights", "heatmap"]) expect((await a.get(`${s.base}/site/properties/${s.site.id}/${r}?from=${today()}&to=${today()}`)).status).toBe(200);
  });
});

describe("money leak", () => {
  it("prices the paid visits that hit a problem at what each paid visit cost", async () => {
    const s = await setup();
    const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "META", mode: "DEMO", externalUserId: "sample-meta", accessTokenEnc: "x" } });
    const account = await prisma.adAccount.create({ data: { orgId: s.org.id, connectionId: conn.id, platform: "META", externalId: "demo-1", name: "Meta", currency: s.workspace.currency, status: "ACTIVE", workspaceId: s.workspace.id } });
    const campaign = await prisma.campaign.create({ data: { adAccountId: account.id, platform: "META", externalId: "c1", name: "Diwali", status: "ACTIVE" } });
    const group = await prisma.adGroup.create({ data: { adAccountId: account.id, campaignId: campaign.id, externalId: "g1", name: "G", status: "ACTIVE" } });
    await prisma.ad.create({ data: { adAccountId: account.id, campaignId: campaign.id, adGroupId: group.id, externalId: "a1", name: "Ad", status: "ACTIVE", finalUrl: "https://acme.com/?x=1" } });
    await prisma.metricDaily.create({ data: { date: new Date(`${today()}T00:00:00Z`), level: "CAMPAIGN", entityId: campaign.id, adAccountId: account.id, campaignId: campaign.id, platform: "META", spend: 1000, conversions: 0, impressions: 1000, clicks: 10 } });

    const visit = (i: number, extra: object[] = []) => [{ t: "pageview", v: `visitor${i}0000`, s: `session${i}0000`, p: "/", us: "google", um: "cpc", r: "" }, ...extra.map((e) => ({ v: `visitor${i}0000`, s: `session${i}0000`, p: "/", ...e }))];
    const ev = (n: string, pr: object = { form: "f" }) => ({ t: "event", n, pr });
    const all = [
      ...visit(1, [ev("rage_click", { x: 1, y: 1, sel: "a" })]),
      ...visit(2, [ev("rage_click", { x: 1, y: 1, sel: "a" })]),
      ...visit(3, [ev("form_start")]),
      ...visit(4, [ev("form_start"), ev("form_submit")]),
      ...visit(5, [ev("form_start"), ev("form_submit")]),
      ...visit(6, [ev("form_start"), ev("form_submit")]),
      ...visit(7), ...visit(8), ...visit(9), ...visit(10),
    ];
    for (let i = 0; i < all.length; i += 20) await send(s.site.publicKey, all.slice(i, i + 20));

    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/leak?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ spend: 1000, paidVisits: 10, costPerVisit: 100, affectedVisits: 3, wastedMoney: 300, estLeadsLost: 1 });
    expect(res.body.problems.map((p: { key: string; visits: number }) => [p.key, p.visits])).toEqual([["frustrated", 2], ["abandoned", 1], ["slow", 0]]);
  });

  it("says nothing about money when no campaign sends visitors to the site", async () => {
    const s = await setup();
    const res = await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/leak?from=${today()}&to=${today()}`);
    expect(res.body).toMatchObject({ spend: 0, wastedMoney: 0, costPerVisit: 0 });
  });
});

describe("client feedback on leads", () => {
  async function withShare(allow: boolean) {
    const s = await setup();
    const made = await (await as(s.owner)).post(`${s.base}/site/properties/${s.site.id}/shares`).send({ allowLeadFeedback: allow });
    const lead = (extra: object = {}) =>
      prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, fields: {}, createdTime: new Date(), name: "Rahul Sharma", email: "rahul@example.com", phone: "+91 98765 43210", ...extra } });
    return { ...s, token: made.body.token as string, lead };
  }
  const post = async (token: string, id: string, body: object) => (await anon()).post(`/api/share/site/${token}/leads/${id}/feedback`).send(body);

  it("shows leads with the name and contact hidden", async () => {
    const s = await withShare(true);
    await s.lead();
    const res = await (await anon()).get(`/api/share/site/${s.token}/leads`);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ who: "R••••• S•••••", contact: "•••••• 10", rating: null, locked: false });
    expect(JSON.stringify(res.body)).not.toMatch(/rahul|sharma|98765|example\.com/i);
  });

  it("lets the client mark a lead good or bad and comment, and tells the team", async () => {
    const s = await withShare(true);
    const lead = await s.lead();
    expect((await post(s.token, lead.id, { rating: "good", comment: "Called, wants a quote" })).status).toBe(204);
    const row = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(row).toMatchObject({ status: "QUALIFIED", clientComment: "Called, wants a quote", statusUpdatedById: null });
    expect(await prisma.auditLog.count({ where: { action: "lead.client_feedback", entityId: lead.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { type: "lead.client_feedback" } })).toBeGreaterThan(0);
    expect((await post(s.token, lead.id, { rating: "bad" })).status).toBe(204);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("LOST");
  });

  it("never overrides what the team decided, but keeps the comment", async () => {
    const s = await withShare(true);
    const lead = await s.lead({ status: "WON", statusUpdatedById: s.owner.id });
    expect((await post(s.token, lead.id, { rating: "bad", comment: "Not a fit" })).status).toBe(204);
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ status: "WON", clientComment: "Not a fit" });
  });

  it("is off unless the link was made with it, and cannot reach another workspace's leads", async () => {
    const off = await withShare(false);
    const lead = await off.lead();
    expect((await (await anon()).get(`/api/share/site/${off.token}/leads`)).status).toBe(404);
    expect((await post(off.token, lead.id, { rating: "good" })).status).toBe(404);
    const on = await withShare(true);
    expect((await post(on.token, lead.id, { rating: "good" })).status).toBe(404);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("NEW");
    expect((await post(on.token, "x", { rating: "maybe" })).status).toBe(422);
  });
});

describe("ad and page mismatch", () => {
  const fetchMock = vi.fn();
  const realLookup = pageFetchDeps.lookup;
  const realGet = pageFetchDeps.get;
  beforeEach(() => {
    fetchMock.mockReset();
    pageFetchDeps.get = fetchMock as never;
    pageFetchDeps.lookup = (async () => [{ address: "93.184.216.34", family: 4 }]) as never;
    clearPageTextCache();
  });
  afterEach(() => {
    pageFetchDeps.get = realGet;
    pageFetchDeps.lookup = realLookup;
  });

  async function seed(finalUrl: string, headline = "Cheap flights to Goa") {
    const s = await setup();
    const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform: "META", mode: "DEMO", externalUserId: "sample-meta", accessTokenEnc: "x" } });
    const account = await prisma.adAccount.create({ data: { orgId: s.org.id, connectionId: conn.id, platform: "META", externalId: "demo-1", name: "Meta", currency: s.workspace.currency, status: "ACTIVE", workspaceId: s.workspace.id } });
    const campaign = await prisma.campaign.create({ data: { adAccountId: account.id, platform: "META", externalId: "c1", name: "Goa", status: "ACTIVE" } });
    const group = await prisma.adGroup.create({ data: { adAccountId: account.id, campaignId: campaign.id, externalId: "g1", name: "G", status: "ACTIVE" } });
    await prisma.ad.create({ data: { adAccountId: account.id, campaignId: campaign.id, adGroupId: group.id, externalId: "a1", name: "Ad", status: "ACTIVE", headline, finalUrl } });
    const events = Array.from({ length: 12 }, (_, i) => ({ t: "pageview", v: `visitor${i}0000`, s: `session${i}0000`, p: "/lp", ti: "Wedding photography packages", us: "google", um: "cpc", r: "" }));
    await send(s.site.publicKey, events);
    const get = async () => (await (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/mismatch?from=${today()}&to=${today()}`));
    return { ...s, get };
  }

  it("falls back to the page title when the page cannot be read, and shows the bounce", async () => {
    fetchMock.mockRejectedValue(new Error("no network in tests"));
    const s = await seed("https://acme.com/lp/");
    const res = await s.get();
    expect(res.status).toBe(200);
    expect(res.body.rows[0]).toMatchObject({ headline: "Cheap flights to Goa", path: "/lp", score: 0, verdict: "mismatch", source: "title", paidVisits: 12, bouncePct: 100 });
    expect(res.body.rows[0].missing).toContain("flights");
  });

  it("compares the ad with the page's real text", async () => {
    fetchMock.mockResolvedValue(new Response("<title>Holidays</title><meta name=description content='Cheap flights'><h1>Goa trips</h1><script>var x</script>", { headers: { "content-type": "text/html" } }));
    const s = await seed("https://acme.com/lp/");
    const res = await s.get();
    expect(res.body.rows[0]).toMatchObject({ source: "page", score: 100, verdict: "ok", pageTitle: "Holidays" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("https://acme.com/lp/");
    await s.get();
    expect(fetchMock).toHaveBeenCalledTimes(1); // cached
  });

  it("lists what the ad promises that the page never says", async () => {
    fetchMock.mockResolvedValue(new Response("<title>Goa</title><h1>Hotels</h1>", { headers: { "content-type": "text/html" } }));
    const s = await seed("https://acme.com/lp");
    const row = (await s.get()).body.rows[0];
    expect(row).toMatchObject({ source: "page", verdict: "mismatch" });
    expect(row.missing).toEqual(expect.arrayContaining(["cheap", "flights"]));
  });

  it("never fetches a private address or another domain, even through a redirect", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }));
    const s = await seed("https://acme.com/lp");
    expect((await s.get()).body.rows[0]).toMatchObject({ source: "title", score: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (const call of fetchMock.mock.calls) expect(String(call[0])).not.toContain("169.254");
  });
});
