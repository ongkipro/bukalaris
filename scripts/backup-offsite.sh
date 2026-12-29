#!/usr/bin/env bash
# Encrypt the newest dump, and once a day the stored files, on this host and copy them to Cloudflare R2 (D-19, DR-1).
# The bucket only ever receives ciphertext. This host holds the public key alone, so it cannot open what it sent.
#   scripts/backup-offsite.sh --dir DIR [--pattern '*.dump'] [--files NAME=DIR]... --status FILE
# Needs bash, curl 7.75+, openssl, tar and age (https://age-encryption.org). Settings, from the environment only:
#   R2_ACCOUNT_ID R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY BACKUP_ENCRYPTION_RECIPIENT (an age public key: age1...)
# Objects are created once and never replaced or deleted here: old ones go by a lifecycle rule of the bucket.
# FILE is what `scripts/db-backup-health.sh --offsite-status` reads. Restore: docs/RUNBOOK.md "Restore from the offsite copy".
set -euo pipefail
umask 077

die() { echo "backup-offsite: ERROR: $*" >&2; exit 1; }
dir="" pattern="*.dump" status_file=""
files=()
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || die "$1 needs a value"
  case "$1" in
    --dir) dir="$2" ;;
    --pattern) pattern="$2" ;;
    --files) files+=("$2") ;;
    --status) status_file="$2" ;;
    *) die "unknown option $1" ;;
  esac
  shift 2
done
[ -n "$status_file" ] || die "--status is required"

work=""
result=failed
finish() {
  if [ -n "$work" ]; then rm -rf -- "$work"; fi
  printf 'status=%s\ntimestamp=%s\n' "$result" "$(date +%s)" > "$status_file.tmp.$$" && chmod 644 "$status_file.tmp.$$" && mv -f -- "$status_file.tmp.$$" "$status_file"
}
trap finish EXIT # every way out leaves a status, so a run that broke shows up as unhealthy

[ -d "$dir" ] || die "backup directory not found: ${dir:-(none given)}"
case "$pattern" in */*|*[[:space:]]*) die "the pattern is one file name without spaces" ;; esac
for name in R2_ACCOUNT_ID R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY BACKUP_ENCRYPTION_RECIPIENT; do
  [ -n "${!name:-}" ] || die "$name is not set"
done
[[ "$R2_ACCOUNT_ID" =~ ^[0-9a-f]{32}$ ]] || die "R2_ACCOUNT_ID is malformed"
[[ "$R2_BUCKET" =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]] || die "R2_BUCKET is malformed"
[[ "$R2_ACCESS_KEY_ID" =~ ^[A-Za-z0-9]+$ && "$R2_SECRET_ACCESS_KEY" =~ ^[A-Za-z0-9]+$ ]] || die "the R2 access key is malformed"
[[ "$BACKUP_ENCRYPTION_RECIPIENT" =~ ^age1[a-z0-9]+$ ]] || die "BACKUP_ENCRYPTION_RECIPIENT must be an age public key (age1...), never the secret key"
for tool in age curl openssl tar; do command -v "$tool" >/dev/null || die "$tool is not installed"; done
endpoint="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com"
if [ -n "${R2_TEST_ENDPOINT:-}" ]; then
  [[ "$R2_TEST_ENDPOINT" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || die "R2_TEST_ENDPOINT is for a test server on this machine only"
  endpoint="$R2_TEST_ENDPOINT"
fi
work="$(mktemp -d "${TMPDIR:-/tmp}/bukalaris-offsite.XXXXXX")"

# The access key goes in on stdin: an argument would show in the process list.
request() {
  local key="$1"; shift
  printf 'user = "%s:%s"\n' "$R2_ACCESS_KEY_ID" "$R2_SECRET_ACCESS_KEY" |
    curl -K - --silent --show-error --aws-sigv4 "aws:amz:auto:s3" --connect-timeout 15 --max-time 1800 --output /dev/null --write-out '%{http_code}' "$@" "$endpoint/$R2_BUCKET/$key"
}

# $1 = object name, $2 = encrypted file. Create-only, and the stored checksum must be that of the file.
upload() {
  local code md5 etag
  md5="$(openssl md5 -r "$2" | cut -d' ' -f1)"
  code="$(request "$1" --upload-file "$2" --dump-header "$work/headers" -H 'If-None-Match: *' -H 'Content-Type: application/octet-stream')" || die "upload of $1 did not finish"
  # A bucket lock rule answers 409 before it looks at If-None-Match; it counts as stored only when the object is there.
  if [ "$code" = 409 ] && [ "$(request "$1" --head)" = 200 ]; then code=412; fi
  if [ "$code" = 412 ]; then echo "backup-offsite: $1 already stored"; return; fi
  [ "$code" = 200 ] || die "upload of $1 was refused (HTTP $code)"
  etag="$(tr -d '\r"' < "$work/headers" | awk 'tolower($1) == "etag:" { print $2 }' | tail -1)"
  [ "$etag" = "$md5" ] || die "the stored copy of $1 has another checksum"
  echo "backup-offsite: stored $1 bytes=$(wc -c < "$2" | tr -d ' ')"
}

newest=""
for f in "$dir"/$pattern; do
  [ -f "$f" ] || continue
  if [ -z "$newest" ] || [ "$f" -nt "$newest" ]; then newest="$f"; fi
done
[ -n "$newest" ] || die "no dump matches $pattern in $dir"
[ "$(head -c 5 "$newest")" = PGDMP ] || die "$(basename "$newest") is not a finished custom-format dump"
base="$(basename "$newest")"
[[ "$base" =~ ^[A-Za-z0-9._-]+$ ]] || die "the dump has an unexpected name"
age -r "$BACKUP_ENCRYPTION_RECIPIENT" -o "$work/dump.age" "$newest"
upload "db/$base.age" "$work/dump.age"

# lazy: the whole folder once a day; switch to a copy per file when the archive nears R2's single-upload limit or takes too long.
day="$(date -u +%Y%m%d)"
for entry in ${files[@]+"${files[@]}"}; do
  name="${entry%%=*}" path="${entry#*=}"
  [[ "$name" =~ ^[a-z][a-z-]*$ ]] && [ -d "$path" ] || die "--files wants name=folder, and the folder must exist: $entry"
  key="files/$name-$day.tar.age"
  code="$(request "$key" --head)" || die "could not ask for $key"
  case "$code" in
    200) echo "backup-offsite: $key already stored"; continue ;;
    404) ;;
    *) die "asking for $key was refused (HTTP $code)" ;;
  esac
  tar -C "$path" -cf - . | age -r "$BACKUP_ENCRYPTION_RECIPIENT" -o "$work/files.age"
  upload "$key" "$work/files.age"
  rm -f -- "$work/files.age"
done
result=ok
