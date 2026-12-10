/**
 * Client approvals, requests and tasks: DTOs, snapshots of what the client reviews, and links.
 * Shared by the agency's routes (client-work.routes.ts) and the portal's (portal-work.routes.ts).
 */
import { contentHash, draftContentHash, getFile, planLines, portalFor } from "@ashniva/core";
import type { Response } from "express";
import { prisma, type ClientApproval, type ClientApprovalComment, type ClientApprovalVersion, type Prisma, type WorkTask, type WorkTaskComment } from "@ashniva/db";
import {
  ACTION_LABELS,
  builderSpec,
  diffSnapshots,
  draftMediaIds,
  isBuilderDraft,
  isOverdue,
  landingContentSchema,
  snapshotThumb,
  type ApprovalChange,
  type ApprovalCommentDTO,
  type ApprovalDetailDTO,
  type ApprovalKind,
  type ApprovalSnapshot,
  type ApprovalStatus,
  type ApprovalSummaryDTO,
  type ApprovalVersionDTO,
  type Platform,
  type PreviewMedia,
  type RuleAction,
  type TaskAttachment,
  type TaskCommentDTO,
  type TaskDTO,
  type TaskLinkDTO,
  type TaskPriority,
  type TaskStatus,
} from "@ashniva/shared";
import { flightOf, mediaObjectiveLabel, normalizeLine, planTotals } from "@ashniva/shared"; // Media plan
import { badRequest, notFound } from "./errors";
import { pageUrl } from "./landing";
import { renderLandingPage } from "./landing-render";

export type ApprovalWithVersions = ClientApproval & { versions: ClientApprovalVersion[]; _count?: { comments: number } };

/** Names of these users, by id ("Former member" for people who are gone). */
export async function namesOf(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}
const nameIn = (names: Map<string, string>, id: string | null | undefined) => (id ? (names.get(id) ?? "Former member") : null);

/** Relative file paths (/api/files/…) made absolute, so an agency's portal domain can show them. */
export function absoluteUrl(url: string) {
  if (!url.startsWith("/")) return url;
  return `${(process.env.WEB_URL ?? "").replace(/\/$/, "")}${url}`;
}

export function snapshotForPortal(s: ApprovalSnapshot): ApprovalSnapshot {
  return { ...s, media: s.media?.map((m) => ({ ...m, url: absoluteUrl(m.url) })) };
}

export function toApprovalSummary(a: ApprovalWithVersions, names: Map<string, string>, opts: { portal?: boolean; workspaceName?: string } = {}): ApprovalSummaryDTO {
  const latest = a.versions.find((v) => v.version === a.version) ?? a.versions[a.versions.length - 1];
  const thumb = snapshotThumb(latest?.snapshot as ApprovalSnapshot | undefined);
  return {
    id: a.id,
    workspaceId: a.workspaceId,
    ...(opts.workspaceName ? { workspaceName: opts.workspaceName } : {}),
    kind: a.kind as ApprovalKind,
    title: a.title,
    status: a.status as ApprovalStatus,
    version: a.version,
    dueAt: a.dueAt?.toISOString() ?? null,
    overdue: a.status === "PENDING" && isOverdue(a.dueAt, false),
    sentBy: nameIn(names, a.sentById),
    decidedBy: nameIn(names, a.decidedById),
    decidedAt: a.decidedAt?.toISOString() ?? null,
    // The portal never learns the agency's internal ids or overrides.
    draftId: opts.portal ? null : a.draftId,
    landingPageId: opts.portal ? null : a.landingPageId,
    suggestionId: opts.portal ? null : a.suggestionId,
    overriddenAt: opts.portal ? null : (a.overriddenAt?.toISOString() ?? null),
    thumbUrl: thumb ? (opts.portal ? absoluteUrl(thumb) : thumb) : null,
    comments: a._count?.comments ?? 0,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export function toCommentDTO(c: ClientApprovalComment, viewerId: string | undefined): ApprovalCommentDTO {
  return {
    id: c.id,
    version: c.version,
    parentId: c.parentId,
    authorName: c.authorName,
    fromClient: c.fromClient,
    mine: !!viewerId && c.authorId === viewerId,
    body: c.body,
    decision: (c.decision as ApprovalCommentDTO["decision"]) ?? null,
    pin: c.pinMediaId != null && c.pinX != null && c.pinY != null ? { mediaId: c.pinMediaId, x: c.pinX, y: c.pinY } : null,
    createdAt: c.createdAt.toISOString(),
  };
}

export async function approvalDetail(id: string, workspaceId: string, viewerId: string | undefined, opts: { portal?: boolean } = {}): Promise<ApprovalDetailDTO> {
  const a = await prisma.clientApproval.findFirst({
    where: { id, workspaceId, ...(opts.portal ? { status: { not: "CANCELLED" } } : {}) },
    include: { versions: { orderBy: { version: "asc" } }, comments: { orderBy: { createdAt: "asc" } }, _count: { select: { comments: true } } },
  });
  if (!a) throw notFound("Approval");
  const names = await namesOf([a.sentById, a.decidedById, ...a.versions.map((v) => v.createdById)]);
  const versions: ApprovalVersionDTO[] = a.versions.map((v) => {
    const snapshot = v.snapshot as unknown as ApprovalSnapshot;
    return {
      version: v.version,
      snapshot: opts.portal ? snapshotForPortal(snapshot) : snapshot,
      note: v.note,
      changes: (v.changes as ApprovalChange[] | null) ?? [],
      createdBy: nameIn(names, v.createdById),
      createdAt: v.createdAt.toISOString(),
    };
  });
  return { ...toApprovalSummary(a, names, opts), versions, thread: a.comments.map((c) => toCommentDTO(c, viewerId)) };
}

// ───────── Snapshots ─────────

export interface ContentInput {
  creativeIds?: string[];
  copy?: { headline: string; primaryText: string; description: string; cta: string; url: string }[];
  draftId?: string;
  landingPageId?: string;
  suggestionId?: string;
  mediaPlanId?: string; // Media plan
}

async function mediaOf(workspaceId: string, ids: string[]): Promise<PreviewMedia[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.creative.findMany({ where: { workspaceId, id: { in: ids } } });
  const byId = new Map(rows.map((c) => [c.id, c]));
  return ids
    .map((id) => byId.get(id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ id: c.id, url: c.url, type: c.type, width: c.width, height: c.height, name: c.name }));
}

function budgetLine(a: RuleAction, currency: string) {
  const label = ACTION_LABELS[a.type] ?? a.type;
  if (a.amount) return `${label} by ${currency} ${a.amount.toLocaleString("en-IN")}`;
  if (a.percent) return `${label} by ${a.percent}%`;
  return label;
}

/** What the client reviews, read from the item as it is now; plus a hash of it and the item's link ids. */
export async function buildSnapshot(
  workspace: { id: string; name: string; currency: string },
  kind: ApprovalKind,
  input: ContentInput,
  note: string | null,
): Promise<{ snapshot: ApprovalSnapshot; hash: string; links: { draftId: string | null; landingPageId: string | null; suggestionId: string | null } }> {
  const none = { draftId: null, landingPageId: null, suggestionId: null };
  switch (kind) {
    case "CREATIVE": {
      const ids = [...new Set(input.creativeIds ?? [])];
      if (ids.length === 0) throw badRequest("Pick at least one image or video.");
      const media = await mediaOf(workspace.id, ids);
      if (media.length !== ids.length) throw badRequest("Pick images or videos from this workspace's library.");
      return { snapshot: { kind, note, media }, hash: contentHash(media.map((m) => m.id)), links: none };
    }
    case "AD_COPY": {
      const copy = (input.copy ?? []).filter((c) => c.headline || c.primaryText || c.description);
      if (copy.length === 0) throw badRequest("Write at least one headline or text.");
      const ids = [...new Set(input.creativeIds ?? [])];
      const media = await mediaOf(workspace.id, ids);
      if (media.length !== ids.length) throw badRequest("Pick images or videos from this workspace's library.");
      return { snapshot: { kind, note, copy, media }, hash: contentHash({ copy, media: media.map((m) => m.id) }), links: none };
    }
    case "DRAFT": {
      const draft = input.draftId ? await prisma.campaignDraft.findFirst({ where: { id: input.draftId, workspaceId: workspace.id } }) : null;
      if (!draft || !isBuilderDraft(draft.payload)) throw badRequest("Pick a campaign draft from this workspace.");
      if (draft.status === "LAUNCHED" || draft.status === "LAUNCHING") throw badRequest("This campaign has already been launched.");
      const media = await mediaOf(workspace.id, draftMediaIds(builderSpec(draft.payload.platform), draft.payload));
      const payload = draft.payload as unknown as Record<string, unknown> & { platform: Platform };
      return {
        snapshot: { kind, note, media, draft: { name: draft.name, platform: payload.platform, payload, identityName: workspace.name } },
        hash: draftContentHash(draft),
        links: { ...none, draftId: draft.id },
      };
    }
    case "LANDING_PAGE": {
      const page = input.landingPageId ? await prisma.landingPage.findFirst({ where: { id: input.landingPageId, workspaceId: workspace.id } }) : null;
      if (!page) throw badRequest("Pick a landing page from this workspace.");
      const site = await prisma.landingSite.findUnique({ where: { workspaceId: workspace.id } });
      // The content as it is in the editor now (the version the client approves), kept for the preview.
      const snapshot: ApprovalSnapshot & { pageContent?: unknown } = {
        kind,
        note,
        page: { id: page.id, title: page.title, slug: page.slug, url: site && page.status === "published" ? pageUrl(site.slug, page.slug) : null },
      };
      snapshot.pageContent = page.content;
      return { snapshot, hash: contentHash({ title: page.title, content: page.content }), links: { ...none, landingPageId: page.id } };
    }
    case "BUDGET": {
      const s = input.suggestionId ? await prisma.ruleSuggestion.findFirst({ where: { id: input.suggestionId, workspaceId: workspace.id, status: "PENDING" } }) : null;
      if (!s) throw badRequest("Pick a budget change that is waiting for approval in this workspace.");
      const pair = s.pairKey ? await prisma.ruleSuggestion.findMany({ where: { pairKey: s.pairKey, workspaceId: workspace.id, status: "PENDING" }, orderBy: { createdAt: "asc" } }) : [s];
      const campaigns = await prisma.campaign.findMany({ where: { id: { in: pair.map((p) => p.campaignId) } }, include: { adAccount: { select: { currency: true } } } });
      const byId = new Map(campaigns.map((c) => [c.id, c]));
      const currency = campaigns[0]?.adAccount.currency ?? workspace.currency;
      const changes = pair.flatMap((p) => {
        const c = byId.get(p.campaignId);
        const from = c?.dailyBudget != null ? Number(c.dailyBudget) : null;
        return (p.actions as RuleAction[])
          .filter((a) => a.type !== "NOTIFY")
          .map((a) => {
            let to: number | null = null;
            if (from != null && (a.type === "INCREASE_BUDGET" || a.type === "DECREASE_BUDGET")) {
              const delta = a.amount ?? (from * (a.percent ?? 0)) / 100;
              to = Math.round((a.type === "INCREASE_BUDGET" ? from + delta : Math.max(0, from - delta)) * 100) / 100;
              if (a.maxBudget && to > a.maxBudget) to = a.maxBudget;
            }
            return { campaignName: p.campaignName, action: budgetLine(a, currency), from: a.type.endsWith("BUDGET") ? from : null, to };
          });
      });
      if (changes.length === 0) throw badRequest("That suggestion doesn't change a budget.");
      return {
        snapshot: { kind, note, budget: { campaignName: s.campaignName, platform: s.platform as Platform, currency, changes } },
        hash: contentHash(changes),
        links: { ...none, suggestionId: s.id },
      };
    }
    case "MEDIA_PLAN": {
      // Media plan: the month's lines as they are now (see media-plan.routes.ts)
      const plan = input.mediaPlanId ? await prisma.mediaPlan.findFirst({ where: { id: input.mediaPlanId, workspaceId: workspace.id } }) : null;
      if (!plan) throw badRequest("Pick a media plan of this workspace.");
      const lines = planLines(plan.lines);
      if (lines.length === 0) throw badRequest("Add at least one line to the media plan first.");
      const totals = planTotals(lines);
      const mediaPlan: NonNullable<ApprovalSnapshot["mediaPlan"]> = {
        planId: plan.id,
        month: plan.month,
        currency: workspace.currency,
        version: plan.version,
        notes: plan.notes,
        lines: lines.map((raw) => {
          const l = normalizeLine(raw);
          const f = flightOf(l, plan.month);
          return { label: l.label, platform: l.platform, objective: mediaObjectiveLabel(l.objective), budget: l.budget, plannedLeads: l.plannedLeads, plannedCpl: l.plannedCpl, plannedRoas: l.plannedRoas, flight: `${f.from} to ${f.to}` };
        }),
        totals: { budget: totals.budget, plannedLeads: totals.plannedLeads, plannedCpl: totals.plannedCpl, plannedRoas: totals.plannedRoas },
      };
      return { snapshot: { kind, note, mediaPlan }, hash: contentHash({ lines: mediaPlan.lines, notes: plan.notes }), links: none };
    }
  }
}

/** Changes against the previous version's snapshot. */
export const changesBetween = (prev: Prisma.JsonValue | undefined, next: ApprovalSnapshot) => diffSnapshots((prev as unknown as ApprovalSnapshot) ?? null, next);

// ───────── Tasks ─────────

export type TaskWithCount = WorkTask & { _count?: { comments: number } };

export const attachmentsOf = (t: WorkTask) => (Array.isArray(t.attachments) ? (t.attachments as unknown as TaskAttachment[]) : []);

/** Readable links to the task's campaign, creative, draft and approval (only ones that still exist in its workspace). */
export async function linksFor(tasks: WorkTask[]): Promise<Map<string, TaskLinkDTO[]>> {
  const ids = (k: "campaignId" | "creativeId" | "draftId" | "approvalId") => [...new Set(tasks.map((t) => t[k]).filter((x): x is string => !!x))];
  const [campaigns, creatives, drafts, approvals] = await Promise.all([
    ids("campaignId").length ? prisma.campaign.findMany({ where: { id: { in: ids("campaignId") } }, select: { id: true, name: true, adAccount: { select: { workspaceId: true } } } }) : [],
    ids("creativeId").length ? prisma.creative.findMany({ where: { id: { in: ids("creativeId") } }, select: { id: true, name: true, workspaceId: true } }) : [],
    ids("draftId").length ? prisma.campaignDraft.findMany({ where: { id: { in: ids("draftId") } }, select: { id: true, name: true, workspaceId: true } }) : [],
    ids("approvalId").length ? prisma.clientApproval.findMany({ where: { id: { in: ids("approvalId") } }, select: { id: true, title: true, workspaceId: true } }) : [],
  ]);
  const out = new Map<string, TaskLinkDTO[]>();
  for (const t of tasks) {
    const list: TaskLinkDTO[] = [];
    const c = campaigns.find((x) => x.id === t.campaignId && x.adAccount.workspaceId === t.workspaceId);
    if (c) list.push({ kind: "campaign", id: c.id, label: c.name, href: `/w/${t.workspaceId}/campaigns/${c.id}` });
    const cr = creatives.find((x) => x.id === t.creativeId && x.workspaceId === t.workspaceId);
    if (cr) list.push({ kind: "creative", id: cr.id, label: cr.name, href: `/w/${t.workspaceId}/creatives` });
    const d = drafts.find((x) => x.id === t.draftId && x.workspaceId === t.workspaceId);
    if (d) list.push({ kind: "draft", id: d.id, label: d.name, href: `/w/${t.workspaceId}/campaigns/new?draft=${d.id}` });
    const a = approvals.find((x) => x.id === t.approvalId && x.workspaceId === t.workspaceId);
    if (a) list.push({ kind: "approval", id: a.id, label: a.title, href: `/w/${t.workspaceId}/approvals?approval=${a.id}` });
    out.set(t.id, list);
  }
  return out;
}

export function toTaskDTO(t: TaskWithCount, names: Map<string, string>, links: TaskLinkDTO[], workspaceName?: string): TaskDTO {
  return {
    id: t.id,
    workspaceId: t.workspaceId,
    ...(workspaceName ? { workspaceName } : {}),
    title: t.title,
    description: t.description,
    status: t.status as TaskStatus,
    priority: t.priority as TaskPriority,
    dueAt: t.dueAt?.toISOString() ?? null,
    overdue: isOverdue(t.dueAt, t.status === "DONE"),
    assignee: t.assigneeId ? { id: t.assigneeId, name: names.get(t.assigneeId) ?? "Former member" } : null,
    createdBy: nameIn(names, t.createdById),
    requestedBy: nameIn(names, t.requestedById),
    clientVisible: t.clientVisible,
    attachments: attachmentsOf(t).map((f, i) => ({ id: i, name: f.name, size: f.size, contentType: f.contentType })),
    links,
    comments: t._count?.comments ?? 0,
    completedAt: t.completedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export async function toTaskDTOs(tasks: TaskWithCount[], workspaceNames?: Map<string, string>) {
  const [names, links] = await Promise.all([namesOf(tasks.flatMap((t) => [t.assigneeId, t.createdById, t.requestedById])), linksFor(tasks)]);
  return tasks.map((t) => toTaskDTO(t, names, links.get(t.id) ?? [], workspaceNames?.get(t.workspaceId)));
}

export const toTaskCommentDTO = (c: WorkTaskComment, viewerId: string | undefined): TaskCommentDTO => ({
  id: c.id,
  authorName: c.authorName,
  fromClient: c.fromClient,
  internal: c.internal,
  mine: !!viewerId && c.authorId === viewerId,
  body: c.body,
  createdAt: c.createdAt.toISOString(),
});

/** Whether the client portal is live for this workspace (needed before sending anything for approval). */
export const portalReady = async (orgId: string, workspaceId: string) => !!(await portalFor(orgId, workspaceId));

/** A landing page version as the client approves it: static HTML (no scripts, forms inert), images from the app's host. */
export function snapshotPageHtml(snapshot: ApprovalSnapshot & { pageContent?: unknown }): string | null {
  if (!snapshot.page || !snapshot.pageContent) return null;
  const parsed = landingContentSchema.safeParse(snapshot.pageContent);
  if (!parsed.success) return null;
  const html = renderLandingPage({
    pageId: snapshot.page.id,
    title: snapshot.page.title,
    content: parsed.data,
    canonicalUrl: snapshot.page.url ?? "",
    baseUrl: process.env.WEB_URL ?? "",
    nonce: "preview",
    ts: "0",
    property: null,
    preview: true,
  });
  return html.replace(/(src|href)="\/api\/files\//g, (_m, attr: string) => `${attr}="${absoluteUrl("/api/files/")}`);
}

/** Headers for a snapshot page shown in the approval's preview frame: nothing runs, nothing is sent. */
export const SNAPSHOT_PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; img-src * data:; media-src *; style-src 'unsafe-inline' *; font-src * data:; frame-ancestors 'self'; form-action 'none'; sandbox allow-same-origin",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, no-store",
};

/** Sends a stored attachment: images and PDFs inline, anything else as a download, sandboxed either way. */
export async function sendAttachment(res: Response, file: { key: string; name: string; contentType: string } | undefined) {
  if (!file) throw notFound("File");
  const stored = await getFile(file.key);
  if (!stored) throw notFound("File");
  const inline = file.contentType.startsWith("image/") || file.contentType === "application/pdf";
  res.set({
    "Content-Type": file.contentType,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=300",
  });
  res.send(stored.data);
}
