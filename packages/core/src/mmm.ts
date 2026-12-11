/**
 * Marketing mix model per workspace: builds the daily series (synced ad spend per platform in the workspace currency,
 * offline channels the team entered, and the outcome), fits the model from @ashniva/shared in the worker, caches the
 * result on an MmmRun, and sets it next to incrementality tests (D9) and attributed leads (F22 / platform).
 *
 * Outcome:
 *  - leads: every lead (any source; spam and abandoned forms left out) per day in the workspace timezone
 *  - revenue: Shopify orders (net of refunds, cancelled and test orders left out) + offline sales not matched to a
 *    lead + the value of won leads (by the day the lead came in), converted to the workspace currency
 */
import { num, prisma } from "@ashniva/db";
import {
  MMM_MAX_DAYS,
  PLATFORM_INFO,
  VISIBLE_PLATFORMS,
  addDays,
  checkMmmData,
  eachDay,
  fitMmm,
  mmmSettingsSchema,
  type MmmComparisonRow,
  type MmmInput,
  type MmmOfflineSpendDTO,
  type MmmResultDTO,
  type MmmRunDTO,
  type MmmSettings,
  type Platform,
} from "@ashniva/shared";
import { dayIn } from "./digest";
import { isOrgLocked } from "./entitlements";
import { fxContext } from "./fx";
import { getAutomationQueue } from "./queue";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dateOnly = (d: string) => new Date(`${d}T00:00:00Z`);
const localDay = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);

export const offlineChannelKey = (name: string) => `offline:${name.trim().toLowerCase().replace(/\s+/g, " ")}`;

export function toOfflineSpendDTO(r: { id: string; channel: string; startDate: Date; endDate: Date; amount: unknown; note: string | null; createdAt: Date }): MmmOfflineSpendDTO {
  return { id: r.id, channel: r.channel, startDate: iso(r.startDate), endDate: iso(r.endDate), amount: num(r.amount as never), note: r.note, createdAt: r.createdAt.toISOString() };
}

export function toMmmRunDTO(r: { id: string; status: string; outcome: string; settings: unknown; error: string | null; result: unknown; createdAt: Date; finishedAt: Date | null }): MmmRunDTO {
  const settings = mmmSettingsSchema.safeParse(r.settings);
  return {
    id: r.id,
    status: r.status as MmmRunDTO["status"],
    outcome: r.outcome as MmmRunDTO["outcome"],
    settings: settings.success ? settings.data : { outcome: r.outcome as MmmSettings["outcome"], days: 365 },
    error: r.error,
    result: (r.result as MmmResultDTO | null) ?? null,
    createdAt: r.createdAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}

/** The daily series for the model, from the first day with any spend or outcome up to yesterday. */
export async function buildMmmInput(workspaceId: string, settings: MmmSettings, now = new Date()): Promise<{ input: MmmInput; currency: string; attributed: Map<string, number> }> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true, timezone: true } });
  const to = addDays(dayIn(now, ws.timezone), -1);
  const from = addDays(to, -(Math.min(settings.days, MMM_MAX_DAYS) - 1));
  const days = eachDay(from, to);
  const index = new Map(days.map((d, i) => [d, i]));
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId, platform: { in: [...VISIBLE_PLATFORMS] }, connection: { status: { not: "REVOKED" } } }, select: { id: true, currency: true, platform: true } });
  const shopify = await prisma.shopifyStore.findMany({ where: { adAccount: { workspaceId } }, select: { id: true } });
  const offlineSalesCurrencies = settings.outcome === "revenue" ? await prisma.offlineSale.findMany({ where: { workspaceId, orderedAt: { gte: dateOnly(addDays(from, -1)) } }, distinct: ["currency"], select: { currency: true } }) : [];
  const shopCurrencies = shopify.length ? await prisma.shopifyOrder.findMany({ where: { storeId: { in: shopify.map((s) => s.id) } }, distinct: ["currency"], select: { currency: true } }) : [];
  const fx = await fxContext(ws.currency, [...accounts, ...[...offlineSalesCurrencies, ...shopCurrencies].map((c, i) => ({ id: `cur${i}`, currency: c.currency }))], { from, to });

  // Paid channels: campaign-level spend per platform per day.
  const spendRows = await prisma.metricDaily.groupBy({ by: ["adAccountId", "platform", "date"], where: { level: "CAMPAIGN", adAccountId: { in: accounts.map((a) => a.id) }, date: { gte: dateOnly(from), lte: dateOnly(to) } }, _sum: { spend: true, conversionValue: true } });
  const channels = new Map<string, { key: string; label: string; offline: boolean; spend: number[] }>();
  const attributedValue = new Map<string, number>();
  for (const r of spendRows) {
    const i = index.get(iso(r.date));
    if (i == null) continue;
    const f = fx.accountFactor(r.adAccountId, r.date);
    const key = r.platform as string;
    const c = channels.get(key) ?? { key, label: PLATFORM_INFO[r.platform as Platform]?.name ?? key, offline: false, spend: days.map(() => 0) };
    c.spend[i]! += num(r._sum.spend ?? 0) * f;
    channels.set(key, c);
    attributedValue.set(key, (attributedValue.get(key) ?? 0) + num(r._sum.conversionValue ?? 0) * f);
  }

  // Offline channels: each entry spread evenly over its days.
  const offline = await prisma.mmmOfflineSpend.findMany({ where: { workspaceId, endDate: { gte: dateOnly(from) }, startDate: { lte: dateOnly(to) } } });
  for (const o of offline) {
    const span = eachDay(iso(o.startDate), iso(o.endDate));
    const perDay = num(o.amount) / span.length;
    const key = offlineChannelKey(o.channel);
    const c = channels.get(key) ?? { key, label: o.channel.trim(), offline: true, spend: days.map(() => 0) };
    for (const d of span) {
      const i = index.get(d);
      if (i != null) c.spend[i]! += perDay;
    }
    channels.set(key, c);
  }

  // Outcome.
  const outcome = days.map(() => 0);
  const startInstant = new Date(dateOnly(from).getTime() - 86_400_000);
  const endInstant = new Date(dateOnly(to).getTime() + 2 * 86_400_000);
  const attributedLeads = new Map<string, number>();
  const leads = await prisma.lead.findMany({
    where: { workspaceId, createdTime: { gte: startInstant, lt: endInstant }, quality: { not: "SPAM" }, isPartial: false },
    select: { createdTime: true, platform: true, status: true, value: true },
  });
  for (const l of leads) {
    const i = index.get(localDay(l.createdTime, ws.timezone));
    if (i == null) continue;
    if (settings.outcome === "leads") {
      outcome[i]! += 1;
      if (l.platform) attributedLeads.set(l.platform, (attributedLeads.get(l.platform) ?? 0) + 1);
    } else if (l.status === "WON" && l.value != null) {
      outcome[i]! += num(l.value);
      if (l.platform) attributedLeads.set(l.platform, (attributedLeads.get(l.platform) ?? 0) + num(l.value));
    }
  }
  if (settings.outcome === "revenue") {
    if (shopify.length) {
      const orders = await prisma.shopifyOrder.findMany({ where: { storeId: { in: shopify.map((s) => s.id) }, orderedAt: { gte: startInstant, lt: endInstant }, cancelledAt: null, test: false }, select: { orderedAt: true, totalPrice: true, refundedAmount: true, currency: true } });
      for (const o of orders) {
        const d = localDay(o.orderedAt, ws.timezone);
        const i = index.get(d);
        if (i != null) outcome[i]! += (num(o.totalPrice) - num(o.refundedAmount)) * fx.factor(o.currency, d);
      }
    }
    // Offline sales already matched to a lead are counted through the lead's value, so only unmatched ones are added.
    const sales = await prisma.offlineSale.findMany({ where: { workspaceId, leadId: null, orderedAt: { gte: startInstant, lt: endInstant } }, select: { orderedAt: true, amount: true, currency: true } });
    for (const s of sales) {
      const d = localDay(s.orderedAt, ws.timezone);
      const i = index.get(d);
      if (i != null) outcome[i]! += num(s.amount) * fx.factor(s.currency, d);
    }
  }

  // Start at the first day with any data, so empty history doesn't count as "days of data".
  const list = [...channels.values()];
  let first = days.findIndex((_, i) => outcome[i]! > 0 || list.some((c) => c.spend[i]! > 0));
  if (first < 0) first = days.length;
  const attributed = settings.outcome === "leads" ? attributedLeads : new Map([...attributedValue, ...attributedLeads].map(([k]) => [k, (attributedValue.get(k) ?? 0) + (attributedLeads.get(k) ?? 0)]));
  return {
    currency: ws.currency,
    attributed,
    input: {
      days: days.slice(first),
      outcome: outcome.slice(first),
      channels: list.map((c) => ({ ...c, spend: c.spend.slice(first) })),
    },
  };
}

/** MMM channel shares next to attributed shares and incrementality results, where the workspace has them. */
async function comparison(workspaceId: string, result: MmmResultDTO["model"], attributed: Map<string, number>): Promise<MmmComparisonRow[]> {
  const [studies, tests] = await Promise.all([
    prisma.liftStudy.findMany({ where: { workspaceId, liftPct: { not: null } }, orderBy: { endDate: "desc" }, select: { platform: true, liftPct: true, name: true, endDate: true } }),
    prisma.geoTest.findMany({ where: { workspaceId, status: "COMPLETED" }, orderBy: { endDate: "desc" }, select: { name: true, campaignIds: true, result: true } }),
  ]);
  const testPlatform = new Map<string, { lift: number; name: string }>();
  for (const t of tests) {
    const lift = (t.result as { lift?: number | null } | null)?.lift;
    if (lift == null || !t.campaignIds.length) continue;
    const c = await prisma.campaign.findFirst({ where: { id: { in: t.campaignIds } }, select: { platform: true } });
    if (c && !testPlatform.has(c.platform)) testPlatform.set(c.platform, { lift: lift * 100, name: t.name });
  }
  const modelled = result.channels.filter((c) => !c.offline);
  const attrTotal = modelled.reduce((s, c) => s + (attributed.get(c.key) ?? 0), 0);
  return result.channels.map((c) => {
    const study = studies.find((s) => s.platform === c.key);
    const geo = testPlatform.get(c.key);
    return {
      key: c.key,
      label: c.label,
      mmmShare: c.share,
      attributedShare: c.offline || attrTotal <= 0 ? null : Math.round(((attributed.get(c.key) ?? 0) / attrTotal) * 10_000) / 10_000,
      liftPct: geo ? Math.round(geo.lift * 10) / 10 : study?.liftPct != null ? study.liftPct : null,
      liftSource: geo ? `Geo test: ${geo.name}` : study ? `Lift study: ${study.name}` : null,
    };
  });
}

/** Fits one queued run. Not enough data → "insufficient" with the reason; never throws. */
export async function runMmm(runId: string, now = new Date()): Promise<MmmRunDTO["status"]> {
  const claimed = await prisma.mmmRun.updateMany({ where: { id: runId, status: "queued" }, data: { status: "running", startedAt: now } });
  if (!claimed.count) return (await prisma.mmmRun.findUnique({ where: { id: runId }, select: { status: true } }))?.status as MmmRunDTO["status"];
  const run = await prisma.mmmRun.findUniqueOrThrow({ where: { id: runId } });
  try {
    const settings = mmmSettingsSchema.parse({ ...(run.settings as object), outcome: run.outcome });
    const { input, currency, attributed } = await buildMmmInput(run.workspaceId, settings, now);
    const check = checkMmmData(input);
    if (!check.ok) {
      await prisma.mmmRun.update({ where: { id: runId }, data: { status: "insufficient", error: check.reason, result: { excluded: check.excluded } as never, finishedAt: new Date() } });
      return "insufficient";
    }
    const model = fitMmm(input, { outcome: settings.outcome });
    const result: MmmResultDTO = {
      model,
      outcome: settings.outcome,
      currency,
      comparison: await comparison(run.workspaceId, model, attributed),
      offlineChannels: input.channels.filter((c) => c.offline).map((c) => c.label),
    };
    await prisma.mmmRun.update({ where: { id: runId }, data: { status: "done", result: result as never, error: null, finishedAt: new Date() } });
    return "done";
  } catch (err) {
    console.error("[mmm] run failed", runId, err);
    await prisma.mmmRun.update({ where: { id: runId }, data: { status: "failed", error: err instanceof Error ? err.message.slice(0, 300) : "The model couldn't be fitted.", finishedAt: new Date() } });
    return "failed";
  }
}

/** Queues a run (one waiting run per workspace) and hands it to the worker; the tick picks it up if Redis is down. */
export async function queueMmmRun(workspace: { id: string; orgId: string }, settings: MmmSettings, userId: string | null) {
  const waiting = await prisma.mmmRun.findFirst({ where: { workspaceId: workspace.id, status: { in: ["queued", "running"] } } });
  if (waiting) return waiting;
  const run = await prisma.mmmRun.create({ data: { orgId: workspace.orgId, workspaceId: workspace.id, outcome: settings.outcome, settings, createdById: userId } });
  await getAutomationQueue()
    .add("mmm-run", { runId: run.id }, { jobId: `mmm-${run.id}`, attempts: 1, removeOnComplete: true, removeOnFail: 50 })
    .catch((err: unknown) => console.warn("[mmm] couldn't queue the run; the tick will pick it up", err instanceof Error ? err.message : err));
  return run;
}

/**
 * Worker tick: queued runs (lost jobs), runs stuck in "running" for an hour, and a weekly refresh of each workspace's
 * latest finished model so it stays current without anyone pressing a button.
 */
export async function mmmTick(now = new Date()) {
  await prisma.mmmRun.updateMany({ where: { status: "running", startedAt: { lt: new Date(now.getTime() - 60 * 60_000) } }, data: { status: "queued" } });
  const queued = await prisma.mmmRun.findMany({ where: { status: "queued", createdAt: { lt: new Date(now.getTime() - 2 * 60_000) } }, select: { id: true }, take: 5, orderBy: { createdAt: "asc" } });
  let ran = 0;
  for (const r of queued) {
    await runMmm(r.id, now);
    ran++;
  }
  const stale = await prisma.mmmRun.findMany({
    where: { status: { in: ["done", "insufficient"] }, finishedAt: { lt: new Date(now.getTime() - 7 * 86_400_000) }, workspace: { archivedAt: null } },
    distinct: ["workspaceId"],
    orderBy: [{ workspaceId: "asc" }, { createdAt: "desc" }],
    select: { workspaceId: true, orgId: true, settings: true, outcome: true, createdAt: true, workspace: { select: { org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
  });
  let refreshed = 0;
  for (const s of stale) {
    if (isOrgLocked(s.workspace.org, now)) continue;
    const newer = await prisma.mmmRun.findFirst({ where: { workspaceId: s.workspaceId, createdAt: { gt: s.createdAt } }, select: { id: true } });
    if (newer) continue;
    const settings = mmmSettingsSchema.parse({ ...(s.settings as object), outcome: s.outcome });
    await queueMmmRun({ id: s.workspaceId, orgId: s.orgId }, settings, null);
    refreshed++;
  }
  return { ran, refreshed };
}
