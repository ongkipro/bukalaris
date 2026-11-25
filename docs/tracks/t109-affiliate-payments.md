# T-109 — Affiliate payment records, shared statement and arrears

## Execution frame

- Date: 2026-11-25.
- Worktree: `/home/ongki/Projects/bukalaris-wt/t109`.
- Branch/base: `task/t109-affiliate-payments`, built on the unmerged T-108 branch `task/t108-affiliate-membership` (`a8fb5e6`, PR #31); during the work the coordinator moved T-108 to `d2ea2fb` (`5154c2a` confirmation-review follow-up + merge of `main` `ff45ebf`) and this branch took it by fast-forward merge before any T-109 commit. This task's migration is `0029`.
- Requirement: the `### T-109` block of `docs/TASKS.md` (PR-28; ADR-0015 decisions 4 to 9; C-A2, C-A5, C-A7, C-A8; D-29, D-31, D-32, D-38 A). T-110 (screens) is not built; no HTTP route was added.
- Authority: local implementation, verification and a local commit; no push, no deploy, no provider call. Postgres 18.6 on 127.0.0.1:5442 (CI uses 17); private databases `bukalaris_t109`, `bukalaris_t109_test`, `bukalaris_t109_e2e`, `bukalaris_t109_contract_test`.
- Open product points were delegated by the owner ("use your recommendation"): recorded as D-39, owner-delegated, 2026-11-25.

## What was built

- **Migration `0029_t109_affiliate_payments`** (`packages/db/drizzle/`). Generated part: tables `affiliate_payment`, `affiliate_payment_item`, `affiliate_correction`, `affiliate_payment_response`, `affiliate_programme_freeze`, `affiliate_terms_version`, `affiliate_terms_acceptance`, `affiliate_bank_account`; columns `affiliate_commission.payment_id` (+ `UNIQUE(store_id, id)`, FK to the payment, CHECK pointer ⇔ `paid|confirmed|disputed`), `affiliate_membership.notice_version`, `affiliate_policy.arrears_days` (default 14, CHECK 1–365); the three capability CHECKs (`operator_grant`, `operator_grant_event`, `four_eyes_rule`) rebuilt from the catalogue. One hand reorder in the generated part: the commission key `affiliate_commission_store_id_uq` is added before the foreign keys that reference it (drizzle-kit emitted it last). The capability CHECK diff was generated as a separate file and folded into `0029` (its snapshot became `0029`'s; a further `generate` reports no drift). Hand-written `-- ===== T-109` section:
  1. FORCE RLS: store policy on the six store tables, own-affiliate policy on `affiliate_bank_account`; grants exactly the registry (app SELECT/INSERT on payment, item, correction, terms acceptance, bank account; SELECT on answers, freezes, texts; platform SELECT on all, INSERT/UPDATE on freezes, UPDATE (`arrears_days`, `updated_by`) on `affiliate_policy`).
  2. Programme terms and affiliate notice, version 1 each, seeded as DRAFT; append-only through the T-116 guard `seller_terms_immutable_guard()`.
  3. `affiliate_terms_acceptance_guard`: current version only, by an owner of the store, append-only.
  4. `affiliate_programme_freeze_guard`: starts open, lifted once, never deleted (demo reset aside).
  5. `affiliate_bank_account_guard`: a new row only with a fresh MFA verification (300 s) of the affiliate's own live session, newer than the previous change (single use); writes the audit row and the e-mail notice (masked number) in the same statement; never edited or deleted.
  6. `affiliate_payment_guard` (BEFORE + AFTER): membership of the pair required and locked; transfer time not in the future; a reversal undoes one payment of the same pair for exactly its negative amount, never a confirmed one (`BKAP4`); never edited or deleted by any role; AFTER a reversal the covered commissions return to `payable` and the corrections reopen.
  7. `affiliate_payment_sum_check` (constraint trigger, DEFERRABLE INITIALLY DEFERRED): amount = sum of items, at least one item (`BKAP1`); no open correction of the pair left (`BKAP3`).
  8. `affiliate_payment_item_guard` (BEFORE + AFTER): only in the payment's own transaction; a commission must be `payable` under a row lock (`BKAP2`) and is paid in full; a correction must be open and at its amount; AFTER: commission `paid` + pointer, correction applied.
  9. `affiliate_correction_guard`: of a member pair (membership locked), naming only a delivered, not voided obligation of the same affiliate; afterwards only the payment pointer moves (set by an item, cleared by a reversal).
  10. `affiliate_payment_response_guard` (BEFORE + AFTER) and `affiliate_respond_payment()`: one answer per payment of the affiliate's own, not reversed; the payment's `paid` commissions take it.
  11. `affiliate_commission_guard` replaced: `payable → paid` only with an item of an unreversed payment, `paid → confirmed | disputed` only with the matching answer, `paid | disputed → payable` only after a reversal; the pointer never moves otherwise.
  12. `affiliate_membership_guard` replaced (on the T-108 follow-up body, case-insensitive `system:` refusal kept): no move to `active` while frozen (auto-approval, approval and reactivation); every new application records its notice version.
  13. `affiliate_apply(bigint, integer, text, text[])` replaces the three-argument function: notice version must be current (`BKAF2`), a frozen programme answers `BKAF1` like every refusal.
  14. Frozen programme attributes nothing: `affiliate_resolve_core` (nobody selected), `affiliate_code_valid` (code not usable), `affiliate_attribution_guard` (refused for every writer). Bodies otherwise identical to `0028`.
  15. `affiliate_statement()`, `_lines()`, `_payments()`, `_corrections()`: one set of functions for both sides, scoped by the transaction context (store or affiliate; both or neither answer nothing); no order id or buyer data; receiving account masked.
  16. `affiliate_payee_account(bigint, boolean)`: the paying store sees the affiliate's bank details unmasked only when asked AND the membership is active AND a commission is `payable`; masked otherwise; nothing without a membership.
  17. `reset_demo_affiliate` extended with the new store tables (owner connection only).
- **Services**: `affiliate/payments.ts` (new) — `recordAffiliatePayment`, `recordAffiliateCorrection`, `reverseAffiliatePayment`, `sellerAffiliateStatement` / `ownAffiliateStatement` (one reader), `respondToAffiliatePayment`, `setOwnBankDetails`, `ownBankDetails`, `payeeBankDetails` (unmasked read audited); `affiliate/terms.ts` (new) — `currentAffiliateTerms`, `acceptAffiliateProgrammeTerms`, `programmeTermsAccepted`; `ops/affiliate-arrears.ts` (new) — `listAffiliateArrears`, `freezeAffiliateProgramme`, `unfreezeAffiliateProgramme`, `setAffiliateArrearsDays` (all through `requirePlatformCap` / `consoleMutation`); `affiliate/seller.ts` — switching the programme on needs the current terms accepted; `affiliate/membership.ts` — `applyToStore` takes `noticeVersion`, `notice_stale` and `programme_frozen` answers; `affiliate/settings.ts` — `AFFILIATE_ARREARS_DAYS_DEFAULT = 14`, `AFFILIATE_PAYMENT_MAX_COMMISSIONS = 200`.
- **Capabilities**: seller `affiliate.payments.manage` (owner only, `platform/scoped.ts`); Owner console `affiliate.arrears.read`, `affiliate.programme.freeze` (catalogue `ops/schema-ops.ts`, IAM-15 table in `docs/07-IAM-RBAC-ABAC.md`); the arrears days use the existing `affiliate.policy.manage`. No console page, so no `console-routes.ts` entry (T-110).
- **Isolation**: registry +8 tables (6 tenant, 1 affiliate, 1 shared-read), `affiliate_policy` platform column grant, +14 definer functions and the renamed `affiliate_apply` signature; T-59 contract GRANT block regenerated from `registryRows()`: +9 lines, the 141 existing lines reproduced byte for byte (diff of the generated block against the old one shows additions only).
- **Outside the Allowed Paths (needed, small)**: `platform/scoped.ts` (one capability), `ops/schema-ops.ts` is inside `ops/**`; `demo/seed-demo.ts` (the new store tables in the owner-side reset list); `index.ts` exports; `docs/07` capability row; tests and fixtures of T-52/T-108 (`noticeVersion`, terms acceptance before opening); `apps/web/e2e/t52.spec.ts` (its hand-made membership row now carries `notice_version`).

## Decisions (D-39, owner-delegated 2026-11-25)

Payment = one immutable record per transfer, bank transfer only, transfer time not in the future, receiving account masked for both sides; items cover whole commissions and corrections, sum checked at COMMIT; corrections signed, every open one applies to the next payment, total stays positive; a reversal undoes a whole payment and is refused after confirmation; the affiliate answers per payment, once; seller capability `affiliate.payments.manage` (owner only, no step-up for recording; usable while billing is read-only after the review); one statement for both sides by context; overdue = strictly older than `arrears_days` from `payable_at`; a pair is in arrears only when something is overdue and its net owed (payable + open corrections) is above zero (review); computed on read, set under `affiliate.policy.manage`; freeze under `affiliate.programme.freeze`, queue under `affiliate.arrears.read`, stops applications, activations and attribution, keeps every obligation path, serialises with approvals on the programme row (review; ceiling kept for attribution: no lock against an in-flight checkout); terms and notice versioned drafts, acceptance on opening and on applying; bank details with a fresh single-use step-up, audit and notice; visible to a store only for an active or suspended member with commission history, unmasked only to the owner while a commission is payable (review).

## Tests

`packages/db/test/t109-affiliate-payments.test.ts` (13 tests; the Done-when names in bold):

- **"sum mismatch refused: …"** — service (±1) and raw app-role inserts (no item, one short item) refused with `BKAP1` at COMMIT; an item that is not the full obligation refused at once; the correct payment moves both to `paid` with the pointer.
- **"double coverage of one commission refused under real concurrency: …"** — the first payment holds its transaction open in one pool connection, the second (another connection) is observed waiting in `pg_locks`, then refused `not_payable` after the first commits; six racing payments for one commission: exactly one recorded, one item row.
- **"edit and delete refused for every role: …"** — UPDATE and DELETE of payment, item, answer and correction refused with 42501 for the app role, the platform role, the owner role and the superuser; the platform cannot move an obligation to `paid` or drop a pointer by hand.
- "a reversal is a new record: …" — corrections and commissions reopen, the next payment covers them, a reversed payment cannot be answered, a confirmed one cannot be reversed, no double reversal.
- "the affiliate confirms or disputes per payment, once, …" — answers only its own, a dispute needs a reason, a second answer is refused; future transfer time and a non-member payee refused; staff cannot record, can read.
- **"seller and affiliate statements equal for the same data: …"** — summary, lines, payments and corrections identical (age-in-days excluded from the comparison: it is computed in TypeScript at read time); the figures per state, arrears, open corrections and masking asserted; no context or both contexts answer nothing.
- **"arrears exactly at the boundary: …"** — in one transaction `payable_at = now() - 14 days` is not in arrears and `- 14 days - 1 µs` is; the console queue lists the store; 30 days empties it; capability refusals; audited.
- **"no buyer contact data or order number in any affiliate projection: …"** — statement, own commissions and own memberships serialised: no key or value containing "order", no buyer name, phone (both spellings), address, e-mail, tracking number or idempotency key, no unmasked receiving account.
- **"store A cannot read or record B's payments; affiliate A cannot read B's statement or answer B's payment"**.
- **"frozen store attributes nothing and accepts no application, but existing obligations stay payable …"** — capability refusal, double freeze refused, code attribution none, application `unavailable`, approval `programme_frozen`, the attribution writer refused for a hand-made call, the pending obligation is still delivered and the payable one paid and confirmed, both statements show `frozen`; unfreeze restores attribution and approval; audit rows with the capability; the seller cannot lift and the platform cannot delete a freeze.
- "the programme opens only after the owner accepted the current terms version; …" — `terms_not_accepted`, drafts, non-owner and non-current acceptance refused in the database, texts append-only, `notice_stale`, the membership carries `notice_version = 1`, acceptance audited.
- "a change needs a fresh step-up of the affiliate's own session, once per verification, …" — no MFA, another user's session and a reused verification refused; audit entry and e-mail notice with the masked number only; never edited or deleted.
- **"bank details masked except for the paying store's finance role: …"** — masked before anything is payable, unmasked (and audited) to the owner with a payable commission, masked to staff and after a suspension, nothing for another store even when it asks the database directly, masked again once paid.

Updated for the new rules: `t52-fixtures.ts` (`openStore` accepts the terms first, `member` sends `noticeVersion`), `t52-schema.test.ts` and `t108-membership.test.ts` (terms before opening, the new `affiliate_apply` signature)); `t52-literal-scan.test.ts` lists `payments.ts` and `terms.ts` with their literals and the named arrears default.

## Mutation checks

Baseline before the first mutation: `sha256sum packages/db/drizzle/0029_t109_affiliate_payments.sql` = `4cf272d5565235c4a66226361c1ea53576d21140cc78932ffb1cbfbdac043643` (saved copy in the session scratchpad). Each mutation was applied by a script, `vitest run test/t109-affiliate-payments.test.ts` ran on a fresh test database migrated from the mutated file (global setup wipes and migrates), the file was restored by copy and `sha256sum -c` reported `OK` after each one. All three ran under `heavy-run --lock bukalaris-env`.

| # | Mutation (on purpose, in `0029`) | Named test that failed | Result |
|---|---|---|---|
| M1 | Allow a commission in two payments: the item guard accepts a `paid` commission, and the commission guard lets `paid → paid` move the payment pointer | "double coverage of one commission refused under real concurrency: …" (the waiting second payment was recorded: `expected 'ok' to be 'not_payable'`, line 137) | 1 failed / 12 passed |
| M2 | Allow an edit: `affiliate_payment_guard` returns the row on UPDATE instead of refusing | "edit and delete refused for every role: …" (`owner affiliate_payment: expected 'ok' to be '42501'`; the app and platform roles still lack the grant) | 1 failed / 12 passed |
| M3 | Attribute while frozen: the freeze check removed from `affiliate_resolve_core`, `affiliate_code_valid` and `affiliate_attribution_guard` | "frozen store attributes nothing and accepts no application, …" (an attribution exists for the order placed while frozen, line 363) | 1 failed / 12 passed |

## Populated-copy proof of 0029 (first round, `bcacdd9`; redone after the review, see below)

The dev database `bukalaris_t109` is a copy of the T-108 dev database migrated to the FIRST version of the reviewed `0028`; the T-108 follow-up `5154c2a` changed only two function bodies (`affiliate_offer_guard`, and the `system:` check of `affiliate_membership_guard`). `0029` replaces `affiliate_membership_guard` entirely (with the follow-up check), so the only difference to a fresh path is `affiliate_offer_guard`; it was re-applied on the copy, as `bukalaris_owner`, from the current `0028` file before the proof.

1. `create database bukalaris_t109_pop template bukalaris_t109 owner bukalaris_owner`; `affiliate_offer_guard` re-applied.
2. Made the data meaningful (scratch only): the two existing attributed COD orders forced to `completed` with `session_replication_role = replica` (a tracking number added for the CHECK), their obligations stamped delivered through the obligation guard (payable since 20 days and since 2 days) and released → two `payable` obligations (9.500 and 5.500), one in arrears.
3. Before: stores/orders/order_financials/affiliates/memberships/attributions/obligations/ledger entries = `6/69/69/2/1/5/2/14`; md5 of the obligation rows `96e4d83f…`, of the membership rows `7b131452…`, of the attribution rows `860a705f…`, of the `order_financials` rows `934c9cb4…`; `affiliate_policy` (min, max, window, hold, revision) = `(100,5000,7,3,2)`.
4. `MIGRATION_DATABASE_URL=…/bukalaris_t109_pop node src/migrate.ts` → `migrations applied`.
5. After: counts `6/69/69/2/1/5/2/14` (unchanged); md5 over the pre-existing columns of obligations `96e4d83f…` and memberships `7b131452…` (unchanged), attributions `860a705f…` and `order_financials` `934c9cb4…` (unchanged); obligations `payable:9500`, `payable:5500`, payment pointer NULL; policy `(100,5000,7,3,14,2)` (arrears days 14 by default, revision untouched); unvalidated constraints 0; terms `programme:1:true`, `notice:1:true`; the pre-existing membership keeps `notice_version` NULL; 7 payment triggers present.
6. Smoke on the copy with the new services (app role): the seller's statement (in a rolled-back view before paying) showed 2 payable, 1 in arrears, oldest 20 days; `recordAffiliatePayment` for both (15.000) recorded payment 1 and both became `paid`; a repeat of the same payment was refused `not_payable`; the affiliate confirmed → both `confirmed`; seller and affiliate statements had identical lines and payments; reversing the confirmed payment was refused (`confirmed`).
7. `bukalaris_t109_pop` (and an earlier scratch copy) dropped. Afterwards the dev database `bukalaris_t109` got the current `affiliate_offer_guard` the same way and was migrated to `0029`.

## Verification log

Final tree (T-108 at `d2ea2fb` merged in), Postgres 18.6, private `bukalaris_t109*` databases, every heavy command under `heavy-run --lock bukalaris-env`:

- `pnpm --filter @bukalaris/db generate` after the last schema edit → "No schema changes, nothing to migrate" (no drift between the schema and `0029`'s snapshot).
- `pnpm map:check` → 19 map-check unit tests passed; `system-map: 109 route files, 133 current rows (126 Implemented)` / `ok`.
- `pnpm -r lint` → clean. `pnpm -r typecheck` → clean (db + web). `cd docs && python3 check-spec.py` → PASS.
- First full `pnpm --filter @bukalaris/db test` → 87 passed / 1 failed file, 4 failed tests: `t52-literal-scan.test.ts` (the two new affiliate files were not on its list, and the literal `14` of the arrears default). Fixed: the column default now uses `AFFILIATE_ARREARS_DAYS_DEFAULT`, the two files and their literals are listed with reasons.
- Final `pnpm --filter @bukalaris/db test` → **88 files, 1621 tests passed** (343 s). `t109-affiliate-payments.test.ts` has 13 tests; `rls.test.ts` (56) and `rls-contract.test.ts` (8) green with the new registry entries and the regenerated contract block; `capabilities.test.ts` green against the updated IAM-15 table.
- Mutations M1–M3 (above): each made exactly its named test fail; `sha256sum -c` → `OK` after each restore.
- `pnpm build` → OK.
- Full E2E once at the end, `E2E_PORT=4209 pnpm --filter @bukalaris/web e2e` → **309 passed, 6 skipped, 0 failed (24.4 min)**; the known intermittent `checkout2.spec.ts:150` passed this time. `t52.spec.ts` ran with the updated membership fixture (`notice_version`). The web server log carried one `auth_rate_limit_store_failed` line (`permission denied for table rate_limit`, surface `local`), the existing fail-open path of D-26, untouched by this task.
- Populated-copy proof of `0029`: see above.
- These are the counts of the first round (`bcacdd9`); the review follow-up round is below.

## Review follow-up (independent review of `bcacdd9`: CHANGES REQUIRED)

The owner delegated the product points to engineering judgement; decisions A to F are final and recorded in D-39 ("Review follow-up", owner-delegated 2026-11-25). `0029` is unmerged, so it was revised in place (like the T-108 follow-up revised `0028`); no new migration.

| Finding | Fix | Test |
|---|---|---|
| **M-1 (major)**: `affiliate_payment_sum_check` fired only for the payment row; after `SET CONSTRAINTS ALL IMMEDIATE` an extra correction or commission item was never re-checked (reviewer's probe: amount 100, items 5100) | `affiliate_payment_sum_check()` now serves two constraint triggers (DEFERRABLE INITIALLY DEFERRED): the payment row and every item row (`affiliate_payment_item_sum_check`); the item guard's same-transaction rule is exact: the payment row's `xmin` must equal `pg_current_xact_id()::xid` (works under RLS: the guard is a definer reading the row as owner); a payment written inside a savepoint is refused (fail closed) | "an item added after the payment's check already ran is checked again (review M-1): …" — correction item and commission item each → `BKAP1`, both commissions stay `payable`; an item for a payment of an earlier transaction → 23514 |
| **A (M-2)**: arrears ignored corrections | A pair is in arrears only when something is overdue AND net owed (payable + open corrections) > 0; statement columns `r_overdue_*`, `r_open_corrections_idr`, `r_net_owed_idr`, `r_in_arrears`; lines carry `r_overdue`; the console queue lists only pairs in arrears and shows overdue, payable, open corrections and net owed | "arrears are net (D-39 A): 30.000 payable and overdue against a -50.000 open correction is no arrears; a positive net is in arrears only beyond the boundary; …" (net 5.000: exactly 14 days not, + 1 µs yes); the boundary and statement tests use the new fields |
| **B (minor 1)** | `affiliate.payments.manage` in `BILLING_READ_ONLY_ALLOWED` (t50 list updated) | "recording a payment is allowed while the subscription is read-only …" |
| **C (minor 2)** | Unmasked for the owner while a commission is `payable`, membership active or suspended | bank-details test: suspended member with a payable commission → unmasked |
| **D (minor 3)** | Nothing visible unless the membership is active or suspended AND the pair has commission history | bank-details test: active member without history, pending and rejected applicants (with bank details on file) → nothing, also when asking the database directly |
| **E (minor 4)** | Terms and notice stay v1 DRAFT; release gate in the open items and the TASKS status | — (no code) |
| **F (minor 5)** | Freeze guard takes the programme row `FOR UPDATE` (insert and lift); every activation of a membership takes it `FOR SHARE` before reading the freeze | "an approval waits for an uncommitted freeze in another connection and is then refused; a freeze waits for an uncommitted approval, which stands" (two connections, waits observed in `pg_locks`) |
| Nit: a correction could be attached to a reversed payment | Correction guard refuses a pointer to a reversed payment | (defence in depth; the item guard already requires a payment of this transaction) |
| Nit: recorder not validated | Payment and correction guards require `recorded_by` / `created_by` to be an owner of the store | M-1 test: staff as recorder → 42501 for both |
| Nit: step-up window not tested | — | bank-change test: an MFA verification 301 s old → `reauth_required` |
| Nits: docs | D-39 and the open items name TOTP enrolment before bank details, pre-`0029` memberships without notice acceptance, the seed operator capabilities; doc 07 IAM-13 note names the identifiers and the capability table has an `affiliate.payments.manage` row | — |

Mutation checks of this round (baseline `sha256sum` of the revised `0029`: `677e5e72afa7cf0129c3950061fa43bb199ab90b5e721f48548173d76b8d01c0`; same script and method as above, `sha256sum -c` → `OK` after every restore; M1–M3 were re-run on the revised file):

| # | Mutation | Named test that failed | Result |
|---|---|---|---|
| M1 | Allow a commission in two payments (as above) | "double coverage of one commission refused under real concurrency: …" | 1 failed / 16 passed |
| M2 | Allow an edit of a payment (as above) | "edit and delete refused for every role: …" | 1 failed / 16 passed |
| M3 | Attribute while frozen (as above) | "frozen store attributes nothing and accepts no application, …" | 1 failed / 16 passed |
| M4 | Drop the item-level constraint trigger `affiliate_payment_item_sum_check` | "an item added after the payment's check already ran is checked again (review M-1): …" (`expected 'ok' to be 'BKAP1'`, line 130) | 1 failed / 16 passed |
| M5 | Freeze and approval no longer serialise (both programme-row locks removed) | "an approval waits for an uncommitted freeze in another connection and is then refused; …" (`expected false to be true`: no wait observed, line 500) | 4 failed / 13 passed: the named test, then three later tests timed out on the transaction the failed race test left open |

Populated-copy proof of the revised `0029`: the dev database `bukalaris_t109` had the first `0029` applied, so the copy was taken from `bukalaris_t108` (the T-108 dev database at the first `0028`, same data), `affiliate_offer_guard` re-applied from the current `0028`, then the same preparation as above (two payable obligations, 20 and 2 days). Before and after `migrate` (`migrations applied`, 29 → 30 journal rows): counts `6/69/69/2/1/5/2/14` unchanged; md5 over the pre-existing columns of obligations `1cafafd5…`, memberships `7b131452…`, attributions `860a705f…`, `order_financials` `934c9cb4…` all unchanged; policy `(100,5000,7,3,14,2)`; unvalidated constraints 0; the item-level sum trigger present. Smoke (app role): statement before: payable 15.000, overdue 9.500, net 15.000, in arrears; after a −20.000 correction: net −5.000, not in arrears; the M-1 pattern on the copy (balanced payment, `SET CONSTRAINTS ALL IMMEDIATE`, extra commission item) was refused — with `BKAP3`, because the open correction is checked first. Copy dropped; `bukalaris_t109` was then rebuilt the same way (from `bukalaris_t108`, offer guard re-applied) and migrated to the revised `0029`.

Verification of this round (under `heavy-run --lock bukalaris-env`): `pnpm --filter @bukalaris/db generate` → no drift; `pnpm map:check` → 19 unit tests passed, `109 route files, 133 current rows (126 Implemented)` / `ok`; `pnpm -r lint` and `pnpm -r typecheck` → clean; `pnpm --filter @bukalaris/db test` → **88 files, 1625 tests passed** (286 s; `t109-affiliate-payments.test.ts` now 17 tests); `pnpm build` → OK; full E2E `E2E_PORT=4209 pnpm --filter @bukalaris/web e2e` → **308 passed, 6 skipped, 1 failed (24.8 min)**: `[mobile-320] t63.spec.ts:60` (Owner console account search, no affiliate code) failed in its login helper with `two-factor/verify-totp 429` (the auth rate limit under the full-suite load); `t63.spec.ts` alone on a fresh E2E database afterwards → **14 passed** (2.1 min). `t52.spec.ts` passed in the full run; the known intermittent `checkout2.spec.ts:150` passed.

## Open items

- Re-review of the follow-up and CI pending.
- **Release gate (D-39 E):** the programme terms and the affiliate notice are version 1 DRAFT; production use needs owner-approved copy published as a non-draft version (like T-116's adviser gate). No code gate exists now.
- An affiliate must enrol TOTP before entering bank details (the step-up needs a TOTP-verified session); T-110 shows that step.
- Memberships active before `0029` have no notice acceptance (`notice_version` NULL) until they apply again.
- `LOCAL_SEED_OPERATOR_CAPABILITIES` lacks `affiliate.arrears.read` and `affiliate.programme.freeze` until T-110 adds the console page.
- T-110: seller, affiliate and Owner console screens; copy for the terms (owner-approved wording replaces the drafts as version 2) and a warning not to type buyer data into a correction reason; the affiliate portal must read `currentAffiliateTerms(…, "notice")` and send its version with an application; the console page for the arrears queue needs a `console-routes.ts` entry and an ARCH-5 row.
- No publish service for new terms versions (a migration until T-110).
- Ceiling (D-39 item 9): a freeze does not wait for a checkout already in flight.
- Stores that were open before `0029` have no terms acceptance on record until they reopen.
- `docs/evidence/m1/` baseline PNGs rewritten by the E2E run are noise and are not staged.

## Confirmation review (2026-11-25)

Second independent review of `565a16f`: **APPROVE**. The reviewer re-ran the M-1 probes as `bukalaris_app` inside `BEGIN … ROLLBACK` (extra correction or commission item after `SET CONSTRAINTS ALL IMMEDIATE`, IMMEDIATE→DEFERRED→IMMEDIATE, item for an older payment, payment in a savepoint, item rolled back to a savepoint, correction on a payment reversed in the same transaction, non-owner recorder, two neutralising items in one statement): every one refused. A–F confirmed as stated and tested through the real functions; no buyer data in the net-owed projections; lock order without cycles.

Nits fixed in the next commit:
- The same-transaction item check now also requires `p.created_at = now()` beside `xmin = pg_current_xact_id()::xid`, so the 32-bit xid wraparound cannot make an old payment look current (defence in depth; not testable without 2^32 transactions).
- `recordAffiliatePayment` docblock: top-level scope only (inside an outer transaction the savepoint fails the item guard closed).
- The D-39 F race test releases its held transaction in `finally`, so a failed assertion no longer times out the tests after it.

`t109-affiliate-payments.test.ts` + `t108-membership.test.ts`: 39 passed.
