# CRM status model: how the code works today

Read-only research on branch `feature/crm-status-model`. All paths are relative to the repo root. Line numbers are from the current working tree.

The requirement is in `docs/plans/crm-status-research/source-document.txt` and `conversion-flow.png`. It asks for 12 sales statuses, each with a marketing classification, plus 15 operations statuses with marketing outcomes. Sales and ops share one Lead ID. Won means Booking Confirmed, tracked at four levels plus Cancelled After Booking. It also asks for a mandatory Lost Reason, a separate Service Status, follow-up as a scheduled activity, repeat-customer fields, and a Customer/Patient/Lead/Booking/Deployment/Renewal/Invoice ID hierarchy.

---

## 1. Lead model and status enum

### DB (Prisma, `packages/db/prisma/schema.prisma`)
- `enum LeadQuality { VALID SUSPICIOUS SPAM }` at L652-656. This is a separate axis from status: an automatic spam check or a manual override.
- `enum LeadStatus { NEW CONTACTED QUALIFIED WON LOST }` at L659-665. It is a native Postgres enum, created in `migrations/20261030170000_lead_status/migration.sql` as `CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'WON', 'LOST')`.
- `model Lead` (L667-767, table `leads`). Status-related columns:
  - `status LeadStatus @default(NEW)` (L705).
  - `note` (L707).
  - `statusUpdatedAt` and `statusUpdatedById` (L712-713). These are bumped on note and value changes too.
  - `value Decimal?` (L715): the single money field, used as both the won value and revenue.
  - Scoring: `score`, `predictedValue`, `scoreReasons`, `scoreSource`, `scoredAt` (L718-722).
  - Routing and SLA: `assignedToId`, `slaStartAt`, `slaLevel`, `firstContactedAt`, `firstContactVia` (L724-732).
  - Quality: `quality`, `qualityScore`, `qualityReasons`, `qualityOverride` (L738-742).
  - `isPartial` (L748), for abandoned forms.
  - Identity: `leadSourceId` and `crmId` (L676-678), plus `externalId` (L682).
- Uniques and indexes:
  - `@@unique([orgId, platform, externalId])` and `@@unique([leadSourceId, crmId])` (L757-758). The second one is the idempotency key for CRM senders.
  - `@@index([workspaceId, status])` (L760) and `@@index([workspaceId, quality])` (L765).
- `ConversionEvent.stage LeadStatus` (L832) and `LeadScoreModel.googleStage LeadStatus @default(WON)` (L2627) also use the Postgres enum. Any enum change touches these three columns.
- `CrmConnection.stageMap Json` (L2513 area) maps a CRM stage key to one of the 5 statuses. `CrmLeadLink.lastStage` and `writtenState` record the last CRM stage seen and written.
- `LeadSource.fieldMap Json` (L1527) has the shape `{ fields, statusMap: { "hot": "QUALIFIED" } }`. `LeadSource.writeConfig Json` holds the write-back settings.

**There is no status history or event table.** The only history is `AuditLog` (L1018-1038), which stores `action: "lead.status_changed"` and a JSON `changes {status:{from,to}}`, indexed by `entityId`. `CrmSyncLog` and `LeadSourceRequest` keep only short outcome logs, with no stage values.

### Shared types (`packages/shared/src`)
- `dto.ts` L500-502: `LEAD_STATUSES = ["NEW","CONTACTED","QUALIFIED","WON","LOST"]`, the `LeadStatus` type, and `LEAD_STATUS_LABELS`. The order is the workflow order and drives the tabs and byStatus.
- Other `dto.ts` uses:
  - `LeadQuery.status` (L537).
  - `LeadDTO.status` (L577).
  - `UpdateLeadInput.status` (L609).
  - `LeadRoiRow` with `qualified` and `won` (L616-640).
  - `LeadsResponse.summary.qualified` ("Qualified or Won") and `byStatus` (L669-685).
- `lead-automation.ts`:
  - L11-13: `LEAD_QUALITIES` and `LeadQuality`.
  - L446: `STAGE_EVENTS = { NEW: "LeadSubmitted", QUALIFIED: "QualifiedLead", WON: "Purchase" }` (WhatsApp business messaging).
  - L449: `businessMessagingEvent(stage, mapped)`.
  - L317 and L344: `duplicateWindowHours`, which only feeds the spam score. There is no duplicate status.
- `lead-scoring.ts` L192-196, `labelOf`: QUALIFIED and WON give 1, LOST gives 0, NEW and CONTACTED give null (training labels).
- `conversions.ts`:
  - L16: `ConversionMappings = Record<LeadStatus, ConversionMapping>`.
  - L18-24: defaults are `NEW:"Lead"`, `CONTACTED:"Contacted"`, `QUALIFIED:"Qualified"`, `WON:"Converted"`, `LOST:"Disqualified"`, all `send:true`.
  - L41 and L119: zod schemas build an object keyed by every `LEAD_STATUSES`. This is a strict API contract.
  - L163: `ConversionEventDTO.stage`.
- `crm.ts`:
  - L82: `CrmStageMap = Record<string, LeadStatus>`.
  - L90: `stageMap: z.record(..., z.enum(LEAD_STATUSES))`.
  - L119: `stageForStatus`, the reverse map used for write-back.
  - L138-145: regex `PATTERNS` that guess a status from a CRM stage name. "invalid", "spam", "junk" and "unqualified" all map to LOST. "follow" and "nurtur" map to CONTACTED. "prospect", "negotiation" and "appointment" map to QUALIFIED. "booked", "paid", "customer" and "admitted" map to WON.
  - L148 and L154: `suggestStatus` and `suggestStageMap`.
  - L168: `statusFromStages`.
- `lead-intake.ts` (shared):
  - L27: `LEAD_MAP_TARGETS` includes `status`.
  - L48: `statusMap: z.record(string, z.enum(LEAD_STATUSES))`.
  - L105: `writeStatusOutSchema`, a hard-coded 5-key enum.
- `integrations-api.ts`:
  - L8: `HOOK_EVENTS` includes `lead.status_changed` and `lead.won`.
  - L35-41: `apiLeadStatusSchema` with `status: z.enum(LEAD_STATUSES)`.
- `studio/catalog.ts` L36: `STATUS_VALUES` is a copy of the 5 values.
- `client-billing.ts` L146: `PERFORMANCE_UNITS = ["QUALIFIED_LEAD","WON_LEAD"]`. This is billing per qualified or won lead.
- `playbooks.ts` L264, L515, L567: conversion mappings keyed by `LEAD_STATUSES`.

### Core write paths: four places write `lead.status`, and they are not uniform
1. `packages/core/src/lead-workflow.ts` L36-79, `changeLead()`. This is the canonical path. It writes status, note and value, then:
   - writes an audit row,
   - calls `queueLeadConversions` and `queueLeadValueUpdate`,
   - calls `settlePredictedConversions`,
   - queues CRM write-back with `queueCrmWriteBack` (except to the originating connection) and `queueSourceWriteBack`.

   Callers:
   - the app's `PATCH /leads/:id` (`apps/api/src/modules/leads.routes.ts` L402-417),
   - CRM pull, `crm-sync.ts` `applyRecord` L637-688,
   - `call-tracking.ts` L368-369 (AI call scoring moves NEW or CONTACTED to QUALIFIED),
   - `offline-sales.ts` L509 (a matched sale sets WON).
2. `packages/core/src/lead-intake.ts` `storeLead()` L174-227. Inbound webhook, "Any CRM" pull, and the Zapier create action all land here.
   - It writes `status` directly with `prisma.lead.update`. It does **not** call `changeLead`.
   - So there is no audit row, no CRM write-back to other connections, and no `settlePredictedConversions`.
   - It does queue conversions (L268) and first contact (L267).
3. `packages/core/src/integration-hooks.ts` `updateLeadStatusViaApi()` L428-462 (Zapier/Make "Update lead status"). This is a second hand-rolled copy of `changeLead`: it has audit and conversions, but no CRM write-back and no predicted settle.
4. Client portal and share-link rating:
   - `apps/api/src/modules/portal.routes.ts` L441-459 and `site-share.routes.ts` L68-88.
   - They map good to QUALIFIED and bad to LOST, and lock once a member has set QUALIFIED, WON or LOST.

### Reads (everything that interprets status)
| Where | What |
|---|---|
| `apps/api/src/modules/leads.routes.ts` | L43 filter `z.enum(LEAD_STATUSES)`. L250 `isQualified` = QUALIFIED or WON. L314 `byStatus`. L378 CSV export label. L394 PATCH schema. |
| `apps/api/src/modules/lead-roi.routes.ts` | L113-114 qualified = Q+W, won = W, revenue = sum of value of WON. L122 WON without a value. Excludes `quality SPAM` and `isPartial`. **All other statuses, including LOST, count as "leads"**. |
| `apps/api/src/modules/integrations-api.routes.ts` | L151-183 Looker `leads` dataset (raw `status`, `quality`). L224-280 `lead_roi` (L257-258 Q+W and W). L316-327 create and status actions. |
| `apps/api/src/modules/site-attribution.routes.ts` L206-207, `site-analytics.routes.ts` L594-595 | qualified and won per channel |
| `packages/core/src/studio/sources.ts` | L113 contacted = firstContactedAt or status in (CONTACTED, QUALIFIED, WON). L131-134 qualified, won, lost, wonValue. L196-198. All raw SQL string literals. |
| `packages/core/src/data-exports.ts` L428-429 | warehouse export aggregates |
| `packages/core/src/copilot-tools.ts` | L385-387 and L475-476 aggregates. L407-411 the AI tool's arg enum is hard-coded to the 5 statuses. |
| `packages/core/src/site-ai-summary.ts` L80-89, `site-weekly.ts` L44 | AI and weekly email counts of Q+W |
| `packages/core/src/client-updates.ts` L306-309, `workspace-goals.ts` L36 | client update goals: Q+W counts and WON revenue |
| `packages/core/src/client-billing.ts` L244-253 | performance billing per qualified or won lead |
| `packages/core/src/budget-optimizer.ts` L63, `incrementality.ts` L38-40, `mmm.ts` L115 | optimization targets: qualified (Q+W), won, won value |
| `packages/core/src/lead-routing.ts` L55 | an "open" workload counts NEW and CONTACTED |
| `packages/core/src/lead-scoring.ts` L152, L164, L179 | trains on Q, W and L. Average won value. Rescores NEW, CONTACTED and QUALIFIED. |
| `packages/core/src/predicted-conversions.ts` L39 and L45 | `OPEN = ["NEW","CONTACTED"]`. L171 retracts on LOST or SPAM. |
| `packages/core/src/audiences.ts` L38-40 | `won:["WON"]`, `qualified:["QUALIFIED","WON"]`, `bad:["LOST"]`. L95 query. It does not filter on `quality`. |
| `packages/core/src/offline-sales.ts` L611, L754; `shopify-ltv.ts` L343, L386 | synthetic `stage: "WON"` conversion events |
| `packages/core/src/custom-crm.ts` L435-441 | `STAGE_WORDS` and `statusOut` used for write-back to "Any CRM" |
| Web: `apps/web/app/w/[workspaceId]/leads/page.tsx` | L238 `STATUS_TONE: Record<LeadStatus,…>`. L246-270 badge and the select of `LEAD_STATUSES`. L342 setStatus. L433 tabs. L740 "Won without value" nudge. |
| Web: `apps/web/app/w/[workspaceId]/leads/filters.ts` | L20 and L52 `oneOf(LEAD_STATUSES, …)` |
| Web: `apps/web/components/integrations/crm-sync.tsx` | L217-223 stage map picker using `LEAD_STATUSES` |
| Web: `apps/web/components/integrations/lead-source-tools.tsx` | L34 and L158 statusMap UI. L526 hard-coded `STAGES` for the write-back statusOut. |
| Web: `apps/web/components/conversions/wizard.tsx` | L78-323 one row per status (send, event, value) |
| Web: `panel.tsx` L362, `event-sheet.tsx` L51, `lead-scoring-card.tsx` L131-134 | conversion stage labels and the Google stage choice (Q or W) |

## 2. How CRM leads reach marketing and how status flows back

There are three inbound mechanisms, all per workspace.

**A. Lead Source webhook (the "any CRM sends to us" path)**
- Endpoint: `apps/api/src/modules/lead-intake.routes.ts`.
  - `POST /api/inbound/leads[/:key]` (L53). The key goes in the Authorization header, `x-api-key`, or the path. The body is a single object, an array, or `{leads:[…]}`.
  - It is rate limited (L34-41) and caps at 100 per batch.
  - The Google lead-form webhook is L72.
- Parsing: `packages/core/src/lead-intake.ts` `readLead()` L78-161.
  - `ALIASES` (L20-35) recognises `status`, `stage` and `leadstatus` as the status.
  - A per-source `fieldMap.fields` can point at any dotted path.
- **Status mapping** (L108-121):
  1. Look up `fieldMap.statusMap[raw.toLowerCase()]`, a case-insensitive exact text match to one of the 5 statuses.
  2. Otherwise fall back to `raw.toUpperCase()`.
  3. If the result is not one of the 5 and a map exists, status becomes null (the lead is still stored and no status change happens).
  4. With no map, the lead is **rejected** with "Unknown status".
- So yes, it is configurable per source (and so per workspace), but only as a many-to-one map onto the 5 values. The original CRM status text is **not stored** anywhere on the lead.
- Idempotency: `crmId` comes from the sender id, or `auto:sha256(email|phone)`. `existingLead` (L164-172) matches on `leadSourceId+crmId`, then the phone-derived id, then the Meta lead id. A P2002 race is retried (L240-243). Re-sends update and never duplicate.
- Config UI and API:
  - `apps/api/src/modules/lead-sources.routes.ts`: `PUT /lead-sources/:id/mapping` at L170, preview at L182, write-back at L239-268.
  - Web: `lead-source-tools.tsx`.

**B. "Any CRM" pull**
- `packages/core/src/custom-crm.ts` polls the CRM's REST API (`pullConfig`) and feeds the same `ingestLeads`, so mapping and idempotency are as in A.
- Write-back: `renderWrite` (L438-447) fills `{{status}}` with `cfg.statusOut[lead.status]`, or the default English words, and sends it to the CRM's update URL. Write-back is therefore only for the 5 statuses.

**C. Native two-way CRM sync** (HubSpot, Zoho, Salesforce, LeadSquared)
- Code: `packages/core/src/crm-sync.ts` with adapters in `packages/core/src/crm/*.ts`. Routes: `apps/api/src/modules/crm.routes.ts`. The stage list is L265, settings L275, and webhooks L457-504.
- The per-connection `stageMap` maps `"<object>:<field>:<value>"` to a status, and a deal stage beats a lead stage (L640-646). Pull goes through `changeLead`.
- Conflicts are resolved by latest change wins (L661-676). Write-back uses the reverse map, `stageForStatus` (L446-450).
- Auto-suggestion uses regex `PATTERNS` (`shared/crm.ts` L138).

**D. Developer API** for Zapier and Make
- Endpoints: `POST /api/v1/workspaces/:id/leads` and `PATCH /api/v1/leads/:id/status` with `{status: one of 5, value, note}`.
- Zapier hard-codes the choices in `integrations/zapier/creates/update-lead-status.js` L11 and `creates/create-lead.js` L15. Make documents them in `integrations/make/README.md` L36.
- Outbound hooks are polled from the `leads` table (`integration-hooks.ts` L113-130):
  - `lead.status_changed` fires on **any** `statusUpdatedAt` bump, which includes note and value edits.
  - `lead.won` fires once per lead, on `status: "WON"`.
- Looker Studio connector: `integrations/looker-studio/Code.gs` L148-149 (qualified and won fields).

The unknown status text a CRM sends is lost. There is also no field for the "operation status" of the same lead. If a CRM tries to send ops states today, they must be squeezed into the same single `status` column through the statusMap.

## 3. Everything downstream of status

**Ad-platform conversions** (`packages/core/src/conversions.ts`)
- `queueLeadConversions` (L125-238) queues one event per lead per stage, with `eventId = ${lead.id}-${stage}` (L171).
- Dedupe is enforced by `@@unique([destinationId, eventId])`. Moving back to a stage already sent does nothing, and FAILED or SKIPPED events are retried.
- SPAM quality is skipped, or sent as the `LOST` stage when `LeadSettings.spamSignal` is on (L144-148).
- Per-platform behaviour:
  - Google needs a gclid (L150-151).
  - CRM and website leads go to Meta only with an fbc or a ctwa (L153-157).
  - WhatsApp click-to-WhatsApp leads are remapped to business-messaging events via `STAGE_EVENTS` (only NEW, QUALIFIED and WON are sent) in `whatsapp-conversions.ts` L33-47.
- Value: the mapping's fixed value, otherwise `lead.value`. Late values go as `-v` events (L254-300).
- Retraction: `retractPredictedConversions` runs on LOST or SPAM (L235).
- The stage-to-event mapping per destination is in `ConversionDestination.mappings` (Json keyed by the 5 statuses) and is edited in `wizard.tsx`.
- Implication for the new model: the event ID is tied to the status value. Renaming or splitting statuses changes event IDs, so a backfill could re-send events, while a rename could make old dedupe miss.

**Predicted value** (`predicted-conversions.ts`):
- Only for NEW and CONTACTED leads with no value.
- `googleStage` Q or W carries the order id.

**Audiences** (`audiences.ts` L38-40): presets won, qualified and bad, keyed on status.

**Scoring** (`lead-scoring.ts`): labels, training, average won value.

**Speed-to-lead** (`lead-routing.ts`): first contact is marked when status moves off NEW (`leads.routes.ts` L410; `lead-intake.ts` L246). Open workload is NEW and CONTACTED (L55).

**Reports and dashboards:**
- Lead ROI (`lead-roi.routes.ts`).
- Looker datasets (`integrations-api.routes.ts`).
- Data Studio (`core/studio/sources.ts`, raw SQL literals).
- Data exports (`data-exports.ts`).
- Site attribution and analytics.
- Weekly site email, client updates and goals, client billing performance units.
- MMM, incrementality and budget optimizer.

**AI:**
- Copilot tools (`copilot-tools.ts`, with a hard-coded enum in the tool schema).
- Site AI summary.
- Call scoring auto-qualifies (`call-tracking.ts` L368).

**Notifications:**
- Push only on new leads (`pushNewLeads`). There is no status-based notification.
- SLA alerts depend on `firstContactedAt`.
- `lead.won` hooks.

**Automation rules:**
- `core/rules.ts` covers ad entities only. No lead-status rules were found.

**Client portal:** good/bad rating maps to QUALIFIED/LOST.

## 4. Tests that touch status

Unit tests:
- `packages/shared/src/crm.test.ts`
- `packages/shared/src/lead-scoring.test.ts`
- `packages/shared/src/lead-automation.test.ts`
- `packages/core/src/custom-crm.test.ts`
- `packages/core/src/crm/crm-helpers.test.ts`
- `packages/core/src/crm/crm-write-back.test.ts`
- `packages/core/src/data-exports.test.ts`
- `packages/core/src/whatsapp.test.ts`
- `packages/core/src/studio/export-widgets.test.ts`
- `packages/core/test/site-ai-summary.int.test.ts`

Web tests:
- `apps/web/app/w/[workspaceId]/leads/page.test.tsx`
- `apps/web/app/w/[workspaceId]/leads/workflow.test.tsx`
- `apps/web/app/w/[workspaceId]/leads/filters.test.ts`
- `apps/web/app/w/[workspaceId]/conversions/page.test.tsx`
- fixtures in `apps/web/test-utils/fixtures.ts`

Integration tests (`test/integration/`):
- lead-intake, any-crm, crm-sync
- api-b/leads-workflow, conversions, lead-roi, lead-scoring, lead-quality, lead-routing
- audiences, offline-sales, shopify-ltv, call-tracking, client-portal, client-billing
- looker-api, zapier-hooks, ai-copilot, budget-optimizer, data-exports
- studio-engine, studio-parity, dashboard-extras
- site-analytics, site-multitouch, site-data-driven, whatsapp-inbox
- api-a/insights

Zapier: `integrations/zapier/test/hooks.test.js`.

## 5. DB and migrations convention

- Prisma 7.10. Migrations live in `packages/db/prisma/migrations/<YYYYMMDDHHMMSS>_<snake_name>/migration.sql`. The timestamps are future-dated 2027 values; the latest is `20270128140000_metrics_extra_counters` (89 folders).
- Lead-related migrations:
  - `20261015063854_leads`
  - `20261030170000_lead_status`
  - `20261207100000_conversions_api`
  - `20261208090000_lead_sources`
  - `20261227100000_crm_sync`
  - `20261228110000_lead_quality`
  - `20270103100000_crm_write_back`
  - `20270119100000_lead_source_mapping_and_pull`
  - `20270120100000_lead_source_write_back`
- A new migration should follow, e.g. `20270129100000_lead_status_model`. Scripts: `pnpm --filter @ashniva/db migrate|deploy|generate`.

## 6. Gaps versus the requirement

| Requirement | Today |
|---|---|
| 12 sales statuses | 5. Contact Attempted, Not Reachable and Requirement Pending collapse into CONTACTED. Forwarded to Operations becomes QUALIFIED, Future Prospect becomes CONTACTED (by regex) or LOST, and Invalid, Spam and Duplicate become LOST. |
| Marketing classification (9 buckets, including Pending, Nurturing, Invalid, Spam and Duplicate) | Does not exist as a concept. The 5 statuses serve as both the operational and the marketing value. Spam exists only as the `quality` axis, not as a team-set status. |
| Operations status (15) and its marketing outcome | Missing. There is no second status column, no department concept, and no In Progress-Alert. |
| Same Lead ID for sales and ops | Implicitly fine: one `leads` row. But the CRM's own Lead ID is only `crmId` (unique per source), not a global business ID. |
| Four-level conversion (Qualified, Won, Successful Deployment, Paid) and Cancelled After Booking | Only Qualified and Won. `value` is a single number. Lead ROI's `received` (dto L651) is "money the CRM reports as received", but there is no deployment or paid stage, no booking date, and no cancellation. |
| Mandatory Lost Reason and responsible area | Missing. LOST has no reason field, and validation is not possible. |
| Service Status (8 values) | Missing. |
| Follow-up as a scheduled activity | Missing. There is no follow-up date and no tasks model. SLA is only first contact. |
| Customer / Patient / Booking / Deployment / Renewal / Invoice IDs; Customer Type, Lead Type, previous lead/service/staff/vendor; original vs current source; Booking Confirmation Date | All missing. `OfflineSale.customerKey` (a hash) is the only customer notion. The `Invoice` model is agency billing, unrelated. |
| Status history | Only `AuditLog` JSON. Inbound webhook status changes (`lead-intake.ts`) are **not audited at all**. There is no timestamp per stage (e.g. when Qualified, when Won). |
| Raw CRM status text | Not stored. It is discarded after mapping. |

## 7. Riskiest coupling points for a migration

1. **Postgres enum `LeadStatus`** is used in 3 columns (`leads.status`, `conversion_events.stage`, `lead_score_models.googleStage`).
   - `ALTER TYPE … ADD VALUE` cannot be used in the same transaction that uses the new value, and Prisma wraps migrations.
   - Renaming or removing values needs a new type and a column swap.
   - A safer route may be to keep the 5-value enum as a derived "marketing stage" and add new columns: `salesStatus`, `opsStatus` (text or new enums), `lostReason`, `serviceStatus`, and so on.
2. **Conversion event IDs** `${leadId}-${stage}` and the `ConversionMappings` keyed by status (Meta, Google, playbooks, wizard). Changing the stage keys re-sends or breaks dedupe and invalidates the saved `mappings` JSON in every `conversion_destinations` row.
3. **External API contracts**, all of which validate the 5 values strictly:
   - inbound `/api/inbound/leads` (it rejects unknown statuses when there is no map),
   - `PATCH /api/v1/leads/:id/status`,
   - Zapier choices,
   - Make docs,
   - Looker `status` values,
   - hook payload `status`,
   - CRM `stageMap`, `statusMap` and `statusOut` JSON, which are stored per connection and source and are all `z.enum(LEAD_STATUSES)`. Existing saved maps must be migrated or kept valid.
4. **Backfill**: existing rows carry only 5 values, and the original CRM text is not stored. A finer status (e.g. Invalid vs Lost) cannot be recovered without re-pulling from the CRM. LOST rows cannot get a lost reason.
5. **Many hard-coded "QUALIFIED or WON" sums**: about 20 sites in api, core and studio SQL. Any new "qualified-like" state (Forwarded to Operations, ops In Progress) must feed a single helper, or the metrics will diverge.
6. **Four non-uniform write paths** (`changeLead`, `storeLead`, `updateLeadStatusViaApi`, portal rating). New fields such as lost reason, history and stage timestamps must be enforced in one place, otherwise inbound CRM updates will bypass the validation and history.
7. **Spam and Duplicate overlap**: `quality=SPAM` already excludes leads from ROI and conversions. A new Spam or Duplicate *status* must be reconciled with the quality axis, and with `spamSignal`, which sends spam as the LOST event.

## Not found
- No lead automation or rules engine on status, and no status-based notifications.
- No operations, department, booking, deployment, patient or customer models.
- No follow-up or task model.
- No per-workspace definition of custom statuses. Only the maps onto the fixed 5.
- `apps/api` has no route-level unit tests for status beyond the integration suite.
