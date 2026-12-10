# Ashniva Ads on Make (Integromat)

Make has no public app for Ashniva Ads yet; use Make's **Webhooks** and **HTTP** modules with the Developer API.
Every call needs the header `Authorization: Bearer ak_live_…` (Settings → Developer API, Agency plan).

## Instant triggers (REST hooks)

1. In a scenario add **Webhooks → Custom webhook**, create a hook and copy its address.
2. Subscribe it once (HTTP → Make a request, or curl):

   ```bash
   curl -X POST https://api.ashniva.com/api/v1/hooks \
     -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
     -d '{"target_url":"https://hook.eu1.make.com/…","event":"lead.created","source":"make"}'
   ```

   Events: `lead.created`, `lead.status_changed`, `lead.won`, `conversion.sent`, `alert.fired`. Add
   `"workspace_id"` to limit it to one workspace. The response has `id` (to unsubscribe) and `secret` (shown once).
3. Click **Redetermine data structure** in the webhook module and trigger an event (for example create a test
   lead), so Make learns the fields: `id`, `event`, `occurred_at`, `workspace_id`, `data.{…}`.
4. To stop: `DELETE /api/v1/hooks/<id>`. List them with `GET /api/v1/hooks`.

Deliveries are signed (`X-Ashniva-Signature: sha256=<HMAC of "<X-Ashniva-Timestamp>.<body>">` with the secret)
and retried for about 8 hours. A webhook answering `410` is unsubscribed.

## Polling triggers

HTTP → Make a request, scheduled: `GET /api/v1/events/lead.created?limit=50` (newest first). Each item's `id` is
stable, so use Make's deduplication on `id`.

## Actions

| Action | Request |
| --- | --- |
| Create lead | `POST /api/v1/workspaces/<workspace id>/leads` with `{ "name", "email", "phone", "status", "value", "campaign", "source", "gclid", "note", "id" }` — sending the same `id`, email or phone again updates the lead |
| Update lead status | `PATCH /api/v1/leads/<lead id>/status` with `{ "status": "WON", "value": 25000, "note": "…" }` |

Workspace ids: `GET /api/v1/me` lists them. Rate limit: 120 requests a minute per key.
