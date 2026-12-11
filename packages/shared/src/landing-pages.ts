/**
 * Landing pages and forms: the blocks a page is built from, its theme and SEO, form fields, phone codes (OTP),
 * partial form capture and Google Consent Mode v2. Pure schemas and helpers, shared by the API, the web editor
 * and the tests. Nothing here is HTML: the API renders every value as escaped text.
 */
import { z } from "zod";

// ───────── Limits ─────────

export const LANDING_PAGES_MAX = 50;
export const LANDING_BLOCKS_MAX = 30;
export const LANDING_FORM_FIELDS_MAX = 12;
export const LANDING_DOMAINS_MAX = 5;
/** Public address of a page: /p/<workspace slug>/<page slug> */
export const LANDING_PATH_PREFIX = "/p";
/** Seconds a person needs at least to fill a form; faster is a bot. */
export const LANDING_MIN_FILL_SECONDS = 3;
/** One-time codes */
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;

export const LANDING_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
export const LANDING_BLOCK_ID = /^[a-z0-9]{4,20}$/;
export const LANDING_FIELD_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/** Query parameters every form keeps with the lead, without the visitor seeing them. */
export const LANDING_TRACKING_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "gbraid", "wbraid", "fbclid", "msclkid", "ttclid", "li_fat_id"] as const;

// ───────── Safe values ─────────

const text = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters.`);
const optionalText = (max: number) => text(max).optional().default("");

/** Our own uploads (/api/files/landing/…) or a public https address. Never data:, javascript: or http:. */
export function isSafeImageUrl(v: string): boolean {
  if (/^\/api\/files\/landing\/[A-Za-z0-9/_-]+\.(png|jpe?g|webp|gif)$/i.test(v)) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && !!u.hostname && !/[\s"'<>`]/.test(v);
  } catch {
    return false;
  }
}

/** Links on a page: https/http addresses, a path on the same site, a #section of the page, or tel:/mailto:. */
export function isSafeHref(v: string): boolean {
  if (/^#[A-Za-z0-9_-]{1,40}$/.test(v)) return true;
  if (/^\/(?!\/)[^\s"'<>`\\]*$/.test(v)) return true;
  if (/^tel:\+?[\d\s()-]{5,20}$/.test(v)) return true;
  if (/^mailto:[^\s"'<>`@]+@[^\s"'<>`@]+$/.test(v)) return true;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && !/[\s"'<>`]/.test(v);
  } catch {
    return false;
  }
}

const imageUrl = text(1000).refine((v) => v === "" || isSafeImageUrl(v), "Use an uploaded image or an https:// image address.");
const href = text(1000).refine((v) => v === "" || isSafeHref(v), "Use a web address (https://…), a path like /thanks, #form or tel:.");
const phoneDigits = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()+-]/g, ""))
  .refine((v) => /^[1-9]\d{7,14}$/.test(v), "Write the number with its country code, like +91 98765 43210.");

// ───────── Forms ─────────

export const LANDING_FIELD_TYPES = ["name", "phone", "email", "select", "text", "consent", "hidden"] as const;
export type LandingFieldType = (typeof LANDING_FIELD_TYPES)[number];

export const landingFieldSchema = z
  .object({
    name: z.string().regex(LANDING_FIELD_NAME, "Field keys use lowercase letters, numbers and _ (like city)."),
    type: z.enum(LANDING_FIELD_TYPES),
    label: text(120),
    placeholder: optionalText(120),
    required: z.boolean().optional().default(false),
    /** select: the choices */
    options: z.array(text(80).min(1)).max(30).optional().default([]),
    /** hidden: the query parameter it is filled from (e.g. "ref") */
    param: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional().nullable(),
  })
  .refine((f) => f.type !== "select" || f.options.length >= 1, { message: "A choice list needs at least one choice.", path: ["options"] })
  .refine((f) => f.type !== "hidden" || !!f.param, { message: "Say which address parameter fills this hidden field.", path: ["param"] })
  .refine((f) => f.type === "hidden" || f.label.length > 0, { message: "Give the field a label.", path: ["label"] });
export type LandingField = z.infer<typeof landingFieldSchema>;

export const OTP_CHANNELS = ["whatsapp", "sms"] as const;
export const landingOtpSchema = z.object({
  enabled: z.boolean().default(false),
  channel: z.enum(OTP_CHANNELS).default("sms"),
  /** WhatsApp: the organization's WhatsApp alert channel whose number and token send the code */
  whatsappChannelId: z.string().max(40).optional().nullable(),
  /** WhatsApp: an approved authentication template (copy code button) and its language */
  template: z.string().regex(/^[a-z0-9_]{1,512}$/, "Template names use lowercase letters, numbers and _.").optional().nullable(),
  language: z.string().regex(/^[a-z]{2,3}(_[A-Za-z]{2})?$/, "Use a language code like en or en_US.").optional().nullable(),
});
export type LandingOtpSettings = z.infer<typeof landingOtpSchema>;

const formBlockData = z
  .object({
    heading: optionalText(160),
    submitLabel: text(40).min(1).default("Send"),
    successMessage: text(300).min(1).default("Thank you! We will be in touch soon."),
    /** Where to send the visitor after a successful submit (optional) */
    redirect: href.optional().default(""),
    fields: z.array(landingFieldSchema).min(1, "A form needs at least one field.").max(LANDING_FORM_FIELDS_MAX),
    otp: landingOtpSchema.optional().default({ enabled: false, channel: "sms" }),
  })
  .refine((f) => new Set(f.fields.map((x) => x.name)).size === f.fields.length, { message: "Two fields have the same key.", path: ["fields"] })
  .refine((f) => f.fields.some((x) => x.type === "phone" || x.type === "email"), { message: "A form needs a phone or email field, so the lead can be contacted.", path: ["fields"] })
  .refine((f) => !f.otp.enabled || f.fields.some((x) => x.type === "phone" && x.required), { message: "Phone verification needs a required phone field.", path: ["otp"] })
  .refine((f) => !f.otp.enabled || f.otp.channel !== "whatsapp" || (!!f.otp.whatsappChannelId && !!f.otp.template), { message: "Pick the WhatsApp channel and the authentication template.", path: ["otp"] });

// ───────── Blocks ─────────

const item = <T extends z.ZodRawShape>(shape: T) => z.object(shape);

export const landingBlockSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().regex(LANDING_BLOCK_ID),
    type: z.literal("hero"),
    data: z.object({ heading: text(160).min(1, "Write the headline."), subheading: optionalText(400), image: imageUrl.optional().default(""), ctaLabel: optionalText(40), ctaHref: href.optional().default(""), align: z.enum(["left", "center"]).default("center") }),
  }),
  z.object({ id: z.string().regex(LANDING_BLOCK_ID), type: z.literal("text"), data: z.object({ heading: optionalText(160), body: text(5000).min(1, "Write the text.") }) }),
  z.object({ id: z.string().regex(LANDING_BLOCK_ID), type: z.literal("image"), data: z.object({ src: imageUrl.refine((v) => v.length > 0, "Add the image."), alt: optionalText(200), caption: optionalText(200) }) }),
  z.object({
    id: z.string().regex(LANDING_BLOCK_ID),
    type: z.literal("features"),
    data: z.object({ heading: optionalText(160), items: z.array(item({ title: text(80).min(1), body: optionalText(400) })).min(1).max(12) }),
  }),
  z.object({
    id: z.string().regex(LANDING_BLOCK_ID),
    type: z.literal("testimonials"),
    data: z.object({ heading: optionalText(160), items: z.array(item({ quote: text(600).min(1), name: text(80).min(1), role: optionalText(80) })).min(1).max(12) }),
  }),
  z.object({
    id: z.string().regex(LANDING_BLOCK_ID),
    type: z.literal("faq"),
    data: z.object({ heading: optionalText(160), items: z.array(item({ q: text(200).min(1), a: text(2000).min(1) })).min(1).max(20) }),
  }),
  z.object({ id: z.string().regex(LANDING_BLOCK_ID), type: z.literal("form"), data: formBlockData }),
  z.object({
    id: z.string().regex(LANDING_BLOCK_ID),
    type: z.literal("cta"),
    data: z.object({ heading: text(160).min(1), body: optionalText(400), label: text(40).min(1), href: href.refine((v) => v.length > 0, "Add where the button goes.") }),
  }),
  z.object({ id: z.string().regex(LANDING_BLOCK_ID), type: z.literal("whatsapp"), data: z.object({ label: text(40).min(1).default("Chat on WhatsApp"), number: phoneDigits, message: optionalText(300) }) }),
  z.object({ id: z.string().regex(LANDING_BLOCK_ID), type: z.literal("call"), data: z.object({ label: text(40).min(1).default("Call us"), number: phoneDigits }) }),
]);
export type LandingBlock = z.infer<typeof landingBlockSchema>;
export type LandingBlockType = LandingBlock["type"];
export type LandingFormBlock = Extract<LandingBlock, { type: "form" }>;
export const LANDING_BLOCK_TYPES: LandingBlockType[] = ["hero", "text", "image", "features", "testimonials", "faq", "form", "cta", "whatsapp", "call"];

// ───────── Theme, SEO, settings ─────────

/** Fonts a page may use: system stacks, plus a few Google Fonts loaded from fonts.googleapis.com. */
export const LANDING_FONTS = {
  system: { label: "System", stack: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif", google: null },
  serif: { label: "Serif", stack: "Georgia,'Times New Roman',serif", google: null },
  inter: { label: "Inter", stack: "'Inter',system-ui,sans-serif", google: "Inter:wght@400;600;700" },
  poppins: { label: "Poppins", stack: "'Poppins',system-ui,sans-serif", google: "Poppins:wght@400;600;700" },
  montserrat: { label: "Montserrat", stack: "'Montserrat',system-ui,sans-serif", google: "Montserrat:wght@400;600;700" },
  lato: { label: "Lato", stack: "'Lato',system-ui,sans-serif", google: "Lato:wght@400;700" },
  "noto-sans": { label: "Noto Sans (Hindi too)", stack: "'Noto Sans','Noto Sans Devanagari',system-ui,sans-serif", google: "Noto+Sans:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700" },
} as const;
export type LandingFont = keyof typeof LANDING_FONTS;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #3b5bdb");
export const landingThemeSchema = z.object({
  primary: hex.default("#1f4fd8"),
  background: hex.default("#ffffff"),
  text: hex.default("#111111"),
  font: z.enum(Object.keys(LANDING_FONTS) as [LandingFont, ...LandingFont[]]).default("system"),
  radius: z.enum(["none", "small", "large"]).default("small"),
});
export type LandingTheme = z.infer<typeof landingThemeSchema>;

export const landingSeoSchema = z.object({
  title: optionalText(70),
  description: optionalText(200),
  ogImage: imageUrl.optional().default(""),
  noindex: z.boolean().default(false),
});

export const landingSettingsSchema = z.object({
  /** The tracker's accept / decline banner (the site's consent settings apply too) */
  consentBanner: z.boolean().default(false),
  /** Google tag (gtag.js) or Tag Manager container to load on the page, after the consent defaults */
  googleTagId: z
    .string()
    .trim()
    .regex(/^(G|AW|GT|DC)-[A-Z0-9]{4,20}$/, "Use a Google tag ID like G-XXXXXXX or AW-123456789.")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
  gtmId: z
    .string()
    .trim()
    .regex(/^GTM-[A-Z0-9]{4,12}$/, "Use a Tag Manager ID like GTM-ABC1234.")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),
});

export const landingContentSchema = z
  .object({
    blocks: z.array(landingBlockSchema).max(LANDING_BLOCKS_MAX, `A page can have up to ${LANDING_BLOCKS_MAX} blocks.`),
    theme: landingThemeSchema.default(landingThemeSchema.parse({})),
    seo: landingSeoSchema.default(landingSeoSchema.parse({})),
    settings: landingSettingsSchema.default(landingSettingsSchema.parse({})),
  })
  .refine((c) => new Set(c.blocks.map((b) => b.id)).size === c.blocks.length, { message: "Two blocks have the same id.", path: ["blocks"] });
export type LandingContent = z.infer<typeof landingContentSchema>;

export const createLandingPageSchema = z.object({
  title: text(120).min(2, "Name the page."),
  slug: z.string().trim().toLowerCase().regex(LANDING_SLUG, "Use lowercase letters, numbers and dashes, like diwali-offer."),
  propertyId: z.string().max(40).optional().nullable(),
  /** Start from a template: blank, or a lead form page */
  template: z.enum(["blank", "lead"]).optional().default("lead"),
});

export const updateLandingPageSchema = z.object({
  title: text(120).min(2).optional(),
  slug: z.string().trim().toLowerCase().regex(LANDING_SLUG, "Use lowercase letters, numbers and dashes, like diwali-offer.").optional(),
  propertyId: z.string().max(40).optional().nullable(),
  content: landingContentSchema.optional(),
});

export const landingSiteSlugSchema = z.object({ slug: z.string().trim().toLowerCase().regex(LANDING_SLUG, "Use lowercase letters, numbers and dashes.") });

export const landingDomainSchema = z.object({
  host: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, ""))
    .refine((v) => /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v), "Enter a host like offers.yourbrand.com."),
  homePageId: z.string().max(40).optional().nullable(),
});

/** Variant B of an A/B test on a landing page: another landing page, or text changes on this one. */
export const landingExperimentSchema = z.object({
  name: text(80).min(2, "Name the test."),
  goal: z.string().regex(/^(form_submit|call_click|whatsapp_click|goal:[A-Za-z0-9_-]{1,40})$/).default("form_submit"),
  variantPageId: z.string().max(40).optional().nullable(),
  changes: z
    .array(z.object({ blockId: z.string().regex(LANDING_BLOCK_ID), part: z.enum(["heading", "button"]), value: text(300).min(1) }))
    .max(10)
    .optional()
    .default([]),
  weight: z.number().int().min(1).max(99).default(50),
});

// ───────── Public form submits and phone codes ─────────

export const landingSubmitSchema = z.object({
  pageId: z.string().min(5).max(40),
  formId: z.string().regex(LANDING_BLOCK_ID),
  values: z.record(z.string().max(40), z.union([z.string().max(2000), z.boolean()])),
  /** UTM and click ids the page saw (query string, else the tracker's first touch in this visit) */
  tracking: z.record(z.string().max(40), z.string().max(300)).optional().default({}),
  /** Honeypot: people never fill it */
  website: z.string().max(500).optional().default(""),
  /** Signed render time, for time-to-submit */
  ts: z.string().max(120),
  otpToken: z.string().max(100).optional().nullable(),
  visitorId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/).optional().nullable(),
});

export const otpSendSchema = z.object({ pageId: z.string().min(5).max(40), formId: z.string().regex(LANDING_BLOCK_ID), phone: z.string().max(30) });
export const otpVerifySchema = z.object({ otpId: z.string().min(5).max(40), code: z.string().trim().regex(/^\d{4,8}$/, "Enter the code you got.") });

/** Digits with country code (no +), or null. Ten digits alone are read as an Indian mobile number. */
export function normalizePhone(raw: string | null | undefined, defaultCountry = "91"): string | null {
  if (!raw) return null;
  let d = String(raw).replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^0?\d{10}$/.test(d)) d = defaultCountry + d.replace(/^0/, "");
  d = d.replace(/\D/g, "");
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

export const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[A-Za-z]{2,24}$/;

// ───────── Partial form capture ─────────

export const PARTIAL_CAPTURE_MODES = ["off", "ours", "all"] as const;
export type PartialCaptureMode = (typeof PARTIAL_CAPTURE_MODES)[number];
/** Source and form name the "Abandoned form" leads carry */
export const PARTIAL_LEAD_SOURCE = "abandoned form";
export const PARTIAL_LEAD_NAME = "Abandoned form";
export const LANDING_LEAD_SOURCE = "Landing page";

// ───────── Google Consent Mode v2 ─────────

export const CONSENT_MODES = ["off", "eea", "all"] as const;
export type ConsentModeSetting = (typeof CONSENT_MODES)[number];

export const sitePrivacySchema = z.object({
  partialCapture: z.enum(PARTIAL_CAPTURE_MODES).optional(),
  consentMode: z.enum(CONSENT_MODES).optional(),
});

export interface SitePrivacyDTO {
  partialCapture: PartialCaptureMode;
  consentMode: ConsentModeSetting;
  /** Paste before the site's Google tag / Tag Manager snippet (null when consent mode is off) */
  consentSnippet: string | null;
}

/**
 * EEA (EU 27 + Iceland, Liechtenstein, Norway), the UK and Switzerland, as ISO 3166 codes for the consent default's
 * `region` list. Google requires consent for ad_user_data / ad_personalization from users there.
 */
export const CONSENT_REGIONS = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "IS", "LI", "NO", "GB", "CH",
] as const;

const SIGNALS = ["ad_storage", "analytics_storage", "ad_user_data", "ad_personalization"] as const;
const signals = (v: "granted" | "denied") => `{${SIGNALS.map((s) => `'${s}':'${v}'`).join(",")}`;

/**
 * The consent defaults, set before any Google tag loads (Google: defaults must run first, and not asynchronously).
 * "eea": denied in CONSENT_REGIONS, granted elsewhere; "all": denied everywhere. A visitor who already chose in the
 * Ashniva banner (localStorage _ash_c) gets an update straight away. ES5, no external calls.
 * https://developers.google.com/tag-platform/security/guides/consent
 */
export function consentDefaultsSnippet(mode: ConsentModeSetting): string | null {
  if (mode === "off") return null;
  const lines = ["window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}"];
  if (mode === "eea") {
    lines.push(`gtag('consent','default',${signals("denied")},'wait_for_update':500,'region':[${CONSENT_REGIONS.map((r) => `'${r}'`).join(",")}]});`);
    lines.push(`gtag('consent','default',${signals("granted")}});`);
  } else {
    lines.push(`gtag('consent','default',${signals("denied")},'wait_for_update':500});`);
  }
  lines.push("gtag('set','ads_data_redaction',true);");
  lines.push(`try{var c=localStorage.getItem('_ash_c');if(c==='1')gtag('consent','update',${signals("granted")}});else if(c==='0')gtag('consent','update',${signals("denied")}});}catch(e){}`);
  return lines.join("\n");
}

// ───────── DTOs ─────────

export interface LandingPageDTO {
  id: string;
  title: string;
  slug: string;
  status: "draft" | "published";
  propertyId: string | null;
  content: LandingContent;
  /** The draft differs from what visitors see */
  hasUnpublishedChanges: boolean;
  publishedAt: string | null;
  submissions: number;
  /** Full public address on our domain (null until the workspace has a pages address) */
  url: string;
  path: string;
  createdAt: string;
  updatedAt: string;
}

export interface LandingDomainDTO {
  id: string;
  host: string;
  verifiedAt: string | null;
  homePageId: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  /** What to set up at the DNS provider */
  cnameTarget: string;
  txtName: string;
  txtValue: string;
  httpPath: string;
}

export interface LandingOverviewDTO {
  siteSlug: string;
  pages: LandingPageDTO[];
  domains: LandingDomainDTO[];
  /** Organization WhatsApp channels usable for codes */
  whatsappChannels: { id: string; name: string }[];
  /** Whether an SMS provider is configured on the server (MSG91 or Twilio) */
  smsProvider: string | null;
}

/** A short random id for a new block or form. */
export function newBlockId(): string {
  let s = "";
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/** A sensible first page: hero, three benefits, a lead form with phone verification off, FAQ and a WhatsApp button. */
export function starterContent(template: "blank" | "lead", title: string): LandingContent {
  const blocks: LandingBlock[] =
    template === "blank"
      ? [{ id: newBlockId(), type: "hero", data: { heading: title, subheading: "", image: "", ctaLabel: "", ctaHref: "", align: "center" } }]
      : [
          { id: newBlockId(), type: "hero", data: { heading: title, subheading: "Tell us what you need and we will call you back within a day.", image: "", ctaLabel: "Get a call back", ctaHref: "#form", align: "center" } },
          {
            id: newBlockId(),
            type: "features",
            data: { heading: "Why people choose us", items: [{ title: "Quick response", body: "We call back the same day." }, { title: "Clear prices", body: "No hidden charges." }, { title: "Trusted", body: "Hundreds of happy customers." }] },
          },
          {
            id: "form",
            type: "form",
            data: {
              heading: "Get a call back",
              submitLabel: "Send",
              successMessage: "Thank you! We will be in touch soon.",
              redirect: "",
              fields: [
                { name: "name", type: "name", label: "Your name", placeholder: "", required: true, options: [], param: null },
                { name: "phone", type: "phone", label: "Phone number", placeholder: "+91 98765 43210", required: true, options: [], param: null },
                { name: "email", type: "email", label: "Email", placeholder: "", required: false, options: [], param: null },
                { name: "consent", type: "consent", label: "I agree to be contacted about my enquiry.", placeholder: "", required: true, options: [], param: null },
              ],
              otp: { enabled: false, channel: "sms", whatsappChannelId: null, template: null, language: null },
            },
          },
          { id: newBlockId(), type: "faq", data: { heading: "Questions", items: [{ q: "How soon will you call?", a: "Usually within a few hours on working days." }] } },
        ];
  return landingContentSchema.parse({ blocks, theme: {}, seo: { title, description: "", ogImage: "", noindex: false }, settings: {} });
}
