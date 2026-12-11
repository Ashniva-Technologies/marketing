import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectorError } from "../../src/errors";
import { isAdLibraryAccessError, parseLibraryAd, searchAdLibrary } from "../../src/meta/ad-library";

afterEach(() => vi.restoreAllMocks());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Meta Ad Library search", () => {
  it("asks ads_archive for all ad types in the given countries by Page ID, and follows paging", async () => {
    const calls: URL[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const u = new URL(String(input));
      calls.push(u);
      if (calls.length === 1)
        return json({
          data: [{ id: "111", page_id: "55555", page_name: "Acme", ad_creative_bodies: ["Flat 40% off"], ad_creative_link_titles: ["Sale"], publisher_platforms: ["FACEBOOK", "INSTAGRAM"], ad_delivery_start_time: "2026-11-01", ad_snapshot_url: "https://www.facebook.com/ads/archive/render_ad/?id=111&access_token=SECRET", eu_total_reach: 5000 }],
          paging: { next: "https://graph.facebook.com/v26.0/ads_archive?after=abc&access_token=TOKEN" },
        });
      return json({ data: [{ id: "222", page_name: "Acme", ad_creative_bodies: ["New range"] }] });
    });
    const ads = await searchAdLibrary("TOKEN", "v26.0", { countries: ["de", "FR"], pageIds: ["55555", "not-a-number"], deliveredSince: "2026-09-01" });
    expect(calls[0]!.pathname).toBe("/v26.0/ads_archive");
    const p = calls[0]!.searchParams;
    expect(p.get("ad_type")).toBe("ALL");
    expect(p.get("ad_active_status")).toBe("ALL");
    expect(JSON.parse(p.get("ad_reached_countries")!)).toEqual(["DE", "FR"]);
    expect(JSON.parse(p.get("search_page_ids")!)).toEqual(["55555"]);
    expect(p.get("search_terms")).toBeNull();
    expect(p.get("ad_delivery_date_min")).toBe("2026-09-01");
    expect(p.get("fields")).not.toContain("ad_snapshot_url");
    expect(calls[1]!.searchParams.get("after")).toBe("abc");
    expect(ads.map((a) => a.libraryId)).toEqual(["111", "222"]);
    expect(ads[0]).toMatchObject({ pageId: "55555", bodies: ["Flat 40% off"], titles: ["Sale"], platforms: ["FACEBOOK", "INSTAGRAM"], euReach: 5000 });
    expect(JSON.stringify(ads)).not.toContain("SECRET");
  });

  it("searches by keywords when there is no Page ID, and needs one of the two", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ data: [] }));
    await searchAdLibrary("T", "v26.0", { countries: ["IE"], searchTerms: "Acme Sofas" });
    expect(new URL(String(spy.mock.calls[0]![0])).searchParams.get("search_terms")).toBe("Acme Sofas");
    await expect(searchAdLibrary("T", "v26.0", { countries: ["IE"] })).rejects.toThrow(/Page ID or keywords/);
    expect(await searchAdLibrary("T", "v26.0", { countries: [], searchTerms: "x" })).toEqual([]);
  });

  it("maps identity / permission errors and never echoes the token", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ error: { message: "Application does not have permission for this action access_token=TOKEN", code: 10, error_subcode: 2332004 } }, 400));
    const err = await searchAdLibrary("TOKEN", "v26.0", { countries: ["DE"], searchTerms: "x" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConnectorError);
    expect(isAdLibraryAccessError(err)).toBe(true);
    expect((err as Error).message).not.toContain("TOKEN");
  });

  it("drops rows without an id", () => {
    expect(parseLibraryAd({ page_name: "x" })).toBeNull();
    expect(parseLibraryAd({ id: 12 })?.libraryId).toBe("12");
  });
});
