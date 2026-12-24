/**
 * "Any CRM": a lead source that reads the CRM's own REST API instead of waiting for the CRM to send leads.
 *
 * The person gives the leads endpoint, an auth header and where the list sits in the answer; the field mapping of the
 * source (see lead-intake.ts) turns each record into a lead. Every 15 minutes or more (their choice) the worker asks for
 * what changed since the last read and runs it through the same ingest as the inbound address, so a record read twice
 * updates its lead and never copies it.
 *
 * The address is typed by a user, so every request goes to an address we looked up and checked ourselves (never a
 * private one), without following redirects, with a size and time limit.
 */
import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Prisma, prisma, type LeadSource } from "@ashniva/db";
import {
  PLANS,
  opsStatusDef,
  salesStatusDef,
  type LeadFieldMap,
  type PlanId,
  type PullConfig,
  type PullTestDTO,
  type WriteConfig,
} from "@ashniva/shared";
import { audit } from "./audit";
import { decryptSecret } from "./crypto";
import { isOrgLocked } from "./entitlements";
import { ingestLeads, previewLead } from "./lead-intake";
import { isPrivateAddress } from "./webhooks";
import type { Lead } from "@ashniva/db";

export class CustomCrmError extends Error {
  constructor(
    message: string,
    /** The CRM refused our key: pause at once instead of retrying */
    readonly fatal = false,
  ) {
    super(message);
  }
}

/** Failed reads in a row before the source pauses. */
export const PULL_PAUSE_AFTER = 5;
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 10;
const MAX_LEADS_PER_RUN = 1000;
/** Extra reads one tick may spend on unfinished first reads, all sources together. Keeps us under a CRM's per-minute limit. */
const BACKFILL_RUNS_PER_TICK = 3;
/** Ask a little before the cursor: CRMs index changes with a small delay. */
const OVERLAP_MS = 2 * 60_000;

interface Target {
  address: string;
  family: number;
}

/** Lets tests swap DNS and the network without touching either. */
export const customCrmDeps = {
  lookup: (host: string) => lookup(host, { all: true }),
  request: pinnedRequest,
};

const bare = (host: string) => host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

/** Checks the address and returns the public IP to connect to. Throws CustomCrmError. */
export async function resolvePublic(url: URL): Promise<Target | null> {
  if (url.protocol !== "https:") throw new CustomCrmError("The address must start with https://");
  if (url.username || url.password) throw new CustomCrmError("Remove the username and password from the address and use the key box instead.");
  const host = bare(url.hostname);
  if (/^localhost$|\.local$|\.internal$/i.test(host)) throw new CustomCrmError("That address is private. Use the CRM's public address.");
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new CustomCrmError("That address is private. Use the CRM's public address.");
    return null;
  }
  const addresses = await customCrmDeps.lookup(host).catch(() => {
    throw new CustomCrmError("Couldn't find that host. Check the address for typing mistakes.");
  });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new CustomCrmError("That address is private. Use the CRM's public address.");
  return { address: addresses[0]!.address, family: addresses[0]!.family };
}

interface Reply {
  status: number;
  body: string;
}

/** One request that connects to the address already checked, so DNS can't swap in a private one afterwards. */
function pinnedRequest(url: URL, target: Target | null, method: string, headers: Record<string, string>, body: string | null, signal: AbortSignal): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method,
        headers: body === null ? headers : { ...headers, "Content-Length": String(Buffer.byteLength(body)) },
        signal,
        ...(target
          ? {
              lookup: (_h: string, o: { all?: boolean }, cb: (err: Error | null, address: unknown, family?: number) => void) =>
                o?.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family),
            }
          : {}),
      } as https.RequestOptions,
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) {
            req.destroy(new CustomCrmError("The CRM's answer is too large (over 5 MB). Ask for fewer leads per page."));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body ?? undefined);
  });
}

type Vars = Record<string, string | number | null | undefined>;

/**
 * Fills {{name}} in a template. In JSON text is escaped to sit between quotes the author wrote, a number is written as is
 * and a missing number is null. In a form or an address everything is URL-encoded.
 */
export function render(template: string, vars: Vars, mode: "json" | "form" | "url" = "json"): string {
  return template.replace(/\{\{\s*([A-Za-z_]+)\s*\}\}/g, (_m, name: string) => {
    const v = vars[name];
    if (mode !== "json") return encodeURIComponent(v == null ? "" : String(v));
    if (typeof v === "number") return String(v);
    if (v == null) return name === "value" ? "null" : "";
    return JSON.stringify(String(v)).slice(1, -1);
  });
}

type Auth = Pick<PullConfig, "authHeader" | "tokenUrl" | "tokenBody" | "tokenFormat" | "tokenPath" | "authPrefix">;

const at = (body: unknown, path: string): unknown => {
  let cur: unknown = body;
  for (const part of path.split(".").filter(Boolean)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
};

/** One call to the CRM, with the checks and limits every call has. Never follows a redirect. */
async function call(url: URL, method: string, headers: Record<string, string>, body: string | null): Promise<Reply> {
  const target = await resolvePublic(url);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    return await customCrmDeps.request(url, target, method, headers, body, ctl.signal);
  } catch (err) {
    if (err instanceof CustomCrmError) throw err;
    throw new CustomCrmError(ctl.signal.aborted ? "The CRM took too long to answer (over 20 seconds)." : "Couldn't reach the CRM. Check the address.");
  } finally {
    clearTimeout(timer);
  }
}

/** The header to send: the saved key, or a token got by logging in (once per run). */
async function authHeaders(auth: Auth, secret: string | null, cache: { token?: string }): Promise<Record<string, string>> {
  if (!auth.authHeader) return {};
  if (!auth.tokenUrl) return secret ? { [auth.authHeader]: secret } : {};
  if (!cache.token) {
    let url: URL;
    try {
      url = new URL(auth.tokenUrl);
    } catch {
      throw new CustomCrmError("The login address isn't valid. Start it with https://");
    }
    const form = auth.tokenFormat !== "json";
    const body = render(auth.tokenBody ?? "", { secret: secret ?? "" }, form ? "form" : "json");
    const res = await call(url, "POST", { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json", Accept: "application/json", "User-Agent": USER_AGENT }, body);
    if (res.status >= 400) throw new CustomCrmError(`The CRM's login refused us (it answered ${res.status}). Check the login body and the secret.`, res.status < 500);
    let json: unknown;
    try {
      json = JSON.parse(res.body);
    } catch {
      throw new CustomCrmError("The CRM's login answer isn't JSON.");
    }
    const token = at(json, auth.tokenPath || "access_token");
    if (typeof token !== "string" || !token) throw new CustomCrmError(`The login worked but there is no token at "${auth.tokenPath || "access_token"}" in its answer.`, true);
    cache.token = token;
  }
  return { [auth.authHeader]: `${auth.authPrefix ?? "Bearer "}${cache.token}` };
}

const USER_AGENT = "Ashniva-Lead-Sync/1.0";

const sinceValue = (cfg: PullConfig, at: Date) => (cfg.sinceFormat === "unix" ? String(Math.floor(at.getTime() / 1000)) : cfg.sinceFormat === "unix_ms" ? String(at.getTime()) : at.toISOString());

export function buildPullUrl(cfg: PullConfig, since: Date | null, page: number, cursor: string | null = null): URL {
  let url: URL;
  try {
    url = new URL(cfg.url);
  } catch {
    throw new CustomCrmError("Enter a full address, starting with https://");
  }
  if (cfg.sinceParam && since) url.searchParams.set(cfg.sinceParam, sinceValue(cfg, since));
  if (cfg.pageParam) url.searchParams.set(cfg.pageParam, String(page));
  if (cfg.cursorParam && cursor) url.searchParams.set(cfg.cursorParam, cursor);
  if (cfg.pageSizeParam) url.searchParams.set(cfg.pageSizeParam, String(cfg.pageSize));
  return url;
}

/** The list of leads inside the CRM's answer. */
export function listFrom(body: unknown, listPath: string): unknown[] {
  let cur: unknown = body;
  if (listPath) {
    for (const part of listPath.split(".")) {
      if (cur === null || typeof cur !== "object") {
        cur = undefined;
        break;
      }
      cur = (cur as Record<string, unknown>)[part];
    }
  }
  if (Array.isArray(cur)) return cur;
  const hint =
    body && typeof body === "object" && !Array.isArray(body)
      ? Object.entries(body as Record<string, unknown>).find(([, v]) => Array.isArray(v))?.[0]
      : undefined;
  throw new CustomCrmError(
    listPath
      ? `Didn't find a list of leads at "${listPath}" in the CRM's answer.${hint ? ` Try "${hint}".` : ""}`
      : `The CRM's answer isn't a list.${hint ? ` Set "Where the list is" to "${hint}".` : ' Set "Where the list is", for example "data.items".'}`,
  );
}

interface PageRead {
  items: unknown[];
  /** Where to continue: a cursor, or the full address of the next page */
  next: { cursor?: string; link?: string } | null;
}

interface Where {
  page: number;
  cursor: string | null;
  link: string | null;
}

const linkUrl = (link: string, base: string) => {
  try {
    return new URL(link, base);
  } catch {
    throw new CustomCrmError("The CRM's next-page link isn't a valid address.");
  }
};

async function fetchPage(cfg: PullConfig, secret: string | null, since: Date | null, where: Where, cache: { token?: string }): Promise<PageRead> {
  const url = where.link ? linkUrl(where.link, cfg.url) : buildPullUrl(cfg, since, where.page, where.cursor);
  const post = cfg.method === "POST";
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": USER_AGENT, ...(await authHeaders(cfg, secret, cache)) };
  let body: string | null = null;
  if (post) {
    headers["Content-Type"] = "application/json";
    body = render(cfg.bodyTemplate || "{}", { since: since ? sinceValue(cfg, since) : "", page: where.page, pageSize: cfg.pageSize, cursor: where.cursor ?? "" });
    try {
      JSON.parse(body);
    } catch {
      throw new CustomCrmError("The request body isn't valid JSON once filled in. Check the commas and quotes around {{since}} and {{cursor}}.", true);
    }
  }
  const res = await call(url, post ? "POST" : "GET", headers, body);
  if (res.status === 401 || res.status === 403) throw new CustomCrmError("The CRM refused the key (it answered " + res.status + "). Check the header name and key.", true);
  if (res.status >= 300 && res.status < 400) throw new CustomCrmError("The CRM redirected the request. Use the final address it redirects to.");
  if (res.status === 404) throw new CustomCrmError("The CRM answered 404: that address doesn't exist.", true);
  if (res.status >= 400) throw new CustomCrmError(`The CRM answered ${res.status}.`);
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    throw new CustomCrmError("The CRM's answer isn't JSON.");
  }
  const items = listFrom(json, cfg.listPath);
  const link = cfg.nextLinkPath ? at(json, cfg.nextLinkPath) : undefined;
  const cursor = cfg.nextCursorPath ? at(json, cfg.nextCursorPath) : undefined;
  const next = typeof link === "string" && link ? { link } : (typeof cursor === "string" || typeof cursor === "number") && String(cursor) ? { cursor: String(cursor) } : null;
  return { items, next };
}

const cut = (v: unknown, depth = 0): unknown => {
  if (typeof v === "string") return v.length > 120 ? `${v.slice(0, 120)}…` : v;
  if (Array.isArray(v)) return v.slice(0, 5).map((x) => cut(x, depth + 1));
  if (v && typeof v === "object" && depth < 4) return Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [k, cut(x, depth + 1)]));
  return v;
};

/** Reads the first page and shows how its first lead would come out. Stores nothing. */
export async function testPull(cfg: PullConfig, secret: string | null, map: LeadFieldMap | null): Promise<PullTestDTO> {
  try {
    const { items } = await fetchPage(cfg, secret, null, { page: cfg.firstPage, cursor: null, link: null }, {});
    if (!items.length) return { ok: true, message: "The CRM answered, but there are no leads in it yet.", found: 0, sample: null, preview: null };
    return { ok: true, message: null, found: items.length, sample: cut(items[0]), preview: previewLead(items[0], map) };
  } catch (err) {
    if (err instanceof CustomCrmError) return { ok: false, message: err.message, found: 0, sample: null, preview: null };
    throw err;
  }
}

interface PullResume {
  where: Where;
  since: string | null;
  startedAt: string;
}

export interface PullRun {
  ok: boolean;
  busy?: boolean;
  message?: string;
  received: number;
  created: number;
  updated: number;
  rejected: number;
}

const idle = (message?: string): PullRun => ({ ok: false, received: 0, created: 0, updated: 0, rejected: 0, ...(message ? { message } : {}) });

/** Reads everything changed since the last read and stores it. Pauses the source after repeated failures. */
export async function runPull(sourceId: string, opts: { resume?: boolean } = {}, now = new Date()): Promise<PullRun> {
  const source = await prisma.leadSource.findUnique({ where: { id: sourceId }, include: { workspace: { include: { org: true } } } });
  if (!source || source.kind !== "PULL" || source.revokedAt || source.workspace.archivedAt || !source.pullConfig) return idle("This source can't be read.");
  const org = source.workspace.org;
  if (isOrgLocked(org) || !PLANS[org.plan as PlanId].features.includes("public_api")) return idle("Your plan doesn't include reading a CRM.");
  if (source.pullPausedAt && !opts.resume) return idle("Paused after repeated failures. Fix the settings and resume.");

  // One run at a time: claim the source by moving its last-run time forward.
  const claimed = await prisma.leadSource.updateMany({
    where: { id: source.id, ...(source.pullLastRunAt ? { pullLastRunAt: source.pullLastRunAt } : { pullLastRunAt: null }) },
    data: { pullLastRunAt: now, ...(opts.resume ? { pullPausedAt: null, pullFailures: 0 } : {}) },
  });
  if (claimed.count === 0) return { ...idle(), busy: true };

  const cfg = source.pullConfig as unknown as PullConfig;
  const secret = source.pullSecretEnc ? decryptSecret(source.pullSecretEnc) : null;
  const map = (source.fieldMap as LeadFieldMap | null) ?? null;
  // A read that stopped at the per-run limit goes on from the same place, asking for the same period.
  const resume = source.pullResume as unknown as PullResume | null;
  const since = resume ? (resume.since ? new Date(resume.since) : null) : source.pullCursor ? new Date(source.pullCursor.getTime() - OVERLAP_MS) : null;
  const startedAt = resume ? new Date(resume.startedAt) : now;
  const total: PullRun = { ok: true, received: 0, created: 0, updated: 0, rejected: 0 };
  try {
    const cache: { token?: string } = {};
    let where: Where = resume?.where ?? { page: cfg.firstPage, cursor: null, link: null };
    let done = false;
    for (let n = 0; n < MAX_PAGES && total.received < MAX_LEADS_PER_RUN; n++) {
      const { items, next } = await fetchPage(cfg, secret, since, where, cache);
      if (!items.length) {
        done = true;
        break;
      }
      const r = await ingestLeads(source, items);
      total.received += r.received;
      total.created += r.created;
      total.updated += r.updated;
      total.rejected += r.rejected;
      // The CRM says where to go on (cursor or link); else a page number; a short page is the last.
      if (cfg.nextCursorPath || cfg.nextLinkPath) {
        if (!next) {
          done = true;
          break;
        }
        where = { page: where.page + 1, cursor: next.cursor ?? null, link: next.link ?? null };
      } else if (cfg.pageParam && items.length >= cfg.pageSize) where = { ...where, page: where.page + 1 };
      else {
        done = true;
        break;
      }
    }
    // The cursor only moves once everything has been read; until then the next run carries on.
    const progress = done
      ? { pullCursor: startedAt, pullResume: Prisma.DbNull }
      : { pullResume: { where: { ...where }, since: since?.toISOString() ?? null, startedAt: startedAt.toISOString() } satisfies Prisma.InputJsonValue };
    await prisma.leadSource.update({ where: { id: source.id }, data: { ...progress, pullLastRunAt: now, pullLastError: null, pullFailures: 0 } });
    if (total.created) await audit({ orgId: source.orgId, workspaceId: source.workspaceId, userId: null, action: "lead_source.pulled", entityType: "lead_source", entityId: source.id, entityName: source.name }).catch(() => undefined);
    return total;
  } catch (err) {
    const message = err instanceof CustomCrmError ? err.message : "Couldn't read the CRM.";
    if (!(err instanceof CustomCrmError)) console.error("[custom-crm] pull failed", source.id, err);
    const failures = source.pullFailures + 1;
    const pause = (err instanceof CustomCrmError && err.fatal) || failures >= PULL_PAUSE_AFTER;
    await prisma.leadSource.update({
      where: { id: source.id },
      data: { pullLastError: message, pullFailures: failures, ...(pause ? { pullPausedAt: now } : {}) },
    });
    return { ...total, ok: false, message };
  }
}

/** Worker: starts every pull source that is due. A source with more still to read doesn't wait for its interval. */
export async function pullTick(now = new Date()) {
  const sources = await prisma.leadSource.findMany({
    where: { kind: "PULL", revokedAt: null, pullPausedAt: null, workspace: { archivedAt: null } },
    select: { id: true, pullLastRunAt: true, pullConfig: true, pullResume: true },
  });
  let ran = 0;
  let backfill = BACKFILL_RUNS_PER_TICK;
  for (const s of sources) {
    if (s.pullResume) {
      // Just read (by "Read now" or another tick): leave it alone for a minute, so two reads don't overlap.
      if (s.pullLastRunAt && now.getTime() - s.pullLastRunAt.getTime() < 60_000) continue;
      while (backfill > 0) {
        backfill--;
        const run = await runPull(s.id);
        ran++;
        if (!run.ok) break;
        const left = await prisma.leadSource.findUnique({ where: { id: s.id }, select: { pullResume: true } });
        if (!left?.pullResume) break;
      }
      continue;
    }
    const every = ((s.pullConfig as { everyMinutes?: number } | null)?.everyMinutes ?? 30) * 60_000;
    if (s.pullLastRunAt && now.getTime() - s.pullLastRunAt.getTime() < every - 30_000) continue;
    await runPull(s.id, {}, now);
    ran++;
  }
  return { ran };
}

// ───────── Sending changes back ─────────

export interface WriteRun {
  ok: boolean;
  /** Worth trying again later (the CRM or the network had a problem, not the settings) */
  retry: boolean;
  message: string | null;
  skipped?: boolean;
}

const STAGE_WORDS: Record<string, string> = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", WON: "Won", LOST: "Lost" };

/** The word to send for a lead's status: the most specific one the person set (operation, then sales, then the five stages). */
export function statusWord(cfg: Pick<WriteConfig, "statusOut">, lead: { status: string; salesStatus?: string | null; opsStatus?: string | null }, useLabels = false): string {
  const out = (cfg.statusOut ?? {}) as Record<string, string | undefined>;
  if (lead.opsStatus && out[`ops:${lead.opsStatus}`]) return out[`ops:${lead.opsStatus}`]!;
  if (lead.salesStatus && out[`sales:${lead.salesStatus}`]) return out[`sales:${lead.salesStatus}`]!;
  if (out[lead.status]) return out[lead.status]!;
  // Workspaces on the sales / operation statuses send the registry's own words unless told otherwise.
  if (useLabels) {
    const label = opsStatusDef(lead.opsStatus)?.label ?? salesStatusDef(lead.salesStatus)?.label;
    if (label) return label;
  }
  return STAGE_WORDS[lead.status] || lead.status;
}

/** The request a lead's change turns into. */
export function renderWrite(cfg: WriteConfig, lead: Pick<Lead, "name" | "email" | "phone" | "status" | "note" | "crmId"> & { value: unknown; salesStatus?: string | null; opsStatus?: string | null }, opts: { useLabels?: boolean } = {}) {
  const vars: Vars = {
    id: lead.crmId ?? "",
    status: statusWord(cfg, lead, opts.useLabels),
    value: lead.value == null ? null : Number(lead.value),
    note: lead.note ?? "",
    name: lead.name ?? "",
    email: lead.email ?? "",
    phone: lead.phone ?? "",
  };
  const url = render(cfg.url, vars, "url");
  const body = render(cfg.bodyTemplate, vars, "json");
  return { method: cfg.method, url, body };
}

/** Shows what would be sent for a sample, without sending it. */
export function previewWrite(cfg: WriteConfig, lead: Parameters<typeof renderWrite>[1], opts: { useLabels?: boolean } = {}) {
  const r = renderWrite(cfg, lead, opts);
  try {
    JSON.parse(r.body);
  } catch {
    return { ok: false, message: "The body isn't valid JSON once filled in. Check the commas and the quotes around text such as {{status}}; {{value}} takes none.", ...r };
  }
  try {
    new URL(r.url);
  } catch {
    return { ok: false, message: "The address isn't valid once {{id}} is filled in.", ...r };
  }
  return { ok: true, message: null, ...r };
}

/**
 * Sends the lead's current stage, value and note to the CRM record it came from. Worker job, with the values as they are
 * now, so a quick second change is covered by the same send.
 */
export async function writeBackLead(sourceId: string, leadId: string): Promise<WriteRun> {
  const source = await prisma.leadSource.findUnique({ where: { id: sourceId }, include: { workspace: { include: { org: true } } } });
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  const cfg = source?.writeConfig as unknown as WriteConfig | null | undefined;
  if (!source || !lead || !cfg || source.revokedAt || source.workspace.archivedAt || lead.leadSourceId !== source.id || !lead.crmId) return { ok: true, retry: false, message: null, skipped: true };
  const org = source.workspace.org;
  if (isOrgLocked(org) || !PLANS[org.plan as PlanId].features.includes("public_api")) return { ok: true, retry: false, message: null, skipped: true };

  const fail = async (message: string, retry: boolean): Promise<WriteRun> => {
    await prisma.leadSource.update({ where: { id: source.id }, data: { writeLastError: message } });
    return { ok: false, retry, message };
  };
  try {
    const auth: Auth = cfg.sameAuth && source.kind === "PULL" && source.pullConfig ? (source.pullConfig as unknown as PullConfig) : cfg;
    const secret = source.pullSecretEnc ? decryptSecret(source.pullSecretEnc) : null;
    const settings = await prisma.leadSettings.findUnique({ where: { workspaceId: lead.workspaceId }, select: { statusModel: true } });
    const plan = previewWrite(cfg, lead, { useLabels: settings?.statusModel === "SALES_OPS" });
    if (!plan.ok) return await fail(plan.message!, false);
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json", "User-Agent": USER_AGENT, ...(await authHeaders(auth, secret, {})) };
    const res = await call(new URL(plan.url), plan.method, headers, plan.body);
    if (res.status >= 200 && res.status < 300) {
      await prisma.leadSource.update({ where: { id: source.id }, data: { writeLastAt: new Date(), writeLastError: null } });
      return { ok: true, retry: false, message: null };
    }
    if (res.status === 401 || res.status === 403) return await fail(`The CRM refused the key when we sent a change (it answered ${res.status}).`, false);
    if (res.status === 404) return await fail("The CRM has no record with that id (it answered 404). Was the lead deleted there?", false);
    if (res.status === 429 || res.status >= 500) return await fail(`The CRM answered ${res.status}. We will try again.`, true);
    return await fail(`The CRM didn't accept the change (it answered ${res.status}). Check the body you send.`, false);
  } catch (err) {
    if (err instanceof CustomCrmError) return await fail(err.message, !err.fatal);
    console.error("[custom-crm] write-back failed", source.id, err);
    return await fail("Couldn't send the change to the CRM.", true);
  }
}

export type { LeadSource };
