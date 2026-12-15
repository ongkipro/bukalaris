#!/usr/bin/env bash
# Restore drill (14-SLA-DISASTER-RECOVERY DR-1): restore a dump into a scratch database, replay the erasure
# records into it, compare per-table row counts with the source database, run consistency queries, verify
# grants/policies against the isolation registry and verify public + private media files, then drop the scratch DB.
# Usage: scripts/db-restore-rehearsal.sh [--source-lost] [path/to/file.dump]   # default: newest var/backups/*.dump
# The source database is read from the dump filename (<db>-<UTC>.dump) for the erasures made after the dump and
# the count comparison; counts differ legitimately if the source changed after the dump in other ways than
# erasures. The replay refuses a source that does not match the dump (D-52). Without the source database the run
# fails unless --source-lost acknowledges that the erasures made after the dump are lost. Nothing in the source
# is modified (read-only connection). Needs PLATFORM_DATABASE_URL (env or .env) for the replay.
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/_registry.sh"

source_lost=no
if [ "${1:-}" = "--source-lost" ]; then source_lost=yes; shift; fi
backup_dir="${BACKUP_DIR:-$ROOT/var/backups}"
file="${1:-$(ls -1t "$backup_dir"/*.dump 2>/dev/null | head -1 || true)}"
[ -f "${file:-}" ] || die "no dump found; run scripts/db-backup.sh first"
src="$(basename "$file" .dump)"; src="${src%-*}"
scratch="bukalaris_restore_$(date -u +%H%M%S)_$$"
require_db_ready
refuse_unless_local_name "$scratch"
refuse_unless_local_name "$src" # the name comes from the dump file and goes into superuser SQL below
# Never restore onto the live cluster (T-74, D-21): this cluster's system_identifier must differ from the one
# recorded as LIVE_SYSTEM_IDENTIFIER (`select system_identifier from pg_control_system()` on production; env or .env).
# Unset means no live cluster is known here (local use); the summary line says so.
target_id=$(psql_in postgres -c "select system_identifier from pg_control_system()")
live_id="$(env_or_dotenv LIVE_SYSTEM_IDENTIFIER)"
[ -z "$live_id" ] || [ "$live_id" != "$target_id" ] || die "refusing to restore onto the live cluster (system_identifier $target_id)"
live_guard=$([ -n "$live_id" ] && echo ok || echo inactive)

cleanup() { psql_in postgres -c "drop database if exists \"$scratch\" with (force)" >/dev/null && log "dropped $scratch"; }
trap cleanup EXIT

log "restoring ${file#"$ROOT"/} into $scratch (source: $src)"
psql_in postgres -c "create database \"$scratch\"" >/dev/null
t0=$(now_ms)
pg_restore_db "$scratch" < "$file" # keeps owners + grants (RLS)
t1=$(now_ms)
log "pg_restore done in $((t1 - t0)) ms"
have_src=$(psql_in postgres -c "select 1 from pg_database where datname='$src'")
status=0

# Erasure replay (SEC-23, T-33, D-52): every erasure the source knows (order-redaction records, seller session erasures, the
# sessions they left without data) is matched to the restored copy, re-applied through the redaction's own code as
# bukalaris_platform and verified (packages/db/src/erasure-replay.ts: prints erasure_replayed=N expected=N ... and exits non-zero
# on a source that does not match, which writes nothing, or on a failed check, after which the batches already applied stay
# committed; a rerun is idempotent). It runs before the counts, so a source whose only later writes were erasures compares equal.
erasure_args=(--restored "$scratch")
if [ -n "$have_src" ]; then
  erasure_args+=(--source "$src")
  erasure_source="$src"
elif [ "$source_lost" = yes ]; then
  erasure_args+=(--source-lost)
  erasure_source=none
  log "WARNING: source database $src is gone (--source-lost): only the dump's own erasure records are replayed; erasures made after the dump are lost with it (no journal outside the database, D-52)"
else
  erasure_source=missing
fi
if [ "$erasure_source" = missing ]; then
  log "ERROR: source database $src is gone: the erasures made after the dump cannot be replayed; rerun with --source-lost once that loss is accepted (docs/RUNBOOK.md)"
  erasure=no_source
  status=1
else
  erasure_rc=0
  erasure_out="$(PLATFORM_DATABASE_URL="$(env_or_dotenv PLATFORM_DATABASE_URL)" node "$ROOT/packages/db/src/erasure-replay.ts" "${erasure_args[@]}")" || erasure_rc=$?
  [ -z "$erasure_out" ] || printf '%s\n' "$erasure_out"
  if [[ "$erasure_out" =~ erasure_replayed=([0-9]+)\ expected=([0-9]+) ]]; then
    erasure="${BASH_REMATCH[1]}/${BASH_REMATCH[2]}"
    [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] || status=1
  else
    log "ERROR: the erasure replay printed no result; the restored copy may hold erased buyer data"
    erasure=missing
    status=1
  fi
  if [ "$erasure_rc" != 0 ]; then
    erasure="$erasure(exit_$erasure_rc)"
    status=1
  fi
fi

# Per-table counts: scratch (after the erasure replay) vs source (source skipped when its database is gone).
counts_match=yes
printf '%-24s %10s %10s\n' table restored source
# Capture query output first so set -e aborts on SQL/connection errors instead of swallowing them in process substitution.
tables_raw="$(psql_in "$scratch" -c "select table_name from information_schema.tables where table_schema='public' order by 1")"
tables=()
if [ -n "$tables_raw" ]; then
  while IFS= read -r t; do [ -n "$t" ] && tables+=("$t"); done <<< "$tables_raw"
fi
if [ "${#tables[@]}" -gt 0 ]; then
  for t in "${tables[@]}"; do
    r=$(psql_in "$scratch" -c "select count(*) from \"$t\"")
    if [ -n "$have_src" ]; then s=$(psql_in "$src" -c "select count(*) from \"$t\""); else s="-"; fi
    printf '%-24s %10s %10s\n' "$t" "$r" "$s"
    if [ "$s" != "-" ] && [ "$r" != "$s" ]; then
      counts_match=NO
      status=1
    fi
  done
fi
echo "tables_compared=${#tables[@]}"

# Consistency: migrations journal present, every store-owned row points at an existing store.
mig=$(psql_in "$scratch" -c "select count(*) from drizzle.__drizzle_migrations")
orphans=$(psql_in "$scratch" -c "
  select count(*) from (
    select store_id from product union all select store_id from variant union all
    select store_id from membership union all select store_id from \"order\"
  ) o left join store s on s.id = o.store_id where s.id is null")
# Tenant isolation and grants survived the restore (T-27, T-59, SEC-23). Expected state comes from the isolation
# registry, not from counts: every table's owner, row-level security and policy, the per-role grants of
# bukalaris_app / bukalaris_platform / bukalaris_resolver, every SECURITY DEFINER function's owner and EXECUTE
# grantees, and the five roles (STRICT_PLATFORM=1 once the contract step ran). Roles are cluster-level and are not in
# the dump; a missing one shows up here.
pol=$(psql_in "$scratch" -c "select count(*) from pg_policies where schemaname = 'public'")
want_pol=$(registry_policy_count)
src_pol=$([ -n "$have_src" ] && psql_in "$src" -c "select count(*) from pg_policies where schemaname = 'public'" || echo "$pol")
grant_problems=$(registry_problems "$scratch")
[ -z "$grant_problems" ] || printf 'registry differences after restore:\n%s\n' "$grant_problems" >&2
app_none=$(app_psql_in "$scratch" -c "select count(*) from product")
first_store=$(psql_in "$scratch" -c "select coalesce(min(id), 0) from store")
app_ctx=$(app_psql_in "$scratch" -c "begin" -c "select set_config('app.store_id', '$first_store', true)" -c "select count(*) from product" -c "commit" | grep -E '^[0-9]+$' | tail -1)
src_ctx=$(psql_in "$scratch" -c "select count(*) from product where store_id = $first_store")
rls_ok=$([ "$pol" = "$want_pol" ] && [ "$pol" = "$src_pol" ] && [ -z "$grant_problems" ] && [ "$app_none" = 0 ] && [ "$app_ctx" = "$src_ctx" ] && echo yes || echo NO)
[ "$rls_ok" = yes ] || status=1

# Public media references: every media row of the restored database has its file in the restored media directory
# (RESTORE_MEDIA_DIR, else MEDIA_DIR; relative paths are relative to apps/web like the web app's own resolution).
# Every stored file of each row (`mediaFileKeys` in packages/db/src/storefront/media-variants.ts, D-54): one WebP per
# width of the `MEDIA_WIDTHS` ladder below the row's width (capped at 1920), the top-width WebP and the JPEG. A missing
# WebP breaks its `srcset` candidate, so each counts.
media_dir="${RESTORE_MEDIA_DIR:-$(env_or_dotenv MEDIA_DIR)}"; media_dir="${media_dir:-var/media}"
[[ "$media_dir" = /* ]] || media_dir="$ROOT/apps/web/$media_dir"
media_raw="$(psql_in "$scratch" -c "select m.store_id || '/' || m.id || '-' || w || '.webp' from media m, unnest(array[320, 640, 960, 1280]) w where w < least(m.width, 1920) union all select store_id || '/' || id || '-' || least(width, 1920) || '.' || ext from media, unnest(array['webp', 'jpg']) ext order by 1")"
media_keys=()
if [ -n "$media_raw" ]; then
  while IFS= read -r k; do [ -n "$k" ] && media_keys+=("$k"); done <<< "$media_raw"
fi
media_missing=0
if [ "${#media_keys[@]}" -gt 0 ]; then
  for k in "${media_keys[@]}"; do [ -f "$media_dir/$k" ] || media_missing=$((media_missing + 1)); done
fi

# Private media references (T-113 / T-79 DR-1): every non-purged payment_proof file has its file in
# RESTORE_PRIVATE_MEDIA_DIR, else PRIVATE_MEDIA_DIR (relative paths resolve against apps/web like proof-store.ts),
# else <repo>/var/private-media.
private_media_dir="${RESTORE_PRIVATE_MEDIA_DIR:-$(env_or_dotenv PRIVATE_MEDIA_DIR)}"
if [ -z "$private_media_dir" ]; then
  private_media_dir="$ROOT/var/private-media"
elif [[ "$private_media_dir" != /* ]]; then
  private_media_dir="$ROOT/apps/web/$private_media_dir"
fi
proof_key_re='^[0-9]{1,15}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
priv_raw="$(psql_in "$scratch" -c "select coalesce(f->>'key', '<missing>') from public.payment_proof p, jsonb_array_elements(p.files) as f where p.files_purged_at is null order by 1")"
private_media_keys=()
if [ -n "$priv_raw" ]; then
  while IFS= read -r k; do [ -n "$k" ] && private_media_keys+=("$k"); done <<< "$priv_raw"
fi
private_media_missing=0
if [ "${#private_media_keys[@]}" -gt 0 ]; then
  for k in "${private_media_keys[@]}"; do
    if [[ "$k" =~ $proof_key_re ]] && [ -f "$private_media_dir/$k" ]; then
      :
    else
      private_media_missing=$((private_media_missing + 1))
    fi
  done
fi

echo "rehearsal: dump=${file#"$ROOT"/} scratch=$scratch restore_ms=$((t1 - t0)) erasure_replayed=$erasure source=$erasure_source migrations=$mig orphan_store_rows=$orphans counts_match=$counts_match policies=$pol/$want_pol/$src_pol registry_differences=$(printf '%s' "$grant_problems" | grep -c . || true) app_without_context=$app_none app_with_context=$app_ctx/$src_ctx rls_ok=$rls_ok live_guard=$live_guard media_refs=$((${#media_keys[@]} - media_missing))/${#media_keys[@]} private_media_refs=$((${#private_media_keys[@]} - private_media_missing))/${#private_media_keys[@]}"
[ "$orphans" = 0 ] || status=1
[ "$media_missing" = 0 ] || status=1
[ "$private_media_missing" = 0 ] || status=1
[ "$mig" -ge 1 ] || status=1
exit $status
