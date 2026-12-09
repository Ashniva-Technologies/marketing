/**
 * Monday-morning email to the clients a site owner listed: how the website did last week and what to fix,
 * with the client's own report link. Sent at 9:00 in the workspace's timezone, at most once a week per site.
 */
import { randomBytes } from "node:crypto";
import { prisma } from "@ashniva/db";
import { addDays } from "@ashniva/shared";
import { DIGEST_HOUR, dayIn, parts } from "./digest";
import { isOrgLocked } from "./entitlements";
import { esc, sendMail } from "./mailer";

const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
const trend = (v: number | null) => (v === null ? "" : v === 0 ? " (same as the week before)" : ` (${v > 0 ? "up" : "down"} ${Math.abs(v)}% on the week before)`);

export async function sendWeeklySiteEmails(now = new Date()): Promise<{ checked: number; sent: number }> {
  const sites = await prisma.siteProperty.findMany({ where: { archivedAt: null, weeklyEmailTo: { isEmpty: false } } });
  let checked = 0;
  let sent = 0;
  for (const site of sites) {
    const [org, workspace] = await Promise.all([prisma.organization.findUnique({ where: { id: site.orgId } }), prisma.workspace.findUnique({ where: { id: site.workspaceId } })]);
    if (!org || !workspace || workspace.archivedAt || isOrgLocked(org, now)) continue;
    const { hour, weekday } = parts(now, workspace.timezone);
    if (hour !== DIGEST_HOUR || weekday !== "Mon") continue;
    if (site.weeklyEmailAt && now.getTime() - site.weeklyEmailAt.getTime() < 6 * 86_400_000) continue;
    checked++;
    const today = dayIn(now, workspace.timezone);
    const range = (from: string, to: string) => ({ gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${addDays(to, 1)}T00:00:00Z`) });
    const week = range(addDays(today, -7), addDays(today, -1));
    const before = range(addDays(today, -14), addDays(today, -8));
    const visitors = async (createdAt: { gte: Date; lt: Date }) => (await prisma.siteEvent.findMany({ where: { propertyId: site.id, type: "pageview", createdAt }, distinct: ["visitorId"], select: { visitorId: true } })).length;
    const leads = (createdAt: { gte: Date; lt: Date }) => prisma.lead.count({ where: { workspaceId: workspace.id, createdAt } });
    const [v1, v0, l1, l0, hot] = await Promise.all([
      visitors(week),
      visitors(before),
      leads(week),
      leads(before),
      prisma.lead.count({ where: { workspaceId: workspace.id, createdAt: week, status: { in: ["QUALIFIED", "WON"] } } }),
    ]);
    const problems = await prisma.siteEvent.groupBy({ by: ["name"], where: { propertyId: site.id, createdAt: week, name: { in: ["rage_click", "js_error", "dead_click"] } }, _count: { _all: true } });
    const count = (n: string) => problems.find((p) => p.name === n)?._count._all ?? 0;
    const fixes: string[] = [];
    if (count("js_error")) fixes.push(`${count("js_error")} site errors showed up for visitors.`);
    if (count("rage_click")) fixes.push(`Visitors clicked in frustration ${count("rage_click")} times.`);
    if (count("dead_click")) fixes.push(`${count("dead_click")} clicks went to things that do nothing.`);
    if (!fixes.length) fixes.push("Nothing broke last week.");

    let share = await prisma.siteShare.findFirst({ where: { propertyId: site.id, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, orderBy: { createdAt: "desc" } });
    if (!share) share = await prisma.siteShare.create({ data: { propertyId: site.id, token: randomBytes(24).toString("base64url"), name: "Weekly email" } });
    const web = (process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");
    const body = `<p>Here is how <b>${esc(site.domain)}</b> did last week.</p>
      <ul><li><b>${v1}</b> visitors${trend(pct(v1, v0))}</li><li><b>${l1}</b> leads${trend(pct(l1, l0))}, ${hot} of them marked good</li></ul>
      <p><b>What to fix</b></p><ul>${fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`;
    try {
      await sendMail({
        to: site.weeklyEmailTo,
        subject: `${site.domain}: ${v1} visitors and ${l1} leads last week`,
        heading: "Your website last week",
        body,
        cta: { label: "See the full report", url: `${web}/share/${share.token}` },
        brand: { name: org.brandName || org.name, color: org.brandColor, logoUrl: org.brandLogoUrl },
      });
      await prisma.siteProperty.update({ where: { id: site.id }, data: { weeklyEmailAt: now } });
      sent++;
    } catch (err) {
      console.error("[site weekly]", site.id, err);
    }
  }
  return { checked, sent };
}
