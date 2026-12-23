# Overview: har platform ke apne metrics (Google Ads "Modify metrics" jaisa) — plan

> Status: **plan, approval ka intezaar**. Code abhi shuru nahi hua.
> Research (official docs aur code se): [overview-metrics-research/](overview-metrics-research/) mein teen files hain: `research-code.md`, `research-google-meta.md`, `research-other-platforms.md`.

## 1. Kya banana hai

Overview par Platform = **Google Ads** chunne par:
- Upar ke metric cards aur graph, **Google Ads ke apne metrics** se bane hon (Clicks, Impressions, Avg. CPC, Cost, CTR, Interactions, Interaction rate, Conversions, Cost / conv., Conv. rate, Conv. value, Conv. value / cost, Search impr. share, Phone calls…), naam aur formula wahi jo Google Ads mein hain.
- Ek **"Modify metrics"** button: side panel khule, jisme search box, collapsible groups (Recommended, Performance, Conversions, Conversion Value, Competitive Metrics, Call details), har metric ka checkbox, aur right side **"Your columns"** list (drag karke order badlo, ❌ se hatao), neeche **Apply / Cancel**.
- Jo cards user ne chune, sirf wahi dikhein. Baaki hat jaayein. Wapas jodna bhi wahi se.
- **Conversion actions** (account ke apne naam, jaise "Phone Call Click", "WhatsApp Click") aur **Conversion categories** (Purchases/Sales, Leads, Sign-ups…) ki lists bhi, jaise Google mein.
- Meta chunne par **Meta ke apne** metrics (Results, Cost per result, Reach, Frequency, CPM, Link clicks, ROAS…), aur isi tarah har platform ke apne naam aur formula.
- "All platforms" par abhi jaisa common set, wo bhi customize ho sake.
- Pura look **hamari theme** ka (surface-card, `type-kpi`, `--primary`/`--chart-*` colours), Google ka copy nahi.

## 2. Research se mili asli baatein (jo plan ko decide karti hain)

**Data abhi kya hai.** `metrics_daily` mein sirf: impressions, clicks, spend, conversions, conversionValue, videoViews, reach (sirf Meta). Overview ke 8 cards hard-coded hain aur sab platforms ke liye same. Koi per-platform metric registry nahi hai.

**Isliye sabse bada kaam naya data laana hai:**
- **Google** ab interactions, interaction rate, impression share, phone calls, all conversions, aur per-conversion-action/category nahi laata.
- **Meta** `actions` ka sirf pehla purchase aur pehla lead leta hai, dono jodkar "conversions" banata hai (ye Meta ke "Results" se alag hai). Frequency, link clicks, video, ROAS nahi rakhta.
- **Amazon, Spotify, Criteo, The Trade Desk, Yahoo DSP, Shopify** ke connectors abhi koi metrics nahi laate (stub). **X, Apple, Taboola, Outbrain** sirf campaign level.
- Naye fields purane din nahi bharte. Pehle sync mein 90 din, baad mein sirf pichhle 7 din. History ke liye backfill chahiye, aur UI missing din ko "0" nahi dikha sakti.

**Formula milan (important):**
| Metric | Google ka formula | Hamare paas abhi |
|---|---|---|
| Conv. rate | conversions / **interactions** | conversions / clicks |
| Avg. CPC | **click ka cost** / clicks | spend / clicks |
| Cost / conv. aur Conv. rate | un clicks ko chhodta hai jinka conversion track nahi ho sakta | seedha total |
| Search impr. share | alag se Google deta hai, jod nahi sakte, denominator pata nahi | nahi hai |
| "Actual ROAS" | Google ka koi column definition nahi; conv. value / cost, percent mein | roas = value/spend (x) |
| Meta "Results" | har ad set ke goal par depend, alag types jod nahi sakte | purchase + lead jod diya |

**Do tarah ke metrics:**
1. **Additive** (jodne wale): clicks, impressions, cost, conversions, interactions… Din-din store karo, ratios (CTR, CPC, CPA, ROAS) dikhate waqt sum se nikalo. Platform ke number se match hota hai.
2. **Non-additive** (jod nahi sakte): Google impression share, Meta reach/frequency, uniques. Inhe **chune hue date range ke liye platform se live** mangna padega, range ke hisaab se cache karke.

**Jo research mein mile existing bugs/risks (is feature se alag, par dhyan dene wale):**
- **Apple Ads:** abhi wali API (Campaign Management v5) **26 Jan 2027** ko band ho rahi hai. Platform API par jaana hoga, warna Apple sync ruk jaayega. Ye is plan se alag urgent kaam hai.
- Pinterest 3-sec video views galat field se (unpaid views gin raha). Taboola "impressions" UI ke "Impressions" se alag. Outbrain conversions sirf click-through. X ke conversions hamesha 0. Google video views ka field naam badal gaya (`video_trueview_views`). Google Ads API v25 → v26 aur Meta v26 → v27 upgrade baaki.
- Meta: alag-alag attribution settings wale ad sets mil jaayein to account/campaign level par conversions aate hi nahi; ad set level se jodna hoga.

## 3. Design

### 3.1 Metric registry (ek jagah, sab use karein)
`packages/shared/src/platform-metrics.ts`:
- Har platform ke liye **groups** aur **metrics**: `key`, platform ka apna `label`, `format` (number/money/percent/ratio), `kind` (`counter` | `ratio` | `live`), ratio ka `numerator`/`denominator` formula, `levels` (campaign/ad group/ad), `hint`.
- Common keys (impressions, clicks, spend, conversions, conversionValue…) sab platforms mein same key, par naam platform ka: Snapchat "Swipe Ups", Apple "Taps / TTR / Avg CPT", Pinterest "Pin clicks", Criteo "Displays / Sales / CPO", Amazon "Orders / ACOS".
- Purane keys (`spend`, `roas`, `cpa`…) chalte rahenge, taaki purane Reports aur Data Studio documents na tootein. Abhi `deriveMetrics` (`packages/shared/src/metrics.ts`) aur labels ke 5 duplicate jagah hain: sab isi registry se aayenge.
- Dynamic lists (conversion actions/categories) registry mein "dynamic group" hongi, jinki items DB se aayengi.

### 3.2 Storage
1. `metrics_daily` mein **`extra Json?`**: additive counters ka map (jaise `interactions`, `allConversions`, `phoneCalls`, `linkClicks`, `videoP25`, `results`…). `null` = "abhi pata nahi/sync nahi hua", `0` = asli zero. Isse har naye metric par migration nahi lagegi. SQL sum `sum((extra->>'key')::numeric)`.
2. **`metric_daily_actions`**: din × conversion action (Google) / action type (Meta): `actionKey`, `name`, `category`, `conversions`, `conversionValue`, `allConversions`. Google ke picker mein per-action sirf conversions aur value hain, isliye itna kaafi hai.
3. **`conversion_action_defs`**: account ki conversion actions ki list (naam, category, status, primary-for-goal), roz sync. Campaign builder (`packages/connectors/src/google/builder.ts`) mein query pehle se hai, wahi reuse.
4. **`metric_range_cache`**: live metrics ke liye (adAccount, platform, level, from, to, key, value, fetchedAt), TTL kuch ghante, kal-aaj ke range ka kam.
5. **`overview_layouts`**: (userId, workspaceId, platform) → `cards[]`, `graph[]`, `updatedAt`. Pehle per-user (abhi koi user preference store hi nahi hai; `NotificationPreference` jaisa pattern).

### 3.3 Sync (connectors)
- Har connector ke `ExternalMetricRow` mein `extra` aur `actions[]` aayenge; sync ke raw upsert SQL mein `extra` ko **merge** karna hoga (purane keys na mitein).
- Rolling re-sync: Google pichhle 30 din (conversion click date par badalte rehte hain), Meta pichhle 28 din.
- **Backfill job** per account (90 din tak, quota dekhkar, dheere-dheere). Jab tak backfill pura nahi, card par "Data <date> se" note, graph mein missing din gap, 0 nahi.
- Quota: Google ke liye ~4–6 queries per account per din (Basic access kaafi). Meta mein async report jobs ki limit (10 per account per din) ke andar.

### 3.4 API
- `GET /workspaces/:id/overview?platform=&metrics=a,b,c&graph=x,y` : sirf chune metrics ka total, compare, series, platform breakdown (registry se compute; live metrics cache se).
- `GET /workspaces/:id/overview/catalog?platform=` : us platform ka catalog + dynamic lists (conversion actions/categories) + har metric ki "data available from" tarikh.
- `GET/PUT /workspaces/:id/overview/layout?platform=`.
- Platform filter ab URL mein (`?platform=google`), reload par bhi rahe. `/overview` endpoint rahega, Data Studio engine par nahi jaayenge (research: plan gating, revoked connections ka farq, aur breakdown/top campaigns nahi milte).

### 3.5 UI
- **`MetricPicker`** (Sheet): search (command), collapsible groups (Radix collapsible), checkbox, "Select all / Clear all" per dynamic list, right side **Your columns** (`motion` ka `Reorder`, keyboard se bhi move: Space + arrows), Apply / Cancel, "Reset to recommended". Naya dependency nahi.
- **KpiCard** pehle se kisi bhi metric key par chalta hai: bas list data-driven.
- **PerformanceChart** data-driven rewrite: max 4 series, alag units hon to left/right axis (Google jaisa), compare line, hover.
- Empty/loading states: "Sync ho raha hai", "Is platform ke liye ye metric nahi hai", live metric fail hone par card par "abhi nahi aa saka, dobara try".
- Client portal / CLIENT role: layout badalne ka option nahi, default set dikhe.

### 3.6 Fidelity ka tareeka
Har metric ke liye registry mein platform doc ka link aur formula. Unit tests mein fixtures (platform ke asli report numbers) se compare. Jo metric exactly reproduce nahi ho sakta (Google cost/conv. aur conv. rate ka untrackable-click wala hissa, impression share), registry mein `exact: false` ya `live` mark, aur tooltip mein sach likha ho.

## 4. Phases (is order mein)

| Phase | Kya | Size |
|---|---|---|
| **0. Foundation** | Registry, `extra` column, layout table + API, `MetricPicker`, data-driven cards aur chart, URL mein platform. Abhi ke 7 counters se **sab platforms** par kaam, har platform ke naam ke saath. Customize ka poora flow isi se milega | L |
| **1. Google Ads full** | Interactions, interaction rate, avg CPC (click cost), all conv., phone calls, per-action/category lists, conv. value / cost, actual ROAS, impression share (live) | L |
| **2. Meta full** | Results/Cost per result, link clicks, landing page views, video quartiles, ROAS, custom conversions, frequency/reach (live), conversions ka purchase+lead jodna theek karna | L |
| **3. Full-fidelity baaki** | LinkedIn, Microsoft, Snapchat, Pinterest, Reddit (TikTok jab unhide ho) | L |
| **4. Chhota catalog + extras** | Apple (API migration pehle), X, Taboola, Outbrain, Quora; upar likhe connector bugs | M |
| **5. Stub connectors** | Criteo, Spotify, Amazon, Yahoo DSP, The Trade Desk: pehle connector asli banega, phir common catalog. Shopify ad platform nahi, isliye alag | L |

Har phase ke baad usi phase ka testing guide aur live release alag ho sakta hai. Phase 0 ke baad hi user ko picker dikh jaata hai.

## 5. Tests
- Registry: har formula fixture se, purane keys ka backward compat, labels ka duplicate na rehna.
- Connectors: har platform ke naye fields ka parsing, micros/cents unit conversion (Snapchat, Reddit, Pinterest), Spotify ke `-5` ko missing maanna.
- Integration: `/overview` metrics/platform param, layout save/permissions, live cache, backfill ke baad missing-vs-zero, FX totals.
- Web: picker (search, select, reorder with keyboard, Apply/Cancel, reset), cards aur chart, platform URL.
- Browser check Phase 0 aur har phase ke baad; purani `dashboard-cards`, `format`, `campaigns` tests update.

## 6. Risks
1. Naye fields har platform ke API par; kuch docs fetch nahi ho paye (Snapchat, Microsoft, Pinterest, TikTok, X, Reddit, Quora): unke field naam live account par pehle verify honge, "UNVERIFIED" research file mein marked.
2. Backfill ka quota aur samay.
3. Meta "Results" aur mixed attribution; Google fractional conversions jo 90 din tak badalte hain: ye platform ke apne UI se bhi thoda alag dikh sakta hai jab tak sync na ho.
4. Mixed units ka chart.
5. Purane saved Reports/Studio documents ke metric keys.
6. Live metrics API calls se Overview dheema na ho: cache aur loading state.

## 7. Aapse chahiye (faisle)
1. **Layout kiska?** Hamari sifarish: pehle **har user ka apna**, baad mein "workspace ka default" (Owner/Admin).
2. **Order theek hai?** Phase 0 (sab platforms par picker) → Google → Meta → baaki.
3. **Impression share jaise live metrics** ke liye extra API calls chalenge (cache ke saath). Theek?
4. Kya yehi picker **Campaigns table ke columns** mein bhi chahiye (Google Ads mein wahi panel table ke liye bhi hai)? Hamari sifarish: pehle Overview, baad mein wahi registry table mein.
5. **Apple Ads API migration** (26 Jan 2027 deadline) alag urgent kaam ki tarah chalayein?
