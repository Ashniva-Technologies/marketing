/**
 * Website alerts, client feedback on leads and the weekly summary reach WhatsApp channels by the groups each
 * channel ticks; and the AI summary card's API (read, regenerate, language) through the real app.
 * WhatsApp's Cloud API is a fetch stub; no AI service is configured, so the card uses the rule-based lines.
 */
import { encryptSecret, notify } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { as } from "../helpers/api";
import { resetDb } from "../helpers/db";
import { addMember, createOrg, createUser } from "../helpers/factories";

let orgId: string;
let workspaceId: string;
let propertyId: string;
let owner: { id: string };
let analyst: { id: string };
let manager: { id: string };
let fetchMock: ReturnType<typeof vi.fn>;

const WA = { phoneNumberId: "109876543210987", to: ["919876543210"], template: "ashniva_alert", language: "en" };
const whatsapp = (name: string, events: string[]) =>
  prisma.alertWebhook.create({ data: { orgId, name, kind: "WHATSAPP", urlEnc: encryptSecret(JSON.stringify(WA)), urlHint: "WhatsApp", secretEnc: encryptSecret("test-token"), events } });
const sentTexts = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)).template.components[0].parameters[0].text as string);

beforeAll(async () => {
  process.env.AI_API_KEY = "";
  process.env.ANTHROPIC_API_KEY = "";
  await resetDb();
  owner = await createUser();
  const made = await createOrg(owner);
  orgId = made.org.id;
  workspaceId = made.workspace.id;
  analyst = await createUser();
  manager = await createUser();
  await addMember(orgId, analyst, "ANALYST", [workspaceId]);
  await addMember(orgId, manager, "MANAGER", [workspaceId]);
  const site = await prisma.siteProperty.create({ data: { orgId, workspaceId, name: "Acme", domain: "acme.com", publicKey: `pk_live_${Math.random()}` } });
  propertyId = site.id;
  await prisma.siteEvent.createMany({ data: [1, 2].map((i) => ({ propertyId, visitorId: `v${i}`, sessionId: `s${i}`, type: "pageview", path: "/", createdAt: new Date(Date.now() - 8 * 86_400_000) })) });
});

beforeEach(async () => {
  await prisma.alertWebhook.deleteMany();
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("WhatsApp alert routing", () => {
  it("sends website alerts only to channels that take them", async () => {
    await whatsapp("Site", ["site"]);
    await whatsapp("Rules only", ["rules"]);
    for (const type of ["site.tracking_stopped", "site.traffic_drop", "site.form_drop", "site.error_spike", "site.ads_paused"]) {
      await notify({ orgId, workspaceId, type, title: `Alert ${type}`, body: "Line one\nLine two", link: `/w/${workspaceId}/site`, roles: ["OWNER"] });
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(sentTexts()[0]).toBe(`Alert site.tracking_stopped · Line one · Line two · http://localhost:3100/w/${workspaceId}/site`);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("https://graph.facebook.com/v27.0/109876543210987/messages");
    // Meta's template message shape, with the number in international form.
    expect(JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body))).toMatchObject({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "+919876543210",
      type: "template",
      template: { name: "ashniva_alert", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text" }] }] },
    });
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  it("sends client feedback on leads to channels that tick it, and to 'all alerts' channels", async () => {
    await whatsapp("Leads", ["leads"]);
    await whatsapp("Everything", []);
    await whatsapp("Site only", ["site"]);
    await notify({ orgId, workspaceId, type: "lead.client_feedback", title: "Your client marked a lead as good", body: "R*** (Spring sale)", roles: ["OWNER"] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the weekly summary off channels that didn't tick it", async () => {
    await whatsapp("Everything", []);
    await whatsapp("Summary", ["siteSummary"]);
    const { deliverToWebhooks } = await import("@ashniva/core");
    expect(await deliverToWebhooks({ orgId, workspaceId, type: "site_summary.weekly", title: "acme.com: last week", body: "a\nb\nc" })).toBe(1);
    expect(sentTexts()).toEqual(["acme.com: last week · a · b · c"]);
  });

  it("records a failed send on the channel without throwing", async () => {
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ error: { message: "(#132001) Template name does not exist in the translation", type: "OAuthException", code: 132001, error_data: { messaging_product: "whatsapp", details: "template name (ashniva_alert) does not exist in en" } } }), { status: 400 }),
    );
    const hook = await whatsapp("Site", ["site"]);
    await notify({ orgId, workspaceId, type: "site.form_drop", title: "Form drop", roles: ["OWNER"] });
    const after = await prisma.alertWebhook.findUniqueOrThrow({ where: { id: hook.id } });
    expect(after.lastStatus).toBe(400);
    expect(after.lastError).toContain("(#132001) Template name does not exist in the translation: template name (ashniva_alert) does not exist in en");
  });
});

describe("AI summary card API", () => {
  const url = (rest = "") => `/api/workspaces/${workspaceId}/site/properties/${propertyId}/ai-summary${rest}`;

  it("reads the rule-based summary when AI isn't set up, and caches it", async () => {
    const res = await (await as(analyst)).get(url());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ source: "RULES", language: "en", canRegenerate: false });
    expect(res.body.lines.length).toBeGreaterThanOrEqual(3);
    expect(await prisma.siteAiSummary.count({ where: { propertyId } })).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lets managers regenerate (rate-limited) and reads an old Hinglish setting as English; analysts can't", async () => {
    const a = await as(analyst);
    expect((await a.post(url("/regenerate"))).status).toBe(403);
    expect((await a.put(url("/settings")).send({ language: "hi" })).status).toBe(403);

    const m = await as(manager);
    await m.get(url());
    expect((await m.post(url("/regenerate"))).status).toBe(429);
    await prisma.siteAiSummary.updateMany({ where: { propertyId }, data: { generatedAt: new Date(Date.now() - 120_000) } });
    const regen = await m.post(url("/regenerate"));
    expect(regen.status).toBe(200);
    expect(regen.body.regenerationsLeft).toBe(4);

    expect((await m.put(url("/settings")).send({ language: "fr" })).status).toBe(422);
    // A page opened before summaries became English only can still send "hi", and the site may have it stored.
    await prisma.siteProperty.update({ where: { id: propertyId }, data: { summaryLanguage: "hi" } });
    await prisma.siteAiSummary.updateMany({ where: { propertyId }, data: { language: "hi", lines: ["Pichle hafte 0 visitors aaye."] } });
    const old = await m.put(url("/settings")).send({ language: "hi" });
    expect(old.status).toBe(200);
    expect(old.body.language).toBe("en");
    expect(old.body.lines[0]).toMatch(/^Last week .* visitors/);
    expect((await prisma.siteProperty.findUniqueOrThrow({ where: { id: propertyId } })).summaryLanguage).toBe("en");
  });

  it("hides another workspace's site", async () => {
    const other = await createUser();
    await createOrg(other);
    expect((await (await as(other)).get(url())).status).toBe(404);
  });
});
