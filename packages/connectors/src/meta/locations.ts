/**
 * Geo holdout tests on Meta: exclude places from every ad set of a campaign, then put each ad set's
 * targeting back exactly as it was.
 *
 * - Ad set targeting, excluded_geo_locations (countries as codes, regions and cities by `key`):
 *   https://developers.facebook.com/docs/marketing-api/audiences/reference/basic-targeting
 * - Keys come from the Targeting Search API (type=adgeolocation):
 *   https://developers.facebook.com/docs/marketing-api/audiences/reference/targeting-search
 * - Updating an ad set's targeting (POST /{ad-set-id} with `targeting`):
 *   https://developers.facebook.com/docs/marketing-api/reference/ad-campaign
 * - Advantage+ shopping campaigns accept only geo_locations on their ad sets:
 *   https://developers.facebook.com/docs/marketing-api/advantage-shopping-campaigns
 *
 * The whole targeting spec read before the change is what gets sent back at the end, so anything the
 * advertiser had (their own exclusions included) comes back unchanged.
 */
import { COUNTRY_CODES } from "@ashniva/shared";
import { ConnectorError } from "../errors";
import type { LocationExclusions, LocationRestoreState } from "../types";
import type { MetaApi } from "./builder";

type Targeting = Record<string, unknown>;
interface AdSetRow {
  id: string;
  name?: string;
  targeting?: Targeting;
}
interface GeoHit {
  key: string;
  name: string;
  type: string;
  country_code?: string;
}

const norm = (s: string) => s.trim().toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const unsupported = (reason: string) => new ConnectorError("UNSUPPORTED", reason);

/** Country codes the ad sets target, to pick the right "Punjab" or "Hyderabad". */
function targetedCountries(adSets: AdSetRow[]): Set<string> {
  const out = new Set<string>();
  for (const s of adSets) {
    const geo = (s.targeting?.geo_locations ?? {}) as { countries?: string[]; regions?: { country?: string }[]; cities?: { country?: string }[] };
    for (const c of geo.countries ?? []) out.add(c.toUpperCase());
    for (const r of [...(geo.regions ?? []), ...(geo.cities ?? [])]) if (r.country) out.add(r.country.toUpperCase());
  }
  return out;
}

/** Meta's key for each place name; throws UNSUPPORTED naming any place Meta doesn't know. */
export async function metaLocationKeys(api: MetaApi, ex: LocationExclusions, countries: Set<string>): Promise<{ countries: string[]; regions: string[]; cities: string[] }> {
  const out = { countries: [] as string[], regions: [] as string[], cities: [] as string[] };
  if (ex.level === "country") {
    for (const name of ex.names) {
      const code = COUNTRY_CODES[name] ?? (/^[A-Za-z]{2}$/.test(name) ? name.toUpperCase() : null);
      if (!code) throw unsupported(`Meta needs a country code, and "${name}" isn't a country this app knows.`);
      out.countries.push(code);
    }
    return out;
  }
  const type = ex.level === "state" ? "region" : "city";
  for (const name of ex.names) {
    const res = await api.get<{ data: GeoHit[] }>("/search", { type: "adgeolocation", q: name, location_types: JSON.stringify([type]), limit: 10 });
    const exact = (res.data ?? []).filter((h) => h.type === type && norm(h.name) === norm(name));
    const inTarget = exact.filter((h) => h.country_code && countries.has(h.country_code.toUpperCase()));
    const pick = inTarget[0] ?? (exact.length === 1 || new Set(exact.map((h) => h.country_code)).size === 1 ? exact[0] : undefined);
    if (!pick) {
      throw unsupported(
        exact.length
          ? `"${name}" matches ${type === "region" ? "regions" : "cities"} in several countries (${[...new Set(exact.map((h) => h.country_code))].join(", ")}) and none of them is targeted by this campaign.`
          : `Meta's location search has no ${type === "region" ? "state or region" : "city"} called "${name}".`,
      );
    }
    (type === "region" ? out.regions : out.cities).push(String(pick.key));
  }
  return out;
}

/** The targeting with the places added to excluded_geo_locations (keeping the ones already there). */
export function withExcludedPlaces(t: Targeting, keys: { countries: string[]; regions: string[]; cities: string[] }): Targeting {
  const ex = { ...((t.excluded_geo_locations as Record<string, unknown> | undefined) ?? {}) } as { countries?: string[]; regions?: { key: string }[]; cities?: { key: string }[] } & Record<string, unknown>;
  if (keys.countries.length) ex.countries = [...new Set([...(ex.countries ?? []), ...keys.countries])];
  const addKeys = (list: { key: string }[] | undefined, add: string[]) => {
    const have = new Set((list ?? []).map((x) => String(x.key)));
    return [...(list ?? []), ...add.filter((k) => !have.has(k)).map((key) => ({ key }))];
  };
  if (keys.regions.length) ex.regions = addKeys(ex.regions, keys.regions);
  if (keys.cities.length) ex.cities = addKeys(ex.cities, keys.cities);
  return { ...t, excluded_geo_locations: ex };
}

/** Excludes the places on every ad set of the campaign; returns each ad set's original targeting. */
export async function metaExcludeLocations(api: MetaApi, campaignId: string, ex: LocationExclusions): Promise<LocationRestoreState> {
  const campaign = await api.get<{ smart_promotion_type?: string; name?: string }>(`/${campaignId}`, { fields: "name,smart_promotion_type" });
  if (campaign.smart_promotion_type === "AUTOMATED_SHOPPING_ADS") {
    throw unsupported("This is an Advantage+ shopping campaign: Meta only accepts the countries or regions to target on its ad sets, not places to exclude.");
  }
  const res = await api.get<{ data: AdSetRow[] }>(`/${campaignId}/adsets`, { fields: "id,name,targeting", limit: 200 });
  const adSets = (res.data ?? []).filter((s) => s.targeting);
  if (!adSets.length) throw unsupported("This campaign has no ad sets with targeting to change.");
  const keys = await metaLocationKeys(api, ex, targetedCountries(adSets));

  const saved: { id: string; targeting: Targeting }[] = [];
  try {
    for (const s of adSets) {
      await api.post(`/${s.id}`, { targeting: withExcludedPlaces(s.targeting!, keys) });
      saved.push({ id: s.id, targeting: s.targeting! });
    }
  } catch (err) {
    // All or nothing: put back the ad sets already changed before reporting the failure.
    await metaRestoreLocations(api, { kind: "meta_adset_targeting", adSets: saved }).catch(() => undefined);
    throw err;
  }
  return { kind: "meta_adset_targeting", adSets: saved };
}

/** Sends each ad set's original targeting back, exactly as it was read before the test. */
export async function metaRestoreLocations(api: MetaApi, restore: LocationRestoreState | null | undefined): Promise<void> {
  const adSets = (restore?.adSets ?? null) as { id: string; targeting: Targeting }[] | null;
  if (!adSets) throw new ConnectorError("INVALID_REQUEST", "The original ad set targeting wasn't saved, so it can't be put back automatically. Remove the excluded places in Ads Manager.");
  const failed: string[] = [];
  for (const s of adSets) {
    try {
      await api.post(`/${s.id}`, { targeting: s.targeting });
    } catch (err) {
      failed.push(`${s.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failed.length) throw new ConnectorError("PLATFORM_ERROR", `Couldn't restore the targeting of ${failed.length} ad set${failed.length === 1 ? "" : "s"} (${failed.join("; ")}).`);
}
