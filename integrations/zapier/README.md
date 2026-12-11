# Ashniva Ads — Zapier app (Platform CLI)

Triggers (REST hooks, instant): **New Lead**, **Lead Status Changed**, **Lead Won**, **Conversion Sent**, **Alert Fired**.
Actions: **Create Lead**, **Update Lead Status**.
Auth: the organization's Developer API key (`ak_live_…`, Agency plan).

## How it works

- Turning a Zap on calls `POST /api/v1/hooks` with the Zap's hook URL and the event; turning it off calls
  `DELETE /api/v1/hooks/:id`. The response's `secret` is stored by Zapier as `subscribeData`.
- Ashniva's worker picks up new events every minute and POSTs them to the hook URL:
  `{ "id": "lead.created:<lead id>", "event": "lead.created", "occurred_at": "…", "workspace_id": "…", "data": { … } }`
  with `X-Ashniva-Timestamp` and `X-Ashniva-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">`.
- Failed deliveries are retried after 1, 5, 30 minutes, 2 and 6 hours. A `410 Gone` answer removes the
  subscription (what Zapier answers for a deleted Zap).
- The editor's "Test trigger" uses `GET /api/v1/events/:event` (recent events, newest first).

## Develop

```bash
cd integrations/zapier
npm install                  # zapier-platform-core
node --test test/            # definition checks without Zapier
npx zapier-platform-cli@19 login
npx zapier-platform-cli@19 register "Ashniva Ads"   # once
npx zapier-platform-cli@19 push
```

Point it at a local API with the connection's "API address" field and a tunnel
(`cloudflared tunnel --url http://localhost:4100`), since Zapier has to reach the API and the API has to reach
`hooks.zapier.com`.

## Verifying deliveries yourself (any receiver)

```js
const crypto = require("node:crypto");
const ok = (req, rawBody, secret) => {
  const ts = req.headers["x-ashniva-timestamp"];
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  return Math.abs(Date.now() / 1000 - Number(ts)) < 300 && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers["x-ashniva-signature"]));
};
```
