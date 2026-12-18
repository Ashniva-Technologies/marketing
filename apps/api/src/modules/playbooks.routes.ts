/**
 * Playbooks: the agency's library of reusable setups (Owner and Admin, `workspaces:manage`).
 * Mounted under /api/orgs/:orgId/playbooks after loadOrg.
 *
 *  GET    /                      library (built-in starters + the agency's own)
 *  GET    /sources?workspaceId=  what can be saved from a workspace
 *  POST   /                      save a workspace's setup as a new playbook
 *  GET    /:id                   one playbook with its versions and where it was applied
 *  PATCH  /:id                   rename; changing variables or removing items saves a new version
 *  POST   /:id/versions          save a workspace's setup as a new version
 *  POST   /:id/copy              copy (a built-in one into the library, or a duplicate)
 *  DELETE /:id                   remove from the library (archived; applied items stay)
 *  POST   /:id/preview           what applying would create in a workspace
 *  POST   /:id/apply             apply it (everything as drafts or switched off)
 */
import { audit } from "@ashniva/core";
import { prisma, type Prisma, type Workspace } from "@ashniva/db";
import {
  BUILTIN_PLAYBOOKS,
  PLAYBOOK_VERSIONS_MAX,
  PLAYBOOKS_MAX,
  allVariables,
  builtinPlaybook,
  isBuilderDraft,
  isBuiltinPlaybookId,
  playbookApplySchema,
  playbookCaptureSchema,
  playbookContentSchema,
  playbookItems,
  playbookUpdateSchema,
  placeholdersIn,
  withoutItems,
  type PlaybookApplyResultDTO,
  type PlaybookContent,
  type PlaybookDetailDTO,
  type PlaybookSection,
  type PlaybookSummaryDTO,
  type PlaybookVariable,
  type PlaybookVersionDTO,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { applyPlan, captureContent, loadVersion, placeholderSuggestions, planApply } from "../lib/playbooks";
import { badRequest, HttpError, notFound, parse } from "../lib/errors";
import { requireActivePlanForWrites, requirePermission } from "../middleware/auth";

export const playbooksRouter = Router({ mergeParams: true });
playbooksRouter.use(requirePermission("workspaces:manage"), requireActivePlanForWrites);

const json = (v: unknown) => v as Prisma.InputJsonValue;

const counts = (c: PlaybookContent) => {
  const out: Partial<Record<PlaybookSection, number>> = {};
  for (const i of playbookItems(c)) out[i.section] = (out[i.section] ?? 0) + 1;
  return out;
};

async function orgWorkspace(req: Request, id: string): Promise<Workspace> {
  const ws = await prisma.workspace.findFirst({ where: { id, orgId: req.org!.id, archivedAt: null } });
  if (!ws) throw notFound("Workspace");
  return ws;
}

async function userNames(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

async function appliedCounts(orgId: string, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await prisma.auditLog.groupBy({ by: ["entityId"], where: { orgId, action: "playbook.applied", entityId: { in: ids } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.entityId!, r._count._all]));
}

// ───────── Library ─────────

/** Which of these playbooks were applied to one workspace. */
async function appliedIn(orgId: string, workspaceId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await prisma.auditLog.findMany({ where: { orgId, workspaceId, action: "playbook.applied", entityId: { in: ids } }, select: { entityId: true }, distinct: ["entityId"] });
  return new Set(rows.map((r) => r.entityId!));
}

playbooksRouter.get("/", async (req, res) => {
  const orgId = req.org!.id;
  const workspaceId = typeof req.query.workspaceId === "string" && req.query.workspaceId ? req.query.workspaceId.slice(0, 40) : null;
  const rows = await prisma.playbook.findMany({ where: { orgId, archivedAt: null }, orderBy: { updatedAt: "desc" }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  const [names, applied] = await Promise.all([userNames(rows.map((r) => r.createdById)), appliedCounts(orgId, [...rows.map((r) => r.id), ...BUILTIN_PLAYBOOKS.map((b) => b.id)])]);
  const here = workspaceId ? await appliedIn(orgId, workspaceId, [...rows.map((r) => r.id), ...BUILTIN_PLAYBOOKS.map((b) => b.id)]) : null;
  const own: PlaybookSummaryDTO[] = rows.map((r) => {
    const v = r.versions[0];
    const content = playbookContentSchema.parse(v?.content ?? {});
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      builtIn: false,
      latestVersion: r.latestVersion,
      counts: counts(content),
      variables: allVariables((v?.variables as unknown as PlaybookVariable[]) ?? []),
      timesApplied: applied.get(r.id) ?? 0,
      ...(here ? { appliedHere: here.has(r.id) } : {}),
      updatedAt: r.updatedAt.toISOString(),
      createdBy: r.createdById ? (names.get(r.createdById) ?? null) : null,
    };
  });
  const builtins: PlaybookSummaryDTO[] = BUILTIN_PLAYBOOKS.map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description,
    builtIn: true,
    latestVersion: 1,
    counts: counts(b.content()),
    variables: allVariables(b.variables),
    timesApplied: applied.get(b.id) ?? 0,
    ...(here ? { appliedHere: here.has(b.id) } : {}),
    updatedAt: null,
    createdBy: null,
  }));
  res.json([...own, ...builtins]);
});

playbooksRouter.get("/sources", async (req, res) => {
  const { workspaceId } = parse(z.object({ workspaceId: z.string().min(1).max(40) }), req.query);
  const ws = await orgWorkspace(req, workspaceId);
  const [drafts, rules, pages, settings, routingRules, destinations, templates, updates, suggestions] = await Promise.all([
    prisma.campaignDraft.findMany({ where: { workspaceId: ws.id }, select: { id: true, name: true, status: true, payload: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 100 }),
    prisma.rule.findMany({ where: { workspaceId: ws.id }, select: { id: true, name: true, isActive: true }, orderBy: { name: "asc" } }),
    prisma.landingPage.findMany({ where: { workspaceId: ws.id }, select: { id: true, title: true, slug: true, status: true }, orderBy: { updatedAt: "desc" } }),
    prisma.leadSettings.findUnique({ where: { workspaceId: ws.id }, select: { routingEnabled: true, slaEnabled: true } }),
    prisma.leadRoutingRule.count({ where: { workspaceId: ws.id } }),
    prisma.conversionDestination.findMany({ where: { workspaceId: ws.id }, select: { platform: true } }),
    prisma.onboardingTemplate.findMany({ where: { orgId: req.org!.id }, select: { id: true, name: true, isDefault: true }, orderBy: { name: "asc" } }),
    prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id }, select: { frequency: true, enabled: true } }),
    placeholderSuggestions(ws),
  ]);
  res.json({
    workspace: { id: ws.id, name: ws.name, currency: ws.currency },
    drafts: drafts.filter((d) => isBuilderDraft(d.payload)).map((d) => ({ id: d.id, name: d.name, status: d.status, platform: (d.payload as { platform: string }).platform })),
    rules,
    landingPages: pages,
    routing: { configured: Boolean(settings) || routingRules > 0, rules: routingRules, routingEnabled: settings?.routingEnabled ?? false, slaEnabled: settings?.slaEnabled ?? false },
    conversions: destinations.map((d) => d.platform),
    onboardingTemplates: templates,
    clientUpdates: updates ? { frequency: updates.frequency, enabled: updates.enabled } : null,
    placeholders: suggestions,
  });
});

async function detail(orgId: string, id: string): Promise<PlaybookDetailDTO> {
  const builtin = builtinPlaybook(id);
  const applications = await prisma.auditLog.findMany({ where: { orgId, action: "playbook.applied", entityId: id }, orderBy: { createdAt: "desc" }, take: 20, include: { workspace: { select: { name: true } }, user: { select: { name: true } } } });
  const apps = applications.map((a) => {
    const ch = (a.changes ?? {}) as Record<string, { to?: unknown }>;
    return { workspaceId: a.workspaceId, workspace: a.workspace?.name ?? null, version: typeof ch.version?.to === "number" ? ch.version.to : null, created: Array.isArray(ch.created?.to) ? ch.created.to.length : 0, by: a.user?.name ?? null, at: a.createdAt.toISOString() };
  });
  if (builtin) {
    const content = builtin.content();
    return {
      id: builtin.id,
      name: builtin.name,
      description: builtin.description,
      builtIn: true,
      latestVersion: 1,
      counts: counts(content),
      variables: allVariables(builtin.variables),
      timesApplied: applications.length,
      updatedAt: null,
      createdBy: null,
      content,
      versions: [{ version: 1, note: "Built in", sourceWorkspace: null, createdBy: null, createdAt: null, items: playbookItems(content), placeholders: placeholdersIn(content) }],
      applications: apps,
    };
  }
  const pb = await prisma.playbook.findFirst({ where: { id, orgId, archivedAt: null }, include: { versions: { orderBy: { version: "desc" } } } });
  if (!pb) throw notFound("Playbook");
  const latest = pb.versions[0];
  if (!latest) throw notFound("Playbook");
  const [names, sources] = await Promise.all([
    userNames([pb.createdById, ...pb.versions.map((v) => v.createdById)]),
    prisma.workspace.findMany({ where: { id: { in: pb.versions.map((v) => v.sourceWorkspaceId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
  ]);
  const wsName = new Map(sources.map((w) => [w.id, w.name]));
  const content = playbookContentSchema.parse(latest.content);
  const versions: PlaybookVersionDTO[] = pb.versions.map((v) => {
    const c = playbookContentSchema.parse(v.content);
    return {
      version: v.version,
      note: v.note,
      sourceWorkspace: v.sourceWorkspaceId ? (wsName.get(v.sourceWorkspaceId) ?? "A removed workspace") : null,
      createdBy: v.createdById ? (names.get(v.createdById) ?? null) : null,
      createdAt: v.createdAt.toISOString(),
      items: playbookItems(c),
      placeholders: placeholdersIn(c),
    };
  });
  return {
    id: pb.id,
    name: pb.name,
    description: pb.description,
    builtIn: false,
    latestVersion: pb.latestVersion,
    counts: counts(content),
    variables: allVariables((latest.variables as unknown as PlaybookVariable[]) ?? []),
    timesApplied: applications.length,
    updatedAt: pb.updatedAt.toISOString(),
    createdBy: pb.createdById ? (names.get(pb.createdById) ?? null) : null,
    content,
    versions,
    applications: apps,
  };
}

const ownVariables = (vars: PlaybookVariable[]) => vars.filter((v, i, a) => a.findIndex((x) => x.key === v.key) === i);

playbooksRouter.post("/", async (req, res) => {
  const input = parse(playbookCaptureSchema, req.body);
  if (!input.name) throw new HttpError(422, "VALIDATION_ERROR", "Name the playbook", { name: ["Name the playbook"] });
  const orgId = req.org!.id;
  if ((await prisma.playbook.count({ where: { orgId, archivedAt: null } })) >= PLAYBOOKS_MAX) throw badRequest(`Your library can hold up to ${PLAYBOOKS_MAX} playbooks. Remove one first.`);
  const ws = await orgWorkspace(req, input.workspaceId);
  const content = await captureContent(orgId, ws, input.include, input.placeholders);
  const pb = await prisma.playbook.create({
    data: {
      orgId,
      name: input.name,
      description: input.description || null,
      createdById: req.userId,
      versions: { create: { version: 1, content: json(content), variables: json(ownVariables(input.variables)), note: input.note || null, sourceWorkspaceId: ws.id, createdById: req.userId } },
    },
  });
  await audit({ orgId, workspaceId: ws.id, userId: req.userId, action: "playbook.created", entityType: "playbook", entityId: pb.id, entityName: pb.name, changes: { items: { from: null, to: playbookItems(content).length }, version: { from: null, to: 1 } }, ip: req.ip });
  res.status(201).json(await detail(orgId, pb.id));
});

async function ownPlaybook(req: Request) {
  const id = req.params.id as string;
  if (isBuiltinPlaybookId(id)) throw badRequest("Built-in playbooks can't be changed. Copy it to your library first.");
  const pb = await prisma.playbook.findFirst({ where: { id, orgId: req.org!.id, archivedAt: null } });
  if (!pb) throw notFound("Playbook");
  return pb;
}

/** Adds a version (content and variables), keeping at most PLAYBOOK_VERSIONS_MAX. */
async function addVersion(pb: { id: string; latestVersion: number }, data: { content: PlaybookContent; variables: PlaybookVariable[]; note: string | null; sourceWorkspaceId: string | null; userId: string }) {
  const version = pb.latestVersion + 1;
  await prisma.$transaction([
    prisma.playbookVersion.create({ data: { playbookId: pb.id, version, content: json(data.content), variables: json(ownVariables(data.variables)), note: data.note, sourceWorkspaceId: data.sourceWorkspaceId, createdById: data.userId } }),
    prisma.playbook.update({ where: { id: pb.id }, data: { latestVersion: version } }),
    prisma.playbookVersion.deleteMany({ where: { playbookId: pb.id, version: { lte: version - PLAYBOOK_VERSIONS_MAX } } }),
  ]);
  return version;
}

playbooksRouter.get("/:id", async (req, res) => {
  res.json(await detail(req.org!.id, req.params.id as string));
});

playbooksRouter.patch("/:id", async (req, res) => {
  const input = parse(playbookUpdateSchema, req.body);
  const pb = await ownPlaybook(req);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (input.name !== undefined && input.name !== pb.name) changes.name = { from: pb.name, to: input.name };
  if (input.description !== undefined && (input.description || null) !== pb.description) changes.description = { from: pb.description, to: input.description || null };
  if (changes.name || changes.description) await prisma.playbook.update({ where: { id: pb.id }, data: { name: input.name ?? pb.name, description: input.description === undefined ? pb.description : input.description || null } });
  if (input.variables || input.removeItems?.length) {
    const latest = await prisma.playbookVersion.findUniqueOrThrow({ where: { playbookId_version: { playbookId: pb.id, version: pb.latestVersion } } });
    let content = playbookContentSchema.parse(latest.content);
    if (input.removeItems?.length) content = withoutItems(content, input.removeItems);
    if (playbookItems(content).length === 0) throw badRequest("A playbook needs at least one item. Remove the playbook instead.");
    const version = await addVersion(pb, { content, variables: input.variables ?? ((latest.variables as unknown as PlaybookVariable[]) ?? []), note: input.note || null, sourceWorkspaceId: latest.sourceWorkspaceId, userId: req.userId! });
    changes.version = { from: pb.latestVersion, to: version };
    if (input.removeItems?.length) changes.removed = { from: null, to: input.removeItems };
  }
  if (Object.keys(changes).length) await audit({ orgId: pb.orgId, userId: req.userId, action: "playbook.updated", entityType: "playbook", entityId: pb.id, entityName: input.name ?? pb.name, changes, ip: req.ip });
  res.json(await detail(pb.orgId, pb.id));
});

playbooksRouter.post("/:id/versions", async (req, res) => {
  const input = parse(playbookCaptureSchema, req.body);
  const pb = await ownPlaybook(req);
  const ws = await orgWorkspace(req, input.workspaceId);
  const content = await captureContent(pb.orgId, ws, input.include, input.placeholders);
  const latest = await prisma.playbookVersion.findUnique({ where: { playbookId_version: { playbookId: pb.id, version: pb.latestVersion } }, select: { variables: true } });
  const variables = input.variables.length ? input.variables : ((latest?.variables as unknown as PlaybookVariable[]) ?? []);
  const version = await addVersion(pb, { content, variables, note: input.note || null, sourceWorkspaceId: ws.id, userId: req.userId! });
  await audit({ orgId: pb.orgId, workspaceId: ws.id, userId: req.userId, action: "playbook.version_saved", entityType: "playbook", entityId: pb.id, entityName: pb.name, changes: { version: { from: pb.latestVersion, to: version } }, ip: req.ip });
  res.status(201).json(await detail(pb.orgId, pb.id));
});

playbooksRouter.post("/:id/copy", async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(120).optional() }), req.body ?? {});
  const orgId = req.org!.id;
  const source = await loadVersion(orgId, req.params.id as string);
  if (!source) throw notFound("Playbook");
  if ((await prisma.playbook.count({ where: { orgId, archivedAt: null } })) >= PLAYBOOKS_MAX) throw badRequest(`Your library can hold up to ${PLAYBOOKS_MAX} playbooks. Remove one first.`);
  const description = source.builtIn ? (builtinPlaybook(source.id)?.description ?? null) : ((await prisma.playbook.findUnique({ where: { id: source.id }, select: { description: true } }))?.description ?? null);
  const pb = await prisma.playbook.create({
    data: {
      orgId,
      name: input.name ?? (source.builtIn ? source.name : `${source.name} (copy)`).slice(0, 120),
      description,
      createdById: req.userId,
      versions: { create: { version: 1, content: json(source.content), variables: json(source.variables), note: `Copied from ${source.name}${source.builtIn ? "" : ` v${source.version}`}`, createdById: req.userId } },
    },
  });
  await audit({ orgId, userId: req.userId, action: "playbook.created", entityType: "playbook", entityId: pb.id, entityName: pb.name, changes: { copiedFrom: { from: null, to: source.name } }, ip: req.ip });
  res.status(201).json(await detail(orgId, pb.id));
});

playbooksRouter.delete("/:id", async (req, res) => {
  const pb = await ownPlaybook(req);
  await prisma.playbook.update({ where: { id: pb.id }, data: { archivedAt: new Date() } });
  await audit({ orgId: pb.orgId, userId: req.userId, action: "playbook.deleted", entityType: "playbook", entityId: pb.id, entityName: pb.name, ip: req.ip });
  res.status(204).end();
});

// ───────── Preview and apply ─────────

async function plan(req: Request) {
  const input = parse(playbookApplySchema, req.body);
  const source = await loadVersion(req.org!.id, req.params.id as string, input.version);
  if (!source) throw notFound(input.version ? "Playbook version" : "Playbook");
  const ws = await orgWorkspace(req, input.workspaceId);
  const planned = await planApply({
    org: req.org!,
    ws,
    userId: req.userId!,
    playbookId: source.id,
    version: source.version,
    content: source.content,
    variables: source.variables,
    raw: input.variables,
    exclude: input.exclude,
    conflicts: input.conflicts,
    onConflict: input.onConflict,
  });
  return { source, ws, planned };
}

playbooksRouter.post("/:id/preview", async (req, res) => {
  const { planned } = await plan(req);
  res.json(planned.preview);
});

playbooksRouter.post("/:id/apply", async (req, res) => {
  const { source, ws, planned } = await plan(req);
  const { preview } = planned;
  if (Object.keys(preview.errors).length) {
    throw new HttpError(422, "VALIDATION_ERROR", Object.values(preview.errors)[0]!, Object.fromEntries(Object.entries(preview.errors).map(([k, v]) => [`variables.${k}`, [v]])));
  }
  if (planned.ops.length === 0) throw badRequest("Nothing to create: every item is skipped or can't be made in this workspace.");
  const created = await applyPlan(planned);
  await audit({
    orgId: req.org!.id,
    workspaceId: ws.id,
    userId: req.userId,
    action: "playbook.applied",
    entityType: "playbook",
    entityId: source.id,
    entityName: `${source.name} v${source.version}`,
    changes: {
      version: { from: null, to: source.version },
      created: { from: null, to: created.map((c) => `${c.section}: ${c.name}`) },
      skipped: { from: null, to: preview.items.filter((i) => i.action === "skip" || i.action === "unavailable").map((i) => `${i.name}${i.reason ? ` (${i.reason})` : ""}`) },
      ...(preview.missing.length ? { unfilled: { from: null, to: preview.missing } } : {}),
    },
    ip: req.ip,
  });
  const body: PlaybookApplyResultDTO = { ...preview, created };
  res.status(201).json(body);
});

