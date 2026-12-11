import { describe, expect, it } from "vitest";
import { canHidePoweredBy, normalizeHostname, portalHostnameProblem, portalSettingsSchema, portalTxtName, portalTxtValue, portalWorkspaceSchema } from "./portal";

describe("portal domains", () => {
  it("normalizes what people paste", () => {
    expect(normalizeHostname("https://Reports.Agency.com/login?x=1")).toBe("reports.agency.com");
    expect(normalizeHostname("reports.agency.com.")).toBe("reports.agency.com");
    expect(normalizeHostname("reports.agency.com:443")).toBe("reports.agency.com");
    expect(normalizeHostname("  portal.example.co.in ")).toBe("portal.example.co.in");
  });

  it("rejects things that aren't host names", () => {
    for (const bad of ["localhost", "not a domain", "-bad.example.com", "a..b.com", "1.2.3.4", "exa_mple.com", "x".repeat(64) + ".com", ""]) {
      expect(normalizeHostname(bad), bad).toBeNull();
    }
  });

  it("keeps the app's own hosts and localhost out", () => {
    const app = ["ads.ashniva.com", "localhost"];
    expect(portalHostnameProblem("ads.ashniva.com", app)).toMatch(/belongs to this app/);
    expect(portalHostnameProblem("x.ads.ashniva.com", app)).toMatch(/belongs to this app/);
    expect(portalHostnameProblem("reports.agency.localhost", app)).toMatch(/your own domain/);
    expect(portalHostnameProblem("reports.agency.localhost", app, true)).toBeNull();
    expect(portalHostnameProblem("reports.agency.com", app)).toBeNull();
    // A look-alike suffix is not a subdomain.
    expect(portalHostnameProblem("evilads.ashniva.com.example", app)).toBeNull();
  });

  it("builds the TXT record", () => {
    expect(portalTxtName("reports.agency.com")).toBe("_ashniva-portal.reports.agency.com");
    expect(portalTxtValue("abc")).toBe("ashniva-portal-verify=abc");
  });
});

describe("portal settings", () => {
  const base = { enabled: true, appName: "  Acme  ", accentColor: null, emailSenderName: "Acme Team", supportEmail: "", supportUrl: "", hidePoweredBy: false, allowPassword: true, allowMagicLink: true };

  it("trims text and turns empty values into null", () => {
    expect(portalSettingsSchema.parse(base)).toMatchObject({ appName: "Acme", supportEmail: null, supportUrl: null });
  });

  it("refuses header injection in the sender name and non-web support links", () => {
    expect(portalSettingsSchema.safeParse({ ...base, emailSenderName: 'Acme" <evil@x.com>' }).success).toBe(false);
    expect(portalSettingsSchema.safeParse({ ...base, emailSenderName: "Acme\r\nBcc: x" }).success).toBe(false);
    expect(portalSettingsSchema.safeParse({ ...base, supportUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(portalSettingsSchema.safeParse({ ...base, accentColor: "red" }).success).toBe(false);
  });

  it("only knows the listed cards", () => {
    expect(portalWorkspaceSchema.safeParse({ enabled: true, widgets: ["spend", "leadFeedback"] }).success).toBe(true);
    expect(portalWorkspaceSchema.safeParse({ enabled: true, widgets: ["recordings"] }).success).toBe(false);
  });

  it("lets only the Agency plan hide “Powered by”", () => {
    expect(canHidePoweredBy("AGENCY")).toBe(true);
    for (const p of ["TRIAL", "STARTER", "GROWTH"] as const) expect(canHidePoweredBy(p)).toBe(false);
  });
});
