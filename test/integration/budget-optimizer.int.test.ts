/**
 * Budget optimizer: settings and access, the daily plan from spend and Lead ROI results, moves going
 * through the ask-first approval flow (single and all at once), auto-apply, the guardrails (learning
 * phase, exclusions, data minimums), and the before/after report a week after applying.
 */
import { runBudgetOptimizer, runDueOptimizers } from "@ashniva/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const DAY = 86_400_000;
const isoDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
/** Lenient data minimums so a small sample can be judged; no learning window unless a test sets one. */
const SETTINGS = { goal: "qualified", lookbackDays: 28, maxChangePct: 20, minSpend: 1000, minResults: 5, minDays: 7, learningDays: 0 };

async function setup(opts: { plan?: "STARTER" | "AGENCY" } = {}) {
  const owner = await createUser();
  const made = await createOrg(owner, { plan: opts.plan ?? "AGENCY" });
  await prisma.workspace.update({ where: { id: made.workspace.id }, data: { timezone: "UTC", currency: "INR" } });
  const { connection, adAccount } = await createConnection(made.org.id, { platform: "META", workspaceId: made.workspace.id });
  const base = `/api/workspaces/${made.workspace.id}`;
  let n = 0;
  /** A running campaign with ₹1,000/day and 28 days of history: spend 800/1,000/1,200 and `perThousand` qualified leads per ₹1,000. */
  const campaign = async (name: string, perThousand: number, extra: Record<string, unknown> = {}) => {
    const c = await prisma.campaign.create({ data: { adAccountId: adAccount.id, platform: "META", externalId: `c-${name}`, name, status: "ACTIVE", dailyBudget: 1000, raw: { daily_budget: "1000" }, ...extra } });
    const leads: Parameters<typeof prisma.lead.createMany>[0]["data"] = [];
    for (let age = 1; age <= 28; age++) {
      const spend = [800, 1000, 1200][age % 3]!;
      const day = isoDaysAgo(age);
      await prisma.metricDaily.create({ data: { date: new Date(`${day}T00:00:00Z`), level: "CAMPAIGN", entityId: c.id, adAccountId: adAccount.id, campaignId: c.id, platform: "META", spend } });
      const count = Math.round((spend / 1000) * perThousand);
      for (let i = 0; i < count; i++) {
        (leads as object[]).push({ orgId: made.org.id, workspaceId: made.workspace.id, connectionId: connection.id, platform: "META", externalId: `L${n++}`, fields: {}, createdTime: new Date(`${day}T10:00:00Z`), status: "QUALIFIED", campaignId: c.id, campaignName: name });
      }
    }
    await prisma.lead.createMany({ data: leads });
    return c;
  };
  const api = await as(owner);
  const create = async (body: Record<string, unknown> = {}) => {
    const res = await api.post(`${base}/budget-optimizers`).send({ name: "Daily rebalance", settings: SETTINGS, ...body });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };
  return { owner, ...made, connection, adAccount, base, api, campaign, create };
}

const budgetOf = async (id: string) => Number((await prisma.campaign.findUniqueOrThrow({ where: { id } })).dailyBudget);

describe("budget optimizer settings", () => {
  it("creates, validates, lists, updates and deletes, with an audit trail", async () => {
    const s = await setup();
    expect((await s.api.post(`${s.base}/budget-optimizers`).send({ name: "x", settings: SETTINGS })).status).toBe(422);
    expect((await s.api.post(`${s.base}/budget-optimizers`).send({ name: "Capped", settings: { ...SETTINGS, totalMode: "capped" } })).status).toBe(422);
    expect((await s.api.post(`${s.base}/budget-optimizers`).send({ name: "Bad pick", settings: { ...SETTINGS, excludedCampaignIds: ["nope"] } })).status).toBe(400);

    const o = await s.create();
    const list = await s.api.get(`${s.base}/budget-optimizers`);
    expect(list.status).toBe(200);
    expect(list.body[0]).toMatchObject({ name: "Daily rebalance", isActive: true, autoApply: false, settings: { goal: "qualified", maxChangePct: 20, totalMode: "fixed" }, latest: null });
    expect(list.body[0].nextRunAt).toBeTruthy();

    const put = await s.api.put(`${s.base}/budget-optimizers/${o.id}`).send({ name: "Rebalance", autoApply: true, settings: { ...SETTINGS, maxChangePct: 10 } });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ name: "Rebalance", autoApply: true, settings: { maxChangePct: 10 } });
    const updated = await prisma.auditLog.findFirstOrThrow({ where: { action: "budget_optimizer.updated" } });
    expect(updated.changes).toMatchObject({ autoApply: { from: false, to: true } });

    expect((await s.api.delete(`${s.base}/budget-optimizers/${o.id}`)).status).toBe(204);
    expect(await prisma.budgetOptimizer.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: { in: ["budget_optimizer.created", "budget_optimizer.deleted"] } } })).toBe(2);
  });

  it("lets analysts look but not change, and needs the automation plan", async () => {
    const s = await setup();
    const o = await s.create();
    const analyst = await createUser();
    await addMember(s.org.id, analyst, "ANALYST", [s.workspace.id]);
    const a = await as(analyst);
    expect((await a.get(`${s.base}/budget-optimizers/${o.id}`)).status).toBe(200);
    expect((await a.post(`${s.base}/budget-optimizers/${o.id}/run`)).status).toBe(403);
    expect((await a.post(`${s.base}/budget-optimizers`).send({ name: "Mine", settings: SETTINGS })).status).toBe(403);

    const starter = await setup({ plan: "STARTER" });
    const res = await starter.api.post(`${starter.base}/budget-optimizers`).send({ name: "Daily rebalance", settings: SETTINGS });
    expect(res.status).toBe(402);
    expect(JSON.stringify(res.body)).toMatch(/plan and above/);
  });
});

describe("daily plan through the approval flow", () => {
  it("moves budget from the weak campaign to the strong one and waits for approval", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 10);
    const weak = await s.campaign("Weak", 1);
    const o = await s.create();

    const run = await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`);
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ status: "PENDING", mode: "ask", goal: "qualified", totalBefore: 2000, totalAfter: 2000 });
    expect(run.body.expectedAfter).toBeGreaterThan(run.body.expectedBefore);
    // Cuts first, each limited to 20% a day.
    expect(run.body.moves.map((m: { campaignName: string; from: number; to: number; changePct: number; status: string }) => [m.campaignName, m.from, m.to, m.changePct, m.status])).toEqual([
      ["Weak", 1000, 800, -20, "pending"],
      ["Good", 1000, 1200, 20, "pending"],
    ]);
    expect(run.body.campaigns.find((c: { id: string }) => c.id === weak.id).why).toMatch(/Less budget/);
    // Nothing changed on the platform yet.
    expect(await budgetOf(good.id)).toBe(1000);

    // The moves are ordinary "ask first" suggestions, listed with the rules' ones.
    const waiting = await s.api.get(`${s.base}/rule-suggestions`);
    expect(waiting.body).toHaveLength(2);
    expect(waiting.body[0]).toMatchObject({ ruleId: null, proposalId: run.body.id, ruleName: "Budget optimizer: Daily rebalance" });
    // One balanced pair: the ₹200 cut and the ₹200 increase it funds, by exact amount.
    expect(waiting.body.find((w: { campaignId: string }) => w.campaignId === good.id).actions).toEqual([{ type: "INCREASE_BUDGET", amount: 200 }]);
    expect(waiting.body.find((w: { campaignId: string }) => w.campaignId === weak.id).actions).toEqual([{ type: "DECREASE_BUDGET", amount: 200 }]);
    expect(new Set(waiting.body.map((w: { pairKey: string }) => w.pairKey)).size).toBe(1);
    expect(run.body.pairs).toEqual([
      expect.objectContaining({ amount: 200, status: "pending", from: expect.objectContaining({ campaignId: weak.id, amount: 200, currency: "INR" }), to: expect.objectContaining({ campaignId: good.id, amount: 200 }) }),
    ]);
    expect(await prisma.notification.count({ where: { type: "budget_optimizer" } })).toBeGreaterThan(0);

    // Approving one half approves its pair: the total stays at 2,000.
    const single = waiting.body.find((w: { campaignId: string }) => w.campaignId === weak.id);
    expect((await s.api.post(`${s.base}/rule-suggestions/${single.id}/approve`)).status).toBe(200);
    expect(await budgetOf(weak.id)).toBe(800);
    expect(await budgetOf(good.id)).toBe(1200);
    const done = await s.api.get(`${s.base}/budget-optimizers/${o.id}`);
    expect(done.body.proposals[0].status).toBe("APPLIED");
    expect(done.body.proposals[0].pairs[0].status).toBe("applied");
    expect(done.body.proposals[0].appliedAt).toBeTruthy();
    expect(Date.parse(done.body.proposals[0].reportDueAt) - Date.parse(done.body.proposals[0].appliedAt)).toBeGreaterThan(6.9 * DAY);
    expect(await budgetOf(weak.id) + (await budgetOf(good.id))).toBe(2000);
    expect((await s.api.post(`${s.base}/rule-suggestions/${single.id}/approve`)).status).toBe(400);

    // Every change is in the activity log with where it came from.
    const changes = await prisma.auditLog.findMany({ where: { action: "campaign.budget_changed" }, orderBy: { createdAt: "asc" } });
    expect(changes.map((c) => c.changes)).toEqual([
      expect.objectContaining({ dailyBudget: { from: 1000, to: 800 }, via: { from: null, to: "Budget optimizer: Daily rebalance (approved)" } }),
      expect.objectContaining({ dailyBudget: { from: 1000, to: 1200 } }),
    ]);
    expect(await prisma.auditLog.count({ where: { action: "budget_optimizer.proposed" } })).toBe(1);
    expect((await s.api.post(`${s.base}/budget-proposals/${run.body.id}/approve-all`)).status).toBe(400);
  });

  it("approving only some pairs of a bigger plan never changes the total, and approve-all applies the rest", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 10);
    const fine = await s.campaign("Fine", 6);
    const weak = await s.campaign("Weak", 1, { dailyBudget: 1500, raw: { daily_budget: "1500" } });
    const poor = await s.campaign("Nice", 8);
    const all = [good, fine, weak, poor];
    const total = async () => (await Promise.all(all.map((c) => budgetOf(c.id)))).reduce((a, b) => a + b, 0);
    const o = await s.create();
    const run = (await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`)).body;
    // Weak −300 and Fine −100 fund Good +200 and Nice +200: three pairs, Weak's cut split over two of them.
    expect(run.pairs.length).toBe(3);
    // Every pair is balanced: what leaves one campaign arrives in the other.
    for (const p of run.pairs) {
      expect(p.from).toBeTruthy();
      expect(p.to).toBeTruthy();
      expect(p.from.amount).toBe(p.to.amount);
    }
    // Each campaign's sides add up to its planned change.
    for (const m of run.moves) {
      const sum = run.pairs.reduce((acc: number, p: { from: { campaignId: string; amount: number }; to: { campaignId: string; amount: number } }) => acc + (p.to.campaignId === m.campaignId ? p.to.amount : 0) - (p.from.campaignId === m.campaignId ? p.from.amount : 0), 0);
      expect(Math.round(sum * 100) / 100).toBe(Math.round((m.to - m.from) * 100) / 100);
    }

    // Approve one pair only, dismiss another.
    expect((await s.api.post(`${s.base}/rule-suggestions/${run.pairs[0].to.suggestionId}/approve`)).status).toBe(200);
    expect(await total()).toBe(4500);
    expect((await s.api.post(`${s.base}/rule-suggestions/${run.pairs[1].from.suggestionId}/dismiss`)).status).toBe(204);
    const mid = (await s.api.get(`${s.base}/budget-optimizers/${o.id}`)).body.proposals[0];
    expect(mid.pairs.map((p: { status: string }) => p.status).slice(0, 2)).toEqual(["applied", "dismissed"]);
    expect(await prisma.ruleSuggestion.count({ where: { pairKey: run.pairs[1].key, status: "DISMISSED" } })).toBe(2);

    const rest = await s.api.post(`${s.base}/budget-proposals/${run.id}/approve-all`);
    expect(rest.body.errors).toEqual([]);
    expect(rest.body.proposal.pairs.map((p: { status: string }) => p.status)).toEqual(["applied", "dismissed", "applied"]);
    expect(rest.body.proposal.status).toBe("PARTIAL");
    expect(await total()).toBe(4500);
  });

  it("if the increase of a pair fails, its cut is undone and both halves are marked failed", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 10);
    const weak = await s.campaign("Weak", 1);
    const o = await s.create();
    const run = (await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`)).body;
    const { DemoConnector } = await import("@ashniva/connectors");
    const real = DemoConnector.prototype.setCampaignDailyBudget;
    vi.spyOn(DemoConnector.prototype, "setCampaignDailyBudget").mockImplementation(async function (this: InstanceType<typeof DemoConnector>, ...args: Parameters<typeof real>) {
      if (args[2].externalId === "c-Good") throw new Error("Meta refused the budget.");
      return real.apply(this, args);
    });
    const res = await s.api.post(`${s.base}/rule-suggestions/${run.pairs[0].from.suggestionId}/approve`);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/Meta refused the budget\. Nothing in this budget move was changed/);
    expect(await budgetOf(weak.id)).toBe(1000);
    expect(await budgetOf(good.id)).toBe(1000);
    const legs = await prisma.ruleSuggestion.findMany({ where: { pairKey: run.pairs[0].key } });
    expect(legs.map((l) => l.status)).toEqual(["FAILED", "FAILED"]);
    expect(legs.find((l) => l.campaignId === weak.id)!.error).toMatch(/Undone because “Good” failed/);
  });

  it("dismisses a whole proposal, and a new day's plan replaces one still waiting", async () => {
    const s = await setup();
    await s.campaign("Good", 10);
    await s.campaign("Weak", 1);
    const o = await s.create();
    const first = (await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`)).body;
    const second = (await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`)).body;
    const old = await s.api.get(`${s.base}/budget-optimizers/${o.id}`);
    expect(old.body.proposals.find((p: { id: string }) => p.id === first.id).status).toBe("EXPIRED");
    expect((await s.api.get(`${s.base}/rule-suggestions`)).body).toHaveLength(2);

    const dismissed = await s.api.post(`${s.base}/budget-proposals/${second.id}/dismiss-all`);
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.status).toBe("DISMISSED");
    expect((await s.api.get(`${s.base}/rule-suggestions`)).body).toHaveLength(0);
  });

  it("changing the settings withdraws waiting moves", async () => {
    const s = await setup();
    await s.campaign("Good", 10);
    await s.campaign("Weak", 1);
    const o = await s.create();
    await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`);
    await s.api.put(`${s.base}/budget-optimizers/${o.id}`).send({ name: "Daily rebalance", settings: { ...SETTINGS, maxChangePct: 5 } });
    expect((await s.api.get(`${s.base}/rule-suggestions`)).body).toHaveLength(0);
  });

  it("applies straight away with auto-apply on", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 10);
    const weak = await s.campaign("Weak", 1);
    const o = await s.create({ autoApply: true });
    const run = await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`);
    expect(run.body).toMatchObject({ status: "APPLIED", mode: "auto" });
    expect(run.body.moves.every((m: { status: string }) => m.status === "applied")).toBe(true);
    expect(await budgetOf(good.id)).toBe(1200);
    expect(await budgetOf(weak.id)).toBe(800);
    expect(await prisma.ruleSuggestion.count()).toBe(0);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "campaign.budget_changed", entityId: good.id } });
    expect(audit.changes).toMatchObject({ via: { to: "Budget optimizer: Daily rebalance (auto)" } });
  });
});

describe("guardrails", () => {
  it("leaves out learning, excluded, other-platform and thin campaigns", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 10);
    const weak = await s.campaign("Weak", 1);
    const learning = await s.campaign("Learning", 10);
    const thin = await s.campaign("Thin", 0.1);
    const excluded = await s.campaign("Excluded", 0.5);
    const google = await createConnection(s.org.id, { platform: "GOOGLE", workspaceId: s.workspace.id });
    const other = await prisma.campaign.create({ data: { adAccountId: google.adAccount.id, platform: "GOOGLE", externalId: "g1", name: "Google search", status: "ACTIVE", dailyBudget: 500 } });
    // Learning: a person changed its budget two days ago.
    await prisma.auditLog.create({ data: { orgId: s.org.id, workspaceId: s.workspace.id, action: "campaign.budget_changed", entityType: "campaign", entityId: learning.id, createdAt: new Date(Date.now() - 2 * DAY) } });
    const o = await s.create({ settings: { ...SETTINGS, learningDays: 3, excludedCampaignIds: [excluded.id], platforms: ["META"] } });
    const run = await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`);
    const verdict = Object.fromEntries(run.body.campaigns.map((c: { id: string; verdict: string }) => [c.id, c.verdict]));
    expect(verdict).toMatchObject({ [good.id]: "move", [weak.id]: "move", [learning.id]: "learning", [thin.id]: "not_enough_data", [excluded.id]: "excluded", [other.id]: "platform_excluded" });
    expect(run.body.moves.map((m: { campaignId: string }) => m.campaignId).sort()).toEqual([good.id, weak.id].sort());
    expect(await budgetOf(learning.id)).toBe(1000);
  });

  it("does nothing with too little data, and never cuts below the minimum budget", async () => {
    const s = await setup();
    await s.campaign("Only", 10);
    const o = await s.create();
    const run = await s.api.post(`${s.base}/budget-optimizers/${o.id}/run`);
    expect(run.body).toMatchObject({ status: "NO_CHANGE", moves: [] });

    const good = await s.campaign("Good", 10);
    const weak = await s.campaign("Weak", 1);
    const o2 = await s.create({ name: "Floor", settings: { ...SETTINGS, minBudget: 950 } });
    const floor = await s.api.post(`${s.base}/budget-optimizers/${o2.id}/run`);
    const to = Object.fromEntries(floor.body.moves.map((m: { campaignId: string; to: number }) => [m.campaignId, m.to]));
    expect(to[weak.id]).toBe(950);
    expect(to[good.id]).toBeLessThanOrEqual(1100);
  });
});

describe("daily runs and the before/after report", () => {
  it("runs when due and writes the report a week after applying", async () => {
    const s = await setup();
    const good = await s.campaign("Good", 10);
    await s.campaign("Weak", 1);
    const o = await s.create({ autoApply: true });
    await prisma.budgetOptimizer.update({ where: { id: o.id }, data: { nextRunAt: new Date(Date.now() - 60_000) } });
    const tick = await runDueOptimizers(new Date());
    expect(tick).toMatchObject({ ran: 1, failed: 0 });
    const proposal = await prisma.budgetProposal.findFirstOrThrow({ where: { optimizerId: o.id } });
    expect(proposal.status).toBe("APPLIED");
    expect((await prisma.budgetOptimizer.findUniqueOrThrow({ where: { id: o.id } })).nextRunAt!.getTime()).toBeGreaterThan(Date.now());

    // Pretend it was applied 10 days ago: the week before and the week after both have data.
    await prisma.budgetProposal.update({ where: { id: proposal.id }, data: { appliedAt: new Date(Date.now() - 10 * DAY), reportDueAt: new Date(Date.now() - 3 * DAY) } });
    expect((await runDueOptimizers(new Date())).reported).toBe(1);
    const detail = await s.api.get(`${s.base}/budget-optimizers/${o.id}`);
    const report = detail.body.proposals[0].report;
    expect(report).toMatchObject({ days: 7, currency: "INR", goal: "qualified" });
    expect(report.rows.map((r: { campaignId: string }) => r.campaignId)).toContain(good.id);
    expect(report.total.before.spend).toBeGreaterThan(0);
    expect(report.total.after.results).toBeGreaterThan(0);
    expect(report.verdict).toMatch(/cost per qualified lead went from/);
    // Written once.
    expect((await runDueOptimizers(new Date())).reported).toBe(0);
  });

  it("refuses to run for a locked organization", async () => {
    const s = await setup();
    const o = await s.create();
    await prisma.organization.update({ where: { id: s.org.id }, data: { subscriptionStatus: "EXPIRED" } });
    await expect(runBudgetOptimizer(o.id)).rejects.toThrow(/read-only/);
  });
});
