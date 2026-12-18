import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiGenerateJson } from "./ai-client";
import { briefAiSchema } from "./campaign-agent/brief";

const messages = () => Object.getPrototypeOf(new Anthropic({ apiKey: "x" }).messages) as Anthropic["messages"];
const beta = () => Object.getPrototypeOf(new Anthropic({ apiKey: "x" }).beta.messages) as Anthropic["beta"]["messages"];

const brief = Object.fromEntries(Object.keys(briefAiSchema.shape).map((k) => [k, k === "title" || k === "reply" ? "ok" : null]));

beforeEach(() => {
  vi.stubEnv("AI_API_KEY", "test-key");
  vi.stubEnv("AI_PROVIDER", "ANTHROPIC");
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rejection = (status: number, message: string) => Anthropic.APIError.generate(status, { error: { message } }, message, new Headers());

describe("Claude and large output schemas", () => {
  it("asks for plain JSON when Claude rejects the schema, and still validates it", async () => {
    vi.spyOn(beta(), "parse").mockRejectedValue(rejection(400, "Schemas contains too many parameters with union types (19 parameters with type arrays or anyOf). (limit: 16 parameters with unions)."));
    const create = vi.spyOn(messages(), "create").mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: "```json\n" + JSON.stringify(brief) + "\n```" }],
      usage: { input_tokens: 10, output_tokens: 5 },
    } as never);
    const r = await aiGenerateJson({ schema: briefAiSchema, system: "s", prompt: "p" });
    expect(r.data).toEqual(brief);
    expect(create).toHaveBeenCalledOnce();
  });

  it("doesn't retry other failures that way", async () => {
    vi.spyOn(beta(), "parse").mockRejectedValue(rejection(400, "Your credit balance is too low"));
    const create = vi.spyOn(messages(), "create");
    await expect(aiGenerateJson({ schema: briefAiSchema, system: "s", prompt: "p" })).rejects.toMatchObject({ code: "AI_ERROR" });
    expect(create).not.toHaveBeenCalled();
  });
});
