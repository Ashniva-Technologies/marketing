#!/bin/sh
# Creates the production .env for docker-compose.yml, with fresh random secrets.
#   sh deploy/make-env.sh ads.yourcompany.com you@yourcompany.com
# It never overwrites an existing .env: TOKEN_ENCRYPTION_KEY must stay the same
# for the life of the database (saved platform logins are encrypted with it).
set -eu

DOMAIN="${1:-}"
ADMIN_EMAIL="${2:-}"
if [ -z "$DOMAIN" ] || [ -z "$ADMIN_EMAIL" ]; then
  echo "Usage: sh deploy/make-env.sh <domain> <admin-email>"
  echo "  e.g. sh deploy/make-env.sh ads.yourcompany.com you@yourcompany.com"
  exit 1
fi
case "$DOMAIN" in
  http://*|https://*|*/*) echo "Give the bare domain, e.g. ads.yourcompany.com (no https://, no path)."; exit 1 ;;
esac

cd "$(dirname "$0")/.."
if [ -e .env ]; then
  echo ".env already exists; leaving it alone. Delete it only on a fresh install with no data."
  exit 1
fi
command -v openssl >/dev/null || { echo "openssl is needed (apt install openssl)."; exit 1; }

hex() { openssl rand -hex 32; }

# Sets KEY=value: replaces an existing (or commented-out) KEY= line, or appends one.
set_kv() {
  if grep -qE "^#? ?$1=" .env; then
    awk -v k="$1" -v v="$2" 'BEGIN { re = "^#? ?" k "=" } $0 ~ re && !done { print k "=" v; done = 1; next } { print }' .env > .env.tmp && mv .env.tmp .env
  else
    printf '%s=%s\n' "$1" "$2" >> .env
  fi
}

umask 077
cp .env.example .env
set_kv NODE_ENV production
set_kv DOMAIN "$DOMAIN"
set_kv WEB_URL "https://$DOMAIN"
set_kv APP_HOSTS "$DOMAIN"
set_kv POSTGRES_USER ashniva
set_kv POSTGRES_DB ashniva_ads
set_kv POSTGRES_PASSWORD "$(hex)"
set_kv JWT_ACCESS_SECRET "$(hex)"
set_kv JWT_REFRESH_SECRET "$(hex)"
set_kv OAUTH_STATE_SECRET "$(hex)"
set_kv TOKEN_ENCRYPTION_KEY "$(hex)"
set_kv SUPER_ADMIN_EMAILS "$ADMIN_EMAIL"

# Push notification keys (optional): needs Docker, which the server has anyway.
if command -v docker >/dev/null 2>&1; then
  keys=$(docker run --rm node:22-bookworm-slim node -e "const c=require('crypto').createECDH('prime256v1');c.generateKeys();console.log(c.getPublicKey('base64url')+' '+c.getPrivateKey('base64url'))" 2>/dev/null || true)
  if [ -n "$keys" ]; then
    set_kv VAPID_PUBLIC_KEY "${keys% *}"
    set_kv VAPID_PRIVATE_KEY "${keys#* }"
    set_kv VAPID_SUBJECT "mailto:$ADMIN_EMAIL"
  fi
fi

chmod 600 .env
echo "Created .env for https://$DOMAIN (admin: $ADMIN_EMAIL)."
echo "Back it up somewhere safe: losing TOKEN_ENCRYPTION_KEY means reconnecting every ad account."
