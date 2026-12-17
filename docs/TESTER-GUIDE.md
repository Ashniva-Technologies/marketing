# Ashniva Ads — Tester guide

> Online copy (share karne ke liye): https://claude.ai/artifact/WtPJX18RFMR7a3iLPENvxj
> Ye guide developer ke Mac par chal rahi **test copy** ke liye hai (dummy data ke saath). Live site par ye demo logins aur dummy data nahi hain.

Ye guide batati hai ki Ashniva Ads ke har hisse ko kaise test karna hai. App ek test copy hai jismein pehle se dummy data bhara hai, isliye kuch bhi dabane se asli ads, paise ya clients par asar nahi padta.

## Shuruaat

**App kholne ka link:** <http://192.168.1.5:3300>

- Ye link sirf **usi Wi-Fi** par khulta hai jis par developer ka Mac hai. Mac on hona chahiye aur app chal raha hona chahiye. Link na khule to developer ko batao.
- Chrome ya Edge use karo. Mobile par bhi test karna hai to phone ko usi Wi-Fi se jodo.

**Login (demo account, sirf is test copy ke liye):**

| Kaun | Email | Password | Kya dekh sakta hai |
| --- | --- | --- | --- |
| Agency owner | demo@ashniva.com | Demo@12345 | Sab kuch |
| Admin | priya.sharma@example.com | Demo@12345 | Lagbhag sab kuch (sirf owner wali settings nahi) |
| Manager | rahul.verma@example.com | Demo@12345 | Dono workspaces ke campaigns aur leads |
| Analyst | sneha.iyer@example.com | Demo@12345 | Sirf dekhna (Ashniva Retail), badal nahi sakta |
| Manager | arjun.nair@example.com | Demo@12345 | Sirf Urban Threads |
| Client (portal) | client@example.com | Client@12345 | Sirf client portal (neeche dekho) |

Login ke baad upar-left mein agency **Ashniva Demo Agency** aur workspace **Ashniva Retail** chuno. Zyada dummy data isi workspace mein hai. Doosra workspace **Urban Threads** halka hai.

**Dummy data mein kya hai:**

- Meta, Google aur baaki ad platforms ke sample accounts, campaigns aur 30+ din ke numbers.
- Lagbhag 1,500 leads alag-alag status ke saath, ek demo LeadSquared CRM connection aur CRM se aayi leads.
- Website analytics, landing page, calls, WhatsApp chats, offline sales, short links, competitors aur GA4 data.
- Agency ka kaam: approvals, tasks, invoices, playbooks, media plan, NPS feedback, client updates aur onboarding.
- Ashniva AI Campaign Agent ke purane runs (plan, review aur launch result).

## Test kaise karein aur bug kaise batayein

Har section mein checklist hai. Har line karke dekho, jo theek chale use tick karo, jo na chale uska bug likho.

**Har screen par ye dekho:**

- Page bina error ke khule aur data dikhe (khali screen ya laal error nahi).
- Buttons kaam karein, save karne par message aaye aur page reload karne par badlav bana rahe.
- Galat cheez daalne par (khali field, galat email, minus number) saaf error message aaye.
- Mobile size par layout na toote (Chrome mein F12, phir phone icon).
- Dark mode mein bhi padhne mein aaye (neeche-left apne naam par click → Dark).

**Bug report mein ye likho:**

| Field | Kya likhna hai |
| --- | --- |
| Kahan | Page ka naam aur URL |
| Kya kiya | Step 1, 2, 3 |
| Kya hona chahiye tha | Expected result |
| Kya hua | Actual result, error ka text |
| Saboot | Screenshot ya screen recording |
| Device | Laptop / phone, browser |

**Dhyan rakho:** koi bhi campaign ya launch asli platform par nahi jaata, kyunki ad accounts sample hain. Email, WhatsApp aur SMS bhi asli logon ko nahi jaate.

## Account, team aur settings

Settings neeche-left apne naam par click karke milti hain. Sidebar mein Activity aur Integrations bhi hain.

- [ ] **Sign up:** logout karke naya account banao (koi bhi email). Email verify ka link developer ke log mein aata hai, inbox mein nahi.
- [ ] **Login / logout / password bhool gaye:** galat password par error aaye; "Forgot password" ka flow khule.
- [ ] **Team:** Settings → Team mein member invite karo, role badlo (Owner, Admin, Manager, Analyst, Client), hatao.
- [ ] **Workspaces:** Settings → Workspaces mein naya workspace banao, naam badlo, archive karo; upar-left switcher se badlo.
- [ ] **Profile:** naam, password, notifications ki settings save hon.
- [ ] **Branding:** logo aur rang badlo; client reports aur portal mein dikhe.
- [ ] **API keys:** naya key banao (sirf ek baar dikhti hai), hatao.
- [ ] **Billing aur AI tokens:** plan aur token balance dikhe. Payment asli nahi chalega (Razorpay test mode nahi laga).
- [ ] **Activity:** upar ke badlav (invite, role, settings) Activity log mein dikhein.
- [ ] **Integrations:** sab connection cards dikhein. Card par click karke page nahi khulta; kaam uske button (Connect) se hota hai. Sample connections "Sample" dikhayein. Leads abhi sirf Meta aur CRM/website se aati hain (Pinterest, Google waghera se nahi): ye bug nahi hai.

## Ads, campaigns aur Ashniva AI agent

Ad accounts sample hain, isliye campaign pause, budget badalna ya launch sirf is test copy mein hota hai.

- [ ] **Overview:** date range badlo (7, 30, 90 din); spend, leads, CPL ke cards aur graph badlein.
- [ ] **Campaigns:** list, filter, search; ek campaign kholo, pause/resume karo, daily budget badlo.
- [ ] **Create campaign:** Campaigns → New se Meta aur Google ka draft banao, galat fields par error aaye, draft save ho.
- [ ] **Ad formats:** har format ka preview khule.
- [ ] **Creatives:** images ki list, upload, tag; Creative insights mein "kya kaam kar raha hai" dikhe.
- [ ] **Spend & billing:** monthly limit set karo; limit paas aane par warning dikhe.
- [ ] **LTV & true ROAS:** sample Shopify store ke numbers aur graph dikhein.

**Ashniva AI Campaign Agent** (sidebar → AI Campaign Agent):

- [ ] Page khule: Ashniva ka chehra, "Namaste! Main Ashniva hoon" aur example chips.
- [ ] Neeche **Purane runs** mein demo runs kholo: ek Review par (plan card, budget split, review board, ad preview), ek Done (sab **Paused** bane), ek Failed ("Main theek kar deti hoon" button).
- [ ] Plan card par "Kyun?" aur budget slider dekho; total hamesha 100% rahe.
- [ ] Naya brief likho aur bhejo. Is test copy mein AI key nahi hai, isliye Ashniva chat mein "AI abhi is setup par chalu nahi hai" bolegi aur brief wapas box mein aa jaayega. Ye sahi behaviour hai.
- [ ] Kisi aur page (jaise Overview) par neeche-right Ashniva bubble dabao; chhoti chat khule aur "Poora page" kaam kare.
- [ ] Campaigns page par "AI se banwao" button agent page kholta ho.

## Leads, CRM, calls aur WhatsApp

- [ ] **Leads list:** platform tabs (Meta, Google, CRM & website), filters, search, date range; CSV export download ho.
- [ ] **Lead kholo:** status badlo (New → Contacted → Qualified → Won/Lost), value aur note daalo, owner assign karo; Activity mein dikhe.
- [ ] **Lead score:** har lead par score pill aur "likely worth" ke kaaran dikhein.
- [ ] **Lead ROI:** Leads ke andar ROI view mein platform aur campaign ke hisaab se cost per lead aur won dikhe.
- [ ] **Routing / speed to lead:** Leads → Routing mein rules aur members (away, working hours) badlo; SLA numbers dikhein.
- [ ] **Calls:** Leads → Calls mein answered/missed calls, duration aur AI score dikhein.
- [ ] **WhatsApp:** Leads → WhatsApp mein chats khulein. Reply bhejne par asli message nahi jaayega.

**CRM (Integrations → CRM sync, demo LeadSquared card):**

Demo card sirf sample data wali test copy mein hota hai. Kisi aur setup mein switches CRM connect karne ke baad hi dikhte hain.


- [ ] Card par switches dikhein: Send new leads, Bring back stages, Write changes back, **Bring in new LeadSquared leads**.
- [ ] Switch off/on karo; page reload ke baad bhi wahi rahe.
- [ ] Card par "(N brought in from LeadSquared)" aur **Log** mein IMPORTED / UPDATED entries dikhein.
- [ ] Leads → CRM & website tab mein CRM se aayi leads source "leadsquared" ke saath dikhein.
- [ ] Demo connection **Paused** hai, isliye "Sync now" ki jagah "Resume" dikhega. Resume karne par sync fail hoga kyunki ye asli CRM nahi hai. Ye bug nahi hai.

## Reports, alerts, automations, Ask AI aur measurement

- [ ] **Reports:** naya report banao, PDF aur CSV download karo, schedule set karo, share link kholo (logout karke bhi khule).
- [ ] **Alerts:** list dikhe; Settings → Alerts mein threshold badlo; snooze karo.
- [ ] **Automations:** naya rule banao (jaise "CPL 500 se upar ho to campaign pause karo"), "ask first" on karo; suggestions dikhein. Approve button tabhi aata hai jab koi suggestion ho ("Nothing to change" par nahi).
- [ ] **Ask AI** (upar-right): purani chat dikhe. Naya sawaal poochne par "AI set nahi" jaisa message aana sahi hai.
- [ ] **Conversions:** Meta aur Google destinations, events log aur late values dikhein.
- [ ] **Offline sales:** list dikhe; sample CSV upload karo, galat columns par error aaye.
- [ ] **Creative insights / competitors:** tags ka "kya kaam kar raha hai" aur competitor ads ki list.
- [ ] **GA4 + Search Console, "Why did this change?", marketing mix model:** Reports ke andar Search, Why aur MMM tabs mein data aur graphs dikhein.
- [ ] **Budget optimizer aur tired ads:** Automations → Budget optimizer aur Creatives mein suggestions dikhein; "Apply" sirf approval ke baad chale.

## Dashboards (Growth ya Agency plan)

- [ ] **Naya dashboard:** sidebar → Dashboards → New dashboard → template chuno (Client monthly report, Ads performance, Website & leads, Calls...) → editor khule. Jis source ka data nahi hai uske widgets chhut jaate hain aur note dikhta hai.
- [ ] **Editor:** widget drag karo, resize karo; keyboard se (Tab se widget chuno, arrows se move, Shift+arrows se resize); Cmd+Z undo; `?` dabao to shortcut sheet khule; Pages panel me page rename/reorder/duplicate.
- [ ] **Data:** Calculated field banao (jaise `{conversionValue} / {clicks}`), Custom grouping banao (campaign naam ke words se buckets) aur table me use karo. Galat formula par message aaye.
- [ ] **Publish aur history:** Publish karo (note ke saath); History me purana version restore karo; "Discard draft changes" try karo.
- [ ] **Viewer:** filters (date, platform, campaign) lagao, URL badle; widget menu me View as table, Download CSV, Download PNG. Phone par Filters sheet khule.
- [ ] **Share:** Share → Link banao (password aur expiry ke saath), private window me kholo; galat password par refuse, link band karo to "isn't available". Agency plan par Embed (allowed site daalo).
- [ ] **Client portal:** Share me "Show in the client portal" on karo; portal login me Dashboards tab dikhe, filters na hon.
- [ ] **Email schedule:** Schedule → weekly set karo, apna email daalo, **Send now** dabao. PDF wali email aaye. Send history me entry dikhe. (SMTP set hona chahiye.)
- [ ] **PDF:** public link ya portal se Download PDF; Hindi text bhi sahi dikhe.
- [ ] **Report se:** Reports → koi report kholo → Convert to dashboard; report jaisa tha waisa rahe, naya dashboard khule aur numbers report se milen.
- [ ] **Templates:** editor me Save as template, phir list page par "Your templates" se naya dashboard banao.

## Site analytics, landing pages aur Links & QR

- [ ] **Site analytics:** Overview, Live, Funnels, Clicks & scroll, Problems & speed, Forms, Recordings, Returning, Ads & leads ke tabs khulein aur data dikhe.
- [ ] **Attribution (sidebar → Site analytics → Ads & leads tab):** website add hone ke baad dikhta hai. Model badlo (first click, last click, data-driven); numbers badlein. Data-driven ke liye kam se kam 20 leads chahiye.
- [ ] **Experiments:** A/B test ki list aur result dikhe.
- [ ] **Install & goals:** tracker ka code copy ho; naya goal banao.
- [ ] **Landing pages:** page kholo, builder mein text badlo, publish karo, public link kholo, form bharo. Naya lead Leads mein aaye.
- [ ] **Links & QR codes:** UTM link banao, short link copy karke kholo (sahi page par jaaye), QR download karo, clicks ki ginti dikhe.
- [ ] **Galat link:** destination `https://evil.com` ya bina https wala URL daalo; error aaye.

## Agency operations aur client portal

In screens par Ashniva Retail ka dummy data hai. Urban Threads naya client hai, isliye wahan kam data hai.

- [ ] **Client billing:** invoices dikhein: September **Paid**, October **Overdue** (credit note ke saath), November **Partly paid**, December **Draft**. Draft kholo, line badlo, issue karo; PDF download ho; payment record karo.
- [ ] **Client approvals:** 5 items (pending, changes requested, approved). Ek approve karo, ek par comment likho.
- [ ] **Tasks:** board ke columns mein 17 tasks, kuch overdue. Task ko drag karke column badlo, comment likho, naya task banao.
- [ ] **Time log:** time entries dikhein; naya entry daalo.
- [ ] **Client health:** score "watch" aur uske kaaran dikhein; NPS feedback (7 jawab) dikhe.
- [ ] **What we changed:** client ko dikhne wala change log.
- [ ] **Meeting decks:** abhi koi deck nahi. **Generate** dabao; deck banne mein kuch minute lag sakte hain.
- [ ] **Media plan:** December plan, 2 versions, pacing graph.
- [ ] **Playbooks:** 2 playbooks; ek se naya campaign plan banao.
- [ ] **Team workload:** har member ka kaam aur capacity.
- [ ] **Client onboarding:** Retail complete, Urban Threads adhoora; naya onboarding link banao.

**Client portal (client ki nazar se):**

Portal ek alag address par khulta hai. Pehle apne computer ki hosts file mein ye line jodo (Windows: `C:\Windows\System32\drivers\etc\hosts`, Mac: `/etc/hosts`, admin access chahiye):

```
192.168.1.5 portal.ashniva.test
```

Phir <http://portal.ashniva.test:3300/login> kholo aur client login se andar jao.

- [ ] Dashboard par goals, media plan aur invoices ke cards dikhein.
- [ ] Approvals (5) mein ek approve karo; agency side par status badle.
- [ ] Requests mein naya request bhejo; agency ke Tasks board par aaye.
- [ ] Changes aur Reviews kholo; Reviews mein December ka NPS survey bharo.
- [ ] Invoices dekho aur PDF download karo.
- [ ] "Email me a link" dabao. Email asli nahi jaata, link developer ke log mein aata hai.

## Kya is copy mein test nahi ho sakta

Ye cheezein asli accounts ya keys ke bina nahi chalti. Inke error ya "setup nahi" message bug nahi hain.

| Feature | Kyun nahi chalega |
| --- | --- |
| Ashniva agent se naya campaign banana, Ask AI ke naye jawab, AI images | AI key nahi lagi |
| Asli Meta, Google, Reddit, Quora par campaign launch ya sync | Sample ad accounts hain |
| CRM sync (HubSpot, Zoho, Salesforce, LeadSquared) | Demo connection paused hai, asli CRM nahi |
| Email, WhatsApp, SMS, OTP, push notification ka asli message | Inke providers nahi lage |
| Payment (plans, AI tokens) | Razorpay keys nahi lagi |
| Calls ki live tracking (Exotel, Twilio) | Phone provider nahi laga |
| GA4, Search Console, Shopify, Meta Ad Library ka naya data | Asli accounts nahi jude |

In features ka dummy data dikhna aur screens ka theek khulna test karo. Asli flow developer asli keys lagakar alag se check karega.

**Ye bhi bug nahi hain (dummy data ki wajah se):**

- Reports → Search & GA4 par "No Google account connected yet" card dikhta hai, phir bhi neeche 60 din ka data hai.
- Marketing mix model ke result ajeeb lag sakte hain (zyada credit Snapchat ko), kyunki dummy leads sirf November se hain.
- Incrementality test ka result "No clear effect yet" hai.
- Meeting decks khali hain jab tak Generate na dabao.
- Site analytics mein "A site error happened 74 times" website ki dummy JavaScript errors ka data hai, app ka error nahi.
