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
  type PlatformBuilderSpec,
  type TextField,
  type TextListField,
  type Values,
  type VariantDraftInput,
  type VariantFieldLimit,
  type VariantRequest,
} from "@ashniva/shared";
import { z } from "zod";
import { meteredAiCall, clip, type AiCaller, type AiJsonCall } from "./ai-metered";
import { fetchPageText } from "./page-text";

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
  return { adId: ad.id, platform: spec.platform, limits, variants: variants.slice(0, VARIANT_COUNT_MAX), landingTitle: title };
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

  const fill = (values: Values, list: typeof variants) => {
    for (const role of ["headline", "primaryText", "description"] as const) {
      const f = byRole(role);
      if (f) setCopy(values, f, list.map((v) => v[role]).filter(Boolean));
    }
    if (urlField && ad.finalUrl && !values[urlField.key]) values[urlField.key] = ad.finalUrl;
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
