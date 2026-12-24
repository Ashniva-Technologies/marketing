import { ARCHIVE_KEEP_DAYS } from "@ashniva/shared";
/**
 * Background worker:
 *  - sync queue: platform data syncs and the periodic re-sync fan-out
 *  - automation queue: automation rules, scheduled report emails and monthly spend budgets
 *  - campaign-agent queue: AI campaign agent builds and launches
 */
import { loadEnv } from "@ashniva/core";

loadEnv();

const { Worker } = await import("bullmq");
const { isConnectorError } = await import("@ashniva/connectors");
const { prisma } = await import("@ashniva/db");
const {
  AUTOMATION_QUEUE,
  CONVERSIONS_QUEUE,
  SYNC_QUEUE,
  activeSyncConnectionIds,
  checkAnomalies,
  checkCreativeFatigue,
  checkDataManagerRequests,
  checkSpendBudgets,
  deliverConversion,
  deliverReport,
  checkDashboardAlerts, refreshDueDatasets,
  deliverDashboard,
  enqueueSync,
  evaluateRule,
  getAutomationQueue,
  getConversionsQueue,
  getSyncQueue,
  isOrgLocked,
  loadPlatformSettings,
  redisConnection,
  refreshRates,
  checkSiteAlerts,
  pruneSiteData,
  sendWeeklySiteEmails,
  sendDueDigests,
  sweepConversions,
  syncAudience,
  syncConnection,
  syncDueAudiences,
} = await import("@ashniva/core");
const { queueDueExports, runDataExport } = await import("@ashniva/core");
const { runDueOptimizers, runDueGeoTests } = await import("@ashniva/core");
const { crmTick, pullTick, writeBackLead, runCrmSync, scoreNewLeads, retrainAllModels } = await import("@ashniva/core");
const { checkLeadSla, sendFollowUpReminders } = await import("@ashniva/core");
const { syncDueShopifyStores, runHooksTick } = await import("@ashniva/core");
const { processCallAi, sweepCallAi } = await import("@ashniva/core"); // Call tracking
const { clientUpdatesTick } = await import("@ashniva/core"); // Client updates
const { checkClientWorkReminders } = await import("@ashniva/core"); // Client approvals and tasks
const { onboardingTick } = await import("@ashniva/core"); // Client onboarding
const { runBillingTick } = await import("@ashniva/core"); // Client billing
const { syncSearchAnalytics, syncDueSearchAnalytics, releaseStuckSearchSyncs, runMmm, mmmTick } = await import("@ashniva/core"); // GA4 + Search Console import, marketing mix model
const { pullDueOfflineSheets } = await import("@ashniva/core"); // Offline sales: Google Sheet pulls
const { checkMediaPlanPacing } = await import("@ashniva/core"); // Media plan pacing alerts
const { scoreDueClients, sendDueFeedback, sweepMeetingDecks, generateMeetingDeck } = await import("@ashniva/core"); // Client health, feedback, meeting decks
const { tagWorkspaceCreatives, creativeTagsTick, competitorsTick, sendCompetitorDigests } = await import("@ashniva/core"); // Creative analytics + competitor ads
const { CAMPAIGN_AGENT_QUEUE, getCampaignAgentQueue, runAgentBuild, runAgentLaunch, failAgentJob } = await import("@ashniva/core"); // AI campaign agent (Tara)

const log = (msg: string, extra?: unknown) =>
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`, extra ?? "");

const intervalMin = Number(process.env.SYNC_INTERVAL_MINUTES ?? 180);
// Accounts with running campaigns are synced more often, so rules, budgets and alerts see fresh numbers.
// Set to 0 to turn this off. Mind each platform's API quota before going much below 30.
const activeIntervalMin = Number(process.env.SYNC_ACTIVE_INTERVAL_MINUTES ?? 30);

// Keys and prices from the admin console; refreshed before each job (cached for a few seconds).
await loadPlatformSettings(true).catch((err: unknown) => log("Couldn't load platform settings; using .env only", err));
const refreshSettings = () => loadPlatformSettings().catch(() => undefined);

// ───────── Sync ─────────

const syncWorker = new Worker(
  SYNC_QUEUE,
  async (job) => {
    await refreshSettings();
    if (job.name === "sync-all") {
      // Fan out one job per healthy connection whose org is on an active plan.
      const connections = await prisma.platformConnection.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } },
      });
      const active = connections.filter((c) => !isOrgLocked(c.org));
      for (const c of active) await enqueueSync(c.id, "schedule");
      return { queued: active.length };
    }

    if (job.name === "sync-active") {
      const ids = await activeSyncConnectionIds(new Date(), Math.max(5, Math.floor(activeIntervalMin * 0.6)));
      for (const id of ids) await enqueueSync(id, "schedule");
      return { queued: ids.length };
    }

    const { connectionId, trigger } = job.data;
    log(`sync start ${connectionId} (${trigger})`);
    try {
      const stats = await syncConnection(connectionId, trigger);
      log(`sync done ${connectionId}`, stats);
      return stats;
    } catch (err) {
      // Expired credentials or missing permissions won't fix themselves; don't retry.
      if (isConnectorError(err) && !err.retryable) {
        log(`sync failed permanently ${connectionId}: ${err.message}`);
        await job.discard();
      }
      throw err;
    }
  },
  { connection: redisConnection(), concurrency: 4 },
);

// ───────── Automation ─────────

const automationWorker = new Worker(
  AUTOMATION_QUEUE,
  async (job) => {
    await refreshSettings();
    const queue = getAutomationQueue();
    const now = new Date();
    switch (job.name) {
      case "rules-tick": {
        const due = await prisma.rule.findMany({
          where: { isActive: true, workspace: { archivedAt: null }, OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }] },
          select: { id: true, nextRunAt: true },
        });
        // The due time is part of the id so a failed run can't block later runs.
        for (const r of due) await queue.add("rule", { ruleId: r.id }, { jobId: `rule-${r.id}-${r.nextRunAt?.getTime() ?? 0}` });
        return { queued: due.length };
      }
      case "reports-tick": {
        const scheduled = await prisma.report.findMany({
          where: { scheduleFrequency: { not: null }, nextRunAt: { lte: now }, workspace: { archivedAt: null } },
          select: { id: true, nextRunAt: true, org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } },
        });
        // Organizations on an inactive plan get no scheduled reports (their data isn't synced either).
        const due = scheduled.filter((r) => !isOrgLocked(r.org));
        for (const r of due) await queue.add("report", { reportId: r.id }, { jobId: `report-${r.id}-${r.nextRunAt?.getTime() ?? 0}` });
        return { queued: due.length };
      }
      case "dashboards-tick": {
        const scheduled = await prisma.dashboardSchedule.findMany({
          where: { nextRunAt: { lte: now }, dashboard: { archivedAt: null, workspace: { archivedAt: null } } },
          select: { id: true, nextRunAt: true, dashboard: { select: { org: { select: { plan: true, trialEndsAt: true, subscriptionStatus: true, currentPeriodEnd: true } } } } },
        });
        // Archived dashboards are kept for a while, then deleted for good (versions, links and history go with them).
        await prisma.dashboard.deleteMany({ where: { archivedAt: { lt: new Date(now.getTime() - ARCHIVE_KEEP_DAYS * 86_400_000) } } });
        const due = scheduled.filter((r) => !isOrgLocked(r.dashboard.org));
        for (const r of due) await queue.add("dashboard-email", { scheduleId: r.id }, { jobId: `dashboard-${r.id}-${r.nextRunAt.getTime()}` });
        const alerted = await checkDashboardAlerts(now);
        const refreshed = await refreshDueDatasets(now);
        return { queued: due.length, alerted, refreshed };
      }
      case "dashboard-email": {
        const status = await deliverDashboard(job.data.scheduleId);
        log(`dashboard schedule ${job.data.scheduleId}: ${status}`);
        return { status };
      }
      case "rule": {
        const run = await evaluateRule(job.data.ruleId);
        log(`rule ${job.data.ruleId}: evaluated ${run.evaluated}, matched ${run.matched}`);
        return { matched: run.matched };
      }
      case "report": {
        await deliverReport(job.data.reportId);
        log(`report ${job.data.reportId} delivered`);
        return { ok: true };
      }
      case "spend-tick": {
        // Monthly budgets: alerts at the alert percent and at the budget, and the optional pause.
        const run = await checkSpendBudgets(now);
        if (run.alerts || run.paused) log(`spend: ${run.checked} budgets, ${run.alerts} alerts, ${run.paused} campaigns paused`);
        return run;
      }
      case "anomaly-tick": {
        // Spend spikes and campaigns that spend without recording conversions.
        const run = await checkAnomalies(now);
        if (run.alerts) log(`anomalies: ${run.checked} campaigns checked, ${run.alerts} alerts`);
        // The same hourly pass also watches tracked websites.
        const site = await checkSiteAlerts(now);
        if (site.alerts) log(`site alerts: ${site.checked} sites checked, ${site.alerts} alerts`);
        return { ...run, site };
      }
      case "fatigue-tick": {
        // Ads whose click rate wore out against their first days; one alert per workspace for new ones.
        const run = await checkCreativeFatigue(now);
        if (run.alerts) log(`creative fatigue: ${run.checked} ads checked, ${run.alerts} alerts`);
        return run;
      }
      case "audiences-tick": {
        // Customer lists on Meta and Google, brought up to date every 6 hours (only the changes are sent).
        const run = await syncDueAudiences(now);
        if (run.checked) log(`audiences: ${run.synced} synced, ${run.failed} failed`);
        return run;
      }
      case "audience-sync": {
        return syncAudience(job.data.audienceId);
      }
      case "conversions-tick": {
        // Events left waiting because Redis was unreachable when they were recorded.
        return sweepConversions();
      }
      case "data-manager-tick": {
        // Google processes Data Manager uploads after the 200: confirm or record the rejections (30 min to 24 h later),
        // and send halves again to find which members it rejected when it gave a count only.
        const run = await checkDataManagerRequests(now);
        if (run.conversions.checked || run.audiences.checked || run.verifications.sent) log("data manager checks", run);
        return run;
      }
      case "digest-tick": {
        // The 9:00 morning summaries, in each workspace's own timezone.
        const run = await sendDueDigests(now);
        if (run.sent) log(`digests: ${run.sent} sent`);
        return run;
      }
      case "site-weekly": {
        const run = await sendWeeklySiteEmails();
        if (run.sent) log(`site weekly emails: sent ${run.sent}`);
        return run;
      }
      case "site-retention": {
        const gone = await pruneSiteData();
        if (gone.replays || gone.events) log(`site data: removed ${gone.replays} recording chunks and ${gone.events} old events`);
        return gone;
      }
      case "exports-tick": {
        // Google Sheets and BigQuery exports, at 6:00 in each workspace's own timezone.
        return queueDueExports(now);
      }
      case "data-export": {
        const run = await runDataExport(job.data.exportId, "schedule");
        log(`export ${job.data.exportId}: ${run.status}${run.error ? ` (${run.error})` : ""}`);
        return { status: run.status };
      }
      case "lead-sla-tick": {
        // Speed to lead: alerts for new leads nobody has contacted within the workspace's SLA steps.
        const run = await checkLeadSla(now);
        if (run.alerts) log(`lead SLA: ${run.alerts} alerts`);
        // Follow-ups that fell due since the last tick: one reminder each.
        const reminders = await sendFollowUpReminders(now);
        if (reminders.sent) log(`follow-ups: ${reminders.sent} reminders`);
        return { ...run, reminders: reminders.sent };
      }
      case "crm-tick": {
        // Two-way CRM sync: push new leads every 5 minutes; pull CRM changes every 15 (sooner after a CRM webhook).
        return await crmTick(now);
      }
      case "pull-tick": {
        // Sources that read a CRM's own API: each has its own interval, as short as a minute.
        return await pullTick(now);
      }
      case "crm-sync": {
        const run = await runCrmSync(job.data.connectionId, { forcePull: Boolean(job.data.forcePull) });
        // Write-back and "Send existing leads" run inside it too; a busy connection (another run holds it) is left to that run.
        if ((!run.ok && !run.busy) || run.pushed?.created || run.pulled?.updated || run.wrote?.written || run.backfill?.created) log(`crm ${job.data.connectionId}`, run);
        return run;
      }
      case "source-writeback": {
        // A change made in the app, sent back to the CRM the lead came from (any CRM set up with "Send changes back").
        const r = await writeBackLead(job.data.sourceId, job.data.leadId);
        if (!r.ok && r.retry) throw new Error(r.message ?? "write-back failed");
        return r;
      }
      case "lead-scoring-tick": {
        // Predicted lead value for leads that just arrived (and the early conversion, where a workspace turned it on).
        return scoreNewLeads();
      }
      case "lead-scoring-train": {
        // Nightly: each workspace's model is retrained on its labeled leads, then open leads are rescored.
        const run = await retrainAllModels();
        log("lead scoring retrained", run);
        return run;
      }
      case "optimization-tick": {
        // Budget optimizers (daily plans, 7-day before/after reports) and geo holdout tests starting or ending today.
        const budgets = await runDueOptimizers(now);
        const geo = await runDueGeoTests(now);
        if (budgets.ran || budgets.failed || budgets.reported || geo.started || geo.ended) log("optimization", { budgets, geo });
        return { budgets, geo };
      }
      case "shopify-tick": {
        // Shopify orders for LTV and true ROAS (webhooks keep them current in between).
        const run = await syncDueShopifyStores(now);
        if (run.failed) log("shopify orders", run);
        return run;
      }
      case "hooks-tick": {
        // Zapier / Make REST hooks: pick up new events, deliver and retry.
        const run = await runHooksTick(now);
        if (run.created || run.failed) log("hooks", run);
        return run;
      }
      case "client-work-tick": {
        // Overdue tasks (assignee, once per due date) and approvals waiting on the client past their due date (once a day).
        const run = await checkClientWorkReminders(now);
        if (run.tasks || run.approvals) log("client work reminders", run);
        return run;
      }
      case "client-updates-tick": {
        // Client updates: scheduled summaries (review queue or straight out) and milestone alerts the clients opted into.
        const run = await clientUpdatesTick(now);
        if (run.summaries.due || run.milestones.sent) log("client updates", run);
        return run;
      }
      case "call-ai": {
        // Call tracking: transcribe a call's recording and score it (retried with backoff on passing errors).
        const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        const result = await processCallAi(job.data.callId, { finalAttempt });
        if (result !== "done") log(`call ${job.data.callId}: AI ${result}`);
        return { result };
      }
      case "calls-tick": {
        // Calls whose AI job was lost (Redis down, worker restart) are queued again.
        return sweepCallAi(now);
      }
      case "billing-tick": {
        // Client billing: last month's invoice drafts on each client's draft day, overdue status, due / overdue reminders.
        const run = await runBillingTick(now);
        if (run.drafted || run.reminders || run.failed) log("client billing", run);
        return run;
      }
      case "media-plan-tick": {
        // Media plan: once a day per plan (after 09:00 workspace time), alert when lines are under- or over-pacing.
        const run = await checkMediaPlanPacing(now);
        if (run.alerted) log("media plan pacing", run);
        return run;
      }
      case "onboarding-tick": {
        // Client onboarding: Google / Meta access accepted (then the account is attached), tracking live, reminders, completion.
        const run = await onboardingTick(now);
        if (run.reminded || run.completed || run.failed) log("onboarding", run);
        return run;
      }
      case "creative-tags": {
        // Creative analytics: AI tags for one workspace's ads and competitor ads ("Tag ads"), a batch at a time.
        const run = await tagWorkspaceCreatives(job.data.workspaceId, { userId: job.data.userId ?? null, retag: Boolean(job.data.retag) });
        log(`creative tags ${job.data.workspaceId}`, run);
        // More waiting and AI still available: queue the next batch.
        if (run.pending > 0 && !run.stopped && run.tagged + run.cached + run.failed > 0) {
          await queue.add("creative-tags", { workspaceId: job.data.workspaceId, userId: job.data.userId ?? null }, { jobId: `creative-tags-${job.data.workspaceId}-next-${Date.now()}`, removeOnComplete: true, removeOnFail: 50 });
        }
        return run;
      }
      case "creative-tags-tick": {
        // Workspaces with auto-tagging on, or with ads waiting for tags.
        const run = await creativeTagsTick(now);
        if (run.tagged || run.failed) log("creative tags", run);
        return run;
      }
      case "competitors-tick": {
        // Competitor ads from the Meta Ad Library (EU countries), each competitor about once a day.
        const run = await competitorsTick(now);
        if (run.checked) log("competitors", run);
        return run;
      }
      case "competitors-digest": {
        // Monday: one alert per workspace with the competitor ads first seen since the last digest.
        const run = await sendCompetitorDigests(now);
        if (run.sent) log("competitor digests", run);
        return run;
      }
      case "client-health-tick": {
        // Client health: each client scored once a day (alerts on a drop), feedback surveys that are due, decks left queued.
        const health = await scoreDueClients(now);
        const feedback = await sendDueFeedback(now);
        const decks = await sweepMeetingDecks(now);
        if (health.scored || health.failed || feedback.sent || decks.made) log("client health", { health, feedback, decks });
        return { health, feedback, decks };
      }
      case "meeting-deck": {
        // A monthly / quarterly review deck: PPTX and PDF.
        const deck = await generateMeetingDeck(job.data.deckId);
        if (deck) log(`meeting deck ${deck.id}: ${deck.status}${deck.error ? ` (${deck.error})` : ""}`);
        return { status: deck?.status ?? "skipped" };
      }
      case "offline-sheets-tick": {
        // Offline sales: Google Sheets pulled on their schedule (every 6, 12 or 24 hours each).
        const run = await pullDueOfflineSheets(now);
        if (run.pulled || run.failed) log("offline sales sheets", run);
        return run;
      }
      case "search-analytics-sync": {
        // GA4 + Search Console: "Sync now" or a new property / site (the tick below runs the daily ones).
        const run = await syncSearchAnalytics(job.data.workspaceId, { now });
        log(`search analytics ${job.data.workspaceId}`, run);
        return run;
      }
      case "measurement-tick": {
        // GA4 + Search Console daily syncs and backfill (paced by Google's quotas), then marketing mix model runs
        // that lost their job and the weekly refresh of each workspace's model.
        await releaseStuckSearchSyncs(now);
        const search = await syncDueSearchAnalytics(now);
        const mmm = await mmmTick(now);
        if (search.synced || search.failed || mmm.ran || mmm.refreshed) log("measurement", { search, mmm });
        return { search, mmm };
      }
      case "mmm-run": {
        // Marketing mix model: fit one queued run (cached on the run).
        const status = await runMmm(job.data.runId, now);
        log(`mmm ${job.data.runId}: ${status}`);
        return { status };
      }
      case "fx-refresh": {
        // ECB reference rates for currency conversion in workspace totals.
        const { stored } = await refreshRates();
        return { stored };
      }
    }
  },
  { connection: redisConnection(), concurrency: 2 },
);

// ───────── Conversions API ─────────

const conversionsWorker = new Worker(
  CONVERSIONS_QUEUE,
  async (job) => {
    await refreshSettings();
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    return { status: await deliverConversion(job.data.eventRowId, { finalAttempt }) };
  },
  { connection: redisConnection(), concurrency: 4 },
);

// ───────── AI campaign agent (Tara) ─────────

const campaignAgentWorker = new Worker(
  CAMPAIGN_AGENT_QUEUE,
  async (job) => {
    await refreshSettings();
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    try {
      // Each run is claimed by its status (BUILDING / LAUNCHING), so a retried or doubled job does nothing twice.
      const status = job.name === "launch" ? await runAgentLaunch(job.data.runId, job.data.userId, job.data.draftIds ?? null) : await runAgentBuild(job.data.runId, { finalAttempt });
      log(`agent ${job.name} ${job.data.runId}: ${status}`);
      return { status };
    } catch (err) {
      if (finalAttempt) await failAgentJob(job.data.runId, err);
      throw err;
    }
  },
  { connection: redisConnection(), concurrency: 2 },
);

for (const [name, w] of [["sync", syncWorker], ["automation", automationWorker], ["conversions", conversionsWorker], ["campaign-agent", campaignAgentWorker]] as const) {
  w.on("failed", (job, err) => log(`${name} job ${job?.name}:${job?.id} failed: ${err.message}`));
  w.on("error", (err) => log(`${name} worker error: ${err.message}`));
}

await getSyncQueue().upsertJobScheduler(
  "sync-all",
  { every: intervalMin * 60_000 },
  { name: "sync-all", data: { connectionId: "", trigger: "schedule" } },
);
if (activeIntervalMin > 0 && activeIntervalMin < intervalMin) {
  await getSyncQueue().upsertJobScheduler("sync-active", { every: activeIntervalMin * 60_000 }, { name: "sync-active", data: { connectionId: "", trigger: "schedule" } });
} else {
  await getSyncQueue().removeJobScheduler("sync-active").catch(() => undefined);
}
await getAutomationQueue().upsertJobScheduler("rules-tick", { every: 5 * 60_000 }, { name: "rules-tick" });
await getAutomationQueue().upsertJobScheduler("reports-tick", { every: 5 * 60_000 }, { name: "reports-tick" });
await getAutomationQueue().upsertJobScheduler("dashboards-tick", { every: 5 * 60_000 }, { name: "dashboards-tick" });
// Spend comes in with each sync; checking budgets every 15 minutes keeps a pause close to the limit.
await getAutomationQueue().upsertJobScheduler("spend-tick", { every: 15 * 60_000 }, { name: "spend-tick" });
await getAutomationQueue().upsertJobScheduler("audiences-tick", { every: 30 * 60_000 }, { name: "audiences-tick" });
await getAutomationQueue().upsertJobScheduler("conversions-tick", { every: 5 * 60_000 }, { name: "conversions-tick" });
await getAutomationQueue().upsertJobScheduler("data-manager-tick", { every: 15 * 60_000 }, { name: "data-manager-tick" });
await getAutomationQueue().upsertJobScheduler("digest-tick", { every: 30 * 60_000 }, { name: "digest-tick" });
await getAutomationQueue().upsertJobScheduler("anomaly-tick", { every: 60 * 60_000 }, { name: "anomaly-tick" });
await getAutomationQueue().upsertJobScheduler("fatigue-tick", { every: 6 * 60 * 60_000 }, { name: "fatigue-tick" });
// The ECB publishes once a weekday around 16:00 CET; checking every 6 hours keeps the cache current.
await getAutomationQueue().upsertJobScheduler("site-weekly", { every: 30 * 60_000 }, { name: "site-weekly" });
await getAutomationQueue().upsertJobScheduler("site-retention", { every: 6 * 60 * 60_000 }, { name: "site-retention" });
await getAutomationQueue().upsertJobScheduler("exports-tick", { every: 15 * 60_000 }, { name: "exports-tick" });
await getAutomationQueue().upsertJobScheduler("lead-sla-tick", { every: 60_000 }, { name: "lead-sla-tick" });
await getAutomationQueue().upsertJobScheduler("crm-tick", { every: 5 * 60_000 }, { name: "crm-tick" });
await getAutomationQueue().upsertJobScheduler("pull-tick", { every: 60_000 }, { name: "pull-tick" });
await getAutomationQueue().upsertJobScheduler("lead-scoring-tick", { every: 10 * 60_000 }, { name: "lead-scoring-tick" });
await getAutomationQueue().upsertJobScheduler("lead-scoring-train", { pattern: "30 2 * * *" }, { name: "lead-scoring-train" });
await getAutomationQueue().upsertJobScheduler("shopify-tick", { every: 30 * 60_000 }, { name: "shopify-tick" });
await getAutomationQueue().upsertJobScheduler("hooks-tick", { every: 60_000 }, { name: "hooks-tick" });
await getAutomationQueue().upsertJobScheduler("fx-refresh", { every: 6 * 60 * 60_000 }, { name: "fx-refresh" });
await getAutomationQueue().upsertJobScheduler("optimization-tick", { every: 60 * 60_000 }, { name: "optimization-tick" });
await getAutomationQueue().upsertJobScheduler("billing-tick", { every: 60 * 60_000 }, { name: "billing-tick" }); // Client billing
await getAutomationQueue().upsertJobScheduler("onboarding-tick", { every: 15 * 60_000 }, { name: "onboarding-tick" }); // Client onboarding
await getAutomationQueue().upsertJobScheduler("media-plan-tick", { every: 60 * 60_000 }, { name: "media-plan-tick" }); // Media plan pacing alerts
await getAutomationQueue().upsertJobScheduler("calls-tick", { every: 10 * 60_000 }, { name: "calls-tick" }); // Call tracking
await getAutomationQueue().upsertJobScheduler("client-updates-tick", { every: 15 * 60_000 }, { name: "client-updates-tick" });
await getAutomationQueue().upsertJobScheduler("client-work-tick", { every: 30 * 60_000 }, { name: "client-work-tick" });
await getAutomationQueue().upsertJobScheduler("measurement-tick", { every: 30 * 60_000 }, { name: "measurement-tick" }); // GA4 + Search Console, marketing mix model
await getAutomationQueue().upsertJobScheduler("offline-sheets-tick", { every: 30 * 60_000 }, { name: "offline-sheets-tick" }); // Offline sales
await getAutomationQueue().upsertJobScheduler("client-health-tick", { every: 60 * 60_000 }, { name: "client-health-tick" }); // Client health, feedback, decks
await getAutomationQueue().upsertJobScheduler("creative-tags-tick", { every: 6 * 60 * 60_000 }, { name: "creative-tags-tick" }); // Creative analytics
await getAutomationQueue().upsertJobScheduler("competitors-tick", { every: 2 * 60 * 60_000 }, { name: "competitors-tick" }); // Competitor ads
await getAutomationQueue().upsertJobScheduler("competitors-digest", { pattern: "30 3 * * 1" }, { name: "competitors-digest" }); // Competitor ads: Monday 03:30 UTC (09:00 IST)
log(`worker ready · re-syncing every ${intervalMin} min (running campaigns every ${activeIntervalMin || "-"} min) · rules & reports checked every 5 min`);

async function shutdown() {
  log("shutting down");
  await Promise.all([syncWorker.close(), automationWorker.close(), conversionsWorker.close(), campaignAgentWorker.close()]);
  await Promise.all([getSyncQueue().close(), getAutomationQueue().close(), getConversionsQueue().close(), getCampaignAgentQueue().close()]);
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
