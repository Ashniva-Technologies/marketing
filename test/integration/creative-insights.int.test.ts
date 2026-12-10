/**
 * Creative analytics and competitor ads: AI tags per creative (metered, cached by content hash, manual edits
 * kept), performance by tag with confidence, guidance for AI variants (B8), the copilot tool, and competitor
 * ads from the Meta Ad Library (EU only through the API, links elsewhere, weekly digest). The model, the
 * thumbnails and the Ad Library are always stubs.
 */
import {
  checkCompetitor,
  copilotContext,
  generateAdVariants,
  listCompetitorAds,
  runCopilotTool,
  sendCompetitorDigests,
  setAdLibraryFetcher,
  setCreativeImageLoader,
  setCreativeTagAi,
  setVariantsAi,
  tagWorkspaceCreatives,
  type AdLibraryFetcher,
  type AiJsonCall,
} from "@ashniva/core";
import type { LibraryAd } from "@ashniva/connectors";
import { prisma, type Ad, type Campaign } from "@ashniva/db";
import { addDays, CREATIVE_TAXONOMY_VERSION, type CompetitorsDTO, type CreativeInsightsDTO } from "@ashniva/shared";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

const today = () => new Date().toISOString().slice(0, 10);

let A: { orgId: string; workspaceId: string; owner: { id: string }; analyst: { id: string }; adAccountId: string; discount: Ad[]; plain: Ad[]; twin: Ad; c: Campaign };
let B: { orgId: string; workspaceId: string; owner: { id: string } };

/** The stub model: reads the offer from the copy, counts its calls. */
let aiCalls: { prompt: string; images: number }[] = [];
const tagAi: AiJsonCall = (async (opts: { prompt: string; images?: unknown[] }) => {
  aiCalls.push({ prompt: opts.prompt, images: opts.images?.length ?? 0 });
  const discount = /40% off/i.test(opts.prompt);
  return {
    data: { hook: discount ? "offer_first" : "demo", offer: discount ? "discount" : "none", format: "image", people: "face", product: "yes", colors: ["red", "teal"], textAmount: "low", cta: "shop_now", language: "english", tone: discount ? "urgent" : "informative", production: "studio" },
    model: "stub-model",
    inputTokens: 700,
    outputTokens: 100,
  };
}) as AiJsonCall;

async function makeAd(c: Campaign, groupId: string, name: string, headline: string, thumb: string) {
  return prisma.ad.create({ data: { adAccountId: c.adAccountId, campaignId: c.id, adGroupId: groupId, externalId: `a-${Math.random()}`, name, status: "ACTIVE", headline, body: `${headline} — body`, thumbnailUrl: thumb } });
}

/** 10 days of AD rows: `ctr` and conversions per day, flat 1000 spend. */
async function history(ad: Ad, c: Campaign, ctr: number, conv: number) {
  for (let i = 0; i < 10; i++) {
    await prisma.metricDaily.create({
      data: { date: new Date(`${addDays(today(), -i - 1)}T00:00:00Z`), level: "AD", entityId: ad.id, adAccountId: ad.adAccountId, campaignId: c.id, platform: "META", impressions: 10_000, clicks: Math.round(10_000 * ctr), spend: 1000, conversions: conv, conversionValue: conv * 500 },
    });
  }
}

beforeAll(async () => {
  await resetDb();
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { timezone: "UTC" } });
  const analyst = await createUser();
  await addMember(org.id, analyst, "ANALYST", [workspace.id]);
  const meta = await createConnection(org.id, { workspaceId: workspace.id, platform: "META", mode: "LIVE" });
  const c = await prisma.campaign.create({ data: { adAccountId: meta.adAccount.id, platform: "META", externalId: "c1", name: "Sofas", status: "ACTIVE", objective: "OUTCOME_SALES" } });
  const g = await prisma.adGroup.create({ data: { adAccountId: meta.adAccount.id, campaignId: c.id, externalId: "g1", name: "Set", status: "ACTIVE" } });
  const discount: Ad[] = [];
  const plain: Ad[] = [];
  for (let i = 0; i < 4; i++) {
    const ad = await makeAd(c, g.id, `Sale ${i}`, `Flat 40% off sofas ${i}`, `https://cdn.example/sale-${i}.jpg?sig=${i}`);
    await history(ad, c, 0.03 + i * 0.002, 8 + i);
    discount.push(ad);
  }
  for (let i = 0; i < 4; i++) {
    const ad = await makeAd(c, g.id, `Range ${i}`, `See our sofa range ${i}`, `https://cdn.example/range-${i}.jpg`);
    await history(ad, c, 0.01 + i * 0.001, 2 + (i % 2));
    plain.push(ad);
  }
  // Same picture and copy as "Sale 0": tagged from the cache, no second AI call.
  const twin = await makeAd(c, g.id, "Sale 0 copy", "Flat 40% off sofas 0", "https://cdn.example/sale-0.jpg?sig=other");
  await prisma.ad.update({ where: { id: twin.id }, data: { body: discount[0]!.body } });
  await history(twin, c, 0.03, 8);
  A = { orgId: org.id, workspaceId: workspace.id, owner, analyst, adAccountId: meta.adAccount.id, discount, plain, twin: (await prisma.ad.findUniqueOrThrow({ where: { id: twin.id } })), c };

  const ownerB = await createUser();
  const b = await createOrg(ownerB);
  B = { orgId: b.org.id, workspaceId: b.workspace.id, owner: ownerB };
}, 120_000);

afterEach(() => {
  setCreativeTagAi(null);
  setCreativeImageLoader(null);
  setAdLibraryFetcher(null);
  setVariantsAi(null);
});

const api = (p: string) => `/api/workspaces/${A.workspaceId}${p}`;
const useStubs = () => {
  setCreativeTagAi(tagAi);
  // The picture is the URL's path (so re-signed URLs give the same bytes).
  setCreativeImageLoader(async (url) => ({ mimeType: "image/jpeg", data: Buffer.from(url.replace(/\?.*$/, "")).toString("base64") }));
};

describe("tagging creatives", () => {
  it("POST /creative-insights/tag queues work for editors only, and the worker run tags with image + copy, metered", async () => {
    const analyst = await as(A.analyst);
    expect((await analyst.post(api("/creative-insights/tag")).send({})).status).toBe(403);
    const owner = await as(A.owner);
    const queued = await owner.post(api("/creative-insights/tag")).send({});
    expect(queued.status).toBe(202);
    expect(queued.body).toMatchObject({ queued: 9, alreadyTagged: 0 });
    expect(await prisma.auditLog.count({ where: { workspaceId: A.workspaceId, action: "creative.tags_requested" } })).toBe(1);

    useStubs();
    aiCalls = [];
    const balance = (await prisma.organization.findUniqueOrThrow({ where: { id: A.orgId } })).aiTokenBalance;
    const run = await tagWorkspaceCreatives(A.workspaceId);
    expect(run).toMatchObject({ tagged: 8, cached: 1, failed: 0, pending: 0, stopped: null });
    expect(aiCalls).toHaveLength(8);
    expect(aiCalls.every((c) => c.images === 1)).toBe(true);

    const sale = await prisma.creativeTagging.findUniqueOrThrow({ where: { adId: A.discount[0]!.id } });
    expect(sale).toMatchObject({ status: "DONE", source: "AI", taxonomyVersion: CREATIVE_TAXONOMY_VERSION, model: "stub-model", tokensUsed: 800 });
    // Unknown values from the model ("teal") are dropped.
    expect(sale.tags).toMatchObject({ offer: ["discount"], colors: ["red"], hook: ["offer_first"] });
    const twin = await prisma.creativeTagging.findUniqueOrThrow({ where: { adId: A.twin.id } });
    expect(twin).toMatchObject({ source: "CACHE", tokensUsed: 0, contentHash: sale.contentHash });

    const ledger = await prisma.aiTokenLedger.findMany({ where: { orgId: A.orgId, feature: "creatives.tags" } });
    expect(ledger).toHaveLength(8);
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: A.orgId } })).aiTokenBalance).toBe(balance - 8 * 800);

    // Nothing changed: a second run calls nothing.
    aiCalls = [];
    expect(await tagWorkspaceCreatives(A.workspaceId)).toMatchObject({ tagged: 0, cached: 0, pending: 0 });
    expect(aiCalls).toHaveLength(0);
  });

  it("a person's edit is kept through re-tags, until the creative itself changes", async () => {
    const owner = await as(A.owner);
    const ad = A.plain[3]!;
    const bad = await owner.patch(api(`/creative-insights/ads/${ad.id}/tags`)).send({ tags: { offer: ["half_price"] } });
    expect(bad.status).toBe(422);
    const ok = await owner.patch(api(`/creative-insights/ads/${ad.id}/tags`)).send({ tags: { offer: ["none"], people: ["none"], colors: ["blue"] } });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ source: "MANUAL", tags: { offer: ["none"], people: ["none"], colors: ["blue"] } });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "creative.tags_edited", entityId: ad.id } });
    expect(log.userId).toBe(A.owner.id);
    expect((await (await as(B.owner)).patch(api(`/creative-insights/ads/${ad.id}/tags`)).send({ tags: { offer: ["none"] } })).status).toBe(404);

    useStubs();
    aiCalls = [];
    await tagWorkspaceCreatives(A.workspaceId, { retag: true });
    expect((await prisma.creativeTagging.findUniqueOrThrow({ where: { adId: ad.id } })).source).toBe("MANUAL");
    // retag asks the model again for the 7 other unique creatives (the twin copies its tags), never the manual one.
    expect(aiCalls).toHaveLength(7);
    aiCalls = [];

    await prisma.ad.update({ where: { id: ad.id }, data: { headline: "Brand new headline" } });
    await tagWorkspaceCreatives(A.workspaceId);
    expect(await prisma.creativeTagging.findUniqueOrThrow({ where: { adId: ad.id } })).toMatchObject({ source: "AI", status: "DONE" });
    expect(aiCalls).toHaveLength(1);
  });

  it("without AI tokens nothing is charged and ads stay waiting", async () => {
    useStubs();
    await prisma.organization.update({ where: { id: A.orgId }, data: { aiTokenBalance: 10 } });
    await prisma.ad.update({ where: { id: A.plain[2]!.id }, data: { headline: "Another new headline" } });
    const run = await tagWorkspaceCreatives(A.workspaceId);
    expect(run.stopped).toMatch(/out of AI tokens/);
    expect(run.pending).toBe(1);
    await prisma.organization.update({ where: { id: A.orgId }, data: { aiTokenBalance: 100_000 } });
    expect((await tagWorkspaceCreatives(A.workspaceId)).pending).toBe(0);
  });
});

describe("what works", () => {
  it("GET /creative-insights: performance by tag with a confident winner, for anyone who can view", async () => {
    const res = await (await as(A.analyst)).get(api("/creative-insights"));
    expect(res.status).toBe(200);
    const r = res.body as CreativeInsightsDTO;
    expect(r).toMatchObject({ adsWithSpend: 9, adsTagged: 9, pending: 0, currency: "INR", taxonomyVersion: CREATIVE_TAXONOMY_VERSION });
    const offer = r.dimensions.find((d) => d.key === "offer")!;
    const discount = offer.tags.find((t) => t.value === "discount")!;
    expect(discount).toMatchObject({ ads: 5, verdictMetric: "cpa", verdict: "better", enoughData: true });
    expect(discount.cpa.value!).toBeLessThan(r.overall.cpa!);
    expect(discount.cpa.low!).toBeLessThanOrEqual(discount.cpa.value!);
    expect(discount.ctr.probBetter!).toBeGreaterThan(0.95);
    expect(["high", "medium"]).toContain(discount.confidence);
    const win = r.insights.find((i) => i.key === "offer:discount" && i.metric === "cpa")!;
    expect(win.kind).toBe("winner");
    expect(win.text).toMatch(/^Ads with offer “Discount”: \d+% lower cost per result than your other tagged ads \(5 ads, \d+% sure\)\.$/);
    expect(r.holdRateNote).toMatch(/Hold rate/);
    // Tags with too little spend get no verdict.
    const strict = (await (await as(A.analyst)).get(api("/creative-insights?minSpend=99999999"))).body as CreativeInsightsDTO;
    expect(strict.dimensions.flatMap((d) => d.tags).every((t) => t.verdict === null && t.confidence === "not_enough_data")).toBe(true);
    expect((await (await as(B.owner)).get(api("/creative-insights"))).status).toBe(404);
  });

  it("compares two tags, and lists tagged ads", async () => {
    const analyst = await as(A.analyst);
    const cmp = await analyst.get(api("/creative-insights/compare?a=offer:discount&b=offer:none"));
    expect(cmp.status).toBe(200);
    expect(cmp.body.probABetter).toBeGreaterThan(0.9);
    expect(cmp.body.text).toContain("than ads with “No offer”");
    expect((await analyst.get(api("/creative-insights/compare?a=offer:bogus"))).status).toBe(422);
    const ads = await analyst.get(api("/creative-insights/ads"));
    expect(ads.body).toHaveLength(9);
    expect(ads.body.find((a: { adId: string }) => a.adId === A.discount[0]!.id)).toMatchObject({ status: "DONE", source: "AI", tags: { offer: ["discount"] } });
  });

  it("feeds winners into AI variants (B8) as guidance", async () => {
    let prompt = "";
    setVariantsAi((async (opts: { prompt: string }) => {
      prompt = opts.prompt;
      return { data: { variants: [{ angle: "Offer", headline: "40% off sofas", primaryText: "Big sale", description: "", imagePrompt: "A sofa" }] }, model: "stub", inputTokens: 10, outputTokens: 10 };
    }) as AiJsonCall);
    const out = await generateAdVariants({ orgId: A.orgId, workspaceId: A.workspaceId, userId: A.owner.id }, A.plain[0]!.id, { count: 3, language: "English" });
    expect(out.guidance?.some((g) => g.includes("“Discount”"))).toBe(true);
    expect(prompt).toContain("What this advertiser's own tagged ads show");
    expect(prompt).toContain("Works: Ads with offer “Discount”");
  });

  it("the copilot can read it, scoped to the workspace", async () => {
    const ctx = await copilotContext({ userId: A.analyst.id, workspaceId: A.workspaceId });
    const r = await runCopilotTool(ctx, "creative_insights", { dimension: "offer" });
    expect(r.ok).toBe(true);
    const data = (r as { data: { adsTagged: number; byTag: { tag: string }[]; insights: { text: string }[] } }).data;
    expect(data.adsTagged).toBe(9);
    expect(data.byTag.every((t) => t.tag.startsWith("offer:"))).toBe(true);
    expect(data.insights.length).toBeGreaterThan(0);
    const cmp = await runCopilotTool(ctx, "creative_insights", { compareA: "offer:discount" });
    expect(cmp.ok && (cmp.data as { probABetter: number }).probABetter).toBeGreaterThan(0.9);
    expect((await runCopilotTool(ctx, "creative_insights", { compareA: "nope" })).ok).toBe(false);
  });
});

describe("competitor ads", () => {
  let acmeId = "";
  const libAd = (id: string, extra: Partial<LibraryAd> = {}): LibraryAd => ({
    libraryId: id,
    pageId: "55555",
    pageName: "Acme Sofas",
    bodies: [`Acme ad ${id}: flat 40% off`],
    titles: [`Title ${id}`],
    descriptions: [],
    captions: ["acme.example"],
    languages: ["en"],
    platforms: ["FACEBOOK"],
    createdAt: "2026-11-01T10:00:00+0000",
    startedAt: "2026-11-01T10:00:00+0000",
    stoppedAt: null,
    euReach: 1200,
    ...extra,
  });

  it("adds competitors (editors only) and splits countries into API (EU) and link-only", async () => {
    expect((await (await as(A.analyst)).post(api("/competitors")).send({ name: "Acme", countries: ["DE"] })).status).toBe(403);
    const owner = await as(A.owner);
    const bad = await owner.post(api("/competitors")).send({ name: "Acme", countries: ["DE"], pageIds: ["acme-store"] });
    expect(bad.status).toBe(422);
    const res = await owner.post(api("/competitors")).send({ name: "Acme Sofas", countries: ["DE", "IN"], pageIds: ["https://www.facebook.com/ads/library/?view_all_page_id=55555"] });
    expect(res.status).toBe(201);
    acmeId = res.body.id;
    expect((await owner.post(api("/competitors")).send({ name: "acme sofas", countries: ["FR"] })).status).toBe(409);
    const list = (await (await as(A.analyst)).get(api("/competitors"))).body as CompetitorsDTO;
    const acme = list.competitors.find((c) => c.id === acmeId)!;
    expect(acme.pageIds).toEqual(["55555"]);
    expect(acme.countries.map((c) => [c.country, c.coverage])).toEqual([["DE", "api"], ["IN", "link_only"]]);
    expect(acme.countries[1]!.libraryUrl).toContain("view_all_page_id=55555");
    expect(acme.countries[1]!.libraryUrl).toContain("country=IN");
    expect(list.setup).toMatchObject({ metaConnected: true, sample: false, accessProblem: null });
    expect(await prisma.auditLog.count({ where: { action: "competitor.created", entityId: acmeId } })).toBe(1);
  });

  it("imports the client's competitors from onboarding (J1)", async () => {
    await prisma.clientOnboarding.create({
      data: { orgId: A.orgId, workspaceId: A.workspaceId, requiredSteps: [], tokenHash: `h-${Math.random()}`, tokenEnc: "x", expiresAt: new Date(Date.now() + 86_400_000), competitors: [{ name: "Acme Sofas" }, { name: "Zed Living", website: "https://zed.example" }] },
    });
    const owner = await as(A.owner);
    const before = (await owner.get(api("/competitors"))).body as CompetitorsDTO;
    expect(before.onboardingSuggestions).toEqual([{ name: "Zed Living", website: "https://zed.example" }]);
    const imp = await owner.post(api("/competitors/import-onboarding"));
    expect(imp.body).toEqual({ imported: 1 });
    const zed = await prisma.competitor.findFirstOrThrow({ where: { workspaceId: A.workspaceId, name: "Zed Living" } });
    expect(zed).toMatchObject({ source: "ONBOARDING", countries: ["IN"] });
    // India only: nothing to ask the API, just links.
    expect(await checkCompetitor(zed.id)).toMatchObject({ found: 0, skipped: "no EU country" });
  });

  it("reads the Ad Library with the workspace's Meta token for EU countries only; the first check is the baseline", async () => {
    const seen: { token: string; countries: string[]; pageIds?: string[] }[] = [];
    let batch: LibraryAd[] = [libAd("1"), libAd("2", { stoppedAt: "2026-11-20T10:00:00+0000" })];
    const fetcher: AdLibraryFetcher = async (token, q) => {
      seen.push({ token, countries: q.countries, pageIds: q.pageIds });
      return batch;
    };
    setAdLibraryFetcher(fetcher);
    const first = await checkCompetitor(acmeId);
    expect(first).toMatchObject({ found: 2, newAds: 0, error: null });
    expect(seen[0]).toMatchObject({ countries: ["DE"], pageIds: ["55555"] });
    expect(seen[0]!.token).toMatch(/^token-/);
    let ads = await listCompetitorAds(A.workspaceId, { competitorId: acmeId });
    expect(ads.map((a) => [a.libraryId, a.active, a.isNew]).sort()).toEqual([["1", true, false], ["2", false, false]]);
    expect(ads[0]!.libraryUrl).toMatch(/^https:\/\/www\.facebook\.com\/ads\/library\/\?id=/);

    batch = [libAd("1"), libAd("2", { stoppedAt: "2026-11-20T10:00:00+0000" }), libAd("3")];
    expect(await checkCompetitor(acmeId)).toMatchObject({ found: 3, newAds: 1 });
    ads = await listCompetitorAds(A.workspaceId, { onlyNew: true });
    expect(ads.map((a) => a.libraryId)).toEqual(["3"]);
    expect(((await (await as(A.analyst)).get(api("/competitors"))).body as CompetitorsDTO).competitors.find((c) => c.id === acmeId)!.newAds).toBe(1);
  });

  it("tags competitor ads from their text only (visual tags unknown), metered as competitors.tags", async () => {
    useStubs();
    aiCalls = [];
    await tagWorkspaceCreatives(A.workspaceId);
    const rows = await prisma.creativeTagging.findMany({ where: { competitorAdId: { not: null } } });
    expect(rows).toHaveLength(3);
    expect(rows[0]!.tags).toMatchObject({ offer: ["discount"], format: ["unknown"], people: ["unknown"], production: ["unknown"] });
    expect((rows[0]!.tags as Record<string, unknown>).colors).toBeUndefined();
    expect(aiCalls.every((c) => c.images === 0)).toBe(true);
    expect(await prisma.aiTokenLedger.count({ where: { orgId: A.orgId, feature: "competitors.tags" } })).toBeGreaterThan(0);
    const list = (await (await as(A.owner)).get(api("/competitors"))).body as CompetitorsDTO;
    expect(list.tagSummary.find((t) => t.key === "offer:discount")?.ads).toBe(3);
    const ctx = await copilotContext({ userId: A.analyst.id, workspaceId: A.workspaceId });
    const tool = await runCopilotTool(ctx, "competitor_ads", { onlyNew: true });
    expect(tool.ok).toBe(true);
    expect(JSON.stringify((tool as { data: unknown }).data)).toContain("Title 3");
  });

  it("sends one weekly digest per workspace with the new ads, then nothing until more arrive", async () => {
    const r = await sendCompetitorDigests();
    expect(r.sent).toBe(1);
    const notes = await prisma.notification.findMany({ where: { workspaceId: A.workspaceId, type: "creative.competitor_digest" } });
    expect(notes.map((n) => n.userId)).toEqual([A.owner.id]);
    expect(notes[0]!.title).toBe("1 new competitor ad this week");
    expect(notes[0]!.body).toContain("Acme Sofas: 1 new ad");
    expect(notes[0]!.link).toBe(`/w/${A.workspaceId}/creative-insights?tab=competitors`);
    expect((await sendCompetitorDigests()).sent).toBe(0);
  });

  it("explains Meta's access problem instead of failing silently", async () => {
    const { ConnectorError } = await import("@ashniva/connectors");
    setAdLibraryFetcher(async () => {
      throw new ConnectorError("PERMISSION_DENIED", "Application does not have permission");
    });
    const r = await checkCompetitor(acmeId);
    expect(r.error).toMatch(/confirm their identity/);
    const list = (await (await as(A.owner)).get(api("/competitors"))).body as CompetitorsDTO;
    expect(list.setup.accessProblem).toMatch(/facebook\.com\/ID/);
  });

  it("a sample (DEMO) Meta login gives sample ads without any call", async () => {
    const owner = await createUser();
    const { org, workspace } = await createOrg(owner);
    await createConnection(org.id, { workspaceId: workspace.id, platform: "META", mode: "DEMO" });
    const comp = await prisma.competitor.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Demo Rival", countries: ["FR"] } });
    setAdLibraryFetcher(async () => {
      throw new Error("must not be called");
    });
    expect(await checkCompetitor(comp.id)).toMatchObject({ found: 4, error: null });
    const list = (await (await as(owner)).get(`/api/workspaces/${workspace.id}/competitors`)).body as CompetitorsDTO;
    expect(list.setup.sample).toBe(true);
    expect(list.competitors[0]!.ads).toBe(4);
    // Other workspaces never see these.
    expect((await (await as(owner)).get(`/api/workspaces/${A.workspaceId}/competitors`)).status).toBe(404);
  });

  it("deletes a competitor with its ads (audited)", async () => {
    const owner = await as(A.owner);
    expect((await owner.delete(api(`/competitors/${acmeId}`))).status).toBe(204);
    expect(await prisma.competitorAd.count({ where: { competitorId: acmeId } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "competitor.deleted", entityId: acmeId } })).toBe(1);
  });
});
