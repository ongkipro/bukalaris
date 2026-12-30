# Bukalaris — operations runbook

How to run the project on one machine, and what people do by hand once it serves
stores: open a store, record a transfer, help a seller sign in, close a store,
replace a secret, restore. The server, the first deploy and a rollback are in
`docs/DEPLOY-COOLIFY.md`; the server is prepared, the site is not online yet. Commands run from the repository root unless stated. Scripts in
`scripts/` are Bash and talk to Postgres through the compose container
(`bukalaris-db-1` on network `bukalaris_default`), because the database
listens on `127.0.0.1:5442` only.

> **Direction update (D-27 to D-39, ADR-0013 to ADR-0016; implemented locally on `main` through T-102..T-117, 2026-12-01):** new stores run on seller-owned Mengantar and AutoLaris keys (`T-104`..`T-107`, `T-115`), seller bank transfer (`T-113`), two root domains with store-host checkout (`T-102`, `T-103`), digital products (`T-111`, `T-112`), and the seller-run affiliate programme (`T-108`..`T-110`). Legacy platform-held money, Partner Mengantar, and COD reconciliation sections below apply only to legacy `platform_held` stores (unused for `seller_owned` stores, review deferred to `T-118`). No command changes.

## Start / stop

```bash
docker compose up -d db --wait      # Postgres 17 (project name is fixed to "bukalaris" in docker-compose.yml)
pnpm install --frozen-lockfile
cp .env.example .env                # first time only; dev placeholders, never real secrets
scripts/db-roles.sh                 # only for a compose volume created before T-27 (roles + ownership; idempotent)
pnpm db:migrate && pnpm db:seed     # migrate as bukalaris_owner, seed through the platform role; seed is idempotent
pnpm dev                            # http://localhost:3000 (PORT in .env for worktrees)
pnpm db:seed:demo                   # optional: four fictional demo stores (docs/DEMO.md); `-- --reset` rebuilds them
pnpm --filter @bukalaris/db worker  # outbox worker (payment instruction, order e-mails, ad signals, shipment booking/tracking); `-- --once` for a single pass
pnpm --filter @bukalaris/db cleanup # one-shot: idle carts (> CART_IDLE_HOURS, default 168), old rate-limit windows, signal context > 30 days, sign-ins expired > 30 days; the last good and failed run show on /admin/ops; buyer-data retention only when BUYER_DATA_RETENTION_DAYS is set (off by default, Q-11)
docker compose stop db              # keeps the volume; `down -v` wipes every local database
```

`pnpm dev` runs the web app only. Transfer orders stay `awaiting_payment`
without a reference, no e-mail lands in `/dev/outbox` and no ad signal is
delivered and no shipment is booked or tracked until the worker runs; the e2e config starts it automatically as a
second `webServer`. Root scripts: `dev`, `build`, `lint`, `typecheck`, `test`,
`e2e`, `db:generate`, `db:migrate`, `db:seed`, `db:seed:demo`, `db:backup`,
`db:backup-health`, `db:restore-rehearsal`, `ops:check`, `migrations:check`, `map:check`, `verify:ledger`, `verify`, `verify:docker`
(`package.json`); worker, cleanup and `bootstrap:console` have no root alias
(`packages/db/package.json`).

Parallel git worktrees: each has its own `.env` with `bukalaris_<track>`
databases and its own dev/e2e ports (AGENTS.md "Commands": `bukalaris_<track>[_test|_e2e]`;
the M2 track table is archived in `docs/archive/AGENTS-m2-tracks.md`). All of them
share the one compose container.

## Database roles (T-27, ADR-0005)

The app connects as `bukalaris_app` (`DATABASE_URL`, row-level security applies),
the Owner console, worker and cleanup as `bukalaris_platform` (`PLATFORM_DATABASE_URL`,
BYPASSRLS) and the migrator as the schema owner `bukalaris_owner`
(`MIGRATION_DATABASE_URL`). Locally the passwords equal the role names
(`packages/db/docker/05-roles.sql`); a fresh compose volume creates the roles and
owner-owned databases itself, the Vitest/Playwright setups do it for their
disposable databases, and `scripts/db-roles.sh [db]` upgrades an existing dev
database (creates roles, transfers ownership of every table/sequence/function to
`bukalaris_owner`; then run `pnpm db:migrate`). A worker started without
`PLATFORM_DATABASE_URL`, or a migration without `MIGRATION_DATABASE_URL`, fails
at start with the variable's name. Symptom of a wrong role: a seller/storefront
page that renders empty lists everywhere means the request did not run in a store
context (see `packages/db/src/platform/tenant.ts`); `permission denied for table …` means
a code path reached a table the app role has no grant on (`docs/tracks/rls.md`
has the grant table).

**Upgrading to migration 0011 (chain A foundation).** Stop every outbox worker BEFORE migrating and start the new
build afterwards: the previous worker still writes job status `failed`, which 0011 turns into `dead` and the new
constraint no longer accepts. The migration also needs the five roles of `docs/DEPLOY-COOLIFY.md` "Database roles".

**Upgrading to migration 0051 (returned goods wait for a check).** Stop every outbox worker BEFORE migrating and start
the new build afterwards: the previous worker puts a returned order back into stock itself, while 0051 also opens a
return line for it, so "Layak jual" would add the same goods a second time. A first deploy that already contains 0051
needs nothing.

## Verify (release gate)

| Command | What it proves | Typical duration (2026-10-06, this machine) |
|---|---|---|
| `pnpm verify` | `ops:check` → `migrations:check` → `map:check` → `lint` → `typecheck` → `test` (Vitest, `*_test` DB) → `build` → `e2e` (Playwright against the standalone build and the `*_e2e` DB); stops at the first failure | ~110 s on 2026-10-06; much longer since M3 (263+ E2E tests): E2E alone about 27 min locally, the whole CI job about 40–47 min on the GitHub runner (T-100) |
| `pnpm verify:docker` | builds `bukalaris-web:local` and `bukalaris-migrate:local`, creates a throwaway `bukalaris_verify_<id>` DB owned by `bukalaris_owner`, migrates it as the owner (`MIGRATION_DATABASE_URL`) twice (the second run proves idempotence), compares the number of policies in `public` with the isolation registry and fails on any registry difference (`scripts/_registry.sh`, T-59), starts the web image as `bukalaris_app` + `bukalaris_platform`, checks `/api/health` 200, `/api/ready` 200, `/s/nope` 404 (DB-backed route), `/login` 200, runs `scripts/bukalaris-probe.sh --mode path --polls 2` against the published loopback port (T-79), Docker `HEALTHCHECK` healthy, process user `app`, writable `MEDIA_DIR` volume, sharp's musl build loading through the server's hashed external and encoding WebP and JPEG (D-54); then (T-84) runs the worker and cleanup from the `migrate` image as `bukalaris_platform`: one `approval.expire` job done and its fixture request expired, scheduler heartbeat, graceful SIGTERM (exit 0, no error lines), cleanup exit 0 removing exactly one idle fixture cart with buyer-data retention off; `VERIFY_BREAK=sharp\|worker\|effect\|cleanup` must make it fail; drops the DB, containers and volume afterwards | ~175 s (≈160 s of it image builds; cached layers make reruns faster) |

`.github/workflows/ci.yml` runs the same two gates on GitHub on every push to
`main` and every pull request (job `verify`: `pnpm verify`; job `image`:
`scripts/verify-docker.sh`); the CI state is tracked in T-100. `VERIFY_PORT=3170 pnpm verify:docker` also publishes the
container on `127.0.0.1:3170` while the check runs; `IMAGE_TAG=<tag>` changes
the image tag.

## Image smoke test by hand

```bash
docker build -f apps/web/Dockerfile -t bukalaris-web .
docker build -f apps/web/Dockerfile --target migrate -t bukalaris-migrate .
docker run --rm --network bukalaris_default \
  -e MIGRATION_DATABASE_URL=postgres://bukalaris_owner:bukalaris_owner@db:5432/bukalaris bukalaris-migrate
# Every secret the web server requires (DEPLOY-COOLIFY "Secrets in production"); without one, every request answers 500.
docker run -d --name web-smoke --network bukalaris_default -p 127.0.0.1:3170:3000 \
  -v bukalaris-media:/data/media \
  -e DATABASE_URL=postgres://bukalaris_app:bukalaris_app@db:5432/bukalaris \
  -e PLATFORM_DATABASE_URL=postgres://bukalaris_platform:bukalaris_platform@db:5432/bukalaris \
  -e BETTER_AUTH_SECRET="$(openssl rand -base64 32)" -e ORDER_LINK_SECRET="$(openssl rand -base64 32)" \
  -e ACCOUNT_SEARCH_FINGERPRINT_KEY="$(openssl rand -base64 32)" -e KEYRING_BUYER_FINGERPRINT="k1:$(openssl rand -base64 32)" \
  -e KEYRING_SHIPPING_CREDENTIALS="k1:$(openssl rand -base64 32)" -e KEYRING_INTEGRATION_TOKENS="k1:$(openssl rand -base64 32)" \
  -e BETTER_AUTH_URL=http://localhost:3170 -e STORE_ROOT_DOMAIN=localhost bukalaris-web
curl -i http://localhost:3170/api/health          # 200 {"ok":true}
docker inspect -f '{{.State.Health.Status}}' web-smoke   # healthy after ~30 s
docker rm -f web-smoke
```

Containers must join `bukalaris_default` and use host `db:5432`; `localhost:5442`
does not exist inside a container. `AUTOLARIS_CALLBACK_SECRET` and
`KEYRING_PAYMENT_CREDENTIALS` are needed only together with
`PAYMENT_GATEWAY=autolaris` (D-79).

> **Direction note (D-28, ADR-0014, implemented in T-102/T-103):** the local smoke test above sets one root (`STORE_ROOT_DOMAIN=localhost`), which stays valid for local development. Production sets two separate roots: `PLATFORM_ROOT_DOMAIN` (`bukalaris.com`) and `STORE_ROOT_DOMAIN` (`bukalaris.id`).

## Media volume

Product images are files under `MEDIA_DIR` (web image default `/data/media`,
local dev default `./var/media`, both git-ignored): per upload one WebP per stored
width and one JPEG at the top width (`<storeId>/<id>-<width>.webp|jpg`, D-54); the
uploaded original is not kept. Rows from before D-54 (local demo data only) have no
such files: they show no image, and `db:restore-rehearsal` counts them as missing, until
`pnpm db:seed:demo --reset`. The image pre-creates
`/data/media` owned by uid/gid `10001:10001` (user `app`), so:

- a Docker named volume mounted at `/data/media` works without any chown
  (Docker copies the ownership from the image on first use);
- a host directory (bind mount) needs `chown 10001:10001 <dir>` once;
- the volume is part of the backup set (`tar` the directory or snapshot the
  volume together with a database dump), and one web replica at a time.

Buyer proof-of-transfer images (T-113, bank transfer) are a second, private
store under `PRIVATE_MEDIA_DIR` (required in production; locally
`<repo>/var/private-media`, git-ignored). Mount a separate persistent volume
there for the web container and the cleanup command (the same path in both),
owned by `10001:10001`. Never mount it under `MEDIA_DIR`: the public media route
must not reach it. The cleanup command deletes the files 90 days after the order
closed (retention class `payment_proof`; the period is set by a migration and has
no screen) and keeps the database rows; back the volume up with the
database dump, and treat the backup as personal data.

## Backup

```bash
pnpm db:backup                       # DATABASE_URL from env or .env; prunes dumps > BACKUP_RETENTION_DAYS (14)
scripts/db-backup.sh postgres://bukalaris:bukalaris@localhost:5442/bukalaris_e2e   # any local database
pnpm db:backup-health                # exit 1 if newest dump is missing, 0 bytes, or > 2x schedule interval (7200 s)
scripts/db-backup-health.sh --interval-seconds 3600 --offsite-status /var/run/bukalaris-offsite.status --require-offsite
```

Writes `var/backups/<db>-<UTC timestamp>.dump` (`pg_dump -Fc`;
owners and ACLs are kept on purpose, because the role grants are part of tenant
isolation and a dump without them restores a database the app role cannot read;
never add `--no-owner` or `--no-acl`), verifies readability with `pg_restore --list`,
prints size, duration and TOC entries, and prunes older dumps **strictly by age**
(`scripts/db-backup-health.sh --prune`, default `BACKUP_RETENTION_DAYS=14`, set `0` to disable; never count-based and never deletes the newest dump).
`scripts/db-backup-health.sh` checks backup freshness by age (`> 2 × interval`, default 7200 s for D-19 hourly RPO) and optional offsite upload status (`status=ok` + fresh `timestamp=<epoch>`).
`var/` is git-ignored. Copies that leave the machine: "Offsite copy" below.
The script refuses database names outside `bukalaris*`.
Against another Postgres container: `DB_CONTAINER=<name> PG_USER=<user>`; on a local host running native PostgreSQL 17 without Docker: `DB_CLIENT=host PGHOST=127.0.0.1 PGPORT=5442`.

## Offsite copy (D-19, DR-1; on the server, not running yet)

Ready since 2026-12-31: the private bucket `bukalaris-backup` with both rules of step 2, `age`, the scripts in `/opt/bukalaris-backup` and the units `bukalaris-offsite.service` and `.timer` (15 minutes past the hour). Missing: the bucket's token and the recipient in `/etc/bukalaris-offsite.env`; then `systemctl enable --now bukalaris-offsite.timer`.

`scripts/backup-offsite.sh` encrypts the newest dump with [age](https://age-encryption.org) and stores it in a Cloudflare R2 bucket; once a day it does the same with the picture and proof folders. The server holds the public key only, so neither the server nor the bucket can open a copy.

**Set up, once:**

1. On a computer that is not the server: `age-keygen -o bukalaris-backup.key`. The line `Public key: age1...` is the recipient. Keep the file offline in two places held by two named people. Without it every copy is useless, and nobody can make it again.
2. In Cloudflare: a private R2 bucket used for nothing else, a lifecycle rule that deletes objects after 30 days, a [bucket lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) rule of 14 days for the whole bucket (`npx wrangler r2 bucket lock add <bucket> --name keep-14-days --retention-days 14`), and an R2 API token with "Object Read & Write" on that bucket only. The lock is what keeps somebody who holds the server's token from deleting the copies of the last 14 days; the token cannot change the rule.
3. On the server: install `age` 1.x, copy the script, and put `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `BACKUP_ENCRYPTION_RECIPIENT` in a file only root can read. Never put them in the web or worker settings.
4. Run it every hour, some minutes after the dump. Give `--pattern` the names the scheduled dump writes, and one `--files` per folder:

   ```bash
   scripts/backup-offsite.sh --dir <dump folder> --pattern '<names>' --files media=<media volume> --files proofs=<private media volume> --status /var/run/bukalaris-offsite.status
   ```

5. Watch it: `scripts/db-backup-health.sh --dir <dump folder> --pattern '<names>' --offsite-status /var/run/bukalaris-offsite.status --require-offsite` exits 1 when the last copy failed or is older than two hours.

A stored object is never replaced or deleted by the script. Files change once a day in the copy, so up to a day of new pictures and proofs can be lost; the database loses up to an hour.

**Restore from the offsite copy** (rehearse it before the first store; the offsite backup counts as proven only after that):

1. Download `db/<newest>.age` and the newest `files/media-<day>.tar.age` and `files/proofs-<day>.tar.age` from the bucket to the computer that holds the key.
2. `age -d -i bukalaris-backup.key -o <name>.dump <name>.dump.age`, and for each archive `age -d -i bukalaris-backup.key <archive> | tar -xf - -C <empty folder>`.
3. Rename the dump to `<database>-<UTC>.dump` if it has another form, then follow "Restore rehearsal" with `RESTORE_MEDIA_DIR` and `RESTORE_PRIVATE_MEDIA_DIR` set to the two folders. Restoring into the live database is a separate, approved action: "After any real restore".
4. Delete the opened files afterwards: they hold buyers' data in the clear.

## Off-box probe (T-79, local rehearsal)

```bash
# One-host path mode (local build or dev server)
scripts/bukalaris-probe.sh --mode path --base-url http://127.0.0.1:3000 --store-slug toko-a --polls 2

# Host mode (DOM-5 / OBS-6 / two roots; start server with HOSTNAME=0.0.0.0 PLATFORM_ROOT_DOMAIN=bl.localhost STORE_ROOT_DOMAIN=shop.localhost)
scripts/bukalaris-probe.sh --mode host --scheme http --port 3000 \
  --platform-root bl.localhost --store-root shop.localhost \
  --store-slug toko-a --connect-to 127.0.0.1:3000 --polls 2
```

Self-contained Bash + `curl` (+ `openssl` for HTTPS TLS trust and expiry `--min-tls-days`, default 14). Read-only (`GET` only, never writes state or prints bodies). In production, run from an independent off-box host over HTTPS (`--scheme https --platform-root bukalaris.com --store-root bukalaris.id --polls 2`; add `--check-buyer` / `--check-logs` once T-58 / T-69 ship).

## Restore rehearsal

```bash
pnpm db:restore-rehearsal            # newest var/backups/*.dump
scripts/db-restore-rehearsal.sh var/backups/<file>.dump
scripts/db-restore-rehearsal.sh --source-lost var/backups/<file>.dump   # source database gone, loss accepted
RESTORE_MEDIA_DIR=/path/to/media RESTORE_PRIVATE_MEDIA_DIR=/path/to/private-media \
  scripts/db-restore-rehearsal.sh var/backups/<file>.dump
```

Restores into `bukalaris_restore_<time>_<pid>`, then replays the erasures into
it (SEC-23, T-33, D-52). `packages/db/src/erasure-replay.ts` opens the copy and
the source database (named by the dump file, `<db>-<UTC>.dump`) as
`bukalaris_platform`: `PLATFORM_DATABASE_URL` from the environment or `.env`,
the database passed by name (a `database` URL parameter is refused), each pool
proving its role (SEC-25) and `current_database()`, the source on a read-only
connection. From the source it reads three erasure classes: `order_redaction`
records (seller redaction and the retention job), seller session erasures (the
`privacy.redact_sessions` audit rows, which keep only a digest of the key) and
the checkout sessions that hold no contact there. Before it writes anything it
matches them to the copy: a store the two share must have the same creation
time, a record about an order in the copy must name the same order (cart,
creation time, request hash), every record and session erasure of the copy must
be in the source unchanged, a session must be the same session (cart, public id,
creation time), and the copy must not be past the source: no newer order, no
newer audit row other than the replay's own, no higher checkout session id
handed out (the identity sequence, which the 30-day session purge does not
lower). One mismatch (`erasure: mismatch: …`; a dump checked against a re-seeded
or wrong source, the two databases swapped, or a copy written to after the
restore) and nothing is written, exit 1.

It then re-applies, through the redaction's own code (`scrubOrders` and the
session overwrite in `seller/commerce/privacy.ts`; no column list in shell SQL):
each original redaction batch on its orders in the copy, together with the
sessions it matched (cart and buyer contact, read before the overwrite) and the
session on the cart of each order placed after the dump (found by the source
order's `cart_id`); each session erasure the copy lacks, matched again by the
same key digest; and every other session that holds no contact in the source
but does in the copy (another session of a buyer whose order was placed after
the dump, or one the buyer emptied). Missing records are copied verbatim. It
writes one `privacy.redact_replay` audit row per batch that changed something,
one per replayed session erasure and one per store for the third kind. Then it
checks, in a transaction that is rolled back, every planned order (its record is
there, and the same overwrite run once more changes nothing, digital grants
included) and every planned session (it holds no data), and prints

```text
erasure_replayed=<held> expected=<planned orders + sessions> orders=<held>/<n> sessions=<held>/<n> written=<records copied> orders_absent=<records of orders placed after the dump> session_erasures=<replayed> mismatches=<n> source=<source db|none>
```

Exit 0 only when everything planned holds; 1 on a failure (one `erasure: order
<store>/<id> …` or `erasure: checkout session <store>/<id> …` line each, internal
ids only), a mismatch or a connection error; 2 on a usage error. Only a mismatch
writes nothing: after a failed check the batches applied before it stay
committed (each is its own transaction), so fix the cause and run it again,
which is idempotent (what holds is not rewritten, and the replay's own audit rows
mark its session erasures as applied). A record already
in the dump changes nothing, except when buyer data came back after it was made
and before the dump was taken: an order redacted with an override before it was
paid gets an active digital grant, and in a store with an ad destination a
purchase signal with an empty `user` block, when the payment lands; the replay
revokes and strips them and writes its
audit row, so `audit_log` then has one row more than the source (D-52; a late
mail bounce keeps the `[dihapus]` body since T-33).

The rehearsal then prints per-table row counts of
the replayed copy next to the live source database, checks that the Drizzle
migrations journal exists and that no store-owned row points at a missing
store, asserts every table owner, policy, per-role table/column grant and `SECURITY DEFINER` function against the isolation registry (`scripts/_registry.sh`, T-59) plus the app role's read with and without a store context (`rls_ok`), and verifies that every stored file of every `media` row (each WebP width and the JPEG, D-54) exists under `RESTORE_MEDIA_DIR`/`MEDIA_DIR` (`media_refs`) **and** every non-purged `payment_proof` file (`files_purged_at is null`, T-113) exists under `RESTORE_PRIVATE_MEDIA_DIR`/`PRIVATE_MEDIA_DIR` (`private_media_refs`), then drops the scratch database (also on failure). The summary line carries
`erasure_replayed=<replayed>/<expected>` and `source=<db|none|missing>`. Exit code
1 when a count differs, the erasure replay fails, mismatches or prints nothing,
the source database is gone without `--source-lost`, or any check fails. Counts
differ legitimately when the source changed after the dump in other ways than
erasures (a replayed batch or session erasure changes the same row counts as the
original: the record, one audit row, the deleted click context; an order placed
after the dump, or a session the buyer emptied after it, does not). A real
restore into a live database is a separate, approved action (DR-1); this script
never writes to the source. Buyer erasure, click purges and tax crypto-erasure
have no records yet (T-58, Q-11, dormant tax engine), so order redactions and
seller session erasures are the classes replayed.

**Owner decision (open, T-33): erasures when the source database is lost.**
Erasures made after the dump are read from the source database. When it is gone
(a real disaster), they are gone with it: the rehearsal fails with
`erasure_replayed=no_source` unless `--source-lost`
(`scripts/db-restore-rehearsal.sh --source-lost <dump>`) acknowledges the loss;
then only the dump's own records are replayed and the summary says `source=none`.
Every erasure made since the dump that is restored comes back with the data: one
dump interval at best (RPO 1 hour under D-19), longer when that dump is older
than the newest one (a corrupt or missing newer dump). No document says where
such records must live outside the database (SEC-23, PRIV-4 and DR-1 restore
rule 2 require the replay but name no journal), so none is built. The owner
chooses: an append-only erasure journal outside the database (for example next
to the offsite dumps), WAL archiving (DR-1 option C) to shrink the window to
minutes, or accepting the window.

### A real restore: the database is lost or damaged

Needs the owner's approval. The new database gets another name, so the damaged one stays as evidence and as the source of erasures.

1. Stop `web`, `worker` and `cleanup`. Write down the time and what happened. If personal data may have leaked, start "Personal data leaked" now: its clock runs.
2. Choose the newest good dump: on the server, else from R2 ("Offsite copy"). `pg_restore --list <dump>` must read it.
3. Same cluster: the roles exist. New cluster: create them first (DEPLOY-COOLIFY "Database roles"), with the passwords from the offline copy.
4. `createdb -O bukalaris_owner bukalaris_<date>`, then `pg_restore --exit-on-error -d bukalaris_<date> <dump>` as the superuser. Never `--no-owner` or `--no-acl`.
5. Put back both file volumes when they are lost as well, owned by `10001:10001`.
6. Follow steps 1 to 3 of "After any real restore": the isolation check and the erasure replay.
7. Point the three URLs (`DATABASE_URL`, `PLATFORM_DATABASE_URL`, `MIGRATION_DATABASE_URL`) at the new database and set `billing_control.jobs_frozen` before the worker starts.
8. Start the stack at the commit that was running. `migrate` brings the schema up to it. Run the probe, sign in, open one store and one order.
9. Do step 4 of "After any real restore", then lift the freeze. Tell the sellers which hour is missing: orders placed after the dump are gone and buyers may still write about them.

### After any real restore (not a rehearsal)

> **Direction note (D-27, D-29, ADR-0013, ADR-0015; implemented in T-107, T-109):** the payout freeze and seller-payout reconciliation in steps 1 and 4 apply only to legacy `platform_held` money. A `seller_owned` store has no platform payout, refund or COD batch, and affiliate commission is paid by the seller outside Bukalaris (T-53 is superseded, so no affiliate payout freeze exists). The billing freeze (`billing_control.jobs_frozen`) for subscription invoices and steps 2 and 3 always apply.

1. Keep the web application and the worker stopped until step 3 has exited 0: before the replay the storefront and Seller Admin serve the erased buyer data again, and the worker can send mails that were pending in the dump for orders redacted after it. From then until step 4 is done, keep them stopped or run them with billing and provider-write jobs frozen. `billing_control.jobs_frozen` (T-50) freezes subscription billing; for legacy `platform_held` stores only, `payout_control.frozen` (T-37, `/admin/payouts`) freezes legacy payouts, refunds and COD batch apply (a restored dump normally carries `frozen = false`; set `frozen = true` as `bukalaris_owner` before starting if any legacy platform-held funds exist).
2. Check isolation on the restored database: grants per role and policies against
   the registry (`scripts/db-restore-rehearsal.sh` / `scripts/_registry.sh`). The roles must exist before the
   restore.
3. Replay the erasures before anything reads the restored data:
   `node packages/db/src/erasure-replay.ts --restored <restored db> --source <old db>`
   with `PLATFORM_DATABASE_URL` of that cluster in the environment (no
   `database` parameter in it). The old database holds the order redactions and
   session erasures made after the dump and is only read; the restored one is
   the only one written. When the old one is lost, run
   `node packages/db/src/erasure-replay.ts --restored <restored db> --source-lost`
   only after the owner accepted that loss (owner decision under "Restore
   rehearsal"). Positional arguments are refused (exit 2). The run must exit 0
   and show `erasure_replayed=N expected=N` with equal numbers and
   `mismatches=0`. A mismatch writes nothing: the old database is not the
   restored dump's source, the two names are swapped, or the restored database
   was written to after the restore (then go back to step 1). A failed check
   (exit 1 with `erasure: order …` or `erasure: checkout session …` lines)
   leaves the batches already applied in place: fix the cause and run the same
   command again. Buyer erasure, click purges and tax crypto-erasure have no
   records yet and follow PRIV-4 once they exist.
4. Reconcile against bank and provider evidence: every `requested`, `processing`
   and `paid` payout (seller and affiliate), subscription invoice and refund. A
   payout that shows `requested` but was already transferred is marked from the
   evidence, never paid again; unknown outcomes stay `processing`. Only then
   unfreeze and start the worker, and record who, when and which evidence.

## Rotating `BETTER_AUTH_SECRET`

The secret is the base of every auth secret: the one-host `local` surface uses it
directly, and the Owner, Seller, Affiliate and Buyer surfaces derive theirs from it
unless `AUTH_SECRET_<SURFACE>` is set (`surfaceSecret` in `apps/web/src/lib/auth.ts`);
cart and checkout CSRF tokens are keyed with it directly (`apps/web/src/lib/auth-csrf.ts`), and
the `?error=` notice key is derived from it (`apps/web/src/lib/notice-token.mts`, D-53: notices in flight show the fixed line;
a web server without it, or with fewer than 32 characters, refuses to serve: `apps/web/src/instrumentation.ts`).
Rotating it signs out every session on the surfaces whose secret comes from it and
invalidates every rendered form token (the user reloads the page). Passwords are
hashed separately and are not affected, but stored data does depend on it:

- **TOTP secrets and backup codes.** Better Auth's two-factor plugin (1.7.7; key source unchanged in 1.7.30) encrypts
  `two_factor.secret` and the backup codes with the surface secret (read from the
  installed package, `better-auth/dist/plugins/two-factor/index.mjs`; not reproduced
  by a test). A rotation that changes a surface secret leaves every TOTP enrolment of
  that surface unreadable, so its users cannot pass MFA until their second factor is reset and
  enrolled again; when no `staff.manage` holder can sign in any more, the
  out-of-band procedure of "Console bootstrap and recovery" below applies. An
  explicit `AUTH_SECRET_<SURFACE>` keeps that surface's secret unchanged when the
  base rotates.
- **Fallbacks.** `ORDER_LINK_SECRET` has none since T-126: the worker and a
  production web server refuse to run without it, and changing it invalidates every
  order-status link already mailed (`packages/db/src/ops/jobs/notify.ts`).
  `ACCOUNT_SEARCH_FINGERPRINT_KEY` has none since T-131: production does not start
  without it. Changing it means new account-search fingerprints no longer match those in
  earlier audit rows (`packages/db/src/ops/accounts-governance.ts`).
  Since T-131 (D-61) a production worker exits, and a production web server answers every
  request with 500, when:
  - a required secret is missing;
  - a set secret is short, malformed or shared with another purpose;
  - outside the loopback harness, a value carries a placeholder marker word.
  The error (`SEC-22: …`) names the variables, never a value.

1. Generate: `openssl rand -base64 32`.
2. Local: replace the value in `.env`, restart `pnpm dev` or the container.
   Deployed: update the Coolify secret, redeploy the web application.
3. Verify: existing sessions receive 401 and a fresh sign-in works
   (`/login`). Rate limiting (3 sign-ins per 10 s per IP in production builds)
   applies while you test.

Rotate immediately if the value was ever printed, committed or pasted into a
prompt. Never write a secret into docs, memory or the repository.

Compose stack (T-160): `AUTH_SECRET_OWNER`, `AUTH_SECRET_SELLER`, `AUTH_SECRET_AFFILIATE` and `AUTH_SECRET_BUYER` are passed to `web` when they
are set. To keep authenticators readable, set them to the old derived values **in the same deploy** that changes the base secret.

## Withdrawing HSTS (T-94)

Removing `HSTS_MAX_AGE` does not clear a policy a browser already stored; it lasts until its max-age ends. Serve `HSTS_MAX_AGE=0` over working HTTPS
instead: each browser forgets the host at its next visit. Steps and the ramp: `docs/DEPLOY-COOLIFY.md` "HSTS".

## Rotating the Mengantar Partner Secret (legacy T-48 only — unused for `seller_owned` stores)

> **Superseded for `seller_owned` stores (D-27, D-31, ADR-0013; implemented in T-104..T-107):** the owner chose on 2026-11-14 not to rotate this secret and accepts the exposure (D-31, owner answer 1). No `seller_owned` store uses the Partner Secret, and calls on a seller's own key are not gated by it. The T-48 entry gate keeps the dormant Partner path closed without rotation evidence. This procedure is not a launch gate for `seller_owned` stores and is kept only if a legacy platform-held Partner path ever returns.

The Partner Secret was pasted into a chat on 2026-10-27 (ADR-0007), so it counts
as exposed and is replaced before the first partner call, sandbox included.

1. Ask Mengantar to replace the Partner Secret (replacement on request is
   documented in ADR-0007).
2. Put the new value only in the secret store (`MENGANTAR_PARTNER_SECRET`); never
   in a chat, a document or the repository.
3. Redeploy the worker (the web process never holds it).
4. Make one bounded read-only partner call from the allow-listed production egress
   IP and check it succeeds.
5. Record the rotation date in DEPLOY-COOLIFY "Pre-go-live gates" (the date, never the value).

## Rotating a sealing key (key ring)

Follow DEPLOY-COOLIFY "Key ring and rotation": add the new key as the ring's second
entry and deploy web and worker, then move it to the front and deploy again; let the
ring's re-seal job (JOB-23, JOB-25 or JOB-40) rewrite the envelopes, verify that no
envelope carries the old id and that the worker logged no `*.reseal_skipped` line
(many lines in one run for rows under one key id mean that key is wrong: the line names
the store and the code, and the rows hold the key id (`key_id`, `webhook_key_id`, the
`v2.<key id>.` prefix of a token); compare that key with the offline backup before
asking any seller to enter a value again), and drop the old key only after every retained backup that holds envelopes under it
has expired. Keep the offline key backup in step (14, secrets and keys backup).

> **Active rings (D-27, ADR-0013; implemented in T-104, T-106, T-115, T-133):**
> - `KEYRING_SHIPPING_CREDENTIALS` (`shipping_credentials`) seals each store's own Mengantar API key and Webhook Secret.
> - `KEYRING_PAYMENT_CREDENTIALS` (`payment_credentials`) seals each store's own AutoLaris key.
> - `KEYRING_INTEGRATION_TOKENS` (`integration_tokens`, D-63) seals each store's Meta and TikTok server tokens.
>
> Hourly worker jobs re-seal all three. Losing a ring without an offline backup requires affected sellers to re-enter their keys or tokens.
>
> **Moving the Meta/TikTok tokens onto the ring (once, T-133):** set `KEYRING_INTEGRATION_TOKENS` to a fresh key and keep `INTEGRATION_TOKEN_KEY`, then deploy web and worker. JOB-40 re-seals the `v1.` tokens under the ring on its hourly runs, up to 100 per run; a token that does not open is logged as `integration.tokens.reseal_skipped` and tried again every hour. While a `v1.` token remains and `INTEGRATION_TOKEN_KEY` is unset, each such token is logged with `no_token_key` and the job fails after the sweep: set it back. When `select count(*) from signal_destination where split_part(token_ciphertext, '.', 1) = 'v1'` returns 0, unset `INTEGRATION_TOKEN_KEY`. A `v1.` token skipped every hour does not open with that key either: its seller has to enter the token again (SC-23, `/seller/marketing`).

## A secret leaked

Replace it at its source first, then in Coolify, then deploy web, worker and cleanup together. Write down when it was replaced, never the value.

| Secret | Replace at | What stops working |
|---|---|---|
| `CLOUDFLARE_EMAIL_API_TOKEN`, `CLOUDFLARE_SAAS_API_TOKEN` | Cloudflare: make a new token, deploy, delete the old one | nothing |
| R2 access key of the offsite copy | Cloudflare R2, then the root-only file on the server | nothing; the copies stay closed without the offline key |
| Offline backup key | a new key pair; the new recipient on the server | every older copy can be read by who has the key: delete those copies once new ones exist and one was restored |
| A database password | `ALTER ROLE <role> PASSWORD` as the superuser, then the matching URL | requests fail between the two steps; do them together |
| `ORDER_LINK_SECRET` | `openssl rand -hex 32` | every order link already mailed; the shop has to send buyers their status |
| `BETTER_AUTH_SECRET` | "Rotating `BETTER_AUTH_SECRET`" | sessions and authenticators |
| A `KEYRING_` value | "Rotating a sealing key (key ring)" | nothing when done in that order. The sealed keys themselves count as leaked too if the database may have been read: sellers must then replace them at Mengantar, Meta and TikTok |

`KEYRING_TAX_IDENTITY` has a re-seal function (`packages/db/src/tax/reseal.ts`) that no job calls: keep the old key in the ring until one does.

## Personal data leaked

UU 27/2022 article 46 asks for a written notice within 3 x 24 hours to the people concerned and to the authority. Whether a case falls under it is for the adviser (`docs/legal/README.md`).

1. Write down the time you knew. Name one person who leads.
2. Stop the leak: suspend the account, replace the secret, or take the site offline. Keep the logs, the audit rows and a dump; delete nothing.
3. Establish what was seen: which stores, which kind of data, how many people, from when until when. `/admin/audit` and `/admin/logs` show what staff and the system did.
4. Ask the adviser the same day. For buyers of a store the seller is responsible, so tell those sellers at once with what they need for their own notice.
5. The notice says which data, when and how it happened, and what was done about it.
6. Afterwards: the cause, the repair and a test that would have caught it, in the case and in `BUILD-LOG.md` without personal data.

## Console bootstrap and recovery (T-60: script exists; the two named people are an owner action)

IAM-15 sensitive grants need an approver who already holds the capability and is
neither the requester nor the grantee, so the first holders of `staff.manage` and
`break_glass.approve` cannot be created inside the product, and the product
cannot recover when the last holder leaves or loses their TOTP device. This
procedure is out of band by design.

- **People.** Three people receive a console account in the first run (D-85: two holders can never give each other a
  sensitive capability, and no screen adds a third). Two named people take part in every run: the operator who runs the
  script and a witness; they may be two of the three. Names: **not assigned yet (owner action before the
  pilot)**; record them here as name and role, never with credentials.
- **Tool.** `pnpm --filter @bukalaris/db bootstrap:console -- --holder <a> --holder <b> --holder <c> --runbook "<entry>" [--create] [--recovery]` (T-60) runs on the server
  with `MIGRATION_DATABASE_URL`, never from the web application and never with the platform login. It refuses to run
  while two or more active `staff.manage` holders exist, also with `--recovery`, which only changes the source it records. It cannot
  see whether a holder can still sign in: the two people establish that before a recovery run.
  It selects exactly one existing sign-in identity by verified e-mail, creates the
  `platform_operator` row, grants `staff.manage` and `break_glass.approve` and
  writes one `operator_grant_event` per grant with source `system_bootstrap`
  (recovery: `system_recovery`) and no approval request.
- **`--create`** (T-160) makes the account of a holder who has none, without a password. The holder sets one through "Lupa kata sandi" on the
  Owner host, so mail must work first. On a first deployment pass all three holders in one run.
- **Procedure.** (1) Both people present; the target identity is confirmed out of
  band. (2) Read the whole command and every e-mail address aloud; the script has no
  dry run. (3) Run it once. (4) The new holder signs in
  and enrols TOTP. (5) The event rows are counted against the plan and a log entry
  (date, who, reason) is signed by the witness and kept outside the repository.
- **After.** The product enforces the matrix and the last active `staff.manage`
  holder cannot be removed (UX-22); recommended, not decided: keep at least two
  active holders so a lost TOTP device does not need recovery. Bootstrap and
  recovery events appear in the audit viewer, notify every `audit.read` holder
  and are reviewed at the next access review.
- **Staff MFA reset** goes only through `staff.manage` with four-eyes
  (`mfa.reset`), never through `accounts.support`. If no holder can sign in, this
  same script is the only path, again by two named people and recorded as
  `system_recovery`.

## Opening the first store (T-160, T-164)

Each step needs the one before it. `e2e/first-store.spec.ts` walks the console
people and steps 5 to 7 in a browser.

1. **Check the settings.** Run the `check` service of
   `docker-compose.production.yml`. It names every setting on which web or worker
   would refuse to start, and shows no value. `PAYMENT_GATEWAY` stays unset.
2. **Three console people.** Create all three in one run of
   `bootstrap:console --create` (section above). Each sets a password through
   "Lupa kata sandi" on the Owner host and enrols an authenticator. On
   `/admin/staff` one of them asks for a sensitive permission for another and the
   third approves. Two holders cannot do this for each other and no screen adds a
   third (D-85). The first run gives only `staff.manage` and `break_glass.approve`, so
   hand out before step 3:
   - **sensitive, each to two people** (the one who approves an action must hold its
     permission too): `billing.manage` and, not sensitive, `billing.read` for the same
     two people (without it the billing pages stay closed), `shipping.manage`,
     `providers.manage`, `accounts.support`;
   - **one person is enough:** `settings.manage`, `tenants.read`, `tenants.manage`,
     `cases.read`, `cases.write`, `accounts.read`, `ops.read`, `ops.jobs.manage`,
     `logs.read`, `audit.read`, `ops.issues.manage` (reports from sellers), `tax.manage`
     for who exports the faktur list, and `finance.read` for who follows the money;
   - **best for all three:** `dashboard.read`, the first page after sign-in.
   A change of permissions signs that person out.
3. **Seller terms.** Version 1 names AutoLaris and cannot be edited. Publish
   version 2 without it on `/admin/settings` and record the adviser review there.
   Production shipping stays closed until the current version has a review.
4. **Mengantar production.** Set `MENGANTAR_PRODUCTION_ORIGIN`, then on
   `/admin/shipping` record the sandbox pass and open the switch (four-eyes).
5. **Create the store** on `/admin/stores/new` with the owner's e-mail. The owner
   gets an invitation. When it is lost or expired, send it again from the store's
   page; the earlier link then stops working.
6. **The owner sets the store up** from the checklist on `/seller`: terms, own
   Mengantar key, pickup point, couriers with COD. A bank account is optional.
7. **Subscription.** The store starts in its trial. Before the first trial ends,
   one person asks for the subscription bank account on `/admin/settings` and a
   second approves it: until then a seller sees no account to transfer to. After the
   trial, record transfers as in "Recording a subscription transfer"; a free month
   also needs a second person. Check that "Jadwalkan pengingat email" is on
   (`/admin/billing?tab=paket`, "Atur penjadwal"): it starts off, and without it no
   invoice, reminder or trial mail goes out.

## Recording a subscription transfer (D-79, T-195, T-204)

Two people with `billing.manage`. The rules are in `docs/11-BILLING-PAYMENTS.md`.

1. **Find it on the bank statement first.** A seller's "Saya sudah transfer" is a
   statement, not proof. Match the amount, the date and the sender. The open ones are
   counted on `/admin/billing`.
2. **Ask.** On the invoice, enter the bank reference and the date of the transfer (WIB).
   The amount must be exactly that of the invoice, and the oldest unpaid invoice goes first.
3. **Approve.** The second person opens the statement too, then approves.
4. **Record.** The first person runs the approved request. The paid period starts counting
   once. An unused approval changes nothing.
5. **Not on the statement, or the wrong amount:** answer "Belum bisa dicatat" with a
   reason. The seller reads it, gets a mail and may send again. For a wrong amount write
   what arrived and what is still missing ("Masuk Rp 125.000, kurang Rp 13.750"). When the
   rest arrives, record the invoice with both bank references. The earlier answers stay on
   the invoice page. While a transfer waits for the second person, the claim cannot be
   answered; cancel or reject the request first.
6. **Recorded on the wrong invoice:** use the correction on that invoice (two people). It is
   refused after a faktur or a later paid period; then it is a refund question for the
   accountant.
7. **Faktur pajak:** made by hand in Coretax from `/admin/billing/faktur` (D-108).

Too much money, or money to give back: agree on it with the seller outside Bukalaris, and
note it on the store's page.

## A seller who cannot sign in

1. **Know who asks.** Compare with the owner's registered e-mail address and open a case on
   `/admin/cases`. Never ask for a password or a code.
2. **Password lost:** "Lupa kata sandi" on the Seller host. If the mail does not arrive, look at
   "Mail does not arrive" first, then send the recovery link from the account's page
   (`accounts.support`, with the case). It works once and for a short time.
3. **Authenticator lost:** the backup codes. Without them, one person asks for a second-factor
   reset, a second approves it, the first runs it.
4. **The e-mail address is lost too:** stop. Staff cannot move a store to another person; that
   is switched off (D-19). Note it in the case and take it to the owner of Bukalaris.
5. **Account suspended:** restore it first; a recovery link is refused until then.

## Mail does not arrive

1. Find the person on `/admin/accounts`: "Email terakhir" shows their last five mails and where each
   stands. "Diterima penyedia" means the provider took it: ask the person to look in spam. For a buyer, or
   for all mail at once, use `/admin/ops`.
2. Many jobs waiting and none running: the worker is down. Read its log and restart it.
3. `/admin/ops` groups the failed mails by the provider's answer, with the kind and a masked address per
   mail (`mail_provider_refused` in the worker log says the same).
   401 or 403: the token is wrong or lacks Email Sending. 429: too many messages. Addresses that are not verified
   are refused until the Cloudflare account is on Workers Paid.
4. Fix the cause before any job runs again.
5. Mails under "Belum diketahui" wait for you; nothing sends them again by itself. A group refused with
   401, 403 or 429 was surely not sent: press "Kirim ulang" on the group. Any other may have been sent. Look
   it up in Cloudflare's Email Sending log, then settle it with what you found. Do not repeat it blindly: the
   provider has no protection against a second copy.
6. Password and invitation links expire. Ask for a new one instead of sending an old mail again.

## Closing a store on written request

The seller terms promise this (section 6 of `/syarat-ketentuan`). There is no
`closed` state and no button: a store is `active` or `suspended`. Work through the
steps in order, and note each one on the store's page in `/admin/stores`.

1. **Check who asks.** The request must come from the owner's registered e-mail
   address, or be confirmed from it. Staff of a store cannot close it. Open a case
   on `/admin/cases`.
2. **Let the owner export first.** Suspending a store shuts Seller Admin,
   exports included. Ask the owner to download orders, customers, income, stock,
   analytics and invoices, and to confirm in writing that they have them.
3. **Finish open work.** Orders that are paid but not sent, parcels on the way,
   refunds owed and unpaid affiliate commission stay the seller's duty. Do not
   suspend while buyers still wait, unless the store does harm.
4. **A custom domain:** only the seller side can remove it (Seller Admin). Ask the
   owner to do so now, and to delete the DNS record.
5. **Suspend the store** on its page, with "ditutup atas permintaan pemilik" and
   the case in the reason. Storefront, checkout and digital links stop; order
   status links that buyers already hold keep working. From here the hourly billing
   run writes no new invoice and no reminder for it (T-209).
6. **Close the open invoice.** Void it on `/admin/billing` with the reason. One with an
   open "Saya sudah transfer" must be answered first.
7. **Personal data.** Do not delete rows by hand. Which records must be kept, and
   for how long, is not decided (Q-11, adviser). Tell the owner so, and note the
   open request in the case.

## COD reconciliation batch (legacy `platform_held` stores only — unused for `seller_owned` stores)

> **Superseded for `seller_owned` stores (D-27, ADR-0013; implemented in T-105, T-107):** this procedure does not apply to a `seller_owned` store, the only mode for new stores in the first release (D-31): COD cash goes from the provider to the seller's own account, Bukalaris holds or releases no sale funds, and no reconciliation batch exists for such a store (ADR-0013 section 8). The built code (`packages/db/src/ledger/reconciliation.ts`, `/admin/money/cod-reconciliation`) stays dormant for legacy `platform_held` stores until reviewed under `T-118`.

Legacy rule (ADR-0006, `platform_held` stores only): the seller's sale for a COD order is released to
the seller's available balance only when the parcel is delivered **and** the cash
has been reconciled against provider evidence (under the legacy D-15 platform-managed model; cash custody on `partner_managed` accounts was the `OPEN-F9` gate). Which Mengantar fields prove
reconciliation (order `isReconciliated`, invoices of `typeReconciliation`) is
UNVERIFIED, so until it is observed this procedure runs on evidence that finance
reads from the provider statement, and JOB-33 stays off.

- **Who.** Two different Owner console staff: a preparer (capability
  `payouts.reconcile`, with `finance.read`) and an approver who holds the same
  capability and is not the preparer (four-eyes approval, action
  `cod.reconcile_release`, IAM-15). Break-glass never substitutes for the approver.
- **Cadence.** At least once per working day, and before any manual payout approval
  that depends on COD proceeds. Record the batch date and operator names in the
  batch (SA-53), not in a chat.
- **Evidence.** The provider's remittance statement or reconciliation invoice for
  the period, kept as an opaque reference (file name or statement id) plus its
  total. Never paste bank account numbers, keys or buyer data into the batch or
  into this runbook.
- **Steps.** (1) Open the queue (SA-53): delivered COD orders not
  yet reconciled, with the expected remittance from our ledger. (2) Create a batch
  from the provider statement (a `source = provider` batch from JOB-33 exists only
  once `provider_reconciliation_enabled` is true, OPEN-F8; until then this Owner
  console batch is the only release path). (3) Compare per order: expected versus evidenced amount, and the batch total
  against the statement total. (4) The preparer submits the batch; the approver
  reviews the order list and totals (the approval binds the batch id, list hash and
  totals) and confirms. (5) The confirmed orders' sales are released by JOB-24 at its
  next run; check the released count equals the confirmed count.
- **On a mismatch.** Do not confirm that order. Hold it with a reason (amount
  differs, missing from the statement, duplicate, returned after delivery) and
  keep its sale `pending`. Confirm the rest of the batch only if the totals of the
  confirmed subset still match the evidence. Chase the provider for a missing or
  short remittance and record the reference. A mismatch is never auto-closed and
  never fixed with a ledger adjustment unless a four-eyes `ledger.adjust` is
  approved with its own reason. A hold older than the accepted age (OPEN) appears
  in the risk queue.
- **Freeze.** If the totals disagree by more than the owner's tolerance (OPEN), or
  the evidence looks wrong or duplicated, stop confirming batches and pause seller
  payout approvals that rely on COD proceeds until the cause is found. After a
  database restore, reconciliation batches stay frozen with the payout jobs until
  every open batch is re-checked against the provider (14, restore rules).
- **Never.** Release a COD sale because the courier says `DELIVERED` alone, from a
  tracking status, or by a SQL update; confirm your own batch; reuse one statement
  for two batches.

## AutoLaris payment-only profile request (T-117)

> Paused with the gateway (D-79, 2026-12-23): nothing below applies while `PAYMENT_GATEWAY` is unset.

A store that wants QRIS/VA needs an AutoLaris account limited to payments (the
payment-only profile, ADR-0013 decision 13 and D-31 owner answer 4). It is not
required to open a store: one ready prepaid method is enough (decision 14), and
a listed bank account for bank transfer qualifies on its own (decision 36).
There is no self-serve form: the profile is requested by hand per seller.

- **Who asks.** The seller asks Bukalaris; Seller Admin has no contact or
  ticket screen yet, so the request arrives outside the product (whatever
  channel the seller used). An operator with Owner-console access files it as a
  console issue (SA-50 `/admin/issues`, capability `ops.issues.report`) and
  contacts AutoLaris on the seller's behalf.
- **What is sent to AutoLaris.** The store name, the store slug, the seller's
  legal name, and the e-mail of the seller's OWN AutoLaris account — plus the
  request itself: a payment-only profile for that store. Never any key,
  password or buyer data.
- **How the key reaches the seller.** AutoLaris issues the API key to the
  seller inside the seller's own AutoLaris dashboard. The key never passes
  through Bukalaris staff, chat or e-mail in clear text: the operator never
  sees or forwards it.
- **Where it is entered.** The seller enters the key on `/seller/payments`
  (SC-32, owner, step-up) and ticks the payment-only confirmation
  (`payment_only_confirmed_at`).
- **Recording.** The console issue is the record: date, store slug, requesting
  user, AutoLaris reference number and outcome go in its text and transitions.
  It carries no key and no buyer data.

## One-time links and access logs (C52)

These addresses carry a secret. Whoever reads one in a log can use it until it is spent or expires:

| Address | Host | Opens |
|---|---|---|
| `/account/recovery/reset?token=…` and `/api/auth/reset-password/<token>` | each sign-in host | a password reset |
| `/account/support-recovery/<token>` | `app` | a reset sent by support |
| `/invite/<token>` | `app` | membership of a store |
| `/affiliate/apply/verify/<token>` | `affiliate` | a new affiliate account |
| `/o/<token>`, also `/o/<token>/proof/…` | store | an order, its payment and its transfer photos, for 30 days |
| `/checkout/r/<token>` | store | an abandoned checkout |
| `/checkout/h/<code>` | `checkout` | a hand-off from an own storefront, once, 10 minutes |
| `/feeds/<token>` | `app` | a store's product feed, until it is replaced |

`/r/<token>` is the affiliate's public link and no secret; it is treated the same. A new route of this kind needs a row here and its prefix in `TOKEN_PATH` (`packages/db/src/ops/ops.ts`).

**In the proxy:** keep no path, query or `Referer`. Settings: `docs/DEPLOY-COOLIFY.md` "Proxy access log".
**In our own logs:** web and worker log route templates, never the address. Texts of errors are cleaned of token paths, and a failed query prints without
its bound values (`packages/db/src/client.ts`), also in the lines Next and Better Auth write themselves.

**Check at the first deploy**, and again after every change of the proxy configuration or of Coolify's version:

1. Read the flags in use. Nothing printed means no access log; otherwise they must be the list in `docs/DEPLOY-COOLIFY.md` and nothing more:
   `docker inspect coolify-proxy --format '{{range .Args}}{{println .}}{{end}}' | grep -i accesslog`
2. Make a marker, `M=C52check$(date +%s)`, and open each address with it. The pages answer "invalid", which is enough: the proxy logs a request whatever the answer.
   `for u in app.<platform>/account/support-recovery/$M "app.<platform>/account/recovery/reset?token=$M" app.<platform>/invite/$M affiliate.<platform>/affiliate/apply/verify/$M <store>.<store root>/o/$M <store>.<store root>/checkout/r/$M; do curl -s -o /dev/null -w '%{http_code}\n' -e "https://<store>.<store root>/o/$M" "https://$u"; done`
3. Look for it in every container log and in the proxy's folder. Both must print nothing:
   `for c in $(docker ps -aq); do docker logs "$c" 2>&1 | grep -q "$M" && docker inspect -f '{{.Name}}' "$c"; done`
   `sudo grep -rl "$M" /data/coolify/proxy`
4. Do one full password reset with a test account, then search the same places for the token of its mail. Type the token at a prompt (`read -rs M`), so that it stays out of the shell history.
5. Record the date and the result. If a token is found, turn the access log off, delete the log with its rotated copies, and have every open link replaced: send invitations again, start recoveries again.

## Reading logs

- Dev server: the terminal running `pnpm dev`.
- e2e: `apps/web/test-results/` (traces are retained on failure; CI uploads them
  as the `playwright-traces` artifact).
- Containers: `docker logs -f <container>`; database: `docker logs -f
  bukalaris-db-1`; health history: `docker inspect -f '{{json
  .State.Health}}' <container> | jq`.
- `/api/health` is liveness only (no DB call); `/api/ready` makes one bounded
  (2 s) database round trip and answers 503 when it fails. A database outage
  shows up as the friendly error page with a request id on data routes, as
  `ready` 503 and in the container log, not in the health check.
- Every response carries `x-request-id` (minted in `src/proxy.ts`; an inbound
  id is honoured only with `TRUST_PROXY_REQUEST_ID=1`) and the same id is in
  every JSON log line (`request_id`). `warn`/`error`/`fatal` events are also
  stored in `system_log` and readable at `/admin/logs` by an operator with the
  `logs.read` grant (filter by request id to follow one request; the seed
  grants it to `admin@bukalaris.local`). The worker and cleanup log JSON lines
  to stdout only (`event: job | poll_failed | cleanup | cleanup_failed`).

## Pre-production checklist

Cross-link: `docs/DEPLOY-COOLIFY.md` "First public deploy" (the server is prepared, the site is not online yet). Tick every row
with a recorded command and result before the first live deploy.

> **Current model notes (D-27 to D-39; implemented locally in T-102..T-117, T-126):** (1) Two root domains: `PLATFORM_ROOT_DOMAIN` (`bukalaris.com`) and `STORE_ROOT_DOMAIN` (`bukalaris.id`), two zones and wildcard `*.bukalaris.id`. (2) Two media volumes: public `MEDIA_DIR` and private `PRIVATE_MEDIA_DIR` (T-113 buyer proofs). (3) Four sealing rings including `KEYRING_SHIPPING_CREDENTIALS` and `KEYRING_PAYMENT_CREDENTIALS` plus provider origins (`MENGANTAR_*_ORIGIN`, `AUTOLARIS_*_ORIGIN`). (4) AutoLaris has no IP allow-list (owner statement, D-33 item 1; confirm on first sandbox call); Mengantar Partner Secret rotation, Partner egress-IP allow-list, and seller payout freeze apply **only** to legacy `platform_held` stores, not `seller_owned` stores. (5) Production calls on seller keys require a recorded sandbox pass and per-provider production switch (`SA-07` `/admin/shipping` for Mengantar; `SA-35` `/admin/settings/providers` for AutoLaris, PR #40; ADR-0013 decision 34) plus adviser review of seller terms (T-116) and owner-approved non-draft affiliate terms/notice (D-39 E).

- [ ] `pnpm verify` and `pnpm verify:docker` green at the release commit.
- [x] CI workflow executed on the remote at least once; action pins moved from
      major tags to verified full commit SHAs (`.github/workflows/ci.yml`; done
      2026-12-16, each SHA checked against its upstream release).
- [ ] Migrate image run first against the target database, then the web
      deploy (Coolify pre-deployment hook is **not** used — it runs in the old
      container and is skipped on the first deploy).
- [ ] Persistent volume at `/data/media` (`MEDIA_DIR`) on the web application
      and a **separate** private persistent volume at `PRIVATE_MEDIA_DIR` (never
      under `MEDIA_DIR`) mounted on both web and cleanup; ownership
      `10001:10001` for bind mounts.
- [ ] Database backup schedule in place; `scripts/db-backup.sh` and
      `scripts/db-restore-rehearsal.sh` rehearsed against the target
      Postgres container (`DB_CONTAINER=…`) with the result recorded.
- [ ] Offsite copy running every hour ("Offsite copy"), `db-backup-health.sh
      --require-offsite` healthy, and one copy downloaded from R2, opened with
      the offline key and passed through the restore rehearsal.
- [ ] Restore procedure re-applies buyer-data redactions: a backup taken
      before a redaction still holds the contact data. The restore rehearsal
      replays them (`packages/db/src/erasure-replay.ts`) and prints
      `erasure_replayed=N expected=N`; the real-disaster journal question is
      O13 (`docs/13-COMPLIANCE-PRIVACY.md`).
- [ ] Secrets and environment set in Coolify only (`BETTER_AUTH_SECRET`,
      `ORDER_LINK_SECRET` — no fallback since T-126, `KEYRING_INTEGRATION_TOKENS`,
      `KEYRING_SHIPPING_CREDENTIALS`,
      `KEYRING_BUYER_FINGERPRINT`, `KEYRING_CHECKOUT_RESUME`,
      `KEYRING_TAX_IDENTITY`, `IDENTITY_FINGERPRINT_KEY`,
      `ACCOUNT_SEARCH_FINGERPRINT_KEY`, `MAIL_FROM`, `CLOUDFLARE_EMAIL_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_API_TOKEN`, `PLATFORM_ROOT_DOMAIN`, `STORE_ROOT_DOMAIN`,
      per-surface origins `OWNER_ORIGIN`, `APP_ORIGIN`, `CHECKOUT_ORIGIN`,
      `PLATFORM_ORIGIN`, `AFFILIATE_ORIGIN`, `BUYER_ORIGIN`, `LOGS_ORIGIN`, and
      the provider origins `MENGANTAR_SANDBOX_ORIGIN` and
      `MENGANTAR_PRODUCTION_ORIGIN`; full table in `docs/DEPLOY-COOLIFY.md`).
      The AutoLaris origins, `AUTOLARIS_CALLBACK_SECRET` and
      `KEYRING_PAYMENT_CREDENTIALS` only with `PAYMENT_GATEWAY=autolaris` (D-79).
- [ ] Worker process deployed from the `migrate` image stage (`node src/worker.ts`)
      and cleanup (`node src/cleanup.ts`) scheduled (`docs/DEPLOY-COOLIFY.md` "Worker and cleanup").
- [ ] Database roles created by hand with generated passwords and the database
      owned by `bukalaris_owner` (`docs/DEPLOY-COOLIFY.md` "Database roles");
      `DATABASE_URL` = app role, `PLATFORM_DATABASE_URL` = platform role,
      `MIGRATION_DATABASE_URL` = owner.
- [ ] Open product/legal gates from `docs/DEPLOY-COOLIFY.md` "Pre-go-live gates"
      (recorded sandbox pass + Owner console production switch per provider,
      adviser review of seller terms T-116, owner-approved non-draft affiliate
      terms/notice D-39 E, Q-11, Q-16 mail transport, DNS/TLS) have owners.
- [ ] *(Legacy `platform_held` / Partner path only — not required for `seller_owned` stores)*:
      Mengantar Partner Secret rotated before any Partner call, and production
      egress IP recorded and allow-listed for Partner calls.
- [ ] Offline key backup made for every sealing ring (`shipping_credentials`,
      `payment_credentials`, `integration_tokens`, `buyer_fingerprint`,
      `checkout_resume`, `tax_identity`) and its restore rehearsed (14, secrets
      and keys backup).
- [ ] Console bootstrap run by two named people for three holders,
      `billing.manage` given to one of them, and the names recorded (sections
      "Console bootstrap and recovery" and "Opening the first store").
- [ ] No access log keeps a one-time link: the check in "One-time links and access
      logs" done on the server and recorded.
- [ ] Restore rehearsal covers grants per role and erasure replay (T-59), and
      the post-restore billing freeze (`billing_control.jobs_frozen`; plus
      `payout_control.frozen` only if legacy `platform_held` funds exist) has
      been rehearsed.
- [ ] JOB-21 scheduler heartbeat alert active before the first billing period.

Added by the portfolio scan of 2026-11 (G5 to G7, task T-79; `docs/research/2026-11-portfolio-scan/`):

- [ ] Deploy proof is a signal that must change: the running image tag of web and worker
      equals the release commit, read back after the deploy and recorded with the before value;
      every surface answers from the new image on two consecutive polls (a rolling swap can show
      one false green), and a redirect to sign-in (3xx) counts as healthy.
- [ ] Environment variables are set in Coolify before the merge that needs them, and the compose
      file forwards each one; no `${X:+...}` or other alternate-value form anywhere in the compose
      file, comments included (Coolify's parser rejects it although `docker compose config` accepts it).
- [ ] Runtime role proof (SEC-25) passes in production for the web process and the worker.
- [ ] One real e-mail reaches an external inbox through the production transport, with SPF and
      DKIM passing (a placeholder key once left a sibling product unable to send any mail).
- [ ] Mengantar production readiness: one non-mutating rate quote on the production account
      returns couriers for a real route before shipping is switched on, and the COD estimate is
      probed at two or more `COD_AMOUNT` values with the exact parameter casing (a wrong name
      silently returns a zero COD fee).
- [ ] Off-box probe installed, hosting balance alert active, backup age and offsite health
      checks live, and the media volume plus Coolify's own database included in the restore
      rehearsal (14, "Monitoring and backup lessons").
