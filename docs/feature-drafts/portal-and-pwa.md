# Draft: White-label client portal aur PWA + push notifications

Ye `docs/FEATURES.md` mein jodne ke liye draft hai (usi format mein). Suggested jagah: **G4** (Client aur paisa bachana) aur **D7** (Reports, alerts, automation).

---

### G4. White-label client portal (agency ke apne domain par)
**Kya hai:** Har agency (org) apne clients ko ek portal de sakti hai jo agency ke apne domain par khulta hai (jaise `reports.agency.com`), agency ke logo, colours, favicon, app naam, email sender naam aur support contact ke saath. Client login karke sirf apne workspace(s) ka curated dashboard dekhta hai: spend, leads, CPL, Lead ROI, website summary, share-link wale website reports aur lead feedback — jo cards agency har client ke liye chune.
**Kahan milega:** Settings → **Client portal** (Owner/Admin, `org:update`). Client ke liye: `https://<agency ka domain>/` (login `/login`, email link `/magic`).
**Kaise kaam karta hai:**
- **Branding:** logo aur main colour Settings → Branding se; portal card mein app naam, accent colour, favicon (PNG/JPG, 512 KB tak), email sender naam, support email/link. Portal ka install manifest (`/api/portal/manifest.webmanifest`) bhi agency ke naam/colour/icon se banta hai.
- **Domain:** domain add karo → card do DNS records dikhata hai: `TXT _ashniva-portal.<domain>` = `ashniva-portal-verify=<token>` aur `CNAME <domain> → <app ka domain>`. **Check DNS** dabao → TXT mile to Verified. Ek org max 5 domains. Jo domain kisi aur org ne verify kar liya, wo koi doosra nahi le sakta (DNS proof ke baad bhi nahi).
- **Host se org:** request ka Host (web app API ko `X-Forwarded-Host` bhejta hai) batata hai kaunsa portal hai. Verified portal domain par API **sirf `/api/portal/*`** chalata hai — main app ke endpoints, `/api/auth/*`, doosre org ke share links sab 404. Web app (`proxy.ts`) us domain ke har page ko `/portal/*` par bhejta hai, isliye main app ke pages wahan render hi nahi hote.
- **Login:** password ya email link (15 min, ek baar, sirf usi host aur org ke liye). Sirf wahi log login kar sakte hain jo us org ke member hain aur kam se kam ek portal workspace dekh sakte hain; baaki sab ko "Incorrect email or password" (kaun client hai, ye pata nahi chalta). Rate limit: 100 tries/IP aur 10/email per 15 min. Agency **Send sign-in link** se client ko link bhej sakti hai.
- **Host-bound sessions:** portal session DB mein host + org ke saath save hota hai. Wo session sirf usi domain par chalta hai — doosre portal domain, main app (`/api/auth/me`, `/api/workspaces/...`) aur main app ka refresh, sab 401. Main app ka session portal par nahi chalta. Domain hataane par us domain ke saare sessions aur unused links band.
- **Kaun kya dekhe:** workspace portal mein tabhi jab agency use **on** kare; Client/Manager/Analyst sirf apne assigned workspaces, Owner/Admin (preview ke liye) sab portal-on workspaces. Cards: Ad spend, Leads, Cost per lead, Lead ROI, Website summary, Website reports (share link wale: overview, ads & leads, returning, forms, problems — recordings/live/lead details kabhi nahi), Lead feedback (naam/contact hidden, good/bad + note; team ka decision override nahi hota). Har card server par check hota hai, sirf UI par nahi.
- **Emails:** portal ke sign-in emails agency ke naam (sender display name, address wahi `EMAIL_FROM`), logo aur colour se jaate hain.
- **Plan gating:** portal `white_label` feature hai (Agency aur Trial). "Powered by Ashniva Ads" hatana **sirf Agency plan** par (trial par nahi). Plan lock / trial khatam → portal "isn't available".
- **TLS:** `GET /api/portal/tls-ask?domain=<naam>` sirf verified portal domain ke liye 200 deta hai. Caddy on-demand TLS isi se puchta hai (`deploy/Caddyfile` mein laga hai); nginx ke liye har domain par certbot (DEPLOY.md → "Client portal custom domains").
**Setup chahiye:** Agency/Trial plan; Settings → Branding mein logo/colour; domain ka DNS (TXT + CNAME); server par HTTPS (Caddy on-demand ya nginx + certbot); clients ko Settings → Team se **Client** role mein invite karke workspace assign karna. Email setup (warna sign-in link API log mein).
**Kaise test karein (local):**
1. Demo account (Agency plan) se login → Settings → **Client portal** → "Portal is on" on → Save.
2. Domain mein `acme.localhost` add karo → **Check DNS** (local par `.localhost` naam bina DNS ke verify ho jaate hain; production mein nahi).
3. "What each client sees" mein "Ashniva Retail" on karo, cards chuno.
4. Settings → Team se ek Client invite karo (log se link) aur "Ashniva Retail" assign karo.
5. Browser mein `http://acme.localhost:3100` (tester: `:3300`) kholo → agency branding wala login. Client ke email/password se login → sirf chuna hua workspace aur cards. "Email me a sign-in link" → API log mein `/magic?token=...` link.
6. Isolation check: wahi browser mein `http://acme.localhost:3100/w/<id>/overview` → portal ka 404 page; `http://localhost:3100` par portal session kaam nahi karta.
**Limits:**
- nginx par naye domain ka certificate manually (certbot) lena padta hai; Caddy par automatic.
- Portal sirf web hai; client ke liye push notifications nahi.
- Ek client do agencies ka member ho to har portal par alag login.
- Favicon file-based app icon ko client side par replace karta hai (page load ke turant baad).

### D7. Installable app (PWA) aur push notifications
**Kya hai:** Web app phone/computer par "app" ki tarah install hota hai (Add to Home Screen / Install), offline par saaf "You're offline" page, aur zaroori alerts push notification se — app band ho tab bhi.
**Kahan milega:** Browser ka Install button / Share → Add to Home Screen; Settings → **Notifications** → "Push notifications" card.
**Kaise kaam karta hai:**
- **Manifest** `/manifest.webmanifest` (naam, colours, icons 192/512 + maskable). Client portal ka apna branded manifest hai.
- **Service worker** `/sw.js`: sirf `/_next/static/*` (hashed build files) aur icons cache hote hain. **`/api/*` kabhi cache nahi**, pages bhi cache nahi (private data). Network na ho to page ki jagah `/offline.html`. Development mein worker asset caching ke bina register hota hai.
- **Push:** "Turn on for this device" → browser permission → subscription (endpoint + keys) server par user ke saath save. Ek user ke max 10 devices; device list se hata sakte hain; "Send a test".
- **Kaunse alerts push mein (per-type opt-in):** New lead, Lead assigned to you, Lead not followed up in time (SLA), Ads paused, Budget alerts, Unusual spend (anomaly). Pehli baar push on karne par sab on; switches se band/chalu. Digest, sync failure jaise baaki alerts push mein nahi jaate (bell/email/Slack mein rehte hain).
- **notify() ka naya channel:** jo bhi alert `notify()` se banta hai (in-app + email + Slack/webhook), uska type upar ke kisi push type se match ho to us user ke opted-in devices par push. Mapping: `lead.new`, `lead.assigned`/`lead_sla.assigned`, `lead_sla.missed`/`lead_sla.escalated`/`sla.*`, `site.ads_paused`/`campaign.paused`/`rule.paused`, `spend.budget_alert`/`spend.budget_reached`/`spend.billing_issue`, `anomaly.*`. **New lead** push Meta sync (sirf naye; 7 din se purane leads par nahi) aur CRM/website intake par jaata hai — sirf push, bell mein entry nahi; Owner/Admin aur us workspace ke Manager ko.
- **Protocol:** koi library nahi (`web-push` package installed nahi tha): VAPID JWT (ES256, RFC 8292) aur message encryption aes128gcm (RFC 8291) `node:crypto` se. Unit tests RFC 8291 ke Appendix A test vector se har step match karte hain. Push sirf jaane-maane push services (FCM, Mozilla, Apple, Windows) ko jaata hai (SSRF se bachav). 404/410 par device hat jaata hai, 10 baar lagatar fail par bhi.
**Setup chahiye:** Server `.env` mein `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto:) — API aur worker dono ko. Keys banane ka command DEPLOY.md → "Push notifications" mein. HTTPS (ya `localhost`). iPhone/iPad par pehle Home Screen par add karna (iOS 16.4+).
**Kaise test karein:**
1. Keys banao (DEPLOY.md wala `node -e ...` command), tester env mein daalo, API + worker restart.
2. Chrome mein app kholo (production build) → address bar ka Install icon → app install.
3. Settings → Notifications → "Turn on for this device" → Allow → "Send a test" → notification aaye; click par app khule.
4. Integrations → CRM & website leads se ek lead bhejo → "New lead" push. Switch "New lead" off karke dobara bhejo → push nahi.
5. DevTools → Network → Offline → page reload → "You're offline" page. Application → Cache Storage mein sirf static files, koi `/api/` nahi.
**Limits:** Asli phone par test nahi hua (unit tests RFC vectors se, integration tests nakli push service se). Push payload max ~3.9 KB. Client portal ke clients ke liye push nahi.

### Mobile layout
Leads inbox, Overview aur Alerts phone width (375px) ke liye check kiye: leads table mobile par card-style stack hoti hai; lambi email/alert title ab line tod deti hai, campaign column mobile par poori width, alert ke "Open / Mark as seen" ke tap area bade.

---

### Naye env vars
| Var | Kahan | Kaam |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | API + worker | Web Push keys (ek baar banao, badlo mat) |
| `VAPID_SUBJECT` | API + worker | `mailto:` ya `https:` contact (default `mailto:support@ashniva.com`) |
| `WEB_PUSH_EXTRA_HOSTS` | API + worker | Optional: aur push service hosts allow karna |
| `APP_HOSTS` | API + web | Optional: app ke extra host naam jo kabhi portal na maane jaayein |

### Checklist rows
| Feature | Status |
|---|---|
| White-label client portal (custom domain, branding, curated dashboard, host-bound sessions) | Ready (DNS/HTTPS setup ke saath) |
| Caddy on-demand TLS / nginx + certbot for portal domains | Partly verified (config docs se; asli domain par nahi) |
| PWA (install, offline page) | Ready |
| Web Push (VAPID + aes128gcm, per-type opt-in) | Needs real-device check (RFC test vectors pass) |
