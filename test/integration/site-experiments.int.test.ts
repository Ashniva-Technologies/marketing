/**
 * A/B tests on a tracked site (set up, run, results, what the script gets and does with it)
 * and the per-ad filters on the click heatmap.
 */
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
  const site = res.body as { id: string; publicKey: string };
  return { owner, ...made, base, site, tests: `${base}/site/properties/${site.id}/experiments` };
}

async function send(key: string, events: object[]) {
  const res = await (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain").send(JSON.stringify({ k: key, e: events }));
  expect(res.status).toBe(204);
}
const vid = (n: number) => `visitor${n.toString().padStart(4, "0")}`;
const sid = (n: number) => `session${n.toString().padStart(4, "0")}`;

const headline = {
  name: "Pricing headline",
  path: "/pricing",
  goal: "form_submit",
  variants: [
    { name: "Original", weight: 50 },
    { name: "Variant B", weight: 50, changes: [{ selector: "h1", kind: "text", value: "Save 20% today" }] },
  ],
};

describe("setting up a test", () => {
  it("lets managers run tests and everyone with data access read them", async () => {
    const s = await setup();
    const manager = await createUser();
    const analyst = await createUser();
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);

    expect((await (await as(analyst)).post(s.tests).send(headline)).status).toBe(403);
    const made = await (await as(manager)).post(s.tests).send(headline);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ status: "draft", goalLabel: "Form sent", winnerKey: null });
    expect(made.body.variants.map((v: { key: string }) => v.key)).toEqual(["a", "b"]);
    expect(made.body.verdict.level).toBe("wait");

    const list = await (await as(analyst)).get(s.tests);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect((await (await as(analyst)).post(`${s.tests}/${made.body.id}/start`)).status).toBe(403);

    const m = await as(manager);
    expect((await m.post(`${s.tests}/${made.body.id}/start`)).body).toMatchObject({ status: "running" });
    // Who sees what cannot change once visitors have been split.
    expect((await m.patch(`${s.tests}/${made.body.id}`).send({ variants: headline.variants })).status).toBe(400);
    expect((await m.patch(`${s.tests}/${made.body.id}`).send({ name: "Pricing hero" })).body.name).toBe("Pricing hero");
    expect((await m.post(`${s.tests}/${made.body.id}/pause`)).body.status).toBe("paused");
    expect((await m.post(`${s.tests}/${made.body.id}/pause`)).status).toBe(400);
    expect((await m.post(`${s.tests}/${made.body.id}/start`)).body.status).toBe("running");
    const won = await m.post(`${s.tests}/${made.body.id}/winner`).send({ key: "b" });
    expect(won.body).toMatchObject({ status: "stopped", winnerKey: "b" });
    expect(won.body.endedAt).toBeTruthy();
    expect((await m.delete(`${s.tests}/${made.body.id}`)).status).toBe(204);
    expect(await prisma.siteExperiment.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: "site.experiment_" } } })).toBeGreaterThanOrEqual(6);
  });

  it("refuses unsafe or impossible variants", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const post = (body: object) => a.post(s.tests).send({ ...headline, ...body });
    const split = (b: object) => ({ variants: [{ name: "Original", weight: 50 }, { name: "B", weight: 50, ...b }] });
    expect((await post(split({ redirect: "https://evil.com/pricing" }))).status).toBe(400);
    expect((await post(split({ redirect: "//evil.com/x" }))).status).toBe(400);
    expect((await post(split({ redirect: "javascript:alert(1)" }))).status).toBe(400);
    expect((await post(split({ redirect: "/pricing/" }))).status).toBe(400);
    expect((await post(split({ changes: [{ selector: "a", kind: "href", value: "javascript:alert(1)" }] }))).status).toBe(422);
    expect((await post(split({ changes: [{ selector: "<script>", kind: "hide" }] }))).status).toBe(422);
    expect((await post({ goal: "goal:nope" })).status).toBe(400);
    expect((await post({ variants: [{ name: "Original", weight: 60 }, { name: "B", weight: 30, redirect: "/b" }] })).status).toBe(422);
    expect((await post(split({ redirect: "https://www.acme.com/pricing-b" }))).status).toBe(201);
    expect((await post(split({ redirect: "/pricing-b" }))).status).toBe(201);
    const other = await createOrg(await createUser());
    const stranger = await prisma.membership.findFirstOrThrow({ where: { orgId: other.org.id } });
    expect((await (await as({ id: stranger.userId })).get(s.tests.replace(s.workspace.id, other.workspace.id))).status).toBe(404);
  });

  it("serves only running tests to the script, and only to the site's own pages", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const one = (await a.post(s.tests).send(headline)).body;
    const two = (await a.post(s.tests).send({ ...headline, name: "Split", path: "/", variants: [{ name: "Original", weight: 30 }, { name: "B", weight: 70, redirect: "/home-b" }] })).body;
    const config = async (origin = "https://acme.com") => (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", origin)).body;
    expect((await config()).x).toEqual([]);
    await a.post(`${s.tests}/${one.id}/start`);
    await a.post(`${s.tests}/${two.id}/start`);
    expect((await config()).x).toEqual([
      { id: one.id, p: "/pricing", v: [{ k: "a", w: 50 }, { k: "b", w: 50, c: [{ s: "h1", k: "text", v: "Save 20% today" }] }] },
      { id: two.id, p: "/", v: [{ k: "a", w: 30 }, { k: "b", w: 70, r: "/home-b" }] },
    ]);
    expect((await config("https://other.org")).x).toEqual([]);
    await a.post(`${s.tests}/${two.id}/pause`);
    expect((await config()).x.map((x: { id: string }) => x.id)).toEqual([one.id]);
  });
});

describe("results", () => {
  it("counts visitors per variant and the ones who reached the goal after seeing it", async () => {
    const s = await setup();
    const a = await as(s.owner);
    await a.patch(`${s.base}/site/properties/${s.site.id}`).send({ goals: [{ id: "thanks", name: "Thank-you page", type: "page", match: "/thanks" }] });
    const x = (await a.post(s.tests).send(headline)).body;
    const y = (await a.post(s.tests).send({ ...headline, name: "Same page, page goal", goal: "goal:thanks" })).body;
    expect((await a.get(`${s.tests}/${x.id}`)).body.results.every((r: { visitors: number }) => r.visitors === 0)).toBe(true);
    await a.post(`${s.tests}/${x.id}/start`);
    await a.post(`${s.tests}/${y.id}/start`);

    // A form sent before the test, or by someone who never saw the page, does not count.
    await send(s.site.publicKey, [{ t: "event", v: vid(9), s: sid(9), n: "form_submit", p: "/contact", pr: { form: "c" } }]);
    for (let i = 1; i <= 8; i++) {
      const variant = i <= 4 ? "a" : "b";
      await send(s.site.publicKey, [{ t: "pageview", v: vid(i), s: sid(i), p: "/pricing", pr: { exp: `${x.id}:${variant},${y.id}:${variant}` } }]);
    }
    // A forged tag is dropped with its event.
    await send(s.site.publicKey, [{ t: "pageview", v: vid(10), s: sid(10), p: "/pricing", pr: { exp: "x:b" } }]);
    for (const i of [1, 5, 6, 7]) await send(s.site.publicKey, [{ t: "event", v: vid(i), s: sid(i), n: "form_submit", p: "/pricing", pr: { form: "lead", exp: `${x.id}:${i === 1 ? "a" : "b"}` } }]);
    await send(s.site.publicKey, [{ t: "pageview", v: vid(5), s: sid(5), p: "/thanks" }]);
    expect(await prisma.siteEvent.count({ where: { visitorId: vid(10) } })).toBe(0);

    const r = (await a.get(`${s.tests}/${x.id}`)).body;
    expect(r.results).toMatchObject([
      { key: "a", visitors: 4, conversions: 1, rate: 0.25, uplift: null },
      { key: "b", visitors: 4, conversions: 3, rate: 0.75 },
    ]);
    expect(r.results[1].uplift).toBeCloseTo(2, 10);
    expect(r.results[0].probBest + r.results[1].probBest).toBeCloseTo(1, 10);
    expect(r.results[1].probBest).toBeGreaterThan(0.8);
    expect(r.verdict).toMatchObject({ level: "wait" });
    expect(r.verdict.text).toMatch(/^Not enough visitors yet/);

    const page = (await a.get(`${s.tests}/${y.id}`)).body;
    expect(page.results.map((v: { conversions: number }) => v.conversions)).toEqual([0, 1]);

    // A stopped test keeps its numbers, and later visits are not added.
    await a.post(`${s.tests}/${x.id}/stop`);
    await new Promise((res) => setTimeout(res, 5));
    await send(s.site.publicKey, [{ t: "pageview", v: vid(11), s: sid(11), p: "/pricing", pr: { exp: `${x.id}:a` } }]);
    expect((await a.get(`${s.tests}/${x.id}`)).body.results[0].visitors).toBe(4);
  });
});

describe("per-ad heatmap", () => {
  it("narrows clicks and scroll depth to one campaign, ad or click id, and lists what is available", async () => {
    const s = await setup();
    const winter = { v: vid(1), s: sid(1) };
    const summer = { v: vid(2), s: sid(2) };
    await send(s.site.publicKey, [
      { t: "pageview", ...winter, p: "/", us: "google", um: "cpc", uc: "winter", ucn: "red-banner", ci: "gclid", cv: "g1", r: "" },
      { t: "click", ...winter, p: "/", pr: { x: 10, y: 100, sel: "a.buy", txt: "Buy", vw: 1200 } },
      { t: "leave", ...winter, p: "/", ms: 4000, sc: 100 },
      { t: "pageview", ...summer, p: "/", us: "facebook", um: "paid_social", uc: "summer", ucn: "video", ci: "fbclid", cv: "f1", r: "" },
      { t: "click", ...summer, p: "/", pr: { x: 90, y: 300, sel: "nav a", txt: "Menu", vw: 1200 } },
      { t: "click", ...summer, p: "/", pr: { x: 90, y: 320, sel: "nav a", txt: "Menu", vw: 1200 } },
      { t: "pageview", ...summer, p: "/about" },
      { t: "leave", ...summer, p: "/", ms: 2000, sc: 20 },
    ]);
    await send(s.site.publicKey, [{ t: "pageview", v: vid(3), s: sid(3), p: "/", r: "" }, { t: "click", v: vid(3), s: sid(3), p: "/", pr: { x: 50, y: 50, sel: "p", vw: 1200 } }]);
    const a = await as(s.owner);
    const heat = async (q = "") => (await a.get(`${s.base}/site/properties/${s.site.id}/heatmap?from=${today()}&to=${today()}&path=/${q}`)).body;

    const all = await heat();
    expect(all.totalClicks).toBe(4);
    expect(all.sources.ads).toEqual(expect.arrayContaining([{ campaign: "winter", ad: "red-banner", sessions: 1 }, { campaign: "summer", ad: "video", sessions: 1 }]));
    expect(all.sources.clickIds.map((c: { type: string }) => c.type).sort()).toEqual(["fbclid", "gclid"]);
    expect(all.sources.channels.find((c: { channel: string }) => c.channel === "paid")).toEqual({ channel: "paid", sessions: 2 });
    expect(all.filter).toBeUndefined();

    const w = await heat("&campaign=winter");
    expect(w).toMatchObject({ totalClicks: 1, views: 1, scroll: { leaves: 1, p100: 100 }, filter: { campaign: "winter" } });
    expect(w.elements.map((e: { selector: string }) => e.selector)).toEqual(["a.buy"]);
    // The page list and the pickers stay whole, so another ad can be picked.
    expect(w.paths.map((p: { path: string }) => p.path)).toContain("/about");
    expect(w.sources.ads).toHaveLength(2);

    expect((await heat("&ad=video")).totalClicks).toBe(2);
    expect((await heat("&source=fbclid")).scroll).toMatchObject({ leaves: 1, p25: 0 });
    expect((await heat("&source=paid")).totalClicks).toBe(3);
    expect((await heat("&source=direct")).totalClicks).toBe(1);
    expect((await heat("&source=nonsense")).totalClicks).toBe(0);
    expect((await heat("&campaign=winter&ad=video")).totalClicks).toBe(0);
    expect((await heat("&campaign=winter&device=mobile")).totalClicks).toBe(0);
  });
});

describe("the script in a page", () => {
  type Sent = { url: string; body: string };
  async function page(opts: { key: string; url: string; html: string; config: () => Promise<unknown> | unknown; stored?: Record<string, string>; src?: string }) {
    const { JSDOM, VirtualConsole } = (await import("jsdom")) as unknown as {
      JSDOM: new (html: string, opts: object) => { window: Record<string, any> };
      VirtualConsole: new () => { on: (ev: string, fn: (e: { message?: string }) => void) => void };
    };
    const script = await (await anon()).get(opts.src ?? "/api/a.js");
    const sent: Sent[] = [];
    const styles: string[] = [];
    const errors: string[] = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", (e) => errors.push(String(e.message ?? e)));
    const dom = new JSDOM(`<!doctype html><html><head></head><body>${opts.html}<script data-key="${opts.key}" data-api="http://localhost/api/collect">${script.text}</script></body></html>`, {
      url: opts.url,
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole,
      beforeParse(w: Record<string, any>) {
        for (const [k, v] of Object.entries(opts.stored ?? {})) w.localStorage.setItem(k, v);
        new w.MutationObserver((records: { addedNodes: { nodeName: string; textContent: string }[] }[]) => {
          for (const r of records) for (const node of r.addedNodes) if (node.nodeName === "STYLE") styles.push(node.textContent);
        }).observe(w.document, { childList: true, subtree: true });
        w.fetch = async (url: string, init?: { body?: string }) => {
          sent.push({ url, body: init?.body ?? "" });
          const out = url.includes("/collect/config") ? await opts.config() : {};
          return { json: async () => out };
        };
      },
    });
    const w = dom.window;
    const events = () => sent.filter((x) => x.url.endsWith("/api/collect")).flatMap((x) => (JSON.parse(x.body) as { e: { t: string; n?: string; p?: string; pr?: Record<string, unknown> }[] }).e);
    const configs = () => sent.filter((x) => x.url.includes("/collect/config")).length;
    return { w, doc: w.document as Document, sent, styles, errors, events, configs, leave: () => w.dispatchEvent(new w.Event("pagehide")) };
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("applies the variant the API serves, as text and attributes only, and tags the page view and goals", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const x = (
      await a.post(s.tests).send({
        name: "Pricing",
        path: "/pricing",
        goal: "form_submit",
        variants: [
          { name: "Original", weight: 0 },
          {
            name: "B",
            weight: 100,
            changes: [
              { selector: "h1", kind: "text", value: "<img src=x onerror=alert(1)>Save 20%" },
              { selector: ".banner", kind: "hide" },
              { selector: "a.cta", kind: "href", value: "/book" },
              { selector: "button.go", kind: "text", value: "Book a call" },
            ],
          },
        ],
      })
    ).body;
    await a.post(`${s.tests}/${x.id}/start`);
    const config = async () => (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://acme.com")).body;

    const p = await page({ key: s.site.publicKey, url: "https://acme.com/pricing/?utm_source=google", html: `<h1>Plans</h1><div class="banner">Old offer</div><a class="cta" href="/contact">Contact</a><button class="go">Go</button><form id="f"><input name="email" value="a@b.co"></form>`, config });
    await wait(500);
    const h1 = p.doc.querySelector("h1")!;
    expect(h1.textContent).toBe("<img src=x onerror=alert(1)>Save 20%");
    expect(h1.querySelector("img")).toBeNull();
    expect((p.doc.querySelector(".banner") as HTMLElement).style.display).toBe("none");
    expect(p.doc.querySelector("a.cta")!.getAttribute("href")).toBe("/book");
    expect(p.doc.querySelector("button.go")!.textContent).toBe("Book a call");
    expect(JSON.parse(p.w.localStorage.getItem("_ash_xa"))).toEqual({ [x.id]: "b" });

    p.doc.getElementById("f")!.dispatchEvent(new p.w.Event("submit", { bubbles: true, cancelable: true }));
    p.leave();
    await wait(50);
    const evs = p.events();
    expect(evs.find((e) => e.t === "pageview")!.pr).toEqual({ exp: `${x.id}:b` });
    expect(evs.find((e) => e.n === "form_submit")!.pr).toMatchObject({ exp: `${x.id}:b`, form: "f" });
    expect(evs.find((e) => e.t === "leave")!.pr).toBeUndefined();
    // The collector takes the tagged events, and the results count them.
    for (const body of p.sent.filter((y) => y.url.endsWith("/api/collect")).map((y) => y.body)) {
      const res = await (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain").send(body);
      expect(res.status).toBe(204);
    }
    expect((await a.get(`${s.tests}/${x.id}`)).body.results[1]).toMatchObject({ visitors: 1, conversions: 1 });
    // Tests, replay and cross-domain settings all came from one config request.
    expect(p.configs()).toBe(1);
  });

  it("applies a first visit's variant from the script itself (a.js?k=), before the config request answers", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const x = (await a.post(s.tests).send({ ...headline, variants: [{ name: "Original", weight: 0 }, { name: "B", weight: 100, changes: [{ selector: "h1", kind: "text", value: "Save 20% today" }] }] })).body;
    await a.post(`${s.tests}/${x.id}/start`);
    await a.patch(`${s.base}/site/properties/${s.site.id}`).send({ replayEnabled: true });

    const src = `/api/a.js?k=${s.site.publicKey}`;
    const js = await (await anon()).get(src);
    expect(js.headers["cache-control"]).toBe("public, max-age=60");
    expect(js.text).toContain(x.id);
    expect(() => new Function(js.text)).not.toThrow();
    expect((await (await anon()).get(src).set("If-None-Match", js.headers.etag!)).status).toBe(304);
    // Old snippets and unknown keys get the same plain script as before.
    const plain = await (await anon()).get("/api/a.js");
    expect(plain.text).toContain("var INL=null;");
    expect((await (await anon()).get("/api/a.js?k=pk_live_nobody_0000000")).text).toBe(plain.text);

    const config = async () => {
      await wait(2000);
      return (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://acme.com")).body;
    };
    const p = await page({ key: s.site.publicKey, url: "https://acme.com/pricing", html: "<h1>Plans</h1>", config, src });
    await wait(30);
    expect(p.doc.querySelector("h1")!.textContent).toBe("Save 20% today");
    expect(p.styles.filter((t) => t.includes("opacity:0"))).toHaveLength(1);
    await wait(350);
    expect([...p.doc.querySelectorAll("style")].some((st) => st.textContent!.includes("opacity:0"))).toBe(false);
    p.leave();
    await wait(20);
    expect(p.events().find((e) => e.t === "pageview")!.pr).toEqual({ exp: `${x.id}:b` });
    expect(p.configs()).toBe(1);
  });

  it("counts a visitor whose page view went out before the test was known, through a follow-up exposure", async () => {
    const s = await setup();
    const a = await as(s.owner);
    const x = (await a.post(s.tests).send({ ...headline, variants: [{ name: "Original", weight: 0 }, { name: "B", weight: 100, changes: [{ selector: "h1", kind: "text", value: "Save 20% today" }] }] })).body;
    await a.post(`${s.tests}/${x.id}/start`);
    // No inline list (old snippet), nothing stored from an earlier visit, and a config answer slower than the 1.5s send.
    const config = async () => {
      await wait(1800);
      return (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://acme.com")).body;
    };
    const p = await page({ key: s.site.publicKey, url: "https://acme.com/pricing", html: `<h1>Plans</h1><form id="f"><input name="email" value="a@b.co"></form>`, config });
    await wait(1650);
    expect(p.events().filter((e) => e.t === "pageview")).toHaveLength(1);
    expect(p.events().find((e) => e.t === "pageview")!.pr).toBeUndefined();
    await wait(300);
    expect(p.doc.querySelector("h1")!.textContent).toBe("Save 20% today");
    p.doc.getElementById("f")!.dispatchEvent(new p.w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(20);
    const late = p.events().find((e) => e.n === "ab_view")!;
    expect(late).toMatchObject({ t: "event", p: "/pricing", pr: { exp: `${x.id}:b` } });
    expect(p.configs()).toBe(1);
    for (const body of p.sent.filter((y) => y.url.endsWith("/api/collect")).map((y) => y.body)) {
      const res = await (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://acme.com").set("Content-Type", "text/plain").send(body);
      expect(res.status).toBe(204);
    }
    expect(await prisma.siteEvent.count({ where: { name: "ab_view" } })).toBe(1);
    expect((await a.get(`${s.tests}/${x.id}`)).body.results[1]).toMatchObject({ key: "b", visitors: 1, conversions: 1 });
    // An exposure without a tag is not a valid event.
    await send(s.site.publicKey, [{ t: "event", v: vid(2), s: sid(2), n: "ab_view", p: "/pricing" }]);
    expect(await prisma.siteEvent.count({ where: { name: "ab_view" } })).toBe(1);
  });

  it("hides a page known to have a test for a moment only, and never a page without one", async () => {
    const cached = JSON.stringify({ t: Date.now(), x: [{ id: "cmexp0000001", p: "/pricing", v: [{ k: "a", w: 0 }, { k: "b", w: 100, c: [{ s: "h1", k: "text", v: "New" }] }] }] });
    const slow = () => new Promise((r) => setTimeout(() => r({ x: [] }), 2000));

    const other = await page({ key: "pk_live_testkey0001", url: "https://acme.com/about", html: "<h1>About</h1>", config: slow, stored: { _ash_x: cached } });
    await wait(50);
    expect(other.styles.filter((t) => t.includes("opacity:0"))).toHaveLength(0);
    expect(other.doc.querySelector("h1")!.textContent).toBe("About");

    const tested = await page({ key: "pk_live_testkey0001", url: "https://acme.com/pricing", html: "<h1>Old</h1>", config: slow, stored: { _ash_x: cached } });
    await wait(50);
    expect(tested.styles.filter((t) => t.includes("opacity:0"))).toHaveLength(1);
    expect(tested.doc.querySelector("h1")!.textContent).toBe("New");
    await wait(350);
    expect([...tested.doc.querySelectorAll("style")].some((st) => st.textContent!.includes("opacity:0"))).toBe(false);
  });

  it("sends a split-URL visitor to the other page after recording the view", async () => {
    const p = await page({
      key: "pk_live_testkey0001",
      url: "https://acme.com/?utm_campaign=winter",
      html: "<h1>Home</h1>",
      config: () => ({ x: [{ id: "cmexp0000002", p: "/", v: [{ k: "a", w: 0 }, { k: "b", w: 100, r: "/home-b" }] }] }),
    });
    await wait(300);
    // Sent at once, before leaving, with the variant on it.
    expect(p.events().find((e) => e.t === "pageview")!.pr).toEqual({ exp: "cmexp0000002:b" });
    expect(p.errors.some((m) => /navigation/i.test(m))).toBe(true);
  });
});
