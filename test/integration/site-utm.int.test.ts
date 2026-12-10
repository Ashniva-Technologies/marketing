/** Campaign-tag health: paid visits without a campaign tag, inconsistent naming, and live ads with untagged addresses. */
import { beforeEach, describe, expect, it } from "vitest";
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
  const res = await (await as(owner)).post(`${base}/site/properties`).send({ name: "Acme", domain: "acme.com" });
  expect(res.status).toBe(201);
  return { owner, ...made, base, site: res.body as { id: string; publicKey: string } };
}

const today = () => new Date().toISOString().slice(0, 10);
const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36";
async function send(key: string, events: object[]) {
  return (await anon()).post("/api/collect").set("User-Agent", AGENT).set("Content-Type", "text/plain").set("Origin", "https://acme.com").send(JSON.stringify({ k: key, e: events }));
}
let i = 0;
const visit = (p: string, extra: object = {}) => {
  i += 1;
  return { t: "pageview", v: `visitor${i}0000`, s: `session${i}0000`, p, ti: p, r: "", w: 1280, ...extra };
};

async function addAd(s: Awaited<ReturnType<typeof setup>>, finalUrl: string, platform: "META" | "GOOGLE" = "META", status: "ACTIVE" | "PAUSED" = "ACTIVE") {
  const conn = await prisma.platformConnection.create({ data: { orgId: s.org.id, platform, mode: "DEMO", externalUserId: `sample-${platform}-${i++}`, accessTokenEnc: "x" } });
  const account = await prisma.adAccount.create({ data: { orgId: s.org.id, connectionId: conn.id, platform, externalId: `acc-${i}`, name: "Acc", currency: s.workspace.currency, status: "ACTIVE", workspaceId: s.workspace.id } });
  const campaign = await prisma.campaign.create({ data: { adAccountId: account.id, platform, externalId: `c${i}`, name: `Camp ${i}`, status: "ACTIVE" } });
  const group = await prisma.adGroup.create({ data: { adAccountId: account.id, campaignId: campaign.id, externalId: `g${i}`, name: `Group ${i}`, status: "ACTIVE" } });
  return prisma.ad.create({ data: { adAccountId: account.id, campaignId: campaign.id, adGroupId: group.id, externalId: `a${i}`, name: `Ad ${i}`, status, finalUrl } });
}

const untagged = async (s: Awaited<ReturnType<typeof setup>>, user = s.owner) => (await as(user)).get(`${s.base}/site/properties/${s.site.id}/untagged?from=${today()}&to=${today()}`);

describe("untagged paid visits", () => {
  it("counts click-id visits with no campaign tag, grouped by page and click id type", async () => {
    const s = await setup();
    await send(s.site.publicKey, [
      visit("/pricing", { ci: "gclid", cv: "a" }),
      visit("/pricing", { ci: "gclid", cv: "b" }),
      visit("/pricing", { ci: "fbclid", cv: "c" }),
      visit("/landing", { ci: "gclid", cv: "d", us: "google", um: "cpc", uc: "winter" }),
      visit("/", { r: "https://www.googleadservices.com/pagead/aclk" }),
      visit("/", {}), // plain direct visit is not paid
      visit("/blog", { us: "newsletter", um: "email" }),
    ]);
    const res = await untagged(s);
    expect(res.status).toBe(200);
    expect(res.body.paidVisits).toBe(5);
    expect(res.body.untaggedVisits).toBe(4);
    expect(res.body.untaggedShare).toBeCloseTo(0.8);
    expect(res.body.pages[0]).toMatchObject({ path: "/pricing", clickIdType: "gclid", visits: 2 });
    expect(res.body.pages.map((p: { path: string; clickIdType: string }) => `${p.path}:${p.clickIdType}`).sort()).toEqual(["/:referrer", "/pricing:fbclid", "/pricing:gclid"]);
  });

  it("flags the same source or medium written two ways", async () => {
    const s = await setup();
    await send(s.site.publicKey, [
      visit("/a", { us: "Facebook", um: "paid_social", uc: "x" }),
      visit("/a", { us: "facebook", um: "cpc", uc: "x" }),
      visit("/a", { us: "google", um: "cpc", uc: "x" }),
    ]);
    const res = await untagged(s);
    expect(res.body.untaggedVisits).toBe(0);
    expect(res.body.inconsistent).toHaveLength(1);
    expect(res.body.inconsistent[0]).toMatchObject({ source: "facebook", spellings: ["Facebook", "facebook"], mediums: ["cpc", "paid_social"], visits: 2 });
  });

  it("lists live ads on the site whose address is not tagged properly, with a suggested address", async () => {
    const s = await setup();
    await addAd(s, "https://www.acme.com/offer");
    await addAd(s, "https://acme.com/ok?utm_source=google&utm_medium=cpc&utm_campaign=winter", "GOOGLE");
    await addAd(s, "https://shop.acme.com/x?utm_source=Facebook&utm_medium=cpc&utm_campaign=Spring%20Sale");
    await addAd(s, "https://other.com/offer");
    await addAd(s, "https://acme.com/paused", "META", "PAUSED");
    const res = await untagged(s);
    expect(res.body.adsChecked).toBe(3);
    expect(res.body.ads).toHaveLength(2);
    const bare = res.body.ads.find((a: { finalUrl: string }) => a.finalUrl.endsWith("/offer"));
    expect(bare.issues.map((x: { code: string }) => x.code)).toEqual(["missing_source", "missing_medium", "missing_campaign"]);
    // The campaign's own name, never the ad group's (they differ here)
    const ad = await prisma.ad.findUniqueOrThrow({ where: { id: bare.adId }, include: { campaign: true, adGroup: true } });
    expect(ad.campaign.name).not.toBe(ad.adGroup.name);
    expect(bare).toMatchObject({ adName: ad.name, campaignName: ad.campaign.name, adGroupName: ad.adGroup.name });
    expect(bare.suggestedUrl).toBe("https://www.acme.com/offer?utm_source=facebook&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{ad.name}}");
    expect(res.body.ads[0].finalUrl).toBe("https://www.acme.com/offer"); // errors first
  });

  it("is for people who can see data, and never crosses organizations", async () => {
    const s = await setup();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await untagged(s, analyst)).status).toBe(200);
    const stranger = await createUser();
    const other = await createOrg(stranger);
    const res = await (await as(stranger)).get(`/api/workspaces/${other.workspace.id}/site/properties/${s.site.id}/untagged?from=${today()}&to=${today()}`);
    expect(res.status).toBe(404);
    expect((await (await anon()).get(`${s.base}/site/properties/${s.site.id}/untagged?from=${today()}&to=${today()}`)).status).toBe(401);
  });
});
