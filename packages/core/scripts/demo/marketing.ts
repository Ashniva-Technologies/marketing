/**
 * Demo data for the leads, marketing, measurement and AI screens of the "Ashniva Retail" workspace, so a tester can
 * click through every feature without connecting anything real. Idempotent: fixed `demo-` ids, upserts and existence
 * checks, so running it again never duplicates rows. Makes no network calls (sample connections only).
 *
 *   . .data/tester/env.sh && cd packages/core && pnpm exec tsx scripts/demo/marketing.ts
 */
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { loadEnv } from "../../src/env";

loadEnv();

type Db = typeof import("@ashniva/db").prisma;
type Json = import("@ashniva/db").Prisma.InputJsonValue;

const ORG_ID = "cmxczkl3f0001208ogxiuoj74";
const WS_ID = "cmxczkl3k0003208onj8ei2rx";
const OWNER_EMAIL = "demo@ashniva.com";
const CRM_ID = "demo-crm-lsq";

const DAY = 86_400_000;
const MIN = 60_000;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const j = (v: unknown) => v as Json;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const dateOnly = (day: string) => new Date(`${day}T00:00:00Z`);

/** Deterministic random numbers, so a re-run makes the same choices. */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!,
    chance: (p: number) => next() < p,
  };
}
const hashFrac = (s: string) => parseInt(sha(s).slice(0, 8), 16) / 0xffffffff;

const FIRST = ["Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Karan", "Rahul", "Siddharth", "Ishaan", "Kabir", "Ananya", "Diya", "Priya", "Sneha", "Kavya", "Neha", "Pooja", "Riya", "Meera", "Aisha", "Tanvi", "Shreya", "Nikhil", "Varun", "Harsh"];
const LAST = ["Sharma", "Verma", "Gupta", "Iyer", "Reddy", "Nair", "Patel", "Shah", "Mehta", "Joshi", "Kulkarni", "Banerjee", "Chatterjee", "Singh", "Malhotra", "Kapoor", "Agarwal", "Rao", "Pillai", "Desai"];
const CITIES = ["Mumbai", "Delhi", "Bengaluru", "Hyderabad", "Chennai", "Pune", "Kolkata", "Ahmedabad", "Jaipur", "Lucknow"];
const phoneOf = (r: ReturnType<typeof rng>) => `+91 9${r.int(1000, 9999)}${r.int(10000, 99999)}`.replace(/^(\+91 \d{5})(\d{5})$/, "$1 $2");

type Ctx = {
  prisma: Db;
  now: Date;
  userId: string;
  propertyId: string | null;
  propertyDomain: string;
  campaigns: { id: string; name: string; platform: string; objective: string | null; dailyBudget: number; adAccountId: string }[];
  log: (feature: string, msg: string) => void;
};

const campaignByName = (ctx: Ctx, part: string, platform?: string) => ctx.campaigns.find((c) => c.name.includes(part) && (!platform || c.platform === platform));

// ───────── Leads: speed to lead (routing, SLA) ─────────

async function seedLeadSpeed(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  await prisma.leadSettings.upsert({
    where: { workspaceId: WS_ID },
    create: {
      workspaceId: WS_ID,
      routingEnabled: true,
      slaEnabled: true,
      slaMinutes: [5, 15, 60],
      // Instant replies stay off: switching them on would send real WhatsApp messages / emails for new leads.
      whatsappAutoReply: false,
      whatsappTemplate: "lead_welcome_hinglish",
      whatsappLanguage: "en",
      whatsappTemplateName: true,
      emailAutoReply: false,
      emailSubject: "Thanks for reaching out to Ashniva Retail",
      emailBody: "Namaste {{name}},\n\nThank you for your enquiry! Our stylist will call you within 30 minutes (10am–7pm, Mon–Sat).\n\nTeam Ashniva Retail",
      duplicateWindowHours: 24,
      spamSignal: false,
    },
    update: {},
  });

  const rules = [
    { id: "demo-route-wedding", name: "Wedding & bridal enquiries", position: 0, conditions: [{ field: "field", key: "occasion", op: "contains", value: "wedding" }] },
    { id: "demo-route-north", name: "Delhi NCR & Jaipur (North team)", position: 1, conditions: [{ field: "region", op: "contains", value: "Delhi" }] },
    { id: "demo-route-meta", name: "Meta lead forms", position: 2, conditions: [{ field: "platform", op: "equals", value: "META" }] },
    { id: "demo-route-all", name: "Everything else (round robin)", position: 3, conditions: [] },
  ];
  for (const r of rules) {
    await prisma.leadRoutingRule.upsert({
      where: { id: r.id },
      create: { id: r.id, workspaceId: WS_ID, name: r.name, position: r.position, conditions: j(r.conditions), userIds: [userId], enabled: true },
      update: {},
    });
  }
  await prisma.leadRoutingMember.upsert({
    where: { workspaceId_userId: { workspaceId: WS_ID, userId } },
    create: { workspaceId: WS_ID, userId, away: false, maxOpenLeads: 250, workingHours: j({ days: [1, 2, 3, 4, 5, 6], start: "10:00", end: "19:00" }) },
    update: {},
  });

  // Recent leads: assigned, with the time to first contact (most within the 5-minute SLA, some late, a few waiting).
  const leads = await prisma.lead.findMany({
    where: { workspaceId: WS_ID, createdTime: { gte: new Date(now.getTime() - 30 * DAY), lte: new Date(now.getTime() - 60 * MIN) }, slaStartAt: null, assignedToId: null, quality: { not: "SPAM" } },
    select: { id: true, createdTime: true, status: true, platform: true, fields: true },
  });
  let contacted = 0;
  let waiting = 0;
  for (const l of leads) {
    const f = hashFrac(`speed:${l.id}`);
    const g = hashFrac(`status:${l.id}`);
    const fields = (l.fields ?? {}) as Record<string, string[] | undefined>;
    const occasion = (fields.occasion?.[0] ?? "").toLowerCase();
    const city = fields.city?.[0] ?? "";
    const ruleId = occasion.includes("wedding") ? "demo-route-wedding" : /delhi/i.test(city) ? "demo-route-north" : l.platform === "META" ? "demo-route-meta" : "demo-route-all";
    const start = l.createdTime;
    const data: Parameters<Db["lead"]["update"]>[0]["data"] = { assignedToId: userId, assignedAt: new Date(start.getTime() + 2000), routingRuleId: ruleId, slaStartAt: start };
    if (f < 0.88 || l.status !== "NEW") {
      // Minutes to first contact: mostly 1–5, a tail up to ~2 hours.
      const minutes = f < 0.55 ? 1 + f * 7 : f < 0.78 ? 5 + (f - 0.55) * 60 : 18 + (f - 0.78) * 900;
      const at = new Date(start.getTime() + Math.round(minutes * MIN));
      data.firstContactedAt = at;
      data.firstContactVia = g < 0.5 ? "call" : g < 0.8 ? "whatsapp" : "status";
      data.slaLevel = minutes > 60 ? 3 : minutes > 15 ? 2 : minutes > 5 ? 1 : 0;
      if (l.status === "NEW") {
        const status = g < 0.08 ? "WON" : g < 0.3 ? "QUALIFIED" : g < 0.37 ? "LOST" : "CONTACTED";
        data.status = status;
        data.statusUpdatedAt = new Date(at.getTime() + (status === "CONTACTED" ? 0 : Math.round(g * 5 * DAY)));
        data.statusUpdatedById = userId;
        if (status === "WON") data.value = 12_000 + Math.round(hashFrac(`value:${l.id}`) * 68) * 1000;
      }
      contacted++;
    } else {
      // Still waiting: already escalated, so the SLA job sends nothing new for these.
      data.slaLevel = 3;
      waiting++;
    }
    await prisma.lead.update({ where: { id: l.id }, data });
  }
  ctx.log("C5 Speed to lead", `settings + ${rules.length} routing rules + 1 member; ${leads.length} recent leads assigned now (${contacted} contacted, ${waiting} waiting)`);
}

// ───────── Call tracking (Exotel) ─────────

async function seedCalls(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const { encryptSecret } = await import("../../src/crypto");
  await prisma.callProvider.upsert({
    where: { workspaceId: WS_ID },
    create: {
      id: "demo-call-provider",
      orgId: ORG_ID,
      workspaceId: WS_ID,
      provider: "exotel",
      accountSid: "ashnivaretail1",
      apiKey: "demo-exotel-api-key",
      secretEnc: encryptSecret("demo-placeholder-not-a-real-token"),
      apiHost: "api.in.exotel.com",
      webhookTokenHash: sha("demo-call-webhook-token"),
      forwardTo: "+91 22 4890 1200",
      recordCalls: true,
      aiEnabled: true,
      qualifyLeads: true,
      missedCallAlert: true,
      lastWebhookAt: new Date(now.getTime() - 3 * 3600_000),
      createdById: userId,
    },
    update: {},
  });

  const metaLead = campaignByName(ctx, "Lead Gen – Free Style");
  const generic = campaignByName(ctx, "Search – Generic");
  const brand = campaignByName(ctx, "Search – Brand", "GOOGLE");
  const numbers = [
    { id: "demo-ctn-meta", number: "+91 80 4718 2201", label: "Meta – Free Style Consultation", platform: "META" as const, campaignId: metaLead?.id ?? null, utmSource: "facebook" },
    { id: "demo-ctn-google", number: "+91 80 4718 2202", label: "Google Search – Ethnic Wear", platform: "GOOGLE" as const, campaignId: generic?.id ?? null, utmSource: "google" },
    { id: "demo-ctn-brand", number: "+91 80 4718 2203", label: "Google Search – Brand", platform: "GOOGLE" as const, campaignId: brand?.id ?? null, utmSource: "google" },
    { id: "demo-ctn-print", number: "+91 80 4718 2204", label: "Hindustan Times print ad", platform: null, campaignId: null, utmSource: "print" },
  ];
  for (const n of numbers) {
    await prisma.callTrackingNumber.upsert({
      where: { id: n.id },
      create: { id: n.id, workspaceId: WS_ID, number: n.number, numberKey: n.number.replace(/\D/g, "").slice(-10), label: n.label, kind: "source", platform: n.platform, campaignId: n.campaignId, utmSource: n.utmSource },
      update: { platform: n.platform, campaignId: n.campaignId },
    });
  }
  // Pool number on the tracked website (dynamic number insertion), with its site number row.
  if (ctx.propertyId) {
    await prisma.siteCallNumber.upsert({
      where: { id: "demo-site-callnum-1" },
      create: { id: "demo-site-callnum-1", propertyId: ctx.propertyId, number: "+91 80 4718 2210", label: "Website – paid visitors", matchSource: "paid" },
      update: {},
    });
    await prisma.callTrackingNumber.upsert({
      where: { id: "demo-ctn-pool" },
      create: { id: "demo-ctn-pool", workspaceId: WS_ID, number: "+91 80 4718 2210", numberKey: "8047182210", label: "Website pool (paid visitors)", kind: "pool", propertyId: ctx.propertyId, siteNumberId: "demo-site-callnum-1" },
      update: {},
    });
  }

  const leadPool = await prisma.lead.findMany({ where: { workspaceId: WS_ID, platform: "META", phone: { not: null } }, select: { id: true, phone: true, campaignId: true }, orderBy: { createdTime: "desc" }, take: 40 });
  const r = rng("calls");
  const existing = await prisma.call.count({ where: { workspaceId: WS_ID, externalId: { startsWith: "demo-call-" } } });
  if (existing === 0) {
    const rows: import("@ashniva/db").Prisma.CallCreateManyInput[] = [];
    for (let i = 0; i < 84; i++) {
      const n = numbers[i % 7 === 0 ? 3 : i % 3 === 0 ? 2 : i % 2 === 0 ? 1 : 0]!;
      const d = r.int(0, 44);
      const startedAt = new Date(now.getTime() - d * DAY - r.int(0, 9) * 3600_000 - r.int(0, 59) * MIN - 2 * 3600_000);
      const status = r.chance(0.74) ? "answered" : r.chance(0.7) ? "missed" : "busy";
      const answered = status === "answered";
      const lead = answered && r.chance(0.35) ? leadPool[i % Math.max(1, leadPool.length)] : undefined;
      rows.push({
        id: `demo-call-${i}`,
        orgId: ORG_ID,
        workspaceId: WS_ID,
        provider: "exotel",
        externalId: `demo-call-${i}`,
        trackingNumberId: n.id,
        fromNumber: lead?.phone ?? phoneOf(r),
        toNumber: n.number,
        status,
        answered,
        durationSec: answered ? r.int(35, 540) : 0,
        startedAt,
        verified: true,
        leadId: lead?.id ?? null,
        newLead: false,
        platform: n.platform,
        campaignId: n.campaignId,
        campaignName: n.campaignId ? ctx.campaigns.find((c) => c.id === n.campaignId)?.name ?? null : null,
        sourceLabel: n.label,
        missedAlertAt: answered ? null : new Date(startedAt.getTime() + MIN),
        aiStatus: answered ? "skipped" : "none",
        aiError: answered ? "Demo call: no recording to transcribe." : null,
      });
    }
    await prisma.call.createMany({ data: rows, skipDuplicates: true });
    // A few with an AI read-out of the recording.
    const scored = [
      {
        id: "demo-call-1",
        transcript:
          "Caller: Hello, mujhe bridal lehenga dekhna tha, aapka ad Instagram par dekha.\nAgent: Ji bilkul! Aapki shaadi kab hai?\nCaller: February mein. Budget around 60 hazaar hai.\nAgent: Perfect, hamare Andheri store mein 40 se 90 hazaar ki range hai. Saturday 4 baje appointment book kar doon?\nCaller: Haan, Saturday theek hai.\nAgent: Done, aapko WhatsApp par confirmation aa jayega.",
        intent: "Bridal lehenga purchase for a February wedding",
        qualified: true,
        summary: "Bride-to-be with a ₹60k budget saw the Instagram ad; store appointment booked for Saturday 4 pm at Andheri.",
        sentiment: "positive",
        outcome: "booked",
        nextStep: "Send WhatsApp confirmation and a lookbook before Saturday.",
      },
      {
        id: "demo-call-3",
        transcript:
          "Caller: Hi, kurta sets ka price kya hai?\nAgent: Cotton kurta sets 1,499 se start hote hain, festive collection 3,999 se.\nCaller: Online order ho sakta hai? COD hai?\nAgent: Haan, COD available hai, 3-5 din mein delivery.\nCaller: Okay, main website par dekh leti hoon.",
        intent: "Price check on kurta sets",
        qualified: false,
        summary: "Asked for kurta set prices and COD; will browse the website. No purchase intent date.",
        sentiment: "neutral",
        outcome: "price_asked",
        nextStep: "Retarget with the festive collection carousel.",
      },
      {
        id: "demo-call-5",
        transcript:
          "Caller: Mera order 10 din se nahi aaya, tracking bhi update nahi ho raha.\nAgent: Sorry for the delay, order number bata dijiye.\nCaller: AR-20817.\nAgent: Courier mein stuck hai, main escalate kar raha hoon, kal tak update dunga.",
        intent: "Delivery complaint for an existing order",
        qualified: false,
        summary: "Existing customer complaining about a 10-day delivery delay (order AR-20817); escalated to courier.",
        sentiment: "negative",
        outcome: "complaint",
        nextStep: "Call back tomorrow with the courier update.",
      },
      {
        id: "demo-call-9",
        transcript:
          "Caller: Corporate gifting ke liye 150 pieces chahiye Diwali ke liye.\nAgent: Zaroor, hamari bulk team aapko quote bhej degi. Email ID mil sakti hai?\nCaller: Haan, procurement@ email par bhej dijiye.\nAgent: Kal tak quote aa jayega.",
        intent: "Bulk corporate gifting order (150 pieces)",
        qualified: true,
        summary: "Corporate buyer needs 150 gift sets for Diwali; quote promised by tomorrow.",
        sentiment: "positive",
        outcome: "booked",
        nextStep: "Send the bulk quote and follow up in 2 days.",
      },
    ];
    // The rest of the longer answered calls: a short AI read-out each (no transcript kept for these).
    const longCalls = await prisma.call.findMany({ where: { workspaceId: WS_ID, externalId: { startsWith: "demo-call-" }, answered: true, durationSec: { gte: 150 } }, select: { id: true } });
    const quick = [
      { qualified: true, outcome: "booked", sentiment: "positive", intent: "Store visit for a wedding outfit", summary: "Wants to visit the store this weekend for a wedding outfit; appointment booked.", nextStep: "Send the store location on WhatsApp." },
      { qualified: true, outcome: "price_asked", sentiment: "positive", intent: "Lehenga price range and EMI", summary: "Asked about lehenga prices and EMI options; budget around ₹40k.", nextStep: "Share EMI options and 3 matching designs." },
      { qualified: false, outcome: "info", sentiment: "neutral", intent: "Store timings", summary: "Asked for store timings and parking.", nextStep: "None." },
      { qualified: false, outcome: "wrong_number", sentiment: "neutral", intent: "Wrong number", summary: "Caller was looking for a different business.", nextStep: "None." },
    ];
    for (const [i, c] of longCalls.entries()) {
      const q = quick[i % quick.length]!;
      await prisma.call.update({ where: { id: c.id }, data: { ...q, aiStatus: "done", aiError: null, aiAttempts: 1, scoredAt: now } });
    }
    for (const s of scored) {
      const { id, ...rest } = s;
      await prisma.call.updateMany({ where: { id, answered: true }, data: { ...rest, aiStatus: "done", aiError: null, aiAttempts: 1, scoredAt: now } });
      await prisma.call.updateMany({ where: { id, answered: false }, data: { status: "answered", answered: true, durationSec: 312, missedAlertAt: null, ...rest, aiStatus: "done", aiError: null, aiAttempts: 1, scoredAt: now } });
    }
  }
  for (const n of numbers) {
    const name = n.campaignId ? (ctx.campaigns.find((c) => c.id === n.campaignId)?.name ?? null) : null;
    await prisma.call.updateMany({ where: { workspaceId: WS_ID, trackingNumberId: n.id, externalId: { startsWith: "demo-call-" } }, data: { platform: n.platform, campaignId: n.campaignId, campaignName: name } });
  }
  const total = await prisma.call.count({ where: { workspaceId: WS_ID } });
  const ans = await prisma.call.count({ where: { workspaceId: WS_ID, answered: true } });
  const aiDone = await prisma.call.count({ where: { workspaceId: WS_ID, aiStatus: "done" } });
  ctx.log("C10 Call tracking", `Exotel provider, ${numbers.length + 1} tracking numbers, ${total} calls (${ans} answered, ${aiDone} AI-scored, 4 with full transcript)`);
}

// ───────── WhatsApp inbox ─────────

async function seedWhatsApp(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const { encryptSecret } = await import("../../src/crypto");
  const templates = [
    { name: "lead_welcome_hinglish", language: "en", category: "MARKETING", components: [{ type: "BODY", text: "Namaste {{1}}! Ashniva Retail se baat karne ke liye shukriya. Hamara stylist aapko 30 minute mein call karega." }] },
    { name: "appointment_reminder", language: "en", category: "UTILITY", components: [{ type: "BODY", text: "Hi {{1}}, reminder: your styling appointment is on {{2}} at our {{3}} store." }] },
    { name: "festive_offer", language: "hi", category: "MARKETING", components: [{ type: "BODY", text: "{{1}} ji, Diwali special: sabhi lehengas par 20% off, sirf is weekend!" }] },
  ];
  const accounts = [
    { id: "demo-wa-sales", phoneNumberId: "demo-phone-number-id-1001", label: "Sales", isDefault: true, displayPhone: "+91 98200 41100" },
    { id: "demo-wa-support", phoneNumberId: "demo-phone-number-id-1002", label: "Support", isDefault: false, displayPhone: "+91 98200 41101" },
  ];
  for (const a of accounts) {
    await prisma.whatsAppAccount.upsert({
      where: { id: a.id },
      create: {
        ...a,
        orgId: ORG_ID,
        workspaceId: WS_ID,
        templates: j(templates),
        templatesFetchedAt: now,
        // No WABA id: templates are never re-fetched from Meta for this demo number.
        wabaId: null,
        tokenEnc: encryptSecret("demo-placeholder-not-a-real-token"),
        appSecretEnc: encryptSecret("demo-placeholder-app-secret"),
        webhookTokenHash: sha(`demo-wa-webhook-${a.id}`),
        verifyTokenHash: sha(`demo-wa-verify-${a.id}`),
        lastWebhookAt: new Date(now.getTime() - 20 * MIN),
        createdById: userId,
      },
      update: {},
    });
  }
  await prisma.leadRoutingRule.updateMany({ where: { id: "demo-route-wedding", whatsappAccountId: null }, data: { whatsappAccountId: "demo-wa-sales" } });

  const leads = await prisma.lead.findMany({ where: { workspaceId: WS_ID, platform: "META", phone: { not: null } }, select: { id: true, name: true, phone: true }, orderBy: { createdTime: "desc" }, skip: 3, take: 6 });
  type Msg = { dir: "in" | "out"; text: string; min: number; type?: string; template?: string; auto?: boolean; status?: string };
  const threads: { profile: string; leadIdx: number | null; account: string; referral?: boolean; unread: number; msgs: Msg[] }[] = [
    {
      profile: "Ananya",
      leadIdx: 0,
      account: "demo-wa-sales",
      unread: 2,
      msgs: [
        { dir: "out", text: "Namaste Ananya! Ashniva Retail se baat karne ke liye shukriya. Hamara stylist aapko 30 minute mein call karega.", min: 180, type: "template", template: "lead_welcome_hinglish", auto: true, status: "read" },
        { dir: "in", text: "Hi! Bridal lehenga ke designs bhej sakte ho? Budget 50-60k hai", min: 170 },
        { dir: "out", text: "Bilkul! Ye rahe hamare top 5 bridal designs ₹45k–₹65k range mein. Store visit ke liye Saturday ya Sunday?", min: 160, status: "read" },
        { dir: "in", text: "Saturday 4 baje Andheri store", min: 25 },
        { dir: "in", text: "Mummy bhi aayengi, parking hai?", min: 24 },
      ],
    },
    {
      profile: "Rohan Mehta",
      leadIdx: null,
      account: "demo-wa-sales",
      referral: true,
      unread: 1,
      msgs: [
        { dir: "in", text: "Hi, I saw your ad on Instagram. Is the sherwani on sale still available in size 40?", min: 90 },
        { dir: "out", text: "Hi Rohan! Yes, size 40 is in stock at ₹18,999 (20% off till Sunday). Want me to hold one for you?", min: 75, status: "delivered" },
        { dir: "in", text: "Yes please, I'll come tomorrow evening", min: 12 },
      ],
    },
    {
      profile: "Priya Nair",
      leadIdx: 1,
      account: "demo-wa-sales",
      unread: 0,
      msgs: [
        { dir: "out", text: "Namaste Priya! Ashniva Retail se baat karne ke liye shukriya. Hamara stylist aapko 30 minute mein call karega.", min: 3 * 1440, type: "template", template: "lead_welcome_hinglish", auto: true, status: "read" },
        { dir: "in", text: "Thanks. Kurta sets for office wear chahiye, 5-6 pieces", min: 3 * 1440 - 30 },
        { dir: "out", text: "Great choice! Office collection ₹1,499 se start hai. Catalogue bhej rahi hoon.", min: 3 * 1440 - 20, status: "read" },
        { dir: "in", text: "Order place kar diya website par, thanks!", min: 2 * 1440 },
        { dir: "out", text: "Thank you Priya! Order 3-5 din mein pahunch jayega 🙏", min: 2 * 1440 - 10, status: "read" },
      ],
    },
    {
      profile: "Kabir Singh",
      leadIdx: 2,
      account: "demo-wa-sales",
      unread: 0,
      msgs: [
        { dir: "out", text: "Hi Kabir, reminder: your styling appointment is on Friday 6 pm at our Connaught Place store.", min: 1440 + 120, type: "template", template: "appointment_reminder", status: "delivered" },
        { dir: "in", text: "Can we move it to Saturday?", min: 1440 + 60 },
        { dir: "out", text: "Done! Saturday 6 pm confirmed.", min: 1440 + 50, status: "read" },
      ],
    },
    {
      profile: "Meera Joshi",
      leadIdx: null,
      account: "demo-wa-support",
      unread: 1,
      msgs: [
        { dir: "in", text: "Mera order AR-20817 abhi tak nahi aaya", min: 300 },
        { dir: "out", text: "Sorry Meera ji, courier se baat kar rahe hain. Kal tak update denge.", min: 280, status: "read" },
        { dir: "in", text: "Please jaldi karo, function 15 tareekh ko hai", min: 45 },
      ],
    },
    {
      profile: "Sneha Kulkarni",
      leadIdx: 3,
      account: "demo-wa-sales",
      unread: 0,
      msgs: [
        { dir: "out", text: "Sneha ji, Diwali special: sabhi lehengas par 20% off, sirf is weekend!", min: 8 * 1440, type: "template", template: "festive_offer", status: "failed" },
      ],
    },
  ];
  let convs = 0;
  let msgs = 0;
  for (const [i, t] of threads.entries()) {
    const lead = t.leadIdx != null ? leads[t.leadIdx] : undefined;
    const waId = (lead?.phone ?? `+91 98${(77000 + i * 131).toString()}${(12000 + i * 977).toString()}`).replace(/\D/g, "").slice(-12).padStart(12, "91");
    const id = `demo-wa-conv-${i}`;
    const last = t.msgs[t.msgs.length - 1]!;
    const lastIn = [...t.msgs].reverse().find((m) => m.dir === "in");
    await prisma.whatsAppConversation.upsert({
      where: { id },
      create: {
        id,
        accountId: t.account,
        workspaceId: WS_ID,
        waId,
        profileName: lead?.name ?? t.profile,
        leadId: lead?.id ?? null,
        lastInboundAt: lastIn ? new Date(now.getTime() - lastIn.min * MIN) : null,
        lastMessageAt: new Date(now.getTime() - last.min * MIN),
        lastMessageText: last.text,
        unread: t.unread,
        referral: t.referral ? j({ source_type: "ad", source_id: "120210000000000001", headline: "Festive Sherwani Sale – 20% off", body: "Tap to chat with our stylist on WhatsApp", source_url: "https://www.instagram.com/p/demo" }) : undefined,
        ctwaClid: t.referral ? "demo-ctwa-clid-ARAkLkA8rmlFeiCktEJQ" : null,
      },
      update: {},
    });
    convs++;
    for (const [k, m] of t.msgs.entries()) {
      const mid = `demo-wa-msg-${i}-${k}`;
      await prisma.whatsAppMessage.upsert({
        where: { id: mid },
        create: {
          id: mid,
          conversationId: id,
          waMessageId: `demo-wamid-${i}-${k}`,
          direction: m.dir,
          type: m.type ?? "text",
          text: m.text,
          templateName: m.template ?? null,
          templateLanguage: m.template ? "en" : null,
          status: m.dir === "in" ? "received" : (m.status ?? "sent"),
          error: m.status === "failed" ? "(#131049) This message was not delivered to maintain healthy ecosystem engagement." : null,
          sentById: m.dir === "out" && !m.auto && !m.template ? userId : null,
          auto: m.auto ?? false,
          createdAt: new Date(now.getTime() - m.min * MIN),
        },
        update: {},
      });
      msgs++;
    }
  }
  ctx.log("C7 WhatsApp inbox", `2 numbers (Sales default, Support), ${convs} conversations, ${msgs} messages (1 click-to-WhatsApp ad chat, 1 failed template)`);
}

// ───────── Offline sales ─────────

async function seedOfflineSales(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const festive = campaignByName(ctx, "Festive Sale");
  const generic = campaignByName(ctx, "Search – Generic");
  await prisma.offlineSaleSettings.upsert({
    where: { workspaceId: WS_ID },
    create: { workspaceId: WS_ID, updateLeads: true, sendConversions: false, sendUnmatched: false, couponCampaigns: j({ ...(festive ? { FESTIVE20: festive.id } : {}), ...(generic ? { ETHNIC10: generic.id } : {}) }) },
    update: {},
  });
  const mapping = { orderId: "Bill No", orderedAt: "Bill Date", amount: "Net Amount", phone: "Customer Mobile", email: "Customer Email", couponCode: "Coupon", location: "Store" };
  const savedMapping = await prisma.offlineSaleMapping.upsert({
    where: { workspaceId_name: { workspaceId: WS_ID, name: "POS export (Ginesys)" } },
    create: { id: "demo-offline-mapping", workspaceId: WS_ID, name: "POS export (Ginesys)", mapping: j(mapping), dateFormat: "dmy", sheetEveryHours: 0, createdById: userId },
    update: {},
  });

  const leads = await prisma.lead.findMany({ where: { workspaceId: WS_ID, platform: "META", phone: { not: null }, status: { in: ["QUALIFIED", "CONTACTED"] } }, select: { phone: true, email: true }, orderBy: { createdTime: "asc" }, take: 30 });
  const stores = ["Andheri West store", "Connaught Place store", "Koramangala store", "Banjara Hills store"];
  const files = [
    { name: "ginesys-pos-export-november.csv", from: 40, to: 12, count: 46, prefix: "AR-N" },
    { name: "ginesys-pos-export-december.csv", from: 11, to: 1, count: 34, prefix: "AR-D" },
  ];
  let imported = 0;
  for (const [fi, file] of files.entries()) {
    const done = await prisma.offlineSaleImport.findFirst({ where: { workspaceId: WS_ID, fileName: file.name } });
    if (done) continue;
    const r = rng(`offline:${file.name}`);
    const lines = ["Bill No,Bill Date,Net Amount,Customer Mobile,Customer Email,Coupon,Store"];
    for (let i = 0; i < file.count; i++) {
      const d = new Date(now.getTime() - r.int(file.to, file.from) * DAY);
      const date = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
      const lead = i % 3 === 0 ? leads[(i / 3 + fi * 15) % Math.max(1, leads.length)] : undefined;
      const coupon = !lead && i % 5 === 1 ? "FESTIVE20" : !lead && i % 7 === 2 ? "ETHNIC10" : "";
      const amount = r.pick([1499, 2499, 3299, 4999, 7499, 12999, 18999, 24999, 45999, 62999]);
      const phone = lead?.phone ?? (r.chance(0.7) ? phoneOf(r) : "");
      const email = lead?.email ?? "";
      lines.push([`${file.prefix}${String(1001 + i)}`, date, `₹${amount.toLocaleString("en-IN")}.00`, phone, email, coupon, r.pick(stores)].map((v) => (/[,"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(","));
    }
    // One broken row, as real exports have.
    lines.push(`${file.prefix}9999,31/02/2026,abc,,,,${stores[0]}`);
    const table = core.parseSalesCsv(lines.join("\n"));
    const read = await core.readSalesRows(WS_ID, table, mapping, "dmy");
    const res = await core.importOfflineSales({ orgId: ORG_ID, workspaceId: WS_ID, userId, source: "CSV", fileName: file.name, mappingId: savedMapping.id }, read);
    imported += res.created;
  }
  const total = await prisma.offlineSale.count({ where: { workspaceId: WS_ID } });
  const matched = await prisma.offlineSale.count({ where: { workspaceId: WS_ID, matchedBy: { not: null } } });
  ctx.log("E6 Offline sales", `settings (coupons FESTIVE20 / ETHNIC10), 1 saved mapping, ${await prisma.offlineSaleImport.count({ where: { workspaceId: WS_ID } })} imports; ${total} sales (${matched} matched${imported ? `, ${imported} new this run` : ""})`);
}

// ───────── UTM settings, short links and QR codes ─────────

async function seedShortLinks(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  await prisma.utmSettings.upsert({
    where: { workspaceId: WS_ID },
    create: {
      workspaceId: WS_ID,
      allowedValues: j({ source: ["facebook", "instagram", "google", "youtube", "whatsapp", "newsletter", "poster", "print"], medium: ["cpc", "paid_social", "email", "qr", "print", "referral"] }),
      lowercase: true,
      separator: "_",
      templates: j([
        { id: "demo-tpl-meta", name: "Meta – festive prospecting", platform: "meta", tags: { source: "facebook", medium: "paid_social", campaign: "festive_sale_2026", content: "{{ad.name}}", term: "" } },
        { id: "demo-tpl-wa", name: "WhatsApp broadcast", platform: "custom", tags: { source: "whatsapp", medium: "referral", campaign: "broadcast_dec", content: "", term: "" } },
        { id: "demo-tpl-news", name: "Newsletter", platform: "custom", tags: { source: "newsletter", medium: "email", campaign: "weekly_edit", content: "", term: "" } },
      ]),
      allowedDomains: ["ashnivaretail.in"],
    },
    update: {},
  });
  const d = ctx.propertyDomain;
  const links = [
    { code: "demo-diwali", kind: "LINK" as const, name: "Diwali sale – Instagram bio", destination: `https://${d}/sale/diwali`, utm: { source: "instagram", medium: "referral", campaign: "diwali_sale_2026", content: "bio_link" }, base: 38 },
    { code: "demo-bridal", kind: "LINK" as const, name: "Bridal lookbook – WhatsApp broadcast", destination: `https://${d}/bridal-lookbook`, utm: { source: "whatsapp", medium: "referral", campaign: "bridal_lookbook", content: "broadcast_1" }, base: 22 },
    { code: "demo-newsletter", kind: "LINK" as const, name: "Weekly edit newsletter", destination: `https://${d}/new-arrivals`, utm: { source: "newsletter", medium: "email", campaign: "weekly_edit" }, base: 15 },
    { code: "demo-qr-andheri", kind: "QR" as const, name: "Andheri station poster", destination: `https://${d}/stores/andheri`, utm: { source: "poster", medium: "qr", campaign: "andheri_station_dec" }, location: "Andheri station, platform 1 poster", base: 9 },
    { code: "demo-qr-bag", kind: "QR" as const, name: "Shopping bag QR – feedback", destination: `https://${d}/feedback`, utm: { source: "print", medium: "qr", campaign: "bag_insert" }, location: "Printed on every shopping bag", base: 6 },
  ];
  for (const l of links) {
    let link = await prisma.shortLink.findUnique({ where: { code: l.code } });
    if (!link) {
      link = await core.createShortLink({ orgId: ORG_ID, workspaceId: WS_ID, userId }, { code: l.code, kind: l.kind, name: l.name, destination: l.destination, utm: l.utm, location: "location" in l ? l.location : null });
    }
    const r = rng(`clicks:${l.code}`);
    let total = 0;
    let lastDay = "";
    for (let i = 29; i >= 0; i--) {
      const day = isoDay(new Date(now.getTime() - i * DAY));
      const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
      const clicks = Math.max(0, Math.round(l.base * (0.5 + r.next()) * (weekend ? 1.5 : 1)));
      await prisma.shortLinkDaily.upsert({ where: { linkId_date: { linkId: link.id, date: dateOnly(day) } }, create: { linkId: link.id, date: dateOnly(day), clicks }, update: {} });
      if (clicks) lastDay = day;
    }
    total = (await prisma.shortLinkDaily.aggregate({ where: { linkId: link.id }, _sum: { clicks: true } }))._sum.clicks ?? 0;
    await prisma.shortLink.update({ where: { id: link.id }, data: { clicks: total, lastClickAt: lastDay ? new Date(`${lastDay}T13:30:00Z`) : null } });
  }
  ctx.log("F23/F24 UTM + short links + QR", `UTM naming rules + 3 templates; ${links.length} short links (2 QR) with 30 days of clicks`);
}

// ───────── Competitor ads and creative tags ─────────

async function seedCompetitors(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const comps = [
    {
      id: "demo-comp-manyavar",
      name: "Manyavar",
      website: "https://www.manyavar.com",
      pageIds: ["117458318277"],
      ads: [
        { title: "Celebrate the festive season in style", body: "Har tyohaar ki shaan – new sherwani & kurta collection. Shop now, free alterations.", days: 34, active: true },
        { title: "Groom collection 2026", body: "Your big day deserves the perfect sherwani. Book a free styling session today.", days: 21, active: true },
        { title: "Flat 30% off on kurta sets", body: "Limited time! Flat 30% off on festive kurta sets. Offer ends Sunday.", days: 9, active: false },
        { title: "Wedding season is here", body: "Matching outfits for the whole family. Explore the family collection.", days: 3, active: true },
      ],
    },
    {
      id: "demo-comp-biba",
      name: "BIBA",
      website: "https://www.biba.in",
      pageIds: ["152014224817378"],
      ads: [
        { title: "New in: festive anarkalis", body: "Twirl-worthy anarkalis starting ₹2,499. Shop the festive edit.", days: 28, active: true },
        { title: "Buy 2 get 1 free", body: "Mix and match kurtas, dupattas and bottoms – buy 2 get 1 free online and in stores.", days: 12, active: true },
        { title: "Diwali gifting made easy", body: "Gift cards from ₹1,000. Delivered instantly on WhatsApp.", days: 5, active: true },
      ],
    },
    {
      id: "demo-comp-fabindia",
      name: "Fabindia",
      website: "https://www.fabindia.com",
      pageIds: [],
      ads: [
        { title: "Handcrafted for the festive season", body: "Celebrate with handwoven silks and block prints from 55,000 artisans across India.", days: 40, active: true },
        { title: "Home décor sale", body: "Up to 40% off on festive home décor. Free shipping above ₹1,999.", days: 16, active: false },
        { title: "Pure cotton, pure comfort", body: "Everyday kurtas in pure cotton. Breathable, sustainable, made in India.", days: 6, active: true },
      ],
    },
  ];
  let ads = 0;
  for (const c of comps) {
    await prisma.competitor.upsert({
      where: { id: c.id },
      create: { id: c.id, orgId: ORG_ID, workspaceId: WS_ID, name: c.name, website: c.website, pageIds: c.pageIds, searchTerms: c.pageIds.length ? null : c.name, countries: ["IN"], source: "MANUAL", active: true, lastCheckedAt: new Date(now.getTime() - 5 * 3600_000), createdById: userId },
      update: {},
    });
    for (const [i, a] of c.ads.entries()) {
      const started = new Date(now.getTime() - a.days * DAY);
      await prisma.competitorAd.upsert({
        where: { competitorId_libraryId: { competitorId: c.id, libraryId: `demo-lib-${c.id}-${i}` } },
        create: {
          id: `demo-cad-${c.id}-${i}`,
          competitorId: c.id,
          workspaceId: WS_ID,
          libraryId: `demo-lib-${c.id}-${i}`,
          pageId: c.pageIds[0] ?? null,
          pageName: c.name,
          bodies: [a.body],
          titles: [a.title],
          descriptions: [`${c.name} — official store`],
          captions: [c.website.replace(/^https?:\/\/(www\.)?/, "")],
          languages: [/[a-z]+ (ki|ka|ke|hai|har)\b/i.test(a.body) ? "hi" : "en"],
          platforms: ["FACEBOOK", "INSTAGRAM"],
          startedAt: started,
          adCreatedAt: started,
          stoppedAt: a.active ? null : new Date(now.getTime() - 2 * DAY),
          active: a.active,
          countries: ["IN"],
          firstSeenAt: started,
          lastSeenAt: now,
          digestedAt: a.days > 7 ? started : null,
        },
        update: {},
      });
      ads++;
    }
  }
  ctx.log("B12 Competitor ads", `${comps.length} competitors (Manyavar, BIBA, Fabindia), ${ads} ads (some new this week, some stopped)`);
}

async function seedCreativeTags(ctx: Ctx) {
  const { prisma, now } = ctx;
  const { adSourceKey, competitorSourceKey, textOnlyTags } = await import("../../src/creative-tagging");
  const { CREATIVE_TAXONOMY_VERSION, normalizeTags } = await import("@ashniva/shared");
  await prisma.creativeInsightsSettings.upsert({ where: { workspaceId: WS_ID }, create: { workspaceId: WS_ID, orgId: ORG_ID, autoTag: false }, update: {} });
  const spent = await prisma.metricDaily.groupBy({ by: ["entityId"], where: { level: "AD", adAccount: { workspaceId: WS_ID }, date: { gte: new Date(now.getTime() - 180 * DAY) }, spend: { gt: 0 } } });
  const ads = await prisma.ad.findMany({ where: { id: { in: spent.map((s) => s.entityId) } }, select: { id: true, name: true, thumbnailUrl: true, headline: true, body: true } });
  const pick = <T,>(s: string, list: readonly T[]) => list[Math.floor(hashFrac(s) * list.length)]!;
  let n = 0;
  for (const ad of ads) {
    const k = (dim: string) => `${ad.id}:${dim}`;
    const name = `${ad.name ?? ""} ${ad.headline ?? ""}`.toLowerCase();
    const tags = normalizeTags({
      hook: name.includes("sale") || name.includes("off") ? "offer_first" : pick(k("hook"), ["question", "bold_claim", "problem", "social_proof", "demo", "testimonial", "curiosity"]),
      offer: name.includes("sale") ? "discount" : pick(k("offer"), ["discount", "free_shipping", "limited_time", "none", "emi", "cashback"]),
      format: name.includes("video") || name.includes("reel") ? "video" : pick(k("format"), ["image", "image", "video", "carousel"]),
      people: pick(k("people"), ["face", "face", "person_no_face", "group", "none"]),
      product: pick(k("product"), ["yes", "yes", "no"]),
      colors: [pick(k("c1"), ["red", "gold", "pink", "orange"]), pick(k("c2"), ["white", "black", "green", "blue"])],
      textAmount: pick(k("text"), ["low", "medium", "high"]),
      cta: pick(k("cta"), ["shop_now", "shop_now", "learn_more", "sign_up", "whatsapp", "get_offer"]),
      language: pick(k("lang"), ["english", "hinglish", "hinglish", "hindi"]),
      tone: pick(k("tone"), ["urgent", "aspirational", "friendly", "emotional", "premium"]),
      production: pick(k("prod"), ["ugc", "studio", "studio", "graphic"]),
    });
    await prisma.creativeTagging.upsert({
      where: { adId: ad.id },
      create: { orgId: ORG_ID, workspaceId: WS_ID, adId: ad.id, sourceKey: adSourceKey(ad), contentHash: sha(`demo:${ad.id}`), taxonomyVersion: CREATIVE_TAXONOMY_VERSION, tags: j(tags), status: "DONE", source: "AI", model: "demo-tagger", tokensUsed: 0, attempts: 1, taggedAt: now },
      update: {},
    });
    n++;
  }
  const cads = await prisma.competitorAd.findMany({ where: { workspaceId: WS_ID }, select: { id: true, bodies: true, titles: true, descriptions: true, captions: true } });
  for (const c of cads) {
    const text = `${c.titles.join(" ")} ${c.bodies.join(" ")}`.toLowerCase();
    const tags = textOnlyTags(
      normalizeTags({
        hook: /off|sale|free/.test(text) ? "offer_first" : /\?/.test(text) ? "question" : "bold_claim",
        offer: /buy 2|get 1/.test(text) ? "bogo" : /% off|off on/.test(text) ? "discount" : /free shipping/.test(text) ? "free_shipping" : "none",
        cta: /book/.test(text) ? "book_now" : "shop_now",
        language: /har |ki |hai /.test(text) ? "hinglish" : "english",
        tone: /limited|ends/.test(text) ? "urgent" : "aspirational",
      }),
    );
    await prisma.creativeTagging.upsert({
      where: { competitorAdId: c.id },
      create: { orgId: ORG_ID, workspaceId: WS_ID, competitorAdId: c.id, sourceKey: competitorSourceKey(c), taxonomyVersion: CREATIVE_TAXONOMY_VERSION, tags: j(tags), status: "DONE", source: "AI", model: "demo-tagger", attempts: 1, taggedAt: now },
      update: {},
    });
  }
  ctx.log("B11 Creative analytics", `auto-tag off; ${n} ads with spend tagged + ${cads.length} competitor ads tagged`);
}

// ───────── Tired ads and ask-first suggestions ─────────

async function seedFatigueAndSuggestions(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  // The sample metrics hold steady, so nothing looks tired. Give three running Meta ads a stronger start (more
  // clicks on their first 3 days, which the sync never re-fetches): their CTR now reads as worn out, and the
  // worker's own detector keeps them flagged.
  await prisma.adFatigue.deleteMany({ where: { id: { startsWith: "demo-fatigue-" } } });
  const candidates = await prisma.$queryRaw<{ id: string }[]>`
    SELECT a.id FROM ads a JOIN ad_accounts acc ON acc.id = a."adAccountId" JOIN campaigns c ON c.id = a."campaignId"
    WHERE acc."workspaceId" = ${WS_ID} AND acc.platform = 'META' AND a.status = 'ACTIVE'
      AND EXISTS (SELECT 1 FROM metrics_daily m WHERE m.level = 'AD' AND m."entityId" = a.id AND m.date >= current_date - 2 AND m.impressions > 1000)
    ORDER BY c.name, a.id LIMIT 3`;
  for (const { id } of candidates) {
    const rows = await prisma.metricDaily.findMany({ where: { level: "AD", entityId: id, impressions: { gt: 0 } }, orderBy: { date: "asc" }, take: 3 });
    const recent = await prisma.metricDaily.findMany({ where: { level: "AD", entityId: id, impressions: { gt: 0 } }, orderBy: { date: "desc" }, take: 3 });
    const ctr = (list: typeof rows) => list.reduce((a, r) => a + r.clicks, 0) / Math.max(1, list.reduce((a, r) => a + r.impressions, 0));
    if (ctr(rows) >= 2 * ctr(recent)) continue; // already boosted on an earlier run
    const factor = (2.4 * ctr(recent)) / Math.max(1e-6, ctr(rows));
    for (const r of rows) await prisma.metricDaily.update({ where: { id: r.id }, data: { clicks: Math.max(r.clicks + 10, Math.round(r.clicks * factor)) } });
  }
  const res = await core.refreshWorkspaceFatigue(WS_ID, now);
  const open = await prisma.adFatigue.count({ where: { workspaceId: WS_ID, clearedAt: null } });

  // An "ask me first" rule and what it wants to do.
  await prisma.rule.upsert({
    where: { id: "demo-rule-cpa-ask" },
    create: {
      id: "demo-rule-cpa-ask",
      orgId: ORG_ID,
      workspaceId: WS_ID,
      name: "Cut budget 20% when cost per lead > ₹450 (ask first)",
      isActive: true,
      scope: j({ minSpend: 2000, platforms: ["META", "GOOGLE"], campaignIds: [] }),
      conditionLogic: "ALL",
      conditions: j([{ metric: "cpa", operator: "gt", value: 450 }]),
      actions: j([{ type: "DECREASE_BUDGET", percent: 20 }, { type: "NOTIFY", email: false }]),
      lookbackDays: 7,
      frequency: "DAILY",
      cooldownHours: 24,
      requireApproval: true,
      lastRunAt: new Date(now.getTime() - 6 * 3600_000),
      nextRunAt: new Date(now.getTime() + 18 * 3600_000),
      createdById: userId,
    },
    update: {},
  });
  const targets = [
    { c: campaignByName(ctx, "Retargeting – Cart"), actions: [{ type: "DECREASE_BUDGET", percent: 20 }], values: { cpa: 612.4 }, status: "PENDING" as const, ago: 6 },
    { c: campaignByName(ctx, "Search – Generic"), actions: [{ type: "DECREASE_BUDGET", percent: 20 }], values: { cpa: 518.9 }, status: "PENDING" as const, ago: 6 },
    { c: campaignByName(ctx, "Instagram – Profile"), actions: [{ type: "DECREASE_BUDGET", percent: 20 }], values: { cpa: 701.2 }, status: "APPLIED" as const, ago: 54 },
    { c: campaignByName(ctx, "Display – Remarketing"), actions: [{ type: "DECREASE_BUDGET", percent: 20 }], values: { cpa: 488.0 }, status: "DISMISSED" as const, ago: 78 },
  ];
  for (const [i, t] of targets.entries()) {
    if (!t.c) continue;
    await prisma.ruleSuggestion.upsert({
      where: { id: `demo-sugg-${i}` },
      create: {
        id: `demo-sugg-${i}`,
        ruleId: "demo-rule-cpa-ask",
        orgId: ORG_ID,
        workspaceId: WS_ID,
        campaignId: t.c.id,
        campaignName: t.c.name,
        platform: t.c.platform as never,
        actions: j(t.actions),
        values: j(t.values),
        status: t.status,
        resolvedById: t.status === "PENDING" ? null : userId,
        resolvedAt: t.status === "PENDING" ? null : new Date(now.getTime() - (t.ago - 2) * 3600_000),
        createdAt: new Date(now.getTime() - t.ago * 3600_000),
      },
      update: {},
    });
  }
  ctx.log("B8 Tired ads + D4 ask-first", `${open} tired ads open (detector found ${res.fresh.length} this run); ask-first rule with ${targets.length} suggestions (2 pending)`);
}

// ───────── Budget optimizer ─────────

async function seedBudgetOptimizer(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const id = "demo-budget-opt";
  const exists = await prisma.budgetOptimizer.findUnique({ where: { id } });
  if (!exists) {
    await prisma.budgetOptimizer.create({
      data: {
        id,
        orgId: ORG_ID,
        workspaceId: WS_ID,
        name: "Daily ROAS optimizer – Meta + Google",
        isActive: true,
        autoApply: false,
        settings: j({ goal: "roas", lookbackDays: 28, halfLifeDays: 7, totalMode: "fixed", totalCap: null, target: null, maxChangePct: 20, minBudget: 500, excludedCampaignIds: [], platforms: ["META", "GOOGLE"], learningDays: 0, minSpend: 1000, minResults: 3, minDays: 5 }),
        createdById: userId,
      },
    });
  }
  let proposals = await prisma.budgetProposal.count({ where: { optimizerId: id } });
  if (!proposals) {
    try {
      const p = await core.runBudgetOptimizer(id, { userId, now });
      ctx.log("D8 Budget optimizer", `run → proposal ${p.status}: ${p.summary.slice(0, 140)}`);
    } catch (err) {
      ctx.log("D8 Budget optimizer", `run failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    proposals = await prisma.budgetProposal.count({ where: { optimizerId: id } });
  }
  // The sample campaigns are mostly paused, so today's run finds nothing to move. Keep that run as yesterday's
  // and add the plan the optimizer made while they were running: balanced moves waiting for approval.
  const pid = "demo-budget-prop-1";
  if (!(await prisma.budgetProposal.findUnique({ where: { id: pid } }))) {
    const auto = await prisma.budgetProposal.findFirst({ where: { optimizerId: id, id: { not: pid } }, orderBy: { createdAt: "asc" } });
    if (auto) await prisma.budgetProposal.update({ where: { id: auto.id }, data: { createdAt: new Date(now.getTime() - 26 * 3600_000) } });
    const c = (part: string) => campaignByName(ctx, part);
    const legs = [
      { c: c("Search – Generic"), from: 12000, to: 9600, why: "ROAS 1.9x and falling: each extra ₹1,000 here brings back about ₹1,400, the least of all." },
      { c: c("Retargeting – Cart"), from: 6500, to: 5200, why: "Frequency 5.2 and ROAS down to 2.1x: the audience is saturated." },
      { c: c("Lead Gen – Free Style"), from: 5000, to: 6000, why: "Won-lead value per rupee is the best in the account (4.6x) and not yet saturated." },
      { c: campaignByName(ctx, "Search – Brand", "GOOGLE"), from: 4000, to: 4800, why: "Brand searches convert at 6.2%; impression share is capped by budget." },
      { c: c("Performance Max"), from: 4000, to: 4800, why: "ROAS 3.8x with room to grow at the current spend." },
      { c: c("Festive Sale"), from: 18000, to: 19100, why: "Festive demand is peaking; the curve says the next ₹1,100 still returns 3.1x." },
    ];
    if (legs.every((l) => l.c)) {
      const moves = legs.map((l) => ({ campaignId: l.c!.id, campaignName: l.c!.name, platform: l.c!.platform, from: l.from, to: l.to, currency: "INR", changePct: Math.round(((l.to - l.from) / l.from) * 1000) / 10, why: l.why, result: null }));
      const campaigns = ((auto?.campaigns ?? []) as { id: string; verdict: string; why: string; proposed: number; changePct: number }[]).map((row) => {
        const m = moves.find((x) => x.campaignId === row.id);
        return m ? { ...row, verdict: "move", why: m.why, proposed: m.to, changePct: m.changePct / 100 } : row;
      });
      await prisma.budgetProposal.create({
        data: {
          id: pid,
          optimizerId: id,
          orgId: ORG_ID,
          workspaceId: WS_ID,
          status: "PENDING",
          mode: "ask",
          goal: "roas",
          currency: "INR",
          summary: "Move ₹3,700 a day from Search – Generic and Cart Retargeting to Meta Lead Gen, Brand Search, Performance Max and the Festive Sale. Total daily budget stays ₹49,500; expected return goes from ₹1.58 lakh to ₹1.71 lakh a day (+8%).",
          totalBefore: 49500,
          totalAfter: 49500,
          expectedBefore: 158400,
          expectedAfter: 171300,
          moves: j(moves),
          campaigns: j(campaigns),
          createdAt: new Date(now.getTime() - 2 * 3600_000),
        },
      });
      // Balanced pairs: each cut funds specific increases, approved or dismissed together.
      const pairs: [number, number, number][] = [
        [0, 2, 1000],
        [0, 3, 800],
        [0, 4, 600],
        [1, 4, 200],
        [1, 5, 1100],
      ];
      for (const [i, [from, to, amount]] of pairs.entries()) {
        for (const [side, k] of [["DECREASE_BUDGET", from], ["INCREASE_BUDGET", to]] as const) {
          const m = moves[k]!;
          await prisma.ruleSuggestion.create({
            data: {
              id: `demo-bopt-${i}-${side === "DECREASE_BUDGET" ? "cut" : "add"}`,
              proposalId: pid,
              pairKey: `${pid}:${i}`,
              orgId: ORG_ID,
              workspaceId: WS_ID,
              campaignId: m.campaignId,
              campaignName: m.campaignName,
              platform: m.platform as never,
              actions: j([{ type: side, amount }]),
              values: j({ budget: m.from, proposed: m.to, amount, transfer: amount, efficiency: null, marginalNow: null, marginalAfter: null }),
              createdAt: new Date(now.getTime() - 2 * 3600_000),
            },
          });
        }
      }
      proposals = await prisma.budgetProposal.count({ where: { optimizerId: id } });
    }
  }
  const sugg = await prisma.ruleSuggestion.count({ where: { proposal: { optimizerId: id } } });
  ctx.log("D8 Budget optimizer", `1 optimizer (ask first), ${proposals} proposal(s), ${sugg} budget moves waiting for approval`);
}

// ───────── GA4 + Search Console ─────────

async function seedSearchAnalytics(ctx: Ctx) {
  const { prisma, now } = ctx;
  const d = ctx.propertyDomain;
  await prisma.searchAnalyticsLink.upsert({
    where: { workspaceId: WS_ID },
    // No Google sign-in attached on purpose: the worker never tries to sync this demo link.
    create: { orgId: ORG_ID, workspaceId: WS_ID, ga4Property: "properties/412345678", ga4PropertyName: "Ashniva Retail – Web (demo)", ga4Currency: "INR", gscSiteUrl: `sc-domain:${d}`, brandTerms: ["ashniva", "ashniva retail"], syncStatus: "done", lastSyncedAt: new Date(now.getTime() - 4 * 3600_000), ga4OldestDay: isoDay(new Date(now.getTime() - 60 * DAY)), gscOldestDay: isoDay(new Date(now.getTime() - 60 * DAY)) },
    update: {},
  });
  const from = dateOnly(isoDay(new Date(now.getTime() - 60 * DAY)));
  const to = dateOnly(isoDay(new Date(now.getTime() - DAY)));
  await prisma.ga4Daily.deleteMany({ where: { workspaceId: WS_ID, date: { gte: from, lte: to } } });
  await prisma.gscDaily.deleteMany({ where: { workspaceId: WS_ID, date: { gte: from, lte: to } } });
  const channels = [
    { channelGroup: "Paid Social", source: "facebook", medium: "paid_social", campaign: "Festive Sale – Prospecting", s: 620, conv: 0.021, aov: 3400 },
    { channelGroup: "Paid Search", source: "google", medium: "cpc", campaign: "Search – Generic | Ethnic Wear", s: 410, conv: 0.034, aov: 4100 },
    { channelGroup: "Paid Search", source: "google", medium: "cpc", campaign: "Search – Brand | Exact", s: 180, conv: 0.062, aov: 4600 },
    { channelGroup: "Organic Search", source: "google", medium: "organic", campaign: "(organic)", s: 540, conv: 0.026, aov: 3900 },
    { channelGroup: "Direct", source: "(direct)", medium: "(none)", campaign: "(direct)", s: 260, conv: 0.031, aov: 4300 },
    { channelGroup: "Organic Social", source: "instagram.com", medium: "referral", campaign: "(referral)", s: 150, conv: 0.012, aov: 2800 },
    { channelGroup: "Email", source: "newsletter", medium: "email", campaign: "weekly_edit", s: 70, conv: 0.041, aov: 3600 },
    { channelGroup: "Referral", source: "pinterest.com", medium: "referral", campaign: "(referral)", s: 45, conv: 0.009, aov: 2500 },
  ];
  const pages = [
    { p: "/", share: 0.32 },
    { p: "/collections/lehengas", share: 0.18 },
    { p: "/sale/diwali", share: 0.16 },
    { p: "/collections/kurta-sets", share: 0.14 },
    { p: "/bridal-lookbook", share: 0.08 },
    { p: "/stores/andheri", share: 0.04 },
  ];
  const queries = [
    { q: "ethnic wear online", s: 0.3 },
    { q: "bridal lehenga under 50000", s: 0.22 },
    { q: "kurta sets for women", s: 0.2 },
    { q: "ashniva retail", s: 0.16 },
    { q: "sherwani for wedding", s: 0.12 },
  ];
  const gscQueries = [
    { q: "ashniva", imp: 380, ctr: 0.42, pos: 1.2 },
    { q: "ashniva retail", imp: 210, ctr: 0.48, pos: 1.1 },
    { q: "ashniva lehenga", imp: 95, ctr: 0.31, pos: 1.6 },
    { q: "bridal lehenga mumbai", imp: 1400, ctr: 0.021, pos: 8.4 },
    { q: "kurta sets for women", imp: 2600, ctr: 0.009, pos: 14.2 },
    { q: "lehenga under 30000", imp: 980, ctr: 0.026, pos: 6.9 },
    { q: "sherwani for groom", imp: 760, ctr: 0.018, pos: 9.8 },
    { q: "ethnic wear store near me", imp: 1150, ctr: 0.034, pos: 5.1 },
    { q: "diwali outfit ideas", imp: 3100, ctr: 0.006, pos: 18.7 },
    { q: "anarkali suits online", imp: 1800, ctr: 0.011, pos: 12.3 },
  ];
  const gscPages = ["/", "/collections/lehengas", "/collections/kurta-sets", "/sale/diwali", "/bridal-lookbook", "/blog/diwali-outfit-ideas"];
  const r = rng("ga4");
  const ga4: import("@ashniva/db").Prisma.Ga4DailyCreateManyInput[] = [];
  const gsc: import("@ashniva/db").Prisma.GscDailyCreateManyInput[] = [];
  for (let i = 60; i >= 1; i--) {
    const day = dateOnly(isoDay(new Date(now.getTime() - i * DAY)));
    const dow = day.getUTCDay();
    const season = 1 + (60 - i) / 90 + (dow === 0 || dow === 6 ? 0.25 : 0);
    let daySessions = 0;
    let dayConv = 0;
    let dayRevenue = 0;
    for (const c of channels) {
      const sessions = Math.round(c.s * season * (0.85 + r.next() * 0.3));
      const conv = Math.round(sessions * c.conv * (0.8 + r.next() * 0.4));
      const revenue = Math.round(conv * c.aov * (0.85 + r.next() * 0.3));
      daySessions += sessions;
      dayConv += conv;
      dayRevenue += revenue;
      ga4.push({ workspaceId: WS_ID, date: day, kind: "channel", channelGroup: c.channelGroup, source: c.source, medium: c.medium, campaign: c.campaign, sessions, totalUsers: Math.round(sessions * 0.82), engagedSessions: Math.round(sessions * (0.55 + r.next() * 0.15)), keyEvents: conv, revenue });
    }
    for (const p of pages) {
      const sessions = Math.round(daySessions * p.share);
      ga4.push({ workspaceId: WS_ID, date: day, kind: "landing", landingPage: p.p, sessions, totalUsers: Math.round(sessions * 0.85), engagedSessions: Math.round(sessions * 0.6), keyEvents: Math.round(dayConv * p.share), revenue: Math.round(dayRevenue * p.share) });
    }
    for (const q of queries) {
      const sessions = Math.round(590 * season * q.s * (0.8 + r.next() * 0.4));
      ga4.push({ workspaceId: WS_ID, date: day, kind: "adsQuery", source: "google", medium: "cpc", adsQuery: q.q, sessions, totalUsers: Math.round(sessions * 0.9), engagedSessions: Math.round(sessions * 0.58), keyEvents: Math.round(sessions * 0.035), revenue: Math.round(sessions * 0.035 * 4200) });
    }
    let clicksT = 0;
    let impT = 0;
    let posW = 0;
    for (const q of gscQueries) {
      const imp = Math.round(q.imp * season * (0.8 + r.next() * 0.4));
      const clicks = Math.round(imp * q.ctr * (0.8 + r.next() * 0.4));
      const pos = Math.round(q.pos * (0.9 + r.next() * 0.2) * 10) / 10;
      clicksT += clicks;
      impT += imp;
      posW += pos * imp;
      gsc.push({ workspaceId: WS_ID, date: day, kind: "query", key: q.q, clicks, impressions: imp, position: pos });
    }
    for (const [k, p] of gscPages.entries()) {
      const share = [0.3, 0.2, 0.18, 0.15, 0.1, 0.07][k]!;
      gsc.push({ workspaceId: WS_ID, date: day, kind: "page", key: `https://${d}${p}`, clicks: Math.round(clicksT * 1.3 * share), impressions: Math.round(impT * 1.4 * share), position: Math.round((3 + k * 2.4) * 10) / 10 });
    }
    gsc.push({ workspaceId: WS_ID, date: day, kind: "total", key: "", clicks: Math.round(clicksT * 1.35), impressions: Math.round(impT * 1.5), position: Math.round((posW / Math.max(1, impT)) * 10) / 10 });
  }
  await prisma.ga4Daily.createMany({ data: ga4 });
  await prisma.gscDaily.createMany({ data: gsc });
  ctx.log("D11 GA4 + Search Console", `link (GA4 property + sc-domain), ${ga4.length} GA4 rows and ${gsc.length} Search Console rows over 60 days`);
}

// ───────── Marketing mix model ─────────

async function seedMmm(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const spends = [
    { id: "demo-mmm-tv", channel: "TV", startDate: 80, endDate: 50, amount: 850000, note: "Zee TV regional spots, Diwali build-up" },
    { id: "demo-mmm-radio", channel: "Radio", startDate: 45, endDate: 15, amount: 240000, note: "Radio Mirchi 98.3 FM, Mumbai + Pune" },
    { id: "demo-mmm-ooh", channel: "Hoardings", startDate: 60, endDate: 1, amount: 520000, note: "Western Express Highway + Andheri station hoardings" },
    { id: "demo-mmm-print", channel: "Print", startDate: 30, endDate: 24, amount: 180000, note: "Hindustan Times Delhi, Sunday supplement" },
  ];
  for (const s of spends) {
    await prisma.mmmOfflineSpend.upsert({
      where: { id: s.id },
      create: { id: s.id, orgId: ORG_ID, workspaceId: WS_ID, channel: s.channel, startDate: dateOnly(isoDay(new Date(now.getTime() - s.startDate * DAY))), endDate: dateOnly(isoDay(new Date(now.getTime() - s.endDate * DAY))), amount: s.amount, note: s.note, createdById: userId },
      update: {},
    });
  }
  const statuses: string[] = [];
  for (const run of [
    { id: "demo-mmm-run-revenue", outcome: "revenue" },
    { id: "demo-mmm-run-leads", outcome: "leads" },
  ]) {
    const existing = await prisma.mmmRun.findUnique({ where: { id: run.id } });
    if (!existing) {
      await prisma.mmmRun.create({ data: { id: run.id, orgId: ORG_ID, workspaceId: WS_ID, outcome: run.outcome, status: "queued", settings: j({ outcome: run.outcome, days: 90 }), createdById: userId, createdAt: new Date(now.getTime() - (run.outcome === "leads" ? 0 : 60_000)) } });
      await core.runMmm(run.id, now);
    }
    const r = await prisma.mmmRun.findUniqueOrThrow({ where: { id: run.id } });
    statuses.push(`${run.outcome}: ${r.status}${r.error ? ` (${r.error})` : ""}`);
  }
  ctx.log("D13 Marketing mix model", `${spends.length} offline spends (TV, Radio, Hoardings, Print); runs → ${statuses.join("; ")}`);
}

// ───────── Incrementality ─────────

async function seedIncrementality(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const metaIds = ctx.campaigns.filter((c) => c.platform === "META").map((c) => c.id);
  const done = await prisma.geoTest.findUnique({ where: { id: "demo-geo-1" } });
  if (!done) {
    const start = dateOnly(isoDay(new Date(now.getTime() - 16 * DAY)));
    const end = dateOnly(isoDay(new Date(now.getTime() - 3 * DAY)));
    const test = await prisma.geoTest.create({
      data: {
        id: "demo-geo-1",
        orgId: ORG_ID,
        workspaceId: WS_ID,
        name: "Meta holdout – Pune & Jaipur off for 2 weeks",
        status: "COMPLETED",
        regionLevel: "city",
        testRegions: ["Pune", "Jaipur"],
        controlRegions: ["Ahmedabad", "Lucknow", "Kolkata"],
        campaignIds: metaIds,
        metric: "leads",
        startDate: start,
        endDate: end,
        preDays: 14,
        applyMode: "manual",
        actions: j(metaIds.slice(0, 2).map((id) => ({ campaignId: id, campaignName: ctx.campaigns.find((c) => c.id === id)?.name ?? "", platform: "META", mode: "manual", done: true, undone: true, message: "Steps shown: exclude Pune and Jaipur in Ads Manager." }))),
        startedAt: new Date(start.getTime() + 4 * 3600_000),
        endedAt: new Date(end.getTime() + 20 * 3600_000),
        createdById: userId,
      },
    });
    const result = await core.geoTestResult(test);
    await prisma.geoTest.update({ where: { id: test.id }, data: { result: j(result) } });
  }
  await prisma.geoTest.upsert({
    where: { id: "demo-geo-2" },
    create: {
      id: "demo-geo-2",
      orgId: ORG_ID,
      workspaceId: WS_ID,
      name: "Google Search holdout – Hyderabad (planned)",
      status: "DRAFT",
      regionLevel: "city",
      testRegions: ["Hyderabad"],
      controlRegions: ["Chennai", "Bengaluru"],
      campaignIds: ctx.campaigns.filter((c) => c.platform === "GOOGLE" && c.objective === "SEARCH").map((c) => c.id),
      metric: "qualified",
      startDate: dateOnly(isoDay(new Date(now.getTime() + 3 * DAY))),
      endDate: dateOnly(isoDay(new Date(now.getTime() + 24 * DAY))),
      preDays: 28,
      applyMode: "manual",
      createdById: userId,
    },
    update: {},
  });
  const studies = [
    { id: "demo-lift-1", name: "Meta conversion lift – Festive Sale Q4", start: 55, end: 27, testConversions: 1840, controlConversions: 1420, testSize: 1_200_000, controlSize: 1_200_000, liftPct: 29.6, lowPct: 18.2, highPct: 41.5, confidencePct: 97, incremental: 420, attributed: 1310, spend: 412000, source: "csv" },
    { id: "demo-lift-2", name: "Meta conversion lift – Brand Reels", start: 90, end: 62, testConversions: 640, controlConversions: 601, testSize: 800_000, controlSize: 800_000, liftPct: 6.5, lowPct: -4.1, highPct: 17.3, confidencePct: 71, incremental: 39, attributed: 480, spend: 156000, source: "manual" },
  ];
  for (const s of studies) {
    await prisma.liftStudy.upsert({
      where: { id: s.id },
      create: {
        id: s.id,
        orgId: ORG_ID,
        workspaceId: WS_ID,
        name: s.name,
        platform: "META",
        studyId: `${s.id.replace("demo-lift-", "2381")}904417`,
        startDate: dateOnly(isoDay(new Date(now.getTime() - s.start * DAY))),
        endDate: dateOnly(isoDay(new Date(now.getTime() - s.end * DAY))),
        campaigns: s.name.includes("Festive") ? "Festive Sale – Prospecting | Advantage+" : "Brand Awareness – Reels Video",
        testConversions: s.testConversions,
        controlConversions: s.controlConversions,
        testSize: s.testSize,
        controlSize: s.controlSize,
        incrementalConversions: s.incremental,
        liftPct: s.liftPct,
        lowPct: s.lowPct,
        highPct: s.highPct,
        confidencePct: s.confidencePct,
        attributedConversions: s.attributed,
        spend: s.spend,
        source: s.source,
        createdById: userId,
      },
      update: {},
    });
  }
  ctx.log("D9 Incrementality", `2 geo tests (1 completed with result, 1 draft) + 2 Meta lift studies`);
}

// ───────── Site analytics traffic, experiment, landing page ─────────

const EXPERIMENT_ID = "demoexp0pricing0hero";

async function seedSite(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  if (!ctx.propertyId) return ctx.log("F Site analytics", "skipped: the workspace has no tracked site");
  const propertyId = ctx.propertyId;
  const property = await prisma.siteProperty.findUniqueOrThrow({ where: { id: propertyId } });
  const goals = Array.isArray(property.goals) ? (property.goals as { id: string }[]) : [];
  if (!goals.some((g) => g.id === "demo-goal-thankyou")) {
    await prisma.siteProperty.update({
      where: { id: propertyId },
      data: {
        goals: j([
          ...goals,
          { id: "demo-goal-thankyou", name: "Thank-you page", type: "page", match: "/thank-you" },
          { id: "demo-goal-wa", name: "WhatsApp click", type: "event", match: "whatsapp_click" },
          { id: "demo-goal-store", name: "Store locator view", type: "page", match: "/stores" },
        ]),
        callMainNumber: property.callMainNumber ?? "+91 22 4890 1200",
      },
    });
  }

  await prisma.siteExperiment.upsert({
    where: { id: EXPERIMENT_ID },
    create: {
      id: EXPERIMENT_ID,
      propertyId,
      name: "Pricing page hero: 'Free alterations' vs original",
      path: "/pricing",
      goal: "form_submit",
      status: "running",
      variants: j([
        { key: "a", name: "Original", weight: 50, redirect: null, changes: [] },
        { key: "b", name: "Free alterations headline", weight: 50, redirect: null, changes: [{ selector: "h1.hero-title", kind: "text", value: "Free alterations on every outfit – this week only" }] },
      ]),
      startedAt: new Date(now.getTime() - 21 * DAY),
      createdById: userId,
    },
    update: {},
  });
  await prisma.siteExperiment.upsert({
    where: { id: "demoexp0lpcta0stopped" },
    create: {
      id: "demoexp0lpcta0stopped",
      propertyId,
      name: "Lehenga page: WhatsApp button vs call button",
      path: "/collections/lehengas",
      goal: "whatsapp_click",
      status: "stopped",
      variants: j([
        { key: "a", name: "Original (call button)", weight: 50, redirect: null, changes: [] },
        { key: "b", name: "WhatsApp button", weight: 50, redirect: null, changes: [{ selector: "a.cta-call", kind: "text", value: "Chat on WhatsApp" }] },
      ]),
      winnerKey: "b",
      startedAt: new Date(now.getTime() - 29 * DAY),
      endedAt: new Date(now.getTime() - 8 * DAY),
      createdById: userId,
    },
    update: { startedAt: new Date(now.getTime() - 29 * DAY), endedAt: new Date(now.getTime() - 8 * DAY) },
  });

  // 30 days of visits: page views, clicks, scroll, forms, goals, calls and WhatsApp clicks, web vitals, a JS error.
  const sources = [
    { w: 0.26, channel: "paid", utmSource: "facebook", utmMedium: "paid_social", campaign: "Festive Sale – Prospecting | Advantage+", clickIdType: "fbclid", ref: "m.facebook.com" },
    { w: 0.12, channel: "paid", utmSource: "instagram", utmMedium: "paid_social", campaign: "Lead Gen – Free Style Consultation", clickIdType: "fbclid", ref: "l.instagram.com" },
    { w: 0.17, channel: "paid", utmSource: "google", utmMedium: "cpc", campaign: "Search – Generic | Ethnic Wear", clickIdType: "gclid", ref: "www.google.com" },
    { w: 0.06, channel: "paid", utmSource: "google", utmMedium: "cpc", campaign: "Search – Brand | Exact", clickIdType: "gclid", ref: "www.google.com" },
    { w: 0.17, channel: "organic", ref: "www.google.com" },
    { w: 0.1, channel: "direct" },
    { w: 0.05, channel: "social", ref: "www.instagram.com" },
    { w: 0.03, channel: "email", utmSource: "newsletter", utmMedium: "email", campaign: "weekly_edit" },
    { w: 0.02, channel: "offline", utmSource: "poster", utmMedium: "qr", campaign: "andheri_station_dec" },
    { w: 0.02, channel: "referral", ref: "www.pinterest.com" },
  ] as const;
  const landings = [
    { path: "/", title: "Ashniva Retail – Ethnic wear for every occasion", w: 0.25 },
    { path: "/sale/diwali", title: "Diwali Sale – up to 40% off", w: 0.22 },
    { path: "/collections/lehengas", title: "Lehengas – Ashniva Retail", w: 0.18 },
    { path: "/pricing", title: "Styling packages & pricing", w: 0.13 },
    { path: "/collections/kurta-sets", title: "Kurta sets – Ashniva Retail", w: 0.12 },
    { path: "/bridal-lookbook", title: "Bridal lookbook 2026", w: 0.1 },
  ];
  const next = ["/collections/lehengas", "/collections/kurta-sets", "/pricing", "/contact", "/stores/andheri", "/bridal-lookbook"];
  const devices = [
    { device: "mobile", browser: "Chrome", os: "Android", w: 0.58, vw: 390 },
    { device: "mobile", browser: "Safari", os: "iOS", w: 0.2, vw: 393 },
    { device: "desktop", browser: "Chrome", os: "Windows", w: 0.14, vw: 1440 },
    { device: "desktop", browser: "Safari", os: "macOS", w: 0.05, vw: 1512 },
    { device: "tablet", browser: "Safari", os: "iOS", w: 0.03, vw: 820 },
  ];
  const clickTargets = [
    { sel: "a.cta-primary", txt: "Shop the sale", x: 50, y: 520 },
    { sel: "button.add-to-cart", txt: "Add to cart", x: 72, y: 880 },
    { sel: "a.whatsapp-float", txt: "WhatsApp", x: 90, y: 1400 },
    { sel: "nav a[href='/collections/lehengas']", txt: "Lehengas", x: 28, y: 40 },
    { sel: "img.product-card", txt: "", x: 35, y: 760 },
    { sel: "a.cta-call", txt: "Call us", x: 60, y: 1180 },
  ];
  const wsel = <T extends { w: number }>(r: ReturnType<typeof rng>, list: readonly T[]) => {
    let x = r.next();
    for (const it of list) if ((x -= it.w) <= 0) return it;
    return list[list.length - 1]!;
  };
  let created = 0;
  const visitorsSeen: string[] = [];
  for (let i = 29; i >= 0; i--) {
    const day = isoDay(new Date(now.getTime() - i * DAY));
    const exists = await prisma.siteEvent.count({ where: { propertyId, id: { startsWith: `demo-se-${day}-` } } });
    if (exists) continue;
    const r = rng(`site:${day}`);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    const sessions = Math.round((90 + (29 - i) * 1.6) * (dow === 0 || dow === 6 ? 1.3 : 1) * (0.85 + r.next() * 0.3));
    const rows: import("@ashniva/db").Prisma.SiteEventCreateManyInput[] = [];
    let k = 0;
    const dayStart = new Date(`${day}T03:30:00Z`).getTime(); // 9:00 IST
    for (let s = 0; s < sessions; s++) {
      const returning = r.chance(0.22) && visitorsSeen.length > 20;
      const visitorId = returning ? r.pick(visitorsSeen) : `demov${sha(`${day}:${s}`).slice(0, 14)}`;
      if (!returning) visitorsSeen.push(visitorId);
      const sessionId = `demos${sha(`${day}:${s}:sess`).slice(0, 14)}`;
      let t = dayStart + Math.floor(r.next() * 14 * 3600_000);
      if (i === 0 && t > now.getTime() - 5 * MIN) t = now.getTime() - r.int(5, 600) * MIN;
      const src = wsel(r, sources);
      const dev = wsel(r, devices);
      const landing = wsel(r, landings);
      const base = { propertyId, visitorId, sessionId, device: dev.device, browser: dev.browser, os: dev.os };
      const id = () => `demo-se-${day}-${String(k++).padStart(5, "0")}`;
      const expTag =
        landing.path === "/pricing"
          ? { exp: `${EXPERIMENT_ID}:${r.chance(0.5) ? "a" : "b"}` }
          : landing.path === "/collections/lehengas" && i >= 8
            ? { exp: `demoexp0lpcta0stopped:${r.chance(0.5) ? "a" : "b"}` }
            : undefined;
      const clickId = "clickIdType" in src && src.clickIdType ? `demo${sha(`${sessionId}:cid`).slice(0, 20)}` : null;
      rows.push({
        id: id(),
        ...base,
        createdAt: new Date(t),
        type: "pageview",
        path: landing.path,
        title: landing.title,
        referrerHost: "ref" in src ? src.ref : null,
        channel: src.channel,
        utmSource: "utmSource" in src ? src.utmSource : null,
        utmMedium: "utmMedium" in src ? src.utmMedium : null,
        utmCampaign: "campaign" in src ? src.campaign : null,
        clickIdType: clickId ? ("clickIdType" in src ? src.clickIdType : null) : null,
        clickId,
        props: expTag ? j(expTag) : undefined,
      });
      // Lehenga page test: the WhatsApp button (b) gets tapped more often than the call button (a).
      if (expTag?.exp.startsWith("demoexp0lpcta0stopped") && r.chance(expTag.exp.endsWith(":b") ? 0.24 : 0.13)) {
        rows.push({ id: id(), ...base, createdAt: new Date(t + 20_000), type: "event", name: "whatsapp_click", path: landing.path, props: j({ num: "+919820041100", ...expTag }) });
      }
      const pagesInVisit = r.chance(0.42) ? 1 : r.int(2, 5);
      let path = landing.path;
      for (let p = 0; p < pagesInVisit; p++) {
        if (p > 0) {
          path = r.pick(next);
          t += r.int(15, 120) * 1000;
          rows.push({ id: id(), ...base, createdAt: new Date(t), type: "pageview", path, title: path === "/pricing" ? "Styling packages & pricing" : `${path.split("/").pop()} – Ashniva Retail` });
        }
        const clicks = r.int(0, 3);
        for (let c = 0; c < clicks; c++) {
          const ct = r.pick(clickTargets);
          t += r.int(3, 40) * 1000;
          rows.push({ id: id(), ...base, createdAt: new Date(t), type: "click", path, props: j({ x: Math.max(1, Math.min(99, ct.x + r.int(-8, 8))), y: Math.max(10, ct.y + r.int(-60, 60)), sel: ct.sel, vw: dev.vw, ...(ct.txt ? { txt: ct.txt } : {}) }) });
          if (ct.sel === "a.whatsapp-float") rows.push({ id: id(), ...base, createdAt: new Date(t + 200), type: "event", name: "whatsapp_click", path, props: j({ num: "+919820041100" }) });
          if (ct.sel === "a.cta-call") rows.push({ id: id(), ...base, createdAt: new Date(t + 200), type: "event", name: "call_click", path, props: j({ num: "+918047182210" }) });
        }
        if (r.chance(0.04)) rows.push({ id: id(), ...base, createdAt: new Date(t + 500), type: "event", name: "rage_click", path, props: j({ x: 72, y: 880, sel: "button.add-to-cart" }) });
        if (p === 0 && r.chance(0.5)) rows.push({ id: id(), ...base, createdAt: new Date(t + 1500), type: "event", name: "web_vitals", path, props: j({ lcp: dev.device === "mobile" ? r.int(1800, 4200) : r.int(900, 2400), cls: Math.round(r.next() * 0.2 * 1000) / 1000, fcp: r.int(700, 2200), inp: r.int(80, 420), ttfb: r.int(150, 900) }) });
        if (path === "/collections/kurta-sets" && r.chance(0.05)) rows.push({ id: id(), ...base, createdAt: new Date(t + 900), type: "event", name: "js_error", path, props: j({ msg: "TypeError: Cannot read properties of undefined (reading 'variantId')", line: 214, src: "/assets/product-gallery.js" }) });
        t += r.int(20, 150) * 1000;
        rows.push({ id: id(), ...base, createdAt: new Date(t), type: "leave", path, engagedMs: r.int(4, 180) * 1000, scrollPct: r.int(15, 100) });
      }
      // Forms: start, fields, submit (or give up), then the thank-you page goal.
      const formPage = ["/pricing", "/bridal-lookbook", "/contact"].includes(path) || landing.path === "/pricing";
      if (formPage && r.chance(0.55)) {
        const variantB = expTag?.exp.endsWith(":b");
        const fp = landing.path === "/pricing" ? "/pricing" : path;
        t += 5000;
        rows.push({ id: id(), ...base, createdAt: new Date(t), type: "event", name: "form_start", path: fp, props: j({ form: "consultation", ...(expTag ?? {}) }) });
        for (const [fi, field] of ["name", "phone", "occasion"].entries()) {
          t += r.int(3, 20) * 1000;
          rows.push({ id: id(), ...base, createdAt: new Date(t), type: "event", name: "form_field", path: fp, props: j({ form: "consultation", field, i: fi, ms: r.int(1500, 15000), fix: field === "phone" && r.chance(0.25) ? 1 : 0, blank: false, err: field === "phone" && r.chance(0.1) }) });
        }
        if (r.chance(variantB ? 0.48 : 0.36)) {
          t += 4000;
          rows.push({ id: id(), ...base, createdAt: new Date(t), type: "event", name: "form_submit", path: fp, props: j({ form: "consultation", ...(expTag ?? {}) }) });
          t += 2000;
          rows.push({ id: id(), ...base, createdAt: new Date(t), type: "pageview", path: "/thank-you", title: "Thank you – we will call you soon" });
        } else if (r.chance(0.3)) {
          rows.push({ id: id(), ...base, createdAt: new Date(t + 1000), type: "event", name: "form_error", path: fp, props: j({ form: "consultation", field: "phone" }) });
        }
      }
      if (r.chance(0.03)) rows.push({ id: id(), ...base, createdAt: new Date(t + 3000), type: "pageview", path: "/stores/andheri", title: "Andheri West store – Ashniva Retail" });
    }
    await prisma.siteEvent.createMany({ data: rows, skipDuplicates: true });
    created += rows.length;
  }
  await prisma.siteProperty.update({ where: { id: propertyId }, data: { lastEventAt: now } });

  // Visitors who became leads: identities from the leads' hashed phone and email, so attribution and journeys fill in.
  const { normalizeEmail } = await import("@ashniva/shared");
  const leads = await prisma.lead.findMany({ where: { workspaceId: WS_ID, platform: "META", createdTime: { gte: new Date(now.getTime() - 28 * DAY) } }, select: { id: true, email: true, phone: true, createdTime: true }, orderBy: { createdTime: "asc" }, take: 60 });
  const visitors = await prisma.siteEvent.findMany({ where: { propertyId, id: { startsWith: "demo-se-" }, type: "event", name: "form_submit" }, select: { visitorId: true, createdAt: true }, orderBy: { createdAt: "asc" }, take: 400 });
  let identities = 0;
  for (const [i, l] of leads.entries()) {
    const v = visitors[i * 3];
    if (!v) break;
    const emailHash = l.email ? sha(normalizeEmail(l.email)) : null;
    const digits = (l.phone ?? "").replace(/\D/g, "");
    const phoneHash = digits.length >= 10 ? sha(digits.slice(-10)) : null;
    const metaPhoneHash = digits.length >= 10 ? sha(digits.length === 10 ? `91${digits}` : digits) : null;
    const seen = await prisma.siteIdentity.findFirst({ where: { propertyId, visitorId: v.visitorId } });
    if (!seen) {
      await prisma.siteIdentity.create({ data: { propertyId, visitorId: v.visitorId, emailHash, phoneHash, metaPhoneHash, createdAt: v.createdAt } });
      identities++;
    }
  }
  // Calls from the website's tracking number, tied back to visits.
  const sessionsForCalls = await prisma.siteEvent.findMany({ where: { propertyId, id: { startsWith: "demo-se-" }, name: "call_click" }, select: { visitorId: true, sessionId: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 12 });
  for (const [i, s] of sessionsForCalls.entries()) {
    await prisma.siteCall.upsert({
      where: { propertyId_externalId: { propertyId, externalId: `demo-sitecall-${i}` } },
      create: { propertyId, externalId: `demo-sitecall-${i}`, calledAt: new Date(s.createdAt.getTime() + 30_000), fromMasked: `+91 ••••• ••${String(10 + i * 7).slice(-2)}`, toNumber: "+91 80 4718 2210", durationSec: i % 4 === 3 ? 0 : 60 + i * 23, answered: i % 4 !== 3, visitorId: s.visitorId, sessionId: s.sessionId },
      update: {},
    });
  }
  const total = await prisma.siteEvent.count({ where: { propertyId } });
  ctx.log("F Site analytics", `3 goals, 2 A/B tests (1 running on /pricing, 1 stopped with winner), +${created} events this run (${total} total over 30 days), ${identities} visitor→lead identities, ${sessionsForCalls.length} website calls`);
}

async function seedLandingPage(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const { landingContentSchema } = await import("@ashniva/shared");
  const site = await prisma.landingSite.findUnique({ where: { workspaceId: WS_ID } });
  if (!site) return ctx.log("I1 Landing pages", "skipped: no landing site");
  const title = "Free bridal styling session – Diwali offer";
  const content = landingContentSchema.parse({
    blocks: [
      { id: "demohero1", type: "hero", data: { heading: "Book a free bridal styling session", subheading: "Try 20+ lehengas with our stylist at your nearest Ashniva store. Diwali offer: free alterations worth ₹3,000.", image: "", ctaLabel: "Book my session", ctaHref: "#form", align: "center" } },
      { id: "demofeat1", type: "features", data: { heading: "Why brides choose Ashniva", items: [{ title: "1-on-1 stylist", body: "A personal stylist for 60 minutes, no rush." }, { title: "₹25k to ₹2L range", body: "Lehengas for every budget, all in one place." }, { title: "Free alterations", body: "Perfect fit before your big day, on us." }] } },
      { id: "demotest1", type: "testimonials", data: { heading: "Happy brides", items: [{ quote: "Found my reception lehenga in the first visit. The stylist was amazing!", name: "Kavya R., Bengaluru" }, { quote: "Loved the free alterations, fitting was perfect.", name: "Shreya M., Pune" }] } },
      {
        id: "form",
        type: "form",
        data: {
          heading: "Book your free session",
          submitLabel: "Book now",
          successMessage: "Shukriya! Our stylist will call you within 30 minutes to fix a time.",
          redirect: "",
          fields: [
            { name: "name", type: "name", label: "Your name", placeholder: "Ananya Sharma", required: true, options: [], param: null },
            { name: "phone", type: "phone", label: "WhatsApp number", placeholder: "+91 98765 43210", required: true, options: [], param: null },
            { name: "city", type: "select", label: "Nearest store", placeholder: "", required: true, options: ["Mumbai – Andheri", "Delhi – Connaught Place", "Bengaluru – Koramangala", "Hyderabad – Banjara Hills"], param: null },
            { name: "wedding_month", type: "select", label: "Wedding month", placeholder: "", required: false, options: ["Dec 2026", "Jan 2027", "Feb 2027", "Later"], param: null },
            { name: "consent", type: "consent", label: "I agree to be contacted on WhatsApp and phone about my enquiry.", placeholder: "", required: true, options: [], param: null },
          ],
          otp: { enabled: false, channel: "sms", whatsappChannelId: null, template: null, language: null },
        },
      },
      { id: "demofaq01", type: "faq", data: { heading: "Questions", items: [{ q: "Is the session really free?", a: "Yes. No purchase needed; alterations are free if you buy within 30 days." }, { q: "Can my family come along?", a: "Of course, bring up to 3 people." }] } },
    ],
    theme: {},
    seo: { title, description: "Free 1-on-1 bridal styling session at Ashniva Retail stores. Diwali offer: free alterations.", ogImage: "", noindex: false },
    settings: {},
  });
  await prisma.landingPage.upsert({
    where: { workspaceId_slug: { workspaceId: WS_ID, slug: "bridal-styling-diwali" } },
    create: { id: "demo-landing-bridal", orgId: ORG_ID, workspaceId: WS_ID, propertyId: ctx.propertyId, slug: "bridal-styling-diwali", title, status: "published", content: j(content), published: j(content), publishedAt: new Date(now.getTime() - 12 * DAY), submissions: 37, createdById: userId },
    update: {},
  });
  await prisma.landingPage.upsert({
    where: { workspaceId_slug: { workspaceId: WS_ID, slug: "kurta-sets-office-wear" } },
    create: { id: "demo-landing-kurta", orgId: ORG_ID, workspaceId: WS_ID, propertyId: ctx.propertyId, slug: "kurta-sets-office-wear", title: "Office-wear kurta sets – catalogue (draft)", status: "draft", content: j({ ...content, seo: { ...content.seo, title: "Office-wear kurta sets" } }), createdById: userId },
    update: {},
  });
  ctx.log("I1 Landing pages", `published page /p/${site.slug}/bridal-styling-diwali (form: name, phone, store, wedding month, consent) + 1 draft`);
}

// ───────── Ad audiences ─────────

async function seedAudiences(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const meta = await prisma.adAccount.findFirst({ where: { workspaceId: WS_ID, platform: "META" } });
  if (!meta) return ctx.log("E5 Ad audiences", "skipped: no Meta ad account");
  const list = [
    { id: "demo-aud-won", preset: "won", name: "Ashniva – Won customers (lookalike seed)", definition: {} },
    { id: "demo-aud-qualified", preset: "qualified", name: "Ashniva – Qualified leads (exclude from prospecting)", definition: {} },
  ];
  const out: string[] = [];
  for (const a of list) {
    const existing = await prisma.adAudience.findUnique({ where: { id: a.id } });
    if (!existing) {
      await prisma.adAudience.create({ data: { id: a.id, orgId: ORG_ID, workspaceId: WS_ID, preset: a.preset, name: a.name, definition: j(a.definition), platform: "META", adAccountId: meta.id, enabled: true, privacyAckAt: new Date(now.getTime() - 9 * DAY), createdById: userId } });
      const r = await core.syncAudience(a.id);
      out.push(`${a.preset}: ${r.status} (${r.size} people)`);
    } else out.push(`${a.preset}: exists (${existing.size} people)`);
  }
  ctx.log("E5 Ad audiences", `${list.length} Meta audiences synced in sample mode → ${out.join(", ")}`);
}

// ───────── Shopify sample store ─────────

async function seedShopify(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const res = await core.createSampleShopifyStore(ORG_ID, WS_ID, userId, now);
  const store = await prisma.shopifyStore.findFirst({ where: { adAccount: { workspaceId: WS_ID } }, include: { _count: { select: { orders: true } } } });
  if (store && !Object.keys((store.discountCampaigns ?? {}) as object).length) {
    const festive = campaignByName(ctx, "Festive Sale");
    if (festive) await prisma.shopifyStore.update({ where: { id: store.id }, data: { discountCampaigns: j({ DIWALI15: festive.id }) } });
  }
  ctx.log("B9 Shopify LTV", `sample store ${core.SAMPLE_SHOP_DOMAIN} (core generator): ${store?._count.orders ?? 0} orders (${res.created} new this run)`);
}

// ───────── CRM sync history (LeadSquared demo connection) ─────────

async function seedCrm(ctx: Ctx) {
  const { prisma, now } = ctx;
  // A paused LeadSquared connection pointing nowhere (127.0.0.1:9), so the worker never reaches a real CRM.
  const conn = await prisma.crmConnection.upsert({
    where: { id: CRM_ID },
    update: {},
    create: {
      id: CRM_ID,
      orgId: ORG_ID,
      workspaceId: WS_ID,
      provider: "LEADSQUARED",
      externalAccountId: "demo",
      externalAccountName: "LeadSquared (demo, local only)",
      webhookKey: "demo-local-webhook-key",
      apiBase: "http://127.0.0.1:9",
      pushEnabled: false,
      pausedAt: now,
      pauseReason: "Local demo connection: not a real LeadSquared account.",
      stageMap: { "lead:ProspectStage:Customer": "WON", "lead:ProspectStage:Opportunity": "QUALIFIED", "lead:ProspectStage:Not Interested": "LOST" },
    },
  });
  const imported = [
    { ext: "lsq-2", name: "Rakesh Kulkarni", phone: "+91 98220 31845", email: "rakesh.k@kulkarnitextiles.in", company: "Kulkarni Textiles", source: "Walk-in", status: "NEW" as const, stage: "Prospect", days: 6 },
    { ext: "lsq-3", name: "Fatima Shaikh", phone: "+91 99300 27716", email: "fatima.shaikh@example.com", company: "", source: "Phone enquiry", status: "CONTACTED" as const, stage: "Contacted", days: 4 },
    { ext: "lsq-4", name: "Gurpreet Kaur", phone: "+91 98140 55210", email: "gurpreet.kaur@example.com", company: "", source: "Exhibition – Lakme Fashion Week", status: "QUALIFIED" as const, stage: "Opportunity", days: 3 },
    { ext: "lsq-5", name: "Vikram Rao", phone: "+91 98450 66091", email: "vikram@raoweddings.in", company: "Rao Weddings", source: "Referral", status: "WON" as const, stage: "Customer", days: 9, value: 148000 },
  ];
  const leadIds: Record<string, string> = {};
  for (const l of imported) {
    const created = new Date(now.getTime() - l.days * DAY);
    const lead =
      (await prisma.lead.findFirst({ where: { orgId: ORG_ID, externalId: `crm:${CRM_ID}:${l.ext}` } })) ??
      (await prisma.lead.create({
        data: {
          id: `demo-crm-lead-${l.ext}`,
          orgId: ORG_ID,
          workspaceId: WS_ID,
          externalId: `crm:${CRM_ID}:${l.ext}`,
          source: "leadsquared",
          name: `${l.name} (from CRM)`,
          email: l.email,
          phone: l.phone,
          fields: j({ ...(l.company ? { Company: [l.company] } : {}), "LeadSquared lead source": [l.source], "LeadSquared stage": [l.stage] }),
          createdTime: created,
          createdAt: created,
          status: l.status,
          statusUpdatedAt: l.status === "NEW" ? null : new Date(created.getTime() + DAY),
          value: "value" in l ? l.value : null,
        },
      }));
    leadIds[l.ext] = lead.id;
    await prisma.crmLeadLink.upsert({
      where: { connectionId_externalId: { connectionId: CRM_ID, externalId: l.ext } },
      create: { connectionId: CRM_ID, leadId: lead.id, imported: true, externalId: l.ext, crmModifiedAt: new Date(created.getTime() + DAY), lastStage: `lead:ProspectStage:${l.stage}`, pulledAt: new Date(created.getTime() + DAY + 15 * MIN) },
      update: {},
    });
  }
  // Leads sent from here (push), with their CRM ids.
  const pushed = await prisma.lead.findMany({ where: { workspaceId: WS_ID, platform: "META" }, select: { id: true }, orderBy: { createdTime: "desc" }, skip: 10, take: 8 });
  for (const [i, l] of pushed.entries()) {
    await prisma.crmLeadLink.upsert({
      where: { connectionId_leadId: { connectionId: CRM_ID, leadId: l.id } },
      create: { connectionId: CRM_ID, leadId: l.id, imported: false, externalId: `lsq-push-${i + 1}`, lastStage: i < 2 ? "lead:ProspectStage:Opportunity" : "lead:ProspectStage:Prospect", pushedAt: new Date(now.getTime() - (8 - i) * 3600_000) },
      update: {},
    });
  }
  const logs: { dir: string; outcome: string; ext?: string; leadId?: string; msg: string; hours: number }[] = [
    { dir: "backfill", outcome: "STARTED", msg: "Sending 1,204 existing leads from 7 Nov to 9 Dec", hours: 52 },
    { dir: "backfill", outcome: "DONE", msg: "1,204 leads sent (1,196 created, 8 duplicates linked)", hours: 51 },
    ...pushed.map((l, i) => ({ dir: "push", outcome: i === 5 ? "DUPLICATE" : "CREATED", ext: `lsq-push-${i + 1}`, leadId: l.id, msg: i === 5 ? "Same phone already in LeadSquared: linked to the existing lead" : "Lead created in LeadSquared", hours: 8 - i })),
    { dir: "push", outcome: "FAILED", msg: "LeadSquared said: 'Phone number is invalid' (lead skipped)", hours: 5 },
    { dir: "pull", outcome: "IMPORTED", ext: "lsq-2", leadId: leadIds["lsq-2"], msg: "New lead created in LeadSquared brought in", hours: 6 * 24 },
    { dir: "pull", outcome: "IMPORTED", ext: "lsq-3", leadId: leadIds["lsq-3"], msg: "New lead created in LeadSquared brought in", hours: 4 * 24 },
    { dir: "pull", outcome: "IMPORTED", ext: "lsq-4", leadId: leadIds["lsq-4"], msg: "New lead created in LeadSquared brought in", hours: 3 * 24 },
    { dir: "pull", outcome: "IMPORTED", ext: "lsq-5", leadId: leadIds["lsq-5"], msg: "New lead created in LeadSquared brought in", hours: 9 * 24 },
    { dir: "pull", outcome: "UPDATED", ext: "lsq-4", leadId: leadIds["lsq-4"], msg: "Stage Prospect → Opportunity: status set to Qualified", hours: 2 * 24 },
    { dir: "pull", outcome: "UPDATED", ext: "lsq-5", leadId: leadIds["lsq-5"], msg: "Stage Opportunity → Customer: status Won, value ₹1,48,000", hours: 7 * 24 },
    { dir: "pull", outcome: "UPDATED", ext: "lsq-push-1", leadId: pushed[0]?.id, msg: "Stage Prospect → Opportunity: status set to Qualified", hours: 3 },
    { dir: "pull", outcome: "UNCHANGED", msg: "14 records checked, nothing new", hours: 1 },
    { dir: "webhook", outcome: "RECEIVED", ext: "lsq-push-2", leadId: pushed[1]?.id, msg: "LeadSquared webhook: lead updated (early pull requested)", hours: 2 },
    { dir: "write", outcome: "WRITTEN", ext: "lsq-push-3", leadId: pushed[2]?.id, msg: "Status Contacted and note written back to LeadSquared", hours: 2 },
    { dir: "write", outcome: "ECHO", ext: "lsq-push-3", leadId: pushed[2]?.id, msg: "LeadSquared's 'modified' echo of our own write ignored", hours: 1.5 },
    { dir: "pull", outcome: "CONFLICT", ext: "lsq-push-4", leadId: pushed[3]?.id, msg: "Changed in both places: the newer change (LeadSquared) was kept", hours: 1.2 },
  ];
  for (const [i, l] of logs.entries()) {
    await prisma.crmSyncLog.upsert({
      where: { id: `demo-crmlog-${i}` },
      create: { id: `demo-crmlog-${i}`, connectionId: CRM_ID, createdAt: new Date(now.getTime() - l.hours * 3600_000), direction: l.dir, outcome: l.outcome, leadId: l.leadId ?? null, externalId: l.ext ?? null, message: l.msg },
      update: {},
    });
  }
  await prisma.crmConnection.update({ where: { id: CRM_ID }, data: { lastPulledAt: conn.lastPulledAt ?? new Date(now.getTime() - 3600_000), lastPushedAt: conn.lastPushedAt ?? new Date(now.getTime() - 3600_000) } });
  ctx.log("C8 CRM sync", `${imported.length} more imported CRM leads (+ ${pushed.length} pushed links), ${logs.length} sync log rows (push/pull/IMPORTED/UPDATED/webhook/write/backfill)`);
}

// ───────── Ask AI (copilot) ─────────

async function seedCopilot(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const festive = campaignByName(ctx, "Festive Sale");
  const retarget = campaignByName(ctx, "Retargeting – Cart");
  const generic = campaignByName(ctx, "Search – Generic");
  const convs = [
    {
      id: "demo-ai-conv-1",
      title: "Which campaign gives the cheapest leads?",
      hours: 26,
      msgs: [
        { role: "user", content: "Last 30 days mein sabse sasta lead kaunsa campaign de raha hai?" },
        {
          role: "assistant",
          content:
            "Last 30 days mein **Lead Gen – Free Style Consultation** (Meta) sabse saste leads de raha hai: ₹212 per lead, 1,180 leads. LinkedIn ka **Lead Gen Form – Bulk Corporate Gifting** ₹640 per lead par hai lekin uske leads 3x zyada qualify hote hain. Google Search – Generic ka cost per conversion ₹518 hai aur pichhle hafte 22% badha hai.",
          payload: {
            highlights: [
              { label: "Cheapest cost per lead", value: "₹212 · Meta Lead Gen" },
              { label: "Leads (30 days)", value: "1,478" },
              { label: "Google Generic CPA", value: "₹518 (+22% WoW)" },
            ],
            chart: null,
            actions: generic
              ? [{ id: "act1", type: "shift_budget", campaignId: generic.id, campaignName: generic.name, toCampaignId: campaignByName(ctx, "Lead Gen – Free Style")?.id ?? generic.id, toCampaignName: "Lead Gen – Free Style Consultation", platform: "GOOGLE", percent: 15, label: "Move 15% of Search – Generic budget to Meta Lead Gen", reason: "Meta Lead Gen leads cost ₹212 vs ₹518 on Search – Generic.", status: "proposed", href: null }]
              : [],
            toolsUsed: ["campaign_performance", "lead_summary"],
          },
        },
        { role: "user", content: "Retargeting campaign ka ROAS kaisa hai?" },
        {
          role: "assistant",
          content: "**Retargeting – Cart Abandoners (7d)** ka ROAS last 7 days mein 2.1x hai, jo 30-day average (3.4x) se kaafi neeche hai. Frequency 5.2 ho gayi hai, matlab wahi log baar baar ad dekh rahe hain. Creative refresh ya budget 20% kam karna sahi rahega.",
          payload: {
            highlights: [
              { label: "ROAS (7 days)", value: "2.1x" },
              { label: "ROAS (30 days)", value: "3.4x" },
              { label: "Frequency", value: "5.2" },
            ],
            chart: null,
            actions: retarget ? [{ id: "act2", type: "create_alert", campaignId: retarget.id, campaignName: retarget.name, metric: "roas", operator: "lt", value: 2, label: "Alert me when ROAS < 2x", reason: "ROAS dropped from 3.4x to 2.1x in a week.", status: "created", href: "/rules" }] : [],
            toolsUsed: ["campaign_performance", "creative_fatigue"],
          },
        },
      ],
    },
    {
      id: "demo-ai-conv-2",
      title: "Why did spend jump on Tuesday?",
      hours: 3,
      msgs: [
        { role: "user", content: "Why did spend jump on Tuesday?" },
        {
          role: "assistant",
          content: `Spend on Tuesday was ₹71,400, about 38% above the usual ₹51,700. Most of the jump came from **${festive?.name ?? "Festive Sale – Prospecting"}** on Meta (+₹16,900), where Advantage+ spent more during the evening hours. Cost per purchase held steady at ₹640, so the extra spend still paid back.`,
          payload: { highlights: [{ label: "Tuesday spend", value: "₹71,400" }, { label: "vs usual", value: "+38%" }, { label: "Biggest driver", value: "Festive Sale +₹16,900" }], chart: null, actions: [], toolsUsed: ["spend_breakdown"] },
        },
      ],
    },
  ];
  let msgs = 0;
  for (const c of convs) {
    const updated = new Date(now.getTime() - c.hours * 3600_000);
    await prisma.aiConversation.upsert({ where: { id: c.id }, create: { id: c.id, orgId: ORG_ID, workspaceId: WS_ID, userId, title: c.title, createdAt: updated, updatedAt: updated }, update: {} });
    for (const [i, m] of c.msgs.entries()) {
      await prisma.aiMessage.upsert({
        where: { id: `${c.id}-m${i}` },
        create: { id: `${c.id}-m${i}`, conversationId: c.id, role: m.role, content: m.content, payload: "payload" in m ? j(m.payload) : undefined, model: m.role === "assistant" ? "demo-model" : null, inputTokens: m.role === "assistant" ? 2400 : 0, outputTokens: m.role === "assistant" ? 320 : 0, createdAt: new Date(updated.getTime() - (c.msgs.length - i) * 40_000) },
        update: {},
      });
      msgs++;
    }
  }
  ctx.log("D7 Ask AI", `${convs.length} conversations, ${msgs} messages (highlights + suggested actions)`);
}

// ───────── AI campaign agent ("Ashniva") ─────────

async function seedAgent(ctx: Ctx) {
  const { prisma, now, userId } = ctx;
  const core = await import("../../src/index");
  const shared = await import("@ashniva/shared");
  await prisma.agentSettings.upsert({ where: { workspaceId: WS_ID }, create: { id: "demo-agent-settings", workspaceId: WS_ID, defaultPlatforms: ["META", "GOOGLE"], language: "hinglish" }, update: {} });
  const meta = await prisma.adAccount.findFirst({ where: { workspaceId: WS_ID, platform: "META" } });
  const google = await prisma.adAccount.findFirst({ where: { workspaceId: WS_ID, platform: "GOOGLE" } });
  if (!meta || !google) return ctx.log("K1 AI campaign agent", "skipped: Meta or Google ad account missing");
  const image = await prisma.creative.findFirst({ where: { workspaceId: WS_ID, type: "IMAGE" }, orderBy: { createdAt: "asc" } });
  const site = `https://${ctx.propertyDomain}`;

  const metaDraft = (name: string, budget: number, groups: { key: string; name: string; cities: string[]; age: [number, number]; gender: string; ad: { key: string; text: string; headline: string; description: string; cta: string } }[], url: string) => {
    const d = shared.newDraft(shared.BUILDER_SPECS.META, meta.id, core.setupFor("META", "LEADS")!, name);
    d.campaign = { ...d.campaign, budget, budgetType: "DAILY", launchStatus: "PAUSED" };
    const tmpl = d.adGroups[0]!;
    d.adGroups = groups.map((g) => ({
      key: g.key,
      values: { ...tmpl.values, name: g.name, pixelId: "sample-pixel-1", conversionEvent: "LEAD", locations: g.cities.map((c, i) => ({ id: `demo-city-${c.toLowerCase()}-${i}`, name: `${c}, India`, type: "city" })), age: { min: g.age[0], max: g.age[1] }, gender: g.gender },
      ads: [{ key: g.ad.key, values: { ...tmpl.ads[0]!.values, name: `${g.name} – Ad 1`, pageId: "sample-page-1", instagramId: "sample-ig-1", media: image ? [image.id] : [], primaryTexts: [g.ad.text], headlines: [g.ad.headline], descriptions: [g.ad.description], cta: g.ad.cta, url } }],
    }));
    return d;
  };
  const googleDraft = (name: string, budget: number, groups: { key: string; name: string; keywords: string[]; ad: { key: string; headlines: string[]; descriptions: string[] } }[], url: string) => {
    const d = shared.newDraft(shared.BUILDER_SPECS.GOOGLE, google.id, core.setupFor("GOOGLE", "LEADS")!, name);
    d.campaign = { ...d.campaign, budget, budgetType: "DAILY", launchStatus: "PAUSED", languages: ["en", "hi"], businessName: "Ashniva Retail", locations: [{ id: "IN", name: "India", type: "country" }] };
    const tmpl = d.adGroups[0]!;
    d.adGroups = groups.map((g) => ({
      key: g.key,
      values: { ...tmpl.values, name: g.name, keywords: g.keywords.map((text, i) => ({ text, matchType: i === 0 ? "EXACT" : "PHRASE" })) },
      ads: [{ key: g.ad.key, values: { ...tmpl.ads[0]!.values, name: `${g.name} – RSA`, finalUrl: url, path1: "bridal", path2: "offer", headlines: g.ad.headlines.map((text) => ({ text, pin: null })), descriptions: g.ad.descriptions.map((text) => ({ text, pin: null })) } }],
    }));
    return d;
  };

  type RunSpec = {
    id: string;
    status: "REVIEW" | "DONE" | "FAILED";
    title: string;
    hoursAgo: number;
    brief: Record<string, unknown>;
    userText: string;
    drafts: { id: string; name: string; draft: ReturnType<typeof metaDraft>; why: { campaign: string; adGroups: Record<string, string> } }[];
    plan: Record<string, unknown> | null;
    error?: string;
    tokens: number;
  };
  const lp = `${site}/bridal-lookbook`;
  const bridalMeta = metaDraft(
    "Ashniva · Bridal styling leads – Meta",
    1800,
    [
      { key: "g_demo_bridal_west", name: "Mumbai + Pune · women 22–34", cities: ["Mumbai", "Pune"], age: [22, 34], gender: "FEMALE", ad: { key: "a_demo_bridal_west", text: "Shaadi ka lehenga dhoondh rahe ho? 👰 Ashniva par free 1-on-1 bridal styling session book karo – 20+ designs try karo, free alterations ke saath. Diwali offer sirf is mahine!", headline: "Free bridal styling session", description: "₹25k–₹2L lehengas · free alterations", cta: "BOOK_NOW" } },
      { key: "g_demo_bridal_north", name: "Delhi NCR + Jaipur · women 22–34", cities: ["Delhi", "Jaipur"], age: [22, 34], gender: "FEMALE", ad: { key: "a_demo_bridal_north", text: "Apne bade din ke liye perfect lehenga – Connaught Place store mein personal stylist ke saath. Abhi free session book karo, slots limited hain.", headline: "Book your bridal trial – free", description: "Personal stylist · 60 minutes", cta: "SIGN_UP" } },
    ],
    lp,
  );
  const bridalGoogle = googleDraft(
    "Ashniva · Bridal styling leads – Google Search",
    1200,
    [
      { key: "g_demo_bridal_kw", name: "Bridal lehenga", keywords: ["bridal lehenga", "bridal lehenga near me", "bridal lehenga under 50000", "wedding lehenga store"], ad: { key: "a_demo_bridal_kw", headlines: ["Bridal Lehengas ₹25k–₹2L", "Free Bridal Styling Session", "Free Alterations This Diwali", "Book Your Trial Today"], descriptions: ["Try 20+ bridal lehengas with a personal stylist. Book a free session now.", "Stores in Mumbai, Delhi, Bengaluru & Hyderabad. Free alterations on every outfit."] } },
      { key: "g_demo_bridal_kw2", name: "Wedding shopping", keywords: ["wedding outfit shopping", "lehenga shop mumbai", "designer lehenga delhi"], ad: { key: "a_demo_bridal_kw2", headlines: ["Wedding Outfits For The Bride", "Designer Lehengas In Store", "Book A Free Styling Session"], descriptions: ["Personal stylist, 60 minutes, no rush. Book online in 30 seconds.", "Diwali offer: free alterations worth ₹3,000 on bridal outfits."] } },
    ],
    lp,
  );
  const kurtaMeta = metaDraft(
    "Ashniva · Kurta sets – website leads",
    900,
    [{ key: "g_demo_kurta", name: "Bengaluru + Hyderabad · women 25–44", cities: ["Bengaluru", "Hyderabad"], age: [25, 44], gender: "FEMALE", ad: { key: "a_demo_kurta", text: "Office-wear kurta sets ₹1,499 se. Breathable cotton, 5 colours, free delivery. Catalogue ke liye form bharo!", headline: "Kurta sets from ₹1,499", description: "Free delivery · easy returns", cta: "LEARN_MORE" } }],
    `${site}/collections/kurta-sets`,
  );
  const kurtaGoogle = googleDraft(
    "Ashniva · Kurta sets – Google Search",
    700,
    [{ key: "g_demo_kurta_kw", name: "Kurta sets", keywords: ["kurta sets for women", "cotton kurta set online", "office wear kurta"], ad: { key: "a_demo_kurta_kw", headlines: ["Kurta Sets From ₹1,499", "Cotton Office-Wear Kurtas", "Free Delivery Across India"], descriptions: ["Breathable cotton kurta sets in 5 colours. Order online, pay on delivery.", "New office-wear collection. Easy 15-day returns."] } }],
    `${site}/collections/kurta-sets`,
  );

  const planOf = (a: { platform: "META" | "GOOGLE"; budget: number; share: number; summary: string; reason: string; groups?: string[][]; themes?: string[]; campaigns: number; adGroups: number; ads: number }[], budget: number, summary: string, warnings: string[] = []) => ({
    allocations: a.map((x) => ({
      platform: x.platform,
      adAccountId: x.platform === "META" ? meta.id : google.id,
      adAccountName: x.platform === "META" ? meta.name : google.name,
      budget: x.budget,
      share: x.share,
      setup: core.setupFor(x.platform, "LEADS"),
      structure: { campaigns: x.campaigns, adGroups: x.adGroups, ads: x.ads, summary: x.summary },
      reason: x.reason,
      ...(x.groups ? { locationGroups: x.groups } : {}),
      ...(x.themes ? { themes: x.themes } : {}),
    })),
    skipped: [],
    forecast: { results: { low: Math.round(budget / 320), high: Math.round(budget / 190) }, costPerResult: { low: 190, high: 320 }, basis: "Based on this workspace's last 90 days: Meta leads ₹212, Google Search conversions ₹518." },
    warnings,
    estimatedTokens: 18000,
    currency: "INR",
    period: "DAILY",
    days: null,
    budget,
    summary,
  });

  const runs: RunSpec[] = [
    {
      id: "demo-agent-run-review",
      status: "REVIEW",
      title: "Bridal styling leads – Mumbai, Pune, Delhi, Jaipur",
      hoursAgo: 2,
      userText: "Shaadi season ke liye bridal lehenga styling session ke leads chahiye, Mumbai Pune Delhi Jaipur mein. ₹3000 per day budget, Meta aur Google dono par. Women 22-34. Website: " + lp,
      brief: { goal: "LEADS", product: "Bridal lehenga styling session", offer: "Free styling session + free alterations (Diwali)", platforms: ["META", "GOOGLE"], locations: [{ name: "Mumbai", countryCode: "IN" }, { name: "Pune", countryCode: "IN" }, { name: "Delhi", countryCode: "IN" }, { name: "Jaipur", countryCode: "IN" }], budget: { amount: 3000, period: "DAILY" }, currency: "INR", ageMin: 22, ageMax: 34, gender: "FEMALE", languages: ["Hinglish"], destination: "WEBSITE", websiteUrl: lp, tone: "warm, premium" },
      plan: planOf(
        [
          { platform: "META", budget: 1800, share: 0.6, summary: "1 campaign · 2 ad sets (West, North) · 2 ads", reason: "Meta leads cost ₹212 here – cheapest source, so it gets 60%.", groups: [["Mumbai", "Pune"], ["Delhi", "Jaipur"]], campaigns: 1, adGroups: 2, ads: 2 },
          { platform: "GOOGLE", budget: 1200, share: 0.4, summary: "1 Search campaign · 2 ad groups · 2 responsive search ads", reason: "People searching 'bridal lehenga' are ready to visit; 40% catches that demand.", themes: ["Bridal lehenga", "Wedding shopping"], campaigns: 1, adGroups: 2, ads: 2 },
        ],
        3000,
        "Plan ready: ₹1,800/day Meta par (Mumbai-Pune aur Delhi-Jaipur ke alag ad sets) aur ₹1,200/day Google Search par 'bridal lehenga' searches ke liye. Sab kuch paused banega, aap review karke launch karna.",
      ),
      drafts: [
        { id: "demo-agent-draft-bridal-meta", name: "Ashniva · Bridal styling leads – Meta", draft: bridalMeta, why: { campaign: "Daily budget ₹1,800 (60%): Meta par is workspace ke leads sabse saste hain (₹212).", adGroups: { g_demo_bridal_west: "Mumbai aur Pune ek saath: same store (Andheri) aur similar cost per lead.", g_demo_bridal_north: "Delhi NCR aur Jaipur: Connaught Place store ke paas wale shehar." } } },
        { id: "demo-agent-draft-bridal-google", name: "Ashniva · Bridal styling leads – Google Search", draft: bridalGoogle as never, why: { campaign: "Daily budget ₹1,200 (40%) for people actively searching for bridal outfits.", adGroups: { g_demo_bridal_kw: "High-intent 'bridal lehenga' searches, including budget searches.", g_demo_bridal_kw2: "Broader wedding-shopping searches in the four cities." } } },
      ],
      tokens: 21450,
    },
    {
      id: "demo-agent-run-done",
      status: "DONE",
      title: "Kurta sets – website leads, Bengaluru & Hyderabad",
      hoursAgo: 30,
      userText: "Run ads for our office-wear kurta sets in Bengaluru and Hyderabad, ₹1,600 a day on Meta and Google. Women 25-44. Send people to the kurta sets page.",
      brief: { goal: "LEADS", product: "Office-wear cotton kurta sets", offer: "From ₹1,499, free delivery", platforms: ["META", "GOOGLE"], locations: [{ name: "Bengaluru", countryCode: "IN" }, { name: "Hyderabad", countryCode: "IN" }], budget: { amount: 1600, period: "DAILY" }, currency: "INR", ageMin: 25, ageMax: 44, gender: "FEMALE", destination: "WEBSITE", websiteUrl: `${site}/collections/kurta-sets` },
      plan: planOf(
        [
          { platform: "META", budget: 900, share: 0.56, summary: "1 campaign · 1 ad set · 1 ad", reason: "Cheaper leads on Meta for this audience.", groups: [["Bengaluru", "Hyderabad"]], campaigns: 1, adGroups: 1, ads: 1 },
          { platform: "GOOGLE", budget: 700, share: 0.44, summary: "1 Search campaign · 1 ad group · 1 ad", reason: "Catches people searching for kurta sets.", themes: ["Kurta sets"], campaigns: 1, adGroups: 1, ads: 1 },
        ],
        1600,
        "Here's the plan: ₹900/day on Meta for women 25–44 in Bengaluru and Hyderabad, and ₹700/day on Google Search for kurta-set searches. Everything is created paused.",
      ),
      drafts: [
        { id: "demo-agent-draft-kurta-meta", name: "Ashniva · Kurta sets – website leads", draft: kurtaMeta, why: { campaign: "₹900/day on Meta: the cheapest leads in this workspace.", adGroups: { g_demo_kurta: "Bengaluru and Hyderabad together: similar costs and one delivery zone." } } },
        { id: "demo-agent-draft-kurta-google", name: "Ashniva · Kurta sets – Google Search", draft: kurtaGoogle as never, why: { campaign: "₹700/day on Google Search for people already looking for kurta sets.", adGroups: { g_demo_kurta_kw: "Kurta-set searches with buying intent." } } },
      ],
      tokens: 17320,
    },
    {
      id: "demo-agent-run-failed",
      status: "FAILED",
      title: "Sherwani sale – Lucknow & Kanpur",
      hoursAgo: 75,
      userText: "Sherwani sale ke ads chalao Lucknow aur Kanpur mein, ₹50,000 total, 3 din ke liye, Meta par.",
      brief: { goal: "SALES", product: "Sherwani sale", offer: "Flat 25% off", platforms: ["META"], locations: [{ name: "Lucknow", countryCode: "IN" }, { name: "Kanpur", countryCode: "IN" }], budget: { amount: 50000, period: "TOTAL" }, currency: "INR", destination: "WEBSITE" },
      plan: null,
      error: "Meta could not build the ads: the website link is missing and the sample page has no catalog for a Sales campaign. Add a website link and try again.",
      drafts: [],
      tokens: 6210,
    },
  ];

  for (const spec of runs) {
    const exists = await prisma.agentRun.findUnique({ where: { id: spec.id } });
    if (exists) continue;
    const createdAt = new Date(now.getTime() - spec.hoursAgo * 3600_000);
    const at = (min: number) => new Date(createdAt.getTime() + min * MIN);
    for (const d of spec.drafts) {
      await prisma.campaignDraft.upsert({
        where: { id: d.id },
        create: { id: d.id, orgId: ORG_ID, workspaceId: WS_ID, name: d.name, status: "DRAFT", payload: j(d.draft), createdById: userId, createdAt: at(3), updatedAt: at(3) },
        update: {},
      });
    }
    await prisma.agentRun.create({
      data: {
        id: spec.id,
        orgId: ORG_ID,
        workspaceId: WS_ID,
        userId,
        status: spec.status === "FAILED" ? "FAILED" : "REVIEW",
        title: spec.title,
        brief: j(spec.brief),
        questions: j([]),
        plan: spec.plan ? j(spec.plan) : undefined,
        review: spec.drafts.length ? j({ drafts: [], why: Object.fromEntries(spec.drafts.map((d) => [d.id, d.why])) }) : undefined,
        draftIds: spec.drafts.map((d) => d.id),
        tokensUsed: spec.tokens,
        error: spec.error ?? null,
        createdAt,
      },
    });
    const say = (kind: string, text: string, data: unknown, min: number, role = "tara") => prisma.agentMessage.create({ data: { runId: spec.id, role, kind, text, data: data == null ? undefined : j(data), createdAt: at(min) } });
    const status = (s: string, min: number) => prisma.agentMessage.create({ data: { runId: spec.id, role: "tara", kind: "progress", text: `Status: ${s}`, data: j({ type: "status", status: s, at: at(min).toISOString() }), createdAt: at(min) } });
    const step = (platform: string, st: string, state: string, min: number, detail?: string) =>
      prisma.agentMessage.create({ data: { runId: spec.id, role: "tara", kind: "progress", text: `${platform} ${st} ${state}${detail ? `: ${detail}` : ""}`, data: j({ type: "step", platform, step: st, state, ...(detail ? { detail } : {}), at: at(min).toISOString() }), createdAt: at(min) } });

    await say("text", spec.userText, null, 0, "user");
    if (spec.status === "FAILED") {
      const q = [{ id: "q_website", field: "websiteUrl", text: "Log ads se kahan jayenge? Website ka link do.", choices: [], allowText: true, multi: false }];
      await say("questions", "Bas kuch sawaal:", q, 0.3);
      await say("text", "Website abhi nahi hai, Instagram page par bhej do", null, 2, "user");
      await prisma.agentMessage.create({ data: { runId: spec.id, role: "tara", kind: "progress", text: spec.error!, data: j({ type: "error", message: spec.error, at: at(2.6).toISOString() }), createdAt: at(2.6) } });
      await say("error", spec.error!, null, 2.7);
      await status("FAILED", 2.8);
      continue;
    }
    await status("PLANNED", 0.5);
    await say("plan", (spec.plan as { summary: string }).summary, spec.plan, 0.6);
    await say("text", spec.status === "DONE" ? "Looks good, build it" : "Theek hai, banao", null, 2, "user");
    await status("BUILDING", 2.2);
    let m = 2.3;
    for (const d of spec.drafts) {
      const p = d.draft.platform;
      for (const st of ["locations", "audience", "copy", "creative", "checks"]) {
        await step(p, st, "start", (m += 0.1));
        await step(p, st, st === "creative" && !image ? "warn" : "done", (m += 0.2), st === "locations" ? "Cities matched" : st === "creative" ? (image ? "Picked an image from your library" : "No library image") : undefined);
      }
    }
    // The review the board shows, rebuilt from the drafts the same way the app does.
    const run = await prisma.agentRun.findUniqueOrThrow({ where: { id: spec.id } });
    const review = await core.refreshReview(run);
    await prisma.agentRun.update({ where: { id: spec.id }, data: { review: j(review) } });
    await status("REVIEW", (m += 0.2));
    await say("review", spec.status === "DONE" ? "Drafts are ready. Check them, then launch – everything goes out paused." : "Drafts ready hain. Ek baar dekh lo, phir launch karo – sab paused jayega.", { drafts: review.drafts }, (m += 0.1));
    if (spec.status === "DONE") {
      await say("text", "Launch", null, (m += 3), "user");
      await status("LAUNCHING", (m += 0.1));
      let launch: unknown[];
      try {
        launch = await core.launchRunDrafts({ run: { id: run.id, orgId: run.orgId, workspaceId: run.workspaceId, draftIds: run.draftIds, plan: run.plan as never }, userId, now });
      } catch (err) {
        launch = spec.drafts.map((d) => ({ platform: d.draft.platform, draftId: d.id, ok: false, paused: true, message: err instanceof Error ? err.message : "Launch failed", campaignIds: [] }));
      }
      const fresh = await prisma.agentRun.findUniqueOrThrow({ where: { id: spec.id } });
      const review2 = await core.refreshReview(fresh);
      await prisma.agentRun.update({ where: { id: spec.id }, data: { status: "DONE", launch: j(launch), review: j(review2) } });
      await say("launch", "Ho gaya! Dono campaigns paused bane hain. Platform ka ad review hone ke baad 'Live karo' dabaana.", launch, (m += 1));
      await status("DONE", (m += 0.1));
    }
    await prisma.agentRun.update({ where: { id: spec.id }, data: { updatedAt: at(m) } });
  }
  const list = await prisma.agentRun.findMany({ where: { workspaceId: WS_ID, id: { startsWith: "demo-agent-run-" } }, select: { status: true, launch: true, review: true } });
  const done = list.find((r) => r.status === "DONE");
  const rev = list.find((r) => r.status === "REVIEW");
  const issues = ((rev?.review as { drafts?: { issues: unknown[] }[] } | null)?.drafts ?? []).reduce((a, d) => a + d.issues.length, 0);
  ctx.log("K1 AI campaign agent", `settings (Meta + Google, Hinglish); runs: ${list.map((r) => r.status).join(", ")}; review drafts issues=${issues}; launch=${JSON.stringify(done?.launch ?? null).slice(0, 220)}`);
}

// ───────── Entry point ─────────

export async function seedMarketingDemo(prisma: Db) {
  const now = new Date();
  const user = await prisma.user.findUniqueOrThrow({ where: { email: OWNER_EMAIL } });
  const ws = await prisma.workspace.findFirstOrThrow({ where: { id: WS_ID, orgId: ORG_ID } });
  const property = await prisma.siteProperty.findFirst({ where: { workspaceId: ws.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  const campaigns = await prisma.campaign.findMany({ where: { adAccount: { workspaceId: ws.id } }, select: { id: true, name: true, platform: true, objective: true, dailyBudget: true, adAccountId: true } });
  const lines: string[] = [];
  const ctx: Ctx = {
    prisma,
    now,
    userId: user.id,
    propertyId: property?.id ?? null,
    propertyDomain: property?.domain ?? "ashnivaretail.in",
    campaigns: campaigns.map((c) => ({ ...c, dailyBudget: Number(c.dailyBudget ?? 0) })),
    log: (feature, msg) => {
      const line = `${feature}: ${msg}`;
      lines.push(line);
      console.log(`  ✓ ${line}`);
    },
  };
  const steps: [string, (c: Ctx) => Promise<unknown>][] = [
    ["speed to lead", seedLeadSpeed],
    ["call tracking", seedCalls],
    ["whatsapp", seedWhatsApp],
    ["site analytics", seedSite],
    ["offline sales", seedOfflineSales],
    ["short links", seedShortLinks],
    ["competitors", seedCompetitors],
    ["creative tags", seedCreativeTags],
    ["fatigue + suggestions", seedFatigueAndSuggestions],
    ["budget optimizer", seedBudgetOptimizer],
    ["search analytics", seedSearchAnalytics],
    ["mmm", seedMmm],
    ["incrementality", seedIncrementality],
    ["landing page", seedLandingPage],
    ["audiences", seedAudiences],
    ["shopify", seedShopify],
    ["crm", seedCrm],
    ["copilot", seedCopilot],
    ["agent", seedAgent],
  ];
  const only = process.env.DEMO_ONLY?.split(",").map((s) => s.trim());
  const failed: string[] = [];
  for (const [name, fn] of steps) {
    if (only && !only.includes(name)) continue;
    try {
      await fn(ctx);
    } catch (err) {
      failed.push(name);
      console.error(`  ✗ ${name}:`, err);
    }
  }
  return { lines, failed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { prisma } = await import("@ashniva/db");
  console.log("Seeding marketing demo data for Ashniva Retail…");
  const { failed } = await seedMarketingDemo(prisma);
  await prisma.$disconnect();
  if (failed.length) {
    console.error(`Failed: ${failed.join(", ")}`);
    process.exit(1);
  }
  console.log("Done.");
  process.exit(0);
}
