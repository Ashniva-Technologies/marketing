/**
 * What Ashniva still needs to ask (only what can't be defaulted sensibly), and how answers — chip values or typed
 * text — turn back into brief fields. Pure functions; unit-tested.
 */
import { AGENT_MAX_QUESTIONS, AGENT_PLATFORMS, PLATFORM_INFO, type AgentBrief, type AgentPlatform, type AgentQuestion } from "@ashniva/shared";
import { cleanBrief, parseAge, parseBudget, parseDates, parsePhone } from "./brief";
import { normalizeUrl } from "./fill-from-spec";

export interface QuestionContext {
  /** Agent platforms with an ad account in this workspace. */
  connected: AgentPlatform[];
  currency: string;
  /** Country of the workspace (from its time zone / currency), for location chips. */
  countryCode: string;
  defaultPlatforms: AgentPlatform[];
  language: "en" | "hi" | "hinglish";
}

/** The Meta + Google platforms this brief will use (before the plan checks accounts). */
export function wantedPlatforms(brief: AgentBrief, ctx: Pick<QuestionContext, "connected" | "defaultPlatforms">): AgentPlatform[] {
  const asked = (brief.platforms ?? []).filter((p): p is AgentPlatform => (AGENT_PLATFORMS as readonly string[]).includes(p));
  if (brief.platforms?.length) return asked.filter((p) => ctx.connected.includes(p));
  const defaults = ctx.defaultPlatforms.filter((p) => ctx.connected.includes(p));
  return defaults.length ? defaults : ctx.connected;
}

const money = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString("en-IN")}`;
  }
};

/** Budget chips scaled to the currency: INR gets ₹500/₹1,000/day and ₹25,000 total. */
function budgetChoices(currency: string) {
  const unit = currency === "INR" ? 1 : ["USD", "EUR", "GBP", "CAD", "AUD", "SGD", "CHF"].includes(currency) ? 0.012 : ["AED", "SAR", "QAR", "MYR"].includes(currency) ? 0.05 : 1;
  const r = (n: number) => Math.max(1, Math.round(n * unit));
  return [
    { value: `${r(500)}:DAILY`, label: `${money(r(500), currency)}/day` },
    { value: `${r(1000)}:DAILY`, label: `${money(r(1000), currency)}/day` },
    { value: `${r(25000)}:TOTAL`, label: `${money(r(25000), currency)} total` },
  ];
}

const CITY_CHIPS: Record<string, string[]> = {
  IN: ["Delhi", "Mumbai", "Bengaluru", "Jaipur"],
  AE: ["Dubai", "Abu Dhabi"],
  US: ["New York", "California"],
  GB: ["London"],
};

const T = (lang: QuestionContext["language"], en: string, hinglish: string, hi?: string) => (lang === "en" ? en : lang === "hi" ? (hi ?? hinglish) : hinglish);

/** Words that tell age matters for who should see the ads. */
const AGE_HINT = /\b(students?|college|youth|young|teen|kids|children|parents|mothers?|moms?|senior|retired|bachch?e|yuva|budhe|naujawan)\b/i;

/** Questions for what is truly missing, most important first, at most AGENT_MAX_QUESTIONS. */
export function missingQuestions(brief: AgentBrief, ctx: QuestionContext): AgentQuestion[] {
  const q: AgentQuestion[] = [];
  const lang = ctx.language;
  const platforms = wantedPlatforms(brief, ctx);

  // Platforms named but none of them usable: ask which connected one to use instead.
  if (brief.platforms?.length && platforms.length === 0 && ctx.connected.length > 0) {
    const named = brief.platforms.map((p) => PLATFORM_INFO[p]?.name ?? p).join(", ");
    q.push({
      id: "platforms",
      field: "platforms",
      text: T(lang, `I can't build on ${named} from here yet. Which connected platform should I use?`, `${named} par main abhi yahan se nahi bana sakti. Kaunse connected platform par chalayein?`),
      choices: ctx.connected.map((p) => ({ value: p, label: PLATFORM_INFO[p].name })),
      allowText: false,
      multi: true,
    });
  }

  const goal = brief.goal ?? "LEADS";
  if (goal === "LEADS" && !brief.destination) {
    q.push({
      id: "destination",
      field: "destination",
      text: T(lang, "Where should people leave their details?", "Log apni details kahan dein?"),
      choices: [
        { value: "LEAD_FORM", label: T(lang, "Form on Facebook/Instagram", "Facebook/Instagram form") },
        { value: "WEBSITE", label: T(lang, "My website", "Meri website") },
        { value: "WHATSAPP", label: "WhatsApp" },
        { value: "CALL", label: T(lang, "Phone call", "Phone call") },
      ],
      allowText: false,
      multi: false,
    });
  }
  const destination = brief.destination ?? (goal === "LEADS" ? undefined : "WEBSITE");
  const needsSite = (destination === "WEBSITE" && ["SALES", "TRAFFIC", "LEADS"].includes(goal)) || platforms.includes("GOOGLE"); // asked together with the destination, not in a second round
  if (needsSite && !brief.websiteUrl) {
    const googleOnly = destination !== undefined && destination !== "WEBSITE" && platforms.includes("GOOGLE");
    q.push({
      id: "websiteUrl",
      field: "websiteUrl",
      text: googleOnly
        ? T(lang, "Google search ads need a website link. Which page should they open?", "Google search ads ko ek website link chahiye. Kaunsa page khole?")
        : T(lang, "Which website page should the ads open?", "Ads kaunsa website page kholein?"),
      choices: googleOnly ? [{ value: "SKIP_GOOGLE", label: T(lang, "Skip Google", "Google chhod do") }] : [],
      allowText: true,
      multi: false,
    });
  }
  if (destination === "CALL" && !brief.phone) {
    q.push({ id: "phone", field: "phone", text: T(lang, "Which phone number should people call?", "Log kis number par call karein?"), choices: [], allowText: true, multi: false });
  }
  if (!brief.budget) {
    q.push({ id: "budget", field: "budget", text: T(lang, "What's the budget?", "Budget kitna rakhein?"), choices: budgetChoices(ctx.currency), allowText: true, multi: false });
  }
  if (!brief.locations?.length) {
    const cities = CITY_CHIPS[ctx.countryCode] ?? [];
    const country = ctx.countryCode === "IN" ? "India" : ctx.countryCode;
    q.push({
      id: "locations",
      field: "locations",
      text: T(lang, "Where should the ads run?", "Ads kahan chalein?"),
      choices: [{ value: country, label: ctx.countryCode === "IN" ? T(lang, "All of India", "Poora India") : country }, ...cities.map((c) => ({ value: c, label: c }))],
      allowText: true,
      multi: true,
    });
  }
  if (brief.budget?.period === "TOTAL" && !brief.endDate) {
    q.push({
      id: "endDate",
      field: "endDate",
      text: T(lang, "Until when should it run?", "Kab tak chalayein?"),
      choices: [
        { value: "7d", label: T(lang, "7 days", "7 din") },
        { value: "15d", label: T(lang, "15 days", "15 din") },
        { value: "month", label: T(lang, "Till month end", "Mahine ke end tak") },
      ],
      allowText: true,
      multi: false,
    });
  }
  const hintText = [brief.product, brief.notes, ...(brief.interests ?? [])].filter(Boolean).join(" ");
  if (brief.ageMin == null && AGE_HINT.test(hintText)) {
    q.push({
      id: "age",
      field: "ageMin",
      text: T(lang, "Which age group?", "Kis umar ke log?"),
      choices: [
        { value: "18-24", label: "18–24" },
        { value: "25-34", label: "25–34" },
        { value: "35-44", label: "35–44" },
        { value: "18-65", label: T(lang, "All ages", "Sab umar") },
      ],
      allowText: true,
      multi: false,
    });
  }
  return q.slice(0, AGENT_MAX_QUESTIONS);
}

const splitPlaces = (s: string) =>
  s
    .split(/,|\/|;|\band\b|\baur\b|&|\n/i)
    .map((x) => x.trim())
    .filter((x) => x.length > 1 && x.length <= 120);

/**
 * Chip values or typed answers → brief fields. Unknown question ids are ignored; an answer that can't be read leaves
 * the field missing, so the same question comes back.
 */
export function applyAnswers(brief: AgentBrief, answers: Record<string, string | string[]>, today: string): AgentBrief {
  const next: Record<string, unknown> = { ...brief };
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(", ") : (v ?? "")).trim();
  for (const [id, raw] of Object.entries(answers)) {
    const text = one(raw);
    if (!text) continue;
    switch (id) {
      case "platforms": {
        const list = (Array.isArray(raw) ? raw : text.split(/[,\s]+/)).map((p) => p.trim().toUpperCase()).filter((p) => (AGENT_PLATFORMS as readonly string[]).includes(p));
        if (list.length) next.platforms = list;
        break;
      }
      case "destination":
        if (["LEAD_FORM", "WEBSITE", "WHATSAPP", "CALL"].includes(text.toUpperCase())) next.destination = text.toUpperCase();
        break;
      case "websiteUrl": {
        if (text.toUpperCase() === "SKIP_GOOGLE") {
          const current = (brief.platforms?.length ? brief.platforms : AGENT_PLATFORMS).filter((p) => p !== "GOOGLE");
          next.platforms = current.length ? current : ["META"];
          break;
        }
        const url = normalizeUrl(text);
        if (url) next.websiteUrl = url;
        break;
      }
      case "phone": {
        const phone = parsePhone(text);
        if (phone) next.phone = phone;
        break;
      }
      case "budget": {
        const chip = text.match(/^(\d+(?:\.\d+)?):(DAILY|TOTAL)$/);
        if (chip) next.budget = { amount: Number(chip[1]), period: chip[2] };
        else {
          // A bare number is read as money ("20000" → total).
          const b = parseBudget(/^\d[\d,.]*$/.test(text) ? `₹${text}` : text);
          if (b) next.budget = b;
        }
        break;
      }
      case "locations": {
        const names = (Array.isArray(raw) ? raw.flatMap(splitPlaces) : splitPlaces(text)).map((n) => (/^(all\s*of\s*)?india$|^poora\s*india$/i.test(n) ? "India" : n));
        if (names.length) next.locations = [...new Map(names.map((n) => [n.toLowerCase(), { name: n }])).values()].slice(0, 25);
        break;
      }
      case "endDate": {
        const preset = text.match(/^(\d{1,3})d$/);
        if (preset) next.endDate = addDaysIso(brief.startDate && brief.startDate > today ? brief.startDate : today, Number(preset[1]) - 1);
        else if (text === "month") next.endDate = parseDates("is mahine", today).endDate;
        else {
          const d = parseDates(/\b(tak|till|until)\b/i.test(text) || /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text} tak` : text, today);
          if (d.endDate) next.endDate = d.endDate;
          if (d.startDate && !brief.startDate) next.startDate = d.startDate;
        }
        if (!next.startDate) next.startDate = today;
        break;
      }
      case "age": {
        const m = text.match(/^(\d{2})-(\d{2})$/);
        const age = m ? { ageMin: Number(m[1]), ageMax: Number(m[2]) } : parseAge(`${text} saal`);
        if (age) Object.assign(next, age);
        break;
      }
      default:
        break;
    }
  }
  return cleanBrief(next);
}

function addDaysIso(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
