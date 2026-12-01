# T-110 — Affiliate screens: seller, affiliate portal and Owner console queue

## Execution frame

- Date: 2026-12-01.
- Worktree: `/Users/feriromansyah/Projects/bukalaris-wt/t110`.
- Branch/base: `task/t110-affiliate-screens`, branched from `main` (`b9c9cb7`).
- Requirement: `### T-110` in `docs/TASKS.md` (PR-28; ADR-0015 decisions 1, 2 and 5–8; UX-19/20 re-scoped by T-101; D-31, D-32, D-38, D-39; affiliate surface session per T-70; `AGENTS.md` UI rules).
- Authority: local implementation, verification, commit, push, PR into `main` (standing owner instruction 2026-11-16); no deploy, no DNS, no live provider call, no real secret.
- Local DB: native Homebrew PostgreSQL 17.12 (`127.0.0.1:5442`, no Docker, no system service), private data directory outside the repo (`/Users/feriromansyah/Projects/bukalaris-wt/pg17-data`). No schema migration added by T-110 (all tables, guards and definer functions were shipped in migrations `0028` and `0029`).

## What was built

- **DB helpers and platform registrations (no migration):**
  - `packages/db/src/affiliate/settings.ts`: named limits `RL_AFF_SIGNUP` (`5/h` per IP, `3/day` per hashed email per doc 16), `RL_AFF_STEPUP` (`5` failed attempts / `300 s` per user), and `AFFILIATE_VERIFY_TTL_MS` (`24 h`).
  - `packages/db/src/platform/rate-limit.ts`: `refundHit(exec, key, rule)` so valid step-up codes do not count toward lockout.
  - `packages/db/src/affiliate/accounts.ts`: `listOwnCodes`, `affiliateContext` (platform pool; never exposes `contactPhone`), `startAffiliateSignup` (app pool; validates inputs, hashes both IP and email before `rate_limit`, checks IP budget before email budget, checks existing email without enumeration, invokes password hashing lazily, stores pending registration in `verification` only — never creating `user` or `account` before verification), `previewAffiliateVerification` (app pool; read-only GET check), and `completeAffiliateVerification` (splits writes across `bukalaris_app` for `verification`/`user`/`account` and `bukalaris_platform` for `registerAffiliate` + store-less `audit_log`, with `23505` handling and orphan cleanup compensation).
  - `packages/db/src/affiliate/terms.ts`: `sellerAffiliateTermsStatus`.
  - `packages/db/src/affiliate/seller.ts`: `sellerAffiliateFreezeStatus`.
  - `packages/db/src/affiliate/membership.ts`: `listOpenAffiliateStores` and `listStoreAffiliateOffers` (platform-pool read-only directory helpers excluding suspended or frozen programmes).
  - `packages/db/src/ops/affiliate-arrears.ts`: `listFrozenAffiliateProgrammes` (so cleared frozen stores remain reachable for unfreeze) and `affiliateArrearsPolicy`.
  - `packages/db/src/ops/console-routes.ts`: registered `/admin/affiliates/arrears` as `SA-55` (group `"Afiliasi"`, P1).
  - `packages/db/src/ops/capabilities-bootstrap.ts`: added `affiliate.arrears.read`, `affiliate.programme.freeze`, and `affiliate.policy.manage` to `LOCAL_SEED_OPERATOR_CAPABILITIES`.
  - `packages/db/src/ops/ops.ts`: mapped `admin.affiliates`, `seller.affiliates`, and `affiliate.{overview,links,profile,login,apply}` in `MODULE_MAP` and `ROUTE_PREFIXES`.
- **Shared web helpers:**
  - `apps/web/src/lib/context.ts`: `affiliateSession`, `requireAffiliate`, and platform-pool facades keeping `platformDb()` within the existing `rls.test.ts` allowlist.
  - `apps/web/src/lib/step-up.ts`: `verifyAffiliateStepUp` (TOTP verification on affiliate surface behind `RL_AFF_STEPUP` with `refundHit` on valid code, stamping `session_mfa`).
  - `apps/web/src/lib/affiliate.ts`: Indonesian status labels/tones, `SELLER_PAYS_DISCLOSURE`, percentage-to-bps parser, and WIB datetime helpers.
- **Seller Admin (`SC-30`):**
  - Navigation entry `"Afiliasi"` in `apps/web/src/app/(seller)/seller/layout.tsx`.
  - `/seller/affiliates` (`page.tsx`, `loading.tsx`, `actions.ts`): frozen-programme banner, seller-pays disclosure, versioned programme terms viewer + owner acceptance, programme on/off switch, default commission rate and auto-approve toggle, shared statement summary per affiliate (all 7 figures + oldest payable age), applicant/member list (C-A4 fields only: `displayName`, `channels`, `applicationNote`, status; never email, phone or bank details) with approve/reject/suspend/reactivate controls, and per-product override/exclusion management.
  - `/seller/affiliates/[affiliateId]` (`page.tsx`): shared statement summary (all 7 figures + oldest payable age), payee bank details (unmasked only to store owner while a `payable` commission exists, audited; masked elsewhere; copy button when revealed), record payment form with typed bank transaction data (D-32 C-A2: no file upload; usable while billing is read-only per D-39 B), manual correction form with explicit no-buyer-PII warning, payment history with reversal action on unconfirmed payments, and commission lines.
- **Affiliate Portal (`AF-01`, `AF-03`, `AF-06`, `AF-09`, `AF-11`):**
  - `/affiliate/apply` and `/affiliate/apply/verify/[token]` (`AF-11`): public one-time registration stating the seller pays, uniform response without enumeration, GET preview never mutating, POST single-use verification activating the affiliate account.
  - `/affiliate/login` (`AF-09`): sign-in + TOTP challenge on the dedicated affiliate surface (`__Host-bl_aff` / `bl_aff`).
  - `/affiliate` (`AF-01`): shared statement across stores (all 7 matching figures + oldest payable age, frozen/arrears badges, zero buyer data or order IDs), payment confirmation and dispute forms, membership list, and store application form carrying the current `"notice"` text & version with required seller-pays checkbox (excluding stores with active/pending memberships from the dropdown).
  - `/affiliate/links` (`AF-03`): create/revoke links per active store (resolving to store host via `storeLinks(slug).origin`) for store front or opted-in product offers, and create/revoke typed affiliate codes; creation forms hidden if account is not `active`.
  - `/affiliate/profile` (`AF-06`): account info, TOTP 2FA enrolment reusing `SecurityEnrol` (updated to `<a href={next}>` so MFA status refreshes cleanly on completion), and masked bank details form requiring fresh TOTP step-up (no affiliate tax identity per C-A5 / deferred T-121).
- **Owner Console (`SA-55`):**
  - `/admin/affiliates/arrears` (`page.tsx`, `loading.tsx`, `actions.ts`): behind `consoleGate` / `consoleActionOp`, arrears queue without personal data (`affiliate.arrears.read`), freeze & unfreeze actions with mandatory reason (`affiliate.programme.freeze`), active frozen programmes list, and `affiliate_arrears_days` setting (`affiliate.policy.manage`).
- **System map:**
  - `docs/04-SYSTEM-ARCHITECTURE.md`: moved `SC-30`, `AF-01`, `AF-03`, `AF-06`, `AF-09`, `AF-11` to Implemented and added `SA-55`.
- **Outside Allowed Paths (small, required):**
  - `packages/db/src/affiliate/{accounts,membership,seller,settings,terms}.ts`, `packages/db/src/ops/{affiliate-arrears,capabilities-bootstrap,console-routes,ops}.ts`, `packages/db/src/platform/rate-limit.ts`, `packages/db/src/index.ts` (read/signup/console helpers needed by the screens; no schema or migration change).
  - `apps/web/src/lib/{affiliate,context,step-up}.ts` and `apps/web/src/app/(identity)/account/security/security-enrol.tsx` (affiliate session/step-up facades and completion link refresh).
  - `apps/web/src/app/(seller)/seller/layout.tsx` (nav link), `packages/db/test/{rls-contract,t52-literal-scan,t110-affiliate-helpers}.test.ts`, `apps/web/e2e/t62.spec.ts` (expected Owner console nav group count updated for `"Afiliasi"`).

## Independent review and fixes

- **Round 1 independent review** (separate read-only reviewer, `48ad547b-dc17-4825-a034-7b4c3ad20448`): **CHANGES REQUIRED**. Every finding fixed:
  - **C-1 (Contract / `t59-contract.sql` role split):** moved `startAffiliateSignup` and `previewAffiliateVerification` onto `db()` (`bukalaris_app`), split `completeAffiliateVerification` across `appExec` (`verification`/`user`/`account`) and `platformExec` (`registerAffiliate` + `audit_log`), and added a dedicated T-110 contract scenario in `packages/db/test/rls-contract.test.ts`.
  - **C-2 (Statement summary parity):** aligned all three statement views (`AF-01`, `SC-30` overview, `SC-30` detail) to show all 7 figures (`pending`, `payable`, `paid`, `confirmed`, `disputed`, `openCorrectionsIdr`, `netOwedIdr`) plus `oldestPayableAt` and `oldestPayableAgeDays`.
  - **C-3 (`RL-AFF-SIGNUP`):** hashed `clientIp` with SHA-256 in `rate_limit.key` and checked `ipBudget` before charging `emailBudget`.
  - **C-4 (Baseline PNG noise):** restored rewritten non-T-110 PNGs under `docs/evidence/m1/`.
  - **S-1 (No premature user/account creation):** `startAffiliateSignup` now writes only to `verification`; `completeAffiliateVerification` creates verified `user` + credential `account` atomically upon verification, catches `23505` cleanly, enables re-registration after expiry, and compensates on `platformExec` failure.
  - **S-2 (Error reflection):** replaced raw `Error` throws / `err.message` reflection in `affiliate/apply/actions.ts` with `DomainError` + `userError(err)`.
  - **S-3 (Non-affiliate layout/page race):** `(affiliate-portal)/affiliate/(portal)/page.tsx` uses `affiliateSession()` and returns `null` when `!s.ctx.ok` so layout `<ShellNotice>` renders without throwing; `links` and `profile` redirect `!s.ctx.ok` to `/affiliate`; Server Actions retain `requireAffiliate()`.
  - **S-4 (Lazy password hashing):** `hashPassword` runs only after validation, `RL-AFF-SIGNUP`, and the existing-email check pass.
  - **S-5 (MFA completion reload):** changed `SecurityEnrol` completion link to `<a href={next}>` so `/affiliate/profile` server MFA status refreshes on click.
  - **Nits:** single `role="alert"` on expired verify submit (`?status=expired`), hid link creation forms for non-active affiliate accounts, named `RL_AFF_STEPUP` + `refundHit`, literal `"/admin/affiliates/arrears"` in `consoleActionOp`, added `product` and `affiliate_bank_account` to `SC-30` Data column, excluded active/pending stores from the `/affiliate` apply dropdown.
- **Round 2 independent confirmation review** (fresh read-only reviewer, `9d9dd823-b246-4594-bf30-55142c9c1d7b`): **APPROVE** — all Round 1 findings verified against disk with zero regressions.

## Verification log

All heavy commands run under `heavy-run --lock bukalaris-env` against local PostgreSQL 17.12:

- `pnpm map:check` → 19/19 unit tests passed; `system-map: 118 route files, 140 current rows (133 Implemented)` / `ok`.
- `cd docs && python3 check-spec.py` → `PASS proposed API: 50 paths, 63 operations; refs, auth boundaries and local file links`.
- `pnpm lint` → clean (0 errors, 0 warnings).
- `pnpm typecheck` → clean (`@bukalaris/db` + `@bukalaris/web`).
- DB unit/integration/contract suite (`t110-affiliate-helpers`, `rls-contract`, `rls`, `t109-affiliate-payments`, `t108-membership`, `t62-routes`, `t52-literal-scan`, `t48-copy-guard`, `ops`) → **9 files, 143/143 tests passed** (including `t59-contract.sql` narrowed-role test for all new T-110 paths).
  - Note on full local DB suite run in round 1: 88/89 files, 1,627/1,628 passed; the single failure (`capabilities.test.ts:55`) was due solely to macOS local cluster locale `en_US.UTF-8` collation sorting `_` before `.`, whereas CI (`postgres:17-alpine`, C collation) sorts `.` before `_`. CI verifies the full DB + E2E + Docker suite on Alpine.
- `pnpm build` → clean standalone build (`next build`, 73 routes).
- Playwright E2E (`E2E_PORT=4210`, `t110.spec.ts`, `host-mode-t110.spec.ts`, `t52.spec.ts`, `t62.spec.ts`, `accounts.spec.ts`) → **41/41 passed** across `mobile-320`, `desktop`, and `host-mode`.
  - Raw HTTP response inspection verified zero buyer name/phone/email/address/`order_id`/`orderId`, zero affiliate phone, and zero unmasked bank number in affiliate portal responses (pre- and post-payment), seller overview, staff detail, seller post-payment detail, and Owner console arrears queue.
  - Host-mode spec verified `affiliate.localhost` serves `/login`, `/affiliate`, `/affiliate/apply`, `/affiliate/links`, `/affiliate/profile` on its own `bl_aff` cookie while refusing seller/admin paths (`404`) and never leaking cookies to `app.localhost`.

## Rendered evidence

12 screenshots under `docs/evidence/m1/`, visually inspected at both `mobile-320` (no horizontal overflow) and `desktop`:
- `docs/evidence/m1/{mobile-320,desktop}-t110-01-seller-settings.png`
- `docs/evidence/m1/{mobile-320,desktop}-t110-02-affiliate-apply.png`
- `docs/evidence/m1/{mobile-320,desktop}-t110-03-affiliate-links.png`
- `docs/evidence/m1/{mobile-320,desktop}-t110-04-seller-detail.png`
- `docs/evidence/m1/{mobile-320,desktop}-t110-05-affiliate-statement.png`
- `docs/evidence/m1/{mobile-320,desktop}-t110-06-admin-arrears.png`

## Open items carried forward

- **Release gate (D-39 E):** programme terms and affiliate notice remain version 1 DRAFT (rendered with `"Draf"` badge); production use requires owner-approved non-draft wording published as version 2.
- Affiliate tax identity remains deferred (C-A5, T-121); `/affiliate/profile` collects no tax identity.
- Proof file upload for affiliate payments remains out of scope (D-32 C-A2; typed bank transaction data only).
