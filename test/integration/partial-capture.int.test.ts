/**
 * Partial form capture: a phone or email typed into a form and left unsent becomes an "Abandoned form" lead, only
 * when the site switched it on, the visitor consented where asked, and never from sensitive fields. Such leads stay
 * out of conversions and Lead ROI until someone promotes them.
 */
import { queueLeadConversions } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS } from "@ashniva/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { anon } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { AGENT, landingSetup, nextIp, oldToken, publishedPage, runPage, submit, wait, type Setup } from "../helpers/landing";

beforeEach(async () => {
  await resetDb();
});

async function partial(body: Record<string, unknown>, origin = "https://acme.com", ua = AGENT) {
  return (await anon()).post("/api/collect/partial").set("Origin", origin).set("User-Agent", ua).set("X-Forwarded-For", nextIp()).set("Content-Type", "text/plain").send(JSON.stringify(body));
}
const setMode = (s: Setup, partialCapture: string) => s.a.patch(`${s.base}/site/properties/${s.site.id}/privacy`).send({ partialCapture });

describe("the collect/partial endpoint", () => {
  it("does nothing until the site switches it on, and then only for the forms it covers", async () => {
    const s = await landingSetup();
    const body = { k: s.site.publicKey, v: "visitor0001", p: "/contact?x=1", f: "contact", ph: "98765 43210" };
    expect((await partial(body)).status).toBe(204);
    expect(await prisma.lead.count()).toBe(0);

    expect((await s.a.get(`${s.base}/site/properties/${s.site.id}/privacy`)).body).toMatchObject({ partialCapture: "off", consentMode: "off", consentSnippet: null });
    expect((await setMode(s, "ours")).body.partialCapture).toBe("ours");
    await partial(body);
    expect(await prisma.lead.count()).toBe(0);
    await partial({ ...body, own: 1 });
    const lead = await prisma.lead.findFirstOrThrow();
    expect(lead).toMatchObject({ isPartial: true, source: "abandoned form", formName: "Abandoned form", phone: "+919876543210", workspaceId: s.workspace.id, status: "NEW" });
    expect(lead.fields).toEqual({ page: ["/contact"], form: ["contact"], visitor: ["visitor0001"] });

    await setMode(s, "all");
    // The same person again refreshes the one lead.
    await partial({ ...body, em: "Ravi@Example.com" });
    expect(await prisma.lead.count()).toBe(1);
    expect((await prisma.lead.findFirstOrThrow()).email).toBe("ravi@example.com");
  });

  it("ignores other sites, bots, junk values and people who are already leads", async () => {
    const s = await landingSetup();
    await setMode(s, "all");
    const body = { k: s.site.publicKey, v: "visitor0001", p: "/", f: "f", em: "a@b.co" };
    await partial(body, "https://evil.example");
    await partial(body, "https://acme.com", "Googlebot/2.1");
    await partial({ ...body, em: "not an email", ph: "12" });
    expect((await partial({ ...body, k: "pk_live_unknownkey" })).status).toBe(204);
    expect((await partial({ nope: 1 })).status).toBe(400);
    expect(await prisma.lead.count()).toBe(0);

    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "crm:1", email: "a@b.co", fields: {}, createdTime: new Date() } });
    await partial(body);
    expect(await prisma.lead.count({ where: { isPartial: true } })).toBe(0);
  });

  it("accepts our landing pages host once the site has a published page", async () => {
    const s = await landingSetup();
    await setMode(s, "ours");
    const body = { k: s.site.publicKey, v: "visitor0001", p: "/p/x/y", f: "form", ph: "9876543210", own: 1 };
    await partial(body, "https://app.example.com");
    expect(await prisma.lead.count()).toBe(0);
    await publishedPage(s);
    // In tests our host is localhost (WEB_URL), which the collector accepts anyway; a custom domain is checked in landing-pages.
    await partial(body, "http://localhost:3100");
    expect(await prisma.lead.count({ where: { isPartial: true } })).toBe(1);
  });
});

describe("abandoned-form leads", () => {
  it("stay out of conversions and Lead ROI until promoted, and give way to the real lead", async () => {
    const s = await landingSetup();
    await setMode(s, "all");
    await partial({ k: s.site.publicKey, v: "visitor0001", p: "/", f: "f", ph: "9876543210" });
    const lead = await prisma.lead.findFirstOrThrow({ where: { isPartial: true } });
    await prisma.lead.update({ where: { id: lead.id }, data: { campaignName: "Diwali-2026", gclid: "gclid-1" } });
    // A Google destination that would take this lead (it has a gclid) if it were a real one.
    await prisma.conversionDestination.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: "GOOGLE", datasetId: "123456789", mappings: DEFAULT_CONVERSION_MAPPINGS, enabled: true } });
    expect(await queueLeadConversions([lead.id])).toBe(0);
    expect(await prisma.conversionEvent.count()).toBe(0);

    const today = new Date().toISOString().slice(0, 10);
    const roi = await s.a.get(`${s.base}/lead-roi?from=${today}&to=${today}`);
    expect(roi.status).toBe(200);
    expect(JSON.stringify(roi.body)).not.toContain("Diwali-2026");

    const list = await s.a.get(`${s.base}/landing/abandoned`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ id: lead.id, phone: "+919876543210" });
    expect((await s.a.post(`${s.base}/landing/abandoned/${lead.id}/promote`)).status).toBe(200);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).isPartial).toBe(false);
    // Promoted, it goes out like any lead.
    expect(await queueLeadConversions([lead.id])).toBe(1);
    expect(JSON.stringify((await s.a.get(`${s.base}/lead-roi?from=${today}&to=${today}`)).body)).toContain("Diwali-2026");
    expect((await s.a.post(`${s.base}/landing/abandoned/${lead.id}/promote`)).status).toBe(404);
  });

  it("is replaced when the visitor sends the landing page form after all", async () => {
    const s = await landingSetup();
    await setMode(s, "ours");
    const page = await publishedPage(s);
    await partial({ k: s.site.publicKey, v: "visitor0001", p: page.path, f: "form", ph: "+91 98765 43210", own: 1 }, "http://localhost:3100");
    expect(await prisma.lead.count({ where: { isPartial: true } })).toBe(1);
    const res = await submit({ pageId: page.id, formId: "form", values: { name: "Ravi", phone: "9876543210", consent: true }, ts: await oldToken(page.id) });
    expect(res.status).toBe(201);
    expect(await prisma.lead.count({ where: { isPartial: true } })).toBe(0);
    expect(await prisma.lead.count({ where: { isPartial: false } })).toBe(1);
  });
});

describe("the tracker in a browser", () => {
  const FORM = `<form id="contact"><input name="full_name"><input type="email" name="email"><input type="tel" name="mobile"><input type="password" name="pw"><input name="cc-number" autocomplete="cc-number"><input name="aadhaar_no"><button>Send</button></form>
<form id="private" data-ashniva-ignore><input type="email" name="email2"></form>`;

  async function page(s: Setup, opts: { stored?: Record<string, string>; attrs?: string; pc?: string } = {}) {
    const script = await (await anon()).get(`/api/a.js?k=${s.site.publicKey}`);
    const html = `<!doctype html><html><head></head><body>${FORM}<script data-key="${s.site.publicKey}" data-api="http://localhost/api/collect" ${opts.attrs ?? ""}>${script.text}</script></body></html>`;
    return runPage(html, { url: "https://acme.com/contact", stored: opts.stored, config: () => ({ x: [], pc: opts.pc ?? "all", cm: "off" }) });
  }
  const typeInto = (r: Awaited<ReturnType<typeof page>>, sel: string, value: string) => {
    const el = r.doc.querySelector(sel) as HTMLInputElement;
    el.dispatchEvent(new r.w.FocusEvent("focusin", { bubbles: true }));
    el.value = value;
    el.dispatchEvent(new r.w.FocusEvent("focusout", { bubbles: true }));
  };
  const partials = (r: Awaited<ReturnType<typeof page>>) => r.sent.filter((x) => x.url.endsWith("/collect/partial")).map((x) => JSON.parse(x.body));

  it("sends the phone and email typed into an unsent form when the visitor leaves, and nothing sensitive", async () => {
    const s = await landingSetup();
    await setMode(s, "all");
    const r = await page(s);
    await wait(20);
    typeInto(r, "[name=full_name]", "Ravi Kumar");
    typeInto(r, "[name=email]", "ravi@example.com");
    typeInto(r, "[name=mobile]", "+91 98765 43210");
    typeInto(r, "[name=pw]", "hunter2-secret");
    typeInto(r, "[name=cc-number]", "4111111111111111");
    typeInto(r, "[name=aadhaar_no]", "123412341234");
    typeInto(r, "[name=email2]", "hidden@example.com");
    r.w.dispatchEvent(new r.w.Event("pagehide"));
    r.w.dispatchEvent(new r.w.Event("pagehide"));
    const out = partials(r);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ k: s.site.publicKey, p: "/contact", f: "contact", em: "ravi@example.com", ph: "+91 98765 43210", own: 0 });
    const all = r.sent.map((x) => x.body).join("\n");
    for (const secret of ["hunter2-secret", "4111111111111111", "123412341234", "hidden@example.com", "Ravi Kumar"]) expect(all).not.toContain(secret);
    expect(r.errors).toEqual([]);
  });

  it("sends nothing for a form that was sent, when the site has it off, or before consent", async () => {
    const s = await landingSetup();
    const sentForm = await page(s);
    await wait(20);
    typeInto(sentForm, "[name=email]", "ravi@example.com");
    sentForm.doc.querySelector("#contact")!.dispatchEvent(new sentForm.w.Event("submit", { bubbles: true, cancelable: true }));
    sentForm.w.dispatchEvent(new sentForm.w.Event("pagehide"));
    expect(partials(sentForm)).toHaveLength(0);

    const off = await page(s, { pc: "off" });
    await wait(20);
    typeInto(off, "[name=email]", "ravi@example.com");
    off.w.dispatchEvent(new off.w.Event("pagehide"));
    expect(partials(off)).toHaveLength(0);

    const ours = await page(s, { pc: "ours" });
    await wait(20);
    typeInto(ours, "[name=email]", "ravi@example.com");
    ours.w.dispatchEvent(new ours.w.Event("pagehide"));
    expect(partials(ours)).toHaveLength(0);

    const noConsent = await page(s, { attrs: "data-require-consent" });
    await wait(20);
    typeInto(noConsent, "[name=email]", "ravi@example.com");
    noConsent.w.dispatchEvent(new noConsent.w.Event("pagehide"));
    expect(partials(noConsent)).toHaveLength(0);

    const agreed = await page(s, { attrs: "data-require-consent", stored: { _ash_c: "1" } });
    await wait(20);
    typeInto(agreed, "[name=email]", "ravi@example.com");
    agreed.w.dispatchEvent(new agreed.w.Event("pagehide"));
    expect(partials(agreed)).toHaveLength(1);
  });

  it("works on a served landing page form ('ours')", async () => {
    const s = await landingSetup();
    await setMode(s, "ours");
    const lp = await publishedPage(s);
    const html = (await (await anon()).get(`/api/public/pages/render?site=${lp.siteSlug}&slug=${lp.slug}`)).text;
    const config = (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "http://localhost:3100")).body;
    expect(config.pc).toBe("ours");
    const r = await runPage(html, { url: `http://localhost:3100${lp.path}`, config: () => config });
    await wait(20);
    const el = r.doc.querySelector("[name=phone]") as HTMLInputElement;
    el.dispatchEvent(new r.w.FocusEvent("focusin", { bubbles: true }));
    el.value = "9876543210";
    el.dispatchEvent(new r.w.FocusEvent("focusout", { bubbles: true }));
    r.w.dispatchEvent(new r.w.Event("pagehide"));
    const sent = r.sent.filter((x) => x.url.endsWith("/collect/partial")).map((x) => JSON.parse(x.body));
    expect(sent).toEqual([expect.objectContaining({ ph: "9876543210", own: 1, f: expect.any(String) })]);
    // And the server takes it from our host.
    const res = await (await anon()).post("/api/collect/partial").set("Origin", "http://localhost:3100").set("User-Agent", AGENT).set("Content-Type", "text/plain").send(JSON.stringify(sent[0]));
    expect(res.status).toBe(204);
    expect(await prisma.lead.count({ where: { isPartial: true } })).toBe(1);
  });
});
