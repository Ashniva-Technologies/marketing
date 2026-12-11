/**
 * Multi-touch attribution and cross-domain settings for a workspace's tracked websites.
 * Every visit (touch) a person made before becoming a lead, credited to campaigns or channels under
 * several models, the most common touch sequences, and one lead's full touch list.
 * Mounted inside the site analytics router, so a client share link can reach the "multitouch"
 * report (it only ever returns totals, never an individual lead).
 */
import { audit, sha256 } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import {
  ATTRIBUTION_MODELS,
  CHANNEL_LABELS,
  capLabels,
  creditByWeights,
  dataDrivenGuard,
  dateRangeQuery,
  isDataDrivenModel,
  markovAttribution,
  multiTouchQuery,
  shapleyAttribution,
  normalizeEmail,
  phoneKey,
  siteLinkedDomainsSchema,
  touchCredits,
  touchPath,
  touchSourceLabel,
  type AttributionModel,
  type Channel,
  type SiteLeadTouchesDTO,
  type SiteMultiTouchDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { nonConvertingPaths, type PathTouch } from "../lib/attribution-paths";
import { forgetSiteProperty } from "./site-collect.routes";

export const siteAttributionRouter = Router({ mergeParams: true });

const DAY = 86_400_000;
/** A lead saved a few minutes after the form was sent still counts the visit that sent it. */
const GRACE_MS = 300_000;

async function propertyOf(req: Request) {
  const p = await prisma.siteProperty.findFirst({ where: { id: String(req.params.propertyId), workspaceId: req.workspace!.id, archivedAt: null } });
  if (!p) throw notFound("Site");
  return p;
}

interface Touch {
  at: number;
  sessionId: string;
  channel: Channel | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  clickIdType: string | null;
  referrerHost: string | null;
  label: string;
}
interface LeadLike {
  id: string;
  email: string | null;
  phone: string | null;
  createdAt: Date;
}

const keysOf = (l: { email: string | null; phone: string | null }) => {
  const phone = l.phone ? phoneKey(l.phone) : null;
  return [l.email ? sha256(normalizeEmail(l.email)) : null, phone ? sha256(phone) : null].filter((x): x is string => !!x);
};

/**
 * Each lead's visits before it became a lead, oldest first: one touch per visit, from the visit's
 * first page view (where its source, campaign and click id are kept). Matched across all of the
 * workspace's sites by the email or phone the person typed into a form.
 */
async function touchesOf(workspaceId: string, leads: LeadLike[], visitorsOut?: Set<string>): Promise<Map<string, Touch[]>> {
  const out = new Map<string, Touch[]>();
  const sites = await prisma.siteProperty.findMany({ where: { workspaceId }, select: { id: true } });
  const keys = leads.map(keysOf);
  const hashes = [...new Set(keys.flat())];
  if (!sites.length || !hashes.length) return out;
  const idents = await prisma.siteIdentity.findMany({
    where: { propertyId: { in: sites.map((s) => s.id) }, OR: [{ emailHash: { in: hashes } }, { phoneHash: { in: hashes } }] },
    select: { propertyId: true, visitorId: true, emailHash: true, phoneHash: true },
    take: 20_000,
  });
  const byHash = new Map<string, Set<string>>();
  for (const i of idents) {
    visitorsOut?.add(`${i.propertyId}|${i.visitorId}`);
    for (const h of [i.emailHash, i.phoneHash]) if (h) byHash.set(h, (byHash.get(h) ?? new Set()).add(`${i.propertyId}|${i.visitorId}`));
  }
  const visitorIds = [...new Set(idents.map((i) => i.visitorId))];
  if (!visitorIds.length) return out;
  const views = await prisma.siteEvent.findMany({
    where: { visitorId: { in: visitorIds }, propertyId: { in: [...new Set(idents.map((i) => i.propertyId))] }, type: "pageview", channel: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { propertyId: true, visitorId: true, sessionId: true, createdAt: true, channel: true, utmSource: true, utmMedium: true, utmCampaign: true, clickIdType: true, referrerHost: true },
    take: 100_000,
  });
  const byVisitor = new Map<string, typeof views>();
  for (const v of views) {
    const k = `${v.propertyId}|${v.visitorId}`;
    const list = byVisitor.get(k);
    if (list) list.push(v);
    else byVisitor.set(k, [v]);
  }
  leads.forEach((lead, i) => {
    const visitors = new Set<string>();
    for (const h of keys[i]!) for (const v of byHash.get(h) ?? []) visitors.add(v);
    const limit = lead.createdAt.getTime() + GRACE_MS;
    const seen = new Set<string>();
    const touches: Touch[] = [];
    for (const vk of visitors) {
      for (const v of byVisitor.get(vk) ?? []) {
        const sk = `${v.propertyId}|${v.sessionId}`;
        if (v.createdAt.getTime() > limit || seen.has(sk)) continue;
        seen.add(sk);
        const channel = (v.channel as Channel | null) ?? null;
        touches.push({
          at: v.createdAt.getTime(),
          sessionId: v.sessionId,
          channel,
          source: v.utmSource,
          medium: v.utmMedium,
          campaign: v.utmCampaign,
          clickIdType: v.clickIdType,
          referrerHost: v.referrerHost,
          label: touchSourceLabel({ channel, source: v.utmSource, referrerHost: v.referrerHost, clickIdType: v.clickIdType }),
        });
      }
    }
    if (touches.length) out.set(lead.id, touches.sort((a, b) => a.at - b.at));
  });
  return out;
}

/** Campaigns beyond this many (by visits) are grouped as "Other" for the data-driven models. */
const DATA_DRIVEN_MAX_LABELS = 24;
const isDirect = (t: Touch) => !t.channel || t.channel === "direct";
const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

siteAttributionRouter.get("/site/properties/:propertyId/multitouch", requirePermission("data:view"), async (req, res) => {
  const range = parse(dateRangeQuery, req.query);
  if (Date.parse(range.to) - Date.parse(range.from) > 366 * DAY) throw badRequest("Pick a range of at most a year.");
  const { model, by } = parse(multiTouchQuery, req.query);
  await propertyOf(req);
  const ws = req.workspace!;
  const leads = await prisma.lead.findMany({
    where: { workspaceId: ws.id, createdAt: { gte: new Date(`${range.from}T00:00:00Z`), lt: new Date(Date.parse(`${range.to}T00:00:00Z`) + 2 * DAY) } },
    select: { id: true, email: true, phone: true, createdAt: true, status: true, value: true },
    orderBy: { createdAt: "desc" },
    take: 3000,
  });
  const converted = new Set<string>();
  const touchesBy = await touchesOf(ws.id, leads, converted);
  const labelOf = (t: PathTouch) => (by === "channel" ? (t.channel ? CHANNEL_LABELS[t.channel] : CHANNEL_LABELS.direct) : t.campaign || t.label);

  // Data-driven models learn one weight per channel (or campaign) from every path, with and without a lead.
  let weights: Map<string, number> | null = null;
  let folded: (label: string) => string = (l) => l;
  let dataDriven: SiteMultiTouchDTO["dataDriven"] = null;
  if (isDataDrivenModel(model)) {
    const converting = leads.flatMap((l) => {
      const ts = touchesBy.get(l.id);
      return ts?.length ? [{ steps: ts.map(labelOf), conversions: 1, nulls: 0 }] : [];
    });
    const rangeEnd = new Date(Date.parse(`${range.to}T00:00:00Z`) + DAY);
    const nonConverting = await nonConvertingPaths(ws.id, { from: new Date(`${range.from}T00:00:00Z`), to: rangeEnd }, converted, labelOf);
    const all = capLabels([...converting, ...nonConverting], DATA_DRIVEN_MAX_LABELS);
    const kept = new Set(all.flatMap((p) => p.steps));
    folded = (l) => (kept.has(l) ? l : "Other");
    const guard = dataDrivenGuard(all);
    const base = { converting: converting.length, nonConverting: nonConverting.length, labels: kept.size };
    if (guard) {
      dataDriven = { ready: false, message: guard, ...base, method: model === "markov" ? "markov" : "exact", weights: [] };
    } else {
      const learned = model === "markov" ? { ...markovAttribution(all), method: "markov" as const } : shapleyAttribution(all);
      weights = new Map(learned.weights.map((w) => [w.label, w.share]));
      dataDriven = {
        ready: true,
        message: nonConverting.length ? null : "No visits without a lead were found in this period, so the model learned only from paths that ended in a lead.",
        ...base,
        method: learned.method,
        weights: learned.weights.map((w) => ({ label: w.label, share: round(w.share, 4) })),
      };
    }
  }

  type Row = SiteMultiTouchDTO["rows"][number];
  const rows = new Map<string, Row>();
  const paths = new Map<string, { steps: string[]; leads: number; days: number; touches: number }>();
  let matched = 0;
  let touchSum = 0;
  let daySum = 0;
  let wonValue = 0;
  for (const lead of leads) {
    const touches = touchesBy.get(lead.id);
    if (!touches?.length) continue;
    matched++;
    const leadAt = lead.createdAt.getTime();
    const days = Math.max(0, leadAt - touches[0]!.at) / DAY;
    touchSum += touches.length;
    daySum += days;
    const qualified = lead.status === "QUALIFIED" || lead.status === "WON";
    const won = lead.status === "WON";
    const value = won && lead.value != null ? Number(lead.value) : 0;
    wonValue += value;
    const credits = isDataDrivenModel(model)
      ? weights
        ? creditByWeights(touches.map((t) => folded(labelOf(t))), weights)
        : null
      : touchCredits(touches.map((t) => ({ at: t.at, direct: isDirect(t) })), model, leadAt);
    if (credits) touches.forEach((t, i) => {
      const label = labelOf(t);
      let r = rows.get(label);
      if (!r) rows.set(label, (r = { label, channel: by === "channel" ? (t.channel ?? "direct") : t.channel, touches: 0, leads: 0, qualified: 0, won: 0, wonValue: 0 }));
      const c = credits[i] ?? 0;
      r.touches++;
      r.leads += c;
      if (qualified) r.qualified += c;
      if (won) {
        r.won += c;
        r.wonValue += c * value;
      }
    });
    const steps = touchPath(touches.map((t) => t.label));
    const key = steps.join(" → ");
    const p = paths.get(key) ?? { steps, leads: 0, days: 0, touches: 0 };
    p.leads++;
    p.days += days;
    p.touches += touches.length;
    paths.set(key, p);
  }

  const dto: SiteMultiTouchDTO = {
    model,
    by,
    currency: ws.currency,
    rows: [...rows.values()]
      .map((r) => ({ ...r, leads: round(r.leads), qualified: round(r.qualified), won: round(r.won), wonValue: round(r.wonValue) }))
      .sort((a, b) => b.leads - a.leads || b.wonValue - a.wonValue || b.touches - a.touches)
      .slice(0, 30),
    paths: [...paths.values()]
      .sort((a, b) => b.leads - a.leads || a.steps.length - b.steps.length)
      .slice(0, 15)
      .map((p) => ({ steps: p.steps, leads: p.leads, avgDaysToLead: round(p.days / p.leads, 1), avgTouches: round(p.touches / p.leads, 1) })),
    totals: { leads: leads.length, matched, avgTouches: matched ? round(touchSum / matched, 1) : 0, avgDaysToLead: matched ? round(daySum / matched, 1) : 0, wonValue: round(wonValue) },
    dataDriven,
  };
  res.json(dto);
});

/** Every visit one lead made before becoming a lead, with each model's share of the credit. Not reachable from share links. */
siteAttributionRouter.get("/site/leads/:leadId/touches", requirePermission("data:view"), async (req, res) => {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id }, select: { id: true, email: true, phone: true, createdAt: true } });
  if (!lead) throw notFound("Lead");
  const touches = (await touchesOf(req.workspace!.id, [lead])).get(lead.id) ?? [];
  const leadAt = lead.createdAt.getTime();
  const simple = touches.map((t) => ({ at: t.at, direct: isDirect(t) }));
  const byModel = Object.fromEntries(ATTRIBUTION_MODELS.map((m) => [m, touchCredits(simple, m, leadAt)])) as Record<AttributionModel, number[]>;
  const dto: SiteLeadTouchesDTO = {
    found: touches.length > 0,
    leadAt: lead.createdAt.toISOString(),
    path: touchPath(touches.map((t) => t.label)),
    touches: touches.map((t, i) => ({
      at: new Date(t.at).toISOString(),
      sessionId: t.sessionId,
      label: t.label,
      channel: t.channel,
      source: t.source ?? t.referrerHost,
      medium: t.medium,
      campaign: t.campaign,
      clickIdType: t.clickIdType,
      daysBeforeLead: round(Math.max(0, leadAt - t.at) / DAY, 1),
      credit: Object.fromEntries(ATTRIBUTION_MODELS.map((m) => [m, round(byModel[m][i] ?? 0, 4)])) as Record<AttributionModel, number>,
    })),
  };
  res.json(dto);
});

// ───────── Cross-domain tracking: linked domains ─────────

siteAttributionRouter.get("/site/properties/:propertyId/linked-domains", requirePermission("data:view"), async (req, res) => {
  const p = await propertyOf(req);
  res.json({ domain: p.domain, domains: p.linkedDomains });
});

siteAttributionRouter.put("/site/properties/:propertyId/linked-domains", requirePermission("integrations:manage"), async (req, res) => {
  const { domains } = parse(siteLinkedDomainsSchema, req.body ?? {});
  const p = await propertyOf(req);
  const own = p.domain.replace(/:\d+$/, "");
  const list = [...new Set(domains)];
  const same = list.find((d) => d === own || d.endsWith(`.${own}`));
  if (same) throw badRequest(`${same} is part of ${own}, which is already tracked. Link only the site's other domains.`);
  const updated = await prisma.siteProperty.update({ where: { id: p.id }, data: { linkedDomains: list } });
  forgetSiteProperty(p.publicKey);
  await audit({
    orgId: req.org!.id,
    workspaceId: req.workspace!.id,
    userId: req.userId,
    action: "site.updated",
    entityType: "site",
    entityId: p.id,
    entityName: p.name,
    changes: { linkedDomains: { from: p.linkedDomains, to: list } },
    ip: req.ip,
  });
  res.json({ domain: updated.domain, domains: updated.linkedDomains });
});
