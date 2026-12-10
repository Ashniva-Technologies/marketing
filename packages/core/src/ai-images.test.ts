/** Variant image generation: off unless AI_IMAGE_MODEL is set with a Gemini or OpenAI key; the exact requests each provider gets (mocked fetch). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiGenerateImage, aiImageConfig } from "./ai-images";

const B64 = Buffer.from("png-bytes").toString("base64");
let calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
let reply: unknown = {};

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("image generation switch", () => {
  it("is off without AI_IMAGE_MODEL, and for providers without an image API", async () => {
    vi.stubEnv("AI_API_KEY", "k");
    vi.stubEnv("AI_PROVIDER", "GEMINI");
    vi.stubEnv("AI_IMAGE_MODEL", "");
    expect(aiImageConfig()).toBeNull();
    await expect(aiGenerateImage("a sofa", { aspectRatio: "1:1" })).rejects.toMatchObject({ status: 503, code: "AI_IMAGES_OFF" });
    vi.stubEnv("AI_IMAGE_MODEL", "some-model");
    vi.stubEnv("AI_PROVIDER", "ANTHROPIC");
    expect(aiImageConfig()).toBeNull();
    vi.stubEnv("AI_PROVIDER", "OPENAI_COMPATIBLE");
    expect(aiImageConfig()).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("charges AI_IMAGE_TOKENS per image, 10,000 by default", () => {
    vi.stubEnv("AI_API_KEY", "k");
    vi.stubEnv("AI_PROVIDER", "OPENAI");
    vi.stubEnv("AI_IMAGE_MODEL", "gpt-image-2.5-flare");
    expect(aiImageConfig()).toMatchObject({ provider: "OPENAI", tokens: 10_000 });
    vi.stubEnv("AI_IMAGE_TOKENS", "4000");
    expect(aiImageConfig()!.tokens).toBe(4000);
  });
});

describe("providers", () => {
  it("Gemini: Interactions API with an image response format", async () => {
    vi.stubEnv("AI_API_KEY", "gk");
    vi.stubEnv("AI_PROVIDER", "GEMINI");
    vi.stubEnv("AI_IMAGE_MODEL", "gemini-3.1-flash-image");
    reply = { steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text: "here" }, { type: "image", data: B64, mime_type: "image/png" }] }] };
    const img = await aiGenerateImage("a sofa", { aspectRatio: "4:5" });
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    expect(calls[0]!.headers["x-goog-api-key"]).toBe("gk");
    expect(calls[0]!.body).toEqual({ model: "gemini-3.1-flash-image", input: [{ type: "text", text: "a sofa" }], response_format: { type: "image", mime_type: "image/png", aspect_ratio: "4:5" } });
    expect(img).toEqual({ mimeType: "image/png", data: Buffer.from("png-bytes"), model: "gemini-3.1-flash-image" });
  });

  it("OpenAI: images/generations, base64 back", async () => {
    vi.stubEnv("AI_API_KEY", "ok");
    vi.stubEnv("AI_PROVIDER", "OPENAI");
    vi.stubEnv("AI_IMAGE_MODEL", "gpt-image-2.5-flare");
    reply = { data: [{ b64_json: B64 }] };
    const img = await aiGenerateImage("a sofa", { aspectRatio: "16:9" });
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/images/generations");
    expect(calls[0]!.headers.Authorization).toBe("Bearer ok");
    expect(calls[0]!.body).toEqual({ model: "gpt-image-2.5-flare", prompt: "a sofa", n: 1, size: "1536x1024", output_format: "png" });
    expect(img.data.toString()).toBe("png-bytes");
  });
});
