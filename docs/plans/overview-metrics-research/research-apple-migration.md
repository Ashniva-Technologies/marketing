# Apple Ads: moving from Campaign Management API v5 to the Platform API v1

Research date: 2026-12-23. This was read-only research. No repo files were changed.

## Sources

Everything below comes from Apple's official sources. I read the developer.apple.com pages through their DocC JSON (`https://developer.apple.com/tutorials/data/documentation/apple-ads-platform-api/<page>.json`) because the HTML pages render with JavaScript. The page URLs are `https://developer.apple.com/documentation/apple-ads-platform-api/<page>`.

- Changelog: `changelog-apple-ads-platform-api`. It says the Platform API supersedes Campaign Management API v5, and v5 "will be sunset on January 26, 2027". Current version is 1.1 (Dec 2026); 1.0 shipped Aug 2026.
- Apple Ads Platform API Preview Release Notes (v1), July 2026, PDF: https://ads.apple.com/adsdam/app-store/us/en_us/documents/api-preview-guide.pdf. It contains the v5-to-v1 mapping tables, quoted below as "PDF p.N". It says that after the sunset date v5 endpoints return an error, and you can no longer manage campaigns or view reporting.
- `calling-apple-ads-platform-api`, `access-overview`, `implementing-oauth-for-the-apple-ads-platform-api`, `org-me`, `get-user-acls`, `useracl`, `get-ad-accounts-_id_`
- `campaigns-endpoints`, `post-campaigns-query`, `campaign`, `put-campaigns-_id_`, `campaignupdate`, `campaigncreate`, `post-campaigns`, `dailybudget`, `money`
- `adgroups-endpoints`, `post-adgroups-query`, `adgroup`, `post-adgroups`, `adgroupcreate`
- `ads-endpoints`, `post-ads-query`, `ad`, `post-ads`, `adcreate`, `creatives-endpoints`, `post-creatives`, `creativecreate`
- `keywords-endpoints`, `bulk-operations-endpoints`, `post-keywords-bulk-create`, `keywordmatchtype`, `keywordstatus`
- `reports`, `apps-reports-endpoints`, `get-app-campaign-reports`, `get-app-ad-group-reports`, `get-app-keyword-reports`, `get-app-ad-reports`, `appsreportingrequest`, `timerange`, `filter`, `requestpagination`, `appsoptions`, `appscampaignreportresponse`, `appscampaignresultcontainer`, `appscampaignreportrow`, `appscampaignmetrics`, `appsmetrics`, `appsadgroupmetrics`, `appsreportingcampaign`, `appsreportingadgroup`, `reportingmoney`
- `queryresponse`, `querypagination`, `querypaginationresult`, `responsepagination`, `error`, `errordetail`, `errorresponse`, `rate-limits`

Every page I needed could be fetched. Where the docs contradict each other, or something is inferred rather than stated, it is marked **UNVERIFIED** or **CONFLICT**.

---

## 1. Retirement, base URL, auth, headers

| | v5 (current code) | Platform API v1 |
|---|---|---|
| Sunset | v5 stops working on **26 Jan 2027** (changelog, PDF p.4) | Replacement: "Apple Ads Platform API" 1.x |
| Base URL | `https://api.searchads.apple.com/api/v5` | `https://api.ads.apple.com/v1` (PDF p.6, calling page) |
| Token URL | `POST https://appleid.apple.com/auth/oauth2/token` | Same |
| Grant / scope | `client_credentials`, `scope=searchadsorg` | Same: `client_credentials`, `scope=searchadsorg`. PDF p.6 says "No changes" to authentication. |
| Client secret JWT | ES256, `kid`=keyId, `iss`=teamId, `sub`=clientId, `aud`=`https://appleid.apple.com`, exp no more than 180 days | Same (OAuth page). `appleClientSecret()` needs no change. |
| Token response | `{access_token, token_type:"Bearer", expires_in:3600}` | Same, and also includes `scope:"searchadsorg"` |
| Context header | `X-AP-Context: orgId=<orgId>` | `X-AP-Context: adAccountId=<adAccountId>` |
| Calls without the header | `/acls`, `/me` | `GET /v1/me`, `GET /v1/acls`, `GET /v1/orgs/{id}`, `GET /v1/advertiser-resources`, `POST /v1/ad-accounts` |
| Success envelope | `{ data, pagination:{totalResults,startIndex,itemsPerPage} }` | `{ result, pagination:{offset,pageSize,totalCount} }`. `data` is renamed to `result` (PDF p.7). |

**How IDs map (PDF p.48, "Account Management"):** the v5 `orgId` (a campaign group) **is** the v1 `adAccountId`. The v5 `parentOrgId` is now `orgId`. So the `externalId` values we already store (v5 orgIds) can go straight into `X-AP-Context: adAccountId=...`. **UNVERIFIED against a live account**, but the mapping table says so explicitly.

Rate limits: every response carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds). A 429 adds `Retry-After` (`rate-limits` page).

Error envelope (`error`, `errorresponse` pages):
`{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [ { "code": "DUPLICATE_NAME", "message": "...", "info": { "field": "name" } } ] } }`.
**CONFLICT:** the "Error — Not Found" example on `put-campaigns-_id_` still shows the v5 shape `{ "error": { "errors": [ { "code", "message" } ] } }`. A parser should accept both shapes.

---

## 2. Endpoint by endpoint

### 2.1 User / ACL (`getUser`, `listAdAccounts`)
- v5: `GET /acls` returns `{ data: [ { orgId, orgName, currency, timeZone, paymentModel, roleNames } ] }`
- v1: `GET /v1/acls` (no header) returns
  ```json
  { "result": { "acls": [ { "adAccount": { "id": 123456789, "name": "AwayFinder", "orgId": 40669820 }, "roles": ["Admin"] } ] } }
  ```
  The ACL is now an **object** with an `acls` array. Each entry has `adAccount {id,name,orgId}` and `roles` (renamed from `roleNames`). The ACL entry **no longer includes currency or timezone.** A token is bound to exactly one org, so every entry has the same `orgId`.
- Currency and timezone now come from `GET /v1/ad-accounts/{id}`, which needs the header `X-AP-Context: adAccountId={id}`. It returns `{ result: { id, name, orgId, timezone, currency, paymentModel, systemStatus: "ACTIVE"|"INACTIVE", systemStatusReasons, productFeatures:["APPSTORE_APP_MANUAL"|"BUSINESS_BRAND_MANUAL"], delegations, creationTime, modificationTime } }`. Note that the field is spelled `timezone`, where v5 used `timeZone`.
- `GET /v1/me` returns `{ result: { userId, orgId } }`. `GET /v1/orgs/{id}` returns `{ result: { id, name, currency, timezone, paymentModel, systemStatus, systemStatusReasons } }`.
- Roles listed on the `useracl` page: `Admin`, `API Account Manager`, `API Account Read Only`, `Limited Access: API Read & Write`, `Limited Access: API Read Only`, `API Campaign Manager`, `API Read Only`.

### 2.2 Campaign list (`fetchStructure`)
- v5: `GET /campaigns?offset&limit`
- v1: `POST /v1/campaigns/query` with a QueryRequest body. "Get All" was removed; send an empty or minimal body to list everything (PDF p.10).
  ```json
  { "pagination": { "offset": 0, "pageSize": 1000, "fetchTotalCount": true } }
  ```
  `pageSize` can be at most 1000 on this endpoint. The response is `{ result: [Campaign], pagination: { offset, pageSize, totalCount } }`. `totalCount` is only filled in when `fetchTotalCount: true`. In the response, `pagination.pageSize` is the number of rows **returned**, so the next offset is `offset + pagination.pageSize`, and you stop when that reaches `totalCount` (`querypaginationresult`). Deleted campaigns are left out unless you filter `deleted EQUALS true`.
- Query syntax changes from v5 `/find` (PDF p.10): `conditions` becomes `filters`, `orderBy` becomes `sorting`, `sortOrder: ASCENDING/DESCENDING` becomes `order: ASC/DESC`, `values: []` becomes `value` (a scalar or an array), and `limit` becomes `pageSize`. There is also a new `fields` projection and an `ignoreCase` flag.
- Campaign field changes:

| v5 | v1 | Note |
|---|---|---|
| `adamId` | `promotedObjectId` (string), plus `promotedObjectType: "APPSTORE_APP"` | |
| `dailyBudgetAmount: {amount,currency}` | `dailyBudget: { value: { amount, currency } }` | Wrapped one level deeper |
| `budgetAmount` (lifetime) | **gone** from Campaign | Lifetime budget is deprecated (PDF p.5). It only appears as `lifetimeBudget` in report metadata. Use `sharedBudgets` (budget orders) for flight caps. |
| `servingStatus` (RUNNING / NOT_RUNNING) | `systemStatus` (RUNNING / NOT_RUNNING), plus `displayStatus` (RUNNING, PAUSED, ON_HOLD, LIMITED, PROCESSING, DELETED) | |
| `adChannelType: "SEARCH"` | **gone**. Placement is `targeting.supplyPlacement.include` (`APPSTORE_SEARCH_RESULTS`, `APPSTORE_TODAY_TAB`, `APPSTORE_SEARCH_TAB`, `APPSTORE_PRODUCT_PAGES`) | PDF maps `supplySource` to `supplyPlacement` |
| `countriesOrRegions: [..]` | `targeting.countryOrRegion.include: [..]` | |
| `biddingStrategy`, `targetCPA` | `bidStrategy { bidStrategyType, bidStrategyGoal, bid }` | |
| `countryOrRegionServingStateReasons` | `systemStatusLimitingReasons` | |
| `orgId` | `adAccountId` | |
| `status` ENABLED / PAUSED | unchanged | |
| `startTime`, `endTime` | unchanged (`yyyy-MM-dd'T'HH:mm:ss.SSS` UTC) | |
| (new) | `billingEvent` (TAPS / IMPRESSIONS), `paymentModel`, `creationTime`, `modificationTime`, `deleted` | `modificationTime` can fill `updatedAt` |

### 2.3 Ad group list
- v5: `GET /campaigns/{cid}/adgroups`
- v1: `POST /v1/adgroups/query` with `{ "filters": [ { "field": "campaignId", "operator": "EQUALS", "value": <cid> } ], "pagination": { ... } }`. Only `EQUALS` is supported on `campaignId`. You can also send an empty body to get every ad group in the ad account in one paged sweep, then group them by `campaignId`. That uses fewer calls than one request per campaign. The docs don't state a page cap, but QueryPagination defaults to a maximum of 1000.
- AdGroup: `{ id, name, adAccountId, campaignId, pricingModel, status, systemStatus, displayStatus, startTime, endTime, automatedKeywordsOptIn, automatedKeywordsRequired, bidStrategy { bidStrategyType, bidStrategyGoal, bid {amount,currency} }, targeting, deleted, creationTime, modificationTime }`.
- Changes: `defaultBidAmount` becomes `bidStrategy.bid`. `targetingDimensions` becomes `targeting`. `cpaGoal`/`cpaCap` is deprecated and sunset, so use `MAX_CONVERSIONS`. **The `pricingModel` value changed from `CPC` to `CPT`** (the enum is `CPA`, `CPM`, `CPT`). Our fixture `apAdGroup` uses `CPC`.

### 2.4 Ads list
- v5: `GET /campaigns/{cid}/adgroups/{gid}/ads`
- v1: `POST /v1/ads/query`, filtered by `adGroupId EQUALS` or `campaignId EQUALS`, or sent empty to get every ad in the account.
- Ad: `{ id, name, status, adAccountId, campaignId, adGroupId, creativeId, systemStatus, systemStatusReasons, systemStatusLimitingReasons, displayStatus, deleted, creationTime, modificationTime }`.
- **`creativeType` was removed from Ad** (PDF p.35). To get it, look up the creative: `POST /v1/creatives/query` with an `id IN [...]` filter (the docs show filters on creativeType, systemStatus, name and eligibility.status; `id` is **UNVERIFIED** as a filter there), or `GET /v1/creatives/{id}`. Creative types are `DEFAULT_PRODUCT_PAGE`, `CUSTOM_PRODUCT_PAGE` and `LOCAL_ADS_SEARCH_CREATIVE`.
- Only one ad per ad group can be ENABLED at a time (`ads-endpoints`).

### 2.5 Keywords (builder)
- v5: `POST /campaigns/{cid}/adgroups/{gid}/targetingkeywords/bulk` with a bare array body
- v1: `POST /v1/keywords/bulk-create`:
  ```json
  { "allowPartialSuccess": false,
    "items": [ { "correlationId": 0, "data": { "adGroupId": 555666777, "text": "photo editor", "matchType": "EXACT", "bid": { "amount": "2.50", "currency": "USD" } } } ] }
  ```
  The response is `{ result: [ { correlationId, operation:"CREATE", success, result: Keyword | error details } ] }`. Errors at the bulk level go in the outer `error.details`. Without `allowPartialSuccess`, one bad item rejects the whole batch, but the HTTP status for a per-item failure is **UNVERIFIED**, so check `success` on every item.
- **Keyword status `ACTIVE` is now `ENABLED`** (PDF p.30; KeywordStatus is ENABLED / PAUSED). The builder currently sends `status: "ACTIVE"`.
- **`PHRASE` is now a valid KeywordMatchType** (EXACT, BROAD, PHRASE, CATEGORY). The `keywordmatchtype` page text marks these as App Store values (it was cut off for CATEGORY). The builder currently rewrites PHRASE to BROAD. **UNVERIFIED** whether PHRASE is accepted for App Store keywords or only for Apple Maps. Keep the BROAD fallback until that is confirmed.
- Keywords only apply to the `APPSTORE_SEARCH_RESULTS` placement.

### 2.6 Campaign status and daily budget updates
- Both v5 and v1 use `PUT /campaigns/{id}`. **v1 drops the `{ campaign: {...} }` wrapper**:
  - Status: `PUT /v1/campaigns/{id}` with `{ "status": "PAUSED" }`
  - Budget: `PUT /v1/campaigns/{id}` with `{ "dailyBudget": { "value": { "amount": "1200.00", "currency": "USD" } } }`
- Response: `{ result: Campaign }`. Updates are partial, but any array field you send replaces the whole array.
- Money is `{ amount: "<decimal string>", currency }`. The currency must match the ad account. Don't use leading zeros.

### 2.7 Builder calls (`appleCreateCampaign`)
| Step | v5 | v1 |
|---|---|---|
| Campaign | `POST /campaigns` with `{name, adamId, adChannelType, status, dailyBudgetAmount, countriesOrRegions}` | `POST /v1/campaigns` with `{ name, adAccountId (required), status, billingEvent:"TAPS", promotedObjectType:"APPSTORE_APP", promotedObjectId:"<adamId string>", dailyBudget:{value:{amount,currency}}, targeting:{ countryOrRegion:{include:[..]}, supplyPlacement:{include:["APPSTORE_SEARCH_RESULTS"]} }, bidStrategy:{ bidStrategyType:"MANUAL_CPT", bidStrategyGoal:"TAP" }, startTime, endTime }`. The `post-campaigns` table lists `startTime` and `endTime` as required, but CampaignCreate's own text says startTime defaults to "immediately" and endTime can be left out (**CONFLICT**). |
| Ad group | `POST /campaigns/{cid}/adgroups` with `defaultBidAmount`, `cpaGoal` | `POST /v1/adgroups` with `{ campaignId (in the body), name, status, pricingModel:"CPT" (required), automatedKeywordsOptIn, startTime (required unless automatedKeywordsRequired), endTime, bidStrategy:{ bidStrategyType:"MANUAL_CPT", bidStrategyGoal:"TAP", bid:{amount,currency} } }`. Drop `cpaGoal`. |
| Keywords | see 2.5 | `POST /v1/keywords/bulk-create` |
| Creative | `POST /creatives` only for CPP | **Always** `POST /v1/creatives` first: `{ name, creativeType:"DEFAULT_PRODUCT_PAGE" or "CUSTOM_PRODUCT_PAGE", creativeSpec:{}, destination:{ destinationType:"APP_STORE_PRODUCT_PAGE", parameters:{ adamId:"<string>", productPageId (CPP only) } } }`, which returns `result.id`. |
| Ad | `POST /campaigns/{cid}/adgroups/{gid}/ads` with `{name, creativeType, creativeId?, status}` | `POST /v1/ads` with `{ adGroupId, creativeId (required), name, status }`. v5's `creativeType: "SEARCH_RESULTS"` no longer exists. AdCreate requires the creative to be `systemStatus: VALID`, while a new creative comes back as `PENDING`, so there may be a race (**UNVERIFIED**). |
| Pause on failure | `PUT /campaigns/{id}` with `{campaign:{status:"PAUSED"}}` | `PUT /v1/campaigns/{id}` with `{status:"PAUSED"}` |
| Ids | `data.id` | `result.id` |

### 2.8 Campaign report, DAILY
- v5: `POST /reports/campaigns` with
  `{ startTime, endTime, granularity:"DAILY", selector:{pagination:{offset,limit}}, returnRowTotals, returnGrandTotals }`. The response is `data.reportingDataResponse.row[] { metadata:{campaignId,...}, granularity:[{date, ...SpendRow}] }`.
- v1: `POST /v1/reports/apps/campaigns/query` with header `X-AP-Context: adAccountId=...`:
  ```json
  {
    "timeRange": { "start": "2026-12-01", "end": "2026-12-22", "timeZone": "ORTZ", "granularity": "DAILY" },
    "pagination": { "offset": 0, "pageSize": 1000 },
    "filters": [],
    "fields": ["impressions","taps","localSpend","tapInstalls","viewInstalls","totalInstalls","tapNewDownloads","tapRedownloads","totalNewDownloads","totalRedownloads"]
  }
  ```
  - `timeRange.start` and `end` are inclusive `YYYY-MM-DD`. `timeZone` is `ORTZ` (org/account timezone, the default) or `UTC`.
  - **DAILY allows at most 90 days per request.** HOURLY allows up to 7 days, WEEKLY needs at least 14, MONTHLY at least 90.
  - **A single-day range should leave out `granularity`.** Then only `totalMetrics` comes back, with no `granularMetrics`. Whether DAILY with start equal to end is rejected or just returns nothing is **UNVERIFIED**.
  - `pagination.pageSize` can be up to 5000 (default 100). The response pagination has `totalCount`, so page over campaigns with it.
  - `fields` is optional. Leave it out to get everything; some properties always come back.
  - `options.includeRows`: `GRAND_TOTAL`, and `EMPTY_METRICS`, which replaces v5 `returnRowsWithNoMetrics` and can't be combined with `groupBy`. If you leave out `options`, you get only rows that have data and no summary.
  - `groupBy` is optional (`deviceClass`, `ageRange`, `gender`, `countryCode`, `adminArea`, `locality`, `countryOrRegion`). With a groupBy, each dimension value gets its own row, so leave it out to get one row per campaign.
  - The `campaignId` filter is optional for campaign reports.
- Response (`AppsCampaignReportResponse`):
  ```json
  { "result": {
      "rows": [ {
        "metadata": { "id": 555666777, "name": "...", "adAccountId": 123, "promotedObjectType": "APPSTORE_APP", "promotedObjectId": "987654321", "status": "ENABLED", "displayStatus": "RUNNING", "deleted": false, "dailyBudget": { "value": { "amount": "100.00", "currency": "USD" } }, "...": "..." },
        "totalMetrics": { "localSpend": { "amount": "482.50", "currency": "USD" }, "impressions": 152300, "taps": 3210, "ttr": 0.021, "totalInstalls": 768 },
        "granularMetrics": [ { "date": "2025-01-10", "localSpend": { "amount": "241.25", "currency": "USD" }, "impressions": 76150, "taps": 1605, "totalInstalls": 384 } ]
      } ],
      "summary": { "grandTotal": { "...": "..." } } },
    "pagination": { "pageSize": 20, "offset": 0, "totalCount": 1 } }
  ```
  - The row path changes from `data.reportingDataResponse.row[]` to **`result.rows[]`**.
  - The campaign id changes from `metadata.campaignId` to **`metadata.id`**.
  - The per-day array changes from `granularity[]` to **`granularMetrics[]`**. Each entry carries a **`date`** field (`YYYY-MM-DD`; HOURLY uses `YYYY-MM-DD HH`).
  - Spend is still **`localSpend: { amount, currency }`**, a Money object with a decimal-string amount. **CONFLICT:** the PDF example (p.42) shows bare numbers (`"amount": 350`). Parse with `Number(x.amount)` so both forms work.
  - If no rows match, `result` comes back as an empty object `{}` with no `rows`. Default to an empty list.
  - Granular entries may hold only a subset of the metrics, so default missing counts to 0.
- Metric names in v1 (`AppsMetrics`, which is the same set for campaigns and ad groups): `date, localSpend, impressions, taps, ttr, cpt, cpm, tapInstalls, tapInstallCPI, totalNewDownloads, totalRedownloads, viewInstalls, totalInstalls, tapNewDownloads, tapRedownloads, viewNewDownloads, viewRedownloads, totalAvgCPI, totalInstallRate, tapInstallRate, tapPreOrdersPlaced, viewPreOrdersPlaced, totalPreOrdersPlaced`.
- What changed compared with v5 SpendRow (the v5 names come from our current code and fixtures and from the v5 SpendRow page cited in `test/msw/handlers/apple.ts`; I did not re-fetch the v5 page):
  - `impressions`, `taps`, `localSpend`, `tapInstalls`, `viewInstalls`, `totalInstalls` keep their names.
  - `avgCPT` is now `cpt`. `avgCPM` is now `cpm`. Both are Money. (I am confident that `cpt` and `cpm` are the v1 names. That they replace v5 `avgCPT`/`avgCPM` is my inference; there is no explicit rename table.)
  - `newDownloads` and `redownloads` are **gone**. v1 has `tapNewDownloads`/`tapRedownloads`, `viewNewDownloads`/`viewRedownloads` and `totalNewDownloads`/`totalRedownloads`. Our `extra.newDownloads`/`redownloads` should map to `tapNewDownloads`/`tapRedownloads`, or to the `total*` fields if we want view-through included. Which v1 field equals the old v5 meaning is **UNVERIFIED**. I believe v5's were tap-attributed.
  - New fields: `totalAvgCPI`, `tapInstallCPI`, `totalInstallRate`, `tapInstallRate`, and pre-orders.

---

## 3. Ad-group and keyword reports

All of these exist and use the same request and row shape:
- `POST /v1/reports/apps/adgroups/query`. The **`campaignId` filter is required**; `adGroupId` can narrow it further. Row metadata is `AppsReportingAdGroup { id, campaignId, adAccountId, name, status, ... }`. Metrics are `AppsAdGroupMetrics`, with the same fields as AppsMetrics, and `granularMetrics[].date` works the same way.
- `POST /v1/reports/apps/keywords/query` requires `campaignId`, optionally narrowed by `adGroupId`. Metadata includes `campaignId`, `adGroupId`, `text` and `matchType`, plus an optional `insights.bidRecommendation`. In v5, ad-group-scoped keyword reports had their own endpoint; v1 merges them into this one (PDF p.39).
- `POST /v1/reports/apps/ads/query` requires `campaignId`. HOURLY is not supported.
- `POST /v1/reports/apps/searchterms/query` only supports `ORTZ`.

For a later AD_GROUP level: make one ad-group report call per campaign, paged. The examples use `operator: "EQUALS"`. Whether `IN` with several campaign ids works on report filters is **UNVERIFIED**, even though the Filter object lists `IN`.

---

## 4. Code changes, in order

1. **Base URL and header** (`src/apple/index.ts`). Set `API = "https://api.ads.apple.com/v1"` and send `X-AP-Context: adAccountId=${account.externalId}`. Leave the token flow, scope and `appleClientSecret` unchanged.
2. **Envelope helpers.** Read `res.result` instead of `res.data` everywhere, including `idOf()` in `builder.ts`. Add an Apple-specific error parser that reads `error.message`, then `error.details[0].message`, then `error.errors[0].message` (the conflicting legacy shape). The shared `apiError` already handles `error.message`, but it doesn't show `details`.
3. **listAll becomes queryAll(entity, filters)**. Use `POST /v1/{campaigns|adgroups|ads}/query` with `{filters, pagination:{offset, pageSize:1000, fetchTotalCount:true}}`. Move to the next page with `offset + pagination.pageSize` until it reaches `totalCount`. Stop early if a page returns 0 rows.
4. **ACL and accounts.** Parse `result.acls[].adAccount {id,name}`. For currency and timezone, call `GET /v1/ad-accounts/{id}` with the adAccountId header for each account, and read `currency` and `timezone`. Map `systemStatus` INACTIVE to a non-ACTIVE status. Optionally skip accounts whose `productFeatures` don't include `APPSTORE_APP_MANUAL` (Maps-only accounts). For `getUser`, use `/v1/me` (`orgId`) or the first ACL entry.
5. **fetchStructure mapping.**
   - Campaign: `dailyBudget.value.amount`. `lifetimeBudget` becomes null. `deliveryStatus` becomes `displayStatus ?? systemStatus`. `objective` comes from `targeting.supplyPlacement.include[0]`, or the constant "SEARCH". `raw.adamId` becomes `promotedObjectId`. `updatedAt` becomes `modificationTime`.
   - Ad group: `bidStrategy` becomes `bidStrategy.bidStrategyType ?? pricingModel`.
   - Ads: `headline` and `raw.creativeType` need a creative lookup by `creativeId`, either batched or left null. Prefer one account-wide query per entity type over N+1 per-parent calls.
   - Keep the 4xx tolerance for ads only if it is still needed. v1 ads are a flat query, so the v5 reason ("campaign types without ad variations") probably no longer applies.
6. **fetchMetrics.**
   - Send `POST /v1/reports/apps/campaigns/query` with `timeRange {start, end, timeZone:"ORTZ", granularity:"DAILY"}`.
   - Split ranges longer than 90 days into chunks. For a range where from equals to, leave out `granularity` and use `totalMetrics` with `date = from`.
   - Page with `pageSize` up to 5000 using `pagination.totalCount`.
   - Parse `result.rows[]`, take the id from `metadata.id`, and read `granularMetrics[]` entries with `date`, `impressions`, `taps`, `Number(localSpend.amount)` and `totalInstalls ?? tapInstalls + viewInstalls`.
   - Set `extra` to `{tapInstalls, viewInstalls, newDownloads: tapNewDownloads, redownloads: tapRedownloads}` (the field choice is unverified; see §2.8).
   - Default `result` to `{}` and rows to `[]`.
7. **setCampaignStatus and setCampaignDailyBudget.** Send `PUT /v1/campaigns/{id}` with `{status}` or `{dailyBudget:{value:{amount:String(n), currency}}}`, without the `campaign` wrapper.
8. **Builder** (`src/apple/builder.ts`). Rewrite the steps according to §2.7: campaign body (`adAccountId` has to be passed in, since `AppleApi` doesn't know it), ad group at `/v1/adgroups` with `campaignId`, `pricingModel: "CPT"` and `bidStrategy.bid`, then `bulk-create` keywords with `status: "ENABLED"`, then a creative for every ad (DEFAULT or CUSTOM product page), then `POST /v1/ads` with `{adGroupId, creativeId, name, status}`. Remove `cpaGoal`, or map it to `bidStrategy MAX_CONVERSIONS/INSTALL`, which needs an automated ad group. Note that only one ENABLED ad is allowed per ad group. The builder's own UI value "SEARCH_RESULTS" has to map to `DEFAULT_PRODUCT_PAGE`.
9. **Tests and MSW.** In `test/msw/handlers/apple.ts`:
   - Set `AP = https://api.ads.apple.com/v1`.
   - Replace `apList` GET paging with a `POST .../query` handler that reads `{pagination:{offset,pageSize}}` and returns `{result, pagination:{offset,pageSize:<returned>,totalCount}}`.
   - Use the v1 ACL shape, and add a `GET /v1/ad-accounts/:id` fixture.
   - Change `apCampaign` to `dailyBudget.value`, `promotedObjectId` and `displayStatus`.
   - Change `apAdGroup` to `pricingModel: "CPT"` and `bidStrategy`. Change `apAd` to `creativeId` and drop `creativeType`.
   - Give the report fixture `result.rows[].granularMetrics[]`.
   - Update the v1 paths in `apCreate`.
   - Update `test/unit/apple.test.ts` assertions (the header value, unwrapped PUT bodies, keyword status ENABLED, the 90-day split) and the contract snapshot in `test/contract/__snapshots__/builder-contract.test.ts.snap`.
10. **Optional:** honour `RateLimit-Remaining`/`Reset` and `Retry-After` on 429, and add an AD_GROUP-level report (§3).

### Open questions (not verified against a live account)
- Whether stored v5 orgIds really work as v1 `adAccountId`. The PDF mapping table says yes; test with one real account.
- Whether report Money `amount` is a string (web docs) or a number (PDF example). Parse both.
- What happens with DAILY granularity on a one-day range.
- Whether `PHRASE` is accepted for App Store keywords.
- Whether an ad can be created straight after its creative while the creative is still `PENDING`.
- Which error envelope a 404 actually returns: `{error:{code,message,details}}` or `{error:{errors:[...]}}`.
- Whether report filters accept `IN` for `campaignId`, and whether `/v1/creatives/query` can filter on `id`.
- Whether campaign create really needs both `startTime` and `endTime` (the two doc pages conflict).
- That v5 `avgCPT` and `avgCPM` were renamed to `cpt` and `cpm`. The v1 names are confirmed; the rename itself is inferred, because Apple publishes no explicit rename table.
