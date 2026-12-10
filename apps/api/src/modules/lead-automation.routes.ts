/**
 * Speed to lead and lead quality, inside a workspace (mounted under /api/workspaces/:workspaceId):
 *   GET  /lead-routing                      settings, routing rules and members (with open lead counts)
 *   PUT  /lead-settings                     routing / SLA / instant replies / spam settings
 *   POST /lead-routing/rules, PATCH|DELETE /lead-routing/rules/:ruleId, POST /lead-routing/rules/order
 *   PUT  /lead-routing/members/:userId      away, open-lead cap, working hours
 *   GET  /lead-speed?from&to                speed-to-lead metrics per member and campaign
 *   PATCH /leads/:leadId/assign             give a lead to a member (or nobody)
 *   PATCH /leads/:leadId/quality            label a lead Valid / Suspicious / Spam by hand, or "auto" to check again
 *   POST /leads/:leadId/contacted           record a first contact made outside the app (a phone call, say)
 */
import { assessLeadQuality, assignLead, audit, leadMembers, markFirstContact, openLeadCounts, pickAssignee, queueLeadConversions, whatsappAccountsOf } from "@ashniva/core";
import { prisma, Prisma, type Lead } from "@ashniva/db";
import {
  DEFAULT_LEAD_SETTINGS,
  LEAD_QUALITIES,
  leadSettingsSchema,
  median,
  routingMemberSchema,
  routingRuleSchema,
  whatsappNumberLabel,
  type LeadRoutingResponse,
  type LeadSettingsDTO,
  type LeadSpeedResponse,
  type RoutingCondition,
  type RoutingRuleDTO,
  type SpeedRow,
  type WorkingHours,
} from "@ashniva/shared";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";
import { dayStart, nextDay, toDTO, updaters } from "./leads.routes";

export const leadAutomationRouter = Router({ mergeParams: true });

const MAX_RULES = 30;

const settingsDTO = (s: { [K in keyof LeadSettingsDTO]?: unknown } | null): LeadSettingsDTO => {
  const out = { ...DEFAULT_LEAD_SETTINGS };
  if (!s) return out;
  for (const k of Object.keys(out) as (keyof LeadSettingsDTO)[]) if (s[k] !== undefined) (out as Record<string, unknown>)[k] = s[k];
  if (!Array.isArray(out.whatsappCampaignNumbers)) out.whatsappCampaignNumbers = [];
  return out;
};

const ruleDTO = (r: { id: string; name: string; position: number; enabled: boolean; conditions: Prisma.JsonValue; userIds: string[]; whatsappAccountId: string | null }): RoutingRuleDTO => ({
  id: r.id,
  name: r.name,
  position: r.position,
  enabled: r.enabled,
  conditions: r.conditions as unknown as RoutingCondition[],
  userIds: r.userIds,
  whatsappAccountId: r.whatsappAccountId,
});

/** A WhatsApp number picked for a rule or campaign must be connected to this workspace. */
async function checkNumbers(req: Request, accountIds: (string | null | undefined)[]) {
  const ids = [...new Set(accountIds.filter((id): id is string => !!id))];
  if (!ids.length) return;
  const found = await prisma.whatsAppAccount.count({ where: { id: { in: ids }, workspaceId: req.workspace!.id } });
  if (found !== ids.length) throw badRequest("Pick a WhatsApp number connected to this workspace.");
}

async function routingState(req: Request): Promise<LeadRoutingResponse> {
  const ws = req.workspace!;
  const [settings, rules, members, prefs, open, accounts] = await Promise.all([
    prisma.leadSettings.findUnique({ where: { workspaceId: ws.id } }),
    prisma.leadRoutingRule.findMany({ where: { workspaceId: ws.id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    leadMembers(ws.id, ws.orgId),
    prisma.leadRoutingMember.findMany({ where: { workspaceId: ws.id } }),
    openLeadCounts(ws.id),
    whatsappAccountsOf(ws.id),
  ]);
  const prefBy = new Map(prefs.map((p) => [p.userId, p]));
  return {
    settings: settingsDTO(settings),
    rules: rules.map(ruleDTO),
    members: members.map((m) => ({
      userId: m.userId,
      name: m.name,
      email: m.email,
      role: m.role,
      away: prefBy.get(m.userId)?.away ?? false,
      maxOpenLeads: prefBy.get(m.userId)?.maxOpenLeads ?? null,
      workingHours: (prefBy.get(m.userId)?.workingHours ?? null) as WorkingHours | null,
      openLeads: open.get(m.userId) ?? 0,
    })),
    timezone: ws.timezone,
    whatsappConnected: accounts.length > 0,
    whatsappNumbers: accounts.map((a) => ({ id: a.id, label: whatsappNumberLabel(a), isDefault: a.isDefault })),
  };
}

leadAutomationRouter.get("/lead-routing", requirePermission("data:view"), async (req, res) => {
  res.json(await routingState(req));
});

/** Member ids must belong to people who can work leads here. */
async function checkMembers(req: Request, userIds: string[]) {
  const allowed = new Set((await leadMembers(req.workspace!.id, req.workspace!.orgId)).map((m) => m.userId));
  const bad = userIds.filter((id) => !allowed.has(id));
  if (bad.length) throw badRequest("Pick members who can manage leads in this workspace (owners, admins, and managers assigned to it).");
}

leadAutomationRouter.put("/lead-settings", requirePermission("leads:manage"), async (req, res) => {
  const input = parse(leadSettingsSchema, req.body);
  if (input.escalateToUserIds.length) await checkMembers(req, input.escalateToUserIds);
  await checkNumbers(req, input.whatsappCampaignNumbers.map((m) => m.accountId));
  if (input.whatsappCampaignNumbers.length) {
    const ids = input.whatsappCampaignNumbers.map((m) => m.campaignId);
    const found = await prisma.campaign.count({ where: { id: { in: ids }, adAccount: { workspaceId: req.workspace!.id } } });
    if (found !== new Set(ids).size) throw badRequest("Pick campaigns of this workspace.");
  }
  if (input.whatsappAutoReply && !(await prisma.whatsAppAccount.findFirst({ where: { workspaceId: req.workspace!.id }, select: { id: true } }))) {
    throw badRequest("Connect the workspace's WhatsApp number first (Leads → WhatsApp inbox → Set up).");
  }
  const before = await prisma.leadSettings.findUnique({ where: { workspaceId: req.workspace!.id } });
  const row = { ...input, whatsappCampaignNumbers: input.whatsappCampaignNumbers as Prisma.InputJsonValue };
  await prisma.leadSettings.upsert({ where: { workspaceId: req.workspace!.id }, create: { workspaceId: req.workspace!.id, ...row }, update: row });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const was = settingsDTO(before);
  for (const k of Object.keys(input) as (keyof LeadSettingsDTO)[]) if (JSON.stringify(was[k]) !== JSON.stringify(input[k])) changes[k] = { from: was[k], to: input[k] };
  if (Object.keys(changes).length) {
    await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_settings.updated", entityType: "workspace", entityId: req.workspace!.id, entityName: req.workspace!.name, changes, ip: req.ip });
  }
  res.json(await routingState(req));
});

leadAutomationRouter.post("/lead-routing/rules", requirePermission("leads:manage"), async (req, res) => {
  const input = parse(routingRuleSchema, req.body);
  await checkMembers(req, input.userIds);
  await checkNumbers(req, [input.whatsappAccountId]);
  const count = await prisma.leadRoutingRule.count({ where: { workspaceId: req.workspace!.id } });
  if (count >= MAX_RULES) throw badRequest(`A workspace can have up to ${MAX_RULES} routing rules.`);
  const rule = await prisma.leadRoutingRule.create({
    data: {
      workspaceId: req.workspace!.id,
      name: input.name,
      enabled: input.enabled,
      conditions: input.conditions as Prisma.InputJsonValue,
      userIds: [...new Set(input.userIds)],
      whatsappAccountId: input.whatsappAccountId ?? null,
      position: count,
    },
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_routing.rule_created", entityType: "lead_routing_rule", entityId: rule.id, entityName: rule.name, ip: req.ip });
  res.status(201).json(ruleDTO(rule));
});

leadAutomationRouter.patch("/lead-routing/rules/:ruleId", requirePermission("leads:manage"), async (req, res) => {
  const input = parse(routingRuleSchema.partial(), req.body);
  const rule = await prisma.leadRoutingRule.findFirst({ where: { id: String(req.params.ruleId), workspaceId: req.workspace!.id } });
  if (!rule) throw notFound("Routing rule");
  if (input.userIds) await checkMembers(req, input.userIds);
  await checkNumbers(req, [input.whatsappAccountId]);
  const updated = await prisma.leadRoutingRule.update({
    where: { id: rule.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.conditions !== undefined ? { conditions: input.conditions as Prisma.InputJsonValue } : {}),
      ...(input.userIds !== undefined ? { userIds: [...new Set(input.userIds)] } : {}),
      ...(input.whatsappAccountId !== undefined ? { whatsappAccountId: input.whatsappAccountId } : {}),
    },
  });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_routing.rule_updated", entityType: "lead_routing_rule", entityId: rule.id, entityName: updated.name, ip: req.ip });
  res.json(ruleDTO(updated));
});

leadAutomationRouter.delete("/lead-routing/rules/:ruleId", requirePermission("leads:manage"), async (req, res) => {
  const rule = await prisma.leadRoutingRule.findFirst({ where: { id: String(req.params.ruleId), workspaceId: req.workspace!.id } });
  if (!rule) throw notFound("Routing rule");
  await prisma.leadRoutingRule.delete({ where: { id: rule.id } });
  await audit({ orgId: req.org!.id, workspaceId: req.workspace!.id, userId: req.userId, action: "lead_routing.rule_deleted", entityType: "lead_routing_rule", entityId: rule.id, entityName: rule.name, ip: req.ip });
  res.status(204).end();
});

/** New order of the rules: the first matching rule wins. */
leadAutomationRouter.post("/lead-routing/rules/order", requirePermission("leads:manage"), async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().min(1).max(50)).max(MAX_RULES) }), req.body);
  const rules = await prisma.leadRoutingRule.findMany({ where: { workspaceId: req.workspace!.id }, select: { id: true } });
  const known = new Set(rules.map((r) => r.id));
  if (ids.length !== known.size || ids.some((id) => !known.has(id)) || new Set(ids).size !== ids.length) throw badRequest("Send every rule of this workspace once.");
  await prisma.$transaction(ids.map((id, position) => prisma.leadRoutingRule.update({ where: { id }, data: { position } })));
  res.json(await routingState(req));
});

leadAutomationRouter.put("/lead-routing/members/:userId", requirePermission("leads:manage"), async (req, res) => {
  const userId = String(req.params.userId);
  const input = parse(routingMemberSchema, req.body);
  await checkMembers(req, [userId]);
  const data = { away: input.away, maxOpenLeads: input.maxOpenLeads, workingHours: input.workingHours ? (input.workingHours as Prisma.InputJsonValue) : Prisma.DbNull };
  await prisma.leadRoutingMember.upsert({
    where: { workspaceId_userId: { workspaceId: req.workspace!.id, userId } },
    create: { workspaceId: req.workspace!.id, userId, ...data },
    update: data,
  });
  res.json(await routingState(req));
});

// ───────── Metrics ─────────

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const speedQuery = z.object({ from: isoDate, to: isoDate }).refine((v) => v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, { message: "Choose a date range of up to 366 days.", path: ["from"] });

/** Leads whose SLA clock started in the range: how fast the team reached them. Spam is left out. */
leadAutomationRouter.get("/lead-speed", requirePermission("data:view"), async (req, res) => {
  const q = parse(speedQuery, req.query);
  const ws = req.workspace!;
  const settings = await prisma.leadSettings.findUnique({ where: { workspaceId: ws.id }, select: { slaMinutes: true } });
  const sla = [...(settings?.slaMinutes ?? DEFAULT_LEAD_SETTINGS.slaMinutes)].sort((a, b) => a - b)[0] ?? 5;
  const leads = await prisma.lead.findMany({
    where: { workspaceId: ws.id, slaStartAt: { gte: dayStart(q.from, ws.timezone), lt: dayStart(nextDay(q.to), ws.timezone) }, quality: { not: "SPAM" } },
    select: { id: true, name: true, email: true, phone: true, status: true, platform: true, assignedToId: true, campaignId: true, campaignName: true, slaStartAt: true, firstContactedAt: true },
    orderBy: { slaStartAt: "asc" },
    take: 20_000,
  });
  const now = Date.now();
  const userIds = [...new Set(leads.flatMap((l) => (l.assignedToId ? [l.assignedToId] : [])))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));

  const row = (id: string | null, name: string, group: typeof leads): SpeedRow => {
    const minutes = group.flatMap((l) => (l.firstContactedAt ? [Math.max(0, (l.firstContactedAt.getTime() - l.slaStartAt!.getTime()) / 60_000)] : []));
    // A lead still waiting past the SLA counts as missed; one still inside it isn't judged yet.
    const judged = group.filter((l) => l.firstContactedAt || now - l.slaStartAt!.getTime() > sla * 60_000);
    const within = minutes.filter((m) => m <= sla).length;
    const med = median(minutes);
    return { id, name, leads: group.length, contacted: minutes.length, medianMinutes: med == null ? null : Math.round(med * 10) / 10, withinSla: judged.length ? within / judged.length : null };
  };
  const groupBy = (key: (l: (typeof leads)[number]) => string) => {
    const m = new Map<string, typeof leads>();
    for (const l of leads) m.set(key(l), [...(m.get(key(l)) ?? []), l]);
    return m;
  };
  const byMember = [...groupBy((l) => l.assignedToId ?? "").entries()].map(([id, g]) => row(id || null, id ? (users.get(id) ?? "Former member") : "Unassigned", g));
  const byCampaign = [...groupBy((l) => l.campaignId ?? l.campaignName ?? "").entries()].map(([id, g]) => row(g[0]!.campaignId, g[0]!.campaignName ?? "No campaign", g)).sort((a, b) => b.leads - a.leads).slice(0, 25);
  const body: LeadSpeedResponse = {
    slaMinutes: sla,
    overall: row(null, "All leads", leads),
    byMember: byMember.sort((a, b) => b.leads - a.leads),
    byCampaign,
    waiting: leads
      .filter((l) => !l.firstContactedAt && l.status === "NEW")
      .slice(0, 20)
      .map((l) => ({ id: l.id, platform: l.platform ?? "CRM", name: l.name?.trim() || l.email || l.phone || "Unnamed lead", assignedTo: l.assignedToId ? (users.get(l.assignedToId) ?? "Former member") : null, minutes: Math.floor((now - l.slaStartAt!.getTime()) / 60_000) })),
  };
  res.json(body);
});

// ───────── One lead ─────────

async function leadOf(req: Request): Promise<Lead> {
  const lead = await prisma.lead.findFirst({ where: { id: String(req.params.leadId), workspaceId: req.workspace!.id } });
  if (!lead) throw notFound("Lead");
  return lead;
}

/** One lead as the list shows it, for links that open a lead outside the list's dates (estimated cost left out). */
leadAutomationRouter.get("/leads/:leadId/detail", requirePermission("data:view"), async (req, res) => {
  const lead = await leadOf(req);
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.workspace!.id }, select: { currency: true } });
  res.json(toDTO(lead, null, ws.currency, await updaters([lead])));
});
const nameOf = (l: Lead) => l.name?.trim() || l.email?.trim() || l.phone?.trim() || "Unnamed lead";

leadAutomationRouter.patch("/leads/:leadId/assign", requirePermission("leads:manage"), async (req, res) => {
  const { userId, auto } = parse(z.object({ userId: z.string().min(1).max(50).nullable().optional(), auto: z.literal(true).optional() }).strict(), req.body);
  const lead = await leadOf(req);
  let target = userId ?? null;
  let ruleId: string | null = null;
  if (auto) {
    // "Route now": the routing rules pick, as on arrival.
    const pick = await pickAssignee(lead, req.workspace!.timezone, req.workspace!.orgId);
    if (!pick) throw badRequest("No routing rule matches this lead, or every member it names is away or at their cap.");
    target = pick.userId;
    ruleId = pick.ruleId;
  } else if (target) await checkMembers(req, [target]);
  if (target === lead.assignedToId) return void res.json({ assignedToId: target });
  await assignLead(lead, target, { ruleId, notifyAssignee: target !== req.userId });
  await audit({
    orgId: req.org!.id,
    workspaceId: req.workspace!.id,
    userId: req.userId,
    action: "lead.assigned",
    entityType: "lead",
    entityId: lead.id,
    entityName: nameOf(lead),
    changes: { assignedToId: { from: lead.assignedToId, to: target } },
    ip: req.ip,
  });
  res.json({ assignedToId: target });
});

leadAutomationRouter.patch("/leads/:leadId/quality", requirePermission("leads:manage"), async (req, res) => {
  const { quality } = parse(z.object({ quality: z.enum([...LEAD_QUALITIES, "auto"]) }).strict(), req.body);
  const lead = await leadOf(req);
  let next: Lead;
  if (quality === "auto") {
    await prisma.lead.update({ where: { id: lead.id }, data: { qualityOverride: false } });
    await assessLeadQuality(lead.id);
    next = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
  } else {
    next = await prisma.lead.update({ where: { id: lead.id }, data: { quality, qualityOverride: true } });
  }
  if (next.quality !== lead.quality) {
    await audit({
      orgId: req.org!.id,
      workspaceId: req.workspace!.id,
      userId: req.userId,
      action: "lead.quality_changed",
      entityType: "lead",
      entityId: lead.id,
      entityName: nameOf(lead),
      changes: { quality: { from: lead.quality, to: next.quality } },
      ip: req.ip,
    });
    if (next.quality === "SPAM") {
      // Marked spam: anything still waiting to go to an ad platform stays here.
      await prisma.conversionEvent.updateMany({ where: { leadId: lead.id, status: "QUEUED" }, data: { status: "SKIPPED", error: "The lead was marked as spam." } });
      await queueLeadConversions([lead.id]).catch((err) => console.error("[conversions] spam signal not queued", lead.id, err));
    } else if (lead.quality === "SPAM") {
      // No longer spam: its current stage can go now.
      await queueLeadConversions([lead.id], lead.status === "NEW" ? lead.createdTime : new Date()).catch((err) => console.error("[conversions] lead not queued", lead.id, err));
    }
  }
  res.json({ quality: next.quality, qualityScore: next.qualityScore, qualityReasons: next.qualityReasons, qualityOverride: next.qualityOverride });
});

leadAutomationRouter.post("/leads/:leadId/contacted", requirePermission("leads:manage"), async (req, res) => {
  const { via } = parse(z.object({ via: z.enum(["call", "manual"]).default("manual") }).strict(), req.body ?? {});
  const lead = await leadOf(req);
  const first = await markFirstContact(lead.id, via);
  const saved = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id }, select: { firstContactedAt: true, firstContactVia: true } });
  res.status(first ? 201 : 200).json({ firstContactedAt: saved.firstContactedAt?.toISOString() ?? null, firstContactVia: saved.firstContactVia });
});
