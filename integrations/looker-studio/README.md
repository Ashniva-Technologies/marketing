# Ashniva Ads — Looker Studio connector

A Looker Studio [Community Connector](https://developers.google.com/looker-studio/connector) (Apps Script) that
reads Ashniva Ads data with a **Developer API key** (Agency plan).

| Dataset | What a row is | API |
| --- | --- | --- |
| Campaigns by day (`campaign_daily`) | one campaign on one day: spend, impressions, clicks, conversions, value | `GET /api/v1/workspaces/:id/looker/campaign_daily` |
| Leads (`leads`) | one lead: day, platform, campaign, status, value. Contact details only with "Include lead contact details" | `GET /api/v1/workspaces/:id/looker/leads?include_pii=false` |
| Website traffic by day (`site_daily`) | one site, day, channel and UTM tags: page views, events, sessions, visitors | `GET /api/v1/workspaces/:id/looker/site_daily` |
| Lead ROI (`lead_roi`) | one campaign over the report's dates: spend, leads, won, revenue, ROAS | `GET /api/v1/workspaces/:id/looker/lead_roi` |

All four are read-only, limited to the key's organization, and paged with `page_size` (up to 5,000) and
`cursor` → `next_cursor`. Money is in the workspace currency when an exchange rate exists (`currency` column).
Rate limit: 120 requests a minute per key.

## Set up (your own deployment)

1. In Ashniva: **Settings → Developer API → Create key**. Copy the `ak_live_…` key (shown once).
2. Go to <https://script.google.com>, **New project**, name it "Ashniva Ads".
3. **Project settings → Show "appsscript.json"**. Paste [`appsscript.json`](./appsscript.json) and change
   `urlFetchWhitelist` (and `DEFAULT_BASE_URL` in `Code.gs`) if your API is not `https://api.ashniva.com`.
4. Replace `Code.gs` with [`Code.gs`](./Code.gs). Save.
5. **Deploy → Test deployments → Looker Studio → Head deployment ID → copy**, or **Deploy → New deployment →
   Add-on** for a versioned one.
6. In Looker Studio: **Create → Data source → Build your own** → paste the deployment id → authorize → paste the
   API key → enter the workspace id (from the app address `…/w/<workspace id>/overview`) and pick a dataset.

With [clasp](https://github.com/google/clasp): `clasp create --type standalone --title "Ashniva Ads"`, then
`clasp push` from this folder and `clasp deploy`.

## Test it locally

```bash
KEY=ak_live_…; WS=<workspace id>
curl -s -H "Authorization: Bearer $KEY" "http://localhost:4100/api/v1/me"
curl -s -H "Authorization: Bearer $KEY" "http://localhost:4100/api/v1/workspaces/$WS/looker/campaign_daily?from=2026-10-01&to=2026-10-31&page_size=2"
```

Apps Script can't reach `localhost`; to try the connector itself against a local API, expose it with a tunnel
(for example `cloudflared tunnel --url http://localhost:4100`) and put that address in "API address".

## Notes

- Visitors in `site_daily` are unique per day only; summing them across days counts returning people again.
- Contact details are off by default. Turning them on shows names, emails and phones to everyone who can view
  the report.
