/**
 * Ad audiences: customer lists from lead stages and site visits, kept in step on Meta and Google.
 * Owners and admins create, pause and remove them; anyone who manages leads can sync now; everyone can look.
 * Same plan feature and privacy confirmation as the Conversions API.
 */
import { assertFeature, audit, DATA_MANAGER_SCOPE_MISSING, definitionOf, enqueueAudienceSync, hasDataManagerScope, removalGivenUp, syncAudience } from "@ashniva/core";
import { prisma, Prisma, type AdAudience } from "@ashniva/db";
import {
  AUDIENCE_PRESET_INFO,
  createAudienceSchema,
  googleRequestCheck,
  planHasFeature,
  updateAudienceSchema,
  type AudienceDTO,
  type AudiencePlatform,
  type AudiencePreset,
  type AudiencesOverviewDTO,
  type AudienceSyncDTO,
  type PlanId,
} from "@ashniva/shared";
import { Router } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

/** Mounted under /api/workspaces/:workspaceId after loadWorkspace. */
export const audiencesRouter = Router({ mergeParams: true });

const syncStatus = (s: string | null): AudienceDTO["lastSyncStatus"] => (s === "SUCCESS" || s === "FAILED" || s === "SKIPPED" ? s : null);

type Rejected = { rejected: number; rejectReason: string | null; removalGivenUp: number };
const noneRejected: Rejected = { rejected: 0, rejectReason: null, removalGivenUp: 0 };

/** Members Google rejected, per audience, with the most common reason. */
async function rejectedOf(audienceIds: string[]) {
  const givenUp = await prisma.adAudienceMember.groupBy({ by: ["audienceId"], where: { audienceId: { in: audienceIds }, ...removalGivenUp }, _count: { _all: true } });
  const givenUpOf = new Map(givenUp.map((g) => [g.audienceId, g._count._all]));
  const groups = await prisma.adAudienceMember.groupBy({
    by: ["audienceId", "rejectReason"],
    where: { audienceId: { in: audienceIds }, rejectedAt: { not: null } },
    _count: { _all: true },
  });
  const out = new Map<string, Rejected & { top: number }>();
  for (const g of groups) {
    const cur = out.get(g.audienceId) ?? { ...noneRejected, top: 0 };
    cur.rejected += g._count._all;
    if (g._count._all > cur.top) Object.assign(cur, { top: g._count._all, rejectReason: g.rejectReason });
    out.set(g.audienceId, cur);
  }
  return (id: string): Rejected => {
    const r = out.get(id);
    return r ? { rejected: r.rejected, rejectReason: r.rejectReason, removalGivenUp: givenUpOf.get(id) ?? 0 } : noneRejected;
  };
}

function toDTO(a: AdAudience, accountName: string | null, rejected: Rejected = noneRejected): AudienceDTO {
  return {
    id: a.id,
    preset: a.preset as AudiencePreset,
    name: a.name,
    definition: definitionOf(a),
    platform: a.platform as AudiencePlatform,
    adAccountId: a.adAccountId,
    adAccountName: accountName,
    externalId: a.externalId,
    enabled: a.enabled,
    size: a.size,
    ...rejected,
    lastSyncAt: a.lastSyncAt?.toISOString() ?? null,
    // A sync in progress shows the last finished one.
    lastSyncStatus: syncStatus(a.lastSyncStatus),
    lastSyncError: a.lastSyncError,
    pausedAt: a.pausedAt?.toISOString() ?? null,
    pauseReason: a.pauseReason,
    simulated: a.simulated,
    consentGranted: Boolean(a.adConsentAt),
    createdAt: a.createdAt.toISOString(),
  };
}

const workspaceAccounts = (workspaceId: string) =>
  prisma.adAccount.findMany({
    where: { workspaceId, platform: { in: ["META", "GOOGLE"] } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, platform: true, connection: { select: { mode: true, scopes: true } } },
  });

async function found(workspaceId: string, id: string) {
  const a = await prisma.adAudience.findFirst({ where: { id, workspaceId } });
  if (!a) throw notFound("Audience");
  return a;
}

async function withName(a: AdAudience) {
  const account = await prisma.adAccount.findUnique({ where: { id: a.adAccountId }, select: { name: true } });
  return toDTO(a, account?.name ?? null, (await rejectedOf([a.id]))(a.id));
}

audiencesRouter.get("/audiences", async (req, res) => {
  const workspaceId = req.workspace!.id;
  const [audiences, accounts, ws] = await Promise.all([
    prisma.adAudience.findMany({ where: { workspaceId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    workspaceAccounts(workspaceId),
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { googleUploadApi: true } }),
  ]);
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const rejected = await rejectedOf(audiences.map((a) => a.id));
  const body: AudiencesOverviewDTO = {
    available: planHasFeature(req.org!.plan as PlanId, "conversions_api"),
    audiences: audiences.map((a) => toDTO(a, names.get(a.adAccountId) ?? null, rejected(a.id))),
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      platform: a.platform as AudiencePlatform,
      sample: a.connection.mode === "DEMO",
      dataManagerReady: a.platform !== "GOOGLE" || hasDataManagerScope(a.connection),
    })),
    googleUploadApi: ws.googleUploadApi,
  };
  res.json(body);
});

audiencesRouter.post("/audiences", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  const input = parse(createAudienceSchema, req.body);
  const workspaceId = req.workspace!.id;
  const accounts = (await workspaceAccounts(workspaceId)).filter((a) => input.adAccountIds.includes(a.id));
  if (accounts.length !== new Set(input.adAccountIds).size) throw badRequest("Pick Meta or Google Ads accounts in this workspace.");
  const { googleUploadApi } = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { googleUploadApi: true } });
  // Every sync of the list would fail the same way until the Google sign-in allows the Data Manager API.
  if (googleUploadApi === "DATA_MANAGER" && accounts.some((a) => a.platform === "GOOGLE" && !hasDataManagerScope(a.connection))) throw badRequest(DATA_MANAGER_SCOPE_MISSING);
  const info = AUDIENCE_PRESET_INFO[input.preset];
  const definition = input.preset === "site_pricing" ? { path: input.definition.path ?? "/pricing", days: input.definition.days ?? 30 } : {};
  const name = input.name ?? (input.preset === "site_pricing" ? `Visited ${definition.path}, no lead (last ${definition.days} days)` : info.name);

  const created: AdAudience[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      for (const account of accounts) {
        created.push(
          await tx.adAudience.create({
            data: {
              orgId: req.org!.id,
              workspaceId,
              preset: input.preset,
              name,
              definition,
              platform: account.platform,
              adAccountId: account.id,
              privacyAckAt: new Date(),
              // Google lists only: consent is claimed only when the business confirmed it.
              adConsentAt: account.platform === "GOOGLE" && input.consentGranted ? new Date() : null,
              simulated: account.connection.mode === "DEMO",
              createdById: req.userId,
            },
          }),
        );
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw badRequest("This audience already exists for one of those accounts.");
    throw err;
  }
  for (const a of created) {
    await audit({ orgId: req.org!.id, workspaceId, userId: req.userId, action: "audience.created", entityType: "audience", entityId: a.id, entityName: `${a.name} (${a.platform === "GOOGLE" ? "Google" : "Meta"})`, ip: req.ip });
    // The worker's tick picks it up anyway if Redis is unreachable right now.
    void enqueueAudienceSync(a.id).catch((err) => console.error("[audiences] could not queue sync", a.id, err));
  }
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  res.status(201).json(created.map((a) => toDTO(a, names.get(a.adAccountId) ?? null)));
});

/** Turns syncing on or off (turning on also resumes a paused audience), or records the Google consent confirmation. */
audiencesRouter.patch("/audiences/:audienceId", requirePermission("integrations:manage"), async (req, res) => {
  const input = parse(updateAudienceSchema, req.body);
  const a = await found(req.workspace!.id, String(req.params.audienceId));
  if (input.enabled) assertFeature(req.org!, "conversions_api");
  if (input.consentGranted !== undefined && a.platform !== "GOOGLE") throw badRequest("Consent is confirmed only for Google lists.");
  const saved = await prisma.adAudience.update({
    where: { id: a.id },
    data: {
      ...(input.enabled !== undefined ? { enabled: input.enabled, pausedAt: null, pauseReason: null, failuresInRow: 0 } : {}),
      ...(input.consentGranted !== undefined ? { adConsentAt: input.consentGranted ? (a.adConsentAt ?? new Date()) : null } : {}),
    },
  });
  if (input.enabled !== undefined) {
    await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: input.enabled ? "audience.enabled" : "audience.disabled", entityType: "audience", entityId: a.id, entityName: a.name, ip: req.ip });
  }
  if (input.consentGranted !== undefined) {
    await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: input.consentGranted ? "audience.consent_confirmed" : "audience.consent_withdrawn", entityType: "audience", entityId: a.id, entityName: a.name, ip: req.ip });
  }
  res.json(await withName(saved));
});

/** Syncs now and waits for the outcome. Resumes a paused audience: someone asked for it. */
audiencesRouter.post("/audiences/:audienceId/sync", requirePermission("leads:manage"), async (req, res) => {
  assertFeature(req.org!, "conversions_api");
  const a = await found(req.workspace!.id, String(req.params.audienceId));
  if (!a.enabled) throw badRequest("Turn this audience on first.");
  if (a.pausedAt) await prisma.adAudience.update({ where: { id: a.id }, data: { pausedAt: null, pauseReason: null, failuresInRow: 0 } });
  const outcome = await syncAudience(a.id);
  if (outcome.status === "BUSY") throw badRequest("A sync of this audience is already running.");
  res.json({ outcome, audience: await withName(await prisma.adAudience.findUniqueOrThrow({ where: { id: a.id } })) });
});

audiencesRouter.get("/audiences/:audienceId/syncs", async (req, res) => {
  const a = await found(req.workspace!.id, String(req.params.audienceId));
  const rows = await prisma.adAudienceSync.findMany({ where: { audienceId: a.id }, orderBy: { startedAt: "desc" }, take: 20 });
  const body: AudienceSyncDTO[] = rows.map((r) => ({
    id: r.id,
    status: syncStatus(r.status) ?? "FAILED",
    added: r.added,
    removed: r.removed,
    size: r.size,
    error: r.error,
    simulated: r.simulated,
    startedAt: r.startedAt.toISOString(),
    google: ((check) => (check ? { check, confirmed: r.googleConfirmed, rejected: r.googleRejected, message: r.googleError } : null))(googleRequestCheck(r.googleRequestState)),
  }));
  res.json(body);
});

/** Stops keeping the list in step and forgets it here. The list itself stays on the platform. */
audiencesRouter.delete("/audiences/:audienceId", requirePermission("integrations:manage"), async (req, res) => {
  const a = await found(req.workspace!.id, String(req.params.audienceId));
  await prisma.adAudience.delete({ where: { id: a.id } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "audience.deleted", entityType: "audience", entityId: a.id, entityName: a.name, ip: req.ip });
  res.status(204).end();
});
