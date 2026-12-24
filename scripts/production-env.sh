#!/usr/bin/env bash
# T-160: write a fresh set of production values for docker-compose.production.yml to a NEW file (mode 0600), outside any Git checkout.
# Generates every secret once; the empty lines are yours to fill. Prints no value. Usage: scripts/production-env.sh <file>
set -euo pipefail
file="${1:-}"
[ -n "$file" ] || { echo "usage: scripts/production-env.sh <new file>" >&2; exit 2; }
[ ! -e "$file" ] || { echo "refused: $file exists; replacing it would lose the keys that open stored credentials" >&2; exit 1; }
dir="$(cd "$(dirname "$file")" && pwd)"
if git -C "$dir" rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "refused: $dir is inside a Git checkout" >&2; exit 1; fi
text() { openssl rand -hex 32; }
ring() { printf 'k1:%s' "$(openssl rand -base64 32)"; }
umask 077
set -o noclobber
{
  echo "# Bukalaris production values, generated $(date -u +%F). Copy into the secret store, keep one offline backup of the KEYRING_ lines, delete this file."
  echo "PLATFORM_ROOT_DOMAIN="
  echo "STORE_ROOT_DOMAIN="
  echo "MAIL_FROM="
  echo "# Cloudflare Email Sending (D-106): the account that holds the sender domain, and a token that may only send (\"Email Sending Write\")."
  echo "CLOUDFLARE_EMAIL_ACCOUNT_ID="
  echo "CLOUDFLARE_EMAIL_API_TOKEN="
  echo "# Seller domains (T-15): empty = off. cloudflare needs the store zone and a token of its own (docs/DEPLOY-COOLIFY.md, Seller domains)."
  echo "CUSTOM_DOMAIN_PROVIDER="
  echo "CLOUDFLARE_SAAS_ZONE_ID="
  echo "CLOUDFLARE_SAAS_API_TOKEN="
  echo "# Mengantar's documented hosts (D-80). A store still connects its own key and an operator still opens production per store; empty = no booking."
  echo "MENGANTAR_PRODUCTION_ORIGIN=https://api-public.mengantar.com"
  echo "MENGANTAR_SANDBOX_ORIGIN=https://sandbox.mengantar.com"
  echo "# HSTS in seconds, empty = off; read docs/DEPLOY-COOLIFY.md \"HSTS\" before setting it."
  echo "HSTS_MAX_AGE="
  echo "# How a seller reaches you: WhatsApp as digits (62...) and/or one e-mail address. Both empty = no contact is shown."
  echo "SUPPORT_WHATSAPP="
  echo "SUPPORT_EMAIL="
  echo "# Host and database name of the PostgreSQL service; the passwords are the ones to use in CREATE ROLE."
  for role in owner:MIGRATION_DATABASE_URL app:DATABASE_URL platform:PLATFORM_DATABASE_URL; do
    echo "${role#*:}=postgres://bukalaris_${role%%:*}:$(text)@DATABASE_HOST:5432/bukalaris"
  done
  for name in BETTER_AUTH_SECRET ORDER_LINK_SECRET ACCOUNT_SEARCH_FINGERPRINT_KEY; do echo "$name=$(text)"; done
  for name in KEYRING_BUYER_FINGERPRINT KEYRING_SHIPPING_CREDENTIALS KEYRING_INTEGRATION_TOKENS KEYRING_CHECKOUT_RESUME KEYRING_TAX_IDENTITY IDENTITY_FINGERPRINT_KEY; do echo "$name=$(ring)"; done
  if [ "${PAYMENT_GATEWAY:-}" = "autolaris" ]; then
    echo "PAYMENT_GATEWAY=autolaris"
    echo "AUTOLARIS_CALLBACK_SECRET=$(text)"
    echo "KEYRING_PAYMENT_CREDENTIALS=$(ring)"
  fi
} >"$file"
echo "wrote $file: fill the empty lines and DATABASE_HOST, then run the check service (docs/DEPLOY-COOLIFY.md, Quick path)"
