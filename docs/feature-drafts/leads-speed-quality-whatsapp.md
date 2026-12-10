# Draft: Speed to lead, Fake/spam lead detection aur WhatsApp inbox (CTWA)

Ye `docs/FEATURES.md` mein jodne ke liye draft hai (usi format mein). Suggested jagah: **C** (Leads) section mein C1 ke baad.

---

### C-SPEED. Speed to lead: routing, instant reply, SLA alerts
**Kya hai:** Naya lead aate hi sahi insaan ko mil jaata hai, lead ko turant WhatsApp/email reply jaata hai, aur agar koi time par call na kare to alert aur phir manager tak escalation. Har member aur campaign ka "kitni jaldi contact kiya" dikhta hai.
**Kahan milega:**
- Leads → **Routing and speed to lead** card (`/w/<id>/leads/routing`): settings, rules, members, WhatsApp number.
- Leads → kisi platform ki list → **Speed to lead** card (median, % within SLA, by member, by campaign, sabse lamba wait).
- Lead panel → **Follow-up** box: Owner (badal sakte ho, ya "Run the routing rules"), First contact, Instant reply ka haal, **Mark contacted**.
- Lead list mein "Owner" filter (koi member ya "Nobody yet").
**Kaise kaam karta hai:**
- **Har intake path par chalta hai:** Meta sync, CRM/website webhook (C3), landing page forms, Google lead form webhook, call tracking (naye number se call). Sirf **fresh** leads (24 ghante ke andar) aur jo spam nahi hain.
- **Rules:** upar se neeche; pehla matching rule owner chunta hai, apne members mein **round-robin**. Conditions: platform, campaign, source, region (city/state/country/pincode), form, ya koi form answer; "is" ya "contains"; saari conditions match honi chahiye. Bina condition wala rule = sab leads (catch-all). Max 30 rules.
- **Members:** Away (leads nahi lega), **cap** (itne New/Contacted leads ke baad skip), **working hours** (din + time, workspace timezone mein; raat ki shift bhi chalti hai). Pehle on-shift members, koi na ho to baaki free members. Members = Owner, Admin aur is workspace ke Manager.
- Owner ko in-app notification (`lead_sla.assigned`) jisme lead ka direct link (`?lead=`).
- **Instant reply:** WhatsApp approved template (naam + language, optional `{{1}}` = first name), aur/ya email (subject/body mein `{{name}}`). Har lead ko ek hi baar. Form par WhatsApp ke liye "No" ho to nahi jaata; "Only with a yes" on karo to sirf "Yes" wale ko. Error lead par save hota hai (panel mein dikhta hai). Instant reply ko first contact nahi maana jaata.
- **SLA:** steps (default 5, 15, 60 min). Pehla step miss → owner ko `lead_sla.missed`. Agle steps (ya owner hi na ho) → "Escalate to" wale log, warna Owner/Admin/Managers ko `lead_sla.escalated` (email bhi). Worker har minute check karta hai, har step ek hi baar.
- **First contact** in sab se lagta hai: status NEW se aage badla (app mein), call log hua (answered call), WhatsApp reply bheja, CRM se stage aage aaya, ya "Mark contacted". Pehla hi save hota hai.
- **Metrics:** median minutes (arrival → first contact) aur % within first SLA step; jo lead abhi bhi step ke baad wait kar raha hai wo "missed" gina jaata hai.
**Setup chahiye:** `leads:manage` (Owner/Admin/Manager) settings, rules, assign ke liye; dekhne ke liye `data:view`. WhatsApp reply ke liye neeche WhatsApp number connect. Email ke liye mailer env (na ho to email sirf log hota hai). Worker chalna chahiye (`lead-sla-tick` har 60s). Alerts ke liye Settings → Notifications mein **Speed to lead** group (opt-in) on karo agar Slack/WhatsApp channel par bhi chahiye.
**Kaise test karein:**
1. Routing page → "Assign new leads automatically" on → Save → rule banao (no condition, 2 members).
2. C3 ki API key se 3 leads bhejo (`POST http://localhost:4210/api/inbound/leads`) → list mein Owner alternate hota dikhe, owner ko notification.
3. SLA on, steps `1, 2` → 1-2 min ruko (worker chalu) → bell mein "not contacted in 1 min", phir escalation.
4. Lead panel → status Contacted → Speed to lead card mein median aur % dikhe.
**Limits:** Purane leads (24 ghante se purane, jaise pehli sync) ko owner/SLA nahi milta. Email reply ke liye mailer config chahiye. Routing sirf naye leads par; purane ke liye panel mein "Run the routing rules".

### C-QUALITY. Fake / spam lead detection
**Kya hai:** Har aate lead ko **Valid / Suspicious / Spam** label, wajah (reasons) ke saath. Spam team ka time aur ad platform ki learning kharab nahi karta.
**Kahan milega:** Lead list (Status column ke neeche Suspicious/Spam badge), **Quality** filter ("Valid and suspicious" default, "Spam only", "Everything"), "N spam leads are hidden · Show spam" line; lead panel → Follow-up → label, reasons aur override dropdown.
**Kaise kaam karta hai:**
- Score 0-100 se: 25+ = Suspicious, 60+ = Spam. Checks:
  - Galat ya disposable email (mailinator, yopmail, …).
  - Galat phone (country code ke hisaab se length; repeated/running digits jaise 9999999999, 1234567890).
  - Wahi phone / email / IP address (hash, IP khud save nahi hota) "Repeat window" (default 24 ghante) mein baar-baar.
  - Gibberish naam (asdfgh) aur test values ("test", "abc").
  - Site analytics bot signal: form bina pageview ke, ya page khulne ke 3 second ke andar submit.
  - Form ka country workspace ke country se alag.
  - Phone OTP se verified (`verifiedPhoneAt`, landing page form) ho to score kam (trust).
- **Spam ka asar:** default list mein chhupa; **Lead ROI** se bahar; ad platforms ko **kabhi conversion nahi** jaata. Agar "Tell Meta about spam" on hai to wo Lost (bad lead, `Disqualified`) signal ki tarah jaata hai.
- **Manual override:** panel mein Valid/Suspicious/Spam chuno — baad ka automatic check ise nahi badalta ("Automatic check" chun kar wapas). Spam mark karne par queue mein pade events SKIPPED; wapas Valid karne par conversions phir queue. Audit log `lead.quality_changed`.
- Spam lead ko routing, SLA aur instant reply nahi milte.
**Setup chahiye:** Kuch nahi, apne aap chalta hai. Override ke liye `leads:manage`. Spam signal / repeat window: Routing page → "Routing, SLA and spam".
**Kaise test karein:** C3 API se lead bhejo `{"name":"asdfgh","email":"x@mailinator.com","phone":"1234567890"}` → list mein nahi dikhe, "1 spam lead is hidden" → Show spam → panel mein reasons → Valid karo → list mein wapas.
**Limits:** Phone check chhota validator hai (libphonenumber nahi), isliye kuch galat number valid dikh sakte hain. Bot signal sirf tab jab lead ka email/phone site analytics visitor se juda ho.

### C-WHATSAPP. WhatsApp inbox aur click-to-WhatsApp (CTWA) ads
**Kya hai:** WhatsApp Business number ke chats app mein: lead ke saath baat, CTWA ad se aaye logon ka apne aap lead banna (sahi campaign/ad ke saath), aur Meta ko CTWA conversions.
**Kahan milega:** Leads → **WhatsApp inbox** card (`/w/<id>/leads/whatsapp`): left mein chats (search, unread, ad ka naam), right mein thread. Lead panel → **Open chat**. Number connect: Routing page → **WhatsApp Business number**.
**Kaise kaam karta hai:**
- **Connect:** Phone number ID + permanent access token + Meta app secret (ya pehle se bana WhatsApp alert channel chuno, uska number/token use hoga). Meta se number check hota hai. Token/secret encrypted. **Callback URL** aur **Verify token** sirf ek baar dikhte hain → Meta app → WhatsApp → Configuration → Webhook mein paste, "messages" field subscribe. "New webhook address" se naya (purana band).
- **Webhook:** Meta ka GET verify (`hub.verify_token`) check; har POST par `X-Hub-Signature-256` app secret se HMAC check, galat ho to 401. Ek message ek hi baar save (wamid). Delivery status sent → delivered → read (peeche nahi jaata), failed ho to error.
- **Naya chat:** pehle se usi phone ka lead ho to chat usse jud jaata hai. Ad se aaya (referral) to naya lead: platform Meta, source `whatsapp`, form "Click-to-WhatsApp ad", ad `source_id` se hamare Ad/ad set/campaign se match, `ctwa_clid` save, pehla message aur ad headline form answers mein. Phir spam check + routing + SLA (instant reply nahi, kyunki banda khud likh chuka hai). Bina ad ke anjaan number = sirf chat, lead nahi.
- **Reply:** last incoming message ke 24 ghante tak free text; uske baad sirf approved template (naam, language, `{{1}}…` values). Lead ko pehli baar likhna = template. Reply bhejne par lead ka first contact "WhatsApp reply".
- **CTWA conversions:** lead par `ctwa_clid` ho to Meta ko event `action_source: "business_messaging"`, `messaging_channel: "whatsapp"`, `user_data.ctwa_clid` + `whatsapp_business_account_id` ke saath (phone/email nahi). Stage events: New → LeadSubmitted, Qualified → QualifiedLead, Won → Purchase (value ke saath); Contacted/Lost nahi jaate. Wahi outbox (E1) aur same dataset.
- Docs: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint , https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages , https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging
**Setup chahiye:** Meta app + WhatsApp Business Account + number, permanent (system user) token `whatsapp_business_messaging` ke saath. Connect ke liye `integrations:manage` (Owner/Admin); reply ke liye `leads:manage`; padhne ke liye `data:view`. Callback URL public HTTPS hona chahiye (local par ngrok/cloudflared). CTWA conversions ke liye Conversions (E1) mein Meta destination on.
**Kaise test karein:**
1. Number connect karo (test number bhi chalega) → Callback URL + Verify token Meta mein paste → Verify ho.
2. Apne phone se number par message bhejo → inbox mein chat, unread badge.
3. Reply likho → phone par aaye, tick sent/delivered/read.
4. Local bina Meta: `test/integration/whatsapp-inbox.int.test.ts` dekho — signed sample payload (referral ke saath) curl se bhejo (signature = `sha256=` + HMAC-SHA256(body, app secret)) → lead bane, Conversions page par LeadSubmitted (business_messaging).
**Limits:** Sirf text messages ka text dikhta hai (image/voice ka type). Template message ka text nahi dikhta, sirf naam. Ek workspace = ek number. Media bhejna abhi nahi.
