/**
 * A workspace's own tables for dashboards: a CSV it uploads, or a Google Sheet it has shared by link. Each file is
 * mapped onto a date, two text columns and three numbers, so the dashboard engine reads it like any other source.
 */
import Papa from "papaparse";

export const DATASET_LIMITS = { rows: 20_000, sets: 20, bytes: 900_000 } as const;

export class DatasetError extends Error {}

export interface ParsedDataset {
  columns: { date: string | null; category: string | null; subcategory: string | null; values: string[] };
  rows: { date: string; category: string; subcategory: string; n1: number; n2: number; n3: number }[];
  /** Rows left out because their date couldn't be read */
  skipped: number;
}

const NUMBER = /^-?[\d,]*\.?\d+%?$/;
const toNumber = (v: string) => {
  const t = v.replace(/[₹$€£\s]/g, "");
  return NUMBER.test(t) ? Number(t.replace(/[,%]/g, "")) : null;
};

/** 2026-10-31, 31/10/2026 or 31-10-2026 (day first). Anything else isn't a date. */
export function toDate(v: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v.trim());
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v.trim());
  const [y, m, d] = iso ? [iso[1]!, iso[2]!, iso[3]!] : dmy ? [dmy[3]!, dmy[2]!, dmy[1]!] : ["", "", ""];
  if (!y) return null;
  const out = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const check = new Date(`${out}T00:00:00Z`);
  return !Number.isNaN(check.getTime()) && check.toISOString().startsWith(out) ? out : null;
}

export function parseDataset(csv: string, today: string): ParsedDataset {
  if (Buffer.byteLength(csv) > DATASET_LIMITS.bytes) throw new DatasetError("That file is too big. Keep it under 900 KB.");
  const parsed = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" });
  const [header, ...body] = parsed.data;
  if (!header || !body.length) throw new DatasetError("The file needs a header row and at least one row of data.");
  if (body.length > DATASET_LIMITS.rows) throw new DatasetError(`At most ${DATASET_LIMITS.rows} rows.`);
  const sample = body.slice(0, 200);
  // What a column holds, judged by most of its filled cells.
  const mostly = (i: number, test: (v: string) => boolean) => {
    const filled = sample.map((r) => r[i]?.trim() ?? "").filter(Boolean);
    return filled.length > 0 && filled.filter(test).length >= filled.length * 0.8;
  };
  const indexes = header.map((_, i) => i);
  const dateAt = indexes.find((i) => mostly(i, (v) => toDate(v) !== null));
  const numberAt = indexes.filter((i) => i !== dateAt && mostly(i, (v) => toNumber(v) !== null)).slice(0, 3);
  const textAt = indexes.filter((i) => i !== dateAt && !numberAt.includes(i) && !mostly(i, (v) => toNumber(v) !== null)).slice(0, 2);
  const rows: ParsedDataset["rows"] = [];
  let skipped = 0;
  for (const r of body) {
    const date = dateAt === undefined ? today : toDate(r[dateAt] ?? "");
    if (!date) {
      skipped++;
      continue;
    }
    const n = (k: number) => (numberAt[k] === undefined ? 0 : (toNumber(r[numberAt[k]!] ?? "") ?? 0));
    const t = (k: number) => (textAt[k] === undefined ? "" : (r[textAt[k]!] ?? "").trim().slice(0, 200));
    rows.push({ date, category: t(0), subcategory: t(1), n1: n(0), n2: n(1), n3: n(2) });
  }
  if (!rows.length) throw new DatasetError("No rows could be read. Dates look like 2026-10-31 or 31/10/2026.");
  const name = (i: number | undefined) => (i === undefined ? null : (header[i] ?? "").trim().slice(0, 80) || `Column ${i + 1}`);
  return { columns: { date: name(dateAt), category: name(textAt[0]), subcategory: name(textAt[1]), values: numberAt.map((i) => name(i)!) }, rows, skipped };
}

/** The CSV address of a Google Sheet, built from its id alone: the server never fetches an address a user typed. */
export function sheetCsvUrl(link: string): string {
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:[/?#]|$)/.exec(link.trim());
  if (!m) throw new DatasetError("Paste the sheet's own link, starting with https://docs.google.com/spreadsheets/d/.");
  const gid = /[#&?]gid=(\d{1,12})/.exec(link)?.[1] ?? "0";
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
}

export async function fetchSheet(link: string, fetchFn: typeof fetch = fetch): Promise<string> {
  let url = sheetCsvUrl(link);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetchFn(url, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      const to = new URL(next, url);
      // Google serves the file from its own content hosts; anywhere else (a sign-in page) means it isn't shared.
      if (to.protocol !== "https:" || !(to.hostname === "docs.google.com" || to.hostname.endsWith(".googleusercontent.com"))) break;
      url = to.href;
      continue;
    }
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("csv")) break;
    if (Number(res.headers.get("content-length") ?? 0) > DATASET_LIMITS.bytes) throw new DatasetError("That sheet is too big. Keep it under 900 KB.");
    return await res.text();
  }
  throw new DatasetError("Couldn't read the sheet. In Google Sheets choose Share → Anyone with the link → Viewer, then try again.");
}
