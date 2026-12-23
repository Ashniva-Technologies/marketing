/**
 * Predicted lead value: a small, explainable model per workspace.
 *
 * Every lead is turned into a handful of yes/no features (where it came from, how much of the form was filled,
 * how fast the team reached out, what the person did on the tracked site). A logistic regression learns one weight
 * per feature from the workspace's own labeled leads (Qualified or Won = good, Lost = bad). The score is the
 * predicted chance (0-100) that a lead turns good, and the reasons are the features that pushed it up or down most.
 * With too few labeled leads a fixed rule-based set of weights is used instead.
 *
 * Pure code: no database, no I/O. Trained and stored by @ashniva/core (lead-scoring.ts).
 */
import { z } from "zod";
import { isQualifiedStage } from "./lead-status-model";import type { LeadStatus } from "./dto";

/** Fewer labeled leads than this (or fewer than MIN_PER_CLASS good or bad ones) and the rules are used. */
export const MIN_LABELED_LEADS = 30;
export const MIN_PER_CLASS = 5;
/** A feature seen on fewer labeled leads than this gets no weight of its own (too little evidence). */
export const MIN_FEATURE_SUPPORT = 3;

/** What is known about a lead when it is scored. */
export interface LeadScoreInput {
  /** Ad platform (META, GOOGLE, …) or null for CRM / website / call leads */
  platform: string | null;
  /** The lead's source label (e.g. "fb", "ig", "Phone call", a CRM name) */
  source: string | null;
  campaign: string | null;
  /** Form answers with a value */
  formFieldsFilled: number;
  hasEmail: boolean;
  hasPhone: boolean;
  /** Minutes from arrival to the first status change; null = not contacted yet */
  minutesToFirstContact: number | null;
  /** Site behaviour of the visitor who became this lead (0 when the lead was never seen on a tracked site) */
  pagesViewed: number;
  visits: number;
  /** scoreIntent() of the visitor's journey, null when not seen on the site */
  intentScore: number | null;
  /** A phone call lead rather than a form */
  isCall: boolean;
  /** State / city / region from the form, or the phone's country */
  region: string | null;
}

export interface LeadScoreWeights {
  kind: "model" | "rules";
  bias: number;
  weights: Record<string, number>;
}

export interface LeadScoreReason {
  feature: string;
  label: string;
  /** Change in log-odds this feature caused: positive raises the score */
  impact: number;
}

export interface LeadScoreResult {
  score: number;
  reasons: LeadScoreReason[];
}

const clean = (v: string | null | undefined, max = 60) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, max);

function bucket(n: number, edges: [number, string][], last: string) {
  for (const [edge, label] of edges) if (n <= edge) return label;
  return last;
}

/** The yes/no features of a lead, as keys. */
export function leadFeatures(input: LeadScoreInput): string[] {
  const f: string[] = [];
  f.push(`platform:${input.platform ?? "none"}`);
  const source = clean(input.source, 40);
  if (source) f.push(`source:${source}`);
  const campaign = clean(input.campaign);
  if (campaign) f.push(`campaign:${campaign}`);
  f.push(`fields:${bucket(input.formFieldsFilled, [[2, "0-2"], [5, "3-5"]], "6+")}`);
  if (input.hasEmail) f.push("email");
  if (input.hasPhone) f.push("phone");
  if (input.minutesToFirstContact != null) {
    f.push(`contact:${bucket(input.minutesToFirstContact, [[15, "15m"], [60, "1h"], [1440, "1d"]], "later")}`);
  }
  if (input.visits > 0 || input.pagesViewed > 0) {
    f.push(`pages:${bucket(input.pagesViewed, [[2, "1-2"], [5, "3-5"]], "6+")}`);
    f.push(`visits:${bucket(input.visits, [[1, "1"], [3, "2-3"]], "4+")}`);
  } else {
    f.push("site:none");
  }
  if (input.intentScore != null) f.push(`intent:${input.intentScore >= 60 ? "hot" : input.intentScore >= 30 ? "warm" : "cold"}`);
  f.push(input.isCall ? "call" : "form");
  const region = clean(input.region, 40);
  if (region) f.push(`region:${region}`);
  return f;
}

const PLATFORM_NAMES: Record<string, string> = {
  META: "Meta",
  GOOGLE: "Google",
  LINKEDIN: "LinkedIn",
  MICROSOFT: "Microsoft",
  TIKTOK: "TikTok",
  SNAPCHAT: "Snapchat",
  PINTEREST: "Pinterest",
  X: "X",
};

/** A feature key in words, for the "why" list. */
export function featureLabel(key: string): string {
  const [kind, ...rest] = key.split(":");
  const v = rest.join(":");
  switch (kind) {
    case "platform":
      return v === "none" ? "Came from a CRM, website or call" : `Came from ${PLATFORM_NAMES[v] ?? v} ads`;
    case "source":
      return `Source “${v}”`;
    case "campaign":
      return `Campaign “${v}”`;
    case "fields":
      return `Filled ${v} form fields`;
    case "email":
      return "Gave an email address";
    case "phone":
      return "Gave a phone number";
    case "contact":
      return v === "later" ? "First contacted after more than a day" : `Contacted within ${v === "15m" ? "15 minutes" : v === "1h" ? "an hour" : "a day"}`;
    case "pages":
      return `Viewed ${v} pages on the site`;
    case "visits":
      return v === "1" ? "Visited the site once" : `Visited the site ${v} times`;
    case "site":
      return "Not seen on the tracked site";
    case "intent":
      return v === "hot" ? "High buying intent on the site" : v === "warm" ? "Some buying intent on the site" : "Low buying intent on the site";
    case "call":
      return "Phoned in";
    case "form":
      return "Filled a form";
    case "region":
      return `From ${v}`;
    default:
      return key;
  }
}

/** Fixed weights used until a workspace has enough labeled leads. Log-odds; a plain lead starts near 25. */
export const RULE_WEIGHTS: LeadScoreWeights = {
  kind: "rules",
  bias: -1.4,
  weights: {
    phone: 0.4,
    email: 0.2,
    call: 0.9,
    "fields:3-5": 0.2,
    "fields:6+": 0.4,
    "contact:15m": 0.6,
    "contact:1h": 0.3,
    "contact:later": -0.4,
    "pages:3-5": 0.3,
    "pages:6+": 0.5,
    "visits:2-3": 0.4,
    "visits:4+": 0.8,
    "intent:warm": 0.5,
    "intent:hot": 1.2,
  },
};

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** Score (0-100) and the top reasons. */
export function scoreLead(model: LeadScoreWeights, input: LeadScoreInput, topReasons = 3): LeadScoreResult {
  const features = leadFeatures(input);
  let z = model.bias;
  const parts: LeadScoreReason[] = [];
  for (const key of features) {
    const w = model.weights[key];
    if (!w) continue;
    z += w;
    parts.push({ feature: key, label: featureLabel(key), impact: Math.round(w * 100) / 100 });
  }
  parts.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact) || a.feature.localeCompare(b.feature));
  return { score: Math.round(sigmoid(z) * 100), reasons: parts.slice(0, topReasons) };
}

/** Score × average won value, rounded to the paisa / cent. Null without a won value to go on. */
export function predictedValueOf(score: number, avgWonValue: number | null): number | null {
  if (avgWonValue == null || !(avgWonValue > 0)) return null;
  return Math.round((score / 100) * avgWonValue * 100) / 100;
}

/** Qualified and Won are good outcomes, Lost is bad; New and Contacted are not decided yet. */
export function labelOf(status: LeadStatus): 1 | 0 | null {
  if (isQualifiedStage(status)) return 1;
  if (status === "LOST") return 0;
  return null;
}

export interface TrainingRow {
  input: LeadScoreInput;
  label: 0 | 1;
}

export interface TrainedModel extends LeadScoreWeights {
  labeled: number;
  positives: number;
  /** On the training leads: share put on the right side of 50, and the area under the ROC curve */
  accuracy: number | null;
  auc: number | null;
}

/** Area under the ROC curve: the chance a random good lead scores above a random bad one (ties count half). */
export function aucOf(scores: number[], labels: (0 | 1)[]): number | null {
  const pos = scores.filter((_, i) => labels[i] === 1);
  const neg = scores.filter((_, i) => labels[i] === 0);
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

/**
 * Trains the logistic regression (batch gradient descent with L2 regularisation, so rare features stay small).
 * Falls back to RULE_WEIGHTS when there are too few labeled leads.
 */
export function trainLeadModel(rows: TrainingRow[], opts: { iterations?: number; learningRate?: number; l2?: number } = {}): TrainedModel {
  const labeled = rows.length;
  const positives = rows.filter((r) => r.label === 1).length;
  const negatives = labeled - positives;
  if (labeled < MIN_LABELED_LEADS || positives < MIN_PER_CLASS || negatives < MIN_PER_CLASS) {
    return { ...RULE_WEIGHTS, weights: { ...RULE_WEIGHTS.weights }, labeled, positives, accuracy: null, auc: null };
  }
  const featureRows = rows.map((r) => leadFeatures(r.input));
  const support = new Map<string, number>();
  for (const fs of featureRows) for (const f of new Set(fs)) support.set(f, (support.get(f) ?? 0) + 1);
  const vocab = [...support.entries()].filter(([, n]) => n >= MIN_FEATURE_SUPPORT).map(([f]) => f).sort();
  const index = new Map(vocab.map((f, i) => [f, i]));
  const X = featureRows.map((fs) => [...new Set(fs.flatMap((f) => (index.has(f) ? [index.get(f)!] : [])))]);
  const y = rows.map((r) => r.label);

  const iterations = opts.iterations ?? 400;
  const lr = opts.learningRate ?? 0.5;
  const l2 = opts.l2 ?? 0.02;
  const w = new Array<number>(vocab.length).fill(0);
  // Start from the base rate, so with no feature the score is the share of good leads.
  let b = Math.log(positives / negatives);
  for (let it = 0; it < iterations; it++) {
    const gw = new Array<number>(vocab.length).fill(0);
    let gb = 0;
    for (let i = 0; i < X.length; i++) {
      let z = b;
      for (const j of X[i]!) z += w[j]!;
      const err = sigmoid(z) - y[i]!;
      gb += err;
      for (const j of X[i]!) gw[j]! += err;
    }
    b -= (lr * gb) / X.length;
    for (let j = 0; j < w.length; j++) w[j]! -= lr * (gw[j]! / X.length + l2 * w[j]!);
  }
  const weights: Record<string, number> = {};
  vocab.forEach((f, j) => {
    const v = Math.round(w[j]! * 1000) / 1000;
    if (v !== 0) weights[f] = v;
  });
  const model: LeadScoreWeights = { kind: "model", bias: Math.round(b * 1000) / 1000, weights };
  const scores = rows.map((r) => scoreLead(model, r.input).score);
  const correct = scores.filter((s, i) => (s >= 50 ? 1 : 0) === y[i]).length;
  return { ...model, labeled, positives, accuracy: Math.round((correct / labeled) * 1000) / 1000, auc: aucOf(scores, y) };
}

/** Workspace settings for sending the predicted value to ad platforms. */
export interface LeadScoringSettingsDTO {
  sendPredicted: boolean;
  predictedEventName: string;
  googleStage: "QUALIFIED" | "WON";
  minScore: number;
}

export interface LeadScoringOverviewDTO extends LeadScoringSettingsDTO {
  kind: "model" | "rules";
  labeled: number;
  positives: number;
  minLabeled: number;
  avgWonValue: number | null;
  accuracy: number | null;
  auc: number | null;
  trainedAt: string | null;
  scoredLeads: number;
  /** Strongest learned features, for "what the model learned" */
  topFeatures: { label: string; impact: number }[];
  currency: string;
}

export const leadScoringSettingsSchema = z
  .object({
    sendPredicted: z.boolean().optional(),
    predictedEventName: z
      .string()
      .trim()
      .min(1, "Name the event.")
      .max(50, "Keep the event name under 50 characters.")
      .regex(/^[A-Za-z0-9_ -]+$/, "Use letters, numbers, spaces, dashes or underscores.")
      .optional(),
    googleStage: z.enum(["QUALIFIED", "WON"]).optional(),
    minScore: z.number().int().min(0).max(100).optional(),
  })
  .strict();
