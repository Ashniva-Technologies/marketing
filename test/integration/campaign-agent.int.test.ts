/**
 * AI campaign agent (Ashniva), end to end against DEMO Meta and Google accounts with a stub model: brief → questions →
 * answers → plan → build (job run inline) → review → launch paused, plus permissions, tenant isolation, tokens,
 * one platform failing at launch, the client approval gate and the live event stream.
 */
import { runAgentBuild, runAgentLaunch, setCampaignAgentAi, type AiJsonCall } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { AGENT_RUNS_PER_DAY, type AgentQuestion, type AgentRunDto, type BuilderDraft } from "@ashniva/shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { app, as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";
import request from "supertest";

type Json = Record<string, unknown>;

/** A model that fills any schema with plausible, distinct values (nulls where allowed, empty fix lists). */
function fakeFrom(schema: Json, key = "", n = { i: 0 }): unknown {
  if (Array.isArray(schema.anyOf)) {
    const options = schema.anyOf as Json[];
    if (options.some((o) => o.type === "null")) return null;
    return fakeFrom(options[0]!, key, n);
  }
  if (schema.enum) return (schema.enum as unknown[])[0];
  if (schema.const !== undefined) return schema.const;
  switch (schema.type) {
    case "object": {
      const out: Json = {};
      for (const [k, v] of Object.entries((schema.properties ?? {}) as Record<string, Json>)) out[k] = fakeFrom(v, k, n);
      return out;
    }
    case "array": {
      if (key === "fixes") return [];
      const count = key === "ads" || key === "adGroups" ? 3 : key === "reasons" ? 0 : 4;
      return Array.from({ length: count }, () => fakeFrom(schema.items as Json, key, n));
    }
    case "string":
      n.i += 1;
      if (key === "title") return "Diwali sofa sale";
      if (key === "reply") return "Got it!";
      if (key === "interests") return ["Furniture", "Home decor", "Shopping"][n.i % 3];
      if (key === "themes") return ["sofa sale", "buy sofa online", "sofa offers"][n.i % 3];
      if (key === "keywords") return `sofa deal ${n.i}`;
      return `Sofa offer ${n.i}`;
    case "number":
    case "integer":
      return 1;
    case "boolean":
      return true;
    default:
      return null;
  }
}

const ai = vi.fn(async (opts: { schema: z.ZodType }) => {
  const js = (opts.schema as unknown as { toJSONSchema: (o: object) => Json }).toJSONSchema({ unrepresentable: "any" });
  return { data: fakeFrom(js), model: "stub", inputTokens: 300, outputTokens: 200 };
});
setCampaignAgentAi(ai as unknown as AiJsonCall);
afterAll(() => setCampaignAgentAi(null));

async function world() {
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const meta = await createConnection(org.id, { platform: "META", workspaceId: workspace.id });
  const google = await createConnection(org.id, { platform: "GOOGLE", workspaceId: workspace.id });
  await prisma.creative.create({
    data: { orgId: org.id, workspaceId: workspace.id, name: "Sofa.jpg", type: "IMAGE", mimeType: "image/jpeg", sizeBytes: 1000, width: 1080, height: 1080, storageKey: `k-${workspace.id}`, url: "https://cdn.example.test/sofa.jpg" },
  });
  return { owner, org, workspace, meta, google, base: `/api/workspaces/${workspace.id}/agent` };
}

/** Answers for whatever Ashniva asked. */
function answersFor(questions: AgentQuestion[]) {
  const pick: Record<string, string | string[]> = { destination: "WEBSITE", websiteUrl: "acme.in/diwali", locations: ["Jaipur", "Pune"], budget: "50000:TOTAL", endDate: "15d", platforms: ["META", "GOOGLE"], age: "25-44" };
  return Object.fromEntries(questions.map((q) => [q.id, pick[q.id] ?? q.choices[0]?.value ?? ""]));
}

/** Start → answer → planned run (status PLANNED). */
async function plannedRun(w: Awaited<ReturnType<typeof world>>) {
  const a = await as(w.owner);
  const start = await a.post(`${w.base}/runs`).send({ text: "Meta aur Google par Diwali sofa sale, ₹50,000 ka budget, is mahine, leads chahiye" });
  expect(start.status).toBe(201);
  let run = start.body as AgentRunDto;
  expect(run.status).toBe("ASKING");
  expect(run.questions!.length).toBeGreaterThan(0);
  expect(run.questions!.length).toBeLessThanOrEqual(4);
  // A Hinglish brief is understood, and answered in English.
  expect(run.brief).toMatchObject({ platforms: ["META", "GOOGLE"], budget: { amount: 50000 }, goal: "LEADS" });
  expect(run.messages.at(-1)!.text).toBe("Got it! A few quick questions:");
  expect(run.questions!.map((q) => q.text)).toContain("Where should people leave their details?");
  const asked: string[][] = [];
  for (let round = 0; round < 3 && run.status === "ASKING"; round++) {
    asked.push(run.questions!.map((q) => q.id));
    const ans = await a.post(`${w.base}/runs/${run.id}/answer`).send({ answers: answersFor(run.questions!) });
    expect(ans.status).toBe(200);
    run = ans.body as AgentRunDto;
  }
  expect(asked[0]).toEqual(expect.arrayContaining(["destination", "websiteUrl", "locations"]));
  expect(run.status, JSON.stringify(run.messages.at(-1))).toBe("PLANNED");
  return { a, run };
}

async function builtRun(w: Awaited<ReturnType<typeof world>>) {
  const { a, run } = await plannedRun(w);
  const b = await a.post(`${w.base}/runs/${run.id}/build`).send({});
  expect(b.status).toBe(202);
  expect((b.body as AgentRunDto).status).toBe("BUILDING");
  expect(await runAgentBuild(run.id, { finalAttempt: true })).toBe("REVIEW");
  return { a, run: (await a.get(`${w.base}/runs/${run.id}`)).body as AgentRunDto };
}

beforeEach(async () => {
  await resetDb();
  ai.mockClear();
});

describe("campaign agent", () => {
  it("runs the whole flow: questions, plan, build, review, launch paused", async () => {
    const w = await world();
    const { a, run } = await plannedRun(w);
    expect(run.plan!.allocations.map((x) => x.platform).sort()).toEqual(["GOOGLE", "META"]);
    expect(run.plan!.forecast.results).toBeNull(); // no history yet
    expect(run.plan!.estimatedTokens).toBeGreaterThan(0);
    expect(run.plan!.allocations.reduce((s, x) => s + x.budget, 0)).toBeLessThanOrEqual(50000);

    const changed = await a.post(`${w.base}/runs/${run.id}/plan`).send({ shares: { META: 0.6, GOOGLE: 0.4 } });
    expect(changed.status).toBe(200);
    const plan = (changed.body as AgentRunDto).plan!;
    expect(plan.allocations.find((x) => x.platform === "META")!.share).toBeCloseTo(0.6, 2);

    await a.post(`${w.base}/runs/${run.id}/build`).send({}).expect(202);
    expect(await runAgentBuild(run.id, { finalAttempt: true })).toBe("REVIEW");
    // A retried job does nothing twice.
    expect(await runAgentBuild(run.id)).toBe("skipped");

    const review = (await a.get(`${w.base}/runs/${run.id}`)).body as AgentRunDto;
    expect(review.status).toBe("REVIEW");
    expect(review.review!.drafts).toHaveLength(2);
    for (const d of review.review!.drafts) {
      expect(d.issues.filter((i) => i.level === "error"), `${d.platform}: ${JSON.stringify(d.issues)}`).toEqual([]);
      expect(d.campaign.why).toBeTruthy();
      expect(d.adGroups.length).toBeGreaterThan(0);
    }
    const drafts = await prisma.campaignDraft.findMany({ where: { id: { in: review.draftIds } } });
    expect(drafts).toHaveLength(2);
    const metaDraft = drafts.map((d) => d.payload as unknown as BuilderDraft).find((d) => d.platform === "META")!;
    expect(metaDraft.adGroups.length).toBeLessThanOrEqual(3);
    expect(metaDraft.adGroups.every((g) => g.ads.length === 3)).toBe(true);
    expect(review.tokensUsed).toBeGreaterThan(0);

    const l = await a.post(`${w.base}/runs/${run.id}/launch`).send({});
    expect(l.status).toBe(202);
    expect((l.body as AgentRunDto).status).toBe("LAUNCHING");
    expect(await runAgentLaunch(run.id, w.owner.id, null)).toBe("DONE");
    const done = (await a.get(`${w.base}/runs/${run.id}`)).body as AgentRunDto;
    expect(done.status).toBe("DONE");
    expect(done.launch).toHaveLength(2);
    expect(done.messages.find((m) => m.kind === "review")!.text).toMatch(/^Drafts are ready on /);
    expect(done.messages.find((m) => m.kind === "launch")!.text).toMatch(/^Done! Created paused on /);
    expect(done.launch!.every((r) => r.ok && r.paused && r.campaignIds.length > 0)).toBe(true);
    const campaigns = await prisma.campaign.findMany({ where: { id: { in: done.launch!.flatMap((r) => r.campaignIds) } } });
    expect(campaigns.every((c) => c.status !== "ACTIVE")).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "agent.run.launched", entityId: run.id } })).toBe(1);

    const list = await a.get(`${w.base}/runs`);
    expect(list.body).toHaveLength(1);
  });

  it("one platform failing at launch doesn't stop the other; the client approval gate holds", async () => {
    const w = await world();
    const { a, run } = await builtRun(w);
    const drafts = await prisma.campaignDraft.findMany({ where: { id: { in: run.draftIds } } });
    const google = drafts.find((d) => (d.payload as unknown as BuilderDraft).platform === "GOOGLE")!;
    const meta = drafts.find((d) => (d.payload as unknown as BuilderDraft).platform === "META")!;
    // Google: broken in the builder (no final URL). Meta: waiting for the client.
    const g = google.payload as unknown as BuilderDraft;
    for (const grp of g.adGroups) for (const ad of grp.ads) ad.values.finalUrl = "";
    await prisma.campaignDraft.update({ where: { id: google.id }, data: { payload: g as never } });
    await prisma.clientApproval.create({ data: { orgId: w.org.id, workspaceId: w.workspace.id, kind: "DRAFT", title: "Diwali", status: "PENDING", draftId: meta.id } });

    await a.post(`${w.base}/runs/${run.id}/launch`).send({}).expect(202);
    expect(await runAgentLaunch(run.id, w.owner.id, null)).toBe("REVIEW");
    let after = (await a.get(`${w.base}/runs/${run.id}`)).body as AgentRunDto;
    expect(after.launch!.every((r) => !r.ok)).toBe(true);
    expect(after.launch!.find((r) => r.draftId === meta.id)!.message).toMatch(/approval/);
    expect(after.review!.drafts.find((d) => d.draftId === meta.id)!.approval?.status).toBe("PENDING");

    // Client approves → Meta launches, Google still fails.
    await prisma.clientApproval.deleteMany({ where: { draftId: meta.id } });
    await a.post(`${w.base}/runs/${run.id}/launch`).send({}).expect(202);
    expect(await runAgentLaunch(run.id, w.owner.id, null)).toBe("REVIEW");
    after = (await a.get(`${w.base}/runs/${run.id}`)).body as AgentRunDto;
    expect(after.launch!.find((r) => r.draftId === meta.id)!.ok).toBe(true);
    expect(after.launch!.find((r) => r.draftId === google.id)!.ok).toBe(false);
    expect(await prisma.campaignDraft.findUnique({ where: { id: meta.id } })).toMatchObject({ status: "LAUNCHED" });
  });

  it("enforces permissions and keeps workspaces apart", async () => {
    const w = await world();
    const { run } = await plannedRun(w);
    const analyst = await createUser();
    await addMember(w.org.id, analyst, "ANALYST", [w.workspace.id]);
    const an = await as(analyst);
    expect((await an.get(`${w.base}/runs/${run.id}`)).status).toBe(200);
    expect((await an.post(`${w.base}/runs`).send({ text: "Meta par leads" })).status).toBe(403);
    expect((await an.post(`${w.base}/runs/${run.id}/build`).send({})).status).toBe(403);
    expect((await an.post(`${w.base}/runs/${run.id}/launch`).send({})).status).toBe(403);
    expect((await an.put(`${w.base}/settings`).send({ defaultPlatforms: ["META"] })).status).toBe(403);

    const other = await world();
    const o = await as(other.owner);
    expect([403, 404]).toContain((await o.get(`${w.base}/runs/${run.id}`)).status);
    expect((await o.get(`${other.base}/runs/${run.id}`)).status).toBe(404);
    expect((await o.post(`${other.base}/runs/${run.id}/build`).send({})).status).toBe(404);
    expect((await o.get(`${other.base}/runs/${run.id}/events`)).status).toBe(404);
    expect((await o.get(`${other.base}/runs`)).body).toEqual([]);

    const s = await (await as(w.owner)).put(`${w.base}/settings`).send({ defaultPlatforms: ["META"], language: "en" });
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ defaultPlatforms: ["META"], language: "en", startPaused: true });
    // A choice saved before the agent became English only reads as English.
    await prisma.agentSettings.update({ where: { workspaceId: w.workspace.id }, data: { language: "hinglish" } });
    expect((await (await as(w.owner)).get(`${w.base}/settings`)).body.language).toBe("en");
    const old = await (await as(w.owner)).put(`${w.base}/settings`).send({ language: "hinglish" });
    expect(old.status).toBe(200);
    expect(old.body.language).toBe("en");
  });

  it("stops cleanly when the organization is out of AI tokens, and limits runs per day", async () => {
    const w = await world();
    const { a, run } = await plannedRun(w);
    await prisma.organization.update({ where: { id: w.org.id }, data: { aiTokenBalance: 0 } });
    const b = await a.post(`${w.base}/runs/${run.id}/build`).send({});
    expect(b.status).toBe(402);
    expect(b.body.error.code).toBe("AI_TOKENS_EXHAUSTED");
    expect((await prisma.agentRun.findUnique({ where: { id: run.id } }))!.status).toBe("PLANNED");
    const s = await a.post(`${w.base}/runs`).send({ text: "Meta par leads" });
    expect(s.status).toBe(402);

    // Tokens run out in the middle of a build: the run ends with a reason, nothing hangs.
    await prisma.organization.update({ where: { id: w.org.id }, data: { aiTokenBalance: 100_000 } });
    await a.post(`${w.base}/runs/${run.id}/build`).send({}).expect(202);
    await prisma.organization.update({ where: { id: w.org.id }, data: { aiTokenBalance: 0 } });
    expect(await runAgentBuild(run.id)).toBe("FAILED");
    const failed = (await a.get(`${w.base}/runs/${run.id}`)).body as AgentRunDto;
    expect(failed.error).toMatch(/tokens/);

    await prisma.organization.update({ where: { id: w.org.id }, data: { aiTokenBalance: 100_000 } });
    await prisma.agentRun.createMany({ data: Array.from({ length: AGENT_RUNS_PER_DAY }, () => ({ orgId: w.org.id, workspaceId: w.workspace.id, userId: w.owner.id, title: "x" })) });
    expect((await a.post(`${w.base}/runs`).send({ text: "Meta par leads" })).status).toBe(429);
  });

  it("streams progress over SSE, replaying after a cursor", async () => {
    const w = await world();
    const { run } = await builtRun(w);
    const cookie = (await import("../helpers/api")).sessionCookie;
    const server = await app();
    const url = `${w.base}/runs/${run.id}/events`;
    const read = async (u: string) =>
      request(server)
        .get(u)
        .set("Cookie", await cookie(w.owner))
        .buffer(true)
        .parse((res, cb) => {
          let text = "";
          res.on("data", (c: Buffer) => (text += c.toString()));
          res.on("end", () => cb(null, text));
        });
    const all = await read(url);
    expect(all.status).toBe(200);
    expect(all.headers["content-type"]).toMatch(/text\/event-stream/);
    expect(all.headers["cache-control"]).toMatch(/no-cache/);
    expect(all.headers["x-accel-buffering"]).toBe("no");
    const body = all.body as string;
    const events = body.split("\n\n").filter((b) => b.includes("event: progress")).map((b) => JSON.parse(b.split("data: ")[1]!) as { type: string; id: string; step?: string });
    expect(events.some((e) => e.type === "step")).toBe(true);
    expect(events.some((e) => e.type === "status")).toBe(true);
    expect(events.every((e) => e.id)).toBe(true);
    expect(body).toContain("event: end");

    const mid = events[Math.floor(events.length / 2)]!.id;
    const later = (await read(`${url}?after=${encodeURIComponent(mid)}`)).body as string;
    const laterCount = later.split("\n\n").filter((b) => b.includes("event: progress")).length;
    expect(laterCount).toBeLessThan(events.length);
    expect(later).not.toContain(`id: ${mid}\n`);
  });

  it("rewrites one ad group on request and can cancel", async () => {
    const w = await world();
    const { a, run } = await builtRun(w);
    const d = run.review!.drafts[0]!;
    const r = await a.post(`${w.base}/runs/${run.id}/regenerate`).send({ draftId: d.draftId, adGroupKey: d.adGroups[0]!.key, instruction: "zyada festive" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((r.body as AgentRunDto).status).toBe("REVIEW");
    const c = await a.post(`${w.base}/runs/${run.id}/cancel`).send({});
    expect(c.status).toBe(200);
    expect((c.body as AgentRunDto).status).toBe("CANCELLED");
    expect((await a.post(`${w.base}/runs/${run.id}/launch`).send({})).status).toBe(409);
  });
});
