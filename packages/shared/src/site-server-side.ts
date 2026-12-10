/**
 * Server-side and first-party tracking for a tracked site: a path on the site's own domain that proxies to the
 * collector, a secret the site's backend sends events with, website events forwarded to Meta, and the filters
 * that keep bots, referrer spam and the team's own visits out of the reports.
 */
import { z } from "zod";

/** Where the site's proxy forwards to, under the app's /api. Only these paths need proxying. */
export const SITE_PROXY_PATHS = ["a.js", "r.js", "collect"] as const;
export const SITE_SERVER_EVENTS_MAX = 50;
export const SITE_FILTER_LIST_MAX = 50;
/** Name of the first-party cookie (on the site's own domain) holding the visitor id. */
export const SITE_VISITOR_COOKIE = "_ash_vid";

const ipv4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}(\/([12]?\d|3[0-2]))?$/;
const ipv6 = /^[0-9a-f:]{2,39}(\/(\d|[1-9]\d|1[01]\d|12[0-8]))?$/i;
/** An IP address or CIDR range, or "cloudflare" for Cloudflare's published ranges. */
export const ipRuleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => v === "cloudflare" || ipv4.test(v) || (v.includes(":") && ipv6.test(v)), "Enter an IP address or range, like 203.0.113.7 or 203.0.113.0/24.");

export const referrerRuleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, ""))
  .refine((v) => /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(v), "Enter a site's address, like spam-site.com");

export const firstPartyPathSchema = z
  .string()
  .trim()
  .regex(/^\/[A-Za-z0-9_-]{1,30}$/, "Use one short path segment, like /_a");

export const updateSiteServerSideSchema = z.object({
  metaWebsiteEvents: z.boolean().optional(),
  firstPartyPath: firstPartyPathSchema.nullable().optional(),
  trustedProxies: z.array(ipRuleSchema).max(SITE_FILTER_LIST_MAX).optional(),
  excludedReferrers: z.array(referrerRuleSchema).max(SITE_FILTER_LIST_MAX).optional(),
  excludedIps: z.array(ipRuleSchema.refine((v) => v !== "cloudflare", "Enter an IP address or range.")).max(SITE_FILTER_LIST_MAX).optional(),
});
export type UpdateSiteServerSideInput = z.infer<typeof updateSiteServerSideSchema>;

export interface SiteServerSideDTO {
  secretReady: boolean;
  metaWebsiteEvents: boolean;
  /** Whether the workspace has a Meta destination switched on in Conversions API */
  metaDestinationEnabled: boolean;
  firstPartyPath: string | null;
  trustedProxies: string[];
  excludedReferrers: string[];
  excludedIps: string[];
  /** Website events queued or sent to Meta in the last 7 days */
  metaEvents7d: number;
}

export interface SiteFilteredDTO {
  bots: number;
  spam: number;
  excluded: number;
  total: number;
}

const text = (max: number) => z.string().max(max).optional().nullable();

/** One event the site's own backend sends to POST /api/collect/server. */
export const siteServerEventSchema = z.object({
  /** pageview; event (any name); or the shortcuts lead and purchase */
  type: z.enum(["pageview", "event", "lead", "purchase"]),
  name: text(80),
  /** The _ash_vid cookie (first-party mode) or the id the script keeps; made from the IP and browser when missing */
  visitorId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/).optional().nullable(),
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/).optional().nullable(),
  url: z.string().url().max(1000),
  referrer: text(500),
  title: text(200),
  ip: z.string().max(60).optional().nullable(),
  userAgent: text(500),
  email: text(160),
  phone: text(40),
  value: z.number().min(0).max(1e10).optional().nullable(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).optional().nullable(),
  /** Shared with the browser pixel so Meta counts the event once */
  eventId: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/).optional().nullable(),
  fbp: text(120),
  fbc: text(300),
  /** When it happened: ISO time or unix seconds; defaults to now. At most 7 days old. */
  time: z.union([z.string().datetime({ offset: true }), z.number().int().positive()]).optional().nullable(),
  props: z.record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional(),
});
export type SiteServerEvent = z.infer<typeof siteServerEventSchema>;
export const siteServerBodySchema = z.object({ events: z.array(siteServerEventSchema).min(1).max(SITE_SERVER_EVENTS_MAX) });
