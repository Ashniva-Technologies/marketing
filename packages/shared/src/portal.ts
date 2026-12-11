/**
 * White-label client portal: an agency's clients sign in on the agency's own domain
 * (e.g. reports.agency.com) and see a dashboard the agency picks per workspace.
 */
import { z } from "zod";
import type { PlanId } from "./plans";

/** Dashboard cards an agency can show a workspace's clients. */
export const PORTAL_WIDGETS = [
  { key: "spend", label: "Ad spend", description: "Money spent on ads in the period." },
  { key: "leads", label: "Leads", description: "Leads received, with how many turned good or won." },
  { key: "cpl", label: "Cost per lead", description: "Ad spend divided by leads." },
  { key: "leadRoi", label: "Lead ROI", description: "Campaigns with their leads, won value and return on ad spend." },
  { key: "siteSummary", label: "Website summary", description: "Visitors, sources and top pages of the workspace's tracked websites." },
  { key: "siteReports", label: "Website reports", description: "The same website reports as a client share link: ads & leads, forms, returning visitors, problems." },
  { key: "leadFeedback", label: "Lead feedback", description: "Recent leads with name and contact hidden; the client marks each good or bad and can comment." },
] as const;

export type PortalWidget = (typeof PORTAL_WIDGETS)[number]["key"];
export const PORTAL_WIDGET_KEYS = PORTAL_WIDGETS.map((w) => w.key) as [PortalWidget, ...PortalWidget[]];
/** What a newly added workspace shows until the agency changes it. */
export const DEFAULT_PORTAL_WIDGETS: PortalWidget[] = ["spend", "leads", "cpl", "leadRoi", "siteSummary"];

/** Most custom domains one organization can add. */
export const MAX_PORTAL_DOMAINS = 5;
/** The DNS TXT record that proves an organization controls a portal domain. */
export const PORTAL_TXT_PREFIX = "_ashniva-portal";
export const PORTAL_TXT_VALUE_PREFIX = "ashniva-portal-verify=";
export const portalTxtName = (hostname: string) => `${PORTAL_TXT_PREFIX}.${hostname}`;
export const portalTxtValue = (token: string) => `${PORTAL_TXT_VALUE_PREFIX}${token}`;

/** "Powered by" can only be removed on the Agency plan (a trial keeps it). */
export const canHidePoweredBy = (plan: PlanId) => plan === "AGENCY";

/** Lower case, no scheme, path, port or trailing dot. Returns null for anything that isn't a plain host name. */
export function normalizeHostname(input: string): string | null {
  let h = input.trim().toLowerCase();
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  h = h.split(/[/?#]/)[0] ?? "";
  h = h.replace(/:\d+$/, "").replace(/\.$/, "");
  if (h.length < 4 || h.length > 253) return null;
  // Letters, digits and hyphens per label; at least two labels; no IP addresses.
  const labels = h.split(".");
  if (labels.length < 2) return null;
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return null;
  if (/^\d+$/.test(labels[labels.length - 1]!)) return null;
  return h;
}

/**
 * Whether `hostname` may be a portal domain: not the app's own host or a subdomain of it,
 * not localhost (development may use *.localhost when `allowLocal`).
 */
export function portalHostnameProblem(hostname: string, appHosts: string[], allowLocal = false): string | null {
  if (hostname === "localhost" || (!allowLocal && hostname.endsWith(".localhost"))) return "Use your own domain, for example reports.youragency.com.";
  for (const app of appHosts) {
    // localhost itself is handled above (development may use *.localhost names).
    if (!app || app === "localhost") continue;
    if (hostname === app || hostname.endsWith(`.${app}`)) return "That domain belongs to this app. Use a domain your agency owns.";
  }
  return null;
}

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #3b5bdb")
  .nullable();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || null);

export const portalSettingsSchema = z.object({
  enabled: z.boolean(),
  appName: optionalText(60),
  accentColor: hexColor,
  emailSenderName: optionalText(60).refine((v) => !v || !/[<>"\r\n]/.test(v), "Leave out < > \" and line breaks"),
  supportEmail: z.union([z.email("Enter a valid email address"), z.literal(""), z.null()]).transform((v) => v || null),
  supportUrl: z
    .union([z.url("Enter a full link starting with https://"), z.literal(""), z.null()])
    .transform((v) => v || null)
    .refine((v) => !v || /^https?:\/\//i.test(v), "Enter a full link starting with https://"),
  hidePoweredBy: z.boolean(),
  allowPassword: z.boolean(),
  allowMagicLink: z.boolean(),
});
export type PortalSettingsInput = z.input<typeof portalSettingsSchema>;

export const portalDomainSchema = z.object({ hostname: z.string().trim().min(1, "Enter a domain").max(253) });

export const portalWorkspaceSchema = z.object({
  enabled: z.boolean(),
  widgets: z.array(z.enum(PORTAL_WIDGET_KEYS)).max(PORTAL_WIDGETS.length),
});

export const portalLoginSchema = z.object({ email: z.email("Enter a valid email address").transform((v) => v.toLowerCase()), password: z.string().min(1, "Enter your password").max(200) });
export const portalMagicLinkSchema = z.object({ email: z.email("Enter a valid email address").transform((v) => v.toLowerCase()) });
export const portalMagicTokenSchema = z.object({ token: z.string().min(20).max(200) });

export const portalRangeQuery = z
  .object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .refine((v) => v.from <= v.to, { message: "Start must be before end", path: ["from"] });

export interface PortalDomainDTO {
  id: string;
  hostname: string;
  verified: boolean;
  verifiedAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  txtName: string;
  txtValue: string;
  /** Where the CNAME should point (the app's own host). */
  cnameTarget: string;
}

export interface PortalSettingsDTO {
  enabled: boolean;
  appName: string | null;
  faviconUrl: string | null;
  accentColor: string | null;
  emailSenderName: string | null;
  supportEmail: string | null;
  supportUrl: string | null;
  hidePoweredBy: boolean;
  allowPassword: boolean;
  allowMagicLink: boolean;
}

export interface PortalAdminDTO {
  settings: PortalSettingsDTO;
  /** Whether the plan includes the portal (white_label) and lets "Powered by" go. */
  available: boolean;
  canHidePoweredBy: boolean;
  branding: { name: string; color: string | null; logoUrl: string | null };
  domains: PortalDomainDTO[];
  workspaces: { id: string; name: string; enabled: boolean; widgets: PortalWidget[] }[];
  /** Members who sign in to the portal: anyone in the organization with access to an enabled workspace. */
  clients: { userId: string; name: string; email: string; role: string; workspaceIds: string[] }[];
}

/** Public branding of the portal on the current host. */
export interface PortalInfoDTO {
  appName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  color: string;
  accentColor: string | null;
  supportEmail: string | null;
  supportUrl: string | null;
  poweredBy: boolean;
  allowPassword: boolean;
  allowMagicLink: boolean;
}

export interface PortalMeDTO {
  user: { id: string; name: string; email: string };
  workspaces: { id: string; name: string; currency: string; timezone: string; widgets: PortalWidget[] }[];
}

export interface PortalSummaryDTO {
  from: string;
  to: string;
  currency: string;
  spend: number | null;
  leads: { total: number; qualified: number; won: number } | null;
  cpl: number | null;
  leadRoi: {
    revenue: number;
    roas: number | null;
    campaigns: { name: string; platform: string | null; spend: number; leads: number; won: number; revenue: number; costPerLead: number | null; roas: number | null }[];
  } | null;
}

export interface PortalSiteDTO {
  id: string;
  name: string;
  domain: string;
}
