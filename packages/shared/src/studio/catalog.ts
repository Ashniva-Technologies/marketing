/**
 * What a dashboard can ask for: the data sources and, for each, the dimensions (what to group or filter by) and the
 * measures (what to add up). This is only the names and labels, so the web can build its pickers without a round trip;
 * the SQL for each lives in packages/core/src/studio/sources, and a test keeps the two in step.
 */
import { LEAD_STATUSES } from "../dto";
export const STUDIO_SOURCE_KEYS = ["ads", "leads", "lead_roi", "website", "calls", "offline_sales", "analytics", "search", "shopify", "imports"] as const;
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

const STATUS_VALUES: string[] = [...LEAD_STATUSES];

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
      salesStatus: { label: "Sales status", type: "string" },
      opsStatus: { label: "Operation status", type: "string" },
      marketingClass: { label: "Marketing class", type: "string" },
      lostReason: { label: "Lost reason", type: "string" },
      lostArea: { label: "Lost: responsible area", type: "string" },
      serviceStatus: { label: "Service status", type: "string" },
      paymentStatus: { label: "Payment status", type: "string" },
    },
    measures: {
      leads: { label: "Leads", format: "number" },
      genuineLeads: { label: "Genuine leads (no Invalid, Duplicate, Spam)", format: "number" },
      forwarded: { label: "Forwarded to operations", format: "number" },
      booked: { label: "Bookings confirmed", format: "number" },
      cancelledAfterBooking: { label: "Cancelled after booking", format: "number" },
      netBookings: { label: "Net bookings", format: "number" },
      deployed: { label: "Successful deployments", format: "number" },
      paid: { label: "Paid customers", format: "number" },
      lostWithoutReason: { label: "Lost without a reason", format: "number", lowerIsBetter: true },
      opsAlerts: { label: "Profile unavailable (alerts)", format: "number", lowerIsBetter: true },
      bookingValue: { label: "Net booking value", format: "money" },
      paidAmount: { label: "Gross payments received", format: "money" },
      refundedAmount: { label: "Refunds processed", format: "money", lowerIsBetter: true },
      netCollections: { label: "Net collections", format: "money" },
      daysToBooking: { label: "Average days to booking", format: "number", lowerIsBetter: true },
      daysToQualify: { label: "Average days to qualify", format: "number", lowerIsBetter: true },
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
      genuineRate: { label: "Genuine rate", format: "percent", derived: true },
      bookingRate: { label: "Booking rate (of genuine)", format: "percent", derived: true },
      cancellationRate: { label: "Cancellation rate", format: "percent", derived: true, lowerIsBetter: true },
      deploymentRate: { label: "Deployment rate", format: "percent", derived: true },
      paidRate: { label: "Paid rate", format: "percent", derived: true },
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
      genuineLeads: { label: "Genuine leads", format: "number" },
      qualified: { label: "Qualified", format: "number" },
      won: { label: "Won", format: "number" },
      revenue: { label: "Won revenue", format: "money" },
      cpl: { label: "Cost per lead", format: "money", derived: true, lowerIsBetter: true },
      costPerGenuineLead: { label: "Cost per genuine lead", format: "money", derived: true, lowerIsBetter: true },
      costPerWon: { label: "Cost per won", format: "money", derived: true, lowerIsBetter: true },
      trueRoas: { label: "True ROAS", format: "ratio", derived: true },
      winRate: { label: "Win rate", format: "percent", derived: true },
    },
  },
  website: {
    key: "website",
    label: "Website",
    description: "Visits to your tracked site: visitors, sessions, page views, form submissions and call or WhatsApp taps. Up to 180 days at a time.",
    dims: {
      date: { label: "Date", type: "date" },
      site: { label: "Site", type: "string" },
      channel: { label: "Channel", type: "enum", values: ["paid", "organic", "social", "email", "referral", "direct"] },
      utmSource: { label: "UTM source", type: "string" },
      utmMedium: { label: "UTM medium", type: "string" },
      campaign: { label: "UTM campaign", type: "string" },
      device: { label: "Device", type: "string" },
      page: { label: "Page", type: "string" },
    },
    measures: {
      visitors: { label: "Visitors", format: "number" },
      sessions: { label: "Sessions", format: "number" },
      pageviews: { label: "Page views", format: "number" },
      formSubmits: { label: "Form submissions", format: "number" },
      callTaps: { label: "Call and WhatsApp taps", format: "number" },
      pagesPerSession: { label: "Pages per session", format: "number", derived: true },
      formRate: { label: "Form rate (per session)", format: "percent", derived: true },
    },
  },
  calls: {
    key: "calls",
    label: "Calls",
    description: "Calls to your tracking numbers: answered, missed, how long, and how many were good leads.",
    dims: {
      date: { label: "Date", type: "date" },
      platform: { label: "Platform", type: "platform" },
      campaign: { label: "Campaign", type: "string" },
      source: { label: "Source", type: "string" },
      outcome: { label: "Outcome", type: "enum", values: ["answered", "missed", "busy", "failed", "ringing"] },
      intent: { label: "Intent (AI)", type: "string" },
    },
    measures: {
      calls: { label: "Calls", format: "number" },
      answered: { label: "Answered", format: "number" },
      missed: { label: "Missed", format: "number" },
      qualified: { label: "Qualified", format: "number" },
      minutes: { label: "Talk time (minutes)", format: "number" },
      answerRate: { label: "Answer rate", format: "percent", derived: true },
      qualifiedRate: { label: "Qualified rate", format: "percent", derived: true },
      avgMinutes: { label: "Average minutes per answered call", format: "number", derived: true },
    },
  },
  offline_sales: {
    key: "offline_sales",
    label: "Offline sales",
    description: "Sales from stores, phone and other places outside the web that you imported, and which ads they trace back to.",
    dims: {
      date: { label: "Date", type: "date" },
      channel: { label: "Channel", type: "string" },
      platform: { label: "Platform", type: "platform" },
      campaign: { label: "Campaign", type: "string" },
      location: { label: "Location", type: "string" },
      matchedBy: { label: "Matched by", type: "string" },
    },
    measures: {
      orders: { label: "Orders", format: "number" },
      revenue: { label: "Revenue", format: "money" },
      customers: { label: "Customers", format: "number" },
      newCustomers: { label: "First-time customers", format: "number" },
      avgOrder: { label: "Average order", format: "money", derived: true },
    },
  },
  analytics: {
    key: "analytics",
    label: "Google Analytics",
    description: "Sessions, users and key events from your Google Analytics 4 property, by channel. Revenue is in the property's own currency.",
    dims: {
      date: { label: "Date", type: "date" },
      channelGroup: { label: "Channel group", type: "string" },
      source: { label: "Source", type: "string" },
      medium: { label: "Medium", type: "string" },
      campaign: { label: "Campaign", type: "string" },
    },
    measures: {
      sessions: { label: "Sessions", format: "number" },
      totalUsers: { label: "Users (summed by day)", format: "number" },
      engagedSessions: { label: "Engaged sessions", format: "number" },
      keyEvents: { label: "Key events", format: "number" },
      revenue: { label: "Revenue (property currency)", format: "number" },
      engagementRate: { label: "Engagement rate", format: "percent", derived: true },
    },
  },
  search: {
    key: "search",
    label: "Search Console",
    description: "How you show up in Google Search. Group by query or by page, not both.",
    dims: {
      date: { label: "Date", type: "date" },
      query: { label: "Search query", type: "string" },
      page: { label: "Page", type: "string" },
    },
    measures: {
      clicks: { label: "Clicks", format: "number" },
      impressions: { label: "Impressions", format: "number" },
      ctr: { label: "CTR", format: "percent", derived: true },
      position: { label: "Average position", format: "number", lowerIsBetter: true },
    },
  },
  shopify: {
    key: "shopify",
    label: "Shopify orders",
    description: "Orders from your Shopify store, without test and cancelled orders, and where they came from.",
    dims: {
      date: { label: "Order date", type: "date" },
      store: { label: "Store", type: "string" },
      channel: { label: "Channel", type: "string" },
      platform: { label: "Platform", type: "platform" },
      utmSource: { label: "UTM source", type: "string" },
      utmCampaign: { label: "UTM campaign", type: "string" },
      financialStatus: { label: "Payment status", type: "string" },
    },
    measures: {
      orders: { label: "Orders", format: "number" },
      revenue: { label: "Revenue after refunds", format: "money" },
      refunds: { label: "Refunded", format: "money", lowerIsBetter: true },
      newCustomers: { label: "First orders", format: "number" },
      avgOrder: { label: "Average order", format: "money", derived: true },
    },
  },
  imports: {
    key: "imports",
    label: "Uploaded data",
    description: "Your own CSV files and Google Sheets. Filter by data set; the value columns follow the file's order.",
    dims: {
      date: { label: "Date", type: "date" },
      dataset: { label: "Data set", type: "string" },
      category: { label: "Category (1st text column)", type: "string" },
      subcategory: { label: "Sub-category (2nd text column)", type: "string" },
    },
    measures: {
      value1: { label: "Value 1", format: "number" },
      value2: { label: "Value 2", format: "number" },
      value3: { label: "Value 3", format: "number" },
      rowCount: { label: "Rows", format: "number" },
    },
  },
};

/** Parts of the date as fields of their own, e.g. which weekday brings the most leads. */
for (const source of Object.values(STUDIO_SOURCES)) {
  source.dims.weekday = { label: "Day of week", type: "string" };
  if (["leads", "website", "calls", "offline_sales", "shopify"].includes(source.key)) source.dims.hour = { label: "Hour of day", type: "string" };
}

export const GRAINS = ["day", "week", "month"] as const;
export type StudioGrain = (typeof GRAINS)[number];
