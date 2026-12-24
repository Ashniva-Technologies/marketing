# Ashniva Ads: a guide to every feature (for the product owner)

Branch `feature/advanced-phase6` · work up to 11 Dec 2026 (phase 5 tracking + phase 6 advanced features + phase 7 agency operations + phase 8 agency ops, creative/offline data and measurement + phase 9 AI Campaign Agent "Ashniva").
This guide tells you what has been built in the product, where to find it, how it works and how to test it on a local copy.
Screen names, button labels and API names are kept in English, so that you can find them directly in the app.

> The older detailed list (with API endpoints) is in `docs/FEATURES-AND-FLOWS.md`. This file is newer than that one and also covers all the later features (tracking, attribution, audiences, exports).

### What is new (phase 9)
- **New leads from the CRM (C8):** a lead created directly in the CRM now also comes here on its own (Leads → CRM & website), and its status/value stays updated with the CRM. For older CRM leads, use **Bring in existing leads**. New migration: `20270118100000_crm_import_leads`.
- **AI Campaign Agent "Ashniva":** [K1 Meta + Google campaign from a chat](#k1-ai-campaign-agent-ashniva-from-brief-to-paused-launch) · [K2 what happens inside](#k2-what-happens-inside-ashniva-api-worker-safety). Write a brief → Ashniva asks questions → plan → drafts → review → **paused** launch. An Ashniva bubble on every page. New dependency: `motion` (web animations). New migration: `20270117100000_campaign_agent`.

### What is new (phase 8)
- **Agency operations:** [J8 Playbooks](#j8-playbooks-the-agencys-campaign-templates) · [J9 Media plan + pacing](#j9-media-plan--pacing) · [J10 Team workload](#j10-team-workload) · [J11 Client health score](#j11-client-health-score) · [J12 Feedback (NPS)](#j12-feedback-nps) · [J13 Change log ("What we changed")](#j13-client-facing-change-log-what-we-changed) · [J14 Meeting deck](#j14-meeting-deck-monthly--quarterly-review)
- **Creatives:** [B11 Creative analytics](#b11-creative-analytics-ai-tags--what-works) · [B12 Competitor ads (Meta Ad Library, EU-only)](#b12-competitor-ads-meta-ad-library)
- **Offline and links:** [E6 Offline sales import](#e6-offline-sales-import-store--pos--phone-orders) · [F23 UTM link builder + short links](#f23-utm-link-builder-naming-rules-and-short-links) · [F24 QR codes](#f24-qr-codes-for-offline-ads)
- **Measurement:** [D11 GA4 + Search Console](#d11-ga4--google-search-console-import) · [D12 Why did this change?](#d12-why-did-this-change-root-cause-analysis) · [D13 Marketing mix model](#d13-marketing-mix-model-mmm-lightweight)
- **Changed:** [A2 roles](#a2-organizations-workspaces-roles-permissions-invites) (`client_health:view`) · [B8 variants](#b8-tired-ads-creative-fatigue-and-ai-variants) (creative-insights guidance) · [B9 LTV](#b9-shopify-ltv-and-true-roas) (offline sales) · [D3 alerts](#d3-alerts-anomaly-delivery-channels) · [D7 copilot](#d7-ai-copilot-ask-ai) (3 new tools) · [E4 Events log](#e4-google-request-status-checks-and-the-events-log) ("Store sale") · [F site analytics](#f-site-analytics) (Offline channel) · [G4 portal](#g4-white-label-client-portal) (new nav) · [H4 worker jobs](#h4-background-jobs-worker) · [J1 onboarding](#j1-client-onboarding-wizard-new-client-one-link) (competitors import) · [J2 client updates](#j2-client-updates-ai-narrative-milestone-alerts-and-monthly-goals) (change log).
- New env vars, OAuth redirect, Google APIs and dependencies: [Setup / env vars](#setup--env-vars-new-phases-6-7-and-8).

### What is new (phase 7)
- **Calls:** [C10 Call tracking + AI call scoring](#c10-call-tracking-and-ai-call-scoring-exotel-twilio)
- **Agency operations (new area J):** [J1 Client onboarding](#j1-client-onboarding-wizard-new-client-one-link) · [J2 Client updates + goals](#j2-client-updates-ai-narrative-milestone-alerts-and-monthly-goals) · [J3 Client approvals](#j3-client-approvals-creatives-copy-drafts-landing-pages-budget) · [J4 Publish gate](#j4-client-approval-gate-on-campaign-publish-with-override) · [J5 Requests + tasks](#j5-client-requests-and-tasks-board-with-my-tasks) · [J6 Notifications + reminders](#j6-client-work-notifications-and-reminders) · [J7 Client billing + profit](#j7-client-billing-retainer-invoices-and-profit-per-client)
- **Changed:** [A2 roles](#a2-organizations-workspaces-roles-permissions-invites) (new permissions) · [B5 builder](#b5-ad-formats-and-campaign-builder-with-ai-fill) (approval gate) · [C1 leads](#c1-leads-inbox-status-value-follow-up-csv-export) (calls) · [C2 Lead ROI](#c2-lead-roi) (calls by campaign) · [D3 notifications](#d3-alerts-anomaly-delivery-channels) · [G2 weekly email](#g2-weekly-client-email) · [G4 portal](#g4-white-label-client-portal) (new nav).
- New env vars and webhooks: [Setup / env vars](#setup--env-vars-new-phases-6-7-and-8).

### What is new (phase 6)
- **Leads:** [C5 Speed to lead](#c5-speed-to-lead-routing-instant-reply-sla) · [C6 Spam lead detection](#c6-fake--spam-lead-detection) · [C7 WhatsApp inbox + CTWA](#c7-whatsapp-inbox-and-click-to-whatsapp-ctwa-ads) · [C8 Two-way CRM sync](#c8-two-way-crm-sync-hubspot-zoho-salesforce-leadsquared) · [C9 Predicted lead value](#c9-predicted-lead-value-lead-scoring)
- **AI:** [D7 AI copilot](#d7-ai-copilot-ask-ai) · [B8 Tired ads + AI variants](#b8-tired-ads-creative-fatigue-and-ai-variants) · [F21 AI summary of recordings](#f21-ai-summary-of-recordings)
- **Optimization and measurement:** [D8 Budget optimizer](#d8-budget-optimizer) · [D9 Incrementality](#d9-incrementality-geo-holdout-tests--conversion-lift) · [F22 Data-driven attribution](#f22-data-driven-attribution-markov-shapley)
- **Landing pages, forms, consent:** [I1 Landing pages](#i1-landing-pages-and-form-builder) · [I2 Phone OTP](#i2-phone-otp-verification) · [I3 Abandoned forms](#i3-abandoned-forms-partial-form-capture) · [I4 Consent Mode v2](#i4-google-consent-mode-v2)
- **Commerce and connectors:** [B9 Shopify LTV](#b9-shopify-ltv-and-true-roas) · [B10 Reddit, Quora](#b10-reddit-ads-and-quora-ads) · [H5 Looker Studio](#h5-looker-studio-connector) · [H6 Zapier / Make](#h6-zapier--make-rest-hooks-polling-actions)
- **Client and app:** [G4 White-label client portal](#g4-white-label-client-portal) · [D10 PWA + push](#d10-installable-app-pwa-and-push-notifications)
- New env vars: [Setup / env vars](#setup--env-vars-new-phases-6-7-and-8).

---

## 1. How to run it locally

### Tester copy
The machine has a separate "tester copy": its own database, its own Redis slot, its own ports and its own uploads folder. This way the data in the developer's copy does not get spoiled.

| Item | Address |
|---|---|
| Web app | http://localhost:3300 |
| API | http://localhost:4210 |
| Worker | in the background (no port) |

To start it, from the repo root:

```sh
sh .data/tester/start.sh
```

What this script does:
1. Loads `.data/tester/env.sh` (the tester's database, Redis, ports, uploads).
2. Runs the local Postgres (`.data/postgres`) with `pnpm localdb:start`.
3. Migrates the database to match the code with `pnpm db:deploy`.
4. Runs all three together: API (4210), worker and web (3300, production mode `next start`).

**Ctrl+C** stops all three.

Note: the web runs in production mode, which means it must already be built (`apps/web/.next`). If the code has changed, ask a developer to make a new build.

### Login
- The demo account is created by the seed script (`packages/core/scripts/seed.ts`): **`demo@ashniva.com` / `Demo@12345`**.
  This is a demo password written openly in the repo, it is not a secret.
- Demo org: "Ashniva Demo Agency", **Agency plan** (all features on), two workspaces: "Ashniva Retail" and "Urban Threads". One sample report ("Monthly performance summary") and one sample rule ("Pause campaigns with poor ROAS") are also created.
- If the tester database has no demo user, a developer should run the seed with the tester env: `. .data/tester/env.sh && pnpm db:seed`.
- To create a new account, use `/signup`. If email is not set up, the verify link is written in the API console/log.
- **Platform admin** (`/admin`) is only given to the emails listed in `SUPER_ADMIN_EMAILS`. This value is in the tester's env/`.env` file; you have to add your verified email to it. The passwords/keys from there have not been copied into this guide.

### About the demo data
- Integrations → **Load sample data** creates "sample" ad accounts (fake but realistic campaigns, metrics and leads for Meta, Google and other platforms).
- Sample accounts are **simulated**: pause, budget change, publish, Conversions test, audience sync: nothing is sent to the real Meta/Google or any platform. So test without worry.
- If you paused any demo campaign while testing, set it back to Active afterwards.
- **Full dummy data (for every feature):** `. .data/tester/env.sh && pnpm --filter @ashniva/core seed:demo` (run `pnpm db:seed` first). Running it again does not create copies. It fills "Ashniva Retail" with: approvals, tasks, invoices, time log, playbooks, media plan, NPS, client updates, onboarding, client portal, routing/SLA, calls, WhatsApp, offline sales, short links/QR, competitors, creative tags, tired ads, budget optimizer, GA4/Search Console, MMM, incrementality, site analytics traffic, landing page, ad audiences, Shopify sample store, Ask AI chats, Ashniva agent runs and CRM (LeadSquared demo, paused). Files: `packages/core/scripts/demo/agency.ts`, `marketing.ts`, `index.ts`. No real network call.
- **Team logins (password `Demo@12345`):** priya.sharma@example.com (Admin), rahul.verma@example.com (Manager), sneha.iyer@example.com (Analyst), arjun.nair@example.com (Manager, only Urban Threads). **Client portal:** client@example.com / `Client@12345`: on the Mac at http://portal.localhost:3300/login, from another computer add `<Mac's IP> portal.ashniva.test` to the hosts file and use http://portal.ashniva.test:3300/login.
- **Tester guide** (step-by-step checklist, Hinglish): https://claude.ai/artifact/WtPJX18RFMR7a3iLPENvxj

---

## 2. Table of contents

**A. Account and team**
- [A1. Sign up, login and security](#a1-sign-up-login-and-security)
- [A2. Organizations, workspaces, roles, permissions, invites](#a2-organizations-workspaces-roles-permissions-invites)
- [A3. Plans, billing and AI tokens](#a3-plans-billing-and-ai-tokens)
- [A4. Platform admin](#a4-platform-admin)
- [A5. Branding, Developer API keys](#a5-branding-developer-api-keys)

**B. Ad platforms and campaigns**
- [B1. Ad platform connections (catalog)](#b1-ad-platform-connections-catalog)
- [B2. Sync](#b2-sync)
- [B3. Overview dashboard](#b3-overview-dashboard)
- [B4. Campaigns](#b4-campaigns)
- [B5. Ad formats and campaign builder (with AI fill)](#b5-ad-formats-and-campaign-builder-with-ai-fill)
- [B6. Creatives](#b6-creatives)
- [B7. Spend & billing (spend control)](#b7-spend--billing-spend-control)
- [B8. Tired ads (creative fatigue) and AI variants](#b8-tired-ads-creative-fatigue-and-ai-variants)
- [B9. Shopify LTV and true ROAS](#b9-shopify-ltv-and-true-roas)
- [B10. Reddit Ads and Quora Ads](#b10-reddit-ads-and-quora-ads)
- [B11. Creative analytics (AI tags + "What works")](#b11-creative-analytics-ai-tags--what-works)
- [B12. Competitor ads (Meta Ad Library)](#b12-competitor-ads-meta-ad-library)

**C. Leads**
- [C1. Leads inbox, status, value, follow-up, CSV export](#c1-leads-inbox-status-value-follow-up-csv-export)
- [C2. Lead ROI](#c2-lead-roi)
- [C3. Lead intake: CRM/website webhook and API key](#c3-lead-intake-crmwebsite-webhook-and-api-key)
- [C4. Google Ads lead form webhook](#c4-google-ads-lead-form-webhook)
- [C5. Speed to lead: routing, instant reply, SLA](#c5-speed-to-lead-routing-instant-reply-sla)
- [C6. Fake / spam lead detection](#c6-fake--spam-lead-detection)
- [C7. WhatsApp inbox and click-to-WhatsApp (CTWA) ads](#c7-whatsapp-inbox-and-click-to-whatsapp-ctwa-ads)
- [C8. Two-way CRM sync (HubSpot, Zoho, Salesforce, LeadSquared)](#c8-two-way-crm-sync-hubspot-zoho-salesforce-leadsquared)
- [C9. Predicted lead value (lead scoring)](#c9-predicted-lead-value-lead-scoring)
- [C10. Call tracking and AI call scoring (Exotel, Twilio)](#c10-call-tracking-and-ai-call-scoring-exotel-twilio)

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
- [D10. Installable app (PWA) and push notifications](#d10-installable-app-pwa-and-push-notifications)
- [D11. GA4 + Google Search Console import](#d11-ga4--google-search-console-import)
- [D12. "Why did this change?" (root cause analysis)](#d12-why-did-this-change-root-cause-analysis)
- [D13. Marketing mix model (MMM, lightweight)](#d13-marketing-mix-model-mmm-lightweight)
- [D14. Dashboards (Studio)](#d14-dashboards-studio)

**E. Conversions and audiences**
- [E1. Meta Conversions API (CAPI)](#e1-meta-conversions-api-capi)
- [E2. Google offline conversions (Data Manager API + legacy)](#e2-google-offline-conversions-data-manager-api--legacy)
- [E3. Late values, restatements, value while queued](#e3-late-values-restatements-value-while-queued)
- [E4. Google request status checks and Events log](#e4-google-request-status-checks-and-the-events-log)
- [E5. Ad audiences (Meta Custom Audiences, Google Customer Match)](#e5-ad-audiences-meta-custom-audiences-google-customer-match)
- [E6. Offline sales import (store / POS / phone orders)](#e6-offline-sales-import-store--pos--phone-orders)

**F. Site analytics**
- [F1. Adding a website and installing the tracker](#f1-add-a-website-and-install-the-tracker)
- [F2. Overview, Live, Funnels](#f2-overview-live-funnels)
- [F3. Clicks & scroll heatmaps (per-ad filter)](#f3-clicks--scroll-heatmaps-per-ad-filter)
- [F4. Problems & speed](#f4-problems--speed)
- [F5. Forms](#f5-forms)
- [F6. Recordings (session replay)](#f6-recordings-session-replay)
- [F7. Returning (cohorts)](#f7-returning-cohorts)
- [F8. Ads & leads (attribution)](#f8-ads--leads-attribution)
- [F9. Multi-touch attribution (8 models + paths)](#f9-multi-touch-attribution-8-models--paths)
- [F10. Lead journey](#f10-lead-journey)
- [F11. UTM tag builder and untagged ads](#f11-utm-tag-builder-and-untagged-ads)
- [F12. Call and WhatsApp tracking](#f12-call-and-whatsapp-tracking)
- [F13. Experiments (A/B tests)](#f13-experiments-ab-tests)
- [F14. Install & goals: goals, consent](#f14-install--goals-goals-consent)
- [F15. Linked domains (cross-domain)](#f15-linked-domains-cross-domain)
- [F16. Server-side / first-party tracking (proxy secret, snippets)](#f16-server-side--first-party-tracking-proxy-secret-snippets)
- [F17. Server events endpoint](#f17-server-events-endpoint)
- [F18. Website events to Meta](#f18-website-events-to-meta)
- [F19. Bot and spam filtering](#f19-bot-and-spam-filtering)
- [F20. AI weekly summary](#f20-ai-weekly-summary)
- [F21. AI summary of recordings](#f21-ai-summary-of-recordings)
- [F22. Data-driven attribution (Markov, Shapley)](#f22-data-driven-attribution-markov-shapley)
- [F23. UTM link builder, naming rules and short links](#f23-utm-link-builder-naming-rules-and-short-links)
- [F24. QR codes (for offline ads)](#f24-qr-codes-for-offline-ads)

**G. Clients and saving money**
- [G1. Client share links (reports + lead feedback)](#g1-client-share-links-reports--lead-feedback)
- [G2. Weekly client email](#g2-weekly-client-email)
- [G3. Ad-money protection (site guard, money lost, ad vs page mismatch)](#g3-ad-money-protection-site-guard-money-lost-ad-vs-page-mismatch)
- [G4. White-label client portal](#g4-white-label-client-portal)

**H. Data and platform**
- [H1. Data exports (Google Sheets, BigQuery)](#h1-data-exports-google-sheets-bigquery)
- [H2. Central Control / Theme Studio embedding](#h2-central-control--theme-studio-embedding)
- [H3. Deployment](#h3-deployment)
- [H4. Background jobs (worker)](#h4-background-jobs-worker)
- [H5. Looker Studio connector](#h5-looker-studio-connector)
- [H6. Zapier / Make (REST hooks, polling, actions)](#h6-zapier--make-rest-hooks-polling-actions)

**I. Landing pages, forms and consent**
- [I1. Landing pages and form builder](#i1-landing-pages-and-form-builder)
- [I2. Phone OTP verification](#i2-phone-otp-verification)
- [I3. Abandoned forms (partial form capture)](#i3-abandoned-forms-partial-form-capture)
- [I4. Google Consent Mode v2](#i4-google-consent-mode-v2)

**J. Agency operations**
- [J1. Client onboarding wizard (new client, one link)](#j1-client-onboarding-wizard-new-client-one-link)
- [J2. Client updates: AI narrative, milestone alerts and monthly goals](#j2-client-updates-ai-narrative-milestone-alerts-and-monthly-goals)
- [J3. Client approvals (creatives, copy, drafts, landing pages, budget)](#j3-client-approvals-creatives-copy-drafts-landing-pages-budget)
- [J4. Client approval gate on campaign publish (with override)](#j4-client-approval-gate-on-campaign-publish-with-override)
- [J5. Client requests and tasks board (with My tasks)](#j5-client-requests-and-tasks-board-with-my-tasks)
- [J6. Client work notifications and reminders](#j6-client-work-notifications-and-reminders)
- [J7. Client billing (retainer invoices) and profit per client](#j7-client-billing-retainer-invoices-and-profit-per-client)
- [J8. Playbooks (the agency's campaign templates)](#j8-playbooks-the-agencys-campaign-templates)
- [J9. Media plan + pacing](#j9-media-plan--pacing)
- [J10. Team workload](#j10-team-workload)
- [J11. Client health score](#j11-client-health-score)
- [J12. Feedback (NPS)](#j12-feedback-nps)
- [J13. Client-facing change log ("What we changed")](#j13-client-facing-change-log-what-we-changed)
- [J14. Meeting deck (monthly / quarterly review)](#j14-meeting-deck-monthly--quarterly-review)

**K. AI Campaign Agent ("Ashniva")**
- [K1. AI Campaign Agent "Ashniva" (from brief to paused launch)](#k1-ai-campaign-agent-ashniva-from-brief-to-paused-launch)
- [K2. What happens inside Ashniva (API, worker, safety)](#k2-what-happens-inside-ashniva-api-worker-safety)

[Setup / env vars (new, phase 6, 7 and 8)](#setup--env-vars-new-phases-6-7-and-8) · [What has not been verified with a real account](#summary-of-everything-what-was-not-verified-with-a-real-account) · [Checklist: which features are built](#which-features-are-built--checklist)

---

## A. Account and team

### A1. Sign up, login and security
**What it is:** Creating an account, login, password reset, email verify and session security.
**Where to find it:** `/signup`, `/login`, `/forgot-password`, `/reset-password`, `/set-password`, `/verify-email`; Settings → Profile (name, password).
**How it works:**
- On signup a user + org + first workspace are created; a verify email is sent.
- On login, cookies: a 15 min access token, a 30 day refresh token. The refresh token rotates every time; if an old token is used again, all sessions are closed (reuse detection).
- The session is checked on every request. Changing/resetting the password closes the other sessions.
- Forgot password: a link valid for 1 hour. Accounts created by an admin get a "set password" link valid for 24 hours.
- A 60 sec cooldown on resend verification.
**Setup needed:** Email (Admin → API keys → Email: SMTP or Resend). If there is none, the links are written in the API log.
**How to test:** Sign up with a new email → open the verify link from the log → logout → "Forgot password" → reset link from the log → login with the new password. Try entering a wrong password many times.
**Limits:** Changing email, deleting the account, list of active sessions: neither in the UI nor in the API.

### A2. Organizations, workspaces, roles, permissions, invites
**What it is:** Many workspaces inside one org (company/agency) (each client/brand separate). Roles for team members.
**Where to find it:** Sidebar workspace switcher; Settings → Team, Workspaces, General.
**How it works:**
- Roles: **Owner** (everything, billing, org delete), **Admin** (team, integrations, workspaces, campaigns), **Manager** (edit campaigns, manage/export leads in assigned workspaces), **Analyst** and **Client** (view only).
- Phase 7 permissions: `tasks:manage` (Owner, Admin, Manager, Analyst: tasks board, J5), `approvals:send` (Owner, Admin, Manager: J3), `approvals:override` (Owner, Admin: publish without approval, J4), `client_billing:manage` (Owner, Admin: J7; a Manager only their own Time log). The Client role gets 403 on the board/approvals/billing in the main app, but in the portal only the Client role does approve / request changes / requests.
- Phase 8: `client_health:view` (Owner, Admin, Manager: Client health J11 and Meeting decks J14; a Manager only assigned clients, Analyst/Client 403). The other new pages use the old permissions: Playbooks `workspaces:manage`, Media plan `data:view`/`campaigns:edit`, Team workload and reading the change log `tasks:manage`, Offline sales `data:view`/`leads:manage`/`integrations:manage`, Links & QR / competitors `campaigns:edit`.
- Manager/Analyst/Client see only their assigned workspaces. Nobody can manage an Owner; only an Owner can manage an Admin.
- Invite: valid for 7 days, resend/revoke; member limit from the plan. Ownership transfer, leaving an org, deleting an org (by typing its name).
- Workspace: name, currency, timezone; archive/restore.
**Setup needed:** A verified email for invites.
**How to test:** Settings → Team → send an invite (link from the log) → accept in another browser → give the Client role → see that the edit buttons are gone and only the assigned workspace shows.
**Limits:** Theme (light/dark) is saved only in the browser.

### A3. Plans, billing and AI tokens
**What it is:** Plans (Trial, Starter, Growth, Agency) with limits and feature gates; payment through Razorpay; a wallet of AI tokens.
**Where to find it:** Settings → Billing; Settings → AI tokens; the trial card in the sidebar.
**How it works:**
- Limits: Starter 1 workspace / 3 accounts / 2 members; Growth 5/15/10; Agency unlimited; Trial 14 days, limits like Growth + all features.
- Feature gates: `scheduled_reports` (Growth+, Data exports also come from this), `automation_rules` (Growth+), `conversions_api` (Growth+, Ad audiences too), `white_label` and `public_api` (Agency/Trial; CRM lead intake also comes from this).
- Trial/subscription over → the org becomes read-only (locked).
- AI tokens: every call deducts the actual token count; packs are bought with a Razorpay one-time order.
**Setup needed:** Razorpay keys + webhook (`/api/billing/webhook/razorpay`), AI key (Admin → API keys).
**How to test:** The demo org is on Agency. Do a new signup and look at the Billing page and upgrade cards; open a gated feature (such as Automations) and an "Upgrade" card should show.
**Limits:** Plan switching does not happen in place ("Contact us to switch"). There are no Razorpay/AI keys locally, so payment and AI buttons are not live.

### A4. Platform admin
**What it is:** The panel of the person who runs the product (operator).
**Where to find it:** Sidebar → **Platform admin** (`/admin`), only for the super admin.
**How it works:** MRR/orgs/users/sync stats; org search; creating a customer account (set-password email); giving a plan (free or paid access), extending/expiring a trial; giving AI tokens; sync failures; Important links (copy signin/signup/OAuth redirect URLs); **API keys & integrations** (keys of every platform, AI, Razorpay, Email, Slack: encrypted, override `.env`, apply without a restart, Test button); **Plans & pricing** editor.
**Setup needed:** Your verified email in `SUPER_ADMIN_EMAILS`.
**How to test:** Login with the admin email → `/admin` → extend the trial of one org → in that org, see that the banner changed.
**Limits:** Keys are saved here, but the real platform approval (App Review etc.) has to be done outside.

### A5. Branding, Developer API keys
**What it is:** White-label (logo, colour, name, footer) on PDFs/emails/share pages; a read-only Public REST API (`/api/v1`) for BI tools.
**Where to find it:** Settings → Branding; Settings → API keys; docs `/docs/api`.
**How it works:** Logo PNG/JPG up to 2MB (the client portal G4 also takes this logo/colour). The API key is saved hashed, the secret is shown only once; 120 requests/min. The same key is used by Looker Studio (H5) and Zapier / Make (H6).
**Setup needed:** Agency plan (`white_label`, `public_api`).
**How to test:** Change the colour in Branding → download a report PDF and check. Create an API key → `curl -H "Authorization: Bearer <key>" http://localhost:4210/api/v1/workspaces`.
**Limits:** The Public API currently ignores the `adAccountId`/`search` filters.

---

## B. Ad platforms and campaigns

### B1. Ad platform connections (catalog)
**What it is:** Connect ad accounts to see and run them in one place.
**Where to find it:** Sidebar → **Integrations** → "Ad platforms" and "Ad accounts".
**Platforms shown in the app (catalog):**

| Platform | How to connect | Note |
|---|---|---|
| Meta Ads (Facebook, Instagram, Messenger, Audience Network) | OAuth | Leads sync, billing, spend cap, CAPI, audiences |
| Google Ads (Search, Display, YouTube, Shopping, PMax) | OAuth | Developer token no longer needed |
| LinkedIn Ads | OAuth | No create for Message ads |
| Microsoft Ads | OAuth | |
| Snapchat Ads | OAuth | |
| Pinterest Ads | OAuth | reconnect for `pins:write`, `boards:write`; API v5, Standard access |
| Amazon Ads | OAuth | No metrics sync (spend will show 0) |
| X Ads | OAuth 1.0a | Ads API v12, needs an approved access form |
| Reddit Ads | OAuth | Sync, metrics, pause, budget (CBO only); no builder (B10) |
| Quora Ads | OAuth | **Read-only** (sync + metrics); pause/budget in Quora Ads Manager (B10) |
| Apple Ads | API keys (Client ID, Team ID, Key ID, Private key) | |
| Spotify Ads | OAuth | No metrics sync |
| Criteo | API keys | No metrics sync |
| Taboola | API keys | |
| Outbrain | API token | |
| The Trade Desk | API token + Partner ID | No metrics sync |
| Yahoo DSP | OAuth | No metrics sync |
| Shopify | Store domain + OAuth | No ad serving; marketing event/UTM + orders/refunds sync → LTV (B9) |

In the code but **hidden** in the app: TikTok (connector ready), Swiggy, Zepto, Naukri (no public API, "coming soon").

**How it works:** Connect → platform login → callback → tokens saved encrypted → accounts list → assign to a workspace → sync. On disconnect, that connection's data (accounts, campaigns, metrics, leads) is deleted. If a token expires, status EXPIRED + alert + Reconnect.
**Setup needed:** A developer app for each platform + redirect `https://<domain>/api/oauth/<platform>/callback`, keys in Admin → API keys. An org can also give its own platform credentials (per-customer credentials).
**How to test:** Integrations → **Load sample data** → sample accounts appear in Ad accounts → assign one account to another workspace.
**Limits:** Apart from Meta, no platform has been checked end to end with a real account. Metrics for Amazon, Spotify, Criteo, Yahoo, Trade Desk come in empty. Disconnect does not revoke access on the platform.

### B2. Sync
**What it is:** Bringing accounts, campaigns, ad groups, ads, daily metrics, leads and billing from the platforms.
**Where to find it:** Integrations → **Sync now**, status and last error on each connection.
**How it works:** The worker syncs everything every `SYNC_INTERVAL_MINUTES` (default 180); connections with running campaigns every 30 min (`SYNC_ACTIVE_INTERVAL_MINUTES`). `INITIAL_SYNC_DAYS` the first time, then the last 7 days. Currency is converted to the workspace currency with ECB rates (every 6 hours). Errors in plain language, with a Reconnect button. A stuck "Queued" also gets queued again with Sync now.
**Setup needed:** Redis + the worker must be running.
**How to test:** Sync now on a sample connection → status Queued → Synced.
**Limits:** If the sync gap is longer than 7 days, data for the older days is not filled in.

### B3. Overview dashboard
**What it is:** A summary of the workspace: KPIs, trend chart, platform split, top campaigns.
**Where to find it:** Sidebar → **Overview**.
**How it works:** "What to do today" list (delivery issue, spend without conversions, loss, broken connection, pending suggestions + one-click pause); Profit card (enter the margin in Settings → General → profit after ads, break-even ROAS); AI insights (uses tokens); Get-started cards and setup checklist.
**Setup needed:** An AI key for AI.
**How to test:** Change the date range, the KPIs should change; enter the profit margin in Settings → General and look at the Profit card.
**Limits:** AI insights can add up mixed currencies.

### B4. Campaigns
**What it is:** Campaigns of all platforms in one table.
**Where to find it:** Sidebar → **Campaigns** → open a campaign (detail, ad groups, ads, "How it looks", Activity).
**How it works:** Filters/search/totals; Pause/Activate and changing the daily budget are pushed to the platform, then the DB and audit log; bulk pause/activate; AI campaign analysis; ad media view/download.
**Setup needed:** `campaigns:edit` permission.
**How to test:** Pause a sample campaign → the status changes → entry in the Activity log → set it back to Active.
**Limits:** On sample data everything is simulated.

### B5. Ad formats and campaign builder (with AI fill)
**What it is:** Each platform's own native creation flow (Campaign → Ad set/Ad group → Ad), with a live preview.
**Where to find it:** Sidebar → **Ad formats** (gallery, opens each platform's form); Campaigns → **Create campaign** (`/campaigns/new`).
**How it works:** Platform → ad account → objective/type → form. Autosaved drafts, validation against platform limits, Review screen with "Fix" links, Publish → created on the platform. If the draft has been sent to the client for approval, there is a **Client approval** card on Review; without the client approving the exact version, publish gives 409, Owner/Admin can override with a reason (J4). Meta: catalog product set ads, existing Page post ads. Google: audience segments and PMax audience signals. AI: filling the whole ad from a brief (AI fill), field suggestions, keywords, audience ideas, pre-launch review.
**Setup needed:** `campaigns:edit`; AI key + tokens for AI. Specs `packages/shared/src/builder/specs/*`.
**How to test:** Ad formats → Meta → choose a format → fill the form → watch the preview change → Review → Publish on a sample account (simulated).
**Limits:** Google Video campaigns cannot be created through the API (use YouTube Demand Gen). A new custom audience cannot be created from the builder, you can only attach an existing one (for audiences see E5). If the local save fails after publish, a retry can create a duplicate.

### B6. Creatives
**What it is:** Image/video library.
**Where to find it:** Sidebar → **Creatives**.
**How it works:** Drag-and-drop upload, format badges (1:1, 4:5, 9:16), local disk or S3; video signature check. **Tired ads** card at the top of the page (B8); AI-made images are saved right here with the tags `ai-generated`, `variant`; images from the client onboarding brand kit (J1) with the tag `brand-kit`.
**Setup needed:** S3 vars in production (otherwise `.data/.../uploads`).
**How to test:** Upload an image → look at the badge → pick it in the builder.
**Limits:** No UI for rename/tags.

### B7. Spend & billing (spend control)
**What it is:** The month's spend, budget alerts and the platform's spending limit.
**Where to find it:** Sidebar → **Spend & billing**.
**How it works:** Month-to-date spend per account/platform, projection; monthly budget (the worker checks every 15 min → alert, optional "pause at limit"); platform spending limit (Meta spend cap, Google account budget); billing status (Meta, Google, Microsoft) + link to the platform billing page.
**Setup needed:** `campaigns:edit` / `integrations:manage`.
**How to test:** Set a small monthly budget, "pause at limit" on → see the alert/pause after 15 min (sample).
**Limits:** Spend cap not verified on a real account.

### B8. Tired ads (creative fatigue) and AI variants
**What it is:** Looks at each ad's daily data and tells you that the ad has become "tired" (people are clicking less): since when and why. Then AI writes 3–5 new headlines / primary texts / descriptions (and an image idea), which you can open in the builder as a draft.
**Where to find it:** **Tired ads** card at the top of the **Creatives** page; campaign detail page (only that campaign's ads); alert type **creative.fatigue** (Settings → Notifications → "Tired ads (creative fatigue)").
**How it works:**
- **Detection (ACTIVE ads, last 45 days):** only days with impressions; at least 7 active days, last active day within 3 days. Baseline = the ad's **first 3 days**, recent = **last 3 days**; 1000+ impressions in both, 10+ clicks in the baseline.
- Tired = CTR ≤ 70% of baseline **and** some signal: CPC +20%, cost per result +25%, or frequency +25% (where reach is available: `reach` is now synced from Meta). If CTR is half or less, that alone is enough.
- **Since:** going backwards, the first day from which CTR has been below the line (one good day in between is allowed, two good days in a row break the streak). **Reason** such as "CTR down 40% against its first 3 days (2.00% → 1.20%), cost per click up 67%, frequency up from 1.1 to 2.2."
- Worker `fatigue-tick` every 6 hours (locked orgs skipped); refresh on opening the page at most every 10 min. If the ad recovers, the row closes (clearedAt); if it gets tired again, a new alert. The alert comes only once per tired stretch, to Owner/Admin/Manager.
- **Variants:** AI gets the old copy + landing page title (from the tracked site's events, otherwise a page fetch of the tracked domain only); never lead data. Builder spec limits (Google headline 30 / description 90, Meta 255 / 1024); long text is cut at a word boundary, duplicates removed. Language English / Hindi (the Hinglish option is gone; an old "Hinglish" value reads as English), optional direction. Feature key `creatives.variants`.
- **Variant image (optional):** under each "Image idea" there is **Copy prompt**, **Upload your image** (into the library), and only if image generation is on, **Generate image** (`POST /creatives/fatigue/:adId/variants/image`, `ai_assistant` + `campaigns:edit`; audit `creative.ai_image`; tokens feature key `creatives.variantImage`, default 10,000/image, `AI_IMAGE_TOKENS`). The image goes into the draft's media field (`imageCreativeId`, only an image of this workspace, otherwise 422).
- **Image switch:** `AI_IMAGE_MODEL` (env or Admin → API keys → AI → "Image model (optional)"); empty = off (default), no paid call. The same `AI_API_KEY`. Only **GEMINI** (Interactions API, model such as `gemini-3.1-flash-image`) and **OPENAI** (`/v1/images/generations`, such as `gpt-image-2.5-flare`). On ANTHROPIC / OPENAI_COMPATIBLE only Copy prompt + Upload; if off, the API gives 503 `AI_IMAGES_OFF`.
- **Creative insights guidance (phase 8):** the prompt includes high/medium confidence winners/losers from the advertiser's own tagged ads (max 6, B11); `guidance` in the response. If there is no data, nothing is added, variants are not stopped.
- **Builder draft:** a new `CampaignDraft` of the chosen variants: on platforms like Meta each variant is a separate ad; on Google/Microsoft search (responsive) all headlines go in one ad. Account, objective, final URL from the old ad. **Never auto-published.**
**Setup needed:** AD-level daily data (sync). Variants: AI key + `ai_assistant` + `campaigns:edit`; draft: `campaign_builder`. Image: `AI_PROVIDER=GEMINI`/`OPENAI` + `AI_IMAGE_MODEL` (paid).
**How to test:** The dropped ad in the demo data (or 10–12 days of AD data where CTR falls on the last day) → Creatives → Tired ads → **Make new variants** → 4, English → Write variants → choose 2 → **Upload your image** on one variant → **Open in builder as draft** → text and image in the draft. Tests: `test/integration/creative-fatigue.int.test.ts`, `packages/core/src/creative-fatigue.test.ts`, `packages/core/src/ai-images.test.ts`.
**Limits:** Frequency only where reach is available (Meta for now). Image generation only with a Gemini/OpenAI key + `AI_IMAGE_MODEL`; in other setups copy the prompt and upload your own image. No variants on platforms whose builder ad has no text fields (such as Shopify, Apple, Spotify).

### B9. Shopify LTV and true ROAS
**What it is:** Shopify orders and refunds come into the app, and each order is credited to the campaign that brought the customer. For each campaign/platform: **first-order ROAS** and **30 / 90 / 180 day LTV ROAS**, repeat rate, cost per customer, and a cohort table. Refunds are always subtracted.
**Where to find it:** Sidebar → Analyze → **LTV & true ROAS** (`/w/<id>/ltv`, `data:view`): headline numbers; **Return on ad spend over time** (Campaigns / Platforms / Channels; `*` = the ratio is still growing); **Cohorts** (month of first order × month 0…+5, per-customer net revenue, repeat %); **Stores** card (sync status, **Sync now**, "Send purchases to Meta and Google", **Discount codes**: all three `integrations:manage`). If there is no store, "Connect Shopify" and **Try a sample store**.
**How it works:**
- **Sync:** Admin GraphQL API 2026-10, `orders(query: "updated_at:>=…")`, 50/page, cursor with 5 min overlap. Worker `shopify-tick` every 30 min; the first big sync over several runs (60 pages/run).
- **Webhooks:** `orders/create`, `orders/updated`, `refunds/create` are registered on the first sync. Address `SHOPIFY_WEBHOOK_URL`, otherwise `<OAUTH_REDIRECT_BASE or WEB_URL>/api/webhooks/shopify`. HMAC (`X-Shopify-Hmac-Sha256`, app secret) check, wrong → 401; dedupe by `X-Shopify-Webhook-Id`; failure → 500 (Shopify retries); a late webhook does not overwrite newer data (`updated_at`).
- **Privacy webhooks:** `customers/redact` (remove the email hash + customer link), `shop/redact` (delete all of the store's orders), `customers/data_request` (we keep only the email hash).
- **Attribution (strongest first):** (1) campaign id/name from the landing's `utm_id`/`utm_campaign`; (2) click id (gclid/gbraid/wbraid, fbclid, msclkid, ttclid, li_fat_id, rdt_cid, twclid, epik, ScCid, qclid): the platform is certain, the campaign only when the tracked site saw the same click id with a campaign tag; (3) a **discount code** linked to a campaign; (4) the order's email hash found on the tracked site → that visitor's last paid visit within 30 days; (5) only paid tags → platform only. The rest is organic / social / email / referral / direct. Data from Shopify `customerJourneySummary`, in webhooks from `landing_site` / `referring_site`.
- **First order:** each customer's very first real order (not test/cancelled); if an earlier one arrives later, it is recalculated. Those whose first order is in the range = new customers; their 30/90/180 day orders (net of refunds, with FX) = LTV; spend from `MetricDaily`. Math `packages/shared/src/shopify-ltv.ts`.
- **Purchase conversions (optional, default off):** each paid order is sent to Meta and Google as a **Purchase** (with value), through the same outbox as lead stages. Event id = Shopify order id (if the pixel also sends the order id, Meta counts it only once). Google needs a gclid; on a refund, a restatement of the same order id (`adjust_order_id`); an event already sent to Meta cannot be changed. Only orders within 7 days.
- **Offline sales (phase 8):** store / POS sales from E6 are also added to orders and cohorts (the customer key is hashed email or phone, first sale `isFirstSale`); Shopify customers and offline customers are treated as separate.
- **Sample store:** DEMO connection (`ashniva-retail.myshopify.com`), ~210 days of orders (UTM, repeat customers, discount code, refunds); removed with "Remove sample data".
**Setup needed:** `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` (secret = webhook HMAC key); optional `SHOPIFY_WEBHOOK_URL` (public HTTPS; on localhost webhooks are not registered, only the 30-min sync, "webhooks off" on the card). Scopes are now `write_marketing_events,read_orders,read_customers`: **old stores must reconnect** (red message on the card). `read_orders` gives only 60 days; older data = `read_all_orders` approval in the Partner dashboard; for email, "protected customer data" (Level 1/2) approval. The worker must be running.
**How to test:** Integrations → Load sample data → **LTV & true ROAS** → **Try a sample store** → range "Last 180 days" or longer → Campaigns/Platforms/Channels toggle, cohort table. Stores → Discount codes → link `FESTIVE15` to a campaign → untagged orders go to that campaign. Tests: `test/integration/shopify-ltv.int.test.ts`, `packages/connectors/test/unit/shopify-orders.test.ts`.
**Limits:**
- Spend and acquisition use the same range; for a 180-day ROAS you need a range at least 180 days old, otherwise `*`.
- In a multi-store workspace, one person on two stores is two different customers.
- Order value is Shopify `totalPriceSet` (shop currency, with tax + shipping); margin/COGS is not subtracted.
- Not tested on a real Shopify store (GraphQL and webhooks are MSW mocks).

### B10. Reddit Ads and Quora Ads
**What it is:** Connect **Reddit Ads** and **Quora Ads** in Integrations and sync campaigns, ad groups, ads and daily metrics. (Pinterest API v5 and X Ads API v12 were already complete: OAuth, sync, metrics, pause, budget, builder; nothing changed.)
**Where to find it:** Integrations platform list (Reddit red "R", Quora "Q"); Social group of Leads/Formats; Campaigns table.
**How it works:**
- **Reddit (Ads API v3):** OAuth `duration=permanent`, scopes `adsread,adsedit`; the old refresh token stays on refresh. Accounts `/me/businesses` → `/businesses/{id}/ad_accounts`; campaigns / ad_groups / ads (`next_url` paging, ads-api host only). Metrics `POST /ad_accounts/{id}/reports` (CAMPAIGN/AD_GROUP/AD + DATE, chunks of 31 days). Units: SPEND micro ÷ 1,000,000; CONVERSION_PURCHASE_TOTAL_VALUE cents ÷ 100. **Pause/resume** `PATCH /campaigns/{id}` (`configured_status`). **Budget** only on a CBO campaign (`goal_value` micros), otherwise the error "This Reddit campaign keeps its budget on each ad group (campaign budget optimization is off). Change the ad group budgets in Reddit Ads Manager."
- **Quora (Ads Reporting API v0, beta):** **read-only** only. OAuth scope `ads_read`; the refresh token does not rotate. Accounts `GET /accounts/` + currency; time zone always Pacific. Structure `level=CAMPAIGN|AD_SET|AD`; metrics from the TOTAL report of each level for each day (30 days = 90 requests; limit 2000 req/hour per client per account). Money is 1/10,000 of the local currency → ÷ 10,000. The sum of the `conversions` map. **Pause and budget = 422** "Quora's Ads API is read-only: pause, resume and budgets are changed in Quora Ads Manager."
- Sample accounts for both (demo-reddit-3010, demo-quora-3011) and builder specs (the campaign is created in the platform's Ads Manager).
**Setup needed:** `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` (reddit.com/prefs/apps "web app", redirect `<web>/api/oauth/reddit/callback`; Reddit Ads API access form approval). `QUORA_CLIENT_ID`, `QUORA_CLIENT_SECRET` (redirect `<web>/api/oauth/quora/callback`; the reporting API is **partner-only**, get access from a Quora account manager). Keys can also come from Admin → API keys.
**How to test:** Integrations → Load sample data → Reddit and Quora in Campaigns → Pause on a Reddit campaign (works), Pause on Quora → error. Tests: `packages/connectors/test/unit/reddit.test.ts`, `quora.test.ts`, `test/integration/new-platforms.int.test.ts`.
**Limits:**
- Confirmed from official docs (Dec 2026): Reddit OpenAPI (`https://ads-api.reddit.com/api/v3/openapi.json`) and guides: endpoints, fields, paging, scopes, units. Quora official OpenAPI (Redoc): endpoints, fields, 1/10,000 unit, PST, `conversions` map, read-only. (Old Apiary docs 403, `/ads/api_docs` 404.)
- Assumed, to be checked on a real account: the max date range of the Reddit report is not documented (31 day chunks; history 24 months); a system user's `/me` has no `reddit_username` (fallback name). The trailing slash of Quora `/accounts/` was seen only from an unauthenticated probe; no exact sample of the parent `campaignId`/`adSetId` in AD_SET/AD rows; not known whether new campaigns without delivery show up in the ALL_TIME report. Neither has been tested on a real account.
- Reddit v3 until the end of Q3 2027 (then 410 Gone); plan the v4 migration.
- Quora: no conversion value or video views; no sync of campaign dates; only the default (Generic) conversion type.
- No campaign publish from the builder on either.

### B11. Creative analytics (AI tags + "What works")
**What it is:** AI tags each ad creative (thumbnail / video poster + headline + text) from a fixed list (taxonomy): hook, offer (discount / free / EMI / BOGO / free delivery / cashback / limited time / free consultation / none), format, people/face, product shown or not, dominant colors, how much text on the image, CTA, language (English / Hindi / Hinglish / regional), tone, UGC vs studio vs graphic. Then the performance of each tag: spend-weighted CTR, cost per result (CPA), ROAS and the hook rate of Meta video, with confidence. This "what works" goes to both AI variants (B8) and the copilot (D7).
**Where to find it:** Sidebar → Analyze → **Creative insights** (tabs **What works**, **Ads & tags**, **Competitors**: B12). Copilot tool `creative_insights`.
**How it works:**
- **Taxonomy** `packages/shared/src/creative-tags.ts`, version `CREATIVE_TAXONOMY_VERSION` (currently 1). If the version goes up, the worker makes the old **AI** tags again; **manual** tags stay (a value not in the new list is removed when read).
- **Tagging (worker):** **Tag ads** (`POST /creative-insights/tag`, `campaigns:edit` + plan `ai_assistant`) queues the ads with spend in the last 180 days (and competitor ads) → job `creative-tags`, batches of 40. **Tag new ads automatically** (`PUT /creative-insights/settings`, default off) → `creative-tags-tick` every 6 hours for new/changed ads; a workspace with PENDING ads is also in the tick.
- **AI input:** thumbnail (from our own storage, or a https public host: private IP / redirect / bigger than 4 MB / non-image refused) + headline + text + platform/objective. Email/phone-like text is masked before the prompt. The model can only give allowed values (zod enum); wrong values are removed in code.
- **Tokens:** `meteredAiCall`: feature key `creatives.tags` (~1,500), for competitors `competitors.tags` (~800). If tokens run low → the run stops, ads stay PENDING, nothing is charged.
- **Cache (creative hash):** SHA-256 of what the AI saw (image bytes + copy); the same creative in the same org (duplicate ad, Meta's re-signed thumbnail URL) → tags are copied (`source: CACHE`, 0 tokens). The query string of the thumbnail URL is ignored, so there is no new AI call on every sync.
- **Manual edit:** **Ads & tags** → **Edit tags** (`PATCH /creative-insights/ads/:adId/tags`, audit `creative.tags_edited` before/after). It stays until the ad's picture/copy changes; "retag" does not touch it either.
- **Analysis** (`GET /creative-insights?from&to&minSpend&platform`, `data:view`): default 90 days, AD-level daily data, workspace currency (ECB). Each tag's group vs the other tagged ads:
  - CTR spend-weighted (Σ spend×CTR ÷ Σ spend); CPA = spend ÷ results; ROAS = value ÷ spend; hook rate = Meta 3-second video plays ÷ impressions (Meta video ads only).
  - **Confidence:** seeded **bootstrap** (400 resamples, ad = unit) → 90% interval + P(better than rest). ≥95% "Very likely", ≥80% "Likely", otherwise "Unclear".
  - **Minimum:** 3+ ads on each side and the tag's spend ≥ `minSpend` (default 3% of tagged spend), otherwise "Not enough data".
  - Verdict metric: 10+ results in tagged ads → CPA, otherwise CTR; if there is value, ROAS insights too. Insights such as "Ads with offer “Discount”: 38% lower cost per result than your other tagged ads (5 ads, 97% sure)": max 6 winners, 4 losers.
- **Compare:** `GET /creative-insights/compare?a=offer:discount&b=offer:free` (if there is no b, then "all other tagged ads").
- **Feed into B8:** in the **Make new variants** prompt, "What this advertiser's own tagged ads show": only high/medium confidence winners/losers (max 6); `guidance` in the response. If there is no data, nothing is added, variants are not stopped.
- **Copilot:** `creative_insights` (`data:view`): tag stats, insights, `compareA`/`compareB`.
- **Audit:** `creative.tags_requested`, `creative.auto_tag_updated`, `creative.tags_edited`.
**Setup needed:** Migration `20270115100000_creative_insights_competitors`. Worker. AI key (a model that reads images: Gemini / OpenAI / Anthropic all accept images) + AI assistant in the plan + tokens. AD-level metrics sync. No new env vars.
**How to test:**
1. A workspace with demo / sample data (AD-level data) → **Creative insights** → **Tag ads** (worker running) → after a few minutes, chips in **Ads & tags**.
2. **Edit tags** → change the offer → Save → `creative.tags_edited` in Activity.
3. **What works** → table, "Very likely" badges, **Compare two tags**.
4. Creatives → Tired ads → **Make new variants** → (if there is enough data) guidance in the prompt.
5. **Ask AI** → "Which offer gives the cheapest result?" → `creative_insights` tool.
- Tests: `test/integration/creative-insights.int.test.ts` (AI, thumbnails, Ad Library stub), `packages/core/src/creative-stats.test.ts`, `packages/shared/src/creative-tags.test.ts`.
**Limits:**
- **No hold rate:** Meta sync brings only 3-second video plays (`video_view`), not ThruPlays; so only hook rate, only on Meta video ads (the meaning of "video views" differs on other platforms).
- AI sees only the thumbnail/poster of a video, not the whole video; the first card of a carousel.
- Ads with "Can't tell" (unknown) are not in the analysis of that dimension.
- Bootstrap treats ads as independent; on similar ads of one campaign the confidence can look a bit higher. Correlation ≠ causation: confirm winners with an A/B test (F13).
- The range's spend uses the per-day FX rate; the spend sorting of the tagged ads list uses the rate of the last day of the range (rough).
- The UI has not been checked by using it in a browser (typecheck/lint + API tests).

### B12. Competitor ads (Meta Ad Library)
**What it is:** Track competitors (manually or from the J1 onboarding list). In **EU countries**, their Meta ads come from the Ad Library API: text, start/stop date, platforms, running or stopped, EU reach; new ads are detected, a **competitor digest** alert on Monday, and tags from the B11 taxonomy on the ads (from text only). Outside the EU (India, UK, US…) a **link** to the public Ad Library for each competitor: never any scraping.
**Where to find it:** **Creative insights** → **Competitors** tab. Alert type `creative.competitor_digest` (group "Tired ads (creative fatigue)" = prefix `creative.`). Copilot tool `competitor_ads`.
**How it works:**
- **EU-only (official docs):** `ads_archive` has `ad_reached_countries` and `ad_type`; according to the docs, ads that did not reach the EU come only if they are about social issues / elections / politics. So the API is called only for those of the competitor's countries that are in the **EU** (27, `EU_COUNTRIES`); for the rest an "Ad Library" link (`facebook.com/ads/library/?country=IN&view_all_page_id=…` or `q=name`).
- **Fields:** `id, ad_creation_time, ad_creative_bodies, ad_creative_link_titles/descriptions/captions, ad_delivery_start_time, ad_delivery_stop_time, languages, page_id, page_name, publisher_platforms`, `eu_total_reach` (EU only). Spend/impressions/demographics exist only for political/issue ads: we do not ask for them. **The API gives no image/video URL**: only `ad_snapshot_url` (with the access token), so it is neither stored nor shown; each ad's link is `facebook.com/ads/library/?id=<id>`.
- **Search:** Page ID (max 10; a number or from a Page/Ad Library link) → `search_page_ids`; otherwise `search_terms` = keywords/name (max 100 chars) and only those ads whose Page name matches the competitor name. `ad_active_status=ALL`, last 90 days (`ad_delivery_date_min`), 3 pages × 100.
- **Token:** the workspace's connected Meta login (LIVE first). If Meta refuses (permission / identity) → an error on the competitor + **setup steps** card. Sample (DEMO) login → sample ads (one new each week), no calls.
- **New ads:** the first check = baseline (old ones are not "new"); later, an ad seen for the first time = new (7 day badge). Running = stop time empty or in the future.
- **Worker:** `competitors-tick` every 2 hours (each competitor about once a day, max 60/run, locked org skipped). `competitors-digest` Monday 03:30 UTC (09:00 IST): one alert to each workspace "N new competitor ads this week" (Owner/Admin/Manager, Slack/webhook too), then the ads are "digested". **Check now** (once every 10 min per workspace).
- **Tags:** competitor ads too through `Tag ads` / auto-tag: text only, visual dimensions "Can't tell", colors empty; feature key `competitors.tags`. Manual edit `PATCH /competitors/ads/:id/tags`. On the tab, "What competitors lean on" (most common tags).
- **J1 import:** onboarding competitors that are not tracked → "Track them" (`POST /competitors/import-onboarding`); country from the client's business profile, otherwise IN.
- **Permissions:** view `data:view`; add/edit/delete/check/tag edit `campaigns:edit`. Max 25 per workspace, unique name.
- **Audit:** `competitor.created`, `competitor.updated`, `competitor.deleted`, `competitor.ad_tags_edited`.
**Setup needed:** The B11 migration. Worker. A Meta login in the workspace; that person must confirm identity at facebook.com/ID + open facebook.com/ads/library/api once. No new env vars (`META_API_VERSION`, default v26.0).
**How to test:**
1. A workspace with the sample Meta login → Competitors → **Add competitor** ("Rival Home", countries `DE, IN`) → **Check now** → 4 sample ads, "Ad Library" link for IN.
2. If competitors are filled in onboarding → "Track them".
3. **Tag ads** → competitor chips; "What competitors lean on".
4. Run the job `competitors-digest` manually (or next week's new sample ad) → "new competitor ads" in the bell.
- Tests: `test/integration/creative-insights.int.test.ts` (Ad Library stub), `packages/connectors/test/unit/ad-library.test.ts` (query params, paging, token never in error/data), `packages/shared/src/creative-tags.test.ts`.
**Limits:**
- **Commercial ads of India/UK/US do not come from the API: link only (EU-only).** UK: the docs have UK targeting fields, but the note on `ads_archive` says only EU, so the UK is link-only (**assumed**).
- No creative (image/video) from the API: tags only from text; Ad Library link for the picture.
- Not tested with a real Meta account (fetch mock). The Ad Library API access steps (identity confirmation, app permission) are **assumed**: `facebook.com/ads/library/api` gives 403 to automation; identity error subcodes (2332xxx) **assumed**; codes 10 / 200-299 / 190 are standard Graph codes.
- Keyword search can return other advertisers' ads (Page name filter): giving a Page ID is better.
- The public Ad Library URL params (`active_status`, `ad_type`, `country`, `view_all_page_id`, `q`, `search_type`) are not documented (taken from website URLs, **assumed**).
- No per-ad `ad_active_status` field; running/stopped comes from the stop time.
- **Docs (10 Dec 2026):** confirmed: [ads_archive](https://developers.facebook.com/docs/graph-api/reference/ads_archive/) (params, EU-only note), [ArchivedAd](https://developers.facebook.com/docs/graph-api/reference/archived-ad/) (fields, no media URL); assumed: [Ad Library API access](https://www.facebook.com/ads/library/api/).

---

## C. Leads

### C1. Leads inbox, status, value, follow-up, CSV export
**What it is:** Leads from every source in one place, with a follow-up workflow.
**Where to find it:** Sidebar → **Leads** → platform cards (Meta, CRM & website, and those that have leads) → list → lead panel.
**How it works:** Status: NEW → CONTACTED → QUALIFIED → WON / LOST; notes; lead value (money); breakdowns (source, hour, day, campaign, cost per lead); filters. Changing status/value updates conversions (E1–E3) and audiences (E5). The lead panel has journey, intent score and recordings (from site analytics). The CSV export has a Value column.
- In phase 6, on the list: **score pill** (score · predicted value, C9), **Suspicious/Spam** badge and **Quality** filter (spam hidden by default, "Show spam", C6), **Owner** filter (member or "Nobody yet", C5). In the lead panel: **Follow-up** box (owner, first contact, instant reply, quality override), **Predicted value** section, **Open chat** (WhatsApp, C7), and from phase 7 the **Calls** list (summary of each call, AI score, detail: C10).
- New sources are here too: landing page forms (I1), abandoned forms (I3, kept separate), CTWA chats (C7), CRM sync (C8), Zapier / Make (H6), phone calls (source "Phone call", C10).
**Setup needed:** `leads:manage` (status/notes), `leads:export` (CSV): Owner/Admin/Manager.
**How to test:** Open a sample lead → mark it Qualified → enter a value → see the event on the Conversions page → export the CSV.
**Limits:** Real lead sync only from Meta (Instant Forms); other platforms "coming soon" (C4 webhook for Google). When an account is given to another workspace, the old leads stay in the old workspace.

### C2. Lead ROI
**What it is:** Which campaigns are bringing good leads: cost per good lead, revenue, true ROAS, profit.
**Where to find it:** Leads page → "Which campaigns bring leads worth following up" (Lead ROI) card; it works with the platform filter of the leads page.
**How it works:** Combines spend + lead status + lead value. If there are calls, **Calls by campaign** below the card (calls of the same platform: spend, calls, answered, qualified, cost per qualified call: C10).
**Setup needed:** `data:view`; fill in the value on leads.
**How to test:** Mark two leads Won and enter a value → revenue/ROAS in the ROI card changes.
**Limits:** If there is no value, revenue is empty.

### C3. Lead intake: CRM/website webhook and API key
**What it is:** A CRM or website can send its leads directly into the workspace.
**Where to find it:** Integrations → **CRM & website leads**; leads in Leads → "CRM & website".
**How it works:** Each connection has its own key (shown once). `POST /api/inbound/leads` (JSON or form, single or batch up to 100), key in the `Authorization` or `X-Api-Key` header. Sending again updates the lead; if the Meta lead already exists, no copy is created. Request history is shown. Max 20 connections. The app's own internal sources, **"Landing page"** (I1) and **"Zapier / Make (Developer API)"** (H6), do not show in this list, cannot be rotated/removed from here and **are not counted in the limit of 20** (`INTERNAL_LEAD_SOURCE_KINDS`); leads still come from them even when there are 20 CRM sources. After every intake, the spam check (C6) and routing (C5) run.
**Setup needed:** `integrations:manage`; Agency/Trial (`public_api`).
**How to test:** Create a connection → run the example request given on the card in the terminal on `http://localhost:4210/api/inbound/leads` → the lead shows in History and Leads.
**Limits:** -

### C4. Google Ads lead form webhook
**What it is:** Leads from the Google Ads lead form extension directly into the app.
**Where to find it:** Integrations → **Google Ads lead forms**.
**How it works:** You get a URL (`/api/inbound/leads/google/<token>`) + key; paste them in "Webhook integration" in Google Ads. The key is checked, the gclid is saved on the lead (used later for offline conversion). Google always gets a 200 reply.
**Setup needed:** A lead form in the Google Ads account.
**How to test:** Send sample JSON with the key using curl → the lead shows.
**Limits:** No test lead has been sent from real Google Ads.

### C5. Speed to lead: routing, instant reply, SLA
**What it is:** As soon as a new lead comes, assign it to the right person, reply to the lead at once on WhatsApp/email, and if it is not contacted in time, an alert and then escalation to the manager. "How quickly it was contacted" for each member and campaign.
**Where to find it:** Leads → **Routing and speed to lead** (`/w/<id>/leads/routing`: settings, rules, members, WhatsApp numbers); platform list → **Speed to lead** card (median, % within SLA, by member, by campaign, longest wait); lead panel → **Follow-up** (Owner, "Run the routing rules", First contact, state of the instant reply, **Mark contacted**); Owner filter in the list.
**How it works:**
- On every intake: Meta sync, CRM/website webhook (C3), landing page forms (I1), Google lead form (C4), call tracking (call from a new number, C10; `lead_sla.missed_call` on a missed call). Only **fresh** (within 24 hours) and non-spam leads.
- **Rules:** top to bottom, the first match picks the owner, **round-robin** among its members. Conditions: platform, campaign, source, region (city/state/country/pincode answers, **or the phone's country**: "India", "IN", "+91"; a number without a code takes the code of the workspace time zone), form, or any form answer; "is"/"contains"; all must match. No condition = catch-all. Max 30 rules.
- **Members** (Owner, Admin, Managers of the workspace): Away, **cap** (skip after this many New/Contacted), **working hours** (workspace timezone, night shift too). On-shift members first, if none then the other free members. The owner gets a `lead_sla.assigned` notification (`?lead=` link).
- **Instant reply:** WhatsApp approved template (name + language, optional `{{1}}` = first name) and/or email (`{{name}}`). Once per lead; not if WhatsApp on the form is "No", and with "Only with a yes" on, only to those who said "Yes". The error shows on the lead. An instant reply does not count as first contact. Number: the routing rule's number → the campaign's number ("Number per campaign", with 2+ numbers) → default. Phone is checked with libphonenumber.
- **SLA:** steps (default 5, 15, 60 min). First miss → `lead_sla.missed` to the owner; the next (or if there is no owner) → the "Escalate to" people, otherwise `lead_sla.escalated` to Owner/Admin/Managers (email too). Worker `lead-sla-tick` every minute, each step once.
- **First contact:** status moved past NEW (in the app), answered call, WhatsApp reply, stage moved forward from the CRM, or "Mark contacted": only the first one is saved. **Metrics:** median minutes (arrival → first contact), % within first step; a lead still waiting is "missed".
**Setup needed:** `leads:manage` (settings, rules, assign), `data:view` to view. For WhatsApp reply, connect a number (C7); for email, a mailer (if none, only logged). Worker. If you also want it on the Slack/WhatsApp channel, Settings → Notifications → **Speed to lead** group (opt-in).
**How to test:** Routing → "Assign new leads automatically" on → rule (no condition, 2 members) → 3 leads with the C3 key `POST http://localhost:4210/api/inbound/leads` → Owner alternates + notification. SLA steps `1, 2` → "not contacted in 1 min" in 1-2 min, then escalation. Mark the lead Contacted → median and % in the Speed to lead card.
**Limits:** Old leads (more than 24 hours old, such as from the first sync) get no owner/SLA. Email reply needs mailer config. Routing is only for new leads; for old ones, "Run the routing rules" in the panel.

### C6. Fake / spam lead detection
**What it is:** A **Valid / Suspicious / Spam** label on every incoming lead, with reasons, so that spam does not waste the team's time or spoil the ad platform's learning.
**Where to find it:** Lead list (badge), **Quality** filter ("Valid and suspicious" default, "Spam only", "Everything"), "N spam leads are hidden · Show spam"; lead panel → Follow-up → label, reasons, override.
**How it works:**
- Score 0-100: 25+ Suspicious, 60+ Spam. Checks: wrong/disposable email (mailinator, yopmail…); wrong phone (country range/length from the **libphonenumber-js** "max" metadata; a number without a code uses the calling code of the workspace time zone; if the country is unknown, only 8-15 digits; numbers like 9999999999 / 1234567890 = made up); the same phone/email/IP (hash; IP is not saved) again and again within the "Repeat window" (default 24 hours); gibberish name (asdfgh) and test values; site analytics bot signal (form without a pageview, or submitted within 3 sec); form country different from the workspace. If verified by phone OTP (`verifiedPhoneAt`, I2), the score goes down.
- **Effect of spam:** hidden in the default list, out of **Lead ROI**, **never a conversion** to ad platforms; with "Tell Meta about spam" on, a Lost (`Disqualified`) signal. No routing, SLA or instant reply.
- **Manual override:** choose Valid/Suspicious/Spam: the automatic check does not change it ("Automatic check" to go back). On Spam, queued events are SKIPPED; back on Valid, conversions are queued again. Audit `lead.quality_changed`.
**Setup needed:** Nothing. `leads:manage` for override. Spam signal / repeat window: Routing page → "Routing, SLA and spam".
**How to test:** From the C3 API, `{"name":"asdfgh","email":"x@mailinator.com","phone":"1234567890"}` → not in the list, "1 spam lead is hidden" → Show spam → reasons → mark Valid → back in the list.
**Limits:** The phone check only looks at the range/length of the number, not whether the number is active (OTP, I2, tells that), so some wrong numbers can look valid. The bot signal only works when the lead's email/phone is linked to a site analytics visitor.

### C7. WhatsApp inbox and click-to-WhatsApp (CTWA) ads
**What it is:** WhatsApp Business number chats in the app: talk to the lead, a lead is created automatically for people who came from a CTWA ad (with the right campaign/ad), and CTWA conversions go to Meta.
**Where to find it:** Leads → **WhatsApp inbox** (`/w/<id>/leads/whatsapp`: chats, with search, number filter, unread, ad name, and the thread); lead panel → **Open chat**; numbers: Routing page → **WhatsApp Business numbers** (Add a number, Make default, Edit, New webhook address, Disconnect).
**How it works:**
- **Multiple numbers:** up to 10 per workspace, one **default** (the first connected; if the default is removed, the oldest; if none remain, instant WhatsApp reply stops). A chat stays tied to the number it came on. "Instant reply from" on a routing rule, "Number per campaign" in settings.
- **Connect:** Phone number ID + permanent token + Meta app secret (or an existing WhatsApp alert channel). Checked with Meta, encrypted. **Callback URL** and **Verify token** are shown once → Meta app → WhatsApp → Configuration → Webhook, subscribe to "messages". One Meta app has one callback: webhooks of other numbers go to the right number by `phone_number_id` (unknown numbers skipped).
- **Webhook:** GET verify (`hub.verify_token`); on POST, `X-Hub-Signature-256` HMAC, wrong → 401. A message once (wamid). Status sent → delivered → read (no going back), error on failed.
- **New chat:** if there is a lead with the same phone, it is linked. If it came from an ad referral, a new lead: Meta, source `whatsapp`, form "Click-to-WhatsApp ad", Ad/ad set/campaign match from the ad `source_id`, `ctwa_clid` saved, first message + headline in form answers; then spam + routing + SLA (no instant reply). Unknown number without an ad = chat only.
- **Reply:** free text, **image (JPG/PNG, 5 MB) or document (PDF, Word, Excel, PowerPoint, text; 25 MB)** up to 24 hours after the last incoming message (first upload to `/{phone-number-id}/media`; type checked from the bytes). After 24 hours / the first time = approved template ("From" number). Reply = first contact "WhatsApp reply".
- **Templates:** `GET /{waba-id}/message_templates` (APPROVED), 6 hour cache on the number. The sent template's header/body (`{{1}}…` filled in)/footer in the chat; preview in the form + a box for each `{{n}}`. If the template list is not available (no WABA id / no `whatsapp_business_management`), name + values.
- **Incoming media:** only the metadata of image, document, audio/voice, video, sticker (not the file); location, contacts, list/button reply too. Viewing a file: `GET /api/workspaces/<id>/whatsapp/messages/<messageId>/media` fetches it from Meta at that moment: only `data:view` members, the token never reaches the browser, only Meta hosts, known types, 25 MB, `nosniff` + sandbox CSP, not stored anywhere. Webhook media id 7 days, uploaded ones 30 days; after that "no longer has this file".
- **CTWA conversions:** for a lead with `ctwa_clid`, a Meta event `action_source: "business_messaging"`, `messaging_channel: "whatsapp"`, `ctwa_clid` + that number's `whatsapp_business_account_id` (no phone/email). New → LeadSubmitted, Qualified → QualifiedLead, Won → Purchase (value); not Contacted/Lost. The same outbox (E1), same dataset.
**Setup needed:** Meta app + WhatsApp Business Account + number, system user token `whatsapp_business_messaging` (`whatsapp_business_management` too for template text). Connect `integrations:manage`, reply `leads:manage`, read `data:view`. Callback must be public HTTPS (ngrok/cloudflared locally). For CTWA conversions, Meta destination on in E1.
**How to test:** Connect a number → Callback + Verify token in Meta → send a message from your phone → unread chat in the inbox → reply (ticks) → send an image/PDF; photo/voice/location/contact from the phone → in the inbox. Add a second number → number filter; "Instant reply from" on a rule. Without Meta: send the signed sample of `test/integration/whatsapp-inbox.int.test.ts` (with a referral, signature `sha256=` + HMAC-SHA256(body, app secret)) with curl → lead + LeadSubmitted (business_messaging) on Conversions.
**Limits:** Only image and document can be sent (not audio/video/sticker). An incoming file over 25 MB does not open in the app (view it in WhatsApp). Only template body values (`{{1}}…`) are sent; not media header / button values; named params (`{{name}}`) show as they are. Max 10 numbers per workspace; one number in one workspace only. Not tested on a real WhatsApp account.

### C8. Two-way CRM sync (HubSpot, Zoho, Salesforce, LeadSquared)
**What it is:** New leads go to the CRM automatically (with source, campaign, UTM, click ids, our lead id); **a new lead created directly in the CRM also comes here automatically**; if the stage/deal value changes in the CRM, it comes back and updates the lead's status/value, as if the team had changed it in the app, so conversions and late values also happen on their own. Changes in the app (status, value, owner, note) are written to the CRM too.
**Where to find it:** Integrations → **CRM sync** card (Owner/Admin, `integrations:manage`). For each CRM: Connect, Send new leads / Bring back stages / **Write changes back to CRM** / **Bring in new leads** switches, **Bring in existing leads**, **Sync now**, **Stage mapping**, **Send existing leads**, **Log**, Resume/Reconnect, Disconnect.
**How it works:**
- **Connect:** HubSpot, Zoho, Salesforce through OAuth; LeadSquared with Access key + Secret key + region (checked first, then encrypted). One connection per CRM in a workspace.
- **Push (every 5 min):** leads **after** connect, 25 at a time. First search by email/phone/lead id: found → LINKED, otherwise CREATED; two leads on one record → DUPLICATE. HubSpot: contact + `ashniva_*` properties (created automatically). Zoho: Leads (if `Ashniva_Lead_Id` exists). Salesforce: Lead (`Ashniva_Lead_Id__c`). LeadSquared: `Lead.CreateOrUpdate` (`mx_Ashniva_Lead_Id`).
- **Pull (every 15 min, modified since):** match by link/deal/contact id, our id, email or phone. **Stage mapping** CRM stage → New/Contacted/Qualified/Won/Lost (the deal stage is above the lead stage). **Value field** (HubSpot `amount`, Zoho `Amount`, Salesforce Opportunity `Amount`; in LeadSquared your own, such as `mx_Deal_Value`). Every change runs the same `changeLead`: audit (source = CRM), conversions queue, late value.
- **Bring in (CRM → app, default on):** a lead record in the pull that does not match any of our leads (id, email, phone) and was created in the CRM **after** connect (`createdAt ≥ importSince`, default the connect time) becomes a **new lead** here: name (first + last), email, phone, CRM created time, `source` = CRM name (such as `leadsquared`), form = "LeadSquared", with Company and "<CRM> lead source" in the fields. It shows in Leads → **CRM & website** and gets linked (`imported`) to the CRM record, so its stage/value keeps updating on every pull after that and app changes go to the CRM through write-back. Push does not send it to the CRM again. Skipped: switch off, deal record, created before connect, has our lead id (a lead deleted here does not come back), or name/email/phone all three empty. After that spam check, routing, instant reply (only leads newer than 24 hours) and phone alert: the same as for CRM webhook leads. `IMPORTED` in the Log. Fields: HubSpot `createdate, firstname, lastname, company, hs_analytics_source`; Zoho `Created_Time, First_Name, Last_Name, Company, Lead_Source`; Salesforce `CreatedDate, FirstName, LastName, Company, LeadSource`; LeadSquared `CreatedOn, FirstName, LastName, Company, Source`.
- **Bring in existing leads:** button → "Created in the last N days" (default 30, max 365). `POST /crm/:id/import {days}` moves `importSince` and the pull cursor back that far; the next pulls (every ~5 min, a few pages at a time) bring in the CRM leads of those days. Audit `crm.import_started`. "Bring back stages" must be on.
- **Write-back (default on):** status → mapped CRM stage (no mapping → SKIPPED); HubSpot contact `hs_lead_status` (otherwise `lifecyclestage`), value as deal `amount`, owner `hubspot_owner_id`, note; Zoho Lead/convert and then Deal; Salesforce Lead/convert and then Opportunity, note = completed Task; LeadSquared `Lead.Update` (ProspectStage, value, `OwnerIdEmailAddress`), `CreateNote`. Owner by finding the CRM user from the email (skipped if not found). Written by the worker job `crm-sync`, **after running a pull first**.
- **No echo:** what was written and when is saved (`writtenAt`, `writtenState`); the same stage/value within ±2 min in the next pull = ECHO, ignored. A change that came from a CRM does not go back to that CRM.
- **Conflict (latest wins):** the CRM changed after the app did → we do not write (`write` CONFLICT); the app changed after the CRM did → the CRM's older change is skipped (`lead.crm_conflict`, CONFLICT).
- **Retry:** CRM refused → 1, 5, 15, 60 min, FAILED after 5 times. Down/rate limit/token expired → back to the queue, run fails. No permission → FAILED at once "Reconnect … so Ashniva may write changes back". One sync per connection (lock `syncLockedUntil`), changes in between go in a 30 sec follow-up job.
- **Send existing leads:** dates (default 90 days, max 730), those not in the CRM, batches of 25, ~45 sec/run, cursor saved after each lead; progress bar + **Stop**; Log STARTED…DONE/CANCELLED; audit `crm.backfill_started` / `crm.backfill_cancelled`.
- **Webhooks:** HubSpot (v3 signature), Zoho (token + channel, auto renews in 6 days) → pull at once. LeadSquared optional (header `X-Ashniva-Token`, secret shown once). Salesforce polling only.
- **Errors:** 5 failures in a row → **Paused** + Owner/Admin alert (in-app + email); AUTH → "Reconnect needed"; **Resume**.
- **Plan:** Growth+ (`conversions_api`).
**Setup needed:** `HUBSPOT_CLIENT_ID`/`_SECRET` (public app, redirect `<web>/api/oauth/crm/hubspot/callback`, scopes `crm.objects.contacts.read/write`, `crm.objects.deals.read/write`, `crm.objects.owners.read`, `crm.schemas.contacts.read/write`; webhooks target `<web>/api/inbound/crm/hubspot`; tokens from the new `POST /oauth/2026-03/token` + `/token/introspect`, not v1). `ZOHO_CLIENT_ID`/`_SECRET` ("Server-based application", redirect `<web>/api/oauth/crm/zoho/callback`; write-back scopes `ZohoCRM.modules.deals.UPDATE`, `ZohoCRM.modules.notes.CREATE`, `ZohoCRM.users.READ`). `SALESFORCE_CLIENT_ID`/`_SECRET` (Connected/External Client App, PKCE, scopes `api refresh_token`, redirect `<web>/api/oauth/crm/salesforce/callback`), optional `SALESFORCE_LOGIN_URL` (default `https://login.salesforce.com`, sandbox `https://test.salesforce.com`). No env for LeadSquared. `<web>` = `OAUTH_REDIRECT_BASE` or `WEB_URL` (public HTTPS for webhooks). Old HubSpot/Zoho connections must **Reconnect** for the new scopes. Worker (`crm-tick` 5 min + `crm-sync`). Migration `20270103100000_crm_write_back`.
**How to test:** Create a new lead directly in the CRM (name + email/phone, no stage) → **Sync now** (or 15 min) → the lead shows in Leads → CRM & website with the status of that stage, `IMPORTED` in the Log, "(1 brought in from …)" on the card. Change its stage in the CRM → Sync now → the status changes here. Old leads: **Bring in existing leads** → 30 days → they arrive in a few minutes. Tests `test/integration/crm-sync.int.test.ts` ("bring in leads created in the CRM"), `packages/core/src/crm/`, `packages/shared/src/crm.test.ts`. If you have a LeadSquared trial: Connect → keys + region → save Stage mapping → test lead (C3) → Sync now → lead in the CRM, Log CREATED → in the CRM, stage "Customer" + value → Sync now → lead Won + value (Activity source LeadSquared, Won in Conversions). In the app, Won + value + note + assign → Sync now → written in the CRM, Log WRITTEN, ECHO on the next pull. Send existing leads → progress, STARTED … DONE.
**Limits:**
- Write-back: HubSpot deal stage is not written (only the contact's lead status / lifecycle stage; lifecycle does not go backwards). A converted lead in Salesforce without an Opportunity takes only a note. If there is no deal in Zoho/Salesforce/HubSpot, the value is not written anywhere (skipped in the Log). Owner unassign does not go to the CRM. Notes go only as new notes (notes do not come back from the CRM).
- LeadSquared's `OwnerIdEmailAddress` update is not listed in the docs; if rejected, that lead's write is FAILED/retry. The Salesforce Task Status is assumed to be "Completed" (if it differs in the org, the note fails).
- Echo detection is by the ±2 min window and the written stage/value; if the CRM clock is very different, an echo can be treated as a CRM change (latest-wins still keeps the app's one until the CRM changes).
- Send existing leads: max 730 days; a lead that failed 3 tries is not retried.
- No Salesforce webhooks (15 min polling). The LeadSquared webhook payload is not read, it only triggers a pull.
- No Zoho notifications on localhost (needs a public URL); polling keeps running.
- Salesforce REST docs pages give HTTP 403 to automation (10 Dec 2026); create/update/query/describe/refresh/Task text was confirmed from the search index, the full page was not read. We are on v62.0 (latest Winter '27 = v68.0, v62 still supported).
- No CRM has been tested on a real account (all fetch mocks).

### C9. Predicted lead value (lead scoring)
**What it is:** A 0-100 score and "likely worth" value for every new lead, top 3 reasons ("Phoned in", "Contacted within an hour", "Came from Meta ads"…). Each workspace has its own model (it learns from Qualified/Won vs Lost). Optional: the predicted value to Meta/Google as an early conversion.
**Where to find it:** Leads inbox score pill; lead sheet **Predicted value** section; Conversions → **Predicted lead value** card (rule-based or trained, marked leads, AUC, what it learned, **Retrain now**, "Send predicted value to ad platforms").
**How it works:**
- **Features:** platform, source, campaign, filled fields, whether there is email/phone, how long the first contact took (audit log), website behaviour (pages, return visits, intent score: hash match), call vs form, region.
- **Model:** explainable logistic regression (L2), `packages/shared/src/lead-scoring.ts`. Qualified/Won = good, Lost = bad (New/Contacted are not in training). At least 30 marked (5 on each side), otherwise **rule-based** weights; a feature seen fewer than 3 times = no weight. Value = score% × average Won value (365 days); if there is no Won value, only the score.
- **When:** `lead-scoring-tick` every 10 min for new leads; `lead-scoring-train` daily at 02:30 (server time) retrain + rescore open leads (90 days); **Retrain now** (Manager+).
- **Send predicted value (default off):** Meta: a separate event (default `QualifiedPredicted`), id `<lead>-PREDICTED`, once; if the real stage/value comes first, the queued predicted one is **Skipped** (no double count). Google: early at the chosen stage (default Won) with the **same order id** (`<lead>-WON`) (gclid required); no new conversion on the real Won, restated when the value comes (`adjust_order_id`). Only New/Contacted, without value, within 7 days, score ≥ threshold. "Predicted value" label in the log.
- **Lost / spam (without ever really reaching that stage):** an `<order id>-x` "(retraction)" row: Google Data Manager: no retraction, a restatement of value **0** with the same transactionId (count 1); legacy Google Ads API: `RETRACTION` adjustment (value and count 0; older than 24 hours and up to 54 days, queued until then; 54+ days → SKIPPED); Meta: SKIPPED "Meta's Conversions API can't take back an event it already received". If predicted was still QUEUED → SKIPPED; if a real Won happened earlier → nothing.
- Settings change audit `lead_scoring.settings_changed`.
**Setup needed:** Worker. The team must mark leads Qualified/Won/Lost and enter a value on Won. For sending, Conversions (Meta/Google) on.
**How to test:** Demo → score pill in the Leads inbox (or Retrain now) → reasons in the lead → mark 30+ leads (some with Won value) → Retrain now → "Trained on your leads". "Send predicted value" on → new lead → "Predicted value" event in the Conversions log → lead Qualified → predicted Skipped (if it was not sent). Tests: `packages/shared/src/lead-scoring.test.ts`, `test/integration/lead-scoring.int.test.ts`.
**Limits:**
- Meta's predicted event cannot be taken back (no retraction/delete in CAPI); a SKIPPED row in the log.
- No retraction in Google Data Manager, only a value 0 restatement: count stays 1. Data Manager "multi-source conversions" has value updates blocked for the first 14 days (Google docs).
- Legacy Google Ads API retraction up to 54 days; since June 2026 the Google Ads API takes no new offline-conversion users, so legacy is only for allowlisted workspaces.
- "First contact" comes from the status-change audit; calls/WhatsApp not recorded in the app are not counted.
- Training runs in one process (up to 5000 leads); no sampling for big workspaces.
- The model can change every night, so the score of old open leads also changes.

### C10. Call tracking and AI call scoring (Exotel, Twilio)
**What it is:** The full record of phone calls coming from ads: which source/campaign/ad click it came from, answered or missed, recording, and an AI read-out (intent, qualified yes/no, summary, sentiment, outcome, next step). Every caller is a lead (dedupe by phone), an alert on a missed call, and if AI says qualified, the lead becomes **Qualified**, which goes to Meta/Google as an offline conversion (E1/E2). This is a provider-connected flow on top of F12 (number swap on the site + generic webhook).
**Where to find it:** Leads → **Calls** card (`/w/<id>/leads/calls`): **Calls** tab (KPI: Calls, Answered, Missed, Qualified (AI), Avg. talk time; filters: caller number, status, AI score, outcome; row → panel: status, talk time, tracking number, ad click, lead link, **recording player**, AI score + **Score now / Score again**, transcript), below it **Calls by campaign** (spend, calls, answered, qualified, **cost per qualified call**). **Setup** tab: provider connect, Call handling (forward number, missed-call alerts, recording, AI call scoring, "Qualified calls qualify the lead", Exotel source IPs), **Tracking numbers**. Lead panel → **Calls** list (C1); on the platform page Calls by campaign is also below Lead ROI (C2).
**How it works:**
- **Provider adapter** (`packages/core/src/telephony.ts`): Exotel and Twilio webhooks into one shape (`CallEvent`); record in `packages/core/src/call-tracking.ts`. Tables `call_providers` (one provider per workspace; token/secret **encrypted**, only the **hash** of the webhook address), `call_tracking_numbers`, `calls`.
- **Connect:** Exotel = Account SID + API key + API token + region (`api.in.exotel.com` India / `api.exotel.com` Singapore). Twilio = Account SID (AC…) + auth token. Checked on connect with a harmless read (Exotel `GET /v1/Accounts/<sid>/Calls.json`, Twilio `GET /2010-04-01/Accounts/<sid>.json`), wrong → 400. Two addresses are shown **once**: **voice** (`/api/inbound/telephony/ct_live_…/voice`) and **events** (`/api/inbound/telephony/ct_live_…`). "New webhook address" closes the old one; a changed provider means a new address.
- **Twilio webhook:** `X-Twilio-Signature` check (base64 HMAC-SHA1 with the auth token, full URL + sorted POST params); wrong → 401, a call of another Account SID → 403. The voice URL gives TwiML: `<Dial action=… record="record-from-answer-dual" recordingStatusCallback=…><Number>forward number</Number></Dial>`. The `DialCallStatus`/`DialCallDuration` of `<Dial action>` is the real outcome (the caller leg being "completed" does not turn a missed call into answered).
- **Exotel webhook:** Exotel does **not** sign, so (1) secret address, (2) optional **source IP / CIDR list**, (3) every call is confirmed with the **Call Details API** (`GET https://<host>/v1/Accounts/<sid>/Calls/<CallSid>.json?details=true`, Basic auth): if Exotel does not know the call → 401. Exotel's record is above the webhook (`Details.Leg2Status` = outcome of the business leg, `Details.ConversationDuration` = talk time). API down → call saved as "not confirmed" + error on the provider. StatusCallback (JSON/form) and Passthru (GET) both; times IST (+05:30). Connect applet **Dynamic URL** = voice address; reply `{"fetch_after_attempt": false, "destination": {"numbers": ["+91…"]}}`.
- **One call, many webhooks:** one row on `(workspace, provider, CallSid)`; later webhooks are merged (dial outcome wins, the recording is added later). Outgoing calls are ignored.
- **Source:** tracking number from the last 10 digits of the "To" number (or ExoPhone). **One source** number: platform / campaign / UTM source / label. **Website pool (DNI)** number: also in the site's number list (`site_call_numbers`, F12); the tracker shows each visit one fixed number from the pool (the least recently shown first), call (within 1 hour) up to that visit → utm, **gclid/fbclid** (of the visit or of the same visitor in the last 90 days), Campaign match. The phone hash is saved on the visitor (SiteIdentity).
- **Lead:** a lead from the caller number (last 10 digits); if none, a new lead: source "Phone call", platform/campaign from the call's source, gclid (DNI Google click), number called / source / status in form answers. On a new lead, spam + routing + SLA (C5) and the first stage in conversions. Answered call = first contact "call".
- **Missed call alert:** on missed/busy, `lead_sla.missed_call` once (lead owner, otherwise Owner/Admin/Manager): in-app + the **Speed to lead** group's Slack/webhook channels (D3); the link opens the call.
- **Recording:** the browser never gets the provider URL/credentials. `GET /api/workspaces/<id>/calls/<callId>/recording` fetches it from the provider at that moment (Range, `no-store`), only `leads:manage`, rate-limited, audit `calls.recording_played`. Provider hosts only: Twilio `api.twilio.com` (path of the same account, `.mp3`), Exotel `*.exotel.com` (Basic auth), Amazon S3; https only.
- **AI (worker job `call-ai`, 3 tries backoff; `calls-tick` every 10 min for stuck jobs):** answered + recorded + ≥15 sec + "AI call scoring" on → **transcribe** (Gemini `generateContent` inline audio up to ~14 MB; OpenAI/compatible `/v1/audio/transcriptions`, model `AI_TRANSCRIBE_MODEL` or `gpt-transcribe`, 25 MB; Anthropic does not take audio → the setting cannot be turned on) → **score** (JSON: intent, qualified, summary, sentiment, outcome booked/price_asked/info/complaint/spam/wrong_number/other, nextStep). Tokens `calls.transcribe`, `calls.score`. Tokens finished / AI off / no recording → "skipped" + reason (no retry); provider busy → retry, "failed" on the last one. Calls longer than 30 min are not transcribed.
- **Qualified → conversion:** "Qualified calls qualify the lead" on + lead New/Contacted (not spam) → **Qualified** through `changeLead` (audit "AI call scoring") → conversions: Google only when there is a gclid, Meta only when the lead is of the Meta platform (static Meta number → phone hash) or a Meta click (fbc). Destinations, stage mapping, plan, spam: as per the Conversions page.
- **Privacy:** for `data:view` (Analyst/Client) the caller number is masked (`••••1234`) and there is no transcript; recording only `leads:manage`.
**Setup needed:** Exotel or Twilio account + virtual numbers. Connect/numbers/settings `integrations:manage`; recording, Score now `leads:manage`; view `data:view`. Public HTTPS (ngrok/cloudflared locally). Env `TELEPHONY_WEBHOOK_BASE`, `AI_TRANSCRIBE_MODEL` (optional), for AI `AI_PROVIDER=GEMINI`/`OPENAI` + `AI_API_KEY`. Worker. Migration `20270107150000_call_tracking`.
- **Twilio:** number → Voice "A call comes in" = **voice** address (HTTP POST); Status callback = **events** address; Setup → business phone in "Forward calls to".
- **Exotel:** App Bazaar flow: Connect applet → Dynamic URL = **voice** address (or the number directly in Connect + recording on), at the end of the flow Passthru = **events** address (or StatusCallback). Optionally the Exotel IPs in "source IPs".
- **DNI:** Site analytics → site → set the **main number** in Calls; Calls → Setup → Tracking numbers → pool numbers from "Website pool" (as many numbers as visitors at the same time).
**How to test:** `pnpm exec vitest run --project integration test/integration/call-tracking.int.test.ts` (Twilio signed webhooks, Exotel confirm + IP list, DNI gclid, missed alert, recording proxy, AI score → Qualified, retries), `packages/core/src/telephony.test.ts`, `apps/web/app/w/[workspaceId]/leads/calls/page.test.tsx`. By hand (Twilio): connect → voice + events URL on the Twilio number (ngrok) → forward number → make a call → Calls tab (In progress → Answered/Missed), recording play, score if AI is on. Without a provider: make an `X-Twilio-Signature` like the test file does (HMAC-SHA1(auth token, URL+params)) and POST a form with curl.
**Limits:**
- One workspace = one provider account. 100 tracking numbers per workspace; the DNI pool is in the site's list of 25 numbers.
- Exotel webhooks are unsigned: confirmation through the Call Details API (API down → "not confirmed"). No Twilio JSON webhooks (`bodySHA256`) or shared-key signatures; only the default auth-token signature.
- Recording only if the provider keeps it (in Exotel, on in the Connect applet). Speaker labels are the AI's guess. The AI score is a suggestion, it can be wrong.
- A phone-only call event goes to Meta only when the lead is of the Meta platform (otherwise a Meta click is needed).
- Confirmed from docs: Twilio signature, voice params, recording `.mp3`; Exotel StatusCallback (no signature), Passthru, auth, Call Details; Gemini audio (20 MB, 32 tokens/sec); OpenAI transcriptions (25 MB, `gpt-transcribe`). **Assumed** (not tested on a real account): `DialCallStatus`/`DialCallDuration`/`RecordingUrl` in Passthru after Connect; Exotel Dynamic URL JSON format (from a search snippet); Exotel recording URL on S3/`*.exotel.com` with Basic auth; `To`/`PhoneNumberSid` = ExoPhone in incoming Call Details; Twilio `Timestamp` param; Twilio recording with Account SID + auth token Basic auth; Gemini inline audio in the same format as images; if the OpenAI response has no `usage`, tokens are estimated at 32/sec.

---

## D. Reports, alerts, automation

### D1. Reports
**What it is:** Custom report builder, PDF/CSV, scheduled email, public share link.
**Where to find it:** Sidebar → **Reports** → New / open a report.
**How it works:** Metrics/breakdown/period/platform, period comparison, live preview; branded PDF (Hindi text too); schedule daily/weekly/monthly in the workspace timezone (worker every 5 min); Send now; share link `/r/<token>` without login. Cards on the Reports page: Incrementality (D9), **Search & GA4** (D11), **Why did this change?** (D12, button on the preview too), **Marketing mix model** (D13).
**Setup needed:** Growth+ (`scheduled_reports`), email.
**How to test:** Open the seeded "Monthly performance summary" → download the PDF → turn on the share link and open it in incognito.
**Limits:** On a public link the viewer can ask for any date range.

### D2. Digests (morning/weekly)
**What it is:** A summary every morning at 9 / weekly on Monday.
**Where to find it:** Settings → General → Digest card; Settings → Notifications switches.
**How it works:** Worker `digest-tick` (30 min) checks the timezone and sends.
**Setup needed:** Email.
**How to test:** Turn on the digest → email in the API log after the next 9 AM.
**Limits:** -

### D3. Alerts: anomaly, delivery, channels
**What it is:** Telling you when something goes wrong: spend spike, spend without conversions, ad rejected/delivery issue, sync failure, login expired, site problems.
**Where to find it:** Notification bell (**Alerts** page from its footer); Settings → General (anomaly settings); Settings → **Alerts** (channels); Settings → Notifications (email prefs).
**How it works:** Anomaly every hour; campaign mute (snooze); a signed link in the alert → `/alert-action` → Pause or 7 day mute. Channels: **Slack** (Add to Slack OAuth or paste the webhook URL), **WhatsApp** (Meta Cloud API template, +country numbers, Graph v27), **webhook** (signed); limit by workspace and alert type, Test button, last error, max 5. Delivery is SSRF-safe. **Push notifications** (D10) is one more channel (opt-in per type). New alert types: `creative.fatigue` (B8), `lead_sla.*` (C5), CRM sync paused (C8).
- **Phase 7:** missed-call alert `lead_sla.missed_call` (C10, on the Speed to lead group's channels); "Client update … is ready for review" (J2, Slack/webhook too); `client_work.*` (J6): email preference **`clientWork`** ("Client approvals, requests and tasks") in Settings → Notifications, opt-in channel group in Settings → Alerts. The **milestone alerts** that go to the client (campaign live, 80% budget, goal reached, big sale/lead day) are not team alerts, they are part of client updates (J2); Invoice draft ready (J7), onboarding finished (J1).
- **Phase 8:** `spend.pacing` (J9 media plan, spend alerts group, email `spendAlerts`); `client_work.health_drop` (J11) and `client_work.feedback_low` (J12): `client_work.*` group; `creative.competitor_digest` (B12, Monday, "Tired ads" group). **Why did this change?** button on KPI alerts (D12): spend spike → CPA, lost conversions → conversions, fatigue / SLA / rules / pacing → CPL, site alerts → leads.
**Setup needed:** Slack keys (for one-click), WhatsApp Business number/token/template, email.
**How to test:** Create a webhook channel (such as webhook.site or a local listener) → Test → the payload arrives.
**Limits:** Not tested with a real WhatsApp account. All recipients go in one `To`.

### D4. Automations (rules + ask-first)
**What it is:** If/then rules: on ROAS/CPA/CPC/CTR/spend, pause, activate, budget up/down, notify.
**Where to find it:** Sidebar → **Automations** → New / open a rule; suggestions in the Overview "today" list.
**How it works:** Worker every 5 min; cooldown, scope, dry-run preview, run history; templates according to the workspace currency. In **Ask first** mode no action happens, a suggestion is created (Approve/Dismiss, expires in 7 days). AI "rule from sentence" only fills the form.
- **The Approvals panel ("Waiting for your approval") now also takes:** AI copilot (D7) suggestions, including **pausing one ad / ad group** (`PAUSE_AD`, `ACTIVATE_AD`, `PAUSE_AD_GROUP`, `ACTIVATE_AD_GROUP`; Meta, Google, Demo); and **balanced budget pairs** (copilot budget shift and Budget optimizer (D8)): `DECREASE_BUDGET` + `INCREASE_BUDGET` with the exact amount (`amount`, ad account currency) and a `pairKey`, one row "A → B" (**Approve both**). Approving/dismissing one half = both; cut first, then increase; if the increase fails the cut is undone, so the total daily budget does not change.
- Pending budget suggestions can also be sent to the client for approval (J3); the client's approval does not change the budget, it is applied only from here.
**Setup needed:** Growth+ (`automation_rules`), `campaigns:edit`.
**How to test:** Open a seeded rule → Preview → Run now → history; set one rule to ask-first and approve a suggestion.
**Limits:** Money thresholds are not currency-converted; if two people approve at the same time, the budget can change twice. Rules themselves run only at campaign level for now; ad-level only in copilot suggestions.

### D5. Activity log
**What it is:** Who changed what (audit).
**Where to find it:** Sidebar → **Activity** (Owner/Admin, `audit:view`).
**How to test:** Pause a campaign and see the entry here.
**Limits:** Some actions show raw code names.

### D6. Integrations page (overall)
**What it is:** On one page: Ad platforms (Reddit and Quora too, B10), Ad accounts, sample data, **CRM & website leads**, **Google Ads lead forms**, **CRM sync** (C8), **Exports** (H1). Shopify store details are on the LTV page (B9); Looker Studio / Zapier / Make use a Developer API key (H5, H6).
**Where to find it:** Sidebar → **Integrations**.
**How to test:** Open every section; you should see empty states/forms.

### D7. AI copilot (Ask AI)
**What it is:** The **Ask AI** chat in the top bar. Ask in English or Hinglish ("Is hafte Meta ka CPL kyon badha?"). The answer is in English and comes from the workspace's own numbers: short text, highlight numbers, a small chart, and suggested action buttons (pause a campaign, **pause one ad**, budget shift, create an alert).
**Where to find it:** Every workspace page → top bar **Ask AI** (sparkle). The sheet has example questions, "What it can read for you", **New chat**, **History** (only your own chats, which you can also delete).
**How it works:**
- **Tool calling, not SQL:** only 12 read-only tools: `list_campaigns`, `ad_metrics`, `leads_breakdown`, `recent_leads`, `lead_roi`, `site_analytics`, `conversions_status`, `recent_alerts`, `creative_fatigue`, and from phase 8 `creative_insights` (B11: tag stats, insights, compare), `competitor_ads` (B12: tracked competitors, new ads, tags; EU-only API, links for the rest), `explain_change` (D12: drivers of a KPI change). All stay inside the workspace (another workspace's id → "No campaign with id … in this workspace"); args are checked with zod, and on wrong args or an unknown tool the model gets an error, with no crash. Max 4 rounds × 4 tool calls. The server builds the chart from the tool numbers.
- **Permissions:** all tools need `data:view`; `recent_leads` is only for `leads:manage` (Owner/Admin/Manager), and gives only first name, status, platform, campaign, date, value. Never email, phone, full name or form answers. Emails and long numbers in error texts are masked. The alerts tool shows only the asking user's notifications.
- **Actions (ask-first):** the model only suggests; the server checks (the campaign/ad belongs to this workspace and is ACTIVE; `pause_ad` only when the connector can pause one ad; for a budget shift both campaigns are on one ad account and both have a daily budget, 5–50%). Pause / ad pause / budget shift → PENDING in **Automations → Suggestions** (hidden rule "AI Copilot suggestions"); nothing changes until someone approves (D4). Ad pause `changeEntityStatus` → connector `setAdStatus`/`setAdGroupStatus`, audit `ad.paused` / `ad_group.paused`, the campaign keeps running. Budget shift = balanced pair (D4). Create alert → NOTIFY-only rule (active at once). Only for the person asking, with `campaigns:edit` + `automation_rules`. Audit `copilot.suggestion_queued`, `copilot.alert_created`.
- **History:** separate for each user (`AiConversation`/`AiMessage`); another user gets 404. A follow-up uses the last 6 turns.
- **Tokens/limits:** plan feature `ai_assistant`; each round uses tokens on feature key `copilot.chat`; too few → 402 `AI_TOKENS_EXHAUSTED`, locked org → 402. 60 questions per user per day, 12 per 10 min, 1000 characters.
**Setup needed:** AI key (Admin → API keys → AI), AI assistant in the plan + AI tokens.
**How to test:** Demo → **Ask AI** → "Why did Meta's CPL go up this week?" → numbers, chart, "Send for approval" → Automations → Suggestions. "Which ads are tired? Should I pause the most tired one?" → "Pause ad …" → Approve → ad Paused, campaign Active. As an Analyst: "A manager can approve this" instead of the button, and no "Recent leads" tool. Test: `test/integration/ai-copilot.int.test.ts` (AI stub).
**Limits:** Ad / ad group pause works only on Meta, Google and Demo (other connectors have no `setAdStatus`; approving an old suggestion gives the error "can't pause a single ad from here yet. Do it in its own ads manager."). Rules still work only at campaign level; ad level exists only in copilot suggestions. Answers do not stream. With no AI key on local, the button shows a "not available" reason.

### D8. Budget optimizer
**What it is:** Every day it checks which campaigns turn money into good leads most cheaply, and makes a plan to move daily budget from weak campaigns to good ones, inside your limits.
**Where to find it:** Sidebar → **Automations** → "Budget optimizer" card (`/automations/budget-optimizer`). Moves also appear in the "Waiting for your approval" panel of Automations and in the Overview "today" list.
**How it works:**
- Goal: **Cost per qualified lead**, **Cost per won lead** or **Won-value ROAS** (Lead ROI numbers). Lookback 14–90 days (default 28), newer days get more weight (half-life default 7 days).
- Each campaign has a diminishing-returns curve `results = a × spend^b` (b 0.2–1; if the budget never changed, the bend leans towards 0.7). The budget is split so that the "next rupee" does equal work on every campaign (equal marginal return).
- **Guardrails:** total **fixed** (only moves) or **capped** (optional target: raise only if results are this cheap / ROAS is this high); **max % change per day** (default 20%); **min budget**; **excluded campaigns**; **allowed platforms**; **learning-phase protection** (edited or newly started in the last N days, or delivery "LEARNING" → left alone). Without the **minimum data** (spend, days, results) → "Too little data". Ad-set budget (Meta ABO) / lifetime budget → "No daily budget".
- **Ask first (default), balanced pairs:** moves are made in pairs (`pairBudgetMoves`: the biggest cut with the biggest increase first). Example: Weak −₹300, Fine −₹100, Good +₹200, Nice +₹200 → Weak→Good ₹200, Weak→Nice ₹100, Fine→Nice ₹100. With accounts in different currencies, each side uses its own currency (`splitAmount`). Approve/dismiss works like D4, so the total stays the same even if you approve only some pairs. A cut left over in fixed mode = "cut-only" pair; an increase without a cut in capped mode = "increase-only". The page has **Balanced pairs** (**Approve pair**/dismiss) and the moves table status (Waiting / Applied / Partly applied …). **Approve all** goes pair by pair (cut-only, pairs, increase-only). Expires in 7 days. Old proposals (from before pairs) use per-move percent. A new plan replaces the old waiting moves; changing settings withdraws them.
- **Auto-apply:** only if "Apply moves without asking" is on does it call `setCampaignDailyBudget` directly.
- **Audit:** `campaign.budget_changed` "Budget optimizer: <name> (approved)" / "(auto)", `budget_optimizer.proposed`, create/update/delete, report, fail; a notification to the team.
- **Before/after report:** 7 days after the first move: 7 days before vs after, cost per result / ROAS of each campaign and a verdict ("better" / "not better, consider reverting").
- Worker `optimization-tick` every hour (optimizers once a day ~07:00 UTC, due reports).
**Setup needed:** Growth+ (`automation_rules`), `campaigns:edit` (viewing `data:view`); Qualified/Won status on leads, value on Won (for the ROAS goal); campaign-level daily budget.
**How to test:** Load sample data → Budget optimizer → **New optimizer** (goal "Cost per qualified lead", learning days 0, small minimums) → **Run now** → "Plan of …" and "Every campaign it checked" → **Approve pair** on one pair (both budgets change, the total stays the same, an entry in Activity), dismiss another → Approve all → "Applied". Turn on "Apply moves without asking" → Run now → "Applied automatically". Report test: `test/integration/budget-optimizer.int.test.ts`.
**Limits:** Lead status/value is filled in later, so the newest days show fewer results (recent weighting makes this weigh a bit more); raise the minimums for new campaigns. A cut and an increase are two separate platform calls: if the increase fails, the cut is undone; if the undo also fails, the suggestion says "check the budgets on the platform". Auto-apply does not make pairs (all moves at once). The curve is simple (one power curve per campaign); seasonality and auction changes are not modelled. On sample data everything is simulated.

### D9. Incrementality (geo holdout tests + conversion lift)
**What it is:** Attribution tells you who touched a lead; incrementality tells you whether the lead would have come without ads. A verdict looks like "Ads brought about 38% extra leads (range 21–55%)."
**Where to find it:** Sidebar → **Reports** → "Incrementality" card (`/reports/incrementality`).
**How it works:**
- **Geo holdout test:** test regions (ads off) and control regions (ads on): Indian states/cities or countries; campaigns, dates (7–90 days), metric (leads, qualified, won, won value), days before (default 28).
- **3 ways to stop ads:** (1) **Exclude the regions**. **Meta** (Graph v26.0): read the ad sets' `targeting`, get region/city keys from the Targeting Search API (exact name; if two countries have the same name, the one the campaign targets), add them to `excluded_geo_locations`; the **original targeting of each ad set is saved** (never in an API response) and put back **exactly the same** at the end; if it fails midway, the ones already changed are restored at once. **Google Ads**: constants from `geoTargetConstants:suggest`, **negative LOCATION criteria** on the campaign; the advertiser's earlier exclusions are not added again; at the end only the criteria made by the app are removed. **Fallback with exact reason** (Meta Advantage+ shopping, Google Smart / Local Services / Travel, name not found / ambiguous) → "manual" + "Follow these steps instead", nothing is changed. (2) **Pause the campaigns** that run only in the test regions, and resume them at the end. (3) **I'll do it myself**: only steps.
- A future start → "Starts soon"; the worker starts and ends it, and turns everything back on at the end. "Finish now" / "Stop and discard".
- **Measurement:** leads by region (city/state/country from the form, Bombay → Mumbai, MH → Maharashtra, state from city, for a country also the phone code). Site analytics does not store location, so only leads are used; leads without a location are counted separately.
- **Estimate:** difference-in-differences (during ÷ before index; lift = control index ÷ test index − 1), range by bootstrap (2,000, 95%). With little data there is a message ("Too few leads before the test…"). The chart shows the daily level of both groups + a dotted line at the start.
- **Conversion lift studies (Meta):** enter results by hand (lift %, range, extra conversions, or test/holdout conversions + sizes) or **CSV import**; if groups are given, lift and range are calculated (Poisson rate ratio). Also shown: the platform's attributed conversions, leads from that platform in Leads, and "About 6 in 10 conversions the platform claimed were truly extra."
- Audit: test create/start/complete/cancel, `campaign.locations_excluded` / `campaign.locations_restored`, pause/activate ("Geo test: …"), studies.
**Setup needed:** `campaigns:edit` (start/stop, studies), viewing `data:view`; city/state/country in lead forms (the standard "city"/"state" of Meta Instant Forms work).
**How to test:** Sample data → Incrementality → **New geo test** → Cities: test Pune, control Mumbai → sample campaign → "Exclude the regions" → **Start test** ("Regions excluded by the app", simulated) → **Finish now** ("Switched back on" + verdict). **Add study** → lift 38, range 21–55, extra 380, attributed 1000 → "About 4 in 10…". Tests: `packages/connectors/src/ad-status-locations.test.ts`, `test/integration/incrementality.int.test.ts`.
**Limits:** Location exclusion through the API works only for Meta, Google and the sample connector; the rest are manual steps. Meta regions are searched by name, so the names in the lead form (Maharashtra, Pune) must match Meta's names; if not found, it is manual, with the reason. If the advertiser changes Meta ad set targeting during a test, the targeting from before the test comes back at the end (exact restore). Regions are identified only from lead form fields. Test and control regions should be similar; the app does not check this. Meta lift studies are not imported from the API (manual/CSV). Exclusion has not been run on a real Meta/Google account (mocked fetch tests).

### D10. Installable app (PWA) and push notifications
**What it is:** Install the web app on a phone/computer like an app (Add to Home Screen / Install), a "You're offline" page when offline, and important alerts by push notification, even when the app is closed.
**Where to find it:** The browser's Install button / Share → Add to Home Screen; Settings → **Notifications** → "Push notifications" card.
**How it works:**
- **Manifest** `/manifest.webmanifest` (icons 192/512 + maskable); the client portal has its own branded manifest (G4).
- **Service worker** `/sw.js`: caches only `/_next/static/*` and icons; **`/api/*` and pages are never cached**. With no network → `/offline.html`. In development there is no asset caching.
- **Push:** "Turn on for this device" → permission → the subscription is saved with the user; max 10 devices; remove a device; "Send a test".
- **Push types (opt-in per type, all on the first time):** New lead, Lead assigned to you, Lead not followed up in time (SLA), Ads paused, Budget alerts, Unusual spend. Mapping `lead.new`, `lead.assigned`/`lead_sla.assigned`, `lead_sla.missed`/`lead_sla.escalated`/`sla.*`, `site.ads_paused`/`campaign.paused`/`rule.paused`, `spend.budget_alert`/`spend.budget_reached`/`spend.billing_issue`, `anomaly.*`: a new channel of `notify()`. Phase 7: "Client approvals and tasks" (`client_work.*`, J6). The **New lead** push is sent on Meta sync (not for leads older than 7 days) and on CRM/website intake, push only (no bell), to Owner/Admin + workspace Managers. Others such as digest and sync failure are not sent by push.
- **Protocol:** no library. VAPID JWT (ES256, RFC 8292) + aes128gcm (RFC 8291) using `node:crypto`; unit tests use the RFC 8291 Appendix A vectors. Only known push services (FCM, Mozilla, Apple, Windows; more with `WEB_PUSH_EXTRA_HOSTS`). A device is removed on 404/410 or after 10 failures in a row.
- **Mobile layout:** Leads inbox, Overview and Alerts checked at 375px: leads table in card style, long emails/titles wrap, bigger tap areas on alerts.
**Setup needed:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (both API + worker; command in `.env.example` / DEPLOY.md → "Push notifications"). HTTPS (or localhost). On iPhone/iPad, first add to the Home Screen (iOS 16.4+).
**How to test:** Make keys → tester env → restart API + worker → Install in Chrome → Notifications → "Turn on for this device" → "Send a test" → clicking it opens the app. A lead from CRM & website leads → "New lead" push; switch off → no push. DevTools → Offline → reload → "You're offline"; no `/api/` in Cache Storage.
**Limits:** Not tested on a real phone (unit tests use RFC vectors, integration tests use a fake push service). Max push payload ~3.9 KB. No push for client portal clients.

### D11. GA4 + Google Search Console import
**What it is:** Data from Google Analytics 4 and Search Console together with ads, in every workspace: organic vs paid sessions, top search queries and pages, branded vs non-branded search (you set the brand terms), **paid–organic overlap** (queries where an ad is running and you also rank organically), and GA4 vs the Ashniva tracker. All read-only: Ashniva writes nothing to Google.
**Where to find it:** Reports → **Search & GA4** card (`/w/<id>/reports/search`); setup is on the same page. The page has the "Why did this change?" (D12) button.
**How it works:**
- **Sign-in:** only `analytics.readonly` + `webmasters.readonly`. Separate from the Google Ads login (like the H1 exports); `include_granted_scopes` is not sent, so the Ads token does not get the analytics scopes (and the other way round). `access_type=offline` + `prompt=consent` → a refresh token every time. Tokens are AES-encrypted in `data_connections` (kind `GOOGLE_ANALYTICS`). The callback checks the role (`integrations:manage`) and plan lock again; audit `data_connection.connected`.
- **Property / site:** GA4 properties from Admin API `accountSummaries.list` (pageSize 200, pageToken); Search Console `sites.list` (`siteUnverifiedUser` is removed). On save the server checks again that the account can read it; currency comes from `properties.get`. If the property/site is changed, the old data of that source is deleted. Audit `search_analytics.linked`.
- **GA4 sync (Data API `runReport`, `returnPropertyQuota: true`):** (1) date × `sessionDefaultChannelGroup` / `sessionSource` / `sessionMedium` / `sessionCampaignName`: `sessions`, `totalUsers`, `engagedSessions`, `keyEvents` (GA4 now calls "conversions" key events), `totalRevenue`; (2) date × `landingPage` (top 500 per day); (3) date × `sessionGoogleAdsQuery` (for the overlap, `(not set)` removed). Paging with `limit`/`offset` (max 250,000 rows/request).
- **Search Console sync (`searchAnalytics.query`):** the date total of each window (`type: web`), then each day's queries and pages separately (`rowLimit` 25,000 + `startRow`); max `GSC_ROWS_PER_DAY` rows per day (default 5,000; Google itself gives up to 50K per day / search type). Dates are in Pacific Time, data is 2–3 days late.
- **Schedule:** worker `measurement-tick` every 30 min: refreshes the last 4 days of GA4 and the last 5 days of Search Console daily. Backfill goes further back every hour: GA4 in 60-day chunks up to ~13 months, Search Console 45 days/run up to ~16 months. Admin "Sync now" → job `search-analytics-sync`.
- **Quota:** exponential backoff on 429/5xx (1s, 2s… 3 tries). If the hourly/daily tokens in GA4 `propertyQuota` run low → backfill stops (standard property: 200k tokens/day, 40k/hour, 14k per project per hour, 10 concurrent). On a rate limit the link is `rate_limited`: Search Console retries after 15 min (Google's short-term load rule), GA4 after 1 hour. Search Console: 1,200 queries/min per site and per user; grouping by query+page costs the most. Data already received stays.
- **Reports:**
  - **Organic vs paid:** GA4 channel group. Paid = Paid Search/Social/Video/Shopping/Other, Display, Cross-network, Audio; Organic = Organic Search/Social/Video/Shopping; the rest is other. Daily chart, channel table, campaigns, landing pages; revenue in the workspace currency.
  - **Top queries / pages** (Search Console): position is impressions-weighted. "Hidden clicks" = site total − query rows (anonymized queries).
  - **Branded vs non-branded:** a query containing a brand term (comma separated) is branded; people with `campaigns:edit` can change the terms.
  - **Paid–organic overlap:** GA4 `sessionGoogleAdsQuery` + the `utm_term` of the tracker's paid visits vs Search Console queries; a hint like "top 3 rank on a branded query + an ad is also running → test by turning the ad off" (D9).
  - **GA4 vs tracker:** daily GA4 sessions vs the Ashniva tracker's distinct sessions, difference in %.
**Setup needed:** `GOOGLE_ANALYTICS_CLIENT_ID` / `GOOGLE_ANALYTICS_CLIENT_SECRET` (empty = `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`). In Google Cloud enable the **Google Analytics Data API**, **Google Analytics Admin API** and **Google Search Console API**; `analytics.readonly` + `webmasters.readonly` on the consent screen; redirect `<web>/api/oauth/google-analytics/callback`. Optional `GSC_ROWS_PER_DAY`. Migration `20270116100000_ga4_search_console_mmm`. Worker.
**How to test:** Reports → Search & GA4 → **Sign in with Google** → property + site → **Save and import** → reports after a few minutes. Test (mocked Google fetch): `pnpm exec vitest run --project integration test/integration/search-analytics.int.test.ts`: sign-in + encrypted tokens, rejects someone else's callback, accountSummaries paging, rejects a wrong property, 429 retry, Search Console rate-limit state, GA4/GSC paging, report numbers, permissions.
**Limits:**
- The "16 months" of Search Console was not found stated directly in the official docs; the backfill tries ~16 months (486 days), and takes whatever Google gives. A GA4 standard property keeps ~14 months, so the backfill is ~13 months (400 days).
- Only the top N queries/pages per day; anonymized queries never.
- Paid queries need the Google Ads link in GA4, or `utm_term={keyword}` on paid links; the Google Ads search terms report is not synced.
- GA4 thresholding (Google signals) can hide small numbers.
- Not tested with a real GA4 / Search Console account (fetch mock).
- **Docs:** [OAuth incremental auth](https://developers.google.com/identity/protocols/oauth2/web-server#incrementalAuth), [accountSummaries.list](https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1beta/accountSummaries/list), [runReport](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport), [API schema](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema), [GA4 quotas](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas), [sites.list](https://developers.google.com/webmaster-tools/v1/sites/list), [searchanalytics.query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query), [all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data), [Search Console limits](https://developers.google.com/webmaster-tools/limits).

### D12. "Why did this change?" (root cause analysis)
**What it is:** When a KPI moves (CPL/CPA up, ROAS/leads down), the app tells you why and by how much. Code computes all the numbers; AI only puts them into words (optional).
**Where to find it:** Reports → **Why did this change?** (`/w/<id>/reports/why`, date range picker); a button on every report preview (the report's compare range); on the Alerts page with KPI alerts (spend spike → CPA, lost conversions → conversions, fatigue / SLA / rules / pacing → CPL, site alerts → leads); the Search & GA4 (D11) page; copilot tool `explain_change` (D7).
**How it works:**
- **KPIs:** CPL, CPA, ROAS, CPC, CTR, leads, conversions, revenue, spend, clicks. Default compare = the previous equal period (or custom). Each account's spend is converted by fx to the workspace currency.
- **Decomposition (exact):** ratio KPI = Σ share × rate; for each segment a **rate effect** (its own rate changed) + a **mix effect** (budget moved from one segment to another). For inverse KPIs (CPL/CPA/CPC) with −1/(e₀·e₁) scaling; for volume KPIs (leads/conversions) "spend effect" vs "efficiency". Effects + residual = the whole change (unit tests). Leads with no spend (CRM, website, organic) are the "unpaid" segment.
- **Levels:** platform → campaign → ad set → ad; state from the lead form; device sessions from the tracker. If ad sets/ads are not synced, a coverage note. The "drill path" of the biggest path.
- **Other signals:** **Tired ads** (B8); **Changes**: budget/status/location changes from the audit log ("changed during this period" on drivers of changed campaigns) + manual entries of the change log (J13); **Tracking**: a drop in visits / days with no event at all, failed conversion uploads, campaigns whose conversions stopped being recorded, broken connections; **Seasonality**: weekday mix effect (how many weekends) and the change in the same period last year (−364 days).
- **Ranking:** drivers by |contribution|, each with its "% of change".
- **AI narrative ("Explain in words"):** `meteredAiCall` (feature `rca.narrative`, tokens), only computed facts. The answer is checked with `unknownNumbers` (the J2 one); a number that is not in the facts → template text + the reason. AI off / tokens used up → template too.
**Setup needed:** Nothing. Synced ads data; better with a tracker and leads.
**How to test:** On Alerts, press **Why did this change?** in an anomaly alert. Tests: `pnpm exec vitest run --project unit packages/shared/src/root-cause.test.ts` (math, sums = change); `pnpm exec vitest run --project integration test/integration/root-cause.int.test.ts` (in a CPL ₹100 → ₹150 change the Diwali campaign is on top, audit signal, AI stub: AI text on right numbers / template on wrong ones, copilot tool).
**Limits:**
- It is correlation, not causation: the mix/rate split is exact, the "why" signals are only hints.
- The region and device breakdowns have no spend, only counts.
- A last-year comparison needs data that old to be synced.

### D13. Marketing mix model (MMM, lightweight)
**What it is:** A statistical model that **estimates** how many leads or how much revenue each channel brings (Meta, Google… and offline channels that you enter yourself, such as TV, print, hoardings): contribution, ROI / cost per result with an uncertainty range, response curves, and a suggested budget split inside min/max. There is a **"Model estimate"** label everywhere.
**Where to find it:** Reports → **Marketing mix model** (`/w/<id>/reports/mmm`).
**How it works:**
- **Input:** daily spend per platform over the history (90–730 days, default 365), fx converted. Offline entries are spread evenly over their days.
- **Outcome:** leads (not spam/partial) **or** revenue = Shopify net (B9) + unmatched offline sales (E6) + value of Won leads.
- **Transforms:** geometric adstock (carry-over) → Hill saturation (diminishing returns); decay/half/shape from a coordinate-descent grid; longer carry-over for offline channels.
- **Fit:** TypeScript ridge regression (standardized, non-negative media coefficients), lambda from a 14-day holdout. Controls: trend, day-of-week, yearly Fourier seasonality with 365+ days.
- **Uncertainty:** 7-day moving-block residual bootstrap (200×) → 80% range (p10–p90) for contribution and ROI.
- **Minimum data:** 90+ days, the outcome on at least 30 days, every channel with 14+ active days and spend variation (CV ≥ 0.15). Otherwise the status is "insufficient" with a clear reason; excluded channels are listed.
- **Budget split:** greedy allocation on the response curves (400 steps), inside each channel's min/max (default 50%–150% of today's spend).
- **Comparison:** MMM share vs attributed share (the lead's platform, or platform value + Won value), and the measured lift from D9 where there is one (lift study / geo test).
- **Run:** `POST /mmm/run` → job `mmm-run`, the result is cached on the run. `measurement-tick` reruns stuck runs and refreshes each model once a week. Audit `mmm.run_requested`, `mmm.offline_spend_added/removed`.
**Setup needed:** Nothing (the D11 migration). 90+ days of spend + leads/revenue. People with `campaigns:edit` add offline spend.
**How to test:** Reports → Marketing mix model → **Run model**. Tests: `pnpm exec vitest run --project unit packages/shared/src/mmm.test.ts` (synthetic data, known effects: recovery within 25%, ranges, determinism, allocation, ~0 credit to a useless TV); `pnpm exec vitest run --project integration test/integration/mmm.int.test.ts` (not-enough-data, 150-day fit, Meta > Google, split inside bounds, offline CRUD + permissions).
**Limits:**
- **It is a model estimate, not a measurement.** If channels go up and down together, their effects cannot be separated: confirm with a geo test (D9).
- Not a proper Bayesian MMM (priors, full posterior); the bootstrap ranges are approximate.
- Each platform is one channel; no model at campaign level.

---

### D14. Dashboards (Studio)
**What it is:** A dashboard builder like Data Studio, on your platform's own data: ads, leads, lead ROI, website, calls, offline sales. Drag-drop grid, charts, tables, funnel, calculated fields, custom groupings, filters, templates. Growth and above (Growth: 10 dashboards per workspace, Agency: 50; embed only on Agency).
**Where to find it:** Sidebar → **Dashboards** (`/w/<id>/dashboards`). In the client portal, the **Dashboards** tab (when something is shared).
**How it works:**
- **Draft and publish:** the editor autosaves (if two people edit together the changes are merged, and "Also editing" is shown); publishing makes a version. A Viewer sees only the published one.
- **Data:** a widget's query becomes safe parameterised SQL (all values are placeholders); ratios and calc fields are computed in JS on sums. Cache 5 min (when today is included) or 6 hours; 8 s statement timeout; range max 3 years (Website 180 days).
- **Share:** public link `/d/<token>` (password, expiry, turn-off, a fixed range or a range inside the lookback, platform filter), embed `/embed/<token>` (Agency; only the listed sites can frame it), client portal, email schedule (daily/weekly/monthly PDF), PDF and widget CSV.
- **From a report:** **Convert to dashboard** in the Reports editor makes a copy; the report, its schedule and share link stay as they were. Totals are equal to the report (verified by a test).
**In the editor:** pages panel (reorder, rename, duplicate, hide from PDF), move/resize with the keyboard (arrows, Shift+arrows), Cmd+C/V/D, Delete (undo toast), `?` shortcut sheet, add a widget by click or drag from the Data tab, Version history (restore, discard draft changes), Save as template (agency templates, max 20 per org), Copy to workspace.
**In the viewer:** in every widget's menu View as table, Download CSV, Download PNG; Data as of, currency note, filters in the URL, a Filters sheet on phones. Send history of the email schedule (last 10). New dashboard / Open dashboard in the command menu.
**Charts and controls:** pivot, combo, scatter/bubble, gauge, bullet, treemap, sankey, waterfall, boxplot, candlestick, timeline, world map (country level); conditional colours, reference lines, running total, optional metrics, zoom; click on a chart = cross-filter, drill-down; list, search box, slider and grouping-changing controls; parameters; shape, button and embed widgets.
**Formulas and blend:** in calc fields `if`, `and`, `or`, `not`, `min`, `max`, `abs`, `round`, `floor`, `ceil`, `sqrt`, `log`, `pow`, `coalesce` and comparisons. You can join two sources on date/platform/campaign (blend). "ends with" and "matches pattern" in custom grouping.
**More sources:** Google Analytics, Search Console, Shopify orders, and **Uploaded data** (CSV or a Google Sheet shared by link; 900 KB, 20,000 rows, 20 sets per workspace; first a date column, two text and three number columns).
**Text/date formula:** in Groupings make a new field with `concat`, `upper`, `split`, `extract`, `monthname`, `quarter` and so on.
**Connections:** in Uploaded data: PostgreSQL, MySQL, BigQuery, a YouTube channel or an https CSV/JSON link (`integrations:manage`; secrets encrypted; private addresses refused; refresh once a day).
**Custom visual:** your https page in a sandbox iframe, data sent by postMessage; it does not load on a public link.
**Invite by email:** only the listed addresses can open the link, with a 6-digit code by email (10 min, 5 tries).
**Team:** folders, "who can open" (chosen members; Owner/Admin always), comments, per-person chart alerts (every hour; app, email, Slack alert channels), a Slack message with the schedule email, CSV attachment and date range. **AI:** a draft dashboard from your description, and questions about a dashboard's numbers (uses AI tokens).
**Archive:** restore for up to 30 days; after that the worker deletes it permanently. Share links and email schedules stop as soon as you archive.
**Setup needed:** Migrations `dashboard_schedule_options`, `studio_datasets`, `dashboard_collaboration`, `dashboard_share_emails`, `studio_connectors`, and `dashboards`, `dashboard_schedules`, `dashboard_runs_templates`. SMTP for email. Site tracking code for the Website source.
**How to test:** `pnpm exec vitest run --project integration test/integration/dashboards.int.test.ts test/integration/dashboard-sharing.int.test.ts test/integration/studio-engine.int.test.ts packages/core/test/dashboard-schedule.int.test.ts`; web: `--project web apps/web/components/studio`.
**E2E (Playwright):** `pnpm --filter @ashniva/web e2e` (the first time `pnpm --filter @ashniva/web exec playwright install chromium`). It runs its own separate stack: Postgres database `ashniva_test_e2e` (drop + migrate + seed on every run), Redis DB 14, API port 4200 and a production build of web on port 3250 - the developer's dev database/servers are not touched. `E2E_SKIP_BUILD=1` reuses the last build. Tests: template -> edit -> publish, move a widget with the keyboard, public link with a password (separate signed-out browser), closed link, PDF download (`application/pdf`), phone viewer and filters sheet. Report `apps/web/e2e/.report`.
**Limits:**
- One dashboard = one workspace; no agency roll-up.
- Studio "leads" include neither spam nor partial; the Leads inbox removes only spam. Website: Studio counts event-only sessions, site export counts a session on its start day and only if it has a pageview. So the numbers can differ a little.
- The world map is only at country level (name or 2-letter code); Google Maps is not built (needs an API key). The outline is from Natural Earth, whose India boundary (Kashmir) differs from India's official map.
- The BigQuery, MySQL and YouTube connectors are not tested with real accounts (PostgreSQL was tested with a local database).
- No nightly rollup is built (it will be when a website query goes above 2 s on real traffic).
- `proxy.ts` sets the frame-ancestors of embeds; not checked in a real iframe from a browser.
- There is a Playwright suite (`apps/web/e2e`), but it has no real SMTP/iframe-embed; vitest + manual browser testing also run.

---

## E. Conversions and audiences

### E1. Meta Conversions API (CAPI)
**What it is:** When a lead's stage changes (Qualified, Won...), tell Meta, so that Meta finds better people.
**Where to find it:** Sidebar → **Conversions** → "Set up Conversions API" wizard; then the panel (Queued/Sent/Failed/Skipped, Events per day, Match keys, Outcome mix, Events).
**How it works:** Wizard: choose the Meta account/dataset (or "Advanced: paste a dataset token") → which event for each stage → privacy confirm → test event (Test events code) → go live. A stage change is queued, the worker sends every 5 min, with retries; repeated failures → pause + alert. Email/phone are hashed, phone with country code. Phone-call leads are also sent, joined to the visit's ad click.
**Setup needed:** Growth+ (`conversions_api`), `integrations:manage`, a Meta connection that has a dataset.
**How to test:** Run the wizard with the sample account ("sample account, test is simulated") → change a status in Leads → a row appears in Events in a few seconds.
**Limits:** No live events were sent to a real Meta dataset; the format was checked against the official docs (10 Dec 2026).

### E2. Google offline conversions (Data Manager API + legacy)
**What it is:** Tell Google which Google clicks (gclid) became good leads.
**Where to find it:** Conversions → **Google Ads** card.
**How it works:** Default **Data Manager API (recommended)**; the option **Legacy Google Ads API** only if the Cloud project is allowlisted (Google closed new uploads in 2026). This choice applies to the whole workspace, including Google customer lists (E5). Consent tickbox: tick it only if your privacy policy covers it; unticked = no consent signal (less use in EEA/UK/Switzerland).
**Setup needed:** Google connection + an offline conversion action in Google Ads ("Import from clicks"); a gclid on the lead (from the tracked site or lead form). **Data Manager API enabled** in the Google Cloud project, add the scope `https://www.googleapis.com/auth/datamanager` in OAuth consent and do **OAuth verification**; old users must sign in again and allow it (the card tells them).
**How to test:** Fill in the card form on the sample Google account, save → mark a lead Won → a Google row in Events (simulated).
**Limits:** No real Google account was used; formats were checked against the docs.

### E3. Late values, restatements, value while queued
**What it is:** What happens if a lead's value arrives or changes after the conversion has gone.
**How it works:**
- **Meta:** a value that comes later is sent once as a separate event.
- **Google Data Manager:** the value is restated with the same transaction id (the count stays one). Legacy: restatement adjustment (by order id).
- **Value while queued:** if the event is still in the queue and the value changed, the new value is sent.
**Where to find it:** Conversions → Events (open an event to see the detail sheet).
**How to test:** Mark a lead Won → after the event is Sent, change the value → see the new row/adjustment.
**Limits:** Not verified on a real platform.

### E4. Google request status checks and the Events log
**What it is:** After a Data Manager upload, checking whether Google accepted or rejected it.
**Where to find it:** Conversions → Events (status badge, Google's reason); Conversions → Ad audiences → sync log.
**How it works:** Worker `data-manager-tick` (15 min): checks ~30 min after upload, then 1.3x backoff (gap max 1 hour), up to 24 hours at most. If confirmed, the failure count resets; if rejected, the conversion is Failed + Google's reason + pause/alert. Every accepted request is checked, even if the sync failed later. If Google does not know the request (NOT_FOUND), it is closed at once. Retry / "Retry failed" for Failed ones.
- **New row types in the Events log (phase 6):** **Predicted value** events (label + badge, C9); `<order id>-x` **(retraction)** rows when a predicted lead becomes Lost/spam (Google value 0 restatement or legacy RETRACTION, SKIPPED on Meta); CTWA events `business_messaging` (C7); Shopify **Purchase** events and refund restatements (B9). Events for spam leads (C6) and abandoned forms (I3) are never sent.
- **Phase 8:** **"Store sale"** rows: Meta `Purchase` (`physical_store`) / Google `IN_STORE` uploads of offline sales (E6), event id `offline:<order>`.
**Setup needed:** Same as E2.
**How to test:** On sample the status is simulated; press Retry on a Failed row in Events.
**Limits:** How long Google keeps a status is not documented; we poll up to 24h (Google's documented max) and close NOT_FOUND at once.

### E5. Ad audiences (Meta Custom Audiences, Google Customer Match)
**What it is:** Make customer lists from leads/visitors and sync them to Meta and Google.
**Where to find it:** Conversions → **Ad audiences** card.
**How it works:**
- Presets: **Won customers**, **Qualified leads**, **Bad leads (exclude)**, **Visited pricing, no lead** (a site path such as `/pricing`, 1–180 days; only people who entered an email in a form).
- Sync every 6 hours (worker `audiences-tick` 30 min): only the difference (add/remove) is sent, max 100,000 members, in chunks of 5,000. 3 failures → pause. Google list membership 540 days; Gmail plus-suffix is normalized.
- **Rejected members:** if Google gives a record index, only that member is marked, left out of the size, and not sent again unless the details change. If it gives only a count, **verify search**: find the rejected member by halving the batch again and again with VERIFY requests (depth limit, 20/day per audience, never together with a sync). If the order of old uploads is not known, rebuild from the members added in the sync, otherwise log "unattributable" once.
- **Removal cap:** a rejected removal is dropped after 3 tries.
- **Consent:** for Google the same tickbox logic (E2).
**Setup needed:** Growth+ (`conversions_api`), `integrations:manage`/`leads:manage`, Meta/Google connection; for Google the Data Manager scope (E2).
**How to test:** Sample Meta account → an audience from the preset "Won customers" → Sync → sync log; make a Google one too and see the status in the log.
**Limits:**
- Meta's 100 minimum is **our own rule**.
- In verify search, existing Customer Match members are sent again; Google has not clearly written that this is "harmless" (Data Manager docs say not to resend succeeded records; DV360 docs say re-adding renews the membership). This must be confirmed with Google.
- Count-only rejected removals: the whole batch is retried; a member whose removal had already happened also uses one try.
- No sync has been done on a real Meta/Google account.

### E6. Offline sales import (store / POS / phone orders)
**What it is:** Bring sales from a shop, POS, billing software or phone orders into the app by file, API or Google Sheet. Each sale is matched to a lead, ad click or campaign (how sure the match is is saved as confidence). On a matched sale the lead becomes **Won** and the sale amount is added to the value. These sales count in Lead ROI, attribution and LTV (B9), and can also go to Meta/Google as offline conversions. Report: campaign-wise offline revenue, online vs offline split, match rate.
**Where to find it:** Sidebar → Analyze → **Offline sales** (`/w/<id>/offline-sales`). Developer API `POST /api/v1/workspaces/:workspaceId/offline-sales`. Zapier action **Record Offline Sale** (H6).
**How it works:**
- **File import (wizard):** CSV or XLSX (first sheet; papaparse / exceljs), up to 20,000 rows or 10 MB. (1) `POST /offline-sales/parse` → headers, 5 sample rows, mapping suggestion ("Bill No" → Order number, "Mobile" → Phone). (2) `POST /offline-sales/preview` → validates all rows (amount, date, future date, negative = returns are not imported, duplicates) + matches the first 50; nothing is saved. (3) `POST /offline-sales/import` → saves; "Save this mapping as": if the next file's columns match a saved mapping, it is applied automatically.
- **Fields:** Order number, date, amount (required); currency, email, phone, gclid, fbclid, coupon code, store/location (optional). Date Detect / D/M/Y / M/D/Y / Y-M-D; no timezone = workspace timezone; Excel serial dates too. In amount ₹, Rs, `1,00,000`, `2.499,50` all work.
- **Dedupe:** order number is unique per workspace; the same file again → nothing changes, the lead value is not added twice.
- **Privacy:** raw email/phone are not saved, only hashes: for matching (lowercase email, last 10 digits of phone); Meta (phone with country code); Google (email with Gmail dots and `+suffix` removed, `+91…` phone).
- **Matching (the surest one wins):**

  | Signal | Confidence |
  |---|---|
  | Order number = lead's CRM id / external id | 100% |
  | Phone + email both | 98% |
  | gclid / fbclid | 95% |
  | Email only | 90% |
  | Phone only | 85% |
  | Website visitor: same hashed email/phone, came from a paid ad within 30 days (that visit's gclid/fbclid too) | 70% |
  | Coupon code → campaign | 60% |

  A click id always tells the platform; if the tracked site saw that click with utm, the campaign too. If many leads match, the newest lead from before the sale.
- **Coupon codes:** Offline sales → "What happens to matched sales" → Coupon codes → code → campaign. Shopify discount-code links (B9) are counted too.
- **Lead update (default on):** through `changeLead` WON + value += amount (workspace currency); Activity, CRM write-back (C8) and the lead's Won conversion go the old way; audit says "Offline sales import". Off = nobody touches the lead.
- **Sending to Meta / Google** ("Send sales to Meta and Google", default off; Conversions destination on; plan `conversions_api`):
  - **Meta:** `Purchase`, `action_source: physical_store`, value + currency + `order_id`, hashed em/ph, `fbc` if there is an fbclid. Sales older than 62 days are not sent (Meta offline limit).
  - **Google:** click conversion if there is a gclid; otherwise hashed email/phone only with ad-data consent (`adConsentAt`, E2). Data Manager: `eventSource: IN_STORE`, `encoding: HEX`, `userData.userIdentifiers`; legacy: `userIdentifiers` (hashedEmail / hashedPhoneNumber).
  - **No double count:** if a sale matched a lead and the lead became Won, Google does not get a separate sale (the lead's Won is the conversion); Meta gets a separate `Purchase` (store) event (its name differs from the lead stage).
  - Every upload has a row in the Conversions log (E4): event id `offline:<order>`, source **"Store sale"**.
  - **Unmatched sales** only if "Also send sales that matched nothing" is on (Meta by hashed ids; Google only with consent).
- **Google Sheet:** "Add a Google Sheet" → link → Read columns → mapping → schedule (6 / 12 / 24 hours or only by hand). The Sheet must be "Anyone with the link can view"; only `docs.google.com`, redirects only to Google hosts. Worker `offline-sheets-tick` every 30 min; only new order numbers; errors are shown on the mapping ("isn't shared").
- **Developer API:** one sale or `{ "sales": [...] }` (up to 500), snake_case (`order_id`, `ordered_at`, `amount`, `email`, `phone`, `gclid`, `fbclid`, `coupon_code`, `location`) → `201 { import_id, created, duplicates, invalid, matched, leads_won, conversions_queued, errors: [{ index, message }] }`. Agency / a plan with API keys (A5).
- **Report** (`GET /offline-sales/report?from&to`): offline revenue, match rate, revenue joined to ads, online revenue, offline share, average sale; online vs offline split; campaign-wise offline revenue + spend + offline ROAS; "How sales were matched", "By store", latest sales.
- **LTV:** offline sales are in the orders/cohorts of LTV & true ROAS (B9); customer key is hashed email or phone; the first sale is `isFirstSale`. Unmatched offline sales are in MMM (D13) revenue.
- **Permissions:** viewing `data:view`; import/mappings/sheets `leads:manage`; settings `integrations:manage` (audit `offline_sales.settings_changed`). `offline_sales.imported` on every import.
**Setup needed:** Migration `20270114100000_offline_sales_utm_qr`, worker. To send: Meta dataset / Google destination on in Conversions; for Google, confirm consent for hashed data. No new env vars.
**How to test:**
1. Offline sales → Choose a file → CSV:
   ```
   Bill No,Date,Amount,Mobile,Email,Store
   B-1,2026-12-05,2500,<phone of some lead>,,Andheri
   B-2,2026-12-05,abc,,,Andheri
   ```
   Mapping → Check the rows → B-1 "Phone · 85%", B-2 "is not an amount".
2. Import → lead Won, value goes up (Leads). The same file again → "Skipped 2".
3. Turn on "Send sales to Meta and Google" (destination on) → a new sale → a "Store sale" row in the Conversions log.
4. API: `curl -X POST $API/api/v1/workspaces/<ws>/offline-sales -H "Authorization: Bearer ak_live_…" -H "Content-Type: application/json" -d '{"order_id":"API-1","ordered_at":"2026-12-05","amount":999}'`
- Tests: `test/integration/offline-sales.int.test.ts`; unit `packages/shared/src/offline-sales.test.ts`, `packages/core/src/offline-sales.test.ts`, `packages/connectors/src/offline-store-conversions.test.ts`.
**Limits:**
- Returns/refunds are not imported (negative amounts are rejected).
- Meta does not take sales older than 62 days; offline events older than 7 days are not sent again with "Retry failed" (check the Conversions log).
- A sale goes to Google only with a gclid or consent; Store Sales Direct (a separate Google product) is not used. This is the Enhanced conversions for leads / offline click conversions route.
- In LTV a Shopify customer and an offline customer are not treated as the same (different keys).
- A private Sheet cannot be read (no OAuth); only the first tab or the one in the link's `gid`.
- No upload has been done on a real Meta/Google account.
- **Docs:** [Meta offline events](https://developers.facebook.com/docs/marketing-api/conversions-api/offline-events) (`physical_store`, 62 days), [Data Manager events:ingest](https://developers.google.com/data-manager/api/reference/rest/v1/events/ingest), [Data Manager offline events](https://developers.google.com/data-manager/api/devguides/events/google-ads/offline/send-events), [Google Ads upload offline](https://developers.google.com/google-ads/api/docs/conversions/upload-offline).

---

## F. Site analytics

Sidebar → **Site analytics** (`data:view`). Tabs: Overview · Live · Funnels · Clicks & scroll · Problems & speed · Ads & leads · Returning · Forms · Recordings · Experiments · Install & goals. Website selector and date range at the top. Phase 8: a new channel **Offline (QR codes, print)**: if there is no click id and `utm_medium` is qr / offline / print / ooh / poster / flyer / hoarding, the visit goes to Offline, not Paid (F24). Links & QR codes (F23, F24) is on a separate page (Manage).

### F1. Add a website and install the tracker
**What it is:** Put a script on your website to track visitors.
**Where to find it:** Site analytics (the first time "Add the website you want to track") → **Install & goals** → "Add it to the website".
**How it works:** Name + domain → public key → snippet `<script async src=".../api/a.js?k=<key>" ...>` in `<head>`. The script sends visits, clicks, scroll, forms, errors, speed (`/api/collect`). Email/phone from forms only as a one-way hash; password/card fields are never read. "Remove this site" stops collection.
**Setup needed:** `integrations:manage` (Owner/Admin).
**How to test:** Add a site (domain `localhost` or a test domain) → put the snippet in a local HTML page (`http://localhost:4210/api/a.js...`) → open the page → the visit is in the Live tab.
**Limits:** The script takes data only from the site's own domain(s); for a local test the domain must match.

### F2. Overview, Live, Funnels
**What it is:** Visitors, page views, sources, campaigns, devices, top pages; "What to fix next" insights; Live (last 5 min); Funnel steps.
**Where to find it:** Tabs Overview, Live, Funnels.
**How to test:** Open the page with the snippet 2–3 times, also with UTM (`?utm_source=facebook`) → it shows in Overview. In Funnels, enter steps and "Show funnel".
**Limits:** -

### F3. Clicks & scroll heatmaps (per-ad filter)
**What it is:** Where people clicked on a page and how far down they scrolled.
**Where to find it:** Tab **Clicks & scroll** → choose a page, device (All/Desktop/Mobile/Tablet), **ad filter** (campaign or ad).
**How it works:** The visit's click id (gclid, fbclid, msclkid, ttclid, li_fat_id) or UTM is matched to a campaign/ad to filter the heatmap.
**How to test:** Click around the page, also with `?gclid=test` → change the filter and see.
**Limits:** The per-ad filter works only when the visit matches a synced ad.

### F4. Problems & speed
**What it is:** JS errors, page speed, broken parts.
**Where to find it:** Tab **Problems & speed**.
**How to test:** Put a JS error into a test page on purpose → it shows here.

### F5. Forms
**What it is:** Analysis of every form: which field people reached, how long they stayed, where they left.
**Where to find it:** Tab **Forms**.
**How it works:** Only field names are kept, not the typed text. Form submit is tracked automatically.
**How to test:** Fill half of a form on a test page and leave it; submit it once.

### F6. Recordings (session replay)
**What it is:** A screen-recording-like replay of a visit.
**Where to find it:** Tab **Recordings** (must be turned on); also in the lead panel.
**How it works:** Off by default. Typed text is always hidden; mask/skip attributes; deleted after 30 days; no recording on consent decline or Do Not Track.
**How to test:** Recording on → move around the page → open the recording in the list.
**Limits:** You must mention it in your privacy policy. For the AI summary see F21.

### F7. Returning (cohorts)
**What it is:** Whether visitors come back or not.
**Where to find it:** Tab **Returning**.

### F8. Ads & leads (attribution)
**What it is:** Which ads/channels brought leads; also money lost, ad vs page mismatch, Tag your ads, Calls & WhatsApp cards.
**Where to find it:** Tab **Ads & leads**.
**How it works:** A lead's hashed email/phone is matched to a visit to give credit to the ad/channel; won leads go to Meta (ad click) and Google (gclid).
**How to test:** Open the page with UTM/gclid → enter an email in the form and submit → send a lead with the same email (from C3) → the credit is here.

### F9. Multi-touch attribution (8 models + paths)
**What it is:** Split the credit across all visits before a lead.
**Where to find it:** Ads & leads → "Credit across every visit" (Channels/Campaigns) and "Paths to a lead".
**How it works:** Rule models: **First**, **Last**, **Linear**, **Time decay** (7-day half-life), **Position** (U-shape), **Last non-direct**. Data-driven: **Markov** and **Shapley** (F22).
**How to test:** Two different UTM visits from one visitor, then a lead → change the model and see the credit change.

### F10. Lead journey
**What it is:** All visits/touches of one lead in a timeline.
**Where to find it:** Leads → open a lead → journey section.

### F11. UTM tag builder and untagged ads
**What it is:** Make the right UTM for ads, and see which live ads have no tag.
**Where to find it:** Ads & leads → **Tag your ads** ("Live ads that need tags" / "Every live ad is tagged"); Install & goals → **Tag builder**.
**How it works:** Paid visits without UTM, live ads with broken tags; platform macros (LinkedIn and Snapchat macros as per their docs).
**How to test:** Make a URL with the Tag builder, copy it and open the page → it shows in the campaign column.
**Limits:** Naming rules, ValueTrack templates, short links and the check of live ads' final URLs are in F23 (Links & QR codes).

### F12. Call and WhatsApp tracking
**What it is:** Join call/WhatsApp link taps and real calls to visits and leads.
**Where to find it:** Install & goals → **Call tracking**; report Ads & leads → **Calls & WhatsApp**.
**How it works:** `tel:`/WhatsApp link taps are events automatically (`call_click`, `whatsapp_click`), and you can make goals from them. Tracking-number pool (max 25): the number on the site changes by traffic source. Provider webhook `POST /api/inbound/calls/<token>` (Exotel, Knowlarity, Twilio, generic; Exotel Passthru GET too). A call is joined to the visit that saw that number in the last 1 hour. Lead from calls → conversion (E1).
- For provider account connect, recording, AI scoring and the Calls page see C10; C10's "Website pool" numbers join this same list.
**Setup needed:** Numbers from a call provider + the webhook URL in the provider.
**How to test:** Tap a `tel:` link on the page → event; send a sample call log to the token URL with curl.
**Limits:** Knowlarity docs were only partly verified. If Exotel's POST status callbacks have a time without a timezone, server time is used. Calls to the main number are not joined to a visit. No real provider account was used.

### F13. Experiments (A/B tests)
**What it is:** Change text on a page, hide an element, change a link: variants A–D.
**Where to find it:** Tab **Experiments** → A/B tests.
**How it works:** Status Draft/Running/Paused/Stopped; max 20 per site; goal (form_submit, call_click, whatsapp_click or a page goal); Bayesian result, a winner at 100+ visitors and 95% probability. The page stays hidden for max 0.3 sec while a variant is applied. No code is added.
**Setup needed:** `campaigns:edit`.
**How to test:** On a test page, make a test that replaces the text of a heading → Running → open in incognito → the variant shows.
**Limits:** The script is async, so applying a variant before paint depends on script timing. Variants apply before consent, but nothing is recorded until consent is given. The A/B test tab of landing pages (I1) also creates its test here, on a custom domain too.

### F14. Install & goals: goals, consent
**What it is:** Goals (a thank-you page or an event such as `form_submit`), custom events (`ashniva("event", ...)`), consent mode.
**Where to find it:** Tab **Install & goals** → Goals, consent instructions, Automatic actions, Share with your client.
**How it works:** With the consent attribute the script does not record until `ashniva("consent", true)`; with one more attribute the script shows an accept/decline banner itself. The settings for Google Consent Mode v2 (I4) and abandoned forms (I3) are in Landing pages → **Forms and consent**.
**How to test:** Add the consent attribute → no visits come without accept → they come after accept.

### F15. Linked domains (cross-domain)
**What it is:** One visitor on two domains (such as site + checkout) is counted as the same person.
**Where to find it:** Install & goals → **Linked domains** (max 10).
**How it works:** Links/forms to a linked domain get a small code `_ash` (valid 2 min); the new page removes it from the address at once. The server-signed token comes from a public endpoint.
**How to test:** Link two local hostnames (such as `a.test`, `b.test`) and click between them → one visitor.
**Limits:** Linker tokens come from a public endpoint (valid ≤30 min, only on the site's own domains).

### F16. Server-side / first-party tracking (proxy secret, snippets)
**What it is:** The script and data go through a path on your own domain (such as `/_a`), so that ad blockers/Safari limits block less.
**Where to find it:** Install & goals → **Server-side tracking** → section "1.": path, snippets **Nginx**, **Apache**, **Cloudflare Worker**, **Vercel / Next.js**; proxy secret; or the proxy's fixed IPs.
**How it works:** The proxy forwards `a.js`, `r.js`, `collect` and sends the **proxy secret** in a header, so the real visitor IP is known. First-party cookie `_ash_vid`. The secret is shown once; making a new one stops the old one.
**Setup needed:** Proxy config on the site's server/CDN.
**How to test:** Run the snippet on a local Nginx → visit with the new tag → it shows in Live.
**Limits:** The Nginx, Apache and Worker code was tested locally; the Worker ran on Node, not on real Cloudflare. Next/Vercel rewrites cannot send the secret header, so the visitor IP stays unknown there.

### F17. Server events endpoint
**What it is:** Your backend sends pageview/lead/purchase itself.
**Where to find it:** Server-side tracking → "2. Events from your server".
**How it works:** `POST /api/collect/server` with the secret, max 50 events, `_ash_vid` cookie, IP, browser; they are counted like the script's events and go to Meta too (F18). `GET /api/collect/id` gives the visitor id.
**How to test:** Run the card's example curl → the event shows in Overview.
**Limits:** Keep the secret only on the server.

### F18. Website events to Meta
**What it is:** Website leads, purchases, sign-ups, call/WhatsApp taps sent from the server to a Meta dataset.
**Where to find it:** Server-side tracking → "Send website events to Meta."
**How it works:** With hashed email/phone, Meta browser ids, click id. Only one Meta lead per visit (also across batches).
**Setup needed:** The Meta dataset from E1.
**How to test:** Turn it on → submit a form on a test page → the Conversions/Events count goes up (simulated on sample).
**Limits:** For Pixel/server dedupe the page must give the same `eid` (eventId) to both the pixel and us. If the auto lead row was already sent (after 5 min) and the page's own lead arrived later, Meta can count two.

### F19. Bot and spam filtering
**What it is:** Crawlers, automated browsers, bursts from one address and referrer spam are kept out of the numbers.
**Where to find it:** The filter section of the Server-side tracking card (referring sites, team IPs, max 50); a "filtered" note on Overview.
**How it works:** The burst counter is in Redis; bot counts are by local day.
**How to test:** Exclude your own IP → new visits are not counted.

### F20. AI weekly summary
**What it is:** An AI summary of the site's week, in English.
**Where to find it:** Site analytics → Overview → AI summary card (Regenerate).
**How it works:** Regenerate 5 times a week, 60 sec cooldown; the summary and site alerts can also go to a WhatsApp channel.
**Setup needed:** AI key + tokens; `campaigns:edit` for Regenerate.
**How to test:** Press Regenerate. There is no language option now; the summary is always in English.
**Limits:** There is no AI key on local, so it will not run live.

### F21. AI summary of recordings
**What it is:** The **What happened** box under a recording: (1) what this visitor did and where they got stuck, (2) "Why people leave <page>", from that page's recent recordings together.
**Where to find it:** Site analytics → Recordings → choose a recording → **Summarize visit** and **Explain this page**. There is no language toggle now; the text is in English.
**How it works:**
- **Facts, not typed text:** only counts from rrweb (clicks, scrolls, inputs, longest idle time); input text is never read. Steps from site events: pages, rage/dead clicks (selector), JS errors, form start/field/error/submit (only field names), calls/WhatsApp. Emails and long numbers are masked.
- **One visit:** summary + 0–4 "stuck points"; cached per recording (`SiteReplaySummary`), and there is no language choice to change now.
- **Page:** max 40 recordings from the last 30 days: how many left from there, median time, scroll, rage/dead clicks, errors, the form field where people got stuck, device split → 2 sentences + 2–5 reasons + 1 fix; cached 24 hours.
- **Even without AI:** if there is no key/plan/tokens or the AI fails, a rule-based summary (source "RULES"), not an error. With AI, tokens `replay.summary` / `replay.pageSummary`.
- **Regenerate** only `campaigns:edit` (Manager+), once a minute (429); viewing `data:view`. Another workspace's site → 404.
**Setup needed:** Tracking + Session replay on. For AI: AI key + `ai_assistant` + tokens (otherwise the rules summary).
**How to test:** A "Frustrated" recording → **Summarize visit** → "Started the form but stopped at the …" → **Explain this page** (the text is in English; there is no Hinglish toggle now). Test: `test/integration/replay-summary.int.test.ts`.
**Limits:** The page summary is for the recording's last page (or first page); you cannot choose the path yourself in the UI. Only visits with recordings are counted.

### F22. Data-driven attribution (Markov, Shapley)
**What it is:** Along with the 6 rule models, two models that learn from your own data how much credit each channel/campaign should get.
**Where to find it:** Ads & leads → "Credit across every visit" → model picker → **Data-driven (Markov)** / **Data-driven (Shapley)**. Also on the client share link (G1).
**How it works:**
- Paths: the visits before leads (converting) **and** the non-lead visitors of that period (non-converting, from site sessions), by Channels or Campaigns.
- **Markov (removal effect):** chain start → channel → … → lead / no lead; how much the chance of a lead falls when a channel is removed = its credit ("a channel gets credit for the leads that would be lost if it were taken away").
- **Shapley:** each channel's fair share: how much it adds on average across every combination of the other channels. Exact for ≤10 channels, 2,000 random orders for more (seeded, same answer); negative → 0.
- Each lead's credit is split among the channels in its path using the learned weights, so the Leads/Qualified/Won/Won value columns work the same. More than 24 campaigns → the rest are "Other".
- **Minimum data:** 20 traced leads and 2 channels/campaigns, otherwise "Data-driven models need at least 20 leads with tracked visits in this period; there are 5 so far…" (paths/totals still show). Math in `packages/shared/src/data-driven-attribution.ts`.
**Setup needed:** Site tracker + forms with email/phone (like F8), plenty of leads.
**How to test:** Ads & leads → "Data-driven (Markov)" → a message with fewer than 20 leads; with more, "Learned from X paths that ended in a lead and Y that didn't" + table.
**Limits:** Non-converting paths come only from visitors in the chosen date range (max 150,000 page views are read). The lead journey (F10) has no data-driven credit, only rule-based.

### F23. UTM link builder, naming rules and short links
**What it is:** Make tagged links from the workspace's naming rules (allowed values of each field, lowercase only, separator `_` / `-` / `.`) and platform templates (Meta `{{campaign.name}}`, Google ValueTrack `{campaignid}` / `{keyword}` / `{lpurl}`), a Google tracking template and final URL suffix. A check of live ads' final URLs. Short links (`/l/<code>`) count clicks and redirect only to the workspace's own sites. Bulk CSV too. (The old Tag builder / untagged ads card of F11 also stays.)
**Where to find it:** Sidebar → Manage → **Links & QR codes** (`/w/<id>/links`): tabs Builder, Short links, QR codes (F24), Check ads, Naming rules.
**How it works:**
- **Builder:** page address → template (built-in UTM presets or saved) → utm fields. On blur they are cleaned by the rules ("Diwali Sale" → `diwali_sale`); placeholders (`{…}`, `{{…}}`) are not touched. Values that break a rule are red (not allowed, capitals, wrong separator, required missing). Output: tagged address, Google/Microsoft tracking template (`{lpurl}?utm_…`), final URL suffix, with copy buttons. "Save as template" goes to the workspace settings.
- **Naming rules** (`PUT /utm/settings`, `campaigns:edit`; audit `utm.settings_changed`).
- **Redirect allowlist (no open redirect):** the destination can only be the workspace's tracked sites (F1 domain + F15 linked domains), verified landing domains (I1), the app's own host, and "Also allowed" domains (Owner/Admin only, `integrations:manage`); subdomains too. Only http/https; `user@host`, `javascript:`, `acme.com.evil.com` are rejected. Checked when creating **and on every visit**: if the site is removed, the link gives 410.
- **Redirect:** web `/l/<code>` → API `/api/public/l/<code>` (with the browser host) → `302`, `Cache-Control: no-store`, `noindex`; archived `410`, wrong code `404`. Bots and link previews (WhatsApp, facebookexternalhit, Slack…) are not counted; daily counts in `short_link_daily`. It is mounted before the portal host guard, so it also works on the agency's verified **portal domain** (G4), where only that org's links work.
- **Check ads** (`GET /utm/audit`): final URL of active ads: missing, invalid, http, utm mistakes, broken naming rules, or the page is not on a tracked site.
- **Bulk CSV** (`POST /links/bulk`, 500 rows): `name, destination, source, medium, campaign, content, term, kind (LINK/QR), location, code`; errors with the row number.
- Permissions: viewing `data:view`, creating/changing `campaigns:edit`. Audit `short_link.created`, `short_link.updated`, `short_link.bulk_created`.
**Setup needed:** Migration `20270114100000_offline_sales_utm_qr`. Optional `SHORT_LINK_BASE_URL` (such as `https://go.example.com`, pointing at the web app; empty = `WEB_URL`). For links on a portal domain choose the "domain".
**How to test:**
1. `acme.com` site in Site analytics → Links & QR codes → Builder → `https://acme.com/offer` + Meta template → **Make short link**.
2. Short links → the address in a browser → acme.com, clicks 1.
3. Destination `https://evil.com` → error.
4. Naming rules: medium allowed `cpc, qr` → `banner` in the builder → red issue.
- Tests: `test/integration/short-links.int.test.ts`, `packages/shared/src/short-links.test.ts`.
**Limits:**
- The destination can be changed only to something in the allowlist.
- Clicks do not separate unique visitors (every real click is counted).
- You handle the DNS / hosting of a custom short domain yourself.
- The audit looks only at the synced `finalUrl`; account/campaign level tracking templates are not read from the platforms.
- **Docs:** [Google Ads ValueTrack](https://support.google.com/google-ads/answer/6305348).

### F24. QR codes (for offline ads)
**What it is:** Every QR points to a tracked short link (F23, with UTM); SVG or print-size PNG, optional logo in the middle, error correction L/M/Q/H. Scans are shown per QR and per place (location label), and Site analytics has a new **Offline** channel.
**Where to find it:** Links & QR codes → Builder → fill "QR place" → **Make QR code**; **QR codes** tab → Open.
**How it works:**
- Default tags: `utm_medium=qr`, `utm_source=offline`, `utm_content=<place>` (cleaned by the naming rules); tags you fill in take priority.
- **Offline channel (Site analytics):** no click id and `utm_medium` qr / offline / print / ooh / poster / flyer / hoarding → the visit goes to **Offline (QR codes, print)**, not Paid.
- **Drawing:** SVG from `qrcode`; PNG from `sharp` at 300 dpi. Print sizes: sticker 2.5 cm, flyer 4 cm, poster 10 cm, standee 20 cm, hoarding 60 cm (150 dpi). SVG at any size.
- **Logo:** PNG/JPG, 512 KB, in our own storage. The logo covers ~22% of the middle, so error correction becomes **H** (30%) automatically.
- Colour (dark/light) and error correction from the QR panel; the panel has a chart of the last 90 days of scans.
- Downloads: `GET /links/:id/qr.svg?download=1`, `GET /links/:id/qr.png?size=flyer&download=1`.
**Setup needed:** Same as F23; file storage for the logo (local disk or S3).
**How to test:**
1. Builder → QR place "Andheri station" → Make QR code.
2. QR codes → Open → Print size "Poster" → PNG download.
3. Scan with a phone (on local set `SHORT_LINK_BASE_URL` to the LAN IP) → Scans 1; **Offline** in Site analytics → Channels.
4. Upload a logo → error correction H, logo in the middle.
**Limits:**
- Only real browser user-agents are counted; some scanner apps open a preview first (treated as a bot).
- PNG max hoarding (60 cm, 150 dpi); use SVG for bigger prints.
- The logo cannot be in SVG format.

---

## G. Clients and saving money

Agency client work (onboarding, updates, approvals, tasks, billing) is in [J. Agency operations](#j-agency-operations).

### G1. Client share links (reports + lead feedback)
**What it is:** A client sees visits, ads & leads, problems, forms, returning on one link without logging in; marks leads good/bad and comments.
**Where to find it:** Install & goals → **Share with your client**; client page `/share/<token>`.
**How it works:** Recordings, the live feed and individual lead details are never shown; name/contact are hidden in lead feedback. Closing the link ends access. Data-driven attribution models (F22) are shown too. For a branded portal with login, see G4.
**How to test:** Make a link, lead feedback on → open in incognito → mark one lead "bad" → it shows in the app.

### G2. Weekly client email
**What it is:** Every Monday 9:00 (workspace timezone) the client gets visitors, leads, what to fix and the report link.
**Where to find it:** Install & goals → Automatic actions → "Weekly email to your client" (max 5 emails).
**How it works:** In a workspace where Client updates (J2) are on by email, this email is **skipped** (no double email); the J2 update also tells the website visitors.
**Setup needed:** Email.
**How to test:** Enter an email → check the API log after Monday's tick.

### G3. Ad-money protection (site guard, money lost, ad vs page mismatch)
**What it is:** Stop ads if the landing page breaks; how much money went to website problems; whether the ad's text matches the page.
**Where to find it:** Install & goals → Automatic actions → "Pause ads when their page breaks"; Ads & leads → "Money lost to website problems", "Do the ads match the page?".
**How it works:** If form submit stops working or errors appear on a page, the campaigns that land on that exact page are paused + the team is alerted (turn them back on from Campaigns). Mismatch reads the page's real text with an SSRF-safe fetch (pinned to the checked address).
**How to test:** Guard on → generate errors on a test page → sample campaign paused + alert.
**Limits:** Money lost is an estimate.

### G4. White-label client portal
**What it is:** An agency gives its clients a portal on its own domain (such as `reports.agency.com`), with the agency's logo, colours, favicon, app name, email sender name and support contact. The client logs in and sees only a curated dashboard of their workspace(s): spend, leads, CPL, Lead ROI, website summary, website reports like the share link and lead feedback, with the cards the agency chooses.
**Where to find it:** Settings → **Client portal** (Owner/Admin, `org:update`). Client: `https://<agency domain>/` (login `/login`, email link `/magic`).
**How it works:**
- **Branding:** logo/colour from Settings → Branding (A5); in the portal card app name, accent colour, favicon (PNG/JPG, 512 KB), sender name, support email/link. The manifest `/api/portal/manifest.webmanifest` is branded too.
- **Domain:** DNS `TXT _ashniva-portal.<domain>` = `ashniva-portal-verify=<token>` and `CNAME <domain> → <app domain>` → **Check DNS**. Max 5 per org; nobody can take another org's verified domain. One host is either a portal or a landing domain (I1), not both.
- **Org from host:** the portal is identified from the Host (web → API `X-Forwarded-Host`). On a portal domain the API serves **only `/api/portal/*`**: main app endpoints, `/api/auth/*` and other orgs' share links give 404; web `proxy.ts` sends every page to `/portal/*`.
- **Login:** password or email link (15 min, once, same host + org). Only org members who have a portal workspace; others get "Incorrect email or password". Rate limit 100 tries/IP and 10/email per 15 min. The agency can **Send sign-in link**.
- **Host-bound sessions:** a session is tied to host + org; 401 on another portal domain, on the main app (`/api/auth/me`, `/api/workspaces/...`) and on the main refresh. A main app session does not work on the portal. Removing a domain ends its sessions and unused links.
- **Who sees what:** a workspace only when the agency turns it **on**; Client/Manager/Analyst only assigned ones, Owner/Admin (preview) all. Cards: Ad spend, Leads, Cost per lead, Lead ROI, Website summary, Website reports (overview, ads & leads, returning, forms, problems; never recordings/live/lead details), Lead feedback (name/contact hidden; does not override the team's decision). Every card is checked on the server.
- **Emails** go in the agency's name (the address stays `EMAIL_FROM`), logo and colour.
- **Plan:** `white_label` (Agency, Trial). Removing "Powered by Ashniva Ads" is **Agency only**. Lock / trial ended → "isn't available".
- **Phase 7 nav:** with Dashboard, **Approvals** (`/approvals`, J3), **Requests** (`/requests`, J5), **This month's goals** card (J2), **Invoices** card (J7, if the agency turns on "Show invoices in the client portal"). The onboarding link (J1) also works on the portal domain at `https://<domain>/onboard/<token>` (no login; `/api/portal/onboarding/*`). To send/show approvals and requests, the workspace must be on in the portal.
- **Phase 8 nav:** **What we changed** (`/changes`, J13), **Reviews** (`/reviews`: feedback survey J12 + shared meeting decks J14), on home the **Media plan · <month>** card (J9, only the current month, if spend / cpl / leadRoi are in the widgets); media plan approvals are also in **Approvals**. Feedback links `https://<domain>/feedback/<token>` and short links `/l/<code>` (F23) also work on the portal domain (only for that org).
- **TLS:** `GET /api/portal/tls-ask?domain=` returns 200 only for verified portal (and landing, I1) domains: Caddy on-demand TLS (`deploy/Caddyfile`); certbot on nginx (DEPLOY.md → "Client portal custom domains").
**Setup needed:** Agency/Trial; Branding; DNS (TXT + CNAME); HTTPS (Caddy or nginx + certbot); give clients the **Client** role + a workspace from Team. Email (otherwise the link is in the API log). Optional `APP_HOSTS` (the app's own hosts that must never be treated as a portal).
**How to test:** Demo (Agency) → Settings → **Client portal** → "Portal is on" → domain `acme.localhost` → **Check DNS** (on local `.localhost` verifies without DNS; not in production) → in "What each client sees" choose "Ashniva Retail" + cards → invite a Client from Team + assign → `http://acme.localhost:3300` → branded login → only the chosen workspace. "Email me a sign-in link" → `/magic?token=...` in the log. Isolation: `http://acme.localhost:3300/w/<id>/overview` → portal 404; the portal session does not work on `http://localhost:3300`.
**Limits:**
- On nginx the certificate for a new domain is manual (certbot); automatic on Caddy.
- The portal is web only; no push notifications for clients.
- If one client is a member of two agencies, there is a separate login on each portal.
- The favicon replaces the file-based app icon on the client side (just after page load).
- The Caddy/nginx TLS config was made from the docs, not checked on a real domain.

---

## H. Data and platform

### H1. Data exports (Google Sheets, BigQuery)
**What it is:** Data in Google Sheets or BigQuery every day.
**Where to find it:** Integrations → **Exports** → "Sign in with Google".
**How it works:** Datasets: campaign_daily, leads, site_daily, lead_roi. Daily at ~6; Sheets the last 90 days, BigQuery 3 days (90-day backfill the first time), catch-up after a pause and days whose leads changed later are sent again. Lead names/email/phone only with the tickbox. 3 failures → pause. "Export now", run log. This Google sign-in is separate from the Ads login (different scopes).
**Setup needed:** Growth+ (`scheduled_reports`), `integrations:manage`. On the server `GOOGLE_EXPORT_CLIENT_ID` / `GOOGLE_EXPORT_CLIENT_SECRET` (otherwise the Google Ads client is used), redirect `<WEB_URL>/api/oauth/google-export/callback`, Sheets, Drive and BigQuery APIs on in the Cloud project.
**How to test:** Without keys the card shows "Google exports aren't set up on this server yet", which is correct. With keys, make a Sheet export → Export now.
**Limits:** No real Sheets/BigQuery account was used.

### H2. Central Control / Theme Studio embedding
**What it is:** So that Ashniva's Central Control can theme this site and frame it in Theme Studio.
**Where to find it:** `apps/web/app/layout.tsx` (loader script), `apps/web/next.config.ts` (`frame-ancestors`).
**How it works:** In production the loader script of `control.ashniva.com` is in the head; `control.ashniva.com` is in `frame-ancestors` (and `localhost:3200` in dev).
**Setup needed:** On local it loads only when `NEXT_PUBLIC_CONTROL_INSTALLATION` is set (the installation rejects localhost).
**How to test:** The tester copy runs in production mode, so the loader script should be visible in the page source; test Theme Studio with the Central Control team.
**Limits:** -

### H3. Deployment
**What it is:** Running it on the live server.
**Where to find it:** `DEPLOY.md`, `docker-compose.yml`, `deploy/nginx.conf`.
**How it works:** Web (3100), API (4100), worker, migrate + Postgres + Redis. Option A: Docker on one server (behind an existing nginx, or `--profile caddy`). Option B: managed (Railway/Render/Vercel + Neon/Upstash). Option C: plain VPS + PM2. Only web is public; `/api/*` is proxied to the API.
**Setup needed:** `.env` secrets, `SUPER_ADMIN_EMAILS`, HTTPS, platform redirect URLs, Razorpay webhook, email, backups. Do not run the seed on production.
**Limits:** Privacy/Terms are drafts and need legal review.

### H4. Background jobs (worker)
| Job | When |
|---|---|
| sync-all / sync-active | 180 min / 30 min (default) |
| lead-sla-tick (C5), hooks-tick (H6) | 1 min |
| rules-tick, reports-tick, conversions-tick, crm-tick (C8; per connection `crm-sync` job) | 5 min |
| pull-tick (reading a CRM's API, each source at its own interval) | 1 min |
| lead-scoring-tick (C9), calls-tick (C10; a `call-ai` job for each call) | 10 min |
| spend-tick, data-manager-tick, exports-tick, client-updates-tick (J2), onboarding-tick (J1) | 15 min |
| audiences-tick, digest-tick, site-weekly, shopify-tick (B9), client-work-tick (J6) | 30 min |
| anomaly-tick, optimization-tick (D8 optimizers + reports, D9 geo tests start/end), billing-tick (J7) | 60 min |
| site-retention, fx-refresh, fatigue-tick (B8) | 6 hours |
| lead-scoring-train (C9) | daily 02:30 (server time) |
| **Phase 8:** measurement-tick (D11 GA4/Search Console sync + backfill, D13 MMM stuck runs + weekly refresh), offline-sheets-tick (E6) | 30 min |
| media-plan-tick (J9 pacing alerts), client-health-tick (J11 scores, J12 surveys, J14 stuck decks) | 60 min |
| competitors-tick (B12) | 2 hours |
| creative-tags-tick (B11 auto-tag) | 6 hours |
| competitors-digest (B12) | Monday 03:30 UTC (09:00 IST) |
| On-demand jobs: `creative-tags` (B11), `search-analytics-sync` (D11), `mmm-run` (D13), `meeting-deck` (J14) | when queued |

### H5. Looker Studio connector
**What it is:** An Ashniva data source in Looker Studio: campaigns by day, leads, website traffic by day, Lead ROI.
**Where to find it:** Repo `integrations/looker-studio/` (`appsscript.json`, `Code.gs`, README). API `/api/v1/workspaces/<id>/looker/{campaign_daily,leads,site_daily,lead_roi}`.
**How it works:** Apps Script **Community Connector**, auth KEY: Developer API key (`ak_live_…`, A5), checked with `/api/v1/me`. Config: workspace id, dataset, "Include lead contact details" (default off), optional API address. Endpoints are read-only, limited to the key's org, `from`/`to` (max 3 years), `page_size` (max 5,000), `cursor` → `next_cursor`; on 429 wait 2 sec and retry. In `leads`, name/email/phone only with `include_pii=true`. Money in the workspace currency when FX exists (`currency` column). The same key check as the public API: Agency (`public_api`), revoked 401, locked 402, 120 req/min.
**Setup needed:** Developer API key; both files in an Apps Script project, `urlFetchWhitelist` / `DEFAULT_BASE_URL` pointing at your API, Deploy → Looker Studio deployment id (README).
**How to test:** `test/integration/looker-api.int.test.ts`; curl `-H "Authorization: Bearer ak_live_…" "http://localhost:4210/api/v1/workspaces/<id>/looker/campaign_daily?from=2026-10-01&to=2026-10-31&page_size=2"` → `data` + `next_cursor`. A real Looker Studio needs a public tunnel.
**Limits:** `site_daily` visitors are unique only within one day. The connector is not published in the Google Partner gallery (you have to make your own deployment).

### H6. Zapier / Make (REST hooks, polling, actions)
**What it is:** Send events to Zapier/Make and let them create/change leads. Events: `lead.created`, `lead.status_changed`, `lead.won`, `conversion.sent`, `alert.fired`. Actions: **Create lead**, **Update lead status**, **Record Offline Sale** (phase 8, E6).
**Where to find it:** API `/api/v1/hooks` (POST subscribe, GET, DELETE `/hooks/:id`), `/api/v1/events/:event` (polling), `POST /api/v1/workspaces/:id/leads`, `PATCH /api/v1/leads/:id/status`, `GET /api/v1/me`. Zapier app `integrations/zapier/` (`zapier-platform-core` 19.3.0), Make guide `integrations/make/README.md`.
**How it works:**
- **Subscribe:** `{target_url, event, workspace_id?, source?}`; the URL must be https + public (private IP/localhost not allowed), saved encrypted; the signing **secret is shown once**. Max 100 active per org.
- **Events:** the worker `hooks-tick` reads new rows after the cursor every minute (leads, status changes, Won, SENT conversions, notifications); the old code path is unchanged. Stable event id (such as `lead.won:<lead id>`), once per subscription; an alert is one event (however many recipients).
- **Delivery:** JSON `{id, event, occurred_at, workspace_id, data}`, headers `X-Ashniva-Timestamp`, `X-Ashniva-Signature: sha256=<HMAC("<timestamp>.<body>")>`, `X-Ashniva-Event`, `X-Ashniva-Delivery`. Redirects are not followed, private addresses are checked through DNS. Retry 1, 5, 30 min, 2 h, 6 h (6 attempts) → FAILED. **410 Gone** / 100 failures in a row / key revoke = turned off. Nothing is sent on plan lock/downgrade.
- **Polling:** `GET /events/lead.created?workspace_id&limit` newest first (30 days), for the Zapier "Test trigger".
- **Create lead:** the C3 intake (`ingestLeads`), with the internal source "Zapier / Make (Developer API)" created automatically (not counted in the limit of 20, C3); same id/email/phone → update; spam, routing, conversions all work the same way. **Update lead status:** like the app's PATCH (audit `via: API key <name>`, first contact, conversions, value).
- The hook payload has the lead's name/email/phone (the receiver is the org's own Zap).
**Setup needed:** Agency + Developer API key; worker (`hooks-tick`). Zapier app: `cd integrations/zapier && npm install && npx zapier-platform-cli@19 push`.
**How to test:** `test/integration/zapier-hooks.int.test.ts`; `cd integrations/zapier && node --test test/`. By hand: webhook.site → `POST /api/v1/hooks` (README) → test lead → signed JSON within a minute.
**Limits:** Events are at most ~1 minute late (polling based). The Zapier app is not published/reviewed on Zapier. Make has no native app (Webhooks + HTTP modules). `lead.status_changed` also arrives when a note or value changes (check the status field of the payload).

---

## I. Landing pages, forms and consent

### I1. Landing pages and form builder
**What it is:** Fast landing pages for ads, built from blocks: Hero, Text, Image, Features, Testimonials, FAQ, Form, Call to action, WhatsApp button, Call button. When the form is filled in, the lead goes straight to **Leads** (source "landing page", form = the page name).
**Where to find it:** Sidebar → **Landing pages** (`/w/<workspace>/pages`) → editor (`/pages/<id>`). Public: `https://<app>/p/<workspace pages address>/<page>`.
**How it works:**
- **Editor:** blocks list (edit, ↑/↓, delete, "+ Block") + live preview **Desktop / Phone** (375px), in a sandboxed iframe from the API's real renderer. Tabs **Blocks**, **Design** (colour, background, font — System/Serif/Inter/Poppins/Montserrat/Lato/Noto Sans with Hindi — corners), **SEO & tracking**, **A/B test**. **Save** = draft; visitors see what was **Published** ("Unpublished changes" badge); **Unpublish** = 404.
- **Server-rendered:** `GET /api/public/pages/render` plain HTML (no React bundle, only a small form script + tracker); web route `app/p/[site]/[slug]/route.ts` pass-through; 60 sec cache.
- **Safety:** the team's text is always escaped; links only `https://`, `http://`, `/path`, `#section`, `tel:`, `mailto:`; images are uploads (PNG/JPG/WebP/GIF checked from the bytes, 5 MB) or `https://`. Strict CSP (nonce + `strict-dynamic`, `object-src 'none'`, `base-uri 'none'`).
- **SEO/OG:** title, description, og:image (otherwise the hero), canonical, **noindex** (meta + `X-Robots-Tag`).
- **Tracker auto-install:** link a tracked site → the script is added by itself; the collector treats events from our page hosts (and verified custom domains) as that site's. Optional **cookie banner**, **Google tag ID** (G-/AW-), **GTM ID**.
- **Forms:** Name, Phone, Email, Choice list, Text, Consent checkbox, Hidden (from `?param=`). UTM and click ids (`gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`, `ttclid`, `li_fat_id`) with every lead (from the address, otherwise first touch); `utm_campaign` = the lead's campaign (Lead ROI), `gclid` → Google offline conversions. Thank-you message or redirect.
- **Lead intake:** through `ingestLeads` from the internal source **"Landing page"** (kind `LANDING`, the key is never shown). Dedupe, conversions queue and history are all the same; the same person again = update. This source is not in the CRM & website leads list, cannot be rotated/removed from there (404), and is **not counted in the 20 source limit** (C3).
- **Spam protection (always on):** honeypot `website` (a bot gets "thank you", nothing is saved), signed render time (less than 3 sec = 429 "That was quick", 24 hours old/fake = 400 "reload"), rate limit (10/min, 60/hour per IP), every answer checked on the server (phone normalize, email, choice list).
- **Custom domain:** **Your own domain** card (max 5), `CNAME offers.brand.com → <app host>` (or `LANDING_CNAME_TARGET`). Proof: **TXT** `_ashniva.offers.brand.com` = `ashniva-verify=<token>` ("Check TXT record"), or **HTTP** file `http://offers.brand.com/.well-known/ashniva-verify.txt` before the CNAME ("Check file"; public IP only, redirects not followed, 5 sec). Web `proxy.ts` (`lib/landing-proxy.ts`): `/` → the domain's **Home page**, `/<slug>` → page. The portal domain is checked first; one host is portal or landing, not both (G4).
- **HTTPS:** Caddy `ask` (`/api/portal/tls-ask`) returns 200 for verified portal **and** landing domains, with no change in the Caddyfile; on nginx use certbot (DEPLOY.md → "Landing pages on clients' own domains").
- **A/B test:** when the page is published + a site is linked: variant B = new text for any block's heading/button (`[data-block="<id>"] [data-part="heading|button"]`) or another published page (split URL). Test in Site analytics → Experiments (F13) (goal: form sent), "Start test". **On custom domains too:** the script also gets custom-domain addresses (`TrackerExperiment.a`, `landingAddressMap`, verified domains only). Same variant (visitor id + test id hash), same `exp` tag, results in one test; on a custom domain the split URL variant is at `/<other-slug>` (with the query string). After a domain is verified/deleted it reaches the script within ~30 sec (cache).
- **Permissions:** view `data:view`; create/publish/domains `campaigns:edit`. Audit `landing.*`.
**Setup needed:** Nothing (site link is optional). Custom domain: DNS + HTTPS; if `APP_HOSTS` is set on the production web, there is no host lookup for those.
**How to test:** Tester copy → **Landing pages** → **New page** ("Diwali offer", tracked site, "Lead form page") → change the heading, add Testimonials + ↑, change Design, **Phone** toggle; `<script>alert(1)</script>` in the heading → shows only as text. **Publish** → **View live** + `?utm_source=facebook&utm_campaign=diwali&gclid=test123` → wait 3 sec, then fill the form → in Leads with source "landing page", campaign "diwali". Before 3 sec → "That was quick!"; fill the `website` field from DevTools → thank you, but no lead. Domain `offers.localhost` → **Check TXT record** (local `*.localhost` without DNS) → Home page → `http://offers.localhost:3300/`. A/B tab → new heading → **Start test** → running in Experiments; also in incognito + on the custom domain. Tests: `test/integration/landing-pages.int.test.ts`, `packages/shared/src/landing-pages.test.ts`, `apps/api/src/lib/landing-render.test.ts`.
**Limits:**
- For custom domains, only `*.localhost` works locally; real DNS/HTTPS only in production.
- No file upload or multi-step in forms; several forms can run on one page.

### I2. Phone OTP verification
**What it is:** Verify the phone number on a landing form with a one-time code, so there are fewer fake numbers. `Lead.verifiedPhoneAt` on a verified lead (lowers the spam score, C6).
**Where to find it:** Editor → Form block → "Verify the phone number with a one-time code" (a required Phone field is needed).
**How it works:**
- **Send code** → 6 digit code (valid 10 min; code constant `OTP_TTL_MINUTES`, not env) → **Verify** → only then submit. The DB stores only the HMAC hash of the code. 5 wrong tries → new code. The verify token works for only one submit of that number + form (30 min, once).
- **Rate limits:** 5 codes / 10 min per IP; 3 / 10 min and 8 / day per number; verify 30 / 10 min per IP.
- **WhatsApp:** from the org's WhatsApp alert channel (Settings → Alerts) with an approved **Authentication** template (copy-code button); the code goes in both the body parameter and the button (`sub_type` `url`, index `"0"`, max 15 chars, Graph v27.0), confirmed from the official docs. The form has channel, template name, language.
- **SMS:** **MSG91** (`MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`): sends its own code with `POST control.msg91.com/api/v5/otp` (`otp_length=6`, `otp_expiry=10`, header `authkey`) and checks it itself; the response's `type` is checked (errors can come with HTTP 200 too). **DLT (India):** the MSG91 template text with `##OTP##` must match the DLT registered text, the DLT template id + sender id go on the template in the MSG91 panel, and the PE registration on the MSG91 account. Otherwise SMS is not delivered to Indian numbers. **Twilio Verify** (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` or `TWILIO_API_KEY` + `TWILIO_API_SECRET`, `TWILIO_VERIFY_SERVICE_SID`): Twilio makes/checks the code (`Verifications`, `VerificationCheck` → `approved`; 404 = wrong/expired). `OTP_SMS_PROVIDER=msg91|twilio|log` (if not set, whichever is configured); `log` is for development only (code in the API log).
- Check at publish: a WhatsApp channel exists / an SMS provider is configured, otherwise a publish error.
**Setup needed:** WhatsApp: a channel in Settings → Alerts + a Meta approved authentication template. SMS: the env vars above.
**How to test:** OTP on in the Form block, channel SMS (local provider "log") → Publish → **Send code** → `[otp] development code` in the API log → Verify → submit → lead + `verifiedPhoneAt`. 5 wrong → "Too many wrong codes". Test: `test/integration/form-otp.int.test.ts`.
**Limits:** Request/response format was matched with the official docs, but not tested live with a real MSG91/Twilio/WhatsApp account (fetch is mocked in tests). The expiry of Twilio's code is a setting of the Twilio service.

### I3. Abandoned forms (partial form capture)
**What it is:** A visitor typed a phone/email in a form but did not send it and left the page → an **"Abandoned form"** lead for follow-up.
**Where to find it:** Landing pages → **Forms and consent** → site → "Abandoned forms": **Off** (default) / **Our landing page forms** / **Landing page forms and the site's own forms**. Landing pages → **Abandoned forms** card; Leads inbox (source "abandoned form").
**How it works:**
- Tracker (when the setting is on, `pc`): focus left a field and the form was not submitted → on `pagehide` / tab hidden, sends that form's email and phone once with `POST /api/collect/partial`. In "Our forms" mode only `data-ashniva-partial` forms.
- **Never:** password, card (`cc-*`, cvv/cvc), OTP, SSN/Aadhaar/PAN, `data-ashniva-ignore`, name or other answers. Only phone and email. On a site with `data-require-consent` only after "Accept"; with Do Not Track the tracker does not run at all.
- **Server:** site key + Origin check (site domain, linked domains, landing hosts), bots out, 20 req / 10 min per IP, valid email/phone. If a real lead already exists, nothing happens; the same abandoned one again = update.
- **Kept separate:** `Lead.isPartial = true`: **not** in conversions (Meta/Google), **not** in **Lead ROI**. **Promote to lead** = normal lead. If the landing form is sent later, an untouched (NEW, no note) abandoned lead is removed by itself.
**Setup needed:** `campaigns:edit` (setting); tracker on the site.
**How to test:** "Our landing page forms" → type a phone on a published page, Tab, close the tab → entry in Abandoned forms → **Promote to lead**. Send the form with the same number → the entry is gone. Test: `test/integration/partial-capture.int.test.ts`.
**Limits:** If a visitor switches tabs, comes back and then sends, an abandoned lead can stay for forms on the customer's own site (on landing forms it is removed by itself). Relies only on the browser's `pagehide`/visibility events.

### I4. Google Consent Mode v2
**What it is:** Consent Mode v2 signals for sites with gtag.js / Google Tag Manager: `ad_storage`, `analytics_storage`, `ad_user_data`, `ad_personalization`. Default **denied** in EEA/UK/Switzerland, updated on the visitor's choice.
**Where to find it:** Landing pages → **Forms and consent** → site → "Google Consent Mode v2": **Off** / **Ask in the EEA, UK and Switzerland** / **Ask everywhere**; a copyable snippet on the card.
**How it works:**
- **Defaults snippet** in `<head>` **before** the Google tag / GTM (default consent first of all, not async). EEA mode: `gtag('consent','default',{…'denied', wait_for_update:500, region:[…]})` for the EU 27 + IS, LI, NO + GB + CH, `granted` for the rest; everywhere: all denied. Along with `gtag('set','ads_data_redaction',true)`. If a choice was made earlier (`localStorage _ash_c`), an immediate `update`.
- **Tracker:** setting on (`cm` of `a.js?k=`, or `data-consent-mode`) → the choice from the banner (Accept / No thanks) or `ashniva("consent", true/false)` is sent with `gtag('consent','update',…)` (`dataLayer.push` if there is no gtag); the saved choice on every page load. When off, Google tags are not touched.
- **Landing pages:** if the linked site's consent mode is on, the page itself puts the snippet first, then Google tag / GTM, then the tracker; the cookie banner's choice sets the signals.
- Like Advanced mode: the Google tag is not blocked (it loads with denied signals). If you want Basic mode, the site should load the tag after consent.
**Setup needed:** Google tag or GTM on the site; the snippet at the very top of head; `data-require-consent data-banner` on the tracker (or your own CMP + `ashniva("consent", …)`).
**How to test:** "Ask in the EEA…" → publish a landing page (cookie banner on + Google tag `G-TEST1234`) → console `dataLayer` → two `consent default` entries (EEA denied + region, then granted) → **Accept** → `consent update` granted. Also with Tag Assistant. Test: `test/integration/consent-mode.int.test.ts`.
**Limits:** Google itself decides the visitor's region (we do not work out the country from the IP). Only all four signals together (no granular "analytics only" choice yet). In GTM, Google's recommended way is a consent template (setDefaultConsentState); our snippet uses gtag commands, which GTM also reads.

---

## J. Agency operations

The agency's daily client work: onboarding a new client, updates to clients, approvals, requests/tasks and billing the client. Most of these are shown to the client in the client portal (G4). Sidebar group **Client work** (Client approvals, Tasks, Client billing; phase 8: Playbooks, Media plan, Team workload, Client health, What we changed, Meeting decks) + **Client onboarding** + **Time log**.

### J1. Client onboarding wizard (new client, one link)
**What it is:** The agency adds a new client → the app creates their **workspace** and **onboarding checklist**, and the client gets **one branded link** (email or WhatsApp). The client fills in the steps without creating an account: business details, goals, brand kit, competitors, ad account access, website tracking and the agency's terms (if any). The agency sees in one place each client's progress and what is stuck because of whom.
**Where to find it:** Agency: sidebar → **Client onboarding** (`/w/<id>/onboarding`, `workspaces:manage` = Owner/Admin); tabs **Clients**, **Templates**, **Access & terms**; button **Add client**. Client: `https://<app>/onboard/<token>`, or when the G4 portal is on + verified, `https://<portal domain>/onboard/<token>` (web `proxy.ts` → `/portal/onboard/<token>`). API: agency `/api/orgs/:orgId/onboarding/*`; client `/api/portal/onboarding/:token/*` (so it works on the portal domain too).
**How it works:**
- **Add client:** name, website, contact (name, email, WhatsApp), currency, time zone, template, required steps, platforms (Meta, Google + manual: LinkedIn, Microsoft, TikTok, Snapchat, Pinterest, X, Reddit, Amazon, Quora). The plan's workspace limit applies (402). If a website is given (and the workspace has no site), a tracked site (F1) is made too. The response has the link, share text and a `wa.me` link; "Email the link" sends an email with the agency name/logo/colour (sender name from portal settings).
- **Link:** only the SHA-256 hash of the token + an encrypted copy (so the agency can copy it again). Valid 30 days; **New link** (the old one stops), **Revoke link**. On the portal domain only that agency's links (others → 404). Org lock → "isn't valid". Every response `no-store`, `noindex`, `no-referrer`. Rate limit per IP: 120 reads/min, 40 writes/min, 6 checks/min.
- **Steps:** `todo`, `waiting` (client has done it, agency/platform confirmation pending), `done`, `skipped`. Agency **Mark done / Reopen / Skip** (overrides the automatic check). All required done → `completedAt`, notification to Owner/Admin (and the creator) + email "<client> finished onboarding"; after that changes from the link get 409.
- **Business details:** `ClientBusinessProfile` (business/legal name, website, industry, city, country, time zone, currency, **GSTIN** optional + format check, billing address, billing email). J7 billing prefills from here. The workspace time zone + currency are also updated.
- **Goals:** monthly budget, leads/month, target CPL, target ROAS, notes → saved with `saveGoals` (`workspace-goals.ts`) as **workspace monthly goals** from this month (J2; revenue set earlier is not removed).
- **Brand kit:** logo (PNG/JPG/WebP/SVG, 5 MB, max 3), product photos (PNG/JPG/WebP, 15 MB, max 30), guidelines (PDF/PNG/JPG, 20 MB, max 3), fonts (TTF/OTF/WOFF/WOFF2, 5 MB, max 6). Type checked from the **bytes**. PNG/JPG/WebP logo and photos go to **Creatives** (B6) with tag `brand-kit`. Colours (max 8), font name, guidelines text. Non-image download is always `attachment`, CSP `default-src 'none'`.
- **Competitors:** max 20 (name, website, notes); empty = skipped. Phase 8: "Track them" on Creative insights → Competitors (`POST /competitors/import-onboarding`) tracks them in B12 (country from the business profile, otherwise IN).
- **Ad account access:**
  - **Google Ads:** client customer ID → invitation (PENDING) with `CustomerClientLinkService` from the agency **MCC** (when Google login + MCC ID are in Access & terms). Client: Google Ads → Admin → Access and security → Managers → **Accept**. The worker checks `customer_client_link.status` every 15 min; ACTIVE → accounts refresh → **auto-attach** to the client workspace + sync. REFUSED/CANCELED/INACTIVE → "Declined".
  - **Meta:** ad account ID (act_…, number or Ads Manager URL) + optional Page ID → from the agency Business, `POST /{business_id}/client_ad_accounts` (ADVERTISE, ANALYZE) and `client_pages`. The client accepts in Business settings → Requests. The worker attaches it as soon as it appears in `GET /{business_id}/client_ad_accounts`. API error → "failed" + manual steps for the client (Business settings → Partners → Add → agency **Business ID** (copy button) → ad account + Page).
  - No settings (ID/login) → manual steps directly; if the client gave access themselves and the agency login can see the account, it is still attached. **Other platforms:** manual steps (with the agency email) + "I've done this" → waiting.
  - With a sample (DEMO) login the first check gives "accepted" + attaches the first free sample account (local test only). An account already in another workspace is not touched; the plan's ad account limit is checked.
- **Tracking:** tracker snippet (F1), GTM steps, WordPress/Shopify hint. **Check install** = the site's `lastEventAt` ("Receiving data" in Install & goals); done as soon as an event arrives. Shows whether conversion destinations (E1/E2) are on/off. "My developer added it" → waiting.
- **Terms:** required if text or an https link is in Access & terms; name + tick, time and IP are saved.
- **Reminders (worker `onboarding-tick`, 15 min):** contact email, reminders on, client steps pending, `reminderDays` (default 3) passed → email (only the client's remaining steps), max 5; not if it is stuck only on the agency/platform. A claim stops duplicates. **Send reminder** sends at once.
- **Templates:** max 20 per agency (required steps + platforms + one **default**); changing one does not change clients already in progress.
- **Audit:** `onboarding.created`, `.step_set`, `.link_*`, `.reminded`, `.account_attached`, `.completed`, `.template_*`, `.settings_updated`.
**Setup needed:** Migration `20270110100000_client_onboarding`. Worker. Email (otherwise `📧 [email not sent ...] link=...` in the log). Auto access: Meta Business ID + Meta login in Access & terms (`business_management` scope already there) and/or Google MCC ID + a Google login that can see the MCC. G4 for a branded link (optional). No new env vars.
**How to test:**
1. Demo → **Client onboarding** → **Add client** ("Sharma Sweets", website empty, your own email) → copy link, WhatsApp button.
2. Open the link in incognito → Business details (GSTIN `27ABCDE1234F1Z5`; `12345` → error) → Goals → Brand kit PNG logo (`brand-kit` tag in Creatives) → Competitors.
3. Integrations → **Load sample data** → Access & terms: Meta Business ID `900100200` + sample Meta login → any number on the client page (such as `1234567890`) → **Send access request** → **Check now** in the agency sheet → sample account "Connected to this workspace".
4. In the new workspace, Site analytics → site (domain `localhost`) → put the Tracking step's snippet in a local HTML page → open the page → **Check install** → done.
5. Write terms → client accepts → all done → bell "finished onboarding".
6. Revoke link → "isn't valid any more"; **New link** works.
- Tests: `test/integration/client-onboarding.int.test.ts`, `packages/shared/src/client-onboarding.test.ts`, `packages/connectors/test/unit/onboarding-access.test.ts`, `apps/api/src/lib/onboarding.test.ts` (Meta/Google `fetch` mock).
**Limits:**
- Google/Meta access requests are **not tested with a real account** (mocked fetch). **Meta `client_ad_accounts` has been a limited access endpoint since 8 June 2021**. If the app does not have permission, there is an API error and the client follows the manual steps.
- Meta: even after approval, the account shows in `/me/adaccounts` only when the account is assigned to that login in the agency Business; until then "Access granted" + note, attached at the next check.
- The Meta Page request is sent but Page approval is not tracked; assigning a Page may need a Page token. On failure → `pageStatus: failed`, manual steps.
- Menu names for the manual platforms were not checked line by line against official docs; the UIs keep changing.
- The link is on the portal domain only when the portal is on; the onboarding link and portal login (G4) are separate. For the portal the client has to be invited as Client from Team.
- The wizard + agency page were not checked by running them in a browser (only typecheck/lint + API tests).
- Confirmed from docs: Google manager link flow + status values + client accept path; Meta `client_ad_accounts`/`client_pages` and limited access. **Assumed:** Google REST `POST /v25/customers/{manager}/customerClientLinks:mutate`; Meta `GET /{business}/client_ad_accounts` (reference page 404, taken from the guide); Meta client-side Partners UI path. Versions: `GOOGLE_ADS_API_VERSION` (default v25), `META_API_VERSION` (default v26.0).

### J2. Client updates: AI narrative, milestone alerts and monthly goals
**What it is:** A short update to each client (workspace) on a schedule: "what happened, why, what we'll do next", in English or Hindi, by email and/or WhatsApp. The app calculates the numbers itself; AI only writes the words, and if AI writes a number that is not in the data, template text is sent. Also **milestone alerts** (campaign live, 80% budget, goal reached, big sale/lead day) and the workspace's **monthly goals** (leads, CPL, ROAS, revenue, spend), shown in both the update and the portal. When email is on, the G2 Monday email is off in that workspace (no double email).
**Where to find it:** Settings → **Client updates** (`/w/<id>/settings/client-updates`, `campaigns:edit`): **Waiting for your review**, **Client updates** (contacts, channels, PDF, WhatsApp, schedule, language, review mode, milestone switches), **Monthly goals**, **Preview and test**, **History** (every update/alert/test and message status). **This month's goals** card on the portal (G4). Bell "Client update for … is ready for review".
**How it works:**
- **Fact sheet (in code):** period (weekly 7 days, fortnightly 14, monthly = the whole previous calendar month) vs the previous period of the same length. Spend, conversions, sales value (the platform's; if none, the value of Won leads), leads (not spam/abandoned), qualified, CPL, ROAS, each with previous, % change and exact `display` text (workspace currency). Best/worst campaigns by cost per result (not those with less than 5% of spend; worst = the biggest spender with no result, or 1.5× costlier than average). **What we changed:** from phase 8, from the curated change log (J13): no hidden entries, each change with its reason; a "What we changed" list in the email. **Goals + pacing** (budget pacing on the spend goal). Visitors if there is a website.
- **AI narrative:** feature key `client.update` (tokens, plan `ai_assistant`). The model gets only the fact sheet JSON (no lead name/phone/email); 3 parts happened / why / next. **Check:** every number (Devanagari digits too) must be in the fact sheet (rounded is fine, "12k"/"1.2L" is not); Hindi = Devanagari required, not in English; no part empty. Fail / AI off / out of tokens / AI error → **template text** (both languages) + reason ("The AI text was not used because …").
- **Schedule:** frequency + day (weekly/fortnightly: weekday; monthly 1–28) + time (15 min steps), workspace timezone. Worker `client-updates-tick` every 15 min, "claims" the row and moves `nextRunAt` forward (no duplicates). Fortnightly ≥ 13 days since the last run.
- **Review mode:** **Review first** (default) = queue (`pending_review`) + notification to Owner/Admin/Manager (+ Slack/webhook); edit subject + text, live warning "These numbers aren't in this period's data: …" (does not block), **Send to client** / **Discard**. A new summary marks older pending ones "Replaced by a newer summary". Two people approving together → sent only once (409 for the second). **Send automatically** = at once.
- **Email:** separate to each contact, agency name (portal sender/app name) + logo/colour; headings What happened / Why / What we'll do next, numbers table, goal progress bars, "See the full report". Optional **PDF**: the chosen saved report for the same period (D1).
- **WhatsApp:** approved **utility template** from that workspace's number (C7; "Send from", empty = default). Also in the Chat inbox, **delivered/read** ticks in History. 4 body variables (see Setup); `{{3}}` is a one-line text from the code, such as "7–13 Dec 2026: ₹9,800 spent, 14 leads, ₹700.00 per lead, ROAS 4.29×, Leads goal 21% done."
- **Link:** first the portal (G4 on + workspace on + verified domain → `https://<domain>/`), otherwise a shared report (`/r/<token>`, the one with a PDF first), otherwise a website share link (`/share/<token>`). None → email without a button, WhatsApp fails ("There is no report link to send"). The app never creates a new public link by itself.
- **Milestone alerts (opt-in per type, in the same tick):** *Campaign went live*: an ACTIVE campaign whose first spend was in the last 3 days and after updates were turned on. *80% budget*: MTD spend ≥ 80% of the spend goal (once a month). *Goal reached*: leads or revenue goal (each goal once a month). *Big sale / lead spike*: yesterday's leads ≥ 2× the average of the previous 14 days and ≥ 5, or yesterday's sales ≥ 2×. Each event once (`dedupeKey`), **max 3/day, 2 hours apart, only 9:00–21:00** (night ones go in the morning). No review, text from the code (not AI).
- **Goals:** per workspace per month (`workspace_goals`); if there is no row, last month's apply. Leads/revenue = % of target + on track/behind by pace; CPL ≤ goal; ROAS ≥ goal; spend is fine up to 10% above pace. Helper `workspaceGoalProgress(workspaceId)` (`packages/core/src/workspace-goals.ts`); J1 also writes here.
- **Plan/permissions:** schedule/test/approve = `scheduled_reports` (Growth, Agency, Trial; upgrade card on Starter, goals still work). Settings/queue/history `campaigns:edit`; reading goals `data:view`, changing them `campaigns:edit`. Nothing is sent from a locked org. Audit `client_updates.settings_updated`, `client_update.approved`, `client_update.discarded`, `workspace.goals_updated`.
- **Code:** `packages/core/src/client-updates.ts`, `client-update-text.ts`, `workspace-goals.ts`; number check `packages/shared/src/client-updates.ts` (`unknownNumbers`); API `client-updates.routes.ts`, portal `portal-goals.routes.ts`. Migration `20270108120000_client_updates`.
**Setup needed:**
- Email (SMTP/Resend; otherwise "email not sent" in the log). Worker. G4 portal or shared report / share link for the link. AI key + plan + tokens for the AI narrative. No new env vars.
- WhatsApp: a C7 number + get the template approved in WhatsApp Manager:
  - Name `client_update`, Category **Utility**, Language English (`en`), Body:
    `Hello {{1}}, here is your update from {{2}}: {{3}} See the full report here: {{4}} Reply to this message if you have any questions.`
  - Optional Hindi (`hi`) with the same name: `नमस्ते {{1}}, {{2}} की ओर से आपका अपडेट: {{3}} पूरी रिपोर्ट यहाँ देखें: {{4}} कोई सवाल हो तो इसी मैसेज का जवाब दें।`
  - `{{1}}` contact name, `{{2}}` agency (brand) name, `{{3}}` one line update (max 600 characters, no line break), `{{4}}` report link. Give Meta sample values (such as "Rahul", "Bright Agency", "7–13 Dec 2026: ₹9,800 spent, 14 leads", "https://reports.agency.com/"). For a different name/language, use "Template name" / "Template language" on the page.
**How to test:**
- Demo → Load sample data → Settings → **Client updates** → contact (your own email) → tick Email → **Save** → **Preview** ("Written by AI" or "Template" + reason) → **Send a test to me** → email in the log → History "Test · Sent".
- **Write one now for review** → change one number in the text → yellow warning → **Send to client** → History "Sent", "Reviewed by … (edited)".
- Spend goal ~85% of MTD spend → turn "80% of the monthly budget spent" on → at the next tick (9:00–21:00) "Alert" in History.
- Portal (`acme.localhost`, G4) → set goals → client login → "This month's goals".
- Tests: `test/integration/client-updates.int.test.ts`, `packages/core/src/client-update-text.test.ts`, `apps/web/app/w/[workspaceId]/settings/client-updates/page.test.tsx`.
**Limits:**
- The number check only looks at "is it in the data or not", not whether it is used in the right place; that is why the default is **Review first**. Edited text gets only a warning.
- The monthly update is always for the previous calendar month (day 1–3 is better). On DST days the time can shift by one hour.
- One contact list per workspace (max 10) and one language; no language per contact.
- WhatsApp only template + body variables; if Meta does not approve it or puts it in the Marketing category, it fails/costs more. Not tested on real WhatsApp (fetch stub).
- No email open/delivery tracking (only Sent/Failed).
- The spike looks at yesterday; the sales spike uses platform value. Campaign live = first spend (not the platform's "approved").
- Revenue: platform sales value; if 0, the value of Won leads (not mixed).

### J3. Client approvals (creatives, copy, drafts, landing pages, budget)
**What it is:** The agency sends things to the client for approval: creatives (from the library), ad copy (AI variants or your own), campaign builder draft (ads shown as they will look live), landing page, budget change. In the client portal: **Approve** or **Request changes**, threaded comments (pins on images too), every version (v1, v2…) and "what changed".
**Where to find it:** Agency: sidebar → **Client work → Client approvals** (`/w/<id>/approvals`); **Client approval** card on the builder's **Review** step (J4). Client: portal → **Approvals** (`https://<agency domain>/approvals`, email link `/approvals/<id>`).
**How it works:**
- **Sending** (`approvals:send`: Owner, Admin, Manager): **Send for approval** → kind (Creatives / Ad copy / Campaign draft / Landing page / Budget change) → title, note, optional "answer by" → Send. Max 10 creatives/copy options. One open approval per draft (again → 409, send a new version).
- **Portal required:** the workspace must be on in the G4 portal (plan `white_label`, portal on, verified domain, workspace enabled), otherwise 409 `PORTAL_REQUIRED` + "Client portal settings" link.
- **Snapshot:** each version keeps a snapshot of the item (creatives, copy, draft payload + media, landing content, budget rows); later edits do not change an old version. Landing preview is static HTML (no script, inert form, CSP `sandbox`).
- **Versions:** **Send new version**: for creatives/copy in the dialog; draft/page/budget as they are now. Field-wise "What changed" (such as "Ad group 1 › Ad 1 › headline: Old → New", "Media: Added hero-v2.png"); status goes back to **Waiting for client**.
- **Client's reply:** only the **Client role** can approve/request changes (Owner/Admin in portal preview can only view + comment, 403). 409 on an old version. A comment is required with Request changes. Two clients together → one reply wins.
- **Pins:** **Pin on image** → click → pin with a comment (x/y 0–1); numbered dots; only on that version's image (otherwise 400).
- **Changes requested → task:** the sender gets a HIGH task "Changes requested: <title>" (J5; approval + draft linked), one open task per approval.
- **Withdraw:** the agency can take it back.
- **Budget change:** pending budget suggestions from Automations (rules, copilot, optimizer; if paired, both halves: D4) go to the client; campaign, change, daily budget before → after. A client approval does **not change the budget by itself**; the agency approves it in Automations and applies it.
**Setup needed:** G4 portal (Agency/Trial, verified domain, workspace on); clients need the **Client** role + workspace. Email (otherwise the link is in the log).
**How to test:** G4 setup (`acme.localhost`, "Ashniva Retail" on, invite + assign a Client) → an image in Creatives → **Client approvals** → **Send for approval** → Creatives → Send → "Approval needed" link in the log → `http://acme.localhost:3300/approvals` → client login → **Pin on image** → "Make the logo bigger" → **Request changes** → bell in the app + task in Tasks → **Send new version** → "What changed" in the portal → **Approve**. Tests: `test/integration/client-work.int.test.ts`, `packages/shared/src/client-work.test.ts`, `apps/web/components/approvals/approval-view.test.tsx`.
**Limits:** Pins on images only (not video). In the draft preview the Page/Profile name = workspace name (no page list from the platform). Approval does not apply the budget. If a client is in several workspaces, the email link searches all of them.

### J4. Client approval gate on campaign publish (with override)
**What it is:** A draft that was sent to the client is not published until the client approves that **exact** version. Owner/Admin can publish without approval, with a reason (recorded in audit).
**Where to find it:** Builder → **Review** → **Client approval** card ("Send to client for approval", status, "Send new version", "Publish without approval…").
**How it works:**
- `POST /drafts/:id/launch`: latest (not withdrawn) approval PENDING / CHANGES_REQUESTED → 409 `CLIENT_APPROVAL_REQUIRED`. APPROVED but the draft changed later (content hash = SHA-256 of name + payload, key order makes no difference) → also 409 ("changed after the client approved").
- **Override:** `{ override: true, reason }` (3+ characters) + `approvals:override` (only Owner, Admin; Manager 403). `overriddenById/At` on the approval, audit `approval.override`; "Published without approval" badge in the list.
- If it was never sent for approval, the gate does nothing.
**Setup needed:** Same as J3.
**How to test:** Sample Meta/Amazon draft → Review → **Send to client for approval** → Publish → "waiting for the client's approval" → Manager has no "Publish without approval" → Owner → reason → publish → Activity `approval.override`. Second draft: client approves → publish; change the budget after approval → blocked again, "Send new version".
**Limits:** The gate is only on builder publish; not on campaigns made directly on the platform.

### J5. Client requests and tasks board (with My tasks)
**What it is:** The client sends a request from the portal ("Diwali campaign", "change the offer") with files, priority, due date; every request is a **task** on the agency board. A board per workspace and **My tasks** across all workspaces.
**Where to find it:** Agency: sidebar → **Client work → Tasks** (`/w/<id>/tasks`, tab "My tasks (all clients)"; `?task=<id>`). Client: portal → **Requests** (`/requests`).
**How it works:**
- **Statuses:** To do / In progress / Waiting on client / Done (portal: "Received", "In progress", "Waiting on you", "Done"). Priority Low/Normal/High/Urgent, due date, assignee (only agency team with access to the workspace, never a Client), linked items (campaign, creative, draft, approval, of this workspace, otherwise 400).
- **Request:** title, details, priority, "needed by", max 5 files × 10 MB (PNG/JPG/WebP/GIF/PDF/TXT/CSV; bytes checked: fake 400, too big 413). Storage `requests/<org>/…`, download only with login (agency `/tasks/:id/attachments/:n`, portal from a visible task of that workspace), `Content-Disposition` + CSP `sandbox` + `nosniff`.
- **What the client sees:** only `clientVisible` tasks (requests always) and status; **never internal comments**, only those ticked "Visible to the client". Client reply "Waiting on client" → "In progress".
- **Delete:** client requests only by Owner/Admin (Manager marks them Done). Done tasks leave the board after 30 days (90 in the portal).
- **Permission:** `tasks:manage`: Owner, Admin, Manager, Analyst. Client role gets 403 on board/approvals in the main app.
**Setup needed:** Board on all plans. G4 portal for requests.
**How to test:** Portal → **Requests** → **New request** ("Diwali campaign", High, date, PNG) → app bell "New request from …" → Tasks → card (Request badge, paperclip) → assign, In progress → one internal + one "Visible to the client" comment → only the visible one in the portal → Done → client gets a "Done:" email (log). Tasks of another workspace in **My tasks**.
**Limits:** No drag-and-drop (dropdown/sheet). No attaching files to an agency task yourself (only the client's). The board holds up to 500 tasks.

### J6. Client work notifications and reminders
**What it is:** News about approvals, requests and tasks to both sides: bell, push, email for the agency; a branded email in the agency's name (portal link) for the client.
**Where to find it:** Agency: bell; Settings → Notifications → email "Client approvals, requests and tasks" (preference `clientWork`), push "Client approvals and tasks" (D10); Settings → Alerts channel group "Client approvals, requests and tasks" (opt-in, D3). Client: portal → **Email me** below Requests.
**How it works:**
- Agency types `client_work.*`: `request`, `changes_requested`, `approved`, `client_comment`, `task_assigned` (only the assignee, not on self-assign), `task_comment`, `task_overdue`. Default Owner/Admin + workspace Managers.
- Client emails: approval needed, new version, agency comment, reminder, task done (only to the requester if it was a request), visible reply. Only **Client role** + workspace assigned + portal live; the `clientWork` preference is respected.
- **Worker `client-work-tick` (30 min):** due date passed and not Done → the assignee (or team) once per due date; PENDING approval past due → at most one reminder a day to the client. Claim first (no duplicates). Locked orgs skipped.
- **Audit:** `approval.sent`, `.version_sent`, `.commented`, `.approved`, `.changes_requested`, `.cancelled`, `.override`, `request.created`, `task.created`, `task.updated` (field-wise), `task.commented`, `task.deleted`; portal entries show "Client portal: <host>".
**Setup needed:** Email, VAPID for push (D10). Migration `20270109130000_client_approvals_tasks` (`notification_preferences.clientWork` + 5 tables).
**How to test:** An approval with tomorrow's due date → move `dueAt` back in the DB → worker log "client work reminders" → "Reminder: …" in the API log. Portal **Email me** off → no email.
**Limits:** No bell/push for clients in the portal (email only). On Slack/webhook channels you have to tick the group yourself.

### J7. Client billing (retainer invoices) and profit per client
**What it is:** The agency **bills its clients**: retainer / % of ad spend / per qualified lead fee / one-time / ad spend pass-through. GST invoice (India), number series, PDF, payments, credit notes, reminders. Also **profit per client**: fees vs team time (hourly cost) and other costs, monthly margin, a table of all clients. This is agency → client billing; the product's own plan/payment (A3, `billing:manage`) is separate.
**Where to find it:** Sidebar → **Client work → Client billing** (`/w/<id>/billing`, Owner/Admin): tabs **Invoices**, **Setup & fees**, **Time & costs**, **Profit**, **All clients**, **Agency details**; tiles Outstanding, Overdue, Received this financial year. Sidebar → **Time log** (`/w/<id>/time`, Owner/Admin/Manager log their own hours; cost is not shown). Client: **Invoices** card on the portal (G4). API `/api/workspaces/:id/billing/*`, `/api/orgs/:orgId/client-billing/{agency,cost-rates,profitability}`, portal `/api/portal/w/:id/invoices` (+ `/:invoiceId/pdf`).
**How it works:**
- **Permission:** `client_billing:manage` (Owner, Admin). Manager only their own time (even if they send another `userId` it is their own, cost `null`); Analyst/Client 403. Audit `client_billing.*`, `invoice.*`, `time_entry.*`, `client_cost.*`, `cost_rates.updated`, `agency_billing.*`; the bank account shows in audit only as `•••• 1234`.
- **Agency details (for the whole org):** legal name, GSTIN (format + state code + check character; state match), PAN, address, state, email/phone, invoice prefix (default `INV`, max 5), credit note prefix (`CN`), SAC (default **998361**), GST rate (18%), rounding, LUT number, notes/terms, reminder schedule. The agency fills in **UPI ID and bank** itself (never auto-filled), encrypted (`payToEnc`, AES-256-GCM, `TOKEN_ENCRYPTION_KEY`); the API never returns the full number (`•••• 5678`); Replace/Remove. Logo from Branding (A5).
- **Client details (Setup & fees):** legal name, GSTIN (optional), address, state, country, currency, **Tax**: `GST` / `Export under LUT (no GST)` / `No GST`, payment terms, billing emails (max 10), **Draft monthly** + day (1–28, default 2), payment reminders, **Show invoices in the client portal**. If J1's `ClientBusinessProfile` exists it prefills the first time (saved only on Save).
- **Place of supply (IGST Act s.12(2), B2B):** registered client → GSTIN state; otherwise the address state; LUT export → 96. Agency state = place of supply → **CGST + SGST** (9% + 9%), different → **IGST** 18%, LUT → 0, client outside without LUT → IGST, No GST → bill (no tax).
- **Fees (max 30, can be combined):** **Monthly retainer**; **% of ad spend** (synced spend `metric_daily`, in the invoice currency at the ECB rate, optional min/max); **Performance fee** per qualified lead (Qualified/Won) or per sale (Won), lead date within the period, never spam/abandoned, no line if 0; **One-time item** ("Bill on" a month, once, `billedInvoiceId`; can be billed again after a void); **Ad spend pass-through** (default **no GST**: pure agent, CGST Rules r.33). **Start/end + pro-rating** ("Pro-rated: 15 of 30 days", min/max pro-rated too; in the % fee only spend on active days).
- **Invoice flow:** worker `billing-tick` (every hour) makes a **draft** for the previous month on the client's draft day (`periodKey` YYYY-MM, once; notification "Invoice draft ready"). **New invoice** → "Draft for <month> from fees" / "Blank invoice". Draft: edit lines, notes, **Rebuild from fees**, **Preview PDF** (DRAFT watermark), **Delete draft**. **Issue invoice** (date, optional email) → number, lock.
- **Numbering:** `<prefix>/<FY>/<0001>` such as `INV/26-27/0001` (GST rule 46: max 16 characters, new serial each FY **April–March**, no gaps); atomic `INSERT … ON CONFLICT … RETURNING`, `(orgId, number)` unique. Credit notes `CN/26-27/0001`.
- **Snapshot at issue:** agency/client details + payment details are copied; checks before issue (agency details, GSTIN in GST mode, LUT in LUT mode), otherwise `AGENCY_BILLING_INCOMPLETE`.
- **Totals:** qty × rate (2 decimals), GST to the paisa, total to the nearest rupee (can be turned off), "Round off" line, **amount in words** (lakh/crore: "Rupees One Lakh Eighteen Thousand Only"; USD/EUR in the million system).
- **PDF (pdfkit, Inter fonts):** "Tax invoice" / "Tax invoice (export)" / "Invoice" / "Credit note"; logo, From/Bill to (GSTIN, PAN, state), dates, service period, place of supply, lines + SAC, CGST/SGST or IGST, round off, received/credit/balance, amount in words, "Tax payable on reverse charge: No", LUT line, payment details, notes, terms, "For <agency> / Authorised signatory". VOID watermark when void.
- **Statuses:** Draft → Issued → Partly paid → Paid; due date passed + balance → **Overdue**; **Void** (only without a payment/credit note, with a reason).
- **Payments:** recorded only by hand: amount, **TDS deducted**, date, mode (UPI, bank transfer, cheque, cash, card, other), reference (UTR); not more than the balance; can be removed. **We never move/charge money.**
- **Payment link:** **no** Razorpay Payment Links (the repo's Razorpay is only for product plans, A3). The invoice/email/portal show the agency's UPI ID + bank, and a **UPI deep link** (`upi://pay?pa=…&am=…&tn=<invoice no>`, INR only).
- **Credit notes:** reason + line (before GST), GST of the same supply type, issued at once, own number; reduces the balance; more than what is left → `CREDIT_TOO_LARGE`.
- **Email / WhatsApp:** branded email + PDF + pay details ("View invoice" if the portal is live). **Share on WhatsApp** (`wa.me/?text=…`, from the agency's own WhatsApp) and **Copy message** (invoice no., due, due date, UPI, portal link).
- **Reminders (`billing-tick`):** days from the due date (default `-3, 0, 3, 7, 15`), one email each day (with PDF), claim first; if the worker was down, only one from within 2 days. Off when: Paid/Void, client/agency/invoice reminders off, or no billing email.
- **Portal:** only issued invoices + credit notes (no drafts), status, balance, PDF, UPI/bank when due. "Show invoices…" off → card gone, PDF 404; 404 for another workspace's.
- **Profit tab:** each month **Fees invoiced** (without GST and pass-through, minus credit notes), **Collected**, **Team time** (hours × hourly cost at that time), **Other costs** (tools, freelancer, fees; one month or "every month"), **Margin**, **Margin %**; agency currency (ECB convert). 3/6/12 months. **Team hourly cost** in the Agency details tab (not for the Client role). **All clients:** fees, collected, time, costs, margin, margin %, outstanding, best margin first (Owner/Admin + all workspaces).
**Setup needed:** Migration `20270111100000_client_billing`. `TOKEN_ENCRYPTION_KEY` (already there). Email (otherwise "email not sent" in the log). Worker (`billing-tick`). G4 for portal invoices. No new env vars.
**How to test:**
1. Demo (Owner) → **Client billing** → **Agency details**: state Maharashtra, GSTIN `27AAPFU0939F1ZV`, UPI `agency@okhdfc`, test bank (IFSC `HDFC0001234`) → Save → `•••• …`. `27AAPFU0939F1ZW` → "The last character doesn't match".
2. **Team hourly cost** (such as 1000) → Save rates.
3. **Setup & fees** → client state Maharashtra (CGST+SGST) / Karnataka (IGST), billing email → **Add fee**: retainer 30,000 (from the 16th, pro-rate), 10% ad spend (min 5,000), ₹500 per qualified lead, one-time 15,000, pass-through.
4. Load sample data → mark some leads Qualified/Won.
5. **Invoices** → "Draft for <last month>" → lines, Preview PDF (DRAFT) → **Issue invoice** (email on) → `INV/26-27/000x`, email + PDF in the log.
6. Partial payment (UTR) → Partly paid; the rest + TDS → Paid. **Credit note** on another → `CN/…`. Unpaid → **Void**.
7. **Share on WhatsApp** / **Copy message**.
8. **Time & costs** → time + "Reporting tool" every month → **Profit**, **All clients**.
9. Manager login → only **Time log**; "You can't change client billing" on `/w/<id>/billing`.
10. Portal → **Invoices** card, PDF; "Show invoices…" off → gone.
- Tests: `packages/shared/src/client-billing.test.ts` (unit), `test/integration/client-billing.int.test.ts`.
**Limits:**
- **GST: confirm with a CA.** One GST rate for the whole invoice (not per line), only B2B services; no e-invoicing (IRN/QR, ₹5 cr+ turnover) and no GSTR-1 export. Reverse charge always "No". The agency should confirm with its CA that pass-through is treated as pure agent (r.33) and SAC 998361. SAC 998361 was taken from the GST Council published ruling AAAR/01/2022 (Telangana, 30.05.2022, https://www.gstcouncil.gov.in/hi/node/595; 18% under Notification 11/2017-CT(Rate) Sl. 21(ii)); the CBIC explanatory notes PDF link gave 404.
- No payment link; payments by hand; no bank feed/UPI auto-match.
- Monthly drafts only for calendar months and in arrears; no advance, quarterly or mid-month cycle (use a manual invoice).
- If spend was not synced by the draft day, use **Rebuild from fees**. Spend of all ad accounts (campaign level).
- The credit note UI has one line (the API allows several); refunds are not tracked on credit notes.
- A partly paid invoice shows "Overdue" after the due date.
- Outstanding in All clients is in the client's invoice currency (not converted).
- Reminders by email only; no WhatsApp auto-reminder.
- No UPI QR in the PDF. Devanagari names/addresses use Noto Sans Devanagari.
- Not tested on a real SMTP/portal domain.

### J8. Playbooks (the agency's campaign templates)
**What it is:** Save one client's setup, the way the agency likes it, as a "playbook"; apply it to a new client in a few clicks. The client's name, city, website and budget become placeholders that are filled at apply time. What gets created is a **draft or switched off**; nothing is live.
**Where to find it:** Sidebar → Client work → **Playbooks** (`/w/<id>/playbooks`; the library is for the whole agency, from any workspace). API `/api/orgs/:orgId/playbooks`.
**How it works:**
- **What is saved** ("Save from <workspace>"): builder drafts (without ad account, images/videos ids, live campaign ids), automation rules (without campaign picks), lead routing + SLA steps + instant reply texts (C5), landing pages + forms (I1), conversion settings (stage → event name / value), alert settings (unusual spend, morning summaries), onboarding template (J1), client update settings (J2, without contacts).
- **Placeholders:** at save, client name, city, website, landing URL, monthly budget (suggested from the workspace); in text these become `{{client_name}}`, `{{city}}`, `{{website_url}}`, `{{landing_url}}` (longer words first; words shorter than 3 letters are left). Draft budgets are a share of monthly, such as `{{monthly_budget*0.016666667}}`; `{{daily_budget}}` = monthly ÷ 30. Your own variables (text / number / url, required or default). `{{name}}` in an instant reply is the lead's name (filled by routing) and stays as it is.
- **Versions:** every save is a new version ("New version of …", or Details → remove items and "Remove as a new version"); any version can be applied. Delete = archive.
- **Starters (built-in, not editable: "Copy to library"):** "Local lead gen – Meta + Google" (Meta lead draft 40% daily budget, Google search 60%, 3 rules, routing/SLA, lead landing page, conversion mapping) and "Ecommerce sales".
- **Apply (wizard):** (1) client workspace + version; (2) variables (empty = from the workspace: name, city/website of the business profile, this month's spend goal); (3) **Preview** (`POST /:id/preview`): each item Create / Skip / Replace / Can't add + why, nothing is saved; (4) untick to leave items out; (5) conflict if the name already exists: for lists (drafts, rules, pages, routing rules) skip or "Add with a new name" (`Name (2)`, slug `offer-2`), for settings skip or replace (on routing replace the workspace's on/off switches stay); (6) **Apply** (`POST /:id/apply`): one transaction, an "Open" link for each thing.
- **How things are created:** drafts as DRAFT on an ad account of the same platform (platform not connected → "Can't add"); rules `isActive: false`, all campaigns; routing rules + routing, SLA, auto-replies off in LeadSettings, only users with workspace access; landing pages `status: draft`; conversions mapping only, and only when the target has a destination for that platform; alerts in workspace fields (conflict if defaults were changed); onboarding as an agency template (same name = conflict); client updates `enabled: false`, contacts empty. Without the plan for Automation rules, rules show "Can't add".
- **Audit:** `playbook.created`, `.updated`, `.version_saved`, `.deleted`, `.applied` (on the target workspace, version + items created + skipped + unfilled placeholders; "Applied to" in Details comes from this).
**Setup needed:** Migration `20270112100000_playbooks_media_plan_workload`. Owner/Admin only (`workspaces:manage`). No new env vars.
**How to test:**
1. Workspace A: builder draft, rule, routing settings, landing page.
2. Playbooks → "Save from A" → items → client name/city → Save.
3. Workspace B (Meta connected) → Apply → variables → Preview → Apply.
4. In B: draft (DRAFT), rule (off), landing page (draft), routing (off); B's name in the names/ad text.
5. Apply again → conflicts in Preview → "Add with a new name" gives `(2)` items.
6. `playbook.applied` in Activity.
- Tests: `packages/shared/src/playbooks.test.ts`, `test/integration/playbooks.int.test.ts`.
**Limits:**
- Library up to 50 playbooks and 50 versions.
- Images/videos are not copied (choose them again in the draft); conversion destination (dataset id, token) is not copied; campaigns picked in rules are not copied.

### J9. Media plan + pacing
**What it is:** A monthly media plan for each workspace: each line has platform / campaigns / objective, budget, planned leads, CPL, ROAS, flight dates, notes. Pacing view: where spend is against the plan, month-end projection, under/over flag, and how much is needed per day to reach the plan. It can be shown to the client on the portal or sent for approval (J3).
**Where to find it:** Sidebar → Client work → **Media plan** (`/w/<id>/media-plan`, tabs Pacing / Plan). "Media plan · <month>" card on the portal home. API `/api/workspaces/:id/media-plan`.
**How it works:**
- **Lines:** label, platform (or Any), objective, budget, planned leads, CPL, ROAS, flight dates. Give one of Leads or CPL and the other is filled in (ROAS / revenue too). You can pick campaigns; a line with no picks gets that platform's un-picked campaigns. Only the first such line per platform, with a warning on the others.
- **Versions:** every save (`PUT /media-plan/:month`) is a new version; view an old one and "Restore as a new version"; "Copy last month"; delete. Audit `media_plan.created/updated/restored/shared/deleted`.
- **Goals (J2):** the plan reuses the workspace monthly goals (no duplicate). "Also set this month's goals from the plan" or "Set goals from the plan" on Pacing → spend, leads, CPL, ROAS goals. If they differ, a mismatch on Pacing.
- **Pacing:** only full days (up to yesterday, workspace timezone). Spend from campaign-level metrics (workspace currency); leads without SPAM / partial. Expected = budget × (flight days passed ÷ total days); pace % = actual ÷ expected; below the threshold (10–30%, default 15%) → Under-pacing, above → Over-pacing. First 2 days "Too early to tell"; "Not started" / "Flight ended". "Needed / day" = budget left ÷ days left. Leads behind the threshold → "Behind". Spend not counted in any line → "Not in any line".
- **Alerts:** worker `media-plan-tick` every hour, each workspace once a day after local 09:00. Type `spend.pacing` (spend alerts group, Owner/Admin/Manager, `spendAlerts` email preference). The same off-pace lines again only after 3 days; at once if the lines change. "Pacing alerts" off on the plan; locked orgs skipped.
- **Client:** "Show on the client portal" → portal card (budget, spend so far, pace of each line; no campaign names/ids), current month only and only when the portal widgets include spend / cpl / leadRoi. "Send for approval" → a ClientApproval of kind `MEDIA_PLAN` (snapshot: lines + totals); if changed, a new version, changes like "Media plan › Line › budget"; the client approves in the portal. Media plan is not in the kind picker on the Approvals page; only from the Media plan page.
**Setup needed:** Ad account connected + synced. G4 portal for approval / portal card. Permissions: view `data:view`, change `campaigns:edit`, approval `approvals:send`.
**How to test:**
1. Demo workspace → Media plan → one line each for Meta and Google (budget, CPL) → Save.
2. Pacing: spend, pace %, month end, needed/day.
3. Worker `media-plan-tick` (or `checkMediaPlanPacing(new Date())`) → notification.
4. Portal on → "Show on the client portal" → portal home card; "Send for approval" → approve in the portal.
- Tests: `packages/shared/src/media-plan.test.ts`, `test/integration/media-plan.int.test.ts`, `apps/web/components/media-plan/pacing-ui.test.tsx`.
**Limits:**
- One plan per month (with versions).
- Pacing assumes an even daily pace; no weekend/festival weighting.
- Lead pacing only for leads that have a campaign.
- Portal card for the current month only.

### J10. Team workload
**What it is:** Each team member's work across all clients: open and overdue tasks (J5), due this week, done, number of clients, and hours from the time log (J7) vs weekly capacity. "People" table, "By client" heatmap, and a shortcut to give an overloaded person's tasks to someone else.
**Where to find it:** Sidebar → Client work → **Team workload** (`/w/<id>/workload`). API `/api/orgs/:orgId/workload`.
**How it works:**
- Range 1, 2, 4 or 8 weeks (Monday–Sunday), arrows to move between weeks.
- **Load:** if there are hours, utilization (hours ÷ capacity): >110% Overloaded, >90% Busy, >50% Healthy. Otherwise from tasks: 3 overdue or 20 open = Overloaded, 12 open = Busy.
- **Capacity:** default 40 hours/week; Owner/Admin set 0–80 with the pencil (`MemberCapacity`, audit `capacity.updated`).
- **Heatmap:** member × client; darker colour = more open tasks, red number = overdue; "Unassigned" below.
- **Reassign:** the member's open tasks in the "Tasks" sheet; the dropdown lists the least loaded first. The change goes through the task board's `PATCH /api/workspaces/:id/tasks/:taskId`, so the same checks, notifications and `task.updated` audit apply.
- **Who sees what:** hours, capacity, cost (hours × hourly cost) only `client_billing:manage` (Owner/Admin). Manager only tasks of their own workspaces. Client has no access.
**Setup needed:** `tasks:manage`. Entries in Tasks and Time log. The J8 migration.
**How to test:**
1. Tasks for different members in two workspaces (some with old due dates).
2. Hours in Time log.
3. Team workload → open/overdue/hours/load; 4 weeks.
4. Set capacity to 20 with the pencil → load changes.
5. "Tasks" → assign to someone else → counts change.
6. Manager login: no hours/cost, only their own clients.
- Tests: `packages/shared/src/media-plan.test.ts` (workload helpers), `test/integration/workload.int.test.ts`.
**Limits:**
- Hours only from the time log; calendar / leave are not known, so lower the capacity by hand.
- No effort estimate for tasks, only a count.

### J11. Client health score
**What it is:** A 0–100 score for each client (workspace) with reasons, built daily by the worker. Level **Healthy** (70+), **Watch** (45–69), **At risk** (<45). If the score drops, an alert to the account owner. A "Client health" table for the agency: all clients in one place.
**Where to find it:** Sidebar → Client work → **Client health** (`/w/<id>/health`): "All clients" tab (agency-wide, worst first, level counts, NPS trend) and "This client" tab (score, reasons, 90 day chart, settings, feedback results). API `GET /api/orgs/:orgId/client-health`; `GET /api/workspaces/:id/client-health`, `POST …/refresh`, `PUT …/settings`. Permission `client_health:view` (Owner, Admin, Manager; Manager only assigned clients; Analyst/Client 403).
**How it works:**
- **Weights** (`packages/shared/src/client-health.ts`, `HEALTH_COMPONENTS`; also on the page):

  | Signal | Weight | What it looks at |
  |---|---|---|
  | Results | 25 | Goals on track (60%) + last 30 days vs the 30 days before (leads, CPL, ROAS) |
  | Pacing | 10 | The month's spend at budget pace (±10% full marks, ±50% zero) |
  | Responsiveness | 15 | Days taken on approvals, overdue approvals, tasks stuck on the client, portal logins, the client's last activity |
  | Invoices | 15 | Overdue invoices (J7), how many days |
  | Feedback (NPS) | 15 | Average of recent ratings (J12) |
  | Overdue tasks | 5 | Tasks past their due date |
  | Onboarding | 5 | If onboarding is incomplete, for how many days (J1) |
  | Connections | 10 | Expired / error connections, accounts not synced for 2 days |

- A signal that does not apply (no invoices / ratings) is removed, and the other weights are scaled to 100. Reasons are sorted by points lost, such as `Invoices: 1 invoice overdue, the oldest by 40 days (−14)`.
- **Worker `client-health-tick` (every hour):** each client once a day, after 5 am client local time; history in `client_health_scores` (one row/day); locked orgs skipped. The same tick does feedback surveys (J12) and stuck decks (J14).
- **Alert** `client_work.health_drop` (bell, push, Slack, same preferences): at once if the level gets worse (Healthy → Watch, Watch → At risk); also on a drop of 10+ points in a week, but not more than once in 3 days. If an account owner is chosen, only to them, otherwise Owners + Admins.
- **Account owner:** "This client" → Account owner (only a member of this workspace); audit `client_success.settings_updated`.
- **Refresh now** builds the score at once, with no alert for it.
**Setup needed:** Migration `20270113100000_client_health_feedback_decks`. Worker. The score means more when there are goals (J2), invoices (J7), feedback (J12).
**How to test:** Client health → This client → **Refresh now** → set a task's due date to yesterday, or an invoice OVERDUE, or a connection EXPIRED → Refresh → the score drops, the reason is at the top. Table + trend in "All clients". Tests: `test/integration/client-health.int.test.ts`, `packages/shared/src/client-health.test.ts`.
**Limits:**
- Weights are fixed in code; cannot be changed from the UI.
- "Replies to updates" is not counted directly; the client's last activity (portal login, approval, request, comment) is used instead.
- Score once a day; changes in between show tomorrow (or with Refresh).

### J12. Feedback (NPS)
**What it is:** One question to the client every month (or 2/3/6 months): "0–10, would you recommend us?" + comment. One-click number links in the email, and they can answer in the portal too. A low score makes a task and an alert for the account owner.
**Where to find it:** Client health → This client → **Feedback survey** (on/off, every how many months, day of month 1–28, **Send survey now**, recipients; results: NPS, average, round-wise table, recent answers). Email link `https://<portal or app>/feedback/<token>?score=N`. Portal → **Reviews** (`/reviews`). Agency NPS trend (12 months) in the "All clients" tab.
**How it works:**
- **Recipients:** email contacts of Client updates (J2) + the workspace's Client role users, deduped by email.
- **Round** = month (`YYYY-MM`), one answer per person. On resend, those who answered are skipped; the rest get a new link and the old one stops.
- **Token:** random + HMAC (derived from `TOKEN_ENCRYPTION_KEY`), only the hash in the DB, 21 days (then 410). On the portal domain only that agency's links; `no-store`, `noindex`, rate limit.
- **One-click:** the link opens a page and the page POSTs the score (link scanners cannot vote); then a comment. The answer can be changed until it expires.
- **Schedule:** `client-health-tick` sends on feedbackDay at 10 am local; then the next round is set.
- **Low score (≤6):** WorkTask "Low feedback score 4/10 from …": HIGH (URGENT if ≤3), to the owner, due in 2 days, not shown to the client; alert `client_work.feedback_low`. No new task if the answer is changed.
- NPS = % promoters (9–10) − % detractors (0–6). Audit `feedback.sent`, `feedback.received`.
**Setup needed:** Email (otherwise `[email not sent …] link=…` in the log). If there is a portal, links are on the portal domain, otherwise `WEB_URL`.
**How to test:** A contact in Settings → Client updates → Client health → Feedback survey → **Send survey now** → link from the log → number → comment. 6 or less → task on the Tasks board + bell alert. A Client user in the portal → Reviews → answer.
**Limits:**
- Email and portal only; no WhatsApp survey.
- One round per month, even if "Send now" is pressed twice.
- An agency member can see the survey in portal preview but cannot answer (403).

### J13. Client-facing change log ("What we changed")
**What it is:** What the agency changed in the client's ads (budget, pause/resume, new campaign, creative, targeting, work after approval), each change with a short reason. Shown in the client portal and in the "What we changed" section of client updates (J2).
**Where to find it:** Sidebar → Client work → **What we changed** (`/w/<id>/changes`; read `tasks:manage`, edit `campaigns:edit`). Portal → **What we changed** (`/changes`). API `GET/POST /api/workspaces/:id/change-log`, `PATCH/DELETE …/:entryId`, `POST …/:entryId/suggest-reason`.
**How it works:**
- **Source:** campaign/ad/ad group pause, activate, create, budget change, location exclude/restore from the audit log (also actions of automation rules: rule name in "via", "Automated" badge in the portal) + APPROVED client approvals (J3). Syncs when the page opens and when a client update is built; each source row once.
- **Title** is written by itself in the client's language (en / hi), such as "Raised the daily budget of Diwali Sale from ₹1,000 to ₹1,500".
- **Agency:** edit title/reason; **Hide** (not in the portal or client updates); "Add a change" (manual). Delete only manual ones; hide the rest.
- **AI reason ("Suggest with AI"):** facts = spend, results, cost per result for 7 days before and after the change. Numbers in the AI text are checked with `unknownNumbers`; outside the facts → template reason (cause in `fallbackReason`). Feature `client.change_reason` (metered tokens). Nothing is saved until Save; unchanged AI text → `reasonSource` AI, edited → EDITED.
- Audit `change_log.created`, `.updated`, `.deleted`.
- `facts.changes` in client updates now comes from this curated log (with reasons); a "What we changed" list in the email.
**Setup needed:** Nothing; AI key + tokens for the AI suggestion (otherwise a template reason).
**How to test:** Pause a campaign / change a budget → What we changed → entry → **Suggest with AI** → Save → Hide one entry → only visible ones in the portal → Settings → Client updates → "What we changed" in Preview.
**Limits:**
- Only changes made inside the app; those made directly on Meta/Google do not appear (add a manual entry).
- A creative swap appears only when it happened as an ad pause/activate or an approval.

### J14. Meeting deck (monthly / quarterly review)
**What it is:** A deck for the client review meeting in one click, PPTX and PDF: agency logo/colour on the cover, KPIs (compared with the previous period + goals), spend and leads charts, channel and campaign breakdown, top ads (thumbnail), change log (J13), and "What happened / Why / What's next" (from J2's fact sheet).
**Where to find it:** Sidebar → Client work → **Meeting decks** (`/w/<id>/decks`, `client_health:view`). Shared decks in Portal → **Reviews**. API `GET/POST /api/workspaces/:id/meeting-decks`, `PATCH …/:deckId` (share), `DELETE`, `GET …/:deckId/download?format=pptx|pdf`.
**How it works:**
- "New deck" → Monthly / Quarterly (default is the last full month / quarter; pick any day to use its period) + language.
- Worker job `meeting-deck`: data is `writeClientUpdate` facts + narrative, daily metrics, channels, top 8 campaigns, top 4 ads, change log. PPTX `pptxgenjs` (core package, native charts, editable in PowerPoint). PDF pdfkit (the reports engine), 16:9, vector charts, Hindi font.
- Files in storage at `decks/<org>/<id>.pptx|pdf`. Same period again → the same deck. `client-health-tick` retries stuck decks (queued for 5 min or generating for 30 min).
- **Share in portal:** only a ready deck; the client downloads PDF/PPTX from Reviews. Downloads are always attachment, sandbox CSP + nosniff.
- Audit `meeting_deck.created`, `shared`, `unshared`, `deleted`.
**Setup needed:** Worker. With an AI key the narrative is from AI, otherwise a template. Storage (local / S3) same as reports.
**How to test:** Meeting decks → New deck → Monthly → Create → "Ready" in a few seconds → open the PowerPoint and PDF → "In portal" on → portal → Reviews. Tests: `test/integration/client-health.int.test.ts` (decks), `packages/core/src/deck-render.test.ts`.
**Limits:**
- Fixed design; slides cannot be edited from the UI (edit the PPTX in PowerPoint).
- Top ads thumbnail only when the image URL opens.
- If data changes later, a new deck has to be made.

---

## K. AI Campaign Agent ("Ashniva")

Full plan and phases: `docs/plans/ai-campaign-agent.md`. The user approved the design mockup (Peach Sorbet theme).

### K1. AI Campaign Agent "Ashniva" (from brief to paused launch)
**What it is:** A lovely AI chatbot (Ashniva). Give her a brief in simple language (*"Meta aur Google par Jaipur mein Diwali offer, ₹50,000, leads chahiye"*) and she asks the needed questions, makes a plan, creates normal builder drafts on Meta + Google, shows a review and, on approval, launches everything **paused**. Full plan: `docs/plans/ai-campaign-agent.md`.
**Where to find it:**
- Sidebar → Manage → **AI Campaign Agent** (`/w/<id>/agent`): big chat (left) + live board (right). On mobile the board is below the chat. `?run=<id>` opens an old run directly.
- **Ashniva bubble** at the bottom right of every workspace page: click it for a small chat in a right-side sheet (the bubble is hidden on the agent page). "Full page" opens the same run on the big page.
- **"Build with AI"** button on the Campaigns page and the Create campaign page.
**How it works:**
- Stepper at the top: **Brief → Questions → Plan → Build → Review → Launch**, follows the run's status (red at that step on fail or stop).
- **Brief:** type in the chat box (Enter = send, Shift+Enter = new line). Chips on an empty chat: "Get leads", "Increase sales", "Store visits"; a click fills the start into the box. The mic button is disabled for now (tooltip "Phase 2").
- **Questions:** Ashniva's questions come with chips (one or many choices, sometimes you can type your own answer) → "Send answers". On the board, "What Ashniva understood from your brief": what she knows is shown normally, what she has to ask is in a yellow dashed box. You can also answer by typing in the chat.
- **Plan card:** animated donut of the budget split, budget + % per platform, structure (campaign → ad sets → ads), "Why?" reason, forecast (range of results and cost/result; "Not enough data to forecast yet" if there is no history), warnings, platforms left out and an estimate of AI tokens. **"Looks good, build it"** starts the build; **"Change budget"** has a slider per platform (always 100% total) and total budget → "Update plan". You can also change the plan by typing in the chat.
- **Build:** a card per platform: the progress bar fills and ✓ pops on Locations → Audience → Copy → Images → Check. This comes from live SSE (`GET …/agent/runs/:id/events`); if the stream does not work, the run is read again every 2 sec.
- **Review board:** tree of Campaign → Ad sets/Ad groups → Ads, a "Why?" note at each level, click an ad for a live preview on the right (the builder's preview components). Issues left (red = required, yellow = please check) with a **"Fix in the builder"** link (the same draft opens in the builder). **"Rewrite"** on every ad (only that ad is written again). If client approval is needed, its status badge.
- **Safety check + Launch:** checklist (validation, client approval, "everything is created paused", payment method) → **"Launch as paused"**. A draft with a required issue or pending approval is not sent; the rest are. Result: a card per platform ("created · Paused" / "not created" + reason), "Open in builder", "Try again" on failure, and confetti.
- **Ashniva's mood:** float + blink; eyes moving side to side while working (thinking), ^^ on launch (happy), a slight head shake on failure (sorry) and a "Fix it for me" button in a soft peach card (runs the failed step again).
- Old runs in a list below the board (with status badge). "Stop this run" (after confirm) and "New run".
- Animations from the `motion` library + CSS; if "Reduce motion" is on in the OS, all animations are off, the typewriter shows the full text at once, no confetti.
**Permissions:** sidebar entry, bubble, chat input, plan/build/launch/rewrite buttons only with `campaigns:edit` (Owner, Admin, Manager); everything is read-only when the org is locked. Analyst/Client who open the agent page can only view.
**Setup needed:** Backend (`/workspaces/:ws/agent/...` API + worker queue `campaign-agent`) and AI tokens; Meta/Google connected accounts.
**How to test:**
1. Demo workspace → Sidebar → AI Campaign Agent. Press the "Get leads" chip, write the full brief, Enter.
2. Pick question chips → "Send answers". The plan card should appear on the board; in "Change budget" move a slider: the other slider changes by itself and Total stays 100% → "Update plan".
3. "Looks good, build it" → ✓ should appear one by one on the build cards. (In the Network tab the `events` request should be `text/event-stream`.)
4. Review: click an ad → preview changes; "Rewrite" → only that ad changes. If there is an issue, "Fix in the builder" should open the builder.
5. "Launch as paused" → result cards + confetti; the campaign on the platform should be PAUSED.
6. On another page (such as Overview) the Ashniva bubble at the bottom right → chat in the sheet → "Full page".
7. Reload the page with `?run=<id>` in the URL: the same run should open at the same step. Log in with the Analyst role and check that the buttons/bubble are not shown.
8. Turn on macOS → Accessibility → Reduce motion; animations should be off.
**Limits:** If no AI key is set, Ashniva says in the chat that AI isn't available or switched on yet, and the brief you typed comes back into the box (a similar clear message when tokens or the daily limit run out). Phase 1 has only Meta + Google. Mic (voice brief), ready packs (platforms without an API), WhatsApp brief and auto report are in Phase 2/3. SSE goes through Next's `/api` rewrite; if a proxy buffers the stream, the UI switches to 2-sec polling by itself (a bit less smooth).

### K2. What happens inside Ashniva (API, worker, safety)
**What it is:** A chat-like agent. You write a brief (Hindi, Hinglish or English). Ashniva asks the needed questions, makes a Meta + Google plan, creates normal builder drafts, and when you say "launch" creates the campaigns PAUSED.
**Where to find it:**
- Web: `/w/<ws>/agent` (K1).
- API base: `/api/workspaces/:workspaceId/agent`.
  - `GET/PUT /settings`
  - `GET /runs` (latest 30)
  - `POST /runs {text}`
  - `GET /runs/:id`
  - `POST /runs/:id/answer {answers, text?}`
  - `POST /runs/:id/plan {shares?, budget?, text?}`
  - `POST /runs/:id/build` (202)
  - `POST /runs/:id/regenerate {draftId, adGroupKey|adKey, instruction?}`
  - `POST /runs/:id/launch {draftIds?}` (202)
  - `POST /runs/:id/cancel`
  - `GET /runs/:id/events?after=<cursor>` (SSE)
- Every POST returns the updated `AgentRunDto`.
- The drafts made also show in Campaigns → Drafts. Link to open one in the builder: `/w/<ws>/campaigns/new?draft=<draftId>`.
**How it works:**
- **Brief:**
  - AI extracts JSON and rules override it: budget (₹, k, lakh, crore, "roz"), website, phone, age, platforms and dates.
  - Dates are resolved in the workspace time zone ("is mahine", "agle hafte", "kal se 10 din", "15 dec se 31 dec").
  - The currency is the workspace's.
- **Questions:** At most 4, with chips, and only what is needed. They cover destination, website (for Google; "Skip Google" chip), phone, budget, place, end date (for a total budget) and age (only when there is an audience hint).
- **Plan:**
  - A platform is chosen only when the user asked for it, it is Meta or Google, and the workspace has a connected account.
  - With several accounts, the most recently synced one is chosen and you are told. For a platform left out, the reason is written.
  - The budget is split by cost per result over the last 90 days (`splitBudget`). Each platform gets a minimum daily budget based on the currency.
  - The forecast is made only from real history, otherwise `null` and basis text.
  - Warnings: special ad category (loan, job, housing, politics), spend control, WhatsApp.
  - The plan shows a token estimate.
- **Build** (worker queue `campaign-agent`, job `build`):
  - A builder `newDraft` is made for each platform. One AI call fills all fields, and every value is clipped and validated by `fillFromSpec`.
  - Locations come from the connector's `searchTargeting`. If ambiguous, the match in the brief's country/state is taken and noted in "why".
  - The image comes from the creative library: the best CTR one, otherwise a new one. If there is none, an "add an image" issue is created.
  - AI auto-fix for up to 2 rounds on validation errors.
  - Meta: 1 campaign, 1 ad set per location group (max 3), 3 ads in each ad set.
  - Google: Search, 1 ad group per theme, RSA and keywords.
- **Progress:**
  - Every step is saved as an `AgentMessage` (kind `progress`) and published on the Redis channel `agent-run:<id>`.
  - SSE format: `event: progress`, `id: <cursor>`, `data: <AgentEvent>`. A heartbeat every 15 sec. Replay from `?after=` (or `Last-Event-ID`).
  - When build/launch ends, `event: end` is sent and the stream closes.
  - Even without Redis, events keep coming from DB polling (3 sec).
- **Launch** (job `launch`):
  - Each draft goes through the builder's `launchDraft`, always PAUSED.
  - This launch stops when: client approval is pending, the budget is more than the plan, or the account's monthly spend limit is used up.
  - If one platform fails, the other still runs.
  - If all are OK the status is DONE, otherwise REVIEW (you can launch again; the result of what already launched stays).
- **Idempotency:** The status is claimed (PLANNED → BUILDING, REVIEW → LAUNCHING). On retry, a platform whose draft already exists is skipped.
- **Audit:** `agent.run.started / plan_changed / build_requested / built / regenerated / launch_requested / launched / cancelled`.
**Setup needed:**
- AI key (Admin → API keys) and AI tokens in the org. Features `agent.brief`, `agent.plan` and `agent.build` are metered.
- Redis + worker running. If the queue is not reachable, the API runs the job itself.
- A Meta/Google ad account connected in the workspace. Meta ads need an image in the creative library.
- No new env variable.
**How to test:**
- Run `pnpm db:deploy`.
- Make a Demo Meta + Google connection and add one image to the creative library.
- Send `POST /runs`: `{"text":"Meta aur Google par Diwali sofa sale, ₹50,000, is mahine, leads chahiye"}`.
- Answer the questions (`destination: WEBSITE`, `websiteUrl`, `locations: ["Jaipur","Pune"]`). Check the plan, then `build`.
- Watch the `events` stream, then check the review with `GET /runs/:id`, then `launch`.
- Automated tests:
  - `pnpm exec vitest run --project integration test/integration/campaign-agent.int.test.ts`
  - Unit: `packages/core/src/campaign-agent/*.test.ts`
**Limits:**
- Phase 1 has only Meta + Google (Search), and launch is always PAUSED.
- One user can make 30 runs in 24 hours.
- An AI image is made only when image AI is available. A website is required for Google.
- Ashniva does not override client approval; that has to be done from the builder.
- Settings `PUT` needs the `workspaces:manage` permission.

---

## Setup / env vars (new, phases 6, 7 and 8)
All are optional: only for the feature you want. Platform/CRM keys can also be added from Admin → API keys (where that option exists). `<web>` = `OAUTH_REDIRECT_BASE`, otherwise `WEB_URL`.

| Var | Where | Use |
|---|---|---|
| `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` | API + worker | HubSpot CRM sync (C8) |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` | API + worker | Zoho CRM sync (C8) |
| `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`, `SALESFORCE_LOGIN_URL` | API + worker | Salesforce sync (C8); login URL default `https://login.salesforce.com`, sandbox `https://test.salesforce.com` |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | API + worker | Reddit Ads (B10) |
| `QUORA_CLIENT_ID`, `QUORA_CLIENT_SECRET` | API + worker | Quora Ads (B10) |
| `SHOPIFY_WEBHOOK_URL` | API | Public HTTPS address for Shopify order webhooks (B9); with the existing `SHOPIFY_CLIENT_ID`/`_SECRET` |
| `AI_IMAGE_MODEL`, `AI_IMAGE_TOKENS` | API | Variant image generation switch + tokens/image (default 10000) (B8) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | API + worker | Web Push (D10); generate once, do not change; subject `mailto:`/`https:` |
| `WEB_PUSH_EXTRA_HOSTS` | API + worker | Allow more push service hosts (D10) |
| `APP_HOSTS` | API + web | Extra app hosts that must never be treated as portal/landing domains (G4, I1) |
| `LANDING_CNAME_TARGET` | API | CNAME target for landing custom domains (default app host) (I1) |
| `OTP_SMS_PROVIDER` | API | `msg91` / `twilio` / `log` (I2) |
| `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID` | API | MSG91 OTP SMS (I2) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (or `TWILIO_API_KEY`, `TWILIO_API_SECRET`), `TWILIO_VERIFY_SERVICE_SID` | API | Twilio Verify OTP (I2) |
| `AI_TRANSCRIBE_MODEL` (phase 7) | API + worker | Speech-to-text model for call recordings (C10); on Gemini `AI_MODEL`, on OpenAI default `gpt-transcribe` |
| `TELEPHONY_WEBHOOK_BASE` (phase 7) | API | Public https base that Twilio / Exotel call (Twilio signs over the full URL) (C10); empty = `OAUTH_REDIRECT_BASE` or `WEB_URL` |
| `GOOGLE_ANALYTICS_CLIENT_ID`, `GOOGLE_ANALYTICS_CLIENT_SECRET` (phase 8) | API + worker | GA4 + Search Console import (D11); empty = `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` |
| `GSC_ROWS_PER_DAY` (phase 8) | API + worker | Search Console query/page rows per day (default 5000, max 50000) (D11) |
| `SHORT_LINK_BASE_URL` (phase 8) | API + web | Domain for short links / QR (such as `https://go.example.com`, pointing to the web app) (F23, F24); empty = `WEB_URL` |

The OTP expiry (10 min) is the code constant `OTP_TTL_MINUTES`, not an env var. Pinterest (`PINTEREST_APP_ID`/`_SECRET`) and X (`X_CONSUMER_KEY`/`_SECRET`) were already there. No new env vars in J1–J7 of phase 7 (J7 bank/UPI encryption uses the existing `TOKEN_ENCRYPTION_KEY`).

New OAuth redirect URLs: `<web>/api/oauth/crm/{hubspot,zoho,salesforce}/callback`, `<web>/api/oauth/reddit/callback`, `<web>/api/oauth/quora/callback`. Webhook addresses: `<web>/api/inbound/crm/hubspot`, `<web>/api/webhooks/shopify`. Migrations: `20261231100000_landing_pages`, `20270103100000_crm_write_back` (and the other phase 6 migrations with `pnpm db:deploy`).

**Phase 7 addresses:** call tracking webhooks (paste into the provider, C10) `<TELEPHONY_WEBHOOK_BASE>/api/inbound/telephony/ct_live_…/voice` (Twilio "A call comes in" / Exotel Connect Dynamic URL) and `<TELEPHONY_WEBHOOK_BASE>/api/inbound/telephony/ct_live_…` (Twilio status callback / Exotel Passthru or StatusCallback). Both are shown once at connect. Client onboarding link `<web>/onboard/<token>` or `https://<portal domain>/onboard/<token>` (J1). New portal pages `/approvals`, `/requests` (J3, J5). Migrations: `20270107150000_call_tracking`, `20270108120000_client_updates`, `20270109130000_client_approvals_tasks`, `20270110100000_client_onboarding`, `20270111100000_client_billing`. Get the WhatsApp template `client_update` (J2) approved in Meta.

**Phase 8:** the only new env vars are those above (`GOOGLE_ANALYTICS_CLIENT_ID`/`_SECRET`, `GSC_ROWS_PER_DAY`, `SHORT_LINK_BASE_URL`); none in B11/B12, E6, J8–J14.
- **OAuth redirect:** `<web>/api/oauth/google-analytics/callback` (D11).
- **Enable Google Cloud APIs (D11):** Google Analytics Data API, Google Analytics Admin API, Google Search Console API; `analytics.readonly` + `webmasters.readonly` on the consent screen.
- **Meta Ad Library (B12):** identity confirmation of the person with the Meta login + facebook.com/ads/library/api once; commercial ads only for EU countries.
- **Public addresses:** short links `<SHORT_LINK_BASE_URL or WEB_URL>/l/<code>` (API `/api/public/l/<code>`), feedback `/feedback/<token>`, portal pages `/changes`, `/reviews`; Developer API `POST /api/v1/workspaces/:id/offline-sales`.
- **New dependencies (`packages/core`):** `pptxgenjs` (J14 PPTX), `papaparse` + `exceljs` (E6 CSV/XLSX), `qrcode` + `sharp` (F24 SVG/PNG). Run `pnpm install` to install (sharp downloads a native binary).
- **Migrations:** `20270112100000_playbooks_media_plan_workload`, `20270113100000_client_health_feedback_decks`, `20270114100000_offline_sales_utm_qr`, `20270115100000_creative_insights_competitors`, `20270116100000_ga4_search_console_mmm`.

---

## Summary of everything: what was not verified with a real account
- No real Meta, Google, WhatsApp, Sheets, BigQuery or call-provider account was used. Formats were checked against official docs (10 Dec 2026).
- For Google Data Manager: enable the Data Manager API, the `https://www.googleapis.com/auth/datamanager` scope and OAuth verification.
- For exports: `GOOGLE_EXPORT_CLIENT_ID` / `GOOGLE_EXPORT_CLIENT_SECRET`, redirect `<WEB_URL>/api/oauth/google-export/callback`, Sheets/Drive/BigQuery APIs.
- **No real account was used in Phase 6 either** (all fetch/MSW mocks or sample data):
  - CRMs (HubSpot, Zoho, Salesforce, LeadSquared): Salesforce docs pages gave 403 to automation, confirmed from the search index. Reconnect old HubSpot/Zoho connections for the new scopes.
  - Reddit Ads (Ads API access approval) and Quora Ads (partner-only access): some fields/behaviour assumed (B10 Limits).
  - Shopify store (reconnect for scopes, `read_all_orders` and protected customer data approval).
  - WhatsApp inbox / CTWA, WhatsApp OTP, MSG91 (DLT setup) and Twilio Verify.
  - Meta/Google location exclusions (geo tests) and Meta lift study (manual/CSV).
  - Looker Studio connector (not in the Partner gallery) and Zapier app (not published/reviewed).
  - Web Push on a real phone; Caddy/nginx TLS on a real domain for portal/landing custom domains.
  - AI copilot, variants, AI image generation (Gemini/OpenAI) and recordings AI summary: no AI key locally (AI stub in tests).
- **No real account was used in Phase 7 either:**
  - Exotel / Twilio call tracking (C10): Exotel Passthru fields, Dynamic URL format and recording auth assumed; AI transcription/scoring with an AI stub.
  - Client updates WhatsApp template (J2): fetch stub; get the template approved by Meta; AI narrative with an AI stub.
  - Onboarding ad account access (J1): Google MCC link and Meta `client_ad_accounts` mocked fetch; Meta's endpoint is limited access (manual fallback).
  - Client billing (J7): confirm GST/SAC logic with a CA; no emails/invoices were sent on a real SMTP/portal domain.
  - Approvals, requests, tasks, reminders (J3–J6): integration tests only; client emails in the log.
- **No real account was used in Phase 8 either:**
  - Meta Ad Library (B12): fetch mock; commercial ads only EU (India/UK/US link only, UK **assumed**); access steps, identity error subcodes and public Ad Library URL params **assumed**.
  - GA4 + Search Console (D11): fetch mock; needs Analytics/Search Console APIs enabled + scopes + redirect; Search Console "16 months" was not found directly in the docs.
  - Offline sales to Meta/Google (E6): Meta `physical_store` and Google `IN_STORE` formats from the docs; no real upload.
  - Creative tagging, change-log reasons, RCA narrative, deck narrative: AI stub; not run with a real AI key. Creative insights and competitors UI not checked in a browser.
  - Feedback emails, meeting decks, QR scans: local log/tests; no real SMTP or phone scan. MMM only on synthetic data (**model estimate**).
- **Phase 9 (Ashniva):** the local copy has no AI key, so the full brief → launch flow ran only in the integration test (AI stub + demo Meta/Google connections). The page, bubble, animations and the "AI not set" error were checked in the browser. Ashniva's draft/launch has not been run on real Meta/Google.

---

## Which features are built — checklist

| Feature | Status |
|---|---|
| Sign up, login, security | Ready |
| Orgs, workspaces, roles, invites | Ready |
| Plans, billing (Razorpay), AI tokens | Needs real-account setup |
| Platform admin | Ready |
| Branding, Developer API | Ready |
| Meta connection + sync + leads | Partly verified (synced with a real account, leads permission pending) |
| Google + other platform connections | Needs real-account setup |
| Amazon, Spotify, Criteo, Yahoo, Trade Desk metrics | Partly verified (metrics empty) |
| Sample data | Ready |
| Overview, Campaigns, pause/budget | Ready |
| Ad formats + builder + AI fill | Needs real-account setup (AI key, platform publish) |
| Creatives | Ready |
| Spend & billing | Needs real-account setup |
| Leads inbox, status, value, CSV | Ready |
| Lead ROI | Ready |
| CRM/website lead intake | Ready |
| Google Ads lead form webhook | Needs real-account setup |
| Reports (PDF/CSV/schedule/share) | Ready (setup needed for email) |
| Digests, alerts, anomaly | Ready (email/Slack setup) |
| WhatsApp alert channel | Needs real-account setup |
| Automations + ask-first | Ready |
| Activity log | Ready |
| Meta Conversions API | Needs real-account setup |
| Google offline conversions (Data Manager / legacy) | Needs real-account setup |
| Late values / restatements / value while queued | Partly verified |
| Google request status checks | Partly verified |
| Ad audiences (Meta + Google) | Needs real-account setup |
| Rejected members verify search | Partly verified (to be confirmed with Google) |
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
| Server-side proxy tracking | Partly verified (Worker on Node, IP unknown on Vercel) |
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
| Pinterest, X (already complete) | Needs real-account setup |
| Speed to lead: routing, instant reply, SLA (C5) | Ready (setup needed for WhatsApp/email reply) |
| Fake / spam lead detection (C6) | Ready |
| WhatsApp inbox + CTWA conversions (C7) | Needs real-account setup |
| Two-way CRM sync + write-back + send existing leads (C8) | Needs real-account setup (can be tested with a LeadSquared trial) |
| Leads created directly in the CRM come here + status sync, Bring in existing leads (C8) | Needs real-account setup (mock tests pass; can be tested with a LeadSquared trial) |
| Predicted lead value / lead scoring (C9) | Ready |
| Predicted value to Meta/Google + retractions (C9) | Needs real-account setup |
| AI copilot + ad-level pause (D7) | Needs real-account setup (AI key; ad pause only Meta/Google/Demo) |
| Budget optimizer (ask-first balanced pairs + auto-apply + before/after report) (D8) | Ready (simulated on sample) |
| Geo holdout tests (D9) | Partly verified (Meta/Google exclusion in mocked-fetch tests; not on a real account; manual steps for other platforms) |
| Conversion lift study import (D9) | Ready |
| PWA (install, offline page) (D10) | Ready |
| Web Push (VAPID + aes128gcm, per-type opt-in) (D10) | Partly verified (RFC test vectors pass; real device check pending) |
| Recordings AI summary (F21) | Ready (rules summary if no AI; key needed for AI) |
| Data-driven attribution (Markov, Shapley) (F22) | Ready |
| White-label client portal (G4) | Ready (with DNS/HTTPS setup) |
| Caddy on-demand TLS / nginx + certbot for portal & landing domains | Partly verified (config from docs; not on a real domain) |
| Looker Studio connector (H5) | Needs real-account setup (your own Apps Script deployment + public API) |
| Zapier / Make hooks + actions (H6) | Ready (Zapier app not published) |
| Landing pages + form builder + A/B (I1) | Ready |
| Landing custom domains (I1) | Needs real-account setup (DNS + HTTPS) |
| Phone OTP (I2) | Needs real-account setup (MSG91/Twilio/WhatsApp; `log` locally) |
| Abandoned forms (I3) | Ready |
| Google Consent Mode v2 (I4) | Ready |
| **Phase 7** | |
| Call tracking: calls, DNI, missed-call alerts, recording proxy (C10) | Needs real-account setup (Exotel/Twilio numbers + public HTTPS) |
| AI call scoring + Qualified → conversions (C10) | Needs real-account setup (Gemini/OpenAI key; no Anthropic audio) |
| Client onboarding wizard + link + reminders (J1) | Ready |
| Onboarding ad account access (Google MCC, Meta) (J1) | Needs real-account setup (Meta `client_ad_accounts` limited access) |
| Client updates: email, review, template fallback, goals (J2) | Ready (email setup) |
| Client updates: AI narrative (J2) | Needs real-account setup (AI key) |
| Client updates: WhatsApp `client_update` template (J2) | Needs real-account setup (template approval) |
| Milestone alerts (J2) | Ready |
| Client approvals + versions + pins (J3) | Ready (with G4 portal) |
| Publish gate + override (J4) | Ready |
| Client requests + tasks board + My tasks (J5) | Ready |
| Client work notifications + reminders (J6) | Ready (email/push setup) |
| Client billing: invoices, GST, PDF, payments, credit notes, reminders (J7) | Partly verified (logic tests pass; confirm GST/SAC with a CA, no real SMTP) |
| Profit per client + time log (J7) | Ready |
| **Phase 8** | |
| Creative analytics: AI tags, what works, compare, B8 guidance (B11) | Needs real-account setup (AI key + tokens) |
| Competitor ads, Meta Ad Library EU-only + links + Monday digest (B12) | Needs real-account setup (Meta identity confirm; fetch mock) |
| GA4 + Search Console import + reports (D11) | Needs real-account setup (Google APIs + OAuth client) |
| "Why did this change?" decomposition + signals (D12) | Ready (key needed for AI narrative) |
| Marketing mix model (D13) | Partly verified (synthetic data tests; model estimate) |
| Dashboards Studio (D14) | Mostly verified (tests + Playwright + browser; no real email or iframe embed) |
| Offline sales import: file, Sheet, API, matching, report, LTV (E6) | Ready |
| Offline sales to Meta/Google (E6) | Needs real-account setup |
| UTM link builder, naming rules, short links, ads check (F23) | Ready (DNS for a custom short domain) |
| QR codes + Offline channel (F24) | Partly verified (no real phone scan) |
| Playbooks (J8) | Ready |
| Media plan + pacing + alerts + portal/approval (J9) | Ready |
| Team workload (J10) | Ready |
| Client health score + alerts (J11) | Ready |
| Feedback / NPS surveys (J12) | Ready (email setup) |
| Client-facing change log + AI reason (J13) | Ready (key needed for AI reason) |
| Meeting deck PPTX + PDF (J14) | Ready |
| AI Campaign Agent "Ashniva" — chat, plan, Meta + Google drafts, review, paused launch (K1, K2) | Partly verified (needs AI key + real accounts) |
