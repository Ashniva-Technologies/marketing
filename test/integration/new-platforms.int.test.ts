/**
 * Reddit and Quora (plus the existing Pinterest and X): in the catalogue with their sign-in keys, OAuth start,
 * sample connections that sync campaigns and daily metrics, pause / budget where the API allows it, and Quora's
 * read-only refusal.
 */
import { resetConnectors, syncConnection } from "@ashniva/core";
import { CREDENTIAL_GROUPS, PLATFORM_INFO } from "@ashniva/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { prisma, resetDb } from "../helpers/db";
import { createConnection, createOrg, createUser } from "../helpers/factories";

const NEW = ["REDDIT", "QUORA", "PINTEREST", "X"] as const;
const KEYS = { REDDIT_CLIENT_ID: "rd-id", REDDIT_CLIENT_SECRET: "rd-secret", QUORA_CLIENT_ID: "q-id", QUORA_CLIENT_SECRET: "q-secret" };

beforeEach(async () => {
  await resetDb();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of Object.keys(KEYS)) delete process.env[k];
  resetConnectors();
});

async function setup() {
  const owner = await createUser();
  const made = await createOrg(owner);
  return { owner, ...made, base: `/api/workspaces/${made.workspace.id}` };
}

describe("catalogue", () => {
  it("lists the platforms with their keys; Quora says it is read-only", async () => {
    for (const p of NEW) expect(PLATFORM_INFO[p]).toBeDefined();
    expect(PLATFORM_INFO.QUORA.description).toMatch(/read-only/i);
    const groups = CREDENTIAL_GROUPS.map((g) => g.id);
    expect(groups).toEqual(expect.arrayContaining(["REDDIT", "QUORA"]));
    const s = await setup();
    const list = (await (await as(s.owner)).get(`/api/orgs/${s.org.id}/platforms`)).body as { id: string; supported: boolean; configured: boolean }[];
    const reddit = list.find((p) => p.id === "REDDIT");
    expect(reddit).toMatchObject({ supported: true, configured: false });
  });

  it("starts Reddit's sign-in once its keys are set", async () => {
    Object.assign(process.env, KEYS);
    resetConnectors();
    const s = await setup();
    const res = await (await as(s.owner)).post(`/api/orgs/${s.org.id}/connections/REDDIT/authorize`).send({ workspaceId: s.workspace.id });
    expect(res.status).toBe(200);
    const url = new URL(res.body.url);
    expect(url.origin + url.pathname).toBe("https://www.reddit.com/api/v1/authorize");
    expect(url.searchParams.get("client_id")).toBe("rd-id");
    expect(url.searchParams.get("duration")).toBe("permanent");
    expect(url.searchParams.get("scope")).toBe("adsread adsedit");

    const q = await (await as(s.owner)).post(`/api/orgs/${s.org.id}/connections/QUORA/authorize`).send({ workspaceId: s.workspace.id });
    expect(q.status).toBe(200);
    expect(new URL(q.body.url).searchParams.get("scope")).toBe("ads_read");
  });
});

describe("sample connections", () => {
  it.each(["REDDIT", "QUORA"] as const)("%s syncs campaigns and daily metrics", async (platform) => {
    const s = await setup();
    const { connection } = await createConnection(s.org.id, { platform, workspaceId: s.workspace.id });
    // The factory's account id is made up: use the sample account the demo connector knows.
    const ext = platform === "REDDIT" ? "demo-reddit-3010" : "demo-quora-3011";
    await prisma.adAccount.updateMany({ where: { connectionId: connection.id }, data: { externalId: ext } });
    await syncConnection(connection.id, "manual");
    const campaigns = await prisma.campaign.findMany({ where: { platform } });
    expect(campaigns.length).toBeGreaterThan(0);
    expect(await prisma.metricDaily.count({ where: { platform, level: "CAMPAIGN" } })).toBeGreaterThan(0);
  });

  it("Reddit campaigns pause and take a budget; Quora refuses both (read-only API)", async () => {
    const s = await setup();
    const api = await as(s.owner);
    for (const [platform, ext] of [["REDDIT", "demo-reddit-3010"], ["QUORA", "demo-quora-3011"]] as const) {
      const { connection } = await createConnection(s.org.id, { platform, workspaceId: s.workspace.id });
      await prisma.adAccount.updateMany({ where: { connectionId: connection.id }, data: { externalId: ext } });
      await syncConnection(connection.id, "manual");
    }
    const reddit = await prisma.campaign.findFirstOrThrow({ where: { platform: "REDDIT", status: "ACTIVE" } });
    expect((await api.patch(`${s.base}/campaigns/${reddit.id}/status`).send({ status: "PAUSED" })).status).toBe(200);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: reddit.id } })).status).toBe("PAUSED");
    expect((await api.patch(`${s.base}/campaigns/${reddit.id}/budget`).send({ dailyBudget: 2500 })).status).toBe(200);

    const quora = await prisma.campaign.findFirstOrThrow({ where: { platform: "QUORA" } });
    const paused = await api.patch(`${s.base}/campaigns/${quora.id}/status`).send({ status: "PAUSED" });
    expect(paused.status).toBe(422);
    expect(paused.body.error.message).toMatch(/Quora/);
    expect((await api.patch(`${s.base}/campaigns/${quora.id}/budget`).send({ dailyBudget: 100 })).status).toBe(422);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: quora.id } })).status).toBe(quora.status);
  });
});
