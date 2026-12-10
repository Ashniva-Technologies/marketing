import type { PageLeaveFacts, ReplayFacts } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { ruleBasedPageSummary, ruleBasedReplaySummary, rrwebCounts } from "./replay-summary";

describe("rrwebCounts", () => {
  it("counts clicks, scrolls and inputs, and the longest idle gap, without reading typed text", () => {
    const t0 = 1_700_000_000_000;
    const events = [
      { type: 4, timestamp: t0, data: { href: "https://acme.example/?email=a@b.c" } },
      { type: 2, timestamp: t0 + 10 },
      { type: 3, timestamp: t0 + 1000, data: { source: 2, type: 2 } },
      { type: 3, timestamp: t0 + 2000, data: { source: 3 } },
      { type: 3, timestamp: t0 + 3000, data: { source: 5, text: "*****" } },
      { type: 3, timestamp: t0 + 48_000, data: { source: 2, type: 2 } },
      { type: 3, timestamp: t0 + 49_000, data: { source: 0 } },
    ];
    expect(rrwebCounts(events as never)).toEqual({ clicks: 2, scrolls: 1, inputs: 1, first: t0, last: t0 + 49_000, longestIdleSec: 45 });
  });
});

const visit: ReplayFacts = {
  durationSec: 95,
  pages: 2,
  clicks: 9,
  scrolls: 4,
  inputs: 3,
  rageClicks: 1,
  deadClicks: 0,
  errors: 1,
  longestIdleSec: 40,
  converted: false,
  device: "mobile",
  channel: "paid",
  lastPath: "/contact",
  formFields: ["Name", "Budget"],
  stoppedAtField: "Budget",
  steps: [
    { at: 0, kind: "page", path: "/", detail: "Home" },
    { at: 30, kind: "rage_click", path: "/contact", detail: "button.submit" },
    { at: 40, kind: "error", path: "/contact", detail: "TypeError: x is undefined" },
  ],
};

describe("rule-based summaries", () => {
  it("say what the visitor did and where they got stuck, in English and Hinglish", () => {
    const en = ruleBasedReplaySummary(visit, "en");
    expect(en.summary).toBe("The visitor viewed 2 pages in 1m 35s (mobile, paid) and clicked 9 times; they left from /contact without converting.");
    expect(en.points[0]).toBe('Started the form but stopped at the "Budget" field.');
    expect(en.points.join(" ")).toContain("button.submit");
    const hi = ruleBasedReplaySummary(visit, "hi");
    expect(hi.summary).toContain("page dekhe");
    expect(hi.points[0]).toContain("ruk gaya");
  });

  it("explain why people leave a page", () => {
    const page: PageLeaveFacts = {
      path: "/contact",
      sessions: 20,
      leftHere: 12,
      converted: 4,
      medianSecondsOnPage: 18,
      medianScrollPct: 30,
      rageClicks: [{ target: "button.submit", count: 5 }],
      deadClicks: [],
      errors: [],
      formStops: [{ form: "Enquiry", field: "Budget", count: 7 }],
      devices: [{ device: "mobile", sessions: 15, leftHere: 11 }],
    };
    const en = ruleBasedPageSummary(page, "en");
    expect(en.summary).toContain("12 (60%) left from /contact");
    expect(en.points[0]).toBe('7 visitors stopped at "Budget" in the "Enquiry" form.');
    expect(en.points.at(-1)).toMatch(/never scroll past the top/);
  });
});
