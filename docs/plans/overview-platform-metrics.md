# Overview: each platform's own metrics (like Google Ads "Modify metrics") — plan

> Status: **plan, waiting for approval**. Code has not started yet.
> Research (from official docs and code): [overview-metrics-research/](overview-metrics-research/) has three files: `research-code.md`, `research-google-meta.md`, `research-other-platforms.md`.

## 1. What to build

When Platform = **Google Ads** is chosen on Overview:
- The metric cards and graph at the top are built from **Google Ads' own metrics** (Clicks, Impressions, Avg. CPC, Cost, CTR, Interactions, Interaction rate, Conversions, Cost / conv., Conv. rate, Conv. value, Conv. value / cost, Search impr. share, Phone calls…), with the same names and formulas as in Google Ads.
- A **"Modify metrics"** button: it opens a side panel with a search box, collapsible groups (Recommended, Performance, Conversions, Conversion Value, Competitive Metrics, Call details), a checkbox for every metric, and on the right a **"Your columns"** list (drag to change the order, remove with ❌), with **Apply / Cancel** at the bottom.
- Only the cards the user chose are shown. The rest are removed. They are added back from the same place.
- Lists of **Conversion actions** (the account's own names, such as "Phone Call Click", "WhatsApp Click") and **Conversion categories** (Purchases/Sales, Leads, Sign-ups…) too, as in Google.
- When Meta is chosen, **Meta's own** metrics (Results, Cost per result, Reach, Frequency, CPM, Link clicks, ROAS…), and in the same way every platform's own names and formulas.
- On "All platforms" the common set as it is now, and that can be customized too.
- The whole look in **our theme** (surface-card, `type-kpi`, `--primary`/`--chart-*` colours), not a copy of Google.

## 2. Real findings from the research (they decide the plan)

**What data there is now.** `metrics_daily` has only: impressions, clicks, spend, conversions, conversionValue, videoViews, reach (Meta only). The 8 cards on Overview are hard-coded and the same for all platforms. There is no per-platform metric registry.

**So the biggest job is bringing in new data:**
- **Google** does not yet bring in interactions, interaction rate, impression share, phone calls, all conversions, or per-conversion-action/category.
- **Meta** takes only the first purchase and the first lead from `actions`, and adds the two to make "conversions" (this is different from Meta's "Results"). It does not store frequency, link clicks, video or ROAS.
- The **Amazon, Spotify, Criteo, The Trade Desk, Yahoo DSP, Shopify** connectors do not bring in any metrics yet (stub). **X, Apple, Taboola, Outbrain** are campaign level only.
- New fields do not fill old days. The first sync covers 90 days, later ones only the last 7 days. History needs a backfill, and the UI cannot show a missing day as "0".

**Formula matching (important):**
| Metric | Google's formula | What we have now |
|---|---|---|
| Conv. rate | conversions / **interactions** | conversions / clicks |
| Avg. CPC | **cost of clicks** / clicks | spend / clicks |
| Cost / conv. and Conv. rate | leaves out clicks whose conversion cannot be tracked | plain total |
| Search impr. share | Google gives it separately, cannot be added up, denominator unknown | not there |
| "Actual ROAS" | No Google column definition; conv. value / cost, in percent | roas = value/spend (x) |
| Meta "Results" | depends on each ad set's goal, different types cannot be added | purchase + lead added together |

**Two kinds of metrics:**
1. **Additive** (can be added up): clicks, impressions, cost, conversions, interactions… Store them day by day, and work out ratios (CTR, CPC, CPA, ROAS) from the sums when showing them. This matches the platform's number.
2. **Non-additive** (cannot be added up): Google impression share, Meta reach/frequency, uniques. These have to be asked from the platform **live for the chosen date range**, cached by range.

**Existing bugs/risks found in the research (separate from this feature, but worth attention):**
- **Apple Ads:** the API used now (Campaign Management v5) is being shut down on **26 Jan 2027**. We have to move to the Platform API, or Apple sync will stop. This is urgent work separate from this plan.
- Pinterest 3-sec video views come from the wrong field (it counts unpaid views). Taboola "impressions" differ from "Impressions" in its UI. Outbrain conversions are click-through only. X conversions are always 0. The field name for Google video views has changed (`video_trueview_views`). Upgrades of Google Ads API v25 → v26 and Meta v26 → v27 are pending.
- Meta: when ad sets with different attribution settings are mixed, conversions do not come at all at account/campaign level; they have to be added up from ad set level.

## 3. Design

### 3.1 Metric registry (one place, used by everyone)
`packages/shared/src/platform-metrics.ts`:
- **groups** and **metrics** for every platform: `key`, the platform's own `label`, `format` (number/money/percent/ratio), `kind` (`counter` | `ratio` | `live`), the ratio's `numerator`/`denominator` formula, `levels` (campaign/ad group/ad), `hint`.
- Common keys (impressions, clicks, spend, conversions, conversionValue…) are the same key on all platforms, but the name is the platform's: Snapchat "Swipe Ups", Apple "Taps / TTR / Avg CPT", Pinterest "Pin clicks", Criteo "Displays / Sales / CPO", Amazon "Orders / ACOS".
- Old keys (`spend`, `roas`, `cpa`…) keep working, so that old Reports and Data Studio documents do not break. Right now `deriveMetrics` (`packages/shared/src/metrics.ts`) and the labels are duplicated in 5 places: they will all come from this registry.
- Dynamic lists (conversion actions/categories) will be "dynamic groups" in the registry, whose items come from the DB.

### 3.2 Storage
1. **`extra Json?`** in `metrics_daily`: a map of additive counters (such as `interactions`, `allConversions`, `phoneCalls`, `linkClicks`, `videoP25`, `results`…). `null` = "not known yet/not synced", `0` = a real zero. This way no migration is needed for every new metric. SQL sum `sum((extra->>'key')::numeric)`.
2. **`metric_daily_actions`**: day × conversion action (Google) / action type (Meta): `actionKey`, `name`, `category`, `conversions`, `conversionValue`, `allConversions`. Google's picker has only conversions and value per action, so this is enough.
3. **`conversion_action_defs`**: the list of the account's conversion actions (name, category, status, primary-for-goal), synced daily. The query already exists in the campaign builder (`packages/connectors/src/google/builder.ts`), reuse it.
4. **`metric_range_cache`**: for live metrics (adAccount, platform, level, from, to, key, value, fetchedAt), TTL of a few hours, shorter for yesterday-today ranges.
5. **`overview_layouts`**: (userId, workspaceId, platform) → `cards[]`, `graph[]`, `updatedAt`. Per user first (right now there is no user preference store at all; same pattern as `NotificationPreference`).

### 3.3 Sync (connectors)
- Every connector's `ExternalMetricRow` will get `extra` and `actions[]`; the raw upsert SQL in sync must **merge** `extra` (old keys must not be wiped).
- Rolling re-sync: Google last 30 days (conversions keep changing on the click date), Meta last 28 days.
- A **backfill job** per account (up to 90 days, watching the quota, slowly). Until the backfill is complete, a "Data from <date>" note on the card, and a gap, not 0, for missing days in the graph.
- Quota: about 4–6 queries per account per day for Google (Basic access is enough). For Meta, within the limit for async report jobs (10 per account per day).

### 3.4 API
- `GET /workspaces/:id/overview?platform=&metrics=a,b,c&graph=x,y` : total, compare, series and platform breakdown of the chosen metrics only (computed from the registry; live metrics from cache).
- `GET /workspaces/:id/overview/catalog?platform=` : that platform's catalog + dynamic lists (conversion actions/categories) + the "data available from" date of every metric.
- `GET/PUT /workspaces/:id/overview/layout?platform=`.
- The platform filter is now in the URL (`?platform=google`), and stays after reload. The `/overview` endpoint stays, we will not move to the Data Studio engine (research: plan gating, difference with revoked connections, and no breakdown/top campaigns).

### 3.5 UI
- **`MetricPicker`** (Sheet): search (command), collapsible groups (Radix collapsible), checkboxes, "Select all / Clear all" per dynamic list, **Your columns** on the right (`motion`'s `Reorder`, can also be moved with the keyboard: Space + arrows), Apply / Cancel, "Reset to recommended". No new dependency.
- **KpiCard** already works with any metric key: only the list becomes data-driven.
- **PerformanceChart** data-driven rewrite: max 4 series, left/right axis if the units differ (like Google), compare line, hover.
- Empty/loading states: "Syncing", "This metric is not available for this platform", and when a live metric fails, "could not load right now, try again" on the card.
- Client portal / CLIENT role: no option to change the layout, the default set is shown.

### 3.6 How to keep fidelity
For every metric, the registry has the platform doc link and the formula. Unit tests compare with fixtures (the platform's real report numbers). A metric that cannot be reproduced exactly (the untrackable-click part of Google cost/conv. and conv. rate, impression share) is marked `exact: false` or `live` in the registry, and the tooltip says so honestly.

## 4. Phases (in this order)

| Phase | What | Size |
|---|---|---|
| **0. Foundation** | Registry, `extra` column, layout table + API, `MetricPicker`, data-driven cards and chart, platform in the URL. Works on **all platforms** from the 7 counters we have now, with each platform's names. This already gives the whole customize flow | L |
| **1. Google Ads full** | Interactions, interaction rate, avg CPC (click cost), all conv., phone calls, per-action/category lists, conv. value / cost, actual ROAS, impression share (live) | L |
| **2. Meta full** | Results/Cost per result, link clicks, landing page views, video quartiles, ROAS, custom conversions, frequency/reach (live), fix the adding of purchase+lead in conversions | L |
| **3. Full fidelity for the rest** | LinkedIn, Microsoft, Snapchat, Pinterest, Reddit (TikTok when it is unhidden) | L |
| **4. Small catalog + extras** | Apple (API migration first), X, Taboola, Outbrain, Quora; the connector bugs listed above | M |
| **5. Stub connectors** | Criteo, Spotify, Amazon, Yahoo DSP, The Trade Desk: first the connector becomes real, then the common catalog. Shopify is not an ad platform, so it is separate | L |

After every phase, that phase's testing guide and live release can be separate. The user sees the picker after Phase 0 itself.

## 5. Tests
- Registry: every formula against a fixture, backward compat of old keys, no duplicate labels left.
- Connectors: parsing of every platform's new fields, micros/cents unit conversion (Snapchat, Reddit, Pinterest), treating Spotify's `-5` as missing.
- Integration: `/overview` metrics/platform param, layout save/permissions, live cache, missing-vs-zero after backfill, FX totals.
- Web: picker (search, select, reorder with keyboard, Apply/Cancel, reset), cards and chart, platform URL.
- Browser check after Phase 0 and every phase; update the old `dashboard-cards`, `format`, `campaigns` tests.

## 6. Risks
1. New fields on every platform's API; some docs could not be fetched (Snapchat, Microsoft, Pinterest, TikTok, X, Reddit, Quora): their field names will first be verified on a live account, and are marked "UNVERIFIED" in the research file.
2. Backfill quota and time.
3. Meta "Results" and mixed attribution; Google fractional conversions that keep changing for up to 90 days: this can look slightly different even from the platform's own UI until a sync happens.
4. Chart with mixed units.
5. Metric keys of old saved Reports/Studio documents.
6. Live metrics API calls must not make Overview slow: cache and loading state.

## 7. Needed from you (decisions)
1. **Whose layout?** Our recommendation: first **each user their own**, later a "workspace default" (Owner/Admin).
2. **Is the order right?** Phase 0 (picker on all platforms) → Google → Meta → the rest.
3. **For live metrics like impression share** extra API calls will run (with a cache). OK?
4. Do you want this same picker for the **Campaigns table columns** too (in Google Ads the same panel is there for the table as well)? Our recommendation: Overview first, later the same registry in the table.
5. Should the **Apple Ads API migration** (26 Jan 2027 deadline) run as separate urgent work?
