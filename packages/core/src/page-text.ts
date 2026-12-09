/** Reads what a landing page actually says, safely: for the "does the ad match the page?" report. */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPrivateAddress } from "./webhooks";

export interface PageText {
  title: string;
  description: string;
  headings: string[];
  /** The first ~2000 characters of visible text. */
  text: string;
}

const TEXT_CAP = 2000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;
const MAX_BYTES = 1_000_000;
const OK_TTL_MS = 6 * 60 * 60 * 1000;
const FAIL_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;
const USER_AGENT = "AshnivaPageCheck/1.0 (+ad and landing page match check)";

export class PageFetchError extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: "..." };
function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]!.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const squash = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** Pulls the title, description, headings and visible text out of HTML. Tolerant of broken markup; never throws. */
export function extractPageText(html: string): PageText {
  // Anything unclosed (a "<script>" with no end) is cut to the end of the document rather than leaking its code.
  const clean = html
    .replace(/<!--[\s\S]*?(-->|$)/g, " ")
    .replace(/<(script|style|noscript|template|svg|iframe)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi, " ");
  const title = squash(html.match(/<title[^>]*>([\s\S]*?)(<\/title|$)/i)?.[1] ?? "");
  let description = "";
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /(?:name|property)\s*=\s*["']?(description|og:description)["']?/i.exec(tag)?.[1];
    const content = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = squash(content?.[1] ?? content?.[2] ?? "");
    if (name && value && (!description || name.toLowerCase() === "description")) description = value;
  }
  const body = clean.replace(/<head\b[\s\S]*?<\/head\s*>/i, " ").replace(/<title[\s\S]*?<\/title\s*>/gi, " ");
  const headings: string[] = [];
  for (const m of body.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) {
    const t = squash(m[2]!);
    if (t && !headings.includes(t)) headings.push(t.slice(0, 200));
    if (headings.length >= 12) break;
  }
  const text = squash(body.replace(/<\/(p|div|li|tr|br|h[1-6]|section|article)\s*>|<br\s*\/?>/gi, " ")).slice(0, TEXT_CAP);
  return { title: title.slice(0, 300), description: description.slice(0, 500), headings, text };
}

/** Every word worth comparing an ad against, in one string. */
export const pageTextForMatch = (p: PageText) => [p.title, p.description, ...p.headings, p.text].filter(Boolean).join(" ");

/** Lets tests swap DNS without touching the network. */
export const pageFetchDeps = {
  lookup: (host: string) => lookup(host, { all: true }),
};

const bare = (host: string) => host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
const sameSite = (host: string, domain: string) => {
  const h = bare(host);
  const d = bare(domain.replace(/:\d+$/, ""));
  return !!d && (h === d || h.endsWith(`.${d}`));
};

/** Refuses anything that isn't plain http(s) on the site's own domain and a public address. Throws PageFetchError. */
async function assertAllowed(url: URL, domain: string) {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new PageFetchError("Only http and https pages can be read.");
  if (url.username || url.password) throw new PageFetchError("The address has a login in it.");
  if (!sameSite(url.hostname, domain)) throw new PageFetchError("The page is not on this website's domain.");
  const host = bare(url.hostname);
  if (/^localhost$|\.local$|\.internal$/i.test(host)) throw new PageFetchError("That address is private.");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new PageFetchError("That address is private.");
    return;
  }
  const addresses = await pageFetchDeps.lookup(host).catch(() => {
    throw new PageFetchError("Couldn't find that host.");
  });
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) throw new PageFetchError("That address is private.");
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const buf = Buffer.concat(chunks).subarray(0, MAX_BYTES);
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

/** Downloads one page of `domain` (or a subdomain) and extracts its text. Throws PageFetchError when it can't or shouldn't. */
export async function fetchPageTextUncached(rawUrl: string, domain: string): Promise<PageText> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new PageFetchError("Not a valid address.");
  }
  for (let hop = 0; ; hop++) {
    await assertAllowed(url, domain);
    let res: Response;
    try {
      res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new PageFetchError("The page didn't answer.");
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => undefined);
      const location = res.headers.get("location");
      if (!location || hop >= MAX_REDIRECTS) throw new PageFetchError("Too many redirects.");
      try {
        url = new URL(location, url);
      } catch {
        throw new PageFetchError("Bad redirect.");
      }
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new PageFetchError(`The page answered ${res.status}.`);
    }
    if (!/^text\/html\b|^application\/xhtml\+xml\b/i.test(res.headers.get("content-type") ?? "")) {
      await res.body?.cancel().catch(() => undefined);
      throw new PageFetchError("The page isn't HTML.");
    }
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BYTES * 5) {
      await res.body?.cancel().catch(() => undefined);
      throw new PageFetchError("The page is too large.");
    }
    return extractPageText(await readCapped(res));
  }
}

const cache = new Map<string, { at: number; ttl: number; value: PageText | null }>();

/** Like fetchPageTextUncached, but remembers answers for 6 hours (failures for 10 minutes) and returns null on failure. */
export async function fetchPageText(rawUrl: string, domain: string): Promise<PageText | null> {
  const key = `${bare(domain)}|${rawUrl}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  let value: PageText | null = null;
  try {
    value = await fetchPageTextUncached(rawUrl, domain);
  } catch {
    value = null;
  }
  cache.delete(key);
  cache.set(key, { at: Date.now(), ttl: value ? OK_TTL_MS : FAIL_TTL_MS, value });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return value;
}

export const clearPageTextCache = () => cache.clear();
