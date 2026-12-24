/**
 * The AI weekly summary of a website: totals only (never lead contact details), strict JSON from the model,
 * the rule-based fallback, the per-week cache, the regeneration limit, and its place in the Monday email
 * and on the WhatsApp channels that ticked it. The model is always a stub; fetch is a stub too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../../test/helpers/db";
import { createOrg, createUser } from "../../../test/helpers/factories";
import { encryptSecret } from "../src/crypto";
import * as mailer from "../src/mailer";
import { SummaryRateLimitError, collectSiteWeek, lastFullWeek, ruleBasedSummary, setSiteSummaryAi, siteWeeklySummary, summaryPrompt, type SiteSummaryAi } from "../src/site-ai-summary";
import { sendWeeklySiteEmails } from "../src/site-weekly";

const MONDAY_9 = new Date("2026-12-07T09:10:00Z");
let orgId: string;
let workspaceId: string;
let propertyId: string;

const aiAnswer = (data: { happened: string; why: string; extra: string; fix: string }) =>
  vi.fn<SiteSummaryAi>(async () => ({ data, model: "claude-sonnet-5-5", inputTokens: 900, outputTokens: 120 }));

beforeEach(async () => {
  process.env.AI_API_KEY = "";
  process.env.ANTHROPIC_API_KEY = "";
  await prisma.$transaction([prisma.organization.deleteMany(), prisma.user.deleteMany(), prisma.platformSetting.deleteMany()]);
  const owner = await createUser();
  const made = await createOrg(owner);
  orgId = made.org.id;
  workspaceId = made.workspace.id;
  await prisma.workspace.update({ where: { id: workspaceId }, data: { timezone: "UTC", currency: "INR" } });
  const site = await prisma.siteProperty.create({ data: { orgId, workspaceId, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}`, weeklyEmailTo: ["client@example.com"] } });
  propertyId = site.id;
  const at = new Date("2026-12-03T10:00:00Z");
  await prisma.siteEvent.createMany({
    data: [
      ...[1, 2, 3, 4].map((i) => ({ propertyId, visitorId: `v${i}`, sessionId: `s${i}`, type: "pageview", path: "/contact", createdAt: at })),
      ...[1, 2, 3, 4].map((i) => ({ propertyId, visitorId: `v${i}`, sessionId: `s${i}`, type: "event", name: "form_start", path: "/contact", props: { form: "Enquiry" }, createdAt: at })),
      ...[1, 2, 3].map((i) => ({ propertyId, visitorId: `v${i}`, sessionId: `s${i}`, type: "event", name: "form_field", path: "/contact", props: { form: "Enquiry", field: "Budget" }, createdAt: new Date(at.getTime() + 1000) })),
      { propertyId, visitorId: "v4", sessionId: "s4", type: "event", name: "form_submit", path: "/contact", props: { form: "Enquiry" }, createdAt: at },
      { propertyId, visitorId: "v1", sessionId: "s1", type: "event", name: "whatsapp_click", path: "/contact", createdAt: at },
    ],
  });
  await prisma.lead.create({ data: { orgId, workspaceId, name: "Priya Secretname", email: "priya.secret@example.com", phone: "+919812345678", externalId: "lead-1", fields: {}, createdTime: at, status: "QUALIFIED", createdAt: at } });
});
afterEach(() => {
  setSiteSummaryAi(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the week's numbers", () => {
  it("picks the last full Monday-to-Sunday week", () => {
    expect(lastFullWeek("2026-12-07")).toEqual({ weekStart: "2026-11-30", weekEnd: "2026-12-06" });
    expect(lastFullWeek("2026-12-10")).toEqual({ weekStart: "2026-11-30", weekEnd: "2026-12-06" });
    expect(lastFullWeek("2026-12-13")).toEqual({ weekStart: "2026-11-30", weekEnd: "2026-12-06" });
    expect(lastFullWeek("2026-12-14")).toEqual({ weekStart: "2026-12-07", weekEnd: "2026-12-13" });
  });

  it("counts visitors, leads, form drop-offs and WhatsApp taps, and the prompt carries no lead contact details", async () => {
    const site = await prisma.siteProperty.findUniqueOrThrow({ where: { id: propertyId } });
    const s = await collectSiteWeek(site, "2026-11-30", "INR");
    expect(s).toMatchObject({ visitors: 4, leads: 1, qualified: 1, whatsappTaps: 1 });
    expect(s.forms[0]).toMatchObject({ form: "Enquiry", starts: 4, sent: 1, stoppedAt: "Budget" });
    const prompt = summaryPrompt(s);
    for (const secret of ["Priya", "Secretname", "priya.secret", "9812345678"]) expect(prompt).not.toContain(secret);
  });

  it("writes rule-based lines in English, ending with the one fix", async () => {
    const site = await prisma.siteProperty.findUniqueOrThrow({ where: { id: propertyId } });
    const s = await collectSiteWeek(site, "2026-11-30", "INR");
    const en = ruleBasedSummary(s);
    expect(en[0]).toContain("4 visitors");
    expect(en.at(-1)).toMatch(/^Fix first: shorten the form on \/contact/);
  });
});

describe("siteWeeklySummary", () => {
  it("uses the model's JSON when allowed, charges the tokens, and caches it for the week", async () => {
    const ai = aiAnswer({ happened: "4 people visited and 1 became a lead.", why: "3 of 4 gave up at the Budget field.", extra: "", fix: "Make Budget optional." });
    setSiteSummaryAi(ai);
    const row = await siteWeeklySummary(propertyId, { now: MONDAY_9 });
    expect(row).toMatchObject({ weekStart: "2026-11-30", source: "AI", language: "en", lines: ["4 people visited and 1 became a lead.", "3 of 4 gave up at the Budget field.", "Make Budget optional."] });
    expect(ai).toHaveBeenCalledTimes(1);
    expect(ai.mock.calls[0]![0].prompt).not.toContain("priya");
    const usage = await prisma.aiTokenLedger.findFirstOrThrow({ where: { orgId, type: "USAGE" } });
    expect(usage).toMatchObject({ feature: "site.summary", tokens: -1020 });

    await siteWeeklySummary(propertyId, { now: new Date(MONDAY_9.getTime() + 3600_000) });
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it("falls back to the rules when the model fails, answers badly, or the org is out of tokens", async () => {
    setSiteSummaryAi(vi.fn<SiteSummaryAi>(async () => { throw new Error("provider down"); }));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await siteWeeklySummary(propertyId, { now: MONDAY_9 })).source).toBe("RULES");

    await prisma.siteAiSummary.deleteMany();
    setSiteSummaryAi(aiAnswer({ happened: "", why: "", extra: "", fix: "Only this." }));
    expect((await siteWeeklySummary(propertyId, { now: MONDAY_9 })).source).toBe("RULES");

    await prisma.siteAiSummary.deleteMany();
    await prisma.organization.update({ where: { id: orgId }, data: { aiTokenBalance: 0 } });
    const ai = aiAnswer({ happened: "a", why: "b", extra: "", fix: "c" });
    setSiteSummaryAi(ai);
    expect((await siteWeeklySummary(propertyId, { now: MONDAY_9 })).source).toBe("RULES");
    expect(ai).not.toHaveBeenCalled();
  });

  it("uses the rules when no AI is set up", async () => {
    const row = await siteWeeklySummary(propertyId, { now: MONDAY_9 });
    expect(row.source).toBe("RULES");
    expect(row.lines.length).toBeGreaterThanOrEqual(3);
  });

  it("rewrites a summary saved in Hinglish in English, and limits regeneration", async () => {
    const ai = aiAnswer({ happened: "a", why: "b", extra: "", fix: "c" });
    setSiteSummaryAi(ai);
    await siteWeeklySummary(propertyId, { now: MONDAY_9 });
    await expect(siteWeeklySummary(propertyId, { now: new Date(MONDAY_9.getTime() + 10_000), regenerate: true })).rejects.toBeInstanceOf(SummaryRateLimitError);

    // A site and a cached row from when "hi" meant Hinglish: rewritten in English, not counted as a regeneration.
    await prisma.siteProperty.update({ where: { id: propertyId }, data: { summaryLanguage: "hi" } });
    await prisma.siteAiSummary.updateMany({ where: { propertyId }, data: { language: "hi", lines: ["Pichle hafte 4 visitors aaye."] } });
    const row = await siteWeeklySummary(propertyId, { now: new Date(MONDAY_9.getTime() + 20_000) });
    expect(row).toMatchObject({ language: "en", lines: ["a", "b", "c"], regenCount: 0 });
    expect(ai).toHaveBeenCalledTimes(2);
    expect(`${ai.mock.calls[1]![0].system}${ai.mock.calls[1]![0].prompt}`).toContain("Write in plain English");
    expect(`${ai.mock.calls[1]![0].system}${ai.mock.calls[1]![0].prompt}`).not.toContain("Hinglish");

    let t = MONDAY_9.getTime() + 20_000;
    for (let i = 0; i < 5; i++) {
      t += 61_000;
      expect((await siteWeeklySummary(propertyId, { now: new Date(t), regenerate: true })).regenCount).toBe(i + 1);
    }
    await expect(siteWeeklySummary(propertyId, { now: new Date(t + 61_000), regenerate: true })).rejects.toThrow(/5 times a week/);
  });
});

describe("Monday email and channels", () => {
  it("puts the summary at the top of the client email and sends it to a WhatsApp channel that ticked it", async () => {
    setSiteSummaryAi(aiAnswer({ happened: "Quiet week with 4 visitors.", why: "Most gave up at Budget.", extra: "", fix: "Make Budget optional." }));
    const send = vi.spyOn(mailer, "sendMail").mockResolvedValue();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const config = { phoneNumberId: "109876543210987", to: ["919876543210"], template: "ashniva_alert", language: "en" };
    const hook = (events: string[], name: string) =>
      prisma.alertWebhook.create({ data: { orgId, name, kind: "WHATSAPP", urlEnc: encryptSecret(JSON.stringify(config)), urlHint: "WhatsApp", secretEnc: encryptSecret("test-token"), events } });
    await hook([], "All alerts");
    const opted = await hook(["siteSummary"], "Weekly");

    expect(await sendWeeklySiteEmails(MONDAY_9)).toEqual({ checked: 1, sent: 1 });
    const body = send.mock.calls[0]![0].body;
    expect(body.indexOf("AI summary")).toBeLessThan(body.indexOf("Here is how"));
    expect(body).toContain("Make Budget optional.");

    // Only the channel that ticked the weekly summary got it ("all alerts" doesn't include it).
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toContain("/109876543210987/messages");
    expect(JSON.parse(String(init.body)).template.components[0].parameters[0].text).toContain("Make Budget optional.");
    expect((await prisma.alertWebhook.findUniqueOrThrow({ where: { id: opted.id } })).lastStatus).toBe(200);
  });

  it("sends the summary to channels for a site with no client emails, once", async () => {
    await prisma.siteProperty.update({ where: { id: propertyId }, data: { weeklyEmailTo: [] } });
    const send = vi.spyOn(mailer, "sendMail").mockResolvedValue();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await prisma.alertWebhook.create({
      data: { orgId, name: "Weekly", kind: "WHATSAPP", urlEnc: encryptSecret(JSON.stringify({ phoneNumberId: "109876543210987", to: ["919876543210"], template: "ashniva_alert", language: "en" })), urlHint: "WhatsApp", secretEnc: encryptSecret("t"), events: ["siteSummary"] },
    });
    expect(await sendWeeklySiteEmails(MONDAY_9)).toEqual({ checked: 1, sent: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await sendWeeklySiteEmails(new Date(MONDAY_9.getTime() + 30 * 60_000))).toMatchObject({ sent: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
