import { describe, expect, it } from "vitest";
import {
  MIN_LABELED_LEADS,
  RULE_WEIGHTS,
  aucOf,
  featureLabel,
  labelOf,
  leadFeatures,
  leadScoringSettingsSchema,
  predictedValueOf,
  scoreLead,
  trainLeadModel,
  type LeadScoreInput,
  type TrainingRow,
} from "./lead-scoring";

const base: LeadScoreInput = {
  platform: "META",
  source: "fb",
  campaign: "Diwali Sale",
  formFieldsFilled: 3,
  hasEmail: true,
  hasPhone: true,
  minutesToFirstContact: null,
  pagesViewed: 0,
  visits: 0,
  intentScore: null,
  isCall: false,
  region: null,
};

describe("leadFeatures", () => {
  it("buckets numbers and names the source, campaign and site behaviour", () => {
    const f = leadFeatures({ ...base, minutesToFirstContact: 10, pagesViewed: 7, visits: 4, intentScore: 70, region: " Maharashtra " });
    expect(f).toEqual(
      expect.arrayContaining(["platform:META", "source:fb", "campaign:diwali sale", "fields:3-5", "email", "phone", "contact:15m", "pages:6+", "visits:4+", "intent:hot", "form", "region:maharashtra"]),
    );
    expect(f).not.toContain("site:none");
  });

  it("marks leads never seen on the site and phone calls", () => {
    const f = leadFeatures({ ...base, platform: null, isCall: true, hasEmail: false });
    expect(f).toEqual(expect.arrayContaining(["platform:none", "site:none", "call"]));
    expect(f).not.toContain("email");
  });

  it("labels every feature in words", () => {
    expect(featureLabel("platform:META")).toBe("Came from Meta ads");
    expect(featureLabel("contact:1h")).toBe("Contacted within an hour");
    expect(featureLabel("visits:4+")).toBe("Visited the site 4+ times");
    expect(featureLabel("intent:hot")).toBe("High buying intent on the site");
    expect(featureLabel("campaign:diwali sale")).toBe("Campaign “diwali sale”");
  });
});

describe("scoreLead", () => {
  it("scores 0-100 with the strongest reasons first", () => {
    const hot = scoreLead(RULE_WEIGHTS, { ...base, isCall: true, intentScore: 80, visits: 5, pagesViewed: 6 });
    const cold = scoreLead(RULE_WEIGHTS, { ...base, hasPhone: false, hasEmail: false, formFieldsFilled: 1 });
    expect(hot.score).toBeGreaterThan(cold.score);
    expect(hot.score).toBeLessThanOrEqual(100);
    expect(cold.score).toBeGreaterThanOrEqual(0);
    expect(hot.reasons).toHaveLength(3);
    expect(hot.reasons[0]).toMatchObject({ feature: "intent:hot", label: "High buying intent on the site", impact: 1.2 });
    expect(Math.abs(hot.reasons[0]!.impact)).toBeGreaterThanOrEqual(Math.abs(hot.reasons[2]!.impact));
  });

  it("shows negative reasons too", () => {
    const r = scoreLead(RULE_WEIGHTS, { ...base, minutesToFirstContact: 3000 }, 10);
    expect(r.reasons.find((x) => x.feature === "contact:later")?.impact).toBeLessThan(0);
  });
});

describe("predictedValueOf / labelOf", () => {
  it("is score x average won value, rounded", () => {
    expect(predictedValueOf(40, 12_345)).toBe(4938);
    expect(predictedValueOf(33, 100)).toBe(33);
    expect(predictedValueOf(50, null)).toBeNull();
    expect(predictedValueOf(50, 0)).toBeNull();
  });
  it("treats Qualified / Won as good, Lost as bad, the rest as undecided", () => {
    expect([labelOf("NEW"), labelOf("CONTACTED"), labelOf("QUALIFIED"), labelOf("WON"), labelOf("LOST")]).toEqual([null, null, 1, 1, 0]);
  });
});

describe("trainLeadModel", () => {
  /** Calls and high-intent visitors mostly turn good; plain Google form leads mostly don't. */
  function rows(n: number): TrainingRow[] {
    const out: TrainingRow[] = [];
    for (let i = 0; i < n; i++) {
      const good = i % 3 !== 0;
      const noisy = i % 10 === 0;
      out.push({
        label: (good !== noisy ? 1 : 0) as 0 | 1,
        input: good
          ? { ...base, isCall: true, intentScore: 75, visits: 3, pagesViewed: 4, campaign: `Campaign ${i % 2}` }
          : { ...base, platform: "GOOGLE", source: null, hasPhone: false, formFieldsFilled: 1, campaign: `Campaign ${i % 2}` },
      });
    }
    return out;
  }

  it("falls back to the rules with too few labeled leads", () => {
    const m = trainLeadModel(rows(MIN_LABELED_LEADS - 1));
    expect(m.kind).toBe("rules");
    expect(m.weights).toEqual(RULE_WEIGHTS.weights);
    expect(m.labeled).toBe(MIN_LABELED_LEADS - 1);
  });

  it("falls back when one side has too few examples", () => {
    const all = rows(60).map((r) => ({ ...r, label: 1 as const }));
    expect(trainLeadModel(all).kind).toBe("rules");
  });

  it("learns which features mark a good lead", () => {
    const data = rows(90);
    const m = trainLeadModel(data);
    expect(m.kind).toBe("model");
    expect(m.weights.call).toBeGreaterThan(0);
    expect(m.weights["platform:GOOGLE"]).toBeLessThan(0);
    expect(m.auc).toBeGreaterThan(0.8);
    expect(m.accuracy).toBeGreaterThan(0.8);
    const good = scoreLead(m, data.find((r) => r.input.isCall)!.input).score;
    const bad = scoreLead(m, data.find((r) => !r.input.isCall)!.input).score;
    expect(good).toBeGreaterThan(70);
    expect(bad).toBeLessThan(30);
  });

  it("gives no weight to features seen too rarely", () => {
    const data = rows(60);
    data[0] = { ...data[0]!, input: { ...data[0]!.input, region: "only-once" } };
    expect(trainLeadModel(data).weights["region:only-once"]).toBeUndefined();
  });
});

describe("aucOf", () => {
  it("is 1 for a perfect ranking, 0.5 for ties", () => {
    expect(aucOf([90, 80, 10], [1, 1, 0])).toBe(1);
    expect(aucOf([50, 50], [1, 0])).toBe(0.5);
    expect(aucOf([1, 2], [1, 1])).toBeNull();
  });
});

describe("leadScoringSettingsSchema", () => {
  it("checks the event name and score threshold", () => {
    expect(leadScoringSettingsSchema.safeParse({ predictedEventName: "QualifiedPredicted", minScore: 40 }).success).toBe(true);
    expect(leadScoringSettingsSchema.safeParse({ predictedEventName: "<script>" }).success).toBe(false);
    expect(leadScoringSettingsSchema.safeParse({ minScore: 101 }).success).toBe(false);
    expect(leadScoringSettingsSchema.safeParse({ other: 1 }).success).toBe(false);
  });
});
