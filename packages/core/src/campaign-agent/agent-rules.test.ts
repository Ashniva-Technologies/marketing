/** Pure parts of the campaign agent: budget split, brief rules, questions, special categories, forecast. */
import { AGENT_MAX_QUESTIONS, agentSettingsSchema, splitBudget } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { briefFromRules, parseBudget, parseDates } from "./brief";
import { allocateAmounts, detectSpecialCategories, forecastFrom, locationGroups, minDailyIn, setupFor } from "./plan";
import { applyAnswers, missingQuestions, type QuestionContext } from "./questions";

describe("splitBudget", () => {
  it("handles no platform, one platform, and missing history (even split)", () => {
    expect(splitBudget([], {})).toEqual({});
    expect(splitBudget(["META"], { META: 200 })).toEqual({ META: 1 });
    expect(splitBudget(["META", "GOOGLE"], { META: 200, GOOGLE: null })).toEqual({ META: 0.5, GOOGLE: 0.5 });
    expect(splitBudget(["META", "GOOGLE"], { META: 0, GOOGLE: 100 })).toEqual({ META: 0.5, GOOGLE: 0.5 });
  });
  it("gives cheaper results more, sums to 1", () => {
    const s = splitBudget(["META", "GOOGLE"], { META: 100, GOOGLE: 300 });
    expect(s.META).toBe(0.75);
    expect(s.GOOGLE).toBe(0.25);
  });
  it("never lets a platform fall under the minimum share", () => {
    const s = splitBudget(["META", "GOOGLE"], { META: 10, GOOGLE: 1000 });
    expect(s.GOOGLE).toBe(0.2);
    expect(s.META).toBe(0.8);
    expect(s.META + s.GOOGLE).toBeCloseTo(1, 5);
  });
});

describe("allocateAmounts", () => {
  it("never goes over the total", () => {
    const a = allocateAmounts(1000, { META: 1 / 3, GOOGLE: 2 / 3 }, ["META", "GOOGLE"]);
    expect(a.META + a.GOOGLE).toBeLessThanOrEqual(1000);
    expect(a).toEqual({ META: 333.33, GOOGLE: 666.66 });
  });
  it("minimum daily budget scales with currency", () => {
    expect(minDailyIn("META", "INR")).toBe(100);
    expect(minDailyIn("GOOGLE", "USD")).toBe(2);
  });
});

describe("brief rules", () => {
  const today = "2026-12-11";
  it("reads money in Indian and English forms", () => {
    expect(parseBudget("Diwali offer, ₹50,000 budget")).toEqual({ amount: 50000, period: "TOTAL" });
    expect(parseBudget("1.5 lakh ka budget")).toEqual({ amount: 150000, period: "TOTAL" });
    expect(parseBudget("Rs 2000 per day")).toEqual({ amount: 2000, period: "DAILY" });
    expect(parseBudget("50k kharch karna hai roz")).toEqual({ amount: 50000, period: "DAILY" });
    expect(parseBudget("25-45 saal ke log")).toBeUndefined();
  });
  it("resolves relative and explicit dates in the workspace calendar", () => {
    expect(parseDates("is mahine chalana hai", today)).toEqual({ startDate: today, endDate: "2026-12-31" });
    expect(parseDates("agle mahine", today)).toEqual({ startDate: "2027-01-01", endDate: "2027-01-31" });
    expect(parseDates("kal se 10 din", today)).toEqual({ startDate: "2026-12-12", endDate: "2026-12-21" });
    expect(parseDates("15 dec se 31 dec", today)).toEqual({ startDate: "2026-12-15", endDate: "2026-12-31" });
    expect(parseDates("5 jan tak", today)).toEqual({ startDate: today, endDate: "2027-01-05" });
  });
  it("reads a Hinglish brief", () => {
    const b = briefFromRules("Meta aur Google par Jaipur, Jodhpur mein Diwali offer, ₹50,000, leads chahiye, form se. 25-45 saal ki mahilaon ke liye. is mahine", { today });
    expect(b).toMatchObject({ platforms: ["META", "GOOGLE"], budget: { amount: 50000, period: "TOTAL" }, goal: "LEADS", destination: "LEAD_FORM", ageMin: 25, ageMax: 45, gender: "FEMALE", endDate: "2026-12-31" });
  });
});

describe("missingQuestions", () => {
  const ctx: QuestionContext = { connected: ["META", "GOOGLE"], currency: "INR", countryCode: "IN", defaultPlatforms: [] };
  it("asks only what is needed, at most the maximum", () => {
    const q = missingQuestions({}, ctx);
    expect(q.length).toBeLessThanOrEqual(AGENT_MAX_QUESTIONS);
    expect(q.map((x) => x.id)).toEqual(["destination", "websiteUrl", "budget", "locations"]);
    expect(q.find((x) => x.id === "budget")!.choices[0]!.label).toContain("₹");
  });
  it("asks in English, also after a Hinglish brief, and still reads Hinglish answers", () => {
    const today = "2026-12-11";
    const q = missingQuestions(briefFromRules("Meta par sofa sale chalana hai, ₹50,000 ka budget, leads chahiye", { today }), { ...ctx, connected: ["META"] });
    expect(q.map((x) => x.text)).toEqual(["Where should people leave their details?", "Where should the ads run?", "Until when should it run?"]);
    expect(q.find((x) => x.id === "locations")!.choices[0]).toEqual({ value: "India", label: "All of India" });
    expect(applyAnswers({}, { locations: "poora india", budget: "₹2000 roz", endDate: "5 jan tak" }, today)).toMatchObject({ locations: [{ name: "India" }], budget: { amount: 2000, period: "DAILY" }, endDate: "2027-01-05" });
  });
  it("asks nothing when the brief is complete (website + Google)", () => {
    expect(missingQuestions({ goal: "LEADS", destination: "WEBSITE", websiteUrl: "https://acme.in", budget: { amount: 1000, period: "DAILY" }, locations: [{ name: "Jaipur" }] }, ctx)).toEqual([]);
  });
  it("asks for a website for Google even with a lead form, with a skip chip", () => {
    const q = missingQuestions({ goal: "LEADS", destination: "LEAD_FORM", budget: { amount: 1000, period: "DAILY" }, locations: [{ name: "Pune" }] }, ctx);
    expect(q.map((x) => x.id)).toEqual(["websiteUrl"]);
    expect(q[0]!.choices[0]!.value).toBe("SKIP_GOOGLE");
    expect(applyAnswers({ destination: "LEAD_FORM" }, { websiteUrl: "SKIP_GOOGLE" }, "2026-12-11").platforms).toEqual(["META"]);
  });
  it("asks which platform when none of the named ones is connected; end date for a total budget; age only with an audience hint", () => {
    const q = missingQuestions({ platforms: ["LINKEDIN"], goal: "AWARENESS", budget: { amount: 9000, period: "TOTAL" }, locations: [{ name: "India" }], product: "coaching for college students" }, { ...ctx, connected: ["META"] });
    expect(q.map((x) => x.id)).toEqual(["platforms", "endDate", "age"]);
  });
  it("answers become brief fields", () => {
    const b = applyAnswers({}, { budget: "1000:DAILY", locations: ["Jaipur", "Delhi"], destination: "WEBSITE", websiteUrl: "acme.in", age: "25-34", endDate: "15d" }, "2026-12-11");
    expect(b).toMatchObject({ budget: { amount: 1000, period: "DAILY" }, locations: [{ name: "Jaipur" }, { name: "Delhi" }], destination: "WEBSITE", websiteUrl: "https://acme.in", ageMin: 25, ageMax: 34, endDate: "2026-12-25" });
    expect(applyAnswers({}, { budget: "₹20,000 total" }, "2026-12-11").budget).toEqual({ amount: 20000, period: "TOTAL" });
  });
});

describe("special ad categories", () => {
  it("detects credit, jobs, housing and politics; nothing for a sofa sale", () => {
    expect(detectSpecialCategories({ product: "Personal loan at low EMI" }).map((s) => s.meta)).toEqual(["FINANCIAL_PRODUCTS_SERVICES"]);
    expect(detectSpecialCategories({}, "We are hiring delivery partners").map((s) => s.meta)).toEqual(["EMPLOYMENT"]);
    expect(detectSpecialCategories({ product: "2BHK flats in Pune" }).map((s) => s.meta)).toEqual(["HOUSING"]);
    expect(detectSpecialCategories({ notes: "vote for our candidate" }).map((s) => s.meta)).toEqual(["ISSUES_ELECTIONS_POLITICS"]);
    expect(detectSpecialCategories({ product: "Sofa sale", offer: "40% off" })).toEqual([]);
  });
});

describe("forecast", () => {
  it("is null without history, with the reason", () => {
    const f = forecastFrom([{ platform: "META", budget: 1000 }], [{ platform: "META", spend: 0, results: 0, costPerResult: null, resultLabel: "lead" }], "DAILY", 30, "INR");
    expect(f.results).toBeNull();
    expect(f.costPerResult).toBeNull();
    expect(f.basis).toMatch(/Not enough history on Meta/);
  });
  it("uses real cost per result when every platform has it", () => {
    const f = forecastFrom([{ platform: "META", budget: 10000 }], [{ platform: "META", spend: 20000, results: 100, costPerResult: 200, resultLabel: "lead" }], "TOTAL", 20, "INR");
    expect(f.results).toEqual({ low: 37, high: 63 });
    expect(f.basis).toContain("₹200 per lead");
  });
});

describe("structure helpers", () => {
  it("groups places into at most three ad sets; maps goals to builder setups", () => {
    expect(locationGroups(["A", "B"])).toEqual([["A"], ["B"]]);
    expect(locationGroups(["A", "B", "C", "D", "E"]).length).toBe(3);
    expect(setupFor("META", "LEADS")).toEqual({ objective: "OUTCOME_LEADS" });
    expect(setupFor("GOOGLE", "TRAFFIC")).toEqual({ goal: "WEBSITE_TRAFFIC", campaignType: "SEARCH" });
    expect(setupFor("GOOGLE", "APP_INSTALLS")).toBeNull();
  });
});

describe("agent settings", () => {
  it("reads an old language choice as English", () => {
    for (const language of ["en", "hi", "hinglish"]) expect(agentSettingsSchema.parse({ language })).toEqual({ language: "en" });
    expect(agentSettingsSchema.parse({})).toEqual({});
    expect(agentSettingsSchema.safeParse({ language: "fr" }).success).toBe(false);
  });
});
