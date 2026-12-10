# Draft: Two-way CRM sync aur Predicted lead value

Ye `docs/FEATURES.md` mein jodne ke liye draft hai (usi format mein). Suggested jagah: **C** (Leads) section ke end mein, ya Integrations ke saath.

---

### C-CRM. Two-way CRM sync (HubSpot, Zoho CRM, Salesforce, LeadSquared)
**Kya hai:** Workspace ke naye leads apne aap CRM mein chale jaate hain (source, campaign, UTM, click ids aur hamara lead id ke saath). CRM mein jab stage badle ya deal ki value aaye, to wo wapas aakar lead ka status aur value update karti hai — bilkul waise jaise team ne app mein khud badla ho. Isliye Meta/Google ko conversions aur late values bhi apne aap jaati hain.
**Kahan milega:** Integrations → **CRM sync** card (Owner/Admin, `integrations:manage`). Har CRM ka alag box: Connect, Send new leads / Bring back stages switches, **Sync now**, **Stage mapping**, **Log**, Resume/Reconnect, Disconnect.
**Kaise kaam karta hai:**
- **Connect:** HubSpot, Zoho CRM, Salesforce sign-in (OAuth) se; LeadSquared mein Access key + Secret key + region (keys pehle LeadSquared se check hoti hain, phir encrypted save). Tokens bhi encrypted. Ek workspace mein har CRM ka ek connection.
- **Push (har 5 min, worker):** connect karne ke **baad** aaye leads hi jaate hain, 25 ek baar mein. Pehle CRM mein email/phone (aur hamara lead id) se dhoondha jaata hai — mil gaya to sirf link (LINKED), warna naya record (CREATED). Do leads ek hi CRM record par aayein to doosra "DUPLICATE" log hota hai, dobara nahi bhejte.
  - HubSpot: contact + `ashniva_*` custom properties (lead id, source, campaign, utm, gclid, fbclid) — connect par apne aap bante hain.
  - Zoho: Leads module; `Ashniva_Lead_Id` field ho to usme id.
  - Salesforce: Lead object; `Ashniva_Lead_Id__c` field ho to usme id.
  - LeadSquared: `Lead.CreateOrUpdate`; `mx_Ashniva_Lead_Id` field ho to usme id.
- **Pull (har 15 min, "modified since"):** CRM se pichhle cursor ke baad badle records aate hain. Record hamare lead se link, deal/contact id, hamare id, email ya phone se match hota hai. **Stage mapping** se CRM stage → New/Contacted/Qualified/Won/Lost; deal ka stage lead ke stage se upar maana jaata hai. **Value field** (default HubSpot `amount`, Zoho `Amount`, Salesforce Opportunity `Amount`; LeadSquared mein khud likhna, jaise `mx_Deal_Value`) lead ki value banti hai.
- **Same code path:** CRM se aaya har badlav wahi function (`changeLead`) chalata hai jo app mein status/value badalne par chalta hai: audit log (source = CRM ka naam), conversions queue, late value (Meta `-v` event, Google restatement).
- **Conflict:** latest change wins. Agar kisi ne app mein lead ko CRM ke badlav ke **baad** badla, to CRM ka purana badlav skip hota hai, Activity log mein `lead.crm_conflict` aur sync log mein CONFLICT.
- **Webhooks (jaldi update):** HubSpot (app ke webhooks, v3 signature check) aur Zoho (notifications, token + channel check, 6 din mein auto renew) — webhook aane par turant pull. LeadSquared webhook optional hai (custom header `X-Ashniva-Token`, secret sirf ek baar dikhta hai). Salesforce sirf polling.
- **Errors:** 5 baar lagatar fail → sync **Paused** + Owner/Admin ko alert (in-app + email, "sync failures" pref). Token/keys expire (AUTH) → turant "Reconnect needed". **Resume** se dobara chalu.
- **Plan:** Growth aur upar (`conversions_api` feature).
**Setup chahiye:**
- Server env (sirf jo CRM chahiye):
  - `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` — HubSpot public app. Redirect URL: `<web>/api/oauth/crm/hubspot/callback`. Webhooks: app settings mein contact aur deal property change subscriptions, target URL `<web>/api/inbound/crm/hubspot`.
  - `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` — Zoho API console mein "Server-based application". Redirect URL: `<web>/api/oauth/crm/zoho/callback`.
  - `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET` — Connected App / External Client App (PKCE on, scopes `api refresh_token`). Redirect URL: `<web>/api/oauth/crm/salesforce/callback`. Optional `SALESFORCE_LOGIN_URL` (default `https://login.salesforce.com`; sandbox ke liye `https://test.salesforce.com`).
  - LeadSquared ke liye koi env nahi.
  - `<web>` = `OAUTH_REDIRECT_BASE`, na ho to `WEB_URL`. Webhooks ke liye ye public HTTPS address hona chahiye.
- Worker chalna chahiye (jobs: `crm-tick` har 5 min, `crm-sync` per connection).
- Optional CRM custom fields (id ke liye): Zoho `Ashniva_Lead_Id`, Salesforce `Ashniva_Lead_Id__c`, LeadSquared `mx_Ashniva_Lead_Id`.
**Kaise test karein (local):**
1. Asli CRM ke bina: `pnpm exec vitest run --project integration test/integration/crm-sync.int.test.ts` (fake LeadSquared/HubSpot ke saath connect, push, pull, conflict, pause, webhooks).
2. LeadSquared trial account ho to: Integrations → CRM sync → LeadSquared → **Connect** → keys + region → Stage mapping kholo (suggestions bhari hongi) → Save.
3. Ek naya lead banao (Integrations → CRM & website leads ka test form) → **Sync now** → LeadSquared mein lead dikhe, Log mein CREATED.
4. LeadSquared mein us lead ka stage "Customer" karo (aur value field bharo) → **Sync now** → Leads inbox mein lead Won + value; Activity log mein source LeadSquared; Conversions on ho to Conversions log mein Won event.
5. Conflict: CRM mein stage badlo, phir app mein turant doosra status do → Sync now → app wala status rehta hai, Log mein CONFLICT.
**Limits:**
- App mein badla status/value CRM mein **wapas nahi** likha jaata (CRM → app hi). Push sirf naye leads ka hota hai.
- Connect se pehle ke leads nahi jaate (backfill nahi).
- Salesforce ke webhooks nahi (15 min polling). LeadSquared webhook ka payload padha nahi jaata, sirf pull trigger hota hai.
- Zoho notifications localhost par kaam nahi karte (Zoho ko public URL chahiye); polling chalti rehti hai.
- HubSpot ka v1 token endpoint Feb 2027 se deprecated hai; uske baad v3 par le jaana hoga.
- Salesforce REST docs pages (developer.salesforce.com) automation se khul nahi paaye; endpoints docs ke hisaab se likhe hain par asli org par test nahi hue. Koi bhi CRM asli account par test nahi hua (sab fetch mock).

### C-SCORE. Predicted lead value (lead scoring)
**Kya hai:** Har naye lead ko 0-100 score aur "likely worth" value milti hai, saath mein top 3 kaaran ("Phoned in", "Contacted within an hour", "Came from Meta ads"...). Model har workspace ka apna hai, uske Qualified/Won vs Lost leads se seekhta hai. Optional: ye predicted value early conversion ke roop mein Meta/Google ko bhej sakte hain taaki value-based bidding pehle se seekhe.
**Kahan milega:**
- Leads inbox: Status ke neeche chhota score pill (score · value). Lead sheet mein **Predicted value** section (score, bar, value, reasons).
- Conversions page → **Predicted lead value** card: model status (rule-based ya trained, kitne marked leads, AUC), kya seekha, **Retrain now**, aur "Send predicted value to ad platforms" switch.
**Kaise kaam karta hai:**
- **Features:** platform, source, campaign, kitne form fields bhare, email/phone hai ya nahi, pehla contact kitni der mein (audit log se), website behaviour (pages, return visits, intent score — SiteIdentity/SiteEvent se, email/phone hash match), call vs form, region (form fields se).
- **Model:** explainable logistic regression (L2), `packages/shared/src/lead-scoring.ts` mein pure code. Label: Qualified/Won = achha, Lost = bura; New/Contacted training mein nahi. Kam se kam 30 marked leads (aur har taraf 5) chahiye; usse kam ho to **rule-based** weights. 3 se kam baar dikhe feature ko weight nahi.
- **Value:** predicted value = score% × average Won value (pichhle 365 din, value > 0 wale Won leads). Won value na ho to sirf score.
- **Kab chalta hai (worker):** `lead-scoring-tick` har 10 min naye leads score karta hai; `lead-scoring-train` roz raat 02:30 (server time) har workspace ka model retrain karke open leads (90 din) rescore karta hai. **Retrain now** se turant (Manager aur upar).
- **Send predicted value (optional, default off):**
  - Meta: alag event naam (default `QualifiedPredicted`), event id `<lead>-PREDICTED`, ek lead par ek hi baar. Asli stage/value pehle aa jaaye to queued predicted event **Skipped**. Isse asli Qualified/Converted kabhi double count nahi hota.
  - Google: chuni hui stage (default Won) ki conversion **usi order id** (`<lead>-WON`) se early jaati hai (gclid zaroori). Baad mein asli Won aaye to naya conversion nahi banta; asli value aane par wahi order id restate hota hai (`adjust_order_id`).
  - Sirf New/Contacted leads, bina value ke, 7 din ke andar, score ≥ "Only scores of at least".
  - Conversions log mein "Predicted value" label aur event sheet mein badge.
- Settings change Activity log mein (`lead_scoring.settings_changed`).
**Setup chahiye:** Worker chalna chahiye. Achhe model ke liye team leads ko Qualified/Won/Lost mark kare aur Won par value daale. Predicted value bhejne ke liye Conversions (Meta aur/ya Google) on hona chahiye.
**Kaise test karein (local):**
1. Demo workspace kholo → Leads inbox → kuch leads par score pill dikhe (worker 10 min mein score karta hai; ya Conversions → Predicted lead value → **Retrain now**).
2. Kisi lead ko kholo → Predicted value section mein score aur reasons.
3. 30+ leads ko Qualified/Won/Lost mark karo (kuch Won par value) → **Retrain now** → card "Trained on your leads" dikhaye, average won value bhare.
4. Conversions on karke "Send predicted value to ad platforms" on karo → naya lead aane do (ya Retrain now) → Conversions log mein "Predicted value" wala event. Phir us lead ko Qualified karo → predicted event Skipped (agar abhi bheja nahi gaya tha).
5. Automated: `pnpm exec vitest run --project unit packages/shared/src/lead-scoring.test.ts` aur `pnpm exec vitest run --project integration test/integration/lead-scoring.int.test.ts`.
**Limits:**
- Google ko gaya predicted conversion lead ke Lost hone par wapas nahi liya jaata (retraction nahi).
- Score "pehle contact" ke liye status-change audit dekhta hai; call/WhatsApp jo app mein record nahi hue, wo nahi ginte.
- Training ek process mein chalti hai (5000 leads tak); bahut bade workspaces ke liye sampling nahi.
- Model har raat badal sakta hai, isliye purane leads ka score bhi badalta hai (sirf open leads rescore hote hain).
