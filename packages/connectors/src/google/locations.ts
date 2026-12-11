/**
 * Geo holdout tests on Google Ads: negative LOCATION campaign criteria for the test places, removed again
 * at the end (only the ones this app added; the advertiser's own exclusions are never touched).
 *
 * - Excluding locations (CampaignCriterion.negative = true, location.geo_target_constant):
 *   https://developers.google.com/google-ads/api/docs/targeting/location-targeting
 * - Looking up geo target constants by name (GeoTargetConstantService.SuggestGeoTargetConstants):
 *   https://developers.google.com/google-ads/api/reference/rpc/v26/GeoTargetConstantService (REST: POST /{version}/geoTargetConstants:suggest)
 * - Adding and removing campaign criteria:
 *   https://developers.google.com/google-ads/api/reference/rpc/v26/CampaignCriterionService (REST: POST /{version}/customers/{id}/campaignCriteria:mutate)
 * - Performance Max accepts negative LOCATION criteria too:
 *   https://developers.google.com/google-ads/api/performance-max/getting-started
 */
import { ConnectorError } from "../errors";
import type { LocationExclusions, LocationRestoreState } from "../types";

type Row = Record<string, any>;

export interface GoogleLocationApi {
  search(query: string): Promise<Row[]>;
  suggestGeo(names: string[]): Promise<Row[]>;
  mutateCriteria(operations: Record<string, unknown>[]): Promise<{ results?: { resourceName?: string }[] }>;
}

/**
 * Campaign types whose places can't be excluded through campaign criteria, and why. The reason is shown
 * with the manual steps.
 */
export const GOOGLE_NO_LOCATION_EXCLUSIONS: Record<string, string> = {
  SMART: "This is a Smart campaign: Google sets its locations in the Smart campaign settings, which don't take excluded places through the API.",
  LOCAL_SERVICES: "This is a Local Services campaign: it only has service areas to include, no places to exclude.",
  TRAVEL: "This is a Travel campaign: its locations can't be excluded through campaign criteria.",
};

const norm = (s: string) => s.trim().toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const unsupported = (reason: string) => new ConnectorError("UNSUPPORTED", reason);
const TYPE_TESTS: Record<LocationExclusions["level"], RegExp> = {
  country: /^country$/i,
  state: /state|province|region|territory|prefecture|governorate|department|autonomous community/i,
  city: /city|municipality|town/i,
};
const digits = (id: string) => id.replace(/\D/g, "");

/** Country codes of the places the campaign targets (to pick the right "Punjab" or "Hyderabad"). */
async function targetedCountries(api: GoogleLocationApi, campaignId: string): Promise<Set<string>> {
  const rows = await api.search(
    `SELECT campaign_criterion.location.geo_target_constant FROM campaign_criterion WHERE campaign.id = ${digits(campaignId)} AND campaign_criterion.type = 'LOCATION' AND campaign_criterion.negative = FALSE`,
  );
  const names = rows.map((r) => r.campaignCriterion?.location?.geoTargetConstant).filter((x): x is string => typeof x === "string");
  if (!names.length) return new Set();
  const geo = await api.search(`SELECT geo_target_constant.country_code FROM geo_target_constant WHERE geo_target_constant.resource_name IN (${names.map((n) => `'${n}'`).join(", ")})`);
  return new Set(geo.map((g) => String(g.geoTargetConstant?.countryCode ?? "").toUpperCase()).filter(Boolean));
}

/** The geo target constant for each place name; throws UNSUPPORTED naming a place Google doesn't know. */
export async function googleGeoTargets(api: GoogleLocationApi, campaignId: string, ex: LocationExclusions): Promise<string[]> {
  const rows = await api.suggestGeo(ex.names);
  let countries: Set<string> | null = null;
  const out: string[] = [];
  for (const name of ex.names) {
    const exact = rows
      .map((r) => r.geoTargetConstant ?? {})
      .filter((g) => g.resourceName && (g.status ?? "ENABLED") === "ENABLED" && TYPE_TESTS[ex.level].test(String(g.targetType ?? "")) && norm(String(g.name ?? "")) === norm(name));
    let pick = new Set(exact.map((g) => g.countryCode)).size === 1 ? exact[0] : undefined;
    if (!pick && exact.length > 1) {
      countries ??= await targetedCountries(api, campaignId);
      pick = exact.find((g) => countries!.has(String(g.countryCode ?? "").toUpperCase()));
    }
    if (!pick) {
      throw unsupported(
        exact.length
          ? `"${name}" matches places in several countries (${[...new Set(exact.map((g) => g.countryCode))].join(", ")}) and none of them is targeted by this campaign.`
          : `Google has no ${ex.level === "state" ? "state or region" : ex.level} called "${name}".`,
      );
    }
    out.push(String(pick.resourceName));
  }
  return [...new Set(out)];
}

/** Adds negative location criteria; returns the criteria it created so exactly those are removed later. */
export async function googleExcludeLocations(api: GoogleLocationApi, customerId: string, campaignId: string, ex: LocationExclusions): Promise<LocationRestoreState> {
  const id = digits(campaignId);
  const [campaign] = await api.search(`SELECT campaign.id, campaign.advertising_channel_type FROM campaign WHERE campaign.id = ${id}`);
  if (!campaign) throw new ConnectorError("INVALID_REQUEST", "Google Ads couldn't find this campaign.");
  const reason = GOOGLE_NO_LOCATION_EXCLUSIONS[String(campaign.campaign?.advertisingChannelType ?? "")];
  if (reason) throw unsupported(reason);

  const targets = await googleGeoTargets(api, id, ex);
  // Places the advertiser already excluded stay theirs: not added again, and not removed at the end.
  const existing = await api.search(
    `SELECT campaign_criterion.location.geo_target_constant FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type = 'LOCATION' AND campaign_criterion.negative = TRUE`,
  );
  const already = new Set(existing.map((r) => r.campaignCriterion?.location?.geoTargetConstant));
  const add = targets.filter((t) => !already.has(t));
  if (!add.length) return { kind: "google_campaign_criteria", criteria: [] };
  const res = await api.mutateCriteria(add.map((geoTargetConstant) => ({ create: { campaign: `customers/${customerId}/campaigns/${id}`, negative: true, location: { geoTargetConstant } } })));
  const criteria = (res.results ?? []).map((r) => r.resourceName).filter((x): x is string => Boolean(x));
  return { kind: "google_campaign_criteria", criteria };
}

/** Removes the criteria this app added. */
export async function googleRestoreLocations(api: GoogleLocationApi, restore: LocationRestoreState | null | undefined): Promise<void> {
  const criteria = (restore?.criteria ?? null) as string[] | null;
  if (!criteria) throw new ConnectorError("INVALID_REQUEST", "The excluded places this app added weren't saved, so they can't be removed automatically. Remove them in Google Ads → Settings → Locations.");
  if (!criteria.length) return;
  await api.mutateCriteria(criteria.map((remove) => ({ remove })));
}
