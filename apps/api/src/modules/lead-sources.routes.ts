/** Managing the addresses a workspace receives CRM leads on. Mounted under the workspace router. */
import { assertFeature, audit, randomToken, sha256 } from "@ashniva/core";
import { prisma, type LeadSource } from "@ashniva/db";
import { createLeadSourceSchema, LEAD_SOURCES_MAX, type CreatedLeadSourceDTO, type LeadSourceDTO, type LeadSourceRequestDTO } from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const leadSourcesRouter = Router({ mergeParams: true });

const toDTO = (s: LeadSource & { _count: { leads: number } }): LeadSourceDTO => ({
  id: s.id,
  name: s.name,
  keyPrefix: s.keyPrefix,
  createdAt: s.createdAt.toISOString(),
  lastReceivedAt: s.lastReceivedAt?.toISOString() ?? null,
  leads: s._count.leads,
});
const withCount = { _count: { select: { leads: true } } } as const;

async function sourceOf(req: Request) {
  const source = await prisma.leadSource.findFirst({ where: { id: String(req.params.sourceId), workspaceId: req.workspace!.id, revokedAt: null } });
  if (!source) throw notFound("Lead source");
  return source;
}

leadSourcesRouter.get("/lead-sources", requirePermission("integrations:manage"), async (req, res) => {
  const sources = await prisma.leadSource.findMany({ where: { workspaceId: req.workspace!.id, revokedAt: null }, orderBy: { createdAt: "asc" }, include: withCount });
  res.json(sources.map(toDTO));
});

leadSourcesRouter.post("/lead-sources", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const { name } = parse(createLeadSourceSchema, req.body);
  const active = await prisma.leadSource.count({ where: { workspaceId: req.workspace!.id, revokedAt: null } });
  if (active >= LEAD_SOURCES_MAX) throw badRequest(`A workspace can have ${LEAD_SOURCES_MAX} lead sources. Remove one you no longer use.`);
  const key = `lk_live_${randomToken(30)}`;
  const source = await prisma.leadSource.create({
    data: { orgId: req.org!.id, workspaceId: req.workspace!.id, name, keyPrefix: key.slice(0, 15), keyHash: sha256(key), createdById: req.userId },
    include: withCount,
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.created", entityType: "lead_source", entityId: source.id, entityName: name, ip: req.ip });
  res.status(201).json({ ...toDTO(source), key } satisfies CreatedLeadSourceDTO);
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
