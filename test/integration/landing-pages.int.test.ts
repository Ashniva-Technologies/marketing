/**
 * Landing pages and forms: editing and publishing, the served page (escaping, CSP, SEO, tracker), form submits
 * becoming leads (honeypot, time-to-submit, validation), custom domains, A/B tests through the site's experiments,
 * and a jsdom run of a served page with its tracker.
 */
import { LEAD_SOURCES_MAX } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";
import { AGENT, landingSetup, nextIp, oldToken, publishedPage, runPage, submit, wait } from "../helpers/landing";

beforeEach(async () => {
  await resetDb();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const EVIL = `<script>alert(1)</script><img src=x onerror=alert(2)>`;
const render = async (site: string, slug: string, host?: string) => {
  const r = (await anon()).get(`/api/public/pages/render?site=${encodeURIComponent(site)}&slug=${encodeURIComponent(slug)}`);
  return host ? r.set("X-Landing-Host", host) : r;
};

describe("building pages", () => {
  it("lets managers build and publish, and everyone with data access read", async () => {
    const s = await landingSetup();
    const manager = await createUser();
    const analyst = await createUser();
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const m = await as(manager);
    const an = await as(analyst);

    expect((await an.post(`${s.base}/landing/pages`).send({ title: "Offer", slug: "offer" })).status).toBe(403);
    const made = await m.post(`${s.base}/landing/pages`).send({ title: "Offer", slug: "Offer", propertyId: s.site.id });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ slug: "offer", status: "draft", propertyId: s.site.id, submissions: 0 });
    expect(made.body.content.blocks.map((b: { type: string }) => b.type)).toEqual(["hero", "features", "form", "faq"]);
    expect((await m.post(`${s.base}/landing/pages`).send({ title: "Again", slug: "offer" })).status).toBe(409);
    expect((await m.post(`${s.base}/landing/pages`).send({ title: "Bad", slug: "bad slug!" })).status).toBe(422);

    const list = await an.get(`${s.base}/landing`);
    expect(list.status).toBe(200);
    expect(list.body.pages).toHaveLength(1);
    expect(list.body.siteSlug).toBe(s.workspace.slug);
    expect(list.body.pages[0].path).toBe(`/p/${s.workspace.slug}/offer`);

    // Unsafe links and images never get in.
    const c = made.body.content;
    const bad = (mut: (x: any) => void) => {
      const copy = structuredClone(c);
      mut(copy);
      return m.patch(`${s.base}/landing/pages/${made.body.id}`).send({ content: copy });
    };
    expect((await bad((x) => (x.blocks[0].data.ctaHref = "javascript:alert(1)"))).status).toBe(422);
    expect((await bad((x) => (x.blocks[0].data.image = "http://insecure.example/a.png"))).status).toBe(422);
    expect((await bad((x) => (x.blocks[0].data.image = "data:image/png;base64,AAAA"))).status).toBe(422);
    expect((await bad((x) => x.blocks.push({ id: "html01", type: "html", data: { html: "<b>x</b>" } }))).status).toBe(422);
    // Text that looks like HTML is fine: it is shown as text.
    const ok = await bad((x) => (x.blocks[0].data.heading = EVIL));
    expect(ok.status).toBe(200);
    expect(ok.body.content.blocks[0].data.heading).toBe(EVIL);

    // Reorder: move the form to the top.
    const reordered = structuredClone(ok.body.content);
    reordered.blocks.unshift(reordered.blocks.splice(2, 1)[0]);
    expect((await m.patch(`${s.base}/landing/pages/${made.body.id}`).send({ content: reordered })).body.content.blocks[0].type).toBe("form");

    const preview = await an.post(`${s.base}/landing/pages/${made.body.id}/preview`).send({});
    expect(preview.status).toBe(200);
    expect(preview.body.html).not.toContain("<script");

    expect((await an.post(`${s.base}/landing/pages/${made.body.id}/publish`)).status).toBe(403);
    const pub = await m.post(`${s.base}/landing/pages/${made.body.id}/publish`);
    expect(pub.body).toMatchObject({ status: "published", hasUnpublishedChanges: false });
    await m.patch(`${s.base}/landing/pages/${made.body.id}`).send({ title: "Offer 2" });
    const edited = structuredClone(pub.body.content);
    edited.blocks[1].data.heading = "Draft only";
    expect((await m.patch(`${s.base}/landing/pages/${made.body.id}`).send({ content: edited })).body.hasUnpublishedChanges).toBe(true);
    // Visitors still see the published version.
    expect((await render(s.workspace.slug, "offer")).text).not.toContain("Draft only");

    expect(await prisma.auditLog.count({ where: { action: { startsWith: "landing." } } })).toBeGreaterThanOrEqual(2);
    // Another organization cannot see the pages.
    const other = await createOrg(await createUser());
    const stranger = await prisma.membership.findFirstOrThrow({ where: { orgId: other.org.id } });
    expect((await (await as({ id: stranger.userId })).get(`/api/workspaces/${s.workspace.id}/landing/pages/${made.body.id}`)).status).toBe(404);
    // Pages can only be linked to the workspace's own sites.
    const theirSite = await (await as({ id: stranger.userId })).post(`/api/workspaces/${other.workspace.id}/site/properties`).send({ name: "Theirs", domain: "t.com" });
    expect(theirSite.status).toBe(201);
    expect((await m.patch(`${s.base}/landing/pages/${made.body.id}`).send({ propertyId: theirSite.body.id })).status).toBe(400);
  });

  it("uploads images by their bytes, not their name", async () => {
    const s = await landingSetup();
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082", "hex");
    const up = await s.a.post(`${s.base}/landing/uploads`).attach("file", png, { filename: "x.svg", contentType: "image/svg+xml" });
    expect(up.status).toBe(201);
    expect(up.body.url).toMatch(/^\/api\/files\/landing\/[^/]+\/[A-Za-z0-9_-]+\.png$/);
    const svg = await s.a.post(`${s.base}/landing/uploads`).attach("file", Buffer.from('<svg onload="alert(1)"/>'), { filename: "x.png", contentType: "image/png" });
    expect(svg.status).toBe(400);
  });
});

describe("the served page", () => {
  it("is fast plain HTML with everything escaped, a strict CSP, SEO tags and the tracker", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s, {
      content: (c) => {
        c.blocks[0].data.heading = EVIL;
        c.seo = { title: "Diwali <offer>", description: 'Best "deals"', ogImage: "https://cdn.example.com/og.png", noindex: false };
        return c;
      },
    });
    const res = await render(page.siteSlug, page.slug);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    const nonce = /'nonce-([^']+)'/.exec(res.headers["content-security-policy"])![1]!;
    expect(res.headers["content-security-policy"]).toContain("object-src 'none'");
    expect(res.headers["x-robots-tag"]).toBeUndefined();
    const html = res.text;
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    for (const tag of html.match(/<script[^>]*>/g)!) expect(tag).toContain(`nonce="${nonce}"`);
    expect(html).toContain("<title>Diwali &lt;offer&gt;</title>");
    expect(html).toContain('<meta name="description" content="Best &quot;deals&quot;">');
    expect(html).toContain('<meta property="og:image" content="https://cdn.example.com/og.png">');
    expect(html).toContain(`<link rel="canonical" href="http://localhost:3100/p/${page.siteSlug}/diwali">`);
    expect(html).toContain(`src="/api/a.js?k=${s.site.publicKey}" data-key="${s.site.publicKey}"`);
    expect(html).not.toContain("noindex");

    // noindex, unpublish, unknown pages
    const c = structuredClone(page.content);
    c.seo.noindex = true;
    await s.a.patch(`${s.base}/landing/pages/${page.id}`).send({ content: c });
    await s.a.post(`${s.base}/landing/pages/${page.id}/publish`);
    const hidden = await render(page.siteSlug, page.slug);
    expect(hidden.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(hidden.text).toContain('<meta name="robots" content="noindex,nofollow">');
    await s.a.post(`${s.base}/landing/pages/${page.id}/unpublish`);
    expect((await render(page.siteSlug, page.slug)).status).toBe(404);
    expect((await render("nope", "diwali")).status).toBe(404);
  });

  it("has no tracker when the page is not linked to a site", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s, { link: false });
    const html = (await render(page.siteSlug, page.slug)).text;
    expect(html).not.toContain("/api/a.js");
  });
});

describe("form submits", () => {
  it("turns a submit into a 'Landing page' lead with UTM and click ids", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    // An abandoned-form lead of the same person is replaced by the real one.
    await prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, externalId: "partial:x", source: "abandoned form", formName: "Abandoned form", phone: "+919876543210", fields: {}, createdTime: new Date(), isPartial: true } });
    const res = await submit({
      pageId: page.id,
      formId: "form",
      values: { name: "Asha <b>K</b>", phone: "98765 43210", email: "Asha@Example.com", consent: true },
      tracking: { utm_source: "facebook", utm_medium: "paid", utm_campaign: "Diwali-2026", gclid: "Cj0KCQ-test", fbclid: "fb.1", evil: "x" },
      website: "",
      ts: await oldToken(page.id),
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ok: true, message: "Thank you! We will be in touch soon." });
    const leads = await prisma.lead.findMany({ where: { workspaceId: s.workspace.id } });
    expect(leads).toHaveLength(1);
    const lead = leads[0]!;
    expect(lead).toMatchObject({ name: "Asha <b>K</b>", email: "asha@example.com", phone: "+919876543210", source: "landing page", formName: "Diwali offer", formId: page.id, campaignName: "Diwali-2026", gclid: "Cj0KCQ-test", isPartial: false, verifiedPhoneAt: null });
    expect(lead.fields).toMatchObject({ consent: ["yes"], utm_source: ["facebook"], utm_medium: ["paid"], fbclid: ["fb.1"], landing_page: ["Diwali offer"] });
    expect(lead.fields).not.toHaveProperty("evil");
    const source = await prisma.leadSource.findFirstOrThrow({ where: { id: lead.leadSourceId! } });
    expect(source).toMatchObject({ name: "Landing page", kind: "LANDING" });
    expect((await prisma.landingPage.findUniqueOrThrow({ where: { id: page.id } })).submissions).toBe(1);

    // The same person again updates the lead instead of adding a copy.
    await submit({ pageId: page.id, formId: "form", values: { name: "Asha", phone: "+91 98765 43210", consent: true }, ts: await oldToken(page.id) });
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(1);
  });

  it("keeps the internal 'Landing page' source out of the lead sources people manage and their limit", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const send = async (phone: string) => submit({ pageId: page.id, formId: "form", values: { name: "Asha", phone, consent: true }, ts: await oldToken(page.id) });
    expect((await send("+91 98765 43210")).status).toBe(201);
    const internal = await prisma.leadSource.findFirstOrThrow({ where: { workspaceId: s.workspace.id, kind: "LANDING" } });

    // Not listed, and it can't be rotated, removed or inspected from Integrations.
    expect((await s.a.get(`${s.base}/lead-sources`)).body).toEqual([]);
    expect((await s.a.delete(`${s.base}/lead-sources/${internal.id}`)).status).toBe(404);
    expect((await s.a.post(`${s.base}/lead-sources/${internal.id}/rotate`)).status).toBe(404);
    expect((await s.a.get(`${s.base}/lead-sources/${internal.id}/requests`)).status).toBe(404);

    // All 20 slots stay free for the workspace's own sources.
    for (let i = 0; i < LEAD_SOURCES_MAX; i++) expect((await s.a.post(`${s.base}/lead-sources`).send({ name: `CRM ${i}` })).status).toBe(201);
    expect((await s.a.post(`${s.base}/lead-sources`).send({ name: "One more" })).status).toBe(400);
    expect((await s.a.post(`${s.base}/lead-sources/google`).send({ name: "Google one more" })).status).toBe(400);
    expect((await s.a.get(`${s.base}/lead-sources`)).body).toHaveLength(LEAD_SOURCES_MAX);

    // Lead intake through the page still works with the workspace full.
    expect((await send("+91 91234 56789")).status).toBe(201);
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id, leadSourceId: internal.id } })).toBe(2);
    expect(await prisma.leadSource.count({ where: { workspaceId: s.workspace.id, kind: "LANDING" } })).toBe(1);
  });

  it("stops bots: honeypot, too fast, forged or old tokens, and checks every answer", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const good = { pageId: page.id, formId: "form", values: { name: "A", phone: "9876543210", consent: true } };
    const ip = nextIp();

    const honey = await submit({ ...good, website: "http://spam.example", ts: await oldToken(page.id) }, ip);
    expect(honey.status).toBe(200);
    expect(await prisma.lead.count()).toBe(0);

    expect((await submit({ ...good, ts: await oldToken(page.id, 500) }, ip)).status).toBe(429);
    expect((await submit({ ...good, ts: await oldToken(page.id, 2 * 86_400_000) }, ip)).status).toBe(400);
    expect((await submit({ ...good, ts: `${Date.now() - 10_000}.AAAAAAAAAAAAAAAAAAAAAA` }, ip)).status).toBe(400);
    expect((await submit({ ...good, ts: await oldToken("another-page") }, ip)).status).toBe(400);

    const missing = await submit({ ...good, values: { name: "A", phone: "123", consent: false }, ts: await oldToken(page.id) }, ip);
    expect(missing.status).toBe(422);
    expect(Object.keys(missing.body.error.details).sort()).toEqual(["consent", "phone"]);
    expect((await submit({ ...good, values: { ...good.values, email: "not-an-email" }, ts: await oldToken(page.id) }, ip)).status).toBe(422);
    expect((await submit({ ...good, formId: "nope", ts: await oldToken(page.id) }, ip)).status).toBe(404);
    expect(await prisma.lead.count()).toBe(0);

    // The rate limit: ten tries a minute from one address.
    for (let i = 0; i < 3; i++) await submit({ ...good, ts: await oldToken(page.id) }, ip);
    expect((await submit({ ...good, ts: await oldToken(page.id) }, ip)).status).toBe(429);
  });

  it("refuses submits to draft pages and locked organizations", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    await prisma.organization.update({ where: { id: s.org.id }, data: { subscriptionStatus: "EXPIRED", plan: "TRIAL", trialEndsAt: new Date(Date.now() - 86_400_000) } });
    expect((await submit({ pageId: page.id, formId: "form", values: { phone: "9876543210", consent: true }, ts: await oldToken(page.id) })).status).toBe(503);
    await prisma.organization.update({ where: { id: s.org.id }, data: { subscriptionStatus: "ACTIVE", plan: "AGENCY" } });
    await prisma.landingPage.update({ where: { id: page.id }, data: { status: "draft" } });
    expect((await submit({ pageId: page.id, formId: "form", values: { phone: "9876543210", consent: true }, ts: await oldToken(page.id) })).status).toBe(404);
  });
});

describe("custom domains", () => {
  it("serves pages on a domain proven by TXT record, and takes its events", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const added = await s.a.post(`${s.base}/landing/domains`).send({ host: "https://Offers.Example.org/", homePageId: page.id });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ host: "offers.example.org", verifiedAt: null, txtName: "_ashniva.offers.example.org", cnameTarget: "localhost" });
    expect((await s.a.post(`${s.base}/landing/domains`).send({ host: "offers.example.org" })).status).toBe(409);
    expect((await s.a.post(`${s.base}/landing/domains`).send({ host: "localhost" })).status).toBe(422);

    // Not verified yet: not served, not accepted as the site.
    expect((await render("~", "~", "offers.example.org")).status).toBe(404);
    expect((await (await anon()).get("/api/public/pages/host?h=offers.example.org")).body).toEqual({ landing: false });

    const { domainChecks } = await import("../../apps/api/src/modules/landing-pages.routes");
    const txt = vi.spyOn(domainChecks, "txt").mockResolvedValue(["something-else"]);
    const fail = await s.a.post(`${s.base}/landing/domains/${added.body.id}/verify`).send({ method: "txt" });
    expect(fail.status).toBe(200);
    expect(fail.body.verifiedAt).toBeNull();
    expect(fail.body.lastError).toContain("_ashniva.offers.example.org");
    txt.mockResolvedValue([added.body.txtValue]);
    const ok = await s.a.post(`${s.base}/landing/domains/${added.body.id}/verify`).send({ method: "txt" });
    expect(ok.status).toBe(200);
    expect(ok.body.verifiedAt).toBeTruthy();
    expect(txt).toHaveBeenCalledWith("_ashniva.offers.example.org");

    // HTTP method: the file on the domain's current server.
    const second = await s.a.post(`${s.base}/landing/domains`).send({ host: "go.example.net" });
    vi.spyOn(domainChecks, "http").mockResolvedValue(`${second.body.txtValue}\n`);
    expect((await s.a.post(`${s.base}/landing/domains/${second.body.id}/verify`).send({ method: "http" })).status).toBe(200);

    expect((await (await anon()).get("/api/public/pages/host?h=offers.example.org")).body).toEqual({ landing: true });
    // Caddy's on-demand TLS check: only verified domains get a certificate.
    expect((await (await anon()).get("/api/portal/tls-ask?domain=offers.example.org")).status).toBe(200);
    expect((await (await anon()).get("/api/portal/tls-ask?domain=random.example.org")).status).toBe(404);
    const home = await render("~", "~", "offers.example.org");
    expect(home.status).toBe(200);
    expect(home.text).toContain('<link rel="canonical" href="https://offers.example.org/">');
    const bySlug = await render("~", "diwali", "offers.example.org:443");
    expect(bySlug.status).toBe(200);
    expect(bySlug.text).toContain('href="https://offers.example.org/diwali"');
    expect((await render("~", "diwali", "unknown.example.org")).status).toBe(404);

    // Events from the custom domain are the site's.
    const send = (origin: string) =>
      anon().then((r) =>
        r.post("/api/collect").set("User-Agent", AGENT).set("Origin", origin).set("Content-Type", "text/plain").send(JSON.stringify({ k: s.site.publicKey, e: [{ t: "pageview", v: "visitor0001", s: "session0001", p: "/diwali" }] })),
      );
    await send("https://offers.example.org");
    await send("https://not-ours.example.org");
    expect(await prisma.siteEvent.count({ where: { propertyId: s.site.id } })).toBe(1);

    // Another workspace's site does not take events from this domain.
    const other = await landingSetup({ domain: "other.com" });
    await (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", "https://offers.example.org").set("Content-Type", "text/plain").send(JSON.stringify({ k: other.site.publicKey, e: [{ t: "pageview", v: "visitor0002", s: "session0002", p: "/" }] }));
    expect(await prisma.siteEvent.count({ where: { propertyId: other.site.id } })).toBe(0);

    expect((await s.a.delete(`${s.base}/landing/domains/${added.body.id}`)).status).toBe(204);
    expect((await render("~", "~", "offers.example.org")).status).toBe(404);
  });

  it("verifies *.localhost names without DNS outside production, for local testing", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const d = await s.a.post(`${s.base}/landing/domains`).send({ host: "offers.localhost", homePageId: page.id });
    expect((await s.a.post(`${s.base}/landing/domains/${d.body.id}/verify`).send({ method: "txt" })).body.verifiedAt).toBeTruthy();
    expect((await render("~", "~", "offers.localhost:3100")).status).toBe(200);
  });

  it("never lets one host be both a client portal and a landing pages domain", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    // Already a verified client portal of some agency: landing pages can't take it.
    const owner = await createUser();
    const { org: agency } = await createOrg(owner);
    await prisma.portalDomain.create({ data: { orgId: agency.id, hostname: "reports.agency.localhost", verificationToken: "t", verifiedAt: new Date() } });
    expect((await s.a.post(`${s.base}/landing/domains`).send({ host: "reports.agency.localhost", homePageId: page.id })).status).toBe(409);
    // Added here first, then verified as a portal elsewhere: verifying here is refused.
    const d = await s.a.post(`${s.base}/landing/domains`).send({ host: "late.agency.localhost", homePageId: page.id });
    await prisma.portalDomain.create({ data: { orgId: agency.id, hostname: "late.agency.localhost", verificationToken: "t", verifiedAt: new Date() } });
    const v = await s.a.post(`${s.base}/landing/domains/${d.body.id}/verify`).send({ method: "txt" });
    expect(v.body.verifiedAt).toBeNull();
    expect(v.body.lastError).toMatch(/client portal/);
    // And the other way round: a verified landing domain can't become a portal domain.
    const mine = await s.a.post(`${s.base}/landing/domains`).send({ host: "offers.brand.localhost", homePageId: page.id });
    await s.a.post(`${s.base}/landing/domains/${mine.body.id}/verify`).send({ method: "txt" });
    const portal = await (await as({ id: owner.id })).post(`/api/orgs/${agency.id}/portal/domains`).send({ hostname: "offers.brand.localhost" });
    expect(portal.status).toBe(409);
  });

  it("refuses to fetch private addresses when checking a domain over HTTP", async () => {
    const { domainChecks } = await import("../../apps/api/src/modules/landing-pages.routes");
    await expect(domainChecks.http("localhost", "/.well-known/ashniva-verify.txt")).rejects.toThrow(/private/);
  });
});

describe("A/B tests on a landing page", () => {
  it("creates a test through the site's experiments and the served page applies the variant", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const heroId = page.content.blocks[0].id as string;
    const variantPage = await publishedPage(s, { slug: "diwali-b" });

    expect((await s.a.post(`${s.base}/landing/pages/${page.id}/experiment`).send({ name: "Hero copy", changes: [{ blockId: "zzzz", part: "heading", value: "x" }] })).status).toBe(400);
    const split = await s.a.post(`${s.base}/landing/pages/${page.id}/experiment`).send({ name: "Split", variantPageId: variantPage.id, weight: 50 });
    expect(split.status).toBe(201);
    const x = await s.a.post(`${s.base}/landing/pages/${page.id}/experiment`).send({ name: "Hero copy", weight: 99, changes: [{ blockId: heroId, part: "heading", value: "Only today: 20% off <b>" }] });
    expect(x.status).toBe(201);
    expect(x.body).toMatchObject({ propertyId: s.site.id, path: page.path, status: "draft" });
    const tests = `${s.base}/site/properties/${s.site.id}/experiments`;
    const listed = (await s.a.get(tests)).body as { id: string; variants: { redirect: string | null }[] }[];
    expect(listed.find((t) => t.id === split.body.id)!.variants[1]!.redirect).toBe(variantPage.path);
    expect((await s.a.post(`${tests}/${x.body.id}/start`)).body.status).toBe("running");

    const html = (await render(page.siteSlug, page.slug)).text;
    const config = (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", "http://localhost:3100")).body;
    expect(config.x.map((t: { id: string }) => t.id)).toEqual([x.body.id]);
    // Variant b for nearly every visitor (99%); try ids until one lands in b.
    let run = null;
    for (let i = 0; i < 5; i++) {
      run = await runPage(html, { url: `http://localhost:3100${page.path}?utm_source=google&gclid=abc123`, stored: { _ash_v: `visitor${i}abcdefgh` }, config: () => config });
      await wait(400);
      if (run.doc.querySelector(`[data-block="${heroId}"] [data-part="heading"]`)!.textContent!.startsWith("Only today")) break;
    }
    const heading = run!.doc.querySelector(`[data-block="${heroId}"] [data-part="heading"]`)!;
    expect(heading.textContent).toBe("Only today: 20% off <b>");
    expect(heading.querySelector("b")).toBeNull();
    expect(run!.errors).toEqual([]);
  });
});

describe("A/B tests on a custom domain", () => {
  const HOST = "offers.example.org";
  async function withDomain() {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const variantPage = await publishedPage(s, { slug: "diwali-b" });
    const { domainChecks } = await import("../../apps/api/src/modules/landing-pages.routes");
    const d = await s.a.post(`${s.base}/landing/domains`).send({ host: HOST, homePageId: page.id });
    vi.spyOn(domainChecks, "txt").mockResolvedValue([d.body.txtValue]);
    expect((await s.a.post(`${s.base}/landing/domains/${d.body.id}/verify`).send({ method: "txt" })).body.verifiedAt).toBeTruthy();
    const tests = `${s.base}/site/properties/${s.site.id}/experiments`;
    const config = async () => (await (await anon()).get(`/api/collect/config?k=${s.site.publicKey}`).set("Origin", `https://${HOST}`)).body;
    return { s, page, variantPage, tests, config };
  }

  it("assigns variants, tags views and counts results on the domain's paths like on /p/…", async () => {
    const { s, page, tests, config } = await withDomain();
    const heroId = page.content.blocks[0].id as string;
    const x = await s.a.post(`${s.base}/landing/pages/${page.id}/experiment`).send({ name: "Hero copy", weight: 99, changes: [{ blockId: heroId, part: "heading", value: "Only today" }] });
    expect((await s.a.post(`${tests}/${x.body.id}/start`)).body.status).toBe("running");

    // The script learns the page's addresses on the domain: /diwali, and / since it is the domain's home page.
    const cfg = await config();
    expect(cfg.x).toEqual([expect.objectContaining({ id: x.body.id, p: page.path, a: [`${HOST}/diwali`, `${HOST}/`] })]);

    for (const path of ["/diwali", "/"]) {
      const html = (await render("~", path === "/" ? "~" : "diwali", HOST)).text;
      let run = null;
      for (let i = 0; i < 6; i++) {
        run = await runPage(html, { url: `https://${HOST}${path}?utm_source=google&gclid=g${i}`, stored: { _ash_v: `visitor${i}${path === "/" ? "home" : "slug"}abcd` }, config: () => cfg });
        await wait(400);
        if (run.doc.querySelector(`[data-block="${heroId}"] [data-part="heading"]`)!.textContent === "Only today") break;
      }
      expect(run!.doc.querySelector(`[data-block="${heroId}"] [data-part="heading"]`)!.textContent).toBe("Only today");
      expect(run!.errors).toEqual([]);
      run!.w.dispatchEvent(new run!.w.Event("pagehide"));
      // What the page sent goes to the collector from the custom domain, as the browser would.
      const bodies = run!.sent.filter((r) => r.url.endsWith("/api/collect")).map((r) => r.body);
      const events = bodies.flatMap((b) => JSON.parse(b).e as { t: string; p: string; pr?: { exp?: string } }[]);
      expect(events.find((e) => e.t === "pageview")).toMatchObject({ p: path, pr: { exp: `${x.body.id}:b` } });
      for (const b of bodies) {
        const r = await (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Origin", `https://${HOST}`).set("Content-Type", "text/plain").send(b);
        expect(r.status).toBeLessThan(300);
      }
    }
    // One of those visitors sends the form.
    const one = await prisma.siteEvent.findFirstOrThrow({ where: { propertyId: s.site.id, type: "pageview", path: "/diwali" } });
    await (await anon())
      .post("/api/collect")
      .set("User-Agent", AGENT)
      .set("Origin", `https://${HOST}`)
      .set("Content-Type", "text/plain")
      .send(JSON.stringify({ k: s.site.publicKey, e: [{ t: "event", n: "form_submit", v: one.visitorId, s: one.sessionId, p: "/diwali", pr: { form: "form", exp: `${x.body.id}:b` } }] }));
    const got = (await s.a.get(`${tests}/${x.body.id}`)).body as { results: { key: string; visitors: number; conversions: number }[] };
    expect(got.results.find((r) => r.key === "b")).toMatchObject({ visitors: 2, conversions: 1 });
  });

  it("keeps split-URL visitors on the custom domain", async () => {
    const { s, page, variantPage, tests, config } = await withDomain();
    const split = await s.a.post(`${s.base}/landing/pages/${page.id}/experiment`).send({ name: "Split", variantPageId: variantPage.id, weight: 99 });
    await s.a.post(`${tests}/${split.body.id}/start`);
    const cfg = await config();
    expect(cfg.x[0].v[1]).toMatchObject({ k: "b", r: variantPage.path, ra: "/diwali-b" });

    // jsdom cannot navigate, so the address the script builds for location.replace is read from URL.
    const visit = async (html: string, url: string, vid: string) => {
      const made: URL[] = [];
      const run = await runPage(html, {
        url,
        stored: { _ash_v: vid },
        config: () => cfg,
        beforeRun: (w) => {
          const Real = w.URL;
          w.URL = class extends Real {
            constructor(u: string, b?: string) {
              super(u, b);
              made.push(this as unknown as URL);
            }
          };
        },
      });
      await wait(300);
      return run.errors.some((m) => /navigation/i.test(m)) ? made.map((u) => u.href).find((h) => h.includes("diwali-b")) : undefined;
    };
    const home = (await render("~", "~", HOST)).text;
    let gone: string | undefined;
    let vid = "";
    for (let i = 0; i < 6 && !gone; i++) {
      vid = `visitor${i}splitabcd`;
      gone = await visit(home, `https://${HOST}/?utm_campaign=winter`, vid);
    }
    expect(gone).toBe(`https://${HOST}/diwali-b?utm_campaign=winter`);
    // The same visitor on the domain's /diwali, and on our own /p/… address (which keeps the /p/… variant page).
    expect(await visit((await render("~", "diwali", HOST)).text, `https://${HOST}/diwali`, vid)).toBe(`https://${HOST}/diwali-b`);
    expect(await visit((await render(page.siteSlug, page.slug)).text, `http://localhost:3100${page.path}`, vid)).toBe(`http://localhost:3100${variantPage.path}`);
  });
});

describe("the served page in a browser", () => {
  it("fills tracking fields, sends the form and shows the thank-you message", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s, {
      content: (c) => {
        c.blocks[2].data.fields.push({ name: "ref", type: "hidden", label: "", param: "ref", required: false, options: [], placeholder: "" });
        return c;
      },
    });
    const html = (await render(page.siteSlug, page.slug)).text;
    const submits: { url: string; body: any }[] = [];
    const { w, doc, sent, errors } = await runPage(html, {
      url: `http://localhost:3100${page.path}?utm_source=facebook&utm_campaign=diwali&fbclid=fb123&ref=partner7`,
      answer: (url, body) => {
        if (url.includes("/api/public/pages/submit")) {
          submits.push({ url, body: JSON.parse(body) });
          return { status: 201, body: { ok: true, message: "Thanks" } };
        }
        return { status: 204, body: {} };
      },
    });
    await wait(50);
    const form = doc.querySelector("form[data-lp-form]") as HTMLFormElement;
    expect(form.getAttribute("data-ashniva-partial")).toBe("");
    (form.querySelector("[name=name]") as HTMLInputElement).value = "Ravi";
    (form.querySelector("[name=phone]") as HTMLInputElement).value = "+91 98765 43210";
    (form.querySelector("[name=consent]") as HTMLInputElement).checked = true;
    form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(50);
    expect(submits).toHaveLength(1);
    expect(submits[0]!.body).toMatchObject({
      pageId: page.id,
      formId: "form",
      values: { name: "Ravi", phone: "+91 98765 43210", email: "", consent: true, ref: "partner7" },
      tracking: { utm_source: "facebook", utm_campaign: "diwali", fbclid: "fb123" },
      website: "",
    });
    expect(submits[0]!.body.values).not.toHaveProperty("website");
    expect(submits[0]!.body.ts).toMatch(/^\d{13}\./);
    expect((doc.querySelector("[data-lp-success]") as HTMLElement).hidden).toBe(false);
    expect(doc.querySelector("[data-lp-success]")!.textContent).toBe("Thank you! We will be in touch soon.");
    // The tracker saw the submit too (a form_submit event and who it was).
    w.dispatchEvent(new w.Event("pagehide"));
    const events = sent.filter((x) => x.url.endsWith("/api/collect")).flatMap((x) => JSON.parse(x.body).e as { t: string; n?: string }[]);
    expect(events.some((e) => e.t === "event" && e.n === "form_submit")).toBe(true);
    expect(events.some((e) => e.t === "identify")).toBe(true);
    expect(errors).toEqual([]);
  });

  it("shows the server's message when an answer is wrong", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const html = (await render(page.siteSlug, page.slug)).text;
    const { w, doc } = await runPage(html, {
      url: `http://localhost:3100${page.path}`,
      answer: () => ({ status: 422, body: { error: { code: "VALIDATION_ERROR", message: "x", details: { phone: ["Please enter a valid phone number with country code."] } } } }),
    });
    const form = doc.querySelector("form[data-lp-form]") as HTMLFormElement;
    form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(50);
    expect(doc.querySelector("[data-lp-error]")!.textContent).toBe("Please enter a valid phone number with country code.");
    expect(form.hidden).toBe(false);
  });
});

describe("Lead ROI", () => {
  it("counts landing page leads like any other lead", async () => {
    const s = await landingSetup();
    const page = await publishedPage(s);
    const sent = await submit({ pageId: page.id, formId: "form", values: { name: "Ravi", phone: "9876543210", consent: true }, tracking: { utm_campaign: "Diwali-2026" }, ts: await oldToken(page.id) }, nextIp());
    expect(sent.status).toBe(201);
    const today = new Date().toISOString().slice(0, 10);
    const roi = await s.a.get(`${s.base}/lead-roi?from=${today}&to=${today}`);
    expect(roi.status).toBe(200);
    expect(JSON.stringify(roi.body)).toContain("Diwali-2026");
  });
});
