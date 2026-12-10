import { afterEach, describe, expect, it, vi } from "vitest";
import { draftContentHash, portalOriginFor } from "./client-work";

afterEach(() => vi.unstubAllEnvs());

describe("draftContentHash", () => {
  it("is the same for the same draft whatever the key order, and changes with any edit", () => {
    const a = draftContentHash({ name: "Diwali", payload: { campaign: { budget: 500, name: "D" }, adGroups: [] } });
    const b = draftContentHash({ name: "Diwali", payload: { adGroups: [], campaign: { name: "D", budget: 500 } } });
    expect(a).toBe(b);
    expect(draftContentHash({ name: "Diwali", payload: { campaign: { budget: 501, name: "D" }, adGroups: [] } })).not.toBe(a);
    expect(draftContentHash({ name: "Diwali 2", payload: { campaign: { budget: 500, name: "D" }, adGroups: [] } })).not.toBe(a);
  });
});

describe("portalOriginFor", () => {
  it("uses https on real domains", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(portalOriginFor("reports.agency.com")).toBe("https://reports.agency.com");
  });
  it("keeps the app's scheme and port for *.localhost in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("WEB_URL", "http://localhost:3300");
    expect(portalOriginFor("acme.localhost")).toBe("http://acme.localhost:3300");
    expect(portalOriginFor("reports.agency.com")).toBe("https://reports.agency.com");
  });
});
