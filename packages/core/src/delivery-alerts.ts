/**
 * Running campaigns that stop delivering: rejected ads, limited delivery, out of budget, suspended accounts.
 * Each platform reports this in its own words (Meta effective_status, Google primary status, TikTok secondary status…),
 * so a status counts as a problem when it names one of the usual causes.
 */
import { prisma } from "@ashniva/db";
import { PLATFORM_INFO, humanize, type Platform } from "@ashniva/shared";
import { notify } from "./notifications";

const PROBLEM = /disapprov|reject|with_issues|issue|misconfig|not_eligible|not_servable|suspend|policy|billing|out_of_budget|budget_exceed|budgetpaused|spend_limit|advertiser_disabled|account_disabled|limited|error|invalid|incomplete/i;

/** "DISAPPROVED" → true, "ACTIVE" or "LEARNING" → false. */
export const isProblemDelivery = (status: string | null | undefined): boolean => Boolean(status) && PROBLEM.test(status!);

/** "CAMPAIGN_STATUS_BUDGET_EXCEED" → "Budget exceed" */
export const describeDelivery = (status: string): string => humanize(status.replace(/^CAMPAIGN_STATUS_/, "").replace(/^ADGROUP_STATUS_/, ""));

export interface DeliveryProblem {
  externalId: string;
  name: string;
  status: string;
}

/**
 * Campaigns that are running and have just moved into a problem status. A campaign not seen before is skipped
 * (the first sync of an account must not raise an alert for every old problem), and so is one whose status didn't change.
 */
export function newDeliveryProblems(
  before: Map<string, string | null>,
  after: { externalId: string; name: string; status: string; deliveryStatus: string | null }[],
): DeliveryProblem[] {
  return after.flatMap((c) => {
    if (c.status !== "ACTIVE" || !c.deliveryStatus || !isProblemDelivery(c.deliveryStatus)) return [];
    if (!before.has(c.externalId) || before.get(c.externalId) === c.deliveryStatus) return [];
    return [{ externalId: c.externalId, name: c.name, status: c.deliveryStatus }];
  });
}

/** One alert for the account's workspace, listing the campaigns. */
export async function notifyDeliveryProblems(account: { orgId: string; workspaceId: string | null; platform: Platform; name: string }, problems: DeliveryProblem[]) {
  if (!account.workspaceId || problems.length === 0) return;
  const platform = PLATFORM_INFO[account.platform].name;
  const shown = problems.slice(0, 5).map((p) => `${p.name}: ${describeDelivery(p.status)}`);
  const more = problems.length > shown.length ? `\n…and ${problems.length - shown.length} more.` : "";
  await notify({
    orgId: account.orgId,
    workspaceId: account.workspaceId,
    type: "delivery.problem",
    title: `${problems.length} ${problems.length === 1 ? "campaign has" : "campaigns have"} stopped delivering on ${platform}`,
    body: `${account.name}\n${shown.join("\n")}${more}\nOpen the campaign on ${platform} to see what it needs.`,
    link: `/w/${account.workspaceId}/campaigns`,
    ctaLabel: "Open campaigns",
    roles: ["OWNER", "ADMIN", "MANAGER"],
    email: true,
    emailPref: "deliveryAlerts",
  });
}

/** Statuses of the account's campaigns as stored, to compare with what a sync brings. */
export async function currentDeliveryStatuses(adAccountId: string): Promise<Map<string, string | null>> {
  const rows = await prisma.campaign.findMany({ where: { adAccountId }, select: { externalId: true, deliveryStatus: true } });
  return new Map(rows.map((r) => [r.externalId, r.deliveryStatus]));
}
