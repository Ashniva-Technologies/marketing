/**
 * Playbooks: saving a workspace's setup as a reusable template, and applying one to another workspace.
 *
 * Applying is planned first (the preview: what will be created, renamed, skipped or can't be made), then
 * carried out in one transaction. Everything is created as a draft or switched off: drafts stay drafts,
 * rules and routing are off, landing pages are unpublished, client updates are off without contacts.
 */
import { goalsFor, monthOf, dayIn } from "@ashniva/core";
import { prisma, type Prisma, type Workspace } from "@ashniva/db";
import {
  DEFAULT_LEAD_SETTINGS,
  PLAYBOOK_ITEMS_MAX,
  allVariables,
  budgetsToShares,
  builderSpec,
  builtinPlaybook,
  draftMediaIds,
  fillPlaceholders,
  isBuilderDraft,
  landingContentSchema,
  LANDING_PAGES_MAX,
  leadSettingsSchema,
  nextFreeName,
  nextFreeSlug,
  planHasFeature,
  playbookContentSchema,
  playbookItems,
  playbookRuleInput,
  placeholdersIn,
  resolveVariables,
  slugify,
  toPlaceholders,
  PLATFORM_INFO,
  type BuilderDraft,
  type PlanId,
  type PlaybookConflictChoice,
  type PlaybookContent,
  type PlaybookItemRef,
  type PlaybookPlanItem,
  type PlaybookPreviewDTO,
  type PlaybookVariable,
  type PlaybookCaptureInput,
  type Platform,
  type VariableValues,
} from "@ashniva/shared";
import { z } from "zod";
import { badRequest } from "./errors";

const json = (v: unknown) => v as Prisma.InputJsonValue;
const ROUTING_RULES_MAX = 30;
const ONBOARDING_TEMPLATES_MAX = 20;

// ───────── Saving (capture) ─────────

type CaptureInclude = z.output<typeof import("@ashniva/shared").playbookCaptureSchema>["include"];
type CapturePlaceholders = NonNullable<PlaybookCaptureInput["placeholders"]>;

/** Removes creative-library ids (they belong to the source workspace) and the ad account from a builder draft. */
function portableDraft(payload: BuilderDraft): Record<string, unknown> {
  const spec = builderSpec(payload.platform);
  const media = new Set(spec ? draftMediaIds(spec, payload) : []);
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.filter((x) => !(typeof x === "string" && media.has(x))).map(strip);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, strip(x)]));
    return v;
  };
  return { ...(strip(payload) as Record<string, unknown>), adAccountId: "" };
}

/** Reads the chosen parts of a workspace as playbook content, with the client's own words turned into placeholders. */
export async function captureContent(orgId: string, ws: Workspace, include: CaptureInclude, literals: CapturePlaceholders): Promise<PlaybookContent> {
  const [drafts, rules, pages, settings, routingRules, destinations, template, updates] = await Promise.all([
    include.draftIds.length ? prisma.campaignDraft.findMany({ where: { id: { in: include.draftIds }, workspaceId: ws.id }, orderBy: { createdAt: "asc" } }) : [],
    include.ruleIds.length ? prisma.rule.findMany({ where: { id: { in: include.ruleIds }, workspaceId: ws.id }, orderBy: { createdAt: "asc" } }) : [],
    include.landingPageIds.length ? prisma.landingPage.findMany({ where: { id: { in: include.landingPageIds }, workspaceId: ws.id }, orderBy: { createdAt: "asc" } }) : [],
    include.routing ? prisma.leadSettings.findUnique({ where: { workspaceId: ws.id } }) : null,
    include.routing ? prisma.leadRoutingRule.findMany({ where: { workspaceId: ws.id }, orderBy: { position: "asc" }, take: PLAYBOOK_ITEMS_MAX.routingRules }) : [],
    include.conversions ? prisma.conversionDestination.findMany({ where: { workspaceId: ws.id } }) : [],
    include.onboardingTemplateId ? prisma.onboardingTemplate.findFirst({ where: { id: include.onboardingTemplateId, orgId } }) : null,
    include.clientUpdates ? prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id } }) : null,
  ]);
  if (include.draftIds.length !== drafts.length || include.ruleIds.length !== rules.length || include.landingPageIds.length !== pages.length) {
    throw badRequest("Some of the chosen items aren't in that workspace any more. Reload and try again.");
  }
  if (include.onboardingTemplateId && !template) throw badRequest("Pick an onboarding template of this organization.");

  const s = settings ?? null;
  let content: PlaybookContent = {
    drafts: drafts.flatMap((d, i) => (isBuilderDraft(d.payload) ? [{ key: `d${i + 1}`, name: d.name, platform: d.payload.platform, payload: budgetsToShares(portableDraft(d.payload), literals.monthly_budget) }] : [])),
    rules: rules.map((r, i) => ({
      key: `r${i + 1}`,
      name: r.name,
      rule: {
        scope: { ...((r.scope as Record<string, unknown>) ?? {}), campaignIds: [] },
        conditionLogic: r.conditionLogic,
        conditions: r.conditions,
        actions: r.actions,
        lookbackDays: r.lookbackDays,
        frequency: r.frequency,
        cooldownHours: r.cooldownHours,
        requireApproval: r.requireApproval,
      },
    })),
    routing: include.routing
      ? {
          settings: {
            slaMinutes: s?.slaMinutes.length ? s.slaMinutes : DEFAULT_LEAD_SETTINGS.slaMinutes,
            whatsappTemplate: s?.whatsappTemplate ?? null,
            whatsappLanguage: s?.whatsappLanguage ?? "en",
            whatsappTemplateName: s?.whatsappTemplateName ?? false,
            whatsappRequireConsent: s?.whatsappRequireConsent ?? false,
            emailSubject: s?.emailSubject ?? null,
            emailBody: s?.emailBody ?? null,
            duplicateWindowHours: s?.duplicateWindowHours ?? 24,
            spamSignal: s?.spamSignal ?? false,
            wasRoutingOn: s?.routingEnabled ?? false,
            wasSlaOn: s?.slaEnabled ?? false,
            wasWhatsappReplyOn: s?.whatsappAutoReply ?? false,
            wasEmailReplyOn: s?.emailAutoReply ?? false,
          },
          rules: routingRules.map((r, i) => ({ key: `rr${i + 1}`, name: r.name, conditions: (r.conditions as never) ?? [], userIds: r.userIds })),
        }
      : null,
    landingPages: pages.map((p, i) => ({ key: `p${i + 1}`, title: p.title, slug: p.slug, content: p.content as Record<string, unknown> })),
    conversions: destinations.map((d) => ({ platform: d.platform as Platform, mappings: d.mappings as never })),
    alerts: include.alerts ? { anomalyEnabled: ws.anomalyEnabled, anomalySpikeRatio: ws.anomalySpikeRatio, anomalyDeadDays: ws.anomalyDeadDays, digestDaily: ws.digestDaily, digestWeekly: ws.digestWeekly } : null,
    onboarding: template ? { name: template.name, requiredSteps: template.requiredSteps as never, platforms: template.platforms as never } : null,
    clientUpdates: updates
      ? {
          frequency: updates.frequency as never,
          dayOfWeek: updates.dayOfWeek,
          dayOfMonth: updates.dayOfMonth,
          hour: updates.hour,
          minute: updates.minute as never,
          language: updates.language as never,
          reviewMode: updates.reviewMode as never,
          channels: updates.channels as never,
          milestones: updates.milestones as never,
        }
      : null,
  };
  content = toPlaceholders(content, [
    { key: "client_name", value: literals.client_name },
    { key: "city", value: literals.city },
    { key: "website_url", value: literals.website_url },
    { key: "landing_url", value: literals.landing_url },
  ]);
  const parsed = playbookContentSchema.safeParse(content);
  if (!parsed.success) throw badRequest(`This setup can't be saved as a playbook: ${parsed.error.issues[0]?.message ?? "invalid content"}.`);
  if (playbookItems(parsed.data).length === 0) throw badRequest("Pick at least one thing to save.");
  return parsed.data;
}

/** What the save dialog suggests turning into placeholders, read from the workspace. */
export async function placeholderSuggestions(ws: Workspace) {
  const [profile, goals] = await Promise.all([
    prisma.clientBusinessProfile.findUnique({ where: { workspaceId: ws.id }, select: { city: true, website: true } }),
    goalsFor(ws.id, monthOf(dayIn(new Date(), ws.timezone))),
  ]);
  return { client_name: ws.name, city: profile?.city ?? null, website_url: profile?.website ?? null, landing_url: null, monthly_budget: goals.goals.spend ?? null };
}

// ───────── Applying ─────────

interface PlanOp {
  item: PlaybookPlanItem;
  run: (tx: Prisma.TransactionClient) => Promise<{ id: string | null; href: string | null }>;
}

export interface PlannedApply {
  preview: PlaybookPreviewDTO;
  ops: PlanOp[];
}

const SINGLE: PlaybookConflictChoice[] = ["skip", "replace"];
const LIST: PlaybookConflictChoice[] = ["skip", "rename"];
const platformName = (p: Platform) => PLATFORM_INFO[p]?.name ?? p;

/**
 * Plans applying `content` to workspace `ws`: fills placeholders, checks each item and decides what happens
 * where something already exists. Nothing is written; `ops` carries the writes for `applyPlan`.
 */
export async function planApply(opts: {
  org: { id: string; plan: string };
  ws: Workspace;
  userId: string;
  playbookId: string;
  version: number;
  content: PlaybookContent;
  variables: PlaybookVariable[];
  raw: VariableValues;
  exclude: string[];
  conflicts: Record<string, PlaybookConflictChoice>;
  onConflict: "skip" | "rename";
}): Promise<PlannedApply> {
  const { org, ws, content } = opts;
  const vars = allVariables(opts.variables);
  const defaults = await placeholderSuggestions(ws);
  const raw: VariableValues = {};
  for (const v of vars) {
    const typed = opts.raw[v.key];
    const fallback = (defaults as Record<string, unknown>)[v.key];
    raw[v.key] = typed != null && String(typed).trim() !== "" ? typed : fallback != null ? (fallback as string | number) : null;
  }
  const { values, errors } = resolveVariables(vars, raw);
  const { value: filled, missing } = fillPlaceholders(content, values);
  const excluded = new Set(opts.exclude);

  const [drafts, rules, accounts, settings, routingRules, pages, destinations, templates, updates, members] = await Promise.all([
    prisma.campaignDraft.findMany({ where: { workspaceId: ws.id }, select: { name: true } }),
    prisma.rule.findMany({ where: { workspaceId: ws.id }, select: { name: true } }),
    prisma.adAccount.findMany({ where: { workspaceId: ws.id }, select: { id: true, platform: true, name: true }, orderBy: { createdAt: "asc" } }),
    prisma.leadSettings.findUnique({ where: { workspaceId: ws.id } }),
    prisma.leadRoutingRule.findMany({ where: { workspaceId: ws.id }, select: { name: true, position: true } }),
    prisma.landingPage.findMany({ where: { workspaceId: ws.id }, select: { slug: true, title: true } }),
    prisma.conversionDestination.findMany({ where: { workspaceId: ws.id }, select: { id: true, platform: true } }),
    prisma.onboardingTemplate.findMany({ where: { orgId: org.id }, select: { name: true } }),
    prisma.clientUpdateSettings.findUnique({ where: { workspaceId: ws.id }, select: { workspaceId: true } }),
    prisma.membership.findMany({ where: { orgId: org.id, OR: [{ role: { in: ["OWNER", "ADMIN"] } }, { workspaces: { some: { workspaceId: ws.id } } }], role: { not: "CLIENT" } }, select: { userId: true } }),
  ]);

  const draftNames = new Set(drafts.map((d) => d.name));
  const ruleNames = new Set(rules.map((r) => r.name));
  const routingNames = new Set(routingRules.map((r) => r.name));
  const slugs = new Set(pages.map((p) => p.slug));
  const pageTitles = new Set(pages.map((p) => p.title));
  const templateNames = new Set(templates.map((t) => t.name));
  const canAccess = new Set(members.map((m) => m.userId));
  let routingCount = routingRules.length;
  let nextPosition = routingRules.reduce((m, r) => Math.max(m, r.position + 1), 0);
  let pageCount = pages.length;
  let templateCount = templates.length;

  const refs = new Map(playbookItems(filled).map((r) => [r.key, r]));
  const ops: PlanOp[] = [];
  const items: PlaybookPlanItem[] = [];

  const choose = (key: string, choices: PlaybookConflictChoice[]): PlaybookConflictChoice => {
    const picked = opts.conflicts[key];
    if (picked && choices.includes(picked)) return picked;
    return choices === SINGLE ? "skip" : opts.onConflict;
  };
  const add = (ref: PlaybookItemRef | undefined, base: Omit<PlaybookPlanItem, keyof PlaybookItemRef>, run?: PlanOp["run"]) => {
    if (!ref) return;
    const item: PlaybookPlanItem = { ...ref, ...base };
    if (excluded.has(ref.key)) {
      item.action = "skip";
      item.reason = "Left out";
    }
    items.push(item);
    if (run && (item.action === "create" || item.action === "rename" || item.action === "replace")) ops.push({ item, run });
  };
  const unavailable = (ref: PlaybookItemRef | undefined, reason: string) => add(ref, { action: "unavailable", finalName: null, conflict: false, choices: [], reason, state: null });

  // Campaign drafts: on the workspace's first ad account of the platform.
  for (const d of filled.drafts) {
    const ref = refs.get(`draft:${d.key}`);
    const account = accounts.find((a) => a.platform === d.platform);
    if (!account) {
      unavailable(ref, `Connect a ${platformName(d.platform)} ad account to this workspace first.`);
      continue;
    }
    const payload = { ...d.payload, adAccountId: account.id, platform: d.platform } as unknown;
    if (!isBuilderDraft(payload)) {
      unavailable(ref, "This draft isn't in the campaign builder's format.");
      continue;
    }
    const conflict = draftNames.has(d.name);
    const choice = conflict ? choose(ref!.key, LIST) : "create";
    const finalName = choice === "rename" ? nextFreeName(d.name, (n) => draftNames.has(n), 200) : d.name;
    if (choice !== "skip" && !excluded.has(ref!.key)) draftNames.add(finalName);
    add(
      ref,
      { action: choice === "skip" ? "skip" : choice === "rename" ? "rename" : "create", finalName, conflict, choices: conflict ? LIST : [], reason: choice === "skip" ? "A draft with this name exists" : null, state: `Draft on ${account.name}, not published` },
      async (tx) => {
        const row = await tx.campaignDraft.create({ data: { orgId: org.id, workspaceId: ws.id, name: finalName, payload: json(payload), createdById: opts.userId } });
        return { id: row.id, href: `/w/${ws.id}/campaigns/new?draft=${row.id}` };
      },
    );
  }

  // Automation rules: off, for all campaigns.
  const rulesAllowed = planHasFeature(org.plan as PlanId, "automation_rules");
  for (const r of filled.rules) {
    const ref = refs.get(`rule:${r.key}`);
    if (!rulesAllowed) {
      unavailable(ref, "Your plan doesn't include automation rules.");
      continue;
    }
    const checked = playbookRuleInput(r.rule, r.name);
    if (!checked.ok) {
      unavailable(ref, `The rule isn't valid after filling in the placeholders: ${checked.reason}`);
      continue;
    }
    const conflict = ruleNames.has(r.name);
    const choice = conflict ? choose(ref!.key, LIST) : "create";
    const finalName = choice === "rename" ? nextFreeName(r.name, (n) => ruleNames.has(n)) : r.name;
    if (choice !== "skip" && !excluded.has(ref!.key)) ruleNames.add(finalName);
    const rule = checked.rule;
    add(
      ref,
      { action: choice === "skip" ? "skip" : choice === "rename" ? "rename" : "create", finalName, conflict, choices: conflict ? LIST : [], reason: choice === "skip" ? "A rule with this name exists" : null, state: rule.requireApproval ? "Off (asks first when turned on)" : "Off" },
      async (tx) => {
        const row = await tx.rule.create({
          data: {
            orgId: org.id,
            workspaceId: ws.id,
            name: finalName,
            isActive: false,
            scope: json(rule.scope),
            conditionLogic: rule.conditionLogic,
            conditions: json(rule.conditions),
            actions: json(rule.actions),
            lookbackDays: rule.lookbackDays,
            frequency: rule.frequency,
            cooldownHours: rule.cooldownHours,
            requireApproval: rule.requireApproval,
            createdById: opts.userId,
          },
        });
        return { id: row.id, href: `/w/${ws.id}/automations/${row.id}` };
      },
    );
  }

  // Lead routing: settings (off) and rules (off).
  if (filled.routing) {
    const ref = refs.get("routing:settings");
    const st = filled.routing.settings;
    const candidate = {
      ...DEFAULT_LEAD_SETTINGS,
      slaMinutes: st.slaMinutes,
      whatsappTemplate: st.whatsappTemplate,
      whatsappLanguage: st.whatsappLanguage,
      whatsappTemplateName: st.whatsappTemplateName,
      whatsappRequireConsent: st.whatsappRequireConsent,
      emailSubject: st.emailSubject,
      emailBody: st.emailBody,
      duplicateWindowHours: st.duplicateWindowHours,
      spamSignal: st.spamSignal,
    };
    const checked = leadSettingsSchema.safeParse(candidate);
    if (!checked.success) unavailable(ref, `The routing settings aren't valid: ${checked.error.issues[0]?.message ?? "invalid"}`);
    else {
      const v = checked.data;
      const conflict = Boolean(settings);
      const choice = conflict ? choose(ref!.key, SINGLE) : "create";
      const values = {
        slaMinutes: v.slaMinutes,
        whatsappTemplate: v.whatsappTemplate,
        whatsappLanguage: v.whatsappLanguage,
        whatsappTemplateName: v.whatsappTemplateName,
        whatsappRequireConsent: v.whatsappRequireConsent,
        emailSubject: v.emailSubject,
        emailBody: v.emailBody,
        duplicateWindowHours: v.duplicateWindowHours,
        spamSignal: v.spamSignal,
      };
      const was = [st.wasRoutingOn && "routing", st.wasSlaOn && "SLA alerts", st.wasEmailReplyOn && "email reply", st.wasWhatsappReplyOn && "WhatsApp reply"].filter(Boolean).join(", ");
      add(
        ref,
        {
          action: choice === "skip" ? "skip" : choice === "replace" ? "replace" : "create",
          finalName: null,
          conflict,
          choices: conflict ? SINGLE : [],
          reason: choice === "skip" ? "This workspace already has routing settings" : null,
          state: choice === "replace" ? "Values replaced; what's on stays on" : `Everything off${was ? ` (on in the source: ${was})` : ""}`,
        },
        async (tx) => {
          // New settings start switched off; replacing keeps what the workspace had turned on.
          await tx.leadSettings.upsert({
            where: { workspaceId: ws.id },
            create: { workspaceId: ws.id, ...values, routingEnabled: false, slaEnabled: false, whatsappAutoReply: false, emailAutoReply: false },
            update: values,
          });
          return { id: null, href: `/w/${ws.id}/leads/routing` };
        },
      );
    }
    for (const r of filled.routing.rules) {
      const rref = refs.get(`routing:${r.key}`);
      if (routingCount >= ROUTING_RULES_MAX) {
        unavailable(rref, `A workspace can have up to ${ROUTING_RULES_MAX} routing rules.`);
        continue;
      }
      const conflict = routingNames.has(r.name);
      const choice = conflict ? choose(rref!.key, LIST) : "create";
      const finalName = choice === "rename" ? nextFreeName(r.name, (n) => routingNames.has(n), 80) : r.name;
      const userIds = r.userIds.filter((u) => canAccess.has(u));
      const position = nextPosition;
      if (choice !== "skip" && !excluded.has(rref!.key)) {
        routingNames.add(finalName);
        routingCount++;
        nextPosition++;
      }
      add(
        rref,
        {
          action: choice === "skip" ? "skip" : choice === "rename" ? "rename" : "create",
          finalName,
          conflict,
          choices: conflict ? LIST : [],
          reason: choice === "skip" ? "A routing rule with this name exists" : null,
          state: userIds.length ? `Off, ${userIds.length} member${userIds.length === 1 ? "" : "s"}` : "Off, pick members",
        },
        async (tx) => {
          const row = await tx.leadRoutingRule.create({ data: { workspaceId: ws.id, name: finalName, position, enabled: false, conditions: json(r.conditions), userIds } });
          return { id: row.id, href: `/w/${ws.id}/leads/routing` };
        },
      );
    }
  }

  // Landing pages: unpublished drafts.
  for (const p of filled.landingPages) {
    const ref = refs.get(`page:${p.key}`);
    const parsed = landingContentSchema.safeParse(p.content);
    if (!parsed.success) {
      unavailable(ref, `The page isn't valid after filling in the placeholders: ${parsed.error.issues[0]?.message ?? "invalid"}`);
      continue;
    }
    if (pageCount >= LANDING_PAGES_MAX) {
      unavailable(ref, `A workspace can have up to ${LANDING_PAGES_MAX} landing pages.`);
      continue;
    }
    const slug = slugify(p.slug);
    const title = p.title.slice(0, 120);
    const conflict = slugs.has(slug) || pageTitles.has(title);
    const choice = conflict ? choose(ref!.key, LIST) : "create";
    const finalSlug = choice === "rename" && slugs.has(slug) ? nextFreeSlug(slug, (s) => slugs.has(s)) : slug;
    const finalTitle = choice === "rename" && pageTitles.has(title) ? nextFreeName(title, (t) => pageTitles.has(t)) : title;
    if (choice !== "skip" && !excluded.has(ref!.key)) {
      slugs.add(finalSlug);
      pageTitles.add(finalTitle);
      pageCount++;
    }
    add(
      ref,
      {
        action: choice === "skip" ? "skip" : choice === "rename" ? "rename" : "create",
        finalName: `${finalTitle} (/${finalSlug})`,
        conflict,
        choices: conflict ? LIST : [],
        reason: choice === "skip" ? "A page with this address or title exists" : null,
        state: "Draft, not published",
      },
      async (tx) => {
        const row = await tx.landingPage.create({ data: { orgId: org.id, workspaceId: ws.id, slug: finalSlug, title: finalTitle, status: "draft", content: json(parsed.data), createdById: opts.userId } });
        return { id: row.id, href: `/w/${ws.id}/pages/${row.id}` };
      },
    );
  }

  // Conversion settings: stage mappings on the workspace's own destination.
  for (const c of filled.conversions) {
    const ref = refs.get(`conversions:${c.platform}`);
    const dest = destinations.find((d) => d.platform === c.platform);
    if (!dest) {
      unavailable(ref, `Set up ${platformName(c.platform)} in Conversions for this workspace first; then apply again to copy the stage mapping.`);
      continue;
    }
    const mappings = Object.fromEntries(
      Object.entries(c.mappings).map(([stage, m]) => {
        const value = m.value == null || m.value === "" ? null : Number(m.value);
        return [stage, { send: m.send, event: String(m.event).slice(0, 50), value: value != null && Number.isFinite(value) && value >= 0 ? value : null }];
      }),
    );
    const choice = choose(ref!.key, SINGLE);
    add(
      ref,
      { action: choice === "replace" ? "replace" : "skip", finalName: null, conflict: true, choices: SINGLE, reason: choice === "skip" ? "Keeps the workspace's own stage mapping" : null, state: "Mapping only; sending stays as it is" },
      async (tx) => {
        await tx.conversionDestination.update({ where: { id: dest.id }, data: { mappings: json(mappings) } });
        return { id: dest.id, href: `/w/${ws.id}/conversions` };
      },
    );
  }

  // Alert settings: values on the workspace (they only decide which alerts the team gets).
  if (filled.alerts) {
    const ref = refs.get("alerts");
    const a = filled.alerts;
    const same = ws.anomalyEnabled === a.anomalyEnabled && ws.anomalySpikeRatio === a.anomalySpikeRatio && ws.anomalyDeadDays === a.anomalyDeadDays && ws.digestDaily === a.digestDaily && ws.digestWeekly === a.digestWeekly;
    const untouched = ws.anomalyEnabled && ws.anomalySpikeRatio === 2 && ws.anomalyDeadDays === 3 && ws.digestDaily && ws.digestWeekly;
    if (same) add(ref, { action: "skip", finalName: null, conflict: false, choices: [], reason: "Already the same", state: null });
    else {
      const conflict = !untouched;
      const choice = conflict ? choose(ref!.key, SINGLE) : "replace";
      add(
        ref,
        { action: choice === "skip" ? "skip" : conflict ? "replace" : "create", finalName: null, conflict, choices: conflict ? SINGLE : [], reason: choice === "skip" ? "Keeps this workspace's alert settings" : null, state: `${a.anomalyEnabled ? `Spike ×${a.anomalySpikeRatio}, ${a.anomalyDeadDays} days without conversions` : "Unusual-spend alerts off"}; ${[a.digestDaily && "daily", a.digestWeekly && "weekly"].filter(Boolean).join(" and ") || "no"} summaries` },
        async (tx) => {
          await tx.workspace.update({ where: { id: ws.id }, data: { anomalyEnabled: a.anomalyEnabled, anomalySpikeRatio: a.anomalySpikeRatio, anomalyDeadDays: a.anomalyDeadDays, digestDaily: a.digestDaily, digestWeekly: a.digestWeekly } });
          return { id: null, href: `/w/${ws.id}/alerts` };
        },
      );
    }
  }

  // Onboarding template: the agency's (organization-wide).
  if (filled.onboarding) {
    const ref = refs.get("onboarding");
    const o = filled.onboarding;
    const name = o.name.slice(0, 80);
    const conflict = templateNames.has(name);
    const choice = conflict ? choose(ref!.key, LIST) : "create";
    if (!conflict && templateCount >= ONBOARDING_TEMPLATES_MAX) unavailable(ref, `An agency can have up to ${ONBOARDING_TEMPLATES_MAX} onboarding templates.`);
    else {
      const finalName = choice === "rename" ? nextFreeName(name, (n) => templateNames.has(n), 80) : name;
      if (choice !== "skip" && !excluded.has(ref!.key)) templateCount++;
      add(
        ref,
        { action: choice === "skip" ? "skip" : choice === "rename" ? "rename" : "create", finalName, conflict, choices: conflict ? LIST : [], reason: choice === "skip" ? "Your agency already has a template with this name" : null, state: "Agency-wide template, not the default" },
        async (tx) => {
          const row = await tx.onboardingTemplate.create({ data: { orgId: org.id, name: finalName, requiredSteps: o.requiredSteps, platforms: o.platforms, isDefault: false } });
          return { id: row.id, href: `/w/${ws.id}/onboarding` };
        },
      );
    }
  }

  // Client updates: off and without contacts until the agency adds them.
  if (filled.clientUpdates) {
    const ref = refs.get("clientUpdates");
    const u = filled.clientUpdates;
    const conflict = Boolean(updates);
    const choice = conflict ? choose(ref!.key, SINGLE) : "create";
    const values = { frequency: u.frequency, dayOfWeek: u.dayOfWeek, dayOfMonth: u.dayOfMonth, hour: u.hour, minute: u.minute, language: u.language, reviewMode: u.reviewMode, channels: u.channels, milestones: u.milestones, updatedById: opts.userId };
    add(
      ref,
      {
        action: choice === "skip" ? "skip" : choice === "replace" ? "replace" : "create",
        finalName: null,
        conflict,
        choices: conflict ? SINGLE : [],
        reason: choice === "skip" ? "This workspace already has client update settings" : null,
        state: choice === "replace" ? "Schedule replaced; contacts and on/off kept" : "Off, no contacts yet",
      },
      async (tx) => {
        await tx.clientUpdateSettings.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, orgId: org.id, enabled: false, contacts: [], nextRunAt: null, ...values }, update: values });
        return { id: null, href: `/w/${ws.id}/settings/client-updates` };
      },
    );
  }

  const preview: PlaybookPreviewDTO = {
    playbookId: opts.playbookId,
    version: opts.version,
    workspaceId: ws.id,
    variables: vars,
    values,
    errors,
    missing,
    items,
    counts: {
      create: items.filter((i) => i.action === "create" || i.action === "rename" || i.action === "replace").length,
      skip: items.filter((i) => i.action === "skip").length,
      unavailable: items.filter((i) => i.action === "unavailable").length,
    },
  };
  return { preview, ops };
}

/** Carries out a planned apply in one transaction. */
export async function applyPlan(plan: PlannedApply) {
  return prisma.$transaction(
    async (tx) => {
      const created: { key: string; section: PlaybookPlanItem["section"]; name: string; id: string | null; href: string | null }[] = [];
      for (const op of plan.ops) {
        const r = await op.run(tx);
        created.push({ key: op.item.key, section: op.item.section, name: op.item.finalName ?? op.item.name, ...r });
      }
      return created;
    },
    { timeout: 30_000 },
  );
}

/** The content and variables of a playbook version (built-in ones come from code). */
export async function loadVersion(orgId: string, id: string, version?: number) {
  const builtin = builtinPlaybook(id);
  if (builtin) return { id, name: builtin.name, version: 1, content: builtin.content(), variables: builtin.variables, builtIn: true as const };
  const pb = await prisma.playbook.findFirst({ where: { id, orgId, archivedAt: null } });
  if (!pb) return null;
  const v = await prisma.playbookVersion.findUnique({ where: { playbookId_version: { playbookId: pb.id, version: version ?? pb.latestVersion } } });
  if (!v) return null;
  return { id: pb.id, name: pb.name, version: v.version, content: playbookContentSchema.parse(v.content), variables: (v.variables as unknown as PlaybookVariable[]) ?? [], builtIn: false as const };
}

export { placeholdersIn };
