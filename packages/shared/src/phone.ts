/**
 * Phone numbers, read with libphonenumber-js (Google's libphonenumber metadata, "max" set: exact number ranges and
 * mobile / landline types per country). https://gitlab.com/catamphetamine/libphonenumber-js
 *
 * A number typed without a country code takes the workspace's: an explicit country (ISO 3166 code, e.g. "IN") when
 * there is one, else the calling code of its time zone (callingCodeOfZone). "+" or "00" in front means international.
 */
import { getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from "libphonenumber-js/max";

export interface PhoneDefaults {
  /** ISO 3166-1 alpha-2 country, when the workspace names one */
  country?: string | null;
  /** Calling code without "+", e.g. "91" (from the time zone) */
  callingCode?: string | null;
}

export interface ParsedPhone {
  /** E.164 digits without the "+" (what Meta matches on and WhatsApp sends to); null when it can't be a number */
  digits: string | null;
  callingCode: string | null;
  /** ISO country of the number, when the number settles it */
  country: string | null;
  /** The number without the country code */
  national: string | null;
  /** In a range the country actually uses */
  valid: boolean;
  /** Has a length the country uses (valid numbers are always possible) */
  possible: boolean;
  type: string | null;
  /** Written with "+" or "00" */
  international: boolean;
  /** Why it isn't valid, in words */
  reason: string | null;
}

const COUNTRY_RE = /^[A-Z]{2}$/;
/** The reason for a number typed without a country code when the workspace has no country to read it by. */
export const NO_COUNTRY = "The phone number has no country code";
const CODE_RE = /^\d{1,3}$/;

/** Parses a phone number. Null for an empty value. Never throws. */
export function parsePhone(raw: string | null | undefined, defaults: PhoneDefaults | string | null = null): ParsedPhone | null {
  const t = raw?.trim();
  if (!t) return null;
  const d = typeof defaults === "string" ? { callingCode: defaults } : (defaults ?? {});
  const fail = (reason: string, extra: Partial<ParsedPhone> = {}): ParsedPhone => ({ digits: null, callingCode: null, country: null, national: null, valid: false, possible: false, type: null, international: false, reason, ...extra });
  if (/[a-z]/i.test(t.replace(/\s*(ext|x)\.?\s*\d+$/i, ""))) return fail("The phone number has letters in it");
  // "00" is the international prefix in most countries; libphonenumber only reads it with the right default country.
  const international = t.startsWith("+") || /^\D*00/.test(t);
  const text = international && !t.startsWith("+") ? `+${t.replace(/^\D*00/, "")}` : t;
  const country = d.country && COUNTRY_RE.test(d.country.toUpperCase()) ? (d.country.toUpperCase() as CountryCode) : undefined;
  const opts = international ? {} : country ? { defaultCountry: country } : d.callingCode && CODE_RE.test(d.callingCode) ? { defaultCallingCode: d.callingCode } : null;
  const all = text.replace(/\D/g, "");
  if (all.length < 6 || all.length > 17) return fail("The phone number is too short or too long", { international });
  if (!opts) return fail(NO_COUNTRY, { international });
  const p = parsePhoneNumberFromString(text, opts);
  if (!p) return fail("The phone number is too short or too long", { international });
  const digits = p.number.slice(1);
  const base = { digits, callingCode: p.countryCallingCode, country: p.country ?? null, national: p.nationalNumber, international, type: p.getType() ?? null };
  if (p.isValid()) return { ...base, valid: true, possible: true, reason: null };
  const length = validatePhoneNumberLength(text, opts);
  const possible = !length && p.isPossible();
  const reason =
    length === "TOO_SHORT" || length === "TOO_LONG" || length === "INVALID_LENGTH" || !possible
      ? `A +${p.countryCallingCode} number can't have ${p.nationalNumber.length} digits after the country code`
      : `That isn't a valid +${p.countryCallingCode} mobile or landline number`;
  return { ...base, valid: false, possible, reason };
}

/**
 * The number to write to on WhatsApp (E.164 digits, no "+"), or null when it can't be one. A valid number, or an
 * international one (+ / 00) of a possible length: numbers typed in full are kept as they are, the way Meta reads them.
 */
export function whatsappNumberOf(raw: string | null | undefined, defaults: PhoneDefaults | string | null = null): string | null {
  const p = parsePhone(raw, defaults);
  if (!p?.digits) return null;
  if (p.valid) return p.digits;
  return p.international && p.possible && p.digits.length >= 8 && p.digits.length <= 15 ? p.digits : null;
}

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();

/** Words a "region" routing condition can match a phone on: the country code ("IN"), its name ("India") and "+91". */
export function phoneRegionTerms(raw: string | null | undefined, defaults: PhoneDefaults | string | null = null): string[] {
  const p = parsePhone(raw, defaults);
  if (!p?.valid || !p.callingCode) return [];
  const out = [`+${p.callingCode}`];
  if (p.country) {
    out.push(p.country);
    const name = regionNames?.of(p.country);
    if (name && name !== p.country) out.push(name);
  }
  return out;
}

/** The calling code of an ISO country ("IN" → "91"), or null for one libphonenumber doesn't know. */
export function countryCallingCodeOf(country: string | null | undefined): string | null {
  const c = country?.trim().toUpperCase();
  if (!c || !COUNTRY_RE.test(c) || !isSupportedCountry(c)) return null;
  return getCountryCallingCode(c as CountryCode);
}

/** The workspace's home calling code: its country's, else the time zone's. */
export const callingCodeOfDefaults = (d: PhoneDefaults | string | null | undefined): string | null =>
  typeof d === "string" ? d : (countryCallingCodeOf(d?.country) ?? d?.callingCode ?? null);
