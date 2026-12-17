/**
 * Decides whether two questions (English or Hinglish) ask the same thing, without any AI. Deliberately strict:
 * a wrong remembered answer is worse than one more AI call.
 */

/** Words that change nothing about what is asked. */
const FILLER = new Set(
  ("a an the is are am was be do does did i we you u me my our your to of for in on at and or it this that these those can could will would should please pls plz " +
    "there here any some how what which where " +
    "kya kia ka ki ke ko se me mein m main hai h hain ho hota hoti hote tha thi the kaise kese kaisey kon kaun konsa kaunsa kaha kahan kahaan " +
    "kare kar karu karun karo karna karne karte krna kru kre kro sakta sakte sakti skta skte skti sku muje mujhe mujhko hum humko apna apne apni yaha yahan wala wale wali vala " +
    "bhai sir ji bata batao btao batado btado chahiye chahta chahti").split(" "),
);

/** Spellings and synonyms folded into one word. */
const SAME: Record<string, string> = {
  jode: "connect", jodu: "connect", jodo: "connect", jodna: "connect", jodne: "connect", add: "connect", link: "connect", connected: "connect", connecting: "connect",
  bhul: "bhool",
  banaye: "create", banau: "create", banao: "create", banana: "create", bnaye: "create", bnao: "create", bnana: "create", make: "create", new: "create", naya: "create", nya: "create",
  hataye: "delete", hatao: "delete", hatana: "delete", remove: "delete", mitao: "delete",
  badle: "change", badlo: "change", badalna: "change", edit: "change", update: "change",
  dekhe: "see", dekhu: "see", dekhna: "see", dikhe: "see", dikhao: "see", show: "see", view: "see", check: "see",
  nahi: "not", ni: "not", nhi: "not", no: "not", cant: "not", cannot: "not",
  kyu: "why", kyun: "why", kyon: "why", q: "why",
  band: "pause", roke: "pause", roko: "pause", rokna: "pause", stop: "pause",
  aaj: "today", kal: "yesterday", hafte: "week", hafta: "week", mahine: "month", mahina: "month",
  kitna: "howmuch", kitne: "howmuch", kitni: "howmuch", many: "howmuch", much: "howmuch",
  leads: "lead", campaigns: "campaign", ads: "ad", rules: "rule", reports: "report", members: "member", pages: "page", alerts: "alert", workspaces: "workspace",
  dashboards: "dashboard", logins: "login", passwords: "password", password: "password", notifications: "notification", integrations: "integration", facebook: "meta", fb: "meta", insta: "instagram",
};

/** Words that must appear in both questions or neither: getting one of these wrong gives a wrong answer. */
const DECIDING = new Set(
  ("not why connect create delete change pause today yesterday week month last this meta google instagram reddit quora pinterest snapchat linkedin tiktok microsoft " +
    "lead campaign ad rule report member page alert workspace dashboard password login notification whatsapp crm billing token spend budget").split(" "),
);

export function questionWords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => SAME[w] ?? w)
    .filter((w) => w && !FILLER.has(w));
  return new Set(words);
}

/** 0 to 1. Zero when a deciding word differs. */
export function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  for (const w of new Set([...a, ...b])) if (a.has(w) !== b.has(w) && (DECIDING.has(w) || /\d/.test(w))) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

export const MATCH_AT = 0.75;

export function bestMatch<T>(question: string, items: T[], phrasings: (item: T) => string[]): T | null {
  const asked = questionWords(question);
  let best: { item: T; score: number } | null = null;
  for (const item of items) {
    for (const p of phrasings(item)) {
      const score = similarity(asked, questionWords(p));
      if (score >= MATCH_AT && (!best || score > best.score)) best = { item, score };
    }
  }
  return best?.item ?? null;
}
