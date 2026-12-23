import type { BuilderDraft, BuilderOptions, EntityStatus, Platform, PlatformBillingDTO, TargetingKind, TargetingSearchResult } from "@ashniva/shared";

export type { EntityStatus };

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scopes: string[];
}

export interface ExternalUser {
  id: string;
  name: string;
}

export interface ExternalAdAccount {
  externalId: string;
  name: string;
  currency: string;
  timezone: string | null;
  status: string;
  /** Platform-specific extras needed for later API calls (e.g. Google login-customer-id). */
  meta?: Record<string, unknown>;
}

export interface ExternalCampaign {
  externalId: string;
  name: string;
  status: EntityStatus;
  deliveryStatus: string | null;
  objective: string | null;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  startDate: string | null;
  endDate: string | null;
  updatedAt: Date | null;
  raw: Record<string, unknown>;
}

export interface ExternalAdGroup {
  externalId: string;
  campaignExternalId: string;
  name: string;
  status: EntityStatus;
  dailyBudget: number | null;
  bidStrategy: string | null;
  targeting: Record<string, unknown> | null;
  raw: Record<string, unknown>;
  /** Builder node key this ad group was created from */
  sourceKey?: string;
}

export interface ExternalAd {
  externalId: string;
  adGroupExternalId: string;
  campaignExternalId: string;
  name: string;
  status: EntityStatus;
  headline: string | null;
  body: string | null;
  thumbnailUrl: string | null;
  finalUrl: string | null;
  raw: Record<string, unknown>;
  /** Builder node key this ad was created from (an ad, or the ad group for asset-group platforms) */
  sourceKey?: string;
}

export interface AccountStructure {
  campaigns: ExternalCampaign[];
  adGroups: ExternalAdGroup[];
  ads: ExternalAd[];
  /** Non-fatal problems while creating (e.g. an extension the platform rejected). */
  warnings?: string[];
}

export type MetricLevel = "CAMPAIGN" | "AD_GROUP" | "AD";

/** One day's conversions of one named conversion action (Google Ads), summed over the whole account. */
export interface ExternalConversionDay {
  date: string;
  actionId: string;
  name: string;
  /** The platform's category for the action, e.g. PURCHASE, SUBMIT_LEAD_FORM */
  category: string;
  conversions: number;
  conversionValue: number;
}

export interface ExternalMetricRow {
  /** YYYY-MM-DD in the ad account's timezone */
  date: string;
  level: MetricLevel;
  /** External id of the campaign / ad group / ad */
  externalId: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  conversionValue: number;
  videoViews: number;
  /** People reached that day, where the platform reports it (Meta); used for frequency */
  reach?: number | null;
  /** Google Ads: clicks plus other interactions; null/absent where not reported */
  interactions?: number | null;
  /** Google Ads "All conv." */
  allConversions?: number | null;
  phoneCalls?: number | null;
  /** Meta: clicks on links, landing page views, purchases and leads on their own, post engagements */
  linkClicks?: number | null;
  landingPageViews?: number | null;
  purchases?: number | null;
  leads?: number | null;
  postEngagement?: number | null;
  /** Counters of platforms that keep them in a map (see PLATFORM_COUNTERS in shared) */
  extra?: Record<string, number> | null;
}

/** A customer's own API keys for a platform without a sign-in (field keys from CONNECT_CREDENTIALS). */
export type PlatformCredentials = Record<string, string>;

/** Credentials and account details passed to every API call. */
export interface ConnectorAuth {
  accessToken: string;
  /**
   * The connection's own API keys (Outbrain, The Trade Desk, Criteo, Apple, Taboola).
   * Absent only on the operator's own connections, which use the keys from config.
   */
  credentials?: PlatformCredentials | null;
}

export interface AccountRef {
  externalId: string;
  currency?: string;
  /** IANA timezone of the ad account, when known (report day boundaries). */
  timezone?: string | null;
  meta?: Record<string, unknown> | null;
}

export interface CampaignRef {
  externalId: string;
  raw?: Record<string, unknown> | null;
}

/** An ad or ad group on the platform (Google ads: "adGroupId~adId"). */
export interface EntityRef {
  externalId: string;
  raw?: Record<string, unknown> | null;
}

export interface LocationExclusions {
  level: "country" | "state" | "city";
  /** Place names as the leads give them, e.g. "Maharashtra", "Pune", "India" */
  names: string[];
}

/** JSON the connector needs to undo a location exclusion exactly; stored with the geo test. */
export type LocationRestoreState = Record<string, unknown>;

/** One playable/downloadable file of an ad creative (a single image or video, or one carousel card). */
export interface AdMediaItem {
  type: "IMAGE" | "VIDEO";
  /** Full-size image URL, or the video file URL. Short-lived on most platforms: fetch fresh, never store. */
  url: string | null;
  /** Poster frame for videos, or a smaller image for fallback. */
  posterUrl: string | null;
  title: string | null;
  description: string | null;
  link: string | null;
  durationSec: number | null;
  /** Page where the video can be watched when the platform will not hand over the file. */
  permalink: string | null;
}

export interface AdMedia {
  format: "IMAGE" | "VIDEO" | "CAROUSEL" | "UNKNOWN";
  headline: string | null;
  body: string | null;
  callToAction: string | null;
  link: string | null;
  items: AdMediaItem[];
}

/** A lead submitted through a platform's native form (Meta Instant Forms). */
export interface ExternalLead {
  externalId: string;
  createdTime: Date;
  /** "fb" or "ig" on Meta */
  source: string | null;
  isOrganic: boolean;
  pageId: string | null;
  formId: string | null;
  formName: string | null;
  externalAdId: string | null;
  externalAdGroupId: string | null;
  externalCampaignId: string | null;
  adName: string | null;
  adGroupName: string | null;
  campaignName: string | null;
  /** Every answer on the form: question key → values */
  fields: Record<string, string[]>;
}

/** One server-side conversion, ready to send: contact details already hashed. */
export interface ConversionPayload {
  event_name: string;
  /** Unix seconds */
  event_time: number;
  /** The platform deduplicates on this */
  event_id: string;
  /** "website": an action seen on the tracked site, sent server-side (deduplicated with the browser pixel on event_id) */
  /** "business_messaging": a click-to-WhatsApp chat (Conversions API for business messaging; needs messaging_channel) */
  /** "physical_store": a store / POS / offline sale (offline sales import); Meta takes these up to 62 days old, Google gets eventSource IN_STORE */
  action_source: "system_generated" | "website" | "business_messaging" | "physical_store";
  /** Business messaging only: the channel the chat happened on */
  messaging_channel?: "whatsapp";
  /** Website events: the page the action happened on */
  event_source_url?: string;
  /** Google: the click id the lead came in with */
  gclid?: string;
  /**
   * Google only: restate the value of the conversion uploaded earlier under this order id (its event_id) instead
   * of uploading a new one. Data Manager API: the same transactionId again (an adjustment); legacy Google Ads API:
   * a RESTATEMENT conversion adjustment.
   */
  adjust_order_id?: string;
  /**
   * Google only, with adjust_order_id: take the conversion back (a predicted value for a lead that was then lost).
   * Legacy Google Ads API: a RETRACTION adjustment (value and count go to 0). The Data Manager API has no retractions,
   * so there it is a restatement of the value to 0 (custom_data.value = 0); the conversion still counts once.
   */
  retract?: boolean;
  user_data: {
    lead_id?: string;
    em?: string[];
    ph?: string[];
    fbc?: string;
    /** Website events: the browser's _fbp cookie, its IP address and user agent (Meta needs these two unhashed) */
    fbp?: string;
    client_ip_address?: string;
    client_user_agent?: string;
    /** SHA-256 of the site's visitor id */
    external_id?: string[];
    /** Business messaging: the click-to-WhatsApp ad click id and the WhatsApp Business Account the chat was on */
    ctwa_clid?: string;
    whatsapp_business_account_id?: string;
  };
  /**
   * order_id: Meta's de-duplication key for offline (physical_store) events. For Google, a physical_store event without a
   * gclid is matched on user_data.em / user_data.ph, which then hold Google-normalised hashes (SHA-256 of the email in
   * Google's form and of "+" with the full number), not Meta's.
   */
  custom_data: { event_source?: "crm"; lead_event_source?: string; value?: number; currency?: string; order_id?: string };
}

/** One person in a customer list: lowercase hex SHA-256 of the normalised email and/or phone. */
export interface AudienceMember {
  email?: string | null;
  phone?: string | null;
}

export interface AudienceUploadResult {
  /** People the platform took in (matching happens later, on its side) */
  received: number;
  response: Record<string, unknown>;
}

/**
 * Google only: which API takes an offline-conversion or Customer Match upload, and what the business confirmed.
 * Other platforms ignore it.
 */
export interface UploadOptions {
  /** DATA_MANAGER (the default) or the legacy GOOGLE_ADS API uploads, for allowlisted Cloud projects only */
  api?: "DATA_MANAGER" | "GOOGLE_ADS";
  /** The business confirmed these people consented to ad user data and ad personalization: sent as granted. Otherwise no consent is claimed. */
  consentGranted?: boolean;
}

/** Extra permissions a sign-in can ask for, on top of the platform's usual ones (Google: "data_manager"). */
export type OAuthFeature = "data_manager";

/**
 * Google Data Manager API: how an accepted request ended up, read with requestStatus:retrieve. Google processes
 * requests asynchronously, so records can still be rejected after the ingest call answered 200.
 * https://developers.google.com/data-manager/api/devguides/diagnostics
 */
export type DataManagerRequestState = "PROCESSING" | "SUCCESS" | "FAILED" | "PARTIAL_SUCCESS" | "UNKNOWN" | "NOT_FOUND";

export interface DataManagerRequestStatus {
  /**
   * Over all destinations of the request: PROCESSING while any still is, SUCCESS/FAILED when all agree, else
   * PARTIAL_SUCCESS. NOT_FOUND: Google doesn't know the request id (never accepted, or past its retention).
   */
  state: DataManagerRequestState;
  /** Records in the request (successful and failed), when Google reports it */
  recordCount: number | null;
  /** Records Google rejected */
  failedCount: number;
  /** Why, most records first (a record can be listed under several reasons) */
  errors: { reason: string; recordCount: number }[];
  /** Parts of records Google ignored without rejecting them */
  warnings: { reason: string; recordCount: number }[];
  /**
   * The rejected records by 0-based position in the request's events / audienceMembers list (recordIndices), each
   * with the first reason Google gave. Null (or absent) when Google gave counts without the indices.
   */
  rejectedRecords?: { index: number; reason: string }[] | null;
}

export interface ConversionResult {
  received: number;
  /** The platform's reply, kept for the event log */
  response: Record<string, unknown>;
}

export interface AdPlatformConnector {
  readonly platform: Platform;
  /** False when the platform's app credentials are missing from the environment. */
  isConfigured(): boolean;

  getAuthUrl(params: { state: string; redirectUri: string; features?: OAuthFeature[] }): string;
  /**
   * OAuth 1.0a platforms (X): gets a request token and the consent URL. The callback
   * brings back `oauth_token` and `oauth_verifier` but no state, so the caller keeps
   * the state and the request token secret until then and passes the secret to exchangeCode.
   */
  startOAuth1?(params: { redirectUri: string }): Promise<{ url: string; requestToken: string; requestSecret: string }>;
  /**
   * `query` is the full callback query string, for platforms that sign it (Shopify's hmac).
   * OAuth 1.0a: `code` is the oauth_verifier and `requestSecret` the secret from startOAuth1.
   */
  exchangeCode(params: { code: string; redirectUri: string; state?: string; query?: Record<string, unknown>; requestSecret?: string }): Promise<OAuthTokens>;
  /**
   * Returns null when the platform does not support refresh (e.g. Meta long-lived tokens).
   * Client-credential platforms get the connection's own keys, when it has them.
   */
  refreshTokens(refreshToken: string, credentials?: PlatformCredentials | null): Promise<OAuthTokens | null>;

  /**
   * Platforms without a user sign-in: the first tokens from a customer's own API keys.
   * Throws INVALID_REQUEST for missing fields, or the platform's own error for wrong keys.
   */
  connectWithCredentials?(credentials: PlatformCredentials): Promise<OAuthTokens>;

  /**
   * Withdraws our app's access to the user's account (optional: platforms
   * without a revoke endpoint just have their tokens deleted on our side).
   * Pass the refresh token when there is one; it revokes the whole grant.
   */
  revokeAccess?(token: string): Promise<void>;

  getUser(auth: ConnectorAuth): Promise<ExternalUser>;
  listAdAccounts(auth: ConnectorAuth): Promise<ExternalAdAccount[]>;
  fetchStructure(auth: ConnectorAuth, account: AccountRef): Promise<AccountStructure>;
  fetchMetrics(
    auth: ConnectorAuth,
    account: AccountRef,
    range: { from: string; to: string },
  ): Promise<ExternalMetricRow[]>;

  /** Optional: daily conversions per named conversion action, for the Overview's per-action and per-category cards. */
  fetchConversionActions?(auth: ConnectorAuth, account: AccountRef, range: { from: string; to: string }): Promise<ExternalConversionDay[]>;
  /** Optional: ratios the platform only gives for a whole date range (impression share), keyed by metric name. */
  fetchRangeMetrics?(auth: ConnectorAuth, account: AccountRef, range: { from: string; to: string }): Promise<Record<string, number | null>>;

  setCampaignStatus(
    auth: ConnectorAuth,
    account: AccountRef,
    campaign: CampaignRef,
    status: "ACTIVE" | "PAUSED",
  ): Promise<void>;
  setCampaignDailyBudget(
    auth: ConnectorAuth,
    account: AccountRef & { currency: string },
    campaign: CampaignRef,
    amount: number,
  ): Promise<void>;
  /**
   * Pauses or resumes one ad / one ad group (ad set). Optional: when a platform lacks it,
   * the caller tells the person to do it in the platform's own ads manager.
   */
  setAdStatus?(auth: ConnectorAuth, account: AccountRef, ad: EntityRef, status: "ACTIVE" | "PAUSED"): Promise<void>;
  setAdGroupStatus?(auth: ConnectorAuth, account: AccountRef, adGroup: EntityRef, status: "ACTIVE" | "PAUSED"): Promise<void>;

  /**
   * Geo holdout tests: keeps a campaign from serving in these places (countries, states or cities by name)
   * and returns what is needed to undo it exactly (the original targeting, the criteria it added), which the
   * caller stores. With null, undoes it using that saved `restore` state. Throws UNSUPPORTED, with the reason,
   * for campaigns whose type can't exclude places; the caller then falls back to manual steps.
   * Optional: platforms without it get manual steps.
   */
  setCampaignLocationExclusions?(
    auth: ConnectorAuth,
    account: AccountRef,
    campaign: CampaignRef,
    exclusions: LocationExclusions | null,
    restore?: LocationRestoreState | null,
  ): Promise<LocationRestoreState | void>;

  /** Fresh creative media for one ad (image/video files, carousel cards), for in-app viewing and download. */
  fetchAdMedia?(auth: ConnectorAuth, account: AccountRef, ad: { externalId: string }): Promise<AdMedia>;

  /** Leads submitted after `since` (all of them when null), across every form this login can read. */
  fetchLeads?(auth: ConnectorAuth, params: { since: Date | null }): Promise<ExternalLead[]>;

  /** Server-side conversion events (Conversions API). Optional: platforms that accept them. */
  sendConversions?(auth: ConnectorAuth, datasetId: string, events: ConversionPayload[], testEventCode?: string | null, options?: UploadOptions): Promise<ConversionResult>;

  /** Datasets (pixels) of an ad account that can receive conversions. */
  listDatasets?(auth: ConnectorAuth, account: AccountRef): Promise<{ id: string; name: string }[]>;

  /** Ad audiences from a customer list (Meta Custom Audience, Google Customer Match). Returns the platform's list id. */
  createCustomerAudience?(auth: ConnectorAuth, account: AccountRef, input: { name: string; description?: string }): Promise<{ id: string }>;
  /** Adds people to a customer list. Members carry SHA-256 hashes already normalised the platform's way. */
  addAudienceMembers?(auth: ConnectorAuth, account: AccountRef, audienceId: string, members: AudienceMember[], options?: UploadOptions): Promise<AudienceUploadResult>;
  /** Removes people from a customer list (same hashes as when they were added). */
  removeAudienceMembers?(auth: ConnectorAuth, account: AccountRef, audienceId: string, members: AudienceMember[], options?: UploadOptions): Promise<AudienceUploadResult>;
  /** Google Data Manager API: how a request accepted earlier (its requestId) was processed. */
  retrieveRequestStatus?(auth: ConnectorAuth, requestId: string): Promise<DataManagerRequestStatus>;

  /**
   * Account billing as the platform reports it: its own spending limit, what is owed, and
   * whether a payment problem stops the ads. Optional: platforms whose API has no billing.
   */
  getBilling?(auth: ConnectorAuth, account: AccountRef & { currency: string }): Promise<AccountBilling>;

  /**
   * Sets (amount, in the account currency) or removes (null) the platform's account-level
   * spending limit. Throws UNSUPPORTED when this account can't have one (e.g. Google
   * accounts paid by card have no account budget).
   */
  setSpendLimit?(auth: ConnectorAuth, account: AccountRef & { currency: string }, amount: number | null): Promise<void>;

  // ── Campaign creation (optional: only platforms supported by the builder) ──

  /** Pages, pixels and similar account assets the builder needs to offer. */
  getBuilderOptions?(auth: ConnectorAuth, account: AccountRef): Promise<BuilderOptions>;

  /** Typeahead for locations, interests, job titles… */
  searchTargeting?(auth: ConnectorAuth, account: AccountRef, kind: TargetingKind, query: string): Promise<TargetingSearchResult[]>;

  /**
   * Creates the whole campaign → ad groups → ads tree from a builder draft and
   * returns what was created, in the same shape as a structure sync. Each ad
   * group and ad carries the draft node key it came from (`sourceKey`).
   */
  createCampaign?(
    auth: ConnectorAuth,
    account: AccountRef & { currency: string; timezone?: string | null },
    draft: BuilderDraft,
    assets: Map<string, BuilderAsset>,
  ): Promise<AccountStructure>;
}

/** See PlatformBillingDTO in @ashniva/shared; amounts in the account currency. */
export type AccountBilling = Omit<PlatformBillingDTO, "fetchedAt">;

/** A creative-library file handed to createCampaign. */
export interface BuilderAsset {
  creativeId: string;
  type: "IMAGE" | "VIDEO";
  filename: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  /** Loads file bytes on demand (skipped when a cached platform reference exists). */
  load: () => Promise<Buffer>;
  /** Previously uploaded reference for this ad account, e.g. a Meta image hash. */
  cachedRef?: string;
  /** Called with the platform reference after a fresh upload so it can be cached. */
  onUploaded?: (ref: string) => Promise<void>;
}
