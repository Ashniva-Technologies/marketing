# Per-platform metric catalogs: every platform except Google Ads and Meta

Research date: Dec 2026. Sources are official docs only. Every claim that isn't obvious has a URL. Where a page could not be fetched, the section says so, and anything marked **UNVERIFIED** has to be checked with a live API call before it goes into a registry.

## 0. What the repo has today

- **Platform list:** `packages/shared/src/platforms.ts` defines `PLATFORMS`, and it matches `enum Platform` in `packages/db/prisma/schema.prisma`. The list is META, GOOGLE, TIKTOK, LINKEDIN, MICROSOFT, SNAPCHAT, PINTEREST, AMAZON, X, APPLE, SPOTIFY, CRITEO, TABOOLA, OUTBRAIN, TRADEDESK, YAHOO, SHOPIFY, SWIGGY, ZEPTO, NAUKRI, REDDIT, QUORA.
- **Hidden platforms:** `HIDDEN_PLATFORMS` hides TIKTOK, SWIGGY, ZEPTO and NAUKRI. TikTok's connector is still implemented. Swiggy, Zepto and Naukri are `coming_soon` and have no connector folder.
- **Stored metrics:** every connector maps into the fixed `ExternalMetricRow` in `packages/connectors/src/types.ts`. It is stored in `MetricDaily` (`metrics_daily`) with these columns: `impressions, clicks, spend, conversions, conversionValue, videoViews, reach?`. Only Meta fills `reach`.
- **What a platform catalog needs:** today nothing beyond these 6 metrics is fetched or stored. A per-platform catalog therefore needs two things:
  - a wider store, either a JSONB `extra` column or a key/value metrics table;
  - wider fetches in each connector.

### Current state of each connector (`packages/connectors/src/<p>/index.ts`)

| Platform | `fetchMetrics` | Levels | Fields pulled today | Notes |
|---|---|---|---|---|
| LINKEDIN | live | AD_GROUP (= LinkedIn campaign), CAMPAIGN (rolled up from campaign groups), AD (creative) | impressions, clicks, costInLocalCurrency, externalWebsiteConversions, conversionValueInLocalCurrency, videoViews | Uses `q=analytics`. The API allows up to 20 fields, so 14 more fit in the same call. |
| MICROSOFT | live | campaign, ad group, ad | Impressions, Clicks, Spend, Conversions, Revenue | Async report (submit, poll, download). `videoViews` is always 0. |
| TIKTOK (hidden) | live | campaign, ad group, ad | spend, impressions, clicks, conversion, complete_payment_roas, video_play_actions | `conversionValue` is computed as `roas × spend`. |
| SNAPCHAT | live | campaign, adsquad, ad | impressions, swipes (stored as clicks), spend, conversion_purchases, conversion_purchases_value, video_views | Spend and value are in micros. |
| PINTEREST | live | campaign, ad group, ad | SPEND_IN_MICRO_DOLLAR, IMPRESSION_1, CLICKTHROUGH_1, TOTAL_CONVERSIONS, TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR, VIDEO_3SEC_VIEWS_2 | **Bug:** `_2` is *earned* views. Use `_1` (paid) or `TOTAL_VIDEO_3SEC_VIEWS`. |
| X | live | **campaign only** | impressions, clicks, billed_charge_local_micro, video_total_views | **Conversions are hard-coded to 0** because the WEB_CONVERSION group is never requested. |
| APPLE | live | **campaign only** | impressions, taps, localSpend, totalInstalls (stored as conversions) | **The API it calls (v5) is retired on 26 Jan 2027.** See §9. |
| TABOOLA | live | **campaign only** | impressions, clicks, spent, cpa_actions_num, conversions_value | **Mismatch:** `impressions` is "Served Ads". The UI's "Impressions" is `visible_impressions`. |
| OUTBRAIN | live | **campaign only** | impressions, clicks, spend, conversions, sumValue | **Mismatch:** `conversions` and `sumValue` count **click-through only**. The UI's total is `totalConversions` / `totalSumValue`. |
| REDDIT | live | campaign, ad group, ad | IMPRESSIONS, CLICKS, SPEND, KEY_CONVERSION_TOTAL_COUNT, CONVERSION_PURCHASE_TOTAL_VALUE, VIDEO_STARTED | Spend is in micros and value is in cents. |
| QUORA | live, read-only | campaign, ad set, ad | spend, impressions, clicks, conversions | The API is for approved partners only and has no conversion value. It makes one call per day per level. |
| AMAZON | **STUB: returns `[]`** | none | none | The code comment says the reporting API is async and polling was never built. |
| SPOTIFY | **STUB: returns `[]`** | none | none | |
| CRITEO | **STUB: returns `[]`** | none | none | |
| TRADEDESK | **STUB: returns `[]`** | none | none | |
| YAHOO | **STUB: returns `[]`** | none | none | |
| SHOPIFY | **STUB: returns `[]`** | none | none | Shopify is a store, not an ad platform. Its orders are synced separately (`shopify/orders.ts`). |

- **Demo data:** the DEMO connector (`demo/`) generates fake metrics for any platform. Demo accounts on the stub platforms do show numbers, but they are simulated.

### Rules for the registry that apply to every platform

- Store only **additive** counts per day: impressions, clicks, spend, conversions, value, video counts, engagements, leads.
- Compute every **ratio** (CTR, CPC, CPM, CPA, ROAS, rates) from summed counts at query time. Never average or sum a platform's own ratio across days or entities.
- **Unique metrics** (reach, frequency, uniques, listeners, approximateMemberReach) cannot be summed across days or entities. Fetch them in a separate whole-range call (TOTAL / ALL / LIFETIME granularity) for exactly the range shown, then cache them by range.

---

## 1. LinkedIn Ads (Campaign Manager + Marketing API `adAnalytics`)

### UI

The Columns dropdown has these column sets: Performance (Spend, Impressions, Clicks, Avg CTR), Delivery (Reach, Avg frequency), Engagement, Conversions & leads, Top conversions, Sponsored Messaging (Sends, Opens, Open rate), Video, Budget & bid, Talent leads, Job applicants, Lead funnel (Qualified leads, Cost per qualified lead), MRC, Pipeline, Attribution model, Event. The default set is not documented. https://www.linkedin.com/help/lms/answer/95189

The Conversions & leads set (https://www.linkedin.com/help/lms/answer/a420212):
- **Conversions:** Conversions, Click conversions, View conversions.
- **Conversion rate** = conversions ÷ clicks.
- **Cost per conversion** = spend ÷ conversions.
- **Total conversion value**, and **ROAS** = value ÷ spend.
- **Leads** and **Lead form opens**.
- **Lead form completion rate** = submissions ÷ opens.
- **Cost per lead** = spend ÷ leads.
- **Leads (Work email)** and **Event registrations**.

### API

Docs: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting and the ads-reporting-schema page.

- **Fields and pivots:** `fields` is required (otherwise you get only impressions and clicks), with a maximum of **20 metrics per request**. `q=analytics` takes 1 pivot; `q=statistics` takes up to 3.
- **Granularity:** ALL, DAILY, MONTHLY or YEARLY.
- **Response limits:** no pagination, at most 15,000 elements per response, and a throttle of 45M metric values per 5 minutes.
- **History:** daily data is available for 6 months.
- **Reach:** `approximateMemberReach` is non-additive. It works only for ranges of **92 days or less** and only with non-member pivots. Request it with `timeGranularity=ALL`. LinkedIn warns that daily sums can differ from totals.
- **CRM revenue ROAS** uses a separate finder, `q=attributedRevenueMetrics`. It needs a connected CRM, works at account, campaign group and campaign level, and covers 30 to 366 days.

### Metrics unique to LinkedIn (all additive counts unless noted)

- **Leads:** `oneClickLeads`, `oneClickLeadFormOpens`, `qualifiedLeads`, `validWorkEmailLeads`. `costPerQualifiedLead` is a ratio. The completion rate (leads ÷ form opens) and cost per lead (spend ÷ leads) are derived.
- **Engagement:** `totalEngagements`, `likes`, `comments`, `shares`, `follows`, `reactions`, `otherEngagements`. Engagement rate (totalEngagements ÷ impressions) is derived.
- **Video:** `videoViews` (at least 2 seconds, 50% in view), `videoStarts`, `videoFirstQuartileCompletions`, `videoMidpointCompletions`, `videoThirdQuartileCompletions`, `videoCompletions`, `videoWatchTime`.
- **Message ads:** `sends`, `opens`, `actionClicks`.
- **Click vs view conversions:** `externalWebsitePostClickConversions` and `externalWebsitePostViewConversions`.
- **Earned activity:** the `viral*` fields (earned, not counted in `impressions`).
- **Other clicks:** `landingPageClicks`.

### Effort

Low. Add up to 14 more fields to the existing call, and add one ALL-granularity reach call.

## 2. Microsoft Advertising (UI + Reporting API v13)

### UI

Columns > Modify columns opens categorised columns with saved sets and custom columns. **The help pages for category names and default columns could not be fetched**, so the UI labels below are UNVERIFIED: Impr., Clicks, CTR, Avg. CPC, Avg. CPM, Spend, Conv., Conv. rate, Cost/conv., Revenue, ROAS, All conv., All revenue, View-through conv., Impr. share, Top impr. share, Abs. top impr. share, Top impr. rate, Abs. top impr. rate, Quality score. Impression-share definitions: https://help.ads.microsoft.com/apex/index/3/en/56677

### API

- **Reports are async.** Each request carries a `Columns` enum list. https://learn.microsoft.com/en-us/advertising/guides/reports?view=bingads-13
- **Impression-share conflicts:** impression-share columns cannot be in the same request as BidMatchType, DeviceOS, Goal, GoalType, TopVsOther or the Budget* attributes. Impression share fails at Hourly (error 2053). Without `TimePeriod` the report comes back as Summary.
- **Column reference:** https://learn.microsoft.com/en-us/advertising/reporting-service/campaignperformancereportcolumn?view=bingads-13

| Family | Fields | Notes |
|---|---|---|
| Additive | `Impressions, Clicks, Spend, Conversions, ConversionsQualified, Revenue, AllConversions, AllRevenue, AllConversionsQualified, ViewThroughConversionsQualified, ViewThroughRevenue, VideoViews, CompletedVideoViews, TotalWatchTimeInMS, Assists, NewCustomerConversions` | |
| Ratios | `Ctr, AverageCpc, AverageCpm, ConversionRate, CostPerConversion, ReturnOnAdSpend` (Revenue ÷ Spend), `AllReturnOnAdSpend, VideoCompletionRate, AverageCPV` | Plain Revenue and ROAS exclude goals marked ExcludeFromBidding; the `All*` versions include them. |
| Impression share | `ImpressionSharePercent, ImpressionLostToBudgetPercent, ImpressionLostToRankAggPercent, TopImpressionSharePercent, AbsoluteTopImpressionSharePercent` (plus the lost-to-budget and lost-to-rank variants), `ClickSharePercent, ExactMatchImpressionSharePercent, AudienceImpressionSharePercent` | Non-additive estimates, available 14–18 hours after the day ends. |
| Position | `TopImpressionRatePercent, AbsoluteTopImpressionRatePercent` | `AveragePosition` has returned 0 since March 2021. |
| Quality score | `QualityScore` (1–10), `ExpectedCtr, AdRelevance, LandingPageExperience`, `Historical*` | Shows the current value on every day, so use `Historical*` for daily data. Never sum it. Keyword or ad-group level. |

### Effort

Low for additive columns: add them to `base`. Impression share needs its own report request, without the conflicting attributes.

## 3. Snapchat Ads

### UI

Manage Ads > Columns > Customize Columns, with up to 10 presets. Labels: Paid Impressions, Swipe Ups, Swipe Up Rate, eCPSU, Paid Reach, Paid Frequency (paid impressions ÷ paid reach). Reach and frequency only appear for ranges of 1–370 days or Lifetime.
- https://businesshelp.snapchat.com/s/article/metrics
- https://businesshelp.snapchat.com/s/article/column-presets
- **The help pages showed a CSS error page.** These labels come from official-page search snippets.

### API

Docs: https://developers.snap.com/api/marketing-api/Ads-API/measurement

- **Fields and errors:** fields are comma-separated with no fixed cap. An oversized response fails with error E9001.
- **Granularity limits:** DAY needs a range of **31 days or less**; HOUR needs 7 days or less. Dimension and pivot breakdowns work only at LIFETIME.
- **Units and attribution:** money is in micros. Attribution windows are swipe 1/7/28 days (default 28) and view none to 7 days (default 1 day).

Fields:
- **Additive:** `impressions, swipes, spend, video_views` (at least 2 seconds), `video_views_time_based, video_views_15s, quartile_1/2/3, view_completion, screen_time_millis, story_opens, story_completes, shares, saves, native_leads, paid_impressions, earned_impressions`.
- **Conversions:** `conversion_<event>` and `conversion_<event>_value` for purchases, sign_ups, add_cart, page_views and others, plus `custom_event_1..5`. There are swipe, view and SKAN variants.
- **Ratios:** `swipe_up_percent, avg_screen_time_millis, conversion_rate`. **There is no eCPM or eCPSU field.** Compute them.
- **Uniques (non-additive):** `uniques, frequency, total_reach, earned_reach`. They are not available at creative level. Request them at TOTAL or LIFETIME.

### Effort

Low. Add the fields, chunk DAY calls to 31 days, and add a TOTAL call for reach.

## 4. Pinterest Ads (API v5)

### UI

Default columns: Spend, Impressions, Pin clicks, Outbound clicks, Cost per result, CTR (Pin clicks ÷ impressions). A table can have up to 10 custom formula columns. Data goes back 25 months. https://help.pinterest.com/en/business/article/reporting-dashboard-overview

From https://help.pinterest.com/en/business/article/pinterest-analytics:
- **Engagements** = saves + Pin clicks + outbound clicks + carousel swipes + collections clicks.
- **Engagement rate** = engagements ÷ impressions.
- **Video view** = at least 2 seconds at 50% in view.

### API

**developers.pinterest.com pages returned 404 or an empty page.** The facts below come from Pinterest's official OpenAPI spec: https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml

- **Sync analytics:** `columns` is a required enum list, with up to 250 ids per call. The start date and the range must each be **90 days or less**.
- **Async `/reports`:** goes back up to 914 days, with a range of up to 186 days.
- **Paid vs earned suffixes:** `_1` = paid, `_2` = earned (not billed), `TOTAL_` = both.

| Family | Fields |
|---|---|
| Delivery | `IMPRESSION_1/_2, TOTAL_IMPRESSION, PAID_IMPRESSION` |
| Clicks | `CLICKTHROUGH_1/_2` (Pin clicks), `TOTAL_CLICKTHROUGH`, `OUTBOUND_CLICK_1/_2` |
| Engagement | `REPIN_1/_2` (saves), `TOTAL_ENGAGEMENT, ENGAGEMENT_1/_2` |
| Sessions | `TOTAL_WEB_SESSIONS, WEB_SESSIONS_1/_2` |
| Video | `VIDEO_3SEC_VIEWS_1/_2, VIDEO_MRC_VIEWS_1/_2, TOTAL_VIDEO_P25_COMBINED`, P50, P75, P95, `TOTAL_VIDEO_P100_COMPLETE, TOTAL_VIDEO_AVG_WATCHTIME_IN_SECOND` |
| Conversions | `TOTAL_CONVERSIONS, TOTAL_CHECKOUT, TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR, TOTAL_LEAD, LEADS, COST_PER_LEAD`, plus click, view, engagement and web splits per event |
| Ratios | `CTR, ECTR, OUTBOUND_CTR_1, CPC_IN_MICRO_DOLLAR, ECPC_*, CPM_IN_MICRO_DOLLAR, ECPM_*, ENGAGEMENT_RATE, CHECKOUT_ROAS, WEB_CHECKOUT_ROAS, COST_PER_CONVERSION_IN_DOLLAR` |
| Uniques | `TOTAL_IMPRESSION_USER` (reach), `TOTAL_IMPRESSION_FREQUENCY` (TOTAL granularity) |

There is no plain closeup column in the sync enum; the only one is `SHOWCASE_SUBPAGE_CLOSEUP`.

### Effort

Low. Append to `columns`.

## 5. TikTok Ads (hidden in the app)

### UI

Campaigns > Custom Columns, grouped as Performance, Settings and Conversions (with an App subsection). Newer accounts have "Recommended" columns. Video columns include 2-second views, 6-second views, 25/50/75/100% views and average watch time.
- https://ads.tiktok.com/resources/help/article/about-custom-metrics
- https://ads.tiktok.com/help/article/about-recommended-metrics-in-the-campaign-list
- **TikTok pages timed out.** These facts come from official-page search snippets.

### API

Uses `/report/integrated/get` with report type BASIC. Metric list: https://business-api.tiktok.com/portal/docs/basic-reports-supported-metrics/v1.3

- **Core:** `spend, impressions, clicks, ctr, cpc, cpm, reach, cost_per_1000_reached, frequency`.
- **Results and conversions:** `conversion, cost_per_conversion, conversion_rate, result, cost_per_result, complete_payment_roas`.
- **Video:** `video_play_actions, video_watched_2s, video_watched_6s, video_views_p25/p50/p75/p100, average_video_play`, and the focused views `engaged_view, paid_engaged_view, engaged_view_15s`.
- **Engagement:** `follows, profile_visits`. `engagements, likes, comments, shares` are UNVERIFIED.
- **Range limits:** with `stat_time_day`, a request covers at most **30 days**; without it, up to 365 days. https://business-api.tiktok.com/portal/docs/basic-reports/v1.3
- **Reach and frequency:** non-additive. Request them without a day dimension.

### Effort

Low. Add the metric names. The connector also needs 30-day chunking, which it may not be doing today.

## 6. X Ads (Ads API, `GET stats/accounts/:id`)

Docs: https://docs.x.com/x-ads-api/analytics.md

### UI

The dashboard shows impressions, results, engagement rate and cost per result. Custom metric sets can be saved. **X's help pages returned 403**, so the preset names are UNVERIFIED.

### Metric groups

| Group | Fields | Notes |
|---|---|---|
| ENGAGEMENT | `impressions, engagements, clicks, retweets, replies, likes, follows, url_clicks, app_clicks, card_engagements, qualified_impressions, carousel_swipes` | |
| BILLING | `billed_engagements, billed_charge_local_micro` | |
| VIDEO | `video_total_views` (100% in view for 3 seconds, or click to play), `video_views_25/50/75/100, video_content_starts, video_cta_clicks, video_6s_views, video_15s_views` | |
| WEB_CONVERSION | `conversion_purchases, conversion_sign_ups, conversion_site_visits, conversion_downloads, conversion_custom`, and others | Values are **objects** (sub-keys include post_view, post_engagement and, likely, sale_amount: UNVERIFIED). |
| MOBILE_CONVERSION | mobile conversion fields | Needs a MACT-enabled account and its own request. |

### Limits

- **Sync calls:** 20 entity ids, 7 days or less, one placement per call, 250 requests per 15 minutes.
- **Async jobs:** up to 90 days.
- **Data settling:** spend is an estimate for up to 3 days.
- **Reach:** separate endpoint `stats/accounts/:id/reach/campaigns`. It returns `total_audience_reach` and `average_frequency`, with 20 ids and 7 days or less per call.

### Effort

Medium.
- Add WEB_CONVERSION and parse its object values; that fixes the current zero conversions.
- Get line-item and promoted-tweet levels by changing `entity`.
- Add a call to the reach endpoint.

## 7. Apple Ads (formerly Search Ads)

### UI

https://ads.apple.com/app-store/help/reporting/0023-reporting-options-and-definitions

- **Cost:** Spend, Avg CPT, Avg CPM, Avg CPA (Tap-Through), Avg CPA (Total), Avg Daily Spend.
- **Delivery:** Impressions, Taps, TTR = taps ÷ impressions.
- **Conversion rate:** CR (Tap-Through) = tap installs ÷ taps; CR (Total) = all installs ÷ taps.
- **Installs:** Installs, New Downloads and Redownloads, each split Tap-Through / View-Through / Total.
- **Pre-orders Placed.**
- **Search-term reports only:** Impression Share, Rank, Search Popularity.
- **Attribution:** 30-day tap, 1-day view.
- **No reach, revenue or ROAS.**
- LAT on/off is no longer documented.

### API (v5 `SpendRow`)

https://developer.apple.com/tutorials/data/documentation/apple_ads/spendrow.json

- **Fields:** `impressions, taps, ttr, avgCPT, avgCPM, localSpend, tapInstalls, tapNewDownloads, tapRedownloads, tapInstallRate, tapInstallCPI, viewInstalls, viewNewDownloads, viewRedownloads, totalInstalls, totalNewDownloads, totalRedownloads, totalInstallRate, totalAvgCPI`, plus pre-order fields.
- **Granularity limits:** DAILY covers 90 days or less, starting no more than 90 days ago. WEEKLY and MONTHLY are for longer history.
- **Levels:** campaign, ad group, keyword, search term and ad each have their own endpoint.

### Deprecation warning

**Campaign Management API v5 is retired on 26 Jan 2027.** The replacement is the Apple Ads Platform API, with the same auth. In it, `avgCPT` becomes `cpt` and `avgCPM` becomes `cpm`, and rows come back as `totalMetrics` + `granularMetrics[]`.
- https://developer.apple.com/documentation/apple_ads/apple-search-ads-campaign-management-api-5
- https://developer.apple.com/documentation/apple-ads-platform-api/appsadreportrow.md

### Effort

Very low for extra fields, because they are already in the response. Migrating to the Platform API is mandatory within about a month.

## 8. Reddit Ads (API v3 `POST /ad_accounts/{id}/reports`)

### UI

https://business.reddithelp.com/articles/Knowledge/the-dashboard

- **General performance:** Impressions, Clicks, Amount spent, Total results, Cost per result, eCPM, CTR, CPC.
- **Conversions (per event):** Clicks, Views, Engaged click, eCPA, Total value, Average value, ROAS. Modeled conversions can be included.
- **Video:** Views, Plays, Watches by duration, CPV.
- **App:** Installs, eCPI.
- **Custom formula columns:** https://business.reddithelp.com/s/article/Custom-Columns
- **Presets:** Recommended, Saved, By objective.

### API

**ads-api.reddit.com could not be fetched.** The fields in the connector are known to work. Fields that are likely by the same naming pattern but UNVERIFIED: `REACH, FREQUENCY, CTR, CPC, ECPM, VIDEO_WATCHED_25/50/75/95/100_PERCENT, VIDEO_WATCHED_3_SECONDS, UPVOTES, DOWNVOTES, COMMENTS, CONVERSION_<EVENT>_CLICKS/_VIEWS/_TOTAL_VALUE/_ECPA, CONVERSION_ROAS`.

### Effort

Low. Add to `fields`, but test each new enum against a live account first.

## 9. Quora Ads

### UI

A metrics button above the table opens the column picker.
- **Core:** Impressions, Clicks, CTR, CPC, Spend.
- **Conversions:** Conversions by type and attribution (28-day click / 1-day view). CPA = spend ÷ conversions.
- **Video:** view rate, cost per view, quartiles, completed views.
- **Lead gen:** Leads, cost per lead, form completion rate.
- **Auction insights:** impression share at ad-set level.
- **Not available:** reach, frequency, conversion value, ROAS.
- Sources: https://quoraadsupport.zendesk.com/hc/en-us/articles/360029412031-Customizing-your-Reporting-View, https://quoraadsupport.zendesk.com/hc/en-us/articles/360029101892-Conversion-Metrics, https://quoraadsupport.zendesk.com/hc/en-us/articles/360046709431-Lead-Gen-Form-Metrics
- The support site returned 403, so these come from search snippets.

### API

Partner-only, with no public reference. The connector's four fields are the only confirmed ones.

## 10. Criteo (Marketing Solutions API, `POST /statistics/report`)

### UI

https://help.criteo.com/kb/guide/en/full-list-of-available-metrics-2K8fTdtDS7/Steps/775874,2417518

| Group | Metrics |
|---|---|
| Delivery | Displays, Viewed / Unviewed / Untracked displays, Win rate, Exposed users, Audience, Reach |
| Traffic | Clicks, CTR, Visits, Qualified visits, CPV, Bounce rate |
| Cost | Cost, CPM, eCPM |
| Sales | Sales, Revenue, Average cart, CVR, CPO, COS (cost ÷ revenue), ROAS (revenue ÷ cost), Assisted sales |

Event metrics and app/store metrics are also available. Frequency and video are not. Default columns are not documented.

### API

https://developers.criteo.com/marketing-solutions/docs/campaign-statistics.md

- **Request:** one sync POST with `currency, startDate, endDate, format, dimensions, metrics`. It returns at most 100k rows; Criteo recommends fewer than 40 metrics.
- **Dimensions:** Advertiser, Campaign, Adset, **AdId**, Day, Hour, and others.
- **Metric names:** `Displays, ViewableDisplays, Clicks, AdvertiserCost, Visits, QualifiedVisits, ClickThroughRate, Cpc, ECpm, ExposedUsers, Reach`.
- **Attribution suffixes:** Sales, RevenueGenerated, ConversionRate, ECos, CostPerOrder and Roas each take one of these suffixes: `ClientAttribution`, `Pc30d`, `Pc7d`, `Pc1d`, `Pv24h`, `Pc30dPv24h`, and an `All…` (cross-device) form of each.
- **Rate format:** rates come back as decimals from 0 to 1.

### Effort

Low to medium, since the connector is a stub today. It is one POST, but the product has to choose an attribution suffix.

## 11. Taboola (Realize UI / Backstage API)

### UI

https://realize.com/help/en/articles/3878125-understanding-campaign-data

- **Columns:** Served Ads, Impressions (viewable), CTR, Clicks, Actual CPC, CPM, Conversion Rate, Conversions, CPA, Spent.
- **Video:** CPCV, Completed Views.
- **Attribution:** 30-day click, 24-hour view, credited to the click date.

### API

https://developers.taboola.com/backstage-api/docs/campaign-summary-standard-columns

- **Counts:** `impressions` (served), `visible_impressions` (= UI Impressions), `clicks`, `spent`.
- **View-based ratios:** `vctr` (= UI CTR), `vcpm`, `cpc`.
- **Conversions:** `cpa_actions_num` (click + view), with `_from_clicks` and `_from_views` splits.
- **Conversion ratios:** `cpa`, `cpa_conversion_rate`, `conversions_value`, `roas`, each with click and view variants.
- **Per-rule columns:** `include_multi_conversions=true` adds one column per conversion rule.

Levels and limits:
- **Ad level:** `top-campaign-content/item_breakdown` returns the top 1,000 items with **no date split**.
- **Data settling:** clicks settle after 48 hours and conversions after 30 days.
- **Video:** needs a separate video account and report.

### Effort

Fields are trivial to add because they are already in the response. Switch to `visible_impressions`. Daily ad-level data is hard.

## 12. Outbrain (Amplify API)

Docs: https://developer.outbrain.com/docs/amplify/api/performance-reporting/ (the old Apiary site returned 403).

### UI

- **Columns:** chosen from a Columns menu.
- **Conversion columns:** labelled (Click), (View) or (View & Click).
- **Date basis:** the UI counts by click/view date by default, the API by conversion date (`conversionsByClickDate`).

### API

`/campaigns/periodic` (daily, `limit` up to 500 per campaign; the connector already sends 500).

| Field | Meaning |
|---|---|
| `impressions`, `viewableImpressions` | Impressions; viewable needs a flag |
| `clicks`, `ctr`, `spend`, `ecpc`, `cpm` | Traffic and cost |
| `totalConversions` | All conversions |
| `conversions` | Click conversions only |
| `viewConversions` | View conversions |
| `totalSumValue`, `sumValue`, `viewSumValue` | Conversion value: all / click / view |
| `totalCpa`, `cpa` | Cost per conversion: all / click |
| `totalRoas`, `roas` | ROAS: all / click |
| `conversionMetrics[]` | Per pixel |

- **Video fields:** `includeVideoStats` adds `videoPlays` and the quartile and completion fields.
- **Ad level:** `/campaigns/{id}/periodicContent`, one call per campaign.
- **Limits:** 30 requests per minute, 3 years of history.

### Effort

Low. Switch to the total fields. Ad-level data is moderate.

## 13. Amazon Ads (Reporting API v3, async)

Docs: https://d3a0d0y2hgofx6.cloudfront.net/en-us/guides/reporting/v3/get-started.md. This is the backing host of advertising.amazon.com/API/docs, which only renders with JavaScript.

### UI

- **Columns:** Impressions, Clicks, CTR, Spend, CPC, Orders, Sales, ACOS, ROAS.
- **ACOS** = spend ÷ attributed sales × 100; **ROAS** = sales ÷ spend. https://advertising.amazon.com/library/guides/acos-advertising-cost-of-sales

### Flow

1. `POST /reporting/reports`.
2. Poll `GET /reporting/reports/{id}`. A report can take up to 3 hours.
3. Download the gzip JSON.

### Report types (each request covers at most 31 days)

| Report type | Retention |
|---|---|
| `spCampaigns` | 95 days |
| `sbCampaigns` | 60 days |
| `sdCampaigns` | 65 days |

Source: https://d3a0d0y2hgofx6.cloudfront.net/en-us/guides/reporting/v3/report-types/campaign.md

### Fields

- **Sponsored Products (SP):** `impressions, clicks, cost, clickThroughRate, costPerClick, purchases1d/7d/14d/30d, sales1d..30d, unitsSoldClicks*, topOfSearchImpressionShare`. `acosClicks14d` and `roasClicks14d` exist **only in `spTargeting`**.
- **Sponsored Brands / Display (SB/SD):** `purchases, sales, unitsSold` (14-day), `purchasesClicks, salesClicks, addToCart*, detailPageViews, newToBrand*, viewableImpressions, viewabilityRate`, video quartiles and `videoCompleteViews`.
- **SD only:** `cumulativeReach` and `impressionsFrequencyAverage`, both non-additive.
- **Column reference:** https://d3a0d0y2hgofx6.cloudfront.net/en-us/guides/reporting/v3/columns.md

### Effort

High: this needs an async job framework. Which attribution window the UI uses by default is unconfirmed.

## 14. Spotify Ads (Ads API v3)

### API

`GET /ads/v3/ad_accounts/{id}/aggregate_reports` (sync, paged). https://developer.spotify.com/documentation/ads-api/reference/v3.0/getAggregateReport

- **Entities:** AD, AD_SET, CAMPAIGN or ACCOUNT.
- **Granularity:** LIFETIME or DAY covers 90 days or less; HOUR only within the last 2 weeks.
- **Paging:** up to 50 ids per call.
- **Masking:** **counts from 1 to 4 come back as -5.** Treat them as null.

Fields:
- **Delivery:** `IMPRESSIONS, CLICKS, CTR, SPEND, REACH, FREQUENCY`.
- **Audio/video completion:** `COMPLETES, COMPLETION_RATE, STARTS, FIRST_QUARTILES, MIDPOINTS, THIRD_QUARTILES, SKIPS, VIDEO_VIEWS`.
- **Listening:** `STREAMS, LISTENERS, NEW_LISTENERS, INTENT_RATE`.
- **Conversions:** `LEADS, COST_PER_LEAD, ADD_TO_CART, PURCHASES, REVENUE, RETURN_ON_AD_SPEND, CUSTOMER_ACQUISITION_COST, SIGN_UPS`.
- **Deduplicated reach and frequency:** `/aggregate_reports/totals` (https://developer.spotify.com/documentation/ads-api/reference/v3.0/getAggregatedTotals).

UI definitions come from search snippets of https://adshelp.spotify.com/s/article/Reporting-Metrics-Glossary-US, because the page redirected:
- **Listeners:** unique users with 30-second or longer streams within 14 days of an ad.
- **Streams:** 30-second or longer plays.
- **Intent rate:** a legacy metric.

### Effort

Low to medium. It is sync, but the connector is a stub today.

## 15. The Trade Desk

### UI

User-defined reports (formerly MyReports) are built from templates. Columns include Impressions, Win Rate, Advertiser Cost, Advertiser CPM, Clicks, CTR, Advertiser CPC, Sampled In-view Rate, "01 - Total Conversions" and "01 - Total Conversions CPA". Data has a 1-day delay. https://open.thetradedesk.com/advertiser/docsApp/GuidesAdvertiser/reds/doc/DimensionSpecificReports

### API

There is **no ad-hoc metrics query**. https://open.thetradedesk.com/advertiser/docsApp/GuidesAdvertiser/reds/doc/ReportSchedules

1. Create a template in the UI or via GraphQL.
2. `POST /v3/myreports/reportschedule`.
3. Poll the executions.
4. Download the TSV.

- **Schedule limits:** 100 schedules per partner.
- **Docs access:** the partner portal appears login-gated. Column names for ROAS, revenue, video and reach were not confirmable from public pages.

### Effort

High.

## 16. Yahoo DSP

### API

Async: `POST …/yamplus_api/extreport/`, then poll, then download a CSV. https://help.yahooinc.com/dsp-api/docs/resources

- **Rate limits:** 20 POST per minute.
- **Data freshness:** the last 6 hours may be incomplete. https://help.yahooinc.com/dsp-api/docs/limits

Metric ids (https://help.yahooinc.com/dsp-api/docs/metrics):

| Group | Metrics (id) |
|---|---|
| Delivery and cost | Impressions 1, Clicks 2, CTR 11, Advertiser Spending 44, eCPM 45, CPC 41 |
| Conversions | Conversion 23, View-through 109, Click-through 110, CPA 43, Conversion Value 137, ROAS 138 |
| Video | Start Views 25, 25–100% completions 26–29, completion rates 62–65 |
| Viewability | Viewable Impressions 101 |
| Uniques and frequency | Unique Viewers 115, Unique People 430, Average Frequency 53 |

### Effort

High.

## 17. Shopify (not an ad platform)

- **No native ad metrics.** Impressions, clicks and spend exist only where a marketing app writes `MarketingEngagement` rows. https://shopify.dev/docs/api/admin-graphql/latest/objects/MarketingEngagement
- **What it is good for:** orders and revenue. `Order.customerJourneySummary` gives UTMs, sources and days to conversion, and `shopifyqlQuery` gives sales with last-click attribution by channel. https://shopify.dev/docs/api/shopifyql
- **Recommendation:** treat Shopify as a **revenue and orders source** (store-side conversions, revenue and ROAS against ad spend), not as a platform with its own column catalog.

---

## 18. Common-metric comparison table (drives the shared registry)

### How to read the cells

- **API field:** given in backticks.
- **(d):** derive it from additive counts. The platform may also return the ratio, but don't store that.
- **U:** a unique metric that is non-additive; fetch it per range.
- **n/a:** not available.
- **?:** UNVERIFIED.
- **Stub platforms:** the field is what the API offers, but the connector fetches nothing today.

| Metric | LinkedIn | Microsoft | TikTok | Snapchat | Pinterest | X | Apple | Reddit | Quora |
|---|---|---|---|---|---|---|---|---|---|
| Impressions | Impressions `impressions` | Impr. `Impressions` | Impressions `impressions` | Paid Impressions `impressions` | Impressions `IMPRESSION_1` (paid) / `TOTAL_IMPRESSION` | Impressions `impressions` | Impressions `impressions` | Impressions `IMPRESSIONS` | Impressions |
| Clicks | Clicks `clicks` (`landingPageClicks`) | Clicks `Clicks` | Clicks `clicks` | **Swipe Ups** `swipes` | **Pin clicks** `CLICKTHROUGH_1`; Outbound `OUTBOUND_CLICK_1` | Clicks `clicks` / link `url_clicks` | **Taps** `taps` | Clicks `CLICKS` | Clicks |
| Spend | Spent `costInLocalCurrency` | Spend `Spend` | Cost `spend` | Spend `spend` (micros) | Spend `SPEND_IN_MICRO_DOLLAR` | Spend `billed_charge_local_micro` | Spend `localSpend` | Amount spent `SPEND` (micros) | Spend |
| CTR | Avg CTR (d) | CTR `Ctr` (d) | CTR `ctr` (d) | Swipe Up Rate `swipe_up_percent` (d) | CTR `CTR` (d) | (d) | **TTR** `ttr` (d) | CTR (d) | CTR (d) |
| CPC | Avg CPC (d) | Avg. CPC `AverageCpc` (d) | CPC `cpc` (d) | **eCPSU** (d) | CPC `CPC_IN_MICRO_DOLLAR` (d) | (d) | **Avg CPT** `avgCPT` → `cpt` (d) | CPC (d) | CPC (d) |
| CPM | Avg CPM (d) | Avg. CPM `AverageCpm` (d) | CPM `cpm` (d) | eCPM (d) | CPM `CPM_IN_MICRO_DOLLAR` (d) | (d) | Avg CPM `avgCPM` → `cpm` (d) | eCPM (d) | (d) |
| Conversions | Conversions `externalWebsiteConversions` | Conv. `Conversions` / All conv. `AllConversions` | Conversions `conversion` / Results `result` | Purchases `conversion_purchases` (per event) | Conversions `TOTAL_CONVERSIONS` | `conversion_purchases` etc. (objects) | **Installs** `totalInstalls` / `tapInstalls` | Key conversions `KEY_CONVERSION_TOTAL_COUNT` | Conversions |
| Cost / conv | Cost per conversion (d) | Cost/conv. `CostPerConversion` (d) | CPA `cost_per_conversion` (d) | (d) | `COST_PER_CONVERSION_IN_DOLLAR` (d) | (d) | **Avg CPA / CPI** `totalAvgCPI` (d) | eCPA (d) | CPA (d) |
| Conv. value | Total conversion value `conversionValueInLocalCurrency` | Revenue `Revenue` / `AllRevenue` | n/a as a field (ROAS × spend) | Purchase value `conversion_purchases_value` | Checkout value `TOTAL_CHECKOUT_VALUE_IN_MICRO_DOLLAR` | `sale_amount` sub-key ? | n/a | Total value `CONVERSION_PURCHASE_TOTAL_VALUE` (cents) | n/a |
| ROAS | ROAS (d) | ROAS `ReturnOnAdSpend` (d) | Payment ROAS `complete_payment_roas` | (d) | `CHECKOUT_ROAS` (d) | (d) | n/a | ROAS (d) | n/a |
| Reach | Reach `approximateMemberReach` U (≤92 days) | n/a | Reach `reach` U | Paid Reach `uniques` U | `TOTAL_IMPRESSION_USER` U | `total_audience_reach` (reach endpoint) U | n/a | Reach ? U | n/a |
| Frequency | Avg frequency (impressions ÷ reach) U | n/a | `frequency` U | Paid Frequency `frequency` U | `TOTAL_IMPRESSION_FREQUENCY` U | `average_frequency` U | n/a | Frequency ? U | n/a |
| Video views | `videoViews` (2 seconds) | `VideoViews` | `video_play_actions`; 2s/6s `video_watched_2s/6s` | `video_views` (2 seconds) | `VIDEO_3SEC_VIEWS_1` / MRC `VIDEO_MRC_VIEWS_1` | `video_total_views` | n/a | `VIDEO_STARTED` | Views |
| Video complete | `videoCompletions` | `CompletedVideoViews` | `video_views_p100` | `view_completion` | `TOTAL_VIDEO_P100_COMPLETE` | `video_views_100` | n/a | `VIDEO_WATCHED_100_PERCENT` ? | Completed views |
| Engagement | `totalEngagements` | n/a | `engagements` ? | n/a as a total (`story_opens`, `shares`, `saves`) | `TOTAL_ENGAGEMENT` | `engagements` | n/a | `UPVOTES`/`COMMENTS` ? | n/a |
| Leads | Leads `oneClickLeads` | n/a (lead-goal conversions) | lead events ? | `native_leads` | `TOTAL_LEAD` / `LEADS` | `conversion_sign_ups` | n/a | `CONVERSION_LEAD_*` ? | Leads |

| Metric | Criteo (stub) | Taboola | Outbrain | Amazon (stub) | Spotify (stub) | TTD (stub) | Yahoo DSP (stub) | Shopify |
|---|---|---|---|---|---|---|---|---|
| Impressions | **Displays** `Displays` (viewable `ViewableDisplays`) | Impressions `visible_impressions` (served `impressions`) | Impressions `impressions` | Impressions `impressions` | `IMPRESSIONS` | Impressions | id 1 | n/a (app-written `impressionsCount`) |
| Clicks | `Clicks` | `clicks` | `clicks` | `clicks` | `CLICKS` | Clicks | id 2 | n/a |
| Spend | **Cost** `AdvertiserCost` | **Spent** `spent` | Spend `spend` | Spend `cost` | `SPEND` | **Advertiser Cost** | **Advertiser Spending** id 44 | n/a (`adSpend` app-written) |
| CTR | `ClickThroughRate` (d) | CTR `vctr` (d) | `ctr` (d) | `clickThroughRate` (d) | `CTR` (d) | CTR (d) | id 11 (d) | n/a |
| CPC | `Cpc` (d) | Actual CPC `cpc` (d) | `ecpc` (d) | `costPerClick` (d) | (d) | Advertiser CPC (d) | id 41 (d) | n/a |
| CPM | eCPM `ECpm` (d) | `vcpm` (d) | `cpm` (d) | (d) | (d) | Advertiser CPM (d) | eCPM id 45 (d) | n/a |
| Conversions | **Sales** `SalesClientAttribution` / `SalesPc30d`… | `cpa_actions_num` | `totalConversions` | **Orders** `purchases14d` (SP) / `purchases` | `PURCHASES`/`LEADS`/`SIGN_UPS` | "01 - Total Conversions" (per tag) | id 23 | **Orders** |
| Cost / conv | **CPO** `CostPerOrder…` (d) | CPA `cpa` (d) | `totalCpa` (d) | (d) | `CUSTOMER_ACQUISITION_COST` (d) | "01 - … CPA" (d) | id 43 (d) | n/a |
| Conv. value | **Revenue** `RevenueGenerated…` | `conversions_value` | `totalSumValue` | **Sales** `sales14d` / `sales` | `REVENUE` | ? | id 137 | **Total sales** (ShopifyQL) |
| ROAS | `Roas…` (d); also **COS** | `roas` (d) | `totalRoas` (d) | **ROAS** (d); **ACOS** = spend ÷ sales | `RETURN_ON_AD_SPEND` (d) | ? | id 138 (d) | n/a (derive against ad spend) |
| Reach | `Reach` U / `ExposedUsers` U | n/a | n/a | `cumulativeReach` (SD only) U | `REACH` U (`/totals`) | ? | Unique Viewers id 115 U | n/a |
| Frequency | n/a | n/a | n/a | `impressionsFrequencyAverage` (SD only) U | `FREQUENCY` U | ? | id 53 U | n/a |
| Video views | n/a | video report only | `videoPlays` (flag) | quartiles (SB/SD) | `VIDEO_VIEWS` / `STARTS` | ? | Start Views id 25 | n/a |
| Video complete | n/a | Completed Views (video report) | `videoReachedCompletion` | `videoCompleteViews` (SB/SD) | `COMPLETES` | ? | id 29 | n/a |
| Engagement | Visits `Visits` | n/a | n/a | `detailPageViews`, `addToCart` | `STREAMS`/`LISTENERS`/`INTENT_RATE` | n/a | n/a | n/a |
| Leads | custom events | per-rule columns | `conversionMetrics[]` | n/a | `LEADS` | via tag | via pixel | n/a |

### Naming differences the registry must cover (one common key, a display name per platform)

| Common key | Platform display names |
|---|---|
| clicks | Swipe Ups (Snapchat), Taps (Apple), Pin clicks (Pinterest) |
| impressions | Displays (Criteo) |
| spend | Cost (Criteo), Spent (Taboola), Advertiser Cost (TTD) |
| ctr | TTR (Apple) |
| cpc | Avg CPT (Apple), eCPSU (Snapchat) |
| conversions | Installs (Apple), Orders or Sales (Amazon / Criteo) |
| conversion value | Sales (Amazon), Revenue (Microsoft / Criteo) |
| ACOS / COS | Inverse ROAS; Amazon and Criteo only |

---

## 19. Recommendation for the first release

### Tier A: full platform catalog in v1

The connector is live, extra fields go in the same call, and the levels are already there.

| Platform | What to add |
|---|---|
| **LinkedIn** | Leads, form opens, engagements, video quartiles, sends/opens, click vs view conversions, plus an ALL-granularity reach call. |
| **Microsoft** | All conv., All revenue, view-through, video. Impression share and top-rate need a second report request. Quality score only at ad group or keyword level. |
| **Snapchat** | Quartiles, screen time, story opens, native leads, per-event conversions, plus a TOTAL call for uniques and frequency. Chunk DAY calls to 31 days. |
| **Pinterest** | Outbound clicks, saves, engagements, web sessions, video P25–P100, leads, checkout ROAS, reach and frequency. **Also fix the `VIDEO_3SEC_VIEWS_2` → `_1` / TOTAL bug.** |
| **Reddit** | Video quartiles, per-event conversions, reach and frequency. Verify each enum live first. |
| **TikTok** | Still hidden, so do this when it is unhidden. 2s/6s/quartile views, results, reach and frequency, with chunking to 30 days. |

### Tier B: live connector, but a smaller catalog in v1 (common metrics plus a few extras)

| Platform | Limits and what to do |
|---|---|
| **Apple** | Map installs, new downloads, redownloads, TTR, CPT and CPI. **The v5 API is retired on 26 Jan 2027, so migrate to the Platform API first.** Campaign level only today. |
| **X** | Campaign level only. Conversions are 0 until WEB_CONVERSION is parsed. Reach is a separate endpoint. Add engagements, video quartiles and link clicks first. |
| **Taboola** | Campaign level only. Daily ad-level data is impractical. Fix impressions to `visible_impressions`. Add click/view conversion splits and ROAS. |
| **Outbrain** | Campaign level only. Switch to `totalConversions` / `totalSumValue`. Video needs a flag. Ad level means one call per campaign. |
| **Quora** | The partner-only API has 4 confirmed fields. Common catalog only: impressions, clicks, spend, conversions and derived ratios. No value or ROAS. |

### Tier C: stubs, so there is no live data today; common catalog only, after metrics are implemented

| Platform | Notes |
|---|---|
| **Criteo** | Easiest of the stubs: one sync POST. Could move to Tier B quickly. |
| **Spotify** | Sync GET. Reach, frequency and listeners come from `/totals`. Handle the -5 masking. |
| **Amazon** | Needs an async job framework, and retention is only 60–95 days. ACOS and ROAS are high value for sellers. |
| **Yahoo DSP** | Async report. |
| **The Trade Desk** | Template plus schedule, with gated docs. Hardest. |
| **Shopify** | Not an ad platform. Use it as a revenue and orders source, not a column catalog. |

In demo mode the stub platforms show simulated numbers. Keep the "simulated" label so no one mistakes them for real data.

### Architecture implications

- **Storage:** extend `MetricDaily` with a JSONB `extra` map (or a long metrics table) keyed by registry keys. Keep the six existing columns as the common core.
- **Registry entries:** each entry needs:
  - `key`;
  - `platforms: { [Platform]: { label, group, apiField, unit (micros, cents, ratio) } }`;
  - `kind: additive | ratio(formula over keys) | unique(range-fetch)`;
  - `defaultCards` per platform.
- **Uniques:** reach and frequency need a separate per-range fetch and cache. They cannot be summed from daily rows.
