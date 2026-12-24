/**
 * Creative fatigue and AI copy variants: tired ads are found per workspace (never another's), alerted once
 * per tired stretch, cleared on recovery; variants respect the builder's limits, are metered, and only ever
 * become a builder draft. The model is always a stub.
 */
import { checkCreativeFatigue, listFatiguedAds, refreshWorkspaceFatigue, setVariantImageAi, setVariantsAi, type AiJsonCall } from "@ashniva/core";
import { prisma, type Ad, type Campaign } from "@ashniva/db";
import { addDays, alertGroupOf, type BuilderDraft } from "@ashniva/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createConnection, createOrg, createUser } from "../helpers/factories";

const today = () => new Date().toISOString().slice(0, 10);

async function adIn(adAccountId: string, platform: "META" | "GOOGLE", name: string, opts: { objective?: string; finalUrl?: string } = {}) {
  const c = await prisma.campaign.create({ data: { adAccountId, platform, externalId: `c-${Math.random()}`, name: `${name} campaign`, status: "ACTIVE", objective: opts.objective ?? null } });
  const g = await prisma.adGroup.create({ data: { adAccountId, campaignId: c.id, externalId: `g-${Math.random()}`, name: "Set", status: "ACTIVE" } });
  const ad = await prisma.ad.create({ data: { adAccountId, campaignId: c.id, adGroupId: g.id, externalId: `a-${Math.random()}`, name, status: "ACTIVE", headline: `${name} — old headline`, body: "Old body copy that wore out", finalUrl: opts.finalUrl ?? null } });
  return { c, ad };
}

/** Daily AD rows for `n` days ending today: CTR 2% then `late` from day `turn`, flat spend (so CPC rises as CTR falls). */
async function history(ad: Ad, c: Campaign, opts: { n?: number; turn?: number; late?: number; reach?: boolean; platform?: "META" | "GOOGLE" } = {}) {
  const n = opts.n ?? 12;
  for (let i = 0; i < n; i++) {
    const ctr = i < (opts.turn ?? 7) ? 0.02 : (opts.late ?? 0.012);
    await prisma.metricDaily.create({
      data: { date: new Date(`${addDays(today(), i - (n - 1))}T00:00:00Z`), level: "AD", entityId: ad.id, adAccountId: ad.adAccountId, campaignId: c.id, platform: opts.platform ?? "META", impressions: 5000, clicks: Math.round(5000 * ctr), spend: 500, reach: opts.reach ? (i < (opts.turn ?? 7) ? 4500 : 2000) : null },
    });
  }
}

let A: { orgId: string; workspaceId: string; owner: { id: string }; analyst: { id: string }; manager: { id: string }; tired: { c: Campaign; ad: Ad }; healthy: { c: Campaign; ad: Ad }; google: { c: Campaign; ad: Ad } };
let B: { orgId: string; workspaceId: string; owner: { id: string }; tired: { c: Campaign; ad: Ad } };

beforeAll(async () => {
  await resetDb();
  const owner = await createUser();
  const { org, workspace } = await createOrg(owner);
  await prisma.workspace.update({ where: { id: workspace.id }, data: { timezone: "UTC" } });
  const [analyst, manager] = [await createUser(), await createUser()];
  await addMember(org.id, analyst, "ANALYST", [workspace.id]);
  await addMember(org.id, manager, "MANAGER", [workspace.id]);
  const meta = await createConnection(org.id, { workspaceId: workspace.id, platform: "META" });
  const goog = await createConnection(org.id, { workspaceId: workspace.id, platform: "GOOGLE" });
  const tired = await adIn(meta.adAccount.id, "META", "Diwali sale", { objective: "OUTCOME_LEADS", finalUrl: "https://acme.example/diwali?utm_source=fb" });
  const healthy = await adIn(meta.adAccount.id, "META", "Evergreen");
  const google = await adIn(goog.adAccount.id, "GOOGLE", "Search brand", { objective: "SEARCH" });
  await history(tired.ad, tired.c, { reach: true });
  await history(healthy.ad, healthy.c, { late: 0.019 });
  await history(google.ad, google.c, { platform: "GOOGLE" });
  const site = await prisma.siteProperty.create({ data: { orgId: org.id, workspaceId: workspace.id, name: "Acme", domain: "acme.example", publicKey: `pk_${Math.random()}` } });
  await prisma.siteEvent.create({ data: { propertyId: site.id, visitorId: "v", sessionId: "s", type: "pageview", path: "/diwali", title: "Diwali Mega Sale – 40% off sofas" } });
  await prisma.lead.create({ data: { orgId: org.id, workspaceId: workspace.id, platform: "META", externalId: "l1", adId: tired.ad.id, name: "Ravi Hiddenname", email: "ravi.hidden@example.com", fields: {}, createdTime: new Date() } });
  A = { orgId: org.id, workspaceId: workspace.id, owner, analyst, manager, tired, healthy, google };

  const ownerB = await createUser();
  const b = await createOrg(ownerB);
  const metaB = await createConnection(b.org.id, { workspaceId: b.workspace.id, platform: "META" });
  const tiredB = await adIn(metaB.adAccount.id, "META", "Zebra promo");
  await history(tiredB.ad, tiredB.c);
  B = { orgId: b.org.id, workspaceId: b.workspace.id, owner: ownerB, tired: tiredB };
}, 120_000);

afterEach(() => {
  setVariantsAi(null);
  setVariantImageAi(null);
  vi.restoreAllMocks();
});

const api = (p: string) => `/api/workspaces/${A.workspaceId}${p}`;

describe("detecting tired ads", () => {
  it("finds the tired ads of a workspace and nothing from another", async () => {
    const run = await refreshWorkspaceFatigue(A.workspaceId);
    expect(run.fresh.sort()).toEqual([A.tired.ad.id, A.google.ad.id].sort());
    const list = await listFatiguedAds(A.workspaceId);
    const tired = list.find((x) => x.adId === A.tired.ad.id)!;
    expect(tired).toMatchObject({ campaignId: A.tired.c.id, platform: "META", since: addDays(today(), -4) });
    expect(tired.reason).toMatch(/^CTR down 40% against its first 3 days/);
    expect(tired.reason).toContain("frequency up");
    expect(list.some((x) => x.adId === A.healthy.ad.id)).toBe(false);
    expect(list.some((x) => x.adId === B.tired.ad.id)).toBe(false);
  });

  it("GET /creatives/fatigue lists them for anyone who can view, filtered by campaign, and refuses foreign campaigns", async () => {
    const analyst = await as(A.analyst);
    const all = await analyst.get(api("/creatives/fatigue"));
    expect(all.status).toBe(200);
    expect(all.body.map((x: { adId: string }) => x.adId).sort()).toEqual([A.tired.ad.id, A.google.ad.id].sort());
    expect(JSON.stringify(all.body)).not.toContain("Zebra");
    const one = await analyst.get(api(`/creatives/fatigue?campaignId=${A.google.c.id}`));
    expect(one.body.map((x: { adId: string }) => x.adId)).toEqual([A.google.ad.id]);
    expect((await analyst.get(api(`/creatives/fatigue?campaignId=${B.tired.c.id}`))).status).toBe(404);
    expect((await (await as(B.owner)).get(api("/creatives/fatigue"))).status).toBe(404);
  });

  it("alerts once per tired stretch, as a creative alert type, and again after recovery and a new decline", async () => {
    await checkCreativeFatigue();
    const notes = await prisma.notification.findMany({ where: { workspaceId: A.workspaceId, type: "creative.fatigue" } });
    expect(notes.map((n) => n.userId).sort()).toEqual([A.owner.id, A.manager.id].sort());
    expect(notes[0]!.title).toBe("2 ads are wearing out");
    expect(notes[0]!.body).toContain("Diwali sale");
    expect(notes[0]!.link).toBe(`/w/${A.workspaceId}/creatives`);
    expect(alertGroupOf("creative.fatigue")).toBe("creatives");
    expect(await prisma.notification.count({ where: { workspaceId: B.workspaceId, type: "creative.fatigue" } })).toBe(1);

    await checkCreativeFatigue();
    expect(await prisma.notification.count({ where: { workspaceId: A.workspaceId, type: "creative.fatigue" } })).toBe(2);

    // Google ad recovers: the row closes.
    await prisma.metricDaily.updateMany({ where: { entityId: A.google.ad.id, date: { gte: new Date(`${addDays(today(), -4)}T00:00:00Z`) } }, data: { clicks: 100 } });
    await refreshWorkspaceFatigue(A.workspaceId);
    expect((await prisma.adFatigue.findUniqueOrThrow({ where: { adId: A.google.ad.id } })).clearedAt).not.toBeNull();
    // …and wears out again: a fresh stretch, a fresh alert.
    await prisma.metricDaily.updateMany({ where: { entityId: A.google.ad.id, date: { gte: new Date(`${addDays(today(), -4)}T00:00:00Z`) } }, data: { clicks: 50 } });
    await checkCreativeFatigue();
    const again = await prisma.notification.findMany({ where: { workspaceId: A.workspaceId, type: "creative.fatigue" }, orderBy: { createdAt: "desc" } });
    expect(again).toHaveLength(4);
    expect(again[0]!.title).toBe("An ad is wearing out: Search brand");
  });

  it("skips organizations that are locked", async () => {
    await prisma.organization.update({ where: { id: B.orgId }, data: { plan: "TRIAL", subscriptionStatus: "EXPIRED", trialEndsAt: new Date(Date.now() - 86_400_000) } });
    await prisma.adFatigue.deleteMany({ where: { workspaceId: B.workspaceId } });
    await checkCreativeFatigue();
    expect(await prisma.adFatigue.count({ where: { workspaceId: B.workspaceId } })).toBe(0);
    await prisma.organization.update({ where: { id: B.orgId }, data: { plan: "AGENCY", subscriptionStatus: "ACTIVE", trialEndsAt: null } });
  });
});

// ───────── Variants ─────────

function variantStub(variants: { headline: string; primaryText: string; description: string }[]) {
  const prompts: string[] = [];
  const fn = vi.fn(async (opts: { prompt: string }) => {
    prompts.push(opts.prompt);
    return { data: { variants: variants.map((v, i) => ({ ...v, angle: `Angle ${i + 1}`, imagePrompt: `A bright living room, sofa ${i + 1}` })) }, model: "stub-model", inputTokens: 700, outputTokens: 300 };
  });
  setVariantsAi(fn as unknown as AiJsonCall);
  return { fn, prompts };
}

const long = "Festive comfort for every home — sofas that make Diwali evenings feel special, now with free delivery and easy EMI";

describe("AI variants", () => {
  it("writes variants from the old copy and the landing page title, clipped to the platform's limits, and charges tokens", async () => {
    const { prompts } = variantStub([
      { headline: "Headline one for Diwali", primaryText: "Text one", description: "Desc one" },
      { headline: "Headline two for Diwali", primaryText: "Text two", description: "Desc two" },
      { headline: "Headline three", primaryText: "Text three", description: "Desc three" },
    ]);
    const res = await (await as(A.owner)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants`)).send({ count: 3, language: "Hinglish" });
    expect(res.status).toBe(200);
    expect(res.body.variants).toHaveLength(3);
    expect(res.body.landingTitle).toBe("Diwali Mega Sale – 40% off sofas");
    expect(res.body.limits.map((l: { role: string; maxLength: number }) => [l.role, l.maxLength])).toEqual([["primaryText", 1024], ["headline", 255], ["description", 255]]);
    expect(prompts[0]).toContain("Diwali sale — old headline");
    expect(prompts[0]).toContain("Diwali Mega Sale – 40% off sofas");
    // Hinglish is no longer offered: a page opened before that gets English.
    expect(prompts[0]).toContain("Language: English");
    for (const secret of ["Ravi", "Hiddenname", "ravi.hidden"]) expect(prompts[0]).not.toContain(secret);
    expect(await prisma.aiTokenLedger.count({ where: { orgId: A.orgId, feature: "creatives.variants" } })).toBe(1);
  });

  it("keeps Google headlines within 30 characters and descriptions within 90", async () => {
    variantStub([
      { headline: long, primaryText: "", description: long },
      { headline: "Sofas from ₹9,999", primaryText: "", description: "Free delivery this Diwali." },
      { headline: "Sofas from ₹9,999", primaryText: "", description: "Duplicate is dropped" },
    ]);
    const res = await (await as(A.manager)).post(api(`/creatives/fatigue/${A.google.ad.id}/variants`)).send({ count: 3 });
    expect(res.status).toBe(200);
    expect(res.body.variants).toHaveLength(2);
    for (const v of res.body.variants) {
      expect(v.headline.length).toBeLessThanOrEqual(30);
      expect(v.description.length).toBeLessThanOrEqual(90);
      expect(v.primaryText).toBe("");
    }
  });

  it("is refused to view-only roles, for another workspace's ad, and without AI", async () => {
    variantStub([{ headline: "h", primaryText: "p", description: "d" }]);
    expect((await (await as(A.analyst)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants`)).send({})).status).toBe(403);
    expect((await (await as(A.owner)).post(api(`/creatives/fatigue/${B.tired.ad.id}/variants`)).send({})).status).toBe(404);
    expect((await (await as(A.owner)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants`)).send({ count: 9 })).status).toBe(422);
    setVariantsAi(null);
    expect((await (await as(A.owner)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants`)).send({})).status).toBe(503);
  });

  it("puts variants into the builder as a draft (one ad each on Meta), never publishing anything", async () => {
    const campaignsBefore = await prisma.campaign.count();
    const owner = await as(A.owner);
    const res = await owner.post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/draft`)).send({
      variants: [
        { headline: "Sofas that feel like Diwali", primaryText: "Free delivery on every sofa.", description: "Easy EMI", angle: "Offer", imagePrompt: "x" },
        { headline: "Loved by 10,000 homes", primaryText: "See why families pick us.", description: "4.8 rated", angle: "Social proof" },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.body.href).toBe(`/w/${A.workspaceId}/campaigns/new?draft=${res.body.draftId}`);
    const draft = await prisma.campaignDraft.findUniqueOrThrow({ where: { id: res.body.draftId } });
    expect(draft).toMatchObject({ workspaceId: A.workspaceId, status: "DRAFT", createdById: A.owner.id });
    const payload = draft.payload as unknown as BuilderDraft;
    expect(payload).toMatchObject({ platform: "META", adAccountId: A.tired.ad.adAccountId, setup: { objective: "OUTCOME_LEADS" } });
    const ads = payload.adGroups[0]!.ads;
    expect(ads).toHaveLength(2);
    expect(ads[0]!.values).toMatchObject({ headlines: ["Sofas that feel like Diwali"], primaryTexts: ["Free delivery on every sofa."], descriptions: ["Easy EMI"] });
    expect(ads[1]!.values.headlines).toEqual(["Loved by 10,000 homes"]);
    expect(await prisma.campaign.count()).toBe(campaignsBefore);
    expect((await owner.get(api(`/drafts/${res.body.draftId}`))).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "creative.variants_draft", workspaceId: A.workspaceId } })).toBe(1);
  });

  it("puts all Google headlines into one responsive ad, and refuses analysts and foreign ads", async () => {
    const owner = await as(A.owner);
    const res = await owner.post(api(`/creatives/fatigue/${A.google.ad.id}/variants/draft`)).send({
      variants: [
        { headline: "Sofas from ₹9,999", primaryText: "", description: "Free delivery this Diwali." },
        { headline: "Diwali sofa sale", primaryText: "", description: "Easy EMI on every sofa." },
        { headline: "Book a free home visit", primaryText: "", description: "Our designer comes to you." },
      ],
    });
    expect(res.status).toBe(201);
    const payload = (await prisma.campaignDraft.findUniqueOrThrow({ where: { id: res.body.draftId } })).payload as unknown as BuilderDraft;
    expect(payload.setup.campaignType).toBe("SEARCH");
    const ads = payload.adGroups[0]!.ads;
    expect(ads).toHaveLength(1);
    expect((ads[0]!.values.headlines as { text: string }[]).map((h) => (typeof h === "string" ? h : h.text))).toEqual(["Sofas from ₹9,999", "Diwali sofa sale", "Book a free home visit"]);
    const body = { variants: [{ headline: "h", primaryText: "p", description: "d" }] };
    expect((await (await as(A.analyst)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/draft`)).send(body)).status).toBe(403);
    expect((await owner.post(api(`/creatives/fatigue/${B.tired.ad.id}/variants/draft`)).send(body)).status).toBe(404);
  });
});

describe("variant images", () => {
  /** A real 1×1 PNG, so the size is read from its header. */
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

  it("without the platform switch, says so and points to copy-the-prompt + upload", async () => {
    const res = await (await as(A.owner)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/image`)).send({ prompt: "A cosy sofa in warm Diwali light" });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("AI_IMAGES_OFF");
    expect(res.body.error.message).toMatch(/upload the image/);
  });

  it("generates an image into the creative library, charges tokens, and puts it on the variant's ad in the draft", async () => {
    const gen = vi.fn(async () => ({ mimeType: "image/png", data: PNG, model: "image-stub" }));
    setVariantImageAi(gen);
    const before = (await prisma.organization.findUniqueOrThrow({ where: { id: A.orgId } })).aiTokenBalance;
    const owner = await as(A.owner);
    const res = await owner.post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/image`)).send({ prompt: "A cosy sofa in warm Diwali light", aspectRatio: "4:5" });
    expect(res.status).toBe(201);
    expect(gen).toHaveBeenCalledWith(expect.stringContaining("A cosy sofa in warm Diwali light"), { aspectRatio: "4:5" });
    const creative = await prisma.creative.findUniqueOrThrow({ where: { id: res.body.creativeId } });
    expect(creative).toMatchObject({ workspaceId: A.workspaceId, type: "IMAGE", mimeType: "image/png", width: 1, height: 1, tags: ["ai-generated", "variant"] });
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: A.orgId } })).aiTokenBalance).toBe(before - 10_000);
    expect(await prisma.aiTokenLedger.count({ where: { orgId: A.orgId, feature: "creatives.variantImage" } })).toBe(1);

    // An uploaded image works the same way: any image of this workspace's library.
    const uploaded = await prisma.creative.create({ data: { orgId: A.orgId, workspaceId: A.workspaceId, name: "mine.jpg", type: "IMAGE", mimeType: "image/jpeg", sizeBytes: 10, storageKey: `k-${Math.random()}`, url: "https://files.example/mine.jpg" } });
    const draft = await owner.post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/draft`)).send({
      variants: [
        { headline: "Sofas that feel like Diwali", primaryText: "Free delivery.", description: "", angle: "Offer", imageCreativeId: res.body.creativeId },
        { headline: "Loved by 10,000 homes", primaryText: "See why.", description: "", angle: "Proof", imageCreativeId: uploaded.id },
        { headline: "No image yet", primaryText: "Add one later.", description: "", angle: "Plain" },
      ],
    });
    expect(draft.status).toBe(201);
    const ads = ((await prisma.campaignDraft.findUniqueOrThrow({ where: { id: draft.body.draftId } })).payload as unknown as BuilderDraft).adGroups[0]!.ads;
    const media = (values: Record<string, unknown>) => Object.values(values).filter((v) => Array.isArray(v) && v.some((x) => typeof x === "string" && (x === res.body.creativeId || x === uploaded.id)));
    expect(media(ads[0]!.values)).toEqual([[res.body.creativeId]]);
    expect(media(ads[1]!.values)).toEqual([[uploaded.id]]);
    expect(media(ads[2]!.values)).toEqual([]);

    // Another workspace's image is refused.
    const foreign = await prisma.creative.create({ data: { orgId: B.orgId, workspaceId: B.workspaceId, name: "theirs.jpg", type: "IMAGE", mimeType: "image/jpeg", sizeBytes: 10, storageKey: `k-${Math.random()}`, url: "https://files.example/theirs.jpg" } });
    const bad = await owner.post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/draft`)).send({ variants: [{ headline: "h", primaryText: "p", description: "", imageCreativeId: foreign.id }] });
    expect(bad.status).toBe(422);
  });

  it("is refused to view-only roles and for another workspace's ad", async () => {
    setVariantImageAi(async () => ({ mimeType: "image/png", data: PNG, model: "image-stub" }));
    expect((await (await as(A.analyst)).post(api(`/creatives/fatigue/${A.tired.ad.id}/variants/image`)).send({ prompt: "A sofa" })).status).toBe(403);
    expect((await (await as(A.owner)).post(api(`/creatives/fatigue/${B.tired.ad.id}/variants/image`)).send({ prompt: "A sofa" })).status).toBe(404);
  });
});
