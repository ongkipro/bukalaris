#!/usr/bin/env bash
# Copy the staging demo data to a developer machine, in two steps, so that the person who loads it needs no server access.
#   scripts/staging-data.sh export [out-dir]          needs STAGING_SSH=user@host; writes one bundle file (database + uploaded files)
#   scripts/staging-data.sh load <bundle> [database]  local only; makes a NEW database (default bukalaris_stg) in the compose Postgres
# The bundle holds demo accounts and whatever was typed on staging: hand it over privately, never commit it.
# Values sealed with staging keys (provider API keys, tax ids, second-factor secrets) cannot be opened with a local .env.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

# The local Postgres: how to run a command in it, and its superuser (docker-compose.yml).
read -r -a DB_EXEC <<<"${DB_EXEC:-docker compose exec -T db}"
PGSUPER="${PGSUPER:-bukalaris}"

tmp=""

usage() { sed -n '2,6p' "$0" >&2; exit 2; }

export_bundle() {
  : "${STAGING_SSH:?set STAGING_SSH=user@host}"
  read -r -a ssh_cmd <<<"ssh ${STAGING_SSH_OPTS:-} $STAGING_SSH"
  local out="${1:-var/staging-data}" name
  tmp="$(mktemp -d)"
  trap 'rm -rf -- "$tmp"' EXIT
  "${ssh_cmd[@]}" 'docker exec bukalaris-staging-db-1 sh -c '\''pg_dump -Fc -U "${POSTGRES_USER:-postgres}" -d bukalaris_staging'\''' >"$tmp/db.dump"
  [ "$(head -c 5 "$tmp/db.dump")" = PGDMP ] || { echo "the dump is not a PostgreSQL custom dump" >&2; exit 1; }
  "${ssh_cmd[@]}" 'docker exec bukalaris-staging-web-1 tar -C /data -czf - media private-media' >"$tmp/files.tgz"
  mkdir -p "$out"
  name="$out/staging-data-$(date -u +%Y%m%dT%H%M%SZ).tar"
  tar -C "$tmp" -cf "$name" db.dump files.tgz
  echo "$name"
}

load_bundle() {
  local bundle="${1:?bundle file}" db="${2:-bukalaris_stg}" files
  [ -f "$bundle" ] || { echo "no such file: $bundle" >&2; exit 1; }
  [[ "$db" =~ ^[a-z][a-z0-9_]*$ ]] || { echo "bad database name: $db" >&2; exit 1; }
  tmp="$(mktemp -d)"
  trap 'rm -rf -- "$tmp"' EXIT
  tar -C "$tmp" --no-same-owner -xf "$bundle" db.dump files.tgz
  # createdb fails when the database exists: nothing that is there is ever overwritten.
  "${DB_EXEC[@]}" createdb -U "$PGSUPER" -T template0 -O bukalaris_owner "$db"
  "${DB_EXEC[@]}" pg_restore -U "$PGSUPER" -d "$db" --exit-on-error <"$tmp/db.dump"
  files="$PWD/var/staging-data/$db"
  mkdir -p "$files"
  tar -C "$files" --no-same-owner -xzf "$tmp/files.tgz"
  cat <<MSG
Loaded database $db. To run the app on it, set in .env:
  database name in the three database URLs: $db
  MEDIA_DIR=$files/media
  PRIVATE_MEDIA_DIR=$files/private-media
then run: pnpm db:migrate && pnpm dev
MSG
}

case "${1:-}" in
  export) shift; export_bundle "$@" ;;
  load) shift; load_bundle "$@" ;;
  *) usage ;;
esac
