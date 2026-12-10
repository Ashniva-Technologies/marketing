# Ashniva Ads: har feature ki guide (product owner ke liye)

Branch `feature/advanced-phase6` · 10 Dec 2026 tak ka kaam (phase 5 tracking + phase 6 advanced features + phase 7 agency operations).
Ye guide batati hai ki product mein kya bana hai, kahan milta hai, kaise kaam karta hai aur local copy par kaise test karein.
Screen ke naam, button labels aur API ke naam English mein hi rakhe gaye hain, taaki app mein seedha dhoondh sakein.

> Purani detailed list (API endpoints ke saath) `docs/FEATURES-AND-FLOWS.md` mein hai. Ye file usse nayi hai aur baad ke saare features (tracking, attribution, audiences, exports) bhi cover karti hai.

### Naya kya hai (phase 7)
- **Calls:** [C10 Call tracking + AI call scoring](#c10-call-tracking-aur-ai-call-scoring-exotel-twilio)
- **Agency operations (naya area J):** [J1 Client onboarding](#j1-client-onboarding-wizard-naya-client-ek-link) · [J2 Client updates + goals](#j2-client-updates-ai-narrative-milestone-alerts-aur-monthly-goals) · [J3 Client approvals](#j3-client-approvals-creatives-copy-drafts-landing-pages-budget) · [J4 Publish gate](#j4-campaign-publish-par-client-approval-gate-override-ke-saath) · [J5 Requests + tasks](#j5-client-requests-aur-tasks-board-my-tasks-ke-saath) · [J6 Notifications + reminders](#j6-client-work-notifications-aur-reminders) · [J7 Client billing + profit](#j7-client-billing-retainer-invoices-aur-profit-per-client)
- **Badle hue:** [A2 roles](#a2-organizations-workspaces-roles-permissions-invites) (naye permissions) · [B5 builder](#b5-ad-formats-aur-campaign-builder-ai-fill-ke-saath) (approval gate) · [C1 leads](#c1-leads-inbox-status-value-follow-up-csv-export) (calls) · [C2 Lead ROI](#c2-lead-roi) (calls by campaign) · [D3 notifications](#d3-alerts-anomaly-delivery-channels) · [G2 weekly email](#g2-weekly-client-email) · [G4 portal](#g4-white-label-client-portal) (naya nav).
- Naye env vars aur webhooks: [Setup / env vars](#setup--env-vars-naye-phase-6-aur-7).

### Naya kya hai (phase 6)
- **Leads:** [C5 Speed to lead](#c5-speed-to-lead-routing-instant-reply-sla) · [C6 Spam lead detection](#c6-fake--spam-lead-detection) · [C7 WhatsApp inbox + CTWA](#c7-whatsapp-inbox-aur-click-to-whatsapp-ctwa-ads) · [C8 Two-way CRM sync](#c8-two-way-crm-sync-hubspot-zoho-salesforce-leadsquared) · [C9 Predicted lead value](#c9-predicted-lead-value-lead-scoring)
- **AI:** [D7 AI copilot](#d7-ai-copilot-ask-ai) · [B8 Tired ads + AI variants](#b8-tired-ads-creative-fatigue-aur-ai-variants) · [F21 Recordings ka AI summary](#f21-recordings-ka-ai-summary)
- **Optimization aur measurement:** [D8 Budget optimizer](#d8-budget-optimizer) · [D9 Incrementality](#d9-incrementality-geo-holdout-tests--conversion-lift) · [F22 Data-driven attribution](#f22-data-driven-attribution-markov-shapley)
- **Landing pages, forms, consent:** [I1 Landing pages](#i1-landing-pages-aur-form-builder) · [I2 Phone OTP](#i2-phone-otp-verification) · [I3 Abandoned forms](#i3-abandoned-forms-partial-form-capture) · [I4 Consent Mode v2](#i4-google-consent-mode-v2)
- **Commerce aur connectors:** [B9 Shopify LTV](#b9-shopify-ltv-aur-true-roas) · [B10 Reddit, Quora](#b10-reddit-ads-aur-quora-ads) · [H5 Looker Studio](#h5-looker-studio-connector) · [H6 Zapier / Make](#h6-zapier--make-rest-hooks-polling-actions)
- **Client aur app:** [G4 White-label client portal](#g4-white-label-client-portal) · [D10 PWA + push](#d10-installable-app-pwa-aur-push-notifications)
- Naye env vars: [Setup / env vars](#setup--env-vars-naye-phase-6-aur-7).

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
- [B8. Tired ads (creative fatigue) aur AI variants](#b8-tired-ads-creative-fatigue-aur-ai-variants)
- [B9. Shopify LTV aur true ROAS](#b9-shopify-ltv-aur-true-roas)
- [B10. Reddit Ads aur Quora Ads](#b10-reddit-ads-aur-quora-ads)

**C. Leads**
- [C1. Leads inbox, status, value, follow-up, CSV export](#c1-leads-inbox-status-value-follow-up-csv-export)
- [C2. Lead ROI](#c2-lead-roi)
- [C3. Lead intake: CRM/website webhook aur API key](#c3-lead-intake-crmwebsite-webhook-aur-api-key)
- [C4. Google Ads lead form webhook](#c4-google-ads-lead-form-webhook)
- [C5. Speed to lead: routing, instant reply, SLA](#c5-speed-to-lead-routing-instant-reply-sla)
- [C6. Fake / spam lead detection](#c6-fake--spam-lead-detection)
- [C7. WhatsApp inbox aur click-to-WhatsApp (CTWA) ads](#c7-whatsapp-inbox-aur-click-to-whatsapp-ctwa-ads)
- [C8. Two-way CRM sync (HubSpot, Zoho, Salesforce, LeadSquared)](#c8-two-way-crm-sync-hubspot-zoho-salesforce-leadsquared)
- [C9. Predicted lead value (lead scoring)](#c9-predicted-lead-value-lead-scoring)
- [C10. Call tracking aur AI call scoring (Exotel, Twilio)](#c10-call-tracking-aur-ai-call-scoring-exotel-twilio)

**D. Reports, alerts, automation**
- [D1. Reports](#d1-reports)
- [D2. Digests (morning/weekly)](#d2-digests-morningweekly)
- [D3. Alerts: anomaly, delivery, channels](#d3-alerts-anomaly-delivery-channels)
- [D4. Automations (rules + ask-first)](#d4-automations-rules--ask-first)
- [D5. Activity log](#d5-activity-log)
- [D6. Integrations page (overall)](#d6-integrations-page-overall)
- [D7. AI copilot (Ask AI)](#d7-ai-copilot-ask-ai)
- [D8. Budget optimizer](#d8-budget-optimizer)
- [D9. Incrementality (geo holdout tests + conversion lift)](#d9-incrementality-geo-holdout-tests--conversion-lift)
- [D10. Installable app (PWA) aur push notifications](#d10-installable-app-pwa-aur-push-notifications)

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
- [F9. Multi-touch attribution (8 models + paths)](#f9-multi-touch-attribution-8-models--paths)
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
- [F21. Recordings ka AI summary](#f21-recordings-ka-ai-summary)
- [F22. Data-driven attribution (Markov, Shapley)](#f22-data-driven-attribution-markov-shapley)

**G. Client aur paisa bachana**
- [G1. Client share links (reports + lead feedback)](#g1-client-share-links-reports--lead-feedback)
- [G2. Weekly client email](#g2-weekly-client-email)
- [G3. Ad-money protection (site guard, money lost, ad vs page mismatch)](#g3-ad-money-protection-site-guard-money-lost-ad-vs-page-mismatch)
- [G4. White-label client portal](#g4-white-label-client-portal)

**H. Data aur platform**
- [H1. Data exports (Google Sheets, BigQuery)](#h1-data-exports-google-sheets-bigquery)
- [H2. Central Control / Theme Studio embedding](#h2-central-control--theme-studio-embedding)
- [H3. Deployment](#h3-deployment)
- [H4. Background jobs (worker)](#h4-background-jobs-worker)
- [H5. Looker Studio connector](#h5-looker-studio-connector)
- [H6. Zapier / Make (REST hooks, polling, actions)](#h6-zapier--make-rest-hooks-polling-actions)

**I. Landing pages, forms aur consent**
- [I1. Landing pages aur form builder](#i1-landing-pages-aur-form-builder)
- [I2. Phone OTP verification](#i2-phone-otp-verification)
- [I3. Abandoned forms (partial form capture)](#i3-abandoned-forms-partial-form-capture)
- [I4. Google Consent Mode v2](#i4-google-consent-mode-v2)

**J. Agency operations**
- [J1. Client onboarding wizard (naya client, ek link)](#j1-client-onboarding-wizard-naya-client-ek-link)
- [J2. Client updates: AI narrative, milestone alerts aur monthly goals](#j2-client-updates-ai-narrative-milestone-alerts-aur-monthly-goals)
- [J3. Client approvals (creatives, copy, drafts, landing pages, budget)](#j3-client-approvals-creatives-copy-drafts-landing-pages-budget)
- [J4. Campaign publish par client approval gate (override ke saath)](#j4-campaign-publish-par-client-approval-gate-override-ke-saath)
- [J5. Client requests aur tasks board (My tasks ke saath)](#j5-client-requests-aur-tasks-board-my-tasks-ke-saath)
- [J6. Client work notifications aur reminders](#j6-client-work-notifications-aur-reminders)
- [J7. Client billing (retainer invoices) aur profit per client](#j7-client-billing-retainer-invoices-aur-profit-per-client)

[Setup / env vars (naye, phase 6 aur 7)](#setup--env-vars-naye-phase-6-aur-7) · [Kya asli account se verify nahi hua](#saari-baaton-ka-saar-kya-asli-account-se-verify-nahi-hua) · [Checklist: kaunse features bane](#kaunse-features-bane--checklist)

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
- Phase 7 permissions: `tasks:manage` (Owner, Admin, Manager, Analyst — tasks board, J5), `approvals:send` (Owner, Admin, Manager — J3), `approvals:override` (Owner, Admin — bina approval publish, J4), `client_billing:manage` (Owner, Admin — J7; Manager sirf apna Time log). Client role main app mein board/approvals/billing par 403, par portal mein approve / request changes / requests sirf Client role karta hai.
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
**Kaise kaam karta hai:** Logo PNG/JPG 2MB tak (client portal G4 bhi yahi logo/colour leta hai). API key hashed save, secret ek hi baar dikhta hai; 120 requests/min. Yahi key Looker Studio (H5) aur Zapier / Make (H6) use karte hain.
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
| Pinterest Ads | OAuth | `pins:write`, `boards:write` ke liye reconnect; API v5, Standard access |
| Amazon Ads | OAuth | Metrics sync nahi (spend 0 dikhega) |
| X Ads | OAuth 1.0a | Ads API v12, access form approved chahiye |
| Reddit Ads | OAuth | Sync, metrics, pause, budget (sirf CBO); builder nahi (B10) |
| Quora Ads | OAuth | **Read-only** (sync + metrics); pause/budget Quora Ads Manager mein (B10) |
| Apple Ads | API keys (Client ID, Team ID, Key ID, Private key) | |
| Spotify Ads | OAuth | Metrics sync nahi |
| Criteo | API keys | Metrics sync nahi |
| Taboola | API keys | |
| Outbrain | API token | |
| The Trade Desk | API token + Partner ID | Metrics sync nahi |
| Yahoo DSP | OAuth | Metrics sync nahi |
| Shopify | Store domain + OAuth | Ad serve nahi; marketing event/UTM + orders/refunds sync → LTV (B9) |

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
**Kaise kaam karta hai:** Platform → ad account → objective/type → form. Autosave drafts, platform limits par validation, Review screen "Fix" links ke saath, Publish → platform par create. Draft client ko approval ke liye gaya ho to Review par **Client approval** card; client ke exact version approve kiye bina publish 409, Owner/Admin reason ke saath override (J4). Meta: catalog product set ads, existing Page post ads. Google: audience segments aur PMax audience signals. AI: brief se poora ad bharna (AI fill), field suggestions, keywords, audience ideas, pre-launch review.
**Setup chahiye:** `campaigns:edit`; AI key + tokens AI ke liye. Specs `packages/shared/src/builder/specs/*`.
**Kaise test karein:** Ad formats → Meta → ek format chuno → form bharo → preview badalta dekho → Review → sample account par Publish (simulated).
**Limits:** Google Video campaigns API se nahi bante (YouTube Demand Gen se). Nayi custom audience builder se nahi banti, sirf existing attach (audiences ke liye E5 dekhein). Publish ke baad local save fail ho to retry duplicate bana sakta hai.

### B6. Creatives
**Kya hai:** Image/video library.
**Kahan milega:** Sidebar → **Creatives**.
**Kaise kaam karta hai:** Drag-and-drop upload, format badges (1:1, 4:5, 9:16), local disk ya S3; video signature check. Page ke upar **Tired ads** card (B8); AI se bani images tags `ai-generated`, `variant` ke saath yahin save hoti hain; client onboarding brand kit (J1) ki images tag `brand-kit` ke saath.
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

### B8. Tired ads (creative fatigue) aur AI variants
**Kya hai:** Har ad ka daily data dekh kar batata hai ki ad "thak" gaya (log kam click kar rahe hain) — kab se aur kyon. Phir AI se 3–5 naye headline / primary text / description (aur image idea) likhwa kar builder mein draft ki tarah khol sakte ho.
**Kahan milega:** **Creatives** page ke upar **Tired ads** card; campaign detail page (sirf us campaign ke ads); alert type **creative.fatigue** (Settings → Notifications → "Tired ads (creative fatigue)").
**Kaise kaam karta hai:**
- **Detection (ACTIVE ads, pichhle 45 din):** sirf impressions wale din; kam se kam 7 active din, last active din 3 din ke andar. Baseline = ad ke **pehle 3 din**, recent = **last 3 din**; dono mein 1000+ impressions, baseline mein 10+ clicks.
- Thaka hua = CTR baseline ka ≤ 70% **aur** koi signal: CPC +20%, cost per result +25%, ya frequency +25% (jahan reach aata hai — Meta se `reach` ab sync hota hai). CTR aadha ya kam ho to akela kaafi.
- **Since:** peeche chalte hue pehla din jab se CTR line ke neeche hai (beech ka ek achha din chalta hai, do lagatar achhe din streak todte hain). **Reason** jaise "CTR down 40% against its first 3 days (2.00% → 1.20%), cost per click up 67%, frequency up from 1.1 to 2.2."
- Worker `fatigue-tick` har 6 ghante (locked orgs skip); page kholne par max har 10 min refresh. Ad theek ho to row band (clearedAt); dobara thake to naya alert. Alert ek tired stretch par ek hi baar, Owner/Admin/Manager ko.
- **Variants:** AI ko purani copy + landing page title (tracked site ke events se, warna sirf tracked domain ka page fetch); lead data kabhi nahi. Builder spec ki limits (Google headline 30 / description 90, Meta 255 / 1024); lamba text word boundary par kaata, duplicates hatte. Language English / Hinglish / Hindi, optional direction. Feature key `creatives.variants`.
- **Variant image (optional):** har "Image idea" ke neeche **Copy prompt**, **Upload your image** (library mein), aur sirf image generation on ho to **Generate image** (`POST /creatives/fatigue/:adId/variants/image`, `ai_assistant` + `campaigns:edit`; audit `creative.ai_image`; tokens feature key `creatives.variantImage`, default 10,000/image, `AI_IMAGE_TOKENS`). Image draft ke media field mein jaati hai (`imageCreativeId`, sirf isi workspace ki image, warna 422).
- **Image switch:** `AI_IMAGE_MODEL` (env ya Admin → API keys → AI → "Image model (optional)"); khaali = off (default), koi paid call nahi. Wahi `AI_API_KEY`. Sirf **GEMINI** (Interactions API, model jaise `gemini-3.1-flash-image`) aur **OPENAI** (`/v1/images/generations`, jaise `gpt-image-2.5-flare`). ANTHROPIC / OPENAI_COMPATIBLE par sirf Copy prompt + Upload; off ho to API 503 `AI_IMAGES_OFF`.
- **Builder draft:** chune variants ka naya `CampaignDraft` — Meta jaise platforms par har variant alag ad; Google/Microsoft search (responsive) par sab headlines ek ad mein. Account, objective, final URL purane ad se. **Kabhi auto-publish nahi.**
**Setup chahiye:** AD-level daily data (sync). Variants: AI key + `ai_assistant` + `campaigns:edit`; draft: `campaign_builder`. Image: `AI_PROVIDER=GEMINI`/`OPENAI` + `AI_IMAGE_MODEL` (paid).
**Kaise test karein:** Demo data ka gira hua ad (ya 10–12 din ka AD data jisme last din CTR gire) → Creatives → Tired ads → **Make new variants** → 4, Hinglish → Write variants → 2 chuno → **Upload your image** ek variant par → **Open in builder as draft** → draft mein text aur image. Tests: `test/integration/creative-fatigue.int.test.ts`, `packages/core/src/creative-fatigue.test.ts`, `packages/core/src/ai-images.test.ts`.
**Limits:** Frequency sirf jahan reach aata hai (abhi Meta). Image generation sirf Gemini/OpenAI key + `AI_IMAGE_MODEL` par; baaki setups mein prompt copy karke apni image upload karo. Jin platforms ke builder ad mein text fields nahi (Shopify, Apple, Spotify jaise) un par variants nahi.

### B9. Shopify LTV aur true ROAS
**Kya hai:** Shopify orders aur refunds app mein aate hain, har order us campaign ko credit hota hai jo customer laaya. Har campaign/platform ka **first-order ROAS** aur **30 / 90 / 180 din LTV ROAS**, repeat rate, cost per customer, aur cohort table. Refund hamesha minus.
**Kahan milega:** Sidebar → Analyze → **LTV & true ROAS** (`/w/<id>/ltv`, `data:view`): headline numbers; **Return on ad spend over time** (Campaigns / Platforms / Channels; `*` = ratio abhi badh raha); **Cohorts** (pehle order ka mahina × month 0…+5, per-customer net revenue, repeat %); **Stores** card (sync status, **Sync now**, "Send purchases to Meta and Google", **Discount codes** — teeno `integrations:manage`). Store nahi to "Connect Shopify" aur **Try a sample store**.
**Kaise kaam karta hai:**
- **Sync:** Admin GraphQL API 2026-10, `orders(query: "updated_at:>=…")`, 50/page, cursor 5 min overlap. Worker `shopify-tick` har 30 min; pehla bada sync kai runs mein (60 pages/run).
- **Webhooks:** pehle sync par `orders/create`, `orders/updated`, `refunds/create` register. Address `SHOPIFY_WEBHOOK_URL`, warna `<OAUTH_REDIRECT_BASE ya WEB_URL>/api/webhooks/shopify`. HMAC (`X-Shopify-Hmac-Sha256`, app secret) check, galat → 401; `X-Shopify-Webhook-Id` se dedupe; fail → 500 (Shopify retry); late webhook naye data ko overwrite nahi karta (`updated_at`).
- **Privacy webhooks:** `customers/redact` (email hash + customer link hatana), `shop/redact` (store ke saare orders delete), `customers/data_request` (sirf email hash rakhte hain).
- **Attribution (mazboot pehle):** (1) landing ke `utm_id`/`utm_campaign` campaign id/naam se; (2) click id (gclid/gbraid/wbraid, fbclid, msclkid, ttclid, li_fat_id, rdt_cid, twclid, epik, ScCid, qclid) — platform pakka, campaign tab jab tracked site ne wahi click id campaign tag ke saath dekha; (3) campaign se linked **discount code**; (4) order ka email hash tracked site par mila → us visitor ki 30 din ke andar aakhri paid visit; (5) sirf paid tags → sirf platform. Baaki organic / social / email / referral / direct. Data Shopify `customerJourneySummary` se, webhook mein `landing_site` / `referring_site`.
- **First order:** har customer ka sabse pehla asli order (test/cancelled nahi); pehle wala baad mein aaye to recalculation. Range mein jinka pehla order = new customers; unke 30/90/180 din ke orders (net of refunds, FX ke saath) = LTV; spend `MetricDaily` se. Math `packages/shared/src/shopify-ltv.ts`.
- **Purchase conversions (optional, default off):** har paid order Meta aur Google ko **Purchase** (value ke saath), lead stages wale outbox se. Event id = Shopify order id (pixel bhi order id bheje to Meta ek hi ginta). Google ko gclid chahiye; refund par same order id ka restatement (`adjust_order_id`); Meta ka bheja event badal nahi sakte. Sirf 7 din ke andar ke orders.
- **Sample store:** DEMO connection (`ashniva-retail.myshopify.com`), ~210 din ke orders (UTM, repeat customers, discount code, refunds); "Remove sample data" se hatta hai.
**Setup chahiye:** `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` (secret = webhook HMAC key); optional `SHOPIFY_WEBHOOK_URL` (public HTTPS; localhost par webhooks register nahi hote, sirf 30-min sync, card par "webhooks off"). Scopes ab `write_marketing_events,read_orders,read_customers` — **purane stores reconnect** (card par red message). `read_orders` sirf 60 din deta hai; purana data = Partner dashboard mein `read_all_orders` approval; email ke liye "protected customer data" (Level 1/2) approval. Worker chalna chahiye.
**Kaise test karein:** Integrations → Load sample data → **LTV & true ROAS** → **Try a sample store** → range "Last 180 days" ya lamba → Campaigns/Platforms/Channels toggle, cohort table. Stores → Discount codes → `FESTIVE15` ko campaign se link → bina-tag orders us campaign par. Tests: `test/integration/shopify-ltv.int.test.ts`, `packages/connectors/test/unit/shopify-orders.test.ts`.
**Limits:**
- Spend aur acquisition ka range ek hi; 180-day ROAS ke liye kam se kam 180 din purana range, warna `*`.
- Multi-store workspace mein ek insaan do stores par do alag customer.
- Order value Shopify `totalPriceSet` (shop currency, tax + shipping ke saath); margin/COGS nahi ghatate.
- Asli Shopify store par test nahi hua (GraphQL aur webhooks MSW mock).

### B10. Reddit Ads aur Quora Ads
**Kya hai:** Integrations mein **Reddit Ads** aur **Quora Ads** connect karke campaigns, ad groups, ads aur daily metrics sync. (Pinterest API v5 aur X Ads API v12 pehle se poore the — OAuth, sync, metrics, pause, budget, builder; kuch nahi badla.)
**Kahan milega:** Integrations platform list (Reddit laal "R", Quora "Q"); Leads/Formats ka Social group; Campaigns table.
**Kaise kaam karta hai:**
- **Reddit (Ads API v3):** OAuth `duration=permanent`, scopes `adsread,adsedit`; refresh par purana refresh token rehta hai. Accounts `/me/businesses` → `/businesses/{id}/ad_accounts`; campaigns / ad_groups / ads (`next_url` paging, sirf ads-api host). Metrics `POST /ad_accounts/{id}/reports` (CAMPAIGN/AD_GROUP/AD + DATE, 31 din ke tukde). Units: SPEND micro ÷ 1,000,000; CONVERSION_PURCHASE_TOTAL_VALUE cents ÷ 100. **Pause/resume** `PATCH /campaigns/{id}` (`configured_status`). **Budget** sirf CBO campaign (`goal_value` micros), warna error "budget ad group par hai".
- **Quora (Ads Reporting API v0, beta):** sirf **read-only**. OAuth scope `ads_read`; refresh token rotate nahi hota. Accounts `GET /accounts/` + currency; time zone hamesha Pacific. Structure `level=CAMPAIGN|AD_SET|AD`; metrics har din har level ki TOTAL report (30 din = 90 requests; limit 2000 req/ghanta per client per account). Paisa local currency ka 1/10,000 → ÷ 10,000. `conversions` map ka jod. **Pause aur budget = 422** "Quora Ads Manager mein badlo".
- Dono ke sample accounts (demo-reddit-3010, demo-quora-3011) aur builder specs (campaign banana platform ke Ads Manager mein).
**Setup chahiye:** `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` (reddit.com/prefs/apps "web app", redirect `<web>/api/oauth/reddit/callback`; Reddit Ads API access form approval). `QUORA_CLIENT_ID`, `QUORA_CLIENT_SECRET` (redirect `<web>/api/oauth/quora/callback`; reporting API **partner-only**, Quora account manager se access). Keys Admin → API keys se bhi.
**Kaise test karein:** Integrations → Load sample data → Campaigns mein Reddit aur Quora → Reddit campaign Pause (chalega), Quora par Pause → error. Tests: `packages/connectors/test/unit/reddit.test.ts`, `quora.test.ts`, `test/integration/new-platforms.int.test.ts`.
**Limits:**
- Official docs se confirm (Dec 2026): Reddit OpenAPI (`https://ads-api.reddit.com/api/v3/openapi.json`) aur guides — endpoints, fields, paging, scopes, units. Quora official OpenAPI (Redoc) — endpoints, fields, 1/10,000 unit, PST, `conversions` map, read-only. (Purane Apiary docs 403, `/ads/api_docs` 404.)
- Maana hua, asli account par check karna: Reddit report ki max date range documented nahi (31 din tukde; history 24 mahine); system user ke `/me` mein `reddit_username` nahi (fallback naam). Quora `/accounts/` trailing slash sirf unauthenticated probe se dekha; AD_SET/AD rows mein parent `campaignId`/`adSetId` ka exact sample nahi; ALL_TIME report mein bina delivery wale naye campaigns aate hain ya nahi, pata nahi. Dono asli account par test nahi hue.
- Reddit v3 Q3 2027 ke end tak (phir 410 Gone); v4 migration plan karna.
- Quora: conversion value aur video views nahi; campaign dates sync nahi; sirf default (Generic) conversion type.
- Dono par builder se campaign publish nahi.

---

## C. Leads

### C1. Leads inbox, status, value, follow-up, CSV export
**Kya hai:** Har source ke leads ek jagah, follow-up workflow ke saath.
**Kahan milega:** Sidebar → **Leads** → platform cards (Meta, CRM & website, aur jinke leads hain) → list → lead panel.
**Kaise kaam karta hai:** Status: NEW → CONTACTED → QUALIFIED → WON / LOST; notes; lead value (paisa); breakdowns (source, ghanta, din, campaign, cost per lead); filters. Status/value badalne se conversions (E1–E3) aur audiences (E5) update hote hain. Lead panel mein journey, intent score aur recordings (site analytics se). CSV export mein Value column.
- Phase 6 mein list par: **score pill** (score · predicted value, C9), **Suspicious/Spam** badge aur **Quality** filter (spam default chhupa, "Show spam", C6), **Owner** filter (member ya "Nobody yet", C5). Lead panel mein **Follow-up** box (owner, first contact, instant reply, quality override), **Predicted value** section, **Open chat** (WhatsApp, C7), aur phase 7 se **Calls** list (har call ka summary, AI score, detail — C10).
- Naye sources bhi yahin: landing page forms (I1), abandoned forms (I3, alag rakhe jaate hain), CTWA chats (C7), CRM sync (C8), Zapier / Make (H6), phone calls (source "Phone call", C10).
**Setup chahiye:** `leads:manage` (status/notes), `leads:export` (CSV) — Owner/Admin/Manager.
**Kaise test karein:** Sample lead kholo → Qualified karo → value daalo → Conversions page par event dikhe → CSV export karo.
**Limits:** Asli lead sync sirf Meta (Instant Forms) se; baaki platforms "coming soon" (Google ke liye C4 webhook). Account doosre workspace mein dene par purane leads purane workspace mein rehte hain.

### C2. Lead ROI
**Kya hai:** Kaunse campaigns ache leads la rahe hain: cost per good lead, revenue, true ROAS, profit.
**Kahan milega:** Leads page → "Which campaigns bring leads worth following up" (Lead ROI) card; leads page ke platform filter ke saath chalta hai.
**Kaise kaam karta hai:** Spend + lead status + lead value jodta hai. Calls hon to card ke neeche **Calls by campaign** (usi platform ki calls: spend, calls, answered, qualified, cost per qualified call — C10).
**Setup chahiye:** `data:view`; leads par value bharna.
**Kaise test karein:** Do leads Won karke value daalo → ROI card mein revenue/ROAS badle.
**Limits:** Value na ho to revenue khali.

### C3. Lead intake: CRM/website webhook aur API key
**Kya hai:** CRM ya website apne leads seedha workspace mein bhej sake.
**Kahan milega:** Integrations → **CRM & website leads**; leads Leads → "CRM & website" mein.
**Kaise kaam karta hai:** Har connection ki apni key (ek baar dikhti hai). `POST /api/inbound/leads` (JSON ya form, single ya batch 100 tak), key `Authorization` ya `X-Api-Key` header mein. Dobara bhejne par lead update hoti hai; Meta lead pehle se ho to copy nahi banti. Request history dikhti hai. Max 20 connections. App ke apne internal sources — **"Landing page"** (I1) aur **"Zapier / Make (Developer API)"** (H6) — is list mein nahi dikhte, yahan se rotate/remove nahi hote aur **20 ki limit mein nahi gine jaate** (`INTERNAL_LEAD_SOURCE_KINDS`); 20 CRM sources hone par bhi unse leads aati hain. Har intake ke baad spam check (C6) aur routing (C5) chalta hai.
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

### C5. Speed to lead: routing, instant reply, SLA
**Kya hai:** Naya lead aate hi sahi insaan ko assign, lead ko turant WhatsApp/email reply, aur time par contact na ho to alert phir manager tak escalation. Har member aur campaign ka "kitni jaldi contact kiya".
**Kahan milega:** Leads → **Routing and speed to lead** (`/w/<id>/leads/routing`: settings, rules, members, WhatsApp numbers); platform list → **Speed to lead** card (median, % within SLA, by member, by campaign, sabse lamba wait); lead panel → **Follow-up** (Owner, "Run the routing rules", First contact, instant reply ka haal, **Mark contacted**); list mein Owner filter.
**Kaise kaam karta hai:**
- Har intake par: Meta sync, CRM/website webhook (C3), landing page forms (I1), Google lead form (C4), call tracking (naye number se call, C10; missed call par `lead_sla.missed_call`). Sirf **fresh** (24 ghante ke andar) aur non-spam leads.
- **Rules:** upar se neeche, pehla match owner chunta hai, apne members mein **round-robin**. Conditions: platform, campaign, source, region (city/state/country/pincode answers, **ya phone ka desh** — "India", "IN", "+91"; bina code wala number workspace time zone ke code se), form, ya koi form answer; "is"/"contains"; saari match honi chahiye. Bina condition = catch-all. Max 30 rules.
- **Members** (Owner, Admin, workspace ke Manager): Away, **cap** (itne New/Contacted ke baad skip), **working hours** (workspace timezone, raat ki shift bhi). Pehle on-shift, koi na ho to baaki free members. Owner ko `lead_sla.assigned` notification (`?lead=` link).
- **Instant reply:** WhatsApp approved template (naam + language, optional `{{1}}` = first name) aur/ya email (`{{name}}`). Har lead ko ek baar; form par WhatsApp "No" ho to nahi, "Only with a yes" on ho to sirf "Yes" wale ko. Error lead par dikhta hai. Instant reply first contact nahi maana jaata. Number: routing rule ka number → campaign ka number ("Number per campaign", 2+ numbers par) → default. Phone libphonenumber se check.
- **SLA:** steps (default 5, 15, 60 min). Pehla miss → owner ko `lead_sla.missed`; agle (ya owner hi nahi) → "Escalate to" log, warna Owner/Admin/Managers ko `lead_sla.escalated` (email bhi). Worker `lead-sla-tick` har minute, har step ek baar.
- **First contact:** status NEW se aage (app mein), answered call, WhatsApp reply, CRM se stage aage, ya "Mark contacted" — pehla hi save. **Metrics:** median minutes (arrival → first contact), % within first step; abhi bhi wait kar raha lead "missed".
**Setup chahiye:** `leads:manage` (settings, rules, assign), dekhne ke liye `data:view`. WhatsApp reply ke liye number connect (C7); email ke liye mailer (na ho to sirf log). Worker. Slack/WhatsApp channel par bhi chahiye to Settings → Notifications → **Speed to lead** group (opt-in).
**Kaise test karein:** Routing → "Assign new leads automatically" on → rule (no condition, 2 members) → C3 key se 3 leads `POST http://localhost:4210/api/inbound/leads` → Owner alternate + notification. SLA steps `1, 2` → 1-2 min mein "not contacted in 1 min", phir escalation. Lead Contacted karo → Speed to lead card mein median aur %.
**Limits:** Purane leads (24 ghante se purane, jaise pehli sync) ko owner/SLA nahi milta. Email reply ke liye mailer config chahiye. Routing sirf naye leads par; purane ke liye panel mein "Run the routing rules".

### C6. Fake / spam lead detection
**Kya hai:** Har aate lead ko **Valid / Suspicious / Spam** label, reasons ke saath, taaki spam team ka time aur ad platform ki learning kharab na kare.
**Kahan milega:** Lead list (badge), **Quality** filter ("Valid and suspicious" default, "Spam only", "Everything"), "N spam leads are hidden · Show spam"; lead panel → Follow-up → label, reasons, override.
**Kaise kaam karta hai:**
- Score 0-100: 25+ Suspicious, 60+ Spam. Checks: galat/disposable email (mailinator, yopmail…); galat phone (**libphonenumber-js** "max" metadata se desh ki range/length; bina code wala number workspace time zone ke calling code se; desh pata na ho to sirf 8-15 digits; 9999999999 / 1234567890 jaise = made up); wahi phone/email/IP (hash; IP save nahi) "Repeat window" (default 24 ghante) mein baar-baar; gibberish naam (asdfgh) aur test values; site analytics bot signal (form bina pageview, ya 3 sec ke andar submit); form ka country workspace se alag. Phone OTP se verified (`verifiedPhoneAt`, I2) ho to score kam.
- **Spam ka asar:** default list mein chhupa, **Lead ROI** se bahar, ad platforms ko **kabhi conversion nahi**; "Tell Meta about spam" on ho to Lost (`Disqualified`) signal. Routing, SLA, instant reply nahi.
- **Manual override:** Valid/Suspicious/Spam chuno — automatic check ise nahi badalta ("Automatic check" se wapas). Spam par queued events SKIPPED; wapas Valid par conversions phir queue. Audit `lead.quality_changed`.
**Setup chahiye:** Kuch nahi. Override ke liye `leads:manage`. Spam signal / repeat window: Routing page → "Routing, SLA and spam".
**Kaise test karein:** C3 API se `{"name":"asdfgh","email":"x@mailinator.com","phone":"1234567890"}` → list mein nahi, "1 spam lead is hidden" → Show spam → reasons → Valid karo → list mein wapas.
**Limits:** Phone check sirf number ki range/length dekhta hai, number chalu hai ya nahi ye nahi (wo OTP, I2, batata hai), isliye kuch galat number valid dikh sakte hain. Bot signal sirf tab jab lead ka email/phone site analytics visitor se juda ho.

### C7. WhatsApp inbox aur click-to-WhatsApp (CTWA) ads
**Kya hai:** WhatsApp Business number ke chats app mein: lead se baat, CTWA ad se aaye logon ka apne aap lead (sahi campaign/ad ke saath), aur Meta ko CTWA conversions.
**Kahan milega:** Leads → **WhatsApp inbox** (`/w/<id>/leads/whatsapp`: chats — search, number filter, unread, ad ka naam — aur thread); lead panel → **Open chat**; numbers: Routing page → **WhatsApp Business numbers** (Add a number, Make default, Edit, New webhook address, Disconnect).
**Kaise kaam karta hai:**
- **Kai numbers:** 10 tak per workspace, ek **default** (pehla connect; default hata to sabse purana; koi na bache to instant WhatsApp reply band). Chat usi number se bandhi jis par aayi. Routing rule par "Instant reply from", settings mein "Number per campaign".
- **Connect:** Phone number ID + permanent token + Meta app secret (ya existing WhatsApp alert channel). Meta se check, encrypted. **Callback URL** aur **Verify token** ek baar dikhte hain → Meta app → WhatsApp → Configuration → Webhook, "messages" subscribe. Ek Meta app ka ek callback: dusre numbers ke webhooks `phone_number_id` se sahi number par (anjaan number skip).
- **Webhook:** GET verify (`hub.verify_token`); POST par `X-Hub-Signature-256` HMAC, galat → 401. Message ek baar (wamid). Status sent → delivered → read (peeche nahi), failed par error.
- **Naya chat:** usi phone ka lead ho to jud jaata hai. Ad referral se aaya to naya lead: Meta, source `whatsapp`, form "Click-to-WhatsApp ad", ad `source_id` se Ad/ad set/campaign match, `ctwa_clid` save, pehla message + headline form answers mein; phir spam + routing + SLA (instant reply nahi). Bina ad anjaan number = sirf chat.
- **Reply:** last incoming ke 24 ghante tak free text, **image (JPG/PNG, 5 MB) ya document (PDF, Word, Excel, PowerPoint, text; 25 MB)** (pehle `/{phone-number-id}/media` upload; type bytes se check). 24 ghante ke baad / pehli baar = approved template ("From" se number). Reply = first contact "WhatsApp reply".
- **Templates:** `GET /{waba-id}/message_templates` (APPROVED), number par 6 ghante cache. Bheje template ka header/body (`{{1}}…` bhara)/footer chat mein; form mein preview + har `{{n}}` ka box. Template list na mile (WABA id nahi / `whatsapp_business_management` nahi) to naam + values.
- **Aane wala media:** image, document, audio/voice, video, sticker ka sirf metadata (file nahi); location, contacts, list/button reply bhi. File dekhna: `GET /api/workspaces/<id>/whatsapp/messages/<messageId>/media` Meta se us waqt laata hai — sirf `data:view` members, token browser tak nahi, sirf Meta hosts, jaane types, 25 MB, `nosniff` + sandbox CSP, kahin store nahi. Webhook media id 7 din, upload wale 30 din; uske baad "no longer has this file".
- **CTWA conversions:** `ctwa_clid` wale lead par Meta event `action_source: "business_messaging"`, `messaging_channel: "whatsapp"`, `ctwa_clid` + us number ka `whatsapp_business_account_id` (phone/email nahi). New → LeadSubmitted, Qualified → QualifiedLead, Won → Purchase (value); Contacted/Lost nahi. Wahi outbox (E1), same dataset.
**Setup chahiye:** Meta app + WhatsApp Business Account + number, system user token `whatsapp_business_messaging` (template text ke liye `whatsapp_business_management` bhi). Connect `integrations:manage`, reply `leads:manage`, padhna `data:view`. Callback public HTTPS (local par ngrok/cloudflared). CTWA conversions ke liye E1 mein Meta destination on.
**Kaise test karein:** Number connect → Callback + Verify token Meta mein → apne phone se message → inbox mein unread chat → reply (ticks) → image/PDF bhejo; phone se photo/voice/location/contact → inbox mein. Dusra number jodo → number filter; rule par "Instant reply from". Bina Meta: `test/integration/whatsapp-inbox.int.test.ts` ka signed sample (referral ke saath, signature `sha256=` + HMAC-SHA256(body, app secret)) curl se → lead + Conversions par LeadSubmitted (business_messaging).
**Limits:** Bhejne mein sirf image aur document (audio/video/sticker nahi). 25 MB se badi aane wali file app mein nahi khulti (WhatsApp mein dekho). Template ke sirf body values (`{{1}}…`) bheje jaate hain; media header / button values nahi; named params (`{{name}}`) waise hi dikhte hain. Max 10 numbers per workspace; ek number ek hi workspace mein. Asli WhatsApp account par test nahi hua.

### C8. Two-way CRM sync (HubSpot, Zoho, Salesforce, LeadSquared)
**Kya hai:** Naye leads apne aap CRM mein (source, campaign, UTM, click ids, hamara lead id ke saath); CRM mein stage/deal value badle to wapas aakar lead ka status/value update — jaise team ne app mein badla ho, isliye conversions aur late values bhi apne aap. App ke badlav (status, value, owner, note) CRM mein bhi likhe jaate hain.
**Kahan milega:** Integrations → **CRM sync** card (Owner/Admin, `integrations:manage`). Har CRM: Connect, Send new leads / Bring back stages / **Write changes back to CRM** switches, **Sync now**, **Stage mapping**, **Send existing leads**, **Log**, Resume/Reconnect, Disconnect.
**Kaise kaam karta hai:**
- **Connect:** HubSpot, Zoho, Salesforce OAuth se; LeadSquared Access key + Secret key + region (pehle check, phir encrypted). Ek workspace mein har CRM ka ek connection.
- **Push (har 5 min):** connect ke **baad** ke leads, 25 ek baar. Pehle email/phone/lead id se dhoondh: mila → LINKED, warna CREATED; do leads ek record par → DUPLICATE. HubSpot: contact + `ashniva_*` properties (apne aap bante). Zoho: Leads (`Ashniva_Lead_Id` ho to). Salesforce: Lead (`Ashniva_Lead_Id__c`). LeadSquared: `Lead.CreateOrUpdate` (`mx_Ashniva_Lead_Id`).
- **Pull (har 15 min, modified since):** link/deal/contact id, hamare id, email ya phone se match. **Stage mapping** CRM stage → New/Contacted/Qualified/Won/Lost (deal stage lead stage se upar). **Value field** (HubSpot `amount`, Zoho `Amount`, Salesforce Opportunity `Amount`; LeadSquared mein khud, jaise `mx_Deal_Value`). Har badlav wahi `changeLead` chalata hai: audit (source = CRM), conversions queue, late value.
- **Write-back (default on):** status → mapped CRM stage (koi map nahi → SKIPPED); HubSpot contact `hs_lead_status` (warna `lifecyclestage`), value deal `amount`, owner `hubspot_owner_id`, note; Zoho Leads/convert ke baad Deal; Salesforce Lead/convert ke baad Opportunity, note = completed Task; LeadSquared `Lead.Update` (ProspectStage, value, `OwnerIdEmailAddress`), `CreateNote`. Owner email se CRM user dhoondh kar (na mile skip). Worker job `crm-sync` likhta hai, **pehle pull** chala kar.
- **Echo nahi:** jo likha aur kab save (`writtenAt`, `writtenState`); agle pull mein ±2 min mein wahi stage/value = ECHO, ignore. CRM se aaya badlav usi CRM mein wapas nahi.
- **Conflict (latest wins):** CRM ne app ke baad badla → hum nahi likhte (`write` CONFLICT); app mein CRM ke baad badla → CRM ka purana badlav skip (`lead.crm_conflict`, CONFLICT).
- **Retry:** CRM ne mana kiya → 1, 5, 15, 60 min, 5 baar ke baad FAILED. Down/rate limit/token expire → queue wapas, run fail. Permission nahi → turant FAILED "Reconnect … so Ashniva may write changes back". Ek connection par ek sync (lock `syncLockedUntil`), beech ke badlav 30 sec follow-up job mein.
- **Send existing leads:** dates (default 90 din, max 730), jo CRM mein nahi, 25-25 batch, ~45 sec/run, har lead ke baad cursor save; progress bar + **Stop**; Log STARTED…DONE/CANCELLED; audit `crm.backfill_started` / `crm.backfill_cancelled`.
- **Webhooks:** HubSpot (v3 signature), Zoho (token + channel, 6 din mein auto renew) → turant pull. LeadSquared optional (header `X-Ashniva-Token`, secret ek baar). Salesforce sirf polling.
- **Errors:** 5 baar lagatar fail → **Paused** + Owner/Admin alert (in-app + email); AUTH → "Reconnect needed"; **Resume**.
- **Plan:** Growth+ (`conversions_api`).
**Setup chahiye:** `HUBSPOT_CLIENT_ID`/`_SECRET` (public app, redirect `<web>/api/oauth/crm/hubspot/callback`, scopes `crm.objects.contacts.read/write`, `crm.objects.deals.read/write`, `crm.objects.owners.read`, `crm.schemas.contacts.read/write`; webhooks target `<web>/api/inbound/crm/hubspot`; tokens naye `POST /oauth/2026-03/token` + `/token/introspect` se, v1 nahi). `ZOHO_CLIENT_ID`/`_SECRET` ("Server-based application", redirect `<web>/api/oauth/crm/zoho/callback`; write-back scopes `ZohoCRM.modules.deals.UPDATE`, `ZohoCRM.modules.notes.CREATE`, `ZohoCRM.users.READ`). `SALESFORCE_CLIENT_ID`/`_SECRET` (Connected/External Client App, PKCE, scopes `api refresh_token`, redirect `<web>/api/oauth/crm/salesforce/callback`), optional `SALESFORCE_LOGIN_URL` (default `https://login.salesforce.com`, sandbox `https://test.salesforce.com`). LeadSquared ke liye env nahi. `<web>` = `OAUTH_REDIRECT_BASE` ya `WEB_URL` (webhooks ke liye public HTTPS). Purane HubSpot/Zoho connections naye scopes ke liye **Reconnect**. Worker (`crm-tick` 5 min + `crm-sync`). Migration `20270103100000_crm_write_back`.
**Kaise test karein:** Tests `test/integration/crm-sync.int.test.ts`, `packages/core/src/crm/`, `packages/shared/src/crm.test.ts`. LeadSquared trial ho to: Connect → keys + region → Stage mapping save → test lead (C3) → Sync now → CRM mein lead, Log CREATED → CRM mein stage "Customer" + value → Sync now → lead Won + value (Activity source LeadSquared, Conversions mein Won). App mein Won + value + note + assign → Sync now → CRM mein likha, Log WRITTEN, agle pull par ECHO. Send existing leads → progress, STARTED … DONE.
**Limits:**
- Write-back: HubSpot deal stage nahi likhte (sirf contact ka lead status / lifecycle stage; lifecycle peeche nahi jaata). Salesforce mein convert hua lead bina Opportunity ke sirf note leta hai. Zoho/Salesforce/HubSpot mein deal na ho to value kahin nahi likhi jaati (Log mein skipped). Owner unassign CRM mein nahi jaata. Notes sirf naye note ke roop mein (CRM se notes wapas nahi aate).
- LeadSquared ka `OwnerIdEmailAddress` update docs mein listed nahi; reject ho to us lead ka write FAILED/retry. Salesforce Task ka Status "Completed" maana hai (org mein alag ho to note fail).
- Echo pehchaan ±2 min window aur likhi stage/value par; CRM ka clock bahut alag ho to echo CRM change maana ja sakta hai (latest-wins phir bhi app wala rakhta hai jab tak CRM badle nahi).
- Send existing leads: max 730 din; 3 try fail hua lead dobara nahi.
- Salesforce webhooks nahi (15 min polling). LeadSquared webhook payload padha nahi jaata, sirf pull trigger.
- Zoho notifications localhost par nahi (public URL chahiye); polling chalti rehti hai.
- Salesforce REST docs pages automation se HTTP 403 dete hain (10 Dec 2026); search index se create/update/query/describe/refresh/Task text confirm hua, poora page nahi padha. Hum v62.0 par (latest Winter '27 = v68.0, v62 abhi supported).
- Koi bhi CRM asli account par test nahi hua (sab fetch mock).

### C9. Predicted lead value (lead scoring)
**Kya hai:** Har naye lead ko 0-100 score aur "likely worth" value, top 3 kaaran ("Phoned in", "Contacted within an hour", "Came from Meta ads"…). Model har workspace ka apna (Qualified/Won vs Lost se seekhta hai). Optional: predicted value early conversion ke roop mein Meta/Google ko.
**Kahan milega:** Leads inbox score pill; lead sheet **Predicted value** section; Conversions → **Predicted lead value** card (rule-based ya trained, marked leads, AUC, kya seekha, **Retrain now**, "Send predicted value to ad platforms").
**Kaise kaam karta hai:**
- **Features:** platform, source, campaign, bhare fields, email/phone hai ya nahi, pehla contact kitni der mein (audit log), website behaviour (pages, return visits, intent score — hash match), call vs form, region.
- **Model:** explainable logistic regression (L2), `packages/shared/src/lead-scoring.ts`. Qualified/Won = achha, Lost = bura (New/Contacted training mein nahi). Kam se kam 30 marked (har taraf 5), warna **rule-based** weights; 3 se kam baar dikha feature = weight nahi. Value = score% × average Won value (365 din); Won value na ho to sirf score.
- **Kab:** `lead-scoring-tick` har 10 min naye leads; `lead-scoring-train` roz 02:30 (server time) retrain + open leads (90 din) rescore; **Retrain now** (Manager+).
- **Send predicted value (default off):** Meta — alag event (default `QualifiedPredicted`), id `<lead>-PREDICTED`, ek baar; asli stage/value pehle aaye to queued predicted **Skipped** (double count nahi). Google — chuni stage (default Won) **usi order id** (`<lead>-WON`) se early (gclid zaroori); asli Won par naya conversion nahi, value aane par restate (`adjust_order_id`). Sirf New/Contacted, bina value, 7 din ke andar, score ≥ threshold. Log mein "Predicted value" label.
- **Lost / spam (asli mein us stage tak na pahuncha ho):** `<order id>-x` "(retraction)" row: Google Data Manager — retraction nahi, usi transactionId se value **0** restatement (count 1); legacy Google Ads API — `RETRACTION` adjustment (value aur count 0; 24 ghante se purana aur 54 din tak, tab tak queue; 54+ din → SKIPPED); Meta — SKIPPED "Meta's Conversions API can't take back an event it already received". Predicted abhi QUEUED tha → SKIPPED; pehle asli Won hua tha → kuch nahi.
- Settings change audit `lead_scoring.settings_changed`.
**Setup chahiye:** Worker. Team leads ko Qualified/Won/Lost mark kare aur Won par value daale. Bhejne ke liye Conversions (Meta/Google) on.
**Kaise test karein:** Demo → Leads inbox mein score pill (ya Retrain now) → lead mein reasons → 30+ leads mark (kuch Won value) → Retrain now → "Trained on your leads". "Send predicted value" on → naya lead → Conversions log mein "Predicted value" event → lead Qualified → predicted Skipped (agar bheja nahi tha). Tests: `packages/shared/src/lead-scoring.test.ts`, `test/integration/lead-scoring.int.test.ts`.
**Limits:**
- Meta ka predicted event wapas nahi liya ja sakta (CAPI mein retraction/delete nahi); log mein SKIPPED row.
- Google Data Manager mein retraction nahi, sirf value 0 restatement — count 1 hi rehta hai. Data Manager "multi-source conversions" ke pehle 14 din value updates band (Google docs).
- Legacy Google Ads API retraction 54 din tak; Google Ads API June 2026 se naye offline-conversion users nahi le raha, isliye legacy sirf allowlisted workspaces.
- "Pehla contact" status-change audit se; app mein record na hue call/WhatsApp nahi ginte.
- Training ek process mein (5000 leads tak); bade workspaces ke liye sampling nahi.
- Model har raat badal sakta hai, isliye purane open leads ka score bhi badalta hai.

### C10. Call tracking aur AI call scoring (Exotel, Twilio)
**Kya hai:** Ads se aane wali phone calls ka poora hisaab: kis source/campaign/ad click se aayi, answer hui ya miss, recording, aur AI read-out (intent, qualified haan/na, summary, sentiment, outcome, next step). Har caller ek lead (phone se dedupe), missed call par alert, aur AI ne qualified bola to lead **Qualified** — jo Meta/Google ko offline conversion jaata hai (E1/E2). Ye F12 (site par number swap + generic webhook) ke upar provider-connected flow hai.
**Kahan milega:** Leads → **Calls** card (`/w/<id>/leads/calls`): **Calls** tab (KPI: Calls, Answered, Missed, Qualified (AI), Avg. talk time; filters: caller number, status, AI score, outcome; row → panel: status, talk time, tracking number, ad click, lead link, **recording player**, AI score + **Score now / Score again**, transcript), neeche **Calls by campaign** (spend, calls, answered, qualified, **cost per qualified call**). **Setup** tab: provider connect, Call handling (forward number, missed-call alerts, recording, AI call scoring, "Qualified calls qualify the lead", Exotel source IPs), **Tracking numbers**. Lead panel → **Calls** list (C1); platform page par Lead ROI ke neeche bhi Calls by campaign (C2).
**Kaise kaam karta hai:**
- **Provider adapter** (`packages/core/src/telephony.ts`): Exotel aur Twilio webhooks ek shape (`CallEvent`) mein; record `packages/core/src/call-tracking.ts`. Tables `call_providers` (workspace ka ek provider; token/secret **encrypted**, webhook address ka sirf **hash**), `call_tracking_numbers`, `calls`.
- **Connect:** Exotel = Account SID + API key + API token + region (`api.in.exotel.com` India / `api.exotel.com` Singapore). Twilio = Account SID (AC…) + auth token. Connect par harmless read se check (Exotel `GET /v1/Accounts/<sid>/Calls.json`, Twilio `GET /2010-04-01/Accounts/<sid>.json`), galat → 400. Do address **ek baar** dikhte hain: **voice** (`/api/inbound/telephony/ct_live_…/voice`) aur **events** (`/api/inbound/telephony/ct_live_…`). "New webhook address" purana band karta hai; provider badla to naya address.
- **Twilio webhook:** `X-Twilio-Signature` check (base64 HMAC-SHA1 auth token se, poora URL + sorted POST params); galat → 401, dusre Account SID ki call → 403. Voice URL TwiML deta hai: `<Dial action=… record="record-from-answer-dual" recordingStatusCallback=…><Number>forward number</Number></Dial>`. `<Dial action>` ka `DialCallStatus`/`DialCallDuration` asli outcome (caller leg "completed" hone se missed call answered nahi banti).
- **Exotel webhook:** Exotel sign **nahi** karta, isliye (1) secret address, (2) optional **source IP / CIDR list**, (3) har call **Call Details API** (`GET https://<host>/v1/Accounts/<sid>/Calls/<CallSid>.json?details=true`, Basic auth) se confirm — Exotel ko call na pata ho → 401. Exotel ka record webhook se upar (`Details.Leg2Status` = business leg ka outcome, `Details.ConversationDuration` = talk time). API down → call "not confirmed" ke saath save + provider par error. StatusCallback (JSON/form) aur Passthru (GET) dono; times IST (+05:30). Connect applet **Dynamic URL** = voice address; jawab `{"fetch_after_attempt": false, "destination": {"numbers": ["+91…"]}}`.
- **Ek call, kai webhooks:** `(workspace, provider, CallSid)` par ek row; baad ke webhooks merge (dial outcome wins, recording baad mein judti hai). Outgoing calls ignore.
- **Source:** "To" number (ya ExoPhone) ke last 10 digits se tracking number. **One source** number: platform / campaign / UTM source / label. **Website pool (DNI)** number: site ki number list (`site_call_numbers`, F12) mein bhi; tracker har visit ko pool se ek fixed number dikhata hai (sabse kam-recently dikhaya pehle), call (1 ghante ke andar) us visit tak → utm, **gclid/fbclid** (visit ka ya usi visitor ka pichhle 90 din ka), Campaign match. Visitor par phone ka hash (SiteIdentity) save.
- **Lead:** caller number (last 10 digits) se lead; na mile to naya lead: source "Phone call", platform/campaign call ke source se, gclid (DNI Google click), form answers mein number called / source / status. Naye lead par spam + routing + SLA (C5) aur pehla stage conversions mein. Answered call = first contact "call".
- **Missed call alert:** missed/busy par ek baar `lead_sla.missed_call` (lead owner, warna Owner/Admin/Manager) — in-app + **Speed to lead** group wale Slack/webhook channels (D3); link call par khulta hai.
- **Recording:** browser ko provider URL/credentials kabhi nahi. `GET /api/workspaces/<id>/calls/<callId>/recording` us waqt provider se laata hai (Range, `no-store`), sirf `leads:manage`, rate-limited, audit `calls.recording_played`. Sirf provider hosts: Twilio `api.twilio.com` (usi account ka path, `.mp3`), Exotel `*.exotel.com` (Basic auth), Amazon S3; https only.
- **AI (worker job `call-ai`, 3 tries backoff; `calls-tick` har 10 min atke jobs):** answered + recorded + ≥15 sec + "AI call scoring" on → **transcribe** (Gemini `generateContent` inline audio ~14 MB tak; OpenAI/compatible `/v1/audio/transcriptions`, model `AI_TRANSCRIBE_MODEL` ya `gpt-transcribe`, 25 MB; Anthropic audio nahi leta → setting on nahi hoti) → **score** (JSON: intent, qualified, summary, sentiment, outcome booked/price_asked/info/complaint/spam/wrong_number/other, nextStep). Tokens `calls.transcribe`, `calls.score`. Tokens khatam / AI off / recording nahi → "skipped" + reason (retry nahi); provider busy → retry, aakhri par "failed". 30 min se lambi call transcribe nahi.
- **Qualified → conversion:** "Qualified calls qualify the lead" on + lead New/Contacted (spam nahi) → `changeLead` se **Qualified** (audit "AI call scoring") → conversions: Google tab jab gclid ho, Meta tab jab lead Meta platform ka ho (static Meta number → phone hash) ya Meta click (fbc). Destinations, stage mapping, plan, spam — Conversions page ke hisaab se.
- **Privacy:** `data:view` (Analyst/Client) ko caller number masked (`••••1234`) aur transcript nahi; recording sirf `leads:manage`.
**Setup chahiye:** Exotel ya Twilio account + virtual numbers. Connect/numbers/settings `integrations:manage`; recording, Score now `leads:manage`; dekhna `data:view`. Public HTTPS (local par ngrok/cloudflared). Env `TELEPHONY_WEBHOOK_BASE`, `AI_TRANSCRIBE_MODEL` (optional), AI ke liye `AI_PROVIDER=GEMINI`/`OPENAI` + `AI_API_KEY`. Worker. Migration `20270107150000_call_tracking`.
- **Twilio:** number → Voice "A call comes in" = **voice** address (HTTP POST); Status callback = **events** address; Setup → "Forward calls to" mein business phone.
- **Exotel:** App Bazaar flow: Connect applet → Dynamic URL = **voice** address (ya Connect mein seedha number + recording on), flow ke end par Passthru = **events** address (ya StatusCallback). Optional Exotel IPs "source IPs" mein.
- **DNI:** Site analytics → site → Calls mein **main number** set; Calls → Setup → Tracking numbers → "Website pool" se pool numbers (jitne ek saath visitors, utne numbers).
**Kaise test karein:** `pnpm exec vitest run --project integration test/integration/call-tracking.int.test.ts` (Twilio signed webhooks, Exotel confirm + IP list, DNI gclid, missed alert, recording proxy, AI score → Qualified, retries), `packages/core/src/telephony.test.ts`, `apps/web/app/w/[workspaceId]/leads/calls/page.test.tsx`. Haath se (Twilio): connect → voice + events URL Twilio number par (ngrok) → forward number → call karo → Calls tab (In progress → Answered/Missed), recording play, AI on ho to score. Bina provider: test file jaisa `X-Twilio-Signature` (HMAC-SHA1(auth token, URL+params)) bana kar curl form POST.
**Limits:**
- Ek workspace = ek provider account. 100 tracking numbers per workspace; DNI pool site ki 25 numbers wali list mein.
- Exotel webhooks unsigned — confirmation Call Details API par (API down → "not confirmed"). Twilio JSON webhooks (`bodySHA256`) aur shared-key signatures nahi; sirf default auth-token signature.
- Recording sirf jab provider rakhe (Exotel mein Connect applet mein on). Speaker labels AI ka andaza. AI score sujhav hai, galat ho sakta hai.
- Meta ko phone-only call event tabhi jab lead Meta platform ka ho (warna Meta click chahiye).
- Docs se confirm: Twilio signature, voice params, recording `.mp3`; Exotel StatusCallback (koi signature nahi), Passthru, auth, Call Details; Gemini audio (20 MB, 32 tokens/sec); OpenAI transcriptions (25 MB, `gpt-transcribe`). **Assumed** (asli account par test nahi): Passthru mein Connect ke baad `DialCallStatus`/`DialCallDuration`/`RecordingUrl`; Exotel Dynamic URL JSON format (search snippet se); Exotel recording URL S3/`*.exotel.com` par Basic auth se; incoming Call Details mein `To`/`PhoneNumberSid` = ExoPhone; Twilio `Timestamp` param; Twilio recording Account SID + auth token Basic auth se; Gemini inline audio images jaisa format; OpenAI response mein `usage` na ho to tokens 32/sec se estimate.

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
**Kaise kaam karta hai:** Anomaly har ghante; campaign mute (snooze); alert mein signed link → `/alert-action` → Pause ya 7 din mute. Channels: **Slack** (Add to Slack OAuth ya webhook URL paste), **WhatsApp** (Meta Cloud API template, +country numbers, Graph v27), **webhook** (signed); workspace aur alert type se limit, Test button, last error, max 5. Delivery SSRF-safe. **Push notifications** (D10) ek aur channel hai (per-type opt-in). Naye alert types: `creative.fatigue` (B8), `lead_sla.*` (C5), CRM sync paused (C8).
- **Phase 7:** missed-call alert `lead_sla.missed_call` (C10, Speed to lead group ke channels par); "Client update … is ready for review" (J2, Slack/webhook bhi); `client_work.*` (J6) — Settings → Notifications mein email preference **`clientWork`** ("Client approvals, requests and tasks"), Settings → Alerts mein opt-in channel group. Client ko jaane wale **milestone alerts** (campaign live, 80% budget, goal reached, big sale/lead day) team alerts nahi, client updates (J2) ka hissa hain; Invoice draft ready (J7), onboarding finished (J1).
**Setup chahiye:** Slack keys (one-click ke liye), WhatsApp Business number/token/template, email.
**Kaise test karein:** Ek webhook channel banao (jaise webhook.site ya local listener) → Test → payload aaye.
**Limits:** Asli WhatsApp account se test nahi hua. Saare recipients ek `To` mein jaate hain.

### D4. Automations (rules + ask-first)
**Kya hai:** If/then rules: ROAS/CPA/CPC/CTR/spend par pause, activate, budget up/down, notify.
**Kahan milega:** Sidebar → **Automations** → New / rule kholo; suggestions Overview "today" list mein.
**Kaise kaam karta hai:** Worker har 5 min; cooldown, scope, dry-run preview, run history; templates workspace currency ke hisaab se. **Ask first** mode mein action nahi hota, suggestion banta hai (Approve/Dismiss, 7 din mein expire). AI "rule from sentence" sirf form bharta hai.
- **Approvals panel ("Waiting for your approval") ab ye bhi leta hai:** AI copilot (D7) ke suggestions, jisme **ek ad / ad group ka pause** (`PAUSE_AD`, `ACTIVATE_AD`, `PAUSE_AD_GROUP`, `ACTIVATE_AD_GROUP`; Meta, Google, Demo) bhi; aur **balanced budget pairs** — copilot budget shift aur Budget optimizer (D8) — `DECREASE_BUDGET` + `INCREASE_BUDGET` exact rakam (`amount`, ad account currency) aur ek `pairKey` ke saath, ek row "A → B" (**Approve both**). Ek half approve/dismiss = dono; pehle cut, phir increase; increase fail ho to cut undo, isliye total daily budget nahi badalta.
- Pending budget suggestions client ko approval ke liye bhi bheje ja sakte hain (J3); client ka approve budget nahi badalta, apply yahin se.
**Setup chahiye:** Growth+ (`automation_rules`), `campaigns:edit`.
**Kaise test karein:** Seeded rule kholo → Preview → Run now → history; ek rule ko ask-first karke suggestion approve karo.
**Limits:** Money thresholds currency convert nahi hote; do log saath approve karein to budget do baar badal sakta hai. Rules khud abhi sirf campaign level par chalte hain; ad-level sirf copilot suggestions mein.

### D5. Activity log
**Kya hai:** Kisne kya badla (audit).
**Kahan milega:** Sidebar → **Activity** (Owner/Admin, `audit:view`).
**Kaise test karein:** Campaign pause karke yahan entry dekho.
**Limits:** Kuch actions raw code naam dikhate hain.

### D6. Integrations page (overall)
**Kya hai:** Ek page par: Ad platforms (Reddit, Quora bhi — B10), Ad accounts, sample data, **CRM & website leads**, **Google Ads lead forms**, **CRM sync** (C8), **Exports** (H1). Shopify stores ka detail LTV page (B9) par; Looker Studio / Zapier / Make Developer API key se (H5, H6).
**Kahan milega:** Sidebar → **Integrations**.
**Kaise test karein:** Har section khul kar empty state/forms dikhne chahiye.

### D7. AI copilot (Ask AI)
**Kya hai:** Top bar ka **Ask AI** chat. English/Hinglish mein poochho ("Is hafte Meta ka CPL kyon badha?") — jawab workspace ke apne numbers se: chhota text, highlight numbers, chhota chart, aur suggested actions (campaign pause, **ek ad pause**, budget shift, alert banana) buttons.
**Kahan milega:** Har workspace page → top bar **Ask AI** (sparkle). Sheet mein example sawaal, "What it can read for you", **New chat**, **History** (sirf apni chats, delete bhi).
**Kaise kaam karta hai:**
- **Tool calling, SQL nahi:** sirf 9 read-only tools — `list_campaigns`, `ad_metrics`, `leads_breakdown`, `recent_leads`, `lead_roi`, `site_analytics`, `conversions_status`, `recent_alerts`, `creative_fatigue`. Sab workspace ke andar (doosre workspace ka id → "No campaign with id … in this workspace"); args zod se check, galat args/unknown tool par error model ko, crash nahi. Max 4 rounds × 4 tool calls. Chart server tool ke numbers se banata hai.
- **Permissions:** sab tools `data:view`; `recent_leads` sirf `leads:manage` (Owner/Admin/Manager) ko, aur sirf first name, status, platform, campaign, date, value — email/phone/poora naam/form answers kabhi nahi. Error texts mein emails/lambe numbers mask. Alerts tool sirf poochne wale ki notifications.
- **Actions (ask-first):** model sirf suggest karta hai; server check karta hai (campaign/ad isi workspace ka, ACTIVE; `pause_ad` sirf jab connector ek ad pause kar sake; budget shift dono campaign ek ad account par, dono par daily budget, 5–50%). Pause / ad pause / budget shift → **Automations → Suggestions** mein PENDING (chhupa rule "AI Copilot suggestions"); approve par hi badlav (D4). Ad pause `changeEntityStatus` → connector `setAdStatus`/`setAdGroupStatus`, audit `ad.paused` / `ad_group.paused`, campaign chalta rehta hai. Budget shift = balanced pair (D4). Create alert → NOTIFY-only rule (turant active). Sirf poochne wala, `campaigns:edit` + `automation_rules` ke saath. Audit `copilot.suggestion_queued`, `copilot.alert_created`.
- **History:** har user ki alag (`AiConversation`/`AiMessage`); doosre user ko 404. Follow-up par pichhle 6 turns.
- **Tokens/limits:** plan feature `ai_assistant`; har round feature key `copilot.chat` par tokens; kam → 402 `AI_TOKENS_EXHAUSTED`, locked org → 402. 60 sawaal/user/din, 12/10 min, 1000 characters.
**Setup chahiye:** AI key (Admin → API keys → AI), plan mein AI assistant + AI tokens.
**Kaise test karein:** Demo → **Ask AI** → "Is hafte Meta ka CPL kyon badha?" → numbers, chart, "Send for approval" → Automations → Suggestions. "Kaunse ads thak gaye hain? Jo sabse thaka hai use pause karna chahiye?" → "Pause ad …" → Approve → ad Paused, campaign Active. Analyst se: button ki jagah "A manager can approve this", "Recent leads" tool nahi. Test: `test/integration/ai-copilot.int.test.ts` (AI stub).
**Limits:** Ad / ad group pause sirf Meta, Google aur Demo par (baaki connectors mein `setAdStatus` nahi; purana suggestion approve karo to error "can't pause a single ad from here yet. Do it in its own ads manager."). Rules abhi bhi sirf campaign level par; ad-level sirf copilot suggestions mein. Jawab streaming nahi. Local par AI key nahi to button "not available" reason dikhata hai.

### D8. Budget optimizer
**Kya hai:** Roz dekhta hai kaunse campaigns paisa sabse saste achhe leads mein badalte hain, aur daily budget kamzor se achhe campaigns ki taraf move karne ka plan banata hai — aapki limits ke andar.
**Kahan milega:** Sidebar → **Automations** → "Budget optimizer" card (`/automations/budget-optimizer`). Moves Automations ke "Waiting for your approval" panel aur Overview "today" list mein bhi.
**Kaise kaam karta hai:**
- Goal: **Cost per qualified lead**, **Cost per won lead** ya **Won-value ROAS** (Lead ROI ke numbers). Lookback 14–90 din (default 28), naye din zyada weight (half-life default 7 din).
- Har campaign ki diminishing-returns curve `results = a × spend^b` (b 0.2–1; budget kabhi badla hi nahi to bend 0.7 ki taraf). Budget aise baanta jaata hai ki har campaign par "agla rupee" barabar kaam kare (equal marginal return).
- **Guardrails:** total **fixed** (sirf move) ya **capped** (optional target: result itna sasta / ROAS itna upar ho tabhi badhao); **max % change per day** (default 20%); **min budget**; **excluded campaigns**; **allowed platforms**; **learning-phase protection** (pichhle N din mein edit / naya start / delivery "LEARNING" → haath nahi). **Minimum data** (spend, din, results) na ho → "Too little data". Ad-set budget (Meta ABO) / lifetime budget → "No daily budget".
- **Ask first (default), balanced pairs:** moves pairs mein (`pairBudgetMoves`: sabse bada cut sabse bade increase ko pehle). Example: Weak −₹300, Fine −₹100, Good +₹200, Nice +₹200 → Weak→Good ₹200, Weak→Nice ₹100, Fine→Nice ₹100. Alag currency accounts mein har side apni currency (`splitAmount`). Approve/dismiss D4 jaisa, isliye kuch hi pairs approve karne par bhi total same. Fixed mode ka bacha cut = "cut-only" pair; capped mode ka bina-cut increase = "increase-only". Page par **Balanced pairs** (**Approve pair**/dismiss), moves table status (Waiting / Applied / Partly applied …). **Approve all** pair-by-pair (cut-only, pairs, increase-only). 7 din expire. Purane (pairs se pehle ke) proposals per-move percent wale. Naya plan purane waiting moves replace karta hai; settings badalne par withdraw.
- **Auto-apply:** sirf "Apply moves without asking" on ho to seedha `setCampaignDailyBudget`.
- **Audit:** `campaign.budget_changed` "Budget optimizer: <naam> (approved)" / "(auto)", `budget_optimizer.proposed`, create/update/delete, report, fail; team ko notification.
- **Before/after report:** pehle move ke 7 din baad: 7 din pehle vs baad, har campaign ka cost per result / ROAS aur verdict ("better" / "not better, revert karne ka sochein").
- Worker `optimization-tick` har ghante (optimizers din mein ek baar ~07:00 UTC, due reports).
**Setup chahiye:** Growth+ (`automation_rules`), `campaigns:edit` (dekhna `data:view`); leads par Qualified/Won status, Won par value (ROAS goal); campaign-level daily budget.
**Kaise test karein:** Load sample data → Budget optimizer → **New optimizer** (goal "Cost per qualified lead", learning days 0, chhote minimums) → **Run now** → "Plan of …" aur "Every campaign it checked" → ek pair **Approve pair** (dono budget badlein, total wahi, Activity mein entry), doosra dismiss → Approve all → "Applied". "Apply moves without asking" on → Run now → "Applied automatically". Report test: `test/integration/budget-optimizer.int.test.ts`.
**Limits:** Lead status/value baad mein bharti hai, isliye bilkul naye dinon ke results kam dikhte hain (recent weighting ise thoda bhaari banati hai); naye campaigns ke liye minimums badhao. Cut aur increase do alag platform calls: increase fail par cut undo; undo bhi fail ho to suggestion par "check the budgets on the platform". Auto-apply pairs nahi banata (sab moves ek saath). Curve simple hai (ek power curve per campaign), seasonality/auction changes model nahi. Sample par sab simulated.

### D9. Incrementality (geo holdout tests + conversion lift)
**Kya hai:** Attribution batata hai kisne lead ko chhua; incrementality batati hai ki ads na hote to lead phir bhi aati ya nahi. Verdict jaise "Ads brought about 38% extra leads (range 21–55%)."
**Kahan milega:** Sidebar → **Reports** → "Incrementality" card (`/reports/incrementality`).
**Kaise kaam karta hai:**
- **Geo holdout test:** test regions (ads band) aur control regions (ads chalte) — Indian states/cities ya countries; campaigns, dates (7–90 din), metric (leads, qualified, won, won value), pehle ke din (default 28).
- **Ads band karne ke 3 tareeke:** (1) **Exclude the regions** — **Meta** (Graph v26.0): ad sets ki `targeting` padh kar Targeting Search API se region/city keys (exact naam; do desh mein same naam ho to jo campaign target karta hai), `excluded_geo_locations` mein jodna; har ad set ki **original targeting save** (kabhi API response mein nahi) aur end par **bilkul wahi wapas**; beech mein fail ho to pehle wale turant restore. **Google Ads**: `geoTargetConstants:suggest` se constants, campaign par **negative LOCATION criteria**; advertiser ki pehle wali exclusion dobara nahi; end par sirf app ke banaye criteria remove. **Fallback with exact reason** (Meta Advantage+ shopping, Google Smart / Local Services / Travel, naam na mile / ambiguous) → "manual" + "Follow these steps instead", kuch nahi badla. (2) **Pause the campaigns** jo sirf test regions mein chalte hain, end par resume. (3) **I'll do it myself** — sirf steps.
- Future start → "Starts soon"; worker start/end karta hai aur end par sab wapas on. "Finish now" / "Stop and discard".
- **Measurement:** leads region se (form ke city/state/country, Bombay → Mumbai, MH → Maharashtra, city se state, country ke liye phone code bhi). Site analytics location store nahi karta, isliye sirf leads; bina location wali alag ginti.
- **Estimate:** difference-in-differences (during ÷ before index; lift = control index ÷ test index − 1), range bootstrap (2,000, 95%). Kam data par message ("Too few leads before the test…"). Chart mein dono groups ka daily level + start par dotted line.
- **Conversion lift studies (Meta):** results haath se (lift %, range, extra conversions, ya test/holdout conversions + sizes) ya **CSV import**; groups diye hon to lift aur range khud (Poisson rate ratio). Saath mein platform ke attributed conversions, Leads mein us platform ki leads, aur "About 6 in 10 conversions the platform claimed were truly extra."
- Audit: test create/start/complete/cancel, `campaign.locations_excluded` / `campaign.locations_restored`, pause/activate ("Geo test: …"), studies.
**Setup chahiye:** `campaigns:edit` (start/stop, studies), dekhna `data:view`; lead forms mein city/state/country (Meta Instant Forms ke standard "city"/"state" chalte hain).
**Kaise test karein:** Sample data → Incrementality → **New geo test** → Cities: test Pune, control Mumbai → sample campaign → "Exclude the regions" → **Start test** ("Regions excluded by the app", simulated) → **Finish now** ("Switched back on" + verdict). **Add study** → lift 38, range 21–55, extra 380, attributed 1000 → "About 4 in 10…". Tests: `packages/connectors/src/ad-status-locations.test.ts`, `test/integration/incrementality.int.test.ts`.
**Limits:** Location exclusion API se sirf Meta, Google aur sample connector; baaki manual steps. Meta region naam se dhundha jaata hai, isliye lead form ke naam (Maharashtra, Pune) Meta ke naam se match hone chahiye; na mile to reason ke saath manual. Test ke beech advertiser Meta ad set targeting badle to end par test se pehle wali targeting wapas aati hai (exact restore). Regions ki pehchaan lead form fields par tiki hai. Test aur control regions milte-julte hone chahiye; app check nahi karta. Meta lift study API se import nahi (manual/CSV). Asli Meta/Google account par exclusion nahi chalaya (mocked fetch tests).

### D10. Installable app (PWA) aur push notifications
**Kya hai:** Web app phone/computer par app ki tarah install (Add to Home Screen / Install), offline par "You're offline" page, aur zaroori alerts push notification se — app band ho tab bhi.
**Kahan milega:** Browser ka Install button / Share → Add to Home Screen; Settings → **Notifications** → "Push notifications" card.
**Kaise kaam karta hai:**
- **Manifest** `/manifest.webmanifest` (icons 192/512 + maskable); client portal ka apna branded manifest (G4).
- **Service worker** `/sw.js`: sirf `/_next/static/*` aur icons cache; **`/api/*` aur pages kabhi cache nahi**. Network na ho to `/offline.html`. Development mein asset caching ke bina.
- **Push:** "Turn on for this device" → permission → subscription user ke saath save; max 10 devices; device hatana; "Send a test".
- **Push types (per-type opt-in, pehli baar sab on):** New lead, Lead assigned to you, Lead not followed up in time (SLA), Ads paused, Budget alerts, Unusual spend. Mapping `lead.new`, `lead.assigned`/`lead_sla.assigned`, `lead_sla.missed`/`lead_sla.escalated`/`sla.*`, `site.ads_paused`/`campaign.paused`/`rule.paused`, `spend.budget_alert`/`spend.budget_reached`/`spend.billing_issue`, `anomaly.*` — `notify()` ka naya channel. Phase 7: "Client approvals and tasks" (`client_work.*`, J6). **New lead** push Meta sync (7 din se purane nahi) aur CRM/website intake par, sirf push (bell nahi), Owner/Admin + workspace Managers ko. Digest, sync failure jaise baaki push mein nahi.
- **Protocol:** koi library nahi — VAPID JWT (ES256, RFC 8292) + aes128gcm (RFC 8291) `node:crypto` se; unit tests RFC 8291 Appendix A vectors. Sirf jaane push services (FCM, Mozilla, Apple, Windows; `WEB_PUSH_EXTRA_HOSTS` se aur). 404/410 ya 10 baar lagatar fail par device hatta hai.
- **Mobile layout:** Leads inbox, Overview aur Alerts 375px par check: leads table card-style, lambi email/title wrap, alert ke tap area bade.
**Setup chahiye:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (API + worker dono; command `.env.example` / DEPLOY.md → "Push notifications"). HTTPS (ya localhost). iPhone/iPad par pehle Home Screen par add (iOS 16.4+).
**Kaise test karein:** Keys banao → tester env → API + worker restart → Chrome mein Install → Notifications → "Turn on for this device" → "Send a test" → click par app khule. CRM & website leads se lead → "New lead" push; switch off → push nahi. DevTools → Offline → reload → "You're offline"; Cache Storage mein koi `/api/` nahi.
**Limits:** Asli phone par test nahi hua (unit tests RFC vectors, integration tests nakli push service). Push payload max ~3.9 KB. Client portal ke clients ke liye push nahi.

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
- **Events log mein naye row types (phase 6):** **Predicted value** events (label + badge, C9); `<order id>-x` **(retraction)** rows jab predicted lead Lost/spam ho (Google value 0 restatement ya legacy RETRACTION, Meta par SKIPPED); CTWA events `business_messaging` (C7); Shopify **Purchase** events aur refund restatements (B9). Spam leads (C6) aur abandoned forms (I3) ke events kabhi nahi jaate.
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
**Limits:** Privacy policy mein batana zaroori. AI summary ke liye F21 dekhein.

### F7. Returning (cohorts)
**Kya hai:** Visitors wapas aate hain ya nahi.
**Kahan milega:** Tab **Returning**.

### F8. Ads & leads (attribution)
**Kya hai:** Kaunse ads/channels ne leads laaye; saath mein money lost, ad vs page mismatch, Tag your ads, Calls & WhatsApp cards.
**Kahan milega:** Tab **Ads & leads**.
**Kaise kaam karta hai:** Lead ka hashed email/phone visit se match karke ad/channel ko credit; won leads Meta (ad click) aur Google (gclid) ko jaate hain.
**Kaise test karein:** UTM/gclid ke saath page kholo → form mein email daal kar submit → wahi email se lead (C3 se) bhejo → yahan credit.

### F9. Multi-touch attribution (8 models + paths)
**Kya hai:** Lead se pehle ke saare visits mein credit baantna.
**Kahan milega:** Ads & leads → "Credit across every visit" (Channels/Campaigns) aur "Paths to a lead".
**Kaise kaam karta hai:** Rule models: **First**, **Last**, **Linear**, **Time decay** (7 din half-life), **Position** (U-shape), **Last non-direct**. Data-driven: **Markov** aur **Shapley** (F22).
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
- Provider account connect, recording, AI scoring aur Calls page ke liye C10 dekhein; C10 ke "Website pool" numbers isi list mein judte hain.
**Setup chahiye:** Call provider se numbers + webhook URL provider mein.
**Kaise test karein:** Page par `tel:` link tap karo → event; curl se token URL par sample call log bhejo.
**Limits:** Knowlarity docs sirf partly verify hue. Exotel ke POST status callbacks mein bina timezone ka time ho to server time use hota hai. Main number par aayi calls visit se nahi judti. Asli provider account use nahi hua.

### F13. Experiments (A/B tests)
**Kya hai:** Page par text badalna, element chhupana, link badalna — variants A–D.
**Kahan milega:** Tab **Experiments** → A/B tests.
**Kaise kaam karta hai:** Status Draft/Running/Paused/Stopped; max 20 per site; goal (form_submit, call_click, whatsapp_click ya page goal); Bayesian result, 100+ visitors aur 95% probability par winner. Page max 0.3 sec hidden rehta hai jab variant lagta hai. Code add nahi hota.
**Setup chahiye:** `campaigns:edit`.
**Kaise test karein:** Test page par ek heading ka text replace karne wala test banao → Running → incognito mein kholo → variant dikhe.
**Limits:** Script async hai, isliye paint se pehle variant lagna script timing par depend karta hai. Variants consent se pehle lagte hain, par consent milne tak kuch record nahi hota. Landing pages ka A/B test tab (I1) bhi yahin test banata hai, custom domain par bhi.

### F14. Install & goals: goals, consent
**Kya hai:** Goals (thank-you page ya event jaise `form_submit`), custom events (`ashniva("event", ...)`), consent mode.
**Kahan milega:** Tab **Install & goals** → Goals, consent instructions, Automatic actions, Share with your client.
**Kaise kaam karta hai:** Consent attribute ke saath script tab tak record nahi karta jab tak `ashniva("consent", true)`; ek aur attribute se script khud accept/decline banner dikhata hai. Google Consent Mode v2 (I4) aur abandoned forms (I3) ki settings Landing pages → **Forms and consent** mein hain.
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

### F21. Recordings ka AI summary
**Kya hai:** Recording ke neeche **What happened** box: (1) is visitor ne kya kiya aur kahan atka, (2) "Why people leave <page>" — us page ki recent recordings mila kar.
**Kahan milega:** Site analytics → Recordings → recording chuno → **Summarize visit** aur **Explain this page**; English/Hinglish toggle.
**Kaise kaam karta hai:**
- **Facts, typed text nahi:** rrweb se sirf ginti (clicks, scrolls, inputs, sabse lamba idle) — input ka text padha hi nahi jaata. Site events se steps: pages, rage/dead clicks (selector), JS errors, form start/field/error/submit (sirf field naam), calls/WhatsApp. Emails/lambe numbers mask.
- **Ek visit:** summary + 0–4 "stuck points"; cache per recording (`SiteReplaySummary`), language badalne par naya.
- **Page:** last 30 din ki max 40 recordings — kitne wahin se nikle, median time, scroll, rage/dead clicks, errors, form ka atka field, device split → 2 sentence + 2–5 reasons + 1 fix; 24 ghante cache.
- **AI na ho to bhi:** key/plan/tokens na hon ya AI fail ho to rule-based summary (source "RULES"), error nahi. AI ho to tokens `replay.summary` / `replay.pageSummary`.
- **Regenerate** sirf `campaigns:edit` (Manager+), ek minute mein ek baar (429); dekhna `data:view`. Doosre workspace ki site → 404.
**Setup chahiye:** Tracking + Session replay on. AI ke liye AI key + `ai_assistant` + tokens (warna rules summary).
**Kaise test karein:** "Frustrated" recording → **Summarize visit** → "Started the form but stopped at the …" → **Explain this page** → Hinglish toggle. Test: `test/integration/replay-summary.int.test.ts`.
**Limits:** Page summary recording ke last page (ya first page) par hota hai; UI mein path khud nahi chun sakte. Sirf recordings wale visits gine jaate hain.

### F22. Data-driven attribution (Markov, Shapley)
**Kya hai:** 6 rule models ke saath do models jo apne data se seekhte hain ki kis channel/campaign ko kitna credit mile.
**Kahan milega:** Ads & leads → "Credit across every visit" → model picker → **Data-driven (Markov)** / **Data-driven (Shapley)**. Client share link (G1) par bhi.
**Kaise kaam karta hai:**
- Paths: leads ke pehle ke visits (converting) **aur** us period ke non-lead visitors (non-converting, site sessions se), Channels ya Campaigns wise.
- **Markov (removal effect):** chain start → channel → … → lead / no lead; channel hata kar lead ka chance kitna girta hai = credit ("a channel gets credit for the leads that would be lost if it were taken away").
- **Shapley:** har channel ka fair share, baaki channels ke har combination mein average kitna jodta hai. ≤10 channels exact, zyada par 2,000 random orders (seeded, same answer); negative → 0.
- Har lead ka credit path ke channels mein learned weights se, isliye Leads/Qualified/Won/Won value columns waise hi. 24 se zyada campaigns → baaki "Other".
- **Minimum data:** 20 traced leads aur 2 channels/campaigns, warna "Data-driven models need at least 20 leads with tracked visits in this period; there are 5 so far…" (paths/totals phir bhi). Math `packages/shared/src/data-driven-attribution.ts`.
**Setup chahiye:** Site tracker + email/phone wale forms (F8 jaisa), kaafi leads.
**Kaise test karein:** Ads & leads → "Data-driven (Markov)" → 20 se kam leads par message; zyada par "Learned from X paths that ended in a lead and Y that didn't" + table.
**Limits:** Non-converting paths sirf chosen date range ke visitors se (max 150,000 page views padhe jaate hain). Lead journey (F10) mein data-driven credit nahi, sirf rule-based.

---

## G. Client aur paisa bachana

Agency ke client kaam — onboarding, updates, approvals, tasks, billing — [J. Agency operations](#j-agency-operations) mein.

### G1. Client share links (reports + lead feedback)
**Kya hai:** Client bina login ek link par visits, ads & leads, problems, forms, returning dekhe; leads ko good/bad mark aur comment kare.
**Kahan milega:** Install & goals → **Share with your client**; client page `/share/<token>`.
**Kaise kaam karta hai:** Recordings, live feed aur individual lead details kabhi nahi dikhte; lead feedback mein naam/contact hidden. Link band karte hi access khatam. Data-driven attribution models (F22) bhi dikhte hain. Login wala branded portal chahiye to G4.
**Kaise test karein:** Link banao, lead feedback on → incognito mein kholo → ek lead "bad" mark karo → app mein dikhe.

### G2. Weekly client email
**Kya hai:** Har Monday 9:00 (workspace timezone) client ko visitors, leads, what to fix aur report link.
**Kahan milega:** Install & goals → Automatic actions → "Weekly email to your client" (max 5 emails).
**Kaise kaam karta hai:** Jis workspace mein Client updates (J2) email se on hain, wahan ye email **skip** hota hai (double email nahi); J2 wala update website visitors bhi batata hai.
**Setup chahiye:** Email.
**Kaise test karein:** Email daalo → Monday ke tick ke baad API log.

### G3. Ad-money protection (site guard, money lost, ad vs page mismatch)
**Kya hai:** Landing page toote to ads rokna; website problems se kitna paisa gaya; ad ka text page se match karta hai ya nahi.
**Kahan milega:** Install & goals → Automatic actions → "Pause ads when their page breaks"; Ads & leads → "Money lost to website problems", "Do the ads match the page?".
**Kaise kaam karta hai:** Form submit band ho jaaye ya page par errors aayein to us exact page par land karne wale campaigns pause + team ko alert (wapas on Campaigns se). Mismatch page ka asli text SSRF-safe fetch se padhta hai (checked address par pinned).
**Kaise test karein:** Guard on → test page par errors generate karo → sample campaign paused + alert.
**Limits:** Money lost ek estimate hai.

### G4. White-label client portal
**Kya hai:** Agency apne clients ko apne domain (jaise `reports.agency.com`) par portal de, agency ke logo, colours, favicon, app naam, email sender naam aur support contact ke saath. Client login karke sirf apne workspace(s) ka curated dashboard dekhta hai: spend, leads, CPL, Lead ROI, website summary, share-link wale website reports aur lead feedback — jo cards agency chune.
**Kahan milega:** Settings → **Client portal** (Owner/Admin, `org:update`). Client: `https://<agency domain>/` (login `/login`, email link `/magic`).
**Kaise kaam karta hai:**
- **Branding:** logo/colour Settings → Branding (A5) se; portal card mein app naam, accent colour, favicon (PNG/JPG, 512 KB), sender naam, support email/link. Manifest `/api/portal/manifest.webmanifest` bhi branded.
- **Domain:** DNS `TXT _ashniva-portal.<domain>` = `ashniva-portal-verify=<token>` aur `CNAME <domain> → <app domain>` → **Check DNS**. Max 5 per org; kisi aur org ka verified domain koi nahi le sakta. Ek host ya to portal ya landing domain (I1), dono nahi.
- **Host se org:** Host (web → API `X-Forwarded-Host`) se portal pehchana jaata hai. Portal domain par API **sirf `/api/portal/*`** — main app endpoints, `/api/auth/*`, doosre org ke share links 404; web `proxy.ts` har page `/portal/*` par bhejta hai.
- **Login:** password ya email link (15 min, ek baar, usi host + org). Sirf org members jinke paas portal workspace ho; baaki ko "Incorrect email or password". Rate limit 100 tries/IP aur 10/email per 15 min. Agency **Send sign-in link**.
- **Host-bound sessions:** session host + org ke saath; doosre portal domain, main app (`/api/auth/me`, `/api/workspaces/...`) aur main refresh par 401. Main app session portal par nahi chalta. Domain hatane par uske sessions aur unused links band.
- **Kaun kya dekhe:** workspace tabhi jab agency **on** kare; Client/Manager/Analyst sirf assigned, Owner/Admin (preview) sab. Cards: Ad spend, Leads, Cost per lead, Lead ROI, Website summary, Website reports (overview, ads & leads, returning, forms, problems — recordings/live/lead details kabhi nahi), Lead feedback (naam/contact hidden; team ka decision override nahi). Har card server par check.
- **Emails** agency ke naam (address wahi `EMAIL_FROM`), logo, colour se.
- **Plan:** `white_label` (Agency, Trial). "Powered by Ashniva Ads" hatana **sirf Agency** par. Lock / trial khatam → "isn't available".
- **Phase 7 nav:** Dashboard ke saath **Approvals** (`/approvals`, J3), **Requests** (`/requests`, J5), **This month's goals** card (J2), **Invoices** card (J7, agency "Show invoices in the client portal" on kare to). Onboarding link (J1) bhi portal domain par `https://<domain>/onboard/<token>` (bina login; `/api/portal/onboarding/*`). Approvals aur requests bhejne/dikhane ke liye workspace portal mein on hona zaroori.
- **TLS:** `GET /api/portal/tls-ask?domain=` sirf verified portal (aur landing, I1) domains ke liye 200 — Caddy on-demand TLS (`deploy/Caddyfile`); nginx par certbot (DEPLOY.md → "Client portal custom domains").
**Setup chahiye:** Agency/Trial; Branding; DNS (TXT + CNAME); HTTPS (Caddy ya nginx + certbot); clients ko Team se **Client** role + workspace assign. Email (warna link API log mein). Optional `APP_HOSTS` (app ke apne hosts jo kabhi portal na maane jaayein).
**Kaise test karein:** Demo (Agency) → Settings → **Client portal** → "Portal is on" → domain `acme.localhost` → **Check DNS** (local par `.localhost` bina DNS verify; production mein nahi) → "What each client sees" mein "Ashniva Retail" + cards → Team se Client invite + assign → `http://acme.localhost:3300` → branded login → sirf chuna workspace. "Email me a sign-in link" → log mein `/magic?token=...`. Isolation: `http://acme.localhost:3300/w/<id>/overview` → portal 404; `http://localhost:3300` par portal session nahi chalta.
**Limits:**
- nginx par naye domain ka certificate manually (certbot); Caddy par automatic.
- Portal sirf web hai; client ke liye push notifications nahi.
- Ek client do agencies ka member ho to har portal par alag login.
- Favicon file-based app icon ko client side par replace karta hai (page load ke turant baad).
- Caddy/nginx TLS config docs se banaya, asli domain par check nahi.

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
| lead-sla-tick (C5), hooks-tick (H6) | 1 min |
| rules-tick, reports-tick, conversions-tick, crm-tick (C8; per connection `crm-sync` job) | 5 min |
| lead-scoring-tick (C9), calls-tick (C10; har call ka `call-ai` job) | 10 min |
| spend-tick, data-manager-tick, exports-tick, client-updates-tick (J2), onboarding-tick (J1) | 15 min |
| audiences-tick, digest-tick, site-weekly, shopify-tick (B9), client-work-tick (J6) | 30 min |
| anomaly-tick, optimization-tick (D8 optimizers + reports, D9 geo tests start/end), billing-tick (J7) | 60 min |
| site-retention, fx-refresh, fatigue-tick (B8) | 6 ghante |
| lead-scoring-train (C9) | roz 02:30 (server time) |

### H5. Looker Studio connector
**Kya hai:** Looker Studio mein Ashniva data source: campaigns by day, leads, website traffic by day, Lead ROI.
**Kahan milega:** Repo `integrations/looker-studio/` (`appsscript.json`, `Code.gs`, README). API `/api/v1/workspaces/<id>/looker/{campaign_daily,leads,site_daily,lead_roi}`.
**Kaise kaam karta hai:** Apps Script **Community Connector**, auth KEY: Developer API key (`ak_live_…`, A5), `/api/v1/me` se check. Config: workspace id, dataset, "Include lead contact details" (default off), optional API address. Endpoints read-only, key ki org tak, `from`/`to` (max 3 saal), `page_size` (max 5,000), `cursor` → `next_cursor`; 429 par 2 sec ruk kar retry. `leads` mein naam/email/phone sirf `include_pii=true`. Paise workspace currency mein jab FX ho (`currency` column). Public API wala key check: Agency (`public_api`), revoked 401, locked 402, 120 req/min.
**Setup chahiye:** Developer API key; Apps Script project mein dono files, `urlFetchWhitelist` / `DEFAULT_BASE_URL` apne API par, Deploy → Looker Studio deployment id (README).
**Kaise test karein:** `test/integration/looker-api.int.test.ts`; curl `-H "Authorization: Bearer ak_live_…" "http://localhost:4210/api/v1/workspaces/<id>/looker/campaign_daily?from=2026-10-01&to=2026-10-31&page_size=2"` → `data` + `next_cursor`. Asli Looker Studio ke liye public tunnel chahiye.
**Limits:** `site_daily` ke visitors sirf ek din mein unique. Connector Google Partner gallery mein publish nahi (apna deployment banana padta hai).

### H6. Zapier / Make (REST hooks, polling, actions)
**Kya hai:** Zapier/Make ko events bhejna aur unse leads banwana/badalwana. Events: `lead.created`, `lead.status_changed`, `lead.won`, `conversion.sent`, `alert.fired`. Actions: **Create lead**, **Update lead status**.
**Kahan milega:** API `/api/v1/hooks` (POST subscribe, GET, DELETE `/hooks/:id`), `/api/v1/events/:event` (polling), `POST /api/v1/workspaces/:id/leads`, `PATCH /api/v1/leads/:id/status`, `GET /api/v1/me`. Zapier app `integrations/zapier/` (`zapier-platform-core` 19.3.0), Make guide `integrations/make/README.md`.
**Kaise kaam karta hai:**
- **Subscribe:** `{target_url, event, workspace_id?, source?}`; URL https + public (private IP/localhost mana), encrypted save; signing **secret ek baar**. Org mein max 100 active.
- **Events:** worker `hooks-tick` har minute cursor ke baad ke naye rows padhta hai (leads, status changes, Won, SENT conversions, notifications) — purana code path nahi badla. Stable event id (jaise `lead.won:<lead id>`), ek subscription par ek baar; alert ek hi event (recipients kitne bhi).
- **Delivery:** JSON `{id, event, occurred_at, workspace_id, data}`, headers `X-Ashniva-Timestamp`, `X-Ashniva-Signature: sha256=<HMAC("<timestamp>.<body>")>`, `X-Ashniva-Event`, `X-Ashniva-Delivery`. Redirect follow nahi, DNS se private address check. Retry 1, 5, 30 min, 2 h, 6 h (6 attempts) → FAILED. **410 Gone** / 100 lagatar fail / key revoke = band. Plan lock/downgrade mein kuch nahi.
- **Polling:** `GET /events/lead.created?workspace_id&limit` newest first (30 din), Zapier "Test trigger".
- **Create lead:** C3 wala intake (`ingestLeads`), internal source "Zapier / Make (Developer API)" apne aap (20 limit mein nahi, C3); same id/email/phone → update; spam, routing, conversions sab waise hi. **Update lead status:** app ke PATCH jaisa (audit `via: API key <naam>`, first contact, conversions, value).
- Hook payload mein lead ka naam/email/phone hota hai (receiver org ka apna Zap).
**Setup chahiye:** Agency + Developer API key; worker (`hooks-tick`). Zapier app: `cd integrations/zapier && npm install && npx zapier-platform-cli@19 push`.
**Kaise test karein:** `test/integration/zapier-hooks.int.test.ts`; `cd integrations/zapier && node --test test/`. Haath se: webhook.site → `POST /api/v1/hooks` (README) → test lead → ek minute mein signed JSON.
**Limits:** Events max ~1 minute late (polling based). Zapier app Zapier par publish/review nahi hua. Make ka native app nahi (Webhooks + HTTP modules). `lead.status_changed` note ya value badalne par bhi aata hai (payload ka status field dekho).

---

## I. Landing pages, forms aur consent

### I1. Landing pages aur form builder
**Kya hai:** Ads ke liye fast landing pages blocks se: Hero, Text, Image, Features, Testimonials, FAQ, Form, Call to action, WhatsApp button, Call button. Form bharne par lead seedha **Leads** mein (source "landing page", form = page ka naam).
**Kahan milega:** Sidebar → **Landing pages** (`/w/<workspace>/pages`) → editor (`/pages/<id>`). Public: `https://<app>/p/<workspace pages address>/<page>`.
**Kaise kaam karta hai:**
- **Editor:** blocks list (edit, ↑/↓, delete, "+ Block") + live preview **Desktop / Phone** (375px), API ke asli renderer se sandboxed iframe mein. Tabs **Blocks**, **Design** (colour, background, font — System/Serif/Inter/Poppins/Montserrat/Lato/Noto Sans with Hindi — corners), **SEO & tracking**, **A/B test**. **Save** = draft; visitors ko **Publish** kiya hua ("Unpublished changes" badge); **Unpublish** = 404.
- **Server-rendered:** `GET /api/public/pages/render` plain HTML (koi React bundle nahi, sirf chhota form script + tracker); web route `app/p/[site]/[slug]/route.ts` pass-through; 60 sec cache.
- **Safety:** team ka text hamesha escaped; links sirf `https://`, `http://`, `/path`, `#section`, `tel:`, `mailto:`; images upload (bytes se PNG/JPG/WebP/GIF, 5 MB) ya `https://`. Strict CSP (nonce + `strict-dynamic`, `object-src 'none'`, `base-uri 'none'`).
- **SEO/OG:** title, description, og:image (warna hero), canonical, **noindex** (meta + `X-Robots-Tag`).
- **Tracker auto-install:** tracked site se link → script khud lagta hai; collector humare pages host (aur verified custom domains) ke events us site ke maanta hai. Optional **cookie banner**, **Google tag ID** (G-/AW-), **GTM ID**.
- **Forms:** Name, Phone, Email, Choice list, Text, Consent checkbox, Hidden (`?param=` se). UTM aur click ids (`gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`, `ttclid`, `li_fat_id`) har lead ke saath (address se, warna first touch); `utm_campaign` = lead ka campaign (Lead ROI), `gclid` → Google offline conversions. Thank-you message ya redirect.
- **Lead intake:** `ingestLeads` se internal source **"Landing page"** (kind `LANDING`, key kabhi nahi dikhti) ke through — dedupe, conversions queue, history sab wahi; wahi insaan dobara = update. Ye source CRM & website leads list mein nahi, wahan se rotate/remove nahi (404), **20 sources ki limit mein nahi** (C3).
- **Spam protection (hamesha on):** honeypot `website` (bot ko "thank you", save nahi), signed render time (3 sec se pehle = 429 "That was quick", 24 ghante purana/jaali = 400 "reload"), rate limit (IP se 10/min, 60/ghanta), server par har answer check (phone normalize, email, choice list).
- **Custom domain:** **Your own domain** card (max 5), `CNAME offers.brand.com → <app host>` (ya `LANDING_CNAME_TARGET`). Proof: **TXT** `_ashniva.offers.brand.com` = `ashniva-verify=<token>` ("Check TXT record"), ya **HTTP** file `http://offers.brand.com/.well-known/ashniva-verify.txt` CNAME se pehle ("Check file"; sirf public IP, redirect follow nahi, 5 sec). Web `proxy.ts` (`lib/landing-proxy.ts`): `/` → domain ka **Home page**, `/<slug>` → page. Portal domain pehle check hota hai; ek host portal ya landing, dono nahi (G4).
- **HTTPS:** Caddy `ask` (`/api/portal/tls-ask`) verified portal **aur** landing domains ko 200 — Caddyfile mein badlav nahi; nginx par certbot (DEPLOY.md → "Landing pages on clients' own domains").
- **A/B test:** page published + site linked ho to: variant B = kisi block ki heading/button ka naya text (`[data-block="<id>"] [data-part="heading|button"]`) ya doosra published page (split URL). Site analytics → Experiments (F13) mein test (goal: form sent), "Start test". **Custom domain par bhi:** script ko custom-domain addresses bhi milte hain (`TrackerExperiment.a`, `landingAddressMap`, sirf verified domains) — wahi variant (visitor id + test id hash), wahi `exp` tag, results ek test mein; split URL variant custom domain par `/<doosra-slug>` par (query string saath). Domain verify/delete ke ~30 sec baad script tak (cache).
- **Permissions:** dekhna `data:view`; banana/publish/domains `campaigns:edit`. Audit `landing.*`.
**Setup chahiye:** Kuch nahi (site link optional). Custom domain: DNS + HTTPS; production web par `APP_HOSTS` set ho to unke liye host lookup nahi hota.
**Kaise test karein:** Tester copy → **Landing pages** → **New page** ("Diwali offer", tracked site, "Lead form page") → heading badlo, Testimonials add + ↑, Design badlo, **Phone** toggle; heading mein `<script>alert(1)</script>` → sirf text. **Publish** → **View live** + `?utm_source=facebook&utm_campaign=diwali&gclid=test123` → 3 sec ruk kar form → Leads mein source "landing page", campaign "diwali". 3 sec se pehle → "That was quick!"; DevTools se `website` field bharo → thank you par lead nahi. Domain `offers.localhost` → **Check TXT record** (local `*.localhost` bina DNS) → Home page → `http://offers.localhost:3300/`. A/B tab → naya heading → **Start test** → Experiments mein running; incognito + custom domain par bhi. Tests: `test/integration/landing-pages.int.test.ts`, `packages/shared/src/landing-pages.test.ts`, `apps/api/src/lib/landing-render.test.ts`.
**Limits:**
- Custom domain ke liye local par sirf `*.localhost`; asli DNS/HTTPS production mein hi.
- Form mein file upload ya multi-step nahi; ek page par kai forms chal sakte hain.

### I2. Phone OTP verification
**Kya hai:** Landing form par phone number one-time code se verify — fake numbers kam. Verified lead par `Lead.verifiedPhoneAt` (spam score kam karta hai, C6).
**Kahan milega:** Editor → Form block → "Verify the phone number with a one-time code" (required Phone field zaroori).
**Kaise kaam karta hai:**
- **Send code** → 6 digit code (10 min valid; code constant `OTP_TTL_MINUTES`, env nahi) → **Verify** → tabhi submit. DB mein sirf code ka HMAC hash. 5 galat try → naya code. Verify token sirf usi number + form ke ek submit ke liye (30 min, ek baar).
- **Rate limits:** IP se 5 codes / 10 min; number par 3 / 10 min aur 8 / din; verify 30 / 10 min per IP.
- **WhatsApp:** org ka WhatsApp alert channel (Settings → Alerts) approved **Authentication** template (copy-code button) se; code body parameter aur button (`sub_type` `url`, index `"0"`, max 15 chars, Graph v27.0) dono mein — official docs se confirm. Form mein channel, template naam, language.
- **SMS:** **MSG91** (`MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`): apna code `POST control.msg91.com/api/v5/otp` (`otp_length=6`, `otp_expiry=10`, header `authkey`) se bhej kar khud check; response ka `type` dekha jaata hai (error HTTP 200 ke saath bhi). **DLT (India):** MSG91 template text `##OTP##` ke saath DLT registered text jaisa, DLT template id + sender id MSG91 panel mein template par, PE registration MSG91 account par — warna Indian numbers par SMS deliver nahi hota. **Twilio Verify** (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` ya `TWILIO_API_KEY` + `TWILIO_API_SECRET`, `TWILIO_VERIFY_SERVICE_SID`): code Twilio banata/check karta hai (`Verifications`, `VerificationCheck` → `approved`; 404 = galat/expired). `OTP_SMS_PROVIDER=msg91|twilio|log` (na ho to jo configured); `log` sirf development (code API log mein).
- Publish par check: WhatsApp channel maujood / SMS provider configured, warna publish error.
**Setup chahiye:** WhatsApp: Settings → Alerts mein channel + Meta approved authentication template. SMS: upar ke env vars.
**Kaise test karein:** Form block mein OTP on, channel SMS (local provider "log") → Publish → **Send code** → API log `[otp] development code` → Verify → submit → lead + `verifiedPhoneAt`. 5 galat → "Too many wrong codes". Test: `test/integration/form-otp.int.test.ts`.
**Limits:** Request/response format official docs se match kiya, par asli MSG91/Twilio/WhatsApp account se live test nahi hua (tests mein fetch mock). Twilio ke code ki expiry Twilio service ki setting.

### I3. Abandoned forms (partial form capture)
**Kya hai:** Visitor ne form mein phone/email likha par bheja nahi aur page chhoda → **"Abandoned form"** lead follow-up ke liye.
**Kahan milega:** Landing pages → **Forms and consent** → site → "Abandoned forms": **Off** (default) / **Our landing page forms** / **Landing page forms and the site's own forms**. Landing pages → **Abandoned forms** card; Leads inbox (source "abandoned form").
**Kaise kaam karta hai:**
- Tracker (setting on ho to, `pc`): field se focus hata aur form submit nahi hua → `pagehide` / tab hidden par us form ka email aur phone ek baar `POST /api/collect/partial`. "Our forms" mode mein sirf `data-ashniva-partial` forms.
- **Kabhi nahi:** password, card (`cc-*`, cvv/cvc), OTP, SSN/Aadhaar/PAN, `data-ashniva-ignore`, naam ya baaki answers — sirf phone aur email. `data-require-consent` wali site par "Accept" ke baad hi; Do Not Track par tracker chalta hi nahi.
- **Server:** site key + Origin check (site domain, linked domains, landing hosts), bots out, 20 req / 10 min per IP, valid email/phone. Pehle se asli lead ho to kuch nahi; wahi abandoned dobara = update.
- **Alag rakha:** `Lead.isPartial = true` — conversions (Meta/Google) mein **nahi**, **Lead ROI** mein **nahi**. **Promote to lead** = normal lead. Baad mein landing form bheja to untouched (NEW, koi note nahi) abandoned lead apne aap hatti hai.
**Setup chahiye:** `campaigns:edit` (setting); site par tracker.
**Kaise test karein:** "Our landing page forms" → published page par phone likho, Tab, tab band karo → Abandoned forms mein entry → **Promote to lead**. Wahi number se form bhejo → entry gayab. Test: `test/integration/partial-capture.int.test.ts`.
**Limits:** Visitor tab switch karke wapas aaye aur phir bheje, to customer ki apni site ke forms par abandoned lead reh sakti hai (landing forms par apne aap hatti hai). Sirf browser ke `pagehide`/visibility events par bharosa.

### I4. Google Consent Mode v2
**Kya hai:** gtag.js / Google Tag Manager wali sites ke liye Consent Mode v2 signals — `ad_storage`, `analytics_storage`, `ad_user_data`, `ad_personalization` — EEA/UK/Switzerland mein default **denied**, visitor ke choice par update.
**Kahan milega:** Landing pages → **Forms and consent** → site → "Google Consent Mode v2": **Off** / **Ask in the EEA, UK and Switzerland** / **Ask everywhere**; card par copy-able snippet.
**Kaise kaam karta hai:**
- **Defaults snippet** `<head>` mein Google tag / GTM se **pehle** (default consent sabse pehle, async nahi). EEA mode: EU 27 + IS, LI, NO + GB + CH ke liye `gtag('consent','default',{…'denied', wait_for_update:500, region:[…]})`, baaki `granted`; everywhere: sab denied. Saath `gtag('set','ads_data_redaction',true)`. Pehle choice di thi (`localStorage _ash_c`) to turant `update`.
- **Tracker:** setting on (`a.js?k=` ka `cm`, ya `data-consent-mode`) → banner (Accept / No thanks) ya `ashniva("consent", true/false)` ka choice `gtag('consent','update',…)` se (gtag na ho to `dataLayer.push`); saved choice har page load par. Off ho to Google tags ko chhoota nahi.
- **Landing pages:** linked site ka consent mode on ho to page khud snippet sabse pehle, phir Google tag / GTM, phir tracker; cookie banner ka choice signals set karta hai.
- Advanced mode jaisa: Google tag block nahi karte (denied signals ke saath load). Basic mode chahiye to site tag ko consent ke baad load kare.
**Setup chahiye:** Site par Google tag ya GTM; snippet head mein sabse upar; tracker par `data-require-consent data-banner` (ya apna CMP + `ashniva("consent", …)`).
**Kaise test karein:** "Ask in the EEA…" → landing page (cookie banner on + Google tag `G-TEST1234`) publish → console `dataLayer` → do `consent default` entries (EEA denied + region, phir granted) → **Accept** → `consent update` granted. Tag Assistant se bhi. Test: `test/integration/consent-mode.int.test.ts`.
**Limits:** Visitor ka region Google khud decide karta hai (hum IP se country nahi nikalte). Sirf saare chaar signals ek saath (granular "sirf analytics" choice abhi nahi). GTM mein Google ka recommended tareeka consent template (setDefaultConsentState) hai; humara snippet gtag commands use karta hai jo GTM bhi padhta hai.

---

## J. Agency operations

Agency ke roz ke client kaam: naya client onboard karna, client ko updates, approvals, requests/tasks aur client ko bill karna. Zyadatar cheezein client portal (G4) par client ko dikhti hain. Sidebar group **Client work** (Client approvals, Tasks, Client billing) + **Client onboarding** + **Time log**.

### J1. Client onboarding wizard (naya client, ek link)
**Kya hai:** Agency naya client add kare → app uska **workspace** aur **onboarding checklist** banata hai, client ko **ek branded link** (email ya WhatsApp) milta hai. Client bina account banaye steps bharta hai: business details, goals, brand kit, competitors, ad account access, website tracking aur (agar hain) agency ke terms. Agency har client ka progress aur kya kiski wajah se atka hai ek jagah dekhti hai.
**Kahan milega:** Agency: sidebar → **Client onboarding** (`/w/<id>/onboarding`, `workspaces:manage` = Owner/Admin); tabs **Clients**, **Templates**, **Access & terms**; button **Add client**. Client: `https://<app>/onboard/<token>`, ya G4 portal on + verified ho to `https://<portal domain>/onboard/<token>` (web `proxy.ts` → `/portal/onboard/<token>`). API: agency `/api/orgs/:orgId/onboarding/*`; client `/api/portal/onboarding/:token/*` (isliye portal domain par bhi chalta hai).
**Kaise kaam karta hai:**
- **Add client:** naam, website, contact (naam, email, WhatsApp), currency, time zone, template, required steps, platforms (Meta, Google + manual: LinkedIn, Microsoft, TikTok, Snapchat, Pinterest, X, Reddit, Amazon, Quora). Plan ki workspace limit (402). Website di ho (aur workspace mein koi site na ho) to tracked site (F1) bhi. Jawab mein link, share text aur `wa.me` link; "Email the link" par agency naam/logo/colour wala email (sender naam portal settings se).
- **Link:** token ka sirf SHA-256 hash + encrypted copy (agency dobara copy kar sake). 30 din valid; **New link** (purana band), **Revoke link**. Portal domain par sirf usi agency ke links (doosri → 404). Org lock → "isn't valid". Har jawab `no-store`, `noindex`, `no-referrer`. Rate limit per IP: 120 reads/min, 40 writes/min, 6 checks/min.
- **Steps:** `todo`, `waiting` (client ne kiya, agency/platform confirm baaki), `done`, `skipped`. Agency **Mark done / Reopen / Skip** (automatic check se upar). Sab required done → `completedAt`, Owner/Admin (aur banane wale) ko notification + email "<client> finished onboarding"; uske baad link se changes 409.
- **Business details:** `ClientBusinessProfile` (business/legal name, website, industry, city, country, time zone, currency, **GSTIN** optional + format check, billing address, billing email) — J7 billing yahin se prefill karta hai. Workspace time zone + currency bhi update.
- **Goals:** monthly budget, leads/month, target CPL, target ROAS, notes → `saveGoals` (`workspace-goals.ts`) se is mahine se **workspace monthly goals** (J2; pehle set revenue nahi hatta).
- **Brand kit:** logo (PNG/JPG/WebP/SVG, 5 MB, max 3), product photos (PNG/JPG/WebP, 15 MB, max 30), guidelines (PDF/PNG/JPG, 20 MB, max 3), fonts (TTF/OTF/WOFF/WOFF2, 5 MB, max 6) — type **bytes** se check. PNG/JPG/WebP logo aur photos **Creatives** (B6) mein tag `brand-kit`. Colours (max 8), font naam, guidelines text. Non-image download hamesha `attachment`, CSP `default-src 'none'`.
- **Competitors:** max 20 (naam, website, notes); khali = skipped.
- **Ad account access:**
  - **Google Ads:** client customer ID → agency **MCC** se `CustomerClientLinkService` invitation (PENDING) (Access & terms mein Google login + MCC ID ho to). Client: Google Ads → Admin → Access and security → Managers → **Accept**. Worker har 15 min `customer_client_link.status`; ACTIVE → accounts refresh → client workspace mein **auto-attach** + sync. REFUSED/CANCELED/INACTIVE → "Declined".
  - **Meta:** ad account ID (act_…, number ya Ads Manager URL) + optional Page ID → agency Business se `POST /{business_id}/client_ad_accounts` (ADVERTISE, ANALYZE) aur `client_pages`. Client Business settings → Requests mein accept. Worker `GET /{business_id}/client_ad_accounts` mein dikhte hi attach. API error → "failed" + client ko manual steps (Business settings → Partners → Add → agency **Business ID** (copy button) → ad account + Page).
  - Settings (ID/login) nahi → seedha manual steps; client ne khud access diya aur account agency login ko dikha to bhi attach. **Baaki platforms:** manual steps (agency email ke saath) + "I've done this" → waiting.
  - Sample (DEMO) login par pehle check par "accepted" + pehla free sample account attach (sirf local test). Account kisi aur workspace mein ho to nahi chheda; plan ki ad account limit check.
- **Tracking:** tracker snippet (F1), GTM steps, WordPress/Shopify hint. **Check install** = site ka `lastEventAt` (Install & goals wala "Receiving data"); event aate hi done. Conversion destinations (E1/E2) on/off bhi dikhta hai. "My developer added it" → waiting.
- **Terms:** Access & terms mein text ya https link ho to required; naam + tick, time aur IP save.
- **Reminders (worker `onboarding-tick`, 15 min):** contact email, reminders on, client ke steps baaki, `reminderDays` (default 3) beete → email (sirf client wale bache steps), max 5; sirf agency/platform par atka ho to nahi. Claim se duplicate nahi. **Send reminder** turant.
- **Templates:** per agency max 20 (required steps + platforms + ek **default**); badalne se chal rahe clients nahi badalte.
- **Audit:** `onboarding.created`, `.step_set`, `.link_*`, `.reminded`, `.account_attached`, `.completed`, `.template_*`, `.settings_updated`.
**Setup chahiye:** Migration `20270110100000_client_onboarding`. Worker. Email (warna log mein `📧 [email not sent ...] link=...`). Auto access: Access & terms mein Meta Business ID + Meta login (`business_management` scope pehle se) aur/ya Google MCC ID + wo Google login jisko MCC dikhe. Branded link ke liye G4 (optional). Naye env vars nahi.
**Kaise test karein:**
1. Demo → **Client onboarding** → **Add client** ("Sharma Sweets", website khali, apna email) → link copy, WhatsApp button.
2. Incognito mein link → Business details (GSTIN `27ABCDE1234F1Z5`; `12345` → error) → Goals → Brand kit PNG logo (Creatives mein `brand-kit` tag) → Competitors.
3. Integrations → **Load sample data** → Access & terms: Meta Business ID `900100200` + sample Meta login → client page par koi number (jaise `1234567890`) → **Send access request** → agency sheet **Check now** → sample account "Connected to this workspace".
4. Naye workspace mein Site analytics → site (domain `localhost`) → Tracking step ka snippet local HTML page mein → page kholo → **Check install** → done.
5. Terms likho → client accept → sab done → bell "finished onboarding".
6. Revoke link → "isn't valid any more"; **New link** chalta hai.
- Tests: `test/integration/client-onboarding.int.test.ts`, `packages/shared/src/client-onboarding.test.ts`, `packages/connectors/test/unit/onboarding-access.test.ts`, `apps/api/src/lib/onboarding.test.ts` (Meta/Google `fetch` mock).
**Limits:**
- Google/Meta access requests **asli account se test nahi** (mocked fetch). **Meta `client_ad_accounts` 8 June 2021 se limited access wala endpoint hai** — app ke paas permission na ho to API error aur client manual steps follow karta hai.
- Meta: approve ke baad bhi account `/me/adaccounts` mein tabhi jab agency Business mein us login ko account assign ho; tab tak "Access granted" + note, attach agle check par.
- Meta Page request jaata hai par Page approval track nahi; Page assign ke liye Page token lag sakta hai — fail → `pageStatus: failed`, manual steps.
- Manual platforms ke menu naam official docs se line-by-line verify nahi; UI badalte rehte hain.
- Link portal domain par tabhi jab portal on; onboarding link aur portal login (G4) alag — portal ke liye client ko Team se Client invite karna padta hai.
- Wizard + agency page browser mein chala kar nahi dekhe gaye (sirf typecheck/lint + API tests).
- Docs se confirm: Google manager link flow + status values + client accept path; Meta `client_ad_accounts`/`client_pages` aur limited access. **Assumed:** Google REST `POST /v25/customers/{manager}/customerClientLinks:mutate`; Meta `GET /{business}/client_ad_accounts` (reference page 404, guide se); Meta client-side Partners UI path. Versions: `GOOGLE_ADS_API_VERSION` (default v25), `META_API_VERSION` (default v26.0).

### J2. Client updates: AI narrative, milestone alerts aur monthly goals
**Kya hai:** Har client (workspace) ko schedule par chhota update — "kya hua, kyun hua, aage kya karenge" — English, Hindi ya Hinglish mein, email aur/ya WhatsApp par. Numbers app khud nikalti hai; AI sirf shabd likhta hai, aur AI ne data se bahar ka number likha to template text jaata hai. Saath mein **milestone alerts** (campaign live, 80% budget, goal poora, bada sale/lead din) aur workspace ke **monthly goals** (leads, CPL, ROAS, revenue, spend) jo update aur portal dono mein dikhte hain. Email on ho to G2 wala Monday email us workspace mein band (double nahi).
**Kahan milega:** Settings → **Client updates** (`/w/<id>/settings/client-updates`, `campaigns:edit`): **Waiting for your review**, **Client updates** (contacts, channels, PDF, WhatsApp, schedule, language, review mode, milestone switches), **Monthly goals**, **Preview and test**, **History** (har update/alert/test aur message status). Portal (G4) par **This month's goals** card. Bell "Client update for … is ready for review".
**Kaise kaam karta hai:**
- **Fact sheet (code mein):** period (weekly 7 din, fortnightly 14, monthly = pichhla poora calendar month) vs pichhla utna hi period. Spend, conversions, sales value (platform ki; na ho to Won leads ki value), leads (spam/abandoned nahi), qualified, CPL, ROAS — har ek ka previous, % change aur exact `display` text (workspace currency). Best/worst campaigns cost per result se (5% se kam spend wale nahi; worst = bina result ka sabse bada spender ya average se 1.5× mehenga). **Humne kya badla:** Activity log se pause/on, budget X → Y, naya campaign, ad pause (8 tak). **Goals + pacing** (spend goal par budget pacing). Website ho to visitors.
- **AI narrative:** feature key `client.update` (tokens, plan `ai_assistant`). Model ko sirf fact sheet JSON (koi lead naam/phone/email nahi); 3 hisse happened / why / next. **Check:** har number (Devanagari digits bhi) fact sheet mein (rounded chalega, "12k"/"1.2L" nahi); Hindi = Devanagari zaroori, English/Hinglish mein nahi; koi hissa khali nahi. Fail / AI off / tokens khatam / AI error → **template text** (teeno languages) + reason ("The AI text was not used because …").
- **Schedule:** frequency + din (weekly/fortnightly: weekday; monthly 1–28) + time (15 min steps), workspace timezone. Worker `client-updates-tick` har 15 min, row "claim" karke `nextRunAt` aage (duplicate nahi). Fortnightly pichhle run se ≥ 13 din.
- **Review mode:** **Review first** (default) = queue (`pending_review`) + Owner/Admin/Manager ko notification (+ Slack/webhook); subject + text edit, live warning "These numbers aren't in this period's data: …" (rokta nahi), **Send to client** / **Discard**. Naya summary purane pending ko "Replaced by a newer summary". Do log saath approve → ek hi baar (dusre ko 409). **Send automatically** = turant.
- **Email:** har contact ko alag, agency naam (portal sender/app naam) + logo/colour; headings What happened / Why / What we'll do next, numbers table, goal progress bars, "See the full report". Optional **PDF**: chuna saved report usi period ka (D1).
- **WhatsApp:** approved **utility template** usi workspace ke number se (C7; "Send from", khali = default). Chat inbox mein bhi, **delivered/read** ticks History mein. 4 body variables (Setup dekhein); `{{3}}` code ki ek line jaise "7–13 Dec 2026: ₹9,800 spent, 14 leads, ₹700.00 per lead, ROAS 4.29×, Leads goal 21% done."
- **Link:** pehle portal (G4 on + workspace on + verified domain → `https://<domain>/`), warna shared report (`/r/<token>`, PDF wala pehle), warna website share link (`/share/<token>`). Koi nahi → email bina button, WhatsApp fail ("There is no report link to send"). App khud naya public link nahi banati.
- **Milestone alerts (opt-in per type, usi tick mein):** *Campaign went live* — ACTIVE campaign jiska pehla spend pichhle 3 din mein aur updates on karne ke baad. *80% budget* — MTD spend ≥ 80% spend goal (mahine mein ek baar). *Goal reached* — leads ya revenue goal (har goal mahine mein ek baar). *Big sale / lead spike* — kal ke leads ≥ 2× pichhle 14 din ka average aur ≥ 5, ya kal ki sales ≥ 2×. Har event ek baar (`dedupeKey`), **max 3/din, 2 ghante gap, sirf 9:00–21:00** (raat wale subah). Bina review, code ka text (AI nahi).
- **Goals:** per workspace per mahina (`workspace_goals`); row na ho to pichhle mahine ke chalte hain. Leads/revenue = target ka % + pace se on track/behind; CPL ≤ goal; ROAS ≥ goal; spend pace se 10% upar tak theek. Helper `workspaceGoalProgress(workspaceId)` (`packages/core/src/workspace-goals.ts`); J1 bhi yahin likhta hai.
- **Plan/permissions:** schedule/test/approve = `scheduled_reports` (Growth, Agency, Trial; Starter par upgrade card, goals phir bhi). Settings/queue/history `campaigns:edit`; goals padhna `data:view`, badalna `campaigns:edit`. Locked org se kuch nahi jaata. Audit `client_updates.settings_updated`, `client_update.approved`, `client_update.discarded`, `workspace.goals_updated`.
- **Code:** `packages/core/src/client-updates.ts`, `client-update-text.ts`, `workspace-goals.ts`; number check `packages/shared/src/client-updates.ts` (`unknownNumbers`); API `client-updates.routes.ts`, portal `portal-goals.routes.ts`. Migration `20270108120000_client_updates`.
**Setup chahiye:**
- Email (SMTP/Resend; warna log mein "email not sent"). Worker. Link ke liye G4 portal ya shared report / share link. AI narrative ke liye AI key + plan + tokens. Naye env vars nahi.
- WhatsApp: C7 wala number + WhatsApp Manager mein template approve:
  - Name `client_update`, Category **Utility**, Language English (`en`), Body:
    `Hello {{1}}, here is your update from {{2}}: {{3}} See the full report here: {{4}} Reply to this message if you have any questions.`
  - Optional Hindi (`hi`) usi naam se: `नमस्ते {{1}}, {{2}} की ओर से आपका अपडेट: {{3}} पूरी रिपोर्ट यहाँ देखें: {{4}} कोई सवाल हो तो इसी मैसेज का जवाब दें।`
  - `{{1}}` contact naam, `{{2}}` agency (brand) naam, `{{3}}` ek line update (max 600 characters, line break nahi), `{{4}}` report link. Meta ko sample values (jaise "Rahul", "Bright Agency", "7–13 Dec 2026: ₹9,800 spent, 14 leads", "https://reports.agency.com/"). Alag naam/language ho to page par "Template name" / "Template language".
**Kaise test karein:**
- Demo → Load sample data → Settings → **Client updates** → contact (apna email) → Email tick → **Save** → **Preview** ("Written by AI" ya "Template" + reason) → **Send a test to me** → log mein email → History "Test · Sent".
- **Write one now for review** → text mein ek number badlo → peeli warning → **Send to client** → History "Sent", "Reviewed by … (edited)".
- Spend goal ~85% of MTD spend → "80% of the monthly budget spent" on → agle tick (9:00–21:00) par History mein "Alert".
- Portal (`acme.localhost`, G4) → goals set → client login → "This month's goals".
- Tests: `test/integration/client-updates.int.test.ts`, `packages/core/src/client-update-text.test.ts`, `apps/web/app/w/[workspaceId]/settings/client-updates/page.test.tsx`.
**Limits:**
- Number check sirf "data mein hai ya nahi" dekhta hai, sahi jagah use hua ya nahi nahi; isliye default **Review first**. Edit kiye text par sirf warning.
- Monthly update hamesha pichhla calendar month (day 1–3 behtar). DST wale din time ek ghanta khisak sakta hai.
- Har workspace ki ek contact list (max 10) aur ek language; contact-wise language nahi.
- WhatsApp sirf template + body variables; Meta approve na kare ya Marketing category de to fail/mehnga. Asli WhatsApp par test nahi (fetch stub).
- Email open/delivery tracking nahi (sirf Sent/Failed).
- Spike kal ka din dekhta hai; sales spike platform value se. Campaign live = pehla spend (platform "approved" nahi).
- Revenue: platform sales value; 0 ho to Won leads value (mix nahi).

### J3. Client approvals (creatives, copy, drafts, landing pages, budget)
**Kya hai:** Agency client ko approve karwane bhejti hai — creatives (library se), ad copy (AI variants ya apna), campaign builder draft (ads live jaise dikhte), landing page, budget change. Client portal mein **Approve** ya **Request changes**, threaded comments (image par pin bhi), har version (v1, v2…) aur "kya badla".
**Kahan milega:** Agency: sidebar → **Client work → Client approvals** (`/w/<id>/approvals`); builder **Review** step par **Client approval** card (J4). Client: portal → **Approvals** (`https://<agency domain>/approvals`, email link `/approvals/<id>`).
**Kaise kaam karta hai:**
- **Bhejna** (`approvals:send` — Owner, Admin, Manager): **Send for approval** → kind (Creatives / Ad copy / Campaign draft / Landing page / Budget change) → title, note, optional "answer by" → Send. Max 10 creatives/copy options. Ek draft ka ek khula approval (dobara → 409, naya version bhejo).
- **Portal zaroori:** workspace G4 portal mein on (plan `white_label`, portal on, verified domain, workspace enabled), warna 409 `PORTAL_REQUIRED` + "Client portal settings" link.
- **Snapshot:** har version par item ka snapshot (creatives, copy, draft payload + media, landing content, budget rows); baad ke edit purana version nahi badalte. Landing preview static HTML (koi script nahi, form inert, CSP `sandbox`).
- **Versions:** **Send new version** — creatives/copy dialog mein; draft/page/budget jaise abhi hain. Field-wise "What changed" (jaise "Ad group 1 › Ad 1 › headline: Old → New", "Media: Added hero-v2.png"); status wapas **Waiting for client**.
- **Client ka jawab:** sirf **Client role** approve/request changes (Owner/Admin portal preview mein sirf dekh + comment, 403). Purane version par 409. Request changes par comment zaroori. Do clients saath → ek jawab jeetta hai.
- **Pins:** **Pin on image** → click → comment ke saath pin (x/y 0–1); numbered dots; sirf us version ki image (warna 400).
- **Changes requested → task:** bhejne wale ko HIGH task "Changes requested: <title>" (J5; approval + draft linked), ek approval ka ek khula task.
- **Withdraw:** agency wapas le sakti hai.
- **Budget change:** Automations ke pending budget suggestions (rules, copilot, optimizer; pair ho to dono halves — D4) client ko; campaign, change, daily budget pehle → baad. Client approve se budget **khud nahi badalta**; agency Automations mein approve karke apply karti hai.
**Setup chahiye:** G4 portal (Agency/Trial, verified domain, workspace on); clients ko **Client** role + workspace. Email (warna link log mein).
**Kaise test karein:** G4 setup (`acme.localhost`, "Ashniva Retail" on, Client invite + assign) → Creatives mein image → **Client approvals** → **Send for approval** → Creatives → Send → log mein "Approval needed" link → `http://acme.localhost:3300/approvals` → client login → **Pin on image** → "Logo bada karo" → **Request changes** → app mein bell + Tasks mein task → **Send new version** → portal "What changed" → **Approve**. Tests: `test/integration/client-work.int.test.ts`, `packages/shared/src/client-work.test.ts`, `apps/web/components/approvals/approval-view.test.tsx`.
**Limits:** Pin sirf images par (video nahi). Draft preview mein Page/Profile naam = workspace naam (platform se page list nahi). Approval budget apply nahi karta. Client kai workspaces mein ho to email link sab workspaces mein dhoondhta hai.

### J4. Campaign publish par client approval gate (override ke saath)
**Kya hai:** Jo draft client ko gaya hai, wo tab tak publish nahi hota jab tak client us **exact** version ko approve na kare. Owner/Admin reason ke saath bina approval publish kar sakte hain (audit mein).
**Kahan milega:** Builder → **Review** → **Client approval** card ("Send to client for approval", status, "Send new version", "Publish without approval…").
**Kaise kaam karta hai:**
- `POST /drafts/:id/launch`: latest (withdrawn nahi) approval PENDING / CHANGES_REQUESTED → 409 `CLIENT_APPROVAL_REQUIRED`. APPROVED par draft baad mein badla (content hash = name + payload ka SHA-256, key order se farak nahi) → bhi 409 ("changed after the client approved").
- **Override:** `{ override: true, reason }` (3+ characters) + `approvals:override` (sirf Owner, Admin; Manager 403). Approval par `overriddenById/At`, audit `approval.override`; list mein "Published without approval" badge.
- Approval kabhi na bheja ho to gate kuch nahi karta.
**Setup chahiye:** J3 jaisa.
**Kaise test karein:** Sample Meta/Amazon draft → Review → **Send to client for approval** → Publish → "waiting for the client's approval" → Manager ko "Publish without approval" nahi → Owner → reason → publish → Activity `approval.override`. Doosra draft: client approve → publish; approve ke baad budget badlo → phir block, "Send new version".
**Limits:** Gate sirf builder publish par; platform par seedha bane campaigns par nahi.

### J5. Client requests aur tasks board (My tasks ke saath)
**Kya hai:** Client portal se request bhejta hai ("Diwali campaign", "offer badlo") files, priority, due date ke saath; har request agency board par **task**. Per-workspace board aur saare workspaces ka **My tasks**.
**Kahan milega:** Agency: sidebar → **Client work → Tasks** (`/w/<id>/tasks`, tab "My tasks (all clients)"; `?task=<id>`). Client: portal → **Requests** (`/requests`).
**Kaise kaam karta hai:**
- **Statuses:** To do / In progress / Waiting on client / Done (portal: "Received", "In progress", "Waiting on you", "Done"). Priority Low/Normal/High/Urgent, due date, assignee (sirf workspace access wali agency team, Client kabhi nahi), linked items (campaign, creative, draft, approval — isi workspace ke, warna 400).
- **Request:** title, details, priority, "needed by", max 5 files × 10 MB (PNG/JPG/WebP/GIF/PDF/TXT/CSV; bytes check — fake 400, bada 413). Storage `requests/<org>/…`, sirf login ke saath download (agency `/tasks/:id/attachments/:n`, portal usi workspace ke visible task se), `Content-Disposition` + CSP `sandbox` + `nosniff`.
- **Client kya dekhta hai:** sirf `clientVisible` tasks (requests hamesha) aur status; **internal comments kabhi nahi** — "Visible to the client" tick wale hi. Client reply "Waiting on client" → "In progress".
- **Delete:** client request sirf Owner/Admin (Manager Done kare). Done tasks board se 30 din baad hatte (portal mein 90).
- **Permission:** `tasks:manage` — Owner, Admin, Manager, Analyst. Client role main app mein board/approvals par 403.
**Setup chahiye:** Board sab plans par. Requests ke liye G4 portal.
**Kaise test karein:** Portal → **Requests** → **New request** ("Diwali campaign", High, date, PNG) → app bell "New request from …" → Tasks → card (Request badge, paperclip) → assign, In progress → ek internal + ek "Visible to the client" comment → portal mein sirf visible → Done → client ko "Done:" email (log). **My tasks** mein doosre workspace ke tasks.
**Limits:** Drag-and-drop nahi (dropdown/sheet). Agency task par khud file attach nahi (sirf client ki). Board 500 tasks tak.

### J6. Client work notifications aur reminders
**Kya hai:** Approvals, requests aur tasks ki khabar dono taraf: agency ko bell, push, email; client ko agency ke naam se branded email (portal link).
**Kahan milega:** Agency: bell; Settings → Notifications → email "Client approvals, requests and tasks" (preference `clientWork`), push "Client approvals and tasks" (D10); Settings → Alerts channel group "Client approvals, requests and tasks" (opt-in, D3). Client: portal → Requests ke neeche **Email me**.
**Kaise kaam karta hai:**
- Agency types `client_work.*`: `request`, `changes_requested`, `approved`, `client_comment`, `task_assigned` (sirf assignee, self-assign par nahi), `task_comment`, `task_overdue`. Default Owner/Admin + workspace Managers.
- Client emails: approval needed, new version, agency comment, reminder, task done (request ho to sirf requester), visible reply. Sirf **Client role** + workspace assigned + portal live; `clientWork` preference respect.
- **Worker `client-work-tick` (30 min):** due nikla aur Done nahi → assignee (ya team) ko ek baar per due date; PENDING approval due ke baad → client ko din mein max ek reminder. Claim pehle (duplicate nahi). Locked org skip.
- **Audit:** `approval.sent`, `.version_sent`, `.commented`, `.approved`, `.changes_requested`, `.cancelled`, `.override`, `request.created`, `task.created`, `task.updated` (field-wise), `task.commented`, `task.deleted` — portal entries mein "Client portal: <host>".
**Setup chahiye:** Email, push ke liye VAPID (D10). Migration `20270109130000_client_approvals_tasks` (`notification_preferences.clientWork` + 5 tables).
**Kaise test karein:** Approval kal ki due date ke saath → DB mein `dueAt` peeche karo → worker log "client work reminders" → API log "Reminder: …". Portal **Email me** off → email nahi.
**Limits:** Client ke liye portal mein bell/push nahi (sirf email). Slack/webhook channels par group khud tick karna padta hai.

### J7. Client billing (retainer invoices) aur profit per client
**Kya hai:** Agency apne **clients ko bill** kare: retainer / ad spend ka % / per qualified lead fee / one-time / ad spend pass-through — GST wala invoice (India), number series, PDF, payments, credit notes, reminders. Saath mein **profit per client**: fees vs team time (hourly cost) aur doosre kharche, monthly margin, sab clients ki table. Ye agency → client billing hai; product ka apna plan/payment (A3, `billing:manage`) alag hai.
**Kahan milega:** Sidebar → **Client work → Client billing** (`/w/<id>/billing`, Owner/Admin): tabs **Invoices**, **Setup & fees**, **Time & costs**, **Profit**, **All clients**, **Agency details**; tiles Outstanding, Overdue, Received this financial year. Sidebar → **Time log** (`/w/<id>/time`, Owner/Admin/Manager apne ghante; cost nahi dikhta). Client: portal (G4) par **Invoices** card. API `/api/workspaces/:id/billing/*`, `/api/orgs/:orgId/client-billing/{agency,cost-rates,profitability}`, portal `/api/portal/w/:id/invoices` (+ `/:invoiceId/pdf`).
**Kaise kaam karta hai:**
- **Permission:** `client_billing:manage` (Owner, Admin). Manager sirf apna time (doosre ka `userId` bheje to bhi khud ka, cost `null`); Analyst/Client 403. Audit `client_billing.*`, `invoice.*`, `time_entry.*`, `client_cost.*`, `cost_rates.updated`, `agency_billing.*`; bank account audit mein sirf `•••• 1234`.
- **Agency details (poore org ke liye):** legal name, GSTIN (format + state code + check character; state match), PAN, address, state, email/phone, invoice prefix (default `INV`, max 5), credit note prefix (`CN`), SAC (default **998361**), GST rate (18%), rounding, LUT number, notes/terms, reminder schedule. **UPI ID aur bank** agency khud bharti hai (auto-fill kabhi nahi), encrypted (`payToEnc`, AES-256-GCM, `TOKEN_ENCRYPTION_KEY`); API poora number kabhi nahi lautati (`•••• 5678`); Replace/Remove. Logo Branding (A5) se.
- **Client details (Setup & fees):** legal name, GSTIN (optional), address, state, country, currency, **Tax**: `GST` / `Export under LUT (no GST)` / `No GST`, payment terms, billing emails (max 10), **Draft monthly** + day (1–28, default 2), payment reminders, **Show invoices in the client portal**. J1 ka `ClientBusinessProfile` ho to pehli baar prefill (save sirf Save par).
- **Place of supply (IGST Act s.12(2), B2B):** registered client → GSTIN state; warna address state; LUT export → 96. Agency state = place of supply → **CGST + SGST** (9% + 9%), alag → **IGST** 18%, LUT → 0, bahar ka client bina LUT → IGST, No GST → bill (tax nahi).
- **Fees (max 30, combine):** **Monthly retainer**; **% of ad spend** (synced spend `metric_daily`, invoice currency mein ECB rate, optional min/max); **Performance fee** per qualified lead (Qualified/Won) ya per sale (Won), lead ka din period mein, spam/abandoned kabhi nahi, 0 ho to line nahi; **One-time item** ("Bill on" mahine mein ek baar, `billedInvoiceId`; void par phir bill ho sakta); **Ad spend pass-through** (default **GST nahi** — pure agent, CGST Rules r.33). **Start/end + pro-rating** ("Pro-rated: 15 of 30 days", min/max bhi pro-rate; % fee mein sirf active din ka spend).
- **Invoice flow:** worker `billing-tick` (har ghante) client ke draft day par pichhle mahine ka **draft** (`periodKey` YYYY-MM, ek baar; notification "Invoice draft ready"). **New invoice** → "Draft for <month> from fees" / "Blank invoice". Draft: lines edit, notes, **Rebuild from fees**, **Preview PDF** (DRAFT watermark), **Delete draft**. **Issue invoice** (date, optional email) → number, lock.
- **Numbering:** `<prefix>/<FY>/<0001>` jaise `INV/26-27/0001` (GST rule 46: max 16 characters, FY **April–March** mein naya serial, gap nahi); atomic `INSERT … ON CONFLICT … RETURNING`, `(orgId, number)` unique. Credit notes `CN/26-27/0001`.
- **Issue par snapshot:** agency/client details + payment details copy; issue se pehle check (agency details, GST mode mein GSTIN, LUT mode mein LUT) warna `AGENCY_BILLING_INCOMPLETE`.
- **Totals:** qty × rate (2 decimals), GST paise tak, total nearest rupee (off ho sakta), "Round off" line, **amount in words** (lakh/crore: "Rupees One Lakh Eighteen Thousand Only"; USD/EUR million system).
- **PDF (pdfkit, Inter fonts):** "Tax invoice" / "Tax invoice (export)" / "Invoice" / "Credit note"; logo, From/Bill to (GSTIN, PAN, state), dates, service period, place of supply, lines + SAC, CGST/SGST ya IGST, round off, received/credit/balance, amount in words, "Tax payable on reverse charge: No", LUT line, payment details, notes, terms, "For <agency> / Authorised signatory". Void par VOID watermark.
- **Statuses:** Draft → Issued → Partly paid → Paid; due nikla + balance → **Overdue**; **Void** (sirf bina payment/credit note, reason).
- **Payments:** sirf haath se record — amount, **TDS deducted**, date, mode (UPI, bank transfer, cheque, cash, card, other), reference (UTR); balance se zyada nahi; remove ho sakta. **Hum paisa kabhi move/charge nahi karte.**
- **Payment link:** Razorpay Payment Links **nahi** (repo ka Razorpay sirf product plans ke liye, A3). Invoice/email/portal par agency ka UPI ID + bank, aur **UPI deep link** (`upi://pay?pa=…&am=…&tn=<invoice no>`, sirf INR).
- **Credit notes:** reason + line (GST se pehle), usi supply type ka GST, turant issue, apna number; balance ghatta hai; bache se zyada → `CREDIT_TOO_LARGE`.
- **Email / WhatsApp:** branded email + PDF + pay details (portal live ho to "View invoice"). **Share on WhatsApp** (`wa.me/?text=…`, agency apne WhatsApp se) aur **Copy message** (invoice no., due, due date, UPI, portal link).
- **Reminders (`billing-tick`):** due date se din (default `-3, 0, 3, 7, 15`), har din ek email (PDF ke saath), claim pehle; worker band raha to sirf 2 din ke andar wala. Band: Paid/Void, client/agency/invoice reminders off, ya billing email nahi.
- **Portal:** sirf issued invoices + credit notes (draft nahi), status, balance, PDF, due ho to UPI/bank. "Show invoices…" off → card gayab, PDF 404; doosre workspace ke 404.
- **Profit tab:** har mahine **Fees invoiced** (GST aur pass-through ke bina, credit notes minus), **Collected**, **Team time** (ghante × us waqt ka hourly cost), **Other costs** (tools, freelancer, fees; ek mahina ya "every month"), **Margin**, **Margin %**; agency currency (ECB convert). 3/6/12 mahine. **Team hourly cost** Agency details tab mein (Client role nahi). **All clients:** fees, collected, time, costs, margin, margin %, outstanding — best margin pehle (Owner/Admin + sab workspaces).
**Setup chahiye:** Migration `20270111100000_client_billing`. `TOKEN_ENCRYPTION_KEY` (pehle se). Email (warna log "email not sent"). Worker (`billing-tick`). Portal invoices ke liye G4. Naye env vars nahi.
**Kaise test karein:**
1. Demo (Owner) → **Client billing** → **Agency details**: state Maharashtra, GSTIN `27AAPFU0939F1ZV`, UPI `agency@okhdfc`, test bank (IFSC `HDFC0001234`) → Save → `•••• …`. `27AAPFU0939F1ZW` → "The last character doesn't match".
2. **Team hourly cost** (jaise 1000) → Save rates.
3. **Setup & fees** → client state Maharashtra (CGST+SGST) / Karnataka (IGST), billing email → **Add fee**: retainer 30,000 (16 tareekh se, pro-rate), 10% ad spend (min 5,000), ₹500 per qualified lead, one-time 15,000, pass-through.
4. Load sample data → kuch leads Qualified/Won.
5. **Invoices** → "Draft for <pichhla mahina>" → lines, Preview PDF (DRAFT) → **Issue invoice** (email on) → `INV/26-27/000x`, log mein email + PDF.
6. Partial payment (UTR) → Partly paid; baaki + TDS → Paid. Doosre par **Credit note** → `CN/…`. Unpaid → **Void**.
7. **Share on WhatsApp** / **Copy message**.
8. **Time & costs** → time + "Reporting tool" every month → **Profit**, **All clients**.
9. Manager login → sirf **Time log**; `/w/<id>/billing` par "You can't change client billing".
10. Portal → **Invoices** card, PDF; "Show invoices…" off → gayab.
- Tests: `packages/shared/src/client-billing.test.ts` (unit), `test/integration/client-billing.int.test.ts`.
**Limits:**
- **GST: CA se confirm karein.** Ek GST rate poore invoice par (per-line nahi), sirf B2B services; e-invoicing (IRN/QR, ₹5 cr+ turnover) aur GSTR-1 export nahi. Reverse charge hamesha "No". Pass-through ko pure agent maanna (r.33) aur SAC 998361 — agency apne CA se confirm kare. SAC 998361 GST Council published ruling AAAR/01/2022 (Telangana, 30.05.2022, https://www.gstcouncil.gov.in/hi/node/595; 18% under Notification 11/2017-CT(Rate) Sl. 21(ii)) se liya; CBIC explanatory notes PDF link 404 tha.
- Payment link nahi; payments haath se; bank feed/UPI auto-match nahi.
- Monthly drafts sirf calendar month aur arrears; advance, quarterly, mid-month cycle nahi (manual invoice se).
- Draft day tak spend sync na hua ho to **Rebuild from fees**. Spend sab ad accounts ka (campaign level).
- Credit note UI ek line ka (API kai lines); credit note par refunds track nahi.
- Partly paid invoice due ke baad "Overdue" dikhta hai.
- All clients mein Outstanding client ki invoice currency mein (convert nahi).
- Reminders sirf email; WhatsApp auto-reminder nahi.
- PDF mein UPI QR nahi. Devanagari naam/address Noto Sans Devanagari se.
- Asli SMTP/portal domain par test nahi.

---

## Setup / env vars (naye, phase 6 aur 7)
Sab optional hain — jo feature chahiye uske hi. Platform/CRM keys Admin → API keys se bhi daal sakte hain (jahan wo option hai). `<web>` = `OAUTH_REDIRECT_BASE`, warna `WEB_URL`.

| Var | Kahan | Kaam |
|---|---|---|
| `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` | API + worker | HubSpot CRM sync (C8) |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` | API + worker | Zoho CRM sync (C8) |
| `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`, `SALESFORCE_LOGIN_URL` | API + worker | Salesforce sync (C8); login URL default `https://login.salesforce.com`, sandbox `https://test.salesforce.com` |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | API + worker | Reddit Ads (B10) |
| `QUORA_CLIENT_ID`, `QUORA_CLIENT_SECRET` | API + worker | Quora Ads (B10) |
| `SHOPIFY_WEBHOOK_URL` | API | Shopify order webhooks ka public HTTPS address (B9); existing `SHOPIFY_CLIENT_ID`/`_SECRET` ke saath |
| `AI_IMAGE_MODEL`, `AI_IMAGE_TOKENS` | API | Variant image generation switch + tokens/image (default 10000) (B8) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | API + worker | Web Push (D10); ek baar banao, badlo mat; subject `mailto:`/`https:` |
| `WEB_PUSH_EXTRA_HOSTS` | API + worker | Aur push service hosts allow karna (D10) |
| `APP_HOSTS` | API + web | App ke extra hosts jo kabhi portal/landing domain na maane jaayein (G4, I1) |
| `LANDING_CNAME_TARGET` | API | Landing custom domain ka CNAME target (default app host) (I1) |
| `OTP_SMS_PROVIDER` | API | `msg91` / `twilio` / `log` (I2) |
| `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID` | API | MSG91 OTP SMS (I2) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (ya `TWILIO_API_KEY`, `TWILIO_API_SECRET`), `TWILIO_VERIFY_SERVICE_SID` | API | Twilio Verify OTP (I2) |
| `AI_TRANSCRIBE_MODEL` (phase 7) | API + worker | Call recordings ka speech-to-text model (C10); Gemini par `AI_MODEL`, OpenAI par default `gpt-transcribe` |
| `TELEPHONY_WEBHOOK_BASE` (phase 7) | API | Public https base jise Twilio / Exotel call karte hain (Twilio poore URL par sign karta hai) (C10); khaali = `OAUTH_REDIRECT_BASE` ya `WEB_URL` |

OTP ki expiry (10 min) code constant `OTP_TTL_MINUTES` hai, env var nahi. Pinterest (`PINTEREST_APP_ID`/`_SECRET`) aur X (`X_CONSUMER_KEY`/`_SECRET`) pehle se the. Phase 7 ke J1–J7 mein naye env vars nahi (J7 bank/UPI encryption pehle wale `TOKEN_ENCRYPTION_KEY` se).

Naye OAuth redirect URLs: `<web>/api/oauth/crm/{hubspot,zoho,salesforce}/callback`, `<web>/api/oauth/reddit/callback`, `<web>/api/oauth/quora/callback`. Webhook addresses: `<web>/api/inbound/crm/hubspot`, `<web>/api/webhooks/shopify`. Migrations: `20261231100000_landing_pages`, `20270103100000_crm_write_back` (aur baaki phase 6 migrations `pnpm db:deploy` se).

**Phase 7 addresses:** call tracking webhooks (provider mein paste, C10) `<TELEPHONY_WEBHOOK_BASE>/api/inbound/telephony/ct_live_…/voice` (Twilio "A call comes in" / Exotel Connect Dynamic URL) aur `<TELEPHONY_WEBHOOK_BASE>/api/inbound/telephony/ct_live_…` (Twilio status callback / Exotel Passthru ya StatusCallback) — dono connect par ek baar dikhte hain. Client onboarding link `<web>/onboard/<token>` ya `https://<portal domain>/onboard/<token>` (J1). Portal ke naye pages `/approvals`, `/requests` (J3, J5). Migrations: `20270107150000_call_tracking`, `20270108120000_client_updates`, `20270109130000_client_approvals_tasks`, `20270110100000_client_onboarding`, `20270111100000_client_billing`. WhatsApp template `client_update` (J2) Meta mein approve karwana.

---

## Saari baaton ka saar: kya asli account se verify nahi hua
- Koi asli Meta, Google, WhatsApp, Sheets, BigQuery ya call-provider account use nahi hua. Formats official docs se check kiye (10 Dec 2026).
- Google Data Manager ke liye: Data Manager API enable, `https://www.googleapis.com/auth/datamanager` scope aur OAuth verification.
- Exports ke liye: `GOOGLE_EXPORT_CLIENT_ID` / `GOOGLE_EXPORT_CLIENT_SECRET`, redirect `<WEB_URL>/api/oauth/google-export/callback`, Sheets/Drive/BigQuery APIs.
- **Phase 6 mein bhi koi asli account use nahi hua** (sab fetch/MSW mock ya sample data):
  - CRMs (HubSpot, Zoho, Salesforce, LeadSquared) — Salesforce docs pages automation se 403, search index se confirm. Naye scopes ke liye purane HubSpot/Zoho connections reconnect.
  - Reddit Ads (Ads API access approval) aur Quora Ads (partner-only access) — kuch fields/behaviour assumed (B10 Limits).
  - Shopify store (scopes reconnect, `read_all_orders` aur protected customer data approval).
  - WhatsApp inbox / CTWA, WhatsApp OTP, MSG91 (DLT setup) aur Twilio Verify.
  - Meta/Google location exclusions (geo tests) aur Meta lift study (manual/CSV).
  - Looker Studio connector (Partner gallery nahi) aur Zapier app (publish/review nahi).
  - Web Push asli phone par; portal/landing custom domains ke liye Caddy/nginx TLS asli domain par.
  - AI copilot, variants, AI image generation (Gemini/OpenAI) aur recordings AI summary — local par AI key nahi (tests mein AI stub).
- **Phase 7 mein bhi koi asli account use nahi hua:**
  - Exotel / Twilio call tracking (C10) — Exotel Passthru fields, Dynamic URL format aur recording auth assumed; AI transcription/scoring AI stub se.
  - Client updates WhatsApp template (J2) — fetch stub; template Meta se approve karwana; AI narrative AI stub se.
  - Onboarding ad account access (J1) — Google MCC link aur Meta `client_ad_accounts` mocked fetch; Meta ka endpoint limited access wala hai (manual fallback).
  - Client billing (J7) — GST/SAC logic CA se confirm karna; asli SMTP/portal domain par emails/invoices nahi gaye.
  - Approvals, requests, tasks, reminders (J3–J6) — sirf integration tests; client emails log mein.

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
| Ads & leads + multi-touch (6 rule models) + paths | Ready |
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
| **Phase 6** | |
| Tired ads (creative fatigue) + AI variants (B8) | Needs real-account setup (AI key) |
| AI variant images (Gemini/OpenAI) (B8) | Needs real-account setup (`AI_IMAGE_MODEL`, paid) |
| Shopify LTV & true ROAS + sample store (B9) | Needs real-account setup (scopes reconnect, webhooks HTTPS) |
| Shopify Purchase conversions (B9) | Needs real-account setup |
| Reddit Ads (B10) | Needs real-account setup (API access approval) |
| Quora Ads, read-only (B10) | Needs real-account setup (partner-only access) |
| Pinterest, X (pehle se poore) | Needs real-account setup |
| Speed to lead: routing, instant reply, SLA (C5) | Ready (WhatsApp/email reply ke liye setup) |
| Fake / spam lead detection (C6) | Ready |
| WhatsApp inbox + CTWA conversions (C7) | Needs real-account setup |
| Two-way CRM sync + write-back + send existing leads (C8) | Needs real-account setup (LeadSquared trial se test ho sakta hai) |
| Predicted lead value / lead scoring (C9) | Ready |
| Predicted value to Meta/Google + retractions (C9) | Needs real-account setup |
| AI copilot + ad-level pause (D7) | Needs real-account setup (AI key; ad pause sirf Meta/Google/Demo) |
| Budget optimizer (ask-first balanced pairs + auto-apply + before/after report) (D8) | Ready (sample par simulated) |
| Geo holdout tests (D9) | Partly verified (Meta/Google exclusion mocked-fetch tests mein; asli account par nahi; baaki platforms manual steps) |
| Conversion lift study import (D9) | Ready |
| PWA (install, offline page) (D10) | Ready |
| Web Push (VAPID + aes128gcm, per-type opt-in) (D10) | Partly verified (RFC test vectors pass; asli device check baaki) |
| Recordings AI summary (F21) | Ready (AI na ho to rules summary; AI ke liye key) |
| Data-driven attribution (Markov, Shapley) (F22) | Ready |
| White-label client portal (G4) | Ready (DNS/HTTPS setup ke saath) |
| Caddy on-demand TLS / nginx + certbot for portal & landing domains | Partly verified (config docs se; asli domain par nahi) |
| Looker Studio connector (H5) | Needs real-account setup (apna Apps Script deployment + public API) |
| Zapier / Make hooks + actions (H6) | Ready (Zapier app publish nahi hua) |
| Landing pages + form builder + A/B (I1) | Ready |
| Landing custom domains (I1) | Needs real-account setup (DNS + HTTPS) |
| Phone OTP (I2) | Needs real-account setup (MSG91/Twilio/WhatsApp; local par `log`) |
| Abandoned forms (I3) | Ready |
| Google Consent Mode v2 (I4) | Ready |
| **Phase 7** | |
| Call tracking: calls, DNI, missed-call alerts, recording proxy (C10) | Needs real-account setup (Exotel/Twilio numbers + public HTTPS) |
| AI call scoring + Qualified → conversions (C10) | Needs real-account setup (Gemini/OpenAI key; Anthropic audio nahi) |
| Client onboarding wizard + link + reminders (J1) | Ready |
| Onboarding ad account access (Google MCC, Meta) (J1) | Needs real-account setup (Meta `client_ad_accounts` limited access) |
| Client updates: email, review, template fallback, goals (J2) | Ready (email setup) |
| Client updates: AI narrative (J2) | Needs real-account setup (AI key) |
| Client updates: WhatsApp `client_update` template (J2) | Needs real-account setup (template approval) |
| Milestone alerts (J2) | Ready |
| Client approvals + versions + pins (J3) | Ready (G4 portal ke saath) |
| Publish gate + override (J4) | Ready |
| Client requests + tasks board + My tasks (J5) | Ready |
| Client work notifications + reminders (J6) | Ready (email/push setup) |
| Client billing: invoices, GST, PDF, payments, credit notes, reminders (J7) | Partly verified (logic tests pass; GST/SAC CA se confirm, asli SMTP nahi) |
| Profit per client + time log (J7) | Ready |
