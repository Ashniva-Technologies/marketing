# AI Campaign Agent ("Ashniva") — poora plan

> Status: **plan, approval ka intezaar**. Mockup approve hone ke baad hi code shuru hoga.

## 1. Kya banana hai (ek line mein)

User chat mein simple bhasha mein bataye — *"Meta aur Google par Jaipur, Jodhpur mein Diwali offer, ₹50,000, leads chahiye"* — aur **Ashniva** (pyara AI chatbot) har connected platform par poora **Campaign → Ad set / Ad group → Ad** draft bana de, review dikhaye, aur approve hote hi sab jagah ek saath live kar de. Jahan platform ka API nahi hai, wahan **ready pack** de.

## 2. User ka safar (7 steps)

| # | Step | User kya dekhta hai | Andar kya hota hai |
|---|---|---|---|
| 1 | **Brief** | Chat box (type ya mic se bolo, Hindi/English/Hinglish). Example chips: "Leads chahiye", "Sales badhani hai", "Store visits". | AI brief ko structured `Brief` mein badalta hai. |
| 2 | **Sawaal** | Ashniva sirf zaroori cheezein poochti hai, chips ke saath: landing page/form? umar? kab tak? | Brief mein missing fields ki list; max 3–4 sawaal, baaki defaults. |
| 3 | **Plan card** | Platforms, budget split (donut), har platform ka structure, anumanit leads/CPL range, AI tokens ka andaza. "Badlo" / "Theek hai, banao". | Planner: connected accounts + `apiCreatable` + history (Lead ROI, CPL per platform) + media plan + min budgets. |
| 4 | **Building (animation)** | Har platform ka card: "Locations dhoondh rahi hoon → Audience → Copy likh rahi hoon → Images → Check". Tree node-by-node ugta hai. | Worker job; har step ka event live (SSE) aata hai. |
| 5 | **Review board** | Tree view (Campaign → Ad sets → Ads), har ad ka live preview, har choice ke paas "kyun?" ka chhota note, inline edit, "Ye ad dobara likho". | Saare drafts normal `CampaignDraft` hain — builder mein bhi khul sakte hain. Validation issues AI 2 rounds tak khud theek karti hai. |
| 6 | **Safety check** | Checklist: validation ✓, budget cap ✓, payment method (platform par) ⚠, client approval (agar chahiye), policy warnings. | `inspectDraft`, client approval gate, spend control, special ad category check. |
| 7 | **Launch** | "Paused mein banao" (default) ya "Live karo". Har platform ka status live; confetti 🎉. Baad mein: "24 ghante baad report bhejun?" | `launchDraft` har draft ke liye; ek fail ho to baaki paused rehte hain aur saaf message. |

**Jo platform API nahi deta** (Swiggy, Zepto, Naukri, Quora; Reddit jab tak builder nahi): Step 5 mein uska **Ready pack** card — har field ka bhara text, images (zip), targeting, step-by-step guide, "Copy" buttons, PDF download.

## 3. Kahan dikhega

- **Floating bubble** (neeche daayen, har page par): Ashniva ka chhota avatar. Click → chat sheet.
- **Poora page**: Sidebar → Manage → **AI Campaign Agent** (`/w/<id>/agent`) — badi chat + daayen taraf live plan/review board. Purani "runs" ki list.
- **Campaigns → Create campaign** par naya button: "AI se banwao".
- Phase 3: **WhatsApp** par voice note se brief.

## 4. Ashniva ka look aur animations (Peach Sorbet theme)

- Avatar: gol, peach gradient (#fde6dc → #b5482e), do aankhein jo blink karti hain, chhoti si muskaan. Halka sa "float" (upar-neeche).
- **Soch rahi hai**: teen dots bounce + aankhein idhar-udhar; message ke liye shimmer skeleton.
- **Likh rahi hai**: text typewriter ki tarah aata hai.
- **Building**: platform cards stagger mein aate hain, progress bar bharta hai, har step par ✓ pop; tree ki lines "draw" hoti hain.
- **Success**: confetti burst + avatar ki aankhein ^^ (khush).
- **Error**: avatar halka sa sir hilata hai, message laal nahi — narm peach-red card ke saath "Main theek kar deti hoon" button.
- `prefers-reduced-motion` par saare animations band.
- Library: abhi koi animation lib nahi hai; **`motion`** (framer-motion ka naya naam) jodenge — spring animations aur layout transitions ke liye. Chhote effects existing CSS keyframes (`rise`, `shimmer`, `draw`) se.

## 5. Technical design

### 5.1 Data (Prisma)
- `AgentRun` — `id, orgId, workspaceId, userId, status (BRIEF | ASKING | PLANNED | BUILDING | REVIEW | LAUNCHING | DONE | FAILED | CANCELLED), brief Json, plan Json, draftIds String[], packs Json, tokensUsed, error, createdAt, updatedAt`.
- `AgentMessage` — `runId, role (user|tara|system), kind (text|questions|plan|progress|review|launch), body Json, createdAt`.
- `AgentSettings` (per workspace) — `autoLaunchLimit` (default 0 = hamesha pooche), `startPaused` (default true), `defaultPlatforms`, `language`.

### 5.2 Shared (`packages/shared/src/campaign-agent.ts`)
- Zod schemas: `Brief` (goal, product, offer, platforms?, locations[], budget {amount, period}, dates, audience {age, gender, interests}, language, landing {url|createPage|leadForm}, tone), `AgentQuestion`, `AgentPlan` (platform allocations, structure per platform, forecast ranges, warnings), `AgentEvent` (step progress).
- Pure functions (unit-tested): `splitBudget(history, platforms, minimums)`, `missingQuestions(brief, context)`, `forecastRange(...)`.

### 5.3 Core (`packages/core/src/campaign-agent/`)
1. `parseBrief` — AI JSON (`meteredAiCall`, feature `agent.brief`) + rules.
2. `planCampaign` — eligible platforms = connected + `apiCreatable(setup) === true`; budget split from Lead ROI/CPL history (cold start: sensible defaults + platform minimums); structure (e.g. Meta: 1 campaign, 1 ad set per city-group, 3 ads; Google: Search + PMax/Demand Gen as fits).
3. `resolveLocations` — har platform ke `connector.searchTargeting` se; do jagah naam mile to Ashniva poochhe ("Jaipur, Rajasthan?").
4. `buildDrafts` — `pickSetup` + `newDraft` + **spec-driven AI fill for all field types** (current `fillAd` sirf copy bharta hai; naya filler budget, targeting, keywords, placements, schedule bhi bharega, har field spec ke `maxLength`/`min`/`max`/options se validate). Copy mein creative-insights guidance + brand kit. Images: library → brand kit → AI image (agar on).
5. `autoFix` — `validateDraft` issues → AI se theek (max 2 rounds) → bache issues review mein dikhte hain.
6. `buildPack` — non-API platforms ke liye ready pack (JSON + PDF).
7. `launchRun` — har draft par existing `launchDraft` (client approval gate, audit, structure sync sab wahi). Default paused; ek fail ho to baaki ko pause rakho, `AgentRun` mein per-platform result.

### 5.4 API (`apps/api/src/modules/campaign-agent.routes.ts`)
- `POST /agent/runs` (brief text/audio) · `POST /agent/runs/:id/answer` · `POST /agent/runs/:id/plan` (change plan) · `POST /agent/runs/:id/build` · `GET /agent/runs/:id` · `GET /agent/runs/:id/events` (**SSE**, naya — abhi repo mein streaming nahi hai) · `POST /agent/runs/:id/regenerate` (ek ad/ad set) · `POST /agent/runs/:id/launch` · `GET /agent/runs/:id/pack/:platform` (PDF/zip) · `GET/PUT /agent/settings`.
- Permissions: build ke liye `campaigns:edit`; launch ke liye wahi jo builder launch mein hai; settings ke liye Owner/Admin.

### 5.5 Worker
- Queue `campaign-agent`: `build` aur `launch` jobs; progress Redis pub/sub → SSE. Retry with backoff; token khatam ho to saaf ruk jaaye, kuch charge na ho.

### 5.6 Web
- `components/agent/`: `tara-avatar.tsx` (SVG + animations), `agent-bubble.tsx`, `agent-chat.tsx`, `question-chips.tsx`, `plan-card.tsx` (donut + allocations), `build-progress.tsx`, `review-board.tsx` (tree + previews, reuse builder previews), `ready-pack.tsx`, `launch-panel.tsx`, `confetti.tsx`.
- Page `app/w/[workspaceId]/agent/page.tsx`; bubble `app-shell.tsx` mein.
- Mic: browser `MediaRecorder` → API → existing `ai-audio` transcription (call tracking wala).

## 6. Safety (paise ka maamla)
1. **Kabhi bina approval live nahi** — default. `autoLaunchLimit` sirf Owner/Admin set kar sakte hain; uske upar hamesha pooche.
2. **Default paused** banta hai; "Live karo" alag click.
3. Workspace spend cap (B7) aur per-run budget cap; plan ka budget brief se zyada kabhi nahi.
4. Client approval gate (J4) jaisa hai waisa lagu.
5. Special ad categories (loan/credit, job, housing, politics): detect → warning + platform rules (targeting limits).
6. Har step audit log mein (`agent.run.*`), har launch "Humne kya badla" log mein.
7. AI tokens: shuru mein andaza, har step metered, khatam ho to ruk jaye.

## 7. Phases

| Phase | Kya | Done kab maana jaye |
|---|---|---|
| **P1** | Brief → sawaal → plan → **Meta + Google** drafts → review → launch (paused default). Floating bubble + agent page + animations + Ashniva avatar. | Demo account par ek brief se dono platforms ke drafts ban kar launch ho; tests green; browser check. |
| **P2** | Baaki saare API platforms (LinkedIn, Microsoft, Snapchat, Pinterest, X, Apple, Amazon, Taboola, Outbrain, Criteo, Trade Desk, Yahoo, Spotify) + Ready packs (Swiggy, Zepto, Naukri, Quora, Reddit) + mic voice brief + "ek ad dobara likho". | Har platform ke liye demo test; pack PDF. |
| **P3** | WhatsApp voice brief + preview/approve WhatsApp par; launch ke baad 24h/7d auto report; forecast mein industry/city benchmarks; Autopilot (limits ke andar). | — |

## 8. Testing
- Unit: `splitBudget`, `missingQuestions`, forecast, spec-driven filler (har field type), auto-fix loop.
- Integration (`test/integration/campaign-agent.int.test.ts`): demo connector par poora flow; tenant isolation; permissions; token khatam; ek platform launch fail; paused default; client approval gate.
- Web: chat, chips, plan card, review board; reduced-motion.
- Browser check tester par.

## 9. Risks / jo humare haath mein nahi
- Platform API access approvals (Meta advanced access, Google Standard token, X form, Pinterest Standard).
- Payment method platform par user ka hona chahiye.
- Platform ad review (minutes–24h).
- AI galti kar sakti hai → isliye review board + "kyun?" notes + paused default.
- Video creative AI se nahi (upload hi).
