/**
 * Spec-driven value checks for anything that writes builder drafts without a person at the form (the campaign
 * agent, AI fills): every proposed value is checked and clipped against its builder field — text limits, number
 * ranges, options, account assets, targeting shapes, keywords, media from the library — before it lands in a
 * draft. Values that can't be made valid are left out and reported, never written half-right.
 */
import {
  isVisible,
  levelFields,
  resolveOptions,
  type AdScheduleValue,
  type BuilderOptions,
  type Field,
  type FieldContext,
  type KeywordValue,
  type LevelSpec,
  type TargetingValue,
  type Values,
} from "@ashniva/shared";

export interface FillContext {
  /** The draft around the level being filled (the level's own slot is replaced as values land). */
  ctx: FieldContext;
  /** Pages, pixels, lead forms… of the ad account; accountOption values must be one of these ids. */
  accountOptions?: BuilderOptions;
  /** Creative-library ids that exist in the workspace; media values must be among them. */
  mediaIds?: ReadonlySet<string>;
}

export type Coerced = { ok: true; value: unknown } | { ok: false; reason: string };

export type LevelSlot = "campaign" | "adGroup" | "ad";

const ok = (value: unknown): Coerced => ({ ok: true, value });
const no = (reason: string): Coerced => ({ ok: false, reason });

/** Cuts text at a word boundary to fit a hard limit. */
function fitText(text: string, max: number) {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, "");
}

const URL_OK = /^https?:\/\/[^\s/?#]+\.[^\s/?#]{2,}(?:[/?#]\S*)?$/i;

/** "acme.in/sale" → "https://acme.in/sale"; null when it isn't a web address. */
export function normalizeUrl(raw: string): string | null {
  const t = raw.trim().replace(/[),.;]+$/, "");
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : /^[\w-]+(\.[\w-]+)+(?:[/?#]|$)/.test(t) ? `https://${t}` : null;
  return withScheme && URL_OK.test(withScheme) ? withScheme : null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

function asStringList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.map((v) => (typeof v === "string" ? v : v && typeof v === "object" && "text" in v ? String((v as { text?: unknown }).text ?? "") : "")).filter((s) => typeof s === "string");
}

function optionValue(options: { value: string; label: string }[], value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return null;
  const s = String(value).trim();
  const hit = options.find((o) => o.value === s) ?? options.find((o) => o.value.toLowerCase() === s.toLowerCase() || o.label.toLowerCase() === s.toLowerCase());
  return hit?.value ?? null;
}

/** "\"red shoes\"" → PHRASE, "[red shoes]" → EXACT, plain → the given match type. */
function keywordOf(raw: unknown, fallback: KeywordValue["matchType"]): KeywordValue | null {
  let text: string;
  let matchType: string = fallback;
  if (typeof raw === "string") text = raw;
  else if (raw && typeof raw === "object" && typeof (raw as { text?: unknown }).text === "string") {
    text = (raw as { text: string }).text;
    if (typeof (raw as { matchType?: unknown }).matchType === "string") matchType = String((raw as { matchType: string }).matchType).toUpperCase();
  } else return null;
  text = text.trim();
  if (/^\[.*\]$/.test(text)) {
    text = text.slice(1, -1);
    matchType = "EXACT";
  } else if (/^".*"$/.test(text)) {
    text = text.slice(1, -1);
    matchType = "PHRASE";
  }
  text = text.replace(/[!@%^*()={};~`<>?\\|]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (!text) return null;
  return { text: fitText(text, 80), matchType: matchType as KeywordValue["matchType"] };
}

/** One value checked and clipped against its field. */
export function coerceField(field: Field, value: unknown, fc: FillContext): Coerced {
  switch (field.type) {
    case "info":
      return no("Info fields hold no value.");
    case "text":
    case "textarea":
    case "url": {
      if (value == null) return ok("");
      if (typeof value !== "string" && typeof value !== "number") return no("Expected text.");
      let s = String(value).replace(/\s+/g, field.type === "textarea" ? " " : " ").trim();
      if (!s) return ok("");
      if (field.type === "url") {
        const url = normalizeUrl(s);
        if (!url) return no("Not a web address.");
        s = url;
        if (field.maxLength && s.length > field.maxLength) return no(`Longer than ${field.maxLength} characters.`);
        return ok(s);
      }
      if (field.maxLength) s = fitText(s, field.maxLength);
      if (field.minLength && s.length < field.minLength) return no(`Shorter than ${field.minLength} characters.`);
      return ok(s);
    }
    case "textList": {
      const seen = new Set<string>();
      const items: string[] = [];
      for (const raw of asStringList(value)) {
        const t = fitText(raw, field.maxLength);
        if (!t || seen.has(t.toLowerCase())) continue;
        seen.add(t.toLowerCase());
        items.push(t);
        if (items.length >= field.max) break;
      }
      return ok(field.pinnable ? items.map((text) => ({ text, pin: null })) : items);
    }
    case "number":
    case "money":
    case "percent": {
      if (value === "" || value == null) return ok(null);
      const n = typeof value === "number" ? value : Number(String(value).replace(/[,₹$\s]/g, ""));
      if (!Number.isFinite(n)) return no("Not a number.");
      let v = n;
      if (field.min != null && v < field.min) v = field.min;
      if (field.max != null && v > field.max) v = field.max;
      if (field.step) v = Math.round(v / field.step) * field.step;
      v = field.type === "money" ? Math.round(v * 100) / 100 : Math.round(v * 1e6) / 1e6;
      return ok(v);
    }
    case "select":
    case "radio":
    case "cards":
    case "segmented": {
      const hit = optionValue(resolveOptions(field, fc.ctx), value);
      return hit == null ? no("Not one of the options.") : ok(hit);
    }
    case "multiSelect":
    case "chips":
    case "checkboxes": {
      const options = resolveOptions(field, fc.ctx);
      const list = Array.isArray(value) ? value : value == null ? [] : [value];
      const out = [...new Set(list.map((v) => optionValue(options, v)).filter((v): v is string => v != null))];
      return ok(field.max ? out.slice(0, field.max) : out);
    }
    case "toggle": {
      if (typeof value === "boolean") return ok(value);
      if (value === "true" || value === "false") return ok(value === "true");
      return no("Expected on or off.");
    }
    case "date":
    case "datetime": {
      if (value == null || value === "") return ok(null);
      if (typeof value !== "string") return no("Expected a date.");
      const s = value.trim();
      const day = s.slice(0, 10);
      if (!DATE_RE.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return no("Not a date.");
      if (field.type === "date") return ok(day);
      return ok(DATETIME_RE.test(s.slice(0, 16)) ? s.slice(0, 16) : `${day}T00:00`);
    }
    case "accountOption": {
      const options = fc.accountOptions?.[field.source];
      if (!options) return no("The account's options aren't known.");
      const ids = new Set(options.map((o) => o.id));
      if (field.multiple) {
        const list = (Array.isArray(value) ? value : value == null ? [] : [value]).map(String).filter((id) => ids.has(id));
        return ok([...new Set(list)]);
      }
      if (value == null || value === "") return ok("");
      return ids.has(String(value)) ? ok(String(value)) : no("Not one of the account's options.");
    }
    case "targeting": {
      const list = (Array.isArray(value) ? value : []).filter(
        (v): v is TargetingValue => Boolean(v) && typeof v === "object" && typeof (v as TargetingValue).id === "string" && typeof (v as TargetingValue).name === "string" && (v as TargetingValue).id.trim() !== "",
      );
      const seen = new Set<string>();
      const out: TargetingValue[] = [];
      for (const t of list) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        out.push({ id: t.id, name: fitText(t.name, 200), ...(t.type ? { type: t.type } : {}), ...(t.countryCode ? { countryCode: t.countryCode } : {}), ...(t.exclude && field.allowExclude ? { exclude: true } : {}) });
      }
      return ok(field.max ? out.slice(0, field.max) : out);
    }
    case "keywords": {
      const fallback = field.matchTypes.includes("PHRASE") ? "PHRASE" : field.matchTypes[0]!;
      const seen = new Set<string>();
      const out: KeywordValue[] = [];
      for (const raw of Array.isArray(value) ? value : []) {
        const k = keywordOf(raw, fallback);
        if (!k) continue;
        if (!field.matchTypes.includes(k.matchType)) k.matchType = fallback;
        const id = `${k.matchType}:${k.text}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(k);
        if (out.length >= field.max) break;
      }
      return ok(out);
    }
    case "ageRange": {
      const v = value as { min?: unknown; max?: unknown } | null;
      const a = Number(v?.min);
      const b = Number(v?.max);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return no("Expected a minimum and maximum age.");
      const clamp = (n: number) => Math.min(field.max, Math.max(field.min, Math.round(n)));
      const [lo, hi] = [clamp(Math.min(a, b)), clamp(Math.max(a, b))];
      return ok({ min: lo, max: hi });
    }
    case "placements": {
      const v = value as { mode?: unknown; items?: unknown } | null;
      const known = new Set(field.groups.flatMap((g) => g.items.map((i) => i.value)));
      const items = [...new Set((Array.isArray(v?.items) ? v.items : []).map(String).filter((i) => known.has(i)))];
      if (v?.mode === "MANUAL" && items.length > 0) return ok({ mode: "MANUAL", items });
      return ok({ mode: "AUTO", items: [...known] });
    }
    case "media": {
      const list = (Array.isArray(value) ? value : value == null ? [] : [value]).map(String).filter((id) => !fc.mediaIds || fc.mediaIds.has(id));
      return ok([...new Set(list)].slice(0, field.max));
    }
    case "repeater": {
      const items = Array.isArray(value) ? value : [];
      const out: Values[] = [];
      for (const raw of items.slice(0, field.max)) {
        if (!raw || typeof raw !== "object") continue;
        const item: Values = {};
        let valid = true;
        for (const sub of field.fields) {
          if (sub.type === "info") continue;
          const r = coerceField(sub, (raw as Values)[sub.key], fc);
          if (r.ok) item[sub.key] = r.value;
          else if ((raw as Values)[sub.key] != null) valid = false;
        }
        if (valid) out.push(item);
      }
      return ok(out);
    }
    case "adSchedule": {
      const days = (value as AdScheduleValue | null)?.days;
      if (!days || typeof days !== "object") return ok({ days: {} });
      const out: AdScheduleValue["days"] = {};
      for (const d of DAYS) {
        const slots = (days as Record<string, unknown>)[d];
        if (!Array.isArray(slots)) continue;
        const good = slots
          .filter((s): s is [number, number] => Array.isArray(s) && s.length === 2 && s.every((n) => Number.isInteger(n)))
          .filter(([a, b]) => a >= 0 && b <= 24 && a < b);
        if (good.length) out[d] = good;
      }
      return ok({ days: out });
    }
  }
}

export interface FillResult {
  values: Values;
  applied: string[];
  rejected: { key: string; reason: string }[];
}

/**
 * Applies `proposed` values to one level, in the spec's field order, so a choice made early (e.g. the conversion
 * location) decides which later fields are visible. Proposals for unknown or hidden fields are reported, not written.
 */
export function fillFromSpec(level: LevelSpec, slot: LevelSlot, values: Values, proposed: Values, fc: FillContext): FillResult {
  const out: Values = { ...values };
  const applied: string[] = [];
  const rejected: { key: string; reason: string }[] = [];
  const known = new Map(levelFields(level).map((f) => [f.key, f]));
  for (const key of Object.keys(proposed)) if (!known.has(key)) rejected.push({ key, reason: "Not a field here." });
  const ctxNow = (): FieldContext => ({ ...fc.ctx, [slot]: out });
  for (const section of level.sections) {
    for (const field of section.fields) {
      if (!(field.key in proposed)) continue;
      const ctx = ctxNow();
      if (!isVisible(section, ctx) || !isVisible(field, ctx)) {
        rejected.push({ key: field.key, reason: "Hidden by the current choices." });
        continue;
      }
      const r = coerceField(field, proposed[field.key], { ...fc, ctx });
      if (r.ok) {
        out[field.key] = r.value;
        applied.push(field.key);
      } else rejected.push({ key: field.key, reason: r.reason });
    }
  }
  return { values: out, applied, rejected };
}

/**
 * Required account options (Facebook Page, pixel, app…) that are still empty get the account's first option, as
 * the builder form's auto-select does. Returns the keys it set.
 */
export function autoSelectAccountOptions(level: LevelSpec, slot: LevelSlot, values: Values, fc: FillContext): string[] {
  const set: string[] = [];
  for (const section of level.sections) {
    for (const field of section.fields) {
      if (field.type !== "accountOption") continue;
      const ctx: FieldContext = { ...fc.ctx, [slot]: values };
      if (!isVisible(section, ctx) || !isVisible(field, ctx)) continue;
      const current = values[field.key];
      const empty = current == null || current === "" || (Array.isArray(current) && current.length === 0);
      if (!empty || field.multiple) continue;
      const required = typeof field.required === "function" ? field.required(ctx) : Boolean(field.required);
      if (!required && !field.autoSelect) continue;
      const first = fc.accountOptions?.[field.source]?.[0];
      if (first) {
        values[field.key] = first.id;
        set.push(field.key);
      }
    }
  }
  return set;
}

/**
 * After values changed, choice fields whose value is no longer offered (e.g. the performance goal after the
 * conversion location changed) go back to their default, and newly visible fields get theirs — as the form does.
 */
export function settleChoices(level: LevelSpec, slot: LevelSlot, values: Values, fc: FillContext): string[] {
  const reset: string[] = [];
  for (const section of level.sections) {
    for (const field of section.fields) {
      const ctx: FieldContext = { ...fc.ctx, [slot]: values };
      if (!isVisible(section, ctx) || !isVisible(field, ctx)) continue;
      if (field.type !== "select" && field.type !== "radio" && field.type !== "segmented" && field.type !== "cards") continue;
      const options = resolveOptions(field, ctx);
      const current = values[field.key];
      if (current !== undefined && current !== "" && options.some((o) => o.value === current)) continue;
      if ((current === undefined || current === "") && field.type === "select" && field.default === undefined) continue;
      const def = field.default === undefined ? (field.type === "select" ? "" : options[0]?.value) : typeof field.default === "function" ? field.default(ctx) : field.default;
      const next = def && options.some((o) => o.value === def) ? def : (options[0]?.value ?? "");
      if (next !== current) {
        values[field.key] = next;
        reset.push(field.key);
      }
    }
  }
  return reset;
}
