# Build log

Append-only. One entry per phase: what changed, commands run, results, open issues.

## 2026-10-06 — Phase 0: repository (T-1)

Changed:
- `git init -b main` in `~/Projects/bukalaris` (previously `git rev-parse
  --show-toplevel` resolved to `$HOME`'s accidental empty repo; now resolves to
  this folder).
- Copied `~/Documents/work/prd/bukalaris/` → `docs/` (`cp -a`, nothing moved or
  deleted). Added `~/Documents/work/prd/bukalaris/MOVED.md` pointing here.
- Added `AGENTS.md`, `STATUS.md`, this `BUILD-LOG.md`.

Commands and results:
- `git rev-parse --show-toplevel` → `/home/ongki/Projects/bukalaris`.
- `diff -r ~/Documents/work/prd/bukalaris docs` → no differences (before MOVED.md).
- `cd docs && python3 check-spec.py` → `PASS proposed API: 50 paths, 63
  operations; refs, auth boundaries and local file links`.

Open issues:
- Nothing committed (owner approval required).
- `AGENTS.md` lists commands that Phase 1/2 create; they are not yet runnable.

## 2026-10-06 — Phase 1: stack baseline (T-1)

Changed:
- Root pnpm workspace (`package.json`, `pnpm-workspace.yaml`, `.gitignore`,
  `.dockerignore`, `.nvmrc`, `.env.example`). REVIEW R-2: `.gitignore` written
  before the first install.
- `apps/web` scaffolded with `create-next-app@16.3.8` (App Router, TS, Tailwind,
  ESLint, `src/`), then `shadcn@4.21.3 init -d` (style `base-nova`). Removed
  `next/font/google` (system font stack), demo assets, nested workspace file.
  `next.config.ts`: `output: "standalone"`, `outputFileTracingRoot` = repo root,
  `transpilePackages: ["@bukalaris/db"]`, loads root `.env` when present.
  `/api/health` liveness route.
- `packages/db`: Drizzle schema (`src/schema.ts`: Better Auth core tables,
  store, platform_operator, membership, product, variant, cart, cart_line,
  order, order_line, audit_log; compound `(store_id, id)` FKs, CHECKs for
  money/stock/status/slug), generated migration `drizzle/0000_*.sql`, migrator
  `src/migrate.ts`, client `src/client.ts`.
- `docker-compose.yml` (postgres:17-alpine, 5442:5432, creates `bukalaris_test`).
- `apps/web/Dockerfile` (multi-stage; `runner` = standalone server as non-root,
  `migrate` target for one-off migrations).
- `docs/DECISIONS.md` (D-1 versions, D-2 single Next app / Astro deferred
  ceiling, D-3 store as tenant root). REVIEW R-1: `docs/README.md` status points
  at the repository and `STATUS.md`.
- Versions checked with `npm view` on 2026-10-06; Better Auth table fields
  checked with `getAuthTables()` from the installed 1.7.7 package; Next 16
  proxy/standalone behaviour read from bundled `node_modules/next/dist/docs`.

Commands and results:
- `pnpm install` → done (esbuild build script allowed; sharp/unrs-resolver not built).
- `docker compose up -d db` → healthy; databases `bukalaris`, `bukalaris_test` exist.
- `pnpm db:generate` → 14 tables; `pnpm db:migrate` → "migrations applied"; `\dt` lists 14 tables.
- `pnpm lint` → pass (eslint on apps/web). `pnpm typecheck` → pass (db: tsc; web: `next typegen && tsc`, also from a clean `.next`).
- `pnpm build` → pass (routes `/`, `/_not-found`).
- `docker build -f apps/web/Dockerfile -t bukalaris-web:p1 .` → pass (296MB);
  `docker run -p 3901:3000` → `/api/health` `{"ok":true}`, `/` renders `<h1>Bukalaris</h1>`.
- `cd docs && python3 check-spec.py` → PASS (after README edit).

Open issues:
- `pnpm test` has no tests yet (Phase 2).
- `packages/db` has no ESLint config; it is covered by `tsc` only.
- Dev DB was reset once (`drop schema public cascade`) after regenerating the
  first migration — local dev data only, nothing else lived there.
- Nothing committed.

## 2026-10-06 — Phase 2: vertical slice (PR-1..PR-5 subset)

REVIEW items resolved first: R-3 (Postgres bound to 127.0.0.1), R-4 (no
`public/` added → no COPY needed; re-proved image smoke), R-5 (tests go through
route-level services), R-6 (parallel-transaction stock test strengthened).

Changed:
- `packages/db/src/`: `scoped.ts` (SellerScope/StorefrontScope/OperatorScope,
  capabilities, `DomainError`), `host.ts` (host → slug), `catalog.ts`,
  `storefront.ts` (published reads, cart), `checkout.ts` (`placeOrder`,
  `checkoutSummary`, `getBuyerOrder`), `providers.ts` (Mengantar/AutoLaris
  interfaces + fakes), `membership.ts` (last-owner protection with row locks),
  `platform.ts` (store list, suspend/reactivate + audit), `seed.ts`.
  Schema: `order.cart_id` unique; product slug optional (canonical = slug ?? id;
  all-digit slugs reserved). Migration regenerated (nothing was ever deployed).
- `packages/db/test/`: tenant isolation, checkout, lifecycle (21 tests).
- `apps/web`: Better Auth (`src/lib/auth.ts`, `/api/auth/[...all]`), `/login`
  (client form posting to the auth endpoint so origin check + rate limit
  apply), Seller Admin `/seller/products{,/new,/[id]}`, `/seller/members`,
  Super Admin `/admin`, storefront `/s/[store]{,/products/[slug],/cart}`,
  hosted `/checkout` + `/checkout/confirmation`, `src/proxy.ts` (store host
  rewrite, forged internal header stripped, `/s/<slug>` prefix redirect on the
  store host). Playwright: `playwright.config.ts`, `e2e/*` (own DB, standalone server).
- Docs: ADR-0004, DECISIONS D-4..D-7, DEPLOY-COOLIFY.md (draft), 04 page map
  locators, TASKS statuses + evidence, STATUS.md, AGENTS.md, docs/evidence/m1/*.png.

Bugs found by running things (all fixed and covered):
- Concurrent duplicate checkout: a submit starting after the first committed
  saw an empty cart and failed instead of returning the same order.
- Docker build prerendered `/admin` and failed: `auth()` (needs DATABASE_URL)
  was evaluated before `headers()`; now `headers()` is awaited first.
- Server-action login bypassed Better Auth's rate limiter (verified in its
  router source); login now posts to the HTTP endpoint. Observed 429 after 3
  wrong-password attempts.
- Better Auth origin check returned 403 when `BETTER_AUTH_URL` did not match
  the serving port (e2e now sets it).
- Host-mode `/s/<slug>` links double-prefixed; proxy now redirects keeping the host.
- E2E was non-deterministic on the shared dev DB (stock exhausted); moved to a
  disposable `bukalaris_e2e` database.

Commands and results (final run, fresh dev DB):
- `pnpm db:migrate`, `pnpm db:seed` → exit 0.
- `pnpm lint` → exit 0. `pnpm typecheck` → exit 0.
- `pnpm test` → 3 files, 21 tests passed (5 consecutive green runs earlier).
- `pnpm build` → exit 0 (16 routes + proxy).
- `pnpm e2e` → 8 passed (mobile-320 + desktop), screenshots in `docs/evidence/m1/`.
- `docker build` web + migrate targets → exit 0. On the compose network: migrate
  image "migrations applied"; web container `/api/health` 200, `/s/toko-a` 200,
  product 200, `/s/nope` 404, `/seller` 307, host `toko-b.localhost` 200, host
  `/s/toko-a/cart` → 307 `http://toko-a.localhost:3902/cart`, host `/seller` 404,
  sign-in 200 then `/seller/products` 200, sign-up 400; process user `app`.
- `cd docs && python3 check-spec.py` → PASS.

Open issues:
- See STATUS.md "Not done / known gaps" (RLS, single origin, fakes only,
  auth recovery/MFA, no DB-down error page, large migrate image).
- `next start` warns with `output: standalone`; e2e and Docker use the
  standalone `server.js`, `pnpm start` remains a convenience only.
- Nothing committed.

## 2026-10-06 — Verification (brief checklist → evidence)

REVIEW.md: no open items at the start of this phase.

| Brief requirement | Evidence |
|---|---|
| Cross-tenant read/write denial | `packages/db/test/tenant-isolation.test.ts` (6 tests, incl. DB FK `variant_product_fk`); e2e owner-b gets 404 on owner-a's product |
| Checkout price tampering rejected | `checkout.test.ts` "rejects client-supplied prices…" (strict schema rejects `total`/`unitPrice`/`shippingFee`/`lines`, unknown courier); e2e injected hidden `total=1` ignored, total Rp 193.000 |
| Idempotent duplicate submit | `checkout.test.ts` 5 concurrent + 1 sequential replay → one order, stock decremented once; same key + other payload → `idempotency_conflict` |
| Stock never negative under concurrent checkout | `checkout.test.ts` 12 parallel orders on stock 3 → 3 succeed, rest `out_of_stock`, final stock 0; CHECK `stock >= 0` |
| Suspended store blocked | `lifecycle.test.ts` (storefront null, checkout `store_unavailable`, seller context `suspended`, audit reason); e2e `/s/toko-b` 404 while suspended |
| Last-owner protection | `lifecycle.test.ts` remove/demote last owner rejected, concurrent mutual removal leaves exactly one owner, staff forbidden |
| `pnpm lint`, `typecheck`, `test`, `build`, `docker build` | all exit 0 in the final run (Phase 2 entry) |
| Browser evidence 320px + desktop | `pnpm e2e` 8 passed; `docs/evidence/m1/{mobile-320,desktop}-*.png` (18 screenshots, 716 KB) |
| Docs updated | `docs/TASKS.md` statuses + "M1 implementation evidence" (fingerprint `edc2552fc9cf325c`), `docs/04-SYSTEM-ARCHITECTURE.md` "M1 implementation locators" (paths checked to exist), `STATUS.md`, `docs/DEPLOY-COOLIFY.md` (draft) |

Rules check: no deploy, no DNS, no live provider calls (fake adapters; Next and
Better Auth telemetry disabled; no Google font fetch), no real secrets
(`.env` holds `.env.example` placeholders and is git-ignored; container smoke
used a throwaway `openssl rand` secret that was never printed), no sudo, no
global installs, no git commit or push.

## 2026-10-06 — Final round: REVIEW R-7..R-11

Changed:
- R-7: `AGENTS.md` describes the real scope API (`sellerContext`,
  `storefrontScope`, `operatorScope`); grep of all Markdown for drift.
- R-8: per-store cart cookie `bl_cart_<storeId>`; `/checkout?store=<slug>`
  resolves the active store server-side and accepts the cart only if it belongs
  to that store (`apps/web/src/lib/storefront.ts`, `s/[store]/actions.ts`,
  `s/[store]/cart/page.tsx`, `checkout/page.tsx`, `checkout/actions.ts`;
  `checkoutSummary` returns `storeId`). DECISIONS D-6 updated.
- R-9: `sellerContext` falls back to the first active membership.
- R-10: slim `migrate` Docker target (pnpm deploy of `packages/db` with prod
  deps); `better-auth` moved to db devDependencies; DB client silences
  Postgres NOTICE output.
- R-11: `docs/DEPLOY-COOLIFY.md` rewritten (still a draft, nothing executed).

Commands and results:
- New tests: `lifecycle.test.ts` fallback test; e2e "carts of two stores
  coexist…". Mutation check for R-8: temporarily restoring a single `bl_cart`
  cookie made the new e2e fail (1 failed); restored the fix, rebuilt.
- Full run (fresh dev DB): `pnpm install --frozen-lockfile`, `db:migrate`,
  `db:seed`, `lint`, `typecheck`, `test` (3 files, 22 passed), `build`, `e2e`
  (10 passed), `docker build` web and migrate, `check-spec.py` PASS — all exit 0.
- Images: `bukalaris-web:m1` 301 MB, `bukalaris-migrate:m1` 273 MB (was 1.84 GB;
  `/app/node_modules` 27.4 MB; user `app`).
- Compose-network smoke on a fresh `bukalaris_smoke` DB (dropped afterwards):
  migrate "migrations applied" exit 0, re-run exit 0; web `/api/health` 200,
  `/` 200, `/login` 200, `/s/nope` 404, `/seller` 307; Docker HEALTHCHECK
  `healthy`.
- Code fingerprint (see docs/TASKS.md): `f64e666598bef5ac`.

Open issues: unchanged from STATUS.md "Not done / known gaps". Nothing committed.

## 2026-10-06 — M2 wave 1 started (parallel tracks)

Owner direction (Paduka Ongki): continue development in parallel, local first,
including UI/UX and system; commits allowed locally (no push).

Changed (main):
- `bea3d8f` M1 baseline commit; `d86a4d4` M2 prep (per-track module/schema
  stubs, pre-populated seller/admin navigation incl. Log System button,
  disposable test DBs created/wiped by Vitest setup, `E2E_PORT`).
- Worktrees `~/Projects/bukalaris-wt/{orders,accounts,ops,content}` on
  branches `m2/<track>`, each with own `.env` (DBs `bukalaris_<track>*`,
  dev/e2e ports 3110/3111 … 3140/3141); one background agent per track.
- `docs/TASKS.md`: M2 queue T-21..T-28 (one primary requirement each) and
  status updates on T-14 (five-digit string catalog IDs, from shared memory
  "Commerce catalog identity"), T-16, T-18, T-19. Suite checker:
  `check-traceability.py docs` → PASS files=25 declarations=191 tasks=28 findings=0.
- `docs/04-SYSTEM-ARCHITECTURE.md`: 18 page rows marked "In progress — M2
  `m2/<track>`"; new rows AU-04 (/invite/:token), AU-05 (/account/security).
- Wave 1b prepared: stubs + ownership rows for tracks `channels` (T-16/T-19)
  and `release` (T-18); seller nav entry `/seller/channels`.

Open issues:
- PR-1/2/4/15 remain `Proposed`; acceptance is an owner decision after evidence.
- Wave 2 (after merge): T-27 RLS + DB roles, T-28 seller/admin UI pass, T-14
  catalog IDs, consolidated migration.

## 2026-10-06 — Merge m2/orders (T-21)

Reviewed diff (ownership respected; shared edit: 4-line capability addition in
`scoped.ts`). Logic check: order row `FOR UPDATE` before status check makes
cancel-restock exactly-once; variant lock order matches checkout. Orchestrator
re-ran on the branch: lint 0, typecheck 0, Vitest 34 passed, build 0,
Playwright 14 passed. Merged `--no-ff`; branch migration replaced by
consolidated `packages/db/drizzle/0001_m2_schema.sql` (regenerated per merge
until wave 2 ends); Vitest on main after merge: 34 passed.
Follow-ups: status names shown raw in an error message (T-28 copy pass); e2e
`evidence()` writes to `docs/evidence/m1/` for every milestone and rewrites
existing PNGs on each run (evidence churn) — make the folder configurable.

## 2026-10-06 — Gap analysis (business, security, system)

Sources: shared memory (business direction "Indonesia Commerce Portal OS",
catalog-identity rule), design pack, code on `main`, `pnpm audit --prod`.
- PRD: new "Business model and growth loop" proposal; PR-18 plans/entitlements,
  PR-19 COD risk control, PR-20 server-side ad conversion signals, PR-21 order
  notifications, PR-22 seller dashboard (all Proposed); decisions Q-12..Q-16.
- 12-SECURITY: observed findings SEC-14..SEC-19 (headers, prod dependency
  advisories, checkout/cart abuse, catalog audit gap, no outbox, buyer PII lifecycle).
- TASKS: T-29..T-33 for those findings (wave 2); no tasks for unaccepted PR-18..22.
- `check-traceability.py docs` → PASS files=26 declarations=207 tasks=33 findings=0;
  `check-spec.py` → PASS.

## 2026-10-06 — Owner decisions, release merge, shipping track

- Merged `m2/release` (T-18) after independent re-run in its worktree:
  lint 0, typecheck 0, `pnpm verify:docker` exit 0 (web 301 MB, migrate
  273 MB, health 200, `/s/nope` 404, HEALTHCHECK healthy, user app, media
  writable, throwaway DB/container/volume cleaned), backup 33,580 bytes and
  restore rehearsal 14/14 tables equal. Reviewed destructive commands: drops
  only target script-generated scratch names behind a `bukalaris*` guard.
  Main after merge: Vitest 34 passed.
- Owner decisions recorded in 02-PRD.md: Q-12 shipping margin, Q-13 COD sellers
  nationwide, Mengantar API allowed for development via `secrets-env` (reads
  live; writes stay disabled pending explicit approval), Q-15 TokoΦ/AdsBookCMS
  signal concept, Q-16 email first. Derived: Q-2 platform-owned Mengantar
  account; new Q-17 COD remittance (finance + legal) before any real COD shipment.
  PR-5 (Mengantar), PR-19, PR-20, PR-21 → accepted for implementation; PR-18 deferred.
- Research: read-only review of `~/Projects/tokophi` and `~/Projects/adsbookcms`
  tracking implementations → PR-20 signal contract (events, COD/prepaid
  purchase timing, dedup ids, variant content ids, hashing, outbox, consent);
  Q-7 resolved to variant-level ids. Mengantar toolkit `~/Projects/mengantar-documentation`
  and skill `mengantar-api` used for the shipping design (contract unverified until observed).
- Tasks: T-34 shipping quotes + margin (track `shipping` launched), T-35 COD
  confirmation/risk, T-36 email notifications, T-37 remittance ledger (blocked
  on Q-17), T-38 conversion signals. Suite checker: PASS files=28
  declarations=212 tasks=38 findings=0.
- Memory: three verified lessons captured as candidates via `ai-learn capture`
  (Better Auth rate-limit bypass, Coolify pre-deploy hook, Next build prerender/env order).

## 2026-10-07 — Wave 1 integration (channels, jobs, ops, accounts, content, shipping)

Each branch: diff + ownership reviewed, security-critical code read by the
orchestrator, then merged `--no-ff` with the post-M1 migrations regenerated
into one `packages/db/drizzle/0001_m2_schema.sql` (16 new tables). Reviews:
- channels: SHA-256 token hash + prefix lookup + `timingSafeEqual`; handoff
  consumed by one atomic UPDATE; origin https-only (http for localhost) without
  path, return path rejects `//` and backslashes → no open redirect. Branch
  re-run: lint/typecheck/build 0, Vitest 28, Playwright 12, check-spec PASS.
- jobs: `FOR UPDATE SKIP LOCKED` with leases; its finding that an orders test
  assumed the wrong invariant was confirmed and the test fixed (one successful
  cancel, single restock; 5/5 green).
- ops: inbound `x-request-id` strictly formatted but client-controllable →
  trust flag moved to T-29.
- accounts: invitation row locked `FOR UPDATE`, email-bound, single use;
  password 8–128 hashed with Better Auth's `hashPassword`.
- content: media keys server-derived with a strict regex plus a
  path-confinement check; bytes sniffed; `nosniff` on responses.
- shipping: staged diff scanned for API keys, key-bearing URLs and phone
  numbers — only the shared dummy `081234567890` appears.

Integration bugs found by the full e2e run on `main` and fixed:
- Super Admin header overflowed 30px at 320px after the "Ongkir" nav link
  (my M2-prep change); a failing suspend test left `toko-b` suspended and
  cascaded into four more failures. Header now wraps.
- The accounts recovery spec reset `staff-a@`'s password and broke later specs;
  it now uses a dedicated seed user `recovery-a@`.
- An orders assertion matched Next's route announcer (`role=alert`); scoped to `<main>`.

Results on `main` after all merges: typecheck 0, lint 0, Vitest 88 passed,
`pnpm build` 0, Playwright 41 passed + 1 skipped (DB-outage check runs on
desktop only). Docs: 17 system-map rows got real locators, M2 additional
locators section, task statuses T-16/18/19/22–26/32/34 updated.
Wave 2a launched from `d7a32f5`: `checkout2` (T-34 phase 2, T-35, T-30),
`catalog` (T-14, T-31), `hardening` (T-29).

## 2026-10-07 — Wave 2a integration (hardening, catalog, checkout2)

- hardening (T-29): branch e2e re-run 3/3 green (46 passed) — the agent's
  one-off 30/48 failure did not reproduce (likely host load from parallel
  suites). CSP read line by line; no inline `style=` in app code. Added a CSP
  guard to the shared `evidence()` helper so every screenshot step fails on a
  violation. Main: 88 unit, 46 e2e.
- catalog (T-14, T-31): drift check clean; hand-written `0003` kept verbatim.
  Accepted the removal of `s/[store]/loading.tsx` — its Suspense boundary made
  storefront redirects and 404s return HTTP 200 (soft 404). Main: 92 unit, 48 e2e.
- checkout2 (T-34 p2, T-35, T-30): conflicts resolved in `checkout.ts`
  (`cartLines()` now carries `variantCatalogId`), `schema.ts`, `storefront.ts`;
  branch migrations (generated only) replaced by `0004_checkout2_shipping_cod_abuse.sql`;
  dev DB migrated (0 orders). Main: Vitest 104 passed, build 0, Playwright 56
  passed + 2 skipped.
- Decision D-9: migrations append-only; NOT NULL on populated tables must be
  expand/backfill/contract after the first deployment.

## 2026-10-07 — Wave 2b started; RLS design

- `pnpm verify:docker` on `main` after wave 2a: health 200, `/s/nope` 404,
  login 200, HEALTHCHECK healthy, user app, media writable; cleanup confirmed.
- Wave 2b launched from `b7150ee`: `notify` (T-36), `signals` (T-38, no real
  ad-platform calls), `ui` (T-28).
- ADR-0005 (Proposed): RLS with owner/app/platform roles, transaction-local
  store context, platform pool limited to named cross-store resolvers; T-27 in wave 3.

## 2026-10-07 — Wave 2b integration (notify, signals, ui) and wave 3 start

- notify (T-36): reviewed link signing (expiry + constant-time HMAC) and HTML
  escaping. Integration fixes: specs use a fresh buyer phone per order
  (`testPhone()`), because the shared number hit the per-phone order limit
  (T-30) — the limit itself worked as designed; channels spec names its channel
  per project (a revoked same-named row from the other viewport satisfied the
  assertion early; revoke denial is also proven in `channels.test.ts`).
- signals (T-38): reviewed simulation default (`SIGNALS_LIVE=1` required for any
  network call) and AES-256-GCM with AAD. Migration regenerated as `0006`.
  Integration fixes: unit tests count only `signal.*` jobs; Playwright sets a
  per-run `INTEGRATION_TOKEN_KEY` (the page correctly fails closed without one);
  e2e tops up the seeded Kaos stock (sold out mid-suite and silently switched
  the default variant); orders spec selects rows by exact order link and
  over-decrements relative to current stock.
- ui (T-28): conflicts resolved (seller nav keeps Pemasaran in the new NavItem
  shape; orders.ts keeps notify + signals hooks and the Indonesian status label;
  channels spec accepts the new revoke confirmation).
- Results on `main` (`3e53efe`): lint 0, typecheck 0, Vitest 129 passed,
  build 0, Playwright 72 passed + 2 skipped.
- Wave 3: track `rls` (T-27, ADR-0005) launched from `ef809e0`.
- `pnpm verify:docker` on `main` after wave 2b: health 200, `/s/nope` 404,
  login 200, HEALTHCHECK healthy, user app, media writable; cleanup confirmed.

## 2026-10-07 — Wave 3 integration (rls, T-27)

- Reviewed `0007_rls.sql` and `tenant.ts`: transaction-local `set_config`,
  `nullif` for the empty-string GUC after a transaction (verified by the track
  on PG17), store switch inside one transaction throws, 26 policies with FORCE.
- Dev DB upgrade on `main`: `scripts/db-roles.sh bukalaris` + `pnpm db:migrate`.
  Found and fixed: the script did not transfer the `public` schema, so a
  database whose `public` was recreated by another role failed migration 0007
  with 3F000. After the fix: migrations applied, 26 policies.
- `.env` on `main`: appended `MIGRATION_DATABASE_URL` and `PLATFORM_DATABASE_URL`
  (local placeholders). Editing the existing `DATABASE_URL` line is blocked by
  the env deny rule — it still uses the superuser (bypasses RLS in `pnpm dev`);
  the owner must switch it to `bukalaris_app` by hand. Gates do not use it.
- Main results: lint 0, typecheck 0, Vitest 137 passed (app role), build 0,
  Playwright 72 passed + 2 skipped, `verify:docker` exit 0 (37 tables,
  26 policies, health 200, HEALTHCHECK healthy).
- DR gap found and fixed: backups used `--no-owner --no-acl`; restoring such a
  dump leaves `bukalaris_app` without grants (observed: permission denied for
  table product). Backups now keep owners/ACLs; the rehearsal asserts policy
  count, 0 rows without context and full reads with it — new dump rls_ok=yes,
  old dump fails (exit 1).

## 2026-10-07 — Wave 4 started (parallel)

Owner direction: continue development in parallel; scan and perfect the docs,
complete the system map, keep the logs current; add demo users/merchants with
dummy content.
- Tasks added: T-39 shipment booking + tracking (writes stay locked), T-40
  catalog feeds, T-41 seller dashboard (PR-22 accepted under the owner's
  delegation, vetoable), T-42 landing pages v1 (PR-9), T-43 buyer data
  export/redaction (T-33 mechanism). Suite checker: PASS files=42
  declarations=218 tasks=43 findings=0.
- Worktrees from `0f4801b` with role-based `.env` (app/platform/owner URLs,
  dev DBs owned by `bukalaris_owner`): `fulfillment` 3270, `feeds` 3280,
  `dashboard` 3290, `landing` 3300, `privacy` 3310, `demo` 3320.
- `docs-scan` agent on `main` (docs only, uncommitted until reviewed): system
  map vs every route, statuses for T-1..T-20, README/API/deploy/runbook/UX/
  observability sync, validators.

## 2026-10-07 — GitHub (private) and pre-publication scan

- Owner asked for a public GitHub repo. Pre-push scan of all 908 history blobs
  (patterns for keys/tokens/private keys/JWT/personal emails + byte comparison
  against 8 secret-store values, run via `secrets-env run`, values never
  printed): no credentials; one hit — the real `MENGANTAR_ORIGIN_AREA_ID` in
  `packages/db/test/fixtures/mengantar/estimate-all-cod.json`, which also holds
  the account's real negotiated prices/discounts.
- Owner decision: publish PRIVATE first. Working tree sanitized (synthetic area
  id; shipping tests 12 passed); the old value remains in history.
- Before any switch to PUBLIC: replace real account prices in fixtures, the fake
  adapter and dependent test expectations, then publish a clean history
  (owner decides rewrite vs fresh snapshot), and review PRD/business docs for
  publication.

## 2026-10-07 — Log System module map covers every route; wave 4 resumed

- Wave 4 track agents had stopped mid-task (all six worktrees uncommitted at
  `0f4801b`); relaunched in parallel: fulfillment, feeds, dashboard, landing,
  privacy, demo. Results and merges follow in a later entry.
- `packages/db/src/ops.ts` `MODULE_MAP`/`ROUTE_PREFIXES` extended from 12 to 41
  modules with the ARCH-5 page IDs (AU-02/04/05, SA-03/07, SC-01..SC-24,
  SF-02..SF-11, HTTP-02/04/05/12/13/15); `/checkout/h/invalid` → SF-10,
  products detail → SF-04 (was SF-01). New test walks `apps/web/src/app` and
  fails on any unmapped `page`/`route` (exempt: `/`, `/dev/outbox`).
- Commands (main): `vitest run test/ops.test.ts` 7 passed; `pnpm lint` 0;
  `pnpm typecheck` 0; `pnpm test` 15 files / 138 passed.
- Docs: ARCH-5 note on the runtime module map updated.

## 2026-10-07 — Wave 4 integration (dashboard, feeds, fulfillment, landing, privacy, demo)

- Tracks had stopped mid-task; resumed three at a time (six at once caused
  timing contention). Each agent reviewed the inherited diff, fixed defects and
  ran all five gates before committing on its branch. Notable fixes:
  fulfillment no longer retries create-order on timeout/5xx (double booking),
  retries reuse the attempt (double pay) and resi fetch is a separate read-only
  job; feeds got a 60/h per-store fetch limit; privacy export drops internal
  shipping cost/margin; demo seed refuses non-loopback hosts and `*_e2e`, and no
  longer writes the platform margin rule (leaked into 4 tests).
- Shared fix found by dashboard: 13 Seller nav entries overflowed at 1440px
  (`ui.spec` failed on every wave-4 branch) → `md:flex-wrap md:overflow-visible`
  in `admin-shell.tsx`, identical on all branches.
- Merges (`--no-ff`): dashboard `258b9c6`, feeds `6393c70`, fulfillment
  `1d94691`, landing `c0816b6` (storefront under `s/[store]/(shop)/`;
  `moduleForRoute` strips route groups), privacy `e580b64`, demo `c1adf27`.
  Orchestrator review: dashboard queries via `inStore` + `scope.storeId`; feed
  tokens hashed, constant-time compare, platform-pool resolver; Mengantar writes
  locked in the client; demo local-only guard.
- Migrations: track files replaced by `0008_wave4.sql` (generated; shipment,
  feed_token, landing_page, landing_page_revision, order_redaction) and
  `0009_wave4_rls.sql` (hand-written RLS kept verbatim per track); statement
  sets compared against the track files; throwaway DB 31 policies.
- Accepted ceiling D-10: `bukalaris_app` UPDATE on store-less `mail_outbox`
  (dev sink) for redaction; revisit with a real mail provider.
- Results on `main` (`c1adf27` + docs): `pnpm verify` exit 0 — lint 0,
  typecheck 0, Vitest 186 passed (21 files), build 0, Playwright 92 passed +
  2 skipped; `pnpm verify:docker` exit 0 (42 tables, 31 policies, health 200,
  HEALTHCHECK healthy). Two worker `relation "job" does not exist` lines appear
  only while e2e setup recreates its DB.
- Docs: ARCH-5 Pending rows → Implemented (+ HTTP-16 buyer export, JOB-07
  shipment jobs), TASKS T-39..T-43 Done, STATUS, DECISIONS D-10, RUNBOOK,
  DEPLOY-COOLIFY env rows, privacy/observability/UX/openapi/DEMO sync;
  `check-spec.py` PASS.
- Open: `.env.example` lacks MENGANTAR_PICKUP_ADDRESS_ID/TIME_ID,
  ALLOW_COD_BOOKING, BUYER_DATA_RETENTION_DAYS (file blocked by the local
  permission settings); `shipment` not yet in the privacy inventory; dashboard
  `(store_id, created_at)` index deferred; demo content for wave-4 features;
  track open issues in `docs/tracks/*.md` and TASKS.

## 2026-10-28 — T-51 restructure and T-70 exact-host dispatch (local, uncommitted)

- T-51 (move-only): `apps/web/src/app` moved into surface route groups; `packages/db/src` into bounded contexts (see
  AGENTS.md "Layout"); imports, `package.json` exports, tests and ARCH-5 locators updated (208 path tokens rewritten by a
  script that only rewrites a token when exactly one new location exists). Route manifest 64 before and 64 after, 0 URL
  differences; `drizzle-kit generate` → "No schema changes"; no file changed under `packages/db/drizzle`.
- Regressions found and fixed on the way: a reserved-slug edit dropped `body` from `pageInput` (`content.spec` showed
  `Unrecognized key: "body"`); `ops.spec` seeded through the old `src/ops.ts` path; the `ops.test.ts` route walk and the
  `landing.test.ts` route-group case used the flat paths. Catalog: product ids and `<slug>-<catalogId>` lookups in
  `seller/commerce/catalog.ts` with a new case in `catalog.test.ts`.
- T-70: `platform/host.ts` (reserved labels, `resolveHostSurface`, pure `dispatchHostPath`, per-surface origins and cookie
  names), `proxy.ts` on top of it, one Better Auth instance per surface (`lib/auth.ts`), host-selected auth route with
  Origin / Fetch-Metadata checks, `__Host-` names for store and cart cookies, per-surface link origins (feeds, invitations,
  order-status links, checkout handoff, product URL). Owner console renamed from "Bos" to "Owner" in titles and shell.
- Findings while verifying: `NextResponse.rewrite` to `/_not-found` yields a real 404 (checked over HTTP); my bare
  `/o/` and `/r/` prefix tests silently never matched (caught by the golden table); the CSRF guard rejected the e2e
  helper `enrolTotpViaApi` because `page.request` sends no `Origin` (helper now sends it; the guard is the intended
  behaviour); the host-mode server first used `E2E_PORT + 1`, which `ops.spec` also uses (now `+ 3`).
- Results (working tree after the last edit): `pnpm map:check` ok (64 route files, 72 rows); `pnpm lint` and
  `pnpm typecheck` clean; `pnpm --filter @bukalaris/db test` 22 files / 229 tests passed; `pnpm build` ok;
  `pnpm --filter @bukalaris/web e2e` 101 passed, 2 skipped (11.3 min) including the new `host-mode` project.
- Not run / open: `pnpm verify:docker`; session-bound CSRF tokens; custom-domain resolver cache (T-15); pre-activation
  check for existing stores on reserved labels; narrative docs still citing pre-move flat paths; nothing committed.

## 2026-10-28 — T-61 variant weight and parcel weight (local, uncommitted)

- `variant.weight_grams` (migration `0010`, backfill 1000 g, default dropped), required in the seller forms and service
  input; `parcelWeightKg` is the single weight rule for quote, order snapshot and booking (old "1 kg per cart line" rule
  and `CartForShipping.items` removed).
- Behaviour change on purpose: a line of 2 units now weighs 2 kg (fake JNE COD fee Rp 22.500, was 17.500). Five unit
  tests and three e2e specs (`purchase`, `channels`, `catalog`) were moved to the new numbers after checking each
  difference against the rule, not by copying received values.
- Results: lint, typecheck clean; `drizzle-kit generate` no further diff; DB 22 files / 232 tests passed; Playwright full
  run before the spec updates 93 passed / 8 failed; affected specs re-run green afterwards; `privacy.spec` had an
  ambiguous `getByRole("alert")` (form error plus Next route announcer) that failed intermittently on mobile-320 and is now
  scoped to `main`. The full suite was not re-run after the fixes.
- Open: Mengantar rounding and minimum weight UNVERIFIED; Storefront API weight not exposed; nothing committed.

## 2026-10-28 — Documentation gate before more code (docs only, uncommitted)

- Owner confirmations recorded as DECISIONS D-20 (T-59, T-60, T-61, T-70 accepted; ADR-0006..0010 accepted, ADR-0011/0012
  still Proposed; operator tables separate; OPEN-F4 and OPEN-B1 decided; quality bar versus Tokophi). Code backup outside the
  repo: `~/Documents/work/notes/bukalaris-code-wip-2026-10-28/`.
- Mechanical doc repairs (authorised): review ids `CR-<fam>-nn` → `CR<fam>-nn` (159 occurrences, 13 files), 5 malformed
  tables, one-line `Done when:` for 20 tasks. `check-traceability.py` legacy findings 92 → 0; planning stage 114 → 22
  (all in `CONTEXT-RECORD.md` claim metadata and `ARCH-1` review metadata). `check-spec.py` PASS, `map:check` ok.
- Semantic review by two read-only scouts found stale text; D-20 propagation applied (billing, UX, data model, IAM, ADR-0006,
  DEPLOY, routing, task headings). Not applied, awaiting owner approval: PR status updates, D-15 stale hybrid/System A text
  in 02-PRD, ADR-0006:13 and ADR-0009:93, T-48 title, multi-app table in 04, SLA disclaimers, `BETTER_AUTH_URL` in RUNBOOK,
  "Super Admin" residues, `mail_outbox` data-model entry, `CONTEXT-RECORD.md` CTX-5 (says no repository exists).

## 2026-10-28 — Document alignment A-L applied, 99ribu studied (docs only, uncommitted)

- Owner approved A-K and accepted ADR-0011/0012 (DECISIONS D-21). 99ribu was surveyed read-only by four scouts: it has no RLS, a
  single-tenant consignment model and no Mengantar integration; reusable patterns (unknown-outcome state, `markDispatched`
  fence, evidence anti-reuse, claim lease, single-use proof, session-bound MFA, retention guards) are recorded as acceptance
  assertions on T-37, T-49, T-60, T-62 and T-74 (each needing a named test), with the do-not-copy list in D-21.
- Ledger stays single-entry (ADR-0006) with a consistency-invariants contract (DATA-7) and a future `pnpm verify:ledger`; the
  AutoLaris callback policy is verify-by-pull (ADR-0006 decision 6, BILL, DATA-7, T-49). Neither is implemented.
- Two document agents edited disjoint files; I re-checked the results: `check-traceability.py` 0 findings at legacy, research,
  planning and ready stages (was 92 at the start of the day), `check-spec.py` PASS, `map:check` ok. `mail_outbox` columns were
  compared with `schema-accounts.ts` and migrations. No code changed in this step. Nothing committed.
- Next: T-59 and T-60 (code), then T-74, T-62, T-49, T-37, T-48.

## 2026-10-28 — Goal Mode wave 1: T-59 expand, T-60, T-74 (uncommitted working tree)

- Delivered by three isolated child tasks (T59Rls, T60Capabilities, T74Jobs), integrated one at a time by the conductor (order
  T-59 → T-74 → T-60) into ONE migration `0011_chain_a_foundation.sql` (generated structure, then the hand-written T-59, T-74 and
  T-60 sections; `UPDATE job SET status='dead' WHERE status='failed'` right after the constraint drop). Child reports:
  `docs/tracks/t59-rls.md`, `t60-capabilities.md`, `t74-jobs.md`. The T-59 contract step stays in `packages/db/drizzle-pending/t59-contract.sql`
  (not applied by any tool; proven on a scratch schema by `rls-contract.test.ts`).
- **Independent review (separate read-only agents; the implementer never reviewed itself).** `RevRlsMigration` (security-reviewer):
  1 P1, 5 P2, 3 P3. `RevCapabilitiesJobs` (reviewer): 6 P2, 2 P3, no capability or MFA bypass found for a seller or operator.
  The P1: the platform login could write `retention_policy` and then call `retention_purge_audit_log`, erasing audit history.
- **Fixed in the tree:** P1 (platform has SELECT only on `retention_policy`; periods only through the owner-side
  `retention_set_period()` that re-checks `ops.jobs.manage` and appends `retention_policy_event`); `ops.jobs.manage` enforced in
  `requeueDeadJob`, `resolveUnknownJob`, `rebuildProjection`, `setRetentionPeriod`; approval payload readable by the approver
  (`approval_request.payload_canonical`, hash CHECK, immutable); last-holder counts standing grants only; `effect_absent`
  resets `attempts`; worker uses the database clock, calls `reconcileUnknownJobs`, health reports `skewed`; approval and break-glass
  guards are SECURITY DEFINER with a pinned search_path; break-glass approver must hold `break_glass.approve`; platform SELECT on
  `collection`, `page`, `media` (Owner store detail would have broken at the contract step); shell registry compares search_path per
  function kind; `getOrderForLink` uses `resolveOrderStore`; nested store contexts restore the outer setting; DEPLOY-COOLIFY role
  bootstrap now lists the five roles; ADR-0005 states the GUC-context limit. Regression tests: `packages/db/test/review-findings.test.ts`
  (12 cases) and a wider `rls-contract.test.ts` scenario. Vacuous assertions from the review were removed.
- **Deferred, written into TASKS (T-59, T-60, T-74, ledger):** T-59 contract application and production role bootstrap, T-59b
  (operator tables restricted), T-59c (audit-writer GUC and buyer identifiers as definer functions), log-table partitioning,
  break-glass duration CHECK, four-eyes on `shipping.margin`, retention periods, a DB-level MFA-hook test.
- **Evidence (this tree):** `pnpm lint` and `pnpm typecheck` clean; `pnpm --filter @bukalaris/db test`: 29 files, 396 passed;
  `pnpm build` ok; `pnpm verify:docker`: 54 public tables, 31/31 policies, 0 registry differences, health 200, healthcheck healthy;
  restore rehearsal on the earlier tree only (not rerun after the fixes).

## 2026-10-28 — Goal Mode wave 2: T-62, T-49, T-65, T-73 (uncommitted working tree)

- Four isolated children (T62Console, T49AutoLaris, T65Tax, T73Mailer) started from an overlay of the wave 1 tree; their
  deltas were applied one at a time. Migration artefacts were not applied: the four structural parts were regenerated once
  (`pnpm generate` over the combined schema) and the four hand-written `-- =====` sections appended in the order T-73, T-65,
  T-49, T-62 (T-62 last because its `retention_set_period` replaces the wave 1 definition and keeps the audit_log/access_event
  refusal). Every child's generated prelude was compared statement by statement with the combined output (0 differences).
  Result: one migration `0012_chain_a_wave2.sql`; the T-59 contract file was regenerated from the registry (54 grants).
- **Independent reviews (separate read-only agents).** `RevPayments` (T-49): 1 P1, 2 P2, 4 P3. `RevPlatformWave2` (T-62, T-65,
  T-73): 0 P1, 3 P2, 10 P3. P1: the platform login could rename a store to `demo-*` and call `reset_demo_payments()` to erase
  payment evidence. Fixed: no login role may execute it (the demo seed uses the owner connection), registry `execute: []`.
- **Other fixes with named tests:** app-role inserts start pending/empty on a non-COD order of the same store (definer guards),
  later payment events only from the worker role, no raw callback body for the app role (column grants), callbacks capped per
  attempt, the callback route verifies the signature before rate limiting (unsigned traffic cannot fill the shared counter),
  every transfer approval row shown is a recorded `full` access event, the database stamps the tax policy confirmation time,
  NULL-safe bracket check, review evidence only with a status change, key-id format on reseal, wider literal scan, local mail in
  production requires every surface origin on loopback, dev outbox needs a loopback host, recipient/subject header safety,
  role allow-list in `mail_enqueue`, privacy export keyed by `order_id`.
- **Deferred (in TASKS on each task):** live adapter wiring through one factory, refund obligation on cancelling a gateway-paid
  order (T-37), DB-level lock on withholding flags until T-67, staff and access screens (need T-59b), mail provider (Q-16).
- **Evidence:** before the fixes: DB 614 passed, build ok, `verify:docker` 70 tables / 38/38 policies / 0 registry differences,
  Playwright 127 passed + 2 skipped. After the fixes: lint, typecheck, `map:check` clean, DB suite 39 files / 622 tests passed;
  build, `verify:docker` and Playwright are rerun after wave 3.

## 2026-10-28 — Goal Mode wave 3: T-57, T-37, T-63, T-50 (uncommitted working tree)

- Four isolated children (T57Buyer, T37Ledger, T63Accounts, T50Subscription) started from an overlay of the wave 2 tree; deltas
  applied one at a time (rejected hunks merged by hand: registry, scoped.ts, schema/index/worker exports, seed-demo, rls-contract).
  The four structural migration parts were regenerated once and the four hand-written sections appended in the order T-57,
  T-37, T-63, T-50 (every child's generated prelude compared statement by statement with the combined output: 0 differences) =
  `0013_chain_a_wave3.sql`. T-37 stopped at its working budget (no pages, no mutation checks); a second isolated child
  (T37Finish) completed it and fixed the review findings: `0014_t37_finish.sql` (replaces nine 0013 guard definitions with
  CREATE OR REPLACE; kept as its own migration because it is a separate delta).
- **Independent reviews (separate read-only agents).** `RevLedger` (T-37): 1 P1, 1 P2, 6 P3. `RevWave3Other` (T-50, T-57, T-63): 0 P1,
  2 P2, 6 P3. P1: the release job only looked at the first 200 stores that had any pending row, so later stores never released
  their sales. P2 (ledger): a payout whose transfer outcome was unknown could be claimed again after the lease and then rejected by
  the claimant with a typed reference, re-crediting money that may have left. P2 (billing): one operator-created invoice for a far
  future period, paid at the monthly price, moved coverage years ahead (a comp without four-eyes). P2 (accounts): the platform login
  could insert a recovery link with a token hash it chose and call the MFA-reset function with any operator id.
- **Fixed with named tests:** all of the above (`t37b-review.test.ts`, `review-wave3.test.ts`, `t50-invoices/payments`), plus: a lapsed
  period cannot be paid by id, a case without a subject authorises no target, the platform login has no INSERT on
  `support_recovery_link` (`support_recovery_create()` owns creation), `console_reset_user_mfa` needs an executed four-eyes approval
  for owners and staff, `finance.read` stays usable while read-only, `wipeLocalDatabase` retries a deadlock (Playwright starts the
  worker before its global setup and the scheduler transaction raced the schema drop).
- **E2E specs changed because behaviour changed on purpose:** `orders.spec` (the seller no longer completes an order: T-37 D-14),
  `privacy.spec` (lookup key is the canonical 62… form: T-57), `t57.spec` back-dates and cancels the Toko B orders it creates so
  `dashboard.spec`'s empty store stays empty.
- **Deferred (in TASKS on each task):** T-50 one unique index per (store, period) across kinds + live-instruction check in `grantComp`,
  seller security clean-up while read-only (needs add/remove capability split), T-57 resolver flag hard-coding and platform UPDATE
  column limit, rate-limit key spellings; owner decisions: payouts while unpaid, existing-store trial, T-37 cashback/COD fee/VAT.
- **Evidence (final integrated tree):** `pnpm lint`, `pnpm typecheck`, `pnpm map:check` (89 routes), `check-spec.py` and the traceability
  checker (0 findings) clean; `pnpm --filter @bukalaris/db test`: 57 files, 1005 tests passed; `pnpm build` ok; `pnpm verify:docker`:
  107 public tables, 57/57 policies, 0 registry differences, health 200, healthcheck healthy; full Playwright: 164 passed, 1 failed
  (dashboard.spec desktop, caused by t57's Toko B orders, fixed afterwards; `t57.spec` + `dashboard.spec` rerun: 10 passed, a full rerun
  is not done after that one-line fix); restore rehearsal on the populated e2e database: 107 tables, counts match, policies 57/57/57,
  0 registry differences, rls_ok=yes; `pnpm verify:ledger` clean on test, e2e and a seeded demo database (T37Finish).

## 2026-10-28 — Goal Mode waves 4 and 5: T-46, T-48, T-68, T-45, T-47, T-52 (uncommitted working tree)

- Wave 4 (T48Mengantar, T46Promotions, T68Issues + a read-only review of the T-37 finish build) → migration `0015_chain_a_wave4.sql`.
  Wave 5 (T52Affiliate, T45T47, T48Fix + reviews of T-46/T-68, T-48, T-52, T-45/T-47) → `0016_chain_a_wave5.sql`. Both folded the same way
  (generated structure once, hand-written sections appended, every child's generated prelude compared statement by statement: 0 differences).
- **Review results:** T-37 finish 1 P2, 8 P3; T-46/T-68 1 P2, 7 P3; T-48 1 P1, 2 P2, 7 P3; T-52 2 P2, 5 P3; T-45/T-47 3 P2, 6 P3. Every P1/P2
  fixed with a named test; cheap P3s too; the rest recorded as DEFERRED on the task.
- **The P1 worth remembering:** migration 0015 failed on any database that already had orders (three compound foreign keys were validated
  before the backfill). The suite never saw it because test databases are migrated empty. Fixed with `NOT VALID` + `VALIDATE` after the
  backfill and proven on a copy of the populated dev database (64 demo orders, migrations 0011 to 0016 applied: all orders carry their
  account, registry differences 0). Open finding from the same run: orders created before migration 0013 have no financial snapshot, so
  `verify:ledger` reports them (`order_without_financials`); only dev data is affected (nothing is deployed), reseed or backfill is an owner call.
- **Other fixes:** step-up code limiter counts only failed codes (slot taken atomically first, given back on success); a double submit of one
  request returns the one order (voucher counters); free-shipping threshold never blocks a checkout; every phone spelling counts once for
  the per-buyer cap; the issue guard covers INSERT and report identity; tracking resumes by itself after an account recovery; the platform
  shipping discount is never paid by the seller (frozen on the snapshot, recomputed by `verify:ledger`); the checkout session clocks belong
  to the database; a redacted order keeps no provider free text; WhatsApp only to canonical `628…` numbers; self-referral fails closed;
  the click limiter no longer lets noise spend a link's budget.
- **Evidence:** DB suite 73 files / 1384 tests passed (before the last review fixes, whose test files were rerun: t45, t47, t52, privacy,
  fulfillment all green); `verify:docker` 133 tables, 75/75 policies, 0 registry differences; populated-database upgrade as above;
  lint, typecheck, `map:check`, `check-spec.py`, traceability (0 findings) clean. Full DB suite, build and Playwright are rerun on the
  final tree and recorded below.
- **Final evidence on the last tree (2026-10-28):** `pnpm lint`, `pnpm typecheck`, `pnpm map:check` clean; `pnpm --filter @bukalaris/db test`
  73 files / 1388 tests passed; `pnpm build` ok; full Playwright **207 passed, 2 skipped, 0 failed**; `verify:docker` (133 tables, 75/75
  policies, 0 registry differences, run before the last review fixes) and the populated-database upgrade (run before them as well) are
  not repeated on the final tree; `python3 docs/check-spec.py` and the traceability checker pass (0 findings).

## 2026-10-28 — Hosting direction, UI/UX review pass, status audit (after the Goal Mode commits `302cfa4` and `2ddf5d2`)

- **Hosting direction recorded (DECISIONS D-23, `docs/DEPLOY-COOLIFY.md`):** Vultr (Singapore) + Coolify v4 (Postgres 17) + Cloudflare; no Supabase;
  Cloudflare proxied with an Origin CA certificate, SSL Full (strict); `CF-Connecting-IP` trusted only behind a Cloudflare-only origin firewall.
  The owner chose NOT to deploy yet: polish the local build first; the domain is not bought; nothing is provisioned. The env-variable inventory
  of the deploy doc now lists the 17 variables the build reads since M3 chain A plus `CLIENT_IP_HEADER`.
- **Small hardening done locally:** `CLIENT_IP_HEADER` (`packages/db/src/platform/client-ip.ts`, test `client-ip.test.ts`, 3 cases): exactly one
  client-IP header is trusted, a typo fails loudly.
- **UI/UX review-and-polish pass** (three isolated children, rubric: repository design system + `admin-dashboard`, `ui-validation`, `design-taste`):
  `UxSeller` (Seller Admin, 21 routes), `UxConsole` (Owner console, 27 routes), `UxPublic` (storefront, checkout, order status, identity, error pages).
  Presentation, copy and accessibility only; no business logic, money math, authorization or schema changed. Reports: `docs/tracks/ux-uxs.md`,
  `ux-uxc.md`, `ux-uxp.md`; screenshots under `docs/evidence/ux/{uxs,uxc,uxp}/`. Reported results: geometry audit clean on the changed routes (the
  remaining exit codes come from the repository's two-row header and 28px/24px small buttons, listed in the reports), no horizontal overflow at
  320/390/1366/1536, no console errors, Playwright of the touched specs green per child (104 + 95 + 109 passed), `tells-scan` exit 0. Public pages:
  `design-gate.py` reached `PASS` on refs and critique but exit 1 on its external `review` step, which could not run in a worker; the design review
  by a model or by the owner is therefore NOT done and visual acceptance of the public pages stays open.
  Notable fixes: the checkout capture notice moved above the typed fields on 320px, discount rows (goods and shipping) on checkout and order pages,
  seller navigation regrouped by workflow, payment axis separated from order status, mobile priority columns, 24px minimum targets, tabular numerals,
  Indonesian copy for status and event labels, forms moved to the shared components, a visible reveal banner in the Owner console.
  `LOCAL_SEED_OPERATOR_CAPABILITIES` (local seed only) gained the money and billing capabilities so the demo operator can open every console page.
- **Status audit** (`AuditPartial`, docs only, `docs/tracks/audit-partial.md`): the old 'Partial' and 'Planned' statuses of T-2, T-3, T-4, T-5, T-6, T-7,
  T-9, T-10, T-11, T-15, T-16, T-17, T-19, T-20, T-33 were re-checked against the code of 2026-10-28; each keeps its remaining work and blocker type;
  `docs/openapi.yaml` and the ARCH-5 rows for the Storefront API and channels were synced.
- **Deferred from the UX pass:** typed recipient fields are lost on a failed non-JS checkout redirect, collection sorting and the stale-price cart banner
  (feature scope), QR rendering on the security page (dependency ceiling), live SQL for five planned dashboard cards, pointer-pick mode of 'Lapor masalah',
  a grouped Seller navigation (an existing e2e pins the single strip), invoice CSV export (T-71/T-66).
- **Not committed:** all of the above is in the working tree on top of `2ddf5d2`. The commit authorisation of this session was used up by the two commits above.
- **Evidence on the UX-polished tree (parked):** `pnpm lint`, `pnpm typecheck`, `pnpm map:check`, `check-spec.py` and the traceability checker pass;
  `pnpm --filter @bukalaris/db test` 74 files / 1391 tests passed. `pnpm build` and the FULL Playwright suite were started on this tree and stopped
  at the owner's request before they finished: the full suite is NOT verified on the UX-polished tree (each child ran the specs of the pages it touched,
  see its report). Run `pnpm build && pnpm --filter @bukalaris/web e2e` first when work resumes.

## 2026-11-01 — Portfolio scan and documentation pass (docs only, no code changed)

- **Scope:** owner asked to scan the related projects (TokoΦ first, Etalashop snapshot, 99ribu, GeraiExpress, CMSPRO,
  PunyaSitus, owner memory) and use the result to perfect the Bukalaris documents. Output and method:
  `docs/research/2026-11-portfolio-scan/README.md`, six source reports in `sources/`, four verification batches in `verification/`.
- **How:** six read-only extraction lanes (`ai-ask claude`; the Codex lanes failed because its `bwrap` sandbox cannot create
  namespaces on this host and were rerun), then 88 P1 findings verified against Bukalaris code first and docs second by four
  read-only Pi agents (`9router-fantastico/cc/claude-sonnet-5-5`, tools `read,bash`). The orchestrator re-checked every conflict
  and corrected three agent conclusions (password reset does revoke sessions; `completed` already has a single provider/four-eyes
  writer; the 30-line cart cap is enforced).
- **Checked by reading code (not executed):** every schema table is in the isolation registry (asserted both ways by `rls.test.ts`) and every
  tenant table carries `store_id`; `/api/ready` runs only `select 1`; both QRIS screens render the raw payload in a text area; no migration journal check
  and no off-box probe script exist.
- **Adopted into owners:** SEC-25 (12), DEL-2 migrator traps and the provider-fixture row (15), DR-1 monitoring and backup lessons
  (14), BILL-2 provider timeout and anomaly rules (11), UX-12 QRIS contract and the mutation outcome rule (17), RUNBOOK
  pre-production rows; tasks T-76 to T-79 (TASKS.md). Conflicts fixed: 14 `/api/ready` wording and the missing probe script,
  02-PRD Q-10, the ADR-0005 amendment status, the README scope paragraph and the STATUS header.
- **Not done:** no test, build or database run for this pass; P2/P3 findings stay in the research README; the owner-decision
  candidates (anomaly queue, per-store COD conditions, consent unbundling under PP 33/2026) are not decided.

## 2026-11-01 — Full read of TokoΦ and Etalashop (docs only)

- Owner asked for a complete read before the decision list. Twelve parallel read-only Pi lanes
  (`9router-fantastico/cc/claude-sonnet-5-5`, tools `read,bash`) read the whole TokoΦ Markdown corpus
  (`~/Projects/tokophi-consolidate`: about 63,000 lines across `BUILD-LOG`, `CHANGELOG`, `AGENTS.md`, root records,
  `specs/**`, `apps/**`) and diffed the Etalashop snapshot. Every lane has a coverage table showing lines read = lines total.
- Result: 554 new findings (139 P1). Etalashop is an older strict subset of TokoΦ. A synthesis agent reduced the P1s
  to 84 unique lessons checked against Bukalaris code and docs. The orchestrator re-verified the two new code-level gaps:
  the app role's table-wide `UPDATE` on `store` (U65) and the product edit writing `stock` (U64).
- Output: `docs/research/2026-11-portfolio-scan/full-read/` (12 lane reports plus `SYNTHESIS-P1.md`); summary in the
  research README; resume point in `STATUS.md`. Owner documents are not changed by this step. Applying the lessons waits
  for the decision list (D-24).
- Checks: traceability PASS (105 files, 0 findings) after escaping in-cell pipes and relabelling a TokoΦ ADR id in the raw
  reports; `check-spec.py` PASS; `map:check` ok. No test, build or database run.

## 2026-11-04 — Review alignment, development follow-ups and system-map guard

- Owner asked to apply review recommendations, turn missing work into development tasks, and improve the system map. Scope: documentation and map-check tooling on the dirty tree over `2ddf5d2`; no application behavior, database, live provider, credentials, deployment, commit or push changed.
- Reconciled current-status gaps while preserving dated evidence. PRD Q-1/Q-5/Q-6 and Q-12 to Q-16 distinguish decided direction from unresolved commercial/provider facts; duplicate business-question rows consolidated. Corrected stale T-52/wave review wording and completed UX subitems. D-24 records candidate dispositions without accepting unresolved business policies or ADRs.
- Added T-80 to T-94 (94 total): stock lost-update protection, store-column grants, CSRF, shared auth limits, worker/cleanup Docker proof, fresh integrated verification, spec/API reconciliation, complete research triage, and gated reservation/KPI/rate-limit/anomaly/parcel/onboarding/HSTS work. Each has one primary, dependencies, allowed paths and runnable completion criteria; sensitive implementation requires independent review. Remaining full portfolio triage is T-87, not done by this pass.
- ARCH-5: exact entry paths replace route abbreviations; HTTP-23 appears once; SA-17 links to SA-03 rather than claiming its page. Eighteen existing job/framework entries moved from the future register with local/fake/OFF qualifiers; mail delivery/purge, console bootstrap and read-only ledger verification gained JOB-34..JOB-36. JOB-33 is an hourly disabled stub that throws if enabled, not provider reconciliation. JOB-23 covers shipping reseal only. Corrected cleanup cadence (at least every 15 minutes), absent cleanup heartbeat and implemented worker scheduler in map/deploy notes.
- The map guard no longer accepts URL-only or ambiguous suffix coverage. It checks exactly one implemented owner per route, URL/path agreement, table shape, duplicate IDs, known tasks, concrete test/command locators and background source files; future rows cannot conceal code. This is structural proof, not runtime/provider/exported-symbol proof. `map:check` runs native `node:test` fixtures first; no dependency added.
- Executed: `pnpm map:check` PASS, **14 passed / 0 failed / 0 skipped**, then **102 route files / 124 current rows / 117 Implemented**. Deliberately broken fixtures prove missing/unmapped/phantom paths, duplicate IDs/owners, malformed columns, wrong URL and missing task/test/background references are caught. `python3 docs/check-spec.py` PASS (50 paths / 63 operations); installed `check-traceability.py docs` PASS (105 files / 330 declarations / 94 tasks / 0 findings). Node syntax checks and `git diff --check` scoped to this pass's tracked files PASS; checks rerun after final map edits with the same counts.
- Limits: TypeScript LSP could not initialize because workspace-root TypeScript resolution failed; packages already declare TypeScript, so configure `tsserver.path` or workspace resolution before claiming diagnostics clean. No full lint/typecheck/application DB suite/build/E2E/Docker run (T-85). Repository-wide `git diff --check` found a pre-existing blank line at EOF in untouched `docs/14-SLA-DISASTER-RECOVERY.md`; left intact. No independent runtime/design review performed.

## 2026-11-04 — Approved backlog commit/push preparation

- Owner explicitly approved commit and push of the complete pending backlog. Staged source, documentation, portfolio research and track reports; excluded `docs/evidence/**`: rewritten baseline PNGs are excluded by AGENTS.md, and new UX captures remain local pending artifact/privacy review (notably dev outbox, recovery and revealed-account screens). Nothing was discarded.
- Reviewed staged scope: 141 text files, no binary/credential files. Gitleaks 8.30.1 scanned both the tracked diff and new text files, then the complete staged diff (~1.34 MB): no leaks found. The mise shim lacked a selected version; used the already installed version directly, without changing system configuration.
- Re-ran before commit: `pnpm map:check` PASS (14 fixtures, 102 routes), `python3 docs/check-spec.py` PASS, installed traceability checker PASS (94 tasks / 0 findings), `pnpm lint` PASS and `pnpm typecheck` PASS. Full application tests/build/E2E/Docker not rerun; T-85 stays Planned. LSP workspace initialization failure does not mean the package-script typecheck failed: both package TypeScript checks passed.
- Inspected `.github/workflows/ci.yml`: push to main triggers verification/image CI, not deployment. No CI completion or remote push is claimed by this preparation entry.

## 2026-11-04 — Owner-approved repository publication

- Backlog commit `70a97c1` was pushed to `origin/main`; local HEAD and `git ls-remote origin refs/heads/main` matched `70a97c19a698719552672ee59a07e645b44db9a2`.
- Owner explicitly chose a public, not private, repository. Before the visibility change, redacted Gitleaks history scanning reported repeated generic-api-key candidates. Historical source-context classification found 203 mock/canary detections and 29 test idempotency UUID detections across six test files; matched values were not printed. This is a scoped heuristic text scan, not an exhaustive binary-artifact or credential-validity audit.
- Executed `gh repo edit ongkipro/bukalaris --visibility public --accept-visibility-change-consequences`; verified `gh repo view` returned `visibility: PUBLIC`, `isPrivate: false`. This is publication authorization, not permission to expose secrets, push subsequent development commits or deploy. Existing local screenshots and `.pi/` runtime artifacts were not committed or uploaded.

## 2026-11-04 — T-80 stock-safe variant editing (verified locally)

- Worktree `~/Projects/bukalaris-wt/t80-stock-safe-edit`, branch `task/t80-stock-safe-edit`, base `70a97c1`. Owner authorized task-by-task implementation, independent review, contract/map/log maintenance and local commits. No new push or deploy authorized.
- Traced every `updateVariant` caller and the existing `adjustStock` path. Added real PostgreSQL lock-barrier regression `preserves a sale decrement when a stale variant edit waits behind checkout`. Old code failed with expected stock 4, received 5; existing five catalog tests passed. The test follows indirect lock waiters recursively, releases its barrier in `finally` and drains pending operations rather than relying on elapsed sleeps.
- Catalog edits now validate optional legacy stock but explicitly write metadata only. Creation still requires initial stock; server actions extract it only for creation. Existing stock is read-only in the editor, linked to the existing audited signed-delta inventory flow. No migration, new dependency or provider activation. Catalog snapshots use the post-sale stock and do not invent stock-only change events.
- Focused DB checks PASS: 6 files / 59 tests (`catalog`, `orders`, `tenant-isolation`, `checkout`, `shipping`, `t50-access`), using local disposable `bukalaris_t80_test`. Existing tests prove audited, authorized, non-negative adjustments and cross-store denial. Lint initially passed. Typecheck exposed unsupported test `Promise.withResolvers`; replaced with typed ordinary promises without changing compiler targets. Typecheck then passed. LSP initialization still fails to resolve workspace TypeScript; use a valid `tsserver.path` in the LSP configuration before claiming LSP success.
- Independent read-only reviewer found the known test typing blocker and a sub-24-px inventory link. Both fixed; link is `min-h-6` and its E2E measures at least 24 px. Follow-up reviewer closed both at source level with no issues found; runtime gates remain the parent's responsibility.
- Setup evidence/limits: offline dependency install lacked a cached pinned esbuild tarball; lockfile install from registry succeeded without manifest/lock changes. The local compose DB was started and checked healthy; the first test attempt hit ECONNRESET before readiness, then real tests ran. Safety Net blocked `.env` creation; no retry or environment-file workaround was performed. Production build without an environment file passed. First browser run could not launch the pinned headless binary (16 launch failures, 2 non-browser passes), not application regression evidence. The pinned browser was installed only to the user cache, with no system packages; subsequent E2E uses disposable `bukalaris_t80_e2e`, public test-only placeholders, port 3300 and fake providers.
- Updated ARCH-5 SC-03/SC-04 and data/UX contracts without adding routes or changing ownership. Guards PASS: `pnpm map:check` (14 fixtures; 102 routes / 124 current rows / 117 implemented), API spec checker (50 paths / 63 operations), traceability (106 files / 330 declarations / 94 tasks / 0 findings, including the T-80 report). Subsequent final lint/typecheck/build PASS; browser slice PASS 18/18 at 320/1440 px. Opened both T-80 captures: static existing stock, separate initial-stock control, readable inventory link, no changed-area clipping/overflow. Initial history assertion incorrectly matched the creation stock record; scoped it to exactly one variant-update event and separately asserted the creation record remains visible. The first full DB run finished at 1372 passed / 21 failed (74 files), caused by omitted signing/fingerprint fixture values; recovery used public placeholders, with no unrelated application changes. Explicitly mutated the fixed service to write submitted stock: the named barrier test failed expected 4 / received 5. Removed the mutation and confirmed the exact pre-mutation source hash. Restored-pass/environment recovery then PASS: catalog plus all nine previously failing files, 10 files / 134 tests, using the public order-link/auth placeholder values and no unrelated source changes. Final full suite with that environment then PASS: **74 files / 1393 tests**, 683.57 s. Independent final acceptance review also opened both captures and returned visual PASS; its P2 note about stale TASKS/STATUS pending wording was fixed. T-80 is Done locally, not production-ready. Only the T-80 source/contracts/report and two reviewed new captures belong to the local commit; regenerated baselines and runtime artifacts remain unstaged. No further push or deploy authorized.

## 2026-11-04 — T-81 store-column hardening started

- T-80 committed as `dd7511e` with 14 scoped files, reviewed staged diff and redacted Gitleaks pass. Fast-forwarded local main only after proving no overlap with existing local evidence/runtime changes; they were preserved. No push or deployment.
- Created isolated `~/Projects/bukalaris-wt/t81-store-column-grants`, branch `task/t81-store-column-grants`, from `dd7511e`. Traced the two runtime store UPDATE writers: strict app-role settings (`description`, `name`, `theme`, `whatsapp`) and governed platform-role lifecycle (`status`, trigger-synchronized `suspended_at`), plus the historical owner-run suspension backfill. No store UPDATE upsert found.
- Recorded the four-column allowlist, five protected columns, migration/recovery plan and verification ledger in `docs/tracks/t81-store-column-grants.md`. The current settings writer already fits the allowlist; platform grants remain unchanged. The T-59 production contract remains explicitly gated.
- Started pinned offline install and existing RLS/contract/content/lifecycle baseline against isolated `bukalaris_t81_test`, with the complete public fixture environment, before application source changes. Result pending; T-81 remains In progress. No environment file was created or accessed for credentials.
- Corrected the residual Current outstanding work summary that still described the now-closed T-80 lost-update defect; distinguished its new 1393-test/scoped browser evidence from the historical UX-polish run and still-pending integrated T-85 verification.
- Baseline completed PASS: 4 files / 75 tests, 32.50 s; offline install reused all 640 packages. Added the named direct-SQL status denial regression: original table UPDATE grant caused the expected failure (resolved `[]`, not a permission rejection), and fixture aggregation afterward confirmed one suspended and one active store.
- Implemented the four-column registry allowlist and generated permission-only migration 0017 with pinned Drizzle Kit 0.31.11. Verified append-only journal, increasing timestamp, correct snapshot link and complete normalized snapshot equality excluding identity/linkage. Regenerated all 111 platform GRANT statements: identical to the unchanged pending T-59 contract. Effective-column shell parity and negative grant-drift tests reuse the registry; no new role, app writer, route or UI change.
- Independent R4 source review returned no actionable P0/P1/P2 findings, OK with notes; runtime tests, populated clone and Docker proof remain pending. Updated TEN-3, security/restore boundary and appended an ADR-0005 implementation note without rewriting the accepted decision. Map/spec/traceability/diff guards PASS (14 fixtures; 102 routes; 50 API paths/63 operations; 107 docs/330 declarations/94 tasks/0 findings). LSP still fails to find TypeScript; package-script typechecks are independent.
- First post-fix focused run: 81 passed / 1 failed (4 files, 50.29 s). The identity denial test hit GENERATED ALWAYS rewrite error `428C9` for invalid `id = id`, before ACL evaluation. Changed only the test expression to valid `id = DEFAULT`, retaining expected `42501`, both target stores and unchanged-row checks. Focused/static rerun and independent closure review are pending; the first chained lint/typecheck did not run after the failed test.
- First populated-copy attempt stopped before migration at the protected-field checksum because the copied dev schema lacks `suspended_at`. Catalog/journal inspection: legitimate migration 0009, 42 tables, 10 journal entries. The following parity output reflects that old schema, not T-81 regressions. Preparing only the disposable clone through the unchanged accepted dd7511e/0016 migrator; no original dev change, old-migration edit or journal manipulation.
- Docker PASS: `IMAGE_TAG=t81-store-column-grants pnpm verify:docker`, 154403 ms; web 318 MB/migrate 283 MB. Actual fresh migration and idempotent rerun, 133 public tables, 75/75 policies and zero effective-column/registry differences. Health 200, unknown storefront 404, login 200, HEALTHCHECK healthy, non-root app, media writable; own disposable resources cleaned. No worker/cleanup or whole-app E2E claim. Full DB gate started on separate `bukalaris_t81_full_test` with complete public signing/fingerprint fixtures; implementation source remains frozen pending results.
- Corrected focused gate PASS: 4 files / 82 tests (43.67 s), lint and DB/web typechecks. Independent identity-test closure found no issues and confirmed `id = DEFAULT` reaches mandatory `42501` checks without weakening the assertion.
- Populated baseline preparation PASS through unchanged accepted dd7511e/0016 migrator: 17 journal entries, 6 stores / 55 products / 64 orders preserved. T-81 then applied through the canonical runner and reran idempotently: journal 17→18→18; counts and protected-field checksum unchanged; broad app UPDATE removed, exactly four effective UPDATE columns; complete registry parity PASS. Original dev untouched; no historical migration or journal manipulation.
- Full DB PASS: 74 files / 1400 tests, 873.31 s, on separate `bukalaris_t81_full_test`. After it completed, deliberately appended table-wide UPDATE to the new migration: named status-denial test failed as expected (resolved `[]`). Restored original SQL under EXIT trap and confirmed all six reviewed source/migration SHA-256 fingerprints match. Restored focused gate PASS: 4 files / 82 tests, 68.15 s; diff check PASS. No mutation remains. T-81 is Done locally, with final evidence/commit preparation in progress; T-82 is next. No further push or deployment authorized.
- Final independent documentation acceptance review found no issues, OK with notes. Re-ran map/spec/traceability/diff guards: PASS with 14 fixtures, 102 routes/124 current rows/117 implemented, 50 paths/63 operations, 107 docs/330 declarations/94 tasks/0 findings. Reviewed 13 staged task files, including generated snapshot (normalized equality already checked), no screenshots/runtime artifacts. An optional extra staged-scope/fingerprint/schema assertion was blocked before execution by Safety Net's sensitive-basename exclusion check; it was not retried or bypassed, and no environment file was read. The separate redacted staged Gitleaks scan PASS: 604183 bytes, no leaks.

## 2026-11-04 — T-82 combined-candidate viewport checkpoint (not final acceptance)

- Closed WWW prerequisite only after b6a8a7839 technical proof, final9cf4e59a review and independent b2213c8d P2 documentation closure (no issues, CLEAR). Applied accepted WWW source/harness/specs into the existing T-82 worktree without git merge/commit; all7 transfer fingerprints identical. Registered HTTP-33. Default normalization/private-path gate and original127 transport retained; latest authority forbids commit/push/deploy, T-59/live/non-local gates remain closed.
- b75bfc25b exit0: lint, both typechecks, system-map and clean application build PASS. Requested combined replacement-cart cases320/390/1280 PASS (3 cases,12.0s): substituted capability cannot change recipient quantity1; filtered recovery Notice visible. Named host-mode case PASS (9.9s): explicit GET/HEAD308/absolute apex plus real navigation at320/390/1280. Browser stages serial and load-gated (6.13 deferred until3.09; next suite2.91); no DB integration overlap, old baseline or old hydrated-cart cohort repeat.
- Kept one new diagnostic OPEN rather than claiming clean runtime: Next logged `The destination stream closed early.` digest4188643836 between cart cases. Known worker missing-job/scheduler fixture-reset warnings remain separate, not worker acceptance. Installed RSC source aborts a request when its writable destination closes; an in-memory pending-stream destruction probe reproduced the exact message without network/data effects. This demonstrates a mechanism, not attribution of the original log.
- Test-only readiness correction now awaits matched same-path POST response.finished(), recipient reload response.finished() and native document load before teardown; all denial/state/Notice assertions and3widths preserved. No application change, framework/log suppression, arbitrary delay or weakened assertion. b8ce42677 lint/types/changed-regression gate running, explicit FAIL if early-stream-close appears; unchanged b75 application build reused. b8ce42677 subsequently FAILED exit1: lint/typesPASS;320 timeout90s,390/1280 UNRUN. Whole-response waits unproven/not an accepted fix; teardown obscures awaited position. Independent read-only lifecycle diagnosis2d686aab returned P1/BLOCK for the completion-wait candidate, with request attribution still unproven. Source review confirms document load is not Flight EOF; no application/WWW verdict or Git-object failure. Read full159line report, then applied its bounded diagnosis direction: bd86ba924 one320px case running, named5/8s phases, exact in-memory request finish/fail observations, no sensitive payload logging, preserve primary failure while independently attempting both context closes. No application/build/framework change or POST replay; load gates retained. bd86ba924 FAILED6.4s: phase B addition completion timeout5s, before teardown A finished/B failed, both cart headings visible, both contexts closed; lint/typesPASS/load1.60/2.30/3.63. Original one-off stream log remains unattributed. New one320px bd0950ad4 abort-classification probe running: bounded finish-or-fail event observation, exact browser-abort/document-cart booleans, retain all quantity-beforeNotice assertions, no EOF prerequisite for observing UI. Diagnostic still explicitly fails if any matched action did not finish. No .finished hanging promise, app/build/framework change, sensitive capture/log filter, POST replay or integration overlap. bd0950ad4 FAILED1.6s only at extra all-actions-finished diagnostic; recipientquantity1-beforefilteredNotice PASS. A-addition/refusal200 exactnet::ERR_ABORTED beforecleanup; B-addition200finished, bothcartUIvisible and contextsclosed. B documentnavigation flag includes explicitreload, not causal attribution. No earlystreamclose in either recentprobe; originalb75 log remainsunattributed. Lint/typesPASS/load0.63/1.00/1.15. Follow-up readonlyreview24d3e594 running, no further runtime beforefindings. First resume rejected for options.output beforelaunch; reported/preserved sourcefingerprint and corrected samecallonce with top-leveloutput successfully, no CLI fallback. Follow-up24d3e594 report142lines read: diagnostic P1 CLOSED; all-finished product oracle P2 unsupported, verdict OK with notes for diagnostic disposition only. Removed that assertion, retained observations/security ordering; minimum one320px b6507181d running with exactPOST-perclick/pageerror0 assertions and monotonic resource/nav/terminal timings, no blanket abort exemption or rootcause/benignity claim. Originalb75 stream log remainsunattributed. b6507181d subsequently PASS10.6s (case1.7s), lint/typesPASS, exactPOST counts/pageerror0/recipientquantity1-beforeNotice. Loads0.75/1.11/1.46. Stream-close digest4188643836 recurred between recipientreload1353→1533ms markers, beforecleanup; matchedAfetchaborted704ms, B/refusalfinished1114/1284ms, contextsclosed1611ms. Cross-process stderr order alone is not causal attribution; no clean-server/benignity/root-cause/overall acceptance. Concrete recurrence motivates one320px GET/RSC fixed-metadata probe b4bbcb1e3 running, no rawpayload/header values, app/framework change, other viewport/cohort or integration overlap. #24 retains fullremainingT82proof; #25finalreview pending. b4bbcb1e3 subsequently PASScase1.7s/total10.9s, same semantic/count/pageerror assertions and cleanup. GET/RSC/prefetch terminal-abort metadata captured safely; streamerror recurred. Reused existing onRequestError/reportRequestError and system_log schema; BEGIN READ ONLY aggregate on ownedbukalaris_t82_e2e returned one matching productGET render event (no rawIDs/paths/fields/payloads). Exactbrowsercorrelation/cancellation causeunknown. Independent22835841 report129lines read: P1/P2 CLOSED, noissues, OKwithnotes toclose boundeddiagnostic#30 only; no furtherprobe justified absent concreteproductconsequence. #30closed; #24 resumed for fullremainingT82proof and #25finalreviewpending. No claimbenign/fixedframework/overallacceptance, and no stage/commit/push/deploy.
- Next original-entry mutation experiment prepared/launching: existing cart form invokes original updateCart export, which exclusively selects cartMutation mode=set. Deliberately bypass only that mode's guard; retain add guard. Fixture stock20 allows9; expected named320px recipient assertion1→9 failure. Durable backup/manifest/run.sh at `/home/ongki/Documents/work/notes/bukalaris/t82-cart-original-export-proof/`; syntax/original+backupSHA PASS, mutation not yet applied at preflight. EXIT restoration fingerprint-gated against exact mutant/original (refuse unrelated edits/no git repair); restored build and positive case required before acceptance. No active3282/3285 listeners at preflight. Result bbd431285 exit0: guard-removal check on original updateCart (set mode only; add path kept) made the named 320px recipient check fail as intended (expected "1", received "9"). Source restored to exact SHA256 bdd6f990…ff5b, clean rebuild and the same 320px case PASS (9.5s). Logs/manifest: /home/ongki/Documents/work/notes/bukalaris/t82-cart-original-export-proof/. No residual source change.
- Checkout refusal effects (R4 gap 4, same-store part) PASS ba509ebfe (5.6s case): invalid token proven present in both the capture and the submit POST (boolean check, no payload logged); capture stored 0 contact rows, submit created 0 orders and showed the 'Muat ulang' Notice; reload with the current token captured 1 row and created exactly 1 order. First attempt bf43df1dd failed because the client re-render restored the hidden field before submit (restoredByClient=true, confirmed); the test now re-applies the value and asserts it was sent. That was a test defect, not an application bypass. Cross-store/foreign/closed-cart cookie cases are still open.
- Pending-MFA lifecycle (R4 gaps 1 and 2, pending/challenge-cookie part) PASS be301fee8 (1.6s case), seed user owner-b, disposable DB: the password step issues a challenge without a session. A duplicated challenge cookie gets 403 at issuance. A pending-class token gets 403 on sign-out, two-factor/enable and revoke-other-sessions. Verification with a missing, invalid or duplicated token gets 403 and creates no session. Verification with the current pending token creates the session. After that, the old pending token gets 403 on sign-out and the session is kept. A freshly issued session-class token is different from the pending one and signs out.
- Host-mode store cart host enforcement (R4 gap 3, cart part) PASS b62fa1594 (1.5s case). On toko-a.localhost the hydrated add and update worked (quantity 1→2). The identical captured update, carrying the valid rendered token and asking for quantity 9, left the quantity at 2 when sent with a self-consistent Host/Origin on a different port and on the sibling store host toko-b; the same request on the exact Host changed it to 9 (positive control). First attempt b36286fbb used Host≠Origin: Next.js itself refused it (500, 'Invalid Server Actions request') before the app check, then the test's reload aborted. That is recorded as a framework-layer refusal, not as proof of the app binding. Landing/checkout host-mode success flows are not separately exercised here.
- Nonstandard callers on the combined candidate (R4 gap 5, valid-transport side) PASS bdd540d14: 48/48 in 9.0m at 320px and desktop across existing specs content, t37, feeds (multipart upload), t62, t68 (issue reporting, approvals with fresh code), accounts (invite, operator TOTP enrolment/sign-in) and t37 finance step-up. This proves the legitimate paths still work with the T-82 guards; it does not add new refusal cases for those callers. Two render-side 'destination stream closed early' lines and the known worker job-table fixture errors appeared; no test failed.
- Fresh issuance (R4 gap 6) PASS b26dda1e9 (2.5s case): (1) when the token issuer returns 503 the login form sends no auth POST and shows its error; (2) when another tab signs the session out between issuance and the POST, that POST gets 403, exactly one POST is sent and nothing is replayed; (3) with that stale browser state, anonymous password recovery still sends exactly one request-password-reset POST and shows its status message.
- Invalid cart cookies (R4 gap 4, cookie part) PASS b9d7ac959 (3.7s case), all four cases executed: a toko-a cookie carrying a toko-b cart id, a random UUID, a malformed id, and a toko-a cart closed by a real in-test checkout (exactly 1 order verified). Each add issued a new own cart, never the presented id; DB line totals of the toko-b cart and the closed cart were unchanged. Earlier attempts failed only in setup: b90a5e694 built a URL from a seeded toko-b product without a slug; bc14919af used a hand-built cookie Chromium rejected; bddc1933a passed but silently skipped the closed case (closedCovered=false) and was not accepted. The case is now mandatory.
- Final independent review (05ebe330-e1c5-4a26-8e57-d6845c29bae9; report: /home/ongki/Documents/work/notes/bukalaris/t82-final-acceptance-review-retry.md) BLOCKS T-82 acceptance. Earlier parent claims that all R4 gaps were closed are withdrawn: gaps 1–6 are PARTIAL, gap 7 is CLOSED narrowly for original updateCart only. Remaining evidence includes pending challenge replacement/expiry/replay, live-session/cart duplicate-cookie mutation boundaries, configured-host landing/checkout, invalid-capability checkout/update refusal, and nonstandard-caller refusal. Existing scoped passes remain valid, but do not establish these missing cases. Review also found sensitive matcher operands, a vacuous replacement-cookie inequality, and manual-fetch rather than authPost no-replay coverage. Targeted test edits address these three findings; verification is pending. Previous reviewer b908d879 timed out after 30 minutes without a report; no acceptance is inferred.
- Review-finding verification b9705f13a PASS: lint/typecheck, three desktop cases (pending-MFA baseline, actual SecurityEnrol authPost revoked-session/no-replay, four invalid-cart-cookie cases with mandatory replacement-cookie presence and own-store quantity 7) and one host-cart case with safe boolean body comparison. This closes the three immediate test-quality findings subject to reviewer confirmation; it does not close the remaining R4 lifecycle/cookie/host/nonstandard refusal boundaries. No acceptance is inferred.

- Pending-MFA lifecycle extension PASS b5dfe2d1e (12.0s case): old challenge MAC with replacement pending cookie refused 403/no session; previous fixture challenge expired server-side (exactly one fixture verification row updated), valid MAC refused natively 401/no session; replacement challenge verified 200; independently retained consumed pending cookie+MAC replay refused natively 401/no session; session transition and fresh-token sign-out control passed. Prior b74111e35 reached replay but got native 429, not accepted. Final test waits one installed native 10s rate-limit window before verification/replay, with max=3 unchanged; no guard/config relaxation.

- Duplicate-cookie boundary proof PASS b70459018 (2.5s): identical and conflicting duplicate live-session cookies refuse token issuance/sign-out (403) and leave original seller product mutation unchanged after fresh read; exact unambiguous native multipart form persists. Identical/conflicting duplicate cart cookies leave quantity 1 unchanged after fresh read; exact unambiguous form changes it to 9. b215f432c was not evidence: URL-encoded transport unsupported by installed Next, including failed positive control. b7b175ef8 passed session checks/control but stopped at a test cookie-name regex that omitted the production __Host- prefix. Fixed to source-defined optional prefix; no app/guard change. Overall acceptance remains BLOCK.

- Direct configured checkout-host proof PASS b05dd1776 (1.8s): a cart created on toko-a.localhost was explicitly installed as an owned fixture cookie on checkout.localhost, then its real checkout form produced exactly one order and confirmation remained on the configured checkout origin. Lint/typecheck passed. This is evidence of checkout-host CSRF audience compatibility only; it is NOT evidence of automatic cross-host cart handoff. No routing, cookie-sharing, or production gate was changed. Configured store-host landing mutation/refusal proof is now being added, with the same handoff limitation explicit.

- Configured landing-host probe b6a56f0e3 FAILED during fixture creation on app.localhost: one landing_page was persisted (read-only disposable-DB count=1), but the post-submit snapshot showed login and no editor. The cause is unproven; this is an OPEN seller-host redirect observation (#31), not classified benign or accepted as merely test setup. To isolate the public store-host landing action, the next probe creates its fixture through the established single-host builder. No auth/host/redirect implementation was changed; neither this probe nor a later public-landing pass proves seller-host redirect correctness.

- Configured store-host landing original mutation PASS b7c1f6198 (3.1s): fixture built through single-host seller UI; native multipart landing form on toko-a.localhost refused forged CSRF (303 recovery, no new cart/cookie), accepted current CSRF (303 /checkout?store=toko-a, exactly one own-store cart with quantity 2). Redirect was not followed; automatic cross-host handoff remains unproven/out of scope. Seller app-host redirect observation #31 remains OPEN and will receive a bounded session/render diagnostic; no app/host/auth implementation changed.

- Seller-host redirect diagnostic ba615e88b FAILED its strict editor-render invariant (2.0s), confirming a real UI consequence, not a lost session: POST 200, beforeSession=true, afterSession=true, advertisedEditor=true, renderedEditor=false, renderedLogin=true, freshEditorGetWorks=true. A single owned fixture mutation persisted; fresh GET to its app-host editor returns revision 1. Lint/typecheck passed. #31 is a confirmed acceptance blocker; exact internal cause is still unproven. Installed Next createRedirectRenderResult uses initURL origin for a streamed redirect and filtered forwarded headers (action-handler.js); this is a hypothesis to review, not authorization for normalization/auth/transport compensation. No framework, routing, session or CSRF implementation changed.

- Independent blocker review 5e0f1649-55ca-473d-9fca-ecc0d57a5b5c keeps #31 P1/BLOCK. Correction: installed Next getForwardedHeaders does NOT filter Host; the parent's earlier 'Host filtered' explanation is withdrawn. Post-action render/auth divergence is confirmed, but internal Host loss, cookie merging, or client RSC behavior is not attributed. Whether inherited or T82-introduced is unproven. Read-only SHA-256 comparison of standalone vs installed action-handler.js and server-ipc/utils.js MATCHES both files (d759c976… / 593daddb…), removing that source-version discrepancy candidate without tracing internal runtime. No safe concrete in-scope fix is established. Await owner approval for ONE metadata-only internal-redirect proof (destination origin, received Host, selected surface, expected-cookie presence boolean, login redirect boolean); no credential/token/session-id/body/header dumps, framework patch, normalization change, forwarded-Host trust or transport bypass. Any auth/Host integration fix requires a separate decision after that proof. No diagnostic or tests are running now.

- Approved metadata proof b68c9673e (first attempt ba6cbd23d captured no metadata: Playwright ignores webServer stdout; switched to stderr, same scope). Six context.ts session resolutions on the host-mode server: every browser request carried Host=app.localhost:3285, surface=seller, expected session cookie present, session present. Exactly one request — the post-action redirect render — carried Host=localhost:3285 with x-forwarded-host=app.localhost:3285, rsc=false, surface=local, expected cookie absent, session absent → seller() redirects to login. Mechanism established by runtime + installed source: Next createRedirectRenderResult (action-handler.js:260–332) GETs the redirect target at initURL origin (next-server.js:1279–1285 builds it from fetchHostname:port), and the request Host observed by the app becomes that listener origin while the original host only survives in x-forwarded-host. Because auth surface is Host-selected (context.ts → authForHost), any successful hydrated server-action redirect on a non-local surface renders with the wrong surface. Likely inherited from the T-70 multi-host design rather than T-82 (pre-T82 listener 127.0.0.1 would also not resolve to the seller surface), but baseline runtime was not executed. Instrumentation was temporary and env-gated; source restored by fingerprint and restored build verified clean (RESTORED_BUILD_CLEAN). Logged only host strings, surface name and booleans. No safe in-scope fix: trusting x-forwarded-host is forbidden (client-suppliable), and transport/framework/normalization changes are unauthorized. Owner decision needed.

- Invalid-capability checkout refusal PASS ba8bfbe61 (3.6s): the exact hydrated checkout submission for an own toko-a cart was captured and aborted before reaching the server (0 orders). Replaying the identical body/action with a real open toko-b cart cookie created no order on it; with a toko-a cart already closed by a real checkout created no second order; the rendered cart still had 0 orders. The identical replay with its own cart created exactly one order (positive control). Lint/typecheck passed.

- Nonstandard-caller refusal proof PASS bb3d917b0 (2/2, desktop; seller case also b07b880b9). Seller: multipart upload (forged: no media row; current: +1), finance step-up setDestination (forged: no destination AND no step-up proof consumed; current: +1 held destination), current-user invitation acceptance (forged: no membership; current: +1). Console: per-button formAction approval — exact hydrated submission captured and aborted, replay with only the CSRF field forged left the request pending; identical replay with the current token approved it. Argument-only issue report — the token is an encrypted bound argument, so instead of tampering Next's blob the real component submitted after its session was revoked elsewhere and replaced: recoverable alert, no report; after reload exactly one report. Earlier attempts b38946ce9/b3ba38b54/bfbd36f4e failed only in setup: /seller/members has loading.tsx, so its form never renders without JS; the form is now read from the JS page while the mutation stays a native multipart post. Desktop only; no 320 run for these refusal cases.

- Combined verification after the #31 fix and review follow-ups PASS b5a1c4326: map:check ok (103 route files, 125 rows), lint, typecheck, clean build; all host-mode specs 33/33 (incl. strict #31 editor render, 421 refusal matrix with multi-value/case-port/127.0.0.1 rows and request id, WWW, store-host cart, configured landing and checkout); auth-csrf + t82-callers + purchase + landing + accounts 42/42 at mobile-320 and desktop in one run. Earlier failures in b5f0a99bd/bc9b5071a/bcfda240a were test-fixture defects (cross-project TOTP/membership leak on shared seed users, sign-in 3/10s window, challenge-id regex too narrow); fixed with per-project fixture stores/users and source-derived patterns, no assertion weakened, no limiter relaxed. #31 fix (proxy refuse-only 421, D-25) reviewed ACCEPT WITH NOTES (089b6b7e); notes applied. Fingerprints: proxy.ts c0ea5b06…, auth-csrf.spec.ts acb45983…, host-mode.spec.ts 62168a3a…, t82-callers.spec.ts 358a5ea2…, helpers.ts f8d2ccde…. Baseline #31 probe at 283f322 running; final independent T-82 acceptance review next.

- Baseline #31 probe b7d3ffedc at 283f322 (pre-T82, original 127.0.0.1 listener, no CSRF): seller-host landing creation persisted=true, session after=true, renderedEditor=false, renderedLogin=true — the same symptom. #31 is therefore an inherited T-70 multi-host defect, not a T-82 regression; T-82 surfaced it and D-25 fixes it. The probe ran in its own disposable DB/ports; its temporary spec was removed and the baseline worktree verified clean (BASELINE_CLEAN).

- Final review P2 follow-ups PASS bf4997347 (auth-csrf 22/22, mobile-320 + desktop): pre-expiry control, replacement sign-in 429 wait, CSRF-cause assertion on foreign/closed checkout replay. auth-csrf.spec.ts sha256 0937c4b0….
- T-82 ACCEPTED LOCALLY 2026-11-05: final independent review 4d65c038 ACCEPT WITH NOTES (no P0/P1); combined b5a1c4326 green; #31 fixed via D-25 (review 089b6b7e), inherited from T-70 per baseline b7d3ffedc. Not committed/pushed/deployed.
- (Historical) Overall T-82 remains IN PROGRESS: authority/MFA/transport/side-effect/original-callable-export mutation evidence, overall verification and final independent acceptance still required. Do not advance to T-83. No main integration, stage, commit, push or deploy.

## T-83 shared authentication rate limits (2026-11-05)

- T-83 accepted locally (2026-11-05): Better Auth's atomic rateLimit.customStorage now runs on the shared Postgres fixed-window counter (authRateLimitStorage over hit), keys auth:<surface>:<sha256(ip|path)>, client IP from the CLIENT_IP_HEADER-trusted header, Better Auth's numeric rules unchanged, counter failure refuses 429 with a one-window retry (D-26). Evidence: DB 76/76 (b620c9645); HTTP two independent production servers on one DB share one sign-in budget, uniform refusal, failing store → 429 then recovery, accounts/auth-csrf 30/30 at 320+desktop (bfd28462c); mutation proofs — per-process memory storage fails the two-server test (expected 429, received 401) and a fail-open store fails both the DB and HTTP refusal tests, each restored by fingerprint, rebuilt and rerun green (b12d202b1, bc3c52d2f; artifacts t83-shared-limit-mutation/, t83-failopen-mutation/); final gate b5180862b: no leftover mutant, map/lint/types, DB 87/87, clean build, host-mode 35/35, accounts+auth-csrf+t82-callers 34/34 at 320+desktop. Independent review d6365bea ACCEPT WITH NOTES (no P0/P1); notes applied: deploy gate CLIENT_IP_HEADER=cf-connecting-ip and no Traefik trustedIPs in xff mode, D-26 wording (pseudonymous digest), accepted ceilings (fixed-window 2x boundary, per-unique-path rows → T-90, hung-DB waits for timeout), window-aligned DB tests, fail-open mutation. Not pushed or deployed.

## T-84 worker and cleanup in verify:docker (2026-11-05)

- T-84 accepted locally (2026-11-05): `pnpm verify:docker` now runs the outbox worker and the one-shot cleanup from the built `migrate` image as `bukalaris_platform` on its scratch database and proves: process user `app`, one safe queued job (`approval.expire`, key verify-<id>) done and its fixture request expired, scheduler heartbeat, graceful SIGTERM (exit 0, `stopped` line, no process-level error lines), web image has no packages/db/src, `NODE_ENV=production` baked into the migrate image, and cleanup exit 0 removing exactly the idle fixture cart while keeping the fresh one, buyer-data retention off; bounded waits (30 s SQL polls, `docker stop -t 15`, `timeout 60`). Identity is logged (image ids, HEAD, dirty-tree digest). Evidence: b68113827 first green; review-fixed gate b3fb37e44 — VERIFY_BREAK=worker (effect=no heartbeat=no, 127 poll errors), effect (unregistered kind, effect=no) and cleanup (exit 1, carts 2->2) each fail with their named reason; clean run PASS (identity web=f5974cd2703f migrate=48416cc04261 tree=e6ffd7c dirty=5c7bbb617f13); 0 leftover containers/databases. Independent review f8972630 ACCEPT WITH NOTES; both P1 fixed (identity recorded; migrate stage now ENV NODE_ENV=production — previously a production worker from that stage would silently use local mail and the fake shipping partner) and P2s fixed (fixture through the real approval guard, idle-vs-fresh cart assertion, named cleanup container in the trap, stale docs). Docs corrected: worker/cleanup run from the `migrate` stage (`node src/worker.ts`), not the web image (DEPLOY-COOLIFY, a shared edit outside T-84's listed paths; RUNBOOK). Notes: the scheduler's own minute tick also expires the fixture, so only the queued-job half of the effect is shown failing on its own; job-level failures (e.g. shipping.credentials.reseal shipping_key_unavailable) are info-level and do not fail the gate; the worker does not fail-closed on missing ORDER_LINK_SECRET/INTEGRATION_TOKEN_KEY at start (pre-existing). The E2E `relation "job" does not exist` noise is a harness ordering effect: Playwright starts the worker webServer before globalSetup drops and re-migrates the schema; not a production defect; fix belongs to playwright.config/global-setup (outside T-84 paths), tracked as a follow-up.

## T-95 WWW route Log System module (2026-11-05)

- T-85 run b95ddaf63 (clean tree 03fa5ef) failed ops.test.ts "maps each page.tsx/route.ts": `/api/internal/www-redirect` (added by T-82, HTTP-33) had no ROUTE_PREFIXES entry; T-82 verification missed it because it never ran the full DB suite. Fixed by mapping it to module `api.www` → HTTP-33 (no exemption). ops.test.ts 7/7, typecheck clean. Same T-85 run: two notify.test.ts cases timed out at 20 s under load 6–7 from another project; isolation rerun pending, not classified as flaky. T-85 is NOT green; pushed main does not yet carry full verification.

## T-96 security upgrade (2026-11-05)

- GitHub CI run 41968197087 (push of df04f49) failed the production audit: next critical RCE x2 + high Server Actions DoS (<=16.4.0), zod high (<4.6.6), vite high (8.3.0-8.3.2 via vitest peer). Upgraded next/eslint-config-next 16.4.5, zod 4.6.7, vite override 8.3.5. Prod audit now 1 moderate (exit 0 at high). Full verify be1f96845: DB 1427/1427, build ok, E2E 259 passed / 2 skipped / 2 failed (t52 duplicate submit, 320+desktop) — a T-82 regression (CSRF binding uses ownsOpenCart, so the second concurrent submit of a just-ordered cart is refused instead of replaying idempotently; data stays correct: one order, one attribution), tracked as T-97; host-mode and verify:docker green on 16.4.5. Review 3ef33d6b ACCEPT WITH NOTES. T-85 remains not green until T-97 is fixed and the full run is repeated.

## T-97 idempotent duplicate checkout submit (2026-11-05)

- Regression from T-82 found by the full run be1f96845 (t52 duplicate submit, 320+desktop): the cart CSRF binding follows the live open cart, so the second in-flight submit of one rendered form after the order closed the cart was refused and the buyer saw "Keranjang kosong" (data stayed correct: one order, one attribution). Fix: requireCartCsrf(..., { idempotentCheckout: true }) in submitCheckout only; replay accepted iff same-origin + MAC of this exact cart + existing order for (store, cart, idempotencyKey). Evidence bb084acf1 (40/40 at 320+desktop, DB 37/37); mutations M1/M2/M3 detected and restored (bc216343e, b29a1201b; artifacts t97-mutation/). Review 976a47cb ACCEPT WITH NOTES. T-82 verification gap: its runs never included t52; T-85 full run remains the gate.

## T-98 window-aligned limiter tests (2026-11-05)

- T-85 rerun bd192aaff at 7c76402: DB 1427/1428 — checkout2 per-phone limit test let the 11th order through once; verify:docker green; build/E2E not reached. Not reproduced in 5 isolated runs or 2 near-boundary starts (cause unproven). Test aligned to a fresh database window before counting (freshDbWindow), 90 s timeout; near-boundary x3 pass, off-by-one limit mutant fails, 12/12 restored. Test-only change.

## T-99 access-evidence fingerprints (2026-11-05)

- T-85 GREEN locally at 141e030 (run b89148283: DB 1428/1428, build, E2E 261 passed / 2 skipped / 0 failed, verify:docker with worker). GitHub CI 42001611408 for the same commit failed t63-accounts:108: consoleAccessEvents scrubbed the 16-hex account-search fingerprint whenever it contained 8+ digits. Fixed by showing UUIDs and hex fingerprints verbatim (isOpaqueId); deterministic regression test fails on the old code, passes on the fix (57/57).

## Session checkpoint (2026-11-05, owner paused)

- main = origin/main = daef65b (T-80..T-84, T-95..T-99 pushed). T-85 GREEN locally at 141e030 (b89148283). GitHub CI 42009751259 on daef65b: audit PASS, DB 76/76, build PASS, cancelled at E2E 206/263 by timeout-minutes 30; content.spec:44 and feeds.spec:48 failed at mobile-320 only, cause unknown (no error text: job cancelled before the reporter summary and artifact upload). Next: T-100 (docs/TASKS.md). Owner decisions open: Mengantar Partner Secret rotation, sandbox path, public visibility, evidence PNGs, worktree pruning. Local servers started by this session: none left running.

## T-114 structure tidy and decision coverage (2026-11-15, documents only, not committed)

- Owner approved the proposed layout (`docs/reviews/2026-11-15-t114-structure-inventory.md`). Moved with `git mv`: ADR-0001..0012 to `docs/adr/`, `BRIEF-M1.md` and `docs/mockups/` to `docs/archive/`; ADR-0013..0016 (untracked) moved with `mv`. `RUNBOOK.md`, `DEPLOY-COOLIFY.md`, `DEMO.md` kept in `docs/`: their paths are cited in `apps/web/Dockerfile`, `.github/workflows/ci.yml`, `scripts/db-backup.sh`, code comments and migrations 0007 and 0011.
- Links rewritten in 20 Markdown files by resolving each relative link against the old location; `docs/check-spec.py` now also reads `adr/*.md`; `.gitignore` gains `.pi/`; `AGENTS.md` layout row updated and the M2 track table moved to `docs/archive/AGENTS-m2-tracks.md`; `STATUS.md` reduced to the current state with history in `docs/archive/STATUS-history-2026-11-05.md`.
- Decisions: D-33 recorded (AutoLaris without IP allow-list per owner statement, proof retention 90 days, privacy working position, starting rate limits in doc 16). Tasks: open-task index added, 23 older open tasks given a direction note, T-116 to T-121 added.
- Checks run: `python3 docs/check-spec.py` PASS (50 paths, 63 operations, file links incl. `adr/`); `pnpm map:check` ok (103 route files, 125 rows); link scan over every Markdown file: 0 broken (one literal placeholder target named "link" in a dated review). No application code, test or migration changed; lint, typecheck, tests and E2E were not run.

## T-100 CI timeout and three E2E failures (2026-11-15, local only, uncommitted)

- Where: branch `task/t100-ci`, worktree `../bukalaris-wt/t100-ci`, from `938138b`. Files: `.github/workflows/ci.yml`, `apps/web/src/app/globals.css`, `apps/web/src/app/(seller)/seller/marketing/page.tsx`, `apps/web/e2e/catalog.spec.ts`.
- Evidence read: CI runs 42020996371 (cancelled at 30 minutes, test 190 of 263) and 41992056535 (E2E finished, error text printed).
- Findings: (a) the job needs about 40 minutes, the limit was 30; (b) `content.spec.ts:44` and `feeds.spec.ts:48` overflow by 1 px and 4 px at 320 px because the runner's sans-serif is wider than the local font; (c) `catalog.spec.ts:6` recorded the sign-in 429 that the login helper tolerates.
- Changes: timeout 60 minutes and trace upload also on a cancelled job; `overflow-wrap: anywhere` on `.prose-lite`; `flex-wrap` on the marketing card header; sign in before attaching the console listeners.
- Commands (CI variables, no `.env`, databases `bukalaris_t100*` on the compose container): `pnpm build`; `playwright test --project=mobile-320 --project=desktop content.spec.ts:44 feeds.spec.ts:48` with a temporary forced `"DejaVu Sans"`: 2 failed before the fix (overflow 1 and 4), 4 passed after; `pnpm verify`: lint, typecheck, DB 1429/1429, build, E2E 260 passed / 2 skipped / 1 failed (`catalog.spec.ts:6`, 429); forced-limit check of `catalog.spec.ts:6`: old order fails, new order passes; `pnpm lint` and `pnpm typecheck` pass after the last change.
- Open: the full suite was not re-run after the catalog fix; no CI run yet (needs commit and push by owner decision); the `image` job has never run on GitHub. `chromium_headless_shell-1243` was downloaded to the user Playwright cache for this run.
- Later on 2026-11-15, on the owner's instruction: committed as `457662f`, pushed as branch `task/t100-ci`, pull request #1; CI run 43709386002 started. Result not yet recorded.
- 2026-11-16: pull request #1 merged to `main` by rebase as `2b4d0a4` (owner: "lanjutkan"). CI run 43740385003 on `main`: attempt 1 failed `auth-csrf.spec.ts:123` [desktop] by a 90 s timeout (page stuck on the product page after a no-JS add-to-cart click; no server error; 260 passed, 2 skipped); 8 local repetitions of `auth-csrf.spec.ts` on desktop passed 88/88; attempt 2 (failed job re-run) green, `verify` and `image`. T-100 Done; the intermittent test is T-123.

## T-102 two root domains in host dispatch (2026-11-16, local only)

- Where: branch `task/t102-two-roots`, worktree `../bukalaris-wt/t102-two-roots`, from `2b4d0a4`. Report: `docs/tracks/t102-two-roots.md`.
- Changes: `packages/db/src/platform/host.ts` (two roots, `store_apex`, `redirectOriginForHost`), `apps/web/src/proxy.ts`, `apps/web/src/lib/{auth,auth-csrf,security-headers}.ts`, the internal apex-redirect route, `.env.example`, docs 08 and DEPLOY-COOLIFY; tests `packages/db/test/host.test.ts`, `apps/web/e2e/host-mode-two-root.spec.ts`.
- Commands (CI variables, databases `bukalaris_t102*`): host unit files 133/133; unit mutations (3) each failed a named test and were reverted; E2E host-mode project 39/39 before review fixes; browser mutations (2) failed both browser cases, control 4/4; `pnpm verify` after the review fixes: system map ok, lint, typecheck, DB 1437/1437, build, E2E 265 passed / 2 skipped.
- Review: independent agent, no blocker; fixed the prototype-key lookup (500 instead of 404 for `constructor.<root>`), the store-root fallback, two evidence gaps; documented the root-nesting constraint.
- Open: T-103 (checkout and links on the store host) builds on this branch.

## Merges of 2026-11-16 (T-122, T-102, T-104, T-123, T-124, T-103)

- Owner instruction: "lanjutkan, nanti commit push semua". Each task went to `main` through its own pull request, merged by rebase after green CI (`verify` and `image`): #2 T-122 (`a78010c`), #3 T-102 (`8984446`, plus `49fcc7d` removing a conflict marker the rebase left in this file), #6 T-104 (`61ee430`), #4 T-123, #5 T-124, #7 T-103 (`b354506`).
- T-104 seller provider accounts (sealed keys, environment, fake connection check): full DB suite 77 files / 1443 tests passed after review; mutations and the confirmation review (the `PROVIDER_CHECK_FAKE` flag now counts only when every surface origin is loopback) in `docs/tracks/t104-provider-accounts.md`.
- T-124: Better Auth 1.7.7 prefers `BETTER_AUTH_SECRETS` over the per-surface `secret`; `createAuth` now refuses the variable. Browser check `host-mode-t124-secrets.spec.ts` (no surface signs in, no session cookie). The first CI run failed the copy guard on a task id in the error text (removed); a re-run failed on the `notify.test.ts` tamper case, fixed in T-123.
- T-123 (Partial): `t68.spec.ts` now waits for the assignment action before the next submit (deterministic reproduction recorded in the task block); `notify.test.ts` tamper case always changes the signature (it stayed valid about 1 run in 64). Unexplained: the no-JS add-to-cart click on `auth-csrf.spec.ts` ("element is not stable") and the `content.spec.ts` settings save.
- T-103 checkout, order status and refund on the store's own host: independent review (one major: suspended store lost its order-status and refund page; minors: untested own-store gates, cart not bound to the host's store) fixed, four mutations each failed a named test (`docs/tracks/t103-store-host-checkout.md`). Local `pnpm verify` exit 0 after the fixes (counts lost: a parallel stream overwrote the shared log file; last counted run before the fixes DB 1456/1456, E2E 270 passed / 2 skipped). After the rebase onto `main`: `map:check`, lint and typecheck passed; CI on pull request #7 green (`verify` 32 min).
- Open: T-105 and T-106 in their worktrees; the T-106 migration takes the number after T-105's when both are merged.

## Merges of 2026-11-16, second batch (T-105, T-106, T-125, T-123)

- #9 T-105 Mengantar on the seller's own key (`ecfa2c3`): independent review (2 major, 8 minor) and confirmation review follow-ups fixed; 20 mutations in `docs/tracks/t105-mengantar-seller-key.md`. Local `pnpm verify`: DB 1467, E2E 273 passed / 4 skipped. After the rebase onto `main` (one import conflict on the checkout page, T-103 `checkoutCart` kept): `map:check`, lint, typecheck pass; CI green (`verify` 38 min).
- #10 T-106 AutoLaris on the seller's own key (`9602bfa`, `f6a1fb3`): independent review (3 major, 9 minor, 4 nit) and confirmation review fixed; rebased on T-105, migration regenerated as `0020` (duplicate four-eyes seed removed), proven on a populated dev copy (6 stores, 64 orders, counts unchanged, no unvalidated constraint). Local `pnpm verify` after integration: DB 1509; E2E 285 passed, 1 failed (live TikTok pixel CSP violation, became T-125). CI: first run failed `auth-csrf.spec.ts:307` (T-123 occurrence 6), re-run green.
- #11 T-125: `signals.spec.ts` left `toko-a`'s pixels on, so later specs loaded the real provider scripts. Fix: `afterAll` switches them off; Chromium `--host-resolver-rules` keep the provider hosts unresolvable. The first CI run of the resolver rule alone failed `catalog.spec.ts` on console errors, which exposed the root cause. Mutations recorded in the T-125 block.
- #12 T-123: Playwright 1.63 retries a "not stable" click with in-page `setTimeout`, which Chromium never runs with JavaScript disabled; the click then hangs until the test timeout (CI call log of occurrence 6, reproduced 4/4). JS-free submits now use focus + Enter (`activateNoJs`). Local: `auth-csrf.spec.ts` `--repeat-each 5` 110 passed, host-mode specs `--repeat-each 3` 84 passed.
- Evidence: the six `host-mode-t103-two-root-*` screenshots of T-103 (store-host checkout, confirmation, order status at 320 and 1280 px) are added, taken by the T-125 run.
- Open: T-115 built (`pnpm verify` exit 0, DB 1501, E2E 284 passed / 6 skipped), in independent review; T-107 in progress.

## T-126 secret hardening (2026-11-23, local only)

- AES-GCM decryption in `storefront/signals.ts` and `tax/seal.ts` pins the 16-byte tag (Node 24 accepted a 4-byte prefix of the real tag); `ORDER_LINK_SECRET` no longer falls back to `BETTER_AUTH_SECRET`, the worker refuses to start without it and a production web server answers 500. Details, tests and mutations: `docs/TASKS.md` T-126.
- Commands on this device (no Docker, no Postgres server): `pnpm map:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, a Node script over the real modules (plus the mutations), worker and `server.js` runs without the variable. The database tests and E2E run on the pull request CI.
- Repository setting (owner approved 2026-11-23): `main` is protected: pull request required (no required review), required checks `verify` and `image` from GitHub Actions, not strict, admins included, no force push or deletion.

## Merges of 2026-11-23 (T-115, T-126)

- #14 T-115 Mengantar account lock, dedicated-account check and parcel sync: `main` merged into the branch (only the `docs/TASKS.md` index conflicted), squash-merged as `d653eec`. CI run 45052286100: system map ok (107 route files, 130 rows), DB 80 files / 1531 tests, E2E 292 passed / 6 skipped, `verify:docker` healthy (84/84 policies). This full run after the review fixes is the verification the WIP commit `f6e337e` lacked.
- #16 T-126 secret hardening, squash-merged as `b3169e4`. CI run 45055233196: DB 79 files / 1511 tests, E2E 291 passed / 4 skipped, image ok (based on `ccd9036`; T-115 touches none of its files, and the T-107 branch now runs both together).
- T-107 (draft #15): `main` merged twice (after T-115, after T-126), migration renumbered `0022` (generated part identical to the old `0021` draft, hand-written section unchanged), conflicts listed in its track report. Waiting for CI and for the review record of its WIP fixes.
- T-126 independent review (agy, read-only; Codex 401, Claude weekly limit): APPROVE; the low finding on the untested `verifyOrderLink` path is fixed here (`notify.test.ts`).
- Note: `ccd9036` (Records, 2026-11-16) reached `main` without a CI run on its push (GitHub 502 day, PR #13 closed); the T-115 run above covers it.

## Merge of 2026-11-23 (T-107)

- #15 T-107 money boundary, squash-merged as `3fc617a`. Integrated onto T-115 and T-126 by merging `main` into the branch (no force push); migration regenerated as `0022`. Two CI runs after the integration failed on fixtures that predated the other task's rules (47 DB tests, then 7 E2E): fixtures and specs fixed, no application change; `t115.spec.ts` step 7 no longer races the scheduled account scan. Review of 2026-11-16 committed by the owner (`docs/reviews/2026-11-16-t107-independent-review.md`); M3 (two rules for seller-held money) fixed by removing T-115's interim `sellerHeldMoney`, with a named test and a mutation. Populated-copy proof of `0022` on the seeded dev database. CI run 45072836271: system map ok (107 route files, 130 rows), DB 81 files / 1548 tests, E2E 297 passed / 6 skipped, `verify:docker` healthy (85/85 policies).
- Local loop on this device: Postgres 18.6 unpacked from the Ubuntu archive (no Docker) and Playwright Chromium in the user cache; CI stays the authority (Postgres 17).
- Known intermittents seen on the way, unrelated to T-107 and green on re-run or locally: `[mobile-320] checkout2.spec.ts:150` (form reset under load, recorded by T-106) and `[mobile-320] auth-csrf.spec.ts:469` (T82 forged token, recorded by T-115; 8/8 locally).


## Merge of 2026-11-23 (T-113)

- #19 T-113 bank transfer to the seller's own bank account, squash-merged as `c336452`: migration `0023` (five tables, guards for the account list, the proof and the paid rule, `store_money_mode` counts bank accounts, D-36), services `payments/bank-transfer.ts`, private proof store `payments/proof-store.ts` (`PRIVATE_MEDIA_DIR`), checkout option, confirmation and order-status instruction, proof upload and downloads (HTTP-34, HTTP-35), seller review and confirmation, expiry sweep, 90-day proof-file retention. Independent review by `agy` in three parts (Codex 401, Claude weekly limit): every finding handled, confirmation review APPROVE. Mutations M1 to M4 and R1, R2 each failed a named test. Populated-copy proof of `0023`. CI run 45116778288: system map ok (109 route files, 132 rows), DB 82 files / 1560 tests, E2E 299 passed / 6 skipped, `verify:docker` healthy (90/90 policies).
- The intermittent `auth-csrf.spec.ts:469` (T82) is fixed at its cause: the client re-render after the capture action restored the rendered CSRF token between the test's forge and its click (logged in 8 of 12 local runs); the test forges in a window capture-phase submit listener. 12/12 locally, green in CI.

## Merge of 2026-11-23 (T-116)

- #21 T-116 seller terms, notices and privacy statements, squash-merged as `49fb363`: migration `0024` (`seller_terms_version` v1 seeded as draft, `seller_terms_review`, `store_terms_acceptance` under FORCE RLS and append-only owner-membership guard), services `platform/terms.ts` gating `saveProviderKey`, `addBankAccount` and both T-105 / T-106 production switches (until an adviser review is recorded), UI terms acceptance on SC-32, provider-copy notice on SC-24, shipping-money notice on SC-22, settings notice on SC-10, and payee notice naming the store on checkout, confirmation and `/o/[token]`. Independent review (`agy`, read-only): APPROVE (3 minors fixed). Mutations M1–M3 each failed a named test; populated-copy proof of `0024`. CI run 45134272388: system map ok (109 route files, 132 rows), DB 83 files / 1565 tests, E2E 301 passed / 6 skipped, `verify:docker` healthy.

## Merge of 2026-11-23 (T-111)

- #23 T-111 product kind and checkout rules for digital and mixed orders, squash-merged as `c729a29`: migration `0025` (`product.kind`, `variant.track_stock` + nullable `weight_grams`, `order_line.{product_kind,track_stock}`, `order.{has_physical,has_digital}` + nullable shipping columns when `!has_physical`, `product_kind_guard`, `variant_kind_guard`, updated `shipping_snapshot_guard`, `order_status_guard` and `order_seller_payment_guard`), physical-only shipping weight & free-shipping thresholds, COD refusal & mandatory e-mail for digital lines, ADR-0016 decision 21 activation gate, digital-only completion on payment while mixed follows the parcel, catalog feed exclusion, and UI updates without shipping blocks (seller products, storefront PDP/cart/LP, checkout, confirmation, `/o/[token]`, seller order detail). Independent review (`agy`, read-only, 3-part initial CHANGES REQUIRED -> all blockers/majors/minors fixed -> 2-part confirmation APPROVE). Mutations M1–M3 each failed a named test; populated-copy proof of `0025`. First CI run caught keyboard Tab order in `e2e/ui.spec.ts` for the new kind/quota fields (fixed). Final CI run 45157072288: system map ok (109 route files, 132 rows), DB 84 files / 1571 tests (all existing physical suites unchanged), E2E 303 passed / 6 skipped, `verify:docker` healthy.

## Merge of 2026-11-23 (T-112)

- #26 T-112 access links, grants and digital delivery, squash-merged as `2b45187`: migration `0026` (`product_access_item` capped at 10 per product under a product lock, `product_access_note`, `digital_grant` created only in the settlement transaction, idempotent on `(store_id, order_id, variant_id)`, revoked rows frozen, demo-only deletes; affiliate hold/void in an AFTER trigger; `store.digital_grant_expiry_days`; FORCE RLS, isolation registry, T-59 GRANT block), services `seller/commerce/digital.ts` (HTTPS-only normalized URLs, no outbound fetch, raw URL never audited; single buyer reader `resolveOrderDigitalGrants` fail-closed on `RL-ACCESS-OPEN`), SC-03 link/note forms, SC-13 extend/revoke, `/o/<token>` delivery (`noopener noreferrer nofollow`, `no-referrer`, plain-text note), reserved `member-area/` paths 404 on every host (case-insensitive). CI run 45170321675: system map ok, DB 85 files / 1576 tests, E2E 305 passed / 6 skipped, image ok. Review, mutations M1–M3 and populated-copy proof: `docs/tracks/t112-digital-delivery.md`.

## T-117 setup checklist + new-store shipping gate (task/t117-setup-checklist, 2026-11-23)

- Migration `0027_t117_setup_gate`: `store.legacy_platform_shipping` (fail-closed default false; backfill true for every pre-existing store, D-37). Not in the app role's `appColumns`; platform keeps table UPDATE — no t59-contract regeneration needed.
- Activation gate (`assertCanActivate`): physical products now need a ready own Mengantar account when `seller_owned` OR non-legacy. Checklist: pure `setupChecklist` + `sellerSetupChecklist` (`payments/setup-checklist.ts`), owner-only card on SC-01, RUNBOOK AutoLaris profile-request procedure.
- Fixtures set the flag through the platform executor (makeStore `{legacy}`, seed, seed-demo, e2e `seedFixtureStore`); rls-contract probe store flagged. No exported service writes it.
- Evidence: `packages/db/test/t117-setup-checklist.test.ts` (832-case table + walk + gate + hygiene), `apps/web/e2e/t117.spec.ts`, `docs/evidence/m1/{mobile-320,desktop}-t117-*.png`, `docs/tracks/t117-setup-checklist.md`. Mutations M1–M3 each failed a named test. Independent review (2026-11-25, CHANGES REQUIRED) fixed: lock lines filtered by what is already activatable, one shared activation predicate for gate and checklist, legacy-store warning, staff/moved-store/app-role tests, full 32-subset table, RUNBOOK decision numbers; mutations MA–MC each failed a named test; populated-copy proof redone on a pre-0027 copy of the dev database (22 → 28 migrations, 6/6 stores legacy, 55 products unchanged, 0 unvalidated constraints).

## T-115 status-sheet follow-up (task/t115-status-sheet, 2026-11-25)

- Read the official Order Status Reference Sheet (linked from the Mengantar webhook page) and mapped its middle-mile categories to `in_transit` and its return-leg categories to `returning` in `shipping/parcel-state.ts`; problem categories stay raw on purpose. Closes the last open Done-when item of T-115. Test 21/21, DB suite 86 files / 1585 passed, one mutation failed the named test. Snapshot table in `docs/tracks/t115-mengantar-lock.md`.

## Merge of 2026-11-25 (T-117 and the T-115 follow-up)

- #28 T-117 seller setup checklist and the new-store shipping gate, squash-merged as `ebbf546` (the first branch was rebased onto `main` and pushed as `task/t117-setup-checklist-r2`; no force push): migration `0027` (`store.legacy_platform_shipping`), one activation predicate for the catalog gate and the checklist, the owner-only "Persiapan toko" card with lock lines limited to what is still closed and a warning for legacy platform-held stores, RUNBOOK AutoLaris profile request. CI run 45584640216: system map ok (109 route files, 132 rows), DB 86 files / 1585 tests, E2E 309 passed / 6 skipped, image ok.
- Docs: the Seller Storefront and Checkout rows of the platform host table in `docs/04-SYSTEM-ARCHITECTURE.md` now state the built model (`<slug>.bukalaris.id`, checkout on the store host; T-102/T-103) instead of the single-root hosts under a direction note.
- #29 T-115 status-sheet follow-up squash-merged as `c4ca751`; CI run 45597138059: DB 86 files / 1585 tests, E2E 309 passed / 6 skipped, image ok. T-115 is Done.

## T-108 affiliate membership + commission as a seller obligation (task/t108-affiliate-membership, 2026-11-25)

- Migration `0028_t108_affiliate_membership`: `affiliate_membership` and `affiliate_commission` (store policy, FORCE RLS), `affiliate_seller_policy.auto_approve`; bounds 100–5000 bps; definer `affiliate_apply`, `affiliate_own_memberships`, `affiliate_own_commissions`; guards for membership and obligation; resolver, code check, attribution writer, attribution guard and the deferred financial check replaced (active membership required, no test order, no deduction from the sale in either money mode); order-status trigger stamps delivery and voids before delivery; T-112 grant trigger moved onto the obligation; demo reset extended. Decisions not settled by ADR-0015 in D-38.
- Services `affiliate/membership.ts` (apply with RL-AFF-STORE-APPLY, review, C-A4 projection, own reads), JOB-38 `affiliate.commission.release`, checkout plan without deduction, C-A3 registration; registry +2 tables / +6 definer functions, T-59 GRANT block +2 lines.
- Evidence and verification: `docs/tracks/t108-affiliate-membership.md`.
- Review follow-up (2026-11-25, rebased on `origin/main` `ebbf546`): owner-delegated D-38 A to D — no void after delivery (T-112 grant trigger dropped, guard refuses it), the store default applies to every product (an offer is the override or an exclusion; `affiliate_line_rate` redefined, `effectiveOfferRate` mirrored, SQL/TS parity test), affiliate accounts only after e-mail verification and `active` (column default `active`), legacy deducted attributions recorded as a ceiling; `system:` reviewer reserved to auto-approval; suspension-vs-checkout race test on two connections; deduction helper deleted. Mutations MA, MB; populated-copy proof redone from a `0027` database. Details and counts in the track report.

## T-123: checkout2 rate-limit intermittent explained (task/t123-rate-window, 2026-11-25)

- `checkout2.spec.ts:150` failed when its six submits crossed a clock-minute boundary of the fixed 60 s `orderCart` window, letting the sixth place an order (CI run 45610573281). Reproduced by forcing the burst to start at second 59.3; fixed in the spec by starting the burst inside one window; the forced start then passes on desktop and mobile-320. No application change.

## Merge of 2026-11-25 (T-108)

- #31 T-108 affiliate membership per store and the seller's commission obligation, squash-merged as `f3ab89c`: migration `0028` (`affiliate_membership`, `affiliate_commission`, per-store auto-approve, attribution only with an active membership, no deduction from the seller's sale in either money mode, JOB-38 payable release, no void after delivery, store default rate on every published product with offers as override or exclusion, affiliate accounts only after e-mail verification, offer-insert lock). Two independent reviews (CHANGES REQUIRED → fixed; confirmation APPROVE → remaining items fixed); mutations M1–M3b, MA–ME each failed a named test; populated-copy proof of `0028`. CI run 45610573281: the first attempt failed only `checkout2.spec.ts:150` (explained below as T-123), the re-run was green: DB 87 files / 1606 tests, E2E 309 passed / 6 skipped, image ok.

## T-109 affiliate payment records, shared statement and arrears (task/t109-affiliate-payments, 2026-11-25)

- Migration `0029_t109_affiliate_payments`: immutable `affiliate_payment` (typed bank data, reversal records), `affiliate_payment_item` (sum checked at COMMIT, single coverage under a row lock), `affiliate_correction` (applied to the next payment), `affiliate_payment_response` (confirm or dispute per payment), `affiliate_programme_freeze`, versioned `affiliate_terms_version` + `affiliate_terms_acceptance`, `affiliate_bank_account` (fresh step-up, audit, e-mail notice); `affiliate_commission.payment_id`, `affiliate_membership.notice_version`, `affiliate_policy.arrears_days`; commission and membership guards, apply, resolver, code check and attribution guard replaced (paid / confirmed / disputed states; frozen programme); one statement function set for both sides; payee-account function; demo reset extended. Capabilities: seller `affiliate.payments.manage`, console `affiliate.arrears.read`, `affiliate.programme.freeze`. Decisions D-39 (owner-delegated).
- Services `affiliate/payments.ts`, `affiliate/terms.ts`, `ops/affiliate-arrears.ts`; terms acceptance before opening a programme, notice version on applying. Registry +8 tables / +14 definer functions, T-59 GRANT block +9 lines.
- Evidence and verification: `docs/tracks/t109-affiliate-payments.md`.
- Review follow-up (independent review of `bcacdd9`, CHANGES REQUIRED; decisions owner-delegated, D-39 "Review follow-up"): M-1 sum check also per item row (constraint trigger) and an exact same-transaction rule (`xmin` = current transaction id); A net arrears (overdue AND payable + open corrections > 0; queue shows corrections and net); B payment recording allowed while billing is read-only; C/D payee bank-detail visibility; E draft terms as a release gate; F freeze and approval serialise on the programme row; nits (owner-only recorder, no correction on a reversed payment, docs). `0029` revised in place (unmerged). Mutations M1–M5, populated-copy proof redone; counts in the track report.

## Merge of 2026-11-30 (T-123 checkout2 window, T-109)

- #32 T-123 `checkout2.spec.ts:150` rate-window fix (spec only) and the T-108 merge records, squash-merged as `b54a496`.
- #33 T-109 affiliate payment records, shared statement, arrears and the frozen programme, squash-merged as `bb0f3af`: migration `0029`. The branch was built on the T-108 branch before its squash merge; `main` was merged in (no rebase, no force push) and the non-records diff stayed byte-identical (same `git diff` hash before and after). Local after the merge: `map:check`, lint, typecheck clean. CI run 46370240623: DB 88 files / 1625 tests, E2E 309 passed / 6 skipped, image ok. T-109 is Done; next T-110.
- Merged worktrees removed with `git worktree remove` (no force; each clean, its pull request merged); local branches kept.

## T-110 affiliate screens: seller, affiliate portal and Owner console queue (task/t110-affiliate-screens, 2026-12-01)

- Built Seller Admin `SC-30` (`/seller/affiliates`, `/seller/affiliates/[affiliateId]`), Affiliate Portal `AF-01`/`AF-03`/`AF-06`/`AF-09`/`AF-11` (`/affiliate`, `/affiliate/links`, `/affiliate/profile`, `/affiliate/login`, `/affiliate/apply`, `/affiliate/apply/verify/[token]`), and Owner console `SA-55` (`/admin/affiliates/arrears`, registered in `ops/console-routes.ts` and `LOCAL_SEED_OPERATOR_CAPABILITIES`). No new migration (uses `0028` and `0029`).
- Added signup/verification, directory, terms/freeze status, own-codes and arrears helpers in `packages/db/src/{affiliate,ops,platform}/`, affiliate session/step-up facades (`RL_AFF_STEPUP` + `refundHit`) in `apps/web/src/lib/`, and ARCH-5 rows in `docs/04-SYSTEM-ARCHITECTURE.md`.
- Independent R3 review (Round 1: CHANGES REQUIRED; Round 2 confirmation: APPROVE): split signup/verification across `bukalaris_app` and `bukalaris_platform` to satisfy `t59-contract.sql` (proven in `rls-contract.test.ts`), deferred `user`/`account` creation until email verification (preventing unverified sign-in, squatting and `23505` races), hashed client IP and checked IP budget before email budget in `RL-AFF-SIGNUP`, hashed passwords lazily, aligned all 7 shared-statement figures + oldest payable age across seller and affiliate views, removed raw error message reflection, switched non-affiliate portal rendering to `affiliateSession()` + `<ShellNotice>`, and changed `SecurityEnrol` completion link to full `<a href>` reload.
- Verification (`heavy-run --lock bukalaris-env`, native Postgres 17.12): `pnpm map:check` (19/19, 118 route files, 140 rows, ok), `check-spec.py` PASS, `pnpm lint` clean, `pnpm typecheck` clean, 9 focused DB suites including `rls-contract.test.ts` and `t110-affiliate-helpers.test.ts` (143/143 passed), `pnpm build` clean, Playwright E2E (`t110`, `host-mode-t110`, `t52`, `t62`, `accounts` — 41/41 passed at `mobile-320`, `desktop`, `host-mode`, with raw HTTP response leakage checks), 12 screenshots under `docs/evidence/m1/*t110*.png`. Full report: `docs/tracks/t110-affiliate-screens.md`.
- Release gate carried forward (D-39 E): programme terms and affiliate notice remain version 1 DRAFT until owner-approved copy is published.

## Merge of 2026-12-01 (T-110)

- #35 T-110 affiliate screens for seller admin, affiliate portal and Owner console, squash-merged as `538a764`: Seller Admin `SC-30`, Affiliate Portal `AF-01`/`AF-03`/`AF-06`/`AF-09`/`AF-11`, Owner console `SA-55` arrears queue & freeze, ARCH-5 rows, DB/contract tests (`rls-contract.test.ts` + `t110-affiliate-helpers.test.ts`), E2E (`t110.spec.ts` + `host-mode-t110.spec.ts`), and 12 rendered screenshots under `docs/evidence/m1/*t110*.png`. First CI run (`46590401676`) passed all DB and T-110 tests and caught `t110.spec.ts` bypassing order-completion sale booking (`missing_sale` in subsequent `t37.spec.ts`); fixed in `31bcb9e` by completing attributed orders via `applyProviderTransition`. Final CI run `46599265293` green: system map ok (118 route files, 140 rows), DB 89 files / 1630 tests, E2E 312 passed / 6 skipped, `verify:docker` healthy (169 tables, 103/103 policies). T-110 is Done; all feature tasks in the 2026-11-14/15 direction work order are merged. Remaining: final doc alignment pass (T-101 + T-114 step 6) and the T-123 `content.spec.ts` intermittent.
- #36 Records: T-110 merged (`b665d6f`). First CI run (`46605630645`) failed on two unrelated E2E test-harness intermittents (`t57.spec.ts:111` loopback `order:ip` 60/600 s exhaustion and `t37.spec.ts:186` TOTP `step = -1` 30 s boundary race — captured for T-123); rerun green (`verify` 51m41s, `image` 1m48s).
- #37 T-123 E2E test-harness stability, squash-merged as `f33faa8` (zero application code changes): worker-scoped Postgres fixture in `apps/web/e2e/helpers.ts` clearing cross-test loopback-IP storefront/checkout `rate_limit` buckets (`order:ip:%`, `cart:ip:%`, `seller-area:ip:%`, `seller-quote:ip:%`, `capture:ip:%`, `resume:ip:%`, `pay-recheck:ip:%`, `proof:ip:%`, `access-open:ip:%`, `voucher:%:ip:%`) unified across all 57 E2E specs while leaving `auth:*`, `autolaris-cb:*`, `aff-*`, `stepup:*`, `order:cart:*`, and `order:phone:*` untouched; `t37.spec.ts` restricted to TOTP `step: 0 | 1` (reproduced `-1` boundary failure via `@better-auth/utils@0.5.0/dist/otp.mjs`); `content.spec.ts` cover-move loop; `t48.spec.ts` SA-07 pagination loop (`"Akun berikutnya"`); `enrolTotpViaApi` 429 wait + fresh TOTP recomputation. Local verification: `map:check`, `lint` (0 warnings), `typecheck`, `build`, `45/45` (`t57`/`checkout2`/`t37`/`content`/`t106`/`t110`/`host-mode-two-root`) + `38/38` (`content` `--repeat-each 3`, `t48`+`t62`+`t63`, `host-mode-t83-rate-limit`). CI run `46628786943` green: `verify` 47m05s, `image` 1m50s. T-123 is Done.

## T-101 final pass & T-114 step 6 — documentation alignment (task/t101-t114-doc-alignment, 2026-12-01)

- Aligned all 24 non-archive active documents (`AGENTS.md`, `docs/README.md`, `docs/CONTEXT-RECORD.md`, `docs/context.json`, `docs/DEMO.md`, `docs/RUNBOOK.md`, `docs/DEPLOY-COOLIFY.md`, `docs/02-PRD.md`..`docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, `docs/openapi.yaml`) plus `STATUS.md`, `docs/TASKS.md` and `BUILD-LOG.md` with D-27..D-39 and the built code of T-102..T-117 and T-126 on `main`. Zero edits to application code, schema, migrations, tests, spec IDs, `docs/adr/`, `docs/archive/`, `docs/tracks/`, `docs/reviews/`, `docs/research/` or `docs/DECISIONS.md`.
- Key alignments: indexed all tables/columns from migrations `0018`..`0029` in `docs/05-DATA-MODEL.md`; updated `ARCH-5` and `UX-*` for `SC-13`/`SC-30`/`SC-32`/`SC-33`/`SC-34`/`SA-55`/`AF-01`/`AF-03`/`AF-06`/`AF-09`/`AF-11` and retired `SA-13`/`AF-04`/`AF-05`; fixed contradictions across `SEC-26` (buyer proof upload `HTTP-34`/`HTTP-35`, `PRIVATE_MEDIA_DIR`, `JOB-02` retention), `DR` (media volumes + D-33 item 1 AutoLaris IP allow-list note), `UX-22` (D-32 C-G1 store-level suspension only, no per-product digital takedown; `SA-07` Mengantar switch vs `payments/seller.ts` AutoLaris follow-up), `UX-23`/tax (D-32 C-A5 → `T-121`), and `16-OBSERVABILITY` (`RL-AFF-STEPUP` TOTP 5/300 s, `RL-AUTOLARIS-CB` 10/10 min, `JOB-37` Mengantar sync vs `JOB-02` proof purge).
- Independent read-only review (`PASS WITH FIXES`: 5 majors — `HTTP-26`/`HTTP-34`/`HTTP-35`, `JOB-02` vs `JOB-37`, TOTP vs password step-up, `SA-07` vs `SA-35` switch attribution, two test filenames — plus 6 minors and 2 nits) → all fixed → confirmation check **PASS**.
- Verification: `python3 docs/check-spec.py` PASS (`50 paths, 63 operations; refs, auth boundaries and local file links`), `pnpm map:check` PASS (`19/19`, `118 route files, 140 current rows (133 Implemented)`), `python3 -m json.tool docs/context.json` ok, 0 broken relative Markdown links across 26 active docs, 0 stray superseded-term hits outside archive/history, `privacy.test.ts` + `t47-shipment-privacy.test.ts` passed 100% and `capabilities.test.ts` doc-sync assertions (`docs/07` Capability catalogue and Four-eyes matrix byte-identical) passed. T-101 and T-114 are Done.

## Merges of 2026-12-03 (T-76, T-77, and T-106 Owner console SA-35 UI)

- #39 T-76 & T-77 runtime DB role identity proof, migration journal guard and fixture provenance, squash-merged as `0614b95`:
  - **T-76 (`SEC-25`):** `packages/db/src/platform/db-identity.ts`, `client.ts`, `worker.ts`, `cleanup.ts`, `apps/web/src/instrumentation.ts`, `lib/boot-proof.ts`, `api/ready/route.ts`, `scripts/verify-docker.sh` (`/api/ready` 200 check), `e2e/ops.spec.ts` (wrong-role boot refusal) & `e2e/security-headers.spec.ts` fix. Proves `current_user === session_user`, non-superuser, and `ROLES` `BYPASSRLS` contract once per pool before any query/transaction/LISTEN/file/notify/largeObject/subscribe; stops web/worker/cleanup on role mismatch without leaking URLs; `/api/ready` stays 503 until proven. Mutation check disabling `!expectedBypassRls && identity.hasBypassRls` failed 3 named tests in `packages/db/test/t76-db-identity.test.ts` before restore.
  - **T-77 (`DEL-2`):** `scripts/check-migrations.mjs` + `.test.mjs` wired into `pnpm migrations:check` and `pnpm verify` (CI); `_provenance` markers added to all 5 Mengantar fixtures under `packages/db/test/fixtures/mengantar/` and enforced by `packages/db/test/t77-fixture-provenance.test.ts`. Both checks proven failing on deliberately broken temp copies.
  - Independent R3 review Round 1 (6 Warnings + 6 Nits fixed) + Round 2 (cross-chunk `Symbol.for` brand fixed) → **PASS**. CI run `47037196876` **first-try GREEN** (`verify` 46m9s, `image` 2m20s). Track report: `docs/tracks/t76-t77-db-guards.md`.
- #40 T-106 follow-up — Owner console AutoLaris controls UI on `SA-35` (`/admin/settings/providers`), squash-merged as `d6b61d9`:
  - Extended `apps/web/src/app/(operator)/admin/settings/providers/{page.tsx,actions.ts}` with capability-gated (`providers.manage`, added to `LOCAL_SEED_OPERATOR_CAPABILITIES`) controls over existing `packages/db/src/payments/seller.ts` services: locked payment channels, append-only versioned fee-rate schedule (strict integer/decimal validation, omitted channels carried forward), AutoLaris sandbox pass recording, and four-eyes `providers.production_on` switch (ON via `SA-28` `/admin/approvals`, OFF single-operator with `ConfirmSubmit`).
  - Local verification: `map:check` 19/19, `lint`, `typecheck`, Vitest (`t62-routes`, `t62-console`, `t106-autolaris-seller-key`) 46/46, `build` 0 warnings, Playwright `e2e/t106-console.spec.ts` (4/4 across `mobile-320` + `desktop`) + `t62.spec.ts` + `capabilities.spec.ts`, visual review of 6 rendered PNGs (`docs/evidence/m1/*t106-console*.png`). Independent R3 review (4 Warnings + 4 Nits fixed) → **PASS**. CI run `47040908748` **first-try GREEN** (`verify` 46m52s, `image` 2m7s). Track report: `docs/tracks/t106-console-autolaris.md`.

## T-78 — scannable QRIS instruction (task/t78-scannable-qris, 2026-12-13)

- Merged first: #42 T-79 local half (`c982e18`, CI `verify` + `image` green); T-79 recorded Partial (production half needs hosting).
- New `apps/web/src/components/qris-code.tsx`: server-rendered SVG QR (`uqr` `encode`, ECC M, 4-module quiet zone, white plate, accessible name with the total, copy fallback in a disclosure) on `/checkout/confirmation`, `/o/<token>` and `/seller/billing` payment panel. Dev deps `jsqr` + `pngjs` for decoding in E2E (`decodeQr` in `e2e/helpers.ts`).
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm build` clean; `playwright test e2e/t49.spec.ts e2e/t50.spec.ts` 12/12 (mobile-320 + desktop) on `bukalaris_t78_e2e`; mutation (`payload.trim()`) failed `t49.spec.ts:41` as expected, then restored.
- Open: no E2E for a QRIS order on an own-account store's `/o/<token>`; real-device scan needs a sandbox payload. Report `docs/tracks/t78-scannable-qris.md`.

## UI/UX review pass and self-review (same branch, 2026-12-13/14)

- Seller Admin nav grouped through `ConsoleNav` (six groups), `StatusBadge` may wrap in narrow table cells, products list price under the title below `sm`, storefront search ids via `useId`, funnel hides step rates above 100%, Owner console log message wraps unbroken strings. Report `docs/tracks/ux-review-2026-12-13.md`.
- Self-review: `QrisCode` no longer throws on an over-long provider payload (RangeError reproduced with 5 000 characters); SVG path merged into horizontal runs. Members-table change reverted after it broke `accounts.spec.ts:68` at 320 px.
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm map:check` clean; full Playwright 316 passed / 1 failed (reverted cause) / 7 skipped; targeted reruns 51/51 and 18/18 after the fixes.
- CI for PR #43 did not start: GitHub Actions refused the job for an account billing problem ("recent account payments have failed or your spending limit needs to be increased"). `main` is protected, so the PR cannot merge until the owner fixes billing.
- CI run 49146847170 (first real run after the repo went public): 312 passed, 3 failed on mobile-320.
  - `dashboard.spec.ts:26` and `t45.spec.ts:110` failed on a 4 px horizontal overflow. The cause is the seller context row: for an account with two stores (owner-b after `content.spec` creates "Toko Baru"), the store name, the new "Lihat toko" link and the switcher form share one non-wrapping row, and the runner's wider fallback font pushes it past 320 px. Locally it fits, so it was reproduced at 296 px with a temporary spec (an extra owner-b membership): without the fix 22 px overflow (the switcher form); with the fix 0. Fix: the context row in `admin-shell.tsx` wraps (`flex-wrap`), and the store name gets `min-w-0`. The temporary spec was removed, because the extra membership would break the isolation specs.
  - `t104.spec.ts:43` timed out after 5 s waiting on the Mengantar key save. The trace shows that POST never answered. This spec and the payments page are untouched by this branch, so it is treated as a CI flake and re-run.

## Hardening batch 1 (task/hardening-batch1, 2026-12-14)

- T-46 review P3: `removeProductMedia` maps the `promo_hub_banner_fk` violation to `DomainError("media_in_use")`. T-68 review: transition event and audit rows store a digest and length of the resolution note, not its text.
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm build` clean; Vitest `t46-promotions`, `t68-issues`, `content` 97/97 on `bukalaris_hb1_test`; Playwright `t68`, `t46` 10/10; mutation check: both named tests failed with the fix removed, passed after restore.
- Continued after the self-review (owner: "commit push dan kerjakan rekomendasimu selanjutnya"):
  - T-50: `subscription_invoice_period_uq` (one non-void invoice per store and period, any kind) replaces the two per-kind indexes; `grantComp` refuses `attempt_live`; a comp'd period counts as covered in `ensureSubscriptionInvoice`.
  - T-70: CHECK `store_slug_not_reserved_chk` from `RESERVED_HOST_LABEL_LIST` (migration `0030_t50_t70_review.sql`, generated, no hand-written section).
  - T-62: `shipping.margin` four-eyes found already enforced; recorded only. T-47 closed (no deferred item).
  - T-10: OpenAPI theme enum aligned; Playwright `mobile-480` project and `theme-mobile.spec.ts`.
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm migrations:check` (31 entries), `pnpm build` clean; Vitest `t50-console`, `t50-invoices`, `t50-payments`, `t70-reserved-slug`, `host`, `rls-contract`, `shipping` 143/143 after two test-fixture fixes of my own; Playwright `theme-mobile`, `purchase`, `t50`, `content`, `t46`, `t68` 33/33 (mobile-320, mobile-480, desktop).
- Mutation checks: removing the `grantComp` live-attempt refusal failed the named T-50 test; narrowing the new index to `kind = 'comp'` failed the DB-uniqueness test; dropping the slug CHECK failed both T-70 tests; all restored, 19/19.
- Independent review (separate agent, read-only): no blocker.
  - W1, a comp racing a seller payment: an attempt to lock the subscription row from the seller path failed, because `bukalaris_app` has no UPDATE privilege (28 tests went red), so I reverted it. The worker already refuses to submit for a non-pending invoice; the remaining window is recorded as D-40 item 1.
  - W2 fixed: the theme spec now asserts `[data-theme="mobile"]`.
  - W3 handled by running the full E2E suite (below).
  - N1 fixed: the spec restores the original theme. N2 fixed: a reserved-slug INSERT case was added. N3 recorded as D-40 item 2. N4 (the operator gets no message when the result is `covered`) is left as is.
  - Re-run: 53/53 Vitest.
- Full `playwright test` on `bukalaris_hb1_e2e` after the review fixes (all projects, incl. the new `mobile-480`): 322 passed, 7 skipped, 0 failed (33.3 min); lint and typecheck clean.
- Migration 0030 on populated copies: `bukalaris` dev (6 stores, schema before 0013: applied 0013..0030 cleanly), `bukalaris_uxr` demo (6 stores, at 0029), `bukalaris_t78_e2e` after a full E2E run (4 stores, 3 invoices, at 0029): all `migrations applied`, row counts unchanged.

## Storefront API hardening (task/storefront-api-hardening, 2026-12-14) — T-16/T-19

- `packages/db/src/storefront/idempotency.ts`:
  - `idempotent()` runs the claim, the mutation and the stored response in one store transaction. A duplicate waits up to 5 s (`lock_timeout`), then gets `idempotency_in_progress`.
  - `purgeIdempotency()` (24 h) runs from `cleanup.ts`.
  - RL-STOREFRONT-API helpers on the shared `rate_limit` counter.
- Table `storefront_idempotency` (tenant RLS, isolation registry, `t59-contract.sql` grant line), migration `0031_t16_storefront_api_guard.sql` (generated + `-- =====` RLS/grants section).
- HTTP (`apps/web/src/app/api/storefront/v1/_lib.ts`):
  - `withChannel` counts the channel budget (300 / min) and failed tokens per IP (20 / 10 min). An IP over the failed-token budget gets 429 + `Retry-After` for further failed tokens; a valid token still passes.
  - `replayable()` on createCart and addCartItem (cart id must be a UUID, lower-cased).
  - `Idempotent-Replayed: true` on a replay.
- Docs: `openapi.yaml` `StorefrontIdempotencyKey` (optional) on createCart/addCartItem; docs/16 RL-STOREFRONT-API row; docs/04 HTTP note; D-41; TASKS T-16/T-19 follow-ups.
- Full `@bukalaris/db` Vitest: 93 files, 1653 tests passed.
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm map:check`, `pnpm migrations:check` (32), `python3 docs/check-spec.py`, `pnpm build` clean; Vitest `t16-storefront-api-guard` 8/8; `rls`, `rls-contract`, `channels`, `tenant-isolation` 78/78; Playwright `t16-api-guard`, `channels`, `host-mode` 20/20 (all projects).
- Mutation checks (each failed a named test, then restored):
  - no request-digest comparison;
  - no claim (every retry runs);
  - no `lock_timeout`;
  - HTTP: no 429 for a failed token from a blocked IP (`Expected 429, Received 401`).
- Migration 0031 applied to `bukalaris_hb1_populated3` (populated copy at 0030): RLS enabled and forced, grants app `INSERT,SELECT,UPDATE`, platform `DELETE,SELECT`.
- Independent review (separate agent): no blocker. Applied:
  - W1: a valid token is never refused by the IP block.
  - W2: `lock_timeout` 5 s.
  - W3: e2e IPs are randomised and `Retry-After` is read from the 429.
  - W4: the cart id is validated and lower-cased.
  - Nits recorded in D-41: raw-byte digest; peek-then-count burst.
- Still open on T-16: product-list cursor pagination, search, collection filter. On T-19: the IAM-11 revocation policy (owner).

## Review P3 batch (task/p3-review-batch, 2026-12-14) — T-45, T-52, T-57

- T-45 (`seller/commerce/privacy.ts`, `abandoned.ts`):
  - Retention redaction matches only the order's own cart session.
  - `signResumeToken(…, notAfter)` caps the link at the session purge, and `recoveryMessage` states the real number of days.
  - `openWhatsAppRecovery` refuses an emptied or ordered cart (`cart_gone`) before stamping.
- T-52: migration `0032_p3_review_batch.sql` replaces `retention_purge_affiliate_click` with an extra `expires_at <= now()` condition. The existing JOB-27 fixture now ends the attributing click's window (guard lifted for one statement) before the purge.
- T-57: P3s re-assessed and recorded on the task (no code).
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm migrations:check` (32) clean; Vitest `t45-abandoned`, `t52-click`, `privacy` 72/72; full `@bukalaris/db` suite 92 files / 1649 tests; Playwright `t45`, `t52` 26/26 (all projects).
- Mutation checks, each failing its named test, then restored:
  - no expiry condition;
  - retention by contact;
  - no `cart_gone` check;
  - no purge cap on the link.


## T-44 product taxonomy and feed attributes (task/t44-taxonomy, 2026-12-14)

- What changed: migration `0033_t44_product_taxonomy.sql` (shared-read `product_taxonomy` seeded from the committed Google taxonomy 2021-09-21 en-US, 5 595 rows; product `google_category_id/path`, `brand`, `gtin`, `mpn`, `gender`, `age_group`; variant `color`, `size`; registry entry and t59-contract grant line); `seller/commerce/taxonomy-seed.ts`, `seller/commerce/taxonomy.ts` (suggester, search, `updateProductFeedAttributes`); feed attributes in `storefront/feeds.ts`; SC-03 "Atribut katalog iklan" with `category-picker.tsx` (shadcn Base UI `Dialog`, added with `shadcn add dialog`), `taxonomy-actions.ts`, variant colour/size on the edit form, labelled history entries. Decisions D-42.
- Commands: `pnpm lint`, `pnpm typecheck`, `pnpm map:check`, `pnpm migrations:check`, `python3 docs/check-spec.py`, `pnpm build` clean. Vitest full db suite 1719/1721 on the first run: `t65-literal-scan` matched "taxonomy" as a tax word (regex narrowed to `tax(?!onomy)`, the scan's own vacuity test still passes) and `review-wave3` step-up parallel guesses (4 of 5, timing; passed on rerun, unrelated). After the review fixes: `t44-taxonomy`, `t65-literal-scan`, `review-wave3`, `feeds`, `catalog`, `t111-digital-kind` 105/105. Playwright `t44`, `feeds`, `catalog`, `admin-product`, `content`, `t111`, `t112`, `ui` 32/32 (mobile-320 and desktop); `ui.spec` keyboard walk kept its tab order because colour/size are not on `/new`.
- Mutation checks (each failed a named test, then restored): `identifier_exists` always yes; no GTIN check digit; unknown category accepted; seed without the `IS DISTINCT FROM` guard (every row rewritten); longer-phrase precedence off.
- Migration proof: `bukalaris_t44_pop` = `template bukalaris` (55 products, 89 variants, 10 applied migrations) migrated with `src/migrate.ts` as `bukalaris_owner` to 34 migrations; 5 595 taxonomy rows, no product touched, `bukalaris_app` SELECT only, `bukalaris_platform` SELECT. The FK from `product` is added without `NOT VALID`: the column is new and all NULL.
- Independent review (separate agent): no blocking, security or isolation finding. Fixed: picker focus after the suggestion/clear buttons disappear; one short live status line instead of announcing the list; search errors shown in the dialog; colour/size cleared on digital variants and not offered on `/new`; MPN/colour/size through `plain()` in feeds; category id digits only. Recorded: FK without `NOT VALID` (above), stored path is a snapshot (D-42 item 4).
- Open: Google restricted GTIN prefixes not refused; Storefront API does not expose the attributes; nothing uploaded to Meta/Google.

## T-3 SC-01 custom range and storefront sort (task/t3-ui-batch2, 2026-12-15)

- What changed: `customRange` + `sellerDashboard(scope, Period | range)` (`seller/commerce/dashboard.ts`), `PeriodSwitcher` with a GET date-range form; `PRODUCT_SORTS`/`toProductSort` and `?sort=` on `getPublishedCollection` and `searchPublishedProducts` (`storefront/content.ts`), `_components/sort-form.tsx` on the collection and search pages. D-46.
- Commands: `pnpm typecheck`, `pnpm lint`, `pnpm map:check` clean; Vitest `dashboard`, `content` 21/21; `pnpm build`; Playwright `t3-sort-range`, `dashboard`, `content` on mobile-320 + desktop: first run 12/14 (the new spec's `getByRole("alert")` also matched the Next.js route announcer; selector fixed), rerun `t3-sort-range` 4/4.
- Mutation checks (each failed a named test, then restored): future-day check removed from `customRange` → "refuses malformed, impossible, reversed, future and too-long ranges" failed; `price_asc` ordered descending → "sorts a collection and a search by price or age …" failed.
- Evidence: `docs/evidence/m1/*t3-0[34]*.png` (320 px reviewed: range form and sort control reflow, no horizontal scroll).

## T-17 AU-05 MFA self-service and #46 review follow-ups (task/t17-mfa-selfservice, 2026-12-15)

- What changed: `/account/security` shows the TOTP enrolment as a QR code (`components/qr-svg.tsx`, shared with `QrisCode`), and once MFA is on offers "Buat ulang kode cadangan" and, for a non-staff identity, "Nonaktifkan verifikasi dua langkah" (`mfa-manage.tsx`, `actions.ts`). Both need password + authenticator or backup code; the native Better Auth routes are closed over HTTP by a `before` hook in `lib/auth.ts`; per-user limit `RL-MFA-MANAGE`; audit rows and an e-mail notice on switch-off; `hasStaffIdentity` (`platform/accounts.ts`) with the facade in `lib/context.ts` (pool boundary unchanged). Decisions D-43.
- #46 independent review (separate agent, 2026-12-15): no P1/P2. Fixed P3-1: `openWhatsAppRecovery` refuses (`cart_expiring`, no "WA dibuka" stamp) a session with less than a day before its 30-day purge, where the link would be expired or say "berlaku 1 hari" wrongly. Fixed P3-2: the retention test now puts a contact back on the ordered cart's session and asserts `counts.checkoutSessions = 1`, so it no longer passes without the fix. Nits: the carts action comment names the real link lifetime; the 0032 file name is right, only the #46 commit message said 0031.
- Independent review (separate agent): P1 fixed — `/two-factor/get-totp-uri` handed out the TOTP secret for the password alone (also on `main` before this change), which would have defeated "password + second factor"; now closed with the other two and asserted 404 in `t17.spec`. P3 fixed: a dead `SESSION_NOT_FRESH` branch removed (`/verify-password` does not check freshness in 1.7.7), the comment names the hook, a failing audit/notice after switch-off is logged instead of turning into an error page, a refused CSRF check shows its message on the page. Recorded: `?mfa=off` only changes a notice; no per-account lockout in session mode (D-43 item 2).
- Commands: `pnpm --filter web lint`, `pnpm --filter web typecheck`, `pnpm map:check`, `python3 docs/check-spec.py`, `pnpm build` clean. Vitest `t45-abandoned` 46/46, `t63-staff` + `rls` 69/69 (pool boundary unchanged). Playwright `t17`, `accounts`, `t107` (QRIS through the shared `QrSvg`) 16/16 on mobile-320 and desktop; screenshots `*-t17-0[1-5]-*.png` reviewed (QR at 320 px, regenerated codes, refused and done states, staff view).
- Mutation checks (each failed a named test, then restored): `cart_expiring` guard removed → "a session less than a day before its purge …" failed; `hasStaffIdentity` forced false → "any platform_operator row is a staff identity …" failed; the `before` hook disabled (rebuilt) → `t17.spec` failed with `two-factor/generate-backup-codes` answering 200 to the password alone.

## T-4 OpenAPI parity (task/t4-openapi-parity, 2026-12-15)

- Scope: documentation only (`docs/openapi.yaml`, `docs/09-API-SPECIFICATION.md`, the T-4 Status line of `docs/TASKS.md`); no code changed.
- Route inventory: all 25 `route.ts` files under `apps/web/src/app` re-read against docs/09. No path operation added: HTTP-12, HTTP-15, HTTP-17, HTTP-23, HTTP-26, HTTP-27 and HTTP-32 stay in the docs/09 "Operational handlers (not in OpenAPI)" row by that document's convention; `info.description` now names them and points to docs/09 and ARCH-5.
- Storefront API v1 (HTTP-05..HTTP-11) matched to the handlers and D-41:
  - `x-implemented` of all seven operations: rate limit and token errors, `Idempotency-Key` on `createCart`/`addCartItem`, none on `updateCartItem`/`createCheckoutHandoff`, status codes read from `_lib.ts`.
  - `storefrontToken` scheme: 401 `unauthorized`, 403 `store_unavailable`, RL-STOREFRONT-API 429 with `Retry-After`.
  - New `components.headers.IdempotentReplayed` on the `createCart` 201 and `addCartItem` 200.
  - `addCartItem` had two `parameters` keys; PyYAML kept the last, so the `Idempotency-Key` parameter was silently dropped. Merged; `cart_id` is `format: uuid` there.
  - Quantity `maximum: 99` on `CartItemInput`/`CartItemAdd`; `CartCreate.items` optional with `maxItems: 50`; the handoff request body is not required (the handler does not read it).
- State machines: new component schemas `OrderStatus`, `PaymentAttemptRequestState`, `PaymentAttemptStatus` and `ShipmentStatus` with `x-implemented` and `x-state-machine`. Sources: `orders.ts` `TRANSITIONS`/`applyProviderTransition`, `order_status_guard` (migration 0025), `payments/attempts.ts`, `shipping/fulfillment.ts`, `parcel-state.ts`. The proposed `Order` status fields point to them.
- Commands:
  - `python3 docs/check-spec.py`: PASS, 50 paths, 63 operations.
  - `pnpm map:check`: ok, 118 route files, 140 rows.
  - Strict YAML parses: a PyYAML duplicate-key loader (scratch script) and the transitive `js-yaml` 4.3.2 both pass. No OpenAPI validator is installed in the repository; none was added.
  - `git diff --check`: clean.
- Open (unchanged): Storefront product-list pagination, Seller/Admin HTTP routes, live provider payload schemas, API-1/API-2 acceptance and the ADR-0001..0003 disposition (owner).
- Not fixed, outside this task's paths: the ARCH-5 rows HTTP-05, HTTP-07..HTTP-10 in `docs/04-SYSTEM-ARCHITECTURE.md` still say "no rate limit" / "no HTTP rate limit". The `orders.ts` header comment names migration 0013 for `order_status_guard`; the guard was last redefined in 0025.
- Follow-up in the same branch: ARCH-5 rows HTTP-05 and HTTP-07..HTTP-10 no longer say "no rate limit"; they name `RL-STOREFRONT-API` (T-16, D-41). Parent review spot-checked `ORDER_STATUSES` and `Idempotent-Replayed` against the code; `pnpm map:check`, `python3 docs/check-spec.py`, YAML parse ok.

## T-3 SC-03 product duplicate and stale-save refusal (task/t3-sc03-duplicate, 2026-12-15)

- What changed: `duplicateProduct` and the `expectedUpdatedAt` check in `updateProduct` (`seller/commerce/catalog.ts`); `duplicateProductAction` (image files copied through `lib/media.ts`, removed again on failure) and the hidden `expectedUpdatedAt` field on `/seller/products/[id]`. Decisions D-44.
- Commands: `pnpm --filter web lint`, `pnpm --filter web typecheck`, `pnpm map:check`, `python3 docs/check-spec.py`, `pnpm build` clean. Vitest `t3-sc03`, `catalog`, `content`, `t44-taxonomy`, `t111-digital-kind` 92/92. Playwright `t3-sc03`, `catalog`, `content`, `feeds`, `admin-product`, `ui` on mobile-320 and desktop: 27 passed plus `t3-sc03` on desktop, which first failed twice on its own selectors (the desktop run clicked the mobile run's copy, then met two images with the same alt) and passed after `exact: true` and `.first()`; screenshots `*-t3-0[12]-*.png` reviewed.
- Mutation checks (each failed a named test, then restored): stale check off → "a save rendered before another change is refused …" failed; GTIN copied → "copies the product as a draft … never the slug, GTIN …" failed.

## T-59c app-role GUC paths closed (task/t59c-definer-hardening, 2026-12-15)

- What changed: migration `0034_t59c_definer_hardening.sql` (custom; `audit_log` policy back to the plain store policy, `app_audit_writer()` dropped, `REVOKE ALL ON buyer_identifier FROM bukalaris_app`); registry `audit_log` = plain tenant entry and `buyer_identifier` app privileges empty; `withAuditWriter`/`AUDIT_STORELESS_WRITERS` removed; tests in `rls.test.ts` and `t57-buyer.test.ts` updated. ADR-0005 amendment note, D-45.
- Commands: `tsc --noEmit` (db), Vitest `rls`, `t57-buyer`, `rls-contract` 111/111; `pnpm migrations:check`.
- Mutation checks (each failed a named test, then restored): migration without the REVOKE → "T-59c: the app login reads no buyer identifier at all …" failed; migration without the policy change → "T-59c: no writer setting opens a store-less row …" and the registry shape test failed.
- Migration proof: `bukalaris_t59c_pop` = `template bukalaris` (10 applied migrations, 10 audit rows, 55 products) migrated as `bukalaris_owner` with `src/migrate.ts` to 35; audit rows and products kept; `audit_log` WITH CHECK `(store_id = app_store_id())`; no `app_audit_writer`; `bukalaris_app` SELECT on `buyer_identifier` false, on `buyer` true.
- Full Vitest suite 1719/1719 (94 files); `pnpm lint`, `pnpm typecheck`, `pnpm build` clean; Playwright `accounts`, `t57`, `t63`, `privacy`, `auth-csrf`, `t62`, `super-admin` on mobile-320 + desktop 74/74.
- Independent review (separate agent): no P1/P2. P3 fixed: ADR-0005 decision 3 and `docs/tracks/t59-rls.md` still described the writer variant (corrected); the migration now sets `lock_timeout = 5s` before `ALTER POLICY` on `audit_log`. P3 noted, no change: column grants on `buyer_identifier` are already compared by `isolation-catalog.ts`. Outside the change: the platform login still holds UPDATE/DELETE on `audit_log` until the T-59 contract step.

## Checkpoint 2026-12-15 (checkpoint/2026-12-15)

- Merged since 2026-12-14: PR #47 (T-44), #48 (T-17), #49 (T-3 SC-03), #50 (T-4), #51 (T-3 SC-01/sort), #52 (T-59c). CI `verify` + `image` green on each PR; `main` green at the #52 merge (`73a8726`).
- Records: `STATUS.md` item 9 and the next verified action (item 10); `docs/DECISIONS.md` D-43..D-46 put back in number order (text unchanged).
- Checks on `main` after the last merge: `pnpm map:check` ok, `pnpm migrations:check` ok (35 entries), `python3 docs/check-spec.py` PASS, no conflict markers in `BUILD-LOG.md` or `docs/`.
- Local dev stopped after this checkpoint (owner request): compose `db` stopped (volume kept), no dev or E2E server running; snapshot with `dev-freeze`.

## T-16 product-list pagination, search and collection filter (task/t16-product-list-pagination, 2026-12-15)

- Change: `GET /api/storefront/v1/products` returns one page `{items, next_cursor}` (`listPublishedProductPage` in `packages/db/src/storefront/content.ts`): keyset on the product id, `limit` 1..100 (default 25), `cursor`, `q` (the SF-03 search match, LIKE wildcards literal; `matchesText` now shared with `searchPublishedProducts`), `collection` (published collection only, else 404 `not_found`); unknown query keys ignored, invalid values 400 `invalid_query` with `field_errors`. `openapi.yaml` (`listStorefrontProducts` parameters, `PublicProductList.next_cursor`), docs/09, ARCH-5 HTTP-05, D-47, TASKS T-16/T-4.
- Commands: `tsc --noEmit` (db, web), `pnpm lint`, Vitest `content`, `channels`, `tenant-isolation`, `t16-storefront-api-guard`, `catalog` 41/41; `python3 docs/check-spec.py` PASS; `pnpm build`; Playwright `channels`, `t16-api-guard`, `host-mode`, `host-mode-two-root`, `catalog`, `t112` on mobile-320 + desktop 10/10.
- Mutation checks (each failed "content: Storefront API product page (T-16)", then restored): cursor `gt` → `gte`; the published-status filter on the collection lookup removed; next cursor `>` → `>=`.

## T-3 SC-07/SC-08 CMS page drafts and live snapshot (task/t3-cms-page-revisions, 2026-12-15)

- Changed: `page` gains `published_title`, `published_body`, `published_at` (migration `0035`, backfilled from the current text of every published page before the CHECK `page_published_snapshot_chk`: published implies a snapshot, kept after unpublish). The storefront page and its navigation read the snapshot; SC-08 saves drafts, publishes, discards the draft (back to the last published version) and unpublishes explicitly; every SC-08 form carries `expectedUpdatedAt` and a stale save is refused (`stale_edit`, as D-44); inline draft preview; the list marks published pages with unpublished changes. `SubmitButton` shows its pending label only on the pressed button when a form has several. D-48.
- Commands: `tsc --noEmit` (db, web), `pnpm lint`, `pnpm map:check`, `pnpm migrations:check` (36), `python3 docs/check-spec.py`; Vitest `content` 13/13.
- Mutation checks (each failed a named test, then restored): storefront body read from the draft; navigation title read from the draft; stale check removed; unpublish clearing the snapshot.
- Migration proof: `bukalaris_t3pages_pop` = `template bukalaris` (12 pages, 12 published, 35 migrations) migrated as `bukalaris_owner` with `src/migrate.ts` to 36; 12/12 published pages keep title and body in the snapshot; CHECK present; scratch database dropped.
- Playwright `t3-pages`, `content`, `ui` on mobile-320 + desktop 18/18; full Vitest suite 1729/1729 (95 files).
- Independent review (separate agent): 2 P2 fixed: unpublishing cleared the live snapshot, so a half-written draft was all that remained (now kept; discard works after unpublish too); a slug change on a live page took effect on "Simpan draf" while the messages said nothing live changed (the slug stays immediate, the editor now says so and the messages name title and body only). P3 fixed: the form comment, the stale message ("Muat ulang" was not needed: the form already shows the newer version), the pending label on both buttons, the badge wording, a deploy-together note (D-48 item 6); evidence PNGs staged without the rewritten baselines.

## T-50 read-only billing hygiene (task/t50-readonly-hygiene, 2026-12-15)

- What changed: `requireRead` in `platform/scoped.ts` (the role check of `requireCap` without the billing gate) for the reads behind a write capability: `sellerProviderAccounts`, `sellerBankTransfer`, `sellerPaymentPreferences`, `sellerPaymentAttempts`, `sellerProofFile`, `listChannels`, `listInvitations`, `listDestinations`, `destinationHealth`, `feedSettings`, `shippingSync`, `sellerSetupChecklist`. New owner-only capabilities in `BILLING_READ_ONLY_ALLOWED`: `members.remove` (member removal, invitation revoke), `integrations.revoke` (storefront channel revoke, bank-account removal, Mengantar Webhook Secret removal; audited under that capability) and `marketing.revoke` (destination token clear, feed token revoke). `removeProviderKey` stays on `integrations.manage`. D-49; IAM-8 (`docs/07`), ADR-0013 change history, TASKS T-50, `docs/tracks/t50.md`.
- Commands: `tsc --noEmit` (db), `pnpm --filter web typecheck`, `pnpm --filter web lint`, `pnpm map:check`, `python3 docs/check-spec.py`, `pnpm build` clean. Vitest `t50-access` 11/11; full suite 1729/1729 (95 files). Playwright `t50`, `accounts`, `channels`, `t113`, `signals`, `feeds`, `t105`, `t106`, `dashboard`, `t17` on mobile-320 + desktop 44/44 (the past-due test walks 25 Seller Admin screens: HTTP 200, no error page; revokes an invitation; evidence `t50-readonly-revoke`).
- Mutation checks: 12, each failed a named test and was restored (table in `docs/tracks/t50.md`).
- Independent review (separate agent): P2 fixed — removing a provider key while read-only would stop checkout until the store pays (the key could not be added back), so it stays on `integrations.manage`. P3s fixed: `revokeFeedToken` and `removeWebhookSecret` were missed removal paths; audit rows named the old capability; tests did not cover staff, a token that was really cleared, step-up without a session, or a 404 that would pass a heading check; `sellerSetupChecklist` was still gated; IAM-8 and ADR-0013 were stale. Not decided here: affiliate block/suspend and the other duties BILL-7 still refuses while unpaid (owner, backlog B4).

## T-44 restricted GTIN ranges refused (task/t44-gtin-restricted, 2026-12-15)

- Changed: `updateProductFeedAttributes` refuses a GTIN in Google's restricted-circulation (02, 04, 2) or coupon (05, 98, 99) ranges, read in the GTIN-13 form (`gtinRestricted`, `packages/db/src/seller/commerce/taxonomy.ts`). Source: Google Merchant Center help 6324461, 160161, 12469034, read 2026-12-15 (no per-length rule; the two coupon lists differ and the union is refused). D-42 item 3 and the T-44 open line updated.
- Commands: `tsc --noEmit` (db), `pnpm --filter web typecheck`, `pnpm --filter web lint`, `pnpm build` clean. Vitest `t44-taxonomy`, `t3-sc03`, `feeds`, `catalog` 86/86 (the only GTIN literal in other fixtures, `4006381333931`, is outside the refused ranges); Playwright `t44`, `feeds` on mobile-320 + desktop 6/6. The full suite runs in CI.
- Mutation checks (each failed a named test, then restored): the save check removed (the product save resolved); the prefix read on the raw digits (UPC `2…`/`4…` and GTIN-14 not caught); the coupon ranges dropped.

## T-116 Owner console seller-terms form (task/t116-terms-console-form, 2026-12-15)

- What changed: `/admin/settings` (SA-34) gains a "Syarat penjual" section: the current version and its review state, a form recording the adviser review (name, WIB date, note) and a form publishing a new version (title, body, reason), through the audited `recordSellerTermsReview` and `publishSellerTermsVersion`; `consoleSellerTerms` gates the read on `settings.manage`. Services: an identical text is refused (`terms_unchanged`, line breaks normalised first); the form's `baseVersion` refuses a publish over a newer version (`terms_version_stale`); a review is recorded for the current version only, under the same advisory lock as a publish. ARCH-5 SA-34, IAM `settings.manage` row (docs/07), doc 17 test list, TASKS T-116, track note.
- Commands: `tsc --noEmit` (db), `pnpm --filter web typecheck`, `pnpm --filter web lint`, `pnpm map:check`, `pnpm build` clean. Vitest `t116-seller-terms`, `t62-routes`, `t105-mengantar-seller-key`, `t106-autolaris-seller-key` 51/51; Playwright `t116-console`, `t116`, `t62`, `t106-console`, `capabilities` on mobile-320 + desktop 30/30 (evidence `t116c-01-reviewed`, `t116c-02-published`). The full suite runs in CI.
- Mutation checks: 5, each failed a named test and was restored (table in `docs/tracks/t116-seller-terms.md`).
- Independent review (separate agent): two P2 fixed — the form posts CRLF, so the unchanged v1 text slipped past the identical-text guard and would have been republished as v2 (normalised now, tested); a publish over a version published meanwhile was a silent lost update (`baseVersion`). P3 fixed: a review of an older version, the unvalidated `version` query value in the success text, the consequences for the production switches stated before the confirm, long adviser text wrapping at 320 px, the e2e reset no longer deletes acceptances (append-only, never matched), a test for the gated read, ARCH-5/IAM/doc 17 updates. Not fixed: a pending production-ON approval does not name the terms version (TASKS T-116); a failed server-side publish loses the edited text (client-side limits match the server; stale CSRF or version needs a reload anyway).

## T-71 slice 2 seller invoice CSV export (task/t71-invoice-export, 2026-12-15)

- What changed: `exportSellerInvoices` (`packages/db/src/billing/export.ts`) returns the store's own subscription invoices created (WIB calendar date, both ends inclusive) in a range of at most 366 days, as CSV with the stored values: IDR integers, the period end exclusive, times in WIB. Every cell goes through the T-68 neutraliser (`issueCsvCell`). The file starts with a UTF-8 BOM and uses CRLF. The download is audited as `billing.invoices.export` (range and row count, same transaction as the read). `billing.read`, so staff and a store in arrears keep it. HTTP-29 `GET /seller/billing/invoices/export` and SC-31 `/seller/billing/export` (a plain GET form, linked from SC-28 "Riwayat tagihan"). ARCH-5 rows moved out of Planned surfaces; TASKS T-71 slice 2, T-66 TX-P3, T-50 deferred list.
- Commands: `tsc --noEmit` (db), `pnpm --filter web typecheck`, `pnpm --filter web lint`, `pnpm map:check`, `python3 docs/check-spec.py`, `pnpm build` clean. Vitest `t71-invoice-export`, `t50-access`, `t50-invoices` 28/28; Playwright `t50` on mobile-320 + desktop 10/10 (evidence `t71-export-form`, `t71-export-refused`). The full suite runs in CI.
- Mutation checks (each failed a named test, then restored): no neutraliser; the end date exclusive; no audit row; `z.object` instead of `strictObject` (a `storeId` key accepted); no date bounds; the read limited to 1,000 rows (silent truncation); no BOM.
- Independent review (separate agent): no P1/P2; six P3 fixed:
  - a stale refusal notice after a later successful download (the notice now names the refused range);
  - year 0001 reached the database as a 500 (dates bounded to 2000 to 2099, `min` on the inputs);
  - the 1,000-row ceiling untested;
  - HEAD and cross-site or sibling-host navigations ran the export and wrote an audit row (HEAD 405, `Sec-Fetch-Site` cross-site/same-site back to the form, e2e-tested with the anonymous 307 to sign-in);
  - no BOM for Excel;
  - this entry and the mutation record.
  Observed, not fixed (repo-wide, pre-existing): `?error=` carries the message text into `Notice` on 59 pages, so a crafted link can show any text in a seller's alert; HTTP-16 and HTTP-23 answer HEAD and cross-site navigations like HTTP-29 did.
- After merging `main`, CI failed in T-50's billing literal scan (`t50-literal-scan.test.ts`, D-17): `billing/export.ts` is a new billing file without an allow-list entry. `export.ts` now reuses `DAY_MS` and the (now exported) `JAKARTA_OFFSET_MS` of `period.ts` instead of its own copies, and its remaining literals (date bounds, the row ceiling, the ISO and `+07:00` formats) are listed with their reasons. Every billing-related Vitest file: 27 files, 543/543.

## T-52 attribution locks and the stock job (task/t52-attribution-locks, 2026-12-15, D-50)

- What changed: migration `0036_t52_attribution_locks.sql`:
  - `affiliate_resolve_core` and `affiliate_apply` are rebuilt from their `0029` bodies (the programme-freeze check kept). The resolver takes a shared per-store eligibility advisory lock and share-locks the chosen code or link row.
  - `blockAffiliate`, `unblockAffiliate`, `reviewMembership`, `freezeAffiliateProgramme` (`lockStoreEligibility`), `reviewAffiliate` making an account active (every store where it is a member, ascending) and the automatic approval in `affiliate_apply` take the exclusive form, bounded at 5 s, then `busy`.
  - `affiliate_variant_touch` fires on price only. A stock count crossing zero leaves an ID-only `affiliate.offer.stock` job (`affiliate_stock_enqueue`), and the worker calls `affiliate_offer_stock_touch` (definer, platform only) after the commit.
  - Two `DEFINER_FUNCTIONS` entries.
  - D-50, TASKS T-52, `docs/tracks/t52.md`.
- Commands:
  - `tsc --noEmit` (db), `pnpm migrations:check`.
  - Vitest `t52-race`, `t52-catalog`, `t52-checkout`, `t108-membership`, `t109-affiliate-payments`, `t110-affiliate-helpers`, `rls`, `rls-contract`: 155/155.
  - The wider affiliate, jobs and RLS set earlier: 305/306. The failure was `t110` "concurrent duplicate verifications" under load, in signup verification code this branch does not touch; it passed alone, then in the 155 run.
  - Populated proof: a copy of the dev database (`create database … template bukalaris`, owner `bukalaris_owner` like the dev database) migrated from 35 to 37 entries (0035 and 0036). Functions, triggers and grants were present (touch executable by `bukalaris_platform` only), the 64 orders and 89 variants were kept, and a stock update to zero on a product without an offer queued no job. The copy was dropped.
- Mutation checks: 15, run against the migration file or the source, since the test setup re-migrates from the files; all 15 caught, including a real `40P01` for the old trigger. A first run reported the freeze lock (mutation 6) not caught and the lock was removed; that was wrong, see the second review below. Table in `docs/tracks/t52.md`.
- First independent review (separate agent), fixes:
  - P1: the resolver copied from 0028 had dropped the 0029 freeze check, which would have failed every link-referred order of a frozen store.
  - P2: the price-only trigger stopped the `in_stock` projection; now handled by the job.
  - P3: a sleep-based deadlock test, the missing link-revoke, unblock, reactivation, automatic-approval and freeze races, an unbounded writer wait, and the D-50/TASKS wording.
- Second independent review (separate agent), fixes:
  - P2: a programme freeze committed between the resolver's freeze read and the first line rate's seller-policy row lock still failed the order (the record found the programme frozen). The first run's freeze test paused the order after that lock, so it was blind. `freezeAffiliateProgramme` takes the eligibility lock again; the test pauses the order inside the window (`lock table affiliate_policy in access exclusive mode`). A lift needs none: `placeOrder` records only a planned attribution.
  - P2: `reviewAffiliate` making an account active took no lock, so a reactivated affiliate's newer click took the attribution (or failed the order as a self-referral). It now locks every store where the account is a member, in ascending store id; new race test.
  - P3: the race tests now assert that the writer waits for the order's own backend (`pg_blocking_pids`), not for the barrier; the false freeze claims in D-50, TASKS, the track report and two comments corrected; ARCH-5 JOB-20 names the `affiliate.offer.stock` kind.
  - Left, pre-existing on `main`: archiving a product on the store default rate between the plan and the record fails the order (`affiliate_line_rate` share-locks only the seller policy row); recorded in TASKS T-52.

## UI polish: outline links and member tables at 320 px (task/ui-polish-outline-members, 2026-12-15, T-28 follow-up)

- What changed:
  - `buttonVariants()` merges its classes with `cn` (tailwind-merge), as `<Button>` does. 52 links styled with it outside `<Button>` (pagers, empty-state actions, filters, the 404 and error pages, the storefront sort "Terapkan") kept both the base `border-transparent` and the outline variant's `border-border`, and the stylesheet order made the border invisible.
  - Seller members: the name over the e-mail in one "Anggota" column. At 320 px a separate e-mail column left a few characters per line and pushed the role form out of view.
  - Pending invitations: role, status and expiry stacked in one column with "Batalkan". At 320 px five columns put the button 806 px from the left.
- Commands:
  - `pnpm --filter web typecheck`, `pnpm --filter web lint`, `python3 docs/check-spec.py`: clean.
  - After merging main (T-44, T-116, T-71): `pnpm build`; Playwright `ops` + `accounts` (mobile-320, desktop): 16 passed, 2 skipped. After the invitations change: `accounts` (both): 8/8.
- Mutation checks (each failed a named test, then restored):
  - `buttonVariants` without `cn`: `ops.spec` "outline link border" (border `rgba(0, 0, 0, 0)`).
  - the old members table: `accounts.spec` "role select inside the viewport" (mobile-320).
  - the five-column invitations table: `accounts.spec` "revoke button inside the viewport" (received 805.875, limit 320).
- Note: the first version of the 320 px check read `boundingBox()` right after `goto` and got null, because React reveals the streamed rows after the load event. It now waits for the first select to be visible and counts the selects first, so an empty page cannot pass.

## Sealed `?error=` notices (task/notice-signed-error, 2026-12-15, D-53, SEC-29)

- What changed:
  - `withError` seals the message (`apps/web/src/lib/notice-token.mts`: `v1.<base64url message>.<base-36 expiry>.<HMAC-SHA256>`, key derived from `BETTER_AUTH_SECRET` with the label `bukalaris-notice`, 30 minutes, 500 code points).
  - `Notice` and the landing renderer show the message only while the seal holds. Any other value shows "Permintaan tidak dapat diproses. Ulangi langkah terakhir.".
  - Page-composed text uses the new `Notice alert` (seller dashboard range error).
  - Three handlers built `?error=` themselves, so their messages would have shown only the fixed line: the invitation accept, the catalog-attribute save (`t44.spec` asserts its GTIN message) and the invoice export (from main; its page now composes its text with `Notice alert` over `readNotice`). All three now go through `withError`, and a scan test in `notice-token.test.ts` refuses a new one.
  - 64 pages rendered `?error=` as given. A crafted link ("Akun Anda diblokir, hubungi 0812…") could make a trusted page say anything in its alert box.
- Commands:
  - `pnpm --filter web typecheck`, `pnpm --filter web lint`, `tsc --noEmit` (db), `pnpm map:check`, `python3 docs/check-spec.py`: clean.
  - Vitest `notice-token`: 15/15.
  - `pnpm build`: ok.
  - Playwright `security-headers`, `ui`, `privacy`, `t63`, `t46`, `accounts` (mobile-320 and desktop): 45 passed, 4 failed, 1 skipped, under machine load 13 on 8 cores.
    - Two failures were the new crafted-link test: `getByRole("alert")` also matched Next's empty route announcer. It now uses `p[role="alert"]`.
    - Two were mobile-320 timeouts: the t63 suspend click had not navigated in 5 s; the ui.spec logs heading was still on its route skeleton. Neither involves a notice.
  - `host-mode`: 50/50.
  - After merging main (T-116, T-71) and sealing the three handlers, at load 2.7:
    - Vitest `notice-token`: 16/16. `pnpm build`: ok.
    - Playwright `security-headers`, `t63`, `ui`, `t50`, `accounts`, `t44` (mobile-320 and desktop): 49 passed, 1 skipped, and `t44` failed on both at its feed step. The feeds list only products with a cover image, and `content.spec`, which uploads that image, was not in the run (now noted in `t44.spec`). `content` + `t44`: 8/8.
    - `host-mode`: 50/50.
- Mutation checks (each failed a named test, then restored):
  - the MAC not compared ("refuses a crafted message, an altered message, a moved expiry and another key");
  - the expiry not checked ("expires after its TTL");
  - `Notice` showing a raw string again (`security-headers` "a crafted ?error= link shows the generic notice");
  - a handler writing `?error=` itself again (the catalog-attribute save): "every redirect writes its ?error= through withError".
- Review round (independent security review of this change; fixes on top of `fe13fae`, uncommitted):
  - P1: `e2e/auth-csrf.spec.ts` (T82 rendered checkout form) looked for "Sesi formulir berubah" in the redirect URL, where it is now base64url inside the seal, so its four assertions that expect a CSRF refusal could not pass. It now decodes the seal's message part (encoded, not encrypted). No other spec reads message text from a URL or a `location` header.
  - P2: a seller's own text could be sealed. The two `placeOrder` refusals named the product title (up to 200 characters) and the variant title, and a seal is not bound to its page or host. They now say "Salah satu produk di keranjang tidak lagi dijual. Periksa keranjang Anda." and "Stok salah satu produk di keranjang tidak cukup. Periksa jumlahnya di keranjang."; `test/checkout.test.ts` pins both (one new test). No test asserted the old texts.
    - The other 86 interpolations in `DomainError`/`JobManageError` messages (39 files) are numbers, enum and status labels, fixed labels, capability and provider names checked against their enums, validated courier labels, or a courier parcel id matching `[A-Za-z0-9_-]{1,64}`. `jobs/manage.ts:139` (`input.name`), `reviewAffiliate` and the bootstrap CLI's `email` have no web caller. The web layer passes `userError(err)`, a caught `DomainError` (invoice export), fixed literals or the CSRF refusal to `withError`. The Zod messages reachable through `userError` are fixed: the one default that carries input (unrecognized keys) needs browser-chosen keys, and the redirecting actions build fixed ones.
    - Per-line display (no UI built): the cart marks a tracked line whose quantity exceeds its stock ("Stok tersisa N; jumlah akan ditolak saat checkout."). Neither the cart (`getCart` does not read `product.status`) nor the checkout summary marks a product that is no longer sold, and the checkout page shows no per-line stock.
  - P2: `/admin/billing` and `/admin/billing/invoices/[id]` rendered `?requested=` as given, and `?invoice=` went unchecked into a relative link. `?requested=` now shows only as digits (`/^\d{1,15}$/`, as `?approval=` on the providers page) and `?invoice=` only as a UUID (invoice ids are UUIDs, so a digits rule would hide every real note); anything else shows nothing. `e2e/t50.spec.ts` "Owner console" asserts that a crafted text shows on neither page and that `?requested=42` still shows its note. No other page renders a query value as text; the remaining uses are filter-field defaults.
  - P3: the writer scan (`test/notice-token.test.ts`) missed the pre-change `withError` shape, concatenation, `URLSearchParams` pairs, `` .set(`error`, …) `` and `.mts`/`.mjs`/`.js` files. It now drops `/* */` blocks (not a `/*` inside a string) and lines starting with `//` or `*`, then flags `error=` not followed by `{` outside `lib/notice-token.mts`, `.set(`/`.append(` of `error` with any quote, and a `URLSearchParams(` whose argument names `error`, in every `/\.(m?[jt]sx?)$/` file. Eight writer shapes and five non-writers test the scan itself, and it asserts that it read `lib/errors.ts` and `lib/notice-token.mts`.
  - P3: `e2e/host-mode.spec.ts` checked only that the landing refusal was not the fixed line, so a raw `v1.…` token on screen passed. It now asserts the exact "Sesi formulir berubah. Muat ulang halaman, lalu coba lagi." (`refuse()` in `lib/auth-csrf.ts`, the first step of `orderFromLanding`).
  - P3: without a key base every `?error=` page was a 500. `instrumentation.ts` now calls `noticeKey(process.env)` next to the `ORDER_LINK_SECRET` check, in every environment, so the server refuses to serve. Without the base, auth already fell back to Better Auth's default secret and the cart CSRF key to an empty string. RUNBOOK "Rotating `BETTER_AUTH_SECRET`" says so.
  - P3: `withError` put `?error=` inside the fragment of a path with `#`. `noticeHref` (`notice-token.mts`) splits at the first `#` and puts the query before it, and `withError` calls it. A unit test covers no query, a query, a fragment, both, and a `?` inside the fragment.
  - Docs: D-53 items 2 and 3 and "Revisit when" (the known limit, its upgrade path, the open item below); SEC-29 items 1 to 3; RUNBOOK; the T-29 follow-up line.
  - Commands (one `heavy-run --lock bukalaris-env` batch; the static checks outside it):
    - `pnpm --filter web typecheck`, `pnpm --filter web lint`, db `tsc --noEmit`, `pnpm map:check`, `python3 docs/check-spec.py`: clean.
    - Vitest `notice-token` and `checkout`: 40/40 (30 and 10).
    - `pnpm build`: ok (a mutated build for the two e2e mutations, then the final build).
    - Playwright `auth-csrf`, `security-headers`, `t50`, `content`, `t44` (mobile-320 and desktop): 47 passed.
    - `host-mode`: 50/50.
    - Boot check, standalone server: with `BETTER_AUTH_SECRET` unset or 20 characters, `/api/health` and `/login` answer 500 and the log names "Notice signing key is not configured"; with it set, 200 and 200.
  - Mutation checks (each failed the named test; the file was then restored and compared with `cmp`):
    - `noticeHref` ignoring `#` (the pre-review composition): "puts the notice in the query before a #fragment, after an existing query" (received `/a#order?error=…`);
    - the pre-change `withError` shape inlined in the catalog-attribute save: "every redirect writes its ?error= through withError" (the pre-review scan flagged nothing);
    - the invoice export redirect writing `URLSearchParams([["error", …]])`: the same test (pre-review scan: nothing);
    - a new `.mjs` file writing `"/login?error=" + …`: the same test, naming the file (pre-review scan: nothing, it read only `.ts`/`.tsx`);
    - the seller's title back in the refusal: "refuses a line whose product is no longer sold, without naming the seller's title (D-53)";
    - `/admin/billing` echoing `?requested=` as given: `t50.spec` "Owner console" (`billing-requested` count 1, expected 0);
    - the landing page showing the raw seal of a valid notice: `host-mode.spec` "T82 configured store-host landing original action refuses a forged token …" (received the `v1.…` token, which the previous assertion accepted).
  - Open: the affiliate verify page shows the applicant's chosen `displayName` (at most 80 characters) to whoever opens the e-mailed link (`apps/web/src/app/(affiliate-portal)/affiliate/apply/verify/[token]/page.tsx:31`), and the verification e-mail greets with it (`startAffiliateSignup`), at an address the applicant chooses. The cart and checkout do not mark a product that is no longer sold. A fixed message can still be moved to another page or host (D-53 "Revisit when").

## T-33 erasure replay in the restore rehearsal (task/t33-erasure-replay, 2026-12-15)

- Changed: `scrubOrders` extracted from `redactRows` (`packages/db/src/seller/commerce/privacy.ts`): the overwrite half, now shared by the redaction and the restore replay; the order overwrite skips rows already redacted, so a second run counts zero and leaves `updated_at`. New `redactionRecords`, `replayRedactions` (per original batch: the overwrite, the records the dump lacks copied verbatim with their microsecond timestamp, one `privacy.redact_replay` audit row as `system:restore` when anything changed) and `verifyRedactions` (the record is present and a rolled-back second run of the overwrite changes nothing). New entry `packages/db/src/erasure-replay.ts` (ARCH-5 JOB-39): `bukalaris_platform` through `PLATFORM_DATABASE_URL` with the database name replaced, SEC-25 proof for both pools, records of the source and the restored copy; prints `erasure_replayed=N expected=N written=W orders_absent=A source=S`, exit 1 when N differ. `scripts/db-restore-rehearsal.sh` runs it right after `pg_restore` (before the counts, so a source whose only later writes are redactions compares equal), adds `erasure_replayed=N/N` to the summary, fails on a difference or a missing result, and warns when the source database is gone. No migration, table, SECURITY DEFINER function or registry change: the platform role already holds every privilege of the redaction path.
- Design: a TS entry point instead of shell SQL keeps the column set in one place. `redactRows` is not called verbatim because it would stamp the record with the replay time, audit it as a fresh seller `privacy.redact` and hit the primary key for records already in the dump. The verification reruns the same overwrite and rolls it back, so there is no second column list to drift.
- Docs: `docs/RUNBOOK.md` ("Restore rehearsal", "After any real restore" step 3, owner decision), T-33 status, SEC-23 status, `docs/13-COMPLIANCE-PRIVACY.md` (redaction record, audit-reason row), ARCH-5 JOB-39.
- Commands: private `bukalaris_a6erase_e2e` created with `prepareLocalDatabase` (JOB-05 helper), `pnpm db:migrate` (36 migrations), `pnpm db:seed`; `pnpm db:seed:demo` refuses `*_e2e` by design and was not used. `cd packages/db && pnpm typecheck` clean; Vitest `t33-erasure-replay` 2/2, `t33-erasure-replay` + `privacy` 12/12, all 20 files that mention `redact` 381/381 (`heavy-run`); `pnpm map:check` ok (141 rows); `bash -n` ok; `shellcheck -x -P scripts` shows only the two info findings `main` already has (SC2012, SC2329); `git diff --check` clean.
- Rehearsal proof (orders through `placeOrder` and the transitions to `completed`, outbox run once, redactions through `redactOrders` as owner-a@; scratch scenario script outside the repo): order 1 redacted before `pnpm db:backup`, order 2 after. `pnpm db:restore-rehearsal` printed `erasure_replayed=2 expected=2 written=1 orders_absent=0 source=bukalaris_a6erase_e2e` and `erasure_replayed=2/2 … counts_match=yes … registry_differences=0 … rls_ok=yes`, exit 0 (`order_redaction` 2/2, `audit_log` 4/4, `order_signal_context` 1/1 after the replay).
- Negative checks: without `PLATFORM_DATABASE_URL`: `erasure: PLATFORM_DATABASE_URL is not set …`, `ERROR: the erasure replay printed no result …`, `erasure_replayed=missing`, exit 1. Source database gone (the same dump copied under another name): `WARNING: source database … is gone …`, `erasure_replayed=1 expected=1 written=0 orders_absent=0 source=none`, exit 0, and order 2's later redaction is not replayed (the open owner decision below).
- Mutation checks (each failed, then restored byte-identical): entry point without `replayRedactions` → rehearsal exit 1 with `erasure: order 1/2 redacted at 2026-12-15 10:00:45.14831+00 has no order_redaction row and still holds buyer data (orders, signalContexts, signalEvents, notifications, mails)`, `erasure_replayed=1 expected=2`, `counts_match=NO` (`order_redaction` 1/2, `audit_log` 3/4, `order_signal_context` 2/1); restored → the same rehearsal passed again. Replay without the overwrite → both t33 tests failed; verification without the second run → "verification fails a record that was not re-applied …" failed; order overwrite without the still-holding guard → both failed.
- First-pass open items, as the review rework below settles them: (1) still an owner decision, but the replay now fails closed without the source (`--source-lost` acknowledges the loss, D-52 item 5); (2) fixed in code, no migration needed: `recordMailDeliveryResult` keeps the `[dihapus]` body of a redacted mail (`ops/jobs/mail.ts`), so a late bounce no longer reads as unredacted; (3) was wrong: the source's record joins its order there, so the source order's `cart_id` reaches the copy's session on that cart, and the sessions the source holds empty reach the buyer's other sessions; both are replayed now (D-52 item 1); (4) done: findings and fixes below.
- Review rework (independent review by a separate agent, same day; every finding fixed, none argued away; design D-52). The entry point, its output line and the lost-source behaviour above are superseded:
  - P1, erased session data survived the replay and the check passed: the replay now reads three classes from the source. Seller session erasures (`privacy.redact_sessions` rows) are matched again in the copy by their key digest in SQL (`buyer_phone_key` or `lower(e-mail)`), in their own store only, and leave one replay row naming the erasure so a later replay skips it. The cart session of an order placed after the dump is found by the source order's `cart_id`. Sessions that hold no contact in the source and are not `recovered` are emptied in the copy when the same session (cart, public id, creation time) still holds data there.
  - P2, the check could not see contact-matched sessions or grants: the sessions an order redaction matches by contact are read from the copy before the overwrite (`orderSessions`, shared with `scrubOrders`), kept in the plan and checked one by one; `RedactionCounts.grants` counts revoked digital grants, so an active grant fails the check. The check runs one rolled-back pass per slice of 1000 orders and one per order only when the slice changes something.
  - P2, no proof that a record belongs to the restored order: each record carries its order's identity (cart, creation time, request hash; timestamps as UTC text with microseconds). `planReplay` lists every mismatch first (another store creation time, no shared store, another order or cart under the id, a copy record the source lacks or holds differently, another session under the id, an unreadable session-erasure row); `applyReplay` refuses a plan with one (`replay_mismatch`), and the entry point writes nothing and exits 1.
  - P2, connections: both pools are built inside `try`; `createDb` takes `database` and `readOnly` options; a `database` URL parameter is refused (decoded, so `data%62ase` too; postgres.js lets it override the option); `current_database()` is asserted on both pools; the source runs with `default_transaction_read_only`, also asserted; errors go through `sanitizeError` with anything URL-shaped replaced.
  - P3, `source=none` exited 0: no source and no `--source-lost` is a usage error (exit 2); the rehearsal fails with `erasure_replayed=no_source` and prints `source=<db|none|missing>`.
  - P3, docs: RUNBOOK "Restore rehearsal" (classes, matching, audit rows, output line, exit codes, the exact in-dump exception, the window measured from the dump actually restored), "After any real restore" step 3 and the owner decision; T-33 and SEC-23 status; `docs/13` redaction record and audit-reason row; ARCH-5 JOB-39; D-52. The in-dump case: the late bounce is fixed in code; an order redacted with an override before payment that is paid later (grant and purchase signal) is documented. The unsliced id list is gone: every id list goes out in slices of 1000; the in-memory read is a `// lazy:` ceiling (D-52 item 7).
  - Extra check, `order.destination_area_label`: not changed. It names kelurahan to postal code and is outside the inventory, but `destination_area_id` names the same place under `order_area_chk` and shipping an override-redacted open order needs it; left for the privacy owner with `order.request_hash` (D-52 item 8).
- Rework commands: `pnpm --filter @bukalaris/db typecheck` exit 0; `pnpm map:check` ok (118 route files, 141 rows); `bash -n` and `shellcheck -x -P scripts` on the rehearsal script (only the two info findings `main` already has); `git diff --check` clean. Entry point by hand: no arguments exit 2 (usage); a malformed URL exit 1 with `TypeError: Invalid URL` and no password printed; a `data%62ase` parameter exit 2; a refused port exit 1. Vitest under `heavy-run`, the 23 files that touch `privacy.ts`, the redaction, the mail result or the DB client: 486/488, the two failures being the t33 grants test (fixture: the bank account puts the digital store on its own accounts, where COD shipping is refused (T-107); the COD orders moved to a second store) and one `t45-abandoned` `beforeEach` truncate that hit the 10 s hook timeout under machine load; those two files re-run after the fixture fix: 56/56 (`t33-erasure-replay` 10/10, `t45-abandoned` 46/46), exit 0.
- Rework rehearsal proof (`bukalaris_a6erase_e2e`; scratch scenario outside the repo: orders through `placeOrder` and the real transitions, sessions through `captureCheckoutSession`, erasures through `redactOrders` and `redactCheckoutSessions` as owner-a@). Before the dump: order A redacted; sessions X (B's phone, another spelling), Y (a buyer who never ordered), Z (typed on a cart ordered later), W (Z's e-mail only). After it: B redacted, Y's phone erased. `pnpm db:restore-rehearsal`: `erasure_replayed=4 expected=4 orders=2/2 sessions=2/2 written=1 orders_absent=0 session_erasures=1 mismatches=0`, `counts_match=yes` (`audit_log` 5/5, `order_redaction` 2/2), `registry_differences=0`, `rls_ok=yes`, exit 0. Then order Z placed on cart Z and redacted with an override: `erasure_replayed=6 expected=6 orders=2/2 sessions=4/4 written=1 orders_absent=1`, exit 1 from the counts only (`order`, `order_line`, `order_redaction`, `signal_event` one more in the source; `audit_log` 7/6). A manual restore of the same dump showed X, Y, Z, W `holds_contact=true` and B not redacted before the replay, all `false` and B redacted after it (four `privacy.redact_replay` rows); a second replay `written=0`, exit 0. The dump copied under a missing source name: without the flag `erasure_replayed=no_source source=missing`, exit 1; with `--source-lost` `erasure_replayed=1/1 source=none`, exit 0. The source re-seeded after the dump: three `erasure: mismatch:` lines (both stores created at another time, order 1/1 redacted only in the copy), `erasure: nothing was written`, `erasure_replayed=0/1(exit_1)`, exit 1, and the copy unchanged (sessions still hold contact, B not redacted). Dumps and scratch databases removed (0 left).
- Rework mutation checks (scratch `mutate.py`: each mutation applied alone, the named test run with `vitest -t`, the file restored and its SHA-256 compared; all 19 failed their test):

| Id | Broken on purpose | File | Failed test | First failure |
|---|---|---|---|---|
| M1 | session erasures not applied | `privacy.ts` | session erasure made after the dump | session still `Budi Santoso` |
| M2 | digest match without the store | `privacy.ts` | session erasure made after the dump | the other store's session planned |
| M3 | digest over the raw phone | `privacy.ts` | session erasure made after the dump | the `+62` spelling not found |
| M4 | carts of absent orders not planned | `privacy.ts` | order placed and redacted after the dump | batch without the cart session |
| M5 | no empty sessions read from the source | `privacy.ts` | order placed and redacted after the dump | `emptySessions` empty |
| M6 | planned sessions not checked | `privacy.ts` | sessions matched by contact | no session failure reported |
| M7 | contact match off (cart only) | `privacy.ts` | sessions matched by contact | batch sessions empty |
| M8 | revoked grants not counted | `privacy.ts` | check names each order, grants included | `holding` without `grants` |
| M9 | slice check never drills down | `privacy.ts` | check names each order, grants included | one failure, nothing held |
| M10 | order identity not compared | `privacy.ts` | refuses a source that is not this copy's | another order: no mismatch |
| M11 | store creation time not compared | `privacy.ts` | refuses a source that is not this copy's | re-created store: no mismatch |
| M12 | apply ignores mismatches | `privacy.ts` | refuses a source that is not this copy's | apply resolved `{ written: 1 }` |
| M13 | copied record cut to seconds | `privacy.ts` | re-applies an order redaction made after the dump | copied record differs |
| M14 | `database` parameter not refused | `erasure-replay.ts` | opens each database by name and proves it | refused only later, by the `current_database()` check |
| M15 | `current_database()` not compared | `erasure-replay.ts` | opens each database by name and proves it | another database accepted |
| M16 | read-only not asserted | `erasure-replay.ts` | opens each database by name and proves it | writable source accepted |
| M17 | usage accepts a missing source | `erasure-replay.ts` | entry point fails closed | exit 0 instead of 2 |
| M18 | bounce writes `''` again | `mail.ts` | bounce after the redaction | body not `[dihapus]` |
| M19 | id lists not sliced | `privacy.ts` | plans 70,000 records in slices | `Failed query` past the parameter limit |

- Open after the rework (D-52 item 8): a contact-matched session of an order placed after the dump that the source has since purged or that the buyer typed again is not found; an order redacted with an override before payment still gets an active grant and a purchase signal when paid (`digital.ts:279` via `orders.ts:341`; the replay revokes them); `order.destination_area_label` (`schema.ts:358`) and `order.request_hash` (`checkout.ts:336`) for the privacy owner (Q-11); erasures after the dump with a lost source: owner decision (T-33). A second review of the rework by a separate agent: not done yet.
- Second review rework (an independent review of the rework, the same day): no new P1, and the reviewer confirmed every earlier finding fixed by its tests. New findings and fixes:
  - P2-1. A swapped manual run (`erasure-replay.ts bukalaris bukalaris_restored`) wrote into the old database and exited 0 with `mismatches=0`. The restored database kept the erased session data and went live.
    - The entry point takes named arguments only: `--restored <db>` with `--source <db>` or `--source-lost`, each exactly once (`util.parseArgs`, strict). A positional argument, an unknown option, both forms, the same database twice or a name outside `bukalaris*` exits 2.
    - `planReplay` lists two more mismatches before any write. (a) A session erasure of the copy that the source lacks, in a store both hold: the two-way check that records already had. (b) A copy past its source: a newer order, a newer audit row other than the replay's own `system:restore` rows, or a higher last checkout session id.
    - Sessions are compared by their identity sequence, not by creation time. The cleanup purges sessions after 30 days, so a creation-time check would refuse a platform with no checkout in that time (mutation M23). The replay writes none of these rows, so reruns pass.
  - P2-2. RUNBOOK "After any real restore" step 1 allowed the application to run during the replay with only billing frozen. Now the web application and the worker stay stopped until step 3 has exited 0. The billing and provider-write freeze is an option only from then until step 4.
  - P3:
    - `readErasures` on a pool runs in one repeatable-read, read-only transaction.
    - Only `privacy.redact_replay` rows by `system:restore` mark a session erasure as applied. A look-alike row by another actor counts as a write after the restore.
    - Seven new tests in `test/t33-erasure-replay.test.ts` (17 in all):
      - the reviewer's swapped scenario in process: nothing is written, a rerun passes, a session purged in the source does not trip the session check, and a look-alike audit row does;
      - a look-alike row does not mark an erasure applied;
      - the snapshot transaction's isolation and access mode, read from inside it;
      - 1,101 orders and 1,100 sessions through apply and verify, with buyer data put back into the last order and the last session (second slice) and both found;
      - the argument parser: 3 forms accepted, 12 refused;
      - `safeError` strips URLs from a driver error's cause;
      - the entry point on three scratch databases next to the test database (below).
    - The three-database test:
      - Setup: S is migrated from the files, then a store, a typed session K and an emptied session J are copied into it. R and F are created from S as two restores of the dump. Then, in S only, the seller erases K's phone and a buyer types into J. F gets a trigger that keeps `buyer_name`.
      - A writable source connection exits 1 before anything is read.
      - `--restored S --source R` exits 1 with both new mismatches and leaves S unchanged, J's typed data included.
      - `--restored R --source S` exits 0 (`sessions=1/1`) and S stays unchanged. A rerun exits 0 with nothing to do.
      - F exits 1 naming K and still exits 1 on a rerun.
      - The three databases are dropped in `finally`.
    - Docs: only a mismatch writes nothing. After a failed check, the batches already applied stay committed, and a rerun is idempotent. This is now stated in the entry-point header, the rehearsal script comment, RUNBOOK (exit codes, step 3) and D-52 item 12.
    - `scripts/db-restore-rehearsal.sh` checks the dump-derived source name with `refuse_unless_local_name` before it reaches superuser SQL.
  - Other docs: RUNBOOK matching paragraph; D-52 items 9 to 12 (appended, so earlier references keep their numbers); ARCH-5 JOB-39; `docs/13`; SEC-23 status; T-33.
- Second rework commands, all through `heavy-run --lock bukalaris-env`:
  - one job:
    - `pnpm --filter @bukalaris/db typecheck`: exit 0.
    - `pnpm map:check`: ok.
    - `test/t33-erasure-replay.test.ts`: 17/17, 58 s.
    - The 23-file regression set of the first rework: 23 files, 495/495 passed, exit 0.
    - The e2e rehearsal proof below; the shell-guard check; mutations M1 to M41.
    - Leftovers: 0 scratch databases (`bukalaris_restore_%`, `*_t33[srf]`) and 0 files in `var/backups/`.
  - a separate rerun of M23 with integer microseconds: the first version (epoch seconds as a float) failed on the message format before reaching the purge check; the rerun fails at the purge check (`t33-erasure-replay.test.ts:378`).
  - Outside the lock: `bash -n` and `shellcheck -x -P scripts` on the rehearsal script (only the two info findings `main` already has); `git diff --check` clean.
- Second rework rehearsal proof (same private `bukalaris_a6erase_e2e` scenario, every replay call with named arguments):
  - Exit codes per step: 5 → 0, 7 → 1 (counts only), 8s → 1, 8 → 0, 8b → 0, 9a → 1, 9b → 0, 9c → 1, 10 → 1, 10b → 1.
  - New step 8s, a swapped manual run (`--restored bukalaris_a6erase_e2e --source <restored copy>`): five mismatches (newer order, newer audit row, orders B and Z redacted only in the old database, Y's session erasure) and `erasure_replayed=0`. `inspect` shows the old database and the copy unchanged. The right run that follows replays `6/6`, and its rerun (8b) exits 0.
  - Step 10 (re-seeded source) now also names the session id high-water (`checkout session id 4, past the source's last (none)`).
  - New step 9c: a dump named `evil'x-<UTC>.dump` dies with `refusing to touch database 'evil'x'` before anything is restored.
- Second rework mutation checks (scratch `mutate.py` as before: M1 to M41 rerun on the reworked code, with M5 and M17 re-pointed to the new return line and the named-argument parser, all failed their test; M42 by a scratch shell check that removes the guard line from the script, then restores it and compares its SHA-256):

| Id | Broken on purpose | File | Failed test | First failure |
|---|---|---|---|---|
| M20 | own session erasure missing from the source: no mismatch | `privacy.ts` | refuses a swapped run | three mismatches instead of four |
| M21 | newer order or audit row not refused | `privacy.ts` | refuses a swapped run | two mismatches instead of four |
| M22 | higher last session id not refused | `privacy.ts` | refuses a swapped run | three mismatches instead of four |
| M23 | session high-water by creation time | `privacy.ts` | refuses a swapped run | the source that purged a session is refused: one mismatch instead of none (rerun with integer microseconds so the message format holds) |
| M24 | the replay's own audit rows count as newer | `privacy.ts` | refuses a swapped run | the rerun after a replay row refused |
| M25 | a look-alike replay row skipped as newer | `privacy.ts` | refuses a swapped run | write after the restore not refused |
| M26 | replay rows of any actor count as applied | `privacy.ts` | counts a session erasure as applied only from the replay's own audit row | erasure not planned, session kept |
| M27 | `readErasures` outside one transaction | `privacy.ts` | reads one database's erasures in one repeatable-read, read-only transaction | no transaction seen |
| M28 | snapshot transaction without its settings | `privacy.ts` | reads one database's erasures in one repeatable-read, read-only transaction | `read committed` |
| M29 | source opened writable | `erasure-replay.ts` | on two real databases | writable source run exits 0 instead of 1 |
| M30 | apply scrubs the first order slice only | `privacy.ts` | applies and checks more than one slice of 1000 | check fails past the first slice |
| M31 | apply overwrites the first session slice only | `privacy.ts` | applies and checks more than one slice of 1000 | check fails past the first slice |
| M32 | apply copies the first record slice only | `privacy.ts` | applies and checks more than one slice of 1000 | `written: 1000` instead of 1101 |
| M33 | check covers the first session slice only | `privacy.ts` | applies and checks more than one slice of 1000 | last session's data not found |
| M34 | check reads records of the first slice only | `privacy.ts` | applies and checks more than one slice of 1000 | orders past 1000 reported unrecorded |
| M35 | check re-runs the first order slice only | `privacy.ts` | applies and checks more than one slice of 1000 | last order's data not found |
| M36 | URL left in a printed error | `erasure-replay.ts` | never prints a URL from an error | URL in the output |
| M37 | exit code ignores a failed check | `erasure-replay.ts` | on two real databases | F run exits 0 |
| M38 | exit code ignores a mismatch | `erasure-replay.ts` | on two real databases | swapped run exits 0 |
| M39 | positional arguments accepted | `erasure-replay.ts` | takes named arguments only | stray positional accepted |
| M40 | the same database as copy and source | `erasure-replay.ts` | takes named arguments only | accepted |
| M41 | a repeated option keeps its last value | `erasure-replay.ts` | takes named arguments only | accepted |
| M42 | dump name not checked before superuser SQL | `db-restore-rehearsal.sh` | rehearsal step 9c check | restored, then `datname='evil'x'` reached psql |

- Open after the second rework, unchanged from D-52 item 8 (purged or retyped contact sessions of orders placed after the dump; the override-redaction grant path; `destination_area_label` and `request_hash` for Q-11; the lost-source owner decision) plus:
  - Rerun after a failed check: a session erasure marked applied is not replayed again, and its session is checked again only while the source still holds it empty. A session the source has since purged is not re-checked.
  - A source whose session sequence was lowered (`setval`, or restored itself from an older dump) is refused as older than the copy. This fails closed.

## SF-01/SF-02 storefront home and collection pages bounded (task/t4-storefront-pages-bounded, 2026-12-15)

- Changed: the store home and collection grids show 24 products a page through `listPublishedProductPage` (D-51). The home keeps the D-47 id cursor. The collection pages in its D-46 sort with a keyset on (sort key, product id), `newest` keyed in exact microseconds, and an opaque base64url cursor bound to the sort and collection. Plain "Produk berikutnya" (`rel="next"`) and "Kembali ke awal" links keep `?sort=`; a refused or exhausted cursor shows page one with a notice (`productGridPage`, `gridHref` in `(shop)/_lib.ts`; `GridPager` in `product-grid.tsx`). `getPublishedCollection` returns the header only; `listPublishedProducts` removed and its four test callers moved. `SortForm` uses a fixed id: `useId()` in a Server Component counts per RSC request, so after a client navigation the select's id repeated the header search field's id and the label "Urutkan" named the search field (found by the new e2e). Docs: ARCH-5 SF-01/SF-02 and the browse/cart contract row, `openapi.yaml` `listStorefrontProducts` pointer, D-51, T-4/T-16 follow-ups.
- Commands: `tsc --noEmit` (db), `pnpm --filter web typecheck`, `pnpm --filter web lint` clean; Vitest `content` 16/16, then `catalog`, `channels`, `content`, `t112-digital-delivery`, `tenant-isolation`, `t16-storefront-api-guard` 49/49; `pnpm map:check` ok (118 route files, 140 rows); `python3 docs/check-spec.py` PASS; `pnpm build` (heavy-run) ok.
- Mutation checks (each failed a named test, then restored; content.ts compared equal to the saved copy): id continuation always ascending → "pages a collection in every sort without duplicates or gaps …" (`newest` lost rows); collection id not compared → "refuses a cursor of another sort, collection or store …"; sort not compared → the same refusal test; `::bigint` cast removed → the refusal test (Postgres 22003 `99999999999` out of range for integer); `newest` keyed in milliseconds → the paging test; next cursor on an exactly full last page → the paging test and "content: Storefront API product page (T-16)".
- Playwright: `t4-storefront-pages` on mobile-320 + desktop failed 0/2 before the `SortForm` fix (label lost after the pager's client navigation), 2/2 after; `content`, `t3-sort-range`, `channels`, `theme-mobile`, `t4-storefront-pages` on mobile-320 + desktop 16/16; `host-mode` (host-mode project) 16/16. Evidence `docs/evidence/m1/{desktop,mobile-320}-t4-{home-page-1,home-page-2,collection-sorted-page-2,bad-cursor}.png`; 320 px reflows without horizontal scroll, pager targets 36 px.
- Not run: full Vitest suite, full Playwright suite, `pnpm verify:docker`; no independent review yet.
- Open (not changed, pre-existing): `buttonVariants()` used directly as a `className` keeps `border-transparent`, which the built CSS orders after `border-border`, so outline links (the new pager, "Terapkan" and others) render without a border; `<Button>` merges classes with `cn` and is unaffected. `SearchForm` still uses `useId()` in a Server Component, so after a client navigation the inline search can repeat the header field's id (its placeholder still names it). The store home has no `generateMetadata` (title "Bukalaris"). The promo page is bounded (`.limit(100)` on vouchers, flash items and discounted products), but the discounted-products query has no `ORDER BY`, so which 100 appear is arbitrary past 100.

## SF-01/SF-02 review round (task/t4-storefront-pages-bounded, 2026-12-15)

- Independent review (separate agent): no P1/P2, six P3. (1) The keyset `OR` alone is not index-seekable: the id path scanned the store from its first product (`Index Cond: (store_id = 1)`, `Filter: ((id > 5) OR ((id = 5) AND (id > 5)))`). (2) The home kept D-47's id order and bare id cursor, so a seller's newest products sat on the last page and a database id appeared in a storefront URL, as did the sorted cursor's product-id tiebreak (D-8). (3) Notice pages and re-sorted collections were indexable; metadata and page loaded separately. (4) `SearchForm` had the same `useId()` collision as `SortForm`; the notice was an error alert. (5) A collection unpublished or renamed between the header lookup and the list lookup gave a 500. (6) The pager renders without a border (`buttonVariants()` as `className`): left to the global fix.
- Changed: (1) every keyset adds the index-usable bound `key >= K` (`<= K` descending) beside the exact `OR` (`afterRow`, `content.ts`). (2) The home lists `newest` through the store-wide sorted path; the HTML cursor is base64url `<sort>.<collection slug>.<key>.<catalog id>` (empty slug on the home; the slug charset `[a-z0-9-]` has no dot), parsed by one anchored pattern; ties break on `product.catalog_id` (search too); the Storefront API keeps D-47's id cursor. (3) `homeGrid` and `collectionGrid` (`(shop)/_lib.ts`) are React `cache()` loaders shared by `generateMetadata` and the page; `gridRobots` emits `noindex, follow` when the notice shows and on a collection whose `sort` is not the default; default-order cursor pages stay indexable. (4) `SearchForm` takes a fixed `id` per placement (`sf-search-header`, `sf-search-home`, `sf-search-page`); the notice is `GridNotice`, `role="status"` with an info icon. (5) One lookup: `listPublishedProductPage` returns the collection header it used, `DomainError` `not_found` becomes `notFound()`, and `collectionGrid` answers only its exact slug (the service lower-cases, so `/collections/SEMUA` is a 404). D-51 items 2 to 6 rewritten, ARCH-5 SF-01/SF-02, T-16 follow-up.
- EXPLAIN (temporary Vitest fixture, deleted afterwards: 5000 products, a 400-product collection, `ANALYZE`, app role under RLS, `explain (analyze, costs off, timing off, summary off)`):

```
API id path (D-47), cursor 2501, limit 25:
  Index Scan using product_pkey on product (actual rows=27 loops=1)
    Index Cond: ((id >= '2501'::bigint) AND (id > '2501'::bigint))
    Filter: ((store_id = '1'::bigint) AND (status = 'active'::text))
  Index Scan using variant_product_idx on variant (actual rows=2528 loops=1)   [merge join]
    Index Cond: (store_id = '1'::bigint)
Collection default order, page 2:
  Index Scan using collection_product_order_idx on collection_product (actual rows=34 loops=1)
    Index Cond: ((collection_id = '1'::bigint) AND ("position" >= '23'::bigint))
Store-wide newest, page 2 (the home):
  Limit -> Sort (top-N heapsort, 28kB) -> HashAggregate (rows=4977) -> Hash Join
    Seq Scan on product (actual rows=4977 loops=1), bound and OR in Filter
```

  The id path shows the bound in `Index Cond` again (the planner folds the `OR` into `id > 2501`); the collection order seeks on `position >= 23`. Not bounded: the variant side of the id path's merge join starts at the store's first variant (2528 entries read at cursor 2501), and the home's `newest` key has no index, so every home view sorts every active product of the store (D-51 "Revisit when").
- Commands (heavy-run, lock `bukalaris-env`), run 1: Vitest `catalog`, `channels`, `content`, `t112-digital-delivery`, `tenant-isolation`, `t16-storefront-api-guard` plus the EXPLAIN fixture 7 files, 51/51; db mutations V1 to V9; `pnpm build` ok; Playwright `t4-storefront-pages`, `content`, `t3-sort-range`, `channels`, `theme-mobile` on mobile-320 + desktop 32/32, `host-mode` 16/16; web mutations (one build, t4 desktop); restore, build, t4 desktop 9/9. Run 2: EXPLAIN to a file 1/1; R1 alone; restore, build, `t4-storefront-pages` on mobile-320 + desktop 18/18, evidence refreshed (`docs/evidence/m1/{desktop,mobile-320}-t4-*.png`, 320 px without horizontal scroll). Outside the lock: `tsc --noEmit` (db), `pnpm --filter web typecheck`, `pnpm --filter web lint` clean; `pnpm map:check` ok (118 route files, 140 rows); `python3 docs/check-spec.py` PASS. Restored sources compared equal to the saved copies after each mutation run.
- Mutation checks (each failed a named test, then restored). Vitest `content.test.ts` ("pages …" = "pages a collection and the store in every sort without duplicates or gaps, breaks ties on the catalog id, …"; "refuses …" = "refuses a cursor of another sort or collection and a tampered one; …"; "archived" = "a sorted cursor resumes after the product it ends on is archived"; T-16 = "content: Storefront API product page (T-16)"). Playwright `t4-storefront-pages` desktop: the eight web mutations went into one build together, each test failed at the assertion of its own mutation, the no-JavaScript test passed as the control; R1 was rerun alone because its test first asserted the notice role (N1).

| # | Mutation | Failed |
|---|---|---|
| V1 | sorted tiebreak and cursor on the product id (D-8) | "pages …" (`'default.semua.0.5'` for `'default.semua.0.10029'`), "refuses …" |
| V2 | cursor slug not compared | "refuses …" |
| V3 | cursor sort not compared | "refuses …" |
| V4 | `::bigint` cast removed | "refuses …" (Postgres `99999999999` out of range for integer) |
| V5 | `newest` keyed in milliseconds | "pages …" (newest order) |
| V6 | next cursor on an exactly full last page | "pages …", T-16 |
| V7 | `newest` tiebreak ascending | "pages …" (newest order) |
| V8 | index bound in the wrong direction | "pages …", "refuses …", "archived", T-16 |
| V9 | cursor refused once its product is no longer sellable | "archived", "refuses …" |
| H1 | home in the default order | "home: newest products first, 24 a page, …" |
| H2 | `SearchForm` id from `useId()` | "client navigation through the pager keeps every element id unique, …" (`_S_1_` repeated) |
| S1 | sort form keeps the cursor | "collection: the sort survives the next link … a new sort starts at page one" (`cursor=` kept) |
| N1 | notice as `role="alert"` | "a refused or used-up cursor shows page one with a neutral status notice, …" |
| R1 | home never `noindex` | "robots: a refused cursor's page one says noindex, follow" |
| R2 | collection `noindex` without the sort condition | "robots: a re-sorted collection says noindex, follow on every page" |
| R3 | default-order cursor pages `noindex` | "robots: the home and the collection in its own order stay indexable on every page" |
| Race | `not_found` no longer turned into `notFound()` | "a collection that is not published, a slug that cannot be one, or a slug in another case is a 404" (500) |

  Not mutation-checked: dropping the bound changes no result, only the plan; the EXPLAIN above is its evidence.
- CI on the branch merged with main (PR #62, run 49562719216): 359 passed, 7 skipped, 1 failed. The failure was `t48.spec.ts:90` on desktop only: its Owner console account row was not found.
  - SA-07 lists `store_shipping_account` 100 rows per page. By the desktop run, earlier specs had pushed this store's account past page 1.
  - The spec's "Akun berikutnya" loop counted rows as soon as the URL changed, before the next page had rendered, so it walked past the row.
  - Fix: the spec opens `/admin/shipping?after=<account id − 1>` (the keyset is `id > after`), so the row is first on the page.
- Follow-ups in the same PR, found while checking the storefront after D-51:
  - Every storefront page inherited the root layout's platform title "Bukalaris" and description "bukalaris.com | Buka toko langsung laris". The home had no title of its own, and the collection, search, cart and promo pages carried the platform's description.
  - The shop layout now has `generateMetadata`. The title is the store's name, and pages still set their own. The description is the store's own, normalised and cut at 160 characters, or none at all: `null` replaces the inherited text, because Next's resolver sets `description` to `metadata.description ?? null`.
  - The promo hub's discounted list (`storefrontPromotions`) had `GROUP BY … LIMIT 100` and no `ORDER BY`, so the plan decided which 100 products showed, and in what order. It is now ordered by catalog id, the storefront's default order.
- Tests for the follow-ups:
  - `e2e/t4-storefront-pages.spec.ts` "metadata: the store's own name and description, never the platform's; a store without a description has none".
  - `test/t46-promotions.test.ts` "SF-01: the discounted list is the first 100 products in catalogue order, not in the order the rows happen to come back". The test walks `catalog_id_seq` downwards, so insertion order is the reverse of catalogue order (catalog ids are immutable).
- Commands for the follow-ups (heavy-run, lock `bukalaris-env`):
  - Vitest `t46-promotions`: 25/25.
  - `pnpm build`: exit 0.
  - Playwright `t4-storefront-pages` on mobile-320 + desktop: 20/20.
  - Web and db typecheck and lint: clean.
- Follow-up mutation checks. Each failed the named test and was then restored byte-identical:
  - P1, no `ORDER BY`: the t46 SF-01 test (`t46-promotions.test.ts:430`).
  - L1, the layout without metadata: the metadata test, title "Bukalaris" (`t4-storefront-pages.spec.ts:197`).
  - L2, an empty description falls back to the inherited one: the metadata test, one description tag (`:198`).
- Open: the pager border (`buttonVariants()`, global fix; fixed on `main` by PR #61, merged into this branch). `purchase`, `privacy`, `checkout2` and `signals` click a seeded product on the seed store's home, which is now newest first: "Kaos Katun Basic" stays on page one while `toko-a` has at most 23 newer active products (the seeded "Totebag Kanvas" is one), "Kopi Arabika 250g" while `toko-b` has at most 23; a grep finds about eight product creations a project in specs that sign in to the seed stores, and the full Playwright suite was not run. A same-slug cursor from another store is read as a position in this store's list (unsigned by design). Still pre-existing: the store home has no title; the promo discounted-products query has no `ORDER BY`. Not run: full Vitest, full Playwright, `pnpm verify:docker`.

## Stale documentation lines corrected (task/checkpoint-2026-12-16, 2026-12-16)

Docs only; nothing built or tested. Each line below was checked against the code or test it cites on this branch before the edit. Line numbers are those of the files after the edit.

- `docs/TASKS.md:21` (index, T-44): "Planned product work ... T-44 (taxonomy)" -> removed; T-44 is Done locally 2026-12-14 (`TASKS.md` T-44 Status, migration `0033_t44_product_taxonomy.sql`).
- `docs/TASKS.md:55` (T-3 Still open): CMS page revisions/preview on SC-07/SC-08, `SA-27`, `SC-30`, `SA-13` and `SC-31` listed as open -> removed or reworded: SC-07/SC-08 closed by D-48 (T-3 "Closed 2026-12-15" bullet), `SC-30` built by T-110 and `SC-31` seller half built by T-71 slice 2 (ARCH-5 rows in `docs/04-SYSTEM-ARCHITECTURE.md`), `SA-13` retired (D-29), `SA-27` has no route and no data for `seller_owned` (`17-UX...` direction change D-27). The nav ceiling reference now points to `storeShell` at `(storefront)/s/[store]/(shop)/_lib.ts:7`.
- `docs/TASKS.md:121` (T-10): "Still open: 480px Playwright project, `mobile`-theme checkout run, enum alignment" -> only SC-10 preview and UI-5 sign-off remain; evidence: `apps/web/playwright.config.ts` project `mobile-480`, `apps/web/e2e/theme-mobile.spec.ts`, no `mobile-480` left in `docs/openapi.yaml`, follow-up at `:122`.
- `docs/TASKS.md:221` (T-16): "Still open: rate limiting, Idempotency-Key, cursor pagination" -> only the remaining proposed endpoints; evidence: `packages/db/src/storefront/idempotency.ts` (`RL_STOREFRONT_API`), migration `0031` (`storefront_idempotency`), `listPublishedProductPage` in `packages/db/src/storefront/content.ts`, follow-ups `:222-223` (D-41, D-47).
- `docs/TASKS.md:252` (T-19): "Still open: rate limiting and Idempotency-Key on createCheckoutHandoff" -> rate limiting built, replay decided against (D-41 item 2); evidence: `packages/db/src/storefront/idempotency.ts`, follow-up `:253`.
- `docs/TASKS.md:894` (T-49 DEFERRED): "QR image rendering" -> built (T-78); evidence: `apps/web/src/components/qris-code.tsx`, T-78 "Done locally 2026-12-13".
- `docs/TASKS.md:1125` (T-63 DEFERRED): "SA-17 store ledger statement and SA-53 (T-37 finish)" -> built since, and no data for `seller_owned` (D-27); evidence: `(operator)/admin/stores/[id]/ledger/page.tsx`, `(operator)/admin/money/cod-reconciliation/page.tsx`, `console-routes.ts:24-25`.
- `docs/TASKS.md:1188` (T-71 Status): "Planned" -> "Partial (slice 2 seller half delivered locally 2026-12-15 ...; Owner register and slice 1 open)"; evidence: `packages/db/src/billing/export.ts`, the follow-up at `:1200`, T-50 line `:951`.
- `docs/TASKS.md:1267` (T-70 Not done): "no automated pre-activation check ... (OPEN)" -> closed 2026-12-14 by CHECK `store_slug_not_reserved_chk` (`packages/db/drizzle/0030_t50_t70_review.sql`); "session-bound CSRF tokens not done" -> built since by T-82 (`apps/web/src/lib/auth-csrf.ts`, T-82 Done locally 2026-11-05).
- `docs/TASKS.md:1291` (T-74 DEFERRED): "the access-event class (T-62)" -> purge built; evidence: `retention_purge_access_event` and `retention.access_event` in `packages/db/src/ops/jobs/retention.ts`.
- `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md:179`: "Not yet: QRIS image (T-78), live AutoLaris" -> "Not yet: live AutoLaris transport"; evidence: T-78 Done, `qris-code.tsx`.
- `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md:924` and `docs/04-SYSTEM-ARCHITECTURE.md:592` (SA-27): "P1 (T-37, T-49)" / "Planned (P1)" -> "Retired for `seller_owned` (D-27, D-32 item 6)", with "no route built, legacy `platform_held` only" in 04 as its direction change at `04:574` says (the map check accepts only Implemented, Planned, Pending or Retired); evidence: no `/admin/money/reconciliation` route in `(operator)/admin/money/` or `console-routes.ts`, `17-UX...:894`.
- `docs/RUNBOOK.md:495-499` (restore checklist box): "replaying `order_redaction` after a restore is not automated yet (T-43)" -> the rehearsal replays and prints `erasure_replayed=N expected=N`; evidence: `packages/db/src/erasure-replay.ts`, `scripts/db-restore-rehearsal.sh:46,68`, `RUNBOOK.md` rehearsal section.
- `docs/DEPLOY-COOLIFY.md:83` and `:196-208`: "`integration_tokens` has its own ring (implemented across T-48 ...)" and "the planned key ring (T-48)" -> rings exist for `shipping_credentials`, `payment_credentials`, `tax_identity`; `integration_tokens` is still the single `INTEGRATION_TOKEN_KEY` with a `v1.<iv>.<ct>.<tag>` envelope and no key id (`packages/db/src/storefront/signals.ts:54-67`), ring is open work under SEC-22 (no task yet), nothing described as built.
- `docs/adr/ADR-0013-...:3`, `ADR-0014-...:3`, `ADR-0016-...:3`: "Nothing is implemented / one root domain / every product is physical" -> "Implemented locally on `main` (T-102..T-117); nothing deployed"; evidence: `packages/db/src/payments/provider-accounts.ts`, `hostRootsFromEnv` in `packages/db/src/platform/host.ts`, `PRODUCT_KINDS` in `packages/db/src/schema.ts:177`.
- `docs/15-DELIVERY-MIGRATIONS.md:74-75`: "planned scenarios, bind them in T-18" -> names the commands that run them; evidence: root `package.json` scripts (`test`, `e2e`, `verify`, `verify:docker`, `verify:ledger`, `db:restore-rehearsal`), `.github/workflows/ci.yml`.
- `docs/README.md:154-156`: staged-pack promotion paragraph deleted; the repository owns the docs (`AGENTS.md`, README status line).
- `docs/tracks/t104-provider-accounts.md:85` and `docs/tracks/t106-autolaris-seller-key.md:150`: open points get a "Closed:" note; evidence: `PAYMENT_CREDENTIAL_RESEAL` in `packages/db/src/payments/jobs.ts:26`, SA-35 page `(operator)/admin/settings/providers/page.tsx` (PR #40).

Left unchanged:

- `STATUS.md` (S1, S2): owner is rewriting it.
- Rows about PR #62 and image variants (D-51, D-54): not merged.
- `docs/TASKS.md:46` and `:111` isolation registry counts (131 tables / 96 definer functions): confirming the number needs an import of `ISOLATION_REGISTRY` and `DEFINER_FUNCTIONS`, which this docs-only run did not do.
- `docs/tracks/t116-seller-terms.md:55` first bullet: still true until a review is recorded, and the second bullet already records that the SA-34 form is built.
- `docs/README.md:118` count line (126 tasks, dated 2026-12-01): a recount was not part of the evidence checked.
- `docs/DEPLOY-COOLIFY.md:127` (`KEYRING_INTEGRATION_TOKENS` "Optional ring form of `INTEGRATION_TOKEN_KEY`") and `docs/TASKS.md:621` (T-38 "new envelopes carry a `key_id`"): the same stale claim as the key ring row, not listed in it. Corrected after the agent run: the variable is read only as a collision check (`packages/db/src/shipping/credentials.ts:28`), and `sealToken` (`packages/db/src/storefront/signals.ts`) writes `v1` envelopes under the single `INTEGRATION_TOKEN_KEY` with no key id. The DEPLOY-COOLIFY row now says so; the TASKS line keeps its history and gains a dated correction.

## Dependency security overrides (task/checkpoint-2026-12-16, 2026-12-16)

- `pnpm audit` on `main` (ec626ee) reported 1 critical, 9 high, 17 moderate and 3 low. `pnpm audit --prod` reported 1 moderate and no high or critical.
- Every critical and high finding was in development tooling:
  - `cross-spawn` 7.0.6 under `eslint-config-next`, rated critical and high;
  - `body-parser` 2.3.0, `systeminformation` 5.33.15, `undici` 7.30.0 and `zod` 4.6.5, under the `shadcn` CLI and `eslint-plugin-react-hooks`.
- Changed: `pnpm-workspace.yaml` `overrides` gains range-limited entries, so only the vulnerable versions are replaced:
  - `body-parser@>=2.0.0 <2.4.0`
  - `cross-spawn@>=7.0.0 <7.1.1`
  - `systeminformation@<5.33.16`
  - `undici@>=7.0.0 <7.30.1`
  - `eslint-plugin-react-hooks>zod` and `@shadcn/registry>zod`, both set to `^4.6.6`

  The first set came from `pnpm audit --fix=override` and was reduced to one entry per package. A plain `zod@<4.6.6` override was tried first and removed. It also rewrote the zod range of the shadcn CLI's MCP SDK, which runs on `zod` 3.25.76, and that left an unmet peer that `main` does not have. The two parent-scoped entries leave `pnpm peers check` clean.
- Installed after the change: `body-parser` 2.4.0, `cross-spawn` 7.1.2, `systeminformation` 5.33.34, `undici` 7.30.5, `zod` 4.6.7, plus `zod` 3.25.76 for the MCP SDK.
- `pnpm audit` after the change: 0 critical, 1 high, 13 moderate, 3 low.
  - The remaining high is `zod` 3.25.76, development tooling only (`shadcn` > `@modelcontextprotocol/sdk`). The 3.x line has no patched release.
  - The production moderate is `esbuild` 0.18.20 under `better-auth` > `drizzle-kit` > `@esbuild-kit/*`, a development-server advisory. It is left as is: forcing esbuild past 0.24 in that loader chain is a larger change than the advisory warrants.
- Commands, run under heavy-run with lock `bukalaris-env`, on the first override set:
  - `pnpm install`: exit 0.
  - web lint: exit 0, no errors.
  - web and db typecheck: exit 0.
  - `pnpm build`: exit 0.
  - `migrations:check`: ok, 37.

  After the zod entries were re-scoped: `pnpm install` exit 0, `pnpm peers check` "No peer dependency issues found", and web lint and typecheck were run again: lint exit 0, typecheck exit 0. CI runs the full suite on the PR.
- Open: minor and patch upgrades are left for a dedicated PR with the full suite (`next` 16.5.1, `better-auth` 1.7.30, `drizzle-orm` 0.45.4, `@base-ui/react` 1.9.0, Tailwind 4.3.5, Playwright 1.66, `lucide-react`, `vitest` 5.1.2). The majors (`typescript` 7, `eslint` 10, `postgres` 4, `@types/node` 26) each need their own review.

## CI actions pinned to full commit SHAs (task/checkpoint-2026-12-16, 2026-12-16)

- The 2026-12-16 docs audit (gap G4) flagged that `.github/workflows/ci.yml` pinned actions to major tags, which can move. Its own header said "full-SHA pinning is pending until the tag->SHA mapping is verified", and the RUNBOOK pre-production checklist had the same item open.
- Changed: each `uses:` now names a full commit SHA, with the exact release in a comment. For every pin, the GitHub API showed that the release tag's commit is that SHA, and that the release is published (not a draft or a prerelease):
  - `actions/checkout`: `3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1, the commit `v7` pointed at);
  - `pnpm/action-setup`: `b906affcce14559ad1aafd4ab0e942779e9f58b1` (v4.3.0);
  - `actions/setup-node`: `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` (v7.2.0);
  - `actions/cache`: `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` (v6.1.0);
  - `actions/upload-artifact`: `cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2).
- The pins point at the same commits the major tags resolved to on 2026-12-16, so the jobs run the same action code as the last green runs.
- The workflow header now says how to move a pin. The RUNBOOK checklist item is ticked, and the T-26 status line in TASKS is corrected: the workflow has run on every PR since 2026-11-16.
- Checks: `actionlint .github/workflows/ci.yml` (1.7.12) passed. This PR's own CI run is the hosted proof.

## 2026-12-16 — T-10 theme preview before saving (D-56, branch `task/t10-theme-preview`)

- Built: `/seller/settings/preview?theme=responsive|mobile` (ARCH-5 SC-35), owner only (`settings.manage`), the store's real home in the chosen theme, `inert` frame (no links, search, cart or checkout), `noindex, nofollow`. `/seller/settings` links to it (owner only). Store comes from the seller session; the public storefront reads no preview input.
- Refactor so the preview does not fork the shell: `(shop)/_components/shell.tsx` (`ShellHeader`, `ShellFooter`) and `home-view.tsx` (`HomeView`) now serve the layout, the home page and the preview. No change in storefront output (t4-storefront-pages, content, theme-mobile specs green).
- Commands (heavy-run, lock `bukalaris-env`, one script):
  - `pnpm build`: exit 0 (before the specs, and again after the mutation checks).
  - Playwright `t10-theme-preview|t4-storefront-pages|content.spec|theme-mobile`, mobile-320 + desktop: 34 passed. After the mutations, the new spec alone on both projects: exit 0.
  - Cheap checks: `pnpm --filter web typecheck`, `lint`, `pnpm map:check`, `python3 docs/check-spec.py`.
- Mutation checks (each applied, built, new spec run on desktop, restored byte-identical):

| # | Mutation | Failing test |
|---|---|---|
| M1 | owner check removed (`if (false)`) | "preview is for the owner of the store only" (staff saw the frame) |
| M2 | shop layout takes its theme from an `x-theme` header | "the public storefront ignores every preview input; saving still changes the theme" |
| M3 | `?theme=` ignored, saved theme always drawn | "owner previews both themes…" and the public-storefront test (its preview step) |
| M4 | `inert` removed from the frame | "owner previews both themes…" (`inert` property) |
| M5 | `robots` index true | "owner previews both themes…" (meta robots `noindex`) |

  Not mutation-checked: a query parameter on the public page (a layout cannot read `searchParams`, so there is nothing to mutate there; the negative test still sends five query forms) and the signed-out redirect (seller layout, shared with every page).
- Screenshots: `docs/evidence/m1/{mobile-320,desktop}-t10-preview-{mobile,responsive}.png`. At 320 px the Mobile preview shows the store's own two products in a two-column grid inside the frame, no horizontal scroll; at 1440 px the Responsif preview shows the wide header with search, collection chips, the grid and footer.
- Open: previews saved name and description only, home only (D-56 item 6); ARCH-5 ID SC-35 was picked as the next free one, rename if the docs checkpoint takes it.

## T-25 product image resizing (task/t25-image-variants, 2026-12-15, D-54, backlog A2)

- What changed:
  - Uploads are re-encoded once by sharp 0.35.5 (`packages/db/src/storefront/media-variants.ts`, new): WebP (q80) at 320, 640, 960, 1280 and 1920 px, never enlarged, plus one JPEG (q80, flattened on white) at the top width. The EXIF orientation is applied; no EXIF/GPS, XMP, IPTC or ICC data survives; the original is not stored. One decode to raw pixels, then every width from them. Bounds: `limitInputPixels` 2^26, 2^24 for progressive/multi-scan JPEG and interlaced PNG, default `failOn`, a 30 s timeout per pipeline, only the JPEG/PNG/WebP buffer loaders, cache off, concurrency 1, one render per process, and a line of at most 8 uploads (2 per store; the rest `busy`).
  - `addProductMedia` order: sniff, 5 MB, 10000 px per side, then 2^26 pixels (`too_many_pixels`). Next, the owner and the 10-image count, checked before the render (SEC-8). Then the render, and finally the insert plus `persist(files)` in one transaction. A failed upload removes the files it wrote. `removeProductMedia` returns every key, plus a pre-D-54 original. `duplicateProduct` copies every file. The demo seed writes every file.
  - HTTP-13/14: `?w=<width>` serves one stored WebP width; no `w` serves the JPEG (also the feeds' `image_link`); any other value is a 404 (`mediaFile`).
  - `StoreImage` takes a required `sizes` and emits `srcset`, in the grid, the product image and thumbnails, the cart and the promo banner. Landing pages get `srcset`. The seller list asks for the smallest width.
  - `next.config.ts` sets `images.unoptimized: true`, so `/_next/image` answers 404 (it accepted any local URL before).
  - `sharp` is pinned exactly in the `apps/web` dependencies and the `packages/db` devDependencies. It was already in the lockfile as Next's optional dependency.
  - `scripts/verify-docker.sh` loads sharp in the web image through Turbopack's hashed external, encodes WebP and JPEG, and requires musl. New `VERIFY_BREAK=sharp`.
  - `scripts/db-restore-rehearsal.sh` checks every stored file of each row.
  - Docs: D-54, ARCH-5 HTTP-13/14, RUNBOOK "Media volume", the `verify:docker` and rehearsal descriptions, TASKS T-25.
- No schema change, no migration and no new table. The `media` row keeps its columns: the upload's type and size, now with the upright dimensions.
- Measured (dev machine, `renderVariants`, fresh process; the process rise is above a ~315 MB baseline):

  | Input | Time | Rise |
  |---|---|---|
  | 12 MP noisy JPEG with GPS EXIF (4.7 MB; files: 1920 WebP 684 KB, 1920 JPEG 614 KB, 640 WebP 16 KB) | 1.0 s | +52 MB |
  | 48 MP JPEG | 0.7 s | +56 MB |
  | 48 MP JPEG, orientation 6 | 1.5 s | +101 MB |
  | 64 MP JPEG | 0.9 s | +55 MB |
  | 50 MP PNG (every width from the source instead: 4.6 s) | 1.7 s | +118 MB |
  | 16-bit RGBA PNG at 8192², not interlaced | 4.0 s | +140 MB |
  | 4:4:4 progressive JPEG at 8192² (refused since the review fix) | 1.6 s | +413 MB |
  | 16-bit RGBA interlaced PNG at 8192² (refused since the review fix) | 5.3 s | +618 MB |
  | the same three kinds at 2^24 px (progressive 4:4:4 JPEG, progressive CMYK JPEG, 16-bit RGBA interlaced PNG) | 0.8 to 2.4 s | +125 / +163 / +178 MB |
  | 100 MP PNG | 1 ms | refused from the header |

- Commands:
  - Cheap checks, all clean: `pnpm --filter web typecheck`, `pnpm --filter web lint`, `packages/db` typecheck, `pnpm map:check` (120 route files, 142 rows), `python3 docs/check-spec.py`, `pnpm -s migrations:check`.
  - Vitest, the touched files, on the final code (`t25-media-variants`, `content`, `t3-sc03`, `t46-promotions`, `landing`, `demo`, `t111-digital-kind`, `t47-shipment-privacy`, `feeds`): 9 files, 96 passed.
  - Final run after the review fixes, as one `heavy-run` script: typecheck and lint (web, db), the 9 Vitest files (96 passed), `pnpm build`, then Playwright `e2e/t25-images.spec.ts` on mobile-320 and desktop. Every step exited 0, with 4 Playwright tests passed. The spec uploads a phone photo of 4 to 5 MB, with EXIF, through the seller form and checks:
    - the six stored files;
    - `srcset` and `sizes` on the home grid and the product page;
    - the picked candidate covers its slot and is at most 640 px wide;
    - only `?w=` WebP files are fetched, under a tenth of the upload's bytes;
    - the default URL (`src`, and the feeds' `image_link`, whose URL shape `feeds.test.ts` checks) is a 1920 px JPEG without EXIF, ICC or XMP;
    - host mode on `toko-a.localhost` works, and `toko-b.localhost` gets a 404;
    - no horizontal overflow at each screenshot;
    - removal deletes every file;
    - `/_next/image` is a 404.
  - An earlier Playwright run, before the review fixes: `content`, `feeds`, `security-headers`, `t3-sc03`, `t82-callers` and `t25-images` on both projects. 23 passed, 1 skipped and 2 failed on a t25 assertion of mine (`toMatchObject` with absent EXIF keys); after the fix t25 passed 4/4.
  - Not run after the review fixes: those other specs, and the `mobile-480` and `host-mode` projects. No e2e opens a collection page with an uploaded image; the collection grid is the same `ProductGrid`, with the same `sizes`, as the home grid.
  - `pnpm verify:docker` (`IMAGE_TAG=a2img`, run before the review fixes; no Dockerfile or dependency change since, so not rerun): exit 0 with `sharp=webp+jpeg/musl/vips-8.18.7`, 104/104 policies, worker and cleanup proofs. With `VERIFY_BREAK=sharp` it exits 1 ("Could not load the "sharp" module using the linuxmusl-x64 runtime"). Web image 327 MB, of which sharp is 19.6 MB (musl libvips 18.1 MB); the migrate image (299 MB) has no sharp or libvips.
  - Restore rehearsal: its new SQL was checked on sample rows (widths 4032, 800, 300, 320, 1920 give exactly the keys of `mediaFileKeys`). The full `pnpm db:restore-rehearsal` was not run.
  - Run after the agent's report, on the committed tree (heavy-run, lock `bukalaris-env`):
    - `pnpm build`: exit 0.
    - Playwright `content`, `feeds`, `security-headers`, `t3-sc03`, `t82-callers`, `t25-images`, `t113`, `t37`, `landing`, `t46`, `catalog`, `purchase`, `theme-mobile`, `host-mode`, `host-mode-two-root`, on every project the config runs them in: 88 passed, 1 skipped, in 10.1 min.
    - `pnpm db:backup`: exit 0.
    - `pnpm db:restore-rehearsal`: exit 0, with `media_refs=20/20` (public) and `2/2` (private).
    - The same rehearsal with one `-320.webp` removed from a copy of the media directory: exit 1, with `media_refs=19/20`, as it must be.
    - `pnpm verify:docker` was not rerun: no Dockerfile or dependency change since it passed.
- Mutation checks. Each mutation was applied alone and failed the named tests, then the file was restored and its hash checked. Vitest test names are shortened; t25 means `t25-media-variants`.

  | # | Mutation | Failing tests |
  |---|---|---|
  | M1 | widths not capped at 1920 | t25 phone photo, never enlarges, pixel cap |
  | M2 | small images enlarged | t25 never enlarges |
  | M3 | PNG instead of WebP | t25 phone photo, never enlarges |
  | M4 | WebP instead of the JPEG | t25 phone photo, never enlarges |
  | M5 | encoded from the source with `keepMetadata()` | t25 phone photo |
  | M6 | `autoOrient: false` | t25 orientation |
  | M7 | no header pixel check | t25 pixel cap |
  | M8 | `limitInputPixels: false` | t25 pixel cap |
  | M9 | cap lowered to 50.4 MP | t25 pixel cap (64 MP refused) |
  | M9b | cap raised to 2^27 | t25 pixel cap |
  | M10 | `failOn: "none"` | t25 truncated |
  | M11 | render before sniffing | t25 sniffs first, pixel cap, count before the render |
  | M12 | no loader block | t25 sniffs first |
  | M13 | no line | t25 one at a time |
  | M14 | no owner and count check before the render | t25 count before the render; content "validates bytes, orders images…" |
  | M15 | removal returns only the old key | content "validates bytes…"; t46 "deleting the promo banner image…" |
  | M16 | duplicate copies only the JPEG | t3-sc03 "copies the product as a draft…" |
  | M17 | `?w=` without the strict pattern | t25 phone photo (`0640`, ` 640` served) |
  | M18 | no store filter in `getPublicMedia` | t25 phone photo (the platform-pool read). The first run missed it because RLS also hides the row; the assertion was added after the review. |
  | M19 | no 2^24 cap for interlaced input | t25 interlaced cap |
  | M20 | no per-store place limit | t25 the line |
  | M21 | no total place limit | t25 the line |
  | M22 | places never released | t25 the line and the later tests |
  | E1 | `images.unoptimized` removed, rebuilt | e2e "the Next.js image optimizer is off" on both projects (`/_next/image?url=/api/health` answered 421, not 404) |
  | E2 | grid `sizes` set to `100vw`, rebuilt | e2e t25 main test on both projects, at its `sizes` attribute check |

  In the E1 run the main t25 test also failed, on a host-mode assertion of mine (`naturalWidth` is density-corrected for a `w` candidate). It was fixed before the final run and now reads the served file.
- Independent review (separate agent, read-only, on a frozen snapshot of the change). Findings and fixes:
  - P1: progressive and multi-scan JPEG and interlaced PNG are decoded as a whole frame before any shrink. At 2^26 px, crafted files under 3 MB raised the process by 413 MB (4:4:4 JPEG) and 618 MB (16-bit RGBA PNG, 5.3 s), so D-54's memory claim was too low. Fixed: a 2^24 px cap for libvips `interlaced` input, checked from the header before the decode; the worst case measured now is +178 MB. New test "interlaced cap" and mutation M19; D-54 numbers corrected.
  - P2: the render line had no limit, and concurrent uploads all passed the pre-render count check. Fixed: at most 8 uploads in the line and 2 per store; the rest are refused at once with `busy`. New test "the line" and mutations M20–M22.
  - P3: a failed upload left the files already written. The action now removes them, as `duplicateProductAction` does; each key is recorded before its write.
  - P3: every render failure showed the seller `bad_image`. Now only decoding maps to `bad_image`/`too_many_pixels`; an encoder failure propagates as an internal error.
  - P3: the restore rehearsal checked only the JPEG. It now lists every stored file.
  - P3, tests:
    - The e2e byte sum could miss late bodies; it now awaits them.
    - Host mode was untested; the e2e now loads the image on `toko-a.localhost` (host-relative candidates, `?w=` kept by the rewrite) and gets a 404 on `toko-b.localhost`.
    - M18 was recorded as missed; fixed, see the table.
    - Left: both projects run at DPR 1. The slot check multiplies by `devicePixelRatio`, but no DPR-2 run exists.
  - P3, outside D-54: buyer transfer proofs (T-113) are still stored and served as uploaded, EXIF/GPS included. Recorded as open.
- Open:
  - Object storage: T-25 stays open for it.
  - Buyer transfer proofs keep their EXIF/GPS. A follow-up could re-encode them the same way.
  - Pre-D-54 demo rows show no image, and the rehearsal counts them as missing, until `pnpm db:seed:demo --reset`. `duplicateProduct` on such a row fails with `media_missing`.
  - On `main` since this branch: `f3fef89` (D-53). `docs/DECISIONS.md` and `BUILD-LOG.md` conflict only as appends. The other shared files (`security-headers.spec.ts`, `landing-renderer.tsx`, RUNBOOK, TASKS, docs/04) merge cleanly (`git merge-file`).
  - Pre-existing: the e2e web server's worker logs `relation "job" does not exist` until global setup has migrated the database.

## T-25 merged with main after #62 and #66 (task/t25-image-variants, 2026-12-16)

- The merge with `main` after #62 broke two lines of #62's `e2e/t4-storefront-pages.spec.ts`. Both are fixed in the spec; no app code changed:
  - **Cover seed.** The seed wrote its cover through the old single-key `addProductMedia` writer. Under D-54 the writer receives every rendered file, so `join()` got an array and the seed threw. The seed now writes each file under its own key.
  - **Cover assertion.** The assertion expected `naturalWidth` 64, the stored original. Under D-54 the cover is served through `srcset` with a `64w` candidate (a 64 px upload is never enlarged), so `naturalWidth` is density-corrected to the card width under `sizes`: 160 at 320 px and 261 on desktop. The spec now waits until the image is decoded from its only candidate, `?w=64`.
- `pnpm-lock.yaml` merged without a conflict (sharp from this branch, the security overrides from #66); `pnpm install --frozen-lockfile` passes on the merged tree.

## better-auth 1.7.7 → 1.7.30 (task/better-auth-1.7.30, 2026-12-16)

- **Why.** The vendor published eight repository advisories on 2026-11-03, all fixed in 1.7.16, and `pnpm audit` reported none of them:
  - GHSA-hwq2-v29r-p69r (email-change links)
  - GHSA-g95c-wqvr-8c3j (admin plugin)
  - GHSA-gv75-j3v8-3crm (passkey)
  - GHSA-fvxx-76fc-893x (revoked sessions with the cookie cache or secondary storage)
  - GHSA-c85h-5mrr-mgx4 (organization)
  - GHSA-x8j7-xh58-rv6x (stripe)
  - GHSA-9hm7-xhfp-cx58 (OAuth unverified e-mail)
  - GHSA-48c2-w96j-mv3m (kysely MySQL)

  `apps/web/src/lib/auth.ts` uses email and password (signup off), the two-factor plugin and `nextCookies`. It uses none of the affected features, so no advisory applies to this configuration. The upgrade is defence in depth.
- **The 1.7.30 package compared with the installed 1.7.7, read without executing it:**
  - **HTTP endpoints:** the set of `createAuthEndpoint` paths is identical (126). `CLOSED_OVER_HTTP` needs no new entry.
  - **Password reset (`api/routes/password.mjs`):** 1.7.30 checks the token and its expiry. It then consumes it, revokes the sessions and writes the password, in that order. The token is still single use under concurrent requests: the consume is one atomic `DELETE … RETURNING` in the drizzle adapter, and a second request gets `INVALID_TOKEN` before it changes anything. These steps run without a database transaction here, because we pass no `transaction` option and the adapter default is off. Revocation now comes before the password write; in 1.7.7 it ran after `onPasswordReset`. The request route's unknown-e-mail branch is unchanged, so the AU-02 comment in `auth.ts` now cites 1.7.30.
  - **Auth tables:** the `@better-auth/core` `db/internal.mjs` diff is imports and exports only. `getAuthTables()` is unchanged; the `schema.ts` comment now says so.
  - **Two-factor secrets:** TOTP secrets and backup codes are still encrypted with `ctx.context.secretConfig` and the backup-code `secret`, the same key sources as 1.7.7 (RUNBOOK line updated).
  - **Secrets:** a missing secret is still refused (`BETTER_AUTH_SECRET is missing`), and the default secret in production (DEPLOY-COOLIFY line updated).
  - **Rate limiting:** the rate limiter still takes `customStorage` (T-83, D-26).
  - **Two-factor plugin (149 changed lines):** a refactor. The inline create-session, set-cookie and delete-old-session sequence moved into a `replaceSession` helper (`plugins/two-factor/session.mjs`). It is still called on enable with otp, on disable and on enrol-verify, so the session rotation is kept. My first reading said it was dropped, and the independent review corrected that.
    - The trust-device check moved into `readSignInTwoFactorState`; the checks are unchanged.
    - One real change: a rotated session keeps the old session's `createdAt`. Our "newest session" display then stops moving on MFA enrolment or disable. D-21 and step-up read `session_mfa.verified_at`, so they are unaffected.
    - Our `after` hook records MFA on `ctx.context.newSession ?? ctx.context.session`. That resolves to the replacement session at enrolment and the current session for step-up.
- **Lockfile:**
  - the better-auth family moves to 1.7.30;
  - better-call goes from 1.4.0 to 1.4.6 and `@better-auth/utils` from 0.4.2 to 0.5.2;
  - a stale zod 4.6.5 copy (below the 4.6.6 fix) dropped out of the tree.

  After the merge with `main` (#66 overrides), `pnpm install --frozen-lockfile` passes, and `pnpm audit --prod` reports only the known moderate (esbuild via drizzle-kit).
- **Docs:** the DECISIONS versions table, docs/04 stack line, DEPLOY-COOLIFY, RUNBOOK, and the T-96 follow-up in TASKS. The historical 1.7.7 mentions are left as they were: ADR-0004, the D-26 context, and dated evidence lines in TASKS.
- **Checks (before the merge with `main`):**
  - db and web typecheck, and web lint: exit 0.
  - Vitest `accounts.test.ts` plus every test file that touches `rate_limit`: 21 files, 378 tests passed.
  - `pnpm build`: exit 0.
  - Playwright `auth-csrf`, `accounts`, `t17` (MFA enrolment, backup codes, recovery), `host-mode` and `t45` on desktop: 23 passed.
  - CI runs the full suite.
- **Independent review (separate agent, read-only; 2026-12-16): merge-ready with should-fix items.**
  - No session reaches `/admin` without a verified second factor, and the MFA record lands on the session in use.
  - The `MFA_METHOD`, `PENDING_MFA` and `CLOSED_OVER_HTTP` paths are unchanged.
  - The suspended-user veto, `disableSignUp`, the origin check and our `customStorage` rate limiting are unchanged.
  - Two should-fix doc errors in this entry: "rotation dropped" and "one transaction". Both are corrected above.
  - Should-fix, before merge: a test that pins the enrolment rotation and D-21. The spec is `e2e/accounts.spec.ts`, the enrolment branch of the operator test.
    - The session cookie changes across `/two-factor/verify-totp`.
    - The pre-enrolment cookie no longer authenticates: `/api/auth/get-session` returns null and `/admin` goes to `/login`.
    - The new session opens `/admin`.
    - A second context signed in before enrolment is sent to `/login` (D-21).
    - Each check needs its mutation: swap the hook to `session ?? newSession`; drop `deleteSession` in the library's `replaceSession`; remove the D-21 check in `context.ts`.
  - **Should-fix done (2026-12-16).** The test is the enrolment branch of the operator test in `e2e/accounts.spec.ts`.
    - **First draft.** It still passed under two of its three mutations. The reason: once the code is accepted, the enrolment page ends every other session of the user (`security-enrol.tsx` calls `/revoke-other-sessions`). In a browser test that call hides both the library rotation and D-21.
    - **The fix.** The test now asserts that the page sends that request, then stops it with a route abort, as a tab closed too early would. The rotation and D-21 then each show on their own.
    - **Positive controls before enrolment.** The captured cookie and the second device each resolve to a session id at `/api/auth/get-session`.
    - **Mutation check.** Each step was a build, then `playwright test e2e/accounts.spec.ts --project=desktop -g "operator must enrol TOTP"`. Every mutation was restored and checked with `cmp`.

      | Mutation | Result |
      |---|---|
      | none | passed (30.5 s) |
      | MA: the hook reads `session ?? newSession` | failed. The MFA record for the deleted old session violates its foreign key, `verify-totp` errors, and the page never sends the revoke request |
      | MB: `deleteSession` removed from the library's `replaceSession` | failed: "the replaced session no longer authenticates" (a session id came back) |
      | MC: the D-21 check removed from `lib/context.ts` | failed: the second device opened `/admin` (`waitForURL` `/login` timed out) |
      | MD: the page's `/revoke-other-sessions` call removed | failed: the request was never sent (`waitForRequest` timed out) |
      | clean rebuild | passed (30.1 s) |
  - Pre-existing, the same in 1.7.7, recorded as T-128 and T-129:
    - TOTP verification on an already signed-in session has no per-user attempt budget, only 3 per 10 s per IP. A stolen session from before enrolment could guess codes until one hits. Fix with a per-user budget on `/two-factor/verify-*` and/or revoking the user's other sessions at enrolment.
    - Clients may send `trustDevice: true`, which lets sellers and affiliates skip TOTP for 30 days. Operators still loop back to `/login`, so there is no bypass. Optionally strip it in the auth route.

## T-129: no trusted devices (task/t129-no-trusted-devices, 2026-12-16)

- **Owner decision (D-59).** Trusted devices are removed for everyone.
- **Change.** The `before` hook in `apps/web/src/lib/auth.ts` refuses a request whose body carries `trustDevice` (400 `TRUST_DEVICE_DISABLED`).
  - It runs before the endpoint reads the code.
  - Better Auth 1.7.30 creates the trust cookie only in `verify-two-factor.mjs`, when `ctx.body.trustDevice` is set.
- **Test.** In `e2e/t17.spec.ts`, after the closed-route checks, one verify request with `trustDevice: true` and a wrong code gets 400 with that code. One request only, so the test stays clear of the verify rate limit.
- **Mutation.** The refusal was removed and the app rebuilt. t17 failed with "trustDevice refused": expected 400, received 401 (the endpoint read the code). The file was then restored and checked with `cmp`.
- **Clean rebuild.** `t17` and `accounts` on desktop + mobile-320: 12 passed.
- **Checks.** Web typecheck and lint 0.

## CI verify timeout 60 → 80 minutes (task/ci-timeout-80, 2026-12-16)

- `.github/workflows/ci.yml`: `verify` now has `timeout-minutes: 80`. The comment records why.
- Measured: green `verify` runs on 2026-12-16 took 44 to 58 minutes: #67 44m28s, #66 49m25s, #65 50m49s, #69 56m3s, #70 57m41s, #68 57m59s, #72 58m5s. That leaves at most two minutes of margin under the old 60.
- The `image` job is unchanged (about 2 minutes, `timeout-minutes: 30`).
- Upgrade path, if runs keep growing: shard the E2E projects across jobs (T-100 follow-up in `docs/TASKS.md`).

## Minor and patch dependency upgrades (task/deps-minor-2026-12-16, 2026-12-16)

- Versions (exact pins, old to new): next and eslint-config-next 16.4.5 to 16.5.1; react and react-dom 19.2.8 to 19.3.1; @types/react 19.2.18 to 19.3.4; @types/react-dom 19.2.7 to 19.3.0; @base-ui/react 1.8.0 to 1.9.0; lucide-react 1.52.0 to 1.91.0; tailwindcss and @tailwindcss/postcss 4.3.3 to 4.3.5; drizzle-orm 0.45.3 to 0.45.4; vitest 5.0.3 to 5.1.2; @playwright/test 1.63.0 to 1.66.0; cn 0.4.0 to 0.5.2; shadcn 4.21.1 to 4.24.1. Untouched: better-auth (PR #68), TypeScript 7, ESLint 10, @types/node 26, postgres 4, `overrides` in pnpm-workspace.yaml.
- Read: bundled Next docs (`node_modules/next/dist/docs`, upgrading/version-16.md and the 16.5 changelog rows). 16.5 removes `experimental.lockDistDir` (we do not set it) and adds `router.prefetch` kinds, `Link` prefetch values and Turbopack options (all additive). Our scripts use `eslint` and `next build/dev/start/typegen`, not `next lint` or `--no-lint`; `next.config.ts` and `src/proxy.ts` use nothing removed. No code or config change was needed.
- cn 0.5.0 drops Node 20 (needs Node 22+). We import only `cn` (`import { cn } from "cn"`, `src/lib/utils.ts`), unchanged API; 0.5.1/0.5.2 are patches (tailwind-merge parity, type exports). Node is 24 in `.nvmrc` and the Dockerfile, but the root `engines.node` still says `>=20.9.0` (not changed here; follow-up if wanted).
- @base-ui/react 1.9.0 release notes skimmed; used only in `components/ui/{button,badge,dialog,input}.tsx`. Relevant entries are bug fixes (Dialog nested/trigger association, Field/Input focus, native disabled); no breaking change for these.
- Commands and results: `pnpm install` ok; `pnpm install --frozen-lockfile` ok (already up to date); `pnpm peers check` no peer dependency issues; playwright chromium installed. Then, under `heavy-run --lock bukalaris-env`: `pnpm -r typecheck` exit 0; `pnpm --filter @bukalaris/web lint` exit 0; `pnpm -s map:check` ok (120 route files, 143 rows); `pnpm -s migrations:check` ok (37 entries); `pnpm build` ok (Next.js 16.5.1 Turbopack); `packages/db` `pnpm vitest run` 99 files, 1796 tests passed; Playwright (`E2E_PORT=3360`, desktop and mobile-320, purchase/content/security-headers/theme-mobile/t4-storefront-pages/accounts) 47 passed, 1 skipped. `git checkout -- docs/evidence` run afterwards; no untracked PNG left.
- Open issues: none from this change.
- Follow-up in the same change: `cn` 0.5.2 declares `engines.node >=22`, so the root `engines.node` goes from `>=20.9.0` to `>=22`, and the matching AGENTS.md and D-1 lines change with it. Every runtime already uses Node 24 (`.nvmrc`, both Dockerfile stages, CI through `node-version-file`).

## T-130: T82 refusal of repeated cookies under Next 16.5 (task/deps-minor-2026-12-16, 2026-12-16)

- **The failure.** CI run 49630156553 on #71 was cancelled at 60 minutes after 19 E2E failures.
  - The first was `[mobile-320] auth-csrf.spec.ts:53` (T82): a server action carrying two identical copies of the session cookie changed the product title.
  - The other 18 failed only because the seeded product was no longer called "Kaos Katun Basic".
- **Bisect.** One T82 run each, on the same tree:
  - Playwright 1.66 and 1.63 both fail on Next 16.5.1.
  - Next 16.4.5, with every other upgrade kept, passes (1 passed, 14.2 s).
  - Route handlers kept refusing: csrf-token 403, sign-out refused. Only the header that pages and actions read had lost the repeated name.
- **Fix (D-58).** The proxy passes the repeated names from the raw header in `x-bl-duplicate-cookies` and always overwrites it. `duplicatedCookie` in `lib/auth-csrf.ts` checks that list as well as the header it reads.
- **Mutation.** The proxy line that sets the header was removed and the app rebuilt on Next 16.5.1. T82 failed: "identical: original seller mutation did not persist". The line was then restored and checked with `cmp`.
- **Clean rebuild on Next 16.5.1.** `auth-csrf`, `purchase`, `channels` and `orders` on mobile-320 + desktop: 32 passed.
- **Merge of main** (after #65 and #68): `BUILD-LOG.md` and `pnpm-lock.yaml` conflicted.
  - The lockfile was regenerated from the merged manifests: the deps side kept, better-auth 1.7.30 from main.
  - `pnpm install --frozen-lockfile` passes.

## UI slice 1: admin visual foundation and shared shell (task/ui-visual-foundation, 2026-12-16)

- Decided: D-55 (direction A "Petrol" of three; palette roles with measured contrast; system UI stack; 8 px radius; widths; scope; shell; focus; overview hierarchy). `docs/10` baseline rows and UI-8 status updated; task T-127.
- Changed:
  - Tokens: `apps/web/src/app/globals.css` adds the admin roles under `:root:has(.admin-ui)` (Owner console overrides under `[data-tone="platform"]`), keeps the storefront values under `:root, .storefront-tokens`, styles the drawer (`.admin-drawer`) and draws one 2 px focus outline on admin pages.
  - Shell: `AdminShell` (top bar with menu button, brand, store or platform context, tools and account; sidebar from 64rem; work area up to 96rem), `ShellNav` (the `<nav>` is a `popover="auto"` drawer below 64rem), `ShellMenuButton`, `ConsoleNav` restyled as a sidebar with the UX-22 DOM unchanged, `NavLink` for the affiliate list; the unused `external` nav item branch was removed.
  - Shared: `PageHeader` title 24 px bold; outline buttons draw `--input` (identical under `:root`); table header in sentence case on the canvas; "Lapor masalah" outlined, "Keluar" quiet (icon only below 640 px, name kept).
  - Overviews: Seller (`/seller`), Owner console (`/admin`) and Affiliate (`/affiliate`) open with "Perlu tindakan"; the Owner console shows page names for open issue reports and lists sources without overview numbers as plain links; the setup checklist heading is now `h3` under that section.
  - Seller landing-page preview wraps the renderer in `.storefront-tokens`.
- Commands outside the lock: `pnpm --filter web typecheck` and `pnpm --filter web lint` clean after the last edit; `pnpm map:check` ok (120 route files, 143 rows); `node scripts/token-contrast.mjs` exit 0 (19 pairs for each console).
- Heavy runs (`heavy-run --lock bukalaris-env`, Playwright on mobile-320 + desktop):
  - First build: `ui-shell` 12/14. The storefront token test pinned oklch() literals, which the production CSS minifier rewrites to lab(); it now compares the root with a `.storefront-tokens` probe. `ui ops accounts content t62 t63 t68 capabilities dashboard orders t50 t37 t104 t117 t107 t110`: 112 passed, 2 skipped, 2 failed. `accounts.spec.ts:151` failed on both projects with a strict-mode violation: `getByRole("heading", { name: "Ringkasan" })` matches by substring and also found the new h2 "Belum tersedia di ringkasan", which is now "Belum tersedia di sini".
  - Final build: `ui-shell` 16/16, and 16/16 again after the top bar check was added; `accounts ops dashboard t117` 24 passed, 2 skipped.
  - Storefront proof: a temporary spec (deleted afterwards) started origin/main 1882590 from a separate standalone build on port 3360 against the same e2e database and compared home, product page and checkout: 0 differing pixels at 320 and 1440 px, on the first and on the final build.
- Mutation checks (sources backed up, restored and compared with `cmp`; one build per group; the last build is clean):

  | # | Mutation | Failed test (mobile-320 / desktop) |
  |---|---|---|
  | M1 | admin tokens on `:root` instead of `:root:has(.admin-ui)` | "storefront home, product page and checkout keep the platform tokens out" (both) |
  | M2 | drawer `popover="manual"` | "navigation: a sidebar on wide screens, a labelled drawer …" (mobile-320; desktop has no drawer) |
  | M3 | skip link to `#content` | "skip link: the first Tab lands on it and Enter moves focus into main" (both) |
  | M4 | Seller layout without the `finance.read` filter | "capability filtering: staff never see the owner-only items …" (both) |
  | M5 | Owner console token override never matches | "Owner console reads differently from Seller Admin at a glance …" (both) |
  | M6 | top bar `flex-nowrap` | first survived: the squeezed bar overlapped without scrolling, and `noOverflow` compared with `innerWidth`, which grows when the mobile browser zooms out. After `barFits` (every top bar link and button inside the viewport and clear of the others) and a `clientWidth` comparison: "no horizontal scroll …" failed with "/seller: top bar" (mobile-320) |
  | M7 | no `aria-current` on section pages | "navigation …", "navigation without JavaScript …", "Owner console reads differently …" (both) |
  | C1 | `scripts/token-contrast.mjs` on a scratch copy with muted text `#8a9896` | exit 1, "FAIL 2.99:1 (min 4.5) --muted-foreground #8a9896 on --background #ffffff muted text on surface" and five more pairs |

- Specs changed: `e2e/helpers.ts` gains `inMenu(page, step)`, which opens the drawer when the "Menu" button is visible, runs the step and closes it with Escape (below 64rem the navigation is hidden until the drawer opens, and `getByRole` skips hidden elements). `dashboard`, `t62`, `t63`, `t68`, `capabilities`, `ops`, `t50`, `t37`, `t104` and `ui` run their navigation assertions and clicks inside it (no change on desktop; `ui` opens the drawer by keyboard before its keyboard walks). `orders.spec.ts:79` counted every button on the page to prove nothing is left to do; the shell now has its own buttons, so it counts buttons in `main`. New `e2e/ui-shell.spec.ts` (8 tests). The rewritten `docs/evidence/m1` baselines were restored; the six new `*-ui-shell-*.png` files there are the new spec's evidence.
- Not run: the full Playwright suite, Vitest (no package code changed), `pnpm verify:docker`; no independent review and no owner visual approval yet.
- Open: see T-127 "Left open".

## UI slice 1 merged with main after #67 (task/ui-visual-foundation, 2026-12-16)

- `main` brought #67, the theme preview (D-56). Its frame sits inside the seller admin page, so after D-55 the admin palette on the root would have restyled the store inside it.
  - The frame now carries `storefront-tokens` with `bg-background text-foreground`, as the landing-page preview does.
  - The `globals.css` comment names both previews.
- `e2e/t10-theme-preview.spec.ts` asserts the frame's `--background`, `--foreground` and `--primary` equal those of a `.storefront-tokens` probe and differ from the admin root.
- Mutation: `storefront-tokens` removed from the frame, rebuilt, then `playwright test e2e/t10-theme-preview.spec.ts --project=desktop`. Result: 1 failed, "the preview frame uses the storefront tokens" (received the admin values `#fff|#142321|#0a6170`). The file was then restored and checked with `cmp`.
- Clean rebuild: `t10-theme-preview` and `ui-shell` on desktop + mobile-320: 22 passed.
- Web typecheck and lint 0, `map:check` ok, `token-contrast` exit 0, `check-spec` PASS. Only `BUILD-LOG.md` and `docs/DECISIONS.md` conflicted (append-only; D-55 before D-56).

## UI slice 2: public Bukalaris pages and one auth layout (task/ui-public-identity, 2026-12-16)

- Base: PR #70 (`origin/task/ui-visual-foundation` 1c1aada). Decided: D-57 (the D-55 values under `.brand-ui` for the platform home and the identity pages; one auth layout). Task: T-127 follow-up.
- Changed:
  - Scope: `apps/web/src/app/globals.css` adds `:root:has(.brand-ui)` to the D-55 block and to the 2 px focus rule; `scripts/token-contrast.mjs` checks the new pair (wordmark `--primary` on `--canvas`: 6.55:1, 6.27:1 on the Owner console canvas) and exits 1 when `.brand-ui` stops sharing the D-55 block.
  - Layout: new `components/brand-shell.tsx` (`.brand-ui`, text wordmark, brand line footer, a content column the page passes in) and `(identity)/layout.tsx` (one card, max 28rem; the page's `<h1>` first). `(identity)/account/layout.tsx` removed; `/login` and `/invite/[token]` drop their own `<main>` and card. `/login` gets a real `<h1>` ("Masuk ke Bukalaris", was a `<div>`) and a helper line; `/account/recovery/reset` gets a helper line on the valid link.
  - States: new `components/notice-message.tsx`, the `Notice` markup without server imports (`Notice` imports `@bukalaris/db` through `lib/errors.ts`, so the client forms could not use it); `Notice` renders through it with an unchanged DOM. Every inline `role="alert"` / `role="status"` paragraph of the identity pages now goes through `Notice` (server) or `NoticeMessage` (client); ids and `aria-describedby` are kept.
  - Fields: sign-in identifier `autocomplete="username"` (was `email`; the field stays `type="email"`, `name="email"`, `id="email"`); read-only invitation e-mail `autocomplete="username"`; the others were already right and are now asserted (`email` on recovery, `current-password`, `new-password`, `one-time-code`).
  - WEB-01: `(platform)/page.tsx` is the brand page: wordmark, `<h1>` "Buka toko langsung laris", two sentences, "Masuk" to `${APP_ORIGIN}/login` (`surfaceOriginsFromEnv`, `force-dynamic`). Copy sources in `docs/02-PRD.md`: line 8 (Market: Indonesia), lines 53–54 ("Seller configures store profile, catalog, inventory, collections, CMS pages, menus, branding tokens, enabled delivery/payment methods, and order handling."), line 34 (D-27: "Buyer money and COD cash go to the seller; Bukalaris holds no seller money and earns the subscription only").
  - Docs: D-57; ARCH-5 rows AU-01, AU-02, AU-04, AU-05, AU-06 and WEB-01 (`docs/04`); `docs/10` evidence line; T-127 follow-up.
  - Links: the identity pages' text links ("Lupa kata sandi?", "Kembali ke halaman masuk", "Ke halaman masuk", "Minta tautan baru", "Masuk dengan kata sandi baru", "Lanjut ke …") and the code-type toggle are petrol and underlined (`text-primary underline`, 7.10:1 on the card). In the first screenshots they were plain grey or black text and did not read as links.
- Commands outside the lock: `pnpm --filter web typecheck` and `pnpm --filter web lint` clean after the last edit; `pnpm -s map:check` ok (120 route files, 143 rows); `node scripts/token-contrast.mjs` exit 0 (20 pairs for each set; new: wordmark 6.55:1, 6.27:1 on the Owner console canvas).
- Heavy runs (`heavy-run --lock bukalaris-env`, `E2E_PORT=3370`, Playwright on mobile-320 + desktop):
  - First build: `ui-public` 8/10. The two failures were the focus check reading `outline-color` during the 150 ms `transition-colors` animation (`oklab(… / 0.85)` on the way to the ring colour); the check now polls (2 s). No product change.
  - Storefront proof: a temporary spec (deleted afterwards) started a standalone build of `origin/task/ui-visual-foundation` 1c1aada (worktree `ui2pub-base`) on port 3375 against the same e2e database and compared the storefront home and checkout (`/checkout`, one cart shared by both servers through the host cookie): 0 differing pixels at 320 × 720 and 1440 × 900. Images: `docs/evidence/ui-visual/ui2-storefront-{home,checkout}-{320,1440}-{before,after}.png`.
  - Final build (after the link change): `ui-public` 10/10 (5 tests on mobile-320 and desktop); the evidence re-shoot again 0 differing pixels for the storefront home and checkout at both widths; `accounts t17 auth-csrf security-headers ui-shell` 57 passed, 1 skipped (`security-headers.spec.ts:182` is desktop-only by design); `host-mode.spec` on its own `host-mode` project (the mobile-320 and desktop projects ignore it in `playwright.config.ts`) 16 passed. The temporary evidence spec was deleted afterwards.
- Mutation checks (one build with all seven; sources backed up, restored and compared with `cmp`, then a clean rebuild):

  | # | Mutation | Failed test (projects) and message |
  |---|---|---|
  | M1 | sign-in identifier `autocomplete="email"` | "auth fields carry the right autocomplete tokens and accept paste …" (both): "autocomplete of #email on /login" |
  | M2 | `onPaste={(e) => e.preventDefault()}` on the reset form's confirm field | same test, soft assertion (both): "paste into #confirm on /account/recovery/reset" |
  | M3 | the D-55 block on `:root` instead of `:root:has(.brand-ui)` | "public pages wear the D-55 values on .brand-ui; storefront, product page and checkout keep theirs" (both): "storefront home", `canvas` "#f4f6f6" instead of "" |
  | M4 | the `.brand-ui` focus rule removed | "public pages show one 2 px focus outline in the focus colour" (both): "/login", "none 1px oklab(… / 0.5)" instead of "solid 2px rgb(10, 97, 112)" |
  | M5 | "Masuk" to `${APP_ORIGIN}/masuk` | "WEB-01: / is the brand page …" (both): URL "http://localhost:3370/masuk" |
  | M6 | auth card `min-w-[22rem]` | "public pages keep 24 px targets and reflow at 320 px …" (mobile-320): "horizontal scroll" on all seven identity URLs; desktop unaffected |
  | M7 | "Lupa kata sandi?" without `min-h-6 py-1` | same test (both): "/login: targets under 24 px", `a "Lupa kata sandi?" 109×20` |
  | C1 | `node scripts/token-contrast.mjs` on the M3 CSS | exit 1: "D-57: the .brand-ui scope no longer shares the D-55 block" |

- Specs: new `e2e/ui-public.spec.ts` (5 tests). No existing spec was changed. The rewritten `docs/evidence/m1` baselines were restored with `git checkout -- docs/evidence/m1`.
- Not run: the full Playwright suite, Vitest (no package code changed), `pnpm verify:docker`; no independent review and no owner visual approval.
- Open: see the T-127 follow-up.

## T-86 documentation reconciliation (task/t86-doc-reconciliation, 2026-12-16)

Documentation only; no code. Part of T-86 that needs no owner decision. Nothing was marked Accepted; "Proposed" statuses stay (README: Proposed = not accepted by the owner, even when code exists).

Changed lines and evidence:
- `docs/adr/ADR-0007-hybrid-mengantar-shipping-accounts.md` line 3: added the historical-filename note (title is Partner provisioning; file keeps the interim "hybrid" name). The supersession (decisions 1, 2, 4, 5, 6 by ADR-0013) already matched D-27 and ADR-0013 line 7.
- `docs/adr/ADR-0009-platform-owned-affiliate-programme.md` line 3: superseded parts now also name the platform-approval gate and keep click capture, as ADR-0015 line 7 and D-29 state.
- `docs/adr/ADR-0008-platform-architecture-and-routing.md` line 3: "affiliate routes not implemented" was stale. Affiliate portal exists: `apps/web/src/app/(affiliate-portal)/affiliate/{login,apply,(portal)/links,(portal)/profile}/page.tsx`, referral click `apps/web/src/app/(public-services)/r/[token]/route.ts`. Buyer portal is only `(buyer)/buyer/members/.gitkeep`; no update-log route (`find`/`rg`), so those stay "not implemented".
- `docs/adr/ADR-0006-*.md`: no change; status already matches D-27 (decision 1 and seller-ledger parts superseded by ADR-0013).
- `docs/03-TECHNICAL-DESIGN.md` line 57: landing-page builder "planned" -> built locally for human authors: `apps/web/src/app/(seller)/seller/landing-pages/`, `packages/db/src/storefront/landing.ts`; MCP (PR-9) still planned.
- `docs/12-SECURITY-ARCHITECTURE.md` line 229: "nothing here is built" was false. Now names SEC-20 as built (`(public-services)/r/[token]/route.ts` with GET and HEAD handlers, `classifyClickRequest` in `packages/db/src/affiliate/code.ts`) and points to the per-section "Implemented locally" lines of SEC-22 and SEC-26 to SEC-29.
- `docs/14-SLA-DISASTER-RECOVERY.md` line 6: "planned Affiliate ... surfaces" -> Affiliate portal built (same paths as ADR-0008); Buyer and Update Log stay planned.
- `docs/TASKS.md` T-86: dated follow-up line; status unchanged (open).

Left for the owner / other work: ADR-0001..0003, API-1/API-2, Proposed statuses and UX statuses (row O12); doc 04 ARCH-5 Planned rows (open PR #67 edits that table) and the T-4 OpenAPI order/payment/shipment parity slice.

Checks: `python3 docs/check-spec.py` PASS (50 paths, 63 operations); `pnpm -s map:check` ok (120 route files, 143 rows); `git diff --check` clean.

## The 2026-12-16 batch: #70, #72, #71, #73 and #74 in one pull request (task/batch-2026-12-16)

- **Owner decisions (2026-12-16).**
  - The five reviewed PRs land as one pull request. Every PR appends to this log, so merging them one by one meant a conflict and a new CI run (about an hour) after each merge.
  - `main` gets its protection back, as a ruleset (below).
- **Repository setting.**
  - Found: no classic protection on `main` (`GET .../branches/main/protection`: 404 "Branch not protected") and no ruleset.
  - Created the repository ruleset `main` (id 29667816) through the REST API, matching the 2026-11-23 setting: pull request required (no review), required checks `verify` and `image` from GitHub Actions (integration 15368), not strict, no bypass actors, no deletion, no non-fast-forward.
  - Read back through `GET .../rules/branches/main`: the four rules, `current_user_can_bypass: never`.
  - The first merge through it: #69.
- **#69 T-86 merged** as `db16f35`. Its CI: verify 42m56s, image 2m2s.
- **The merge.**
  - Branches merged in order onto `main` at `db16f35`: `task/ui-public-identity` (#72, which contains #70), `task/deps-minor-2026-12-16` (#71), `task/ci-timeout-80` (#73) and `task/t129-no-trusted-devices` (#74).
  - Conflicts came only in this log, `docs/DECISIONS.md` and `docs/TASKS.md`. They were resolved as appends; D-55 to D-59 and T-126 to T-130 are in order.
  - Checks:
    - every file outside the three docs is identical to the PR head (116, 11, 3 and 5 files);
    - no line that a PR added to the three docs is missing.
- **The PRs' own CI before the batch.**
  - #70 green on `09a9370` (verify 57m21s, image 2m18s); #71 green on `4c4e8b6` (verify 50m51s, image 1m47s); #73 green on `37e2d5a` (verify 47m24s); #74 green on `3ddf0ca` (verify 57m49s).
  - #72 red on `7cea019` (run 49709376625): 399 passed, 7 skipped, and one failure, in t50.
- **t50 root cause.**
  - The page snapshot in the run's artifact shows 50 store rows and the "Toko berikutnya" link. `/admin/billing` lists 50 stores a page by store id, so the test's new store was on page two once earlier specs had created 50 stores.
  - Fix: the test opens `/admin/billing?after=<its store id - 1>`.
- **T-130 review follow-up.** The independent review approved with two Low notes (details on T-130).
  - The proxy keeps an inbound `x-bl-duplicate-cookies` list and adds the names it finds (`duplicateCookieList`). Next's internal hops re-enter with an already merged cookie header and now keep the first pass's list.
  - T82 has a third mode, `listed`.
  - D-58 names the real cause: Next 16.5.1 reads draft mode before every action. The installed `action-handler.js` was compared with 16.4.5.
- **T-129 test.** The check moved to the sign-in code step, where Better Auth sets the trust cookie. A valid code with `trustDevice: true` gets 400 and no trust cookie, and the normal step still signs in.
- **Local verification on the batch** (Next 16.5.1, Playwright 1.66):
  - Frozen install; web typecheck and lint 0; `map:check` ok; `token-contrast` exit 0; `check-spec` pass.
  - Mutant build with two independent mutations:
    - M1: the proxy ignores the inbound list. T82 failed at "listed: ambiguous live issuer refused" (403 expected, 200 received).
    - M2: the `trustDevice` refusal removed. t17 failed at "no trust cookie after a request that asks for one": the request set `better-auth.trust_device`.
    - 10 other tests passed.
  - Files restored and checked with `cmp`.
  - Clean build: `auth-csrf`, `t17`, `t50`, `accounts`, `t10-theme-preview`, `ui-shell` and `ui-public` on desktop + mobile-320, 76 passed (6.5m).
- **Independent review of T-129 and the T-130 follow-up.** A separate agent, read-only, working on stable copies. Verdict: APPROVE WITH NOTES, nothing exploitable. Its three Low notes are all addressed in the batch:
  - **T82 lacked a mode with a repeated cookie plus an unrelated inbound list.** A change that let an inbound list replace the computed names would still have passed. Added the mode `unrelated`.
    - Mutation M3 (an inbound list replaces the computed names): T82 failed at "unrelated: original seller mutation did not persist"; the title changed.
  - **Trust-cookie renewal at sign-in.** Better Auth renews an existing trust cookie without reading the body, and skips the code while the cookie's `trust-device-*` row exists. Migration `0037_t129_trust_device_rows` deletes such rows, and D-59 names the renewal path.
    - Populated proof: `bukalaris_t129_pop` = `template bukalaris` (35 migrations, 55 products). One `trust-device-*` row and one other verification row were inserted, then the copy was migrated as `bukalaris_owner` with `src/migrate.ts` to 38 entries.
    - Result: the trust row is gone; the other row and the 55 products stay. The copy was dropped.
    - `verification` has no RLS, so the owner's delete applies.
  - **Stale wording.** The t17 comment and the T-129 record now describe the new check and its mutation (M2 above).
- **Contract tests on the batch:** `rls-contract`, `rls` and `tenant-isolation`, 3 files, 69 tests passed. The test database migrates to 0037 at setup.
- **Final e2e after the review fixes:** `auth-csrf` and `t17` on desktop + mobile-320, 26 passed (2.5m).
- **STATUS** updated: the ruleset, the merged list (#68, #69, the batch), and T-128 as the next action.

## T-128: per-user budget for second-factor codes on a signed-in session; enrolment ends the other sessions on the server (task/t128-mfa-attempt-budget, 2026-12-16)

- **Branch.** Built on `task/batch-2026-12-16` (#75), because it changes the auth hooks next to T-129.
- **Finding, checked in the installed code.** better-auth 1.7.30 limits attempts only at the sign-in code step:
  - `beginAttempt(5)` and the account lockout apply only when `isSignIn` (`plugins/two-factor/totp/index.mjs`);
  - on a signed-in session, `beginAttempt` does nothing (`verify-two-factor.mjs`).
- **Change (D-60, `RL-MFA-VERIFY`).**
  - `lib/auth.ts`: the `before` hook counts `mfa-verify:<userId>` (`hit`, 5 / 300 s) for `/two-factor/verify-*` over HTTP with a signed-in session (`getSessionFromCtx`, no refresh). Over the budget it answers 429 `MFA_ATTEMPTS_EXCEEDED`.
  - The `after` hook refunds a correct code (`refundHit`). When enrolment replaced the session, it deletes the user's other sessions: first through `internalAdapter.listSessions` / `deleteSessions`, after the review through `endOtherSessions` (below).
  - `RL_MFA_VERIFY` lives in `platform/accounts.ts`.
  - The enrolment page names the per-user refusal.
  - `docs/16` has the row, and D-60 records the decision.
- **Tests.**
  - New `t17` "T-128": four addresses through `x-forwarded-for` cover the budget, the refund, the refusal, and a correct code refused once the budget is used up.
  - `accounts` operator enrolment: with the page's revoke held back, the second device's session is gone. D-21 keeps its own check in `capabilities.spec.ts`.
- **Mutations, first round (before the review).** Two mutant builds; each mutation was caught by a named assertion:
  - MB (the budget never refuses): t17 "the sixth counted code is refused", 401 instead of 429.
  - MR (no server-side revoke): accounts "the server ended the second device's session at enrolment"; the session was still there.
  - MF (no refund): t17 "a wrong code after a correct one still fits", 429 instead of 401.
  - Files restored and checked with `cmp`.
- **Clean build, first round.** `t17`, `accounts`, `capabilities`, `t110` and `auth-csrf` on desktop + mobile-320: 44 passed (5.7m). Web typecheck and lint 0.
- **Independent review (separate agent, read-only): CHANGES NEEDED.** Five findings:
  1. Medium: `listSessions` returns at most 100 rows, so the revoke could miss the newest sessions of a busy account.
  2. Low: the revoke ran only for HTTP requests.
  3. Low: D-60 overstated "one budget".
  4. Low: the budget test could straddle a window edge.
  5. Info: "never skipped" was too strong.
- **Fixes.**
  - `endOtherSessions` (`platform/accounts.ts`) is one `DELETE` with no row limit; the revoke no longer needs a request.
  - The accounts test writes 150 expired rows first, with a positive control on the count, and asserts that none is left.
  - The t17 budget test starts well inside a 5-minute window.
  - D-60 is reworded.
- **Re-review: APPROVE WITH NOTES.** The re-review traced finding 2 to its root: a server action's code check (step-up, AU-05 manage) on an account with a pending enrolment made Better Auth complete the enrolment and replace the session under the running action.
  - Such checks are now refused with `MFA_NOT_ENABLED` in the `before` hook. The step-up shows its "belum aktif" message.
  - New t17 test "a seller step-up never completes a pending enrolment".
  - The other notes are done: collision-free stale-row ids, and the page's own revoke called "narrower" in D-60.
- **Second round.** One mutant build with MR2 (the revoke through the capped `listSessions`), MN (no refusal of server-action code checks while MFA is off) and MF (no refund): 3 failed, each on its named assertion.
  - accounts: "the server ended the second device's session at enrolment".
  - t17: "the step-up names the inactive second factor".
  - t17: "a wrong code after a correct one still fits", 429 instead of 401.
  - Restored and checked with `cmp`.
- **Final run, after a clean build.** `t17`, `accounts`, `capabilities`, `t110`, `auth-csrf`, `t82-callers` and `t104` on desktop + mobile-320: 54 passed (8.5m). Web typecheck and lint 0; `map:check` ok.

## T-131: production boot guard for secrets (SEC-22, D-61; task/p2-boot-secret-guard, 2026-12-16)

- **Branch.** Stacked on T-128 (#76).
- **Finding (docs audit P2).** At start only the presence of `ORDER_LINK_SECRET` and the length of `BETTER_AUTH_SECRET` were checked; every other secret failed at its first use. `ACCOUNT_SEARCH_FINGERPRINT_KEY` fell back to `BETTER_AUTH_SECRET`.
- **Change.**
  - `packages/db/src/platform/boot-secrets.ts` `assertProductionSecrets("web" | "worker")`, production only. It collects every problem into one `SEC-22: …` error that names variables and never values:
    - required secrets per process;
    - text secrets of at least 32 characters;
    - keys and rings through the features' own validators;
    - no secret shared by two variables in any encoding;
    - outside loopback, no placeholder marker words.
  - Called in `instrumentation.ts` `register`, replacing the separate `ORDER_LINK_SECRET` check, and in `worker.ts` before any job is claimed.
  - `queryFingerprint` has no fallback.
  - `vitest.config.ts` and `playwright.config.ts` set an account-search key. `verify-docker.sh` gives web and worker throwaway values for the required secrets.
  - Docs: D-61, T-131, SEC-22 status, DEPLOY-COOLIFY ("Secrets in production" and the variable table), RUNBOOK fallbacks, STATUS.
- **Tests.**
  - `packages/db/test/sec22-boot-secrets.test.ts`, 10 tests, including a worker spawn that must exit non-zero naming the missing variable.
  - The existing `host-mode-t126-order-link` spec proves the web wiring.
- **Mutations.** Each failed a named test; files were restored and checked with `cmp`:
  - required check off;
  - reuse check off;
  - placeholder check off;
  - validators off;
  - fallback restored;
  - worker call removed;
  - web call removed (t126: 200 instead of 500).
- **Runs.**
  - vitest `sec22-boot-secrets`, `t63-accounts`, `notify`: 53 passed.
  - Clean build, then the nine host-mode specs plus `ops`, `security-headers`, `t63` and `auth-csrf`: 101 passed, 3 skipped (desktop-only server-spawning tests on mobile-320), 5.4m.
  - `pnpm verify:docker` exit 0: web health 200, ready 200, healthy; worker effect yes, exit 0.
  - The first attempt filtered the host-mode specs with `--project=desktop` and ran none of them; that run was stopped and repeated with `--project=host-mode`.
- **Independent review (separate agent).**
  - First pass: CHANGES NEEDED, six findings, all fixed:
    - `loopbackHarness` replaces `surfaceOriginsAreLoopback` for the guard, local mail and `PROVIDER_CHECK_FAKE`. It needs an explicit origin, loopback origins and loopback host roots. Before, unset origins defaulted to localhost, so a server with public roots counted as local.
    - The RUNBOOK smoke test sets every required secret.
    - `INTEGRATION_TOKEN_KEY` is required for web and worker; the worker no longer requires the buyer ring.
    - The required lists are pinned in the test, and the test asserts the exact problem sentences.
    - The reuse check trims, reads hex in either case and accepts the integration ring repeating its key.
    - Docs: the web server answers 500 and fails its health check, the worker exits.
  - Re-review: APPROVE WITH NOTES, every note applied:
    - eleven known validator codes only;
    - the text form is trimmed;
    - Playwright sets an explicit loopback `BETTER_AUTH_URL` for spawned servers;
    - two doc corrections.
- **Runs after the fixes.**
  - vitest: 5 files, 89 passed, then 3 files, 47 passed.
  - Ten more mutations, each caught by a named test: the explicit-origin check off, the root check off, the message instead of the code, case-sensitive hex, no trim, no purpose map, the token key dropped from the worker list, the old marker words, any code-shaped message accepted, and the untrimmed text form.
  - Clean build, then e2e of the first-pass specs plus `t104`, `t106` and `t106-console`: 113 passed, 3 skipped (8.7m).
  - `pnpm verify:docker` exit 0.


## T-132: rate-limit keys hold no client address (PRIV-1, D-62; task/p3-keyed-ip-limits, 2026-12-16)

- **Branch.** Written on T-131 (#77) before it merged; lands in the batch PR #78.
- **Finding (docs audit P3).**
  - Every per-address limiter stored the client address in `rate_limit.key`: checkout, cart, voucher, capture, resume, proof, pay-recheck, access-open, seller area and quote, click, signals, affiliate sign-up and the Storefront API bad-token key.
  - The sign-in keys of T-83 and the affiliate sign-up e-mail key held unkeyed SHA-256 digests. An IPv4 address behind such a digest is found by trying every address.
- **Change.**
  - `storedKey` (`packages/db/src/platform/rate-limit.ts`) runs in `hit`, `peekHits` and `refundHit`. It replaces an `ip:` dimension with `buyerFingerprint("rate.client_ip", "ip", <scope> NUL <address>)`. The dimension may be `:ip:` or start the key. Callers still pass the address.
  - `authRateLimitStorage` keys Better Auth's `<ip>|<path>` under purpose `rate.auth_client`. The fingerprint is computed inside the `try`, so an unusable ring is a one-window 429, never a bypass.
  - Affiliate sign-up keys the e-mail under `rate.aff_signup_email` and the address through `storedKey`. The Storefront API bad-token key gained the `:ip:` dimension.
  - `FingerprintPurpose` gained the three purposes; `FingerprintKind` (`phone`, `email`, `ip`) is a named type.
  - No migration: old raw-address rows expire with their window (one day at most).
  - Docs:
    - D-62, with the D-26 amendment;
    - 16-OBSERVABILITY: the sign-in row, RL-LOGIN and the shared-limiter paragraph;
    - the 13-COMPLIANCE-PRIVACY inventory row;
    - STATUS;
    - the e2e helper comment.
- **Tests.**
  - `packages/db/test/t132-rate-limit-keys.test.ts`, 6 tests. The expected keys are computed in the test from the configured ring with `createHmac`.
  - `checkout2`, `t52-click`, `t45-abandoned` and `auth-rate-limit` compute the stored key instead of the raw one.
- **Mutations** (each failed named tests, then was restored):
  - STORE, the raw key stored: three `t132` tests fail.
  - NOSCOPE, the scope prefix dropped: the address test and the affiliate sign-up test fail.
  - STARTIP, a leading `ip:` not matched: the address test fails.
  - NOSECRET, the HMAC under a zero key: four `t132` tests fail.
  - AUTH, the sign-in limiter on a plain SHA-256: `auth-rate-limit` "stores no raw client address" and two `t132` tests fail.
  - AUTHPURPOSE, the sign-in limiter under the `rate.client_ip` purpose: the sign-in test fails.
  - AUTHTRY, no catch around the ring: "the sign-in limiter refuses for one window and reports the error when the ring is unusable" fails.
  - PEEK and REFUND, on the raw key: "peek and refund find the same stored row" fails (PEEK also fails the T-16 storefront guard test).
  - AFFMAIL, the e-mail on a plain hash, and AFFPURPOSE, under another purpose: the affiliate sign-up test fails.
  - BADTOKEN, the storefront bad-token key without its `ip:` dimension: the address test fails.
- **Runs** (worktree `p3ip`):
  - `heavy-run --lock bukalaris-vitest`: 8 affected files, 148/148 passed, 136 s.
  - Full `@bukalaris/db` suite: 1822/1823 passed, 1502 s. The failure was the S-1 race of `t110-affiliate-helpers` ("concurrent duplicate verifications … without 23505 crashes"), unrelated to T-132 and pre-existing; the T-110 follow-up of this batch finds its cause and fixes it.
  - `heavy-run --lock bukalaris-env`: clean build exit 0; 19 e2e specs (`purchase`, `checkout2`, `shipping`, `signals`, `t106`, `t110`, `host-mode-t110`, `t111`, `t112`, `t113`, `t117`, `t16-api-guard`, `t17`, `t45`, `t46`, `t49`, `t52`, `t57`, `host-mode-t83-rate-limit`) on desktop, mobile-320 and host-mode: 91 passed, 9.9 min.
  - `pnpm verify:docker` exit 0: health 200, ready 200, login 200, 104/104 policies, the worker's heartbeat and effect, cleanup.
- **Independent review (separate agent).** APPROVE WITH NOTES.
  - Medium: the first tests checked the key format, not the secret or the purpose. Fixed with independently computed HMACs and a same-id, other-secret ring.
  - Low: the unusable-ring path of the sign-in limiter had no test. Fixed.
  - Low: doc 16 still described the T-83 SHA-256, and D-62 understated the ring dependency outside production. Fixed.
  - Low: a key that starts with `ip:` was stored raw. Fixed.
  - Nits applied:
    - the scope is in the HMAC input, so one client is not linkable across limiters;
    - `storedKey` is documented as not idempotent;
    - D-62 records that addresses are not canonicalized.

## T-110 follow-up: a verification that loses the race for its e-mail answers `invalid` (task/t110-savepoint, 2026-12-16)

- **Finding.** The full suite of T-132 failed once in `t110-affiliate-helpers.test.ts` "concurrent duplicate verifications … without 23505 crashes (S-1)" with `PostgresError: duplicate key value violates unique constraint "user_email_unique"`. `completeAffiliateVerification` caught the 23505 of its user insert inside the transaction and returned `invalid`. postgres.js 3.4.9 (`src/index.js`, `scope`) records every query error raised in a transaction and rejects the transaction after the callback returns, even when the code caught the error. So whenever the second verification passed the e-mail check before the first committed, the caller got the raw database error instead of `invalid`. The test was flaky because that order is a matter of timing.
- **Change.** `packages/db/src/affiliate/accounts.ts`: the user and credential inserts run in a savepoint (`tx.transaction`). A 23505 rolls back the savepoint only; the transaction commits the spent token and answers `invalid`. Every other error still propagates. A repository search found no other caught 23505 inside a transaction; the other handlers rethrow a `DomainError`, which postgres.js propagates as is.
- **Test.** `packages/db/test/t110-affiliate-helpers.test.ts`, new deterministic case: another transaction holds an uncommitted user with the same e-mail, the verification waits on the unique index (seen in `pg_stat_activity`), the other commits, and the verification answers `invalid`, its token is spent, and no second user or credential exists.
- **Mutation.** NOSAVEPOINT, the two inserts back in a try/catch on the outer transaction: the new test fails with `PostgresError: duplicate key value violates unique constraint "user_email_unique"`, because postgres.js rejects the transaction after the caught error. Restored.
- **Runs** (`heavy-run --lock bukalaris-vitest`, worktree `t110sp`):
  - `t110-affiliate-helpers`, `t108-membership`, `t109-affiliate-payments`, `t52-click`, `rls-contract`: 5 files, 70/70 passed, 97 s.
  - The S-1 race and the new test, five runs in a row: 2/2 each.

## T-63 follow-up: two SA-18 risk rules wired from authoritative state (task/g3-risk-rules, 2026-12-16)

- **Finding (docs audit G3).** Four SA-18 rules were listed as unavailable although the sources of two exist: the subscription state (T-50) and the shipments parked for want of an account (T-105).
- **Change.** `packages/db/src/ops/accounts-governance-stores.ts`:
  - `subscription_past_due`: a store's subscription in `past_due` or `suspended` (the stored state, not the effective status), oldest at `past_due_at`.
  - `shipping_account_unusable`: shipments in `awaiting_account` whose order's own shipping account (frozen at checkout, T-48) is not active. A provider outage or the provider switch also parks shipments in `awaiting_account`; their orders' accounts stay active and are not flagged. The first draft tested for any active account of the store and its test failed to build its fixture; while fixing it, the rule turned out to be wrong: every store keeps an active `platform_master` row, so it would never fire. The rule now joins the order's frozen account.
  - `payout_age` (legacy `platform_held` stores only under D-27) and `affiliate_fraud` (SEC-20) stay unavailable, with the reason in their source text: their thresholds are open owner decisions, and the queue invents no age or ratio (D-22 item 3).
  - Docs: the SA-18 ARCH-5 row, STATUS, and a follow-up line on T-63 in TASKS.
- **Test.** `packages/db/test/t63-governance.test.ts`: both flags appear with their counts and the subscription's past-due instant; the parked store's order account is switched off while another account of the store is active, and it is flagged; a store whose order's account is active and whose shipment is parked (an outage) is not flagged; an acknowledgement hides the account flag; paying the subscription clears its flag. The existing case now expects exactly the two unavailable rules.
- **Mutations** (each failed the new test, then was restored):
  - SUBSCRIPTION, the subscription line removed: the flag list lacks the late store.
  - ACCOUNT, the rule key renamed: the flag list names the wrong key.
  - OUTAGE, the account-status condition dropped: the outage store is flagged too (3 flags).
  - STOREACCOUNT, the join on any active account of the store instead of the order's own: the parked store is not flagged (only the subscription flag).
- **Runs** (`heavy-run --lock bukalaris-vitest`, worktree `g3risk`):
  - First run: the outage fixture could not connect a seller-owned key while the store's order was open (the T-107 cutover guard). Second run: the replacement fixture hit the unique (store, kind) row every store already has. Reading why showed the rule itself was wrong (every store keeps an active `platform_master`), and it was rebuilt on the order's account.
  - `t63-governance`, `rls-contract`, `t50-cycle`, `t50-access`: 4 files, 53/53 passed, 56 s.
  - The platform role keeps SELECT on the four tables the query reads under the T-59 contract (`drizzle-pending/t59-contract.sql`).

## T-52 follow-up: the order share-locks its products before its stock updates (D-64, docs audit G5; task/g5-product-share-lock, 2026-12-16)

- **Branch.** Lands in the batch PR #78.
- **Finding (docs audit G5, left by the D-50 follow-up).** `affiliate_line_rate` reads the product's status, and nothing locked the product row. An archive committed between the attribution plan and its record turned the record's rate for a product on the store default rate (no offer row to share-lock) into 0, and the order failed with "a line rate … does not match". The audit asked for a deadlock review of the seller product edits first.
- **Change.**
  - `cartLines(..., lock = true)` in `placeOrder` reads the cart with `FOR SHARE OF product` (`packages/db/src/seller/commerce/checkout.ts`). The status check reads the locked row, so it is the status the order commits with. Product edits wait for the order.
  - No migration.
  - D-64 records:
    - the lock order of the order transaction and of every product, variant and offer writer;
    - why no cycle forms;
    - the rejected alternative: locking inside `affiliate_line_rate`, which deadlocks with a kind change.
  - After the review: `lockProduct` (`catalog.ts`) bounds every exclusive product lock of a seller write to 5 s (`lock_timeout`), then `busy` ("Produk ini sedang dipesan pembeli…"), as D-50 bounds its writers. Six sites: `updateProduct`, `updateProductFeedAttributes` (`taxonomy.ts`) and the four access-content writers (`digital.ts`).
  - The T-52 follow-up line in TASKS, STATUS and the t52 track report were updated.
- **Tests (`test/t52-race.test.ts`, 6 new).**
  - An archive of a product on the store default rate waits for an order between its plan and its record. The order keeps its rate and its attribution.
  - A kind change waits for an order that already holds a variant, without a deadlock, and is then refused.
  - A variant edit is not queued behind an archive that waits for the order. It commits while the order is paused, and all three finish.
  - A bare `UPDATE` of the product, with no lock taken first, waits for the order: the order's lock is shared, not key-shared.
  - An archive, a feed-attribute save and an access-note save behind an order held past 5 s are refused with `busy`; the order completes with its attribution.
  - A source scan: every `select … from(product) … for("update")` in the package goes through `lockProduct` (six sites).
- **Mutations** (each failed a named test, then was restored):
  - NOLOCK, `cartLines(tx, storeId, cartId)` without the lock: "an archive of a product on the store default rate waits for an order between its plan and its record…" ("the archive waits for the order": got no waiter) and "a variant edit is not queued behind an archive…" fail.
  - LATELOCK, no lock in `cartLines` and `FOR SHARE OF s, pr` inside `affiliate_line_rate` (after the stock updates): "a kind change … waits for an order that holds a variant without a deadlock, then is refused" fails with `deadlock detected`; the variant-edit test fails too.
  - STRONG, `no key update` instead of `share`: "a variant edit is not queued behind an archive…" fails ("the variant edit commits while the order is paused": false).
  - After the review fixes, the three again plus four new ones (`heavy-run`, `t52-race`):
    - NOLOCK now fails four tests: the archive, the variant edit, the bare update and the busy test (no product lock, nothing waits).
    - LATELOCK fails the kind change (`deadlock detected`) and the variant edit; STRONG fails the variant edit.
    - KEYSHARE, `key share` instead of `share`: the bare-`UPDATE` test fails (the update no longer waits).
    - NOTIMEOUT, `lock_timeout` 0 in `lockProduct`: the busy test times out at 20 s (the writers wait for the order without end).
    - BUSYCODE, the 55P03 mapping removed: the busy test fails (the writers fail with the raw lock-timeout error).
    - UNWRAPPED, `updateProductFeedAttributes` locking without `lockProduct`: the source scan fails, and the busy test times out.
- **Runs** (`heavy-run --lock bukalaris-vitest`, worktree `g5lock`):
  - First draft: 15 affected files 302/302 (257 s); the full `@bukalaris/db` suite 102 files, 1826/1826 (1561 s).
  - After the review fixes: 19 affected files (the first 15 plus `t44-taxonomy`, `t3-sc03`, `t112-digital-delivery`, `t33-erasure-replay`) 395/395 (445 s); the full suite 102 files, 1829/1829 (1515 s).
  - E2E: with the batch.
- **Independent review (separate agent, CHANGES NEEDED: 1 medium, 3 low, 1 info).**
  - Medium: D-64's ceiling said a product edit waits at most one order's bounds. PostgreSQL grants a new shared lock past a waiting `FOR UPDATE`, so overlapping orders (a flash sale) could keep a save waiting without end, each repeated save holding a pooled connection. Fixed: `lockProduct`, the 5 s bound and `busy`, with a test and the scan.
  - Low: evidence not recorded yet (now here, in TASKS and in the t52 track report).
  - Low: D-64's writer list missed the four access-content writers (exclusive, first lock), `addVariant` and `duplicateProduct` (shared) and the key-share locks taken through foreign keys. Completed.
  - Low: the lock strength was not pinned (a key-share mutation passed every test). Fixed: the bare-`UPDATE` test.
  - Info, pre-existing: `updateVariant` (variant, then product shared) and a kind change (product, then variants) lock in opposite orders, so two seller saves of one product can deadlock; PostgreSQL aborts one. No order is involved. Recorded in D-64; not changed.
  - Nit: the variant-edit test did not await the edit. Fixed.
  - Confirmed: no deadlock path with the order, the lock early enough, the three first mutations' outcomes.

## Second review of the batch commits: T-52, T-63 and T-110 follow-ups (task/batch-2026-12-16-2, 2026-12-16)

- **Review.** A separate agent reviewed the batch commits of the T-52, T-63 and T-110 follow-ups: CHANGES NEEDED. Every finding was checked against the code and found true.
- **Fixed.**
  - High (T-63): `apps/web/e2e/t63.spec.ts` still expected the subscription line among the unavailable rules; it now expects the payout-age line.
  - High (T-52, D-64): `lock_timeout` counts each lock wait apart, and PostgreSQL grants a new shared lock past a waiting `FOR UPDATE`, so a stream of overlapping orders kept a product save waiting past 5 s. `lockProduct` now sets `statement_timeout` 5 s and maps 57014 (and 55P03) to `busy`; a test holds two overlapping orders of about 3 s each and measures the refusal at 4.9 to 5.9 s.
  - Medium (T-52): the source scan read select chains only. It now pins every exclusive lock and write of a product row in `src/**`, raw SQL included, and every SQL function in `drizzle/` that updates, deletes or locks `public.product`, each after `lockProduct` in its function (fourteen sites).
  - Medium (T-52): D-64 said `addVariant` never waits. Its `affiliate_variant_insert_touch` trigger waits like a price change, and media writes fire `affiliate_media_touch`; D-64 now says so and records the unbounded offer-touch waits as pre-existing.
  - Medium (T-63): the account rule contradicted D-27, which drops the `awaiting_account` flag for `seller_owned` stores. It now counts only orders whose `order_financials.money_mode` is not `seller_owned`; the SA-18 row in ARCH-5 lists `order` and `order_financials` among its sources.
  - Low (T-63): the test now covers a suspended subscription, the order's account in `needs_key`, `pending` and `disabled`, a booked shipment on the same account, the outage case and a `seller_owned` order.
  - Low (T-110): the "token is spent" check could not fail (`previewAffiliateVerification` answers the same once the e-mail is taken). The test reads the verification row.
- **Open for the owner.** An unpaid trial that lapsed is stored `suspended`, so it stays flagged as past-due (an acknowledgement lasts at most 90 days). That follows the SA-18 contract ("past-due or grace expiry"), but it may crowd the queue.
- **Accepted ceiling.** The queue reads `shipment` three times per load (no partial index); recorded on T-63.
- **Mutations.** Nine, each failing a named test and restored, the files compared equal afterwards: PERWAIT, NOTIMEOUT, BUSYCODE, UNWRAPPED (T-52, listed in `docs/tracks/t52.md`); MONEYMODE, NOSTATUS, DISABLEDONLY, SUSPENDED (T-63); TOKENKEPT (T-110).
- **Runs.** `pnpm typecheck` and `pnpm lint` exit 0; `heavy-run --lock bukalaris-vitest`, the 22 affected files 397/397 (403 s). The full suite, the migration proof, the build, the e2e specs and `pnpm verify:docker` run on the whole batch (PR #78).

## T-133: Meta and TikTok server tokens on a key ring; re-seal jobs that never strand a value (SEC-22, D-63; task/p1-integration-token-ring, 2026-12-16)

- **Branch.** Written on T-132; lands in the batch PR #78.
- **Finding (docs audit P1).**
  - Meta and TikTok server tokens were sealed under the single `INTEGRATION_TOKEN_KEY`, with no key id in the envelope. Rotating that key made every stored token unreadable. `KEYRING_INTEGRATION_TOKENS` was only read as a collision check.
  - JOB-23 did not re-seal the Webhook Secret envelopes in `store_shipping_sync`, so the old shipping key could never be removed.
  - Found while building it:
    - JOB-23 changes a seller key's fingerprint when it re-seals the key, because the fingerprint is keyed by the current ring key (T-104). The Webhook Secret and dedicated-account bindings still named the old fingerprint. A rotation would have made every seller-owned store's webhook answer 401, and would have hidden its dedicated-account confirmation.
    - The shipping sweep threw at the first row it could not open, so the rows after it never moved.
  - Found by the separate review of the first draft (CHANGES NEEDED, 2 high, 3 low), all fixed here:
    - Under the T-59 contract the platform role held only SELECT on `signal_destination`: JOB-40 could not lock or update a token.
    - The fingerprint change cleared every seller-owned store's pickup registration through `provider_account_guard`, so checkout would have refused physical orders after a rotation.
    - `setWebhookSecret` and `confirmDedicatedAccount` read the account without a lock while binding to its fingerprint.
    - A database error inside a sweep transaction failed the whole run: postgres.js rejects a transaction with any query error raised in it, even one the code caught.
    - Failed rows counted toward the limit of 100.
- **Change.**
  - Tokens (`packages/db/src/storefront/signals.ts`):
    - `sealToken` writes `v2.<key id>.<iv>.<ct>.<tag>` under the first key of `KEYRING_INTEGRATION_TOKENS`. The ring is purpose `integration_tokens` of the shared `credentialKeyring`.
    - `openToken` selects the key by id. A `v1` envelope opens with `INTEGRATION_TOKEN_KEY` while that is set.
    - The AAD stays `<store id>:<provider>`.
  - JOB-40, the hourly `integration.tokens.reseal` (`resealIntegrationTokens`), is registered in the worker-only `storefront/jobs.ts`. Migration 0038 allows the platform job kind. No table changes.
  - JOB-23:
    - `resealShippingCredentials` moves the store's own `webhook_fingerprint` and `dedicated_fingerprint` with a re-sealed seller key, where they name that key, and puts back the pickup registration that the guard trigger drops, in the same transaction.
    - `resealWebhookSecrets` (`shipping/sync.ts`) re-seals the Webhook Secrets with the AAD they were sealed with.
  - `resealSweep` (`shipping/credentials.ts`) is the one loop of JOB-23, JOB-25 and JOB-40: one row per transaction after a cursor, `SKIP LOCKED`; the limit counts moved rows. A failure is caught outside the row's transaction and `resealRowFailure` decides: a value that does not open under its key, or a database refusal of this row's write (SQLSTATE class 22, 23, 40, P0), is logged as `*.reseal_skipped` with its code only and skipped; anything else, a key the server lacks included, fails the job. The token sweep checks the key itself first, because `openToken` answers `token_unreadable` for a missing key too.
  - Migration 0038 also grants the platform role `UPDATE (token_ciphertext)` on `signal_destination`; the isolation registry and `t59-contract.sql` carry it.
  - `setWebhookSecret` and `confirmDedicatedAccount` read the account `FOR SHARE` before binding to its fingerprint. `openToken` refuses an IV that is not 12 bytes.
  - Boot guard (D-61, amended):
    - web and worker require `KEYRING_INTEGRATION_TOKENS`;
    - `INTEGRATION_TOKEN_KEY` is checked only when set;
    - two new known codes.
  - The buyer-fingerprint and resume rings refuse a key of the integration ring.
  - The vitest, Playwright and Docker smoke-test configurations and the demo seed use the ring.
  - Docs:
    - D-63, and the D-61 amendment;
    - DEPLOY-COOLIFY: the variable rows, "Secrets in production", and "Key ring and rotation" (a two-step rotation, never one step: web and worker are separate services; `split_part` checks; the job failure on a missing key);
    - RUNBOOK: the smoke test, the rotation section with the one-time token move (SC-23 for a token the seller enters again), and the go-live checklist; `k1` as the example key id (also `scripts/verify-docker.sh`);
    - DEMO: the demo's simulated ad signals need `KEYRING_INTEGRATION_TOKENS`;
    - ARCH-5: JOB-23 and JOB-40;
    - the SEC-22 status line;
    - STATUS.
- **Tests.**
  - `packages/db/test/t133-key-rotation.test.ts`, 16 tests:
    - ring and legacy opening; no fallback between `v1` and `v2` keys; a 16-byte IV refused; the integration ring's purpose checks;
    - the token re-seal, with skip and continue (a token whose tag was altered), and a skip line of event, store and code only; with the old ring key then removed, that token fails the job;
    - the limit counts moved tokens only; a write the database refuses (a test trigger, SQLSTATE 23514) is skipped; the same trigger raising 42501 fails the sweep;
    - an unknown ring key id fails the token sweep (`integration_key_unavailable`), and a `v1` token with `INTEGRATION_TOKEN_KEY` unset too (`no_token_key`); an account and a Webhook Secret under a key the ring lacks fail both shipping sweeps (`shipping_key_unavailable`); none is logged as a skip;
    - JOB-40 through the worker; the worker imports every module that registers a schedule;
    - a shipping rotation through JOB-23 in the worker: with the old key removed, the webhook still verifies, the dedicated confirmation still shows, and the store stays ready to ship;
    - a binding to an earlier key stays unbound; two stores on one key, both confirmed, keep their own webhook and dedicated bindings;
    - the shipping sweeps' skip;
    - `setWebhookSecret` waits for a re-seal holding the account; `confirmDedicatedAccount` in the same race is a conflict; both release the holding transaction in `finally`.
  - `rls-contract.test.ts`: the four sweeps on the narrowed platform role.
  - `signals.test.ts`, `sec22-boot-secrets.test.ts` and `t48-accounts.test.ts` were updated.
- **Mutations.** 31, each broke one invariant once and a named test failed; every file compared equal to its copy afterwards. Bindings (BINDING, BINDINGKEY, BINDINGSTORE, DEDSTORE, PICKUP), JOB-23's second sweep (WEBHOOKJOB), the sweep and its classification (SKIP, DBSKIP, SYSTEMIC, SHIPKEY, LIMIT, CURSOR, LOGCONTENT), the token keys (TOKENKEY, LEGACYKEY, LEGACY, KEYID, FALLBACK, V1RING, IV, SEALFIRST), the boot guard (REQUIRED, VALIDATE), purpose separation (OWNPURPOSE, PURPOSECHECK), the migration and grants (JOBKIND, GRANT, CONTRACT), the locks (LOCK, LOCKDED) and the worker import (WORKER). The test each one failed is listed on T-133 in `docs/TASKS.md`.
- **Runs.** `pnpm typecheck` and `pnpm lint` exit 0; the target set, 20 files, 384/384 (357 s); the full vitest suite, 103 files, 1840/1840 (1511 s). The migration proof, the build, the e2e specs and `pnpm verify:docker` run on the batch branch.
- **Second independent review (separate agent, CHANGES NEEDED: 1 medium, 4 low; the first review's fixes all confirmed).**
  - Medium: evidence not recorded yet. Recorded here and in TASKS.
  - Low: no test caught the dedicated binding moving into another store. The two-store test now confirms both stores and checks both bindings (mutation DEDSTORE).
  - Low: every failure after a row was taken counted as that row's skip, so a failure that hits every row (a key removed too early, a missing grant, a read-only database) walked all rows each hour while the job reported success. Fixed: `resealRowFailure` (mutations DBSKIP, SYSTEMIC, SHIPKEY, TOKENKEY, LEGACYKEY).
  - Low: a lock test could leave a transaction open when the seller write failed. Fixed: `finally` releases the holder.
  - Low: wrong screens and a wrong safety claim in the docs (RUNBOOK SC-32 for a token, D-63 SC-34 for the Mengantar key, DEPLOY-COOLIFY's one-step prepend, DEMO's key name). Fixed.
  - Nits: the skip line's code now comes from an allow-list (the unreadable codes and SQLSTATE); the restored pickup time loses its sub-millisecond digits, recorded in D-63.
  - Recorded, not changed (T-104 behaviour): a seller who saves the same Mengantar key between the key promotion and JOB-23 passes the pickup registration and the dedicated confirmation again.
  - The first run after these fixes also found four test fixtures that updated every shipping account of a store, the platform rows included, which the check constraints refuse; they now target the store's own account.
- **Third independent review (separate agent, APPROVE WITH NOTES: 1 medium, 4 low).** The medium finding (a key the server lacks stopped every later row, and JOB-23's second sweep) and the untested claims are fixed in the next section; the wrong-key-bytes and same-key re-save notes are recorded in D-63.

## T-133 third review fixes (SEC-22, D-63; task/p1-integration-token-ring, 2026-12-16)

- **Review.** A third separate review of T-133 approved it with notes: 1 medium, 4 low. Sound: the loop, the savepoints, the locks, the grants, the boot guard, the rotation procedure and the tests.
- **Fixed.**
  - Medium: a key the server lacks failed the sweep at the first row that names it, so the rows after it never moved, even under a key the server has, and JOB-23 never reached its Webhook Secret sweep. `resealSweep` now passes such a row (`resealKeyMissing`: `*_key_unavailable`, `no_token_key`, `bad_token_key`), logs it with its code, moves the rows after it and fails the job at its end. JOB-23 runs `resealShippingKeys` (`shipping/sync.ts`): the account sweep, then the Webhook Secret sweep even when the first failed, then the first failure.
  - Low, untested claims, now tested: the payment sweep's `payment_key_unavailable`; the JOB-23 order through the worker; the classification table (SQLSTATE classes 22, 23, 40, P0 and the unreadable codes skip; the five key codes pass; 42501, 25006, 08006, 57P01, 53300, a lost connection and a programming error fail at once); the buyer and resume rings refusing an integration key; the boot guard's legacy-key exception and refusal with a base64 key.
- **Recorded, not changed.**
  - Wrong key bytes under a listed key id look like success: every value under it is skipped as unreadable. D-63 ceiling; DEPLOY-COOLIFY and the RUNBOOK now say to compare the key with the offline backup before asking sellers to enter values again.
  - Saving the same Mengantar key during a rotation unbinds the Webhook Secret (the fingerprint is compared under the first ring key). D-63 ceiling; follow-up T-134.
- **Mutations.** Seven, each failing a named test and restored, the files compared equal afterwards: a missing key failing the sweep at once (KEYSTOP), the sweep succeeding after passing one (KEYQUIET), JOB-23 stopping after a failed account sweep (HANDLERSTOP), SQLSTATE classes 40 and P0 not the row's own (CLASS), `payment_key_unavailable` not a missing key (PAYKEY), the buyer and resume rings not checking the integration ring (BUYERREUSE, RESUMEREUSE). The tests each one failed are listed on T-133 in `docs/TASKS.md`.
- **Runs.** `pnpm typecheck` and `pnpm lint` exit 0; the 20 target files 386/386 (382 s). The full suite and the batch checks run on the batch branch.

## Delta review of the batch fix commits: T-133 third-review fixes and the T-52 second-review fixes (task/batch-2026-12-16-2, 2026-12-16)

- **Review.** A separate agent reviewed the two fix commits (a9c1597, e4cf4be): APPROVE WITH NOTES, 1 medium, 4 low, 3 nits. It found no code bug against the stated invariants. Every finding was checked against the code.
- **Fixed.**
  - Medium: nothing tested JOB-23's "then fail". The only failure test also put a Webhook Secret under the missing key, so the second sweep failed the job anyway. New test "JOB-23 still fails when only its account sweep meets a missing key, though every Webhook Secret moved".
  - Low: `lockProduct` set `statement_timeout` back to `0` instead of the transaction's own value. It now reads the value first and restores it. New test "the 5 s bound covers the lock statement only: the transaction's own statement_timeout is back after it, refused or not".
  - Low: the T-52 source scan missed forms a product writer could take:
    - raw `update public.product`;
    - `${product}` in raw SQL;
    - an upsert into `product`;
    - `selectDistinct`;
    - quoted or lowercase function headers in migrations.

    The scan now matches them, and D-64 says it is textual. A simulation of the widened patterns found the same 14 sites as before.
  - Low: the skip log line names no key id, though the RUNBOOK's diagnostic needs one. D-63, the RUNBOOK and DEPLOY-COOLIFY now say where the rows hold it.
  - Low: D-63 said a missing key is retried hourly. A failed run is in fact retried with backoff, about ten attempts in 40 minutes. D-63, the RUNBOOK and DEPLOY-COOLIFY now say so.
  - Nit: when both sweeps fail, JOB-23 reports the Webhook Secret sweep's error. D-63 now says so.
  - Nit: SQLSTATE 57014 is also a query an operator cancels. Recorded in D-64; the seller reads it as busy and saves again.
- **Mutations.** Six, each failing a named test and then restored; the files compared equal afterwards and the temporary migration was removed.
  - JOBTHEN, JOB-23 ending `done` after a failed account sweep: fails the new JOB-23 test (`done` instead of `pending`).
  - RESET0, restore to `0`: fails the timeout test (`0` instead of `7s`).
  - NORESET, no restore: fails the same test (`5s` instead of `0`).
  - RAWPUBLIC, UPSERT and FNQUOTED, a new writer in each form: each fails the scan (15 entries instead of 14).
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `heavy-run --lock bukalaris-vitest`, the 16 affected files: 233/233 (254 s).
  - The full suite before these fixes, on e4cf4be: 103 files, 1851/1851 (1789 s).
  - Batch checks on e4cf4be:
    - migration proof on a populated copy of the dev database: applied migrations 35 → 39, the JOB-40 kind row 0 → 1;
    - re-seal proof: vacuous, because the copy holds no token;
    - clean build;
    - e2e on 27 specs: 128 passed, 5 skipped, 2 failed. Both failures are `t44`, which needs the cover image that `content.spec.ts` uploads, and that spec was not in the subset;
    - `pnpm verify:docker`: exit 0.

## T-134: saving the same provider key during a ring rotation keeps what names it (SEC-22, D-63; task/batch-2026-12-16-3, 2026-12-16)

- **Finding (T-133 third review).** Between a key promotion and the JOB-23 run that moves a seller's key, the stored fingerprint is keyed by the old ring key. `saveProviderKey` compared it with one taken under the new first ring key, so the same key saved again looked like another account. The pickup registration was dropped, the T-115 dedicated-account check ran again, and the Webhook Secret stopped verifying, because it is bound to the fingerprint.
- **Change** (`packages/db/src/payments/provider-accounts.ts`):
  - `sameKey`: the same environment and either the same fingerprint or the stored key itself. `isStoredKey` opens the stored envelope and compares it in constant time.
  - A stored key that does not open here is not the same key: its ring key is gone, its envelope does not open, or it was removed meanwhile. Any other failure, such as a database error, fails the save.
  - The same key under an older ring key keeps its envelope, fingerprint and step-up reference, so nothing that names the fingerprint changes. JOB-23 (JOB-25 for AutoLaris) moves them together.
  - The audit row names the fingerprint the account keeps. Both providers follow this rule.
- **Review (separate agent): CHANGES NEEDED, 1 high, 3 low, 2 nits. Fixed:**
  - High: the kept path still wrote `stepUpRef`. `provider_account_guard` moves the step-up reference only with the envelope, so the database refused every kept save, and the new test could not have passed. The reference now moves only with a new envelope; the proof is still consumed.
  - Low: `isStoredKey` swallowed every error, so a passing database error saved the same key as another account. It now passes only the codes of a key that does not open (`NOT_OPENED`) and rethrows the rest.
  - Low, test gaps, now covered:
    - the skipped T-115 check (the account holds a foreign order during the save);
    - the audit fingerprint;
    - the readiness of another key (`dedicated`, `pickup_registered`);
    - a stored key whose ring key is gone;
    - the AutoLaris path;
    - the database failure.
  - Low and nit, docs:
    - the T-134 branch name;
    - the Done-when bullet amended to the implemented approach;
    - the title now covers both providers;
    - D-63 says the fingerprint decides first.
- **Not changed (nit).** `isStoredKey` opens the old key on every replacement by a different key. One AES-GCM open per key change; skipping it when the envelope is under the first ring key would need the key id here.
- **Mutations.** Seven, each failing a named test and then restored.
  - SAMEFP, sameness by fingerprint alone: fails the shipping and AutoLaris same-key tests and the database-failure test.
  - RESEAL, the kept path seals again: fails both same-key tests.
  - ANYKEY, any stored key compares equal: fails the earlier-key binding test and the shipping same-key test.
  - STEPREF, the kept path writes `stepUpRef`: fails both same-key tests.
  - CATCHALL, every error swallowed: fails the database-failure test (`ok` instead of `57P01`).
  - LENONLY, the length compared only: fails the same-length test (delta review).
  - NOENV, `shipping_envelope_invalid` dropped from `NOT_OPENED`: fails the damaged-envelope test (delta review).
- **Runs.** `pnpm typecheck` and `pnpm lint` exit 0. `heavy-run --lock bukalaris-vitest`, the 9 affected files: 138/138 (177 s); with the delta review's two tests, 140/140 (161 s).
- **Delta review (separate agent): APPROVE WITH NOTES** (2 low, 2 nits), every first-review fix confirmed in the code.
  - Low: no test compared two keys of the same length, so a comparison of the length only would have passed. New test inside the rotation window: "another key of the same length … is another account".
  - Low: nothing tested the `*_envelope_invalid` entries of `NOT_OPENED`, on which D-63's recovery (enter the key again) now depends. New test: "a stored envelope that does not open is not the same key".
  - Nits: this entry (added); the decrypt on every replacement by another key (kept, above).

## T-135: UI slice 3a, buyer surfaces (D-65; task/ui-slice-3, 2026-12-16)

- **Finding (measured).** On the storefront, checkout and the order page:
  - the field boundary measured 1.26:1 and the focus ring 1.54:1 (3:1 needed);
  - muted text on `--muted` measured 4.35:1, and error text on its tint 4.01:1 (4.5:1 needed).

  The platform's name led a seller's checkout ("Bukalaris Checkout", "dicek ulang oleh server", "Transfer bank / e-wallet lewat Bukalaris Bayar"), and the confirmation and the order page had no frame of the store.
- **Change.**
  - Tokens: the buyer block of `globals.css` is written in hex, with four raised values (`--input`, `--ring`, `--muted-foreground`, `--destructive`). `scripts/token-contrast.mjs` checks 12 buyer pairs on the composited canvas and the error tint.
  - Focus: `.buyer-ui` gives a 2 px ink focus outline and ink radios and checkboxes.
  - Frame: `components/buyer-frame.tsx` puts the store's name first on checkout, the confirmation, the invalid hand-off page and `/o/`, with a quiet "Ditenagai Bukalaris" footer.
  - Titles: each page's `generateMetadata` shares a cached lookup with the page, so the title follows the page's host rule (T-103).
  - Words: "Bayar online" with the channels' own names, and "dihitung ulang".
  - Courier prices take their own row below 640 px.
  - Details in D-65 and the T-135 entry.
- **Review (separate agent): CHANGES NEEDED.** 2 high, 1 medium, 3 low, 5 nits, all fixed but one nit.
  - High: two specs expected the old words and values.
  - Medium: on the hosted checkout host the store link led to a 404. `checkoutCart` now returns the channel's registered return for a hand-off cart; on that host without a channel it returns nothing, so the name is plain text. Asserted in `host-mode-two-root`.
  - Low: title asserts that also passed on an empty title are now exact; the nav clipped the focus outline; the entry was marked Done before a run.
  - Nits fixed: the ellipsis on a long name, a second focus ring on the product page, the leftover "server" and "Bukalaris" words, a misplaced JSDoc.
  - Left: the inactive-store branch, where the name has no link because an inactive store serves no storefront.
- **Mutation (the contrast script).** Putting back each old value fails the script:
  - `--input` 1.26/1.22/1.16;
  - `--ring` 2.58/2.50;
  - `--muted-foreground` 4.35;
  - `--destructive` on its tint 4.01.

  With the new values restored, the script exits 0.
- **Runs.**
  - Static checks: `pnpm typecheck`, `pnpm lint` and `pnpm map:check` exit 0.
  - `heavy-run --lock bukalaris-env`, clean build. The 14 buyer and shell specs on desktop and mobile-320: 85 passed, 1 skipped. Host-mode: 28 passed.
  - The run before the review fixes: 81 passed, 4 failed (the two specs, on both projects).
- **Evidence.** `docs/evidence/ui-visual/ui3-*-{320,1440}-{before,after}.png` show checkout, the confirmation and the order page.
- **Visual acceptance.** UNVERIFIED. The builder looked at the renders, but the owner has not given a verdict.

## T-137: buyer mails state the COD fee of an own-account COD order (C-P9, docs audit P5; task/p5-buyer-mail-money, 2026-12-16)

- **Finding.** On a store on its own accounts whose buyer bears the COD fee, the order page shows "Biaya COD" and "Dibayar ke kurir". The order mails showed only the total, so the mail understated what the courier collects at the door. T-107 listed this as open.
- **Change.**
  - `loadOrder` (`ops/jobs/notify.ts`) reads a COD order's bill through `orderBill` (`seller/commerce/checkout.ts`), which the confirmation page already uses. The import is dynamic, because `checkout.ts` imports `notify.ts`.
  - `renderMail` adds the two rows under the total, in text and HTML (escaped), to the buyer's and the seller's mails of every event but a cancellation, because a cancelled order is not collected.
  - A seller-borne fee, a prepaid order and a platform-held order add nothing. A platform-held row has no bearer and no expected COD fee (`order_financials_money_mode_chk`), so no money-mode check is needed.
- **Split off.** A mail when the seller records a refund needs a migration, because `order_notification` allows four events and holds one row per order, event and recipient: **T-138** (open).
- **Mutations.** Six, each failing the C-P9 test and then restored.
  - BEARER: `orderBill` counts the fee whatever the bearer.
  - ZERO: `cod` is set even when there is no fee.
  - NOTEXT and NOHTML: the rows are left out of one format.
  - CANCELROWS: the rows stay on a cancellation.
  - CREATEDONLY: the rows appear on the created mail only.
  - A seventh, MODE (no money-mode check), passed in the first round. The check was redundant under the constraint, so it was removed.
- **Runs.** `pnpm typecheck` and `pnpm lint` exit 0. `heavy-run --lock bukalaris-vitest`, the 7 affected files:
  - the first run failed the new test, because the shared `buyer()` fixture gives no e-mail and only the seller's mail was sent; every order of the test now gives one;
  - then 83/83 (100 s);
  - 83/83 after the mode check was removed;
  - 83/83 (90 s) after the review fixes.
- **Review (separate agent): APPROVE WITH NOTES** (3 low, 4 nits). The amounts match the order page, the confirmation and the courier amount. The dynamic import cannot fail in the worker or the app.
  - Low, fixed: the bill rule had a third copy. `orderBill` is now reused, and the new helper is dropped.
  - Low, fixed: only the created mail was tested. The confirmed, shipped and cancelled mails are now tested too.
  - Low, fixed: the cancelled mail said "Dibayar ke kurir". Its rows are now left out. The order page still shows them for a cancelled order, which is an owner copy call.
  - Nits, fixed: the T-107 open clause, the track report line, the requirement order, and this entry.
  - Nit, left: the test filters mails by their text, as `notify.test.ts` does.

## T-52 follow-up: a variant edit takes its product first (D-64; task/variant-lock-order, 2026-12-16)

- **Finding (recorded in D-64 as pre-existing).** `updateVariant` locked its variant for update and then the product, shared. A kind change (`updateProduct`) locks the product and then its variants. So a variant edit and a kind change of one product made at the same moment could deadlock, and PostgreSQL aborted one of them with 40P01; the seller saw an error and had to save again.
- **Change** (`packages/db/src/seller/commerce/catalog.ts`). `updateVariant` reads the variant's product id without a lock, takes the product shared, then the variant for update, which is the order's own sequence. A variant never moves to another product. D-64's writer list, its "why there is no cycle" and its open note are updated.
- **Test** (`packages/db/test/t52-race.test.ts`). A transaction holds the product for update, as a kind change does before it locks the variants. The variant edit must wait at the product while holding nothing. The held transaction then locks the variants, and both must commit.
- **Mutation.** With the old order put back (OLDORDER), the test fails: `['ok', '40P01']`, the variant edit aborted as a deadlock. Restored afterwards.
- **Runs.**
  - `pnpm --filter @bukalaris/db typecheck`: exit 0.
  - `heavy-run --lock bukalaris-vitest`, the 9 affected files: 153/153 (169 s).
  - `t52-race` again, after the assertion was changed to name the abort code: 17/17 (37 s).

## Review of the variant lock-order follow-up (task/variant-lock-order, 2026-12-16)

- **Verdict.** A separate agent reviewed it: APPROVE WITH NOTES (3 low, 2 nits). It found no new cycle and no new unbounded wait: while the variant edit waits at its variant it holds only the product, shared, and every exclusive product locker takes the product first through `lockProduct`, holding no variant.
- **Fixed.**
  - The T-52 track report gains row 17 (OLDORDER) and marks the old item fixed.
  - The run adds the two other callers of `updateVariant`, `tenant-isolation` and `shipping`.
  - The new test rejects at once when the held transaction's first lock fails. Its `finally` waits for both transactions, so a failure cannot leak them into the next test.
  - The variant lock also matches the product id read before it, so the rule that a variant never moves to another product checks itself.
  - D-64 now records that a `lockProduct` save can also wait for a variant edit that holds the product shared while it waits for its variant. That wait is bounded.
  - The renamed archive test's title describes the effect now tested: the edit commits while the order is paused.
- **Runs.**
  - `pnpm --filter @bukalaris/db typecheck`: exit 0.
  - `heavy-run --lock bukalaris-vitest`, the 11 affected files: 175/175 (160 s).
  - OLDORDER again fails the new test with `['ok', '40P01']`.

## T-138: a buyer mail for each refund the seller records (C-P9, D-66; task/t138-refund-mail, 2026-12-16)

- **What changed.**
  - `recordSellerRefund` enqueues `enqueueRefundNotification` in its own transaction, keyed `notify:<order>:refunded:<refund>:buyer`. It is for the buyer only, and only when the order carries an e-mail.
  - The worker reads the refund's amount, day and method under the same store and order. The mail states them in the buyer's words:
    - `Refund Rp … · <day> · <method>`;
    - the order page's sentence that the seller paid it directly.
  - `BUYER_REFUND_METHOD_LABEL` moved from the order page into `notify.ts`, so the page and the mail share it.
  - Migration 0039:
    - `order_notification.refund_id`;
    - the unique key `(order_id, event, recipient, to_email, refund_id)` with `NULLS NOT DISTINCT`;
    - `refunded` in the event check;
    - `order_notification_refund_chk`.
  - There is no foreign key. That is a ceiling in D-66: the demo reset removes refunds before notifications.
- **Tests.** "C-P9 (T-138): each refund the seller records mails the buyer once, …" in `t107-money-boundary.test.ts`.
  - Two refunds give two mails, with the day written out by hand as the oracle and the buyer's words for the method.
  - No note or reference appears, and there is one notification row per refund.
  - A replayed job sends nothing again, and an order without an e-mail gets no job.
  - The two check refusals (23514) hold.
- **Mutations.** Seven, each failing the new test with a named assertion and then restored: NOENQ, ONEKEY, OLDUQ (the migration's old unique key), NOCHK, SELLERWORDS, NOTE and NOEMAIL.
- **Migration proof.** On a populated copy of the dev database: 35 → 40 migrations. The 141 notification rows are kept, `refund_id` is null on all of them, the constraints are as intended, and a duplicate of an existing row is still refused (23505).
- **Runs.**
  - `pnpm typecheck`, `pnpm lint` and `pnpm map:check`: exit 0.
  - The 15 affected Vitest files: 225/225 (242 s).
  - A clean build, then `e2e/t107.spec.ts` and `e2e/notify.spec.ts` on desktop: 3 passed.
- **Open.** The separate agent's review is recorded with the follow-up commit.

## T-138 review fixes (2026-12-16)

- **Review.** A separate agent approved T-138 with notes; it had no High or Medium finding.
- **Database (migration 0039, not merged yet, so amended in place).**
  - `order_notification (store_id, order_id, refund_id)` now references `order_seller_refund (store_id, order_id, id)`, on delete cascade. The key is added `NOT VALID`, then validated.
  - A new unique key, `order_seller_refund_order_uq`, replaces `order_seller_refund_order_idx`.
  - `order_notification_refund_chk` also requires the buyer as the recipient.
  - `bukalaris_app` loses UPDATE on the table and keeps UPDATE on `to_email` only, for the T-43 redaction. The registry entry now has `appColumns`.
  - D-66 drops its no-key ceiling.
- **Code.**
  - The notify payload refuses a refund mail to the seller.
  - The mail's day keeps `tanggalIso`'s rule for a value that is not `YYYY-MM-DD`.
  - The seller's refund form says the buyer is mailed when the order has an e-mail.
  - The ARCH-5 SC-13 row names `enqueueRefundNotification`.
- **Test.** The T-138 test now checks:
  - every refund mail's subject;
  - each job's payload;
  - four refusals, each by its constraint name (three 23514 and one 23503);
  - the app role's 42501 on rewriting a refund id.

  It also places every order before it reads the refund day, so a WIB midnight cannot fail it.
- **Mutations.** Ten in all, each failing the T-138 test at its own assertion; the first seven ran again. The three new ones:
  - SELLERREFUND: the check without its recipient clause;
  - NOFK: no foreign key;
  - APPUPDATE: the app role keeps table-wide UPDATE, which gives 23505 instead of 42501.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - The 15 affected Vitest files plus `demo`: 16 files, 226/226 (277 s).
  - Populated copy of the dev database: 35 → 40 migrations. The 141 notification rows are kept, the five constraints are valid, the old index is gone, `bukalaris_app` holds SELECT and `to_email` UPDATE only, and a duplicate is still refused (23505).
- **Open.** Finding 2 predates T-138: the worker read the buyer's address before its transaction, so a redaction committing in between left the address behind. It is now T-141.

## T-139: a seller save that touches a product's affiliate offer no longer waits for orders (D-67; task/t139-offer-touch-job, 2026-12-16)

- **What changed.**
  - Migration 0040 renames `affiliate_stock_enqueue` to `affiliate_offer_touch_enqueue`. On a delete the function now reads the old row. Three triggers now call it: `affiliate_variant_touch` (price), `affiliate_variant_insert_touch` and `affiliate_media_touch`.
  - It leaves the ID-only `affiliate.offer.stock` job (D-50) instead of touching `affiliate_offer` inside the seller's save. The worker touches the offer after the commit.
  - The product trigger keeps its synchronous touch: its writers hold the product for update first.
  - The registry's definer entry is renamed. D-64's writer list and open note, D-50 item 4 and the ARCH-5 JOB-20 row follow. D-67 records the decision.
- **Test.** The T-139 test in `t52-race.test.ts` holds the offer `FOR SHARE` the way an order in flight does. Each of these commits within 3 s:
  - a price edit;
  - a new variant;
  - an image alt change;
  - an image removal.

  The revision stays put while the offer is held. After the hold there is one touch job per save, and draining them grows the revision.
- **Mutations.** Four, each failing the test at its own assertion and then restored:
  - SYNCPRICE, SYNCINSERT and SYNCMEDIA (each trigger put back on the synchronous touch);
  - NODELETE (the function reads the new row only; an image removal leaves no job).
- **Migration proof.** On a populated copy of the dev database: 35 → 41 migrations.
  - The function's owner, definer setting, `search_path` and owner-only EXECUTE are as the registry says.
  - The five triggers point where intended.
  - In the copy, a price edit on a product given an offer left the revision at 1 and queued one touch job (rolled back).
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - The 15 affected Vitest files: 312/312 (222 s).
- **Open.** The separate agent's review is recorded with the follow-up commit.

## T-140: dependency upgrades: ESLint 10 and the patch releases; the remaining majors deferred (D-68; task/t140-deps, 2026-12-16)

- **What changed.**
  - `eslint` 9.39.5 → 10.17.0 (apps/web). ESLint 9 reached end of life on 2026-08-06.
  - `lucide-react` 1.91.0 → 1.92.0 and `tw-animate-css` 1.4.0 → 1.5.0 (apps/web).
  - `sharp` 0.35.5 → 0.35.6 (apps/web, packages/db).
  - Exact pins, as before. The flat ESLint config needs no change.
- **ESLint 10, checked.**
  - `pnpm peers check` warns that `eslint-plugin-import`, `eslint-plugin-jsx-a11y` and `eslint-plugin-react` do not list ESLint 10. Their latest releases still do not.
  - A probe file with deliberate faults gave the same six findings, at the same lines and severities, under 9.39.5 and 10.17.0. So those plugins run under 10.
- **Deferred (D-68).**
  - TypeScript 7: 7.0 has no compiler API; 7.1 is in beta on the registry.
  - postgres.js 4: a rewrite in which the server decides parameter types. It needs an audit of every `Date` written to a `date` or `timestamp` column.
  - @types/node 26: the runtime is Node 24.
- **Runs.**
  - `pnpm lint` and `pnpm typecheck`: exit 0, also after the branch moved onto T-138 and T-139.
  - The six suites that render images through sharp: 65/65.
  - A clean build, then `ui-shell`, `ui-public` and `t25-images` e2e on desktop: 16 passed.

## T-141: a buyer mail recorded while a redaction runs leaves no address behind (SEC-19; task/t141-redaction-race, 2026-12-16)

- **Finding (T-138 review, pre-existing).** The `order.notify` worker read the order and the buyer's address before it opened the transaction that records the notification. A redaction committing in between had already overwritten the order's notification rows. The worker then inserted a new row with the real address, and a later redaction skips an already redacted order, so the address stayed.
- **Fix.** The handler opens its transaction first, takes `FOR SHARE` on the order row, and reads the order, the refund and the owner addresses through it. Every redaction path updates the order row before it overwrites notifications and mails, so:
  - either the redaction commits first and the worker reads no buyer address;
  - or the redaction waits for the worker's commit and then overwrites its row and mail.
- **Test.** The T-141 test in `privacy.test.ts` runs the real seller redaction and the real handler:
  - Another transaction holds the order's "created" buyer notification row, which pauses the redaction after its order update.
  - The worker runs the "confirmed" job meanwhile.
  - The hold is then released.

  Result: no buyer row or mail of the order holds the address, and no buyer row exists for "confirmed". Lock waits are read from `pg_stat_activity` as the superuser, because the platform role cannot see the app role's wait.
- **Mutations.** Two, each reproducing the leak ("no buyer address left behind") and then restored:
  - OUTSIDE: reading before the transaction, as before;
  - NOLOCK: reading inside it without `FOR SHARE`.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0, also after the branch moved onto T-140.
  - The T-138 set of 16 files: 226 passed. The new test first failed only in its lock-wait detector; after that fix, `privacy` and `notify` 20/20.
  - The T-141 test five times in a row: 5/5.
- **Open.** The separate agent's review is recorded with the follow-up commit.

## T-139 review fixes (2026-12-16)

- **Review.** A separate agent requested changes. It found one High, two Low and four Nit findings; one Nit was already done.
- **Database (migration 0040, not merged yet, so amended in place).**
  - `SET LOCAL lock_timeout = '5s'` comes first, as in 0034 and 0036.
  - `affiliate_offer_stock_touch` returns a boolean. It takes the offer `FOR UPDATE SKIP LOCKED` and returns false when an order holds it (true when the product has no offer). It is granted to `bukalaris_platform` again, and only to it.
  - The media trigger fires on `INSERT OR DELETE OR UPDATE OF position, product_id`, so an alt edit leaves no touch.
- **Code.**
  - The `affiliate.offer.stock` handler leaves a held touch as a new job 30 s later (`stock:<product>:after:<job>`; `OFFER_TOUCH_RETRY_MS` in `affiliate/settings.ts`). So the shared worker never waits for an order, and a long sale spends no attempt.
  - `lockProduct` takes the busy wording. `optInProduct` (when it re-activates an offer), `setOfferStatus` and `setOfferRate` wait at most 5 s for orders, then answer busy.
  - The comment on the offer's revision says which writes bump it after their commit.
- **Docs.** The fixes are written into:
  - D-67, rewritten: never wait, skip and retry, the names kept from D-50, the offer writers bounded, and its ceilings;
  - D-64's writer list and open note;
  - D-50 item 4;
  - the JOB-20 row;
  - the T-139 entry.
- **Test.** The T-139 test runs while another transaction holds the offer `FOR SHARE`. Within that hold:
  - four saves commit and leave four touch jobs;
  - an alt edit leaves none;
  - the worker's drain returns within 3 s, the revision is unchanged, and each touch is left for later once;
  - pause, rate and opt-in each answer busy.

  After the release and the later touches, nothing is pending and the revision grew.
- **Mutations.** Ten, each failing the T-139 test at its own assertion. SYNCPRICE, SYNCINSERT, SYNCMEDIA and NODELETE ran again on the new trigger text. The six new ones:
  - WAITTOUCH: the worker's touch without `SKIP LOCKED`; "the worker" waits for the order.
  - NOSUCCESSOR: no later job when the offer is held; "each touch left for later" gets none.
  - ALTJOB: the media trigger on every update; "an alt edit leaves no touch" gets 5.
  - NOBOUNDSTATUS, NOBOUNDRATE and NOBOUNDOPTIN: each offer writer without the bound; that writer waits for the order instead of answering busy.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - First run: `t52-literal-scan` refused the 30 s literal in `jobs.ts`. It is now the named setting above.
  - Second run: `t52-race`'s D-64 overlap test failed once. That test, from batch 3, checks a product without an offer, a path this change does not touch. It missed its 1 s polling window for the save's second wait while the machine's load average was about 5.
  - Third run: 15 files, 312/312 (236 s), and the ten mutations.
  - Populated copy of the dev database: 35 → 41 migrations, and the touch function, its grants and the media trigger as intended.
  - A price edit left the revision at 1 with one touch job. The worker's touch on an offer held by no order returned true and raised the revision to 2 (rolled back).
- **Kept (D-67 ceilings).**
  - `affiliate_product_touch` keeps its unused variant and media branches.
  - Later touches are not coalesced.

## T-141 review fixes (2026-12-16)

- **Review.** A separate agent approved T-141 with notes, from a static reading. The fix holds on all three redaction paths, and the worker's share lock creates no deadlock cycle. Its findings: one Medium, two Low and a Nit.
- **Code (`seller/commerce/privacy.ts`).**
  - `scrubOrders` locks its orders `FOR UPDATE`, in id order, before it overwrites anything. This is what the seller path already did. Retention and the restore replay no longer rely on statement order or on the worker's lock strength.
  - Retention can no longer deadlock with a tracking read, which takes the order shared and then the shipment.
  - `redactRows` records with `ON CONFLICT DO NOTHING` and audits only the orders it recorded. So a seller redaction committed between retention's list and its write no longer fails that store's run on `order_redaction`'s key, an abort that also skipped every later store of the cleanup run.
  - The worker's comment says why its lock is `FOR SHARE` and not `FOR KEY SHARE`.
- **Tests (`privacy.test.ts`).**
  - The T-141 test now waits for the exact statements: the redaction's overwrite of the buyer rows, then the worker's share lock. It settles its background transactions even when it fails.
  - Worker-first race through retention: the worker's mail stays open after its row and mail exist. Retention waits for it and then strips both.
  - Lock order against a tracking read: a transaction holds the order shared, retention waits, and that transaction then takes the shipment. Both finish.
  - A seller redaction between retention's list and its write: retention leaves the order to the seller's record and goes on with the next store.
- **Mutations.** Six, each failing a named test and then restored:
  - OUTSIDE and NOLOCK fail the T-141 test at "no buyer address left behind".
  - KEYSHARE_NOSCRUBLOCK and REORDER_NOSCRUBLOCK are the reviewer's two regressions, each with the scrub's order lock removed. Each fails the retention race at "every buyer row stripped, the worker's too".
  - NOSCRUBLOCK fails the lock-order test with `deadlock detected` (40P01).
  - NOCONFLICT fails the stale-list test with 23505.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - First run: the three new tests failed in their setup, because a COD order awaiting confirmation is cancelled with `reject`. Fixed.
  - The 15 files that run a redaction path: 330/330 (314 s).
  - The four T-141 tests three times in a row: 4/4 each.
  - The six mutations.
- **Open.** The third finding is pre-existing and is now T-142. The booking job writes the provider's status and error text without `applyTracking`'s lock-check-scrub step, so a redaction with an override during a booking can be followed by provider text.

## Batch 4 verification (task/batch-2026-12-16-4, 2026-12-17)

- **Branch.** The batch's eight commits were replayed onto `ae0fc0e`, main's squash commit of batch 3. It has the same tree as the batch-3 tip they were made on. Authors and dates are kept, and there are no co-author lines.
- **Checks on the tip (`016b415`).** `pnpm ops:check`, `migrations:check`, `map:check`, `lint` and `typecheck`: exit 0.
- **Full `@bukalaris/db` suite.** 103 files, 1867/1867 (1620 s).
- **Build and e2e, desktop.** `pnpm build` exit 0. The specs `t107`, `notify`, `t52`, `t49`, `privacy`, `t45`, `ui-shell`, `ui-public` and `t25-images`: 36 passed (1.9 min). The worker's "database does not exist" lines come from it starting before the e2e database exists.
- **Rendered evidence.** The T-107 spec renders the seller refund form's mail note for an order whose buyer left an e-mail, and no note for the test order. The builder looked at the screenshot; there is no independent visual verdict.

## T-142: booking writes after a redaction keep no courier text (SEC-19, T-141 review finding 3; task/t142-booking-redaction, 2026-12-17)

- **Finding (pre-existing).** The booking job stored the provider's status as returned, and its error text, without taking the order or checking for a redaction. `applyTracking` does both. A redaction with an override that landed while a booking was in flight could therefore be followed by courier text, and later redactions skip the order.
- **Code (`shipping/fulfillment.ts`).**
  - `bookingGuard` takes the order `FOR SHARE` and reads whether the order is redacted.
  - `recordBooking` uses it and keeps only a status code on a redacted order.
  - `setBookingError` writes the three error outcomes after the provider call under the same guard, with `[dihapus]` on a redacted order.
- **Docs.** The T-142 entry, and the docs/13 shipment-text row.
- **Tests.** Three races in `fulfillment.test.ts`: a redaction during the courier call (on the success path and the error path), and a courier answer while a redaction holds the order.
- **Mutations.** Three, each failing named T-142 tests:
  - NOSCRUBSTATUS: no scrub of the status;
  - NOSCRUBERROR: no scrub of the error;
  - NOLOCK: no share lock.
- **Runs.**
`pnpm typecheck` and `pnpm lint` exit 0. `heavy-run --lock bukalaris-vitest`, the nine files that drive a booking or a redaction (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 135/135 (156 s); the three T-142 tests three times in a row: 3/3 each.

## T-142 review follow-up: one error write, the tracking read's order lock, no courier text in the job (task/t142-booking-redaction, 2026-12-17)

- Independent review of the T-142 commit (a separate agent): APPROVE WITH NOTES; four findings fixed, two older problems recorded (T-144; the upper-case status rule).
- `shipping/fulfillment.ts`:
  - one `setBookingError` call in the booking job's catch block;
  - `applyTracking` takes the order `FOR UPDATE`;
  - a retried 409/429 rethrows the HTTP status only.
- Tests in `test/fulfillment.test.ts`:
  - the T-142 cases are now parametrized: three answers and two errors;
  - two deadlock tests: a booking error against a tracking read, and two tracking reads;
  - the 409 test asserts the new job error.
- `test/privacy.test.ts`: the hand-made tracking read takes the order `FOR UPDATE`.
- Docs: the T-142 entry (review follow-up), the new T-144, and the docs/13 "Shipment tracking text" row.
- Runs:
    - `pnpm typecheck` exit 0.
    - `heavy-run --lock bukalaris-vitest`, the nine files that drive a booking, a tracking read or a redaction (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 140/140 in 188.4 s.
    - The T-142 tests, the two deadlock tests and the 409 retry test, three times in a row: 9/9 each.

## T-144: a booking write keeps a shipment that moved on (task/t142-booking-redaction, 2026-12-17)

- **Code.** `bookingWrite` (`shipping/fulfillment.ts`) locks the order and then the shipment, and writes only while the shipment is where this attempt left it. The error write, the paid write with its read-back job, and `recordBooking` all go through it. A skipped write ends the job without its follow-ups.
- **Tests.** The T-142 review test also asserts the booked shipment. Four new tests: the pay paid or busy after a tracking read found the resi, the answer after a second worker blocked the shipment, and the error for a replaced attempt.
- **Mutations.**
  - NOGUARD (no state or attempt check): all six fail.
    - The T-142 review test: the 422 error was written over the read's booked parcel.
    - Both pay tests: the paid answer put the booked parcel back to `awaiting_balance`, and the 409 answer deferred the job for a retry.
    - The second-worker test: the late resi overwrote the block.
    - The replaced-attempt test: the old error was written.
  - NOATTEMPT (the state check only): "an error answered for an attempt that was replaced …" fails, because the old attempt's error was written over the next attempt's queue.
  - NOSKIPRETURN (the follow-ups run after a skipped write): "a pay answered (busy) …" fails, because the job was deferred for a retry instead of ending.
  - RECORDUNGUARDED (`recordBooking` writes unguarded): "a booking answered after a second worker blocked the shipment …" fails, because the late resi overwrote the block.
  - PAIDUNGUARDED (the paid write unguarded): "a pay answered (paid) …" fails, because the booked parcel went back to `awaiting_balance`.
- **Runs.**
  - `tsc --noEmit` in `packages/db` exit 0.
  - `heavy-run --lock bukalaris-vitest`:
    - the nine files that drive a booking or a tracking read (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 144/144 in 177.4 s;
    - the T-144 tests and the two T-142 review lock tests, first and then three times in a row: 6/6 each.


## T-144 review follow-up: the booking claim, a definite answer settles a block, guarded writes before the call (task/t142-booking-redaction, 2026-12-17, D-70)

- **Review.** A separate agent: CHANGES REQUESTED. Two Medium findings, both reproduced against the T-144 commit (994a23c after the batch rebase), two Low findings and three nits; the findings, fixes, tests and mutations are listed on T-144.
- **Code (`shipping/fulfillment.ts`).**
  - The move to `booking` is a claim: a compare-and-set on `queued` and the attempt (`setShipmentIf`). A worker that loses it stops before the provider call.
  - The lost-lease branch and the six writes before the call use the same compare-and-set.
  - `bookingWrite` lets a definite answer of the same attempt replace a block (`unknown` or `failed`). A definite answer is a courier order, or a refusal that proves none was made. A retry or an uncertain answer leaves the block.
- **Docs.** D-70; the T-144 entry corrected: five of six NOGUARD tests, the reservation sentence, and the unconditional move to `booking`.
- **Runs.**
  - `pnpm typecheck` exit 0.
  - `heavy-run --lock bukalaris-vitest`:
    - the T-144 and T-142 review finding 2 tests: 12/12, then three times in a row: 12/12 each;
    - the nine files that drive a booking, a tracking read or a redaction: 150/150 in 223.1 s;
    - six mutations (NOCLAIM, PRECALLUNCONDITIONAL, LOSTLEASEUNCONDITIONAL, NOBLOCKREPLACE, ANYBLOCKREPLACE, UNCERTAINDEFINITE), each failing named tests, then restored.
  - Two earlier runs failed on test setup: no debit was reserved at the fake re-quote, and the finding 4 test's booked row lacked `paid`. Both were fixed in the tests.

## T-136: seller brand tokens: a measured accent from the landing palette and a store logo (UI-1, D-69; task/t136-store-brand, 2026-12-17)

- **Code.**
  - `ACCENTS` and the store columns, migration 0041.
  - The settings and logo services (`storefront/content.ts`).
  - Logo keys in `media-variants.ts` and `lib/media.ts`.
  - Two logo routes: HTTP-36, public, and HTTP-37, Seller Admin.
  - The proxy's anchored `IMAGE_ROUTE`.
  - The shell, the preview and the buyer frame draw the logo.
  - The accent tokens in `globals.css`.
  - Five pairs per accent in `scripts/token-contrast.mjs`.
- **Docs.**
  - D-69.
  - The T-136 entry, and the new T-143 (storefront paths on the seller host).
  - The UI-8 status.
  - The ARCH-5 rows SC-10, HTTP-36 and HTTP-37.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint` exit 0; `node scripts/token-contrast.mjs` exit 0 (25 accent pairs pass; lowest: rose label 4.74:1, amber outline on `--muted` 3.44:1); `pnpm map:check` ok.
  - `heavy-run --lock bukalaris-vitest`:
    - `t136-store-brand`, `content`, `landing`, `t25-media-variants`, `rls-contract`, `rls` and `demo`: 7 files, 104/104 in 150.9 s;
    - the race test, three times in a row: 1/1 each.
  - `heavy-run --lock bukalaris-env`, after `pnpm build` (exit 0), at 320 and 1440 px:
    - First run: `t10-theme-preview`, `content`, `ui`, `ui-shell`, `ui-public`, `t25-images`, `security-headers`, `landing`, `t116` and `theme-mobile`: 69 passed, 1 skipped. The new spec failed at both widths because of its own seed: the product had no slug, so the spec opened a wrong URL. Fixed in the spec.
    - After the anchored `IMAGE_ROUTE` and a rebuild: `t136-brand`, `t25-images` and `security-headers` 13 passed, 1 skipped. In the `host-mode` project, `host-mode-t136-logo` and `host-mode` passed 17/17.
    - After the visual review fixes and a rebuild: `t136-brand` and `t10-theme-preview` 8/8; `host-mode-t136-logo` 1/1.
  - Rendered evidence: settings, storefront home, product page, checkout, and checkout past the destination step, at 320 and 1440 px (`docs/evidence/m1/*-t136-*.png`, not committed). Viewed by the builder and reviewed independently:
    - first verdict REVISE: "(bawaan)" overran its card at 320 px; the sample buttons read "Checkout" next to "checkout stays neutral"; "kepala toko" reads as "store manager"; the checkout captures showed no choices; the link underline had no assertion;
    - all five fixed: the row wraps, the samples read "Beli", the help text says "bagian atas toko", a checkout capture past the destination step asserts ink radios, and the spec asserts the teal underline;
    - re-check after the fixes: PASS (the same independent reviewer, 2026-12-17). Its one optional note, top-aligned option content when a neighbour's label wraps, was applied (`content-start`). It also noted an older checkout issue: with COD chosen, the disabled online method keeps a checked radio and a dark border (T-145).
  - Migration 0041 on a populated copy of the dev database (`create database bukalaris_t136_pop template bukalaris`), 2026-12-17:
    - 35 → 42 migrations (0035 to 0041 applied), migrate exit 0;
    - the 6 stores got accent `ink`, version 0 and no logo size;
    - both checks validated; the app role's store UPDATE grants are exactly `accent`, `description`, `logo_height`, `logo_version`, `logo_width`, `name`, `theme` and `whatsapp`;
    - in a rolled-back transaction, 4 of 4 bad rows were refused (unknown accent, one size without the other, a zero width, a negative version) and a valid accent and logo were saved;
    - the copy was dropped.

## T-143: Seller Admin reaches the store by its public address (task/t136-store-brand, 2026-12-17)

- **Code.**
  - `storefrontUrl` (`lib/storefront.ts`, over `storeLinks`) is now used by every Seller Admin and Owner console link to a store's public page: "Lihat toko", the Settings address, the collection, page and landing-page lists and editors, the landing-page preview and the Owner console store page.
  - The theme preview draws product images through HTTP-14 (`imageBase` on `HomeView` and `ProductGrid`).
  - HTTP-14 now follows the store switch: one reader, `storePreference`, serves the pages, HTTP-14 and HTTP-37.
- **Tests.** `e2e/host-mode-t143-seller-links.spec.ts`, three tests on split hosts.
- **Runs.**
  - `pnpm lint`, `pnpm typecheck` exit 0; `pnpm map:check` ok.
  - `heavy-run --lock bukalaris-env`:
    - Red run first: the new spec against the T-136 build, which has no T-143 code. All three tests failed, each at its own assertion:
      - "Lihat toko" was `/s/<slug>`;
      - the preview image came from `/s/<slug>/media/1`;
      - after the store switch the image route answered 404.
    - Then `pnpm build` (exit 0). At 320 and 1440 px, 106 passed (13.4 min): `t136-brand`, `t10-theme-preview`, `content`, `landing`, `t3-pages`, `t25-images`, `capabilities`, `t116`, `t52`, `t63`, `ui`, `ui-shell`, `t37` and `t50`.
    - The whole `host-mode` project, `host-mode-t143-seller-links` included: 54 passed (1.5 min).
  - Rendered: the Settings address at 320 and 1440 px (`*-t136-seller-settings.png`, not committed). The full address wraps inside the header at 320 px; viewed by the builder.
- **Open.** The Storefront API's `canonical_path` stays the path-mode path; it is an API contract question, recorded on T-143.


## T-136 review follow-up: failed-upload cleanup under the store lock, a bounded non-key lock, CSP after host dispatch (task/t136-store-brand, 2026-12-17)

- **Review.** A separate agent: APPROVE WITH NOTES, four Low findings and five nits; the findings, fixes, tests and mutations are listed on T-136.
- **Code.**
  - `setStoreLogo` takes `discard` and removes a failed upload's files inside its transaction. Both logo services take the store row FOR NO KEY UPDATE.
  - Every Settings write to the store row waits at most 5 s (`lockProduct`, `STORE_BUSY`). The upload action keeps no cleanup of its own.
  - The proxy dispatches the host first and leaves the CSP to an image or proof route only on the path the host serves. `IMAGE_ROUTE` has no optional prefix.
  - `scripts/token-contrast.mjs` reads the accents from `globals.css`. The product card title's hover underline takes the accent.
- **Docs.** D-69: the lock, the cleanup, the bounded wait, the proxy rule and the per-store logo number ceiling; the hover wording; STATUS.md.
- **Runs.**
  - `pnpm lint`, `pnpm typecheck` exit 0; `pnpm map:check` ok; the contrast script exit 0.
  - `heavy-run --lock bukalaris-vitest`:
    - `t136-store-brand` 8/8, and three times in a row 8/8 each;
    - with `content`, `rls`, `rls-contract` and `catalog`: 95/95 in 113.1 s;
    - six mutations, each failing named tests, then restored.
  - `heavy-run --lock bukalaris-env`:
    - The red run against the old build failed at the new CSP check (an image-shaped 404 on the seller host had no CSP).
    - After `pnpm build` (exit 0): at 320 and 1440 px, 39 passed and 1 skipped. The `host-mode` project: 54 passed and 1 failed, the route announcer matching the new alert check. After the locator fix, `host-mode-t136-logo` passed 2/2 three times in a row.

## T-145 checkpoint: checkout shows the online methods only under "Bayar online" (task/t136-store-brand, 2026-12-17, in progress)

- **Code.** `(checkout)/checkout/page.tsx`: the online methods' fieldset is hidden (`group-has-[…]/pay:hidden`, pure CSS) while COD or bank transfer is chosen.
- **Tests.** `t49.spec.ts` checks that the group is hidden under COD, shown with its first method under "Bayar online", and hidden again under COD. `t106.spec.ts` chooses "Bayar online" before it reads the list.
- **Runs.**
  - The red run against the build without T-145 failed at the new hidden check.
  - After `pnpm build`, the eight checkout and order specs at 320, 480 and 1440 px: 40 passed, 2 failed (that check at 320 and 1440 px). `host-mode-two-root`: 12 passed.
- **Gotcha.** In a Tailwind arbitrary value `_` is a space: `[value=manual_transfer]` compiled to an invalid selector, and the minifier emptied it to `:has(:is())`. The value's underscore is now escaped (`manual\_transfer`); a probe with the app's Tailwind 4.3.5 compiler shows the right selector.
- **Open.** The rebuild and rerun after the escape fix, the rendered checkout choices, and an independent visual verdict.

## T-145 done: the escaped class holds on the batch branch (task/batch-2026-12-17, 2026-12-17)

- **Runs.**
  - `pnpm build` exit 0; the built stylesheet carries the `:not([value=manual_transfer])` selector.
  - `t49`, `t106`, `t136-brand`, `checkout2`, `purchase`, `t37`, `orders` and `fulfillment` at 320, 480 and 1440 px: 42 passed (7.3 min).
  - `host-mode-two-root`: 12 passed.
- **Visual.** Renders of the payment step with COD and with "Bayar online" chosen, at 320 and 1440 px. A separate agent's verdict: PASS, with no REVISE item.

## T-146: vite 8.3.8 for GHSA-p4f5-76q4-ffq7 (task/batch-2026-12-17, 2026-12-17)

- **Finding.** CI's production audit failed on PR #81 (run 49887723153) with a critical vite advisory published 2026-12-16: a network-exposed dev server permits remote code execution, `>=8.3.0 <8.3.7`. The path is `better-auth > vitest > vite`; `main` fails the same step.
- **Change.** The T-96 override `vite` goes from 8.3.5 to 8.3.8; the lockfile moves vite and its `rolldown` (1.2.19) only.
- **Runs.** `pnpm audit --prod --audit-level high` exit 0, with two moderate advisories left (esbuild, semver). Three database-free vitest files on vite 8.3.8: 55/55.

## Batch of 2026-12-17 verification (task/batch-2026-12-17, 2026-12-17)

- **Branch.**
  - The T-142/T-144 commits were replayed onto `9f43c68`, main's squash commit of batch 4. The only extra line is batch 4's verification record, a docs-only conflict in this log.
  - The T-136, T-143 and T-145 commits were replayed on top of them, with docs-only conflicts in this log, `docs/TASKS.md` and `docs/DECISIONS.md` (task and decision order kept).
  - Authors and dates are kept, and there are no co-author lines.
- **Checks on the combined tree (`723ac6c`).** `pnpm typecheck`, `lint`, `map:check`, `ops:check` and `migrations:check`: exit 0.
- **Full `@bukalaris/db` suite (`723ac6c`).** 104 files, 1893/1893 (1630 s).
- **T-146 (`9abbb13`).** `pnpm audit --prod --audit-level high` exit 0, with vite 8.3.8 installed.
- **Build and e2e (`9abbb13`).** `pnpm build` exit 0.
  - At 320 and 1440 px (and 480 px for `purchase`): 175 passed and 1 skipped (16.6 min). The specs are every one a task of the batch touches: `t136-brand`, `t25-images`, `security-headers`, `t113`, `t10-theme-preview`, `ui-public`, `content`, `landing`, `t3-pages`, `capabilities`, `t116`, `t52`, `t63`, `ui`, `ui-shell`, `t37`, `t50`, `t49`, `t106`, `checkout2`, `purchase`, `orders`, `fulfillment`, `privacy`, `notify` and `t45`.
  - The whole `host-mode` project: 55 passed (1.5 min).
- **CI.** The first run failed at the production audit on a vite advisory published the day before (T-146). The run on this record's commit is the merge gate.

## PR #81 merged (main `130c1f1`, 2026-12-17)

- CI on the batch head `35b2a01`: `verify` passed (49m39s) and `image` passed (2m18s), run 49899832981, attempt 3.
- Attempts 1 and 2 of that run failed before any step of ours: the runner's pull of the Postgres service image `postgres:17-alpine` was refused by Docker Hub ("failed to fetch oauth token", then "authentication required"). The failed job was rerun with `gh run rerun --failed`.
- Squash-merged with `--match-head-commit 35b2a01`; the tree of `130c1f1` equals that of `35b2a01`.

## T-147: documented courier status categories only (task/t147-provider-codes, 2026-12-17)

- **Finding.** Upper-case free text naming the receiver (`DITERIMA OLEH BUDI SANTOSO`) passed the T-47 shape rule. It was kept:
  - in the status history, the webhook inbox and foreign parcels, which no redaction revisits;
  - on a redacted order's shipment.
- **Change (D-71).** `KNOWN_CATEGORIES` (the map's keys plus the sheet's 15 unmapped problem categories) is the only thing these places keep. Matching is trimmed, printable ASCII and upper-cased, and a kept category is stored trimmed. The live shipment of an unredacted order is unchanged.
- **Runs.**
  - `pnpm typecheck` exit 0; `pnpm map:check` exit 0.
  - `heavy-run --lock bukalaris-vitest`, first run: new tests 10/10; 13 files 289/289 (306.3 s); race rows ×3 5/5; six mutations each failing.
  - Second run, after the review fixes: new tests 14/14; 13 files 293/293 (287.5 s); race and read rows ×3 9/9; nine mutations each failing, files restored byte for byte.
- **Review (separate agent).** Request changes, no privacy hole: one major (D-71 understated the seller-side loss when a read carries the courier's status text), two minor (no upper-case case on the read path; old rows not rewritten), two nits (SQL/TypeScript edge inputs; stale docs). All handled; the details are in `docs/TASKS.md` T-147. One finding outside the task became T-148.

## T-148: a failed tracking read keeps no courier text in its job (task/t147-provider-codes, 2026-12-17)

- **Finding (T-147 review).** A failed read's courier message reached `job.last_error`, the worker's job log line and the Owner console's job list, which are never redacted. T-142's HTTP-status-only rule covered booking only.
- **Change.** The `shipment.track` handler rethrows a `MengantarError` as `Tracking read failed: <kind>, HTTP <status>.`; the retry is unchanged.
- **Runs.** `pnpm --filter @bukalaris/db typecheck` exit 0. The new rows 2/2; `fulfillment` and `t115-mengantar-lock` 57/57. Mutation NOWRAP: both rows fail with the courier's text in the job error; file restored byte for byte.

## T-147 and T-148: second review follow-up (task/t147-provider-codes, 2026-12-17)

- **Review.** A separate agent reviewed T-148 and the T-147 follow-ups. It found no blocker and no major. Every T-147 follow-up is resolved.
- **Changes.**
  - The redaction's SQL upper-cases in ASCII only (`collate "C"`), so the database's locale and look-alike letters no longer change the answer (D-71 decision 2).
  - New live-path test: on the store's own key, the seller client's error rebuild runs before T-148.
  - "HTTP 0" is no longer written for a failure without an HTTP status.
  - D-71's note on old rows now covers shipments redacted before T-147.
  - Stale comments and the T-47 track note are fixed.
- **Runs.**
  - `pnpm --filter @bukalaris/db typecheck`: exit 0.
  - New and changed rows: 10/10.
  - Fourteen files: 314/314 (309.8 s).
  - Four mutations, each failing its named tests: NOCOLLATE, NOWRAP, WRAPCAUSE (the live rows only) and HTTPZERO. The files were restored byte for byte.

## T-149: Next.js 16.5.2 security release (task/t149-next-security, 2026-12-17)

- **Why.** Next.js 16.5.2 (2026-12-15) fixes five High and three Moderate advisories in 16.0.0 to 16.5.1. `pnpm audit` did not list them yet.
- **Exposure.** Checked against the code: none of the advisories' preconditions holds here.
  - Hosting is self-hosted, not Vercel.
  - `distDir` is the default.
  - No Route Handler streams.
  - The image optimizer is off.
  - No `next/font` is used.
  - The proxy matcher has no query condition.
  - Every dynamic `<Link>` target is fixed or built from validated slugs.
- **Change.** `next` and `eslint-config-next` are pinned to 16.5.2. The lockfile moves the `next` and `@next/*` packages only, and drops a duplicate `@napi-rs/wasm-runtime`.
- **Runs.**
  - The audit passes the high level; two older Moderate advisories remain.
  - Typecheck, lint and build: exit 0.
  - All e2e projects: 413 passed and 7 skipped (37.4 min).

## T-150: postgres.js 3.4.11 and @types/node 24.19.5 (task/t150-pg-patch, 2026-12-17)

- **Why.**
  - postgres.js 3.4.10 keeps a connection after a query fails to build.
  - 3.4.11 runs only a real tagged template as a query. Before, any object with a `raw` array did; Bukalaris never passes request data to `sql()`.
  - `@types/node` follows the Node 24 runtime.
- **Change.**
  - The pins and the lockfile.
  - A comment on the identity guard: its tagged-template test stays broader than the driver's, so every query waits for the role proof.
- **Runs.**
  - Typecheck and lint: exit 0.
  - Full db suite: 104 files, 1906/1906.
  - Build: exit 0.
  - Eleven database-heavy specs plus `host-mode-two-root`: 49 passed.


## PR #82 merged (main `0282365`, 2026-12-17)

- CI on the batch head `722c3a7`, run 49944943269: `verify` passed (46m4s) and `image` passed (1m42s).
- Squash-merged with `--match-head-commit 722c3a7`; the tree of `0282365` equals that of `722c3a7`.

## PR #83 merged (main `17d5910`, 2026-12-17)

- CI on the head `5677edb` (T-150), run 49952328256: `verify` passed (1h1m22s) and `image` passed (2m2s).
- Squash-merged with `--match-head-commit 5677edb`; the tree of `17d5910` equals that of `5677edb`.

## T-72 slice A: affiliate accounts in the Owner console (task/t72-affiliate-governance, 2026-12-17)

- **Why.**
  - After D-29 the Owner console keeps the platform-wide suspension of an affiliate account. Its only write, `reviewAffiliate` (T-52), had no caller. It cited no case, wrote no status event and had no idempotency key.
  - SA-11 was Planned, and SA-23 searched seller team accounts only.
- **Change (D-72, migration 0042).**
  - SA-11:
    - `/admin/affiliates` is the masked list: newest first, 50 a page, a status filter.
    - `/admin/affiliates/[id]` is the masked view: store memberships, cases, history and the actions.
    - Both need `affiliate.accounts.read`. They are registered in `console-routes.ts` and have an ARCH-5 row.
  - SA-23 shows affiliate hits only to holders of `affiliate.accounts.read`. A hit matches the sign-in e-mail, the canonical contact phone or the user id, and links to SA-11.
  - `setAffiliateSuspension` replaces `reviewAffiliate`:
    - it needs a case about the affiliate, a reason and an idempotency key;
    - it changes the status with a compare-and-set;
    - it writes one status event, one action row and one audit row;
    - a reinstatement first waits for the D-50 locks.
  - The sign-in actions (sessions, recovery link, second-factor reset) run on the affiliate's user under a case about the affiliate.
  - An affiliate's second-factor reset is four-eyes, in the service and in `console_reset_user_mfa`.
  - `CaseReasonFields` and `ActionCard` are shared by SA-24 and SA-11.
  - The audit viewer allowlists `affiliate.account.*`.
- **Independent review** (a separate agent, read-only): no blocker, one major, four minor, five nits and test gaps. All fixed except one kept item:
  1. *Major.* An affiliate case authorised every action on the affiliate's user, and SA-24 opened affiliate-only users.
     - Only the three sign-in actions now opt in (`viaAffiliate`).
     - SA-24 and its reveal need a store membership, as the search already did.
  2. The approvals inbox labelled every `mfa.reset` as a store owner's. SA-24 told staff that a team member who is also an affiliate is reset at once. Both are corrected; the SA-24 view now carries `affiliateAccount`.
  3. D-72 gave a wrong reason for the missing IAM-9 hold: affiliate bank details exist, and sellers pay to them. The text is corrected. The reset-then-bank-change risk is an open owner question.
  4. A case id "007" aliased affiliate 7. Only canonical ids are accepted now.
  - Nits:
    - the list cursor is bounded to 15 digits;
    - access records use the phone class where the phone is read or matched;
    - the search's widening capability stamps the grant's use (`optionalPlatformCap`) and writes no denial row;
    - the reason the affiliate reads is scrubbed;
    - the 0013 T-59b caveat is back in 0042;
    - two four-eyes requests with one key are serialised by an advisory lock, so no orphan approval is left.
  - Lean: `requireNonStaffTarget` (no caller left) and its test are removed; `AffiliateAccountStatus` is folded into `AffiliateStatus`.
  - Kept: the five SA-11 actions each repeat the gate, the CSRF check and the redirect, because t62-routes requires every exported action to start with the gate.
  - Found while fixing: in a single-table select, drizzle renders a column inside a correlated subquery without its table. In `exists (select 1 from affiliate a where a.user_id = "id")` the `"id"` resolves to `a.id`. The SA-24 flag now uses its own query.
    - A test pins the membership count of an affiliate hit and of a list row, with an account id that differs from the membership id.
    - The affiliate projection's count runs in a join, where the column keeps its table.
  - The owner role's BYPASSRLS, which makes the 0042 `EXISTS` on the FORCE-RLS `affiliate` table see rows, is pinned by the role contract (`ROLES` in the isolation registry, `rls.test.ts`).
- **UI.** History rows on SA-24 and SA-11 now read as words, for example "Akun afiliasi: Aktif → Ditangguhkan · Keputusan operator" and "Penangguhan · Dijalankan". They were enum codes, a T-63 pattern that SA-11 had copied.
  - One label set lives in `lib/governance.ts`; the two pages' copies of the action-status map are gone.
  - The case hint said "buka satu di bawah", but the case form sits above the actions on both pages. It now points to the Kasus terbuka section.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint` exit 0. `pnpm map:check` exit 0: 125 route files, 148 rows, 141 Implemented. t62-routes 7/7.
  - `heavy-run --lock bukalaris-vitest`:
    - T-72 and T-63 account tests: 48/48;
    - 19 mutation checks, each caught by a named test, every file restored byte for byte;
    - full db suite: 105 files, 1919/1919 (1519 s).
  - Migration 0042 on a populated copy of the dev database (`create database ... template bukalaris`):
    - 35 to 43 migrations applied, with users 13, stores 6 and memberships 11 before and after;
    - the function: owner `bukalaris_owner`, definer, `search_path=pg_catalog, pg_temp`, EXECUTE for `bukalaris_platform` only;
    - an affiliate reset without an approval is refused, and the same user without the affiliate row is reset at once;
    - the copy was dropped.
  - `heavy-run --lock bukalaris-env`, build exit 0:
    - `t72`, `t63`, `accounts`, `capabilities`, `t62`, `t110`, `super-admin` and `ui-shell` at desktop and mobile-320: 72 passed (9.7 min);
    - after the history polish, `t72`, `t63` and `accounts`: 28 passed (4.2 min).
- **Open.**
  - T-72 slice B (the buyer read side) and slice C (buyer restriction, SA-25).
  - The PRIV-9 reveal of affiliate fields, and an SA-11 lookup by code or link token.
  - Owner questions: closing an account from the console, and a hold on bank-detail changes after a support reset.

## T-151: the TikTok pixel's IPv6 beacon in the storefront CSP (2026-12-17, local, nothing deployed)

- **Why.** The real TikTok pixel script calls `https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6`.
  - The T-106 integration run of 2026-11-16 saw this as a `connect-src` violation. `THIRD_PARTY.connect` never listed the host, because TikTok's published snippet does not name it.
  - T-125 then kept the E2E browser off the provider hosts, so no spec saw it again. The 2026-12-16 docs audit kept it open.
- **Change.**
  - The origin is added to `THIRD_PARTY.connect` in `apps/web/src/lib/security-headers.ts`, with its source in a comment. The header spec builds its expected value from the same list.
  - A new test in `t125-third-party.spec.ts` fetches the beacon from the platform home and expects no CSP violation. Every HTML surface gets the same policy. A control fetch to an unlisted host must raise a `connect-src` violation.
- **Runs.**
  - Web typecheck and lint: exit 0.
  - Mutation: with the origin removed and the app rebuilt, the new test failed (three entries where none were expected). The file was restored and its sha256 matched.
  - `pnpm build`: exit 0.
  - `t125-third-party`, `security-headers`, `signals` and `host-mode-two-root` at desktop and mobile-320: 29 passed, 1 skipped. The skip is the desktop-only HSTS check.
- **Open.** The list has not been checked against a live TikTok test event; that is a production step (PR-20).

## T-152: one terminal log line per checkout submit (2026-12-17, local, nothing deployed)

- **Why.** OBS-2 asks for one terminal checkout outcome with correlation.
  - A buyer's expected rejection left no trace at all: a stale form, an area without couriers, a rate limit. Only unexpected failures reached `onRequestError`.
  - The ops track had named the checkout submit as the first business call site.
- **Change.**
  - `submitCheckout` writes one `info` line `checkout.submit` per submit, with `outcome` (`created`, `replayed` or `rejected`), the store id, the internal `order_id` when an order exists and the rejection's error code.
  - The line is built from bounded values only and written after the try block, so logging cannot fail a placed order.
  - `order_id` joins `LOG_FIELD_ALLOWLIST`.
  - Info lines stay on stdout for a collector. The Log System sink keeps `warn` and above.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `test/ops.test.ts`: 7/7. Mutation: with `order_id` removed from the allowlist, "keeps structured identifiers verbatim" failed. The file was restored and its sha256 matched.
  - `pnpm build`: exit 0. `purchase`, `checkout2` and `auth-csrf` on desktop with `DEBUG=pw:webserver`: 17 passed (1.7 min).
    - The server wrote 22 `checkout.submit` lines: 9 `created`, 1 `replayed` and 12 `rejected` (6 `courier_cod`, 5 `csrf`, 1 `rate_limited`).
    - The keys across all lines were `level`, `time`, `msg`, `request_id`, `module`, `operation`, `page_id`, `store_id`, `code`, `env`, `release`, `outcome` and `order_id`.
- **Open.** The terminal payment and shipment outcomes still have no log line.
  - They are reached on six paths: the verification job, the scheduled poll, the reconciler, the seller's bank-transfer confirmation, the courier webhook and the tracking job.
  - Each transition is a row in the order status history. The worker logs one line per job claim without the business outcome.

## PR #84 merged (main `a5f5dba`, 2026-12-17)

- CI on the head `6bf962b` (T-72 slice A), run 49965659680: `verify` passed (48m16s) and `image` passed (1m47s).
- Squash-merged with `--match-head-commit 6bf962b`; the tree of `a5f5dba` equals that of `6bf962b`.

## T-153: the Log System sink keeps a bounded number of identical events (2026-12-17, local, nothing deployed)

- **Why.** OBS-5: diagnostic backpressure must not block commerce.
  - The AutoLaris callback (HTTP-17) and the Mengantar webhook (HTTP-26) log every refusal at `warn`, and every `warn` event was one `system_log` insert on the app pool.
  - That held for callers with no valid signed reference or webhook id as well, so a flood of unauthenticated POSTs became one database write each.
  - Found while planning the SA-36 webhook counts (T-154).
- **Change.**
  - `SinkThrottle` (`packages/db/src/ops/ops.ts`) keeps at most 20 sink writes a minute per event key (level, module, operation, code) in each process.
  - Later events of the key still reach stdout. The next kept event of the key carries `suppressed`, the number skipped, which joins `LOG_FIELD_ALLOWLIST`.
  - Past 500 distinct keys in a minute, a new key goes to stdout only (a `lazy:` ceiling).
  - `emit()` in `apps/web/src/lib/log.ts` asks the throttle before the sink write.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0. The first typecheck failed with TS1294: constructor parameter properties are not erasable syntax. The class now assigns explicit fields.
  - `test/ops.test.ts`: 9/9.
    - M1 (budget check off by one): the budget test failed. The stored-row test failed too, but from the role bug below.
    - M3 (`suppressed` removed from the allowlist): the stored-row test failed.
    - The file was restored after each mutation and its sha256 matched.
  - `e2e/ops.spec.ts` "sink bound": 50 unauthenticated POSTs to the Mengantar webhook are answered 401, and their new `system_log` rows stay at or below 40.
    - M2 removed the gate in `emit()` and rebuilt the app. The test then failed with 50 rows for 50 refusals.
    - The file was restored and its sha256 matched.
  - `pnpm build`: exit 0.
  - `ops`, `t125-third-party`, `purchase`, `checkout2`, `auth-csrf` and `t115` at both widths with `DEBUG=pw:webserver`: 53 passed and 3 skipped (3.5 min). The skips are the desktop-only server checks of `ops`.
  - Stdout held 52 `unauthorized` refusal lines: the 50 of the flood, plus the forged-signature call of `t115` at each width.
  - The T-152 `checkout.submit` lines in that run were 19 `created`, 2 `replayed` and 24 `rejected` (12 `courier_cod`, 10 `csrf`, 2 `rate_limited`).
  - Full `@bukalaris/db` suite: 1920 of 1921 passed.
    - The failure was the new stored-row test: it read `system_log` as the app role, which may only insert.
    - It now reads as the platform role and the file passes 9/9.
- **Open.**
  - The bound is per process.
  - Edge rate limiting of the two webhook paths belongs to the hosting work (D-23).

## T-154: SA-36 shows webhook receipts and refusals, and names what it does not receive (2026-12-17, local, nothing deployed)

- **Why.** The SA-36 contract (`docs/17`, "Operations") asks for webhook receipt and signature-failure counts, provider balance freshness, and the last backup and restore-rehearsal times. ARCH-5 marked all three as missing.
- **Change.**
  - `consoleWebhookHealth` (`packages/db/src/ops/console.ts`, `ops.read`) counts the last 24 hours for the AutoLaris callback and the Mengantar webhook.
    - Accepted deliveries are the stored order and subscription callbacks, and the stored webhook events. Their unique keys store a repeated identical delivery once.
    - Refusals are the routes' `system_log` rows plus their T-153 `suppressed` counts, split into verification failures and other refusals.
  - SA-36 shows a "Webhook penyedia, 24 jam terakhir" table with its own source state, and a "Belum dilaporkan ke konsol" list.
    - Backup and restore rehearsal are not reported to the console.
    - Provider balance does not apply: every store uses its own provider accounts (D-31).
  - The ARCH-5 SA-36 row is no longer "partial".
- **Runs.**
  - `pnpm typecheck`, `pnpm lint` and `pnpm map:check`: exit 0.
  - `t154-webhook-health`, `rls-contract` and `t62-console`: 28 passed in 3 files.
  - Mutations, one at a time, each failed the first test of `t154-webhook-health`:
    - the 24-hour filter removed from the refusal query;
    - `count(*)` in place of the `suppressed` sum;
    - the Mengantar signature code swapped to `stale`.
    - The file was restored after each and its sha256 matched.
  - `pnpm build`: exit 0. `t62` and `t68` at both widths: 20 passed (1.7 min).
- **Open.**
  - None of the three receipt tables has a time index of its own. The 24-hour counts therefore scan them, which is acceptable while they are small.
  - A reporter that sends backup and rehearsal results to the console is deployment work (D-23).

## T-155: a redacted order gets no digital access when it is paid (2026-12-17, local, nothing deployed)

- **Why.** C-G3 (ADR-0016): redacting an order revokes its grants. D-52 item 8 recorded the gap: `grantDigitalAccessInTx` did not read `order_redaction`. An order redacted with an override before payment therefore got an active grant when it was paid.
- **Change.** `grantDigitalAccessInTx` grants nothing to an order with an `order_redaction` row.
  - The pay transition and a redaction both lock the order row first, so either order of events ends with no active grant (READ COMMITTED).
  - The Purchase signal of such an order is unchanged (D-52 item 8 keeps that half).
- **Runs.**
  - `test/t112-digital-delivery.test.ts`: 5/5. A new step redacts an unpaid order with an override, confirms its transfer and expects no grant for the seller or the buyer.
  - Mutation: with the check removed, the step found one active grant. The file was restored and its sha256 matched.

## T-156: the affiliate verification mail and page carry no text the applicant wrote (2026-12-17, local, nothing deployed)

- **Why.** D-53 left one item open: an anonymous applicant chooses both the display name and the address, and the verification mail greeted with that name; the page the link opens showed it.
- **Change.**
  - The mail greets with "Halo,". The page asks "Aktifkan akun afiliasi untuk <address>?".
  - `previewAffiliateVerification` no longer returns the name. Verification still makes it the account name.
- **Runs.**
  - `t110-affiliate-helpers` 5/5 and `rls-contract` 10/10.
  - Mutation: with the name back in the greeting, the helper test found it in the queued mail. The file was restored and its sha256 matched.
  - `pnpm build`: exit 0. `t110`, `t112`, `host-mode-t110` and `t62` at both widths: 21 passed (3.9 min).
  - Full `@bukalaris/db` suite with T-151 to T-156, before the review fixes: 106 files, 1923 passed (22 min).
- **Open.** The order mails still greet the buyer by the name typed at checkout and go to the address typed there. Changing them is a product choice, recorded in D-53.

## Review of T-153 to T-156 and its fixes (2026-12-17, local, nothing deployed)

- **Review.** An independent agent read the diff. T-155 and T-156 had no findings: the T-155 locking argument holds, and no other mail or preview carries the display name.
- **Fixed.**
  - Blocker (T-153): a throttle entry with skipped events stayed until its key came back.
    - Keys that never recur could fill the 500 slots for good, for example an error digest per query and parameters during a database outage.
    - A count could also land days late in the T-154 24-hour window.
    - Skipped events are now carried into the next minute only. The 500-key cap counts the keys held at once.
  - SA-36 function health counted error rows, not events. `LOGGED_EVENTS` (each row plus its `suppressed`) is now the one count for both SA-36 tables.
  - The `suppressed` merge moved from `emit()` into `SinkThrottle.admit()`, which has a unit test.
  - The T-154 test now covers order callbacks: one in the window, one older.
  - Both webhook routes log every refusal, 413 and 429 included. Before, the AutoLaris 413/429 refusals had no line.
  - The SA-36 column "Tanda tangan ditolak" is now "Gagal verifikasi". `binding` also covers a validly signed call whose body belongs to another payment.
  - The e2e poll waits for rows to land.
  - Wording in docs/16, the T-153 M1 line, and a D-31 note in docs/17.
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0. The first typecheck after the patch failed on two of my own slips, both fixed: an inline comment that swallowed a chained query, and a missing import.
  - Mutations, each failing its named test and restored with a matching sha256:
    - R1: the carry kept past one window;
    - R2: `admit()` not adding `suppressed`;
    - R3: function health counting rows;
    - R4: no window on the order callback count.
  - `ops`, `t68-issues`, `t154-webhook-health`, `rls-contract` and `t62-console`: 100 passed.
  - `pnpm build`: exit 0. `ops`, `t62`, `t68`, `t49`, `t106` and `t115` at both widths: 39 passed and 3 skipped (4.2 min).
    - The skips are the desktop-only server checks of `ops`.
    - In the e2e database the run's Mengantar refusals were 22 rows standing for 52 events, and SA-36 showed 52.
  - Full `@bukalaris/db` suite: 106 files, 1924 passed (22 min).
- **Visual.** I rendered SA-36 at 1440 and 320 px. There is no page overflow, and at 320 px the new table scrolls inside its frame like the other console tables. Verdict UNVERIFIED: no independent reviewer.

## T-157: the SA-14 overview reads the sources that exist (2026-12-17, local, nothing deployed)

- **Why.** The overview listed subscription revenue, open cases and store risk flags as "Belum tersedia", although T-50, T-63 and SA-18 hold their sources. The store card had no billing-state slices (PR-18), and the job card had no backlog.
- **Change** (`consoleDashboard`, `(operator)/admin/page.tsx`, D-73).
  - Subscription revenue (`billing.read`): this month in WIB, invoiced and paid, DPP. PPN is shown apart, only to a `tax.*` holder. Comp, void invoices and last month's rows are left out.
  - Open cases (`cases.read`) with the oldest; risk flags (`tenants.read`) without acknowledged ones and without store names.
  - The store card slices the same stores by billing state as well (trial, active, past due, billing-suspended, no subscription row); both slicings sum to the total.
  - The job card shows the backlog: pending jobs, and since when the oldest due one waits.
  - Only the seller float and the payout and refund queue stay listed as not built (D-27).
- **Runs.**
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `test/t157-dashboard.test.ts` (new, 3 tests) with `t62-console`: 18 passed; with `t50-console` as well, 35 passed in the first round.
  - Twelve mutations, each failing its named test, restored with a matching sha256: the invoiced month window, void invoices, paid by issue date, comp counted, PPN without a tax capability, closed cases counted, acknowledged flags counted, the month cut at UTC, no "no subscription" slice, an inner join that drops a store, the newest due job instead of the oldest, and the first lag row instead of the oldest.
  - `pnpm build`: exit 0. `e2e/t62.spec.ts` at both widths: 16 passed (1.4 min). The run before failed at both widths on the old store-line selector, which now matched both lines; each line has its own test id.
- **Visual.** The dashboard at 1440 and 320 px: no overflow, one column at 320 px. Verdict UNVERIFIED: no independent reviewer saw the renders.

## 2026-12-17 — T-158 checkpoint (SA-37 audit entry page), not done

- Added `/admin/audit/[id]`, `consoleAuditEntry` (`ops/console.ts`), the list's link to each entry, the SA-37 route entry, and `test/t158-audit-entry.test.ts`. All uncommitted on `task/t157-audit-detail`, together with T-157.
- Typecheck, lint and map:check exit 0. Unit: 16 passed. Mutations a1 to a6 each failed a named test. Build exit 0.
- `e2e/t62.spec.ts`: 2 failed at line 153. The "who opened this entry" link shows no read row. Diagnosis and candidate fix are on T-158 in `docs/TASKS.md`.
- Paused at the owner's request ("checkpoint"). PR #85 (batch 9) was left open with CI still running and not merged.

## 2026-12-23 — T-158 finished (SA-37 audit entry page), local, nothing deployed

- **Cause.** The "who opened this entry" link ended its window at `readAt`, a JS clock value taken before the read row was written. The row's `created_at` is later, so the list never showed the read. A new unit test reproduced it on the old code.
- **Fix.** `consoleAuditEntry` returns the audit row's own `created_at`, one millisecond up (microseconds in the column, milliseconds in a `Date`; without the millisecond the window test fails, mutation-checked). The unused `clock` parameter is gone. Leaving `to` out of the link, the checkpoint's candidate, would have been refused as `range_too_wide`.
- **Runs.** `t158-audit-entry`, `t62-audit`, `t62-console`, `t157-dashboard`: 36 passed. Typecheck, lint, map:check and build: exit 0. `e2e/t62.spec.ts` at both widths: 16 passed (1.8 min; the two failures of the checkpoint pass). Full `@bukalaris/db` suite in 3 shards: 108 files, 1,930 tests passed (439 s).
- **How the suite ran.** Three `vitest --shard` runs at once, each on its own throwaway Postgres 17 server in RAM. One server per shard is required: `t65`, `t108` and `t109` count waiting locks across the whole server, so shards sharing one could confirm a race that did not happen.
- **Risk.** T-157 and T-158 together are R2 (`diff-risk` against `464ecd6`): console reads and one audit insert, no migration, no auth or money write. No independent review was run.

## 2026-12-23 — T-162 independent review (Mengantar writes), fixes, local, nothing sent to a courier

- **Review.** Approved by the owner, run by Gemini Neon High through the AGY CLI on code written by Claude. 26 findings; every packet ended with CHANGES REQUIRED. The reviewer has not seen the fixes.
- **Fixed.**
  - `BATCH_NOT_FOUND` while paying stays `unknown` until it is released, and so does every code in a 200 answer that proves nothing. A paid order is never paid again under a new key.
  - An order shipped by hand still shows a booking that is queued, running or unknown.
  - A failed lease release keeps the provider's answer (`shipping_dispatch_release_failed`).
  - Tracking jobs have a key per booking attempt; waiting label ids are bound to their order by HMAC; a null label is accepted.
  - A pickup just before midnight and impossible dates are refused.
- **Refuted or kept on purpose.** A resend uses the same idempotency key by design; `write_disabled` counts as refused; a refused order may be booked again, as the reference says. The remaining notes on hour, seconds and integer ranges, the COD amount on the packing slip and provider text on the store's own shipment row change nothing.
- **Known limit.** A crash between the request and its record on the legacy platform booking path follows T-39; the launch does not use that path.
- **Runs.** `t162`, `fulfillment` and `t115` after the fixes: 126 of 126. `t163`, `t105` and `t169-ship-queue` passed before them. No mutation check was run for these fixes.

## 2026-12-23 — D-92 round two: long texts out, generated pictures, a fashion demo store, local, nothing deployed

- **Texts.** Explanations over about 90 characters were cut on the seller, Owner and affiliate consoles (95 files, four parallel editors, two checkers). The checkers put back eleven sentences that carried a rule: step-up before a payout claim, audited reads, one-time tokens, and "do not book twice" on an uncertain booking among them. List rows show a status; the reason is on the detail page. `SELLER_PAYS_DISCLOSURE` is shorter and again the one source for both affiliate pages; it still says who owes, who pays, and that Bukalaris neither holds, guarantees nor advances the money.
- **Pictures.** `DummyImage` shows one of six generated illustrations for a product without a photo, the same one everywhere; the storefront keeps a neutral drawing in the store's colour. All pictures were generated with the AGY CLI and looked at one by one.
- **Demo.** Batik Nusantara became Mode Harian (`demo-mode-harian`), everyday fashion with 14 product photos, a banner and a logo.
- **Storefront.** The Etalase home shows the promo banner when the promo page is on. A wide picture used as the promo banner no longer appears in its product's gallery; the assertion in `demo.test.ts` failed once with the rule switched off.
- **Found by the page sweep** (every console page without a parameter at 320, 768, 1024 and 1440 px on the production build): the customer list and `/admin/logs` were wider than the page at 1024 px. Both fixed.
- **Fixture.** `t106.spec.ts` seeds the step-up proof a saved key leaves behind. Without it the expiry sweep cannot tell the key's age and cancels nothing, as intended.

## 2026-12-23 — T-178 and T-179: Etalase and the consoles, first version rejected, calm version kept (D-93 to D-95), local, nothing deployed

- **First version.** Boxes on a grey page, icon discs, solid status slabs, coloured menu icons and a mascot in the header. The owner called it untidy. `ui-audit` agreed: 134 to 163 words in the first view on phone and tablet, the same pictures twice, a WhatsApp button in the header.
- **Second version.** Decoration removed after a written contract; two builders worked on the running pages, a separate critic returned 20 findings per surface, and the findings confirmed by looking were repaired. The rules are D-94 and D-95.
- **Card ratings.** `productRatings` counts the store's own shown reviews only. Without the store filter, and without the shown filter, its test fails.
- **Browser suite.** Whole suite on the calm version, three copies at once: 459 passed, 12 failed, from 6 specs. Two failures were one real defect of this work (the review list answered 500 when it held a hidden review: an icon function reached a client component); one was the catalogue id dropped from the product list, put back. Two specs followed the design (store description in the footer, menu button before the name on a phone). In `t169-ship-queue` the order was right and the spec misread "#4" followed by "23 Des" as "#42". All cases of those files, with `t177`, again after the fixes: 46 passed. The whole suite was not run a second time.
- **Database suite.** Full `@bukalaris/db` suite in 3 shards, each on its own server: 129 files, 2,214 tests passed (611 s).
- **Production checks** on `f41a9af`: the production compose stack 0 failures; `verify:docker` exit 0, 107 of 107 policies.
- **Seen.** Seller home and orders, storefront home and product page at 390 and 1440 px; Owner home and store list; affiliate statement and links. Not seen after the change: the affiliate profile page and most Owner detail pages.
- **Known.** Theme Butik gets one more pixel at the sides of its buttons from the shared button. Voucher codes are long random codes; a code chosen by the seller needs a migration and the owner's decision.

## 2026-12-23 — T-180 to T-182: seller home and analytics, voucher codes, first round of gaps (D-96 to D-100), local, nothing deployed

- **Built.** Eight lanes in separate worktrees, each reviewed by an agent that did not write it and repaired, then merged. What each contains is on the tasks in `docs/TASKS.md`; the decisions are D-96 to D-100.
- **Migrations.** `0047` and `0048` applied to a filled copy of the preview database: 64 orders and 4 vouchers unchanged, both traffic tables with forced row-level security, every new constraint validated.
- **Defects found while merging.** A cancelled first order made a buyer a returning one (now tested); phones of the brand Cubot counted as robots; the product CSV ran one query per page; `/s/-/sitemap.xml` was prerendered and broke the build without a database.
- **Database suite.** Full `@bukalaris/db` suite in 3 shards, each on its own server: 2,372 tests passed (888 s). Files changed afterwards were rerun by themselves and passed.
- **Browser suite.** Whole suite, three copies at once: 514 passed, 25 failed, from 13 tests. No application defect among them: outdated expectations (demo store name, grouped numbers, new buttons and links) and, behind one of those, a stock level that was not put back and stopped three later specs. After the corrections all 13 pass at both widths.
- **Seen while looking.** Google Ads asks for `ad.doubleclick.net` and three more addresses the page policy did not allow; added from Google's published list, still to be proven with a real account. The income list went from 50 to 20 orders a page, the Owner lists of subscriptions and shipping accounts to 25. In tables that become cards on a phone, a two-line label ran into the next row.
- **Demo.** One fictional affiliate with 29 commissions in five states and two payments (`docs/DEMO.md`).
- **Not done.** Trend lines per product; links from a source, courier or city to its orders. The second round of T-182 is on the task.

## 2026-12-24 — T-183 and the second round of T-182: the three consoles on one contract (D-101 to D-104), local, nothing deployed

- **Built.** Every page of the seller, Owner and affiliate consoles against `docs/design/ADMIN-UI.md`, in five lanes in separate worktrees, then merged. The behaviour rules are D-103; steps in the Owner console that need a second person run from the stored request (D-104). The layout of the seller home (A-01) waits for the owner.
- **Independent review** (asked for by the owner; Gemini Neon High through the AGY CLI, on code written by Claude). Two findings held and were repaired: a case accepted a due date that does not exist, and a billing period could be empty. Neither has its own test. Four findings about money were refuted against the code; the last packet ended with APPROVE. The reviewer has not seen the repairs or any later change.
- **Defects found by looking and by the browser suite, all repaired.**
  - A form refused by the server lost its message and what was typed: the page had another tree for the first document than for the action's answer, so React mounted it again (`Streamed` in `route-loading.tsx`).
  - One photo could be stored twice when it was chosen in the moment the page became interactive: the uploader's own pick-up and the change event both took it. It showed as one failure in a full suite and in 1 of 225 tries by script. With the event placed inside the pick-up the old build sent two requests each time, the new one sends one; `content.spec.ts` holds that case.
  - Hidden text for screen readers at the end of a cut-off product name widened the seller home by 4 px at 320 px, and a log code that could not wrap widened Log System by 47 px. Both depend on the data; the rules are now in `globals.css`.
  - "Belum disimpan" was a second status region; the price cell lost the focus after saving; panels, the file field and the audit row were wider than a phone.
- **Landing pages.** Benefits and quotes stand without a box each, and the benefits without numbers: they are no sequence.
- **Browser suite, whole, one build, three parts at once.** Three rounds, every failure read. `c52b0d9c`: 532 passed, 45 failed. `230676e1`: 572 passed, 7 failed (two page widths, the double photo, two specs). `5ca33922`: 580 passed, 1 failed: `security-headers.spec` ended before its photo was deleted and left it to `t25-images.spec`. After that repair and the landing change (`ae949828`) the files they touch ran again: 93 passed. The whole suite was not run a fourth time.
- **Database suite.** Whole suite on the merged tree: 2,573 passed. The ten files around cases and billing again after the review repairs: 152 passed.
- **Production checks** on `ae949828`: `verify:docker` exit 0, 109 of 109 policies; the production compose stack with throwaway values, 0 failures; `verify:ledger` on the demo data, no violation.
- **Seen** at 390 and 1440 px: order, product, landing editor, affiliate and chat-order pages of the seller, the affiliate portal, Owner home, store and Log System, the public landing page and shop.
- **Known.** `/seller/affiliates/[id]` is long on a phone (about 6,100 px with 29 commissions).

## 2026-12-24 — T-184: the three homes show the road something travels (D-105), local, nothing deployed

- **Built.** Seller home: the way of an order in five stages with the open order below, and the goods on a shelf; confirming and processing are separate steps. Owner home: stores by subscription as a road, no empty charts. Affiliate home: commission by state as a road. Owner store detail: no empty half beside the readiness column. Seller affiliate detail: newest first, 5 payments and 10 commissions a page, a confirmed payment is one line (6,100 px to 3,900 px on a phone).
- **Seen.** All 79 console pages at 390 and 1440 px on one build: status 200, no sideways scroll.
- **Defects found by looking, repaired.** On a phone three cells of a case lay on top of each other, and two on the staff and emergency-access lists. A lint rule now refuses two cells with the same `place` in one row; it was seen to fail on the defect and to pass the repaired pages. The queue table of Kesehatan sistem is one compact row per kind on a phone.
- **Independent review** (asked for by the owner; Gemini Neon High through the AGY CLI, on code written by Claude; four packets, one refused for its size and split). Repaired: amounts could be cut off on the road at 320 and 1024 px, a long case subject did not wrap on a phone, "habis dalam 7 hari" stood under Masa coba but counts every subscription, the confirm stage opened a list without the transfers, one button needed JavaScript, and the focus was lost after the last order. Not taken over: removing the WhatsApp link from the home; it is the link of the order list for the same right (now said in D-105). The repairs were not reviewed again.
- **A store without orders** no longer reads "semua pesanan sudah beres" and shows one empty line instead of two panels.
- **Database suite**, whole: 2,574 passed (155 files). No database code changed after it.
- **Browser suite**, whole, on the build of `1a111459`: 581 passed, 0 failed, 10 skipped (three parallel parts, 25 minutes).
- **CI in parallel parts.** The last run on `main` needed 61 of 80 minutes with 422 browser tests; there are 591 now. `part` runs the same gates in six independent jobs (static, two database shards, three browser groups split by project) and `verify`, still the required check, passes only when all of them do. No test was removed.
- **The gateway slot names no next provider** (D-79, ADR-0017): any name but `none` and `autolaris` is refused with one message.

## 2026-12-24 — T-185: mail through Cloudflare Email Sending instead of Resend (D-106)

- **Built.** `platform/mail-cloudflare.ts` replaces the Resend transport. New settings for the worker: `CLOUDFLARE_EMAIL_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN`. The API has no idempotency key, so only answers that prove nothing was sent are tried again.
- **Checks.** Type check, lint, system map and code map pass. `t160`, `t161` and `t73` test files: 81 passed. The `check` service of the production stack passes with a complete set of throwaway values, and the stack refuses to start without the token.
- **Mutation check.** Trying again after any 5xx, and trying again after a lost connection, each made "never repeats a send that may have gone out" fail.
- **Independent review** (Gemini Neon High through the AGY CLI, on code written by Claude): approved, no findings.
- **Open.** No real message has been sent yet. A bounce that comes after the answer is not received.

## 2026-12-24 — Production prepared, site not deployed

- **Database.** PostgreSQL 17.11 in Coolify without a public port, five roles, 50 migrations, no data. The three logins connect; the app login cannot create a table.
- **Backup.** Hourly on the server, 14 days. Restored into a throwaway container in 8 seconds: migrations, owners, grants, row-level security, policies and functions are identical. No copy leaves the server yet.
- **Routing.** `docker-compose.production.yml` names the web service for the proxy; one rule in the proxy file serves both roots. On a local Traefik 3.7 six Bukalaris hosts reached the service with their own certificate, and four others (two labels deep, two look-alike domains, another project) got 404.
- **Open.** Certificates, DNS, first deploy, first real mail.

## 2026-12-24 — T-186 to T-192: what the consoles still lacked, built in six stages (D-107)

- **Researched, then built.** `docs/design/DASHBOARD-NEEDS.md` compares 122 needs with the code and orders them. Built: correcting a recipient before booking, next and previous on records, case hand-over, stores that cannot sell with their first open step, defects 2 to 23, copies of landing pages, one way of keeping typed values, tables that scroll in their own box; and with migration 0050 store notes on orders and customers, cost price with margin (store owner only), and notices to every seller (SA-57).
- **Migration 0050** (append-only, four tables, one trigger): applied on a copy with 624 orders and on the demo database. Every new table has row-level security and a registry entry.
- **Mutation checks.** 13 breaks in the notes (rights, author, lock, erasure, store filter, audit text, export) each made a named test fail; the list is in the lane report of T-191.
- **Defects found by running it, repaired.** A product chosen before the script was ready fell back to the empty landing page. A second sign-in step that ran out read "Kode tidak valid". Tables pushed the page sideways at 1024 and 1280 px, and the date over the rows then covered the first one. The totals of Penghasilan were 12 px too wide at 320 px. One database test left the production switch of a courier on for the next file.
- **Seen.** 246 console pages measured at 320, 768, 1024, 1280, 1366 and 1440 px: none scrolls sideways. New screens looked at on 390, 1280 and 1440 px.
- **Independent review** (Gemini Neon High through the AGY CLI, on code written by Claude; five packets). Cost, margin and notices: approved. Repaired: the right to read notes was asked after the number was checked; affiliate forms kept nothing when the form protection refused them; the sign-in message now follows the refusal's own code. Not changed: a tampered record number in one's own request can only redirect that same person within the site; two one-line reason fields still empty on a refusal. A repair of the seller forms was taken back, because after a switch of store its message vanished with the page (F-11).
- **Checks.** Database suite, whole: 2,668 passed. Browser suite, whole, on `c994860b` plus spec repairs: 603 passed, 0 failed, 12 skipped. After it only the sign-in message, the affiliate forms and test helpers changed; the specs that touch them were run again on the last build at both widths. `pnpm verify:docker` passed on `91b63d56` (180 tables, 112 policies, 0 registry differences).
- **Open.** The four decisions in section 8 of the needs page. Nothing is deployed.

## 2026-12-25 — T-202: faktur pajak for subscription invoices, made by hand in Coretax (D-108)

- **Built.** The legal PPN breakdown on invoices, tax data of a store (sealed, last four digits shown), a register of fakturs with its due date and a list to type into Coretax (SA-58, HTTP-57), number and date for the seller, the company's own tax data ("belum diisi" until the owner gives it), and migration 0055.
- **Checks.** Type check of both packages, lint of the touched pages and the system map pass. `t202`, `t50*`, `t65*`, `rls*`, `demo` and `t48-copy-guard`: 15 files, 306 tests passed and 1 failed (the last one, see below).
- **Mutation checks.** 28 breaks (rounding, legal form at another rate, price step, rights, store isolation, due date, faktur dates, closed records, one faktur in force, erasure, the content, rights and purpose of the list, the policy correction) each made a named `t202` test fail. Two of them first got no run because the test server was nearly full; both were caught when run again.
- **Migration 0055** applied on a copy with 66 stores, brought to 0054 first and given one affiliate tax row by hand: the policy of 0054 became retired, version 2 confirmed, the tax row unchanged; a second run did nothing. The copy held no subscription invoices.
- **Known failure, not from this task.** `t48-copy-guard` names 27 texts with "Mengantar" on the public pages; none was added here.
- **Open.** No browser run and no screenshots of the new screens, no independent review, no whole suite or build. No accountant has confirmed the reading of the rules (`docs/legal/README.md` section 5). NPWP, PKP date and address of the company.

### T-202, second pass: trying to break it

- **Fixed.** (1) Erasing a seller's tax data at the same moment as a faktur was recorded with it could go through; the faktur guard in 0055 now locks that version and refuses erased data. (2) An old tax data form sent again gave a server error whose text carried the sealed values and the fingerprint; it is now a sentence, and other database errors go on without the parameters. (3) The affiliate tax list of the console also held store rows. (4) The Coretax list started too late for the oldest open invoice; it now starts there, at most a year back, and its last column names a replaced or cancelled faktur. (5) On a paid invoice without a faktur, the seller now reads that tax data is missing and gets a link to the form. (6) One sentence about where to find the 16-digit NPWP had no source and is gone.
- **A test of T-197 was red and the first pass did not run it.** Its prices ended in Rp1, which the Rp100 price step of T-202 refuses first; it now uses whole hundreds.
- **Checks.** `t202`, `t197`, `t198`, `demo`: 4 files, 68 passed. `t202` and `t50-*`: 8 files, 148 passed. `rls*`, `t65*`, `t71*`: 6 files, 158 passed. Type check of both packages, lint of the billing pages and the system map pass. The new `t202` tests failed on the old code; the erasure test also failed with only the row lock taken out.
- **Migration 0055 again**, on two scratch databases taken to 0054 with one store and one unpaid invoice (before the guard change above): one policy per date in both. A policy that a person confirmed is left as it is, so there it still says "invoice created" and NPWP only.
- **Not covered.** The two page changes (start date of the list, the seller's hint) have no test and no browser run.

### T-202 joined with the custom domains and late-order work

- **Migration renumbered 0055 to 0057** (0055 and 0056 were taken); the SQL is the same byte for byte, the snapshot was generated again and the schema shows no drift. The entries above keep the old number.
- **Applied on a copy of the preview database** (4 stores, 624 orders, 376 audit rows): counts unchanged, the policy of 0054 retired, version 2 in force; a second run did nothing.
- **Tests.** The one-invoice-per-transfer rule refused the test helper, which used one reference for all; it now names the invoice. The privacy inventory test names the sealed address of a store as the store's own data. `t48-copy-guard` stays red on the public pages.

### The whole suite on the joined branch

- **Database suite** (four shards): 2884 of 2886 passed. `t62-routes` did not know the menu entry "Faktur pajak" (updated, passes); `t48-copy-guard` stays red on the public pages until the owner decides on the provider's name there.
- **Browser suite**, split by project with a database each, as CI does: desktop 272 of 273, mobile-320 269, the rest 98. A first run split with `--shard` mixed projects in one database and gave false failures (a second factor enrolled on one host and used on another, orders that other specs write with plain SQL): never use `--shard` here.
- **Two layout defects fixed.** The console's "Owner" label was hidden up to 400 px; it now stands under the brand. A long name without a space pushed the page sideways on Penghasilan (buyer name) and the console overview (store name): both wrap. `t168-income` buys with such a name and failed on the old build.
- **Measured after the fix:** 41 list pages of both consoles, filled with names of 60 to 100 letters, at 1440, 1366, 1024, 390 and 320 px: no overflow. The specs of the touched screens were run again at both widths; the whole browser suite was not repeated after this fix.

### D-109 and the independent review of T-202

- **D-109.** `t48-copy-guard` is green (5 of 5): it lists the public seller and legal pages that may name Mengantar. The late-orders bar of a lapsed store leads to Langganan (`w2-shell`, desktop and 320 px).
- **Review of T-202** by another model (AGY, Gemini; two packets, database and web), both "changes required". Fixed:
  - A database error while the company data was saved, or while a key was changed, carried the sealed values in its text. Only the database's own message goes on now, and of two saves at once the second is told to reload.
  - A changed form token on the seller's tax data closed the panel and lost what was typed; it is now a message in the form.
  - The Coretax list answered the plain form with JSON; it now returns to the page with the message. A period with no invoice downloads no empty file. The page says so when older invoices lie before the first day it offers. A file sent in a text field counts as empty.
- **Not changed, with the reason read in the code.** Affiliate erasure under row security: the app role has no UPDATE on `tax_identity`. Erasure against a repeatable-read snapshot: no write uses that level. The address CHECK on existing rows: nothing wrote store tax rows before T-202. Total equal to price plus PPN: `subscription_invoice_amount_chk` holds it. `in_review`: nothing sets it on a tax identity. The dropped `tax_identity_reseal` signature matters only for a rolling deploy, and nothing is deployed. The two store functions trust the user id the app passes: the database does not know the session user, the capability check stands before them.
- **Checks.** `t202`, `t65`, `t48`: 86 passed; the two new tests fail on the old code. `t50` in the `gateway` project: 6 passed, now with the tax data form, the list, the same form without JavaScript, and recording a faktur. Type checks, lint, build and system map pass. The whole suites were not repeated, and the review was not run again on these fixes.

### Company data in the platform settings, and the late-orders mail of a lapsed store

- **Company data.** `/admin/settings` opens with name, NPWP (last four digits), PKP date, address and the transfer account, and says what is missing while PPN is on or no account is set. It is the same record and the same form as in the tab Paket; saving returns to the page it was opened on. Nothing was filled in.
- **Late-orders mail.** For a store that is read-only the 48 and 72 hour mails say to extend the subscription first, with the link, as the bar in Seller Admin does. A store in its grace days keeps the old text.
- **`t50` now also runs at 320 px** (`gateway-320`). Its transfer test used one bank reference for every project, which the one-invoice-per-transfer rule refused on the second; the reference is now per run.
- **Checks.** `t201`, `t202`, `t62-routes`: 56 passed; `console-labels`, `t48`, `t62-console`, `t50-console`: 60 passed. Browser: `t62` and `w2-owner` desktop 20, `t62` at 320 px 8, `t50` at 1440 and 320 px 12. Type checks, lint, build and system map pass. The whole suites were not repeated. `/admin/settings` was looked at at 1440 and 320 px.

**Whole db suite on this working tree (2026-12-25), two shards on separate databases:** 2888 of 2889 tests passed. The one failure was
`t65-literal-scan`: the SQLSTATE `23505` in `tax/entity-profile.ts` (from `d7230528`) was not on its allow-list. It is a Postgres error code, not a tax
parameter, and is now listed with that reason. The gap review of both consoles is `docs/reviews/2026-12-25-admin-gap-review.md` (a proposal).

### T-203: the first batch of the gap review, and the subscription invoice on paper (2026-12-25)

- **Invoice.** `/seller/billing/invoices/[id]/cetak` puts one invoice on one sheet: issuer, store, period, price, DPP nilai lain, PPN and total as stored. Unpaid: the account
  to transfer to, only when one is set and no gateway is on. Paid: the date, and the faktur number once the team has recorded one. It says it is not a faktur pajak.
- **Subscription.** The seller gets a mail when a transfer is recorded; the billing job fails by name of the store and still bills the others; the console home says when the transfer
  account or the support contact is missing; an invoice is found by bank reference and faktur number; its history names the staff member; the owner of an existing account
  gets a mail when a store is made for them.
- **Risk list.** `orders_unconfirmed` is replaced by `orders_late`, the 72 hour rule the seller sees. New: `shipping_key_refused`. The first version read `needs_key`, which every
  new store has, and missed a key refused by the account scan, which recorded 401 like an outage. The scan now records a refusal in its own words, and the rule reads that.
- **Seller Admin.** A read-only store sees "Perpanjang untuk mengubah" in place of a save button; "Langganan habis", "sebelum PPN"; subscription answers in Bantuan.
- **AutoLaris stays retired by the switch** (`PAYMENT_GATEWAY`, ADR-0017): `t161` finds no word of it on any buyer, seller or console page while it is off. The code is not deleted.
- **Lanes.** The added lines of every local branch and worktree were compared with this branch. What is missing are earlier forms of lines that were changed later, and the
  T-161 page-status code of `l-gateway`, which exists here in another form (`t161` proves the 404). No worktree, stash or branch was removed.
- **Checks.** Whole db suite in parts, 2891 tests: 2890 passed; `t50-literal-scan` flagged two message caps in `billing/jobs.ts` (no tax figures), now listed with their reason, and passes.
  Browser: `t50` at 1440 and 320 px 12, `t62` and `first-store` desktop 11, `first-store` host-mode 3, `t161` and `w2-shell` at both widths, `t169-ship-queue`
  and `dashboard` at both widths, `w2-owner` 17. Type checks, lint, build, system map and code map pass. The whole browser suite was not repeated, and no independent review was run.

### Independent review of the branch before the pull request (2026-12-25)

Reviewer: Gemini Neon High through `ai-ask review claude`, one pass over 13 parts of the diff, then one over the fixes. Each finding was read against the code first.

- **Fixed: billing.** An operator's void or comp could void an invoice while a seller's Pay was being written; it now waits for that Pay and is refused. Choosing another term
  voided the unpaid invoice also when no new one followed. Migration `0058`: the bank reference and the settling person of a paid invoice are final, and covered time cannot be emptied.
- **Fixed: tax data.** Database errors on a tax write carried the failing row (sealed values, last digits); they now name only the code and the constraint. A stored company NPWP that
  can no longer be opened asks for the full number instead of failing.
- **Fixed: late orders.** A job that ended without a mail used up its orders. The first fix still blocked the same order until the next day, when it can be past the 48 hour level
  (found by the second pass); the next hourly run now queues it.
- **Fixed: domains.** A worker that stalled past its lease could remove a host or write over the next worker. Every write now asks for its own lease, and a removal needs 15 seconds left of
  it. A stall between that question and the request itself stays possible: the provider call cannot be part of a transaction.
- **Fixed: console.** The time of a refused courier key; the reason of a cancelled approval in the audit view.
- **Not changed, with the reason read in the code.** `resendInvitation`: only an owner holds `members.manage`, and an owner may assign both roles. The address CHECK of `0057`: `main` writes affiliate
  rows only. The PPN gap of `0057`: only for a database that ran `0054` on an earlier day. The Cloudflare tokens in the compose file belong to `check` and `worker`, not `web`. `settleZeroBill`: its one caller is
  checkout, in the same transaction, for a bank transfer of 0. `stopOrders`: `unpaidOnly` already refuses a held order. `courierReports`: the database guard compares the same way, and shipping
  requires a waybill. Resolver `search_path`: the registry's rule for that kind. A Pay that meets a void: it reads the invoice again after its insert (T-195).
- **Open, minor.** `X-Forwarded-Host` leads to a host lookup; page numbers below 1 in `consoleDomains`; the invoice creator uses the application's clock for the period and the database's for the plan;
  an unpaid invoice whose period ended is closed even while a payment attempt is live (D-20; relevant once a gateway is on).
- **Checks.** Whole db suite in three parts before `0058` and the second late-order fix: 2895 passed. After them: 275 billing, tax, RLS and demo tests, then 194 for late orders, domains and jobs. The new
  tests for `0058`, the late orders and the domain lease fail without their fix. All migrations ran on a copy of the filled dev database (35 to 59, row counts unchanged). Type checks, lint, build,
  system map and code map pass. No browser test was repeated: no page changed.

**First CI run of the pull request (#91):** database, desktop, host-mode and gateway jobs passed; one of the mobile tests failed. The mobile menu of the public site moved the focus to its first
link one frame after it opened, so on a slow device it took the focus back from the link the visitor had moved to, and Enter opened the wrong page. The focus now moves as the menu opens. The test
slows the frame down on purpose: it fails on the old code and passes 18 of 18 on the new one (320 px and desktop, three times each).

## 2026-12-26 — T-204 to T-208: the rest of the gap review and what was missing before the first store (local branch `task/gap-204`, nothing pushed or deployed)

Built in nine lanes, each in its own worktree, and joined one by one. Behaviour that was chosen on the way: D-110.

- **T-204, seller.** COD that the courier still holds stands apart from money received, a hand-over list per courier, a payout note per order, a unique code on bank transfers, a chat order from an
  abandoned cart, the total before saving, changing a variant before booking, more time for an unpaid transfer, results per landing page.
- **T-204, console.** "Saya sudah transfer" for subscriptions, correcting a recorded transfer, reminders by hand with a trace, contacting an owner through the audited reveal, billing work first on the home.
- **T-205.** Mail about a decided transfer, parcel trouble, changed bank accounts, a recorded faktur, a suspended store and a sold-out landing product; queues "Perlu refund" and "Perlu dicek"; the last
  read Mengantar balance; hiding a variant; closing for a holiday; links from setup gaps; the state of the daily cleanup; `robots.txt` and `sitemap.xml`; a runbook section for closing a store on request.
- **T-206 to T-208.** A price increase with a start date, notices by mail, retention periods in the console.

**Migrations `0059` to `0066`.** Lanes that had used the same number were renumbered by generating again; the hand-written SQL was kept byte for byte and the generated structure compared. All ran on a copy of
the filled dev database (35 to 67): stores, variants, orders and notifications unchanged, no constraint left unvalidated.

**Found while joining.**
- A product whose visible variants were gone raised no "Stok habis" mail while a hidden variant still had stock: one lane sold out by the sum, the other hid variants. Fixed; the new test fails without it.
- `t50-literal-scan` refused two numbers in the billing module: 14 (days of notice) and 180 (length of an error text). Neither is a tax figure; both are listed with their reason.
- `robots.txt` and `sitemap.xml` belonged to no module of the system map.
- `first-store.spec.ts` still expected delivered COD under money received. It now asks for the amount under "COD ditagih kurir" and Rp 0 under "Uang masuk" (S-01).

**Checks on the joined branch.** Whole database suite in three parts: 3039 of 3039 in 194 files. Type checks, lint, build, system map and code map pass.

## 2026-12-26 — T-209: a suspended store is not billed, a closed store is not in stock, and two independent reviews (branch `task/gap-204`, not deployed)

- **Billing.** The cycle writes no invoice and no notice for a store the platform suspended. It takes a share lock on the store row, so a suspension that commits at the same moment counts (D-110 point 8).
- **Feeds.** Both product feeds and the JSON-LD of the product page say out of stock while the store is closed for a holiday; the stock itself is unchanged (D-110 point 9).
- **Reviews.** Two passes by Gemini Neon High through `ai-ask review claude`: one over the services and server actions of T-204 to T-209 in
  ten parts (seven CHANGES REQUIRED, three APPROVE), one over the fixes (CHANGES REQUIRED). What was fixed, and what was left after
  checking the code, stands under T-209 in `docs/TASKS.md`. The fixes that followed the second review (`innerPath` and three tests) had no third pass.
- **Migration `0067`.** An open transfer claim names its sender, and its invoice is voided only by a lapse. Migrations 35 to 68 ran on a copy of the filled dev database: row counts unchanged, no
  constraint left unvalidated.

**Checks.**
- Whole database suite in three parts: 3050 of 3050 in 194 files. After the second review: 95 of 95 in the four files it touched.
- Each rule was broken on purpose: the T-209 tests for billing, codes, orders, availability, mails and redirects failed, and passed again once restored. The three tests changed after the second
  review were broken once more, with the same result.
- Browser, production build of the final source: desktop 295 passed, mobile 292, host mode, gateway and 480 px 105; 12 skipped. Three tests of `ops.spec.ts` failed in that run:
  - Two on desktop, because the two lanes ran at once on overlapping ports (`EADDRINUSE`). Alone: 6 of 6.
  - One on mobile, 2 of 5 when repeated: it opened the menu before the next page had arrived, and arriving closes the menu. The test now waits for the page first: 10 of 10.
- Type checks, lint, migration, operations, system map and code map checks pass.

**Open.** `t48.spec.ts` (SA-07) timed out once on a loaded machine; the cause was not found and it passed in the full run. It cannot be repeated on one database, because the cashback draft of the first
pass stays. No test covers a chat order that gets the cart before the buyer does; only the other order is covered.

## 2026-12-27 — T-210: UI review of the screens of #93, and two tests that failed by chance (branch `task/after-93`, not merged, not deployed)

**Changed.**
- Amounts at 320 px: a chart with three figures cut the courier's COD to "Rp 230.…"; it now takes two columns on a phone. Term prices, transfer amounts and the COD list no longer break badly either.
- The search icon of a list dropped below its field without JavaScript.
- The order buttons of a landing page are gone while the store is closed.
- Owner console: warnings carry an icon, the correction of a transfer is red, date fields in the notice panel take the full width, the retention row stays marked while its panel is open.
- Seller billing offers "Saya sudah transfer" on the list by the same rule as on the invoice: with the gateway on, only when a transfer was already reported. The gateway is off today (D-79).
- `t182-wave3.test.ts` expected a row order that `affiliate_link_results` does not promise; it failed on `main` after #93 and failed here too once the order was reversed. The test now sorts; the page looks rows up by link.
- `t205-launch.spec.ts` could meet the limit of three sign-ins in ten seconds (the trace shows a 429); it now waits first.

**Checks.** Lint, type checks, system map and production build pass; 19 of 19 in the two affiliate database files. Browser: 94 of 95 in the specs of the changed screens (desktop, 320 px, gateway);
the one failure was the sign-in limit above. Screens were read at 320 px and desktop. The figure strips were also read at 1060 px: three columns, nothing cut.

**CI.** Pull request #94, commit `ca6cdc6b`, 2026-12-27: all eight checks passed, with the whole database and browser suites and the image. Those suites were not run locally.

## 2026-12-29 — T-211 to T-214: offsite backup, landing page offers, quantity price, and gaps found page by page (branch `task/launch-bank-transfer`, not committed, not deployed)

**Changed.** Scope and rules are under each task in `docs/TASKS.md`; decisions D-111 and D-112. D-112 waited for the owner, who confirmed it the same day.
- T-211: encrypted copies to R2, runbook, deploy guide, `STATUS.md` and task statuses corrected against the code. A bucket lock answers 409 on a repeated upload; the script then asks whether the object is there.
- T-212: running flash price and YouTube video on the landing page. A video without a cover was a black box; it is now a light one, and the editor recommends a cover.
- T-213: quantity price per variant, migration `0068`.
- T-214: menu and page audit by a second AI tool, every finding checked against the code first; its own copy changes were reviewed and applied by hand.

**Checks.**
- Database suite in three parts: 3058 of 3059. The one failure expected an old message; the test now asserts the error code and its file passes, 19 of 19.
- T-213: six rules broken on purpose, each caught by a named test.
- `0068` on a throwaway database filled with the seed and the demo stores on the code of `cf918fc0`: 34,316 rows in 97 tables and 968 order lines unchanged, no constraint left unvalidated. It did not run on a copy of the dev database.
- Operations checks 18 of 18, against a fake bucket. The offsite script has never written to a real one.
- Browser, whole suite on the build before the last screen changes: host mode, gateway and 480 px 106 of 106; 320 px 294 passed, 1 failed, 8 skipped; desktop 296 passed, 3 failed, 4 skipped. The four failures:
  - `affiliate-recruit.spec.ts` (desktop) still expected the empty form that T-214 replaced by a note; the test was updated.
  - `t44.spec.ts` (320 px) needs the picture that `content.spec.ts` uploads, and the split of the suite had put that spec in the other half. With it in the same run it passes.
  - `ops.spec.ts` and `security-headers.spec.ts` (desktop) start their own server on a fixed port. `ops.spec.ts` met `EADDRINUSE`; this machine hands out local ports from 1024 up, so an outgoing connection can hold that port. The same cause is likely for the second, whose output is not recorded; it failed twice and passed in every later run.
- After the last screen changes (checkout summary runs to the edge of the screen, stage names of the dashboard no longer cut at 1280 px, `/fitur` with quantity price and video and a current dashboard picture, light video box): the specs of those screens and of the four failures, desktop 32 of 32, 320 px 25 of 25. The 320 px run used the build before the dashboard picture was replaced. The rest of the suite was not repeated.
- Lint, type checks, production build, system map and code map pass on the final source.
- A build in a copy under `~/.cache` lost most of the stylesheet (40 KB instead of 197 KB) and failed ten tests; the cause was not looked for further. Build in the worktree.

## 2026-12-29 — T-215: checkout with less text, no affiliate code, address in three fields, filled demo (branch `task/launch-bank-transfer`, not committed, not deployed)

**Changed.** D-113. The checkout has no affiliate code; texts of couriers and payment are shorter. The address is kecamatan, kelurahan, postal code. The blue outline of a chosen courier or payment method follows the rounded frame instead of being cut by it. Demo landing pages have pictures, a stand-in video and a quantity price.

**Checks.**
- Database: demo seed, checkout, copy guard, gateway-off and affiliate files 65 of 65 and 279 of 279 before the address change; after it, address, shipping, provider and checkout files pass (four tests in `t215-address.test.ts`, the others 183). The whole suite was not repeated.
- Browser before the address change: checkout and affiliate specs 74 of 74; gateway, 480 px, host mode and the other specs that reach the checkout 204 passed, 4 skipped.
- Browser with the three address fields: 230 passed, 3 failed. Two were `shipping.spec.ts`, which counted two fake areas for "bandung" where there are now four; the count was updated. The third was `t110.spec.ts` at 320 px: the programme still read as off after saving, a step before any checkout. The cause was not found; it passed three times in a row afterwards.
- Final build (spacing and one word changed): 23 of 23 at desktop and at 320 px in the checkout, shipping, voucher and affiliate-link specs.
- Lint, type checks, system map, code map and production build pass. Screens read at desktop and 320 px, nothing wider than the screen.
- The search and the 50-row limit were tested against fake answers, not against the live courier service.

## 2026-12-29 — T-216: phone view of the store and checkout, variants without a price (branch `task/launch-bank-transfer`, not deployed)

**Changed.** D-114. Bottom bar, search field on the home page, category page, photo first on the product page, one-line cart total, sticky order bar with "Rincian pembayaran". Repaired on the way: the cart's total and button on a phone ended 16 px short of the margin, because the free-shipping line pushed the button out of its column.

**Checks.**
- Browser, before the variant change: 131 passed, 2 skipped in the buyer specs at 320 px and desktop; then 33 passed (checkout, cart, CSRF at 320 px) and 77 passed (480 px, gateway, host mode).
- Browser, final build: 20 of 20 at 320 px and 20 of 20 at desktop in the storefront, product, cart and purchase specs. The new variant test first failed on a real fault: a variant without a sale kept the flash-sale line of another one; repaired and passed.
- Lint, type checks, production build, system map and code map pass. Screens read at 390 and 320 px; nothing wider than the screen.
- Not checked: a real phone, Safari, and the keyboard of a phone over the order bar.
- Whole browser suite, on the build before the variant change: 297 passed and 8 skipped at 320 px, 301 passed and 4 skipped at desktop, none failed.

## 2026-12-29 — T-217: landing pages without a FAQ (branch `task/launch-bank-transfer`, not deployed)

**Changed.** D-115. Blocks for the problem, the steps and the guarantee; no FAQ in the choices; the four demo landing pages rewritten in that order.

**Checks.**
- Database: `landing.test.ts` and `t170-menus.test.ts` 26 of 26, `demo.test.ts` 4 of 4.
- Browser: 17 of 17 at 320 px and 17 of 17 at desktop (landing, offers, availability, store, shell).
- Lint, type checks and production build pass. The demo pages were read at 320, 390 and 1280 px: no FAQ, nothing wider than the screen.
- 2026-12-30: the button under the subheadline is gone from the page, the editor and the demo. Again 26 of 26 and 4 of 4 in the database files, and 14 of 14 at 320 px and at desktop (landing, offers, availability, affiliate links).
- 2026-12-30, tidier layout and full-width pictures: agy reviewed the page on its own copy and three reviewers checked the draft; what they reproduced is repaired (text against the opening picture, a caption against the next band, "Pesan" leaving no room above the heading, an order error shown far above the form, a flash note said twice after its end, focus on the video, enlarged text and long words scrolling sideways). 20 of 20 at 320 px and at desktop (landing, offers, availability, affiliate links, storefront offers). Read at 320, 390 and 1280 px, and at 320 px with text at 150% and 200%.

## 2026-12-30 — T-218 to T-221: three themes, testimonials with photos, shipping quotes, and an audit with its repairs (branch `task/after-95`, merged with #96, not deployed)

**Changed.** Scope and limits are under each task in `docs/TASKS.md`; decision D-116; migration `0069`.
- T-218: Etalase, Minimalis and Galeri, chosen under "Tema" in the side menu, each with its own settings beside a live preview.
- T-219: photos per testimonial.
- T-220: fewer calls to the courier service per quote, no raw provider text for the buyer, and one odd courier no longer hides the others.
- T-221: five audit lanes (orders, shop settings and roles, subscription invoices, Owner console, code map and documents) and their repairs. Their commits carry the number T-218.
- Found on the production build: the theme preview asked for a new drawing after every answer, without end. Repaired.
- agy reviewed the three themes on its own copy; its diff was read before the merge. Three columns on a tablet, headings in order of size, 44 px targets on a phone, quieter Minimalis and Galeri.

**Independent review** (static, a separate agent), three findings:
- Links to the console in two staff mails used the seller host, which answers 404 in production. Repaired.
- An invoice with an open request to record it as paid could be cancelled. Repaired; a race in the same instant remains and is named under T-221.
- Both repairs were broken on purpose: three named tests failed; restored, 47 of 47.

**Checks.**
- Database, whole suite: 3131 of 3134. One real failure: the word "mengantar" in the order status reads as the provider's name; the sentence was changed. The other two were in `t218-console.test.ts`, whose source was being broken on purpose while the suite ran. The three files then passed, 52 of 52. The whole suite was not repeated.
- CI on pull request #96, commit `c1957973`: static and all browser jobs and one database half passed; the other half had 1 failure of 1850. `t50-console.test.ts` cancelled an invoice after its request to be recorded as paid was approved, which the repair above now refuses. The test asserts the refusal, and that an invoice voided all the same is never recorded as paid. The local run of the whole database suite was before that repair, so it did not show this.
- CI on commit `ad58df0c`: both database halves and all other jobs passed; desktop 305 passed, 1 failed. `t204-billing.spec.ts` left the page right after "Ajukan pelunasan", without waiting for the answer, and the request was not there afterwards; the same application code had passed that test in the run before. The likely cause is that leaving cut the request off. The test now waits for the stored request; 6 of 6 in three repeats at each width.
- `0069` ran on a populated copy.
- Browser, whole suite on the final build: desktop 302 passed, 4 failed, 4 skipped; 320 px 298 passed, 4 failed, 8 skipped; host mode, gateway and 480 px 106 of 106. The same four tests failed at both widths, and all four expected the earlier screens: the place of an error message in the Meta panel, the badge "Belum aktif", the link of the webhook answer, and the key form that gives way to the request to switch on two-step verification. The tests were updated, not the application; the three files then passed, 8 of 8 at each width.
- WebKit and Chromium opened the four demo stores, before the agy changes.
- Lint, type checks, production build, system map, code map, contrast, operations and migration checks pass.
- Screens of the themes at 320, 390, 820 and 1366 px: nothing wider than the screen, by agy's measurement; the before and after sheets were read. Not looked at: theme settings other than the default, a sold-out product, an empty collection, a paused store, and pages without JavaScript.
- `pnpm verify:docker` was not run locally; the `image` job of CI covers the image.
- Shipping quotes were tested against fake answers, not against the live courier service.

## 2026-12-30 — T-222: changing an open order, and the postponed findings of T-221 (branch `task/after-96`, merged with #97, not deployed)

**Changed.** Scope is under T-222 in `docs/TASKS.md`; decisions D-117 and D-118; migrations `0070` and `0071`.
- Orders: "Ubah pesanan" ends an open order and places its replacement in one transaction.
- Billing: month and sum on the faktur register, the same day rule on the Owner home, company name and address on the printed invoice, invoice CSV from the invoice's own amounts.
- Seller Admin: a notice when a person is moved to another store. The question before unsaved settings are left opened under the phone's menu, and choosing another theme dropped unsaved settings without asking; both repaired.
- Storefront: a store with five or more collections made the page wider than a 320 px screen. Repaired.

**Looked at** what T-218 left open: 135 views of the three themes (five combinations of settings, home, collection and product, at 320, 768 and 1366 px) and 45 views of edge states (sold out, empty collection, search and cart, no products, closed for a while). Only the wide tabs were wrong. Without JavaScript a product still reaches the checkout.

**Independent review** (static, a separate agent): CHANGES REQUIRED, six findings, all repaired.
- A form left open undid a correction a colleague had saved since. It is refused now, and the form starts over.
- A replaced order was still counted in the sum of a period, in "Pembatalan & retur" and in the usual COD amount.
- After two quick changes the mail named an order the buyer had never heard of, and a changed e-mail address left the old one without a word.
- An unpaid gateway order opened as COD in the form.
- The form did not mention a used flash sale.
- The repairs were not reviewed again. Four of the new rules were broken on purpose: four named tests failed; restored, 17 of 17. The COD amount and the gateway default have no test of their own.

**Checks.**
- Database, whole suite on the final code: 3158 of 3158 in 200 files.
- Both migrations ran on a populated copy.
- Lint, type checks, production build, code map, system map, contrast, operations and migration checks pass.
- Browser, whole suite on the final build, three parts side by side: desktop 310 passed, 4 skipped; 320 px 305 passed, 1 failed, 8 skipped; host mode, gateway and 480 px 106 of 106. The failure, in `orders-contact-bulk.spec.ts`: the search did not open after Ctrl K. The unchanged file then passed twice, 10 of 10. The likely cause is that the key came before the page had its scripts, on a busy machine; the test now presses again until the search opens, and passes at both widths.
- The new screens were read at 320 px and at desktop.
- Not checked: `pnpm verify:docker` locally (the `image` job of CI covers the image), a real phone, the invoice CSV in Excel on Windows with Indonesian settings, "Ubah pesanan" without JavaScript, and changing a bank-transfer order in the browser (the database tests cover it).
- CI on pull request #97, commit `3dc02aaa`: all eight checks passed.
- After the merge, tests only, no change to the application: a transfer order is changed in the browser and the buyer's first confirmation shows no account to pay to any more; an order of the paused gateway opens as a transfer; an order is changed without JavaScript; the usual COD amount leaves replaced orders out (broken on purpose: that test failed; restored, 18 of 18). The two browser tests passed three times at each width, 12 of 12. In the run before, one had failed at 320 px: the order was made, but its confirmation showed after the 5 seconds the test waits, while database tests ran beside it.

## 2026-12-31 — Server and Cloudflare prepared for the first deploy

- Changed live, with the owner's approval: mail token in Coolify (its build-time flag off, value unchanged); Origin CA certificates and the proxy file on the server; both zones Full (strict), always HTTPS, TLS 1.2 minimum. No DNS record, no deploy. Undo: remove `/data/coolify/proxy/dynamic/bukalaris.yaml`, set the zones back to Full.
- Seen after it: the right certificate for three of our hosts, 503 because no web service runs yet; the other services on the server answered as before.
- Found: no Bukalaris container runs there, against what `STATUS.md` said; an empty development database is left from 2026-12-24.
- Not checked: a real mail, Workers Paid, the firewall rules themselves.
- `main` was red after #97, though its files are the ones that were green on the pull request. Two tests depended on the clock: the digital-access limit was counted across a ten-minute boundary (it ran at 17:20:00), and the worker cancelled an order that `t113` had expired on purpose. The first now reads on into the next window; the second locks the order meanwhile (proved with a pause of 65 seconds, longer than the sweep's minute). No change to the application.
- Cloudflare, both zones: email obfuscation off (it adds a script and rewrites the HTML that React compares), browser cache follows the application's own headers. `bukalaris.id` sends no mail and now says so (SPF `-all`, DMARC reject).
- Staging: `docker-compose.staging.yml` and `scripts/staging.sh`, tried on a workstation first: four demo stores, all services healthy.

## 2026-12-31 — First public deploy

- Order: staging on the server from `e72c2ddf` (sign-in, orders, store and checkout in a browser, no page error), a dump of the production database that opens, the deploy of `0bd70434` through Coolify, checks from inside the server, then DNS.
- Database: 50 to 72 migrations. Web, worker and cleanup run without a restart; the worker finished its first jobs. Coolify removed the empty development database container of 2026-12-24; its volume is still there.
- From outside: `scripts/bukalaris-probe.sh --mode host` 30 of 30; `bukalaris.id` and both `www` names redirect to `https://bukalaris.com`; an unknown store, `/seller`, `/admin` and `/dev/outbox` on the apex answer 404; the server's own address does not answer; the access log of the proxy is off.
- In the first seconds of a deploy the proxy answers 503, until the health check of the new web container passes.
- Coolify 4.7.13 starts a deploy with `POST /api/v1/deploy`; `GET` answers 405.
- Not done: operators, a real mail, sellers' own domains, HSTS, offsite backup.
- Staging at `https://stag-on.bukalaris.com`: 401 without the password; with it a seller signs in and a buyer reaches the end of an order, no page error and no request to a localhost address.
- `cname.bukalaris.id` is the active fallback origin of Cloudflare for SaaS. Sellers' own domains still need the worker's token, the second proxy rule and the setting `CUSTOM_DOMAIN_PROVIDER`.
- First operator created with `bootstrap-console.ts --create`; the password mail left through Cloudflare Email Sending at the first attempt (status `accepted`). Arrival in the inbox is not confirmed yet.
- Offsite backup prepared: bucket `bukalaris-backup` (private, lock 14 days, deletion after 30 days), script and timer on the server, timer off until the token is there. No copy has been made yet.

## 2026-12-31 — T-223 to T-226: logo, custom theme slots, one set of measures, storefront review (merged with #99, not deployed)

- After the first deploy: the offsite backup runs every hour and one copy was restored; the first operator signed in with the mailed link.
- Logo (D-119): drawn paths, BL icon, slogan in the footer and on the share picture.
- Custom themes (D-120): migration `0072` adds `store.custom_template`. `packages/db/test/t224-custom-theme.test.ts` 4 passed; with the service rule off one test failed, with `=` in place of `is not distinct from` in the check another failed. The migration ran on a copy of the staging database with six stores: no theme changed, and the app role may not write the column. In a browser the console gave Custom A to one store, the seller used it, another store neither saw nor opened it, and taking it back returned the shop to Etalase.
- Consoles (T-225): titles and panel edges measured equal at 1366 px, no sideways scroll at 390 px. The theme page draws each theme with the store's own product photos; a voucher with a limit shows how much is used; the explanation of ad events is folded.
- Storefront (T-226, U1), by AGY and reviewed here: at 768 px the content was measured without its gutter, so every tablet layout stayed off; the cart says what was added and what was saved; a search without a result offers collections and new products; phones get buttons for the product photos; a landing page shows the store's logo and keeps "Pesan" in view. Refused: an icon disc and a filler sentence in the empty cart.
- Found by a browser test: an inline style is refused by the security policy, so the voucher bar and the photo corners are SVG attributes and classes now.
- Next `16.5.2`: `next dev` rewrites `apps/web/AGENTS.md`; the change is not part of this work.

## 2026-12-31 — #99 merged; T-226 stages U2 to U4, T-227 and T-228 (branch `task/ux-alamat`, not deployed)

- #99 merged as `fdd2666f` after all eight CI checks passed, then installed on the server's staging: store, sign-in redirect, `/api/ready` and `/api/health` answer there, the public name still asks for its password. Its demo data is the one of the first install.
- T-226, by AGY and reviewed here before it went in: U2 (catalogue, theme, pages), U3 (home, orders, customers), U4 (money, promotions, settings). Findings, repairs and what was refused are in the log of `docs/design/UX-PROGRAM.md`.
- Six demo stores with their own products, theme, texts, reviews, billing state and two or three hundred days of orders where the store is old; ad destinations are off after the seed, so no storefront loads an ad script.
- Every main flow driven in a browser (`docs/reviews/2026-12-31-system-flow-review.md`): six defects repaired, among them a cart above the stock that still led to checkout and a double click that confirmed an order twice.
- T-227 (D-121): Indonesian addresses with one 308 from the English ones; a product address made from its name; breadcrumb data and `id_ID`.
- T-228 (D-122): a page of a store stands at its root; a blog with one category for each article and a cover. Migration `0073` adds `kind`, `cover_media_id`, `category` and `first_published_at` to `page`; on a copy of the local staging data (six stores, 12 live pages) it filled the first day of every page and left all checks valid.
- T-230: the home page of bukalaris.com is a thing to play with, built by AGY in two rounds after a study of geraiexpress.com. The first round was sent back: the shop was a table, one photo stood for three products, and a "Gratis ongkir" promo stood beside a paid shipping line. In review the arrow on phones, the first price column and stiff sentences were corrected.
- #100 merged as `81154b38` with all eight CI checks green (315 + 2 tests of the 320 px project ran locally as well). Installed on `stag-on.bukalaris.com` with fresh demo data; all eight demo logins and the new addresses answer behind the gate. Production is unchanged.
- Easy logins for staging (`packages/db/src/demo/demo-login.ts`, docs/DEMO.md), made at once on the server's staging and the local one.
- U6 (buyer pages, sign-in, Affiliate Portal) by AGY, reviewed.
- U5 (Owner console) by AGY, reviewed; a note that promised regular backup checks was taken out, because nothing proves them.
- T-229 (D-123): every mail in one frame with everyday words; `/dev/outbox/<id>` shows a mail as it is sent. Tests that quoted the old words now quote the new ones; those about amounts still name the exact amount.
- Two browser runs at the same time shared one file of TOTP secrets, so an operator sign-in of one failed; the file is named by port now.
- The addresses of old records (this log, `docs/tracks/`, `docs/archive/`) are left as they were written.

## 2026-12-31 — Round 3: the buyer's own cancellation and the decisions taken on instruction (T-231, T-233, T-234, not merged)

- T-231 (D-124, D-125): a buyer ends an unconfirmed order on the order-status page and the voucher use comes back in the same transaction. Migration `0074` adds `discount_redemption.released_at`, two guards and one trigger. On a populated copy of the local staging data (626 orders, 81 redemptions) the counts stayed the same and no constraint was left unvalidated.
- Found while testing: cancelling and ordering with the same voucher at once could deadlock, because checkout takes the voucher before the stock. The cancellation takes them in the same order now.
- Broken once on purpose, each time a named test failed: the voucher lock first, the corrected phone, the waiting proof, a confirmed order, a release for any cancelled order, a second release, a counter lowered by the app, the mail rule for 429, `promotions.stop` while read-only, and the hour of emergency access.
- T-233: a mail the provider refused for its quota is tried again after an hour, for two days, while it may still be sent. T-234: the message to a buyer after a failed delivery offers a new one.
- D-127 to D-131 were taken by the engineering side on the owner's instruction; each says how to reverse it. T-4, T-19 and T-46 end with them.
- Production was only read: `docs/reviews/2026-12-31-production-go-no-go.md`.
- Database suites on 2026-12-31: t46, t50-access, channels, t231 (57); t63-accounts, owner-console, t187 (55); rls, rls-contract, t88 (85), all passed.
- First independent review of the cancellation and voucher diff (`ai-ask review claude`, 2026-12-31): changes required. Repaired: a paid order, a waiting proof and an online bill are checked in every open status; the limit counts per store; the race test leaves uses free; tests for a paid order, a booked parcel and an order in process. Kept: after a corrected phone only the store's total comes back (D-124, accepted by the owner).
- Second review, of the repairs only: changes required again. A trigger of the caller's own could still lower the buyers' counter once a corrected phone had left one use over, and two at once could lower it further. Now the release runs as the owner of the tables and a guard on both counters refuses everybody else, so neither the depth of a trigger nor a race matters. Without that guard a named test failed. **This last repair was not reviewed by anyone else.**
- The second review also named an order on hold that has a proof or an online bill. It cannot exist: the database refuses `awaiting_payment` to `on_hold` (`order_status_guard`). The check stands in the service anyway. Voucher use after an expiry and after a replacement is held by `t88-unpaid-expiry.test.ts` and `t222-replace-order.test.ts`.
- T-232, bug sweep by a separate agent, reviewed here: about 1,200 pages as visitor, owner, staff, admin and affiliate, and 7,400 requests with odd addresses against a production build. Eight defects repaired, six small ones listed as T-235. Another store's ids answered 404 on every kind tried. Each of the seven browser tests failed without its repair.

## 2027-01-01 — #101 and #102 merged, staging, and stage U7

- #101 (`f6125599`) and #102 (`4f104310`) merged with all eight checks green. The last repair of #102, the guard that lets only the owner of the tables lower a voucher counter, had no independent review; the owner accepted that.
- U7 by AGY, reviewed here: 14 files, wording and layout only. Its reports: public site, storefront and checkout, Seller Admin, Owner console, Affiliate Portal.
- `4f104310` installed on `stag-on.bukalaris.com` with its data kept: 75 migrations. Tried there at 390 px: a COD order with a voucher, the same voucher refused for the same buyer, the order cancelled, the way back to the store, the voucher accepted again on a bank-transfer order, and that one cancelled too. All eight demo logins answer. Production is unchanged.

## 2027-01-01 — #103 merged, courier and payment in checkout (T-237)

- #103 (stage U7, `cad0ea91`) merged with all eight checks green.
- T-237: the earlier note that checkout opens with COD and a courier without it was wrong. Opened on staging without touching a choice, it shows JNE with COD; the trial script had clicked SiCepat itself, because it looked for a radio with "COD" in its name. The real gap: a buyer who chose SiCepat kept COD and was refused. Now the other choice follows the last one, with the reason. The new browser test failed on the old build at that point and passes on the new one.
- #104 (`cacf7ea7`) merged with all eight checks green and installed on `stag-on.bukalaris.com`, data kept, 75 migrations. All demo logins answer and checkout opens with JNE and COD. The trial then stopped: with three of a product whose flash sale had one left, the payment did not follow the courier. The rule depended on the totals, which do not exist for a refused cart. Repaired in the next pull request; the test has that case and failed on #104 at that line.
- #105 (`59529a4c`) merged with all eight checks green and installed on staging; the trial there passed, buyer flow and all demo logins (recorded on #105). Round 3 is closed.

## 2027-01-01 — Round 4: COD stays chosen (D-132)

- The owner decided that COD must not change by itself. Couriers without COD are locked while it is chosen, with a line that says how to unlock them. The rewritten T-237 test failed on the build of `main` at the lock and passes now, also with JavaScript off and with a refused cart.

## 2027-01-01 — A cancelled order gives its flash sale quota back (T-238, D-133, #108)

- Migration `t238_flash_quota` adds `flash_sale_redemption.released_at`, a column grant for the app and the worker's login, the trigger `promotion_flash_release`, and one branch in each of the two promotion guards. The guard that lets only the owner of the tables lower a voucher counter holds `sold_count` too.
- `releaseFlash` runs in both status writers, before the stock. It takes the shared promotion lock and the flash sale rows by variant, as checkout does. The buyer's cancellation takes them before the voucher.
- On a copy of the local staging data (626 orders, 81 voucher and 6 flash sale redemptions, 27 flash sale items, 7 pieces sold) every count stayed the same, no constraint was left unvalidated and nothing was released. In a transaction that was rolled back, the worker's login released the one cancelled order there: 3 became 1. The same statement for the five completed orders was refused.
- Tests: `t238-flash-quota` (10) and one in `t88-unpaid-expiry`. Vitest runs: t46, t88, t222, t231, t238 (102); t191, t113, rls (96); rls-contract, the three owner-console files, fulfillment (88); demo, t37-ledger, t180, t181, t187, t89, t193, order-queues (99). All passed. No browser test and no build was run.
- The promotion form said that voucher quota never comes back, which was wrong since D-124. Both sentences are corrected.
- Broken once on purpose; each time the named test failed and the file was restored byte for byte:

| Broken | Test that failed |
|---|---|
| No release in `applyTransition` | t238 "the buyer cancels", "the seller rejects or cancels", "an unpaid bank transfer expires" and six more; t88 "an expired order gives its flash sale quota back" |
| No release in `applyProviderTransition` | t238 "the courier cancels and that ends the order" |
| `released_at IS NULL` out of the guard | t238 "the app cannot lower sold_count, …, release twice" |
| Lower by 1 | t238 "the buyer cancels: all 3 pieces come back once" and five more |
| Release on a return too (service and guard) | t238 "…; a return keeps it" |
| Replaced condition out of the service, then out of the guard | t238 "a replaced order keeps its quota" (both) |
| Release branch below the price check | t238 "a normal price that fell to or below the flash price" |
| Window check, then active check, out of the taking | t238 "an ended or disabled sale only counts down" (both) |
| No guard on lowering, then no status check | t238 "the app cannot lower sold_count, release a live order" (both) |
| No grant for the worker's login | t238 "an unpaid bank transfer expires"; t88 "an expired order gives its flash sale quota back" |
| Stock before flash sale rows; voucher before them; rows by descending variant; no promotion lock | t238 "cancelling, ordering and saving the sale at once never deadlocks" (each time a deadlock, `40P01`) |

- First independent review of this change (`ai-ask review claude`, one pass over the diff, 2027-01-01): changes required; it found no fault in the locks, the store boundary or the cancellation paths. Repaired: the trigger itself holds "once" (`WHEN` old empty, new set); every refusal is proved for the worker's login too; a failed delivery and a released booking are tested; another store cannot take a row that is free to take; the voucher count is checked beside the flash pieces. Kept and written down in the migration: a counter below the row's quantity stays as it is.
- Broken once more on purpose, each time the named test failed: no `WHEN` ("the release counts once by itself"), the counter guard for the app only ("the worker login cannot lower"), a release under a released booking ("a failed delivery and a courier booking"), no voucher release ("cancelling, ordering and saving the sale at once").
- Production build of the web app, then `t46` and `t231-buyer-cancel` in the browser: 4 passed at desktop width, 4 passed at 320 px.
- #106 (D-132, `887052a1`) merged with all eight checks green; this branch stands on it.
- #108 (`ac74f8a4`) merged with all eight checks green and installed on staging, data kept, 76 migrations. Tried there with the last piece of a sale of ten: ordered, 10 of 10 sold and the normal price shown; cancelled by the buyer, 9 of 10 and the flash price back.

## 2027-01-01 — No store is registered with the courier aggregator by itself (T-239, #107)

- Migration `0076_t239_no_auto_partner`: a new store gets no waiting Partner row, the rows that still wait are closed, the waiting ticks of the two retired schedules are deleted. The schedules that registered every store and compared the list are gone from the worker.
- Independent review (`ai-ask review claude`, one pass over the diff, 2027-01-01): changes required. Repaired:
  - a store that is created while the migration runs is waited for (`LOCK TABLE … IN SHARE MODE`), so its row is closed too;
  - a row whose registration is being answered at that moment is left alone;
  - a tick that a worker of the version before still writes ends without an effect instead of failing;
  - the test runs the migration file itself, as the role that migrates, and a store without a Partner row is tested; two assertions that had become weaker are back.
- One finding did not hold: that row security would hide the rows from the migrating role. That role bypasses row security, and the test runs as that role.
- Broken once on purpose, each time a test of `t239-no-auto-partner` failed: no lock, no exception for a running registration, provider id ignored, every job of the family deleted, finished ticks deleted, no handler for late ticks.
- Tests on the branch with T-238 under it: t239, t238, t104, t48, t63, jobs, scheduler, rls: 281 passed.
- Both migrations on a copy of the local staging data (6 stores, 626 orders): every shipping account kept its status. That copy held no waiting row, so the closing itself is proven by the test, not by the copy.
- Second independent pass on #107 (owner's word, same route, 2027-01-01): changes required, mostly in the tests. Repaired: the waiting ticks are deleted before the table lock, so the lock is held for the store rows only; late ticks run through the worker itself, with a connected account beside them; an expired lease, a stored key without a provider id and the store's own account are in the migration test; both directions of a store created during the migration are tested on the real lock instead of a fixed wait. Broken once on purpose, each time a named test failed: no lock, expired lease, retry time, key, kind, late tick registered for a store. These repairs were not reviewed again.
- #107 (`40868c69`) merged with all eight checks green and installed on staging, data kept, 77 migrations: 8 waiting Partner rows closed, 8 platform and 6 seller accounts still active, 537 orders. The buyer trial on a phone width passed: cash on delivery, voucher, cancelling, bank transfer.

## 2027-01-01 — The old Partner code and its detail leave the public repository (T-240, D-134)

- Removed: the Partner client, the registration and recovery of accounts, their console menu and their tests. The documents keep the decisions and lose the detail (ADR-0018). Tables, applied migrations and orders on an old account stay. The history is not rewritten.
- `scripts/check-partner-exposure.mjs` runs in `pnpm map:check` and stops the detail from coming back; it failed on a planted word before it was trusted.
- A late job of the three retired kinds ends without an effect, so a worker of the version before cannot leave a failing one.
- On the `main` that holds #107: t239, t48, t104, t238, jobs, scheduler and rls: 199 passed; typecheck, lint, map, migrations and codemap checks passed.
- #109 (`66d65ad7`) merged with all eight checks green and installed on staging, data kept, 77 migrations, no change in the shipping accounts. The buyer trial on a phone width and the probe of eight store addresses passed.

## 2027-01-01 — A store asks for its Mengantar account, part 1: database, services, worker (T-241, ADR-0018)

- Migration `0077_t241_mengantar_request`, `shipping/account-request.ts`, `shipping/mengantar/account-port.ts` (a neutral port and an in-memory fake that refuses to run in production), JOB-48, and one new rule in the paste path. No screen, no route, no switch screen, no real adapter, no provider call.
- What a request sends is fixed by the row: the database makes the external id, and name, e-mail and phone live in the append-only consent. The state is `unknown` before a call leaves, so a crash after it is not read as "not sent".
- `provider_account_guard` binds a requested key to its request for every login, the superuser included. It also stops the worker login from connecting a key it calls a pasted one; the re-seal of existing keys goes on as before.
- Broken once on purpose, each time a named test of `t241-mengantar-request.test.ts` failed, and each file restored byte for byte (SHA-256 compared):
  - `partner_request_needs_owner_step_up`: the service not consuming the proof (the database then refused every request, so nearly all tests failed); the subject of a pasted key accepted; the database not asking for a consumed proof; the database not comparing the verified e-mail.
  - `only the owner's verified e-mail is used`: an unverified address accepted.
  - `double_submit_creates_one_registration`: no look at the open request; no lease; `unknown` not written first.
  - `partner_key_is_bound_to_the_requesting_store`: the found account not compared; an account of another store not checked.
  - `worker_cannot_seal_without_consent`: no request asked for; the request of another store; of another environment; a key labelled as pasted; a pasted key replaced.
  - `the re-seal keeps the requested key`: a removed key sealed again by the old request.
  - `consent is append-only`: a new external id on a row. `unknown_registration_reuses_identity`: no lookup after `unknown`.
  - `late_result_cannot_replace_pasted_key` and the two paste tests: the paste not closing the request. `an answer of an older round is dropped`: the generation, then the account revision, not compared.
  - `partner_calls_stay_closed` and `the entry gate alone`: the switch, the stop, the gate, a suspended store, the fake beside a real connection, the fake in production.
  - `a refusal of Bukalaris itself`: the stop not written; the attempt counted. `a wait the provider asks for`: the wait ignored. `cancel works only before the first call`, `an owner who is no longer the owner`, `partner_key_stays_sealed` (the provider's text logged), `the seller login reads neutral columns only` (the account id granted; staff shown the request).
  - The first version of the "pasted key replaced" test passed with the rule removed, because another rule refused first. It now brings a valid request, and fails without the rule.
- The migration on a copy of the staging database (73 migrations, 6 stores, 626 orders, 16 shipping accounts): 77 migrations afterwards, every table with the same number of rows, two new empty tables, every account `own_key`, a planted waiting `shipping.account.provision` job gone. The copy was dropped.
- Changed after reading it once more: the first build refused a pasted key while the outcome of a request was `unknown`. That went against ADR-0018 decision 2 (pasting never depends on this feature), and a job that had used its attempts would have locked the store out. A pasted key now closes a request in any state, the late answer is dropped, and the audit keeps the state the request left.
- Independent review of part 1 (`ai-ask review claude`, one pass over a diff without the fake, the schema and the test bodies, 2027-01-01): changes required. Repaired, each with a test that failed when the rule was taken out:
  - the worker login could overwrite, move or remove a stored key: it can only re-seal it now. The database cannot see that the text inside is the same;
  - one step-up could stand behind two requests of one transaction;
  - the seller login could close a request without a pasted key, which made room for a second account;
  - an owner who left after a lost answer could still get an account: none is opened now, one that exists waits for a person, and the owner is checked again when the key is written;
  - the version before could not replace a requested key by a pasted one;
  - an unexpected error reached the job with its text; an account id that cannot be stored was used; a request that waits for a person blocked the other environment; an old answer could stop every store again.
- Not changed: the check on `store_shipping_account` is added without `NOT VALID`, because the table has a few rows per store and the migration is one transaction. An active own account always has a key and an inactive one never (`shipping_account_seller_chk`), so the two ways to ask do not differ. A key that stays when only the environment changes keeps its origin.
- An owner who changes the login e-mail while a request runs has to ask again: the consent named the old address.
- Second independent pass on part 1 (owner's word, same route, three packets that together hold every code and test file, 2027-01-01): changes required in each. Repaired, each with a test that failed when the rule was taken out (16 rules):
  - the worker login could take the proof, the ring key id or the fingerprint off a stored key;
  - the database let a request skip `unknown`, lower its attempts to look cancellable, or leave `restricted` for a state that makes room for a second account;
  - two stores told the same account at the same moment ended in an error and a held lease; an account found after the owner left was not kept on record;
  - an owner or a store that changed during the calls ended in an error instead of a clear state;
  - tests were missing for a changed or unverified e-mail, the database rules from every login, two workers at the same moment, an account the lookup does not show, requests under way while a switch is off, and personal data in logs; some passed for another reason than they said.
- Not changed: an account row cannot change its kind (`shipping_account_guard`), a store's own account is active exactly when it holds a key, step-up proofs are never deleted, the test setup undoes changed settings after each test, and the fake never meets a production connection because there is none that is fake. Known limit: the seller login can close a request with any step-up of the key page, also the one that removes a key; only the service ties it to a pasted key.
- Third pass, limited to the repairs of the database guard and the service with their tests (owner's word, same route, one packet, 2027-01-01): changes required. Repaired, each with a test that failed when the rule was taken out (9 rules):
  - a requested key was checked at the provider before the store and its owner were asked again; they are asked before the key is used and once more where it is stored;
  - a request could hold an account and still say `unknown` or `queued`; the service never wrote that, the database refuses it now;
  - for an owner who had left, an account that another store has from before was written down as `owner_changed` and kept on this store; it is `account_conflict` and not kept;
  - three tests were weak: the missing insert right of the worker login (asked of the grants now), a paste by the version before after a removal, and the two stores with one account (both writes now wait for the same lock, so the index has to decide).
- One finding did not hold: that the worker login could remove a key by leaving its hint. `shipping_account_seller_chk` and `shipping_account_sealed_chk` refuse that row; two tests show it now.
- The first try to break the insert right proved nothing: the test setup builds the database again from the migrations, so a right granted by hand was gone. Broken in the migration itself, the test failed.
- t241, t48, t104, t105, t133, t134, t239, jobs, scheduler, rls and isolation: 283 passed. The repairs of the third pass were not reviewed again. The owner decided to merge without a fourth pass; a full review is repeated before a live partner transport is installed.
- The final `0077` on a fresh copy of the staging data (73 migrations, 626 orders, 16 shipping accounts): 78 migrations afterwards, orders and accounts unchanged, every account `own_key`, no constraint left unvalidated. The copy was dropped.
- Full database suite on this branch: 207 files, 3,249 tests passed.
- The first CI run of #110 failed in `t48` at 320 px: for a moment the page held the success message and the loading skeleton, both with the role `status`, and the test asks for one. Not caused by this task. Eleven browser specs asked the same way; they leave the skeleton out now and check the same text. Those specs passed again (20 passed, 2 skipped by their own condition).

## 2027-01-01 — #110 on staging, and a sign-in link for staging

- #110 (`d2a0d302`) merged with all eight checks green and installed on staging: 78 migrations, 541 orders and all 22 shipping accounts unchanged, no request, switch off. The buyer trial at 390 px passed.
- Owner request: open staging on a phone without typing the password. `scripts/staging.sh link` prints a secret link; opened once, it gives that browser a signed cookie for 30 days (`scripts/staging-gateway.mjs`). Everyone else still gets 401, the password still works, and another key ends every browser. No application code and nothing of production changed.
- Test `scripts/staging-gateway.test.mjs` (7, part of `pnpm ops:check`). Broken once on purpose, each time it failed: no signature check, no expiry, any key accepted, the empty key not switching it off, the cookie passed to the app, no `HttpOnly`, the address logged.
- No independent review was run.

## 2027-01-01 — T-241 part 2: the seller screen, connecting again and the switch

- Migration `0078`, the request on `/seller/payments`, `reconnectMengantarAccount`, the switch for opening accounts in `/admin/shipping`, and a mail when a request ends without an account (D-135). Against the fake only: no call left this machine.
- `t241-mengantar-request.test.ts`: 54 passed. 18 rules taken out one at a time, and each time a test failed: a reconnect without its step-up, with a step-up of another subject, with a key still stored, with the generation not raised, by another owner, after the login e-mail changed, or while the switch is off; a pasted key given up; a second account for one address; the terms not ticked; the words of the consent changed without a new version; the switch turned on without the approval, or over a change of another operator; the waiting requests not taken up; the fake in production by its flag alone; the owner not told; the e-mail shown to another owner; a second job by "Cek lagi".
- Independent review of part 2 (`ai-ask review claude`, one pass over the migration, the services and the server actions, 2027-01-01): changes required. Repaired; the first three have a test that failed when the rule was taken out (8 rules), the last is checked by the browser test only:
  - a job that was about to stop counted as work, so a request could be left without one after the switch went on or after connecting again; only a waiting job counts now, and the wake-up and the claim take the same row lock;
  - a request that was closed after its account was opened (a key pasted meanwhile, or a change of owner) was forgotten, and the same address could get a second account; it is connected again now, and the database refuses a second request;
  - the database did not see a key that was being pasted at the same moment;
  - connecting again without a stored key left one unused step-up behind.
  Also: resuming while the switch is closed starts nothing, the operator action refuses an unknown choice, and the removal of a key asks for the capability itself.
- Not changed: a form that is refused after its code was right has used that code and leaves its step-up until it expires, as on every other form of this page. It belongs to the same session, and every new form makes its own.
- Answered from the code outside the packet: the fake runs in production only with its flag and on loopback addresses (`fakeCheckAllowed`), and only an owner holds `integrations.manage`.
- Browser: `t241-mengantar-account.spec.ts` at desktop and 320 px, 6 passed; t48, t105, shipping, t113, t116 at 320 px and t104, passed. The first run found a copy button of 24 px on a phone and a folding arrow that stood above a long title; both repaired (`disclosure.tsx` is shared).
- Full database suite: 3,261 tests, 2 failed in `t48-copy-guard`: six new sentences outside the account screen named the courier provider. They say "akun kurir" now, as the others do; the guard is unchanged and passes.
- The first CI run of #112 failed in `t241-mengantar-account` at 320 px, and it was right: the screen read the account before the request. A round that ended between the two reads showed "Belum terhubung" and the page stopped asking, although the store was connected. The request is read first now, in the service and on the page. The new database test holds the request table while the round ends, and failed with the old order; the order on the page itself has no test of its own.

## 2027-01-01 — #112 merged, and staging without a password

- #112 (`12d1ccfa`) merged with all eight checks green; the owner agreed to merge without a second review.
- Owner request: no user name and password on staging. `scripts/staging-gateway.mjs` lets everybody in. The Owner console and the local mailbox answer 403 without the secret link of #111, because the demo passwords stand in this public repository and the operators on staging have no second factor yet.
- `scripts/staging-gateway.test.mjs`: 8 passed. Broken on purpose, each time it failed: no private part at all, an unreadable path let through, dots and doubled slashes not undone, escapes undone only once.
- Known limit: the two parts are closed by their address. The rest is demo data that any visitor can read and change.
- No independent review was run.

## 2027-01-01 — T-242: a complete demo for staging

- Owner request: staging with demo data only, complete (sales, users, transactions, ratings), so that the live site stays clean.
- The live database was counted in a read-only transaction: 0 stores, 0 orders, 0 products, 0 reviews, 1 user who is the operator. Nothing had to be removed.
- The demo seed writes 217 reviews instead of 37 (words per trade in `demo/reviews.ts`, each once per store), 134 proofs of transfer (8 waiting, 3 refused, 123 accepted), two downloads with 9 opened links, 6 staff invitations and 3 reported console problems. Proofs, confirmations and links carry the date of their order; `--reset` removes the private files too.
- Full run on an empty database with the three real roles: 6 stores, 547 orders, 100 seconds, no store outside `demo-*`, no row guard left off. The order mails failed in that run because the link secret was not set there.
- `demo.test.ts` 5 passed, `w2-owner-console.test.ts` 16 passed (the figures with and without `DEMO_IN_FIGURES`).
- The database test files that touch the changed figures, the demo, proofs, downloads and reported problems: 45 files, 746 tests passed.
- No independent review was run (R2).
- Found on staging after the reset: half of the opened product pages showed "Terjadi gangguan" in the browser while the server answered 200 (54 of 108 loads; always the same products). Cause: `scripts/staging-gateway.mjs` replaced `http://localhost:3630` inside a long text row of React (the product JSON-LD, over 1,024 bytes once a product has reviews with words) and left the stated byte length as it was, so the browser lost the next row. Only staging has this gateway; the live site does not. The gateway now reads the rows and counts the length again; the new test in `staging-gateway.test.mjs` fails with the old behaviour (9 passed). `staging.sh up` now also recreates the gateway: its script is a mounted file, and compose left the old one running after an update.

## 2027-01-01 — T-216 and T-235: sticky store header and small findings

- The store header gets lower with a smaller logo once it sticks (owner's phone test; the list is closed, later findings get their own PR).
- `/admin/stores/new` says "Alamat link"; the page of an invalid order link has a way on and no icon disc; the review form keeps what was typed when refused; a name of 188 characters without a space no longer widens the product page (was 2,272 px too wide at 320), the menu editor or a landing page.
- The stale "dan kodenya" of the affiliate page was already gone on `main`.
- Checked: the new and touched browser specs on desktop and 320 px; screenshots at 320, 390 and 1366. No independent review was run.

## 2027-01-02 — T-243: public site polish (built by AGY, reviewed here)

- Seven public pages: calmer hero, animated order and money diagrams, two-tone inline SVG icons with hover, focus and tap states, character sheets for the cast and six new illustrations. No new dependency, no style attribute, motion off under reduced motion.
- Review: copy checked for new claims; "Uang langsung cair" and "Tanpa biaya tersembunyi" were replaced. `public-site.spec.ts` passed on desktop and 320 px; full-page captures at 390 and 1366 looked at. The builder reports typecheck, lint, contrast, map and codemap checks passed. No independent review was run.
## 2027-01-02 — Step-up limiter: refused attempts no longer use the store budget

- Found by CI: `review-wave3` (T-37, 30 parallel wrong codes) gave 4 accepted attempts instead of 5. The user and store counters were incremented
  together, so attempts the user limit refused still used the store budget and could push one of the first five past 20.
- Fail-closed only: never more than the limit got through. The store counter now counts only attempts that pass the user limit; limits unchanged.
- Check: `review-wave3` 5/5; with the old limiter the new assertion fails (store counter 30, expected 5).
## 2027-01-02 — U8: four buyer findings of the staging audit

- Quantity field and the 404 "Salin" button reach 44 px on a phone; the landing video cover states its size; the second product photo and the thumbnails load at once (only the first keeps high priority).
- The stuck header on staging at 390 px after #115: 109 to 97 px with the search field, 61 to 49 px without. Left so: the search field stays and targets stay 44 px.
- Skipped by the brief: review order, decoration. `u8-phone-targets.spec.ts` passed at 320 px; typecheck and lint passed. No independent review was run.

## 2027-01-02 — T-243: public pages reworked to the owner's reference

- The owner rejected the first polish and named geraiexpress.com as the level. A read-only comparison set the changes (dark hero, sticky header, white bands, one WhatsApp link, shorter pages); AGY built them, its screenshot script hung, and the checks were finished here.
- Repaired in review: a second "Masuk" link in the hero (two tests failed on it), and a placeholder, prices and a promo label cut off at 390 px.
- Checked: typecheck, lint, codemap, colour contrast, partner exposure; `public-site`, `ui-public`, `t125`, `t228` and `host-mode-two-root` at 320 px and desktop (before the three text repairs; `public-site` and `ui-public` again after them); screenshots at 390 and 1366 px. No independent review was run.
- Measured: no sideways scroll at 390 and 1366; the hero ends at 645 px (390x844) and 864 px (1366x900); `/fitur` is 4,395 px at 390 (was 5,760; aim 4,200, not reached).

## 2027-01-02 — Staging demo data on another computer

- `scripts/staging-data.sh`: `export` takes the staging database and uploaded files into one bundle over SSH (reads only); `load` restores it into a new local database and refuses an existing one.
- Checked: exported from staging (20 MB) and loaded into a scratch database on the RAM test server: 6 stores, 78 products, 547 orders, 751 files; the app role without a store context saw 0 products; a second load was refused. Not checked: the compose database itself and the app running on a loaded copy.

