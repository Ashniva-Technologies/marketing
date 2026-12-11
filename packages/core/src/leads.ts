/**
 * Pulls form leads from a platform and stores them. Lead access is a separate
 * permission, so a failure here never fails the rest of a sync.
 */
import type { ConnectorAuth, ExternalLead } from "@ashniva/connectors";
import { prisma, type PlatformConnection, type Prisma } from "@ashniva/db";
import { connectors } from "./connectors";
import { CONVERSION_MAX_AGE_MS, queueLeadConversions } from "./conversions";
import { onLeadsArrived } from "./lead-routing";
import { pushNewLeads } from "./push-notifications";

const OVERLAP_MS = 24 * 3600_000;

const first = (fields: Record<string, string[]>, keys: string[]) => {
  for (const k of keys) {
    const v = fields[k]?.[0]?.trim();
    if (v) return v;
  }
  return null;
};

/** Pulls name, email and phone out of the form's answers, whatever the questions were called. */
export function contactOf(fields: Record<string, string[]>) {
  const full = first(fields, ["full_name", "name"]);
  const joined = [first(fields, ["first_name"]), first(fields, ["last_name"])].filter(Boolean).join(" ");
  return {
    name: full ?? (joined || null),
    email: first(fields, ["email", "work_email"]),
    phone: first(fields, ["phone_number", "phone", "work_phone_number"]),
  };
}

export async function syncLeads(connection: PlatformConnection, auth: ConnectorAuth): Promise<number> {
  const connector = connectors().get(connection.platform, connection.mode);
  if (!connector.fetchLeads) return 0;

  const accounts = await prisma.adAccount.findMany({
    where: { connectionId: connection.id, workspaceId: { not: null } },
    select: { id: true, workspaceId: true },
  });
  if (accounts.length === 0) return 0;

  const latest = await prisma.lead.findFirst({
    where: { connectionId: connection.id },
    orderBy: { createdTime: "desc" },
    select: { createdTime: true },
  });
  const since = latest ? new Date(latest.createdTime.getTime() - OVERLAP_MS) : null;
  const leads = await connector.fetchLeads(auth, { since });
  if (leads.length === 0) return 0;

  const accountIds = accounts.map((a) => a.id);
  const [ads, adGroups, campaigns] = await Promise.all([
    prisma.ad.findMany({ where: { adAccountId: { in: accountIds } }, select: { id: true, externalId: true, adGroupId: true, campaignId: true, adAccountId: true } }),
    prisma.adGroup.findMany({ where: { adAccountId: { in: accountIds } }, select: { id: true, externalId: true } }),
    prisma.campaign.findMany({ where: { adAccountId: { in: accountIds } }, select: { id: true, externalId: true, adAccountId: true } }),
  ]);
  const adBy = new Map(ads.map((a) => [a.externalId, a]));
  const groupBy = new Map(adGroups.map((g) => [g.externalId, g.id]));
  const campaignBy = new Map(campaigns.map((c) => [c.externalId, c]));
  const workspaceOf = new Map(accounts.map((a) => [a.id, a.workspaceId!]));
  // Organic or unmatched leads can only be placed when the login reports into a single workspace.
  // With several (e.g. one Meta login for many clients) guessing would show one client another's leads.
  const workspaces = new Set(accounts.map((a) => a.workspaceId!));
  const fallbackWorkspace = workspaces.size === 1 ? [...workspaces][0]! : null;

  const placed = leads.flatMap((l: ExternalLead) => {
    const ad = l.externalAdId ? adBy.get(l.externalAdId) : undefined;
    const campaign = l.externalCampaignId ? campaignBy.get(l.externalCampaignId) : undefined;
    const accountId = ad?.adAccountId ?? campaign?.adAccountId;
    const workspaceId = (accountId && workspaceOf.get(accountId)) || fallbackWorkspace;
    return workspaceId ? [{ l, ad, campaign, workspaceId }] : [];
  });
  const skipped = leads.length - placed.length;
  if (skipped > 0) console.info(`[leads] ${skipped} lead(s) on connection ${connection.id} match no ad and the login spans several workspaces; not imported.`);

  const rows = placed.map(({ l, ad, campaign, workspaceId }): Prisma.LeadCreateManyInput => {
    return {
      orgId: connection.orgId,
      workspaceId,
      connectionId: connection.id,
      platform: connection.platform,
      externalId: l.externalId,
      source: l.source,
      isOrganic: l.isOrganic,
      formId: l.formId,
      formName: l.formName,
      pageId: l.pageId,
      campaignId: ad?.campaignId ?? campaign?.id ?? null,
      adGroupId: ad?.adGroupId ?? (l.externalAdGroupId ? groupBy.get(l.externalAdGroupId) : undefined) ?? null,
      adId: ad?.id ?? null,
      externalAdId: l.externalAdId,
      campaignName: l.campaignName,
      adGroupName: l.adGroupName,
      adName: l.adName,
      ...contactOf(l.fields),
      fields: l.fields as Prisma.InputJsonValue,
      createdTime: l.createdTime,
    };
  });

  // New leads only; a lead's answers never change after submission. Rows that already exist are
  // skipped, never updated, so the team's status and note (left at their defaults here) survive every sync.
  const created = await prisma.lead.createManyAndReturn({ data: rows, skipDuplicates: true, select: { id: true, createdTime: true, workspaceId: true, name: true, campaignName: true } });
  // A CRM may have sent one of these in before the sync saw it. Give that row the ad it came from,
  // in its own workspace only; its status and note stay as they are.
  const fromCrm = await prisma.lead.findMany({
    where: { orgId: connection.orgId, platform: connection.platform, connectionId: null, externalId: { in: rows.map((r) => r.externalId) } },
    select: { id: true, externalId: true, workspaceId: true },
  });
  for (const lead of fromCrm) {
    const row = rows.find((r) => r.externalId === lead.externalId && r.workspaceId === lead.workspaceId);
    if (!row) continue;
    const { source, isOrganic, formId, formName, pageId, campaignId, adGroupId, adId, externalAdId, campaignName, adGroupName, adName } = row;
    await prisma.lead.update({
      where: { id: lead.id },
      data: { connectionId: connection.id, source, isOrganic, formId, formName, pageId, campaignId, adGroupId, adId, externalAdId, campaignName, adGroupName, adName },
    });
  }
  // Tell Meta about the new arrivals (first stage), where that is turned on. A first sync can bring
  // in old leads, which Meta would reject. This never fails the sync.
  // Spam check, routing, instant replies and the SLA clock, before conversions (spam is never sent). Never throws.
  await onLeadsArrived(created.map((l) => l.id));
  const fresh = created.filter((l) => Date.now() - l.createdTime.getTime() < CONVERSION_MAX_AGE_MS);
  for (const lead of fresh) {
    await queueLeadConversions([lead.id], lead.createdTime).catch((err) => console.error("[conversions] new lead not queued", lead.id, err));
  }
  // "New lead" push to the team's phones, one per workspace (old leads from a first sync don't count).
  for (const workspaceId of new Set(fresh.map((l) => l.workspaceId))) {
    const here = fresh.filter((l) => l.workspaceId === workspaceId);
    await pushNewLeads({ orgId: connection.orgId, workspaceId }, here.length, here[0]);
  }
  return created.length;
}
