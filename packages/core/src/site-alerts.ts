/**
 * Website alerts, checked by the worker every hour from the tracked visits. The last 24 hours are
 * compared with the daily average of the seven days before:
 *  - tracking stopped: a site that had visits received none for a day (script removed or broken)
 *  - traffic drop: visits fell by more than half
 *  - form drop: fewer of the people who start a form send it
 *  - error spike: far more visits ran into a JavaScript error
 * One notification per workspace and kind, at most one a day. Uses the workspace's anomaly alerts switch.
 */
import { prisma } from "@ashniva/db";
import { changeCampaignStatus, campaignWithConnection } from "./campaign-actions";
import { isOrgLocked } from "./entitlements";
import { notify } from "./notifications";

export interface SiteStats {
  /** Visits (sessions) in the last 24 hours and in the 7 days before that, in total. */
  sessionsNow: number;
  sessionsPrev: number;
  formStartsNow: number;
  formSentNow: number;
  formStartsPrev: number;
  formSentPrev: number;
  errorSessionsNow: number;
  errorSessionsPrev: number;
  hoursSinceLastEvent: number | null;
}

export const SITE_ALERT = {
  /** Average visits a day needed before drops are judged; tiny sites swing too much. */
  minDailyVisits: 10,
  dropBelow: 0.5,
  minFormStarts: 10,
  formRatio: 0.6,
  errorMinSessions: 10,
  errorRatio: 3,
} as const;

export type SiteFindingKind = "tracking_stopped" | "traffic_drop" | "form_drop" | "error_spike";
export interface SiteFinding {
  kind: SiteFindingKind;
  text: string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const rate = (sent: number, starts: number) => (starts > 0 ? Math.min(1, sent / Math.max(starts, sent)) : 0);

export function detectSiteProblems(s: SiteStats, domain: string): SiteFinding[] {
  const daily = s.sessionsPrev / 7;
  const out: SiteFinding[] = [];
  if (daily >= SITE_ALERT.minDailyVisits && s.sessionsNow === 0) {
    const h = s.hoursSinceLastEvent;
    out.push({ kind: "tracking_stopped", text: `${domain}: no visits recorded${h != null ? ` for ${Math.round(h)} hours` : ""}, usually about ${Math.round(daily)} a day. The tracking code may have been removed or broken.` });
    return out;
  }
  if (daily >= SITE_ALERT.minDailyVisits && s.sessionsNow < daily * SITE_ALERT.dropBelow) {
    out.push({ kind: "traffic_drop", text: `${domain}: ${s.sessionsNow} visits in the last 24 hours against about ${Math.round(daily)} a day before (down ${pct(1 - s.sessionsNow / daily)}). Check that ads are running and the site is up.` });
  }
  const startsPrevDaily = s.formStartsPrev / 7;
  if (s.formStartsNow >= SITE_ALERT.minFormStarts && startsPrevDaily >= SITE_ALERT.minFormStarts) {
    const before = rate(s.formSentPrev, s.formStartsPrev);
    const now = rate(s.formSentNow, s.formStartsNow);
    if (before > 0 && now < before * SITE_ALERT.formRatio) {
      out.push({ kind: "form_drop", text: `${domain}: ${pct(now)} of people who start a form now send it, against ${pct(before)} before. A form may be broken. Test it and watch a recent recording.` });
    }
  }
  const errDaily = s.errorSessionsPrev / 7;
  if (s.errorSessionsNow >= SITE_ALERT.errorMinSessions && s.errorSessionsNow >= Math.max(errDaily, 1) * SITE_ALERT.errorRatio) {
    out.push({ kind: "error_spike", text: `${domain}: ${s.errorSessionsNow} visits ran into a site error in the last 24 hours (usually about ${Math.round(errDaily)}). See Problems & speed.` });
  }
  return out;
}

const dayMs = 86_400_000;
const ROLES = ["OWNER", "ADMIN", "MANAGER"] as const;
const TITLES: Record<SiteFindingKind, (n: number) => string> = {
  tracking_stopped: (n) => `Website tracking stopped on ${n} site${n === 1 ? "" : "s"}`,
  traffic_drop: (n) => `Website visits dropped sharply on ${n} site${n === 1 ? "" : "s"}`,
  form_drop: (n) => `Fewer people finish a form on ${n} site${n === 1 ? "" : "s"}`,
  error_spike: (n) => `Website errors jumped on ${n} site${n === 1 ? "" : "s"}`,
};

export async function checkSiteAlerts(now = new Date()): Promise<{ checked: number; alerts: number }> {
  const all = await prisma.siteProperty.findMany({ where: { archivedAt: null }, select: { id: true, domain: true, orgId: true, workspaceId: true, lastEventAt: true, autoPause: true } });
  const workspaces = new Map(
    (await prisma.workspace.findMany({ where: { id: { in: [...new Set(all.map((s) => s.workspaceId))] }, archivedAt: null }, select: { id: true, anomalyEnabled: true } })).map((w) => [w.id, w]),
  );
  const orgs = new Map(
    (await prisma.organization.findMany({ where: { id: { in: [...new Set(all.map((s) => s.orgId))] } }, select: { id: true, plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } })).map((o) => [o.id, o]),
  );
  const sites = all.filter((s) => {
    const w = workspaces.get(s.workspaceId);
    const o = orgs.get(s.orgId);
    return !!w && !!o && w.anomalyEnabled !== false && !isOrgLocked(o, now);
  });
  if (!sites.length) return { checked: 0, alerts: 0 };

  const d1 = new Date(now.getTime() - dayMs);
  const d8 = new Date(now.getTime() - 8 * dayMs);
  const found = new Map<string, { orgId: string; lines: string[] }>();
  for (const site of sites) {
    const [r] = await prisma.$queryRaw<Record<string, bigint>[]>`
      SELECT
        count(DISTINCT "sessionId") FILTER (WHERE "createdAt" >= ${d1}) AS s_now,
        count(DISTINCT "sessionId") FILTER (WHERE "createdAt" < ${d1}) AS s_prev,
        count(DISTINCT "sessionId") FILTER (WHERE name = 'form_start' AND "createdAt" >= ${d1}) AS fs_now,
        count(DISTINCT "sessionId") FILTER (WHERE name = 'form_submit' AND "createdAt" >= ${d1}) AS fx_now,
        count(DISTINCT "sessionId") FILTER (WHERE name = 'form_start' AND "createdAt" < ${d1}) AS fs_prev,
        count(DISTINCT "sessionId") FILTER (WHERE name = 'form_submit' AND "createdAt" < ${d1}) AS fx_prev,
        count(DISTINCT "sessionId") FILTER (WHERE name = 'js_error' AND "createdAt" >= ${d1}) AS e_now,
        count(DISTINCT "sessionId") FILTER (WHERE name = 'js_error' AND "createdAt" < ${d1}) AS e_prev
      FROM site_events WHERE "propertyId" = ${site.id} AND "createdAt" >= ${d8}`;
    const n = (k: string) => Number(r?.[k] ?? 0);
    const findings = detectSiteProblems(
      {
        sessionsNow: n("s_now"),
        sessionsPrev: n("s_prev"),
        formStartsNow: n("fs_now"),
        formSentNow: n("fx_now"),
        formStartsPrev: n("fs_prev"),
        formSentPrev: n("fx_prev"),
        errorSessionsNow: n("e_now"),
        errorSessionsPrev: n("e_prev"),
        hoursSinceLastEvent: site.lastEventAt ? (now.getTime() - site.lastEventAt.getTime()) / 3_600_000 : null,
      },
      site.domain,
    );
    if (site.autoPause) await guardAds(site, findings.map((f) => f.kind), d1, now).catch((err) => console.error("[site guard]", site.id, err));
    for (const f of findings) {
      const key = `${site.workspaceId}|${f.kind}`;
      const hit = found.get(key) ?? { orgId: site.orgId, lines: [] };
      hit.lines.push(f.text);
      found.set(key, hit);
    }
  }

  let alerts = 0;
  for (const [key, { orgId, lines }] of found) {
    const [workspaceId, kind] = key.split("|") as [string, SiteFindingKind];
    const type = `site.${kind}`;
    const recent = await prisma.notification.findFirst({ where: { orgId, workspaceId, type, createdAt: { gte: new Date(now.getTime() - dayMs) } }, select: { id: true } });
    if (recent) continue;
    await notify({
      orgId,
      workspaceId,
      type,
      title: TITLES[kind](lines.length),
      body: lines.join("\n"),
      link: `/w/${workspaceId}/site`,
      ctaLabel: "Open site analytics",
      roles: [...ROLES],
      email: true,
      emailPref: "anomalyAlerts",
    });
    alerts++;
  }
  return { checked: sites.length, alerts };
}

/** Whether an ad's landing page is this page of this site. Query strings and a trailing slash do not count. */
export function adLandsOn(finalUrl: string | null | undefined, domain: string, path: string): boolean {
  if (!finalUrl) return false;
  try {
    const u = new URL(finalUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const bare = domain.replace(/:\d+$/, "");
    if (host !== bare && !host.endsWith(`.${bare}`)) return false;
    const norm = (x: string) => (x.length > 1 ? x.replace(/\/+$/, "") : x) || "/";
    return norm(u.pathname) === norm(path);
  } catch {
    return false;
  }
}

/**
 * Switched on per site. When a form stops being sent or errors pile up on a page, ads that land on that
 * exact page are paused, so the money stops going to a page that cannot turn visitors into leads.
 * Each pause is in the activity log as "Site guard", and the admins are told which page and which ads.
 */
async function guardAds(site: { id: string; domain: string; orgId: string; workspaceId: string }, kinds: SiteFindingKind[], since: Date, now: Date) {
  const broken: { path: string; why: string }[] = [];
  if (kinds.includes("form_drop")) {
    const rows = await prisma.$queryRaw<{ path: string; starts: bigint; sent: bigint }[]>`
      WITH per AS (SELECT path, "sessionId", bool_or(name = 'form_submit') AS sent FROM site_events
        WHERE "propertyId" = ${site.id} AND "createdAt" >= ${since} AND name IN ('form_start', 'form_submit') AND path IS NOT NULL GROUP BY 1, 2)
      SELECT path, count(*) AS starts, count(*) FILTER (WHERE sent) AS sent FROM per GROUP BY 1`;
    for (const r of rows) if (Number(r.starts) >= 5 && Number(r.sent) / Number(r.starts) < 0.5) broken.push({ path: r.path, why: "its form stopped being sent" });
  }
  if (kinds.includes("error_spike")) {
    const rows = await prisma.$queryRaw<{ path: string; c: bigint }[]>`
      SELECT path, count(DISTINCT "sessionId") AS c FROM site_events WHERE "propertyId" = ${site.id} AND "createdAt" >= ${since} AND name = 'js_error' AND path IS NOT NULL GROUP BY 1`;
    for (const r of rows) if (Number(r.c) >= 5) broken.push({ path: r.path, why: "visitors hit site errors" });
  }
  if (!broken.length) return;

  const ads = await prisma.ad.findMany({
    where: { finalUrl: { contains: site.domain.replace(/:\d+$/, "") }, campaign: { status: "ACTIVE", adAccount: { workspaceId: site.workspaceId } } },
    select: { finalUrl: true, campaignId: true },
  });
  const done: string[] = [];
  const seen = new Set<string>();
  for (const b of broken) {
    const ids = [...new Set(ads.filter((a) => adLandsOn(a.finalUrl, site.domain, b.path)).map((a) => a.campaignId))].filter((id) => !seen.has(id));
    if (!ids.length) continue;
    const campaigns = await prisma.campaign.findMany({ where: { id: { in: ids }, status: "ACTIVE" }, include: campaignWithConnection });
    for (const c of campaigns) {
      seen.add(c.id);
      try {
        const changed = await changeCampaignStatus(c, "PAUSED", { orgId: site.orgId, workspaceId: site.workspaceId, userId: null, via: `Site guard: ${site.domain}${b.path} (${b.why})` });
        if (changed) done.push(`${c.name}: paused because ${b.why} on ${site.domain}${b.path}`);
      } catch (err) {
        console.error("[site guard] could not pause", c.id, err);
      }
    }
  }
  if (!done.length) return;
  await notify({
    orgId: site.orgId,
    workspaceId: site.workspaceId,
    type: "site.ads_paused",
    title: `Paused ${done.length} campaign${done.length === 1 ? "" : "s"} sending visitors to a broken page`,
    body: `${done.join("\n")}\nFix the page, then turn the campaign back on from Campaigns.`,
    link: `/w/${site.workspaceId}/campaigns`,
    ctaLabel: "Open campaigns",
    roles: [...ROLES],
    email: true,
    emailPref: "anomalyAlerts",
  });
  void now;
}
