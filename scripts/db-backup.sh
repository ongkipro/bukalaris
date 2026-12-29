#!/usr/bin/env bash
# Dump one database (custom format, pg_dump -Fc) atomically into var/backups/<db>-<UTC>.dump, prove the
# file is readable with pg_restore --list, and prune dumps strictly older than BACKUP_RETENTION_DAYS
# (default 14 days; set BACKUP_RETENTION_DAYS=0 to disable pruning; never count-based). Usage:
#   scripts/db-backup.sh [DATABASE_URL]      # default: DATABASE_URL from env or .env
# Health check: scripts/db-backup-health.sh. Restore drill: scripts/db-restore-rehearsal.sh.
# Offsite encrypted copy: scripts/backup-offsite.sh (docs/RUNBOOK.md "Offsite copy").
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

url="${1:-$(env_or_dotenv DATABASE_URL)}"
[ -n "$url" ] || die "DATABASE_URL not set and no .env"
db="$(db_name_of "$url")"
refuse_unless_local_name "$db"

retention_days="${BACKUP_RETENTION_DAYS:-14}"
case "$retention_days" in
  0) ;;
  ""|0*|*[!0-9]*) die "BACKUP_RETENTION_DAYS must be 0 or a positive integer (got '$retention_days')" ;;
esac

require_db_ready

out_dir="${BACKUP_DIR:-$ROOT/var/backups}"
mkdir -p "$out_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/${db}-${stamp}.dump"
tmp_file="$out_dir/.${db}-${stamp}.dump.tmp.$$"
cleanup_tmp() { if [ -n "${tmp_file:-}" ]; then rm -f -- "$tmp_file"; fi; }
trap cleanup_tmp EXIT

log "pg_dump -Fc $db -> ${file#"$ROOT"/}"
t0=$(now_ms)
# Owners and ACLs are kept on purpose: after T-27 the grants to bukalaris_app/platform and the
# bukalaris_owner ownership are part of tenant isolation (RLS); a dump without them restores a
# database the app role cannot read. The roles themselves are cluster-level (05-roles.sql).
pg_dump_db "$db" > "$tmp_file"
t1=$(now_ms)

size=$(file_size_bytes "$tmp_file")
[ "$size" -gt 0 ] || die "backup dump is empty: $tmp_file"
toc="$(pg_restore_list < "$tmp_file")"
entries="$(printf '%s\n' "$toc" | grep -c '^[0-9]' || true)"
[ "$entries" -gt 0 ] || die "backup dump has zero TOC entries: $tmp_file"
tables=$(psql_in "$db" -c "select count(*) from information_schema.tables where table_schema='public'")

# Atomically publish only after pg_dump and pg_restore --list succeeded, so backup-health never sees a truncated .dump.
mv -- "$tmp_file" "$file"
tmp_file=""

echo "backup: file=${file#"$ROOT"/} bytes=$size duration_ms=$((t1 - t0)) toc_entries=$entries public_tables=$tables"

if [ "$retention_days" != "0" ]; then
  bash "$ROOT/scripts/db-backup-health.sh" --prune --dir "$out_dir" --pattern "${db}-*.dump" --retention-days "$retention_days"
fi
