import { describe, expect, it } from "vitest";
import { previousPeriod, previousYear } from "../dates";

describe("comparison ranges", () => {
  it("previous period is the same length ending the day before", () => {
    expect(previousPeriod("2026-10-19", "2026-10-25")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(previousPeriod("2026-03-01", "2026-03-01")).toEqual({ from: "2026-02-28", to: "2026-02-28" });
    expect(previousPeriod("2026-01-01", "2026-01-31")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });
  it("previous year keeps the day and clamps 29 February", () => {
    expect(previousYear("2026-10-19", "2026-10-25")).toEqual({ from: "2025-10-19", to: "2025-10-25" });
    expect(previousYear("2028-02-29", "2028-02-29")).toEqual({ from: "2027-02-28", to: "2027-02-28" });
    expect(previousYear("2028-02-01", "2028-03-01")).toEqual({ from: "2027-02-01", to: "2027-03-01" });
    expect(previousYear("2027-02-28", "2028-02-29")).toEqual({ from: "2026-02-28", to: "2027-02-28" });
  });
});
