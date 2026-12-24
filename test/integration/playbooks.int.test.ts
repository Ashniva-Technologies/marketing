/**
 * Playbooks: saving a workspace's setup (drafts, rules, routing, landing pages, conversion mapping, alerts,
 * onboarding template, client updates) with placeholders, versions, built-in starters, and applying to
 * another workspace with a preview, variables, conflict handling (skip / rename / replace) and everything
 * created as drafts or switched off. Owners and admins only; audit-logged.
 */
import { getSyncQueue, randomToken } from "@ashniva/core";
import { BUILDER_SPECS, newDraft, starterContent, type BuilderDraft } from "@ashniva/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, createWorkspace } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
});
afterAll(async () => {
  await getSyncQueue().close();
});

/** A source workspace ("Sharma Sweets", Pune) set up the way the agency likes, and an empty target workspace. */
async function setup() {
  const owner = await createUser({ name: "Olivia Owner" });
  const { org, workspace: source } = await createOrg(owner, { name: "Sharma Sweets" });
  await prisma.workspace.update({ where: { id: source.id }, data: { anomalySpikeRatio: 3, anomalyDeadDays: 5, digestDaily: false } });
  const { adAccount } = await createConnection(org.id, { workspaceId: source.id });
  const creative = await prisma.creative.create({ data: { orgId: org.id, workspaceId: source.id, name: "hero.png", type: "IMAGE", url: "https://cdn.test/hero.png", storageKey: `k/${randomToken(4)}`, mimeType: "image/png", sizeBytes: 10 } });
  const payload: BuilderDraft = newDraft(BUILDER_SPECS.META, adAccount.id, { objective: "OUTCOME_LEADS" }, "Sharma Sweets – Diwali – Pune");
  payload.adGroups[0]!.values.budget = 500;
  payload.adGroups[0]!.ads[0]!.values.media = [creative.id];
  payload.adGroups[0]!.ads[0]!.values.primaryText = "Order Diwali sweets from Sharma Sweets in Pune. Visit https://sharmasweets.in";
  const draft = await prisma.campaignDraft.create({ data: { orgId: org.id, workspaceId: source.id, name: "Sharma Sweets Diwali", payload: payload as never } });
  const rule = await prisma.rule.create({
    data: { orgId: org.id, workspaceId: source.id, name: "Pause expensive leads", isActive: true, scope: { platforms: [], campaignIds: ["c-old"], minSpend: 1000 }, conditions: [{ metric: "cpa", operator: "gt", value: 800 }], actions: [{ type: "PAUSE" }], requireApproval: true },
  });
  await prisma.leadSettings.create({ data: { workspaceId: source.id, routingEnabled: true, slaEnabled: true, slaMinutes: [5, 30], emailAutoReply: true, emailSubject: "Thanks from Sharma Sweets", emailBody: "Hi {{name}}, Sharma Sweets will call you." } });
  await prisma.leadRoutingRule.create({ data: { workspaceId: source.id, name: "Pune leads", position: 0, conditions: [{ field: "region", op: "contains", value: "Pune" }], userIds: [owner.id] } });
  const content = starterContent("lead", "Diwali offer – Sharma Sweets");
  const page = await prisma.landingPage.create({ data: { orgId: org.id, workspaceId: source.id, slug: "diwali-offer", title: "Diwali offer – Sharma Sweets", content: content as never } });
  await prisma.conversionDestination.create({ data: { orgId: org.id, workspaceId: source.id, platform: "META", datasetId: "123456789", mappings: { NEW: { send: true, event: "Lead", value: null }, CONTACTED: { send: false, event: "Contacted", value: null }, QUALIFIED: { send: true, event: "Qualified", value: 500 }, WON: { send: true, event: "Purchase", value: null }, LOST: { send: false, event: "Lost", value: null } } } });
  const template = await prisma.onboardingTemplate.create({ data: { orgId: org.id, name: "Sweets shops", requiredSteps: ["business", "goals", "ad_access"], platforms: ["META"] } });
  await prisma.clientUpdateSettings.create({ data: { workspaceId: source.id, orgId: org.id, enabled: true, frequency: "monthly", dayOfMonth: 3, language: "hinglish", contacts: [{ name: "Mr Sharma", email: "sharma@sweets.test", whatsapp: null }], milestones: ["goal_reached"] } });

  const target = await createWorkspace(org.id, { name: "Gupta Bakers" });
  const { adAccount: targetAccount } = await createConnection(org.id, { workspaceId: target.id });
  const api = await as(owner);
  const base = `/api/orgs/${org.id}/playbooks`;
  const include = { draftIds: [draft.id], ruleIds: [rule.id], landingPageIds: [page.id], routing: true, conversions: true, alerts: true, onboardingTemplateId: template.id, clientUpdates: true };
  const placeholders = { client_name: "Sharma Sweets", city: "Pune", website_url: "https://sharmasweets.in", monthly_budget: 30000 };
  return { owner, org, source, target, targetAccount, api, base, include, placeholders, draft, rule, page };
}

async function saved(s: Awaited<ReturnType<typeof setup>>) {
  const res = await s.api.post(s.base).send({ workspaceId: s.source.id, name: "Sweet shop festive", description: "Festive lead gen", include: s.include, placeholders: s.placeholders, variables: [{ key: "offer", label: "Offer", type: "text", required: true }] });
  expect(res.status).toBe(201);
  return res.body;
}

describe("saving a playbook", () => {
  it("captures the chosen parts with placeholders, without the source's ad account, media, campaigns or contacts", async () => {
    const s = await setup();
    const pb = await saved(s);
    expect(pb.latestVersion).toBe(1);
    expect(pb.counts).toEqual({ drafts: 1, rules: 1, routing: 2, landingPages: 1, conversions: 1, alerts: 1, onboarding: 1, clientUpdates: 1 });
    const c = pb.content;
    expect(c.drafts[0].payload.adAccountId).toBe("");
    expect(c.drafts[0].payload.campaign.name).toBe("{{client_name}} – Diwali – {{city}}");
    expect(c.drafts[0].payload.adGroups[0].values.budget).toBe("{{monthly_budget*0.016666667}}");
    expect(c.drafts[0].payload.adGroups[0].ads[0].values.media).toEqual([]);
    expect(c.drafts[0].payload.adGroups[0].ads[0].values.primaryText).toBe("Order Diwali sweets from {{client_name}} in {{city}}. Visit {{website_url}}");
    expect(c.rules[0].rule.scope.campaignIds).toEqual([]);
    expect(c.routing.settings).toMatchObject({ slaMinutes: [5, 30], emailBody: "Hi {{name}}, {{client_name}} will call you.", wasRoutingOn: true, wasEmailReplyOn: true });
    expect(c.landingPages[0].title).toBe("Diwali offer – {{client_name}}");
    expect(c.conversions[0].mappings.QUALIFIED).toEqual({ send: true, event: "Qualified", value: 500 });
    expect(c.alerts).toEqual({ anomalyEnabled: true, anomalySpikeRatio: 3, anomalyDeadDays: 5, digestDaily: false, digestWeekly: true });
    expect(c.clientUpdates).toMatchObject({ frequency: "monthly", dayOfMonth: 3, language: "en" }); // an old "hinglish" choice reads as English
    expect(JSON.stringify(c)).not.toContain("sharma@sweets.test");
    expect(pb.versions[0].placeholders).toEqual(["city", "client_name", "monthly_budget", "website_url"]);
    const log = await prisma.auditLog.findFirst({ where: { action: "playbook.created" } });
    expect(log?.entityId).toBe(pb.id);
  });

  it("refuses items from another workspace and an empty selection", async () => {
    const s = await setup();
    const other = await prisma.campaignDraft.create({ data: { orgId: s.org.id, workspaceId: s.target.id, name: "x", payload: {} } });
    expect((await s.api.post(s.base).send({ workspaceId: s.source.id, name: "Bad", include: { draftIds: [other.id] } })).status).toBe(400);
    expect((await s.api.post(s.base).send({ workspaceId: s.source.id, name: "Empty", include: {} })).status).toBe(400);
  });

  it("keeps versions: removing items, changing variables and re-saving from a workspace", async () => {
    const s = await setup();
    const pb = await saved(s);
    const v2 = await s.api.patch(`${s.base}/${pb.id}`).send({ removeItems: ["alerts", "clientUpdates"], note: "No alerts" });
    expect(v2.status).toBe(200);
    expect(v2.body.latestVersion).toBe(2);
    expect(v2.body.content.alerts).toBeNull();
    expect(v2.body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    const v3 = await s.api.post(`${s.base}/${pb.id}/versions`).send({ workspaceId: s.source.id, include: { ruleIds: [s.rule.id] }, note: "Rules only" });
    expect(v3.status).toBe(201);
    expect(v3.body.latestVersion).toBe(3);
    expect(v3.body.counts).toEqual({ rules: 1 });
    // The variables of the previous version carry over.
    expect(v3.body.variables.map((v: { key: string }) => v.key)).toContain("offer");
    const renamed = await s.api.patch(`${s.base}/${pb.id}`).send({ name: "Festive v3" });
    expect(renamed.body).toMatchObject({ name: "Festive v3", latestVersion: 3 });
    expect((await s.api.patch(`${s.base}/${pb.id}`).send({ removeItems: ["rule:r1"] })).status).toBe(400);
    expect((await s.api.delete(`${s.base}/${pb.id}`)).status).toBe(204);
    expect((await s.api.get(`${s.base}/${pb.id}`)).status).toBe(404);
    expect(await prisma.auditLog.count({ where: { entityId: pb.id, action: { in: ["playbook.updated", "playbook.version_saved", "playbook.deleted"] } } })).toBe(4);
  });
});

describe("applying a playbook", () => {
  it("previews, then creates everything as drafts or switched off with the placeholders filled", async () => {
    const s = await setup();
    const pb = await saved(s);
    const vars = { client_name: "Gupta Bakers", city: "Indore", website_url: "https://guptabakers.in", monthly_budget: 60000, offer: "20% off" };

    const preview = await s.api.post(`${s.base}/${pb.id}/preview`).send({ workspaceId: s.target.id, variables: vars });
    expect(preview.status).toBe(200);
    expect(preview.body.errors).toEqual({});
    expect(preview.body.items.every((i: { action: string }) => ["create", "replace", "skip", "unavailable"].includes(i.action))).toBe(true);
    // The target has no Conversions API set up, so the mapping can't be copied.
    expect(preview.body.items.find((i: { key: string }) => i.key === "conversions:META")).toMatchObject({ action: "unavailable" });
    // Nothing is written by a preview.
    expect(await prisma.campaignDraft.count({ where: { workspaceId: s.target.id } })).toBe(0);

    const missing = await s.api.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id, variables: { ...vars, offer: "" } });
    expect(missing.status).toBe(422);

    const res = await s.api.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id, variables: vars });
    expect(res.status).toBe(201);
    expect(res.body.created.length).toBe(7);

    const draft = await prisma.campaignDraft.findFirstOrThrow({ where: { workspaceId: s.target.id } });
    const payload = draft.payload as unknown as BuilderDraft;
    expect(draft.status).toBe("DRAFT");
    expect(draft.name).toBe("Gupta Bakers Diwali");
    expect(payload.adAccountId).toBe(s.targetAccount.id);
    expect(payload.campaign.name).toBe("Gupta Bakers – Diwali – Indore");
    expect(payload.adGroups[0]!.values.budget).toBe(1000);
    expect(payload.adGroups[0]!.ads[0]!.values.primaryText).toBe("Order Diwali sweets from Gupta Bakers in Indore. Visit https://guptabakers.in");

    const rule = await prisma.rule.findFirstOrThrow({ where: { workspaceId: s.target.id } });
    expect(rule).toMatchObject({ name: "Pause expensive leads", isActive: false, requireApproval: true });
    const settings = await prisma.leadSettings.findUniqueOrThrow({ where: { workspaceId: s.target.id } });
    expect(settings).toMatchObject({ routingEnabled: false, slaEnabled: false, emailAutoReply: false, slaMinutes: [5, 30], emailSubject: "Thanks from Gupta Bakers", emailBody: "Hi {{name}}, Gupta Bakers will call you." });
    const routing = await prisma.leadRoutingRule.findFirstOrThrow({ where: { workspaceId: s.target.id } });
    expect(routing).toMatchObject({ name: "Indore leads", enabled: false, userIds: [s.owner.id] });
    const page = await prisma.landingPage.findFirstOrThrow({ where: { workspaceId: s.target.id } });
    expect(page).toMatchObject({ slug: "diwali-offer", title: "Diwali offer – Gupta Bakers", status: "draft", published: null });
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: s.target.id } });
    expect(ws).toMatchObject({ anomalySpikeRatio: 3, anomalyDeadDays: 5, digestDaily: false });
    // The agency already has a template with that name: skipped by default.
    expect(await prisma.onboardingTemplate.count({ where: { orgId: s.org.id, name: "Sweets shops" } })).toBe(1);
    const updates = await prisma.clientUpdateSettings.findUniqueOrThrow({ where: { workspaceId: s.target.id } });
    expect(updates).toMatchObject({ enabled: false, frequency: "monthly", language: "en", contacts: [] });

    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "playbook.applied" } });
    expect(log).toMatchObject({ workspaceId: s.target.id, entityId: pb.id, entityName: "Sweet shop festive v1" });
    const detail = await s.api.get(`${s.base}/${pb.id}`);
    expect(detail.body.timesApplied).toBe(1);
    expect(detail.body.applications[0]).toMatchObject({ workspace: "Gupta Bakers", version: 1 });

    // The library says where it was applied: here, but not in another workspace, and nothing without a workspace.
    const inTarget = (await s.api.get(s.base).query({ workspaceId: s.target.id })).body.find((x: { id: string }) => x.id === pb.id);
    expect(inTarget.appliedHere).toBe(true);
    const inSource = (await s.api.get(s.base).query({ workspaceId: s.source.id })).body.find((x: { id: string }) => x.id === pb.id);
    expect(inSource.appliedHere).toBe(false);
    expect((await s.api.get(s.base)).body.find((x: { id: string }) => x.id === pb.id).appliedHere).toBeUndefined();
  });

  it("handles conflicts: skip by default, rename on request, replace for settings", async () => {
    const s = await setup();
    const pb = await saved(s);
    const vars = { client_name: "Gupta Bakers", city: "Indore", offer: "x" };
    expect((await s.api.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id, variables: vars })).status).toBe(201);

    const again = await s.api.post(`${s.base}/${pb.id}/preview`).send({ workspaceId: s.target.id, variables: vars });
    const byKey = Object.fromEntries(again.body.items.map((i: { key: string }) => [i.key, i]));
    expect(byKey["draft:d1"]).toMatchObject({ conflict: true, action: "skip", choices: ["skip", "rename"] });
    expect(byKey["routing:settings"]).toMatchObject({ conflict: true, action: "skip", choices: ["skip", "replace"] });
    expect(byKey["alerts"]).toMatchObject({ action: "skip", reason: "Already the same" });

    const renamed = await s.api.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id, variables: vars, onConflict: "rename", conflicts: { "routing:settings": "replace", clientUpdates: "skip" }, exclude: ["rule:r1"] });
    expect(renamed.status).toBe(201);
    expect((await prisma.campaignDraft.findMany({ where: { workspaceId: s.target.id }, orderBy: { createdAt: "asc" } })).map((d) => d.name)).toEqual(["Gupta Bakers Diwali", "Gupta Bakers Diwali (2)"]);
    expect(await prisma.rule.count({ where: { workspaceId: s.target.id } })).toBe(1);
    expect((await prisma.landingPage.findMany({ where: { workspaceId: s.target.id }, orderBy: { createdAt: "asc" } })).map((p) => p.slug)).toEqual(["diwali-offer", "diwali-offer-2"]);
    expect((await prisma.leadRoutingRule.findMany({ where: { workspaceId: s.target.id }, orderBy: { position: "asc" } })).map((r) => [r.name, r.position])).toEqual([["Indore leads", 0], ["Indore leads (2)", 1]]);

    // Replacing routing settings keeps what the workspace switched on.
    await prisma.leadSettings.update({ where: { workspaceId: s.target.id }, data: { routingEnabled: true } });
    await s.api.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id, variables: vars, conflicts: { "routing:settings": "replace" } });
    expect((await prisma.leadSettings.findUniqueOrThrow({ where: { workspaceId: s.target.id } })).routingEnabled).toBe(true);

    // Everything skipped → nothing to do.
    const none = await s.api.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id, variables: vars, exclude: ["routing:settings"] });
    expect(none.status).toBe(400);
  });

  it("applies a built-in starter: drafts need the platform's ad account, the rest is created", async () => {
    const s = await setup();
    const list = await s.api.get(s.base);
    const starter = list.body.find((p: { id: string }) => p.id === "builtin:local-lead-gen");
    expect(starter).toMatchObject({ builtIn: true, latestVersion: 1 });
    const preview = await s.api.post(`${s.base}/builtin:local-lead-gen/preview`).send({ workspaceId: s.target.id, variables: { service: "Cakes", city: "Indore", monthly_budget: 30000 } });
    const items = Object.fromEntries(preview.body.items.map((i: { key: string }) => [i.key, i]));
    expect(items["draft:d1"]).toMatchObject({ action: "create", state: expect.stringContaining("Draft on") });
    expect(items["draft:d2"]).toMatchObject({ action: "unavailable", reason: "Connect a Google Ads ad account to this workspace first." });
    expect(preview.body.values.client_name).toBe("Gupta Bakers");
    const res = await s.api.post(`${s.base}/builtin:local-lead-gen/apply`).send({ workspaceId: s.target.id, variables: { service: "Cakes", city: "Indore", monthly_budget: 30000 } });
    expect(res.status).toBe(201);
    const draft = await prisma.campaignDraft.findFirstOrThrow({ where: { workspaceId: s.target.id } });
    expect(draft.name).toBe("Gupta Bakers – Leads – Meta");
    expect(JSON.stringify(draft.payload)).toContain('"budget":400');
    expect(await prisma.rule.count({ where: { workspaceId: s.target.id, isActive: false } })).toBe(3);
    expect((await prisma.landingPage.findFirstOrThrow({ where: { workspaceId: s.target.id } })).title).toBe("Cakes in Indore – Gupta Bakers");

    // Built-ins can't be edited, but can be copied into the library.
    expect((await s.api.patch(`${s.base}/builtin:local-lead-gen`).send({ name: "Mine" })).status).toBe(400);
    const copy = await s.api.post(`${s.base}/builtin:local-lead-gen/copy`).send({});
    expect(copy.status).toBe(201);
    expect(copy.body).toMatchObject({ builtIn: false, name: "Local lead gen – Meta + Google", latestVersion: 1 });
  });

  it("leaves rules out on a plan without automation rules", async () => {
    const s = await setup();
    const pb = await saved(s);
    await prisma.organization.update({ where: { id: s.org.id }, data: { plan: "STARTER" } });
    const preview = await s.api.post(`${s.base}/${pb.id}/preview`).send({ workspaceId: s.target.id, variables: { offer: "x" } });
    expect(preview.body.items.find((i: { key: string }) => i.key === "rule:r1")).toMatchObject({ action: "unavailable", reason: "Your plan doesn't include automation rules." });
  });
});

describe("permissions", () => {
  it("is for owners and admins of the organization only", async () => {
    const s = await setup();
    const pb = await saved(s);
    const manager = await createUser({ name: "Manny" });
    await addMember(s.org.id, manager, "MANAGER", [s.source.id, s.target.id]);
    const m = await as(manager);
    expect((await m.get(s.base)).status).toBe(403);
    expect((await m.post(`${s.base}/${pb.id}/apply`).send({ workspaceId: s.target.id })).status).toBe(403);
    const admin = await createUser({ name: "Ada" });
    await addMember(s.org.id, admin, "ADMIN");
    expect((await (await as(admin)).get(s.base)).status).toBe(200);
    // Another organization's workspace can't be a source or a target.
    const stranger = await createUser({ name: "Stranger" });
    const other = await createOrg(stranger);
    expect((await s.api.post(`${s.base}/${pb.id}/preview`).send({ workspaceId: other.workspace.id })).status).toBe(404);
    expect((await (await as(stranger)).get(`/api/orgs/${s.org.id}/playbooks`)).status).toBe(404);
  });
});
