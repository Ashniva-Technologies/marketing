/**
 * What a dashboard can ask for: the data sources and, for each, the dimensions (what to group or filter by) and the
 * measures (what to add up). This is only the names and labels, so the web can build its pickers without a round trip;
 * the SQL for each lives in packages/core/src/studio/sources, and a test keeps the two in step.
 */
export const STUDIO_SOURCE_KEYS = ["ads", "leads", "lead_roi"] as const;
export type StudioSourceKey = (typeof STUDIO_SOURCE_KEYS)[number];

export type StudioFormat = "number" | "money" | "percent" | "ratio" | "minutes";

export interface StudioDimMeta {
  label: string;
  /** "date" can be bucketed by day, week or month; "platform" values are platform codes the UI shows by name */
  type: "string" | "date" | "platform" | "enum";
  /** For "enum": the values it can take */
  values?: string[];
}

export interface StudioMeasureMeta {
  label: string;
  format: StudioFormat;
  /** Worked out from other measures after adding up (a ratio), never averaged */
  derived?: boolean;
  /** A lower number is better (cost per lead...) */
  lowerIsBetter?: boolean;
}

export interface StudioSourceMeta {
  key: StudioSourceKey;
  label: string;
  description: string;
  dims: Record<string, StudioDimMeta>;
  measures: Record<string, StudioMeasureMeta>;
}

const STATUS_VALUES = ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"];

export const STUDIO_SOURCES: Record<StudioSourceKey, StudioSourceMeta> = {
  ads: {
    key: "ads",
    label: "Ad performance",
    description: "Spend, clicks and conversions from the connected ad platforms, by day.",
    dims: {
      date: { label: "Date", type: "date" },
      platform: { label: "Platform", type: "platform" },
      adAccount: { label: "Ad account", type: "string" },
      campaign: { label: "Campaign", type: "string" },
      campaignStatus: { label: "Campaign status", type: "enum", values: ["ACTIVE", "PAUSED", "ARCHIVED", "REMOVED"] },
      objective: { label: "Objective", type: "string" },
      adGroup: { label: "Ad group", type: "string" },
      ad: { label: "Ad", type: "string" },
    },
    measures: {
      spend: { label: "Spend", format: "money" },
      impressions: { label: "Impressions", format: "number" },
      clicks: { label: "Clicks", format: "number" },
      conversions: { label: "Conversions", format: "number" },
      conversionValue: { label: "Conversion value", format: "money" },
      videoViews: { label: "Video views", format: "number" },
      ctr: { label: "CTR", format: "percent", derived: true },
      cpc: { label: "CPC", format: "money", derived: true, lowerIsBetter: true },
      cpm: { label: "CPM", format: "money", derived: true, lowerIsBetter: true },
      cpa: { label: "CPA", format: "money", derived: true, lowerIsBetter: true },
      roas: { label: "ROAS", format: "ratio", derived: true },
      conversionRate: { label: "Conversion rate", format: "percent", derived: true },
    },
  },
  leads: {
    key: "leads",
    label: "Leads",
    description: "Every lead that reached this workspace: from ad platforms, CRMs and forms. Spam and half-filled forms are left out.",
    dims: {
      date: { label: "Date received", type: "date" },
      platform: { label: "Platform", type: "platform" },
      leadSource: { label: "Lead source", type: "string" },
      campaign: { label: "Campaign", type: "string" },
      ad: { label: "Ad", type: "string" },
      form: { label: "Form", type: "string" },
      status: { label: "Stage", type: "enum", values: STATUS_VALUES },
      quality: { label: "Lead quality", type: "enum", values: ["VALID", "SUSPICIOUS"] },
      owner: { label: "Owner", type: "string" },
    },
    measures: {
      leads: { label: "Leads", format: "number" },
      contacted: { label: "Contacted", format: "number" },
      qualified: { label: "Qualified", format: "number" },
      won: { label: "Won", format: "number" },
      lost: { label: "Lost", format: "number" },
      wonValue: { label: "Won value", format: "money" },
      predictedValue: { label: "Predicted value", format: "money" },
      avgScore: { label: "Average score", format: "number" },
      medianMinutesToContact: { label: "Median minutes to first contact", format: "minutes", lowerIsBetter: true },
      contactRate: { label: "Contact rate", format: "percent", derived: true },
      qualifiedRate: { label: "Qualified rate", format: "percent", derived: true },
      winRate: { label: "Win rate", format: "percent", derived: true },
    },
  },
  lead_roi: {
    key: "lead_roi",
    label: "Lead ROI",
    description: "Ad spend next to the leads and revenue it brought, by day and campaign.",
    dims: {
      date: { label: "Date", type: "date" },
      platform: { label: "Platform", type: "platform" },
      campaign: { label: "Campaign", type: "string" },
    },
    measures: {
      spend: { label: "Spend", format: "money" },
      leads: { label: "Leads", format: "number" },
      qualified: { label: "Qualified", format: "number" },
      won: { label: "Won", format: "number" },
      revenue: { label: "Won revenue", format: "money" },
      cpl: { label: "Cost per lead", format: "money", derived: true, lowerIsBetter: true },
      costPerWon: { label: "Cost per won", format: "money", derived: true, lowerIsBetter: true },
      trueRoas: { label: "True ROAS", format: "ratio", derived: true },
      winRate: { label: "Win rate", format: "percent", derived: true },
    },
  },
};

export const GRAINS = ["day", "week", "month"] as const;
export type StudioGrain = (typeof GRAINS)[number];
