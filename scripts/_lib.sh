# Shared helpers for scripts/*.sh (sourced, not executed). Bash only.
# Default mode (DB_CLIENT=docker): Postgres runs inside the compose container (127.0.0.1:5442 on the
# host), so every psql/pg_dump/pg_restore call runs through `docker exec` on that container.
# Local native mode (DB_CLIENT=host): runs psql/pg_dump/pg_restore directly against PGHOST:PGPORT
# (defaults 127.0.0.1:5442) for hosts that run PostgreSQL 17 natively without Docker.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_CLIENT="${DB_CLIENT:-docker}"
DB_CONTAINER="${DB_CONTAINER:-bukalaris-db-1}"
DB_NETWORK="${DB_NETWORK:-bukalaris_default}"
PG_USER="${PG_USER:-bukalaris}"
PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5442}"

log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

case "$DB_CLIENT" in
  docker|host) ;;
  *) die "DB_CLIENT must be 'docker' or 'host' (got '$DB_CLIENT')" ;;
esac

now_ms() {
  local ms
  ms="$(date +%s%3N 2>/dev/null || true)"
  case "$ms" in
    *[!0-9]*|"") printf '%s' "$(( $(date +%s) * 1000 ))" ;;
    *) printf '%s' "$ms" ;;
  esac
}

file_size_bytes() {
  wc -c < "$1" | tr -d '[:space:]'
}

# Reads VAR from the environment, else from the root .env (never printed).
env_or_dotenv() {
  local name="$1" value="${!1:-}"
  if [ -z "$value" ] && [ -f "$ROOT/.env" ]; then
    value="$(grep -E "^${name}=" "$ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '"'"'")"
  fi
  printf '%s' "$value"
}

# Database name = last path segment of a postgres:// URL.
db_name_of() { printf '%s' "${1##*/}" | cut -d'?' -f1; }

_pg_bin() {
  local tool="$1"
  if command -v "$tool" >/dev/null 2>&1; then
    command -v "$tool"
  elif [ -x "/opt/homebrew/opt/postgresql@17/bin/$tool" ]; then
    printf '/opt/homebrew/opt/postgresql@17/bin/%s' "$tool"
  else
    die "$tool not found in PATH (needed for DB_CLIENT=host)"
  fi
}

# psql as PG_USER; $1 = database, rest = psql args. Tuples-only, unaligned.
psql_in() {
  local db="$1"; shift
  if [ "$DB_CLIENT" = "host" ]; then
    local bin
    bin="$(_pg_bin psql)"
    PGPASSWORD="${PGPASSWORD:-$PG_USER}" "$bin" -h "$PGHOST" -p "$PGPORT" -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$db" -Atq "$@"
  else
    docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$db" -Atq "$@"
  fi
}

# psql as bukalaris_app (RLS enforced); $1 = database, rest = psql args.
app_psql_in() {
  local db="$1"; shift
  if [ "$DB_CLIENT" = "host" ]; then
    local bin
    bin="$(_pg_bin psql)"
    PGPASSWORD="${APP_PGPASSWORD:-bukalaris_app}" "$bin" -h "$PGHOST" -p "$PGPORT" -v ON_ERROR_STOP=1 -U bukalaris_app -d "$db" -Atq "$@"
  else
    docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -U bukalaris_app -d "$db" -Atq "$@"
  fi
}

pg_dump_db() {
  local db="$1"
  if [ "$DB_CLIENT" = "host" ]; then
    local bin
    bin="$(_pg_bin pg_dump)"
    PGPASSWORD="${PGPASSWORD:-$PG_USER}" "$bin" -h "$PGHOST" -p "$PGPORT" -U "$PG_USER" -Fc "$db"
  else
    docker exec "$DB_CONTAINER" pg_dump -U "$PG_USER" -Fc "$db"
  fi
}

pg_restore_list() {
  if [ "$DB_CLIENT" = "host" ]; then
    local bin
    bin="$(_pg_bin pg_restore)"
    "$bin" --list
  else
    docker exec -i "$DB_CONTAINER" pg_restore --list
  fi
}

pg_restore_db() {
  local db="$1"
  if [ "$DB_CLIENT" = "host" ]; then
    local bin
    bin="$(_pg_bin pg_restore)"
    PGPASSWORD="${PGPASSWORD:-$PG_USER}" "$bin" -h "$PGHOST" -p "$PGPORT" -U "$PG_USER" -d "$db" --exit-on-error
  else
    docker exec -i "$DB_CONTAINER" pg_restore -U "$PG_USER" -d "$db" --exit-on-error
  fi
}

require_db_container() {
  docker inspect -f '{{.State.Health.Status}}' "$DB_CONTAINER" 2>/dev/null | grep -qx healthy ||
    die "container $DB_CONTAINER is not healthy; run: docker compose up -d db --wait"
}

require_db_ready() {
  if [ "$DB_CLIENT" = "host" ]; then
    _pg_bin psql >/dev/null
    psql_in postgres -c "select 1" >/dev/null 2>&1 ||
      die "Postgres on $PGHOST:$PGPORT is not reachable as $PG_USER"
  else
    require_db_container
  fi
}

# Refuse to run against anything that is not obviously a safe local throwaway/dev name.
refuse_unless_local_name() {
  [[ "$1" =~ ^bukalaris(_[A-Za-z0-9_]+)?$ ]] ||
    die "refusing to touch database '$1' (expected bukalaris or bukalaris_[A-Za-z0-9_]+)"
}
