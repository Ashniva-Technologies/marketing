/**
 * Predicted lead value: builds each lead's features from the database, trains the workspace's model nightly and
 * stores a 0-100 score, the predicted value (score x average won value) and the top reasons on the lead.
 * The model itself is pure code in @ashniva/shared (lead-scoring.ts).
 */
import { num, prisma, Prisma, type Lead } from "@ashniva/db";
import {
  MIN_LABELED_LEADS,
  RULE_WEIGHTS,
  featureLabel,
  labelOf,
  normalizeEmail,
  phoneKey,
  predictedValueOf,
  scoreIntent,
  scoreLead,
  trainLeadModel,
  type LeadScoreInput,
  type LeadScoringOverviewDTO,
  type LeadScoreWeights,
  type TrainingRow,
} from "@ashniva/shared";
import { sha256 } from "./crypto";
import { queuePredictedConversions } from "./predicted-conversions";

/** Site behaviour counts up to this long after a lead arrived (later visits would leak the outcome into training). */
const SITE_WINDOW_AFTER_MS = 10 * 60_000;
const TRAIN_DAYS = 365;
const TRAIN_MAX = 5000;
const RESCORE_DAYS = 90;
const RESCORE_MAX = 5000;
const CHUNK = 200;

type ScoredLead = Pick<Lead, "id" | "workspaceId" | "platform" | "source" | "campaignName" | "fields" | "email" | "phone" | "createdTime" | "externalId" | "status">;
const leadSelect = { id: true, workspaceId: true, platform: true, source: true, campaignName: true, fields: true, email: true, phone: true, createdTime: true, externalId: true, status: true, value: true } as const;

const REGION_KEY = /^(state|city|region|province|district|location)$|_(state|city|region)$/i;

function regionOf(fields: Record<string, string[]>) {
  for (const [k, v] of Object.entries(fields)) if (REGION_KEY.test(k.trim()) && v?.[0]?.trim()) return v[0].trim();
  return null;
}

const isCall = (l: Pick<Lead, "source" | "externalId">) => l.source === "Phone call" || l.externalId.startsWith("call:");

/** The scoring input of each lead, computed in batches (first status change from the audit log, site visits by identity). */
export async function leadScoreInputs(leads: ScoredLead[]): Promise<Map<string, LeadScoreInput>> {
  const out = new Map<string, LeadScoreInput>();
  for (let i = 0; i < leads.length; i += CHUNK) {
    const chunk = leads.slice(i, i + CHUNK);
    const ids = chunk.map((l) => l.id);
    const firstChange = await prisma.auditLog.groupBy({
      by: ["entityId"],
      where: { entityType: "lead", action: "lead.status_changed", entityId: { in: ids } },
      _min: { createdAt: true },
    });
    const contactedAt = new Map(firstChange.map((r) => [r.entityId!, r._min.createdAt]));

    // Site behaviour: the visitors who typed this lead's email or phone into a form (one-way hashes), and what they did.
    const hashesOf = new Map<string, string[]>();
    for (const l of chunk) {
      const h = [l.email ? sha256(normalizeEmail(l.email)) : null, l.phone && phoneKey(l.phone) ? sha256(phoneKey(l.phone)!) : null].filter((x): x is string => !!x);
      if (h.length) hashesOf.set(l.id, h);
    }
    const workspaceIds = [...new Set(chunk.map((l) => l.workspaceId))];
    const sites = hashesOf.size ? await prisma.siteProperty.findMany({ where: { workspaceId: { in: workspaceIds } }, select: { id: true, workspaceId: true } }) : [];
    const allHashes = [...new Set([...hashesOf.values()].flat())];
    const idents = sites.length
      ? await prisma.siteIdentity.findMany({
          where: { propertyId: { in: sites.map((s) => s.id) }, OR: [{ emailHash: { in: allHashes } }, { phoneHash: { in: allHashes } }] },
          select: { propertyId: true, visitorId: true, emailHash: true, phoneHash: true },
        })
      : [];
    const siteWorkspace = new Map(sites.map((s) => [s.id, s.workspaceId]));
    const events = idents.length
      ? await prisma.siteEvent.findMany({
          where: { OR: idents.map((v) => ({ propertyId: v.propertyId, visitorId: v.visitorId })), type: { in: ["pageview", "leave"] } },
          select: { propertyId: true, visitorId: true, type: true, path: true, sessionId: true, engagedMs: true, scrollPct: true, createdAt: true },
          orderBy: { createdAt: "asc" },
          take: 20_000,
        })
      : [];

    for (const l of chunk) {
      const hashes = hashesOf.get(l.id) ?? [];
      const visitors = new Set(
        idents.filter((v) => siteWorkspace.get(v.propertyId) === l.workspaceId && ((v.emailHash && hashes.includes(v.emailHash)) || (v.phoneHash && hashes.includes(v.phoneHash)))).map((v) => `${v.propertyId}|${v.visitorId}`),
      );
      const until = l.createdTime.getTime() + SITE_WINDOW_AFTER_MS;
      const mine = visitors.size ? events.filter((e) => visitors.has(`${e.propertyId}|${e.visitorId}`) && e.createdAt.getTime() <= until) : [];
      const views = mine.filter((e) => e.type === "pageview");
      const fields = (l.fields ?? {}) as Record<string, string[]>;
      const first = contactedAt.get(l.id);
      out.set(l.id, {
        platform: l.platform,
        source: l.source,
        campaign: l.campaignName,
        formFieldsFilled: Object.values(fields).filter((v) => Array.isArray(v) && v.some((x) => String(x ?? "").trim())).length,
        hasEmail: !!l.email?.trim(),
        hasPhone: !!l.phone?.trim(),
        minutesToFirstContact: first ? Math.max(0, Math.round((first.getTime() - l.createdTime.getTime()) / 60_000)) : null,
        pagesViewed: new Set(views.map((e) => e.path)).size,
        visits: new Set(mine.map((e) => e.sessionId)).size,
        intentScore: mine.length
          ? scoreIntent(mine.map((e) => ({ type: e.type as "pageview" | "leave", path: e.path, engagedSec: e.engagedMs == null ? null : Math.round(e.engagedMs / 1000), scrollPct: e.scrollPct, sessionId: e.sessionId }))).score
          : null,
        isCall: isCall(l),
        region: regionOf(fields),
      });
    }
  }
  return out;
}

const weightsOf = (row: { kind: string; weights: Prisma.JsonValue } | null): LeadScoreWeights => {
  const w = row?.weights as unknown as LeadScoreWeights | null;
  return w && typeof w.bias === "number" && w.weights ? w : RULE_WEIGHTS;
};

/** Scores these leads with the workspace's current model and stores the result. Queues predicted-value conversions where turned on. */
export async function scoreLeads(workspaceId: string, leadIds: string[]): Promise<number> {
  if (!leadIds.length) return 0;
  const model = await prisma.leadScoreModel.findUnique({ where: { workspaceId } });
  const weights = weightsOf(model);
  const avg = model?.avgWonValue != null ? num(model.avgWonValue) : null;
  const leads = await prisma.lead.findMany({ where: { id: { in: leadIds }, workspaceId }, select: leadSelect });
  const inputs = await leadScoreInputs(leads);
  const now = new Date();
  for (const l of leads) {
    const input = inputs.get(l.id);
    if (!input) continue;
    const { score, reasons } = scoreLead(weights, input);
    await prisma.lead.update({
      where: { id: l.id },
      data: {
        score,
        predictedValue: predictedValueOf(score, avg),
        scoreReasons: reasons.map((r) => ({ label: r.label, impact: r.impact })) as Prisma.InputJsonValue,
        scoreSource: weights.kind,
        scoredAt: now,
      },
    });
  }
  await queuePredictedConversions(leads.map((l) => l.id)).catch((err) => console.error("[lead-scoring] predicted conversions not queued", err));
  return leads.length;
}

/** Trains the workspace's model on its labeled leads (Qualified / Won vs Lost), then rescores its open leads. */
export async function trainWorkspaceModel(workspaceId: string) {
  const since = new Date(Date.now() - TRAIN_DAYS * 86_400_000);
  const labeled = await prisma.lead.findMany({
    where: { workspaceId, status: { in: ["QUALIFIED", "WON", "LOST"] }, createdTime: { gte: since } },
    select: leadSelect,
    orderBy: { createdTime: "desc" },
    take: TRAIN_MAX,
  });
  const inputs = await leadScoreInputs(labeled);
  const rows: TrainingRow[] = labeled.flatMap((l) => {
    const label = labelOf(l.status);
    const input = inputs.get(l.id);
    return label == null || !input ? [] : [{ input, label }];
  });
  const trained = trainLeadModel(rows);
  const won = await prisma.lead.aggregate({ where: { workspaceId, status: "WON", value: { gt: 0 }, createdTime: { gte: since } }, _avg: { value: true } });
  const avgWonValue = won._avg.value != null ? Math.round(num(won._avg.value) * 100) / 100 : null;
  const data = {
    kind: trained.kind,
    weights: { kind: trained.kind, bias: trained.bias, weights: trained.weights } as Prisma.InputJsonValue,
    labeled: trained.labeled,
    positives: trained.positives,
    avgWonValue,
    accuracy: trained.accuracy,
    auc: trained.auc,
    trainedAt: new Date(),
  };
  const model = await prisma.leadScoreModel.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });

  const open = await prisma.lead.findMany({
    where: { workspaceId, OR: [{ status: { in: ["NEW", "CONTACTED", "QUALIFIED"] }, createdTime: { gte: new Date(Date.now() - RESCORE_DAYS * 86_400_000) } }, { scoredAt: null }] },
    select: { id: true },
    orderBy: { createdTime: "desc" },
    take: RESCORE_MAX,
  });
  const rescored = await scoreLeads(workspaceId, open.map((l) => l.id));
  return { model, rescored };
}

/** Worker tick: scores leads that arrived since the last tick (every workspace). */
export async function scoreNewLeads(limit = 1000) {
  const fresh = await prisma.lead.findMany({
    where: { scoredAt: null, createdTime: { gte: new Date(Date.now() - 30 * 86_400_000) }, workspace: { archivedAt: null } },
    select: { id: true, workspaceId: true },
    orderBy: { createdTime: "desc" },
    take: limit,
  });
  const byWorkspace = new Map<string, string[]>();
  for (const l of fresh) byWorkspace.set(l.workspaceId, [...(byWorkspace.get(l.workspaceId) ?? []), l.id]);
  let scored = 0;
  for (const [workspaceId, ids] of byWorkspace) scored += await scoreLeads(workspaceId, ids);
  return { scored };
}

/** Nightly: retrains every active workspace that has leads. One failure never stops the others. */
export async function retrainAllModels() {
  const workspaces = await prisma.workspace.findMany({ where: { archivedAt: null, leads: { some: {} } }, select: { id: true } });
  let trained = 0;
  let failed = 0;
  for (const w of workspaces) {
    try {
      await trainWorkspaceModel(w.id);
      trained++;
    } catch (err) {
      failed++;
      console.error("[lead-scoring] training failed", w.id, err);
    }
  }
  return { trained, failed };
}

const training = new Set<string>();

/** "Retrain now": one training per workspace at a time in this process. Null when one is already running. */
export async function retrainWorkspace(workspaceId: string) {
  if (training.has(workspaceId)) return null;
  training.add(workspaceId);
  try {
    return await trainWorkspaceModel(workspaceId);
  } finally {
    training.delete(workspaceId);
  }
}

/** The model's status and settings, for the Conversions page card. */
export async function scoringOverview(workspaceId: string): Promise<LeadScoringOverviewDTO> {
  const [model, ws, scoredLeads] = await Promise.all([
    prisma.leadScoreModel.findUnique({ where: { workspaceId } }),
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true } }),
    prisma.lead.count({ where: { workspaceId, scoredAt: { not: null } } }),
  ]);
  const weights = weightsOf(model);
  return {
    kind: model?.kind === "model" ? "model" : "rules",
    labeled: model?.labeled ?? 0,
    positives: model?.positives ?? 0,
    minLabeled: MIN_LABELED_LEADS,
    avgWonValue: model?.avgWonValue != null ? num(model.avgWonValue) : null,
    accuracy: model?.accuracy ?? null,
    auc: model?.auc ?? null,
    trainedAt: model?.trainedAt?.toISOString() ?? null,
    scoredLeads,
    topFeatures: Object.entries(weights.weights)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 8)
      .map(([k, w]) => ({ label: featureLabel(k), impact: Math.round(w * 100) / 100 })),
    sendPredicted: model?.sendPredicted ?? false,
    predictedEventName: model?.predictedEventName ?? "QualifiedPredicted",
    googleStage: model?.googleStage === "QUALIFIED" ? "QUALIFIED" : "WON",
    minScore: model?.minScore ?? 0,
    currency: ws.currency,
  };
}
