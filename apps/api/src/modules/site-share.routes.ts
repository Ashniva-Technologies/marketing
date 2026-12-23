/**
 * What a client sees through a share link, with no sign-in: the website's reports, read-only.
 * The link's token picks the site. Only a fixed list of summary reports can be reached: never
 * recordings, the live feed, or any individual lead's details, since those can identify a person.
 * A link made with "lead feedback" also lists the workspace's recent leads with the name and contact
 * hidden, and lets the client mark each one good or bad and leave a comment.
 */
import { audit, isOrgLocked, leadStatusEventData, notify, stageColumns, queueLeadConversions } from "@ashniva/core";
import { prisma, type Membership, type SiteProperty, type SiteShare } from "@ashniva/db";
import { maskContact, maskName, siteLeadFeedbackSchema, type SiteShareInfoDTO, type SiteSharedLeadDTO, isQualifiedStage } from "@ashniva/shared";
import type express from "express";
import type { Request, RequestHandler, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { notFound, parse } from "../lib/errors";
import { siteAnalyticsRouter } from "./site-analytics.routes";

export const SHARED_REPORTS = ["overview", "attribution", "insights", "experience", "cohorts", "forms", "leak", "multitouch"] as const;

const limit = (n: number) =>
  rateLimit({
    windowMs: 60_000,
    limit: n,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests." } },
  });

/** The link's site, workspace and organization, or a 404 when the link is unknown, off, expired or the plan is paused. */
async function open(req: Request, res: Response) {
  const token = String(req.params.token);
  const share = token.length >= 20 ? await prisma.siteShare.findUnique({ where: { token }, include: { property: true } }) : null;
  if (!share || share.revokedAt || (share.expiresAt && share.expiresAt < new Date()) || share.property.archivedAt) throw notFound("Report");
  const [org, workspace] = await Promise.all([
    prisma.organization.findUnique({ where: { id: share.property.orgId } }),
    prisma.workspace.findUnique({ where: { id: share.property.workspaceId } }),
  ]);
  if (!org || !workspace || workspace.archivedAt || isOrgLocked(org)) throw notFound("Report");
  res.set({ "X-Robots-Tag": "noindex", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (!share.lastViewedAt || Date.now() - share.lastViewedAt.getTime() > 10 * 60_000) {
    void prisma.siteShare.update({ where: { id: share.id }, data: { lastViewedAt: new Date() } }).catch(() => undefined);
  }
  return { share: share as SiteShare & { property: SiteProperty }, org, workspace };
}

const SOURCE: Record<string, string> = { META: "Meta Ads", GOOGLE: "Google Ads", LINKEDIN: "LinkedIn Ads", CRM: "Website or CRM" };

export function mountSiteShare(app: express.Express) {
  const reads = limit(120);
  const writes = limit(40);

  app.get("/api/share/site/:token/leads", reads, async (req, res, next) => {
    try {
      const { share, workspace } = await open(req, res);
      if (!share.allowLeadFeedback) throw notFound("Report");
      const rows = await prisma.lead.findMany({
        where: { workspaceId: workspace.id, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const list: SiteSharedLeadDTO[] = rows.map((l) => ({
        id: l.id,
        createdAt: l.createdAt.toISOString(),
        who: maskName(l.name),
        contact: maskContact(l.email, l.phone),
        source: SOURCE[l.platform ?? "CRM"] ?? l.platform ?? "Other",
        campaign: l.campaignName,
        rating: isQualifiedStage(l.status) ? "good" : l.status === "LOST" ? "bad" : null,
        locked: (l.status === "WON" || l.status === "LOST" || l.status === "QUALIFIED") && !!l.statusUpdatedById,
        comment: l.clientComment,
      }));
      res.json(list);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/share/site/:token/leads/:leadId/feedback", writes, async (req, res, next) => {
    try {
      const { share, org, workspace } = await open(req, res);
      if (!share.allowLeadFeedback) throw notFound("Report");
      const input = parse(siteLeadFeedbackSchema, req.body ?? {});
      const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: workspace.id } });
      if (!lead) throw notFound("Lead");

      // The team's own decisions stand. The client can move a lead that is new, contacted, or that the client marked before.
      const mayMove = lead.status === "NEW" || lead.status === "CONTACTED" || (!lead.statusUpdatedById && (lead.status === "QUALIFIED" || lead.status === "LOST"));
      const status = input.rating === "good" ? "QUALIFIED" : input.rating === "bad" ? "LOST" : lead.status;
      const move = input.rating !== undefined && input.rating !== null && mayMove && status !== lead.status;
      const comment = input.comment === undefined ? lead.clientComment : input.comment || null;
      if (!move && comment === lead.clientComment) return void res.status(204).end();

      await prisma.$transaction([
        prisma.lead.update({
          where: { id: lead.id },
          data: { ...(move ? { ...stageColumns(lead, status, new Date(), status === "LOST" ? { reason: "OTHER", remarks: "Client rated as bad" } : undefined), status, statusUpdatedAt: new Date(), statusUpdatedById: null } : {}), clientComment: comment, clientCommentAt: new Date() },
        }),
        ...(move ? [prisma.leadStatusEvent.create({ data: leadStatusEventData(lead, lead.status, status, { via: "Client share link", kind: "PORTAL", userId: null }) })] : []),
      ]);
      const label = lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || "Unnamed lead";
      await audit({
        orgId: org.id,
        workspaceId: workspace.id,
        userId: null,
        action: "lead.client_feedback",
        entityType: "lead",
        entityId: lead.id,
        entityName: label,
        changes: { ...(move ? { status: { from: lead.status, to: status } } : {}), ...(comment !== lead.clientComment ? { clientComment: { from: lead.clientComment, to: comment } } : {}), via: { from: null, to: `Client link: ${share.name ?? share.property.name}` } },
        ip: req.ip,
      });
      if (move) await queueLeadConversions([lead.id]).catch((err) => console.error("[conversions] client feedback not queued", lead.id, err));
      await notify({
        orgId: org.id,
        workspaceId: workspace.id,
        type: "lead.client_feedback",
        title: `Your client ${move ? `marked a lead as ${input.rating}` : "commented on a lead"}`,
        body: `${maskName(lead.name)} (${lead.campaignName ?? "no campaign"})${comment ? `: “${comment}”` : ""}`,
        link: `/w/${workspace.id}/leads`,
        ctaLabel: "Open leads",
        roles: ["OWNER", "ADMIN", "MANAGER"],
      }).catch(() => undefined);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/share/site/:token/:report", reads, async (req, res, next) => {
    try {
      const { share, org, workspace } = await open(req, res);
      const report = String(req.params.report);
      if (report === "info") {
        const dto: SiteShareInfoDTO = {
          name: share.name || share.property.name,
          domain: share.property.domain,
          workspaceName: workspace.name,
          branding: { name: org.brandName || org.name, color: org.brandColor || "#e8704e", logoUrl: org.brandLogoUrl ?? null },
          reports: [...SHARED_REPORTS],
          allowLeadFeedback: share.allowLeadFeedback,
        };
        return void res.json(dto);
      }
      if (!(SHARED_REPORTS as readonly string[]).includes(report)) throw notFound("Report");

      // Run the signed-in report handler as a read-only client of this one site.
      req.org = org;
      req.workspace = workspace;
      req.membership = { role: "CLIENT" } as Membership;
      const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
      req.url = `/site/properties/${share.property.id}/${report}${qs}`;
      (siteAnalyticsRouter as unknown as RequestHandler)(req, res, next);
    } catch (err) {
      next(err);
    }
  });
}
