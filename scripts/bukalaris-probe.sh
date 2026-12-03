#!/usr/bin/env bash
# Off-box HTTP readiness, host-routing retirement and TLS expiry probe (T-79, DR-1 item 4, OBS-6, DOM-5).
# Self-contained: requires only bash and curl (+ openssl for https TLS expiry checks). Never writes
# application state (GET requests only) and never prints response bodies or secrets.
#
# Usage:
#   scripts/bukalaris-probe.sh --mode path --base-url http://127.0.0.1:3000 [--store-slug toko-a] [--polls 2]
#   scripts/bukalaris-probe.sh --mode host --platform-root bukalaris.com --store-root bukalaris.id \
#     [--store-slug toko-a] [--scheme https] [--min-tls-days 14] [--polls 2]
#
# Use --store-slug "" to skip the sample storefront check (for example against an unseeded scratch DB).
# Use --connect-to 127.0.0.1:<port> in host mode to probe a local listener without editing /etc/hosts.
set -euo pipefail

mode="${PROBE_MODE:-path}"
base_url="${PROBE_BASE_URL:-http://127.0.0.1:3000}"
platform_root="${PROBE_PLATFORM_ROOT:-bukalaris.com}"
store_root="${PROBE_STORE_ROOT:-bukalaris.id}"
store_slug="${PROBE_STORE_SLUG-toko-a}"
scheme="${PROBE_SCHEME:-https}"
port="${PROBE_PORT:-}"
connect_to="${PROBE_CONNECT_TO:-}"
polls="${PROBE_POLLS:-1}"
poll_delay="${PROBE_POLL_DELAY:-1}"
timeout_secs="${PROBE_TIMEOUT:-10}"
min_tls_days="${PROBE_MIN_TLS_DAYS:-14}"
extra_tls_hosts="${PROBE_EXTRA_TLS_HOSTS:-}"
check_buyer="${PROBE_CHECK_BUYER:-0}"
check_logs="${PROBE_CHECK_LOGS:-0}"
insecure_tls=0

usage() {
  cat <<'EOF'
Usage: scripts/bukalaris-probe.sh [options]
  --mode path|host          Probe one-host path mode (default) or DOM-5 multi-host mode
  --base-url URL            Base URL for path mode (default: http://127.0.0.1:3000)
  --platform-root DOMAIN    Platform root domain for host mode (default: bukalaris.com)
  --store-root DOMAIN       Storefront root domain for host mode (default: bukalaris.id)
  --store-slug SLUG         Sample storefront slug (default: toko-a; "" skips storefront)
  --scheme http|https       Scheme for host mode (default: https)
  --port PORT               Optional port (1-65535) for host mode URLs
  --connect-to HOST:PORT    Route requests to HOST:PORT while keeping SNI and Host header
  --polls N                 Number of consecutive full passes required (default: 1)
  --poll-delay SEC          Seconds to sleep between polls (default: 1)
  --timeout SEC             Per-request curl timeout in seconds (default: 10)
  --min-tls-days N          Minimum remaining TLS certificate days on https (default: 14; 0 disables)
  --extra-tls-hosts CSV     Comma-separated extra hostnames to include in TLS trust + expiry checks
  --check-buyer             Include buyer.<platform-root> checks (enable once T-58 Buyer Portal ships)
  --check-logs              Include logs.<platform-root> checks (enable once T-69 Update Log ships)
  --insecure-tls            Skip CA trust + hostname verification (testing self-signed certs only)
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
    --mode) need_val $# "$1"; mode="$2"; shift 2 ;;
    --base-url) need_val $# "$1"; base_url="$2"; shift 2 ;;
    --platform-root) need_val $# "$1"; platform_root="$2"; shift 2 ;;
    --store-root) need_val $# "$1"; store_root="$2"; shift 2 ;;
    --store-slug) need_val $# "$1"; store_slug="$2"; shift 2 ;;
    --scheme) need_val $# "$1"; scheme="$2"; shift 2 ;;
    --port) need_val $# "$1"; port="$2"; shift 2 ;;
    --connect-to) need_val $# "$1"; connect_to="$2"; shift 2 ;;
    --polls) need_val $# "$1"; polls="$2"; shift 2 ;;
    --poll-delay) need_val $# "$1"; poll_delay="$2"; shift 2 ;;
    --timeout) need_val $# "$1"; timeout_secs="$2"; shift 2 ;;
    --min-tls-days) need_val $# "$1"; min_tls_days="$2"; shift 2 ;;
    --extra-tls-hosts) need_val $# "$1"; extra_tls_hosts="$2"; shift 2 ;;
    --check-buyer) check_buyer=1; shift ;;
    --check-logs) check_logs=1; shift ;;
    --insecure-tls) insecure_tls=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

# Reject empty, leading-zero (octal arithmetic hazard), or non-digit strings.
is_pos_int() { case "$1" in ""|0*|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }
is_nonneg_int() { case "$1" in 0) return 0 ;; ""|0*|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }

case "$mode" in path|host) ;; *) echo "ERROR: --mode must be path or host" >&2; exit 2 ;; esac
case "$scheme" in http|https) ;; *) echo "ERROR: --scheme must be http or https" >&2; exit 2 ;; esac
if [ -n "$port" ]; then
  is_pos_int "$port" && [ "$port" -le 65535 ] || { echo "ERROR: --port must be an integer between 1 and 65535" >&2; exit 2; }
fi
is_pos_int "$polls" || { echo "ERROR: --polls must be a positive integer" >&2; exit 2; }
is_nonneg_int "$poll_delay" || { echo "ERROR: --poll-delay must be a non-negative integer" >&2; exit 2; }
is_pos_int "$timeout_secs" || { echo "ERROR: --timeout must be a positive integer" >&2; exit 2; }
is_nonneg_int "$min_tls_days" || { echo "ERROR: --min-tls-days must be a non-negative integer" >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo "ERROR: curl is required" >&2; exit 2; }

base_url="${base_url%/}"
passed=0
total=0
failures=0

# check_http <label> <url> <host_for_connect> <effective_port> <expected_codes_csv> [expected_redirect_substr]
check_http() {
  local label="$1" url="$2" req_host="$3" req_port="$4" expected="$5" redirect_sub="${6:-}"
  local -a curl_args=(-sS --max-time "$timeout_secs" -o /dev/null -w '%{http_code}\t%{redirect_url}')
  [ "$insecure_tls" = 1 ] && curl_args+=(-k)
  if [ -n "$connect_to" ]; then
    curl_args+=(--connect-to "${req_host}:${req_port}:${connect_to}")
  fi

  total=$((total + 1))
  local out rc=0
  out="$(curl "${curl_args[@]}" "$url" 2>/dev/null)" || rc=$?
  local code="${out%%$'\t'*}"
  local redir=""
  case "$out" in *$'\t'*) redir="${out#*$'\t'}" ;; esac

  if [ "$rc" -ne 0 ]; then
    echo "FAIL [$label] $url curl_exit=$rc" >&2
    failures=$((failures + 1))
    return 0
  fi

  local code_ok=0
  local -a expected_codes=()
  IFS=, read -r -a expected_codes <<< "$expected"
  local want
  for want in "${expected_codes[@]}"; do
    if [ "$code" = "$want" ]; then
      code_ok=1
      break
    fi
  done

  if [ "$code_ok" -ne 1 ]; then
    echo "FAIL [$label] $url expected=$expected got=$code" >&2
    failures=$((failures + 1))
    return 0
  fi

  if [ -n "$redirect_sub" ]; then
    case "$redir" in
      *"$redirect_sub"*) ;;
      *)
        echo "FAIL [$label] $url status=$code expected_redirect_containing=$redirect_sub got_redirect=${redir:-<empty>}" >&2
        failures=$((failures + 1))
        return 0
        ;;
    esac
  fi

  passed=$((passed + 1))
}

url_host_and_port() {
  local u="$1" rest host_port host p def_port
  case "$u" in
    https://*) def_port=443; rest="${u#https://}" ;;
    http://*) def_port=80; rest="${u#http://}" ;;
    *) echo "ERROR: base-url must start with http:// or https://" >&2; exit 2 ;;
  esac
  host_port="${rest%%/*}"
  case "$host_port" in
    *:*) host="${host_port%:*}"; p="${host_port##*:}" ;;
    *) host="$host_port"; p="$def_port" ;;
  esac
  printf '%s\t%s\n' "$host" "$p"
}

run_path_pass() {
  local hp req_host req_port
  hp="$(url_host_and_port "$base_url")"
  req_host="${hp%%$'\t'*}"
  req_port="${hp#*$'\t'}"

  check_http "path:health" "$base_url/api/health" "$req_host" "$req_port" "200"
  check_http "path:ready" "$base_url/api/ready" "$req_host" "$req_port" "200"
  check_http "path:login" "$base_url/login" "$req_host" "$req_port" "200"
  check_http "path:admin-auth-redirect" "$base_url/admin" "$req_host" "$req_port" "302,307" "/login"
  if [ -n "$store_slug" ]; then
    check_http "path:storefront" "$base_url/s/$store_slug" "$req_host" "$req_port" "200"
  fi
}

host_url() {
  local h="$1" path="$2"
  if [ -n "$port" ]; then
    printf '%s://%s:%s%s' "$scheme" "$h" "$port" "$path"
  else
    printf '%s://%s%s' "$scheme" "$h" "$path"
  fi
}

effective_host_port() {
  if [ -n "$port" ]; then
    printf '%s' "$port"
  elif [ "$scheme" = "https" ]; then
    printf '443'
  else
    printf '80'
  fi
}

run_host_pass() {
  local p
  p="$(effective_host_port)"

  local apex="$platform_root"
  local owner="owner.$platform_root"
  local app="app.$platform_root"
  local checkout="checkout.$platform_root"
  local affiliate="affiliate.$platform_root"
  local buyer="buyer.$platform_root"
  local logs="logs.$platform_root"

  # Apex
  check_http "apex:root" "$(host_url "$apex" "/")" "$apex" "$p" "200"
  check_http "apex:health" "$(host_url "$apex" "/api/health")" "$apex" "$p" "200"
  check_http "apex:ready" "$(host_url "$apex" "/api/ready")" "$apex" "$p" "200"
  check_http "apex:retire-admin" "$(host_url "$apex" "/admin")" "$apex" "$p" "404"
  check_http "apex:retire-checkout" "$(host_url "$apex" "/checkout")" "$apex" "$p" "404"
  check_http "apex:retire-seller" "$(host_url "$apex" "/seller")" "$apex" "$p" "404"

  # Owner console
  check_http "owner:login" "$(host_url "$owner" "/login")" "$owner" "$p" "200"
  check_http "owner:root-auth-redirect" "$(host_url "$owner" "/")" "$owner" "$p" "302,307" "/login"
  check_http "owner:health" "$(host_url "$owner" "/api/health")" "$owner" "$p" "200"
  check_http "owner:ready" "$(host_url "$owner" "/api/ready")" "$owner" "$p" "200"
  check_http "owner:retire-checkout" "$(host_url "$owner" "/checkout")" "$owner" "$p" "404"
  check_http "owner:retire-seller" "$(host_url "$owner" "/seller")" "$owner" "$p" "404"

  # Seller Admin
  check_http "app:login" "$(host_url "$app" "/login")" "$app" "$p" "200"
  check_http "app:health" "$(host_url "$app" "/api/health")" "$app" "$p" "200"
  check_http "app:ready" "$(host_url "$app" "/api/ready")" "$app" "$p" "200"
  check_http "app:retire-checkout" "$(host_url "$app" "/checkout")" "$app" "$p" "404"
  check_http "app:retire-admin" "$(host_url "$app" "/admin")" "$app" "$p" "404"

  # Checkout host (PR-16 handoff + order status)
  check_http "checkout:health" "$(host_url "$checkout" "/api/health")" "$checkout" "$p" "200"
  check_http "checkout:ready" "$(host_url "$checkout" "/api/ready")" "$checkout" "$p" "200"
  check_http "checkout:retire-admin" "$(host_url "$checkout" "/admin")" "$checkout" "$p" "404"

  # Affiliate portal
  check_http "affiliate:login" "$(host_url "$affiliate" "/login")" "$affiliate" "$p" "200"
  check_http "affiliate:health" "$(host_url "$affiliate" "/api/health")" "$affiliate" "$p" "200"
  check_http "affiliate:ready" "$(host_url "$affiliate" "/api/ready")" "$affiliate" "$p" "200"
  check_http "affiliate:retire-checkout" "$(host_url "$affiliate" "/checkout")" "$affiliate" "$p" "404"
  check_http "affiliate:retire-admin" "$(host_url "$affiliate" "/admin")" "$affiliate" "$p" "404"

  # Buyer portal (deferred until T-58 ships; opt-in via --check-buyer)
  if [ "$check_buyer" = 1 ]; then
    check_http "buyer:login" "$(host_url "$buyer" "/login")" "$buyer" "$p" "200"
    check_http "buyer:health" "$(host_url "$buyer" "/api/health")" "$buyer" "$p" "200"
    check_http "buyer:ready" "$(host_url "$buyer" "/api/ready")" "$buyer" "$p" "200"
    check_http "buyer:retire-checkout" "$(host_url "$buyer" "/checkout")" "$buyer" "$p" "404"
    check_http "buyer:retire-admin" "$(host_url "$buyer" "/admin")" "$buyer" "$p" "404"
  fi

  # Update Log (deferred until T-69 ships; opt-in via --check-logs)
  if [ "$check_logs" = 1 ]; then
    check_http "logs:root" "$(host_url "$logs" "/")" "$logs" "$p" "200"
    check_http "logs:health" "$(host_url "$logs" "/api/health")" "$logs" "$p" "200"
    check_http "logs:ready" "$(host_url "$logs" "/api/ready")" "$logs" "$p" "200"
    check_http "logs:retire-admin" "$(host_url "$logs" "/admin")" "$logs" "$p" "404"
  fi

  # Sample storefront (native store host: checkout lives here since T-103, admin/login stay 404)
  if [ -n "$store_slug" ]; then
    local shop="${store_slug}.${store_root}"
    check_http "storefront:root" "$(host_url "$shop" "/")" "$shop" "$p" "200"
    check_http "storefront:health" "$(host_url "$shop" "/api/health")" "$shop" "$p" "200"
    check_http "storefront:ready" "$(host_url "$shop" "/api/ready")" "$shop" "$p" "200"
    check_http "storefront:retire-admin" "$(host_url "$shop" "/admin")" "$shop" "$p" "404"
    check_http "storefront:retire-login" "$(host_url "$shop" "/login")" "$shop" "$p" "404"
  fi
}

check_tls_host() {
  local host="$1" target="$2" min_secs="$3"
  total=$((total + 1))
  local -a s_args=(s_client -servername "$host" -connect "$target")
  if [ "$insecure_tls" != 1 ]; then
    s_args+=(-verify_return_error -verify_hostname "$host")
  fi
  local raw rc=0 cert
  if command -v timeout >/dev/null 2>&1; then
    raw="$(timeout "$timeout_secs" openssl "${s_args[@]}" </dev/null 2>/dev/null)" || rc=$?
  else
    raw="$(openssl "${s_args[@]}" </dev/null 2>/dev/null)" || rc=$?
  fi
  if [ "$insecure_tls" != 1 ] && [ "$rc" -ne 0 ]; then
    echo "FAIL [tls:$host] TLS handshake/trust verification failed on $target (exit=$rc)" >&2
    failures=$((failures + 1))
    return 0
  fi
  cert="$(printf '%s\n' "$raw" | sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p')"
  if [ -z "$cert" ]; then
    echo "FAIL [tls:$host] unable to retrieve certificate from $target" >&2
    failures=$((failures + 1))
    return 0
  fi
  if printf '%s\n' "$cert" | openssl x509 -noout -checkend "$min_secs" >/dev/null 2>&1; then
    passed=$((passed + 1))
  else
    local enddate
    enddate="$(printf '%s\n' "$cert" | openssl x509 -noout -enddate 2>/dev/null || echo unknown)"
    echo "FAIL [tls:$host] certificate expires within ${min_tls_days}d ($enddate)" >&2
    failures=$((failures + 1))
  fi
}

tls_state="skipped"
run_tls_checks() {
  local -a tls_hosts=()
  local tls_port=""

  if [ "$mode" = "path" ]; then
    case "$base_url" in
      https://*)
        local hp
        hp="$(url_host_and_port "$base_url")"
        tls_hosts+=("${hp%%$'\t'*}")
        tls_port="${hp#*$'\t'}"
        ;;
      *) return 0 ;;
    esac
  else
    [ "$scheme" = "https" ] || return 0
    tls_port="$(effective_host_port)"
    tls_hosts+=(
      "$platform_root"
      "owner.$platform_root"
      "app.$platform_root"
      "checkout.$platform_root"
      "affiliate.$platform_root"
    )
    [ "$check_buyer" = 1 ] && tls_hosts+=("buyer.$platform_root")
    [ "$check_logs" = 1 ] && tls_hosts+=("logs.$platform_root")
    if [ -n "$store_slug" ]; then
      tls_hosts+=("${store_slug}.${store_root}")
    fi
  fi

  if [ -n "$extra_tls_hosts" ]; then
    local -a extras=()
    IFS=, read -r -a extras <<< "$extra_tls_hosts"
    local extra
    if [ "${#extras[@]}" -gt 0 ]; then
      for extra in "${extras[@]}"; do
        [ -n "$extra" ] && tls_hosts+=("$extra")
      done
    fi
  fi

  [ "$min_tls_days" -gt 0 ] || return 0
  command -v openssl >/dev/null 2>&1 || { echo "ERROR: openssl is required for https TLS checks" >&2; exit 2; }
  tls_state="checked"
  local min_secs=$((min_tls_days * 86400))
  local h target
  if [ "${#tls_hosts[@]}" -gt 0 ]; then
    for h in "${tls_hosts[@]}"; do
      target="${connect_to:-${h}:${tls_port}}"
      check_tls_host "$h" "$target" "$min_secs"
    done
  fi
}

poll=1
while [ "$poll" -le "$polls" ]; do
  if [ "$mode" = "path" ]; then
    run_path_pass
  else
    run_host_pass
  fi
  if [ "$poll" -lt "$polls" ] && [ "$poll_delay" -gt 0 ]; then
    sleep "$poll_delay"
  fi
  poll=$((poll + 1))
done

run_tls_checks

status="ok"
[ "$failures" -eq 0 ] || status="FAILED"
echo "probe: mode=$mode polls=$polls checks=$passed/$total tls=$tls_state status=$status"
[ "$failures" -eq 0 ]
