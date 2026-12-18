/**
 * The AI copilot chat: ask about the workspace's numbers, read and delete your own chats, and turn a
 * suggested action into an "ask first" approval. Mounted under the workspace router (after loadWorkspace).
 */
import {
  AiError,
  CopilotActionError,
  CopilotError,
  askCopilot,
  copilotStatus,
  dayIn,
  deleteCopilotConversation,
  deleteMemory,
  listMemories,
  saveMemory,
  getCopilotConversation,
  listCopilotConversations,
  runCopilotAction,
  type CopilotContext,
} from "@ashniva/core";
import { COPILOT_BURST_PER_10_MIN, agentMemorySaveSchema, can, copilotActionRunSchema, copilotAskSchema, type PlanId, type Role } from "@ashniva/shared";
import { Router, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, parse } from "../lib/errors";
import { requireFeature, requirePermission } from "../middleware/auth";

export const aiCopilotRouter = Router({ mergeParams: true });

const askLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: COPILOT_BURST_PER_10_MIN,
  keyGenerator: (req) => req.userId ?? ipKeyGenerator(req.ip ?? ""),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  // Refused or failed questions (validation, no tokens, AI down) don't use up the burst allowance.
  skipFailedRequests: true,
  message: { error: { code: "RATE_LIMITED", message: "That's a lot of questions in a few minutes. Wait a little and ask again." } },
});

export const copilotCtx = (req: Request): CopilotContext => ({
  orgId: req.org!.id,
  workspaceId: req.workspace!.id,
  userId: req.userId!,
  role: req.membership!.role as Role,
  plan: req.org!.plan as PlanId,
  currency: req.workspace!.currency,
  timezone: req.workspace!.timezone,
  today: dayIn(new Date(), req.workspace!.timezone),
});

/** Core errors become the API's error shape. */
function mapped(err: unknown): unknown {
  if (err instanceof CopilotError) return new HttpError(err.status, err.code, err.message);
  if (err instanceof CopilotActionError) return new HttpError(err.status, err.status === 404 ? "NOT_FOUND" : err.status === 403 ? "FORBIDDEN" : "CONFLICT", err.message);
  if (err instanceof AiError) return new HttpError(err.status, err.code, err.message);
  return err;
}

aiCopilotRouter.get("/copilot/status", requirePermission("data:view"), async (req, res) => {
  res.json(await copilotStatus(copilotCtx(req)));
});

aiCopilotRouter.use("/copilot", requirePermission("data:view"), requireFeature("ai_assistant"));

aiCopilotRouter.get("/copilot/conversations", async (req, res) => {
  res.json(await listCopilotConversations(copilotCtx(req)));
});

aiCopilotRouter.get("/copilot/conversations/:conversationId", async (req, res) => {
  try {
    res.json(await getCopilotConversation(copilotCtx(req), String(req.params.conversationId)));
  } catch (err) {
    throw mapped(err);
  }
});

aiCopilotRouter.delete("/copilot/conversations/:conversationId", async (req, res) => {
  try {
    await deleteCopilotConversation(copilotCtx(req), String(req.params.conversationId));
    res.status(204).end();
  } catch (err) {
    throw mapped(err);
  }
});

aiCopilotRouter.post("/copilot/ask", askLimiter, async (req, res) => {
  const input = parse(copilotAskSchema, req.body ?? {});
  try {
    res.json(await askCopilot(copilotCtx(req), input));
  } catch (err) {
    throw mapped(err);
  }
});

aiCopilotRouter.post("/copilot/actions", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(copilotActionRunSchema, req.body ?? {});
  try {
    res.json(await runCopilotAction(copilotCtx(req), input.messageId, input.actionId));
  } catch (err) {
    throw mapped(err);
  }
});

// What the agent remembers in this workspace. Anyone can read it; changing it needs campaigns:edit.
aiCopilotRouter.get("/copilot/memory", async (req, res) => {
  res.json(await listMemories(req.workspace!.id, req.membership!.role as Role));
});

aiCopilotRouter.post("/copilot/memory", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(agentMemorySaveSchema.required(), req.body ?? {});
  res.status(201).json(await saveMemory(req.org!.id, req.workspace!.id, req.membership!.role as Role, input));
});

aiCopilotRouter.put("/copilot/memory/:memoryId", requirePermission("campaigns:edit"), async (req, res) => {
  const input = parse(agentMemorySaveSchema, req.body ?? {});
  const saved = await saveMemory(req.org!.id, req.workspace!.id, req.membership!.role as Role, { id: String(req.params.memoryId), answer: input.answer });
  if (!saved) throw new HttpError(404, "NOT_FOUND", "Memory not found.");
  res.json(saved);
});

// Someone who can't edit memory can still drop an answer the AI taught it (the "didn't help" button).
aiCopilotRouter.delete("/copilot/memory/:memoryId", async (req, res) => {
  const role = req.membership!.role as Role;
  if (!(await deleteMemory(req.workspace!.id, String(req.params.memoryId), role, !can(role, "campaigns:edit")))) throw new HttpError(404, "NOT_FOUND", "Memory not found.");
  res.status(204).end();
});
