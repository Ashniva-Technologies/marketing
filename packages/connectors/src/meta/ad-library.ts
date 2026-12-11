/**
 * Meta Ad Library API (GET /ads_archive), read with a user access token.
 *
 * Docs (read Dec 2026):
 *  - https://developers.facebook.com/docs/graph-api/reference/ads_archive/
 *    ad_reached_countries is required; "Ads that did not reach any location in the EU will only return if they
 *    are about social issues, elections or politics." search_page_ids takes up to 10 Page IDs; search_terms at
 *    most 100 characters (spaces = AND).
 *  - https://developers.facebook.com/docs/graph-api/reference/archived-ad/
 *    Fields available for every ad: id, ad_creation_time, ad_creative_bodies, ad_creative_link_captions,
 *    ad_creative_link_descriptions, ad_creative_link_titles, ad_delivery_start_time, ad_delivery_stop_time,
 *    ad_snapshot_url, languages, page_id, page_name, publisher_platforms. eu_total_reach only for EU-delivered ads.
 *    There is no image or video URL field: the creative itself is only visible on ad_snapshot_url.
 *
 * ad_snapshot_url embeds the caller's access token, so it is dropped here and never stored.
 */
import { ConnectorError } from "../errors";
import { codeFromStatus, requestJson } from "../http";

export interface AdLibrarySearch {
  /** ISO country codes; the caller passes EU countries only (others return political ads only) */
  countries: string[];
  pageIds?: string[];
  searchTerms?: string | null;
  /** YYYY-MM-DD: ads delivered on or after this day */
  deliveredSince?: string;
  /** Pages of 100 to read (default 3) */
  maxPages?: number;
}

export interface LibraryAd {
  libraryId: string;
  pageId: string | null;
  pageName: string | null;
  bodies: string[];
  titles: string[];
  descriptions: string[];
  captions: string[];
  languages: string[];
  platforms: string[];
  createdAt: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  euReach: number | null;
}

export const AD_LIBRARY_FIELDS = [
  "id",
  "ad_creation_time",
  "ad_creative_bodies",
  "ad_creative_link_captions",
  "ad_creative_link_descriptions",
  "ad_creative_link_titles",
  "ad_delivery_start_time",
  "ad_delivery_stop_time",
  "languages",
  "page_id",
  "page_name",
  "publisher_platforms",
  "eu_total_reach",
].join(",");

type Rec = Record<string, unknown>;
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((s) => s.slice(0, 2000)).slice(0, 10) : []);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

export function parseLibraryAd(r: Rec): LibraryAd | null {
  const id = str(r.id) ?? (typeof r.id === "number" ? String(r.id) : null);
  if (!id) return null;
  return {
    libraryId: id,
    pageId: str(r.page_id),
    pageName: str(r.page_name),
    bodies: strings(r.ad_creative_bodies),
    titles: strings(r.ad_creative_link_titles),
    descriptions: strings(r.ad_creative_link_descriptions),
    captions: strings(r.ad_creative_link_captions),
    languages: strings(r.languages),
    platforms: strings(r.publisher_platforms),
    createdAt: str(r.ad_creation_time),
    startedAt: str(r.ad_delivery_start_time),
    stoppedAt: str(r.ad_delivery_stop_time),
    euReach: typeof r.eu_total_reach === "number" ? r.eu_total_reach : null,
  };
}

/** Errors that mean "this token can't use the Ad Library API" rather than a passing failure. */
export const isAdLibraryAccessError = (err: unknown) => err instanceof ConnectorError && (err.code === "PERMISSION_DENIED" || err.code === "AUTH_EXPIRED");

function mapError(status: number, body: unknown) {
  const err = (body as { error?: { message?: string; code?: number; error_subcode?: number } })?.error;
  let code = codeFromStatus(status);
  if (err?.code === 190) code = "AUTH_EXPIRED";
  else if ([4, 17, 32, 613].includes(err?.code ?? -1)) code = "RATE_LIMITED";
  // 10 / 200-299: permission; 2332002 and friends: the user hasn't confirmed their identity for the Ad Library API.
  else if (err?.code === 10 || (err?.code && err.code >= 200 && err.code < 300) || (err?.error_subcode && err.error_subcode >= 2332000 && err.error_subcode < 2333000)) code = "PERMISSION_DENIED";
  // Never echo the request (it carries the token).
  const message = (err?.message ?? `Ad Library API error (${status})`).replace(/access_token=[^&\s]+/g, "access_token=…");
  return new ConnectorError(code, message);
}

/** Ads from the Ad Library matching Page IDs (preferred) or keywords, in the given countries. */
export async function searchAdLibrary(accessToken: string, apiVersion: string, q: AdLibrarySearch): Promise<LibraryAd[]> {
  if (!q.countries.length) return [];
  const pageIds = (q.pageIds ?? []).filter((p) => /^\d{1,20}$/.test(p)).slice(0, 10);
  const terms = (q.searchTerms ?? "").trim().slice(0, 100);
  if (!pageIds.length && !terms) throw new ConnectorError("INVALID_REQUEST", "Give a Page ID or keywords to search the Ad Library.");
  const query: Record<string, string | number | undefined> = {
    access_token: accessToken,
    ad_type: "ALL",
    ad_active_status: "ALL",
    ad_reached_countries: JSON.stringify(q.countries.map((c) => c.toUpperCase())),
    fields: AD_LIBRARY_FIELDS,
    limit: 100,
    ...(pageIds.length ? { search_page_ids: JSON.stringify(pageIds) } : { search_terms: terms }),
    ...(q.deliveredSince ? { ad_delivery_date_min: q.deliveredSince } : {}),
  };
  const out: LibraryAd[] = [];
  let url: string | null = `https://graph.facebook.com/${apiVersion}/ads_archive`;
  let first = true;
  for (let page = 0; url && page < (q.maxPages ?? 3); page++) {
    const body: { data?: Rec[]; paging?: { next?: string } } = await requestJson(url, { query: first ? query : undefined, timeoutMs: 30_000 }, mapError);
    first = false;
    for (const r of body.data ?? []) {
      const ad = parseLibraryAd(r);
      if (ad) out.push(ad);
    }
    // paging.next is a full URL that already carries the token and filters.
    url = body.paging?.next && body.paging.next.startsWith("https://graph.facebook.com/") ? body.paging.next : null;
  }
  return out;
}
