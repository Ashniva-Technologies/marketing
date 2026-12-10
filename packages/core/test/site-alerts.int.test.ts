import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../../test/helpers/db";
import { createOrg, createUser } from "../../../test/helpers/factories";
import { adLandsOn, checkSiteAlerts } from "../src/site-alerts";
import { encryptSecret } from "../src/crypto";

const NOW = new Date();
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
let orgId: string;
let workspaceId: string;
let propertyId: string;

beforeEach(async () => {
  await prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.platformSetting.deleteMany()]);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  const owner = await createUser();
  const made = await createOrg(owner);
  orgId = made.org.id;
  workspaceId = made.workspace.id;
  const site = await prisma.siteProperty.create({ data: { orgId, workspaceId, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}` } });
  propertyId = site.id;
});
afterEach(() => vi.restoreAllMocks());

/** `n` visits, each a session of its own, created `hours` ago. */
async function visits(n: number, hours: number, name?: string, extra: object = {}) {
  await prisma.siteEvent.createMany({
    data: Array.from({ length: n }, (_, i) => ({ propertyId, visitorId: `v${Math.random()}`, sessionId: `s${hours}-${i}-${Math.random()}`, type: name ? "event" : "pageview", name: name ?? null, path: "/", createdAt: hoursAgo(hours), ...extra })),
  });
}
const quiet = () => prisma.siteProperty.update({ where: { id: propertyId }, data: { lastEventAt: hoursAgo(30) } });

describe("checkSiteAlerts", () => {
  it("says nothing about a site with steady visits", async () => {
    await visits(140, 72);
    await visits(20, 3);
    expect(await checkSiteAlerts(NOW)).toMatchObject({ checked: 1, alerts: 0 });
  });

  it("warns once that tracking stopped, and not again the same day", async () => {
    await visits(140, 72);
    await quiet();
    expect(await checkSiteAlerts(NOW)).toMatchObject({ alerts: 1 });
    const note = await prisma.notification.findFirstOrThrow({ where: { type: "site.tracking_stopped" } });
    expect(note).toMatchObject({ workspaceId, link: `/w/${workspaceId}/site` });
    expect(note.body).toContain("acme.com");
    expect(await checkSiteAlerts(NOW)).toMatchObject({ alerts: 0 });
    expect(await prisma.notification.count({ where: { type: "site.traffic_drop" } })).toBe(0);
  });

  it("warns when visits fall by more than half", async () => {
    await visits(140, 72);
    await visits(5, 3);
    expect(await checkSiteAlerts(NOW)).toMatchObject({ alerts: 1 });
    expect(await prisma.notification.count({ where: { type: "site.traffic_drop" } })).toBe(1);
  });

  it("warns when a form stops being sent, and when errors jump", async () => {
    await visits(140, 72);
    await visits(20, 3);
    // Before: 70 started, 49 sent. Now: 20 started, 4 sent.
    await visits(70, 72, "form_start", { props: { form: "c" } });
    await visits(49, 72, "form_submit", { props: { form: "c" } });
    await visits(20, 3, "form_start", { props: { form: "c" } });
    await visits(4, 3, "form_submit", { props: { form: "c" } });
    await visits(14, 3, "js_error", { props: { msg: "x" } });
    expect(await checkSiteAlerts(NOW)).toMatchObject({ alerts: 2 });
    expect(await prisma.notification.count({ where: { type: { in: ["site.form_drop", "site.error_spike"] } } })).toBe(2);
  });

  it("leaves small sites alone and respects the workspace's alerts switch", async () => {
    await visits(14, 72);
    await quiet();
    expect(await checkSiteAlerts(NOW)).toMatchObject({ alerts: 0 });
    await visits(140, 72);
    await prisma.workspace.update({ where: { id: workspaceId }, data: { anomalyEnabled: false } });
    expect(await checkSiteAlerts(NOW)).toMatchObject({ checked: 0, alerts: 0 });
  });
});

describe("site guard", () => {
  async function adsOn(finalUrl: string) {
    process.env.TOKEN_ENCRYPTION_KEY ||= "ab".repeat(32);
    const connection = await prisma.platformConnection.create({ data: { orgId, platform: "META", mode: "DEMO", externalUserId: "sample-meta", accessTokenEnc: encryptSecret("x") } });
    const account = await prisma.adAccount.create({ data: { orgId, connectionId: connection.id, platform: "META", externalId: "demo-1", name: "Meta", currency: "INR", status: "ACTIVE", workspaceId } });
    const campaign = await prisma.campaign.create({ data: { adAccountId: account.id, platform: "META", externalId: "c1", name: "Diwali", status: "ACTIVE" } });
    const group = await prisma.adGroup.create({ data: { adAccountId: account.id, campaignId: campaign.id, externalId: "g1", name: "G", status: "ACTIVE" } });
    await prisma.ad.create({ data: { adAccountId: account.id, campaignId: campaign.id, adGroupId: group.id, externalId: "a1", name: "Ad", status: "ACTIVE", finalUrl } });
    return campaign;
  }
  async function brokenForm() {
    await visits(140, 72);
    await visits(20, 3);
    await visits(70, 72, "form_start", { props: { form: "c" } });
    await visits(49, 72, "form_submit", { props: { form: "c" } });
    await visits(20, 3, "form_start", { props: { form: "c" } });
    await visits(2, 3, "form_submit", { props: { form: "c" } });
  }

  it("matches an ad to a page by host and path, ignoring query strings", () => {
    expect(adLandsOn("https://www.acme.com/contact/?utm_source=x", "acme.com", "/contact")).toBe(true);
    expect(adLandsOn("https://acme.com/", "acme.com", "/")).toBe(true);
    expect(adLandsOn("https://acme.com/contact-us", "acme.com", "/contact")).toBe(false);
    expect(adLandsOn("https://evil.com/contact", "acme.com", "/contact")).toBe(false);
    expect(adLandsOn("not a url", "acme.com", "/")).toBe(false);
  });

  it("does nothing until it is switched on", async () => {
    const campaign = await adsOn("https://acme.com/?utm_source=meta");
    await brokenForm();
    await checkSiteAlerts(NOW);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe("ACTIVE");
  });

  it("pauses the ads that land on the page whose form broke, and tells the admins", async () => {
    const campaign = await adsOn("https://acme.com/?utm_source=meta");
    const other = await prisma.campaign.create({ data: { adAccountId: campaign.adAccountId, platform: "META", externalId: "c2", name: "Elsewhere", status: "ACTIVE" } });
    const group = await prisma.adGroup.create({ data: { adAccountId: campaign.adAccountId, campaignId: other.id, externalId: "g2", name: "G2", status: "ACTIVE" } });
    await prisma.ad.create({ data: { adAccountId: campaign.adAccountId, campaignId: other.id, adGroupId: group.id, externalId: "a2", name: "Ad2", status: "ACTIVE", finalUrl: "https://acme.com/pricing" } });
    await prisma.siteProperty.update({ where: { id: propertyId }, data: { autoPause: true } });
    await brokenForm();
    await checkSiteAlerts(NOW);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe("PAUSED");
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: other.id } })).status).toBe("ACTIVE");
    const note = await prisma.notification.findFirstOrThrow({ where: { type: "site.ads_paused" } });
    expect(note.body).toContain("Diwali");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "campaign.paused" } });
    expect(JSON.stringify(log.changes)).toContain("Site guard");
  });
});

