/**
 * Speed to lead, fake / spam lead checks and the WhatsApp inbox: settings, the pure checks both the API and the
 * app use, and the shapes the API returns.
 */
import { z } from "zod";
import type { LeadStatus } from "./dto";

// ───────── Fake / spam lead detection ─────────

export const LEAD_QUALITIES = ["VALID", "SUSPICIOUS", "SPAM"] as const;
export type LeadQuality = (typeof LEAD_QUALITIES)[number];
export const LEAD_QUALITY_LABELS: Record<LeadQuality, string> = { VALID: "Valid", SUSPICIOUS: "Suspicious", SPAM: "Spam" };
/** Score (0-100) from which a lead is Suspicious, and from which it is Spam. */
export const SUSPICIOUS_FROM = 25;
export const SPAM_FROM = 60;

/** Throwaway inbox services. Kept short on purpose: the common ones people use to dodge a follow-up. */
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "sharklasers.com", "grr.la", "10minutemail.com",
  "10minutemail.net", "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net", "tempmailo.com", "tempr.email", "throwawaymail.com",
  "yopmail.com", "yopmail.net", "yopmail.fr", "getnada.com", "nada.email", "dispostable.com", "maildrop.cc", "mailnesia.com", "trashmail.com",
  "trashmail.de", "fakeinbox.com", "mintemail.com", "mohmal.com", "emailondeck.com", "spamgourmet.com", "mytemp.email", "moakt.com",
  "burnermail.io", "inboxkitten.com", "mailcatch.com", "tempinbox.com", "discard.email", "spambox.us", "getairmail.com", "fakemail.net",
  "emailfake.com", "33mail.com", "mail.tm", "tmail.ws", "tmpmail.org", "tmpmail.net", "minuteinbox.com", "mailpoof.com", "byom.de",
  "harakirimail.com", "anonbox.net", "jetable.org", "mail-temp.com", "emltmp.com", "linshiyouxiang.net", "spam4.me", "boun.cr",
]);

/** Values people type to get past a form. Compared lower case, trimmed. */
const TEST_WORDS = new Set(["test", "testing", "tester", "test test", "asdf", "asd", "qwerty", "abc", "abcd", "xyz", "na", "n/a", "none", "null", "undefined", "fake", "sample", "demo", "dummy", "no name", "aaa", "xxx", "hello", "hi"]);
const TEST_EMAIL_LOCALS = /^(test\d*|testing|asdf+|qwerty|abc|abcd|xyz|fake|dummy|sample|demo|no-?reply|none|null|aaa+|xxx+)$/;
const TEST_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.net", "test.com", "test.in", "abc.com", "xyz.com", "email.com", "domain.com", "mail.test", "asdf.com"]);

const EMAIL_RE = /^[^\s@]{1,64}@([a-z0-9-]+\.)+[a-z]{2,24}$/i;

export interface EmailCheck {
  valid: boolean;
  disposable: boolean;
  test: boolean;
}

export function checkEmail(raw: string | null | undefined): EmailCheck | null {
  const v = raw?.trim().toLowerCase();
  if (!v) return null;
  if (!EMAIL_RE.test(v) || v.includes("..")) return { valid: false, disposable: false, test: false };
  const [local, domain] = v.split("@") as [string, string];
  return { valid: true, disposable: DISPOSABLE_EMAIL_DOMAINS.has(domain) || [...DISPOSABLE_EMAIL_DOMAINS].some((d) => domain.endsWith(`.${d}`)), test: TEST_EMAIL_LOCALS.test(local) || TEST_EMAIL_DOMAINS.has(domain) };
}

export interface PhoneCheck {
  valid: boolean;
  /** Digits with the country code, when the number could be read */
  digits: string | null;
  /** The number's country calling code, when known */
  callingCode: string | null;
  test: boolean;
  reason: string | null;
}

/** National number lengths for the calling codes leads most often come from. Others only get the generic 8-15 digit check. */
const NATIONAL: Record<string, { len: number[]; first?: RegExp }> = {
  "91": { len: [10], first: /^[6-9]/ },
  "1": { len: [10], first: /^[2-9]/ },
  "44": { len: [10], first: /^[1-9]/ },
  "971": { len: [8, 9] },
  "966": { len: [9] },
  "65": { len: [8], first: /^[3689]/ },
  "61": { len: [9] },
  "92": { len: [10] },
  "880": { len: [10] },
  "977": { len: [10] },
  "94": { len: [9] },
};
const CODES = Object.keys(NATIONAL).sort((a, b) => b.length - a.length);

/**
 * All one digit, or a rising run like 1234567890: what people type to skip a phone field. (9876543210 is left
 * alone: it looks like a run but is a well-formed mobile number.)
 */
export function isTestNumber(national: string) {
  if (/^(\d)\1+$/.test(national)) return true;
  return national.length >= 8 && "01234567890123456789".includes(national);
}

/**
 * A small phone validator (no libphonenumber in this repo): reads the country code the way Meta matching does
 * (metaPhoneDigits), then checks the national number's length and first digit for common countries.
 */
export function checkPhone(raw: string | null | undefined, defaultCode: string | null): PhoneCheck | null {
  const t = raw?.trim();
  if (!t) return null;
  if (/[a-z]/i.test(t.replace(/\s*(ext|x)\.?\s*\d+$/i, ""))) return { valid: false, digits: null, callingCode: null, test: false, reason: "The phone number has letters in it" };
  let d = t.replace(/\D/g, "");
  const international = t.startsWith("+") || d.startsWith("00");
  if (d.startsWith("00")) d = d.slice(2);
  if (!international) {
    d = d.replace(/^0+/, "");
    if (defaultCode && !(d.length > (NATIONAL[defaultCode]?.len.at(-1) ?? 10) && d.startsWith(defaultCode))) d = `${defaultCode}${d}`;
  }
  if (d.length < 8 || d.length > 15) return { valid: false, digits: null, callingCode: null, test: false, reason: "The phone number is too short or too long" };
  const code = CODES.find((c) => d.startsWith(c)) ?? null;
  const national = code ? d.slice(code.length) : d.slice(-10);
  const test = isTestNumber(national);
  if (code) {
    const rule = NATIONAL[code]!;
    if (!rule.len.includes(national.length)) return { valid: false, digits: d, callingCode: code, test, reason: `A +${code} number has ${rule.len.join(" or ")} digits after the country code` };
    if (rule.first && !rule.first.test(national)) return { valid: false, digits: d, callingCode: code, test, reason: `That isn't a valid +${code} mobile or landline number` };
  }
  return { valid: true, digits: d, callingCode: code, test, reason: null };
}

/** A name that looks typed at random: keyboard runs, no vowels, one letter repeated, digits or symbols only. */
export function isGibberishName(raw: string | null | undefined): boolean {
  const v = raw?.trim().toLowerCase();
  if (!v) return false;
  // Names in other scripts (Devanagari, Arabic, ...) aren't judged.
  if (/[^\u0000-ɏ\s.'-]/.test(v)) return false;
  const letters = v.replace(/[^a-z]/g, "");
  if (letters.length === 0) return true;
  if (/\d{3,}/.test(v)) return true;
  if (/(.)\1{3,}/.test(letters)) return true;
  for (const row of ["qwertyuiop", "asdfghjkl", "zxcvbnm"]) for (let i = 0; i + 4 <= row.length; i++) if (letters.includes(row.slice(i, i + 4))) return true;
  return v.split(/[\s.'-]+/).some((w) => w.length >= 6 && !/[aeiouy]/.test(w)) || (letters.length >= 5 && !/[aeiouy]/.test(letters));
}

export const isTestValue = (raw: string | null | undefined) => !!raw && TEST_WORDS.has(raw.trim().toLowerCase());

/** The form's answer to a consent question about WhatsApp or messages: true, false, or null when there is none. */
export function messagingConsentOf(fields: Record<string, string[]> | null | undefined): boolean | null {
  if (!fields) return null;
  const key = Object.keys(fields).find((k) => /whats\s*app|wa_?opt|opt[\s_-]?in|consent|marketing/i.test(k));
  if (!key) return null;
  const v = (fields[key]?.[0] ?? "").trim().toLowerCase();
  if (!v) return false;
  return /^(yes|y|true|1|on|agree|agreed|accept|accepted|checked|haan|ha|i agree.*|yes.*)$/.test(v);
}

/** Country of a form answer, as a calling code when it's one we know ("India", "IN", "+91"). */
const COUNTRY_CODES: Record<string, string> = { india: "91", in: "91", "united states": "1", usa: "1", us: "1", canada: "1", "united kingdom": "44", uk: "44", gb: "44", uae: "971", "united arab emirates": "971", ae: "971", "saudi arabia": "966", sa: "966", singapore: "65", sg: "65", australia: "61", au: "61", pakistan: "92", bangladesh: "880", nepal: "977", "sri lanka": "94" };
export function formCountryCode(fields: Record<string, string[]> | null | undefined): string | null {
  if (!fields) return null;
  const key = Object.keys(fields).find((k) => /^country(_name|_code)?$/i.test(k.trim()));
  const v = key ? fields[key]?.[0]?.trim().toLowerCase().replace(/^\+/, "") : null;
  if (!v) return null;
  return COUNTRY_CODES[v] ?? (/^\d{1,3}$/.test(v) ? v : null);
}

export interface QualityInput {
  name: string | null;
  email: string | null;
  phone: string | null;
  fields: Record<string, string[]>;
  /** Set when the person proved the number with a one-time code */
  verifiedPhoneAt?: Date | string | null;
}

export interface QualityContext {
  /** The workspace's calling code, from its time zone */
  defaultCode: string | null;
  /** Other leads in the window with the same phone, email or IP */
  repeats?: { phone: number; email: number; ip: number };
  repeatWindowHours?: number;
  /** Why the matched site visit looked automated, if it did */
  botSignal?: string | null;
}

export interface QualityVerdict {
  quality: LeadQuality;
  score: number;
  reasons: string[];
}

/** Scores a lead 0-100 on how likely it is fake or spam, with the reasons. Pure; the caller looks up repeats and bot signals. */
export function scoreLeadQuality(lead: QualityInput, ctx: QualityContext): QualityVerdict {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };
  const verified = !!lead.verifiedPhoneAt;

  const email = checkEmail(lead.email);
  if (email && !email.valid) add(35, "Email address isn't valid");
  else if (email?.disposable) add(50, `Disposable email address (${lead.email!.trim().toLowerCase().split("@")[1]})`);
  else if (email?.test) add(40, "Email looks like a test value");

  const phone = checkPhone(lead.phone, ctx.defaultCode);
  if (!verified && phone) {
    if (phone.test) add(50, "Phone number looks made up (repeated or running digits)");
    else if (!phone.valid) add(35, phone.reason ?? "Phone number isn't valid");
  }
  if (!email && !phone) add(30, "No email or phone to follow up on");

  if (isTestValue(lead.name)) add(45, "Name is a test value");
  else if (isGibberishName(lead.name)) add(30, "Name looks like random typing");

  const r = ctx.repeats;
  const hours = ctx.repeatWindowHours ?? 24;
  if (r) {
    const same = Math.max(r.phone, r.email);
    if (same >= 3) add(45, `Sent ${same + 1} times in ${hours} hours`);
    else if (same >= 1) add(15, `Sent ${same + 1} times in ${hours} hours`);
    if (r.ip >= 5) add(40, `${r.ip + 1} leads from one IP address in ${hours} hours`);
    else if (r.ip >= 3) add(15, `${r.ip + 1} leads from one IP address in ${hours} hours`);
  }

  if (ctx.botSignal) add(40, ctx.botSignal);

  if (phone?.valid && phone.callingCode && ctx.defaultCode && phone.callingCode !== ctx.defaultCode) add(15, `Phone is a +${phone.callingCode} number; this workspace is in +${ctx.defaultCode}`);
  const formCountry = formCountryCode(lead.fields);
  if (formCountry && phone?.valid && phone.callingCode && formCountry !== phone.callingCode) add(15, `Country on the form (+${formCountry}) doesn't match the phone (+${phone.callingCode})`);

  if (verified) reasons.push("Phone verified with a one-time code");
  score = Math.min(100, Math.max(0, verified ? score - 40 : score));
  const quality: LeadQuality = score >= SPAM_FROM ? "SPAM" : score >= SUSPICIOUS_FROM ? "SUSPICIOUS" : "VALID";
  return { quality, score, reasons };
}

// ───────── Routing ─────────

export const ROUTING_FIELDS = ["platform", "campaign", "source", "region", "form", "field"] as const;
export type RoutingField = (typeof ROUTING_FIELDS)[number];
export const ROUTING_FIELD_LABELS: Record<RoutingField, string> = {
  platform: "Platform",
  campaign: "Campaign",
  source: "Source",
  region: "Region (city, state, country, pincode)",
  form: "Form",
  field: "Form answer",
};

export const routingConditionSchema = z.object({
  field: z.enum(ROUTING_FIELDS),
  /** For "field": the question key on the form */
  key: z.string().trim().max(100).optional(),
  op: z.enum(["equals", "contains"]).default("contains"),
  value: z.string().trim().min(1, "Enter a value to match.").max(200),
}).refine((c) => c.field !== "field" || !!c.key, { message: "Name the form question to match.", path: ["key"] });
export type RoutingCondition = z.infer<typeof routingConditionSchema>;

export interface RoutableLead {
  platform: string | null;
  campaignId: string | null;
  campaignName: string | null;
  source: string | null;
  formId: string | null;
  formName: string | null;
  fields: Record<string, string[]>;
}

const REGION_KEY = /city|state|region|province|country|pin\s*code|pincode|zip|postal|location|district|area/i;

/** True when the lead meets every condition (no conditions = every lead). */
export function leadMatchesRouting(lead: RoutableLead, conditions: RoutingCondition[]): boolean {
  return conditions.every((c) => {
    const want = c.value.trim().toLowerCase();
    const test = (v: string | null | undefined) => {
      const have = v?.trim().toLowerCase();
      if (!have) return false;
      return c.op === "equals" ? have === want : have.includes(want);
    };
    switch (c.field) {
      case "platform":
        return test(lead.platform ?? "CRM");
      case "campaign":
        return test(lead.campaignName) || test(lead.campaignId);
      case "source":
        return test(lead.source);
      case "form":
        return test(lead.formName) || test(lead.formId);
      case "region":
        return Object.entries(lead.fields).some(([k, vs]) => REGION_KEY.test(k) && vs.some(test));
      case "field": {
        const key = c.key!.trim().toLowerCase();
        return Object.entries(lead.fields).some(([k, vs]) => k.trim().toLowerCase() === key && vs.some(test));
      }
    }
  });
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const workingHoursSchema = z
  .object({
    days: z.array(z.number().int().min(1).max(7)).min(1, "Pick at least one day.").max(7),
    start: z.string().regex(HHMM, "Use a time like 09:00."),
    end: z.string().regex(HHMM, "Use a time like 18:00."),
  })
  .refine((h) => h.start !== h.end, { message: "Start and end can't be the same.", path: ["end"] });
export type WorkingHours = z.infer<typeof workingHoursSchema>;

/** Whether `at` falls in the hours, in time zone `tz`. An end before the start runs past midnight. */
export function inWorkingHours(hours: WorkingHours | null | undefined, at: Date, tz: string): boolean {
  if (!hours) return true;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]),
  );
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday!) + 1;
  const now = `${p.hour}:${p.minute}`;
  if (hours.start < hours.end) return hours.days.includes(day) && now >= hours.start && now < hours.end;
  // Overnight: the part after midnight belongs to the day before.
  const yesterday = day === 1 ? 7 : day - 1;
  return (hours.days.includes(day) && now >= hours.start) || (hours.days.includes(yesterday) && now < hours.end);
}

// ───────── Settings ─────────

export const WHATSAPP_TEMPLATE_RE = /^[a-z0-9_]{1,512}$/;
export const WHATSAPP_LANGUAGE_RE = /^[a-z]{2,3}(_[A-Za-z]{2})?$/;

export const leadSettingsSchema = z
  .object({
    routingEnabled: z.boolean(),
    slaEnabled: z.boolean(),
    slaMinutes: z
      .array(z.number().int().min(1, "Use at least 1 minute.").max(10_080, "Use at most 7 days (10,080 minutes)."))
      .min(1, "Add at least one SLA step.")
      .max(5, "Use up to 5 SLA steps.")
      .transform((v) => [...new Set(v)].sort((a, b) => a - b)),
    escalateToUserIds: z.array(z.string().min(1).max(50)).max(20),
    whatsappAutoReply: z.boolean(),
    whatsappTemplate: z.string().trim().regex(WHATSAPP_TEMPLATE_RE, "Template names use lowercase letters, numbers and underscores.").nullable(),
    whatsappLanguage: z.string().trim().regex(WHATSAPP_LANGUAGE_RE, "Use a language code like en or en_US."),
    whatsappTemplateName: z.boolean(),
    whatsappRequireConsent: z.boolean(),
    emailAutoReply: z.boolean(),
    emailSubject: z.string().trim().max(150, "Keep the subject under 150 characters.").nullable(),
    emailBody: z.string().trim().max(3000, "Keep the message under 3,000 characters.").nullable(),
    duplicateWindowHours: z.number().int().min(1, "Use at least 1 hour.").max(720, "Use at most 30 days (720 hours)."),
    spamSignal: z.boolean(),
  })
  .refine((s) => !s.whatsappAutoReply || !!s.whatsappTemplate, { message: "Name the approved template for the instant WhatsApp reply.", path: ["whatsappTemplate"] })
  .refine((s) => !s.emailAutoReply || (!!s.emailSubject && !!s.emailBody), { message: "Write the email's subject and message.", path: ["emailBody"] });
export type LeadSettingsInput = z.input<typeof leadSettingsSchema>;
export type LeadSettingsDTO = z.output<typeof leadSettingsSchema>;

export const DEFAULT_LEAD_SETTINGS: LeadSettingsDTO = {
  routingEnabled: false,
  slaEnabled: false,
  slaMinutes: [5, 15, 60],
  escalateToUserIds: [],
  whatsappAutoReply: false,
  whatsappTemplate: null,
  whatsappLanguage: "en",
  whatsappTemplateName: false,
  whatsappRequireConsent: false,
  emailAutoReply: false,
  emailSubject: null,
  emailBody: null,
  duplicateWindowHours: 24,
  spamSignal: false,
};

export const routingRuleSchema = z.object({
  name: z.string().trim().min(1, "Name the rule.").max(80, "Keep the name under 80 characters."),
  enabled: z.boolean().default(true),
  conditions: z.array(routingConditionSchema).max(10, "Use up to 10 conditions."),
  userIds: z.array(z.string().min(1).max(50)).min(1, "Pick at least one member.").max(50),
});
export type RoutingRuleInput = z.input<typeof routingRuleSchema>;

export const routingMemberSchema = z.object({
  away: z.boolean(),
  maxOpenLeads: z.number().int().min(1, "Use at least 1.").max(10_000).nullable(),
  workingHours: workingHoursSchema.nullable(),
});
export type RoutingMemberInput = z.infer<typeof routingMemberSchema>;

export interface RoutingRuleDTO {
  id: string;
  name: string;
  position: number;
  enabled: boolean;
  conditions: RoutingCondition[];
  userIds: string[];
}

export interface RoutingMemberDTO {
  userId: string;
  name: string;
  email: string;
  role: string;
  away: boolean;
  maxOpenLeads: number | null;
  workingHours: WorkingHours | null;
  /** New or Contacted leads assigned now */
  openLeads: number;
}

export interface LeadRoutingResponse {
  settings: LeadSettingsDTO;
  rules: RoutingRuleDTO[];
  members: RoutingMemberDTO[];
  timezone: string;
  whatsappConnected: boolean;
}

/** {{name}} becomes the first name (or "there"). */
export function fillReplyTemplate(text: string, lead: { name: string | null }) {
  const first = lead.name?.trim().split(/\s+/)[0] || "there";
  return text.replace(/\{\{\s*name\s*\}\}/gi, first);
}

// ───────── Speed to lead metrics ─────────

export const FIRST_CONTACT_VIA = ["status", "call", "whatsapp", "crm", "manual"] as const;
export type FirstContactVia = (typeof FIRST_CONTACT_VIA)[number];

export interface SpeedRow {
  id: string | null;
  name: string;
  leads: number;
  contacted: number;
  /** Median minutes from arrival to first contact, over contacted leads */
  medianMinutes: number | null;
  /** Share of leads contacted within the first SLA step (0-1); leads still waiting past it count as missed */
  withinSla: number | null;
}

export interface LeadSpeedResponse {
  slaMinutes: number;
  overall: SpeedRow;
  byMember: SpeedRow[];
  byCampaign: SpeedRow[];
  /** Waiting for a first contact right now, oldest first (up to 20) */
  waiting: { id: string; platform: string; name: string; assignedTo: string | null; minutes: number }[];
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

// ───────── WhatsApp inbox and click-to-WhatsApp conversions ─────────

/** Free-form replies are allowed this long after the person's last message; templates only after that. */
export const WHATSAPP_WINDOW_MS = 24 * 3600_000;

/**
 * Event names Meta's Conversions API for business messaging takes:
 * https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging
 */
export const BUSINESS_MESSAGING_EVENTS = ["LeadSubmitted", "QualifiedLead", "Purchase", "InitiateCheckout", "AddToCart", "ViewContent", "OrderCreated", "OrderShipped", "OrderDelivered", "OrderCanceled", "OrderReturned", "CartAbandoned", "RatingProvided", "ReviewProvided"] as const;
const STAGE_EVENTS: Partial<Record<LeadStatus, string>> = { NEW: "LeadSubmitted", QUALIFIED: "QualifiedLead", WON: "Purchase" };

/** The business-messaging event for a stage: the mapped name if Meta takes it there, else the stage's default; null = not sent. */
export function businessMessagingEvent(stage: LeadStatus, mapped: string): string | null {
  if ((BUSINESS_MESSAGING_EVENTS as readonly string[]).includes(mapped)) return mapped;
  return STAGE_EVENTS[stage] ?? null;
}

export const whatsappAccountSchema = z
  .object({
    phoneNumberId: z.string().trim().regex(/^\d{5,20}$/, "The phone number ID is the long number from WhatsApp Manager (digits only).").optional(),
    wabaId: z.string().trim().regex(/^\d{5,20}$/, "The WhatsApp Business Account ID is digits only.").nullable().optional(),
    displayPhone: z.string().trim().max(30).nullable().optional(),
    accessToken: z.string().trim().min(20, "Paste the full access token.").max(1000).optional(),
    appSecret: z.string().trim().regex(/^[a-f0-9]{16,64}$/i, "The app secret is the hex string from the Meta app's Basic settings.").optional(),
    /** Take the number ID and token from a WhatsApp alert channel already set up */
    fromChannelId: z.string().min(1).max(50).optional(),
    /** Make a new webhook address and verify token (the old ones stop working) */
    rotateWebhook: z.boolean().optional(),
  })
  .strict();
export type WhatsAppAccountInput = z.infer<typeof whatsappAccountSchema>;

export interface WhatsAppAccountDTO {
  connected: boolean;
  phoneNumberId: string | null;
  wabaId: string | null;
  displayPhone: string | null;
  lastWebhookAt: string | null;
  lastError: string | null;
  /** Only right after it is made (or rotated): the webhook path on the API and the verify token to paste into the Meta app */
  webhookPath?: string;
  verifyToken?: string;
}

export interface WhatsAppConversationDTO {
  id: string;
  waId: string;
  profileName: string | null;
  leadId: string | null;
  leadName: string | null;
  lastMessageAt: string;
  lastMessageText: string | null;
  unread: number;
  /** Free-form replies allowed until then; null = only templates */
  windowOpenUntil: string | null;
  ad: { id: string | null; headline: string | null; campaignName: string | null } | null;
}

export interface WhatsAppMessageDTO {
  id: string;
  direction: "in" | "out";
  type: string;
  text: string | null;
  templateName: string | null;
  status: string;
  error: string | null;
  auto: boolean;
  sentBy: string | null;
  createdAt: string;
}

export const whatsappReplySchema = z.union([
  z.object({ text: z.string().trim().min(1, "Write a message.").max(4096, "WhatsApp messages are up to 4,096 characters.") }).strict(),
  z
    .object({
      template: z.string().trim().regex(WHATSAPP_TEMPLATE_RE, "Template names use lowercase letters, numbers and underscores."),
      language: z.string().trim().regex(WHATSAPP_LANGUAGE_RE, "Use a language code like en or en_US.").default("en"),
      params: z.array(z.string().trim().min(1).max(1000)).max(10).default([]),
    })
    .strict(),
]);
export type WhatsAppReplyInput = z.input<typeof whatsappReplySchema>;
