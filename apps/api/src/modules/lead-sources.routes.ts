/** Managing the addresses a workspace receives CRM leads on. Mounted under the workspace router. */
import { assertFeature, audit, randomToken, sha256 } from "@ashniva/core";
import { prisma, type LeadSource } from "@ashniva/db";
import { createLeadSourceSchema, INTERNAL_LEAD_SOURCE_KINDS, LEAD_SOURCES_MAX, type CreatedGoogleLeadSourceDTO, type CreatedLeadSourceDTO, type LeadSourceDTO, type LeadSourceRequestDTO } from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const leadSourcesRouter = Router({ mergeParams: true });

const toDTO = (s: LeadSource & { _count: { leads: number } }): LeadSourceDTO => ({
  id: s.id,
  name: s.name,
  kind: s.kind === "GOOGLE" ? "GOOGLE" : "CRM",
  keyPrefix: s.keyPrefix,
  createdAt: s.createdAt.toISOString(),
  lastReceivedAt: s.lastReceivedAt?.toISOString() ?? null,
  leads: s._count.leads,
});
const withCount = { _count: { select: { leads: true } } } as const;

/** The workspace's active sources that people manage here; the app's own (the "Landing page" source) are left out. */
const managed = (req: Request) => ({ workspaceId: req.workspace!.id, revokedAt: null, kind: { notIn: [...INTERNAL_LEAD_SOURCE_KINDS] } });

async function sourceOf(req: Request) {
  const source = await prisma.leadSource.findFirst({ where: { id: String(req.params.sourceId), ...managed(req) } });
  if (!source) throw notFound("Lead source");
  return source;
}

leadSourcesRouter.get("/lead-sources", requirePermission("integrations:manage"), async (req, res) => {
  const sources = await prisma.leadSource.findMany({ where: managed(req), orderBy: { createdAt: "asc" }, include: withCount });
  res.json(sources.map(toDTO));
});

leadSourcesRouter.post("/lead-sources", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const { name } = parse(createLeadSourceSchema, req.body);
  const active = await prisma.leadSource.count({ where: managed(req) });
  if (active >= LEAD_SOURCES_MAX) throw badRequest(`A workspace can have ${LEAD_SOURCES_MAX} lead sources. Remove one you no longer use.`);
  const key = `lk_live_${randomToken(30)}`;
  const source = await prisma.leadSource.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, name, keyPrefix: key.slice(0, 15), keyHash: sha256(key), createdById: req.userId },
    include: withCount,
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.created", entityType: "lead_source", entityId: source.id, entityName: name, ip: req.ip });
  res.status(201).json({ ...toDTO(source), key } satisfies CreatedLeadSourceDTO);
});

/** A Google Ads lead form webhook: the address carries a token, and Google's own secret arrives in the body. */
const googleSecrets = () => {
  const token = `gw_live_${randomToken(30)}`;
  const googleKey = randomToken(24);
  return { token, googleKey, data: { keyPrefix: token.slice(0, 15), keyHash: sha256(token), googleKeyHash: sha256(googleKey) } };
};

leadSourcesRouter.post("/lead-sources/google", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const { name } = parse(createLeadSourceSchema, req.body);
  const active = await prisma.leadSource.count({ where: managed(req) });
  if (active >= LEAD_SOURCES_MAX) throw badRequest(`A workspace can have ${LEAD_SOURCES_MAX} lead sources. Remove one you no longer use.`);
  const { token, googleKey, data } = googleSecrets();
  const source = await prisma.leadSource.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, name, kind: "GOOGLE", createdById: req.userId, ...data },
    include: withCount,
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.created", entityType: "lead_source", entityId: source.id, entityName: name, ip: req.ip });
  res.status(201).json({ ...toDTO(source), key: token, googleKey } satisfies CreatedGoogleLeadSourceDTO);
});

/** New address and secret; the old ones stop working at once. */
leadSourcesRouter.post("/lead-sources/:sourceId/rotate", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const source = await sourceOf(req);
  if (source.kind !== "GOOGLE") throw badRequest("Only Google webhooks can be rotated. Remove a CRM key and create a new one.");
  const { token, googleKey, data } = googleSecrets();
  const updated = await prisma.leadSource.update({ where: { id: source.id }, data, include: withCount });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.rotated", entityType: "lead_source", entityId: source.id, entityName: source.name, ip: req.ip });
  res.json({ ...toDTO(updated), key: token, googleKey } satisfies CreatedGoogleLeadSourceDTO);
});

/** Stops the key at once. The leads it already added stay. */
leadSourcesRouter.delete("/lead-sources/:sourceId", requirePermission("integrations:manage"), async (req, res) => {
  const source = await sourceOf(req);
  await prisma.leadSource.update({ where: { id: source.id }, data: { revokedAt: new Date() } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.revoked", entityType: "lead_source", entityId: source.id, entityName: source.name, ip: req.ip });
  res.status(204).end();
});

leadSourcesRouter.get("/lead-sources/:sourceId/requests", requirePermission("integrations:manage"), async (req, res) => {
  const source = await sourceOf(req);
  const rows = await prisma.leadSourceRequest.findMany({ where: { sourceId: source.id }, orderBy: { createdAt: "desc" }, take: 30 });
  res.json(rows.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), outcome: r.outcome as LeadSourceRequestDTO["outcome"], reference: r.reference, message: r.message }) satisfies LeadSourceRequestDTO));
});
