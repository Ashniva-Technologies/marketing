import { describe, expect, it } from "vitest";
import {
  clientGoalsSchema,
  googleCustomerIdSchema,
  metaAdAccountIdSchema,
  onboardingBusinessSchema,
  onboardingProgress,
  onboardingSettingsSchema,
  onboardingShareText,
  parseClientGoals,
  requiredStepsOf,
  whatsappShareUrl,
} from "./client-onboarding";

describe("client onboarding helpers", () => {
  it("counts required steps, with terms added only when the agency has terms", () => {
    expect(requiredStepsOf(["goals", "business", "terms"], false)).toEqual(["business", "goals"]);
    expect(requiredStepsOf(["goals", "business"], true)).toEqual(["business", "goals", "terms"]);
  });

  it("works out progress and who each open step waits on", () => {
    const p = onboardingProgress(["business", "goals", "ad_access", "tracking"], {
      business: { status: "done" },
      goals: { status: "skipped" },
      ad_access: { status: "waiting" },
    });
    expect(p).toMatchObject({ done: 2, total: 4, pct: 50, complete: false });
    expect(p.blocking).toEqual([
      { step: "ad_access", waitingOn: "agency" },
      { step: "tracking", waitingOn: "client" },
    ]);
    expect(onboardingProgress([], {}).complete).toBe(true);
  });

  it("checks GSTIN, normalizes the website and country", () => {
    const ok = onboardingBusinessSchema.parse({ businessName: "Acme", website: "acme.in", country: "in", timezone: "Asia/Kolkata", currency: "INR", gstin: "27abcde1234f1z5" });
    expect(ok).toMatchObject({ website: "https://acme.in", country: "IN", gstin: "27ABCDE1234F1Z5", legalName: null });
    expect(onboardingBusinessSchema.safeParse({ businessName: "Acme", timezone: "Asia/Kolkata", currency: "INR", gstin: "27ABCDE1234F1Z" }).success).toBe(false);
    expect(onboardingBusinessSchema.safeParse({ businessName: "Acme", timezone: "Mars/Base", currency: "INR" }).success).toBe(false);
  });

  it("parses account ids the way people paste them", () => {
    expect(googleCustomerIdSchema.parse("123-456-7890")).toBe("1234567890");
    expect(googleCustomerIdSchema.safeParse("12345").success).toBe(false);
    expect(metaAdAccountIdSchema.parse("act_123456789")).toBe("123456789");
    expect(metaAdAccountIdSchema.parse("https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=987654321&nav_entry_point=x")).toBe("987654321");
    expect(onboardingSettingsSchema.parse({ googleManagerId: "111-222-3333", termsUrl: "" })).toMatchObject({ googleManagerId: "1112223333", termsUrl: null, reminderDays: 3 });
    expect(onboardingSettingsSchema.safeParse({ termsUrl: "http://insecure.test" }).success).toBe(false);
  });

  it("needs at least one goal, and reads stored goals safely", () => {
    expect(clientGoalsSchema.safeParse({}).success).toBe(false);
    expect(clientGoalsSchema.parse({ targetLeads: 100 })).toMatchObject({ targetLeads: 100, monthlyBudget: null });
    expect(parseClientGoals({ targetCpl: 200 })).toMatchObject({ targetCpl: 200 });
    expect(parseClientGoals("junk")).toBeNull();
  });

  it("builds the share text and a WhatsApp link", () => {
    const text = onboardingShareText({ agencyName: "Acme", contactName: "Riya Sharma", clientName: "Sharma Sweets", url: "https://x.test/onboard/abc" });
    expect(text).toMatch(/^Hi Riya, welcome to Acme!/);
    expect(text).toContain("https://x.test/onboard/abc");
    expect(whatsappShareUrl("hi there", "+91 98765-43210")).toBe("https://wa.me/919876543210?text=hi%20there");
    expect(whatsappShareUrl("hi", null)).toBe("https://wa.me/?text=hi");
  });
});
