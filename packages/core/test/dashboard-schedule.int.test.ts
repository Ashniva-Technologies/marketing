import { beforeEach, describe, expect, it, vi } from "vitest";

const smtp = vi.hoisted(() => ({ sendMail: vi.fn(async (_mail: Record<string, unknown>) => ({})) }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: smtp.sendMail, verify: vi.fn(), close: vi.fn() }) } }));

import { prisma } from "../../../test/helpers/db";
import { createOrg, createUser } from "../../../test/helpers/factories";
import { deliverDashboard } from "../src/studio/schedule";

const reset = () => prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.platformSetting.deleteMany()]);
const doc = { schemaVersion: 1, pages: [{ id: "overview", title: "Overview", widgets: [{ id: "w1", type: "scorecard", title: "Leads", layout: { x: 0, y: 0, w: 3, h: 3 }, query: { source: "leads", dims: [], metrics: ["leads"], filters: [], compare: false }, display: {} }] }] };

let owner: { id: string; email: string };
let org: { id: string };
let workspace: { id: string };

async function schedule(source: unknown = doc, over: { published?: boolean; recipients?: string[] } = {}) {
  const d = await prisma.dashboard.create({
    data: { orgId: org.id, workspaceId: workspace.id, name: "Weekly review", draft: source as object, publishedVersion: over.published === false ? null : 1, publishedRevision: 1 },
  });
  if (over.published !== false) await prisma.dashboardVersion.create({ data: { dashboardId: d.id, version: 1, doc: source as object } });
  return prisma.dashboardSchedule.create({
    data: { dashboardId: d.id, frequency: "WEEKLY", hour: 9, dayOfWeek: 1, recipients: over.recipients ?? [owner.email, "client@example.test"], nextRunAt: new Date(Date.now() - 60_000) },
  });
}

beforeEach(async () => {
  await reset();
  smtp.sendMail.mockClear();
  Object.assign(process.env, { SMTP_HOST: "smtp.example.test", SMTP_USER: "u", SMTP_PASSWORD: "p" });
  owner = await createUser();
  const made = await createOrg(owner, { plan: "GROWTH" });
  org = made.org;
  workspace = made.workspace;
});

describe("deliverDashboard", () => {
  it("emails the published dashboard as a PDF and moves the schedule forward", async () => {
    const s = await schedule();
    expect(await deliverDashboard(s.id)).toBe("SUCCESS");
    expect(smtp.sendMail).toHaveBeenCalledTimes(2);
    const mail = smtp.sendMail.mock.calls[0]![0] as { subject: string; html: string; attachments: { filename: string; content: Buffer }[] };
    expect(mail.subject).toMatch(/^Weekly review · \d{4}-\d{2}-\d{2} to /);
    expect(mail.html).toContain("Open dashboard");
    expect(mail.attachments[0]!.content.subarray(0, 5).toString()).toBe("%PDF-");
    const after = await prisma.dashboardSchedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after).toMatchObject({ lastStatus: "SUCCESS", lastError: null });
    expect(after.nextRunAt.getTime()).toBeGreaterThan(Date.now());
    const runs = await prisma.dashboardRun.findMany({ where: { dashboardId: s.dashboardId } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "SUCCESS", trigger: "schedule", error: null });
    expect(runs[0]!.recipients).toEqual([owner.email, "client@example.test"]);
  });

  it("records a manual send as such", async () => {
    const s = await schedule();
    await deliverDashboard(s.id, "manual");
    expect((await prisma.dashboardRun.findFirstOrThrow({ where: { dashboardId: s.dashboardId } })).trigger).toBe("manual");
  });

  it("skips an unpublished dashboard and still moves on", async () => {
    const s = await schedule(doc, { published: false });
    expect(await deliverDashboard(s.id)).toBe("SKIPPED");
    expect(smtp.sendMail).not.toHaveBeenCalled();
    const after = await prisma.dashboardSchedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.lastStatus).toBe("SKIPPED");
    expect(await prisma.dashboardRun.findFirstOrThrow({ where: { dashboardId: s.dashboardId } })).toMatchObject({ status: "SKIPPED" });
    expect(after.nextRunAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("records a failure, rethrows, and still moves on (no retry storm)", async () => {
    smtp.sendMail.mockRejectedValueOnce(new Error("SMTP down"));
    const s = await schedule();
    await expect(deliverDashboard(s.id)).rejects.toThrow("SMTP down");
    const after = await prisma.dashboardSchedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after).toMatchObject({ lastStatus: "FAILED", lastError: "SMTP down" });
    expect(await prisma.dashboardRun.findFirstOrThrow({ where: { dashboardId: s.dashboardId } })).toMatchObject({ status: "FAILED", error: "SMTP down" });
    expect(after.nextRunAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("leaves pages marked hide-from-PDF out of the PDF", async () => {
    const two = { ...doc, pages: [{ id: "a", title: "Public", widgets: doc.pages[0]!.widgets }, { id: "b", title: "Internal", hidePdf: true, widgets: [{ ...doc.pages[0]!.widgets[0]!, id: "w2" }] }] };
    const s = await schedule(two);
    await deliverDashboard(s.id);
    const pdf = (smtp.sendMail.mock.calls[0]![0] as { attachments: { content: Buffer }[] }).attachments[0]!.content;
    expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  });

  it("skips team members who turned report emails off", async () => {
    await prisma.notificationPreference.create({ data: { userId: owner.id, reportCopies: false } });
    const s = await schedule();
    await deliverDashboard(s.id);
    expect(smtp.sendMail.mock.calls.map((c) => (c[0] as { to: string[] }).to)).toEqual([["client@example.test"]]);
  });
});
