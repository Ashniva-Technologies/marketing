/**
 * The words of a client update, without the database: the check that a text only uses numbers from its fact sheet,
 * the templated text used when AI can't (or may not) write it, the one-line WhatsApp version, the subject, the
 * email body and the milestone alerts. English, Hindi (Devanagari) and Hinglish (Hindi in Roman script).
 */
import { CLIENT_MILESTONES, type ClientMilestone, type ClientUpdateFacts, type ClientUpdateLanguage, type FactValue } from "@ashniva/shared";

/** The number check lives in @ashniva/shared (the review screen runs it too); re-exported for the server. */
export { allowedNumbers, numbersIn, unknownNumbers } from "@ashniva/shared";
import { esc } from "./mailer";

// ───────── Phrases ─────────

type Lang = ClientUpdateLanguage;
const pick = <T>(lang: Lang, en: T, hinglish: T, hi: T): T => (lang === "hi" ? hi : lang === "hinglish" ? hinglish : en);

export const SECTION_TITLES: Record<Lang, [string, string, string]> = {
  en: ["What happened", "Why", "What we'll do next"],
  hinglish: ["Is period mein kya hua", "Kyun hua", "Aage kya karenge"],
  hi: ["इस अवधि में क्या हुआ", "क्यों हुआ", "आगे क्या करेंगे"],
};

const change = (f: FactValue, lang: Lang) => {
  if (f.changePct == null || f.changePct === 0) return "";
  const up = f.changePct > 0;
  const n = Math.abs(f.changePct);
  return pick(lang, ` (${n}% ${up ? "more" : "less"} than the period before)`, ` (pichle period se ${n}% ${up ? "zyada" : "kam"})`, ` (पिछली अवधि से ${n}% ${up ? "ज़्यादा" : "कम"})`);
};

export interface NarrativeParts {
  happened: string;
  why: string;
  next: string;
}

/** The text used when AI isn't available or its answer failed a check. Only numbers from the facts, by construction. */
export function templateNarrative(f: ClientUpdateFacts, lang: Lang): NarrativeParts {
  const m = f.metrics;
  const happenedParts: string[] = [];
  happenedParts.push(
    pick(
      lang,
      `${f.period.label}: we spent ${m.spend.display} on ads${change(m.spend, lang)} and got ${m.leads.display} leads${change(m.leads, lang)}.`,
      `${f.period.label}: ads par ${m.spend.display} kharch hue${change(m.spend, lang)} aur ${m.leads.display} leads aaye${change(m.leads, lang)}.`,
      `${f.period.label}: विज्ञापनों पर ${m.spend.display} खर्च हुए${change(m.spend, lang)} और ${m.leads.display} लीड्स आईं${change(m.leads, lang)}.`,
    ),
  );
  if (m.costPerLead.value != null) {
    happenedParts.push(pick(lang, `Each lead cost ${m.costPerLead.display} on average.`, `Ek lead ka average kharch ${m.costPerLead.display} raha.`, `एक लीड की औसत लागत ${m.costPerLead.display} रही.`));
  }
  if (m.revenue.value != null && m.revenue.value > 0 && m.roas.value != null) {
    happenedParts.push(
      pick(lang, `Sales from ads were ${m.revenue.display}, a ROAS of ${m.roas.display}.`, `Ads se ${m.revenue.display} ki sales hui, ROAS ${m.roas.display}.`, `विज्ञापनों से ${m.revenue.display} की बिक्री हुई, ROAS ${m.roas.display}.`),
    );
  }
  const goal = f.goals?.items[0];
  if (goal) {
    happenedParts.push(
      pick(
        lang,
        `${goal.label} goal for the month: ${goal.actualDisplay} so far against ${goal.targetDisplay}.`,
        `Mahine ka ${goal.label} goal: abhi tak ${goal.actualDisplay}, target ${goal.targetDisplay}.`,
        `महीने का ${goal.label} लक्ष्य: अब तक ${goal.actualDisplay}, लक्ष्य ${goal.targetDisplay}.`,
      ),
    );
  }

  const whyParts: string[] = [];
  const top = f.topCampaigns[0];
  const bottom = f.bottomCampaigns[0];
  if (top) {
    const results = top.leads || top.conversions;
    whyParts.push(
      pick(
        lang,
        `${top.name} did best: ${results} results on ${top.spend}${top.costPerResult ? ` (${top.costPerResult} each)` : ""}.`,
        `${top.name} sabse achha chala: ${top.spend} mein ${results} results${top.costPerResult ? ` (${top.costPerResult} per result)` : ""}.`,
        `${top.name} सबसे अच्छा चला: ${top.spend} में ${results} नतीजे${top.costPerResult ? ` (${top.costPerResult} प्रति नतीजा)` : ""}.`,
      ),
    );
  }
  if (bottom && bottom.name !== top?.name) {
    const results = bottom.leads || bottom.conversions;
    whyParts.push(
      pick(
        lang,
        `${bottom.name} spent ${bottom.spend} for ${results} results, so it held the totals back.`,
        `${bottom.name} ne ${bottom.spend} kharch karke sirf ${results} results diye.`,
        `${bottom.name} ने ${bottom.spend} खर्च करके सिर्फ़ ${results} नतीजे दिए.`,
      ),
    );
  }
  if (f.changes.length) {
    const list = f.changes.slice(0, 3).map((c) => c.change).join("; ");
    whyParts.push(pick(lang, `Changes we made: ${list}.`, `Humne ye badlav kiye: ${list}.`, `हमने ये बदलाव किए: ${list}.`));
  }
  if (!whyParts.length) whyParts.push(pick(lang, "Results stayed close to the period before.", "Results pichle period ke aas-paas rahe.", "नतीजे पिछली अवधि के आसपास रहे."));

  let next: string;
  const behind = f.goals?.items.find((i) => i.onTrack === false);
  if (bottom && bottom.name !== top?.name) {
    next = pick(
      lang,
      `We will review ${bottom.name} and move budget towards ${top ? top.name : "the campaigns that bring leads"}.`,
      `Hum ${bottom.name} ko review karenge aur budget ${top ? top.name : "achhe campaigns"} ki taraf le jaayenge.`,
      `हम ${bottom.name} की समीक्षा करेंगे और बजट ${top ? top.name : "अच्छे कैंपेन"} की ओर ले जाएँगे.`,
    );
  } else if (f.pacing && f.pacing.status !== "on_track") {
    next = pick(
      lang,
      `${f.pacing.spentToDate} of the ${f.pacing.budget} monthly budget is spent, so we will ${f.pacing.status === "ahead" ? "slow spending down" : "spend a little faster"} to stay on plan.`,
      `Monthly budget ${f.pacing.budget} mein se ${f.pacing.spentToDate} kharch ho chuka hai, isliye hum kharch ${f.pacing.status === "ahead" ? "thoda dheema" : "thoda tez"} karenge.`,
      `मासिक बजट ${f.pacing.budget} में से ${f.pacing.spentToDate} खर्च हो चुका है, इसलिए हम खर्च ${f.pacing.status === "ahead" ? "थोड़ा धीमा" : "थोड़ा तेज़"} करेंगे.`,
    );
  } else if (behind) {
    next = pick(
      lang,
      `We will focus on the ${behind.label} goal: ${behind.actualDisplay} so far against ${behind.targetDisplay}.`,
      `Hum ${behind.label} goal par focus karenge: abhi ${behind.actualDisplay}, target ${behind.targetDisplay}.`,
      `हम ${behind.label} लक्ष्य पर ध्यान देंगे: अभी ${behind.actualDisplay}, लक्ष्य ${behind.targetDisplay}.`,
    );
  } else {
    next = pick(
      lang,
      "We will keep the budget on what works and keep testing new ads.",
      "Hum budget achhe chal rahe ads par rakhenge aur naye ads test karte rahenge.",
      "हम बजट अच्छे चल रहे विज्ञापनों पर रखेंगे और नए विज्ञापन आज़माते रहेंगे.",
    );
  }
  return { happened: happenedParts.join(" "), why: whyParts.join(" "), next };
}

export const joinNarrative = (p: NarrativeParts) => [p.happened, p.why, p.next].map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n");

/** The one line that goes into the WhatsApp template ({{3}}): no line breaks, at most 600 characters. */
export function shortLine(f: ClientUpdateFacts, lang: Lang): string {
  const m = f.metrics;
  const parts = [
    pick(lang, `${f.period.label}: ${m.spend.display} spent, ${m.leads.display} leads`, `${f.period.label}: ${m.spend.display} kharch, ${m.leads.display} leads`, `${f.period.label}: ${m.spend.display} खर्च, ${m.leads.display} लीड्स`),
  ];
  if (m.costPerLead.value != null) parts.push(pick(lang, `${m.costPerLead.display} per lead`, `${m.costPerLead.display} per lead`, `${m.costPerLead.display} प्रति लीड`));
  if (m.roas.value != null && (m.revenue.value ?? 0) > 0) parts.push(`ROAS ${m.roas.display}`);
  const goal = f.goals?.items.find((i) => i.key === "leads") ?? f.goals?.items[0];
  if (goal && goal.pct != null) parts.push(pick(lang, `${goal.label} goal ${goal.pct}% done`, `${goal.label} goal ${goal.pct}% poora`, `${goal.label} लक्ष्य ${goal.pct}% पूरा`));
  return oneLine(`${parts.join(", ")}.`, 600);
}

export const oneLine = (s: string, max: number) => {
  const t = s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

export function subjectFor(f: ClientUpdateFacts, lang: Lang): string {
  return pick(lang, `${f.workspace}: your update for ${f.period.label}`, `${f.workspace}: ${f.period.label} ka update`, `${f.workspace}: ${f.period.label} का अपडेट`);
}

/** "1 Dec – 7 Dec 2026" (one month: "1–7 Dec 2026"; a whole month: "November 2026"). */
export function periodLabel(from: string, to: string): string {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const month = (s: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts }).format(d(s));
  const last = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate();
  if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith("-01") && Number(to.slice(8)) === last) return month(from, { month: "long", year: "numeric" });
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${Number(to.slice(8))} ${month(to, { month: "short", year: "numeric" })}`;
  return `${month(from, { day: "numeric", month: "short" })} – ${month(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

// ───────── Email ─────────

const cell = "padding:6px 10px;border-bottom:1px solid #eef0f3;font-size:13px";

/** The email body: the three paragraphs (with headings when there are three), the key numbers and goal progress. */
export function updateEmailBody(opts: { text: string; facts: ClientUpdateFacts | null; lang: Lang; color?: string | null }): string {
  const color = /^#[0-9a-f]{3,8}$/i.test(opts.color ?? "") ? opts.color! : "#111827";
  const paragraphs = opts.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const titles = SECTION_TITLES[opts.lang];
  const narrative = paragraphs
    .map((p, i) => `${paragraphs.length === 3 ? `<p style="margin:16px 0 4px;font-weight:600;color:${color}">${esc(titles[i]!)}</p>` : ""}<p style="margin:0 0 10px">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const f = opts.facts;
  if (!f) return narrative;
  const m = f.metrics;
  const rows: [string, FactValue][] = [
    [pick(opts.lang, "Ad spend", "Ad spend", "विज्ञापन खर्च"), m.spend],
    [pick(opts.lang, "Leads", "Leads", "लीड्स"), m.leads],
    [pick(opts.lang, "Cost per lead", "Cost per lead", "प्रति लीड लागत"), m.costPerLead],
  ];
  if ((m.revenue.value ?? 0) > 0) rows.push([pick(opts.lang, "Sales", "Sales", "बिक्री"), m.revenue], ["ROAS", m.roas]);
  const before = pick(opts.lang, "Before", "Pehle", "पहले");
  const table = `<table style="border-collapse:collapse;width:100%;margin:18px 0 6px"><tr><td style="${cell};color:#868e96"></td><td style="${cell};color:#868e96;text-align:right">${esc(f.period.label)}</td><td style="${cell};color:#868e96;text-align:right">${before}</td></tr>${rows
    .map(([label, v]) => `<tr><td style="${cell}">${esc(label)}</td><td style="${cell};text-align:right;font-weight:600">${esc(v.display)}</td><td style="${cell};text-align:right;color:#868e96">${esc(v.previousDisplay ?? "—")}</td></tr>`)
    .join("")}</table>`;
  const goals = f.goals?.items.length
    ? `<p style="margin:18px 0 6px;font-weight:600">${esc(pick(opts.lang, "Goals this month", "Is mahine ke goals", "इस महीने के लक्ष्य"))}</p>${f.goals.items
        .map((g) => {
          const w = Math.max(0, Math.min(100, g.pct ?? 0));
          const bar = g.key === "cpl" || g.key === "roas" ? "" : `<div style="height:6px;background:#eef0f3;border-radius:3px;margin-top:4px"><div style="height:6px;width:${w}%;background:${color};border-radius:3px"></div></div>`;
          return `<div style="margin:0 0 10px;font-size:13px"><span>${esc(g.label)}</span> <b>${esc(g.actualDisplay)}</b> / ${esc(g.targetDisplay)}${g.pct != null && bar ? ` (${g.pct}%)` : ""}${bar}</div>`;
        })
        .join("")}`
    : "";
  // "What we changed" (Humne kya badla): the visible entries of the client-facing change log, with their reasons.
  const changes = f.changes?.length
    ? `<p style="margin:18px 0 6px;font-weight:600">${esc(CHANGES_TITLE[opts.lang])}</p><ul style="margin:0 0 10px;padding-left:18px">${f.changes
        .map((c) => `<li style="margin:0 0 6px;font-size:13px"><span style="color:#868e96">${esc(c.date)}</span> ${esc(c.change)}${c.reason ? `<br><span style="color:#495057">${esc(c.reason)}</span>` : ""}</li>`)
        .join("")}</ul>`
    : "";
  return `${narrative}${table}${goals}${changes}`;
}

export const CHANGES_TITLE: Record<Lang, string> = { en: "What we changed", hinglish: "Humne kya badla", hi: "हमने क्या बदला" };

// ───────── Milestones ─────────

export interface MilestoneData {
  type: ClientMilestone;
  /** campaign_live: the campaign; goal_reached: the goal; spike: leads or sales */
  name?: string;
  value?: string;
  target?: string;
  usual?: string;
  pct?: number;
  kind?: "leads" | "sales";
}

export const milestoneLabel = (t: ClientMilestone) => CLIENT_MILESTONES.find((m) => m.key === t)?.label ?? t;

/** The alert's text (code-written, so its numbers are always the real ones). */
export function milestoneText(d: MilestoneData, lang: Lang, workspace: string): { subject: string; text: string } {
  switch (d.type) {
    case "campaign_live":
      return {
        subject: pick(lang, `${workspace}: "${d.name}" is live`, `${workspace}: "${d.name}" live ho gaya`, `${workspace}: "${d.name}" लाइव हो गया`),
        text: pick(lang, `Your campaign "${d.name}" is now live and has spent ${d.value} so far.`, `Aapka campaign "${d.name}" live ho gaya hai, abhi tak ${d.value} kharch hua.`, `आपका कैंपेन "${d.name}" लाइव हो गया है, अब तक ${d.value} खर्च हुआ.`),
      };
    case "budget_80":
      return {
        subject: pick(lang, `${workspace}: ${d.pct}% of the monthly budget spent`, `${workspace}: monthly budget ka ${d.pct}% kharch`, `${workspace}: मासिक बजट का ${d.pct}% खर्च`),
        text: pick(lang, `${d.pct}% of this month's ad budget is spent: ${d.value} of ${d.target}.`, `Is mahine ke ad budget ka ${d.pct}% kharch ho gaya: ${d.target} mein se ${d.value}.`, `इस महीने के विज्ञापन बजट का ${d.pct}% खर्च हो गया: ${d.target} में से ${d.value}.`),
      };
    case "goal_reached":
      return {
        subject: pick(lang, `${workspace}: ${d.name} goal reached`, `${workspace}: ${d.name} goal poora`, `${workspace}: ${d.name} लक्ष्य पूरा`),
        text: pick(lang, `Goal reached: ${d.name} this month is ${d.value}, against a goal of ${d.target}.`, `Goal poora: is mahine ${d.name} ${d.value}, goal tha ${d.target}.`, `लक्ष्य पूरा: इस महीने ${d.name} ${d.value}, लक्ष्य था ${d.target}.`),
      };
    case "spike":
      return d.kind === "sales"
        ? {
            subject: pick(lang, `${workspace}: a big day for sales`, `${workspace}: sales ka bada din`, `${workspace}: बिक्री का बड़ा दिन`),
            text: pick(lang, `Big day: ${d.value} in sales yesterday, against a usual ${d.usual} a day.`, `Bada din: kal ${d.value} ki sales, aam taur par ${d.usual} roz.`, `बड़ा दिन: कल ${d.value} की बिक्री, आम तौर पर ${d.usual} रोज़.`),
          }
        : {
            subject: pick(lang, `${workspace}: a big day for leads`, `${workspace}: leads ka bada din`, `${workspace}: लीड्स का बड़ा दिन`),
            text: pick(lang, `Big day: ${d.value} leads yesterday, against a usual ${d.usual} a day.`, `Bada din: kal ${d.value} leads aaye, aam taur par ${d.usual} roz.`, `बड़ा दिन: कल ${d.value} लीड्स आईं, आम तौर पर ${d.usual} रोज़.`),
          };
  }
}
