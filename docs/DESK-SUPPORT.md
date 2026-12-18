# Support inside the app (Ashniva Desk)

Every signed-in screen has a **Support** button in the top bar. It opens a panel where a person can:

- **New ticket** – pick what it is about, write a title and what happened, choose how urgent it is, attach
  pictures / PDF / text (up to 5 files, 8 MB together; a screenshot can be pasted straight into the description).
- **My tickets** – see only their own tickets with the live status: **Pending** (received, assigned, waiting for
  you), **In progress** (being worked on, being tested, awaiting approval, fix scheduled), **Solved** (fixed and
  live, completed) or **Closed**. Opening a ticket shows the team's replies. It refreshes every 30 seconds.

The tickets themselves live in Ashniva Desk, where the support team works on them.

## How it is wired

```
browser ── /api/support/* ──▶ this app's API ── Bearer ask_… ──▶ Ashniva Desk  POST /support/tickets
                                   │                                          GET  /support/tickets/:id
                                   └── remembers whose ticket it is (table support_tickets)
```

- The Desk key (`ask_…`) stays on the server. The browser never sees it.
- "My tickets" is filtered by the signed-in user, so nobody sees another person's tickets.
- Only replies the team marks as visible to the client reach the app. Internal notes, assignee and routing never do.
- If Desk cannot be reached, the list shows the last status seen and says so.
- Code: `apps/api/src/modules/support.routes.ts`, `apps/api/src/lib/desk-support.ts`,
  `apps/web/components/support/support-button.tsx`, shared types in `packages/shared/src/support.ts`.

## What to do in Ashniva Desk (once)

1. **Products → Add product.** Code `ADS`, name `Ashniva Ads`.
2. In the product, set:
   - **Project** – the project whose team will receive these tickets (required; Desk refuses tickets without it).
   - **Support requester** – a Desk user of that organization (or of the project's client). Desk files every ticket
     under this person and keeps the real reporter's name and email on the ticket (required).
   - **Support enabled** – on. Pick the **support tier** you sell.
   - Leave *allowed sources* and *allowed work areas* empty (the app sends neither a source nor a module).
3. **Credentials → Create credential.** Copy the secret that starts with `ask_` — Desk shows it only once.
   Lost it? Rotate it in Desk and update the server.
4. Give the support team the usual ticket permissions so tickets show up in their queue (routing and SLA follow the
   project and tier).
5. To send a reply to the person: write a comment with **client visibility** on the ticket. Moving the ticket
   through Start → Resolve → Close changes what the person sees (Pending → In progress → Solved).

## What to do in this app (once per server)

1. Set in the API's environment (`.env`):
   ```
   DESK_API_URL=https://<your-desk-host>/api/v1
   DESK_SUPPORT_KEY=ask_<keyId>.<secret>
   ```
2. Apply the database change: `pnpm db:deploy` (adds the `support_tickets` table).
3. Restart the API. With either variable empty the Support panel says support is not switched on yet.

## When a person says "I get 'Support is not available right now'"

The real reason from Desk is in the API log (`Ashniva Desk refused the support request`). Usual causes: the product
has no project or no support requester, support is switched off for it, the tier does not allow tickets, or the key
was revoked or rotated.
