/**
 * Demo data for the agency / client-operations features (docs/FEATURES.md A2, G4, J1–J14) so a tester can click
 * through every screen of the demo org "Ashniva Demo Agency".
 *
 *   . .data/tester/env.sh && cd packages/core && pnpm exec tsx scripts/demo/agency.ts
 *
 * Idempotent: fixed `demo-` ids, upserts and existence checks, so re-running never duplicates. Nothing here
 * sends email / WhatsApp or calls AI or any other outside service (client update texts use the built-in template).
 *
 * Logins it creates (local test values only):
 *   team   priya.sharma@example.com (Admin), rahul.verma@example.com (Manager), sneha.iyer@example.com (Analyst),
 *          arjun.nair@example.com (Manager)  — password Demo@12345
 *   portal client@example.com (Client role, Ashniva Retail) — password Client@12345 — at http://portal.localhost:3300/login
 */
import { pathToFileURL } from "node:url";
import { loadEnv } from "../../src/env";

type Db = typeof import("@ashniva/db").prisma;

const ORG_ID = "cmxczkl3f0001208ogxiuoj74";
const RETAIL = "cmxczkl3k0003208onj8ei2rx";
const URBAN = "cmxczkl3k0004208olnj619b1";
const OWNER_EMAIL = "demo@ashniva.com";
const TEAM_PASSWORD = "Demo@12345";
const CLIENT_EMAIL = "client@example.com";
const CLIENT_PASSWORD = "Client@12345";
export const PORTAL_HOST = "portal.localhost";
/** For a tester on another computer on the same Wi-Fi: map this name to the Mac's IP in their hosts file. */
export const PORTAL_LAN_HOST = "portal.ashniva.test";

const DAY = 86_400_000;

// ───────── small helpers ─────────

/** Deterministic random numbers, so a re-run makes the same rows. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(asDate(s).getTime() + n * DAY));
/** IST wall-clock time on a day, as a Date. */
const ist = (day: string, hh = 11, mm = 0) => new Date(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`);
const monthOf = (day: string) => day.slice(0, 7);
function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export async function seedAgencyDemo(prisma: Db) {
  const core = await import("../../src/index");
  const text = await import("../../src/client-update-text");
  const shared = await import("@ashniva/shared");
  const { contentHash, hashPassword, encryptSecret, sha256, randomToken, writePayTo } = core;

  const org = await prisma.organization.findUnique({ where: { id: ORG_ID } });
  if (!org) throw new Error(`Organization ${ORG_ID} not found — run with the tester env loaded (. .data/tester/env.sh).`);
  const retail = await prisma.workspace.findUniqueOrThrow({ where: { id: RETAIL } });
  const urban = await prisma.workspace.findUniqueOrThrow({ where: { id: URBAN } });
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: OWNER_EMAIL } });

  const now = new Date();
  const today = ymd(new Date(now.getTime() + 5.5 * 3600_000)); // IST day
  const M0 = monthOf(today);
  const M1 = addMonths(M0, -1);
  const M2 = addMonths(M0, -2);
  const M3 = addMonths(M0, -3);
  const counts: Record<string, number | string> = {};

  // ───────── Team, client login, invitation (A2) ─────────
  const teamHash = await hashPassword(TEAM_PASSWORD);
  const people = [
    { key: "priya", email: "priya.sharma@example.com", name: "Priya Sharma", role: "ADMIN" as const, ws: [] as string[], rate: 1200, capacity: 40 },
    { key: "rahul", email: "rahul.verma@example.com", name: "Rahul Verma", role: "MANAGER" as const, ws: [RETAIL, URBAN], rate: 900, capacity: 45 },
    { key: "sneha", email: "sneha.iyer@example.com", name: "Sneha Iyer", role: "ANALYST" as const, ws: [RETAIL], rate: 600, capacity: 40 },
    { key: "arjun", email: "arjun.nair@example.com", name: "Arjun Nair", role: "MANAGER" as const, ws: [URBAN], rate: 850, capacity: 30 },
  ];
  const U: Record<string, { id: string; name: string; membershipId: string }> = {};
  const ownerMs = await prisma.membership.findUniqueOrThrow({ where: { userId_orgId: { userId: owner.id, orgId: ORG_ID } } });
  U.owner = { id: owner.id, name: owner.name, membershipId: ownerMs.id };
  for (const p of people) {
    const user = await prisma.user.upsert({ where: { email: p.email }, create: { email: p.email, name: p.name, passwordHash: teamHash, emailVerifiedAt: new Date() }, update: {} });
    const ms = await prisma.membership.upsert({ where: { userId_orgId: { userId: user.id, orgId: ORG_ID } }, create: { userId: user.id, orgId: ORG_ID, role: p.role }, update: {} });
    for (const w of p.ws) await prisma.membershipWorkspace.upsert({ where: { membershipId_workspaceId: { membershipId: ms.id, workspaceId: w } }, create: { membershipId: ms.id, workspaceId: w }, update: {} });
    U[p.key] = { id: user.id, name: user.name, membershipId: ms.id };
  }
  const clientUser = await prisma.user.upsert({
    where: { email: CLIENT_EMAIL },
    create: { email: CLIENT_EMAIL, name: "Ankit Mehta", passwordHash: await hashPassword(CLIENT_PASSWORD), emailVerifiedAt: new Date() },
    update: {},
  });
  const clientMs = await prisma.membership.upsert({ where: { userId_orgId: { userId: clientUser.id, orgId: ORG_ID } }, create: { userId: clientUser.id, orgId: ORG_ID, role: "CLIENT" }, update: {} });
  await prisma.membershipWorkspace.upsert({ where: { membershipId_workspaceId: { membershipId: clientMs.id, workspaceId: RETAIL } }, create: { membershipId: clientMs.id, workspaceId: RETAIL }, update: {} });
  U.client = { id: clientUser.id, name: clientUser.name, membershipId: clientMs.id };

  // Hourly cost and weekly capacity (J7 profit, J10 workload).
  const rates: [string, number, number][] = [["owner", 1500, 20], ...people.map((p) => [p.key, p.rate, p.capacity] as [string, number, number])];
  for (const [k, rate, cap] of rates) {
    await prisma.memberCostRate.upsert({ where: { membershipId: U[k]!.membershipId }, create: { membershipId: U[k]!.membershipId, orgId: ORG_ID, hourlyCost: rate, updatedById: owner.id }, update: {} });
    await prisma.memberCapacity.upsert({ where: { membershipId: U[k]!.membershipId }, create: { membershipId: U[k]!.membershipId, orgId: ORG_ID, weeklyHours: cap, updatedById: owner.id }, update: {} });
  }
  const rateOf = Object.fromEntries(rates.map(([k, r]) => [k, r]));

  if (!(await prisma.invitation.findFirst({ where: { orgId: ORG_ID, email: "neha.kapoor@example.com" } }))) {
    await prisma.invitation.create({
      data: { orgId: ORG_ID, email: "neha.kapoor@example.com", role: "MANAGER", workspaceIds: [URBAN], tokenHash: sha256(randomToken(24)), invitedById: owner.id, expiresAt: new Date(now.getTime() + 6 * DAY), createdAt: new Date(now.getTime() - DAY) },
    });
  }
  counts.team = `${people.length} members + 1 client user + 1 pending invitation`;

  // ───────── White-label client portal (G4) ─────────
  await prisma.clientPortal.upsert({
    where: { orgId: ORG_ID },
    create: { orgId: ORG_ID, enabled: true, appName: "Ashniva Client Hub", accentColor: "#f59f00", emailSenderName: "Ashniva Demo Agency", supportEmail: "support@ashnivademo.in", supportUrl: "https://ashnivademo.in/help", allowPassword: true, allowMagicLink: true },
    update: { enabled: true },
  });
  for (const hostname of [PORTAL_HOST, PORTAL_LAN_HOST]) {
    await prisma.portalDomain.upsert({
      where: { orgId_hostname: { orgId: ORG_ID, hostname } },
      create: { orgId: ORG_ID, hostname, verificationToken: randomToken(16), verifiedAt: now, lastCheckedAt: now },
      update: { verifiedAt: now },
    });
  }
  for (const [w, widgets] of [
    [RETAIL, ["spend", "leads", "cpl", "leadRoi", "siteSummary", "leadFeedback"]],
    [URBAN, ["spend", "leads", "cpl"]],
  ] as const) {
    await prisma.portalWorkspace.upsert({ where: { workspaceId: w }, create: { workspaceId: w, orgId: ORG_ID, enabled: true, widgets: [...widgets] }, update: { enabled: true } });
  }

  // ───────── Business profiles (J1) ─────────
  const gstin = (first14: string) => first14 + shared.gstinCheckChar(first14);
  const RETAIL_GSTIN = gstin("08AAKCA4821M1Z");
  const URBAN_GSTIN = gstin("27AADCU7316R1Z");
  await prisma.clientBusinessProfile.upsert({
    where: { workspaceId: RETAIL },
    create: { workspaceId: RETAIL, orgId: ORG_ID, businessName: "Ashniva Retail", legalName: "Ashniva Retail Private Limited", website: "https://www.ashnivaretail.in", industry: "Fashion & ethnic wear (D2C + 6 stores)", city: "Jaipur", country: "IN", timezone: "Asia/Kolkata", currency: "INR", gstin: RETAIL_GSTIN, billingAddress: "B-14, Malviya Industrial Area, Jaipur, Rajasthan 302017", billingEmail: "accounts@ashnivaretail.in" },
    update: {},
  });
  await prisma.clientBusinessProfile.upsert({
    where: { workspaceId: URBAN },
    create: { workspaceId: URBAN, orgId: ORG_ID, businessName: "Urban Threads", legalName: "Urban Threads Apparel Private Limited", website: "https://www.urbanthreads.co.in", industry: "Streetwear D2C", city: "Mumbai", country: "IN", timezone: "Asia/Kolkata", currency: "INR", gstin: URBAN_GSTIN, billingAddress: "Unit 402, Kamala Mills Compound, Lower Parel, Mumbai 400013", billingEmail: "finance@urbanthreads.co.in" },
    update: {},
  });

  // ───────── Client billing (J7) ─────────
  await prisma.agencyBillingProfile.upsert({
    where: { orgId: ORG_ID },
    create: {
      orgId: ORG_ID,
      legalName: "Ashniva Demo Agency LLP",
      gstin: "27AAPFU0939F1ZV",
      pan: "AAPFU0939F",
      addressLine1: "701, Lotus Corporate Park, Western Express Highway",
      addressLine2: "Goregaon East",
      city: "Mumbai",
      postalCode: "400063",
      stateCode: "27",
      email: "billing@ashnivademo.in",
      phone: "+91 22 4012 3456",
      invoicePrefix: "INV",
      creditNotePrefix: "CN",
      notes: "Thank you for your business! Please quote the invoice number with your payment.",
      terms: "Payment due within 15 days. Interest at 18% p.a. may apply to overdue amounts. Subject to Mumbai jurisdiction.",
      payToEnc: writePayTo({ upiId: "ashnivademo@okhdfcbank", bank: { accountName: "Ashniva Demo Agency LLP", accountNumber: "50200012345678", ifsc: "HDFC0001234", bankName: "HDFC Bank", branch: "Goregaon East, Mumbai", swift: null } }),
    },
    update: {},
  });
  await prisma.clientBillingProfile.upsert({
    where: { workspaceId: RETAIL },
    create: { workspaceId: RETAIL, orgId: ORG_ID, legalName: "Ashniva Retail Private Limited", gstin: RETAIL_GSTIN, addressLine1: "B-14, Malviya Industrial Area", city: "Jaipur", postalCode: "302017", stateCode: "08", taxMode: "GST", paymentTermsDays: 15, billingEmails: ["accounts@ashnivaretail.in", "ankit.mehta@ashnivaretail.in"], contactName: "Ankit Mehta", contactPhone: "+91 98290 41122", autoDraft: true, draftDay: 2, showInPortal: true },
    update: {},
  });
  await prisma.clientBillingProfile.upsert({
    where: { workspaceId: URBAN },
    create: { workspaceId: URBAN, orgId: ORG_ID, legalName: "Urban Threads Apparel Private Limited", gstin: URBAN_GSTIN, addressLine1: "Unit 402, Kamala Mills Compound", addressLine2: "Lower Parel", city: "Mumbai", postalCode: "400013", stateCode: "27", taxMode: "GST", paymentTermsDays: 30, billingEmails: ["finance@urbanthreads.co.in"], contactName: "Kavya Reddy", contactPhone: "+91 99200 55310", autoDraft: true, draftDay: 3, showInPortal: true },
    update: {},
  });
  const feeStart = asDate(`${M3}-01`);
  const fees = [
    { id: "demo-fee-retail-retainer", workspaceId: RETAIL, kind: "RETAINER" as const, label: "Monthly retainer – performance marketing", amount: 45000, position: 0 },
    { id: "demo-fee-retail-spend", workspaceId: RETAIL, kind: "SPEND_PERCENT" as const, label: "Media management fee (8% of ad spend)", percent: 8, minAmount: 10000, maxAmount: 60000, position: 1 },
    { id: "demo-fee-retail-perf", workspaceId: RETAIL, kind: "PERFORMANCE" as const, label: "Qualified lead bonus", amount: 250, unit: "QUALIFIED_LEAD", position: 2 },
    { id: "demo-fee-retail-shoot", workspaceId: RETAIL, kind: "ONE_TIME" as const, label: "Diwali creative shoot (12 reels + 20 statics)", amount: 35000, position: 3, startDate: asDate(`${M2}-05`) },
    { id: "demo-fee-urban-retainer", workspaceId: URBAN, kind: "RETAINER" as const, label: "Monthly retainer – Meta & Google", amount: 30000, position: 0, startDate: asDate(`${M0}-01`) },
    { id: "demo-fee-urban-setup", workspaceId: URBAN, kind: "ONE_TIME" as const, label: "Account setup & tracking audit", amount: 15000, position: 1, startDate: asDate(`${M0}-01`) },
  ];
  for (const f of fees) {
    const { id, ...data } = f;
    await prisma.clientFee.upsert({ where: { id }, create: { id, startDate: feeStart, ...data }, update: {} });
  }

  if ((await prisma.invoice.count({ where: { workspaceId: { in: [RETAIL, URBAN] } } })) === 0) {
    const issueOn = (month: string) => `${addMonths(month, 1)}-02`;
    // Retail: M-3 paid, M-2 overdue (+ credit note), M-1 partly paid, M0 draft.
    const sep = await core.createDraftInvoice({ workspaceId: RETAIL, month: M3, userId: owner.id, auto: true });
    await core.issueInvoice(sep.id, { userId: owner.id, issueDate: issueOn(M3) });
    const oct = await core.createDraftInvoice({ workspaceId: RETAIL, month: M2, userId: owner.id, auto: true });
    await core.issueInvoice(oct.id, { userId: owner.id, issueDate: issueOn(M2) });
    const nov = await core.createDraftInvoice({ workspaceId: RETAIL, month: M1, userId: owner.id, auto: true });
    await core.issueInvoice(nov.id, { userId: owner.id, issueDate: issueOn(M1) });
    const dec = await core.createDraftInvoice({ workspaceId: RETAIL, month: M0, userId: owner.id, auto: true });
    await prisma.invoice.update({ where: { id: dec.id }, data: { notes: "Draft – spend fee will be rebuilt after month-end sync." } });

    const sepRow = await prisma.invoice.findUniqueOrThrow({ where: { id: sep.id } });
    const sepTds = Math.round(Number(sepRow.taxableValue) * 0.02);
    await prisma.invoicePayment.create({ data: { invoiceId: sep.id, orgId: ORG_ID, amount: Number(sepRow.total) - sepTds, tdsAmount: sepTds, paidOn: asDate(addDays(issueOn(M3), 12)), mode: "BANK_TRANSFER", reference: "UTR HDFCN52026101512345", note: "NEFT from Ashniva Retail, TDS 2% u/s 194C", createdById: owner.id } });
    await core.refreshInvoiceStatus(sep.id);

    await core.createCreditNote(oct.id, { reason: "Goodwill discount: festive creatives delivered 4 days late", issueDate: addDays(issueOn(M2), 20), lines: [{ kind: "CUSTOM", feeId: null, description: "Discount on Diwali creative shoot", sacCode: "998361", quantity: 1, unitPrice: 5000, taxable: true, note: null }] }, owner.id);
    await prisma.invoice.update({ where: { id: oct.id }, data: { remindersSent: [-3, 0, 3, 7, 15], lastReminderAt: ist(addDays(issueOn(M2), 30), 10) } });

    await prisma.invoicePayment.create({ data: { invoiceId: nov.id, orgId: ORG_ID, amount: 100000, tdsAmount: 0, paidOn: asDate(addDays(issueOn(M1), 6)), mode: "UPI", reference: "UPI 634829104455", note: "Part payment, balance after month-end close", createdById: U.priya!.id } });
    await core.refreshInvoiceStatus(nov.id);

  }
  counts.invoices = await prisma.invoice.count({ where: { workspaceId: { in: [RETAIL, URBAN] } } });

  const costs = [
    { id: "demo-cost-retail-tools", workspaceId: RETAIL, category: "TOOL", description: "Canva Pro + Semrush (share)", amount: 4500, month: M3, recurring: true },
    { id: "demo-cost-retail-editor", workspaceId: RETAIL, category: "FREELANCER", description: "Freelance video editor – Diwali reels", amount: 18000, month: M2, recurring: false },
    { id: "demo-cost-retail-forex", workspaceId: RETAIL, category: "PLATFORM_FEE", description: "Card forex markup on Meta payments", amount: 2300, month: M1, recurring: false },
    { id: "demo-cost-retail-photo", workspaceId: RETAIL, category: "OTHER", description: "Studio rental – winter catalogue shoot", amount: 9500, month: M0, recurring: false },
    { id: "demo-cost-urban-tools", workspaceId: URBAN, category: "TOOL", description: "Later.com scheduling (share)", amount: 2500, month: M0, recurring: true },
  ];
  for (const c of costs) {
    const { id, ...data } = c;
    await prisma.clientCost.upsert({ where: { id }, create: { id, orgId: ORG_ID, createdById: owner.id, createdAt: ist(`${c.month}-03`), ...data }, update: {} });
  }

  // Time log: weekdays of the last 60 days.
  const notes = ["Meta campaign optimisation", "Google Ads search terms review", "Weekly report + client call", "Creative brief and feedback", "Audience research", "Landing page QA", "Budget pacing check", "Lead quality review with sales", "Ad copy variants", "Account audit"];
  const timeRows: import("@ashniva/db").Prisma.TimeEntryCreateManyInput[] = [];
  for (const [ws, team, seed, days] of [
    [RETAIL, ["owner", "priya", "rahul", "sneha"], 11, 60],
    [URBAN, ["owner", "rahul", "arjun"], 29, 9], // new client: onboarding started ~a week ago
  ] as const) {
    const r = rng(seed);
    for (let d = days; d >= 1; d--) {
      const day = addDays(today, -d);
      const dow = asDate(day).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      team.forEach((k, i) => {
        const p = k === "owner" ? 0.2 : 0.5;
        if (r() > p) return;
        const hours = Math.round((0.5 + r() * (k === "owner" ? 1 : 1.5)) * 2) / 2;
        timeRows.push({ id: `demo-te-${ws === RETAIL ? "r" : "u"}-${day}-${i}`, orgId: ORG_ID, workspaceId: ws, userId: U[k]!.id, userName: U[k]!.name, date: asDate(day), hours, hourlyCost: rateOf[k]!, note: notes[Math.floor(r() * notes.length)]!, createdById: U[k]!.id, createdAt: ist(day, 18, 30) });
      });
    }
  }
  await prisma.timeEntry.createMany({ data: timeRows, skipDuplicates: true });
  counts.timeEntries = timeRows.length;

  // ───────── Media plan (J9) + goals (J2) ─────────
  const accounts = await prisma.adAccount.findMany({ where: { workspaceId: RETAIL }, select: { id: true, platform: true } });
  const spendBy = async (from: string, to: string) => {
    const rows = await prisma.metricDaily.groupBy({ by: ["platform"], where: { adAccountId: { in: accounts.map((a) => a.id) }, level: "CAMPAIGN", date: { gte: asDate(from), lte: asDate(to) } }, _sum: { spend: true } });
    return Object.fromEntries(rows.map((r) => [r.platform, Number(r._sum.spend ?? 0)])) as Record<string, number>;
  };
  const last30 = await spendBy(addDays(today, -30), addDays(today, -1));
  const monthly = (p: string, factor: number) => Math.max(25000, Math.round(((last30[p] ?? 0) * factor) / 5000) * 5000);
  const planLines = (factorFor: Record<string, number>, month: string) =>
    [
      { id: "meta", platform: "META", label: "Meta – Festive prospecting & retargeting", objective: "SALES", cplOrRoas: { plannedRoas: 3.8 } },
      { id: "google", platform: "GOOGLE", label: "Google – Search, PMax & YouTube", objective: "SALES", cplOrRoas: { plannedRoas: 4.5 } },
      { id: "bing", platform: "MICROSOFT", label: "Microsoft Ads – Brand search", objective: "TRAFFIC", cplOrRoas: {} },
      { id: "linkedin", platform: "LINKEDIN", label: "LinkedIn – Corporate gifting leads", objective: "LEADS", cplOrRoas: { plannedCpl: 650 } },
    ].map((l) =>
      shared.normalizeLine(
        shared.mediaPlanLineSchema.parse({
          id: l.id,
          platform: l.platform,
          label: l.label,
          objective: l.objective,
          campaignIds: [],
          budget: monthly(l.platform, factorFor[l.platform] ?? 1),
          plannedLeads: null,
          plannedCpl: null,
          plannedRevenue: null,
          plannedRoas: null,
          ...l.cplOrRoas,
          flightStart: `${month}-01`,
          flightEnd: shared.monthBounds(month).end,
          notes: l.platform === "META" ? "Shift 15% to Advantage+ after Diwali" : null,
        }),
      ),
    );
  const decV1 = planLines({ META: 1.0, GOOGLE: 1.0, MICROSOFT: 1.0, LINKEDIN: 1.0 }, M0);
  const decV2 = planLines({ META: 1.05, GOOGLE: 0.8, MICROSOFT: 1.0, LINKEDIN: 1.4 }, M0);
  const novLines = planLines({ META: 1.1, GOOGLE: 0.95, MICROSOFT: 1.0, LINKEDIN: 1.2 }, M1);
  const total = (lines: { budget: number }[]) => lines.reduce((s, l) => s + l.budget, 0);

  const decPlanId = "demo-mp-retail-dec";
  const mpApprovalId = "demo-appr-r5";
  if (!(await prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId: RETAIL, month: M0 } } }))) {
    await prisma.mediaPlan.create({
      data: {
        id: decPlanId, orgId: ORG_ID, workspaceId: RETAIL, month: M0, version: 2, lines: decV2 as never, notes: "Wedding season + winter collection. Google trimmed after PMax over-delivered in Nov; LinkedIn pushed for corporate gifting.",
        sharedAt: ist(`${M0}-03`, 12), approvalId: mpApprovalId, alertsEnabled: true, alertThreshold: 15, updatedById: U.rahul!.id, createdAt: ist(`${M1}-28`, 16),
        versions: { create: [
          { id: "demo-mpv-retail-dec-1", version: 1, lines: decV1 as never, notes: "First draft for client review", createdById: U.rahul!.id, createdAt: ist(`${M1}-28`, 16) },
          { id: "demo-mpv-retail-dec-2", version: 2, lines: decV2 as never, notes: "Moved budget from Google to LinkedIn as discussed on call", createdById: U.rahul!.id, createdAt: ist(`${M0}-02`, 15) },
        ] },
      },
    });
  }
  if (!(await prisma.mediaPlan.findUnique({ where: { workspaceId_month: { workspaceId: RETAIL, month: M1 } } }))) {
    await prisma.mediaPlan.create({
      data: { id: "demo-mp-retail-nov", orgId: ORG_ID, workspaceId: RETAIL, month: M1, version: 1, lines: novLines as never, notes: "Diwali peak month", sharedAt: ist(`${M2}-30`, 12), alertsEnabled: true, alertThreshold: 15, updatedById: U.rahul!.id, createdAt: ist(`${M2}-27`, 16), versions: { create: [{ id: "demo-mpv-retail-nov-1", version: 1, lines: novLines as never, notes: "Diwali peak month", createdById: U.rahul!.id, createdAt: ist(`${M2}-27`, 16) }] } },
    });
  }
  const leads30 = await prisma.lead.count({ where: { workspaceId: RETAIL, isPartial: false, createdTime: { gte: new Date(now.getTime() - 30 * DAY) } } });
  for (const [ws, month, spend, leadsGoal, roas] of [
    [RETAIL, M0, total(decV2), Math.max(100, Math.round(leads30 * 1.1)), 3.8],
    [RETAIL, M1, total(novLines), Math.max(100, Math.round(leads30 * 1.05)), 3.5],
    [URBAN, M0, 300000, 450, 3],
  ] as const) {
    await prisma.workspaceGoal.upsert({
      where: { workspaceId_month: { workspaceId: ws, month } },
      create: { orgId: ORG_ID, workspaceId: ws, month, spend, leads: leadsGoal, cpl: Math.round(spend / leadsGoal), roas, revenue: Math.round(spend * roas), updatedById: U.rahul!.id },
      update: {},
    });
  }

  // ───────── Approvals (J3) ─────────
  const creative = await prisma.creative.findFirst({ where: { workspaceId: RETAIL, type: "IMAGE" }, orderBy: { createdAt: "asc" } });
  const media = creative ? [{ id: creative.id, url: creative.url, type: "IMAGE" as const, width: creative.width, height: creative.height, name: "Diwali carousel – card 1" }] : [];
  const copyA = [
    { headline: "Shaadi season, sorted.", primaryText: "Lehengas, sherwanis and sarees from ₹4,999. Free alterations at all Jaipur stores.", description: "Wedding collection 2026", cta: "SHOP_NOW", url: "https://www.ashnivaretail.in/wedding" },
    { headline: "Dulhan ki pehli pasand", primaryText: "Handcrafted bridal lehengas, made in Jaipur. Book a free styling session.", description: "Book a styling session", cta: "BOOK_NOW", url: "https://www.ashnivaretail.in/bridal" },
    { headline: "Look royal. Pay less.", primaryText: "Up to 30% off on festive sherwanis this weekend only.", description: "Weekend offer", cta: "SHOP_NOW", url: "https://www.ashnivaretail.in/men" },
  ];
  const winterV1 = [{ headline: "Winter is here", primaryText: "New winter collection – shawls, jackets and kurtas.", description: "", cta: "SHOP_NOW", url: "https://www.ashnivaretail.in/winter" }];
  const winterV2 = [{ headline: "Pashmina season is here", primaryText: "Handwoven pashmina shawls and Nehru jackets – new winter collection, free shipping across India.", description: "Winter collection", cta: "SHOP_NOW", url: "https://www.ashnivaretail.in/winter" }];
  const pmax = await prisma.campaign.findFirst({ where: { adAccount: { workspaceId: RETAIL }, name: { contains: "Performance Max" } }, select: { name: true } });
  type ApprovalSeed = {
    id: string; ws: string; kind: string; title: string; status: string; dueAt: Date | null; sentBy: string; createdAt: Date; decidedBy?: string; decidedAt?: Date;
    versions: { snapshot: Record<string, unknown>; note: string | null; changes?: unknown; createdAt: Date }[];
    comments: { id: string; version: number; author: string; fromClient: boolean; body: string; decision?: string; parent?: string; at: Date; pin?: boolean }[];
  };
  const approvals: ApprovalSeed[] = [
    {
      id: "demo-appr-r1", ws: RETAIL, kind: "CREATIVE", title: "Diwali sale – carousel visuals", status: "PENDING", dueAt: ist(addDays(today, 2), 18), sentBy: "sneha", createdAt: ist(addDays(today, -1), 15),
      versions: [{ snapshot: { kind: "CREATIVE", note: "Final carousel for the Diwali weekend sale. Please check prices and the logo placement.", media }, note: "Final carousel for the Diwali weekend sale. Please check prices and the logo placement.", createdAt: ist(addDays(today, -1), 15) }],
      comments: [{ id: "demo-apc-r1-1", version: 1, author: "client", fromClient: true, body: "Looks good overall. Can the ₹ price be a little bigger on this card?", at: ist(today, 10, 20), pin: true }],
    },
    {
      id: "demo-appr-r2", ws: RETAIL, kind: "AD_COPY", title: "Wedding season ad copy – 3 variants", status: "CHANGES_REQUESTED", dueAt: ist(addDays(today, -3), 18), sentBy: "rahul", createdAt: ist(addDays(today, -6), 12), decidedBy: "client", decidedAt: ist(addDays(today, -4), 17),
      versions: [{ snapshot: { kind: "AD_COPY", note: "Three angles for the wedding collection – price, bridal, men's offer.", copy: copyA, media: [] }, note: "Three angles for the wedding collection – price, bridal, men's offer.", createdAt: ist(addDays(today, -6), 12) }],
      comments: [
        { id: "demo-apc-r2-1", version: 1, author: "client", fromClient: true, body: "Variant 3: we can't do 30% this weekend, max is 20%. Also please mention free alterations in variant 2.", decision: "CHANGES_REQUESTED", at: ist(addDays(today, -4), 17) },
        { id: "demo-apc-r2-2", version: 1, author: "rahul", fromClient: false, body: "Noted Ankit ji, will send a revised version by tomorrow.", parent: "demo-apc-r2-1", at: ist(addDays(today, -4), 18) },
      ],
    },
    {
      id: "demo-appr-r3", ws: RETAIL, kind: "AD_COPY", title: "Winter collection headlines", status: "APPROVED", dueAt: ist(addDays(today, -12), 18), sentBy: "sneha", createdAt: ist(addDays(today, -16), 11), decidedBy: "client", decidedAt: ist(addDays(today, -13), 16),
      versions: [
        { snapshot: { kind: "AD_COPY", note: "Headline for the winter launch.", copy: winterV1, media: [] }, note: "Headline for the winter launch.", createdAt: ist(addDays(today, -16), 11) },
        { snapshot: { kind: "AD_COPY", note: "Changed the headline as asked – now leads with pashmina.", copy: winterV2, media: [] }, note: "Changed the headline as asked – now leads with pashmina.", changes: [{ field: "Copy 1 › Headline", from: "Winter is here", to: "Pashmina season is here" }, { field: "Copy 1 › Text", from: winterV1[0]!.primaryText, to: winterV2[0]!.primaryText }], createdAt: ist(addDays(today, -14), 15) },
      ],
      comments: [
        { id: "demo-apc-r3-1", version: 1, author: "client", fromClient: true, body: "Too generic. Our hero product this winter is pashmina – lead with that.", decision: "CHANGES_REQUESTED", at: ist(addDays(today, -15), 13) },
        { id: "demo-apc-r3-2", version: 2, author: "client", fromClient: true, body: "Perfect, go ahead.", decision: "APPROVED", at: ist(addDays(today, -13), 16) },
      ],
    },
    {
      id: "demo-appr-r4", ws: RETAIL, kind: "BUDGET", title: `Increase ${pmax?.name ?? "Performance Max"} budget to ₹12,000/day`, status: "PENDING", dueAt: ist(addDays(today, -1), 12), sentBy: "rahul", createdAt: ist(addDays(today, -3), 10),
      versions: [{ snapshot: { kind: "BUDGET", note: "ROAS has been above 5 for 10 days; we suggest scaling before the wedding weekend.", budget: { campaignName: pmax?.name ?? "Performance Max – All Products", platform: "GOOGLE", currency: "INR", changes: [{ campaignName: pmax?.name ?? "Performance Max – All Products", action: "Increase daily budget", from: 8000, to: 12000 }] } }, note: "ROAS has been above 5 for 10 days; we suggest scaling before the wedding weekend.", createdAt: ist(addDays(today, -3), 10) }],
      comments: [],
    },
    {
      id: mpApprovalId, ws: RETAIL, kind: "MEDIA_PLAN", title: `Media plan – ${monthName(M0)}`, status: "APPROVED", dueAt: ist(`${M0}-04`, 18), sentBy: "rahul", createdAt: ist(`${M0}-02`, 15), decidedBy: "client", decidedAt: ist(`${M0}-03`, 11),
      versions: [{ snapshot: { kind: "MEDIA_PLAN", note: "December plan with the LinkedIn push we discussed.", mediaPlan: { planId: decPlanId, month: M0, currency: "INR", version: 2, notes: "Wedding season + winter collection.", lines: decV2.map((l) => ({ label: l.label, platform: l.platform, objective: l.objective, budget: l.budget, plannedLeads: l.plannedLeads, plannedCpl: l.plannedCpl, plannedRoas: l.plannedRoas, flight: `${l.flightStart} – ${l.flightEnd}` })), totals: { budget: total(decV2), plannedLeads: null, plannedCpl: null, plannedRoas: null } } }, note: "December plan with the LinkedIn push we discussed.", createdAt: ist(`${M0}-02`, 15) }],
      comments: [{ id: "demo-apc-r5-1", version: 1, author: "client", fromClient: true, body: "Approved. Keep an eye on LinkedIn CPL please.", decision: "APPROVED", at: ist(`${M0}-03`, 11) }],
    },
    {
      id: "demo-appr-u1", ws: URBAN, kind: "AD_COPY", title: "Drop 07 – launch teaser copy", status: "PENDING", dueAt: ist(addDays(today, 3), 18), sentBy: "arjun", createdAt: ist(addDays(today, -1), 17),
      versions: [{ snapshot: { kind: "AD_COPY", note: "Teaser for the Drop 07 launch on Friday.", copy: [{ headline: "Drop 07 lands Friday.", primaryText: "Oversized tees, cargo joggers and the jacket everyone asked for. Set a reminder.", description: "Urban Threads Drop 07", cta: "LEARN_MORE", url: "https://www.urbanthreads.co.in/drop-07" }], media: [] }, note: "Teaser for the Drop 07 launch on Friday.", createdAt: ist(addDays(today, -1), 17) }],
      comments: [],
    },
  ];
  for (const a of approvals) {
    if (await prisma.clientApproval.findUnique({ where: { id: a.id } })) continue;
    const latest = a.versions.length;
    await prisma.clientApproval.create({
      data: {
        id: a.id, orgId: ORG_ID, workspaceId: a.ws, kind: a.kind, title: a.title, status: a.status, version: latest, dueAt: a.dueAt, sentById: U[a.sentBy]!.id,
        decidedById: a.decidedBy ? U[a.decidedBy]!.id : null, decidedAt: a.decidedAt ?? null, createdAt: a.createdAt, updatedAt: a.decidedAt ?? a.comments.at(-1)?.at ?? a.versions.at(-1)!.createdAt,
        versions: { create: a.versions.map((v, i) => ({ id: `${a.id}-v${i + 1}`, version: i + 1, snapshot: v.snapshot as never, contentHash: contentHash(v.snapshot), note: v.note, changes: (v.changes ?? undefined) as never, createdById: U[a.sentBy]!.id, createdAt: v.createdAt })) },
        comments: { create: a.comments.map((c) => ({ id: c.id, version: c.version, parentId: c.parent ?? null, authorId: U[c.author]!.id, authorName: U[c.author]!.name, fromClient: c.fromClient, body: c.body, decision: c.decision ?? null, pinMediaId: c.pin && media[0] ? media[0].id : null, pinX: c.pin && media[0] ? 0.72 : null, pinY: c.pin && media[0] ? 0.81 : null, createdAt: c.at })) },
      },
    });
  }
  counts.approvals = approvals.length;

  // ───────── Tasks and client requests (J5) ─────────
  type TaskSeed = { id: string; ws: string; title: string; description?: string; status: string; priority: string; due: number | null; assignee: string | null; createdBy: string; requestedBy?: string; clientVisible?: boolean; approvalId?: string; createdDaysAgo: number; comments?: { author: string; body: string; fromClient?: boolean; internal?: boolean; hoursAgo: number }[] };
  const tasks: TaskSeed[] = [
    { id: "demo-task-r01", ws: RETAIL, title: "Revise wedding season ad copy (variant 2 & 3)", description: "Client asked: max 20% off, mention free alterations.", status: "IN_PROGRESS", priority: "HIGH", due: 1, assignee: "sneha", createdBy: "rahul", approvalId: "demo-appr-r2", createdDaysAgo: 4, comments: [{ author: "sneha", body: "Drafted v2, sharing with Rahul for a check before sending.", hoursAgo: 5 }] },
    { id: "demo-task-r02", ws: RETAIL, title: "Add Jaipur store pin codes to local campaign", description: "Client wants ads only within 15 km of the 6 stores.", status: "TODO", priority: "NORMAL", due: 3, assignee: "rahul", createdBy: "client", requestedBy: "client", clientVisible: true, createdDaysAgo: 2, comments: [{ author: "client", body: "Pin codes list attached in email. Please start from Monday.", fromClient: true, internal: false, hoursAgo: 40 }, { author: "rahul", body: "Got it, we'll set it up by Monday.", internal: false, hoursAgo: 30 }] },
    { id: "demo-task-r03", ws: RETAIL, title: "Need a report of Diwali sale leads by store", status: "WAITING_CLIENT", priority: "NORMAL", due: -2, assignee: "sneha", createdBy: "client", requestedBy: "client", clientVisible: true, createdDaysAgo: 9, comments: [{ author: "sneha", body: "Could you share which store each phone number belongs to? We need the store mapping sheet.", internal: false, hoursAgo: 150 }] },
    { id: "demo-task-r04", ws: RETAIL, title: "Pause Snapchat – CPL too high", status: "DONE", priority: "HIGH", due: -10, assignee: "rahul", createdBy: "client", requestedBy: "client", clientVisible: true, createdDaysAgo: 14, comments: [{ author: "rahul", body: "Paused on the 1st. Budget moved to Meta retargeting.", internal: false, hoursAgo: 240 }] },
    { id: "demo-task-r05", ws: RETAIL, title: "Set up GA4 purchase event with value", status: "IN_PROGRESS", priority: "URGENT", due: -3, assignee: "priya", createdBy: "owner", createdDaysAgo: 12, comments: [{ author: "priya", body: "Waiting on their Shopify developer for the checkout script.", hoursAgo: 72 }] },
    { id: "demo-task-r06", ws: RETAIL, title: "Winter collection – 10 static creatives", status: "TODO", priority: "NORMAL", due: 6, assignee: "sneha", createdBy: "rahul", createdDaysAgo: 3 },
    { id: "demo-task-r07", ws: RETAIL, title: "Monthly performance review deck – November", status: "DONE", priority: "NORMAL", due: -6, assignee: "rahul", createdBy: "owner", createdDaysAgo: 15 },
    { id: "demo-task-r08", ws: RETAIL, title: "Negative keyword cleanup – Search Generic", status: "TODO", priority: "LOW", due: -5, assignee: "sneha", createdBy: "rahul", createdDaysAgo: 18 },
    { id: "demo-task-r09", ws: RETAIL, title: "Approve PMax budget increase before wedding weekend", status: "WAITING_CLIENT", priority: "HIGH", due: 0, assignee: "rahul", createdBy: "rahul", clientVisible: true, approvalId: "demo-appr-r4", createdDaysAgo: 3 },
    { id: "demo-task-r10", ws: RETAIL, title: "Follow up on overdue October invoice", description: "Invoice overdue, call Ankit (accounts) and share UPI details again.", status: "TODO", priority: "HIGH", due: -1, assignee: "owner", createdBy: "priya", createdDaysAgo: 6 },
    { id: "demo-task-r11", ws: RETAIL, title: "Low feedback score 6/10 from Ritu Agarwal", description: "“Results are fine but reports come late and we have to chase for updates.”\n\nCall the client to understand what went wrong and agree on a fix.", status: "DONE", priority: "HIGH", due: -38, assignee: "rahul", createdBy: "owner", createdDaysAgo: 40, comments: [{ author: "rahul", body: "Spoke to Ritu. Agreed: weekly update every Monday 9 am + monthly deck. Turned on client updates.", hoursAgo: 900 }] },
    { id: "demo-task-r12", ws: RETAIL, title: "Can we run ads for the new Udaipur store?", status: "TODO", priority: "NORMAL", due: null, assignee: null, createdBy: "client", requestedBy: "client", clientVisible: true, createdDaysAgo: 1 },
    { id: "demo-task-u01", ws: URBAN, title: "Drop 07 launch – campaign setup", status: "IN_PROGRESS", priority: "HIGH", due: 2, assignee: "arjun", createdBy: "arjun", createdDaysAgo: 4 },
    { id: "demo-task-u02", ws: URBAN, title: "Share Meta ad account access", status: "WAITING_CLIENT", priority: "URGENT", due: -2, assignee: "arjun", createdBy: "rahul", clientVisible: true, createdDaysAgo: 7, comments: [{ author: "arjun", body: "Still waiting for the partner request to be accepted in Business Manager.", internal: false, hoursAgo: 50 }] },
    { id: "demo-task-u03", ws: URBAN, title: "Competitor creative teardown (Bewakoof, Souled Store)", status: "TODO", priority: "NORMAL", due: 5, assignee: "owner", createdBy: "rahul", createdDaysAgo: 2 },
    { id: "demo-task-u04", ws: URBAN, title: "Install website tracking code", status: "TODO", priority: "HIGH", due: -4, assignee: "arjun", createdBy: "arjun", createdDaysAgo: 8 },
    { id: "demo-task-u05", ws: URBAN, title: "Kick-off call notes and goals", status: "DONE", priority: "NORMAL", due: -6, assignee: "owner", createdBy: "rahul", createdDaysAgo: 9 },
  ];
  for (const t of tasks) {
    if (await prisma.workTask.findUnique({ where: { id: t.id } })) continue;
    const createdAt = new Date(now.getTime() - t.createdDaysAgo * DAY);
    const dueAt = t.due === null ? null : ist(addDays(today, t.due), 18);
    await prisma.workTask.create({
      data: {
        id: t.id, orgId: ORG_ID, workspaceId: t.ws, title: t.title, description: t.description ?? null, status: t.status, priority: t.priority, dueAt,
        assigneeId: t.assignee ? U[t.assignee]!.id : null, createdById: U[t.createdBy]!.id, requestedById: t.requestedBy ? U[t.requestedBy]!.id : null, clientVisible: t.clientVisible ?? false,
        approvalId: t.approvalId ?? null, completedAt: t.status === "DONE" ? (dueAt ?? createdAt) : null, createdAt,
        comments: { create: (t.comments ?? []).map((c, i) => ({ id: `${t.id}-c${i + 1}`, authorId: U[c.author]!.id, authorName: U[c.author]!.name, fromClient: c.fromClient ?? false, internal: c.internal ?? true, body: c.body, createdAt: new Date(now.getTime() - c.hoursAgo * 3600_000) })) },
      },
    });
  }
  counts.tasks = tasks.length;

  // ───────── Playbooks (J8) ─────────
  const ruleRoas = { scope: { platforms: [], campaignIds: [], minSpend: 2000 }, conditionLogic: "ALL", conditions: [{ metric: "roas", operator: "lt", value: 1.5 }], actions: [{ type: "PAUSE" }, { type: "NOTIFY", email: true }], lookbackDays: 3, frequency: "DAILY", cooldownHours: 24, requireApproval: true };
  const ruleCpa = { scope: { platforms: ["META"], campaignIds: [], minSpend: 1000 }, conditionLogic: "ALL", conditions: [{ metric: "cpa", operator: "gt", value: 800 }], actions: [{ type: "NOTIFY", email: false }], lookbackDays: 7, frequency: "DAILY", cooldownHours: 48, requireApproval: false };
  const ruleScale = { scope: { platforms: ["GOOGLE"], campaignIds: [], minSpend: 3000 }, conditionLogic: "ALL", conditions: [{ metric: "roas", operator: "gt", value: 4 }], actions: [{ type: "NOTIFY", email: true }], lookbackDays: 7, frequency: "DAILY", cooldownHours: 72, requireApproval: true };
  const baseContent = {
    rules: [{ key: "r1", name: "Pause {{client_name}} campaigns with ROAS below 1.5", rule: ruleRoas }, { key: "r2", name: "Alert when Meta CPA crosses ₹800", rule: ruleCpa }],
    alerts: { anomalyEnabled: true, anomalySpikeRatio: 2, anomalyDeadDays: 2, digestDaily: false, digestWeekly: true },
    onboarding: { name: "Standard D2C onboarding", requiredSteps: ["business", "goals", "brand", "competitors", "ad_access", "tracking", "terms"], platforms: ["META", "GOOGLE"] },
    clientUpdates: { frequency: "weekly", dayOfWeek: 1, dayOfMonth: 1, hour: 9, minute: 0, language: "hinglish", reviewMode: "review", channels: ["email"], milestones: ["campaign_live", "goal_reached"] },
  };
  const playbooks = [
    {
      id: "demo-pb-festive", name: "Retail festive sale – Meta + Google", description: "What worked for Ashniva Retail's Diwali: ROAS guard rails, CPA alerts, weekly Hinglish updates and the standard onboarding.", by: "rahul", created: -35,
      versions: [
        { content: baseContent, variables: [{ key: "festival", label: "Festival / sale name", type: "text", required: true, defaultValue: "Diwali", help: "Used in rule names and ad text." }], note: "Saved from Ashniva Retail", at: -35 },
        { content: { ...baseContent, rules: [...baseContent.rules, { key: "r3", name: "Flag Google campaigns ready to scale (ROAS > 4)", rule: ruleScale }] }, variables: [{ key: "festival", label: "Festival / sale name", type: "text", required: true, defaultValue: "Diwali", help: "Used in rule names and ad text." }, { key: "offer", label: "Headline offer", type: "text", required: false, defaultValue: "Flat 20% off", help: null }], note: "Added the scale-up rule after the Diwali review", at: -12 },
      ],
    },
    {
      id: "demo-pb-leadgen", name: "D2C lead gen starter", description: "Lean setup for new lead-gen clients in {{city}}: one ROAS guard rail, weekly summary, standard onboarding.", by: "priya", created: -20,
      versions: [{ content: { rules: [baseContent.rules[0]!], alerts: baseContent.alerts, onboarding: baseContent.onboarding, clientUpdates: { ...baseContent.clientUpdates, language: "en", milestones: ["goal_reached"] } }, variables: [], note: null, at: -20 }],
    },
  ];
  for (const pb of playbooks) {
    if (await prisma.playbook.findUnique({ where: { id: pb.id } })) continue;
    await prisma.playbook.create({
      data: {
        id: pb.id, orgId: ORG_ID, name: pb.name, description: pb.description, latestVersion: pb.versions.length, createdById: U[pb.by]!.id, createdAt: new Date(now.getTime() + pb.created * DAY),
        versions: { create: pb.versions.map((v, i) => ({ id: `${pb.id}-v${i + 1}`, version: i + 1, content: shared.playbookContentSchema.parse(v.content) as never, variables: v.variables.map((x) => shared.playbookVariableSchema.parse(x)) as never, note: v.note, sourceWorkspaceId: RETAIL, createdById: U[pb.by]!.id, createdAt: new Date(now.getTime() + v.at * DAY) })) },
      },
    });
  }
  counts.playbooks = playbooks.length;

  // ───────── Client updates (J2) ─────────
  const contacts = [
    { name: "Ankit Mehta", email: CLIENT_EMAIL, whatsapp: "919829041122" },
    { name: "Ritu Agarwal", email: "ritu.agarwal@example.com", whatsapp: null },
  ];
  await prisma.clientUpdateSettings.upsert({
    where: { workspaceId: RETAIL },
    create: { workspaceId: RETAIL, orgId: ORG_ID, enabled: true, frequency: "weekly", dayOfWeek: 1, hour: 9, minute: 0, language: "hinglish", reviewMode: "review", channels: ["email"], contacts, milestones: [], nextRunAt: (() => { let d = addDays(today, 1); while (asDate(d).getUTCDay() !== 1) d = addDays(d, 1); return ist(d, 9); })(), lastRunAt: ist(addDays(today, -((asDate(today).getUTCDay() + 6) % 7)), 9), updatedById: U.rahul!.id },
    update: {},
  });
  await prisma.clientUpdateSettings.upsert({
    where: { workspaceId: URBAN },
    create: { workspaceId: URBAN, orgId: ORG_ID, enabled: false, frequency: "fortnightly", dayOfWeek: 5, hour: 17, minute: 30, language: "en", reviewMode: "review", channels: ["email"], contacts: [{ name: "Kavya Reddy", email: "kavya.reddy@example.com", whatsapp: null }], milestones: [], updatedById: U.arjun!.id },
    update: {},
  });
  const mondayOf = (d: string) => addDays(d, -((asDate(d).getUTCDay() + 6) % 7));
  const thisMonday = mondayOf(today);
  const weeks = [3, 2, 1].map((n) => ({ from: addDays(thisMonday, -7 * n), to: addDays(thisMonday, -7 * n + 6) }));
  for (const [i, period] of weeks.entries()) {
    const id = `demo-cu-r${i + 1}`;
    if (await prisma.clientUpdate.findUnique({ where: { id } })) continue;
    const facts = await core.buildClientUpdateFacts(retail, org, period, "hinglish");
    const pending = i === weeks.length - 1;
    const createdAt = ist(addDays(period.to, 1), 9, 2);
    await prisma.clientUpdate.create({
      data: {
        id, orgId: ORG_ID, workspaceId: RETAIL, kind: "summary", periodStart: period.from, periodEnd: period.to, language: "hinglish", facts: facts as never, source: i === 1 ? "EDITED" : "TEMPLATE",
        subject: text.subjectFor(facts, "hinglish"), text: text.joinNarrative(text.templateNarrative(facts, "hinglish")), shortText: text.shortLine(facts, "hinglish"), link: `http://${PORTAL_HOST}:3300/`,
        status: pending ? "pending_review" : "sent", createdAt, reviewedById: pending ? null : U.rahul!.id, reviewedAt: pending ? null : new Date(createdAt.getTime() + 40 * 60_000), sentAt: pending ? null : new Date(createdAt.getTime() + 41 * 60_000),
        deliveries: pending ? undefined : { create: contacts.map((c, j) => ({ id: `${id}-d${j + 1}`, channel: "email", recipient: c.email, contactName: c.name, status: "sent", createdAt: new Date(createdAt.getTime() + 41 * 60_000) })) },
      },
    });
  }
  if (!(await prisma.clientUpdate.findUnique({ where: { id: "demo-cu-r-ms1" } }))) {
    const at = ist(`${M1}-24`, 13);
    await prisma.clientUpdate.create({
      data: {
        id: "demo-cu-r-ms1", orgId: ORG_ID, workspaceId: RETAIL, kind: "milestone", dedupeKey: `budget_80:${M1}`, periodStart: `${M1}-01`, periodEnd: `${M1}-24`, language: "hinglish", facts: {}, source: "TEMPLATE",
        subject: `Ashniva Retail: ${monthName(M1)} ka 80% budget use ho gaya`, text: `Namaste! ${monthName(M1)} ke ad budget ka 80% ab tak spend ho chuka hai. Hum pacing par nazar rakh rahe hain taaki month end tak budget sahi se chale.`, shortText: `${monthName(M1)} ka 80% budget spend ho gaya.`, link: `http://${PORTAL_HOST}:3300/`,
        status: "sent", createdAt: at, sentAt: at, deliveries: { create: [{ id: "demo-cu-r-ms1-d1", channel: "email", recipient: CLIENT_EMAIL, contactName: "Ankit Mehta", status: "sent", createdAt: at }] },
      },
    });
  }
  counts.clientUpdates = await prisma.clientUpdate.count({ where: { workspaceId: RETAIL } });

  // ───────── Client success settings + feedback / NPS (J11, J12) ─────────
  const nextFeedback = ist(`${addMonths(M0, 1)}-05`, 10);
  await prisma.clientSuccessSettings.upsert({ where: { workspaceId: RETAIL }, create: { workspaceId: RETAIL, orgId: ORG_ID, ownerId: U.rahul!.id, feedbackEnabled: true, feedbackEveryMonths: 1, feedbackDay: 5, nextFeedbackAt: nextFeedback, lastFeedbackAt: ist(`${M0}-05`, 10), updatedById: owner.id }, update: {} });
  await prisma.clientSuccessSettings.upsert({ where: { workspaceId: URBAN }, create: { workspaceId: URBAN, orgId: ORG_ID, ownerId: U.arjun!.id, feedbackEnabled: true, feedbackEveryMonths: 1, feedbackDay: 5, nextFeedbackAt: nextFeedback, lastFeedbackAt: ist(`${M0}-05`, 10), updatedById: owner.id }, update: {} });
  const fb: { ws: string; round: string; who: { email: string | null; name: string; userId?: string }; score: number | null; comment?: string; respondedDay?: number; taskId?: string }[] = [
    { ws: RETAIL, round: M2, who: { email: CLIENT_EMAIL, name: "Ankit Mehta", userId: clientUser.id }, score: 8, comment: "Diwali numbers were good. Would like faster turnaround on creatives.", respondedDay: 6 },
    { ws: RETAIL, round: M2, who: { email: "ritu.agarwal@example.com", name: "Ritu Agarwal" }, score: 6, comment: "Results are fine but reports come late and we have to chase for updates.", respondedDay: 7, taskId: "demo-task-r11" },
    { ws: RETAIL, round: M1, who: { email: CLIENT_EMAIL, name: "Ankit Mehta", userId: clientUser.id }, score: 9, comment: "Weekly updates are really helpful now. Thank you team!", respondedDay: 6 },
    { ws: RETAIL, round: M1, who: { email: "ritu.agarwal@example.com", name: "Ritu Agarwal" }, score: 8, comment: "Much better communication this month.", respondedDay: 9 },
    { ws: RETAIL, round: M0, who: { email: "ritu.agarwal@example.com", name: "Ritu Agarwal" }, score: 10, comment: "Best festive season we've had online. Rahul's team is great.", respondedDay: 6 },
    { ws: RETAIL, round: M0, who: { email: CLIENT_EMAIL, name: "Ankit Mehta", userId: clientUser.id }, score: null }, // open: answer it in the portal → Reviews
    { ws: URBAN, round: M0, who: { email: "kavya.reddy@example.com", name: "Kavya Reddy" }, score: 7, comment: "Good start, waiting to see launch results.", respondedDay: 8 },
  ];
  for (const f of fb) {
    const key = f.who.email!.toLowerCase();
    const sentAt = ist(`${f.round}-05`, 10);
    await prisma.clientFeedback.upsert({
      where: { workspaceId_round_recipientKey: { workspaceId: f.ws, round: f.round, recipientKey: key } },
      create: {
        orgId: ORG_ID, workspaceId: f.ws, round: f.round, recipientKey: key, email: f.who.email, name: f.who.name, userId: f.who.userId ?? null, tokenHash: sha256(`demo-feedback:${f.ws}:${f.round}:${key}`),
        expiresAt: new Date(sentAt.getTime() + 21 * DAY), sentAt, score: f.score, comment: f.comment ?? null, respondedAt: f.respondedDay ? ist(`${f.round}-${String(f.respondedDay).padStart(2, "0")}`, 15) : null,
        channel: f.score === null ? null : f.who.userId ? "portal" : "email", taskId: f.taskId ?? null, createdAt: sentAt,
      },
      update: {},
    });
  }
  counts.feedback = fb.length;

  // ───────── Onboarding (J1) ─────────
  await prisma.onboardingSettings.upsert({
    where: { orgId: ORG_ID },
    create: { orgId: ORG_ID, agencyEmail: "ads@ashnivademo.in", termsText: "1. Ad spend is paid by the client directly to the platforms.\n2. Fees are billed monthly in arrears; payment within 15 days.\n3. Either party may end the engagement with 30 days' notice.\n4. Creatives made by the agency belong to the client once paid for.", reminderDays: 3 },
    update: {},
  });
  const template = await prisma.onboardingTemplate.upsert({
    where: { id: "demo-onb-template" },
    create: { id: "demo-onb-template", orgId: ORG_ID, name: "Standard D2C onboarding", requiredSteps: ["business", "goals", "brand", "competitors", "ad_access", "tracking", "terms"], platforms: ["META", "GOOGLE"], isDefault: true },
    update: {},
  });
  await prisma.onboardingTemplate.upsert({ where: { id: "demo-onb-template-lite" }, create: { id: "demo-onb-template-lite", orgId: ORG_ID, name: "Quick start (lead gen)", requiredSteps: ["business", "goals", "ad_access", "terms"], platforms: ["META"], isDefault: false }, update: {} });
  const step = (status: string, daysAgo: number, by: string, note?: string) => ({ status, at: new Date(now.getTime() - daysAgo * DAY).toISOString(), by, ...(note ? { note } : {}) });
  if (!(await prisma.clientOnboarding.findUnique({ where: { workspaceId: RETAIL } }))) {
    const tok = core.newOnboardingToken();
    const done = 70;
    await prisma.clientOnboarding.create({
      data: {
        orgId: ORG_ID, workspaceId: RETAIL, templateId: template.id, requiredSteps: template.requiredSteps, platforms: ["META", "GOOGLE"], tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc, expiresAt: new Date(now.getTime() - 40 * DAY),
        steps: { business: step("done", done + 4, "client"), goals: step("done", done + 4, "client"), brand: step("done", done + 3, "client"), competitors: step("done", done + 3, "client"), ad_access: step("done", done + 1, "system"), tracking: step("done", done, "system"), terms: step("done", done + 3, "client") },
        contactName: "Ankit Mehta", contactEmail: CLIENT_EMAIL, contactPhone: "+91 98290 41122",
        goals: { monthlyBudget: 3000000, targetLeads: 1200, targetCpl: 2500, targetRoas: 3.5, notes: "Wedding season is our peak; keep CPL under ₹2,500." }, brandKit: { colors: ["#7a1f2b", "#d4a017", "#fff8ec"], fonts: ["Playfair Display", "Inter"], guidelines: "Maroon + gold. Always show the Ashniva Retail lotus logo top-left." },
        competitors: [{ name: "Biba", website: "https://www.biba.in", notes: "Strong on Meta catalogue ads" }, { name: "Fabindia", website: "https://www.fabindia.com", notes: null }],
        access: { META: { status: "attached", accountId: "act_1029384756", checkedAt: new Date(now.getTime() - (done + 1) * DAY).toISOString() }, GOOGLE: { status: "attached", accountId: "4821037755", checkedAt: new Date(now.getTime() - (done + 1) * DAY).toISOString() } },
        termsAcceptedAt: new Date(now.getTime() - (done + 3) * DAY), termsAcceptedBy: "Ankit Mehta", remindersEnabled: false, remindersSent: 1, lastClientSeenAt: new Date(now.getTime() - (done + 3) * DAY),
        completedAt: new Date(now.getTime() - done * DAY), createdById: owner.id, createdAt: new Date(now.getTime() - (done + 6) * DAY),
      },
    });
  }
  if (!(await prisma.clientOnboarding.findUnique({ where: { workspaceId: URBAN } }))) {
    const tok = core.newOnboardingToken();
    await prisma.clientOnboarding.create({
      data: {
        orgId: ORG_ID, workspaceId: URBAN, templateId: template.id, requiredSteps: template.requiredSteps, platforms: ["META", "GOOGLE"], tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc, expiresAt: new Date(now.getTime() + 22 * DAY),
        steps: { business: step("done", 7, "client"), goals: step("done", 7, "client"), brand: step("waiting", 5, "client", "Logo uploaded; brand guidelines PDF to follow"), competitors: step("done", 6, "client"), ad_access: step("todo", 8, "system"), tracking: step("todo", 8, "system"), terms: step("done", 7, "client") },
        contactName: "Kavya Reddy", contactEmail: "kavya.reddy@example.com", contactPhone: "+91 99200 55310",
        goals: { monthlyBudget: 300000, targetLeads: 450, targetCpl: 650, targetRoas: 3, notes: null }, brandKit: { colors: ["#111111", "#e4ff3c"], fonts: ["Space Grotesk"], guidelines: null },
        competitors: [{ name: "Bewakoof", website: "https://www.bewakoof.com", notes: null }, { name: "The Souled Store", website: "https://www.thesouledstore.com", notes: "Licensed merch drops" }],
        access: { META: { status: "not_started", manual: true }, GOOGLE: { status: "not_started", manual: true } },
        termsAcceptedAt: new Date(now.getTime() - 7 * DAY), termsAcceptedBy: "Kavya Reddy", remindersEnabled: false, remindersSent: 1, lastReminderAt: new Date(now.getTime() - 4 * DAY), lastClientSeenAt: new Date(now.getTime() - 5 * DAY),
        createdById: U.arjun!.id, createdAt: new Date(now.getTime() - 8 * DAY),
      },
    });
  }

  // ───────── Health score history (J11): computed by core from everything above ─────────
  for (const ws of [retail, urban]) {
    for (let d = 28; d >= 0; d -= 2) {
      const at = new Date(now.getTime() - d * DAY);
      await core.scoreClientHealth(ws, at, { alert: false });
    }
  }
  counts.healthScores = await prisma.clientHealthScore.count({ where: { workspaceId: { in: [RETAIL, URBAN] } } });

  return counts;
}

// Run directly: pnpm exec tsx scripts/demo/agency.ts
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  const { prisma } = await import("@ashniva/db");
  try {
    const counts = await seedAgencyDemo(prisma);
    console.log("✔ Agency demo data seeded:", counts);
    console.log(`  Portal: http://${PORTAL_HOST}:3300/login  ${CLIENT_EMAIL} / ${CLIENT_PASSWORD}`);
  } finally {
    await prisma.$disconnect();
  }
  process.exit(0);
}
