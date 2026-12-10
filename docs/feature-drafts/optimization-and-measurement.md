# Optimization aur measurement (draft for FEATURES.md)

Branch `feature/advanced-phase6` · 10 Dec 2026.
Teen naye features: **Budget optimizer**, **Data-driven attribution (Markov, Shapley)** aur **Incrementality** (geo holdout tests + conversion lift studies).
Format `docs/FEATURES.md` jaisa hi hai; inhe wahan D aur F sections mein jodna hai.

---

### D7. Budget optimizer (budget auto-reallocation)
**Kya hai:** Har din dekhta hai ki kaunse campaigns paisa sabse sasti achhi leads mein badalte hain, aur daily budget kamzor campaigns se achhe campaigns ki taraf move karne ka plan banata hai — aapki limits ke andar.
**Kahan milega:** Sidebar → **Automations** → "Budget optimizer" card → `/automations/budget-optimizer`. Moves Automations ke "Waiting for your approval" panel aur Overview ki "today" list mein bhi dikhte hain.
**Kaise kaam karta hai:**
- Goal chuno: **Cost per qualified lead**, **Cost per won lead** ya **Won-value ROAS** (Lead ROI wale numbers: spend + lead status + lead value).
- Lookback (14–90 din, default 28) ka har din ka spend aur results liye jaate hain; naye din zyada weight paate hain (half-life default 7 din, yaani 7 din purana din aadha count).
- Har campaign ke liye diminishing-returns curve fit hoti hai: `results = a × spend^b` (b 0.2 se 1 tak; jitna zyada spend, har extra rupee utna kam laata hai). Agar budget kabhi badla hi nahi, to curve ka bend default 0.7 ki taraf kheencha jaata hai.
- Phir budget aise baanta jaata hai ki har campaign par "agla rupee" barabar kaam kare (equal marginal return). Matlab paisa worst se best ki taraf jaata hai.
- **Guardrails (limits):** total budget **fixed** (sirf move) ya **capped** (cap tak badh sakta hai, optional target: "result is se sasta ho tabhi paisa badhao" / ROAS goal mein "ROAS is se upar ho tabhi"); har campaign par **max % change per day** (default 20%); **min budget**; **excluded campaigns**; **allowed platforms**; **learning-phase protection**: pichhle N din mein edit hue (budget/status change Activity log mein, ya platform par edit, ya naya start, ya delivery "LEARNING") campaigns ko haath nahi lagta.
- **Minimum data:** campaign ko lookback mein kam se kam itna spend, itne din spend aur itne results chahiye (settings mein). Kam ho to "Too little data" aur campaign chhoda jaata hai.
- Ad-set level budget (Meta ABO) ya lifetime budget wale campaigns "No daily budget" dikhate hain, move nahi hote.
- **Ask first (default):** har move ek normal rule suggestion banta hai (wahi purana approval flow): Automations → Approve/Dismiss, ya optimizer page par per-move ya **Approve all / Dismiss all** (pehle cuts, phir increases). 7 din mein expire. Naya din ka plan purane waiting moves ko replace karta hai; settings badalne par waiting moves withdraw ho jaate hain.
- **Auto-apply:** sirf tab jab optimizer ki settings mein "Apply moves without asking" on ho. Tab moves seedha platform par connector se (`setCampaignDailyBudget`) lagte hain.
- **Audit:** har budget change Activity log mein `campaign.budget_changed` ke saath "Budget optimizer: <naam> (approved)" ya "(auto)". Optimizer create/update/delete, har plan (`budget_optimizer.proposed`), report aur fail bhi log hote hain. Team ko notification bhi jaata hai.
- **Before/after report:** pehla move lagne ke 7 din baad worker report likhta hai: 7 din pehle vs 7 din baad, har changed campaign ka cost per result / ROAS aur ek saaf verdict ("better" ya "not better, revert karne ka sochein").
- Worker `optimization-tick` har ghante: due optimizers (din mein ek baar, ~07:00 UTC) chalata hai aur due reports likhta hai.
**Setup chahiye:** Growth+ plan (`automation_rules`), `campaigns:edit` (dekhne ke liye `data:view`); leads par status (Qualified/Won) aur Won leads par value (ROAS goal ke liye); campaign-level daily budget.
**Kaise test karein:**
1. Integrations → Load sample data (sample Meta/Google campaigns aur leads).
2. Automations → Budget optimizer → **New optimizer** → goal "Cost per qualified lead", learning days 0, data minimums chhote rakho → Create.
3. **Run now** → "Plan of …" card mein moves (from → to, %, why) aur "Every campaign it checked" table.
4. Ek move ka ✓ dabao → Campaigns mein budget badla dikhe → Activity mein "Budget optimizer: … (approved)".
5. Approve all → status "Applied". Report 7 din baad aata hai (local par jaldi dekhna ho to developer test dekhe: `test/integration/budget-optimizer.int.test.ts`).
6. Settings mein "Apply moves without asking" on karke Run now → budgets seedha badlein, status "Applied", mode "Applied automatically".
**Limits:** Lead status/value baad mein bharti hai, isliye bilkul naye dinon ke results kam dikhte hain (recent weighting ise thoda bhaari bana deti hai); bahut naye campaigns ke liye minimums badhakar rakhein. Ek proposal ke sirf kuch moves approve kiye to total thoda badal sakta hai (isliye Approve all pehle cuts lagata hai). Curve fit simple hai (ek power curve per campaign), seasonality ya auction changes model nahi hote. Sample accounts par sab simulated.

### F9b. Data-driven attribution (Markov, Shapley)
**Kya hai:** 6 rule-based models ke saath do naye models jo aapke apne data se seekhte hain ki kis channel/campaign ko kitna credit mile.
**Kahan milega:** Site analytics → Ads & leads → "Credit across every visit" → model picker mein **Data-driven (Markov)** aur **Data-driven (Shapley)**. Client share link par bhi.
**Kaise kaam karta hai:**
- Paths: har lead ke pehle ke visits (converting paths) **aur** us period mein site ke woh visitors jo lead nahi bane (non-converting paths, site sessions se), Channels ya Campaigns ke hisaab se.
- **Markov (removal effect):** paths ko ek chain banate hain (start → channel → … → lead / no lead). Kisi channel ko hata kar dekhte hain lead ka chance kitna girta hai; jitna zyada girta hai, utna credit. Ek line: "a channel gets credit for the leads that would be lost if it were taken away."
- **Shapley:** har channel ka "fair share" — woh baaki channels ke har combination mein average kitna jodta hai. Combination ki value = agar sirf woh channels chalte to kitni leads aatin (non-converting paths se conversion rate). ≤10 channels par exact, usse zyada par 2,000 random orders se estimate (seeded, har baar same answer). Negative value 0 kar di jaati hai.
- Har lead ka credit uske path ke channels mein learned weights ke hisaab se baanta jaata hai, isliye Leads/Qualified/Won/Won value columns waise hi kaam karte hain.
- 24 se zyada campaigns hon to baaki "Other" mein jud jaate hain.
- **Minimum data guard:** kam se kam 20 traced leads aur 2 alag channels/campaigns. Kam ho to saaf message: "Data-driven models need at least 20 leads with tracked visits in this period; there are 5 so far…". Paths aur totals phir bhi dikhte hain.
- Math `packages/shared/src/data-driven-attribution.ts` mein (pure functions, hand-computed examples ke unit tests).
**Setup chahiye:** Site tracker + forms jinme email/phone aata hai (F8 jaisa), aur kaafi leads.
**Kaise test karein:** Site analytics → Ads & leads → model "Data-driven (Markov)" chuno. 20 se kam leads hon to message dikhe; zyada hon to "Learned from X paths that ended in a lead and Y that didn't" line aur table.
**Limits:** Non-converting paths sirf chosen date range ke visitors se (max 150,000 page views padhe jaate hain). Lead journey panel (F10) mein data-driven credit nahi dikhta, sirf rule-based.

### D8. Incrementality (geo holdout tests + conversion lift)
**Kya hai:** Attribution batata hai kisne lead ko chhua; incrementality batati hai ki ads na hote to kya woh lead phir bhi aati. Saaf verdict jaise: "Ads brought about 38% extra leads (range 21–55%)."
**Kahan milega:** Sidebar → **Reports** → "Incrementality" card → `/reports/incrementality`.
**Kaise kaam karta hai:**
- **Geo holdout test:** test regions (jahan ads band honge) aur control regions (jahan ads chalte rahenge) chuno — Indian states/cities ya countries. Campaigns, dates (7–90 din), metric (leads, qualified, won/sales, won value) aur comparison ke pehle ke din (default 28).
- Ads band kaise hon (3 options):
  - **Exclude the regions:** jahan platform API allow kare (connector `setCampaignLocationExclusions`), app test regions ko targeting se exclude karta hai; baaki ke liye exact manual steps (Meta Ads Manager / Google Ads mein kahan click karna hai, region names aur country codes ke saath).
  - **Pause the campaigns:** jo campaigns sirf test regions mein chalte hain, unhe test ke liye pause aur end par resume.
  - **I'll do it myself:** app kuch nahi badalta, sirf steps.
- Start future date ka ho to test "Starts soon" (SCHEDULED) rehta hai; worker usi din start karta hai aur last day ke baad khatam karke sab wapas on karta hai (paused → active, exclusions hataye). "Finish now" / "Stop and discard" bhi.
- **Measurement:** leads region ke hisaab se: lead form ke city/state/country fields (Bombay → Mumbai, MH → Maharashtra, city se state, Indian city/state se India), country ke liye phone code bhi. Site analytics mein visitor ki location store nahi hoti, isliye sirf leads use hote hain. Bina location wali leads alag ginti mein dikhti hain.
- **Estimate:** difference-in-differences — har group ka test ke dauraan daily level uske apne pehle ke level se compare (during ÷ before); lift = control index ÷ test index − 1. Range: bootstrap (2,000 baar din resample, 95%). Kam data par message ("Too few leads before the test…").
- Chart: dono groups ka daily level (1.0 = pehle ka normal din), test start par dotted line.
- **Conversion lift studies (Meta):** Meta Conversion Lift ke results haath se (lift %, range, extra conversions, ya test/holdout conversions + sizes) ya **CSV import** se. Groups diye hon to lift aur range khud nikalte hain (Poisson rate ratio). Har study ke saath: platform ne us period mein kitne conversions attribute kiye (synced metrics), Leads mein us platform ki kitni leads, aur "About 6 in 10 conversions the platform claimed were truly extra."
- Sab audit: test create/start/complete/cancel, `campaign.locations_excluded` / `campaign.locations_restored`, `campaign.paused`/`activated` ("Geo test: …"), studies create/import/delete.
**Setup chahiye:** `campaigns:edit` (start/stop, studies), dekhne ke liye `data:view`; lead forms mein city/state/country field (Meta Instant Forms ke standard "city"/"state" questions chalte hain).
**Kaise test karein:**
1. Sample data load karo (sample leads mein city hoti hai).
2. Reports → Incrementality → **New geo test** → Regions "Cities" → test: Pune, control: Mumbai (suggestion chips mein leads count dikhta hai) → ek sample campaign → "Exclude the regions" → Save.
3. Test kholo → **Start test** → "Regions excluded by the app" (sample par simulated). Result: pehle ke din kam hon to message.
4. **Finish now** → "Switched back on" aur final verdict.
5. Lift study: **Add study** → lift 38, range 21–55, extra conversions 380, attributed 1000 → table mein "About 4 in 10…". Ya CSV import.
**Limits:** Asli Meta/Google connectors mein location exclusion abhi API se nahi lagta (sirf sample connector mein); un par "Exclude" chunne se exact manual steps milte hain. Regions ki pehchaan lead form ke fields par tiki hai. Test aur control regions milte-julte hone chahiye; app ye check nahi karta. Meta lift study API se import nahi hota (manual/CSV).

### H4 mein naya job
| Job | Kab |
|---|---|
| optimization-tick (budget optimizers, 7-din reports, geo tests start/end) | 60 min |

### Checklist mein jodna
| Feature | Status |
|---|---|
| Budget optimizer (ask-first + auto-apply + before/after report) | Ready (sample par simulated) |
| Data-driven attribution (Markov, Shapley) | Ready |
| Geo holdout tests | Partly verified (sample connector par exclude/pause; asli platforms par manual steps) |
| Conversion lift study import | Ready |
