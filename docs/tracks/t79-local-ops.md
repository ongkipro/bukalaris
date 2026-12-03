# Track Report — T-79 (Local Ops Half: Off-Box Probe, Backup Health/Age Pruning, Private-Media Restore Rehearsal) + `t63.spec.ts` Search Flake Fix

Branch `task/t79-probe-backup-local`. Scope: local-verifiable operational half of `T-79` (`DR-1` / `OBS-6` / `DOM-5`) plus fixing the `apps/web/e2e/t63.spec.ts:60` search submission race observed in PR #41 CI. All live-host / production-only items (off-box alert schedule, hosting balance alert, Cloudflare R2 offsite copy, Coolify DB backup) remain gated on hosting and unticked in `docs/RUNBOOK.md`.

## What changed

### 1. Off-box HTTP readiness, retirement & TLS trust/expiry probe (`scripts/bukalaris-probe.sh`)
- Self-contained Bash script requiring only `bash` and `curl` (plus `openssl` for HTTPS TLS trust & expiry checks — no Docker, Postgres, or Node dependency so it can run off-box on independent infrastructure).
- Read-only (`GET` only, `-o /dev/null`, never prints response bodies or secrets).
- Supports:
  - `--mode path`: checks `/api/health` (200), `/api/ready` (200, including T-76 SEC-25 role proof), `/login` (200), `/admin` (302/307 redirecting to `/login`), and sample storefront `/s/<slug>` (200; `--store-slug ""` skips for unseeded scratch DBs).
  - `--mode host` (ADR-0014 two roots + DOM-5 + OBS-6): checks platform apex (`/` 200; `/admin`, `/checkout`, `/seller` 404), Owner (`owner.`: `/login` 200, `/` 302/307 to `/login`; `/checkout`, `/seller` 404), Seller Admin (`app.`: `/login` 200; `/checkout`, `/admin` 404), Checkout (`checkout.`: `/api/health` & `/api/ready` 200; `/admin` 404), Affiliate (`affiliate.`: `/login` 200; `/checkout`, `/admin` 404), and sample storefront (`<slug>.<store-root>`: `/` 200; `/admin`, `/login` 404; `/checkout` stays open on store hosts per T-103), plus `/api/health` and `/api/ready` on every routed host. Deferred surfaces `buyer.` (`T-58`) and `logs.` (`T-69`) are opt-in (`--check-buyer`, `--check-logs`) until implemented.
  - `--polls N` (e.g. `--polls 2` for two consecutive post-deploy passes per `docs/RUNBOOK.md`), `--connect-to HOST:PORT` (rehearse host mode against loopback without editing `/etc/hosts`), and HTTPS TLS certificate CA/hostname trust (`-verify_return_error -verify_hostname`) + expiry via `openssl x509 -noout -checkend` (`--min-tls-days`, default 14; `--extra-tls-hosts` for custom domains parsed safely without glob expansion).
- Wired into `scripts/verify-docker.sh` using an ephemeral loopback port (`127.0.0.1::3000` when `VERIFY_PORT` is unset) so CI's `ci/image` job probes the live `bukalaris-web` Docker image on every PR.
- Automated test suite: `scripts/bukalaris-probe.test.mjs` (7 tests using `node:http` & `node:https` covering CLI exit-2 guards, path mode, failure detection, 2-poll rolling-swap failure, host mode with/without optional `buyer`/`logs`, DOM-5 retirement violations, and strict TLS trust + 30-day vs 2-day certificates).

### 2. Backup health by age + offsite status + age-based pruning (`scripts/db-backup-health.sh`, `scripts/db-backup.sh`)
- `scripts/db-backup-health.sh`:
  - Health mode (default, wired to `pnpm db:backup-health`): exits 1 when no matching dump exists, newest dump is 0 bytes, newest dump is older than `max_age_seconds` (default `2 × interval_seconds` = 7200 s for D-19 hourly RPO), or when `--offsite-status` (or `--require-offsite`) is missing, unreadable, `status != ok`, or has an invalid/stale `timestamp`.
  - Prune mode (`--prune`): deletes only matching dumps strictly older than `retention_days * 86400` seconds (default 14 days), never prunes by file count, and never deletes the newest matching dump. Matches basename against `--pattern` inside `$backup_dir` only (never unquoted path globs; rejects `/`, whitespace, and control chars).
- `scripts/db-backup.sh`: validates `BACKUP_RETENTION_DAYS` up front, writes to a hidden non-`*.dump` temp file and atomically `mv`s to the final `.dump` only after `pg_dump`, `size > 0`, and `pg_restore --list` succeed, then runs `scripts/db-backup-health.sh --prune`.
- Automated test suite: `scripts/db-backup-health.test.mjs` (7 tests on temp dirs covering CLI exit-2 guards + `$PWD` safety, healthy, stale `> 2×interval`, missing/empty dump, offsite failures/staleness/missing newline, age-based pruning keeping 25 recent dumps while deleting 15d/30d dumps, and sole-newest preservation).
- Wired `pnpm ops:check` into `package.json` and `pnpm verify` (CI).

### 3. Restore rehearsal private-media coverage & local native Postgres support (`scripts/db-restore-rehearsal.sh`, `scripts/_lib.sh`)
- Extended `scripts/db-restore-rehearsal.sh` to verify every non-purged `payment_proof` file (`where files_purged_at is null`, T-113) under `RESTORE_PRIVATE_MEDIA_DIR` / `PRIVATE_MEDIA_DIR` (relative paths match `apps/web` like `proof-store.ts`, unset defaults to `<repo>/var/private-media`), validating key shape (`coalesce(f->>'key', '<missing>')`) and file presence (`private_media_refs=X/Y`) alongside public `MEDIA_DIR` (`media_refs=X/Y`), failing (`exit 1`) on any missing or malformed entry. Captures `psql_in` outputs before looping so SQL/connection errors fail immediately under `set -e`, guards empty arrays for stock macOS Bash 3.2, and tracks `counts_match` separately from `rls_ok`.
- Extended `scripts/_lib.sh` with validated `DB_CLIENT` (`docker` default, optional `host` for native PostgreSQL 17 hosts), tightened `refuse_unless_local_name`, and portable `now_ms()` / `file_size_bytes()`.

### 4. `apps/web/e2e/t63.spec.ts:60` search flake fix
- Root cause: `expect.poll(searches)` observes the Postgres `INSERT INTO audit_log` as soon as the server commits, before the browser finishes React 19's `<form action>` transition (`SubmitButton` stays `disabled` as `"Mencari…"` and React calls `form.reset()` on commit). On variants 2–4, the previous DOM `hit` already matched, so the loop immediately filled the next variant and pressed `Enter` while `SubmitButton` was still disabled (HTML implicit submission silently ignores `Enter` when the default submit button is disabled).
- Fix: wait for `await expect(submit).toBeEnabled({ timeout: 20_000 })` (`button[name="Cari"]`) before filling and after `expect.poll(searches)` commits, check `await expect(field).toHaveValue(...)`, and submit via `await field.press("Enter")`.

### 5. Documentation updates
- `docs/14-SLA-DISASTER-RECOVERY.md`: updated DR-1 item 4 and portfolio-scan lessons to reflect local implementation of `scripts/bukalaris-probe.sh`, `scripts/db-backup-health.sh`, and `MEDIA_DIR` + `PRIVATE_MEDIA_DIR` restore rehearsal while keeping hosting-gated items explicit.
- `docs/RUNBOOK.md`: added `ops:check`, `migrations:check`, `db:backup-health`, age-based pruning, off-box probe rehearsal section, private-media restore rehearsal, fixed stale T-59 & AutoLaris `SA-35` notes, and kept every pre-production checkbox unticked.

## Independent review (`033bb091`)

Independent read-only review caught 3 Blockers, 9 Warnings, and 7 Nits — all fixed and re-verified:
- **Blockers fixed:** (1) `db-backup-health.sh` word-splitting glob escape on whitespace in `--pattern` (now loops over `"$backup_dir"/*`, matches basename via `[[ "$base" == $pattern ]]`, and rejects whitespace/control chars); (2) stock macOS Bash 3.2 `unbound variable` crash on empty arrays under `set -u` in `db-restore-rehearsal.sh`; (3) process substitution `< <(psql_in ...)` swallowing SQL/connection errors in `db-restore-rehearsal.sh`.
- **Warnings fixed:** atomic temp-file dump creation in `db-backup.sh`; `docker port ... || true` + `sed -n '1s/.*://p'` in `verify-docker.sh`; `need_val` exit-2 guards and leading-zero octal-hazard rejection + `--port` validation in both CLI scripts; `DB_CLIENT` and upfront `BACKUP_RETENTION_DAYS` validation; safe `--extra-tls-hosts` array parsing + OpenSSL `-verify_return_error -verify_hostname` when `--insecure-tls` is unset; corrected deferred task IDs `T-58` (Buyer Portal) and `T-69` (Update Log); `coalesce(f->>'key', '<missing>')`, separate `counts_match`, `ls ... || true`, and aligned relative `PRIVATE_MEDIA_DIR` resolution in `db-restore-rehearsal.sh`; restored noisy baseline PNGs from local Playwright run.
- **Nits fixed:** `field.press("Enter")` in `t63.spec.ts`, `affiliate:retire-checkout` & `buyer:retire-checkout` 404 checks, hermetic `PROBE_*`/`BACKUP_*` stripping in tests, `stat` flavor detected once with `--`, `docker logs "$ctr" 2>&1`, tightened `refuse_unless_local_name`, updated RUNBOOK host-mode env note and stale T-59 sentence.

## Observed local verification

1. `pnpm ops:check && pnpm migrations:check && pnpm map:check && pnpm lint && pnpm typecheck`:
   - `ops:check`: **14/14 passed** (`bukalaris-probe.test.mjs` 7/7, `db-backup-health.test.mjs` 7/7)
   - `migrations:check`: **8/8 passed** (30 entries, 30 SQL files)
   - `map:check`: **19/19 passed** (118 route files, 140 current rows)
   - `lint` & `typecheck`: **0 errors**
2. `pnpm build` (standalone production build): **0 errors, 0 warnings**.
3. Real `scripts/bukalaris-probe.sh` against the built standalone production server (`bukalaris_app` + `bukalaris_platform` on local Postgres 17):
   - Path mode with store: `probe: mode=path polls=2 checks=10/10 tls=skipped status=ok`
   - Path mode without store (exact `verify-docker.sh` invocation): `probe: mode=path polls=2 checks=8/8 tls=skipped status=ok`
   - Host mode (`HOSTNAME=0.0.0.0`, `PLATFORM_ROOT_DOMAIN=bl.localhost`, `STORE_ROOT_DOMAIN=shop.localhost`, `--connect-to 127.0.0.1:3194`): `probe: mode=host polls=2 checks=60/60 tls=skipped status=ok`
4. Real local `db-backup.sh` + `db-backup-health.sh` + `db-restore-rehearsal.sh` drill (`DB_CLIENT=host` on throwaway migrated & seeded `bukalaris_t79_drill_*` with 1 `media` row, 1 active `payment_proof` row, and 1 purged `payment_proof` row — re-run under both Homebrew Bash 5 and stock macOS `/bin/bash` 3.2):
   - Atomic backup: `bytes=1182142 toc_entries=2276 public_tables=169`, `backup-prune: retention_days=14 removed=0 kept=1`
   - Backup health: `backup-health: status=ok bytes=1182142 age_s=0 max_age_s=7200 count=1 offsite=skipped`
   - Restore rehearsal pass: `migrations=30 orphan_store_rows=0 counts_match=yes policies=103/103/103 registry_differences=0 app_without_context=0 app_with_context=3/3 rls_ok=yes media_refs=1/1 private_media_refs=1/1` (exit 0; empty-media rehearsal also passes on stock `/bin/bash` 3.2)
   - Negative proofs: missing private proof file → `exit=1` (`private_media_refs=0/1`); missing public media file → `exit=1` (`media_refs=0/1`).
5. `apps/web/e2e/t63.spec.ts` stress test (`--grep "search:" --repeat-each 5` across `mobile-320` + `desktop`): **10/10 passed** (1.3m, 0 failures; re-verified after `field.press("Enter")` nit).
