import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../../test/helpers/db";
import { createOrg, createUser } from "../../../test/helpers/factories";
import { currentDeliveryStatuses, newDeliveryProblems, notifyDeliveryProblems } from "../src/delivery-alerts";
import { encryptSecret } from "../src/crypto";
import { sendDueDigests } from "../src/digest";

const reset = () => prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.platformSetting.deleteMany()]);

let orgId: string;
let workspaceId: string;
let accountId: string;

// Wednesday 2026-11-04, 9:15 in India (03:45 UTC). Yesterday was 2026-11-03.
const NINE_IST = new Date("2026-11-04T03:45:00Z");

beforeEach(async () => {
  await reset();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  process.env.TOKEN_ENCRYPTION_KEY ||= "ab".repeat(32);
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  orgId = org.id;
  workspaceId = workspace.id;
  const connection = await prisma.platformConnection.create({ data: { orgId, platform: "META", mode: "DEMO", externalUserId: "sample-meta", accessTokenEnc: encryptSecret("x") } });
  accountId = (await prisma.adAccount.create({ data: { orgId, connectionId: connection.id, platform: "META", externalId: "demo-1", name: "Meta", currency: "INR", status: "ACTIVE", workspaceId } })).id;
});
afterEach(() => vi.restoreAllMocks());

async function running(name: string, day: string, spend: number, conversionValue: number, conversions = 2) {
  const c = await prisma.campaign.create({ data: { adAccountId: accountId, platform: "META", externalId: `c-${name}`, name, status: "ACTIVE" } });
  await prisma.metricDaily.create({
    data: { date: new Date(`${day}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId: accountId, campaignId: c.id, platform: "META", spend, conversions, conversionValue, impressions: 5000, clicks: 100 },
  });
  return c;
}

describe("morning summaries", () => {
  it("sends yesterday's summary once, at 9 in the workspace's morning", async () => {
    await running("Diwali Sale", "2026-11-03", 12_400, 34_700);
    expect(await sendDueDigests(new Date("2026-11-04T08:00:00Z"))).toMatchObject({ sent: 0 }); // 13:30 in India: not the hour

    expect(await sendDueDigests(NINE_IST)).toMatchObject({ checked: 1, sent: 1 });
    const note = await prisma.notification.findFirstOrThrow({ where: { type: "digest.daily" } });
    expect(note).toMatchObject({ workspaceId, title: "Yesterday: ₹12,400 spent, 2.80× ROAS", link: `/w/${workspaceId}/overview` });
    expect(note.body).toContain("Best: Diwali Sale (Meta Ads)");

    // The next half-hour check, still inside the 9 o'clock hour, doesn't repeat it.
    expect(await sendDueDigests(new Date("2026-11-04T04:15:00Z"))).toMatchObject({ sent: 0 });
    expect(await prisma.notification.count({ where: { type: "digest.daily" } })).toBe(1);
  });

  it("sends nothing for a day without spend, or when the workspace turned summaries off", async () => {
    await running("Quiet", "2026-10-20", 500, 0);
    expect(await sendDueDigests(NINE_IST)).toMatchObject({ sent: 0 });

    await running("Busy", "2026-11-03", 900, 1800);
    await prisma.workspace.update({ where: { id: workspaceId }, data: { digestDaily: false } });
    expect(await sendDueDigests(NINE_IST)).toMatchObject({ sent: 0 });
    await prisma.workspace.update({ where: { id: workspaceId }, data: { digestDaily: true } });
    expect(await sendDueDigests(NINE_IST)).toMatchObject({ sent: 1 });
  });

  it("sends the weekly summary on Monday instead of the daily one", async () => {
    await running("Weekly", "2026-11-05", 3000, 9000);
    expect(await sendDueDigests(new Date("2026-11-09T03:45:00Z"))).toMatchObject({ sent: 1 });
    expect(await prisma.notification.count({ where: { type: "digest.weekly" } })).toBe(1);
    expect(await prisma.notification.count({ where: { type: "digest.daily" } })).toBe(0);
  });
});

describe("delivery problem alerts", () => {
  it("alerts when a running campaign newly stops delivering, once, and says what it is", async () => {
    const c = await prisma.campaign.create({ data: { adAccountId: accountId, platform: "META", externalId: "m1", name: "Festive", status: "ACTIVE", deliveryStatus: "ACTIVE" } });
    const before = await currentDeliveryStatuses(accountId);
    const problems = newDeliveryProblems(before, [{ externalId: "m1", name: "Festive", status: "ACTIVE", deliveryStatus: "DISAPPROVED" }]);
    expect(problems).toHaveLength(1);

    const account = await prisma.adAccount.findUniqueOrThrow({ where: { id: accountId } });
    await notifyDeliveryProblems(account, problems);
    const note = await prisma.notification.findFirstOrThrow({ where: { type: "delivery.problem" } });
    expect(note).toMatchObject({ workspaceId, title: "1 campaign has stopped delivering on Meta Ads" });
    expect(note.body).toContain("Festive: Disapproved");
    expect(c.id).toBeTruthy();

    // The next sync sees the same status: nothing new.
    await prisma.campaign.update({ where: { id: c.id }, data: { deliveryStatus: "DISAPPROVED" } });
    expect(newDeliveryProblems(await currentDeliveryStatuses(accountId), [{ externalId: "m1", name: "Festive", status: "ACTIVE", deliveryStatus: "DISAPPROVED" }])).toEqual([]);
  });
});
