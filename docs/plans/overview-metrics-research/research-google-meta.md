# Platform-native metrics for the Overview page: Google Ads and Meta

Research date: 23 Dec 2026. Official sources only. Each claim cites its source. **[UNVERIFIED]** marks a claim no official page I could fetch confirmed. **[AMBIGUOUS]** marks a point where the docs are unclear or contradict each other.

Versions in effect today:
- **Google Ads API:** latest is v26, released 14 Oct 2026, minor release v26.3 on 9 Dec 2026. v25 sunsets in Aug 2027 and v27 is due Jan 2027 (https://developers.google.com/google-ads/api/docs/sunset-dates). The repo uses **v25** (`packages/connectors/src/google/index.ts`).
- **Graph and Marketing API:** latest is v27.0, released 4 Nov 2026 (https://developers.facebook.com/docs/graph-api/changelog/). The repo uses **v26.0** (`packages/connectors/src/audiences.test.ts`). v27 changes nothing in Ads Insights. Field aliases (`.as()`) go away in v28 (https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/).

What the repo stores today: `MetricDaily` in `packages/db/prisma/schema.prisma` (impressions, clicks, spend, conversions, conversionValue, videoViews, reach).
- Google sync selects `metrics.impressions, clicks, cost_micros, conversions, conversions_value` per day.
- Meta sync selects `impressions,reach,clicks,spend,actions,action_values` per day. It sets "conversions" to purchases plus leads, which is **not** Meta's "Results" (`packages/connectors/src/meta/index.ts`).

---

## 1. GOOGLE ADS

### 1.1 Column catalog ("Modify columns")

Google's help page on columns (https://support.google.com/google-ads/answer/2454071) lists these categories:
- **Recommended columns:** suggested from the campaign's settings and bidding.
- **Frequently viewed**
- **Performance:** default columns are Clicks, Impressions, CTR, Avg. CPC, Avg. CPM, Cost and Interactions.
- **Attributes**
- **Results:** Results, Results value, Conversion goals.
- **Setup**
- **Cross-campaign performance:** Interactions, Interaction rate, Avg. cost.
- **Conversions**
- **Attribution**
- **Call details:** Google forwarding-number calls, on the Campaigns and Ad groups pages.
- **Page-specific columns:** Impression share, Lost IS (rank), Lost IS (budget) and Exact match IS appear on the Campaigns and Ad groups pages only. Invalid clicks appears on the Campaigns page only.

The owner's screenshot shows the Overview "Modify metrics" panel. Its groups below are the target. Next to each metric is the API field and a source note.

| Group (UI) | Metric (UI label) | API field (v26) |
|---|---|---|
| Recommended | Clicks, Impressions, Avg. CPC, Cost | the same fields as below |
| Performance | Clicks | `metrics.clicks` (INT64) |
| | Impressions | `metrics.impressions` (INT64) |
| | CTR | `metrics.ctr` |
| | Avg. CPC | `metrics.average_cpc` (micros) |
| | Cost | `metrics.cost_micros` |
| | Interactions | `metrics.interactions` (+ `metrics.interaction_event_types`) |
| | Interaction rate | `metrics.interaction_rate` |
| | (also: Avg. CPM, Avg. cost) | `metrics.average_cpm`, `metrics.average_cost` |
| Conversions | Conversions | `metrics.conversions` (DOUBLE) |
| | Cost / conv. | `metrics.cost_per_conversion` |
| | Conv. rate | `metrics.conversions_from_interactions_rate` |
| | Conversion actions → *each action* | `metrics.conversions` + `segments.conversion_action` / `segments.conversion_action_name` |
| | Conversion categories → *each category* | `metrics.conversions` + `segments.conversion_action_category` |
| | (also: All conv., View-through conv., Conversions by conv. time) | `metrics.all_conversions`, `metrics.view_through_conversions`, `metrics.conversions_by_conversion_date` |
| Conversion value | Conv. value | `metrics.conversions_value` |
| | Conv. value / cost | `metrics.conversions_value_per_cost` |
| | Actual ROAS | no dedicated field; see 1.2 **[AMBIGUOUS]** |
| | per action / per category | `metrics.conversions_value` + the same segments |
| | (also: Value / conv., All conv. value) | `metrics.value_per_conversion`, `metrics.all_conversions_value` |
| Competitive metrics | Search impr. share | `metrics.search_impression_share` |
| | Impression share (Display: "Content IS") | `metrics.content_impression_share` |
| | (also: Search lost IS (rank/budget), Search top IS, Search abs. top IS, Click share, Exact match IS, Impr. (Top) %, Impr. (Abs. Top) %) | `metrics.search_rank_lost_impression_share`, `search_budget_lost_impression_share`, `search_top_impression_share`, `search_absolute_top_impression_share`, `search_click_share`, `search_exact_match_impression_share`, `top_impression_percentage`, `absolute_top_impression_percentage` |
| Call details | Phone calls | `metrics.phone_calls` (+ `phone_impressions`, `phone_through_rate`) |

Field descriptions and the "selectable with" data below come from the v26 field reference: https://developers.google.com/google-ads/api/fields/v26/metrics and https://developers.google.com/google-ads/api/fields/v26/segments. Each field's "Segments" list in that reference was checked.

In v26 the video view field is `metrics.video_trueview_views` ("The number of TrueView views"). `metrics.video_views` **does not exist** in v26. The repo already falls back between the two names.

### 1.2 Definitions, formulas, additivity, levels

C/AG/Ad means the metric can be selected at the campaign, ad group and ad levels (`campaign`, `ad_group`, `ad_group_ad`).

| Metric | Official definition / formula | Additive? | Levels |
|---|---|---|---|
| Clicks | "The number of clicks." | yes | C/AG/Ad |
| Impressions | Times the ad appeared on a search results page or a site on the Google Network. | yes | C/AG/Ad |
| CTR | Clicks / Impressions (API). | ratio; recompute as Σclicks/Σimpr exactly | C/AG/Ad |
| Cost | `cost_micros`: "The sum of your cost-per-click (CPC) and cost-per-thousand impressions (CPM) costs during this period." Unit is account currency × 1e6. | yes | C/AG/Ad |
| Avg. CPC | API: "total cost of all clicks divided by the total number of clicks". Help: "total cost of your clicks by the total number of clicks" (https://support.google.com/google-ads/answer/14074). **Caveat:** the numerator is click cost, **not** all of `cost_micros`. For campaigns that pay per impression (CPM, vCPM) or per view (CPV), cost / clicks ≠ Avg. CPC **[AMBIGUOUS: Google publishes no "click cost" field]**. | recompute exactly only for pure-CPC campaigns. Otherwise store `average_cpc × clicks` as a "click cost" counter per day. | C/AG/Ad |
| Interactions | "The main user action associated with an ad format: clicks for text and shopping ads, views for video ads, and so on." | yes | C/AG/Ad |
| Interaction rate | Interactions / Impressions (API). | recompute exactly | C/AG/Ad |
| Avg. cost | Total cost / total interactions (API `average_cost`). | recompute exactly | C/AG/Ad |
| Avg. CPM | "Average cost-per-thousand impressions." Help formula: cost / (impressions / 1000) (https://support.google.com/google-ads/answer/2375431). | recompute exactly | C/AG/Ad |
| Conversions | Only actions with `include_in_conversions_metric = true`, i.e. primary actions (API). Help: "number of conversions … across your primary conversion actions". May include **modeled** conversions. **Fractional** under data-driven and other non-last-click models, e.g. 0.33 (https://support.google.com/google-ads/answer/6270625). Attributed to **click (interaction) date**. | yes. Store as decimal with at least 2 dp; the API type is DOUBLE. | C/AG/Ad |
| Cost / conv. | API: "cost of ad interactions divided by conversions". Help: total cost ÷ Conversions, and "any clicks that can't be tracked for conversions are removed from the calculation" (6270625). | **not exactly** Σcost/Σconv when some clicks are not conversion-trackable **[AMBIGUOUS: no field exposes the trackable cost]** | C/AG/Ad |
| Conv. rate | API `conversions_from_interactions_rate`: "Conversions from interactions divided by the number of ad interactions". Help: "dividing that by the number of total ad interactions that **can be tracked to a conversion**". Can exceed 100% (https://support.google.com/google-ads/answer/2684489). | **not exactly** Σconv/Σinteractions, for two reasons: the denominator is trackable interactions only, and the numerator is "conversions from interactions" | C/AG/Ad |
| Conv. value | Sum of conversion values for primary actions ("Total conv. value", labelled "Conv. value" in the new UI) (6270625). | yes | C/AG/Ad |
| Conv. value / cost | "Conv. value / cost" (https://support.google.com/google-ads/answer/13405059). API: "value of conversions divided by the cost of ad interactions". | recompute Σvalue/Σcost. Help says "total cost of all ad interactions", so it matches cost_micros. | C/AG/Ad |
| Actual ROAS | No column definition is published. Google's bidding help uses "Actual ROAS" for the return a tROAS strategy achieved, shown in the bid strategy report next to target ROAS, and says to read Conv. value/cost × 100 as the ROAS percentage (https://support.google.com/google-ads/answer/6268637, https://support.google.com/google-ads/faq/10286469). In the PMax channel report, "Actual ROAS or CPA" appears only for automated bidding (https://support.google.com/google-ads/answer/16260130). **[AMBIGUOUS]** Recommendation: Actual ROAS = Conv. value / Cost, shown as a %. Pair it with `metrics.average_target_roas` (campaign level only) for target vs. actual. | recompute | C (target ROAS is C-only) |
| Value / conv. | Value / conversions | recompute | C/AG/Ad |
| All conv. / All conv. value | All actions regardless of `include_in_conversions_metric`. Help: primary + secondary + view-through and other special sources. | yes | C/AG/Ad |
| View-through conv. | Impression of an image or rich-media ad, then a conversion without an interaction. INT64. | yes | C/AG/Ad |
| Conversions (by conv. time) | `conversions_by_conversion_date`: "when selected with date, the values in date column means the conversion date" (https://support.google.com/google-ads/answer/9549009). | yes | C/AG/Ad |
| Search impr. share | "Impressions you've received on the Search Network divided by the estimated number of impressions you were eligible to receive." Reported in the range **0.1 to 1**: "Any value below 0.1 is reported as 0.0999". Lost IS fields are capped at 0.9001. Data "can take 24-48 hours to update" (https://support.google.com/google-ads/answer/2497703). Search partners are excluded from IS. | **NOT additive and not reproducible from raw totals**: the denominator ("eligible impressions") is not exposed and the values are clamped. | **C/AG only.** Not `ad_group_ad`; the fields' "selectable with" lists exclude ad_group_ad. Also keyword and product group in the UI. |
| Content (Display) IS | Display Network impressions / eligible impressions. Same 0.0999 clamp. | not additive | C/AG |
| Search top / abs. top IS | Search ads only. Clamped below 0.1. | not additive | C/AG |
| Impr. (Top) % / (Abs. Top) % | Share of your own impressions shown in top / absolute-top positions. | recompute only if you store top/abs-top impression **counts**. No such field exists, so store (pct × impressions) per day as a derived counter. Exact, because it is a fraction of your own impressions. | C/AG/Ad |
| Phone calls | "Number of offline phone calls." Calls via call assets/ads (Google forwarding numbers). `phone_through_rate` = phone_calls / phone_impressions. | calls and impressions are additive | C/AG/Ad. **Not segmentable by `segments.device`.** |

### 1.3 Segment compatibility (from the v26 "Segments" lists)

- **Fields that accept `segments.conversion_action`, `segments.conversion_action_name` and `segments.conversion_action_category` (81 fields):**
  - Conversion counters: `conversions`, `conversions_value`, `all_conversions`, `all_conversions_value`, `view_through_conversions`, `cross_device_conversions`.
  - Ratios between conversion figures: `value_per_conversion`, `value_per_all_conversions`.
  - `*_by_conversion_date` variants.
  - Cart and revenue fields: `revenue_micros`, `orders`, `units_sold`, gross profit.
  - Conversion lift fields.
- **Fields that do NOT accept them:** clicks, impressions, cost_micros, ctr, average_cpc, interactions, interaction_rate, cost_per_conversion, conversions_from_interactions_rate, conversions_value_per_cost, cost_per_all_conversions, all IS fields, phone_calls. Selecting any of these with a conversion-action segment fails, so per-action data needs a **separate query** that holds conversion figures only. Per-action cost/conv and per-action conv. rate must then be computed by joining onto the unsegmented cost and interactions. For the conv-rate denominator this is approximate (see 1.2).
- **How segments multiply rows:**
  - `segments.date`: one row per day.
  - `segments.conversion_action`: one row per action **with data**.
  - `segments.conversion_action_category`: one row per category.
  - `segments.device`, `segments.ad_network_type`, `segments.click_type`: rows split further. `click_type` also changes what clicks mean, so do not add it to the main query.
- **`segments.conversion_lag_bucket`** is compatible with the conversion action segments. It is useful to show restatement.
- **[AMBIGUOUS]** For a secondary action (`include_in_conversions_metric = false`), `metrics.conversions` segmented by that action returns 0, because the field only counts primary actions; the data sits in `all_conversions`. In the UI, per-action columns under "Conversions" therefore show 0 for secondary actions. Fetch both `conversions` and `all_conversions` per action and label which one is shown.

### 1.4 Listing conversion actions (dynamic lists)

```sql
SELECT conversion_action.id, conversion_action.resource_name, conversion_action.name,
       conversion_action.category, conversion_action.type, conversion_action.status,
       conversion_action.origin, conversion_action.include_in_conversions_metric,
       conversion_action.primary_for_goal, conversion_action.counting_type,
       conversion_action.click_through_lookback_window_days,
       conversion_action.attribution_model_settings.attribution_model,
       conversion_action.value_settings.default_value
FROM conversion_action WHERE conversion_action.status != 'REMOVED'
```

Field meanings (https://developers.google.com/google-ads/api/fields/v26/conversion_action):
- `include_in_conversions_metric`: whether the action counts in "conversions".
- `primary_for_goal`: "If … false, the conversion action is non-biddable … However, custom conversion goals do not respect primary_for_goal". Default true.

Categories (`ConversionActionCategory`, v26): ADD_TO_CART, BEGIN_CHECKOUT, BOOK_APPOINTMENT, CONTACT, CONVERTED_LEAD, DEFAULT, DOWNLOAD, ENGAGEMENT, GET_DIRECTIONS, IMPORTED_LEAD, IN_APP_AD_REVENUE, MESSAGE_LEAD, OUTBOUND_CLICK, PAGE_VIEW, PHONE_CALL_LEAD, PURCHASE, QUALIFIED_LEAD, REQUEST_QUOTE, SIGNUP, STORE_SALE, STORE_VISIT, SUBMIT_LEAD_FORM, SUBSCRIBE_PAID, UNKNOWN, UNSPECIFIED, YOUTUBE_FOLLOW_ON_VIEWS.

Mapping to the screenshot's UI labels:

| UI label | Category |
|---|---|
| Purchases/Sales | PURCHASE |
| Sign-ups | SIGNUP |
| Views of a key page | PAGE_VIEW |
| Phone call leads | PHONE_CALL_LEAD |
| Contacts | CONTACT |
| Submit lead forms | SUBMIT_LEAD_FORM |
| Downloads | DOWNLOAD |
| Leads | likely QUALIFIED_LEAD / CONVERTED_LEAD / IMPORTED_LEAD **[UNVERIFIED]** |

Presentation:
1. Sync the action list once a day into a `conversion_actions` table.
2. In the picker, show the "Conversion actions" sub-list as one row per action. Mark each action Primary or Secondary and show its status.
3. Show "Conversion categories" only for categories with at least one action, using friendly labels.
4. Add a metric card as a key such as `conv:action:<id>`, `conv_value:action:<id>` or `conv:category:PURCHASE`.
5. If an action is later removed, keep its card and mark it "removed".

Per-action daily metrics query:

```sql
SELECT campaign.id, segments.date, segments.conversion_action, segments.conversion_action_category,
       metrics.conversions, metrics.conversions_value, metrics.all_conversions, metrics.all_conversions_value,
       metrics.view_through_conversions
FROM campaign WHERE segments.date BETWEEN 'X' AND 'Y'
```

Repeat it at `ad_group` / `ad_group_ad` level only if the UI needs action breakdowns below campaign level.

### 1.5 Quota and freshness

- **Operations:** each Search or SearchStream request is 1 operation. Paginated follow-ups with a valid page token do not count. Limits are Explorer 2,880/day production, Basic 15,000/day, Standard unlimited. Failed requests still count (https://developers.google.com/google-ads/api/docs/best-practices/quotas).
- **Sync volume:** a daily sync costs about 4–6 queries per account (performance at C/AG/Ad, per-action, IS, action list). 500 accounts come to about 3k ops/day, which needs **Basic** access at minimum. Use SearchStream.
- **Freshness:** last-click conversion data is ready in about 3 h, other attribution models in about 15 h (https://support.google.com/google-ads/answer/2544985). IS takes 24–48 h (2497703).
- **Restatement:** conversions are reported on click date, so past days keep changing as conversions arrive. The conversion window is set per action (`click_through_lookback_window_days`, up to 90 days).
- **Recommendation:** re-sync a rolling window of the last 30 days daily, and longer for accounts with long lookback windows. Re-pull IS for the last 3 days.

---

## 2. META ADS MANAGER

### 2.1 Column catalog ("Customize columns")

The official help page lists four top-level categories (https://www.facebook.com/business/help/1452248935049010):
- **Performance:** e.g. Results, Reach, Frequency, Impressions.
- **Engagement:** sub-groups Page post, Messaging, Media, Clicks, Awareness.
- **Conversions:** e.g. website conversions, website purchases, cost per website conversion, mobile app installs, mobile app purchases. Laid out as a grid of standard events × sources (Website / App / Offline / On-Meta / total) × Total / Value / Cost / Unique **[UNVERIFIED layout]**.
- **Settings:** e.g. start/end date, ad set name, ad ID, delivery, bid, objective.

Saved column presets sit under Columns › Column presets. Meta does **not** publish the default "Performance" preset's exact contents (a web search found none). Only ad relevance diagnostics are documented as defaults of the Performance preset (https://www.facebook.com/business/help/403110480493160) **[UNVERIFIED for the rest]**.

### 2.2 Definitions, formulas, API fields

API field reference: the v27 field list at https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights (283 fields). Endpoints are `/act_{id}/insights`, `/{campaign}/insights`, `/{adset}/insights` and `/{ad}/insights`, with `level` set to ad, adset, campaign or account.

| UI metric | Definition / formula (help center) | API field | Additive? |
|---|---|---|---|
| Results | "The number of times your ad achieved an outcome, based on the objective and settings you selected." Default attribution "7-day click, 1-day view and 1-day engagement conversion". May be modeled (https://www.facebook.com/business/help/611432918970668). | `results` (list<AdsInsightsResult>) | additive **only within one result type**. Results across ad sets with different optimization goals are mixed types and must not be summed (Ads Manager shows "—" / multiple). |
| Cost per result | Amount spent / results. iOS14+ uses SKAdNetwork counts (https://www.facebook.com/business/help/762109693832964). | `cost_per_result` | recompute as Σspend/Σresults only for a single result type |
| Amount spent | "estimated total amount of money you've spent" | `spend` | yes |
| Impressions | Times ads were on screen; each first on-screen instance counts (https://www.facebook.com/business/help/675615482516035). | `impressions` | yes |
| Reach | Accounts that saw the ads at least once. **Estimated / sampled** (https://www.facebook.com/business/help/710746785663278). | `reach` | **NO**: not additive across days, campaigns or ad sets |
| Frequency | Impressions / reach. Estimated (https://en-gb.facebook.com/business/help/1546570362238584). | `frequency` | NO (it depends on reach) |
| CPM | Spend / impressions × 1000 (https://www.facebook.com/business/help/389270858241293; fetched content redirected to an unrelated page, so this formula comes from the search snippet) **[partially verified]** | `cpm` | recompute exactly |
| CPP (cost per 1,000 reached) | Spend / reach × 1000 | `cpp` | NO |
| Clicks (all) | All clicks on the ad | `clicks` | yes |
| CTR (all) | Clicks (all) / impressions (https://www.facebook.com/business/help/928745330472862) | `ctr` (a percentage) | recompute exactly |
| CPC (all) | Spend / clicks (all) | `cpc` | recompute exactly |
| Link clicks | Clicks on links in the ad to advertiser-specified destinations (https://www.facebook.com/business/help/659185130844708) | `inline_link_clicks`. The API notes it uses "a fixed 1-day-click attribution window". Also `actions[link_click]`. | yes |
| CTR (link click-through rate) | Link clicks / impressions (https://www.facebook.com/business/help/877711998984611) | `inline_link_click_ctr` | recompute exactly |
| CPC (cost per link click) | Spend / link clicks (Meta's own page was not retrieved; formula inferred from related pages) | `cost_per_inline_link_click` | recompute exactly |
| Outbound clicks / outbound CTR | Clicks that leave Meta | `outbound_clicks`, `outbound_clicks_ctr`, `cost_per_outbound_click` (list<AdsActionStats>) | counts yes; ratios recompute |
| Unique clicks, unique CTR, cost per unique… | Estimated | `unique_clicks`, `unique_ctr`, `cost_per_unique_click`, `unique_actions` | NO |
| Landing page views | `actions[landing_page_view]` | | yes |
| Purchases, Leads, Adds to cart… (standard events) | Per action type | `actions[]` (count), `action_values[]` (value), `cost_per_action_type[]` | counts and values yes; cost recompute |
| Purchase ROAS | "purchase conversion value divided by amount spent". May be modeled (https://www.facebook.com/business/help/274294333328345). | `purchase_roas` (list) | recompute Σvalue/Σspend |
| Website purchase ROAS | website purchases conversion value / amount spent (https://www.facebook.com/business/help/1283504535023899) | `website_purchase_roas`. Also `mobile_app_purchase_roas`. | recompute |
| Video plays, 25/50/75/95/100%, avg watch time, 30-sec views | | `video_play_actions`, `video_p25…p100_watched_actions`, `video_30_sec_watched_actions`, `video_avg_time_watched_actions` | counts yes; avg time is **not** additive (it is weighted by plays). Store total watch time via `video_time_watched_actions` **[field present in v27 list]**. |
| ThruPlays / Cost per ThruPlay | Played to completion or at least 15 s (https://www.facebook.com/business/help/2051461368219124) | `cost_per_thruplay` is present (marked "in development"). **`video_thruplay_watched_actions` is NOT in the v27 ad-account insights field list I parsed [AMBIGUOUS]**: older docs list it, and no deprecation notice was found. Test it against the live API, or use `actions[video_view]` + `cost_per_thruplay`. | |
| Quality / engagement / conversion rate ranking | | `quality_ranking` etc. are **not** in the v27 ad-account field list. They may exist only at ad level **[UNVERIFIED]**. The ad-level page is JS-rendered and could not be fetched. | not additive (ad-level labels) |

**Action types:** conversion cards are dynamic, keyed by `action_type`. The current repo picks from `omni_purchase`, `purchase`, `offsite_conversion.fb_pixel_purchase` and does the same for lead. These are overlapping views of the same events, so take one, never the sum. Custom conversions are listed with `GET /act_{id}/customconversions` (CustomConversion nodes with name, `custom_event_type`, `event_source_id`). Their action_type in insights is `offsite_conversion.custom.<id>` **[UNVERIFIED in the docs I fetched]**.

For the dynamic "Conversions" list, union two sources:
1. The account's custom conversions.
2. Every `action_type` that appeared in `actions` over the last N days.

Group them by standard event (Purchase, Lead, CompleteRegistration, AddToCart, …), mirroring Google's per-action and per-category pattern.

### 2.3 Attribution, report time, breakdown limits

- **`action_attribution_windows` values:** 1d_view, 7d_view, 28d_view, 1d_click, 7d_click, 28d_click, 1d_ev, dda, default, …
  - The API's `default` means `["7d_click","1d_view"]` (ad-account insights reference).
  - The help center's default for Results is "7-day click, 1-day view and **1-day engagement**" (611432918970668). Engage-through means non-link clicks, or a video played for 5 s, within 1 day (https://www.facebook.com/business/help/460276478298895) **[AMBIGUOUS: API default vs UI default]**.
- **Matching Ads Manager:** the reference says "set `use_unified_attribution_setting` to `true` to get the same behavior as in the Ads Manager".
  - The best-practices page says that since 10 Jun 2025 the API ignores `use_unified_attribution_setting` and `action_report_time` and mimics Ads Manager. Values use ad-set-level attribution settings, and actions use `action_report_time=mixed`: on-Meta actions on impression time, off-Meta actions (e.g. web purchases) on **conversion time** (https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices).
  - Still send `use_unified_attribution_setting=true` (harmless), plus the `attribution_setting` field for display.
- **Mixed attribution settings:** "Metrics will not be available … when there is an attempted aggregation across multiple attribution settings" (https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/breakdowns). An account- or campaign-level row can therefore lack action metrics when ad sets use different settings. Aggregate in our DB from **ad-set or ad-level rows** instead.
- **Breakdowns:**
  - `region`, `dma` and hourly breakdowns drop off-Meta action metrics.
  - `action_device`, `action_destination`, `product_id` and others strip the breakdown value from off-Meta web metrics.
  - `impression_device` cannot be used alone.
  - Some fields (newsfeed_*, app_store_clicks) are disallowed with breakdowns.
  - `action_breakdowns` defaults to `["action_type"]` and requires the `actions` field.
- **Reach limits:** since 10 Jun 2025, `reach`, `frequency` and `cpp` are omitted for queries with breakdowns and start dates more than 13 months old. The exception is async jobs, limited to 10 per ad account per day (best-practices page).
- **Retention:** `date_preset=maximum` returns at most **37 months**.
- **Async jobs:**
  1. POST to `/insights`, which returns `report_run_id` (expires after 30 days).
  2. Poll `async_status` / `async_percent_completion`.
  3. GET `/{report_run_id}/insights`. A job can take up to an hour.
- **Rate limits** (https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting):
  - Ad-account score: read = 1 point, write = 3. Limited tier max is 60 points (decay 300 s, block 300 s). Full tier max is 9000 (block 60 s).
  - Insights also has app-level load limits. Watch `x-fb-ads-insights-throttle` (`app_id_util_pct`, `acc_id_util_pct`) and `x-ad-account-usage`. Errors are 4/1504022 and 17/2446079.
  - Tiers were renamed: Standard became "Limited", Advanced became "Full". Full needs 500 calls in 15 days.
- **Freshness:** "Insights refresh every 15 minutes and do not change after 28 days of being reported." Data is reported in the ad account's time zone. **Re-sync a rolling window of the last 28 days.**

---

## 3. Storage design (minimal, reproduces platform numbers)

### 3.1 Extend `MetricDaily`: additive counters per (level, entity, date)

| Column | Google source | Meta source |
|---|---|---|
| impressions, clicks, spend | existing | existing (`clicks` = Clicks (all)) |
| interactions | `metrics.interactions` | — |
| clickCost | `average_cpc × clicks` (micros) | — (use spend) |
| conversions (primary), conversionValue | `metrics.conversions`, `conversions_value` | keep the *selected result/purchase type* as a convenience. The real source is the actions table (3.2). |
| allConversions, allConversionValue, viewThroughConversions | `all_conversions`, `all_conversions_value`, `view_through_conversions` | — |
| conversionsByConvDate, conversionValueByConvDate | `*_by_conversion_date` | — (Meta already reports conversion time for off-Meta actions) |
| convRateDenominator | derived: `conversions / conversions_from_interactions_rate` when rate > 0 **(approximation)** | — |
| topImpressions, absTopImpressions | `top_impression_percentage × impressions`, `absolute_top_impression_percentage × impressions` | — |
| phoneCalls, phoneImpressions | `phone_calls`, `phone_impressions` | — |
| linkClicks, outboundClicks, landingPageViews | — | `inline_link_clicks`, `outbound_clicks[outbound_click]`, `actions[landing_page_view]` |
| videoViews, videoP25..P100, videoPlays, videoTimeWatched | `video_trueview_views` | `video_play_actions`, `video_p*_watched_actions`, `video_time_watched_actions` |
| results, resultType | — | `results` + `optimization_goal` (ad-set level) |
| reach (daily, display only) | — | `reach` |

Display Decimal columns must use more than 2 dp for conversions (fractional) and keep micros precision for cost.

### 3.2 New table `MetricConversionDaily(level, entityId, date, platform, actionKey, category, count, value, allCount, allValue)`

- **Google:** `actionKey` = conversion action id and `category` = ConversionActionCategory, from the per-action query in 1.4.
- **Meta:** `actionKey` = action_type, from `actions` / `action_values`.

Sync the Google action list into a `ConversionAction(adAccountId, externalId, name, category, status, primary, includeInConversions, origin)` table. For Meta, sync custom conversions into the same table.

### 3.3 Non-additive metrics: never sum, fetch per range

Fetch these **live for the exact selected range** (no `segments.date`, or Meta `time_increment=all_days`), then cache by (account, level, range). Each is about 1 query.

**Google:**
- **Impression share and its variants:** search IS, content IS, top IS, abs. top IS, lost IS, click share, exact match IS. The denominator is hidden and values are clamped at 0.0999 / 0.9001. An impression-weighted daily average (Σ(IS_d × impr_d) / Σimpr_d) is only an approximation and can be shown as "≈".
- **Cost / conv. and Conv. rate:** they exclude non-trackable clicks. Recomputing them from stored counters can deviate.

**Meta:**
- reach, frequency, cpp
- all `unique_*` metrics
- `video_avg_time_watched_actions` (or recompute from total time ÷ plays)
- Results mixed across goals

### 3.4 Metrics you cannot reproduce exactly from stored daily data

- **Google IS family:** must be fetched per range.
- **Google Cost/conv and Conv. rate** when non-trackable clicks exist: fetch per range for an exact match.
- **Google Avg. CPC** for non-CPC campaigns: exact only if the clickCost counter is stored.
- **Meta reach, frequency, CPP and unique metrics:** fetch per range.
- **Meta account- or campaign-level action metrics when ad sets use mixed attribution settings:** the platform itself shows none.
- **Anything inside the restatement window:** Google is updated by click date for up to the action's lookback window (≤90 d). Meta stops changing after 28 days. Stored numbers match the platform only after a re-sync.

---

## 4. Recommended default card sets (in the platform's own order)

- **Google Ads:**
  - Overview "Recommended" set from the owner's screenshot: Clicks, Impressions, Avg. CPC, Cost.
  - Performance defaults per help 2454071: Clicks, Impressions, CTR, Avg. CPC, Avg. CPM, Cost, Interactions.
  - Suggested defaults for a lead-gen tenant: Clicks, Impressions, Avg. CPC, Cost, Conversions, Cost / conv., Conv. rate. For e-commerce, add Conv. value and Conv. value / cost.
- **Meta:**
  - The Performance preset's exact defaults are not documented **[UNVERIFIED]**. The help page names Results, Reach, Frequency and Impressions as Performance columns.
  - Suggested order mirroring Ads Manager's Performance view: Results, Reach, Frequency, Impressions, Cost per result, Amount spent, then Link clicks, CTR (link), CPC (link), CPM. For sales accounts add Purchases, Purchase conversion value, Purchase ROAS.

## 5. Gaps / pages that could not be fetched
- The Meta ad-level insights reference (`reference/adgroup/insights`) is JS-rendered, so no markdown was available. The ad-account insights markdown was used instead.
- Meta help pages for CPC (cost per link click) and CPM could not be confirmed directly: one ID redirected to an unrelated page.
- No official Google page defines an "Actual ROAS" column, and no official Meta page lists the default Performance preset's columns.
