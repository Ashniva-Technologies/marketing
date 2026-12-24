import type { LeadPlatform } from "./lead-intake";
import type { AdPreviewData } from "./builder/preview";
import type { AccountOptionKind, BuilderIssue, TargetingValue } from "./builder/types";
/**
 * Response shapes shared between the API and the web app.
 * Dates are ISO strings; money values are numbers in the account currency.
 */
import type { DraftResult } from "./builder";
import type { FxInfo } from "./format";
import type { MetricSet, MetricTotals } from "./metrics";
import type { ExtraTotals } from "./platform-metrics";
import type { PlanId } from "./plans";
import type { ReportConfig } from "./reports";
import type { RuleAction, RuleCondition, RuleScope, SuggestionAction } from "./rules";
import type { Platform } from "./platforms";
import type { Role } from "./roles";
import type { EntityStatus } from "./schemas";

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  isSuperAdmin: boolean;
  /** Already had the free trial; orgs they create now start without one */
  trialUsed: boolean;
  createdAt: string;
}

export interface WorkspaceDTO {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  currency: string;
  timezone: string;
  adAccountCount: number;
  createdAt: string;
}

export interface ArchivedWorkspaceDTO extends WorkspaceDTO {
  archivedAt: string;
}

export interface BrandingDTO {
  brandName: string | null;
  brandColor: string | null;
  brandLogoUrl: string | null;
  reportFooter: string | null;
}

export type SubscriptionStatusDTO = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELLED" | "EXPIRED";

export interface OrgDTO {
  id: string;
  name: string;
  slug: string;
  plan: PlanId;
  trialEndsAt: string | null;
  subscriptionStatus: SubscriptionStatusDTO;
  currentPeriodEnd: string | null;
  /** True when the trial ended or payment lapsed: data is read-only until a plan is active. */
  locked: boolean;
  branding: BrandingDTO;
  role: Role;
  workspaces: WorkspaceDTO[];
}

export interface MeResponse {
  user: UserDTO;
  orgs: OrgDTO[];
}

export interface MemberDTO {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: Role;
  workspaceIds: string[];
  joinedAt: string;
}

export interface InvitationDTO {
  id: string;
  email: string;
  role: Role;
  workspaceIds: string[];
  invitedBy: string | null;
  expiresAt: string;
  createdAt: string;
}

export type ConnectionStatus = "ACTIVE" | "EXPIRED" | "ERROR" | "REVOKED";
export type SyncStatus = "IDLE" | "QUEUED" | "RUNNING" | "SUCCESS" | "FAILED";

export interface ConnectionDTO {
  id: string;
  platform: Platform;
  mode: "LIVE" | "DEMO";
  status: ConnectionStatus;
  externalUserName: string | null;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  adAccountCount: number;
  connectedBy: string | null;
  createdAt: string;
}

export interface AdAccountDTO {
  id: string;
  platform: Platform;
  externalId: string;
  name: string;
  currency: string;
  timezone: string | null;
  status: string;
  connectionId: string;
  workspaceId: string | null;
  workspaceName: string | null;
  lastSyncedAt: string | null;
}

export interface CampaignRowDTO {
  id: string;
  platform: Platform;
  externalId: string;
  name: string;
  status: EntityStatus;
  deliveryStatus: string | null;
  objective: string | null;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  currency: string;
  adAccount: { id: string; name: string };
  startDate: string | null;
  endDate: string | null;
  /** In `currency`, the ad account's own (what the platform bills). */
  metrics: MetricSet;
  /** The same metrics in the workspace currency, when the account bills in another one and a rate is known. */
  converted?: MetricSet;
}

export interface TimeseriesPoint extends MetricTotals {
  date: string;
  /** Counters only some platforms report (Google Ads); present when the filter includes such an account. */
  extra?: ExtraTotals;
}

export interface PlatformBreakdown {
  platform: Platform;
  metrics: MetricSet;
}

export interface DateRange {
  from: string;
  to: string;
}

export interface OverviewResponse {
  range: DateRange;
  compareRange: DateRange;
  currency: string;
  totals: MetricSet;
  previous: MetricSet;
  timeseries: TimeseriesPoint[];
  /** Daily points of `compareRange`, same length order as `timeseries` (day 1 against day 1) */
  previousTimeseries: TimeseriesPoint[];
  /** Sums of the extra counters for the range and the compared range; null when no account reports them. */
  extras: { totals: ExtraTotals; previous: ExtraTotals } | null;
  byPlatform: PlatformBreakdown[];
  /** Platforms this workspace has accounts on, whatever the filter, so the filter can list them. */
  availablePlatforms: Platform[];
  /** Already in the workspace currency (`currency` on each row is the workspace's). */
  topCampaigns: CampaignRowDTO[];
  accounts: { total: number; connections: number; failing: number };
  lastSyncedAt: string | null;
  /** How totals were converted into `currency`. */
  fx?: FxInfo;
}

export interface CampaignListResponse {
  range: DateRange;
  currency: string;
  campaigns: CampaignRowDTO[];
  /** In the workspace `currency`. */
  totals: MetricSet;
  fx?: FxInfo;
}

export interface AdGroupRowDTO {
  id: string;
  externalId: string;
  name: string;
  status: EntityStatus;
  dailyBudget: number | null;
  metrics: MetricSet;
  adCount: number;
}

export interface AdRowDTO {
  id: string;
  externalId: string;
  adGroupId: string;
  name: string;
  status: EntityStatus;
  headline: string | null;
  body: string | null;
  finalUrl: string | null;
  thumbnailUrl: string | null;
  /** Creative snapshot for placement previews (ads made in the builder) */
  preview: AdPreviewData | null;
  metrics: MetricSet;
}

export interface AdMediaItemDTO {
  type: "IMAGE" | "VIDEO";
  url: string | null;
  posterUrl: string | null;
  title: string | null;
  description: string | null;
  link: string | null;
  durationSec: number | null;
  permalink: string | null;
}

/** An ad's creative files, fetched fresh from the platform (media URLs expire). */
export interface AdMediaDTO {
  format: "IMAGE" | "VIDEO" | "CAROUSEL" | "UNKNOWN";
  headline: string | null;
  body: string | null;
  callToAction: string | null;
  link: string | null;
  items: AdMediaItemDTO[];
  /** False when the platform could not share files and only the synced thumbnail is shown. */
  live: boolean;
}

export interface CampaignDetailResponse {
  campaign: CampaignRowDTO;
  timeseries: TimeseriesPoint[];
  adGroups: AdGroupRowDTO[];
  ads: AdRowDTO[];
  activity: AuditLogDTO[];
  fx?: FxInfo;
}

export interface AuditLogDTO {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityName: string | null;
  actor: { id: string; name: string } | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  createdAt: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
    /** Campaign builder problems, when code is DRAFT_INVALID */
    issues?: BuilderIssue[];
  };
}

export interface UsageDTO {
  workspaces: number;
  adAccounts: number;
  members: number;
}

export interface CreativeDTO {
  id: string;
  name: string;
  type: "IMAGE" | "VIDEO";
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url: string;
  tags: string[];
  createdAt: string;
}

export interface DraftDTO {
  id: string;
  name: string;
  status: "DRAFT" | "LAUNCHING" | "LAUNCHED" | "PARTIAL" | "FAILED";
  payload: Record<string, unknown>;
  results: DraftResult[] | null;
  createdBy: string | null;
  launchedAt: string | null;
  updatedAt: string;
}

export interface BuilderOptionItem {
  id: string;
  name: string;
  /** Secondary line, e.g. "Android · com.example.app" */
  detail?: string;
  imageUrl?: string | null;
}

/** Pages, pixels, identities… loaded from the platform for one ad account. */
export type BuilderOptions = Partial<Record<AccountOptionKind, BuilderOptionItem[]>>;

export interface TargetingSearchResult extends TargetingValue {
  /** e.g. "Region in Maharashtra, India" or an audience size */
  detail?: string;
}

export interface ReportDTO {
  id: string;
  name: string;
  description: string | null;
  config: ReportConfig;
  schedule: {
    frequency: "DAILY" | "WEEKLY" | "MONTHLY" | null;
    hour: number;
    dayOfWeek: number;
    dayOfMonth: number;
    recipients: string[];
    nextRunAt: string | null;
    lastRunAt: string | null;
  };
  shareToken: string | null;
  createdBy: string | null;
  updatedAt: string;
}

export interface RuleDTO {
  id: string;
  name: string;
  isActive: boolean;
  scope: RuleScope;
  conditionLogic: "ALL" | "ANY";
  conditions: RuleCondition[];
  actions: RuleAction[];
  lookbackDays: number;
  frequency: "HOURLY" | "DAILY";
  cooldownHours: number;
  /** Matches wait for a person to approve them instead of being applied. */
  requireApproval: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRun: RuleRunDTO | null;
  updatedAt: string;
}

export type TodayKind = "no_conversions" | "losing_money" | "delivery" | "connection" | "suggestions";

/** One thing worth doing today, with where to do it. */
export interface TodayItemDTO {
  id: string;
  kind: TodayKind;
  title: string;
  detail: string;
  campaignId: string | null;
  platform: Platform | null;
  /** App-relative page to open. */
  href: string;
  /** A one-click pause makes sense for this item. */
  canPause: boolean;
}

export interface TodayDTO {
  items: TodayItemDTO[];
  /** Running campaigns in the workspace, so an empty list can say "all clear". */
  running: number;
}

export interface RuleSuggestionDTO {
  id: string;
  /** Null for a budget optimizer move (then proposalId is set and ruleName is the optimizer's name). */
  ruleId: string | null;
  proposalId?: string | null;
  ruleName: string;
  campaignId: string;
  campaignName: string;
  platform: Platform;
  /** Campaign actions, or an ad / ad group status change (entityId, entityName) from the AI copilot. */
  actions: SuggestionAction[];
  /** The metric values that matched, as in a rule run. */
  values: Record<string, number | null>;
  /** Set on balanced budget moves: suggestions with the same key are approved or dismissed together. */
  pairKey?: string | null;
  /** The campaign's ad account currency (exact budget amounts are in it). */
  currency?: string | null;
  createdAt: string;
}

export interface AnomalySettingsDTO {
  enabled: boolean;
  /** A day's spend this many times the recent daily average counts as a spike. */
  spikeRatio: number;
  /** Days in a row of spend without conversions. */
  deadDays: number;
}

/** What a one-click alert link would do, for the confirmation page. */
export interface AlertActionInfoDTO {
  action: "pause" | "snooze";
  campaignName: string;
  platform: Platform;
  workspaceId: string;
  workspaceName: string;
  /** Days, for a snooze. */
  days: number | null;
  /** False when the campaign is already paused or the link can't be used. */
  available: boolean;
  note: string | null;
}

export interface RuleRunDetail {
  campaignId: string;
  campaignName: string;
  platform: Platform;
  values: Record<string, number | null>;
  actions: { type: string; ok: boolean; error?: string; detail?: string }[];
}

export interface RuleRunDTO {
  id: string;
  status: "RUNNING" | "SUCCESS" | "FAILED";
  dryRun: boolean;
  evaluated: number;
  matched: number;
  details: RuleRunDetail[] | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface AlertWebhookDTO {
  id: string;
  name: string;
  kind: "SLACK" | "WEBHOOK" | "WHATSAPP";
  /** Host only; the full URL is never sent back. */
  urlHint: string;
  isActive: boolean;
  /** Workspaces whose alerts are sent here; empty means every workspace. */
  workspaceIds: string[];
  /** Alert groups sent here; empty means all. */
  events: string[];
  /** Whether a signing secret exists (generic webhooks). The secret itself is shown once at creation. */
  signed: boolean;
  lastSentAt: string | null;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: string;
}

export interface ApiKeyDTO {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface AiInsight {
  title: string;
  detail: string;
  type: "opportunity" | "risk" | "info";
  impact: "high" | "medium" | "low";
}

export interface AiInsightsResponse {
  summary: string;
  insights: AiInsight[];
  generatedAt: string;
}

export interface AdCopyResponse {
  headlines: string[];
  descriptions: string[];
  primaryTexts: string[];
}

// ───────────────────────── Leads ─────────────────────────

/** Where the team is with a lead, in workflow order. */
export const LEAD_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", WON: "Won", LOST: "Lost" };
/** Longest note the team can keep on a lead. */
export const LEAD_NOTE_MAX = 2000;
/** The most one lead can be worth (the column holds 12 digits before the decimals). */
export const LEAD_VALUE_MAX = 999_999_999_999;

/**
 * Reads a lead value sent by a person or a CRM ("12,500", "₹ 12500.50", 3000). Null for blank or
 * unusable input; negative or absurdly large numbers are unusable. Rounded to 2 decimals.
 */
export function parseLeadValue(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 && raw <= LEAD_VALUE_MAX ? Math.round(raw * 100) / 100 : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[^\d.,-]/g, "").replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return parseLeadValue(Number(cleaned));
}

/** How the leads list can be ordered. */
export const LEAD_SORTS = ["newest", "oldest", "campaign", "cost"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];

/**
 * Filters of GET /leads and /leads/export (besides from/to), as query string values.
 * Every filter combines with the others (AND).
 */
export interface LeadQuery {
  /** An ad platform, or "CRM" for leads that came from no platform */
  platform?: LeadPlatform;
  /** "fb", "ig"…; "unknown" = no source */
  source?: string;
  campaignId?: string;
  adGroupId?: string;
  adId?: string;
  formId?: string;
  status?: LeadStatus;
  /** "true" = has a phone number, "false" = has none */
  hasPhone?: "true" | "false";
  hasEmail?: "true" | "false";
  /** Organic (no ad) or paid (from an ad) leads */
  origin?: "paid" | "organic";
  /** Spam is left out unless asked for: one label, or "all" */
  quality?: "VALID" | "SUSPICIOUS" | "SPAM" | "all";
  /** A member's user id, or "unassigned" */
  assignee?: string;
  /** Sales / operation status model (shared/lead-status-model.ts) */
  salesStatus?: string;
  opsStatus?: string;
  /** New, Pending, Qualified, Won, Lost, Invalid, Spam, Duplicate, Nurturing ... (the stored classification) */
  marketingClass?: string;
  lostReason?: string;
  lostArea?: string;
  serviceStatus?: string;
  /** "true" = lost with no reason recorded (the "Needs lost reason" queue) */
  needsLostReason?: "true";
  /** "true" = operation status Profile Unavailable */
  opsAlert?: "true";
  search?: string;
  sort?: LeadSort;
  page?: number;
  pageSize?: number;
}

export interface LeadDTO {
  id: string;
  platform: LeadPlatform;
  /** "fb" / "ig" on Meta */
  source: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  campaignId: string | null;
  campaignName: string | null;
  adGroupId: string | null;
  adGroupName: string | null;
  adId: string | null;
  adName: string | null;
  formId: string | null;
  formName: string | null;
  /** True for leads that came from a form without an ad (e.g. a Page's organic form). */
  isOrganic: boolean;
  /** ISO timestamp the form was submitted */
  createdTime: string;
  /** That ad's spend on the day ÷ leads it got that day. An average, not billed per lead. */
  estCost: number | null;
  currency: string;
  fields: Record<string, string[]>;
  status: LeadStatus;
  note: string | null;
  /** What the lead is worth, in the workspace currency; null until entered. */
  value: number | null;
  /** Last change to the status or note */
  statusUpdatedAt: string | null;
  statusUpdatedBy: { id: string; name: string } | null;
  /** Predicted lead value (lead scoring): 0-100, score x average won value, why, and whether a trained model or the rules scored it */
  score?: number | null;
  predictedValue?: number | null;
  scoreReasons?: { label: string; impact: number }[];
  scoreSource?: "model" | "rules" | null;
  /** Fake / spam check: the label, its score (0-100), why, and whether a person set it */
  quality?: "VALID" | "SUSPICIOUS" | "SPAM";
  qualityScore?: number;
  qualityReasons?: string[];
  qualityOverride?: boolean;
  /** Set when the person proved the phone number with a one-time code */
  verifiedPhoneAt?: string | null;
  /** Speed to lead: the owner, when the SLA clock started, and the first contact */
  assignedTo?: { id: string; name: string } | null;
  slaStartAt?: string | null;
  firstContactedAt?: string | null;
  firstContactVia?: string | null;
  /** Instant replies sent on arrival, and why one could not go */
  whatsappAutoReplyAt?: string | null;
  emailAutoReplyAt?: string | null;
  autoReplyError?: string | null;
  /** Sales / operation status model. The first four are null on leads the backfill has not reached. */
  salesStatus?: string | null;
  opsStatus?: string | null;
  marketingClass?: string | null;
  opsOutcome?: string | null;
  lostReason?: string | null;
  lostArea?: string | null;
  lostRemarks?: string | null;
  /** Closed as lost by a CRM or webhook with no reason: it waits in the "Needs lost reason" queue */
  lostReasonMissing?: boolean;
  serviceStatus?: string | null;
  paymentStatus?: string | null;
  qualifiedAt?: string | null;
  forwardedAt?: string | null;
  bookingConfirmedAt?: string | null;
  deployedAt?: string | null;
  paidAt?: string | null;
  cancelledAfterBookingAt?: string | null;
  lostAt?: string | null;
  bookingValue?: number | null;
  paidAmount?: number | null;
  refundedAmount?: number | null;
  refundPending?: number | null;
  /** Verified payments less refunds; Lead ROI uses it instead of the booked value */
  netCollections?: number | null;
  nextFollowUpAt?: string | null;
  /** The CRM's lead number and reference ids (the CRM owns customers, patients, bookings, deployments and renewals) */
  leadNo?: string | null;
  customerId?: string | null;
  patientId?: string | null;
  bookingId?: string | null;
  deploymentIds?: string[];
  renewalIds?: string[];
  invoiceNos?: string[];
  previousLeadId?: string | null;
  customerType?: string | null;
  leadType?: string | null;
  requirementType?: string | null;
  originalSource?: string | null;
  currentSource?: string | null;
  /** The status word the CRM or webhook sent last, as received */
  externalStatus?: string | null;
}

/**
 * PATCH /leads/:leadId: set any of them; an empty note clears it. The sales / operation / service / payment fields use the
 * keys of shared/lead-status-model.ts; setting Closed Lost needs `lostReason` (422 `lost_reason_required` otherwise).
 */
export interface UpdateLeadInput {
  status?: LeadStatus;
  note?: string | null;
  /** What the lead is worth (>= 0); null clears it. */
  value?: number | null;
  salesStatus?: string;
  opsStatus?: string | null;
  serviceStatus?: string | null;
  paymentStatus?: string | null;
  lostReason?: string | null;
  lostRemarks?: string | null;
  bookingValue?: number | null;
  paidAmount?: number | null;
}

/** An enquiry of the same customer (same CRM customer id or phone number): GET /leads/:id/related. */
export interface RelatedLeadDTO {
  id: string;
  leadNo: string | null;
  name: string | null;
  status: LeadStatus;
  salesStatus: string | null;
  opsStatus: string | null;
  createdTime: string;
  source: string | null;
  /** This is the lead that came before the one being looked at */
  isPrevious: boolean;
}

/** One follow-up on a lead (GET/POST /leads/:id/follow-ups). */
export interface LeadFollowUpDTO {
  id: string;
  leadId: string;
  dueAt: string;
  note: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  doneAt: string | null;
  /** DONE, CANCELLED, LEAD_WON or LEAD_LOST once closed */
  outcome: string | null;
  overdue: boolean;
}

/** One row of a lead's status timeline (GET /leads/:id/history). */
export interface LeadHistoryEventDTO {
  id: string;
  at: string;
  /** stage, sales, ops, service, payment or lostReason */
  field: string;
  from: string | null;
  to: string | null;
  lostReason: string | null;
  remarks: string | null;
  /** USER, CRM, SOURCE, API, PORTAL, AI, OFFLINE_SALE, SYSTEM or BACKFILL */
  actorKind: string;
  /** Who or what, in words */
  by: string | null;
  externalStatus: string | null;
}

/** One row of the Lead ROI report: a campaign (or platform) over the date range. Money is in the workspace currency. */
export interface LeadRoiRow {
  /** Our campaign id; null for a platform row or leads with no campaign. */
  campaignId: string | null;
  name: string;
  platform: Platform | null;
  spend: number;
  leads: number;
  /** Leads without Invalid, Duplicate and Spam; equals `leads` outside the sales / operation statuses */
  genuine?: number;
  qualified: number;
  won: number;
  /** Net collections (payments less refunds) of every lead whose CRM reports them; the booked value of won leads otherwise */
  revenue: number;
  /** Payments received before refunds, and refunds paid back: only of leads whose CRM reports net collections */
  grossCollections?: number;
  refunded?: number;
  /** The part of `revenue` that is only a booked value: won leads whose CRM reports no payments */
  bookedRevenue?: number;
  /** refunded / grossCollections, in %; null with no payments */
  refundRatePct?: number | null;
  /** Won leads with neither a value nor net collections yet */
  wonWithoutValue: number;
  costPerLead: number | null;
  costPerQualified: number | null;
  costPerWon: number | null;
  /** revenue / spend; null with no spend */
  roas: number | null;
  /** Revenue x margin - spend; null unless a profit margin is set */
  profit: number | null;
}

export interface LeadRoiResponse {
  from: string;
  to: string;
  currency: string;
  fx: FxInfo;
  marginPct: number | null;
  breakEvenRoas: number | null;
  totals: LeadRoiRow;
  byCampaign: LeadRoiRow[];
  byPlatform: LeadRoiRow[];
  /** Won leads in the range that have no value yet */
  wonWithoutValue: number;
  /** Money the CRM reports as received from these leads, whatever their status */
  received: number;
  /** "net": at least one lead has net collections, so ROAS is the Net Collection ROAS; "value": booked values of won leads */
  revenueBasis?: "net" | "value";
  /** "genuine": cost per lead is worked out on genuine leads (no Invalid, Duplicate or Spam); "all" otherwise */
  leadsBasis?: "all" | "genuine";
  /** Only workspaces on the sales / operation statuses */
  statusReport?: LeadStatusReport;
}

/** The sales / operation report (workspaces on the SALES_OPS statuses): funnel, lost leads, time in stage, alerts. */
export interface LeadStatusReport {
  funnel: {
    leads: number;
    /** Leads that are not Invalid, Duplicate or Spam */
    genuine: number;
    qualified: number;
    forwarded: number;
    booked: number;
    /** Booked and not cancelled before the service started */
    netBooked: number;
    cancelledAfterBooking: number;
    deployed: number;
    paid: number;
  };
  lost: { total: number; /** Lost with no reason given (the CRM's close) */ noReason: number };
  lostByArea: { area: string; label: string; count: number }[];
  lostByReason: { reason: string | null; label: string; area: string; count: number }[];
  /** Average time between steps; null with no data */
  timeInStage: { hoursToQualify: number | null; hoursToForward: number | null; daysToBooking: number | null; daysToDeploy: number | null; daysToPaid: number | null };
  opsAlerts: number;
  bookingValue: number;
  paidAmount: number;
}

/** One choice of a lead filter (ad set, ad, form) with how many leads it has in the current filter. */
export interface LeadFacet {
  id: string;
  name: string;
  count: number;
}

export interface LeadsResponse {
  total: number;
  page: number;
  pageSize: number;
  leads: LeadDTO[];
  summary: {
    total: number;
    /** Average of the estimated costs, over leads that have one */
    avgCost: number | null;
    totalCost: number | null;
    currency: string;
    /** How ad spend was converted into `currency` for the cost estimates. */
    fx?: FxInfo;
    withPhone: number;
    withEmail: number;
    organic: number;
    /** Leads the team marked Qualified or Won, and the estimated cost of one. */
    qualified: number;
    costPerQualified: number | null;
  };
  /**
   * Leads per status, in workflow order. Counted with every filter except the status one,
   * so the status tabs keep their numbers while one is chosen.
   */
  byStatus: { status: LeadStatus; count: number }[];
  /** The workspace's status model; the sales / operation fields below are meaningful for SALES_OPS */
  statusModel?: "SIMPLE" | "SALES_OPS";
  bySales?: { salesStatus: string; count: number }[];
  byOps?: { opsStatus: string; count: number }[];
  /** Lost with no reason recorded, and leads sitting at Profile Unavailable (counted with the other filters) */
  needsLostReason?: number;
  opsAlerts?: number;
  bySource: { source: string; count: number }[];
  /** How many leads each platform contributed in this response's filter. */
  byPlatform: { platform: LeadPlatform; count: number }[];
  /** Leads per hour of day (0-23) in the workspace timezone */
  byHour: number[];
  byDay: { date: string; count: number }[];
  byCampaign: { campaignId: string | null; name: string; count: number; cost: number | null; qualified: number; costPerQualified: number | null }[];
  /** Ad sets, ads and forms in the current filter, most leads first (top 50 each), for the filter menus. */
  byAdGroup: LeadFacet[];
  byAd: LeadFacet[];
  byForm: LeadFacet[];
  /** Set when a connection could not read leads, e.g. it needs to be reconnected. */
  leadsError: string | null;
  timezone: string;
  /** Spam leads the filter matched but the list hides (shown with quality=SPAM or quality=all) */
  hiddenSpam?: number;
}
