/**
 * Playbooks: an agency's reusable setup, saved from one workspace and applied to another.
 *
 * A playbook version holds campaign builder drafts, automation rules, lead routing and SLA settings,
 * landing pages, conversion stage mappings, alert settings, an onboarding template and client update
 * settings, with placeholders such as {{client_name}} or {{monthly_budget*0.4}}. Applying one fills
 * the placeholders and creates everything as drafts or switched off, so the agency reviews before
 * anything goes live.
 */
import { z } from "zod";
import { builderSpec, newDraft, type BuilderDraft } from "./builder/index";
import { CLIENT_MILESTONE_KEYS, CLIENT_UPDATE_CHANNELS, CLIENT_UPDATE_FREQUENCIES, CLIENT_UPDATE_LANGUAGE_KEYS, CLIENT_UPDATE_REVIEW_MODES } from "./client-updates";
import { ONBOARDING_STEP_KEYS } from "./client-onboarding";
import { DEFAULT_CONVERSION_MAPPINGS, type ConversionMappings } from "./conversions";
import { LEAD_STATUSES } from "./dto";
import { routingConditionSchema } from "./lead-automation";
import { starterContent, type LandingContent } from "./landing-pages";
import { PLATFORMS, type Platform } from "./platforms";
import { RULE_TEMPLATES, ruleSchema, type RuleInput } from "./rules";

// ───────── Limits ─────────

export const PLAYBOOKS_MAX = 50;
export const PLAYBOOK_VERSIONS_MAX = 50;
export const PLAYBOOK_ITEMS_MAX = { drafts: 20, rules: 30, routingRules: 30, landingPages: 20 } as const;

// ───────── Sections ─────────

export const PLAYBOOK_SECTIONS = [
  { key: "drafts", label: "Campaign drafts", description: "Campaign builder drafts. Created as drafts on the workspace's ad account; nothing is published." },
  { key: "rules", label: "Automation rules", description: "If/then rules. Created switched off, for all campaigns." },
  { key: "routing", label: "Lead routing and SLA", description: "Routing rules, SLA steps and instant reply texts. Created switched off." },
  { key: "landingPages", label: "Landing pages and forms", description: "Pages with their forms. Created as unpublished drafts." },
  { key: "conversions", label: "Conversion settings", description: "Which lead stages go back to the ad platform, under which event name and value." },
  { key: "alerts", label: "Alert settings", description: "Unusual-spend alerts and the morning summaries." },
  { key: "onboarding", label: "Onboarding template", description: "The client onboarding checklist (steps and platforms)." },
  { key: "clientUpdates", label: "Client update settings", description: "Schedule, language, review mode and milestones. Created switched off, without contacts." },
] as const;
export type PlaybookSection = (typeof PLAYBOOK_SECTIONS)[number]["key"];
export const PLAYBOOK_SECTION_KEYS = PLAYBOOK_SECTIONS.map((s) => s.key) as [PlaybookSection, ...PlaybookSection[]];
export const playbookSectionLabel = (key: PlaybookSection) => PLAYBOOK_SECTIONS.find((s) => s.key === key)?.label ?? key;

// ───────── Variables and placeholders ─────────

export const VARIABLE_KEY = /^[a-z][a-z0-9_]{0,39}$/;
export const PLAYBOOK_VARIABLE_TYPES = ["text", "number", "url"] as const;
export type PlaybookVariableType = (typeof PLAYBOOK_VARIABLE_TYPES)[number];

export const playbookVariableSchema = z.object({
  key: z.string().trim().regex(VARIABLE_KEY, "Use lower case letters, digits and _ (starting with a letter)."),
  label: z.string().trim().min(1, "Give it a label").max(80),
  type: z.enum(PLAYBOOK_VARIABLE_TYPES).default("text"),
  required: z.boolean().default(false),
  defaultValue: z.string().trim().max(500).nullable().default(null),
  help: z.string().trim().max(200).nullable().default(null),
});
export type PlaybookVariable = z.infer<typeof playbookVariableSchema>;

/** Placeholders every playbook has. `daily_budget` is worked out from `monthly_budget` (÷ 30). */
export const BUILTIN_VARIABLES: PlaybookVariable[] = [
  { key: "client_name", label: "Client name", type: "text", required: true, defaultValue: null, help: "Defaults to the workspace's name." },
  { key: "city", label: "City", type: "text", required: false, defaultValue: null, help: "Where the client sells, for ad and page text." },
  { key: "monthly_budget", label: "Monthly ad budget", type: "number", required: false, defaultValue: null, help: "Budgets in drafts are shares of this. Defaults to the workspace's spend goal." },
  { key: "website_url", label: "Website", type: "url", required: false, defaultValue: null, help: "The client's website (https://…)." },
  { key: "landing_url", label: "Landing page address", type: "url", required: false, defaultValue: null, help: "Where the ads send people (https://…)." },
];
export const DERIVED_VARIABLES = ["daily_budget"] as const;
/** Placeholders filled later by the feature itself (the lead's first name in instant replies), never by a playbook. */
export const RUNTIME_PLACEHOLDERS = new Set(["name"]);
const BUILTIN_KEYS = new Set([...BUILTIN_VARIABLES.map((v) => v.key), ...DERIVED_VARIABLES]);

/** The built-in placeholders plus the playbook's own (an own one with a built-in key only changes its label or default). */
export function allVariables(own: PlaybookVariable[]): PlaybookVariable[] {
  const byKey = new Map(BUILTIN_VARIABLES.map((v) => [v.key, v]));
  for (const v of own) byKey.set(v.key, byKey.has(v.key) ? { ...byKey.get(v.key)!, label: v.label, defaultValue: v.defaultValue ?? byKey.get(v.key)!.defaultValue, required: v.required || byKey.get(v.key)!.required } : v);
  return [...byKey.values()];
}

export type VariableValues = Record<string, string | number | null | undefined>;

/** {{name}}, {{name*0.25}} or {{name/30}}. */
const TOKEN_RE = /\{\{\s*([a-z][a-z0-9_]*)\s*(?:([*/])\s*([0-9]+(?:\.[0-9]+)?)\s*)?\}\}/g;
const WHOLE_TOKEN_RE = new RegExp(`^${TOKEN_RE.source}$`);

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Checks and normalises the values a person typed, against the variables. Numbers become numbers; `daily_budget` is added. */
export function resolveVariables(vars: PlaybookVariable[], raw: VariableValues): { values: Record<string, string | number>; errors: Record<string, string> } {
  const values: Record<string, string | number> = {};
  const errors: Record<string, string> = {};
  for (const v of vars) {
    const input = raw[v.key];
    const text = input == null ? "" : String(input).trim();
    const value = text || (v.defaultValue ?? "").trim();
    if (!value) {
      if (v.required) errors[v.key] = `Fill in ${v.label.toLowerCase()}.`;
      continue;
    }
    if (v.type === "number") {
      const n = Number(value.replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0) errors[v.key] = `${v.label} must be a number.`;
      else values[v.key] = n;
    } else if (v.type === "url") {
      if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(value)) errors[v.key] = `${v.label} must start with https://`;
      else values[v.key] = value;
    } else values[v.key] = value.slice(0, 500);
  }
  if (typeof values.monthly_budget === "number" && values.daily_budget === undefined) values.daily_budget = Math.round(values.monthly_budget / 30);
  return { values, errors };
}

function tokenValue(values: Record<string, string | number>, key: string, op?: string, operand?: string): string | number | undefined {
  const v = values[key];
  if (v === undefined) return undefined;
  if (!op) return v;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return undefined;
  const f = Number(operand);
  return round2(op === "*" ? n * f : f === 0 ? n : n / f);
}

/**
 * Fills placeholders in every string of `input` (deeply). A string that is just one placeholder with a
 * number value becomes that number, so budgets stay numbers. Unknown placeholders are left as they are
 * and listed in `missing`.
 */
export function fillPlaceholders<T>(input: T, values: Record<string, string | number>): { value: T; missing: string[] } {
  const missing = new Set<string>();
  const fillString = (s: string): string | number => {
    const whole = WHOLE_TOKEN_RE.exec(s);
    if (whole) {
      const v = tokenValue(values, whole[1]!, whole[2], whole[3]);
      if (v === undefined) {
        if (!RUNTIME_PLACEHOLDERS.has(whole[1]!)) missing.add(whole[1]!);
        return s;
      }
      return v;
    }
    return s.replace(TOKEN_RE, (match, key: string, op?: string, operand?: string) => {
      const v = tokenValue(values, key, op, operand);
      if (v === undefined) {
        if (!RUNTIME_PLACEHOLDERS.has(key)) missing.add(key);
        return match;
      }
      return String(v);
    });
  };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.includes("{{") ? fillString(v) : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(input) as T, missing: [...missing].sort() };
}

/** Placeholder names used anywhere in `input`. */
export function placeholdersIn(input: unknown): string[] {
  const found = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(TOKEN_RE)) if (!RUNTIME_PLACEHOLDERS.has(m[1]!)) found.add(m[1]!);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(input);
  return [...found].sort();
}

/**
 * When saving a playbook: turns the source client's own words (its name, city, website…) into placeholders,
 * in every string. Longer values go first, so "Sharma Sweets Pune" wins over "Sharma Sweets". Values shorter
 * than 3 characters are ignored (they would match inside other words).
 */
export function toPlaceholders<T>(input: T, literals: { key: string; value: string | null | undefined }[]): T {
  const pairs = literals
    .map((l) => ({ key: l.key, value: (l.value ?? "").trim() }))
    .filter((l) => l.value.length >= 3 && VARIABLE_KEY.test(l.key))
    .sort((a, b) => b.value.length - a.value.length);
  if (pairs.length === 0) return input;
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(pairs.map((p) => escape(p.value)).join("|"), "g");
  const keyOf = new Map(pairs.map((p) => [p.value, p.key]));
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(re, (m) => `{{${keyOf.get(m)}}}`);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(input) as T;
}

/**
 * When saving a playbook: budgets in drafts (number fields whose name has "budget" in it, like `budget` or
 * `campaignBudget`) become a share of the monthly budget, e.g. 500 of 30,000 → {{monthly_budget*0.016667}}.
 */
export function budgetsToShares<T>(input: T, monthlyBudget: number | null | undefined): T {
  if (!monthlyBudget || monthlyBudget <= 0) return input;
  const walk = (v: unknown, key: string): unknown => {
    if (typeof v === "number" && v > 0 && /budget/i.test(key) && !/type/i.test(key)) return `{{monthly_budget*${Math.round((v / monthlyBudget) * 1e9) / 1e9}}}`;
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return walk(input, "") as T;
}

// ───────── Content ─────────

const name = (max: number) => z.string().trim().min(1).max(max);
const itemKey = z.string().trim().regex(/^[a-z0-9_-]{1,40}$/i);

export const playbookDraftSchema = z.object({
  key: itemKey,
  name: name(200),
  platform: z.enum(PLATFORMS),
  /** A campaign builder draft (version 2) without its ad account and media */
  payload: z.record(z.string(), z.unknown()),
});
export type PlaybookDraft = z.infer<typeof playbookDraftSchema>;

/** A rule as saved in a playbook: thresholds may be placeholders, so it is checked again when applied. */
export const playbookRuleSchema = z.object({
  key: itemKey,
  name: name(120),
  rule: z.record(z.string(), z.unknown()),
});
export type PlaybookRule = z.infer<typeof playbookRuleSchema>;

export const playbookRoutingSchema = z.object({
  settings: z.object({
    slaMinutes: z.array(z.number().int().min(1).max(10_080)).min(1).max(5),
    whatsappTemplate: z.string().max(512).nullable(),
    whatsappLanguage: z.string().max(20),
    whatsappTemplateName: z.boolean(),
    whatsappRequireConsent: z.boolean(),
    emailSubject: z.string().max(300).nullable(),
    emailBody: z.string().max(5000).nullable(),
    duplicateWindowHours: z.number().int().min(1).max(720),
    spamSignal: z.boolean(),
    /** Whether the source had these on (they are created off) */
    wasRoutingOn: z.boolean().default(false),
    wasSlaOn: z.boolean().default(false),
    wasWhatsappReplyOn: z.boolean().default(false),
    wasEmailReplyOn: z.boolean().default(false),
  }),
  rules: z
    .array(z.object({ key: itemKey, name: name(80), conditions: z.array(routingConditionSchema).max(10), userIds: z.array(z.string().min(1).max(50)).max(50).default([]) }))
    .max(PLAYBOOK_ITEMS_MAX.routingRules),
});
export type PlaybookRouting = z.infer<typeof playbookRoutingSchema>;

export const playbookLandingPageSchema = z.object({
  key: itemKey,
  title: name(120),
  slug: z.string().trim().min(1).max(80),
  content: z.record(z.string(), z.unknown()),
});
export type PlaybookLandingPage = z.infer<typeof playbookLandingPageSchema>;

const conversionMapping = z.object({ send: z.boolean(), event: z.string().max(80), value: z.union([z.number(), z.string().max(80)]).nullable() });
export const playbookConversionSchema = z.object({
  platform: z.enum(PLATFORMS),
  mappings: z.object(Object.fromEntries(LEAD_STATUSES.map((s) => [s, conversionMapping])) as Record<(typeof LEAD_STATUSES)[number], typeof conversionMapping>),
});
export type PlaybookConversion = z.infer<typeof playbookConversionSchema>;

export const playbookAlertsSchema = z.object({
  anomalyEnabled: z.boolean(),
  anomalySpikeRatio: z.number().min(1).max(10),
  anomalyDeadDays: z.number().int().min(1).max(30),
  digestDaily: z.boolean(),
  digestWeekly: z.boolean(),
});
export type PlaybookAlerts = z.infer<typeof playbookAlertsSchema>;

export const playbookOnboardingSchema = z.object({
  name: name(80),
  requiredSteps: z.array(z.enum(ONBOARDING_STEP_KEYS)).max(ONBOARDING_STEP_KEYS.length),
  platforms: z.array(z.enum(PLATFORMS)).max(PLATFORMS.length),
});
export type PlaybookOnboarding = z.infer<typeof playbookOnboardingSchema>;

export const playbookClientUpdatesSchema = z.object({
  frequency: z.enum(CLIENT_UPDATE_FREQUENCIES),
  dayOfWeek: z.number().int().min(0).max(6),
  dayOfMonth: z.number().int().min(1).max(28),
  hour: z.number().int().min(0).max(23),
  minute: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(45)]),
  language: z.enum(CLIENT_UPDATE_LANGUAGE_KEYS),
  reviewMode: z.enum(CLIENT_UPDATE_REVIEW_MODES),
  channels: z.array(z.enum(CLIENT_UPDATE_CHANNELS)).max(2),
  milestones: z.array(z.enum(CLIENT_MILESTONE_KEYS)).max(CLIENT_MILESTONE_KEYS.length),
});
export type PlaybookClientUpdates = z.infer<typeof playbookClientUpdatesSchema>;

export const playbookContentSchema = z.object({
  drafts: z.array(playbookDraftSchema).max(PLAYBOOK_ITEMS_MAX.drafts).default([]),
  rules: z.array(playbookRuleSchema).max(PLAYBOOK_ITEMS_MAX.rules).default([]),
  routing: playbookRoutingSchema.nullable().default(null),
  landingPages: z.array(playbookLandingPageSchema).max(PLAYBOOK_ITEMS_MAX.landingPages).default([]),
  conversions: z.array(playbookConversionSchema).max(PLATFORMS.length).default([]),
  alerts: playbookAlertsSchema.nullable().default(null),
  onboarding: playbookOnboardingSchema.nullable().default(null),
  clientUpdates: playbookClientUpdatesSchema.nullable().default(null),
});
export type PlaybookContent = z.infer<typeof playbookContentSchema>;

export const EMPTY_PLAYBOOK_CONTENT: PlaybookContent = { drafts: [], rules: [], routing: null, landingPages: [], conversions: [], alerts: null, onboarding: null, clientUpdates: null };

export interface PlaybookItemRef {
  key: string;
  section: PlaybookSection;
  name: string;
}

/** Every item of a playbook as a flat list (one entry per draft, rule, page, routing rule; one per setting). */
export function playbookItems(c: PlaybookContent): PlaybookItemRef[] {
  const out: PlaybookItemRef[] = [];
  for (const d of c.drafts) out.push({ key: `draft:${d.key}`, section: "drafts", name: d.name });
  for (const r of c.rules) out.push({ key: `rule:${r.key}`, section: "rules", name: r.name });
  if (c.routing) {
    out.push({ key: "routing:settings", section: "routing", name: "Routing, SLA and instant reply settings" });
    for (const r of c.routing.rules) out.push({ key: `routing:${r.key}`, section: "routing", name: `Routing rule: ${r.name}` });
  }
  for (const p of c.landingPages) out.push({ key: `page:${p.key}`, section: "landingPages", name: p.title });
  for (const cv of c.conversions) out.push({ key: `conversions:${cv.platform}`, section: "conversions", name: `${cv.platform === "META" ? "Meta" : cv.platform} lead stages` });
  if (c.alerts) out.push({ key: "alerts", section: "alerts", name: "Unusual-spend alerts and summaries" });
  if (c.onboarding) out.push({ key: "onboarding", section: "onboarding", name: c.onboarding.name });
  if (c.clientUpdates) out.push({ key: "clientUpdates", section: "clientUpdates", name: "Client update schedule and milestones" });
  return out;
}

/** The content without the items whose keys are listed (for "remove from playbook" and partial capture). */
export function withoutItems(c: PlaybookContent, remove: Iterable<string>): PlaybookContent {
  const r = new Set(remove);
  return {
    drafts: c.drafts.filter((d) => !r.has(`draft:${d.key}`)),
    rules: c.rules.filter((x) => !r.has(`rule:${x.key}`)),
    routing: c.routing && !r.has("routing:settings") ? { ...c.routing, rules: c.routing.rules.filter((x) => !r.has(`routing:${x.key}`)) } : null,
    landingPages: c.landingPages.filter((p) => !r.has(`page:${p.key}`)),
    conversions: c.conversions.filter((x) => !r.has(`conversions:${x.platform}`)),
    alerts: r.has("alerts") ? null : c.alerts,
    onboarding: r.has("onboarding") ? null : c.onboarding,
    clientUpdates: r.has("clientUpdates") ? null : c.clientUpdates,
  };
}

export const countItems = (c: PlaybookContent) => playbookItems(c).length;

// ───────── Requests ─────────

const literal = z.string().trim().max(300).nullable().optional();

/** Save a workspace's setup as a playbook (a new one, or a new version of `playbookId`). */
export const playbookCaptureSchema = z.object({
  workspaceId: z.string().min(1).max(40),
  playbookId: z.string().min(1).max(40).optional(),
  name: z.string().trim().min(2, "Name the playbook").max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  /** What to take: draft and rule ids, landing page ids; true for whole settings sections */
  include: z.object({
    draftIds: z.array(z.string().min(1).max(40)).max(PLAYBOOK_ITEMS_MAX.drafts).default([]),
    ruleIds: z.array(z.string().min(1).max(40)).max(PLAYBOOK_ITEMS_MAX.rules).default([]),
    landingPageIds: z.array(z.string().min(1).max(40)).max(PLAYBOOK_ITEMS_MAX.landingPages).default([]),
    routing: z.boolean().default(false),
    conversions: z.boolean().default(false),
    alerts: z.boolean().default(false),
    onboardingTemplateId: z.string().min(1).max(40).nullable().default(null),
    clientUpdates: z.boolean().default(false),
  }),
  /** The source client's own words to turn into placeholders */
  placeholders: z
    .object({ client_name: literal, city: literal, website_url: literal, landing_url: literal, monthly_budget: z.number().positive().max(1e12).nullable().optional() })
    .default({}),
  variables: z.array(playbookVariableSchema).max(20).default([]),
});
export type PlaybookCaptureInput = z.input<typeof playbookCaptureSchema>;

export const playbookUpdateSchema = z.object({
  name: z.string().trim().min(2, "Name the playbook").max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  /** Changing variables or removing items saves a new version */
  variables: z.array(playbookVariableSchema).max(20).optional(),
  removeItems: z.array(z.string().max(80)).max(200).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const PLAYBOOK_CONFLICT_CHOICES = ["skip", "rename", "replace"] as const;
export type PlaybookConflictChoice = (typeof PLAYBOOK_CONFLICT_CHOICES)[number];

export const playbookApplySchema = z.object({
  workspaceId: z.string().min(1).max(40),
  /** Defaults to the latest */
  version: z.number().int().min(1).optional(),
  variables: z.record(z.string().max(40), z.union([z.string().max(500), z.number(), z.null()])).default({}),
  /** Items left out (keys from the preview) */
  exclude: z.array(z.string().max(80)).max(300).default([]),
  /** What to do where something with the same name already exists: per item key, else `onConflict` */
  conflicts: z.record(z.string().max(80), z.enum(PLAYBOOK_CONFLICT_CHOICES)).default({}),
  onConflict: z.enum(["skip", "rename"]).default("skip"),
});
export type PlaybookApplyInput = z.input<typeof playbookApplySchema>;

// ───────── DTOs ─────────

export interface PlaybookSummaryDTO {
  id: string;
  name: string;
  description: string | null;
  builtIn: boolean;
  latestVersion: number;
  counts: Partial<Record<PlaybookSection, number>>;
  variables: PlaybookVariable[];
  timesApplied: number;
  /** Already applied to the workspace the list was asked for (only set when one was given) */
  appliedHere?: boolean;
  updatedAt: string | null;
  createdBy: string | null;
}

export interface PlaybookVersionDTO {
  version: number;
  note: string | null;
  sourceWorkspace: string | null;
  createdBy: string | null;
  createdAt: string | null;
  items: PlaybookItemRef[];
  placeholders: string[];
}

export interface PlaybookDetailDTO extends PlaybookSummaryDTO {
  versions: PlaybookVersionDTO[];
  content: PlaybookContent;
  applications: { workspaceId: string | null; workspace: string | null; version: number | null; created: number; by: string | null; at: string }[];
}

export type PlaybookPlanAction = "create" | "rename" | "replace" | "skip" | "unavailable";

export interface PlaybookPlanItem extends PlaybookItemRef {
  action: PlaybookPlanAction;
  /** Name it will get (after a rename) */
  finalName: string | null;
  /** Something with this name already exists in the workspace */
  conflict: boolean;
  /** Choices for the conflict (singletons: skip / replace; lists: skip / rename) */
  choices: PlaybookConflictChoice[];
  reason: string | null;
  /** What it will look like once created ("Off", "Draft, not published") */
  state: string | null;
}

export interface PlaybookPreviewDTO {
  playbookId: string;
  version: number;
  workspaceId: string;
  variables: PlaybookVariable[];
  /** Values used (typed, or defaults from the workspace) */
  values: Record<string, string | number>;
  errors: Record<string, string>;
  /** Placeholders with no value, left as {{name}} in the text */
  missing: string[];
  items: PlaybookPlanItem[];
  counts: { create: number; skip: number; unavailable: number };
}

export interface PlaybookApplyResultDTO extends PlaybookPreviewDTO {
  created: { key: string; section: PlaybookSection; name: string; id: string | null; href: string | null }[];
}

// ───────── Built-in starter playbooks ─────────

export const BUILTIN_PLAYBOOK_PREFIX = "builtin:";
export const isBuiltinPlaybookId = (id: string) => id.startsWith(BUILTIN_PLAYBOOK_PREFIX);

interface BuiltinPlaybook {
  id: string;
  name: string;
  description: string;
  variables: PlaybookVariable[];
  content: () => PlaybookContent;
}

/** A builder draft (no ad account yet) whose campaign name and budget are placeholders. */
function starterDraft(platform: Platform, setup: Record<string, unknown>, campaignName: string, budgetToken: string): Record<string, unknown> {
  const d: BuilderDraft = newDraft(builderSpec(platform), "", setup, campaignName);
  const setBudget = (values: Record<string, unknown>) => {
    if ("budget" in values) values.budget = budgetToken;
  };
  setBudget(d.campaign);
  for (const g of d.adGroups) setBudget(g.values);
  return d as unknown as Record<string, unknown>;
}

const templateRule = (name: string, requireApproval = true): Record<string, unknown> | null => {
  const t = RULE_TEMPLATES.find((r) => r.name === name);
  return t ? { ...t.rule, name, isActive: false, requireApproval } : null;
};

function rulesFrom(names: string[]): PlaybookRule[] {
  return names.flatMap((n, i) => {
    const rule = templateRule(n);
    return rule ? [{ key: `r${i + 1}`, name: n, rule }] : [];
  });
}

function leadPage(title: string, slug: string, subheading: string): PlaybookLandingPage {
  const content: LandingContent = starterContent("lead", title);
  const hero = content.blocks.find((b) => b.type === "hero");
  if (hero && hero.type === "hero") hero.data.subheading = subheading;
  return { key: "p1", title, slug, content: content as unknown as Record<string, unknown> };
}

const stageMappings = (overrides: Partial<ConversionMappings> = {}): PlaybookConversion["mappings"] => ({ ...DEFAULT_CONVERSION_MAPPINGS, ...overrides });

export const BUILTIN_PLAYBOOKS: BuiltinPlaybook[] = [
  {
    id: `${BUILTIN_PLAYBOOK_PREFIX}local-lead-gen`,
    name: "Local lead gen – Meta + Google",
    description: "For local service businesses: a Meta lead campaign and a Google Search campaign (40/60 of the budget), a lead form page, lead routing with a 5/15/60 minute SLA and an instant email reply, guard-rail rules that ask first, weekly client updates and the usual onboarding checklist.",
    variables: [{ key: "service", label: "Main service", type: "text", required: true, defaultValue: null, help: "What the client sells, e.g. “AC repair”." }],
    content: () => ({
      drafts: [
        { key: "d1", name: "{{client_name}} – Leads – Meta", platform: "META", payload: starterDraft("META", { objective: "OUTCOME_LEADS" }, "{{client_name}} – {{service}} leads – {{city}}", "{{daily_budget*0.4}}") },
        { key: "d2", name: "{{client_name}} – Search – Google", platform: "GOOGLE", payload: starterDraft("GOOGLE", { goal: "LEADS", campaignType: "SEARCH" }, "{{client_name}} – {{service}} search – {{city}}", "{{daily_budget*0.6}}") },
      ],
      rules: rulesFrom(["Pause campaigns with high cost per conversion", "Spending but not converting", "Alert on rising CPC"]),
      routing: {
        settings: {
          slaMinutes: [5, 15, 60],
          whatsappTemplate: null,
          whatsappLanguage: "en",
          whatsappTemplateName: false,
          whatsappRequireConsent: true,
          emailSubject: "Thanks for contacting {{client_name}}",
          emailBody: "Hi {{name}},\n\nThanks for asking about {{service}} in {{city}}. Someone from {{client_name}} will call you shortly.\n\nTeam {{client_name}}",
          duplicateWindowHours: 24,
          spamSignal: false,
          wasRoutingOn: true,
          wasSlaOn: true,
          wasWhatsappReplyOn: false,
          wasEmailReplyOn: true,
        },
        rules: [{ key: "rr1", name: "Everyone in turn", conditions: [], userIds: [] }],
      },
      landingPages: [leadPage("{{service}} in {{city}} – {{client_name}}", "enquiry", "Tell us what you need and {{client_name}} will call you back today.")],
      conversions: [{ platform: "META", mappings: stageMappings() }],
      alerts: { anomalyEnabled: true, anomalySpikeRatio: 2, anomalyDeadDays: 3, digestDaily: true, digestWeekly: true },
      onboarding: { name: "Local lead gen", requiredSteps: ["business", "goals", "brand", "ad_access", "tracking"], platforms: ["META", "GOOGLE"] },
      clientUpdates: { frequency: "weekly", dayOfWeek: 1, dayOfMonth: 1, hour: 10, minute: 0, language: "en", reviewMode: "review", channels: ["email"], milestones: ["campaign_live", "budget_80", "goal_reached"] },
    }),
  },
  {
    id: `${BUILTIN_PLAYBOOK_PREFIX}ecommerce-sales`,
    name: "Ecommerce sales",
    description: "For online stores: a Meta sales campaign and Google Performance Max (50/50), ROAS guard-rail rules that ask first, purchase-focused lead stage events, monthly client updates with sale spikes, and an onboarding checklist with tracking.",
    variables: [{ key: "store_name", label: "Store name", type: "text", required: false, defaultValue: null, help: "Shown in ad names; defaults to the client name if empty." }],
    content: () => ({
      drafts: [
        { key: "d1", name: "{{client_name}} – Sales – Meta", platform: "META", payload: starterDraft("META", { objective: "OUTCOME_SALES" }, "{{client_name}} – Sales – Advantage+", "{{daily_budget*0.5}}") },
        { key: "d2", name: "{{client_name}} – Performance Max", platform: "GOOGLE", payload: starterDraft("GOOGLE", { goal: "SALES", campaignType: "PERFORMANCE_MAX" }, "{{client_name}} – PMax – Sales", "{{daily_budget*0.5}}") },
      ],
      rules: rulesFrom(["Pause campaigns with poor ROAS", "Scale winning campaigns", "Trim budget on weak ROAS", "Spending but not converting"]),
      routing: null,
      landingPages: [],
      conversions: [{ platform: "META", mappings: stageMappings({ WON: { send: true, event: "Purchase", value: null } }) }],
      alerts: { anomalyEnabled: true, anomalySpikeRatio: 2, anomalyDeadDays: 2, digestDaily: true, digestWeekly: true },
      onboarding: { name: "Ecommerce", requiredSteps: ["business", "goals", "brand", "ad_access", "tracking"], platforms: ["META", "GOOGLE"] },
      clientUpdates: { frequency: "monthly", dayOfWeek: 1, dayOfMonth: 2, hour: 10, minute: 0, language: "en", reviewMode: "review", channels: ["email"], milestones: ["campaign_live", "budget_80", "goal_reached", "spike"] },
    }),
  },
];

export const builtinPlaybook = (id: string) => BUILTIN_PLAYBOOKS.find((p) => p.id === id) ?? null;

/** A rule from a playbook (after its placeholders are filled), checked like one made in the app, switched off and for all campaigns. */
export function playbookRuleInput(rule: Record<string, unknown>, name: string): { ok: true; rule: RuleInput } | { ok: false; reason: string } {
  const scope = (rule.scope ?? {}) as Record<string, unknown>;
  const parsed = ruleSchema.safeParse({ ...rule, name, isActive: false, scope: { ...scope, campaignIds: [] } });
  if (!parsed.success) return { ok: false, reason: parsed.error.issues[0]?.message ?? "The rule isn't valid" };
  return { ok: true, rule: parsed.data };
}

/** "Diwali offer" → "Diwali offer (2)", then (3)… until `taken` doesn't have it. */
export function nextFreeName(base: string, taken: (name: string) => boolean, max = 120): string {
  for (let i = 2; i < 1000; i++) {
    const suffix = ` (${i})`;
    const candidate = `${base.slice(0, max - suffix.length)}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
  return `${base.slice(0, max - 9)} (${Date.now().toString(36).slice(-5)})`;
}

/** "diwali-offer" → "diwali-offer-2", then -3… until free (landing page addresses). */
export function nextFreeSlug(base: string, taken: (slug: string) => boolean): string {
  const clean = base.replace(/-\d+$/, "").slice(0, 55) || "page";
  for (let i = 2; i < 1000; i++) if (!taken(`${clean}-${i}`)) return `${clean}-${i}`;
  return `${clean}-${Date.now().toString(36).slice(-4)}`;
}

/** Placeholder-safe page address: lower case, dashes, from a filled-in title or slug. */
export function slugify(v: string): string {
  return (
    v
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .replace(/[_\s]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "page"
  );
}

export const isBuiltinVariable = (key: string) => BUILTIN_KEYS.has(key);
