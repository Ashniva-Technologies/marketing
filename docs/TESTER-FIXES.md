# Tester feedback (12-12-26): what was wrong and what changed

Source: the tester's 19 screenshots, plus our own pass over every page at phone width (390px) and a check of the installable-app (PWA) setup.

## Fixed in code (branch `fix/tester-feedback`)

| # | Where | Problem | Fix |
|---|-------|---------|-----|
| 1 | AI Campaign Agent (all screens) | Text was in Hinglish ("Ashniva kaise kaam karti hai", "Jawab bhejo", "Ho gaya!") | All agent screens, buttons, placeholders and screen-reader text are now English. The agent still replies in the user's own language. |
| 2 | Agent progress chips | Looked like buttons but did nothing | Now plain, non-clickable labels (default cursor, no text selection). |
| 3 | Reports | Saved reports and analysis tools were mixed together | Two clear sections: "Your reports" first, then "Analysis tools". |
| 4 | Workspaces | "includes up to 1 workspaces" (grammar); New workspace stayed clickable at the plan limit | Correct singular/plural. At the limit the button is disabled, a notice explains why, and owners get an Upgrade plan button. |
| 5 | Workspace switcher | "New workspace" did nothing when already on the Workspaces page | The dialog now opens every time. At the plan limit the item says so and goes to Billing. |
| 6 | Notifications | List could not be scrolled | Scrolls, and is capped to the window height on small screens. |
| 7, 8 | Client portal / Branding upgrade cards | Both said "Branding is on the Agency plan" | Each card names its own feature ("The client portal is on the Agency plan"). |
| 9 | Creative insights | "Tag ads" disabled with no reason | The reason is written under the button. |
| 10 | Search box | Showed "⌘K" on Windows/Linux | Shows "Ctrl K" there, "⌘K" on Mac. |
| 11 | Overview | 8 KPI cards laid out 6 + 2 | Even grid: 4 × 2 on desktop, 2 × 4 on phones. |
| 12 | "Why did this change?" | Same sentence shown twice; "AI isn't set up on this deployment" | Sentence shown once; clearer message about the AI key. |
| 14 | Plan cards | No hover state; "Talk to sales" did nothing without a mail app | Hover highlight. "Talk to sales" / "Contact us to switch" opens a dialog with the address, Copy and Open mail app. Same for AI token packs. |
| 15 | Billing page | "Choose a plan" banner shown on the page where you choose a plan | Banner hidden on Billing. |
| 17 | Workspaces → Archive | Disabled with no explanation | Shows "(your only workspace)". |
| 19 | LTV | No way to connect Shopify when only offline sales exist | Banner with Connect Shopify and Offline sales buttons. |

## Not a code bug

- **13. Google sign-in `redirect_uri_mismatch`.** Add these under Google Cloud Console → APIs & Services → Credentials → your OAuth client → Authorized redirect URIs (use your real public address):
  - `https://marketing.staging.ashniva.com/api/oauth/google/callback`
  - `https://marketing.staging.ashniva.com/api/oauth/google-export/callback`
  - `https://marketing.staging.ashniva.com/api/oauth/slack/callback` (only if Slack is used)
  The address must match `WEB_URL` / `OAUTH_REDIRECT_BASE` in the server `.env` exactly.

## Still open

- 16. Marketing mix model: only a few "Explain" choices. Needs product input on which to add.
- 18. Reports page tidy-up beyond the split in #3 (e.g. search and filters) is a feature, not a fix.

## Phone and web app (PWA)

- Every page was checked at 390px wide (55 pages). The only sideways overflow was the Links & QR codes tab bar; it now scrolls inside its own row.
- Manifest, 192/512/maskable icons, service worker, iOS home-screen tags and theme colours are all served correctly, so the app can be installed from Chrome (Android) or Safari → Share → Add to Home Screen.
- Installing needs HTTPS, which the staging domain has.
- Small tap targets exist on dense tables and switches (smaller than 44px); acceptable for now, worth a later pass.
