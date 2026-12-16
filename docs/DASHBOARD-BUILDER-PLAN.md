# Ashniva Studio: plan for a custom dashboard builder

Planned with Opus 5.5 after reading the repo. Nothing here is built yet. Sidebar name: **Dashboards**; code name: "Studio".

## 1. Verdict and scope

**Build it**, as a dashboard builder on the platform's own data, scoped to one workspace. In v1 it sits beside Reports; Reports stays as it is; an optional "Convert to dashboard" button comes in Phase 5. The Looker Studio connector stays.

What the code shows today:

- The same metrics are defined in three places and disagree a little: `packages/core/src/reports.ts` (FX per account per day), `apps/api/src/modules/integrations-api.routes.ts` (Looker `lead_roi` / `site_daily`, leads bucketed by UTC day) and `packages/core/src/data-exports.ts` (bucketed by workspace timezone). So the first thing to build is a **semantic layer**: one definition per source, dimension and metric. The builder is its first user.
- The report engine can't grow into this: `reportConfigSchema` (`packages/shared/src/reports.ts`) allows one dimension, 12 ad metrics and only `MetricDaily`.
- Data is rich: `MetricDaily` at CAMPAIGN / AD_GROUP / AD level, `Lead`, `SiteEvent`, `Call`, `OfflineSale`, `Ga4Daily`, `GscDaily`, `ShopifyOrder`. **No geo data** exists (no country/region anywhere).
- Plumbing exists: `fx.ts`, Redis (`sharedRedis()`), BullMQ ticks, pdfkit with Inter and Devanagari (`report-pdf.ts`, `deck-render.ts`), `storage.ts`, `audit.ts`, plan gates, permissions, recharts 3 (`components/ui/chart.tsx`), zustand, TanStack Query/Table.

**In v1**
- Workspace dashboards with several pages; 12-column drag and resize grid.
- Widgets: scorecard, time series (line/area), bar, stacked bar, pie/donut, table (sort, server paging), lead funnel, text (simple markdown), image, divider.
- 6 sources: Ad performance, Leads, Lead ROI, Website, Calls, Offline sales.
- Calculated fields (metric level). Global controls: date range with comparison, platform, campaign, lead source, site.
- Draft and published versions with history; templates; duplicate and "Copy to workspace".
- Sharing: by role, client portal, public link (password, expiry, range limit), embed. Scheduled PDF email. Export PDF (server), PNG (browser), CSV (per widget). Caching and hard limits.

**Not in v1**
- Geo maps (needs IP-to-country capture at `site-collect` first).
- Free joins between sources (fan-out double counting); only the curated Lead ROI blend.
- Regex or free-form row-level calculations: never in v1. Rule-based custom grouping (declarative CASE) **is** in v1, see section 8.
- External connectors: GA4, GSC, Shopify LTV come in v1.1 (tables exist).
- Roll-up dashboards across workspaces: v2 (needs org-level scope).
- Comments, widget alerts, "AI build me a dashboard": v2 (Copilot exists to hook into).
- Rows of individual leads with contact details: never. PII stays in the permission-gated Leads inbox.

**Relation to what exists**
- Reports: both exist in v1. Phase 5 adds "Convert to dashboard" and a migration script; the legacy builder becomes read-only; the sidebar item becomes "Analyses" (keeps Incrementality, MMM, Search, Why cards). `/r/<token>` keeps working and redirects to `/d/<token>`.
- Looker connector and data exports: kept; later rebuilt on the Studio sources so all surfaces share one definition (decide the leads UTC-vs-timezone behaviour then).
- Overview and portal cards stay; a dashboard can later be pinned as home.

## 2. Architecture

### 2.1 Prisma models
- `Dashboard`: orgId, workspaceId, name, description, `draft Json` (DashboardDoc), `draftRevision Int` (optimistic concurrency), `publishedVersion Int?`, `portalVisible`, `templateKey`, createdBy/updatedBy, `archivedAt`.
- `DashboardVersion`: snapshot per publish (last 50), like `Playbook`/`PlaybookVersion`.
- `DashboardShare`: kind link|embed, token (plain, like `SiteShare.token`), `passwordHash` (`passwords.ts`), expiresAt, revokedAt, `rangePolicy` fixed|within, `maxLookbackDays` (365), `allowFilters`, `embedOrigins[]`, viewCount, lastViewedAt.
- `DashboardSchedule` (frequency, hour, dayOfWeek/Month, recipients, datePreset, attachCsv, nextRunAt, lastRunAt), `DashboardRun`, `DashboardTemplate` (agency templates, Phase 4). Reuses `ReportFrequency` and `RunStatus`.

### 2.2 Document format (`packages/shared/src/studio/doc.ts`)
zod with `schemaVersion: 1` and `migrateDoc()`.
```
DashboardDoc = { schemaVersion, theme{accent, palette, surface, density, showLogo},
  controls{ date{preset, compare}, items[{id, kind: platform|campaign|leadSource|site, label, default}] },
  calcs[{id, name, source, expr: "{revenue} / {spend}", format}],
  pages[{id, title, widgets[]}] }
Widget = { id, type, title?, layout{x,y,w,h}, ignoreControls?,
  query?{source, dims[{field, grain?}], metrics[], filters[{field, op, values}], sort?, limit?, compare?},
  display: <union per type> }
```
Layout lives on the widget so copy/paste keeps geometry.

### 2.3 Semantic layer and query engine (`packages/core/src/studio/`)
Files: `sources/{ads,leads,lead-roi,site,calls,offline-sales}.ts`, `scope.ts`, `compile.ts`, `execute.ts`, `fx-sql.ts`, `cache.ts`, `limits.ts`, `pdf.ts`, `csv.ts`, `report-to-dashboard.ts`; field catalog in `packages/shared/src/studio/catalog.ts`.

A `SourceDef` declares `dims`, `measures` (base SQL aggregates, flagged money), `derived` (CTR, CPC, CPM, CPA, ROAS, CPL, cost per won, conversion rate; computed from sums, never averaged; reuse `deriveMetrics` and `LOWER_IS_BETTER`), `base(ctx)` and `dateExpr(ctx)`.

| Source | Tables | Dimensions | Measures |
|---|---|---|---|
| Ad performance | metrics_daily + campaigns/ad_groups/ads/ad_accounts | date, platform, account, campaign, status, objective, ad group, ad | spend, impressions, clicks, conversions, conv. value, video views + derived |
| Leads | leads (spam/partial excluded) | date, platform ("CRM & website" when null), lead source, campaign, ad, form, status, quality, owner | leads, contacted, qualified, won, lost, won value, predicted value, avg score, median min. to first contact |
| Lead ROI | spend per (day, campaign) full-outer-joined with leads | date, platform, campaign | spend, leads, qualified, won, revenue, CPL, cost per won, true ROAS |
| Website | site_events session CTE | date, site, channel, utm *, device, landing path | visitors, sessions, pageviews, form leads, call/WhatsApp taps, goals |
| Calls | calls | date, platform, campaign, source, answered, outcome, intent | calls, answered, qualified, avg duration |
| Offline sales | offline_sales | date, channel, platform, campaign, location, matched by | orders, revenue (fx), customers, first-time customers |

**Safety rules**
1. Scope cannot be bypassed: `compile(spec, ctx)` is the only entry; a `ScopedContext` comes only from `scopeFor(workspace)` (account ids, site ids, currency, timezone loaded server-side). Every `base()` starts with the scope predicate; a unit test checks every source/dimension combination.
2. No user string becomes SQL: fields/ops/grains/sorts validated against catalog enums; values only via `Prisma.sql` placeholders; `contains` escapes `%` and `_`. Calculated fields use a small Pratt parser (numbers, `+ - * /`, parentheses, `{measure}`; 200 chars, depth 10) evaluated **in JS on aggregated rows**. Divide by zero gives null.
3. Double counting is prevented: Ad performance picks one level (AD if `ad` dim, AD_GROUP if `adGroup`, else CAMPAIGN), never mixed. Reach/frequency left out. Hidden platforms filtered (`isPlatformShown`).
4. Currency: `fxContext` once per query, turned into a `VALUES (currency, day, factor)` CTE and joined, so Postgres aggregates. If conversion is unavailable, factor 1 and the result carries `fx` info shown by the existing `FxNote`.
5. Timezone: `MetricDaily.date` stays the platform day; timestamp sources bucket by workspace timezone with a ±1-day prefilter so indexes are used; weeks start Monday; add `previousYear` next to `previousPeriod`.
6. Lead funnel is built from each lead's **current** status (no stage history): Leads, Contacted, Qualified (QUALIFIED+WON), Won. Footer says so.
7. Limits: 10 pages, 40 widgets per page, 50 dashboards per workspace; range ≤ 3 years (Website ≤ 180 days until a rollup); charts ≤ 20 series / 400 points; pies top 8 + Others; tables 25/50/100 per page, CSV ≤ 5,000 rows; `SET LOCAL statement_timeout='8s'`; Redis semaphore of 6 concurrent queries per org (429 "busy, retrying").
8. Cache: key `studio:v1:{workspaceId}:{sha256(spec+range+controls+tz+currency)}`, TTL 5 min if the range includes today, else 6 h; SET NX lock against stampedes; editors get "Refresh data" (1 per widget per 30 s); responses carry `asOf`.

Result shape `StudioResult`: columns, rows, totals, compare, page, fx, asOf, truncated, ignoredControls.

### 2.4 API (`apps/api/src/modules/dashboards.routes.ts`)
- `GET/POST /dashboards`, `GET /dashboards/:id?version=`, `PUT /dashboards/:id/draft {doc, revision}` (409 on stale), `PATCH`, `POST /publish`, `GET /versions`, `POST /versions/:n/restore`, `POST /duplicate {targetWorkspaceId?}`, `DELETE` (archive, hard delete after 30 days).
- `GET /dashboards/:id/widgets/:wid/data?v=&page=&from=&to=&cmp=&c=` (viewers), `POST /dashboards/preview` (editors, unsaved widgets), `GET /studio/catalog`, `GET /studio/values/:source/:dim?q=`.
- Export: `GET /dashboards/:id/export.pdf`, `/widgets/:wid/export.csv`. CRUD for `/shares` and `/schedules`, `POST /schedules/:sid/send`.
- Viewer data uses **GET** so locked orgs (which block non-GET via `requireActivePlanForWrites`) can still view, and viewers never send a query: the server runs only saved specs.
- Public: `GET /api/public/dashboards/:token`, `POST /:token/unlock` (httpOnly cookie, HS256 JWT, 12 h), widget data, PDF, embed policy; `X-Robots-Tag: noindex`; 60 req/min per IP and token. Portal: `/api/portal/dashboards*` behind `requirePortalAuth`.

### 2.5 Permissions, plans, audit
- `dashboards:edit`: OWNER, ADMIN, MANAGER, ANALYST. `dashboards:share`: OWNER, ADMIN, MANAGER. CLIENT: published + `portalVisible` only.
- New plan feature `dashboards` (Trial, Growth, Agency; Growth 10 per workspace, Agency 50). Embed, accent and logo need `white_label`; schedules need `scheduled_reports`. Starter sees the gallery with the upgrade card.
- Audit: created, published, version_restored, duplicated, copied_to_workspace, archived, share_created, share_revoked, scheduled, unscheduled, exported.

### 2.6 Public link and embed security
- Range policy fixes today's "viewer can ask any range": `fixed` ignores viewer ranges, `within` clamps to `maxLookbackDays`, `allowFilters` off ignores controls. Foreign ids in control values just return nothing (parameters inside the scoped WHERE).
- Expired, revoked, deleted or unpublished all return the same 404.
- Embed: leave `/embed/:path*` out of the global `frame-ancestors` rule in `next.config.ts`; `proxy.ts` sets it per token from the embed policy (cached 60 s); no origins means `'none'`.

### 2.7 PDF, PNG, CSV, worker
- PDF server-side with pdfkit (no Chromium in the image): move fonts and logo loading into `pdf-base.ts`; one landscape A4 page per dashboard page, grid units to points, a renderer per widget type; 30 s budget.
- PNG in the browser (`modern-screenshot`); CSV per widget with the existing injection guard.
- Worker: `dashboards-tick` every 5 min (same `nextRunAt` logic as `reports.ts`) enqueues `dashboard-delivery` jobs that render, email with org branding and write a `DashboardRun`.

## 3. Frontend architecture
- Grid: `react-grid-layout` v2 (12 cols, vertical compaction). Day-1 spike against React 19; fallback `@dnd-kit` with custom resize (+4 days). Charts: recharts 3. Tables: TanStack Table. Markdown: tiny in-house parser shared with PDF.
- State: zustand store (`doc, selection, activePageId, clipboard`); snapshot undo stack (100, text typing grouped by 500 ms); autosave 1.5 s after last change with `revision`, 409 shows "changed in another tab, reload or keep mine"; TanStack Query with `keepPreviousData` for widget data; global controls mirrored to the URL (`?from&to&cmp&platform=`).
- Widget registry: `{type, label, icon, group, defaultSize, minSize, needsQuery, defaults, View, Style, a11ySummary}`; a test checks every type has a web view, a PDF renderer and a schema.
- Layout:
```
apps/web/app/w/[workspaceId]/dashboards/page.tsx                    list + gallery
apps/web/app/w/[workspaceId]/dashboards/[dashboardId]/page.tsx      viewer
apps/web/app/w/[workspaceId]/dashboards/[dashboardId]/edit/page.tsx editor
apps/web/app/d/[token]/page.tsx  public;  apps/web/app/embed/[token]/page.tsx
apps/web/app/portal/dashboards/[dashboardId]/page.tsx
apps/web/components/studio/{viewer, filter-bar, page-tabs, widget-frame, theme,
  editor/{editor-shell, top-bar, canvas, store, history, keyboard, autosave},
  panels/{add, data, pages, properties, query-editor, calc-editor, dashboard-settings},
  widgets/{registry, scorecard, timeseries, bar, pie, table, funnel, text, image, divider},
  share/{share-dialog, schedule-dialog, versions-sheet}, gallery/template-gallery}
apps/web/lib/studio-queries.ts
```

## 4. UI and UX

### 4.1 Where it lives
Sidebar under Analyze after Overview: **Dashboards** (`LayoutPanelTop`). Command menu: "New dashboard", "Open dashboard…". Portal nav gets **Dashboards** when a published `portalVisible` one exists. After Phase 5, "Reports" becomes "Analyses".

### 4.2 Visual language
Keep existing tokens (Jakarta font, terracotta primary, radius 12, `surface-card`, `.tabular`) with Swiss discipline on the canvas: strict 12-col grid, 16 px gutter, 40 px row unit, left-aligned. Widget frame = `surface-card`, 1 px border, no hover shadow in view mode, padding 16 (compact 12). Title 12 px/600/muted; scorecard value 28–32 px/700 tabular; change pill success/destructive soft, inverted for lower-is-better. Charts use `--chart-1..5`, overridden by `theme.accent` (org brand colour with `white_label`); hairline y gridlines only, legend top-left. Theme applied as CSS variables on the canvas root so public/portal/embed look identical. Motion: first-load `animate-rise` only, respects reduced motion.

### 4.3 Dashboard list
```
Dashboards                                   [Search] [+ New dashboard]
START FROM A TEMPLATE (while < 3 dashboards; collapsible)
[Client monthly report] [Lead funnel] [Ads performance] [Website & leads] [Lead ROI] [Blank]
Name                  Status               Shared        Updated     ⋯
March client review   Published v4 · edits  Portal · Link 2h · Riya   ⋯
Lead quality          Draft                 —            Yesterday   ⋯
```
Row menu: Open, Edit, Duplicate, Copy to workspace…, Share…, Schedule…, Archive. Clients see published only, no menu. Template click opens a dialog (name, date range) then the editor; unusable pieces are dropped with a note ("Website page skipped: no tracked site yet").

Templates: **Client monthly report** (spend, leads, CPL, won revenue, true ROAS; spend vs leads; platform bar; campaign table; funnel; team notes), **Lead funnel & quality**, **Ads performance**, **Website & leads**, **Lead ROI**, **Blank**.

### 4.4 Editor (desktop, ≥ 1024 px)
```
← Dashboards  March client review ✎  Draft · Saved 2s ago   ↶ ↷  [Preview] [Share] [Publish ▾]
┌ Left 280 ──┬ Canvas ───────────────────────────────────────────────┬ Right 320 ─────┐
│[Add][Data] │ Last month ▾ vs previous ▾ │ Platform ▾ │ + control     │ PROPERTIES     │
│[Pages]     │ Overview │ Leads │ Website │ +                          │ [Data] [Style] │
│NUMBERS     │ [SPEND][LEADS][CPL][ROAS]                               │ Source …       │
│ Scorecard  │ [Spend vs leads ........][By platform ....]             │ Metric …       │
│CHARTS …    │  · dot grid visible in edit mode ·                      │ Compare [on]   │
└────────────┴─────────────────────────────────────────────────────────┴────────────────┘
```
- **Left:** *Add* (grouped tiles; drag or click to place in the first free slot), *Data* (searchable sources; dimensions as grey chips, metrics as accent chips; dragging a metric makes a scorecard, date + metric a time series, other dimension a bar; dropping on a selected widget adds to its query; unavailable sources greyed with a reason), *Pages* (reorder, rename, duplicate, hide from PDF).
- **Canvas:** dot grid only in edit mode; selected widget gets a 2 px ring, mini toolbar (Duplicate, Copy, Move to page, Delete) and resize handles; empty page shows three ghost tiles.
- **Right:** *Data* (source, dimensions with Day/Week/Month, metrics incl. calculated, breakdown, sort, rows, widget filters with value picker, compare, "use dashboard controls"); *Style* (title, legend, axes, colour, number format, donut, sparkline, table density); nothing selected shows Dashboard settings (theme, controls manager, calculated fields with `{metric}` autocomplete and live validation, description).
- **Top bar:** status pill (Saving… / Saved / Published v4 · Unpublished changes / Couldn't save · Retry); Publish menu (Publish with note, Version history, Discard draft changes); Preview toggles view mode.

### 4.5 Viewer (members, portal, public link)
Header with logo, title, "Data as of", Export, Share, Edit; subtitle with workspace and range; filter bar (date, compare, platform, campaign, Reset); page tabs; grid; footer with FX note and "Powered by". Widget menu: View as table, Download CSV, Download PNG, Edit widget (editors). Widgets that ignore a control show a small "Platform filter not applied" icon. Editors on a dashboard with a newer draft see "You're viewing the published version. Open draft".
- **Public link** `/d/<token>`: org branding like `/r/<token>`, password card, "This dashboard isn't available" when expired/revoked, controls hidden if `allowFilters` is off, clamped ranges note "Showing the last 365 days at most".
- **Embed** `/embed/<token>`: no header, transparent, `?page=` and `?hideFilters=1`.

### 4.6 Share dialog
Tabs: **People** (roles in this workspace; Client portal toggle), **Link** (on/off, copy, password, expiry, viewer can change dates/filters and range policy, view count, Revoke), **Embed** (iframe snippet, allowed sites, plan badge), **Email** (frequency, hour in workspace timezone, recipients, preset, attach CSV, Send now; visual language of `report-dialogs.tsx`).

### 4.7 Phones and tablets
Viewer < 768 px: one column in reading order, scorecards 2-up, filters in a "Filters · 2" bottom sheet, page tabs as a scrolling segmented control, tables scroll horizontally with sticky first column, chart height 240 px. Tablet 768–1023: 6-column layout. Editor < 1024 px: empty state "Editing dashboards needs a larger screen" with a View button; Edit hidden on phones.

### 4.8 States
Loading: per-widget skeletons loading independently; filter change keeps previous data at 60 % opacity. No data: "No data for Last month" (+ "Clear widget filter"). Source not set up: CTA for editors, plain "No data" for viewers. Timeout: "This chart took too long. Try a shorter range or fewer rows." + Retry. Busy 429: auto backoff "Busy, retrying…". Over limits: "Showing top 400 points" / "Top 8 + Others". Plan-gated: existing upgrade card.

### 4.9 Accessibility
Editor keyboard: Tab through widgets, Enter select, arrows move one grid unit, Shift+arrows resize, Delete removes (Undo toast), ⌘D duplicate, ⌘C/⌘V copy/paste across pages, ⌘Z/⇧⌘Z undo/redo, Esc deselect, `?` shortcut sheet; moves announced in an `aria-live="polite"` region. Each widget is `role="figure"` with a label from title + summary; "View as table" gives a real `<table>` for every chart. Marks ≥ 3:1 contrast, text ≥ 4.5:1, never colour alone (▲▼ and sign). Existing focus ring style.

## 5. Roadmap (~54 engineering days for 1.5–2 devs, behind the `dashboards` plan feature)

| Phase | Days | Scope | Done when |
|---|---|---|---|
| 0 Groundwork | 3 | Prisma models + migration, `dashboards` feature and permissions, extract lead ROI/site-daily SQL into `core/studio/sources`, shared `pdf-base.ts`, grid spike on React 19 | migrations run, typecheck passes, role/plan tests updated |
| 1 Semantic layer + API | 12 | Ads, Leads, Lead ROI sources; compiler, fx join, tz, limits, cache, semaphore; catalog/values; CRUD, draft/publish; widget data GET, preview POST | totals equal `runReport` incl. FX; every query carries the scope predicate; other-workspace user gets 404; locked org can GET |
| 2 Editor + viewer MVP | 14 | list + templates (Monthly, Ads, Lead ROI, Blank), grid editor and panels, scorecard/time series/bar/pie/table/text/divider, date + platform controls, autosave + undo, publish + history, viewer with phone layout | an Analyst builds a 2-page dashboard by keyboard and mouse; publish changes what a Manager sees; 409 banner works across two tabs |
| 3 Richer analysis | 14 | stacked bar, funnel, image; calculated fields and custom groupings; campaign/lead source/site controls; Website, Calls, Offline sales; two more templates | funnel counts match the Leads inbox; Website numbers match `data-exports` `site_daily` |
| 4 Sharing + export | 10 | public link (password, expiry, range policy), embed with dynamic `frame-ancestors`, portal nav, PDF/CSV/PNG, schedules via `dashboards-tick`, duplicate, Copy to workspace, agency templates | expired/revoked/wrong-password links reveal nothing; clamping holds with tampered URL; portal client sees only `portalVisible` on its host; scheduled PDF arrives branded, Hindi renders |
| 5 Convert + hardening | 4 | `report-to-dashboard.ts` and an optional "Convert to dashboard" button (Reports stays, links untouched), nightly `site_daily_rollup` if p95 > 2 s, Playwright suite, FEATURES.md "D14. Dashboards" | every seeded report converts with identical totals; Reports and its share links are unchanged |

Later: GA4/GSC/Shopify LTV sources; Looker and exports rebuilt on Studio sources; agency roll-ups; dashboard as portal home; row-level calculated dimensions; geo map (after IP-to-country); comments; AI "build from prompt" via Copilot.

## 6. Testing
- **Unit:** compiler SQL snapshots per source; property test that every combination keeps the scope predicate and never puts a value in SQL text; level selection, FX join, timezone at IST/UTC boundaries, week grain; expression parser; `migrateDoc`; limits; funnel logic; CSV injection.
- **Web (RTL):** store history, keyboard move/resize + aria-live, registry completeness, properties panel emits valid specs, filter bar syncs URL.
- **Integration (`test/integration/dashboards*.int.test.ts`):** role matrix, cross-workspace isolation, parity with `runReport` and `looker/lead_roi`, plan gating (Starter 402, embed needs `white_label`), locked org read-only, revision conflict, public link password/expiry/revoke/clamping, portal host binding, schedule delivery writes a `DashboardRun`.
- **Playwright (new `apps/web/e2e`):** template → edit → publish; password share in a fresh context; keyboard-only widget move; phone viewer with filters sheet; PDF download returns `application/pdf`.

## 7. Risks
- Raw `site_events` queries are slow: 180-day cap, cache, 8 s timeout, nightly rollup if needed.
- Metric drift between Reports, Looker and Studio: parity tests now, converge later.
- `react-grid-layout` on React 19: day-1 spike, dnd-kit fallback.
- PDF will not match the web pixel for pixel: shared palette and formats; promise a print layout, not parity.
- Scope creep toward Looker parity: hold the "not in v1" list.
- Stale cache read as wrong data: "Data as of", editor Refresh, short TTL for ranges including today.
- Doc schema changes: `schemaVersion` + `migrateDoc` with fixture tests.
- Mixed currencies: FX footer and per-widget "unconverted" flag.

## 8. Decisions (product owner)
1. **Plan gating:** Growth and Agency (Growth 10 dashboards per workspace, Agency 50). Embed and custom theme/logo are Agency-only (`white_label`). Starter sees the gallery with the upgrade card.
2. **Client controls:** **fixed.** Portal and public-link viewers see the dashboard exactly as published; they cannot change the date range or filters. Implementation: share `rangePolicy` defaults to `fixed` and `allowFilters` to `false`, and the viewer hides the filter bar. The "within" policy stays in the schema so it can be turned on later without a migration, but no UI exposes it in v1. Team members (editors and viewers inside the app) can still change filters.
3. **Agency roll-ups:** not asked, so the default stands: not in v1 (one workspace per dashboard, "Copy to workspace" for reuse).
4. **Old Reports:** **keep both.** The legacy Reports builder stays. Phase 5 therefore changes: no read-only period, no removal and no sidebar rename; "Convert to dashboard" is an optional button on a report, `/r/<token>` links are untouched (no redirect), and Reports keeps its name. Phase 5 shrinks by about 2 days.
5. **Calculated fields:** **metric math and custom grouping.** Custom grouping is now in v1 (see below).

### Custom grouping (row-level calculated dimensions), now in v1
Agencies want buckets such as "Brand vs Performance" campaigns. Design: a **declarative rule list**, never free SQL or regex.
- Doc addition: `groupings: [{ id, name, source, field, rules: [{ label, match: "contains" | "equals" | "starts_with" | "in", values: string[] }], otherLabel: "Other" }]`.
- Allowed `field`: any string dimension of the source (campaign name, utm campaign, lead source, form, channel…).
- Compiled to a SQL `CASE` with `ILIKE` (escaped) or `= ANY($n)` and **placeholders only**; first matching rule wins; unmatched rows get `otherLabel`. Up to 20 rules, 50 values per rule.
- A grouping behaves as a dimension in charts, tables and filters. It is not allowed in widgets of another source.
- Editor UI: Dashboard settings → "Groupings" with a rule builder (label, match type, values with chips, live preview of how many campaigns land in each bucket via `/studio/values`).
- Tests: injection attempts in values, rule precedence, `%`/`_` escaping, "Other" bucket, parity of grand totals (sum over buckets = ungrouped total).
- Cost: about **+6 days**, scheduled in Phase 3.

### Roadmap changes from these decisions
- Phase 3: 8 -> **14 days** (custom grouping).
- Phase 5: 6 -> **4 days** (no removal or rename of Reports).
- Total about **54 days** for 1.5–2 developers.

## 9. Status

- **Phase 0 and 1** done: data model, plan and permissions, query engine, API, tests.
- **Phase 2 (editor and viewer MVP)** done, checked on real data in the browser:
  - Dashboards in the sidebar under Analyze; list with five templates (Blank, Ads performance, Lead ROI, Lead funnel, Client monthly report; widgets whose source is unavailable are dropped).
  - Viewer: date preset, platform filter (team only; clients see the published range and filters fixed), page tabs, 12-column grid on desktop and one column on phones.
  - Editor (desktop only): add panel, grid with drag and resize (`react-grid-layout` 2.4 works on React 19, no fallback needed), properties panel per widget (source, grouping, metrics, sort, filters with value picker, display), dashboard settings, pages, undo/redo (100 steps, typing grouped), autosave after 1.5 s, 409 banner with "Reload theirs" / "Keep mine", publish with note, version history and restore, keyboard move/resize/delete/duplicate/copy/paste with a live-region announcement.
  - Widgets: scorecard, time series, bar, stacked bar, pie/donut, table (paged), funnel, text, image, divider.
- **Phase 3 (richer analysis)** done:
  - Sources: Website (visits attributed by the session's first event, 180-day cap), Calls, Offline sales (each sale converted from its own currency).
  - Calculated fields (formula editor with live checks) and custom groupings (named buckets with contains / is / starts with / is one of, first match wins, "everything else" bucket); both usable in widgets, sorts and filters.
  - Filters for viewers: platform, campaign, lead source, site, with a searchable value picker (team only; clients see the published view).
  - Templates: Website & leads, Calls. Found and fixed: control values with dashes or accents broke encoding.
- **Phase 4 (sharing and export)** done:
  - Public links with optional password (signed 12 h pass, 10 tries per 15 min), expiry and turn-off; fixed range or a range within a lookback; optional platform filter.
  - Embeds (Agency): only the sites the owner lists may frame it (frame-ancestors set per link in `proxy.ts`, closed when unknown).
  - PDF of the whole dashboard (branded, CSV-safe) and CSV per widget, from public links and the client portal.
  - Client portal: "Dashboards" tab (shown only when something is shared), published range, no filters of their own.
  - Email schedule: one per dashboard (daily/weekly/monthly, workspace timezone), PDF of the published version, "Send now"; worker `dashboards-tick` every 5 min; skips unpublished, opted-out and locked orgs, always moves to the next time.
  - Left: per-widget CSV button in the app, PNG export.
- **Phase 5 (convert and hardening)** done in part:
  - `reportToDashboardDoc` + "Convert to dashboard" on a report (copy; report and its links untouched). A test checks scorecards and table rows equal the report's for campaign, platform (with filter), date and ad account.
  - FEATURES.md D14 written.
  - Not done: Playwright suite (not installed here), nightly `site_daily_rollup` (needs real website volume to measure p95), per-widget CSV button, PNG export.
- **Completion pass** (everything left in the plan except the conditional rollup):
  - Viewer: widget menu (table view, CSV, PNG), Data as of, FX footer, ignored-filter icon, draft banner, URL-mirrored controls, phone filters sheet, embed `?page` and `?hideFilters`, clamp note.
  - Editor and list: pages panel (reorder, rename, duplicate, hide from PDF), keyboard move/resize, copy-paste across pages, shortcut sheet, data-tab quick build, version history with discard, copy to workspace, template dialog, agency templates, portal toggle, schedule send history (DashboardRun), command menu.
  - Tests: SQL-safety property tests, parity (ads FX, lead ROI, Leads inbox, site export), time zones and grains, limits, cache and concurrency, migrateDoc, PDF with every widget type, portal API tests, Playwright suite (6 tests, own database and ports).
  - Known definition differences left as is: Studio leads exclude spam and partial, the Leads inbox excludes only spam; Studio website counts event-only sessions, the site export counts a session on its start day and only with a pageview.
  - Not built: nightly `site_daily_rollup` (only if real p95 > 2 s).
- Left after Phase 3 (now done, kept for history): "view as table" and CSV per widget, sharing, export, schedules, portal navigation, Playwright suite.
