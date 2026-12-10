/**
 * Client onboarding, the client's side: no account, just the link's token (expiring, revocable).
 * Mounted at /api/portal/onboarding so it works on the app's own host and on an agency's verified
 * portal domain (where only /api/portal/* is served). On a portal domain the link must belong to
 * that domain's organization.
 */
import { checkAllAccess, evaluateOnboarding, getFile, isOrgLocked, keyFromUrl, onboardingForToken, settingsFor, stepState, submitAccess, updateOnboarding } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import {
  ONBOARDING_FILE_KIND_KEYS,
  clientGoalsSchema,
  onboardingAccessSchema,
  onboardingBrandSchema,
  onboardingBusinessSchema,
  onboardingCompetitorsSchema,
  onboardingTermsSchema,
  type OnboardingFileKind,
} from "@ashniva/shared";
import { Router, type NextFunction, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError, badRequest, notFound, parse } from "../lib/errors";
import {
  brandFileContent,
  brandKitUpload,
  publicDTO,
  removeBrandFile,
  saveBrand,
  saveBusiness,
  saveCompetitors,
  saveGoalsStep,
  storeBrandFiles,
} from "../lib/onboarding";

export const onboardingPublicRouter = Router();

const limiter = (limit: number) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a minute and try again." } },
  });
const readLimiter = limiter(120);
const writeLimiter = limiter(40);
/** Asking Meta / Google whether access was given: a few times a minute is plenty. */
const checkLimiter = limiter(6);

type Loaded = NonNullable<Awaited<ReturnType<typeof onboardingForToken>>>;
declare global {
  namespace Express {
    interface Request {
      onboarding?: Loaded;
    }
  }
}

const unavailable = () => new HttpError(404, "ONBOARDING_UNAVAILABLE", "This onboarding link isn't valid any more. Ask your agency for a new one.");

async function loadOnboarding(req: Request, res: Response, next: NextFunction) {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" });
  const onb = await onboardingForToken(String(req.params.token ?? ""));
  if (!onb || isOrgLocked(onb.workspace.org)) throw unavailable();
  // On an agency's portal domain, only that agency's links open.
  if (req.portal && req.portal.orgId !== onb.orgId) throw unavailable();
  req.onboarding = onb;
  if (req.method !== "GET" || !onb.lastClientSeenAt || Date.now() - onb.lastClientSeenAt.getTime() > 5 * 60_000) {
    await prisma.clientOnboarding.update({ where: { id: onb.id }, data: { lastClientSeenAt: new Date() } });
  }
  next();
}

/** Once onboarding is complete the answers stay viewable; changes then go through the agency. */
function openForChanges(req: Request, _res: Response, next: NextFunction) {
  if (req.onboarding!.completedAt) throw new HttpError(409, "ONBOARDING_COMPLETE", "Onboarding is complete. Contact your agency to change anything.");
  next();
}

async function respond(req: Request, res: Response) {
  const onb = await prisma.clientOnboarding.findUniqueOrThrow({ where: { id: req.onboarding!.id }, include: { workspace: { select: { id: true, name: true } } } });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: onb.orgId }, include: { clientPortal: { select: { appName: true, supportEmail: true } } } });
  res.json(await publicDTO(onb, org, await settingsFor(onb.orgId)));
}

const r = onboardingPublicRouter;
r.use("/:token", readLimiter, loadOnboarding);

r.get("/:token", respond);

/** The agency's logo (the main app's /api/files isn't served on portal domains). */
r.get("/:token/logo", async (req, res) => {
  const org = req.onboarding!.workspace.org;
  const key = org.brandLogoKey ?? keyFromUrl(org.brandLogoUrl);
  const file = key ? await getFile(key) : null;
  if (!file) {
    if (org.brandLogoUrl && /^https:\/\//i.test(org.brandLogoUrl)) return void res.redirect(302, org.brandLogoUrl);
    throw notFound("File");
  }
  res.set({ "Content-Type": file.contentType, "Cache-Control": "private, max-age=300", "Content-Security-Policy": "default-src 'none'" });
  res.send(file.data);
});

r.put("/:token/business", writeLimiter, openForChanges, async (req, res) => {
  await saveBusiness(req.onboarding!, parse(onboardingBusinessSchema, req.body), "client");
  await respond(req, res);
});

r.put("/:token/goals", writeLimiter, openForChanges, async (req, res) => {
  await saveGoalsStep(req.onboarding!, parse(clientGoalsSchema, req.body), "client");
  await respond(req, res);
});

r.put("/:token/brand", writeLimiter, openForChanges, async (req, res) => {
  await saveBrand(req.onboarding!, parse(onboardingBrandSchema, req.body), "client");
  await respond(req, res);
});

r.post("/:token/files", writeLimiter, openForChanges, brandKitUpload.array("files", 10), async (req, res) => {
  const kind = parse(z.object({ kind: z.enum(ONBOARDING_FILE_KIND_KEYS) }), req.body).kind as OnboardingFileKind;
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest("Choose a file to upload.");
  res.status(201).json(await storeBrandFiles(req.onboarding!, kind, files));
});

async function fileOf(req: Request) {
  const file = await prisma.onboardingFile.findFirst({ where: { id: String(req.params.fileId), onboardingId: req.onboarding!.id } });
  if (!file) throw notFound("File");
  return file;
}

r.get("/:token/files/:fileId", async (req, res) => {
  const file = await fileOf(req);
  const content = await brandFileContent(file);
  if (!content) throw notFound("File");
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

r.delete("/:token/files/:fileId", writeLimiter, openForChanges, async (req, res) => {
  await removeBrandFile(await fileOf(req));
  res.status(204).end();
});

r.put("/:token/competitors", writeLimiter, openForChanges, async (req, res) => {
  await saveCompetitors(req.onboarding!, parse(onboardingCompetitorsSchema, req.body).competitors, "client");
  await respond(req, res);
});

r.put("/:token/access", writeLimiter, openForChanges, async (req, res) => {
  const input = parse(onboardingAccessSchema, req.body);
  const platforms = req.onboarding!.platforms;
  if (input.meta?.adAccountId && !platforms.includes("META")) throw badRequest("Your agency didn't ask for Meta access.");
  if (input.google?.customerId && !platforms.includes("GOOGLE")) throw badRequest("Your agency didn't ask for Google Ads access.");
  const manual = (input.manual ?? []).filter((m) => platforms.includes(m.platform));
  await submitAccess(req.onboarding!.id, { meta: input.meta, google: input.google, manual });
  await respond(req, res);
});

r.post("/:token/access/check", checkLimiter, async (req, res) => {
  await checkAllAccess(req.onboarding!.id);
  await respond(req, res);
});

/** "Check install": events from the website (the site's own tracker check), plus the conversion setup. */
r.post("/:token/tracking/check", checkLimiter, async (req, res) => {
  await evaluateOnboarding(req.onboarding!.id);
  await respond(req, res);
});

r.post("/:token/terms", writeLimiter, openForChanges, async (req, res) => {
  const input = parse(onboardingTermsSchema, req.body);
  const settings = await settingsFor(req.onboarding!.orgId);
  if (!settings?.termsText && !settings?.termsUrl) throw badRequest("There are no terms to accept.");
  await updateOnboarding(req.onboarding!.id, ({ steps }) => ({
    steps: { ...steps, terms: stepState("done", "client") },
    data: { termsAcceptedAt: new Date(), termsAcceptedBy: input.name, termsAcceptedIp: req.ip ?? null },
  }));
  await evaluateOnboarding(req.onboarding!.id);
  await respond(req, res);
});

/** Optional steps the client doesn't need (e.g. no competitors), or "I've done it" for steps the agency confirms. */
r.post("/:token/steps/:step", writeLimiter, openForChanges, async (req, res) => {
  const { action } = parse(z.object({ action: z.enum(["skip", "done_by_me"]) }), req.body);
  const step = parse(z.enum(["competitors", "brand", "tracking", "ad_access"]), req.params.step);
  if (action === "skip" && step !== "competitors" && req.onboarding!.requiredSteps.includes(step)) throw badRequest("This step is required.");
  await updateOnboarding(req.onboarding!.id, ({ steps }) => ({
    steps: { ...steps, [step]: action === "skip" ? stepState("skipped", "client") : stepState("waiting", "client", "The client says it's done") },
  }));
  await evaluateOnboarding(req.onboarding!.id);
  await respond(req, res);
});
