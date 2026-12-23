# CRM + marketing lead status model: plan

> Status: **plan, waiting for approval**. No code has been written.
> Inputs: [crm-status-research/source-document.txt](crm-status-research/source-document.txt), [conversion-flow.png](crm-status-research/conversion-flow.png), [research-current-code.md](crm-status-research/research-current-code.md).
> Branch: `feature/crm-status-model` (PR #10's branch was merged; start implementation from a fresh `main`).

## 0. What the document asks for, and what is missing from it

The requirement document defines:
- 12 sales statuses, each with a marketing classification (§1).
- 15 operations statuses, each with a marketing outcome (§2). Profile-sharing stages can be skipped for on-call or visit services.
- A conversion flow (image): New Enquiry → Sales → Qualified → Operations → Profile searching/sharing → Selection/negotiation → **Booking Confirmed = WON** → Service Started. Side branches: Invalid/Spam (excluded from the genuine lead count), Future Prospect (scheduled follow-up), and Closed Lost (mandatory reason).
- Four conversion levels plus Cancelled After Booking and net bookings (§3).
- A mandatory Lost Reason with a responsible area (§4).
- A separate Service Status, and follow-up as a scheduled activity instead of a status (§5).
- New operation-form fields and a repeat-customer flow (§8).
- A Customer / Patient / Lead / Booking / Deployment / Renewal / Invoice ID hierarchy, and separate Sales, Operations, Conversion Outcome, Service and Payment status fields (§10).

**Absent from the file:** sections **6, 7 and 9** are missing. Section 9 ends with a fragment ("…ing conversion events externally.") that suggests it covered sending conversion events to ad platforms, but its content is not in the file. This plan does **not** invent those sections. Where they would matter (event names and timing per platform), the plan takes the defaults below and lists them as open questions (Q8).

## 1. Facts from the code that decide the design

These were checked in the code, not only in the research note:
- `enum LeadStatus { NEW CONTACTED QUALIFIED WON LOST }` is a native Postgres enum (`packages/db/prisma/schema.prisma` L659). It is used by `leads.status` (L705), `conversion_events.stage` (L832) and `lead_score_models.googleStage` (L2627).
- `changeLead()` (`packages/core/src/lead-workflow.ts`) is the only path with audit, conversions, predicted-value settle and CRM/source write-back. Its callers are `PATCH /leads/:id` (`apps/api/src/modules/leads.routes.ts` L408, which calls `markFirstContact` itself at L412) and CRM pull (`crm-sync.ts` L678).
- `storeLead()` (`packages/core/src/lead-intake.ts` L174-227) writes `status` directly with `prisma.lead.update/create`, with no audit. `updateLeadStatusViaApi()` (`integration-hooks.ts` L428-462) is a hand-copied `changeLead` with no write-back and no settle. The portal and share-link rating write status on their own.
- Conversion event id = `${lead.id}-${stage}` (`packages/core/src/conversions.ts` L171), unique per destination. `mappingsOf()` (L38) merges `DEFAULT_CONVERSION_MAPPINGS` under the saved JSON, so **new mapping keys with defaults are backward compatible on read**. The zod `conversionDestinationSchema` (`packages/shared/src/conversions.ts` L41) builds a strict object of all 5 keys, so it is not compatible on write until relaxed.
- `readLead()` (`lead-intake.ts` L108-121) rejects an unknown status when no `statusMap` exists, and drops it when a map exists. The raw text is never stored.
- `existingLead()` matches a re-send by `crmId` and then by `auto:sha256(phone)` when the sender gives no id (L159, L166). **A repeat enquiry from the same phone without a CRM id therefore updates the old lead today.** This conflicts with "each independent new requirement = new Lead ID" (§10). See Phase 6.
- `packages/shared/src/platform-metrics.ts` is the house pattern for a typed registry in `shared` that both api and web read. The new status registry follows it.
- `LeadSettings` (L2291) holds per-workspace lead settings (`duplicateWindowHours`, `spamSignal`). This is the place for a per-workspace switch.

## 2. Target data model

### 2.1 Decisions

**D1. Keep `LeadStatus` (5 values) unchanged, and use it as the derived "marketing stage".** No `ALTER TYPE`. `leads.status` stays the column that conversions, ROI, audiences, scoring, Looker, studio SQL, billing units and copilot read. It becomes **computed** from the fine-grained fields by one pure function, `deriveStage()`. Reasons:
- `ALTER TYPE … ADD VALUE` cannot be used in the transaction Prisma wraps a migration in, and renaming or removing values needs a type swap on 3 columns.
- Event ids `${leadId}-${stage}` stay identical, so there are no re-sends and no missed dedupe.
- Saved `ConversionDestination.mappings`, `CrmConnection.stageMap`, `LeadSource.fieldMap.statusMap` and `writeConfig.statusOut` all stay valid.
- External contracts (Zapier, Make, Looker, hooks, `/api/v1/leads/:id/status`) keep working with the 5 values.

**D2. The new layers are `TEXT` columns validated by a registry in `packages/shared`, not new Postgres enums.**
- The vocabulary will change: the document already has missing sections, ops says "replace your dropdown", and lost reasons grow. A text column plus a registry needs no DB migration per value, and avoids the enum transaction problem.
- Validation lives in zod schemas generated from the registry, and in the single write service (D3). There are no DB `CHECK` constraints, because they would bring back the migration cost. Instead, an integration test asserts that every stored value is a registry key.
- Values are stable `UPPER_SNAKE` keys (e.g. `PROFILE_SHARED`). Labels live only in the registry, so relabelling is free.

**D3. One write service.** `applyLeadChange()` in `packages/core/src/lead-workflow.ts` replaces `changeLead` (which stays as a thin alias during the transition). **All** writers call it:
- the PATCH route,
- CRM pull,
- `storeLead` (both update and create),
- `updateLeadStatusViaApi`,
- portal and share rating,
- call scoring (`call-tracking.ts` L368),
- offline sales (`offline-sales.ts` L509).

It owns all of the following in one transaction: validation, `deriveStage`, milestone timestamps, the history row, audit, and lost-reason enforcement. After the commit it runs the side effects: conversions, value update, predicted settle, first contact, write-back. Per-caller options keep today's differences explicit instead of copy-pasted:
- `writeBack: "all" | "exceptOrigin" | "none"`,
- `markContact: "status" | "crm" | false`,
- `eventTime`,
- `enforceLostReason: "strict" | "flag"`.

**D4. The source of truth is `packages/shared/src/lead-status-model.ts`** (with a `.test.ts`). It holds:
- `SALES_STATUSES`: key, label, classification, order, `isOpen`.
- `OPS_STATUSES`: key, label, outcome, `alert`, `skippable`, order.
- `MARKETING_CLASSES`: key, label, `stage: LeadStatus`, `genuine: boolean`.
- `OPS_OUTCOMES`.
- `LOST_REASONS`: key, label, `area`, `requiresRemarks`.
- `RESPONSIBLE_AREAS`.
- `SERVICE_STATUSES`.
- `CONVERSION_LEVELS`.
- `deriveStage()`, `legacyToFine()`, `parseStatusInput()` (aliases: key, label, old 5 values; case and space insensitive).
- Metric predicates: `QUALIFIED_STAGES = ["QUALIFIED","WON"]`, `isQualifiedStage()`, `GENUINE_EXCLUDED_CLASSES`.

Web, api, core, Zapier docs and studio SQL all import from here.

**D5. Per-workspace opt-in.** This is a multi-tenant marketing app, and most workspaces are not a staffing or care business. Add `LeadSettings.statusModel TEXT DEFAULT 'SIMPLE'` with the values `SIMPLE | SALES_OPS`. With `SIMPLE`, the UI and APIs behave exactly as today. The fine-grained fields are still filled from `legacyToFine()`, so turning the model on later has data to show. With `SALES_OPS`, the UI shows sales and ops statuses, lost reasons and service status.

**D6. Invalid / Spam / Duplicate vs `LeadQuality`.**

| Sales status | Classification | Derived `status` | `quality` | Conversions | Lead ROI / genuine count |
|---|---|---|---|---|---|
| Spam Lead | SPAM | LOST | set to `SPAM` with `qualityOverride=true` (a person decided) | as today for SPAM: skipped, or sent once as LOST when `spamSignal` | excluded (already excluded via `quality`) |
| Invalid Lead | INVALID | LOST | unchanged (`VALID`) | LOST event ("Disqualified"), a useful negative signal; unchanged behaviour | excluded from **genuine** leads (new metric), still in raw "all leads" |
| Duplicate Lead | DUPLICATE | LOST | unchanged | **no** LOST event (the original lead carries the signal). New rule in `queueLeadConversions` keyed on `marketingClass` | excluded from genuine; `duplicateOfLeadId` points at the original |

- The automatic spam check keeps writing `quality`. A lead it marks `SPAM` is **not** given sales status Spam automatically; it shows as "Suspected spam" until a person confirms it.
- Clearing a manual Spam (moving to any other sales status) resets `quality` to `VALID` with `qualityOverride=true`.

### 2.2 New columns on `leads` (all nullable or defaulted, so adding them is safe)

| Column | Type | Purpose |
|---|---|---|
| `salesStatus` | text | §1 key, e.g. `CONTACT_ATTEMPTED` |
| `opsStatus` | text | §2 key; null until forwarded |
| `marketingClass` | text | derived from sales or ops (stored for filters and SQL) |
| `opsOutcome` | text | derived (`QUALIFIED`, `IN_PROGRESS`, `IN_PROGRESS_ALERT`, `WON`, `NURTURING`, `LOST`) |
| `lostReason`, `lostArea`, `lostRemarks` | text | §4. `lostArea` is derived from the reason and stored for grouping |
| `lostReasonMissing` | boolean default false | set when an external writer closes a lead without a reason |
| `serviceStatus` | text | §5 |
| `paymentStatus` | text | `UNPAID / PARTIAL / PAID / REFUNDED` (§10 "Payment Status") |
| `qualifiedAt`, `forwardedAt`, `bookingConfirmedAt`, `deployedAt`, `paidAt`, `cancelledAfterBookingAt`, `lostAt`, `closedAt` | timestamptz | stage milestones, set once, first time reached (cancel clears nothing) |
| `bookingValue`, `paidAmount` | decimal(14,2) | `value` stays as is (it is what conversions read); see §4 |
| `nextFollowUpAt` | timestamptz | denormalised from `lead_follow_ups` for filters and the inbox |
| `externalStatus`, `externalStatusAt` | text, timestamptz | raw text a CRM or webhook sent (Phase 0). Allows remapping later |
| `duplicateOfLeadId`, `previousLeadId` | text | §1 Duplicate, §8 Previous Lead ID |
| `customerId`, `patientId` | text FK (Phase 6) | §10 |
| `customerType`, `leadType`, `requirementType`, `preferredStaff` | text | §8 values |
| `originalSource`, `currentSource` | text | §8. `currentSource` is normalised to Google / Meta / Direct / Referral / Other from `platform`/`source`/`gclid`/`ctwaClid` |
| `bookingRef`, `deploymentRef`, `renewalRef`, `invoiceRef` | text | external ids when the CRM is external (Q1) |

Indexes:
- `(workspaceId, salesStatus)`, `(workspaceId, opsStatus)`, `(workspaceId, nextFollowUpAt)`, `(workspaceId, lostArea)`.
- `(workspaceId, phoneKey)`, where `phoneKey` is a new column holding the last 10 digits, the same normalisation `OfflineSale.phoneHash` uses (Phase 6).

### 2.3 New tables

- **`lead_status_events`** (Phase 0), the history:
  - Columns: `id, workspaceId, leadId, at, actorKind (USER|CRM|SOURCE|API|PORTAL|AI|OFFLINE_SALE|SYSTEM|BACKFILL), actorId, via, field (stage|sales|ops|service|payment|lostReason|followUp), from, to, stageFrom, stageTo, lostReason, remarks, externalStatus`.
  - Indexes: `(leadId, at)` and `(workspaceId, field, at)`.
  - `AuditLog` keeps its rows (it is the org-wide audit). History is the per-lead timeline and the source for time-in-stage reports.
- **`lead_follow_ups`** (Phase 5): `id, workspaceId, leadId, dueAt, assignedToId, note, doneAt, doneById, outcome`.
- **`customers`, `patients`** (Phase 6):
  - `customers`: workspaceId, `customerNo`, phoneKey, name, email, firstSource, firstLeadId, createdAt.
  - `patients`: customerId, name, relation, age/notes.
  - One phone → one customer → many patients (a shared family number).
- **`bookings`, `deployments`, `renewals`** (Phase 6, only if the marketing app is the system of record; see Q1). Otherwise the `*Ref` text columns are enough.

### 2.4 Mapping tables (encoded in the registry)

**Sales status → marketing classification → `LeadStatus`**

| Sales status (key) | Classification | Stage |
|---|---|---|
| New Lead `NEW_LEAD` | New | NEW |
| Contact Attempted `CONTACT_ATTEMPTED` | Pending | CONTACTED |
| Not Reachable `NOT_REACHABLE` | Pending | CONTACTED |
| Contacted `CONTACTED` | Contacted | CONTACTED |
| Requirement Pending `REQUIREMENT_PENDING` | Pending | CONTACTED |
| Qualified Lead `QUALIFIED_LEAD` | Qualified | QUALIFIED |
| Forwarded to Operations `FORWARDED_TO_OPS` | Qualified | QUALIFIED |
| Future Prospect `FUTURE_PROSPECT` | Nurturing | CONTACTED, or QUALIFIED if `qualifiedAt` is set |
| Closed Lost `CLOSED_LOST` | Lost | LOST |
| Invalid Lead `INVALID` | Invalid | LOST |
| Spam Lead `SPAM` | Spam | LOST (+ quality SPAM) |
| Duplicate Lead `DUPLICATE` | Duplicate | LOST |

"Pending" maps to CONTACTED because that keeps today's speed-to-lead meaning: leaving NEW marks first contact (`leads.routes.ts` L412). Contact Attempted is an attempt, and the SLA should stop on it. If the business wants the SLA to stop only on Contacted, that is Q6.

**Ops status → outcome → `LeadStatus`** (applies when `opsStatus` is set; ops then governs the stage)

| Ops status | Outcome | Stage |
|---|---|---|
| New Operation Lead, Requirement Confirmed | Qualified | QUALIFIED |
| Profile Searching, Profile Pending, Profile Shared, Awaiting Customer Response, Interview Scheduled, Profile Rejected, Profile Selected, Negotiation, Awaiting Booking Confirmation | In Progress | QUALIFIED |
| Profile Unavailable | In Progress – Alert (`alert=true`) | QUALIFIED |
| Booking Confirmed | Won | WON |
| Future Prospect | Nurturing | QUALIFIED |
| Closed Lost | Lost | LOST |

Skippable ops stages: no transition graph is enforced. Any ops status can be set from any other, so on-call or visit services jump straight to Booking Confirmed. History records the path.

**`deriveStage(lead)` rules, in order:**
1. If `opsStatus` is set, use the ops outcome stage.
2. Otherwise use the sales classification stage.
3. `serviceStatus` and payment **never** change the stage. Discontinued or Cancelled leave a WON lead WON (§5 "the original lead remains Won").

**Legacy writes** (old API, portal, AI call scoring, offline sale, CRM maps still pointing at the 5 values) go through `legacyToFine(target, lead)`, and are applied **only if they change the derived stage**. So a CRM re-sending "CONTACTED" does not overwrite "Not Reachable".

| Legacy value | Fine-grained result |
|---|---|
| NEW | `NEW_LEAD` |
| CONTACTED | `CONTACTED` |
| QUALIFIED | `QUALIFIED_LEAD` |
| WON | `FORWARDED_TO_OPS` + ops `BOOKING_CONFIRMED` |
| LOST | `CLOSED_LOST`, or ops `CLOSED_LOST` if the lead is in ops |

### 2.5 Shared Lead ID ("forwarding must not create another lead")

- "Forward to Operations" is an action on the same `leads` row: sales becomes `FORWARDED_TO_OPS`, ops becomes `NEW_OPERATION_LEAD`, and `forwardedAt` is set. No row is created.
- Ops and sales keep their own status columns on one Lead ID.
- The visible Lead ID is `lead.id`. An optional human number (`L-000123`) can come from a per-workspace counter (Q7). For leads from an external CRM, its own id (`crmId`) is shown as "CRM Lead ID".
- `CrmLeadLink` keeps tying one lead to its CRM record(s). If an external CRM has separate sales and ops records for one enquiry, both link to the same lead through `CrmLeadLink` rows with different objects (lead / deal), as deal-over-lead precedence already does (`crm-sync.ts` L640-646).

## 3. Lost reason enforcement

- Registry `LOST_REASONS` holds the 13 reasons from §4, each with its area. `OTHER` requires `lostRemarks` of at least 5 characters.
- **In-app** (PATCH, UI): `enforceLostReason:"strict"`. Setting `CLOSED_LOST` (sales or ops) without a reason returns 422 `lost_reason_required`, and the UI opens a mandatory dialog.
- **External writers** (inbound webhook, Any-CRM pull, native CRM sync, Zapier/Make, portal "bad" rating): `"flag"`. The change is **accepted**, because rejecting it would lose CRM data and break senders.
  - The service sets `lostReasonMissing=true` and writes `lostArea = "UNKNOWN"`.
  - The lead appears in a "Needs lost reason" inbox filter, and reports show a "Not recorded" bucket.
  - Senders can map a lost-reason field: `fieldMap.fields.lostReason` and a `lostReasonMap` alongside `statusMap`. CRM sync can do the same with a per-connection `lostReasonField` setting.
  - The portal "bad" rating sets `lostReason=OTHER, remarks="Client rated as bad"`, with a `CLIENT_RATED_BAD` source tag.
- **Invalid / Spam / Duplicate** need no lost reason. They are classifications, not lost genuine leads.
- **Backfill:** existing LOST rows get `lostReasonMissing=true`, plus a one-off "Not recorded (before reasons)" in reports. They are not flagged in the inbox, so it is not flooded; the filter defaults to leads lost after the cutover.

## 4. Conversion levels and what goes to Meta / Google / WhatsApp

| Level | Trigger | Stored as | Event id | Default send |
|---|---|---|---|---|
| Qualified | stage reaches QUALIFIED | existing `QUALIFIED` stage | `${id}-QUALIFIED` (unchanged) | Meta + Google, as configured today |
| Won = Booking Confirmed | ops `BOOKING_CONFIRMED` (or legacy WON) | existing `WON` stage, `bookingConfirmedAt` | `${id}-WON` (unchanged) | Meta + Google (primary optimisation event); WhatsApp "Purchase" via existing `STAGE_EVENTS` |
| Successful Deployment | `serviceStatus` reaches `ONGOING` (or `deployedAt` set) | new conversion key `DEPLOYED` | `${id}-DEPLOYED` | **off by default** (opt-in in wizard) |
| Paid Customer | `paymentStatus=PAID` / `paidAt` | new conversion key `PAID`, value = `paidAmount` | `${id}-PAID` | **off by default**. When on, recommend Google "secondary" action so bidding does not double count with WON |

Implementation:
- `ConversionMappings` becomes `Record<ConversionKey, ConversionMapping>`, where `ConversionKey = LeadStatus | "DEPLOYED" | "PAID"`.
- `DEFAULT_CONVERSION_MAPPINGS` gains `DEPLOYED` (`"ServiceStarted"`, send:false) and `PAID` (`"Purchase"`, send:false). `mappingsOf()` already merges defaults, so stored JSON stays valid. Relax the zod schema so the two new keys are optional.
- `ConversionEvent.stage` stays `LeadStatus` (it is set to `WON` for both milestone rows). Add a nullable `milestone TEXT` column. Event ids for the old stages do not change.
- **Cancelled After Booking:** `serviceStatus=CANCELLED` before `deployedAt` sets `cancelledAfterBookingAt`. The stage stays WON. Net bookings = bookings − cancelled after booking.
  - Optional workspace setting `retractCancelledBookings` (default off) calls the Google adjustment path that `retractPredictedConversions` already uses. Meta has no retraction, so nothing is sent there.
- Profile Shared, Negotiation and an invoice being generated never trigger Won (§3). This is enforced because only `BOOKING_CONFIRMED` maps to WON.
- Section 9 of the document (likely external conversion events) is missing. The event names and the send defaults above are proposals (Q8).

## 5. Inbound and outbound contracts (all backward compatible)

- **Status target type.** A new `StatusTarget` is either one of the 5 legacy values or a prefixed fine key: `sales:QUALIFIED_LEAD`, `ops:PROFILE_SHARED`, `service:ONGOING`, `payment:PAID`.
  - `leadFieldMapSchema.statusMap` (`shared/lead-intake.ts` L48), `crmSettingsSchema.stageMap` (`shared/crm.ts` L90) and `CrmStageMap` accept the union. Old saved maps validate unchanged.
- **`/api/inbound/leads`** (`lead-intake.routes.ts`, `readLead`):
  - Without a map, `parseStatusInput` accepts the old 5, the registry keys and the labels ("Profile Shared", "profile_shared"). Only unknown text is rejected, as today.
  - The raw text is always stored in `externalStatus`.
  - New optional body fields: `salesStatus`, `opsStatus`, `serviceStatus`, `paymentStatus`, `lostReason`, `lostRemarks`, `followUpAt`, `bookingValue`, `paidAmount`, `customerId`/`patientRef`, plus the IDs. All are added to `ALIASES` and `LEAD_MAP_TARGETS`.
- **`PATCH /api/v1/leads/:id/status`** (`apiLeadStatusSchema`, `integrations-api.ts` L35):
  - `status` becomes optional.
  - Add the optional fields above. At least one status-type field is required.
  - The response adds the new fields. Old clients sending `{status:"WON"}` behave as today.
- **New `GET /api/v1/lead-statuses`**: returns the registry, used by Zapier/Make dynamic dropdowns.
- **`statusOut` / write-back:**
  - `writeStatusOutSchema` (`shared/lead-intake.ts` L105) accepts the new keys too.
  - `renderWrite` (`custom-crm.ts` L438) uses the most specific configured word (ops, then sales, then stage). It defaults to the registry label when the workspace is `SALES_OPS`, and to the old English words otherwise.
  - `stageForStatus` prefers a stage mapped to the exact fine key, then falls back to the derived stage.
  - `suggestStatus` PATTERNS gain fine targets for `SALES_OPS` workspaces (invalid→`sales:INVALID`, spam→`sales:SPAM`, duplicate→`sales:DUPLICATE`, not reachable, follow up→`sales:FUTURE_PROSPECT`, booked→`ops:BOOKING_CONFIRMED`, profile shared, and so on). Existing tests keep the legacy results for `SIMPLE`.
- **Zapier** (`integrations/zapier/creates/update-lead-status.js`, `create-lead.js`):
  - Keep the `status` field.
  - Add `sales_status`, `ops_status`, `service_status` and `lost_reason`, with dynamic choices from `/lead-statuses`.
  - Bump the minor version. Update the Make docs (`integrations/make/README.md`).
- **Hooks** (`integration-hooks.ts` L113-130):
  - The payload `leadHookData` adds `sales_status, ops_status, marketing_class, lost_reason, lost_area, service_status, payment_status, booking_confirmed_at, deployed_at, paid_at`.
  - New events `lead.deployed`, `lead.paid` and `lead.lost`, polled on the milestone timestamps the same way `lead.won` is.
  - `lead.status_changed` keeps firing as today.
- **Looker / Data Studio** (`integrations-api.routes.ts` L151-280, `integrations/looker-studio/Code.gs`, `core/studio/sources.ts`, `studio/catalog.ts`, `data-exports.ts`):
  - New dimensions: `sales_status`, `ops_status`, `marketing_class`, `lost_reason`, `lost_area`, `service_status`, `payment_status`, `customer_type`, `lead_type`, `current_source`.
  - New `lead_roi` metrics: `genuine_leads`, `bookings`, `cancelled_after_booking`, `net_bookings`, `deployments`, `paid_customers`, `paid_revenue`.
  - The existing `qualified` and `won` keep their meaning.

## 6. UI

- **Leads page** (`apps/web/app/w/[workspaceId]/leads/page.tsx`, `filters.ts`):
  - Tabs stay by stage.
  - In `SALES_OPS` workspaces, add filters for sales status, ops status, classification, lost reason / area, service status, "Follow-up due (today / overdue)", "Needs lost reason" and "Ops alert" (Profile Unavailable).
  - The row badge shows the sales status, and the ops status when set.
  - `STATUS_TONE` moves to the registry.
  - Split the sheet (L647-710) into `components/leads/lead-detail.tsx`.
- **Lead detail sheet:**
  - Two selects (Sales, Operations), with a "Forward to Operations" button.
  - Service and payment status, the milestone dates, value fields, follow-up scheduler, history timeline (from `lead_status_events`), and the raw CRM status.
  - **Lost reason dialog** (`components/leads/lost-reason-dialog.tsx`): opens on Closed Lost; reason select grouped by area; remarks required for Other. Saving is blocked until it is filled.
- **Follow-ups:**
  - Schedule (date+time, assignee, note) at any open stage. Future Prospect asks for one.
  - "Due" badge, and a reminder via the existing SLA/alert cron in `lead-routing.ts` (a push to the assignee).
- **Customer profile** (`apps/web/app/w/[workspaceId]/customers/[customerId]/page.tsx`, Phase 6):
  - Patients, a leads and services timeline, and bookings/deployments.
  - Buttons **Create New Requirement** (a new lead with `previousLeadId`, customer and patient prefilled, `leadType` REPEAT or REACTIVATED by rule) and **View Previous Leads & Services**.
- **Repeat detection by phone before create:**
  - The manual "Add lead" flow and the inbound path look up `customers` by `phoneKey`.
  - In the UI: show the history, any **open** requirement, and the patient picker (one family number, several patients). Then choose: update the open lead, create a new requirement, or add a patient.
  - On inbound (nobody to ask): if an open lead exists for that customer, update it (as today). If only closed leads exist, **create a new lead** linked by `previousLeadId` with `customerType=EXISTING` or `PREVIOUSLY_UNCONVERTED`. This changes the `auto:` phone `crmId` rule in `existingLead()`, so the phone match only reuses open leads.
- **Reports** (`leads/lead-roi.tsx`, `lead-roi.routes.ts`, studio):
  - Funnel by stage: genuine → qualified → booked → deployed → paid, per channel and campaign.
  - Lost reasons by responsible area. This is the §4 "marketing vs internal failure" view.
  - Net bookings and cancellations after booking.
  - Time in stage, from history.
  - Ops alerts.
- **Conversions wizard** (`components/conversions/wizard.tsx`): two extra rows (Service started, Paid), off by default, with a double-count warning for Google.

## 7. Phased delivery

Each phase is shippable alone, behind `statusModel` where it is visible. Migrations follow `packages/db/prisma/migrations/<ts>_<name>`; the latest is `20270128140000_metrics_extra_counters`.

### Phase 0: one write service + history (no behaviour change)
- **Migration** `20270129100000_lead_status_history`: `lead_status_events`, plus `leads.externalStatus` and `externalStatusAt`.
- **Core:**
  - `lead-workflow.ts`: `applyLeadChange()` with the options from D3, and `changeLead` kept as an alias.
  - Move `markFirstContact` into it, keeping each caller's current option.
  - `lead-intake.ts` `storeLead`/`ingestLeads`: call the service for status/note/value (`writeBack:"none"`, `markContact:"crm"`, `eventTime` as today) and store `externalStatus`.
  - `integration-hooks.ts` `updateLeadStatusViaApi`: replace its body with the service (`writeBack:"none"`, keeping today's effects).
  - `portal.routes.ts` L441-459, `site-share.routes.ts` L68-88, `call-tracking.ts` L368, `offline-sales.ts` L509: all go through the service.
- **Only intended difference:** inbound, API and portal changes now get audit and history rows. Write-back stays as it was per path. Decide in review whether inbound should write back to *other* CRMs (Q9).
- **Backfill (script, idempotent):** `lead.status_changed` `AuditLog` rows → `lead_status_events` (`actorKind=BACKFILL`).
- **Tests:**
  - Unit: `packages/core/src/lead-workflow.test.ts`, checking each option.
  - Integration: extend `test/integration/lead-intake`, `api-b/leads-workflow`, `zapier-hooks`, `client-portal`, `call-tracking`, `offline-sales`. Each asserts one history row per change, identical conversion events and ids, and an unchanged write-back count.
- **Rollback:** drop the table and the 2 columns. No existing column changes.

### Phase 1: registry + metric helpers (pure refactor)
- `packages/shared/src/lead-status-model.ts` + tests (mapping tables from §2.4, `deriveStage`, `legacyToFine`, `parseStatusInput`).
- Replace the ~20 hard-coded "QUALIFIED or WON" sites with `QUALIFIED_STAGES` / `isQualifiedStage` (TS) and a shared SQL fragment helper (`core/studio/sources.ts`, raw SQL):
  - `leads.routes.ts` L250, `lead-roi.routes.ts` L113, `integrations-api.routes.ts` L257,
  - `site-attribution`, `site-analytics`, `data-exports`, `copilot-tools`, `site-ai-summary`, `site-weekly`, `client-updates`, `workspace-goals`, `client-billing`, `budget-optimizer`, `incrementality`, `mmm`, `audiences`, `lead-routing`, `predicted-conversions`.
- `studio/catalog.ts` `STATUS_VALUES` and the copilot tool enum read from the registry.
- **Tests:** the existing suites must pass unchanged. Add a unit test that greps for the literal `"QUALIFIED", "WON"` pairs outside the registry (a lint-style guard).

### Phase 2: fine-grained statuses, lost reason, service and payment status
- **Migration** `…_lead_status_model`: the columns in §2.2 except customer/patient/follow-up, the indexes, and `lead_settings.statusModel`.
- **Service:** validates the new inputs, derives `marketingClass`/`opsOutcome`/`status`, sets milestones and `lostArea`, enforces lost reason (strict/flag), applies the Spam↔quality rule and the Duplicate no-send rule (`conversions.ts`).
- **API:**
  - `PATCH /leads/:id` (`leads.routes.ts` L394) accepts the new fields.
  - `LeadDTO`, `LeadQuery` and `UpdateLeadInput` in `shared/dto.ts` get them too.
  - The list endpoint gets the new filters.
- **Web:** the leads page filters, the detail sheet, the lost-reason dialog, and the `statusModel` toggle in lead settings.
- **Backfill (script, batched, idempotent, `actorKind=BACKFILL`):**

  | `status` | Sales / ops | Milestones |
  |---|---|---|
  | NEW | sales `NEW_LEAD` | |
  | CONTACTED | sales `CONTACTED` | |
  | QUALIFIED | sales `QUALIFIED_LEAD` | `qualifiedAt` = first audit/history time, else `statusUpdatedAt` |
  | WON | sales `FORWARDED_TO_OPS`, ops `BOOKING_CONFIRMED` | `bookingConfirmedAt` from history / the `${id}-WON` conversion event `createdAt` / `statusUpdatedAt`; `qualifiedAt` the same if missing |
  | LOST | sales `CLOSED_LOST`, `lostReasonMissing=true` | `lostAt` |

  `quality=SPAM` rows are left alone, so they are not reclassified. The backfill sends **no** conversions: it calls no side effects, and the derived status equals the stored status.
- **Tests:**
  - Unit: registry mappings, derive, legacy no-overwrite, lost-reason strict/flag, Spam↔quality.
  - Web: `leads/page.test.tsx`, `workflow.test.tsx`, `filters.test.ts`, and a new `lost-reason-dialog.test.tsx`.
  - Integration: `leads-workflow` (Forward to Ops keeps one id; Booking Confirmed sends exactly one `-WON` event; Discontinued leaves WON), `conversions` (Duplicate is not sent; event ids unchanged after backfill), and a backfill test on fixture rows.
- **Rollback:** columns are additive. `status` is never rewritten by the backfill, so dropping the columns restores today.

### Phase 3: contracts
- `StatusTarget` union in `shared/lead-intake.ts`, `shared/crm.ts` and `integrations-api.ts`.
- `readLead` uses `parseStatusInput` and accepts the new body fields and the lost-reason map.
- `crm-sync.ts` `applyRecord` takes fine targets, and the per-connection `lostReasonField`.
- `custom-crm.ts` `renderWrite`/`statusOut`, `stageForStatus`, and the PATTERNS update.
- `GET /api/v1/lead-statuses`.
- Hooks payload and new events.
- Looker `leads`/`lead_roi` fields and `Code.gs`. Zapier creates/triggers plus `integrations/zapier/test/hooks.test.js`. Make README.
- Web: the `crm-sync.tsx` stage picker and the `lead-source-tools.tsx` statusMap/statusOut UI show grouped options (Stage / Sales / Ops / Service).
- **Tests:**
  - Unit: `shared/crm.test.ts` (old maps still parse; fine-target suggestions), `custom-crm.test.ts`, `crm-write-back.test.ts`.
  - Integration: `lead-intake` (old 5 unchanged; labels accepted; unknown still rejected without a map; `externalStatus` stored; CLOSED_LOST without a reason is accepted and flagged), `any-crm`, `crm-sync`, `looker-api`, `zapier-hooks`.
- **Rollback:** schemas are supersets. Reverting the code leaves stored fine targets in maps, so add a guard that ignores unknown targets (already the behaviour of an unmapped stage).

### Phase 4: conversion levels
- **Migration:** `conversion_events.milestone TEXT NULL`.
- `shared/conversions.ts`: `ConversionKey`, new defaults (off), optional keys in the zod schema.
- `core/conversions.ts`: queue `DEPLOYED`/`PAID` when the milestone is first set; `retractCancelledBookings` option.
- `whatsapp-conversions.ts`: unchanged unless Q8 says otherwise.
- `wizard.tsx`, `panel.tsx`, `event-sheet.tsx`, `playbooks.ts`.
- **Tests:** `conversions` integration (no change for destinations that never enable the new rows; `-DEPLOYED`/`-PAID` ids are deduped; a cancel before deployment sends nothing to Meta), and `web conversions/page.test.tsx`.

### Phase 5: follow-ups
- **Migration:** `lead_follow_ups` + `leads.nextFollowUpAt`.
- The service keeps `nextFollowUpAt` in sync.
- Reminders in the `lead-routing.ts` cron.
- UI scheduler and filters. `PATCH`/inbound `followUpAt`.
- **Tests:** unit (next-due computation), integration (reminder fires once; Closed Lost or Won closes open follow-ups), and web.

### Phase 6: customers, patients, repeat leads, IDs
- Answer Q1 first.
- **Migration:** `customers`, `patients`, `leads.customerId/patientId/phoneKey/previousLeadId/customerType/leadType/requirementType/preferredStaff/originalSource/currentSource`, and the `*Ref` columns. Optionally `bookings`/`deployments`/`renewals`.
- **Backfill:** group existing leads by workspace + `phoneKey` into customers. `originalSource` is the first lead's source.
- **Repeat detection:** in the manual create route and in `existingLead()` (only open leads are reused).
- **Auto-populate:** previous service, staff and vendor from the last booking or deployment.
- **UI:** customer page and its buttons; "Add lead" history check.
- **Tests:**
  - Unit: phone normalisation.
  - Integration: same phone + an open lead → update; same phone + only closed leads → a new lead with `previousLeadId`; a family number → 2 patients and 1 customer.
  - Web: the customer page.
- **Rollback:** the new tables/columns are nullable. Repeat detection sits behind `statusModel`.

### Phase 7: reports
- Funnel, lost-reason-by-area, net bookings, cancellations, time-in-stage and ops alerts in Lead ROI and studio sources.
- `genuine_leads` (excludes Invalid, Spam and Duplicate) becomes the ROI denominator **only in `SALES_OPS` workspaces**, with a visible note.
- **Tests:** `lead-roi`, `studio-engine`, `studio-parity`, `data-exports` integration; `lead-roi-insights.test.ts`.

## 8. Open questions for the user

1. **Is there an external CRM with its own database (which one, what API), or is this marketing app the CRM for Carelix?** This decides whether bookings, deployments, renewals, invoices and patients are real tables here (Phase 6 full) or only reference IDs synced from the CRM.
2. Who sets the ops statuses: ops staff logged into this app, or the CRM syncing them in? Do ops users need their own role or permissions (e.g. sales cannot set ops statuses)?
3. **Won for already-synced leads:** should today's WON rows be treated as Booking Confirmed (the plan's default), or were some of them "paid" or "deployed"? Should their dates come from `statusUpdatedAt`?
4. Should Successful Deployment and Paid be sent to Meta/Google at all, or only reported? Should a cancellation after booking retract the Google conversion?
5. Should Invalid leads still send the "Disqualified" event to Meta/Google? Should Duplicate be silent (the plan's default)?
6. Does "Contact Attempted" stop the speed-to-lead SLA, or only "Contacted"?
7. Do you want a human-readable Lead number (L-000123) and Customer number, or are the existing IDs enough?
8. Sections **6, 7 and 9** of the document are missing. Please share them, especially 9 (sending conversion events externally), before Phase 4.
9. Should a status change that arrives from an inbound webhook be written back to *other* connected CRMs (today it is not)?
10. Should the new model apply only to the Carelix workspace(s) (the plan's default: a per-workspace switch), or become the default for everyone?
11. When an external CRM closes a lead as Lost without a reason, is "accept and flag for review" correct, or must it be rejected?

## 8a. Decisions from the user (answers to the questions above)

- **Q1 CRM:** Carelix's CRM is a separate system with its own database. This app only shows and updates its leads, so Phase 6 stores reference IDs (Customer, Patient, Booking, Deployment, Renewal) and statuses synced from the CRM, not full booking/deployment tables.
- **Q10 Scope:** the new model applies to every workspace that has the Carelix CRM (and the marketing-side lead sources) connected. Those connections already exist; only the status vocabulary changes. Use the connection to switch the model on (`statusModel = SALES_OPS`), not a manual per-workspace toggle.
- **Q3 Existing Won leads:** their statuses are to be changed to the new vocabulary too, as in the document: backfill existing leads to the new sales/ops status (WON becomes Booking Confirmed, and likewise for the other old values per the mapping tables). The backfill must send no ad conversions and no CRM write-backs.
- **Q4 Ad events:** Successful Deployment and Paid are reported only. Meta/Google receive Qualified and Won (Booking Confirmed) as today. The DEPLOYED and PAID conversion keys stay off.
- **Q2 Ops statuses:** set in the Carelix CRM and synced in. No ops role or permission is needed in this app.
- **Q11 Lost without reason:** a Lost update from the CRM without a reason is accepted and flagged into the "Needs lost reason" queue. Sync never stops. In-app changes still require a reason.
- **Q5 Invalid:** Invalid still sends the "Disqualified" event to Meta/Google (as today). Duplicate stays silent.
- **Q6 SLA:** Contact Attempted stops the speed-to-lead timer.
- Still open: Q7 (lead/customer numbers), Q8 (sections 6, 7, 9 of the document), Q9 (write webhook-sourced status changes back to other CRMs). None blocks Phases 0-3.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Re-sent or duplicated ad conversions | The `LeadStatus` values and event ids do not change. The backfill triggers no side effects. Tests assert identical `eventId`s before and after |
| A legacy writer overwrites a fine status (CRM sends "CONTACTED" over "Not Reachable") | `legacyToFine` applies only when the derived stage changes; unit tests cover this |
| Metrics diverge across ~20 Q+W sites | Phase 1 central helper + guard test before any new state exists |
| Inbound repeat-phone merge breaks "new requirement = new lead" | Phase 6 changes `existingLead` to reuse only open leads; integration tests; behind `statusModel` |
| External integrations break | All schemas are supersets; old 5 values accepted everywhere; Zapier minor version; contract tests |
| Text columns accept junk | Only the service writes them; zod from the registry; an integration test checks stored values against the registry |
| Spam set in two places drifts | Sales Spam writes `quality` with an override; one rule in the service; auto spam never sets the sales status |
| Lost-reason data quality from CRMs | Flag + inbox queue + "Not recorded" bucket; optional per-source reason mapping |
| Large backfill on `leads` | Batched by id, idempotent, resumable; new columns nullable (no table rewrite); indexes created `CONCURRENTLY` via raw SQL if the table is large |
| Unclear ownership of ops/booking data (Q1/Q2) | Phases 0-5 do not depend on it; Phase 6 waits for the answer |
| Missing doc sections 6/7/9 | No behaviour is invented; Phase 4 defaults are off until Q8 is answered |
