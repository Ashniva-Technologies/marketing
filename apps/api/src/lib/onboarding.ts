/**
 * Client onboarding: what the agency and the client see (DTOs), brand kit uploads, and saving the
 * client's answers. The routes in modules/onboarding-*.routes.ts stay thin around these.
 */
import {
  accessOf,
  audit,
  decryptSecret,
  deleteFile,
  ensureTrackedSite,
  evaluateOnboarding,
  getFile,
  goalsFor,
  makeKey,
  monthOf,
  onboardingOrigin,
  onboardingPath,
  platformsOf,
  putFile,
  requiredOf,
  saveGoals,
  settingsFor,
  stepState,
  stepsOf,
  trackingOf,
  updateOnboarding,
  dayIn,
} from "@ashniva/core";
import { prisma, type ClientBusinessProfile, type ClientOnboarding, type OnboardingFile, type OnboardingSettings, type Organization, type Prisma, type Workspace } from "@ashniva/db";
import {
  CURRENCIES,
  ONBOARDING_FILE_KINDS,
  ONBOARDING_STEPS,
  onboardingProgress,
  onboardingShareText,
  parseClientGoals,
  type ClientGoals,
  type OnboardingBrandInput,
  type OnboardingBusinessInput,
  type OnboardingClientDTO,
  type OnboardingClientDetailDTO,
  type OnboardingCompetitor,
  type OnboardingFileDTO,
  type OnboardingFileKind,
  type OnboardingPublicDTO,
  type OnboardingSettingsDTO,
  type OnboardingStepDTO,
} from "@ashniva/shared";
import { imageSize } from "image-size";
import multer from "multer";
import { badRequest } from "./errors";

type OrgLike = Pick<Organization, "id" | "plan" | "trialEndsAt" | "subscriptionStatus" | "currentPeriodEnd">;
type Onb = ClientOnboarding & { workspace: Pick<Workspace, "id" | "name"> };

const DEFAULT_COLOR = "#e8704e";

export function stepsDTO(onb: ClientOnboarding, settings: OnboardingSettings | null): OnboardingStepDTO[] {
  const required = requiredOf(onb, settings);
  const steps = stepsOf(onb);
  return ONBOARDING_STEPS.filter((s) => s.key !== "terms" || required.includes("terms")).map((s) => ({
    key: s.key,
    label: s.label,
    required: required.includes(s.key),
    status: steps[s.key]?.status ?? "todo",
    ...(steps[s.key]?.at ? { at: steps[s.key]!.at } : {}),
    ...(steps[s.key]?.by ? { by: steps[s.key]!.by } : {}),
    ...(steps[s.key]?.note ? { note: steps[s.key]!.note } : {}),
  }));
}

export async function linkOf(onb: ClientOnboarding, org: OrgLike) {
  return `${await onboardingOrigin(org)}${onboardingPath(decryptSecret(onb.tokenEnc))}`;
}

export async function clientDTO(onb: Onb, org: OrgLike, settings: OnboardingSettings | null): Promise<OnboardingClientDTO> {
  const now = new Date();
  const usable = !onb.revokedAt && onb.expiresAt > now;
  return {
    id: onb.id,
    workspaceId: onb.workspaceId,
    workspaceName: onb.workspace.name,
    contactName: onb.contactName,
    contactEmail: onb.contactEmail,
    contactPhone: onb.contactPhone,
    steps: stepsDTO(onb, settings),
    progress: onboardingProgress(requiredOf(onb, settings), stepsOf(onb)),
    platforms: platformsOf(onb),
    access: accessOf(onb),
    link: { url: usable ? await linkOf(onb, org) : null, expiresAt: onb.expiresAt.toISOString(), revoked: Boolean(onb.revokedAt), expired: onb.expiresAt <= now },
    remindersEnabled: onb.remindersEnabled,
    remindersSent: onb.remindersSent,
    lastReminderAt: onb.lastReminderAt?.toISOString() ?? null,
    lastClientSeenAt: onb.lastClientSeenAt?.toISOString() ?? null,
    completedAt: onb.completedAt?.toISOString() ?? null,
    createdAt: onb.createdAt.toISOString(),
    templateId: onb.templateId,
  };
}

const fileDTO = (f: OnboardingFile): OnboardingFileDTO => ({ id: f.id, kind: f.kind as OnboardingFileKind, name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes, creativeId: f.creativeId });

const businessDTO = (p: ClientBusinessProfile | null): OnboardingBusinessInput | null =>
  p
    ? {
        businessName: p.businessName,
        legalName: p.legalName,
        website: p.website,
        industry: p.industry,
        city: p.city,
        country: p.country,
        timezone: p.timezone,
        currency: p.currency as OnboardingBusinessInput["currency"],
        gstin: p.gstin,
        billingAddress: p.billingAddress,
        billingEmail: p.billingEmail,
      }
    : null;

const brandOf = (onb: ClientOnboarding): OnboardingBrandInput | null => (onb.brandKit && typeof onb.brandKit === "object" ? (onb.brandKit as OnboardingBrandInput) : null);
const competitorsOf = (onb: ClientOnboarding): OnboardingCompetitor[] => (Array.isArray(onb.competitors) ? (onb.competitors as OnboardingCompetitor[]) : []);

export async function clientDetailDTO(onb: Onb, org: OrgLike & { name: string; brandName: string | null }, settings: OnboardingSettings | null): Promise<OnboardingClientDetailDTO> {
  const [base, profile, files, tracking] = await Promise.all([
    clientDTO(onb, org, settings),
    prisma.clientBusinessProfile.findUnique({ where: { workspaceId: onb.workspaceId } }),
    prisma.onboardingFile.findMany({ where: { onboardingId: onb.id }, orderBy: { createdAt: "asc" } }),
    trackingOf(onb.workspaceId),
  ]);
  const business = businessDTO(profile);
  return {
    ...base,
    business: business && profile ? { ...business, updatedAt: profile.updatedAt.toISOString() } : null,
    goals: parseClientGoals(onb.goals),
    brand: brandOf(onb),
    competitors: competitorsOf(onb),
    files: files.map(fileDTO),
    tracking,
    terms: { acceptedAt: onb.termsAcceptedAt?.toISOString() ?? null, acceptedBy: onb.termsAcceptedBy },
    shareText: base.link.url ? onboardingShareText({ agencyName: org.brandName || org.name, contactName: onb.contactName, clientName: onb.workspace.name, url: base.link.url }) : "",
  };
}

export const settingsDTO = (s: OnboardingSettings | null): OnboardingSettingsDTO => ({
  metaBusinessId: s?.metaBusinessId ?? null,
  metaConnectionId: s?.metaConnectionId ?? null,
  googleManagerId: s?.googleManagerId ?? null,
  googleConnectionId: s?.googleConnectionId ?? null,
  agencyEmail: s?.agencyEmail ?? null,
  termsText: s?.termsText ?? null,
  termsUrl: s?.termsUrl ?? null,
  reminderDays: s?.reminderDays ?? 3,
});

export async function publicDTO(
  onb: Onb,
  org: Organization & { clientPortal: { appName: string | null; supportEmail: string | null } | null },
  settings: OnboardingSettings | null,
): Promise<OnboardingPublicDTO> {
  const [profile, files, tracking] = await Promise.all([
    prisma.clientBusinessProfile.findUnique({ where: { workspaceId: onb.workspaceId } }),
    prisma.onboardingFile.findMany({ where: { onboardingId: onb.id }, orderBy: { createdAt: "asc" } }),
    trackingOf(onb.workspaceId),
  ]);
  const required = requiredOf(onb, settings);
  return {
    agency: { name: org.clientPortal?.appName || org.brandName || org.name, color: org.brandColor || DEFAULT_COLOR, hasLogo: Boolean(org.brandLogoUrl), supportEmail: org.clientPortal?.supportEmail ?? settings?.agencyEmail ?? null },
    clientName: onb.workspace.name,
    contactName: onb.contactName,
    steps: stepsDTO(onb, settings),
    progress: onboardingProgress(required, stepsOf(onb)),
    business: businessDTO(profile),
    goals: parseClientGoals(onb.goals),
    brand: brandOf(onb),
    competitors: competitorsOf(onb),
    files: files.map(fileDTO),
    platforms: platformsOf(onb),
    access: accessOf(onb),
    agencyIds: {
      metaBusinessId: settings?.metaBusinessId ?? null,
      googleManagerId: settings?.googleManagerId ?? null,
      agencyEmail: settings?.agencyEmail ?? null,
      metaApi: Boolean(settings?.metaBusinessId && settings.metaConnectionId),
      googleApi: Boolean(settings?.googleManagerId && settings.googleConnectionId),
    },
    tracking,
    terms: required.includes("terms") ? { text: settings?.termsText ?? null, url: settings?.termsUrl ?? null, acceptedAt: onb.termsAcceptedAt?.toISOString() ?? null, acceptedBy: onb.termsAcceptedBy } : null,
    expiresAt: onb.expiresAt.toISOString(),
    completedAt: onb.completedAt?.toISOString() ?? null,
    currencies: CURRENCIES,
  };
}

// ───────── Saving the client's answers ─────────

/** Business details go to ClientBusinessProfile (read by invoicing too); the workspace takes the time zone and currency. */
export async function saveBusiness(onb: ClientOnboarding, input: OnboardingBusinessInput, by: "client" | "agency") {
  const data = { ...input, orgId: onb.orgId };
  await prisma.$transaction([
    prisma.clientBusinessProfile.upsert({ where: { workspaceId: onb.workspaceId }, create: { workspaceId: onb.workspaceId, ...data }, update: data }),
    prisma.workspace.update({ where: { id: onb.workspaceId }, data: { timezone: input.timezone, currency: input.currency } }),
  ]);
  await ensureTrackedSite({ id: onb.workspaceId, orgId: onb.orgId }, input.website, onb.createdById);
  await updateOnboarding(onb.id, ({ steps }) => ({ steps: { ...steps, business: stepState("done", by) } }));
  return evaluateOnboarding(onb.id);
}

/**
 * Goals are stored on the onboarding as entered, and as the workspace's monthly goals from this month
 * on (workspace-goals.ts, shared with client updates and the portal). Revenue set there is kept.
 */
export async function saveGoalsStep(onb: ClientOnboarding, goals: ClientGoals, by: "client" | "agency") {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: onb.workspaceId }, select: { id: true, orgId: true, timezone: true } });
  const month = monthOf(dayIn(new Date(), ws.timezone));
  const { goals: existing } = await goalsFor(ws.id, month);
  await saveGoals(ws, month, { leads: goals.targetLeads, cpl: goals.targetCpl, roas: goals.targetRoas, spend: goals.monthlyBudget, revenue: existing.revenue }, null);
  await updateOnboarding(onb.id, ({ steps }) => ({ steps: { ...steps, goals: stepState("done", by) }, data: { goals: goals as unknown as Prisma.InputJsonValue } }));
  return evaluateOnboarding(onb.id);
}

export async function saveBrand(onb: ClientOnboarding, brand: OnboardingBrandInput, by: "client" | "agency") {
  const files = await prisma.onboardingFile.count({ where: { onboardingId: onb.id } });
  if (!files && !brand.colors.length && !brand.fonts.length && !brand.guidelines) throw badRequest("Add a logo, a colour or a font first.");
  await updateOnboarding(onb.id, ({ steps }) => ({ steps: { ...steps, brand: stepState("done", by) }, data: { brandKit: brand as unknown as Prisma.InputJsonValue } }));
  return evaluateOnboarding(onb.id);
}

export async function saveCompetitors(onb: ClientOnboarding, competitors: OnboardingCompetitor[], by: "client" | "agency") {
  await updateOnboarding(onb.id, ({ steps }) => ({
    steps: { ...steps, competitors: stepState(competitors.length ? "done" : "skipped", by, competitors.length ? null : "No competitors listed") },
    data: { competitors: competitors as unknown as Prisma.InputJsonValue },
  }));
  return evaluateOnboarding(onb.id);
}

// ───────── Brand kit files ─────────

/** Up to 10 files per request, 20 MB each (each kind has its own smaller limit, checked after). */
export const brandKitUpload = multer({ storage: multer.memoryStorage(), defParamCharset: "utf8", limits: { fileSize: 20 * 1024 * 1024, files: 10 } });

/** The real type from the bytes (whatever the browser said), or null when the kind doesn't take it. */
export function sniffBrandFile(kind: OnboardingFileKind, buf: Buffer): { mime: string; image: boolean } | null {
  const head = buf.subarray(0, 8).toString("latin1");
  if (kind === "font") {
    const sig = buf.length >= 4 ? buf.readUInt32BE(0) : 0;
    if (sig === 0x00010000) return { mime: "font/ttf", image: false };
    if (head.startsWith("OTTO")) return { mime: "font/otf", image: false };
    if (head.startsWith("wOFF")) return { mime: "font/woff", image: false };
    if (head.startsWith("wOF2")) return { mime: "font/woff2", image: false };
    return null;
  }
  if (head.startsWith("%PDF")) return kind === "guidelines" ? { mime: "application/pdf", image: false } : null;
  let type: string | undefined;
  try {
    type = imageSize(buf).type;
  } catch {
    return null;
  }
  const mime = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" }[type ?? ""];
  if (!mime || !(ONBOARDING_FILE_KINDS[kind].types as readonly string[]).includes(mime)) return null;
  return { mime, image: mime !== "image/svg+xml" };
}

/**
 * Stores brand kit files. Logos and product photos (PNG/JPG/WebP) also go to the workspace's
 * creatives library (tagged brand-kit), which then owns the stored file; SVG logos, PDFs and fonts stay here.
 */
export async function storeBrandFiles(onb: ClientOnboarding, kind: OnboardingFileKind, files: Express.Multer.File[]) {
  const spec = ONBOARDING_FILE_KINDS[kind];
  const have = await prisma.onboardingFile.count({ where: { onboardingId: onb.id, kind } });
  if (have + files.length > spec.max) throw badRequest(`${spec.label}: at most ${spec.max} files.`);
  const checked = files.map((f) => {
    if (f.size > spec.maxBytes) throw badRequest(`${f.originalname}: ${spec.label.toLowerCase()} must be under ${Math.round(spec.maxBytes / 1024 / 1024)} MB.`);
    const sniffed = sniffBrandFile(kind, f.buffer);
    if (!sniffed) throw badRequest(`${f.originalname}: this file type isn't accepted for ${spec.label.toLowerCase()}.`);
    return { f, ...sniffed };
  });
  const created: OnboardingFile[] = [];
  for (const { f, mime, image } of checked) {
    const name = f.originalname.slice(0, 200);
    const stored = await putFile(makeKey(image ? `creatives/${onb.orgId}` : `onboarding/${onb.orgId}`, f.originalname), f.buffer, mime);
    let creativeId: string | null = null;
    if (image) {
      let dim: { width?: number; height?: number } = {};
      try {
        dim = imageSize(f.buffer);
      } catch {
        // checked above
      }
      const creative = await prisma.creative.create({
        data: { orgId: onb.orgId, workspaceId: onb.workspaceId, name, type: "IMAGE", mimeType: mime, sizeBytes: f.size, width: dim.width ?? null, height: dim.height ?? null, storageKey: stored.key, url: stored.url, tags: ["brand-kit", kind] },
      });
      creativeId = creative.id;
    }
    created.push(await prisma.onboardingFile.create({ data: { onboardingId: onb.id, kind, name, mimeType: mime, sizeBytes: f.size, storageKey: image ? null : stored.key, creativeId } }));
  }
  await audit({ orgId: onb.orgId, workspaceId: onb.workspaceId, action: "onboarding.files_uploaded", entityType: "workspace", entityId: onb.workspaceId, entityName: `${created.length} ${spec.label.toLowerCase()}` });
  return created.map(fileDTO);
}

/** The bytes of a brand kit file (from the creatives library when it went there). */
export async function brandFileContent(file: OnboardingFile) {
  let key = file.storageKey;
  if (!key && file.creativeId) key = (await prisma.creative.findUnique({ where: { id: file.creativeId }, select: { storageKey: true } }))?.storageKey ?? null;
  return key ? getFile(key) : null;
}

/** Removes a file. One that went to the creatives library stays there (the team may already use it). */
export async function removeBrandFile(file: OnboardingFile) {
  await prisma.onboardingFile.delete({ where: { id: file.id } });
  if (file.storageKey) await deleteFile(file.storageKey).catch(() => undefined);
}

export { settingsFor };
