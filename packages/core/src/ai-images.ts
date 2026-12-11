/**
 * Optional image generation for ad variants, with the platform's own AI provider and key (AI_API_KEY).
 * Off unless the operator sets AI_IMAGE_MODEL: images cost the platform more than text, so nothing new is
 * billed until someone turns it on. Only providers with an image API qualify:
 *  - GEMINI: Interactions API, POST /v1beta/interactions with response_format {type: "image"}
 *    https://aistudio.google.com/docs/image-generation (e.g. AI_IMAGE_MODEL=gemini-3.1-flash-image)
 *  - OPENAI: POST /v1/images/generations, data[0].b64_json
 *    https://developers.openai.com/api/reference/resources/images (e.g. AI_IMAGE_MODEL=gpt-image-2.5-flare)
 * ANTHROPIC and OPENAI_COMPATIBLE have no image generation here: people copy the prompt and upload their own image.
 * Each image is charged AI_IMAGE_TOKENS (default 10,000) from the organization's AI token balance.
 */
import type { AiProvider } from "@ashniva/shared";
import { AiError } from "./ai-client";

export interface AiImageConfig {
  provider: Extract<AiProvider, "GEMINI" | "OPENAI">;
  apiKey: string;
  model: string;
  /** Tokens charged per image */
  tokens: number;
}

export interface GeneratedImage {
  mimeType: string;
  data: Buffer;
  model: string;
}

export type AiImageCall = (prompt: string, opts: { aspectRatio: "1:1" | "4:5" | "16:9" }) => Promise<GeneratedImage>;

/** The image setup, or null when image generation is off or the provider has no image API. */
export function aiImageConfig(): AiImageConfig | null {
  const model = process.env.AI_IMAGE_MODEL?.trim();
  const apiKey = process.env.AI_API_KEY;
  if (!model || !apiKey) return null;
  const provider = (process.env.AI_PROVIDER || "GEMINI").toUpperCase();
  if (provider !== "GEMINI" && provider !== "OPENAI") return null;
  const tokens = Number(process.env.AI_IMAGE_TOKENS);
  return { provider, apiKey, model, tokens: Number.isFinite(tokens) && tokens > 0 ? Math.round(tokens) : 10_000 };
}

export const aiImagesAvailable = () => aiImageConfig() !== null;

async function failure(res: Response) {
  const text = await res.text().catch(() => "");
  let message = text.slice(0, 300);
  try {
    const body = JSON.parse(text) as { error?: { message?: string } };
    message = body.error?.message ?? message;
  } catch {
    // not JSON
  }
  if (res.status === 400 && /safety|policy|blocked|moderation/i.test(message)) return new AiError(422, "AI_DECLINED", "The image generator declined this prompt. Edit the image idea and try again.");
  if (res.status === 429) return new AiError(429, "AI_RATE_LIMITED", "The image generator is busy. Try again in a minute.");
  return new AiError(502, "AI_PROVIDER_ERROR", `The image generator failed (${res.status}). ${message}`.trim());
}

const OPENAI_SIZES = { "1:1": "1024x1024", "4:5": "1024x1536", "16:9": "1536x1024" } as const;

/** One image from the configured provider. Throws AiError when it's off or the provider refuses. */
export const aiGenerateImage: AiImageCall = async (prompt, opts) => {
  const cfg = aiImageConfig();
  if (!cfg) throw new AiError(503, "AI_IMAGES_OFF", "Image generation isn't turned on for this deployment. Copy the prompt and upload your own image.");
  if (cfg.provider === "OPENAI") {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: cfg.model, prompt, n: 1, size: OPENAI_SIZES[opts.aspectRatio], output_format: "png" }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw await failure(res);
    const body = (await res.json()) as { data?: { b64_json?: string }[] };
    const b64 = body.data?.[0]?.b64_json;
    if (!b64) throw new AiError(502, "AI_INCOMPLETE", "The image generator returned no image. Please try again.");
    return { mimeType: "image/png", data: Buffer.from(b64, "base64"), model: cfg.model };
  }
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "x-goog-api-key": cfg.apiKey, "content-type": "application/json", "Api-Revision": "2026-05-20" },
    body: JSON.stringify({ model: cfg.model, input: [{ type: "text", text: prompt }], response_format: { type: "image", mime_type: "image/png", aspect_ratio: opts.aspectRatio } }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw await failure(res);
  const body = (await res.json()) as { steps?: { type?: string; content?: { type?: string; data?: string; mime_type?: string }[] }[] };
  const image = (body.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).find((c) => c.type === "image" && c.data);
  if (!image?.data) throw new AiError(422, "AI_DECLINED", "The image generator returned no image for this prompt. Edit the image idea and try again.");
  return { mimeType: image.mime_type || "image/png", data: Buffer.from(image.data, "base64"), model: cfg.model };
};
