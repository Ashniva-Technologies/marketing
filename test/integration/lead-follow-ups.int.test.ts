import { sendFollowUpReminders } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

describe("lead follow-ups", () => {
  beforeEach(async () => {
    await resetDb();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  async function setup() {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const base = `/api/workspaces/${workspace.id}`;
    const lead = await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, platform: null, externalId: `x-${Math.random()}`, fields: {}, createdTime: new Date(), name: "Asha", status: "CONTACTED", assignedToId: owner.id } });
    return { owner, org, workspace, base, lead, api: await as(owner) };
  }
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

  it("keeps the soonest open follow-up on the lead, and marking one done moves it on", async () => {
    const s = await setup();
    const late = inHours(48);
    const soon = inHours(2);
    expect((await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: late.toISOString(), note: "Send quote" })).status).toBe(201);
    const second = await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: soon.toISOString() });
    expect(second.status).toBe(201);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).nextFollowUpAt?.toISOString()).toBe(soon.toISOString());

    // The same moment twice is one follow-up
    await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: soon.toISOString() });
    expect(await prisma.leadFollowUp.count({ where: { leadId: s.lead.id } })).toBe(2);

    expect((await s.api.patch(`${s.base}/leads/${s.lead.id}/follow-ups/${second.body.id}`).send({})).body).toMatchObject({ outcome: "DONE" });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).nextFollowUpAt?.toISOString()).toBe(late.toISOString());
    const list = await s.api.get(`${s.base}/leads/${s.lead.id}/follow-ups`);
    expect(list.body.followUps.map((f: { outcome: string | null }) => f.outcome)).toEqual([null, "DONE"]);
  });

  it("refuses a time in the past, and PATCH followUpAt schedules and clears", async () => {
    const s = await setup();
    const past = await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: inHours(-5).toISOString() });
    expect(past.status).toBe(422);
    expect(past.body.error?.code ?? past.body.code).toBe("past_due");
    const when = inHours(5);
    let r = await s.api.patch(`${s.base}/leads/${s.lead.id}`).send({ followUpAt: when.toISOString() });
    expect(r.status).toBe(200);
    expect(r.body.nextFollowUpAt).toBe(when.toISOString());
    r = await s.api.patch(`${s.base}/leads/${s.lead.id}`).send({ followUpAt: null });
    expect(r.body.nextFollowUpAt).toBeNull();
  });

  it("filters leads by overdue, today, upcoming and none", async () => {
    const s = await setup();
    const mk = (name: string, nextFollowUpAt: Date | null) => prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, platform: null, externalId: `y-${name}`, fields: {}, createdTime: new Date(), name, status: "CONTACTED", nextFollowUpAt } });
    await mk("overdue", inHours(-3));
    await mk("later", inHours(72));
    const q = (v: string) => s.api.get(`${s.base}/leads?platform=CRM&from=${day(-3)}&to=${day(3)}&followUp=${v}`).then((r) => ((r.body.leads ?? r.body.items ?? r.body.rows) as { name: string }[]).map((l) => l.name).sort());
    expect(await q("overdue")).toEqual(["overdue"]);
    expect(await q("upcoming")).toEqual(["later"]);
    expect(await q("none")).toEqual(["Asha"]);
  });

  it("sends one reminder when it falls due, and Won or Lost closes the open follow-ups", async () => {
    const s = await setup();
    const due = new Date(Date.now() + 60_000);
    await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: due.toISOString(), note: "Call back" });
    expect(await sendFollowUpReminders(new Date())).toMatchObject({ sent: 0 });
    const later = new Date(due.getTime() + 60_000);
    expect(await sendFollowUpReminders(later)).toMatchObject({ sent: 1 });
    expect(await sendFollowUpReminders(later)).toMatchObject({ sent: 0 });
    expect(await prisma.notification.count({ where: { userId: s.owner.id, type: "lead_sla.follow_up_due" } })).toBe(1);

    const open = await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: inHours(24).toISOString() });
    expect(open.status).toBe(201);
    await s.api.patch(`${s.base}/leads/${s.lead.id}`).send({ salesStatus: "CLOSED_LOST", lostReason: "PRICE_TOO_HIGH" });
    const rows = await prisma.leadFollowUp.findMany({ where: { leadId: s.lead.id, doneAt: { not: null } } });
    expect(rows.map((r) => r.outcome)).toContain("LEAD_LOST");
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: s.lead.id } })).nextFollowUpAt).toBeNull();
    // A closed lead takes no new follow-up
    expect((await s.api.post(`${s.base}/leads/${s.lead.id}/follow-ups`).send({ dueAt: inHours(30).toISOString() })).status).toBe(422);
  });
});
