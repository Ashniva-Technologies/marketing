/** Chart alerts: checked against the published dashboard, told once each time the number crosses the line. */
import { prisma } from "@ashniva/db";
import { dashboardDocSchema } from "@ashniva/shared";
import { isOrgLocked } from "../entitlements";
import { notify } from "../notifications";
import { dashboardRange, queryWidgets, runWidget } from "./dashboard";

const EVERY_MS = 60 * 60_000;

export async function checkDashboardAlerts(now = new Date()) {
  const due = await prisma.dashboardAlert.findMany({
    where: { OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now.getTime() - EVERY_MS) } }], dashboard: { archivedAt: null, publishedVersion: { not: null }, workspace: { archivedAt: null } } },
    include: { dashboard: { include: { workspace: true, org: true } } },
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
    take: 100,
  });
  let sent = 0;
  for (const a of due) {
    const d = a.dashboard;
    try {
      if (isOrgLocked(d.org)) continue;
      const v = await prisma.dashboardVersion.findUniqueOrThrow({ where: { dashboardId_version: { dashboardId: d.id, version: d.publishedVersion! } } });
      const doc = dashboardDocSchema.parse(v.doc);
      const widget = queryWidgets(doc).find((w) => w.id === a.widgetId);
      const at = widget?.query.metrics.indexOf(a.metric) ?? -1;
      if (!widget || at < 0) continue;
      const result = await runWidget(d.workspace, doc, widget, dashboardRange(doc, d.workspace.timezone));
      // A chart with no grouping has one row and no separate totals.
      const value = widget.query.dims.length ? result.totals?.[at] : result.rows[0]?.[at];
      if (typeof value !== "number") continue;
      const triggered = a.direction === "above" ? value > a.threshold : value < a.threshold;
      await prisma.dashboardAlert.update({ where: { id: a.id }, data: { triggered, lastValue: value } });
      if (triggered && !a.triggered) {
        const label = result.columns.find((c) => c.key === a.metric)?.label ?? a.metric;
        await notify({
          orgId: d.orgId,
          workspaceId: d.workspaceId,
          type: "dashboard.alert",
          title: `${d.name}: ${label} is ${a.direction} ${a.threshold}`,
          body: `${widget.title || label} is now ${Math.round(value * 100) / 100}.`,
          link: `/w/${d.workspaceId}/dashboards/${d.id}`,
          userIds: [a.createdById],
          email: true,
        });
        sent++;
      }
    } catch (err) {
      console.error("[dashboard-alerts]", a.id, err);
    } finally {
      await prisma.dashboardAlert.update({ where: { id: a.id }, data: { lastCheckedAt: now } }).catch(() => undefined);
    }
  }
  return sent;
}
