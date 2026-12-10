import { COPILOT_TOOLS } from "@ashniva/shared";
import { describe, expect, it } from "vitest";
import { copilotToolsFor, resolveRange, resultText, toolCatalog, zonedDayStart, type CopilotContext } from "./copilot-tools";

const ctx = { today: "2026-12-10", timezone: "Asia/Kolkata" } as CopilotContext;

describe("resolveRange", () => {
  it("defaults to the last 7 days up to today", () => {
    expect(resolveRange(ctx, {})).toEqual({ from: "2026-12-04", to: "2026-12-10" });
    expect(resolveRange(ctx, {}, 30)).toEqual({ from: "2026-11-11", to: "2026-12-10" });
  });
  it("never runs past today, swaps a reversed range and caps it at a year", () => {
    expect(resolveRange(ctx, { from: "2026-12-01", to: "2027-01-31" })).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    expect(resolveRange(ctx, { from: "2026-12-09", to: "2026-12-02" })).toEqual({ from: "2026-12-02", to: "2026-12-09" });
    expect(resolveRange(ctx, { from: "2020-01-01", to: "2026-12-10" }).from).toBe("2025-12-10");
  });
});

describe("zonedDayStart", () => {
  it("is midnight in the workspace's timezone", () => {
    expect(zonedDayStart("2026-12-10", "Asia/Kolkata").toISOString()).toBe("2026-12-09T18:30:00.000Z");
    expect(zonedDayStart("2026-12-10", "UTC").toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(zonedDayStart("2026-07-01", "America/New_York").toISOString()).toBe("2026-07-01T04:00:00.000Z");
  });
});

describe("tools by role", () => {
  it("hides the per-lead tool from roles without leads:manage", () => {
    const names = (r: Parameters<typeof copilotToolsFor>[0]) => copilotToolsFor(r).map((t) => t.name);
    expect(names("OWNER")).toEqual(COPILOT_TOOLS.map((t) => t.name));
    expect(names("MANAGER")).toContain("recent_leads");
    expect(names("ANALYST")).not.toContain("recent_leads");
    expect(names("CLIENT")).not.toContain("recent_leads");
    expect(toolCatalog("CLIENT")).not.toContain("recent_leads");
    expect(toolCatalog("OWNER")).toContain("- ad_metrics:");
  });

  it("cuts long tool results for the prompt", () => {
    const big = resultText({ ok: true, data: { rows: "x".repeat(20_000) } });
    expect(big.length).toBeLessThan(7100);
    expect(big.endsWith("…(cut)")).toBe(true);
    expect(resultText({ ok: false, error: "nope" })).toBe('{"error":"nope"}');
  });
});
