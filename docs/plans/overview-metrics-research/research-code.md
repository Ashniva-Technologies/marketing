# Overview "Modify metrics" per platform: code research (read-only)

Repo: /Volumes/MAC1/macbook/digital-handling, branch feature/dashboards. Line numbers as of 2026-12-23.

## 1. Overview page end to end

### Page
`apps/web/app/w/[workspaceId]/overview/page.tsx` (157 lines)
- L29-38 hard-coded `KPIS` array: spend, conversionValue, roas, conversions, cpa, ctr, cpc, impressions, each with a hint string. Rendered L83-97 in a 2/4-column grid of `KpiCard`.
- L45 `platform` is **local React state** (`useState<Platform|undefined>`), not URL and not persisted. It resets on reload.
- L82 `CompareBar` gets `availablePlatforms.filter(isPlatformShown)` plus the platform setter.
- L98-102 shows a "Showing only X" note when a platform is picked.
- L105 `ProfitCard`, L107 `PerformanceChart`, L110 `PlatformBreakdown`, L111 `TopCampaigns` (top 6), L114 `AiInsights`.
- L142-157 skeleton: 8 KPI skeletons.

### Components (apps/web/components/dashboard)
- `kpi-card.tsx` (84 lines): props `metric: MetricKey`, totals/previous `MetricSet`, `series`. Label from `METRICS[metric].label` (L42), value formatted with `def.short` (L69). Sparkline recomputes `deriveMetrics(p)[metric]` per day (L45). Trend colour via `LOWER_IS_BETTER` (L16). Uses `surface-card lift animate-rise`, `type-kpi`. **Generic in MetricKey already**, so any key in `MetricSet` works, but only the 12 keys exist.
- `performance-chart.tsx` (207 lines): fixed `VIEWS` L15-20 (Spend & revenue, Conversions, Clicks, Cost / conv.) and fixed `config` L22-28. Previous-period columns are hand-built per metric (L52-58). Not data driven; needs a rewrite to take an arbitrary list of series.
- `compare-bar.tsx` (89 lines): quick period pills, Platform `Select` (only when >1 platform, L54), Compare `Select`.
- `platform-breakdown.tsx` (95), `top-campaigns.tsx` (76), `profit-card.tsx` (78): fixed metrics (spend/revenue/roas etc.).
- Central label/format registry used by the page: `apps/web/components/metrics.tsx` (58 lines) builds `METRICS` from `METRIC_FORMATS`; `TrendBadge` L14-42.

### Data hook
`apps/web/lib/queries.ts` L71-81 `useOverview(workspaceId, platform)` → `GET /workspaces/:id/overview?from&to&compare&platform`, `keepPreviousData`. Date range from `apps/web/lib/date-range.ts` (zustand `persist` to localStorage key `ashniva-date-range`, L94-115).

### API
`apps/api/src/modules/workspaces.routes.ts` L120-195 `GET /overview`:
- `platform` (zod `platformParam`) filters **in JS** the workspace's accounts (L126); every query then uses `adAccountId IN (...)` and `level: "CAMPAIGN"` (L132). No SQL per platform beyond that.
- `convertedDaily` (per account+day groupBy, FX converted) for current and compare range, `convertedByEntity` for top campaigns.
- Response: totals/previous `MetricSet`, `timeseries`/`previousTimeseries` (`TimeseriesPoint` = `MetricTotals` + date), byPlatform, availablePlatforms, topCampaigns, accounts, lastSyncedAt, fx.
Helpers `apps/api/src/modules/analytics.service.ts` (164 lines): `SUM_FIELDS` L25-32 (impressions, clicks, spend, conversions, conversionValue, videoViews; **reach is not summed**), `toTotals`, `workspaceAccounts` L56-62 (visible platforms, connection not REVOKED), `convertedDaily` L97-104, `seriesOf`, `convertedByEntity`.

### Shared DTOs and formulas
- `packages/shared/src/dto.ts` L146-170: `TimeseriesPoint`, `PlatformBreakdown`, `OverviewResponse`.
- `packages/shared/src/metrics.ts` (72 lines): the single formula source.
  - `MetricTotals` = impressions, clicks, spend, conversions, conversionValue, videoViews.
  - `deriveMetrics` L35-45: ctr = clicks/impr, cpc = spend/clicks, cpm = spend/impr*1000, cpa = spend/conv, roas = convValue/spend, conversionRate = conv/clicks; null when denominator is 0.
  - `LOWER_IS_BETTER` L68 (cpc, cpm, cpa), `breakEvenRoas`, `profitAfterAds`.
- `packages/shared/src/format.ts` L83-96 `METRIC_FORMATS`: label + format + short for the 12 keys (labels "Spend", "CPC", "CPM", "Revenue", "Cost / conv.", "ROAS", "Conv. rate", "Video views"...). Covered by `format.test.ts` L83+.

### Every other place metric labels/formulas are defined (duplicates to reconcile)
- `packages/shared/src/studio/catalog.ts` L39-67 `STUDIO_SOURCES.ads.measures` (labels differ: "CPA", "Conversion value", "Conversion rate"); formulas again in `packages/core/src/studio/sources.ts` L79-94 (SQL sums + `derived`). A test keeps catalog and sources in step.
- `packages/shared/src/reports.ts` L5-18 `REPORT_METRICS` (same 12 keys, max 10 per report).
- `apps/web/components/campaigns/campaigns-table.tsx` L33-58 `metric()` column factory, headers hard-coded around L150-185 (e.g. L180 "Cost / conv.").
- `apps/web/app/w/[workspaceId]/campaigns/page.tsx` L108-109 summary tiles with inline labels.
- `apps/web/components/dashboard/performance-chart.tsx` L15-28.
- `packages/shared/src/root-cause.ts` L60, `packages/core/src/data-exports.ts` L192, `packages/core/src/workspace-goals.ts` L72, `packages/core/src/deck-render.ts` L46, `packages/core/src/creative-fatigue.ts` (frequency from reach).
**There is no per-platform metric registry** anywhere. All screens use one platform-neutral set of 12 metrics.

## 2. Data available

### Storage
`packages/db/prisma/schema.prisma` L600-625 `MetricDaily` (`metrics_daily`): date, level (CAMPAIGN/AD_GROUP/AD, enum L84-88), entityId, adAccountId, campaignId, platform, impressions Int, clicks Int, spend/conversions/conversionValue Decimal(14,2), videoViews Int, reach Int? (Meta only). Unique (level, entityId, date). Same spend is stored at all 3 levels (never mix levels).
Write path: `packages/core/src/sync.ts` L349-378 raw `INSERT ... FROM unnest(...) ON CONFLICT DO UPDATE` with an explicit column list, so every new column needs edits here, in `ExternalMetricRow` (`packages/connectors/src/types.ts` L79-93), in `SUM_FIELDS`/`toTotals`, in `MetricTotals`/`addTotals`/`emptyTotals`, and in the studio SQL.

### Sync window
`packages/core/src/sync.ts` L204-210: first sync `INITIAL_SYNC_DAYS` (default 90) days; after that from `lastSyncedAt - 7` days (`RESTATEMENT_DAYS`, L23). Worker re-syncs every 180 min (30 min for running campaigns). So any new field only fills for the last 7 days on the next sync; older history stays 0 unless a backfill job re-fetches up to 90 days (or longer).

### Per connector (packages/connectors/src/*/index.ts `fetchMetrics`)
| Platform | Shown? | Levels | Fetches today |
|---|---|---|---|
| GOOGLE `google/index.ts` L423-466 | yes | campaign, ad_group, ad_group_ad | GAQL `metrics.impressions, clicks, cost_micros, conversions, conversions_value` + `video_trueview_views`/`video_views` fallback |
| META `meta/index.ts` L300-337 | yes | campaign, adset, ad | insights `impressions, reach, clicks, spend, actions, action_values`, time_increment=1. conversions = first of purchase types + first of lead types (L69-79); conversionValue = purchase value only; videoViews = `video_view` action |
| MICROSOFT | yes | campaign, ad group, ad | Impressions, Clicks, Spend, Conversions, Revenue; videoViews 0 |
| LINKEDIN | yes | campaign group/campaign/creative | impressions, clicks, costInLocalCurrency, externalWebsiteConversions, conversionValueInLocalCurrency, videoViews |
| TIKTOK | **hidden** | 3 | spend, impressions, clicks, conversion, complete_payment_roas (value = roas*spend), video_play_actions |
| SNAPCHAT | yes | 3 | impressions, swipes (as clicks), spend, conversion_purchases(+value), video_views |
| PINTEREST | yes | 3 | SPEND, IMPRESSION_1, CLICKTHROUGH_1, TOTAL_CONVERSIONS, TOTAL_CHECKOUT_VALUE, VIDEO_3SEC_VIEWS_2 |
| REDDIT | yes | 3 | IMPRESSIONS, CLICKS, SPEND, KEY_CONVERSION_TOTAL_COUNT, CONVERSION_PURCHASE_TOTAL_VALUE, VIDEO_STARTED |
| QUORA | yes | 3 | impressions, clicks, spend, conversions; value 0 |
| X | yes | campaign only | impressions, clicks, billed_charge, video_total_views; conversions 0 |
| APPLE | yes | campaign only | impressions, taps, localSpend, installs as conversions; value 0 |
| TABOOLA, OUTBRAIN | yes | campaign only | impressions, clicks, spend, conversions, value |
| AMAZON (L179), SPOTIFY (L167), CRITEO (L130), TRADEDESK (L124), YAHOO (L143) | yes | none | **`fetchMetrics` returns []**: no performance data at all |
| SHOPIFY | yes (orders, not ads) | n/a | orders only |
| SWIGGY, ZEPTO, NAUKRI | hidden, coming_soon | n/a | no connector |

Platform list and visibility: `packages/shared/src/platforms.ts` `PLATFORM_INFO` L44-243 (22 platforms, `terms` per platform, e.g. Meta "Ad set"); `HIDDEN_PLATFORMS` L249 = TIKTOK, SWIGGY, ZEPTO, NAUKRI; `isPlatformShown` L251; `VISIBLE_PLATFORMS` L253.

### Not fetched today (relevant to the requested catalogs)
Google: `metrics.interactions`, `interaction_rate`, `average_cpc` (derivable), `search_impression_share`, impression share variants (`search_budget_lost_*`, `search_rank_lost_*`, `top/abs_top_impression_percentage`), `phone_calls` (+ phone_impressions, phone_through_rate), `all_conversions`, `view_through_conversions`, `value_per_conversion`, `conversions_from_interactions_rate` (Google's own conv. rate = conv / interactions, NOT conv / clicks), per `segments.conversion_action` / `segments.conversion_action_name` / `segments.conversion_action_category` breakdown, video quartiles, engagements.
Meta: frequency (reach stored but never read by overview/studio; daily reach is not additive), CPM (derivable), link clicks (`inline_link_clicks`), CTR (link), outbound clicks, landing page views, unique clicks, "Results"/"Cost per result" (depend on optimization goal), individual action types (leads, purchases, add to cart, initiate checkout, messaging conversations, ThruPlays `video_thruplay_watched_actions`, 3-second plays), `purchase_roas`/`website_purchase_roas`, quality rankings. Only two action groups are kept, summed into one number, the rest of `actions[]` is thrown away.
Others: no frequency/reach, no per-conversion-type breakdown anywhere.

### Formula mismatches to note (Google's names vs ours)
- Google "Conv. rate" = conversions / interactions; ours = conversions / clicks.
- Google "Avg. CPC" = cost / clicks (matches `cpc`), "Cost / conv." matches `cpa`, "Conv. value / cost" matches `roas`. "CTR" matches. "Interaction rate" = interactions / impressions (needs interactions).
- Impression share is a ratio with an unknown denominator (eligible impressions); it cannot be summed across days or campaigns. Must store something additive (e.g. estimated eligible impressions = impressions / share) or fetch it un-segmented for the exact range at query time. Google also returns it as "< 10%" buckets (0.0999).
- Meta frequency = impressions / reach is only correct for reach fetched for the whole range at once, not sum of daily reach.

## 3. Per-conversion-action / category storage
- None for metrics. `MetricDaily.conversions` is one total per entity per day.
- `ConversionDestination` (schema L752-782) stores `datasetId`; for Google it is `"customerId:conversionActionId"` (`google/index.ts` L111-145), used only to upload offline conversions. Google has no `listDatasets` (only Meta L350 and demo); the id is typed in.
- `packages/connectors/src/google/builder.ts` L41-53 already queries `conversion_action.id, name, category, primary_for_goal` (for the campaign builder options). This GAQL can be reused for the list of conversion actions and their categories.
- Conclusion: a new table is needed, e.g. `MetricConversionDaily(date, level, entityId, adAccountId, platform, actionKey, actionName, category, conversions, conversionValue)`, filled from a second GAQL query with `segments.conversion_action` (Google) and from the full `actions[]`/`action_values[]` arrays (Meta), at least at campaign level.

## 4. Where to persist the chosen layout
- No per-user or per-workspace UI preference table exists. `User` (L130-163) and `Membership` (L275-291) have no JSON settings column; `Workspace` (L327+) has typed columns only. `NotificationPreference` (L1200-1217) and `PushPreference` are one-row-per-user typed tables, which is the pattern to copy (e.g. `UserViewPreference { userId, workspaceId, key "overview:GOOGLE", value Json }`).
- Existing JSON config models: `Report.config` (L1071-1093, zod `reportConfigSchema` in `packages/shared/src/reports.ts` L43-50 with a `metrics` array, max 10), `Dashboard.draft` (L4523+, Studio doc with revisions).
- localStorage today: date range store (`lib/date-range.ts` zustand persist), setup checklist dismissal (`components/dashboard/setup-checklist.tsx` L79/L110), last workspace. A zustand-persist store keyed by workspace+platform is the cheapest option but is per browser only.
- No saved filters/views on campaigns or leads pages (grep found none).

### Rebuild on the Studio engine?
Engine: `packages/core/src/studio/engine.ts` (`runStudioQuery`, scoped by workspace, cached in Redis, concurrency slot per org, statement timeout, compare range support L270-334); ads source `packages/core/src/studio/sources.ts` L67-108; API `apps/api/src/modules/dashboards.routes.ts` L157-168 `run()`, `/dashboards/preview` L377.
Pros: one SQL definition per measure, derived ratios computed after summing, compare periods, FX, Redis cache, calculated fields (`expr.ts`), "Viewers can pick metrics" already exists (`doc.ts` L65 `optionalMetrics`, `widget-view.tsx` L54-67). New measures added to the ads source appear in Data Studio too.
Cons: gated by plan (`requirePlan`, "dashboards" feature, Growth plan+) and `dashboards:edit`/`data:view` permissions, while Overview is for every plan; `scopeFor` (engine L50-54) does not exclude REVOKED connections, unlike `workspaceAccounts`, so totals could differ from today's Overview; Overview also needs byPlatform, topCampaigns, sync status, which the engine does not give in one call; engine rows are generic columns, not `MetricSet`, so KpiCard/ProfitCard would need adapting; concurrency limits/timeouts tuned for dashboards. Recommendation: share the metric definitions (one registry in packages/shared used by both), keep the bespoke `/overview` endpoint but have it return whatever metric keys the registry defines, rather than routing Overview through Studio.

## 5. Reusable UI
- No drag-and-drop library (no dnd-kit). Native HTML5 DnD is used in `apps/web/app/w/[workspaceId]/tasks/page.tsx` L152-185 and `components/studio/editor/data-tab.tsx` L66-67. `motion` 15 is installed (`motion/react` used in components/agent/*) and ships `Reorder.Group/Reorder.Item`, usable for a "Your columns" list without a new dependency. Keyboard reorder (up/down buttons) would be needed for accessibility either way.
- Primitives in `apps/web/components/ui`: dialog, sheet, alert-dialog, checkbox, command (cmdk, searchable list), input/input-group, scroll-area, separator, tabs, toggle-group, segmented, tooltip, popover, dropdown-menu, switch, badge, button, section-card, kpi-tile, sparkline, chart (recharts wrapper).
- Theme `apps/web/app/globals.css`: warm palette, primary `#b5482e`, `--primary-soft`, `--primary-ink`, `--chart-1..5` (L131-135), radius 0.75rem, Plus Jakarta font (L10), utilities `surface-card` L278, `surface-sunken`, `lift` L292, `type-section-title`, `type-kpi` L313, `animate-rise` L407. Dark theme from L173. Pill style for selected state in compare-bar.tsx L46.
- Tests a change would touch: `apps/web/components/dashboard/dashboard-cards.test.tsx` (KpiCard sparkline, PlatformBreakdown), `compare-bar.test.tsx` (platform filter L28), `packages/shared/src/format.test.ts` (METRIC_FORMATS), studio catalog/sources sync test (`packages/core/src/studio/*.test.ts`), connector unit tests `packages/connectors/test/unit/meta.test.ts` L305 (exact row shape with `toEqual`, will break when fields are added) and google tests, integration `test/integration/api-b/campaigns.int.test.ts` L28-55 and `test/integration/fx-totals.int.test.ts` (overview totals). No test for the overview page itself. Demo data generator `packages/connectors/src/demo` (`generateDemoMetrics`, index.ts L252) must produce the new fields too.

## Gaps and risks (hardest first)
1. **New data per platform** (largest). Each platform-specific metric needs: connector field (GAQL / Graph fields), `ExternalMetricRow`, migration on `metrics_daily` (big table, 3 rows per entity per day) or a side table, raw upsert in sync.ts, sums in analytics.service and studio sources. Google interactions/phone_calls are simple additive columns. Impression share is non-additive and segmented-by-date values cannot be summed. Meta's many action types suggest a key/value side table rather than columns. Amazon, Spotify, Criteo, Trade Desk, Yahoo have no metrics at all, so their "catalog" would be empty until reporting is built.
2. **Per conversion action / category breakdown**: new table plus extra API calls per sync (Google: a second query with `segments.conversion_action`, which is incompatible with some metrics such as clicks/impressions in the same query; Meta: keep full `actions[]`). Action names change and are per account; workspaces with several accounts get a union list.
3. **Backfill**: syncs only re-read 7 days; new fields are 0 for older dates until a backfill re-fetches up to 90 days per account, which costs API quota (Google basic access ~15k ops/day; Meta rate-limits insights per ad account) and must avoid showing 0 as real data (need "data from date X" marker).
4. **Formula fidelity**: Google conv. rate uses interactions, Meta "Results" depends on the optimization goal, Meta reach/frequency are not additive across days; multi-currency FX conversion must also apply to any new money/value columns.
5. **Two-level registry design**: a single shared registry (key, label per platform, format, formula, lowerIsBetter, availability per platform, additive vs ratio) must replace METRIC_FORMATS/catalog/report lists without breaking reports and Studio docs that already store old keys.
6. **Persistence and scope**: no preference store exists; decide per user vs per workspace (agency teams may want a shared default) and add a model + endpoints, or start with localStorage.
7. **Chart rewrite**: PerformanceChart is hard-coded to 4 views; making series selectable needs a data-driven rewrite and an axis strategy for mixed units (money vs count vs percent).
8. Smaller: platform filter is non-persisted local state; "All platforms" mode needs a neutral catalog; hidden platforms (TikTok) still have a connector.
