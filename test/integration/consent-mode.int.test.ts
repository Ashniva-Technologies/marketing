/**
 * Google Consent Mode v2: the site's setting, the defaults snippet, the tracker passing the visitor's choice on to
 * Google's tags (gtag or dataLayer) for ad_storage, analytics_storage, ad_user_data and ad_personalization, and
 * landing pages putting the defaults before the Google tag.
 */
import { CONSENT_REGIONS } from "@ashniva/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { anon } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createUser } from "../helpers/factories";
import { as } from "../helpers/api";
import { landingSetup, publishedPage, runPage, wait, type Setup } from "../helpers/landing";

beforeEach(async () => {
  await resetDb();
});

const GRANTED = { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" };
const DENIED = { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const setMode = (s: Setup, consentMode: string) => s.a.patch(`${s.base}/site/properties/${s.site.id}/privacy`).send({ consentMode });

/** A page of the site with the tracker from a.js?k=…, the defaults snippet (when given) and optionally gtag. */
async function sitePage(s: Setup, opts: { attrs?: string; stored?: Record<string, string>; gtag?: boolean; snippet?: string | null; banner?: boolean } = {}) {
  const script = await (await anon()).get(`/api/a.js?k=${s.site.publicKey}`);
  const head = opts.snippet ? `<script>${opts.snippet}</script>` : "";
  const gtag = opts.gtag ? "<script>window.dataLayer=window.dataLayer||[];window.__gtagCalls=[];window.gtag=function(){window.__gtagCalls.push(Array.prototype.slice.call(arguments));dataLayer.push(arguments)};</script>" : "";
  const html = `<!doctype html><html><head>${head}${gtag}</head><body><h1>Hi</h1><script data-key="${s.site.publicKey}" data-api="http://localhost/api/collect" ${opts.attrs ?? ""}>${script.text}</script></body></html>`;
  return runPage(html, { url: "https://acme.com/", stored: opts.stored });
}
const layer = (w: any) => Array.from((w.dataLayer ?? []) as IArguments[]).map((a) => (a && typeof a === "object" && "length" in a ? Array.from(a as ArrayLike<unknown>) : a));
const updates = (w: any) => layer(w).filter((c: any) => Array.isArray(c) && c[0] === "consent" && c[1] === "update").map((c: any) => c[2]);

describe("the site's setting", () => {
  it("is off by default; managers turn it on and get the defaults snippet", async () => {
    const s = await landingSetup();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).patch(`${s.base}/site/properties/${s.site.id}/privacy`).send({ consentMode: "eea" })).status).toBe(403);
    expect((await setMode(s, "bogus")).status).toBe(422);
    const on = await setMode(s, "eea");
    expect(on.body.consentMode).toBe("eea");
    expect(on.body.consentSnippet).toContain("gtag('consent','default'");
    expect(on.body.consentSnippet).toContain(`'region':[${CONSENT_REGIONS.map((r) => `'${r}'`).join(",")}]`);
    expect((await (await as(analyst)).get(`${s.base}/site/properties/${s.site.id}/privacy`)).body.consentMode).toBe("eea");

    const cfg = (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://acme.com")).body;
    expect(cfg).toMatchObject({ cm: "eea", pc: "off" });
    // Other sites learn nothing.
    expect((await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "https://evil.example")).body).toMatchObject({ cm: "off", pc: "off" });
    expect((await (await anon()).get(`/api/a.js?k=${s.site.publicKey}`)).text).toContain('"cm":"eea"');
  });
});

describe("the tracker", () => {
  it("sets the defaults first (EEA denied, elsewhere granted) and passes a banner Accept on to gtag", async () => {
    const s = await landingSetup();
    const snippet = (await setMode(s, "eea")).body.consentSnippet as string;
    const r = await sitePage(s, { snippet, gtag: true, attrs: "data-require-consent data-banner" });
    await wait(20);
    const calls = layer(r.w);
    expect(calls[0]).toEqual(["consent", "default", { ...DENIED, wait_for_update: 500, region: [...CONSENT_REGIONS] }]);
    expect(calls[1]).toEqual(["consent", "default", GRANTED]);
    expect(updates(r.w)).toEqual([]);
    // Nothing was sent before the choice.
    expect(r.sent.filter((x) => x.url.endsWith("/api/collect"))).toHaveLength(0);
    const accept = Array.from(r.doc.querySelectorAll("button")).find((b) => b.textContent === "Accept")!;
    accept.click();
    expect(r.w.__gtagCalls).toContainEqual(["consent", "update", GRANTED]);
    expect(r.w.localStorage.getItem("_ash_c")).toBe("1");
  });

  it("passes a Decline on as denied, and a stored choice at every page load", async () => {
    const s = await landingSetup();
    await setMode(s, "eea");
    const r = await sitePage(s, { attrs: "data-require-consent data-banner" });
    await wait(20);
    Array.from(r.doc.querySelectorAll("button")).find((b) => b.textContent === "No thanks")!.click();
    expect(updates(r.w)).toEqual([DENIED]);

    const back = await sitePage(s, { attrs: "data-require-consent", stored: { _ash_c: "1" } });
    expect(updates(back.w)).toEqual([GRANTED]);
    const declined = await sitePage(s, { attrs: "data-require-consent", stored: { _ash_c: "0" } });
    expect(updates(declined.w)).toEqual([DENIED]);
  });

  it("passes on ashniva('consent', …) and works from the script attribute alone", async () => {
    const s = await landingSetup();
    const r = await sitePage(s, { attrs: "data-require-consent data-consent-mode" });
    await wait(20);
    r.w.ashniva("consent", true);
    expect(updates(r.w)).toEqual([GRANTED]);
    // The update reached dataLayer as a gtag-style arguments object.
    const last = (r.w.dataLayer as unknown[]).at(-1) as IArguments;
    expect(Object.prototype.toString.call(last)).toBe("[object Arguments]");
  });

  it("leaves Google's tags alone when consent mode is off", async () => {
    const s = await landingSetup();
    const r = await sitePage(s, { attrs: "data-require-consent data-banner", stored: {} });
    await wait(20);
    Array.from(r.doc.querySelectorAll("button")).find((b) => b.textContent === "Accept")!.click();
    expect(r.w.dataLayer).toBeUndefined();
    expect(r.errors).toEqual([]);
  });
});

describe("landing pages", () => {
  it("put the consent defaults before the Google tag and Tag Manager, and the tracker passes choices on", async () => {
    const s = await landingSetup();
    await setMode(s, "all");
    const page = await publishedPage(s, {
      content: (c) => {
        c.settings = { consentBanner: true, googleTagId: "G-TEST12345", gtmId: "GTM-ABCD123" };
        return c;
      },
    });
    const html = (await (await anon()).get(`/api/public/pages/render?site=${page.siteSlug}&slug=${page.slug}`)).text;
    const defaults = html.indexOf("gtag('consent','default'");
    expect(defaults).toBeGreaterThan(0);
    expect(html.indexOf("googletagmanager.com/gtag/js?id=G-TEST12345")).toBeGreaterThan(defaults);
    expect(html.indexOf("googletagmanager.com/gtm.js?id=")).toBeGreaterThan(defaults);
    expect(html).toContain("data-require-consent data-banner data-consent-mode");

    const r = await runPage(html, { url: `http://localhost:3100${page.path}` });
    await wait(20);
    const calls = layer(r.w);
    expect(calls[0]).toEqual(["consent", "default", { ...DENIED, wait_for_update: 500 }]);
    expect(calls).toContainEqual(["config", "G-TEST12345"]);
    // gtag('config') comes after the default.
    expect(calls.findIndex((c: any) => Array.isArray(c) && c[0] === "config")).toBeGreaterThan(0);
    Array.from(r.doc.querySelectorAll("button")).find((b) => b.textContent === "Accept")!.click();
    expect(updates(r.w)).toEqual([GRANTED]);
  });

  it("have no consent defaults when the site has consent mode off", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const html = (await (await anon()).get(`/api/public/pages/render?site=${page.siteSlug}&slug=${page.slug}`)).text;
    expect(html).not.toContain("gtag('consent'");
    expect(html).not.toContain("data-consent-mode");
  });
});
