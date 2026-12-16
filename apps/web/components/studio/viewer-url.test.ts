import { describe, expect, it } from "vitest";
import { readViewerState, writeViewerState } from "./viewer-url";

describe("viewer state in the URL", () => {
  it("reads range and filters, ignoring unknown presets and keys", () => {
    expect(readViewerState("?range=7d&platform=META&platform=GOOGLE&campaign=Sale%2C%20Big&junk=1", "30d")).toEqual({ preset: "7d", controls: { platform: ["META", "GOOGLE"], campaign: ["Sale, Big"] } });
    expect(readViewerState("?range=forever", "30d")).toEqual({ preset: "30d", controls: {} });
    expect(readViewerState("", "90d")).toEqual({ preset: "90d", controls: {} });
  });

  it("round-trips, keeps other parameters, and leaves defaults out", () => {
    const state = { preset: "mtd" as const, controls: { campaign: ["Festive Sale – Prospecting | Advantage+", "a,b"], platform: ["META"] } };
    const search = writeViewerState("?v=published", state, "30d");
    expect(new URLSearchParams(search).get("v")).toBe("published");
    expect(readViewerState(search, "30d")).toEqual(state);
    expect(writeViewerState("?range=7d&platform=META&v=published", { preset: "30d", controls: {} }, "30d")).toBe("?v=published");
    expect(writeViewerState("", { preset: "30d", controls: {} }, "30d")).toBe("");
  });
});
