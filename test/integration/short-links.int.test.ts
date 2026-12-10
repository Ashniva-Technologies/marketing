/**
 * UTM link builder, short links and QR codes: links only to the workspace's own sites (no open redirect), the
 * naming rules applied, click counting without bots, archive, portal-domain scoping, bulk CSV, QR SVG / PNG, who may
 * change the redirect allowlist, and the check of live ads' final URLs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const BROWSER = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
// 1×1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.siteProperty.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Acme", domain: "acme.com", publicKey: `pk_${workspace.id}` } });
  const base = `/api/workspaces/${workspace.id}`;
  const client = await as(owner);
  return { owner, org, workspace, base, client };
}

const visit = async (code: string, opts: { host?: string; ua?: string } = {}) => {
  const req = (await anon()).get(`/api/public/l/${code}`).set("User-Agent", opts.ua ?? BROWSER).redirects(0);
  return opts.host ? req.set("X-Short-Host", opts.host) : req;
};

describe("short links", () => {
  it("makes a tagged short link to the workspace's site, cleaned to the naming rules", async () => {
    const s = await setup();
    const r = await s.client.post(`${s.base}/links`).send({ name: "Diwali", destination: "https://shop.acme.com/offer?ref=1", utm: { source: "Facebook", medium: "Paid Social", campaign: "Diwali Sale" }, kind: "LINK" });
    expect(r.status).toBe(201);
    expect(r.body.targetUrl).toBe("https://shop.acme.com/offer?ref=1&utm_source=facebook&utm_medium=paid_social&utm_campaign=diwali_sale");
    expect(r.body.shortUrl).toMatch(new RegExp(`/l/${r.body.code}$`));
    expect(await prisma.auditLog.count({ where: { action: "short_link.created" } })).toBe(1);
  });

  it("refuses destinations outside the workspace's sites and allowlist", async () => {
    const s = await setup();
    for (const destination of ["https://evil.com/", "https://acme.com.evil.com/", "https://user@acme.com/", "javascript:alert(1)"]) {
      const r = await s.client.post(`${s.base}/links`).send({ name: "Bad", destination, utm: { source: "x", medium: "y", campaign: "z" }, kind: "LINK" });
      expect(r.status, destination).toBe(400);
    }
    expect(await prisma.shortLink.count()).toBe(0);
    await s.client.put(`${s.base}/utm/settings`).send({ allowedDomains: ["https://partner.in/x"] }).expect(200);
    const ok = await s.client.post(`${s.base}/links`).send({ name: "Partner", destination: "https://book.partner.in/", utm: { source: "x", medium: "y", campaign: "z" }, kind: "LINK" });
    expect(ok.status).toBe(201);
  });

  it("redirects, counts people but not bots, and stops when archived or the site is removed", async () => {
    const s = await setup();
    const { body: link } = await s.client.post(`${s.base}/links`).send({ name: "L", destination: "https://acme.com/", utm: { source: "email", medium: "email", campaign: "news" }, kind: "LINK", code: "news-dec" });
    const r = await visit("news-dec");
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe(link.targetUrl);
    expect(r.headers["cache-control"]).toBe("no-store");
    await visit("news-dec", { ua: "WhatsApp/2.23 A" });
    await visit("news-dec", { ua: "facebookexternalhit/1.1" });
    const saved = await prisma.shortLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(saved.clicks).toBe(1);
    expect((await s.client.get(`${s.base}/links/${link.id}/stats`)).body.days).toEqual([{ date: new Date().toISOString().slice(0, 10), clicks: 1 }]);

    expect((await visit("nope-nope")).status).toBe(404);
    expect((await visit("../../etc")).status).toBe(404);

    await s.client.patch(`${s.base}/links/${link.id}`).send({ archived: true }).expect(200);
    expect((await visit("news-dec")).status).toBe(410);
    await s.client.patch(`${s.base}/links/${link.id}`).send({ archived: false }).expect(200);
    expect((await visit("news-dec")).status).toBe(302);
    // The site is no longer the workspace's: the stored address is refused at visit time.
    await prisma.siteProperty.deleteMany({ where: { workspaceId: s.workspace.id } });
    expect((await visit("news-dec")).status).toBe(410);
  });

  it("serves an agency's links on its verified portal domain only", async () => {
    const s = await setup();
    const host = `go-${s.org.id}.agency.test`;
    await prisma.portalDomain.create({ data: { orgId: s.org.id, hostname: host, verificationToken: "t", verifiedAt: new Date() } });
    const mine = await s.client.post(`${s.base}/links`).send({ name: "P", destination: "https://acme.com/", utm: { source: "a", medium: "b", campaign: "c" }, kind: "LINK", domain: host, code: "portal-1" });
    expect(mine.status).toBe(201);
    expect(mine.body.shortUrl).toBe(`https://${host}/l/portal-1`);
    expect((await s.client.post(`${s.base}/links`).send({ name: "P", destination: "https://acme.com/", utm: { source: "a", medium: "b", campaign: "c" }, kind: "LINK", domain: "not-mine.test" })).status).toBe(400);

    const other = await setup();
    await other.client.post(`${other.base}/links`).send({ name: "O", destination: "https://acme.com/", utm: { source: "a", medium: "b", campaign: "c" }, kind: "LINK", code: "other-1" }).expect(201);
    expect((await visit("portal-1", { host })).status).toBe(302);
    // Another org's code on this agency's domain does not resolve.
    expect((await visit("other-1", { host })).status).toBe(404);
  });

  it("creates many from CSV and reports bad rows", async () => {
    const s = await setup();
    const csv = "name,destination,source,medium,campaign,kind,location\nA,https://acme.com/a,google,cpc,brand,,\nPoster,https://acme.com/p,,,diwali,QR,Andheri station\nBad,https://evil.com,x,y,z,,\n";
    const r = await s.client.post(`${s.base}/links/bulk`).send({ csv });
    expect(r.body).toMatchObject({ created: 2, errors: [{ row: 4 }] });
    const qr = await prisma.shortLink.findFirstOrThrow({ where: { kind: "QR" } });
    expect(qr.location).toBe("Andheri station");
    expect(qr.targetUrl).toContain("utm_medium=qr");
    expect(qr.targetUrl).toContain("utm_source=offline");
    expect(qr.targetUrl).toContain("utm_content=andheri_station");
  });
});

describe("QR codes", () => {
  it("draws SVG and print-size PNGs, with a centre logo at high error correction", async () => {
    const s = await setup();
    const { body: qr } = await s.client.post(`${s.base}/links`).send({ name: "Standee", destination: "https://acme.com/", utm: { campaign: "store" }, kind: "QR", location: "Pune mall" });
    expect(qr.qrOptions).toMatchObject({ errorCorrection: "M", logo: false });
    const svg = await s.client.get(`${s.base}/links/${qr.id}/qr.svg`);
    expect(svg.status).toBe(200);
    expect(svg.headers["content-type"]).toContain("image/svg+xml");
    expect(String(svg.text ?? svg.body)).toContain("<svg");

    const png = await s.client.get(`${s.base}/links/${qr.id}/qr.png`).query({ size: "sticker", download: "1" }).buffer(true);
    expect(png.status).toBe(200);
    expect(png.headers["content-disposition"]).toContain("Standee-sticker.png");
    const bytes = png.body as Buffer;
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.readUInt32BE(16)).toBe(295);

    expect((await s.client.post(`${s.base}/links/${qr.id}/logo`).attach("file", Buffer.from("<svg/>"), "x.svg")).status).toBe(400);
    const logo = await s.client.post(`${s.base}/links/${qr.id}/logo`).attach("file", PNG, "logo.png");
    expect(logo.status).toBe(200);
    expect(logo.body).toMatchObject({ hasLogo: true, qrOptions: { logo: true } });
    const withLogo = await s.client.get(`${s.base}/links/${qr.id}/qr.svg`);
    expect(String(withLogo.text ?? withLogo.body)).toContain("data:image/png;base64,");
  });

  it("counts scans and shows them as the Offline channel", async () => {
    const s = await setup();
    const { body: qr } = await s.client.post(`${s.base}/links`).send({ name: "Flyer", destination: "https://acme.com/", utm: { campaign: "flyer" }, kind: "QR", location: "Bandra", code: "flyer-1" });
    const r = await visit("flyer-1");
    expect(r.status).toBe(302);
    const target = new URL(r.headers.location!);
    expect(target.searchParams.get("utm_medium")).toBe("qr");
    expect(target.searchParams.get("utm_content")).toBe("bandra");
    expect((await prisma.shortLink.findUniqueOrThrow({ where: { id: qr.id } })).clicks).toBe(1);
  });
});

describe("naming rules and the ads check", () => {
  it("only owners and admins change where links may go; managers edit the rules", async () => {
    const s = await setup();
    const manager = await createUser();
    await addMember(s.org.id, manager, "MANAGER", [s.workspace.id]);
    const m = await as(manager);
    expect((await m.put(`${s.base}/utm/settings`).send({ allowedDomains: ["evil.com"] })).status).toBe(403);
    const rules = await m.put(`${s.base}/utm/settings`).send({ convention: { allowedValues: { medium: ["cpc", "qr"] }, lowercase: true, separator: "-" } });
    expect(rules.status).toBe(200);
    expect(rules.body.convention).toMatchObject({ separator: "-", allowedValues: { medium: ["cpc", "qr"] } });
    expect(rules.body.autoDomains).toContain("acme.com");
    expect(await prisma.auditLog.count({ where: { action: "utm.settings_changed" } })).toBe(1);
    expect((await s.client.put(`${s.base}/utm/settings`).send({ allowedDomains: ["not a domain"] })).status).toBe(400);

    const link = await s.client.post(`${s.base}/links`).send({ name: "x", destination: "https://acme.com/", utm: { source: "Google", medium: "banner", campaign: "Big Sale" }, kind: "LINK" });
    expect(link.body.targetUrl).toContain("utm_campaign=big-sale");
    expect(link.body.issues.map((i: { code: string }) => i.code)).toEqual(["not_allowed"]);
  });

  it("flags live ads with missing, untagged or off-site final URLs", async () => {
    const s = await setup();
    const { adAccount } = await createConnection(s.org.id, { workspaceId: s.workspace.id, platform: "GOOGLE" });
    const campaign = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "GOOGLE", externalId: "c1", name: "Brand", status: "ACTIVE" } });
    const group = await prisma.adGroup.create({ data: { adAccountId: adAccount.id, campaignId: campaign.id, externalId: "g1", name: "G", status: "ACTIVE" } });
    const ad = (externalId: string, finalUrl: string | null) => prisma.ad.create({ data: { adAccountId: adAccount.id, campaignId: campaign.id, adGroupId: group.id, externalId, name: externalId, status: "ACTIVE", finalUrl } });
    await ad("good", "https://acme.com/?utm_source=google&utm_medium=cpc&utm_campaign=brand");
    await ad("none", null);
    await ad("offsite", "https://other.com/?utm_source=google&utm_medium=cpc&utm_campaign=brand");
    await ad("caps", "https://acme.com/?utm_source=Google&utm_medium=cpc&utm_campaign=brand");
    const r = await s.client.get(`${s.base}/utm/audit`);
    expect(r.status).toBe(200);
    expect(r.body.adsChecked).toBe(4);
    expect(r.body.rows.map((x: { adName: string }) => x.adName).sort()).toEqual(["caps", "none", "offsite"]);
  });
});
