#!/usr/bin/env bash
# Backup health by age + offsite status, and age-based retention pruning (T-79, DR-1, 14 "Monitoring and backup lessons").
# Self-contained: requires only bash and coreutils/BSD stat+wc.
#
# Health check (default):
#   scripts/db-backup-health.sh [--dir DIR] [--pattern '*.dump'] [--interval-seconds 3600]
#     [--max-age-seconds 7200] [--offsite-status FILE] [--require-offsite]
#   Unhealthy (exit 1) when:
#     - no matching dump exists, or the newest dump is empty (0 bytes)
#     - the newest dump is older than max_age_seconds (default: 2 * interval_seconds)
#     - offsite status check is active and the status file is missing, unreadable, status != ok,
#       or its timestamp is missing/invalid/older than max_age_seconds
#
# Age-based pruning:
#   scripts/db-backup-health.sh --prune [--dir DIR] [--pattern '*.dump'] [--retention-days 14]
#   Removes only matching files strictly older than retention_days * 86400 seconds.
#   Never prunes by file count, and never removes the newest matching dump.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
action="health"
backup_dir="${BACKUP_DIR:-$ROOT/var/backups}"
pattern="${BACKUP_PATTERN:-*.dump}"
interval_secs="${BACKUP_INTERVAL_SECONDS:-3600}"
max_age_secs="${BACKUP_MAX_AGE_SECONDS:-}"
offsite_status_file="${BACKUP_OFFSITE_STATUS_FILE:-}"
require_offsite=0
retention_days="${BACKUP_RETENTION_DAYS:-14}"
now_override="${BACKUP_NOW_EPOCH:-}"

usage() {
  cat <<'EOF'
Usage: scripts/db-backup-health.sh [options]
  --prune                   Prune dumps strictly older than --retention-days (never by count)
  --dir DIR                 Backup directory (default: var/backups)
  --pattern GLOB            Filename glob inside DIR (default: *.dump)
  --interval-seconds SEC    Backup schedule interval in seconds (default: 3600)
  --max-age-seconds SEC     Max allowed age of newest dump (default: 2 * interval-seconds)
  --offsite-status FILE     Key=value offsite upload status file (status=ok, timestamp=<epoch>)
  --require-offsite         Fail if --offsite-status is not configured or missing
  --retention-days DAYS     Age threshold for --prune in days (default: 14)
EOF
}

need_val() {
  if [ "$1" -lt 2 ]; then
    echo "ERROR: $2 requires a value" >&2
    exit 2
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --prune) action="prune"; shift ;;
    --dir) need_val $# "$1"; backup_dir="$2"; shift 2 ;;
    --pattern) need_val $# "$1"; pattern="$2"; shift 2 ;;
    --interval-seconds) need_val $# "$1"; interval_secs="$2"; shift 2 ;;
    --max-age-seconds) need_val $# "$1"; max_age_secs="$2"; shift 2 ;;
    --offsite-status) need_val $# "$1"; offsite_status_file="$2"; shift 2 ;;
    --require-offsite) require_offsite=1; shift ;;
    --retention-days) need_val $# "$1"; retention_days="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

# Reject empty, leading-zero (octal arithmetic hazard), or non-digit strings.
is_pos_int() { case "$1" in ""|0*|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }

case "$pattern" in
  ""|*/*|*[[:space:]]*|*[[:cntrl:]]*)
    echo "ERROR: --pattern must be a non-empty filename glob without '/', whitespace or control characters" >&2
    exit 2
    ;;
esac

if [ -n "$now_override" ]; then
  is_pos_int "$now_override" || { echo "ERROR: BACKUP_NOW_EPOCH must be a positive integer" >&2; exit 2; }
  now="$now_override"
else
  now="$(date +%s)"
fi

if stat -c %Y -- "$0" >/dev/null 2>&1; then
  STAT_FLAVOR="gnu"
else
  STAT_FLAVOR="bsd"
fi

file_mtime() {
  if [ "$STAT_FLAVOR" = "gnu" ]; then
    stat -c %Y -- "$1"
  else
    stat -f %m -- "$1"
  fi
}

file_size() {
  wc -c < "$1" | tr -d '[:space:]'
}

collect_files() {
  FILES=()
  [ -d "$backup_dir" ] || return 0
  local nullglob_was_set=0
  shopt -q nullglob && nullglob_was_set=1
  shopt -s nullglob
  local f base
  for f in "$backup_dir"/*; do
    [ -f "$f" ] && [ ! -L "$f" ] || continue
    base="${f##*/}"
    # shellcheck disable=SC2053 # RHS is intentionally a glob matched against the basename only
    if [[ "$base" == $pattern ]]; then
      FILES+=("$f")
    fi
  done
  [ "$nullglob_was_set" = 1 ] || shopt -u nullglob
}

if [ "$action" = "prune" ]; then
  is_pos_int "$retention_days" || { echo "ERROR: --retention-days must be a positive integer" >&2; exit 2; }
  collect_files
  if [ "${#FILES[@]}" -eq 0 ]; then
    echo "backup-prune: dir=$backup_dir retention_days=$retention_days removed=0 kept=0"
    exit 0
  fi

  newest_file=""
  newest_mtime=-1
  for f in "${FILES[@]}"; do
    mt="$(file_mtime "$f")"
    if [ "$mt" -ge "$newest_mtime" ]; then
      newest_mtime="$mt"
      newest_file="$f"
    fi
  done

  cutoff_secs=$((retention_days * 86400))
  removed=0
  kept=0
  for f in "${FILES[@]}"; do
    if [ "$f" = "$newest_file" ]; then
      kept=$((kept + 1))
      continue
    fi
    mt="$(file_mtime "$f")"
    age=$((now - mt))
    if [ "$age" -gt "$cutoff_secs" ]; then
      rm -f -- "$f"
      removed=$((removed + 1))
    else
      kept=$((kept + 1))
    fi
  done

  echo "backup-prune: dir=$backup_dir retention_days=$retention_days removed=$removed kept=$kept"
  exit 0
fi

# Health check
is_pos_int "$interval_secs" || { echo "ERROR: --interval-seconds must be a positive integer" >&2; exit 2; }
if [ -z "$max_age_secs" ]; then
  max_age_secs=$((interval_secs * 2))
fi
is_pos_int "$max_age_secs" || { echo "ERROR: --max-age-seconds must be a positive integer" >&2; exit 2; }

unhealthy=0
fail_reason() {
  unhealthy=1
  echo "UNHEALTHY: $1" >&2
}

collect_files
count="${#FILES[@]}"
newest_file=""
newest_mtime=-1
newest_size=0
newest_age=-1

if [ "$count" -eq 0 ]; then
  fail_reason "no backup dump matching '$pattern' found in $backup_dir"
else
  for f in "${FILES[@]}"; do
    mt="$(file_mtime "$f")"
    if [ "$mt" -ge "$newest_mtime" ]; then
      newest_mtime="$mt"
      newest_file="$f"
    fi
  done
  newest_size="$(file_size "$newest_file")"
  newest_age=$((now - newest_mtime))
  if [ "$newest_size" -le 0 ]; then
    fail_reason "newest dump $(basename "$newest_file") is empty (0 bytes)"
  fi
  if [ "$newest_age" -gt "$max_age_secs" ]; then
    fail_reason "newest dump $(basename "$newest_file") is stale (${newest_age}s > ${max_age_secs}s)"
  fi
  if [ "$newest_age" -lt -300 ]; then
    fail_reason "newest dump $(basename "$newest_file") has future mtime (${newest_age}s)"
  fi
fi

offsite_state="skipped"
if [ "$require_offsite" = 1 ] && [ -z "$offsite_status_file" ]; then
  offsite_state="FAILED"
  fail_reason "offsite status file required but not configured"
elif [ -n "$offsite_status_file" ]; then
  if [ ! -f "$offsite_status_file" ] || [ ! -r "$offsite_status_file" ]; then
    offsite_state="FAILED"
    fail_reason "offsite status file missing or unreadable: $offsite_status_file"
  else
    off_status=""
    off_ts=""
    while IFS='=' read -r k v || [ -n "$k" ]; do
      v="${v%$'\r'}"
      case "$k" in
        status) off_status="$v" ;;
        timestamp) off_ts="$v" ;;
      esac
    done < "$offsite_status_file"

    if [ "$off_status" != "ok" ]; then
      offsite_state="FAILED"
      fail_reason "last offsite upload failed (status=${off_status:-missing})"
    elif ! is_pos_int "$off_ts"; then
      offsite_state="FAILED"
      fail_reason "offsite status timestamp missing or invalid (${off_ts:-empty})"
    else
      off_age=$((now - off_ts))
      if [ "$off_age" -gt "$max_age_secs" ]; then
        offsite_state="FAILED"
        fail_reason "last offsite upload is stale (${off_age}s > ${max_age_secs}s)"
      elif [ "$off_age" -lt -300 ]; then
        offsite_state="FAILED"
        fail_reason "offsite status timestamp is in the future (${off_age}s)"
      else
        offsite_state="ok"
      fi
    fi
  fi
fi

status="ok"
[ "$unhealthy" -eq 0 ] || status="unhealthy"
newest_name="none"
[ -z "$newest_file" ] || newest_name="$(basename "$newest_file")"
echo "backup-health: status=$status newest=$newest_name bytes=$newest_size age_s=$newest_age max_age_s=$max_age_secs count=$count offsite=$offsite_state"
[ "$unhealthy" -eq 0 ]
