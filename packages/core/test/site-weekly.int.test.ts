import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../../test/helpers/db";
import { createOrg, createUser } from "../../../test/helpers/factories";
import * as mailer from "../src/mailer";
import { sendWeeklySiteEmails } from "../src/site-weekly";

let propertyId: string;
let workspaceId: string;
const MONDAY_9 = new Date("2026-12-07T09:10:00Z");

beforeEach(async () => {
  await prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.platformSetting.deleteMany()]);
  const owner = await createUser();
  const made = await createOrg(owner);
  workspaceId = made.workspace.id;
  await prisma.workspace.update({ where: { id: workspaceId }, data: { timezone: "UTC" } });
  const site = await prisma.siteProperty.create({ data: { orgId: made.org.id, workspaceId, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}`, weeklyEmailTo: ["client@example.com"] } });
  propertyId = site.id;
  await prisma.siteEvent.createMany({ data: [1, 2, 3].map((i) => ({ propertyId, visitorId: `v${i}`, sessionId: `s${i}`, type: "pageview", path: "/", createdAt: new Date("2026-12-03T10:00:00Z") })) });
  await prisma.siteEvent.create({ data: { propertyId, visitorId: "v1", sessionId: "s1", type: "event", name: "js_error", path: "/", createdAt: new Date("2026-12-03T10:01:00Z") } });
});
afterEach(() => vi.restoreAllMocks());

describe("sendWeeklySiteEmails", () => {
  it("sends the client one email on Monday morning, with their report link, and not twice", async () => {
    const send = vi.spyOn(mailer, "sendMail").mockResolvedValue();
    expect(await sendWeeklySiteEmails(MONDAY_9)).toEqual({ checked: 1, sent: 1 });
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toEqual(["client@example.com"]);
    expect(mail.subject).toContain("3 visitors");
    expect(mail.body).toContain("1 site errors");
    const share = await prisma.siteShare.findFirstOrThrow({ where: { propertyId } });
    expect(mail.cta!.url).toContain(share.token);
    expect(await sendWeeklySiteEmails(new Date(MONDAY_9.getTime() + 30 * 60_000))).toMatchObject({ sent: 0 });
  });

  it("waits for Monday 9:00 and for a site that has clients listed", async () => {
    const send = vi.spyOn(mailer, "sendMail").mockResolvedValue();
    expect(await sendWeeklySiteEmails(new Date("2026-12-08T09:10:00Z"))).toMatchObject({ sent: 0 });
    expect(await sendWeeklySiteEmails(new Date("2026-12-07T14:00:00Z"))).toMatchObject({ sent: 0 });
    await prisma.siteProperty.update({ where: { id: propertyId }, data: { weeklyEmailTo: [] } });
    expect(await sendWeeklySiteEmails(MONDAY_9)).toMatchObject({ sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });
});
