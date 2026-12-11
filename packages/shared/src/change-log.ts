/**
 * Client-facing change log ("What we changed" / "Humne kya badla"): the changes the agency made for a client — budget
 * changes, pauses, new campaigns, creative swaps, approved automation actions — each with a short reason. Entries are
 * pulled from the activity log and client approvals; the agency edits, hides or adds them; clients see the visible ones
 * in the portal and in client updates.
 */
import { z } from "zod";
import type { ClientUpdateLanguage } from "./client-updates";
import { money } from "./format";

export const CHANGE_KINDS = [
  { key: "budget", label: "Budget" },
  { key: "pause", label: "Paused" },
  { key: "resume", label: "Turned on" },
  { key: "launch", label: "New campaign" },
  { key: "creative", label: "Creative" },
  { key: "targeting", label: "Targeting" },
  { key: "approval", label: "Approved by you" },
  { key: "other", label: "Other" },
] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number]["key"];
export const CHANGE_KIND_KEYS = CHANGE_KINDS.map((k) => k.key) as [ChangeKind, ...ChangeKind[]];
export const changeKindLabel = (k: string) => CHANGE_KINDS.find((c) => c.key === k)?.label ?? "Other";

/** Activity log actions that become change log entries, and their kind. */
export const CHANGE_LOG_ACTIONS: Record<string, ChangeKind> = {
  "campaign.budget_changed": "budget",
  "campaign.paused": "pause",
  "campaign.activated": "resume",
  "campaign.created": "launch",
  "ad.paused": "creative",
  "ad.activated": "creative",
  "ad_group.paused": "pause",
  "ad_group.activated": "resume",
  "campaign.locations_excluded": "targeting",
  "campaign.locations_restored": "targeting",
};

export const MAX_CHANGE_TITLE = 300;
export const MAX_CHANGE_REASON = 400;

export const changeLogUpdateSchema = z.object({
  title: z.string().trim().min(3, "Write what changed").max(MAX_CHANGE_TITLE).optional(),
  reason: z.string().trim().max(MAX_CHANGE_REASON).nullable().optional(),
  hidden: z.boolean().optional(),
  /** The reason came from the AI suggestion unchanged */
  reasonFromAi: z.boolean().optional(),
});

export const changeLogCreateSchema = z.object({
  title: z.string().trim().min(3, "Write what changed").max(MAX_CHANGE_TITLE),
  reason: z.string().trim().max(MAX_CHANGE_REASON).nullable().optional(),
  kind: z.enum(CHANGE_KIND_KEYS).default("other"),
  /** YYYY-MM-DD, workspace time zone (default today) */
  day: z.iso.date().optional(),
});

export interface ChangeLogData {
  action?: string;
  entityName?: string | null;
  /** Automation that made it, e.g. "Rule: Pause poor ROAS" */
  via?: string | null;
  from?: number | string | null;
  to?: number | string | null;
  currency?: string | null;
  approvalKind?: string | null;
}

/** "Diwali Sale (Meta)" → "Diwali Sale" */
const nameOf = (n: string | null | undefined) => (n ?? "").replace(/\s*\([^)]*\)\s*$/, "").slice(0, 80) || "a campaign";

/** The automatic title of an entry, in the client's language (an edited title is shown as written). */
export function changeTitle(d: ChangeLogData, lang: ClientUpdateLanguage = "en"): string {
  const pick = (en: string, hinglish: string, hi: string) => (lang === "hi" ? hi : lang === "hinglish" ? hinglish : en);
  const name = nameOf(d.entityName);
  const cur = d.currency ?? "INR";
  switch (d.action) {
    case "campaign.paused":
    case "ad_group.paused":
      return pick(`Paused ${name}`, `${name} ko pause kiya`, `${name} को रोका`);
    case "campaign.activated":
    case "ad_group.activated":
      return pick(`Turned ${name} back on`, `${name} ko dobara chalu kiya`, `${name} को फिर से चालू किया`);
    case "campaign.created":
      return pick(`Launched ${name}`, `${name} launch kiya`, `${name} शुरू किया`);
    case "ad.paused":
      return pick(`Paused a weak ad in ${name}`, `${name} mein ek kamzor ad pause kiya`, `${name} में एक कमज़ोर विज्ञापन रोका`);
    case "ad.activated":
      return pick(`Turned an ad back on in ${name}`, `${name} mein ek ad dobara chalu kiya`, `${name} में एक विज्ञापन फिर से चालू किया`);
    case "campaign.locations_excluded":
      return pick(`Stopped showing ${name} in some locations`, `${name} ko kuch locations mein band kiya`, `${name} को कुछ जगहों पर बंद किया`);
    case "campaign.locations_restored":
      return pick(`Showed ${name} in locations again`, `${name} ko locations mein dobara chalu kiya`, `${name} को जगहों पर फिर से चालू किया`);
    case "campaign.budget_changed": {
      const from = typeof d.from === "number" ? d.from : null;
      const to = typeof d.to === "number" ? d.to : null;
      if (from == null || to == null) return pick(`Changed the daily budget of ${name}`, `${name} ka daily budget badla`, `${name} का दैनिक बजट बदला`);
      return pick(
        `${to > from ? "Raised" : "Lowered"} the daily budget of ${name} from ${money(from, cur)} to ${money(to, cur)}`,
        `${name} ka daily budget ${money(from, cur)} se ${money(to, cur)} kiya`,
        `${name} का दैनिक बजट ${money(from, cur)} से ${money(to, cur)} किया`,
      );
    }
    case "approval.approved":
      return pick(`Went ahead with "${name}" after your approval`, `Aapke approval ke baad "${name}" lagaya`, `आपकी मंज़ूरी के बाद "${name}" लागू किया`);
  }
  return name;
}

export interface ChangeLogEntryDTO {
  id: string;
  /** YYYY-MM-DD, workspace time zone */
  day: string;
  happenedAt: string;
  kind: ChangeKind;
  /** The title shown (edited, or automatic) */
  title: string;
  /** The automatic title, to show what an edit replaced */
  autoTitle: string;
  edited: boolean;
  reason: string | null;
  /** AI: the AI suggestion, saved unchanged; EDITED / MANUAL: written by the team */
  reasonSource: "AI" | "EDITED" | "MANUAL" | null;
  hidden: boolean;
  source: "audit" | "approval" | "manual";
  /** Made by an automation (rule, optimizer, budget limit): its name */
  via: string | null;
  /** Agency side only: who made the change */
  by: string | null;
}

/** What the portal gets: no ids of people, no automation internals. */
export interface PortalChangeDTO {
  id: string;
  day: string;
  kind: ChangeKind;
  title: string;
  reason: string | null;
  automated: boolean;
}

export interface ChangeReasonSuggestionDTO {
  reason: string;
  source: "AI" | "TEMPLATE";
  /** Why the AI text wasn't used, when it wasn't */
  fallbackReason: string | null;
  /** The numbers the suggestion may use (before/after the change) */
  facts: ChangeReasonFacts;
}

export interface ChangeReasonFacts {
  change: string;
  day: string;
  currency: string;
  /** The 7 days before the change and the days after it (up to 7) */
  before: { days: number; spend: string; results: number; costPerResult: string | null } | null;
  after: { days: number; spend: string; results: number; costPerResult: string | null } | null;
  campaign: string | null;
}
