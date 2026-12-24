/**
 * Recording summaries: one visit, and "why people leave" a page across recent visits. Typed text never
 * reaches the model, summaries are cached, fall back to plain rules without AI, and stay inside their
 * workspace. The model is always a stub.
 */
import { gzipSync } from "node:zlib";
import { setReplaySummaryAi, type AiJsonCall } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

const TYPED = "my-secret-typed-value";

let A: { orgId: string; workspaceId: string; owner: { id: string }; analyst: { id: string }; siteId: string };
let B: { workspaceId: string; owner: { id: string }; siteId: string };

async function recording(propertyId: string, sessionId: string, opts: { converted?: boolean; device?: string; minutesAgo?: number } = {}) {
  const t0 = Date.now() - (opts.minutesAgo ?? 30) * 60_000;
  const events = [
    { type: 4, timestamp: t0, data: { href: "https://acme.example/contact" } },
    { type: 3, timestamp: t0 + 2000, data: { source: 2, type: 2 } },
    { type: 3, timestamp: t0 + 4000, data: { source: 5, text: TYPED } },
    { type: 3, timestamp: t0 + 6000, data: { source: 2, type: 2 } },
    { type: 3, timestamp: t0 + 8000, data: { source: 3 } },
  ];
  await prisma.siteReplayChunk.create({ data: { propertyId, sessionId, firstAt: BigInt(t0), lastAt: BigInt(t0 + 8000), events: events.length, data: gzipSync(Buffer.from(JSON.stringify(events))) } });
  const at = (s: number) => new Date(t0 + s * 1000);
  const base = { propertyId, visitorId: `v-${sessionId}`, sessionId, device: opts.device ?? "mobile", channel: "paid" };
  await prisma.siteEvent.createMany({
    data: [
      { ...base, type: "pageview", path: "/", title: "Home", createdAt: at(0) },
      { ...base, type: "pageview", path: "/contact", title: "Contact", createdAt: at(1) },
      { ...base, type: "event", name: "form_start", path: "/contact", props: { form: "Enquiry" }, createdAt: at(2) },
      { ...base, type: "event", name: "form_field", path: "/contact", props: { form: "Enquiry", field: "Phone", err: true }, createdAt: at(3) },
      { ...base, type: "event", name: "rage_click", path: "/contact", props: { sel: "button.submit" }, createdAt: at(4) },
      { ...base, type: "event", name: "js_error", path: "/contact", props: { msg: "TypeError: send failed for priya@example.com", src: "app.js", line: 10 }, createdAt: at(5) },
      ...(opts.converted ? [{ ...base, type: "event", name: "form_submit", path: "/contact", props: { form: "Enquiry" }, createdAt: at(7) }] : []),
      { ...base, type: "leave", path: "/contact", engagedMs: 7000, scrollPct: 25, createdAt: at(8) },
    ],
  });
}

function stub(data: object) {
  const prompts: string[] = [];
  const fn = vi.fn(async (opts: { prompt: string; system: string }) => {
    prompts.push(`${opts.system}\n${opts.prompt}`);
    return { data, model: "stub-model", inputTokens: 400, outputTokens: 80 };
  });
  setReplaySummaryAi(fn as unknown as AiJsonCall);
  return { fn, prompts };
}

beforeAll(async () => {
  await resetDb();
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  const analyst = await createUser();
  await addMember(org.id, analyst, "ANALYST", [workspace.id]);
  const site = await prisma.siteProperty.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Acme", domain: "acme.example", publicKey: `pk_${Math.random()}` } });
  await recording(site.id, "sess-stuck");
  await recording(site.id, "sess-two", { device: "desktop" });
  await recording(site.id, "sess-done", { converted: true, device: "desktop" });
  A = { orgId: org.id, workspaceId: workspace.id, owner, analyst, siteId: site.id };

  const ownerB = await createUser();
  const b = await createOrg(ownerB);
  const siteB = await prisma.siteProperty.create({ data: { orgId: b.org.id, workspaceId: b.workspace.id, name: "Zebra", domain: "zebra.example", publicKey: `pk_${Math.random()}` } });
  await recording(siteB.id, "sess-zebra");
  B = { workspaceId: b.workspace.id, owner: ownerB, siteId: siteB.id };
}, 120_000);

afterEach(() => {
  setReplaySummaryAi(null);
  vi.restoreAllMocks();
});

const session = (site: string, id: string, q = "") => `/api/workspaces/${A.workspaceId}/site/properties/${site}/replays/${id}/summary${q}`;
const page = (site: string, q: string) => `/api/workspaces/${A.workspaceId}/site/properties/${site}/page-summary${q}`;

describe("one recording", () => {
  it("summarizes with AI from steps and counts, never typed text or emails, then serves the cache", async () => {
    const { fn, prompts } = stub({ summary: "A mobile visitor from an ad tried the enquiry form and gave up.", stuckPoints: ["The Phone field showed an error.", "Clicked Submit again and again."] });
    const analyst = await as(A.analyst);
    const res = await analyst.get(session(A.siteId, "sess-stuck"));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "session", key: "sess-stuck", source: "AI", language: "en", summary: "A mobile visitor from an ad tried the enquiry form and gave up.", points: ["The Phone field showed an error.", "Clicked Submit again and again."] });
    expect(res.body.facts).toMatchObject({ clicks: 2, inputs: 1, scrolls: 1, rageClicks: 1, errors: 1, converted: false, stoppedAtField: "Phone", device: "mobile", lastPath: "/contact" });
    expect(prompts[0]).toContain("button.submit");
    expect(prompts[0]).toContain("Enquiry › Phone (error shown)");
    expect(prompts[0]).not.toContain(TYPED);
    expect(prompts[0]).not.toContain("priya@example.com");
    expect(JSON.stringify(res.body)).not.toContain(TYPED);
    expect(await prisma.aiTokenLedger.count({ where: { orgId: A.orgId, feature: "replay.summary" } })).toBe(1);

    const again = await analyst.get(session(A.siteId, "sess-stuck"));
    expect(again.body.summary).toBe(res.body.summary);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("rewrites a summary saved in Hinglish in English, and only managers and up can force a rewrite, once a minute", async () => {
    const { fn, prompts } = stub({ summary: "The visitor got stuck on the form.", stuckPoints: [] });
    await prisma.siteReplaySummary.updateMany({ where: { key: "sess-stuck" }, data: { language: "hi", summary: "Visitor form par atak gaya." } });
    // "language=hi" still comes from pages opened before summaries became English only.
    const old = await (await as(A.analyst)).get(session(A.siteId, "sess-stuck", "?language=hi"));
    expect(old.status).toBe(200);
    expect(old.body).toMatchObject({ language: "en", summary: "The visitor got stuck on the form." });
    expect(prompts[0]).toContain("Write in plain English");
    expect(prompts[0]).not.toContain("Hinglish");
    expect(fn).toHaveBeenCalledTimes(1);
    expect((await (await as(A.analyst)).get(session(A.siteId, "sess-stuck", "?language=hi&refresh=true"))).status).toBe(403);
    const tooSoon = await (await as(A.owner)).get(session(A.siteId, "sess-stuck", "?language=hi&refresh=1"));
    expect(tooSoon.status).toBe(429);
    await prisma.siteReplaySummary.updateMany({ where: { key: "sess-stuck" }, data: { generatedAt: new Date(Date.now() - 5 * 60_000) } });
    expect((await (await as(A.owner)).get(session(A.siteId, "sess-stuck", "?language=hi&refresh=1"))).status).toBe(200);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("falls back to plain rules without AI, and when the plan has no tokens", async () => {
    const res = await (await as(A.owner)).get(session(A.siteId, "sess-two"));
    expect(res.status).toBe(200);
    expect(res.body.source).toBe("RULES");
    expect(res.body.summary).toContain("without converting");
    expect(res.body.points[0]).toBe('Started the form but stopped at the "Phone" field.');

    stub({ summary: "never used", stuckPoints: [] });
    await prisma.organization.update({ where: { id: A.orgId }, data: { aiTokenBalance: 0 } });
    try {
      const broke = await (await as(A.owner)).get(session(A.siteId, "sess-done"));
      expect(broke.body).toMatchObject({ source: "RULES" });
      expect(broke.body.summary).toContain("converted");
    } finally {
      await prisma.organization.update({ where: { id: A.orgId }, data: { aiTokenBalance: 100_000 } });
    }
  });

  it("uses rules when the model fails", async () => {
    setReplaySummaryAi((async () => {
      throw new Error("provider down");
    }) as unknown as AiJsonCall);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await prisma.siteReplaySummary.deleteMany({ where: { key: "sess-done" } });
    const res = await (await as(A.owner)).get(session(A.siteId, "sess-done"));
    expect(res.status).toBe(200);
    expect(res.body.source).toBe("RULES");
  });

  it("stays inside the workspace: another site, another workspace, a missing recording", async () => {
    stub({ summary: "x", stuckPoints: [] });
    const owner = await as(A.owner);
    expect((await owner.get(session(B.siteId, "sess-zebra"))).status).toBe(404);
    expect((await owner.get(session(A.siteId, "sess-zebra"))).status).toBe(404);
    expect((await owner.get(session(A.siteId, "nope"))).status).toBe(404);
    expect((await (await as(B.owner)).get(session(A.siteId, "sess-stuck"))).status).toBe(404);
    expect(await prisma.siteReplaySummary.count({ where: { propertyId: B.siteId } })).toBe(0);
  });
});

describe("why people leave a page", () => {
  it("summarizes recent recordings that visited the page, with AI, and caches for a day", async () => {
    const { fn, prompts } = stub({ summary: "Most visitors leave the contact page.", reasons: ["2 of 3 stopped at Phone.", "Submit gets rage clicks."], fix: "Fix the Phone field check." });
    const res = await (await as(A.analyst)).get(page(A.siteId, "?path=/contact/"));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "page", key: "/contact", source: "AI", points: ["2 of 3 stopped at Phone.", "Submit gets rage clicks.", "Fix the Phone field check."] });
    expect(res.body.facts).toMatchObject({ path: "/contact", sessions: 3, converted: 1 });
    expect(res.body.facts.formStops[0]).toMatchObject({ field: "Phone", count: 2 });
    expect(res.body.facts.rageClicks[0]).toEqual({ target: "button.submit", count: 3 });
    expect(prompts[0]).not.toContain(TYPED);
    expect(prompts[0]).not.toContain("priya@example.com");
    expect(prompts[0]).not.toContain("Zebra");
    await (await as(A.analyst)).get(page(A.siteId, "?path=/contact"));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await prisma.aiTokenLedger.count({ where: { orgId: A.orgId, feature: "replay.pageSummary" } })).toBe(1);
  });

  it("answers in rules without AI, 404s a page nobody recorded, and refuses another workspace's site", async () => {
    const owner = await as(A.owner);
    await prisma.siteReplaySummary.updateMany({ where: { kind: "page", key: "/contact" }, data: { language: "hi", summary: "Zyada log chale gaye." } });
    const old = await owner.get(page(A.siteId, "?path=/contact&language=hi"));
    expect(old.body).toMatchObject({ source: "RULES", language: "en" });
    expect(old.body.summary).toContain("left from /contact");
    expect((await owner.get(page(A.siteId, "?path=/pricing"))).status).toBe(404);
    expect((await owner.get(page(B.siteId, "?path=/contact"))).status).toBe(404);
    expect((await owner.get(page(A.siteId, ""))).status).toBe(422);
  });
});
