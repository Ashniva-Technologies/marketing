# Ashniva Ads: features, flows and status (4 Dec 2026)

Multi-tenant SaaS: run and measure Meta, Google and other ad platforms from one dashboard.
It includes uncommitted work too; that is marked with **[NEW]**.

## 1. Architecture and main flow

```
Browser -> apps/web (Next.js :3100) -> /api/* proxy -> apps/api (Express) -> PostgreSQL
                                                          |-> Redis/BullMQ -> apps/worker -> ad platforms, email, Slack
packages: db (Prisma) · shared (types, specs) · connectors (platform adapters) · core (business logic)
```

User journey: Signup -> plan/trial -> platform connect or sample data -> assign ad account to workspace -> sync -> overview/campaigns -> create campaign -> rules, budgets, alerts -> reports.

Roles: OWNER (everything), ADMIN (everything except org delete and billing), MANAGER (assigned workspaces, edit campaigns), ANALYST and CLIENT (view only).
Lock: when the trial/subscription ends, the org becomes read-only.

## 2. Check results

| Check | Result |
|---|---|
| Unit + web tests | 4058/4058 pass |
| Connector tests | 35/35 pass |
| Integration tests (separate temporary DB) | 1223 pass, **1 fail**: `packages/core/test/queue.int.test.ts` (the code replaces the queued job, the test expects the old job) |
| Typecheck | web pass. core, api, worker **fail**: the same single error, `packages/core/src/queue.ts:57` |
| Pages in the browser | Dashboard, settings, admin and public pages loaded, no failed API request was seen |
| Console | React hydration mismatch on `/admin` (Important links URL) |
| Worker | Started, a real Meta connection synced: 1 account, 0 campaigns. Leads permission is missing |

**Note:** pages "loaded" does not mean every button was clicked and tested. The behaviour of the flows comes from automated tests and from reading the code.

**Not configured on this machine:** AI key, email (Resend), Razorpay and S3 are empty in `.env`. The DB settings have only the Meta app keys. So AI, real email and payment will not work live yet (email is logged to the console).

## 3. Features and flows

Format: UI -> API -> logic -> data/external.

### A. Public website
1. **Landing page**: `/` -> `GET /api/catalog` -> prices/plans -> PlatformSetting.
2. **Header/footer**: anchor links, sign in, sign up, support email. There is no contact form.
3. **Privacy page**: `/privacy`, static draft, data deletion section.
4. **Terms page**: `/terms`, static draft.
5. **API docs**: `/docs/api`, static; the link is only from Settings > API keys.
6. **Public price list**: `GET /api/catalog` -> used in pricing, billing and AI packs.

### B. Login and account
7. **Sign up**: `/signup` -> `POST /auth/register` -> User + Org (locked) + Workspace + verify email -> overview.
8. **Sign in**: `/login` -> `POST /auth/login` -> password check -> Session cookies (15 min access, 30 days refresh).
9. **Auto refresh**: 401 -> `POST /auth/refresh` -> token rotate; if an old token is used again, all sessions are ended.
10. **Sign out**: sidebar -> `POST /auth/logout`.
11. **Current user**: `GET /auth/me` -> orgs, workspaces, lock status.
12. **Changing name**: Settings > Profile -> `PATCH /auth/me`.
13. **Changing password**: Profile -> `POST /auth/change-password` -> other sessions are ended.
14. **Forgot password**: form -> `POST /auth/forgot-password` -> 1 hour token -> email.
15. **Reset password**: `/reset-password` -> `POST /auth/reset-password` -> sessions are ended.
16. **Set password** (accounts made by admin): `/set-password` -> same endpoint, 24h token.
17. **Email verify**: link -> `POST /auth/verify-email`.
18. **Resending verification**: banner -> `POST /auth/resend-verification` (60s cooldown).
19. **Viewing an invitation**: `/invite/:token` -> `GET /auth/invitations/:token`.
20. **Invitation accept**: `POST /auth/invitations/accept` -> user/membership -> session.

### C. Onboarding
21. **App entry**: `/app` -> last or first workspace; a message if there is no access.
22. **Creating the first org**: `/app` form -> `POST /orgs`.
23. **Get-started cards**: choose a plan, connect, invite, sample data.
24. **Setup checklist**: connect, campaign, rule, alert channel; dismiss is saved in the browser.

### D. Organization, team, workspace
25. **Org rename**: Settings > General -> `PATCH /orgs/:id` -> audit.
26. **Org delete** (Owner): type the name -> `DELETE /orgs/:id` -> subscription cancel -> platform access revoke -> data and files delete.
27. **Leaving an org**: `POST /orgs/:id/leave`.
28. **Member list**: Team -> `GET /orgs/:id/members` (not for Client).
29. **Changing role/workspace access**: `PATCH /orgs/:id/members/:mid`.
30. **Removing a member**: `DELETE /orgs/:id/members/:mid`.
31. **Ownership transfer**: `POST /orgs/:id/transfer-ownership`.
32. **Sending an invite**: `POST /orgs/:id/invitations` (verified email, member limit) -> 7 days -> email.
33. **Pending invites list**: `GET /orgs/:id/invitations`.
34. **Invite resend**: `POST .../invitations/:iid/resend`.
35. **Invite revoke**: `DELETE .../invitations/:iid`.
36. **Activity log**: Activity page -> `GET /orgs/:id/audit-logs` (Owner/Admin).
37. **Workspace switcher**: sidebar.
38. **Creating a workspace**: `POST /orgs/:id/workspaces` (plan limit).
39. **Workspace edit** (name, currency, timezone): `PATCH .../workspaces/:wid`.
40. **Archive**: `DELETE .../workspaces/:wid` -> accounts freed, rules/schedules/share links turned off.
41. **Archived list**: `GET .../workspaces/archived`.
42. **Restore**: `POST .../:wid/restore`.
43. **Theme** (light/dark/system): sidebar menu, browser only.

### E. Branding, files, developer API
44. **Brand name/colour/footer**: Settings > Branding -> `PATCH /orgs/:id/branding` (white_label) -> PDF, email, share page.
45. **Logo upload**: `POST .../branding/logo` (PNG/JPG, 2MB) -> S3 or local.
46. **Removing the logo**: `DELETE .../branding/logo`.
47. **File serving**: `GET /api/files/{key}`, without login, random key.
48. **API keys** (list, create, revoke): Settings -> `/orgs/:id/api-keys` -> hashed, secret shown once.
49. **Public API auth and limit**: Bearer key -> plan/lock check -> 120/min.
50. **API workspaces**: `GET /api/v1/workspaces`.
51. **API campaigns**: `GET /api/v1/workspaces/:wid/campaigns`.
52. **API metrics**: `GET /api/v1/workspaces/:wid/metrics`.

### F. Billing and AI tokens
Plans (default): Starter ₹2999, Growth ₹7999, Agency ₹19999; admin can change them.

53. **Viewing plan/usage**: Billing -> `GET /orgs/:id/billing`.
54. **Subscribe** (Owner): `POST .../billing/checkout` -> Razorpay subscription -> checkout popup.
55. **Payment verify**: `POST .../billing/verify` -> signature -> plan active.
56. **Cancel**: `POST .../billing/cancel` (cycle end).
57. **Razorpay webhook**: `POST /api/billing/webhook/razorpay` -> HMAC -> subscription/tokens update.
58. **Trial and lock**: banner + sidebar card; API writes blocked; worker skips locked orgs.
59. **Limits and feature gates**: workspaces, accounts, members; upgrade card.
60. **AI token balance and ledger**: Settings > AI -> `GET /orgs/:id/ai/wallet`.
61. **Buying a token pack**: `POST .../ai/packs/checkout` -> Razorpay order.
62. **Pack verify**: `POST .../ai/packs/verify` or webhook -> credit (not twice).
63. **Usage and low balance**: tokens are deducted on every AI call -> Owner/Admin alert when below 10,000.

### G. Integrations and sync
64. **Platform catalogue**: Integrations -> `GET /orgs/:id/platforms`.
65. **OAuth connect**: Connect -> `POST .../connections/:platform/authorize` -> platform login -> callback -> tokens encrypted save -> accounts -> sync.
66. **API-key connect** (Outbrain, Trade Desk, Criteo, Apple, Taboola): dialog -> `POST .../:platform/credentials` -> verify keys -> save.
67. **Shopify connect**: store domain -> OAuth -> HMAC check.
68. **Connection status and reconnect**: `GET .../connections`.
69. **Manual sync**: `POST .../connections/:id/sync` -> BullMQ job.
70. **Disconnect**: `DELETE .../connections/:id` -> accounts, campaigns, metrics, leads delete.
71. **Token refresh/expiry**: refresh; on failure EXPIRED + alert.
72. **Ad account assign/unassign**: `PATCH /orgs/:id/ad-accounts/:id`.
73. **Sample data load/remove**: `POST/DELETE /orgs/:id/sample-data` -> demo connections.
74. **Sync engine**: accounts -> campaigns/ad groups/ads -> daily metrics (first time `INITIAL_SYNC_DAYS`, later 7 days) -> leads -> billing -> SyncRun.
75. **Currency conversion**: ECB rates -> ExchangeRate -> workspace currency.

Platform capability:

| Platform | Metrics sync | Pause/budget | Create | Note |
|---|---|---|---|---|
| Meta | yes | yes | yes | Leads, billing, spend limit |
| Google/YouTube | yes | yes | yes | Billing/limit |
| TikTok | yes | yes | yes | Hidden in the app |
| LinkedIn | yes | yes | yes | Message ads cannot be created |
| Microsoft, Snapchat, Pinterest | yes | yes | yes | |
| X, Apple, Taboola, Outbrain | yes | yes | yes | |
| Amazon, Spotify, Criteo, Yahoo, Trade Desk | **no** | yes | yes | Metrics come back empty |
| Shopify | **no** | marketing event | record only | |
| Swiggy, Zepto, Naukri | no | no | no | Coming soon, hidden |

### H. Dashboard and campaigns
76. **Overview**: `GET /workspaces/:id/overview` -> KPIs, trend, platform split, top campaigns.
77. **[NEW] What to do today**: `GET .../today` -> delivery issue, no conversion, loss, broken connection, pending suggestions -> one-click pause.
78. **[NEW] Profit card**: margin + totals -> profit after ads and break-even ROAS.
79. **[NEW] Profit margin setting**: `GET/PUT .../profit-settings`.
80. **AI workspace insights**: `POST .../ai/insights` -> AI -> tokens charge.
81. **Campaign list**: filters, search, totals -> `GET .../campaigns`.
82. **Campaign detail**: KPIs, chart, ad groups, ads, previews.
83. **Pause/activate**: `PATCH .../campaigns/:id/status` -> platform -> DB -> audit.
84. **Daily budget**: `PATCH .../campaigns/:id/budget` -> same path.
85. **Bulk pause/activate**: `POST .../campaigns/bulk-status`.
86. **Campaign activity tab**: last 20 changes.
87. **AI campaign analysis**: `POST .../ai/campaigns/:id/insights`.
88. **Ad media view/download**: `GET .../ads/:adId/media`.

### I. Campaign builder and creatives
89. **Setup**: platform -> ad account -> objective/type.
90. **Account options and targeting search**: `GET .../builder/options`, `/targeting`.
91. **Drafts**: autosave `POST/PATCH .../drafts`; list/delete.
92. **Validation**: in the browser + on the server at publish.
93. **Live previews**: har placement.
94. **Publish**: Review -> `POST .../drafts/:id/launch` -> validate -> create on the platform -> DB; LAUNCHED/FAILED.
95. **Creative library**: upload/list/delete `.../creatives` -> storage.
96. **Ad formats gallery**: Formats page -> builder.
97. **AI fill from brief**: `.../ai/builder/fill`.
98. **AI field suggestions**: `/ai/builder/suggest`.
99. **AI keywords**: `/ai/builder/keywords`.
100. **AI audience ideas**: `/ai/builder/audience`.
101. **AI pre-launch review**: `/ai/builder/review`.

New custom audiences cannot be created/uploaded; only existing ones can be attached.

### J. Leads
102. **Leads list and breakdowns**: `GET .../leads` (source, hour, day, campaign, cost per lead). Real leads come only from Meta.
103. **Status and notes**: `PATCH .../leads/:id`.
104. **CSV export**: `GET .../leads/export`.
105. **[NEW] Qualified leads and their cost**: leads API and page.

### K. Reports
106. **List**: `GET .../reports`.
107. **Builder and live preview**: `POST .../reports/preview`.
108. **Create/edit/delete**: `.../reports`.
109. **PDF export**: `GET .../export.pdf`.
110. **CSV export**: `GET .../export.csv`.
111. **Scheduled email**: `PUT .../schedule` -> worker `reports-tick` -> PDF -> email (Growth+).
112. **Send now**: `POST .../send`.
113. **Share link on/off**: `POST/DELETE .../share`.
114. **Public shared report**: `/r/:token` -> without login.

### L. Automation and spend
115. **Rule list, templates, on/off**: `.../rules`.
116. **Rule create/edit/delete**: conditions, actions, scope, cooldown.
117. **Preview / run now**: `POST .../rules/:id/run`.
118. **Run history**: `GET .../rules/:id/runs`.
119. **Scheduled execution**: worker `rules-tick` (5 min) -> evaluate -> pause/activate/budget -> notify.
120. **Ask-first**: match -> a suggestion is created, the action does not happen.
121. **Approve/dismiss**: `.../rule-suggestions/:id/approve|dismiss` (expires in 7 days).
122. **AI rule from sentence**: `.../ai/rules/from-text` -> only fills in the form.
123. **Spend overview and projection**: `GET .../spend`.
124. **Monthly budget**: `PUT .../spend-budget` -> `spend-tick` (15 min) -> alert, optional pause.
125. **Platform billing health**: refresh/sync -> alert.
126. **Platform spending limit** (Meta/Google): `PUT .../spend-limit`.

### M. Alerts and notifications
127. **Spend spike / conversion band**: `anomaly-tick` (hourly) -> notify.
128. **Anomaly settings**: Settings > General.
129. **Campaign mute**: `.../anomaly-snooze`.
130. **Action link from an alert**: signed link -> `/alert-action` -> login -> pause or 7 days mute.
131. **[NEW] Delivery alerts**: during sync, ad rejected/delivery issue -> notify.
132. **Sync fail / login expired alert**.
133. **Notification bell**: unread, mark read, 60s refresh.
134. **[NEW] Alerts history page**: `/alerts`, from the bell's footer.
135. **Email preferences**: Settings > Notifications ([NEW] delivery and digest switches).
136. **Alert email**: notify -> SMTP/Resend.
137. **Slack webhook paste**: Settings > Alerts.
138. **Add to Slack (OAuth)**: needs Slack keys.
139. **Generic signed webhook**.
140. **WhatsApp channel**: Meta Cloud API template.
141. **Channel manage**: edit, scope, test, delete, last error (max 5).
142. **[NEW] Morning digest**: `digest-tick` -> 9 AM daily, Monday weekly.
143. **[NEW] Digest settings**: `.../digest-settings`.

### N. Super admin (`/admin`)
144. **Stats**: MRR, orgs, users, syncs, AI.
145. **Org search**.
146. **Creating a customer account** -> set-password email.
147. **Plan set, trial extend, expire**.
148. **Giving/removing AI tokens**.
149. **Sync failures list**.
150. **Important links** (redirect URLs, webhook).
151. **Integration keys save**: encrypted, takes priority over `.env`.
152. **Keys test**: Meta, AI, Razorpay, email.
153. **Plans & pricing editor**.

### O. Worker schedules
| Job | When |
|---|---|
| sync-all | `SYNC_INTERVAL_MINUTES` (default 180) |
| sync-active | default 30 min |
| rules-tick, reports-tick | 5 min |
| spend-tick | 15 min |
| digest-tick [NEW] | 30 min |
| anomaly-tick | 60 min |
| fx-refresh | 6 hours |

## 4. Problems found

### Update: after the fix (4 Dec 2026)
The list below is from before the fix. The test results in Section 2 are also from before.
- **Fixed:** 1-8, 10, 11 of the confirmed list, and the `/admin` hydration mismatch. Budget pause now also applies when "pause at limit" is turned on later.
- **Switch plan:** in-place plan change was not built; there is now "Contact us to switch" in place of the button.
- **Pending:** #9 (metrics of 5 platforms) and the "reported by the agents" list.
- **Tests now:** typecheck 8/8, unit/web 4058, connectors 35, integration 1231, all pass.

### Confirmed by me by opening the code
1. **CTR is 100x wrong in AI rules**: the AI is told to give a fraction (`apps/api/src/lib/ai/builder.ts:327`), the engine compares a percent (`packages/core/src/rules.ts:155`).
2. **Alerts do not check workspace access**: `packages/core/src/notifications.ts:38` picks members only by org and role.
3. **"Switch plan" always fails**: the button shows (`settings/billing/page.tsx:196`), the API rejects an active subscription (`billing.routes.ts:76`).
4. **Admin "Mark expired" does not lock a trial org** (`admin/page.tsx:462`, `entitlements.ts:22`).
5. **"Extend trial" can turn a paid org into TRIAL** (`admin/page.tsx:445`).
6. **Budget pause does not arm again** in the same month, even after the budget is raised (`spend.routes.ts:129`, `spend.ts:223`).
7. **No plan gate on report "Send now"** (`reports.routes.ts:170`).
8. **Analyst/Client can also spend AI tokens** (`ai.routes.ts:42`).
9. **Metrics of Amazon, Spotify, Criteo, Yahoo, Trade Desk are empty**: spend shows 0, rules and alerts are blind.
10. **A sync gap longer than 7 days leaves a permanent data hole** (`sync.ts:197`).
11. **Typecheck error** `queue.ts:57` and 1 integration test fails.

### Reported by code review agents, not verified separately by me
- Scheduled reports, rules and branding keep running even after a downgrade.
- The `ai_assistant` plan gate is not enforced anywhere.
- New signups do not get a free trial/free AI tokens, although some text says so.
- A locked org cannot revoke an API key or delete an alert channel, but can disconnect/assign/use sample data.
- The money thresholds in rules are not currency converted; AI insights also adds up mixed currencies.
- Suggestion approve is not atomic: two approvals at once can change the budget twice.
- When ask-first is turned off/paused, old suggestions can still be approved.
- If publish succeeds on the platform and the local save fails, a retry makes a duplicate campaign; on a crash the draft can get stuck in LAUNCHING.
- When an account is given to another workspace, the leads stay in the old workspace.
- Alert and report emails put all recipients in one `To`; a multi-line body becomes one paragraph.
- A viewer of a public share link can ask for any date range; a Client gets the shareToken and recipients.
- The public API ignores the `adAccountId` and `search` filters.
- An existing user with an expired access cookie cannot accept an invite.
- Disconnect does not revoke platform access.
- The landing page says "7 platforms" and names TikTok, although TikTok is hidden.
- The privacy policy does not mention leads data, the AI provider or payment.

### Incomplete UI or API
- API exists, no UI: draft duplicate/validate, creative rename/tags, report run history, AI packs list.
- The Alerts page is not in the sidebar.
- LinkedIn sample leads are created, but the card says "coming soon".
- Email change, account delete, sessions list: neither UI nor API.
- Many actions in the Activity log show a raw code.
