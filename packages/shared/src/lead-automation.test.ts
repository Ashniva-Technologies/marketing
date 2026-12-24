import { describe, expect, it } from "vitest";
import {
  businessMessagingEvent,
  checkEmail,
  checkPhone,
  fillReplyTemplate,
  formCountryCode,
  inWorkingHours,
  isGibberishName,
  leadMatchesRouting,
  leadSettingsSchema,
  DEFAULT_LEAD_SETTINGS,
  median,
  messagingConsentOf,
  renderWhatsAppTemplate,
  scoreLeadQuality,
  templateParamCount,
  whatsappReplySchema,
  type RoutableLead,
} from "./lead-automation";
import { countryCallingCodeOf, parsePhone, phoneRegionTerms, whatsappNumberOf } from "./phone";

describe("email check", () => {
  it("tells valid, invalid, throwaway and test addresses apart", () => {
    expect(checkEmail("asha@gmail.com")).toEqual({ valid: true, disposable: false, test: false });
    expect(checkEmail("asha@")?.valid).toBe(false);
    expect(checkEmail("a..b@gmail.com")?.valid).toBe(false);
    expect(checkEmail("x@mailinator.com")).toMatchObject({ valid: true, disposable: true });
    expect(checkEmail("x@sub.yopmail.com")?.disposable).toBe(true);
    expect(checkEmail("test@company.in")?.test).toBe(true);
    expect(checkEmail("ravi@example.com")?.test).toBe(true);
    expect(checkEmail("  ")).toBeNull();
  });
});

describe("phone check", () => {
  it("reads Indian numbers typed every common way", () => {
    for (const n of ["+91 98765 43210", "098765-43210", "9876543210", "0091 98765 43210", "91 98765 43210"]) {
      expect(checkPhone(n, "91")).toMatchObject({ valid: true, digits: "919876543210", callingCode: "91", test: false });
    }
  });

  it("rejects wrong lengths, numbers outside the country's ranges, letters and made-up numbers", () => {
    expect(checkPhone("+91 12345 6789", "91")).toMatchObject({ valid: false, reason: "That isn't a valid +91 mobile or landline number" });
    expect(checkPhone("+91 98765 4", "91")?.reason).toBe("A +91 number can't have 6 digits after the country code");
    // +91 0… and +1 0… aren't in use (libphonenumber's ranges), even at the right length.
    expect(checkPhone("+91 0876543210", "91")?.valid).toBe(false);
    expect(checkPhone("+1 015 555 0100", "91")?.valid).toBe(false);
    expect(checkPhone("98765", "91")?.valid).toBe(false);
    expect(checkPhone("call me", "91")?.valid).toBe(false);
    expect(checkPhone("9999999999", "91")).toMatchObject({ test: true });
    expect(checkPhone("+91 1234567890", "91")?.test).toBe(true);
  });

  it("keeps a foreign number's own country code", () => {
    expect(checkPhone("+1 (415) 555-0100", "91")).toMatchObject({ valid: true, callingCode: "1", country: "US" });
    expect(checkPhone("+44 7911 123456", "91")).toMatchObject({ valid: true, callingCode: "44" });
    expect(checkPhone("+49 30 12345678", "91")).toMatchObject({ valid: true, callingCode: "49", country: "DE", digits: "493012345678" });
  });

  it("reads numbers without a code by the workspace's country, then its time zone's code", () => {
    expect(checkPhone("050 123 4567", { country: "AE", callingCode: "91" })).toMatchObject({ valid: true, digits: "971501234567" });
    expect(checkPhone("(415) 555-0100", { callingCode: "1" })).toMatchObject({ valid: true, digits: "14155550100" });
    // No country known: only the length and made-up digits count (as before).
    expect(checkPhone("9876543210", null)).toMatchObject({ valid: true, digits: null, callingCode: null });
    expect(checkPhone("1111111111", null)).toMatchObject({ test: true });
    expect(checkPhone("12345", null)?.valid).toBe(false);
  });
});

describe("phone parsing", () => {
  it("keeps E.164 numbers as they are", () => {
    expect(parsePhone("+919876543210", "1")).toMatchObject({ digits: "919876543210", valid: true, international: true, type: "MOBILE" });
    // Meta's test numbers aren't in a real range but are still written to.
    expect(whatsappNumberOf("+15550783881", "91")).toBe("15550783881");
    expect(whatsappNumberOf("98111 22334", "91")).toBe("919811122334");
    expect(whatsappNumberOf("12345", "91")).toBeNull();
    expect(whatsappNumberOf("not a number", "91")).toBeNull();
  });

  it("names the phone's country for region rules", () => {
    expect(phoneRegionTerms("+44 7911 123456")).toEqual(expect.arrayContaining(["+44"]));
    expect(phoneRegionTerms("98765 43210", "91")).toEqual(["+91", "IN", "India"]);
    expect(countryCallingCodeOf("ae")).toBe("971");
    expect(countryCallingCodeOf("ZZ")).toBeNull();
  });
});

describe("name check", () => {
  it("flags keyboard mashing but not real names", () => {
    for (const n of ["asdfgh", "Qwerty", "xkcdbrt", "aaaaaa", "12345", "Rahul123456"]) expect(isGibberishName(n), n).toBe(true);
    for (const n of ["Asha Verma", "Rhythm", "K. Srinivas", "Lynn", "राहुल शर्मा", "Mohd. Irfan"]) expect(isGibberishName(n), n).toBe(false);
  });
});

describe("consent and country answers", () => {
  it("reads a consent question, if the form has one", () => {
    expect(messagingConsentOf({ whatsapp_opt_in: ["Yes"] })).toBe(true);
    expect(messagingConsentOf({ "Marketing consent": ["no"] })).toBe(false);
    expect(messagingConsentOf({ city: ["Pune"] })).toBeNull();
  });
  it("turns a country answer into a calling code", () => {
    expect(formCountryCode({ country: ["India"] })).toBe("91");
    expect(formCountryCode({ Country: ["+44"] })).toBe("44");
    expect(formCountryCode({ country_code: ["DE"] })).toBe("49");
    expect(formCountryCode({ city: ["Pune"] })).toBeNull();
  });
});

describe("quality score", () => {
  const ctx = { defaultCode: "91", repeats: { phone: 0, email: 0, ip: 0 } };

  it("calls a normal lead valid", () => {
    expect(scoreLeadQuality({ name: "Asha Verma", email: "asha@gmail.com", phone: "+91 98765 43210", fields: {} }, ctx)).toEqual({ quality: "VALID", score: 0, reasons: [] });
  });

  it("calls a throwaway email with a made-up phone spam, with reasons", () => {
    const v = scoreLeadQuality({ name: "test", email: "x@mailinator.com", phone: "9999999999", fields: {} }, ctx);
    expect(v.quality).toBe("SPAM");
    expect(v.reasons).toEqual(expect.arrayContaining(["Disposable email address (mailinator.com)", "Name is a test value"]));
  });

  it("weighs repeats, bot signals and a country that doesn't fit", () => {
    const repeat = scoreLeadQuality({ name: "Asha", email: "asha@gmail.com", phone: "9876543210", fields: {} }, { ...ctx, repeats: { phone: 3, email: 0, ip: 0 } });
    expect(repeat).toMatchObject({ quality: "SUSPICIOUS", reasons: ["Sent 4 times in 24 hours"] });
    const bot = scoreLeadQuality({ name: "Asha", email: "asha@gmail.com", phone: null, fields: {} }, { ...ctx, botSignal: "Form sent 0.4 seconds after the page opened (bot-like)" });
    expect(bot.quality).toBe("SUSPICIOUS");
    const abroad = scoreLeadQuality({ name: "Asha", email: "asha@gmail.com", phone: "+1 415 555 0100", fields: { country: ["India"] } }, ctx);
    expect(abroad.reasons).toHaveLength(2);
    expect(abroad.quality).toBe("SUSPICIOUS");
  });

  it("does not blame a lead read from the client's CRM for having no contact details", () => {
    const lead = { name: "Arun Das", email: null, phone: null, fields: {} };
    expect(scoreLeadQuality(lead, ctx)).toMatchObject({ quality: "SUSPICIOUS", reasons: ["No email or phone to follow up on"] });
    expect(scoreLeadQuality(lead, { ...ctx, contactInCrm: true })).toEqual({ quality: "VALID", score: 0, reasons: [] });
    // Its other signals still count.
    expect(scoreLeadQuality({ ...lead, name: "test" }, { ...ctx, contactInCrm: true }).quality).toBe("SUSPICIOUS");
  });

  it("trusts a phone verified with a one-time code", () => {
    const v = scoreLeadQuality({ name: "Asha", email: null, phone: "9999999999", fields: {}, verifiedPhoneAt: new Date() }, ctx);
    expect(v.quality).toBe("VALID");
    expect(v.reasons).toContain("Phone verified with a one-time code");
  });
});

describe("routing conditions", () => {
  const lead: RoutableLead = { platform: "META", campaignId: "c1", campaignName: "Diwali Sale Pune", source: "fb", formId: "f1", formName: "Offer form", fields: { city: ["Pune"], budget: ["50L+"] } };

  it("needs every condition to match; none matches everything", () => {
    expect(leadMatchesRouting(lead, [])).toBe(true);
    expect(leadMatchesRouting(lead, [{ field: "campaign", op: "contains", value: "diwali" }, { field: "region", op: "equals", value: "pune" }])).toBe(true);
    expect(leadMatchesRouting(lead, [{ field: "campaign", op: "contains", value: "diwali" }, { field: "region", op: "equals", value: "mumbai" }])).toBe(false);
    expect(leadMatchesRouting(lead, [{ field: "platform", op: "equals", value: "meta" }, { field: "source", op: "equals", value: "fb" }])).toBe(true);
    expect(leadMatchesRouting(lead, [{ field: "field", key: "Budget", op: "equals", value: "50l+" }])).toBe(true);
    expect(leadMatchesRouting({ ...lead, platform: null }, [{ field: "platform", op: "equals", value: "CRM" }])).toBe(true);
    // Region also reads the phone's country, with the workspace's code for a number typed without one.
    const noCity = { ...lead, fields: {}, phone: "98765 43210" };
    expect(leadMatchesRouting(noCity, [{ field: "region", op: "equals", value: "india" }], "91")).toBe(true);
    expect(leadMatchesRouting(noCity, [{ field: "region", op: "equals", value: "+91" }], "91")).toBe(true);
    expect(leadMatchesRouting(noCity, [{ field: "region", op: "equals", value: "india" }], "1")).toBe(false);
    expect(leadMatchesRouting({ ...noCity, phone: "+971 50 123 4567" }, [{ field: "region", op: "equals", value: "united arab emirates" }])).toBe(true);
  });
});

describe("working hours", () => {
  // Thursday 10 Dec 2026, 10:30 in India = 05:00 UTC.
  const thu1030 = new Date("2026-12-10T05:00:00Z");
  it("checks the day and time in the workspace's zone", () => {
    expect(inWorkingHours(null, thu1030, "Asia/Kolkata")).toBe(true);
    expect(inWorkingHours({ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }, thu1030, "Asia/Kolkata")).toBe(true);
    expect(inWorkingHours({ days: [6, 7], start: "09:00", end: "18:00" }, thu1030, "Asia/Kolkata")).toBe(false);
    expect(inWorkingHours({ days: [4], start: "11:00", end: "18:00" }, thu1030, "Asia/Kolkata")).toBe(false);
  });
  it("runs a night shift past midnight", () => {
    // Friday 01:30 in India belongs to Thursday's night shift.
    const fri0130 = new Date("2026-12-10T20:00:00Z");
    expect(inWorkingHours({ days: [4], start: "22:00", end: "06:00" }, fri0130, "Asia/Kolkata")).toBe(true);
    expect(inWorkingHours({ days: [5], start: "22:00", end: "06:00" }, fri0130, "Asia/Kolkata")).toBe(false);
  });
});

describe("settings and messages", () => {
  it("needs a template for the instant WhatsApp reply and sorts SLA steps", () => {
    expect(leadSettingsSchema.safeParse({ ...DEFAULT_LEAD_SETTINGS, whatsappAutoReply: true }).success).toBe(false);
    const ok = leadSettingsSchema.parse({ ...DEFAULT_LEAD_SETTINGS, slaMinutes: [60, 5, 15, 5] });
    expect(ok.slaMinutes).toEqual([5, 15, 60]);
  });
  it("fills the first name into replies", () => {
    expect(fillReplyTemplate("Hi {{ name }}, thanks!", { name: "Asha Verma" })).toBe("Hi Asha, thanks!");
    expect(fillReplyTemplate("Hi {{name}}", { name: null })).toBe("Hi there");
  });
  it("takes a text or a template reply", () => {
    expect(whatsappReplySchema.parse({ text: " hello " })).toEqual({ text: "hello" });
    expect(whatsappReplySchema.parse({ template: "follow_up" })).toEqual({ template: "follow_up", language: "en", params: [] });
    expect(whatsappReplySchema.safeParse({ template: "Bad Name" }).success).toBe(false);
  });
  it("maps stages to business messaging events", () => {
    expect(businessMessagingEvent("NEW", "Lead")).toBe("LeadSubmitted");
    expect(businessMessagingEvent("QUALIFIED", "Qualified")).toBe("QualifiedLead");
    expect(businessMessagingEvent("WON", "Purchase")).toBe("Purchase");
    expect(businessMessagingEvent("CONTACTED", "Contacted")).toBeNull();
  });
  it("takes the median", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("WhatsApp template text", () => {
  const components = [
    { type: "HEADER", format: "TEXT", text: "Hello" },
    { type: "BODY", text: "Hi {{1}}, see you on {{ 2 }}. {{1}}!" },
    { type: "FOOTER", text: "Acme" },
    { type: "BUTTONS" },
  ];
  it("fills the values in order and leaves missing ones", () => {
    expect(renderWhatsAppTemplate(components, ["Asha", "Monday"])).toBe("*Hello*\n\nHi Asha, see you on Monday. Asha!\n\n_Acme_");
    expect(renderWhatsAppTemplate(components, ["Asha"])).toContain("see you on {{ 2 }}");
    // A media header has no text.
    expect(renderWhatsAppTemplate([{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Hi" }])).toBe("Hi");
    expect(renderWhatsAppTemplate([])).toBeNull();
  });
  it("counts the values a body takes", () => {
    expect(templateParamCount("Hi {{1}}, {{3}} and {{2}}")).toBe(3);
    expect(templateParamCount("No values")).toBe(0);
    expect(templateParamCount(null)).toBe(0);
  });
});
