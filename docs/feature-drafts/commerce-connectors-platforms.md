# Draft: Shopify LTV, Looker Studio, Zapier / Make aur naye ad platforms (Reddit, Quora)

Ye `docs/FEATURES.md` mein jodne ke liye draft hai (usi format mein). Suggested jagah: **B** (Analyze) mein "LTV & true ROAS", Integrations ke saath Looker/Zapier/Make, aur platforms wale hisse mein Reddit/Quora.

---

### B-LTV. Shopify orders → LTV aur true ROAS
**Kya hai:** Shopify store ke orders aur refunds app mein aate hain aur har order us campaign ko credit hota hai jo customer laaya. Phir har campaign aur platform ke liye **first-order ROAS** ke saath **30 / 90 / 180 din ka LTV ROAS** dikhta hai, yaani customer ne pehle order ke baad kitna aur kharida. Repeat purchase rate, cost per customer, aur cohort table (pehle order ka mahina × channel) bhi. Refund hamesha minus hota hai.
**Kahan milega:** Sidebar → Analyze → **LTV & true ROAS** (`/w/<id>/ltv`, `data:view`). Upar date range; neeche:
- Headline numbers: New customers, Cost per customer, First-order ROAS, 30/90/180-day ROAS, repeat rate, refunds, aur kitne customers kis tareeqe se credit hue.
- **Return on ad spend over time** table: Campaigns / Platforms / Channels toggle. Jis ratio ke saath `*` hai wo abhi badh raha hai (sab customers ko utne din nahi hue).
- **Cohorts**: har mahine ke naye customers, month 0, +1 … +5 tak per-customer net revenue (jitna gehra rang, utna zyada) aur repeat %.
- **Stores** card: har store ka sync status, **Sync now**, "Send purchases to Meta and Google" switch, aur **Discount codes** (code → campaign link). Ye teeno `integrations:manage` wale log hi badal sakte hain.
- Koi store nahi to "Connect Shopify" aur **Try a sample store** button.
**Kaise kaam karta hai:**
- **Sync:** Shopify Admin **GraphQL API 2026-10**, `orders(query: "updated_at:>=…", sortKey: UPDATED_AT)`, 50 orders ek page, cursor 5 min overlap ke saath (koi order chhoot na jaaye). Worker job `shopify-tick` har 30 min. Pehla bada sync kai runs mein poora hota hai (har run 60 pages, cursor page-by-page save).
- **Webhooks:** pehle sync par `orders/create`, `orders/updated`, `refunds/create` apne aap register hote hain (`webhookSubscriptionCreate`). Address `SHOPIFY_WEBHOOK_URL`, warna `<OAUTH_REDIRECT_BASE ya WEB_URL>/api/webhooks/shopify`. Har webhook ka **HMAC** (`X-Shopify-Hmac-Sha256`, raw body ka base64 HMAC-SHA256, app secret se) check hota hai; galat → 401. `X-Shopify-Webhook-Id` se dedupe, yaani Shopify ka retry dobara apply nahi hota. Process fail ho to 500, receipt hat jaati hai aur Shopify ka retry chalega. Purani copy (late webhook) kabhi naye data ko overwrite nahi karti (`updated_at` compare).
- **Privacy webhooks:** `customers/redact` (email hash aur customer link hata deta hai), `shop/redact` (store ke saare orders delete), `customers/data_request` (sirf email hash rakhte hain, kuch dena nahi).
- **Attribution (sabse mazboot pehle):**
  1. Landing page ke ad tags: `utm_id` ya `utm_campaign` workspace ke kisi campaign ke id ya naam se match (Meta/LinkedIn naam likhte hain, Google `{campaignid}`).
  2. Click id (gclid/gbraid/wbraid, fbclid, msclkid, ttclid, li_fat_id, rdt_cid, twclid, epik, ScCid, qclid): platform pakka; campaign tab jab tracked site ne wahi click id kisi campaign tag ke saath dekha ho.
  3. **Discount code** jo team ne kisi campaign se link kiya.
  4. **Same person on the tracked site:** order ka email hash `SiteIdentity` mein mila, aur us visitor ki order se pehle (30 din ke andar) aakhri paid visit ka campaign.
  5. Bas paid tags (campaign pata nahi) → sirf platform.
  Baaki: organic / social / email / referral / direct (site analytics wala `channelOf`). Order data Shopify ke `customerJourneySummary` (last visit, phir first visit) se aata hai; webhook mein `landing_site` / `referring_site`.
- **First order:** har customer (Shopify customer id, warna email hash) ka sabse pehla asli order (test nahi, cancelled nahi). Pehle wala order baad mein aaye to dobara calculate hota hai.
- **Report math:** range mein jinka **pehla order** hua wo "new customers"; unke 30/90/180 din ke andar ke saare orders (net of refunds, workspace currency mein FX ke saath) LTV. Spend `MetricDaily` se, same range. Pure functions `packages/shared/src/shopify-ltv.ts` (`attributeOrder`, `computeLtv`, `computeCohorts`).
- **Purchase conversions (optional, default off):** switch on ho to har paid order Meta aur Google conversion destinations ko **Purchase** event ki tarah value ke saath jaata hai, usi outbox se jisse lead stages jaate hain. Event id = Shopify order id, isliye pixel agar order id ko eventID bhejta hai to Meta ek hi ginta hai; pehle se same id ka event ho to dobara nahi banta. Google ko gclid chahiye (warna skip). Refund aane par Google ko same order id ka restatement (`adjust_order_id`) naye net value ke saath; Meta mein bheja event badal nahi sakte. Sirf 7 din (conversion window) ke andar ke orders.
- **Sample store:** **Try a sample store** ek DEMO Shopify connection (`ashniva-retail.myshopify.com`) banata hai jisme ~210 din ke generated orders hote hain (workspace ke campaigns ke UTM ke saath, repeat customers, discount code, kuch refunds). "Remove sample data" ke saath hat jaata hai.
**Setup chahiye:**
- Existing `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` (secret hi webhook HMAC key hai).
- Optional `SHOPIFY_WEBHOOK_URL` (public **HTTPS** address; localhost par Shopify webhook register nahi karega, tab sirf 30-min sync chalega aur store card par "webhooks off" dikhega).
- App scopes ab `write_marketing_events,read_orders,read_customers`. **Pehle se connected stores ko reconnect** karna padega (store card par red message dikhega).
- `read_orders` sirf pichhle **60 din** ke orders deta hai; purana data chahiye to Shopify Partner dashboard mein `read_all_orders` approval lena hoga. Order email / customer ke liye Shopify ka "protected customer data" access (Level 1/2) bhi app ke liye approve hona chahiye.
- Worker chalna chahiye (`shopify-tick`).
**Kaise test karein (local):**
1. `pnpm exec vitest run --project integration test/integration/shopify-ltv.int.test.ts` (signed webhooks, dedupe, refunds, privacy, attribution ke chaaron tareeqe, report numbers, cohorts, Purchase conversions + Google restatement, sample store).
2. App mein: Integrations → **Load sample data** (Meta/Google campaigns ke liye) → sidebar **LTV & true ROAS** → **Try a sample store** → date range "Last 180 days" ya usse lamba → table mein Campaigns/Platforms/Channels toggle karke dekho, cohort table bharti hai.
3. Stores card → Discount codes → `FESTIVE15` ko kisi campaign se link → Save → us code wale bina-tag orders us campaign par aa jaate hain.
4. Connector unit tests: `pnpm exec vitest run --project unit packages/connectors/test/unit/shopify-orders.test.ts`.
**Limits:**
- Spend ka range aur acquisition ka range ek hi hai; 180-day ROAS ke liye kam se kam 180 din purana range chuno, warna `*` (abhi badh raha).
- Multi-store workspace mein ek hi insaan do stores par do alag customer maana jaata hai.
- Order ki value Shopify `totalPriceSet` (shop currency, tax + shipping ke saath) hai; margin/COGS nahi ghatate.
- Asli Shopify store par test nahi hua; GraphQL aur webhooks MSW mock ke saath.

### I-LOOKER. Looker Studio connector
**Kya hai:** Looker Studio (Google) mein Ashniva ka data source: campaigns by day, leads, website traffic by day aur Lead ROI.
**Kahan milega:** Repo mein `integrations/looker-studio/` (`appsscript.json`, `Code.gs`, README). API: `/api/v1/workspaces/<id>/looker/{campaign_daily,leads,site_daily,lead_roi}`.
**Kaise kaam karta hai:**
- Apps Script **Community Connector**, auth type KEY: user apna **Developer API key** (`ak_live_…`) daalta hai; `/api/v1/me` se check.
- Config: workspace id, dataset, "Include lead contact details" (default off), optional API address.
- Saare endpoints **read-only**, key ki organization tak simit, `from`/`to` (max 3 saal), `page_size` (max 5,000) aur `cursor` → `next_cursor`. Connector cursor follow karta hai, 429 par 2 sec ruk kar retry.
- `leads` mein naam/email/phone sirf `include_pii=true` par. Paise workspace currency mein jab FX rate ho (`currency` column).
- Same key check jo public API ka hai: Agency plan (`public_api`), revoked key 401, locked org 402. 120 req/min per key.
**Setup chahiye:** Settings → Developer API → key. Apps Script project mein dono files paste, `urlFetchWhitelist` / `DEFAULT_BASE_URL` apne API address par, Deploy → Looker Studio deployment id (README mein steps).
**Kaise test karein (local):**
1. `pnpm exec vitest run --project integration test/integration/looker-api.int.test.ts`.
2. curl: `curl -H "Authorization: Bearer ak_live_…" "http://localhost:4100/api/v1/workspaces/<id>/looker/campaign_daily?from=2026-10-01&to=2026-10-31&page_size=2"` → `data` aur `next_cursor`.
3. Asli Looker Studio ke liye API ko public tunnel chahiye (Apps Script localhost tak nahi pahunchta).
**Limits:** `site_daily` ke visitors sirf ek din mein unique hain. Connector Google ke Partner gallery mein publish nahi hua (apna deployment banana padta hai).

### I-ZAP. Zapier / Make (REST hooks, polling, actions)
**Kya hai:** Zapier/Make ko events bhejna aur unse leads banwana/badalwana. Events: `lead.created`, `lead.status_changed`, `lead.won`, `conversion.sent`, `alert.fired`. Actions: **Create lead**, **Update lead status**.
**Kahan milega:** API `/api/v1/hooks` (POST subscribe, GET list, DELETE `/hooks/:id`), `/api/v1/events/:event` (polling), `POST /api/v1/workspaces/:id/leads`, `PATCH /api/v1/leads/:id/status`, `GET /api/v1/me`. Zapier app skeleton `integrations/zapier/` (Platform CLI, `zapier-platform-core` 19.3.0), Make guide `integrations/make/README.md`.
**Kaise kaam karta hai:**
- **Subscribe:** `{target_url, event, workspace_id?, source?}`. URL https aur public hona chahiye (private IP/localhost mana). Target URL encrypted save hota hai; signing **secret sirf ek baar** response mein. Org mein max 100 active subscriptions.
- **Events kaise pakde jaate hain:** worker job `hooks-tick` har minute har subscription ke cursor ke baad ke naye rows padhta hai (leads `createdAt`, `statusUpdatedAt`, Won, `ConversionEvent.sentAt` status SENT, in-app notifications). Isliye koi purana code path nahi badla. Har event ka stable id (jaise `lead.won:<lead id>`), ek subscription par ek hi baar (`HookDelivery` unique). Alert har recipient ke liye alag notification hota hai, par event ek hi jaata hai.
- **Delivery:** JSON `{id, event, occurred_at, workspace_id, data}` POST, headers `X-Ashniva-Timestamp`, `X-Ashniva-Signature: sha256=<HMAC("<timestamp>.<body>")>`, `X-Ashniva-Event`, `X-Ashniva-Delivery`. Redirect follow nahi, DNS se private address check (SSRF). Retry 1, 5, 30 min, 2 h, 6 h ke baad (6 attempts), phir FAILED. **410 Gone** = subscription band. 100 baar lagatar fail = band. Key revoke = uski subscriptions band. Plan lock / downgrade mein kuch collect ya send nahi hota.
- **Polling:** `GET /events/lead.created?workspace_id&limit` newest first (30 din tak), Zapier ka "Test trigger" isi se.
- **Create lead:** CRM webhook wala hi intake (`ingestLeads`), workspace ka ek "Zapier / Make (Developer API)" lead source apne aap banta hai. Same id/email/phone dobara → update. Spam check, routing, conversions sab waise hi.
- **Update lead status:** app ke PATCH jaisa hi asar: audit log (`via: API key <naam>`), first contact, conversions queue, value update.
- Hook payload mein lead ka naam/email/phone hota hai (receiver org ka apna Zap hai).
**Setup chahiye:** Agency plan + Developer API key. Worker chalna chahiye (`hooks-tick`). Zapier app: `cd integrations/zapier && npm install && npx zapier-platform-cli@19 push` (README).
**Kaise test karein (local):**
1. `pnpm exec vitest run --project integration test/integration/zapier-hooks.int.test.ts` (auth, subscribe validation, signed delivery, backoff, 410, revoke, saare 5 events, polling, actions).
2. `cd integrations/zapier && node --test test/` (trigger/action definitions).
3. Haath se: webhook.site jaisa receiver lo → `POST /api/v1/hooks` (curl, README) → Leads mein ek test lead banao → ek minute mein receiver par signed JSON.
**Limits:** Events max ~1 minute late (polling based). Zapier app Zapier par publish/review nahi hua. Make ka native app nahi, Webhooks + HTTP modules se. `lead.status_changed` note ya value badalne par bhi aata hai (status field payload mein dekho).

### I-PLAT. Naye ad platforms: Reddit, Quora (Pinterest aur X pehle se)
**Kya hai:** Integrations mein **Reddit Ads** aur **Quora Ads** connect karke campaigns, ad groups, ads aur daily metrics sync. Pinterest (API v5) aur X (Ads API v12) pehle se poore the (OAuth, sync, metrics, pause, budget, builder) — unme kuch nahi badla, bas checklist mein confirm kiya.
**Kahan milega:** Integrations page ke platform list mein (Reddit laal "R", Quora "Q"); Leads/Formats ke Social group mein; Campaigns table mein.
**Kaise kaam karta hai:**
- **Reddit (Ads API v3, `https://ads-api.reddit.com/api/v3`):** OAuth `reddit.com/api/v1/authorize` (`duration=permanent`, scopes `adsread adsedit`), token Basic auth se, refresh par purana refresh token rehta hai. Accounts: `/me/businesses` → `/businesses/{id}/ad_accounts`. Structure: campaigns / ad_groups / ads (`next_url` paging, sirf ads-api host). Metrics: `POST /ad_accounts/{id}/reports` (CAMPAIGN_ID/AD_GROUP_ID/AD_ID + DATE breakdown, 31 din ke tukde, account time zone); spend microcurrency ÷ 1e6, purchase value cents ÷ 100. **Pause/resume:** `PATCH /campaigns/{id}` `configured_status`. **Budget:** sirf CBO campaign (goal_type DAILY_SPEND) par `goal_value` (micros); warna saaf error "budget ad group par hai".
- **Quora (Ads API v0, `https://api.quora.com/ads/v0`):** sirf **read-only**. OAuth `quora.com/_/oauth/authorize`, scope `ads_read`. Accounts `/accounts`, structure aur metrics `/accounts/{id}` report se (level CAMPAIGN / AD_SET / AD, granularity DAY). **Pause aur budget UNSUPPORTED** (Quora ka public write API hi nahi) — app 422 ke saath "Quora Ads Manager mein badlo" batata hai. Catalogue description mein bhi likha hai.
- Dono ke sample accounts (demo-reddit-3010, demo-quora-3011), builder specs (campaign banana platform ke Ads Manager mein, API se nahi).
**Setup chahiye:**
- `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` — reddit.com/prefs/apps par "web app", redirect `<web>/api/oauth/reddit/callback` (Quora: `<web>/api/oauth/quora/callback`). Reddit Ads API access ke liye Reddit se approval (Ads API access form) chahiye.
- `QUORA_CLIENT_ID`, `QUORA_CLIENT_SECRET` — Quora Ads ka reporting API **partner-only** hai; Quora account manager se access maangna padta hai.
- Pinterest: `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET` (Standard access). X: `X_CONSUMER_KEY`, `X_CONSUMER_SECRET` (Ads API access form approved).
- Ye keys Admin console (platform settings) se bhi daal sakte hain.
**Kaise test karein (local):**
1. `pnpm exec vitest run --project unit packages/connectors/test/unit/reddit.test.ts packages/connectors/test/unit/quora.test.ts` (fetch mock, koi asli call nahi).
2. `pnpm exec vitest run --project integration test/integration/new-platforms.int.test.ts` (catalogue, OAuth start URL, sample sync, Reddit pause/budget, Quora 422).
3. App mein: Integrations → **Load sample data** → Campaigns mein Reddit aur Quora campaigns → Reddit campaign Pause karo (chalega), Quora par Pause → error message.
**Limits:**
- ads-api.reddit.com aur quora.com ke docs automation se nahi khule; Reddit ke endpoints/fields ek public OpenAPI copy aur third-party docs se, Quora ke purane partner docs se likhe hain. Asli account par test nahi hua.
- Reddit report ka `conversion_purchase_total_value` cents mein maana hai (third-party docs ke hisaab se) — pehle asli account par check karna.
- Quora: conversions value aur video views nahi aate; campaign budget/dates sync nahi hote (report mein nahi).
- Dono ke liye campaign banana (builder se publish) nahi hai.
