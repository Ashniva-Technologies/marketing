# Ashniva Ads: Feature Guide (kaise kaam karta hai, kaise use karein)

Ye guide har screen aur har feature ke liye batati hai: wo kya hai, menu me kahan milta hai, kaun use kar sakta hai, step by step kaise use karein, screen ke har button/tab/field ka kya kaam hai, aur aam dikkatein kya hain.

Screen ke naam, button, tab aur field ke label app ke jaise hi (English me, **bold**) likhe hain, taaki seedha dhoondh sakein. Ye guide code padhkar likhi gayi hai, isliye plan ke naam aur limits ke exact numbers ke liye app me Settings → Plan & billing dekhein.

**Aakhri update:** 18 Dec 2026, branch `feature/dashboards`. Purani guides: `docs/FEATURES.md` (product owner ke liye, phase-wise), `docs/TESTER-GUIDE.md` (tester ke liye checklist).

## Kaise padhein
- **Naya user:** Bhaag 1 se shuru karein (account, roles, Settings).
- **Ads chalane wale:** Bhaag 2 aur 3.
- **Agency / client ke saath kaam:** Bhaag 4.
- Kaun kya kar sakta hai, ye har feature me "Kaun use kar sakta hai" me likha hai. Roles: **OWNER**, **ADMIN**, **MANAGER**, **ANALYST**, **CLIENT**.
- Har bhaag ke aakhir me nahi, is file ke ant me "Dhyan dene wali baatein" hain: jo code padhte waqt ajeeb ya adhoori lagi.

## Fehrist


**Bhaag 1: Shuruaat, roles, Settings, Overview, Ask AI aur Agent**

- [Account banana (Sign up)](#account-banana-sign-up)
- [Email verify karna](#email-verify-karna)
- [Login](#login)
- [Forgot password / Reset password](#forgot-password-reset-password)
- [Set password (admin ne account banaya ho)](#set-password-admin-ne-account-banaya-ho)
- [Invite link se team mein judna](#invite-link-se-team-mein-judna)
- [Organization vs Workspace, aur switch karna](#organization-vs-workspace-aur-switch-karna)
- [Roles aur kaun kya kar sakta hai](#roles-aur-kaun-kya-kar-sakta-hai)
- [App shell: sidebar, breadcrumb, header](#app-shell-sidebar-breadcrumb-header)
- [Overview](#overview)
- [Settings (saare tabs)](#settings-saare-tabs)
- [/billing page: Client billing (agency apne client ko invoice karti hai)](#billing-page-client-billing-agency-apne-client-ko-invoice-karti-hai)
- [Ask AI (AI copilot)](#ask-ai-ai-copilot)
- [AI Campaign Agent (Ashniva)](#ai-campaign-agent-ashniva)
- [Activity log](#activity-log)

**Bhaag 2: Ads: Integrations, Campaigns, Creatives, Automations, Spend, Conversions**

- [Integrations](#integrations)
- [Campaigns (list)](#campaigns-list)
- [Campaign detail](#campaign-detail)
- [Create campaign (Campaign builder)](#create-campaign-campaign-builder)
- [Ad formats](#ad-formats)
- [Creatives](#creatives)
- [Creative insights](#creative-insights)
- [Automations (rules list)](#automations-rules-list)
- [New rule / Rule detail (rule editor)](#new-rule-rule-detail-rule-editor)
- [Budget optimizer](#budget-optimizer)
- [Alerts](#alerts)
- [Spend & billing](#spend-billing)
- [Conversions (Conversions API)](#conversions-conversions-api)
- [Offline sales](#offline-sales)
- [LTV & true ROAS](#ltv-true-roas)
- [Links & QR codes](#links-qr-codes)
- [What we changed (Changes log)](#what-we-changed-changes-log)

**Bhaag 3: Leads, Site analytics, Landing pages, Reports, Dashboards**

- [Leads (platform gallery)](#leads-platform-gallery)
- [Meta leads (platform page)](#meta-leads-platform-page)
- [CRM & website leads](#crm-website-leads)
- [Lead details sheet](#lead-details-sheet)
- [Lead export (Export CSV)](#lead-export-export-csv)
- [Leads → Routing and speed to lead](#leads-routing-and-speed-to-lead)
- [Speed to lead (report section)](#speed-to-lead-report-section)
- [Lead scoring aur spam detection](#lead-scoring-aur-spam-detection)
- [Leads → WhatsApp inbox](#leads-whatsapp-inbox)
- [Leads → Calls (call tracking)](#leads-calls-call-tracking)
- [Site analytics](#site-analytics)
- [Public client link (/share/[token])](#public-client-link-sharetoken)
- [Landing pages](#landing-pages)
- [Reports (list)](#reports-list)
- [Reports → New report aur Report detail (editor)](#reports-new-report-aur-report-detail-editor)
- [Reports → Scheduling (Email this report)](#reports-scheduling-email-this-report)
- [Reports → Sharing (live link)](#reports-sharing-live-link)
- [Public report link (/r/[token])](#public-report-link-rtoken)
- [Reports → Why did this change?](#reports-why-did-this-change)
- [Reports → Search & GA4](#reports-search-ga4)
- [Reports → Marketing mix model (MMM)](#reports-marketing-mix-model-mmm)
- [Reports → Incrementality](#reports-incrementality)
- [Dashboards (list)](#dashboards-list)
- [Dashboards → Viewer](#dashboards-viewer)
- [Dashboards → Edit / Builder](#dashboards-edit-builder)
- [Dashboards → Sharing aur Email schedule](#dashboards-sharing-aur-email-schedule)
- [Public dashboard links (/d/[token] aur /embed/[token])](#public-dashboard-links-dtoken-aur-embedtoken)

**Bhaag 4: Client work, Client portal aur Platform admin**

- [Client approvals](#client-approvals)
- [Tasks](#tasks)
- [Time log (aur costs)](#time-log-aur-costs)
- [Meeting decks](#meeting-decks)
- [Media plan](#media-plan)
- [Playbooks](#playbooks)
- [Client health](#client-health)
- [Team workload](#team-workload)
- [Client onboarding (agency ki taraf)](#client-onboarding-agency-ki-taraf)
- [Client onboarding page (client ke liye): `/onboard/<token>`](#client-onboarding-page-client-ke-liye-onboardtoken)
- [Client updates aur feedback links](#client-updates-aur-feedback-links)
- [Client portal (client jaisa dekhta hai)](#client-portal-client-jaisa-dekhta-hai)
- [Sirf platform owner ke liye: Platform admin (`/admin`)](#sirf-platform-owner-ke-liye-platform-admin-admin)

- [Dhyan dene wali baatein (open doubts)](#dhyan-dene-wali-baatein-open-doubts)



# Bhaag 1: Shuruaat, roles, Settings, Overview, Ask AI aur Agent
Is part mein wo sab hai jo koi bhi naya user sabse pehle dekhta hai: account banana, login, team, roles, sidebar, Settings ke saare tabs, aur AI wale features.

---

## Account banana (Sign up)

**Kya hai:** Naya account aur naya organization ek saath banta hai.
**Kahan milta hai:** `/signup` (login page par **Create an account** link se).
**Kaun use kar sakta hai:** Koi bhi. Sign up karne wala us organization ka **Owner** ban jata hai.
**Kaise use karein:**
1. `/signup` kholo.
2. **Full name**, **Company**, **Work email**, **Password** bharo. Password kam se kam 8 characters, ek letter aur ek number.
3. **Create account** dabao.
4. App seedha workspace ke **Overview** par khulta hai (URL mein `?welcome=1` lagta hai).
5. Email par **Verify email** link aata hai (24 ghante valid). Usse kholo.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Full name** | Aapka naam (min 2 letters). |
| **Company** | Organization ka naam. Pehla workspace bhi isi naam se banta hai. |
| **Work email** | Login email. Chhote letters mein save hoti hai. |
| **Password** | Min 8 characters, letter + number. Aankh wala icon password dikhata/chhupata hai. |
| **Create account** | Account banata hai aur login kara deta hai. |
| **Terms**, **Privacy Policy** links | Legal pages kholte hain. |
| **Sign in** link | Login page par le jata hai. |

**Dhyan rakhein:**
- Sign up ke baad **plan nahi hota**. Workspace **read-only** rehta hai jab tak Owner **Settings → Plan & billing** se plan na chune. Upar ek banner dikhta hai: "Choose a plan to use this workspace." (sirf Owner ko **View plans →** link dikhta hai).
- Email verify hone tak **teammates ko invite nahi** kar sakte.
- Ek email se ek hi account. Dobara sign up karoge to "An account with this email already exists. Try signing in instead."

**Aam dikkatein:**
- "Too many attempts. Please wait a few minutes and try again." → Login/sign up/reset par 15 minute mein 20 try ki limit hai. Thoda ruko.
- Password reject ho raha hai → letter aur number dono chahiye, aur 8+ characters.

---

## Email verify karna

**Kya hai:** Email address ka proof. Iske bina invite nahi bhej sakte.
**Kahan milta hai:** Email ka link → `/verify-email?token=...`. App ke upar bhi ek banner aata hai.
**Kaun use kar sakta hai:** Har user jiska email verify nahi hua.
**Kaise use karein:**
1. Email mein **Verify email** button dabao.
2. Page "Verifying your email…" dikhata hai, phir **Email verified** aur **Continue** button.
3. **Continue** → app khulta hai.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| Banner **Verify your email address.** | App ke upar tab tak dikhta hai jab tak verify na ho. |
| Banner **Resend link** | Nayi verification email bhejta hai. |
| **Continue** / **Go to the app** | `/app` par bhejta hai. |

**Dhyan rakhein:** Link ek hi baar chalta hai aur 24 ghante tak valid hai. Resend ke beech 1 minute ka gap chahiye ("We just sent a link. Please wait a minute before asking for another.").

**Aam dikkatein:**
- **Link not valid** ("This verification link is invalid or has expired. Sign in and send yourself a new one.") → Login karo, banner ka **Resend link** dabao.
- Link kholne par "This verification link is missing its token." → poora link copy nahi hua; email se dobara kholo.

---

## Login

**Kya hai:** Email aur password se sign in.
**Kahan milta hai:** `/login`.
**Kaun use kar sakta hai:** Saare team users (Owner, Admin, Manager, Analyst, Client). Agency ke clients ka alag **client portal** login hota hai (`/portal/login`), woh Part ke portal section mein aata hai.
**Kaise use karein:**
1. `/login` kholo → **Work email** aur **Password** bharo → **Sign in**.
2. Agar pehle se login ho to form skip ho jata hai aur seedha app khulta hai.
3. Kisi link se aaye ho (jaise invite) to login ke baad wahi page khulta hai (`?next=`). Sirf same-site links allowed hain.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Work email** | Aapki email. |
| **Password** + aankh icon | Password. Icon se dikhao/chhupao. |
| **Forgot password?** | Reset page par le jata hai. |
| **Sign in** | Login. |
| **Create an account** | Sign up page. |
| Lal alert "Your session ended. Please sign in again." | Session khatam ho gaya; dobara login karo. |

**Aam dikkatein:**
- "Incorrect email or password." → Dono mein se kuch galat. App yeh nahi batata ki email exist karta hai ya nahi (security).
- Bar bar logout → "Your session ended" dikhe to bas dobara sign in karo.

---

## Forgot password / Reset password

**Kya hai:** Bhoola hua password email link se badalna.
**Kahan milta hai:** `/forgot-password` aur email ka link `/reset-password?token=...`.
**Kaun use kar sakta hai:** Koi bhi jiske paas account hai.
**Kaise use karein:**
1. Login page par **Forgot password?** dabao.
2. **Work email** bharo → **Send reset link**.
3. "Check your email" screen aati hai. (Email ho ya na ho, wahi message aata hai.)
4. Email mein **Reset password** dabao (link **1 ghante** chalta hai).
5. **New password** aur **Confirm password** bharo → **Update password**.
6. "Password updated" aata hai. **Sign in** dabao.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Back to sign in** | Login par wapas. |
| **Send reset link** | Reset email bhejta hai. |
| **New password** / **Confirm password** | Naya password (8+, letter + number). Dono same hone chahiye ("Passwords don't match"). |
| **Update password** | Password badalta hai. Token na ho to disabled. |
| **Request a new link** | Link kharab ho to forgot-password par bhejta hai. |

**Dhyan rakhein:** Password badalte hi aap **har device se sign out** ho jate ho. Purane saare reset links bhi band ho jate hain.

**Aam dikkatein:**
- "This reset link is invalid or has expired. Please request a new one." → Link 1 ghante se purana ya pehle use ho chuka. Naya mangao.
- Email nahi aaya → Spam folder dekho; email galat ho to bhi wahi message dikhta hai.

---

## Set password (admin ne account banaya ho)

**Kya hai:** Jab platform admin aapke liye account banata hai, aapko "set password" link milta hai.
**Kahan milta hai:** `/set-password?token=...` (email se).
**Kaun use kar sakta hai:** Jinke liye admin ne account banaya.
**Kaise use karein:** Link kholo → **New password** + **Confirm password** → **Set password** → "You're all set" → **Sign in**.
**Dhyan rakhein:** Yeh page reset page jaisa hi hai (wahi token system). Password set karte hi email bhi verify ho jata hai.
**Aam dikkatein:** "This link is missing its token." → Poora link kholo, ya platform admin se naya link maango.

---

## Invite link se team mein judna

**Kya hai:** Owner/Admin aapko email se invite karta hai; aap link se organization join karte ho.
**Kahan milta hai:** `/invite/<token>` (email ka link).
**Kaun use kar sakta hai:** Jise invite bheja gaya. Invite **7 din** mein expire hota hai.
**Kaise use karein:**
1. Email ka link kholo. Heading: "Join <organization>" aur kisne kis role par invite kiya woh likha dikhta hai.
2. **Naya user ho:** **Full name** aur **Create a password** bharo → **Create account & join**. Email field fixed hai (badal nahi sakte). Email apne aap verify ho jati hai.
3. **Account pehle se hai:** pehle usi email se login karo, phir **Accept invitation** dabao. Alag email se login ho to "Sign in as <email> to accept this invitation." aata hai.
4. Join hone ke baad `/app` khulta hai.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Email** (disabled) | Invite jis email par gaya. |
| **Full name** | Naya account ka naam. |
| **Create a password** | Naya password. |
| **Create account & join** | Account banata hai + join karata hai. |
| **Accept invitation** | Existing account se join. |
| **Sign in** (error mein) | Login par bhejta hai aur wapas invite par laata hai. |
| **Go to sign in** | Invalid invite par. |

**Aam dikkatein:**
- "This invitation isn't valid" → Expire ho gaya ya pehle use ho chuka. Admin se naya invite maango (Settings → Team → **Resend**).
- Invite ke baad kuch dikhta nahi ("No workspace access yet") → Aapko koi workspace assign nahi hua. Admin se **Workspace access** maango.

---

## Organization vs Workspace, aur switch karna

**Kya hai:**
- **Organization** = aapki company/agency. Billing, team, integrations, branding sab iske hain.
- **Workspace** = ek brand ya ek client. Har workspace ke apne ad accounts, campaigns, dashboards aur access list hote hain.
- Ek user ek se zyada organizations ka member ho sakta hai.

**Kahan milta hai:** Sidebar ke sabse upar workspace ka naam (neeche organization ka naam) — us par click karo. URL: `/w/<workspace>/...`.
**Kaun use kar sakta hai:** Sab. Lekin dikhte sirf wahi workspaces hain jinka access mile (Owner/Admin ko saare, baaki ko assigned).
**Kaise use karein:**
1. Sidebar ke workspace button par click karo.
2. List mein organization ke naam ke neeche uske workspaces hain. Jis par jana hai use dabao → woh workspace ka **Overview** khulta hai. Abhi wala tick (✓) se dikhta hai.
3. Agar workspaces dusre organization ke bhi hain to unka alag heading dikhta hai; wahi se org switch hota hai.
4. Naya workspace: list ke neeche **New workspace** (sirf jinke paas `workspaces:manage` hai: Owner/Admin).

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| Workspace switcher (sidebar top) | Workspace/org badalne ki list kholta hai. |
| **New workspace** | Settings → Workspaces ka naya workspace dialog kholta hai. Plan limit puri ho to "Plan limit reached. View plans" dikhta hai aur **Plan & billing** par le jata hai. |
| `Ctrl/Cmd + K` → **Switch workspace** | Search se bhi switch kar sakte ho (jab 2 se zyada workspaces hon). |

**Dhyan rakhein:**
- App yaad rakhta hai aapka aakhri workspace; login ke baad `/app` wahi kholta hai.
- Notifications (bell) **organization** ke hote hain, workspace ke nahi.
- Agar kisi ko koi organization hi nahi hai to `/app` par "You're not part of an organization" aata hai: **Organization name** bharo → **Create organization** (ya kisi se invite maango). Organization hai par workspace nahi to "No workspace access yet" aata hai.
- Workspace nahi mile to "Workspace not found" ("It may have been archived, or you no longer have access to it.") aur **Go to my workspace** button.

**Aam dikkatein:**
- Switcher mein workspace nahi dikhta → Aapko uska access nahi mila (Settings → Team → **Workspace access…**) ya woh archive ho gaya.
- **New workspace** disabled/limit → Plan ka workspace limit pura (Starter: 1, Growth: 5, Agency: unlimited).

---

## Roles aur kaun kya kar sakta hai

**Kya hai:** 5 roles: **Owner**, **Admin**, **Manager**, **Analyst**, **Client**. Role organization par lagta hai. Owner aur Admin ko **saare workspaces** dikhte hain; baaki sirf **assigned workspaces**.

Role ki short description (app mein jo likha hai):
- **Owner:** Full access including billing and deleting the organization.
- **Admin:** Manage team, integrations, workspaces and all campaigns.
- **Manager:** Create and edit campaigns in assigned workspaces.
- **Analyst:** View data and build reports. Cannot change campaigns.
- **Client:** Read-only access to assigned workspaces.

**Permission table** (✓ = kar sakta hai). Source: `packages/shared/src/roles.ts`.

| Kaam (permission) | Owner | Admin | Manager | Analyst | Client |
|---|:-:|:-:|:-:|:-:|:-:|
| Data dekhna (`data:view`) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Campaigns banana/badalna, AI Campaign Agent, Ad formats, Time log (`campaigns:edit`) | ✓ | ✓ | ✓ | - | - |
| Leads ko status/notes dena (`leads:manage`) | ✓ | ✓ | ✓ | - | - |
| Leads CSV download (`leads:export`) | ✓ | ✓ | ✓ | - | - |
| Tasks board (`tasks:manage`) | ✓ | ✓ | ✓ | ✓ | - |
| Client ko approval bhejna (`approvals:send`) | ✓ | ✓ | ✓ | - | - |
| Client approval ke bina launch (`approvals:override`) | ✓ | ✓ | - | - | - |
| Client health, feedback, decks (`client_health:view`) | ✓ | ✓ | ✓ | - | - |
| Dashboards banana/edit (`dashboards:edit`) | ✓ | ✓ | ✓ | ✓ | - |
| Dashboards bahar share (public link, embed, email) (`dashboards:share`) | ✓ | ✓ | ✓ | - | - |
| Workspaces banana/edit/archive, Client onboarding, Playbooks (`workspaces:manage`) | ✓ | ✓ | - | - | - |
| Integrations connect (`integrations:manage`) | ✓ | ✓ | - | - | - |
| Team invite/role badalna (`members:manage`) | ✓ | ✓ | - | - | - |
| Org naam, Branding, Client portal, Slack & webhooks, Developer API (`org:update`) | ✓ | ✓ | - | - | - |
| Activity log (`audit:view`) | ✓ | ✓ | - | - | - |
| Client billing: invoices, fees, payments, profit (`client_billing:manage`) | ✓ | ✓ | - | - | - |
| Plan & billing, AI tokens kharidna (`billing:manage`) | ✓ | - | - | - | - |
| Organization delete, ownership transfer (`org:delete`) | ✓ | - | - | - | - |

**Team ke niyam (app mein enforced):**
- Owner ka role koi nahi badal sakta ya hata sakta.
- Admin ka role/access sirf Owner badal sakta hai. Admin sirf Manager/Analyst/Client ko manage kar sakta hai.
- Apna role khud nahi badal sakte ("You can't change your own role.").
- Client ko Owner nahi bana sakte; pehle Admin banao.
- Owner organization chhod nahi sakta ("Owners can't leave. Make someone else the owner on the Team page first.").

**Aam dikkatein:**
- Sidebar mein koi menu nahi dikh raha → Aapke role ke paas uski permission nahi. Menu us role ke hisaab se chhupa diya jata hai.
- Manager ko Plan & billing nahi dikhta → By design, sirf Owner.

---

## App shell: sidebar, breadcrumb, header

**Kya hai:** Har workspace page ka common frame: left sidebar, upar header (breadcrumb, search, Ask AI, bell), neeche page.
**Kahan milta hai:** Har `/w/<workspace>/...` page.
**Kaun use kar sakta hai:** Sab; menu items role/permission ke hisaab se dikhte hain.

**Sidebar ke groups aur items** (jo permission ki shart hai woh bracket mein):

| Group | Items |
|---|---|
| **Analyze** | **Overview**, **Site analytics** (data:view), **Dashboards** (data:view), **Reports**, **LTV & true ROAS** (data:view), **Creative insights** (data:view), **Offline sales** (data:view), **Alerts** |
| **Manage** | **Campaigns**, **AI Campaign Agent** (campaigns:edit), **Ad formats** (campaigns:edit), **Leads**, **Landing pages** (data:view), **Links & QR codes** (data:view), **Conversions**, **Creatives**, **Spend & billing**, **Automations**, **Client onboarding** (workspaces:manage) |
| **Client work** | **Tasks** (tasks:manage), **Client approvals** (tasks:manage), **Client billing** (client_billing:manage), **Time log** (campaigns:edit), **Client health** (client_health:view), **What we changed** (tasks:manage), **Meeting decks** (client_health:view), **Media plan** (data:view), **Playbooks** (workspaces:manage), **Team workload** (tasks:manage) |
| **Setup** | **Integrations**, **Activity log** (sirf audit:view: Owner/Admin) |
| **Platform** | **Platform admin** (sirf platform super admin) |
| Sabse neeche | **Settings** |

**Sidebar ka footer:**
- **Free trial** card (sirf TRIAL plan par, jab sidebar khula ho): "N days left" aur **View plans**.
- **User menu** (aapka naam/email): **Profile** (Settings → Your profile), **Platform admin** (sirf super admin), **Appearance** → **Light** / **Dark** / **System**, **Sign out**.

**Header (upar):**

| Hissa | Kya karta hai |
|---|---|
| Sidebar toggle (hamburger) | Sidebar kholta/band karta hai (phone par drawer). |
| Breadcrumb | `Organization / Workspace / Page` (Settings mein `Settings / <tab>` bhi). Page ke naam par click karne se us section ka mukhya page khulta hai. Phone par chhota ho jata hai. |
| **Search…** (`Ctrl K` / `⌘K`) | Command menu (neeche). |
| **Ask AI** (sparkles) | AI copilot panel (neeche, Ask AI section). Chhoti screen par sirf icon. |
| Bell | Notifications (neeche). |
| Floating Ashniva bubble (neeche-right) | AI Campaign Agent ka chhota chat. Sirf `campaigns:edit` wale ko, aur agent page par chhup jata hai. |

**Upar ke banners:**
- **Verify your email address.** + **Resend link** (jab tak email verify na ho).
- Peela banner jab organization **locked** ho: "Your free trial has ended." / "Choose a plan to use this workspace." / "Your subscription is inactive." + "Your data is safe and read-only until you choose a plan." Owner ko **View plans →**. (Plan & billing page par yeh banner nahi dikhta.)

**Dhyan rakhein:** Locked organization mein data dikhta hai par badlav (write) nahi hote.

### Search (Command menu) `Ctrl K` / `⌘K`
1. `Ctrl K` (Mac par `⌘K`) dabao, ya header ka **Search…** button.
2. Type karo, arrow keys se chuno, **Enter** dabao. Dobara `Ctrl K` dabane se band.
3. Groups: **Pages** (Overview, Reports, Campaigns, Ad formats [campaigns:edit], Leads, Spend & billing, Automations, Integrations, Activity log [audit:view], Team members, Settings, Platform admin [super admin]); **Dashboards** (plan mein dashboards ho to: **New dashboard**, **Open dashboard…**, aur dashboards ki list); **Campaigns** (pehle 50 campaigns); **Switch workspace** (2+ workspaces par); **Preferences** → **Switch to light/dark mode**.
4. Kuch na mile to "No results found."

### Date range picker
**Kahan milta hai:** Overview, aur kai aur pages (Reports, Campaigns, Site analytics wagairah) ke upar-right mein, calendar icon wala button (jaise "Last 30 days · 20 Nov – 18 Dec 2026").
**Kaise use karein:**
1. Button dabao.
2. **Left list se preset:** **Today**, **Last 7 days**, **Last 14 days**, **Last 30 days**, **Last 90 days**, **Month to date**, **Last month**.
3. **Ya custom:** calendar par pehle start din dabao, phir end din dabao. Neeche "pick an end date, or apply this day" dikhta hai. **Apply** dabao. (Ek din ka range ke liye wahi din ek baar dabake **Apply**.)
4. Aaj ke baad ki dates disabled hain.
**Dhyan rakhein:** Choice **browser mein yaad** rehti hai (har browser ki apni). Dusre device par default hi dikhega.

### Notifications bell
**Kaise use karein:**
1. Bell dabao. Lal number = unread (9 se zyada par "9+").
2. Kisi notification par click → woh read ho jata hai aur uska link khulta hai.
3. **Mark all read** sab read kar deta hai (sirf tab dikhta hai jab unread hon).
4. Neeche **See all alerts for this workspace** → Alerts page.
**Dhyan rakhein:** Khali ho to "You're all caught up". Notifications poore organization ke hain. Kaun si alerts email par aayein, yeh **Settings → Notifications** mein tay hota hai.

### Phone par install karna (PWA)
**Kya hai:** App ko phone/computer par app jaisa install kar sakte ho (naam "Ashniva Ads", `/app` se khulta hai).
**Kaise use karein:** App mein koi alag "Install" button **nahi** hai; browser ka apna option use hota hai:
1. **Android Chrome:** menu (⋮) → **Install app** / **Add to Home screen**.
2. **iPhone/iPad Safari:** Share → **Add to Home Screen**.
3. **Desktop Chrome/Edge:** address bar ka install icon.
**Dhyan rakhein:**
- Installable/offline page sirf **production** build mein chalta hai.
- Offline hone par pages nahi khulte; sirf ek offline page dikhta hai (data kabhi cache nahi hota).
- iPhone par push notification tabhi chalega jab app Home Screen se khula ho.
**Aam dikkatein:** Install option nahi dikh raha → site HTTPS par ho aur browser latest ho; iPhone par sirf Safari se.

---

## Overview

**Kya hai:** Workspace ke saare connected ad accounts ka ek page mein summary: kharcha, ROAS, conversions, chart, platform-wise aur top campaigns.
**Kahan milta hai:** Analyze → **Overview** (`/w/<workspace>/overview`). Login ke baad default page.
**Kaun use kar sakta hai:** Sab roles.
**Kaise use karein:**
1. **Overview** kholo. Upar-right se **date range** chuno.
2. Kuch ad account connected nahi ho to **Get started** screen dikhti hai (neeche dekho).
3. Connected ho to upar se neeche: **What to do today**, **Finish setting up**, 8 KPI cards, **Profit after ads**, **Performance** chart, **Spend by platform** + **Top campaigns**, **AI insights**.

**Screen par kya hai:**

| Hissa | Kya karta hai |
|---|---|
| **Synced <time> ago** (hara dot) | Aakhri sync ka samay. |
| **N integration(s) need(s) attention** (peela) | Kisi platform ka login/sync kharab. Click → **Integrations**. |
| **Date range** | Poore page ka period (upar dekho). |
| **What to do today** | Sabse zaroori kaam, urgent pehle. Types: delivery issue, bina conversion ke kharcha, paisa jalane wale campaign, connection issue, suggestions. **Pause** (sirf `campaigns:edit`) campaign turant pause karta hai ("Campaign paused"); **Open** us item ke page par le jata hai. Sab theek ho to "N campaigns are running and none is losing money, stuck or rejected." Kuch na ho to card chhup jata hai. |
| **Finish setting up** (x of y done) | Checklist: **Connect an ad platform**, **Get your first campaign in** (**Create a campaign**), **Set up an automation rule** (**Browse rules**), **Send alerts to Slack or a webhook** (**Add a channel**, sirf org:update). X (**Hide this checklist**) se chhupta hai (browser mein yaad rehta hai). Sab ho jaye to apne aap hat jata hai. |
| 8 KPI cards | **spend**, **conversionValue** (revenue), **roas**, **conversions**, **cpa**, **ctr**, **cpc**, **impressions**; pichhle period se tulna aur chhota chart. Har card par hover karke matlab dikhta hai. |
| **Profit after ads** | Margin set ho to profit aur break-even ROAS. Margin set na ho to "See real profit, not just ROAS" + **Add margin** (sirf workspaces:manage; Settings → General par le jata hai). Revenue track na ho to "No revenue was tracked in this period...". |
| **Performance** | Daily chart. Views: **Spend & revenue**, **Conversions**, **Clicks**, **Cost / conv.** |
| **Spend by platform** | Platform | Spend | ROAS ki list; zyada ho to **+ N more platforms** / **Show fewer**. |
| **Top campaigns** | Spend ke hisaab se top 6: Campaign, Status, Spend, ROAS. Click se campaign khulta hai. |
| **AI insights** | **Analyse performance** (pichhle 30 din ka AI analysis; AI tokens lagte hain) / **Refresh**. Tokens na hon to **Buy AI tokens**. Sirf `campaigns:edit` aur jab AI available ho. Neeche "AI-generated... Double-check before making large budget changes." |

**Get started screen (jab ad account nahi):** "Let's bring your ads into one place" aur steps:
1. **Choose a plan** / **View plans** (sirf jab org locked).
2. **Connect an ad platform** → **Connect platform** / **See platforms** (integrations:manage).
3. **Invite your team** → **Invite people** (members:manage).
4. **Explore with sample data** → **Load sample data** (integrations:manage): "Sample data is loading", dashboard kuch second mein bharta hai.

**Dhyan rakhein:**
- Numbers platform ke apne conversion tracking par based hain, isliye platform ke Ads Manager se thoda alag ho sakte hain.
- Multi-currency ho to ek note (FX note) dikhta hai.
- Hidden/unsupported platforms list mein nahi aate.

**Aam dikkatein:**
- Sab zero → Sync abhi hua nahi, ya date range galat. **Integrations** mein status dekho.
- **AI insights** nahi dikh raha → AI band hai, ya aapke paas `campaigns:edit` nahi.
- **Profit** card "Add margin" bol raha → **Settings → General → Profit margin** bharo.

---

## Settings (saare tabs)

**Kahan milta hai:** Sidebar neeche **Settings** (`/w/<workspace>/settings`). Seedha **General** khulta hai. Left menu (phone par upar scroll hone wali strip) mein tabs.

**Kaun-sa tab kise dikhta hai:**

| Tab | Kise dikhta hai | Aur kya chahiye |
|---|---|---|
| **General** | Sab | Edit ke liye alag permissions (neeche) |
| **Workspaces** | Sab | Banana/edit/archive: workspaces:manage |
| **Team** | Client ko chhodkar sab | Invite/manage: members:manage |
| **Branding** | org:update (Owner, Admin) | Plan: white-label (Agency; Trial mein bhi) |
| **Client portal** | org:update | Plan: white-label |
| **Client updates** | campaigns:edit (Owner, Admin, Manager) | Plan: scheduled reports (Growth+) |
| **Slack & webhooks** | org:update | - |
| **Developer API** | org:update | Plan: public API (Agency; Trial mein bhi) |
| **Plan & billing** | billing:manage (sirf Owner) | - |
| **AI tokens** | Client ko chhodkar sab | Kharidna: sirf Owner |
| **Your profile** | Sab | - |
| **Notifications** | Sab | - |

Agar kisi page par aap seedha URL se pahunch gaye par permission nahi hai to "NoAccess" message aata hai. Plan mein feature na ho to **upgrade card** dikhta hai.

### Settings → General

**Kya hai:** Organization ka naam, current workspace ke reporting settings, profit margin, daily/weekly summary, unusual spend alerts, organization chhodna/delete karna.
**Kaun use kar sakta hai:** Sab dekh sakte hain. Edit: organization naam = org:update; workspace/margin/summary/alerts = workspaces:manage; delete = Owner.
**Kaise use karein:**
1. **Organization** card: **Organization name** badlo → **Save** (jab tak badla na ho Save disabled). Naam saare workspaces mein badal jata hai.
2. **This workspace** card: **Workspace name**, **Reporting currency**, **Timezone** badlo → **Save workspace**.
3. **Profit margin**: **Margin (%)** mein 1 se 100 ke beech number (jaise 40) → **Save**. Khali chhodne se profit band.
4. **Morning summaries** aur **Unusual spend alerts** ke switch dabane se turant save hota hai ("Saved").

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Organization name** | Poore organization ka naam. |
| **Organization ID** + copy icon | Support ko dene ke liye ID copy. |
| **Save** | Organization naam save. |
| **Workspace name** | Usually brand ya client ka naam. |
| **Reporting currency** | Is workspace ke totals isi currency mein dikhte hain. |
| **Timezone** | Daily cut-off, summaries ka time isi se. |
| **Save workspace** | Workspace settings save. |
| **Margin (%)** | Product kharch ke baad bacha hua hissa. Hint: ₹1,000 mein bikta hai, ₹600 lagta hai → margin 40%. |
| **Daily summary** switch | Roz subah 9:00 (workspace time): kal ka spend, conversions, ROAS, best campaign, ek jo dekhne layak. |
| **Weekly summary** switch | Somvar 9:00 par pichhla hafta vs usse pehle wala; us din daily ki jagah yahi aata hai. |
| **Alert me about unusual spend** switch | Is workspace ke campaigns/websites ke liye unusual alerts on/off. |
| **Spend jump** | **Sensitive** (1.5x), **Normal** (2x), **Relaxed** (3x) recent daily average ka. |
| **Spending without conversions** | "After N days in a row" ke baad alert. |
| **Ownership** (Owner ko) | **Transfer ownership on the Team page** link. |
| **Leave <org>** (Owner ke alawa) | Confirm dialog: **Stay** / **Leave**. Turant access chala jata hai. |
| **Delete organization** (sirf Owner) | Dialog mein organization ka naam type karo → **Delete organization**. Saare workspaces, data, subscription sab hat jata hai; wapas nahi aata. |

**Dhyan rakhein:**
- Morning summaries Owner/Admin/Manager ko email + Slack/webhook par jaate hain. Jis din/hafte spend nahi hota uska summary nahi bhejte. Har banda apni email **Notifications** mein band kar sakta hai.
- Unusual alerts ek campaign ko uske page se ya alert se bhi mute kar sakte ho.
- Unsaved badlav ke saath page chhodo to browser chetavni deta hai.

**Aam dikkatein:**
- Fields grey/disabled → Aapke paas us card ki permission nahi.
- Delete button disabled → Naam bilkul wahi type karna hai jaisa dikha raha hai.
- **Billing** cancel nahi ho raha delete par → "online billing is offline. Contact support".

### Settings → Workspaces

**Kya hai:** Organization ke saare workspaces ki list, naya banana, edit, archive, restore.
**Kaun use kar sakta hai:** Sab list dekhte hain; baaki sab kaam workspaces:manage (Owner, Admin).
**Kaise use karein:**
1. **New workspace** dabao → **Workspace name**, **Reporting currency**, **Timezone** → **Create workspace**. Toast mein **Open**.
2. Kisi row ke **⋯ (Workspace actions)** → **Edit** (naam/currency/timezone → **Save changes**) ya **Archive**.
3. **Archive:** dialog batata hai ki ad accounts unassigned ho jaate hain, rules pause, scheduled reports band, shared report links band; campaign history bachi rehti hai. **Archive** dabao.
4. Archive kiye hue neeche **Archived workspaces** mein dikhte hain → **Restore**. Restore par rules paused rehte hain aur report schedules band; ad accounts dobara assign karo.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| Workspace naam (link) | Us workspace ka Overview. |
| **Current** badge | Abhi aap isi mein ho. |
| Row detail | "N ad accounts · currency · created <date>". |
| **Upgrade plan** | Limit puri ho aur Owner ho to. |
| **New workspace** | Limit puri ho to disabled (tooltip mein plan ka limit). |
| **Archive** | Aakhri bacha workspace ho to disabled "(your only workspace)". |

**Dhyan rakhein:** Plan limit: Starter 1, Growth 5, Agency unlimited, Trial 5. Archived workspace bhi plan limit mein tab gina jata hai jab restore karo.
**Aam dikkatein:** "You need at least one workspace." → Aakhri workspace archive nahi hota. **New workspace** disabled → plan upgrade karo (Owner).

### Settings → Team

**Kya hai:** Members, pending invites, roles aur workspace access.
**Kaun use kar sakta hai:** Client ko chhodkar sab list dekh sakte hain. Invite/role/remove: members:manage (Owner, Admin). Admin sirf Manager/Analyst/Client ko manage kar sakta hai; Owner sabko (Owner ke alawa).
**Kaise use karein:**
1. **Invite** dabao → **Email**, **Role**, aur (Owner/Admin ke alawa roles ke liye) **Workspace access** checklist → **Send invitation**. Email par link jaata hai (7 din valid).
2. Member ke **⋯ (Manage <name>)** se role badlo, **Workspace access…**, **Make owner…**, ya **Remove from organization**.
3. Manager/Analyst/Client banate waqt kam se kam ek workspace chunna zaroori hai (dialog: **Change role** / **Save access**).
4. **Pending invitations** mein **Resend** ya **Revoke**.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Invite** | Invite dialog. |
| **Email** / **Role** / **Workspace access** | Invite ki details. Role dropdown mein Owner nahi hai. Admin role ko workspaces chunne nahi padte (sab dikhte hain). |
| **Send invitation** | Invite email bhejta hai ("Invitation sent to ..."). |
| Role badge | Owner (crown), Admin, Manager, Analyst, Client. |
| **Role** (menu ke andar) | Radio list: Owner ke alawa 4 roles, har ek ka description. |
| **Workspace access…** | Scoped roles ke liye workspaces ki list badalna. |
| **Make owner…** (sirf Owner, Client ke alawa ko) | Ownership transfer; aap Admin ban jaate ho; khud undo nahi kar sakte. |
| **Remove from organization** | Turant access hata deta hai; baad mein dobara invite kar sakte ho. |
| **Resend** / **Revoke** | Invite dubara bhejna / link band karna. |
| **Roles at a glance** | Paanchon roles ka chhota description. |

**Dhyan rakhein:**
- **Email verify** hone se pehle invite nahi jaata: "Verify your email address first...".
- Plan ka member limit (Starter 2, Growth 10, Agency unlimited). Pending invites bhi gine jaate hain.
- Wahi email dobara invite karne par purana pending invite replace hota hai.
- Jo email already member hai: "<email> is already a member of this organization."
- Client role wale users agency ke **client portal** (Settings → Client portal) ke liye bhi yahin se invite hote hain.

**Aam dikkatein:**
- Invite email nahi pahunchi → Spam dekho; **Resend** karo.
- "Choose at least one workspace." → Manager/Analyst/Client ke liye zaroori.
- Role dropdown nahi khul raha → Aap apna khud ka row dekh rahe ho, ya target Owner/Admin hai (aap Admin ho).

### Settings → Branding

**Kya hai:** Agency ka logo, naam, rang aur footer jo PDF reports, scheduled report emails aur shared report links par dikhta hai (white-label).
**Kaun use kar sakta hai:** org:update (Owner/Admin). Plan mein **White-label branding** chahiye (Agency ya Trial); warna upgrade card dikhta hai.
**Kaise use karein:**
1. **Upload logo** (ya **Replace**) → PNG/JPG, 2 MB se kam. Wide logo, transparent background best.
2. **Display name**, **Brand colour** (color box ya hex jaise `#3b5bdb`), **Report footer** bharo.
3. **Save branding**. Neeche **Preview** mein PDF ka upar ka hissa dikhta hai.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Upload logo** / **Replace** | Logo upload (PNG ya JPG, <2 MB). |
| **Remove** | Logo hatata hai. |
| **Display name** | Logo na ho to naam dikhta hai, aur email sender name. Khali = organization name (max 80). |
| **Brand colour** | Hex colour. Galat ho to "Use a hex colour like #3b5bdb" aur **Save branding** disabled. |
| **Report footer** | Contact ya confidentiality note (max 200). Khali = "Prepared by <naam>". |
| **Save branding** | Save ("Applied to new reports, emails and shared links."). |

**Dhyan rakhein:** Purani bani hui reports par nahi, naye reports/emails/links par lagta hai.
**Aam dikkatein:** "Logos must be PNG or JPG." / "That logo is over 2 MB." → Chhota PNG/JPG banao.

### Settings → Client portal

**Kya hai:** Agency ka apna branded portal, apne domain par, jahan clients sirf wohi numbers dekhte hain jo aap chuno.
**Kaun use kar sakta hai:** org:update + white-label plan.
**Kaise use karein:**
1. **Client portal** card mein **Portal is on** switch chalu karo.
2. **App name**, **Email sender name**, **Support email**, **Support link**, **Accent colour**, aur **Icon** (square PNG/JPG, 512x512, 512 KB tak) bharo. **Save portal settings**.
3. Login tareeqe: **Sign in with password** aur/ya **Sign in with an emailed link** (checkboxes).
4. **Custom domains** mein subdomain jaise `reports.youragency.com` daalo → **Add domain**. Dikhaye gaye DNS records (**TXT name**, **TXT value**, **CNAME**) apne DNS provider mein lagao → **Check DNS**. Verify hone par **Verified** badge. Max 5 domains.
5. **What each client sees:** workspace ka switch on karo, phir jo cards dikhane hain unhe tick karo.
6. **Who can sign in:** clients ki list; **Send sign-in link** se unhe email bhejo.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Portal is on** | Off karne par domain par "This portal isn't available". |
| **App name** / **Email sender name** | Tab title, installed app, emails mein naam. Khali = brand name. |
| **Support email** / **Support link** | Client ko madad ke liye dikhte hain. |
| **Accent colour** | Optional dusra rang (hex). |
| **Icon (favicon and installed app)** | **Upload** / **Replace**. |
| **Sign in with password** / **Sign in with an emailed link** | Clients ka login tareeqa. |
| **Hide "Powered by Ashniva Ads"** | Sirf Agency plan par (warna "Agency plan" badge, disabled). |
| **Add domain** | Naya custom domain. |
| **Check DNS** | DNS check; fail par red error. |
| Trash icon | Domain hatata hai. |
| Workspace switch | Us workspace ko portal mein dikhana. |
| Cards (tick) | **Ad spend**, **Leads**, **Cost per lead**, **Lead ROI**, **Website summary**, **Website reports**, **Lead feedback** (naya workspace add hone par default: spend, leads, cost per lead, lead ROI, website summary). |
| **Send sign-in link** | Client ko login link. Tabhi chalega jab ek domain verified ho, portal on ho aur "emailed link" allowed ho. |

**Dhyan rakhein:**
- Client sirf wohi workspaces dekhta hai jinme use **Client** role se assign kiya ho (Settings → Team).
- HTTPS/server setup alag hota hai (domain verify hone ke baad bhi server side par kaam chahiye).
- **Lead feedback** card mein client leads ko good/bad mark aur comment karta hai; naam/contact chhupe rehte hain.
**Aam dikkatein:** **Check DNS** fail → TXT aur CNAME dono lage hone chahiye; DNS phailne mein samay lagta hai. **Send sign-in link** disabled → upar ki teeno shartein dekho.

### Settings → Client updates

**Kya hai:** Client ko weekly/fortnightly/monthly short update (email + WhatsApp) jo asli numbers se likha jaata hai; milestone alerts; monthly goals; history.
**Kaun use kar sakta hai:** campaigns:edit. Schedule wale feature ke liye plan mein **scheduled reports** chahiye (Growth/Agency/Trial); warna upgrade card, par **Monthly goals** tab bhi dikhta hai.
**Kaise use karein:**
1. **Client updates** card: **Send updates on a schedule** on karo.
2. **Contacts** (max 10): **Name**, **Email**, **WhatsApp** (jaise +91 98765 43210); har contact ko email ya WhatsApp chahiye. Suggest button se pehle se maloom emails bhar sakte ho.
3. **Channels:** **Email** aur/ya **WhatsApp**. Email ke saath **Attach a PDF report (optional)** chun sakte ho.
4. WhatsApp ho to: **Send from** (number), **Template name**, **Template language**. Neeche "The template to create in WhatsApp Manager" khulta hai (Utility category ka template Meta mein banao).
5. **Schedule and language:** **Weekly** / **Every 2 weeks** / **Monthly**; din (**Day** ya **Day of the month**), **Time** (15 minute ke steps), **Language** (English, Hindi, Hinglish).
6. **Before it goes out:** **Review first** (aap edit karke bhejte ho) ya **Send automatically**.
7. **Milestone alerts:** **Campaign went live**, **80% of the monthly budget spent**, **Goal reached**, **Big sale or lead spike**. Turant jaate hain (review nahi), har event ek baar, din mein max 3, 2 ghante ke gap se, subah 9 se raat 9 ke beech.
8. **Save client updates** dabao.
9. **Preview and test:** **Preview** (save kiye settings se update dekho), **Send a test to me** (email aapko; WhatsApp ke liye **Test WhatsApp number (optional)**), **Write one now for review**.
10. **Waiting for your review** card (jab update ready ho): **Email subject**, **Update** (3 paragraph; khali line se alag) edit karo → **Send to client** (min 10 characters) ya **Discard**.
11. **Monthly goals:** **Leads**, **Cost per lead**, **ROAS**, **Revenue**, **Spend budget** → **Save goals**. Khali = skip. Progress client update aur portal mein dikhta hai.
12. **History:** har update/alert/test ka status: **Sent**, **Partly sent**, **Failed**, **Discarded**, **Sending**. WhatsApp ke tick: Sent, Delivered, Read, Failed.

**Dhyan rakhein:**
- Numbers app nikalta hai; AI sirf shabd likhta hai. Agar AI koi number banaye to pakda jaata hai aur plain template lag jata hai. AI tokens lagte hain (~2,500 per update).
- Har update mein ek link jaata hai (portal, shared report ya website share link). Koi link nahi ho to WhatsApp update nahi ja sakta.
- WhatsApp ke liye **Leads → Routing → WhatsApp Business numbers** mein number jodna padta hai.
- Goal pichhle mahine se aage badh jata hai ("Carried over from ...").
**Aam dikkatein:** "No WhatsApp number is connected." → Pehle number jodo. Update ja nahi raha → **History** mein error dekho (email/number galat?).

### Settings → Slack & webhooks

**Kya hai:** Alerts (automation rules, unusual spend, sync failure, budgets, billing) ko Slack, WhatsApp ya apne server par bhejna, bell ke saath.
**Kaun use kar sakta hai:** org:update.
**Kaise use karein:**
1. **Add channel** dabao.
2. Type chuno: **Slack**, **Webhook**, ya **WhatsApp**.
3. **Slack:** agar server par Slack app set hai to **Add to Slack** dabao (Slack ke page par workspace/channel chuno). Ya Slack ka incoming webhook URL paste karo.
4. **Webhook:** apna URL daalo. Hum JSON POST karte hain aur sign karte hain. Pehli baar **signing secret** dikhta hai (`X-Ashniva-Signature`, sha256 of timestamp.body); **sirf ek baar** dikhta hai, copy karke **Done**.
5. **WhatsApp:** **Phone number ID**, **Access token** (encrypted store, dobara nahi dikhta), **Send alerts to** (max 5 numbers, country code ke saath), **Template name** (body mein ek variable, jaise "Ashniva alert: {{1}}"), **Language**.
6. **Name** (min 2 letters, jaise #ads-alerts).
7. **Which workspaces:** "All workspaces and organization-wide alerts" ya sirf kuch workspaces. **Which alerts:** "All alerts" ya chuni hui groups.
8. **Add channel** dabao. "Channel added. Send a test to check it."

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Edit** | Naam/scope/alerts badalna (URL nahi badalta; URL badalna ho to remove karke naya jodo). |
| **Send test** | Test alert bhejta hai ("Test alert sent"). |
| Switch | Channel on/off. |
| **Remove** | Channel hata deta hai (confirm nahi puchta). |
| Badges | **Slack** / **Webhook** / **WhatsApp**, aur **Signed**. |
| Row ki line | URL ka chhota hissa · scope · "last sent ..." ya "nothing sent yet" · aakhri error (lal). |

**Alert groups jo chun sakte ho:** **Automation rules**, **Unusual spend or tracking**, **Sync and connections**, **Spend and billing**, **Ads rejected or not delivering**, **Daily and weekly summaries**, **Conversions API**, **Account**, **Website problems**, **Client feedback on leads**, **Weekly website summary***, **Speed to lead***, **Tired ads (creative fatigue)**, **Client approvals, requests and tasks***. (* = sirf un channels ko jaate hain jinhone tick kiya.)

**Dhyan rakhein:** Agar "All workspaces" ya "All alerts" par kai workspaces hon to peeli chetavni aati hai ki sab workspaces ke campaign naam aur spend is channel par jayenge. Client-facing channel ke liye sirf us client ka workspace chuno.
**Aam dikkatein:** Add button disabled → URL/WhatsApp ki details poori nahi, ya kam se kam ek workspace nahi chuna. Test fail → URL galat ya server band; row ki lal line mein wajah dikhti hai.

### Settings → Developer API

**Kya hai:** Apne tools (Looker Studio, Power BI, scripts) ko data padhne ke liye API keys. Yeh Meta/Google connect karne ke liye nahi hain (woh **Integrations** se hota hai).
**Kaun use kar sakta hai:** org:update, aur plan mein **Public API** (Agency ya Trial); warna upgrade card.
**Kaise use karein:**
1. **New key** dabao.
2. **Name** (min 2 letters) daalo, jaise "Looker Studio" → **Create key**.
3. Poori key **sirf ek baar** dikhti hai. Copy icon se copy karke safe jagah rakho → **Done**.
4. **API reference** link se docs (`/docs/api`) khulte hain.
5. Key hatani ho to row ka **Revoke**.

**Screen par kya hai:** Har key ki row mein naam, prefix (`xxxx…`), "created <time> by <naam>", "last used ..." ya "never used". Keys poore organization ke saare workspaces ka **read-only** data dekh sakti hain.
**Dhyan rakhein:** Key kho gayi to wapas nahi dikhegi; Revoke karke nayi banao. Revoke karne par confirm nahi puchta.
**Aam dikkatein:** Tab hi nahi dikh raha → Owner/Admin hona chahiye.

### Settings → Plan & billing

**Kya hai:** Aapke organization ka plan, usage, aur plan badalna (Razorpay). Yeh product ka apna plan hai; apne clients ko invoice karna **Client billing** page hai (neeche).
**Kaun use kar sakta hai:** Sirf Owner.
**Kaise use karein:**
1. Upar ka card: plan ka naam + status badge (**Locked**/**Trial**/**Active**/**Payment due**/**Cancelled**/**Expired**) aur renew/trial date.
2. Neeche 3 meters: **Workspaces**, **Connected ad accounts**, **Team members (incl. invites)** (used / limit).
3. Plan cards: **Starter** (₹2,999/month), **Growth** (₹7,999/month, "Popular"), **Agency** (₹19,999/month), har ek + 18% GST (platform ki setting se badal sakta hai). **Choose <plan>** dabao → Razorpay payment window → payment ke baad "You're on the <plan> plan".
4. Subscription band karne: **Cancel subscription** → confirm. Billing period ke aakhir tak access rehta hai, phir data read-only.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Choose <plan>** / **Switch plan** | Checkout kholta hai (jab online checkout on ho). |
| **Your plan** | Aapka current plan (disabled). |
| **Talk to sales** / **Contact us to switch** | Email draft kholta hai (checkout band ho, ya active subscription mein plan badalna ho). |
| **Cancel subscription** | Sirf Owner, aur active Razorpay subscription ho to. |
| Progress bar (trial) | "N of 14 days left". |

**Dhyan rakhein:**
- Plan limits aur features: **Starter**: 1 workspace, 3 ad accounts, 2 members, campaign builder, AI assistant (token packs). **Growth**: 5 workspaces, 15 ad accounts, 10 members, scheduled reports, automation rules, AI assistant, Meta Conversions API, dashboards (10 per workspace). **Agency**: unlimited, white-label, Public API, dashboards (50 per workspace), priority support. **Free trial**: sab features, 5/15/10 limits.
- Payment methods/Razorpay keys platform ke hain; agar "Online checkout isn't enabled on this server yet" dikhe to team invoice se plan lagati hai.
- Naya sign up bina trial ke "No plan / Locked" dikhta hai.
**Aam dikkatein:** "Couldn't load the payment window..." → Internet/ad-blocker dekho. Admin ko yeh tab nahi dikhta (sirf Owner).

### Settings → AI tokens

**Kya hai:** Organization ka AI token balance (saare workspaces mein share), token packs kharidna, kis kaam par kitne token lagte hain, **What Ask AI remembers**, aur token history.
**Kaun use kar sakta hai:** Client ko chhodkar sab dekh sakte hain. Pack kharidna sirf Owner (baaki ko "Only owners can buy"). Memory edit/delete: campaigns:edit.
**Kaise use karein:**
1. Upar 3 numbers: **AI tokens left** ("About N ad fills"), **Used this month**, **Purchased**.
2. **Buy AI tokens:** packs — **Starter** 5 lakh tokens ₹499, **Growth** 20 lakh ₹1,499 (Most popular), **Scale** 1 crore ₹5,999 (+ GST). **Buy pack** → Razorpay. Tokens expire nahi hote.
3. **What uses tokens:** har AI kaam ka typical kharch (jaise Ask AI question ~6,000, Workspace insights ~6,000, Fill an ad from a brief ~3,000, Client update ~2,500, Campaign agent build ~6,000).
4. **What Ask AI remembers:** neeche dekho.
5. **Token history:** aakhri 100 changes: **Free tokens**, **Token pack**, **AI usage**, **Adjustment**.

**What Ask AI remembers (memory card):**

| Button / label | Kya karta hai |
|---|---|
| Question + jawab | Jo sawaal Ask AI ne yaad kiya aur uska jawab. |
| Badge **Saved answer** | Likha hua jawab (free). |
| Badge **Fresh numbers** | Sawaal yaad hai, par numbers har baar naye padhe jaate hain (free). |
| Badge **Needs an answer** | Sawaal note hua par jawab nahi hai (AI band tha). Upar sort hote hain. |
| "Used N times" | Kitni baar yeh jawab diya gaya. |
| Pencil (**Edit answer**) | Jawab likho/sudharo → **Save** / **Cancel** (max 2,500 characters). |
| Trash (**Forget**) | Yaad hata deta hai ("Forgotten"). |
| "Nothing remembered yet" | Abhi kuch seekha nahi. |

**Dhyan rakhein:**
- Yeh card tabhi dikhta hai jab plan mein AI assistant ho.
- Memory har workspace ki alag hai. Jawab us role tak ke log dekhte hain jis role ne seekha tha (Client < Analyst < Manager < Admin < Owner); upar wale ka seekha neeche wale ko nahi dikhta.
- Phone number ya email jaisi cheez wale sawaal yaad nahi rakhe jaate.
- "AI isn't switched on for this deployment yet" dikhe to AI key platform par nahi lagi; tokens safe hain.
**Aam dikkatein:** Balance kam ho to AI buttons ki jagah **Buy AI tokens** dikhta hai. Pack kharidne ke baad balance na badle → page refresh karo; na ho to Razorpay receipt ke saath support se baat karo.

### Settings → Your profile

**Kya hai:** Aapka naam aur password.
**Kaun use kar sakta hai:** Sab.
**Kaise use karein:**
1. **Full name** badlo → **Save**.
2. Password: **Current password** + **New password** (8+, letter + number) → **Change password**.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **Full name** | Teammates ko dikhne wala naam. |
| **Email** (disabled) | Aapka login; badalne ke liye support se contact karo. |
| **Change password** | Password badalta hai; baaki sab devices se sign out ho jaate ho; pending reset links bhi band. |

**Aam dikkatein:** "Current password is incorrect." → Purana password sahi daalo.

### Settings → Notifications

**Kya hai:** Kaun si emails aapko aaye, aur phone/computer par push notifications.
**Kaun use kar sakta hai:** Sab. Yeh settings aapke saare organizations par lagti hain.
**Kaise use karein:**
1. **Email notifications:** har switch ek email type ka: **Automation rule alerts**, **Scheduled report copies**, **Low AI token balance**, **Sync failures**, **Spend and billing alerts**, **Unusual spend or tracking**, **Ads rejected or not delivering**, **Daily and weekly summaries**, **Client approvals, requests and tasks**. Switch dabate hi save ("Email turned on/off").
2. **Low AI token balance** aur **Sync failures** sirf Owner/Admin ko jaati hain; baaki roles ko "You don't currently receive these in this organization." likha dikhta hai.
3. **Push notifications:** **Turn on for this device** dabao → browser permission **Allow**. Phir jo alert types chahiye unke switch: **New lead**, **Lead assigned to you**, **Lead not followed up in time**, **Ads paused**, **Budget alerts**, **Unusual spend**, **Client approvals and tasks**.
4. **Send a test** se test push. **Turn off on this device** se band. **Your devices** list mein dustbin se kisi device ko hatao.

**Dhyan rakhein:** In-app bell mein alert hamesha dikhta hai chahe email band ho. iPhone/iPad par pehle Share → **Add to Home Screen**, wahan se app kholo, tab push on hota hai. Server par push keys na hon to "Push isn't set up on this server yet (VAPID keys are missing). Ask your administrator."
**Aam dikkatein:** Push on nahi ho raha → browser notifications block hain (browser site settings mein allow karo) ya browser support nahi karta.

---

## /billing page: Client billing (agency apne client ko invoice karti hai)

**Kya hai:** Agency apne **client** ko GST-ready invoice banati hai: fees, invoices, payments (jo aap khud record karte ho), time aur costs, profit. Ashniva se koi paisa collect/charge nahi hota ("Payments go straight to your account; nothing is charged through Ashniva.").
**Kahan milta hai:** Client work → **Client billing** (`/w/<workspace>/billing`). Har workspace ek client maana jata hai. Product ka apna plan **Settings → Plan & billing** hai (alag).
**Kaun use kar sakta hai:** `client_billing:manage` (Owner, Admin). Baaki ko "NoAccess".
**Kaise use karein (pehli baar):**
1. **Agency details** tab mein apna legal naam, GSTIN, address, state, invoice prefix, bank/UPI bharo → **Save agency details**. Jab tak yeh adhoora ho, invoice draft ban sakta hai par **issue** nahi (peeli patti).
2. **Setup & fees** tab mein client ka **Legal name**, GSTIN, address, state, **Billing emails**, payment terms bharo → **Save billing details**.
3. Wahi tab mein **Fees** card (save ke baad dikhta hai) → **Add fee**.
4. **Invoices** tab → **New invoice** → draft banao, edit karo, **Issue invoice**.
5. Paisa aane par invoice kholkar **Payments** mein **Record**.

**Upar ke 3 totals:** **Outstanding** (issued, abhi tak unpaid), **Overdue** (due date nikal gayi), **Received this financial year** (1 April se payments + TDS).

**Tabs:** **Invoices**, **Setup & fees**, **Time & costs**, **Profit**, **All clients**, **Agency details**. Tab URL mein `?tab=` se yaad rehta hai.

### Tab: Invoices

| Button / field | Kya karta hai |
|---|---|
| **New invoice** (menu) | **Draft for <pichhla mahina> from fees**, **Draft for <is mahine> from fees**, ya **Blank invoice**. Client ke billing details save hone se pehle disabled. |
| Table | **Number**, **Period**, **Issued**, **Due**, **Total**, **Balance**, **Status**. Row par click se invoice side panel khulta hai. "auto" = apne aap bana draft. |
| Status badges | **Draft**, **Issued**, **Partly paid**, **Paid**, **Overdue**, **Void**. |

**Draft invoice ke andar:**

| Button / field | Kya karta hai |
|---|---|
| Lines table | **Description**, **SAC**, **Quantity**, **Rate**, **GST** (checkbox: "Charge GST on this line"), **Amount**, line remove icon. |
| **Add line** | Nayi custom line. |
| **Notes on the invoice** | Khali = agency ka default note. |
| **Save draft** | Draft save. |
| **Rebuild from fees** | Fees aur latest spend se dobara banata hai (jab invoice ka period ho). |
| **Preview PDF** | PDF dekho. |
| **Delete draft** | Draft delete (browser confirm). |
| **Issue** card: **Invoice date**, **Email it to the client** switch, **Issue invoice** | Issue karne par agle number milta hai (financial year ke hisaab se, April se restart) aur invoice **lock** ho jata hai. Galti ho to **credit note** se sudharo. |

**Issued invoice ke andar:** **Download PDF**, **Email to client**, **Share on WhatsApp**, **Copy message**; **Payments** (**Amount received**, **TDS deducted**, **Date**, **Mode** [UPI, Bank transfer (NEFT/RTGS/IMPS), Cheque, Cash, Card, Other], **Reference (UTR, cheque no.)**, **Record**); **Credit notes** (**Credit note** button: **Reason**, **Line**, **Amount before GST**); **Payment reminders by email** switch; **Void invoice** (sirf jab koi payment/credit note na ho; reason poochta hai).

### Tab: Setup & fees

**Client's billing details** form:

| Field | Kya hai |
|---|---|
| **Legal name**, **Address**, **Address line 2**, **City**, **State**, **PIN code**, **Country** | Invoice par client ka pata. State se GST tay hota hai. |
| **GSTIN (if registered)** | Galat format par turant error. |
| **Tax** | **GST (India)**, **Export of services under LUT (no GST)**, **No GST (agency not registered)**. |
| **Invoice currency** | 3-letter code (INR, USD). |
| **Billing emails** | Invoice aur reminders yahin jaate hain (comma se alag). |
| **Contact name**, **Contact phone** | Sampark. |
| **Payment terms (days)** | Default 15. |
| **Draft day of the month** | Pichhle mahine ka invoice is din draft hota hai (1 se 28). |
| Switches: **Draft monthly**, **Payment reminders**, **Show invoices in the client portal** | Auto draft, reminder emails, client portal mein invoice dikhana. |
| **Save billing details** | Save. |

**Fees** card (**Add fee**; edit/remove icons): fee types — **Monthly retainer**, **% of ad spend** (min/max ke saath), **Performance fee** (per **qualified lead** ya **sale**), **One-time item**, **Ad spend pass-through**. Dialog fields: **Type**, **Line on the invoice**, amount/percent, **Starts/Ends (optional)** ya **Bill on**, **SAC (optional)**, switches **Pro-rate a partial month (by days active)**, **Charge GST on it**, **On**. Fee badalne se sirf naye ya rebuild kiye drafts badalte hain; issued invoice kabhi nahi.

### Tab: Time & costs
- **Time**: **Since** filter, **Who** (Me ya team ka koi), **Date**, **Hours**, **What for (optional)**, log button; entries remove icon se hatti hain. Yeh Client work → **Time log** jaisa hi hai.
- **Other costs**: **Kind** (**Tools & software**, **Freelancer / outsourced**, **Platform / card / forex fees**, **Other**), **Description**, **Amount**, **Month** (ya recurring switch par **From month** + **Until (optional)**), add button. Cost remove icon se.

### Tab: Profit
Is client ka profit: **Fees invoiced** (GST aur pass-through spend ke bina), **Costs**, **Margin**, **Collected**; neeche **By month** table (Fees invoiced, Collected, Team time, Other costs, Margin, Margin %) aur **Period** dropdown.

### Tab: All clients
**Profit by client:** sab clients ka margin, best pehle. Columns: **Client**, **Fees invoiced**, **Collected**, **Team time**, **Other costs**, **Margin**, **Margin %**, **Outstanding**. Khali ho to "Nothing to compare yet".

### Tab: Agency details
**Your agency's billing details** (sab clients par lagta hai): **Legal name**, **GSTIN**, **PAN**, address, state, **Billing email**, **Phone**, **Invoice number prefix** (jaise `INV/26-27/0001`), **Credit note prefix**, **SAC** (998361 = advertising services, GST 18%), **GST rate %**, **LUT number**, **Currency for costs and profit**, **Round invoice totals to the nearest rupee**, **UPI ID**, bank details (**Account name**, **Account number**, IFSC, bank name, branch, SWIFT; encrypted, account number dobara nahi dikhta; **Remove** se hatao), **Default note on invoices**, **Terms**, **Email payment reminders** + **Reminder days** (-3 = 3 din pehle, 7 = 1 hafta late). **Save agency details**. Neeche **Team hourly cost** (har member ka ghante ka kharch) jo profit nikalne mein lagta hai; naye rates sirf aage ke time par.

**Dhyan rakhein:**
- Issued invoice kabhi edit nahi hota: sirf credit note ya void.
- Pass-through spend GST ke bina hota hai (agent ki tarah), usually "Charge GST" off.
- Performance fee mein "spam" lead kabhi nahi gina jata.
**Aam dikkatein:** **New invoice** disabled → Pehle **Setup & fees** mein billing details save karo. **Issue invoice** ki jagah peeli list → **Agency details** poore karo. Email nahi gayi ("Not emailed: ...") → client ki **Billing emails** daalo.

---

## Ask AI (AI copilot)

**Kya hai:** Ek chat jisme aap workspace ke numbers ke baare mein English ya Hinglish mein sawaal puchte ho. Yeh sirf data **padhta** hai; koi badlav aapke approval ke baad hi hota hai. Yeh app ka madad (help) bhi deta hai ("kahan hai X").
**Kahan milta hai:** Header ke **Ask AI** (sparkles) button se right panel khulta hai. Title: **AI copilot**.
**Kaun use kar sakta hai:** `data:view` (sab roles). Plan mein **AI assistant** chahiye (Starter, Growth, Agency, Trial sab mein hai) aur organization locked na ho. Sujhaye gaye kaam (action) approve karne ke liye `campaigns:edit` + plan mein **Automation rules**.
**Kaise use karein:**
1. **Ask AI** dabao.
2. **Try asking** mein se koi example dabao, ya neeche box mein sawaal likho (max 1,000 characters). **Enter** = bhejo, **Shift+Enter** = nayi line.
3. Jawab mein text, **highlights** (chhote numbers), chart aur kabhi **Suggested — needs your approval** wale actions aate hain.
4. Action par **Create alert** ya **Send for approval** dabao. Approval ke baad woh **Automations** mein "Waiting in Automations" ya "Alert created" ban jaata hai. Jinke paas permission nahi unko "A manager can approve this" dikhta hai.
5. **New chat** naya chat shuru karta hai. **History** purane chats (sirf aapke, private); dustbin se delete.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| **New chat** | Naya chat (jab chat mein kuch ho tab enabled). |
| **History** | Purane chats ki list; kholne ke liye click, **Delete chat** dustbin. "No earlier chats yet. They're private to you." |
| "N questions left today" | Aapki limit (neeche). |
| **Try asking** | Examples: "Is hafte Meta ka CPL kyon badha?", "Which campaigns brought the most qualified leads last 30 days?", "Kaunse ads thak gaye hain (fatigued)?", "Website par log form kahan chhod rahe hain?", "Are my conversions reaching Meta and Google?" |
| **What it can read for you** | Chips: **Campaigns**, **Ad metrics**, **Lead counts**, **Recent leads** (leads:manage), **Lead ROI**, **Website analytics**, **Conversions status**, **Alerts**, **Tired ads**, **What works in creatives**, **Competitor ads**, **Why a KPI changed**. Aapke role ke hisaab se kam-zyada. |
| **Your question** box + **Send** | Sawaal bhejna. |
| **Did you mean:** chips | Milte-julte sawaal; click karne se wahi puch leta hai. |
| "From memory" / "From app help" · "free, no AI tokens" | Jawab yaad se ya built-in help se aaya, token nahi laga. |
| **Didn't help, ask AI** | Yaad kiya hua jawab hata kar AI se naya jawab mangta hai. |
| Neeche line | "New questions use AI tokens; remembered ones are free. Answers can be wrong — check before acting." AI band ho to "AI is off: you get remembered answers and app help only." |

**Memory aur "learn" kaise kaam karta hai:**
1. Aap sawaal puchte ho. App pehle **memory** aur built-in **app help** dekhta hai. Mil gaya to turant aur **free** jawab (token nahi lagte).
2. Nahi mila to **AI** jawab banata hai (tokens lagte hain, ~6,000 per sawaal). Jawab ke baad app use **seekh** leta hai:
   - Agar jawab numbers ka tha, to sirf "kaun sa data padhna hai" yaad hota hai (numbers nahi). Agli baar numbers **taaze** padhe jaate hain, free.
   - Agar jawab data ke bina tha, to likha hua jawab yaad hota hai.
3. Agar AI bilkul band/uplabdh hai: pehle built-in help se milta-julta jawab deta hai; nahi mila to sawaal **"Needs an answer"** ke taur par note kar leta hai ("I don't know this one yet... write its answer in Settings → AI tokens...").
4. Aap ya teammate **Settings → AI tokens → What Ask AI remembers** mein jawab **edit** kar sakte ho (likha hua jawab sabse upar chalta hai), ya **Forget** se hata sakte ho. Galat seekha hua jawab chat mein **Didn't help, ask AI** se bhi hat jata hai (yeh sabko allowed hai, sirf AI-seekhe jawab ke liye).
5. Memory **workspace-wise** hai aur role-wise: kisi ek client ka seekha doosre client ko nahi dikhta.

**Dhyan rakhein:**
- Limit: **60 sawaal per 24 ghante** (har insaan ka, saare workspaces milake) aur **10 minute mein 12**. Zyada hone par "That's a lot of questions in a few minutes. Wait a little and ask again."
- AI jawab galat ho sakta hai; bade budget badlav se pehle khud check karo.
- Suggested actions: pause campaign, pause ad, shift budget, create alert. Koi bhi bina aapke approval ke nahi hota.
- Chats sirf aapke hain; organization ke baaki log nahi dekhte.
**Aam dikkatein:**
- "The copilot isn't available right now." + **AI settings** → reason padho: "Your plan doesn't include the AI assistant.", "Your organization is read-only until a plan is active.", "Your organization is out of AI tokens." (tokens kharido), ya 60 sawaal poore.
- "AI isn't available on this deployment yet. Ask the platform administrator to add an AI key." → Platform admin se AI key lagwao.
- Jawab nahi mil raha → Sawaal mein campaign ka naam / period likho; ya **New chat** karo.

---

## AI Campaign Agent (Ashniva)

**Kya hai:** AI jo aapke plain brief se Meta aur Google par poora campaign (campaign, ad sets, ads) draft banata hai. Kuch bhi live nahi hota jab tak aap approve na karo; sab kuch **paused** banta hai.
**Kahan milta hai:** Manage → **AI Campaign Agent** (`/w/<workspace>/agent`). Chhota chat har page par neeche-right ke floating **Ashniva** bubble se (agent page par bubble chhup jata hai).
**Kaun use kar sakta hai:** `campaigns:edit` (Owner, Admin, Manager) — menu aur bubble sirf inko dikhte hain. Plan mein **AI assistant** (build/rewrite ke liye) aur **Campaign builder** (build/launch ke liye) chahiye. Organization locked ho to chat band ("read-only"). View-only log purane runs dekh sakte hain agar URL se aaye.
**Kaise use karein:**
1. Page kholo. Chat mein likho kya chalana hai, kahan, aur budget. Example: "Diwali offer in Jaipur on Meta and Google, ₹50,000, I want leads…". Shuru karne ke 3 chips: **Get leads**, **Increase sales**, **Store visits** (text box bhar dete hain, aap aage likho). Hindi/Hinglish mein bhi likh sakte ho.
2. **Questions:** Ashniva sirf wahi puchhta hai jo missing ho, tap-to-answer chips ke saath. Jawab chip se, ya "Or type your own answer…" se. Jab sab sawaalon ka jawab ho jaye to **Send answers**. Baaki ke liye "Answer every question".
3. **Plan:** platform-wise budget (donut chart), har platform ka account, structure, "Kyun?" wajah, estimated results aur cost/result, AI tokens ka anuman, aur warnings ya "Not included for now" (jo platform chhoda gaya). Do raaste:
   - **Theek hai, banao** → build shuru.
   - **Budget badlo** → **Kul budget (<currency>)** aur har platform ka slider (jod hamesha 100%) → **Update plan** (Ashniva plan dobara banata hai) ya **Rehne do**.
4. **Build:** progress dikhta hai ("Building…", platform-wise steps).
5. **Review:** "Review · everything is a draft, nothing is live". Har platform ka draft: campaign ka naam, budget, issues (lal = zaroori fix, peela = warning), "Kyun?" wajah, ad groups aur ads, ad ka preview ("Preview is approximate; the platform decides the final layout."). Kisi ad par **Rewrite** (ek ad dobara likhwana). **Builder** link se normal campaign builder mein draft khulta hai.
6. **Safety check** aur **Launch as paused:** drafts platform par paused ban jaate hain. Jin drafts mein error ho ya client approval baaki ho wo is baar nahi jaate ("Only Meta will launch; the rest after they are fixed.").
7. **Done!** + har platform ka card: created · **Paused**/**Live**, **Builder mein kholo**, aur fail hone par **Try again**. Platform par ad review hone ke baad wahi "Turn on" dabao.

**Screen par kya hai:**

| Button / field | Kya karta hai |
|---|---|
| Stepper: **Brief**, **Questions**, **Plan**, **Build**, **Review**, **Launch** | Aap kis step par ho. Atak jaye to wahi step lal dikhta hai. |
| **Naya run** / **Naya** (bubble) | Nayi brief shuru. |
| **Poora page** (bubble) | Chhota chat se full page par jaana (run saath jaata hai). |
| Chat box + **Send** (arrow) | Brief/jawab bhejna. **Enter** = bhejo, **Shift+Enter** = nayi line. Mic wala button abhi band hai ("Phase 2"). |
| **Ashniva ne brief se ye samjha** | Goal, Product, Offer, Platforms, Locations, Budget, Kab se, Kab tak, Umar, Kaun, Language, Form kahan?, Website, Tone. Peela dashed box "? to be asked" = abhi puchna baaki. |
| **Stop this run** (**Stop run** / **Rehne do**) | Run roko; ban chuke drafts builder mein rehte hain, kuch launch nahi hota. Sirf Questions, Plan ya Review step mein. |
| **Fix it for me** | Run fail ho jaye to dobara koshish. Status list mein "Stopped". |
| **View or change the plan** / **Review board kholo** / **Live dekho** / **Results dekho** (bubble) | Full page par jaane ke links. |
| **Purane runs** | Pichhle runs ki list (naam, kitni der pehle, status badge: **Questions**, **Plan ready**, **Building**, **Review**, **Launching**, **Done**, **Stopped**, **Cancelled**). Click se wahi run khulta hai (`?run=<id>`). |
| Client approval badge | Draft par: **Client approval pending** / **Client approved** / **Client asked for changes** / **Approval cancelled**. Pending hone par woh draft launch nahi hota. |

**Dhyan rakhein:**
- Har step AI tokens leta hai (ankit: brief ~1,500, plan ~1,000, build ~6,000, plus rewrite). Plan card par "AI tokens ~N" anuman dikhta hai.
- Safety check ki ek line "A payment method must be set on the platform" hamesha warning (peela) dikhti hai; platform par payment method khud lagana hota hai.
- Pehle se connected ad account chahiye: **Integrations** mein Meta/Google jodo, warna platform "Not included for now" mein aata hai.
- Forecast tab hi aata hai jab pichhla data ho; warna "Not enough data to forecast yet".
**Aam dikkatein:**
- Chat band ("You don't have permission to create campaigns") → `campaigns:edit` chahiye.
- Chat band, "Ashniva is working…" → Build/launch chal raha hai; thoda ruko.
- Error me "AI isn't available..." → AI key ya AI tokens ka masla; **Settings → AI tokens** dekho.
- Build ke baad ek platform fail → uske card par **Try again**, ya **Builder mein kholo** se khud theek karo.

---

## Activity log

**Kya hai:** Organization mein hue har badlav ka record: kisne kya kiya aur kab.
**Kahan milta hai:** Setup → **Activity log** (`/w/<workspace>/activity`).
**Kaun use kar sakta hai:** `audit:view` (Owner, Admin). Baaki ko menu nahi dikhta; URL kholne par "Activity log is limited to admins".
**Kaise use karein:**
1. **Activity log** kholo. Records din ke hisaab se group hote hain: "Today", "Yesterday", phir "Monday, 14 December 2026".
2. Har row: icon, **kisne** (ya "System"), **kya kiya**, **kispar**, aur dahine samay (jaise 3:45 PM).
3. Aur purane dekhne ke liye neeche **Load more**.

**Screen par kya hai:**

| Hissa | Kya karta hai |
|---|---|
| Din ka heading | Us din ke saare records. |
| Row ka text | "<naam> paused / activated / changed the budget of ... / connected ... / invited ... / removed ... / created workspace ..." wagairah. |
| Extra detail | Budget badle to "from ₹X to ₹Y"; role badle to "role manager → admin". |
| **Load more** | Agle 50 records. |

**Dhyan rakhein:**
- Yeh poore **organization** ka log hai (sab workspaces ka), sirf is workspace ka nahi.
- Jo action ka naam app ko nahi pata, woh raw naam (jaise `campaign.paused`) mein dikhta hai.
- Log mein campaigns, integrations, team, workspaces, branding, API keys, billing, leads (status/note/value), rules, reports, AI tokens, alert channels, conversions settings, aadi ke badlav aate hain.
**Aam dikkatein:** "Nothing here yet" → Abhi koi badlav record nahi hua. Koi record nahi dikh raha jo aapne kiya → Sirf wahi actions log hote hain jinke liye app mein audit lagaya gaya hai.

---



# Bhaag 2: Ads: Integrations, Campaigns, Creatives, Automations, Spend, Conversions
Roles ka short yaad: **Owner** aur **Admin** = `integrations:manage` + `campaigns:edit`. **Manager** = `campaigns:edit` (integrations nahi). **Analyst** aur **Client** = sirf dekh sakte hain (`data:view`). Plan table: Free trial sab kuch; Starter me sirf Campaign builder + AI assistant; Growth me Scheduled reports, Automation rules, Conversions API, Dashboards; Agency me Growth ka sab + Public API + White-label. (Plan ki list Platform admin se badal sakti hai, to default maano.)

---

## Integrations

**Kya hai:** Yahan ad platforms connect hote hain, ad accounts workspace me assign hote hain, aur CRM / website leads, CRM sync aur Google Sheets / BigQuery export set hota hai. Sab data sync isi page se shuru hota hai.

**Kahan milta hai:** Sidebar ke neeche **Integrations** (workspace ke andar) → `/w/<workspace>/integrations`. Page upar se neeche ye sections dikhata hai: 3 step wala "How connecting works" strip, **Ad platforms**, **Connections**, **Ad accounts**, **CRM & website leads** (+ **Google Ads lead forms**), **CRM sync**, **Exports**.

**Kaun use kar sakta hai:** Page sab dekh sakte hain. Connect / Sync now / Disconnect / account assign sirf `integrations:manage` (Owner, Admin). Baaki roles ko **Connect** button disabled dikhta hai aur CRM / Exports sections hide ho jate hain. Organization "locked" (plan active nahi) ho to **Connect** disabled hota hai aur **Choose a plan** link aata hai. **CRM & website leads** ke liye plan me Public API chahiye (Agency / Trial); **CRM sync** ke liye Conversions API (Growth+ / Trial); **Exports** ke liye Scheduled reports (Growth+ / Trial). Plan na ho to upgrade card dikhta hai.

**Kaise use karein:**

*A. Normal platform connect karna (Meta, Google, LinkedIn, Microsoft, Snapchat, Pinterest, Amazon, X, Spotify, Yahoo, Reddit, Quora ...)*
1. Integrations kholo. **Ad platforms** me platform ka card dhundo. Card ke upar badge hota hai: **Connected**, **No ad account**, **Coming soon**.
2. **Connect** dabao. Platform ka login page khulega. Wo login use karo jisme ad accounts dikhte hain (Business Manager / MCC admin).
3. Access allow karo. Wapas aate hi toast aata hai: **<Platform> connected** ("N ad accounts found. Your data is syncing now.").
4. **Connections** me nayi row aati hai. **Ad accounts** me accounts dikhte hain; jo accounts is workspace ke hain wahi sync aur reports me aate hain.
5. Doosra login jodna ho to card ka button ab **Connect another login** ho jata hai.

*B. Apni API keys wale platforms (Outbrain, The Trade Desk, Criteo, Apple Ads, Taboola)*
1. **Connect** dabao. **Connect <Platform>** dialog khulta hai, jisme fields hote hain:
   - Outbrain: **Amplify API token**
   - The Trade Desk: **API token**, **Partner ID**
   - Criteo: **Client ID**, **Client secret**
   - Taboola: **Client ID**, **Client secret**
   - Apple Ads: **Client ID**, **Team ID**, **Key ID**, **Private key (PEM)**
2. **Where to find them** link platform ka doc kholta hai. Keys bharo → **Check and connect**. Button "Checking keys…" dikhata hai; galat key ho to error isi dialog me aata hai.
3. Owner of platform (super admin) ko extra button **Use the admin console keys** dikh sakta hai.

*C. Shopify*
1. **Connect** → **Connect Shopify** dialog → **Store domain** (jaise `your-store.myshopify.com`; sirf `your-store` likhne par bhi chalega) → **Continue to Shopify** → Shopify par app approve karo.

*D. Sync now / Disconnect (Connections section)*
1. Connection row ke **...** (Connection actions) menu me **Sync now** (jab sync "Syncing…" ho tab disabled) ya **Disconnect**.
2. **Sync now** dabane par toast: **Sync started** ("Fresh data will appear in a minute.").
3. **Disconnect** par confirm dialog: "Its N ad accounts and all synced campaigns and history will be removed from every workspace. Your campaigns on the platform itself are not affected." → **Disconnect**.
4. Access expire ho jaye to row par **Access expired** (ya **Sync failed**) badge aata hai; saath me **Reconnect** button. Keys wale platforms me Reconnect nayi keys dalne ko bolta hai (upar card use karo).

*E. Ad account ko workspace me daalna / hatana*
1. **Ad accounts** table me **Workspace** column ka dropdown kholo → workspace chuno ya **Not assigned**. Toast: **Ad account assigned** / **Ad account unassigned**.
2. Sirf assigned accounts sync hote aur reports me gine jate hain.
3. Dusre workspace ke logins / accounts chhupe rehte hain. **Show N logins/accounts in other workspaces** dabao to dikhte hain (taaki move kar sako); **Hide other workspaces** se wapas chhup jate hain.

*F. Sample data*
1. **Connections** card ke upar **Load sample data** dabao → fake account, campaigns aur numbers aate hain (row par violet badge **Sample data**). Hatane ke liye **Remove sample data**.

*G. CRM & website leads (Webhook / API se leads lena)*
1. **New connection** dabao → **Connection name** (jaise "Zoho CRM") → **Create connection**.
2. Agle screen par **Webhook URL (key included)**, **API URL**, **API key** aur code samples (tabs) dikhte hain. **Key sirf abhi dikhti hai**: Copy karke **Done**.
3. CRM / website me ye URL ya key lagao aur lead bhejo. Row par "last received ..." aur lead count badhta hai.
4. Row ke buttons: **History** (kya aaya: Added / Updated / Rejected, har 5 sec refresh), **Map fields**, **Send back**, **Remove**.
5. **Map fields** (Map fields · <name>): har cheez ke liye CRM ka field naam likho. Rows: **Lead id, Full name, First name, Last name, Email, Phone, Status / stage, Note, Source, Campaign, Created date, Deal value**. Khali chhodoge to common naam (email, phone, mobile, status...) apne aap dhundhe jate hain. Niche stage table: **Their stage** → **Our stage**, **Add a stage**, aur **Try it** box me sample lead JSON paste karke **preview** dekho ("This is how the lead would be read"). **Save mapping**. Purane leads badalte nahi.
6. **Remove** → **Remove connection**: key aur webhook turant band; aaye hue leads rehte hain.

*H. CRM ki API se leads padhna ("Read a CRM's API") — Carelix jaisa koi bhi CRM*
Carelix ke liye alag button nahi hai; ye wahi generic raasta hai (test me Carelix feed isi tarah set hota hai: list ka path `data`, key header `X-Api-Key`).
1. **Read a CRM's API** dabao → **Connect a CRM by its API** dialog, step 1:
   - **Name**, **Leads address (API URL)** (https:// se shuru hona chahiye).
   - **Key goes in this header** (jaise Authorization ya X-Api-Key) aur **Key** (agar word hai to likho, jaise `Bearer abc123`).
   - Agar CRM pehle token maangta hai: **The CRM needs a login first (token / OAuth)** kholo → **Login address**, **Body is** (Form / JSON), **Token is at**, **Sent as**, **Login body**.
   - **Request type** GET ya POST (POST me **Body (JSON)**; `{{since}}`, `{{page}}`, `{{pageSize}}`, `{{cursor}}` use ho sakte hain).
   - **Where is the list of leads?** (jaise `data.items`; khali = poora answer hi list hai).
   - **More options: only new leads, paging, how often**: **Only changed since (parameter)**, **Date format**, **Page parameter**, **Page size parameter**, **Leads per page**, **First page number**, **Cursor parameter**, **Next cursor is at**, **Or: next page link is at**, **Read every (minutes)** (1 se 1440).
   - **Test the connection** dabao: "Connected. The first page has N leads." aana chahiye. Phir **Next: map the fields**.
2. Step 2 me fields map karo (G.5 jaisa) → **Connect and read leads**. Leads **Leads → CRM & website** me aate hain.
3. Row ke buttons: **Read now** (agar paused ho to **Resume**), **Settings**, **Send back**, **Map fields**, **History**, **Remove**. Padhna fail ho to row par lal "Last read failed: ..." ya "Paused: ..." dikhta hai.
4. **Send back** (Send changes back · <name>): jab team lead ka stage / value / note badle to CRM record update ho. Fields: **Request type** (PATCH / PUT / POST), **Update address** (`{{id}}` = CRM ka lead id), **What to send (JSON)** (`{{status}}`, `{{value}}`, `{{note}}`, `{{name}}`, `{{email}}`, `{{phone}}`), **What the CRM calls each stage**. Padhne wale key / login hi use hote hain (agar CRM padha ja raha hai). **Show what would be sent** se preview, phir **Turn on** / **Save**; band karne ko **Turn off**.

*I. Google Ads lead forms*
1. **Google Ads lead forms** card → **Set up** → **Webhook URL** aur **Key** dikhte hain (sirf ek baar) → dono Copy karo.
2. Google Ads me lead form extension → **Webhook integration** → paste → test lead bhejo.
3. Naya URL / key ke liye **Rotate** (confirm: purana turant band). 

*J. CRM sync (HubSpot, Zoho CRM, Salesforce, LeadSquared)*
1. Provider card me **Connect**. HubSpot / Zoho / Salesforce: sign-in page khulta hai. LeadSquared: **Connect LeadSquared** dialog: **Region**, **Access key**, **Secret key** → **Check and connect** (keys: LeadSquared → My Account → Settings → API and Webhooks). LeadSquared ke baad webhook URL + header (`X-Ashniva-Token`) ek baar dikhta hai (optional; seconds me update ke liye).
2. Connect hone par card par badge: **Syncing** / **Paused** / **Reconnect needed**, aur 4 switches:
   - **Send new leads** (naye leads CRM me jayen)
   - **Bring back stages** (CRM ke stage / value wapas aayen; har 15 min)
   - **Write changes back to <CRM>** (status, value, owner, notes)
   - **Bring in new <CRM> leads** (sirf tab jab "Bring back stages" on ho)
3. Buttons: **Sync now** (expired ho to **Reconnect**, paused ho to **Resume**), **Stage mapping**, **Send existing leads**, **Bring in existing leads**, **Log**, dustbin icon (Disconnect).
4. **Stage mapping** (<CRM> stages → lead status): har CRM stage ke aage status chuno ya **Ignore**; **Value field** (jis field se deal value aaye; LeadSquared me schema naam jaise `mx_Deal_Value`); **Fill the gaps with suggestions**; **Save mapping** (agle pull se lagu).
5. **Send existing leads**: **From** / **To** date → **Send leads** (purane leads batch me jate hain, copy nahi banti; chalte hue **Stop** ka button aata hai aur progress bar).
6. **Bring in existing leads**: **Created in the last (days)** (max limit dialog me likhi hoti hai) → **Bring in leads**.
7. Disconnect: dustbin → "Disconnect <CRM>? Leads already sent stay in it; nothing comes back any more." → **Disconnect**.
8. Niyam: jo change baad me hua wahi jeetta hai (dono taraf). Naye leads connect ke baad se jate hain; purane ke liye **Send existing leads**.

*K. Exports (Google Sheets / BigQuery, roz subah)*
1. **Add Google sign-in** (ya destination ke **Set up** dialog me **Sign in with Google**). Ye Google Ads wale sign-in se alag hai.
2. **Google Sheets** ya **BigQuery** card → **Set up**: **Google account**; Sheets me **Create a new spreadsheet** / **Use an existing one** (**Spreadsheet link or id**); BigQuery me **Google Cloud project id**, **Dataset**, **Location (new datasets)**. Neeche **Datasets** (tick): **Campaign daily**, **Leads**, **Website daily**, **Lead ROI**; aur contact details ka switch (**Include contact details**). → **Set up export**.
3. Phir **Export now** (pehli copy turant), **Settings**, **Daily** switch (on / off), **Run log**, **Remove**. Badge: **Daily at HH:00** / **Paused** / **Off**. Sheets me har dataset ka alag tab (90 din), BigQuery me har dataset ka table (har run 3 din update, pehla run 90 din).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Platform card **Connect** / **Connect another login** | OAuth sign-in ya keys dialog kholta hai |
| Card badge **Connected / No ad account / Coming soon** | Is workspace me login ka haal |
| **Not available yet** (disabled) | Platform ki API keys server par set nahi; admin se kaho |
| **On the roadmap** (disabled) | Platform abhi supported nahi |
| **Choose a plan** | Org locked ho to billing page |
| Connections **...** → **Sync now** / **Disconnect** | Sync chalao / login hatao |
| Sync badge **Synced 5m ago / Queued / Syncing… / Sync failed / Access expired / Waiting for first sync** | Sync status (hover par asli error) |
| **Reconnect** | Login dobara karo |
| **Load sample data / Remove sample data** | Demo data on/off |
| Ad accounts columns **Account, Account ID, Currency, Last synced, Workspace** | Account list; Workspace dropdown se assign |
| **Show N ... in other workspaces** | Dusre workspace ke items dikhao |
| **Read a CRM's API**, **New connection** | CRM & website leads ke do raaste |
| **Read now / Resume / Settings / Send back / Map fields / History / Remove** | CRM lead source row ke actions (upar G-H) |
| **Rotate** / **Set up** (Google Ads lead forms) | Webhook key banao / badlo |
| CRM sync switches, **Sync now, Stage mapping, Send existing leads, Bring in existing leads, Log** | Upar J |
| Exports **Add Google sign-in, Set up, Export now, Settings, Daily, Run log, Remove** | Upar K |

**Dhyan rakhein:**
- Platform "Connected" tab dikhta hai jab is workspace ka koi account us login se juda ho. Agar login hai par accounts dusre workspace me hain to card par likha aata hai "Used by another workspace...".
- Sirf Meta ke leads sync hote hain. Dusre platforms par card likhta hai "Ads and reports only: leads from <Platform> aren't synced yet."
- TikTok, Swiggy, Zepto, Naukri code me hain par app me chhupe hain.
- Plan ki ad account limit full ho to naya account add nahi hota (toast: "no ad account was added to this workspace").
- Disconnect ek workspace se nahi, **har workspace se** account aur history hata deta hai.
- CRM key / secret dobara nahi dikhte ("Saved. Leave empty to keep it.").
- Exports roz ek baar, workspace ke time zone me chalte hain.

**Aam dikkatein:**
1. "Signed in, but that login has no ad account" → platform par ad account banao, phir **Sync now**, ya doosra login connect karo.
2. **Access expired** → **Reconnect** dabao; keys wale platform me nayi keys dalo.
3. Card par "Used by another workspace" → us company ka apna login connect karo ya **Ad accounts** me account is workspace me move karo.
4. **Not available yet** → server par us platform ke keys nahi; Platform admin / developer se kaho.
5. CRM test me "Couldn't read the CRM" → URL https hai?, key header sahi hai?, "Where is the list of leads?" path sahi hai?, **Test the connection** dubara chalao.

---

## Campaigns (list)

**Kya hai:** Sab connected platforms ke campaigns ek table me, totals ke saath. Yahin se pause / activate aur daily budget badla jata hai.

**Kahan milta hai:** Manage → **Campaigns** → `/w/<workspace>/campaigns`.

**Kaun use kar sakta hai:** Sab roles dekh sakte hain. Switch, budget edit, **Create campaign**, **Build with AI**, bulk Pause / Activate sirf `campaigns:edit` (Owner, Admin, Manager).

**Kaise use karein:**
1. Campaigns kholo. Agar koi ad account nahi to "No ad accounts connected" aur **Connect a platform** button dikhta hai.
2. Upar date range (**DateRangePicker**) badlo; 4 tiles (**Spend**, **Conversions**, **Cost / conv.**, **ROAS**) us range ke total dikhate hain.
3. **Search campaigns…** me naam likho; **Platform**, **Status** (All statuses / Active / Paused / Archived), aur (agar 1 se zyada account ho) **Ad account** dropdown se chhaano. **Reset** sab filter hata deta hai.
4. Kisi column header par click karke sort karo (default: Spend ghatate kram me).
5. Row par click karo to **Campaign detail** khulta hai.
6. Pause / activate: row ka **Status** switch. Toast: **Campaign paused** / **Campaign activated**.
7. Daily budget badalna: **Daily budget** cell ka link dabao → **Edit daily budget** dialog → amount → **Save budget**. Agar 50% ya zyada badlav ho to peela warning aata hai ("Large changes can send the campaign back into the platform's learning phase.").
8. Bulk: checkbox se rows chuno (ya header ka **Select all**). Upar bar dikhta hai "N selected" + **Pause** + **Activate** + X (**Clear selection**). Toast: "N campaigns paused" ya "N paused, M failed".
9. **Drafts** card (agar adhure campaigns hon): har draft par **Continue** (builder me wapas) aur dustbin (**Delete draft**). Max 5 dikhte hain.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Create campaign** | `/campaigns/new` builder kholta hai |
| **Build with AI** | AI Campaign Agent page kholta hai |
| Date range picker | Numbers ki range |
| **Search campaigns…**, **Platform**, **Status**, **Ad account**, **Reset** | Filters |
| Columns: **Campaign, Status, Daily budget, Spend, Impr., Clicks, CTR, Conv., Cost / conv., ROAS** | Impr. chhoti screen par chhup jata hai. Doosri currency wale rows me neeche "≈ ..." workspace currency me dikhta hai |
| Status switch + dot | Pause / Activate (sirf ACTIVE ya PAUSED rows par) |
| Daily budget (pencil) | Budget dialog. Agar campaign-level budget nahi to "X total" ya "—" dikhta hai |
| Footer **Total · N campaigns** | Sab rows ka jod |
| Bulk bar **Pause / Activate / Clear selection** | Ek saath status badlo |
| **Drafts** → **Continue**, **Delete draft** | Adhura campaign aage badhao / hatao |

**Dhyan rakhein:**
- Archived / purane status wali rows select nahi hoti.
- Hidden platforms ke campaigns list me nahi aate.
- Organization locked ho to pause / activate par billing error (402) aata hai.

**Aam dikkatein:**
1. Table khali: "Campaigns appear here after your ad accounts finish syncing." → Integrations me **Sync now** karo.
2. Bulk me "M failed" → platform ne ek-do ko mana kiya; un campaigns ko alag se try karo.
3. Budget cell sirf "—" hai → campaign ka budget ad group / ad set par hota hai; detail page par check karo.

---

## Campaign detail

**Kya hai:** Ek campaign ka poora view: numbers, chart, AI analysis, ad groups, ads, ad preview aur activity.

**Kahan milta hai:** Campaigns list me row par click → `/w/<workspace>/campaigns/<campaignId>`. Upar **← Campaigns** se wapas.

**Kaun use kar sakta hai:** Sab dekh sakte hain. Active/Paused switch aur budget button sirf `campaigns:edit` aur campaign ACTIVE ya PAUSED ho tab. AI analysis sirf `campaigns:edit` ko (aur jab AI available ho).

**Kaise use karein:**
1. Upar naam, platform, ad account, objective, start date dikhte hain. Date range badalne ko **DateRangePicker**.
2. **Active / Paused** switch se campaign on/off. **Budget: <amount>/day** button se budget dialog (same jaisa list me).
3. **Alerts on** / **Muted until ...** button (bell): unusual-spend alerts is campaign ke liye mute karo: **Mute for a day / 7 days / 30 days**, ya **Turn alerts back on**.
4. 6 tiles: **Spend, Impressions, Clicks, CTR, Conversions, ROAS**. Chart (**PerformanceChart**) din-ba-din.
5. **AI campaign analysis**: **Analyse performance** (baad me **Refresh**). AI tokens khatam hon to **Buy AI tokens** link dikhta hai.
6. Agar koi ad "thak" gaya ho to **Tired ads** card aata hai (neeche Creatives section me).
7. Tabs: **<Ad group term>s** (platform ke hisab se Ad sets / Ad groups / Campaigns), **<Ad term>s**, **How it looks**, **Activity**.
   - Ads tab me har ad ke aage **Preview** button → **How it looks** tab me wahi ad khulta hai.
   - **How it looks**: do sub-tabs **Placements** (alag-alag jagah ad kaisa dikhega) aur **Creative files** (photo / video; card ke liye **Previous card** / **Next card**, aur **Download image / video**).
   - **Activity**: kisne kab pause / activate / budget badla / builder se banaya.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Switch **Active / Paused** | Campaign status badlo |
| **Budget: ...** | Daily budget dialog |
| **Alerts on / Muted until ...** | Spend-spike alerts mute / unmute |
| Tabs **<Ad groups> / <Ads> / How it looks / Activity** | Neeche ke tables |
| Ad groups table columns | Status, Ads count, Spend, Clicks, CTR, Conv., Cost / conv., ROAS |
| Ads table columns | Status, Spend, Impr., CTR, Conv., ROAS, **Preview** |
| **Analyse performance / Refresh** | AI report (pichhle 30 din) |

**Dhyan rakhein:**
- Agar ad account ki currency workspace se alag ho to page par amounts ad account ki currency me hote hain (neeche chhoti line me likha hota hai).
- Kuch platforms me budget campaign par nahi, ad group par hota hai; tab button "X/day across ad sets" dikhata hai.

**Aam dikkatein:**
1. Switch nahi dikh raha → role Analyst/Client hai ya campaign Archived hai.
2. "This campaign is not available" → platform is workspace me hidden hai.

---

## Create campaign (Campaign builder)

**Kya hai:** Har platform ka apna form (jaise uske ads manager me), live ad preview ke saath. Campaign, ad group / ad set aur ads ek hi jagah banate hain; autosave hota hai; publish par platform par ban jata hai.

**Kahan milta hai:** Campaigns → **Create campaign**, ya Manage → **Ad formats** se platform chun kar → `/w/<workspace>/campaigns/new` (draft: `?draft=<id>`, platform shortcut: `?platform=META`).

**Kaun use kar sakta hai:** `campaigns:edit` (Owner, Admin, Manager) aur plan me Campaign builder (Starter me bhi hai). Analyst / Client ko "no access" screen. Org locked ho to **Choose a plan to create campaigns** dikhta hai aur kuch save / publish nahi hota.

**Kaise use karein:**
1. **Create campaign** dabao. Step 1 screen: **Where do you want to advertise?** Connected platform ke tile par click karo (neeche likha hota hai "N ad accounts"). Connected nahi hai to **Connect another platform (N more)** kholo; wo tile Integrations par le jata hai. "Coming soon" wale tile disabled hain.
2. Agar us platform ke 1 se zyada account hain to **Ad account** chuno.
3. Platform ke setup sawal (jaise objective / campaign type) cards me chuno. Ye platform ke hisab se alag hote hain; agle sawal pichhle par depend karte hain.
4. **Campaign name** likho (kam se kam 2 akshar) → **Continue**. Agar kuch baaki hai to button ke paas likha hota hai ("Select an ad account to continue" jaisa).
5. Builder screen: upar naam badal sakte ho (**Campaign name** field), neeche status text: "Saving… / Draft saved / Couldn't save, retrying on next change". Har badlav autosave hota hai.
6. Baayein **tree** me Campaign → ad group → ad dikhte hain. Har node ke saath **Duplicate** aur **Delete** icons, aur **+ Add <ad group>** / **+ Add <ad>** links. Node par click karke uski fields bharo. Fields sections me bante hain; galti wali field par error aata hai.
7. Beech me form, daayein **Ad preview** (chhoti screen par **Preview** button se). Neeche **Back** (pichhla node ya Campaigns) aur **Next: <node>**; aakhri node par **Review & publish**.
8. **Fill with AI** (agar AI on): dialog me brief likho → **Fill with AI**; toast "AI filled N fields". Tokens na hon to button **Buy AI tokens** ban jata hai.
9. **Review & publish** → Review screen: **Pre-publish checks** (har problem par **Fix** button seedha us field par le jata hai), campaign / ad group / ad ka summary, aur **Edit** (wapas builder).
10. Right panel **Publish**: **Publish to <Platform>**. Campaign paused ya active (launch status ke hisab se) banta hai. Problem hone tak button disabled ("Fix N problems to publish").
11. **AI review** card (agar AI on): AI review card ke run button se policy risk, weak copy, targeting gaps (High / Medium / Low).
12. Publish ke baad "Campaign published" screen: **Create another** ya **View campaign**.
13. **Client approval** card: **Send to client for approval** (title + **Note for the client (optional)** → **Send**) agar `approvals:send`. Client approve kare tabhi publish unlock. Baad me badlav ho to **Send new version**. Owner / Admin ke liye **Publish without approval…** (Reason zaroori, kam se kam 3 akshar → destructive button; audit log me jata hai).
14. Adhura draft Campaigns page ke **Drafts** card me **Continue** se wapas milta hai.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Platform tiles, **Ad account**, setup cards, **Campaign name**, **Continue** | Step 1 (start) |
| **Connect another platform**, **Go to Integrations**, **Add or assign ad accounts**, **Switch to <workspace>** | Jab account na ho to raaste |
| Top bar: **Campaign name**, save status, **Fill with AI**, **Preview**, **Review & publish** | Builder header |
| Tree: node, **Duplicate**, **Delete**, **+ Add ...** | Structure badlo |
| **Back / Next: ... / Review & publish** | Node-to-node navigation |
| **Ad preview** panel | Platform ke placements me live preview |
| **Pre-publish checks** + **Fix** | Galtiyan aur seedha jump |
| **Publish to <Platform>** | Asli launch |
| **AI review** | AI se pre-check |
| **Client approval**: **Send to client for approval / Send new version / Publish without approval…** | Client ki manzoori |

**Dhyan rakhein:**
- Platform ka account connect hona zaroori hai; warna "Connect a <Platform> ad account first."
- "Coming soon" platforms ke liye campaign nahi ban sakta (unki API open nahi).
- Jab tak client approval maanga gaya ho aur mila na ho, publish lock rehta hai (Owner / Admin override kar sakte hain).
- Draft status: **Draft, Launching, Launched, Partly launched, Launch failed**.

**Aam dikkatein:**
1. **Continue** disabled → platform, ad account, setup choice, ya naam (2+ akshar) baaki hai.
2. "Couldn't save, retrying on next change" → internet check karo, ek aur badlav karo; toast "Your last changes to the campaign draft couldn't be saved" aaye to page dobara kholo.
3. **Launch failed** draft → Drafts me error line dikhti hai; **Continue** se theek karke dobara publish.
4. Publish disabled → **Pre-publish checks** me **Fix** se saari problems theek karo.

---

## Ad formats

**Kya hai:** Platforms ki gallery; ek platform par click karo to seedha uska campaign form khulta hai.

**Kahan milta hai:** Manage → **Ad formats** → `/w/<workspace>/formats`.

**Kaun use kar sakta hai:** `campaigns:edit` (Owner, Admin, Manager). Baaki ko "You can't create ads in this organization". Org locked ho to "Choose a plan to create ads".

**Kaise use karein:**
1. **Ad formats** kholo. Groups: **Social**, **Search and shopping**, **Native**, **Audio and programmatic**, **Stores**, (**More**).
2. Platform card par click karo (card par badge **N accounts** ya **Not connected**, neeche channels jaise Feed / Stories).
3. Aap `/campaigns/new?platform=<PLATFORM>` par chale jaate ho, jahan Create campaign wala builder chalta hai (upar dekho).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Platform card | Us platform ka builder kholta hai |
| Badge **N accounts / Not connected** | Is workspace me us platform ke accounts |

**Dhyan rakhein:** Not connected platform par bhi click chalta hai, par builder me "Connect ... first" notice milega.

**Aam dikkatein:** Page khali "no access" → role Manager+ nahi hai; Admin se role badalwao.

---

## Creatives

**Kya hai:** Images / videos ki library, jo campaign builder me ads ke liye use hoti hai. Saath me "Tired ads" (thake hue ads) ki list.

**Kahan milta hai:** Manage → **Creatives** → `/w/<workspace>/creatives`.

**Kaun use kar sakta hai:** Sab dekh sakte hain; **Upload** aur **Delete** `campaigns:edit` (Owner, Admin, Manager). **Make new variants** ke liye `campaigns:edit` + AI on.

**Kaise use karein:**
1. **Upload** dabao (ya files page par drag-drop karo). Formats: PNG, JPG, WebP, GIF, MP4, MOV, WebM. Ek baar me 10 files; image 30 MB se kam, video 200 MB tak. Toast: "N files uploaded".
2. Tabs **All / Images / Videos** aur **Search by file name…** se dhundo.
3. Card ke **...** (Creative actions) me **Copy link** ("Link copied") ya **Delete** → confirm "Delete '<name>'?" ("Ads already running on ad platforms keep their copy.").
4. **Tired ads** (jab hon): har row me ad, campaign, "CTR −N%" aur sparkline. **Make new variants** dabao → dialog "New copy for '<ad>'": **Variants** (count), **Language**, **Direction (optional)** → **Write variants**. Phir variants me se tick karo (har variant me **Copy prompt**, **Generate image** agar on, **Upload your image**) → **Open N in builder as draft**. Wapas ke liye **Start over**. Kuch publish nahi hota.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Upload** / drag-drop | Files library me daalo |
| Tabs **All / Images / Videos**, search | Chhaano |
| Card **...** → **Copy link**, **Delete** | Link copy / hatao |
| **Tired ads** → **Make new variants**, **Write variants**, **Open N in builder as draft** | AI se naya copy aur draft |

**Dhyan rakhein:** Library me max 500 items dikhte hain (naye pehle). Delete sirf library se hatata hai, chalte ads nahi.

**Aam dikkatein:**
1. Upload fail → file type / size dekho (upar).
2. **Make new variants** nahi dikhta → AI off hai ya role Manager+ nahi.

---

## Creative insights

**Kya hai:** Har ad creative ko AI tag karta hai (hook, offer, format, people, colors, CTA...) aur batata hai kaunse tag se results behtar. Saath me competitors ke ads.

**Kahan milta hai:** Analyze → **Creative insights** → `/w/<workspace>/creative-insights` (tabs: `?tab=ads`, `?tab=competitors`).

**Kaun use kar sakta hai:** `data:view` (sab). Tagging, tag edit, competitors add / edit sirf `campaigns:edit`; **Tag ads** ke liye plan me AI assistant bhi.

**Kaise use karein:**
1. **What works** tab (default): upar "N of M ads with spend are tagged". **Tag ads** dabao (AI tokens lagte hain; same creative ek hi baar padha jata hai) — toast "N creatives queued for AI tags". Switch **Tag new ads automatically** naye ads khud tag karta hai.
2. Pehle 4 figures: **Tagged spend**, **CTR (spend-weighted)**, **Cost per result**, **ROAS**.
3. **What works** card: winner / loser tags, bharose ka badge (**Very likely / Likely / Unclear / Not enough data**). Condition: tag par kam se kam minimum spend aur 3+ ads.
4. **Compare two tags**: pehla tag chuno, doosra tag ya **All other tagged ads**.
5. Dimension tables (**Hook, Offer, Format, People, Product shown, Dominant colors, Text on image, Call to action, Language, Emotion / tone, Production style**): columns Tag, Ads, Spend, CTR, Cost / result, ROAS, Hook rate, Verdict (**Better / Worse / No clear difference**).
6. **Ads & tags** tab: spend wale ads; har ad par **Edit tags** → dialog "Edit tags": har dimension me tag chuno (kuch me 3 tak) → save (toast "Tags saved"). Aapka badlav tab tak rehta hai jab tak ad ki photo / copy na badle. Source label: **AI / AI (same creative) / Edited**.
7. **Competitors** tab: **Add competitor** → **Name**, **Facebook Page IDs or links**, **Keywords (when there's no Page ID)**, **Countries (2-letter codes)**, **Website (optional)** → **Save**. Row ke **...** me **Edit** / **Remove**; edit me **Keep checking this competitor** switch. **Check now** se turant padho; roz ek baar auto check, Monday ko digest. Neeche **What competitors lean on**, aur "<name>'s ads" list (switch **New this week**). Onboarding se naam mile to **Import from onboarding** jaisa button.
8. Date range sirf **What works** aur **Ads & tags** par lagti hai.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Tabs **What works / Ads & tags / Competitors** | Teen views |
| **Tag ads**, switch **Tag new ads automatically** | AI tagging |
| **Compare two tags** (2 dropdown) | Do tag ki tulna |
| **Edit tags** | Galat tag sudharo |
| **Add competitor, Check now, Edit, Remove** | Competitor list |

**Dhyan rakhein:**
- Competitor ads Meta Ad Library se aate hain; Meta login connect aur API access chahiye. Zyada tar sirf EU countries ke ads padhe ja sakte hain (page par "Coverage" box steps batata hai). Max 25 competitors.
- "Tagging is paused: ..." line AI tokens ya off hone ka karan batati hai.
- Competitor ads me sirf text se tag banta hai (Ad Library API tasveer nahi deti).

**Aam dikkatein:**
1. "No ad spend in this range" → ad-level data sync karo ya lambi date range lo.
2. **Tag ads** disabled → AI blocked; line me wajah likhi hoti hai (jaise tokens).
3. Competitor "No EU country to check" → countries me EU code do ya Ad Library link use karo.

---

## Automations (rules list)

**Kya hai:** Rules jo campaigns ko din-raat dekhte hain aur threshold paar hone par action lete hain (pause, budget badhao / ghatao, notify).

**Kahan milta hai:** Manage → **Automations** → `/w/<workspace>/automations`.

**Kaun use kar sakta hai:** Sab list dekh sakte hain. **New rule**, switch, edit, delete: `campaigns:edit`. Rule on karne / run karne ke liye plan me Automation rules (Growth+, Trial). Plan na ho to save / on karte waqt error aata hai.

**Kaise use karein:**
1. Upar **Waiting for your approval** card (agar kuch pending ho): "Ask me before applying" wale rules, Budget optimizer aur AI copilot ke sujhav. Har row par **Approve** / **Dismiss**. Balanced pair me **Approve both**.
2. **Budget optimizer** card (neeche alag section dekho).
3. Rules list: har rule row me naam, badge **Hourly / Daily**, **Asks first**, sentence "If <conditions> (3d) → <actions>", "Last run ... · N matched" ya "Hasn't run yet". Right me **Active / Paused** switch (toast "Rule paused" / "Rule activated").
4. Row par click → rule detail.
5. Pehla rule: list khali ho to 5 templates dikhte hain (**Pause campaigns with poor ROAS**, **Scale winning campaigns**, **Alert on rising CPC**, **Pause campaigns with high cost per conversion**, **Spending but not converting**) → **Use this rule**.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **New rule** / **Create a rule** | Rule editor |
| **Approve / Approve both / Dismiss** | Pending change lagu / radd |
| Rule row switch **Active / Paused** | Rule on/off |
| Template cards **Use this rule →** | Editor ko template ke saath kholta hai |

**Dhyan rakhein:** Approval mode me kuch platform par tab tak nahi badalta jab tak aap Approve na karo.

**Aam dikkatein:** Rule on nahi hota / "feature" error → plan me Automation rules nahi (Starter).

---

## New rule / Rule detail (rule editor)

**Kya hai:** Rule banane aur badalne ki screen.

**Kahan milta hai:** `/w/<workspace>/automations/new` (nayi rule; `?template=<naam>`) aur `/w/<workspace>/automations/<ruleId>` (purani rule).

**Kaun use kar sakta hai:** Dekhna sab ko; badalna `campaigns:edit` ko (baaki ko fields disabled; new par "no access").

**Kaise use karein:**
1. **New rule** kholo. (Optional) **Describe the rule and let AI set it up** box me ek line likho (kam se kam 10 akshar), **Create with AI**; AI rule bhar deta hai, aap check karke save karte ho.
2. Ya **Start from a template:** chips me se ek chuno. (Non-INR workspace me template ke amounts example hain, apne target se badlo.)
3. **Rule** card: **Name** (2+ akshar).
   - **If**: metric (**Spend, Impressions, Clicks, CTR, CPC, CPM, Conversions, Cost / conv., ROAS**), operator (**is greater than / is at least / is less than / is at most**), value. **Add condition** (max 5). 2+ condition ho to **All conditions match** / **Any condition matches**. **measured over the last** 1 / 3 / 7 / 14 / 30 days.
   - **Then**: action (**Pause the campaign, Activate the campaign, Increase daily budget, Decrease daily budget, Notify the team**). Budget actions me **by %** (1-100); Increase me **up to** (cap, khali = no cap). Notify me **Also send email**. **Add action** (max 3). Pause aur Activate saath nahi.
4. **Which campaigns** card: platform chips (agar 1 se zyada), **Specific campaigns (optional)** (search + tick; **Clear N**), **Minimum spend**, **Check every** (Hour / Day), **Cooldown** (6 hours se 7 days). Sab khali = poore workspace ke campaigns.
5. **Ask me before applying** switch (sirf tab jab koi non-Notify action ho): rule sirf sujhav banata hai, aap Automations me approve karte ho.
6. Upar **Active / Paused** switch, **Preview matches** (kuch badalta nahi; "N of M matched" aur har campaign ke numbers), **Save rule** (toast "Rule saved").
7. Preview me match mile to **Run now on N campaigns** dikhta hai → asli action chalega.
8. Purani rule par: **Run history** (har run kholo to details), **Delete rule** (confirm).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Name** | Rule ka naam |
| **If** rows, **Add condition**, **measured over the last** | Shart |
| **Then** rows, **Add action** | Action |
| **Which campaigns** controls | Scope |
| **Minimum spend**, **Check every**, **Cooldown** | Kam data wale skip, kitni baar, dobara kab |
| **Ask me before applying** | Approval mode |
| **Active / Paused**, **Preview matches**, **Save rule** | Upar ke buttons |
| **Run history**, **Delete rule** | Itihaas / hatao |

**Dhyan rakhein:**
- Nayi rule par **Preview matches** pehle rule ko **band (Paused)** karke save kar leta hai, phir preview deta hai.
- Saved rule me badlav hon to **Preview matches** disabled ("Save your changes to preview them").
- Na-saved badlav ke saath page chhodo to browser chetavni deta hai.

**Aam dikkatein:**
1. **Save rule** disabled → name 2 akshar se kam.
2. Rule chali par kuch nahi hua → Cooldown / Minimum spend / lookback check karo; Preview me dekho.

---

## Budget optimizer

**Kya hai:** Roz check karta hai kaunse campaigns sasti me achhe leads laa rahe hain aur daily budget unki taraf shift karta hai, aapke limits ke andar.

**Kahan milta hai:** Automations page par **Budget optimizer** card → `/w/<workspace>/automations/budget-optimizer`. (Upar **← Automations**.)

**Kaun use kar sakta hai:** Dekhna `data:view` (sab). **New optimizer**, Settings, **Run now**, Approve: `campaigns:edit`; plan me Automation rules.

**Kaise use karein:**
1. **New optimizer** (ya **Set one up**) → dialog **New budget optimizer**:
   - **Name**; **Optimize for** (**Cost per qualified lead**, **Cost per won lead**, **Won-value ROAS**).
   - **Total daily budget**: **Stays the same (only moves money)** ya **May change, up to a cap** (tab **Most per day, all campaigns** aur "**Add money only while ...**").
   - **Limits**: **Max change per campaign per day (%)**, **Never below (per campaign per day)**, **Skip campaigns edited in the last (days)**.
   - **Data it needs**: **Learn from the last (days)**, **Recent-days weight: halves every (days)**, **Days with spend, at least**, **Spend in that time, at least**, **Results / Won value in that time, at least**.
   - **Platforms it may change** (none tick = sab), **Campaigns to leave alone**.
   - Switches **Runs every day** aur **Apply moves without asking** (recommended off).
   - **Create**.
2. Optimizer ke section me **Run now** se aaj ka plan. "Plan of <date>" card: Daily budget before → after, Expected, Moves, Mode.
3. Har move par **Approve** / **Dismiss** icons; upar **Approve all** / **Dismiss all**. Balanced pairs me **Approve pair** (pehle cut, phir increase).
4. **Every campaign it checked** table (Verdict: **Moved, Kept, Left out, Other platform, Learning, Too little data, No daily budget, Paused**) aur **Earlier plans** (ek hafte baad before/after report).
5. **Settings** se badlo; save par pending moves wapas le liye jate hain. **Delete** → **Delete for good**.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **New optimizer / Settings / Run now** | Banao / badlo / abhi chalao |
| **Approve all / Dismiss all / Approve pair** | Moves ka faisla |
| Badge **Runs daily / Paused / Asks first / Applies automatically** | Mode |

**Dhyan rakhein:** "Applies automatically" on ho to budgets roz bina puchhe badalte hain (activity log me likha jata hai). Learning wale / kam data wale campaigns chhod diye jate hain.

**Aam dikkatein:** "Nothing to change today" normal hai jab data kam ho ya sab barabar chal raha ho. UI me plan check nahi dikhta (Doubts dekho).

---

## Alerts

**Kya hai:** Is workspace ke liye aapko mile sab alerts ek list me (spend, delivery, rules, sync, summaries...).

**Kahan milta hai:** Analyze → **Alerts** → `/w/<workspace>/alerts`. (Slack / webhook / WhatsApp channels: Settings → **Alerts**, alag page.)

**Kaun use kar sakta hai:** Sab members (apne alerts).

**Kaise use karein:**
1. **Alerts** kholo; list me naya pehle. Unread alert par neeli patti aur dot hota hai.
2. Upar filter chips: **All** aur jo groups maujood hon — **Automation rules, Unusual spend or tracking, Sync and connections, Spend and billing, Ads rejected or not delivering, Daily and weekly summaries, Conversions API, Account, Website problems, Client feedback on leads, Weekly website summary, Speed to lead, Tired ads (creative fatigue), Client approvals, requests and tasks**.
3. Row me **Open** (related page par jao, padha hua mark ho jata hai), **Mark as seen**, aur kuch KPI alerts par **Why changed?** type button (root cause).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Filter chips | Group ke hisab se chhaano |
| **Open** | Link wale page par |
| **Mark as seen** | Padha hua mark |
| Why-changed button | Pichhle 3 din ka karan analysis |

**Dhyan rakhein:** Max 200 alerts dikhte hain. Khali ho to "No alerts yet".

**Aam dikkatein:** Alert Slack par aaya par yahan nahi → yahan sirf is workspace ka hota hai (organization-level alert dusre jagah).

---

## Spend & billing

**Kya hai:** Har ad account ka mahine ka spend, monthly budget, aur platform ka billing status. Payment platform par hi hota hai.

**Kahan milta hai:** Manage → **Spend & billing** → `/w/<workspace>/spend`.

**Kaun use kar sakta hai:** Sab dekh sakte hain. **Set budget / Edit budget** aur **Refresh billing now**: `campaigns:edit`. **Set spending limit on Meta** / **Set account budget on Google**: `integrations:manage` (Owner, Admin).

**Kaise use karein:**
1. Upar warning card agar koi account ko platform par dhyan chahiye: "N ad accounts need attention on its platform" + **Open billing**.
2. 3 stats: **Spent in <month>**, **Monthly budgets** (% used bar), **Projected month end** (is mahine ke daily average par).
3. **Spend by platform**: bars aur share %.
4. **Ad accounts** table: Account, **This month** (spend / budget, % used, "alert at N%", "pauses at budget", "Campaigns paused ... ago", Projected), **Platform billing** (**Billing OK / Needs a look / Ads stopped / Status unknown**, limit, due, funds left, "Checked ... ago"), actions.
5. **Set budget** (ya **Edit budget**) → **Monthly budget** dialog: **Budget per month (<currency>)**, **Alert me at** (50 / 75 / 80 / 90 / 95% of the budget), switch **Pause campaigns at the budget** → **Save budget**. Hatane ko **Remove budget**.
6. **Pay ↗**: platform ka billing page (naye tab me) — wahin card / funds.
7. **...** menu: **Refresh billing now**; Meta ke liye **Set spending limit on Meta** (**Account spending limit**), Google ke liye **Set account budget on Google** (**Account budget**) → amount → **Set on <Platform>** / **Remove limit**.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Set budget / Edit budget** | Monthly budget dialog |
| **Pay** | Platform billing page |
| **...** → **Refresh billing now** | Billing dobara padho |
| **...** → **Set spending limit on Meta / Set account budget on Google** | Platform par asli limit |
| Dialog **Alert me at**, **Pause campaigns at the budget** | Alert % aur auto-pause |

**Dhyan rakhein:**
- Pause budget par turant nahi; spend har sync ke saath aata hai, isliye thoda late ho sakta hai. Hard stop ke liye platform ki apni limit lagao.
- Auto-pause ke baad campaigns tab tak paused rehte hain jab tak aap resume na karein.
- Sab platform billing share nahi karte ("<Platform> doesn't share billing with apps.").
- Alag currency ke accounts ka total "Other currencies not converted" ho sakta hai.

**Aam dikkatein:**
1. Billing "Not checked yet" → agle sync tak ruko, ya **Refresh billing now**.
2. "Couldn't read billing" toast → login expire; Integrations me **Reconnect**.
3. "The platform didn't accept the change" → platform ne limit mana ki (jaise card se pay wale Google account me account budget nahi hota).

---

## Conversions (Conversions API)

**Kya hai:** Lead ke stage (New, Contacted, Qualified, Won, Lost...) Meta ko (aur Google ko) bhejna taaki platform aap jaise customers aur dhunde. Isme Meta wizard, events log, Google Ads card, **Predicted lead value** aur **Ad audiences** hain.

**Kahan milta hai:** Manage → **Conversions** → `/w/<workspace>/conversions`.

**Kaun use kar sakta hai:** Dekhna sab. Setup / on-off / Google card / Audiences banana: `integrations:manage` (Owner, Admin). Event **Retry** aur audience **Sync now**: `leads:manage` (Owner, Admin, Manager). Plan me Conversions API chahiye (Growth+, Trial), warna upgrade card. Org locked ho to sab read-only.

**Kaise use karein:**

*A. Meta setup wizard (6 steps: Connect, Dataset, Stages, Privacy, Test, Go live)*
1. **Connect**: "Which Meta account sends the events?" me account chuno (sample / **Connected** / "Access expired: reconnect it first") ya **Advanced: paste a dataset token** (**Dataset access token**; Events Manager → Settings → Generate access token).
2. **Dataset**: dataset list me se chuno ya **Dataset ID** (5-25 ank) bharo.
3. **Stages**: har stage ke liye **Send** switch, **Event name**, **Value** (optional). Meta ko sab stages (Lost bhi) bhejna behtar. Kam se kam ek stage on.
4. **Privacy**: switch **My privacy policy covers sharing lead data** (zaroori). Meta ko lead id, stage, email / phone ke SHA-256 hash jate hain; naam, answers, notes nahi.
5. **Test**: **Test event code** (Events Manager → Test events) → **Send test**. Sample account me test simulated hota hai.
6. **Go live**: summary (Account, Dataset, Stages sent). Switch **Also send the current stage of leads from the last 7 days** (optional) → **Turn on sending**.
7. Navigation: **Back**, **Continue**; left list me ho chuke steps par click karke wapas ja sakte ho.

*B. Live panel (setup ke baad)*
1. Upar badge **Live / Paused / Off** (ya **View only**), buttons **Settings** (wizard dobara) aur **Turn off / Turn on**.
2. Red box agar sending ruk gayi: **Resume**.
3. Flow strip aur 4 KPIs: **Sent**, **Delivery rate**, **Failed** ("Retry them from the list below"), **Send time** (median). Charts: **Outcome mix**, **Events per day**, **Match keys**.
4. **Events** list (har kuch second me refresh): filter chips (All, Queued, Sent, Failed, Skipped), **Search lead or campaign**, **Retry failed** (sab failed dubara), row ka retry icon. Row par click → side sheet: tabs **Summary** (Created, Delivered, Matched by, Campaign, Event id, Attempts, Took, Keys), **Sent data**, **Response**, aur **Retry** (agar FAILED / SKIPPED aur match keys hon).

*C. Google Ads card (offline conversions: jeete hue leads Google ko)*
1. Card tab dikhta hai jab workspace me Google Ads account ho. **Google Ads account** dropdown, **Conversion action ID** (Google me "Import from clicks" wala action).
2. **Send through**: **Data Manager API (recommended)** ya legacy **Google Ads API** (sirf agar allowlisted).
3. Agar likha ho "Your Google sign-in hasn't allowed the Data Manager API yet" to **Allow Data Manager access** dabao aur wahi Google account se dobara sign-in karo.
4. Tick: privacy policy; (optional) consent ("The people behind these leads consented ..."). **Turn on** (baad me **Save** / **Turn off**).
5. Sirf wo leads match hote hain jinke visitor ne tracked website par Google ad click kiya tha (gclid).

*D. Predicted lead value*
1. Card **Predicted lead value**: har naye lead ko 0-100 score + likely value, roz raat ko aapke Qualified / Won / Lost leads se seekhta hai. Badge **Trained on your leads** ya **Rule-based**; **Retrain now** button (`leads:manage`).
2. Switch **Send predicted value to ad platforms**: lead ka early conversion predicted value ke saath jata hai. Isme **Meta event name**, **Google: goes as** (Won / Qualified conversion), **Only scores of at least**.
3. Agar koi Won lead ki value nahi to likha aata hai: "Nothing is sent until some Won leads have a value".

*E. Ad audiences*
1. **New audience** → **Start from**: **Won customers**, **Qualified leads**, **Bad leads (exclude)**, **Visited pricing, no lead** (is me **Page address contains** + **in the last N days**).
2. **Send to**: Meta / Google account tick. Privacy checkbox (zaroori); Google ke liye consent checkbox. **Create audience**.
3. List: status **Off / Paused / Last sync failed / Skipped / Synced / Waiting for first sync**; buttons **Sync now** (ya **Resume and sync**), pause / play, **Sync log** (When, Outcome, Added, Removed, Size), **Remove audience** (Meta / Google par list rahti hai).
4. Har kuch ghante (AUDIENCE_SYNC_HOURS) auto sync; sirf hashed email / phone jate hain. Meta par ad set me use ke liye kam se kam utne matched log chahiye (card par likha aata hai).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Set up** (empty state) | Wizard shuru |
| Wizard **Back / Continue / Send test / Turn on sending** | Setup |
| **Settings**, **Turn off / Turn on**, **Resume** | Panel controls |
| Events filter, **Search lead or campaign**, **Retry failed**, row retry | Events log |
| Event sheet tabs **Summary / Sent data / Response**, **Retry** | Ek event ki detail |
| Google card dropdown / ID / radio / ticks / **Turn on** | Google offline conversions |
| **Retrain now**, **Send predicted value to ad platforms** | Predicted lead value |
| **New audience**, **Sync now**, **Sync log**, **Remove audience** | Audiences |

**Dhyan rakhein:**
- Meta ko ads behtar karne me aksar mahina ya zyada events chahiye.
- Sample (demo) account me bhejna simulated hota hai.
- Wizard pehle jab tak enable na ho tab tak page par wizard hi dikhta hai (agar aap configure kar sakte hain).
- "Offline conversions" ka matlab do cheezein: Google card (lead won hone par Google ko) aur **Offline sales** (store sales import, neeche).

**Aam dikkatein:**
1. **Continue** disabled → us step ki shart (account, dataset ID, ek stage, privacy tick) puri nahi.
2. Events **Failed** → row kholo, **Response** tab me Meta ka error; theek karke **Retry**.
3. Events **Skipped** → lead me email / phone nahi hai (match key zero).
4. Google "Sending paused: ..." → pause reason padho; theek karke **Save** / **Turn on**.

---

## Offline sales

**Kya hai:** Store / POS / phone-order sales ko leads aur ads se match karna, offline revenue aur offline ROAS dekhna, aur chahein to Meta / Google ko Purchase bhejna.

**Kahan milta hai:** Analyze → **Offline sales** → `/w/<workspace>/offline-sales`.

**Kaun use kar sakta hai:** Report dekhna `data:view` (sab). Import, mappings, Google Sheet: `leads:manage` (Owner, Admin, Manager). "What happens to matched sales" settings badalna: `integrations:manage` (Owner, Admin).

**Kaise use karein:**
1. Upar report: **Offline revenue**, **Match rate**, **Tied to ads**, **Online revenue**, **Offline share**, **Average sale**. Neeche **Online vs offline**, **Offline revenue by campaign** (Sales, Revenue, Spend, Offline ROAS), **How sales were matched**, **By store**, **Latest sales**. Date range upar.
2. **Import sales** card:
   1. **Choose a file** (.csv ya .xlsx; max 20,000 rows ya 10 MB; email / phone hashed).
   2. Columns ko map karo: **Order / bill number**, **Sale date**, **Amount** zaroori; **Currency**, **Customer email**, **Customer phone**, **Google click id (gclid)**, **Meta click id (fbclid)**, **Coupon code**, **Store / branch** optional. **Date format** chuno. **Save this mapping as (optional)** naam do.
   3. **Check the rows** → counts: **Rows, Will import, Duplicates, Problems, Matched (first 50)** + sample table.
   4. **Import N sales** (ya **Change columns**). Result: **Imported, Matched, Leads marked Won, Sent to ad platforms, Skipped**. **Start over** se naya.
3. **What happens to matched sales** card (switches): **Mark the lead Won and add the sale to its value**, **Send sales to Meta and Google**, **Also send sales that matched nothing**. Neeche coupon codes: **Add code** (CODE + **Campaign**) → **Save codes**.
4. **Saved mappings and Google Sheets**: **Add a Google Sheet** → **Name**, **Sheet link** ("Anyone with the link can view" hona chahiye), **Read columns**, columns map, **Schedule** (**Every 6 hours / Every 12 hours / Every day / Only when I pull it**) → **Save sheet**. Har saved sheet row par pull (abhi padho) button aur dustbin icon hota hai.
5. **Recent imports**: When, From, Rows, Imported, Matched, Skipped.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Choose a file**, mapping selects, **Date format**, **Check the rows**, **Import N sales**, **Change columns**, **Start over** | File import |
| 3 switches + **Add code / Save codes** | Matched sales ka behaviour |
| **Read columns**, **Schedule**, **Save sheet** | Google Sheet source |

**Dhyan rakhein:** Wahi order number dobara import nahi hota (duplicate skip). Match ka tarika: order / click id (exact), phone / email, website visitor, coupon.

**Aam dikkatein:** Sab "Not matched" → email / phone / gclid column map karo ya coupon code link karo. "Problems" rows → preview table me error likha hai (date / amount ka format).

---

## LTV & true ROAS

**Kya hai:** Pehle order ke baad customer ki kitni kamai (30 / 90 / 180 din), ad spend ke saamne. Shopify aur offline sales dono se.

**Kahan milta hai:** Analyze → **LTV & true ROAS** → `/w/<workspace>/ltv`.

**Kaun use kar sakta hai:** `data:view` (sab). **Sync now** aur store settings `integrations:manage`; **Try a sample store** bhi wahi.

**Kaise use karein:**
1. Store ya offline sales na ho to "Connect a Shopify store": **Connect Shopify** (Integrations par) ya **Try a sample store**.
2. Upar figures: **New customers, Cost per customer, First-order ROAS, 30-day ROAS, 90-day ROAS, 180-day ROAS**; line: Repeat purchase rate, refunds, "credited by ...".
3. **Return on ad spend over time** table: toggle **Campaigns / Platforms / Channels**; columns Spend, New customers, Cost per customer, First order, 30 / 90 / 180 days, Repeat rate. `*` ka matlab: sab customers ko utna samay nahi hua, abhi badhega.
4. **Cohorts**: pehle order ka mahina + channel; **Month 0, +1, +2 ...** revenue per customer.
5. **Stores**: har store par **Sync now**, switch **Send purchases to Meta and Google**, aur **Discount codes** (CODE → **Campaign**, **Add code**, **Save codes**).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Date range | Naye customers ki range |
| **Campaigns / Platforms / Channels** | Table grouping |
| **Sync now** (store) | Orders turant lao |
| **Send purchases to Meta and Google** | Har paid order Purchase ban kar jata hai |
| **Discount codes** | Code ko campaign se jodo |

**Dhyan rakhein:** Orders har 30 min me aur Shopify webhooks se turant. Purane connect kiye store ko "Reconnect it in Integrations" kahna pad sakta hai (orders padhne ka access).

**Aam dikkatein:** Numbers `—` → us range me naye customers ya spend nahi. 180-day ROAS kam dikhe to `*` dekho (abhi matured nahi).

---

## Links & QR codes

**Kya hai:** Naming rule wale UTM links, short links (click count), aur offline ads ke liye QR codes.

**Kahan milta hai:** Manage → **Links & QR codes** → `/w/<workspace>/links`. Tabs: **Builder**, **Short links**, **QR codes**, **Check ads**, **Naming rules**.

**Kaun use kar sakta hai:** Dekhna `data:view`. Banana, archive, naming rules badalna, bulk: `campaigns:edit`. "Also allowed" domains sirf `integrations:manage`.

**Kaise use karein:**
1. **Builder**: **Page address** (https://...), **Template** (built-in: Meta - Facebook, Meta - Instagram, Google Ads, LinkedIn, TikTok, Microsoft Ads, Snapchat, ya **Custom**, ya aapke saved templates), phir fields **utm_source / utm_medium / utm_campaign / utm_content / utm_term** (naming rule ke hisab se saaf hote hain). Rules todne par lal issues dikhte hain.
2. Output: **Tagged address**, **Google / Microsoft tracking template** (sirf Google / Microsoft templates par), **Final URL suffix**. Har ek ke aage Copy.
3. **Name** (jaise "Diwali poster") aur **QR place** (jaise "Andheri station") bharke: **Make short link**, **Make QR code**, **Save as template**.
4. Short links sirf is workspace ki apni sites par ja sakte hain (ya allowed domains).
5. **Bulk create from CSV**: columns name, destination, source, medium, campaign, content, term, kind (LINK / QR), location, code; max 500 rows → **Create**.
6. **Short links** / **QR codes** tab: table (Name, Short address, Clicks / Scans, Last), Copy, Archive / Restore, switch **Archived** (archived dikhao). QR rows par **Open** → QR panel: **Error correction** (L 7%, M 15%, Q 25%, H 30%), **Colour**, **Background**, **Logo in the middle** / **Replace logo** (PNG / JPG) + **Show logo**, **Print size** (Sticker 2.5 cm, Flyer 4 cm, A3 poster 10 cm, Standee 20 cm, Hoarding 60 cm), **PNG**, **SVG (any size)**, aur pichhle 90 din ke scans ka chart. Scans Site analytics me **Offline** channel (utm_medium=qr) me aate hain.
7. **Check ads**: live ads jinki URL missing / tagged nahi / rules ke khilaf hai ("N live ads checked · M need attention").
8. **Naming rules**: **Allowed utm_...** (comma se), **Lower case only**, **Word separator** (_ , - , .), **Also allowed (one domain per line)** → **Save rules** (ya **Discard**).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Builder fields, **Make short link / Make QR code / Save as template** | Link banao |
| Copy icons | Clipboard me |
| **Archived** switch, archive / restore icon | Purane links |
| QR **Open** panel controls | QR ka rang, logo, size, download |
| **Create** (Bulk) | CSV se bahut saare |
| **Save rules** | Naming rules |

**Dhyan rakhein:** Print kam se kam 2 cm chauda; ~10 guna doori se scan hota hai; badi chhapai se pehle proof test karo. Link preview / bot clicks gine nahi jate.

**Aam dikkatein:**
1. Short link banate waqt error → destination allowed domain nahi; **Naming rules** me domain jodo (Admin) ya Site analytics me site add karo.
2. "N naming issues" badge → value naming rules ke bahar hai.

---

## What we changed (Changes log)

**Kya hai:** Client ke liye kiye gaye badlav (budget, pause, naya campaign, creative, approval) saaf shabdon me. Visible entries client portal aur client updates me "What we changed" dikhti hain.

**Kahan milta hai:** Client work → **What we changed** → `/w/<workspace>/changes`.

**Kaun use kar sakta hai:** Page dekhna `tasks:manage` (Owner, Admin, Manager, Analyst); Client ko "no access". **Add a change**, edit, hide: `campaigns:edit`.

**Kaise use karein:**
1. Page **Last 90 days** list dikhata hai, din ke hisab se. Har entry: type badge (**Budget, Paused, Turned on, New campaign, Creative, Targeting, Approved by you, Other**), automation hui ho to **via ...** badge, **Hidden** badge, title, "Was: ..." (agar aapne title badla), "Why: ...", "By <naam>".
2. **Add a change**: **What changed** (3+ akshar), **Type**, **Day** (khali = aaj), **Why** (400 akshar tak) → **Save**. Ye wo badlav hain jo Ashniva ke bahar hue (naya landing page, call).
3. Entry edit (pencil): title ya Why badlo. **Suggest with AI** campaign ke numbers se wajah likhta hai ("Check it before saving"); agar AI nahi to simple template.
4. Aankh icon: client se **hide** / **show** ("Hidden from the client" / "Shown to the client"). Hidden dekhne ke liye switch **Show hidden**.
5. Sirf haath se banayi entry me **Delete**.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Add a change** | Nayi manual entry |
| Eye icon | Client ke liye hide / show |
| Pencil icon | Edit |
| **Suggest with AI** | Wajah ka draft |
| **Show hidden** | Hidden entries dikhao |
| **Delete** | Sirf manual entries |

**Dhyan rakhein:** Original audit log nahi badalta; sirf dikhne wala text. Auto entries (budget / pause etc.) apne aap bante hain.

**Aam dikkatein:** "No changes yet" → naye badlav hone par aayenge. **Add a change** nahi dikhta → role me `campaigns:edit` nahi.

---



# Bhaag 3: Leads, Site analytics, Landing pages, Reports, Dashboards
Sab URLs `/w/<workspace>/...` ke baad hain (workspace = jis client/brand ko aap dekh rahe ho). Sidebar ke groups: **Analyze** (Site analytics, Dashboards, Reports) aur **Manage** (Leads, Landing pages).

Roles ka chhota yaad-dasht:
- **OWNER / ADMIN**: sab kuch (integrations, leads, dashboards, share).
- **MANAGER**: leads manage + export, dashboards edit + share, campaigns edit. Integrations nahi.
- **ANALYST**: sirf data dekhna, dashboards edit (share nahi), tasks. Leads manage nahi.
- **CLIENT**: sirf dekhna (`data:view`).

---

## Leads (platform gallery)

**Kya hai:** Un logon ki list jo ads, CRM ya website se lead bane. Pehle platform chuno, phir us platform ke leads dekho.
**Kahan milta hai:** Manage → **Leads**. URL `/w/<workspace>/leads`. Ek platform ke leads: `/w/<workspace>/leads?platform=META`.
**Kaun use kar sakta hai:** Sab roles dekh sakte hain (CLIENT bhi). Status badalna, note, value, owner: `leads:manage` (OWNER, ADMIN, MANAGER). CSV export: `leads:export` (OWNER, ADMIN, MANAGER).

**Kaise use karein:**
1. Leads kholo. Upar **Leads** page dikhega: "Choose a platform. The next screen lists the people who came in from that platform."
2. **Lead sync** section me card chuno (abhi sirf **Meta** ke leads sync hote hain; jis platform ke leads pehle se hain uska card bhi aa jata hai) ya **CRM & website** card.
3. Card pe **Open** dabao. Leads ki list khulegi.
4. Date range upar **DateRangePicker** se badlo (Today, Last 7/14/30/90 days, Month to date, Last month, ya custom).
5. Wapas jaane ke liye **All platforms** dabao.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| Date range picker (upar) | Kis dates ke leads dikhane hain. |
| Platform card (**Open**) | Us platform ke leads kholta hai. Badge me "N leads" ya "No leads". |
| **CRM & website** card | Webhook / API key se aaye leads. |
| **Follow-up** cards: **WhatsApp inbox**, **Routing and speed to lead**, **Calls** | Teen alag pages kholte hain (neeche alag section me). |
| **Lead sync coming soon** (chips) | In platforms ke leads abhi sync nahi hote. Platform ka apna lead export use karo. |

**Dhyan rakhein:**
- Sirf **Meta** ka lead sync chalta hai. Baki platforms "coming soon" me hain.
- Agar kisi platform ke sample/purane leads hain to uska card dikhta hai, warna nahi.

**Aam dikkatein:**
- "Couldn't load leads." dikha: **Retry** dabao; phir bhi na ho to date range chhota karo.
- Meta card me "No leads": Integrations me Meta connected hai ya nahi dekho, aur date range badi karo.

---

## Meta leads (platform page)

**Kya hai:** Facebook/Instagram Instant Form ke leads, KPIs, charts, filters aur table ke saath.
**Kahan milta hai:** Leads → **Meta** card → **Open**. `/w/<workspace>/leads?platform=META`.
**Kaun use kar sakta hai:** Sab dekh sakte hain. Edit `leads:manage` se.

**Kaise use karein:**
1. Upar ke 5 KPI tiles dekho.
2. Status chips se filter karo.
3. Search box, source buttons, dropdown filters se list chhoti karo.
4. Row pe click karo to lead details sheet khulti hai (neeche).
5. Status seedha row ke dropdown se badal sakte ho (manage permission ho to).

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| Banner **Leads couldn't be read from Meta** + **Go to Integrations** | Sirf Meta page par. Meta se leads padhne me error aaya (jaise lead access nahi mila). Integrations me jaakar reconnect karo. |
| KPI **Leads** | Total leads, niche: phone wale, email wale, organic wale. |
| KPI **Est. cost per lead** | Us din ka ad spend us din ke leads me baant kar. Andaza hai, exact nahi. |
| KPI **Est. cost per qualified lead** | Sirf jab leads **Qualified** ya **Won** mark ho. |
| KPI **Busiest hour** | Kis ghante sabse zyada leads aaye (workspace timezone me). |
| KPI **Top source** | Sabse bada source (Facebook, Instagram, Audience Network, Messenger, Other). |
| Chips **All statuses** / **New** / **Contacted** / **Qualified** / **Won** / **Lost** | Status ke hisaab se filter. Number = kitne leads. |
| Chart **When leads come in** | Ghante ke hisaab se leads ka bar chart. |
| Card **By source** | Source ka % share. |
| Table **Which campaigns bring leads worth following up** | Campaign ke hisaab se **Leads**, **Qualified**, **Cost per lead**, **Cost per qualified lead**. Tab hi dikhta hai jab leads me campaign ID ho. |
| Section **Lead ROI** | Spend, **Cost per good lead**, **Revenue** (won leads ki value), **True ROAS**. Niche campaign table me **Spend / Leads / Cost per good lead / Won / Revenue / ROAS / Profit**. Profit tab dikhta hai jab margin set ho. "(N no value)" matlab Won lead jis me value nahi bhari. |
| Section **Calls by campaign** | Tab dikhta hai jab call tracking me calls ho. |
| Section **Speed to lead** | Aage "Routing and speed to lead" me samjhaya hai. |
| **Search name, email, phone…** | Naam/email/phone se dhundho. |
| Source buttons (**All sources**, Facebook, Instagram …) | Source se filter. |
| **Sort** | Newest first, Oldest first, Campaign (A–Z), Highest est. cost. |
| **Campaign**, **Ad set**, **Ad**, **Form** dropdowns | Tab dikhte hain jab ek se zyada option ho. |
| **Phone** | Any phone / Has phone / No phone. |
| **Email** | Any email / Has email / No email. |
| **Paid or organic** | Paid and organic / Paid (from ads) / Organic. |
| **Quality** | Valid and suspicious (default) / Valid only / Suspicious only / Spam only / Everything, spam too. |
| **Owner** | Any owner / Nobody yet / member ka naam. Tab dikhta hai jab routing me members hain. |
| **Clear filters (N)** | Sab narrowing filters hata deta hai (sort aur rows per page rehte hain). |
| Line "N spam leads are hidden. **Show spam**" | Spam default me chhupa hota hai; ye link spam dikha deta hai. |
| Table columns **Lead / Received / Source / Campaign / ad / Status / Est. cost** | Row me naam (ya email/phone, warna "Unnamed lead"), owner, status dropdown, score pill, quality badge, note ka chhota hissa. |
| **Rows per page** (25, 50, 100, 200), **Previous page** / **Next page** | Pagination. Default 50. |
| **Export CSV** (upar) | Neeche "Export" section dekho. |

**Dhyan rakhein:**
- Filter, search, sort, date range sab URL me save hote hain. Link copy karke teammate ko bhej sakte ho, wahi view khulega.
- Koi bhi filter badalne par page 1 par aa jata hai.
- **Est. cost** hamesha andaza hai (us din ka spend ÷ us din ke leads).
- CLIENT / ANALYST ko status dropdown ki jagah sirf badge dikhta hai.

**Aam dikkatein:**
- "No leads match these filters": **Clear filters** dabao ya date range badi karo.
- Spam lead nahi dikh raha: Quality me **Spam only** ya **Everything, spam too** chuno.
- Cost per qualified lead "—": kuch leads ko **Qualified** ya **Won** mark karo.

---

## CRM & website leads

**Kya hai:** Wo leads jo aapka CRM ya website webhook / API key se bhejta hai.
**Kahan milta hai:** Leads → **CRM & website** card. `/w/<workspace>/leads?platform=CRM`. Connection banane ke liye Integrations → **CRM & website leads**.
**Kaun use kar sakta hai:** Dekhna sab; status/note: `leads:manage`.

**Kaise use karein:** Meta wale page jaisa hi (same KPIs, filters, sheet). Fark sirf Value me hai:
1. Lead row kholo.
2. CRM lead me **Value** ka input **nahi** hota. Value CRM ki hoti hai; agar CRM ne value bheji hai to sirf "Value ₹..." ek line me dikhti hai, warna kuch nahi dikhta.
3. Status aur note yahan se badal sakte ho. (Linked CRM ko bhi update jata hai.)

**Dhyan rakhein:** Empty state: "Leads your CRM or website sends show up here. Create a connection under Integrations → CRM & website leads."

**Aam dikkatein:**
- Leads nahi aa rahe: Integrations me connection/key sahi hai? Webhook sahi URL par ja raha hai?
- Value edit nahi ho rahi: ye design se hai, CRM me edit karo.

---

## Lead details sheet

**Kya hai:** Kisi row pe click karne par right side se khulne wali sheet. Ek lead ka poora kaam yahin hota hai.
**Kahan milta hai:** Leads list → row click. Link se bhi: `?lead=<id>` (alerts aur speed report se aise hi khulta hai, date range ke bahar ke lead ke liye bhi).
**Kaun use kar sakta hai:** Dekhna sab; badlav `leads:manage`.

**Kaise use karein:**
1. Row kholo. Upar naam aur "Lead from <platform> · date, time".
2. **Status** dropdown se New / Contacted / Qualified / Won / Lost chuno. "Updated <date> by <naam>" dikhta hai.
3. **Follow-up** me owner chuno, ya **Mark contacted** dabao.
4. **Value** bharo (non-CRM leads me) aur **Save value** dabao.
5. **Note** likho aur **Save note** dabao.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **Status** | Lead ka stage. Badalte hi toast "Marked <status>" aata hai. |
| **Follow-up → Owner** (**Lead owner**) | Nobody / member naam ("(away)" agar away) / **Run the routing rules** (rules se auto owner). |
| **Follow-up → First contact** | "Not yet" + **Mark contacted**, ya "N min after it came in · <kaise>" (status change, phone call, WhatsApp reply, CRM update, marked by hand). |
| **Follow-up → Instant reply** | Kab WhatsApp template / email gaya, ya error. |
| **Follow-up → quality badge** + **Lead quality** | Valid / Suspicious / Spam. **Automatic check** ya haath se Valid/Suspicious/Spam. "set by hand" likha aata hai. Reasons ki list niche. |
| **Follow-up → WhatsApp: Open chat** | Phone ho to WhatsApp inbox me us lead ki chat kholta hai. |
| Phone / Email / Received | Contact details. |
| **Form answers** | Form ke saare jawab. |
| **Value (<currency>)** + **Save value** | Lead ki kamai. Sirf non-CRM leads me. Number likho (0 ya zyada). **Won** lead me value na ho to peela nudge: "This lead is won. Add what it was worth so your ROAS and profit are real." |
| **Predicted value** | Score (0-100), kitni value ka lead hone ka andaza, aur upar/neeche karne wale reasons. Tab dikhta hai jab lead score ho chuka ho. |
| **Note** + **Save note** | Team ka note, max 2,000 characters. Counter dikhta hai. |
| **Calls** | Is lead ke calls (click karke detail). |
| **Website journey** | Lead ne website par kya kiya. Hot / Warm / Cold lead, kitne visits, recording dekhne ka button. Tab milta hai jab lead ka email/phone site ke form me typed ho. |
| Neeche line | Source · campaign · ad · est. cost. |

**Dhyan rakhein:**
- CLIENT/ANALYST ko status/owner/note read-only dikhte hain.
- **Save value** / **Save note** tab hi chalte hain jab kuch badla ho.
- Status badalna apne aap "first contact" bana deta hai (agar New se aage gaye).

**Aam dikkatein:**
- "Enter a number, zero or more.": Value me sirf number daalo (comma/₹ chal jata hai).
- Note save nahi ho raha: 2,000 characters se kam rakho.

---

## Lead export (Export CSV)

**Kya hai:** Filter ki hui leads ko CSV me download karna.
**Kahan milta hai:** Kisi platform ke leads page par upar right **Export CSV**.
**Kaun use kar sakta hai:** `leads:export` (OWNER, ADMIN, MANAGER). Dusron ko button nahi dikhta.

**Kaise use karein:**
1. Platform kholo, date range aur filters lagao.
2. **Export CSV** dabao. File `leads-<date>.csv` banti hai.

**Dhyan rakhein:**
- Leads 0 hon to button disabled rehta hai.
- Har export audit log me likha jata hai ("leads.exported"), kyunki isme naam/email/phone hote hain.
- Columns: Date, Time, Name, Email, Phone, Source, Campaign, Ad set, Ad, Form, Est. cost, Status, Value, Note, aur form ke baki sawal.

---

## Leads → Routing and speed to lead

**Kya hai:** Naya lead kisko mile, kitni jaldi call ho, turant reply, aur spam kaise pakda jaye. Is page par WhatsApp numbers bhi jodte hain.
**Kahan milta hai:** Leads → **Routing and speed to lead** card. `/w/<workspace>/leads/routing`. Wapas: **Leads** button.
**Kaun use kar sakta hai:** Dekhna: sab. Settings, rules, members: `leads:manage`. WhatsApp number jodna/hataana: `integrations:manage` (OWNER, ADMIN).

**Kaise use karein:**
1. **Routing, SLA and spam** card me **Assign new leads automatically** on karo.
2. **Routing rules** me **Add rule** dabao, naam do, conditions lagao, members chuno, **Add rule** dabao. (Simple round-robin: ek rule, sab members, koi condition nahi.)
3. **Members** me har member ka **Takes leads**, **Cap**, working hours set karo.
4. **SLA alerts** on karo aur **SLA steps (minutes)** likho (default 5, 15, 60).
5. **Instant reply** me WhatsApp template ya email on karo.
6. **Save settings** dabao.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **Assign new leads automatically** | Rules upar se neeche chalte hain; match hone par members baari-baari se lead lete hain. |
| **SLA alerts** | Lead pehle step tak contact na ho to owner ko alert, phir managers ko agle steps par. |
| **SLA steps (minutes)** | Poore minutes, comma se alag, jaise `5, 15, 60`. Galat ho to "SLA steps are whole minutes, like 5, 15, 60." |
| **Escalate to** | Member chips. Koi nahi chuna = owners, admins aur workspace ke managers. |
| **Repeat window (hours)** | 1–720. Isi phone/email/IP dobara aaye to spam score badhta hai. Default 24. |
| **Tell Meta about spam** | Off: spam kabhi conversion nahi jata. On: "Lost (bad lead)" signal jata hai. |
| **Instant reply → WhatsApp template** | Naye valid lead ko approved template turant. WhatsApp connect na ho to disabled. Fields: **Template name**, **Template language** (default en), **Fill {{1}} with the first name**, **Only with a yes on the form**, **Number per campaign** (jab 2+ numbers hon). |
| **Instant reply → Email** | **Email subject**, **Email message** (`{{name}}` = pehla naam). |
| **Save settings** | Tab enabled jab kuch badla ho. |
| **Routing rules → Add rule** | Naya rule. Form: **Rule name**, "When the lead's… (all must match)" conditions, "…goes to (in turn)" members, WhatsApp number (jab 2+). |
| Condition: **Field** | Platform, Campaign, Source, Region (city, state, country, pincode), Form, Form answer (iske liye **Form question** key bhi). |
| Condition: **Match** | `contains` ya `is`. |
| Condition: **Value** | Matching value (jaise `META`). **+ Condition** se aur jodo, X se hatao. |
| Rule row: switch, **Move up**, **Move down**, **Delete rule** | On/off, order badlo, hatao. Rule ko "Instant reply from" number alag de sakte ho. |
| **Members** → **Takes leads** switch | Off = Away, lead nahi milega. |
| **Members** → **Cap** | Max open leads; khali = koi limit nahi. |
| **Members** → din chips Mon…Sun, **Start**, **End**, **Save hours**, **Any time**, **Set working hours** | Shift. Default shuru karne par Mon–Sat 09:30–18:30. Shift ke baahar ke member skip hote hain. |
| **WhatsApp Business numbers** | Connected numbers ki list, status **Connected** / **Needs attention**. |
| **Add a number** / **Connect WhatsApp** | Fields: **Name for the number**, **Phone number ID**, **Access token**, **App secret** (ya Alerts ka WhatsApp channel chuno). |
| **Edit**, **Make default**, **New webhook address**, **Disconnect** | Number badlo, default banao, naya webhook (Callback URL aur Verify token sirf ek baar dikhte hain, copy kar lo), hatao. |

**Dhyan rakhein:**
- Ye settings platform sync, webhooks, site forms aur calls: sab sources ke naye leads par lagti hain.
- Spam ko instant reply nahi jata, na hi us ko jisne form par WhatsApp ke liye "no" kiya.
- Routing off ho to rules sirf dikhte hain, chalte nahi ("Turn on automatic assignment above for these to run.").

**Aam dikkatein:**
- Lead kisi ko assign nahi hua: member Away hai, cap bhar gaya, ya shift ke baahar hai.
- **Add rule** disabled: rule ka naam aur kam se kam ek member chuno.
- Instant reply nahi gaya: WhatsApp connect nahi, template approved nahi, ya lead ne consent nahi diya.

---

## Speed to lead (report section)

**Kya hai:** Leads ko pehla contact kitni jaldi mila, uska report.
**Kahan milta hai:** Kisi platform ke leads page par (jab us date range me leads hon).
**Kaun use kar sakta hai:** Sab dekh sakte hain.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **Median first contact** | Beech ka time pehle contact tak. |
| **Within N min** | Kitne % leads target ke andar contact hue. |
| **Contacted** | "X of Y". |
| **Waiting now** | Abhi tak contact na hue leads. |
| Tables **By member**, **By campaign** | Naam, Leads, Median, Within N min. |
| **Waiting longest:** | Sabse zyada intezaar wale leads ke link (owner ke naam ke saath, ya "(nobody)"). |
| **Routing and SLA** button | Routing page kholta hai. |

**Dhyan rakhein:** Pehla contact = status badalna, call, WhatsApp reply, CRM update, ya **Mark contacted**.

---

## Lead scoring aur spam detection

**Kya hai:** Har naye lead ko do check milte hain: (1) **Predicted value** score 0-100, (2) **Valid / Suspicious / Spam** label.
**Kahan milta hai:**
- Score aur label: leads list me badges aur lead sheet me **Predicted value** / **Follow-up**.
- Score ki settings: **Conversions** page par card **Predicted lead value** (Manage → Conversions).
- Spam settings: Routing page par **Repeat window (hours)** aur **Tell Meta about spam**.
**Kaun use kar sakta hai:** Dekhna sab. **Retrain now**: `leads:manage`. Predicted value ki settings (Send predicted value to ad platforms, event name, minimum score): `integrations:manage` (OWNER, ADMIN).

**Kaise use karein:**
1. Leads ko **Qualified**, **Won** ya **Lost** mark karte raho. Isi se model seekhta hai (rozana raat ko retrain hota hai).
2. Jab tak kaafi marked leads nahi, score "Rule-based" rehta hai. Jab kaafi ho jate hain tab "Trained on your leads".
3. Conversions page par jaakar **Retrain now** dabao (turant retrain).
4. Spam galat laga? Lead sheet me **Lead quality** dropdown se **Valid** chuno. Haath se set kiya label baad me automatic check se nahi badalta.

**Screen par kya hai (Predicted lead value card, Conversions page):**
| Button / tab / field | Kya karta hai |
|---|---|
| Badge **Trained on your leads** / **Rule-based** | Model ki halat; marked leads ka count dikhta hai. |
| **What the model learned** / **What the rules look at** | Score ko upar/neeche karne wali cheezein (up/down arrow). |
| **Send predicted value to ad platforms** | On karo to early conversion (predicted value ke saath) Conversions se jata hai. Won leads me value na ho to kuch nahi jata. |
| **Meta event name** | Alag event, taaki real Qualified/Converted na bane. |
| **Google: goes as** | The Won conversion / The Qualified conversion. |
| **Only scores of at least** | 0-100; 0 = har scored lead. |

**Spam kaise pakda jata hai:** Email/phone/naam galat ya test jaise, throwaway email, same phone/email/IP dobara (repeat window me), form page khulne ke 3 second ke andar bheja gaya (bot jaisa), country mel nahi khati. Score 25+ = **Suspicious**, 60+ = **Spam**.

**Dhyan rakhein:**
- Spam list me chhupa rehta hai, **Lead ROI** me nahi ginta, aur ad platform ko conversion ke roop me nahi jata.
- Predicted value ek andaza hai, asli kamai nahi.
- Phone OTP se verify hua ho to lead par "Phone verified with a one-time code." dikhta hai.

**Aam dikkatein:**
- Score hamesha "Rule-based": marked leads kam hain, aur marking badhao.
- Sahi lead spam ban gaya: lead sheet me **Lead quality** → **Valid**.

---

## Leads → WhatsApp inbox

**Kya hai:** Click-to-WhatsApp ads aur leads ki chats, ek jagah. 24 ghante ke andar free reply, uske baad sirf approved template.
**Kahan milta hai:** Leads → **WhatsApp inbox** card. `/w/<workspace>/leads/whatsapp`. Kisi lead se seedha: `?lead=<id>` (lead sheet → **Open chat**).
**Kaun use kar sakta hai:** Chats padhna: sab. Reply bhejna: `leads:manage`. Number connect: Routing page par `integrations:manage`.

**Kaise use karein:**
1. Agar "WhatsApp isn't connected" dikhe to **Connect WhatsApp** dabao (Routing page khulega) aur number jodo.
2. Left list se chat chuno. Right me messages dikhte hain.
3. Badge "Free reply until <time>" ho to text likho aur **Send** dabao (ya Cmd/Ctrl + Enter).
4. Badge "Template only" ho (24 ghante beet gaye) to **Approved template** chuno, `{{1}}` jaise values bharo, **Send template** dabao.
5. Lead jisse abhi chat nahi hui: lead sheet → **Open chat** → "Start a chat with ..." → template bhejo.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **Search chats** | Naam, number, message se. |
| **Number** dropdown | Tab dikhta hai jab 2+ numbers hon. **All numbers** ya ek number. |
| Chat row | Naam, last message, unread count, ad ka naam (violet line), kis number par. |
| Header badge | **Free reply until …** ya **Template only**. |
| **Lead** button | Chat ke lead ka page kholta hai. |
| Message bubbles | "Template · <naam> · instant reply" label, image/audio/video/document, location (**Open in Maps**), contacts, tick marks (Sent / Delivered / Read / Failed). |
| **Reply** box | Max 4096 characters. |
| Paperclip (**Send an image or document**) | JPG/PNG image (max 5 MB) ya PDF/Word/Excel/PowerPoint/text (max 25 MB). Box ka text caption ban jata hai. |
| **Send** | Reply bhejta hai. |
| **Approved template** dropdown, refresh icon (**Load again**) | Number ke approved templates; naya template aaya to reload karo. Ya "Type a template name instead": **Template name**, **Language**, values comma se. |
| **Send template** | Template bhejta hai. |

**Dhyan rakhein:**
- Business pehla message sirf approved template se bhej sakta hai (WhatsApp ka rule).
- Chat usi number par rehti hai jis par aayi.
- ANALYST/CLIENT ko reply box nahi dikhta, "You can read chats but not send."

**Aam dikkatein:**
- "Couldn't send": 24 ghante ka window band hai ya template galat/approved nahi.
- Template list khali: number ke token me `whatsapp_business_management` permission chahiye ("Templates couldn't be listed: ...").
- Chats aa nahi rahi: Routing page par number me **Last webhook** dekho; "None yet" ho to Meta app me Callback URL aur "messages" subscribe karo.

---

## Leads → Calls (call tracking)

**Kya hai:** Tracking numbers par aaye phone calls: kahan se aaya, uthaya ya nahi, recording, AI score.
**Kahan milta hai:** Leads → **Calls** card. `/w/<workspace>/leads/calls` (`?tab=setup` se seedha Setup).
**Kaun use kar sakta hai:** Calls dekhna: sab. Recording sunna, **Score now**: `leads:manage`. Provider, numbers, settings: `integrations:manage` (OWNER, ADMIN).

**Kaise use karein (setup):**
1. **Calls** page par **Setup** tab kholo (ya khali page par **Set up call tracking**).
2. **Telephony provider** me **Exotel** ya **Twilio** chuno. Exotel: **Account SID**, **API key**, **API token**, **Exotel region**. Twilio: **Account SID**, **Auth token**. **Connect** dabao. Token pehle provider se check hota hai, phir encrypted save.
3. Jo do addresses dikhe (Twilio: Voice URL aur Status callback URL; Exotel: Connect applet dynamic URL aur StatusCallback/Passthru URL) wo provider me paste karo. Ye sirf ek baar dikhte hain.
4. **Call handling** me **Forward calls to** (aapka business phone) bharo.
5. **Tracking numbers** me **Add number**: number, label, aur ya to ek source (platform + campaign + UTM source) ya **Website pool (DNI)**.

**Kaise use karein (roz ka):** **Calls** tab me list dekho, filter lagao, row pe click karke detail kholo.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| Tabs **Calls** / **Setup** | Do view. |
| KPI **Calls**, **Answered** (%), **Missed**, **Qualified (AI)**, **Avg. talk time** | Date range ke totals. |
| **Search caller number** | Caller se dhundho. |
| **Status** | All statuses / In progress / Answered / Missed / Busy / Failed. |
| **AI score** | Any score / Qualified / Not qualified / Not scored. |
| **Outcome** | Booked, Asked the price, Wanted information, Complaint, Spam, Wrong number, other. |
| Table When / Caller / Source / Status / Talk time / AI score | "New lead" badge agar call se naya lead bana. |
| **Previous** / **Next** | Jab 1 page se zyada ho. |
| Call detail sheet | Status, talk time, caller, tracking number, ad click type, linked lead, **Recording** player, **AI score** (intent, summary, **Next:** step), **Transcript**. |
| **Score now** / **Score again** | Recording ko AI se score karta hai. |
| **Calls by campaign** | Spend, Calls, Answered, Qualified, Cost per qualified call. |
| **Change credentials**, **New webhook address**, **Disconnect** | Provider ki settings. Disconnect par purane calls rehte hain. |
| **Missed-call alerts** | Missed/busy call par owner/team ko alert. |
| **Record calls we put through** | Twilio recording. Exotel me recording Connect applet me on karni hoti hai. |
| **AI call scoring** | Answered, recorded calls ko transcribe + score. AI tokens lagte hain (lagbhag 2,000 per minute). AI provider audio support na kare to disabled. |
| **Qualified calls qualify the lead** | AI "qualified" bole to New/Contacted lead **Qualified** ho jata hai (aur Meta/Google ko stage jata hai). |
| **Only accept Exotel webhooks from these IPs (optional)** | Sirf Exotel ke liye IP allow-list. |
| Tracking numbers table + trash | Number, source, **Calls (30 days)**, hatao. |
| Number form: **Use** (One source / Website pool), **Ad platform** (Google, Meta, Microsoft, LinkedIn), **Campaign**, **UTM source**, ya pool: **Website**, **Pool source**, **Pool campaign** | Number kiske liye hai. |

**Dhyan rakhein:**
- AI score sirf suggestion hai ("AI scores are suggestions. Check the summary before acting on them.").
- Provider "No call events yet" dikhaye to webhook addresses abhi provider me nahi lage.
- Pool (DNI) numbers: website par har visitor ko alag number dikhta hai, call 1 ghante ke andar us visit aur ad click se judti hai.

**Aam dikkatein:**
- "Couldn't connect": SID/token galat ya region galat (India vs Singapore).
- Recording nahi chal rahi: provider me recording on nahi, ya aapke paas `leads:manage` nahi.
- Call kisi ad se nahi juda: call main number par aayi (tracking number par nahi).

---

## Site analytics

**Kya hai:** Aapki website par visitors ne kya kiya, ad click se form tak. Ek workspace me ek ya zyada websites.
**Kahan milta hai:** Analyze → **Site analytics**. `/w/<workspace>/site`.
**Kaun use kar sakta hai:** Dekhna: `data:view` (sab roles, CLIENT bhi). Website jodna/hataana, goals, recordings delete, share links, server-side, call numbers: `integrations:manage` (OWNER, ADMIN). A/B tests aur AI summary regenerate: `campaigns:edit` (OWNER, ADMIN, MANAGER).

**Kaise use karein (pehli baar):**
1. Page par "Add the website you want to track" dikhega. **Name** aur **Website address** (jaise acme.com) bharo, **Add website** dabao. (Sirf owner/admin kar sakte hain; baaki ko "An owner or admin can add the first website for this workspace." dikhta hai.)
2. **Install & goals** tab kholo, script copy karke site ke `<head>` me ya Google Tag Manager me paste karo.
3. Pehla visit aane par "Receiving data · last visit ..." dikhega.

**Screen par kya hai (upar, har tab ke liye):**
| Button / tab / field | Kya karta hai |
|---|---|
| **Website** dropdown | Jab 1+ websites hon. Naam · domain. |
| Date range picker | Live, Experiments aur Install & goals ko chhod kar sab tabs me. |
| Tabs | **Overview**, **Live**, **Funnels**, **Clicks & scroll**, **Problems & speed**, **Ads & leads**, **Returning**, **Forms**, **Recordings**, **Experiments**, **Install & goals**. |

### Tab: Overview
**Screen par:** **AI summary** (ya "Last week in short" jab AI band ho), **What to fix next**, KPIs **Visitors, Sessions, Page views, Bounce rate, Time on site, Goals reached**, chart **Visitors**, **Where visitors come from**, **Devices**, **Top pages** (Views, Visitors, Time, Scroll), **Campaigns** (UTM wale), **Goals**.
| Button | Kya karta hai |
|---|---|
| **Summary language** (English / Hindi (Hinglish, Roman script)) | AI summary ki bhasha. `campaigns:edit` chahiye. |
| **Regenerate** | Summary dobara likhta hai. Hafte me limited baar; button ke hover me "N regenerations left this week". |
| **What to fix next** ke items | Click karne par us tab par le jate hain jahan problem hai. |
| Bot note (**BotFilteredNote**) | Bot visits kitne hataye gaye, uski chhoti line. |

### Tab: Live
Abhi site par kitne log hain (last 5 minutes), **Pages being viewed**, **Latest activity** (kuch seconds me update, channel badge aur #visitor).
Date range yahan nahi lagti. Khali ho to: "Nobody right now. Visitors show up here once the tracking script is on your website (Install tab)."

### Tab: Funnels
Steps banao, phir **Show funnel** dabao.
| Button / field | Kya karta hai |
|---|---|
| **Step N name**, **type** (Page / Event), **match** | Har step. Page = path (`/pricing`; us path aur uske neeche ke pages match; `/` sirf home), Event = event ka naam (jaise `form_submit`). |
| **Add step** | Max 8 steps. |
| **Remove step** | Kam se kam 2 steps rehte hain. |
| **Show funnel** | Result me har step par sessions, % of first, "N% left before this step". |

### Tab: Clicks & scroll
Heatmap. **Page** dropdown (path · views), **Device** (All devices / Desktop / Mobile / Tablet), **Campaign or ad**, **Ad platform or channel** aur **Clear** (kis ad se aaye visitors ka heatmap), **Show the page behind** (page iframe me peeche dikhata hai; kuch sites iframe me nahi khulti, tab blank rehta hai, dots phir bhi sahi hain).
Cards: **Click heatmap**, **How far people scroll** (25%, 50%, 75%, Bottom), **Most clicked** (rage/dead click count ke saath).

### Tab: Problems & speed
KPIs **Frustrated visits** (rage click ya error wale %), aur 3 vitals (LCP, INP, CLS jaise; **Good / Needs work / Poor**). **Rage clicks**, **Dead clicks**, **Errors on the site**, **Page speed** (75th percentile, page ke hisaab se). Speed tab dikhti hai jab visitors page chhodte hain, isliye shuru me khali ho sakti hai.

### Tab: Ads & leads
| Card | Kya batata hai |
|---|---|
| **Money lost to website problems** | Ad paise ka kitna hissa un visits par gaya jo problem se takraye (andaza). |
| **Do the ads match the page?** | Har live ad ke shabd vs landing page ke shabd: Matches / Partly matches / Does not match, aur "Left at once" %. |
| **Tag your ads** / **Live ads that need tags** | Jin ads me UTM tags nahi ya galat hain. **Show fix** se sahi address dikhta hai. |
| **Calls & WhatsApp** | **Call button taps**, **WhatsApp taps**, **Phone calls**, kaun si campaign se; **Pages people tapped on**, **Latest calls**. |
| **Which ads and channels brought the leads** | First touch vs last touch leads, Visit to lead, Qualified, Won. |
| **Credit across every visit** | **Attribution model** aur **Group by** (Campaigns / Channels) chuno, credit baanta jata hai. |
| **Paths to a lead** | Lead banne se pehle ke visits ka order. |
Khali ho to: "Nothing to credit yet" (jab tak visitor form me email/phone daal kar lead na bane, aur CRM me add kiye leads visit nahi banate).

### Tab: Returning
**Do visitors come back?**: har hafte ke naye visitors aur agle hafto me kitne wapas aaye (rang jitna gehra, % utna zyada).

### Tab: Forms
Forms ki list: **Started**, **Sent**, **Gave up**, **Completed**. Row pe click karne par **Field by field**: **Visits, Avg time, Re-visits, Left empty, Errors, Gave up here**. Kaunsa field log chhodte hain wo upar line me aata hai. Sirf field ke naam rakhe jate hain, jo likha gaya wo nahi.

### Tab: Recordings
Session replay. Left list: filter **All / Frustrated / Converted**, har row me path, time, duration, device. Right me player: **Play** / **Pause**, speed **1x / 2x / 4x**, "idle time is skipped". Niche **Recording summary** (language **English** / **Hinglish**, **Summarize visit**, **Explain this page**; AI ya plain summary; typed text kabhi nahi padha jata). **Delete recording** (owner/admin).
Agar recording off ho: "Session replay is off. Turn it on in Install & goals, then new visits are recorded."

### Tab: Experiments (A/B tests)
Section **A/B tests** ("Each visitor always sees the same version").
| Button / field | Kya karta hai |
|---|---|
| **New test** | `campaigns:edit`. Fields: **Name**, **Page** (path), **Goal** (jaise form_submit ya "Goal: <aapka goal>"). |
| Variant A | Original page (change nahi). |
| Variant B, C, D (**Add a variant**, max 4) | Naam, % visitors (total 100 hona chahiye; "Split adds up to N%"). Type: **Change this page** (selector + **Replace text** / **Hide it** / **Change link to**, max 10 changes) ya **Send to another page**. |
| **Save test** | Draft banta hai. |
| **Start**, **Pause**, **Stop** | Chalao, roko, band karo (stop par sab visitors original dekhte hain; numbers rehte hain). |
| **Pick** (variant row) | Winner chuno; test ruk jata hai. |
| **Delete** | Sirf Draft ya Stopped test. |
Table: Visitors, Conversions, Rate, vs original, **Chance to be best**. Winner tab banta hai jab ek variant ke best hone ki sambhavna kaafi ho; upar line batati hai.
Changes sirf text badalte, element chhupate ya link badalte hain; code kabhi add nahi karte.

### Tab: Install & goals
| Card | Kya karta hai |
|---|---|
| **Add it to the website** | Script snippet, **Copy code**, "Waiting for the first visit…" ya "Receiving data". Cookie banner ke liye `data-require-consent` / `data-banner`. |
| **Goals** | Max 20. **Add goal**: **Name**, type **Page** / **Event**, match (jaise `/thank-you`, `form_submit`). **Save goals**. |
| **Tag builder** | Landing page URL daalo, platform chuno, UTM tags wala address copy karo. |
| **Session replay** | Checkbox "Record visits on <domain>", **Share of visits recorded** (1–100%) + **Save**. 30 din baad recordings delete. Consent na dene wale ya Do Not Track wale record nahi hote. |
| **Automatic actions** | **Pause ads when their page breaks** (form bhejna band ho ya errors aaye to us page par land karne wali campaigns pause) aur **Client emails** (har Monday 9:00 weekly email, max 5). |
| **Call tracking** | **Main phone number**, optional selector, **Tracking numbers** (**Add**), **Call log address** (**Make the address** / **Make a new address**; sirf ek baar dikhta hai). |
| **Linked domains** | Aapke dusre domains (booking/checkout), max 10, **Add**, **Save**. |
| **Server-side tracking** | First-party path (jaise `/_a`) + Nginx / Cloudflare Worker / Vercel / Apache setup, proxy secret, server events secret, excluded referrers/IPs. |
| **Share with your client** | **Link name**, **Expires** (Never / 30 din / 90 din / ek saal), checkbox "Let the client mark leads good or bad…", **Create link**, **Copy**, **Turn off**. |
| **Remove this site** | **Remove site** (confirm ke baad). Purana data dikhna band. |
Kaun: in sab cards me edit `integrations:manage`; share links aur remove sirf unko dikhte hain jinke paas wo permission hai (Manager ko ye cards read-only/hidden).

**Dhyan rakhein (poore Site analytics ke):**
- Data tab aata hai jab script site par lag chuki ho aur visit hon.
- Email/phone jo form me type hota hai wo sirf one-way hash me rakha jata hai. Password aur card field kabhi nahi padhe jate. `data-ashniva-ignore` lagao to form/field skip hota hai.
- Tabs data tab hi mangaate hain jab aap us tab par ho, isliye pehli baar thoda loading dikhe to normal hai.

**Aam dikkatein:**
- "Waiting for the first visit…": script `<head>` me nahi hai, ya cache/ad-blocker. Snippet dobara check karo, ek baar site kholo.
- Funnel me 0: step ka path galat hai (`/pricing` vs `/pricing/`) ya event ka naam match nahi.
- Heatmap khali: us path par abhi clicks nahi aaye; date range badi karo.
- Recording nahi: **Install & goals** me Session replay on karo, Share % 1 se zyada rakho.

---

## Public client link (/share/[token])

**Kya hai:** Client ke liye bina login wala read-only site analytics page.
**Kahan milta hai:** Link `https://<app>/share/<token>`. Banta hai Site analytics → **Install & goals** → **Share with your client** se.
**Kaun use kar sakta hai:** Banane/band karne wala: `integrations:manage`. Dekhne wala: koi bhi jiske paas link hai.

**Kaise use karein:**
1. **Install & goals** → **Share with your client** → naam, expiry chuno → **Create link**. Link apne aap copy hota hai.
2. Client ko bhejo. Wo upar **7 days / 30 days / 90 days** chun sakta hai.
3. Band karna ho to us link ke saamne **Turn off**.

**Screen par kya hai:** Tabs **Overview**, **Ads & leads**, **Returning**, **Forms**, **Problems & speed**, aur (agar link me "Let the client mark leads good or bad" on tha) **Your leads**. **Your leads** me har lead par **Good** / **Not good** aur **Add note** / **Edit note** (max 500 characters). Naam/contact chhupe rehte hain.

**Dhyan rakhein:** Recordings, Live feed, individual leads kabhi nahi dikhte. Header me agency ka logo/naam aur rang aata hai. Link band/expire ho to "This link isn't available. It may have expired or been turned off. Ask the sender for a new one."

**Aam dikkatein:** Client ko "This link isn't available": expire ho gaya ya Turn off hua; naya link banao.

---

## Landing pages

**Kya hai:** Ads ke liye tez pages, blocks se banaye, lead form ke saath. Lead **Leads** me "Landing page" source ke saath aata hai (UTM aur click id ke saath).
**Kahan milta hai:** Manage → **Landing pages**. `/w/<workspace>/pages`. Editor: `/w/<workspace>/pages/<pageId>`.
**Kaun use kar sakta hai:** Dekhna: `data:view` (sab). Banana, edit, publish, domain: `campaigns:edit` (OWNER, ADMIN, MANAGER). Dusron ko "A manager can make pages here."

**Kaise use karein:**
1. **New page** dabao. **Page name**, **Address** (khali chhodo to naam se ban jata hai), **Tracked site (script, A/B tests, consent)**, **Start from** (**Lead form page** / **Blank page**). **Create page**.
2. Editor khulta hai. Blocks jodo, edit karo, **Save**.
3. **Publish** dabao (agar unsaved ho to pehle save ho jata hai). Page "Live" ho jata hai.
4. Overview me **View** se live page kholo.
5. Badlav ke baad **Publish changes** dabao. Band karna ho to **Unpublish**.

**Screen par kya hai (Landing pages overview):**
| Button / tab / field | Kya karta hai |
|---|---|
| Table **Page / Status / Leads** | Status **Live** ya **Draft**, "Unpublished changes" badge, form submissions ka count. |
| **View** | Live page naye tab me (sirf Live pages). |
| **Pages address** + **Change** | Aapke pages ka common address `/p/<address>/…`. Badalne par purane links band ho jate hain. |
| **Your own domain**: host daalo, **Add domain** | Apna domain (jaise offers.yourbrand.com). CNAME dikhega; **TXT name**, **TXT value** copy karo; **Check TXT record** ya **Check file** se verify karo. Verified hone par badge **Verified**. |
| **Home page** (domain row) | Us domain ka home page published pages me se. |
| **Remove domain** (trash) | Domain hatao. |
| **Forms and consent**: **Site**, **Abandoned forms** (Off / Our landing page forms / Landing page forms and the site's own forms), **Google Consent Mode v2** (Off / Ask in the EEA, UK and Switzerland / Ask everywhere) + **Copy snippet** | Adhura form pakadna aur cookie consent. |
| **Abandoned forms** table + **Promote to lead** | Jinhone number/email likha par form nahi bheja; call back karo, ya **Promote to lead** se asli lead banao. |

**Page editor (`/pages/<pageId>`):**
| Button / tab / field | Kya karta hai |
|---|---|
| **Save** / **Publish** / **Publish changes** / **Unpublish** / **View live** | Header ke buttons. "Not saved" badge jab badlav bacha ho. Upar laal message jab content galat ho (publish/save band). |
| Tab **Blocks** | Block list: click = edit, **Move up**, **Move down**, **Remove block**. Neeche buttons se add: **Hero**, **Text**, **Image**, **Features**, **Testimonials**, **FAQ**, **Form**, **Call to action**, **WhatsApp button**, **Call button**. |
| Block ki fields | Hero: Headline, Sub-headline, Image (upload ya https link), Button text, Button link (`#form` form tak jata hai), Alignment. Features / Testimonials / FAQ: Heading + items (**Add**, **Remove**). WhatsApp: Button text, WhatsApp number (country code ke saath), message. Call: Button text, Phone number. |
| Form block | **Fields** (Type: Name, Phone, Email, Choice list, Text, Consent checkbox, Hidden (from the address); **Key**, **Label**, **Placeholder**, **Choices**, **Required**), **Add field**, **Button text**, **Thank-you message**, **Or send people to (optional)**, aur "Verify the phone number with a one-time code" (SMS ya WhatsApp). Spam protection hamesha on rehti hai. |
| Tab **Design** | **Brand colour**, **background**, **text**, **Font**, **Corners** (Square / Slightly rounded / Rounded). |
| Tab **SEO & tracking** | **Title in search and tabs** (70 chars), **Description** (200), **Share image**, **Hide from search engines (noindex)**, **Tracked site** + **Save**, cookie banner switch, **Google tag ID**, **Google Tag Manager ID**. |
| Tab **A/B test** | Page ko tracked site se jodo aur publish karo, tab chalta hai. **Test name**, **Variant B** ("This page with a different heading or button" ya "Another landing page"), **Share of visitors who see B**, **Start test** / **Save as draft**. Natija Site analytics → **Experiments** me. |
| **Preview** (**Desktop** / **Phone**) | Live preview, har badlav ke 0.5 second baad ban jata hai. Isme scripts nahi chalte. |

**Dhyan rakhein:**
- A/B test tab tab tak khali rehta hai jab tak page tracked site se linked aur published na ho.
- CLIENT/ANALYST editor me sab fields disabled dekhte hain.
- Verify hone se pehle domain "Not verified" rehta hai.

**Aam dikkatein:**
- **Create page** disabled: naam kam se kam 2 characters ka rakho.
- Publish nahi ho raha: editor ke upar laal message padho (jaise koi field galat).
- Domain verify nahi: DNS badalne me waqt lagta hai; thodi der baad **Check TXT record** dobara dabao.

---

## Reports (list)

**Kya hai:** Saved performance views. PDF/CSV export, schedule, ya live link.
**Kahan milta hai:** Analyze → **Reports**. `/w/<workspace>/reports`.
**Kaun use kar sakta hai:** Dekhna: sab. Naya banana, badalna, share, schedule: CLIENT ko chhod kar sab. Email schedule ke liye plan me **scheduled_reports** chahiye (Free trial, Growth, Agency; **Starter me nahi**).

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **New report** | Naya report editor (CLIENT ko nahi dikhta). |
| Report card | Naam, "By <dimension> · <period>", metrics, badges (**weekly/daily/monthly** email, **shared**), "Updated ...". Click = report kholo. |
| **Create your first report** | Khali list par. |
| **Analysis tools** (sirf non-CLIENT) | Cards: **Incrementality**, **Why did this change?**, **Search & GA4**, **Marketing mix model** (neeche alag sections). |

---

## Reports → New report aur Report detail (editor)

**Kya hai:** Ek hi screen se report banate/dekhte ho: left me settings, right me live preview.
**Kahan milta hai:** `/w/<workspace>/reports/new` aur `/w/<workspace>/reports/<reportId>`.
**Kaun use kar sakta hai:** CLIENT sirf dekhta hai (settings card, Save, Share, Schedule nahi dikhte; Export dikhta hai).

**Kaise use karein:**
1. Reports → **New report**.
2. Upar naam badlo (**Report name**, kam se kam 2 characters).
3. **Metrics** chips chuno (kam se kam 1, max 10).
4. **Break down by**, **Period**, **Trend chart**, aur (agar 2+ platforms) **Platforms** chuno.
5. **Compare with previous period** switch on/off karo.
6. Preview apne aap 0.35 second baad badal jata hai. **Save report** dabao.
7. Baad me: **Save changes**, **Export**, **Share**, **Schedule**, **Convert to dashboard**.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **Metrics** | Spend, Impressions, Clicks, CTR, CPC, CPM, Conversions, Conversion value, CPA, ROAS, Conversion rate, Video views. |
| **Break down by** | Day / Platform / Campaign / Ad account. |
| **Period** | Last 7 / 14 / 30 / 90 days, Month to date, Last month. |
| **Trend chart** | Koi ek chuni metric ka daily chart, ya **No chart**. |
| **Platforms** | Kin platforms ko shamil karna hai (sab on = sab). |
| **Compare with previous period** | Pichle period se tulna aur % change. |
| **Delete report** | Confirm dialog: "Its email schedule and shared link stop working too. This can't be undone." |
| **Export** → **PDF**, **CSV (Excel)** | Download. |
| **Share** | Live public link dialog. |
| **Schedule** | Email dialog. |
| **Convert to dashboard** | Report se dashboard banata hai (report jaisa rehta hai). Pehle save karna padta hai; Dashboards wale plan aur `dashboards:edit` chahiye. |
| **Save report** / **Save changes** | Badlav hone par hi enabled. |
| **Why did this change?** (preview ke upar) | Side sheet me KPI badlav ka karan (neeche section). |
| Preview | KPI tiles, daily chart, breakdown table, Total row, "No data for this period." |

**Dhyan rakhein:** Save kiye bina page chhodo to unsaved warning aati hai (naye report me tab, jab kuch badla ho).

**Aam dikkatein:**
- **Save** disabled: naam 2 se kam characters ka hai ya kuch badla nahi.
- **Convert to dashboard** disabled: pehle **Save changes**.

---

## Reports → Scheduling (Email this report)

**Kaise use karein:**
1. Saved report kholo → **Schedule**.
2. **Frequency**: Daily / Weekly / Monthly. Weekly me **On** (din), Monthly me **Day of month** (1–28), **At** (ghanta).
3. **Recipients** me email likho, **Add** dabao (ya Enter). Galat email par "Enter a valid email address".
4. **Save schedule**. Toast me "Next email ..." dikhta hai.
5. Turant bhejna ho: **Send now** (jab recipients saved hon).
6. Band karna: **Turn off**.

**Dhyan rakhein:** Time workspace timezone me hota hai. PDF jata hai. Plan me scheduled reports na ho (Starter) to save/send par error aata hai.

**Aam dikkatein:** **Save schedule** disabled = recipients khali.

---

## Reports → Sharing (live link)

**Kaise use karein:**
1. Saved report → **Share** → **Create link**. Link `/r/<token>` jaisa banta hai.
2. **Copy** dabao aur client ko bhejo.
3. Band karna: **Disable link**.

**Dhyan rakhein:** Link kholne wale ko login nahi chahiye. Report branding ke saath dikhti hai aur numbers live rehte hain. Report delete karne par link bhi band.

---

## Public report link (/r/[token])

**Kya hai:** Client ke liye white-label report page.
**Kahan milta hai:** `https://<app>/r/<token>`.
**Kaun use kar sakta hai:** Koi bhi jiske paas link ho.

**Screen par:** Agency logo/naam, report ka naam, dates ("compared with the previous N days"), KPI/chart/table, **Download PDF**, footer ("Prepared by ..." aur "Updated ...").
**Dhyan rakhein / dikkat:** "This report isn't available": link band hua ya report delete hui; naya link banao.

---

## Reports → Why did this change?

**Kya hai:** Koi KPI kyun badla, platform / campaign / ad set / ad me tod kar.
**Kahan milta hai:** Reports → **Analysis tools** → **Why did this change?** (`/w/<workspace>/reports/why`). Report editor ke preview me bhi **Why did this change?** button (side sheet), aur kuch alerts se link.
**Kaun use kar sakta hai:** `data:view` (sab).

**Kaise use karein:**
1. Date range chuno (upar).
2. **KPI** dropdown: Cost per lead, Cost per result, Cost per click, ROAS, Click rate (CTR), Leads, Results, Revenue, Clicks, Spend.
3. Verdict line padho. **Explain in words** dabao to AI/plain summary milti hai.
4. **What moved it, biggest first** list dekho.
5. **Breakdown** dropdown se level chuno (platform, campaign, ad set, ad ...).

**Screen par kya hai:** KPI before / now (% change), **Spend now**, **Biggest path:**, **Breakdown** table (before, now, Effect, Own rate / budget mix), **Also worth checking** (tired ads, changes, tracking problems), seasonality note.
**Dhyan rakhein:** Sab numbers aapke synced data se nikalte hain. "Check tracking" badge matlab tracking toot sakti hai.

---

## Reports → Search & GA4

**Kya hai:** Google Analytics 4 aur Search Console ko ads ke saath dekhna: organic vs paid, top queries, branded split.
**Kahan milta hai:** Reports → **Search & GA4** (`/w/<workspace>/reports/search`).
**Kaun use kar sakta hai:** Dekhna `data:view`. Google sign-in, GA4 property / Search Console site chunna, sync, link hatana: `integrations:manage`. **Brand terms**: `campaigns:edit`.

**Kaise use karein:** **Google account** → Google se sign in (read-only) → **GA4 property** aur **Search Console site** chuno → import chalta hai (daily sync). **Brand terms** comma se likho aur save karo (branded vs non-branded ke liye).
**Screen par:** KPIs (**GA4 sessions**, **Organic vs paid**, **Search clicks**, **Average position**), **Top search queries**, **Top pages from search**, **Branded vs non-branded**, **Paid and organic overlap**, **GA4 vs the Ashniva tracker**.
**Dhyan rakhein:** Server par Google keys na hon to "Google Analytics import isn't switched on". Search Console 2–3 din peeche chalta hai.

---

## Reports → Marketing mix model (MMM)

**Kya hai:** Model ka andaza ki har channel (TV, print bhi) kitna add karta hai. Ye model hai, measurement nahi.
**Kahan milta hai:** Reports → **Marketing mix model** (`/w/<workspace>/reports/mmm`).
**Kaun use kar sakta hai:** Dekhna `data:view`. Run model aur offline spend: `campaigns:edit`.

**Kaise use karein:**
1. **Run the model** card: **Explain** (Leads (all sources) / Revenue (Shopify, offline sales, won leads)), **History** (Last 90–730 days). **Run model** dabao.
2. Model background me chalta hai (lagbhag ek minute). Status badge: queued / running / **Fitted ...** / **Not enough data**.
3. Natija dekho. Weekly auto refresh bhi hota hai.
4. TV/print ka kharch **Offline channels** me add karo: **Channel**, **From**, **To**, **Total**, **Note**, **Add**. Phir model dobara chalao.
5. **Budget split suggestion**: **Daily budget**, har channel ke **Min/Max**, **Suggest a split**.

**Screen par:** KPIs (Leads/Revenue explained, **Base (would come anyway)**, **From media**, **Fit quality**), **What each channel adds**, **Actual vs model**, **Response curves**, **Budget split suggestion**, **Compared with attribution and incrementality**.
**Dhyan rakhein:** Kam se kam kuch din ka spend + results chahiye, aur spend upar-neeche hona chahiye, warna "Not enough data yet". Ranges 80% bootstrap intervals hain.

---

## Reports → Incrementality

**Kya hai:** Kya ads ke bina bhi lead aate? Kuch regions me ads band karke, baaki me chalu rakh kar napte hain.
**Kahan milta hai:** Reports → **Incrementality** (`/w/<workspace>/reports/incrementality`).
**Kaun use kar sakta hai:** Dekhna `data:view`. Test banana/chalana, studies: `campaigns:edit`.

**Kaise use karein:**
1. **New geo test** → **New geo holdout test**: **Name**, **Regions are** (city/state/country), **Test regions (ads off)**, **Control regions (ads keep running)** (type karke Enter), **First day**, **Last day**, **Compare with days before**, **Measure**, aur **How the ads go off** (**Exclude the regions** / **Pause the campaigns** / **I'll do it myself**), campaigns chuno. **Save test**.
2. Test kholo → **Start test**. Chalte waqt **Finish now** ya **Stop and discard**. Scheduled ho to **Cancel**; baaki me **Delete**.
3. "What was done to each campaign" me app ne kya kiya ya aapko kya karna hai (manual steps) dikhta hai.
4. Result me **Lift from ads** aur verdict.
5. **Conversion lift studies**: **Add study** ya **Import CSV** (platform ki lift study ka natija, Meta Conversion Lift wagairah).

**Dhyan rakhein:** 2–4 hafte chalao. Test khatam hote hi ads wapas on hone chahiye ("ads are back on" toast).
**Aam dikkatein:** **Save test** disabled: dono test aur control regions chuno.

---

## Dashboards (list)

**Kya hai:** Apne design ke dashboards: charts, tables, numbers ek page par.
**Kahan milta hai:** Analyze → **Dashboards**. `/w/<workspace>/dashboards`.
**Kaun use kar sakta hai:** Plan me **dashboards** feature: Free trial, **Growth** (10 dashboards per workspace), **Agency** (50). **Starter me nahi**: "Custom dashboards are on the Growth plan" + **See plans**. Dekhna `data:view` (CLIENT ko sirf wahi dikhte hain jo published hain aur "Show in the client portal" on hai). Banana/edit: `dashboards:edit` (OWNER, ADMIN, MANAGER, ANALYST). Share/Schedule: `dashboards:share` (OWNER, ADMIN, MANAGER).

**Kaise use karein:**
1. **New dashboard** dabao, ya **Start from a template** me se ek card chuno: **Blank**, **Ads performance**, **Lead ROI**, **Lead funnel**, **Website & leads**, **Calls**, **Client monthly report**. (Jab 3 se kam dashboards hon tab templates dikhte hain.)
2. Dialog me **Name** aur **Date range** chuno, **Create**. Editor khulta hai.
3. Jis data ka source workspace me nahi (jaise ad account jura nahi), us ke widgets chhod diye jate hain, aur dialog pehle batata hai.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **New dashboard** | Blank se shuru. |
| **Your templates** | Team ke saved templates; card click = usse banao; hover par trash se template delete. |
| Dashboard row | Naam, Draft ya **Published v<N>** ("edits" agar draft me badlav), **Client portal** badge, last updated. |
| Row menu (**...**): **Open**, **Edit**, **Duplicate**, **Copy to workspace…**, **Share…**, **Schedule…**, **Archive** | Share/Schedule tab on hain jab published ho aur aapke paas `dashboards:share` ho. **Copy to workspace…** tab dikhta hai jab aur workspaces hon. **Archive** dashboard ko list se hata deta hai. |

**Dhyan rakhein:** Plan ki limit pe "This workspace can have N dashboards on your plan. Archive one or upgrade."
**Aam dikkatein:** **New dashboard** nahi dikh raha: aapke role me `dashboards:edit` nahi (CLIENT).

---

## Dashboards → Viewer

**Kya hai:** Dashboard ko dekhne ka page.
**Kahan milta hai:** List me dashboard ka naam. `/w/<workspace>/dashboards/<id>`; published version: `?v=published`.
**Kaun use kar sakta hai:** `data:view`; CLIENT ko sirf portal ke liye marked published dashboards.

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| Badge **Draft** / **Unpublished changes** | Halat. |
| **Schedule** / **Share** | Published ho aur `dashboards:share` ho tab. |
| **Edit** | Editor kholta hai (`dashboards:edit`). |
| Line "You're viewing your draft. **See what viewers see**" / "You're viewing the published version; a newer draft exists. **View the draft**" | Draft aur published ke beech badlo. |
| Filter bar | Date range preset, **Platform**, **Campaign**, **Lead source**, **Site** (jo editor me on kiye), **Reset**. Phone par **Filters** button. |
| Page tabs | Jab dashboard me 1+ pages hon. |
| Widget menu (**Options for <title>**) | **View as table**, **Download CSV**, **Download PNG**, **Edit widget**. |

**Dhyan rakhein:** CLIENT ko date aur filters lock hote hain, wahi dikhta hai jo publish hua: "Showing last 30 days · ...". Filters URL me save hote hain (non-client).

---

## Dashboards → Edit / Builder

**Kya hai:** Drag-and-drop editor. Left me widgets aur data, beech me canvas, right me properties.
**Kahan milta hai:** Viewer ya list se **Edit**. `/w/<workspace>/dashboards/<id>/edit`.
**Kaun use kar sakta hai:** `dashboards:edit`. Chhoti screen (laptop se chhoti) par "Editing dashboards needs a larger screen" aata hai.

**Kaise use karein:**
1. Left **Add** tab se widget chuno (ek click = canvas par aa jata hai).
2. Canvas par drag karke jagah badlo, kone se resize karo.
3. Widget select karo, right me properties badlo.
4. **Data** tab me field click ya drag karke bhi widget bana sakte ho.
5. Kuch nahi chuna ho to right me **Dashboard settings** dikhti hain.
6. Autosave 1.5 second baad hota hai ("Saving…", "Draft saved").
7. **Publish** dabao (optional note: "What changed?").

**Screen par kya hai:**
| Button / tab / field | Kya karta hai |
|---|---|
| **Back to dashboards** (arrow), **Dashboard name** | Wapas jao, naam badlo. |
| Status ("Unsaved changes", "Saving…", "Couldn't save", "Out of date", "Draft saved", "Saved · v<N> live") | Save ki halat. |
| **Undo**, **Redo**, **Keyboard shortcuts** | Shortcuts: Tab (widgets ke beech), arrow keys (khiskana), Shift + arrows (resize), Delete, Cmd/Ctrl+D (duplicate), Cmd/Ctrl+C/V (copy-paste, dusre page par bhi), Cmd/Ctrl+Z, Esc, `?`. |
| **Save as template** | Naam + **Description (optional)** ke saath "Your templates" me. |
| **History** | Version list, **Restore**, aur **Discard draft changes** (published par wapas). Restore draft banata hai; live tab hota hai jab publish karo. |
| **Preview** | Viewer kholta hai. |
| **Publish** / **Publish changes** | Publish dialog: "What changed? (optional)" → **Publish**. Team aur share-links published version dekhte hain. |
| Banner "This dashboard was changed in another tab…" **Reload theirs** / **Keep mine** | Conflict. |
| Banner "Your last change could not be saved." **Retry** | Save fail. |
| Left **Add** | Widgets: **Numbers** (Scorecard), **Charts** (Time series, Bar chart, Stacked bars, Pie / donut, Funnel), **Tables** (Table), **Content** (Text, Image, Divider). |
| Left **Data** | Sources (ads, leads, lead ROI, calls, site, offline sales ...) aur unke fields. Jo source set nahi wo grey, karan ke saath. |
| Page tabs (**Add page**, page menu: **Rename**, **Move left**, **Move right**, **Duplicate**, **Hide from PDF** / **Show in PDF**, **Delete**) | Max 10 pages. Double-click se rename. |
| Right (widget): **Title**, **Data source**, **Group by date** / **Group by**, **Date grain**, metrics, **Sort by**, **Order**, **Show at most**, **Compare with previous period**, **Filters** (field, is / is not / contains, values), **Ignore the platform filter**, **Duplicate widget**, **Delete widget** | Widget ki query. |
| Right (display): **Number format**, **Style** (Line/Area), **Direction**, **Donut**, **Rows per page** (25/50/100), Text (markdown: `**bold**`, `# heading`, `- list`), Image (**Image link** https://, **Describe it**) | Look. |
| Right (**Dashboard settings**): **Default date range**, **Compare with** (Previous period / Same dates last year / Nothing), **Filters team members can use** (Platform, Campaign, Lead source, Site), **Chart colours** (Brand / Distinct colours / One colour), calculations aur groupings | Poore dashboard ki settings. |

**Dhyan rakhein:**
- Draft aur published alag hote hain. Draft me kuch bhi badlo, jab tak **Publish** nahi karte viewers par asar nahi.
- Widget delete ho to toast me **Undo** milta hai.
- Clients ko share ki gayi cheez par date aur filters wahi rehte jo aapne publish kiye (jab tak share me "Let viewers change..." on na ho).

**Aam dikkatein:**
- "Out of date" / conflict: kisi ne dusre tab me badla. **Reload theirs** ya **Keep mine**.
- Naya widget "ads" ki jagah leads se bana: workspace me ad account connected nahi hai.
- Edit page nahi khul raha: "You don't have permission to edit dashboards."

---

## Dashboards → Sharing aur Email schedule

**Kya hai:** Published dashboard ko bina login ke link se dikhana, embed karna, ya PDF email karna.
**Kahan milta hai:** List ke row menu → **Share…** / **Schedule…**, ya viewer ke upar **Share** / **Schedule** buttons.
**Kaun use kar sakta hai:** `dashboards:share` (OWNER, ADMIN, MANAGER). ANALYST nahi. Dashboard published hona chahiye. **Embed**: Agency plan (white_label).

**Kaise use karein (link):**
1. **Share** kholo.
2. Chaho to **Show in the client portal** on karo (workspace ke clients Dashboards me dekhenge).
3. **New link**: **Type** (**Public link** / **Embed in a website (Agency plan)**), **Expires** (Never expires / In 7 / 30 / 90 days), **Password (optional)** (kam se kam 6 characters).
4. Embed ke liye **Sites allowed to show it** (har line me ek address; baaki sites blank frame dekhengi).
5. Switches: **Let viewers change the date range**, **Let viewers use the platform filter**.
6. **Create link**. List me **Copy link**, **Copy embed code** (iframe), **Turn off**. Views count dikhta hai.

**Kaise use karein (email):**
1. **Schedule** kholo → **Repeat** (Every day / week / month), **On** (din) ya **On day**, **At** (ghanta), **Send to** (har line me ek email).
2. **Start schedule**. Baad me **Save changes**, **Send now**, **Remove**.
3. **Send history** me har bheje ka status (Sent / Failed / Skipped).

**Dhyan rakhein:** Hamesha **published** version dikhta/jata hai, draft nahi. Email PDF hota hai, workspace timezone me.
**Aam dikkatein:** Share/Schedule menu me grey: dashboard abhi publish nahi hua.

---

## Public dashboard links (/d/[token] aur /embed/[token])

**Kya hai:** `/d/<token>` bina login public dashboard (password ho to pehle password). `/embed/<token>` kisi aur website me iframe me.
**Kaun dekh sakta hai:** Link wala koi bhi. Embed sirf unhi sites par chalta hai jo aapne **Sites allowed to show it** me likhi.

**Screen par:**
| Button / field | Kya karta hai |
|---|---|
| **Password** + **Open dashboard** | Sirf jab owner ne password lagaya ho. |
| Header (logo/naam, **Download PDF**) | `/d/` par. Embed me header nahi hota. |
| Date range dropdown, **Platform** filter | Tab jab share me "Let viewers…" on tha. |
| "Showing the last N days at most." | Date range limit lagi hai. |
| Page tabs, widgets menu (**Download CSV** wagairah) | Jaise viewer me. |

**Embed ke extra options (URL ke saath):** `?page=<id>` kisi khaas page se kholta hai, `?hideFilters=1` filter bar chhupa deta hai.
**Aam dikkatein:** "This dashboard isn't available" = link band ya expire. Embed blank dikhe = us site ko allowed list me nahi daala.

---



# Bhaag 4: Client work, Client portal aur Platform admin
Menu mein ye sab **Client work** group ke neeche milta hai (sidebar). Har item ko permission ke hisaab se dikhaya jata hai: jis role ko permission nahi, usse menu mein item hi nahi dikhta.

Roles ka chhota yaad-dasht (packages/shared/src/roles.ts):

| Permission | Kaun (role) |
|---|---|
| tasks:manage | OWNER, ADMIN, MANAGER, ANALYST |
| approvals:send | OWNER, ADMIN, MANAGER |
| approvals:override | OWNER, ADMIN |
| campaigns:edit | OWNER, ADMIN, MANAGER |
| client_health:view | OWNER, ADMIN, MANAGER |
| client_billing:manage | OWNER, ADMIN |
| workspaces:manage | OWNER, ADMIN |
| members:manage | OWNER, ADMIN |
| data:view | sab roles (CLIENT bhi) |

CLIENT role ko Client work ke tasks/approvals wale pages nahi milte. Client apna kaam **client portal** mein karta hai (is file ke aakhir mein).

---

## Client approvals

**Kya hai:** Agency apne client ko creatives, ad copy, campaign draft, landing page ya budget change "approve karne ke liye" bhejti hai. Client portal mein approve karta hai ya changes maangta hai. Har baar bhejna ek **version** hota hai (v1, v2...).

**Kahan milta hai:** Client work → **Client approvals**. URL: `/w/<workspace>/approvals`. Ek approval seedha kholne ke liye `/w/<workspace>/approvals?approval=<id>`. Media plan ka approval **Media plan** page se bhejte hain (neeche dekhein).

**Kaun use kar sakta hai:**
- List dekhna, kholna, comment/reply likhna: tasks:manage (OWNER, ADMIN, MANAGER, ANALYST).
- **Send for approval**, **Send new version**, **Withdraw**: approvals:send (OWNER, ADMIN, MANAGER).
- Client portal on hona chahiye aur is workspace ko usme add karna padta hai (Settings → Client portal). Portal ka plan: Agency ya Free trial (white-label feature). Portal off ho to page par upar "Clients approve in your white-label client portal..." wala card aata hai aur **Send** disabled rehta hai.

**Kaise use karein:**
1. Client work → **Client approvals** kholo.
2. Upar right mein **Send for approval** dabao.
3. **What to send** mein se ek chuno: **Creatives**, **Ad copy**, **Campaign draft**, **Landing page**, **Budget change**. (Media plan yahan nahi dikhta, wo Media plan page se jata hai.)
4. **Title** likho (zaroori). Jaise "Diwali sale creatives".
5. Type ke hisaab se item chuno:
   - **Creatives**: **Images and videos (x/10)** mein tiles par click karke 10 tak chuno. Library khali ho to "Upload images or videos on the Creatives page first." dikhta hai.
   - **Ad copy**: **Copy options** mein **Headline**, **Primary text**, **Description (optional)** bharo. **Add option** se 10 tak options. Saath mein **Images (optional)**.
   - **Campaign draft / Landing page / Budget change**: dropdown (**Choose…**) se item chuno. Khali ho to "Nothing to send here yet." Budget change wahi hota hai jo Automations → Waiting for your approval mein pada hai.
6. Chaho to **Note for the client (optional)** aur **Answer needed by (optional)** (date) bharo. Date tak jawab na aaye to client ko roz reminder jata hai.
7. **Send** dabao. Client ko email jata hai ("Sent. Your client was emailed a link to their portal."). Approval khul jata hai.
8. Client ka jawab aane par list mein status badalta hai. Approval kholo (row par click) aur comments dekho.
9. Client ne changes maange to item theek karo → approval kholo → **Send new version** → (creatives/copy ho to items badlo) → **What did you change? (optional)** likho → **Send version N**. Client ko "What changed" list dikhti hai.
10. Galat bheja ho to approval kholo → **Withdraw**. Client ko wo ab nahi dikhta.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Send for approval** (upar right) | Naya approval bhejne ka dialog kholta hai. Sirf approvals:send wale ko dikhta hai |
| **Client portal settings** (warning card mein) | Portal off ho to Settings → Client portal par le jata hai. Sirf org:update wale ko (OWNER, ADMIN) |
| Tabs **Open** / **Approved** / **All** | **Open** = abhi client ke paas ya changes maange hue; **Approved** = ho chuke; **All** = sab (withdrawn bhi) |
| Row (thumbnail, title, kind, v, sent by, kitna pehle, comments) | Click karne par side panel (Sheet) kholta hai |
| Badge **Overdue** | Jawab ki date nikal gayi |
| Badge **Published without approval** | Kisi ne draft bina approval ke launch kiya (override) |
| Status badge | **Waiting for client**, **Changes requested**, **Approved**, **Withdrawn** |
| Side panel: **Open the item** | Draft / landing page / automations ke asli item par jata hai |
| Side panel: **v1, v2...** buttons | Purane version dekhne ke liye (sirf jab 1 se zyada version ho) |
| Side panel: **What changed** box | Is version mein pichle se kya badla |
| Side panel: **Comments** | Thread. Har comment ke neeche **Reply** → **Send reply** / **Cancel**. Client ke pin lagaye comments image par numbered circle dikhte hain |
| **Comment for the client** + **Comment** | Naya comment likho; client ko email jata hai. Withdrawn approval par box nahi aata |
| **Send new version** | Naya version bhejne ka dialog (title: **Send version N**) |
| **Withdraw** | Approval wapas lo (turant, confirm nahi puchta) |
| Dialog **Cancel** / **Send** | Band karo / bhejo. **Send** tab tak disabled jab tak title na ho, item na chuna ho, ya portal off ho |

**Dhyan rakhein:**
- Ek draft ek hi baar open approval mein ho sakta hai. Dobara bhejoge to "This draft is already with the client. Send a new version of that approval instead."
- Client sirf latest version par jawab de sakta hai. Naya version aate hi purana jawab "newer version" bata kar rok diya jata hai.
- Campaign draft approval mein: Campaign builder ke Publish step par draft tab tak block rehta hai jab tak client approve na kare. OWNER/ADMIN (approvals:override) wahan "Publish without the client's approval?" se reason likh kar launch kar sakte hain. Ye activity log mein jata hai aur approval par **Published without approval** badge dikhta hai.
- Client changes maange to Tasks board par "Changes requested: <title>" naam ka HIGH priority task apne aap bann jata hai (jisne bheja usko assign).
- Agency ke log portal ko "preview" kar sakte hain, par approve sirf asli client kar sakta hai.

**Aam dikkatein:**
- **Send** disabled: title khali hai, item/creative nahi chuna, ya portal off hai. Pehle Settings → Client portal mein portal on karo aur workspace add karo.
- "Clients approve in the client portal. Turn it on and add this workspace first": ye wahi portal wali baat hai.
- Client ko email nahi mila: client ne portal ke Requests page par "Email me" band kiya ho sakta hai, ya uska email portal list mein nahi hai (Settings → Client portal → **Who can sign in**).
- Dropdown mein draft nahi dikh raha: sirf Campaign builder ke DRAFT/FAILED drafts dikhte hain, aur sirf builder wale (purane type ke nahi).

---

## Tasks

**Kya hai:** Is client ke liye team ka kaam board par: client ki portal wali requests, approval par maange gaye changes, aur apne khud ke to-dos. 4 column: **To do**, **In progress**, **Waiting on client**, **Done**.

**Kahan milta hai:** Client work → **Tasks**. URL: `/w/<workspace>/tasks`. Task seedha kholne ke liye `?task=<id>`.

**Kaun use kar sakta hai:** tasks:manage (OWNER, ADMIN, MANAGER, ANALYST). Baaki ko "Tasks are for your agency team" dikhta hai.

**Kaise use karein:**
1. Client work → **Tasks** kholo.
2. Naya task: **New task** → **Title** likho (zaroori) → baaki fields chaho to bharo → **Create task**. Task banate hi side panel khul jata hai.
3. Task kholne ke liye card par click karo. Fields badlo → **Save changes**.
4. Status badalna ho to **Status** dropdown se karo (board par drag nahi hota) aur **Save changes**.
5. Comment: panel ke neeche **Write a comment…** → **Comment**. Task "Client can see it" ho to **Visible to the client** tick karne par comment client ko dikhta hai, warna internal rehta hai.
6. Poori agency ka apna kaam dekhna ho to **My tasks (all clients)** tab kholo. Kisi aur client ka task khologe to wahi client ka tasks page khul jata hai.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **New task** | Naya task dialog (**New task**, "For <workspace>.") |
| Tab **<workspace name>** | Sirf is client ke tasks |
| Tab **My tasks (all clients)** | Tumhare naam ke saare open tasks, har client ke. Card par client ka naam badge |
| **Everything** / **Assigned to me** / **Client requests** | Sirf workspace tab mein. Filter: sab / mere / jo client ne portal se maange |
| Card ke icons | Avatar = assignee; **high/urgent** badge priority; **Request** = client ne maanga; aankh icon = client dekh sakta hai; calendar date (laal = overdue); comments aur attachments ginti |
| **Title** | Task ka naam (200 akshar tak) |
| **Details** | Poori jaankari (5000 akshar tak) |
| **Status** | To do / In progress / Waiting on client / Done |
| **Priority** | Low / Normal / High / Urgent |
| **Assignee** | Team member, ya **Nobody yet** |
| **Due date** | Din ka aakhir (23:59) maana jata hai |
| **Client can see it** (switch) | Portal ke Requests page par dikhta hai, status ke saath. Internal comments chhupe rehte hain |
| **Linked items** (khulta hua) | **Campaign**, **Creative**, **Campaign draft** link karo. Panel mein badge click se wahan jaoge |
| **Files from the client** | Client ne request ke saath jo files lagayi; click karke kholo |
| **Save changes** | Badlav save. Kuch badla na ho to disabled |
| **Delete** | Task hatao ("Task deleted") |
| Comment thread | Har comment par badge: **Client**, **Internal**, ya **Visible to client** |

**Dhyan rakhein:**
- Client ki request wala task sirf OWNER/ADMIN delete kar sakte hain. Baaki ko "Only owners and admins can delete a client's request. Mark it Done instead." aata hai. Unhe **Done** kar dena chahiye.
- Client portal mein status ke naam alag dikhte hain: To do = "Received", Waiting on client = "Waiting on you".
- Client ki request seedha is board par aati hai aur team ko notification jata hai.

**Aam dikkatein:**
- Board khali: "No tasks here". Client requests aur approval-changes yahin aate hain; apne to-dos khud banao.
- Client ko task nahi dikh raha: **Client can see it** switch off hoga, ya workspace portal mein on nahi hai.
- **Save changes** disabled: kuch edit nahi kiya, ya title khali hai.

---

## Time log (aur costs)

**Kya hai:** Is client par kitne ghante lage, uska hisaab. Isse agency dekhti hai ki har client par kitna kharcha aaya (profit ke liye). Costs sirf OWNER/ADMIN ko dikhte hain.

**Kahan milta hai:**
- Client work → **Time log**. URL: `/w/<workspace>/time`.
- Costs ke liye (OWNER/ADMIN): Client work → **Client billing** → tab **Time & costs**. Wahan **Time** card ke neeche **Other costs** card bhi hai.

**Kaun use kar sakta hai:**
- Time log page: campaigns:edit (OWNER, ADMIN, MANAGER). ANALYST ko menu mein nahi dikhta.
- Manager apna hi time dekhta/hatata hai, cost nahi dikhta.
- OWNER/ADMIN (client_billing:manage): sabka time, **Who** dropdown, har entry ka cost, aur **Other costs**.

**Kaise use karein:**
1. Client work → **Time log** kholo.
2. **Date** chuno (aaj ki aati hai), **Hours** (0.25 ke steps, 0.25 se 24), **What for (optional)** mein kaam likho.
3. OWNER/ADMIN kisi aur ke naam par bharna chahein to **Who** se naam chuno (default **Me**).
4. **Log** dabao. "Time logged."
5. Galat entry ko row ke dustbin icon (**Remove entry**) se hatao.
6. Kitna purana dekhna hai: upar right **Since** dropdown (is mahine se lekar ~12 mahine peeche tak).
7. (OWNER/ADMIN) Other costs: Client billing → **Time & costs** → **Other costs**: **Kind**, **Description**, **Amount**, **Month** bharo → **Add**. Har mahine lagne wala ho to **Every month** on karo; chaho to **Until (optional)** mahina do.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Since** dropdown | Kaun se mahine se entries dikhani hain |
| **Who** (sirf OWNER/ADMIN) | Kiske naam par time likhna hai |
| **Date**, **Hours**, **What for (optional)** | Entry ki details (note 300 akshar tak) |
| **Log** | Entry save |
| Row: date, naam, note, ghante, (cost) | OWNER/ADMIN ko cost bhi dikhta hai |
| **Remove entry** (dustbin) | Entry hatao |
| **Total for this period** | Ghante ka jod; **Cost** sirf OWNER/ADMIN ko |
| **Other costs: Kind** | Tools & software / Freelancer / outsourced / Platform / card / forex fees / Other |
| **Other costs: Every month**, **Until (optional)**, **Add**, **Remove cost** | Repeat hone wala kharcha jodo/hatao |

**Dhyan rakhein:**
- Cost = ghante x us member ka hourly cost rate (team ka "cost rate", jo agency billing side par set hota hai). Rate nahi set ho to cost 0 aata hai.
- Time log sirf 24 mahine tak ki range deta hai.
- Cost rate wahi time entry ke samay ka lock ho jata hai; baad mein rate badalne se purani entry ka cost nahi badalta.

**Aam dikkatein:**
- "No time logged in this period": **Since** ko peeche karo.
- **Log** disabled: Hours 0 ya khali hai.
- Cost column nahi dikh raha: ye sirf OWNER/ADMIN ke liye hai.

---

## Meeting decks

**Kya hai:** Client meeting ke liye review deck (PowerPoint aur PDF): results vs goals, channels, campaigns, top creatives, "what we changed", "what's next". Worker (background job) banata hai.

**Kahan milta hai:** Client work → **Meeting decks**. URL: `/w/<workspace>/decks`.

**Kaun use kar sakta hai:** client_health:view (OWNER, ADMIN, MANAGER).

**Kaise use karein:**
1. **Meeting decks** kholo → **New deck** (ya khali page par **New deck**).
2. **Review**: **Monthly review** ya **Quarterly review**.
3. **Any day in the month** / **Any day in the quarter**: koi bhi tareekh chuno. Khali chhodo to pichla poora mahina/quarter liya jata hai.
4. **Language**: **English**, **Hindi**, **Hinglish**.
5. **Make deck** dabao. "Making your deck. It shows here when it's ready."
6. Row par badge **Queued** → **Making it** → ready. Ready hone par **PowerPoint** aur **PDF** download buttons aate hain.
7. Client ko dikhana ho to row ka **In portal** switch on karo. Client ko portal ke **Reviews** page par PDF/PowerPoint dikhega.
8. Hatana ho to dustbin icon (**Delete <title>**).

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **New deck** | Naya deck dialog (**New meeting deck**) |
| **Review**, **Any day in...**, **Language** | Deck ka type, period aur bhasha |
| **Make deck** / **Cancel** | Banao / band karo |
| Badge **Queued** / **Making it** / **Failed** | Haalat. **Failed** par laal error text dikhta hai |
| **In portal** (switch) | Portal ke Reviews mein dikhao/chhupao. Sirf ready deck par |
| **PowerPoint**, **PDF** | Download (jo file ready hai wahi button dikhta hai) |
| Dustbin | Deck delete (confirm nahi puchta). Banne ke dauran nahi dikhta |

**Dhyan rakhein:**
- "What's next" slide wahi AI summary use karti hai jo client updates mein hoti hai (AI tokens lagte hain; AI na ho to template text).
- Deck banne mein ~1 minute lagta hai.

**Aam dikkatein:**
- **Failed**: error text padho; dobara naya deck banao.
- Client ko deck nahi dikh raha: **In portal** off hai ya portal mein workspace on nahi.

---

## Media plan

**Kya hai:** Mahine ka budget kahan jayega (platform/campaign ke hisaab se lines), kitne leads/CPL/ROAS ki umeed hai, aur asli kharcha plan ke saath kitna chal raha hai (pacing).

**Kahan milta hai:** Client work → **Media plan**. URL: `/w/<workspace>/media-plan`.

**Kaun use kar sakta hai:**
- Dekhna: data:view (sab, CLIENT bhi, par read-only).
- Plan save/copy/restore/delete, **Show on the client portal**, **Set goals from the plan**: campaigns:edit (OWNER, ADMIN, MANAGER).
- **Send for approval**: approvals:send (OWNER, ADMIN, MANAGER) aur portal on.

**Kaise use karein:**
1. **Media plan** kholo. Upar **Month** se mahina chuno.
2. Plan nahi hai to seedha editor khulta hai ("Add a line per platform, campaign group or objective."). Pichle mahine jaisa chahiye to **Copy last month**.
3. **Add line** se line jodo. Har line mein:
   - Naam (jaise "Meta – Leads"), **Platform** (**Any** ya connected platform), **Objective** (**Leads**, **Sales**, **Traffic**, **Awareness**, **Engagement**, **App installs**, **Other**).
   - **Budget (INR)**, **Planned leads**, **Cost per lead**, **ROAS (×)** (planned leads aur cost per lead mein se ek bharo to doosra placeholder mein hisaab se dikhta hai).
   - **Starts (optional)**, **Ends (optional)** (flight dates).
   - Campaign button (**Pick campaigns** / "All other <Platform> campaigns" / "N campaigns"): is line ke campaigns chuno. Kuch na chuno to line us platform ke wo campaigns ginti hai jo kisi aur line ne nahi liye.
4. **Notes and alerts**: **Notes for the client (optional)**, **Pacing alerts** switch, **Alert when a line is off by more than** (10/15/20/25/30%), aur checkbox **Also set this month's goals (spend, leads, cost per lead, ROAS) from the plan**.
5. **Save plan** (pehli baar) ya **Save version N** dabao. Har save purane ko version history mein rakhta hai.
6. Save ke baad **Pacing** view khulta hai. **Plan** / **Pacing** toggle upar milta hai (plan ban jane ke baad).
7. Client ko dikhana: right side **Client** card → **Show on the client portal** on. Approval bhejna: **Send for approval** → optional **Note** → **Send**.
8. Purana version dekhna: **Versions** card → **View** → chaho to **Restore as a new version**.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Month** | Kaun sa mahina |
| **Pacing** / **Plan** | Pacing = asli vs plan; Plan = editor |
| KPI: **Budget**, **Spent so far**, **Pace**, **Month end at this rate** | Total budget, ab tak kharcha, "abhi tak kitna hona chahiye" ka %, is raftaar par mahine ke ant ka kharcha |
| **Set goals from the plan** (warning mein) | Plan aur Goals mein farak ho to mahine ke goals plan jaise kar deta hai |
| **Pacing by line** table: **Line**, **Spend vs budget**, **Pace**, **Month end**, **Needed / day**, **Leads**, **Cost / lead**, **Status** | Har line ka hisaab. Bar par tick = "ab tak yahan hona chahiye" |
| Status badge | **Not started**, **Too early to tell**, **On track**, **Under-pacing**, **Over-pacing**, **Flight ended**, **No budget** |
| Badge **Behind** | Leads plan se peeche |
| **Edit plan** | Plan editor kholo |
| "Not in any line: ..." | Wo kharcha/leads jo kisi line mein nahi aaye |
| **Copy last month** | Pichle mahine ka plan (sirf jab plan nahi) |
| **Add line**, dustbin (**Remove line N**) | Line jodo/hatao |
| **Show on the client portal** | Client ko line ka budget aur ab tak ka kharcha dikhta hai; campaign ke naam chhupe rehte hain |
| **Send for approval** | Client approval banta hai (kind: Media plan). Approval hone ke baad yahan "Approval: <status> · Open" dikhta hai |
| **Versions** → **View** → **Restore as a new version** | Purane version dekho/wapas lao (50 version tak rakhta hai) |
| **Delete this month's plan** | Plan aur versions hatao (browser confirm aata hai) |

**Dhyan rakhein:**
- Pacing "poore din" tak ka hota hai (aaj ka adhura din nahi ginta).
- Pacing alerts OWNER/ADMIN/MANAGER ko din mein ek baar jate hain, aur wahi line 3 din baad dobara alert hoti hai.
- Plan save karne ke baad approval wala client version purana rehta hai. Naya bhejna ho to **Client approvals** se **Send new version**.
- Koi line ka naam khali ho to save disabled rehta hai.

**Aam dikkatein:**
- **Send for approval** disabled: portal off hai (card mein likha aata hai).
- Pacing mein "—": us line ka budget 0 hai ya dates abhi shuru nahi hui.
- Ad account connect nahi to platform dropdown mein sirf **Any**; pehle Integrations mein connect karo.

---

## Playbooks

**Kya hai:** Agency ka "client setup ka tarika" ek baar save karo (drafts, rules, routing, landing pages, settings), phir naye client par apply karo. Client ka naam/city/website/budget placeholders ban jate hain.

**Kahan milta hai:** Client work → **Playbooks**. URL: `/w/<workspace>/playbooks`. Playbooks poori agency (organization) ke hote hain, sirf is workspace ke nahi.

**Kaun use kar sakta hai:** workspaces:manage (OWNER, ADMIN).

**Kaise use karein:**
1. Kisi achhe se set-up client workspace mein jao → **Playbooks** → **Save from <workspace>**.
2. **Save as**: **A new playbook** ya "New version of <existing>". Naya ho to **Name** (kam se kam 2 akshar) aur **Description (optional)**; version ho to **What changed (optional)**.
3. Kya lena hai tick karo: **Campaign drafts**, **Automation rules**, **Landing pages and forms**, aur **Settings** mein **Lead routing and SLA**, **Conversion settings**, **Alert settings**, **Client update settings**, **Onboarding template**.
4. **Turn these into placeholders**: **Client name**, **City**, **Website**, **Landing page address**, **Monthly budget**. Jo likhoge wo text mein jahan aaye {{placeholder}} ban jayega.
5. **Save N item(s)** dabao ("Playbook saved.").
6. Lagana ho to kisi card par **Apply** → **Client workspace** chuno → (apne playbook ho to **Version**) → **Client details** bharo → **Preview**.
7. Preview mein har item ki halat dikhti hai. Checkbox se kuch chhod sakte ho. Naam pehle se maujood ho to **Same name already there** se **Skip it** ya **Add with a new name** chuno (kuch items par "Replace theirs" bhi aata hai).
8. **Add N item(s)** dabao. Sab kuch draft ya band (off) ban kar aata hai. Done screen par har item ka **Open** link hai. Khud check karke on/publish karo.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Save from <workspace>** | Is workspace ka setup playbook mein save karo |
| **Your library** | Tumhare banaye playbooks |
| **Starters** | Ashniva ke diye hue ready playbooks (badge **Starter**) |
| **Copy to library** (Starter par) | Starter ki apni copy banao |
| **Apply** | Kisi workspace par lagao |
| **Details** | Side panel: **What's in it**, **Versions**, **Applied to** |
| Details: checkbox + **Remove N as a new version** | Items hata kar naya version banao (sirf apne playbooks) |
| Details: **New version from a workspace** | Kisi workspace se naya version save |
| Details: **Delete playbook** | Delete (browser confirm). Jin workspaces par lag chuka hai wahan ka kaam rehta hai |
| Apply: **Preview**, **Back**, **Add N item(s)**, **Done** | Steps 1, 2, 3 ke buttons |
| Preview badges | **Create**, **Create with a new name**, **Replace**, **Skip**, **Can't add**, **Left out** |

**Dhyan rakhein:**
- Ad accounts, images, contacts aur live campaigns playbook mein nahi jate.
- Rules band, pages unpublished, drafts draft banke aate hain. Kuch apne aap live nahi hota.
- Client details khali chhodo to workspace se (naam, city, is mahine ka budget goal) liye jate hain. Zaroori detail na mile to red error aata hai.
- Item "Can't add" ho to uski wajah row mein likhi hoti hai.

**Aam dikkatein:**
- **Save** disabled: kuch tick nahi kiya ya naya naam 2 akshar se kam.
- "No builder drafts in this workspace.": playbook sirf Campaign builder ke drafts leta hai.
- Preview par 422 error jaisa red text: koi zaroori client detail (jaise **Client name**) bhari nahi.

---

## Client health

**Kya hai:** Har client ka 0-100 ka score, uske karan, aur client ka feedback (NPS). Score roz worker nikalta hai.

**Kahan milta hai:** Client work → **Client health**. URL: `/w/<workspace>/health` (is client ka detail: `?tab=client`).

**Kaun use kar sakta hai:** client_health:view (OWNER, ADMIN, MANAGER). Wahi log settings badal sakte aur survey bhej sakte hain.

**Kaise use karein:**
1. **Client health** kholo. Do buttons: **All clients** aur is workspace ka naam.
2. **All clients**: upar 4 tile (**Healthy** 70+, **Watch** 45-69, **At risk** 45 se kam, **Agency NPS**), neeche table, sabse kharab client pehle. Naam par click karne se uska detail khulta hai.
3. Workspace ka naam wala tab: us client ka score, "Why this score", 90 din ka chart, owner/survey settings, feedback.
4. Score abhi chahiye to **Refresh now**. (Pehli baar "Not scored yet" ho to bhi yahi.)
5. **Account owner and feedback survey** card mein **Account owner** chuno aur chaho to **Send the survey on a schedule** on karo (**How often**, **Day of the month**) → **Save**.
6. Turant survey bhejna: **Send survey now**. "Survey sent to N people (M already answered this month)".

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **All clients** (tab) | Saare clients ki table |
| <workspace naam> (tab) | Sirf is client ka detail |
| Table: **Client**, **Score**, **Level**, **7 days**, **Trend**, **Main reason**, **Owner**, **NPS**, **Last rating** | Har client ek row |
| **Agency NPS by month** chart | Har mahine ke NPS (promoter % minus detractor %) |
| KPI: **Health score**, **NPS (120 days)**, **Average rating** | Is client ke number |
| **Why this score** table: **Part**, **Weight**, **Part score**, **Points lost**, **What we saw** | Score ke 8 hisse (Results 25, Spend pacing 10, Client responsiveness 15, Invoices 15, Feedback (NPS) 15, Overdue tasks 5, Onboarding 5, Connections and sync 10). Jo hissa lagu nahi, wo hata kar baaki scale ho jate hain |
| **Refresh now** | Abhi score nikalo (alert nahi jata; thodi der mein 20 se zyada baar nahi) |
| **Last 90 days** chart | Score ki history; hari line 70, laal line 45 |
| **Account owner** | Jise health alert aur low-rating task milega. **Not set (owners and admins)** = OWNER/ADMIN ko |
| **Send the survey on a schedule** (switch), **How often** (**Every month** / **Every 2 months** / **Every 3 months** / **Every 6 months**), **Day of the month** (1-28, subah 10:00 workspace time zone) | Auto survey |
| **Who gets it** | Survey kinko jayega (Settings → Client updates ke contacts ya portal ke clients). "Nobody yet" ho to **Send survey now** disabled |
| **Send survey now**, **Save** | Abhi bhejo / settings save |
| **Feedback** table (**Round**, **Sent**, **Answers**, **Average**, **NPS**) aur recent ratings | Har round ka jawab. 6 ya kam ki rating par **Open task** link jo account owner ka task kholta hai |
| **How the score is weighted** | Wahi weights, sab clients ke liye same |

**Dhyan rakhein:**
- Level: **Healthy** 70+, **Watch** 45-69, **At risk** 45 se neeche. Level kharab ho ya hafte mein 10 point girne par account owner ko alert jata hai (3 din ke gap se).
- Survey sawal: "How likely are you to recommend us?" 0-10. 0-6 detractor, 7-8 passive, 9-10 promoter. Low rating (0-6) par owner ke liye task banta hai.
- Jis ne is mahine jawab de diya use dobara survey nahi jata.
- Page ke upar table mein sirf wahi clients dikhte hain jo tumhare liye khul sakte hain.

**Aam dikkatein:**
- "No clients yet": abhi score nahi bana; worker roz chalta hai ya detail mein **Refresh now** dabao.
- **Send survey now** disabled: koi recipient nahi. Settings → Client updates mein contact jodo ya client ko portal par invite karo.
- Survey link band: link 21 din chalta hai.

---

## Team workload

**Kya hai:** Saare clients mein team ka kaam: kisi ke kitne open aur overdue tasks hain, ghante vs capacity, aur tasks kisi aur ko dena.

**Kahan milta hai:** Client work → **Team workload**. URL: `/w/<workspace>/workload`. Data poori agency ka hota hai.

**Kaun use kar sakta hai:**
- Dekhna: tasks:manage (OWNER, ADMIN, MANAGER, ANALYST). Wo sirf un clients ke tasks dekhte hain jinpar wo kaam karte hain.
- Ghante, capacity, cost: sirf OWNER/ADMIN. Baaki ke liye niche line likhi aati hai: "Hours, capacity and cost are for owners and admins."
- Capacity badalna: members:manage (OWNER, ADMIN).

**Kaise use karein:**
1. **Team workload** kholo. Default: is hafte, **People** view.
2. Hafte badalne ke liye **Previous week** / **Next week** (< >). Ek se zyada hafte ke liye **Weeks** dropdown (**1 week**, **2 weeks**, **4 weeks**, **8 weeks**).
3. **People** = har insaan ki row. **By client** = insaan x client ka grid; jitna gehra rang, utne zyada open tasks; laal number = overdue.
4. Kisi ka kaam baantna: row par **Tasks** (ya By client mein row par click) → har task ke neeche dropdown se naya insaan chuno. List mein sabse kam busy wale pehle aate hain. "Task moved."
5. Kisi ki weekly capacity badalni ho (OWNER/ADMIN): **Hours vs capacity** ke paas pencil icon → **Hours a week** (0-80) → **Save**.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| < > (**Previous week**, **Next week**) | Hafta badlo |
| **Weeks** | 1, 2, 4 ya 8 hafte ka range |
| **People** / **By client** | Table view / grid view |
| KPI: **Open tasks**, **Overdue**, **Unassigned**, **Hours logged** (OWNER/ADMIN) ya **Team** | Upar ka saar |
| Table: **Person**, **Open**, **Overdue**, **Due this week**, **Done**, **Clients**, **Hours vs capacity**, **Cost**, **Load** | Har member ka hisaab. **Hours vs capacity** aur **Cost** sirf OWNER/ADMIN |
| **Load** badge | **Free**, **Light**, **Healthy**, **Busy**, **Overloaded** |
| **Tasks** button | Us insaan ke open tasks ka panel (open tasks 0 ho to disabled) |
| Pencil (**Weekly capacity of <naam>**) | Hafte ke ghante badlo (default 40) |
| By client grid ka cell | Hover par "<client>: N open, M overdue, X h" |
| Panel ke dropdown | Task kisi aur ko do ya **Nobody** karo (task board ka hi update hai, audit log mein jata hai) |

**Dhyan rakhein:**
- Capacity table mein poore range ki hoti hai (hafte x ghante); setting hafte ki hai.
- Load ghante se (OWNER/ADMIN ko, 110% se upar = Overloaded) ya tasks ki ginti se nikalta hai (3 overdue ya 20 open = Overloaded).
- Ghante Time log se aate hain; time log nahi bharte to ghante 0 dikhte hain.

**Aam dikkatein:**
- "No team members yet": Settings → Members mein team jodo.
- Capacity pencil nahi dikh raha: sirf OWNER/ADMIN ko dikhta hai.
- **Tasks** disabled: us insaan ke naam par koi open task nahi.

---

## Client onboarding (agency ki taraf)

**Kya hai:** Naya client jodna: ek click mein client ka workspace + checklist banta hai aur ek branded link milta hai jo client ko bhejna hai. Client link kholkar business details, goals, brand kit, ad account access, tracking code aadi bharta hai. Tum yahan har client ka progress dekhte ho.

**Kahan milta hai:** Manage → **Client onboarding**. URL: `/w/<workspace>/onboarding`. (Ye Client work group mein nahi, **Manage** group mein hai.)

**Kaun use kar sakta hai:** workspaces:manage (OWNER, ADMIN). Plan active hona chahiye (read-only plan par badlav nahi hota).

**Kaise use karein:**
1. **Client onboarding** kholo → **Add client**.
2. Bharo: **Client / brand name** (zaroori), **Website (optional)**, **Contact name**, **Contact email**, **WhatsApp number (optional)** (country code ke saath), **Template**, **Currency**, **Time zone**.
3. **Required steps** tick karo (Business details, Goals, Brand kit, Competitors, Ad account access, Website tracking). **Ad platforms to get access to** mein jo platforms chahiye wo chuno. Template chunne se ye apne aap bhar jate hain.
4. Contact email ho to **Email the link to the contact now** tick rakho.
5. **Create client** dabao. "<client> is ready" screen: link, **Copy**, message (**Copy message**), **Share on WhatsApp**, **Open workspace**, **Done**. Link 30 din chalta hai.
6. **Clients** tab mein har client ki progress bar aur "You: ..." (tumhara kaam) / "Client: ..." (client ka kaam) dikhta hai. Row par click karke detail panel kholo.
7. Detail panel mein: link bhejo/renew/revoke, steps manually **Mark done** / **Reopen** / **Skip**, ad account access ka status (**Check now**), aur client ne jo diya wo sab dekho.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| Tabs **Clients** / **Templates** / **Access & terms** | Clients ki list / checklist templates / agency ke apne ids aur terms |
| **Add client** | Naya client dialog |
| Client row | Naam, contact, progress bar (done/total), badges **Complete**, **Link revoked**, **Link expired** |
| Panel: **Email link** (ya **Send reminder** jab kuch ho chuka) | Client ko email |
| Panel: **New link** | Naya link; purana kaam karna band |
| Panel: **Revoke link** | Link band |
| Panel: **Automatic email reminders** (switch) | Auto reminder (max 5, contact ka email chahiye) |
| Panel **Steps**: **Mark done**, **Reopen**, **Skip** (skip sirf optional step ko) | Step ki halat haath se badlo |
| Panel **Ad account access**: **Check now** | Platform access dobara check |
| Access status text | Not started / Request not sent / Request sent, waiting for the client / Access granted / Connected to this workspace / Declined / API request failed: client follows manual steps / Client says it's done: confirm |
| Panel **What the client gave** | Business, goals, colours/fonts, files, competitors, tracking status, terms ki manzoori |
| **Open workspace** | Client ke workspace ke Overview par |
| **Remove checklist** | Sirf checklist hatao (workspace aur client ka diya data rehta hai, link band) |
| **Templates** tab: **New template**, **Edit**, dustbin, **Use for new clients by default** | Steps + platforms ka saved set |
| **Access & terms**: **Meta Business ID**, **Meta login that sends partner requests**, **Google Ads manager account (MCC) ID**, **Google login with access to the MCC**, **Agency email for manual access**, **Remind clients every (days)**, **Terms (optional)**, **Or a link to your terms (https)**, **Save** | Agency ke apne ids. Login chun lo to access requests yahin se jati hain; "Not set (clients follow manual steps)" ho to client haath se steps follow karta hai |

**Dhyan rakhein:**
- Terms bharoge to har client ko terms accept karne ka step apne aap judta hai (naam + tick; time aur IP record hota hai).
- Template badalne se pehle shuru kiye hue clients ke steps nahi badalte.
- LinkedIn, Microsoft, TikTok, Snapchat, Pinterest, X, Reddit, Amazon, Quora ka access hamesha manual (client apne platform mein agency email ko user banata hai). Sirf Meta aur Google API se jate hain.

**Aam dikkatein:**
- "Link expired": **New link** dabao aur naya bhejo.
- **Email link** nahi dikh raha: contact email nahi bhari ya link revoked/expired hai.
- **Create client** disabled: koi bhi required step tick nahi.

---

## Client onboarding page (client ke liye): `/onboard/<token>`

**Kya hai:** Client ko jo link milta hai. Login nahi chahiye. Agency ke logo aur rang mein dikhta hai. Jo bhi bharo wo turant save hota hai; link se wapas aa sakte ho.

**Kahan milta hai:** Agency ka bheja link `/onboard/<token>` (agency ke portal domain par bhi chalta hai).

**Kaun use kar sakta hai:** Jiske paas link hai. Link 30 din chalta hai. Revoke ya expire ho to "This link isn't valid any more" dikhta hai.

**Kaise use karein (client ke liye):**
1. Link kholo. Upar "Welcome, <naam>" aur progress bar dikhta hai. Left mein steps ki list.
2. **Business details**: **Business name**, **Website**, **Industry**, **City**, **Country**, **Time zone**, **Currency**, **GSTIN (optional)**, **Legal name for invoices (optional)**, **Billing email (optional)**, **Billing address (optional)** → **Save and continue**.
3. **Goals**: **Monthly ad budget**, **Leads per month**, **Target cost per lead**, **Target ROAS (×)**, **Anything else? (optional)**.
4. **Brand kit**: **Upload** se Logo (3 tak), Product photos (30), Brand guidelines (3), Font files (6). **Add colour** (8 tak), **Fonts**, **Brand guidelines or notes**.
5. **Competitors**: **Name**, **Website**, **Notes** wali rows (20 tak), **Add another**. Skip karna ho to **We'd rather skip this**.
6. **Ad account access**: Meta ke liye **Ad account ID** aur **Facebook Page ID (optional)**, Google ke liye **Google Ads customer ID** → **Send access request**. Phir Meta/Google mein request accept karo (steps page par likhe hain). Doosre platforms ke liye steps follow karke **I've done this** tick karo. **Check access** se status dekho.
7. **Website tracking**: code copy karo (**Copy code**), website ke head mein ya Google Tag Manager mein lagao, phir **Check install**. Developer ne lagaya ho to **My developer added it; tell the agency**.
8. **Terms** (agar agency ne rakhe): **Your full name** + tick → **Accept terms**.
9. Sab ho jaye to "All done, thank you!". Badlav ke liye agency ko likho.

**Screen par kya hai:** upar ke steps mein har screen ke buttons aa gaye. Header mein agency ka logo/naam aur "Need help? <email>".

**Dhyan rakhein:** Files ki size/type limit hai (logo 5 MB, product photo 15 MB, guidelines 20 MB, font 5 MB). Terms accept karne ke baad badal nahi sakte.

**Aam dikkatein:** "Add your website in Business details first": tracking code tabhi aata hai jab website bhari ho. Meta request "Waiting for you to accept": Meta Business settings → Requests mein accept karo.

---

## Client updates aur feedback links

**Kya hai:** Client ko hafte/pakhwade/mahine ka chhota update (kya hua, kyun, aage kya) email aur WhatsApp par, asli numbers se likha hua. Saath mein mahine ke goals, milestone alerts, aur preview/test. Update ke saath feedback (0-10) ka link bhi (Client health se) jata hai.

**Kahan milta hai:** Settings → **Client updates**. URL: `/w/<workspace>/settings/client-updates`. Feedback survey ka link: `/feedback/<token>` (client ko email se milta hai).

**Kaun use kar sakta hai:**
- Page: campaigns:edit (OWNER, ADMIN, MANAGER).
- Plan: scheduled_reports wala (Growth, Agency, Free trial). Warna upgrade card dikhta hai, sirf **Monthly goals** card khula rehta hai.

**Kaise use karein:**
1. **Contacts** mein **Add a contact** se naam + email aur/ya WhatsApp (10 tak). Contact nahi ho to **Use the website weekly email list (N)** button bhi aa sakta hai.
2. **Channels**: **Email** aur/ya **WhatsApp**. Email par **Attach a PDF report (optional)** chun sakte ho. WhatsApp ke liye **Send from**, **Template name**, **Template language** bharo (page par "The template to create in WhatsApp Manager" mein template ka text diya hai).
3. **Schedule and language**: **Weekly** / **Every 2 weeks** / **Monthly**, din, **Time**, **Language** (**English**, **Hindi**, **Hinglish**).
4. **Before it goes out**: **Review first** (update tumhare review ke liye ruka rehta hai) ya **Send automatically**.
5. **Milestone alerts** mein jo chahiye tick karo: **Campaign went live**, **80% of the monthly budget spent**, **Goal reached**, **Big sale or lead spike**.
6. Upar **Send updates on a schedule** switch on karo → neeche **Save client updates**.
7. **Monthly goals** card mein **Leads**, **Cost per lead**, **ROAS**, **Revenue**, **Spend budget** bharo → **Save goals**. (Khali = wo goal nahi.)
8. **Preview and test**: **Preview** (dikhata hai), **Send a test to me**, **Write one now for review**.
9. Review mode mein jab update aaye to page ke top par **Waiting for your review** card aata hai: **Email subject** aur **Update** edit karo → **Send to client** ya **Discard**.
10. **History** mein har update/alert/test aur har message ka haal (Sent / Delivered / Read / Failed). Row par click karke text dekho.

**Screen par kya hai:**

| Button / tab / field | Kya karta hai |
|---|---|
| **Send updates on a schedule** | Schedule on/off. Neeche "Next one: ..." |
| **Contacts**: Name, Email, WhatsApp, **Remove contact N** | Kisko jayega |
| **Channels**: **Email**, **WhatsApp** | Kis raste se |
| **Link in every update** | Update mein jaane wala link (client portal > shared report > website share link). Kuch nahi ho to WhatsApp update nahi ja sakta |
| **How often** (Weekly / Every 2 weeks / Monthly), **Day** / **Day of the month**, **Time**, **Language** | Schedule. Weekly = pichle 7 din, 2 hafte = pichle 14 din, Monthly = pichla calendar mahina |
| **Review first** / **Send automatically** | Bhejne se pehle review ya seedha |
| **Milestone alerts** | Turant jaate hain (review nahi), har event ek baar, din mein 3 se zyada nahi, 2 ghante ke gap se, 9:00 se 21:00 ke beech |
| **Save client updates** | Settings save |
| **Waiting for your review** card: **Discard**, **Send to client** | Review mode ke update. Text mein aise numbers hon jo data mein nahi, to peela warning dikhta hai (rokta nahi) |
| **Monthly goals**: 5 fields, **Save goals** | Goals; progress client portal aur updates mein dikhta hai |
| **Preview and test**: **Write one now for review**, **Send a test to me**, **Preview**, **Test WhatsApp number (optional)** | Jaanch |
| **History** | Pichle sab updates |

**Dhyan rakhein:**
- Numbers app nikalta hai; AI sirf shabd likhta hai. AI koi number gadh de to pakda jata hai aur plain template text laga diya jata hai. AI use karne par AI tokens kharch hote hain; AI na ho to template text.
- Feedback survey ke liye: `/feedback/<token>` link email mein hota hai (0-10 ke ek-click links). Client ek number dabata hai to jawab save ho jata hai, phir comment likh sakta hai. Link 21 din tak chalta hai aur tab tak jawab badla ja sakta hai. Survey bhejna/schedule Client health page se hota hai.
- WhatsApp number Leads → Routing → **WhatsApp Business numbers** mein jodna padta hai.

**Aam dikkatein:**
- "No WhatsApp number is connected": upar wali jagah par number jodo.
- Update nahi gaya: History mein Failed/Partly sent row kholo, har contact ka error likha hota hai.
- Review card nahi aaya: **Review first** nahi chuna ya schedule on nahi; **Write one now for review** se bana ke dekho.

---

## Client portal (client jaisa dekhta hai)

**Kya hai:** Agency ke apne domain (jaise reports.agency.com) par client ka branded portal: results, approvals, requests, dashboards, changes, reviews aur invoices. Agency ka logo, rang, naam dikhta hai. Setup agency ki taraf se: Settings → **Client portal** (portal on, domain verify, workspace on + cards chunna, clients ko invite).

**Kahan milta hai:** Agency ke verified portal domain par `/` (andar se `/portal/...`). Main app ke address par ye pages kaam nahi karte (API "This client portal isn't available." deti hai).

**Kaun use kar sakta hai:**
- Wo log jo agency ke member hain aur kam se kam ek portal-on workspace dekh sakte hain (clients CLIENT role mein, sirf apne assigned workspaces). Agency ke log bhi sign in karke "preview" kar sakte hain par approve nahi kar sakte.
- Portal agency ke Agency plan ya Free trial par hi chalta hai; agency ka account lock ho to portal band ("This portal isn't available").

**Kaise use karein (client ke liye):**
1. Portal address kholo → **Sign in to <app name>**.
2. Password se: **Email** + **Password** → **Sign in**. Ya **Email me a sign-in link instead** → **Email** → **Email me a sign-in link**. Email mein button dabao; link ek baar chalta hai aur 15 minute mein expire. (Dono tareeke tabhi dikhte hain jab agency ne dono on rakhe hon.)
3. Galat email/password par "Incorrect email or password." Agar email client nahi hai tab bhi yehi jawab aata hai (portal batata nahi ki kaun client hai). Bahut koshish par "Too many attempts. Please wait a few minutes and try again."
4. Link se aane par kuch der "Signing you in…" dikhta hai, phir dashboard. Link kharab ho to "This link didn't work" + **Back to sign in**.
5. Upar menu: **Dashboard**, **Dashboards**, **Approvals**, **Requests**, **What we changed**, **Reviews**. Ek se zyada workspace ho to **Workspace** dropdown. **Sign out** se bahar.

### Portal: Dashboard (home)
- **Period** buttons **7d** / **30d** / **90d**.
- Agency ne jo cards on kiye wahi dikhte hain: **Ad spend**, **Leads** ("N good · M won"), **Cost per lead**, **Revenue from leads**, table **Lead ROI by campaign**, **Website** reports (tabs **Overview**, **Ads & leads**, **Returning**, **Forms**, **Problems & speed**), **Your leads**.
- **This month's goals** (agar agency ne goals dale), **Media plan · <mahina>** (agar agency ne share kiya), **Invoices** (agar bane hon).
- **Your leads**: har lead par **Good** / **Not good** aur **Add note** / **Edit note** (naam/contact chhupe rehte hain). Ye agency ko batata hai kaunse leads achhe the.
- **Invoices**: **Number**, **Date**, **Due**, **Amount**, **Balance**, **Status**, **PDF** download. **Pay by UPI** / **Bank transfer** details; mobile par **Open in your UPI app**.
- Kuch bhi share nahi hua ho to "Nothing to show yet".

### Portal: Dashboards
- Agency ne jo dashboards share kiye (menu mein **Dashboards** tabhi dikhta hai jab kam se kam ek ho). Card par click karo.
- Dashboard par: agency ki chuni date range, page tabs (agar kai pages), **Download PDF**, har widget ke CSV. Client apne filters nahi lagata.
- "This dashboard isn't available": agency ne share karna band kar diya.

### Portal: Approvals
- List: waiting wale pehle. Har row: title, kind, version, kab, "by <date>", **Overdue** badge, status (**Needs your approval**, **Changes requested**, **Approved**).
- Row kholo: item dikhta hai (images/video, ad copy, draft ads jaisa dikhega, landing page frame, budget table, media plan table), **What changed** (naye version mein kya badla), **Version N** buttons (purane versions).
- Right side **Your answer**: **Your comment** likho →
  - **Approve version N**: approve.
  - **Request changes**: pehle comment likhna zaroori, phir ye button chalta hai.
  - **Just comment**: sirf comment, faisla nahi.
  - Image par **Pin on image** → image par click karo to numbered pin lagta hai (**Move pin**, **Remove pin**). Pin comment ke saath jata hai.
- **Conversation** mein agency ke jawab; har comment par **Reply**.
- Purana version kholo to "You're looking at an older version. Answer on the latest one."
- Approve karte hi "Approved. Your agency has been told." Request changes par "Sent. Your agency will make the changes and send a new version."
- Agar agency ke kisi member ne preview kiya to "You're previewing the portal. Only the client can approve."
- "This approval isn't available": withdraw ho gaya ya kisi aur account ka hai.

### Portal: Requests
- **New request** → **What do you need?** (title), **Details**, **Priority** (Low/Normal/High/Urgent), **Needed by (optional)**, **Attach files** (images, PDF, TXT, CSV; 5 files tak, har ek 10 MB tak) → **Send request** (ya **Cancel**). "Request sent. Your agency has been told." Agency ke board par task ban jata hai.
- List mein har request par status: **Received**, **In progress**, **Waiting on you**, **Done**. Row kholo to details, files aur baat-cheet; **Reply to your agency…** → **Reply**.
- Agency ne jo tasks "client can see" kiye wo bhi yahin ("From your agency").
- Neeche **Email me** switch: approval chahiye ya request par jawab/done ho to email chahiye ya nahi.

### Portal: What we changed
- Agency ne campaigns mein kya badla (budget, pause, launch, naye ads) aur kyun ("Why: ..."), din ke hisaab se, naya pehle. Badge **Automatic** agar app ke rule ne kiya. Khali: "No changes yet".

### Portal: Reviews
- **Feedback** card (agar tumhare liye survey khula hai): 0-10 ka number chuno (number dabate hi save), phir optional comment → **Send comment**. Jawab survey band hone ki date tak badal sakte ho.
- Neeche review decks: har deck par **PDF** aur **PowerPoint** download. Khali: "No review decks yet".

### Portal: Feedback link `/feedback/<token>` (bina login)
- Email mein 0-10 ke links hote hain. Link kholte hi us number ka jawab save ho jata hai, phir "Thank you! Your answer is saved. You can change it until <date>." Comment ka sawal score ke hisaab se badalta hai (0-6: "Sorry to hear that. What should we do better?", 7-8: "What would make it a 10?", 9-10: "Great to hear! What do you like most?").
- Link kharab/expire: "This survey link isn't valid any more".

**Dhyan rakhein:**
- Client ko wahi workspaces dikhte hain jin par wo assigned hai aur jo portal mein on hain.
- Agency ke member ko "Send sign-in link" Settings → Client portal → **Who can sign in** se bhi jata hai (portal verified domain par aur magic link on ho tab).
- Portal ka brand: agency ka logo, **App name**, support email/link; "Powered by Ashniva Ads" Agency plan par chhupaya ja sakta hai.

**Aam dikkatein:**
- "This portal isn't available": portal off hai, domain verify nahi hua, plan Agency/Trial nahi, ya account lock hai. Agency ko Settings → Client portal dekhna hai.
- Email mein link nahi aaya: wo email kisi portal-workspace ka member nahi hai (jawab hamesha same aata hai, ye jaan-boojh kar hai). Agency se **Who can sign in** mein check karwao.
- Sign-in link "didn't work": ek baar hi chalta hai aur 15 minute; dobara maango.
- Dashboard par kuch nahi: agency ne koi card on nahi kiya (Settings → Client portal → **What each client sees**).

---

## Sirf platform owner ke liye: Platform admin (`/admin`)

> Ye page sirf Ashniva ke platform owner (super admin) ke liye hai, agency ya client ke liye nahi. Sidebar mein **Platform** group ke neeche **Platform admin** tabhi dikhta hai jab login ek super admin ho. Baaki log `/admin` kholein to seedha `/app` par bhej diye jate hain; API par "403" aata hai.

**Kya hai:** Poore platform ka control: customers (organizations), unke plan, AI tokens, integrations ke keys, aur prices.

**Kahan milta hai:** Sidebar → Platform → **Platform admin**, ya seedha `/admin`. Upar **Back to app** se wapas. Teen tabs: **Overview**, **API keys & integrations**, **Plans & pricing**. (URL: `/admin`, `/admin?tab=keys`, `/admin?tab=pricing`; keys tab mein `&group=<id>` se seedha ek card khulta hai.)

**Kaun use kar sakta hai:** Sirf super admin.

### Tab 1: Overview

**Kaise use karein:**
1. **Important links** card: Platform admin, Sign in, Public sign-up page ke address, aur har platform ka **<platform> redirect** URL aur **Razorpay webhook**. Har ek ke saath **Copy** button; wo URL platform ke developer console mein paste karne ke liye hain.
2. Tiles: **Monthly recurring revenue**, **Organizations** (+N in 30 days), **Users**, **Live connections** (N need attention / All healthy), **Syncs (24h)** (N failed), **AI tokens used (this month)**, **AI token sales (this month)**, **Plans** (har plan mein kitne).
3. **Organizations** table. Search box (**Search name, slug or owner email…**). Columns: **Organization**, **Owner**, **Plan** (badges: plan ka naam ya **No plan**, status **Trialing / Active / Past due / Cancelled / Expired**, **Locked**), **Workspaces**, **Ad accounts**, **Members**, **AI tokens** (0 ya kam ho to laal), **Created**.
4. Naya customer banana: **Create account** → **Full name**, **Organization**, **Email** → **Paid** ya **Free** → **Create**.
   - **Free**: poora access abhi, koi invoice nahi (complimentary). Plan baad mein list se badal sakte ho.
   - **Paid**: sign in kar sakte hain par workspace read-only rehta hai jab tak wo plan na chuns.
   - Dono mein email jata hai "set password" link ka (24 ghante valid; baad mein **Forgot password**). Ye email pehle se maujood ho to "An account with this email already exists."
5. Row ke end ka ⋯ menu (**Manage <org>**):
   - **Set plan**: **Starter**, **Growth**, **Agency** (jo plan abhi hai wo disabled). Chunte hi lag jata hai, status Active ho jata hai.
   - **Give AI tokens…**: dialog **Give AI tokens** → **Tokens** (negative likho to tokens hata do), quick buttons **+100K**, **+500K**, **+1M**, **+5M**, **Note (optional)** (org ki token history mein dikhta hai) → **Save**. Org ke paas jitne tokens hain usse zyada hata nahi sakte.
   - **Extend trial 14 days**: sirf Trial ya Expired org par dikhta hai. Plan Trial aur status Trialing kar deta hai, 14 din badha deta hai.
   - **Mark expired**: org ka access turant band (peela warning toast "Subscription expired"). Pehle se Expired ho to ye option nahi dikhta. Isme confirm nahi puchta.
6. **Recent sync failures**: pichhle 50 failed syncs, sab organizations ke. Har row: org naam · platform · login, laal error text, kab. Khali ho to "No sync failures. Everything is healthy."

**Dhyan rakhein:**
- Jo org Razorpay se paise de rahi hai (active subscription), uska plan/status haath se nahi badal sakte: "<org> pays through Razorpay. Cancel their subscription before changing the plan or status by hand."
- Haath se plan lagane par us org ka Razorpay subscription jod hata diya jata hai taaki baad ke webhook tumhara chuna hua plan na palat de.
- Table mein sirf latest 100 orgs aate hain; baaki ke liye search use karo.
- Trial wala org jiska end date nahi, wo "No plan" dikhta hai (kabhi plan liya hi nahi).
- Sync failures list mein wo platforms nahi dikhte jo is release mein chhupe hain.

**Aam dikkatein:**
- **Create** disabled: naam/organization 2 akshar se kam ya email mein @ nahi.
- Customer ko email nahi mila: spam dekho; 24 ghante baad link expire, use Forgot password batao. Email settings "AI, payments and email" ke **Email (SMTP or Resend)** card mein check karo.
- Org "Locked" dikha raha hai par status Expired nahi: trial/paid period khatam; **Set plan** ya **Extend trial 14 days** use karo.

### Tab 2: API keys & integrations

**Kya hai:** Har integration ke keys ek jagah. Customer sirf **Connect** dabata hai; keys unko kabhi nahi dikhti. Yahan saved keys server ki .env file par bhaari rehti hain.

**Kaise use karein:**
1. Upar teen ka "How it works": keys ek baar daalo; customers **Connect** dabate hain; data apne aap sync hota hai.
2. Do sections: **Ad platforms** (Meta, Google Ads, TikTok, LinkedIn, Microsoft, Snapchat, Pinterest, Amazon, X, Apple, Spotify, Criteo, Taboola, Outbrain, The Trade Desk, Yahoo DSP, Shopify, Reddit, Quora) aur **AI, payments and email** (**AI provider**, **Razorpay payments**, **Email (SMTP or Resend)**, **Slack (Add to Slack button)**). Jo platform release mein chhupe hain wo yahan nahi dikhte.
3. Har card par badge **Set up** (hara), **Incomplete** (peela) ya **Not set up**, aur button **Set up** / **Edit keys**. Neeche "From the server's .env file" ya "Updated <kab>".
4. Card kholo: **How to get these keys** (steps) aur **Open <console>** button platform ka developer console kholta hai.
5. Jahan zaroori ho wahan **Redirect URL** ya **Webhook URL** ka box (**Copy**) aata hai. Isko platform ki app settings mein bilkul waisa hi paste karna hai.
6. Fields bharo. Secret wale fields password ki tarah chhupe hote hain; save ke baad "Saved (....). Leave empty to keep it." dikhta hai, yaani khali chhodo to purana rehta hai.
7. **Save & test** (jahan test ho sakta hai) keys save karke jaanch karta hai aur hari/laal result line dikhata hai. **Save** sirf save karta hai ("<card> saved. It's live for every organization now."). **Cancel** band.
8. Jo saved keys hataani hon: **Remove saved keys** (dikhta hai jab console mein saved keys hon). Phir server ki .env ki values dobara lagu hoti hain, agar hon.
9. **AI provider** card: **Provider** (**Google Gemini**, **OpenAI**, **Anthropic Claude**, **OpenAI-compatible (OpenRouter, Groq…)**), **API key**, **Model (optional)**, **Base URL** (sirf OpenAI-compatible par), **Image model (optional)**. Image model khali ho to AI images band rehte hain (log prompt copy karke apni image upload karte hain); chalu ho to har image 10,000 AI tokens leti hai. Ye ek key poore platform ke liye hai; har organization AI tokens se uska kharcha deti hai.

**Dhyan rakhein:**
- Secrets encrypt hokar save hote hain aur dobara poore dikhaye nahi jate. Console mein saved value server ki .env se upar chalti hai.
- Kisi platform ka App ID badalte ho to naya secret bhi daalna padta hai, warna "Paste the new secret too" error aata hai (purana secret naye app ke saath sign-in nahi karega).
- Server localhost par chal raha ho to warning aata hai: redirect URL sirf usi computer par chalega; public domain (WEB_URL) set karo.
- Jin platforms ka **Save & test** nahi hai wo sirf asli account connect karke jaanche ja sakte hain: save ke baad kisi workspace ke Integrations mein **Connect** karo.

**Aam dikkatein:**
- Customer ko "redirect error" aata hai: Redirect URL platform ki settings mein exact paste nahi hua.
- **Save & test** disabled: koi zaroori field khali hai.
- Payment ke baad plan activate nahi hua: Razorpay card ka **Webhook URL** Razorpay dashboard mein sahi daala hai ya nahi dekho.

### Tab 3: Plans & pricing

**Kya hai:** Plans ke daam, limits, features, trial aur AI token packs ki list. Ye pricing page, har org ke Plan & billing aur AI tokens page par dikhta hai, aur server enforce karta hai.

**Kaise use karein:**
1. **General** card: **Free trial length** (din), **GST added at checkout** (%), **Free AI tokens** (naye org ko ek baar), **Minimum balance to use AI**.
2. **Plans** cards (trial, Starter, Growth, Agency): **Name**, **Price per month**, **Who it's for**, limits (**Workspaces**, **Ad accounts**, **Members**, har ek ke saath **Unlimited** checkbox), **Features** checkboxes (Campaign builder, Scheduled reports, Automation rules, AI assistant, White-label branding, Public API, Conversions API, Custom dashboards), **Bullet points on the pricing card** (ek line ek bullet, 12 tak), aur **Most popular** switch (ek hi plan par).
3. **AI token packs**: **Name**, **Tokens**, **Price**, **Popular**, dustbin (kam se kam 1 pack rehna chahiye), **Add pack** (8 tak).
4. Neeche chipka bar: "You have unsaved changes." / "All changes saved." / pehli galti. **Discard**, **Save prices**, aur **Reset to defaults** (jab custom prices ho). Reset par confirm aata hai: "Reset every price to the defaults?"

**Dhyan rakhein:**
- Naye daam naye purchases par lagte hain. Jo org pehle se subscribed hain wo apna purana daam dete rehte hain jab tak plan na badlein.
- Prices GST se pehle dikhte hain; hint mein GST ke saath wali value hoti hai.

**Aam dikkatein:**
- **Save prices** disabled: koi value galat hai (bar mein pehli galti likhi aati hai) ya kuch badla nahi.

---



---

# Dhyan dene wali baatein (open doubts)

Guide likhte waqt code me jo cheezein ajeeb, adhoori ya galat lagi. Inme se kuch bug ho sakte hain; kuch sirf naming ki dikkat hain.


### Bhaag 1: Shuruaat, roles, Settings, Overview, Ask AI aur Agent
Neeche wo cheezein jo code padhte waqt galat/adhoori/uljhan wali lagi, owner ko dekhni chahiye:

1. `apps/web/components/agent/launch-panel.tsx:104`: Safety check ki line "A payment method must be set on the platform" hamesha `ok: false` (peeli warning) hai, chahe payment method laga ho. Hardcoded lagta hai; user ko hamesha warning dikhegi.
2. `apps/web/components/agent/agent-workspace.tsx:203`: View-only user ko raw permission naam dikhta hai: `You need the "campaigns:edit" permission...`. Plain Hinglish/English mein likhna behtar hoga.
3. `apps/web/components/app/command-menu.tsx:107`: **Team members** search item har role ko dikhta hai, par Team tab Client ko nahi dikhta (`settings/layout.tsx` `show: !client`) aur API `/members` Client ko forbidden deti hai (`orgs.routes.ts:145`). Client yeh item dabaye to error aayega.
4. `apps/web/components/copilot/copilot-panel.tsx:158`: "N questions left today" likha hai par limit **pichhle 24 ghante** ki rolling hai (`copilot.ts` `copilotQuestionsToday`), aur saare workspaces ke sawaal milke gine jaate hain. "Today" thoda bhrmak hai.
5. `apps/web/app/w/[workspaceId]/settings/alerts/page.tsx:~213`: **Remove** (alert channel) aur `settings/api-keys/page.tsx` ka **Revoke** bina confirm ke turant hota hai. Revoke ki hui API key wapas nahi aati.
6. `apps/web/components/billing/invoices.tsx:288, 415` aur `client-setup.tsx` (fee remove): delete/void ke liye browser ke `confirm()`/`prompt()` use hote hain, baaki app ki tarah design wala dialog nahi.
7. `packages/shared/src/plans.ts` (TRIAL "Explore every feature for 14 days"): Naye sign up ko trial nahi milta, woh "No plan / Locked" mein shuru hote hain (`auth.routes.ts` register `"unpaid"`), jabki sidebar ka **Free trial** card aur Plan page ka trial text trial wale orgs ke liye hi hai. Sign up page ka "Choose a plan after you sign up" sahi hai, par plan page ka "Free trial" shabd naye users ko confuse kar sakta hai.
8. `apps/web/app/w/[workspaceId]/settings/layout.tsx`: **Branding**, **Client portal**, **Developer API** tabs Admin/Owner ko plan ke bina bhi dikhte hain (phir upgrade card aata hai). By design hoga, par Starter/Growth users ko "tab hai par kaam nahi karta" lag sakta hai.
9. `packages/core/src/copilot.ts:167`: AI band hone par jawab kehta hai "write its answer in Settings → AI tokens". Yeh tab sirf `campaigns:edit` wala edit kar sakta hai; Analyst ko bhi yahi message milta hai par woh edit nahi kar sakta.
10. `apps/web/app/w/[workspaceId]/activity/page.tsx`: Log organization-wide hai par page workspace ke andar khulta hai aur breadcrumb workspace dikhata hai. Description "Every change made in your organization" sahi hai, bas workspace filter UI mein nahi hai (API `workspaceId` support karti hai, `orgs.routes.ts:425`).
11. `apps/api/src/modules/campaign-agent.routes.ts:60-69`: `/agent/settings` GET/PUT route hai (workspaces:manage), par `apps/web` mein iska koi screen nahi mila (grep mein usage nahi). Agar agent ki settings user ko badalni hain to UI missing hai.
12. `apps/web/components/agent/agent-chat.tsx` (Mic button): Disabled mic button ka tooltip "Phase 2" user ko dikhta hai; internal wording hai.
13. Agent UI ke kai labels Hinglish mein hain (**Theek hai, banao**, **Budget badlo**, **Rehne do**, **Naya run**, **Purane runs**, **Live dekho**) jabki baaki app English hai. Guide mein jaisa hai waisa likha hai; agar sab English chahiye to UI badalna padega.


### Bhaag 2: Ads: Integrations, Campaigns, Creatives, Automations, Spend, Conversions
1. `apps/web/components/integrations/data-exports.tsx:172` — success toast me "wait for 6:00" likha hai, par asli time workspace ka `hour` hai (same file me `Daily at HH:00` dynamic hai); toast hard-coded 6:00 dikhata hai.
2. `apps/web/components/integrations/crm-sync.tsx:72` aur `apps/web/components/creatives/fatigued-ads.tsx:328` — seedha `navigator.clipboard` use hota hai; baaki jagah `copyText()` fallback hai (http par copy fail ho sakta hai).
3. `apps/web/components/optimization/budget-optimizer.tsx` (New optimizer) — UI me plan (Automation rules) ka koi gate / upgrade card nahi; Starter plan par API (`budget-optimizer.routes.ts:61`) error deti hai. Rules page (`automations/page.tsx`) par bhi plan gate nahi dikhta, sirf save par error.
4. `apps/web/components/automations/rule-editor.tsx:402-406` — **Check every** dropdown ke options "Hour" / "Day" hain (sentence "Check every Hour" ajeeb padhta hai; shayad "hour / day" ya "Hourly / Daily").
5. `apps/web/components/conversions/panel.tsx:237` aur `conversions/page.tsx` — page title "Conversions" aur description sirf Meta batate hain, jabki isi page par Google card, Predicted lead value aur Audiences bhi hain.
6. `apps/web/components/conversions/wizard.tsx` (Test step) — test ke liye Save chalta hai ("The setup is saved on leaving Privacy"), isliye test ke bina bhi setup save ho jata hai; user ko yeh clear nahi likha hota.
7. `apps/web/app/w/[workspaceId]/automations/page.tsx` — Budget optimizer card `data:view` par dikhta hai, par New optimizer sirf `campaigns:edit`; Analyst ko card dikhta hai par kuch banane ko nahi.
8. Sidebar label aur page title kuch jagah alag hain: sidebar **Spend & billing** (page title bhi same), **What we changed** (sidebar) vs "Change log" (code comment); testers ko dono naam bata dena.
9. `apps/web/app/w/[workspaceId]/formats/page.tsx` — "Not connected" platform card par bhi click chalta hai aur builder "Connect ... first" notice dikhata hai; gallery me ye disabled ya alag state nahi hai (design hai ya nahi, owner confirm kare).
10. "Carelix": app me Carelix naam ka koi alag connector / button nahi mila (sirf `test/integration/any-crm.int.test.ts:154` me generic "Read a CRM's API" se Carelix feed ka test hai). Agar Carelix ko khaas card chahiye to wo missing hai; abhi usse **Read a CRM's API** se hi jodte hain.
11. Creative insights me competitors ka "Check now" sirf EU countries ke ads padhta hai (toast: "No competitor has an EU country to check"); India ke competitors ke liye sirf Ad Library links — user ko pehle se clear nahi.
12. Plan features (Growth / Agency etc.) `packages/shared/src/plans.ts` ke defaults hain; Platform admin → Plans & pricing se runtime par badal sakte hain, isliye guide me likhi plan list live app se alag ho sakti hai.


### Bhaag 3: Leads, Site analytics, Landing pages, Reports, Dashboards
- `apps/web/components/leads/call-tracking.tsx:545` kehta hai "Site analytics → <site> → Calls", par Site analytics me "Calls" naam ka koi tab nahi. Call numbers wala card **Install & goals** me hai (`components/site/site-views.tsx:282`), aur report **Ads & leads** me (`app/w/[workspaceId]/site/page.tsx:93`). Text theek karna chahiye.
- Call-tracking wali Leads → Calls page aur Site analytics ke "Call tracking" (Install & goals) card dono alag cheezein hain (alag providers/numbers). Dono me "Tracking number" naam hai; naye user ko confuse kar sakta hai.
- CRM lead me **Value** ka input UI se hata diya hai (`app/w/[workspaceId]/leads/page.tsx:729`), par API abhi bhi CRM lead ki value PATCH se le leta hai (`apps/api/src/modules/leads.routes.ts:402`). Sirf UI-level rule hai.
- WhatsApp inbox ka **Lead** button hamesha `platform=META` ke saath link banata hai (`app/w/[workspaceId]/leads/whatsapp/page.tsx:174`), chahe lead kisi aur platform ya CRM ka ho.
- Lead sheet me **WhatsApp → Open chat** har us lead par dikhta hai jiska phone ho (`components/leads/lead-automation.tsx:147`), WhatsApp connected ho ya nahi.
- Landing page editor me **Delete page** ka button nahi hai, jabki API `DELETE /landing/pages/:pageId` maujood hai (`apps/api/src/modules/landing-pages.routes.ts:212`).
- Reports me **Schedule** aur **Send now** Starter plan par bhi dikhte hain (`components/reports/report-editor.tsx:192`), par save par plan error aata hai (`apps/api/src/modules/reports.routes.ts:149`). Button pehle se lock/UpgradeHint hona chahiye.
- Report editor ka **Why did this change?** hamesha `metric: "cpl"` se khulta hai (`report-editor.tsx:332`), chahe report me CPL metric na ho.
- Site analytics ka tab "Experiments" hai, jabki andar title "A/B tests" hai (`site/page.tsx:38`, `experiments-views.tsx:50`). Landing editor me tab "A/B test" hai. Naam ek jaise rakhna better.
- Site ke **Share with your client** links aur **Remove site** sirf `integrations:manage` ko dikhte hain (`site-views.tsx:284-285`, API `site-analytics.routes.ts:684`). MANAGER ko ye nahi milta, jabki baaki lead/dashboard share MANAGER karta hai.
- Site analytics page ka "Install" tab asal me **Install & goals** hai (`site/page.tsx:39`), par kuch khali-state texts bas "Install tab" kehte hain (`site-views.tsx:73`, `behaviour-views.tsx:41`, `insight-views.tsx:38`).
- Dashboards list ke row menu me **Archive** hai par Share dialog/Archive wapas lene ka koi UI nahi dikha (archived dashboards restore kaise honge, code me nahi mila).
- Leads gallery me "Lead sync" heading ke neeche **CRM & website** card bhi aata hai, jo sync nahi, push ke leads hain (`leads/page.tsx:164-211`). Heading thoda bhramak hai.
- `Leads → Calls` page ka tab state `?tab=setup` sirf pehli baar padhta hai (`leads/calls/page.tsx:29`); tab badalne par URL update nahi hota.


### Bhaag 4: Client work, Client portal aur Platform admin
1. `apps/web/app/admin/page.tsx:480-494`: **Mark expired** par koi confirmation dialog nahi hai, ek click mein customer ka access band. Galti se dab sakta hai.
2. `apps/web/app/admin/page.tsx:463-479`: **Extend trial 14 days** ka 14 hardcoded hai aur plan menu mein **Trial** ka option nahi. Trial dobara lagane ka rasta sirf yahi hai.
3. `apps/api/src/modules/admin.routes.ts:57-76` (`take: 100`) aur `:186-205` (`take: 50`): organizations aur sync failures ki list capped hai, UI mein "showing first 100/50" jaisa kuch nahi likha.
4. `apps/web/app/admin/page.tsx:519`: sync failures client side par `isPlatformShown` se filter hote hain, isliye list 50 se kam dikh sakti hai jabki "Syncs (24h) ... failed" tile mein zyada ginti ho sakti hai.
5. `apps/web/app/w/[workspaceId]/approvals/page.tsx:250`: **Withdraw** par confirmation nahi.
6. `apps/web/app/w/[workspaceId]/decks/page.tsx:153-157`: deck delete par confirmation nahi (Playbooks/Media plan mein browser confirm hai). Ek jaisa behaviour nahi.
7. `apps/web/app/w/[workspaceId]/health/page.tsx:20` aur `components/client-health/client-health-detail.tsx`: tab ka code naam "This client" hai par screen par workspace ka naam dikhta hai; docs/FEATURES wale purane naam se confuse na ho.
8. `apps/web/app/w/[workspaceId]/media-plan/page.tsx:539`: Media plan **Send** dialog mein title aur due date nahi maangta, jabki API (`media-plan.routes.ts:189`) dono leta hai. Title hamesha "Media plan for <month>" ban jata hai aur koi reminder date nahi lagti.
9. `apps/web/app/w/[workspaceId]/time/page.tsx:15`: Time log `campaigns:edit` maangta hai, par Tasks/Workload `tasks:manage` (ANALYST ko milta hai). ANALYST ko tasks dikhte hain par apna time log nahi kar sakta. Jaan-boojh kar hai ya chook, owner decide kare.
10. `apps/web/app/w/[workspaceId]/playbooks/page.tsx:45` aur `onboarding/page.tsx:12`: ye dono org-wide features hain par workspace ke URL (`/w/<workspace>/...`) ke andar khulte hain; Onboarding sidebar mein **Manage** group mein hai jabki Playbooks **Client work** mein, jo thoda ulajhata hai.
11. `apps/web/app/portal/magic/page.tsx:27`: `window.history.replaceState(null, "", "/magic")` portal ke domain ke root par hi sahi baithta hai. Agar kabhi `/portal/magic` seedha main app host par khule to URL galat ho jata hai (par us host par API portal ko 404 deti hi hai).
12. `apps/web/components/portal/portal-nav.tsx:48-55`: portal menu mein **Reviews** hamesha dikhta hai chahe koi deck/survey na ho, aur **Dashboards** tabhi jab share ho. Behaviour alag-alag hai.
13. `apps/web/app/w/[workspaceId]/tasks/page.tsx:437`: Delete button ki shart `!t.requestedBy || can("approvals:override")` hai, par API ka error text ("Only owners and admins...") se alag permission check hai; role badle to UI aur API mein farak aa sakta hai.
