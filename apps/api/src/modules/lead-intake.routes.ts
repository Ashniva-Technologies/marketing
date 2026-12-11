/**
 * Where a CRM or website sends leads. Mounted at /api/inbound:
 *   POST /leads          with `Authorization: Bearer lk_live_…`
 *   POST /leads/lk_live_…  for tools that only let you paste a URL
 */
import { googleKeyMatches, googleLeadToIntake, ingestLeads, isOrgLocked, sha256 } from "@ashniva/core";
import { prisma } from "@ashniva/db";
import { LEAD_INTAKE_MAX_BATCH, PLANS, type PlanId } from "@ashniva/shared";
import express, { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { badRequest, HttpError } from "../lib/errors";

export const leadIntakeRouter = Router();

const keyOf = (req: Request) => {
  const header = req.get("authorization") ?? "";
  const fromHeader = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return fromHeader || req.get("x-api-key")?.trim() || String(req.params.key ?? "");
};

async function sourceOf(req: Request) {
  const key = keyOf(req);
  const source = key.startsWith("lk_live_")
    ? await prisma.leadSource.findUnique({ where: { keyHash: sha256(key) }, include: { workspace: { include: { org: true } } } })
    : null;
  if (!source || source.revokedAt || source.workspace.archivedAt) throw new HttpError(401, "UNAUTHORIZED", "This lead key is missing, wrong or has been revoked.");
  const { org } = source.workspace;
  if (!PLANS[org.plan as PlanId].features.includes("public_api")) throw new HttpError(402, "FEATURE_LOCKED", "Receiving CRM leads requires the Agency plan.");
  if (isOrgLocked(org)) throw new HttpError(402, "ORG_LOCKED", "This organization's plan is inactive.");
  return source;
}

leadIntakeRouter.use(
  rateLimit({
    windowMs: 60_000,
    limit: 300,
    // Per sender address: a key-based limit would let someone guessing keys start fresh each try.
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ""),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests. Send up to 300 a minute, or batch several leads in one." } },
  }),
);
// Many tools post forms rather than JSON.
leadIntakeRouter.use(express.urlencoded({ extended: false, limit: "200kb" }));

// Lets a sender check that the address and key work without adding anything.
leadIntakeRouter.get(["/leads", "/leads/:key"], async (req, res) => {
  const source = await sourceOf(req);
  res.json({ status: "ok", source: source.name, workspace: source.workspace.name });
});

leadIntakeRouter.post(["/leads", "/leads/:key"], async (req, res) => {
  const source = await sourceOf(req);
  const body: unknown = req.body;
  const batch = body && typeof body === "object" && "leads" in body ? (body as { leads: unknown }).leads : body;
  const items = Array.isArray(batch) ? batch : [batch];
  if (!body || typeof body !== "object" || !Object.keys(body).length) throw badRequest("Send the lead as a JSON body.");
  if (!items.length) throw badRequest("There are no leads in this request.");
  if (items.length > LEAD_INTAKE_MAX_BATCH) throw badRequest(`Send at most ${LEAD_INTAKE_MAX_BATCH} leads at a time.`);

  const result = await ingestLeads(source, items);
  // All rejected = the sender must see a failure, not a success.
  res.status(result.rejected === result.received ? 422 : result.created ? 201 : 200).json(result);
});

/**
 * Google Ads lead form webhook: POST /leads/google/gw_live_… with Google's `google_key` in the body.
 * Google expects 200 on success (a 5xx is retried, a 4xx is not), so a test lead is acknowledged and not stored.
 * https://developers.google.com/google-ads/webhook/docs/implementation
 */
leadIntakeRouter.post("/leads/google/:token", async (req, res) => {
  const token = String(req.params.token ?? "");
  const found = token.startsWith("gw_live_")
    ? await prisma.leadSource.findUnique({ where: { keyHash: sha256(token) }, include: { workspace: { include: { org: true } } } })
    : null;
  const body: unknown = req.body;
  const data = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!found || found.kind !== "GOOGLE" || found.revokedAt || found.workspace.archivedAt || !data || !googleKeyMatches(data.google_key, found.googleKeyHash)) {
    throw new HttpError(401, "UNAUTHORIZED", "This webhook address or Google key is wrong or has been rotated.");
  }
  const { org } = found.workspace;
  if (!PLANS[org.plan as PlanId].features.includes("public_api")) throw new HttpError(402, "FEATURE_LOCKED", "Receiving Google leads requires the Agency plan.");
  if (isOrgLocked(org)) throw new HttpError(402, "ORG_LOCKED", "This organization's plan is inactive.");

  if (data.is_test === true || data.is_test === "true") {
    res.status(200).json({ status: "ignored", reason: "test lead" });
    return;
  }
  if (!data.lead_id) throw badRequest("A Google lead has a lead_id.");
  const result = await ingestLeads(found, [googleLeadToIntake(data)]);
  if (result.rejected) throw new HttpError(422, "LEAD_REJECTED", result.results[0]?.message ?? "This lead couldn't be saved.");
  res.status(200).json({ status: result.created ? "created" : "duplicate" });
});
