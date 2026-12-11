/**
 * Speech to text with the platform's AI provider, for call recordings.
 *  - GEMINI: generateContent with the audio as inline data (requests up to 20 MB; audio counts 32 tokens a second).
 *    https://ai.google.dev/gemini-api/docs/audio
 *  - OPENAI / OPENAI_COMPATIBLE: POST /v1/audio/transcriptions (files up to 25 MB), model AI_TRANSCRIBE_MODEL
 *    (default "gpt-transcribe"). https://developers.openai.com/api/docs/guides/speech-to-text
 *  - ANTHROPIC: Claude's Messages API takes no audio, so calls are not transcribed there.
 */
import { AiError, providerConfig, type ProviderConfig } from "./ai-client";

/** Gemini's whole request (base64 audio included) must stay under 20 MB, so the raw audio stays under ~14 MB. */
export const GEMINI_AUDIO_MAX_BYTES = 14 * 1024 * 1024;
export const OPENAI_AUDIO_MAX_BYTES = 25 * 1024 * 1024;
/** Gemini's documented rate; also the estimate when a provider reports no usage. */
export const AUDIO_TOKENS_PER_SECOND = 32;

export interface TranscriptResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export type AudioTranscriber = (opts: { audio: Buffer; mimeType: string; seconds: number; prompt: string }) => Promise<TranscriptResult>;

/** Whether the configured provider can turn audio into text. */
export function aiAudioSupported(cfg: ProviderConfig | null = providerConfig()): boolean {
  return !!cfg && cfg.provider !== "ANTHROPIC";
}

export function audioLimitBytes(cfg: ProviderConfig | null = providerConfig()): number {
  return cfg?.provider === "GEMINI" ? GEMINI_AUDIO_MAX_BYTES : OPENAI_AUDIO_MAX_BYTES;
}

const estimate = (seconds: number, text: string) => ({ inputTokens: Math.round(Math.max(1, seconds) * AUDIO_TOKENS_PER_SECOND), outputTokens: Math.ceil(text.length / 4) });

function failed(status: number, message: string): AiError {
  console.warn("[ai-audio] provider error", status, message.slice(0, 300));
  if (status === 401 || status === 403) return new AiError(503, "AI_NOT_CONFIGURED", "The platform's AI key was rejected by the provider. Please contact support.");
  if (status === 429) return new AiError(429, "AI_RATE_LIMITED", "The AI service is busy. Try again in a moment.");
  if (status === 413) return new AiError(413, "AI_AUDIO_TOO_LARGE", "The recording is too large to transcribe.");
  return new AiError(502, "AI_ERROR", "The AI service couldn't transcribe the call. It will be tried again.");
}

async function geminiTranscribe(cfg: ProviderConfig, opts: Parameters<AudioTranscriber>[0]): Promise<TranscriptResult> {
  const model = process.env.AI_TRANSCRIBE_MODEL || cfg.model;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": cfg.apiKey, "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: opts.mimeType, data: opts.audio.toString("base64") } }, { text: opts.prompt }] }],
      generationConfig: { maxOutputTokens: 16_000 },
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw failed(res.status, await res.text().catch(() => ""));
  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const text = (body.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("").trim();
  const u = body.usageMetadata;
  const usage = u?.promptTokenCount ? { inputTokens: u.promptTokenCount, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) } : estimate(opts.seconds, text);
  return { text, model, ...usage };
}

async function openAiTranscribe(cfg: ProviderConfig, opts: Parameters<AudioTranscriber>[0]): Promise<TranscriptResult> {
  const model = process.env.AI_TRANSCRIBE_MODEL || "gpt-transcribe";
  const base = cfg.provider === "OPENAI" ? "https://api.openai.com/v1" : cfg.baseUrl;
  const ext = /wav/.test(opts.mimeType) ? "wav" : /ogg/.test(opts.mimeType) ? "ogg" : /webm/.test(opts.mimeType) ? "webm" : /mp4|m4a/.test(opts.mimeType) ? "m4a" : "mp3";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(opts.audio)], { type: opts.mimeType }), `call.${ext}`);
  form.append("model", model);
  form.append("response_format", "json");
  form.append("prompt", opts.prompt.slice(0, 800));
  const res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${cfg.apiKey}` }, body: form, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw failed(res.status, await res.text().catch(() => ""));
  const body = (await res.json()) as { text?: string; usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number } };
  const text = (body.text ?? "").trim();
  const u = body.usage;
  const usage = u?.input_tokens != null ? { inputTokens: u.input_tokens, outputTokens: u.output_tokens ?? 0 } : u?.total_tokens ? { inputTokens: u.total_tokens, outputTokens: 0 } : estimate(opts.seconds, text);
  return { text, model, ...usage };
}

/** Transcribes audio with the configured provider. Throws AiError when it can't. */
export const aiTranscribeAudio: AudioTranscriber = async (opts) => {
  const cfg = providerConfig();
  if (!cfg) throw new AiError(503, "AI_NOT_CONFIGURED", "AI isn't available on this deployment yet.");
  if (!aiAudioSupported(cfg)) throw new AiError(501, "AI_NO_AUDIO", "The platform's AI provider can't transcribe audio. Gemini or OpenAI can.");
  if (opts.audio.length > audioLimitBytes(cfg)) throw new AiError(413, "AI_AUDIO_TOO_LARGE", "The recording is too large to transcribe.");
  return cfg.provider === "GEMINI" ? geminiTranscribe(cfg, opts) : openAiTranscribe(cfg, opts);
};
