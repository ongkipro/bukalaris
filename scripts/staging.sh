#!/usr/bin/env bash
# Staging on a server (docker-compose.staging.yml, docs/DEPLOY-COOLIFY.md "Staging"). up = build and start this checkout, data stays;
# reset = the same on fresh demo data; down = stop, data stays. Its secrets are made once, in a file outside the checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
export STAGING_ENV_FILE="${STAGING_ENV_FILE:-$HOME/.config/bukalaris-staging.env}"
export STAGING_REVISION="${STAGING_REVISION:-$(git rev-parse HEAD 2>/dev/null || true)}"
if [ ! -s "$STAGING_ENV_FILE" ]; then
  mkdir -p "$(dirname "$STAGING_ENV_FILE")"
  (umask 077
    for name in BETTER_AUTH_SECRET ORDER_LINK_SECRET ACCOUNT_SEARCH_FINGERPRINT_KEY; do echo "$name=$(openssl rand -hex 32)"; done
    for name in KEYRING_BUYER_FINGERPRINT KEYRING_SHIPPING_CREDENTIALS KEYRING_INTEGRATION_TOKENS KEYRING_CHECKOUT_RESUME KEYRING_TAX_IDENTITY KEYRING_PAYMENT_CREDENTIALS IDENTITY_FINGERPRINT_KEY; do
      echo "$name=k1:$(openssl rand -base64 32)"
    done) > "$STAGING_ENV_FILE"
  chmod 600 "$STAGING_ENV_FILE"
fi
dc() { docker compose -f docker-compose.staging.yml "$@"; }
case "${1:-}" in
  up) dc build migrate; dc build web; dc build seed; dc up -d --wait web worker cleanup ;;
  reset) dc down -v; exec "$0" up ;;
  down) dc down ;;
  *) echo "usage: scripts/staging.sh up | reset | down" >&2; exit 2 ;;
esac
