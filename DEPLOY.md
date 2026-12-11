# Deploying Ashniva Ads

The product is four processes plus two data stores:

| Piece | What it is | Port |
| --- | --- | --- |
| web | Next.js app (pages + `/api/*` proxy) | 3100 |
| api | Express API | 4100 |
| worker | Background jobs (syncs, rules, scheduled reports) | — |
| migrate | Applies database migrations, then exits | — |
| PostgreSQL | Main database | 5432 |
| Redis | Job queue for the worker | 6379 |

Only the web app is public. It forwards `/api/*` to the API, so one domain serves everything, including OAuth callbacks (`https://<domain>/api/oauth/<platform>/callback`) and the Razorpay webhook (`https://<domain>/api/billing/webhook/razorpay`).

## Option A: one server with Docker (recommended)

Works on any Linux VPS with 2 vCPU / 4 GB RAM or more (the first image build wants ~10 GB free disk) (DigitalOcean, AWS Lightsail, Hetzner, Hostinger VPS…).

1. **Point your domain** (e.g. `ads.yourcompany.com`) to the server's IP with an A record.
2. **Install Docker** on the server: <https://docs.docker.com/engine/install/>.
3. **Get the code:**
   ```bash
   git clone https://github.com/Ashniva-Technologies/marketing.git ashniva && cd ashniva
   ```
4. **Create `.env`** with fresh random secrets (one command; it never overwrites an existing `.env`):
   ```bash
   sh deploy/make-env.sh ads.yourcompany.com you@yourcompany.com
   ```
   It copies `.env.example` and sets `NODE_ENV=production`, `DOMAIN`, `WEB_URL=https://<domain>`, `APP_HOSTS`, `POSTGRES_PASSWORD`, the JWT/OAuth secrets, `TOKEN_ENCRYPTION_KEY`, `SUPER_ADMIN_EMAILS` and push (VAPID) keys. To do it by hand instead, `cp .env.example .env` and fill in at least:
   ```bash
   NODE_ENV=production
   DOMAIN=ads.yourcompany.com
   WEB_URL=https://ads.yourcompany.com
   POSTGRES_PASSWORD=<long random string>
   JWT_ACCESS_SECRET=<openssl rand -hex 32>
   JWT_REFRESH_SECRET=<openssl rand -hex 32>
   OAUTH_STATE_SECRET=<openssl rand -hex 32>
   TOKEN_ENCRYPTION_KEY=<openssl rand -hex 32>
   SUPER_ADMIN_EMAILS=you@yourcompany.com
   ```
   `DATABASE_URL`, `REDIS_URL` and `API_URL` are set by `docker-compose.yml`; leave them as they are. Keep a copy of `.env` somewhere safe and never change `TOKEN_ENCRYPTION_KEY`: saved platform logins and admin-console keys are encrypted with it. In production the API refuses to start unless `WEB_URL` is a public `https://` address (login cookies are secure-only).
5. **Start everything.** Pick one:
   - **The server already runs nginx** (other sites on ports 80/443):
     ```bash
     docker compose up -d --build
     ```
     The web app listens on `127.0.0.1:3100` only (set `WEB_PORT` in `.env` if 3100 is taken). Add [deploy/nginx.conf](deploy/nginx.conf) as a site for your domain, reload nginx, then run `certbot --nginx -d <domain>` for HTTPS.
   - **Nothing else on ports 80/443:** let the bundled Caddy handle HTTPS:
     ```bash
     docker compose --profile caddy up -d --build
     ```
     Caddy gets a certificate for `DOMAIN` automatically.

   The first build takes a few minutes.
6. **Create your admin account:** open `https://<domain>/signup` and sign up with the email you put in `SUPER_ADMIN_EMAILS`, then click the verification link we email you. Admin rights (and free access for your own organization) only apply once that address is verified, so nobody else can claim them by signing up first. If email isn't set up yet, the link is in the API log (`docker compose logs api | grep verify-email`). You then have **Admin** in the sidebar.
7. **Add keys and prices in the app:** Admin → *API keys & integrations* (Meta, Google, …, AI, Razorpay, Resend) and Admin → *Plans & pricing*. Each card shows the redirect URL to register with that platform.

Updating to a new version:
```bash
git pull
docker compose up -d --build        # add --profile caddy if you use Caddy
```
Migrations run automatically before the API starts.

Useful commands:
```bash
docker compose ps                 # what's running
docker compose logs -f api worker # follow logs
docker compose exec postgres pg_dump -U ashniva ashniva_ads > backup.sql   # database backup
```

Data lives in Docker volumes: `pgdata` (database), `uploads` (creatives and logos), `redisdata`, `caddydata` (certificates). Back up `pgdata` and `uploads`.

## Option B: managed services (no server to maintain)

- **Database:** any managed PostgreSQL 15+ (Neon, Supabase, Railway, AWS RDS).
- **Redis:** Upstash, Railway or Redis Cloud.
- **API and worker:** Railway or Render, from this repo:
  - build: `pnpm install --frozen-lockfile && pnpm --filter @ashniva/db run generate && pnpm turbo run build --filter=@ashniva/api --filter=@ashniva/worker`
  - API start: `pnpm --filter @ashniva/db run deploy && node apps/api/dist/index.js`
  - worker start: `node apps/worker/dist/index.js`
- **Web:** Vercel (root directory `apps/web`) or the same Railway/Render project with `pnpm --filter @ashniva/web start`. Set `API_URL` to the API's internal or public URL **before building**; the `/api/*` proxy is fixed at build time.
- Set the same `.env` values on every service. `WEB_URL` is the public web address.
- File uploads: set the `S3_*` variables (AWS S3 or Cloudflare R2), because these hosts don't keep local files between deploys.
- Ship the whole repo (not just `dist/`): report PDFs load their fonts from `packages/core/assets/fonts`. Set `REPO_ROOT` to the repo's path on the host if the services run without a `.env` file (the Docker image sets `REPO_ROOT=/app`).

## Option C: a plain VPS without Docker

Install Node 22, pnpm 9, PostgreSQL and Redis, then:
```bash
pnpm install --frozen-lockfile
pnpm db:generate && pnpm db:deploy
pnpm build
```
Run `apps/api` (`node dist/index.js`), `apps/worker` (`node dist/index.js`) and `apps/web` (`pnpm start`) with a process manager such as PM2, and put Nginx or Caddy in front of port 3100 with HTTPS.

## Client portal custom domains (white-label)

Agencies on a plan with white-label (Agency, or a trial) can give their clients a portal on their own domain, e.g. `reports.agency.com` (Settings → Client portal). The same web app serves it: the request's host decides which agency's portal is shown, and on such a host the API answers `/api/portal/*` only, so the main app and other agencies' data can never be reached there.

**What the agency does (per domain):**
1. Settings → Client portal → *Custom domains* → add `reports.agency.com`.
2. At their DNS provider, add the two records the card shows:
   - `TXT  _ashniva-portal.reports.agency.com  "ashniva-portal-verify=<token>"` (proves they own it)
   - `CNAME reports.agency.com → <your app domain>` (e.g. `ads.yourcompany.com`, the `WEB_URL` host)
3. Press *Check DNS*. Once verified, the domain is live as soon as it has an HTTPS certificate (below).

**HTTPS for portal domains.** You don't know the agencies' domains in advance, so certificates are issued per domain. Never issue certificates for any name that points at you: only for verified portal domains. The API has an endpoint for exactly that check:
`GET /api/portal/tls-ask?domain=<name>` → `200` for a verified portal domain, `404` for anything else.

### With Caddy (on-demand TLS)

The bundled [deploy/Caddyfile](deploy/Caddyfile) already does this: Caddy asks the API before getting a certificate for an unknown name.
```caddyfile
{
	on_demand_tls {
		ask http://api:4100/api/portal/tls-ask
	}
}
{$DOMAIN} {
	encode gzip zstd
	reverse_proxy web:3100
}
# Client portal domains: a certificate only for names the API approves.
https:// {
	tls {
		on_demand
	}
	encode gzip zstd
	reverse_proxy web:3100
}
```
Caddy calls the `ask` URL with `?domain=<name>` from inside the Docker network (`api:4100`), so the endpoint needs no public exposure. Without Docker, point `ask` at `http://127.0.0.1:4100/api/portal/tls-ask`. Keep port 80 open for the ACME HTTP challenge.

### With nginx + certbot

nginx can't issue certificates on demand, so add each verified portal domain once:
1. Add a server block per portal domain (or several names in one `server_name`):
   ```nginx
   server {
       listen 80;
       listen [::]:80;
       server_name reports.agency.com;   # the verified portal domain(s)
       location / {
           proxy_pass http://127.0.0.1:3100;
           proxy_http_version 1.1;
           proxy_set_header Host $host;            # required: the host picks the portal
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```
2. Check it is verified first: `curl -fsS "http://127.0.0.1:4100/api/portal/tls-ask?domain=reports.agency.com"` must print `ok` (with Docker: `docker compose exec api node -e "fetch('http://localhost:4100/api/portal/tls-ask?domain=reports.agency.com').then(r=>console.log(r.status))"`).
3. `nginx -t && systemctl reload nginx`, then `certbot --nginx -d reports.agency.com` (adds HTTPS and the redirect; renewals are automatic).

When an agency removes a domain, delete its server block and `certbot delete --cert-name reports.agency.com`.

**Good to know**
- `Host` must reach the web app unchanged (`proxy_set_header Host $host` in nginx; Caddy does it by default). The web app forwards it to the API as `X-Forwarded-Host`, and `TRUST_PROXY` must count the proxies in front of the API (Docker: `2`).
- If your app is reachable under more than one name, list the extra names in `APP_HOSTS` (API and web) so none of them is ever treated as a portal.
- Portal sign-in cookies belong to the portal's host only, and the server also binds each portal session to that host and agency: a session from one portal never works on another, or in the main app.
- Local testing: names ending in `.localhost` (e.g. `http://acme.localhost:3100`) reach your machine without DNS; outside production they verify without a TXT record.

## Landing pages on clients' own domains

Workspaces can serve their landing pages on their own domain, e.g. `offers.brand.com` (Landing pages → *Your own domain*). Same idea as portal domains:
1. The client adds a `CNAME offers.brand.com → <your app domain>` (or `LANDING_CNAME_TARGET` if set) and proves ownership with `TXT _ashniva.offers.brand.com "ashniva-verify=<token>"` (or, before moving the CNAME, a file at `http://offers.brand.com/.well-known/ashniva-verify.txt`).
2. After *Check*, the web app (`apps/web/proxy.ts` → `lib/landing-proxy.ts`) maps that host by its Host header: `/` → the domain's home page, `/<slug>` → that page. Set `APP_HOSTS` on the web app so your own hosts are never looked up.
3. HTTPS: the same `ask` endpoint covers them. `GET /api/portal/tls-ask?domain=<name>` answers `200` for a verified portal domain **or** a verified landing pages domain, `404` otherwise, so the Caddy setup above needs no change. With nginx, get a certificate per domain with certbot as for portal domains.

A host is either a client portal or a landing pages domain, never both: each side refuses to add or verify a host the other has verified.

**Phone codes on forms (optional):** set `OTP_SMS_PROVIDER` (`msg91` or `twilio`) and its keys — `MSG91_AUTH_KEY` + `MSG91_OTP_TEMPLATE_ID`, or `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (or `TWILIO_API_KEY` + `TWILIO_API_SECRET`) + `TWILIO_VERIFY_SERVICE_SID`. WhatsApp codes use the org's WhatsApp alert channel and an approved authentication template; no server setting.

## Push notifications (VAPID keys)

The web app is installable (PWA) and can send push notifications to phones and computers (Settings → Notifications → *Push notifications*). Push needs one VAPID key pair for the whole server:
```bash
node -e "const c=require('crypto').createECDH('prime256v1');c.generateKeys();console.log('VAPID_PUBLIC_KEY='+c.getPublicKey('base64url'));console.log('VAPID_PRIVATE_KEY='+c.getPrivateKey('base64url'))"
```
Put both lines in `.env` with `VAPID_SUBJECT=mailto:you@yourcompany.com`, and restart the API and the worker (both send pushes). Generate them once: new keys make every saved device stop receiving until its user turns push on again. Push works only over HTTPS (or `http://localhost`). On iPhone/iPad (iOS 16.4+) users must first add the app to the Home Screen.

## Checklist before real customers

- [ ] `NODE_ENV=production` and the site on HTTPS (login cookies are secure-only in production).
- [ ] Strong random values for every secret in `.env`; `.env` is never committed.
- [ ] Your account is in `SUPER_ADMIN_EMAILS`; the demo account from the seed script is **not** used in production (don't run `pnpm db:seed` there).
- [ ] Platform apps registered with the production redirect URLs, and their App Review / API access approved.
- [ ] Razorpay live keys and the webhook added in Admin → API keys; a test payment done.
- [ ] Email set up in Admin → API keys → Email (SMTP server or Resend) and a test email received. Without it, password reset links and invitations are only written to the API logs (`docker compose logs api | grep -i email`).
- [ ] Database backups scheduled.
- [ ] Never run `pnpm db:seed` or `seed:demo` on the production database: they create the demo account and demo data.
