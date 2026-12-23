/**
 * Regressions: alerts staying inside workspace access, budget pause re-arming, expiring a trial,
 * plan and role gates, and metrics catching up after a gap between syncs.
 */
import { checkSpendBudgets, connectors, isOrgLocked, notify, syncConnection } from "@ashniva/core";
import type { AdPlatformConnector } from "@ashniva/connectors";
import type { Platform } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser, createWorkspace } from "../helpers/factories";

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("notify", () => {
  it("only reaches people who can open the workspace the alert is about", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const other = await createWorkspace(org.id);
    const assigned = await createUser();
    const outsider = await createUser();
    await addMember(org.id, assigned, "MANAGER", [workspace.id]);
    await addMember(org.id, outsider, "MANAGER", [other.id]);

    await notify({ orgId: org.id, workspaceId: workspace.id, type: "t", title: "t", roles: ["OWNER", "ADMIN", "MANAGER"] });

    const got = (await prisma.notification.findMany()).map((n) => n.userId).sort();
    expect(got).toEqual([owner.id, assigned.id].sort());
  });
});

describe("monthly budget", () => {
  it("pauses again after the budget is raised and reached again", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const { adAccount } = await createConnection(org.id, { workspaceId: workspace.id });
    const campaign = await prisma.campaign.create({
      data: { adAccountId: adAccount.id, platform: "META", externalId: "c1", name: "C", status: "ACTIVE" },
    });
    const spend = (amount: number) =>
      prisma.metricDaily.upsert({
        where: { level_entityId_date: { level: "CAMPAIGN", entityId: campaign.id, date: new Date(new Date().toISOString().slice(0, 10)) } },
        create: { date: new Date(new Date().toISOString().slice(0, 10)), level: "CAMPAIGN", entityId: campaign.id, adAccountId: adAccount.id, campaignId: campaign.id, platform: "META", spend: amount },
        update: { spend: amount },
      });
    await spend(1200);
    await prisma.spendBudget.create({ data: { orgId: org.id, adAccountId: adAccount.id, monthlyLimit: 1000, pauseAtLimit: true } });
    expect(await checkSpendBudgets()).toMatchObject({ paused: 1 });

    const res = await (await as(owner))
      .put(`/api/workspaces/${workspace.id}/ad-accounts/${adAccount.id}/spend-budget`)
      .send({ monthlyLimit: 2000, alertPercent: 80, pauseAtLimit: true });
    expect(res.status).toBeLessThan(300);
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "ACTIVE" } });
    await spend(2500);

    expect(await checkSpendBudgets()).toMatchObject({ paused: 1 });
  });
});

describe("gates", () => {
  it("marking a trial organization expired locks it", async () => {
    const operator = await createUser({ email: "operator@example.test" });
    const owner = await createUser();
    const { org } = await createOrg(owner, { plan: "TRIAL", subscriptionStatus: "TRIALING", trialEndsAt: new Date(Date.now() + 7 * 86_400_000) });

    const res = await (await as(operator)).patch(`/api/admin/orgs/${org.id}`).send({ subscriptionStatus: "EXPIRED" });

    expect(res.status).toBe(200);
    expect(isOrgLocked(await prisma.organization.findUniqueOrThrow({ where: { id: org.id } }))).toBe(true);
  });

  it("send now needs the scheduled reports feature", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner, { plan: "STARTER" });
    const report = await prisma.report.create({
      data: { orgId: org.id, workspaceId: workspace.id, name: "R", config: {}, recipients: ["a@example.test"] },
    });

    const res = await (await as(owner)).post(`/api/workspaces/${workspace.id}/reports/${report.id}/send`);

    expect(res.status).toBe(402);
    expect(await prisma.reportRun.count()).toBe(0);
  });

  it.each(["ANALYST", "CLIENT"] as const)("%s can't spend AI tokens on insights", async (role) => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const viewer = await createUser();
    await addMember(org.id, viewer, role, [workspace.id]);

    const res = await (await as(viewer)).post(`/api/workspaces/${workspace.id}/ai/insights`).send({});

    expect(res.status).toBe(403);
  });
});

describe("sync after a gap", () => {
  it("fetches metrics from before the last sync, not just the last week", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    const { connection, adAccount } = await createConnection(org.id, { workspaceId: workspace.id });
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    await prisma.adAccount.update({ where: { id: adAccount.id }, data: { lastSyncedAt: daysAgo(30) } });

    const asked: string[] = [];
    const registry = connectors();
    const realGet = registry.get.bind(registry);
    vi.spyOn(registry, "get").mockImplementation(((platform: Platform, mode: "LIVE" | "DEMO" = "LIVE") => {
      const real = realGet(platform, mode);
      return Object.assign(Object.create(Object.getPrototypeOf(real)), real, {
        listAdAccounts: async () => [],
        fetchStructure: async () => ({ campaigns: [], adGroups: [], ads: [] }),
        fetchMetrics: async (_a: unknown, _r: unknown, range: { from: string }) => {
          asked.push(range.from);
          return [];
        },
      }) as AdPlatformConnector;
    }) as never);

    await syncConnection(connection.id, "manual");

    // 30 days since the last sync, plus the 28 days Meta restates.
    expect(asked).toEqual([daysAgo(58).toISOString().slice(0, 10)]);
  });
});
