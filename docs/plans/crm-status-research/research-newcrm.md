# Carelix CRM v2 (newcrm): research for the new sales / operation status model

> Read-only research, 23 Dec 2026. Nothing in the CRM repo was changed.
> CRM repo: `/Users/aman/Projects/Ashiniwa/Carelix/newcrm` (below, paths are relative to it).
> Inputs: [source-document.txt](source-document.txt), [conversion-flow.png](conversion-flow.png), marketing plan [../crm-status-model.md](../crm-status-model.md).

## 0. Read this first

**Which code was read.** The checked-out branch `main_new` (local HEAD `4f7d51b`, 9 Dec) is **35 commits behind `origin/main_new` (`8521eee`, 23 Dec)**. The marketing feed (`apps/api/src/marketing-feed/`), the lead SLA module (`apps/api/src/sla/`) and the Marketing Metric screen exist **only on `origin/main_new`** (they also exist on the worktree branches `feature/marketing-feed-details` and `claude/*`). All line numbers below are from **`origin/main_new` @ 8521eee**. They were read from a `git archive` copy in the scratchpad, so the working tree was not touched. Pull `main_new` before any work starts.

**Project rules that apply** (`AGENTS.md` points to `.cursor/rules/carelix.mdc` and `docs/HANDOFF.md`):
1. v2 must behave "exactly like care_crm"; only bugs and security holes may differ. Any difference is recorded in `docs/parity/phase-14-missing-features.md`, with a new section per feature. The new status model is an owner-requested change, so it needs its own section there, in the same way "Prospect + Profile Required → Operation (owner, Dec 2026)" was recorded (`packages/shared/src/statuses.ts` L17).
2. Every change needs unit tests (vitest), an e2e spec for new endpoints, `tsc --noEmit` for api/web/mobile, and lint. Never run two e2e runs at once.
3. A schema change needs **two** migrations: MariaDB (`pnpm --filter @carelix/api db:new <name>`) and PostgreSQL (`pnpm db:pg:new`, then `pnpm db:pg:check`). Rebuild shared after changing it.
4. Work on `main_new`; never commit or push to `main`. Update `docs/HANDOFF.md` §10/11 when done. Theme navy/copper, no green.

## 1. Data model today

### 1.1 Records (`apps/api/prisma/schema.prisma`)

| Document concept | What exists | Where |
|---|---|---|
| Sales lead | `Lead` (`leads`), code `CH` + 8 digits (`packages/shared/src/ids.ts` L6) | L1392-1445 |
| Operation lead | `OperationLead` (`operation_leads`). A **separate row with its own id**. `leadCode` (column `lead_id`, L1556) holds the sales `CH…` code when it was converted, or `CHO` + 4 digits for orders Operation took directly (`ids.ts` L9). | L1520-1597 |
| Customer ID | **Family** (`families`, code `FAM-000123`, `packages/shared/src/families.ts` L18). It has several phones (`FamilyPhone`, `number` unique, 10 digits, L1653) and several patients. Merge is soft. `Lead.familyId/memberId` and `OperationLead.familyId/memberId` link to it. | L1599-1651 |
| Patient ID | `FamilyMember` (`family_members`) | L1669-1697 |
| Booking ID | **None.** A "booking" is an operation lead with status `closed`. | — |
| Deployment ID | `OperationDeploymentDetail.id`. Its `deploymentStatus` is one of `Pending · In Progress · Completed · Cancelled · Stop`. | L1928+, L1935 |
| Renewal ID | **None.** A renewal is a new invoice period (`FamilyOrdersService.renew`, `apps/api/src/families/family-orders.service.ts` L189-235). Add-on and new-service orders use `OperationLead.orderKind` ("New service" / "Add-on" / "Renewal", L1570) and `parentOperationLeadId` (L1568). | — |
| Invoice ID | `PaymentInvoice` (`INV-YYYYMMDD-NNNN`), `ReceivedPayment`, `PaymentVerification`, `Refund` | L2058, L2081, L3026, L3079 |
| Pause | `OrderPause` (active / ended / cancelled) | L3114 |
| Staff / roles | `User`, `Role`, `UserRole`, `UserPermission` (top of schema). Roles: Admin 1, Sales 2, SalesManager 3, Operation 4, OperationManager 5, SubAdmin 7 (`packages/permissions/src/roles.ts` L5) | — |
| Follow-ups | **Not a record.** Follow-up is a status (`follow-up` / `follow up`) plus `followUpDate`, and `future prospect` plus `futureProspectDate`, on both tables (L1409-1411, L1537-1539). `Task` (L1495) is a generic to-do with **no lead link**. | — |
| Notes / history | `LeadStatusRemark` (L1447) and `OperationLeadStatusRemark` (L1908) store each remark with `statusAtRemark`. `AuditLog` (L1311) stores before/after JSON. `FamilyActivity` (L1699) is the family timeline. There is **no per-status-change history table** with from→to and a time. | — |
| Source | `Lead.leadSource` (`web, ivrs, whatsapp, manual, crm, app`, `packages/shared/src/leads.ts` L21). `LeadAttribution` (L3184) holds source/medium/campaign and **first**Source/firstMedium/firstCampaign (website leads only). | — |
| SLA milestones | `SlaLead` (L3522) already holds `firstAttemptAt, connectedAt, requirementAt, profileSharedAt, bookedAt, closedAt`. These are filled by a job (`apps/api/src/sla/sla-engine.service.ts`). | L3522-3600 |

**All status columns are `VARCHAR`, with no Prisma enums.** So new values need no enum migration, only validation changes and a data backfill.

### 1.2 Status values and where they are defined

| Field | Values today | Defined / validated |
|---|---|---|
| `leads.status` | `follow-up, future prospect, prospect, no response, price issue, duplicate, spam` | `packages/shared/src/statuses.ts` L3-11; labels in `leads.ts` L25-33; create zod `z.enum` `leads.ts` L76; **update zod accepts any text** (`leads.ts` L106), because an Operation status can be copied onto the sales lead (see 1.3). The API rejects an unknown *new* status (`apps/api/src/sales/leads.service.ts` L420). |
| `leads.stage` | `active, inactive, closed, profile required` (default `active`) | `statuses.ts` L14; schema L1414 |
| Handoff rule | status `prospect` + stage `closed` or `profile required` → creates the Operation lead | `statuses.ts` L17-23 `goesToOperation()` |
| `operation_leads.status` | `profile, profile pending, profile shared, closed, follow up, inactive, price issue, future prospect` (`follow-up` is normalised to `follow up`) | `packages/shared/src/operations.ts` L11-23, L43; zod L79 |
| **Ongoing/Stopped** | `operation_leads.ongoing_stopped` = `ongoing / stopped` (L1558), with `stoppedRemark`, `stoppedDateTime` | `operations.ts` L25, zod L97; also `SERVICE_STATES` in `statuses.ts`. Web: `operation-lead-form.tsx` L324 (shown only when status = closed), `payments-panel.tsx` L62/L284, `operation-lead-view-dialog.tsx` L115. Mobile: `payments-section.tsx` L191, `operation-filter-sheet.tsx` L48. |
| Deployment | `Pending, In Progress, Completed, Cancelled, Stop` | `statuses.ts` L35 |
| Family status | `Prospect / Active customer / Past customer`, derived | `apps/api/src/families/family-rules.ts` L19-40 |
| Invoice | `paid / partially_paid / unpaid` (computed) | `operations.ts` `InvoiceRow` |

**Dropdowns and other hard-coded lists that must change:**
- Web:
  - `apps/web/src/components/leads/lead-form.tsx` L351-354 (status), L377 (stage), L400 (handoff hint).
  - `apps/web/src/components/operations/operation-lead-form.tsx` L69, L127-155, L231-336.
  - `apps/web/src/components/crm/quick-edit.tsx` L53 (`OPERATION_QUICK_STATUSES`), L61, L72.
  - `apps/web/src/app/(staff)/leads/leads-view.tsx` L107-149, L196 (filters, counts by status).
  - `apps/web/src/app/(staff)/operation-leads/operation-leads-view.tsx` L126-141.
  - `apps/web/src/app/(staff)/leads/[id]/lead-view.tsx` L36-42 (progress steps).
  - `apps/web/src/app/(staff)/operation-leads/[id]/operation-lead-view.tsx` L128.
  - `components/leads/pipeline-core.ts` (kanban columns = statuses).
  - `components/operations/op-ui.tsx` (tones).
  - `components/b2b-portal/lead-ui.tsx` L7-16.
  - `components/crm/home/{sales-home,ops-home,opsmgr-home,home-shared,salesmgr-parts}.tsx`.
- Mobile:
  - `apps/mobile/src/components/lead-form.tsx` L38-39, L132-160, L258.
  - `apps/mobile/src/components/operation-lead-form.tsx` L134-154, L244-265.
  - `apps/mobile/src/lib/operation-form.ts` L7-21 (its own 13-value filter list).
  - `lib/sales-lead-rules.ts` L29-32.
  - `lib/role-dashboard.ts` L126-152.
  - `(tabs)/leads.tsx` L193.
  - `operation-lead/[id].tsx` L181.
  - `components/sales-lead-stats.tsx` L130.
  - `components/b2b-bits.tsx` L6-15.
  - `lib/operation-reminder-plan.ts`.

### 1.3 How the two statuses interact today (important)
- **Sales → Operation.** `LeadsService.convertToOperation()` (`leads.service.ts` L617-660) runs on create/update when `goesToOperation`. It looks for an operation lead **by the same contact number**. If one exists, it only refreshes `dateTime` and returns (L618-627). Otherwise it creates one with `status: 'follow up'` (L643), `leadCode = CH…`, and `closedRate = prospectRate`. The sales lead keeps `prospect` + `closed` / `profile required`.
- **Operation → Sales.** `OperationLeadsService.syncSalesLead()` (`apps/api/src/operations/operation-leads.service.ts` L734-761) runs only for the Operation role (L576). It **copies the operation status into `leads.status`** (`closed`, `profile shared`, `inactive`, …). This is why the sales `status` column holds operation words. In the practice import, `leads.status` had `closed` 99, `inactive` 20, `profile` 1, `profile shared` 1, and 568 empty rows (`docs/migration/data-quality.md` L54-55).
- The result is two Lead IDs (`CH…` and the op row id), linked by a string code, and one sales status column that is overwritten by Operation. The document wants one Lead ID with two status fields.

## 2. Screens, fields and permissions

### 2.1 Where they live
| Screen | Web | Mobile |
|---|---|---|
| Sales leads list | `apps/web/src/app/(staff)/leads/leads-view.tsx` ("Edit Lead" drawer L303) | `apps/mobile/src/app/(staff)/(tabs)/leads.tsx` |
| Sales lead page | `apps/web/src/app/(staff)/leads/[id]/lead-view.tsx` | `apps/mobile/src/app/(staff)/lead/[id].tsx` |
| Sales lead form | `apps/web/src/components/leads/lead-form.tsx` | `apps/mobile/src/components/lead-form.tsx` |
| Operation leads list | `apps/web/src/app/(staff)/operation-leads/operation-leads-view.tsx` ("Edit Operation Lead" L348) | `apps/mobile/src/app/(staff)/operation-leads.tsx` |
| Operation lead page | `apps/web/src/app/(staff)/operation-leads/[id]/operation-lead-view.tsx` ("Edit Operation Lead" L402) | `apps/mobile/src/app/(staff)/operation-lead/[id].tsx` ("Edit Lead Information" L169) |
| **Edit Operation Lead form** | `apps/web/src/components/operations/operation-lead-form.tsx` | `apps/mobile/src/components/operation-lead-form.tsx` + `lib/operation-form.ts` |
| Customer profile (Family 360) | `apps/web/src/app/(staff)/families/[id]/family-view.tsx`. Tabs: overview, members, services, billing, support, activity, documents (`families.ts` L71). "New service" button L169. | `apps/mobile/src/app/(staff)/families/…`, `components/lead-family-card.tsx`, `service-orders/new.tsx` |
| Quick edit (dashboards) | `apps/web/src/components/crm/quick-edit.tsx` | — |

### 2.2 Edit Operation Lead: fields today vs the document (§8)
Fields today (web form L185-349):
- Date/Time, Executive, Customer Name, Contact No, Location, Address, Query, Query Remark.
- Status, Future contact date & time, Follow-up date & time.
- Closed Remark, Price Issue Remark, Inactive Remark (each shown only with its status).
- Shift Type, Patient Name/Gender/Age, Closed Rate, Staff Name, Vendor Closed Rate.
- Payment Plan, Ongoing/Stopped, Stopped Date/Time, Stopped Remark.
- Status remark (AI polish is required for Operation, L690-696).

| Document field | Today |
|---|---|
| Customer ID | Partly. `familyId` exists but is **not on the form**; it is shown on the detail page (`OperationLeadDetail.family`). |
| Previous Lead ID | No. `parentOperationLeadId` exists only for add-ons. |
| Customer Type (first-time / existing / previously unconverted) | No. It can be derived from the family's orders (`orderPhase`, `family-rules.ts` L19). |
| Lead Type (new / repeat / cross-sell / reactivated) | No. `orderKind` (New service / Add-on / Renewal) is the nearest. |
| Requirement Type (same / new service) | No. |
| Previous Service / Staff / Vendor | No fields. The data exists in earlier orders and deployments of the family (`family-orders.service.ts` detail L625-629, marketing feed "Other services"). |
| Preferred Staff | No. |
| Original Acquisition Source | Partly. `LeadAttribution.firstSource` exists for website leads only. Nothing for IVR / WhatsApp / manual leads. |
| Current Enquiry Source | Partly. `leadSource` holds channel words, not Google/Meta/Direct/Referral/Other. `sourceOf()` in `sla-engine.service.ts` L54-60 already makes google/meta/referral/organic/other; reuse it. |
| Booking Confirmation Date | No (only `SlaLead.bookedAt`, set by the SLA job when the op status becomes `closed`, `sla-engine.service.ts` L332). |
| Lost Reason (mandatory on Closed Lost) | No. Only free-text `priceIssueRemark` / `inactiveRemark` / `closedRemark` (op) and `inactiveStageRemark` (sales). |
| Follow-up Date & Time | Yes, but only while status = `follow up` (cleared otherwise, `operation-leads.service.ts` L672-679). |

**Sales lead form today:** Executive, Contact No, Contact Type, Customer Name, Patient Name/Gender/Age, Location, Lead Source, Query, Query Remarks, Status, Follow-up date & time, Future contact date & time, Rate (when prospect), Stage, Inactive Stage Remark, Shift Type, Status remark (`lead-form.tsx` L215-390).

### 2.3 Who may change what
- Permission catalogue: `packages/permissions/src/catalogue.ts`.
  - `leads`: `view_leads`, `view_lead_details`, `create_lead`, `edit_lead`, `delete_lead` (L27-35).
  - `operation_leads`: `view_/create_/edit_/delete_operation_leads` (L75-83).
  - `families` (L193).
- Role defaults: `roles.ts` L12+. Sales and SalesManager have no operation-lead rights. Operation and OperationManager have no sales-lead edit right.
- Data scope, sales (`leads.service.ts` L165-170): Admin/Sub Admin see all; Sales Manager sees the team (not their own); Sales sees their own.
- Data scope, operation (`operation-leads.service.ts` L139-145): the same shape. `accessWhere` (L154-165) also lets Operation open **any** lead whose status is `profile pending`, or that has a Pending deployment or unverified payout. **A permission depends on a status word here.**
- Role rules in update: Sales cannot reassign, change the number or contact type, or change the lead source (L409-457). Prospect needs a rate except for Sales (L425-428).
- `syncSalesLead` writes the sales lead only when the Operation role edits. There is no field-level separation ("sales may not set ops status") because the two statuses are in two tables.

## 3. Lead creation, repeat callers, follow-ups

| Entry point | File | Initial status | Same phone already a lead? |
|---|---|---|---|
| Staff "Add lead" | `leads.service.ts` `create` L359-393 | from the form | **No check on the server.** The web form shows a read-only family/open-enquiry advisory (`apps/web/src/components/families/lead-advisory.tsx`, `GET /families/match`). |
| Website form | `leads.service.ts` `fromWebsite` L539-565, via `website/enquiries.service.ts` L247-266 | `follow-up` / `active` | Reuses the **first lead with that number, any age, open or closed**, and only bumps `date` (L541-544). |
| IVR (MCube) | `calls/mcube.service.ts` L59-87 | none (null) | Reuses the oldest lead by phone variants; updates date / call status. |
| Tata calls | `calls/calls.service.ts` L134-135, L213-231 | `follow-up`, or `no response` for an inbound missed call | Reuses the newest lead by phone. |
| WhatsApp | `whatsapp/whatsapp-inbound.service.ts` L83-98 | `follow-up` | Reuses the newest lead by phone. |
| Customer portal / app | `customers/customers.service.ts` L280-300 | `follow-up` | 24-hour throttle per phone only. |
| Referral, B2B, doctor portal | `sales/referrals.service.ts` L164-176, `b2b/portal.service.ts` L314-362, `doctors/portal.service.ts` L295 | `follow-up` | Not checked. |
| Family "New service" | `families/family-orders.service.ts` `createService` L83-171 | lead `follow-up` + follow-up tomorrow 10:00 (L130), or order `profile pending` + `ongoing` (L156-163) | This **is** a "Create New Requirement" with a patient picker (an existing or new member). |
| Sales → Operation conversion | `leads.service.ts` L617-627 | op `follow up` | **Reuses the existing op lead for that number**, so a repeat requirement never gets a new op lead. |

- **Families link job** (`families/family-link.job.ts`): every 2 minutes, unlinked leads and orders join the family that owns the number. It never creates a family. A shared family phone with many patients is already supported (one phone → one family → many `FamilyMember`). `Lead.duplicateOfFamilyId` exists (L1425).
- **Open-lead definition already exists**: `isOpenLead()` in `family-rules.ts` L74-78 (not closed, not inactive, not duplicate, not spam).
- **Follow-ups today** are status-driven:
  - Sales reminders: `apps/api/src/sales/reminders.service.ts` L46-47, L81-82. These are web pop-ups and app push. `futureProspectReminderAt` is re-armed on change (`leads.service.ts` L470-479).
  - Operation reminders: `operations/operation-reminders.service.ts` L47-48, L80-81.
  - Follow-up calendars: `sales/dashboard.service.ts` L206-222; `operation-calendar.service.ts`.
  - SLA follow-up day: `sla-engine.service.ts` L271.
  - `cleared()` wipes `followUpDate` as soon as the status is not `follow-up` (sales L570-580, ops L672-679). So a follow-up cannot exist on a "Qualified" lead today.

## 4. Marketing app integration

- **Direction is pull only.** The CRM exposes a read-only feed (`apps/api/src/marketing-feed/`, origin only):
  - `GET /api/v1/marketing-feed/leads` and `GET /api/v1/marketing-feed/operation-leads` (`feed.controller.ts` L23-37).
  - Auth: header `X-Api-Key` = env / Admin integration key `MARKETING_FEED_KEY` (≥24 chars, `apps/api/src/config/env.ts` L268; `packages/shared/src/integrations.ts` L202, L373; guard `feed-key.guard.ts`). With no key configured the feed returns 503.
  - Query: `updatedSince`, `createdFrom`, `cursor`, `perPage` ≤200 (`feed.controller.ts` L11-17).
  - Delta: a lead is re-sent when it, one of its orders, an invoice or a payment, or any row of the same family changed (`feed.service.ts` L52-65).
  - The marketing side reads it with its generic "Read a CRM's API" (Any-CRM pull), test `digital-handling/test/integration/any-crm.int.test.ts` L154-171.
- **There are no webhooks, push, queue jobs or Prisma events towards marketing**, and **no endpoint that accepts a status back.** A marketing write-back ("statusOut" / update URL) has nothing to call in the CRM.
- **What is sent today** (`feed-mapping.ts`):
  - `status` is one of the 5 marketing words from `marketingStatus(status, stage)` (L23-32). The rules:
    - `spam`, `duplicate`, `price issue`, `inactive` → lost
    - `closed` (status or stage) → won
    - stage `inactive` → lost
    - `prospect`, any `profile*`, or stage `profile required` → qualified
    - `follow up`, `future prospect`, `no response` → contacted
    - anything else → new
  - For a sales lead, the **latest order's status wins** (L114).
  - `fields` (shown as text in marketing): 'Lead no.', Query, 'Query details', **'Sales status' = "status / stage"**, **'Operation status' = "status / ongoingStopped"** per order, Closed amount, Billing total, Received, Outstanding, Repeat customer, Other services (same family), City, Owner, Ad source (L117-131).
  - Phones, address, age and gender are never sent (L1-4, `withoutNumbers`). `value` = billed, else closed rate, else prospect rate.
  - Direct operation orders (`CHO…` / no code) go out as separate items with `source: 'operation'` (L136-158).
  - Tests: `feed.spec.ts` L66-75 ("maps every CRM status"), `apps/api/test/marketing-feed.e2e-spec.ts`.
- **Mapping problems against the document:**
  1. `prospect` + stage `closed` gives **won**, but that is only "handed to Operation". The document says Won = Booking Confirmed.
  2. Right after conversion the new op lead has status `follow up`, and the latest order wins, so marketing sees **qualified → contacted** (a step back).
  3. `price issue` / `inactive` give lost with no reason.
  4. Invalid does not exist.
- **Other things that depend on status values** (they all break or mislead if the words change):
  - Sales dashboard counts by status: `sales/dashboard.service.ts` L206-222, L390.
  - Money/ops dashboard lists: `money/dashboard-lists.service.ts` L97-207 (`profile pending`, `ongoing`).
  - `operation-stats.service.ts` L179, L196 (`ongoing`).
  - Op summary by status: `operation-leads.service.ts` L244-261.
  - SLA:
    - `sla-engine.service.ts` L38 `DEAD_LEAD=['spam','duplicate']`, L52 `OPS_DROPPED=['closed','inactive','price issue','future prospect']`, L332 (booked = op `closed`).
    - `sla.service.ts` L339-340 (the "Profile Shared" button sets op status `profile shared`), L346-360 ("Unable to share" event, which is the document's Profile Unavailable).
  - Website enquiry report: `website/reports.service.ts` L83-85.
  - Family phase / status: `family-rules.ts` L19-27, L74-78. Customer portal: `packages/shared/src/customers.ts` L93-94.
  - Automations:
    - Changing ongoing → stopped stops deployments (`operation-leads.service.ts` L571).
    - Ongoing + plan generates invoices (L573).
    - Status/date change re-arms reminders.
    - Job-request leads sync to freelancers (`leads.service.ts` L499).
  - Old-DB importer: `apps/api/scripts/import-carecrm/` writes the old words; it would bring them back if re-run.

## 5. Tests, migrations, seeds, backfill

- **Tests:**
  - API unit tests are vitest specs beside the code: `apps/api/src/sales/*.spec.ts` (leads.service, lead-schemas, reminders, dashboard …) and `apps/api/src/operations/*.spec.ts` (operation-leads.service, operation-reminders, operation-stats …), plus `marketing-feed/feed.spec.ts` and `sla/sla.spec.ts`.
  - e2e: `apps/api/test/{leads,operations,operation-reminders,operation-stats,operation-cards,families,marketing-feed,lead-intake,referral-leads}.e2e-spec.ts`.
  - Web: `apps/web/src/components/leads/pipeline-core.spec.ts`, `lib/lead-sla.spec.ts`.
  - Commands: `pnpm --filter @carelix/api test`, `test:e2e`.
- **Migrations:**
  - `apps/api/prisma/migrations/<YYYYMMDDHHMMSS>_<name>` (58; latest `20261223100000_provider_document_requests`).
  - A mirror set in `migrations-postgres/` (latest `20261223100500_…`).
  - `schema.postgres.prisma` is generated.
  - Use `db:new`, not `prisma migrate dev` (the README explains why).
- **Seeds:** `apps/api/prisma/seed.ts` seeds roles, permissions, demo users and providers. There are no lead statuses in the seed. Demo data is described in `docs/DEMO-DATA.md`.
- **Backfill pattern:** scripts in `apps/api/scripts/` (`backfill-families.ts`, `backfill-vendor-staff.ts`). A new `backfill-lead-status.ts` should be idempotent, have a dry-run report, and write history rows with actor `BACKFILL`.

### 5.1 Proposed old → new mapping (doubts marked ⚠)

**Sales** (`leads.status` + `stage`; the first matching row wins):

| Old | New sales status | Notes |
|---|---|---|
| `spam` | Spam Lead | |
| `duplicate` | Duplicate Lead | Set `duplicateOf` = the oldest earlier lead with the same phone or family, if found. |
| has an operation lead (by `leadCode`), or status is an op word (`closed`, `profile*`, `inactive`, `follow up`) | Forwarded to Operations | The op status comes from the op row. |
| `prospect` + stage `closed` / `profile required` | Forwarded to Operations | ⚠ only if an op lead exists; otherwise Qualified Lead. |
| `prospect` + `active` | Qualified Lead | |
| `price issue` | Closed Lost, reason "Price too high" (Pricing) | ⚠ if the stage is still `active`, the customer may still be negotiating. |
| stage `inactive` (other statuses) | Closed Lost, reason "Other – review" with `inactiveStageRemark` as remarks | ⚠ Many may really be Not Reachable or Invalid; they cannot be told apart automatically. |
| `future prospect` | Future Prospect + a follow-up activity at `futureProspectDate` | |
| `no response` | Not Reachable | ⚠ or Contact Attempted. |
| `follow-up` | ⚠ **Ambiguous**: it is the *default* for every new web/WhatsApp/IVR lead. Proposal: New Lead if there is no staff remark and no answered call; otherwise Contacted, keeping `followUpDate` as a follow-up activity. | |
| empty / null | New Lead | |
| — | Contact Attempted, Requirement Pending, Invalid Lead | No old equivalent. Only new data. |

**Operation** (`operation_leads.status`):

| Old | New ops status | Notes |
|---|---|---|
| `follow up` / `follow-up` / null | New Operation Lead | ⚠ Requirement Confirmed if it has an op remark. |
| `profile` | Profile Searching | |
| `profile pending` | Profile Pending | |
| `profile shared` | Profile Shared | |
| `closed` | Booking Confirmed (Won) | Booking date ⚠ from `SlaLead.bookedAt`, else the audit-log change, else `updatedAt`. |
| `future prospect` | Future Prospect + follow-up | |
| `price issue` | Closed Lost, "Price too high" (Pricing); `priceIssueRemark` → remarks | |
| `inactive` | Closed Lost, "Other – review"; `inactiveRemark` → remarks | ⚠ |
| SLA `unable_to_share` event while still pending | Profile Unavailable (alert) | ⚠ optional |

**Service status** (from `ongoingStopped` + deployments + pauses; only for Booking Confirmed):

| Today | New service status |
|---|---|
| An active `OrderPause` | Temporarily Paused |
| Ongoing + a deployment `In Progress` | Ongoing |
| Ongoing + only `Pending` deployments with a future from date | Deployment Scheduled |
| Ongoing + no deployment | Deployment Pending |
| `stopped`, last deployment `Completed` | Completed (the family "Complete" action writes `Completed`, `family-orders.service.ts` L351-360) |
| `stopped`, last deployment `Stop` | Discontinued |
| All deployments `Cancelled`, or stopped with no deployment ever | Cancelled ⚠ (counts as Cancelled After Booking) |
| — | Replacement Required (no old equivalent) |

The real distribution of status/stage values in the live DB was **not** checked (no DB queries were run). Run a `GROUP BY status, stage` on both tables before finalising.

## 6. Gaps, phase order, risks

### 6.1 Gap list against the document
1. No new status vocabularies (sales 12, ops 15) and no classification / outcome registry.
2. One Lead ID: the op lead is a separate row linked by a `leadCode` string, and Operation overwrites the sales status (`syncSalesLead`).
3. No lost reason / responsible area, and no enforcement.
4. No Service Status field (only `ongoing/stopped`).
5. Follow-up is a status, not an activity, and is wiped on status change.
6. No status history (from→to, time, actor). There are no milestone dates (qualified, forwarded, booked, deployed, paid, cancelled-after-booking), except `SlaLead`.
7. §8 op-form fields: Customer Type, Lead Type, Requirement Type, Previous Lead/Service/Staff/Vendor, Preferred Staff, Original and Current Source, Booking Confirmation Date, Lost Reason.
8. Repeat callers: website / WhatsApp / IVR reuse **any** old lead by phone, and conversion reuses the op lead by phone, so "each independent requirement = new Lead ID" is broken. The manual create has only an advisory.
9. Customer profile: "Create New Requirement" exists as **New service** (family page). **"View Previous Leads & Services" has no tab**: `FAMILY_TABS` has no enquiries tab, only services and an activity filter.
10. No Booking ID or Renewal ID records.
11. The marketing feed sends only 5 words plus free-text statuses; it has premature Won and the regression after conversion; and it has no lost reason, service/payment status, milestones or customer/patient ids. There is no inbound status endpoint.
12. Payment status per lead (Unpaid / Partial / Paid) is not stored; it can be derived from invoices.

### 6.2 Suggested CRM phase order
- **C0 Registry (no behaviour change).** `packages/shared/src/lead-status-model.ts` + spec. It holds stable keys and labels for the sales and ops statuses, the marketing classification and outcome, lost reasons with areas, service statuses, the `toMarketingStage()` 5-word mapping (`QUALIFIED` at Qualified/Forwarded, `WON` only at Booking Confirmed), and `legacyToNew()`. Add a phase-14 doc section (owner request). *The marketing app can copy these keys.*
- **C1 Schema + history.** Each change needs both a MariaDB and a PostgreSQL migration.
  - `leads`: `sales_status`, `lost_reason`, `lost_area`, `lost_remarks`, `next_follow_up_at`, `qualified_at`, `forwarded_at`, `customer_type`, `lead_type`, `requirement_type`, `previous_lead_id`, `original_source`, `current_source`.
  - `operation_leads`: `ops_status`, `service_status`, `lost_*`, `booking_confirmed_at`, `deployed_at`, `cancelled_after_booking_at`, `preferred_staff`.
  - New table `lead_status_events`.
  - Keep the old `status` / `stage` / `ongoing_stopped` columns for now. Over 40 files read them.
- **C2 Backfill.** An idempotent script with the §5.1 mapping and a dry-run report. It sends nothing to marketing beyond the normal feed delta. Make it re-runnable if the old-DB import runs again.
- **C3 One write path.**
  - A `LeadStatusService` used by sales update, ops update, conversion, the family "New service", and every inbound creator.
  - Conversion sets sales = Forwarded and ops = New Operation Lead on the **same CH code**.
  - `syncSalesLead` stops copying the ops status into the sales status.
  - Lost reason is mandatory. Follow-up becomes independent of status.
  - Rewire reminders, SLA lists, dashboards, `accessWhere`, `orderPhase` / `isOpenLead`, and the deployment/invoice automations (L571/573) to the new fields.
- **C4 Marketing feed v2** (additive; the marketing Phase 2/3 needs this before it can consume anything).
  - Per item: `salesStatus`, `opsStatus` (key + label), `marketingClass`, `opsOutcome`, `lostReason`, `lostArea`, `serviceStatus`, `paymentStatus`, the milestone timestamps, `customerId` (FAM code), `patientId`, `previousLeadId`, `leadType`, `customerType`, `currentSource`, `originalSource`.
  - Fix `marketingStatus` (Won only at Booking Confirmed; no regression after forwarding).
  - Optional `GET /marketing-feed/statuses` (the registry).
  - Decide the write-back question (§6.4).
- **C5 UI** (web + mobile):
  - New dropdowns; a lost-reason dialog; Service Status replacing Ongoing/Stopped.
  - The §8 fields on Edit Operation Lead (previous service/staff/vendor auto-filled from the family's last order and deployment).
  - Quick edit, filters, kanban, B2B tones, and the mobile filter list.
- **C6 Repeat caller.**
  - Website / WhatsApp / IVR / portal / conversion reuse only an **open** lead (`isOpenLead`). Otherwise create a new lead linked by `previous_lead_id` + family, with customer/lead type set by rule.
  - The manual create shows history and any open requirement first.
  - Family page gets a "Previous leads & services" tab. "New service" is relabelled or aliased to "Create New Requirement".
- **C7 Reports.** Funnel, lost by area, net bookings / cancellations, time in stage.

**Minimum before marketing Phase 2:** C0 + C1 + C2 + C4 (fields filled by the backfill, even before the UI). **Before Phase 3 (contracts):** C3, so values stay correct on every write path.

### 6.3 Riskiest places to change
1. `operation-leads.service.ts` `syncSalesLead` L734-761 and `accessWhere` L154-165. The second is a permission that depends on the `profile pending` status.
2. `leads.service.ts` `convertToOperation` L617-660. Phone-based reuse; it is also used by `create` / `update` / family "New service".
3. `marketing-feed/feed-mapping.ts` `marketingStatus` L23-32. Marketing conversions depend on it; changing Won timing changes ad optimisation.
4. The SLA engine (`sla-engine.service.ts` L38, L52, L271, L332; `sla.service.ts` L339). Timers can stop or restart wrongly.
5. Automations tied to `ongoingStopped`: stop deployments and generate invoices (`operation-leads.service.ts` L571-573). Money is involved.
6. Reminder jobs: sales and operation reminders, plus the `futureProspectReminderAt` re-arm. A missed or duplicate push can result.
7. Family phase / open-lead rules (`family-rules.ts` L19-27, L74-78) and the customer portal (`customers.ts` L93-94).
8. Hard-coded lists on mobile (`operation-form.ts`, `role-dashboard.ts`, `b2b-bits.tsx`). Old app builds in users' hands will send old words, so the API must keep accepting them through `legacyToNew()` for a while.
9. Dual migrations plus the generated PostgreSQL schema (`db:pg:check` in CI), and the old-DB importer.
10. Rule 1 of the project (parity with care_crm). Record the change in phase-14, or later sessions may "fix" it back.

### 6.4 Not found / open
- **No CRM endpoint receives status from marketing.** If marketing must write back, an API-key PATCH endpoint is needed. Recommendation: the CRM is the source of truth, and marketing writes nothing back for CRM-sourced leads.
- No Booking ID / Renewal ID tables. No Invalid-lead equivalent. No preferred / previous staff fields.
- The live distribution of statuses was not queried.
- Sections 6, 7 and 9 of the requirement document are missing (as the marketing plan already notes).
- Fixture mismatch: the marketing test fixture uses fields `leadNo`, `kind`, `crmStatus`, `crmStage`. The real feed sends `'Lead no.'`, `'Sales status'`, … in `fields`. Align them in C4.
