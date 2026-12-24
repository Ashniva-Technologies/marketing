import { clientUpdateLanguage, clientUpdateLanguageSchema, type ClientUpdateFacts } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import {
  allowedNumbers,
  joinNarrative,
  milestoneText,
  numbersIn,
  periodLabel,
  shortLine,
  subjectFor,
  templateNarrative,
  unknownNumbers,
  updateEmailBody,
} from "./client-update-text";
import { narrativeProblem, nextClientUpdateAt, updatePeriod } from "./client-updates";
import { goalProgress } from "./workspace-goals";

const fv = (value: number | null, previous: number | null, display: string, previousDisplay: string | null, changePct: number | null = null) => ({ value, previous, changePct, display, previousDisplay });

const facts: ClientUpdateFacts = {
  workspace: "Acme",
  agency: "Bright Agency",
  currency: "INR",
  period: { from: "2026-12-01", to: "2026-12-07", days: 7, label: "1–7 Dec 2026" },
  previousPeriod: { from: "2026-11-24", to: "2026-11-30" },
  metrics: {
    spend: fv(12340, 10000, "₹12,340", "₹10,000", 23),
    leads: fv(42, 50, "42", "50", -16),
    qualifiedLeads: fv(10, 8, "10", "8", 25),
    conversions: fv(40, 45, "40", "45", -11),
    revenue: fv(61700, 40000, "₹61,700", "₹40,000", 54),
    costPerLead: fv(293.81, 200, "₹293.81", "₹200.00", 47),
    roas: fv(5, 4, "5.00×", "4.00×", 25),
  },
  goals: {
    month: "2026-12",
    currency: "INR",
    daysElapsed: 7,
    daysInMonth: 31,
    items: [{ key: "leads", label: "Leads", target: 200, actual: 42, targetDisplay: "200", actualDisplay: "42", pct: 21, onTrack: false }],
  },
  pacing: null,
  topCampaigns: [{ name: "Diwali Sale 2026", platform: "META", spend: "₹8,000", conversions: 30, leads: 35, costPerResult: "₹228.57", roas: "6.00×" }],
  bottomCampaigns: [{ name: "Search Brand", platform: "GOOGLE", spend: "₹3,000", conversions: 0, leads: 0, costPerResult: null, roas: null }],
  changes: [{ date: "3 Dec", change: "paused Old Promo" }],
  campaignsRunning: 3,
  website: null,
};

describe("grounded numbers", () => {
  it("reads numbers as written, Devanagari digits included", () => {
    expect(numbersIn("₹12,340 spent, 42 leads, ROAS 5.00×, ४२ लीड्स")).toEqual(["12,340", "42", "5.00", "42"]);
  });

  it("allows every number of the fact sheet and its rounded forms", () => {
    const allowed = allowedNumbers(facts);
    for (const n of ["12340", "42", "293.81", "294", "293.8", "5", "23", "16", "2026", "7", "21", "228.57"]) expect(allowed.has(n)).toBe(true);
    expect(allowed.has("43")).toBe(false);
  });

  it("flags numbers that aren't in the facts", () => {
    expect(unknownNumbers("We spent ₹12,340 and got 42 leads (16% less).", facts)).toEqual([]);
    expect(unknownNumbers("We spent ₹12,500 and got 42 leads, about 99k impressions.", facts)).toEqual(["12,500", "99"]);
    expect(unknownNumbers("हमने ₹१२,३४० खर्च किए", facts)).toEqual([]);
  });

  it("rejects AI text with an invented number, the wrong script or an empty part", () => {
    const ok = { happened: "We spent ₹12,340 and got 42 leads.", why: "Diwali Sale 2026 did best.", next: "We will move budget from Search Brand." };
    expect(narrativeProblem(ok, facts, "en")).toBeNull();
    expect(narrativeProblem({ ...ok, happened: "We spent ₹12,340 and got 77 leads." }, facts, "en")).toMatch(/numbers that aren't in the facts \(77\)/);
    expect(narrativeProblem(ok, facts, "hi")).toBe("it wasn't in Hindi");
    expect(narrativeProblem({ ...ok, why: "हमने बदलाव किए" }, facts, "en")).toBe("it used Devanagari script");
    expect(narrativeProblem({ ...ok, next: " " }, facts, "en")).toBe("a part was empty");
  });
});

describe("template text", () => {
  it.each(["en", "hi"] as const)("only uses numbers from the facts (%s)", (lang) => {
    const parts = templateNarrative(facts, lang);
    const text = joinNarrative(parts);
    expect(text.split("\n\n")).toHaveLength(3);
    expect(unknownNumbers(text, facts)).toEqual([]);
    expect(unknownNumbers(shortLine(facts, lang), facts)).toEqual([]);
    expect(narrativeProblem(parts, facts, lang)).toBeNull();
  });

  it("says what happened, why and what's next in English", () => {
    const p = templateNarrative(facts, "en");
    expect(p.happened).toContain("we spent ₹12,340 on ads (23% more than the period before) and got 42 leads (16% less than the period before)");
    expect(p.happened).toContain("Leads goal for the month: 42 so far against 200");
    expect(p.why).toContain("Diwali Sale 2026 did best");
    expect(p.why).toContain("Changes we made: paused Old Promo");
    expect(p.next).toContain("review Search Brand");
  });

  it("writes Hindi in Devanagari, and reads an old \"hinglish\" choice as English", () => {
    expect(templateNarrative(facts, "hi").happened).toMatch(/खर्च/);
    const old = clientUpdateLanguage("hinglish");
    expect(old).toBe("en");
    expect(templateNarrative(facts, old).happened).toMatch(/we spent ₹12,340 on ads/);
    expect(/[ऀ-ॿ]/.test(joinNarrative(templateNarrative(facts, old)))).toBe(false);
    expect(clientUpdateLanguageSchema.parse("hinglish")).toBe("en");
    expect(clientUpdateLanguageSchema.parse("hi")).toBe("hi");
    expect(clientUpdateLanguageSchema.safeParse("fr").success).toBe(false);
  });

  it("keeps the WhatsApp line on one line and short", () => {
    const line = shortLine(facts, "en");
    expect(line).toBe("1–7 Dec 2026: ₹12,340 spent, 42 leads, ₹293.81 per lead, ROAS 5.00×, Leads goal 21% done.");
    expect(line).not.toMatch(/\n/);
  });

  it("builds subjects and period labels", () => {
    expect(subjectFor(facts, "en")).toBe("Acme: your update for 1–7 Dec 2026");
    expect(subjectFor(facts, "hi")).toBe("Acme: 1–7 Dec 2026 का अपडेट");
    expect(periodLabel("2026-11-01", "2026-11-30")).toBe("November 2026");
    expect(periodLabel("2026-11-24", "2026-12-07")).toBe("24 Nov – 7 Dec 2026");
  });

  it("escapes the text in the email and shows sections, numbers and goals", () => {
    const html = updateEmailBody({ text: "A <b>\n\nB\n\nC", facts, lang: "en", color: "#ff0000" });
    expect(html).toContain("A &lt;b&gt;");
    expect(html).toContain("What we&#39;ll do next");
    expect(html).toContain("₹12,340");
    expect(html).toContain("Goals this month");
  });

  it("writes milestone alerts with the given numbers", () => {
    expect(milestoneText({ type: "budget_80", pct: 82, value: "₹82,000", target: "₹1,00,000" }, "en", "Acme").text).toBe("82% of this month's ad budget is spent: ₹82,000 of ₹1,00,000.");
    expect(milestoneText({ type: "spike", kind: "leads", value: "12", usual: "4.5" }, "en", "Acme").subject).toBe("Acme: a big day for leads");
  });
});

describe("schedule", () => {
  const s = { frequency: "weekly" as const, dayOfWeek: 1, dayOfMonth: 1, hour: 9, minute: 30 };

  it("finds the next Monday 9:30 in the workspace time zone", () => {
    // Wed 9 Dec 2026, 12:00 UTC → Mon 14 Dec 09:30 IST = 04:00 UTC
    expect(nextClientUpdateAt(s, "Asia/Kolkata", new Date("2026-12-09T12:00:00Z")).toISOString()).toBe("2026-12-14T04:00:00.000Z");
    // Monday before the time → the same day
    expect(nextClientUpdateAt(s, "Asia/Kolkata", new Date("2026-12-14T03:00:00Z")).toISOString()).toBe("2026-12-14T04:00:00.000Z");
  });

  it("waits two weeks for fortnightly and goes by the day of the month for monthly", () => {
    const last = new Date("2026-12-14T04:00:00Z");
    expect(nextClientUpdateAt({ ...s, frequency: "fortnightly" }, "Asia/Kolkata", last, last).toISOString()).toBe("2026-12-28T04:00:00.000Z");
    expect(nextClientUpdateAt({ ...s, frequency: "monthly", dayOfMonth: 2, hour: 10, minute: 0 }, "UTC", new Date("2026-12-09T00:00:00Z")).toISOString()).toBe("2027-01-02T10:00:00.000Z");
  });

  it("covers the last 7 or 14 days, or the last calendar month", () => {
    expect(updatePeriod("weekly", "2026-12-14")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(updatePeriod("fortnightly", "2026-12-14")).toEqual({ from: "2026-11-30", to: "2026-12-13" });
    expect(updatePeriod("monthly", "2026-12-02")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
});

describe("goal progress", () => {
  it("compares the month so far with the goals and the pace", () => {
    const p = goalProgress({ leads: 100, cpl: 300, roas: 4, revenue: null, spend: 30000 }, { leads: 60, spend: 15000, revenue: 45000 }, { month: "2026-12", currency: "INR", daysElapsed: 15, daysInMonth: 30 })!;
    expect(p.items.map((i) => [i.key, i.pct, i.onTrack])).toEqual([
      ["leads", 60, true],
      ["cpl", 83, true],
      ["roas", 75, false],
      ["spend", 50, true],
    ]);
    expect(goalProgress({ leads: null, cpl: null, roas: null, revenue: null, spend: null }, { leads: 1, spend: 1, revenue: 0 }, { month: "2026-12", currency: "INR", daysElapsed: 1, daysInMonth: 31 })).toBeNull();
  });
});
