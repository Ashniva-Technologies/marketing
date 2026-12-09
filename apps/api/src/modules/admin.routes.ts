/**
 * Super admin (platform operator) endpoints. Mounted at /api/admin behind
 * requireAuth + requireSuperAdmin.
 */
import { adjustAiTokens, audit, isOrgLocked, randomToken, sha256 } from "@ashniva/core";
import { prisma, type Prisma } from "@ashniva/db";
import { BRAND, PLANS, PRICING, type PlanId } from "@ashniva/shared";
import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { badRequest, conflict, notFound, parse } from "../lib/errors";
import { esc, sendMail } from "../lib/mailer";
import { createOwnedOrg, newOrgSlug } from "../lib/org-setup";
import { adminSettingsRouter } from "./admin-settings.routes";

export const adminRouter = Router();

const SET_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;

adminRouter.use("/settings", adminSettingsRouter);

adminRouter.get("/stats", async (_req, res) => {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [orgs, users, newOrgs, connections, failing, byPlan, activeSubs, runs24h, failed24h, aiUsed, aiSales] = await Promise.all([
    prisma.organization.count(),
    prisma.user.count(),
    prisma.organization.count({ where: { createdAt: { gte: since } } }),
    prisma.platformConnection.count({ where: { mode: "LIVE", status: { not: "REVOKED" } } }),
    prisma.platformConnection.count({ where: { mode: "LIVE", OR: [{ status: { in: ["EXPIRED", "ERROR"] } }, { syncStatus: "FAILED" }] } }),
    prisma.organization.groupBy({ by: ["plan"], _count: { _all: true } }),
    // Only orgs actually billed through Razorpay; complimentary (free) orgs are ACTIVE too but pay nothing.
    prisma.organization.groupBy({ by: ["plan"], where: { subscriptionStatus: "ACTIVE", billingSubscriptionId: { not: null } }, _count: { _all: true } }),
    prisma.syncRun.count({ where: { startedAt: { gte: new Date(Date.now() - 86_400_000) } } }),
    prisma.syncRun.count({ where: { startedAt: { gte: new Date(Date.now() - 86_400_000) }, status: "FAILED" } }),
    prisma.aiTokenLedger.aggregate({ where: { type: "USAGE", createdAt: { gte: monthStart } }, _sum: { tokens: true } }),
    prisma.aiTokenOrder.aggregate({ where: { status: "PAID", paidAt: { gte: monthStart } }, _sum: { amount: true } }),
  ]);
  const mrr = activeSubs.reduce((sum, p) => sum + PLANS[p.plan as PlanId].priceMonthly * p._count._all, 0);
  res.json({
    orgs,
    users,
    newOrgs30d: newOrgs,
    liveConnections: connections,
    failingConnections: failing,
    syncRuns24h: runs24h,
    syncFailures24h: failed24h,
    mrr,
    aiTokensUsedThisMonth: -(aiUsed._sum.tokens ?? 0),
    aiSalesThisMonth: (aiSales._sum.amount ?? 0) / 100,
    byPlan: Object.fromEntries(byPlan.map((p) => [p.plan, p._count._all])),
  });
});

adminRouter.get("/orgs", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const where: Prisma.OrganizationWhereInput = q
    ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }, { memberships: { some: { user: { email: { contains: q, mode: "insensitive" } } } } }] }
    : {};
  const orgs = await prisma.organization.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      _count: { select: { memberships: true, workspaces: true, adAccounts: true, connections: true } },
      memberships: { where: { role: "OWNER" }, take: 1, include: { user: { select: { name: true, email: true } } } },
    },
  });
  res.json(
    orgs.map((o) => ({
      id: o.id,
      name: o.name,
      slug: o.slug,
      plan: o.plan,
      subscriptionStatus: o.subscriptionStatus,
      trialEndsAt: o.trialEndsAt?.toISOString() ?? null,
      currentPeriodEnd: o.currentPeriodEnd?.toISOString() ?? null,
      locked: isOrgLocked(o),
      aiTokenBalance: o.aiTokenBalance,
      owner: o.memberships[0]?.user ?? null,
      counts: { members: o._count.memberships, workspaces: o._count.workspaces, adAccounts: o._count.adAccounts, connections: o._count.connections },
      createdAt: o.createdAt.toISOString(),
    })),
  );
});

const updateOrg = z.object({
  plan: z.enum(["TRIAL", "STARTER", "GROWTH", "AGENCY"]).optional(),
  subscriptionStatus: z.enum(["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED"]).optional(),
  extendTrialDays: z.number().int().min(1).max(90).optional(),
});

const createAccount = z.object({
  name: z.string().trim().min(2).max(80),
  // Trim before validating: z.email().trim() checks the format first, so a pasted " a@b.c " was rejected.
  email: z.string().trim().toLowerCase().pipe(z.email()),
  companyName: z.string().trim().min(2).max(80),
  access: z.enum(["free", "paid"]),
});

/**
 * Admin-created customer. Free is complimentary access; paid stays locked until they subscribe.
 * The user has no password: they choose one from an emailed link, which also verifies the address.
 */
adminRouter.post("/accounts", async (req, res) => {
  const input = parse(createAccount, req.body);
  if (await prisma.user.findUnique({ where: { email: input.email } })) {
    throw conflict("An account with this email already exists.");
  }
  const slug = await newOrgSlug(input.companyName);
  const token = randomToken();
  const { user, org } = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: { name: input.name, email: input.email } });
    const owned = await createOwnedOrg(tx, created.id, input.companyName, slug, input.access === "free" ? "complimentary" : "unpaid");
    await tx.passwordResetToken.create({
      data: { userId: created.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + SET_PASSWORD_TTL_MS) },
    });
    return { user: created, org: owned };
  });
  await sendMail({
    to: user.email,
    subject: `Your ${BRAND.name} account is ready`,
    heading: "Set your password",
    body: `Hi ${esc(user.name)}, an account for <strong>${esc(org.name)}</strong> has been created for you on ${BRAND.name}. Choose a password to sign in. This link expires in 24 hours; after that, use "Forgot password" on the sign-in page.`,
    cta: { label: "Set password", url: `${config().WEB_URL}/set-password?token=${token}` },
  });
  await audit({
    orgId: org.id,
    userId: req.userId,
    action: "admin.account_created",
    entityType: "organization",
    entityId: org.id,
    entityName: org.name,
    changes: { access: { from: null, to: input.access }, owner: { from: null, to: user.email }, setPasswordLink: { from: null, to: "emailed (24h)" } },
  });
  res.status(201).json({ id: user.id, email: user.email, access: input.access });
});

adminRouter.patch("/orgs/:orgId", async (req, res) => {
  const input = parse(updateOrg, req.body);
  const org = await prisma.organization.findUnique({ where: { id: req.params.orgId as string } });
  if (!org) throw notFound("Organization");
  // Razorpay owns the plan of a paying customer: a manual change would keep charging the old plan
  // and the next webhook would undo it. Cancel their subscription first.
  const billed = Boolean(org.billingSubscriptionId) && (org.subscriptionStatus === "ACTIVE" || org.subscriptionStatus === "PAST_DUE");
  if (billed && (input.plan || input.subscriptionStatus)) {
    throw badRequest(`${org.name} pays through Razorpay. Cancel their subscription before changing the plan or status by hand.`);
  }
  const base = org.trialEndsAt && org.trialEndsAt > new Date() ? org.trialEndsAt : new Date();
  // A trial without an end date counts as locked, so moving to TRIAL always sets one.
  const trialDays = input.extendTrialDays ?? (input.plan === "TRIAL" && !(org.trialEndsAt && org.trialEndsAt > new Date()) ? Math.max(1, PRICING.trialDays) : undefined);
  const updated = await prisma.organization.update({
    where: { id: org.id },
    data: {
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.subscriptionStatus ? { subscriptionStatus: input.subscriptionStatus } : {}),
      // A hand-set plan replaces the (cancelled, expired or never paid) Razorpay subscription: detach it so its
      // later webhooks, such as the end-of-cycle cancellation, don't overwrite what the operator chose.
      ...((input.plan || input.subscriptionStatus) && org.billingSubscriptionId ? { billingSubscriptionId: null, billingProvider: null } : {}),
      ...(trialDays ? { trialEndsAt: new Date(base.getTime() + trialDays * 86_400_000) } : {}),
      // A trial is locked by its end date, so expiring one has to end it now.
      ...(input.subscriptionStatus === "EXPIRED" && (input.plan ?? org.plan) === "TRIAL" ? { trialEndsAt: new Date() } : {}),
      ...(input.plan === "TRIAL" && !input.subscriptionStatus ? { subscriptionStatus: "TRIALING" as const } : {}),
      // A manually assigned paid plan without a provider is treated as an active invoice-billed plan.
      ...(input.plan && input.plan !== "TRIAL" && !input.subscriptionStatus ? { subscriptionStatus: "ACTIVE" as const } : {}),
    },
  });
  await audit({
    orgId: org.id,
    userId: req.userId,
    action: "admin.org_updated",
    entityType: "organization",
    entityId: org.id,
    entityName: org.name,
    changes: {
      ...(org.plan !== updated.plan ? { plan: { from: org.plan, to: updated.plan } } : {}),
      ...(org.subscriptionStatus !== updated.subscriptionStatus ? { subscriptionStatus: { from: org.subscriptionStatus, to: updated.subscriptionStatus } } : {}),
      ...(String(org.trialEndsAt) !== String(updated.trialEndsAt) ? { trialEndsAt: { from: org.trialEndsAt, to: updated.trialEndsAt } } : {}),
    },
  });
  res.json({ id: updated.id, plan: updated.plan, subscriptionStatus: updated.subscriptionStatus, trialEndsAt: updated.trialEndsAt });
});

adminRouter.get("/sync-failures", async (_req, res) => {
  const runs = await prisma.syncRun.findMany({
    where: { status: "FAILED" },
    orderBy: { startedAt: "desc" },
    take: 50,
    include: { connection: { select: { platform: true, mode: true, externalUserName: true, org: { select: { id: true, name: true } } } } },
  });
  res.json(
    runs.map((r) => ({
      id: r.id,
      platform: r.connection.platform,
      mode: r.connection.mode,
      login: r.connection.externalUserName,
      org: r.connection.org,
      error: r.error,
      startedAt: r.startedAt.toISOString(),
    })),
  );
});

adminRouter.post("/orgs/:orgId/ai-tokens", async (req, res) => {
  const input = parse(
    z.object({
      tokens: z.number().int().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, "Enter a number of tokens"),
      note: z.string().trim().max(200).default(""),
    }),
    req.body,
  );
  const org = await prisma.organization.findUnique({ where: { id: req.params.orgId as string } });
  if (!org) throw notFound("Organization");
  if (org.aiTokenBalance + input.tokens < 0) throw badRequest(`This organization only has ${org.aiTokenBalance} tokens to remove.`);
  const balance = await adjustAiTokens(org.id, input.tokens, input.note || (input.tokens > 0 ? "Granted by Ashniva" : "Removed by Ashniva"), req.userId ?? null);
  await audit({
    orgId: org.id,
    userId: req.userId,
    action: "admin.ai_tokens_adjusted",
    entityType: "organization",
    entityId: org.id,
    entityName: org.name,
    changes: { aiTokenBalance: { from: org.aiTokenBalance, to: balance } },
  });
  res.json({ aiTokenBalance: balance });
});
