/**
 * The platform's AI client lives in @ashniva/core (the worker uses it too). Here its failures become
 * HttpErrors, so routes answer with the same status, code and message as before.
 */
import { AiError, aiGenerateJson } from "@ashniva/core";
import type { z } from "zod";
import { HttpError } from "../errors";

export { aiAvailable, aiModelName, type AiCallResult, type AiImage } from "@ashniva/core";

export async function generateJson<S extends z.ZodType>(opts: Parameters<typeof aiGenerateJson<S>>[0]) {
  try {
    return await aiGenerateJson(opts);
  } catch (err) {
    if (err instanceof AiError) throw new HttpError(err.status, err.code, err.message);
    throw err;
  }
}
