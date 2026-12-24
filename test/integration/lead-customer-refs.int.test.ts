/** The CRM's reference ids on a lead, the phone key, and repeat enquiries from a customer whose earlier lead is closed. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

async function setup(statusModel: "SIMPLE" | "SALES_OPS") {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const base = `/api/workspaces/${workspace.id}`;
  const api = await as(owner);
  if (statusModel === "SALES_OPS") await prisma.leadSettings.upsert({ where: { workspaceId: workspace.id }, create: { workspaceId: workspace.id, statusModel }, update: { statusModel } });
  const made = await api.post(`${base}/lead-sources`).send({ name: "CRM" });
  const send = async (body: object) => (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${made.body.key}`).send(body);
  return { org, workspace, base, api, send };
}
const person = { name: "Asha Verma", phone: "+91 98000 00000", email: "asha@example.com" };

describe("customer references", () => {
  it("keeps the CRM's ids as references and the last 10 digits of the phone as a key", async () => {
    const s = await setup("SALES_OPS");
    await s.send({ id: "A1", ...person, customerId: "CU0001", patientId: "PA0007", bookingId: "BK0003", deploymentIds: ["DP1", "DP2"], customerType: "FIRST_TIME", originalSource: "GOOGLE" });
    const l = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    expect(l).toMatchObject({ customerId: "CU0001", patientId: "PA0007", bookingId: "BK0003", deploymentIds: ["DP1", "DP2"], customerType: "FIRST_TIME", originalSource: "GOOGLE", phoneKey: "9800000000" });
    // They are references, not form answers
    expect(JSON.stringify(l.fields)).not.toContain("CU0001");
    // A later send without them wipes nothing
    await s.send({ id: "A1", ...person, note: "called" });
    expect((await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } })).customerId).toBe("CU0001");
  });

  it("a returning customer whose lead is closed gets a new enquiry linked to the earlier one; an open lead is updated", async () => {
    const s = await setup("SALES_OPS");
    await s.send(person);
    const first = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    // Still open: a re-send updates
    await s.send({ ...person, note: "again" });
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(1);

    await prisma.lead.update({ where: { id: first.id }, data: { status: "LOST" } });
    await s.send({ ...person, note: "back" });
    const all = await prisma.lead.findMany({ where: { workspaceId: s.workspace.id }, orderBy: { createdTime: "asc" } });
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ previousLeadId: first.id, customerType: "EXISTING", leadType: "REPEAT_REQUIREMENT", status: "NEW" });

    // The new enquiry is open: another re-send updates it, not a third lead
    await s.send({ ...person, note: "still here" });
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(2);

    const rel = await s.api.get(`${s.base}/leads/${all[1]!.id}/related`);
    expect(rel.body.leads).toHaveLength(1);
    expect(rel.body.leads[0]).toMatchObject({ id: first.id, isPrevious: true });
  });

  it("keeps today's behaviour on the five-stage model: the same contact updates the old lead", async () => {
    const s = await setup("SIMPLE");
    await s.send(person);
    const first = await prisma.lead.findFirstOrThrow({ where: { workspaceId: s.workspace.id } });
    await prisma.lead.update({ where: { id: first.id }, data: { status: "LOST" } });
    await s.send({ ...person, note: "back" });
    expect(await prisma.lead.count({ where: { workspaceId: s.workspace.id } })).toBe(1);
  });
});
