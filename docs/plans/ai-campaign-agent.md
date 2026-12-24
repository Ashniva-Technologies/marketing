# AI Campaign Agent ("Ashniva") — full plan

> Status: **plan, waiting for approval**. Code starts only after the mockup is approved.

## 1. What to build (in one line)

The user says in the chat in simple language — *"Diwali offer in Jaipur, Jodhpur on Meta and Google, ₹50,000, I want leads"* — and **Ashniva** (a cute AI chatbot) makes a full **Campaign → Ad set / Ad group → Ad** draft on every connected platform, shows it for review, and as soon as it is approved makes it live everywhere at once. Where a platform has no API, it gives a **ready pack**.

## 2. The user's journey (7 steps)

| # | Step | What the user sees | What happens inside |
|---|---|---|---|
| 1 | **Brief** | Chat box (type or speak into the mic, Hindi/English/Hinglish). Example chips: "Get leads", "Increase sales", "Store visits". | AI turns the brief into a structured `Brief`. |
| 2 | **Questions** | Ashniva asks only the necessary things, with chips: landing page/form? age? until when? | List of missing fields in the brief; max 3–4 questions, defaults for the rest. |
| 3 | **Plan card** | Platforms, budget split (donut), each platform's structure, estimated leads/CPL range, AI token estimate. "Change budget" / "Looks good, build it". | Planner: connected accounts + `apiCreatable` + history (Lead ROI, CPL per platform) + media plan + min budgets. |
| 4 | **Building (animation)** | A card for each platform: "Finding locations → Setting up the audience → Writing the copy → Choosing images → Running checks". The tree grows node by node. | Worker job; each step's event arrives live (SSE). |
| 5 | **Review board** | Tree view (Campaign → Ad sets → Ads), live preview of every ad, a small "Why?" note next to each choice, inline edit, "Rewrite". | All drafts are normal `CampaignDraft` — they open in the builder too. AI fixes validation issues by itself for up to 2 rounds. |
| 6 | **Safety check** | Checklist: validation ✓, budget cap ✓, payment method (on the platform) ⚠, client approval (if needed), policy warnings. | `inspectDraft`, client approval gate, spend control, special ad category check. |
| 7 | **Launch** | "Launch as paused" (default) or "Make it live". Each platform's status live; confetti 🎉. Later: "Should I send a report after 24 hours?" | `launchDraft` for every draft; if one fails the rest stay paused with a clear message. |

**For platforms that give no API** (Swiggy, Zepto, Naukri, Quora; Reddit until there is a builder): their **Ready pack** card in Step 5 — filled text for every field, images (zip), targeting, step-by-step guide, "Copy" buttons, PDF download.

## 3. Where it shows

- **Floating bubble** (bottom right, on every page): a small Ashniva avatar. Click → chat sheet.
- **Full page**: Sidebar → Manage → **AI Campaign Agent** (`/w/<id>/agent`) — a big chat + the live plan/review board on the right. A list of old "runs".
- A new button on **Campaigns → Create campaign**: "Build with AI".
- Phase 3: brief by voice note on **WhatsApp**.

## 4. Ashniva's look and animations (Peach Sorbet theme)

- Avatar: round, peach gradient (#fde6dc → #b5482e), two eyes that blink, a small smile. A gentle "float" (up and down).
- **Thinking**: three bouncing dots + eyes moving around; shimmer skeleton for the message.
- **Writing**: text appears like a typewriter.
- **Building**: platform cards come in staggered, the progress bar fills, a ✓ pops on each step; the tree lines "draw" in.
- **Success**: confetti burst + the avatar's eyes ^^ (happy).
- **Error**: the avatar shakes its head slightly, the message is not red — a soft peach-red card with a "Fix it for me" button.
- All animations are off with `prefers-reduced-motion`.
- Library: there is no animation lib now; we will add **`motion`** (the new name of framer-motion) — for spring animations and layout transitions. Small effects use the existing CSS keyframes (`rise`, `shimmer`, `draw`).

## 5. Technical design

### 5.1 Data (Prisma)
- `AgentRun` — `id, orgId, workspaceId, userId, status (BRIEF | ASKING | PLANNED | BUILDING | REVIEW | LAUNCHING | DONE | FAILED | CANCELLED), brief Json, plan Json, draftIds String[], packs Json, tokensUsed, error, createdAt, updatedAt`.
- `AgentMessage` — `runId, role (user|tara|system), kind (text|questions|plan|progress|review|launch), body Json, createdAt`.
- `AgentSettings` (per workspace) — `autoLaunchLimit` (default 0 = always ask), `startPaused` (default true), `defaultPlatforms`, `language`.

### 5.2 Shared (`packages/shared/src/campaign-agent.ts`)
- Zod schemas: `Brief` (goal, product, offer, platforms?, locations[], budget {amount, period}, dates, audience {age, gender, interests}, language, landing {url|createPage|leadForm}, tone), `AgentQuestion`, `AgentPlan` (platform allocations, structure per platform, forecast ranges, warnings), `AgentEvent` (step progress).
- Pure functions (unit-tested): `splitBudget(history, platforms, minimums)`, `missingQuestions(brief, context)`, `forecastRange(...)`.

### 5.3 Core (`packages/core/src/campaign-agent/`)
1. `parseBrief` — AI JSON (`meteredAiCall`, feature `agent.brief`) + rules.
2. `planCampaign` — eligible platforms = connected + `apiCreatable(setup) === true`; budget split from Lead ROI/CPL history (cold start: sensible defaults + platform minimums); structure (e.g. Meta: 1 campaign, 1 ad set per city-group, 3 ads; Google: Search + PMax/Demand Gen as fits).
3. `resolveLocations` — from each platform's `connector.searchTargeting`; if a name is found in two places Ashniva asks ("Jaipur, Rajasthan?").
4. `buildDrafts` — `pickSetup` + `newDraft` + **spec-driven AI fill for all field types** (the current `fillAd` fills only the copy; the new filler will also fill budget, targeting, keywords, placements and schedule, validating every field against the spec's `maxLength`/`min`/`max`/options). Creative-insights guidance + brand kit in the copy. Images: library → brand kit → AI image (if on).
5. `autoFix` — `validateDraft` issues → fixed with AI (max 2 rounds) → remaining issues show in review.
6. `buildPack` — ready pack for non-API platforms (JSON + PDF).
7. `launchRun` — the existing `launchDraft` on every draft (client approval gate, audit, structure sync all the same). Paused by default; if one fails keep the rest paused, per-platform result in `AgentRun`.

### 5.4 API (`apps/api/src/modules/campaign-agent.routes.ts`)
- `POST /agent/runs` (brief text/audio) · `POST /agent/runs/:id/answer` · `POST /agent/runs/:id/plan` (change plan) · `POST /agent/runs/:id/build` · `GET /agent/runs/:id` · `GET /agent/runs/:id/events` (**SSE**, new — there is no streaming in the repo yet) · `POST /agent/runs/:id/regenerate` (one ad/ad set) · `POST /agent/runs/:id/launch` · `GET /agent/runs/:id/pack/:platform` (PDF/zip) · `GET/PUT /agent/settings`.
- Permissions: `campaigns:edit` for build; for launch the same as in the builder launch; Owner/Admin for settings.

### 5.5 Worker
- Queue `campaign-agent`: `build` and `launch` jobs; progress Redis pub/sub → SSE. Retry with backoff; if tokens run out it stops cleanly and nothing is charged.

### 5.6 Web
- `components/agent/`: `tara-avatar.tsx` (SVG + animations), `agent-bubble.tsx`, `agent-chat.tsx`, `question-chips.tsx`, `plan-card.tsx` (donut + allocations), `build-progress.tsx`, `review-board.tsx` (tree + previews, reuse builder previews), `ready-pack.tsx`, `launch-panel.tsx`, `confetti.tsx`.
- Page `app/w/[workspaceId]/agent/page.tsx`; bubble in `app-shell.tsx`.
- Mic: browser `MediaRecorder` → API → existing `ai-audio` transcription (the one used by call tracking).

## 6. Safety (this is about money)
1. **Never live without approval** — default. Only Owner/Admin can set `autoLaunchLimit`; above it, always ask.
2. Created **paused by default**; "Make it live" is a separate click.
3. Workspace spend cap (B7) and per-run budget cap; the plan's budget is never more than the brief's.
4. The client approval gate (J4) applies as it is.
5. Special ad categories (loan/credit, job, housing, politics): detect → warning + platform rules (targeting limits).
6. Every step in the audit log (`agent.run.*`), every launch in the "What we changed" log.
7. AI tokens: estimate at the start, every step metered, stop if they run out.

## 7. Phases

| Phase | What | When is it done |
|---|---|---|
| **P1** | Brief → questions → plan → **Meta + Google** drafts → review → launch (paused default). Floating bubble + agent page + animations + Ashniva avatar. | On the demo account, drafts for both platforms are created from one brief and launch; tests green; browser check. |
| **P2** | All the other API platforms (LinkedIn, Microsoft, Snapchat, Pinterest, X, Apple, Amazon, Taboola, Outbrain, Criteo, Trade Desk, Yahoo, Spotify) + Ready packs (Swiggy, Zepto, Naukri, Quora, Reddit) + mic voice brief + "rewrite one ad". | Demo test for every platform; pack PDF. |
| **P3** | WhatsApp voice brief + preview/approve on WhatsApp; 24h/7d auto report after launch; industry/city benchmarks in forecasts; Autopilot (within limits). | — |

## 8. Testing
- Unit: `splitBudget`, `missingQuestions`, forecast, spec-driven filler (every field type), auto-fix loop.
- Integration (`test/integration/campaign-agent.int.test.ts`): the whole flow on a demo connector; tenant isolation; permissions; tokens run out; one platform launch fails; paused default; client approval gate.
- Web: chat, chips, plan card, review board; reduced-motion.
- Browser check on the tester.

## 9. Risks / what is not in our hands
- Platform API access approvals (Meta advanced access, Google Standard token, X form, Pinterest Standard).
- The payment method on the platform must be the user's.
- Platform ad review (minutes–24h).
- AI can make mistakes → hence the review board + "Why?" notes + paused default.
- No video creative from AI (upload only).
