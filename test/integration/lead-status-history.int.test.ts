/**
 * Every way a lead's stage can change leaves one row on its timeline: a person in the app, a CRM sending leads in
 * (with the sender's own status word kept as received), and the first stage of a lead a CRM sent.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  const base = `/api/workspaces/${made.workspace.id}`;
  const created = await (await as(owner)).post(`${base}/lead-sources`).send({ name: "Carelix CRM" });
  expect(created.status).toBe(201);
  return { owner, ...made, base, key: created.body.key as string };
}

const send = async (key: string, body: object) => (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${key}`).send(body);
const timeline = (leadId: string) => prisma.leadStatusEvent.findMany({ where: { leadId }, orderBy: { at: "asc" } });

describe("lead status timeline", () => {
  it("starts with the first stage of a lead a CRM sent, and keeps the sender's own word", async () => {
    const s = await setup();
    expect((await send(s.key, { id: "C-1", name: "Asha", phone: "+919800000001", status: "qualified" })).status).toBe(201);
    const lead = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(lead).toMatchObject({ status: "QUALIFIED", externalStatus: "qualified" });
    const events = await timeline(lead.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorKind: "SOURCE", via: "Carelix CRM", field: "stage", stageFrom: null, stageTo: "QUALIFIED", externalStatus: "qualified" });
  });

  it("adds one row when a CRM moves the stage, none when it re-sends the same stage", async () => {
    const s = await setup();
    await send(s.key, { id: "C-2", name: "Ravi", phone: "+919800000002" });
    const lead = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect((await send(s.key, { id: "C-2", status: "contacted" })).status).toBe(200);
    expect((await send(s.key, { id: "C-2", status: "contacted", note: "Called twice" })).status).toBe(200);
    const events = await timeline(lead.id);
    expect(events.map((e) => [e.stageFrom, e.stageTo])).toEqual([[null, "NEW"], ["NEW", "CONTACTED"]]);
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ status: "CONTACTED", externalStatus: "contacted" });
  });

  it("records a person's change in the app with who made it", async () => {
    const s = await setup();
    await send(s.key, { id: "C-3", name: "Meera", phone: "+919800000003" });
    const lead = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    const res = await (await as(s.owner)).patch(`${s.base}/leads/${lead.id}`).send({ status: "WON" });
    expect(res.status).toBe(200);
    // A note alone adds nothing to the timeline.
    expect((await (await as(s.owner)).patch(`${s.base}/leads/${lead.id}`).send({ note: "Booked" })).status).toBe(200);
    const events = await timeline(lead.id);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ actorKind: "USER", actorId: s.owner.id, stageFrom: "NEW", stageTo: "WON" });
  });
});
