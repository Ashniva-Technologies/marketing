/**
 * Fresh copy for a tired ad: 3-5 headline / primary text / description variants plus an image prompt,
 * written by AI from the ad's own copy and its landing page title, inside the platform's character limits
 * (taken from the campaign builder's spec). Variants only become a builder draft when a person asks;
 * nothing is ever published from here.
 */
import { prisma, type Prisma } from "@ashniva/db";
import {
  BUILDER_SPECS,
  VARIANT_COUNT_MAX,
  isVisible,
  newAd,
  newDraft,
  setupOptions,
  type AdCopyVariant,
  type AdVariantsDTO,
  type BuilderDraft,
  type FieldContext,
  type LevelSpec,
  type MediaField,
  type PlatformBuilderSpec,
  type TextField,
  type TextListField,
  type Values,
  type VariantDraftInput,
  type VariantFieldLimit,
  type VariantImageDTO,
  type VariantImageInput,
  type VariantRequest,
} from "@ashniva/shared";
import { z } from "zod";
import { aiGenerateImage, aiImageConfig, aiImagesAvailable, type AiImageCall } from "./ai-images";
import { meteredAiCall, clip, type AiCaller, type AiJsonCall } from "./ai-metered";
import { assertAiTokens, chargeAiUsage } from "./ai-tokens";
import { makeKey, putFile } from "./storage";
import { fetchPageText } from "./page-text";
import { creativeGuidance } from "./creative-insights";

export class VariantError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let aiOverride: AiJsonCall | null = null;
/** Swaps the model call (tests). */
export function setVariantsAi(fn: AiJsonCall | null) {
  aiOverride = fn;
}

let imageOverride: AiImageCall | null = null;
/** Swaps the image generator (tests). */
export function setVariantImageAi(fn: AiImageCall | null) {
  imageOverride = fn;
}

// ───────── Builder spec: setup and text limits ─────────

type CopyField = TextField | TextListField;

const ROLE_TESTS: [VariantFieldLimit["role"], RegExp][] = [
  ["description", /description/i],
  ["headline", /headline|title/i],
  ["primaryText", /primary|text|body|message|caption/i],
];

/** The visible AI-writable text fields of an ad level, one per role. */
export function copyFields(adSpec: LevelSpec, ctx: FieldContext): { role: VariantFieldLimit["role"]; field: CopyField }[] {
  const out: { role: VariantFieldLimit["role"]; field: CopyField }[] = [];
  for (const section of adSpec.sections) {
    if (!isVisible(section, ctx)) continue;
    for (const f of section.fields) {
      if (!f.ai || !isVisible(f, ctx) || f.key === "name") continue;
      if (f.type !== "text" && f.type !== "textarea" && f.type !== "textList") continue;
      const role = ROLE_TESTS.find(([, re]) => re.test(f.key))?.[0];
      if (role && !out.some((o) => o.role === role)) out.push({ role, field: f });
    }
  }
  return out;
}

const limitOf = (role: VariantFieldLimit["role"], f: CopyField): VariantFieldLimit => ({
  role,
  key: f.key,
  label: f.label,
  maxLength: f.maxLength ?? (role === "primaryText" ? 500 : 120),
  recommendedLength: f.recommendedLength ?? null,
});

/**
 * Start-screen choices for a new draft like the tired ad: options matching the campaign's objective first,
 * and only a setup whose ad level has text the variants can fill.
 */
export function pickSetup(spec: PlatformBuilderSpec, objective: string | null): Values | null {
  const want = (objective ?? "").toUpperCase();
  const walk = (i: number, setup: Values): Values | null => {
    if (i >= spec.setup.length) {
      const adSpec = spec.ad(setup);
      if (!adSpec) return null;
      const draft = newDraft(spec, "probe", setup);
      const group = draft.adGroups[0];
      const ad = group?.ads[0];
      const ctx: FieldContext = { setup, campaign: draft.campaign, adGroup: group?.values ?? {}, ad: ad?.values ?? {} };
      return copyFields(adSpec, ctx).length ? setup : null;
    }
    const choice = spec.setup[i]!;
    if (choice.showIf && !choice.showIf(setup)) return walk(i + 1, setup);
    const options = setupOptions(choice, setup).filter((o) => !o.disabled);
    const ordered = [...options.filter((o) => want && (o.value.toUpperCase() === want || want.includes(o.value.toUpperCase()))), ...options];
    for (const o of ordered.slice(0, 12)) {
      const hit = walk(i + 1, { ...setup, [choice.key]: o.value });
      if (hit) return hit;
    }
    return null;
  };
  return walk(0, {});
}

/** Cuts text at a word boundary to fit a hard limit. */
export function fitText(text: string, max: number) {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, "");
}

// ───────── The ad and what it says ─────────

async function loadAd(workspaceId: string, adId: string) {
  const ad = await prisma.ad.findFirst({
    where: { id: adId, adAccount: { workspaceId } },
    include: { campaign: { select: { id: true, name: true, objective: true } }, adAccount: { select: { id: true, platform: true } } },
  });
  if (!ad) throw new VariantError(404, "Ad not found.");
  return ad;
}

/** The landing page's title: from the tracked site's own page views, else fetched from the page (only on a tracked domain). */
async function landingTitle(workspaceId: string, finalUrl: string | null): Promise<string | null> {
  if (!finalUrl) return null;
  let url: URL;
  try {
    url = new URL(finalUrl);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId, archivedAt: null }, select: { id: true, domain: true } });
  const site = sites.find((s) => {
    const d = s.domain.replace(/:\d+$/, "").replace(/^www\./, "");
    return host === d || host.endsWith(`.${d}`);
  });
  if (!site) return null;
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  const seen = await prisma.siteEvent.findFirst({
    where: { propertyId: site.id, type: "pageview", path: { in: [path, `${path}/`] }, title: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { title: true },
  });
  if (seen?.title) return clip(seen.title, 200);
  const page = await fetchPageText(finalUrl, site.domain).catch(() => null);
  return page?.title ? clip(page.title, 200) : null;
}

function currentCopy(ad: { headline: string | null; body: string | null; raw: Prisma.JsonValue; preview: Prisma.JsonValue }) {
  const preview = (ad.preview ?? {}) as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.filter((x) => typeof x === "string").join(" | ") : "");
  return {
    headline: clip(ad.headline || pick(preview.headline) || pick(preview.headlines), 300),
    primaryText: clip(ad.body || pick(preview.primaryText) || pick(preview.primaryTexts) || pick(preview.body), 1200),
    description: clip(pick(preview.description) || pick(preview.descriptions), 300),
  };
}

// ───────── Generate ─────────

const SYSTEM =
  "You are a senior performance-marketing copywriter. An ad has worn out: its click-through rate fell well below its first days. Write fresh variants that test genuinely new angles (benefit, offer, social proof, urgency, problem/solution, objection handling) while staying true to the product and the landing page. Follow ad platform policies: no unverifiable superlatives, no misleading claims, no references to the viewer's personal attributes, no all-caps or clickbait. Character limits are hard limits; count spaces and stay under them. Do not repeat the old copy. Write in the language requested; for Hinglish use Hindi in Roman script mixed with common English words. The image prompt describes a fresh visual for a designer or image generator in one or two sentences (no text overlays longer than 5 words, no logos of other brands).";

export async function generateAdVariants(caller: AiCaller, adId: string, req: VariantRequest): Promise<AdVariantsDTO> {
  const ad = await loadAd(caller.workspaceId, adId);
  const spec = BUILDER_SPECS[ad.adAccount.platform];
  const setup = pickSetup(spec, ad.campaign.objective);
  if (!setup) throw new VariantError(422, "This platform's ads have no text fields the builder can fill.");
  const draft = newDraft(spec, ad.adAccountId, setup);
  const g = draft.adGroups[0]!;
  const ctx: FieldContext = { setup, campaign: draft.campaign, adGroup: g.values, ad: g.ads[0]?.values ?? {} };
  const fields = copyFields(spec.ad(setup)!, ctx);
  const limits = fields.map((f) => limitOf(f.role, f.field));
  const limitFor = (role: VariantFieldLimit["role"]) => limits.find((l) => l.role === role);

  const old = currentCopy(ad);
  const title = await landingTitle(caller.workspaceId, ad.finalUrl);
  // Creative analytics winners and losers, where we're fairly sure; never blocks the variants.
  const guidance = await creativeGuidance(caller.workspaceId).catch(() => [] as string[]);
  const describe = (role: VariantFieldLimit["role"], what: string) => {
    const l = limitFor(role);
    return l ? `${what}: at most ${l.maxLength} characters${l.recommendedLength ? `, ideally under ${l.recommendedLength}` : ""}.` : `${what}: this platform has no such field; return an empty string.`;
  };
  const schema = z.object({
    variants: z
      .array(
        z.object({
          angle: z.string().describe("The angle this variant tests, 2-5 words"),
          headline: z.string().describe(describe("headline", "Headline")),
          primaryText: z.string().describe(describe("primaryText", "Primary text / main ad text")),
          description: z.string().describe(describe("description", "Description")),
          imagePrompt: z.string().describe("One or two sentences describing a fresh image for this variant"),
        }),
      )
      .describe(`Exactly ${req.count} variants, each with a different angle`),
  });
  const prompt = [
    `Platform: ${spec.platform}. Campaign: ${clip(ad.campaign.name, 120)}${ad.campaign.objective ? ` (objective ${ad.campaign.objective})` : ""}.`,
    `Current headline: ${old.headline || "(none)"}`,
    `Current primary text: ${old.primaryText || "(none)"}`,
    old.description ? `Current description: ${old.description}` : null,
    `Landing page: ${ad.finalUrl ? clip(ad.finalUrl, 200) : "(unknown)"}${title ? `, titled "${title}"` : ""}.`,
    `Language: ${req.language}.`,
    req.angle ? `Direction from the advertiser: ${clip(req.angle, 300)}` : null,
    guidance.length ? `What this advertiser's own tagged ads show (use it, don't copy it into the ad):\n${guidance.map((g) => `- ${g}`).join("\n")}` : null,
    `Write ${req.count} variants.`,
  ]
    .filter(Boolean)
    .join("\n");

  const r = await meteredAiCall(caller, "creatives.variants", aiOverride, { schema, system: SYSTEM, prompt, maxTokens: 2500 });
  const parsed = schema.safeParse(r.data);
  const raw = parsed.success ? parsed.data.variants : [];
  const variants: AdCopyVariant[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    const out: AdCopyVariant = {
      angle: clip(v.angle, 60),
      headline: limitFor("headline") ? fitText(v.headline, limitFor("headline")!.maxLength) : "",
      primaryText: limitFor("primaryText") ? fitText(v.primaryText, limitFor("primaryText")!.maxLength) : "",
      description: limitFor("description") ? fitText(v.description, limitFor("description")!.maxLength) : "",
      imagePrompt: clip(v.imagePrompt, 400),
    };
    const key = `${out.headline}|${out.primaryText}`.toLowerCase();
    if (!out.headline && !out.primaryText) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    variants.push(out);
  }
  if (variants.length === 0) throw new VariantError(502, "The AI didn't return usable variants. Please try again.");
  return { adId: ad.id, platform: spec.platform, limits, variants: variants.slice(0, VARIANT_COUNT_MAX), landingTitle: title, imageGeneration: Boolean(imageOverride) || aiImagesAvailable(), guidance };
}

// ───────── Variant images (optional, platform switch) ─────────

/** Width and height of a PNG or JPEG, read from its header; null when unknown. */
export function imageSize(data: Buffer): { width: number; height: number } | null {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8) {
    let i = 2;
    while (i + 9 < data.length) {
      if (data[i] !== 0xff) return null;
      const marker = data[i + 1]!;
      const len = data.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

/**
 * Draws one image from a variant's image idea with the platform's image model and saves it in the creative
 * library, so it can go on the variant's ad in the builder draft. Charged in AI tokens; refused (503) when
 * the platform hasn't turned image generation on.
 */
export async function generateVariantImage(caller: AiCaller & { userId: string | null }, adId: string, input: VariantImageInput): Promise<VariantImageDTO> {
  const ad = await loadAd(caller.workspaceId, adId);
  const call = imageOverride ?? (aiImagesAvailable() ? aiGenerateImage : null);
  if (!call) throw new VariantError(503, "Image generation isn't turned on for this deployment. Copy the prompt into your image tool and upload the image instead.");
  await assertAiTokens(caller.orgId);
  const prompt = `${clip(input.prompt, 1000)}\nAn advertising image. No text longer than five words, no logos of other brands, no real people's likeness.`;
  const image = await call(prompt, { aspectRatio: input.aspectRatio });
  if (!/^image\/(png|jpeg|webp)$/.test(image.mimeType) || image.data.length === 0) throw new VariantError(502, "The image generator returned an unusable file. Please try again.");
  const ext = image.mimeType === "image/jpeg" ? "jpg" : image.mimeType.slice(6);
  const name = clip(`AI image – ${ad.name}`, 150) + `.${ext}`;
  const stored = await putFile(makeKey(`creatives/${caller.orgId}`, name), image.data, image.mimeType);
  const size = imageSize(image.data);
  const creative = await prisma.creative.create({
    data: {
      orgId: caller.orgId,
      workspaceId: caller.workspaceId,
      name,
      type: "IMAGE",
      mimeType: image.mimeType,
      sizeBytes: image.data.length,
      width: size?.width ?? null,
      height: size?.height ?? null,
      storageKey: stored.key,
      url: stored.url,
      tags: ["ai-generated", "variant"],
      uploadedById: caller.userId,
    },
  });
  await chargeAiUsage({ orgId: caller.orgId, feature: "creatives.variantImage", model: image.model, inputTokens: 0, outputTokens: aiImageConfig()?.tokens ?? 10_000, userId: caller.userId, workspaceId: caller.workspaceId });
  return { creativeId: creative.id, url: creative.url, name: creative.name, width: creative.width, height: creative.height };
}

// ───────── Into the builder, as a draft ─────────

function setCopy(values: Values, f: CopyField, texts: string[]) {
  const clean = texts.map((t) => fitText(t, f.maxLength ?? 500)).filter(Boolean);
  if (f.type === "textList") {
    const list = clean.slice(0, f.max);
    values[f.key] = f.pinnable ? list.map((text) => ({ text, pin: null })) : list;
  } else {
    values[f.key] = clean[0] ?? "";
  }
}

/** A new builder draft like the tired ad, with one ad per variant (or one ad holding all of them where the platform mixes texts itself). */
export async function createVariantDraft(caller: AiCaller & { userId: string }, adId: string, input: VariantDraftInput) {
  const ad = await loadAd(caller.workspaceId, adId);
  const spec = BUILDER_SPECS[ad.adAccount.platform];
  const setup = pickSetup(spec, ad.campaign.objective);
  if (!setup) throw new VariantError(422, "This platform's ads have no text fields the builder can fill.");
  const draft: BuilderDraft = newDraft(spec, ad.adAccountId, setup, clip(`${ad.campaign.name} – new variants`, 200));
  const group = draft.adGroups[0]!;
  const adSpec = spec.ad(setup)!;
  const ctxFor = (values: Values): FieldContext => ({ setup, campaign: draft.campaign, adGroup: group.values, ad: values });
  const fields = copyFields(adSpec, ctxFor(group.ads[0]?.values ?? {}));
  const byRole = (role: VariantFieldLimit["role"]) => fields.find((f) => f.role === role)?.field;
  const urlField = adSpec.sections.flatMap((s) => s.fields).find((f) => f.type === "url" && isVisible(f, ctxFor(group.ads[0]?.values ?? {})));
  const variants = input.variants;
  // Platforms that rotate several texts inside one ad (a headline list of 3+, like responsive search ads) get one ad with all of them.
  const headline = byRole("headline");
  const mixesItself = headline?.type === "textList" && headline.min >= 2;

  // Images picked for the variants (generated or uploaded): only this workspace's own library images.
  const wanted = [...new Set(variants.map((v) => v.imageCreativeId).filter((x): x is string => Boolean(x)))];
  const images = wanted.length ? await prisma.creative.findMany({ where: { id: { in: wanted }, workspaceId: caller.workspaceId, type: "IMAGE" }, select: { id: true } }) : [];
  if (images.length !== wanted.length) throw new VariantError(422, "One of the chosen images isn't in this workspace's creative library.");
  const imageField = adSpec.sections.flatMap((s) => s.fields).find((f): f is MediaField => f.type === "media" && f.accept.includes("IMAGE") && isVisible(f, ctxFor(group.ads[0]?.values ?? {})));

  const fill = (values: Values, list: typeof variants) => {
    for (const role of ["headline", "primaryText", "description"] as const) {
      const f = byRole(role);
      if (f) setCopy(values, f, list.map((v) => v[role]).filter(Boolean));
    }
    if (urlField && ad.finalUrl && !values[urlField.key]) values[urlField.key] = ad.finalUrl;
    const ids = list.map((v) => v.imageCreativeId).filter((x): x is string => Boolean(x));
    if (imageField && ids.length) values[imageField.key] = [...new Set(ids)].slice(0, imageField.max);
  };

  group.ads = [];
  if (mixesItself) {
    const one = newAd(spec, draft, group);
    if (one) {
      fill(one.values, variants);
      group.ads.push(one);
    }
  } else {
    for (const [i, v] of variants.slice(0, spec.maxAds).entries()) {
      const one = newAd(spec, draft, group);
      if (!one) break;
      one.values.name = clip(`${ad.name} – ${v.angle || `variant ${i + 1}`}`, 120);
      fill(one.values, [v]);
      group.ads.push(one);
    }
  }
  const saved = await prisma.campaignDraft.create({
    data: {
      orgId: caller.orgId,
      workspaceId: caller.workspaceId,
      name: String(draft.campaign.name || "New variants"),
      payload: draft as unknown as Prisma.InputJsonValue,
      createdById: caller.userId,
    },
  });
  return { draftId: saved.id, href: `/w/${caller.workspaceId}/campaigns/new?draft=${saved.id}` };
}
