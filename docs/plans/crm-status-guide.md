# CRM status model: guide (what was done, how to run, how to test)

Document: "Recommended sales and operation lead statuses.docx". The work was done in two places. Nothing was pushed, all local commits.

- **Carelix CRM** (`/Users/aman/Projects/Ashiniwa/Carelix/newcrm`, branch `main_new`): about 17 commits (C0 to C8, web, mobile).
- **Marketing app** (`/Volumes/MAC1/macbook/digital-handling`, branch `feature/crm-status-model`): Phase 0 to 7 (8 commits).

## 1. How to run locally

### CRM (on a copy DB, new data)
| What | Address | Note |
|---|---|---|
| CRM web | http://localhost:3010 | preview config `crm-web-copy` |
| CRM api | http://localhost:4020 | preview config `crm-api-copy`, DB `carelix_bf_import` (backfill is done, 9,964 leads) |
| Login | mobile + OTP | your demo number and OTP (`OTP_DEMO_NUMBERS`, `OTP_DEMO_CODE` in the api `.env`) |

An old CRM api is already running on port 4000 (dist build, from before the new work). It is not mine, do not look at it.

### Marketing
| What | Address | Note |
|---|---|---|
| Marketing DB | port 5434 | `pnpm localdb:start` (your `.data/postgres`). The 3 new migrations are applied. Backup: scratchpad `ashniva_ads-before-statusmodel.dump` |
| Marketing api | http://localhost:4110 | config `api-4110` |
| Marketing web | http://localhost:3100 | config `web-api-4110` |
| Login | your marketing account | |

An old marketing api (since 18 Dec) is also running on port 4100, it has nothing to do with the new work. The web was run connected with `API_URL=http://localhost:4110`.

## 2. Every point of the document: what was done and how to test

### 2.1 12 sales statuses + marketing class
- **What it is:** `sales_status` in the CRM (New Lead, Contacted, Qualified Lead, Forwarded to Operations, Closed Lost, Invalid, Spam, Duplicate, ...). Each status has a marketing class (Genuine/Lost/...). The old `status/stage` are also written along with it, so that old app builds keep working.
- **Test (UI):** CRM web > Leads. 12 statuses with counts in the status filter. Edit a lead and change its status. A column for each status on the Pipeline board.
- **Test (API):** `curl -H "X-Api-Key: local-test-feed-key-0123456789abcdef" http://localhost:4020/api/v1/marketing-feed/v2/statuses` (registry: 12 / 15 / 13).

### 2.2 15 operation statuses + marketing outcome
- **What it is:** `ops_status` and `ops_outcome`. When a sales lead is forwarded, its own operation lead is created (one lead ID, "CH..").
- **Test:** 15 status filter and service status filter in the Operation Leads list. Open a lead, change the status, it shows in the history card.

### 2.3 One shared Lead ID
- **What it is:** the same Lead ID (CH00000007) on both sales and operation, no new ID is made on forwarding. On a repeat enquiry (when the old lead is closed) a new Lead ID, linked to the previous lead.
- **Test:** Set a sales lead to "Forwarded to Operations", the same ID should show in Operation Leads. IDs card on the lead page.

### 2.4 Won = Booking Confirmed, 4 conversion levels
- **What it is:** Won is only Booking Confirmed. 4 levels: Qualified, Won, Deployed, Paid. Deployed and Paid are only in reports, they do not go to Meta/Google. Cancelled-after-booking is counted separately.
- **Test (CRM):** web > "Lead status reports" > Conversion tab (by source). API: `GET /api/v1/reports/lead-status/conversion` (needs a login token).
- **Test (marketing):** status report in Leads > Lead ROI (funnel from genuine to paid, net bookings, cancellations).

### 2.5 Lost Reason required (13 reasons, with area)
- **What it is:** a reason is required for Closed Lost. In the CRM/app it does not save without a reason (422 `lost_reason_required`). In marketing, a lost lead without a reason from the CRM is accepted and flagged in the "Needs lost reason" queue.
- **Test:** Set a lead to Closed Lost in CRM web: a dialog opens (reasons by area). Try saving without a reason. Reports > Lost reasons (by reason and area). The old 19 leads in the feed have `lostReasonMissing: true`.

### 2.6 Separate Service Status
- **What it is:** 8 service statuses (Deployment Pending ... Ongoing, Temporarily Paused, Completed, Discontinued, Cancelled). The old Ongoing/Stopped is set from these, so the old automations that stop deployments and create invoices work as before. It also updates by itself from deployments (first deployment In Progress = Ongoing, pause = Temporarily Paused, family Complete = Completed).
- **Test:** Service status select on a Booking Confirmed operation lead. In the Payments panel too.

### 2.7 Follow-up = scheduled activity
- **What it is:** not a status, an activity. Any number per lead, a status change does not remove them, they are cancelled when the lead is closed. Reminders (push + web), calendar and SLA run from them. Marketing has follow-ups too (with the reminder worker).
- **Test:** Follow-up panel on the CRM lead page: add (date, kind, note), done, cancel. Change the status and check that the follow-up is still there. In marketing, the follow-up is in the Leads panel.

### 2.8 New fields in Edit Operation Lead
- **What it is:** Customer Type, Lead Type, Requirement Type, Preferred Staff, Original/Current Source are editable. Previous Lead, Previous Service/Staff/Vendor, Booking Confirmation Date, Customer ID are read-only.
- **Test:** Operation lead > Edit > Requirement section. IDs and Requirement cards on the detail page.

### 2.9 Repeat caller + IDs
- **What it is:** website form, calls and WhatsApp update the number's newest open requirement; a new lead only if it is closed. IDs: Customer, Patient, Lead, Booking, Deployment, Renewal.
- **Test:** In the new lead form enter a number that already has a lead: repeat advisory. Customer profile > History tab, "Create New Requirement" button. API: `GET /api/v1/leads/repeat-check?contactNo=...`.

### 2.10 CRM leads in the marketing app (pull)
- **What it is:** marketing reads the CRM's new feed `/marketing-feed/v2/leads`: statuses, lost reason, dates, booking/paid amount. The feed has no phone/email, so no Meta/Google conversion is sent for these leads (by design). The workspace moves to the `SALES_OPS` model by itself.
- **What I tested:** marketing's real pull against the local CRM feed, 200 leads: statuses correct, the model switched, no phone/email.
- **How you do it:** set the CRM api feed key (`MARKETING_FEED_KEY`). In marketing, lead source > Custom CRM pull, URL `.../api/v1/marketing-feed/v2/leads`, auth header `X-Api-Key`, list path `data`. Note: marketing blocks pulls from localhost/private addresses (security guard), so you cannot connect to the local CRM from the UI. Do the real test by deploying the CRM on a public URL.
- **Marketing screens:** new status badges, panel, timeline, filters, lost-reason dialog, customer panel and follow-up panel on the Leads page. Status report on Lead ROI.

### 2.11 Old data (backfill)
- **What it is:** old leads moved to the new statuses (Won -> Booking Confirmed etc.). It writes only with `--apply`, dry-run is the default. You said "keep it as planned": the 2,219 leads in `closed` stage with no status become New Lead; the 1,834 `prospect/inactive` become Qualified. Marketing Won goes from 2,462 to 204, Qualified from 88 to 2,023.
- **Test (dry run, safe):** `cd newcrm/apps/api && pnpm backfill:lead-status` (writes nothing). Use `--apply` to apply only when the DB name ends in `_import`, or with `--confirm-target`. **Back up first on live.**
- For follow-ups also use `--follow-ups`.

## 3. Commands to run the automated tests

| What | Command | Result (now) |
|---|---|---|
| CRM api unit | `cd newcrm/apps/api && pnpm exec vitest run` | 8315 pass |
| CRM web | `cd newcrm/apps/web && pnpm exec vitest run` | 531 pass |
| CRM mobile | `cd newcrm/apps/mobile && pnpm test` | 587 pass, 4 fail (old ones) |
| CRM e2e | on an empty PostgreSQL: `E2E_PURGE=1 E2E_DATABASE_URL=postgresql://postgres@127.0.0.1:5440/carelix_v2_pg E2E_REDIS_URL=redis://127.0.0.1:6379/5 SEED_DEMO_PASSWORD=<something> pnpm exec vitest run --config ./vitest.config.e2e.ts` | 713 pass, 28 fail (no services/locations in the empty DB, + 2 payment tests) |
| Marketing unit | `cd digital-handling && pnpm test:unit` | 4740+ pass |
| Marketing web | `pnpm test:web` | 800 pass |
| Marketing integration | `TEST_DATABASE_URL=<throwaway pg> pnpm exec vitest run --project integration --exclude '.claude/**'` | touched files pass |

Never run e2e on `carelix_live_local` or your real DB (it wipes data).

## 4. What is not done yet / note
- Marketing: the new fields are not added to the BigQuery/Sheets export schema, Looker or Zapier.
- CRM: some old badges (command palette, lead panels), the old Ongoing/Stopped tiles in the operation list, `history` in `FAMILY_TABS`, the old status mirror is not removed yet (while old app builds and the v1 feed exist).
- Sections 6, 7, 9 of the document are not in the file at all, nothing was invented.
- Screens were not looked at in a browser/phone (needs your own login), the mobile app was not run on a simulator.
- The 28 CRM e2e failures are still to be confirmed against the baseline.
- Everything is local only: push, PR and deploy are yours. Backfill on the live DB after a backup.
