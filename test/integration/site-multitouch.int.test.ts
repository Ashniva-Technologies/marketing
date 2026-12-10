/**
 * Multi-touch attribution and cross-domain tracking: every visit before a lead is credited under each
 * model, the common touch paths are counted, one lead's touches are listed, share links get totals only,
 * and a visitor is followed from the site's domain to its linked domains.
 */
import { sha256 } from "@ashniva/core";
import { linkerSignature, readLinker } from "@ashniva/shared";
import { JSDOM } from "jsdom";
import { beforeEach, describe, expect, it } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const res = await (await as(owner)).post(`${base}/site/properties`).send({ name: "Acme", domain: "acme.com" });
  expect(res.status).toBe(201);
  return { owner, ...made, base, site: res.body as { id: string; publicKey: string; domain: string } };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** A visit's first page view, `daysAgo` days back, as the collector stores it. */
const touch = (s: Setup, visitorId: string, sessionId: string, daysAgo: number, extra: Record<string, string | null>) =>
  prisma.siteEvent.create({ data: { propertyId: s.site.id, visitorId, sessionId, type: "pageview", path: "/", createdAt: new Date(Date.now() - daysAgo * DAY), ...extra } });
const identify = (s: Setup, visitorId: string, email: string) => prisma.siteIdentity.create({ data: { propertyId: s.site.id, visitorId, emailHash: sha256(email.trim().toLowerCase()) } });
const lead = (s: Setup, email: string, status: "NEW" | "QUALIFIED" | "WON" = "NEW", value?: number) =>
  prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: `crm:${Math.random()}`, fields: {}, createdTime: new Date(), status, email, ...(value != null ? { value } : {}) } });

/** Visitor 1: Google ad 10 days ago, Instagram 5 days ago, typed the address yesterday, then won (worth 900). */
async function story(s: Setup) {
  await touch(s, "visitor0001", "session0001", 10, { channel: "paid", utmSource: "google", utmMedium: "cpc", utmCampaign: "winter", clickIdType: "gclid", clickId: "x" });
  await touch(s, "visitor0001", "session0002", 5, { channel: "social", referrerHost: "l.instagram.com" });
  await touch(s, "visitor0001", "session0003", 1, { channel: "direct" });
  // A visit after the lead does not count.
  await touch(s, "visitor0001", "session0004", -1, { channel: "paid", utmSource: "google", utmMedium: "cpc", utmCampaign: "later" });
  // A second page view of the same visit is not a new touch.
  await prisma.siteEvent.create({ data: { propertyId: s.site.id, visitorId: "visitor0001", sessionId: "session0003", type: "pageview", path: "/pricing", createdAt: new Date(Date.now() - DAY + 60_000) } });
  await identify(s, "visitor0001", "a@example.com");
  // Visitor 2: a single direct visit two days ago.
  await touch(s, "visitor0002", "session0005", 2, { channel: "direct" });
  await identify(s, "visitor0002", "b@example.com");
  const won = await lead(s, "A@Example.com", "WON", 900);
  await lead(s, "b@example.com", "QUALIFIED");
  await lead(s, "nobody@example.com");
  return { won };
}

const multitouch = async (s: Setup, query: string) => (await as(s.owner)).get(`${s.base}/site/properties/${s.site.id}/multitouch?from=${today()}&to=${today()}&${query}`);
type Row = { label: string; leads: number; qualified: number; won: number; wonValue: number; touches: number };
const rowsOf = (body: { rows: Row[] }) => Object.fromEntries(body.rows.map((r) => [r.label, r]));

describe("multi-touch attribution", () => {
  it("credits every visit before a lead under each model", async () => {
    const s = await setup();
    await story(s);

    const first = await multitouch(s, "model=first");
    expect(first.status).toBe(200);
    expect(first.body.totals).toMatchObject({ leads: 3, matched: 2, avgTouches: 2, wonValue: 900 });
    let r = rowsOf(first.body);
    expect(r.winter).toMatchObject({ leads: 1, qualified: 1, won: 1, wonValue: 900, touches: 1 });
    expect(r.Direct).toMatchObject({ leads: 1, qualified: 1, won: 0, touches: 2 });
    expect(r.later).toBeUndefined();

    r = rowsOf((await multitouch(s, "model=last")).body);
    expect(r.Direct!.leads).toBe(2);
    expect(r.winter!.leads).toBe(0);

    r = rowsOf((await multitouch(s, "model=linear")).body);
    expect(r.winter).toMatchObject({ leads: 0.33, wonValue: 300 });
    expect(r.Instagram).toMatchObject({ leads: 0.33, won: 0.33 });
    expect(r.Direct!.leads).toBe(1.33);

    r = rowsOf((await multitouch(s, "model=position")).body);
    expect(r.winter!.leads).toBe(0.4);
    expect(r.Instagram!.leads).toBe(0.2);
    expect(r.Direct!.leads).toBe(1.4);
    expect(r.winter!.wonValue).toBe(360);

    r = rowsOf((await multitouch(s, "model=last_non_direct")).body);
    expect(r.Instagram).toMatchObject({ leads: 1, wonValue: 900 });
    // Visitor 2 only ever came direct, so that visit keeps the credit.
    expect(r.Direct!.leads).toBe(1);

    const decay = (await multitouch(s, "model=time_decay")).body as { rows: Row[] };
    r = rowsOf(decay);
    expect(r.Direct!.leads).toBeGreaterThan(r.Instagram!.leads);
    expect(r.Instagram!.leads).toBeGreaterThan(r.winter!.leads);
    expect(decay.rows.reduce((a, x) => a + x.leads, 0)).toBeCloseTo(2, 1);
  });

  it("groups by channel and lists the common paths with days to lead", async () => {
    const s = await setup();
    await story(s);
    const res = await multitouch(s, "model=linear&by=channel");
    expect(res.status).toBe(200);
    expect(Object.keys(rowsOf(res.body)).sort()).toEqual(["Direct", "Paid ads", "Social"]);
    expect(res.body.paths).toHaveLength(2);
    const long = res.body.paths.find((p: { steps: string[] }) => p.steps.length === 3);
    expect(long).toMatchObject({ steps: ["Google ads", "Instagram", "Direct"], leads: 1, avgTouches: 3 });
    expect(long.avgDaysToLead).toBeGreaterThanOrEqual(9.9);
    expect(long.avgDaysToLead).toBeLessThanOrEqual(10.1);
  });

  it("refuses a model it does not know, and other workspaces' sites", async () => {
    const s = await setup();
    expect((await multitouch(s, "model=magic")).status).toBe(422);
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const res = await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/multitouch?from=${today()}&to=${today()}`);
    expect(res.status).toBe(404);
  });

  it("lists one lead's touches with each model's credit", async () => {
    const s = await setup();
    const { won } = await story(s);
    const res = await (await as(s.owner)).get(`${s.base}/site/leads/${won.id}/touches`);
    expect(res.status).toBe(200);
    expect(res.body.found).toBe(true);
    expect(res.body.path).toEqual(["Google ads", "Instagram", "Direct"]);
    expect(res.body.touches.map((t: { label: string }) => t.label)).toEqual(["Google ads", "Instagram", "Direct"]);
    expect(res.body.touches[0]).toMatchObject({ campaign: "winter", clickIdType: "gclid", credit: { first: 1, last: 0, position: 0.4, last_non_direct: 0 } });
    expect(res.body.touches[1].credit.last_non_direct).toBe(1);
    const nobody = await prisma.lead.findFirstOrThrow({ where: { email: "nobody@example.com" } });
    expect((await (await as(s.owner)).get(`${s.base}/site/leads/${nobody.id}/touches`)).body).toMatchObject({ found: false, touches: [] });
  });

  it("is in the client link as totals only; one lead's touches are not", async () => {
    const s = await setup();
    const { won } = await story(s);
    const made = await (await as(s.owner)).post(`${s.base}/site/properties/${s.site.id}/shares`).send({ name: "For Acme" });
    expect(made.status).toBe(201);
    const token = made.body.token as string;
    const res = await (await anon()).get(`/api/share/site/${token}/multitouch?from=${today()}&to=${today()}&model=position`);
    expect(res.status).toBe(200);
    expect(res.body.model).toBe("position");
    expect(JSON.stringify(res.body)).not.toMatch(/example\.com|visitor000|session000/);
    expect((await (await anon()).get(`/api/share/site/${token}/leads/${won.id}/touches`)).status).toBe(404);
    expect((await (await anon()).get(`/api/share/site/${token}/linked-domains`)).status).toBe(404);
  });
});

const send = async (key: string, events: object[], origin: string) =>
  (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Content-Type", "text/plain").set("Origin", origin).send(JSON.stringify({ k: key, e: events }));

describe("cross-domain tracking", () => {
  const put = async (s: Setup, domains: string[]) => (await as(s.owner)).put(`${s.base}/site/properties/${s.site.id}/linked-domains`).send({ domains });

  it("keeps a checked list of linked domains that only managers change", async () => {
    const s = await setup();
    const ok = await put(s, ["https://www.Book.Acme.in/form", "book.acme.in", "shop.acme.co"]);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ domain: "acme.com", domains: ["book.acme.in", "shop.acme.co"] });
    expect((await put(s, ["not a host"])).status).toBe(422);
    expect((await put(s, Array.from({ length: 11 }, (_, i) => `d${i}.com`))).status).toBe(422);
    expect((await put(s, ["blog.acme.com"])).status).toBe(400);
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`${s.base}/site/properties/${s.site.id}/linked-domains`)).body.domains).toEqual(["book.acme.in", "shop.acme.co"]);
    expect((await a.put(`${s.base}/site/properties/${s.site.id}/linked-domains`).send({ domains: [] })).status).toBe(403);
  });

  it("accepts events from linked domains, and a visit from one is not a referral", async () => {
    const s = await setup();
    const ev = (sessionId: string, r: string) => ({ t: "pageview", v: "visitor0001", s: sessionId, p: "/form", r, w: 1200 });
    await send(s.site.publicKey, [ev("session0001", "")], "https://book.acme.in");
    expect(await prisma.siteEvent.count()).toBe(0);

    expect((await put(s, ["book.acme.in"])).status).toBe(200);
    expect((await send(s.site.publicKey, [ev("session0002", "https://acme.com/landing")], "https://book.acme.in")).status).toBe(204);
    expect((await send(s.site.publicKey, [ev("session0003", "https://www.book.acme.in/x")], "https://acme.com")).status).toBe(204);
    expect((await send(s.site.publicKey, [ev("session0004", "https://other.com/")], "https://evil.com")).status).toBe(204);
    const rows = await prisma.siteEvent.findMany({ orderBy: { sessionId: "asc" } });
    expect(rows.map((r) => [r.sessionId, r.referrerHost, r.channel])).toEqual([
      ["session0002", null, "direct"],
      ["session0003", null, "direct"],
    ]);

    const config = await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://book.acme.in");
    expect(config.body.ld).toEqual(["acme.com", "book.acme.in"]);
    expect((await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://evil.com")).body.ld).toEqual([]);
  });

  it("the script carries the visitor across with a short-lived link, then removes it from the address", async () => {
    const s = await setup();
    const js = (await (await anon()).get("/api/a.js")).text;
    expect(js).toContain("_ash");
    const key = s.site.publicKey;
    const page = (url: string, before = "") =>
      new JSDOM(`<!doctype html><html><head><script>${before}</script><script data-key="${key}" data-api="https://app.test/api/collect">${js}</script></head><body><a id="out" href="https://book.acme.in/form?x=1">Book</a><a id="other" href="https://other.com/">Other</a></body></html>`, { url, runScripts: "dangerously" });

    // On acme.com: links to the linked domain get a fresh linker on click, others are left alone.
    const ld = JSON.stringify({ t: Date.now(), d: ["acme.com", "book.acme.in"] });
    const a = page("https://acme.com/landing", `localStorage.setItem("_ash_ld", ${JSON.stringify(ld)})`);
    const out = a.window.document.getElementById("out") as HTMLAnchorElement;
    out.dispatchEvent(new a.window.MouseEvent("mousedown", { bubbles: true }));
    const linker = new URL(out.href).searchParams.get("_ash")!;
    expect(new URL(out.href).searchParams.get("x")).toBe("1");
    const ids = readLinker(key, linker);
    expect(ids?.visitorId).toBe(a.window.localStorage.getItem("_ash_v"));
    expect(ids?.sessionId).toBe(JSON.parse(a.window.localStorage.getItem("_ash_s")!).id);
    const other = a.window.document.getElementById("other") as HTMLAnchorElement;
    other.dispatchEvent(new a.window.MouseEvent("mousedown", { bubbles: true }));
    expect(other.href).toBe("https://other.com/");

    // On book.acme.in: the same visitor and visit continue, and the address is cleaned.
    const b = page(`https://book.acme.in/form?x=1&_ash=${encodeURIComponent(linker)}#top`);
    expect(b.window.location.href).toBe("https://book.acme.in/form?x=1#top");
    expect(b.window.localStorage.getItem("_ash_v")).toBe(ids!.visitorId);
    expect(JSON.parse(b.window.localStorage.getItem("_ash_s")!).id).toBe(ids!.sessionId);

    // An old linker (over two minutes) is removed but not taken up.
    const ts = Date.now() - 180_000;
    const body = `visitor9999.session9999.${ts}`;
    const c = page(`https://book.acme.in/form?_ash=${body}.${linkerSignature(key, body)}`);
    expect(c.window.location.search).toBe("");
    expect(c.window.localStorage.getItem("_ash_v")).not.toBe("visitor9999");
    for (const w of [a, b, c]) w.window.close();
  });
});
