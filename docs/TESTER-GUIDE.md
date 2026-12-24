# Ashniva Ads — Tester guide

> Online copy (for sharing): https://claude.ai/artifact/WtPJX18RFMR7a3iLPENvxj
> This guide is for the **test copy** running on the developer's Mac (with dummy data). The live site does not have these demo logins or dummy data.

This guide tells you how to test every part of Ashniva Ads. The app is a test copy that is already filled with dummy data, so nothing you click affects real ads, money or clients.

## Getting started

**Link to open the app:** <http://192.168.1.5:3300>

- This link opens only on the **same Wi-Fi** that the developer's Mac is on. The Mac must be on and the app must be running. If the link does not open, tell the developer.
- Use Chrome or Edge. If you also want to test on mobile, connect the phone to the same Wi-Fi.

**Login (demo account, only for this test copy):**

| Who | Email | Password | What they can see |
| --- | --- | --- | --- |
| Agency owner | demo@ashniva.com | Demo@12345 | Everything |
| Admin | priya.sharma@example.com | Demo@12345 | Almost everything (only the owner settings are not included) |
| Manager | rahul.verma@example.com | Demo@12345 | Campaigns and leads of both workspaces |
| Analyst | sneha.iyer@example.com | Demo@12345 | View only (Ashniva Retail), cannot change anything |
| Manager | arjun.nair@example.com | Demo@12345 | Urban Threads only |
| Client (portal) | client@example.com | Client@12345 | Client portal only (see below) |

After login, choose the agency **Ashniva Demo Agency** and the workspace **Ashniva Retail** at the top left. Most of the dummy data is in this workspace. The second workspace, **Urban Threads**, is light.

**What is in the dummy data:**

- Sample accounts, campaigns and 30+ days of numbers for Meta, Google and the other ad platforms.
- About 1,500 leads with different statuses, one demo LeadSquared CRM connection and leads that came from the CRM.
- Website analytics, landing page, calls, WhatsApp chats, offline sales, short links, competitors and GA4 data.
- Agency work: approvals, tasks, invoices, playbooks, media plan, NPS feedback, client updates and onboarding.
- Old runs of the Ashniva AI Campaign Agent (plan, review and launch result).

## How to test and how to report a bug

Every section has a checklist. Do each line, tick the ones that work, and write a bug for the ones that don't.

**Check this on every screen:**

- The page opens without errors and shows data (no blank screen or red error).
- Buttons work, a message appears when you save, and the change stays after you reload the page.
- A clear error message appears when you enter something wrong (empty field, wrong email, minus number).
- The layout does not break at mobile size (in Chrome press F12, then the phone icon).
- It is readable in dark mode too (click your name at the bottom left → Dark).

**Write this in a bug report:**

| Field | What to write |
| --- | --- |
| Where | Page name and URL |
| What you did | Step 1, 2, 3 |
| What should have happened | Expected result |
| What happened | Actual result, error text |
| Proof | Screenshot or screen recording |
| Device | Laptop / phone, browser |

**Note:** no campaign or launch goes to a real platform, because the ad accounts are samples. Email, WhatsApp and SMS also do not go to real people.

## Account, team and settings

You find Settings by clicking your name at the bottom left. The sidebar also has Activity and Integrations.

- [ ] **Sign up:** log out and create a new account (any email). The email verification link appears in the developer's log, not in an inbox.
- [ ] **Login / logout / forgot password:** a wrong password shows an error; the "Forgot password" flow opens.
- [ ] **Team:** in Settings → Team invite a member, change the role (Owner, Admin, Manager, Analyst, Client), remove them.
- [ ] **Workspaces:** in Settings → Workspaces create a new workspace, rename it, archive it; switch with the switcher at the top left.
- [ ] **Profile:** name, password and notification settings save.
- [ ] **Branding:** change the logo and colour; they show in client reports and the portal.
- [ ] **API keys:** create a new key (it is shown only once), remove it.
- [ ] **Billing and AI tokens:** the plan and token balance show. Real payment will not work (Razorpay test mode is not set up).
- [ ] **Activity:** the changes above (invite, role, settings) show in the Activity log.
- [ ] **Integrations:** all connection cards show. Clicking a card does not open a page; you work through its button (Connect). Sample connections show "Sample". Leads currently come only from Meta and CRM/website (not from Pinterest, Google and so on): this is not a bug.

## Ads, campaigns and the Ashniva AI agent

The ad accounts are samples, so pausing a campaign, changing a budget or launching happens only in this test copy.

- [ ] **Overview:** change the date range (7, 30, 90 days); the spend, leads, CPL cards and the graph change.
- [ ] **Campaigns:** list, filter, search; open a campaign, pause/resume it, change the daily budget.
- [ ] **Create campaign:** from Campaigns → New make a Meta and a Google draft, wrong fields show an error, the draft saves.
- [ ] **Ad formats:** the preview of every format opens.
- [ ] **Creatives:** image list, upload, tag; Creative insights shows "what is working".
- [ ] **Spend & billing:** set a monthly limit; a warning shows when you get close to the limit.
- [ ] **LTV & true ROAS:** the numbers and graph of the sample Shopify store show.

**Ashniva AI Campaign Agent** (sidebar → AI Campaign Agent):

- [ ] The page opens: Ashniva's face, "Hi! I'm Ashniva" and example chips.
- [ ] In **Past runs** at the bottom, open the demo runs: one at Review (plan card, budget split, review board, ad preview), one Done (everything created **Paused**), one Failed ("Fix it for me" button).
- [ ] On the plan card check "Why?" and the budget slider; the total always stays 100%.
- [ ] Write a new brief and send it. This test copy has no AI key, so Ashniva says in the chat "AI isn't switched on for this server yet" and the brief goes back into the box. This is correct behaviour.
- [ ] On any other page (such as Overview) press the Ashniva bubble at the bottom right; a small chat opens and "Full page" works.
- [ ] The "Build with AI" button on the Campaigns page opens the agent page.

## Leads, CRM, calls and WhatsApp

- [ ] **Leads list:** platform tabs (Meta, Google, CRM & website), filters, search, date range; the CSV export downloads.
- [ ] **Open a lead:** change the status (New → Contacted → Qualified → Won/Lost), add a value and a note, assign an owner; it shows in Activity.
- [ ] **Lead score:** every lead shows a score pill and the reasons for "likely worth".
- [ ] **Lead ROI:** the ROI view inside Leads shows cost per lead and won by platform and campaign.
- [ ] **Routing / speed to lead:** in Leads → Routing change the rules and members (away, working hours); SLA numbers show.
- [ ] **Calls:** Leads → Calls shows answered/missed calls, duration and AI score.
- [ ] **WhatsApp:** chats open in Leads → WhatsApp. Sending a reply does not send a real message.

**CRM (Integrations → CRM sync, demo LeadSquared card):**

The demo card exists only in the test copy with sample data. In any other setup the switches show only after you connect a CRM.


- [ ] The card shows the switches: Send new leads, Bring back stages, Write changes back, **Bring in new LeadSquared leads**.
- [ ] Turn a switch off/on; it stays the same after a page reload.
- [ ] The card shows "(N brought in from LeadSquared)" and the **Log** shows IMPORTED / UPDATED entries.
- [ ] In Leads → CRM & website tab, leads from the CRM show with the source "leadsquared".
- [ ] The demo connection is **Paused**, so you see "Resume" instead of "Sync now". After Resume the sync fails because this is not a real CRM. This is not a bug.

## Reports, alerts, automations, Ask AI and measurement

- [ ] **Reports:** create a new report, download PDF and CSV, set a schedule, open the share link (it opens even after logout).
- [ ] **Alerts:** the list shows; change the threshold in Settings → Alerts; snooze one.
- [ ] **Automations:** create a new rule (such as "pause the campaign if CPL is above 500"), turn "ask first" on; suggestions show. The Approve button appears only when there is a suggestion (not on "Nothing to change").
- [ ] **Ask AI** (top right): the old chat shows. When you ask a new question, a message that AI is not set up is correct.
- [ ] **Conversions:** Meta and Google destinations, the events log and late values show.
- [ ] **Offline sales:** the list shows; upload a sample CSV, wrong columns show an error.
- [ ] **Creative insights / competitors:** "what is working" for tags and the list of competitor ads.
- [ ] **GA4 + Search Console, "Why did this change?", marketing mix model:** the Search, Why and MMM tabs inside Reports show data and graphs.
- [ ] **Budget optimizer and tired ads:** suggestions show in Automations → Budget optimizer and in Creatives; "Apply" runs only after approval.

## Dashboards (Growth or Agency plan)

- [ ] **New dashboard:** sidebar → Dashboards → New dashboard → choose a template (Client monthly report, Ads performance, Website & leads, Calls...) → the editor opens. Widgets whose source has no data are left out and a note shows.
- [ ] **Editor:** drag a widget, resize it; with the keyboard (select a widget with Tab, move with arrows, resize with Shift+arrows); Cmd+Z undo; press `?` to open the shortcut sheet; rename/reorder/duplicate a page in the Pages panel.
- [ ] **Data:** create a Calculated field (such as `{conversionValue} / {clicks}`), create a Custom grouping (buckets from words in the campaign name) and use it in a table. A wrong formula shows a message.
- [ ] **Publish and history:** publish (with a note); restore an old version from History; try "Discard draft changes".
- [ ] **Viewer:** apply filters (date, platform, campaign), the URL changes; View as table, Download CSV, Download PNG in the widget menu. The Filters sheet opens on a phone.
- [ ] **Share:** Share → create a link (with password and expiry), open it in a private window; a wrong password is refused, and after you turn the link off it says "isn't available". Embed on the Agency plan (add an allowed site).
- [ ] **Client portal:** turn on "Show in the client portal" in Share; the Dashboards tab shows in the portal login, with no filters.
- [ ] **Email schedule:** Schedule → set weekly, enter your email, press **Send now**. An email with a PDF arrives. An entry shows in Send history. (SMTP must be set.)
- [ ] **PDF:** Download PDF from the public link or the portal; Hindi text also shows correctly.
- [ ] **From a report:** Reports → open any report → Convert to dashboard; the report stays as it was, a new dashboard opens and its numbers match the report.
- [ ] **Templates:** use Save as template in the editor, then create a new dashboard from "Your templates" on the list page.

## Site analytics, landing pages and Links & QR

- [ ] **Site analytics:** the Overview, Live, Funnels, Clicks & scroll, Problems & speed, Forms, Recordings, Returning, Ads & leads tabs open and show data.
- [ ] **Attribution (sidebar → Site analytics → Ads & leads tab):** shows after a website is added. Change the model (first click, last click, data-driven); the numbers change. Data-driven needs at least 20 leads.
- [ ] **Experiments:** the list and result of A/B tests show.
- [ ] **Install & goals:** the tracker code copies; create a new goal.
- [ ] **Landing pages:** open a page, change text in the builder, publish, open the public link, fill in the form. The new lead appears in Leads.
- [ ] **Links & QR codes:** create a UTM link, copy the short link and open it (it goes to the right page), download the QR, the click count shows.
- [ ] **Wrong link:** enter `https://evil.com` or a URL without https as the destination; an error shows.

## Agency operations and client portal

These screens have Ashniva Retail's dummy data. Urban Threads is a new client, so it has less data.

- [ ] **Client billing:** invoices show: September **Paid**, October **Overdue** (with a credit note), November **Partly paid**, December **Draft**. Open the Draft, change a line, issue it; the PDF downloads; record a payment.
- [ ] **Client approvals:** 5 items (pending, changes requested, approved). Approve one, write a comment on one.
- [ ] **Tasks:** 17 tasks in the board columns, some overdue. Drag a task to another column, write a comment, create a new task.
- [ ] **Time log:** time entries show; add a new entry.
- [ ] **Client health:** the "watch" score and its reasons show; NPS feedback (7 answers) shows.
- [ ] **What we changed:** the change log the client sees.
- [ ] **Meeting decks:** there is no deck yet. Press **Generate**; a deck can take a few minutes.
- [ ] **Media plan:** December plan, 2 versions, pacing graph.
- [ ] **Playbooks:** 2 playbooks; create a new campaign plan from one.
- [ ] **Team workload:** each member's work and capacity.
- [ ] **Client onboarding:** Retail is complete, Urban Threads is incomplete; create a new onboarding link.

**Client portal (from the client's view):**

The portal opens at a separate address. First add this line to your computer's hosts file (Windows: `C:\Windows\System32\drivers\etc\hosts`, Mac: `/etc/hosts`, admin access needed):

```
192.168.1.5 portal.ashniva.test
```

Then open <http://portal.ashniva.test:3300/login> and sign in with the client login.

- [ ] The dashboard shows cards for goals, media plan and invoices.
- [ ] Approve one in Approvals (5); the status changes on the agency side.
- [ ] Send a new request in Requests; it appears on the agency's Tasks board.
- [ ] Open Changes and Reviews; in Reviews fill in the December NPS survey.
- [ ] View Invoices and download the PDF.
- [ ] Press "Email me a link". No real email is sent, the link appears in the developer's log.

## What cannot be tested in this copy

These things do not work without real accounts or keys. Their errors or "not set up" messages are not bugs.

| Feature | Why it will not work |
| --- | --- |
| Creating a new campaign with the Ashniva agent, new Ask AI answers, AI images | No AI key is set |
| Campaign launch or sync on real Meta, Google, Reddit, Quora | They are sample ad accounts |
| CRM sync (HubSpot, Zoho, Salesforce, LeadSquared) | The demo connection is paused, not a real CRM |
| Real email, WhatsApp, SMS, OTP, push notification messages | Their providers are not set up |
| Payment (plans, AI tokens) | No Razorpay keys are set |
| Live tracking of calls (Exotel, Twilio) | No phone provider is set up |
| New data from GA4, Search Console, Shopify, Meta Ad Library | Real accounts are not connected |

For these features, test that the dummy data shows and the screens open properly. The developer will check the real flow separately with real keys.

**These are also not bugs (because of the dummy data):**

- Reports → Search & GA4 shows a "No Google account connected yet" card, yet there is 60 days of data below it.
- Marketing mix model results may look odd (too much credit to Snapchat), because the dummy leads start only from November.
- The incrementality test result is "No clear effect yet".
- Meeting decks are empty until you press Generate.
- "A site error happened 74 times" in Site analytics is data about the website's dummy JavaScript errors, not an app error.
