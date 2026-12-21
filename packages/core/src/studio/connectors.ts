/**
 * Connectors for dashboard data: a web address (JSON or CSV), PostgreSQL, MySQL, BigQuery and a YouTube channel. Each
 * one produces a table that is read like an uploaded CSV. Addresses inside our own network are refused, database reads
 * run read-only, and what a person types to connect is stored encrypted.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { prisma, Prisma } from "@ashniva/db";
import { datasetConnectorSchema, type DatasetConnector } from "@ashniva/shared";
import mysql from "mysql2/promise";
import Papa from "papaparse";
import pg from "pg";
import { decryptSecret } from "../crypto";
import { exportAccessToken, purposesOf, readBqQuery } from "../google-export";
import { isPrivateAddress } from "../webhooks";
import { todayIn } from "../reports";
import { DATASET_LIMITS, DatasetError, fetchSheet, parseDataset, type ParsedDataset } from "./datasets";

export interface Table {
  header: string[];
  rows: string[][];
}
/** For tests against a database on this machine. Never set from a request. */
export interface ConnectorOptions {
  allowPrivate?: boolean;
}

const tooBig = () => new DatasetError(`The result has more than ${DATASET_LIMITS.rows} rows. Sum it up or add a LIMIT.`);
const text = (v: unknown) => (v === null || v === undefined || typeof v === "object" ? "" : String(v));

/** The address to connect to, refused when it is ours or private. Connecting to the address itself stops a second DNS answer. */
async function publicAddress(host: string, opts: ConnectorOptions): Promise<string> {
  const name = host.replace(/^\[|\]$/g, "");
  const found = isIP(name) ? [{ address: name }] : await lookup(name, { all: true }).catch(() => []);
  if (!found.length) throw new DatasetError("Couldn't find that host.");
  if (!opts.allowPrivate && found.some((a) => isPrivateAddress(a.address))) throw new DatasetError("That address is private. Use a server reachable on the internet.");
  return found[0]!.address;
}

interface DbAddress {
  host: string;
  ip: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl: false | { rejectUnauthorized: boolean; servername?: string };
}

async function dbAddress(raw: string, schemes: string[], port: number, opts: ConnectorOptions): Promise<DbAddress> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new DatasetError(`Enter a connection address like ${schemes[0]}//user:password@host:${port}/database`);
  }
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!schemes.includes(url.protocol) || !url.hostname || !database) throw new DatasetError(`Enter a connection address like ${schemes[0]}//user:password@host:${port}/database`);
  const mode = url.searchParams.get("sslmode") ?? url.searchParams.get("ssl-mode")?.toLowerCase();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return {
    host,
    ip: await publicAddress(host, opts),
    port: url.port ? Number(url.port) : port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    // Encrypted and checked unless the address says otherwise.
    ssl: mode === "disable" || mode === "disabled" ? false : { rejectUnauthorized: mode !== "require", ...(isIP(host) ? {} : { servername: host }) },
  };
}

/** The query as a sub-select, so only something that returns rows fits. */
const wrapped = (query: string) => `SELECT * FROM (\n${query.trim().replace(/;\s*$/, "")}\n) AS ashniva_q LIMIT ${DATASET_LIMITS.rows + 1}`;

export async function readPostgres(address: string, query: string, opts: ConnectorOptions = {}): Promise<Table> {
  const a = await dbAddress(address, ["postgres:", "postgresql:"], 5432, opts);
  // Every value arrives as the database's own text, so dates don't shift with this server's timezone.
  const client = new pg.Client({ host: a.ip, port: a.port, user: a.user, password: a.password, database: a.database, ssl: a.ssl, connectionTimeoutMillis: 10_000, query_timeout: 30_000, statement_timeout: 30_000, types: { getTypeParser: () => (v: string) => v } });
  client.on("error", () => {});
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    // queryMode "extended" allows one statement only, so the query can't end the read-only transaction.
    const res = await client.query({ text: wrapped(query), rowMode: "array", queryMode: "extended" } as pg.QueryArrayConfig);
    if (res.rows.length > DATASET_LIMITS.rows) throw tooBig();
    return { header: res.fields.map((f) => f.name), rows: (res.rows as unknown[][]).map((r) => r.map(text)) };
  } catch (err) {
    if (err instanceof DatasetError) throw err;
    throw new DatasetError(`PostgreSQL: ${(err as Error).message}`.slice(0, 300));
  } finally {
    await client.end().catch(() => {});
  }
}

export async function readMysql(address: string, query: string, opts: ConnectorOptions = {}): Promise<Table> {
  const a = await dbAddress(address, ["mysql:"], 3306, opts);
  let conn: mysql.Connection | undefined;
  try {
    conn = await mysql.createConnection({ host: a.ip, port: a.port, user: a.user, password: a.password, database: a.database, ssl: a.ssl || undefined, connectTimeout: 10_000, dateStrings: true, multipleStatements: false });
    await conn.query("START TRANSACTION READ ONLY");
    const [rows, fields] = await conn.query({ sql: wrapped(query), rowsAsArray: true, timeout: 30_000 });
    const list = rows as unknown[][];
    if (list.length > DATASET_LIMITS.rows) throw tooBig();
    return { header: (fields as { name: string }[]).map((f) => f.name), rows: list.map((r) => r.map(text)) };
  } catch (err) {
    if (err instanceof DatasetError) throw err;
    throw new DatasetError(`MySQL: ${(err as Error).message}`.slice(0, 300));
  } finally {
    await conn?.end().catch(() => {});
  }
}

/** A list of records as JSON (the list itself, or the first list inside an object), else CSV. */
export function tableFromBody(body: string): Table {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    const [header, ...rows] = Papa.parse<string[]>(body.replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" }).data;
    return { header: header ?? [], rows };
  }
  const list = Array.isArray(data) ? data : data && typeof data === "object" ? Object.values(data).find(Array.isArray) : undefined;
  const records = (list ?? []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r));
  if (!records.length) throw new DatasetError("The address needs to answer with CSV or a JSON list of records.");
  if (records.length > DATASET_LIMITS.rows) throw tooBig();
  const header = [...new Set(records.slice(0, 200).flatMap((r) => Object.keys(r)))];
  return { header, rows: records.map((r) => header.map((h) => text(r[h]))) };
}

async function readUrl(address: string, fetchFn: typeof fetch): Promise<Table> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new DatasetError("Enter a full address, starting with https://");
  }
  if (url.protocol !== "https:" || url.username || url.password) throw new DatasetError("The address must start with https:// and hold no username or password.");
  await publicAddress(url.hostname, {});
  const res = await fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) }).catch(() => {
    throw new DatasetError("Couldn't reach that address.");
  });
  if (!res.ok || !res.body) throw new DatasetError(`The address answered ${res.status}. Redirects aren't followed, so use the final address.`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > DATASET_LIMITS.bytes) throw new DatasetError("The answer is too big. Keep it under 900 KB.");
    chunks.push(Buffer.from(chunk));
  }
  return tableFromBody(Buffer.concat(chunks).toString("utf8"));
}

interface YtPage {
  items?: {
    id?: string;
    snippet?: { title?: string; channelTitle?: string; publishedAt?: string };
    contentDetails?: { videoId?: string; relatedPlaylists?: { uploads?: string } };
    statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  }[];
  nextPageToken?: string;
  error?: { message?: string };
}

/** A channel's latest 200 uploads with today's views, likes and comments (public figures only). */
export async function readYoutube(apiKey: string, channel: string, fetchFn: typeof fetch = fetch): Promise<Table> {
  const get = async (path: string, query: Record<string, string>): Promise<YtPage> => {
    const res = await fetchFn(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(query)}`, { headers: { "X-goog-api-key": apiKey }, signal: AbortSignal.timeout(20_000) }).catch(() => {
      throw new DatasetError("Couldn't reach YouTube.");
    });
    const body = (await res.json().catch(() => null)) as YtPage | null;
    if (!res.ok || !body) throw new DatasetError(`YouTube: ${body?.error?.message ?? `HTTP ${res.status}`}`.slice(0, 300));
    return body;
  };
  const found = await get("channels", { part: "contentDetails", ...(channel.startsWith("@") ? { forHandle: channel } : { id: channel }) });
  const uploads = found.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new DatasetError("YouTube has no channel with that id or handle.");
  const rows: string[][] = [];
  let pageToken = "";
  for (let page = 0; page < 4; page++) {
    const list = await get("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: "50", ...(pageToken ? { pageToken } : {}) });
    const ids = (list.items ?? []).map((i) => i.contentDetails?.videoId).filter(Boolean);
    if (ids.length) {
      const videos = await get("videos", { part: "snippet,statistics", id: ids.join(",") });
      for (const v of videos.items ?? []) rows.push([v.snippet?.publishedAt ?? "", v.snippet?.title ?? "", v.snippet?.channelTitle ?? "", v.statistics?.viewCount ?? "0", v.statistics?.likeCount ?? "0", v.statistics?.commentCount ?? "0"]);
    }
    pageToken = list.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return { header: ["Published", "Video", "Channel", "Views", "Likes", "Comments"], rows };
}

export async function readConnector(orgId: string, c: DatasetConnector, fetchFn: typeof fetch = fetch): Promise<Table> {
  switch (c.type) {
    case "url":
      return readUrl(c.url, fetchFn);
    case "postgres":
      return readPostgres(c.url, c.query);
    case "mysql":
      return readMysql(c.url, c.query);
    case "youtube":
      return readYoutube(c.apiKey, c.channel, fetchFn);
    case "bigquery": {
      const connection = await prisma.dataConnection.findFirst({ where: { id: c.connectionId, orgId, kind: "GOOGLE_EXPORT", status: { not: "REVOKED" } } });
      if (!connection || !purposesOf(connection.scopes).includes("BIGQUERY")) throw new DatasetError("Sign in with Google for BigQuery first (Settings → Exports).");
      try {
        return await readBqQuery(await exportAccessToken(connection), c.projectId, c.query, DATASET_LIMITS.rows);
      } catch (err) {
        throw new DatasetError((err as Error).message.slice(0, 300));
      }
    }
  }
}

/** Where a data set comes from, read and mapped onto a date, two text columns and three numbers. */
export async function readDataset(workspace: { orgId: string; timezone: string }, source: { csv?: string; sheetUrl?: string | null; connect?: DatasetConnector }): Promise<ParsedDataset> {
  const today = todayIn(workspace.timezone);
  if (source.sheetUrl) return parseDataset(await fetchSheet(source.sheetUrl), today);
  if (!source.connect) return parseDataset(source.csv ?? "", today);
  const table = await readConnector(workspace.orgId, source.connect);
  return parseDataset(Papa.unparse([table.header, ...table.rows]), today);
}

/** Writes the rows in place of whatever the set held. */
export async function replaceDatasetRows(tx: Prisma.TransactionClient, datasetId: string, rows: ParsedDataset["rows"]) {
  await tx.studioDatasetRow.deleteMany({ where: { datasetId } });
  for (let i = 0; i < rows.length; i += 2000) await tx.studioDatasetRow.createMany({ data: rows.slice(i, i + 2000).map((r) => ({ ...r, datasetId, date: new Date(`${r.date}T00:00:00Z`) })) });
}

/** Reads a sheet or connection again and swaps in the new rows. Old rows stay when the read fails. */
export async function refreshDataset(datasetId: string) {
  const d = await prisma.studioDataset.findUniqueOrThrow({ where: { id: datasetId }, include: { workspace: { select: { orgId: true, timezone: true } } } });
  try {
    const connect = d.config ? datasetConnectorSchema.parse(JSON.parse(decryptSecret(d.config))) : undefined;
    const parsed = await readDataset(d.workspace, { sheetUrl: d.sheetUrl, connect });
    return await prisma.$transaction(async (tx) => {
      await replaceDatasetRows(tx, d.id, parsed.rows);
      return tx.studioDataset.update({ where: { id: d.id }, data: { columns: parsed.columns, rowCount: parsed.rows.length, lastError: null, checkedAt: new Date() } });
    });
  } catch (err) {
    await prisma.studioDataset.update({ where: { id: d.id }, data: { lastError: (err as Error).message.slice(0, 300), checkedAt: new Date() } });
    throw err;
  }
}

/** Once a day for every sheet and connection, a few at a time. */
export async function refreshDueDatasets(now: Date): Promise<number> {
  const due = await prisma.studioDataset.findMany({
    where: { kind: { not: "csv" }, workspace: { archivedAt: null }, OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(now.getTime() - 86_400_000) } }] },
    orderBy: { checkedAt: { sort: "asc", nulls: "first" } },
    select: { id: true },
    take: 10,
  });
  let done = 0;
  for (const d of due) done += await refreshDataset(d.id).then(() => 1, () => 0);
  return done;
}
