import { describe, expect, it } from "vitest";
import {
  CONSENT_REGIONS,
  consentDefaultsSnippet,
  isSafeHref,
  isSafeImageUrl,
  landingBlockSchema,
  landingContentSchema,
  landingDomainSchema,
  landingSettingsSchema,
  normalizePhone,
  starterContent,
} from "./landing-pages";

describe("landing page values", () => {
  it("accepts only https images or our own uploads", () => {
    expect(isSafeImageUrl("https://cdn.example.com/a.png")).toBe(true);
    expect(isSafeImageUrl("/api/files/landing/org1/abc_DEF-1.webp")).toBe(true);
    for (const bad of ["http://x.com/a.png", "javascript:alert(1)", "data:image/png;base64,AAAA", "//evil.com/a.png", "/api/files/../secret.png", "https://user:pw@x.com/a.png", 'https://x.com/a.png" onerror="x'])
      expect(isSafeImageUrl(bad)).toBe(false);
  });

  it("accepts web links, same-site paths, anchors, tel: and mailto: only", () => {
    for (const ok of ["https://acme.com/x?y=1", "/thanks", "#form", "tel:+91 98765 43210", "mailto:hi@acme.com"]) expect(isSafeHref(ok)).toBe(true);
    for (const bad of ["javascript:alert(1)", "JavaScript:alert(1)", "//evil.com", "data:text/html,x", "vbscript:x", "/a b", "#<x>", "ftp://x.com"]) expect(isSafeHref(bad)).toBe(false);
  });

  it("normalizes phone numbers to digits with country code", () => {
    expect(normalizePhone("+91 98765 43210")).toBe("919876543210");
    expect(normalizePhone("098765 43210")).toBe("919876543210");
    expect(normalizePhone("9876543210")).toBe("919876543210");
    expect(normalizePhone("0044 20 7946 0958")).toBe("442079460958");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });

  it("checks blocks and forms", () => {
    const form = (data: object) => landingBlockSchema.safeParse({ id: "form1", type: "form", data: { fields: [{ name: "phone", type: "phone", label: "Phone", required: true }], ...data } });
    expect(form({}).success).toBe(true);
    // A form must reach someone, phone codes need a required phone field and WhatsApp needs its channel.
    expect(form({ fields: [{ name: "city", type: "text", label: "City" }] }).success).toBe(false);
    expect(form({ fields: [{ name: "email", type: "email", label: "Email" }], otp: { enabled: true, channel: "sms" } }).success).toBe(false);
    expect(form({ otp: { enabled: true, channel: "whatsapp" } }).success).toBe(false);
    expect(form({ otp: { enabled: true, channel: "whatsapp", whatsappChannelId: "c1", template: "otp_code" } }).success).toBe(true);
    expect(form({ fields: [{ name: "phone", type: "phone", label: "P" }, { name: "phone", type: "email", label: "E" }] }).success).toBe(false);
    expect(form({ fields: [{ name: "phone", type: "phone", label: "P" }, { name: "ref", type: "hidden", label: "" }] }).success).toBe(false);
    expect(form({ redirect: "javascript:alert(1)" }).success).toBe(false);
    expect(landingBlockSchema.safeParse({ id: "hero1", type: "hero", data: { heading: "Hi", ctaHref: "javascript:alert(1)", ctaLabel: "Go" } }).success).toBe(false);
    expect(landingBlockSchema.safeParse({ id: "img1", type: "image", data: { src: "http://insecure.com/a.png" } }).success).toBe(false);
    expect(landingBlockSchema.safeParse({ id: "wa01", type: "whatsapp", data: { number: "+91 98765 43210" } })).toMatchObject({ success: true, data: { data: { number: "919876543210" } } });
    expect(landingBlockSchema.safeParse({ id: "x", type: "text", data: { body: "a" } }).success).toBe(false);
  });

  it("checks Google tag ids and domains", () => {
    expect(landingSettingsSchema.parse({ googleTagId: "G-ABC1234", gtmId: "GTM-AB12CD" })).toMatchObject({ googleTagId: "G-ABC1234", gtmId: "GTM-AB12CD" });
    expect(landingSettingsSchema.safeParse({ googleTagId: "G-1');alert(1);//" }).success).toBe(false);
    expect(landingSettingsSchema.parse({ googleTagId: "" }).googleTagId).toBeNull();
    expect(landingDomainSchema.parse({ host: "https://Offers.Acme.com/path" }).host).toBe("offers.acme.com");
    expect(landingDomainSchema.safeParse({ host: "localhost" }).success).toBe(false);
  });

  it("starts pages from valid content", () => {
    for (const t of ["lead", "blank"] as const) expect(landingContentSchema.safeParse(starterContent(t, "Diwali offer")).success).toBe(true);
    expect(starterContent("lead", "x").blocks.some((b) => b.type === "form")).toBe(true);
  });
});

describe("Google Consent Mode defaults", () => {
  it("is off unless chosen", () => {
    expect(consentDefaultsSnippet("off")).toBeNull();
  });

  it("denies in the EEA, UK and Switzerland and grants elsewhere, in that order", () => {
    const s = consentDefaultsSnippet("eea")!;
    const calls: unknown[][] = [];
    const w: Record<string, unknown> = { localStorage: { getItem: () => null } };
    new Function("window", "localStorage", `var dataLayer;${s.replace("window.dataLayer=window.dataLayer||[];", "dataLayer=window.dataLayer=window.dataLayer||[];")}`)(w, w.localStorage);
    for (const a of w.dataLayer as IArguments[]) calls.push(Array.from(a));
    expect(calls[0]).toEqual([
      "consent",
      "default",
      { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", wait_for_update: 500, region: [...CONSENT_REGIONS] },
    ]);
    expect(calls[1]).toEqual(["consent", "default", { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }]);
    expect(calls[2]).toEqual(["set", "ads_data_redaction", true]);
    expect(CONSENT_REGIONS).toHaveLength(32);
    expect(CONSENT_REGIONS).toEqual(expect.arrayContaining(["DE", "FR", "IS", "LI", "NO", "GB", "CH"]));
  });

  it("denies everywhere in 'all' mode and replays a stored choice", () => {
    const s = consentDefaultsSnippet("all")!;
    const w: Record<string, unknown> = { localStorage: { getItem: () => "1" } };
    new Function("window", "localStorage", `var dataLayer;${s.replace("window.dataLayer=window.dataLayer||[];", "dataLayer=window.dataLayer=window.dataLayer||[];")}`)(w, w.localStorage);
    const calls = (w.dataLayer as IArguments[]).map((a) => Array.from(a));
    expect(calls[0]![2]).not.toHaveProperty("region");
    expect(calls.at(-1)).toEqual(["consent", "update", { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }]);
  });
});
