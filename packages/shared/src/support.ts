import { z } from "zod";

/**
 * In-app support: people raise tickets from inside the app and follow them here. The tickets live in
 * Ashniva Desk (the support team's system); the app only sends them over and reads the status back.
 */

/** What the person is asking for. Kept short on purpose; each one maps to a Desk ticket type. */
export const SUPPORT_KINDS = ["BUG", "SUPPORT", "FEATURE", "BILLING", "OTHER"] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];

export const SUPPORT_KIND_LABELS: Record<SupportKind, string> = {
  BUG: "Something is broken",
  SUPPORT: "I need help",
  FEATURE: "Feature request",
  BILLING: "Billing question",
  OTHER: "Something else",
};

export const SUPPORT_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

export const SUPPORT_PRIORITY_LABELS: Record<SupportPriority, string> = {
  LOW: "Low – whenever you can",
  MEDIUM: "Normal",
  HIGH: "High – blocks my work",
  CRITICAL: "Urgent – everything is down",
};

export const SUPPORT_LIMITS = {
  titleMin: 3,
  titleMax: 200,
  descriptionMin: 3,
  descriptionMax: 10_000,
  contextMax: 300,
  files: 5,
  /** All files of one ticket together; Desk refuses more. */
  totalBytes: 8 * 1024 * 1024,
} as const;

/** Files Desk accepts on a ticket: pictures, PDFs and plain text. */
export const SUPPORT_FILE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain", "text/csv"] as const;

/** The text fields of a new ticket (files travel beside them as a multipart upload). */
export const raiseSupportTicketSchema = z.object({
  title: z.string().trim().min(SUPPORT_LIMITS.titleMin, "Give your ticket a short title").max(SUPPORT_LIMITS.titleMax),
  description: z.string().trim().min(SUPPORT_LIMITS.descriptionMin, "Tell us what happened").max(SUPPORT_LIMITS.descriptionMax),
  kind: z.enum(SUPPORT_KINDS).default("SUPPORT"),
  priority: z.enum(SUPPORT_PRIORITIES).default("MEDIUM"),
  /** The screen the person was on, so the team can find it. */
  context: z.string().trim().max(SUPPORT_LIMITS.contextMax).optional(),
  /** The organization (agency) the person is working in. */
  orgId: z.string().min(1).max(50),
  /** A fresh value per form, so a double click or a retry makes one ticket, not two. */
  requestId: z.string().min(8).max(80),
});
export type RaiseSupportTicketInput = z.infer<typeof raiseSupportTicketSchema>;

/** Where a ticket stands, in the three words people use. */
export type SupportProgress = "PENDING" | "IN_PROGRESS" | "SOLVED" | "CLOSED" | "REMOVED";

export const SUPPORT_PROGRESS_LABELS: Record<SupportProgress, string> = {
  PENDING: "Pending",
  IN_PROGRESS: "In progress",
  SOLVED: "Solved",
  CLOSED: "Closed",
  REMOVED: "Removed",
};

/** Our own word, not one of Desk's: the team deleted the ticket there. */
export const SUPPORT_REMOVED = "REMOVED";

/** Desk's client-visible statuses → pending / in progress / solved. An unknown one counts as pending. */
export function supportProgress(status: string): SupportProgress {
  switch (status) {
    case "IN_DEVELOPMENT":
    case "UNDER_TESTING":
    case "AWAITING_YOUR_APPROVAL":
    case "SCHEDULED_FOR_RELEASE":
      return "IN_PROGRESS";
    case "PUBLISHED_LIVE":
    case "COMPLETED":
      return "SOLVED";
    case "CLOSED":
      return "CLOSED";
    case SUPPORT_REMOVED:
      return "REMOVED";
    default:
      return "PENDING";
  }
}

/** The words for Desk's status, for the badge. */
export const SUPPORT_STATUS_LABELS: Record<string, string> = {
  RECEIVED: "Received",
  ASSIGNED: "Assigned to the team",
  IN_DEVELOPMENT: "Being worked on",
  UNDER_TESTING: "Being tested",
  AWAITING_YOUR_APPROVAL: "Waiting for your approval",
  SCHEDULED_FOR_RELEASE: "Fix scheduled",
  PUBLISHED_LIVE: "Fixed and live",
  WAITING_FOR_YOU: "Waiting for your reply",
  COMPLETED: "Completed",
  CLOSED: "Closed",
  [SUPPORT_REMOVED]: "Removed by the support team",
};

export interface SupportTicketDTO {
  id: string;
  /** Reference to quote to the team, e.g. T-123. */
  key: string;
  title: string;
  /** Desk's own word for where it stands, e.g. IN_DEVELOPMENT. */
  status: string;
  progress: SupportProgress;
  priority: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  context: string | null;
  /** False when Desk could not be reached and the last status we saw is shown. */
  live: boolean;
}

export interface SupportTicketDetailDTO extends SupportTicketDTO {
  /** The team's replies to you, oldest first. Internal notes never appear here. */
  updates: Array<{ at: string; body: string }>;
}

export interface SupportConfigDTO {
  /** False when no Desk connection is set up; the app then says support is not available yet. */
  enabled: boolean;
  /** A sentence to show instead of the form when it is not. */
  unavailableReason: string | null;
}
