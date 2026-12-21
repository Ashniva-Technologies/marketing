/** Emailing a dashboard's published version as a PDF on a schedule. */
import { prisma } from "@ashniva/db";
import { BRAND, dashboardDocSchema, planHasFeature, resolveReportPreset, type PlanId, type ReportPreset } from "@ashniva/shared";
import { isOrgLocked } from "../entitlements";
import { esc, sendMail } from "../mailer";
import { wantedRecipients } from "../report-delivery";
import { deliverToWebhooks } from "../webhooks";
import { nextRunAt, todayIn } from "../reports";
import { dashboardRange, queryWidgets, runWidget } from "./dashboard";
import { renderDashboardPdf, resultsToCsv } from "./export";

export const dashboardBranding = (org: { plan: string; name: string | null; brandName: string | null; brandColor: string | null; brandLogoUrl: string | null; reportFooter: string | null }) =>
  planHasFeature(org.plan as PlanId, "white_label")
    ? { name: org.brandName || org.name || BRAND.name, color: org.brandColor || "#3b5bdb", logoUrl: org.brandLogoUrl, footer: org.reportFooter }
    : { name: org.name || BRAND.name, color: "#3b5bdb", logoUrl: null, footer: null };

type Sched = { frequency: "DAILY" | "WEEKLY" | "MONTHLY"; hour: number; dayOfWeek: number; dayOfMonth: number };
export const nextDashboardRun = (s: Sched, timezone: string, from = new Date()) => nextRunAt(s, timezone, from);

/** Sends one schedule's email now and moves it to its next time, whatever happens, so a failure can't cause a retry storm. */
export async function deliverDashboard(scheduleId: string, trigger: "schedule" | "manual" = "schedule"): Promise<"SUCCESS" | "SKIPPED"> {
  const s = await prisma.dashboardSchedule.findUniqueOrThrow({ where: { id: scheduleId }, include: { dashboard: { include: { workspace: true, org: true } } } });
  const d = s.dashboard;
  let status: "SUCCESS" | "SKIPPED" | "FAILED" = "SUCCESS";
  let error: string | null = null;
  let sentTo: string[] = s.recipients;
  try {
    if (isOrgLocked(d.org)) throw new Error("Organization is on an inactive plan; scheduled emails are paused.");
    if (!planHasFeature(d.org.plan as PlanId, "dashboards") || !planHasFeature(d.org.plan as PlanId, "scheduled_reports")) throw new Error("Scheduled dashboards aren't part of your current plan.");
    if (d.archivedAt || d.publishedVersion == null) {
      status = "SKIPPED";
      error = "Skipped: the dashboard isn't published.";
      return "SKIPPED";
    }
    const recipients = await wantedRecipients(d.orgId, s.recipients);
    sentTo = recipients;
    if (recipients.length === 0) {
      status = "SKIPPED";
      error = "Skipped: every recipient turned off report emails.";
      return "SKIPPED";
    }
    const v = await prisma.dashboardVersion.findUniqueOrThrow({ where: { dashboardId_version: { dashboardId: d.id, version: d.publishedVersion } } });
    const doc = dashboardDocSchema.parse(v.doc);
    const range = s.datePreset ? resolveReportPreset(s.datePreset as ReportPreset, todayIn(d.workspace.timezone)) : dashboardRange(doc, d.workspace.timezone);
    const results = new Map<string, Awaited<ReturnType<typeof runWidget>> | null>();
    const hidden = new Set(doc.pages.filter((p) => p.hidePdf).flatMap((p) => p.widgets.map((w) => w.id)));
    await Promise.all(queryWidgets(doc).filter((w) => !hidden.has(w.id) || doc.pages.every((p) => p.hidePdf)).map(async (w) => void results.set(w.id, await runWidget(d.workspace, doc, w, range).catch(() => null))));
    const branding = dashboardBranding(d.org);
    const pdf = await renderDashboardPdf({ name: d.name, workspaceName: d.workspace.name, range, branding, doc, results });
    const web = process.env.WEB_URL || "http://localhost:3100";
    const file = `${d.name.replace(/[^\w\- ]+/g, "").trim() || "dashboard"} ${range.from} to ${range.to}`;
    await sendMail({
      to: recipients,
      subject: `${d.name} · ${range.from} to ${range.to}`,
      heading: esc(d.name),
      body: `Your ${esc(s.frequency.toLowerCase())} dashboard for <strong>${esc(d.workspace.name)}</strong> is attached (${range.from} to ${range.to}).`,
      cta: { label: "Open dashboard", url: `${web}/w/${d.workspaceId}/dashboards/${d.id}` },
      attachments: [
        { filename: `${file}.pdf`, content: pdf },
        ...(s.attachCsv ? [{ filename: `${file}.csv`, content: Buffer.from(`\ufeff${resultsToCsv(doc, results)}`, "utf8") }] : []),
      ],
      brand: { name: branding.name, color: branding.color, logoUrl: branding.logoUrl },
    });
    if (s.slack) {
      const headline = queryWidgets(doc)
        .filter((w) => w.type === "scorecard")
        .slice(0, 6)
        .flatMap((w) => {
          const r = results.get(w.id);
          const value = r?.rows[0]?.[0];
          return typeof value === "number" ? [`${w.title || r!.columns[0]!.label}: ${Math.round(value * 100) / 100}`] : [];
        });
      await deliverToWebhooks({ orgId: d.orgId, workspaceId: d.workspaceId, type: "dashboard.report", title: `${d.name} · ${range.from} to ${range.to}`, body: headline.join("\n") || undefined, link: `/w/${d.workspaceId}/dashboards/${d.id}` });
    }
    return "SUCCESS";
  } catch (e) {
    status = "FAILED";
    error = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
    throw e;
  } finally {
    // One row per attempt, so the schedule dialog can show what was sent and what failed.
    await prisma.dashboardRun.create({ data: { dashboardId: d.id, status, trigger, recipients: sentTo, error } }).catch(() => undefined);
    await prisma.dashboardSchedule.update({
      where: { id: s.id },
      data: { lastRunAt: new Date(), lastStatus: status, lastError: error, nextRunAt: nextDashboardRun(s, d.workspace.timezone) },
    });
  }
}
