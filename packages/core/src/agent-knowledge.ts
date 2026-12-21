/**
 * The agent's knowledge of the app: how-tos, what things mean and why something isn't working, so Ask AI answers
 * them for free. Every screen name, button and step here was checked against apps/web; keep them in step when the
 * screens change. `needs` is the permission the API asks for that action. Nothing here may name a customer,
 * a server, a secret or platform-admin internals: every customer reads these.
 */
import type { HelpArticle } from "./agent-help";

export const KNOWLEDGE: HelpArticle[] = [
  // ───────── Getting around ─────────
  {
    ask: ["Where are the settings?", "settings kaha milegi", "settings kaise khole", "setting kahan hai", "settings page kaha", "settings open kaise kare"],
    en: "Settings is at the bottom of the left sidebar. Your own profile also opens from your name at the bottom left → Profile.",
    hi: "Settings left sidebar me sabse neeche hai. Apna profile neeche-left apne naam par click karke → Profile se bhi khulta hai.",
  },
  {
    ask: ["How do I switch workspace?", "workspace kaise switch kare", "dusre workspace me kaise jaye", "client switch kaise kare", "workspace switch", "doosra client kaise khole", "brand change kaise kare"],
    en: "Click the workspace name at the top of the sidebar and pick another workspace from the list. You only see workspaces you have access to.",
    hi: "Sidebar me sabse upar workspace ke naam par click karo aur list se doosra workspace chuno. Sirf wahi workspaces dikhte hain jinka access aapke paas hai.",
  },
  {
    ask: ["How do I search the app?", "search kaise kare", "page kaise dhunde", "campaign search karna", "ctrl k kya hai", "cmd k shortcut", "quick search"],
    en: "Press Ctrl+K (Cmd+K on Mac), or use the search at the top, to jump to pages, campaigns and workspaces.",
    hi: "Ctrl+K (Mac par Cmd+K) dabao ya upar wala search use karo; isse pages, campaigns aur workspaces par seedhe ja sakte ho.",
  },
  {
    ask: ["How do I turn on dark mode?", "dark mode kaise kare", "dark theme kaise lagaye", "theme kaise badle", "light mode kaise kare", "black theme"],
    en: "Click your name at the bottom left → Appearance → Light, Dark or System. The choice is saved in this browser only.",
    hi: "Neeche-left apne naam par click karo → Appearance → Light, Dark ya System. Ye choice sirf isi browser me save hoti hai.",
  },
  {
    ask: ["How do I log out?", "logout kaise kare", "sign out kaise kare", "log out kaha hai", "bahar kaise nikle", "signout"],
    en: "Click your name at the bottom left and choose Sign out.",
    hi: "Neeche-left apne naam par click karo aur Sign out chuno.",
  },
  {
    ask: ["How do I change the date range?", "date range kaise badle", "date kaise change kare", "last 30 days kaise dekhe", "custom date kaise chune", "tarikh kaise badle", "date filter"],
    en: "Use the date picker at the top right of the page: Today, last 7, 14, 30 or 90 days, month to date, last month, or a custom range. Most pages remember your choice.",
    hi: "Page ke upar-right date picker use karo: Today, 7, 14, 30 ya 90 din, month to date, last month, ya custom dates. Zyada tar pages aapki choice yaad rakhte hain.",
  },
  {
    ask: ["Where is the notification bell?", "bell icon kya hai", "notification kaha dikhte", "alerts bell", "notification list kaha hai", "ghanti wala icon"],
    en: "The bell at the top right lists your notifications. The Alerts page in the sidebar shows everything alerted for this workspace.",
    hi: "Upar-right ghanti (bell) me aapke notifications hain. Sidebar ke Alerts page par is workspace ke saare alerts dikhte hain.",
  },
  {
    ask: ["Can I install the app on my phone?", "app phone me install kaise kare", "mobile app hai kya", "android app", "iphone app", "home screen par app kaise lagaye"],
    en: "Open the app in your phone's browser and add it to the Home Screen (on iPhone: Share → Add to Home Screen). Then turn on push under Settings → Notifications.",
    hi: "Phone ke browser me app kholo aur Home Screen par add karo (iPhone par Share → Add to Home Screen). Phir Settings → Notifications me push on karo.",
  },
  {
    ask: ["What is a workspace?", "workspace matlab", "workspace kis liye hai", "workspace aur organization me farak", "organization kya hai", "org kya hai"],
    en: "Your organization is your company or agency. Inside it, each workspace is one brand or client, with its own ad accounts, leads, reports and access list.",
    hi: "Organization aapki company ya agency hai. Uske andar har workspace ek brand ya client hai, jiske apne ad accounts, leads, reports aur access list hote hain.",
  },
  {
    ask: ["What can each role do?", "roles ka farak", "owner admin manager me farak", "analyst kya kar sakta", "client role kya hai", "manager role kya kar sakta", "role permissions"],
    en: "Owner: everything incl. plan and deleting the organization. Admin: team, integrations, workspaces, campaigns. Manager: campaigns and leads in assigned workspaces. Analyst: views data and builds reports, can't change campaigns. Client: read-only.",
    hi: "Owner: sab kuch, plan aur organization delete bhi. Admin: team, integrations, workspaces, campaigns. Manager: assigned workspaces me campaigns aur leads. Analyst: data dekhna aur reports, campaign nahi badal sakta. Client: sirf dekhna.",
  },
  {
    ask: ["Why can't I see some pages?", "kuch page nahi dikh rahe", "sidebar me option nahi hai", "menu missing hai", "page dikh nahi raha", "button nahi dikh raha", "access nahi hai"],
    en: "Pages and buttons follow your role, and Managers, Analysts and Clients only see workspaces they're assigned to. Ask an owner or admin to change your role or workspace access in Settings → Team.",
    hi: "Pages aur buttons aapke role ke hisaab se dikhte hain, aur Manager, Analyst, Client sirf assigned workspaces dekhte hain. Owner ya Admin se Settings → Team me role ya workspace access badalwao.",
  },

  // ───────── Account and team ─────────
  {
    ask: ["How do I sign up?", "account kaise banaye", "signup kaise kare", "register kaise kare", "naya account", "sign up karna hai"],
    en: "Open the sign-up page, enter your name, company, work email and a password. Your organization and first workspace are created, and a verification email is sent.",
    hi: "Sign up page kholo, naam, company, work email aur password daalo. Aapki organization aur pehla workspace ban jaata hai, aur verify karne ka email aata hai.",
  },
  {
    ask: ["How do I verify my email?", "email verify kaise kare", "verification mail nahi aaya", "verify link dobara bhejo", "resend verification", "email verify nahi hua"],
    en: "Open the link in the verification email. If it didn't arrive, press Resend link in the banner at the top of the app. You need a verified email to invite teammates.",
    hi: "Verification email ka link kholo. Mail nahi aaya to app ke upar wale banner me Resend link dabao. Teammates invite karne ke liye email verified hona zaroori hai.",
  },
  {
    ask: ["How do I change my password?", "password kaise badle", "password change karna hai", "naya password kaise set kare", "password update"],
    en: "Go to Settings → Your profile → Password, enter the current and new password. You'll be signed out on your other devices.",
    hi: "Settings → Your profile → Password me purana aur naya password daalo. Baaki devices se aap sign out ho jaoge.",
  },
  {
    ask: ["How do I change my name?", "apna naam kaise badle", "profile name change", "profile kaise edit kare", "naam galat hai", "profile update"],
    en: "Go to Settings → Your profile, change Full name and save.",
    hi: "Settings → Your profile me Full name badlo aur save karo.",
  },
  {
    ask: ["Can I change my login email?", "email kaise badle", "login email change", "email id change karni hai", "dusra email lagana hai"],
    en: "The email on your profile can't be changed in the app. Ask an owner or admin to invite your new email instead.",
    hi: "Profile ka email app me nahi badalta. Owner ya Admin se naye email ko invite karwa lo.",
  },
  {
    needs: "members:manage",
    ask: ["How do I change someone's role?", "member ka role kaise badle", "role change kaise kare", "kisi ko admin kaise banaye", "manager banana hai", "role badalna hai"],
    en: "Go to Settings → Team, open the member's Role menu and pick the new role. Nobody can change the owner, and only the owner can change admins.",
    hi: "Settings → Team me member ka Role menu kholo aur naya role chuno. Owner ko koi nahi badal sakta, aur Admin ko sirf Owner badal sakta hai.",
  },
  {
    needs: "members:manage",
    ask: ["How do I remove a team member?", "member kaise hataye", "team se kisi ko nikalna", "user delete kaise kare", "member remove", "kisi ka access hatana"],
    en: "Go to Settings → Team, open the member's menu and choose Remove from organization.",
    hi: "Settings → Team me member ka menu kholo aur Remove from organization chuno.",
  },
  {
    needs: "members:manage",
    ask: ["How do I give access to only one workspace?", "member ko ek workspace ka access", "workspace access kaise de", "client ko sirf uska workspace", "workspace access badalna"],
    en: "In Settings → Team, open the member's menu → Workspace access… and tick the workspaces. Owners and admins always see every workspace.",
    hi: "Settings → Team me member ka menu → Workspace access… kholo aur workspaces tick karo. Owner aur Admin ko hamesha saare workspaces dikhte hain.",
  },
  {
    needs: "members:manage",
    ask: ["Invitation not received", "invite mail nahi aaya", "invitation dobara kaise bheje", "invite resend", "invite expire ho gaya", "invite link kaam nahi kar raha"],
    en: "In Settings → Team under Pending invitations you can resend or revoke an invitation. Invitations expire after 7 days.",
    hi: "Settings → Team me Pending invitations ke neeche invite dobara bhej sakte ho ya revoke kar sakte ho. Invite 7 din me expire hota hai.",
  },
  {
    needs: "org:delete",
    ask: ["How do I transfer ownership?", "owner kaise badle", "ownership transfer", "kisi aur ko owner banana", "owner change karna hai"],
    en: "Go to Settings → Team, open the member's menu and choose Make owner…. You become an Admin.",
    hi: "Settings → Team me member ka menu kholo aur Make owner… chuno. Aap Admin ban jaoge.",
  },
  {
    ask: ["How do I leave an organization?", "organization kaise chhode", "org leave kaise kare", "agency se bahar kaise nikle", "leave organization"],
    en: "Go to Settings → General → Leave organization. An owner must first make someone else the owner.",
    hi: "Settings → General → Leave organization. Owner ko pehle kisi aur ko owner banana padta hai.",
  },
  {
    needs: "org:delete",
    ask: ["How do I delete my organization?", "account delete kaise kare", "organization delete", "sab data delete karna hai", "org hatana hai"],
    en: "Only the owner can, from Settings → General → Delete organization. Everything is deleted, the subscription is cancelled and every member loses access. It can't be undone.",
    hi: "Sirf Owner, Settings → General → Delete organization se. Sab data delete hota hai, subscription cancel hoti hai aur sab members ka access chala jaata hai. Ye wapas nahi hota.",
  },

  // ───────── Workspaces and general settings ─────────
  {
    needs: "workspaces:manage",
    ask: ["How do I rename a workspace?", "workspace ka naam kaise badle", "workspace rename", "workspace edit kaise kare", "client ka naam badalna"],
    en: "Go to Settings → Workspaces, open the workspace's menu and choose Edit to change its name, currency and timezone.",
    hi: "Settings → Workspaces me workspace ka menu kholo aur Edit se naam, currency aur timezone badlo.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I change currency or timezone?", "currency kaise badle", "timezone kaise set kare", "rupees me kaise dikhaye", "time zone galat hai", "currency change"],
    en: "Go to Settings → General → This workspace and change the currency and timezone. Totals are shown in that currency and timezone.",
    hi: "Settings → General → This workspace me currency aur timezone badlo. Totals usi currency aur timezone me dikhte hain.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I archive a workspace?", "workspace archive kaise kare", "workspace delete kaise kare", "client band karna hai", "workspace hatana"],
    en: "In Settings → Workspaces open its menu → Archive. Its ad accounts become unassigned, rules pause, scheduled reports stop and share links stop working; history is kept.",
    hi: "Settings → Workspaces me menu → Archive. Uske ad accounts unassign ho jaate hain, rules ruk jaate hain, scheduled reports aur share links band ho jaate hain; history bachi rehti hai.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I restore an archived workspace?", "archived workspace wapas kaise laye", "workspace restore", "archive se wapas", "purana workspace wapas"],
    en: "In Settings → Workspaces, under Archived workspaces press Restore. Rules stay paused and report schedules off until you turn them on.",
    hi: "Settings → Workspaces me Archived workspaces ke neeche Restore dabao. Rules paused aur report schedules off rehte hain jab tak aap on na karo.",
  },
  {
    ask: ["Why can't I create another workspace?", "workspace limit reached", "naya workspace nahi ban raha", "workspace limit kitni hai", "plan limit reached"],
    en: "Each plan allows a set number of workspaces, ad accounts and team members. Settings → Plan & billing shows your usage; an owner can upgrade there.",
    hi: "Har plan me workspaces, ad accounts aur team members ki limit hoti hai. Settings → Plan & billing me usage dikhta hai; Owner wahin upgrade kar sakta hai.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I set profit margin?", "margin kaise set kare", "profit kaise dekhe", "break even roas", "profit after ads", "margin percent"],
    en: "Go to Settings → General → Profit margin and enter how much of each sale you keep after product costs. Overview then shows profit after ads and your break-even ROAS.",
    hi: "Settings → General → Profit margin me daalo ki har sale me product cost ke baad kitna bachta hai. Phir Overview me profit after ads aur break-even ROAS dikhta hai.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I turn on daily summary email?", "daily summary kaise on kare", "morning summary", "weekly summary email", "roz ka report mail", "digest email"],
    en: "Go to Settings → General → Morning summaries and turn on the daily (9:00) or weekly (Monday) summary. Each person can switch the email off under Settings → Notifications.",
    hi: "Settings → General → Morning summaries me daily (9 baje) ya weekly (Monday) summary on karo. Har insaan Settings → Notifications me apna email band kar sakta hai.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I change unusual spend alerts?", "unusual spend alert", "spend jump alert", "anomaly alert settings", "spend spike alert kaise band kare", "spending without conversions alert"],
    en: "Go to Settings → General → Unusual spend alerts to set the spend-jump and spending-without-conversions checks, or switch them off for the workspace.",
    hi: "Settings → General → Unusual spend alerts me spend jump aur bina conversion spend ki settings badlo, ya poore workspace ke liye band karo.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I mute alerts for one campaign?", "ek campaign ke alerts band", "campaign alert mute", "alerts mute kaise kare", "alert snooze"],
    en: "Open the campaign and use the Alerts on button at the top to mute its unusual-spend alerts for a few days; Turn alerts back on undoes it.",
    hi: "Campaign kholo aur upar Alerts on button se uske unusual-spend alerts kuch din ke liye mute karo; Turn alerts back on se wapas chalu.",
  },

  // ───────── Notifications ─────────
  {
    ask: ["How do I stop email notifications?", "email notification band kaise kare", "mail aana band karo", "email alerts off", "bahut mail aa rahe", "email unsubscribe"],
    en: "Go to Settings → Notifications → Email notifications and switch off the emails you don't want. It applies to all your organizations.",
    hi: "Settings → Notifications → Email notifications me jo emails nahi chahiye unhe off karo. Ye aapki saari organizations par lagta hai.",
  },
  {
    ask: ["Push notification not working on iPhone", "iphone par push nahi aa raha", "iphone notification", "ipad push", "safari push nahi aata"],
    en: "On iPhone and iPad, first add the app to your Home Screen (Share → Add to Home Screen), open it from there, then turn on push in Settings → Notifications.",
    hi: "iPhone/iPad par pehle app ko Home Screen par add karo (Share → Add to Home Screen), wahan se kholo, phir Settings → Notifications me push on karo.",
  },
  {
    ask: ["Which alerts come on phone?", "phone par kaunse alert aate", "push alerts choose", "kaunse notification chahiye", "push me kya aata hai"],
    en: "In Settings → Notifications → Push notifications pick the alerts you want: automation rules, unusual spend, sync problems, spend and billing, ads rejected or not delivering, summaries and Conversions API.",
    hi: "Settings → Notifications → Push notifications me alerts chuno: automation rules, unusual spend, sync problems, spend aur billing, ads rejected ya delivery band, summaries aur Conversions API.",
  },
  {
    ask: ["How do I test push notifications?", "push test kaise kare", "test notification bhejo", "push check karna", "test alert phone"],
    en: "After turning push on in Settings → Notifications, use the test button there to send a test to your devices.",
    hi: "Settings → Notifications me push on karne ke baad wahin test button se apne devices par test bhejo.",
  },
  {
    needs: "org:update",
    ask: ["How do I get alerts in Slack?", "slack alert kaise lagaye", "slack connect", "webhook alert", "alerts slack me", "whatsapp par alert"],
    en: "Go to Settings → Slack & webhooks → Add channel, choose Slack, a webhook or WhatsApp, pick the workspaces and alerts, then send a test.",
    hi: "Settings → Slack & webhooks → Add channel me Slack, webhook ya WhatsApp chuno, workspaces aur alerts select karo, phir test bhejo.",
  },

  // ───────── Integrations and sync ─────────
  {
    ask: ["When does data sync?", "data kab sync hota hai", "sync kitni der me hota", "data update kab hota", "numbers kab refresh", "sync time"],
    en: "Connected accounts sync automatically every few hours, more often while campaigns are running. An admin can press Sync now on the connection in Integrations → Connections.",
    hi: "Jude hue accounts har kuch ghante me apne aap sync hote hain, chalte campaigns wale aur jaldi. Admin Integrations → Connections me Sync now daba sakta hai.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I sync now?", "sync now kaise kare", "manual sync", "abhi sync karna", "data refresh kaise kare", "sync dobara kaise chalaye"],
    en: "Open Integrations, find the login under Connections, open its ⋯ menu and choose Sync now. Fresh data appears in a minute.",
    hi: "Integrations kholo, Connections me login dhoondho, uska ⋯ menu kholo aur Sync now chuno. Ek minute me naya data aa jaata hai.",
  },
  {
    ask: ["Why is my data not showing?", "data nahi aa raha", "numbers nahi dikh rahe", "overview khali hai", "campaign data nahi aa raha", "dashboard khali", "spend zero dikh raha"],
    en: "Check Integrations: the platform must be connected, its ad accounts assigned to this workspace (Ad accounts section) and the connection synced. Only assigned accounts are counted. Also widen the date range.",
    hi: "Integrations check karo: platform connected ho, uske ad accounts is workspace ko assign hon (Ad accounts section) aur sync hua ho. Sirf assigned accounts gine jaate hain. Date range bhi badha kar dekho.",
  },
  {
    needs: "integrations:manage",
    ask: ["Sync failed what to do?", "sync failed", "access expired", "sync fail ho raha", "reconnect kaise kare", "connection expire ho gaya", "token expire"],
    en: "In Integrations → Connections a red Sync failed or Access expired badge explains the problem. Press Reconnect and sign in again; otherwise fix what the message says and choose Sync now.",
    hi: "Integrations → Connections me laal Sync failed ya Access expired badge problem batata hai. Reconnect dabao aur dobara login karo; warna message ke hisaab se theek karke Sync now karo.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I assign an ad account to a workspace?", "ad account assign kaise kare", "account dusre workspace me", "ad account move", "ad account workspace me lana", "account unassigned"],
    en: "In Integrations → Ad accounts, pick the workspace in the account's Workspace column. Only assigned accounts are synced and counted in reports.",
    hi: "Integrations → Ad accounts me account ke Workspace column me workspace chuno. Sirf assigned accounts sync aur reports me gine jaate hain.",
  },
  {
    needs: "integrations:manage",
    ask: ["Signed in but no ad account", "no ad account dikh raha", "connect kiya par account nahi aaya", "ad account nahi mila", "login me ad account nahi hai"],
    en: "That login has no ad account on the platform. Create one there and choose Sync now under Connections, or connect a different login.",
    hi: "Us login me platform par koi ad account nahi hai. Wahan account banao aur Connections me Sync now karo, ya doosra login connect karo.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I disconnect a platform?", "platform disconnect kaise kare", "meta disconnect", "connection hatana", "integration remove", "google disconnect"],
    en: "In Integrations → Connections open the login's ⋯ menu → Disconnect. Its ad accounts and synced history are removed from every workspace; campaigns on the platform itself are not affected.",
    hi: "Integrations → Connections me login ka ⋯ menu → Disconnect. Uske ad accounts aur synced history har workspace se hat jaate hain; platform par campaigns par asar nahi.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I try sample data?", "sample data kaise load kare", "demo data", "test data chahiye", "sample data hatana", "dummy data"],
    en: "In Integrations → Connections press Load sample data to explore with a simulated account. Remove sample data takes it out again.",
    hi: "Integrations → Connections me Load sample data dabao, simulated account se app try karo. Remove sample data se hata sakte ho.",
  },
  {
    ask: ["Why is the Connect button disabled?", "connect button kaam nahi kar raha", "not available yet", "connect disabled", "on the roadmap kya hai", "coming soon platform"],
    en: "Coming soon / On the roadmap platforms can't be connected yet, and Not available yet means connecting it isn't switched on. If your plan isn't active the organization is read-only until you choose a plan.",
    hi: "Coming soon / On the roadmap wale platform abhi connect nahi hote, aur Not available yet ka matlab hai wo abhi chalu nahi hai. Plan active na ho to organization read-only rehti hai jab tak plan na lo.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I connect Shopify?", "shopify kaise connect kare", "shopify store jodna", "shopify link", "online store connect"],
    en: "In Integrations press Connect on the Shopify card, enter your store domain and approve the app on Shopify. Orders then feed LTV & true ROAS.",
    hi: "Integrations me Shopify card par Connect dabao, store domain daalo aur Shopify par app approve karo. Phir orders LTV & true ROAS me aate hain.",
  },

  // ───────── Leads ─────────
  {
    ask: ["Where do I find my leads?", "leads kaha dikhenge", "lead list kaise dekhe", "leads kaise dekhe", "meta leads kaha hai", "form ki leads"],
    en: "Open Leads in the sidebar and pick a platform card (Meta, or CRM & website). The next screen lists the people who came in during the chosen dates.",
    hi: "Sidebar me Leads kholo aur platform card chuno (Meta, ya CRM & website). Agli screen par chuni dates me aaye log dikhte hain.",
  },
  {
    ask: ["Why are Meta leads not coming?", "meta leads nahi aa rahi", "facebook leads nahi aa rahi", "instagram lead nahi aa rahi", "instant form leads nahi dikh rahi", "lead sync nahi ho rahi"],
    en: "Meta Instant Form leads appear after a sync. Try a wider date range, make sure the ad account is assigned to this workspace, and reconnect Meta if lead access wasn't granted.",
    hi: "Meta Instant Form leads sync ke baad aati hain. Date range badhao, check karo ki ad account is workspace ko assign hai, aur lead access na diya ho to Meta reconnect karo.",
  },
  {
    needs: "leads:export",
    ask: ["How do I download leads?", "leads download kaise kare", "lead export", "leads excel me", "csv export leads", "leads ki list nikalni"],
    en: "Open the platform's leads list, set dates and filters, and press Export CSV at the top. The file follows your filters.",
    hi: "Platform ki leads list kholo, dates aur filters lagao, aur upar Export CSV dabao. File aapke filters ke hisaab se banti hai.",
  },
  {
    ask: ["How do I filter leads?", "leads filter kaise kare", "lead search kaise kare", "phone wali leads", "campaign wise leads", "form wise leads"],
    en: "On the leads list use search, the status chips and the filters for campaign, ad set, ad, form, phone, email, paid or organic, quality and owner. Clear filters resets them.",
    hi: "Leads list par search, status chips aur campaign, ad set, ad, form, phone, email, paid/organic, quality aur owner ke filters use karo. Clear filters se sab hat jaate hain.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I add a note to a lead?", "lead me note kaise likhe", "lead note", "lead par comment", "lead remark"],
    en: "Open the lead, type in Note and press Save note.",
    hi: "Lead kholo, Note me likho aur Save note dabao.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I add a value to a lead?", "lead value kaise dale", "won lead ki value", "sale amount kaise dale", "lead ka amount", "deal value"],
    en: "Open the lead, enter the amount in Value and press Save value. Won leads need a value so ROAS and profit are real. For CRM & website leads the value comes from your CRM and can't be typed here.",
    hi: "Lead kholo, Value me amount daalo aur Save value dabao. Won leads par value zaroori hai taaki ROAS aur profit sahi aaye. CRM & website leads me value aapke CRM se aati hai, yahan type nahi hoti.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I assign a lead?", "lead assign kaise kare", "lead owner kaise badle", "lead kisi ko dena", "lead kis ke paas", "lead transfer"],
    en: "Open the lead and pick a person in Follow-up → Owner, or choose Run the routing rules to assign it automatically.",
    hi: "Lead kholo aur Follow-up → Owner me insaan chuno, ya Run the routing rules se apne aap assign karo.",
  },
  {
    ask: ["What do lead statuses mean?", "lead status matlab", "new contacted qualified", "won lost kya hai", "status ka matlab", "qualified lead kya hai"],
    en: "New: just arrived. Contacted: someone reached them. Qualified: a good lead. Won: became a customer. Lost: not interested or not valid. Qualified and Won count as good leads.",
    hi: "New: abhi aayi. Contacted: baat ho gayi. Qualified: achhi lead. Won: customer ban gaya. Lost: interest nahi ya galat. Qualified aur Won achhi leads ginte hain.",
  },
  {
    ask: ["What is lead score?", "lead score kya hai", "predicted value kya hai", "score pill", "lead ka number kya hai", "likely worth"],
    en: "Every new lead gets a 0-100 score and a likely value, learned each night from leads your team marked Qualified, Won or Lost. Until enough are marked it is rule-based. The lead shows the reasons.",
    hi: "Har nayi lead ko 0-100 score aur likely value milti hai, jo team ki Qualified, Won, Lost mark ki hui leads se har raat seekhi jaati hai. Kaafi leads mark hone tak rule-based hai. Lead me kaaran dikhte hain.",
  },
  {
    ask: ["How do I make lead score better?", "lead score sahi kaise ho", "score galat hai", "model kaise train kare", "retrain kaise kare"],
    en: "Mark leads Qualified, Won or Lost and add values to Won leads; the model learns from them each night. A manager can press Retrain now on the Predicted lead value card in Conversions.",
    hi: "Leads ko Qualified, Won ya Lost mark karo aur Won par value daalo; model har raat inse seekhta hai. Manager Conversions me Predicted lead value card par Retrain now daba sakta hai.",
  },
  {
    ask: ["What is spam lead?", "spam lead kya hai", "suspicious lead", "fake lead kaise pata kare", "spam leads kaha chali gayi", "leads chhup gayi"],
    en: "Each lead is checked and labelled Valid, Suspicious or Spam (fake email or phone, repeats, gibberish). Spam is hidden from the list and never sent to ad platforms; press Show spam to see it.",
    hi: "Har lead check hokar Valid, Suspicious ya Spam label paati hai (galat email/phone, repeat, bekaar naam). Spam list se chhupi rehti hai aur ad platforms ko nahi jaati; Show spam dabakar dekh sakte ho.",
  },
  {
    needs: "leads:manage",
    ask: ["Lead wrongly marked spam", "valid lead spam me gayi", "spam se valid kaise kare", "lead quality change", "spam galat hai"],
    en: "Open the lead and change the quality in Follow-up to Valid. Choose Automatic check to hand it back to the automatic check.",
    hi: "Lead kholo aur Follow-up me quality Valid karo. Automatic check chunne se phir apne aap check hoga.",
  },
  {
    ask: ["How is est cost per lead calculated?", "est cost per lead kaise nikalta", "lead ka cost kaise nikalta", "cost per qualified lead matlab", "cpl kaise calculate"],
    en: "Est. cost per lead shares each day's ad spend across that day's leads. Cost per qualified lead counts only leads marked Qualified or Won.",
    hi: "Est. cost per lead me us din ka ad spend us din ki leads me baanta jaata hai. Cost per qualified lead me sirf Qualified ya Won leads gini jaati hain.",
  },
  {
    ask: ["What is Lead ROI?", "lead roi kya hai", "cost per good lead matlab", "kis campaign se paisa aaya", "lead roi kaha hai"],
    en: "Lead ROI on a platform's leads page shows what ad spend turned into: cost per good lead, won leads, revenue (value of won leads), true ROAS and profit, worst first.",
    hi: "Platform ke leads page par Lead ROI dikhata hai ad spend se kya mila: cost per good lead, won leads, revenue (won leads ki value), true ROAS aur profit, kharab pehle.",
  },
  {
    ask: ["What is speed to lead?", "speed to lead kya hai", "first contact time", "lead ko kitni jaldi call", "median first contact", "waiting leads"],
    en: "Speed to lead shows how fast new leads got a first contact (a status change, call, WhatsApp reply or CRM update) against your SLA target, by member and campaign, and who is waiting longest.",
    hi: "Speed to lead batata hai nayi leads ko kitni jaldi pehla contact mila (status change, call, WhatsApp reply ya CRM update) SLA target ke mukable, member aur campaign wise, aur kaun sabse zyada wait kar raha hai.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I assign leads automatically?", "auto assign leads", "round robin leads", "routing rule kaise banaye", "lead routing", "lead apne aap kisko jaye"],
    en: "Go to Leads → Routing and speed to lead, turn on Assign new leads automatically and press Add rule. One rule with every member and no conditions gives simple round-robin.",
    hi: "Leads → Routing and speed to lead me Assign new leads automatically on karo aur Add rule dabao. Sab members wala ek rule bina condition ke simple round-robin deta hai.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I set SLA alerts?", "sla kya hai", "sla alert kaise lagaye", "lead call time limit", "escalate lead", "sla minutes"],
    en: "In Leads → Routing and speed to lead turn on SLA alerts, enter SLA steps in minutes (like 5, 15, 60) and pick who to escalate to. A lead not contacted in time triggers the alert.",
    hi: "Leads → Routing and speed to lead me SLA alerts on karo, SLA steps minutes me daalo (jaise 5, 15, 60) aur Escalate to chuno. Time par contact na ho to alert aata hai.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I set working hours?", "working hours kaise set kare", "member away kaise kare", "chhutti par lead na jaye", "shift timing", "lead cap"],
    en: "In Leads → Routing and speed to lead under Members, mark someone Away, set a cap or press Set working hours. Away, capped and off-shift members are skipped.",
    hi: "Leads → Routing and speed to lead me Members ke neeche kisi ko Away karo, cap lagao ya Set working hours dabao. Away, cap wale aur shift se bahar members skip hote hain.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I send an instant reply to new leads?", "instant reply kaise lagaye", "auto reply lead", "lead ko turant whatsapp", "welcome message lead", "auto email lead"],
    en: "In Leads → Routing and speed to lead, fill the Instant reply card with a WhatsApp template and/or an email. It goes once when a new valid lead arrives, never to spam.",
    hi: "Leads → Routing and speed to lead me Instant reply card me WhatsApp template aur/ya email bharo. Nayi valid lead aate hi ek baar jaata hai, spam ko nahi.",
  },

  // ───────── WhatsApp and calls ─────────
  {
    needs: "integrations:manage",
    ask: ["How do I connect WhatsApp?", "whatsapp kaise connect kare", "whatsapp business number jodna", "whatsapp inbox setup", "whatsapp api connect"],
    en: "Go to Leads → Routing and speed to lead → WhatsApp Business numbers → Add a number, enter the phone number ID, access token and app secret, then paste the shown webhook details in your Meta app.",
    hi: "Leads → Routing and speed to lead → WhatsApp Business numbers → Add a number me phone number ID, access token aur app secret daalo, phir dikhaye gaye webhook details Meta app me paste karo.",
  },
  {
    ask: ["Where is the WhatsApp inbox?", "whatsapp chat kaha dikhegi", "whatsapp inbox", "lead se whatsapp chat", "whatsapp messages kaha"],
    en: "Open Leads and press Open on the WhatsApp inbox card. Chats from leads and click-to-WhatsApp ads are listed there.",
    hi: "Leads kholo aur WhatsApp inbox card par Open dabao. Leads aur click-to-WhatsApp ads ki chats wahin hain.",
  },
  {
    ask: ["Why can't I reply on WhatsApp?", "whatsapp reply nahi ja raha", "24 hours whatsapp", "template hi kyu bhej sakte", "whatsapp message nahi jata"],
    en: "WhatsApp allows free replies only within 24 hours of the person's last message; after that only an approved template can be sent. Viewers without lead access can read but not send.",
    hi: "WhatsApp sirf aakhri message ke 24 ghante ke andar free reply deta hai; uske baad sirf approved template ja sakta hai. Bina lead access wale sirf padh sakte hain, bhej nahi sakte.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I set up call tracking?", "call tracking kaise lagaye", "exotel connect", "twilio connect", "tracking number", "calls setup"],
    en: "Open Leads → Calls and press Set up call tracking: connect Exotel or Twilio and add tracking numbers. Calls then show source, recording and an AI score.",
    hi: "Leads → Calls kholo aur Set up call tracking dabao: Exotel ya Twilio connect karo aur tracking numbers add karo. Phir calls ka source, recording aur AI score dikhta hai.",
  },
  {
    needs: "leads:manage",
    ask: ["How do I listen to call recordings?", "call recording kaise sune", "recording kaha hai", "call sunni hai", "call ka audio"],
    en: "Open Leads → Calls and open the call to play its recording. Listening needs lead access.",
    hi: "Leads → Calls me call kholo aur recording chalao. Sunne ke liye lead access chahiye.",
  },

  // ───────── CRM and lead intake ─────────
  {
    needs: "integrations:manage",
    ask: ["Which CRMs can sync?", "kaunse crm support", "hubspot connect", "zoho crm connect", "salesforce connect", "leadsquared connect"],
    en: "CRM sync in Integrations works with HubSpot, Zoho CRM, Salesforce and LeadSquared: it sends new leads and brings stages and deal values back. Any other CRM can send leads through CRM & website leads.",
    hi: "Integrations me CRM sync HubSpot, Zoho CRM, Salesforce aur LeadSquared ke saath chalta hai: nayi leads bhejta hai aur stages aur deal value wapas laata hai. Koi aur CRM CRM & website leads se leads bhej sakta hai.",
  },
  {
    needs: "integrations:manage",
    ask: ["CRM stage mapping", "crm stage map kaise kare", "crm stage se status", "stage mapping", "crm status sync"],
    en: "On the CRM card press Stage mapping and pick which lead status each CRM stage means; ignored stages change nothing. It applies from the next pull.",
    hi: "CRM card par Stage mapping dabao aur har CRM stage ke liye lead status chuno; Ignore wale stage kuch nahi badalte. Agli pull se lagta hai.",
  },
  {
    needs: "integrations:manage",
    ask: ["CRM sync not working", "crm sync nahi ho raha", "crm me lead nahi gayi", "crm paused", "crm reconnect", "crm sync fail"],
    en: "Check the CRM card in Integrations: Reconnect needed means sign in again, Paused needs Resume, and the Log shows each sync. New leads go out within about 5 minutes.",
    hi: "Integrations me CRM card dekho: Reconnect needed par dobara login karo, Paused par Resume dabao, aur Log me har sync dikhta hai. Nayi leads lagbhag 5 minute me jaati hain.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I send website form leads?", "website ki leads kaise laye", "webhook se lead", "api key se lead", "website form connect", "custom crm leads"],
    en: "In Integrations → CRM & website leads press New connection to get a webhook URL and key for your website or CRM, or Read a CRM's API to pull leads. Leads show under Leads → CRM & website.",
    hi: "Integrations → CRM & website leads me New connection dabao, website ya CRM ke liye webhook URL aur key milegi, ya Read a CRM's API se leads kheecho. Leads, Leads → CRM & website me dikhti hain.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I get Google Ads lead form leads?", "google lead form", "google ads lead form webhook", "google form leads kaise laye", "google lead extension"],
    en: "In Integrations → Google Ads lead forms press Set up, copy the webhook URL and key, and paste them into the lead form's webhook integration in Google Ads. This needs a plan with the API feature.",
    hi: "Integrations → Google Ads lead forms me Set up dabao, webhook URL aur key copy karke Google Ads ke lead form ki webhook integration me paste karo. Iske liye API feature wala plan chahiye.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I export data to Google Sheets?", "google sheet me data", "bigquery export", "sheets export", "data export daily"],
    en: "In Integrations → Exports press Add Google sign-in, then set up a Google Sheets or BigQuery export. Campaign, lead and website numbers are copied every morning; Export now sends one straight away.",
    hi: "Integrations → Exports me Add Google sign-in dabao, phir Google Sheets ya BigQuery export set karo. Campaign, lead aur website numbers har subah copy hote hain; Export now se turant.",
  },

  // ───────── Campaigns ─────────
  {
    needs: "campaigns:edit",
    ask: ["How do I change campaign budget?", "campaign budget kaise badle", "daily budget change", "budget badhana", "budget kam karna", "campaign ka budget"],
    en: "Open the campaign and press the Budget button at the top, enter the new daily budget and save. The change goes to the ad platform.",
    hi: "Campaign kholo aur upar Budget button dabao, naya daily budget daalo aur save karo. Badlav ad platform par chala jaata hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I pause many campaigns at once?", "bulk pause", "sab campaign ek saath band", "multiple campaign pause", "ek saath activate"],
    en: "In Campaigns tick the rows you want, then press Pause or Activate in the bar that appears.",
    hi: "Campaigns me jo rows chahiye unhe tick karo, phir upar aaye bar me Pause ya Activate dabao.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I turn on a paused campaign?", "campaign chalu kaise kare", "campaign resume", "campaign activate", "campaign wapas on"],
    en: "In Campaigns flip the campaign's switch on, or open it and switch it to Active.",
    hi: "Campaigns me campaign ka switch on karo, ya campaign kholkar Active karo.",
  },
  {
    ask: ["How do I see campaign details?", "campaign detail kaise dekhe", "ad sets kaha dikhte", "ads kaise dekhe", "campaign ke ads", "campaign history"],
    en: "Open the campaign from Campaigns. You see spend, clicks, CTR, conversions and ROAS, a chart, its ad sets and ads, How it looks previews and an Activity timeline.",
    hi: "Campaigns se campaign kholo. Spend, clicks, CTR, conversions, ROAS, chart, ad sets aur ads, How it looks preview aur Activity timeline dikhti hai.",
  },
  {
    ask: ["Why is campaign not showing?", "campaign nahi dikh raha", "naya campaign list me nahi", "campaign missing hai", "platform par banaya campaign nahi aaya"],
    en: "Campaigns made on the platform appear after the next sync. Check that its ad account is assigned to this workspace in Integrations, and that the filters on Campaigns aren't hiding it.",
    hi: "Platform par bane campaigns agli sync ke baad aate hain. Integrations me check karo ki ad account is workspace ko assign hai, aur Campaigns ke filters use chhupa to nahi rahe.",
  },
  {
    needs: "campaigns:edit",
    ask: ["Where are my draft campaigns?", "draft kaha hai", "draft campaign continue", "adhoora campaign", "saved draft", "draft delete"],
    en: "Drafts are listed at the top of Campaigns. Press Continue to keep editing; the builder saves as you go.",
    hi: "Drafts Campaigns ke upar list me hain. Continue dabakar edit karo; builder apne aap save karta rehta hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I publish a campaign?", "campaign publish kaise kare", "campaign live kaise kare", "campaign launch", "publish button"],
    en: "In the campaign builder fill each step and go to Review. When Pre-publish checks show no problems, press Publish to the platform. Ads start after the platform approves them.",
    hi: "Campaign builder me har step bharo aur Review par jao. Pre-publish checks me problem na ho to Publish to platform dabao. Platform approve karne ke baad ads chalte hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["Publish button disabled", "publish nahi ho raha", "fix problems to publish", "campaign error publish", "publish fail"],
    en: "Publish stays off until every problem is fixed: press Fix next to each one on the Review step. If publishing fails nothing is left half-created; fix it and publish again.",
    hi: "Jab tak har problem theek na ho, Publish band rehta hai: Review step par har ek ke saamne Fix dabao. Publish fail ho to kuch adhoora nahi banta; theek karke dobara publish karo.",
  },
  {
    needs: "approvals:send",
    ask: ["How do I send a campaign to client for approval?", "client se campaign approve", "approval ke liye bhejo", "client approval campaign", "send to client"],
    en: "On the builder's Review step use the Client approval card → Send to client for approval. The client sees each ad in their portal and gets an email.",
    hi: "Builder ke Review step par Client approval card → Send to client for approval. Client apne portal me har ad dekhta hai aur email paata hai.",
  },
  {
    ask: ["ad format types", "ad format preview", "kaunse ad types", "ad format kaise dekhe", "carousel video format"],
    en: "Ad formats shows each platform's ad types. Pick a platform and you get that platform's own form, with the same ad types as its ads manager.",
    hi: "Ad formats me har platform ke ad types hain. Platform chuno to usi platform ka form milta hai, uske ads manager jaise ad types ke saath.",
  },

  // ───────── AI Campaign Agent ─────────
  {
    needs: "campaigns:edit",
    ask: ["How do I use the agent to build a campaign?", "ashniva agent kaise kaam karta", "ai se campaign kaise banaye", "build with ai", "agent ko brief kaise de", "agent ko kaise use kare"],
    en: "Open AI Campaign Agent and write what you want in plain words (English, Hindi or Hinglish). Ashniva asks a few questions, shows a plan, builds drafts on a review board, and launches only when you press Launch as paused.",
    hi: "AI Campaign Agent kholo aur seedhe shabdon me likho kya chahiye (English, Hindi ya Hinglish). Ashniva kuch sawaal poochti hai, plan dikhati hai, review board par drafts banati hai, aur sirf Launch as paused dabane par launch karti hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["Will agent spend money without asking?", "agent apne aap live karega", "agent campaign live kar dega", "nothing goes live", "agent paused kyu banata"],
    en: "No. Everything the agent launches is created paused. Turn it on in the platform after it reviews the ads; a payment method must be set there.",
    hi: "Nahi. Agent jo bhi launch karta hai wo paused banta hai. Platform ads review kar le to wahan on karo; wahan payment method hona zaroori hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I change the agent's plan?", "agent ka plan badalna", "budget split badlo", "plan approve kaise kare", "theek hai banao"],
    en: "When the plan appears, use Budget badlo to change the split (it always totals 100%) or press Theek hai, banao to build the drafts. Kyun? explains each choice.",
    hi: "Plan aane par Budget badlo se split badlo (total hamesha 100%) ya Theek hai, banao dabakar drafts banwao. Kyun? har choice samjhata hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I rewrite an ad in agent?", "agent ka ad copy badalna", "rewrite ad", "review board", "ad text change agent"],
    en: "On the review board pick an ad and press Rewrite, then say what to change. Everything on the board is still a draft.",
    hi: "Review board par ad chuno aur Rewrite dabao, phir batao kya badalna hai. Board par sab abhi draft hai.",
  },
  {
    needs: "campaigns:edit",
    ask: ["Where are old agent runs?", "purane runs", "agent history", "pichla brief", "agent run stop kaise kare"],
    en: "Past runs are listed under Purane runs on the agent page. You can stop a running one with Stop run; drafts already built stay in the builder and nothing launches.",
    hi: "Agent page par Purane runs me pichle runs hain. Chalte run ko Stop run se rok sakte ho; bane hue drafts builder me rehte hain aur kuch launch nahi hota.",
  },
  {
    ask: ["What is the round button at bottom right?", "neeche right ka bubble", "ashniva bubble", "chhota chat button", "poora page"],
    en: "That bubble opens a small chat with Ashniva, the AI Campaign Agent, on any page. Poora page opens the full agent page with the same run.",
    hi: "Wo bubble kisi bhi page par Ashniva (AI Campaign Agent) ki chhoti chat kholta hai. Poora page se wahi run poore page par khulta hai.",
  },

  // ───────── Ask AI and tokens ─────────
  {
    ask: ["What is Ask AI?", "ask ai kya hai", "ai copilot kya hai", "ai se sawal kaise puche", "copilot kaha hai", "ask ai kaha hai"],
    en: "Ask AI at the top of the app answers questions about your workspace's numbers with a chart and next steps. New questions use AI tokens; remembered ones and app help are free.",
    hi: "App ke upar Ask AI aapke workspace ke numbers par sawaal ka jawab chart aur next steps ke saath deta hai. Naye sawaal AI tokens lete hain; yaad kiye hue aur app help free hain.",
  },
  {
    ask: ["Does Ask AI remember answers?", "ask ai yaad rakhta hai", "free answer kaise", "memory kaise kaam karti", "bina token jawab", "ai memory"],
    en: "Yes. Answers it learns are remembered per workspace and given again free, with numbers read fresh each time. You can see them in Settings → AI tokens → What Ask AI remembers.",
    hi: "Haan. Seekhe hue jawab har workspace ke liye yaad rehte hain aur dobara free milte hain, numbers har baar taaza padhe jaate hain. Settings → AI tokens → What Ask AI remembers me dekh sakte ho.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I teach Ask AI an answer?", "ai ko jawab sikhana", "memory me answer likhna", "ask ai answer edit", "galat jawab theek kare"],
    en: "Go to Settings → AI tokens → What Ask AI remembers, open the question and write or edit its answer, then Save. Questions it couldn't answer wait there too.",
    hi: "Settings → AI tokens → What Ask AI remembers me sawaal kholo, jawab likho ya badlo, phir Save. Jinka jawab nahi tha wo sawaal bhi wahin wait karte hain.",
  },
  {
    ask: ["Ask AI gave a wrong answer", "ask ai ka jawab galat", "didnt help", "jawab kaam ka nahi", "dobara ai se pucho"],
    en: "Press Didn't help, ask AI under a free answer: it forgets that remembered answer and asks the AI again. Always check an answer before acting on it.",
    hi: "Free jawab ke neeche Didn't help, ask AI dabao: wo yaad kiya jawab bhool jaata hai aur AI se dobara poochta hai. Action se pehle jawab check zaroor karo.",
  },
  {
    ask: ["Is there a limit on Ask AI questions?", "ask ai limit", "kitne sawal puch sakte", "question limit reached", "try again later ask ai"],
    en: "Each person can ask up to 60 questions in 24 hours. After that, try again later.",
    hi: "Har insaan 24 ghante me 60 sawaal tak pooch sakta hai. Uske baad thodi der baad try karo.",
  },
  {
    ask: ["What uses AI tokens?", "ai token kisme lagta", "token kaise katte", "kitne token lagenge", "token usage"],
    en: "AI actions use tokens: filling ads, AI review, insights, rules from a sentence, Ask AI questions, the campaign agent, call scoring and more. Settings → AI tokens lists typical usage per action and your token history.",
    hi: "AI wale kaam tokens lete hain: ad bharna, AI review, insights, sentence se rule, Ask AI sawaal, campaign agent, call scoring waghera. Settings → AI tokens me har kaam ka andaaza aur token history hai.",
  },
  {
    ask: ["AI tokens finished", "token khatam ho gaye", "ai balance zero", "ai kaam nahi kar raha", "low ai balance", "ai off hai"],
    en: "When the balance runs out, new AI actions stop; remembered answers and app help still work. An owner can buy a token pack in Settings → AI tokens.",
    hi: "Balance khatam hone par naye AI kaam ruk jaate hain; yaad kiye jawab aur app help chalte rehte hain. Owner Settings → AI tokens me token pack kharid sakta hai.",
  },

  // ───────── Plan and billing ─────────
  {
    ask: ["Which plans are there?", "kaunse plan hai", "plan ki price", "starter growth agency", "plan me kya milta", "pricing kya hai"],
    en: "There are Starter, Growth and Agency plans plus a 14-day free trial. Settings → Plan & billing shows the prices, limits and features of each.",
    hi: "Starter, Growth aur Agency plans hain, aur 14 din ka free trial. Settings → Plan & billing me har plan ki price, limits aur features dikhte hain.",
  },
  {
    needs: "billing:manage",
    ask: ["How do I upgrade my plan?", "plan upgrade kaise kare", "plan kharidna", "subscription lena", "plan change kaise kare", "trial ke baad plan"],
    en: "Go to Settings → Plan & billing and choose a plan to pay. To switch from one paid plan to another, use Contact us to switch there. Only the owner can.",
    hi: "Settings → Plan & billing me plan chunkar payment karo. Ek paid plan se doosre me jaane ke liye wahan Contact us to switch use karo. Sirf Owner kar sakta hai.",
  },
  {
    needs: "billing:manage",
    ask: ["How do I cancel subscription?", "subscription cancel kaise kare", "plan band karna", "cancel plan", "auto renew band"],
    en: "In Settings → Plan & billing choose cancel. You keep access until the end of the current billing period.",
    hi: "Settings → Plan & billing me cancel chuno. Current billing period khatam hone tak access rehta hai.",
  },
  {
    ask: ["Trial ended what happens?", "trial khatam ho gaya", "read only kyu ho gaya", "sab locked hai", "kuch save nahi ho raha", "choose a plan"],
    en: "When the trial or subscription ends, the organization becomes read-only: you can see data but not change it or keep syncing. An owner can choose a plan in Settings → Plan & billing.",
    hi: "Trial ya subscription khatam hone par organization read-only ho jaati hai: data dikhta hai par badal nahi sakte aur sync ruk jaata hai. Owner Settings → Plan & billing me plan le sakta hai.",
  },
  {
    ask: ["Feature locked upgrade card", "upgrade karna padega kya", "ye feature mere plan me nahi", "feature lock kyu hai", "see plans button"],
    en: "Some features need a higher plan, for example dashboards, scheduled reports, automation rules, Conversions API, white-label branding and the API. The upgrade card names the plan; an owner can upgrade in Settings → Plan & billing.",
    hi: "Kuch features bade plan me hain, jaise dashboards, scheduled reports, automation rules, Conversions API, white-label branding aur API. Upgrade card plan ka naam batata hai; Owner Settings → Plan & billing me upgrade karta hai.",
  },
  {
    ask: ["How do I pay for ads?", "ads ka payment kaise kare", "card kaise badle", "ad account me paise dalna", "platform billing", "funds add karna"],
    en: "Ad payments stay on each platform. In Spend & billing use the account's billing link to pay, add funds or change the card on the platform.",
    hi: "Ads ka payment har platform par hi hota hai. Spend & billing me account ka billing link use karke platform par payment, funds ya card badlo.",
  },

  // ───────── Spend ─────────
  {
    needs: "campaigns:edit",
    ask: ["How do I set a budget per ad account?", "ad account ka monthly budget", "set budget account", "budget alert percent", "budget par campaign pause"],
    en: "In Spend & billing press Set budget on the ad account, enter the monthly budget and Alert me at %. Turn on Pause campaigns at the budget to pause running campaigns when it's reached.",
    hi: "Spend & billing me ad account par Set budget dabao, monthly budget aur Alert me at % daalo. Pause campaigns at the budget on karo to budget pura hone par chalte campaigns pause ho jaate hain.",
  },
  {
    ask: ["Why did my campaigns pause?", "campaign apne aap band ho gaya", "campaign khud pause", "kisne pause kiya", "ads ruk gaye"],
    en: "Check the campaign's Activity tab and the Alerts page: an automation rule, the monthly budget pause in Spend & billing, or a teammate may have paused it. The Activity log shows who changed what.",
    hi: "Campaign ka Activity tab aur Alerts page dekho: automation rule, Spend & billing ka monthly budget pause, ya kisi teammate ne pause kiya ho sakta hai. Activity log batata hai kisne kya badla.",
  },
  {
    ask: ["What does Spend & billing show?", "projected month end", "is mahine kitna kharcha", "billing ok kya hai", "ads stopped billing"],
    en: "It shows this month's spend, monthly budgets, the projected month end, spend by platform, and each account's platform billing health (Billing OK, Needs a look, Ads stopped).",
    hi: "Isme is mahine ka spend, monthly budgets, projected month end, platform wise spend, aur har account ki platform billing health (Billing OK, Needs a look, Ads stopped) dikhti hai.",
  },

  // ───────── Overview and metrics ─────────
  {
    ask: ["What does Overview show?", "overview me kya dikhta", "home page par kya dikhta", "what to do today", "finish setting up"],
    en: "Overview shows spend, conversion value, ROAS, conversions, cost per conversion, CTR, CPC and impressions for the chosen dates, a trend chart, platforms, top campaigns, What to do today and a setup checklist.",
    hi: "Overview me chuni dates ka spend, conversion value, ROAS, conversions, cost per conversion, CTR, CPC aur impressions, trend chart, platforms, top campaigns, What to do today aur setup checklist dikhte hain.",
  },
  {
    ask: ["What is CPL?", "cpl kya hai", "cost per lead kya hai", "cpl matlab", "cpl ka full form"],
    en: "CPL is cost per lead: ad spend divided by the number of leads. Lower is better.",
    hi: "CPL matlab cost per lead: ad spend ko leads ki ginti se bhaag do. Jitna kam utna achha.",
  },
  {
    ask: ["What is ROAS?", "roas kya hai", "roas matlab", "return on ad spend", "roas kaise nikalta"],
    en: "ROAS is return on ad spend: revenue divided by spend. A ROAS of 3 means ₹3 back for every ₹1 spent. It doesn't include product costs; set a profit margin to see profit.",
    hi: "ROAS matlab return on ad spend: revenue ko spend se bhaag do. ROAS 3 yaani har ₹1 par ₹3 wapas. Isme product cost nahi judti; profit dekhne ke liye profit margin set karo.",
  },
  {
    ask: ["What is CTR?", "ctr kya hai", "ctr matlab", "click through rate", "ctr kam hai"],
    en: "CTR is click-through rate: clicks divided by impressions. A falling CTR on an ad often means people are tired of it.",
    hi: "CTR matlab click-through rate: clicks ko impressions se bhaag do. Kisi ad ka CTR girna aksar matlab log usse thak gaye.",
  },
  {
    ask: ["What is CPC?", "cpc kya hai", "cost per click", "cpc matlab", "cpm kya hai"],
    en: "CPC is cost per click: spend divided by clicks. CPM is the cost of 1,000 impressions.",
    hi: "CPC matlab cost per click: spend ko clicks se bhaag do. CPM matlab 1,000 impressions ka kharcha.",
  },
  {
    ask: ["What is CPA?", "cpa kya hai", "cost per conversion", "cost per acquisition", "cost conv matlab"],
    en: "CPA (Cost / conv.) is the average cost per conversion: spend divided by conversions.",
    hi: "CPA (Cost / conv.) matlab ek conversion ka average kharcha: spend ko conversions se bhaag do.",
  },
  {
    ask: ["What is a conversion?", "conversion kya hai", "conversions matlab", "conversion value kya hai", "conversion kaise ginte"],
    en: "Conversions are purchases and leads reported by the ad platforms' own tracking. Conversion value is the purchase value they attribute.",
    hi: "Conversions wo purchases aur leads hain jo ad platforms ki apni tracking report karti hai. Conversion value unki batayi purchase value hai.",
  },
  {
    ask: ["Why numbers differ from Meta ads manager?", "numbers match nahi kar rahe", "meta aur yaha alag numbers", "data mismatch", "ads manager se farak"],
    en: "Numbers come from each platform's sync, so a recent change shows after the next sync. Differences also come from the date range, timezone, currency conversion or ad accounts not assigned to this workspace.",
    hi: "Numbers har platform ki sync se aate hain, isliye naya badlav agli sync ke baad dikhta hai. Farak date range, timezone, currency conversion ya is workspace ko assign na hue accounts se bhi aata hai.",
  },
  {
    ask: ["Why is amount in another currency?", "dollar me kyu dikh raha", "currency alag kyu", "converted amount", "exchange rate"],
    en: "Each ad account bills in its own currency, so a campaign page shows that currency. Workspace totals are converted with daily ECB exchange rates.",
    hi: "Har ad account apni currency me bill karta hai, isliye campaign page usi currency me dikhta hai. Workspace totals daily ECB exchange rates se convert hote hain.",
  },
  {
    ask: ["What is attribution?", "attribution kya hai", "attribution model", "first touch last touch", "data driven attribution", "credit kis ad ko"],
    en: "Attribution decides which visits or ads get credit for a lead. In Site analytics → Ads & leads you can switch models: first touch, last touch, linear, time decay, position based, last non-direct and data-driven. Data-driven needs at least 20 leads.",
    hi: "Attribution tay karta hai lead ka credit kis visit ya ad ko mile. Site analytics → Ads & leads me model badlo: first touch, last touch, linear, time decay, position based, last non-direct aur data-driven. Data-driven ke liye kam se kam 20 leads chahiye.",
  },
  {
    ask: ["What is LTV?", "ltv kya hai", "lifetime value", "true roas", "customer value 90 din"],
    en: "LTV & true ROAS shows what customers from each campaign are worth after their first order: Shopify (and offline) revenue at 30, 90 and 180 days against ad spend.",
    hi: "LTV & true ROAS dikhata hai har campaign ke customers pehle order ke baad kitne ke hain: Shopify (aur offline) revenue 30, 90 aur 180 din par, ad spend ke mukable.",
  },

  // ───────── Reports ─────────
  {
    ask: ["How do I schedule a report email?", "report email schedule", "report har week mail", "client ko report auto bhejna", "schedule report"],
    en: "Open the report and press Schedule, pick Daily, Weekly or Monthly and add recipients. Scheduled reports need a plan that includes them.",
    hi: "Report kholo aur Schedule dabao, Daily, Weekly ya Monthly chuno aur recipients daalo. Scheduled reports ke liye wo plan chahiye jisme ye feature ho.",
    needs: "team",
  },
  {
    needs: "team",
    ask: ["How do I share a report link?", "report share link", "client ko report link", "live link report", "report share kaise kare"],
    en: "Open the report and press Share → Share a live link, then copy it. Anyone with the link sees it without signing in; turn the link off from the same place.",
    hi: "Report kholo aur Share → Share a live link dabao, phir copy karo. Link wale bina login dekh sakte hain; wahi se link band kar sakte ho.",
  },
  {
    needs: "team",
    ask: ["How do I export report to Excel?", "report pdf", "report excel", "report csv", "report export"],
    en: "Open the report and use Export → PDF or CSV (Excel).",
    hi: "Report kholo aur Export → PDF ya CSV (Excel) use karo.",
  },
  {
    needs: "dashboards:edit",
    ask: ["Convert report to dashboard", "report se dashboard", "report ko dashboard banana", "convert to dashboard"],
    en: "Open the report and press Convert to dashboard. The report stays as it is and a new dashboard opens with the same numbers.",
    hi: "Report kholo aur Convert to dashboard dabao. Report waisa hi rehta hai aur same numbers wala naya dashboard khulta hai.",
  },
  {
    ask: ["Why did this change?", "spend kyu badha", "cpl kyu badha", "roas kyu gira", "numbers kyu gire", "kpi change reason"],
    en: "Open Reports → Why did this change?, pick a KPI and dates. The change against the period before is split across platforms, campaigns, ad sets and ads, with tired ads, recent changes and tracking problems alongside.",
    hi: "Reports → Why did this change? kholo, KPI aur dates chuno. Pichle period ke mukable badlav platforms, campaigns, ad sets aur ads me baanta jaata hai, saath me tired ads, recent changes aur tracking problems.",
  },
  {
    ask: ["What is marketing mix model?", "mmm kya hai", "marketing mix model", "tv print ka asar", "channel ka contribution"],
    en: "Reports → Marketing mix model is a statistical estimate of what each channel (TV, print or hoardings you enter too) adds to leads or revenue. It's a model, not a measurement; use it alongside attribution and incrementality tests.",
    hi: "Reports → Marketing mix model ek statistical andaaza hai ki har channel (aapke daale TV, print, hoardings bhi) leads ya revenue me kitna jodta hai. Ye model hai, measurement nahi; attribution aur incrementality ke saath use karo.",
  },
  {
    ask: ["What is incrementality?", "incrementality kya hai", "geo test", "holdout test", "ads ka asli asar", "lift test"],
    en: "Incrementality (under Reports) checks whether leads would have come anyway: switch ads off in some regions, compare with regions where they keep running, and see what the ads really add.",
    hi: "Incrementality (Reports ke andar) check karta hai ki leads waise bhi aati ya nahi: kuch regions me ads band karo, jahan chal rahe hain unse compare karo, aur dekho ads asal me kitna jodte hain.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I connect Google Analytics?", "ga4 connect", "search console connect", "google analytics jodna", "organic vs paid"],
    en: "Open Reports → Search & GA4 and connect your Google account, then pick the GA4 property and Search Console site. You then see organic vs paid, top queries and branded search.",
    hi: "Reports → Search & GA4 kholo aur Google account connect karo, phir GA4 property aur Search Console site chuno. Phir organic vs paid, top queries aur branded search dikhte hain.",
  },

  // ───────── Dashboards ─────────
  {
    needs: "dashboards:share",
    ask: ["How do I share a dashboard?", "dashboard share kaise kare", "dashboard link", "dashboard password link", "dashboard embed", "dashboard client ko dikhana"],
    en: "Open the dashboard's menu → Share…, create a public link (with optional password and expiry), or turn on Show in the client portal. Anyone with a link sees the published version.",
    hi: "Dashboard ka menu → Share… kholo, public link banao (password aur expiry optional), ya Show in the client portal on karo. Link wale published version dekhte hain.",
  },
  {
    needs: "dashboards:share",
    ask: ["How do I email a dashboard?", "dashboard schedule email", "dashboard pdf mail", "dashboard har hafte bhejo", "dashboard send now"],
    en: "Open the dashboard's menu → Schedule…, choose every day, week or month and add email addresses. Send now sends it straight away as a PDF of the published dashboard.",
    hi: "Dashboard ka menu → Schedule… kholo, har din, hafta ya mahina chuno aur emails daalo. Send now se published dashboard turant PDF me chala jaata hai.",
  },
  {
    needs: "dashboards:edit",
    ask: ["How do I publish a dashboard?", "dashboard publish", "dashboard changes live", "dashboard draft", "purana version restore"],
    en: "In the editor press Publish to make your changes visible; until then they are a draft. History lets you restore an older version.",
    hi: "Editor me Publish dabao tab badlav dikhte hain; tab tak wo draft hain. History se purana version restore kar sakte ho.",
  },
  {
    needs: "dashboards:edit",
    ask: ["Upload CSV to dashboard", "google sheet dashboard me", "apna data dashboard me kaise", "csv chart", "dashboard data set"],
    en: "On the Dashboards page open Your own data, upload a CSV or paste a Google Sheet link shared with anyone, then choose Uploaded data as a chart's source.",
    hi: "Dashboards page par Your own data kholo, CSV upload karo ya link se shared Google Sheet ka link daalo, phir chart me source Uploaded data chuno.",
  },
  {
    needs: "dashboards:edit",
    ask: ["Build dashboard with AI", "ai se dashboard banao", "dashboard khud banado"],
    en: "On the Dashboards page describe the numbers you want in the box above the templates and press Build with AI. A draft opens in the editor for you to check.",
    hi: "Dashboards page par templates ke upar wale box me likho kaunse numbers chahiye aur Build with AI dabao. Draft editor me khulta hai, check kar lo.",
  },
  {
    needs: "integrations:manage",
    ask: ["Connect database to dashboard", "postgres mysql bigquery dashboard", "youtube data dashboard me", "database connect kaise"],
    en: "On the Dashboards page open Your own data and use Or connect: PostgreSQL, MySQL, BigQuery, a YouTube channel or a web address with CSV or JSON. It is read once a day; choose Uploaded data as a chart's source.",
    hi: "Dashboards page par Your own data kholo aur Or connect se PostgreSQL, MySQL, BigQuery, YouTube channel ya CSV/JSON wala web address jodo. Din me ek baar padhta hai; chart me source Uploaded data chuno.",
  },
  {
    needs: "dashboards:share",
    ask: ["Invite outside person to dashboard", "email invite dashboard", "bahar wale ko dashboard dikhana", "sirf ek email ko dashboard access"],
    en: "Open the dashboard's Share dialog, choose Public link and write their addresses under Invite by email. Only those people can open it, with a code emailed to them. Turn the link off to remove access.",
    hi: "Dashboard ka Share kholo, Public link chuno aur Invite by email me unke address likho. Sirf wahi log email par aaye code se khol sakte hain. Access hatane ke liye link band karo.",
  },
  {
    needs: "dashboards:edit",
    ask: ["Concat text in dashboard", "date formula dashboard", "month name wise chart", "text function dashboard", "custom visual dashboard"],
    en: "For a text or date formula, open the editor's Data tab, add a Grouping and choose A text or date formula, for example monthname({date}). For your own chart, add the Custom visual widget and give it your page's https address.",
    hi: "Text ya date formula ke liye editor ke Data tab me Grouping add karo aur A text or date formula chuno, jaise monthname({date}). Apna chart lagane ke liye Custom visual widget add karke apne page ka https address daalo.",
  },
  {
    ask: ["Dashboard alert", "number badhne par batao", "chart alert kaise", "dashboard comment"],
    en: "Open a dashboard and press Alerts to be told when a number goes above or below a value, or Comments to leave a note for your team.",
    hi: "Dashboard kholo aur Alerts dabao taaki number upar ya neeche jaaye to pata chale, ya team ke liye Comments likho.",
  },
  {
    ask: ["Why is a widget missing in dashboard?", "widget left out", "dashboard widget nahi aaya", "widget khali hai", "template ke kuch widget nahi"],
    en: "Widgets for data that isn't set up in this workspace yet (for example no website or calls) are left out when you start from a template. Set up that source and add the widget again.",
    hi: "Template se banate waqt jis data ka setup is workspace me nahi hai (jaise website ya calls) uske widgets chhoot jaate hain. Wo source set karo aur widget dobara add karo.",
  },

  // ───────── Automations ─────────
  {
    needs: "campaigns:edit",
    ask: ["What can automation rules do?", "rule kya kar sakta", "automation kya hai", "rule actions", "rule se budget badhana"],
    en: "Rules check your campaigns on a schedule and can pause or activate a campaign, raise or lower its daily budget, or notify the team when conditions like ROAS, CPC, CTR, CPA or spend are crossed.",
    hi: "Rules campaigns ko schedule par check karte hain aur ROAS, CPC, CTR, CPA ya spend ki condition par campaign pause/activate, daily budget kam/zyada, ya team ko notify kar sakte hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["What is ask first in rules?", "ask me before applying", "ask first kya hai", "rule approve kaise kare", "waiting for your approval", "suggestion approve"],
    en: "With Ask me before applying on, a rule doesn't act by itself: its changes wait under Waiting for your approval on Automations, where you approve or dismiss them.",
    hi: "Ask me before applying on ho to rule khud kuch nahi karta: uske badlav Automations par Waiting for your approval me rukte hain, wahan approve ya dismiss karo.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I test a rule first?", "rule preview", "preview matches", "rule kis campaign par lagega", "rule dry run"],
    en: "In the rule editor press Preview matches to see which campaigns would be affected before you turn the rule on.",
    hi: "Rule editor me Preview matches dabao, rule on karne se pehle dikh jaayega kaunse campaigns par asar hoga.",
  },
  {
    needs: "campaigns:edit",
    ask: ["Create rule from text", "rule likh kar banao", "ai se rule", "describe the rule", "sentence se rule"],
    en: "In the rule editor use Describe the rule and let AI set it up: write it in words (for example pause when ROAS stays below 1.5 for 3 days), then check and save. It uses AI tokens.",
    hi: "Rule editor me Describe the rule and let AI set it up use karo: shabdon me likho (jaise ROAS 3 din 1.5 se kam ho to pause), phir check karke save karo. Isme AI tokens lagte hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I turn off a rule?", "rule band kaise kare", "rule pause", "rule delete", "rule off karna"],
    en: "On Automations flip the rule's switch off, or open it to delete it.",
    hi: "Automations par rule ka switch off karo, ya kholkar delete karo.",
  },
  {
    needs: "campaigns:edit",
    ask: ["What is budget optimizer?", "budget optimizer kya hai", "budget apne aap shift", "auto budget", "budget optimizer kaha hai"],
    en: "Automations → Budget optimizer checks daily which campaigns turn money into good leads most cheaply and moves daily budget toward them, inside the limits you set.",
    hi: "Automations → Budget optimizer roz dekhta hai kaunse campaigns sabse saste me achhi leads laate hain aur aapki limits ke andar daily budget unki taraf shift karta hai.",
  },

  // ───────── Alerts ─────────
  {
    ask: ["alert kis cheez ke aate", "alerts page kya hai", "alerts kaise dekhe", "mark as seen"],
    en: "The Alerts page lists everything alerted for this workspace: spend, delivery problems, rule actions, sync problems and the morning summaries. Mark as seen clears one.",
    hi: "Alerts page par is workspace ke saare alerts hain: spend, delivery problems, rule actions, sync problems aur morning summaries. Mark as seen se hata do.",
  },

  // ───────── Creatives ─────────
  {
    needs: "campaigns:edit",
    ask: ["How do I upload images?", "creative upload kaise kare", "image upload", "video upload", "creative library", "photo daalni hai"],
    en: "Open Creatives and press Upload, or drag files in. PNG, JPG, WebP, GIF, MP4, MOV and WebM work. Use them in the campaign builder on any platform.",
    hi: "Creatives kholo aur Upload dabao ya files drag karo. PNG, JPG, WebP, GIF, MP4, MOV aur WebM chalte hain. Inhe campaign builder me kisi bhi platform par use karo.",
  },
  {
    ask: ["What are tired ads?", "tired ads kya hai", "ad fatigue", "ad thak gaya", "ctr gir raha ad", "new variants"],
    en: "Tired ads are ads whose click-through has dropped since their first days. On Creatives or the campaign page, Make new variants writes fresh copy with AI that opens as a draft.",
    hi: "Tired ads wo hain jinka CTR shuru ke dino se gir gaya. Creatives ya campaign page par Make new variants AI se nayi copy likhta hai jo draft me khulti hai.",
  },
  {
    ask: ["What works in creative insights?", "creative insights kya batata", "kaunsa creative chal raha", "ad tags", "what works"],
    en: "Creative insights tags every ad with AI (hook, offer, format, people, colours, CTA, tone) and the What works tab shows how those tags affect your results.",
    hi: "Creative insights har ad ko AI se tag karta hai (hook, offer, format, log, rang, CTA, tone) aur What works tab dikhata hai ye tags results par kya asar daalte hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I track competitor ads?", "competitor ads kaise dekhe", "competitor add", "dusre ke ads", "ad library competitor"],
    en: "In Creative insights → Competitors add a competitor with its Facebook Page ID and countries (up to 25). They're checked daily; stored ads come only for EU countries, for others use the Ad Library links.",
    hi: "Creative insights → Competitors me Facebook Page ID aur countries ke saath competitor add karo (25 tak). Roz check hote hain; ads sirf EU countries ke save hote hain, baaki ke liye Ad Library links use karo.",
  },

  // ───────── Conversions ─────────
  {
    needs: "integrations:manage",
    ask: ["How do I set up Conversions API?", "capi setup", "conversions api kaise lagaye", "meta ko lead stage bhejna", "dataset connect"],
    en: "Open Conversions and follow Set up Conversions API: pick the Meta account and dataset, choose the event for each lead stage, confirm the privacy box, send a test and go live.",
    hi: "Conversions kholo aur Set up Conversions API follow karo: Meta account aur dataset chuno, har lead stage ka event chuno, privacy box tick karo, test bhejo aur live karo.",
  },
  {
    ask: ["Why send lead stages to Meta?", "conversions api ka fayda", "meta ko qualified lead kyu", "capi kyu chahiye", "better leads kaise"],
    en: "When Meta hears which leads became qualified or customers, it finds more people like them, so lead quality improves. Spam leads are never sent.",
    hi: "Meta ko pata chale kaunsi leads qualified ya customer bani, to wo unke jaise aur log dhoondta hai aur lead quality sudharti hai. Spam leads kabhi nahi bheji jaati.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I send conversions to Google Ads?", "google offline conversion", "google ads conversion bhejna", "gclid conversion", "google conversions"],
    en: "In Conversions fill the Google Ads card with the account and conversion action ID. It needs the Google click id from your tracked website.",
    hi: "Conversions me Google Ads card me account aur conversion action ID bharo. Iske liye tracked website se Google click id chahiye.",
  },
  {
    needs: "leads:manage",
    ask: ["Conversion events failed", "events failed retry", "conversion send fail", "meta event fail", "failed events"],
    en: "In Conversions → Events filter by Failed and open an event to see the response, then retry it, or press Retry failed to resend them all.",
    hi: "Conversions → Events me Failed filter lagao aur event kholkar response dekho, phir retry karo, ya Retry failed dabakar saare dobara bhejo.",
  },
  {
    needs: "integrations:manage",
    ask: ["What are ad audiences?", "custom audience", "customer list google", "audience banana", "lookalike list"],
    en: "Conversions → Ad audiences keeps lists of your best (or worst) leads up to date on Meta and Google, to target or exclude. Press New audience to make one.",
    hi: "Conversions → Ad audiences aapki best (ya kharab) leads ki lists Meta aur Google par update rakhta hai, target ya exclude karne ke liye. New audience se banao.",
  },

  // ───────── Offline sales ─────────
  {
    needs: "leads:manage",
    ask: ["How do I import offline sales?", "offline sales upload", "store sales import", "pos data upload", "excel sales upload"],
    en: "Open Offline sales → Import sales and upload a CSV or Excel export from your store, POS or billing software, map the columns and import. The same order number is never imported twice.",
    hi: "Offline sales → Import sales me store, POS ya billing software ka CSV/Excel upload karo, columns map karo aur import karo. Same order number dobara import nahi hota.",
  },
  {
    ask: ["How are offline sales matched?", "offline sale lead se kaise judi", "match rate kya hai", "sale match nahi hui", "offline roas"],
    en: "Each sale is matched by the strongest signal: order number or click id, phone or email, website visitor, or coupon. Matched sales are credited to the campaign that brought the lead.",
    hi: "Har sale sabse mazboot signal se match hoti hai: order number ya click id, phone ya email, website visitor, ya coupon. Matched sale us campaign ko credit hoti hai jisse lead aayi.",
  },

  // ───────── Site analytics ─────────
  {
    needs: "integrations:manage",
    ask: ["How do I add my website?", "website kaise add kare", "website tracking", "tracker code", "site analytics setup", "tracking code kaha"],
    en: "Open Site analytics, enter the website name and address and press Add website. Then in Install & goals copy the code and paste it into every page's head, or into Google Tag Manager.",
    hi: "Site analytics kholo, website ka naam aur address daalo aur Add website dabao. Phir Install & goals me code copy karke har page ke head me ya Google Tag Manager me paste karo.",
  },
  {
    needs: "integrations:manage",
    ask: ["How do I add a goal?", "goal kaise banaye", "thank you page goal", "conversion goal website", "website goal"],
    en: "In Site analytics → Install & goals press Add goal, name it and set the page or event (like a thank-you page or form_submit), then Save goals.",
    hi: "Site analytics → Install & goals me Add goal dabao, naam do aur page ya event set karo (jaise thank-you page ya form_submit), phir Save goals.",
  },
  {
    ask: ["Website data not coming", "site analytics khali hai", "visitors nahi dikh rahe", "tracker kaam nahi kar raha", "website visits zero"],
    en: "Check the tracking code from Site analytics → Install & goals is on every page of that website, and that a cookie banner isn't blocking it until visitors accept.",
    hi: "Check karo ki Site analytics → Install & goals ka code us website ke har page par laga hai, aur cookie banner accept hone tak use rok to nahi raha.",
  },
  {
    ask: ["What tabs are in site analytics?", "site analytics ke tabs", "heatmap kaha hai", "session recording", "funnel kaise dekhe", "form drop off"],
    en: "Site analytics has Overview, Live, Funnels, Clicks & scroll, Problems & speed, Ads & leads, Returning, Forms, Recordings, Experiments and Install & goals.",
    hi: "Site analytics me Overview, Live, Funnels, Clicks & scroll, Problems & speed, Ads & leads, Returning, Forms, Recordings, Experiments aur Install & goals hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I run an A/B test?", "ab test kaise kare", "a b testing", "split test website", "experiment kaise banaye"],
    en: "In Site analytics → Experiments press New test to show visitors different versions of a page, then Start. It shows which version brings more leads; each visitor always sees the same version.",
    hi: "Site analytics → Experiments me New test dabao, page ke alag versions dikhao, phir Start. Ye batata hai kaunsa version zyada leads laata hai; har visitor ko hamesha same version dikhta hai.",
  },

  // ───────── Landing pages ─────────
  {
    needs: "campaigns:edit",
    ask: ["How do I use my own domain for landing pages?", "landing page custom domain", "apna domain lagana", "landing page domain", "cname landing"],
    en: "In Landing pages → Your own domain add a domain like offers.yourbrand.com, point a CNAME at us and add the TXT record, then check it.",
    hi: "Landing pages → Your own domain me offers.yourbrand.com jaisa domain daalo, CNAME point karo aur TXT record lagao, phir check karo.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I unpublish a landing page?", "landing page band kaise kare", "page offline", "unpublish", "landing page hatana"],
    en: "Open the page in Landing pages and press Unpublish to take it offline.",
    hi: "Landing pages me page kholo aur Unpublish dabakar offline karo.",
  },
  {
    ask: ["What are abandoned forms?", "abandoned form", "form adhoora chhoda", "promote to lead", "form fill nahi kiya"],
    en: "Abandoned forms lists people who typed a number or email but didn't send the form. Call them back, or press Promote to lead to count one as a real lead.",
    hi: "Abandoned forms me wo log hain jinhone number ya email likha par form nahi bheja. Unhe call karo, ya Promote to lead dabakar asli lead banao.",
  },
  {
    needs: "campaigns:edit",
    ask: ["Phone OTP on landing page form", "otp verify form", "landing page otp", "phone verify lead", "fake number rokna"],
    en: "In the page builder, on the form block turn on Verify the phone number with a one-time code and choose how the code is sent.",
    hi: "Page builder me form block par Verify the phone number with a one-time code on karo aur code bhejne ka tareeka chuno.",
  },

  // ───────── Links & QR ─────────
  {
    needs: "campaigns:edit",
    ask: ["What are naming rules?", "naming rules", "utm naming convention", "link rules", "check ads utm"],
    en: "Links & QR codes → Naming rules sets how tags must be written; every link made there is cleaned to them and Check ads finds live ads that break them.",
    hi: "Links & QR codes → Naming rules me tags likhne ke niyam set hote hain; wahan bana har link unke hisaab se saaf hota hai aur Check ads niyam todne wale live ads dhoondta hai.",
  },
  {
    ask: ["How do I see QR scans?", "qr scan count", "qr kitni baar scan", "short link clicks", "qr scans per day"],
    en: "Open Links & QR codes → QR codes or Short links and open the link to see scans or clicks per day.",
    hi: "Links & QR codes → QR codes ya Short links me link kholo, har din ke scans ya clicks dikhte hain.",
  },

  // ───────── Agency work ─────────
  {
    needs: "approvals:send",
    ask: ["How do I send something for client approval?", "client approval kaise le", "approval bhejna", "creative approve karwana", "send for approval"],
    en: "Open Client approvals and press Send for approval to send creatives, ad copy, drafts, landing pages or budget changes. The client approves or asks for changes in their portal, which must be turned on first.",
    hi: "Client approvals kholo aur Send for approval dabao: creatives, ad copy, drafts, landing pages ya budget changes bhejo. Client portal me approve ya changes maangta hai; pehle portal on hona chahiye.",
  },
  {
    needs: "tasks:manage",
    ask: ["How do I add a task?", "task kaise banaye", "new task", "to do add karna", "client request task", "all clients ke tasks"],
    en: "Open Tasks and press New task. Client requests from the portal and changes asked on approvals also land there; My tasks shows yours across clients.",
    hi: "Tasks kholo aur New task dabao. Portal se client requests aur approvals par maange changes bhi wahin aate hain; My tasks me aapke saare clients ke tasks hain.",
  },
  {
    needs: "client_billing:manage",
    ask: ["How do I make a client invoice?", "client invoice kaise banaye", "invoice issue", "gst invoice", "payment record karna", "credit note"],
    en: "Open Client billing → Invoices, create or open a draft, edit the lines and press Issue. Issuing gives it the next number and locks it; corrections go on a credit note. Record payments on the invoice.",
    hi: "Client billing → Invoices me draft banao ya kholo, lines badlo aur Issue dabao. Issue karne par next number milta hai aur lock ho jaata hai; sudhaar credit note se. Payment invoice par record karo.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I log hours?", "time log entry kaise kare", "hours kaise dale", "kitna time laga", "time entry"],
    en: "Open Time log and add an entry with the hours you spent on this client. Your agency uses them to see what each client costs.",
    hi: "Time log kholo aur is client par lage hours ki entry daalo. Agency inse dekhti hai har client kitne ka padta hai.",
  },
  {
    needs: "client_health:view",
    ask: ["What is client health score?", "client health score kya hai", "health score", "client khush hai ya nahi", "nps feedback"],
    en: "Client health gives every client a 0-100 score with the reasons behind it, plus what clients say about you in feedback.",
    hi: "Client health har client ko 0-100 score deta hai, uske kaaran ke saath, aur clients ka feedback bhi dikhata hai.",
  },
  {
    needs: "client_health:view",
    ask: ["How do I make a meeting deck?", "meeting deck kaise banaye", "client presentation", "ppt banana", "monthly review deck"],
    en: "Open Meeting decks and press New deck for last month or quarter. Download it as PowerPoint to edit or PDF to send; shared decks show in the client portal under Reviews.",
    hi: "Meeting decks kholo aur pichle mahine ya quarter ke liye New deck dabao. Edit ke liye PowerPoint ya bhejne ke liye PDF download karo; shared decks portal me Reviews me dikhte hain.",
  },
  {
    needs: "tasks:manage",
    ask: ["What is change log for client?", "client ko kya badla dikhana", "change log hide", "change log entry"],
    en: "What we changed lists changes made for this client in plain words. Visible entries show in the client portal and client updates; you can hide an entry or add a reason.",
    hi: "What we changed me is client ke liye kiye badlav aasaan shabdon me hain. Visible entries portal aur client updates me dikhti hain; entry hide kar sakte ho ya reason jod sakte ho.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I make a media plan?", "media plan kaise banaye", "budget pacing", "pacing kya hai", "monthly budget plan"],
    en: "Open Media plan, pick the month and add lines with budget and dates. Pacing shows spend against an even daily pace and the month-end at this rate.",
    hi: "Media plan kholo, mahina chuno aur budget aur dates ke saath lines daalo. Pacing dikhata hai spend barabar daily pace ke mukable kaisa hai aur is raftaar se month-end kitna hoga.",
  },
  {
    needs: "workspaces:manage",
    ask: ["playbook kya hai", "client setup template", "playbook apply", "same setup dusre client"],
    en: "Playbooks save how you set up one client (drafts, rules, routing, pages and settings) and apply it to the next with their details filled in. Use Save from this workspace, then Apply.",
    hi: "Playbooks ek client ka setup (drafts, rules, routing, pages, settings) save karte hain aur agle client par unki details bharkar apply karte hain. Save from workspace, phir Apply.",
  },
  {
    needs: "workspaces:manage",
    ask: ["How do I onboard a new client?", "client onboarding link kaise bheje", "naya client add", "onboarding link", "client se access lena"],
    en: "Open Client onboarding and Add a client: it creates their workspace and checklist and gives you one branded link to send them. You then see what each client still has to do.",
    hi: "Client onboarding kholo aur Add a client karo: workspace aur checklist banti hai aur ek branded link milta hai jo client ko bhejna hai. Phir dikhta hai client ka kya baaki hai.",
  },
  {
    needs: "tasks:manage",
    ask: ["kiske paas kitna kaam", "team capacity", "overdue tasks team"],
    en: "Team workload shows who is working on what across all clients: open, overdue and unassigned tasks per person. Hours, capacity and cost are visible to owners and admins.",
    hi: "Team workload dikhata hai saare clients me kaun kis par kaam kar raha hai: har insaan ke open, overdue aur unassigned tasks. Hours, capacity aur cost Owner/Admin ko dikhte hain.",
  },
  {
    needs: "campaigns:edit",
    ask: ["How do I send client updates?", "client update email", "client ko weekly update", "client whatsapp update", "monthly goals client"],
    en: "Go to Settings → Client updates, add contacts and channels and turn on Send updates on a schedule. The app works out the numbers and AI writes the words; you can review each update before it goes.",
    hi: "Settings → Client updates me contacts aur channels daalo aur Send updates on a schedule on karo. Numbers app nikalta hai aur shabd AI likhta hai; jaane se pehle review kar sakte ho.",
  },

  // ───────── Client portal ─────────
  {
    needs: "org:update",
    ask: ["How do I set up the client portal?", "client portal setup", "portal chalu kaise kare", "client login portal", "portal custom domain"],
    en: "Go to Settings → Client portal, switch Portal is on, set name, colours and support details, add a custom domain, and turn on each workspace with the cards clients should see. Invite clients in Settings → Team with the Client role.",
    hi: "Settings → Client portal me Portal is on karo, naam, rang aur support details bharo, custom domain jodo, aur har workspace on karke clients ko dikhne wale cards chuno. Clients ko Settings → Team me Client role se invite karo.",
  },
  {
    ask: ["What does client see in portal?", "client ko kya dikhta", "client portal me kya dikhta", "client dashboard", "client requests portal"],
    en: "The portal shows a Dashboard, shared Dashboards, Approvals, Requests, What we changed and Reviews, only for workspaces the agency turned on. Clients can approve work and raise requests there.",
    hi: "Portal me Dashboard, shared Dashboards, Approvals, Requests, What we changed aur Reviews dikhte hain, sirf un workspaces ke jo agency ne on kiye. Clients wahan approve aur requests kar sakte hain.",
  },
  {
    ask: ["Client cannot log in to portal", "client login nahi ho raha", "portal login problem", "magic link", "email me a sign-in link"],
    en: "On the portal login the client can use a password or Email me a sign-in link; the link works once and expires in 15 minutes. The client must be invited with the Client role to a workspace shown in the portal.",
    hi: "Portal login par client password ya Email me a sign-in link use kar sakta hai; link ek baar chalta hai aur 15 minute me expire hota hai. Client ko Client role se us workspace par invite hona chahiye jo portal me on hai.",
  },

  // ───────── Developer API and activity ─────────
  {
    needs: "org:update",
    ask: ["How do I create an API key?", "api key kaise banaye", "developer api key", "looker studio connect", "power bi connect", "rest api"],
    en: "Go to Settings → Developer API → New key and copy it straight away; it's shown only once. Use it to pull campaigns and performance into Looker Studio, Power BI or your own tools. Needs a plan with the API.",
    hi: "Settings → Developer API → New key banao aur turant copy karo; ye sirf ek baar dikhti hai. Isse Looker Studio, Power BI ya apne tools me campaigns aur performance laao. API wala plan chahiye.",
  },
  {
    needs: "audit:view",
    ask: ["Who changed my campaign?", "kisne badla", "change history", "audit log", "kaun kya kiya", "activity log kaise dekhe"],
    en: "Open Activity log in the sidebar: every change in your organization, who did it and when.",
    hi: "Sidebar me Activity log kholo: organization ka har badlav, kisne kiya aur kab.",
  },
];
