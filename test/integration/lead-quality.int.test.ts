/**
 * Fake / spam lead detection: arriving leads are labelled Valid / Suspicious / Spam with reasons; spam is hidden from
 * the default inbox, left out of Lead ROI and never sent to Meta (unless the workspace opts in to a bad-lead
 * signal); a person's label wins over the check.
 */
import { assessLeadQuality, botSignalOf, queueLeadConversions } from "@ashniva/core";
import { DEFAULT_CONVERSION_MAPPINGS, DEFAULT_LEAD_SETTINGS } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anon, as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

async function setup() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const base = `/api/workspaces/${workspace.id}`;
  const client = await as(owner);
  const key = (await client.post(`${base}/lead-sources`).send({ name: "Website" })).body.key as string;
  return { owner, org, workspace, base, client, key };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const send = async (s: Setup, body: Record<string, unknown>) => {
  const res = await (await anon()).post("/api/inbound/leads").set("Authorization", `Bearer ${s.key}`).send(body);
  expect(res.status).toBeLessThan(300);
  return prisma.lead.findUniqueOrThrow({ where: { id: res.body.results[0].leadId } });
};
const today = () => new Date().toISOString().slice(0, 10);
const good = { id: "G-1", name: "Asha Verma", email: "asha.verma@gmail.com", phone: "+91 98220 11223", metaLeadId: "120394857661111", campaign: "Diwali" };
const junk = { id: "J-1", name: "asdfgh", email: "x@mailinator.com", phone: "1234567890", metaLeadId: "120394857662222", campaign: "Diwali" };

/** Meta sending on (sample login, so nothing leaves). */
async function metaOn(s: Setup) {
  const { connection } = await createConnection(s.org.id, { workspaceId: s.workspace.id, mode: "DEMO" });
  expect((await s.client.put(`${s.base}/conversions/destination`).send({ connectionId: connection.id, datasetId: "123456789012", mappings: DEFAULT_CONVERSION_MAPPINGS, privacyAccepted: true })).status).toBe(200);
  expect((await s.client.post(`${s.base}/conversions/toggle`).send({ enabled: true })).status).toBe(200);
}

describe("labelling arriving leads", () => {
  it("keeps a real lead valid and calls junk spam, with reasons", async () => {
    const s = await setup();
    expect(await send(s, good)).toMatchObject({ quality: "VALID", qualityScore: 0, qualityReasons: [] });
    const spam = await send(s, junk);
    expect(spam.quality).toBe("SPAM");
    expect(spam.qualityReasons).toEqual(expect.arrayContaining(["Disposable email address (mailinator.com)", "Phone number looks made up (repeated or running digits)", "Name looks like random typing"]));
  });

  it("flags repeated submissions of one phone or IP address", async () => {
    const s = await setup();
    for (let i = 0; i < 4; i++) await send(s, { id: `R-${i}`, name: "Kiran", email: `kiran${i}@gmail.com`, phone: "+91 98220 99887" });
    const leads = await prisma.lead.findMany({ orderBy: { createdAt: "asc" } });
    expect(leads.map((l) => l.quality)).toEqual(["VALID", "VALID", "VALID", "SUSPICIOUS"]);
    expect(leads[3]!.qualityReasons).toContain("Sent 4 times in 24 hours");

    for (let i = 0; i < 6; i++) await send(s, { id: `IP-${i}`, name: "Someone", email: `p${i}.x@gmail.com`, phone: `+91 9822${String(100000 + i)}`, ip: "203.0.113.7" });
    const last = await prisma.lead.findFirstOrThrow({ where: { crmId: "IP-5" } });
    expect(last.ipHash).toHaveLength(64);
    expect(last.qualityReasons).toContain("6 leads from one IP address in 24 hours");
  });

  it("uses the site visit: a form sent within 3 seconds of the page opening looks like a bot", async () => {
    const s = await setup();
    const site = await prisma.siteProperty.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: "Site", domain: "acme.in", publicKey: `pk_${Date.now()}` } });
    const { sha256 } = await import("@ashniva/core");
    const at = Date.now() - 60_000;
    await prisma.siteEvent.createMany({
      data: [
        { propertyId: site.id, visitorId: "v1", sessionId: "s1", type: "pageview", path: "/", createdAt: new Date(at) },
        { propertyId: site.id, visitorId: "v1", sessionId: "s1", type: "event", name: "form_submit", createdAt: new Date(at + 900) },
      ],
    });
    await prisma.siteIdentity.create({ data: { propertyId: site.id, visitorId: "v1", emailHash: sha256("bot.like@gmail.com") } });
    expect(await botSignalOf({ workspaceId: s.workspace.id, email: "bot.like@gmail.com", phone: null })).toBe("Form sent 0.9 seconds after the page opened (bot-like)");
    const lead = await send(s, { id: "B-1", name: "Rohit", email: "bot.like@gmail.com", phone: "+91 98220 44556" });
    expect(lead.quality).toBe("SUSPICIOUS");
    expect(await botSignalOf({ workspaceId: s.workspace.id, email: "human@gmail.com", phone: null })).toBeNull();
  });

  it("a lead read from the client's CRM is not suspicious for having no phone or email", async () => {
    const s = await setup();
    const row = async (kind: string) => {
      const source = await prisma.leadSource.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, name: kind, kind, keyHash: `hash-${kind}`, keyPrefix: kind } });
      return prisma.lead.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, leadSourceId: source.id, crmId: "CH00000012", externalId: `crm:${source.id}:CH00000012`, name: "Arun Das", fields: {}, createdTime: new Date() } });
    };
    expect(await assessLeadQuality((await row("PULL")).id)).toMatchObject({ quality: "VALID", reasons: [] });
    expect(await assessLeadQuality((await row("CRM")).id)).toMatchObject({ quality: "SUSPICIOUS", reasons: ["No email or phone to follow up on"] });
  });

  it("trusts a phone verified with a one-time code (set by the landing page form)", async () => {
    const s = await setup();
    const lead = await send(s, { id: "V-1", name: "Test", phone: "9999999999" });
    expect(lead.quality).not.toBe("VALID");
    await prisma.lead.update({ where: { id: lead.id }, data: { verifiedPhoneAt: new Date() } });
    expect(await assessLeadQuality(lead.id)).toMatchObject({ quality: "VALID" });
  });
});

describe("where spam goes", () => {
  it("is hidden from the inbox by default and left out of Lead ROI", async () => {
    const s = await setup();
    await send(s, good);
    await send(s, junk);
    const list = await s.client.get(`${s.base}/leads?from=${today()}&to=${today()}`);
    expect(list.body.total).toBe(1);
    expect(list.body.hiddenSpam).toBe(1);
    expect(list.body.leads[0]).toMatchObject({ quality: "VALID", qualityReasons: [] });
    const spamOnly = await s.client.get(`${s.base}/leads?from=${today()}&to=${today()}&quality=SPAM`);
    expect(spamOnly.body.leads.map((l: { name: string }) => l.name)).toEqual(["asdfgh"]);
    expect((await s.client.get(`${s.base}/leads?from=${today()}&to=${today()}&quality=all`)).body.total).toBe(2);

    const roi = await s.client.get(`${s.base}/lead-roi?from=${today()}&to=${today()}`);
    expect(roi.status).toBe(200);
    expect(roi.body.totals.leads).toBe(1);
  });

  it("is never sent to Meta, unless the workspace opts in to a bad-lead signal", async () => {
    const s = await setup();
    await metaOn(s);
    const ok = await send(s, good);
    const spam = await send(s, junk);
    const events = await prisma.conversionEvent.findMany();
    expect(events.map((e) => e.leadId)).toEqual([ok.id]);

    await s.client.put(`${s.base}/lead-settings`).send({ ...DEFAULT_LEAD_SETTINGS, spamSignal: true });
    await queueLeadConversions([spam.id]);
    const signal = await prisma.conversionEvent.findFirstOrThrow({ where: { leadId: spam.id } });
    expect(signal).toMatchObject({ stage: "LOST", eventName: "Disqualified", eventId: `${spam.id}-LOST` });
  });

  it("follows a person's label, which a later check keeps", async () => {
    const s = await setup();
    await metaOn(s);
    const spam = await send(s, junk);
    expect(await prisma.conversionEvent.count()).toBe(0);

    // Not spam after all: it shows again and its stage goes to Meta.
    const res = await s.client.patch(`${s.base}/leads/${spam.id}/quality`).send({ quality: "VALID" });
    expect(res.body).toMatchObject({ quality: "VALID", qualityOverride: true });
    expect(await prisma.conversionEvent.findFirst({ where: { leadId: spam.id } })).toMatchObject({ stage: "NEW", status: "QUEUED" });
    expect(await assessLeadQuality(spam.id)).toMatchObject({ quality: "VALID", changed: false });
    expect((await s.client.get(`${s.base}/leads/${spam.id}/detail`)).body).toMatchObject({ id: spam.id, quality: "VALID", qualityOverride: true, estCost: null });
    expect(await prisma.auditLog.count({ where: { action: "lead.quality_changed" } })).toBe(1);

    // Marked spam by hand: what was still waiting stays here.
    await s.client.patch(`${s.base}/leads/${spam.id}/quality`).send({ quality: "SPAM" });
    expect(await prisma.conversionEvent.findFirst({ where: { leadId: spam.id } })).toMatchObject({ status: "SKIPPED", error: "The lead was marked as spam." });

    // "auto" hands it back to the check.
    expect((await s.client.patch(`${s.base}/leads/${spam.id}/quality`).send({ quality: "auto" })).body).toMatchObject({ quality: "SPAM", qualityOverride: false });

    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    expect((await (await as(analyst)).patch(`${s.base}/leads/${spam.id}/quality`).send({ quality: "VALID" })).status).toBe(403);
  });
});
