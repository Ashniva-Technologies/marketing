# Ashniva Ads: har feature ki guide (product owner ke liye)

Branch `feature/tracking-phase5` · 10 Dec 2026 tak ka kaam (35 commits).
Ye guide batati hai ki product mein kya bana hai, kahan milta hai, kaise kaam karta hai aur local copy par kaise test karein.
Screen ke naam, button labels aur API ke naam English mein hi rakhe gaye hain, taaki app mein seedha dhoondh sakein.

> Purani detailed list (API endpoints ke saath) `docs/FEATURES-AND-FLOWS.md` mein hai. Ye file usse nayi hai aur baad ke saare features (tracking, attribution, audiences, exports) bhi cover karti hai.

---

## 1. Local par kaise chalaye

### Tester copy
Machine par ek alag "tester copy" hai: apna database, apna Redis slot, apne ports aur apna uploads folder. Isse developer ki copy ka data kharab nahi hota.

| Cheez | Address |
|---|---|
| Web app | http://localhost:3300 |
| API | http://localhost:4210 |
| Worker | background mein (port nahi) |

Start karne ke liye repo ke root se:

```sh
sh .data/tester/start.sh
```

Ye script kya karta hai:
1. `.data/tester/env.sh` load karta hai (tester ka database, Redis, ports, uploads).
2. `pnpm localdb:start` se local Postgres (`.data/postgres`) chalata hai.
3. `pnpm db:deploy` se database ko code ke barabar migrate karta hai.
4. API (4210), worker aur web (3300, production mode `next start`) teeno saath chalata hai.

**Ctrl+C** dabane par teeno band ho jaate hain.

Dhyan dein: web production mode mein chalta hai, yaani pehle se build hona chahiye (`apps/web/.next`). Code badla ho to developer se naya build karwa lein.

### Login
- Demo account seed script (`packages/core/scripts/seed.ts`) se banta hai: **`demo@ashniva.com` / `Demo@12345`**.
  Ye repo mein khule aam likha demo password hai, koi secret nahi.
- Demo org: "Ashniva Demo Agency", **Agency plan** (sab features on), do workspaces: "Ashniva Retail" aur "Urban Threads". Ek sample report ("Monthly performance summary") aur ek sample rule ("Pause campaigns with poor ROAS") bhi banta hai.
- Agar tester database mein demo user nahi hai, to developer tester env ke saath seed chalaye: `. .data/tester/env.sh && pnpm db:seed`.
- Naya account banane ke liye `/signup` use karein. Email setup nahi hai to verify link API console/log mein likha aata hai.
- **Platform admin** (`/admin`) sirf un emails ko milta hai jo `SUPER_ADMIN_EMAILS` mein hain. Ye value tester ki env/`.env` file mein hai; usme apna verified email daalna padega. Wahan ke passwords/keys is guide mein copy nahi kiye gaye.

### Demo data ke baare mein
- Integrations → **Load sample data** se "sample" ad accounts bante hain (Meta, Google aur doosre platforms ke nakli lekin realistic campaigns, metrics aur leads).
- Sample accounts **simulated** hain: pause, budget change, publish, Conversions test, audience sync — kuch bhi asli Meta/Google ya kisi platform ko nahi jaata. Isliye bina dar ke test karein.
- Test ke baad koi demo campaign pause kiya ho to use wapas Active kar dein.

---

## 2. Table of contents

**A. Account aur team**
- [A1. Sign up, login aur security](#a1-sign-up-login-aur-security)
- [A2. Organizations, workspaces, roles, permissions, invites](#a2-organizations-workspaces-roles-permissions-invites)
- [A3. Plans, billing aur AI tokens](#a3-plans-billing-aur-ai-tokens)
- [A4. Platform admin](#a4-platform-admin)
- [A5. Branding, Developer API keys](#a5-branding-developer-api-keys)

**B. Ad platforms aur campaigns**
- [B1. Ad platform connections (catalog)](#b1-ad-platform-connections-catalog)
- [B2. Sync](#b2-sync)
- [B3. Overview dashboard](#b3-overview-dashboard)
- [B4. Campaigns](#b4-campaigns)
- [B5. Ad formats aur campaign builder (AI fill ke saath)](#b5-ad-formats-aur-campaign-builder-ai-fill-ke-saath)
- [B6. Creatives](#b6-creatives)
- [B7. Spend & billing (spend control)](#b7-spend--billing-spend-control)

**C. Leads**
- [C1. Leads inbox, status, value, follow-up, CSV export](#c1-leads-inbox-status-value-follow-up-csv-export)
- [C2. Lead ROI](#c2-lead-roi)
- [C3. Lead intake: CRM/website webhook aur API key](#c3-lead-intake-crmwebsite-webhook-aur-api-key)
- [C4. Google Ads lead form webhook](#c4-google-ads-lead-form-webhook)

**D. Reports, alerts, automation**
- [D1. Reports](#d1-reports)
- [D2. Digests (morning/weekly)](#d2-digests-morningweekly)
- [D3. Alerts: anomaly, delivery, channels](#d3-alerts-anomaly-delivery-channels)
- [D4. Automations (rules + ask-first)](#d4-automations-rules--ask-first)
- [D5. Activity log](#d5-activity-log)
- [D6. Integrations page (overall)](#d6-integrations-page-overall)

**E. Conversions aur audiences**
- [E1. Meta Conversions API (CAPI)](#e1-meta-conversions-api-capi)
- [E2. Google offline conversions (Data Manager API + legacy)](#e2-google-offline-conversions-data-manager-api--legacy)
- [E3. Late values, restatements, value while queued](#e3-late-values-restatements-value-while-queued)
- [E4. Google request status checks aur Events log](#e4-google-request-status-checks-aur-events-log)
- [E5. Ad audiences (Meta Custom Audiences, Google Customer Match)](#e5-ad-audiences-meta-custom-audiences-google-customer-match)

**F. Site analytics**
- [F1. Website add karna aur tracker install](#f1-website-add-karna-aur-tracker-install)
- [F2. Overview, Live, Funnels](#f2-overview-live-funnels)
- [F3. Clicks & scroll heatmaps (per-ad filter)](#f3-clicks--scroll-heatmaps-per-ad-filter)
- [F4. Problems & speed](#f4-problems--speed)
- [F5. Forms](#f5-forms)
- [F6. Recordings (session replay)](#f6-recordings-session-replay)
- [F7. Returning (cohorts)](#f7-returning-cohorts)
- [F8. Ads & leads (attribution)](#f8-ads--leads-attribution)
- [F9. Multi-touch attribution (6 models + paths)](#f9-multi-touch-attribution-6-models--paths)
- [F10. Lead journey](#f10-lead-journey)
- [F11. UTM tag builder aur untagged ads](#f11-utm-tag-builder-aur-untagged-ads)
- [F12. Call aur WhatsApp tracking](#f12-call-aur-whatsapp-tracking)
- [F13. Experiments (A/B tests)](#f13-experiments-ab-tests)
- [F14. Install & goals: goals, consent](#f14-install--goals-goals-consent)
- [F15. Linked domains (cross-domain)](#f15-linked-domains-cross-domain)
- [F16. Server-side / first-party tracking (proxy secret, snippets)](#f16-server-side--first-party-tracking-proxy-secret-snippets)
- [F17. Server events endpoint](#f17-server-events-endpoint)
- [F18. Website events to Meta](#f18-website-events-to-meta)
- [F19. Bot aur spam filtering](#f19-bot-aur-spam-filtering)
- [F20. AI weekly summary](#f20-ai-weekly-summary)

**G. Client aur paisa bachana**
- [G1. Client share links (reports + lead feedback)](#g1-client-share-links-reports--lead-feedback)
- [G2. Weekly client email](#g2-weekly-client-email)
- [G3. Ad-money protection (site guard, money lost, ad vs page mismatch)](#g3-ad-money-protection-site-guard-money-lost-ad-vs-page-mismatch)

**H. Data aur platform**
- [H1. Data exports (Google Sheets, BigQuery)](#h1-data-exports-google-sheets-bigquery)
- [H2. Central Control / Theme Studio embedding](#h2-central-control--theme-studio-embedding)
- [H3. Deployment](#h3-deployment)
- [H4. Background jobs (worker)](#h4-background-jobs-worker)

[Checklist: kaunse features bane](#kaunse-features-bane--checklist)

---

## A. Account aur team

### A1. Sign up, login aur security
**Kya hai:** Account banana, login, password reset, email verify aur sessions ki suraksha.
**Kahan milega:** `/signup`, `/login`, `/forgot-password`, `/reset-password`, `/set-password`, `/verify-email`; Settings → Profile (naam, password).
**Kaise kaam karta hai:**
- Signup par user + org + pehla workspace banta hai; verify email jaata hai.
- Login par cookies: 15 min ka access token, 30 din ka refresh token. Refresh token har baar rotate hota hai; purana token dobara use hua to saare sessions band (reuse detection).
- Har request par session check hota hai. Password badalne/reset par baaki sessions band.
- Forgot password: 1 ghante ka link. Admin ke banaye accounts ko 24 ghante ka "set password" link.
- Resend verification par 60 sec cooldown.
**Setup chahiye:** Email (Admin → API keys → Email: SMTP ya Resend). Na ho to links API log mein likhe aate hain.
**Kaise test karein:** Naye email se signup → log mein verify link kholo → logout → "Forgot password" → log se reset link → naya password se login. Galat password kai baar daal kar dekho.
**Limits:** Email badalna, account delete, active sessions list — na UI, na API.

### A2. Organizations, workspaces, roles, permissions, invites
**Kya hai:** Ek org (company/agency) ke andar kai workspaces (har client/brand alag). Team members ko roles.
**Kahan milega:** Sidebar workspace switcher; Settings → Team, Workspaces, General.
**Kaise kaam karta hai:**
- Roles: **Owner** (sab, billing, org delete), **Admin** (team, integrations, workspaces, campaigns), **Manager** (assigned workspaces mein campaigns edit, leads manage/export), **Analyst** aur **Client** (sirf dekhna).
- Manager/Analyst/Client sirf assigned workspaces dekhte hain. Owner ko koi manage nahi kar sakta; Admin ko sirf Owner.
- Invite: 7 din valid, resend/revoke; member limit plan se. Ownership transfer, org leave, org delete (naam type karke).
- Workspace: naam, currency, timezone; archive/restore.
**Setup chahiye:** Invite ke liye verified email.
**Kaise test karein:** Settings → Team → invite bhejo (log se link) → doosre browser mein accept → role Client do → dekho ki edit buttons gayab hain aur sirf assigned workspace dikhta hai.
**Limits:** Theme (light/dark) sirf browser mein save hota hai.

### A3. Plans, billing aur AI tokens
**Kya hai:** Plans (Trial, Starter, Growth, Agency) limits aur feature gates ke saath; Razorpay se payment; AI tokens ka wallet.
**Kahan milega:** Settings → Billing; Settings → AI tokens; sidebar ka trial card.
**Kaise kaam karta hai:**
- Limits: Starter 1 workspace / 3 accounts / 2 members; Growth 5/15/10; Agency unlimited; Trial 14 din, Growth jaisi limits + sab features.
- Feature gates: `scheduled_reports` (Growth+, Data exports bhi isi se), `automation_rules` (Growth+), `conversions_api` (Growth+, Ad audiences bhi), `white_label` aur `public_api` (Agency/Trial; CRM lead intake bhi isi se).
- Trial/subscription khatam → org read-only (lock).
- AI tokens: har call par asli token count katta hai; packs Razorpay one-time order se.
**Setup chahiye:** Razorpay keys + webhook (`/api/billing/webhook/razorpay`), AI key (Admin → API keys).
**Kaise test karein:** Demo org Agency par hai. Naya signup karke Billing page aur upgrade cards dekho; gated feature (jaise Automations) kholo to "Upgrade" card dikhna chahiye.
**Limits:** Plan switch in-place nahi hota ("Contact us to switch"). Local par Razorpay/AI keys nahi hain, isliye payment aur AI buttons live nahi.

### A4. Platform admin
**Kya hai:** Product chalane wale (operator) ka panel.
**Kahan milega:** Sidebar → **Platform admin** (`/admin`), sirf super admin ko.
**Kaise kaam karta hai:** MRR/orgs/users/sync stats; org search; customer account banana (set-password email); plan dena (free ya paid access), trial extend/expire; AI tokens dena; sync failures; Important links (signin/signup/OAuth redirect URLs copy); **API keys & integrations** (har platform, AI, Razorpay, Email, Slack keys — encrypted, `.env` se upar, bina restart lagte hain, Test button); **Plans & pricing** editor.
**Setup chahiye:** `SUPER_ADMIN_EMAILS` mein apna verified email.
**Kaise test karein:** Admin email se login → `/admin` → ek org ka trial extend karo → us org mein dekho banner badla.
**Limits:** Keys yahan save hoti hain, par asli platform approval (App Review etc.) bahar karna padta hai.

### A5. Branding, Developer API keys
**Kya hai:** White-label (logo, colour, naam, footer) PDFs/emails/share pages par; read-only Public REST API (`/api/v1`) BI tools ke liye.
**Kahan milega:** Settings → Branding; Settings → API keys; docs `/docs/api`.
**Kaise kaam karta hai:** Logo PNG/JPG 2MB tak. API key hashed save, secret ek hi baar dikhta hai; 120 requests/min.
**Setup chahiye:** Agency plan (`white_label`, `public_api`).
**Kaise test karein:** Branding mein colour badlo → report PDF download karke dekho. API key banao → `curl -H "Authorization: Bearer <key>" http://localhost:4210/api/v1/workspaces`.
**Limits:** Public API `adAccountId`/`search` filters abhi ignore karta hai.

---

## B. Ad platforms aur campaigns

### B1. Ad platform connections (catalog)
**Kya hai:** Ad accounts ko connect karke ek jagah dekhna aur chalana.
**Kahan milega:** Sidebar → **Integrations** → "Ad platforms" aur "Ad accounts".
**App mein dikhne wale platforms (catalog):**

| Platform | Connect kaise | Note |
|---|---|---|
| Meta Ads (Facebook, Instagram, Messenger, Audience Network) | OAuth | Leads sync, billing, spend cap, CAPI, audiences |
| Google Ads (Search, Display, YouTube, Shopping, PMax) | OAuth | Developer token ab zaroori nahi |
| LinkedIn Ads | OAuth | Message ads create nahi |
| Microsoft Ads | OAuth | |
| Snapchat Ads | OAuth | |
| Pinterest Ads | OAuth | `pins:write`, `boards:write` ke liye reconnect |
| Amazon Ads | OAuth | Metrics sync nahi (spend 0 dikhega) |
| X Ads | OAuth 1.0a | |
| Apple Ads | API keys (Client ID, Team ID, Key ID, Private key) | |
| Spotify Ads | OAuth | Metrics sync nahi |
| Criteo | API keys | Metrics sync nahi |
| Taboola | API keys | |
| Outbrain | API token | |
| The Trade Desk | API token + Partner ID | Metrics sync nahi |
| Yahoo DSP | OAuth | Metrics sync nahi |
| Shopify | Store domain + OAuth | Sirf marketing event/UTM record karta hai, ad serve nahi |

Code mein hain par app mein **hidden**: TikTok (connector ready), Swiggy, Zepto, Naukri (public API nahi, "coming soon").

**Kaise kaam karta hai:** Connect → platform login → callback → tokens encrypted save → accounts list → workspace ko assign → sync. Disconnect par us connection ka data (accounts, campaigns, metrics, leads) delete. Token expire ho to status EXPIRED + alert + Reconnect.
**Setup chahiye:** Har platform ki developer app + redirect `https://<domain>/api/oauth/<platform>/callback`, keys Admin → API keys mein. Org apni khud ki platform credentials bhi de sakta hai (per-customer credentials).
**Kaise test karein:** Integrations → **Load sample data** → Ad accounts mein sample accounts aate hain → ek account ko doosre workspace mein assign karo.
**Limits:** Meta ke alawa kisi platform ka asli account se end-to-end check nahi hua. Amazon, Spotify, Criteo, Yahoo, Trade Desk ke metrics khali aate hain. Disconnect platform par access revoke nahi karta.

### B2. Sync
**Kya hai:** Platforms se accounts, campaigns, ad groups, ads, daily metrics, leads aur billing laana.
**Kahan milega:** Integrations → har connection par **Sync now**, status aur last error.
**Kaise kaam karta hai:** Worker har `SYNC_INTERVAL_MINUTES` (default 180) sab sync karta hai; running campaigns wale connections har 30 min (`SYNC_ACTIVE_INTERVAL_MINUTES`). Pehli baar `INITIAL_SYNC_DAYS`, phir pichhle 7 din. Currency ECB rates se workspace currency mein (har 6 ghante). Errors simple bhasha mein, Reconnect button ke saath. Atka hua "Queued" bhi Sync now se dobara queue hota hai.
**Setup chahiye:** Redis + worker chalna chahiye.
**Kaise test karein:** Sample connection par Sync now → status Queued → Synced.
**Limits:** 7 din se lamba sync gap ho to purane din ka data nahi bharta.

### B3. Overview dashboard
**Kya hai:** Workspace ka summary: KPIs, trend chart, platform split, top campaigns.
**Kahan milega:** Sidebar → **Overview**.
**Kaise kaam karta hai:** "What to do today" list (delivery issue, bina conversion kharch, loss, toota connection, pending suggestions + one-click pause); Profit card (Settings → General mein margin daalo → profit after ads, break-even ROAS); AI insights (tokens lagte hain); Get-started cards aur setup checklist.
**Setup chahiye:** AI ke liye AI key.
**Kaise test karein:** Date range badlo, KPI badalne chahiye; Settings → General → profit margin daal kar Profit card dekho.
**Limits:** AI insights mixed currency jod sakta hai.

### B4. Campaigns
**Kya hai:** Saare platforms ke campaigns ek table mein.
**Kahan milega:** Sidebar → **Campaigns** → campaign kholo (detail, ad groups, ads, "How it looks", Activity).
**Kaise kaam karta hai:** Filters/search/totals; Pause/Activate aur daily budget badalna platform par push hota hai, phir DB aur audit log; bulk pause/activate; AI campaign analysis; ad media view/download.
**Setup chahiye:** `campaigns:edit` permission.
**Kaise test karein:** Sample campaign pause karo → status badle → Activity log mein entry → wapas Active karo.
**Limits:** Sample par sab simulated.

### B5. Ad formats aur campaign builder (AI fill ke saath)
**Kya hai:** Har platform ka apna native creation flow (Campaign → Ad set/Ad group → Ad), live preview ke saath.
**Kahan milega:** Sidebar → **Ad formats** (gallery, har platform ka form kholta hai); Campaigns → **Create campaign** (`/campaigns/new`).
**Kaise kaam karta hai:** Platform → ad account → objective/type → form. Autosave drafts, platform limits par validation, Review screen "Fix" links ke saath, Publish → platform par create. Meta: catalog product set ads, existing Page post ads. Google: audience segments aur PMax audience signals. AI: brief se poora ad bharna (AI fill), field suggestions, keywords, audience ideas, pre-launch review.
**Setup chahiye:** `campaigns:edit`; AI key + tokens AI ke liye. Specs `packages/shared/src/builder/specs/*`.
**Kaise test karein:** Ad formats → Meta → ek format chuno → form bharo → preview badalta dekho → Review → sample account par Publish (simulated).
**Limits:** Google Video campaigns API se nahi bante (YouTube Demand Gen se). Nayi custom audience builder se nahi banti, sirf existing attach (audiences ke liye E5 dekhein). Publish ke baad local save fail ho to retry duplicate bana sakta hai.

### B6. Creatives
**Kya hai:** Image/video library.
**Kahan milega:** Sidebar → **Creatives**.
**Kaise kaam karta hai:** Drag-and-drop upload, format badges (1:1, 4:5, 9:16), local disk ya S3; video signature check.
**Setup chahiye:** S3 vars production mein (warna `.data/.../uploads`).
**Kaise test karein:** Ek image upload karo → badge dekho → builder mein pick karo.
**Limits:** Rename/tags ka UI nahi.

### B7. Spend & billing (spend control)
**Kya hai:** Mahine ka kharch, budget alerts aur platform ka spending limit.
**Kahan milega:** Sidebar → **Spend & billing**.
**Kaise kaam karta hai:** Month-to-date spend per account/platform, projection; monthly budget (worker har 15 min check → alert, optional "pause at limit"); platform spending limit (Meta spend cap, Google account budget); billing status (Meta, Google, Microsoft) + platform billing page link.
**Setup chahiye:** `campaigns:edit` / `integrations:manage`.
**Kaise test karein:** Chhota monthly budget set karo, "pause at limit" on → 15 min baad alert/pause dekho (sample).
**Limits:** Spend cap asli account par verify nahi.

---

## C. Leads

### C1. Leads inbox, status, value, follow-up, CSV export
**Kya hai:** Har source ke leads ek jagah, follow-up workflow ke saath.
**Kahan milega:** Sidebar → **Leads** → platform cards (Meta, CRM & website, aur jinke leads hain) → list → lead panel.
**Kaise kaam karta hai:** Status: NEW → CONTACTED → QUALIFIED → WON / LOST; notes; lead value (paisa); breakdowns (source, ghanta, din, campaign, cost per lead); filters. Status/value badalne se conversions (E1–E3) aur audiences (E5) update hote hain. Lead panel mein journey, intent score aur recordings (site analytics se). CSV export mein Value column.
**Setup chahiye:** `leads:manage` (status/notes), `leads:export` (CSV) — Owner/Admin/Manager.
**Kaise test karein:** Sample lead kholo → Qualified karo → value daalo → Conversions page par event dikhe → CSV export karo.
**Limits:** Asli lead sync sirf Meta (Instant Forms) se; baaki platforms "coming soon" (Google ke liye C4 webhook). Account doosre workspace mein dene par purane leads purane workspace mein rehte hain.

### C2. Lead ROI
**Kya hai:** Kaunse campaigns ache leads la rahe hain: cost per good lead, revenue, true ROAS, profit.
**Kahan milega:** Leads page → "Which campaigns bring leads worth following up" (Lead ROI) card; leads page ke platform filter ke saath chalta hai.
**Kaise kaam karta hai:** Spend + lead status + lead value jodta hai.
**Setup chahiye:** `data:view`; leads par value bharna.
**Kaise test karein:** Do leads Won karke value daalo → ROI card mein revenue/ROAS badle.
**Limits:** Value na ho to revenue khali.

### C3. Lead intake: CRM/website webhook aur API key
**Kya hai:** CRM ya website apne leads seedha workspace mein bhej sake.
**Kahan milega:** Integrations → **CRM & website leads**; leads Leads → "CRM & website" mein.
**Kaise kaam karta hai:** Har connection ki apni key (ek baar dikhti hai). `POST /api/inbound/leads` (JSON ya form, single ya batch 100 tak), key `Authorization` ya `X-Api-Key` header mein. Dobara bhejne par lead update hoti hai; Meta lead pehle se ho to copy nahi banti. Request history dikhti hai. Max 20 connections.
**Setup chahiye:** `integrations:manage`; Agency/Trial (`public_api`).
**Kaise test karein:** Connection banao → card par diya example request terminal mein `http://localhost:4210/api/inbound/leads` par chalao → History aur Leads mein lead dikhe.
**Limits:** -

### C4. Google Ads lead form webhook
**Kya hai:** Google Ads lead form extension ke leads seedhe app mein.
**Kahan milega:** Integrations → **Google Ads lead forms**.
**Kaise kaam karta hai:** URL (`/api/inbound/leads/google/<token>`) + key milte hain; Google Ads mein "Webhook integration" mein paste. Key check hoti hai, gclid lead par save hota hai (baad mein offline conversion ke kaam aata hai). Google ko hamesha 200 jawab.
**Setup chahiye:** Google Ads account mein lead form.
**Kaise test karein:** Key ke saath sample JSON curl se bhejo → lead dikhe.
**Limits:** Asli Google Ads se test lead nahi bheja gaya.

---

## D. Reports, alerts, automation

### D1. Reports
**Kya hai:** Custom report builder, PDF/CSV, schedule email, public share link.
**Kahan milega:** Sidebar → **Reports** → New / report kholo.
**Kaise kaam karta hai:** Metrics/breakdown/period/platform, period comparison, live preview; branded PDF (Hindi text bhi); schedule daily/weekly/monthly workspace timezone mein (worker har 5 min); Send now; share link `/r/<token>` bina login.
**Setup chahiye:** Growth+ (`scheduled_reports`), email.
**Kaise test karein:** Seeded "Monthly performance summary" kholo → PDF download → share link on karke incognito mein kholo.
**Limits:** Public link par viewer koi bhi date range maang sakta hai.

### D2. Digests (morning/weekly)
**Kya hai:** Roz subah 9 baje / Monday weekly summary.
**Kahan milega:** Settings → General → Digest card; Settings → Notifications switches.
**Kaise kaam karta hai:** Worker `digest-tick` (30 min) timezone dekh kar bhejta hai.
**Setup chahiye:** Email.
**Kaise test karein:** Digest on karo → agle 9 AM ke baad API log mein email.
**Limits:** -

### D3. Alerts: anomaly, delivery, channels
**Kya hai:** Kuch galat ho to batana: spend spike, kharch par conversion nahi, ad rejected/delivery issue, sync fail, login expire, site problems.
**Kahan milega:** Notification bell (footer se **Alerts** page); Settings → General (anomaly settings); Settings → **Alerts** (channels); Settings → Notifications (email prefs).
**Kaise kaam karta hai:** Anomaly har ghante; campaign mute (snooze); alert mein signed link → `/alert-action` → Pause ya 7 din mute. Channels: **Slack** (Add to Slack OAuth ya webhook URL paste), **WhatsApp** (Meta Cloud API template, +country numbers, Graph v27), **webhook** (signed); workspace aur alert type se limit, Test button, last error, max 5. Delivery SSRF-safe.
**Setup chahiye:** Slack keys (one-click ke liye), WhatsApp Business number/token/template, email.
**Kaise test karein:** Ek webhook channel banao (jaise webhook.site ya local listener) → Test → payload aaye.
**Limits:** Asli WhatsApp account se test nahi hua. Saare recipients ek `To` mein jaate hain.

### D4. Automations (rules + ask-first)
**Kya hai:** If/then rules: ROAS/CPA/CPC/CTR/spend par pause, activate, budget up/down, notify.
**Kahan milega:** Sidebar → **Automations** → New / rule kholo; suggestions Overview "today" list mein.
**Kaise kaam karta hai:** Worker har 5 min; cooldown, scope, dry-run preview, run history; templates workspace currency ke hisaab se. **Ask first** mode mein action nahi hota, suggestion banta hai (Approve/Dismiss, 7 din mein expire). AI "rule from sentence" sirf form bharta hai.
**Setup chahiye:** Growth+ (`automation_rules`), `campaigns:edit`.
**Kaise test karein:** Seeded rule kholo → Preview → Run now → history; ek rule ko ask-first karke suggestion approve karo.
**Limits:** Money thresholds currency convert nahi hote; do log saath approve karein to budget do baar badal sakta hai.

### D5. Activity log
**Kya hai:** Kisne kya badla (audit).
**Kahan milega:** Sidebar → **Activity** (Owner/Admin, `audit:view`).
**Kaise test karein:** Campaign pause karke yahan entry dekho.
**Limits:** Kuch actions raw code naam dikhate hain.

### D6. Integrations page (overall)
**Kya hai:** Ek page par: Ad platforms, Ad accounts, sample data, **CRM & website leads**, **Google Ads lead forms**, **Exports** (H1).
**Kahan milega:** Sidebar → **Integrations**.
**Kaise test karein:** Har section khul kar empty state/forms dikhne chahiye.

---

## E. Conversions aur audiences

### E1. Meta Conversions API (CAPI)
**Kya hai:** Lead ka stage badla (Qualified, Won...) to Meta ko batana, taaki Meta better log dhoondhe.
**Kahan milega:** Sidebar → **Conversions** → "Set up Conversions API" wizard; phir panel (Queued/Sent/Failed/Skipped, Events per day, Match keys, Outcome mix, Events).
**Kaise kaam karta hai:** Wizard: Meta account/dataset chuno (ya "Advanced: paste a dataset token") → har stage par kaunsa event → privacy confirm → test event (Test events code) → go live. Stage change queue hota hai, worker har 5 min bhejta hai, retries; baar baar fail ho to pause + alert. Email/phone hashed, phone country code ke saath. Phone-call leads bhi visit ke ad click se jud kar jaate hain.
**Setup chahiye:** Growth+ (`conversions_api`), `integrations:manage`, Meta connection jisme dataset ho.
**Kaise test karein:** Sample account se wizard chalao ("sample account, test is simulated") → Leads mein status badlo → kuch seconds mein Events mein row.
**Limits:** Asli Meta dataset par live events nahi bheje gaye; format official docs se milaya (10 Dec 2026).

### E2. Google offline conversions (Data Manager API + legacy)
**Kya hai:** Kaunse Google clicks (gclid) ache leads bane, Google ko batana.
**Kahan milega:** Conversions → **Google Ads** card.
**Kaise kaam karta hai:** Default **Data Manager API (recommended)**; option **Legacy Google Ads API** sirf agar Cloud project allowlisted hai (Google ne 2026 mein naye uploads band kiye). Ye choice poore workspace par lagti hai, Google customer lists (E5) bhi. Consent tickbox: sirf tab tick karein jab privacy policy cover karti ho; untick = koi consent signal nahi (EEA/UK/Switzerland mein kam use).
**Setup chahiye:** Google connection + Google Ads mein offline conversion action ("Import from clicks"); lead par gclid (tracked site ya lead form se). Google Cloud project mein **Data Manager API enabled**, OAuth consent mein scope `https://www.googleapis.com/auth/datamanager` add aur **OAuth verification**; purane users ko dobara sign in karke allow karna (card batata hai).
**Kaise test karein:** Sample Google account par card ka form bharo, save → lead Won karo → Events mein Google row (simulated).
**Limits:** Asli Google account use nahi hua; formats docs se check kiye.

### E3. Late values, restatements, value while queued
**Kya hai:** Conversion jaane ke baad lead ki value aaye ya badle to kya hota hai.
**Kaise kaam karta hai:**
- **Meta:** baad mein aayi value ek baar alag event ke roop mein jaati hai.
- **Google Data Manager:** usi transaction id se value restate hoti hai (count ek hi rehta hai). Legacy: restatement adjustment (order id se).
- **Value while queued:** event abhi queue mein hai aur value badli, to naya value hi jaata hai.
**Kahan milega:** Conversions → Events (event kholo to detail sheet).
**Kaise test karein:** Lead Won karo → event Sent hone ke baad value badlo → nayi row/adjustment dekho.
**Limits:** Asli platform par verify nahi.

### E4. Google request status checks aur Events log
**Kya hai:** Data Manager upload ke baad Google ne accept kiya ya reject, ye check karna.
**Kahan milega:** Conversions → Events (status badge, Google ka reason); Conversions → Ad audiences → sync log.
**Kaise kaam karta hai:** Worker `data-manager-tick` (15 min): upload ke ~30 min baad check, phir 1.3x backoff (max 1 ghanta gap), zyada se zyada 24 ghante. Confirm hua to failure count reset; reject to conversion Failed + Google ka reason + pause/alert. Har accepted request check hoti hai, chahe sync baad mein fail hua ho. Google request ko na jaane (NOT_FOUND) to turant band. Failed ko Retry / "Retry failed".
**Setup chahiye:** E2 jaisa.
**Kaise test karein:** Sample par status simulated; Events mein Failed row par Retry dabao.
**Limits:** Google status kitne din rakhta hai, documented nahi; hum max 24h poll karte hain (Google ka documented max) aur NOT_FOUND turant close karte hain.

### E5. Ad audiences (Meta Custom Audiences, Google Customer Match)
**Kya hai:** Leads/visitors se customer lists banakar Meta aur Google par sync karna.
**Kahan milega:** Conversions → **Ad audiences** card.
**Kaise kaam karta hai:**
- Presets: **Won customers**, **Qualified leads**, **Bad leads (exclude)**, **Visited pricing, no lead** (site path jaise `/pricing`, 1–180 din; sirf jinhone form mein email daala).
- Har 6 ghante sync (worker `audiences-tick` 30 min): sirf diff (add/remove) jaata hai, max 100,000 members, 5,000 ke chunks. 3 baar fail → pause. Google list membership 540 din; Gmail plus-suffix normalize.
- **Rejected members:** Google record index de to wahi member mark, size se bahar, details badle bina dobara nahi bhejte. Sirf count de to **verify search**: batch ko aadha-aadha karke VERIFY requests se rejected member dhoondhna (depth limit, 20/din per audience, sync ke saath kabhi nahi). Purane uploads ka order na ho to sync ke added members se rebuild, warna ek baar "unattributable" log.
- **Removal cap:** reject hua removal 3 tries ke baad chhod dete hain.
- **Consent:** Google ke liye wahi tickbox logic (E2).
**Setup chahiye:** Growth+ (`conversions_api`), `integrations:manage`/`leads:manage`, Meta/Google connection; Google ke liye Data Manager scope (E2).
**Kaise test karein:** Sample Meta account → preset "Won customers" se audience → Sync → sync log; Google wala bhi banao aur log mein status dekho.
**Limits:**
- Meta ka 100 minimum **hamara apna rule** hai.
- Verify search mein existing Customer Match members dobara bhejna Google ne saaf "harmless" nahi likha (Data Manager docs succeeded records resend karne se mana karte hain; DV360 docs kehte hain re-add membership renew karta hai) — Google se confirm karna hai.
- Count-only rejected removals: poora batch retry hota hai; jis member ka removal pehle hi ho gaya tha, uski bhi ek try lagti hai.
- Asli Meta/Google account par sync nahi hua.

---

## F. Site analytics

Sidebar → **Site analytics** (`data:view`). Tabs: Overview · Live · Funnels · Clicks & scroll · Problems & speed · Ads & leads · Returning · Forms · Recordings · Experiments · Install & goals. Upar website selector aur date range.

### F1. Website add karna aur tracker install
**Kya hai:** Apni website par script lagakar visitors track karna.
**Kahan milega:** Site analytics (pehli baar "Add the website you want to track") → **Install & goals** → "Add it to the website".
**Kaise kaam karta hai:** Naam + domain → public key → snippet `<script async src=".../api/a.js?k=<key>" ...>` `<head>` mein. Script visits, clicks, scroll, forms, errors, speed bhejta hai (`/api/collect`). Form ke email/phone sirf one-way hash; password/card fields kabhi nahi padhe jaate. "Remove this site" se collection band.
**Setup chahiye:** `integrations:manage` (Owner/Admin).
**Kaise test karein:** Site add karo (domain `localhost` ya test domain) → ek local HTML page mein snippet lagao (`http://localhost:4210/api/a.js...`) → page kholo → Live tab mein visit.
**Limits:** Script sirf site ke apne domain(s) se data leta hai; local test ke liye domain match karna padega.

### F2. Overview, Live, Funnels
**Kya hai:** Visitors, page views, sources, campaigns, devices, top pages; "What to fix next" insights; Live (pichhle 5 min); Funnel steps.
**Kahan milega:** Tabs Overview, Live, Funnels.
**Kaise test karein:** Snippet wale page ko 2–3 baar kholo, UTM ke saath bhi (`?utm_source=facebook`) → Overview mein dikhe. Funnels mein steps daal kar "Show funnel".
**Limits:** -

### F3. Clicks & scroll heatmaps (per-ad filter)
**Kya hai:** Page par kahan click hua, kitna neeche scroll hua.
**Kahan milega:** Tab **Clicks & scroll** → page chuno, device (All/Desktop/Mobile/Tablet), **ad filter** (campaign ya ad).
**Kaise kaam karta hai:** Visit ka click id (gclid, fbclid, msclkid, ttclid, li_fat_id) ya UTM se campaign/ad match karke heatmap filter.
**Kaise test karein:** Page par clicks karo, `?gclid=test` ke saath bhi → filter badal kar dekho.
**Limits:** Per-ad filter tabhi jab visit kisi synced ad se match ho.

### F4. Problems & speed
**Kya hai:** JS errors, page speed, toote hisse.
**Kahan milega:** Tab **Problems & speed**.
**Kaise test karein:** Test page mein jaan-bujh kar JS error daalo → yahan dikhe.

### F5. Forms
**Kya hai:** Har form ka analysis: kaunsa field tak log pahunche, kitna ruke, kahan chhoda.
**Kahan milega:** Tab **Forms**.
**Kaise kaam karta hai:** Sirf field naam rakhe jaate hain, typed text nahi. Form submit apne aap track.
**Kaise test karein:** Test page par form aadha bhar kar chhodo, ek baar submit karo.

### F6. Recordings (session replay)
**Kya hai:** Visit ka screen-recording jaisa replay.
**Kahan milega:** Tab **Recordings** (on karna padta hai); lead panel mein bhi.
**Kaise kaam karta hai:** Default off. Typed text hamesha hidden; mask/skip attributes; 30 din baad delete; consent decline ya Do Not Track par record nahi.
**Kaise test karein:** Recording on → page par ghoomo → list mein recording kholo.
**Limits:** Privacy policy mein batana zaroori.

### F7. Returning (cohorts)
**Kya hai:** Visitors wapas aate hain ya nahi.
**Kahan milega:** Tab **Returning**.

### F8. Ads & leads (attribution)
**Kya hai:** Kaunse ads/channels ne leads laaye; saath mein money lost, ad vs page mismatch, Tag your ads, Calls & WhatsApp cards.
**Kahan milega:** Tab **Ads & leads**.
**Kaise kaam karta hai:** Lead ka hashed email/phone visit se match karke ad/channel ko credit; won leads Meta (ad click) aur Google (gclid) ko jaate hain.
**Kaise test karein:** UTM/gclid ke saath page kholo → form mein email daal kar submit → wahi email se lead (C3 se) bhejo → yahan credit.

### F9. Multi-touch attribution (6 models + paths)
**Kya hai:** Lead se pehle ke saare visits mein credit baantna.
**Kahan milega:** Ads & leads → "Credit across every visit" (Channels/Campaigns) aur "Paths to a lead".
**Kaise kaam karta hai:** Models: **First**, **Last**, **Linear**, **Time decay** (7 din half-life), **Position** (U-shape), **Last non-direct**.
**Kaise test karein:** Ek visitor se do alag UTM visits, phir lead → model badal kar credit badalta dekho.

### F10. Lead journey
**Kya hai:** Ek lead ke saare visits/touches timeline mein.
**Kahan milega:** Leads → lead kholo → journey section.

### F11. UTM tag builder aur untagged ads
**Kya hai:** Ads ke liye sahi UTM banana, aur kaunse live ads bina tag ke hain.
**Kahan milega:** Ads & leads → **Tag your ads** ("Live ads that need tags" / "Every live ad is tagged"); Install & goals → **Tag builder**.
**Kaise kaam karta hai:** Paid visits jinme UTM nahi, tooti tags wale live ads; platform macros (LinkedIn, Snapchat ke macros docs ke hisaab se).
**Kaise test karein:** Tag builder se URL banao, copy karke page kholo → campaign column mein dikhe.

### F12. Call aur WhatsApp tracking
**Kya hai:** Call/WhatsApp link taps aur asli calls ko visits aur leads se jodna.
**Kahan milega:** Install & goals → **Call tracking**; report Ads & leads → **Calls & WhatsApp**.
**Kaise kaam karta hai:** `tel:`/WhatsApp link taps apne aap events (`call_click`, `whatsapp_click`) — goal bana sakte hain. Tracking-number pool (max 25): traffic source ke hisaab se site ka number badalta hai. Provider webhook `POST /api/inbound/calls/<token>` (Exotel, Knowlarity, Twilio, generic; Exotel Passthru GET bhi). Call ko us visit se joda jaata hai jisne pichhle 1 ghante mein wo number dekha. Calls se lead → conversion (E1).
**Setup chahiye:** Call provider se numbers + webhook URL provider mein.
**Kaise test karein:** Page par `tel:` link tap karo → event; curl se token URL par sample call log bhejo.
**Limits:** Knowlarity docs sirf partly verify hue. Exotel ke POST status callbacks mein bina timezone ka time ho to server time use hota hai. Main number par aayi calls visit se nahi judti. Asli provider account use nahi hua.

### F13. Experiments (A/B tests)
**Kya hai:** Page par text badalna, element chhupana, link badalna — variants A–D.
**Kahan milega:** Tab **Experiments** → A/B tests.
**Kaise kaam karta hai:** Status Draft/Running/Paused/Stopped; max 20 per site; goal (form_submit, call_click, whatsapp_click ya page goal); Bayesian result, 100+ visitors aur 95% probability par winner. Page max 0.3 sec hidden rehta hai jab variant lagta hai. Code add nahi hota.
**Setup chahiye:** `campaigns:edit`.
**Kaise test karein:** Test page par ek heading ka text replace karne wala test banao → Running → incognito mein kholo → variant dikhe.
**Limits:** Script async hai, isliye paint se pehle variant lagna script timing par depend karta hai. Variants consent se pehle lagte hain, par consent milne tak kuch record nahi hota.

### F14. Install & goals: goals, consent
**Kya hai:** Goals (thank-you page ya event jaise `form_submit`), custom events (`ashniva("event", ...)`), consent mode.
**Kahan milega:** Tab **Install & goals** → Goals, consent instructions, Automatic actions, Share with your client.
**Kaise kaam karta hai:** Consent attribute ke saath script tab tak record nahi karta jab tak `ashniva("consent", true)`; ek aur attribute se script khud accept/decline banner dikhata hai.
**Kaise test karein:** Consent attribute lagao → bina accept visits na aaye → accept ke baad aaye.

### F15. Linked domains (cross-domain)
**Kya hai:** Ek visitor do domains (jaise site + checkout) par ek hi maana jaaye.
**Kahan milega:** Install & goals → **Linked domains** (max 10).
**Kaise kaam karta hai:** Linked domain ke links/forms par chhota code `_ash` lagta hai (2 min valid), naya page use address se turant hata deta hai. Server-signed token public endpoint se aata hai.
**Kaise test karein:** Do local hostnames (jaise `a.test`, `b.test`) link karke beech mein click karo → ek hi visitor.
**Limits:** Linker tokens public endpoint se aate hain (≤30 min valid, sirf site ke apne domains par).

### F16. Server-side / first-party tracking (proxy secret, snippets)
**Kya hai:** Script aur data apne domain ke path (jaise `/_a`) se, taaki ad blockers/Safari limits kam rokein.
**Kahan milega:** Install & goals → **Server-side tracking** → "1." section: path, snippets **Nginx**, **Apache**, **Cloudflare Worker**, **Vercel / Next.js**; proxy secret; ya proxy ke fixed IPs.
**Kaise kaam karta hai:** Proxy `a.js`, `r.js`, `collect` aage bhejta hai aur header mein **proxy secret** bhejta hai, taaki asli visitor IP pata chale. First-party cookie `_ash_vid`. Secret ek baar dikhta hai; naya banao to purana band.
**Setup chahiye:** Site ke server/CDN par proxy config.
**Kaise test karein:** Local Nginx se snippet chalao → naye tag se visit → Live mein dikhe.
**Limits:** Nginx, Apache aur Worker code locally test hue; Worker Node par chala, asli Cloudflare par nahi. Next/Vercel rewrites secret header nahi bhej sakte, isliye wahan visitor IP unknown rehta hai.

### F17. Server events endpoint
**Kya hai:** Backend khud pageview/lead/purchase bheje.
**Kahan milega:** Server-side tracking → "2. Events from your server".
**Kaise kaam karta hai:** `POST /api/collect/server` secret ke saath, max 50 events, `_ash_vid` cookie, IP, browser ke saath; script ke events jaise gine jaate hain aur Meta ko bhi (F18). `GET /api/collect/id` visitor id.
**Kaise test karein:** Card ka example curl chalao → Overview mein event.
**Limits:** Secret sirf server par rakhein.

### F18. Website events to Meta
**Kya hai:** Website ke leads, purchases, sign-ups, call/WhatsApp taps server se Meta dataset ko.
**Kahan milega:** Server-side tracking → "Send website events to Meta."
**Kaise kaam karta hai:** Hashed email/phone, Meta browser ids, click id ke saath. Ek visit par ek hi Meta lead (batches mein bhi).
**Setup chahiye:** E1 ka Meta dataset.
**Kaise test karein:** On karo → test page par form submit → Conversions/Events count badhe (sample par simulated).
**Limits:** Pixel/server dedupe ke liye page ko wahi `eid` (eventId) pixel aur hamein dono ko dena hoga. Agar auto lead row pehle (5 min ke baad) bhej di gayi aur page ka apna lead baad mein aaya, to Meta do gin sakta hai.

### F19. Bot aur spam filtering
**Kya hai:** Crawlers, automated browsers, ek address se bursts aur referrer spam numbers se bahar.
**Kahan milega:** Server-side tracking card ka filter section (referring sites, team IPs, max 50); Overview par "filtered" note.
**Kaise kaam karta hai:** Burst counter Redis mein; bot counts local din ke hisaab se.
**Kaise test karein:** Apna IP exclude karo → nayi visits na gine.

### F20. AI weekly summary
**Kya hai:** Site ka hafte bhar ka AI summary, English ya Hinglish mein.
**Kahan milega:** Site analytics → Overview → AI summary card (settings, Regenerate).
**Kaise kaam karta hai:** Regenerate 5 baar/hafte, 60 sec cooldown; summary aur site alerts WhatsApp channel par bhi ja sakte hain.
**Setup chahiye:** AI key + tokens; `campaigns:edit` settings ke liye.
**Kaise test karein:** Language Hinglish karo → Regenerate.
**Limits:** Local par AI key nahi, isliye live nahi chalega.

---

## G. Client aur paisa bachana

### G1. Client share links (reports + lead feedback)
**Kya hai:** Client bina login ek link par visits, ads & leads, problems, forms, returning dekhe; leads ko good/bad mark aur comment kare.
**Kahan milega:** Install & goals → **Share with your client**; client page `/share/<token>`.
**Kaise kaam karta hai:** Recordings, live feed aur individual lead details kabhi nahi dikhte; lead feedback mein naam/contact hidden. Link band karte hi access khatam.
**Kaise test karein:** Link banao, lead feedback on → incognito mein kholo → ek lead "bad" mark karo → app mein dikhe.

### G2. Weekly client email
**Kya hai:** Har Monday 9:00 (workspace timezone) client ko visitors, leads, what to fix aur report link.
**Kahan milega:** Install & goals → Automatic actions → "Weekly email to your client" (max 5 emails).
**Setup chahiye:** Email.
**Kaise test karein:** Email daalo → Monday ke tick ke baad API log.

### G3. Ad-money protection (site guard, money lost, ad vs page mismatch)
**Kya hai:** Landing page toote to ads rokna; website problems se kitna paisa gaya; ad ka text page se match karta hai ya nahi.
**Kahan milega:** Install & goals → Automatic actions → "Pause ads when their page breaks"; Ads & leads → "Money lost to website problems", "Do the ads match the page?".
**Kaise kaam karta hai:** Form submit band ho jaaye ya page par errors aayein to us exact page par land karne wale campaigns pause + team ko alert (wapas on Campaigns se). Mismatch page ka asli text SSRF-safe fetch se padhta hai (checked address par pinned).
**Kaise test karein:** Guard on → test page par errors generate karo → sample campaign paused + alert.
**Limits:** Money lost ek estimate hai.

---

## H. Data aur platform

### H1. Data exports (Google Sheets, BigQuery)
**Kya hai:** Roz data Google Sheets ya BigQuery mein.
**Kahan milega:** Integrations → **Exports** → "Sign in with Google".
**Kaise kaam karta hai:** Datasets: campaign_daily, leads, site_daily, lead_roi. Roz ~6 baje; Sheets pichhle 90 din, BigQuery 3 din (pehli baar 90 din backfill), pause ke baad catch-up aur baad mein badle leads wale din dobara. Lead names/email/phone sirf tickbox par. 3 baar fail → pause. "Export now", run log. Ye Google sign-in Ads login se alag hai (alag scopes).
**Setup chahiye:** Growth+ (`scheduled_reports`), `integrations:manage`. Server par `GOOGLE_EXPORT_CLIENT_ID` / `GOOGLE_EXPORT_CLIENT_SECRET` (warna Google Ads client use hota hai), redirect `<WEB_URL>/api/oauth/google-export/callback`, Cloud project mein Sheets, Drive aur BigQuery APIs on.
**Kaise test karein:** Keys na hon to card "Google exports aren't set up on this server yet" dikhaye — ye sahi hai. Keys ke saath ek Sheet export banao → Export now.
**Limits:** Asli Sheets/BigQuery account use nahi hua.

### H2. Central Control / Theme Studio embedding
**Kya hai:** Ashniva ka Central Control is site ko theme kar sake aur Theme Studio mein frame kar sake.
**Kahan milega:** `apps/web/app/layout.tsx` (loader script), `apps/web/next.config.ts` (`frame-ancestors`).
**Kaise kaam karta hai:** Production mein `control.ashniva.com` ka loader script head mein; `frame-ancestors` mein `control.ashniva.com` (aur dev mein `localhost:3200`).
**Setup chahiye:** Local par sirf tab load hota hai jab `NEXT_PUBLIC_CONTROL_INSTALLATION` set ho (installation localhost reject karti hai).
**Kaise test karein:** Tester copy production mode mein chalti hai, isliye loader script page source mein dikhna chahiye; Theme Studio test Central Control team ke saath.
**Limits:** -

### H3. Deployment
**Kya hai:** Live server par chalana.
**Kahan milega:** `DEPLOY.md`, `docker-compose.yml`, `deploy/nginx.conf`.
**Kaise kaam karta hai:** Web (3100), API (4100), worker, migrate + Postgres + Redis. Option A: Docker ek server par (existing nginx ke peeche, ya `--profile caddy`). Option B: managed (Railway/Render/Vercel + Neon/Upstash). Option C: plain VPS + PM2. Sirf web public; `/api/*` API ko proxy.
**Setup chahiye:** `.env` secrets, `SUPER_ADMIN_EMAILS`, HTTPS, platform redirect URLs, Razorpay webhook, email, backups. Production par seed na chalayein.
**Limits:** Privacy/Terms drafts hain, legal review chahiye.

### H4. Background jobs (worker)
| Job | Kab |
|---|---|
| sync-all / sync-active | 180 min / 30 min (default) |
| rules-tick, reports-tick, conversions-tick | 5 min |
| spend-tick, data-manager-tick, exports-tick | 15 min |
| audiences-tick, digest-tick, site-weekly | 30 min |
| anomaly-tick | 60 min |
| site-retention, fx-refresh | 6 ghante |

---

## Saari baaton ka saar: kya asli account se verify nahi hua
- Koi asli Meta, Google, WhatsApp, Sheets, BigQuery ya call-provider account use nahi hua. Formats official docs se check kiye (10 Dec 2026).
- Google Data Manager ke liye: Data Manager API enable, `https://www.googleapis.com/auth/datamanager` scope aur OAuth verification.
- Exports ke liye: `GOOGLE_EXPORT_CLIENT_ID` / `GOOGLE_EXPORT_CLIENT_SECRET`, redirect `<WEB_URL>/api/oauth/google-export/callback`, Sheets/Drive/BigQuery APIs.

---

## Kaunse features bane — checklist

| Feature | Status |
|---|---|
| Sign up, login, security | Ready |
| Orgs, workspaces, roles, invites | Ready |
| Plans, billing (Razorpay), AI tokens | Needs real-account setup |
| Platform admin | Ready |
| Branding, Developer API | Ready |
| Meta connection + sync + leads | Partly verified (asli account se sync hua, leads permission baaki) |
| Google + baaki platforms connections | Needs real-account setup |
| Amazon, Spotify, Criteo, Yahoo, Trade Desk metrics | Partly verified (metrics khali) |
| Sample data | Ready |
| Overview, Campaigns, pause/budget | Ready |
| Ad formats + builder + AI fill | Needs real-account setup (AI key, platform publish) |
| Creatives | Ready |
| Spend & billing | Needs real-account setup |
| Leads inbox, status, value, CSV | Ready |
| Lead ROI | Ready |
| CRM/website lead intake | Ready |
| Google Ads lead form webhook | Needs real-account setup |
| Reports (PDF/CSV/schedule/share) | Ready (email ke liye setup) |
| Digests, alerts, anomaly | Ready (email/Slack setup) |
| WhatsApp alert channel | Needs real-account setup |
| Automations + ask-first | Ready |
| Activity log | Ready |
| Meta Conversions API | Needs real-account setup |
| Google offline conversions (Data Manager / legacy) | Needs real-account setup |
| Late values / restatements / value while queued | Partly verified |
| Google request status checks | Partly verified |
| Ad audiences (Meta + Google) | Needs real-account setup |
| Rejected members verify search | Partly verified (Google se confirm karna) |
| Site tracker, Overview, Live, Funnels | Ready |
| Heatmaps (per-ad filter) | Ready |
| Problems & speed, Forms, Recordings, Returning | Ready |
| Ads & leads + multi-touch (6 models) + paths | Ready |
| Lead journey | Ready |
| UTM tag builder / untagged ads | Ready |
| Call & WhatsApp tracking | Partly verified (Knowlarity/Exotel) |
| Experiments (A/B) | Partly verified (script timing) |
| Goals, consent | Ready |
| Linked domains (cross-domain) | Ready |
| Server-side proxy tracking | Partly verified (Worker Node par, Vercel par IP unknown) |
| Server events endpoint | Ready |
| Website events to Meta | Needs real-account setup |
| Bot & spam filtering | Ready |
| AI weekly summary | Needs real-account setup (AI key) |
| Client share links + lead feedback | Ready |
| Weekly client email | Ready (email setup) |
| Ad-money protection | Ready |
| Data exports (Sheets, BigQuery) | Needs real-account setup |
| Central Control / Theme Studio | Partly verified |
| Deployment (Docker/nginx/Caddy) | Ready |
