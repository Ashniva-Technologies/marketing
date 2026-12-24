# Ashniva Ads: Feature Guide (how it works, how to use it)

For every screen and every feature, this guide tells you: what it is, where to find it in the menu, who can use it, how to use it step by step, what each button/tab/field on the screen does, and what the common problems are.

Screen names and the labels of buttons, tabs and fields are written exactly as in the app (in English, **bold**), so you can find them directly. This guide was written by reading the code, so for plan names and exact limit numbers, see Settings → Plan & billing in the app.

**Last updated:** 18 Dec 2026, branch `feature/dashboards`. Older guides: `docs/FEATURES.md` (for the product owner, phase-wise), `docs/TESTER-GUIDE.md` (checklist for the tester).

## How to read
- **New user:** start with Part 1 (account, roles, Settings).
- **People who run ads:** Parts 2 and 3.
- **Work with an agency / clients:** Part 4.
- Who can do what is written under "Who can use it" in each feature. Roles: **OWNER**, **ADMIN**, **MANAGER**, **ANALYST**, **CLIENT**.
- Not at the end of each Part: the "Things to note" are at the end of this file. They are things that looked odd or incomplete while reading the code.

## Contents


**Part 1: Getting started, roles, Settings, Overview, Ask AI and Agent**

- [Create an account (Sign up)](#create-an-account-sign-up)
- [Verify your email](#verify-your-email)
- [Login](#login)
- [Forgot password / Reset password](#forgot-password--reset-password)
- [Set password (when an admin created the account)](#set-password-when-an-admin-created-the-account)
- [Join a team from an invite link](#join-a-team-from-an-invite-link)
- [Organization vs Workspace, and switching](#organization-vs-workspace-and-switching)
- [Roles and who can do what](#roles-and-who-can-do-what)
- [App shell: sidebar, breadcrumb, header](#app-shell-sidebar-breadcrumb-header)
- [Overview](#overview)
- [Settings (all tabs)](#settings-all-tabs)
- [/billing page: Client billing (the agency sends invoices to its client)](#billing-page-client-billing-the-agency-sends-invoices-to-its-client)
- [Ask AI (AI copilot)](#ask-ai-ai-copilot)
- [AI Campaign Agent (Ashniva)](#ai-campaign-agent-ashniva)
- [Activity log](#activity-log)

**Part 2: Ads: Integrations, Campaigns, Creatives, Automations, Spend, Conversions**

- [Integrations](#integrations)
- [Campaigns (list)](#campaigns-list)
- [Campaign detail](#campaign-detail)
- [Create campaign (Campaign builder)](#create-campaign-campaign-builder)
- [Ad formats](#ad-formats)
- [Creatives](#creatives)
- [Creative insights](#creative-insights)
- [Automations (rules list)](#automations-rules-list)
- [New rule / Rule detail (rule editor)](#new-rule--rule-detail-rule-editor)
- [Budget optimizer](#budget-optimizer)
- [Alerts](#alerts)
- [Spend & billing](#spend--billing)
- [Conversions (Conversions API)](#conversions-conversions-api)
- [Offline sales](#offline-sales)
- [LTV & true ROAS](#ltv--true-roas)
- [Links & QR codes](#links--qr-codes)
- [What we changed (Changes log)](#what-we-changed-changes-log)

**Part 3: Leads, Site analytics, Landing pages, Reports, Dashboards**

- [Leads (platform gallery)](#leads-platform-gallery)
- [Meta leads (platform page)](#meta-leads-platform-page)
- [CRM & website leads](#crm--website-leads)
- [Lead details sheet](#lead-details-sheet)
- [Lead export (Export CSV)](#lead-export-export-csv)
- [Leads → Routing and speed to lead](#leads--routing-and-speed-to-lead)
- [Speed to lead (report section)](#speed-to-lead-report-section)
- [Lead scoring and spam detection](#lead-scoring-and-spam-detection)
- [Leads → WhatsApp inbox](#leads--whatsapp-inbox)
- [Leads → Calls (call tracking)](#leads--calls-call-tracking)
- [Site analytics](#site-analytics)
- [Public client link (/share/[token])](#public-client-link-sharetoken)
- [Landing pages](#landing-pages)
- [Reports (list)](#reports-list)
- [Reports → New report and Report detail (editor)](#reports--new-report-and-report-detail-editor)
- [Reports → Scheduling (Email this report)](#reports--scheduling-email-this-report)
- [Reports → Sharing (live link)](#reports--sharing-live-link)
- [Public report link (/r/[token])](#public-report-link-rtoken)
- [Reports → Why did this change?](#reports--why-did-this-change)
- [Reports → Search & GA4](#reports--search--ga4)
- [Reports → Marketing mix model (MMM)](#reports--marketing-mix-model-mmm)
- [Reports → Incrementality](#reports--incrementality)
- [Dashboards (list)](#dashboards-list)
- [Dashboards → Viewer](#dashboards--viewer)
- [Dashboards → Edit / Builder](#dashboards--edit--builder)
- [Dashboards → Sharing and Email schedule](#dashboards--sharing-and-email-schedule)
- [Public dashboard links (/d/[token] and /embed/[token])](#public-dashboard-links-dtoken-and-embedtoken)

**Part 4: Client work, Client portal and Platform admin**

- [Client approvals](#client-approvals)
- [Tasks](#tasks)
- [Time log (and costs)](#time-log-and-costs)
- [Meeting decks](#meeting-decks)
- [Media plan](#media-plan)
- [Playbooks](#playbooks)
- [Client health](#client-health)
- [Team workload](#team-workload)
- [Client onboarding (agency side)](#client-onboarding-agency-side)
- [Client onboarding page (for the client): `/onboard/<token>`](#client-onboarding-page-for-the-client-onboardtoken)
- [Client updates and feedback links](#client-updates-and-feedback-links)
- [Client portal (as the client sees it)](#client-portal-as-the-client-sees-it)
- [Only for the platform owner: Platform admin (`/admin`)](#for-the-platform-owner-only-platform-admin-admin)

- [Things to note (open doubts)](#things-to-note-open-doubts)



# Part 1: Getting started, roles, Settings, Overview, Ask AI and Agent
This part has everything that any new user sees first: creating an account, login, team, roles, sidebar, all the Settings tabs, and the AI features.

---

## Create an account (Sign up)

**What it is:** A new account and a new organization are created together.
**Where to find it:** `/signup` (from the **Create an account** link on the login page).
**Who can use it:** Anyone. The person who signs up becomes the **Owner** of that organization.
**How to use it:**
1. Open `/signup`.
2. Fill in **Full name**, **Company**, **Work email**, **Password**. The password needs at least 8 characters, one letter and one number.
3. Press **Create account**.
4. The app opens straight on the workspace **Overview** (the URL gets `?welcome=1`).
5. A **Verify email** link arrives by email (valid for 24 hours). Open it.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Full name** | Your name (min 2 letters). |
| **Company** | Name of the organization. The first workspace also gets this name. |
| **Work email** | Login email. It is saved in lowercase. |
| **Password** | Min 8 characters, letter + number. The eye icon shows/hides the password. |
| **Create account** | Creates the account and logs you in. |
| **Terms**, **Privacy Policy** links | Open the legal pages. |
| **Sign in** link | Takes you to the login page. |

**Note:**
- After sign up there is **no plan**. The workspace stays **read-only** until the Owner chooses a plan from **Settings → Plan & billing**. A banner shows at the top: "Choose a plan to use this workspace." (only the Owner sees the **View plans →** link).
- You **cannot invite teammates** until your email is verified.
- One account per email. If you sign up again you get "An account with this email already exists. Try signing in instead."

**Common problems:**
- "Too many attempts. Please wait a few minutes and try again." → Login/sign up/reset have a limit of 20 tries in 15 minutes. Wait a little.
- Password is rejected → it needs both a letter and a number, and 8+ characters.

---

## Verify your email

**What it is:** Proof of your email address. Without it you cannot send invites.
**Where to find it:** The link in the email → `/verify-email?token=...`. A banner also shows at the top of the app.
**Who can use it:** Every user whose email is not verified.
**How to use it:**
1. Press the **Verify email** button in the email.
2. The page shows "Verifying your email…", then **Email verified** and a **Continue** button.
3. **Continue** → the app opens.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| Banner **Verify your email address.** | Shows at the top of the app until you verify. |
| Banner **Resend link** | Sends a new verification email. |
| **Continue** / **Go to the app** | Sends you to `/app`. |

**Note:** The link works only once and is valid for 24 hours. You need a 1 minute gap between resends ("We just sent a link. Please wait a minute before asking for another.").

**Common problems:**
- **Link not valid** ("This verification link is invalid or has expired. Sign in and send yourself a new one.") → Log in, then press **Resend link** on the banner.
- Opening the link shows "This verification link is missing its token." → the full link was not copied; open it again from the email.

---

## Login

**What it is:** Sign in with email and password.
**Where to find it:** `/login`.
**Who can use it:** All team users (Owner, Admin, Manager, Analyst, Client). The agency's clients have a separate **client portal** login (`/portal/login`); it is covered in the portal section of the Part.
**How to use it:**
1. Open `/login` → fill in **Work email** and **Password** → **Sign in**.
2. If you are already logged in, the form is skipped and the app opens straight away.
3. If you came from a link (such as an invite), the same page opens after login (`?next=`). Only same-site links are allowed.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Work email** | Your email. |
| **Password** + eye icon | Password. Use the icon to show/hide it. |
| **Forgot password?** | Takes you to the reset page. |
| **Sign in** | Login. |
| **Create an account** | Sign up page. |
| Red alert "Your session ended. Please sign in again." | The session has ended; log in again. |

**Common problems:**
- "Incorrect email or password." → One of the two is wrong. The app does not say whether the email exists (security).
- Logged out again and again → if you see "Your session ended", just sign in again.

---

## Forgot password / Reset password

**What it is:** Change a forgotten password with an email link.
**Where to find it:** `/forgot-password` and the link in the email, `/reset-password?token=...`.
**Who can use it:** Anyone who has an account.
**How to use it:**
1. Press **Forgot password?** on the login page.
2. Fill in **Work email** → **Send reset link**.
3. The "Check your email" screen appears. (The same message appears whether the email exists or not.)
4. Press **Reset password** in the email (the link works for **1 hour**).
5. Fill in **New password** and **Confirm password** → **Update password**.
6. "Password updated" appears. Press **Sign in**.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Back to sign in** | Back to login. |
| **Send reset link** | Sends the reset email. |
| **New password** / **Confirm password** | The new password (8+, letter + number). Both must be the same ("Passwords don't match"). |
| **Update password** | Changes the password. Disabled if there is no token. |
| **Request a new link** | If the link is bad, sends you to forgot-password. |

**Note:** As soon as you change the password, you are **signed out of every device**. All old reset links also stop working.

**Common problems:**
- "This reset link is invalid or has expired. Please request a new one." → The link is more than 1 hour old or was already used. Ask for a new one.
- The email did not arrive → check the Spam folder; the same message shows even if the email is wrong.

---

## Set password (when an admin created the account)

**What it is:** When a platform admin creates an account for you, you get a "set password" link.
**Where to find it:** `/set-password?token=...` (from the email).
**Who can use it:** People whose account was created by an admin.
**How to use it:** Open the link → **New password** + **Confirm password** → **Set password** → "You're all set" → **Sign in**.
**Note:** This page is like the reset page (same token system). Setting the password also verifies the email.
**Common problems:** "This link is missing its token." → Open the full link, or ask the platform admin for a new link.

---

## Join a team from an invite link

**What it is:** The Owner/Admin invites you by email; you join the organization from the link.
**Where to find it:** `/invite/<token>` (the link in the email).
**Who can use it:** The person the invite was sent to. An invite expires in **7 days**.
**How to use it:**
1. Open the link in the email. The heading is "Join <organization>", and it shows who invited you and with which role.
2. **If you are a new user:** fill in **Full name** and **Create a password** → **Create account & join**. The email field is fixed (you cannot change it). The email is verified automatically.
3. **If you already have an account:** first log in with the same email, then press **Accept invitation**. If you are logged in with a different email you get "Sign in as <email> to accept this invitation."
4. After you join, `/app` opens.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Email** (disabled) | The email the invite was sent to. |
| **Full name** | Name for the new account. |
| **Create a password** | The new password. |
| **Create account & join** | Creates the account + joins you. |
| **Accept invitation** | Join with an existing account. |
| **Sign in** (in an error) | Sends you to login and brings you back to the invite. |
| **Go to sign in** | On an invalid invite. |

**Common problems:**
- "This invitation isn't valid" → It expired or was already used. Ask the admin for a new invite (Settings → Team → **Resend**).
- You see nothing after the invite ("No workspace access yet") → No workspace has been assigned to you. Ask the admin for **Workspace access**.

---

## Organization vs Workspace, and switching

**What it is:**
- **Organization** = your company/agency. Billing, team, integrations and branding belong to it.
- **Workspace** = one brand or one client. Each workspace has its own ad accounts, campaigns, dashboards and access list.
- One user can be a member of more than one organization.

**Where to find it:** The workspace name at the very top of the sidebar (organization name below it). Click it. URL: `/w/<workspace>/...`.
**Who can use it:** Everyone. But you only see the workspaces you have access to (all for Owner/Admin, assigned ones for others).
**How to use it:**
1. Click the workspace button in the sidebar.
2. The list shows each organization name with its workspaces below it. Press the one you want → that workspace's **Overview** opens. The current one is marked with a tick (✓).
3. If there are workspaces from another organization too, they show under a separate heading; you switch org from there.
4. New workspace: **New workspace** at the bottom of the list (only for those with `workspaces:manage`: Owner/Admin).

**What is on the screen:**

| Button / field | What it does |
|---|---|
| Workspace switcher (sidebar top) | Opens the list to change workspace/org. |
| **New workspace** | Opens the new workspace dialog in Settings → Workspaces. If the plan limit is full, it shows "Plan limit reached. View plans" and takes you to **Plan & billing**. |
| `Ctrl/Cmd + K` → **Switch workspace** | You can also switch from search (when there are 2 or more workspaces). |

**Note:**
- The app remembers your last workspace; after login, `/app` opens it.
- Notifications (bell) belong to the **organization**, not the workspace.
- If someone has no organization at all, `/app` shows "You're not part of an organization": fill in **Organization name** → **Create organization** (or ask someone for an invite). If there is an organization but no workspace, "No workspace access yet" shows.
- If a workspace is not found you see "Workspace not found" ("It may have been archived, or you no longer have access to it.") and a **Go to my workspace** button.

**Common problems:**
- The workspace does not show in the switcher → You have not been given access to it (Settings → Team → **Workspace access…**) or it was archived.
- **New workspace** disabled/limit → The plan's workspace limit is full (Starter: 1, Growth: 5, Agency: unlimited).

---

## Roles and who can do what

**What it is:** 5 roles: **Owner**, **Admin**, **Manager**, **Analyst**, **Client**. A role applies to the organization. Owner and Admin see **all workspaces**; others see only **assigned workspaces**.

Short description of each role (as written in the app):
- **Owner:** Full access including billing and deleting the organization.
- **Admin:** Manage team, integrations, workspaces and all campaigns.
- **Manager:** Create and edit campaigns in assigned workspaces.
- **Analyst:** View data and build reports. Cannot change campaigns.
- **Client:** Read-only access to assigned workspaces.

**Permission table** (✓ = can do it). Source: `packages/shared/src/roles.ts`.

| Task (permission) | Owner | Admin | Manager | Analyst | Client |
|---|:-:|:-:|:-:|:-:|:-:|
| View data (`data:view`) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create/edit campaigns, AI Campaign Agent, Ad formats, Time log (`campaigns:edit`) | ✓ | ✓ | ✓ | - | - |
| Set status/notes on leads (`leads:manage`) | ✓ | ✓ | ✓ | - | - |
| Download leads CSV (`leads:export`) | ✓ | ✓ | ✓ | - | - |
| Tasks board (`tasks:manage`) | ✓ | ✓ | ✓ | ✓ | - |
| Send approvals to the client (`approvals:send`) | ✓ | ✓ | ✓ | - | - |
| Launch without client approval (`approvals:override`) | ✓ | ✓ | - | - | - |
| Client health, feedback, decks (`client_health:view`) | ✓ | ✓ | ✓ | - | - |
| Create/edit dashboards (`dashboards:edit`) | ✓ | ✓ | ✓ | ✓ | - |
| Share dashboards outside (public link, embed, email) (`dashboards:share`) | ✓ | ✓ | ✓ | - | - |
| Create/edit/archive workspaces, Client onboarding, Playbooks (`workspaces:manage`) | ✓ | ✓ | - | - | - |
| Connect integrations (`integrations:manage`) | ✓ | ✓ | - | - | - |
| Invite team/change roles (`members:manage`) | ✓ | ✓ | - | - | - |
| Org name, Branding, Client portal, Slack & webhooks, Developer API (`org:update`) | ✓ | ✓ | - | - | - |
| Activity log (`audit:view`) | ✓ | ✓ | - | - | - |
| Client billing: invoices, fees, payments, profit (`client_billing:manage`) | ✓ | ✓ | - | - | - |
| Plan & billing, buy AI tokens (`billing:manage`) | ✓ | - | - | - | - |
| Organization delete, ownership transfer (`org:delete`) | ✓ | - | - | - | - |

**Team rules (enforced in the app):**
- Nobody can change or remove the Owner's role.
- Only the Owner can change an Admin's role/access. An Admin can only manage Manager/Analyst/Client.
- You cannot change your own role ("You can't change your own role.").
- You cannot make a Client the Owner; first make them Admin.
- The Owner cannot leave the organization ("Owners can't leave. Make someone else the owner on the Team page first.").

**Common problems:**
- A menu does not show in the sidebar → Your role does not have its permission. The menu is hidden for that role.
- A Manager cannot see Plan & billing → By design, Owner only.

---

## App shell: sidebar, breadcrumb, header

**What it is:** The common frame of every workspace page: left sidebar, header on top (breadcrumb, search, Ask AI, bell), page below.
**Where to find it:** Every `/w/<workspace>/...` page.
**Who can use it:** Everyone; menu items show according to role/permission.

**Sidebar groups and items** (the permission needed is in brackets):

| Group | Items |
|---|---|
| **Analyze** | **Overview**, **Site analytics** (data:view), **Dashboards** (data:view), **Reports**, **LTV & true ROAS** (data:view), **Creative insights** (data:view), **Offline sales** (data:view), **Alerts** |
| **Manage** | **Campaigns**, **AI Campaign Agent** (campaigns:edit), **Ad formats** (campaigns:edit), **Leads**, **Landing pages** (data:view), **Links & QR codes** (data:view), **Conversions**, **Creatives**, **Spend & billing**, **Automations**, **Client onboarding** (workspaces:manage) |
| **Client work** | **Tasks** (tasks:manage), **Client approvals** (tasks:manage), **Client billing** (client_billing:manage), **Time log** (campaigns:edit), **Client health** (client_health:view), **What we changed** (tasks:manage), **Meeting decks** (client_health:view), **Media plan** (data:view), **Playbooks** (workspaces:manage), **Team workload** (tasks:manage) |
| **Setup** | **Integrations**, **Activity log** (only audit:view: Owner/Admin) |
| **Platform** | **Platform admin** (only platform super admin) |
| At the very bottom | **Settings** |

**Sidebar footer:**
- **Free trial** card (only on the TRIAL plan, when the sidebar is open): "N days left" and **View plans**.
- **User menu** (your name/email): **Profile** (Settings → Your profile), **Platform admin** (super admin only), **Appearance** → **Light** / **Dark** / **System**, **Sign out**.

**Header (top):**

| Part | What it does |
|---|---|
| Sidebar toggle (hamburger) | Opens/closes the sidebar (a drawer on a phone). |
| Breadcrumb | `Organization / Workspace / Page` (in Settings also `Settings / <tab>`). Clicking the page name opens the main page of that section. It becomes shorter on a phone. |
| **Search…** (`Ctrl K` / `⌘K`) | Command menu (below). |
| **Ask AI** (sparkles) | AI copilot panel (see the Ask AI section below). Only the icon on a small screen. |
| Bell | Notifications (below). |
| Floating Ashniva bubble (bottom right) | A small chat of the AI Campaign Agent. Only for those with `campaigns:edit`, and it hides on the agent page. |

**Banners at the top:**
- **Verify your email address.** + **Resend link** (until the email is verified).
- A yellow banner when the organization is **locked**: "Your free trial has ended." / "Choose a plan to use this workspace." / "Your subscription is inactive." + "Your data is safe and read-only until you choose a plan." The Owner gets **View plans →**. (This banner does not show on the Plan & billing page.)

**Note:** In a locked organization you can see data but you cannot make changes (writes).

### Search (Command menu) `Ctrl K` / `⌘K`
1. Press `Ctrl K` (`⌘K` on Mac), or the **Search…** button in the header.
2. Type, choose with the arrow keys, press **Enter**. Press `Ctrl K` again to close.
3. Groups: **Pages** (Overview, Reports, Campaigns, Ad formats [campaigns:edit], Leads, Spend & billing, Automations, Integrations, Activity log [audit:view], Team members, Settings, Platform admin [super admin]); **Dashboards** (if the plan has dashboards: **New dashboard**, **Open dashboard…**, and the list of dashboards); **Campaigns** (the first 50 campaigns); **Switch workspace** (with 2+ workspaces); **Preferences** → **Switch to light/dark mode**.
4. If nothing matches, "No results found."

### Date range picker
**Where to find it:** At the top right of Overview and several other pages (Reports, Campaigns, Site analytics and so on), a button with a calendar icon (such as "Last 30 days · 20 Nov – 18 Dec 2026").
**How to use it:**
1. Press the button.
2. **Preset from the left list:** **Today**, **Last 7 days**, **Last 14 days**, **Last 30 days**, **Last 90 days**, **Month to date**, **Last month**.
3. **Or custom:** press the start day on the calendar first, then the end day. Below it shows "pick an end date, or apply this day". Press **Apply**. (For a one day range, press that day once and press **Apply**.)
4. Dates after today are disabled.
**Note:** Your choice is **remembered in the browser** (each browser has its own). Another device will show the default.

### Notifications bell
**How to use it:**
1. Press the bell. The red number = unread (above 9 it shows "9+").
2. Click a notification → it is marked read and its link opens.
3. **Mark all read** marks all as read (shows only when there are unread ones).
4. At the bottom, **See all alerts for this workspace** → Alerts page.
**Note:** When empty it shows "You're all caught up". Notifications are for the whole organization. Which alerts come by email is set in **Settings → Notifications**.

### Install on a phone (PWA)
**What it is:** You can install the app on a phone/computer like an app (name "Ashniva Ads", it opens from `/app`).
**How to use it:** There is **no** separate "Install" button in the app; you use the browser's own option:
1. **Android Chrome:** menu (⋮) → **Install app** / **Add to Home screen**.
2. **iPhone/iPad Safari:** Share → **Add to Home Screen**.
3. **Desktop Chrome/Edge:** the install icon in the address bar.
**Note:**
- The installable/offline page works only in a **production** build.
- When offline, pages do not open; only an offline page shows (data is never cached).
- On iPhone, push notifications work only when the app is opened from the Home Screen.
**Common problems:** The install option does not show → the site must be on HTTPS and the browser up to date; on iPhone only from Safari.

---

## Overview

**What it is:** A one page summary of all connected ad accounts of the workspace: spend, ROAS, conversions, chart, by platform and top campaigns.
**Where to find it:** Analyze → **Overview** (`/w/<workspace>/overview`). The default page after login.
**Who can use it:** All roles.
**How to use it:**
1. Open **Overview**. Choose the **date range** at the top right.
2. If no ad account is connected, the **Get started** screen shows (see below).
3. If connected, from top to bottom: **What to do today**, **Finish setting up**, 8 KPI cards, **Profit after ads**, **Performance** chart, **Spend by platform** + **Top campaigns**, **AI insights**.

**What is on the screen:**

| Part | What it does |
|---|---|
| **Synced <time> ago** (green dot) | Time of the last sync. |
| **N integration(s) need(s) attention** (yellow) | The login/sync of a platform is broken. Click → **Integrations**. |
| **Date range** | The period of the whole page (see above). |
| **What to do today** | The most important tasks, urgent ones first. Types: delivery issue, spend with no conversions, campaigns that are burning money, connection issue, suggestions. **Pause** (only `campaigns:edit`) pauses the campaign at once ("Campaign paused"); **Open** takes you to the page of that item. If all is fine, "N campaigns are running and none is losing money, stuck or rejected." If there is nothing, the card is hidden. |
| **Finish setting up** (x of y done) | Checklist: **Connect an ad platform**, **Get your first campaign in** (**Create a campaign**), **Set up an automation rule** (**Browse rules**), **Send alerts to Slack or a webhook** (**Add a channel**, only org:update). It is hidden with X (**Hide this checklist**) (remembered in the browser). It goes away by itself when everything is done. |
| 8 KPI cards | **spend**, **conversionValue** (revenue), **roas**, **conversions**, **cpa**, **ctr**, **cpc**, **impressions**; comparison with the previous period and a small chart. Hover over each card to see its meaning. |
| **Profit after ads** | If a margin is set, profit and break-even ROAS. If no margin is set, "See real profit, not just ROAS" + **Add margin** (only workspaces:manage; takes you to Settings → General). If revenue is not tracked, "No revenue was tracked in this period...". |
| **Performance** | Daily chart. Views: **Spend & revenue**, **Conversions**, **Clicks**, **Cost / conv.** |
| **Spend by platform** | A list of Platform | Spend | ROAS; if there are more, **+ N more platforms** / **Show fewer**. |
| **Top campaigns** | Top 6 by spend: Campaign, Status, Spend, ROAS. Click to open the campaign. |
| **AI insights** | **Analyse performance** (AI analysis of the last 30 days; uses AI tokens) / **Refresh**. If there are no tokens, **Buy AI tokens**. Only `campaigns:edit` and when AI is available. Below it: "AI-generated... Double-check before making large budget changes." |

**Get started screen (when there is no ad account):** "Let's bring your ads into one place" and steps:
1. **Choose a plan** / **View plans** (only when the org is locked).
2. **Connect an ad platform** → **Connect platform** / **See platforms** (integrations:manage).
3. **Invite your team** → **Invite people** (members:manage).
4. **Explore with sample data** → **Load sample data** (integrations:manage): "Sample data is loading", the dashboard fills in a few seconds.

**Note:**
- The numbers are based on each platform's own conversion tracking, so they can differ a little from the platform's Ads Manager.
- If there are multiple currencies, a note (FX note) shows.
- Hidden/unsupported platforms do not appear in the list.

**Common problems:**
- All zero → The sync has not happened yet, or the date range is wrong. Check the status in **Integrations**.
- **AI insights** does not show → AI is off, or you do not have `campaigns:edit`.
- The **Profit** card says "Add margin" → fill in **Settings → General → Profit margin**.

---

## Settings (all tabs)

**Where to find it:** **Settings** at the bottom of the sidebar (`/w/<workspace>/settings`). **General** opens directly. Tabs are in the left menu (on a phone, a scrolling strip at the top).

**Who sees which tab:**

| Tab | Who sees it | What else is needed |
|---|---|---|
| **General** | Everyone | Editing needs separate permissions (below) |
| **Workspaces** | Everyone | Create/edit/archive: workspaces:manage |
| **Team** | Everyone except Client | Invite/manage: members:manage |
| **Branding** | org:update (Owner, Admin) | Plan: white-label (Agency; also in Trial) |
| **Client portal** | org:update | Plan: white-label |
| **Client updates** | campaigns:edit (Owner, Admin, Manager) | Plan: scheduled reports (Growth+) |
| **Slack & webhooks** | org:update | - |
| **Developer API** | org:update | Plan: public API (Agency; also in Trial) |
| **Plan & billing** | billing:manage (Owner only) | - |
| **AI tokens** | Everyone except Client | Buying: Owner only |
| **Your profile** | Everyone | - |
| **Notifications** | Everyone | - |

If you reach a page directly by URL but do not have permission, a "NoAccess" message shows. If the plan does not have the feature, an **upgrade card** shows.

### Settings → General

**What it is:** Organization name, reporting settings of the current workspace, profit margin, daily/weekly summary, unusual spend alerts, leaving/deleting the organization.
**Who can use it:** Everyone can view. Editing: organization name = org:update; workspace/margin/summary/alerts = workspaces:manage; delete = Owner.
**How to use it:**
1. **Organization** card: change **Organization name** → **Save** (Save is disabled until you change it). The name changes in all workspaces.
2. **This workspace** card: change **Workspace name**, **Reporting currency**, **Timezone** → **Save workspace**.
3. **Profit margin**: a number between 1 and 100 in **Margin (%)** (such as 40) → **Save**. Leaving it empty turns profit off.
4. The **Morning summaries** and **Unusual spend alerts** switches save as soon as you press them ("Saved").

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Organization name** | Name of the whole organization. |
| **Organization ID** + copy icon | Copy the ID to give to support. |
| **Save** | Saves the organization name. |
| **Workspace name** | Usually the name of the brand or client. |
| **Reporting currency** | Totals of this workspace show in this currency. |
| **Timezone** | Sets the daily cut-off and the time of summaries. |
| **Save workspace** | Saves the workspace settings. |
| **Margin (%)** | The part left after product cost. Hint: sells for ₹1,000, costs ₹600 → margin 40%. |
| **Daily summary** switch | Every morning at 9:00 (workspace time): yesterday's spend, conversions, ROAS, best campaign, and one worth a look. |
| **Weekly summary** switch | On Monday at 9:00, last week compared with the week before; on that day this comes instead of the daily one. |
| **Alert me about unusual spend** switch | Unusual alerts on/off for the campaigns/websites of this workspace. |
| **Spend jump** | **Sensitive** (1.5x), **Normal** (2x), **Relaxed** (3x) of the recent daily average. |
| **Spending without conversions** | Alert after "After N days in a row". |
| **Ownership** (for the Owner) | **Transfer ownership on the Team page** link. |
| **Leave <org>** (everyone except the Owner) | Confirm dialog: **Stay** / **Leave**. Access is removed at once. |
| **Delete organization** (Owner only) | Type the organization name in the dialog → **Delete organization**. All workspaces, data and the subscription are removed; it cannot be brought back. |

**Note:**
- Morning summaries go to Owner/Admin/Manager by email + Slack/webhook. No summary is sent for a day/week with no spend. Each person can turn off their email in **Notifications**.
- You can also mute unusual alerts for one campaign from its page or from the alert.
- If you leave the page with unsaved changes, the browser warns you.

**Common problems:**
- Fields are grey/disabled → You do not have permission for that card.
- The delete button is disabled → You must type the name exactly as shown.
- **Billing** does not cancel on delete → "online billing is offline. Contact support".

### Settings → Workspaces

**What it is:** List of all workspaces of the organization; create, edit, archive, restore.
**Who can use it:** Everyone sees the list; all other actions need workspaces:manage (Owner, Admin).
**How to use it:**
1. Press **New workspace** → **Workspace name**, **Reporting currency**, **Timezone** → **Create workspace**. The toast has **Open**.
2. On a row, **⋯ (Workspace actions)** → **Edit** (name/currency/timezone → **Save changes**) or **Archive**.
3. **Archive:** the dialog says that ad accounts become unassigned, rules pause, scheduled reports stop, shared report links stop; campaign history is kept. Press **Archive**.
4. Archived ones show below under **Archived workspaces** → **Restore**. After restore, rules stay paused and report schedules stay off; assign the ad accounts again.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| Workspace name (link) | The Overview of that workspace. |
| **Current** badge | You are in this one now. |
| Row detail | "N ad accounts · currency · created <date>". |
| **Upgrade plan** | When the limit is full and you are the Owner. |
| **New workspace** | Disabled when the limit is full (the tooltip shows the plan limit). |
| **Archive** | Disabled "(your only workspace)" if it is the last one left. |

**Note:** Plan limit: Starter 1, Growth 5, Agency unlimited, Trial 5. An archived workspace is counted in the plan limit again when you restore it.
**Common problems:** "You need at least one workspace." → The last workspace cannot be archived. **New workspace** disabled → upgrade the plan (Owner).

### Settings → Team

**What it is:** Members, pending invites, roles and workspace access.
**Who can use it:** Everyone except Client can see the list. Invite/role/remove: members:manage (Owner, Admin). Admin can only manage Manager/Analyst/Client; Owner can manage everyone (except the Owner).
**How to use it:**
1. Press **Invite** → **Email**, **Role**, and (for roles other than Owner/Admin) the **Workspace access** checklist → **Send invitation**. A link goes by email (valid for 7 days).
2. From a member's **⋯ (Manage <name>)**, change the role, **Workspace access…**, **Make owner…**, or **Remove from organization**.
3. When you set someone as Manager/Analyst/Client, you must choose at least one workspace (dialog: **Change role** / **Save access**).
4. In **Pending invitations**, **Resend** or **Revoke**.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Invite** | Invite dialog. |
| **Email** / **Role** / **Workspace access** | Invite details. The Role dropdown has no Owner. You do not have to choose workspaces for the Admin role (they see all). |
| **Send invitation** | Sends the invite email ("Invitation sent to ..."). |
| Role badge | Owner (crown), Admin, Manager, Analyst, Client. |
| **Role** (inside the menu) | Radio list: 4 roles other than Owner, each with a description. |
| **Workspace access…** | Change the list of workspaces for scoped roles. |
| **Make owner…** (Owner only, for anyone except a Client) | Ownership transfer; you become Admin; you cannot undo it yourself. |
| **Remove from organization** | Removes access at once; you can invite them again later. |
| **Resend** / **Revoke** | Send the invite again / turn off the link. |
| **Roles at a glance** | Short description of all five roles. |

**Note:**
- No invite is sent until your **email is verified**: "Verify your email address first...".
- The plan has a member limit (Starter 2, Growth 10, Agency unlimited). Pending invites are counted too.
- Inviting the same email again replaces the old pending invite.
- For an email that is already a member: "<email> is already a member of this organization."
- Users with the Client role are also invited from here for the agency's **client portal** (Settings → Client portal).

**Common problems:**
- The invite email did not arrive → check Spam; press **Resend**.
- "Choose at least one workspace." → Required for Manager/Analyst/Client.
- The role dropdown does not open → You are looking at your own row, or the target is Owner/Admin (and you are Admin).

### Settings → Branding

**What it is:** The agency's logo, name, colour and footer that show on PDF reports, scheduled report emails and shared report links (white-label).
**Who can use it:** org:update (Owner/Admin). The plan needs **White-label branding** (Agency or Trial); otherwise an upgrade card shows.
**How to use it:**
1. **Upload logo** (or **Replace**) → PNG/JPG, under 2 MB. A wide logo with a transparent background is best.
2. Fill in **Display name**, **Brand colour** (color box or a hex such as `#3b5bdb`), **Report footer**.
3. **Save branding**. The **Preview** below shows the top part of the PDF.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Upload logo** / **Replace** | Upload the logo (PNG or JPG, <2 MB). |
| **Remove** | Removes the logo. |
| **Display name** | The name shows when there is no logo, and as the email sender name. Empty = organization name (max 80). |
| **Brand colour** | Hex colour. If wrong, "Use a hex colour like #3b5bdb" and **Save branding** is disabled. |
| **Report footer** | Contact or confidentiality note (max 200). Empty = "Prepared by <name>". |
| **Save branding** | Save ("Applied to new reports, emails and shared links."). |

**Note:** It applies to new reports/emails/links, not to reports already made.
**Common problems:** "Logos must be PNG or JPG." / "That logo is over 2 MB." → Make a smaller PNG/JPG.

### Settings → Client portal

**What it is:** The agency's own branded portal, on its own domain, where clients see only the numbers you choose.
**Who can use it:** org:update + white-label plan.
**How to use it:**
1. In the **Client portal** card, turn on the **Portal is on** switch.
2. Fill in **App name**, **Email sender name**, **Support email**, **Support link**, **Accent colour**, and **Icon** (square PNG/JPG, 512x512, up to 512 KB). **Save portal settings**.
3. Login methods: **Sign in with password** and/or **Sign in with an emailed link** (checkboxes).
4. In **Custom domains**, enter a subdomain such as `reports.youragency.com` → **Add domain**. Put the DNS records shown (**TXT name**, **TXT value**, **CNAME**) into your DNS provider → **Check DNS**. Once verified you get a **Verified** badge. Max 5 domains.
5. **What each client sees:** turn on the workspace switch, then tick the cards you want to show.
6. **Who can sign in:** list of clients; send them an email with **Send sign-in link**.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Portal is on** | When off, the domain shows "This portal isn't available". |
| **App name** / **Email sender name** | Name in the tab title, installed app and emails. Empty = brand name. |
| **Support email** / **Support link** | Shown to the client for help. |
| **Accent colour** | An optional second colour (hex). |
| **Icon (favicon and installed app)** | **Upload** / **Replace**. |
| **Sign in with password** / **Sign in with an emailed link** | How clients log in. |
| **Hide "Powered by Ashniva Ads"** | Only on the Agency plan (otherwise an "Agency plan" badge, disabled). |
| **Add domain** | A new custom domain. |
| **Check DNS** | DNS check; a red error if it fails. |
| Trash icon | Removes the domain. |
| Workspace switch | Shows that workspace in the portal. |
| Cards (tick) | **Ad spend**, **Leads**, **Cost per lead**, **Lead ROI**, **Website summary**, **Website reports**, **Lead feedback** (default when a new workspace is added: spend, leads, cost per lead, lead ROI, website summary). |
| **Send sign-in link** | A login link to the client. It works only when one domain is verified, the portal is on and "emailed link" is allowed. |

**Note:**
- A client sees only the workspaces where they are assigned with the **Client** role (Settings → Team).
- The HTTPS/server setup is separate (even after the domain is verified, work is needed on the server side).
- On the **Lead feedback** card the client marks leads good/bad and comments; name/contact stay hidden.
**Common problems:** **Check DNS** fails → both TXT and CNAME must be set; DNS takes time to spread. **Send sign-in link** disabled → check the three conditions above.

### Settings → Client updates

**What it is:** A short weekly/fortnightly/monthly update to the client (email + WhatsApp) written from real numbers; milestone alerts; monthly goals; history.
**Who can use it:** campaigns:edit. The schedule feature needs **scheduled reports** in the plan (Growth/Agency/Trial); otherwise an upgrade card, but the **Monthly goals** tab still shows.
**How to use it:**
1. **Client updates** card: turn on **Send updates on a schedule**.
2. **Contacts** (max 10): **Name**, **Email**, **WhatsApp** (such as +91 98765 43210); each contact needs an email or WhatsApp. The suggest button fills in emails already known.
3. **Channels:** **Email** and/or **WhatsApp**. With Email you can choose **Attach a PDF report (optional)**.
4. For WhatsApp: **Send from** (number), **Template name**, **Template language**. Below, "The template to create in WhatsApp Manager" opens (create a Utility category template in Meta).
5. **Schedule and language:** **Weekly** / **Every 2 weeks** / **Monthly**; day (**Day** or **Day of the month**), **Time** (15 minute steps), **Language** (English, Hindi).
6. **Before it goes out:** **Review first** (you edit and send) or **Send automatically**.
7. **Milestone alerts:** **Campaign went live**, **80% of the monthly budget spent**, **Goal reached**, **Big sale or lead spike**. They go at once (no review), once per event, max 3 a day, 2 hours apart, between 9 in the morning and 9 at night.
8. Press **Save client updates**.
9. **Preview and test:** **Preview** (see the update from the saved settings), **Send a test to me** (email to you; for WhatsApp **Test WhatsApp number (optional)**), **Write one now for review**.
10. **Waiting for your review** card (when an update is ready): edit **Email subject**, **Update** (3 paragraphs; separated by a blank line) → **Send to client** (min 10 characters) or **Discard**.
11. **Monthly goals:** **Leads**, **Cost per lead**, **ROAS**, **Revenue**, **Spend budget** → **Save goals**. Empty = skip. Progress shows in the client update and the portal.
12. **History:** status of each update/alert/test: **Sent**, **Partly sent**, **Failed**, **Discarded**, **Sending**. WhatsApp ticks: Sent, Delivered, Read, Failed.

**Note:**
- The app works out the numbers; AI only writes the words. If the AI invents a number, it is caught and a plain template is used. Uses AI tokens (~2,500 per update).
- Every update carries one link (portal, shared report or website share link). If there is no link, a WhatsApp update cannot be sent.
- For WhatsApp you have to add the number in **Leads → Routing → WhatsApp Business numbers**.
- A goal carries forward from last month ("Carried over from ...").
**Common problems:** "No WhatsApp number is connected." → Add a number first. An update is not going → see the error in **History** (wrong email/number?).

### Settings → Slack & webhooks

**What it is:** Sends alerts (automation rules, unusual spend, sync failure, budgets, billing) to Slack, WhatsApp or your own server, along with the bell.
**Who can use it:** org:update.
**How to use it:**
1. Press **Add channel**.
2. Choose the type: **Slack**, **Webhook**, or **WhatsApp**.
3. **Slack:** if the Slack app is set up on the server, press **Add to Slack** (choose the workspace/channel on Slack's page). Or paste a Slack incoming webhook URL.
4. **Webhook:** enter your URL. We POST JSON and sign it. The first time, the **signing secret** shows (`X-Ashniva-Signature`, sha256 of timestamp.body); it shows **only once**, copy it and press **Done**.
5. **WhatsApp:** **Phone number ID**, **Access token** (encrypted store, not shown again), **Send alerts to** (max 5 numbers, with country code), **Template name** (one variable in the body, such as "Ashniva alert: {{1}}"), **Language**.
6. **Name** (min 2 letters, such as #ads-alerts).
7. **Which workspaces:** "All workspaces and organization-wide alerts" or only some workspaces. **Which alerts:** "All alerts" or chosen groups.
8. Press **Add channel**. "Channel added. Send a test to check it."

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Edit** | Change name/scope/alerts (the URL does not change; to change the URL, remove it and add a new one). |
| **Send test** | Sends a test alert ("Test alert sent"). |
| Switch | Channel on/off. |
| **Remove** | Removes the channel (does not ask to confirm). |
| Badges | **Slack** / **Webhook** / **WhatsApp**, and **Signed**. |
| Row line | A short part of the URL · scope · "last sent ..." or "nothing sent yet" · last error (red). |

**Alert groups you can choose:** **Automation rules**, **Unusual spend or tracking**, **Sync and connections**, **Spend and billing**, **Ads rejected or not delivering**, **Daily and weekly summaries**, **Conversions API**, **Account**, **Website problems**, **Client feedback on leads**, **Weekly website summary***, **Speed to lead***, **Tired ads (creative fatigue)**, **Client approvals, requests and tasks***. (* = go only to channels that ticked them.)

**Note:** If there are several workspaces with "All workspaces" or "All alerts", a yellow warning says that campaign names and spend of all workspaces will go to this channel. For a client-facing channel, choose only that client's workspace.
**Common problems:** Add button disabled → the URL/WhatsApp details are incomplete, or not even one workspace is chosen. Test fails → the URL is wrong or the server is down; the red line on the row shows the reason.

### Settings → Developer API

**What it is:** API keys for your own tools (Looker Studio, Power BI, scripts) to read data. These are not for connecting Meta/Google (that is done from **Integrations**).
**Who can use it:** org:update, and **Public API** in the plan (Agency or Trial); otherwise an upgrade card.
**How to use it:**
1. Press **New key**.
2. Enter **Name** (min 2 letters), such as "Looker Studio" → **Create key**.
3. The full key shows **only once**. Copy it with the copy icon and keep it somewhere safe → **Done**.
4. The **API reference** link opens the docs (`/docs/api`).
5. To remove a key, use **Revoke** on its row.

**What is on the screen:** Each key row has name, prefix (`xxxx…`), "created <time> by <name>", "last used ..." or "never used". Keys can see **read-only** data of all workspaces of the whole organization.
**Note:** A lost key is not shown again; Revoke it and make a new one. Revoke does not ask to confirm.
**Common problems:** The tab does not show → you must be Owner/Admin.

### Settings → Plan & billing

**What it is:** Your organization's plan, usage, and changing the plan (Razorpay). This is the product's own plan; invoicing your own clients is the **Client billing** page (below).
**Who can use it:** Owner only.
**How to use it:**
1. The top card: plan name + status badge (**Locked**/**Trial**/**Active**/**Payment due**/**Cancelled**/**Expired**) and renew/trial date.
2. Below, 3 meters: **Workspaces**, **Connected ad accounts**, **Team members (incl. invites)** (used / limit).
3. Plan cards: **Starter** (₹2,999/month), **Growth** (₹7,999/month, "Popular"), **Agency** (₹19,999/month), each + 18% GST (can change from the platform's setting). Press **Choose <plan>** → Razorpay payment window → after payment, "You're on the <plan> plan".
4. To stop the subscription: **Cancel subscription** → confirm. Access stays until the end of the billing period, then data is read-only.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Choose <plan>** / **Switch plan** | Opens checkout (when online checkout is on). |
| **Your plan** | Your current plan (disabled). |
| **Talk to sales** / **Contact us to switch** | Opens an email draft (when checkout is off, or to change plan during an active subscription). |
| **Cancel subscription** | Owner only, and when there is an active Razorpay subscription. |
| Progress bar (trial) | "N of 14 days left". |

**Note:**
- Plan limits and features: **Starter**: 1 workspace, 3 ad accounts, 2 members, campaign builder, AI assistant (token packs). **Growth**: 5 workspaces, 15 ad accounts, 10 members, scheduled reports, automation rules, AI assistant, Meta Conversions API, dashboards (10 per workspace). **Agency**: unlimited, white-label, Public API, dashboards (50 per workspace), priority support. **Free trial**: all features, 5/15/10 limits.
- Payment methods/Razorpay keys belong to the platform; if you see "Online checkout isn't enabled on this server yet", the team applies the plan by invoice.
- A new sign up without a trial shows "No plan / Locked".
**Common problems:** "Couldn't load the payment window..." → Check the internet/ad-blocker. An Admin does not see this tab (Owner only).

### Settings → AI tokens

**What it is:** The organization's AI token balance (shared by all workspaces), buying token packs, how many tokens each task uses, **What Ask AI remembers**, and token history.
**Who can use it:** Everyone except Client can view. Only the Owner buys packs (others get "Only owners can buy"). Memory edit/delete: campaigns:edit.
**How to use it:**
1. 3 numbers at the top: **AI tokens left** ("About N ad fills"), **Used this month**, **Purchased**.
2. **Buy AI tokens:** packs: **Starter** 5 lakh tokens ₹499, **Growth** 20 lakh ₹1,499 (Most popular), **Scale** 1 crore ₹5,999 (+ GST). **Buy pack** → Razorpay. Tokens do not expire.
3. **What uses tokens:** the typical cost of each AI task (such as Ask AI question ~6,000, Workspace insights ~6,000, Fill an ad from a brief ~3,000, Client update ~2,500, Campaign agent build ~6,000).
4. **What Ask AI remembers:** see below.
5. **Token history:** the last 100 changes: **Free tokens**, **Token pack**, **AI usage**, **Adjustment**.

**What Ask AI remembers (memory card):**

| Button / label | What it does |
|---|---|
| Question + answer | A question Ask AI remembered and its answer. |
| Badge **Saved answer** | A written answer (free). |
| Badge **Fresh numbers** | The question is remembered, but numbers are read fresh each time (free). |
| Badge **Needs an answer** | The question was noted but there is no answer (AI was off). These sort to the top. |
| "Used N times" | How many times this answer was given. |
| Pencil (**Edit answer**) | Write/fix the answer → **Save** / **Cancel** (max 2,500 characters). |
| Trash (**Forget**) | Removes the memory ("Forgotten"). |
| "Nothing remembered yet" | Nothing learned yet. |

**Note:**
- This card shows only when the plan has the AI assistant.
- Memory is separate for each workspace. An answer is seen by people up to the role that taught it (Client < Analyst < Manager < Admin < Owner); what a higher role taught is not shown to a lower one.
- Questions that contain things like phone numbers or emails are not remembered.
- If you see "AI isn't switched on for this deployment yet", the AI key is not set on the platform; tokens are safe.
**Common problems:** When the balance is low, **Buy AI tokens** shows in place of the AI buttons. The balance does not change after buying a pack → refresh the page; if it still does not, talk to support with the Razorpay receipt.

### Settings → Your profile

**What it is:** Your name and password.
**Who can use it:** Everyone.
**How to use it:**
1. Change **Full name** → **Save**.
2. Password: **Current password** + **New password** (8+, letter + number) → **Change password**.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **Full name** | The name teammates see. |
| **Email** (disabled) | Your login; contact support to change it. |
| **Change password** | Changes the password; you are signed out of all other devices; pending reset links also stop working. |

**Common problems:** "Current password is incorrect." → Enter the old password correctly.

### Settings → Notifications

**What it is:** Which emails you get, and push notifications on your phone/computer.
**Who can use it:** Everyone. These settings apply to all your organizations.
**How to use it:**
1. **Email notifications:** each switch is one email type: **Automation rule alerts**, **Scheduled report copies**, **Low AI token balance**, **Sync failures**, **Spend and billing alerts**, **Unusual spend or tracking**, **Ads rejected or not delivering**, **Daily and weekly summaries**, **Client approvals, requests and tasks**. It saves as soon as you press the switch ("Email turned on/off").
2. **Low AI token balance** and **Sync failures** go only to Owner/Admin; other roles see "You don't currently receive these in this organization."
3. **Push notifications:** press **Turn on for this device** → browser permission **Allow**. Then turn on the switches for the alert types you want: **New lead**, **Lead assigned to you**, **Lead not followed up in time**, **Ads paused**, **Budget alerts**, **Unusual spend**, **Client approvals and tasks**.
4. **Send a test** sends a test push. **Turn off on this device** turns it off. In the **Your devices** list, remove a device with the bin icon.

**Note:** The alert always shows in the in-app bell even if email is off. On iPhone/iPad first do Share → **Add to Home Screen** and open the app from there, then push turns on. If there are no push keys on the server: "Push isn't set up on this server yet (VAPID keys are missing). Ask your administrator."
**Common problems:** Push does not turn on → browser notifications are blocked (allow them in the browser site settings) or the browser does not support it.

---

## /billing page: Client billing (the agency sends invoices to its client)

**What it is:** The agency makes GST-ready invoices for its **client**: fees, invoices, payments (which you record yourself), time and costs, profit. No money is collected or charged through Ashniva ("Payments go straight to your account; nothing is charged through Ashniva.").
**Where to find it:** Client work → **Client billing** (`/w/<workspace>/billing`). Each workspace counts as one client. The product's own plan is in **Settings → Plan & billing** (separate).
**Who can use it:** `client_billing:manage` (Owner, Admin). Others get "NoAccess".
**How to use it (first time):**
1. In the **Agency details** tab, fill in your legal name, GSTIN, address, state, invoice prefix, bank/UPI → **Save agency details**. Until this is complete, an invoice draft can be made but **not issued** (yellow strip).
2. In the **Setup & fees** tab, fill in the client's **Legal name**, GSTIN, address, state, **Billing emails**, payment terms → **Save billing details**.
3. In the same tab, the **Fees** card (shows after saving) → **Add fee**.
4. **Invoices** tab → **New invoice** → make a draft, edit it, **Issue invoice**.
5. When money comes in, open the invoice and **Record** it in **Payments**.

**The 3 totals at the top:** **Outstanding** (issued, not yet paid), **Overdue** (due date passed), **Received this financial year** (payments + TDS from 1 April).

**Tabs:** **Invoices**, **Setup & fees**, **Time & costs**, **Profit**, **All clients**, **Agency details**. The tab is remembered in the URL with `?tab=`.

### Tab: Invoices

| Button / field | What it does |
|---|---|
| **New invoice** (menu) | **Draft for <last month> from fees**, **Draft for <this month> from fees**, or **Blank invoice**. Disabled until the client's billing details are saved. |
| Table | **Number**, **Period**, **Issued**, **Due**, **Total**, **Balance**, **Status**. Clicking a row opens the invoice side panel. "auto" = a draft made automatically. |
| Status badges | **Draft**, **Issued**, **Partly paid**, **Paid**, **Overdue**, **Void**. |

**Inside a draft invoice:**

| Button / field | What it does |
|---|---|
| Lines table | **Description**, **SAC**, **Quantity**, **Rate**, **GST** (checkbox: "Charge GST on this line"), **Amount**, line remove icon. |
| **Add line** | A new custom line. |
| **Notes on the invoice** | Empty = the agency's default note. |
| **Save draft** | Saves the draft. |
| **Rebuild from fees** | Builds it again from the fees and latest spend (when the invoice has a period). |
| **Preview PDF** | View the PDF. |
| **Delete draft** | Delete the draft (browser confirm). |
| **Issue** card: **Invoice date**, **Email it to the client** switch, **Issue invoice** | Issuing gives the next number (by financial year, restarting from April) and the invoice is **locked**. Fix mistakes with a **credit note**. |

**Inside an issued invoice:** **Download PDF**, **Email to client**, **Share on WhatsApp**, **Copy message**; **Payments** (**Amount received**, **TDS deducted**, **Date**, **Mode** [UPI, Bank transfer (NEFT/RTGS/IMPS), Cheque, Cash, Card, Other], **Reference (UTR, cheque no.)**, **Record**); **Credit notes** (**Credit note** button: **Reason**, **Line**, **Amount before GST**); **Payment reminders by email** switch; **Void invoice** (only when there is no payment/credit note; asks for a reason).

### Tab: Setup & fees

**Client's billing details** form:

| Field | What it is |
|---|---|
| **Legal name**, **Address**, **Address line 2**, **City**, **State**, **PIN code**, **Country** | The client's address on the invoice. The state decides the GST. |
| **GSTIN (if registered)** | Error at once if the format is wrong. |
| **Tax** | **GST (India)**, **Export of services under LUT (no GST)**, **No GST (agency not registered)**. |
| **Invoice currency** | 3-letter code (INR, USD). |
| **Billing emails** | Invoices and reminders go here (separated by commas). |
| **Contact name**, **Contact phone** | Contact details. |
| **Payment terms (days)** | Default 15. |
| **Draft day of the month** | Last month's invoice is drafted on this day (1 to 28). |
| Switches: **Draft monthly**, **Payment reminders**, **Show invoices in the client portal** | Auto draft, reminder emails, showing invoices in the client portal. |
| **Save billing details** | Save. |

**Fees** card (**Add fee**; edit/remove icons): fee types: **Monthly retainer**, **% of ad spend** (with min/max), **Performance fee** (per **qualified lead** or **sale**), **One-time item**, **Ad spend pass-through**. Dialog fields: **Type**, **Line on the invoice**, amount/percent, **Starts/Ends (optional)** or **Bill on**, **SAC (optional)**, switches **Pro-rate a partial month (by days active)**, **Charge GST on it**, **On**. Changing a fee changes only new or rebuilt drafts; never an issued invoice.

### Tab: Time & costs
- **Time**: **Since** filter, **Who** (Me or someone in the team), **Date**, **Hours**, **What for (optional)**, log button; entries are removed with the remove icon. It is the same as Client work → **Time log**.
- **Other costs**: **Kind** (**Tools & software**, **Freelancer / outsourced**, **Platform / card / forex fees**, **Other**), **Description**, **Amount**, **Month** (or with the recurring switch, **From month** + **Until (optional)**), add button. A cost is removed with the remove icon.

### Tab: Profit
The profit from this client: **Fees invoiced** (without GST and pass-through spend), **Costs**, **Margin**, **Collected**; below, a **By month** table (Fees invoiced, Collected, Team time, Other costs, Margin, Margin %) and a **Period** dropdown.

### Tab: All clients
**Profit by client:** margin of all clients, best first. Columns: **Client**, **Fees invoiced**, **Collected**, **Team time**, **Other costs**, **Margin**, **Margin %**, **Outstanding**. When empty, "Nothing to compare yet".

### Tab: Agency details
**Your agency's billing details** (applies to all clients): **Legal name**, **GSTIN**, **PAN**, address, state, **Billing email**, **Phone**, **Invoice number prefix** (such as `INV/26-27/0001`), **Credit note prefix**, **SAC** (998361 = advertising services, GST 18%), **GST rate %**, **LUT number**, **Currency for costs and profit**, **Round invoice totals to the nearest rupee**, **UPI ID**, bank details (**Account name**, **Account number**, IFSC, bank name, branch, SWIFT; encrypted, the account number is not shown again; remove with **Remove**), **Default note on invoices**, **Terms**, **Email payment reminders** + **Reminder days** (-3 = 3 days before, 7 = 1 week late). **Save agency details**. Below, **Team hourly cost** (each member's cost per hour), used to work out profit; new rates apply only to later time.

**Note:**
- An issued invoice is never edited: only a credit note or void.
- Pass-through spend has no GST (as an agent), usually "Charge GST" is off.
- A "spam" lead is never counted in the performance fee.
**Common problems:** **New invoice** disabled → First save the billing details in **Setup & fees**. A yellow list instead of **Issue invoice** → complete **Agency details**. The email did not go ("Not emailed: ...") → enter the client's **Billing emails**.

---

## Ask AI (AI copilot)

**What it is:** A chat where you ask questions about the workspace's numbers in English or Hinglish. It only **reads** data; any change happens only after your approval. It also gives help with the app ("where is X").
**Where to find it:** The **Ask AI** (sparkles) button in the header opens a right panel. Title: **AI copilot**.
**Who can use it:** `data:view` (all roles). The plan needs **AI assistant** (it is in Starter, Growth, Agency and Trial) and the organization must not be locked. To approve suggested actions, you need `campaigns:edit` + **Automation rules** in the plan.
**How to use it:**
1. Press **Ask AI**.
2. Press an example from **Try asking**, or write your question in the box below (max 1,000 characters). **Enter** = send, **Shift+Enter** = new line.
3. The answer has text, **highlights** (small numbers), a chart and sometimes actions marked **Suggested — needs your approval**.
4. On an action, press **Create alert** or **Send for approval**. After approval it becomes "Waiting in Automations" or "Alert created" in **Automations**. People without permission see "A manager can approve this".
5. **New chat** starts a new chat. **History** has old chats (only yours, private); delete with the bin icon.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| **New chat** | A new chat (enabled when the chat has something in it). |
| **History** | List of old chats; click to open, **Delete chat** bin. "No earlier chats yet. They're private to you." |
| "N questions left today" | Your limit (below). |
| **Try asking** | Examples: "Why did Meta's CPL go up this week?", "Which campaigns brought the most qualified leads last 30 days?", "Which ads are getting tired (fatigued)?", "Where do people give up on my website's forms?", "Are my conversions reaching Meta and Google?" |
| **What it can read for you** | Chips: **Campaigns**, **Ad metrics**, **Lead counts**, **Recent leads** (leads:manage), **Lead ROI**, **Website analytics**, **Conversions status**, **Alerts**, **Tired ads**, **What works in creatives**, **Competitor ads**, **Why a KPI changed**. More or fewer depending on your role. |
| **Your question** box + **Send** | Send a question. |
| **Did you mean:** chips | Similar questions; click one to ask it. |
| "From memory" / "From app help" · "free, no AI tokens" | The answer came from memory or built-in help, no tokens used. |
| **Didn't help, ask AI** | Removes the remembered answer and asks the AI for a new one. |
| Bottom line | "New questions use AI tokens; remembered ones are free. Answers can be wrong — check before acting." When AI is off, "AI is off: you get remembered answers and app help only." |

**How memory and "learn" work:**
1. You ask a question. The app first checks **memory** and the built-in **app help**. If found, the answer is instant and **free** (no tokens).
2. If not found, **AI** writes the answer (uses tokens, ~6,000 per question). After answering, the app **learns** it:
   - If the answer was about numbers, only "which data to read" is remembered (not the numbers). Next time the numbers are read **fresh**, free.
   - If the answer needed no data, the written answer is remembered.
3. If AI is off or unavailable: first it gives a similar answer from the built-in help; if none is found it notes the question as **"Needs an answer"** ("I don't know this one yet... write its answer in Settings → AI tokens...").
4. You or a teammate can **edit** the answer in **Settings → AI tokens → What Ask AI remembers** (the written answer takes priority), or remove it with **Forget**. A wrongly learned answer is also removed with **Didn't help, ask AI** in the chat (everyone is allowed this, only for AI-learned answers).
5. Memory is **per workspace** and per role: what was learned for one client is not shown to another client.

**Note:**
- Limit: **60 questions per 24 hours** (per person, across all workspaces) and **12 in 10 minutes**. Beyond that, "That's a lot of questions in a few minutes. Wait a little and ask again."
- An AI answer can be wrong; check it yourself before a big budget change.
- Suggested actions: pause campaign, pause ad, shift budget, create alert. None happens without your approval.
- Chats are only yours; others in the organization do not see them.
**Common problems:**
- "The copilot isn't available right now." + **AI settings** → read the reason: "Your plan doesn't include the AI assistant.", "Your organization is read-only until a plan is active.", "Your organization is out of AI tokens." (buy tokens), or the 60 questions are used up.
- "AI isn't available on this deployment yet. Ask the platform administrator to add an AI key." → Get the Platform admin to add an AI key.
- No good answer → Write the campaign name / period in the question; or start a **New chat**.

---

## AI Campaign Agent (Ashniva)

**What it is:** AI that drafts a full campaign (campaign, ad sets, ads) on Meta and Google from your plain brief. Nothing goes live until you approve; everything is created **paused**.
**Where to find it:** Manage → **AI Campaign Agent** (`/w/<workspace>/agent`). A small chat on every page from the floating **Ashniva** bubble at the bottom right (the bubble hides on the agent page).
**Who can use it:** `campaigns:edit` (Owner, Admin, Manager). Only they see the menu and bubble. The plan needs **AI assistant** (for build/rewrite) and **Campaign builder** (for build/launch). If the organization is locked the chat is off ("read-only"). View-only people can see old runs if they come by URL.
**How to use it:**
1. Open the page. In the chat, write what you want to run, where, and the budget. Example: "Diwali offer in Jaipur on Meta and Google, ₹50,000, I want leads…". 3 chips to start: **Get leads**, **Increase sales**, **Store visits** (they fill the text box, you write on). You can also write in Hindi/Hinglish.
2. **Questions:** Ashniva asks only what is missing, with tap-to-answer chips. Answer with a chip, or in "Or type your own answer…". When all questions are answered, **Send answers**. Until then, "Answer every question".
3. **Plan:** budget by platform (donut chart), each platform's account, structure, a "Why?" reason, estimated results and cost/result, an estimate of AI tokens, and warnings or "Not included for now" (a platform that was left out). Two choices:
   - **Looks good, build it** → the build starts.
   - **Change budget** → **Total budget (<currency>)** and a slider for each platform (total is always 100%) → **Update plan** (Ashniva makes the plan again) or **Cancel**.
4. **Build:** progress is shown ("Building…", steps for each platform).
5. **Review:** "Review · everything is a draft, nothing is live". Each platform's draft: campaign name, budget, issues (red = must fix, yellow = warning), a "Why?" reason, ad groups and ads, the ad preview ("Preview is approximate; the platform decides the final layout."). **Rewrite** on an ad (get one ad rewritten). The **Builder** link opens the draft in the normal campaign builder.
6. **Safety check** and **Launch as paused:** drafts are created paused on the platform. Drafts that have an error or a pending client approval do not go this time ("Only Meta will launch; the rest after they are fixed.").
7. **Done!** + a card for each platform: created · **Paused**/**Live**, **Open in builder**, and **Try again** if it fails. After the platform reviews the ad, press "Turn on" there.

**What is on the screen:**

| Button / field | What it does |
|---|---|
| Stepper: **Brief**, **Questions**, **Plan**, **Build**, **Review**, **Launch** | Which step you are on. If it gets stuck, that step shows red. |
| **New run** / **New** (bubble) | Starts a new brief. |
| **Full page** (bubble) | Go from the small chat to the full page (the run goes with you). |
| Chat box + **Send** (arrow) | Send a brief/answer. **Enter** = send, **Shift+Enter** = new line. The Mic button is off for now ("Phase 2"). |
| **What Ashniva understood from your brief** | Goal, Product, Offer, Platforms, Locations, Budget, Starts, Ends, Age, Gender, Language, Where people go, Website, Tone. A yellow dashed box "? to be asked" = still to be asked. |
| **Stop this run** (**Stop run** / **Keep going**) | Stops the run; drafts already made stay in the builder, nothing launches. Only in the Questions, Plan or Review step. |
| **Fix it for me** | Tries again if the run fails. "Stopped" in the status list. |
| **View or change the plan** / **Open the review board** / **Watch live** / **See results** (bubble) | Links to the full page. |
| **Past runs** | List of earlier runs (name, how long ago, status badge: **Questions**, **Plan ready**, **Building**, **Review**, **Launching**, **Done**, **Stopped**, **Cancelled**). Click to open that run (`?run=<id>`). |
| Client approval badge | On a draft: **Client approval pending** / **Client approved** / **Client asked for changes** / **Approval cancelled**. While pending, that draft does not launch. |

**Note:**
- Each step uses AI tokens (approx: brief ~1,500, plan ~1,000, build ~6,000, plus rewrite). The plan card shows an estimate "AI tokens ~N".
- One safety check line, "A payment method must be set on the platform", always shows as a warning (yellow); you have to set the payment method on the platform yourself.
- A connected ad account is needed first: connect Meta/Google in **Integrations**, otherwise the platform comes under "Not included for now".
- A forecast appears only when there is past data; otherwise "Not enough data to forecast yet".
**Common problems:**
- Chat off ("You don't have permission to create campaigns") → you need `campaigns:edit`.
- Chat off, "Ashniva is working…" → A build/launch is running; wait a little.
- "AI isn't available..." in an error → a problem with the AI key or AI tokens; check **Settings → AI tokens**.
- One platform fails after the build → **Try again** on its card, or fix it yourself with **Open in builder**.

---

## Activity log

**What it is:** A record of every change in the organization: who did what and when.
**Where to find it:** Setup → **Activity log** (`/w/<workspace>/activity`).
**Who can use it:** `audit:view` (Owner, Admin). Others do not see the menu; opening the URL shows "Activity log is limited to admins".
**How to use it:**
1. Open **Activity log**. Records are grouped by day: "Today", "Yesterday", then "Monday, 14 December 2026".
2. Each row: icon, **who** (or "System"), **what they did**, **on what**, and the time on the right (such as 3:45 PM).
3. Press **Load more** at the bottom to see older ones.

**What is on the screen:**

| Part | What it does |
|---|---|
| Day heading | All records of that day. |
| Row text | "<name> paused / activated / changed the budget of ... / connected ... / invited ... / removed ... / created workspace ..." and so on. |
| Extra detail | For a budget change, "from ₹X to ₹Y"; for a role change, "role manager → admin". |
| **Load more** | The next 50 records. |

**Note:**
- This is the log of the whole **organization** (all workspaces), not only this workspace.
- An action the app has no name for shows with its raw name (such as `campaign.paused`).
- The log includes changes to campaigns, integrations, team, workspaces, branding, API keys, billing, leads (status/note/value), rules, reports, AI tokens, alert channels, conversions settings, and so on.
**Common problems:** "Nothing here yet" → No change is recorded yet. Something you did does not show → only the actions that have audit added in the app are logged.

---



# Part 2: Ads: Integrations, Campaigns, Creatives, Automations, Spend, Conversions
A short reminder of roles: **Owner** and **Admin** = `integrations:manage` + `campaigns:edit`. **Manager** = `campaigns:edit` (no integrations). **Analyst** and **Client** = view only (`data:view`). Plan table: Free trial everything; Starter only Campaign builder + AI assistant; Growth has Scheduled reports, Automation rules, Conversions API, Dashboards; Agency has all of Growth + Public API + White-label. (The plan list can be changed from Platform admin, so treat this as the default.)

---

## Integrations

**What it is:** Here you connect ad platforms, assign ad accounts to workspaces, and set up CRM / website leads, CRM sync and Google Sheets / BigQuery export. All data sync starts from this page.

**Where to find it:** **Integrations** at the bottom of the sidebar (inside a workspace) → `/w/<workspace>/integrations`. From top to bottom the page shows these sections: the 3 step "How connecting works" strip, **Ad platforms**, **Connections**, **Ad accounts**, **CRM & website leads** (+ **Google Ads lead forms**), **CRM sync**, **Exports**.

**Who can use it:** Everyone can see the page. Connect / Sync now / Disconnect / account assign only `integrations:manage` (Owner, Admin). Other roles see the **Connect** button disabled, and the CRM / Exports sections are hidden. If the organization is "locked" (no active plan), **Connect** is disabled and a **Choose a plan** link shows. **CRM & website leads** needs Public API in the plan (Agency / Trial); **CRM sync** needs Conversions API (Growth+ / Trial); **Exports** needs Scheduled reports (Growth+ / Trial). Without the plan an upgrade card shows.

**How to use it:**

*A. Connect a normal platform (Meta, Google, LinkedIn, Microsoft, Snapchat, Pinterest, Amazon, X, Spotify, Yahoo, Reddit, Quora ...)*
1. Open Integrations. Find the platform's card in **Ad platforms**. The card has a badge at the top: **Connected**, **No ad account**, **Coming soon**.
2. Press **Connect**. The platform's login page opens. Use the login that can see the ad accounts (Business Manager / MCC admin).
3. Allow access. As soon as you return, a toast shows: **<Platform> connected** ("N ad accounts found. Your data is syncing now.").
4. A new row appears in **Connections**. Accounts appear in **Ad accounts**; only accounts of this workspace are synced and shown in reports.
5. To add another login, the card button now becomes **Connect another login**.

*B. Platforms with your own API keys (Outbrain, The Trade Desk, Criteo, Apple Ads, Taboola)*
1. Press **Connect**. The **Connect <Platform>** dialog opens with these fields:
   - Outbrain: **Amplify API token**
   - The Trade Desk: **API token**, **Partner ID**
   - Criteo: **Client ID**, **Client secret**
   - Taboola: **Client ID**, **Client secret**
   - Apple Ads: **Client ID**, **Team ID**, **Key ID**, **Private key (PEM)**
2. The **Where to find them** link opens the platform's doc. Fill in the keys → **Check and connect**. The button shows "Checking keys…"; if a key is wrong the error shows in the same dialog.
3. The owner of the platform (super admin) may see an extra button **Use the admin console keys**.

*C. Shopify*
1. **Connect** → **Connect Shopify** dialog → **Store domain** (such as `your-store.myshopify.com`; writing only `your-store` also works) → **Continue to Shopify** → approve the app on Shopify.

*D. Sync now / Disconnect (Connections section)*
1. In the **...** (Connection actions) menu of a connection row, **Sync now** (disabled while sync is "Syncing…") or **Disconnect**.
2. Pressing **Sync now** shows the toast: **Sync started** ("Fresh data will appear in a minute.").
3. **Disconnect** shows a confirm dialog: "Its N ad accounts and all synced campaigns and history will be removed from every workspace. Your campaigns on the platform itself are not affected." → **Disconnect**.
4. If access expires, the row gets an **Access expired** (or **Sync failed**) badge with a **Reconnect** button. For platforms with keys, Reconnect asks you to enter new keys (use the card above).

*E. Add / remove an ad account in a workspace*
1. In the **Ad accounts** table, open the **Workspace** column dropdown → choose a workspace or **Not assigned**. Toast: **Ad account assigned** / **Ad account unassigned**.
2. Only assigned accounts are synced and counted in reports.
3. Logins / accounts of other workspaces are hidden. Press **Show N logins/accounts in other workspaces** to see them (so you can move them); **Hide other workspaces** hides them again.

*F. Sample data*
1. Above the **Connections** card, press **Load sample data** → a fake account, campaigns and numbers appear (violet **Sample data** badge on the row). Use **Remove sample data** to remove it.

*G. CRM & website leads (getting leads by Webhook / API)*
1. Press **New connection** → **Connection name** (such as "Zoho CRM") → **Create connection**.
2. The next screen shows **Webhook URL (key included)**, **API URL**, **API key** and code samples (tabs). **The key shows only now**: copy it and press **Done**.
3. Put this URL or key in your CRM / website and send a lead. "last received ..." on the row and the lead count go up.
4. Row buttons: **History** (what arrived: Added / Updated / Rejected, refreshes every 5 sec), **Map fields**, **Send back**, **Remove**.
5. **Map fields** (Map fields · <name>): write the CRM's field name for each item. Rows: **Lead id, Full name, First name, Last name, Email, Phone, Status / stage, Note, Source, Campaign, Created date, Deal value**. If left empty, common names (email, phone, mobile, status...) are found automatically. Below is the stage table: **Their stage** → **Our stage**, **Add a stage**, and in the **Try it** box paste a sample lead JSON to see a **preview** ("This is how the lead would be read"). **Save mapping**. Old leads do not change.
6. **Remove** → **Remove connection**: the key and webhook stop at once; leads already received stay.

*H. Reading leads from a CRM's API ("Read a CRM's API"): any CRM like Carelix*
There is no separate button for Carelix; this is the same generic way (in testing the Carelix feed is set up like this: list path `data`, key header `X-Api-Key`).
1. Press **Read a CRM's API** → **Connect a CRM by its API** dialog, step 1:
   - **Name**, **Leads address (API URL)** (must start with https://).
   - **Key goes in this header** (such as Authorization or X-Api-Key) and **Key** (if it has a word, write it, such as `Bearer abc123`).
   - If the CRM asks for a token first: open **The CRM needs a login first (token / OAuth)** → **Login address**, **Body is** (Form / JSON), **Token is at**, **Sent as**, **Login body**.
   - **Request type** GET or POST (POST has **Body (JSON)**; you can use `{{since}}`, `{{page}}`, `{{pageSize}}`, `{{cursor}}`).
   - **Where is the list of leads?** (such as `data.items`; empty = the whole answer is the list).
   - **More options: only new leads, paging, how often**: **Only changed since (parameter)**, **Date format**, **Page parameter**, **Page size parameter**, **Leads per page**, **First page number**, **Cursor parameter**, **Next cursor is at**, **Or: next page link is at**, **Read every (minutes)** (1 to 1440).
   - Press **Test the connection**: you should see "Connected. The first page has N leads." Then **Next: map the fields**.
2. In step 2, map the fields (as in G.5) → **Connect and read leads**. Leads arrive in **Leads → CRM & website**.
3. Row buttons: **Read now** (**Resume** if paused), **Settings**, **Send back**, **Map fields**, **History**, **Remove**. If reading fails, the row shows "Last read failed: ..." or "Paused: ..." in red.
4. **Send back** (Send changes back · <name>): updates the CRM record when the team changes a lead's stage / value / note. Fields: **Request type** (PATCH / PUT / POST), **Update address** (`{{id}}` = the CRM's lead id), **What to send (JSON)** (`{{status}}`, `{{value}}`, `{{note}}`, `{{name}}`, `{{email}}`, `{{phone}}`), **What the CRM calls each stage**. It uses the same key / login as reading (if the CRM is being read). Preview with **Show what would be sent**, then **Turn on** / **Save**; **Turn off** to stop.

*I. Google Ads lead forms*
1. **Google Ads lead forms** card → **Set up** → **Webhook URL** and **Key** show (only once) → copy both.
2. In Google Ads, the lead form extension → **Webhook integration** → paste → send a test lead.
3. For a new URL / key, **Rotate** (confirm: the old one stops at once).

*J. CRM sync (HubSpot, Zoho CRM, Salesforce, LeadSquared)*
1. **Connect** on the provider card. HubSpot / Zoho / Salesforce: the sign-in page opens. LeadSquared: **Connect LeadSquared** dialog: **Region**, **Access key**, **Secret key** → **Check and connect** (keys: LeadSquared → My Account → Settings → API and Webhooks). After LeadSquared, a webhook URL + header (`X-Ashniva-Token`) shows once (optional; for updates within seconds).
2. Once connected the card has a badge: **Syncing** / **Paused** / **Reconnect needed**, and 4 switches:
   - **Send new leads** (new leads go to the CRM)
   - **Bring back stages** (CRM stages / values come back; every 15 min)
   - **Write changes back to <CRM>** (status, value, owner, notes)
   - **Bring in new <CRM> leads** (only when "Bring back stages" is on)
3. Buttons: **Sync now** (**Reconnect** if expired, **Resume** if paused), **Stage mapping**, **Send existing leads**, **Bring in existing leads**, **Log**, bin icon (Disconnect).
4. **Stage mapping** (<CRM> stages → lead status): for each CRM stage choose a status or **Ignore**; **Value field** (the field the deal value comes from; in LeadSquared a schema name such as `mx_Deal_Value`); **Fill the gaps with suggestions**; **Save mapping** (applies from the next pull).
5. **Send existing leads**: **From** / **To** date → **Send leads** (old leads go in batches, no copies are made; while running there is a **Stop** button and a progress bar).
6. **Bring in existing leads**: **Created in the last (days)** (the max limit is written in the dialog) → **Bring in leads**.
7. Disconnect: bin icon → "Disconnect <CRM>? Leads already sent stay in it; nothing comes back any more." → **Disconnect**.
8. Rule: the change made later wins (both ways). New leads go from the time you connect; for old ones use **Send existing leads**.

*K. Exports (Google Sheets / BigQuery, every morning)*
1. **Add Google sign-in** (or **Sign in with Google** in the destination's **Set up** dialog). This is separate from the Google Ads sign-in.
2. **Google Sheets** or **BigQuery** card → **Set up**: **Google account**; in Sheets **Create a new spreadsheet** / **Use an existing one** (**Spreadsheet link or id**); in BigQuery **Google Cloud project id**, **Dataset**, **Location (new datasets)**. Below, **Datasets** (tick): **Campaign daily**, **Leads**, **Website daily**, **Lead ROI**; and a contact details switch (**Include contact details**). → **Set up export**.
3. Then **Export now** (first copy at once), **Settings**, **Daily** switch (on / off), **Run log**, **Remove**. Badge: **Daily at HH:00** / **Paused** / **Off**. Sheets has a separate tab for each dataset (90 days), BigQuery a table for each dataset (each run updates 3 days, the first run 90 days).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Platform card **Connect** / **Connect another login** | Opens OAuth sign-in or the keys dialog |
| Card badge **Connected / No ad account / Coming soon** | State of the login in this workspace |
| **Not available yet** (disabled) | The platform's API keys are not set on the server; tell the admin |
| **On the roadmap** (disabled) | The platform is not supported yet |
| **Choose a plan** | The billing page when the org is locked |
| Connections **...** → **Sync now** / **Disconnect** | Run a sync / remove the login |
| Sync badge **Synced 5m ago / Queued / Syncing… / Sync failed / Access expired / Waiting for first sync** | Sync status (hover for the real error) |
| **Reconnect** | Log in again |
| **Load sample data / Remove sample data** | Demo data on/off |
| Ad accounts columns **Account, Account ID, Currency, Last synced, Workspace** | Account list; assign from the Workspace dropdown |
| **Show N ... in other workspaces** | Show items of other workspaces |
| **Read a CRM's API**, **New connection** | The two ways for CRM & website leads |
| **Read now / Resume / Settings / Send back / Map fields / History / Remove** | Actions on a CRM lead source row (G-H above) |
| **Rotate** / **Set up** (Google Ads lead forms) | Create / change the webhook key |
| CRM sync switches, **Sync now, Stage mapping, Send existing leads, Bring in existing leads, Log** | J above |
| Exports **Add Google sign-in, Set up, Export now, Settings, Daily, Run log, Remove** | K above |

**Note:**
- A platform shows "Connected" only when some account of this workspace is linked to that login. If there is a login but the accounts are in another workspace, the card says "Used by another workspace...".
- Only Meta leads are synced. For other platforms the card says "Ads and reports only: leads from <Platform> aren't synced yet."
- TikTok, Swiggy, Zepto, Naukri are in the code but hidden in the app.
- If the plan's ad account limit is full, no new account is added (toast: "no ad account was added to this workspace").
- Disconnect removes the account and history not from one workspace but **from every workspace**.
- CRM keys / secrets are not shown again ("Saved. Leave empty to keep it.").
- Exports run once a day, in the workspace's time zone.

**Common problems:**
1. "Signed in, but that login has no ad account" → create an ad account on the platform, then **Sync now**, or connect another login.
2. **Access expired** → press **Reconnect**; for platforms with keys, enter new keys.
3. "Used by another workspace" on a card → connect that company's own login, or move the account to this workspace in **Ad accounts**.
4. **Not available yet** → the server has no keys for that platform; tell the Platform admin / developer.
5. "Couldn't read the CRM" in a CRM test → is the URL https?, is the key header right?, is the "Where is the list of leads?" path right?, run **Test the connection** again.

---

## Campaigns (list)

**What it is:** Campaigns of all connected platforms in one table, with totals. You pause / activate and change the daily budget from here.

**Where to find it:** Manage → **Campaigns** → `/w/<workspace>/campaigns`.

**Who can use it:** All roles can view. Switch, budget edit, **Create campaign**, **Build with AI**, bulk Pause / Activate only `campaigns:edit` (Owner, Admin, Manager).

**How to use it:**
1. Open Campaigns. If there is no ad account, "No ad accounts connected" and a **Connect a platform** button show.
2. Change the date range at the top (**DateRangePicker**); the 4 tiles (**Spend**, **Conversions**, **Cost / conv.**, **ROAS**) show totals for that range.
3. Type a name in **Search campaigns…**; filter with the **Platform**, **Status** (All statuses / Active / Paused / Archived), and (if there is more than 1 account) **Ad account** dropdowns. **Reset** removes all filters.
4. Click any column header to sort (default: Spend, highest first).
5. Click a row to open **Campaign detail**.
6. Pause / activate: the row's **Status** switch. Toast: **Campaign paused** / **Campaign activated**.
7. Change the daily budget: press the link in the **Daily budget** cell → **Edit daily budget** dialog → amount → **Save budget**. A change of 50% or more shows a yellow warning ("Large changes can send the campaign back into the platform's learning phase.").
8. Bulk: choose rows with checkboxes (or **Select all** in the header). A bar shows at the top "N selected" + **Pause** + **Activate** + X (**Clear selection**). Toast: "N campaigns paused" or "N paused, M failed".
9. **Drafts** card (if there are unfinished campaigns): on each draft **Continue** (back to the builder) and a bin icon (**Delete draft**). At most 5 show.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Create campaign** | Opens the `/campaigns/new` builder |
| **Build with AI** | Opens the AI Campaign Agent page |
| Date range picker | Range of the numbers |
| **Search campaigns…**, **Platform**, **Status**, **Ad account**, **Reset** | Filters |
| Columns: **Campaign, Status, Daily budget, Spend, Impr., Clicks, CTR, Conv., Cost / conv., ROAS** | Impr. is hidden on a small screen. Rows in another currency also show "≈ ..." in the workspace currency below |
| Status switch + dot | Pause / Activate (only on ACTIVE or PAUSED rows) |
| Daily budget (pencil) | Budget dialog. If there is no campaign-level budget, "X total" or "—" shows |
| Footer **Total · N campaigns** | Sum of all rows |
| Bulk bar **Pause / Activate / Clear selection** | Change status of many at once |
| **Drafts** → **Continue**, **Delete draft** | Continue / remove an unfinished campaign |

**Note:**
- Rows with archived / old status cannot be selected.
- Campaigns of hidden platforms do not appear in the list.
- If the organization is locked, pause / activate gives a billing error (402).

**Common problems:**
1. Empty table: "Campaigns appear here after your ad accounts finish syncing." → do **Sync now** in Integrations.
2. "M failed" in bulk → the platform refused one or two; try those campaigns separately.
3. The budget cell is only "—" → the campaign's budget is on the ad group / ad set; check on the detail page.

---

## Campaign detail

**What it is:** A full view of one campaign: numbers, chart, AI analysis, ad groups, ads, ad preview and activity.

**Where to find it:** Click a row in the Campaigns list → `/w/<workspace>/campaigns/<campaignId>`. Go back with **← Campaigns** at the top.

**Who can use it:** Everyone can view. The Active/Paused switch and budget button need `campaigns:edit`, and the campaign must be ACTIVE or PAUSED. AI analysis is only for `campaigns:edit` (and only when AI is available).

**How to use it:**
1. The top shows name, platform, ad account, objective and start date. To change the date range use the **DateRangePicker**.
2. Turn the campaign on or off with the **Active / Paused** switch. The **Budget: <amount>/day** button opens the budget dialog (same as in the list).
3. **Alerts on** / **Muted until ...** button (bell): mute unusual-spend alerts for this campaign: **Mute for a day / 7 days / 30 days**, or **Turn alerts back on**.
4. 6 tiles: **Spend, Impressions, Clicks, CTR, Conversions, ROAS**. The chart (**PerformanceChart**) is day by day.
5. **AI campaign analysis**: **Analyse performance** (later **Refresh**). If AI tokens have run out, a **Buy AI tokens** link appears.
6. If an ad is "tired", a **Tired ads** card appears (see the Creatives section below).
7. Tabs: **<Ad group term>s** (Ad sets / Ad groups / Campaigns, depending on the platform), **<Ad term>s**, **How it looks**, **Activity**.
   - In the Ads tab, the **Preview** button next to each ad → opens that same ad in the **How it looks** tab.
   - **How it looks**: two sub-tabs, **Placements** (how the ad will look in different places) and **Creative files** (photo / video; for cards use **Previous card** / **Next card**, and **Download image / video**).
   - **Activity**: who paused / activated / changed the budget / created it from the builder, and when.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Switch **Active / Paused** | Change campaign status |
| **Budget: ...** | Daily budget dialog |
| **Alerts on / Muted until ...** | Mute / unmute spend-spike alerts |
| Tabs **<Ad groups> / <Ads> / How it looks / Activity** | The tables below |
| Ad groups table columns | Status, Ads count, Spend, Clicks, CTR, Conv., Cost / conv., ROAS |
| Ads table columns | Status, Spend, Impr., CTR, Conv., ROAS, **Preview** |
| **Analyse performance / Refresh** | AI report (last 30 days) |

**Note:**
- If the ad account currency is different from the workspace currency, amounts on the page are in the ad account currency (a small line below says so).
- On some platforms the budget is on the ad group, not on the campaign; then the button shows "X/day across ad sets".

**Common problems:**
1. The switch is not visible → your role is Analyst/Client, or the campaign is Archived.
2. "This campaign is not available" → the platform is hidden in this workspace.

---

## Create campaign (Campaign builder)

**What it is:** Each platform has its own form (like in its ads manager), with a live ad preview. You make the campaign, ad group / ad set and ads in one place; it autosaves; on publish it is created on the platform.

**Where to find it:** Campaigns → **Create campaign**, or choose a platform from Manage → **Ad formats** → `/w/<workspace>/campaigns/new` (draft: `?draft=<id>`, platform shortcut: `?platform=META`).

**Who can use it:** `campaigns:edit` (Owner, Admin, Manager) and Campaign builder in the plan (Starter has it too). Analyst / Client see a "no access" screen. If the org is locked, **Choose a plan to create campaigns** appears and nothing is saved or published.

**How to use it:**
1. Press **Create campaign**. Step 1 screen: **Where do you want to advertise?** Click the tile of a connected platform (below it says "N ad accounts"). If it is not connected, open **Connect another platform (N more)**; that tile takes you to Integrations. "Coming soon" tiles are disabled.
2. If that platform has more than 1 account, choose the **Ad account**.
3. Answer the platform's setup questions (such as objective / campaign type) by choosing cards. These differ by platform; later questions depend on earlier ones.
4. Type the **Campaign name** (at least 2 characters) → **Continue**. If something is missing, it is written next to the button (like "Select an ad account to continue").
5. Builder screen: you can change the name at the top (**Campaign name** field), with status text below: "Saving… / Draft saved / Couldn't save, retrying on next change". Every change autosaves.
6. The **tree** on the left shows Campaign → ad group → ad. Each node has **Duplicate** and **Delete** icons, and **+ Add <ad group>** / **+ Add <ad>** links. Click a node and fill its fields. The fields are grouped in sections; an error appears on the wrong field.
7. The form is in the middle, **Ad preview** on the right (on a small screen, use the **Preview** button). At the bottom, **Back** (previous node or Campaigns) and **Next: <node>**; on the last node, **Review & publish**.
8. **Fill with AI** (if AI is on): write a brief in the dialog → **Fill with AI**; toast "AI filled N fields". If you have no tokens, the button becomes **Buy AI tokens**.
9. **Review & publish** → Review screen: **Pre-publish checks** (the **Fix** button on each problem takes you straight to that field), a summary of campaign / ad group / ad, and **Edit** (back to the builder).
10. Right panel **Publish**: **Publish to <Platform>**. The campaign is created paused or active (based on launch status). The button stays disabled while there are problems ("Fix N problems to publish").
11. **AI review** card (if AI is on): the run button on the AI review card checks for policy risk, weak copy and targeting gaps (High / Medium / Low).
12. After publishing, the "Campaign published" screen: **Create another** or **View campaign**.
13. **Client approval** card: **Send to client for approval** (title + **Note for the client (optional)** → **Send**) if you have `approvals:send`. Publish unlocks only when the client approves. If you change something later, **Send new version**. For Owner / Admin there is **Publish without approval…** (Reason required, at least 3 characters → destructive button; it goes into the audit log).
14. An unfinished draft can be opened again with **Continue** in the **Drafts** card on the Campaigns page.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Platform tiles, **Ad account**, setup cards, **Campaign name**, **Continue** | Step 1 (start) |
| **Connect another platform**, **Go to Integrations**, **Add or assign ad accounts**, **Switch to <workspace>** | Ways forward when there is no account |
| Top bar: **Campaign name**, save status, **Fill with AI**, **Preview**, **Review & publish** | Builder header |
| Tree: node, **Duplicate**, **Delete**, **+ Add ...** | Change the structure |
| **Back / Next: ... / Review & publish** | Node-to-node navigation |
| **Ad preview** panel | Live preview in the platform's placements |
| **Pre-publish checks** + **Fix** | Problems and a direct jump to them |
| **Publish to <Platform>** | The real launch |
| **AI review** | A pre-check by AI |
| **Client approval**: **Send to client for approval / Send new version / Publish without approval…** | The client's approval |

**Note:**
- The platform's account must be connected; otherwise "Connect a <Platform> ad account first."
- You cannot make a campaign for "Coming soon" platforms (their API is not open).
- While client approval has been asked for and not yet given, publish stays locked (Owner / Admin can override).
- Draft status: **Draft, Launching, Launched, Partly launched, Launch failed**.

**Common problems:**
1. **Continue** is disabled → platform, ad account, setup choice or name (2+ characters) is missing.
2. "Couldn't save, retrying on next change" → check your internet and make one more change; if you get the toast "Your last changes to the campaign draft couldn't be saved", open the page again.
3. **Launch failed** draft → Drafts shows an error line; fix it with **Continue** and publish again.
4. Publish is disabled → fix all problems with **Fix** in **Pre-publish checks**.

---

## Ad formats

**What it is:** A gallery of platforms; click a platform and its campaign form opens straight away.

**Where to find it:** Manage → **Ad formats** → `/w/<workspace>/formats`.

**Who can use it:** `campaigns:edit` (Owner, Admin, Manager). Others see "You can't create ads in this organization". If the org is locked, "Choose a plan to create ads".

**How to use it:**
1. Open **Ad formats**. Groups: **Social**, **Search and shopping**, **Native**, **Audio and programmatic**, **Stores**, (**More**).
2. Click a platform card (the card has a badge **N accounts** or **Not connected**, and channels below such as Feed / Stories).
3. You go to `/campaigns/new?platform=<PLATFORM>`, where the Create campaign builder runs (see above).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Platform card | Opens that platform's builder |
| Badge **N accounts / Not connected** | That platform's accounts in this workspace |

**Note:** You can click a Not connected platform too, but the builder will show a "Connect ... first" notice.

**Common problems:** Empty page with "no access" → your role is not Manager+; ask an Admin to change your role.

---

## Creatives

**What it is:** A library of images / videos used for ads in the campaign builder. It also has a list of "Tired ads" (ads that have worn out).

**Where to find it:** Manage → **Creatives** → `/w/<workspace>/creatives`.

**Who can use it:** Everyone can view; **Upload** and **Delete** need `campaigns:edit` (Owner, Admin, Manager). **Make new variants** needs `campaigns:edit` + AI on.

**How to use it:**
1. Press **Upload** (or drag and drop files onto the page). Formats: PNG, JPG, WebP, GIF, MP4, MOV, WebM. 10 files at a time; images under 30 MB, videos up to 200 MB. Toast: "N files uploaded".
2. Search with the tabs **All / Images / Videos** and **Search by file name…**.
3. In the card's **...** (Creative actions), use **Copy link** ("Link copied") or **Delete** → confirm "Delete '<name>'?" ("Ads already running on ad platforms keep their copy.").
4. **Tired ads** (when there are any): each row has the ad, campaign, "CTR −N%" and a sparkline. Press **Make new variants** → dialog "New copy for '<ad>'": **Variants** (count), **Language**, **Direction (optional)** → **Write variants**. Then tick the variants you want (each variant has **Copy prompt**, **Generate image** if it is on, **Upload your image**) → **Open N in builder as draft**. To go back, **Start over**. Nothing is published.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Upload** / drag-drop | Add files to the library |
| Tabs **All / Images / Videos**, search | Filter |
| Card **...** → **Copy link**, **Delete** | Copy link / remove |
| **Tired ads** → **Make new variants**, **Write variants**, **Open N in builder as draft** | New copy and a draft from AI |

**Note:** The library shows at most 500 items (newest first). Delete removes only from the library, not from running ads.

**Common problems:**
1. Upload fails → check the file type / size (above).
2. **Make new variants** is not visible → AI is off or your role is not Manager+.

---

## Creative insights

**What it is:** AI tags every ad creative (hook, offer, format, people, colors, CTA...) and shows which tags give better results. It also shows competitors' ads.

**Where to find it:** Analyze → **Creative insights** → `/w/<workspace>/creative-insights` (tabs: `?tab=ads`, `?tab=competitors`).

**Who can use it:** `data:view` (everyone). Tagging, tag edit and adding / editing competitors need `campaigns:edit`; **Tag ads** also needs the AI assistant in the plan.

**How to use it:**
1. **What works** tab (default): the top says "N of M ads with spend are tagged". Press **Tag ads** (uses AI tokens; the same creative is read only once). Toast: "N creatives queued for AI tags". The switch **Tag new ads automatically** tags new ads by itself.
2. First 4 figures: **Tagged spend**, **CTR (spend-weighted)**, **Cost per result**, **ROAS**.
3. **What works** card: winner / loser tags, with a confidence badge (**Very likely / Likely / Unclear / Not enough data**). Condition: a tag needs at least the minimum spend and 3+ ads.
4. **Compare two tags**: choose the first tag, then a second tag or **All other tagged ads**.
5. Dimension tables (**Hook, Offer, Format, People, Product shown, Dominant colors, Text on image, Call to action, Language, Emotion / tone, Production style**): columns Tag, Ads, Spend, CTR, Cost / result, ROAS, Hook rate, Verdict (**Better / Worse / No clear difference**).
6. **Ads & tags** tab: ads with spend; **Edit tags** on each ad → dialog "Edit tags": choose tags in each dimension (some allow up to 3) → save (toast "Tags saved"). Your change stays until the ad's photo / copy changes. Source label: **AI / AI (same creative) / Edited**.
7. **Competitors** tab: **Add competitor** → **Name**, **Facebook Page IDs or links**, **Keywords (when there's no Page ID)**, **Countries (2-letter codes)**, **Website (optional)** → **Save**. The row's **...** has **Edit** / **Remove**; edit has a **Keep checking this competitor** switch. **Check now** reads right away; there is an auto check once a day, and a digest on Monday. Below is **What competitors lean on**, and the "<name>'s ads" list (switch **New this week**). If names come from onboarding, there is a button like **Import from onboarding**.
8. The date range applies only to **What works** and **Ads & tags**.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Tabs **What works / Ads & tags / Competitors** | Three views |
| **Tag ads**, switch **Tag new ads automatically** | AI tagging |
| **Compare two tags** (2 dropdowns) | Compare two tags |
| **Edit tags** | Correct a wrong tag |
| **Add competitor, Check now, Edit, Remove** | Competitor list |

**Note:**
- Competitor ads come from the Meta Ad Library; you need a Meta login connected and API access. Mostly only ads from EU countries can be read (the "Coverage" box on the page gives the steps). Max 25 competitors.
- The "Tagging is paused: ..." line says why: AI tokens, or AI is off.
- For competitor ads, tags are made from the text only (the Ad Library API does not give the picture).

**Common problems:**
1. "No ad spend in this range" → sync ad-level data or choose a longer date range.
2. **Tag ads** is disabled → AI is blocked; the line gives the reason (such as tokens).
3. Competitor "No EU country to check" → put an EU code in countries or use the Ad Library link.

---

## Automations (rules list)

**What it is:** Rules that watch campaigns day and night and take action when a threshold is crossed (pause, raise / lower budget, notify).

**Where to find it:** Manage → **Automations** → `/w/<workspace>/automations`.

**Who can use it:** Everyone can view the list. **New rule**, switch, edit, delete: `campaigns:edit`. To turn on / run a rule, the plan needs Automation rules (Growth+, Trial). Without it, you get an error when you save or turn it on.

**How to use it:**
1. The **Waiting for your approval** card at the top (if anything is pending): rules set to "Ask me before applying", and suggestions from the Budget optimizer and AI copilot. **Approve** / **Dismiss** on each row. **Approve both** for a balanced pair.
2. **Budget optimizer** card (see its own section below).
3. Rules list: each rule row has the name, a badge **Hourly / Daily**, **Asks first**, the sentence "If <conditions> (3d) → <actions>", and "Last run ... · N matched" or "Hasn't run yet". On the right, the **Active / Paused** switch (toast "Rule paused" / "Rule activated").
4. Click a row → rule detail.
5. First rule: if the list is empty, 5 templates appear (**Pause campaigns with poor ROAS**, **Scale winning campaigns**, **Alert on rising CPC**, **Pause campaigns with high cost per conversion**, **Spending but not converting**) → **Use this rule**.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **New rule** / **Create a rule** | Rule editor |
| **Approve / Approve both / Dismiss** | Apply / cancel a pending change |
| Rule row switch **Active / Paused** | Rule on/off |
| Template cards **Use this rule →** | Opens the editor with the template |

**Note:** In approval mode, nothing changes on the platform until you Approve.

**Common problems:** A rule does not turn on / "feature" error → the plan has no Automation rules (Starter).

---

## New rule / Rule detail (rule editor)

**What it is:** The screen to make and change a rule.

**Where to find it:** `/w/<workspace>/automations/new` (new rule; `?template=<naam>`) and `/w/<workspace>/automations/<ruleId>` (existing rule).

**Who can use it:** Everyone can view; changing needs `campaigns:edit` (for others the fields are disabled; on new, "no access").

**How to use it:**
1. Open **New rule**. (Optional) In the box **Describe the rule and let AI set it up**, write one line (at least 10 characters), then **Create with AI**; AI fills in the rule, you check it and save.
2. Or choose one of the **Start from a template:** chips. (In a non-INR workspace the template amounts are examples; change them to your targets.)
3. **Rule** card: **Name** (2+ characters).
   - **If**: metric (**Spend, Impressions, Clicks, CTR, CPC, CPM, Conversions, Cost / conv., ROAS**), operator (**is greater than / is at least / is less than / is at most**), value. **Add condition** (max 5). With 2+ conditions, **All conditions match** / **Any condition matches**. **measured over the last** 1 / 3 / 7 / 14 / 30 days.
   - **Then**: action (**Pause the campaign, Activate the campaign, Increase daily budget, Decrease daily budget, Notify the team**). For budget actions, **by %** (1-100); for Increase, **up to** (cap, empty = no cap). For Notify, **Also send email**. **Add action** (max 3). Pause and Activate cannot be used together.
4. **Which campaigns** card: platform chips (if more than 1), **Specific campaigns (optional)** (search + tick; **Clear N**), **Minimum spend**, **Check every** (Hour / Day), **Cooldown** (6 hours to 7 days). All empty = every campaign in the workspace.
5. **Ask me before applying** switch (only when there is a non-Notify action): the rule only makes a suggestion, and you approve it in Automations.
6. At the top: the **Active / Paused** switch, **Preview matches** (changes nothing; "N of M matched" and each campaign's numbers), **Save rule** (toast "Rule saved").
7. If the preview finds matches, **Run now on N campaigns** appears → the real action will run.
8. On an existing rule: **Run history** (open each run for details), **Delete rule** (confirm).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Name** | Name of the rule |
| **If** rows, **Add condition**, **measured over the last** | Condition |
| **Then** rows, **Add action** | Action |
| **Which campaigns** controls | Scope |
| **Minimum spend**, **Check every**, **Cooldown** | Skip ones with little data, how often, when again |
| **Ask me before applying** | Approval mode |
| **Active / Paused**, **Preview matches**, **Save rule** | Buttons at the top |
| **Run history**, **Delete rule** | History / remove |

**Note:**
- On a new rule, **Preview matches** first saves the rule as **off (Paused)**, then shows the preview.
- If a saved rule has changes, **Preview matches** is disabled ("Save your changes to preview them").
- If you leave the page with unsaved changes, the browser warns you.

**Common problems:**
1. **Save rule** is disabled → the name is shorter than 2 characters.
2. The rule ran but nothing happened → check Cooldown / Minimum spend / lookback; look in Preview.

---

## Budget optimizer

**What it is:** Every day it checks which campaigns bring good leads cheaply and shifts daily budget towards them, within your limits.

**Where to find it:** **Budget optimizer** card on the Automations page → `/w/<workspace>/automations/budget-optimizer`. (**← Automations** at the top.)

**Who can use it:** Viewing: `data:view` (everyone). **New optimizer**, Settings, **Run now**, Approve: `campaigns:edit`; Automation rules in the plan.

**How to use it:**
1. **New optimizer** (or **Set one up**) → dialog **New budget optimizer**:
   - **Name**; **Optimize for** (**Cost per qualified lead**, **Cost per won lead**, **Won-value ROAS**).
   - **Total daily budget**: **Stays the same (only moves money)** or **May change, up to a cap** (tab **Most per day, all campaigns** and "**Add money only while ...**").
   - **Limits**: **Max change per campaign per day (%)**, **Never below (per campaign per day)**, **Skip campaigns edited in the last (days)**.
   - **Data it needs**: **Learn from the last (days)**, **Recent-days weight: halves every (days)**, **Days with spend, at least**, **Spend in that time, at least**, **Results / Won value in that time, at least**.
   - **Platforms it may change** (none ticked = all), **Campaigns to leave alone**.
   - Switches **Runs every day** and **Apply moves without asking** (recommended off).
   - **Create**.
2. Get today's plan with **Run now** in the optimizer's section. "Plan of <date>" card: Daily budget before → after, Expected, Moves, Mode.
3. **Approve** / **Dismiss** icons on each move; **Approve all** / **Dismiss all** at the top. **Approve pair** for balanced pairs (first the cut, then the increase).
4. **Every campaign it checked** table (Verdict: **Moved, Kept, Left out, Other platform, Learning, Too little data, No daily budget, Paused**) and **Earlier plans** (a before/after report after one week).
5. Change it from **Settings**; on save, pending moves are withdrawn. **Delete** → **Delete for good**.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **New optimizer / Settings / Run now** | Create / change / run now |
| **Approve all / Dismiss all / Approve pair** | Decide on moves |
| Badge **Runs daily / Paused / Asks first / Applies automatically** | Mode |

**Note:** If "Applies automatically" is on, budgets change every day without asking (this is written in the activity log). Campaigns that are learning / have little data are left out.

**Common problems:** "Nothing to change today" is normal when there is little data or everything is performing about the same. The UI does not show the plan check (see Doubts).

---

## Alerts

**What it is:** All the alerts you got for this workspace in one list (spend, delivery, rules, sync, summaries...).

**Where to find it:** Analyze → **Alerts** → `/w/<workspace>/alerts`. (Slack / webhook / WhatsApp channels: Settings → **Alerts**, a separate page.)

**Who can use it:** All members (their own alerts).

**How to use it:**
1. Open **Alerts**; newest are first in the list. An unread alert has a blue bar and a dot.
2. Filter chips at the top: **All** and whichever groups exist — **Automation rules, Unusual spend or tracking, Sync and connections, Spend and billing, Ads rejected or not delivering, Daily and weekly summaries, Conversions API, Account, Website problems, Client feedback on leads, Weekly website summary, Speed to lead, Tired ads (creative fatigue), Client approvals, requests and tasks**.
3. In a row: **Open** (go to the related page, it is marked as read), **Mark as seen**, and on some KPI alerts a **Why changed?** type button (root cause).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Filter chips | Filter by group |
| **Open** | Go to the linked page |
| **Mark as seen** | Mark as read |
| Why-changed button | Analysis of the reason over the last 3 days |

**Note:** At most 200 alerts are shown. If there are none, "No alerts yet".

**Common problems:** The alert came on Slack but is not here → only this workspace's alerts are here (organization-level alerts are elsewhere).

---

## Spend & billing

**What it is:** Each ad account's spend for the month, monthly budget, and the platform's billing status. Payment happens only on the platform.

**Where to find it:** Manage → **Spend & billing** → `/w/<workspace>/spend`.

**Who can use it:** Everyone can view. **Set budget / Edit budget** and **Refresh billing now**: `campaigns:edit`. **Set spending limit on Meta** / **Set account budget on Google**: `integrations:manage` (Owner, Admin).

**How to use it:**
1. A warning card at the top if any account needs attention on its platform: "N ad accounts need attention on its platform" + **Open billing**.
2. 3 stats: **Spent in <month>**, **Monthly budgets** (% used bar), **Projected month end** (based on this month's daily average).
3. **Spend by platform**: bars and share %.
4. **Ad accounts** table: Account, **This month** (spend / budget, % used, "alert at N%", "pauses at budget", "Campaigns paused ... ago", Projected), **Platform billing** (**Billing OK / Needs a look / Ads stopped / Status unknown**, limit, due, funds left, "Checked ... ago"), actions.
5. **Set budget** (or **Edit budget**) → **Monthly budget** dialog: **Budget per month (<currency>)**, **Alert me at** (50 / 75 / 80 / 90 / 95% of the budget), switch **Pause campaigns at the budget** → **Save budget**. To remove it, **Remove budget**.
6. **Pay ↗**: the platform's billing page (in a new tab); cards / funds are managed there.
7. **...** menu: **Refresh billing now**; for Meta **Set spending limit on Meta** (**Account spending limit**), for Google **Set account budget on Google** (**Account budget**) → amount → **Set on <Platform>** / **Remove limit**.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Set budget / Edit budget** | Monthly budget dialog |
| **Pay** | Platform billing page |
| **...** → **Refresh billing now** | Read billing again |
| **...** → **Set spending limit on Meta / Set account budget on Google** | The real limit on the platform |
| Dialog **Alert me at**, **Pause campaigns at the budget** | Alert % and auto-pause |

**Note:**
- The pause at budget is not instant; spend arrives with each sync, so it can be a little late. For a hard stop, set the platform's own limit.
- After an auto-pause, campaigns stay paused until you resume them.
- Not all platforms share billing ("<Platform> doesn't share billing with apps.").
- The total for accounts in different currencies may show "Other currencies not converted".

**Common problems:**
1. Billing "Not checked yet" → wait for the next sync, or **Refresh billing now**.
2. "Couldn't read billing" toast → the login expired; **Reconnect** in Integrations.
3. "The platform didn't accept the change" → the platform refused the limit (for example, a Google account that pays by card has no account budget).

---

## Conversions (Conversions API)

**What it is:** Sending lead stages (New, Contacted, Qualified, Won, Lost...) to Meta (and Google) so the platform finds more customers like yours. It has the Meta wizard, events log, Google Ads card, **Predicted lead value** and **Ad audiences**.

**Where to find it:** Manage → **Conversions** → `/w/<workspace>/conversions`.

**Who can use it:** Everyone can view. Setup / on-off / Google card / making Audiences: `integrations:manage` (Owner, Admin). Event **Retry** and audience **Sync now**: `leads:manage` (Owner, Admin, Manager). The plan needs Conversions API (Growth+, Trial), otherwise an upgrade card. If the org is locked, everything is read-only.

**How to use it:**

*A. Meta setup wizard (6 steps: Connect, Dataset, Stages, Privacy, Test, Go live)*
1. **Connect**: choose the account in "Which Meta account sends the events?" (sample / **Connected** / "Access expired: reconnect it first") or **Advanced: paste a dataset token** (**Dataset access token**; Events Manager → Settings → Generate access token).
2. **Dataset**: choose from the dataset list or enter the **Dataset ID** (5-25 digits).
3. **Stages**: for each stage the **Send** switch, **Event name**, **Value** (optional). It is better to send all stages (Lost too) to Meta. At least one stage must be on.
4. **Privacy**: switch **My privacy policy covers sharing lead data** (required). Meta gets the lead id, stage, and SHA-256 hash of email / phone; not name, answers or notes.
5. **Test**: **Test event code** (Events Manager → Test events) → **Send test**. In a sample account the test is simulated.
6. **Go live**: summary (Account, Dataset, Stages sent). Switch **Also send the current stage of leads from the last 7 days** (optional) → **Turn on sending**.
7. Navigation: **Back**, **Continue**; you can go back by clicking finished steps in the left list.

*B. Live panel (after setup)*
1. At the top, a badge **Live / Paused / Off** (or **View only**), buttons **Settings** (the wizard again) and **Turn off / Turn on**.
2. A red box if sending has stopped: **Resume**.
3. Flow strip and 4 KPIs: **Sent**, **Delivery rate**, **Failed** ("Retry them from the list below"), **Send time** (median). Charts: **Outcome mix**, **Events per day**, **Match keys**.
4. **Events** list (refreshes every few seconds): filter chips (All, Queued, Sent, Failed, Skipped), **Search lead or campaign**, **Retry failed** (all failed again), the retry icon on a row. Click a row → side sheet: tabs **Summary** (Created, Delivered, Matched by, Campaign, Event id, Attempts, Took, Keys), **Sent data**, **Response**, and **Retry** (if FAILED / SKIPPED and there are match keys).

*C. Google Ads card (offline conversions: won leads to Google)*
1. The card tab appears when the workspace has a Google Ads account. **Google Ads account** dropdown, **Conversion action ID** (the "Import from clicks" action in Google).
2. **Send through**: **Data Manager API (recommended)** or the legacy **Google Ads API** (only if allowlisted).
3. If it says "Your Google sign-in hasn't allowed the Data Manager API yet", press **Allow Data Manager access** and sign in again with the same Google account.
4. Tick: privacy policy; (optional) consent ("The people behind these leads consented ..."). **Turn on** (later **Save** / **Turn off**).
5. Only leads whose visitor clicked a Google ad on the tracked website (gclid) are matched.

*D. Predicted lead value*
1. Card **Predicted lead value**: a 0-100 score + likely value for every new lead; it learns every night from your Qualified / Won / Lost leads. Badge **Trained on your leads** or **Rule-based**; **Retrain now** button (`leads:manage`).
2. Switch **Send predicted value to ad platforms**: the lead's early conversion is sent with the predicted value. It has **Meta event name**, **Google: goes as** (Won / Qualified conversion), **Only scores of at least**.
3. If no Won lead has a value, it says: "Nothing is sent until some Won leads have a value".

*E. Ad audiences*
1. **New audience** → **Start from**: **Won customers**, **Qualified leads**, **Bad leads (exclude)**, **Visited pricing, no lead** (this has **Page address contains** + **in the last N days**).
2. **Send to**: tick the Meta / Google account. Privacy checkbox (required); for Google, a consent checkbox. **Create audience**.
3. List: status **Off / Paused / Last sync failed / Skipped / Synced / Waiting for first sync**; buttons **Sync now** (or **Resume and sync**), pause / play, **Sync log** (When, Outcome, Added, Removed, Size), **Remove audience** (the list stays on Meta / Google).
4. Auto sync every few hours (AUDIENCE_SYNC_HOURS); only hashed email / phone are sent. To use it in an ad set on Meta, at least a certain number of matched people is needed (the card says how many).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Set up** (empty state) | Start the wizard |
| Wizard **Back / Continue / Send test / Turn on sending** | Setup |
| **Settings**, **Turn off / Turn on**, **Resume** | Panel controls |
| Events filter, **Search lead or campaign**, **Retry failed**, row retry | Events log |
| Event sheet tabs **Summary / Sent data / Response**, **Retry** | Details of one event |
| Google card dropdown / ID / radio / ticks / **Turn on** | Google offline conversions |
| **Retrain now**, **Send predicted value to ad platforms** | Predicted lead value |
| **New audience**, **Sync now**, **Sync log**, **Remove audience** | Audiences |

**Note:**
- Meta often needs a month or more of events to improve ads.
- In a sample (demo) account, sending is simulated.
- Until the wizard is enabled, the page shows only the wizard (if you can configure it).
- "Offline conversions" means two things: the Google card (to Google when a lead is won) and **Offline sales** (store sales import, below).

**Common problems:**
1. **Continue** is disabled → that step's condition (account, dataset ID, one stage, privacy tick) is not met.
2. Events **Failed** → open the row, see Meta's error in the **Response** tab; fix it and **Retry**.
3. Events **Skipped** → the lead has no email / phone (zero match keys).
4. Google "Sending paused: ..." → read the pause reason; fix it and **Save** / **Turn on**.

---

## Offline sales

**What it is:** Matching store / POS / phone-order sales to leads and ads, seeing offline revenue and offline ROAS, and sending Purchase to Meta / Google if you want.

**Where to find it:** Analyze → **Offline sales** → `/w/<workspace>/offline-sales`.

**Who can use it:** Viewing the report: `data:view` (everyone). Import, mappings, Google Sheet: `leads:manage` (Owner, Admin, Manager). Changing the "What happens to matched sales" settings: `integrations:manage` (Owner, Admin).

**How to use it:**
1. Report at the top: **Offline revenue**, **Match rate**, **Tied to ads**, **Online revenue**, **Offline share**, **Average sale**. Below: **Online vs offline**, **Offline revenue by campaign** (Sales, Revenue, Spend, Offline ROAS), **How sales were matched**, **By store**, **Latest sales**. Date range at the top.
2. **Import sales** card:
   1. **Choose a file** (.csv or .xlsx; max 20,000 rows or 10 MB; email / phone hashed).
   2. Map the columns: **Order / bill number**, **Sale date**, **Amount** are required; **Currency**, **Customer email**, **Customer phone**, **Google click id (gclid)**, **Meta click id (fbclid)**, **Coupon code**, **Store / branch** are optional. Choose the **Date format**. Give a name in **Save this mapping as (optional)**.
   3. **Check the rows** → counts: **Rows, Will import, Duplicates, Problems, Matched (first 50)** + sample table.
   4. **Import N sales** (or **Change columns**). Result: **Imported, Matched, Leads marked Won, Sent to ad platforms, Skipped**. **Start over** for a new one.
3. **What happens to matched sales** card (switches): **Mark the lead Won and add the sale to its value**, **Send sales to Meta and Google**, **Also send sales that matched nothing**. Coupon codes below: **Add code** (CODE + **Campaign**) → **Save codes**.
4. **Saved mappings and Google Sheets**: **Add a Google Sheet** → **Name**, **Sheet link** (must be "Anyone with the link can view"), **Read columns**, map the columns, **Schedule** (**Every 6 hours / Every 12 hours / Every day / Only when I pull it**) → **Save sheet**. Each saved sheet row has a pull (read now) button and a bin icon.
5. **Recent imports**: When, From, Rows, Imported, Matched, Skipped.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Choose a file**, mapping selects, **Date format**, **Check the rows**, **Import N sales**, **Change columns**, **Start over** | File import |
| 3 switches + **Add code / Save codes** | How matched sales behave |
| **Read columns**, **Schedule**, **Save sheet** | Google Sheet source |

**Note:** The same order number is not imported twice (duplicate is skipped). Matching is by: order / click id (exact), phone / email, website visitor, coupon.

**Common problems:** All "Not matched" → map the email / phone / gclid column or link a coupon code. "Problems" rows → the error is written in the preview table (date / amount format).

---

## LTV & true ROAS

**What it is:** How much a customer earns you after the first order (30 / 90 / 180 days), against ad spend. From both Shopify and offline sales.

**Where to find it:** Analyze → **LTV & true ROAS** → `/w/<workspace>/ltv`.

**Who can use it:** `data:view` (everyone). **Sync now** and store settings need `integrations:manage`; **Try a sample store** needs the same.

**How to use it:**
1. If there is no store or offline sales, you see "Connect a Shopify store": **Connect Shopify** (on Integrations) or **Try a sample store**.
2. Figures at the top: **New customers, Cost per customer, First-order ROAS, 30-day ROAS, 90-day ROAS, 180-day ROAS**; line: Repeat purchase rate, refunds, "credited by ...".
3. **Return on ad spend over time** table: toggle **Campaigns / Platforms / Channels**; columns Spend, New customers, Cost per customer, First order, 30 / 90 / 180 days, Repeat rate. `*` means: not all customers have had that much time yet, it will still grow.
4. **Cohorts**: month of first order + channel; **Month 0, +1, +2 ...** revenue per customer.
5. **Stores**: **Sync now** on each store, switch **Send purchases to Meta and Google**, and **Discount codes** (CODE → **Campaign**, **Add code**, **Save codes**).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Date range | Range for new customers |
| **Campaigns / Platforms / Channels** | Table grouping |
| **Sync now** (store) | Fetch orders right away |
| **Send purchases to Meta and Google** | Every paid order is sent as a Purchase |
| **Discount codes** | Link a code to a campaign |

**Note:** Orders come every 30 min, and instantly through Shopify webhooks. A store connected earlier may show "Reconnect it in Integrations" (access to read orders).

**Common problems:** Numbers show `—` → no new customers or spend in that range. If 180-day ROAS looks low, check for `*` (not matured yet).

---

## Links & QR codes

**What it is:** UTM links with naming rules, short links (click count), and QR codes for offline ads.

**Where to find it:** Manage → **Links & QR codes** → `/w/<workspace>/links`. Tabs: **Builder**, **Short links**, **QR codes**, **Check ads**, **Naming rules**.

**Who can use it:** Viewing: `data:view`. Creating, archiving, changing naming rules, bulk: `campaigns:edit`. "Also allowed" domains only `integrations:manage`.

**How to use it:**
1. **Builder**: **Page address** (https://...), **Template** (built-in: Meta - Facebook, Meta - Instagram, Google Ads, LinkedIn, TikTok, Microsoft Ads, Snapchat, or **Custom**, or your saved templates), then the fields **utm_source / utm_medium / utm_campaign / utm_content / utm_term** (cleaned according to the naming rules). Breaking the rules shows issues in red.
2. Output: **Tagged address**, **Google / Microsoft tracking template** (only on Google / Microsoft templates), **Final URL suffix**. Copy next to each.
3. Fill **Name** (like "Diwali poster") and **QR place** (like "Andheri station"), then: **Make short link**, **Make QR code**, **Save as template**.
4. Short links can point only to this workspace's own sites (or allowed domains).
5. **Bulk create from CSV**: columns name, destination, source, medium, campaign, content, term, kind (LINK / QR), location, code; max 500 rows → **Create**.
6. **Short links** / **QR codes** tab: table (Name, Short address, Clicks / Scans, Last), Copy, Archive / Restore, switch **Archived** (show archived). **Open** on QR rows → QR panel: **Error correction** (L 7%, M 15%, Q 25%, H 30%), **Colour**, **Background**, **Logo in the middle** / **Replace logo** (PNG / JPG) + **Show logo**, **Print size** (Sticker 2.5 cm, Flyer 4 cm, A3 poster 10 cm, Standee 20 cm, Hoarding 60 cm), **PNG**, **SVG (any size)**, and a chart of scans for the last 90 days. Scans appear in Site analytics under the **Offline** channel (utm_medium=qr).
7. **Check ads**: live ads whose URL is missing / not tagged / breaks the rules ("N live ads checked · M need attention").
8. **Naming rules**: **Allowed utm_...** (comma separated), **Lower case only**, **Word separator** (_ , - , .), **Also allowed (one domain per line)** → **Save rules** (or **Discard**).

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| Builder fields, **Make short link / Make QR code / Save as template** | Make a link |
| Copy icons | To the clipboard |
| **Archived** switch, archive / restore icon | Old links |
| QR **Open** panel controls | QR colour, logo, size, download |
| **Create** (Bulk) | Many at once from CSV |
| **Save rules** | Naming rules |

**Note:** Print at least 2 cm wide; it scans from about 10 times that distance; test a proof before a large print run. Link preview / bot clicks are not counted.

**Common problems:**
1. Error while making a short link → the destination is not an allowed domain; add the domain in **Naming rules** (Admin) or add the site in Site analytics.
2. "N naming issues" badge → a value is outside the naming rules.

---

## What we changed (Changes log)

**What it is:** Changes made for the client (budget, pause, new campaign, creative, approval) in plain words. Visible entries show as "What we changed" in the client portal and client updates.

**Where to find it:** Client work → **What we changed** → `/w/<workspace>/changes`.

**Who can use it:** Viewing the page: `tasks:manage` (Owner, Admin, Manager, Analyst); Client sees "no access". **Add a change**, edit, hide: `campaigns:edit`.

**How to use it:**
1. The page shows the **Last 90 days** list, by day. Each entry: type badge (**Budget, Paused, Turned on, New campaign, Creative, Targeting, Approved by you, Other**), a **via ...** badge if done by automation, **Hidden** badge, title, "Was: ..." (if you changed the title), "Why: ...", "By <name>".
2. **Add a change**: **What changed** (3+ characters), **Type**, **Day** (empty = today), **Why** (up to 400 characters) → **Save**. These are changes made outside Ashniva (a new landing page, a call).
3. Edit an entry (pencil): change the title or Why. **Suggest with AI** writes the reason from the campaign's numbers ("Check it before saving"); without AI, a simple template.
4. Eye icon: **hide** / **show** for the client ("Hidden from the client" / "Shown to the client"). To see hidden ones, use the switch **Show hidden**.
5. **Delete** is only on entries made by hand.

**What is on the screen:**

| Button / tab / field | What it does |
|---|---|
| **Add a change** | New manual entry |
| Eye icon | Hide / show for the client |
| Pencil icon | Edit |
| **Suggest with AI** | Draft of the reason |
| **Show hidden** | Show hidden entries |
| **Delete** | Manual entries only |

**Note:** The original audit log does not change; only the displayed text does. Auto entries (budget / pause etc.) are created on their own.

**Common problems:** "No changes yet" → they appear when new changes happen. **Add a change** is not visible → your role does not have `campaigns:edit`.

---



# Part 3: Leads, Site analytics, Landing pages, Reports, Dashboards
All URLs come after `/w/<workspace>/...` (workspace = the client/brand you are looking at). Sidebar groups: **Analyze** (Site analytics, Dashboards, Reports) and **Manage** (Leads, Landing pages).

A short reminder of the roles:
- **OWNER / ADMIN**: everything (integrations, leads, dashboards, share).
- **MANAGER**: leads manage + export, dashboards edit + share, campaigns edit. No integrations.
- **ANALYST**: view data only, dashboards edit (no share), tasks. No leads manage.
- **CLIENT**: view only (`data:view`).

---

## Leads (platform gallery)

**What it is:** A list of people who became leads from ads, CRM or website. First choose a platform, then see that platform's leads.
**Where to find it:** Manage → **Leads**. URL `/w/<workspace>/leads`. Leads of one platform: `/w/<workspace>/leads?platform=META`.
**Who can use it:** All roles can view (CLIENT too). Changing status, note, value, owner: `leads:manage` (OWNER, ADMIN, MANAGER). CSV export: `leads:export` (OWNER, ADMIN, MANAGER).

**How to use it:**
1. Open Leads. The **Leads** page shows at the top: "Choose a platform. The next screen lists the people who came in from that platform."
2. Choose a card in the **Lead sync** section (right now only **Meta** leads sync; a platform that already has leads also gets a card) or the **CRM & website** card.
3. Press **Open** on the card. The list of leads opens.
4. Change the date range with the **DateRangePicker** at the top (Today, Last 7/14/30/90 days, Month to date, Last month, or custom).
5. To go back, press **All platforms**.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| Date range picker (top) | Which dates' leads to show. |
| Platform card (**Open**) | Opens that platform's leads. The badge shows "N leads" or "No leads". |
| **CRM & website** card | Leads that came from a webhook / API key. |
| **Follow-up** cards: **WhatsApp inbox**, **Routing and speed to lead**, **Calls** | Open three separate pages (in their own sections below). |
| **Lead sync coming soon** (chips) | Leads of these platforms do not sync yet. Use the platform's own lead export. |

**Note:**
- Only **Meta** lead sync works. Other platforms are "coming soon".
- If a platform has sample/old leads, its card shows, otherwise not.

**Common problems:**
- "Couldn't load leads." appears: press **Retry**; if it still fails, make the date range shorter.
- "No leads" on the Meta card: check whether Meta is connected in Integrations, and widen the date range.

---

## Meta leads (platform page)

**What it is:** Leads from Facebook/Instagram Instant Forms, with KPIs, charts, filters and a table.
**Where to find it:** Leads → **Meta** card → **Open**. `/w/<workspace>/leads?platform=META`.
**Who can use it:** Everyone can view. Editing needs `leads:manage`.

**How to use it:**
1. Look at the 5 KPI tiles at the top.
2. Filter with the status chips.
3. Narrow the list with the search box, source buttons and dropdown filters.
4. Click a row to open the lead details sheet (below).
5. You can change the status straight from the row's dropdown (if you have manage permission).

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| Banner **Leads couldn't be read from Meta** + **Go to Integrations** | Only on the Meta page. An error while reading leads from Meta (for example, no lead access). Go to Integrations and reconnect. |
| KPI **Leads** | Total leads; below: with phone, with email, organic. |
| KPI **Est. cost per lead** | That day's ad spend divided among that day's leads. An estimate, not exact. |
| KPI **Est. cost per qualified lead** | Only when leads are marked **Qualified** or **Won**. |
| KPI **Busiest hour** | The hour with the most leads (in the workspace timezone). |
| KPI **Top source** | The biggest source (Facebook, Instagram, Audience Network, Messenger, Other). |
| Chips **All statuses** / **New** / **Contacted** / **Qualified** / **Won** / **Lost** | Filter by status. Number = how many leads. |
| Chart **When leads come in** | Bar chart of leads by hour. |
| Card **By source** | % share of each source. |
| Table **Which campaigns bring leads worth following up** | By campaign: **Leads**, **Qualified**, **Cost per lead**, **Cost per qualified lead**. Shows only when leads have a campaign ID. |
| Section **Lead ROI** | Spend, **Cost per good lead**, **Revenue** (value of won leads), **True ROAS**. The campaign table below has **Spend / Leads / Cost per good lead / Won / Revenue / ROAS / Profit**. Profit shows only when margin is set. "(N no value)" means Won leads with no value filled in. |
| Section **Calls by campaign** | Shows only when call tracking has calls. |
| Section **Speed to lead** | Explained later in "Routing and speed to lead". |
| **Search name, email, phone…** | Search by name/email/phone. |
| Source buttons (**All sources**, Facebook, Instagram …) | Filter by source. |
| **Sort** | Newest first, Oldest first, Campaign (A–Z), Highest est. cost. |
| **Campaign**, **Ad set**, **Ad**, **Form** dropdowns | Show only when there is more than one option. |
| **Phone** | Any phone / Has phone / No phone. |
| **Email** | Any email / Has email / No email. |
| **Paid or organic** | Paid and organic / Paid (from ads) / Organic. |
| **Quality** | Valid and suspicious (default) / Valid only / Suspicious only / Spam only / Everything, spam too. |
| **Owner** | Any owner / Nobody yet / member's name. Shows only when routing has members. |
| **Clear filters (N)** | Removes all narrowing filters (sort and rows per page stay). |
| Line "N spam leads are hidden. **Show spam**" | Spam is hidden by default; this link shows it. |
| Table columns **Lead / Received / Source / Campaign / ad / Status / Est. cost** | The row has the name (or email/phone, else "Unnamed lead"), owner, status dropdown, score pill, quality badge, a short part of the note. |
| **Rows per page** (25, 50, 100, 200), **Previous page** / **Next page** | Pagination. Default 50. |
| **Export CSV** (top) | See the "Export" section below. |

**Note:**
- Filter, search, sort and date range are all saved in the URL. Copy the link and send it to a teammate, and the same view opens.
- Changing any filter takes you back to page 1.
- **Est. cost** is always an estimate (that day's spend ÷ that day's leads).
- CLIENT / ANALYST see only a badge instead of the status dropdown.

**Common problems:**
- "No leads match these filters": press **Clear filters** or widen the date range.
- A spam lead is not showing: choose **Spam only** or **Everything, spam too** in Quality.
- Cost per qualified lead shows "—": mark some leads **Qualified** or **Won**.

---

## CRM & website leads

**What it is:** Leads that your CRM or website sends by webhook / API key.
**Where to find it:** Leads → **CRM & website** card. `/w/<workspace>/leads?platform=CRM`. To make a connection: Integrations → **CRM & website leads**.
**Who can use it:** Viewing: everyone; status/note: `leads:manage`.

**How to use it:** Same as the Meta page (same KPIs, filters, sheet). The only difference is in Value:
1. Open a lead row.
2. A CRM lead has **no** **Value** input. The value belongs to the CRM; if the CRM sent a value, only one line "Value ₹..." shows, otherwise nothing.
3. You can change status and note from here. (The linked CRM is updated too.)

**Note:** Empty state: "Leads your CRM or website sends show up here. Create a connection under Integrations → CRM & website leads."

**Common problems:**
- Leads are not coming in: is the connection/key in Integrations correct? Is the webhook going to the right URL?
- Value cannot be edited: this is by design, edit it in the CRM.

---

## Lead details sheet

**What it is:** A sheet that opens from the right side when you click a row. All the work on one lead happens here.
**Where to find it:** Leads list → row click. Also by link: `?lead=<id>` (alerts and the speed report open it this way, even for a lead outside the date range).
**Who can use it:** Viewing: everyone; changes: `leads:manage`.

**How to use it:**
1. Open a row. The name and "Lead from <platform> · date, time" are at the top.
2. Choose New / Contacted / Qualified / Won / Lost from the **Status** dropdown. "Updated <date> by <name>" is shown.
3. Choose the owner in **Follow-up**, or press **Mark contacted**.
4. Fill **Value** (for non-CRM leads) and press **Save value**.
5. Write a **Note** and press **Save note**.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| **Status** | The lead's stage. When you change it, the toast "Marked <status>" appears. |
| **Follow-up → Owner** (**Lead owner**) | Nobody / member name ("(away)" if away) / **Run the routing rules** (rules set the owner automatically). |
| **Follow-up → First contact** | "Not yet" + **Mark contacted**, or "N min after it came in · <how>" (status change, phone call, WhatsApp reply, CRM update, marked by hand). |
| **Follow-up → Instant reply** | When the WhatsApp template / email was sent, or the error. |
| **Follow-up → quality badge** + **Lead quality** | Valid / Suspicious / Spam. **Automatic check** or Valid/Suspicious/Spam set by hand. It says "set by hand". The list of reasons is below. |
| **Follow-up → WhatsApp: Open chat** | If there is a phone, opens that lead's chat in the WhatsApp inbox. |
| Phone / Email / Received | Contact details. |
| **Form answers** | All the answers from the form. |
| **Value (<currency>)** + **Save value** | Earnings from the lead. Only for non-CRM leads. Enter a number (0 or more). If a **Won** lead has no value, a yellow nudge shows: "This lead is won. Add what it was worth so your ROAS and profit are real." |
| **Predicted value** | Score (0-100), an estimate of how valuable the lead will be, and the reasons that raise/lower it. Shows only when the lead has been scored. |
| **Note** + **Save note** | The team's note, max 2,000 characters. A counter is shown. |
| **Calls** | Calls of this lead (click for detail). |
| **Website journey** | What the lead did on the website. Hot / Warm / Cold lead, how many visits, a button to watch the recording. Available only when the lead's email/phone was typed into a form on the site. |
| Bottom line | Source · campaign · ad · est. cost. |

**Note:**
- CLIENT/ANALYST see status/owner/note as read-only.
- **Save value** / **Save note** work only when something has changed.
- Changing the status marks "first contact" by itself (if you moved past New).

**Common problems:**
- "Enter a number, zero or more.": enter only a number in Value (comma/₹ are accepted).
- The note is not saving: keep it under 2,000 characters.

---

## Lead export (Export CSV)

**What it is:** Downloading the filtered leads as CSV.
**Where to find it:** **Export CSV** at the top right of any platform's leads page.
**Who can use it:** `leads:export` (OWNER, ADMIN, MANAGER). Others do not see the button.

**How to use it:**
1. Open the platform, set the date range and filters.
2. Press **Export CSV**. The file `leads-<date>.csv` is created.

**Note:**
- If there are 0 leads, the button stays disabled.
- Every export is written in the audit log ("leads.exported"), because it contains name/email/phone.
- Columns: Date, Time, Name, Email, Phone, Source, Campaign, Ad set, Ad, Form, Est. cost, Status, Value, Note, and the form's other questions.

---

## Leads → Routing and speed to lead

**What it is:** Who gets a new lead, how quickly they should be called, instant reply, and how spam is caught. You also add WhatsApp numbers on this page.
**Where to find it:** Leads → **Routing and speed to lead** card. `/w/<workspace>/leads/routing`. Go back: **Leads** button.
**Who can use it:** Viewing: everyone. Settings, rules, members: `leads:manage`. Adding/removing a WhatsApp number: `integrations:manage` (OWNER, ADMIN).

**How to use it:**
1. Turn on **Assign new leads automatically** in the **Routing, SLA and spam** card.
2. In **Routing rules** press **Add rule**, give a name, set conditions, choose members, press **Add rule**. (Simple round-robin: one rule, all members, no condition.)
3. In **Members**, set **Takes leads**, **Cap** and working hours for each member.
4. Turn on **SLA alerts** and write **SLA steps (minutes)** (default 5, 15, 60).
5. In **Instant reply**, turn on the WhatsApp template or email.
6. Press **Save settings**.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| **Assign new leads automatically** | Rules run from top to bottom; on a match, members take leads in turn. |
| **SLA alerts** | If a lead is not contacted by the first step, an alert to the owner, then to managers at the next steps. |
| **SLA steps (minutes)** | Whole minutes, comma separated, like `5, 15, 60`. If wrong, "SLA steps are whole minutes, like 5, 15, 60." |
| **Escalate to** | Member chips. None chosen = owners, admins and the workspace's managers. |
| **Repeat window (hours)** | 1–720. If the same phone/email/IP comes again, the spam score goes up. Default 24. |
| **Tell Meta about spam** | Off: spam is never sent as a conversion. On: a "Lost (bad lead)" signal is sent. |
| **Instant reply → WhatsApp template** | An approved template goes to a new valid lead right away. Disabled if WhatsApp is not connected. Fields: **Template name**, **Template language** (default en), **Fill {{1}} with the first name**, **Only with a yes on the form**, **Number per campaign** (when there are 2+ numbers). |
| **Instant reply → Email** | **Email subject**, **Email message** (`{{name}}` = first name). |
| **Save settings** | Enabled only when something has changed. |
| **Routing rules → Add rule** | New rule. Form: **Rule name**, "When the lead's… (all must match)" conditions, "…goes to (in turn)" members, WhatsApp number (when 2+). |
| Condition: **Field** | Platform, Campaign, Source, Region (city, state, country, pincode), Form, Form answer (this also needs the **Form question** key). |
| Condition: **Match** | `contains` or `is`. |
| Condition: **Value** | The value to match (like `META`). Add more with **+ Condition**, remove with X. |
| Rule row: switch, **Move up**, **Move down**, **Delete rule** | On/off, change order, remove. You can give a rule a different "Instant reply from" number. |
| **Members** → **Takes leads** switch | Off = Away, gets no leads. |
| **Members** → **Cap** | Max open leads; empty = no limit. |
| **Members** → day chips Mon…Sun, **Start**, **End**, **Save hours**, **Any time**, **Set working hours** | Shift. The starting default is Mon–Sat 09:30–18:30. Members outside their shift are skipped. |
| **WhatsApp Business numbers** | List of connected numbers, status **Connected** / **Needs attention**. |
| **Add a number** / **Connect WhatsApp** | Fields: **Name for the number**, **Phone number ID**, **Access token**, **App secret** (or choose the WhatsApp channel from Alerts). |
| **Edit**, **Make default**, **New webhook address**, **Disconnect** | Change the number, make it default, new webhook (Callback URL and Verify token are shown only once, copy them), remove. |

**Note:**
- These settings apply to new leads from all sources: platform sync, webhooks, site forms and calls.
- No instant reply goes to spam, or to someone who said "no" to WhatsApp on the form.
- If routing is off, rules are only shown, they do not run ("Turn on automatic assignment above for these to run.").

**Common problems:**
- A lead was not assigned to anyone: the member is Away, the cap is full, or they are outside their shift.
- **Add rule** is disabled: enter the rule name and choose at least one member.
- Instant reply was not sent: WhatsApp is not connected, the template is not approved, or the lead did not give consent.

---

## Speed to lead (report section)

**What it is:** A report on how quickly leads got their first contact.
**Where to find it:** On any platform's leads page (when there are leads in that date range).
**Who can use it:** Everyone can view.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| **Median first contact** | The middle value of the time to first contact. |
| **Within N min** | What % of leads were contacted within the target. |
| **Contacted** | "X of Y". |
| **Waiting now** | Leads not contacted yet. |
| Tables **By member**, **By campaign** | Name, Leads, Median, Within N min. |
| **Waiting longest:** | Links to the leads that have waited longest (with the owner's name, or "(nobody)"). |
| **Routing and SLA** button | Opens the Routing page. |

**Note:** First contact = a status change, call, WhatsApp reply, CRM update, or **Mark contacted**.

---

## Lead scoring and spam detection

**What it is:** Every new lead gets two checks: (1) a **Predicted value** score 0-100, (2) a **Valid / Suspicious / Spam** label.
**Where to find it:**
- Score and label: badges in the leads list and **Predicted value** / **Follow-up** in the lead sheet.
- Score settings: the **Predicted lead value** card on the **Conversions** page (Manage → Conversions).
- Spam settings: **Repeat window (hours)** and **Tell Meta about spam** on the Routing page.
**Who can use it:** Viewing: everyone. **Retrain now**: `leads:manage`. Predicted value settings (Send predicted value to ad platforms, event name, minimum score): `integrations:manage` (OWNER, ADMIN).

**How to use it:**
1. Keep marking leads **Qualified**, **Won** or **Lost**. The model learns from this (it retrains every night).
2. Until there are enough marked leads, the score stays "Rule-based". Once there are enough, "Trained on your leads".
3. Go to the Conversions page and press **Retrain now** (retrains right away).
4. Spam flagged wrongly? Choose **Valid** in the **Lead quality** dropdown in the lead sheet. A label set by hand is not changed later by the automatic check.

**What is on the screen (Predicted lead value card, Conversions page):**
| Button / tab / field | What it does |
|---|---|
| Badge **Trained on your leads** / **Rule-based** | The model's state; the count of marked leads is shown. |
| **What the model learned** / **What the rules look at** | Things that raise/lower the score (up/down arrow). |
| **Send predicted value to ad platforms** | When on, an early conversion (with the predicted value) is sent through Conversions. If Won leads have no value, nothing is sent. |
| **Meta event name** | A separate event, so it is not counted as a real Qualified/Converted. |
| **Google: goes as** | The Won conversion / The Qualified conversion. |
| **Only scores of at least** | 0-100; 0 = every scored lead. |

**How spam is caught:** Email/phone/name that is wrong or looks like a test, throwaway email, same phone/email/IP again (within the repeat window), form sent within 3 seconds of the page opening (like a bot), country does not match. Score 25+ = **Suspicious**, 60+ = **Spam**.

**Note:**
- Spam stays hidden in the list, is not counted in **Lead ROI**, and is not sent to the ad platform as a conversion.
- Predicted value is an estimate, not real earnings.
- If verified by phone OTP, the lead shows "Phone verified with a one-time code."

**Common problems:**
- Score is always "Rule-based": too few marked leads, mark more.
- A genuine lead became spam: in the lead sheet, **Lead quality** → **Valid**.

---

## Leads → WhatsApp inbox

**What it is:** Chats from click-to-WhatsApp ads and leads, in one place. Free reply within 24 hours, after that only an approved template.
**Where to find it:** Leads → **WhatsApp inbox** card. `/w/<workspace>/leads/whatsapp`. Straight from a lead: `?lead=<id>` (lead sheet → **Open chat**).
**Who can use it:** Reading chats: everyone. Sending replies: `leads:manage`. Connecting a number: `integrations:manage` on the Routing page.

**How to use it:**
1. If you see "WhatsApp isn't connected", press **Connect WhatsApp** (the Routing page opens) and add a number.
2. Choose a chat from the left list. Messages show on the right.
3. If the badge says "Free reply until <time>", type text and press **Send** (or Cmd/Ctrl + Enter).
4. If the badge says "Template only" (24 hours have passed), choose an **Approved template**, fill values like `{{1}}`, press **Send template**.
5. A lead you have not chatted with yet: lead sheet → **Open chat** → "Start a chat with ..." → send a template.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| **Search chats** | By name, number, message. |
| **Number** dropdown | Shows only when there are 2+ numbers. **All numbers** or one number. |
| Chat row | Name, last message, unread count, ad name (violet line), which number it is on. |
| Header badge | **Free reply until …** or **Template only**. |
| **Lead** button | Opens the page of the chat's lead. |
| Message bubbles | "Template · <name> · instant reply" label, image/audio/video/document, location (**Open in Maps**), contacts, tick marks (Sent / Delivered / Read / Failed). |
| **Reply** box | Max 4096 characters. |
| Paperclip (**Send an image or document**) | JPG/PNG image (max 5 MB) or PDF/Word/Excel/PowerPoint/text (max 25 MB). The text in the box becomes the caption. |
| **Send** | Sends the reply. |
| **Approved template** dropdown, refresh icon (**Load again**) | The number's approved templates; reload if a new template was added. Or "Type a template name instead": **Template name**, **Language**, values comma separated. |
| **Send template** | Sends the template. |

**Note:**
- A business can send the first message only with an approved template (WhatsApp's rule).
- A chat stays on the number it came to.
- ANALYST/CLIENT do not see a reply box, "You can read chats but not send."

**Common problems:**
- "Couldn't send": the 24-hour window is closed, or the template is wrong/not approved.
- The template list is empty: the number's token needs the `whatsapp_business_management` permission ("Templates couldn't be listed: ...").
- Chats are not coming in: check **Last webhook** on the number on the Routing page; if it says "None yet", subscribe the Callback URL and "messages" in the Meta app.

---

## Leads → Calls (call tracking)

**What it is:** Phone calls received on tracking numbers: where from, answered or not, recording, AI score.
**Where to find it:** Leads → **Calls** card. `/w/<workspace>/leads/calls` (`?tab=setup` goes straight to Setup).
**Who can use it:** Viewing calls: everyone. Listening to a recording, **Score now**: `leads:manage`. Provider, numbers, settings: `integrations:manage` (OWNER, ADMIN).

**How to use it (setup):**
1. Open the **Setup** tab on the **Calls** page (or **Set up call tracking** on the empty page).
2. Choose **Exotel** or **Twilio** in **Telephony provider**. Exotel: **Account SID**, **API key**, **API token**, **Exotel region**. Twilio: **Account SID**, **Auth token**. Press **Connect**. The token is first checked with the provider, then saved encrypted.
3. Paste the two addresses shown (Twilio: Voice URL and Status callback URL; Exotel: Connect applet dynamic URL and StatusCallback/Passthru URL) into the provider. They are shown only once.
4. In **Call handling**, fill **Forward calls to** (your business phone).
5. In **Tracking numbers**, **Add number**: number, label, and either one source (platform + campaign + UTM source) or **Website pool (DNI)**.

**How to use it (daily):** See the list in the **Calls** tab, apply filters, click a row to open the detail.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| Tabs **Calls** / **Setup** | Two views. |
| KPI **Calls**, **Answered** (%), **Missed**, **Qualified (AI)**, **Avg. talk time** | Totals for the date range. |
| **Search caller number** | Search by caller. |
| **Status** | All statuses / In progress / Answered / Missed / Busy / Failed. |
| **AI score** | Any score / Qualified / Not qualified / Not scored. |
| **Outcome** | Booked, Asked the price, Wanted information, Complaint, Spam, Wrong number, other. |
| Table When / Caller / Source / Status / Talk time / AI score | "New lead" badge if the call created a new lead. |
| **Previous** / **Next** | When there is more than 1 page. |
| Call detail sheet | Status, talk time, caller, tracking number, ad click type, linked lead, **Recording** player, **AI score** (intent, summary, **Next:** step), **Transcript**. |
| **Score now** / **Score again** | Scores the recording with AI. |
| **Calls by campaign** | Spend, Calls, Answered, Qualified, Cost per qualified call. |
| **Change credentials**, **New webhook address**, **Disconnect** | Provider settings. Old calls stay after Disconnect. |
| **Missed-call alerts** | Alert to the owner/team on a missed/busy call. |
| **Record calls we put through** | Twilio recording. In Exotel, recording has to be turned on in the Connect applet. |
| **AI call scoring** | Transcribes + scores answered, recorded calls. Uses AI tokens (about 2,000 per minute). Disabled if the AI provider does not support audio. |
| **Qualified calls qualify the lead** | If AI says "qualified", a New/Contacted lead becomes **Qualified** (and the stage goes to Meta/Google). |
| **Only accept Exotel webhooks from these IPs (optional)** | IP allow-list, for Exotel only. |
| Tracking numbers table + trash | Number, source, **Calls (30 days)**, remove. |
| Number form: **Use** (One source / Website pool), **Ad platform** (Google, Meta, Microsoft, LinkedIn), **Campaign**, **UTM source**, or for a pool: **Website**, **Pool source**, **Pool campaign** | What the number is for. |

**Note:**
- AI score is only a suggestion ("AI scores are suggestions. Check the summary before acting on them.").
- If the provider shows "No call events yet", the webhook addresses have not been set in the provider yet.
- Pool (DNI) numbers: each website visitor sees a different number, and a call within 1 hour is linked to that visit and ad click.

**Common problems:**
- "Couldn't connect": wrong SID/token or wrong region (India vs Singapore).
- Recording does not play: recording is not on in the provider, or you do not have `leads:manage`.
- A call is not linked to any ad: the call came to the main number (not a tracking number).

---

## Site analytics

**What it is:** What visitors did on your website, from ad click to form. One or more websites in one workspace.
**Where to find it:** Analyze → **Site analytics**. `/w/<workspace>/site`.
**Who can use it:** Viewing: `data:view` (all roles, CLIENT too). Adding/removing a website, goals, deleting recordings, share links, server-side, call numbers: `integrations:manage` (OWNER, ADMIN). A/B tests and regenerating the AI summary: `campaigns:edit` (OWNER, ADMIN, MANAGER).

**How to use it (first time):**
1. The page shows "Add the website you want to track". Fill **Name** and **Website address** (like acme.com), press **Add website**. (Only owner/admin can do this; others see "An owner or admin can add the first website for this workspace.")
2. Open the **Install & goals** tab, copy the script and paste it in the site's `<head>` or in Google Tag Manager.
3. When the first visit arrives, "Receiving data · last visit ..." appears.

**What is on the screen (top, for every tab):**
| Button / tab / field | What it does |
|---|---|
| **Website** dropdown | When there are 1+ websites. Name · domain. |
| Date range picker | In all tabs except Live, Experiments and Install & goals. |
| Tabs | **Overview**, **Live**, **Funnels**, **Clicks & scroll**, **Problems & speed**, **Ads & leads**, **Returning**, **Forms**, **Recordings**, **Experiments**, **Install & goals**. |

### Tab: Overview
**On the screen:** **AI summary** (or "Last week in short" when AI is off), **What to fix next**, KPIs **Visitors, Sessions, Page views, Bounce rate, Time on site, Goals reached**, chart **Visitors**, **Where visitors come from**, **Devices**, **Top pages** (Views, Visitors, Time, Scroll), **Campaigns** (with UTM), **Goals**.
| Button | What it does |
|---|---|
| **Summary language** | This option is gone. The AI summary is in English only. `campaigns:edit` is required. |
| **Regenerate** | Writes the summary again. Limited times per week; hovering over the button shows "N regenerations left this week". |
| **What to fix next** items | Clicking one takes you to the tab where the problem is. |
| Bot note (**BotFilteredNote**) | A short line on how many bot visits were removed. |

### Tab: Live
How many people are on the site now (last 5 minutes), **Pages being viewed**, **Latest activity** (updates every few seconds, channel badge and #visitor).
The date range does not apply here. When empty: "Nobody right now. Visitors show up here once the tracking script is on your website (Install tab)."

### Tab: Funnels
Build steps, then press **Show funnel**.
| Button / field | What it does |
|---|---|
| **Step N name**, **type** (Page / Event), **match** | Each step. Page = path (`/pricing`; that path and pages under it match; `/` is only the home page), Event = the event name (like `form_submit`). |
| **Add step** | Max 8 steps. |
| **Remove step** | At least 2 steps stay. |
| **Show funnel** | The result shows sessions at each step, % of first, "N% left before this step". |

### Tab: Clicks & scroll
Heatmap. **Page** dropdown (path · views), **Device** (All devices / Desktop / Mobile / Tablet), **Campaign or ad**, **Ad platform or channel** and **Clear** (heatmap of visitors from a given ad), **Show the page behind** (shows the page behind in an iframe; some sites do not open in an iframe, the tab stays blank, the dots are still correct).
Cards: **Click heatmap**, **How far people scroll** (25%, 50%, 75%, Bottom), **Most clicked** (with rage/dead click count).

### Tab: Problems & speed
KPIs **Frustrated visits** (% with a rage click or error), and 3 vitals (like LCP, INP, CLS; **Good / Needs work / Poor**). **Rage clicks**, **Dead clicks**, **Errors on the site**, **Page speed** (75th percentile, per page). Speed is sent when visitors leave a page, so it can be empty at first.

### Tab: Ads & leads
| Card | What it tells you |
|---|---|
| **Money lost to website problems** | How much of the ad money went on visits that hit a problem (estimate). |
| **Do the ads match the page?** | Words of each live ad vs words of the landing page: Matches / Partly matches / Does not match, and "Left at once" %. |
| **Tag your ads** / **Live ads that need tags** | Ads with missing or wrong UTM tags. **Show fix** shows the correct address. |
| **Calls & WhatsApp** | **Call button taps**, **WhatsApp taps**, **Phone calls**, from which campaign; **Pages people tapped on**, **Latest calls**. |
| **Which ads and channels brought the leads** | First touch vs last touch leads, Visit to lead, Qualified, Won. |
| **Credit across every visit** | Choose **Attribution model** and **Group by** (Campaigns / Channels), and the credit is split. |
| **Paths to a lead** | The order of visits before someone became a lead. |
When empty: "Nothing to credit yet" (until a visitor enters email/phone in a form and becomes a lead; leads added in the CRM do not create visits).

### Tab: Returning
**Do visitors come back?**: new visitors each week and how many came back in the following weeks (the darker the colour, the higher the %).

### Tab: Forms
List of forms: **Started**, **Sent**, **Gave up**, **Completed**. Click a row for **Field by field**: **Visits, Avg time, Re-visits, Left empty, Errors, Gave up here**. The field people give up on is named in the line at the top. Only field names are stored, not what was typed.

### Tab: Recordings
Session replay. Left list: filter **All / Frustrated / Converted**, each row has path, time, duration, device. Player on the right: **Play** / **Pause**, speed **1x / 2x / 4x**, "idle time is skipped". Below, **Recording summary** (in English only; the language option is gone; **Summarize visit**, **Explain this page**; AI or plain summary; typed text is never read). **Delete recording** (owner/admin).
If recording is off: "Session replay is off. Turn it on in Install & goals, then new visits are recorded."

### Tab: Experiments (A/B tests)
Section **A/B tests** ("Each visitor always sees the same version").
| Button / field | What it does |
|---|---|
| **New test** | `campaigns:edit`. Fields: **Name**, **Page** (path), **Goal** (like form_submit or "Goal: <your goal>"). |
| Variant A | The original page (no change). |
| Variant B, C, D (**Add a variant**, max 4) | Name, % of visitors (total must be 100; "Split adds up to N%"). Type: **Change this page** (selector + **Replace text** / **Hide it** / **Change link to**, max 10 changes) or **Send to another page**. |
| **Save test** | Creates a draft. |
| **Start**, **Pause**, **Stop** | Run, pause, end (on stop all visitors see the original; the numbers stay). |
| **Pick** (variant row) | Choose the winner; the test stops. |
| **Delete** | Only a Draft or Stopped test. |
Table: Visitors, Conversions, Rate, vs original, **Chance to be best**. A winner is declared only when one variant's chance of being best is high enough; the line at the top says so.
Changes only change text, hide elements or change links; they never add code.

### Tab: Install & goals
| Card | What it does |
|---|---|
| **Add it to the website** | Script snippet, **Copy code**, "Waiting for the first visit…" or "Receiving data". `data-require-consent` / `data-banner` for a cookie banner. |
| **Goals** | Max 20. **Add goal**: **Name**, type **Page** / **Event**, match (like `/thank-you`, `form_submit`). **Save goals**. |
| **Tag builder** | Enter the landing page URL, choose a platform, copy the address with UTM tags. |
| **Session replay** | Checkbox "Record visits on <domain>", **Share of visits recorded** (1–100%) + **Save**. Recordings are deleted after 30 days. People who do not give consent or use Do Not Track are not recorded. |
| **Automatic actions** | **Pause ads when their page breaks** (if the form stops sending or errors appear, campaigns that land on that page are paused) and **Client emails** (weekly email every Monday 9:00, max 5). |
| **Call tracking** | **Main phone number**, optional selector, **Tracking numbers** (**Add**), **Call log address** (**Make the address** / **Make a new address**; shown only once). |
| **Linked domains** | Your other domains (booking/checkout), max 10, **Add**, **Save**. |
| **Server-side tracking** | First-party path (like `/_a`) + Nginx / Cloudflare Worker / Vercel / Apache setup, proxy secret, server events secret, excluded referrers/IPs. |
| **Share with your client** | **Link name**, **Expires** (Never / 30 days / 90 days / one year), checkbox "Let the client mark leads good or bad…", **Create link**, **Copy**, **Turn off**. |
| **Remove this site** | **Remove site** (after confirm). Old data is no longer shown. |
Who: editing in all these cards needs `integrations:manage`; share links and remove are visible only to those who have that permission (for a Manager these cards are read-only/hidden).

**Note (for all of Site analytics):**
- Data appears only after the script is on the site and there are visits.
- Email/phone typed in a form is kept only as a one-way hash. Password and card fields are never read. Add `data-ashniva-ignore` and the form/field is skipped.
- Tabs fetch data only when you are on that tab, so a short loading state the first time is normal.

**Common problems:**
- "Waiting for the first visit…": the script is not in `<head>`, or cache/ad-blocker. Check the snippet again and open the site once.
- 0 in the funnel: the step path is wrong (`/pricing` vs `/pricing/`) or the event name does not match.
- Empty heatmap: no clicks on that path yet; widen the date range.
- No recording: turn on Session replay in **Install & goals**, keep Share % above 1.

---

## Public client link (/share/[token])

**What it is:** A read-only site analytics page for the client, with no login.
**Where to find it:** Link `https://<app>/share/<token>`. Made from Site analytics → **Install & goals** → **Share with your client**.
**Who can use it:** To make/turn off: `integrations:manage`. To view: anyone who has the link.

**How to use it:**
1. **Install & goals** → **Share with your client** → choose name and expiry → **Create link**. The link is copied automatically.
2. Send it to the client. They can choose **7 days / 30 days / 90 days** at the top.
3. To turn it off, press **Turn off** next to that link.

**What is on the screen:** Tabs **Overview**, **Ads & leads**, **Returning**, **Forms**, **Problems & speed**, and (if "Let the client mark leads good or bad" was on for the link) **Your leads**. In **Your leads**, each lead has **Good** / **Not good** and **Add note** / **Edit note** (max 500 characters). Name/contact stay hidden.

**Note:** Recordings, Live feed and individual leads are never shown. The header shows the agency's logo/name and colour. If the link is off/expired: "This link isn't available. It may have expired or been turned off. Ask the sender for a new one."

**Common problems:** Client sees "This link isn't available": it expired or was turned off; make a new link.

---

## Landing pages

**What it is:** Fast pages for ads, built from blocks, with a lead form. The lead comes into **Leads** with the source "Landing page" (with UTM and click id).
**Where to find it:** Manage → **Landing pages**. `/w/<workspace>/pages`. Editor: `/w/<workspace>/pages/<pageId>`.
**Who can use it:** Viewing: `data:view` (everyone). Create, edit, publish, domain: `campaigns:edit` (OWNER, ADMIN, MANAGER). Others see "A manager can make pages here."

**How to use it:**
1. Press **New page**. **Page name**, **Address** (leave empty and it is made from the name), **Tracked site (script, A/B tests, consent)**, **Start from** (**Lead form page** / **Blank page**). **Create page**.
2. The editor opens. Add blocks, edit, **Save**.
3. Press **Publish** (unsaved changes are saved first). The page becomes "Live".
4. Open the live page with **View** in the overview.
5. After changes, press **Publish changes**. To take it down, **Unpublish**.

**What is on the screen (Landing pages overview):**
| Button / tab / field | What it does |
|---|---|
| Table **Page / Status / Leads** | Status **Live** or **Draft**, "Unpublished changes" badge, count of form submissions. |
| **View** | Live page in a new tab (Live pages only). |
| **Pages address** + **Change** | The common address of your pages `/p/<address>/…`. Changing it breaks old links. |
| **Your own domain**: enter the host, **Add domain** | Your own domain (like offers.yourbrand.com). A CNAME is shown; copy **TXT name**, **TXT value**; verify with **Check TXT record** or **Check file**. Once verified, the badge is **Verified**. |
| **Home page** (domain row) | The domain's home page, from published pages. |
| **Remove domain** (trash) | Remove the domain. |
| **Forms and consent**: **Site**, **Abandoned forms** (Off / Our landing page forms / Landing page forms and the site's own forms), **Google Consent Mode v2** (Off / Ask in the EEA, UK and Switzerland / Ask everywhere) + **Copy snippet** | Catching unfinished forms and cookie consent. |
| **Abandoned forms** table + **Promote to lead** | People who typed a number/email but did not send the form; call them back, or make a real lead with **Promote to lead**. |

**Page editor (`/pages/<pageId>`):**
| Button / tab / field | What it does |
|---|---|
| **Save** / **Publish** / **Publish changes** / **Unpublish** / **View live** | Header buttons. "Not saved" badge when there are unsaved changes. A red message at the top when the content is wrong (publish/save blocked). |
| Tab **Blocks** | Block list: click = edit, **Move up**, **Move down**, **Remove block**. Add with the buttons below: **Hero**, **Text**, **Image**, **Features**, **Testimonials**, **FAQ**, **Form**, **Call to action**, **WhatsApp button**, **Call button**. |
| Block fields | Hero: Headline, Sub-headline, Image (upload or https link), Button text, Button link (`#form` goes to the form), Alignment. Features / Testimonials / FAQ: Heading + items (**Add**, **Remove**). WhatsApp: Button text, WhatsApp number (with country code), message. Call: Button text, Phone number. |
| Form block | **Fields** (Type: Name, Phone, Email, Choice list, Text, Consent checkbox, Hidden (from the address); **Key**, **Label**, **Placeholder**, **Choices**, **Required**), **Add field**, **Button text**, **Thank-you message**, **Or send people to (optional)**, and "Verify the phone number with a one-time code" (SMS or WhatsApp). Spam protection is always on. |
| Tab **Design** | **Brand colour**, **background**, **text**, **Font**, **Corners** (Square / Slightly rounded / Rounded). |
| Tab **SEO & tracking** | **Title in search and tabs** (70 chars), **Description** (200), **Share image**, **Hide from search engines (noindex)**, **Tracked site** + **Save**, cookie banner switch, **Google tag ID**, **Google Tag Manager ID**. |
| Tab **A/B test** | Link the page to a tracked site and publish it, then it runs. **Test name**, **Variant B** ("This page with a different heading or button" or "Another landing page"), **Share of visitors who see B**, **Start test** / **Save as draft**. Results are in Site analytics → **Experiments**. |
| **Preview** (**Desktop** / **Phone**) | Live preview, rebuilt 0.5 seconds after each change. Scripts do not run in it. |

**Note:**
- The A/B test tab stays empty until the page is linked to a tracked site and published.
- CLIENT/ANALYST see all fields disabled in the editor.
- Until verified, a domain stays "Not verified".

**Common problems:**
- **Create page** is disabled: make the name at least 2 characters.
- Publish does not work: read the red message at the top of the editor (for example, a wrong field).
- Domain is not verified: DNS changes take time; press **Check TXT record** again after a while.

---

## Reports (list)

**What it is:** Saved performance views. PDF/CSV export, schedule, or live link.
**Where to find it:** Analyze → **Reports**. `/w/<workspace>/reports`.
**Who can use it:** Viewing: everyone. Create, change, share, schedule: everyone except CLIENT. Email schedule needs **scheduled_reports** in the plan (Free trial, Growth, Agency; **not in Starter**).

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| **New report** | New report editor (CLIENT does not see it). |
| Report card | Name, "By <dimension> · <period>", metrics, badges (**weekly/daily/monthly** email, **shared**), "Updated ...". Click = open the report. |
| **Create your first report** | On an empty list. |
| **Analysis tools** (non-CLIENT only) | Cards: **Incrementality**, **Why did this change?**, **Search & GA4**, **Marketing mix model** (separate sections below). |

---

## Reports → New report and Report detail (editor)

**What it is:** You build and view a report on one screen: settings on the left, live preview on the right.
**Where to find it:** `/w/<workspace>/reports/new` and `/w/<workspace>/reports/<reportId>`.
**Who can use it:** CLIENT can only view (no settings card, Save, Share, Schedule; Export is shown).

**How to use it:**
1. Reports → **New report**.
2. Change the name at the top (**Report name**, at least 2 characters).
3. Choose **Metrics** chips (at least 1, max 10).
4. Choose **Break down by**, **Period**, **Trend chart**, and (if 2+ platforms) **Platforms**.
5. Turn the **Compare with previous period** switch on/off.
6. The preview updates on its own after 0.35 seconds. Press **Save report**.
7. Later: **Save changes**, **Export**, **Share**, **Schedule**, **Convert to dashboard**.

**What is on the screen:**
| Button / tab / field | What it does |
|---|---|
| **Metrics** | Spend, Impressions, Clicks, CTR, CPC, CPM, Conversions, Conversion value, CPA, ROAS, Conversion rate, Video views. |
| **Break down by** | Day / Platform / Campaign / Ad account. |
| **Period** | Last 7 / 14 / 30 / 90 days, Month to date, Last month. |
| **Trend chart** | Daily chart of one chosen metric, or **No chart**. |
| **Platforms** | Which platforms to include (all on = all). |
| **Compare with previous period** | Comparison with the previous period and % change. |
| **Delete report** | Confirm dialog: "Its email schedule and shared link stop working too. This can't be undone." |
| **Export** → **PDF**, **CSV (Excel)** | Download. |
| **Share** | Live public link dialog. |
| **Schedule** | Email dialog. |
| **Convert to dashboard** | Makes a dashboard from the report (the report stays as it is). You must save first; needs a plan with Dashboards and `dashboards:edit`. |
| **Save report** / **Save changes** | Enabled only when there are changes. |
| **Why did this change?** (above the preview) | The reason for a KPI change in a side sheet (section below). |
| Preview | KPI tiles, daily chart, breakdown table, Total row, "No data for this period." |

**Note:** If you leave the page without saving, you get an unsaved warning (on a new report, only if something changed).

**Common problems:**
- **Save** is disabled: the name has fewer than 2 characters or nothing changed.
- **Convert to dashboard** is disabled: **Save changes** first.

---

## Reports → Scheduling (Email this report)

**How to use it:**
1. Open a saved report → **Schedule**.
2. **Frequency**: Daily / Weekly / Monthly. For Weekly, **On** (day); for Monthly, **Day of month** (1–28); **At** (hour).
3. Type an email in **Recipients**, press **Add** (or Enter). A wrong email gives "Enter a valid email address".
4. **Save schedule**. The toast shows "Next email ...".
5. To send right away: **Send now** (when recipients are saved).
6. To stop: **Turn off**.

**Note:** Time is in the workspace timezone. A PDF is sent. If the plan has no scheduled reports (Starter), save/send gives an error.

**Common problems:** **Save schedule** is disabled = no recipients.

---

## Reports → Sharing (live link)

**How to use it:**
1. Saved report → **Share** → **Create link**. The link looks like `/r/<token>`.
2. Press **Copy** and send it to the client.
3. To stop: **Disable link**.

**Note:** Whoever opens the link needs no login. The report shows with branding and the numbers stay live. Deleting the report also turns off the link.

---

## Public report link (/r/[token])

**What it is:** A white-label report page for the client.
**Where to find it:** `https://<app>/r/<token>`.
**Who can use it:** Anyone who has the link.

**On the screen:** Agency logo/name, report name, dates ("compared with the previous N days"), KPI/chart/table, **Download PDF**, footer ("Prepared by ..." and "Updated ...").
**Note / problem:** "This report isn't available": the link was turned off or the report was deleted; make a new link.

---

## Reports → Why did this change?

**What it is:** Why a KPI changed, broken down by platform / campaign / ad set / ad.
**Where to find it:** Reports → **Analysis tools** → **Why did this change?** (`/w/<workspace>/reports/why`). There is also a **Why did this change?** button in the report editor's preview (side sheet), and links from some alerts.
**Who can use it:** `data:view` (everyone).

**How to use it:**
1. Choose the date range (top).
2. **KPI** dropdown: Cost per lead, Cost per result, Cost per click, ROAS, Click rate (CTR), Leads, Results, Revenue, Clicks, Spend.
3. Read the verdict line. Press **Explain in words** to get an AI/plain summary.
4. Look at the **What moved it, biggest first** list.
5. Choose the level from the **Breakdown** dropdown (platform, campaign, ad set, ad ...).

**What is on the screen:** KPI before / now (% change), **Spend now**, **Biggest path:**, **Breakdown** table (before, now, Effect, Own rate / budget mix), **Also worth checking** (tired ads, changes, tracking problems), seasonality note.
**Note:** All numbers come from your synced data. A "Check tracking" badge means tracking may be broken.

---

## Reports → Search & GA4

**What it is:** See Google Analytics 4 and Search Console together with ads: organic vs paid, top queries, branded split.
**Where to find it:** Reports → **Search & GA4** (`/w/<workspace>/reports/search`).
**Who can use it:** Viewing needs `data:view`. Google sign-in, choosing a GA4 property / Search Console site, sync, removing the link: `integrations:manage`. **Brand terms**: `campaigns:edit`.

**How to use it:** **Google account** → sign in with Google (read-only) → choose the **GA4 property** and the **Search Console site** → the import runs (daily sync). Type **Brand terms** separated by commas and save (for branded vs non-branded).
**On screen:** KPIs (**GA4 sessions**, **Organic vs paid**, **Search clicks**, **Average position**), **Top search queries**, **Top pages from search**, **Branded vs non-branded**, **Paid and organic overlap**, **GA4 vs the Ashniva tracker**.
**Note:** If the server has no Google keys, you see "Google Analytics import isn't switched on". Search Console runs 2–3 days behind.

---

## Reports → Marketing mix model (MMM)

**What it is:** A model's estimate of how much each channel (TV and print too) adds. This is a model, not a measurement.
**Where to find it:** Reports → **Marketing mix model** (`/w/<workspace>/reports/mmm`).
**Who can use it:** Viewing needs `data:view`. Run model and offline spend: `campaigns:edit`.

**How to use it:**
1. **Run the model** card: **Explain** (Leads (all sources) / Revenue (Shopify, offline sales, won leads)), **History** (Last 90–730 days). Press **Run model**.
2. The model runs in the background (about one minute). Status badge: queued / running / **Fitted ...** / **Not enough data**.
3. Look at the result. There is also a weekly auto refresh.
4. Add TV/print spend under **Offline channels**: **Channel**, **From**, **To**, **Total**, **Note**, **Add**. Then run the model again.
5. **Budget split suggestion**: **Daily budget**, **Min/Max** for each channel, **Suggest a split**.

**On screen:** KPIs (Leads/Revenue explained, **Base (would come anyway)**, **From media**, **Fit quality**), **What each channel adds**, **Actual vs model**, **Response curves**, **Budget split suggestion**, **Compared with attribution and incrementality**.
**Note:** It needs at least a few days of spend + results, and the spend has to go up and down, otherwise you see "Not enough data yet". The ranges are 80% bootstrap intervals.

---

## Reports → Incrementality

**What it is:** Would leads come even without ads? It is measured by switching ads off in some regions and keeping them on in the rest.
**Where to find it:** Reports → **Incrementality** (`/w/<workspace>/reports/incrementality`).
**Who can use it:** Viewing needs `data:view`. Creating/running tests and studies: `campaigns:edit`.

**How to use it:**
1. **New geo test** → **New geo holdout test**: **Name**, **Regions are** (city/state/country), **Test regions (ads off)**, **Control regions (ads keep running)** (type and press Enter), **First day**, **Last day**, **Compare with days before**, **Measure**, and **How the ads go off** (**Exclude the regions** / **Pause the campaigns** / **I'll do it myself**), choose the campaigns. **Save test**.
2. Open the test → **Start test**. While it runs: **Finish now** or **Stop and discard**. If it is scheduled: **Cancel**; otherwise **Delete**.
3. "What was done to each campaign" shows what the app did or what you have to do (manual steps).
4. The result shows **Lift from ads** and the verdict.
5. **Conversion lift studies**: **Add study** or **Import CSV** (the result of the platform's lift study, such as Meta Conversion Lift).

**Note:** Run it for 2–4 weeks. As soon as the test ends, the ads must be switched back on ("ads are back on" toast).
**Common problems:** **Save test** disabled: choose both test and control regions.

---

## Dashboards (list)

**What it is:** Dashboards of your own design: charts, tables and numbers on one page.
**Where to find it:** Analyze → **Dashboards**. `/w/<workspace>/dashboards`.
**Who can use it:** The plan needs the **dashboards** feature: Free trial, **Growth** (10 dashboards per workspace), **Agency** (50). **Not on Starter**: "Custom dashboards are on the Growth plan" + **See plans**. Viewing needs `data:view` (CLIENT sees only those that are published and have "Show in the client portal" on). Create/edit: `dashboards:edit` (OWNER, ADMIN, MANAGER, ANALYST). Share/Schedule: `dashboards:share` (OWNER, ADMIN, MANAGER).

**How to use it:**
1. Press **New dashboard**, or choose a card under **Start from a template**: **Blank**, **Ads performance**, **Lead ROI**, **Lead funnel**, **Website & leads**, **Calls**, **Client monthly report**. (Templates show when there are fewer than 3 dashboards.)
2. In the dialog choose **Name** and **Date range**, then **Create**. The editor opens.
3. Widgets whose data source is not in the workspace (for example no ad account is connected) are left out, and the dialog tells you first.

**What is on screen:**
| Button / tab / field | What it does |
|---|---|
| **New dashboard** | Start from blank. |
| **Your templates** | The team's saved templates; click a card = create from it; on hover, delete the template with the trash icon. |
| Dashboard row | Name, Draft or **Published v<N>** ("edits" if the draft has changes), **Client portal** badge, last updated. |
| Row menu (**...**): **Open**, **Edit**, **Duplicate**, **Copy to workspace…**, **Share…**, **Schedule…**, **Archive** | Share/Schedule are on when it is published and you have `dashboards:share`. **Copy to workspace…** shows only when there are other workspaces. **Archive** removes the dashboard from the list. |

**Note:** At the plan's limit: "This workspace can have N dashboards on your plan. Archive one or upgrade."
**Common problems:** **New dashboard** is not showing: your role does not have `dashboards:edit` (CLIENT).

---

## Dashboards → Viewer

**What it is:** The page for viewing a dashboard.
**Where to find it:** The dashboard's name in the list. `/w/<workspace>/dashboards/<id>`; published version: `?v=published`.
**Who can use it:** `data:view`; CLIENT sees only published dashboards marked for the portal.

**What is on screen:**
| Button / tab / field | What it does |
|---|---|
| Badge **Draft** / **Unpublished changes** | State. |
| **Schedule** / **Share** | When it is published and you have `dashboards:share`. |
| **Edit** | Opens the editor (`dashboards:edit`). |
| Line "You're viewing your draft. **See what viewers see**" / "You're viewing the published version; a newer draft exists. **View the draft**" | Switch between draft and published. |
| Filter bar | Date range preset, **Platform**, **Campaign**, **Lead source**, **Site** (those turned on in the editor), **Reset**. On a phone, a **Filters** button. |
| Page tabs | When the dashboard has 1+ pages. |
| Widget menu (**Options for <title>**) | **View as table**, **Download CSV**, **Download PNG**, **Edit widget**. |

**Note:** For CLIENT the date and filters are locked, they see exactly what was published: "Showing last 30 days · ...". Filters are saved in the URL (non-client).

---

## Dashboards → Edit / Builder

**What it is:** Drag-and-drop editor. Widgets and data on the left, the canvas in the middle, properties on the right.
**Where to find it:** **Edit** from the viewer or the list. `/w/<workspace>/dashboards/<id>/edit`.
**Who can use it:** `dashboards:edit`. On a small screen (smaller than a laptop) you see "Editing dashboards needs a larger screen".

**How to use it:**
1. Pick a widget from the left **Add** tab (one click = it goes on the canvas).
2. Drag on the canvas to move it, resize from the corner.
3. Select a widget and change its properties on the right.
4. You can also create a widget by clicking or dragging a field in the **Data** tab.
5. When nothing is selected, the right side shows **Dashboard settings**.
6. Autosave happens after 1.5 seconds ("Saving…", "Draft saved").
7. Press **Publish** (optional note: "What changed?").

**What is on screen:**
| Button / tab / field | What it does |
|---|---|
| **Back to dashboards** (arrow), **Dashboard name** | Go back, rename. |
| Status ("Unsaved changes", "Saving…", "Couldn't save", "Out of date", "Draft saved", "Saved · v<N> live") | The save state. |
| **Undo**, **Redo**, **Keyboard shortcuts** | Shortcuts: Tab (between widgets), arrow keys (move), Shift + arrows (resize), Delete, Cmd/Ctrl+D (duplicate), Cmd/Ctrl+C/V (copy-paste, on another page too), Cmd/Ctrl+Z, Esc, `?`. |
| **Save as template** | Into "Your templates", with a name + **Description (optional)**. |
| **History** | Version list, **Restore**, and **Discard draft changes** (back to published). Restore creates a draft; it goes live only when you publish. |
| **Preview** | Opens the viewer. |
| **Publish** / **Publish changes** | Publish dialog: "What changed? (optional)" → **Publish**. The team and share links see the published version. |
| Banner "This dashboard was changed in another tab…" **Reload theirs** / **Keep mine** | Conflict. |
| Banner "Your last change could not be saved." **Retry** | Save failed. |
| Left **Add** | Widgets: **Numbers** (Scorecard), **Charts** (Time series, Bar chart, Stacked bars, Pie / donut, Funnel), **Tables** (Table), **Content** (Text, Image, Divider). |
| Left **Data** | Sources (ads, leads, lead ROI, calls, site, offline sales ...) and their fields. A source that is not set up is grey, with the reason. |
| Page tabs (**Add page**, page menu: **Rename**, **Move left**, **Move right**, **Duplicate**, **Hide from PDF** / **Show in PDF**, **Delete**) | Max 10 pages. Double-click to rename. |
| Right (widget): **Title**, **Data source**, **Group by date** / **Group by**, **Date grain**, metrics, **Sort by**, **Order**, **Show at most**, **Compare with previous period**, **Filters** (field, is / is not / contains, values), **Ignore the platform filter**, **Duplicate widget**, **Delete widget** | The widget's query. |
| Right (display): **Number format**, **Style** (Line/Area), **Direction**, **Donut**, **Rows per page** (25/50/100), Text (markdown: `**bold**`, `# heading`, `- list`), Image (**Image link** https://, **Describe it**) | Look. |
| Right (**Dashboard settings**): **Default date range**, **Compare with** (Previous period / Same dates last year / Nothing), **Filters team members can use** (Platform, Campaign, Lead source, Site), **Chart colours** (Brand / Distinct colours / One colour), calculations and groupings | Settings for the whole dashboard. |

**Note:**
- Draft and published are separate. Whatever you change in the draft, viewers are not affected until you **Publish**.
- When you delete a widget, the toast offers **Undo**.
- On anything shared with clients, the date and filters stay as you published them (unless "Let viewers change..." is on in the share).

**Common problems:**
- "Out of date" / conflict: someone changed it in another tab. **Reload theirs** or **Keep mine**.
- A new widget was made from leads instead of "ads": no ad account is connected in the workspace.
- The edit page does not open: "You don't have permission to edit dashboards."

---

## Dashboards → Sharing and Email schedule

**What it is:** Show a published dashboard through a link without login, embed it, or email it as a PDF.
**Where to find it:** The list's row menu → **Share…** / **Schedule…**, or the **Share** / **Schedule** buttons at the top of the viewer.
**Who can use it:** `dashboards:share` (OWNER, ADMIN, MANAGER). Not ANALYST. The dashboard must be published. **Embed**: Agency plan (white_label).

**How to use it (link):**
1. Open **Share**.
2. If you want, turn on **Show in the client portal** (the workspace's clients will see it under Dashboards).
3. **New link**: **Type** (**Public link** / **Embed in a website (Agency plan)**), **Expires** (Never expires / In 7 / 30 / 90 days), **Password (optional)** (at least 6 characters).
4. For an embed, **Sites allowed to show it** (one address per line; other sites will see a blank frame).
5. Switches: **Let viewers change the date range**, **Let viewers use the platform filter**.
6. **Create link**. In the list: **Copy link**, **Copy embed code** (iframe), **Turn off**. The view count is shown.

**How to use it (email):**
1. Open **Schedule** → **Repeat** (Every day / week / month), **On** (day) or **On day**, **At** (hour), **Send to** (one email per line).
2. **Start schedule**. Later: **Save changes**, **Send now**, **Remove**.
3. **Send history** shows the status of each send (Sent / Failed / Skipped).

**Note:** The **published** version is always what is shown/sent, not the draft. The email is a PDF, in the workspace timezone.
**Common problems:** Share/Schedule are grey in the menu: the dashboard is not published yet.

---

## Public dashboard links (/d/[token] and /embed/[token])

**What it is:** `/d/<token>` is a public dashboard without login (if it has a password, the password comes first). `/embed/<token>` goes in an iframe on another website.
**Who can see it:** Anyone with the link. An embed works only on the sites you listed in **Sites allowed to show it**.

**On screen:**
| Button / field | What it does |
|---|---|
| **Password** + **Open dashboard** | Only when the owner has set a password. |
| Header (logo/name, **Download PDF**) | On `/d/`. An embed has no header. |
| Date range dropdown, **Platform** filter | Only when "Let viewers…" was on in the share. |
| "Showing the last N days at most." | A date range limit applies. |
| Page tabs, widgets menu (**Download CSV** and so on) | Same as in the viewer. |

**Extra embed options (added to the URL):** `?page=<id>` opens a particular page first, `?hideFilters=1` hides the filter bar.
**Common problems:** "This dashboard isn't available" = the link is turned off or expired. A blank embed = that site was not added to the allowed list.

---



# Part 4: Client work, Client portal and Platform admin
In the menu all of these are under the **Client work** group (sidebar). Each item is shown according to permission: a role without the permission does not see the item in the menu at all.

A short reminder of the roles (packages/shared/src/roles.ts):

| Permission | Who (role) |
|---|---|
| tasks:manage | OWNER, ADMIN, MANAGER, ANALYST |
| approvals:send | OWNER, ADMIN, MANAGER |
| approvals:override | OWNER, ADMIN |
| campaigns:edit | OWNER, ADMIN, MANAGER |
| client_health:view | OWNER, ADMIN, MANAGER |
| client_billing:manage | OWNER, ADMIN |
| workspaces:manage | OWNER, ADMIN |
| members:manage | OWNER, ADMIN |
| data:view | all roles (CLIENT too) |

The CLIENT role does not get the Client work pages for tasks/approvals. A client does their work in the **client portal** (at the end of this file).

---

## Client approvals

**What it is:** The agency sends its client creatives, ad copy, a campaign draft, a landing page or a budget change "for approval". The client approves it or asks for changes in the portal. Each send is one **version** (v1, v2...).

**Where to find it:** Client work → **Client approvals**. URL: `/w/<workspace>/approvals`. To open one approval directly: `/w/<workspace>/approvals?approval=<id>`. A media plan approval is sent from the **Media plan** page (see below).

**Who can use it:**
- Viewing the list, opening, writing comments/replies: tasks:manage (OWNER, ADMIN, MANAGER, ANALYST).
- **Send for approval**, **Send new version**, **Withdraw**: approvals:send (OWNER, ADMIN, MANAGER).
- The client portal must be on and this workspace has to be added to it (Settings → Client portal). Portal plan: Agency or Free trial (white-label feature). If the portal is off, a card saying "Clients approve in your white-label client portal..." appears at the top of the page and **Send** stays disabled.

**How to use it:**
1. Open Client work → **Client approvals**.
2. Press **Send for approval** at the top right.
3. Choose one under **What to send**: **Creatives**, **Ad copy**, **Campaign draft**, **Landing page**, **Budget change**. (Media plan does not appear here, it is sent from the Media plan page.)
4. Type a **Title** (required). For example "Diwali sale creatives".
5. Choose the item according to the type:
   - **Creatives**: under **Images and videos (x/10)**, click tiles to select up to 10. If the library is empty you see "Upload images or videos on the Creatives page first."
   - **Ad copy**: under **Copy options** fill in **Headline**, **Primary text**, **Description (optional)**. Up to 10 options with **Add option**. You can also add **Images (optional)**.
   - **Campaign draft / Landing page / Budget change**: choose the item from the dropdown (**Choose…**). If it is empty: "Nothing to send here yet." A budget change is the one waiting in Automations → Waiting for your approval.
6. If you want, fill in **Note for the client (optional)** and **Answer needed by (optional)** (date). If there is no answer by the date, the client gets a reminder every day.
7. Press **Send**. The client gets an email ("Sent. Your client was emailed a link to their portal."). The approval opens.
8. When the client answers, the status in the list changes. Open the approval (click the row) and read the comments.
9. If the client asked for changes, fix the item → open the approval → **Send new version** → (for creatives/copy, change the items) → write **What did you change? (optional)** → **Send version N**. The client sees a "What changed" list.
10. If you sent the wrong thing, open the approval → **Withdraw**. The client no longer sees it.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **Send for approval** (top right) | Opens the dialog for sending a new approval. Shown only to those with approvals:send |
| **Client portal settings** (in the warning card) | If the portal is off, takes you to Settings → Client portal. Only for those with org:update (OWNER, ADMIN) |
| Tabs **Open** / **Approved** / **All** | **Open** = still with the client or changes asked; **Approved** = done; **All** = everything (withdrawn too) |
| Row (thumbnail, title, kind, v, sent by, how long ago, comments) | Clicking opens the side panel (Sheet) |
| Badge **Overdue** | The answer date has passed |
| Badge **Published without approval** | Someone launched the draft without approval (override) |
| Status badge | **Waiting for client**, **Changes requested**, **Approved**, **Withdrawn** |
| Side panel: **Open the item** | Goes to the actual item: draft / landing page / automations |
| Side panel: **v1, v2...** buttons | To see older versions (only when there is more than 1 version) |
| Side panel: **What changed** box | What changed in this version from the previous one |
| Side panel: **Comments** | Thread. Under each comment **Reply** → **Send reply** / **Cancel**. Pins the client placed with comments show on the image as numbered circles |
| **Comment for the client** + **Comment** | Write a new comment; the client gets an email. A withdrawn approval has no box |
| **Send new version** | Dialog for sending a new version (title: **Send version N**) |
| **Withdraw** | Take the approval back (at once, does not ask to confirm) |
| Dialog **Cancel** / **Send** | Close / send. **Send** stays disabled while there is no title, no item is chosen, or the portal is off |

**Note:**
- A draft can be in only one open approval at a time. If you send it again: "This draft is already with the client. Send a new version of that approval instead."
- The client can answer only on the latest version. As soon as there is a new version, an answer on the old one is stopped with a "newer version" message.
- For a campaign draft approval: on the Publish step of the Campaign builder the draft stays blocked until the client approves. OWNER/ADMIN (approvals:override) can write a reason there under "Publish without the client's approval?" and launch. This goes into the activity log and the approval shows a **Published without approval** badge.
- When a client asks for changes, a HIGH priority task named "Changes requested: <title>" is created on the Tasks board automatically (assigned to the sender).
- Agency people can "preview" the portal, but only the real client can approve.

**Common problems:**
- **Send** disabled: the title is empty, no item/creative is chosen, or the portal is off. First turn the portal on in Settings → Client portal and add the workspace.
- "Clients approve in the client portal. Turn it on and add this workspace first": this is the same portal matter.
- The client did not get an email: they may have turned "Email me" off on the portal's Requests page, or their email is not in the portal list (Settings → Client portal → **Who can sign in**).
- A draft is not showing in the dropdown: only DRAFT/FAILED drafts of the Campaign builder show, and only builder ones (not the old type).

---

## Tasks

**What it is:** The team's work for this client on a board: the client's portal requests, changes asked for on approvals, and your own to-dos. 4 columns: **To do**, **In progress**, **Waiting on client**, **Done**.

**Where to find it:** Client work → **Tasks**. URL: `/w/<workspace>/tasks`. To open a task directly: `?task=<id>`.

**Who can use it:** tasks:manage (OWNER, ADMIN, MANAGER, ANALYST). Others see "Tasks are for your agency team".

**How to use it:**
1. Open Client work → **Tasks**.
2. New task: **New task** → type a **Title** (required) → fill in the other fields if you want → **Create task**. The side panel opens as soon as the task is created.
3. Click a card to open the task. Change the fields → **Save changes**.
4. To change the status, use the **Status** dropdown (no dragging on the board) and **Save changes**.
5. Comment: at the bottom of the panel, **Write a comment…** → **Comment**. If the task has "Client can see it", ticking **Visible to the client** shows the comment to the client, otherwise it stays internal.
6. To see your own work across the whole agency, open the **My tasks (all clients)** tab. Opening another client's task opens that client's tasks page.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **New task** | New task dialog (**New task**, "For <workspace>.") |
| Tab **<workspace name>** | Only this client's tasks |
| Tab **My tasks (all clients)** | All open tasks in your name, for every client. The card has a badge with the client's name |
| **Everything** / **Assigned to me** / **Client requests** | Only in the workspace tab. Filter: all / mine / those the client asked for from the portal |
| Card icons | Avatar = assignee; **high/urgent** badge = priority; **Request** = the client asked; eye icon = the client can see it; calendar date (red = overdue); comment and attachment counts |
| **Title** | The task's name (up to 200 characters) |
| **Details** | Full information (up to 5000 characters) |
| **Status** | To do / In progress / Waiting on client / Done |
| **Priority** | Low / Normal / High / Urgent |
| **Assignee** | A team member, or **Nobody yet** |
| **Due date** | Counted as the end of the day (23:59) |
| **Client can see it** (switch) | Shows on the portal's Requests page, with the status. Internal comments stay hidden |
| **Linked items** (expands) | Link a **Campaign**, **Creative**, **Campaign draft**. Click the badge in the panel to go there |
| **Files from the client** | Files the client attached with the request; click to open |
| **Save changes** | Saves the changes. Disabled if nothing changed |
| **Delete** | Delete the task ("Task deleted") |
| Comment thread | Each comment has a badge: **Client**, **Internal**, or **Visible to client** |

**Note:**
- Only OWNER/ADMIN can delete a task that came from a client's request. Others get "Only owners and admins can delete a client's request. Mark it Done instead." They should mark it **Done**.
- The client portal shows different status names: To do = "Received", Waiting on client = "Waiting on you".
- A client's request comes straight to this board and the team gets a notification.

**Common problems:**
- Empty board: "No tasks here". Client requests and approval changes arrive here; create your own to-dos yourself.
- The client cannot see a task: the **Client can see it** switch is probably off, or the workspace is not on in the portal.
- **Save changes** disabled: nothing was edited, or the title is empty.

---

## Time log (and costs)

**What it is:** A record of how many hours were spent on this client. From it the agency sees how much each client cost (for profit). Costs are shown only to OWNER/ADMIN.

**Where to find it:**
- Client work → **Time log**. URL: `/w/<workspace>/time`.
- For costs (OWNER/ADMIN): Client work → **Client billing** → **Time & costs** tab. There, below the **Time** card, is also the **Other costs** card.

**Who can use it:**
- Time log page: campaigns:edit (OWNER, ADMIN, MANAGER). ANALYST does not see it in the menu.
- A Manager sees/removes only their own time, and does not see cost.
- OWNER/ADMIN (client_billing:manage): everyone's time, the **Who** dropdown, the cost of each entry, and **Other costs**.

**How to use it:**
1. Open Client work → **Time log**.
2. Choose the **Date** (today's is filled in), **Hours** (steps of 0.25, from 0.25 to 24), and write the work in **What for (optional)**.
3. If OWNER/ADMIN want to log in someone else's name, choose the name from **Who** (default **Me**).
4. Press **Log**. "Time logged."
5. Remove a wrong entry with the bin icon on its row (**Remove entry**).
6. How far back to look: the **Since** dropdown at the top right (from this month to about 12 months back).
7. (OWNER/ADMIN) Other costs: Client billing → **Time & costs** → **Other costs**: fill in **Kind**, **Description**, **Amount**, **Month** → **Add**. If it applies every month, turn on **Every month**; if you want, give an **Until (optional)** month.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **Since** dropdown | From which month to show entries |
| **Who** (OWNER/ADMIN only) | In whose name to log the time |
| **Date**, **Hours**, **What for (optional)** | Entry details (note up to 300 characters) |
| **Log** | Save the entry |
| Row: date, name, note, hours, (cost) | OWNER/ADMIN also see the cost |
| **Remove entry** (bin) | Remove the entry |
| **Total for this period** | Sum of hours; **Cost** only for OWNER/ADMIN |
| **Other costs: Kind** | Tools & software / Freelancer / outsourced / Platform / card / forex fees / Other |
| **Other costs: Every month**, **Until (optional)**, **Add**, **Remove cost** | Add/remove a repeating cost |

**Note:**
- Cost = hours x that member's hourly cost rate (the team's "cost rate", which is set on the agency billing side). If no rate is set, the cost is 0.
- Time log gives a range of only up to 24 months.
- The cost rate is locked as it was at the time of the entry; changing the rate later does not change the cost of old entries.

**Common problems:**
- "No time logged in this period": move **Since** further back.
- **Log** disabled: Hours is 0 or empty.
- The cost column is not showing: it is only for OWNER/ADMIN.

---

## Meeting decks

**What it is:** A review deck for a client meeting (PowerPoint and PDF): results vs goals, channels, campaigns, top creatives, "what we changed", "what's next". The worker (background job) makes it.

**Where to find it:** Client work → **Meeting decks**. URL: `/w/<workspace>/decks`.

**Who can use it:** client_health:view (OWNER, ADMIN, MANAGER).

**How to use it:**
1. Open **Meeting decks** → **New deck** (or **New deck** on the empty page).
2. **Review**: **Monthly review** or **Quarterly review**.
3. **Any day in the month** / **Any day in the quarter**: pick any date. If left empty, the last full month/quarter is used.
4. **Language**: **English**, **Hindi**.
5. Press **Make deck**. "Making your deck. It shows here when it's ready."
6. The row badge goes **Queued** → **Making it** → ready. When ready, **PowerPoint** and **PDF** download buttons appear.
7. To show it to the client, turn on the row's **In portal** switch. The client will see the PDF/PowerPoint on the portal's **Reviews** page.
8. To delete it, use the bin icon (**Delete <title>**).

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **New deck** | New deck dialog (**New meeting deck**) |
| **Review**, **Any day in...**, **Language** | The deck's type, period and language |
| **Make deck** / **Cancel** | Make it / close |
| Badge **Queued** / **Making it** / **Failed** | State. On **Failed**, red error text is shown |
| **In portal** (switch) | Show/hide it in the portal's Reviews. Only on a ready deck |
| **PowerPoint**, **PDF** | Download (only the button for a ready file shows) |
| Bin | Delete the deck (does not ask to confirm). Not shown while it is being made |

**Note:**
- The "What's next" slide uses the same AI summary as client updates (uses AI tokens; without AI, template text).
- Making a deck takes about ~1 minute.

**Common problems:**
- **Failed**: read the error text; make a new deck again.
- The client cannot see the deck: **In portal** is off or the workspace is not on in the portal.

---

## Media plan

**What it is:** Where the month's budget will go (lines by platform/campaign), how many leads/what CPL/ROAS are expected, and how actual spend is tracking against the plan (pacing).

**Where to find it:** Client work → **Media plan**. URL: `/w/<workspace>/media-plan`.

**Who can use it:**
- Viewing: data:view (everyone, CLIENT too, but read-only).
- Plan save/copy/restore/delete, **Show on the client portal**, **Set goals from the plan**: campaigns:edit (OWNER, ADMIN, MANAGER).
- **Send for approval**: approvals:send (OWNER, ADMIN, MANAGER) and the portal on.

**How to use it:**
1. Open **Media plan**. Choose the month under **Month** at the top.
2. If there is no plan, the editor opens directly ("Add a line per platform, campaign group or objective."). If you want it like last month, **Copy last month**.
3. Add lines with **Add line**. In each line:
   - Name (for example "Meta – Leads"), **Platform** (**Any** or a connected platform), **Objective** (**Leads**, **Sales**, **Traffic**, **Awareness**, **Engagement**, **App installs**, **Other**).
   - **Budget (INR)**, **Planned leads**, **Cost per lead**, **ROAS (×)** (fill in one of planned leads and cost per lead, and the other is calculated and shown in the placeholder).
   - **Starts (optional)**, **Ends (optional)** (flight dates).
   - Campaign button (**Pick campaigns** / "All other <Platform> campaigns" / "N campaigns"): choose this line's campaigns. If you choose none, the line counts that platform's campaigns that no other line has taken.
4. **Notes and alerts**: **Notes for the client (optional)**, **Pacing alerts** switch, **Alert when a line is off by more than** (10/15/20/25/30%), and the checkbox **Also set this month's goals (spend, leads, cost per lead, ROAS) from the plan**.
5. Press **Save plan** (first time) or **Save version N**. Each save keeps the old one in version history.
6. After saving, the **Pacing** view opens. The **Plan** / **Pacing** toggle is at the top (once a plan exists).
7. To show it to the client: right side **Client** card → turn on **Show on the client portal**. To send for approval: **Send for approval** → optional **Note** → **Send**.
8. To see an older version: **Versions** card → **View** → if you want, **Restore as a new version**.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **Month** | Which month |
| **Pacing** / **Plan** | Pacing = actual vs plan; Plan = editor |
| KPI: **Budget**, **Spent so far**, **Pace**, **Month end at this rate** | Total budget, spend so far, % of "how much it should be by now", month-end spend at this rate |
| **Set goals from the plan** (in the warning) | If the plan and Goals differ, sets the month's goals to match the plan |
| **Pacing by line** table: **Line**, **Spend vs budget**, **Pace**, **Month end**, **Needed / day**, **Leads**, **Cost / lead**, **Status** | The numbers for each line. The tick on the bar = "should be here by now" |
| Status badge | **Not started**, **Too early to tell**, **On track**, **Under-pacing**, **Over-pacing**, **Flight ended**, **No budget** |
| Badge **Behind** | Leads are behind the plan |
| **Edit plan** | Open the plan editor |
| "Not in any line: ..." | Spend/leads that did not fall in any line |
| **Copy last month** | Last month's plan (only when there is no plan) |
| **Add line**, bin (**Remove line N**) | Add/remove a line |
| **Show on the client portal** | The client sees each line's budget and spend so far; campaign names stay hidden |
| **Send for approval** | Creates a client approval (kind: Media plan). After that, "Approval: <status> · Open" shows here |
| **Versions** → **View** → **Restore as a new version** | See/bring back older versions (keeps up to 50 versions) |
| **Delete this month's plan** | Delete the plan and versions (the browser asks to confirm) |

**Note:**
- Pacing counts up to "full days" (today's partial day is not counted).
- Pacing alerts go to OWNER/ADMIN/MANAGER once a day, and the same line is alerted again after 3 days.
- After you save the plan, the client version under approval stays the old one. To send the new one, use **Send new version** from **Client approvals**.
- If any line's name is empty, save stays disabled.

**Common problems:**
- **Send for approval** disabled: the portal is off (the card says so).
- "—" in Pacing: that line's budget is 0 or its dates have not started yet.
- If no ad account is connected, the platform dropdown has only **Any**; connect one in Integrations first.

---

## Playbooks

**What it is:** Save the agency's "way of setting up a client" once (drafts, rules, routing, landing pages, settings), then apply it to a new client. The client's name/city/website/budget become placeholders.

**Where to find it:** Client work → **Playbooks**. URL: `/w/<workspace>/playbooks`. Playbooks belong to the whole agency (organization), not just this workspace.

**Who can use it:** workspaces:manage (OWNER, ADMIN).

**How to use it:**
1. Go into a well set-up client workspace → **Playbooks** → **Save from <workspace>**.
2. **Save as**: **A new playbook** or "New version of <existing>". For a new one, **Name** (at least 2 characters) and **Description (optional)**; for a version, **What changed (optional)**.
3. Tick what to take: **Campaign drafts**, **Automation rules**, **Landing pages and forms**, and under **Settings**: **Lead routing and SLA**, **Conversion settings**, **Alert settings**, **Client update settings**, **Onboarding template**.
4. **Turn these into placeholders**: **Client name**, **City**, **Website**, **Landing page address**, **Monthly budget**. Wherever what you type appears in the text, it becomes {{placeholder}}.
5. Press **Save N item(s)** ("Playbook saved.").
6. To apply it, on a card **Apply** → choose the **Client workspace** → (for your own playbook, the **Version**) → fill in **Client details** → **Preview**.
7. The preview shows the state of each item. You can leave some out with the checkbox. If the name already exists, under **Same name already there** choose **Skip it** or **Add with a new name** (for some items "Replace theirs" also appears).
8. Press **Add N item(s)**. Everything arrives as a draft or turned off. The Done screen has an **Open** link for each item. Check them yourself, then turn on/publish.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **Save from <workspace>** | Save this workspace's setup into a playbook |
| **Your library** | Playbooks you made |
| **Starters** | Ready playbooks given by Ashniva (badge **Starter**) |
| **Copy to library** (on a Starter) | Make your own copy of the Starter |
| **Apply** | Apply to a workspace |
| **Details** | Side panel: **What's in it**, **Versions**, **Applied to** |
| Details: checkbox + **Remove N as a new version** | Make a new version with items removed (your own playbooks only) |
| Details: **New version from a workspace** | Save a new version from a workspace |
| Details: **Delete playbook** | Delete (browser confirm). On workspaces where it was already applied, that work stays |
| Apply: **Preview**, **Back**, **Add N item(s)**, **Done** | Buttons for steps 1, 2, 3 |
| Preview badges | **Create**, **Create with a new name**, **Replace**, **Skip**, **Can't add**, **Left out** |

**Note:**
- Ad accounts, images, contacts and live campaigns do not go into a playbook.
- Rules arrive turned off, pages unpublished, drafts as drafts. Nothing goes live by itself.
- If client details are left empty, they are taken from the workspace (name, city, this month's budget goal). If a required detail is not found, a red error appears.
- If an item says "Can't add", the reason is written in the row.

**Common problems:**
- **Save** disabled: nothing is ticked or the new name has fewer than 2 characters.
- "No builder drafts in this workspace.": a playbook takes only Campaign builder drafts.
- Red text like a 422 error on Preview: a required client detail (such as **Client name**) is not filled in.

---

## Client health

**What it is:** A 0-100 score for each client, the reasons for it, and the client's feedback (NPS). The worker calculates the score every day.

**Where to find it:** Client work → **Client health**. URL: `/w/<workspace>/health` (this client's detail: `?tab=client`).

**Who can use it:** client_health:view (OWNER, ADMIN, MANAGER). The same people can change settings and send surveys.

**How to use it:**
1. Open **Client health**. Two buttons: **All clients** and this workspace's name.
2. **All clients**: 4 tiles at the top (**Healthy** 70+, **Watch** 45-69, **At risk** below 45, **Agency NPS**), a table below, worst client first. Click a name to open its detail.
3. The tab with the workspace name: that client's score, "Why this score", a 90-day chart, owner/survey settings, feedback.
4. If you need the score now, **Refresh now**. (Use this too if it says "Not scored yet" the first time.)
5. In the **Account owner and feedback survey** card choose the **Account owner** and, if you want, turn on **Send the survey on a schedule** (**How often**, **Day of the month**) → **Save**.
6. To send a survey at once: **Send survey now**. "Survey sent to N people (M already answered this month)".

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **All clients** (tab) | Table of all clients |
| <workspace name> (tab) | Only this client's detail |
| Table: **Client**, **Score**, **Level**, **7 days**, **Trend**, **Main reason**, **Owner**, **NPS**, **Last rating** | One row per client |
| **Agency NPS by month** chart | Each month's NPS (promoter % minus detractor %) |
| KPI: **Health score**, **NPS (120 days)**, **Average rating** | This client's numbers |
| **Why this score** table: **Part**, **Weight**, **Part score**, **Points lost**, **What we saw** | The score's 8 parts (Results 25, Spend pacing 10, Client responsiveness 15, Invoices 15, Feedback (NPS) 15, Overdue tasks 5, Onboarding 5, Connections and sync 10). A part that does not apply is removed and the rest are scaled |
| **Refresh now** | Calculate the score now (no alert is sent; not more than 20 times in a short while) |
| **Last 90 days** chart | Score history; green line 70, red line 45 |
| **Account owner** | Who gets health alerts and low-rating tasks. **Not set (owners and admins)** = goes to OWNER/ADMIN |
| **Send the survey on a schedule** (switch), **How often** (**Every month** / **Every 2 months** / **Every 3 months** / **Every 6 months**), **Day of the month** (1-28, 10:00 in the morning, workspace time zone) | Auto survey |
| **Who gets it** | Who the survey will go to (contacts in Settings → Client updates or portal clients). If "Nobody yet", **Send survey now** is disabled |
| **Send survey now**, **Save** | Send now / save settings |
| **Feedback** table (**Round**, **Sent**, **Answers**, **Average**, **NPS**) and recent ratings | Each round's answers. On a rating of 6 or less, an **Open task** link that opens the account owner's task |
| **How the score is weighted** | Those weights, the same for all clients |

**Note:**
- Levels: **Healthy** 70+, **Watch** 45-69, **At risk** below 45. When the level gets worse or drops 10 points in a week, the account owner gets an alert (with a 3-day gap).
- Survey question: "How likely are you to recommend us?" 0-10. 0-6 detractor, 7-8 passive, 9-10 promoter. A low rating (0-6) creates a task for the owner.
- Someone who already answered this month is not sent the survey again.
- The table at the top of the page shows only the clients you are able to open.

**Common problems:**
- "No clients yet": no score yet; the worker runs daily, or press **Refresh now** in the detail.
- **Send survey now** disabled: no recipient. Add a contact in Settings → Client updates or invite the client to the portal.
- Survey link closed: the link works for 21 days.

---

## Team workload

**What it is:** The team's work across all clients: how many open and overdue tasks each person has, hours vs capacity, and giving tasks to someone else.

**Where to find it:** Client work → **Team workload**. URL: `/w/<workspace>/workload`. The data is for the whole agency.

**Who can use it:**
- Viewing: tasks:manage (OWNER, ADMIN, MANAGER, ANALYST). They see tasks only for the clients they work on.
- Hours, capacity, cost: OWNER/ADMIN only. Others see this line below: "Hours, capacity and cost are for owners and admins."
- Changing capacity: members:manage (OWNER, ADMIN).

**How to use it:**
1. Open **Team workload**. Default: this week, **People** view.
2. To change the week, **Previous week** / **Next week** (< >). For more than one week, the **Weeks** dropdown (**1 week**, **2 weeks**, **4 weeks**, **8 weeks**).
3. **People** = one row per person. **By client** = a person x client grid; the darker the colour, the more open tasks; red number = overdue.
4. To share out someone's work: **Tasks** on the row (or click the row in By client) → under each task choose a new person from the dropdown. The least busy people come first in the list. "Task moved."
5. To change someone's weekly capacity (OWNER/ADMIN): the pencil icon next to **Hours vs capacity** → **Hours a week** (0-80) → **Save**.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| < > (**Previous week**, **Next week**) | Change the week |
| **Weeks** | A range of 1, 2, 4 or 8 weeks |
| **People** / **By client** | Table view / grid view |
| KPI: **Open tasks**, **Overdue**, **Unassigned**, **Hours logged** (OWNER/ADMIN) or **Team** | The summary at the top |
| Table: **Person**, **Open**, **Overdue**, **Due this week**, **Done**, **Clients**, **Hours vs capacity**, **Cost**, **Load** | The numbers for each member. **Hours vs capacity** and **Cost** only for OWNER/ADMIN |
| **Load** badge | **Free**, **Light**, **Healthy**, **Busy**, **Overloaded** |
| **Tasks** button | Panel of that person's open tasks (disabled when there are 0 open tasks) |
| Pencil (**Weekly capacity of <name>**) | Change the weekly hours (default 40) |
| A cell in the By client grid | On hover, "<client>: N open, M overdue, X h" |
| Panel dropdown | Give the task to someone else or set **Nobody** (it is the same update as on the task board, and goes into the audit log) |

**Note:**
- Capacity in the table is for the whole range (weeks x hours); the setting is per week.
- Load is worked out from hours (for OWNER/ADMIN, above 110% = Overloaded) or from the number of tasks (3 overdue or 20 open = Overloaded).
- Hours come from Time log; if time logs are not filled in, hours show as 0.

**Common problems:**
- "No team members yet": add the team in Settings → Members.
- The capacity pencil is not showing: only OWNER/ADMIN see it.
- **Tasks** disabled: there is no open task in that person's name.

---

## Client onboarding (agency side)

**What it is:** Adding a new client: one click creates the client's workspace + checklist and gives a branded link to send to the client. The client opens the link and fills in business details, goals, brand kit, ad account access, tracking code and so on. You see each client's progress here.

**Where to find it:** Manage → **Client onboarding**. URL: `/w/<workspace>/onboarding`. (It is not in the Client work group, it is in the **Manage** group.)

**Who can use it:** workspaces:manage (OWNER, ADMIN). The plan must be active (no changes on a read-only plan).

**How to use it:**
1. Open **Client onboarding** → **Add client**.
2. Fill in: **Client / brand name** (required), **Website (optional)**, **Contact name**, **Contact email**, **WhatsApp number (optional)** (with country code), **Template**, **Currency**, **Time zone**.
3. Tick the **Required steps** (Business details, Goals, Brand kit, Competitors, Ad account access, Website tracking). Under **Ad platforms to get access to** choose the platforms you need. Choosing a template fills these in automatically.
4. If there is a contact email, keep **Email the link to the contact now** ticked.
5. Press **Create client**. The "<client> is ready" screen: link, **Copy**, message (**Copy message**), **Share on WhatsApp**, **Open workspace**, **Done**. The link works for 30 days.
6. The **Clients** tab shows each client's progress bar and "You: ..." (your work) / "Client: ..." (the client's work). Click a row to open the detail panel.
7. In the detail panel: send/renew/revoke the link, **Mark done** / **Reopen** / **Skip** steps by hand, ad account access status (**Check now**), and see everything the client gave.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| Tabs **Clients** / **Templates** / **Access & terms** | Client list / checklist templates / the agency's own ids and terms |
| **Add client** | New client dialog |
| Client row | Name, contact, progress bar (done/total), badges **Complete**, **Link revoked**, **Link expired** |
| Panel: **Email link** (or **Send reminder** once something has been done) | Email to the client |
| Panel: **New link** | A new link; the old one stops working |
| Panel: **Revoke link** | Turn the link off |
| Panel: **Automatic email reminders** (switch) | Auto reminders (max 5, needs the contact's email) |
| Panel **Steps**: **Mark done**, **Reopen**, **Skip** (skip only for an optional step) | Change a step's state by hand |
| Panel **Ad account access**: **Check now** | Check platform access again |
| Access status text | Not started / Request not sent / Request sent, waiting for the client / Access granted / Connected to this workspace / Declined / API request failed: client follows manual steps / Client says it's done: confirm |
| Panel **What the client gave** | Business, goals, colours/fonts, files, competitors, tracking status, acceptance of terms |
| **Open workspace** | To the Overview of the client's workspace |
| **Remove checklist** | Remove only the checklist (the workspace and the data the client gave stay, the link is turned off) |
| **Templates** tab: **New template**, **Edit**, bin, **Use for new clients by default** | A saved set of steps + platforms |
| **Access & terms**: **Meta Business ID**, **Meta login that sends partner requests**, **Google Ads manager account (MCC) ID**, **Google login with access to the MCC**, **Agency email for manual access**, **Remind clients every (days)**, **Terms (optional)**, **Or a link to your terms (https)**, **Save** | The agency's own ids. If you choose a login, access requests are sent from it; if "Not set (clients follow manual steps)", the client follows the steps by hand |

**Note:**
- If you fill in terms, a step to accept the terms is added for every client automatically (name + tick; time and IP are recorded).
- Changing a template does not change the steps of clients already started.
- Access for LinkedIn, Microsoft, TikTok, Snapchat, Pinterest, X, Reddit, Amazon and Quora is always manual (the client adds the agency email as a user in their own platform). Only Meta and Google go through the API.

**Common problems:**
- "Link expired": press **New link** and send the new one.
- **Email link** is not showing: no contact email is filled in, or the link is revoked/expired.
- **Create client** disabled: no required step is ticked.

---

## Client onboarding page (for the client): `/onboard/<token>`

**What it is:** The link the client receives. No login needed. It appears with the agency's logo and colour. Whatever you fill in is saved at once; you can come back through the link.

**Where to find it:** The link `/onboard/<token>` sent by the agency (also works on the agency's portal domain).

**Who can use it:** Whoever has the link. The link works for 30 days. If it is revoked or expired, "This link isn't valid any more" is shown.

**How to use it (for the client):**
1. Open the link. At the top you see "Welcome, <name>" and a progress bar. The list of steps is on the left.
2. **Business details**: **Business name**, **Website**, **Industry**, **City**, **Country**, **Time zone**, **Currency**, **GSTIN (optional)**, **Legal name for invoices (optional)**, **Billing email (optional)**, **Billing address (optional)** → **Save and continue**.
3. **Goals**: **Monthly ad budget**, **Leads per month**, **Target cost per lead**, **Target ROAS (×)**, **Anything else? (optional)**.
4. **Brand kit**: with **Upload**: Logo (up to 3), Product photos (30), Brand guidelines (3), Font files (6). **Add colour** (up to 8), **Fonts**, **Brand guidelines or notes**.
5. **Competitors**: rows with **Name**, **Website**, **Notes** (up to 20), **Add another**. To skip: **We'd rather skip this**.
6. **Ad account access**: for Meta, **Ad account ID** and **Facebook Page ID (optional)**, for Google, **Google Ads customer ID** → **Send access request**. Then accept the request in Meta/Google (the steps are written on the page). For other platforms, follow the steps and tick **I've done this**. See the status with **Check access**.
7. **Website tracking**: copy the code (**Copy code**), put it in the website's head or in Google Tag Manager, then **Check install**. If a developer added it, **My developer added it; tell the agency**.
8. **Terms** (if the agency set them): **Your full name** + tick → **Accept terms**.
9. When everything is done: "All done, thank you!". For changes, write to the agency.

**What is on screen:** the steps above cover the buttons of each screen. The header has the agency's logo/name and "Need help? <email>".

**Note:** Files have size/type limits (logo 5 MB, product photo 15 MB, guidelines 20 MB, font 5 MB). Once you accept the terms you cannot change that.

**Common problems:** "Add your website in Business details first": the tracking code appears only when the website is filled in. Meta request "Waiting for you to accept": accept it in Meta Business settings → Requests.

---

## Client updates and feedback links

**What it is:** A short weekly/fortnightly/monthly update for the client (what happened, why, what's next) by email and WhatsApp, written from real numbers. It comes with the month's goals, milestone alerts, and preview/test. A feedback (0-10) link also goes with the update (from Client health).

**Where to find it:** Settings → **Client updates**. URL: `/w/<workspace>/settings/client-updates`. Feedback survey link: `/feedback/<token>` (the client gets it by email).

**Who can use it:**
- Page: campaigns:edit (OWNER, ADMIN, MANAGER).
- Plan: one with scheduled_reports (Growth, Agency, Free trial). Otherwise an upgrade card is shown and only the **Monthly goals** card stays open.

**How to use it:**
1. In **Contacts**, add name + email and/or WhatsApp with **Add a contact** (up to 10). If there are no contacts, a **Use the website weekly email list (N)** button may also appear.
2. **Channels**: **Email** and/or **WhatsApp**. For Email you can choose **Attach a PDF report (optional)**. For WhatsApp fill in **Send from**, **Template name**, **Template language** (the template text is given on the page under "The template to create in WhatsApp Manager").
3. **Schedule and language**: **Weekly** / **Every 2 weeks** / **Monthly**, day, **Time**, **Language** (**English**, **Hindi**).
4. **Before it goes out**: **Review first** (the update waits for your review) or **Send automatically**.
5. In **Milestone alerts** tick what you want: **Campaign went live**, **80% of the monthly budget spent**, **Goal reached**, **Big sale or lead spike**.
6. Turn on the **Send updates on a schedule** switch at the top → **Save client updates** at the bottom.
7. In the **Monthly goals** card fill in **Leads**, **Cost per lead**, **ROAS**, **Revenue**, **Spend budget** → **Save goals**. (Empty = no such goal.)
8. **Preview and test**: **Preview** (shows it), **Send a test to me**, **Write one now for review**.
9. In review mode, when an update arrives, a **Waiting for your review** card appears at the top of the page: edit **Email subject** and **Update** → **Send to client** or **Discard**.
10. **History** shows every update/alert/test and the state of every message (Sent / Delivered / Read / Failed). Click a row to see the text.

**What is on screen:**

| Button / tab / field | What it does |
|---|---|
| **Send updates on a schedule** | Schedule on/off. Below it "Next one: ..." |
| **Contacts**: Name, Email, WhatsApp, **Remove contact N** | Who it goes to |
| **Channels**: **Email**, **WhatsApp** | By which route |
| **Link in every update** | The link that goes in the update (client portal > shared report > website share link). If there is none, a WhatsApp update cannot be sent |
| **How often** (Weekly / Every 2 weeks / Monthly), **Day** / **Day of the month**, **Time**, **Language** | Schedule. Weekly = the last 7 days, 2 weeks = the last 14 days, Monthly = the previous calendar month |
| **Review first** / **Send automatically** | Review before sending, or send directly |
| **Milestone alerts** | Go at once (no review), each event once, not more than 3 a day, at least 2 hours apart, between 9:00 and 21:00 |
| **Save client updates** | Save settings |
| **Waiting for your review** card: **Discard**, **Send to client** | Updates in review mode. If the text has numbers that are not in the data, a yellow warning appears (it does not block) |
| **Monthly goals**: 5 fields, **Save goals** | Goals; progress shows in the client portal and in updates |
| **Preview and test**: **Write one now for review**, **Send a test to me**, **Preview**, **Test WhatsApp number (optional)** | Checking |
| **History** | All past updates |

**Note:**
- The app calculates the numbers; the AI only writes the words. If the AI makes up a number, it is caught and plain template text is used instead. Using AI spends AI tokens; without AI, template text.
- For the feedback survey: the `/feedback/<token>` link is in the email (one-click links for 0-10). When the client presses a number, the answer is saved, then they can write a comment. The link works for 21 days and the answer can be changed until then. Sending/scheduling the survey is done from the Client health page.
- The WhatsApp number has to be added in Leads → Routing → **WhatsApp Business numbers**.

**Common problems:**
- "No WhatsApp number is connected": add a number in the place above.
- The update did not go: open the Failed/Partly sent row in History, each contact's error is written there.
- The review card did not appear: **Review first** is not chosen or the schedule is not on; make one with **Write one now for review** and check.

---

## Client portal (as the client sees it)

**What it is:** The client's branded portal on the agency's own domain (such as reports.agency.com): results, approvals, requests, dashboards, changes, reviews and invoices. It shows the agency's logo, colour and name. Set up from the agency side: Settings → **Client portal** (portal on, domain verify, workspace on + choosing cards, inviting clients).

**Where to find it:** `/` on the agency's verified portal domain (internally `/portal/...`). These pages do not work on the main app's address (the API returns "This client portal isn't available.").

**Who can use it:**
- People who are members of the agency and can see at least one portal-on workspace (clients in the CLIENT role, only their assigned workspaces). Agency people can also sign in to "preview", but cannot approve.
- The portal works only on the agency's Agency plan or Free trial; if the agency's account is locked, the portal is off ("This portal isn't available").

**How to use it (for the client):**
1. Open the portal address → **Sign in to <app name>**.
2. With a password: **Email** + **Password** → **Sign in**. Or **Email me a sign-in link instead** → **Email** → **Email me a sign-in link**. Press the button in the email; the link works once and expires in 15 minutes. (Both methods show only when the agency has turned both on.)
3. On a wrong email/password: "Incorrect email or password." The same answer appears even if the email is not a client's (the portal does not reveal who is a client). After too many tries: "Too many attempts. Please wait a few minutes and try again."
4. When coming through a link, "Signing you in…" shows for a moment, then the dashboard. If the link is bad: "This link didn't work" + **Back to sign in**.
5. Top menu: **Dashboard**, **Dashboards**, **Approvals**, **Requests**, **What we changed**, **Reviews**. With more than one workspace, a **Workspace** dropdown. **Sign out** to leave.

### Portal: Dashboard (home)
- **Period** buttons **7d** / **30d** / **90d**.
- Only the cards the agency turned on are shown: **Ad spend**, **Leads** ("N good · M won"), **Cost per lead**, **Revenue from leads**, the **Lead ROI by campaign** table, **Website** reports (tabs **Overview**, **Ads & leads**, **Returning**, **Forms**, **Problems & speed**), **Your leads**.
- **This month's goals** (if the agency set goals), **Media plan · <month>** (if the agency shared it), **Invoices** (if any have been made).
- **Your leads**: on each lead, **Good** / **Not good** and **Add note** / **Edit note** (name/contact stay hidden). This tells the agency which leads were good.
- **Invoices**: **Number**, **Date**, **Due**, **Amount**, **Balance**, **Status**, **PDF** download. **Pay by UPI** / **Bank transfer** details; on mobile, **Open in your UPI app**.
- If nothing has been shared: "Nothing to show yet".

### Portal: Dashboards
- The dashboards the agency shared (**Dashboards** shows in the menu only when there is at least one). Click a card.
- On a dashboard: the date range chosen by the agency, page tabs (if there are several pages), **Download PDF**, CSV for each widget. The client cannot apply their own filters.
- "This dashboard isn't available": the agency stopped sharing it.

### Portal: Approvals
- List: waiting ones first. Each row: title, kind, version, when, "by <date>", **Overdue** badge, status (**Needs your approval**, **Changes requested**, **Approved**).
- Open a row: the item is shown (images/video, ad copy, a draft as the ads will look, landing page frame, budget table, media plan table), **What changed** (what changed in the new version), **Version N** buttons (older versions).
- On the right, **Your answer**: write **Your comment** →
  - **Approve version N**: approve.
  - **Request changes**: you must write a comment first, then this button works.
  - **Just comment**: only a comment, no decision.
  - **Pin on image** on an image → click the image to place a numbered pin (**Move pin**, **Remove pin**). The pin goes with the comment.
- **Conversation** has the agency's answers; **Reply** on each comment.
- If you open an older version: "You're looking at an older version. Answer on the latest one."
- As soon as you approve: "Approved. Your agency has been told." On Request changes: "Sent. Your agency will make the changes and send a new version."
- If a member of the agency is previewing: "You're previewing the portal. Only the client can approve."
- "This approval isn't available": it was withdrawn or belongs to another account.

### Portal: Requests
- **New request** → **What do you need?** (title), **Details**, **Priority** (Low/Normal/High/Urgent), **Needed by (optional)**, **Attach files** (images, PDF, TXT, CSV; up to 5 files, each up to 10 MB) → **Send request** (or **Cancel**). "Request sent. Your agency has been told." A task is created on the agency's board.
- The list shows a status on each request: **Received**, **In progress**, **Waiting on you**, **Done**. Open a row for details, files and the conversation; **Reply to your agency…** → **Reply**.
- Tasks the agency marked "client can see" are also here ("From your agency").
- At the bottom, the **Email me** switch: whether you want an email when an approval is needed or a request is answered/done.

### Portal: What we changed
- What the agency changed in the campaigns (budget, pause, launch, new ads) and why ("Why: ..."), by day, newest first. Badge **Automatic** if a rule of the app did it. Empty: "No changes yet".

### Portal: Reviews
- **Feedback** card (if a survey is open for you): choose a number from 0-10 (saved as soon as you press it), then an optional comment → **Send comment**. You can change the answer until the date the survey closes.
- Below, the review decks: **PDF** and **PowerPoint** download on each deck. Empty: "No review decks yet".

### Portal: Feedback link `/feedback/<token>` (without login)
- The email has links for 0-10. Opening a link saves that number as the answer, then "Thank you! Your answer is saved. You can change it until <date>." The comment question changes with the score (0-6: "Sorry to hear that. What should we do better?", 7-8: "What would make it a 10?", 9-10: "Great to hear! What do you like most?").
- Bad/expired link: "This survey link isn't valid any more".

**Note:**
- A client sees only the workspaces they are assigned to and that are on in the portal.
- A member of the agency can also send "Send sign-in link" from Settings → Client portal → **Who can sign in** (only when the portal is on a verified domain and magic link is on).
- Portal branding: the agency's logo, **App name**, support email/link; "Powered by Ashniva Ads" can be hidden on the Agency plan.

**Common problems:**
- "This portal isn't available": the portal is off, the domain is not verified, the plan is not Agency/Trial, or the account is locked. The agency needs to look at Settings → Client portal.
- The link did not arrive by email: that email is not a member of any portal workspace (the answer is always the same, this is on purpose). Ask the agency to check in **Who can sign in**.
- A sign-in link "didn't work": it works only once and for 15 minutes; ask for it again.
- Nothing on the dashboard: the agency has not turned on any card (Settings → Client portal → **What each client sees**).

---

## For the platform owner only: Platform admin (`/admin`)

> This page is only for Ashniva's platform owner (super admin), not for agencies or clients. **Platform admin** shows under the **Platform** group in the sidebar only when the login is a super admin. If others open `/admin`, they are sent straight to `/app`; the API returns "403".

**What it is:** Control of the whole platform: customers (organizations), their plans, AI tokens, integration keys, and prices.

**Where to find it:** Sidebar → Platform → **Platform admin**, or go to `/admin` directly. **Back to app** at the top takes you back. Three tabs: **Overview**, **API keys & integrations**, **Plans & pricing**. (URL: `/admin`, `/admin?tab=keys`, `/admin?tab=pricing`; in the keys tab, `&group=<id>` opens one card directly.)

**Who can use it:** Super admin only.

### Tab 1: Overview

**How to use it:**
1. **Important links** card: the addresses of Platform admin, Sign in, the Public sign-up page, and each platform's **<platform> redirect** URL and the **Razorpay webhook**. Each has a **Copy** button; those URLs are for pasting into the platform's developer console.
2. Tiles: **Monthly recurring revenue**, **Organizations** (+N in 30 days), **Users**, **Live connections** (N need attention / All healthy), **Syncs (24h)** (N failed), **AI tokens used (this month)**, **AI token sales (this month)**, **Plans** (how many on each plan).
3. **Organizations** table. Search box (**Search name, slug or owner email…**). Columns: **Organization**, **Owner**, **Plan** (badges: the plan's name or **No plan**, status **Trialing / Active / Past due / Cancelled / Expired**, **Locked**), **Workspaces**, **Ad accounts**, **Members**, **AI tokens** (red if 0 or low), **Created**.
4. Creating a new customer: **Create account** → **Full name**, **Organization**, **Email** → **Paid** or **Free** → **Create**.
   - **Free**: full access now, no invoice (complimentary). You can change the plan later from the list.
   - **Paid**: they can sign in but the workspace stays read-only until they choose a plan.
   - In both, an email with a "set password" link is sent (valid 24 hours; after that, **Forgot password**). If the email already exists: "An account with this email already exists."
5. The ⋯ menu at the end of the row (**Manage <org>**):
   - **Set plan**: **Starter**, **Growth**, **Agency** (the current plan is disabled). Applies as soon as you choose it, status becomes Active.
   - **Give AI tokens…**: dialog **Give AI tokens** → **Tokens** (type a negative number to remove tokens), quick buttons **+100K**, **+500K**, **+1M**, **+5M**, **Note (optional)** (shows in the org's token history) → **Save**. You cannot remove more tokens than the org has.
   - **Extend trial 14 days**: shows only on a Trial or Expired org. Sets the plan to Trial and the status to Trialing, and extends by 14 days.
   - **Mark expired**: the org's access stops at once (yellow warning toast "Subscription expired"). This option does not show if it is already Expired. It does not ask to confirm.
6. **Recent sync failures**: the last 50 failed syncs, across all organizations. Each row: org name · platform · login, red error text, when. If empty: "No sync failures. Everything is healthy."

**Note:**
- For an org that pays through Razorpay (active subscription), you cannot change the plan/status by hand: "<org> pays through Razorpay. Cancel their subscription before changing the plan or status by hand."
- When a plan is set by hand, that org's Razorpay subscription link is removed so that later webhooks do not undo your chosen plan.
- The table shows only the latest 100 orgs; use search for the rest.
- A Trial org with no end date shows "No plan" (it never took a plan).
- The sync failures list does not show platforms that are hidden in this release.

**Common problems:**
- **Create** disabled: name/organization has fewer than 2 characters or the email has no @.
- The customer did not get the email: check spam; the link expires after 24 hours, tell them to use Forgot password. Check the email settings in the **Email (SMTP or Resend)** card under "AI, payments and email".
- An org shows "Locked" but the status is not Expired: the trial/paid period is over; use **Set plan** or **Extend trial 14 days**.

### Tab 2: API keys & integrations

**What it is:** The keys for every integration in one place. The customer only presses **Connect**; they never see the keys. Keys saved here override the server's .env file.

**How to use it:**
1. The three-part "How it works" at the top: enter the keys once; customers press **Connect**; data syncs automatically.
2. Two sections: **Ad platforms** (Meta, Google Ads, TikTok, LinkedIn, Microsoft, Snapchat, Pinterest, Amazon, X, Apple, Spotify, Criteo, Taboola, Outbrain, The Trade Desk, Yahoo DSP, Shopify, Reddit, Quora) and **AI, payments and email** (**AI provider**, **Razorpay payments**, **Email (SMTP or Resend)**, **Slack (Add to Slack button)**). Platforms hidden in the release are not shown here.
3. Each card has a badge **Set up** (green), **Incomplete** (yellow) or **Not set up**, and a button **Set up** / **Edit keys**. Below it "From the server's .env file" or "Updated <when>".
4. Open a card: **How to get these keys** (steps), and the **Open <console>** button opens the platform's developer console.
5. Where needed, a **Redirect URL** or **Webhook URL** box appears (**Copy**). Paste it exactly as it is into the platform's app settings.
6. Fill in the fields. Secret fields are hidden like a password; after saving they show "Saved (....). Leave empty to keep it.", meaning if you leave it empty, the old one stays.
7. **Save & test** (where a test is possible) saves the keys, checks them and shows a green/red result line. **Save** only saves ("<card> saved. It's live for every organization now."). **Cancel** closes.
8. To remove saved keys: **Remove saved keys** (shows when there are keys saved in the console). Then the values in the server's .env apply again, if there are any.
9. **AI provider** card: **Provider** (**Google Gemini**, **OpenAI**, **Anthropic Claude**, **OpenAI-compatible (OpenRouter, Groq…)**), **API key**, **Model (optional)**, **Base URL** (only for OpenAI-compatible), **Image model (optional)**. If the image model is empty, AI images stay off (people copy the prompt and upload their own image); when on, each image costs 10,000 AI tokens. This one key is for the whole platform; each organization pays for it in AI tokens.

**Note:**
- Secrets are saved encrypted and are never shown in full again. A value saved in the console takes priority over the server's .env.
- If you change a platform's App ID, you have to enter the new secret too, otherwise you get the "Paste the new secret too" error (the old secret will not sign in with the new app).
- If the server is running on localhost, a warning appears: the redirect URL will work only on that computer; set a public domain (WEB_URL).
- Platforms without **Save & test** can only be checked by connecting a real account: after saving, press **Connect** in a workspace's Integrations.

**Common problems:**
- The customer gets a "redirect error": the Redirect URL was not pasted exactly into the platform's settings.
- **Save & test** disabled: a required field is empty.
- The plan did not activate after payment: check that the Razorpay card's **Webhook URL** is entered correctly in the Razorpay dashboard.

### Tab 3: Plans & pricing

**What it is:** The list of plan prices, limits, features, trial and AI token packs. It appears on the pricing page and on each org's Plan & billing and AI tokens pages, and the server enforces it.

**How to use it:**
1. **General** card: **Free trial length** (days), **GST added at checkout** (%), **Free AI tokens** (once, for a new org), **Minimum balance to use AI**.
2. **Plans** cards (trial, Starter, Growth, Agency): **Name**, **Price per month**, **Who it's for**, limits (**Workspaces**, **Ad accounts**, **Members**, each with an **Unlimited** checkbox), **Features** checkboxes (Campaign builder, Scheduled reports, Automation rules, AI assistant, White-label branding, Public API, Conversions API, Custom dashboards), **Bullet points on the pricing card** (one line per bullet, up to 12), and the **Most popular** switch (on only one plan).
3. **AI token packs**: **Name**, **Tokens**, **Price**, **Popular**, bin (at least 1 pack must remain), **Add pack** (up to 8).
4. Sticky bar at the bottom: "You have unsaved changes." / "All changes saved." / the first error. **Discard**, **Save prices**, and **Reset to defaults** (when there are custom prices). Reset asks to confirm: "Reset every price to the defaults?"

**Note:**
- New prices apply to new purchases. Orgs already subscribed keep paying their old price until they change their plan.
- Prices are shown before GST; the hint has the value with GST.

**Common problems:**
- **Save prices** disabled: a value is wrong (the bar shows the first error) or nothing changed.

---



---

# Things to note (open doubts)

Things found odd, incomplete or wrong in the code while writing the guide. Some of these may be bugs; some are only naming problems.


### Part 1: Getting started, roles, Settings, Overview, Ask AI and Agent
Below are the things that seemed wrong/incomplete/confusing while reading the code, and the owner should look at them:

1. `apps/web/components/agent/launch-panel.tsx:104`: The safety check line "A payment method must be set on the platform" is always `ok: false` (yellow warning), whether or not a payment method is added. It looks hardcoded; the user will always see the warning.
2. `apps/web/components/agent/agent-workspace.tsx:203`: A view-only user sees the raw permission name: `You need the "campaigns:edit" permission...`. It would be better to write this in plain English.
3. `apps/web/components/app/command-menu.tsx:107`: The **Team members** search item is shown to every role, but the Client does not see the Team tab (`settings/layout.tsx` `show: !client`) and the API `/members` returns forbidden to a Client (`orgs.routes.ts:145`). If a Client presses this item, they get an error.
4. `apps/web/components/copilot/copilot-panel.tsx:158`: It says "N questions left today" but the limit is a rolling one over the **last 24 hours** (`copilot.ts` `copilotQuestionsToday`), and questions from all workspaces are counted together. "Today" is a bit misleading.
5. `apps/web/app/w/[workspaceId]/settings/alerts/page.tsx:~213`: **Remove** (alert channel) and the **Revoke** in `settings/api-keys/page.tsx` happen at once without a confirm. A revoked API key does not come back.
6. `apps/web/components/billing/invoices.tsx:288, 415` and `client-setup.tsx` (fee remove): delete/void use the browser's `confirm()`/`prompt()`, not a designed dialog like the rest of the app.
7. `packages/shared/src/plans.ts` (TRIAL "Explore every feature for 14 days"): A new sign-up gets no trial, they start in "No plan / Locked" (`auth.routes.ts` register `"unpaid"`), while the sidebar's **Free trial** card and the Plan page's trial text are only for trial orgs. The sign-up page's "Choose a plan after you sign up" is correct, but the words "Free trial" on the plan page may confuse new users.
8. `apps/web/app/w/[workspaceId]/settings/layout.tsx`: The **Branding**, **Client portal**, **Developer API** tabs show to Admin/Owner even without the plan (then an upgrade card appears). It is probably by design, but Starter/Growth users may feel "the tab is there but it does not work".
9. `packages/core/src/copilot.ts:167`: When AI is off, the answer says "write its answer in Settings → AI tokens". Only someone with `campaigns:edit` can edit that tab; an Analyst gets the same message but cannot edit it.
10. `apps/web/app/w/[workspaceId]/activity/page.tsx`: The log is organization-wide but the page opens inside a workspace and the breadcrumb shows the workspace. The description "Every change made in your organization" is correct, there is just no workspace filter in the UI (the API supports `workspaceId`, `orgs.routes.ts:425`).
11. `apps/api/src/modules/campaign-agent.routes.ts:60-69`: There is a `/agent/settings` GET/PUT route (workspaces:manage), but no screen for it was found in `apps/web` (no usage found with grep). If users need to change the agent's settings, the UI is missing.
12. `apps/web/components/agent/agent-chat.tsx` (Mic button): The disabled mic button's tooltip shows "Phase 2" to the user; this is internal wording.
13. Several Agent UI labels that were in Hinglish are English now (**Looks good, build it**, **Change budget**, **Cancel**, **New run**, **Past runs**, **Watch live**), like the rest of the app.


### Part 2: Ads: Integrations, Campaigns, Creatives, Automations, Spend, Conversions
1. `apps/web/components/integrations/data-exports.tsx:172` — the success toast says "wait for 6:00", but the actual time is the workspace's `hour` (in the same file `Daily at HH:00` is dynamic); the toast shows a hard-coded 6:00.
2. `apps/web/components/integrations/crm-sync.tsx:72` and `apps/web/components/creatives/fatigued-ads.tsx:328` — `navigator.clipboard` is used directly; elsewhere there is the `copyText()` fallback (copy may fail on http).
3. `apps/web/components/optimization/budget-optimizer.tsx` (New optimizer) — the UI has no plan (Automation rules) gate / upgrade card; on the Starter plan the API (`budget-optimizer.routes.ts:61`) returns an error. The Rules page (`automations/page.tsx`) also shows no plan gate, only an error on save.
4. `apps/web/components/automations/rule-editor.tsx:402-406` — the options of the **Check every** dropdown are "Hour" / "Day" (the sentence "Check every Hour" reads oddly; perhaps "hour / day" or "Hourly / Daily").
5. `apps/web/components/conversions/panel.tsx:237` and `conversions/page.tsx` — the page title "Conversions" and the description mention only Meta, while the same page also has the Google card, Predicted lead value and Audiences.
6. `apps/web/components/conversions/wizard.tsx` (Test step) — Save runs for the test ("The setup is saved on leaving Privacy"), so the setup is saved even without the test; this is not clearly written for the user.
7. `apps/web/app/w/[workspaceId]/automations/page.tsx` — the Budget optimizer card shows on `data:view`, but New optimizer only on `campaigns:edit`; an Analyst sees the card but has nothing to create.
8. The sidebar label and page title differ in some places: sidebar **Spend & billing** (page title is the same too), **What we changed** (sidebar) vs "Change log" (code comment); tell testers both names.
9. `apps/web/app/w/[workspaceId]/formats/page.tsx` — clicking works even on a "Not connected" platform card and the builder shows a "Connect ... first" notice; in the gallery it is not disabled or in a different state (the owner should confirm whether this is by design).
10. "Carelix": no separate connector / button named Carelix was found in the app (only `test/integration/any-crm.int.test.ts:154` has a test of the Carelix feed through the generic "Read a CRM's API"). If Carelix needs a special card, it is missing; for now it is connected through **Read a CRM's API**.
11. In Creative insights, competitors' "Check now" reads only EU countries' ads (toast: "No competitor has an EU country to check"); for competitors in India there are only Ad Library links — this is not clear to the user beforehand.
12. Plan features (Growth / Agency etc.) are the defaults in `packages/shared/src/plans.ts`; they can be changed at runtime from Platform admin → Plans & pricing, so the plan list written in the guide may differ from the live app.


### Part 3: Leads, Site analytics, Landing pages, Reports, Dashboards
- `apps/web/components/leads/call-tracking.tsx:545` says "Site analytics → <site> → Calls", but Site analytics has no tab named "Calls". The call numbers card is in **Install & goals** (`components/site/site-views.tsx:282`), and the report is in **Ads & leads** (`app/w/[workspaceId]/site/page.tsx:93`). The text should be fixed.
- The call-tracking Leads → Calls page and the "Call tracking" card in Site analytics (Install & goals) are two different things (different providers/numbers). Both use the name "Tracking number"; this may confuse a new user.
- The **Value** input of a CRM lead has been removed from the UI (`app/w/[workspaceId]/leads/page.tsx:729`), but the API still accepts a CRM lead's value through PATCH (`apps/api/src/modules/leads.routes.ts:402`). It is only a UI-level rule.
- The **Lead** button in the WhatsApp inbox always creates a link with `platform=META` (`app/w/[workspaceId]/leads/whatsapp/page.tsx:174`), even when the lead is from another platform or a CRM.
- In the lead sheet, **WhatsApp → Open chat** shows on every lead that has a phone (`components/leads/lead-automation.tsx:147`), whether WhatsApp is connected or not.
- The landing page editor has no **Delete page** button, although the API `DELETE /landing/pages/:pageId` exists (`apps/api/src/modules/landing-pages.routes.ts:212`).
- In Reports, **Schedule** and **Send now** show on the Starter plan too (`components/reports/report-editor.tsx:192`), but saving gives a plan error (`apps/api/src/modules/reports.routes.ts:149`). The button should have a lock/UpgradeHint up front.
- The Report editor's **Why did this change?** always opens with `metric: "cpl"` (`report-editor.tsx:332`), even if the report has no CPL metric.
- The Site analytics tab is "Experiments", while the title inside is "A/B tests" (`site/page.tsx:38`, `experiments-views.tsx:50`). In the Landing editor the tab is "A/B test". Better to use the same name.
- The **Share with your client** links of a site and **Remove site** show only to `integrations:manage` (`site-views.tsx:284-285`, API `site-analytics.routes.ts:684`). MANAGER does not get this, while MANAGER can do the other lead/dashboard sharing.
- The "Install" tab of the Site analytics page is actually **Install & goals** (`site/page.tsx:39`), but some empty-state texts just say "Install tab" (`site-views.tsx:73`, `behaviour-views.tsx:41`, `insight-views.tsx:38`).
- The row menu of the Dashboards list has **Archive**, but no UI was seen to bring an archived one back from the Share dialog/Archive (how archived dashboards are restored was not found in the code).
- In the Leads gallery, under the "Lead sync" heading there is also the **CRM & website** card, which is not sync but pushed leads (`leads/page.tsx:164-211`). The heading is a bit misleading.
- The tab state `?tab=setup` of the `Leads → Calls` page is read only the first time (`leads/calls/page.tsx:29`); the URL does not update when you change tabs.


### Part 4: Client work, Client portal and Platform admin
1. `apps/web/app/admin/page.tsx:480-494`: **Mark expired** has no confirmation dialog, one click stops the customer's access. It can be pressed by mistake.
2. `apps/web/app/admin/page.tsx:463-479`: the 14 in **Extend trial 14 days** is hardcoded and the plan menu has no **Trial** option. This is the only way to apply a trial again.
3. `apps/api/src/modules/admin.routes.ts:57-76` (`take: 100`) and `:186-205` (`take: 50`): the lists of organizations and sync failures are capped, and the UI says nothing like "showing first 100/50".
4. `apps/web/app/admin/page.tsx:519`: sync failures are filtered on the client side by `isPlatformShown`, so the list may show fewer than 50 while the "Syncs (24h) ... failed" tile may count more.
5. `apps/web/app/w/[workspaceId]/approvals/page.tsx:250`: no confirmation on **Withdraw**.
6. `apps/web/app/w/[workspaceId]/decks/page.tsx:153-157`: no confirmation on deck delete (Playbooks/Media plan have a browser confirm). The behaviour is not the same.
7. `apps/web/app/w/[workspaceId]/health/page.tsx:20` and `components/client-health/client-health-detail.tsx`: the tab's name in code is "This client" but the screen shows the workspace's name; do not get confused by the old name in docs/FEATURES.
8. `apps/web/app/w/[workspaceId]/media-plan/page.tsx:539`: The Media plan **Send** dialog does not ask for a title and due date, while the API (`media-plan.routes.ts:189`) accepts both. The title is always "Media plan for <month>" and no reminder date is set.
9. `apps/web/app/w/[workspaceId]/time/page.tsx:15`: Time log asks for `campaigns:edit`, but Tasks/Workload ask for `tasks:manage` (ANALYST has it). ANALYST sees tasks but cannot log their own time. The owner should decide whether this is on purpose or a mistake.
10. `apps/web/app/w/[workspaceId]/playbooks/page.tsx:45` and `onboarding/page.tsx:12`: both are org-wide features but open inside a workspace URL (`/w/<workspace>/...`); Onboarding is in the **Manage** group in the sidebar while Playbooks is in **Client work**, which is a bit confusing.
11. `apps/web/app/portal/magic/page.tsx:27`: `window.history.replaceState(null, "", "/magic")` is right only at the root of the portal's domain. If `/portal/magic` is ever opened directly on the main app host, the URL becomes wrong (but on that host the API returns 404 to the portal anyway).
12. `apps/web/components/portal/portal-nav.tsx:48-55`: in the portal menu **Reviews** always shows even if there is no deck/survey, and **Dashboards** only when something is shared. The behaviour differs.
13. `apps/web/app/w/[workspaceId]/tasks/page.tsx:437`: the Delete button's condition is `!t.requestedBy || can("approvals:override")`, but it is a different permission check from the API's error text ("Only owners and admins..."); if roles change, the UI and API may differ.
