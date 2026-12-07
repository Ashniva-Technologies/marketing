# Ashniva Ads: features, flows aur status (4 Dec 2026)

Multi-tenant SaaS: ek dashboard se Meta, Google aur doosre ad platforms chalana aur measure karna.
Isme uncommitted kaam bhi shamil hai; woh **[NEW]** se marked hai.

## 1. Architecture aur main flow

```
Browser -> apps/web (Next.js :3100) -> /api/* proxy -> apps/api (Express) -> PostgreSQL
                                                          |-> Redis/BullMQ -> apps/worker -> ad platforms, email, Slack
packages: db (Prisma) · shared (types, specs) · connectors (platform adapters) · core (business logic)
```

User ka safar: Signup -> plan/trial -> platform connect ya sample data -> ad account ko workspace dena -> sync -> overview/campaigns -> campaign banana -> rules, budgets, alerts -> reports.

Roles: OWNER (sab), ADMIN (org delete aur billing chhod kar sab), MANAGER (assigned workspaces, campaigns edit), ANALYST aur CLIENT (sirf dekhna).
Lock: trial/subscription khatam hone par org read-only.

## 2. Check ka result

| Check | Result |
|---|---|
| Unit + web tests | 4058/4058 pass |
| Connector tests | 35/35 pass |
| Integration tests (alag temporary DB) | 1223 pass, **1 fail**: `packages/core/test/queue.int.test.ts` (code queued job ko replace karta hai, test purana job expect karta hai) |
| Typecheck | web pass. core, api, worker **fail**: ek hi error, `packages/core/src/queue.ts:57` |
| Pages browser mein | Dashboard, settings, admin aur public pages load hue, koi failed API request nahi dikhi |
| Console | `/admin` par React hydration mismatch (Important links ka URL) |
| Worker | Start hua, Meta ka real connection sync hua: 1 account, 0 campaigns. Leads permission missing |

**Dhyan dein:** pages "load hue" ka matlab har button click karke test karna nahi hai. Flows ka behaviour automated tests aur code padhne se aaya hai.

**Is machine par configured nahi:** AI key, email (Resend), Razorpay, S3 `.env` mein khali hain. DB settings mein sirf Meta app keys hain. Isliye AI, real email aur payment abhi live nahi chalenge (email console mein log hota hai).

## 3. Features aur flows

Format: UI -> API -> logic -> data/external.

### A. Public website
1. **Landing page**: `/` -> `GET /api/catalog` -> prices/plans -> PlatformSetting.
2. **Header/footer**: anchor links, sign in, sign up, support email. Contact form nahi hai.
3. **Privacy page**: `/privacy`, static draft, data deletion section.
4. **Terms page**: `/terms`, static draft.
5. **API docs**: `/docs/api`, static; link sirf Settings > API keys se.
6. **Public price list**: `GET /api/catalog` -> pricing, billing aur AI packs mein use.

### B. Login aur account
7. **Sign up**: `/signup` -> `POST /auth/register` -> User + Org (locked) + Workspace + verify email -> overview.
8. **Sign in**: `/login` -> `POST /auth/login` -> password check -> Session cookies (15 min access, 30 din refresh).
9. **Auto refresh**: 401 -> `POST /auth/refresh` -> token rotate; purana token dobara aaye to saare sessions band.
10. **Sign out**: sidebar -> `POST /auth/logout`.
11. **Current user**: `GET /auth/me` -> orgs, workspaces, lock status.
12. **Naam badalna**: Settings > Profile -> `PATCH /auth/me`.
13. **Password badalna**: Profile -> `POST /auth/change-password` -> baaki sessions band.
14. **Forgot password**: form -> `POST /auth/forgot-password` -> 1 ghante ka token -> email.
15. **Reset password**: `/reset-password` -> `POST /auth/reset-password` -> sessions band.
16. **Set password** (admin ke banaye accounts): `/set-password` -> same endpoint, 24h token.
17. **Email verify**: link -> `POST /auth/verify-email`.
18. **Verification dobara bhejna**: banner -> `POST /auth/resend-verification` (60s cooldown).
19. **Invitation dekhna**: `/invite/:token` -> `GET /auth/invitations/:token`.
20. **Invitation accept**: `POST /auth/invitations/accept` -> user/membership -> session.

### C. Onboarding
21. **App entry**: `/app` -> pichla ya pehla workspace; access na ho to message.
22. **Pehla org banana**: `/app` form -> `POST /orgs`.
23. **Get-started cards**: plan chuno, connect, invite, sample data.
24. **Setup checklist**: connect, campaign, rule, alert channel; dismiss browser mein save.

### D. Organization, team, workspace
25. **Org rename**: Settings > General -> `PATCH /orgs/:id` -> audit.
26. **Org delete** (Owner): naam type -> `DELETE /orgs/:id` -> subscription cancel -> platform access revoke -> data aur files delete.
27. **Org chhodna**: `POST /orgs/:id/leave`.
28. **Member list**: Team -> `GET /orgs/:id/members` (Client ko nahi).
29. **Role/workspace access badalna**: `PATCH /orgs/:id/members/:mid`.
30. **Member hatana**: `DELETE /orgs/:id/members/:mid`.
31. **Ownership transfer**: `POST /orgs/:id/transfer-ownership`.
32. **Invite bhejna**: `POST /orgs/:id/invitations` (verified email, member limit) -> 7 din -> email.
33. **Pending invites list**: `GET /orgs/:id/invitations`.
34. **Invite resend**: `POST .../invitations/:iid/resend`.
35. **Invite revoke**: `DELETE .../invitations/:iid`.
36. **Activity log**: Activity page -> `GET /orgs/:id/audit-logs` (Owner/Admin).
37. **Workspace switcher**: sidebar.
38. **Workspace banana**: `POST /orgs/:id/workspaces` (plan limit).
39. **Workspace edit** (naam, currency, timezone): `PATCH .../workspaces/:wid`.
40. **Archive**: `DELETE .../workspaces/:wid` -> accounts free, rules/schedules/share links band.
41. **Archived list**: `GET .../workspaces/archived`.
42. **Restore**: `POST .../:wid/restore`.
43. **Theme** (light/dark/system): sidebar menu, sirf browser.

### E. Branding, files, developer API
44. **Brand naam/colour/footer**: Settings > Branding -> `PATCH /orgs/:id/branding` (white_label) -> PDF, email, share page.
45. **Logo upload**: `POST .../branding/logo` (PNG/JPG, 2MB) -> S3 ya local.
46. **Logo hatana**: `DELETE .../branding/logo`.
47. **File serving**: `GET /api/files/{key}`, bina login, random key.
48. **API keys** (list, banana, revoke): Settings -> `/orgs/:id/api-keys` -> hashed, secret ek baar.
49. **Public API auth aur limit**: Bearer key -> plan/lock check -> 120/min.
50. **API workspaces**: `GET /api/v1/workspaces`.
51. **API campaigns**: `GET /api/v1/workspaces/:wid/campaigns`.
52. **API metrics**: `GET /api/v1/workspaces/:wid/metrics`.

### F. Billing aur AI tokens
Plans (default): Starter ₹2999, Growth ₹7999, Agency ₹19999; admin badal sakta hai.

53. **Plan/usage dekhna**: Billing -> `GET /orgs/:id/billing`.
54. **Subscribe** (Owner): `POST .../billing/checkout` -> Razorpay subscription -> checkout popup.
55. **Payment verify**: `POST .../billing/verify` -> signature -> plan active.
56. **Cancel**: `POST .../billing/cancel` (cycle end).
57. **Razorpay webhook**: `POST /api/billing/webhook/razorpay` -> HMAC -> subscription/tokens update.
58. **Trial aur lock**: banner + sidebar card; API writes block; worker locked org skip.
59. **Limits aur feature gates**: workspaces, accounts, members; upgrade card.
60. **AI token balance aur ledger**: Settings > AI -> `GET /orgs/:id/ai/wallet`.
61. **Token pack kharidna**: `POST .../ai/packs/checkout` -> Razorpay order.
62. **Pack verify**: `POST .../ai/packs/verify` ya webhook -> credit (double nahi).
63. **Usage aur low balance**: har AI call se tokens kat-te hain -> 10,000 se kam par Owner/Admin alert.

### G. Integrations aur sync
64. **Platform catalogue**: Integrations -> `GET /orgs/:id/platforms`.
65. **OAuth connect**: Connect -> `POST .../connections/:platform/authorize` -> platform login -> callback -> tokens encrypted save -> accounts -> sync.
66. **API-key connect** (Outbrain, Trade Desk, Criteo, Apple, Taboola): dialog -> `POST .../:platform/credentials` -> keys verify -> save.
67. **Shopify connect**: store domain -> OAuth -> HMAC check.
68. **Connection status aur reconnect**: `GET .../connections`.
69. **Manual sync**: `POST .../connections/:id/sync` -> BullMQ job.
70. **Disconnect**: `DELETE .../connections/:id` -> accounts, campaigns, metrics, leads delete.
71. **Token refresh/expiry**: refresh; fail to EXPIRED + alert.
72. **Ad account assign/unassign**: `PATCH /orgs/:id/ad-accounts/:id`.
73. **Sample data load/remove**: `POST/DELETE /orgs/:id/sample-data` -> demo connections.
74. **Sync engine**: accounts -> campaigns/ad groups/ads -> daily metrics (pehli baar `INITIAL_SYNC_DAYS`, baad mein 7 din) -> leads -> billing -> SyncRun.
75. **Currency conversion**: ECB rates -> ExchangeRate -> workspace currency.

Platform capability:

| Platform | Metrics sync | Pause/budget | Create | Note |
|---|---|---|---|---|
| Meta | haan | haan | haan | Leads, billing, spend limit |
| Google/YouTube | haan | haan | haan | Billing/limit |
| TikTok | haan | haan | haan | App mein hidden |
| LinkedIn | haan | haan | haan | Message ads create nahi |
| Microsoft, Snapchat, Pinterest | haan | haan | haan | |
| X, Apple, Taboola, Outbrain | haan | haan | haan | |
| Amazon, Spotify, Criteo, Yahoo, Trade Desk | **nahi** | haan | haan | Metrics khali aate hain |
| Shopify | **nahi** | marketing event | record only | |
| Swiggy, Zepto, Naukri | nahi | nahi | nahi | Coming soon, hidden |

### H. Dashboard aur campaigns
76. **Overview**: `GET /workspaces/:id/overview` -> KPIs, trend, platform split, top campaigns.
77. **[NEW] What to do today**: `GET .../today` -> delivery issue, no conversion, loss, broken connection, pending suggestions -> one-click pause.
78. **[NEW] Profit card**: margin + totals -> profit after ads aur break-even ROAS.
79. **[NEW] Profit margin setting**: `GET/PUT .../profit-settings`.
80. **AI workspace insights**: `POST .../ai/insights` -> AI -> tokens charge.
81. **Campaign list**: filters, search, totals -> `GET .../campaigns`.
82. **Campaign detail**: KPIs, chart, ad groups, ads, previews.
83. **Pause/activate**: `PATCH .../campaigns/:id/status` -> platform -> DB -> audit.
84. **Daily budget**: `PATCH .../campaigns/:id/budget` -> same path.
85. **Bulk pause/activate**: `POST .../campaigns/bulk-status`.
86. **Campaign activity tab**: aakhri 20 changes.
87. **AI campaign analysis**: `POST .../ai/campaigns/:id/insights`.
88. **Ad media view/download**: `GET .../ads/:adId/media`.

### I. Campaign builder aur creatives
89. **Setup**: platform -> ad account -> objective/type.
90. **Account options aur targeting search**: `GET .../builder/options`, `/targeting`.
91. **Drafts**: autosave `POST/PATCH .../drafts`; list/delete.
92. **Validation**: browser mein + publish par server.
93. **Live previews**: har placement.
94. **Publish**: Review -> `POST .../drafts/:id/launch` -> validate -> platform par create -> DB; LAUNCHED/FAILED.
95. **Creative library**: upload/list/delete `.../creatives` -> storage.
96. **Ad formats gallery**: Formats page -> builder.
97. **AI fill from brief**: `.../ai/builder/fill`.
98. **AI field suggestions**: `/ai/builder/suggest`.
99. **AI keywords**: `/ai/builder/keywords`.
100. **AI audience ideas**: `/ai/builder/audience`.
101. **AI pre-launch review**: `/ai/builder/review`.

Nayi custom audience banana/upload nahi hota; sirf existing attach hoti hai.

### J. Leads
102. **Leads list aur breakdowns**: `GET .../leads` (source, ghanta, din, campaign, cost per lead). Real leads sirf Meta se.
103. **Status aur notes**: `PATCH .../leads/:id`.
104. **CSV export**: `GET .../leads/export`.
105. **[NEW] Qualified leads aur unki cost**: leads API aur page.

### K. Reports
106. **List**: `GET .../reports`.
107. **Builder aur live preview**: `POST .../reports/preview`.
108. **Create/edit/delete**: `.../reports`.
109. **PDF export**: `GET .../export.pdf`.
110. **CSV export**: `GET .../export.csv`.
111. **Scheduled email**: `PUT .../schedule` -> worker `reports-tick` -> PDF -> email (Growth+).
112. **Send now**: `POST .../send`.
113. **Share link on/off**: `POST/DELETE .../share`.
114. **Public shared report**: `/r/:token` -> bina login.

### L. Automation aur spend
115. **Rule list, templates, on/off**: `.../rules`.
116. **Rule create/edit/delete**: conditions, actions, scope, cooldown.
117. **Preview / run now**: `POST .../rules/:id/run`.
118. **Run history**: `GET .../rules/:id/runs`.
119. **Scheduled execution**: worker `rules-tick` (5 min) -> evaluate -> pause/activate/budget -> notify.
120. **Ask-first**: match -> suggestion banta hai, action nahi hota.
121. **Approve/dismiss**: `.../rule-suggestions/:id/approve|dismiss` (7 din mein expire).
122. **AI rule from sentence**: `.../ai/rules/from-text` -> sirf form bharta hai.
123. **Spend overview aur projection**: `GET .../spend`.
124. **Monthly budget**: `PUT .../spend-budget` -> `spend-tick` (15 min) -> alert, optional pause.
125. **Platform billing health**: refresh/sync -> alert.
126. **Platform spending limit** (Meta/Google): `PUT .../spend-limit`.

### M. Alerts aur notifications
127. **Spend spike / conversion band**: `anomaly-tick` (hourly) -> notify.
128. **Anomaly settings**: Settings > General.
129. **Campaign mute**: `.../anomaly-snooze`.
130. **Alert se action link**: signed link -> `/alert-action` -> login -> pause ya 7 din mute.
131. **[NEW] Delivery alerts**: sync ke dauraan ad rejected/delivery issue -> notify.
132. **Sync fail / login expired alert**.
133. **Notification bell**: unread, mark read, 60s refresh.
134. **[NEW] Alerts history page**: `/alerts`, bell ke footer se.
135. **Email preferences**: Settings > Notifications ([NEW] delivery aur digest switches).
136. **Alert email**: notify -> SMTP/Resend.
137. **Slack webhook paste**: Settings > Alerts.
138. **Add to Slack (OAuth)**: Slack keys chahiye.
139. **Generic signed webhook**.
140. **WhatsApp channel**: Meta Cloud API template.
141. **Channel manage**: edit, scope, test, delete, last error (max 5).
142. **[NEW] Morning digest**: `digest-tick` -> 9 AM daily, Monday weekly.
143. **[NEW] Digest settings**: `.../digest-settings`.

### N. Super admin (`/admin`)
144. **Stats**: MRR, orgs, users, syncs, AI.
145. **Org search**.
146. **Customer account banana** -> set-password email.
147. **Plan set, trial extend, expire**.
148. **AI tokens dena/hatana**.
149. **Sync failures list**.
150. **Important links** (redirect URLs, webhook).
151. **Integration keys save**: encrypted, `.env` se upar.
152. **Keys test**: Meta, AI, Razorpay, email.
153. **Plans & pricing editor**.

### O. Worker schedules
| Job | Kab |
|---|---|
| sync-all | `SYNC_INTERVAL_MINUTES` (default 180) |
| sync-active | default 30 min |
| rules-tick, reports-tick | 5 min |
| spend-tick | 15 min |
| digest-tick [NEW] | 30 min |
| anomaly-tick | 60 min |
| fx-refresh | 6 ghante |

## 4. Problems jo mili

### Update: fix ke baad (4 Dec 2026)
Neeche ki list fix se pehle ki hai. Section 2 ke test result bhi pehle ke hain.
- **Fix ho gaye:** confirmed list ke 1-8, 10, 11, aur `/admin` hydration mismatch. Budget pause ab "pause at limit" baad mein on karne par bhi lagta hai.
- **Switch plan:** in-place plan change nahi banaya; ab button ki jagah "Contact us to switch" hai.
- **Baaki:** #9 (5 platforms ke metrics) aur "agents ne batayi" wali list.
- **Ab ke tests:** typecheck 8/8, unit/web 4058, connectors 35, integration 1231, sab pass.

### Maine code khol kar confirm ki
1. **AI rule mein CTR 100x galat**: AI ko fraction bolne ko kaha hai (`apps/api/src/lib/ai/builder.ts:327`), engine percent compare karta hai (`packages/core/src/rules.ts:155`).
2. **Alerts workspace access nahi dekhte**: `packages/core/src/notifications.ts:38` sirf org aur role se members chunta hai.
3. **"Switch plan" hamesha fail**: button dikhta hai (`settings/billing/page.tsx:196`), API active subscription reject karti hai (`billing.routes.ts:76`).
4. **Admin "Mark expired" trial org ko lock nahi karta** (`admin/page.tsx:462`, `entitlements.ts:22`).
5. **"Extend trial" paid org ko TRIAL bana sakta hai** (`admin/page.tsx:445`).
6. **Budget pause dobara arm nahi hota** usi mahine mein, budget badhane ke baad bhi (`spend.routes.ts:129`, `spend.ts:223`).
7. **Report "Send now" par plan gate nahi** (`reports.routes.ts:170`).
8. **Analyst/Client bhi AI tokens kharch kar sakte hain** (`ai.routes.ts:42`).
9. **Amazon, Spotify, Criteo, Yahoo, Trade Desk ke metrics khali**: spend 0 dikhega, rules aur alerts andhe.
10. **7 din se lamba sync gap permanent data hole** (`sync.ts:197`).
11. **Typecheck error** `queue.ts:57` aur 1 integration test fail.

### Code review agents ne batayi, maine alag se verify nahi ki
- Downgrade ke baad bhi scheduled reports, rules aur branding chalte rehte hain.
- `ai_assistant` plan gate kahin enforce nahi.
- Naye signup ko free trial/free AI tokens nahi milte, jabki kuch text aisa kehta hai.
- Locked org API key revoke ya alert channel delete nahi kar sakta, par disconnect/assign/sample data kar sakta hai.
- Rule ke money thresholds currency convert nahi hote; AI insights bhi mixed currency jodta hai.
- Suggestion approve atomic nahi: do saath approve to budget do baar badal sakta hai.
- Ask-first off/pause karne par purani suggestions approvable rehti hain.
- Publish platform par ho jaye aur local save fail ho to retry se duplicate campaign; crash par draft LAUNCHING mein atak sakta hai.
- Account doosre workspace mein dene par leads purane workspace mein reh jate hain.
- Alert aur report email mein saare recipients ek `To` mein; multi-line body ek paragraph ban jati hai.
- Public share link par viewer koi bhi date range maang sakta hai; Client ko shareToken aur recipients milte hain.
- Public API `adAccountId` aur `search` filter ignore karta hai.
- Expired access cookie ke saath existing user invite accept nahi kar pata.
- Disconnect platform access revoke nahi karta.
- Landing page "7 platforms" aur TikTok bolta hai, jabki TikTok hidden hai.
- Privacy policy mein leads data, AI provider aur payment ka zikr nahi.

### UI ya API adhoori
- API hai, UI nahi: draft duplicate/validate, creative rename/tags, report run history, AI packs list.
- Alerts page sidebar mein nahi.
- LinkedIn sample leads bante hain, par card "coming soon" hai.
- Email badalna, account delete, sessions list: na UI, na API.
- Activity log mein kai actions raw code dikhate hain.
