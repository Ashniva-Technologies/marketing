/**
 * Client onboarding: the link, the checklist's state, ad account access requests (Meta partner
 * requests, Google manager link invitations), auto-attaching accounts once access is granted,
 * the tracking check, reminders and the completion alert. The API routes and the worker's
 * onboarding tick both call into here.
 */
import { prisma, type ClientOnboarding, type OnboardingSettings, type Organization, type Prisma } from "@ashniva/db";
import {
  ONBOARDING_LINK_DAYS,
  ONBOARDING_MAX_REMINDERS,
  SITE_SCRIPT_PATH,
  onboardingProgress,
  onboardingStepLabel,
  planHasFeature,
  requiredStepsOf,
  type OnboardingAccess,
  type OnboardingAccessEntry,
  type OnboardingPlatform,
  type OnboardingStepKey,
  type OnboardingSteps,
  type OnboardingTrackingDTO,
  type Platform,
  type PlanId,
} from "@ashniva/shared";
import { isConnectorError, type GoogleAdsConnector, type MetaConnector } from "@ashniva/connectors";
import { audit } from "./audit";
import { connectors } from "./connectors";
import { decryptSecret, encryptSecret, randomToken, sha256 } from "./crypto";
import { assertWithinLimit, isOrgLocked } from "./entitlements";
import { esc, sendMail } from "./mailer";
import { notify } from "./notifications";
import { enqueueSync } from "./queue";
import { refreshAdAccounts } from "./sync";
import { getConnectorAuth } from "./tokens";

const DAY = 86_400_000;
/** How often the worker asks Meta / Google whether a pending request was accepted. */
export const ACCESS_CHECK_EVERY_MS = 15 * 60_000;

// ───────── Link ─────────

export function newOnboardingToken() {
  const token = randomToken(24);
  return { token, tokenHash: sha256(token), tokenEnc: encryptSecret(token), expiresAt: new Date(Date.now() + ONBOARDING_LINK_DAYS * DAY) };
}

const webUrl = () => (process.env.WEB_URL || "http://localhost:3100").replace(/\/$/, "");

/**
 * Where the link points: the agency's verified client-portal domain when its portal is on (and the
 * plan includes white label), else the app itself. Outside production the app's scheme and port are kept.
 */
export async function onboardingOrigin(org: Pick<Organization, "id" | "plan" | "trialEndsAt" | "subscriptionStatus" | "currentPeriodEnd">): Promise<string> {
  if (!planHasFeature(org.plan as PlanId, "white_label") || isOrgLocked(org)) return webUrl();
  const portal = await prisma.clientPortal.findUnique({ where: { orgId: org.id }, select: { enabled: true } });
  if (!portal?.enabled) return webUrl();
  const domain = await prisma.portalDomain.findFirst({ where: { orgId: org.id, verifiedAt: { not: null } }, orderBy: { verifiedAt: "asc" }, select: { hostname: true } });
  if (!domain) return webUrl();
  if (process.env.NODE_ENV === "production") return `https://${domain.hostname}`;
  const web = new URL(webUrl());
  return `${web.protocol}//${domain.hostname}${web.port ? `:${web.port}` : ""}`;
}

export const onboardingPath = (token: string) => `/onboard/${token}`;

export async function onboardingUrl(onb: Pick<ClientOnboarding, "tokenEnc">, org: Parameters<typeof onboardingOrigin>[0]) {
  return `${await onboardingOrigin(org)}${onboardingPath(decryptSecret(onb.tokenEnc))}`;
}

/** The onboarding a link opens, or null when the link is wrong, revoked or expired. */
export async function onboardingForToken(token: string) {
  if (!token || token.length > 100) return null;
  const onb = await prisma.clientOnboarding.findUnique({ where: { tokenHash: sha256(token) }, include: { workspace: { include: { org: true } } } });
  if (!onb || onb.revokedAt || onb.expiresAt <= new Date() || onb.workspace.archivedAt) return null;
  return onb;
}

// ───────── Steps ─────────

export const stepsOf = (onb: Pick<ClientOnboarding, "steps">): OnboardingSteps => (onb.steps && typeof onb.steps === "object" ? (onb.steps as OnboardingSteps) : {});
export const accessOf = (onb: Pick<ClientOnboarding, "access">): OnboardingAccess => (onb.access && typeof onb.access === "object" ? (onb.access as OnboardingAccess) : {});
export const platformsOf = (onb: Pick<ClientOnboarding, "platforms">) => onb.platforms as OnboardingPlatform[];

const hasTerms = (settings: Pick<OnboardingSettings, "termsText" | "termsUrl"> | null | undefined) => Boolean(settings?.termsText || settings?.termsUrl);
export const requiredOf = (onb: Pick<ClientOnboarding, "requiredSteps">, settings: Pick<OnboardingSettings, "termsText" | "termsUrl"> | null | undefined) =>
  requiredStepsOf(onb.requiredSteps, hasTerms(settings));

/**
 * Changes the stored steps and access under a row lock, so the client, the agency and the worker
 * can't overwrite each other's changes. `fn` gets copies and returns what to store.
 */
export async function updateOnboarding(
  id: string,
  fn: (current: { steps: OnboardingSteps; access: OnboardingAccess; row: ClientOnboarding }) => { steps?: OnboardingSteps; access?: OnboardingAccess; data?: Prisma.ClientOnboardingUncheckedUpdateInput },
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM client_onboardings WHERE id = ${id} FOR UPDATE`;
    const row = await tx.clientOnboarding.findUniqueOrThrow({ where: { id } });
    const out = fn({ steps: structuredClone(stepsOf(row)), access: structuredClone(accessOf(row)), row });
    return tx.clientOnboarding.update({
      where: { id },
      data: {
        ...(out.data ?? {}),
        ...(out.steps ? { steps: out.steps as Prisma.InputJsonValue } : {}),
        ...(out.access ? { access: out.access as Prisma.InputJsonValue } : {}),
      },
    });
  });
}

export const stepState = (status: "todo" | "waiting" | "done" | "skipped", by: "client" | "agency" | "system", note?: string | null) => ({
  status,
  by,
  at: new Date().toISOString(),
  ...(note ? { note } : {}),
});

// ───────── Tracking ─────────

export function trackerSnippet(publicKey: string) {
  return `<script async src="${webUrl()}${SITE_SCRIPT_PATH}?k=${publicKey}" data-key="${publicKey}"></script>`;
}

/** The workspace's first tracked website (made from the client's website when there is none yet). */
export async function ensureTrackedSite(ws: { id: string; orgId: string }, website: string | null, createdById?: string | null) {
  const existing = await prisma.siteProperty.findFirst({ where: { workspaceId: ws.id, archivedAt: null }, orderBy: { createdAt: "asc" } });
  if (existing || !website) return existing;
  let host: string;
  try {
    host = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
  return prisma.siteProperty.create({ data: { orgId: ws.orgId, workspaceId: ws.id, name: host, domain: host, publicKey: `pk_live_${randomToken(24)}`, createdById: createdById ?? null } });
}

export async function trackingOf(workspaceId: string): Promise<OnboardingTrackingDTO> {
  const [site, destinations] = await Promise.all([
    prisma.siteProperty.findFirst({ where: { workspaceId, archivedAt: null }, orderBy: { createdAt: "asc" } }),
    prisma.conversionDestination.findMany({ where: { workspaceId }, select: { platform: true, enabled: true, datasetName: true, pausedAt: true } }),
  ]);
  return {
    siteId: site?.id ?? null,
    domain: site?.domain ?? null,
    snippet: site ? trackerSnippet(site.publicKey) : null,
    lastEventAt: site?.lastEventAt?.toISOString() ?? null,
    conversions: destinations.map((d) => ({ platform: d.platform as Platform, enabled: d.enabled && !d.pausedAt, datasetName: d.datasetName })),
    metaWebsiteEvents: Boolean(site?.metaWebsiteEvents),
  };
}

// ───────── Ad account access ─────────

type Settings = OnboardingSettings | null;

async function agencyConnection(orgId: string, platform: "META" | "GOOGLE", connectionId: string | null | undefined) {
  if (!connectionId) return null;
  return prisma.platformConnection.findFirst({ where: { id: connectionId, orgId, platform, status: "ACTIVE" } });
}

/** Whether the API route can be used for a platform (the agency filled in its ids and picked a login). */
export function apiReady(settings: Settings, platform: OnboardingPlatform) {
  if (platform === "META") return Boolean(settings?.metaBusinessId && settings.metaConnectionId);
  if (platform === "GOOGLE") return Boolean(settings?.googleManagerId && settings.googleConnectionId);
  return false;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

/**
 * Sends the access request for one platform from the agency's side. On failure the entry is marked
 * manual, so the client sees the step-by-step instructions instead (nothing is retried blindly).
 */
export async function requestPlatformAccess(onb: ClientOnboarding, platform: "META" | "GOOGLE", settings: Settings): Promise<OnboardingAccessEntry> {
  const entry: OnboardingAccessEntry = { ...(accessOf(onb)[platform] ?? { status: "not_started" }) };
  const now = new Date().toISOString();
  if (!entry.accountId) return entry;
  if (!apiReady(settings, platform)) return { ...entry, status: entry.status === "not_started" ? "not_started" : entry.status, manual: true, error: null };
  const connection = await agencyConnection(onb.orgId, platform, platform === "META" ? settings!.metaConnectionId : settings!.googleConnectionId);
  if (!connection) return { ...entry, manual: true, error: "The agency's login for this platform isn't connected." };
  try {
    if (connection.mode === "DEMO") return { ...entry, status: "pending", manual: false, error: null, requestedAt: now };
    const auth = await getConnectorAuth(connection);
    if (platform === "META") {
      const meta = connectors().get("META") as MetaConnector;
      await meta.requestClientAdAccount(auth, settings!.metaBusinessId!, entry.accountId);
      let pageStatus: OnboardingAccessEntry["pageStatus"] = null;
      if (entry.pageId) pageStatus = await meta.requestClientPage(auth, settings!.metaBusinessId!, entry.pageId).then(() => "requested" as const, () => "failed" as const);
      return { ...entry, status: "pending", manual: false, error: null, requestedAt: now, pageStatus };
    }
    const google = connectors().get("GOOGLE") as GoogleAdsConnector;
    await google.inviteClient(auth, settings!.googleManagerId!, entry.accountId);
    return { ...entry, status: "pending", manual: false, error: null, requestedAt: now };
  } catch (err) {
    // An invitation that already exists is not a failure: the next check reads its status.
    if (/already|ALREADY_|DUPLICATE/i.test(errorText(err))) return { ...entry, status: "pending", manual: false, error: null, requestedAt: now };
    return { ...entry, status: "failed", manual: true, error: isConnectorError(err) ? err.message.slice(0, 300) : errorText(err) };
  }
}

/** Puts the client's account into the workspace once the agency's login can see it. Returns the ad account id or a reason. */
async function attachAccount(onb: ClientOnboarding, platform: "META" | "GOOGLE", connectionId: string, externalId: string): Promise<{ adAccountId?: string; note?: string }> {
  const connection = await prisma.platformConnection.findUniqueOrThrow({ where: { id: connectionId } });
  if (connection.mode !== "DEMO") await refreshAdAccounts(connection, await getConnectorAuth(connection));
  const account =
    (await prisma.adAccount.findFirst({ where: { orgId: onb.orgId, platform, externalId } })) ??
    // Sample logins have made-up ids no client can type: use one of their free sample accounts, for trying the flow locally.
    (connection.mode === "DEMO"
      ? await prisma.adAccount.findFirst({ where: { connectionId: connection.id, OR: [{ workspaceId: null }, { workspaceId: onb.workspaceId }] }, orderBy: { createdAt: "asc" } })
      : null);
  if (!account) return { note: platform === "META" ? "Access granted. Assign the ad account to your login in Business settings → Ad accounts; it attaches on the next check." : "Access granted; the account isn't visible to the agency login yet." };
  if (account.workspaceId === onb.workspaceId) return { adAccountId: account.id };
  if (account.workspaceId) return { adAccountId: account.id, note: "The account is already in another workspace; move it from Integrations." };
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: onb.orgId } });
  try {
    await assertWithinLimit(org, "adAccounts");
  } catch (err) {
    return { note: errorText(err) };
  }
  await prisma.adAccount.update({ where: { id: account.id }, data: { workspaceId: onb.workspaceId } });
  await audit({ orgId: onb.orgId, workspaceId: onb.workspaceId, action: "onboarding.account_attached", entityType: "ad_account", entityId: account.id, entityName: account.name });
  await enqueueSync(account.connectionId, "manual").catch(() => undefined);
  return { adAccountId: account.id };
}

/** Asks the platform whether the client accepted; attaches the account when they did. */
export async function checkPlatformAccess(onb: ClientOnboarding, platform: "META" | "GOOGLE", settings: Settings): Promise<OnboardingAccessEntry> {
  const entry: OnboardingAccessEntry = { ...(accessOf(onb)[platform] ?? { status: "not_started" }) };
  if (!entry.accountId || !["requested", "pending", "granted", "refused", "manual_done", "failed"].includes(entry.status)) return entry;
  const connectionId = platform === "META" ? settings?.metaConnectionId : settings?.googleConnectionId;
  const connection = await agencyConnection(onb.orgId, platform, connectionId);
  const checkedAt = new Date().toISOString();
  if (!connection) return { ...entry, checkedAt };
  try {
    let accepted: boolean;
    if (connection.mode === "DEMO") {
      // Sample logins accept on the first check, so the whole flow can be tried locally.
      accepted = true;
    } else if (platform === "GOOGLE") {
      if (!settings?.googleManagerId) return { ...entry, checkedAt };
      const google = connectors().get("GOOGLE") as GoogleAdsConnector;
      const link = await google.clientLinkStatus(await getConnectorAuth(connection), settings.googleManagerId, entry.accountId);
      if (link.status === "REFUSED" || link.status === "CANCELED" || link.status === "INACTIVE") return { ...entry, status: "refused", checkedAt, error: `Google says the link is ${link.status.toLowerCase()}.` };
      accepted = link.status === "ACTIVE";
    } else {
      if (!settings?.metaBusinessId) return { ...entry, checkedAt };
      const meta = connectors().get("META") as MetaConnector;
      accepted = (await meta.clientAdAccountStatus(await getConnectorAuth(connection), settings.metaBusinessId, entry.accountId)) === "ACTIVE";
    }
    if (!accepted && !entry.manual) return { ...entry, checkedAt, error: null };
    // A client who gave access by hand (partner / manager link from their side) shows up in the login's account list.
    const attached = await attachAccount(onb, platform, connection.id, entry.accountId);
    if (!accepted && !attached.adAccountId) return { ...entry, checkedAt };
    return {
      ...entry,
      status: attached.adAccountId && !attached.note ? "attached" : "granted",
      attachedAdAccountId: attached.adAccountId ?? null,
      error: attached.note ?? null,
      checkedAt,
    };
  } catch (err) {
    return { ...entry, checkedAt, error: errorText(err) };
  }
}

/** Saves what the client entered for access, sends the API requests, and re-evaluates the step. */
export async function submitAccess(onbId: string, input: { meta?: { adAccountId?: string; pageId?: string }; google?: { customerId: string }; manual?: { platform: OnboardingPlatform; accountId: string | null; done: boolean }[] }) {
  const settings = await settingsFor((await prisma.clientOnboarding.findUniqueOrThrow({ where: { id: onbId }, select: { orgId: true } })).orgId);
  let onb = await updateOnboarding(onbId, ({ access }) => {
    if (input.meta?.adAccountId) {
      const prev = access.META;
      const same = prev?.accountId === input.meta.adAccountId && prev.pageId === (input.meta.pageId ?? null);
      access.META = same && prev ? prev : { accountId: input.meta.adAccountId, pageId: input.meta.pageId ?? null, status: "requested" };
    }
    if (input.google?.customerId) {
      const prev = access.GOOGLE;
      access.GOOGLE = prev?.accountId === input.google.customerId ? prev : { accountId: input.google.customerId, status: "requested" };
    }
    for (const m of input.manual ?? []) {
      access[m.platform] = { accountId: m.accountId, status: m.done ? "manual_done" : "not_started", manual: true };
    }
    return { access };
  });
  for (const platform of ["META", "GOOGLE"] as const) {
    const entry = accessOf(onb)[platform];
    if (entry?.status !== "requested") continue;
    const next = await requestPlatformAccess(onb, platform, settings);
    onb = await updateOnboarding(onbId, ({ access }) => ({ access: { ...access, [platform]: next } }));
  }
  return evaluateOnboarding(onbId);
}

/** Checks every pending platform now (the agency's "Check now", the client's button and the worker). */
export async function checkAllAccess(onbId: string) {
  let onb = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id: onbId } });
  const settings = await settingsFor(onb.orgId);
  for (const platform of ["META", "GOOGLE"] as const) {
    const entry = accessOf(onb)[platform];
    if (!entry || entry.status === "attached" || entry.status === "not_started") continue;
    let next = entry;
    // A request that never went out (the agency set up its ids later) is sent now.
    if (entry.status === "requested" || (entry.status === "failed" && apiReady(settings, platform))) next = await requestPlatformAccess(onb, platform, settings);
    const merged = { ...accessOf(onb), [platform]: next };
    onb = { ...onb, access: merged as Prisma.JsonValue };
    next = await checkPlatformAccess(onb, platform, settings);
    onb = await updateOnboarding(onbId, ({ access }) => ({ access: { ...access, [platform]: next } }));
  }
  await prisma.clientOnboarding.update({ where: { id: onbId }, data: { lastCheckedAt: new Date() } });
  return evaluateOnboarding(onbId);
}

// ───────── Evaluation, completion ─────────

export const settingsFor = (orgId: string) => prisma.onboardingSettings.findUnique({ where: { orgId } });

/**
 * Brings the automatic steps up to date (ad access from the platforms' answers, tracking from the
 * site's events) without undoing what someone set by hand, and marks the onboarding complete
 * (with an alert to the agency) once every required step is done.
 */
export async function evaluateOnboarding(onbId: string) {
  const current = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id: onbId } });
  const [tracking, settings] = await Promise.all([trackingOf(current.workspaceId), settingsFor(current.orgId)]);
  const updated = await updateOnboarding(onbId, ({ steps, access, row }) => {
    const manualDone = (k: OnboardingStepKey) => steps[k]?.status === "done" || steps[k]?.status === "skipped";
    // Ad account access: done when every platform asked for is attached (or granted); waiting while requests are out.
    const platforms = platformsOf(row);
    if (!manualDone("ad_access") && platforms.length) {
      const entries = platforms.map((p) => access[p]);
      const allIn = entries.every((e) => e && (e.status === "attached" || e.status === "granted"));
      const allSent = entries.every((e) => e && e.status !== "not_started" && e.status !== "failed");
      if (allIn) steps.ad_access = stepState("done", "system");
      else if (allSent && steps.ad_access?.status !== "waiting") steps.ad_access = stepState("waiting", "client");
    }
    if (!manualDone("tracking") && tracking.lastEventAt) steps.tracking = stepState("done", "system", `Events arriving from ${tracking.domain}`);
    if (row.termsAcceptedAt && !manualDone("terms")) steps.terms = stepState("done", "client");
    const progress = onboardingProgress(requiredOf(row, settings), steps);
    return { steps, data: progress.complete && !row.completedAt ? { completedAt: new Date() } : !progress.complete && row.completedAt ? { completedAt: null } : {} };
  });
  if (updated.completedAt && !current.completedAt) await announceCompletion(updated);
  return updated;
}

async function announceCompletion(onb: ClientOnboarding) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: onb.workspaceId }, select: { name: true } });
  await audit({ orgId: onb.orgId, workspaceId: onb.workspaceId, action: "onboarding.completed", entityType: "workspace", entityId: onb.workspaceId, entityName: ws.name });
  await notify({
    orgId: onb.orgId,
    workspaceId: onb.workspaceId,
    type: "onboarding_completed",
    title: `${ws.name} finished onboarding`,
    body: "Every required step is done. The workspace is ready for campaigns.",
    link: `/w/${onb.workspaceId}/onboarding`,
    ctaLabel: "Open onboarding",
    roles: ["OWNER", "ADMIN"],
    ...(onb.createdById ? { userIds: [onb.createdById] } : {}),
    email: true,
  }).catch((err: unknown) => console.error("[onboarding] completion alert failed", err));
}

// ───────── Emails ─────────

async function brandOf(orgId: string) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, include: { clientPortal: true } });
  const name = org.clientPortal?.appName || org.brandName || org.name;
  return { org, name, brand: { name, color: org.brandColor, logoUrl: org.brandLogoUrl && /^https?:\/\//.test(org.brandLogoUrl) ? org.brandLogoUrl : null }, fromName: org.clientPortal?.emailSenderName || org.brandName || org.name };
}

/** Emails the link to the client contact (first invite, or a reminder listing what is left). */
export async function sendOnboardingEmail(onbId: string, opts: { to?: string | null; reminder?: boolean } = {}) {
  const onb = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id: onbId }, include: { workspace: { select: { name: true } } } });
  const to = opts.to || onb.contactEmail;
  if (!to) return false;
  const { org, name, brand, fromName } = await brandOf(onb.orgId);
  const url = await onboardingUrl(onb, org);
  const settings = await settingsFor(onb.orgId);
  const progress = onboardingProgress(requiredOf(onb, settings), stepsOf(onb));
  const hi = onb.contactName ? `Hi ${esc(onb.contactName.split(" ")[0]!)},` : "Hi,";
  const left = progress.blocking.filter((b) => b.waitingOn === "client").map((b) => `<li>${esc(onboardingStepLabel(b.step))}</li>`).join("");
  const body = opts.reminder
    ? `${hi}<br><br>A few steps of <strong>${esc(onb.workspace.name)}</strong>'s onboarding are still open:<ul>${left}</ul>It takes a few minutes, and everything you already filled in is saved.`
    : `${hi}<br><br>Welcome to ${esc(name)}! To get <strong>${esc(onb.workspace.name)}</strong>'s ads running we need a few details: your business, goals, brand kit, access to your ad accounts and the website tracking code. It takes about 10 minutes; you can stop and come back any time.<br><br>This link is just for you and works until ${onb.expiresAt.toDateString()}.`;
  await sendMail({
    to,
    subject: opts.reminder ? `Reminder: finish ${onb.workspace.name}'s onboarding` : `Welcome to ${name}: let's set up ${onb.workspace.name}`,
    heading: opts.reminder ? "A few steps left" : `Welcome to ${esc(name)}`,
    body,
    cta: { label: opts.reminder ? "Continue onboarding" : "Start onboarding", url },
    brand,
    fromName,
  });
  return true;
}

// ───────── Worker ─────────

/**
 * Every 15 minutes: open onboardings get their access requests checked (Google / Meta), the tracking
 * step re-evaluated, and — once `reminderDays` pass without the client finishing — a reminder email
 * (at most ONBOARDING_MAX_REMINDERS, never more often than reminderDays).
 */
export async function onboardingTick(now = new Date()) {
  const open = await prisma.clientOnboarding.findMany({
    where: { completedAt: null, revokedAt: null, expiresAt: { gt: now }, workspace: { archivedAt: null } },
    include: { workspace: { select: { org: true } } },
    take: 500,
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
  });
  const run = { checked: 0, reminded: 0, completed: 0, failed: 0 };
  for (const onb of open) {
    if (isOrgLocked(onb.workspace.org)) continue;
    try {
      const pending = Object.values(accessOf(onb)).some((e) => e && ["requested", "pending", "granted", "manual_done"].includes(e.status));
      const due = !onb.lastCheckedAt || now.getTime() - onb.lastCheckedAt.getTime() >= ACCESS_CHECK_EVERY_MS - 60_000;
      const after = pending && due ? await checkAllAccess(onb.id) : await evaluateOnboarding(onb.id);
      run.checked++;
      if (after.completedAt) {
        run.completed++;
        continue;
      }
      if (await remindIfDue(after, now)) run.reminded++;
    } catch (err) {
      run.failed++;
      console.error(`[onboarding] ${onb.id}`, err);
    }
  }
  return run;
}

async function remindIfDue(onb: ClientOnboarding, now: Date) {
  if (!onb.remindersEnabled || !onb.contactEmail || onb.remindersSent >= ONBOARDING_MAX_REMINDERS) return false;
  const settings = await settingsFor(onb.orgId);
  const every = (settings?.reminderDays ?? 3) * DAY;
  const since = (onb.lastReminderAt ?? onb.createdAt).getTime();
  if (now.getTime() - since < every) return false;
  const progress = onboardingProgress(requiredOf(onb, settings), stepsOf(onb));
  // Nothing left for the client to do (the agency or a platform holds it up): no reminder.
  if (!progress.blocking.some((b) => b.waitingOn === "client")) return false;
  // Claim the reminder first, so two workers can't both send it.
  const claimed = await prisma.clientOnboarding.updateMany({
    where: { id: onb.id, remindersSent: onb.remindersSent },
    data: { remindersSent: { increment: 1 }, lastReminderAt: now },
  });
  if (!claimed.count) return false;
  await sendOnboardingEmail(onb.id, { reminder: true });
  return true;
}
