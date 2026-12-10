# Draft: AI copilot, Thake hue ads (creative fatigue) + AI variants, Recordings ka AI summary

Ye `docs/FEATURES.md` mein jodne ke liye draft hai (usi format mein). Suggested jagah: copilot **A3** (AI tokens) ke baad ya ek naya "AI" section; fatigue **B6** (Creatives) ke saath; recordings summary Website analytics ke Recordings wale hisse ke saath.

---

### AI1. AI copilot (workspace ke data se sawaal-jawaab)
**Kya hai:** Top bar ka **Ask AI** button ek chat kholta hai. English ya Hinglish mein poochho ("Is hafte Meta ka CPL kyon badha?") — jawab workspace ke apne numbers se aata hai: chhota text, highlight numbers, ek chhota chart, aur suggested actions (campaign pause, budget shift, alert banana) buttons ke roop mein.
**Kahan milega:** Har workspace page par top bar → **Ask AI** (sparkle icon). Sheet mein: example sawaal, "What it can read for you", **New chat**, **History** (sirf apni chats, delete bhi).
**Kaise kaam karta hai:**
- **Tool calling, SQL nahi:** model sirf hamare likhe 9 read-only tools maang sakta hai: `list_campaigns`, `ad_metrics` (date/platform/campaign/ad wise, pichhle period se badlav %), `leads_breakdown` (status/source/campaign/platform/day), `recent_leads`, `lead_roi`, `site_analytics`, `conversions_status`, `recent_alerts`, `creative_fatigue`. Har tool workspace ke andar hi query karta hai; doosre workspace ka campaign/site id diya to "No campaign with id … in this workspace". Args zod se check; galat args/unknown tool par error model ko wapas jaata hai, crash nahi.
- **Rounds:** ek sawaal par max 4 rounds, har round mein max 4 tool calls. Chart model nahi banata — server tool ke numbers se banata hai (`chartFrom` se kaunsa result).
- **Permissions:** har tool `data:view` maangta hai; `recent_leads` sirf `leads:manage` wale (Owner/Admin/Manager) ko, aur usme bhi sirf first name, status, platform, campaign, date, value — email/phone/poora naam/form answers kabhi model tak nahi jaate. Analyst/Client ko ye tool dikhta hi nahi. Error texts se emails/lambe numbers mask (`[email]`).
- **Alerts tool:** sirf poochne wale ki apni notifications.
- **Actions (ask-first):** model sirf suggest karta hai; server har suggestion check karta hai (campaign isi workspace ka, ACTIVE; budget shift dono campaign ek hi ad account par aur dono par daily budget; 5–50%). Button dabane par:
  - Pause / budget shift → existing **Automations → Suggestions** mein PENDING approval banta hai (chhupa hua inactive rule "AI Copilot suggestions" ke under). Shift = source par DECREASE_BUDGET + target par barabar rakam ka INCREASE_BUDGET (max budget cap ke saath). Approve karne par hi asli badlav.
  - Create alert → NOTIFY-only rule (email bhi) jo turant active hota hai; kuch pause/badalta nahi.
  - Sirf jisne sawaal poocha wahi, aur `campaigns:edit` + plan mein `automation_rules` ho tab. Audit log: `copilot.suggestion_queued`, `copilot.alert_created`.
- **History:** har user ki chats alag (`AiConversation` / `AiMessage`); doosra user (same workspace ka bhi) 404 paata hai. Follow-up par pichhle 6 turns bheje jaate hain.
- **Tokens/plan/limits:** `ai_assistant` plan feature; har AI round `chargeAiUsage` se feature key `copilot.chat` par katta hai; balance kam → 402 `AI_TOKENS_EXHAUSTED`; org locked → 402. 60 sawaal/user/din, 12 sawaal/10 min (burst), 1000 characters max.
**Setup chahiye:** AI key (Admin → API keys → AI), model wahi jo config mein default hai. Plan mein AI assistant + AI tokens.
**Kaise test karein:** Demo workspace → top bar **Ask AI** → "Is hafte Meta ka CPL kyon badha?" → jawab mein numbers, chart, aur "Send for approval" button. Button dabao → Automations → Suggestions mein dikhna chahiye. Analyst user se login karke dekho: action button ki jagah "A manager can approve this", aur "Recent leads" tool list mein nahi. Tests: `pnpm exec vitest run --project integration test/integration/ai-copilot.int.test.ts` (AI stub hai, asli API call nahi).
**Limits:** Actions sirf campaign level (ad-level pause ask-first flow mein nahi hai). Jawab streaming nahi — poora ek saath aata hai. Local par AI key nahi to button "not available" reason dikhata hai.

### AI2. Thake hue ads (creative fatigue) + "Make new variants"
**Kya hai:** Har ad ka daily data dekh kar pata lagata hai ki ad "thak" gaya (log kam click kar rahe hain) — "kab se" aur "kyon" ke saath. Phir AI se 3–5 naye headline / primary text / description (aur image idea) likhwa kar builder mein draft ke roop mein khol sakte ho.
**Kahan milega:** **Creatives** page ke upar **Tired ads** card; campaign detail page par (sirf us campaign ke ads); alert type **creative.fatigue** (Settings → Notifications mein "Tired ads (creative fatigue)").
**Kaise kaam karta hai:**
- **Detection (ACTIVE ads, pichhle 45 din):** sirf impressions wale din gine jaate hain; kam se kam 7 active din, aur last active din 3 din ke andar. Baseline = ad ke **pehle 3 din**, recent = **last 3 din**; dono mein 1000+ impressions, baseline mein 10+ clicks.
- Thaka hua maana jaata hai jab CTR baseline ka ≤ 70% ho **aur** saath mein koi signal: CPC +20%, cost per result +25%, ya frequency +25% (jahan platform reach deta hai — Meta se `reach` ab sync hota hai). CTR aadha ya usse kam ho gaya to akela bhi kaafi.
- **Since:** peeche ki taraf chalte hue wo pehla din jab se CTR line ke neeche hai (ek achha din beech mein chalta hai, do lagatar achhe din streak tod dete hain).
- **Reason** example: "CTR down 40% against its first 3 days (2.00% → 1.20%), cost per click up 67%, frequency up from 1.1 to 2.2."
- Worker har 6 ghante (`fatigue-tick`) sab workspaces check karta hai (locked orgs skip); page kholne par bhi max har 10 min refresh. Ad theek ho gaya to row band (clearedAt); dobara thaka to naya alert.
- **Alert:** ek tired stretch par ek hi baar, Owner/Admin/Manager ko, link Creatives page.
- **Variants:** AI ko purani copy + landing page title (tracked site ke events se, warna sirf tracked domain ka page fetch) jaata hai; lead data kabhi nahi. Platform ke builder spec se limits (jaise Google headline 30 / description 90, Meta 255 / 1024); limit se lamba text word boundary par kaata jaata hai, duplicates hatte hain. Feature key `creatives.variants`. Language: English / Hinglish / Hindi, optional direction.
- **Builder draft:** chune hue variants ka naya `CampaignDraft` — Meta jaise platforms par har variant ek alag ad; Google/Microsoft search (responsive ads) par sab headlines/descriptions ek ad mein. Ad account, objective aur final URL purane ad se. **Kabhi auto-publish nahi** — builder mein khulta hai, wahin se review karke publish.
**Setup chahiye:** Ads ka daily AD-level data (sync). Variants ke liye AI key + `ai_assistant` + `campaigns:edit`; draft ke liye `campaign_builder`.
**Kaise test karein:** Kisi ad ke liye 10–12 din ka AD-level data jisme last din CTR gire (ya demo data mein gira hua ad) → Creatives page par Tired ads card → **Make new variants** → 4, Hinglish → Write variants → 2 chuno → **Open in builder as draft** → builder draft ke saath khulega. Tests: `pnpm exec vitest run --project integration test/integration/creative-fatigue.int.test.ts` aur `--project unit packages/core/src/creative-fatigue.test.ts`.
**Limits:** Frequency sirf jahan reach aata hai (abhi Meta). Image sirf prompt text hai — image generate nahi hoti. Jin platforms ke builder ad mein text fields nahi (Shopify, Apple, Spotify jaise) un par variants nahi.

### AI3. Recordings ka AI summary
**Kya hai:** Session recording ke neeche **What happened** box: (1) is visitor ne kya kiya aur kahan atka, (2) "Why people leave <page>" — us page ke recent recordings mila kar log kyon chhod rahe hain.
**Kahan milega:** Website → Recordings tab → koi recording chuno → player ke neeche **Summarize visit** aur **Explain this page** buttons; English/Hinglish toggle.
**Kaise kaam karta hai:**
- **Facts, typed text nahi:** rrweb events se sirf ginti (clicks, scrolls, inputs, sabse lamba idle) — input events ka text padha hi nahi jaata (waise bhi masked hai). Site events se steps: pages, rage clicks (element selector), dead clicks, JS errors, form start/field/error/submit (sirf field ke naam), calls/WhatsApp. Labels se emails/lambe numbers mask.
- **Ek visit:** summary + 0–4 "stuck points". Cache per recording (`SiteReplaySummary`, kind `session`); language badalne par naya likha jaata hai.
- **Page:** last 30 din ke max 40 recordings jo us page par gaye — kitne wahin se nikle, median time, scroll, rage/dead clicks by element, errors, form ke kis field par ruke, device split. 2 sentence summary + 2–5 reasons + 1 fix. 24 ghante cache.
- **AI na ho to bhi chalta hai:** AI key/plan/tokens na hon ya AI fail ho, to plain rule-based summary (source "RULES") — error nahi. AI ho to feature keys `replay.summary` / `replay.pageSummary` par tokens katte hain.
- **Regenerate:** sirf Manager aur upar (`campaigns:edit`), ek minute mein ek baar (429). Dekhna `data:view` wale sab kar sakte hain. Site doosre workspace ki ho to 404.
**Setup chahiye:** Website tracking + Session replay on. AI summary ke liye AI key + `ai_assistant` + tokens (warna rules wala summary).
**Kaise test karein:** Recordings tab mein ek "Frustrated" recording kholo → **Summarize visit** → "Started the form but stopped at the …" jaisi lines. **Explain this page** → page ke reasons. Hinglish toggle karo. Tests: `pnpm exec vitest run --project integration test/integration/replay-summary.int.test.ts`.
**Limits:** Page summary recording ke last page (ya first page) par hota hai; path khud se chun nahi sakte UI mein. Sirf recordings wale visits gine jaate hain.
