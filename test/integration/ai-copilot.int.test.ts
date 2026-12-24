/**
 * The AI copilot: every read tool stays inside its workspace and respects permissions, lead contact
 * details never reach the model, answers carry a chart and checked suggestions, suggestions only become
 * "ask first" approvals, chats are private, and plan / tokens / rate limits hold. The model is always a stub.
 */
import {
  COPILOT_RULE_NAME,
  copilotContext,
  runCopilotTool,
  setCopilotAi,
  type AiJsonCall,
  type CopilotContext,
  copilotStepSchema,
} from "@ashniva/core";
import { prisma, type Ad, type Campaign } from "@ashniva/db";
import { COPILOT_QUESTIONS_PER_DAY, COPILOT_TOOLS, PLANS, type CopilotToolName } from "@ashniva/shared";
import { demoEntityStatus } from "@ashniva/connectors";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

type Step = z.infer<typeof copilotStepSchema>;
const step = (p: Partial<Step>): Step => ({ toolCalls: [], answer: "", highlights: [], chartFrom: "", actions: [], ...p });

/** A model that answers with the given steps in order and keeps every prompt it saw. */
function scripted(steps: Step[]) {
  const prompts: string[] = [];
  const queue = [...steps];
  const fn = vi.fn(async (opts: { system: string; prompt: string }) => {
    prompts.push(`${opts.system}\n${opts.prompt}`);
    return { data: queue.shift() ?? step({ answer: "Done." }), model: "stub-model", inputTokens: 500, outputTokens: 100 };
  });
  setCopilotAi(fn as unknown as AiJsonCall);
  return { fn, prompts };
}

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
const at = (ago: number) => new Date(`${day(ago)}T10:00:00Z`);

interface World {
  a: { orgId: string; workspaceId: string; owner: { id: string }; manager: { id: string }; analyst: { id: string }; client: { id: string }; c1: Campaign; c2: Campaign; c3: Campaign; ad1: Ad; siteId: string };
  b: { orgId: string; workspaceId: string; owner: { id: string }; campaign: Campaign; siteId: string; adId: string };
}
let w: World;

async function campaignWithAd(adAccountId: string, name: string, budget: number | null) {
  const c = await prisma.campaign.create({ data: { adAccountId, platform: "META", externalId: `c-${name}-${Math.random()}`, name, status: "ACTIVE", dailyBudget: budget } });
  const g = await prisma.adGroup.create({ data: { adAccountId, campaignId: c.id, externalId: `g-${Math.random()}`, name: `${name} set`, status: "ACTIVE" } });
  const ad = await prisma.ad.create({ data: { adAccountId, campaignId: c.id, adGroupId: g.id, externalId: `a-${Math.random()}`, name: `${name} ad`, status: "ACTIVE", headline: `${name} headline` } });
  return { c, ad };
}

async function metric(adAccountId: string, c: Campaign, ad: Ad | null, ago: number, m: { spend: number; impressions: number; clicks: number; conversions?: number }) {
  const base = { date: new Date(`${day(ago)}T00:00:00Z`), adAccountId, campaignId: c.id, platform: "META" as const, spend: m.spend, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions ?? 0 };
  await prisma.metricDaily.create({ data: { ...base, level: "CAMPAIGN", entityId: c.id } });
  if (ad) await prisma.metricDaily.create({ data: { ...base, level: "AD", entityId: ad.id } });
}

async function seed(): Promise<World> {
  // ── Workspace A ──
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  const [manager, analyst, client] = await Promise.all([createUser(), createUser(), createUser()]);
  await addMember(org.id, manager, "MANAGER", [workspace.id]);
  await addMember(org.id, analyst, "ANALYST", [workspace.id]);
  await addMember(org.id, client, "CLIENT", [workspace.id]);
  const { adAccount } = await createConnection(org.id, { workspaceId: workspace.id, platform: "META" });
  const one = await campaignWithAd(adAccount.id, "Meta Leads A", 1000);
  const two = await campaignWithAd(adAccount.id, "Meta Leads B", 500);
  const three = await campaignWithAd(adAccount.id, "Meta Leads Budgetless", null);
  // This week: same spend, CTR halved and fewer leads than last week, so CPL rose.
  for (let ago = 0; ago < 7; ago++) await metric(adAccount.id, one.c, one.ad, ago, { spend: 1000, impressions: 10_000, clicks: 100 });
  for (let ago = 7; ago < 14; ago++) await metric(adAccount.id, one.c, one.ad, ago, { spend: 1000, impressions: 10_000, clicks: 200 });
  for (let ago = 0; ago < 7; ago++) await metric(adAccount.id, two.c, two.ad, ago, { spend: 200, impressions: 4000, clicks: 80 });
  const lead = (ago: number, extra: Record<string, unknown> = {}) =>
    prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, platform: "META", externalId: `l-${Math.random()}`, campaignId: one.c.id, campaignName: one.c.name, adId: one.ad.id, fields: { budget: ["50k"] }, createdTime: at(ago), ...extra } });
  for (const ago of [8, 9, 10, 11, 12, 13, 13]) await lead(ago);
  await lead(1, { name: "Priya Secretname", email: "priya.secret@example.com", phone: "+919812345678", status: "QUALIFIED", value: 25_000 });
  for (const ago of [2, 3, 4]) await lead(ago);
  const site = await prisma.siteProperty.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Acme", domain: "acme.example", publicKey: `pk_a_${Math.random()}` } });
  await prisma.siteEvent.createMany({
    data: [
      ...[1, 2, 3].map((i) => ({ propertyId: site.id, visitorId: `v${i}`, sessionId: `s${i}`, type: "pageview", path: "/contact", createdAt: at(1) })),
      { propertyId: site.id, visitorId: "v1", sessionId: "s1", type: "event", name: "form_start", path: "/contact", props: { form: "Enquiry" }, createdAt: at(1) },
      { propertyId: site.id, visitorId: "v1", sessionId: "s1", type: "event", name: "rage_click", path: "/contact", props: { sel: "button.submit" }, createdAt: at(1) },
    ],
  });
  const dest = await prisma.conversionDestination.create({ data: { orgId: org.id, workspaceId: workspace.id, platform: "META", datasetId: "ds-a", datasetName: "Acme dataset", mappings: {}, enabled: true } });
  await prisma.conversionEvent.create({ data: { destinationId: dest.id, workspaceId: workspace.id, stage: "QUALIFIED", eventId: "e1", eventName: "Lead", eventTime: at(1), status: "FAILED", error: "Token expired for admin@acme.example" } });
  await prisma.notification.create({ data: { orgId: org.id, userId: owner.id, workspaceId: workspace.id, type: "anomaly.spike", title: "Spend spike on Meta Leads A" } });
  await prisma.notification.create({ data: { orgId: org.id, userId: manager.id, workspaceId: workspace.id, type: "anomaly.spike", title: "Manager-only alert" } });

  // ── Workspace B, another organization ──
  const ownerB = await createUser();
  const made = await createOrg(ownerB);
  const conB = await createConnection(made.org.id, { workspaceId: made.workspace.id, platform: "META" });
  const zebra = await campaignWithAd(conB.adAccount.id, "Zebra Hidden Campaign", 9999);
  for (let ago = 0; ago < 14; ago++) await metric(conB.adAccount.id, zebra.c, zebra.ad, ago, { spend: 777, impressions: 5000, clicks: ago < 4 ? 10 : 100, conversions: 1 });
  await prisma.lead.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, platform: "META", externalId: "zebra-lead", campaignId: zebra.c.id, campaignName: zebra.c.name, name: "Bobby Leaker", email: "bobby@leak.test", phone: "+15550001111", fields: {}, createdTime: at(1) } });
  const siteB = await prisma.siteProperty.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, name: "Zebra site", domain: "zebra.example", publicKey: `pk_b_${Math.random()}` } });
  await prisma.siteEvent.create({ data: { propertyId: siteB.id, visitorId: "zv", sessionId: "zs", type: "pageview", path: "/zebra-secret", createdAt: at(1) } });
  const destB = await prisma.conversionDestination.create({ data: { orgId: made.org.id, workspaceId: made.workspace.id, platform: "META", datasetId: "ds-b", datasetName: "Zebra dataset", mappings: {}, enabled: true } });
  await prisma.conversionEvent.create({ data: { destinationId: destB.id, workspaceId: made.workspace.id, stage: "NEW", eventId: "eb", eventName: "Lead", eventTime: at(1), status: "FAILED", error: "Zebra failure" } });
  await prisma.notification.create({ data: { orgId: made.org.id, userId: ownerB.id, workspaceId: made.workspace.id, type: "anomaly.spike", title: "Zebra alert" } });
  await prisma.adFatigue.create({ data: { adId: zebra.ad.id, orgId: made.org.id, workspaceId: made.workspace.id, campaignId: zebra.c.id, since: day(3), reason: "Zebra tired", signals: {} } });

  return {
    a: { orgId: org.id, workspaceId: workspace.id, owner, manager, analyst, client, c1: one.c, c2: two.c, c3: three.c, ad1: one.ad, siteId: site.id },
    b: { orgId: made.org.id, workspaceId: made.workspace.id, owner: ownerB, campaign: zebra.c, siteId: siteB.id, adId: zebra.ad.id },
  };
}

const B_SECRETS = ["Zebra", "zebra.example", "zebra-secret", "Bobby", "bobby@leak.test", "5550001111", "ds-b"];
const PII = ["priya.secret", "9812345678", "Secretname", "50k"];

beforeAll(async () => {
  await resetDb();
  w = await seed();
}, 120_000);

afterEach(() => {
  setCopilotAi(null);
  vi.restoreAllMocks();
});

const ctxOf = (userId: string, workspaceId = w.a.workspaceId) => copilotContext({ userId, workspaceId });
const api = (p: string) => `/api/workspaces/${w.a.workspaceId}${p}`;

// ───────── Tools ─────────

describe("copilot tools: tenant isolation for every tool", () => {
  const plainArgs: Record<CopilotToolName, object> = {
    list_campaigns: {},
    ad_metrics: { groupBy: "campaign" },
    leads_breakdown: { by: "campaign" },
    recent_leads: {},
    lead_roi: {},
    site_analytics: {},
    conversions_status: {},
    recent_alerts: {},
    creative_fatigue: {},
    creative_insights: {}, // Creative analytics
    competitor_ads: {}, // Competitor ads
    explain_change: { metric: "cpl" }, // Why a KPI changed
  };

  it("covers every registered tool", () => {
    expect(Object.keys(plainArgs).sort()).toEqual(COPILOT_TOOLS.map((t) => t.name).sort());
  });

  for (const tool of COPILOT_TOOLS.map((t) => t.name)) {
    it(`${tool} returns only workspace A's data`, async () => {
      const ctx = await ctxOf(w.a.owner.id);
      const out = await runCopilotTool(ctx, tool, JSON.stringify(plainArgs[tool]));
      expect(out.ok).toBe(true);
      const text = JSON.stringify(out);
      for (const s of B_SECRETS) expect(text).not.toContain(s);
    });
  }

  it("refuses another workspace's campaign and site ids in every tool that takes one", async () => {
    const ctx = await ctxOf(w.a.owner.id);
    const foreign: [CopilotToolName, object][] = [
      ["ad_metrics", { campaignId: w.b.campaign.id }],
      ["leads_breakdown", { campaignId: w.b.campaign.id }],
      ["recent_leads", { campaignId: w.b.campaign.id }],
      ["creative_fatigue", { campaignId: w.b.campaign.id }],
      ["site_analytics", { siteId: w.b.siteId }],
    ];
    for (const [tool, args] of foreign) {
      const out = await runCopilotTool(ctx, tool, JSON.stringify(args));
      expect(out, tool).toMatchObject({ ok: false });
      expect(JSON.stringify(out)).not.toContain("Zebra");
    }
  });

  it("a member of workspace B can't read A through a context for A", async () => {
    await expect(copilotContext({ userId: w.b.owner.id, workspaceId: w.a.workspaceId })).rejects.toThrow();
  });

  it("recent_alerts shows only the asking person's own alerts", async () => {
    const out = await runCopilotTool(await ctxOf(w.a.owner.id), "recent_alerts", "{}");
    const text = JSON.stringify(out);
    expect(text).toContain("Spend spike on Meta Leads A");
    expect(text).not.toContain("Manager-only alert");
  });
});

describe("copilot tools: permissions and personal data", () => {
  it("recent_leads needs leads:manage: analysts and clients are refused, managers get first names only", async () => {
    for (const u of [w.a.analyst, w.a.client]) {
      const out = await runCopilotTool(await ctxOf(u.id), "recent_leads", "{}");
      expect(out).toMatchObject({ ok: false, error: expect.stringContaining("permission") });
    }
    const out = await runCopilotTool(await ctxOf(w.a.manager.id), "recent_leads", "{}");
    expect(out.ok).toBe(true);
    const text = JSON.stringify(out);
    expect(text).toContain('"firstName":"Priya"');
    for (const s of PII) expect(text).not.toContain(s);
  });

  it("every other tool is open to view-only roles and carries no lead contact details", async () => {
    const ctx = await ctxOf(w.a.client.id);
    for (const t of COPILOT_TOOLS.filter((x) => x.name !== "recent_leads")) {
      const out = await runCopilotTool(ctx, t.name, "{}");
      expect(out.ok, t.name).toBe(true);
      const text = JSON.stringify(out);
      for (const s of PII) expect(text, t.name).not.toContain(s);
    }
  });

  it("scrubs email addresses out of error texts", async () => {
    const out = await runCopilotTool(await ctxOf(w.a.owner.id), "conversions_status", "{}");
    expect(JSON.stringify(out)).toContain("[email]");
    expect(JSON.stringify(out)).not.toContain("admin@acme.example");
  });

  it("answers bad calls with an error instead of throwing", async () => {
    const ctx = await ctxOf(w.a.owner.id);
    expect(await runCopilotTool(ctx, "drop_tables", "{}")).toMatchObject({ ok: false });
    expect(await runCopilotTool(ctx, "ad_metrics", "{not json")).toMatchObject({ ok: false });
    expect(await runCopilotTool(ctx, "ad_metrics", JSON.stringify({ groupBy: "everything" }))).toMatchObject({ ok: false });
    expect(await runCopilotTool(ctx, "ad_metrics", JSON.stringify({ from: "'; DROP TABLE leads; --" }))).toMatchObject({ ok: false });
  });
});

describe("copilot tools: numbers", () => {
  it("ad_metrics by platform shows CPL up against last week, and why (CTR halved)", async () => {
    const out = await runCopilotTool(await ctxOf(w.a.owner.id), "ad_metrics", JSON.stringify({ groupBy: "platform" }));
    expect(out.ok).toBe(true);
    const data = (out as { data: { rows: Record<string, unknown>[] } }).data;
    const meta = data.rows.find((r) => r.key === "META")!;
    // 7 × 1000 + 7 × 200 = 8400 spend; 4 leads this week vs 7 last week (1000 × 7).
    expect(meta).toMatchObject({ spend: 8400, leads: 4, cpl: 2100, previous: expect.objectContaining({ spend: 7000, leads: 7, cpl: 1000 }) });
    expect((meta.change as Record<string, number>).cplPct).toBe(110);
    expect((meta.change as Record<string, number>).ctrPct).toBeLessThan(0);
    expect((out as { chart: unknown }).chart).toMatchObject({ type: "bar", unit: "money", currency: "INR" });
  });

  it("ad_metrics by day gives a line chart for every day of the range", async () => {
    const out = await runCopilotTool(await ctxOf(w.a.owner.id), "ad_metrics", JSON.stringify({ groupBy: "day", from: day(6), to: day(0) }));
    expect((out as { chart: { type: string; x: string[] } }).chart).toMatchObject({ type: "line" });
    expect((out as { chart: { x: string[] } }).chart.x).toHaveLength(7);
  });

  it("lead_roi and leads_breakdown count the qualified lead and its value", async () => {
    const ctx = await ctxOf(w.a.owner.id);
    const roi = await runCopilotTool(ctx, "lead_roi", "{}");
    const c = (roi as { data: { campaigns: { campaignId: string; qualified: number; leads: number }[] } }).data.campaigns.find((x) => x.campaignId === w.a.c1.id)!;
    expect(c).toMatchObject({ leads: 11, qualified: 1 });
    const br = await runCopilotTool(ctx, "leads_breakdown", JSON.stringify({ by: "status", from: day(6) }));
    expect((br as { data: { groups: { key: string; leads: number; value: number }[] } }).data.groups.find((g) => g.key === "QUALIFIED")).toMatchObject({ leads: 1, value: 25_000 });
  });
});

// ───────── The chat through the API ─────────

describe("POST /copilot/ask", () => {
  it("runs tool rounds, answers with highlights, a chart from the data and only valid suggestions, and charges tokens", async () => {
    const { prompts } = scripted([
      step({ toolCalls: [{ tool: "ad_metrics", args: JSON.stringify({ groupBy: "platform" }) }, { tool: "recent_leads", args: "{}" }] }),
      step({
        answer: "Meta's CPL went from ₹1,000 to ₹2,100 this week because the click rate halved.",
        highlights: [{ label: "Meta CPL", value: "₹2,100 (+110%)" }],
        chartFrom: "r1",
        actions: [
          { type: "pause_campaign", campaignId: w.a.c1.id, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "CPL doubled" },
          { type: "pause_campaign", campaignId: w.b.campaign.id, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "foreign" },
          { type: "shift_budget", campaignId: w.a.c1.id, toCampaignId: w.a.c2.id, percent: 20, metric: "", operator: "", value: 0, reason: "B is cheaper" },
        ],
      }),
    ]);
    const balance0 = (await prisma.organization.findUniqueOrThrow({ where: { id: w.a.orgId } })).aiTokenBalance;
    const owner = await as(w.a.owner);
    const res = await owner.post(api("/copilot/ask")).send({ message: "Is hafte Meta ka CPL kyon badha?" });
    expect(res.status).toBe(200);
    expect(res.body.answer.content).toContain("CPL");
    expect(res.body.answer.highlights).toEqual([{ label: "Meta CPL", value: "₹2,100 (+110%)" }]);
    expect(res.body.answer.chart).toMatchObject({ type: "bar", currency: "INR" });
    expect(res.body.answer.toolsUsed.sort()).toEqual(["ad_metrics", "recent_leads"]);
    const actions = res.body.answer.actions as { type: string; campaignId: string; status: string }[];
    expect(actions.map((a) => a.type)).toEqual(["pause_campaign", "shift_budget"]);
    expect(actions.every((a) => a.campaignId === w.a.c1.id && a.status === "proposed")).toBe(true);

    // The second round saw the tool results; no prompt ever carried contact details or B's data.
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("[r1] ad_metrics");
    // Asked in Hinglish, told to answer in English.
    expect(prompts[0]).toContain("Always answer in plain English");
    for (const p of prompts) for (const s of [...PII, ...B_SECRETS]) expect(p).not.toContain(s);

    const ledger = await prisma.aiTokenLedger.findMany({ where: { orgId: w.a.orgId, feature: "copilot.chat" } });
    expect(ledger).toHaveLength(2);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: w.a.orgId } })).aiTokenBalance).toBe(balance0 - 1200);
    // Nothing changed on the campaign by itself.
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: w.a.c1.id } })).status).toBe("ACTIVE");
  });

  it("keeps the chat: a follow-up sends earlier turns, and the chat is private to its owner", async () => {
    scripted([step({ answer: "First answer." })]);
    const owner = await as(w.a.owner);
    const first = await owner.post(api("/copilot/ask")).send({ message: "Leads kitne aaye?" });
    const convId = first.body.conversation.id as string;
    const { prompts } = scripted([step({ answer: "Second answer." })]);
    const second = await owner.post(api("/copilot/ask")).send({ conversationId: convId, message: "Aur last week?" });
    expect(second.status).toBe(200);
    expect(prompts[0]).toContain("Person: Leads kitne aaye?");
    expect(prompts[0]).toContain("You: First answer.");

    const detail = await owner.get(api(`/copilot/conversations/${convId}`));
    expect(detail.body.messages.map((m: { content: string }) => m.content)).toEqual(["Leads kitne aaye?", "First answer.", "Aur last week?", "Second answer."]);
    expect((await owner.get(api("/copilot/conversations"))).body.some((c: { id: string }) => c.id === convId)).toBe(true);

    const manager = await as(w.a.manager);
    expect((await manager.get(api(`/copilot/conversations/${convId}`))).status).toBe(404);
    expect((await manager.get(api("/copilot/conversations"))).body.some((c: { id: string }) => c.id === convId)).toBe(false);
    expect((await manager.post(api("/copilot/ask")).send({ conversationId: convId, message: "hi" })).status).toBe(404);
    expect((await manager.delete(api(`/copilot/conversations/${convId}`))).status).toBe(404);
    const outsider = await as(w.b.owner);
    expect((await outsider.get(api(`/copilot/conversations/${convId}`))).status).toBe(404);

    expect((await owner.delete(api(`/copilot/conversations/${convId}`))).status).toBe(204);
    expect(await prisma.aiMessage.count({ where: { conversationId: convId } })).toBe(0);
  });

  it("gives view-only people no actions and tells the model they can't approve", async () => {
    const { prompts } = scripted([step({ answer: "Pause it.", actions: [{ type: "pause_campaign", campaignId: w.a.c1.id, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "x" }] })]);
    const analyst = await as(w.a.analyst);
    const res = await analyst.post(api("/copilot/ask")).send({ message: "Should I pause Meta Leads A?" });
    expect(res.status).toBe(200);
    expect(res.body.answer.actions).toEqual([]);
    expect(prompts[0]).toContain("can't approve changes");
    expect(prompts[0]).not.toContain("- recent_leads:");
  });

  it("answers with a fallback line when the model never finishes", async () => {
    scripted(Array.from({ length: 4 }, () => step({ toolCalls: [{ tool: "list_campaigns", args: "{}" }] })));
    const res = await (await as(w.a.owner)).post(api("/copilot/ask")).send({ message: "loop forever" });
    expect(res.status).toBe(200);
    expect(res.body.answer.content).toMatch(/couldn't put an answer together/);
  });

  it("validates the question", async () => {
    scripted([]);
    const owner = await as(w.a.owner);
    expect((await owner.post(api("/copilot/ask")).send({ message: "   " })).status).toBe(422);
    expect((await owner.post(api("/copilot/ask")).send({ message: "x".repeat(1001) })).status).toBe(422);
  });
});

describe("suggested actions go through ask-first approval", () => {
  async function answerWith(userId: { id: string }, actions: Step["actions"]) {
    scripted([step({ answer: "Here is what I'd do.", actions })]);
    const res = await (await as(userId)).post(api("/copilot/ask")).send({ message: "What should I change?" });
    return res.body.answer as { id: string; actions: { id: string; type: string }[] };
  }

  it("pause becomes a pending suggestion under the AI Copilot rule; approving it in Automations pauses the campaign", async () => {
    const answer = await answerWith(w.a.owner, [{ type: "pause_campaign", campaignId: w.a.c2.id, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "Weak CTR" }]);
    const owner = await as(w.a.owner);
    const run = await owner.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id });
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ status: "queued", href: `/w/${w.a.workspaceId}/automations` });
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: w.a.c2.id } })).status).toBe("ACTIVE");

    const rule = await prisma.rule.findFirstOrThrow({ where: { workspaceId: w.a.workspaceId, name: COPILOT_RULE_NAME } });
    expect(rule).toMatchObject({ isActive: false, requireApproval: true });
    const list = await owner.get(api("/rule-suggestions"));
    const s = list.body.find((x: { campaignId: string }) => x.campaignId === w.a.c2.id);
    expect(s).toMatchObject({ ruleName: COPILOT_RULE_NAME, actions: [{ type: "PAUSE" }] });

    // Clicking again doesn't queue a second one.
    expect((await owner.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id })).body.status).toBe("queued");
    expect(await prisma.ruleSuggestion.count({ where: { campaignId: w.a.c2.id, status: "PENDING" } })).toBe(1);

    expect((await owner.post(api(`/rule-suggestions/${s.id}/approve`))).status).toBe(200);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: w.a.c2.id } })).status).toBe("PAUSED");
    await prisma.campaign.update({ where: { id: w.a.c2.id }, data: { status: "ACTIVE" } });
  });

  it("a budget shift queues a decrease and a matching increase; an alert becomes a notify-only rule", async () => {
    const answer = await answerWith(w.a.owner, [
      { type: "shift_budget", campaignId: w.a.c1.id, toCampaignId: w.a.c2.id, percent: 20, metric: "", operator: "", value: 0, reason: "B cheaper" },
      { type: "create_alert", campaignId: w.a.c1.id, toCampaignId: "", percent: 0, metric: "cpa", operator: "gt", value: 1500, reason: "Watch CPA" },
      { type: "shift_budget", campaignId: w.a.c1.id, toCampaignId: w.a.c3.id, percent: 20, metric: "", operator: "", value: 0, reason: "no budget there" },
    ]);
    expect(answer.actions.map((a) => a.type)).toEqual(["shift_budget", "create_alert"]);
    const owner = await as(w.a.owner);
    await owner.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id });
    const pending = await prisma.ruleSuggestion.findMany({ where: { workspaceId: w.a.workspaceId, status: "PENDING", campaignId: { in: [w.a.c1.id, w.a.c2.id] } } });
    const down = pending.find((p) => p.campaignId === w.a.c1.id)!;
    const up = pending.find((p) => p.campaignId === w.a.c2.id)!;
    // 20% of 1000 = 200 moves into the 500 budget: one balanced pair, approved together.
    expect(down.actions).toEqual([{ type: "DECREASE_BUDGET", amount: 200 }]);
    expect(up.actions).toEqual([{ type: "INCREASE_BUDGET", amount: 200 }]);
    expect(down.pairKey).toBeTruthy();
    expect(up.pairKey).toBe(down.pairKey);
    expect((await owner.post(api(`/rule-suggestions/${up.id}/approve`))).status).toBe(200);
    expect(Number((await prisma.campaign.findUniqueOrThrow({ where: { id: w.a.c1.id } })).dailyBudget)).toBe(800);
    expect(Number((await prisma.campaign.findUniqueOrThrow({ where: { id: w.a.c2.id } })).dailyBudget)).toBe(700);
    expect(await prisma.ruleSuggestion.count({ where: { pairKey: down.pairKey, status: "APPLIED" } })).toBe(2);
    await prisma.campaign.update({ where: { id: w.a.c1.id }, data: { dailyBudget: 1000 } });
    await prisma.campaign.update({ where: { id: w.a.c2.id }, data: { dailyBudget: 500 } });

    const alert = await owner.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[1]!.id });
    expect(alert.body).toMatchObject({ status: "created" });
    const rule = await prisma.rule.findFirstOrThrow({ where: { id: String(alert.body.href).split("/").pop()! } });
    expect(rule).toMatchObject({ isActive: true, requireApproval: false, actions: [{ type: "NOTIFY", email: true }], conditions: [{ metric: "cpa", operator: "gt", value: 1500 }], scope: { campaignIds: [w.a.c1.id] } });
    const logs = await prisma.auditLog.findMany({ where: { workspaceId: w.a.workspaceId, action: { startsWith: "copilot." } } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });

  it("pause_ad queues an ask-first suggestion for that one ad; approving pauses only the ad", async () => {
    const answer = await answerWith(w.a.owner, [
      { type: "pause_ad", campaignId: w.a.c1.id, adId: w.a.ad1.id, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "CTR fell 50% since launch" },
      { type: "pause_ad", campaignId: w.b.campaign.id, adId: w.b.adId, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "foreign" },
    ]);
    expect(answer.actions).toEqual([expect.objectContaining({ type: "pause_ad", adId: w.a.ad1.id, campaignId: w.a.c1.id, label: `Pause ad “${w.a.ad1.name}”` })]);
    const owner = await as(w.a.owner);
    const run = await owner.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id });
    expect(run.body).toMatchObject({ status: "queued" });
    expect((await prisma.ad.findUniqueOrThrow({ where: { id: w.a.ad1.id } })).status).toBe("ACTIVE");

    const list = await owner.get(api("/rule-suggestions"));
    const s = list.body.find((x: { actions: { type: string }[] }) => x.actions[0]?.type === "PAUSE_AD");
    expect(s).toMatchObject({ campaignId: w.a.c1.id, ruleName: COPILOT_RULE_NAME, actions: [{ type: "PAUSE_AD", entityId: w.a.ad1.id, entityName: w.a.ad1.name }] });
    expect((await owner.post(api(`/rule-suggestions/${s.id}/approve`))).status).toBe(200);
    expect((await prisma.ad.findUniqueOrThrow({ where: { id: w.a.ad1.id } })).status).toBe("PAUSED");
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: w.a.c1.id } })).status).toBe("ACTIVE");
    expect(demoEntityStatus.get(w.a.ad1.externalId)).toBe("PAUSED");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "ad.paused", entityId: w.a.ad1.id } });
    expect(log.changes).toMatchObject({ status: { from: "ACTIVE", to: "PAUSED" }, via: { to: `Rule: ${COPILOT_RULE_NAME} (approved)` } });
    await prisma.ad.update({ where: { id: w.a.ad1.id }, data: { status: "ACTIVE" } });
  });

  it("only the person who asked can act, and only with campaigns:edit", async () => {
    const answer = await answerWith(w.a.owner, [{ type: "pause_campaign", campaignId: w.a.c1.id, toCampaignId: "", percent: 0, metric: "", operator: "", value: 0, reason: "x" }]);
    const manager = await as(w.a.manager);
    expect((await manager.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id })).status).toBe(404);
    const analyst = await as(w.a.analyst);
    expect((await analyst.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id })).status).toBe(403);
    const outsider = await as(w.b.owner);
    expect((await outsider.post(api("/copilot/actions")).send({ messageId: answer.id, actionId: answer.actions[0]!.id })).status).toBe(404);
  });
});

describe("plan, tokens and limits", () => {
  it("status lists the tools each person may use", async () => {
    scripted([]);
    const owner = await (await as(w.a.owner)).get(api("/copilot/status"));
    expect(owner.body).toMatchObject({ canUse: true, canAct: true });
    expect(owner.body.tools.map((t: { name: string }) => t.name)).toContain("recent_leads");
    const client = await (await as(w.a.client)).get(api("/copilot/status"));
    expect(client.body.canAct).toBe(false);
    expect(client.body.tools.map((t: { name: string }) => t.name)).not.toContain("recent_leads");
  });

  it("needs the AI assistant in the plan", async () => {
    scripted([]);
    const before = PLANS.AGENCY.features;
    PLANS.AGENCY.features = before.filter((f) => f !== "ai_assistant");
    try {
      const res = await (await as(w.a.owner)).post(api("/copilot/ask")).send({ message: "hi" });
      expect(res.status).toBe(402);
      expect(res.body.error.code).toBe("FEATURE_LOCKED");
    } finally {
      PLANS.AGENCY.features = before;
    }
  });

  it("refuses when tokens run out, when the org is locked, and when AI isn't set up", async () => {
    scripted([]);
    await prisma.organization.update({ where: { id: w.a.orgId }, data: { aiTokenBalance: 10 } });
    const owner = await as(w.a.owner);
    const broke = await owner.post(api("/copilot/ask")).send({ message: "hi" });
    expect(broke.status).toBe(402);
    expect(broke.body.error.code).toBe("AI_TOKENS_EXHAUSTED");
    await prisma.organization.update({ where: { id: w.a.orgId }, data: { aiTokenBalance: 100_000, subscriptionStatus: "EXPIRED", plan: "TRIAL", trialEndsAt: new Date(Date.now() - 86_400_000) } });
    expect((await owner.post(api("/copilot/ask")).send({ message: "hi" })).status).toBe(402);
    await prisma.organization.update({ where: { id: w.a.orgId }, data: { subscriptionStatus: "ACTIVE", plan: "AGENCY", trialEndsAt: null } });
    setCopilotAi(null);
    // With no AI key it still answers app questions, and notes the ones it can't.
    const help = await owner.post(api("/copilot/ask")).send({ message: "team member kaise add kare" });
    expect(help.body.answer).toMatchObject({ from: "help", content: expect.stringContaining("Settings → Team") });
    const unknown = await owner.post(api("/copilot/ask")).send({ message: "monsoon offer kab chalana chahiye" });
    expect(unknown.body.answer.from).toBe("none");
    expect(unknown.body.answer.content).toMatch(/^I don't know this one yet/);
    expect((await owner.get(api("/copilot/memory"))).body).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "waiting", question: "monsoon offer kab chalana chahiye" })]));
  });

  it("caps questions per person per day", async () => {
    scripted([]);
    const conv = await prisma.aiConversation.create({ data: { orgId: w.a.orgId, workspaceId: w.a.workspaceId, userId: w.a.client.id, title: "busy" } });
    await prisma.aiMessage.createMany({ data: Array.from({ length: COPILOT_QUESTIONS_PER_DAY }, (_, i) => ({ conversationId: conv.id, role: "user", content: `q${i}` })) });
    const res = await (await as(w.a.client)).post(api("/copilot/ask")).send({ message: "one more" });
    expect(res.status).toBe(429);
    expect((await (await as(w.a.client)).get(api("/copilot/status"))).body).toMatchObject({ canUse: false, questionsLeftToday: 0 });
  });

  it("answers a repeated question from memory, with today's numbers and no AI call", async () => {
    const { fn } = scripted([step({ toolCalls: [{ tool: "ad_metrics", args: "{}" }] }), step({ answer: "Here you go." }), step({ answer: "Keep offers short." })]);
    await prisma.agentMemory.deleteMany();
    await prisma.aiMessage.deleteMany();
    const owner = await as(w.a.manager);
    const ask = async (message: string) => {
      const res = await owner.post(api("/copilot/ask")).send({ message });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.answer;
    };
    await ask("Meta spend kitna hai");
    await ask("offer copy tips batao");
    const calls = fn.mock.calls.length;
    const numbers = await ask("meta ka spend kitna hai?");
    expect(numbers).toMatchObject({ from: "memory", highlights: expect.arrayContaining([expect.objectContaining({ label: "Spend" })]) });
    expect((await ask("offer copy tips")).content).toBe("Keep offers short.");
    expect(fn.mock.calls.length).toBe(calls);
    // Another workspace learns nothing from it.
    expect((await (await as(w.b.owner)).get(`/api/workspaces/${w.b.workspaceId}/copilot/memory`)).body).toEqual([]);
    // "Didn't help" forgets it; an analyst may do that for what the AI taught, not for a person's answer.
    const analyst = await as(w.a.analyst);
    // Learned by a manager, so an analyst neither sees it nor gets it.
    expect((await analyst.get(api("/copilot/memory"))).body).toEqual([]);
    await prisma.agentMemory.updateMany({ data: { audience: "ANALYST" } });
    expect((await analyst.delete(api(`/copilot/memory/${numbers.memoryId}`))).status).toBe(204);
    const [kept] = (await owner.get(api("/copilot/memory"))).body;
    expect((await analyst.put(api(`/copilot/memory/${kept.id}`)).send({ answer: "x" })).status).toBe(403);
    await owner.put(api(`/copilot/memory/${kept.id}`)).send({ answer: "Ten words at most." });
    expect((await analyst.delete(api(`/copilot/memory/${kept.id}`))).status).toBe(404);
    expect((await ask("offer copy tips")).content).toBe("Ten words at most.");
  });

  it("doesn't repeat an AI answer saved in Hinglish: the AI answers again, in English", async () => {
    const { fn } = scripted([step({ answer: "Keep offers short." })]);
    await prisma.agentMemory.deleteMany();
    await prisma.aiMessage.deleteMany();
    await prisma.agentMemory.create({ data: { orgId: w.a.orgId, workspaceId: w.a.workspaceId, question: "offer copy tips batao", answer: "Offer chhota rakho kyunki log zyada nahi padhte hain.", source: "AI", audience: "MANAGER" } });
    const owner = await as(w.a.manager);
    const ask = async () => (await owner.post(api("/copilot/ask")).send({ message: "offer copy tips batao" })).body.answer;
    expect((await ask()).content).toBe("Keep offers short.");
    expect(await ask()).toMatchObject({ from: "memory", content: "Keep offers short." });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await prisma.agentMemory.count({ where: { workspaceId: w.a.workspaceId } })).toBe(1);
  });

  it("answers app questions for the person's own role", async () => {
    await prisma.agentMemory.deleteMany();
    await prisma.aiMessage.deleteMany();
    const { fn, prompts } = scripted([step({ answer: "Sure." })]);
    const ask = async (who: { id: string }, message: string) => (await (await as(who)).post(api("/copilot/ask")).send({ message })).body.answer.content as string;
    expect(await ask(w.a.owner, "team member kaise add karu")).toContain("Settings → Team");
    expect(await ask(w.a.analyst, "team member kaise add karu")).toContain("Your role (Analyst) can't do this");
    expect(await ask(w.a.client, "Client billing kya hai")).toContain("role (Client)");
    expect(fn).not.toHaveBeenCalled();
    await ask(w.a.analyst, "monsoon offer ideas batao");
    expect(prompts[0]).toContain("The person's role is Analyst");
    expect(prompts[0]).toMatch(/cannot open: [^\n]*Client billing/);
  });

  it("a context is per person and workspace", async () => {
    const ctx: CopilotContext = await ctxOf(w.a.client.id);
    expect(ctx).toMatchObject({ role: "CLIENT", workspaceId: w.a.workspaceId, currency: "INR", timezone: "UTC" });
  });
});
