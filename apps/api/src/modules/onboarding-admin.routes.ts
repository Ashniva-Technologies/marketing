/**
 * Client onboarding, the agency's side (/api/orgs/:orgId/onboarding): add a client (workspace +
 * checklist + link), follow each client's progress, mark steps, remind, manage the link, templates
 * and the agency's own ids for access requests.
 */
import {
  assertWithinLimit,
  audit,
  checkAllAccess,
  ensureTrackedSite,
  evaluateOnboarding,
  newOnboardingToken,
  sendOnboardingEmail,
  settingsFor,
  stepState,
  submitAccess,
  updateOnboarding,
} from "@ashniva/core";
import { prisma, type Prisma } from "@ashniva/db";
import {
  DEFAULT_REQUIRED_STEPS,
  createOnboardingClientSchema,
  onboardingAccessSchema,
  onboardingSettingsSchema,
  onboardingShareText,
  onboardingTemplateSchema,
  setOnboardingStepSchema,
  updateOnboardingClientSchema,
  whatsappShareUrl,
  ONBOARDING_STEP_KEYS,
  type OnboardingCreatedDTO,
  type OnboardingTemplateDTO,
  type OnboardingPlatform,
  type OnboardingStepKey,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, notFound, parse } from "../lib/errors";
import { brandFileContent, clientDTO, clientDetailDTO, linkOf, settingsDTO } from "../lib/onboarding";
import { uniqueSlug } from "../lib/slug";
import { requireActivePlanForWrites, requirePermission, requireVerifiedEmail } from "../middleware/auth";

export const onboardingAdminRouter = Router({ mergeParams: true });
const r = onboardingAdminRouter;
// Agency owners and admins (who manage workspaces) run onboarding.
r.use(requirePermission("workspaces:manage"), requireActivePlanForWrites);

const templateDTO = (t: { id: string; name: string; requiredSteps: string[]; platforms: string[]; isDefault: boolean }): OnboardingTemplateDTO => ({
  id: t.id,
  name: t.name,
  requiredSteps: t.requiredSteps.filter((s): s is OnboardingStepKey => (ONBOARDING_STEP_KEYS as readonly string[]).includes(s)),
  platforms: t.platforms as OnboardingPlatform[],
  isDefault: t.isDefault,
});

async function onboardingOf(req: Request) {
  const onb = await prisma.clientOnboarding.findFirst({
    where: { id: String(req.params.id), orgId: req.org!.id, workspace: { archivedAt: null } },
    include: { workspace: { select: { id: true, name: true } } },
  });
  if (!onb) throw notFound("Client onboarding");
  return onb;
}

async function detail(req: Request, id: string) {
  const onb = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id }, include: { workspace: { select: { id: true, name: true } } } });
  return clientDetailDTO(onb, req.org!, await settingsFor(req.org!.id));
}

// ───────── Clients ─────────

r.get("/", async (req, res) => {
  const [rows, settings, templates] = await Promise.all([
    prisma.clientOnboarding.findMany({ where: { orgId: req.org!.id, workspace: { archivedAt: null } }, include: { workspace: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } }),
    settingsFor(req.org!.id),
    prisma.onboardingTemplate.findMany({ where: { orgId: req.org!.id }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
  ]);
  const clients = await Promise.all(rows.map((o) => clientDTO(o, req.org!, settings)));
  res.json({ clients, templates: templates.map(templateDTO), settings: settingsDTO(settings) });
});

/** Adds a client: a new workspace, its checklist and the link (optionally emailed to the contact). */
r.post("/clients", async (req, res) => {
  const input = parse(createOnboardingClientSchema, req.body);
  const org = req.org!;
  const template = input.templateId
    ? await prisma.onboardingTemplate.findFirst({ where: { id: input.templateId, orgId: org.id } })
    : await prisma.onboardingTemplate.findFirst({ where: { orgId: org.id, isDefault: true } });
  if (input.templateId && !template) throw notFound("Template");
  if (input.sendEmail && !input.contactEmail) throw badRequest("Add the client's email to send the link.");
  if (input.sendEmail) {
    const me = await prisma.user.findUnique({ where: { id: req.userId! }, select: { emailVerifiedAt: true } });
    if (!me?.emailVerifiedAt) throw badRequest("Verify your own email address before emailing clients. You can still copy the link.");
  }
  const requiredSteps = input.requiredSteps ?? (template?.requiredSteps as OnboardingStepKey[] | undefined) ?? DEFAULT_REQUIRED_STEPS;
  const platforms = req.body?.platforms !== undefined ? input.platforms : ((template?.platforms as OnboardingPlatform[] | undefined) ?? input.platforms);
  const token = newOnboardingToken();

  const onb = await prisma.$transaction(async (tx) => {
    // Same lock as other workspace creation paths would need: two quick submits can't both pass the plan limit.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"workspaces:" + org.id}))`;
    await assertWithinLimit(org, "workspaces", tx);
    const slug = await uniqueSlug(input.name, async (s) => Boolean(await tx.workspace.findUnique({ where: { orgId_slug: { orgId: org.id, slug: s } } })));
    const ws = await tx.workspace.create({ data: { orgId: org.id, name: input.name, slug, currency: input.currency, timezone: input.timezone } });
    return tx.clientOnboarding.create({
      data: {
        orgId: org.id,
        workspaceId: ws.id,
        templateId: template?.id ?? null,
        requiredSteps,
        platforms,
        contactName: input.contactName,
        contactEmail: input.contactEmail,
        contactPhone: input.contactPhone,
        tokenHash: token.tokenHash,
        tokenEnc: token.tokenEnc,
        expiresAt: token.expiresAt,
        createdById: req.userId,
        access: Object.fromEntries(platforms.map((p) => [p, { status: "not_started" }])) as Prisma.InputJsonValue,
      },
      include: { workspace: { select: { id: true, name: true } } },
    });
  });
  if (input.website) {
    await ensureTrackedSite({ id: onb.workspaceId, orgId: org.id }, input.website, req.userId);
  }
  await audit({ orgId: org.id, workspaceId: onb.workspaceId, userId: req.userId, action: "workspace.created", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name });
  await audit({ orgId: org.id, workspaceId: onb.workspaceId, userId: req.userId, action: "onboarding.created", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name });

  const url = await linkOf(onb, org);
  const shareText = onboardingShareText({ agencyName: org.brandName || org.name, contactName: input.contactName, clientName: input.name, url });
  const emailed = input.sendEmail ? await sendOnboardingEmail(onb.id) : false;
  const body: OnboardingCreatedDTO = { client: await clientDTO(onb, org, await settingsFor(org.id)), url, shareText, whatsappUrl: whatsappShareUrl(shareText, input.contactPhone), emailed };
  res.status(201).json(body);
});

r.get("/clients/:id", async (req, res) => {
  const onb = await onboardingOf(req);
  res.json(await detail(req, onb.id));
});

r.patch("/clients/:id", async (req, res) => {
  const onb = await onboardingOf(req);
  const input = parse(updateOnboardingClientSchema, req.body);
  const sent = (req.body ?? {}) as Record<string, unknown>;
  await updateOnboarding(onb.id, ({ access }) => {
    const platforms = input.platforms;
    if (platforms) for (const p of platforms) access[p] ??= { status: "not_started" };
    return {
      access,
      data: {
        ...("contactName" in sent ? { contactName: input.contactName } : {}),
        ...("contactEmail" in sent ? { contactEmail: input.contactEmail } : {}),
        ...("contactPhone" in sent ? { contactPhone: input.contactPhone } : {}),
        ...(input.requiredSteps ? { requiredSteps: input.requiredSteps } : {}),
        ...(platforms ? { platforms } : {}),
        ...(input.remindersEnabled !== undefined ? { remindersEnabled: input.remindersEnabled } : {}),
      },
    };
  });
  await evaluateOnboarding(onb.id);
  await audit({ orgId: req.org!.id, workspaceId: onb.workspaceId, userId: req.userId, action: "onboarding.updated", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name });
  res.json(await detail(req, onb.id));
});

/** Marks a step done, skipped or back to to-do (the agency's word wins over the automatic checks). */
r.put("/clients/:id/steps/:step", async (req, res) => {
  const onb = await onboardingOf(req);
  const step = parse(z.enum(ONBOARDING_STEP_KEYS), req.params.step);
  const input = parse(setOnboardingStepSchema, req.body);
  await updateOnboarding(onb.id, ({ steps }) => ({ steps: { ...steps, [step]: stepState(input.status, "agency", input.note) } }));
  await evaluateOnboarding(onb.id);
  await audit({ orgId: req.org!.id, workspaceId: onb.workspaceId, userId: req.userId, action: "onboarding.step_set", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name, changes: { [step]: { from: null, to: input.status } } });
  res.json(await detail(req, onb.id));
});

/** New link (the old one stops working), valid for another ONBOARDING_LINK_DAYS days. */
r.post("/clients/:id/link", async (req, res) => {
  const onb = await onboardingOf(req);
  const token = newOnboardingToken();
  await prisma.clientOnboarding.update({ where: { id: onb.id }, data: { tokenHash: token.tokenHash, tokenEnc: token.tokenEnc, expiresAt: token.expiresAt, revokedAt: null } });
  await audit({ orgId: req.org!.id, workspaceId: onb.workspaceId, userId: req.userId, action: "onboarding.link_renewed", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name });
  res.json(await detail(req, onb.id));
});

r.delete("/clients/:id/link", async (req, res) => {
  const onb = await onboardingOf(req);
  await prisma.clientOnboarding.update({ where: { id: onb.id }, data: { revokedAt: new Date() } });
  await audit({ orgId: req.org!.id, workspaceId: onb.workspaceId, userId: req.userId, action: "onboarding.link_revoked", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name });
  res.json(await detail(req, onb.id));
});

/** Emails the link now (to the saved contact, or another address); also used as a manual reminder. */
r.post("/clients/:id/send", requireVerifiedEmail, async (req, res) => {
  const onb = await onboardingOf(req);
  const { email, reminder } = parse(z.object({ email: z.string().trim().toLowerCase().email().optional(), reminder: z.boolean().default(false) }), req.body ?? {});
  if (onb.revokedAt || onb.expiresAt <= new Date()) throw badRequest("The link is revoked or expired. Create a new link first.");
  if (!email && !onb.contactEmail) throw badRequest("Add the client's email first.");
  await sendOnboardingEmail(onb.id, { to: email, reminder });
  if (reminder) await prisma.clientOnboarding.update({ where: { id: onb.id }, data: { remindersSent: { increment: 1 }, lastReminderAt: new Date() } });
  await audit({ orgId: req.org!.id, workspaceId: onb.workspaceId, userId: req.userId, action: reminder ? "onboarding.reminded" : "onboarding.link_sent", entityType: "workspace", entityId: onb.workspaceId, entityName: email ?? onb.contactEmail });
  res.json(await detail(req, onb.id));
});

/** The agency enters account ids itself (e.g. from a call) and sends the requests. */
r.put("/clients/:id/access", async (req, res) => {
  const onb = await onboardingOf(req);
  const input = parse(onboardingAccessSchema, req.body);
  await submitAccess(onb.id, { meta: input.meta, google: input.google, manual: input.manual });
  res.json(await detail(req, onb.id));
});

r.post("/clients/:id/access/check", async (req, res) => {
  const onb = await onboardingOf(req);
  await checkAllAccess(onb.id);
  res.json(await detail(req, onb.id));
});

r.get("/clients/:id/files/:fileId", async (req, res) => {
  const onb = await onboardingOf(req);
  const file = await prisma.onboardingFile.findFirst({ where: { id: String(req.params.fileId), onboardingId: onb.id } });
  const content = file ? await brandFileContent(file) : null;
  if (!file || !content) throw notFound("File");
  const inline = ["image/png", "image/jpeg", "image/webp"].includes(file.mimeType);
  res.set({
    "Content-Type": file.mimeType,
    "Cache-Control": "private, max-age=300",
    "Content-Security-Policy": "default-src 'none'",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.name.replace(/[^\w.\- ]/g, "_")}"`,
  });
  res.send(content.data);
});

/** Ends the checklist (the workspace stays). */
r.delete("/clients/:id", async (req, res) => {
  const onb = await onboardingOf(req);
  await prisma.clientOnboarding.delete({ where: { id: onb.id } });
  await audit({ orgId: req.org!.id, workspaceId: onb.workspaceId, userId: req.userId, action: "onboarding.removed", entityType: "workspace", entityId: onb.workspaceId, entityName: onb.workspace.name });
  res.status(204).end();
});

// ───────── Templates ─────────

r.post("/templates", async (req, res) => {
  const input = parse(onboardingTemplateSchema, req.body);
  const orgId = req.org!.id;
  if ((await prisma.onboardingTemplate.count({ where: { orgId } })) >= 20) throw badRequest("You can keep up to 20 templates.");
  const t = await prisma.$transaction(async (tx) => {
    if (input.isDefault) await tx.onboardingTemplate.updateMany({ where: { orgId }, data: { isDefault: false } });
    return tx.onboardingTemplate.create({ data: { orgId, ...input } });
  });
  await audit({ orgId, userId: req.userId, action: "onboarding.template_created", entityType: "onboarding_template", entityId: t.id, entityName: t.name });
  res.status(201).json(templateDTO(t));
});

r.put("/templates/:templateId", async (req, res) => {
  const input = parse(onboardingTemplateSchema, req.body);
  const orgId = req.org!.id;
  const found = await prisma.onboardingTemplate.findFirst({ where: { id: String(req.params.templateId), orgId } });
  if (!found) throw notFound("Template");
  const t = await prisma.$transaction(async (tx) => {
    if (input.isDefault) await tx.onboardingTemplate.updateMany({ where: { orgId, id: { not: found.id } }, data: { isDefault: false } });
    return tx.onboardingTemplate.update({ where: { id: found.id }, data: input });
  });
  await audit({ orgId, userId: req.userId, action: "onboarding.template_updated", entityType: "onboarding_template", entityId: t.id, entityName: t.name });
  res.json(templateDTO(t));
});

r.delete("/templates/:templateId", async (req, res) => {
  const orgId = req.org!.id;
  const found = await prisma.onboardingTemplate.findFirst({ where: { id: String(req.params.templateId), orgId } });
  if (!found) throw notFound("Template");
  // Clients already started keep their own copy of the required steps.
  await prisma.onboardingTemplate.delete({ where: { id: found.id } });
  await audit({ orgId, userId: req.userId, action: "onboarding.template_deleted", entityType: "onboarding_template", entityId: found.id, entityName: found.name });
  res.status(204).end();
});

// ───────── Settings ─────────

r.get("/settings", async (req, res) => {
  res.json(settingsDTO(await settingsFor(req.org!.id)));
});

r.put("/settings", async (req, res) => {
  const input = parse(onboardingSettingsSchema, req.body);
  const orgId = req.org!.id;
  for (const [platform, id] of [["META", input.metaConnectionId], ["GOOGLE", input.googleConnectionId]] as const) {
    if (id && !(await prisma.platformConnection.findFirst({ where: { id, orgId, platform }, select: { id: true } }))) throw badRequest(`Pick one of your ${platform === "META" ? "Meta" : "Google"} logins.`);
  }
  const saved = await prisma.onboardingSettings.upsert({ where: { orgId }, create: { orgId, ...input }, update: input });
  await audit({ orgId, userId: req.userId, action: "onboarding.settings_updated", entityType: "organization", entityId: orgId, entityName: req.org!.name });
  res.json(settingsDTO(saved));
});

/** Logins the agency can send access requests from (picked in settings). */
r.get("/connections", async (req, res) => {
  const rows = await prisma.platformConnection.findMany({
    where: { orgId: req.org!.id, platform: { in: ["META", "GOOGLE"] }, status: "ACTIVE" },
    select: { id: true, platform: true, externalUserName: true, mode: true },
    orderBy: { createdAt: "asc" },
  });
  res.json(rows.map((c) => ({ id: c.id, platform: c.platform, name: c.externalUserName ?? c.platform, sample: c.mode === "DEMO" })));
});
