/**
 * Landing pages in integration tests: a workspace with a tracked site and a published page, render tokens that
 * look old enough to pass the time-to-submit check, and a jsdom run of the served page with its tracker.
 */
import { expect } from "vitest";
import { anon, as } from "./api";
import { createOrg, createUser } from "./factories";

export const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";

let ipSeq = 1;
/** A different client address per call, so the public rate limits of one test never trip another. */
export const nextIp = () => `203.0.113.${ipSeq++ % 250}`;

export async function landingSetup(opts: { domain?: string } = {}) {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const a = await as(owner);
  const site = (await a.post(`${base}/site/properties`).send({ name: "Acme", domain: opts.domain ?? "acme.com" })).body as { id: string; publicKey: string };
  expect(site.publicKey).toBeTruthy();
  return { owner, ...made, base, a, site };
}

export type Setup = Awaited<ReturnType<typeof landingSetup>>;

/** Creates a page from the lead template (optionally with other content) and publishes it. */
export async function publishedPage(s: Setup, opts: { slug?: string; content?: (c: any) => any; link?: boolean } = {}) {
  const made = await s.a.post(`${s.base}/landing/pages`).send({ title: "Diwali offer", slug: opts.slug ?? "diwali", propertyId: opts.link === false ? null : s.site.id });
  expect(made.status).toBe(201);
  let page = made.body;
  if (opts.content) {
    const res = await s.a.patch(`${s.base}/landing/pages/${page.id}`).send({ content: opts.content(structuredClone(page.content)) });
    expect(res.status).toBe(200);
    page = res.body;
  }
  const pub = await s.a.post(`${s.base}/landing/pages/${page.id}/publish`);
  expect(pub.status).toBe(200);
  const overview = (await s.a.get(`${s.base}/landing`)).body as { siteSlug: string };
  return { ...pub.body, siteSlug: overview.siteSlug } as { id: string; slug: string; siteSlug: string; path: string; content: any };
}

/** A render token from `ageMs` ago, as the page would have carried. */
export async function oldToken(pageId: string, ageMs = 10_000) {
  const { issueRenderToken } = await import("../../apps/api/src/lib/landing");
  return issueRenderToken(pageId, Date.now() - ageMs);
}

export async function submit(body: Record<string, unknown>, ip = nextIp()) {
  return (await anon()).post("/api/public/pages/submit").set("X-Forwarded-For", ip).set("User-Agent", AGENT).send(body);
}

type Sent = { url: string; body: string };

/**
 * Loads a served landing page in jsdom: the page's own scripts run, and the tracker (/api/a.js?k=…) is put inline
 * with the same attributes. fetch is recorded; collect/config answers with `config()`, other calls with `answer()`.
 */
export async function runPage(html: string, opts: { url: string; stored?: Record<string, string>; config?: () => unknown; answer?: (url: string, body: string) => { status: number; body: unknown }; beforeRun?: (w: any) => void }) {
  const { JSDOM, VirtualConsole } = (await import("jsdom")) as unknown as {
    JSDOM: new (html: string, opts: object) => { window: Record<string, any> };
    VirtualConsole: new () => { on: (ev: string, fn: (e: { message?: string }) => void) => void };
  };
  const m = /<script async src="(\/api\/a\.js\?k=[^"]+)"([^>]*)><\/script>/.exec(html);
  let page = html;
  if (m) {
    const tracker = await (await anon()).get(m[1]!);
    // An inline script has no src, so the collector address comes from data-api (as on the real page, the same origin).
    page = html.replace(m[0], () => `<script${m[2]} data-api="${new URL(opts.url).origin}/api/collect">${tracker.text}</script>`);
  }
  // External scripts (Google) are not loaded; only inline ones run.
  page = page.replace(/<script async src="https:\/\/www\.googletagmanager\.com[^>]*><\/script>/g, "");
  const sent: Sent[] = [];
  const errors: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => errors.push(String(e.message ?? e)));
  const dom = new JSDOM(page, {
    url: opts.url,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(w: Record<string, any>) {
      for (const [k, v] of Object.entries(opts.stored ?? {})) w.localStorage.setItem(k, v);
      w.fetch = async (url: string, init?: { body?: string }) => {
        const body = init?.body ?? "";
        sent.push({ url: String(url), body: typeof body === "string" ? body : "" });
        if (String(url).includes("/collect/config")) {
          const out = opts.config ? opts.config() : { x: [], pc: "off", cm: "off" };
          return { status: 200, json: async () => out };
        }
        const r = opts.answer ? opts.answer(String(url), typeof body === "string" ? body : "") : { status: 204, body: {} };
        return { status: r.status, json: async () => r.body };
      };
      opts.beforeRun?.(w);
    },
  });
  const w = dom.window;
  return { w, doc: w.document as Document, sent, errors };
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
