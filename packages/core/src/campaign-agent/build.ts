/**
 * Building one platform's drafts from the plan: the builder's own start (pickSetup/newDraft), every value checked
 * against the spec (fillFromSpec), places and interests looked up on the platform (searchTargeting), copy and
 * keywords written by the model (metered as agent.build), an image from the creative library, up to two AI repair
 * rounds for what validateDraft still flags, then a normal CampaignDraft row the builder can open.
 */
import { prisma, Prisma } from "@ashniva/db";
import {
  BUILDER_SPECS,
  COUNTRIES,
  LANGUAGES,
  PLATFORM_INFO,
  isVisible,
  levelFields,
  newAd,
  newAdGroup,
  newDraft,
  previewValues,
  resolveOptions,
  setupOptions,
  validateDraft,
  listTexts,
  type AdGroupNode,
  type AgentAllocation,
  type AgentBrief,
  type AgentPlatform,
  type AgentReviewDraft,
  type BuilderDraft,
  type BuilderIssue,
  type BuilderOptions,
  type Field,
  type FieldContext,
  type LevelSpec,
  type MediaInfo,
  type PlatformBuilderSpec,
  type PreviewMedia,
  type TargetingKind,
  type TargetingSearchResult,
  type TargetingValue,
  type TextListField,
  type Values,
} from "@ashniva/shared";
import { z } from "zod";
import { aiGenerateImage, aiImageConfig, aiImagesAvailable } from "../ai-images";
import { clip, meteredAiCall, type AiCaller, type AiJsonCall } from "../ai-metered";
import { assertAiTokens, chargeAiUsage } from "../ai-tokens";
import { connectors } from "../connectors";
import { creativeGuidance } from "../creative-insights";
import { imageSize } from "../creative-variants";
import { convert } from "../fx";
import { dayInZone } from "../spend";
import { makeKey, putFile } from "../storage";
import { getConnectorAuth } from "../tokens";
import { agentImageAi } from "./infra";
import { autoSelectAccountOptions, coerceField, fillFromSpec, settleChoices, type FillContext, type LevelSlot } from "./fill-from-spec";
import { budgetLabel } from "./plan";

export type StepReporter = (step: "locations" | "audience" | "copy" | "creative" | "checks", state: "start" | "done" | "warn", detail?: string) => Promise<void>;

// ───────── The ad account and what it offers ─────────

export interface AccountKit {
  account: { id: string; name: string; platform: AgentPlatform; currency: string; timezone: string | null };
  options: BuilderOptions;
  search: (kind: TargetingKind, q: string) => Promise<TargetingSearchResult[]>;
}

export async function accountKit(workspaceId: string, adAccountId: string): Promise<AccountKit> {
  const account = await prisma.adAccount.findFirst({ where: { id: adAccountId, workspaceId }, include: { connection: true } });
  if (!account) throw new Error("The ad account in the plan is no longer in this workspace.");
  const connector = connectors().get(account.platform, account.connection.mode);
  const auth = await getConnectorAuth(account.connection);
  const ref = { externalId: account.externalId, currency: account.currency, timezone: account.timezone, meta: account.meta as Record<string, unknown> | null };
  const options = connector.getBuilderOptions ? await connector.getBuilderOptions(auth, ref).catch(() => ({}) as BuilderOptions) : {};
  const search = async (kind: TargetingKind, q: string) => (connector.searchTargeting ? connector.searchTargeting(auth, ref, kind, q).catch(() => []) : []);
  return { account: { id: account.id, name: account.name, platform: account.platform as AgentPlatform, currency: account.currency, timezone: account.timezone }, options, search };
}

// ───────── Places and interests ─────────

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Indian states and union territories, to tell "Hyderabad, Telangana" from another Hyderabad. */
const STATES = ["andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa", "gujarat", "haryana", "himachal pradesh", "jharkhand", "karnataka", "kerala", "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland", "odisha", "punjab", "rajasthan", "sikkim", "tamil nadu", "telangana", "tripura", "uttar pradesh", "uttarakhand", "west bengal", "delhi", "jammu and kashmir", "ladakh", "chandigarh", "puducherry"];

export interface ResolvedPlaces {
  values: TargetingValue[];
  notes: string[];
  missing: string[];
}

/**
 * Brief places → the platform's location targets. Exact name matches only; among several, the one in the brief's
 * country (and state, when the brief names one) wins, and the pick is noted for the review's "why".
 */
export async function resolvePlaces(search: AccountKit["search"], places: { name: string; countryCode?: string }[], defaultCountry: string, hintText: string): Promise<ResolvedPlaces> {
  const values: TargetingValue[] = [];
  const notes: string[] = [];
  const missing: string[] = [];
  const hint = norm(hintText);
  const statesInBrief = STATES.filter((s) => hint.includes(s));
  for (const place of places) {
    const want = norm(place.name);
    const country = (place.countryCode ?? defaultCountry).toUpperCase();
    const results = await search("location", place.name);
    let exact = results.filter((r) => norm(r.name) === want);
    if (!exact.length) exact = results.filter((r) => norm(r.name).startsWith(want) && want.length >= 4);
    const countryHit = COUNTRIES.find((c) => norm(c.name) === want || c.code.toLowerCase() === want);
    if (!exact.length && countryHit) exact = [{ id: countryHit.code, name: countryHit.name, type: "country" }];
    if (!exact.length) {
      missing.push(place.name);
      continue;
    }
    let pool = exact.filter((r) => !r.countryCode || r.countryCode.toUpperCase() === country || (r.type === "country" && r.id.toUpperCase() === country));
    if (!pool.length) pool = exact;
    if (pool.length > 1 && statesInBrief.length) {
      const inState = pool.filter((r) => statesInBrief.some((s) => norm(r.detail ?? "").includes(s)));
      if (inState.length) pool = inState;
    }
    // A city over a region of the same name ("Delhi"), as people usually mean the city.
    const order = ["city", "subcity", "neighborhood", "region", "country"];
    pool.sort((a, b) => (order.indexOf(a.type ?? "") + 10) % 10 - ((order.indexOf(b.type ?? "") + 10) % 10));
    const pick = pool[0]!;
    if (exact.length > 1) notes.push(`${place.name}: picked ${pick.name}${pick.detail ? ` (${pick.detail})` : ""} out of ${exact.length} matches.`);
    if (!values.some((v) => v.id === pick.id)) values.push({ id: pick.id, name: pick.name, ...(pick.type ? { type: pick.type } : {}), ...(pick.countryCode ? { countryCode: pick.countryCode } : {}) });
  }
  return { values, notes, missing };
}

/** Interest names from the model → the platform's interest targets (first close match each). */
export async function resolveInterests(search: AccountKit["search"], names: string[], max = 10): Promise<TargetingValue[]> {
  const out: TargetingValue[] = [];
  for (const name of names.slice(0, max)) {
    const results = await search("interest", name);
    const hit = results.find((r) => norm(r.name) === norm(name)) ?? results.find((r) => norm(r.name).includes(norm(name)) || norm(name).includes(norm(r.name)));
    if (hit && !out.some((o) => o.id === hit.id)) out.push({ id: hit.id, name: hit.name, ...(hit.type ? { type: hit.type } : {}) });
  }
  return out;
}

// ───────── Images ─────────

/** The library image whose ads clicked best (CTR, 1,000+ impressions, last 90 days); else a brand-kit or square image; else the newest. */
export async function pickLibraryImage(workspaceId: string, now = new Date()): Promise<{ id: string; url: string; why: string } | null> {
  const images = await prisma.creative.findMany({ where: { workspaceId, type: "IMAGE" }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, url: true, width: true, height: true, tags: true, name: true } });
  if (!images.length) return null;
  const ids = new Set(images.map((i) => i.id));
  const ads = await prisma.ad.findMany({ where: { adAccount: { workspaceId }, preview: { not: Prisma.DbNull } }, select: { id: true, preview: true }, orderBy: { createdAt: "desc" }, take: 1000 });
  const adsOf = new Map<string, string[]>();
  for (const ad of ads) {
    const media = (ad.preview as { media?: Record<string, unknown> } | null)?.media ?? {};
    for (const id of Object.keys(media)) if (ids.has(id)) adsOf.set(id, [...(adsOf.get(id) ?? []), ad.id]);
  }
  if (adsOf.size) {
    const rows = await prisma.metricDaily.groupBy({ by: ["entityId"], where: { level: "AD", entityId: { in: [...adsOf.values()].flat() }, date: { gte: new Date(now.getTime() - 90 * 86_400_000) } }, _sum: { clicks: true, impressions: true } });
    const byAd = new Map(rows.map((r) => [r.entityId, r._sum]));
    let best: { id: string; ctr: number } | null = null;
    for (const [id, adIds] of adsOf) {
      const clicks = adIds.reduce((a, x) => a + (byAd.get(x)?.clicks ?? 0), 0);
      const impressions = adIds.reduce((a, x) => a + (byAd.get(x)?.impressions ?? 0), 0);
      if (impressions < 1000) continue;
      const ctr = clicks / impressions;
      if (!best || ctr > best.ctr) best = { id, ctr };
    }
    if (best) {
      const img = images.find((i) => i.id === best!.id)!;
      return { id: img.id, url: img.url, why: `Image “${clip(img.name, 40)}” had your best click rate (${(best.ctr * 100).toFixed(2)}%) in the last 90 days.` };
    }
  }
  const squareish = (i: (typeof images)[number]) => i.width && i.height && Math.abs(i.width / i.height - 1) < 0.3;
  const pick = images.find((i) => i.tags.includes("brand-kit") && squareish(i)) ?? images.find(squareish) ?? images[0]!;
  return { id: pick.id, url: pick.url, why: `Image “${clip(pick.name, 40)}” from your creative library (no ad history to compare yet).` };
}

/** One AI image saved to the library, only when the platform turned image generation on (charged in tokens). */
async function generateImage(caller: AiCaller, brief: AgentBrief): Promise<{ id: string; url: string; why: string } | null> {
  const call = agentImageAi() ?? (aiImagesAvailable() ? aiGenerateImage : null);
  if (!call) return null;
  await assertAiTokens(caller.orgId);
  const prompt = `An advertising photo for ${clip(brief.product ?? "a local business", 200)}${brief.offer ? `, ${clip(brief.offer, 150)}` : ""}. No text longer than five words, no logos of other brands, no real people's likeness.`;
  const image = await call(prompt, { aspectRatio: "1:1" });
  if (!/^image\/(png|jpeg|webp)$/.test(image.mimeType) || image.data.length === 0) return null;
  const ext = image.mimeType === "image/jpeg" ? "jpg" : image.mimeType.slice(6);
  const name = `${clip(`AI image – ${brief.product ?? "campaign"}`, 120)}.${ext}`;
  const stored = await putFile(makeKey(`creatives/${caller.orgId}`, name), image.data, image.mimeType);
  const size = imageSize(image.data);
  const creative = await prisma.creative.create({
    data: { orgId: caller.orgId, workspaceId: caller.workspaceId, name, type: "IMAGE", mimeType: image.mimeType, sizeBytes: image.data.length, width: size?.width ?? null, height: size?.height ?? null, storageKey: stored.key, url: stored.url, tags: ["ai-generated", "agent"], uploadedById: caller.userId ?? null },
  });
  await chargeAiUsage({ orgId: caller.orgId, feature: "agent.build", model: image.model, inputTokens: 0, outputTokens: aiImageConfig()?.tokens ?? 10_000, userId: caller.userId ?? null, workspaceId: caller.workspaceId });
  return { id: creative.id, url: creative.url, why: "No image in your library, so Ashniva drew one. Check it before launching." };
}

// ───────── Model fields ─────────

/** Fields the model may write besides those marked `ai` in the spec. */
const AGENT_AI_KEYS = new Set(["name", "cta", "path1", "path2", "negativeKeywords", "longHeadline"]);
const AI_TYPES = new Set<Field["type"]>(["text", "textarea", "textList", "keywords", "select", "radio", "segmented", "cards", "targeting"]);

/** The visible fields of a level the model writes. */
export function aiFieldsOf(level: LevelSpec | null, ctx: FieldContext): Field[] {
  if (!level) return [];
  const out: Field[] = [];
  for (const section of level.sections) {
    if (!isVisible(section, ctx)) continue;
    for (const f of section.fields) {
      if (!isVisible(f, ctx) || !AI_TYPES.has(f.type)) continue;
      if (!f.ai && !AGENT_AI_KEYS.has(f.key)) continue;
      if (f.type === "targeting" && f.kind !== "interest") continue;
      out.push(f);
    }
  }
  return out;
}

const listTarget = (f: TextListField) => Math.max(f.min, Math.min(f.max, f.maxLength <= 30 ? 10 : 3));

function aiSchemaFor(f: Field, ctx: FieldContext): z.ZodType | null {
  const purpose = f.ai?.purpose ?? f.label;
  switch (f.type) {
    case "text":
    case "textarea":
      return z.string().describe(`${f.label}: ${purpose}. At most ${f.maxLength ?? 200} characters${f.recommendedLength ? `, ideally under ${f.recommendedLength}` : ""}.`);
    case "textList":
      return z.array(z.string()).describe(`${f.label}: ${purpose}. ${listTarget(f)} different items, each at most ${f.maxLength} characters${f.recommendedLength ? ` (ideally under ${f.recommendedLength})` : ""}.`);
    case "keywords":
      return z
        .array(z.object({ text: z.string(), matchType: z.enum(f.matchTypes as [string, ...string[]]) }))
        .describe(f.negative ? "3 to 8 negative keywords (searches that should never show the ad, e.g. free, jobs)" : "10 to 20 search keywords people type for this, mostly PHRASE and EXACT, each under 80 characters");
    case "select":
    case "radio":
    case "segmented":
    case "cards": {
      const values = resolveOptions(f, ctx).map((o) => o.value);
      return values.length ? z.enum(values as [string, ...string[]]).describe(`${f.label}: the best choice`) : null;
    }
    case "targeting":
      return z.array(z.string()).describe(`${f.label}: 3 to 8 interest names as the platform calls them (in English)`);
    default:
      return null;
  }
}

function shapeOf(fields: Field[], ctx: FieldContext) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of fields) {
    const s = aiSchemaFor(f, ctx);
    if (s) shape[f.key] = s;
  }
  return shape;
}

// ───────── Building one platform ─────────

export interface BuildInput {
  caller: AiCaller;
  ai: AiJsonCall | null;
  workspace: { id: string; orgId: string; currency: string; timezone: string; name: string };
  brief: AgentBrief;
  title: string;
  language: "en" | "hi" | "hinglish";
  allocation: AgentAllocation;
  period: "DAILY" | "TOTAL";
  currency: string;
  /** Meta special ad categories declared on the campaign. */
  specialCategories: string[];
  userId: string;
  step: StepReporter;
  now?: Date;
}

export interface WhyNotes {
  campaign: string;
  adGroups: Record<string, string>;
}

export interface BuiltDraft {
  draftId: string;
  draft: BuilderDraft;
  why: WhyNotes;
  warnings: string[];
  tokens: number;
}

const LANG_CODES = (names: string[] | undefined) => (names ?? []).map((n) => LANGUAGES.find((l) => l.name.toLowerCase() === n.toLowerCase() || l.code === n.toLowerCase())?.code).filter((c): c is string => Boolean(c));

const META_LOCATION: Record<string, string> = { LEAD_FORM: "ON_AD", WEBSITE: "WEBSITE", WHATSAPP: "MESSAGING", CALL: "PHONE_CALL" };

function copyLanguage(brief: AgentBrief, language: BuildInput["language"]) {
  if (brief.languages?.length) return brief.languages.join(" and ");
  return language === "en" ? "English" : "English, or natural Hinglish (Roman Hindi mixed with English) where it fits an Indian audience";
}

const BUILD_SYSTEM =
  "You are Ashniva, a senior performance-marketing copywriter and media buyer for Indian businesses. You write complete ad campaigns for one ad platform: names, ad copy, keywords and audience ideas, inside the platform's character limits (hard limits; count spaces). Follow ad policies: no unverifiable superlatives, no misleading claims, no personal attributes (\"Are you diabetic?\"), no all-caps, no clickbait, no other brands' trademarks. Every ad tries a different angle (benefit, offer, social proof, urgency, problem/solution). The short 'why' notes explain your choices to the advertiser in one sentence, in their language and script.";

function namesFallback(input: BuildInput, label: string) {
  return clip(`${input.title} – ${PLATFORM_INFO[input.allocation.platform].name}${label ? ` – ${label}` : ""}`, 120);
}

/** Text an ad must say when the model returned too little: the product and offer, cut to the field. */
function fallbackCopy(brief: AgentBrief): Values {
  const product = brief.product ?? "Our offer";
  const offer = brief.offer ?? "Book now";
  return {
    primaryTexts: [`${product}. ${offer}.`],
    headlines: [offer, product, "Contact us today"],
    descriptions: [`${product} – ${offer}`, "Simple, fast and trusted service."],
  };
}

const nodeCtx = (draft: BuilderDraft, group?: AdGroupNode, ad?: Values): FieldContext => ({ setup: draft.setup, campaign: draft.campaign, adGroup: group?.values ?? {}, ad: ad ?? {} });

/** Fills one level: deterministic values, then settle dependent choices and account options. */
function applyLevel(level: LevelSpec, slot: LevelSlot, values: Values, proposed: Values, fc: FillContext, warnings: string[], what: string) {
  const r = fillFromSpec(level, slot, values, proposed, fc);
  Object.assign(values, r.values);
  settleChoices(level, slot, values, { ...fc, ctx: { ...fc.ctx, [slot]: values } });
  // A second pass for values whose field only appears after a choice above (e.g. the lead form after "Instant forms").
  const late = Object.fromEntries(r.rejected.filter((x) => x.reason.startsWith("Hidden")).map((x) => [x.key, proposed[x.key]]));
  if (Object.keys(late).length) {
    const again = fillFromSpec(level, slot, values, late, { ...fc, ctx: { ...fc.ctx, [slot]: values } });
    Object.assign(values, again.values);
  }
  autoSelectAccountOptions(level, slot, values, { ...fc, ctx: { ...fc.ctx, [slot]: values } });
  for (const x of r.rejected) if (!x.reason.startsWith("Hidden") && !x.reason.startsWith("Not a field")) warnings.push(`${what}: ${x.key} left as is (${x.reason.toLowerCase()})`);
}

export async function buildPlatformDraft(input: BuildInput): Promise<BuiltDraft> {
  const { allocation, brief, caller, ai } = input;
  const platform = allocation.platform;
  const spec = BUILDER_SPECS[platform];
  const now = input.now ?? new Date();
  const warnings: string[] = [];
  let tokens = 0;
  const kit = await accountKit(input.workspace.id, allocation.adAccountId);
  const accountCurrency = kit.account.currency;
  const today = dayInZone(now, kit.account.timezone ?? input.workspace.timezone);

  // Budget in the ad account's currency, never above the plan's share.
  let budget = allocation.budget;
  if (accountCurrency !== input.currency) {
    const converted = await convert(allocation.budget, input.currency, accountCurrency, today).catch(() => null);
    if (converted == null) throw new Error(`No exchange rate from ${input.currency} to ${accountCurrency} to set the ${PLATFORM_INFO[platform].name} budget.`);
    budget = Math.floor(converted * 100) / 100;
  }

  // ── Locations ──
  await input.step("locations", "start");
  const defaultCountry = brief.locations?.find((l) => l.countryCode)?.countryCode ?? (input.workspace.currency === "INR" ? "IN" : "IN");
  const hintText = [brief.notes, ...(brief.locations ?? []).map((l) => l.name)].filter(Boolean).join(" ");
  const groupsOfPlaces = platform === "META" ? (allocation.locationGroups ?? [(brief.locations ?? []).map((l) => l.name)]) : [(brief.locations ?? []).map((l) => l.name)];
  const placeByName = new Map((brief.locations ?? []).map((l) => [l.name, l]));
  const resolvedGroups: { names: string[]; values: TargetingValue[] }[] = [];
  const placeNotes: string[] = [];
  for (const names of groupsOfPlaces) {
    const r = await resolvePlaces(kit.search, names.map((n) => placeByName.get(n) ?? { name: n }), defaultCountry, hintText);
    placeNotes.push(...r.notes);
    if (r.missing.length) warnings.push(`Couldn't find ${r.missing.join(", ")} on ${PLATFORM_INFO[platform].name}; left out.`);
    resolvedGroups.push({ names, values: r.values });
  }
  const anyPlace = resolvedGroups.some((g) => g.values.length);
  if (!anyPlace) {
    const c = COUNTRIES.find((x) => x.code === defaultCountry) ?? COUNTRIES[0]!;
    warnings.push(`No place could be matched, so the ads target ${c.name}. Change it in the builder if needed.`);
    resolvedGroups.splice(0, resolvedGroups.length, { names: [c.name], values: [{ id: c.code, name: c.name, type: "country" }] });
  }
  const usable = resolvedGroups.filter((g) => g.values.length);
  await input.step("locations", placeNotes.length || warnings.length ? "warn" : "done", [...placeNotes, ...warnings].join(" ") || `${usable.flatMap((g) => g.values).map((v) => v.name).join(", ")}`);

  // ── Draft skeleton ──
  const draft = newDraft(spec, allocation.adAccountId, allocation.setup, namesFallback(input, ""));
  const fc = (ctx: FieldContext): FillContext => ({ ctx, accountOptions: kit.options });
  const start = brief.startDate && brief.startDate > today ? brief.startDate : null;
  const end = brief.endDate && brief.endDate >= (start ?? today) ? brief.endDate : null;
  const special = platform === "META" ? input.specialCategories : [];
  const countries = [...new Set(usable.flatMap((g) => g.values.map((v) => (v.type === "country" ? v.id : (v.countryCode ?? defaultCountry)))))];

  const campaignValues: Values =
    platform === "META"
      ? {
          cbo: true,
          budgetType: input.period === "DAILY" ? "DAILY" : "LIFETIME",
          budget,
          launchStatus: "PAUSED",
          ...(special.length ? { specialAdCategories: special, specialCountries: countries } : {}),
        }
      : {
          budgetType: input.period === "DAILY" ? "DAILY" : "TOTAL",
          budget,
          locations: usable.flatMap((g) => g.values),
          languages: LANG_CODES(brief.languages).length ? LANG_CODES(brief.languages) : input.language === "en" ? ["en"] : ["en", "hi"],
          startDate: input.period === "TOTAL" ? (start ?? today) : start,
          endDate: end,
          launchStatus: "PAUSED",
          euPolitical: "NO",
        };
  applyLevel(spec.campaign, "campaign", draft.campaign, campaignValues, fc(nodeCtx(draft)), warnings, "Campaign");

  // Ad groups: Meta one per place group, Google one per theme.
  const groupCount = platform === "META" ? usable.length : Math.max(1, Math.min(3, allocation.themes?.length ?? 1));
  const adsPerGroup = platform === "META" ? 3 : 1;
  draft.adGroups = [];
  for (let i = 0; i < groupCount; i++) {
    const g = newAdGroup(spec, draft);
    g.ads = [];
    draft.adGroups.push(g);
  }

  // ── Audience ──
  await input.step("audience", "start");
  const age = special.length ? { min: 18, max: 65 } : { min: brief.ageMin ?? 18, max: brief.ageMax ?? 65 };
  const gender = special.length ? "ALL" : (brief.gender ?? "ALL");
  const leadForm = kit.options.leadForms?.[0]?.id;
  draft.adGroups.forEach((g, i) => {
    const place = usable[i];
    const values: Values =
      platform === "META"
        ? {
            name: clip(`${place?.names.join(", ") ?? "Audience"} · ${age.min}–${age.max === 65 ? "65+" : age.max}`, 120),
            conversionLocation: brief.destination ? META_LOCATION[brief.destination] : brief.goal === "SALES" || brief.goal === "TRAFFIC" ? "WEBSITE" : undefined,
            ...(brief.destination === "WHATSAPP" ? { messagingApps: ["WHATSAPP"] } : {}),
            ...(leadForm ? { leadFormId: leadForm } : {}),
            startDate: start ? `${start}T00:00` : null,
            endDate: end ? `${end}T23:59` : null,
            locations: place?.values ?? [],
            age,
            gender,
            advantageAudience: true,
            ...(LANG_CODES(brief.languages).length ? { languages: LANG_CODES(brief.languages) } : {}),
          }
        : { name: clip(allocation.themes?.[i] ?? brief.product ?? `Ad group ${i + 1}`, 120) };
    for (const k of Object.keys(values)) if (values[k] === undefined) delete values[k];
    applyLevel(spec.adGroup, "adGroup", g.values, values, fc(nodeCtx(draft, g)), warnings, spec.adGroup.label);
  });
  await input.step("audience", "done", platform === "META" ? `Ages ${age.min}–${age.max === 65 ? "65+" : age.max}, ${gender === "ALL" ? "all genders" : gender.toLowerCase()}${special.length ? " (special ad category rules)" : ""}` : `${groupCount} ad group${groupCount > 1 ? "s" : ""}`);

  // ── Creative ──
  await input.step("creative", "start");
  const adSpec = spec.ad(draft.setup);
  const needsImage = adSpec ? levelFields(adSpec).some((f) => f.type === "media" && f.accept.includes("IMAGE")) : false;
  let image: { id: string; url: string; why: string } | null = null;
  if (needsImage) {
    image = await pickLibraryImage(input.workspace.id, now);
    if (!image) image = await generateImage(caller, brief).catch((err: unknown) => {
      warnings.push(`The AI image couldn't be made (${err instanceof Error ? err.message : "error"}).`);
      return null;
    });
    if (!image) warnings.push("Add an image: your creative library has no image yet. Upload one, then add it to each ad in the builder.");
  }

  // Ads with their fixed values (page, destination, image).
  for (const g of draft.adGroups) {
    for (let a = 0; a < adsPerGroup; a++) {
      const ad = newAd(spec, draft, g);
      if (!ad) break;
      g.ads.push(ad);
      const values: Values = {
        format: "SINGLE",
        ...(image ? { media: [image.id] } : {}),
        ...(brief.websiteUrl ? { url: brief.websiteUrl, finalUrl: brief.websiteUrl } : {}),
        ...(brief.phone ? { phone: brief.phone } : {}),
      };
      const adFc: FillContext = { ...fc(nodeCtx(draft, g, ad.values)), mediaIds: new Set(image ? [image.id] : []) };
      applyLevel(adSpec!, "ad", ad.values, values, adFc, warnings, "Ad");
    }
  }
  await input.step("creative", image ? "done" : needsImage ? "warn" : "done", image?.why ?? (needsImage ? "No image yet: add one before launching." : "Search ads use text only."));

  // ── Copy, names, keywords, interests (the model) ──
  await input.step("copy", "start");
  const g0 = draft.adGroups[0]!;
  const ad0 = g0.ads[0];
  const campaignFields = aiFieldsOf(spec.campaign, nodeCtx(draft));
  const groupFields = aiFieldsOf(spec.adGroup, nodeCtx(draft, g0));
  const adFields = aiFieldsOf(adSpec, nodeCtx(draft, g0, ad0?.values));
  const schema = z.object({
    campaign: z.object({ ...shapeOf(campaignFields, nodeCtx(draft)), why: z.string().describe("One sentence: why this campaign setup (objective, budget) suits the goal") }),
    adGroups: z
      .array(
        z.object({
          ...shapeOf(groupFields, nodeCtx(draft, g0)),
          why: z.string().describe(`One sentence: why this ${spec.adGroup.label.toLowerCase()} (audience / keywords)`),
          ads: z.array(z.object(shapeOf(adFields, nodeCtx(draft, g0, ad0?.values)))).describe(`Exactly ${adsPerGroup} ad${adsPerGroup > 1 ? "s, each with a different angle" : ""}`),
        }),
      )
      .describe(`Exactly ${groupCount} ${spec.adGroup.label.toLowerCase()}s, in the order given`),
  });
  const guidance = await creativeGuidance(input.workspace.id).catch(() => [] as string[]);
  const groupLines =
    platform === "META"
      ? usable.map((g, i) => `${spec.adGroup.label} ${i + 1}: people in ${g.values.map((v) => v.name).join(", ")}`)
      : draft.adGroups.map((g, i) => `${spec.adGroup.label} ${i + 1}: theme "${allocation.themes?.[i] ?? brief.product ?? "main"}"`);
  const setupText = spec.setup.map((c) => setupOptions(c, draft.setup).find((o) => o.value === draft.setup[c.key])?.label).filter(Boolean).join(" · ");
  const prompt = [
    `Platform: ${PLATFORM_INFO[platform].name} (${setupText}).`,
    `Business: ${input.workspace.name}. Product or service: ${clip(brief.product ?? input.title, 300)}.`,
    brief.offer ? `Offer: ${clip(brief.offer, 300)}.` : null,
    brief.websiteUrl ? `Landing page: ${brief.websiteUrl}.` : null,
    brief.destination ? `People should: ${brief.destination === "LEAD_FORM" ? "fill an instant form" : brief.destination === "WHATSAPP" ? "message on WhatsApp" : brief.destination === "CALL" ? "call" : "visit the website"}.` : null,
    `Budget: ${budgetLabel(budget, accountCurrency, input.period)}.`,
    brief.interests?.length ? `Audience: ${brief.interests.join(", ")}.` : null,
    brief.tone ? `Tone: ${brief.tone}.` : null,
    brief.notes ? `Notes from the advertiser: ${clip(brief.notes, 400)}` : null,
    `Write the ads in ${copyLanguage(brief, input.language)}. Write the 'why' notes in ${input.language === "en" ? "English" : input.language === "hi" ? "Hindi" : "Hinglish (Roman Hindi)"}.`,
    special.length ? "This is a special ad category (credit/jobs/housing/politics): no targeting by age or gender in the copy, no discriminatory language." : null,
    guidance.length ? `What this advertiser's own ads show (use it, don't copy it):\n${guidance.map((x) => `- ${x}`).join("\n")}` : null,
    `Structure:\n${groupLines.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n");
  const r = await meteredAiCall(caller, "agent.build", ai, { schema, system: BUILD_SYSTEM, prompt, maxTokens: 6000 });
  tokens += r.inputTokens + r.outputTokens;
  const out = schema.safeParse(r.data);
  const data = out.success ? (out.data as { campaign: Values & { why: string }; adGroups: (Values & { why: string; ads: Values[] })[] }) : { campaign: { why: "" }, adGroups: [] };

  const why: WhyNotes = { campaign: "", adGroups: {} };
  const { why: campaignWhy, ...campaignAi } = data.campaign;
  applyLevel(spec.campaign, "campaign", draft.campaign, campaignAi, fc(nodeCtx(draft)), warnings, "Campaign");
  why.campaign = [clip(String(campaignWhy ?? ""), 300), `Budget ${budgetLabel(budget, accountCurrency, input.period)}, created paused.`].filter(Boolean).join(" ");
  const fallback = fallbackCopy(brief);
  for (const [i, g] of draft.adGroups.entries()) {
    const gAi = data.adGroups[i] ?? data.adGroups[data.adGroups.length - 1];
    const { why: gWhy, ads: aiAds, ...gValues } = gAi ?? { why: "", ads: [] as Values[] };
    const interestNames = Array.isArray(gValues.interests) ? (gValues.interests as unknown[]).map(String) : [];
    delete gValues.interests;
    delete gValues.name; // ad set names say where they run; ad group names are the theme
    applyLevel(spec.adGroup, "adGroup", g.values, gValues, fc(nodeCtx(draft, g)), warnings, spec.adGroup.label);
    const wantInterests = interestNames.length ? interestNames : (brief.interests ?? []);
    if (platform === "META" && wantInterests.length && !special.length) {
      const interests = await resolveInterests(kit.search, wantInterests);
      if (interests.length) applyLevel(spec.adGroup, "adGroup", g.values, { interests }, fc(nodeCtx(draft, g)), warnings, spec.adGroup.label);
    }
    const notes = [clip(String(gWhy ?? ""), 300)];
    if (platform === "META") notes.push(...placeNotes.filter((n) => usable[i]?.names.some((x) => n.startsWith(`${x}:`))));
    why.adGroups[g.key] = notes.filter(Boolean).join(" ");
    for (const [j, ad] of g.ads.entries()) {
      const aAi = (aiAds ?? [])[j] ?? (aiAds ?? [])[0] ?? {};
      const proposal: Values = { ...aAi };
      // Too little from the model: the product and offer still make a valid ad.
      for (const f of aiFieldsOf(adSpec, nodeCtx(draft, g, ad.values))) {
        const v = proposal[f.key];
        if ((v == null || (Array.isArray(v) && v.length === 0) || v === "") && fallback[f.key] !== undefined) proposal[f.key] = fallback[f.key];
      }
      if (!proposal.name) proposal.name = `Ad ${j + 1}`;
      applyLevel(adSpec!, "ad", ad.values, proposal, { ...fc(nodeCtx(draft, g, ad.values)), mediaIds: new Set(image ? [image.id] : []) }, warnings, "Ad");
    }
  }
  await input.step("copy", "done", `${draft.adGroups.reduce((a, g) => a + g.ads.length, 0)} ads written`);

  // ── Checks and repairs ──
  await input.step("checks", "start");
  const media = await mediaMap(input.workspace.id, image ? [image.id] : []);
  const fixed = await autoFix({ caller, ai, spec, draft, media, accountOptions: kit.options, brief });
  tokens += fixed.tokens;
  const left = validateDraft(spec, draft, media);
  await input.step("checks", left.length ? "warn" : "done", left.length ? `${left.length} thing${left.length > 1 ? "s" : ""} to fix: ${left[0]!.message}` : "All checks passed");

  const name = String(draft.campaign.name || namesFallback(input, ""));
  const saved = await prisma.campaignDraft.create({
    data: { orgId: input.workspace.orgId, workspaceId: input.workspace.id, name, payload: draft as unknown as Prisma.InputJsonValue, createdById: input.userId },
  });
  return { draftId: saved.id, draft, why, warnings, tokens };
}

export async function mediaMap(workspaceId: string, ids: string[]) {
  const creatives = ids.length ? await prisma.creative.findMany({ where: { id: { in: ids }, workspaceId }, select: { id: true, type: true, width: true, height: true } }) : [];
  return new Map<string, MediaInfo>(creatives.map((c) => [c.id, { type: c.type, width: c.width, height: c.height }]));
}

// ───────── Auto-fix ─────────

const FIXABLE = new Set<Field["type"]>(["text", "textarea", "textList", "keywords"]);

const fixSchema = z.object({
  fixes: z.array(
    z.object({
      nodeKey: z.string().describe('The node key from the list, or "campaign"'),
      field: z.string(),
      text: z.string().nullable().describe("New text for a single-text field, else null"),
      items: z.array(z.string()).nullable().describe("New items for a list field (headlines, descriptions, keywords), else null"),
    }),
  ),
});

function nodeOf(draft: BuilderDraft, spec: PlatformBuilderSpec, issue: BuilderIssue): { level: LevelSpec; slot: LevelSlot; values: Values; ctx: FieldContext } | null {
  if (issue.level === "campaign") return { level: spec.campaign, slot: "campaign", values: draft.campaign, ctx: nodeCtx(draft) };
  for (const g of draft.adGroups) {
    if (issue.level === "adGroup" && g.key === issue.nodeKey) return { level: spec.adGroup, slot: "adGroup", values: g.values, ctx: nodeCtx(draft, g) };
    const ad = g.ads.find((a) => a.key === issue.nodeKey);
    if (issue.level === "ad" && ad) {
      const adSpec = spec.ad(draft.setup);
      return adSpec ? { level: adSpec, slot: "ad", values: ad.values, ctx: nodeCtx(draft, g, ad.values) } : null;
    }
  }
  return null;
}

/**
 * validateDraft → the model rewrites the text fields it flagged (at most two rounds) → what is still wrong stays
 * for the review. Media, accounts and other non-text issues are never "fixed" by inventing values.
 */
export async function autoFix(opts: { caller: AiCaller; ai: AiJsonCall | null; spec: PlatformBuilderSpec; draft: BuilderDraft; media: Map<string, MediaInfo>; accountOptions: BuilderOptions; brief: AgentBrief; rounds?: number }) {
  let tokens = 0;
  for (let round = 0; round < (opts.rounds ?? 2); round++) {
    const issues = validateDraft(opts.spec, opts.draft, opts.media);
    const fixable = issues.filter((i) => {
      if (!i.field) return false;
      const node = nodeOf(opts.draft, opts.spec, i);
      const f = node && levelFields(node.level).find((x) => x.key === i.field);
      return Boolean(f && FIXABLE.has(f.type));
    });
    if (!fixable.length) break;
    const lines = fixable.slice(0, 20).map((i) => {
      const node = nodeOf(opts.draft, opts.spec, i)!;
      const f = levelFields(node.level).find((x) => x.key === i.field)!;
      const limit = "maxLength" in f && f.maxLength ? ` (each at most ${f.maxLength} characters${f.type === "textList" ? `, ${f.min} to ${f.max} items, all different` : ""})` : "";
      const current = f.type === "keywords" ? JSON.stringify(node.values[f.key] ?? []) : f.type === "textList" ? JSON.stringify(listTexts(node.values[f.key])) : JSON.stringify(node.values[f.key] ?? "");
      return `- nodeKey ${i.nodeKey ?? "campaign"}, field ${f.key} [${f.type}]${limit}: ${i.message} Current: ${clip(current, 600)}`;
    });
    const prompt = [`Platform: ${PLATFORM_INFO[opts.draft.platform].name}. Product: ${clip(opts.brief.product ?? "", 200)}. Offer: ${clip(opts.brief.offer ?? "", 200)}.`, "Fix these problems by rewriting the fields. Return one fix per field.", ...lines].join("\n");
    const r = await meteredAiCall(opts.caller, "agent.build", opts.ai, { schema: fixSchema, system: BUILD_SYSTEM, prompt, maxTokens: 2500 });
    tokens += r.inputTokens + r.outputTokens;
    const parsed = fixSchema.safeParse(r.data);
    if (!parsed.success) break;
    for (const fix of parsed.data.fixes) {
      const issue = fixable.find((i) => (i.nodeKey ?? "campaign") === fix.nodeKey && i.field === fix.field);
      if (!issue) continue;
      const node = nodeOf(opts.draft, opts.spec, issue)!;
      const f = levelFields(node.level).find((x) => x.key === fix.field)!;
      const raw = f.type === "text" || f.type === "textarea" ? fix.text : fix.items;
      if (raw == null) continue;
      const c = coerceField(f, raw, { ctx: node.ctx, accountOptions: opts.accountOptions });
      if (c.ok) node.values[f.key] = c.value;
    }
  }
  return { tokens };
}

// ───────── Review ─────────

const firstText = (v: unknown) => listTexts(v).find(Boolean) ?? (typeof v === "string" ? v : "");

/** One draft as the review board shows it, with the "why" notes and what is still wrong. */
export function reviewOf(opts: {
  platform: AgentPlatform;
  draftId: string;
  name: string;
  draft: BuilderDraft;
  why: WhyNotes;
  issues: BuilderIssue[];
  warnings: string[];
  currency: string;
  imageUrls: Map<string, string>;
  /** Library files by id, for the ad previews. */
  media?: Record<string, PreviewMedia>;
  identityName?: string;
  approval: AgentReviewDraft["approval"];
}): AgentReviewDraft {
  const spec = BUILDER_SPECS[opts.platform];
  const { draft } = opts;
  const c = draft.campaign;
  const budgetValue = Number(c.budget ?? draft.adGroups[0]?.values.budget ?? 0);
  const type = String(c.budgetType ?? draft.adGroups[0]?.values.budgetType ?? "DAILY");
  const loc = (v: Values) => ((v.locations as TargetingValue[] | undefined) ?? []).map((l) => l.name).join(", ");
  return {
    platform: opts.platform,
    draftId: opts.draftId,
    name: opts.name,
    campaign: { name: String(c.name ?? opts.name), budget: budgetLabel(budgetValue, opts.currency, type === "DAILY" ? "DAILY" : "TOTAL"), why: opts.why.campaign },
    adGroups: draft.adGroups.map((g) => {
      const age = g.values.age as { min: number; max: number } | undefined;
      const keywords = (g.values.keywords as unknown[] | undefined)?.length ?? 0;
      const summary =
        opts.platform === "META"
          ? [loc(g.values), age ? `${age.min}–${age.max >= 65 ? "65+" : age.max}` : null, g.values.gender && g.values.gender !== "ALL" ? String(g.values.gender).toLowerCase() : "all genders"].filter(Boolean).join(" · ")
          : [`${keywords} keywords`, loc(c)].filter(Boolean).join(" · ");
      return {
        key: g.key,
        name: String(g.values.name ?? ""),
        summary,
        why: opts.why.adGroups[g.key] ?? "",
        ads: g.ads.map((a) => {
          const v = a.values;
          const mediaId = (Array.isArray(v.media) ? (v.media as string[])[0] : undefined) ?? undefined;
          const shown = previewValues(spec, draft, g, a);
          const url = typeof v.finalUrl === "string" && v.finalUrl ? v.finalUrl : typeof v.url === "string" && v.url ? v.url : null;
          return {
            key: a.key,
            headline: clip(firstText(v.headlines) || firstText(v.headline) || String(v.name ?? ""), 200),
            body: clip(firstText(v.primaryTexts) || firstText(v.descriptions), 600),
            cta: typeof v.cta === "string" && v.cta ? v.cta : null,
            imageUrl: mediaId ? (opts.imageUrls.get(mediaId) ?? null) : null,
            finalUrl: url,
            previewData: { platform: draft.platform, setup: draft.setup, ...shown, media: opts.media ?? {}, identity: { name: opts.identityName ?? String(draft.campaign.name ?? "") } },
          };
        }),
      };
    }),
    issues: [
      ...opts.issues.map((i) => ({ level: "error", message: i.message, ...(i.field ? { field: i.field } : {}), ...(i.nodeKey ? { nodeKey: i.nodeKey } : {}), where: i.level })),
      ...opts.warnings.map((w) => ({ level: "warning", message: w })),
    ],
    approval: opts.approval,
  };
}

// ───────── Rewrite one ad or ad group ─────────

export interface RegenerateInput {
  caller: AiCaller;
  ai: AiJsonCall | null;
  draft: BuilderDraft;
  brief: AgentBrief;
  language: "en" | "hi" | "hinglish";
  adGroupKey?: string;
  adKey?: string;
  instruction?: string;
  workspaceId: string;
}

/** New copy (and, for a whole ad group, new keywords) for one ad or every ad in one ad group. Mutates `draft`. */
export async function regenerateNodes(input: RegenerateInput): Promise<{ tokens: number; why: string; groupKey: string }> {
  const spec = BUILDER_SPECS[input.draft.platform];
  const draft = input.draft;
  const group = draft.adGroups.find((g) => g.key === input.adGroupKey || g.ads.some((a) => a.key === input.adKey));
  if (!group) throw new Error("That ad group or ad isn't in this draft.");
  const ads = input.adKey ? group.ads.filter((a) => a.key === input.adKey) : group.ads;
  if (input.adKey && !ads.length) throw new Error("That ad isn't in this draft.");
  const adSpec = spec.ad(draft.setup);
  const kit = await accountKit(input.workspaceId, draft.adAccountId);
  const groupFields = input.adKey ? [] : aiFieldsOf(spec.adGroup, nodeCtx(draft, group)).filter((f) => f.key !== "name");
  const adFields = aiFieldsOf(adSpec, nodeCtx(draft, group, ads[0]?.values));
  const schema = z.object({
    why: z.string().describe("One sentence about what changed and why, in the advertiser's language"),
    group: z.object(shapeOf(groupFields, nodeCtx(draft, group))),
    ads: z.array(z.object(shapeOf(adFields, nodeCtx(draft, group, ads[0]?.values)))).describe(`Exactly ${Math.max(1, ads.length)} ads`),
  });
  const current = ads.map((a) => Object.fromEntries(adFields.map((f) => [f.key, a.values[f.key]])));
  const prompt = [
    `Platform: ${PLATFORM_INFO[draft.platform].name}. Product: ${clip(input.brief.product ?? "", 300)}. Offer: ${clip(input.brief.offer ?? "", 300)}.`,
    `Rewrite ${input.adKey ? "this ad" : `every ad in the ${spec.adGroup.label.toLowerCase()} "${String(group.values.name ?? "")}"`} with fresh angles.`,
    input.instruction ? `Direction from the advertiser: ${clip(input.instruction, 300)}` : null,
    `Current copy (don't repeat it): ${clip(JSON.stringify(current), 2500)}`,
    `Write the ads in ${copyLanguage(input.brief, input.language)}.`,
  ]
    .filter(Boolean)
    .join("\n");
  const r = await meteredAiCall(input.caller, "agent.build", input.ai, { schema, system: BUILD_SYSTEM, prompt, maxTokens: 3000 });
  const parsed = schema.safeParse(r.data);
  if (!parsed.success) throw new Error("The AI didn't return usable copy. Please try again.");
  const warnings: string[] = [];
  const g = parsed.data.group as Values;
  if (Object.keys(g).length) applyLevel(spec.adGroup, "adGroup", group.values, g, { ctx: nodeCtx(draft, group), accountOptions: kit.options }, warnings, spec.adGroup.label);
  ads.forEach((a, i) => {
    const proposal = (parsed.data.ads[i] ?? parsed.data.ads[0] ?? {}) as Values;
    delete proposal.name;
    if (adSpec) applyLevel(adSpec, "ad", a.values, proposal, { ctx: nodeCtx(draft, group, a.values), accountOptions: kit.options }, warnings, "Ad");
  });
  return { tokens: r.inputTokens + r.outputTokens, why: clip(parsed.data.why, 300), groupKey: group.key };
}
