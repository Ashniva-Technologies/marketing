/**
 * AI tags for ad creatives and competitor ads, in the fixed taxonomy from @ashniva/shared (creative-tags.ts).
 *
 * - What the AI sees: the ad's thumbnail (image, or a video's poster) plus its headline / text, or a competitor
 *   ad's text (the Ad Library API gives no media files, so visual dimensions stay "unknown" there).
 * - Cache: a hash of exactly what the AI saw (image bytes + copy). The same creative is tagged once per
 *   organization; a second ad with it copies the tags for free (source CACHE).
 * - A person's edits (source MANUAL) stay until the creative itself changes.
 * - Tokens: every call goes through meteredAiCall (feature creatives.tags / competitors.tags).
 * - Runs in the worker: "Tag ads" queues a job; auto-tagging (a workspace switch) tags new ads every 6 hours.
 */
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { prisma, type Prisma } from "@ashniva/db";
import {
  CREATIVE_TAXONOMY,
  CREATIVE_TAXONOMY_VERSION,
  normalizeTags,
  type AiFeatureKey,
  type CreativeTagDimension,
  type CreativeTags,
} from "@ashniva/shared";
import { z } from "zod";
import { AiError, type AiImage } from "./ai-client";
import { aiBlockedReason, clip, meteredAiCall, scrubPersonal, type AiCaller, type AiJsonCall } from "./ai-metered";
import { EntitlementError } from "./entitlements";
import { getAutomationQueue } from "./queue";
import { getFile, keyFromUrl } from "./storage";
import { isPrivateAddress } from "./webhooks";

/** Ads that spent in this many days are worth tagging. */
export const TAG_LOOKBACK_DAYS = 180;
/** Creatives tagged per workspace per worker run (bounds tokens per run). */
export const TAG_BATCH = 40;
export const TAG_MAX_ATTEMPTS = 3;
const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif)$/i;

let aiOverride: AiJsonCall | null = null;
/** Swaps the model call (tests). */
export function setCreativeTagAi(fn: AiJsonCall | null) {
  aiOverride = fn;
}

export type ImageLoader = (url: string) => Promise<AiImage | null>;
let imageOverride: ImageLoader | null = null;
/** Swaps the thumbnail download (tests). */
export function setCreativeImageLoader(fn: ImageLoader | null) {
  imageOverride = fn;
}

const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

/** Thumbnail URLs from ad platforms are re-signed on every sync; the path alone names the picture. */
const stableUrl = (url: string | null | undefined) => (url ?? "").replace(/[?#].*$/, "");

export function adSourceKey(ad: { thumbnailUrl: string | null; headline: string | null; body: string | null }) {
  return sha256(["ad", stableUrl(ad.thumbnailUrl), ad.headline ?? "", ad.body ?? ""].join("\u0001"));
}

export function competitorSourceKey(ad: { bodies: string[]; titles: string[]; descriptions: string[]; captions: string[] }) {
  return sha256(["competitor", ...ad.bodies, "|", ...ad.titles, "|", ...ad.descriptions, "|", ...ad.captions].join("\u0001"));
}

// ───────── Thumbnails ─────────

/**
 * A thumbnail as base64 for the model: our own storage directly, else an https URL on a public host
 * (no redirects followed, image types only, 4 MB cap). Null when it can't be read.
 */
export async function loadCreativeImage(url: string | null | undefined): Promise<AiImage | null> {
  if (!url) return null;
  if (imageOverride) return imageOverride(url);
  const key = keyFromUrl(url);
  if (key) {
    const f = await getFile(key);
    return f && IMAGE_TYPES.test(f.contentType) && f.data.length <= IMAGE_MAX_BYTES ? { mimeType: f.contentType, data: f.data.toString("base64") } : null;
  }
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  try {
    const addrs = await lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) return null;
    const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!res.ok || !IMAGE_TYPES.test(type)) return null;
    if (Number(res.headers.get("content-length") ?? 0) > IMAGE_MAX_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > IMAGE_MAX_BYTES || buf.length === 0) return null;
    return { mimeType: type === "image/jpg" ? "image/jpeg" : type, data: buf.toString("base64") };
  } catch {
    return null;
  }
}

// ───────── The model call ─────────

function tagSchema() {
  const shape: Record<string, z.ZodType> = {};
  for (const d of CREATIVE_TAXONOMY) {
    const values = d.values.map((v) => v.value) as [string, ...string[]];
    const help = d.values.map((v) => `${v.value} = ${v.label}${v.hint ? ` (${v.hint})` : ""}`).join("; ");
    shape[d.key] = d.multi ? z.array(z.enum(values)).describe(`${d.label}: up to 3 values, most dominant first. ${help}`) : z.enum(values).describe(`${d.label}: ${help}`);
  }
  return z.object(shape);
}

const SYSTEM =
  "You label ad creatives for a performance-marketing team. Use only the allowed values for each field. Judge what a viewer actually sees and reads in the first seconds: the picture (or a video's first frame) and the ad text. If something isn't visible, answer 'unknown' where that value exists, never guess. Hook = how the ad opens; offer = the deal in the ad, 'none' when there is no deal; text on image counts only words drawn on the picture; language is the ad text's language (Hinglish = Hindi written in Roman script mixed with English).";

export interface TagInput {
  platform: string;
  objective?: string | null;
  headline?: string | null;
  body?: string | null;
  extra?: string[];
  image: AiImage | null;
  /** Competitor ads: text only, every visual dimension becomes "unknown" */
  textOnly: boolean;
  /** What the ad is, when we know it (video / carousel), as a hint */
  formatHint?: string | null;
}

function promptOf(t: TagInput) {
  return [
    `Platform: ${t.platform}${t.objective ? `, objective ${t.objective}` : ""}.`,
    t.formatHint ? `Known format: ${t.formatHint}.` : null,
    t.image ? "The attached image is the ad's picture (for a video ad, its thumbnail / first frame)." : t.textOnly ? "No picture is available: answer 'unknown' for format, people, product, text on image and production style, and an empty list for colors." : "This ad has no picture (for example a search ad).",
    `Headline: ${clip(scrubPersonal(t.headline ?? ""), 300) || "(none)"}`,
    `Ad text: ${clip(scrubPersonal(t.body ?? ""), 1200) || "(none)"}`,
    ...(t.extra ?? []).filter(Boolean).map((x) => clip(scrubPersonal(x), 400)),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Visual dimensions forced to "unknown" (colors empty) when only text was seen. */
export function textOnlyTags(tags: CreativeTags): CreativeTags {
  const out: CreativeTags = { ...tags };
  for (const d of CREATIVE_TAXONOMY) {
    if (!d.visual) continue;
    if (d.multi) delete out[d.key];
    else out[d.key] = ["unknown"];
  }
  return out;
}

export async function aiTagCreative(caller: AiCaller, feature: AiFeatureKey, input: TagInput) {
  const schema = tagSchema();
  const r = await meteredAiCall(caller, feature, aiOverride, { schema, system: SYSTEM, prompt: promptOf(input), images: input.image ? [input.image] : [], maxTokens: 1200 });
  let tags = normalizeTags(r.data);
  if (input.textOnly) tags = textOnlyTags(tags);
  else if (!input.image && !tags.format) tags.format = ["text_only"];
  return { tags, model: r.model, tokens: Math.round(r.inputTokens + r.outputTokens) };
}

// ───────── Which creatives need tags ─────────

const daysAgo = (n: number, now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n));

/**
 * Creates or resets tagging rows for ads that spent recently and competitor ads, and returns how many are
 * waiting. Reset when: never tagged, the creative changed, an AI tag from an older taxonomy, `retag` (AI tags
 * only), or a failure with attempts left.
 */
export async function ensureTaggings(workspaceId: string, opts: { retag?: boolean; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { orgId: true } });
  const spent = await prisma.metricDaily.groupBy({
    by: ["entityId"],
    where: { level: "AD", adAccount: { workspaceId }, date: { gte: daysAgo(TAG_LOOKBACK_DAYS, now) }, spend: { gt: 0 } },
  });
  const ads = spent.length
    ? await prisma.ad.findMany({
        where: { id: { in: spent.map((s) => s.entityId) }, adAccount: { workspaceId } },
        select: { id: true, thumbnailUrl: true, headline: true, body: true, tagging: true },
      })
    : [];
  const competitorAds = await prisma.competitorAd.findMany({
    where: { workspaceId, competitor: { active: true } },
    select: { id: true, bodies: true, titles: true, descriptions: true, captions: true, tagging: true },
  });
  const subjects = [
    ...ads.map((a) => ({ adId: a.id, competitorAdId: null as string | null, key: adSourceKey(a), row: a.tagging })),
    ...competitorAds.map((c) => ({ adId: null as string | null, competitorAdId: c.id, key: competitorSourceKey(c), row: c.tagging })),
  ];
  let reset = 0;
  for (const s of subjects) {
    const r = s.row;
    if (!r) {
      await prisma.creativeTagging.create({ data: { orgId: ws.orgId, workspaceId, adId: s.adId, competitorAdId: s.competitorAdId, sourceKey: s.key, taxonomyVersion: CREATIVE_TAXONOMY_VERSION } }).catch(() => undefined);
      reset++;
      continue;
    }
    const changed = r.sourceKey !== s.key;
    const stale = r.source !== "MANUAL" && (r.taxonomyVersion < CREATIVE_TAXONOMY_VERSION || (opts.retag && r.status === "DONE"));
    const retry = r.status === "FAILED" && r.attempts < TAG_MAX_ATTEMPTS;
    if (changed || stale || retry) {
      if (r.status === "PENDING" && !changed) continue;
      await prisma.creativeTagging.update({
        where: { id: r.id },
        data: { status: "PENDING", sourceKey: s.key, ...(changed || stale ? { attempts: 0, error: null } : {}) },
      });
      reset++;
    }
  }
  const pending = await prisma.creativeTagging.count({ where: { workspaceId, status: "PENDING" } });
  return { reset, pending };
}

// ───────── Tag one ─────────

export type TagOutcome = "tagged" | "cached" | "failed" | "skipped";

/** Tags one row. Throws AiError (402/503/429) and EntitlementError so the caller can stop the batch. */
export async function tagOne(id: string, caller: Omit<AiCaller, "workspaceId">, opts: { cacheOnly?: boolean } = {}): Promise<TagOutcome> {
  const row = await prisma.creativeTagging.findUnique({
    where: { id },
    include: {
      ad: { select: { headline: true, body: true, thumbnailUrl: true, preview: true, adAccount: { select: { platform: true } }, campaign: { select: { objective: true } } } },
      competitorAd: { select: { bodies: true, titles: true, descriptions: true, captions: true, platforms: true } },
    },
  });
  if (!row || row.status !== "PENDING") return "skipped";
  const full: AiCaller = { ...caller, workspaceId: row.workspaceId };

  let input: TagInput;
  let feature: AiFeatureKey;
  if (row.ad) {
    const preview = (row.ad.preview ?? {}) as Record<string, unknown>;
    const format = typeof preview.format === "string" ? preview.format : null;
    input = {
      platform: row.ad.adAccount.platform,
      objective: row.ad.campaign.objective,
      headline: row.ad.headline,
      body: row.ad.body,
      image: await loadCreativeImage(row.ad.thumbnailUrl),
      textOnly: false,
      formatHint: format,
    };
    feature = "creatives.tags";
  } else if (row.competitorAd) {
    const c = row.competitorAd;
    input = {
      platform: `Meta (${c.platforms.join(", ") || "Facebook"})`,
      headline: c.titles[0] ?? null,
      body: c.bodies.slice(0, 2).join("\n---\n"),
      extra: [c.descriptions[0] ? `Link description: ${c.descriptions[0]}` : "", c.captions[0] ? `Link caption: ${c.captions[0]}` : ""],
      image: null,
      textOnly: true,
    };
    feature = "competitors.tags";
  } else {
    await prisma.creativeTagging.delete({ where: { id } }).catch(() => undefined);
    return "skipped";
  }
  if (!input.image && !input.headline && !input.body) {
    await prisma.creativeTagging.update({ where: { id }, data: { status: "SKIPPED", error: "Nothing to read: no picture and no text." } });
    return "skipped";
  }

  const contentHash = sha256([input.image?.data ?? "no-image", input.headline ?? "", input.body ?? "", ...(input.extra ?? [])].join("\u0001"));
  // Same creative already tagged by AI in this organization: copy it.
  const hit = await prisma.creativeTagging.findFirst({
    where: { orgId: row.orgId, contentHash, taxonomyVersion: CREATIVE_TAXONOMY_VERSION, status: "DONE", source: { in: ["AI", "CACHE"] }, id: { not: id } },
    select: { tags: true, model: true },
  });
  if (hit) {
    await prisma.creativeTagging.update({
      where: { id },
      data: { status: "DONE", source: "CACHE", tags: hit.tags as Prisma.InputJsonValue, contentHash, taxonomyVersion: CREATIVE_TAXONOMY_VERSION, model: hit.model, tokensUsed: 0, error: null, taggedAt: new Date() },
    });
    return "cached";
  }
  // AI can't run right now: leave it waiting.
  if (opts.cacheOnly) return "skipped";

  try {
    const r = await aiTagCreative(full, feature, input);
    await prisma.creativeTagging.update({
      where: { id },
      data: { status: "DONE", source: "AI", tags: r.tags as Prisma.InputJsonValue, contentHash, taxonomyVersion: CREATIVE_TAXONOMY_VERSION, model: r.model, tokensUsed: r.tokens, error: null, taggedAt: new Date(), attempts: { increment: 1 } },
    });
    return "tagged";
  } catch (err) {
    if (err instanceof EntitlementError || (err instanceof AiError && (err.status === 402 || err.status === 503 || err.status === 429))) throw err;
    const attempts = row.attempts + 1;
    await prisma.creativeTagging.update({
      where: { id },
      data: { attempts, status: attempts >= TAG_MAX_ATTEMPTS ? "FAILED" : "PENDING", error: clip(err instanceof Error ? err.message : String(err), 300) },
    });
    return "failed";
  }
}

export interface TagRunResult {
  tagged: number;
  cached: number;
  failed: number;
  skipped: number;
  pending: number;
  stopped: string | null;
}

/** Tags up to `limit` waiting creatives of a workspace. Stops early when AI can't run (tokens, plan, key). */
export async function tagWorkspaceCreatives(workspaceId: string, opts: { limit?: number; userId?: string | null; retag?: boolean; now?: Date } = {}): Promise<TagRunResult> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { orgId: true } });
  const out: TagRunResult = { tagged: 0, cached: 0, failed: 0, skipped: 0, pending: 0, stopped: null };
  await ensureTaggings(workspaceId, { retag: opts.retag, now: opts.now });
  const blocked = await aiBlockedReason(ws.orgId, Boolean(aiOverride));
  const rows = await prisma.creativeTagging.findMany({
    where: { workspaceId, status: "PENDING" },
    // Ads before competitor ads, oldest first.
    orderBy: [{ adId: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: opts.limit ?? TAG_BATCH,
    select: { id: true },
  });
  for (const r of rows) {
    try {
      // While AI can't run, identical creatives still get tags from the cache.
      const o = await tagOne(r.id, { orgId: ws.orgId, userId: opts.userId ?? null }, { cacheOnly: Boolean(blocked) });
      out[o]++;
    } catch (err) {
      out.stopped = err instanceof Error ? err.message : String(err);
      break;
    }
  }
  if (blocked && !out.stopped) out.stopped = blocked;
  out.pending = await prisma.creativeTagging.count({ where: { workspaceId, status: "PENDING" } });
  return out;
}

/** Queues a tagging run for the worker; false when the queue isn't reachable (the 6-hourly tick picks it up). */
export async function enqueueCreativeTagging(workspaceId: string, userId: string | null, retag = false) {
  try {
    await getAutomationQueue().add("creative-tags", { workspaceId, userId, retag }, { jobId: `creative-tags-${workspaceId}-${Math.floor(Date.now() / 60_000)}`, removeOnComplete: true, removeOnFail: 50 });
    return true;
  } catch (err) {
    console.warn("[creative-tags] couldn't queue", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Worker tick: workspaces with auto-tagging on, or with ads someone queued, get a batch each. */
export async function creativeTagsTick(now = new Date()) {
  const auto = await prisma.creativeInsightsSettings.findMany({ where: { autoTag: true, workspace: { archivedAt: null } }, select: { workspaceId: true } });
  const waiting = await prisma.creativeTagging.findMany({ where: { status: "PENDING" }, distinct: ["workspaceId"], select: { workspaceId: true } });
  const ids = [...new Set([...auto.map((a) => a.workspaceId), ...waiting.map((w) => w.workspaceId)])];
  const totals = { workspaces: 0, tagged: 0, cached: 0, failed: 0 };
  for (const id of ids) {
    const org = await prisma.workspace.findUnique({ where: { id }, select: { archivedAt: true } });
    if (!org || org.archivedAt) continue;
    const r = await tagWorkspaceCreatives(id, { now }).catch((err: unknown) => {
      console.error("[creative-tags] run failed", id, err);
      return null;
    });
    if (!r) continue;
    totals.workspaces++;
    totals.tagged += r.tagged;
    totals.cached += r.cached;
    totals.failed += r.failed;
  }
  return totals;
}

// ───────── Manual edits ─────────

export class CreativeTagError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A person's tags for one ad (validated against the taxonomy). Kept until the creative changes. */
export async function setManualAdTags(workspaceId: string, adId: string, raw: Partial<Record<CreativeTagDimension, string[]>>, userId: string) {
  const ad = await prisma.ad.findFirst({ where: { id: adId, adAccount: { workspaceId } }, select: { id: true, name: true, thumbnailUrl: true, headline: true, body: true, adAccount: { select: { orgId: true } }, tagging: true } });
  if (!ad) throw new CreativeTagError(404, "Ad not found.");
  const tags = normalizeTags(raw);
  const bad = Object.entries(raw).filter(([k, v]) => (v ?? []).length > 0 && !(tags as Record<string, unknown>)[k]);
  if (bad.length) throw new CreativeTagError(422, `Unknown value for ${bad.map(([k]) => k).join(", ")}.`);
  const before = (ad.tagging?.tags ?? null) as CreativeTags | null;
  const data = {
    status: "DONE",
    source: "MANUAL",
    tags: tags as Prisma.InputJsonValue,
    sourceKey: adSourceKey(ad),
    taxonomyVersion: CREATIVE_TAXONOMY_VERSION,
    editedById: userId,
    editedAt: new Date(),
    error: null,
    taggedAt: new Date(),
  };
  await prisma.creativeTagging.upsert({ where: { adId }, create: { ...data, orgId: ad.adAccount.orgId, workspaceId, adId }, update: data });
  return { ad, before, tags };
}

/** A person's tags for one competitor ad. */
export async function setManualCompetitorTags(workspaceId: string, competitorAdId: string, raw: Partial<Record<CreativeTagDimension, string[]>>, userId: string) {
  const c = await prisma.competitorAd.findFirst({ where: { id: competitorAdId, workspaceId }, include: { competitor: { select: { orgId: true } }, tagging: true } });
  if (!c) throw new CreativeTagError(404, "Competitor ad not found.");
  const tags = textOnlyTags(normalizeTags(raw));
  const data = { status: "DONE", source: "MANUAL", tags: tags as Prisma.InputJsonValue, sourceKey: competitorSourceKey(c), taxonomyVersion: CREATIVE_TAXONOMY_VERSION, editedById: userId, editedAt: new Date(), error: null, taggedAt: new Date() };
  await prisma.creativeTagging.upsert({ where: { competitorAdId }, create: { ...data, orgId: c.competitor.orgId, workspaceId, competitorAdId }, update: data });
  return { before: (c.tagging?.tags ?? null) as CreativeTags | null, tags };
}

export async function setAutoTag(workspaceId: string, autoTag: boolean, userId: string | null) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { orgId: true } });
  return prisma.creativeInsightsSettings.upsert({ where: { workspaceId }, create: { workspaceId, orgId: ws.orgId, autoTag, updatedById: userId }, update: { autoTag, updatedById: userId } });
}
