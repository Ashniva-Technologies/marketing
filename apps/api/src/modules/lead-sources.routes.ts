/** Managing the addresses a workspace receives CRM leads on. Mounted under the workspace router. */
import { assertFeature, audit, CustomCrmError, encryptSecret, previewLead, previewWrite, randomToken, resolvePublic, runPull, sha256, testPull } from "@ashniva/core";
import { Prisma, prisma, type LeadSource } from "@ashniva/db";
import { CARELIX_FEED_V2_FIELD_MAP, isCarelixFeedV2, createLeadSourceSchema, createPullSourceSchema, INTERNAL_LEAD_SOURCE_KINDS, LEAD_SOURCES_MAX, leadFieldMapSchema, pullConfigSchema, writeConfigSchema, type LeadFieldMap, type LeadSourceWriteDTO, type WriteConfig, type WritePreviewDTO, type LeadSourcePullDTO, type PullConfig, type CreatedGoogleLeadSourceDTO, type CreatedLeadSourceDTO, type LeadSourceDTO, type LeadSourceRequestDTO } from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const leadSourcesRouter = Router({ mergeParams: true });

const shownUrl = (raw: string) => {
  try {
    const u = new URL(raw);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return raw;
  }
};
const toDTO = (s: LeadSource & { _count: { leads: number } }): LeadSourceDTO => {
  const cfg = s.pullConfig as unknown as PullConfig | null;
  const pull: LeadSourcePullDTO | null =
    s.kind === "PULL" && cfg
      ? { ...cfg, url: shownUrl(cfg.url), hasSecret: Boolean(s.pullSecretEnc), lastRunAt: s.pullLastRunAt?.toISOString() ?? null, lastError: s.pullLastError, paused: Boolean(s.pullPausedAt) }
      : null;
  const wc = s.writeConfig as unknown as WriteConfig | null;
  const write: LeadSourceWriteDTO | null = wc
    ? { ...wc, url: decodeURIComponent(shownUrl(wc.url)), hasSecret: Boolean(s.pullSecretEnc), lastAt: s.writeLastAt?.toISOString() ?? null, lastError: s.writeLastError }
    : null;
  return {
    id: s.id,
    name: s.name,
    kind: s.kind === "GOOGLE" ? "GOOGLE" : s.kind === "PULL" ? "PULL" : "CRM",
    fieldMap: (s.fieldMap as LeadFieldMap | null) ?? null,
    pull,
    write,
    keyPrefix: s.keyPrefix,
    createdAt: s.createdAt.toISOString(),
    lastReceivedAt: s.lastReceivedAt?.toISOString() ?? null,
    leads: s._count.leads,
  };
};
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

const mappingFor = (m: LeadFieldMap | undefined) => {
  if (!m) return undefined;
  // Their stage words are matched without case.
  return { fields: m.fields, statusMap: Object.fromEntries(Object.entries(m.statusMap).map(([k, v]) => [k.trim().toLowerCase(), v])) } satisfies LeadFieldMap;
};

/** A source that reads the CRM's own API. It has no key of its own to give out. */
leadSourcesRouter.post("/lead-sources/pull", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const parsed = parse(createPullSourceSchema, req.body);
  const { name, pull } = parsed;
  // The Carelix feed v2 is read with its own map, unless the person gave one.
  const carelix = isCarelixFeedV2(pull.url);
  const fieldMap = parsed.fieldMap ?? (carelix ? CARELIX_FEED_V2_FIELD_MAP : undefined);
  const active = await prisma.leadSource.count({ where: managed(req) });
  if (active >= LEAD_SOURCES_MAX) throw badRequest(`A workspace can have ${LEAD_SOURCES_MAX} lead sources. Remove one you no longer use.`);
  await checkAddress(pull.url);
  if (pull.tokenUrl) await checkAddress(pull.tokenUrl);
  const { authValue, ...config } = pull;
  const token = `lk_pull_${randomToken(30)}`;
  const source = await prisma.leadSource.create({
    data: {
      orgId: req.org!.id,
      workspaceId: req.workspace!.id,
      name,
      kind: "PULL",
      keyPrefix: "reads the CRM",
      keyHash: sha256(token),
      createdById: req.userId,
      pullConfig: config,
      pullSecretEnc: authValue ? encryptSecret(authValue) : null,
      ...(fieldMap ? { fieldMap: mappingFor(fieldMap) } : {}),
    },
    include: withCount,
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.created", entityType: "lead_source", entityId: source.id, entityName: name, ip: req.ip });
  if (carelix) await turnOnStatusModel(req);
  // First read right away, so the person sees leads without waiting for the worker.
  void runPull(source.id).catch(() => undefined);
  res.status(201).json(toDTO(source));
});

/** Connecting the Carelix feed switches the workspace to the sales / operation statuses (no manual toggle needed). */
async function turnOnStatusModel(req: Request) {
  const workspaceId = req.workspace!.id;
  const was = await prisma.leadSettings.findUnique({ where: { workspaceId }, select: { statusModel: true } });
  if (was?.statusModel === "SALES_OPS") return;
  await prisma.leadSettings.upsert({ where: { workspaceId }, create: { workspaceId, statusModel: "SALES_OPS" }, update: { statusModel: "SALES_OPS" } });
  await audit({ orgId: req.org!.id, workspaceId, userId: req.userId, action: "lead_settings.updated", entityType: "workspace", entityId: workspaceId, entityName: req.workspace!.name, changes: { statusModel: { from: was?.statusModel ?? "SIMPLE", to: "SALES_OPS" } }, ip: req.ip });
}

/** The edit form shows only host and path; unchanged, the saved address (with its query) stays. */
function keepStoredUrl(submitted: string, stored: string | undefined) {
  if (!stored) return submitted;
  const shown = shownUrl(stored);
  return submitted.replace(/^https:\/\//i, "") === shown || submitted === shown ? stored : submitted;
}

async function checkAddress(raw: string) {
  try {
    await resolvePublic(new URL(raw));
  } catch (err) {
    throw badRequest(err instanceof CustomCrmError ? err.message : "Enter a full address, starting with https://");
  }
}

/** Reads the first page of a CRM's API and shows how its first lead would come out. Nothing is saved. */
leadSourcesRouter.post("/lead-sources/pull/test", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const body = parse(z.object({ pull: pullConfigSchema, fieldMap: leadFieldMapSchema.optional(), sourceId: z.string().optional() }), req.body);
  const { authValue, ...config } = body.pull;
  if (body.sourceId) {
    const stored = await sourceOf({ ...req, params: { ...req.params, sourceId: body.sourceId } } as unknown as Request);
    config.url = keepStoredUrl(config.url, (stored.pullConfig as { url?: string } | null)?.url);
  }
  let secret = authValue || null;
  if (!secret && body.sourceId) {
    const existing = await sourceOf({ ...req, params: { ...req.params, sourceId: body.sourceId } } as unknown as Request);
    const { decryptSecret } = await import("@ashniva/core");
    secret = existing.pullSecretEnc ? decryptSecret(existing.pullSecretEnc) : null;
  }
  res.json(await testPull(config, secret, body.fieldMap ?? null));
});

/** Changes where and how a pull source reads; a blank key keeps the saved one. Also resumes a paused source. */
leadSourcesRouter.put("/lead-sources/:sourceId/pull", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const source = await sourceOf(req);
  if (source.kind !== "PULL") throw badRequest("Only sources that read a CRM have these settings.");
  const { authValue, ...config } = parse(pullConfigSchema, req.body);
  config.url = keepStoredUrl(config.url, (source.pullConfig as { url?: string } | null)?.url);
  await checkAddress(config.url);
  if (config.tokenUrl) await checkAddress(config.tokenUrl);
  // Pointing a source at the Carelix feed v2: read it with the feed's map, from the start (the finer statuses are new on every lead), and turn the status model on.
  const toCarelix = isCarelixFeedV2(config.url);
  const wasCarelix = isCarelixFeedV2((source.pullConfig as { url?: string } | null)?.url);
  const updated = await prisma.leadSource.update({
    where: { id: source.id },
    data: { pullConfig: config, ...(toCarelix && !wasCarelix ? { pullCursor: null, ...(source.fieldMap ? {} : { fieldMap: CARELIX_FEED_V2_FIELD_MAP }) } : {}), ...(authValue ? { pullSecretEnc: encryptSecret(authValue) } : {}), pullPausedAt: null, pullFailures: 0, pullLastError: null, pullResume: Prisma.DbNull },
    include: withCount,
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.updated", entityType: "lead_source", entityId: source.id, entityName: source.name, ip: req.ip });
  if (toCarelix) await turnOnStatusModel(req);
  res.json(toDTO(updated));
});

/** Reads the CRM now (and resumes a paused source). */
leadSourcesRouter.post("/lead-sources/:sourceId/pull/run", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const source = await sourceOf(req);
  if (source.kind !== "PULL") throw badRequest("Only sources that read a CRM can be read.");
  res.json(await runPull(source.id, { resume: true }));
});

/** How the field names of any source map to ours. */
leadSourcesRouter.put("/lead-sources/:sourceId/mapping", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const source = await sourceOf(req);
  if (source.kind === "GOOGLE") throw badRequest("Google lead forms have fixed fields.");
  const map = mappingFor(parse(leadFieldMapSchema, req.body));
  const empty = !map || (!Object.keys(map.fields).length && !Object.keys(map.statusMap).length);
  const updated = await prisma.leadSource.update({ where: { id: source.id }, data: { fieldMap: empty ? Prisma.DbNull : map }, include: withCount });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.mapping_changed", entityType: "lead_source", entityId: source.id, entityName: source.name, ip: req.ip });
  res.json(toDTO(updated));
});

/** "Try it": how a pasted sample would be read, nothing stored. */
leadSourcesRouter.post("/lead-sources/mapping/preview", requirePermission("integrations:manage"), async (req, res) => {
  const { sample, fieldMap } = parse(z.object({ sample: z.unknown(), fieldMap: leadFieldMapSchema.optional() }), req.body);
  res.json(previewLead(sample, mappingFor(fieldMap) ?? null));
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


// ───────── Sending changes back to the CRM ─────────

const sampleLead = { name: "Asha Verma", email: "asha@example.com", phone: "+919800000000", status: "QUALIFIED" as const, note: "Called, wants a quote", crmId: "CRM-1001", value: 25000 };

/** Turns on (or changes) sending a lead's stage, value and note back to the CRM record it came from. */
leadSourcesRouter.put("/lead-sources/:sourceId/write", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const source = await sourceOf(req);
  if (source.kind === "GOOGLE") throw badRequest("Google lead forms can't be written back to.");
  const { authValue, ...config } = parse(writeConfigSchema, req.body);
  // A source that reads the CRM has one key for both; the others keep their own.
  if (source.kind === "PULL") config.sameAuth = true;
  config.url = keepStoredUrl(config.url, (source.writeConfig as { url?: string } | null)?.url);
  await checkAddress(config.url);
  if (config.tokenUrl) await checkAddress(config.tokenUrl);
  const check = previewWrite(config, sampleLead);
  if (!check.ok) throw badRequest(check.message ?? "Check the body.");
  const updated = await prisma.leadSource.update({
    where: { id: source.id },
    data: { writeConfig: config, ...(authValue && source.kind !== "PULL" ? { pullSecretEnc: encryptSecret(authValue) } : {}), writeLastError: null },
    include: withCount,
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.write_back_changed", entityType: "lead_source", entityId: source.id, entityName: source.name, ip: req.ip });
  res.json(toDTO(updated));
});

leadSourcesRouter.delete("/lead-sources/:sourceId/write", requirePermission("integrations:manage"), async (req, res) => {
  const source = await sourceOf(req);
  const updated = await prisma.leadSource.update({ where: { id: source.id }, data: { writeConfig: Prisma.DbNull, writeLastError: null, writeLastAt: null }, include: withCount });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_source.write_back_changed", entityType: "lead_source", entityId: source.id, entityName: source.name, ip: req.ip });
  res.json(toDTO(updated));
});

/** What would be sent, for a real lead of this workspace or a sample. Nothing is sent. */
leadSourcesRouter.post("/lead-sources/write/preview", requirePermission("integrations:manage"), async (req, res) => {
  assertFeature(req.org!, "public_api");
  const body = parse(z.object({ write: writeConfigSchema.omit({ authValue: true }).partial({ url: true, bodyTemplate: true }), leadId: z.string().optional() }), req.body);
  const lead = body.leadId ? await prisma.lead.findFirst({ where: { id: body.leadId, workspaceId: req.workspace!.id } }) : null;
  const cfg = writeConfigSchema.omit({ authValue: true }).parse({ url: "https://crm.example.com/leads/{{id}}", bodyTemplate: "{}", ...body.write });
  const r = previewWrite(cfg, lead ? { ...lead, crmId: lead.crmId ?? "CRM-1001" } : sampleLead);
  res.json({ ok: r.ok, message: r.message, method: r.method, url: r.url, body: r.body } satisfies WritePreviewDTO);
});
