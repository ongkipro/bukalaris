#!/usr/bin/env bash
# Staging on a server (docker-compose.staging.yml, docs/DEPLOY-COOLIFY.md "Staging"). up = build and start this checkout, data stays;
# reset = the same on fresh demo data; down = stop, data stays; link = print the secret sign-in link (run it yourself, never in a log). Its secrets are made once, in a file outside the checkout.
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
grep -q '^STAGING_LINK_KEY=' "$STAGING_ENV_FILE" || echo "STAGING_LINK_KEY=$(openssl rand -hex 32)" >> "$STAGING_ENV_FILE"
# STAGING_HOST=<name> opens it to everybody through the proxy, the Owner console and the mailbox only with the link; without it the stack stays on 127.0.0.1:3630.
public=(); [ -z "${STAGING_HOST:-}" ] || public=(--profile public)
dc() { docker compose -f docker-compose.staging.yml "${public[@]}" "$@"; }
case "${1:-}" in
  up) dc build migrate; dc build web; dc build seed; dc up -d --wait web worker cleanup
    # Its script is a mounted file: compose does not see that it changed and would leave the old one running.
    [ -z "${STAGING_HOST:-}" ] || dc up -d --wait --no-deps --force-recreate gateway ;;
  reset) docker compose -f docker-compose.staging.yml --profile public down -v; exec "$0" up ;;
  down) docker compose -f docker-compose.staging.yml --profile public down ;;
  link) echo "https://${STAGING_HOST:?set STAGING_HOST to the public name}/?masuk=$(sed -n 's/^STAGING_LINK_KEY=//p' "$STAGING_ENV_FILE")" ;;
  *) echo "usage: scripts/staging.sh up | reset | down | link" >&2; exit 2 ;;
esac
