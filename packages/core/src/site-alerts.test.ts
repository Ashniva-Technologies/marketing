import { describe, expect, it, vi } from "vitest";

vi.mock("@ashniva/db", () => ({ prisma: {} }));

const { detectSiteProblems } = await import("./site-alerts");

const base = { sessionsNow: 20, sessionsPrev: 140, formStartsNow: 0, formSentNow: 0, formStartsPrev: 0, formSentPrev: 0, errorSessionsNow: 0, errorSessionsPrev: 0, hoursSinceLastEvent: 1 };

describe("detectSiteProblems", () => {
  it("is quiet when nothing changed", () => {
    expect(detectSiteProblems(base, "acme.com")).toEqual([]);
  });
  it("reports stopped tracking instead of a traffic drop", () => {
    const f = detectSiteProblems({ ...base, sessionsNow: 0, hoursSinceLastEvent: 30 }, "acme.com");
    expect(f.map((x) => x.kind)).toEqual(["tracking_stopped"]);
    expect(f[0]!.text).toContain("30 hours");
  });
  it("reports a drop of more than half, not a smaller one", () => {
    expect(detectSiteProblems({ ...base, sessionsNow: 9 }, "a.com").map((x) => x.kind)).toEqual(["traffic_drop"]);
    expect(detectSiteProblems({ ...base, sessionsNow: 11 }, "a.com")).toEqual([]);
  });
  it("needs enough form starts and errors before judging", () => {
    expect(detectSiteProblems({ ...base, formStartsNow: 5, formSentNow: 0, formStartsPrev: 70, formSentPrev: 49 }, "a.com")).toEqual([]);
    expect(detectSiteProblems({ ...base, errorSessionsNow: 5 }, "a.com")).toEqual([]);
    expect(detectSiteProblems({ ...base, errorSessionsNow: 12 }, "a.com").map((x) => x.kind)).toEqual(["error_spike"]);
  });
});
