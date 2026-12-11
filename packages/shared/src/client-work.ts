/**
 * Client approvals, client requests and the agency's task board.
 *
 * The agency sends items (creatives, ad copy, campaign builder drafts, landing pages, budget
 * changes) to a workspace's clients in the client portal. Clients approve or ask for changes,
 * with threaded comments (optionally pinned on an image), and see every version. Clients raise
 * requests in the portal; each one becomes a task on the agency's board.
 */
import { z } from "zod";
import type { PreviewMedia } from "./builder/preview";
import type { Platform } from "./platforms";

// ───────── Approvals ─────────

export const APPROVAL_KINDS = [
  { key: "CREATIVE", label: "Creatives", description: "Images or videos from the creative library." },
  { key: "AD_COPY", label: "Ad copy", description: "Headlines and texts (for example AI variants), with optional images." },
  { key: "DRAFT", label: "Campaign draft", description: "A campaign builder draft, shown as the ads will look." },
  { key: "LANDING_PAGE", label: "Landing page", description: "A landing page as it will look when published." },
  { key: "BUDGET", label: "Budget change", description: "A budget change waiting in Automations → Waiting for your approval." },
  { key: "MEDIA_PLAN", label: "Media plan", description: "A month's media plan, sent from Media plan." }, // Media plan
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number]["key"];
export const APPROVAL_KIND_KEYS = APPROVAL_KINDS.map((k) => k.key) as [ApprovalKind, ...ApprovalKind[]];

export const APPROVAL_STATUSES = ["PENDING", "CHANGES_REQUESTED", "APPROVED", "CANCELLED"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export const APPROVAL_STATUS_LABEL: Record<ApprovalStatus, string> = {
  PENDING: "Waiting for client",
  CHANGES_REQUESTED: "Changes requested",
  APPROVED: "Approved",
  CANCELLED: "Withdrawn",
};

/** Most creatives or copy variants in one approval. */
export const MAX_APPROVAL_ITEMS = 10;

export const approvalCopySchema = z.object({
  headline: z.string().trim().max(300).default(""),
  primaryText: z.string().trim().max(3000).default(""),
  description: z.string().trim().max(1000).default(""),
  cta: z.string().trim().max(60).default(""),
  url: z.string().trim().max(2000).default(""),
});
export type ApprovalCopy = z.infer<typeof approvalCopySchema>;

const dueAt = z.iso.datetime({ offset: true }).nullable().optional();

/** The item's content, for a new approval or a new version of one. */
export const approvalContentSchema = z.object({
  creativeIds: z.array(z.string().min(1).max(40)).max(MAX_APPROVAL_ITEMS).optional(),
  copy: z.array(approvalCopySchema).max(MAX_APPROVAL_ITEMS).optional(),
  draftId: z.string().min(1).max(40).optional(),
  landingPageId: z.string().min(1).max(40).optional(),
  suggestionId: z.string().min(1).max(40).optional(),
  mediaPlanId: z.string().min(1).max(40).optional(), // Media plan
});

export const sendApprovalSchema = approvalContentSchema.extend({
  kind: z.enum(APPROVAL_KIND_KEYS),
  title: z.string().trim().min(1, "Give it a title").max(200),
  note: z.string().trim().max(2000).optional(),
  dueAt,
});
export type SendApprovalInput = z.input<typeof sendApprovalSchema>;

export const approvalVersionSchema = approvalContentSchema.extend({
  note: z.string().trim().max(2000).optional(),
  dueAt,
});

export const approvalPinSchema = z.object({
  mediaId: z.string().min(1).max(40),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const approvalCommentSchema = z.object({
  body: z.string().trim().min(1, "Write a comment").max(4000),
  parentId: z.string().min(1).max(40).optional(),
  pin: approvalPinSchema.optional(),
});

export const approvalDecisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "CHANGES_REQUESTED"]),
    /** The version the client looked at; a decision on an older version is refused. */
    version: z.number().int().min(1),
    comment: z.string().trim().max(4000).optional(),
    pin: approvalPinSchema.optional(),
  })
  .refine((v) => v.decision === "APPROVED" || !!v.comment, { message: "Say what should change", path: ["comment"] });

export const approvalOverrideSchema = z.object({
  override: z.literal(true),
  reason: z.string().trim().min(3, "Say why it can't wait for the client").max(500),
});

/** What the client reviews in one version. Media URLs are absolute, so the portal domain can show them. */
export interface ApprovalSnapshot {
  kind: ApprovalKind;
  note?: string | null;
  media?: PreviewMedia[];
  copy?: ApprovalCopy[];
  draft?: { name: string; platform: Platform; payload: Record<string, unknown>; identityName: string };
  page?: { id: string; title: string; slug: string; url: string | null };
  budget?: {
    campaignName: string;
    platform: Platform;
    currency: string;
    changes: { campaignName: string; action: string; from: number | null; to: number | null }[];
  };
  /** Media plan: the month's lines as the client approves them */
  mediaPlan?: {
    planId: string;
    month: string;
    currency: string;
    version: number;
    notes: string | null;
    lines: { label: string; platform: Platform | null; objective: string; budget: number; plannedLeads: number | null; plannedCpl: number | null; plannedRoas: number | null; flight: string }[];
    totals: { budget: number; plannedLeads: number | null; plannedCpl: number | null; plannedRoas: number | null };
  };
}

export interface ApprovalChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface ApprovalCommentDTO {
  id: string;
  version: number;
  parentId: string | null;
  authorName: string;
  fromClient: boolean;
  /** The current viewer wrote it */
  mine: boolean;
  body: string;
  decision: "APPROVED" | "CHANGES_REQUESTED" | null;
  pin: { mediaId: string; x: number; y: number } | null;
  createdAt: string;
}

export interface ApprovalVersionDTO {
  version: number;
  snapshot: ApprovalSnapshot;
  note: string | null;
  changes: ApprovalChange[];
  createdBy: string | null;
  createdAt: string;
}

export interface ApprovalSummaryDTO {
  id: string;
  workspaceId: string;
  workspaceName?: string;
  kind: ApprovalKind;
  title: string;
  status: ApprovalStatus;
  version: number;
  dueAt: string | null;
  overdue: boolean;
  sentBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  draftId: string | null;
  landingPageId: string | null;
  suggestionId: string | null;
  overriddenAt: string | null;
  /** Thumbnail of the latest version (first image), if any */
  thumbUrl: string | null;
  comments: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalDetailDTO extends ApprovalSummaryDTO {
  versions: ApprovalVersionDTO[];
  thread: ApprovalCommentDTO[];
}

/** A campaign draft's approval state, for the builder's Publish step. */
export interface DraftApprovalStateDTO {
  /** The latest approval of this draft, if it was ever sent */
  approval: ApprovalSummaryDTO | null;
  /** Publishing is blocked until the client approves (or an owner/admin overrides) */
  blocked: boolean;
  /** Approved, but the draft changed after the approval */
  stale: boolean;
  /** Whether the client portal is set up for this workspace (needed to send) */
  portalReady: boolean;
}

/** Items the agency can send for approval, for the "Send for approval" picker. */
export interface ApprovalSourcesDTO {
  portalReady: boolean;
  creatives: { id: string; name: string; type: "IMAGE" | "VIDEO"; url: string }[];
  drafts: { id: string; name: string; platform: string; updatedAt: string }[];
  pages: { id: string; title: string; status: string }[];
  budgets: { id: string; campaignName: string; platform: string; summary: string; createdAt: string }[];
}

// ───────── Tasks and requests ─────────

export const TASK_STATUSES = [
  { key: "TODO", label: "To do" },
  { key: "IN_PROGRESS", label: "In progress" },
  { key: "WAITING_CLIENT", label: "Waiting on client" },
  { key: "DONE", label: "Done" },
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number]["key"];
export const TASK_STATUS_KEYS = TASK_STATUSES.map((s) => s.key) as [TaskStatus, ...TaskStatus[]];
export const TASK_STATUS_LABEL = Object.fromEntries(TASK_STATUSES.map((s) => [s.key, s.label])) as Record<TaskStatus, string>;

export const TASK_PRIORITIES = [
  { key: "LOW", label: "Low" },
  { key: "NORMAL", label: "Normal" },
  { key: "HIGH", label: "High" },
  { key: "URGENT", label: "Urgent" },
] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number]["key"];
export const TASK_PRIORITY_KEYS = TASK_PRIORITIES.map((p) => p.key) as [TaskPriority, ...TaskPriority[]];
export const TASK_PRIORITY_LABEL = Object.fromEntries(TASK_PRIORITIES.map((p) => [p.key, p.label])) as Record<TaskPriority, string>;

/** Request attachments: types, size and count. */
export const ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain", "text/csv"] as const;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 5;

export interface TaskAttachment {
  key: string;
  name: string;
  size: number;
  contentType: string;
}

const optionalId = z.string().min(1).max(40).nullable().optional();

export const taskCreateSchema = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(TASK_STATUS_KEYS).default("TODO"),
  priority: z.enum(TASK_PRIORITY_KEYS).default("NORMAL"),
  dueAt,
  assigneeId: optionalId,
  clientVisible: z.boolean().default(false),
  campaignId: optionalId,
  creativeId: optionalId,
  draftId: optionalId,
  approvalId: optionalId,
});
export type TaskCreateInput = z.input<typeof taskCreateSchema>;

export const taskUpdateSchema = z.object({
  title: z.string().trim().min(1, "Give the task a title").max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  status: z.enum(TASK_STATUS_KEYS).optional(),
  priority: z.enum(TASK_PRIORITY_KEYS).optional(),
  dueAt,
  assigneeId: optionalId,
  clientVisible: z.boolean().optional(),
  campaignId: optionalId,
  creativeId: optionalId,
  draftId: optionalId,
  approvalId: optionalId,
});
export type TaskUpdateInput = z.input<typeof taskUpdateSchema>;

export const taskCommentSchema = z.object({
  body: z.string().trim().min(1, "Write a comment").max(4000),
  /** Internal comments are never shown to the client. */
  internal: z.boolean().default(true),
});

/** A request a client raises in the portal (multipart form fields; files come separately). */
export const clientRequestSchema = z.object({
  title: z.string().trim().min(1, "Give your request a title").max(200),
  description: z.string().trim().max(5000).optional().default(""),
  priority: z.enum(TASK_PRIORITY_KEYS).default("NORMAL"),
  dueAt: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional()),
});
export type ClientRequestInput = z.input<typeof clientRequestSchema>;

export const portalTaskCommentSchema = z.object({ body: z.string().trim().min(1, "Write a comment").max(4000) });

export interface TaskCommentDTO {
  id: string;
  authorName: string;
  fromClient: boolean;
  internal: boolean;
  mine: boolean;
  body: string;
  createdAt: string;
}

export interface TaskLinkDTO {
  kind: "campaign" | "creative" | "draft" | "approval";
  id: string;
  label: string;
  /** App path, when it can be opened */
  href: string | null;
}

export interface TaskDTO {
  id: string;
  workspaceId: string;
  workspaceName?: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string | null;
  overdue: boolean;
  assignee: { id: string; name: string } | null;
  createdBy: string | null;
  /** The client who raised it, when it came from the portal */
  requestedBy: string | null;
  clientVisible: boolean;
  attachments: { id: number; name: string; size: number; contentType: string }[];
  links: TaskLinkDTO[];
  comments: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDetailDTO extends TaskDTO {
  thread: TaskCommentDTO[];
}

/** What a client sees of a task in the portal (no internal comments, no assignee details). */
export interface PortalTaskDTO {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string | null;
  /** Raised by a client in the portal */
  isRequest: boolean;
  requestedBy: string | null;
  attachments: { id: number; name: string; size: number; contentType: string }[];
  comments: TaskCommentDTO[];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAssigneeDTO {
  id: string;
  name: string;
  role: string;
}

// ───────── Helpers ─────────

/** Past its due time and not finished. */
export const isOverdue = (dueAt: Date | string | null | undefined, done: boolean, now = new Date()) =>
  !!dueAt && !done && new Date(dueAt).getTime() < now.getTime();

/** JSON with object keys sorted, so equal content gives equal text (for content hashes). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

const short = (v: unknown, max = 160): string | null => {
  if (v === null || v === undefined || v === "") return null;
  const s = typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Leaf values of a JSON value by readable path ("Ad 1 › headline"). Ids and keys are skipped. */
function flatten(value: unknown, path: string, out: Map<string, unknown>) {
  if (Array.isArray(value)) {
    // Lists of plain text are one value ("a | b"); lists of objects are walked item by item.
    if (value.every((v) => v === null || typeof v !== "object")) {
      out.set(path, value.filter((v) => v !== null && v !== "").join(" | "));
      return;
    }
    value.forEach((v, i) => flatten(v, `${path ? `${path} › ` : ""}${i + 1}`, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "key" || k === "id" || /Id$/.test(k)) continue;
      flatten(v, path ? `${path} › ${k}` : k, out);
    }
    return;
  }
  out.set(path, value);
}

/** "draft › adGroups › 1 › ads › 2 › values › headline" → "Ad group 1 › Ad 2 › headline". */
export function fieldLabel(path: string): string {
  return path
    .replace(/^draft › /, "")
    .replace(/^copy › (\d+)/, "Copy $1")
    .replace(/^page › /, "Page › ")
    .replace(/^budget › (\d+)/, "Budget change $1")
    .replace(/^mediaPlan › (lines › )?/, "Media plan › ")
    .replace(/adGroups › (\d+)/g, "Ad group $1")
    .replace(/ads › (\d+)/g, "Ad $1")
    .replace(/ › values/g, "")
    .replace(/^values › /, "");
}

/** What the client would see as changed between two versions (text and settings, plus added or removed media). */
export function diffSnapshots(prev: ApprovalSnapshot | null, next: ApprovalSnapshot): ApprovalChange[] {
  if (!prev) return [];
  const changes: ApprovalChange[] = [];
  const a = new Map<string, unknown>();
  const b = new Map<string, unknown>();
  const content = (s: ApprovalSnapshot) => ({ copy: s.copy, draft: s.draft ? { name: s.draft.name, ...s.draft.payload } : undefined, page: s.page ? { title: s.page.title, slug: s.page.slug } : undefined, budget: s.budget?.changes, mediaPlan: s.mediaPlan ? { notes: s.mediaPlan.notes, lines: Object.fromEntries(s.mediaPlan.lines.map((l) => [l.label, l])) } : undefined });
  flatten(content(prev), "", a);
  flatten(content(next), "", b);
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const from = short(a.get(key));
    const to = short(b.get(key));
    if (from !== to) changes.push({ field: fieldLabel(key), from, to });
  }
  const pm = new Map((prev.media ?? []).map((m) => [m.id, m.name ?? "file"]));
  const nm = new Map((next.media ?? []).map((m) => [m.id, m.name ?? "file"]));
  for (const [id, name] of nm) if (!pm.has(id)) changes.push({ field: "Media", from: null, to: `Added ${name}` });
  for (const [id, name] of pm) if (!nm.has(id)) changes.push({ field: "Media", from: `Removed ${name}`, to: null });
  return changes.slice(0, 100);
}

/** First image of a snapshot (for list thumbnails). */
export const snapshotThumb = (s: ApprovalSnapshot | null | undefined) => s?.media?.find((m) => m.type === "IMAGE")?.url ?? null;
