# Bukalaris Planning Task Queue

Each task's Status line owns its scoped delivery state; Done locally or delivered slices do not imply production readiness or completion of deferred scope. Planned tasks require their stated approval gates before implementation. A task that is not finished says what remains in `Left:` and how it ends in `Closes when:` (or, when it is put off, what restarts it in `Entry criterion:`); its `Done when:` stays the original full contract. Production runs `0bd70434` (#97) since 2026-12-31, so every task merged up to T-222 is live; "local" and "nothing deployed" in a status dated before that day describe that day. T-223 to T-230 (#99, #100) are on `main` and staging only. Each task has one primary requirement; constraints do not create a second primary. Review disposition D-24 adds T-80 to T-94; it does not activate gated business/provider/legal choices.

Naming and ids: "Super Admin" and "Bos" in older task text mean the Owner console (`owner.bukalaris.com`, ADR-0011) and "Tenant Admin" means Seller Admin. Review ids from `docs/reviews/2026-10-27-code-vs-spec-gap-report.md` are written `CRMON-nn`, `CRSEC-nn`, `CRUXR-nn` and `CRDAT-nn` so they never collide with spec ids (`SEC-n`, `DATA-n`). Status and phase words follow the legend in the README. A `Dependencies:` line lists task ids only; explanations go in a `Notes:` line.

## Open-task index (2027-01-02)

A reading aid. Each task block below owns its own status and text; when the two disagree, the block wins and this index is corrected. Tasks that are Done are not listed. Task blocks stay in the order they were written, so search for `### T-<number>`.

**1. Current work order (owner direction of 2026-11-14 and 2026-11-15)**

All active tasks in the 2026-11-14/15 direction work order (`T-100` to `T-117`, `T-122`, `T-124` to `T-126`) are **Done** and live in production. Deferred tasks (`T-118` to `T-121`) stay in group 3 below until their entry criteria hold.

**2. Open tasks from before the direction change** (each carries a dated direction note where the change touches it)

| Group | Tasks |
|---|---|
| On `main` and staging, not in production | T-223 to T-234, T-236 to T-240, T-242 and T-243 (the deploy waits for the owner) |
| Waits for the owner's look on staging | T-243 (public landing pages), then the phone trial of the buyer flow |
| Waits for one answer or acceptance of the owner or an adviser | T-33, T-45, T-86 |
| Waits for a step in production or with a provider | T-6 (Mengantar sandbox pass), T-50 (first subscription payment), T-73 (mail proof), T-74 (retention periods), T-79 (outside alarm, key copies), T-94 (HSTS) |
| Work left to build | T-241 (Mengantar account on request, against a fake), T-235 (small findings), T-59 (role contract step, staff invitation; T-2 and T-17 end with it), T-3, T-9, T-16, T-52, T-63, T-65, T-68, T-71, T-87, T-91 |
| Buyer portal | T-58 (planned); T-57 and slices B and C of T-72 wait for it |
| Built, off until the owner sets a token | T-15 (sellers' own domains; the fallback origin on Cloudflare is active since 2026-12-31) |

**3. Unused, superseded or deferred**

| State | Tasks |
|---|---|
| Delivered but unused for `seller_owned` stores (code kept, D-31) | T-37 (ledger, payouts), T-48 (Partner Mengantar accounts) |
| Superseded | T-8, T-53 (platform affiliate wallet; replaced by T-108 and T-109) |
| Re-scoped into another task | T-54 (now T-110) |
| Deferred until an entry criterion holds | T-49 (gateway, D-79), T-55, T-56, T-64, T-66, T-67, T-69, T-75, T-118, T-119, T-120, T-121 |
| Not accepted for development | T-7 |
| Accepted as a later milestone, not scheduled | T-11, T-20 (MCP) |

### T-1 — Verify Bukalaris repository and baseline
- Status: Done (M1, 2026-10-06; first commits on `main` 2026-10-06/07) — repository, pinned stack (DECISIONS D-1), schema, tests and docs recorded; see "M1 implementation evidence". Route/entry inventory is maintained in 04-SYSTEM-ARCHITECTURE ARCH-5 (T-12).
- Primary requirement: PR-1
- Constraints: CTX-5, TD-1
- Dependencies: None
- Done when: repository location, instructions, stack, current schema/routes,
  tests, provider code, and existing documents are recorded; this pack is
  reconciled without overwriting repository truth.

### T-2 — Approve tenancy and host model
- Status: Partial; live in production. Host model, tenant isolation and custom domains are built (T-59 expand step, T-102, T-103, T-15). Checked against the code on 2026-12-31.
- Left: the role contract step and the separate operator identity (both T-59), and PR-3, which still reads Proposed in `docs/02-PRD.md`.
- Closes when: T-59 is Done and the owner marks PR-3 Accepted in `docs/02-PRD.md`; `pnpm --filter @bukalaris/db test rls.test.ts rls-contract.test.ts tenant-isolation.test.ts` passes.
- Status before 2026-12-31: Partial (re-checked 2026-10-28, registry count corrected 2026-11-16 by T-122; report `docs/tracks/audit-partial.md`) — store/buyer/affiliate/audit-writer RLS contexts (`packages/db/src/platform/tenant.ts:45-64`, `scoped.ts:122-170`), 131-table isolation registry with 96 `SECURITY DEFINER` function entries (counted by importing `ISOLATION_REGISTRY` and `DEFINER_FUNCTIONS`; the same counts at `302cfa4`) with `bukalaris_owner`/`bukalaris_app`/`bukalaris_platform` plus no-login `bukalaris_restricted`/`bukalaris_resolver` roles and `SECURITY DEFINER` resolvers (`packages/db/src/platform/isolation-registry.ts:53-232,287-407`, `resolvers.ts:21-60`, T-27/T-59), and DOM-5 exact-host dispatch, 16 reserved host labels and per-surface `__Host-` session cookies (`packages/db/src/platform/host.ts:6-44,210-423`, `apps/web/src/proxy.ts:15-75`, T-70; ADR-0005/ADR-0008 accepted in D-20) are implemented locally; proven by `test/tenant-isolation.test.ts` ("tenant isolation", "host resolution"), `test/rls.test.ts` (48 cases: "isolation registry: completeness and shape per class", "fail closed (TEN-3)"), `test/rls-contract.test.ts` ("contract step: grants"), `test/host.test.ts` ("T-70 host × path × method golden table (DOM-5)"), `e2e/host-mode.spec.ts` ("a session cookie of one surface never opens a session on another"), worker (`test/jobs.test.ts`) and media (`test/content.test.ts` "product media"). Still open: custom domains (T-15, Q-8: only the fail-closed `customDomainStore` seam in `host.ts:173-181` exists; unbuilt work + owner decision), T-59 contract migration revoking legacy table-wide platform grants and T-59b separate operator identity tables (owner deploy approval / unbuilt work), public HTML cache isolation (not verified: no public HTML cache exists yet; T-69 Update Log is unbuilt), and owner acceptance of PR-3 / ADR-0001 (owner decision).
- Direction change 2026-11-15 (documents only): host model is two registrable roots (D-28, ADR-0014): platform on `bukalaris.com`, storefronts on `<slug>.bukalaris.id`, checkout on the store host. Built by T-102 and T-103.
- Primary requirement: PR-3
- Constraints: TEN-1, TEN-2, TEN-3, DOM-1, SEC-1
- Dependencies: T-1, ADR-0001
- Done when: accepted schema/authorization/host-resolution contract has
  negative test targets for browser, worker, cache, media, and root tenant data.

### T-3 — Specify seller and Super Admin workflows
- Status: Partial; live in production. Menus (T-170), custom domains (T-15), affiliate accounts (T-72 slice A) and faktur (T-202) were delivered after the last check. Checked against the code on 2026-12-31.
- Left: a stale-save check on a variant (`updateVariant` in `packages/db/src/seller/commerce/catalog.ts` takes no expected version; the product has one), staff invitation (T-59b), and owner acceptance of the screens in `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`.
- Closes when: a test in `packages/db/test/t3-sc03.test.ts` refuses a stale variant save, T-59 is Done, and the owner records acceptance of docs/17 in `docs/DECISIONS.md`.
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — PR-1 and PR-2 accepted (D-21), ADR-0011 accepted (D-21); implemented locally across Seller Admin `SC-01`..`SC-08`, `SC-10`..`SC-17`, `SC-19`, `SC-21`..`SC-29` (added in 2026-10-28: `SC-25` `/seller/finance` in `apps/web/src/app/(seller)/seller/finance/page.tsx:1`, T-37; `SC-26` `/seller/customers/carts` in `(seller)/seller/customers/carts/page.tsx:1`, T-45; `SC-27` `/seller/promotions` in `(seller)/seller/promotions/page.tsx:1`, T-46; `SC-28`/`SC-29` `/seller/billing` with `BILLING_READ_ONLY_ALLOWED` in `packages/db/src/platform/scoped.ts:105`, T-50; `SC-22` Partner Mengantar view, T-48) and Owner console `SA-02`/`SA-03`/`SA-05`..`SA-10`/`SA-14`/`SA-16`..`SA-18`/`SA-20`/`SA-23`/`SA-24`/`SA-26`/`SA-28`/`SA-34`..`SA-39`/`SA-50`/`SA-53` plus `AU-06` behind `CONSOLE_ROUTES` and `authorizeConsole` (`packages/db/src/ops/console-routes.ts:6`, `console.ts:44`, `capabilities.ts:27`, `schema-ops.ts:122` `FOUR_EYES_MATRIX`, T-37/T-48/T-50/T-60/T-62/T-63/T-68; tested in `test/t62-routes.test.ts`, `test/t62-console.test.ts`, `test/t63-governance.test.ts`, `test/t68-issues.test.ts`, `e2e/t62.spec.ts`, `e2e/t63.spec.ts`, `e2e/t37.spec.ts`, `e2e/t50.spec.ts`). Still open: `SC-09` menus (derived nav ceiling in `storeShell`, `(storefront)/s/[store]/(shop)/_lib.ts:7`), `SC-18` custom domains (T-15, Q-8), variant-level revision conflicts on `SC-03` (product duplicate and the product-level stale-save refusal were added 2026-12-15, D-44, `e2e/t3-sc03.spec.ts`, `test/t3-sc03.test.ts`), staff invitation/account creation on `SA-38` (awaits T-59b operator auth tables), `SA-11`/`SA-12` operator affiliate governance beyond `SA-55` (`SC-30` built by T-110, `SA-13` retired by D-29), `SA-40`..`SA-42` startup tax screens (T-66/T-71; `SC-31` seller half built by T-71 slice 2, the Owner register is TX-02) (unbuilt work), and product-owner acceptance of the screen contracts in `17-UX-FLOWS-SCREEN-CONTRACTS.md` (owner decision).
- Primary requirement: PR-2
- Constraints: IAM-1, IAM-2, UX-1, UX-2
- Dependencies: T-1
- Closed 2026-12-15 (D-46, `task/t3-ui-batch2`): SC-01 custom WIB date range (`customRange`, `?from=&to=`) and storefront sort on SF-03 search and collection pages (`toProductSort`); tests `test/dashboard.test.ts`, `test/content.test.ts`, `e2e/t3-sort-range.spec.ts`. Collection filters stay open (ceiling in D-46).
- Closed 2026-12-15 (D-48, `task/t3-cms-page-revisions`): CMS page revisions and preview on SC-07/SC-08: a published page keeps a live snapshot (`published_title`/`published_body`/`published_at`, `page_published_snapshot_chk`, migration `0035` with backfill, proven on a populated copy of the dev database: 12 published pages kept live) while drafts are saved; publish, discard and unpublish are explicit (unpublish keeps the last published version); stale saves refused; inline draft preview. Tests: `test/content.test.ts` "CMS pages" (mutation-checked: storefront body read from the draft, navigation title read from the draft, stale check removed, unpublish clearing the snapshot; each failed the test), `e2e/t3-pages.spec.ts`. Independent review: two P2 fixed (unpublish lost the live text when a draft was ahead; the slug change on a live page was not disclosed), P3 fixed (pending label on the pressed button only, form comment, badge wording, deploy note D-48 item 6). Left on SC-07/SC-08: a revision history (D-48 ceiling).
- Done when: every Phase 1 screen/action/state/permission is accepted in the
  UX contract, including suspension, publish, validation, conflict, and audit.

### T-4 — Produce versioned OpenAPI and state-machine contract
- Status: Done. `docs/openapi.yaml` validates (50 paths, 63 operations); API-1 and API-2 are accepted (D-131, 2026-12-31).
- Status before 2026-12-31: Partial (re-checked 2026-12-15 on `task/t4-openapi-parity`; earlier report `docs/tracks/audit-partial.md`) — `docs/openapi.yaml` (50 paths, 63 operations) passes `docs/check-spec.py` with 11 `x-implemented` operations (Storefront API v1 `HTTP-05`..`HTTP-11`, channel actions `SC-21`, `requestShipment` `T-39`). Transcribed 2026-12-15 against the handlers: the Storefront API v1 notes now match `apps/web/src/app/api/storefront/v1/**` and `packages/db/src/storefront/idempotency.ts` (optional `Idempotency-Key` with `Idempotent-Replayed: true` on `createCart` and `addCartItem`, deliberately none on `updateCartItem` and `createCheckoutHandoff` per D-41; RL-STOREFRONT-API 429 with `Retry-After`, 401/403 token errors on the `storefrontToken` scheme; quantity at most 99, at most 50 initial items; the duplicate `parameters` key of `addCartItem` that silently dropped its `Idempotency-Key` parameter is merged); and the implemented order, payment-attempt and shipment state machines are component schemas `OrderStatus`, `PaymentAttemptRequestState`, `PaymentAttemptStatus` and `ShipmentStatus` with `x-state-machine` (from `TRANSITIONS`/`applyProviderTransition` in `packages/db/src/seller/commerce/orders.ts` and `order_status_guard` as last redefined in migration 0025; `payment_attempt` request state/status with `storeInstruction`, `markCreationOutcome`, `recordPaymentInquiry`; `SHIPMENT_STATUSES`, `fulfillment.ts` and `PARCEL_STATE_MAP`). `HTTP-12` hand-off exchange, `HTTP-17` AutoLaris callback, `HTTP-23` issue export, `HTTP-26` Mengantar webhook, `HTTP-27` referral link, `HTTP-32` checkout resume and the `HTTP-15` feeds were re-read and stay in the docs/09 "Operational handlers (not in OpenAPI)" row by that document's convention (named in `info.description`); whether any of them joins the `/api/v1` contract belongs to the API-1/API-2 acceptance. Still open: HTTP pagination of the Storefront product list and `Idempotency-Key` on Seller/Admin routes (unbuilt work; those surfaces have no HTTP routes), live provider callback/webhook schemas (external fact), owner acceptance of API-1/API-2 and the ADR-0001..0003 disposition under T-86 (owner decisions).
- Follow-up 2026-12-15 (`task/t16-product-list-pagination`): HTTP pagination of the Storefront product list is built and specified (`listStorefrontProducts` `limit`/`cursor`/`q`/`collection`, `PublicProductList.next_cursor`; T-16, D-47). `Idempotency-Key` on Seller/Admin routes stays open with those surfaces' HTTP routes.
- Follow-up 2026-12-15 (`task/t4-storefront-pages-bounded`): the `listStorefrontProducts` `x-implemented` note named `listPublishedProducts`, removed by D-51; it now names `listPublishedProductPage` (`packages/db/src/storefront/content.ts`). Storefront API behaviour unchanged; `docs/check-spec.py` PASS.
- Direction change 2026-11-15 (documents only): OpenAPI operations for seller provider accounts, bank transfer, digital access and the seller-run affiliate programme are written by the task that builds each (T-104 to T-113, T-115); `info.description` carries the direction note only (T-101).
- Primary requirement: PR-5
- Constraints: API-1, API-2, TD-3, SEC-4
- Dependencies: T-1, T-2
- Done when: accepted operations and schemas cover catalog, cart, checkout,
  orders, provider callbacks, pagination/errors/idempotency; OpenAPI validates
  with the repository-approved validator.

### T-5 — Decide payment and shipping account ownership
- Status: Done (closed 2026-12-31). The owner decided account ownership in D-27 (ADR-0013); T-105, T-106 and T-115 built it; D-79 put the gateway on hold; D-80 sets the rule for writes to a courier account. The provider proof that is left belongs to T-6.
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — PR-4, ADR-0006 and ADR-0007 are Accepted (D-20, D-21), and D-14/D-15/D-19/D-20/D-21/D-22 decide the unified Bukalaris-managed money and shipping boundary (`Bukalaris Kirim` / `Bukalaris Bayar`, Partner-managed Mengantar seller account per store with `platform_master` fallback and no `own_key`, COD/cashback release only when delivered AND reconciled, 72-hour payout destination hold, full-payable buyer refunds, and verify-by-pull AutoLaris callbacks). Implemented locally on fake adapters: immutable `order_financials`/`order_line_financials`/`shipment_cost`, append-only `ledger_entry`, four-eyes `reconciliation_batch`, `payout`, `refund`, `payout_control` and `pnpm verify:ledger` (`packages/db/src/ledger/ledger.ts:1`, `payouts.ts:1`, `reconciliation.ts:1`, `verify.ts:1`, T-37; `test/t37-ledger.test.ts`, `test/t37-payouts.test.ts`, `test/t37b-money.test.ts`, `test/t37b-review.test.ts`), Partner Mengantar provisioning/policy (`packages/db/src/shipping/accounts.ts:1`, `policy.ts:1`, T-48; `test/t48-accounts.test.ts`, `test/t48-orders.test.ts`), and AutoLaris payment attempts/callbacks (`packages/db/src/payments/attempts.ts:1`, `callback.ts:1`, T-49; `test/t49-payments.test.ts`). Still open before live money/dispatches: Q-1 AutoLaris commercial account & `courir_id: 1` profile approval, Q-17 legal review of holding seller COD funds, Mengantar Partner Secret rotation, `OPEN-F7` SPX free-return terms, `OPEN-F8` reconciliation fields, `OPEN-F9` Partner settlement/cashback sweep, and effective cashback/COD-fee rates (owner decision + external fact; no live transaction created).
- Direction change 2026-11-15 (documents only): decided by D-27 (ADR-0013): every store uses its own Mengantar and AutoLaris accounts, Mengantar is the only shipping aggregator (D-32) and AutoLaris is the payment gateway only. What remains open here is provider fact evidence, owned by T-105, T-106 and T-115.
- Primary requirement: PR-4
- Constraints: BILL-1, BILL-2, BILL-4, BILL-5, PRIV-3, Q-1, Q-2, ADR-0006
- Dependencies: Current provider account documentation and finance owner review
- Done when: finance owner records merchant/account ownership, fee disclosure,
  COD eligibility, order/payment/shipment lifecycle, reconciliation proof, and
  unknown-result policy; no live transaction is created by this task.

### T-6 — Create provider sandbox verification plan
- Status: Partial. The plan is per seller key (T-105, T-106, T-115, T-162), and opt-in sandbox specs exist (`apps/web/e2e/t105-sandbox.spec.ts`, `t115-sandbox.spec.ts`). Checked against the code on 2026-12-31.
- Left: one recorded Mengantar sandbox pass on a dedicated account. The AutoLaris half waits with the gateway (D-79).
- Closes when: an operator records the sandbox pass on the Owner console as in step 4 of `docs/RUNBOOK.md` "Opening the first store", with a sanitized result in `BUILD-LOG.md`; each write needs the owner's approval (D-80).
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — Mengantar: server-only client (`packages/db/src/shipping/mengantar/client.ts:86`) with 5 sanitized read calls recorded in `docs/tracks/shipping.md` and fixture tests in `test/shipping.test.ts`; T-48 added the mandatory Partner Secret rotation entry gate (`mengantarRotationRecorded` in `packages/db/src/shipping/mengantar/gate.ts:1`, enforced in `client.ts:1` and `partner.ts:1` before any network read/write; tested in `test/t48-accounts.test.ts`) in addition to `MENGANTAR_WRITE_ENABLED=1` (`client.ts:57-62`). AutoLaris: T-49 implemented the full local contract, domain-tagged HMAC callback `?cb=<reff>.<hmac128>` and verify-by-pull inquiry on `FakeAutoLaris` with live settlement locked off (`ADVICE_SETTLED = []` in `packages/db/src/payments/settings.ts:2`, `contract.ts:1`, `fake.ts:1`; 46 tests in `test/t49-payments.test.ts`, `e2e/t49.spec.ts`), and T-50 wired subscription-invoice attempts (`packages/db/src/billing/attempts.ts:1`, `test/t50-payments.test.ts`). Still open: rotating the exposed Mengantar Partner Secret (`MENGANTAR_PARTNER_SECRET_ROTATED_AT`, `MENGANTAR_PARTNER_OLD_SECRET_REVOKED=1`), owner approval and sanitized sandbox capture for Mengantar writes/Partner API (`MENGANTAR_WRITE_ENABLED=1`, `OPEN-F7`..`OPEN-F9`), and AutoLaris sandbox credentials/calls (Q-1, `/submit` expiry & `callback_url` confirmation, vendor `advice` status/amount fields; not verified against live AutoLaris — owner decision + external fact).
- Direction change 2026-11-15 (documents only): the sandbox plan is per seller key: origins are read from each provider's official documentation (D-31, OPEN-P7), AutoLaris has no IP allow-list (D-33, owner statement, proven by the first sandbox call), and opt-in sandbox runs belong to T-105, T-106 and T-115 with owner approval and a `secrets-env` test key.
- Primary requirement: PR-5
- Constraints: API-2, BILL-2, OBS-2, SEC-5, SEC-6
- Dependencies: T-5
- Done when: approved non-production, server-side test plan specifies a
  sanitized Mengantar estimate and AutoLaris creation/reconciliation evidence
  without credentials, orders, or production writes.

### T-7 — Define marketplace listing policy
- Status: Not accepted for development. No marketplace code or route exists; PR-6 is Proposed. Checked against the code on 2026-12-31.
- Entry criterion: the owner accepts PR-6 and answers Q-3 (money of a cart with several sellers).
- Status before 2026-12-31: Planned (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — later scope (`PR-6` Proposed in `docs/02-PRD.md:144`, `SA-04` `/admin/marketplace` Planned in `docs/04-SYSTEM-ARCHITECTURE.md:340`); no marketplace listing table, submission workflow or `SA-04` route exists in `apps/web` or `packages/db`. (T-52 added `affiliate_catalog` in `packages/db/src/affiliate/schema-affiliate.ts` for platform affiliate discovery under PR-28/ADR-0009, which hands off to single-store seller checkout and does not implement `bukalaris.com` marketplace listing or multi-seller checkout under Q-3; blocked on owner decision PR-6/Q-3 + unbuilt work.)
- Primary requirement: PR-6
- Constraints: DATA-3, IAM-3, BILL-3, UX-5
- Dependencies: T-3
- Done when: owner accepts listing eligibility, review states/reasons,
  takedown/appeal behavior, catalog sync ownership, and explicit prohibition of
  marketplace checkout before finance decision Q-3.

### T-8 — Define buyer account and affiliate data boundaries
- Status: Superseded (2026-10-27) — buyer identity, guest-to-account linking, recovery, privacy lifecycle and portal scope move to T-57/T-58 (ADR-0010, PR-7, IAM-4/IAM-14, DATA-12, PRIV-8). Affiliate attribution and no-PII affiliate reporting move to T-52–T-55 (ADR-0009). T-36 order-status links and T-43 per-store export/redaction remain separate completed/related work.
- Primary requirement: PR-7
- Constraints: DATA-4, IAM-4, PRIV-1, PRIV-2, UX-6
- Dependencies: T-1
- Done when: owner accepts guest-to-account linking, account recovery, data
  access/retention, affiliate attribution window, and no-PII affiliate view.

### T-9 — Design observability and security proof
- Status: Partial; live in production. Failure policy (T-90), webhook health (T-154), the checkout log line (T-152) and the screen for retention periods (T-208) were delivered after the last check. Checked against the code on 2026-12-31.
- Left: a real alert channel (only a fake `IssueAlertSink` exists in `packages/db/src/ops/console-issue-health.ts`), log lines for payment and shipment results, and the retention periods (Q-11).
- Closes when: the owner names the alert channel and one test alert arrives there; tests assert one terminal log line per payment and per shipment; `/admin/ops` shows a period for every log class.
- Status before 2026-12-31: Partial (re-checked 2026-10-28, corrected 2026-11-16 by T-122; report `docs/tracks/audit-partial.md`) — implemented locally: correlation id + `TRUST_PROXY_REQUEST_ID=1` (`apps/web/src/proxy.ts:21-23`), allowlisted JSON logs + `system_log` sink + expanded `scrubText` stripping 8+ digit NIK/NPWP/bank runs and 40+ char tokens (`packages/db/src/ops/ops.ts:17-50`, T-23/T-62/T-68), per-action allowlist audit redaction with canary guard (`packages/db/src/ops/console-redaction.ts:1`, `test/t62-audit.test.ts`), restricted `personal_data_access_event` via `withPersonalDataAccess` (`packages/db/src/ops/console-access.ts:1`), job lag/dead-letter/replay-audit queries and `scheduler_heartbeat` (`packages/db/src/ops/jobs/observability.ts:22-87`, `scheduler.ts:1`, `SA-36` `/admin/ops`, T-62/T-74; `test/scheduler.test.ts`, `test/jobs-hardening.test.ts`), owner-pinned catalog-checked `retention_purge` functions (`packages/db/src/ops/jobs/retention.ts:1`, `test/retention.test.ts`), 131-table RLS isolation registry with 96 `SECURITY DEFINER` function entries and negative tests (`packages/db/src/platform/isolation-registry.ts:53`, `test/rls.test.ts`, `test/rls-contract.test.ts`, T-59), capability grants/four-eyes/session-bound MFA (`packages/db/src/ops/capabilities.ts:1`, `test/capabilities.test.ts`, `test/capabilities-governance.test.ts`, T-60), per-surface host dispatch and cookies (`packages/db/src/platform/host.ts:210-423`, `test/host.test.ts`, `e2e/host-mode.spec.ts`, T-70), `mail_outbox` body purge and app-role revocation (`packages/db/src/ops/jobs/mail.ts:1`, `test/t73-mailer.test.ts`, T-73), and DB-backed rate limits (`RL-AUTOLARIS-CB`, `RL-PARTNER-MENGANTAR`, `RL-CLICK`, `RL-CODE`, `RL-ACCT-SEARCH`, `RL-ISSUE`, keyed phone fingerprints in `rate_limit.key`, T-45/T-48/T-49/T-52/T-57/T-63/T-68). Still open: external log/metric/alert sink and credentials (OBS-6), retention periods for log/audit/access/issue/signal/job classes (all purges OFF until owner sets periods), T-59 contract step & T-59b separate operator auth tables, and synthetic checks against a deployed sink (owner decision + external fact + unbuilt work). Closed since: shared DB storage for Better Auth `RL-LOGIN` (T-83, commit `e6ffd7c`, D-26) and session-bound CSRF tokens (DOM-6; T-82, commit `cc151b0`), both 2026-11-05.
- Primary requirement: PR-5
- Constraints: OBS-1, OBS-2, OBS-3, SEC-1 through SEC-7, NFR-4
- Dependencies: T-1, T-4
- Done when: accepted signal/audit/redaction/rate-limit contract has named
  owners, safe synthetic checks, and a tenant-isolation negative test plan.

### T-10 — Specify the two built-in storefront themes
- Status: Done (closed 2026-12-31). The two themes of this task were replaced by the three themes of T-218 (D-116) and the custom slots of T-224 (D-120); preview and publish came with D-56 and T-218; tests `t218-store-themes.test.ts`, `t218-wall.spec.ts`, `t10-theme-preview.spec.ts`.
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — both built-in themes (`responsive` default, `mobile` capped at 480 CSS px via `[data-theme="mobile"] .sf-shell` in `apps/web/src/app/globals.css:136-169` and container queries in `apps/web/src/app/(storefront)/s/[store]/(shop)/layout.tsx:22-59`) are implemented (T-24), extended with `/s/[store]/promo` (`SF-12`, T-46), and verified at 320px and 1440px desktop without horizontal overflow (`e2e/content.spec.ts:105-160` including keyboard `Tab`/`Enter` add-to-cart at lines 151-160, `e2e/purchase.spec.ts`, `e2e/t46.spec.ts`, and LP theme-independence in `e2e/landing.spec.ts`). Still open: theme preview before publish on `SC-10` `/seller/settings` (unbuilt work) and design-owner visual sign-off on `UI-5` in `docs/10-DESIGN-SYSTEM-WHITELABEL.md` (owner decision).
- Follow-up 2026-12-14 (`task/hardening-batch1`): `mobile-480` → `mobile` in `docs/openapi.yaml` (two enums) and `docs/09`; Playwright project `mobile-480` (480 px, purchase specs only) and `e2e/theme-mobile.spec.ts`: the full purchase path in the `mobile` theme at 320 px, 480 px and desktop with keyboard add-to-cart, a ≤ 480 px storefront shell and no horizontal scroll (9/9 runs green). Left: theme preview before publish on SC-10 (unbuilt) and the UI-5 design sign-off (owner).
- Follow-up 2026-12-16 (`task/t10-theme-preview`, D-56): theme preview before saving built: `/seller/settings/preview?theme=` (ARCH-5 SC-35), owner only, the store's real home in the chosen theme, `inert` frame, `noindex`; the public storefront reads no preview input (`e2e/t10-theme-preview.spec.ts`, mobile-320 + desktop, mutation table in `BUILD-LOG.md`). Left: the UI-5 design sign-off (owner); the preview draws the home with saved name and description only (D-56 item 6).
- Primary requirement: PR-8
- Constraints: UI-1, UI-3, UI-4, UI-5, UX-3, NFR-3
- Dependencies: T-1, T-3
- Done when: the existing design and UX contracts record inspected reference
  direction, theme selection and preview/publish states, content preservation,
  and exact responsive behavior; the responsive theme is explicitly the initial
  store/demo default and the mobile alternative is capped at 480 CSS px.
  The browser acceptance plan covers both themes at 320px, 480px, and a wide
  desktop viewport, including keyboard navigation and the buyer purchase path.

### T-11 — Specify MCP-enabled storefront landing-page builder
- Status: Not scheduled. Landing pages are built without MCP (T-42, T-212, T-217); PR-9 is accepted as a later milestone and no MCP code exists. Checked against the code on 2026-12-31.
- Entry criterion: the owner schedules the MCP builder and answers Q-9 (which parts of the order form a page may change).
- Status before 2026-12-31: Planned (re-checked 2026-10-28, test reference corrected 2026-11-16 by T-122; report `docs/tracks/audit-partial.md`) — T-42 delivered landing pages v1 (`SC-14`..`SC-16`, `SF-09` in `packages/db/src/storefront/landing.ts:1` and `apps/web/src/app/(storefront)/s/[store]/lp/[slug]/page.tsx:1` with typed blocks, compare-and-set draft revisions, immutable published pointers, and theme independence; `test/landing.test.ts`, `e2e/landing.spec.ts`), T-47 added demo seed LPs (`packages/db/src/demo/seed-demo.ts`, `test/t47-shipment-privacy.test.ts`), and T-52 wired affiliate attribution through `orderFromLanding` (`(storefront)/s/[store]/lp/actions.ts`; `e2e/t52.spec.ts` "the existing landing-page handoff keeps the seller and the attribution", server-side attribution in `test/t52-checkout.test.ts`). No drag-and-drop visual builder (Puck spike), free layout composition around a locked form, or MCP server/tool code exists (`UX-7` Proposed; blocked on owner decision Q-9 form/builder scope + unbuilt work, with T-20).
- Primary requirement: PR-9
- Constraints: ARCH-4, TD-4, API-3, UI-4, UI-6, UX-7, IAM-2, IAM-7, TEN-1
- Dependencies: T-1, T-3, T-10
- Done when: the existing technical, API, data, and UX contracts define MCP
  integration direction, official protocol/version references, authentication,
  operation schemas, composable content, store-owned page revisions, storefront
  routes/reserved slugs, private previews, publication permissions, conflict and
  retry handling, and actor audit records. Acceptance checks cover both themes,
  unchanged cart/checkout behavior, failed publish preserving live content,
  cross-tenant denial, and access revocation. Implementation phase is explicit;
  this future capability does not silently expand the Phase 1 release gate.
  Resolve the builder recommendation from the research in Technical Design
  against the actual stack. Define a dedicated Landing Page Builder feature,
  independent LP document/style ownership, and a mobile-first editor contract.
  Plan a focused Puck integration spike if React fits: touch/keyboard authoring,
  visual/MCP round-trip, saved revisions, public-render payload, and unchanged
  LP appearance/URL/cart after switching either storefront theme. Library choice
  remains proposed until these checks are executed. Include free LP composition
  around the planned locked form. Specify form types, protected fields/logic,
  allowed appearance changes, and identical protection for visual and MCP edits;
  do not treat a fixed section library as the accepted layout ceiling.

### T-12 — Maintain the system and page implementation map
- Evidence update (2026-11-04): ARCH-5 reconciled against the dirty tree over `2ddf5d2`; `pnpm map:check` passes with 102 route files, 124 current rows (117 implemented, including disabled/stub registrations). Every route has one exact-path owner. Guard mutation fixtures: 14 passed / 0 failed / 0 skipped, covering missing/phantom/ambiguous entries, planned-row concealment, duplicate IDs/owners, wrong URL, missing task/test/background locators and malformed tables. Existing worker registrations moved out of the future register; HTTP-23 duplicate and SA-17 ownership overlap removed. JOB-33 is an hourly disabled stub, not provider reconciliation; cleanup heartbeat remains absent. Structural/source evidence only, not a full symbol/runtime audit.
- Status: Done for `main` at `13f388f` (docs-scan, 2026-10-07) — ARCH-5 lists every route under `apps/web/src/app/**` and every background entry point exactly once with entry files, exported server operations, tables, capability, tests, task and status; retired/merged pages carry notes (AU-03, SA-01, SC-11, SC-20). Wave 4 rows flipped to Implemented and storefront paths moved to `s/[store]/(shop)/` at `c1adf27` (HTTP-16, JOB-07 added). Stays open as a maintenance rule ("How to keep this map current").
- Primary requirement: PR-10
- Constraints: ARCH-5, UX-8
- Dependencies: T-1, T-3
- Done when: every defined page has a stable ID and planned/implemented status;
  each developed page links to existing route/layout/component, service,
  schema/query, permission, test, and task owners at a checked code revision.
  Validate file links and route coverage against the actual repository; every
  page-changing task includes map maintenance. No placeholder claims code exists.

### T-13 — Specify Super Admin Log System and proof
- Status: Done via T-23 (merged 2026-10-07) — visible Log System nav entry, list/detail behind the `logs.read` grant, allowlisted filters, 24 h range cap, cursor paging, read audit, redaction before the sink, page/module mapping (`MODULE_MAP`), denied seller/operator-without-grant and DB-outage proof (`test/ops.test.ts`, `e2e/ops.spec.ts`). Open: stale/partial source states and retention (same-DB sink has no ingestion delay), external sink.
- Primary requirement: PR-11
- Constraints: OBS-5, UX-9, ARCH-5, IAM-1, IAM-5, NFR-4
- Dependencies: T-1, T-9, T-12
- Done when: existing UX/API/IAM/observability contracts define the visible
  button, restricted list/detail queries, safe projection, filters, correlation,
  page/module mapping, retention and query limits. Define synthetic sink-to-UI
  proof, denied access, redaction, and unavailable-source scenarios before
  implementation; do not treat a UI mockup as emitted-log evidence.

### T-14 — Specify concise product and advertising identity
- Status: Done for ids + aliases (merged 2026-10-07) — `catalog_id` from one sequence starting at 10000 on product and variant, immutable by trigger, string at every boundary (TS customType, Storefront API, `order_line.variant_catalog_id` snapshot); canonical storefront path by slug or catalog id with 308 from legacy db ids; slug aliases without chains. Open: feed export, OpenAPI field update, Meta item/group provider verification. Report `docs/tracks/catalog.md`. Main after wave-2a merges (2026-10-07): Vitest 104 passed, Playwright 56 passed + 2 skipped (every evidence step also asserts zero CSP violations).
- Primary requirement: PR-12
- Constraints: DATA-5, API-4, UX-10, ARCH-5, TEN-1
- Dependencies: T-1, T-3
- Done when: schema and API contracts define automatic numeric identity,
  string transport, slug defaults and redirects, concurrency/retry behavior,
  and duplicate/archive behavior. Freeze product/variant catalog granularity
  against current official Meta documentation; specify shared feed/Pixel/CAPI
  fixtures including LP paths and domain changes. Update SC-03 and SC-17 code
  locators when implemented; no tracking match is claimed without provider proof.

### T-15 — Specify per-seller custom-domain lifecycle
- Direction change 2026-11-14 (D-28, ADR-0014): the CNAME target is `cname.bukalaris.id` and native storefronts are `<store-slug>.bukalaris.id`; the provider choice and lifecycle stay here.
- Status: Built, live in production but switched off. Checked against the code on 2026-12-31.
- Left: the worker's token, the second proxy rule and `CUSTOM_DOMAIN_PROVIDER=cloudflare`. The fallback origin `cname.bukalaris.id` is active since 2026-12-31. Cost and quotas (Q-8) are open.
- Closes when: the owner approves the last steps of `docs/DEPLOY-COOLIFY.md` "Seller domains" and one real domain serves a store over HTTPS, stops after removal, and both results are in `BUILD-LOG.md`.
- Status before 2026-12-31: Built and merged (#91, migration `0055`), off until the owner sets the Cloudflare for SaaS zone and token (`docs/DEPLOY-COOLIFY.md`, "Seller domains"). SC-18, SA-19, the resolver, the provider adapter and the removal lease exist; tests `t15-domains`, `t15-domain-provider`, `t15-proxy`, browser `t15-domains`, `host-mode-t15-domain`. Proven on a fake provider only: no live hostname yet. Operating cost and quotas (Q-8) stay open
- Status before 2026-12-25: Planned (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — lifecycle and operation contracts drafted (API-6, UX-11) and hosting direction set to Vultr + Coolify + Cloudflare (DECISIONS D-23, not provisioned); T-70 implemented the reserved label `cname` (`RESERVED_HOST_LABEL_LIST` in `packages/db/src/platform/host.ts:20`) and the fail-closed `customDomainStore` resolver seam in `resolveHostSurface`/`dispatchHostPath` (`packages/db/src/platform/host.ts:135,173-181,249`, proven by `test/host.test.ts:138-165`), and T-62 reserved the dormant P2 `/admin/domains` (`SA-19`) route slot (`packages/db/src/ops/console-routes.ts:40`). No custom-domain table, DNS/TLS verification workflow, routing-version cache invalidation, or `SC-18`/`SA-19` page exists yet (blocked on owner decision Q-8 custom-domain/SaaS TLS contract + unbuilt work).
- Primary requirement: PR-13
- Constraints: DOM-1, DOM-2, DOM-3, UX-11, ARCH-5, TEN-2, SEC-3
- Dependencies: T-1, T-2
- Done when: choose the domain/TLS provider and verify its official contract;
  define DNS instructions, ownership/certificate states, primary switching,
  removal/reassignment, tenant/cache isolation, canonical/feed URL updates,
  and failure recovery. Cover both store themes and independent LPs; map SC-18
  to actual code and tests when implemented. No live DNS mutation is authorized
  by completing this planning task.
- Added assertions (second documentation pass): the proxy's custom-domain resolver (T-70 slice 5) is invalidated by bumping a routing version in the same transaction as every domain mutation (bind, verify, unbind, primary change), and `cname` is a reserved label (08 DOM-5). A test shows a verified domain served and an unbound one refused on the next request after the mutation.

## Planning handoff — 2026-09-18

Observed: The current deliverable remains a staged specification pack. No
Bukalaris application repository, installed stack, migrations, running pages,
or executable product checks have been established. The traceability checker
validates document structure only. T-14/T-15 are not complete, and no other task
is newly marked done by this planning pass.

Next dependency: T-1 establishes repository/stack truth before implementation.
Product decisions still required for the affected features (see PRD Q-6 through Q-11): catalog export
at product versus variant granularity; domain provider/hosting and apex support;
LP form type/protected fields. Existing architecture recommendations remain
proposals until reconciled with those decisions and implementation evidence.

### T-16 — Complete headless HTTP contract and consumer checks
- Status: Partial; live in production. 11 operations of the Storefront API are implemented. Checked against the code on 2026-12-31.
- Left: four operations exist only in the contract: `getStorefrontConfig`, `listStorefrontCollections`, `getStorefrontPage`, `getOrderOutcome`.
- Closes when: the four carry `x-implemented` in `docs/openapi.yaml`, have a route test with a denied foreign store, and `python3 docs/check-spec.py` passes; or the owner removes them from the first version.
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — Storefront API v1 subset (`HTTP-05`..`HTTP-11` in `apps/web/src/app/api/storefront/v1/**`) is implemented, annotated `x-implemented` in `docs/openapi.yaml` (schemas `PublicProductSummary`, `PublicProduct`, `PublicVariant` synced with `catalog_id`), and hardened by T-59 (`authenticateChannel` and `exchangeHandoff` in `packages/db/src/storefront/channels.ts:126-213` resolve stores on the app pool via `resolve_channel_store`/`resolve_handoff_store` in `platform/resolvers.ts:36,42` under `FORCE ROW LEVEL SECURITY`), T-70 (`dispatchHostPath` in `packages/db/src/platform/host.ts:315,327` restricts `/api/storefront/v1/**` to the `app` host and `/checkout/h/[code]` to the `checkout` host, and `checkout-handoffs/route.ts:14` uses `surfaceOriginsFromEnv(process.env).checkoutOrigin`), T-14 (`catalog_id` and `product_slug_alias` resolution in `packages/db/src/storefront/storefront.ts:36-62`), and T-30 (`assertCartHasRoom` 30-line cap in `storefront.ts:98`). Proven by `test/channels.test.ts`, `test/rls-contract.test.ts:127`, `test/host.test.ts:57,64`, and `e2e/channels.spec.ts`. Still open: the remaining proposed Storefront/Checkout/Channel HTTP endpoints in `docs/openapi.yaml` (unbuilt work); rate limiting, `Idempotency-Key` replay and product-list cursor pagination are closed by the follow-ups below (D-41, D-47).
- Follow-up 2026-12-14 (`task/storefront-api-hardening`): HTTP rate limiting (RL-STOREFRONT-API: 300 / min per channel, 20 failed tokens / 10 min per IP, after which further failed tokens get 429 while a valid token still passes, 429 + `Retry-After`) and optional `Idempotency-Key` replay on createCart and addCartItem (`storefront_idempotency`, migration `0031`, 24 h, cleanup purge) are built (D-41). Tests: `t16-storefront-api-guard.test.ts` (8, mutation-checked) and `e2e/t16-api-guard.spec.ts` (mutation-checked); independent review applied (W1 to W4). Still open: product-list cursor pagination, search and collection filtering, and the remaining proposed endpoints.
- Follow-up 2026-12-15 (`task/t16-product-list-pagination`): product-list cursor pagination, search and collection filtering built (D-47): `listPublishedProductPage` (`packages/db/src/storefront/content.ts`) pages by product id (`limit` 1..100, default 25, `cursor`, `next_cursor`), `q` reuses the SF-03 search match, `collection` narrows to a published collection (404 otherwise), bad query values are 400 `invalid_query`; `openapi.yaml` `listStorefrontProducts` and `PublicProductList` updated. Tests: `test/content.test.ts` "content: Storefront API product page (T-16)" (mutation-checked: `gt`→`gte` cursor, collection status filter removed, `>`→`>=` next cursor; each failed the test), `e2e/channels.spec.ts`. Still open: the remaining proposed endpoints (`getStorefrontConfig`, `listStorefrontCollections`, `getStorefrontPage`, `getOrderOutcome`).
- Follow-up 2026-12-15 (`task/t4-storefront-pages-bounded`): the storefront home (SF-01) and collection (SF-02) pages page through the same `listPublishedProductPage` (D-51): 24 products a page, the home newest first, the collection in its D-46 sort, both with an opaque cursor bound to the sort and the collection slug (keyset on sort key plus the public catalog id, so no database id in a storefront cursor, D-8; `newest` in exact microseconds; an index-usable `key >= K` bound beside the exact keyset); a refused or used-up cursor shows page one with a neutral `role="status"` notice, never an error page; `noindex, follow` on notice pages and re-sorted collections; plain next/first links (no JavaScript needed). `listPublishedProducts` removed. The Storefront API is unchanged (D-47 id cursor, no `sort` parameter). Independent review: no P1/P2, six P3 applied (index bound, newest-first home and no database id in cursors, noindex cases, fixed `SearchForm` ids and a neutral notice, collection 404 race, pager border left to a global fix). Tests: `test/content.test.ts` "content: storefront product pages (SF-01/SF-02, D-51)" and `e2e/t4-storefront-pages.spec.ts` (mobile-320 + desktop), every invariant mutation-checked (`BUILD-LOG.md`).
- Follow-up 2026-12-15 (`task/t4-storefront-pages-bounded`, same PR): storefront pages no longer inherit the platform's `<title>` "Bukalaris" and description. The shop layout's `generateMetadata` gives every storefront page the store's name, and the store's own description or none. The promo hub's discounted list is ordered by catalog id: it had `LIMIT 100` and no `ORDER BY`. Tests: `e2e/t4-storefront-pages.spec.ts` "metadata: …" and `test/t46-promotions.test.ts` "SF-01: the discounted list …", each mutation-checked (`BUILD-LOG.md`).
- Primary requirement: PR-14
- Constraints: API-7, ARCH-6, TEN-1, SEC-9
- Dependencies: T-1, T-4
- Done when: OpenAPI validates; every initial workflow has a schema or explicit
  owned gap; real route/auth adapters conform; negative access and replay checks
  pass in the repository. Headless flow uses T-19's platform checkout contract.

### T-17 — Resolve operator identity and membership
- Status: Partial; live in production. Sign-in per surface, MFA and recovery are built (T-22, T-70, T-83, T-128, T-129). Checked against the code on 2026-12-31.
- Left: the separate operator identity tables with staff invitation (T-59b), today done with `bootstrap:console` or an existing account.
- Closes when: T-59 is Done and `pnpm --filter @bukalaris/db test t63-staff.test.ts` covers inviting and removing a staff member.
- Status before 2026-12-31: Partial (re-checked 2026-10-28, corrected 2026-11-16 by T-122; report `docs/tracks/audit-partial.md`) — PR-15 is Accepted (D-21), ADR-0004/ADR-0008/ADR-0011 are Accepted (D-1, D-20, D-21); implemented locally: per-surface Better Auth instances (`local`, `owner`, `seller`, `affiliate`, `buyer`) with distinct secrets, exact `trustedOrigins`, and host-only `__Host-bl_owner`/`__Host-bl_seller`/`__Host-bl_aff`/`__Host-bl_buyer` cookies (`apps/web/src/lib/auth.ts:25-154`, `packages/db/src/platform/host.ts:210-222`, T-70; `test/host.test.ts`, `e2e/host-mode.spec.ts:132-200`), session-bound MFA (`session_mfa` hook in `auth.ts:128-133` and `operator()` gate in `apps/web/src/lib/context.ts`, T-60), platform capability grants, four-eyes `approval_request`, single-use step-up proofs, deterministic `FOR UPDATE` last-holder protection and immediate session revocation on grant/revoke (`packages/db/src/ops/capabilities*.ts`, T-60; `test/capabilities.test.ts`, `test/capabilities-governance.test.ts`, `e2e/capabilities.spec.ts`), Owner console staff/account governance `SA-23`/`SA-24`/`SA-38`/`SA-39`, atomic staff deactivation (`platform_operator.deactivated_at`), identity suspension (`user.suspended_at`), four-eyes MFA reset and `AU-06` support recovery (`packages/db/src/ops/accounts-governance*.ts`, T-63; `test/t63-accounts.test.ts`, `test/t63-staff.test.ts`, `e2e/t63.spec.ts`), plus `AU-01`..`AU-05` and `SC-19` (`test/lifecycle.test.ts`, `test/accounts.test.ts`, `e2e/accounts.spec.ts`). Still open: T-59b separate `restricted` operator identity tables with their own Better Auth schema and staff invitation/account-creation UI on `SA-38` (decided in D-20 item 6) (unbuilt work). Closed since: AU-05 MFA self-service by T-17 on 2026-12-15 (QR enrolment, backup-code regeneration and switch-off with password + second factor, staff identities cannot switch off, native HTTP routes closed, `RL-MFA-MANAGE`, audit and e-mail notice; D-43; `(identity)/account/security/{actions.ts,mfa-manage.tsx}`, `lib/auth.ts` `before` hook; `e2e/t17.spec.ts`, `test/t63-staff.test.ts`; BUILD-LOG 2026-12-15). Better Auth sign-in/recovery rate limits moved from in-memory to shared DB storage across replicas (`RL-LOGIN`) by T-83 (commit `e6ffd7c`, D-26, 2026-11-05).
- Primary requirement: PR-14
- Constraints: PR-15, IAM-6, IAM-8, IAM-9, TEN-1, SEC-9
- Dependencies: T-1, T-3
- Done when: auth provider and PR-15 policy are accepted; login/recovery/store
  context/member workflows map AU-01 through AU-03 and SC-19/SC-20 to actual code
  and checks proving last-owner protection, revocation, expiry and denied access.

### T-18 — Establish release, data migration and recovery proof
- Status: Done for local scope (2026-10-07) — `pnpm verify`, `pnpm verify:docker`, CI workflow file (executed on every PR since 2026-11-16; actions pinned to verified full commit SHAs since 2026-12-16), backup + restore rehearsal scripts, media volume, `docs/RUNBOOK.md`. Staging/telemetry/restore-on-target evidence remains for deployment. Report `docs/tracks/release.md`.
- Primary requirement: PR-14
- Constraints: DEL-1, DEL-2, DEL-3, DR-1, DR-2, SEC-12, NFR-1 through NFR-5
- Dependencies: T-1, T-9, T-12, T-16, T-17, T-19
- Done when: actual repository scripts cover the verification plan in Delivery;
  staging critical-path, telemetry, DB migration and isolated restore evidence
  is recorded at a known revision; provider/finance/privacy gaps have owners
  and are resolved before the affected paths go live. No release occurs by implication.
- Added assertions (second documentation pass): offsite dumps are encrypted client-side before upload (OPEN, recommended, not decided; 14) and keep owners and ACLs; the provisional availability, RPO and RTO numbers in 14 are OPEN (recommended, not decided). After T-70 the synthetic probe is host-aware per OBS-6 and no longer tests path-mode URLs. The restore rehearsal asserts grants per role and replays erasure records (SEC-23; checked in T-59).

### T-19 — Deliver external storefront channel and hosted checkout contract
- Status: Done; live in production. Channels, tokens, hand-off and return are built. D-128: a cart handed off before a revocation can still be ordered (`packages/db/test/channels.test.ts`, 2026-12-31).
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — channel registration (`SC-21` `/seller/channels` in `apps/web/src/app/(seller)/seller/channels/page.tsx:1`), `blsk_<prefix>_<secret>` hashed tokens, one-use 10-minute checkout handoff (`HTTP-11`/`HTTP-12`, `SF-10` `/checkout/h/invalid`), and allowlisted post-checkout return links (`channelReturnTarget` in `packages/db/src/storefront/channels.ts:216-235`) are implemented and hardened by T-59 (`resolve_channel_store` and `resolve_handoff_store` on the app pool under `FORCE ROW LEVEL SECURITY` in `packages/db/src/platform/resolvers.ts:36,42` and `isolation-registry.ts:73-74`) and T-70 (separate checkout origin `surfaceOriginsFromEnv(process.env).checkoutOrigin` in `apps/web/src/app/api/storefront/v1/carts/[cartId]/checkout-handoffs/route.ts:14` and DOM-5 host dispatch in `packages/db/src/platform/host.ts:326-331`). Proven by `test/channels.test.ts`, `test/rls-contract.test.ts`, `test/host.test.ts`, `e2e/channels.spec.ts`, and `e2e/host-mode.spec.ts`. Still open: IAM-11 policy on whether revoking a channel invalidates an already-exchanged checkout cookie session (owner decision); Storefront API / handoff HTTP rate limiting is built and `Idempotency-Key` replay on `createCheckoutHandoff` is decided against (follow-up below, D-41).
- Follow-up 2026-12-14 (`task/storefront-api-hardening`): Storefront API and handoff rate limiting are built (RL-STOREFRONT-API, see T-16). `Idempotency-Key` replay on createCheckoutHandoff is decided against (D-41 item 2: the code is stored only as a hash; a retry mints a new one-use code). Still open: the IAM-11 revocation policy (owner decision).
- Primary requirement: PR-16
- Constraints: ARCH-7, API-8, IAM-11, DOM-4, SEC-13, UX-12, UI-10
- Dependencies: T-1, T-2, T-4, T-5
- Done when: validate proposed token/handoff/session API; verify the proposed checkout origin,
  auth adapter and token/session lifetimes; demonstrate an independent test
  storefront using the API and server-only token through cart, one-use handoff,
  standalone /checkout, platform outcome and registered return. Prove revoked
  tokens, foreign carts, expired/replayed handoffs, duplicate submit and no theme
  leakage. Link SC-21/SF-07/SF-08 to actual files and executed checks.

### T-20 — Specify and verify MCP catalog/content operations
- Status: Not scheduled. PR-17 is accepted as a later milestone; no MCP code exists. Checked against the code on 2026-12-31.
- Entry criterion: the owner schedules PR-17, and API-9 and IAM-12 are accepted.
- Status before 2026-12-31: Planned (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — future milestone; documentation boundary defined (`PR-17`, `TD-6`, `DATA-6`, `API-9`, `IAM-12`, `UX-13` Proposed in `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md:334`). Core store-scoped catalog, content, revision and audit services exist in T-51 bounded contexts under T-59 `FORCE ROW LEVEL SECURITY` (`packages/db/src/seller/commerce/catalog.ts`, `packages/db/src/storefront/content.ts`, `landing.ts`), but zero MCP server, SDK, tool schema, scoped connector grant or `UX-13` review/revoke UI exists in `apps/web` or `packages/db` (blocked on owner decision for MCP milestone/protocol pin + unbuilt work, and T-11 before LP tools).
- Primary requirement: PR-17
- Constraints: TD-6, DATA-6, API-9, IAM-12, UX-13, TEN-1, SEC-9
- Dependencies: T-1, T-3, T-4, T-17; T-11 before enabling LP tools
- Done when: pin verified protocol/SDK and tool schemas; implement core-backed
  read/draft/preview/publish operations with scoped grants and revision-bound
  human approval. Prove denied foreign access, revocation, conflict, replay,
  partial batch recovery and protected price/stock/customer fields with runnable
  tests. Show the review/revoke journey in Seller Admin and link audit evidence.

## Stack planning update — 2026-09-25

Superseded in part (2026-10-27): the `bos` host and the Astro public-rendering recommendation in the next paragraph are replaced by ADR-0008 (one Next.js application; `owner` for the Owner console, `app` for Seller Admin) and DECISIONS D-2. The paragraph is kept as dated history.

Decision: Next.js, TypeScript, shadcn/ui and Tailwind CSS are selected. The operator
and seller admin domains were fixed then (as Bos and Tenant Admin). Architecture recommends Astro public rendering,
Next.js checkout and PostgreSQL/Drizzle. T-1 must establish compatible pinned
versions and the actual repository; a specification is not an installed stack.
No implementation task is marked complete by this update.


## M1 implementation evidence — 2026-10-06 (final round, after REVIEW R-7..R-11)

Revision: no commit exists yet (owner approves the first commit). Evidence is
for the uncommitted working tree; code fingerprint
`f64e666598bef5ac` = first 16 hex of `sha256` over the sorted `sha256sum` of
untracked, non-ignored files under `apps/`, `packages/` and the root build
files. Full log of each phase: `BUILD-LOG.md`.

| Command (repo root) | Result |
|---|---|
| `pnpm install --frozen-lockfile` | exit 0 |
| `pnpm db:migrate && pnpm db:seed` (fresh dev DB) | exit 0 |
| `pnpm lint` | exit 0 (ESLint, apps/web) |
| `pnpm typecheck` | exit 0 (db: tsc; web: next typegen + tsc) |
| `pnpm test` | exit 0 — 3 files, 22 tests, against compose Postgres `bukalaris_test` |
| `pnpm build` | exit 0 — Next.js 16.3.8 standalone, 16 routes + proxy |
| `pnpm e2e` | exit 0 — 10 Playwright tests (320px and 1440px) against the standalone server and `bukalaris_e2e`; screenshots in `docs/evidence/m1/` |
| `docker build -f apps/web/Dockerfile -t bukalaris-web:m1 .` | exit 0 — 301 MB, user `app`; on the compose network `/api/health` 200, Docker HEALTHCHECK `healthy` |
| `docker build -f apps/web/Dockerfile --target migrate -t bukalaris-migrate:m1 .` | exit 0 — 273 MB (was 1.84 GB); fresh DB "migrations applied", re-run exit 0 |
| `cd docs && python3 check-spec.py` | PASS |

Invariants proven by integration tests (`packages/db/test/`):
cross-tenant read and write denial (service and FK level), membership-checked
store selection, host parsing; checkout price/total tampering rejected and
server-derived totals; idempotent sequential and concurrent duplicate submit;
different payload with the same key rejected; no oversell under 12 parallel
checkouts on stock 3; whole-order rollback on one short line; payment
instruction after commit and explicit pending state on provider failure;
suspended store blocked for storefront, checkout and seller admin with audit;
last-owner protection including concurrent mutual removal; staff denied
member management; seller with a suspended preferred store falls back to an
active membership (suspended only when all are).

Browser evidence (`apps/web/e2e/`): seller product create (+ cross-store 404),
storefront → cart → checkout → confirmation (tampered hidden total ignored,
confirmation 404 without the buyer cookie), Super Admin suspend/reactivate,
seller denied Super Admin; carts of two stores coexist and checkout uses the
selected store's cart; no horizontal overflow at 320px.

Not verified / not implemented: real providers (fakes only, no network),
RLS, recovery/invitation/MFA, external storefront channel and handoff, custom
domains, LP/MCP, Log System, deployment.

## M2 task queue — 2026-10-06

Authorization: Paduka Ongki authorized M2 implementation on 2026-10-06 (tracks
orders, accounts, ops, content; parallel worktrees, local only, no deploy).
PR-1, PR-2, PR-4 and PR-15 are still `Proposed` in 02-PRD.md: implementation is
authorized, product acceptance stays an owner decision after evidence review.
Execution: branch `m2/<track>` per worktree (AGENTS.md "Parallel tracks");
the orchestrator merges, consolidates migrations and records evidence here.

### T-21 — Seller order operations and inventory
- Status: Done (merged to main 2026-10-06) — `packages/db/src/orders.ts`, `schema-orders.ts`; `apps/web/src/app/seller/{orders,inventory}/**` (since T-51: `packages/db/src/seller/commerce/{orders,schema-orders}.ts`, `apps/web/src/app/(seller)/seller/{orders,inventory}/**`). Evidence: orchestrator re-run on the branch — lint/typecheck/build exit 0, Vitest 34 passed (12 new in `test/orders.test.ts`: cross-store denial, 6×5 transition matrix, concurrent cancels restock once, 12 concurrent decrements on stock 5 → 5 succeed), Playwright 14 passed (`e2e/orders.spec.ts`, 320px + desktop). Q-10 defaults: manual "mark paid" for transfer only; cancel only before shipping (no returns/refunds); shipping requires a tracking number. Report: `docs/tracks/orders.md`.
- Primary requirement: PR-2
- Constraints: PR-4, NFR-2, TEN-1, IAM-8, DATA-2, Q-10
- Dependencies: T-1, T-19
- Done when: `/seller/orders`, `/seller/orders/[id]` and `/seller/inventory`
  exist; status transitions are validated server-side and audited; cancel
  restocks exactly once under concurrent requests; stock adjustments are atomic
  and never negative; Vitest proves cross-store denial for every new read and
  write and Playwright covers the order lifecycle at 320px and desktop.

### T-22 — Account recovery, member invitations and operator MFA
- Status: Done (merged 2026-10-07) — dev mail outbox, recovery without enumeration, hashed single-use invitations with atomic account creation, session revocation on orphaned removal, operator TOTP enforced before /admin. Open: real email provider, MFA disable/regenerate UI, QR code. Report `docs/tracks/accounts.md`. Integration evidence on `main` (2026-10-07): Vitest 88 passed, Playwright 41 passed + 1 skipped after merging all wave-1 branches.
- Primary requirement: PR-15
- Constraints: IAM-5, IAM-8, IAM-9, NFR-4, SEC-1
- Dependencies: T-17
- Done when: recovery does not reveal account existence; invitations are
  hashed, expiring, single-use, store-bound and role-bounded; operators cannot
  open `/admin` without verified TOTP; removed members lose access on the next
  request; tests and e2e prove each denial case.

### T-23 — Correlation, structured logs, Log System and error pages
- Status: Done (merged 2026-10-07) — correlation id, allowlisted JSON logs, `system_log` sink, Log System list/detail behind `logs.read` grant with access audit, error pages with request id, `/api/ready`; DB-outage proof in `e2e/ops.spec.ts`. Open: external sink/alerting, retention job, inbound request-id trust (T-29). Report `docs/tracks/ops.md`. Integration evidence on `main` (2026-10-07): Vitest 88 passed, Playwright 41 passed + 1 skipped after merging all wave-1 branches.
- Primary requirement: PR-11
- Constraints: OBS-5, UX-9, IAM-1, NFR-4, NFR-5, SEC-10
- Dependencies: T-13
- Done when: requests carry a validated correlation id; sanitized events reach
  the Log System list/detail behind `logs.read`; empty and unavailable sources
  are distinct; a DB outage renders a friendly error page with the request id;
  `/api/ready` reports DB readiness.

### T-24 — Store settings and the two storefront themes
- Status: Done (merged 2026-10-07) — store settings and `responsive`/`mobile` (480px) themes via container queries; no overflow at 320px asserted. Report `docs/tracks/content.md`. Integration evidence on `main` (2026-10-07): Vitest 88 passed, Playwright 41 passed + 1 skipped after merging all wave-1 branches.
- Primary requirement: PR-8
- Constraints: UI-1, UI-3, UX-3, NFR-3, TEN-1
- Dependencies: T-10
- Done when: owners edit store profile and choose `responsive` (default) or
  `mobile` (≤480px); both themes render home, collection, product, cart,
  search and pages with no horizontal overflow at 320px; checkout is unchanged
  by the theme.

### T-25 — Collections, CMS pages, search and product media
- Status: Done (merged 2026-10-07) — collections, CMS pages (safe markdown-lite), search, product media with content sniffing and path-confined storage. Integration evidence on `main` (2026-10-07): Vitest 88 passed, Playwright 41 passed + 1 skipped after merging all wave-1 branches. Resizing done 2026-12-15 (backlog A2, D-54, `task/t25-image-variants`): each upload is re-encoded once by sharp into WebP at 320–1920 px (never enlarged) and one JPEG at the top width; the original and its EXIF/GPS, XMP and ICC data are not kept; a 2^26-pixel cap from the header and in libvips; the owner and count are checked before the render; `srcset`/`sizes` on the storefront, landing pages and seller list; `/_next/image` is off. A 2^24-pixel cap for progressive or interlaced files and a bounded render line (8 places, 2 per store) came from the independent review. Evidence in `BUILD-LOG.md`: `test/t25-media-variants.test.ts`, mutation table M1–M22 and E1–E2, `e2e/t25-images.spec.ts` (mobile-320, desktop, plus a host-mode check), `pnpm verify:docker` with sharp's musl build. Not rerun after the review fixes: `verify:docker` (no Dockerfile or dependency change) and the other e2e specs. Open: object storage; buyer transfer proofs (T-113) still keep their EXIF/GPS.
- Primary requirement: PR-2
- Constraints: DATA-6, TEN-5, SEC-2, SEC-8, NFR-3
- Dependencies: T-24
- Done when: collections, pages and media are store-scoped with same-store
  constraints; uploads are validated by content; unpublished content is hidden;
  storefront search returns only the store's published products.

### T-26 — Super Admin store detail and creation
- Status: Done (merged 2026-10-07) — `/admin/stores/new` (existing owner email) and `/admin/stores/[id]`. Integration evidence on `main` (2026-10-07): Vitest 88 passed, Playwright 41 passed + 1 skipped after merging all wave-1 branches.
- Primary requirement: PR-1
- Constraints: IAM-5, UX-1
- Dependencies: T-3
- Done when: an operator creates a store with an existing owner account and
  sees status, counts and recent audit on `/admin/stores/[id]`; sellers are denied.

### T-27 — Database-enforced tenant isolation
- Status: Done (merged 2026-10-07) — roles bukalaris_owner/app/platform (bootstrap `packages/db/docker/05-roles.sql`, `scripts/db-roles.sh`), hand-written `0007_rls.sql`: `app_store_id()` + ENABLE/FORCE `tenant_isolation` on 26 tables, least-privilege grants; `withStore` sets `app.store_id` transaction-locally; cross-store resolvers on the platform pool; import-boundary test. Evidence on `main` (`0a3cfd8`): Vitest 137 passed under `bukalaris_app` (8 in `test/rls.test.ts`), Playwright 72 passed + 2 skipped, `verify:docker` policies=26, restore rehearsal rls_ok=yes (26/26 policies, app role 0 rows without context, 3/3 with). Report `docs/tracks/rls.md`.
- Primary requirement: PR-2
- Constraints: NFR-1, TEN-3, DATA-1, TD-2, DECISIONS D-4
- Dependencies: T-21, T-22, T-23, T-25
- Done when: the app runs as a non-owner role with RLS on every store-owned
  table, store context set per transaction inside the scope helpers, migrations
  run as the owner role, and the whole integration suite passes under the
  runtime role, including a test that a missing store context returns no rows.

### T-28 — Seller and Super Admin UI consistency pass
- Status: Done (merged 2026-10-07) — shared AdminShell (skip link, nav scrolling inside the header at 320px, aria-current), PageHeader/EmptyState/StatusBadge with Indonesian labels for every status, WIB dates, confirm dialogs on destructive actions, loading/error states only where no redirect/notFound sits below, data tables scroll inside their container; `e2e/ui.spec.ts` captures every seller/admin page at 320px and desktop. Open: dark mode not rendered, field-level server error mapping, `/seller/marketing` predates the shell patterns. Report `docs/tracks/ui.md`. Main after wave-2b merges (2026-10-07): Vitest 129 passed, Playwright 72 passed + 2 skipped (CSP guard on every evidence step).
- Follow-up 2026-12-15 (`task/ui-polish-outline-members`): links styled with `buttonVariants()` outside `<Button>` (52 places: pagers, empty-state actions, filters, the 404 and error pages, the storefront sort "Terapkan") rendered the outline variant with no visible border: the base `border-transparent` and the variant's `border-border` both stayed in the class list and the stylesheet order picked the transparent one. `buttonVariants` now merges its classes with `cn`, as `<Button>` does; `e2e/ops.spec.ts` asserts that the 404 page's outline link has a visible border. The seller members table shows the name over the e-mail in one "Anggota" column, so at 320 px the e-mail no longer wraps every few characters and the role form stays in view. The pending invitations table moves role, status and expiry into one column with "Batalkan", which five columns had pushed out of view (`e2e/accounts.spec.ts` checks both at 320 px; evidence `40-members-invites` at desktop and mobile-320).
- Primary requirement: PR-2
- Constraints: NFR-3, UX-2, UI-1
- Dependencies: T-21, T-22, T-23, T-25, T-26
- Done when: every seller/admin page passes an impeccable critique-and-polish
  pass and browser evidence at 320px and desktop with keyboard paths, focus
  states and empty/error states recorded in docs/evidence.

## M2 gap-analysis tasks — 2026-10-06

Source: business/security/system review recorded in 02-PRD.md "Business model
and growth loop" (PR-18..PR-22, Q-12..Q-16, all Proposed — no tasks until the
owner accepts them) and 12-SECURITY-ARCHITECTURE.md SEC-14..SEC-19 (observed
findings, tasks below).

### T-29 — Security headers and production dependency hygiene
- Status: Done (merged 2026-10-07) — nonce CSP with strict-dynamic, frame-ancestors none, nosniff/Referrer/Permissions, HSTS only on HTTPS with `ENABLE_HSTS=1`, no X-Powered-By; shadcn CLI moved to devDependencies (`pnpm audit --prod`: 1 moderate left, unreachable at runtime); inbound request id trusted only with `TRUST_PROXY_REQUEST_ID=1`. Report `docs/tracks/hardening.md`. Main after wave-2a merges (2026-10-07): Vitest 104 passed, Playwright 56 passed + 2 skipped (every evidence step also asserts zero CSP violations).
- Follow-up 2026-12-15 (`task/notice-signed-error`, D-53, SEC-29): `?error=` notices are sealed by `withError` and verified by `Notice` and the landing renderer, so a crafted link shows one fixed line instead of its own text. Tests: `packages/db/test/notice-token.test.ts` (forged, altered, moved expiry, another key, expired, malformed, the code-point cap; a scan that refuses a handler writing `?error=` itself); `e2e/security-headers.spec.ts` (a crafted `/login?error=`); `e2e/host-mode.spec.ts` (the landing refusal's sealed notice shows its own text, a crafted one the fixed line). Review round (independent security review, BUILD-LOG "Review round"): `e2e/auth-csrf.spec.ts` decodes the sealed message instead of reading it from the URL; the two checkout refusals no longer name the seller's product or variant title (`test/checkout.test.ts`); `/admin/billing` and its invoice page echo `?requested=` only as digits and `?invoice=` only as a UUID (`e2e/t50.spec.ts`); the writer scan also refuses concatenation, `URLSearchParams` pairs, `.set`/`.append` with any quote and `.mts`/`.mjs`/`.js` writers; `e2e/host-mode.spec.ts` asserts the exact refusal text; `withError` keeps a `#fragment` after the query (`noticeHref`); the server refuses to serve without a notice key base. Open: the affiliate verify page and its e-mail show the applicant's chosen `displayName`; a fixed message can still be moved to another page or host (D-53 "Revisit when").
- Primary requirement: PR-16
- Constraints: SEC-9, SEC-13, SEC-14, SEC-15
- Dependencies: T-23, T-25
- Done when: responses carry CSP (with nonces or a documented allowance),
  `frame-ancestors 'none'` on admin and checkout, HSTS in production,
  nosniff, Referrer-Policy and Permissions-Policy, and no `X-Powered-By`; a
  test asserts the headers on admin, storefront and checkout; build-only
  tooling (shadcn CLI) is a devDependency and `pnpm audit --prod` reports no
  high or critical advisory, or each remaining one is recorded with reachability.

### T-30 — Checkout and cart abuse controls
- Status: Done (merged 2026-10-07) — Postgres fixed-window limits (order 60/10 min per IP, 5/min per cart, 10/10 min per phone; cart 300/10 min per IP, 60/10 min per cart), 30-line cart cap, `pnpm --filter @bukalaris/db cleanup` for carts idle > `CART_IDLE_HOURS` (168). Open: IP dimension skipped without a trusted proxy header; cap is check-then-insert. Report `docs/tracks/checkout2.md`. Main after wave-2a merges (2026-10-07): Vitest 104 passed, Playwright 56 passed + 2 skipped (every evidence step also asserts zero CSP violations).
- Primary requirement: PR-4
- Constraints: SEC-16, NFR-1, NFR-5, Q-10, UX-4
- Dependencies: T-21
- Done when: order submission and cart mutation are rate limited per client
  network signal and per cart/phone with a retryable, user-readable response;
  a cart is capped (lines and quantity); carts idle beyond a configured age are
  deleted by a scheduled job without touching checked-out carts; tests prove
  limits, caps and cleanup boundaries.

### T-31 — Audit catalog and price changes
- Status: Done (merged 2026-10-07) — `catalog_audit` rows in the same transaction for product/variant create/update incl. price, stock, status; history panel on the product page. Main after wave-2a merges (2026-10-07): Vitest 104 passed, Playwright 56 passed + 2 skipped (every evidence step also asserts zero CSP violations).
- Primary requirement: PR-2
- Constraints: SEC-17, IAM-5
- Dependencies: T-1
- Done when: product and variant create/update/price/stock-field changes write
  an audit row (actor, store, object, before/after of price and status) in the
  same transaction; a seller-visible history on the product page; tests prove
  rows exist and are store-scoped.

### T-32 — Durable outbox and worker for post-commit side effects
- Status: Done (merged 2026-10-07) — `job` outbox, `FOR UPDATE SKIP LOCKED` claims with leases, backoff, worker process with LISTEN wake-up and graceful stop; payment instruction moved onto it. Deployment of the worker (same image, `node packages/db/src/worker.ts`) is pending in the deploy plan. Report `docs/tracks/jobs.md`. Integration evidence on `main` (2026-10-07): Vitest 88 passed, Playwright 41 passed + 1 skipped after merging all wave-1 branches.
- Primary requirement: PR-5
- Constraints: SEC-18, TD-3, NFR-2, NFR-5, ARCH-6
- Dependencies: T-21, T-23
- Done when: business writes enqueue side effects in the same transaction;
  a separate worker process (same image, different command) claims jobs with
  `FOR UPDATE SKIP LOCKED`, retries with backoff and idempotency keys, and
  records terminal failures; the payment-instruction call moves onto it;
  crash-in-the-middle and duplicate-claim tests pass.

### T-33 — Buyer personal-data lifecycle
- Status: Partial; live in production. Inventory, export and redaction are built (T-43, T-47, T-141, T-142, T-155). Checked against the code on 2026-12-31.
- Left: the retention period for buyer data (Q-11; the job stays off while `BUYER_DATA_RETENTION_DAYS` is empty) and whether erasures get a journal outside the database (O13).
- Closes when: the owner or privacy adviser records both answers in `docs/DECISIONS.md`, and the cleanup run on staging with the period set reports the redacted orders.
- Status before 2026-12-31: Partial (re-checked 2026-10-28; report `docs/tracks/audit-partial.md`) — PR-4 is Accepted (D-21); the previous `shipment` inventory gap and the `D-10` `mail_outbox` app-role `UPDATE` ceiling are both closed: T-47 added `shipment.{tracking_history,provider_status,last_error}` to `BUYER_DATA_INVENTORY`, `exportBuyerData` and `redactOrders` (`packages/db/src/seller/commerce/privacy.ts:72-74`, `docs/13-COMPLIANCE-PRIVACY.md:73,97`), stripped new tracking polls on redacted orders (`packages/db/src/shipping/fulfillment.ts` `applyTracking`), and guarded `purchasePayload` in `packages/db/src/storefront/signals.ts` against hashing `[dihapus]` (`test/t47-shipment-privacy.test.ts`, 17 tests); T-45 added `checkout_session` to the inventory, export, redaction (`redactCheckoutSessions`, `SC-24`) and 30-day `cleanup.ts` purge (`privacy.ts:76-79`, `test/t45-abandoned.test.ts`); T-73 revoked all `bukalaris_app` privileges on `mail_outbox` and moved mail export/redaction to the store-bound `SECURITY DEFINER` functions `mail_privacy_export` and `mail_privacy_redact` (`packages/db/src/platform/isolation-registry.ts:194,348-349`, `test/t73-mailer.test.ts`); T-57 classified global `buyer*` tables as `handling: "global"` and keyed `rate_limit.key` phone lookups with `KEYRING_BUYER_FINGERPRINT` (`privacy.ts:85,97-102`, `test/t57-buyer.test.ts`). Still open: privacy-owner decision on `BUYER_DATA_RETENTION_DAYS` (Q-11; `redactStaleOrders` in `cleanup.ts` is implemented and tested in `test/privacy.test.ts` but stays off until set — owner decision), where erasures made after the restored dump live when the source database is lost (SEC-23/PRIV-4/DR-1 restore rule 2 require the replay but no document names a journal outside the database, so none is built; a real-disaster restore brings back every erasure made since the dump it restores, one dump interval at best (RPO 1 h under D-19) and longer when an older dump is the newest usable one; the replay then fails unless `--source-lost` acknowledges the loss — owner decision: an external append-only erasure journal, WAL archiving (DR-1 option C) or accepting the window; `docs/RUNBOOK.md` "Restore rehearsal"), and global buyer self-service export/deletion on `BA-06` (T-58, PRIV-8 — owner decision + unbuilt work). Restore replay of erasures done locally (2026-12-15, `task/t33-erasure-replay`, reworked after two independent reviews the same day, D-52): `packages/db/src/erasure-replay.ts` (ARCH-5 JOB-39) reads the source database's order-redaction records, seller session erasures (`privacy.redact_sessions`, matched again by the key digest) and checkout sessions that hold no contact there; refuses to write anything when one names another store, order or session in the restored copy (store creation time; order cart, creation time and request hash; session cart, public id and creation time), when the copy holds a record or session erasure the source lacks, or when the copy is past its source (newest order, newest audit row other than its own replay rows, last checkout session id: a swapped run); re-applies them through the redaction's own overwrites (`scrubOrders`, `redactSessions`), including the cart session of an order placed after the dump; copies missing records verbatim; audits `privacy.redact_replay`; and verifies every planned order (digital grants included) and session by a rolled-back second run. It takes named arguments only (`--restored`, `--source` or `--source-lost`) and reads each database in one repeatable-read, read-only transaction. Connections take the database by name, refuse a `database` URL parameter, prove `current_database()`, and open the source read-only. After a real restore the web application and the worker stay stopped until it exits 0 (RUNBOOK). `scripts/db-restore-rehearsal.sh` runs it before the counts, prints `erasure_replayed=N expected=N` and `source=`, and exits 1 on a difference, a mismatch, or a missing source without `--source-lost` (`test/t33-erasure-replay.test.ts`, 17 tests, the entry point among them on three scratch databases; rehearsal proof on a private e2e database, including a swapped run and a dump with a non-`bukalaris*` name; the mutation tables M1 to M42 in BUILD-LOG). A late mail bounce no longer replaces the redacted body (`ops/jobs/mail.ts`). Open, listed in D-52: `order.destination_area_label` (kelurahan to postal code) and the unsalted `order.request_hash` survive redaction (privacy-owner decision, Q-11), and an order redacted with an override before payment still gets an active digital grant when paid (`orders.ts:341`). Buyer erasure, click purges and tax crypto-erasure have no records to replay yet.
- Direction change 2026-11-15 (documents only): two additions (D-32, D-33): the buyer's proof of transfer is personal data kept 90 days after the order closes (T-113), and the copy of buyer data in a seller's own provider account is the seller's responsibility as a working position (T-116; privacy adviser confirmation still required, Q-11).
- Primary requirement: PR-4
- Constraints: SEC-19, PRIV-1, PRIV-4, PRIV-2
- Dependencies: T-21
- Done when: a data inventory of buyer fields exists in 13-COMPLIANCE-PRIVACY;
  a seller can export and redact one buyer's contact data from an order while
  financial snapshot amounts stay intact; redaction is audited; retention job
  thresholds are configuration with owner-approved values.

## M2 business tasks — 2026-10-06 (owner decisions Q-12, Q-13, Q-15, Q-16)

Provider rule for all tasks below: Mengantar credentials only through
`secrets-env run -- …` (never files, logs or the browser). Read operations
(`searchAddress`, `estimate3pl`/`estimate`, `getReceiverScore`, `listOrigins`)
may call the real API in development. Write operations (`createOrder`,
`upsertOrigin`, `addPickupTime`, `payUnpaid`, `addDropshipper`, any delete)
are disabled in code unless `MENGANTAR_WRITE_ENABLED=1` and must not be run
without a separate explicit owner approval. Endpoint contracts are unverified
until an observed, sanitized call is recorded (skill `mengantar-api`).

### T-34 — Mengantar shipping quotes with platform margin
- Status: Done for quotes (merged 2026-10-07) — phase 1 read client/margin/pickup area plus phase 2 checkout wiring: destination area search, gated courier options, server re-quote and order snapshot with CHECK fee = provider cost + margin. Real Mengantar used only when `MENGANTAR_API_KEY` is present at runtime; automated tests use the fake. Open: weight is 1 kg per line, shipment booking (write approval), Q-17. Main after wave-2a merges (2026-10-07): Vitest 104 passed, Playwright 56 passed + 2 skipped (every evidence step also asserts zero CSP violations).
- Primary requirement: PR-5
- Constraints: Q-12, Q-13, NFR-4, NFR-5, TEN-1, SEC-9, DATA-2
- Dependencies: T-21, T-32
- Done when: a server-only Mengantar client implements the read operations
  with timeouts, redacted logging and typed errors; one sanitized observed call
  per used operation is recorded in `docs/tracks/shipping.md`; sellers set a
  pickup area via area search; the Owner console sets the platform margin rule;
  checkout shows only couriers with `unsupported=false`, hides COD where
  `unsupported_cod=true`, and snapshots provider cost, margin and buyer fee on
  the order; tests use a recorded-fixture fake and prove the margin math,
  gating and that write methods refuse without the flag.

### T-35 — COD confirmation and risk signals
- Status: Done (merged 2026-10-07) — COD orders start `awaiting_confirmation`; confirm / hold / reject (reject restocks once); store-local risk signals (repeat phone, address completeness, amount > 2× store COD median). Provider receiver score not used (403). Main after wave-2a merges (2026-10-07): Vitest 104 passed, Playwright 56 passed + 2 skipped (every evidence step also asserts zero CSP violations).
- Primary requirement: PR-19
- Constraints: Q-10, Q-14, PRIV-2, PRIV-3, NFR-2, TEN-1
- Dependencies: T-21, T-34
- Done when: COD orders start in `awaiting_confirmation`; sellers confirm,
  hold or reject with a reason; risk reasons show receiver score (read-only
  provider call, cached per order), repeat unconfirmed/cancelled orders for the
  same phone in the same store, and address completeness; nothing auto-books an
  unconfirmed order; tests cover each state and cross-store isolation.

### T-36 — Email order notifications
- Status: Done (merged 2026-10-07) — optional buyer email; `order.notify` jobs enqueued in the same transaction as created/confirmed/shipped/cancelled transitions, at most once per event+recipient (unique row), escaped HTML/text emails via the dev Mailer; signed order-status link `/o/<id>.<exp>.<hmac>` (30 days, constant-time check). Open: real email provider + SPF/DKIM/DMARC, link revocation before expiry. Report `docs/tracks/notify.md`. Main after wave-2b merges (2026-10-07): Vitest 129 passed, Playwright 72 passed + 2 skipped (CSP guard on every evidence step).
- Primary requirement: PR-21
- Constraints: NFR-4, NFR-5, PRIV-4, Q-16
- Dependencies: T-22, T-32, T-21
- Done when: order created/confirmed/shipped/cancelled events enqueue one email
  per event and recipient through the outbox (dev outbox until a provider is
  chosen); buyer email is optional at checkout; a signed, expiring order-status
  link shows only that order; tests prove at-most-once per event and link expiry.

### T-37 — Seller ledger, COD remittance, payouts, and buyer refunds
- Direction change 2026-11-14 (D-27, ADR-0013): not used for stores on seller-owned accounts; T-107 defines the boundary. Delivered code stays, unused (D-31).
- Status: Delivered, unused since D-31: every store is `seller_owned` and Bukalaris holds no seller money. The code runs in production without data; removing it is T-118. Checked against the code on 2026-12-31.
- Status before 2026-12-31: Delivered locally 2026-10-28 against the fake Mengantar/AutoLaris adapters (committed in `302cfa4` on `main`; migrations 0013 section T-37 and 0014; `packages/db/src/ledger/**`, seller `/seller/finance`, Owner `/admin/payouts`, `/admin/money`, `/admin/money/cod-reconciliation`, `/admin/stores/[id]/ledger`, `pnpm verify:ledger`; reports `docs/tracks/t37.md`, `t37b.md`). Independent security review done (BUILD-LOG); the P1 (release job starved stores beyond the first 200) and the P2 (a payout with an unknown transfer outcome could be re-claimed and re-credited) plus the P3s are fixed with named tests; 27 money invariants were each broken on purpose and a named test failed (table in `t37b.md`). DEFERRED (exact decision in `t37b.md`): shipping cashback (owner split rule and rate, T-48), affiliate commission in the sale amount (T-53), COD fee and its VAT and the store sales-tax price mode (owner COD fee schedule, T-65 wiring), transfer-evidence retention period (owner), HTTP-31 CSV export (no decision missing, not built), provider balance freshness on SA-26 (no source), a console setter for `destination_hold_hours` (SA-34 audited settings path), live COD (`ALLOW_COD_BOOKING=1`, Q-17), OPEN-F7/F8/F9, real transfers. The first four-eyes refund approval for a gateway-paid cancelled order is delivered (wave 2 review finding). Second independent review of the finish build (1 P2, 8 P3): fixed the P2 (the step-up code could be guessed without limit from a stolen owner session: 5 attempts per 15 minutes per user, 20 per store, every attempt counts, `limitStepUpAttempts`). DEFERRED P3s: restrict the platform grant on `payout_control` to the freeze columns with an UPDATE guard and make the hold hours owner-only, plus a restore step that freezes payouts as owner before the app starts (RUNBOOK note added); the demo-reset marker should also require the owner role; the DB should require an EXECUTED approval and a registry row for the evidence reference (today the service enforces both); `refunds_failed` counts a reopened-and-failed-again refund twice; the buyer refund form has no rate limit, audit row or notice; the payout holder-name check compares with `user.name`, which Better Auth `/update-user` can change (compare with a name the owner console fixed, or block the field); a dedicated authenticated upload route instead of the global 11 MB Server Action limit.
- Primary requirement: PR-23
- Constraints: PR-5, Q-17, BILL-1, BILL-4, BILL-5, DATA-7, DATA-14, TEN-1, TEN-3, NFR-2, UX-14, IAM-15, ADR-0006
- Dependencies: T-34, T-35, T-39, T-51, T-60, T-62, T-74
- Added assertions (D-21, 99ribu study; each needs a named automated test): (a) the ledger consistency invariants of DATA-7: `pnpm verify:ledger` (read-only) and a Vitest case recompute every store and prove one `sale` per order, at most one `return_reversal` per order, `available` never negative, every payout and payout reversal paired with a payout row, every released entry carrying `released_at` and `release_basis`, and no balance query joining `order`; (b) an unknown payout transfer outcome stays allocated, is never re-queued or re-credited until reconciliation proves no effect; (c) a bank-transfer evidence reference or artifact cannot be reused across payouts (database-enforced uniqueness, checked after normalising the reference); (d) a payout claim is an exclusive expiring lease, and the step-up proof is single-use and consumed inside the same transaction as the write (a failed write leaves it unconsumed until it expires); (e) gross-to-net-and-fees allocation uses integer largest-remainder so the parts always sum to the gross and no part is negative; (f) claim, release and reversal are proven under real PostgreSQL lock-barrier concurrency tests, not only sequential ones. This task also writes the lesson-to-test map required by D-20 (lesson, ADR/BILL id, test file and case).
- Notes: T-60 and T-62 supply the `payouts.process` and `refunds.process` grants and the `approval_request` four-eyes service, so the payout and refund approval path cannot ship earlier. T-51 is a dependency because the order, shipment and provider files this task changes move there (a freeze window on those files is not used). If the owner wants the ledger earlier than the Owner console shell, the approval slice can be split out of this task (recommended, not decided).
- Done when: `order_financials`, `ledger_entry`, `payout` and `refund` tables
  exist under FORCE RLS; checkout freezes `order_financials` and reconciles
  Mengantar booking deltas; the release rule follows D-14 (ADR-0006, DATA-7):
  a platform-account COD sale is booked `pending` at delivery (`completed`) and
  reaches `available` only through an applied `reconciliation_batch_item`; a
  prepaid sale is `pending` at paid and released at delivered; `ledger_entry`
  carries `release_basis` and `reconciliation_item_id` (CHECKs: a COD release
  needs an applied item); the Owner console batch (`reconciliation_batch`,
  `reconciliation_batch_item`, provider evidence references) is prepared by one
  staff member and approved by another through the four-eyes action
  `cod.reconcile_release` (capability `payouts.reconcile`); the preparer is never
  the approver; the provider-reconciliation poll stays off
  (`provider_reconciliation_enabled` default false) until the provider signal is
  observed; the H+1 delay is gone and no `cod_release_delay_hours` or
  `release_after` exists; the order-status writer lets `returned` (RTS) be
  reached only from in-transit states (`completed -> returned` does not exist),
  restores stock once, reverses a still-pending prepaid sale pending-against-pending,
  and never makes `available` negative; returns after delivery are outside the
  ledger scope in M3 (a four-eyes `adjustment`); all orders run in one unified
  Bukalaris-managed shipping and payment system (no `own_key` external seller
  keys and no System A / System B split, D-15), and `ledger_entry` also books
  the seller's share of shipping cashback (`kind = 'cashback'`, guarded by
  `ledger_one_cashback_per_order`, released only when delivered and reconciled);
  COD is offered only for courier services with `cod_allowed` and `return_free`
  in the data-driven `courier_service_policy` (currently SPX only, UNVERIFIED,
  live gate OPEN-F7;
  administered under T-48); booking reserves `shipping_debit` under the per-store
  advisory lock and refuses before the provider call when available balance is
  short, refuses prepaid orders before payment, derives COD from the order's
  payment method, keeps the reservation on transport failure and on cancellation
  acceptance, and writes `shipping_debit_reversal` only after provider
  confirmation or a definite rejection; the order-status writer has an explicit
  legal-transition table that accepts provider-driven forward jumps, records
  rejected transitions instead of dropping them, and refuses `completed ->
  cancelled`; sale credit skips `cancelled`/`returned` orders, a late payment on
  a terminal order is quarantined with a refund obligation, a `paid` payment is
  never regressed by a later `expired`/`failed` callback, and a terminal order
  accepts no new payment attempt; store-owner payout requests serialize on
  `pg_advisory_xact_lock` and snapshot bank details; Owner console staff decide
  payouts and non-COD buyer refunds only under `payouts.process` and
  `refunds.process` (IAM-15) through a DATA-14 `approval_request` (a second staff
  member approves, the requester cannot; the payload hash covers the payout or
  refund id, amount and bank snapshot, and the `payout` and `refund` rows carry the
  `approval_request_id`), and a manual `adjustment` needs `ledger.adjust` with
  the same approval; a read-only
  ledger verification command reports orphan entries and balance/sum
  disagreements without joining `order` in any balance sum; merchant and
  buyer surfaces display `Bukalaris Kirim` / `Bukalaris Bayar` (source-guarded);
  Vitest and Playwright prove double-callback idempotency, concurrent payout
  safety, no credit before delivered-and-reconciled, reconciliation batch four-eyes, late-callback
  quarantine, and cross-store isolation. Provider facts in ADR-0006 decision 10
  stay UNVERIFIED and gate live use, not local implementation.
- Review scope (2026-10-27, `docs/reviews/2026-10-27-code-vs-spec-gap-report.md`; its ids carry the `CR-` prefix): this task also owns the
  order-money correctness fixes the code review found, because the ledger is wrong without them:
  CRMON-01 (`order` total constraint and `placeOrder` host `order_financials`), CRMON-02 (`returned` state;
  one status writer with a legal-transition table that accepts provider-driven forward jumps, records
  rejected transitions and treats same-status as a no-op), CRMON-03 (no cancel while a booking is in
  flight, and no booking for a cancelled order), CRMON-04/CRMON-15 (a non-retryable `unknown` booking state
  with `GET /order` reconciliation, and a lease that cannot expire under the account lock),
  CRMON-05 (tracking rows matched to the booking's `ORDER_ID`), CRMON-09/CRMON-11 (live re-quote and booked-cost
  record at booking; COD amount basis equal between quote and booking), CRMON-14 (vendor names only on
  the ADR-0007 allow-list, source-guarded) and CRMON-16 (replace tests that assert the forbidden
  blind rebook, second creation and `shipped` RTS with tests of the new behaviour).
- Added assertions (second documentation pass; structures and rules are in ADR-0006, BILL-4, BILL-5, DATA-7 and the IAM-15 four-eyes matrix):
  - Four-eyes sits on approve-for-transfer (`requested -> processing`) for seller payouts and buyer refunds; the approver sees the bank snapshot; mark-paid only records evidence and needs no second approver; an unknown transfer outcome stays `processing`.
  - New structures: `shipment_cost` (append-once booked cost, so `order_financials` stays immutable), `order_line_financials`, `sale_amount_idr` on the sale entry, partial unique indexes for `payout`, `payout_reversal` and the `adjustment` business reference, a payout request key, `payout_destination`, the `refund` composition columns, and `approval_request_id` on payout, refund and adjustment. The allocation identity (payable = goods proceeds + included tax + added tax + shipping charged + COD fee + COD-fee VAT) is asserted on fixtures; the per-line largest-remainder allocation sums exactly.
  - Booking runs as quote, then one reserve transaction (the `shipping_debit` may net against the order's own pending sale), then the provider call after commit, never under a lock. The COD amount equality check at booking refuses with `cod_amount_mismatch`. Lock order is order row, store lock, ledger rows (two-key advisory form); release and return both lock the sale row, and release runs only `WHERE status='pending' AND NOT EXISTS reversal`, with a race test for each ordering.
  - COD credit comes only from the provider's DELIVERED status or the four-eyes action `cod.manual_complete` with evidence; a seller can never complete for credit. Returns and refunds are full-only in M3.
  - A change of payout destination needs step-up, notifies the old contact, checks the account-holder name, and starts a mandatory **72-hour hold** (`hold_until`, decided default 72 hours, Owner-configurable, D-19).
  - This task owns JOB-24 `ledger.release` (enqueued by T-74 JOB-21), feeds SA-26 from the `platform_money_position` view, and provides the payout-job freeze switch used after a restore (14, RUNBOOK).
  - Superseded by the owner decisions D-14, D-15 and D-19 (later on 2026-10-27): OPEN-F1, OPEN-F2 and OPEN-F5 are closed; nothing is credited before delivered-and-reconciled and in-transit returns never make `available` negative. OPEN-F4 (refund composition and disbursement) and OPEN-B1 (lapsed subscription periods) are closed by D-20 (2026-10-28). Still OPEN with recommended defaults, not decided here: COD booking when the available balance cannot cover the shipping debit (OPEN-F3), the courier cost of a prepaid parcel returned in transit (OPEN-F6; recommended: net it against the next released sale), the unverified SPX free-return terms (OPEN-F7, live gate), the meaning of the provider fields `isReconciliated` / `typeReconciliation` (OPEN-F8), and Partner API settlement/cashback sweep mechanics (OPEN-F9).
  - One unified Bukalaris money system (D-15): all stores ship under Bukalaris-provisioned Partner Mengantar accounts (`partner_managed`, with `platform_master` fallback; no `own_key` and no System A/B split; `SA-54` is retired into `SA-07`). The seller finance screen (UX-14) shows one unified balance and statement (including `cashback`).
  - Tests added by the final policy round: a return in transit never makes `available` negative; a COD `sale` or `cashback` entry cannot reach `available` without an applied reconciliation item; the batch approver is never the preparer; a delivered unreconciled order stays `pending`; batch replay releases once; a non-allowed courier service never offers COD; `provider_reconciliation_enabled` is false by default and the poll does nothing while it is false.
  - The Owner console COD reconciliation screen is SA-53 (reconciliation queue and batch detail), delivered on the T-62 shell; JOB-24 `ledger.release` releases reconciled COD/cashback entries and delivered prepaid sales.

### T-38 — Conversion signals (Meta, TikTok, Google)
- Status: Done in simulation (merged 2026-10-07) — `/seller/marketing` destinations with AES-256-GCM write-only tokens (AAD bound to store+provider), first-party click ids, pixels initialised once on storefront/checkout only, shared event ids, server Purchase (COD at creation, prepaid at "mark paid") through the outbox, value excludes shipping, variant catalog ids; delivery is `simulated` unless `SIGNALS_LIVE=1`. Provider contracts UNVERIFIED until the owner approves a test-event call. Open: Google offline conversions after delivery, consent review, email matching now possible with T-36 buyer email. Report `docs/tracks/signals.md`. Main after wave-2b merges (2026-10-07): Vitest 129 passed, Playwright 72 passed + 2 skipped (CSP guard on every evidence step).
- Primary requirement: PR-20
- Constraints: PR-12, Q-7, Q-15, NFR-4, PRIV-3, PRIV-5, TEN-1, SEC-11
- Dependencies: T-14, T-32, T-21
- Done when: per-store destination settings with encrypted write-only tokens;
  browser pixels initialised once with a shared event id per funnel event;
  server Purchase (COD at creation, prepaid at settlement) enqueued in the
  order transaction and delivered by the worker with idempotency and sanitized
  errors; seller health view; tests cover hashing/normalization, dedup ids,
  value excluding shipping, variant content ids, retry/permanent-failure paths
  and cross-store isolation; any real destination call uses a test-event code
  and is recorded as sanitized evidence.
- Added follow-ups (second documentation pass): Meta `autoConfig` is set to `false` (CRSEC-05); tokens sealed before the keyring change are read as key `k1`, and new envelopes carry a `key_id` (SEC-22). Correction 2026-12-16: not built. `sealToken` (`packages/db/src/storefront/signals.ts`) writes `v1` envelopes under the single `INTEGRATION_TOKEN_KEY`, with no key id; the ring stays open under SEC-22.

## M2 wave 4 — 2026-10-07 (no new provider writes or approvals needed)

### T-39 — Shipment booking and tracking via the outbox
- Status: Done on the fake adapter (merged 2026-10-07, `1d94691`) — `shipment` table (one per order, FORCE RLS), `bookShipment`/`refreshTracking` in `packages/db/src/fulfillment.ts` (since T-51 `packages/db/src/shipping/fulfillment.ts`), worker jobs `shipment.book`/`shipment.track` (ARCH-5 JOB-07), booking section on SC-13 and courier timeline on SF-11; exactly-once booking under duplicate clicks, lost leases and retries; only 409/429 retry a provider write, timeouts/5xx fail closed; insufficient balance → `awaiting_balance` → one `payUnpaid`; COD refused unless `ALLOW_COD_BOOKING=1` (Q-17); every Mengantar write still refused without `MENGANTAR_WRITE_ENABLED=1` — no Mengantar call was made. Evidence: `test/fulfillment.test.ts` (12), `e2e/fulfillment.spec.ts`, report `docs/tracks/fulfillment.md`. Gates on `main` after the wave 4 merges: pending verify (orchestrator `pnpm verify`; see STATUS.md). Open: create-order / `GET /order` / `payUnpaid` shapes and cargo/lite courier map UNVERIFIED until an approved write test; recovery from `booking`/uncertain results is manual; RTS/provider cancellation leaves the order `shipped` (no automatic restock); `.env.example` lacks `MENGANTAR_PICKUP_ADDRESS_ID`, `MENGANTAR_PICKUP_TIME_ID`, `ALLOW_COD_BOOKING` (closed by T-47: all three are listed there as commented-out placeholders).
- Primary requirement: PR-5
- Constraints: Q-2, Q-17, NFR-2, NFR-5, TEN-1, DATA-2
- Dependencies: T-34, T-32, T-35
- Done when: a seller books shipment for a confirmed order; booking runs as an
  outbox job that calls the Mengantar create-order operation through the
  existing write lock (fake adapter unless `MENGANTAR_WRITE_ENABLED=1`, which is
  never set without owner approval), stores the provider reference and resi,
  handles insufficient balance (unpaid) and 409 concurrency by serialising per
  account; a read-only status job updates tracking states; the order moves to
  shipped from a real resi; buyer status page shows tracking; COD bookings stay
  disabled while Q-17 is open unless an explicit flag allows them; tests prove
  exactly-once booking under retries and duplicate clicks.
- Amended by T-37 (2026-10-27): booking additionally reserves the seller
  `shipping_debit` under the per-store advisory lock before the provider call,
  refuses prepaid orders before payment, derives COD from the order's payment
  method, and treats a transport failure or cancellation acceptance as unresolved
  until the provider confirms (ADR-0006 decision 7). Rebooking stays unsupported.
- Review caveat (2026-10-27): "Done on the fake adapter" does not cover ADR-0006 behaviour. Open defects
  recorded in the gap report: unknown outcomes are retryable `failed` (CRMON-04), the account-lock wait can
  outlive the 60 s lease (CRMON-15), tracking rows are not matched to the booking (CRMON-05), booking uses one
  platform pickup address for every store (CRMON-08), RTS never reaches `returned` (CRMON-02) and cancel can
  race a booking (CRMON-03). They are fixed under T-37 and T-48, not here.
- Added by the final policy round (D-15): the platform-account COD options offered at checkout and booking are filtered through the data-driven `courier_service_policy` (`cod_allowed` and `return_free`, DATA-9); a service that is not allowed never offers platform-account COD. The policy data and its administration are T-48.

### T-40 — Catalog feeds for Meta and Google
- Status: Done locally (merged 2026-10-07, `6393c70`) — `GET /feeds/<token>/meta.csv` and `/feeds/<token>/google.xml` (ARCH-5 HTTP-15): one item per variant of an active product with a cover, item id = variant catalog id, group = product catalog id, `<n> IDR`, availability from stock, canonical link, absolute image link; per-store revocable token (`feed_token`, hash only, one active), 60 fetches/store/hour; token management on `/seller/marketing` (owner). Evidence: `test/feeds.test.ts` (10), `e2e/feeds.spec.ts`, report `docs/tracks/feeds.md`. Gates on `main` after the wave 4 merges: pending verify (orchestrator `pnpm verify`; see STATUS.md). Open: nothing uploaded to Meta/Google, so platform acceptance is unverified; `identifier_exists`, category, GTIN/MPN, colour/size, gender and age group delivered by T-44 (2026-12-14); no sale-price attribute yet; no ETag/cache (fine at M2 sizes); products without an image are skipped.
- Primary requirement: PR-12
- Constraints: PR-20, Q-7, DATA-5, TEN-1, SEC-9
- Dependencies: T-14
- Done when: each store exposes token-protected Meta catalog and Google
  Merchant feeds whose item id is the variant catalog id string and group id
  the product catalog id, with title, description, absolute HTTPS image link,
  price in IDR, availability from stock, and link to the canonical product URL;
  only active products of that store; feed tokens are revocable; tests prove
  ids, escaping, isolation and token checks. No provider upload.

### T-41 — Seller performance dashboard
- Status: Done (merged 2026-10-07, `258b9c6`) — `/seller` (SC-01) shows orders, goods revenue, shipping collected apart from goods, AOV, COD confirmed/rejected rates, COD work queue, funnel from `signal_event` and top 5 products for today / 7 / 30 Asia/Jakarta days, with explicit empty states (`sellerDashboard` in `packages/db/src/dashboard.ts`, since T-51 `packages/db/src/seller/commerce/dashboard.ts`). Evidence: `test/dashboard.test.ts` (7 cases, KPIs reconciled with raw order rows), `e2e/dashboard.spec.ts`, report `docs/tracks/dashboard.md`. Gates on `main` after the wave 4 merges: pending verify (orchestrator `pnpm verify`; see STATUS.md). Open: `(store_id, created_at)` index deferred until the KPI query is slow at real volume; funnel Purchase counts events, not orders.
- Primary requirement: PR-22
- Constraints: TEN-1, NFR-1, NFR-3
- Dependencies: T-21, T-35, T-38
- Done when: `/seller` shows store-scoped orders, revenue (integer IDR, goods
  vs shipping), COD confirmed/rejected/cancelled rates, funnel from signal
  events and top products for today / 7 / 30 days in Asia/Jakarta; numbers
  reconcile with order rows in tests; empty periods show an explicit empty state.

### T-42 — Landing pages v1 with order section
- Status: Done for v1 (merged 2026-10-07, `c0816b6`) — SC-14/15/16 builder (typed blocks, up/down buttons, publish/unpublish with audit), immutable `landing_page_revision` rows with DB-enforced draft/published pointers, public SF-09 `/s/[store]/lp/[slug]` outside the storefront shell (storefront routes moved into the `s/[store]/(shop)/` route group; `moduleForRoute` strips route groups), order section → store cart → hosted checkout, pixels reused. Evidence: `test/landing.test.ts` (8), `e2e/landing.spec.ts` (theme switch leaves the LP unchanged), report `docs/tracks/landing.md`. Gates on `main` after the wave 4 merges: pending verify (orchestrator `pnpm verify`; see STATUS.md). Open: drag-and-drop/MCP (T-11, T-20); no page deletion or revision history/restore UI; new storefront routes must live under `(shop)`; `ops.spec.ts` "database unreachable" depends on a seeded dev DB.
- Primary requirement: PR-9
- Constraints: ARCH-4, TD-4, UI-4, UI-6, TEN-1, PR-16, PR-20
- Dependencies: T-24, T-34, T-38
- Done when: sellers create store-owned landing pages from ordered, typed
  blocks (hero, image, text, benefits, testimonials, FAQ, countdown-free CTA,
  order section bound to one product's variants) with a draft revision and a
  published revision pointer; `/lp/<slug>` renders the published revision
  mobile-first and independent of the storefront theme; the order section adds
  to the store cart and hands off to hosted checkout (no protected fields on the
  LP); pixel events fire as on the storefront; switching store theme leaves the
  LP unchanged; tests cover isolation, publish/unpublish, reserved slugs and
  theme independence. Drag-and-drop editing and MCP stay for later (T-11, T-20).

### T-43 — Buyer data export and redaction (T-33 mechanism)
- Status: Done (merged 2026-10-07, `e580b64`) — PRIV-1 inventory in 13-COMPLIANCE-PRIVACY mirrored by `BUYER_DATA_INVENTORY`; owner-only `/seller/privacy` (SC-24) finds a buyer by phone/e-mail in the store, downloads JSON (HTTP-16) and redacts selected orders (`[dihapus]`, amounts and lines intact, `order_redaction` + `audit_log`, override with a reason for open orders); retention job in `cleanup.ts` disabled unless `BUYER_DATA_RETENTION_DAYS` is set (Q-11). Ceiling: app role `UPDATE` on `mail_outbox` (DECISIONS D-10). Evidence: `test/privacy.test.ts` (10), `e2e/privacy.spec.ts`, report `docs/tracks/privacy.md`. Gates on `main` after the wave 4 merges: pending verify (orchestrator `pnpm verify`; see STATUS.md). Open: `shipment` table not yet in the inventory/export/redaction; `purchasePayload` (`signals.ts`) would hash the `[dihapus]` placeholder after an override redaction of an open order; backups taken before a redaction still hold the data (restore must re-apply `order_redaction`); free-text notes not redacted; Q-11 retention periods.
- Primary requirement: PR-4
- Constraints: SEC-19, PRIV-1, PRIV-2, PRIV-4
- Dependencies: T-21
- Done when: the buyer-data inventory is recorded in 13-COMPLIANCE-PRIVACY; an
  owner exports one buyer's data (by phone/email within the store) as JSON and
  redacts contact fields of selected orders while amounts and lines stay
  intact; redaction is audited and irreversible; a retention job exists but is
  disabled until the owner sets retention days (Q-11).

### Demo data — local demo merchants and content (owner direction, no task number)
- Status: Done (merged 2026-10-07, `c1adf27`) — `pnpm db:seed:demo [-- --reset]` (ARCH-5 JOB-06, `packages/db/src/demo/**`) seeds four fictional stores with owners/staff, a demo operator, 51 products / 84 variants with generated PNG images, collections, CMS pages and 16 orders per store across all statuses through the real services; refuses production, non-loopback hosts and `*_e2e` databases; usage in `docs/DEMO.md`. Evidence: `test/demo.test.ts`, report `docs/tracks/demo.md`. Open: demo content for the wave 4 features (a landing page per store, a booked shipment with tracking, feed token, an export/redaction example); `shipping.test.ts` leaves its margin rule in the `_test` DB.

## M3 planned tasks — 2026-10-26 (Etalashop specification adoption)

### T-44 — Standard product taxonomy (Google Product Category) and feed attributes
- Status: Done locally (2026-12-14, branch `task/t44-taxonomy`; nothing uploaded to Meta or Google, so platform acceptance is unverified). Migration `0033_t44_product_taxonomy.sql`: shared-read `product_taxonomy` (Google taxonomy 2021-09-21 en-US, 5 595 rows, committed under `packages/db/data/`; no id-ID file exists) seeded by `taxonomySeedSql()` (`seller/commerce/taxonomy-seed.ts`) as one idempotent upsert keyed by the Google id; nullable `product.google_category_id/path`, `brand`, `gtin`, `mpn`, `gender`, `age_group` and `variant.color/size` with CHECKs; isolation-registry entry and t59-contract grant line. `seller/commerce/taxonomy.ts`: deterministic Indonesian head-first keyword suggester (ambiguous words give no suggestion), taxonomy search (every word, LIKE-escaped, by id), `updateProductFeedAttributes` (`catalog.write`, path read from the taxonomy, GS1 GTIN check digit, audited). SC-03 shows "Atribut katalog iklan" for physical products: one-click "Pakai saran", a searchable shadcn Base UI `Dialog` picker, brand/GTIN/MPN/gender/age group; variant colour and size on the edit form. Feeds (`storefront/feeds.ts`): `google_product_category` (id), `gtin`, `mpn`, `color`, `size`, `gender`, `age_group`, product brand (else store name), and `identifier_exists = no` whenever GTIN and MPN are both absent (Meta CSV columns appended; Google RSS omits empty attributes). Decisions D-42. Evidence: `test/t44-taxonomy.test.ts` (fixture of 53 Indonesian titles with exact expected ids, seed parity and idempotency incl. a rename refresh keeping ids, app role read-only, attribute rules, feeds), `e2e/t44.spec.ts` (suggestion, dialog search, GTIN refusal, persistence, both feeds; mobile-320 and desktop); 5 mutation checks caught (identifier rule, check digit, unknown category, seed rewriting every row, phrase precedence); migration proven on a copy of the populated dev database. Independent review: no blocking, security or isolation finding; fixed: picker focus after "Pakai saran"/"Hapus kategori", one short live status line instead of announcing the result list, search errors shown in the dialog, colour/size cleared on digital variants and hidden on `/new`, feed text of MPN/colour/size through `plain()`, category id parsed as digits only; recorded: the new FK on `product` is added without `NOT VALID` because the column is new and all NULL, and the stored path is a snapshot (D-42 item 4). Open: the Storefront API does not expose the attributes (the restricted GTIN prefixes are refused since 2026-12-15, follow-up below).
- Follow-up 2026-12-15 (`task/t44-gtin-restricted`): saving a GTIN in Google's restricted-circulation (02, 04, 2) or coupon (05, 98, 99) ranges is refused with a Bahasa message (`gtinRestricted` in `packages/db/src/seller/commerce/taxonomy.ts`); the prefix is read in the GTIN-13 form, so a UPC `2…`/`4…` is refused and a UPC `02…` (GS1 prefix 002) is not. Source: Google Merchant Center help 6324461, 160161 and 12469034 (read 2026-12-15; they do not say which lengths the ranges apply to, and disagree on the coupon list: 05/98/99 vs 99/981-984, the union is refused). Nothing is deployed, so no stored GTIN needs a backfill. Tests: `test/t44-taxonomy.test.ts` (mutation-checked: save check removed, prefix read on the raw digits, coupon ranges dropped).
- Direction change 2026-11-15 (documents only): catalog feeds exclude digital products (ADR-0016 decision 22, T-111).
- Primary requirement: PR-24
- Constraints: PR-12, DATA-5, DATA-8, TEN-1, UX-10
- Dependencies: T-14, T-40, T-51
- Done when: global reference table `product_taxonomy` is seeded idempotently
  from the Google Product Taxonomy; `product` gains nullable
  `google_category_id`, `google_category_path`, `brand`, `gtin`, `mpn`, `gender`
  and `age_group`; `/seller/products/[id]` offers a one-click deterministic
  Indonesian keyword auto-suggestion plus a searchable Base-UI `Dialog` picker;
  Meta CSV and Google Merchant XML feeds include `google_product_category`,
  variant `color`/`size` when present, and emit `g:identifier_exists = no`
  whenever `gtin` and `mpn` are absent. The suggester is deterministic, so Vitest asserts an exact
  match on every pair of a committed fixture set of Indonesian product titles and their expected
  `google_category_id` (a title with no confident match returns no suggestion, never a guess), the
  taxonomy seed is idempotent (a second run changes no row and keeps stored numeric ids), and the feed
  attributes follow the `identifier_exists` rule; Playwright verifies picker persistence and the feed
  output.

### T-45 — Abandoned checkout capture and 1-click WhatsApp recovery
- Status: Partial; live in production. The three operational items are closed: production requires `KEYRING_CHECKOUT_RESUME`, and cleanup runs every 10 minutes (`docker-compose.production.yml`). Checked against the code on 2026-12-31.
- Left: the legal basis for saving contact data before an order (notice or opt-in, Q-11) and prefill on resume.
- Closes when: the privacy adviser's answer is in `docs/DECISIONS.md` and `pnpm --filter @bukalaris/db test t45-abandoned.test.ts` covers the chosen gate.
- Status before 2026-12-31: Delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0016 section T-45; `checkout_session`, `/seller/customers/carts` (SC-26), signed resume link `/checkout/r/[token]`; report `docs/tracks/t45.md`; 22 mutation checks). DEFERRED: legal basis (notice versus explicit opt-in, Q-11: one-line gate in `CaptureProgress`), who may contact buyers (currently owner and staff), the cleanup schedule must run at least every 15 minutes (ops), prefill on resume (product/privacy), a production `KEYRING_CHECKOUT_RESUME` key. HTTP-32 is a provisional id. Independent review done (3 P2, 6 P3): fixed: the WhatsApp target must be a canonical `628…` number (a number typed without a prefix produced `wa.me/81…`, a stranger abroad), the database owns the idle and purge clocks of `checkout_session` (a login role could backdate a row to abandon it at once or pre-age or future-date it) and a recovery needs an order of the same cart, a redacted order keeps no provider free text in `provider_status` after later polls and the poll takes the order row lock, the buyer name cannot carry a dot into the message, the Recovery Rate label says orders created. DEFERRED P3s: the retention redaction matches sessions by phone or e-mail whatever their age (match the order's own cart), the message says 7 days even when the session is purged earlier and stamps 'WA dibuka' for an emptied cart, the resume link replaces an existing cart cookie on a GET.
- Follow-up 2026-12-14 (`task/p3-review-batch`): review P3s. Fixed:
  - Retention redaction takes only the order's own cart session; a buyer's erasure request still matches by contact.
  - The WhatsApp resume link never outlives its session (expiry = min(7 days, purge)), and the message states the real number of days.
  - An emptied or already-ordered cart is refused (`cart_gone`) without a "WA dibuka" stamp.
  - Tests are in `t45-abandoned.test.ts` "T-45 review P3s" (3), each mutation-checked.
  - Left: the resume GET rebinding an existing cart cookie. Only the seller's WhatsApp flow mints a token, it is for that buyer's own session, and the buyer sees the cart before ordering; a confirm step is product work.
- Primary requirement: PR-25
- Constraints: PR-4, DATA-8, PRIV-1, PRIV-4, TEN-1, TEN-3, SEC-16, UX-15
- Dependencies: T-30, T-43, T-51
- Done when: hosted `/checkout` debounces buyer contact and cart progress into
  store-scoped `checkout_session` rows under FORCE RLS; `cleanup.ts` sweeps
  sessions idle >= 60 minutes from `active` to `abandoned` (`abandoned_at`
  stamped) and purges rows older than 30 days; completing an order marks a
  matching session `recovered` (`recovered_at` stamped without clearing
  `abandoned_at`); `/seller/customers/carts` (`SC-26`) displays 30-day Abandon
  Rate and honest Recovery Rate (`abandoned_at IS NOT NULL AND recovered_at IS
  NOT NULL`), ranks actionable carts by phone presence and time-decayed value,
  and opens `wa.me` with a signed 7-day resume link while recording `"WA
  dibuka"`; `checkout_session` is added to `BUYER_DATA_INVENTORY` for export and
  redaction; Vitest and Playwright cover the rates math, signed token resume,
  cross-store denial, and privacy redaction.

### T-46 — Store promotions: vouchers, free-shipping threshold, flash sales, and promo hub
- Status: Done; the first part is live in production, the last part (D-127: a store that is behind can end a promotion) waits for the next deploy. `t46-promotions.test.ts` holds it; without the rule its test "only the owner writes" failed (2026-12-31). A custom promo address and vouchers bound to a buyer have no request behind them.
- Status before 2026-12-31: Delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0015 section T-46; `packages/db/src/promotions/**`, seller `/seller/promotions`, storefront `/s/[store]/promo`, checkout voucher field; report `docs/tracks/t46.md`). Independent review done; fixed: a concurrent double submit of ONE request now returns the one order (the second waited on the first's counter and got a voucher refusal), every phone spelling counts once for the per-buyer cap via the canonical key, the automatic free-shipping threshold never blocks a checkout and does not consume a free-shipping voucher it replaces. DEFERRED: custom hub slug (reserved paths and redirects decision), recycling a voucher use after cancellation or return (abuse versus fairness decision), sales-tax modes with discounts at checkout (T-65 wiring, `order_total_chk` needs an added-tax term), identity-bound voucher caps (T-58), an unpaid seller cannot stop a running promotion because `promotions.manage` is refused while read-only (decision: allow a disable-only write; recommended yes), banner image deletion shows a raw foreign-key error (refuse with a DomainError). Redeem limits (20 per 10 min per IP, 10 per 10 min per phone) are conservative defaults chosen by the builder, not owner figures.
- Follow-up 2026-12-14 (`task/hardening-batch1`): banner image deletion now refused with `DomainError` `media_in_use` instead of the raw `promo_hub_banner_fk` error (`packages/db/src/storefront/content.ts` `removeProductMedia`); test `t46-promotions.test.ts` "review P3: deleting the promo banner image…", mutation-checked.
- Follow-up 2026-12-23 (D-86): the seller types a voucher percent as a percent; the stored basis points are unchanged. Validation rules without their own text answer in Indonesian. Tests: `test/zod-messages.test.ts`, `test/t46-*.test.ts`, `e2e/t46.spec.ts`.
- Primary requirement: PR-26
- Constraints: PR-2, PR-4, BILL-4, DATA-2, DATA-8, TEN-1, TEN-3, NFR-2, UX-16
- Dependencies: T-21, T-25, T-37
- Done when: `discount`, `flash_sale`, `flash_sale_item`, and `promo_hub` tables
  exist under FORCE RLS; `/seller/promotions` (`SC-27`) manages vouchers
  (`all`/`collection`/`product`; `percent`/`fixed`/`free_shipping`), automatic
  free-shipping threshold, flash-sale windows, and promo hub settings;
  `/s/[store]/(shop)/promo` (`SF-12`) renders the active banner, live flash
  sales, copyable vouchers, and discounted products; server-side checkout
  validates voucher rules and flash-sale time/stock windows atomically and
  records `goods_discount_idr` and `shipping_discount_idr` separately in
  `order_financials`; Vitest proves concurrent usage-cap/stock-cap enforcement
  and Playwright covers `/seller/promotions`, `/s/[store]/promo`, and checkout
  voucher application at 320px and desktop.
- Added assertions (second documentation pass): the discount and included-tax allocation is one pure function (BILL-4, per-line largest-remainder, integer IDR) with committed fixtures; in every fixture the per-line shares sum exactly to the order-level discount and tax, and `goods_discount_idr` and `shipping_discount_idr` equal the sums stored in `order_line_financials`.

### T-47 — Shipment privacy redaction, signal redaction guard, and wave-4 demo seed
- Status: Done (closed 2026-12-14: the block lists no deferred item) — Delivered locally 2026-10-28 (committed in `302cfa4` on `main`; shipment privacy redaction in the inventory, export and `redactOrders`, `purchasePayload` placeholder guard, `.env.example`, demo seed with landing page, feed token and a booked fake shipment per store; report `docs/tracks/t45.md`). No deferred item.
- Primary requirement: PR-4
- Constraints: SEC-19, PRIV-1, PRIV-4, TEN-1, TEN-3
- Dependencies: T-39, T-42, T-43, T-51
- Done when: `shipment` (`tracking_history`, `provider_status`, `last_error`) is
  added to `BUYER_DATA_INVENTORY`, buyer JSON export, and `redactOrders`
  (stripping provider free-text descriptions while keeping status codes,
  timestamps, resi, and amounts); `purchasePayload` in `signals.ts` skips
  hashing placeholder `[dihapus]` values after an override redaction; `.env.example`
  documents `MENGANTAR_PICKUP_ADDRESS_ID`, `MENGANTAR_PICKUP_TIME_ID`,
  `ALLOW_COD_BOOKING`, and `BUYER_DATA_RETENTION_DAYS`; `pnpm db:seed:demo`
  includes a published landing page, a booked fake shipment with tracking, and a
  feed token per demo store. Tests: (1) a Vitest case on the buyer JSON export of an order with a
  shipment asserts that `tracking_history`, `provider_status` and `last_error` are present in the
  export, and the inventory test fails when a free-text `shipment` column is missing from
  `BUYER_DATA_INVENTORY`; (2) after `redactOrders` the provider free-text descriptions and
  `last_error` are stripped while status codes, timestamps, resi and amounts equal their
  pre-redaction values, and a second redaction run changes nothing; (3) `purchasePayload` for an
  order redacted with an override contains no hashed field derived from a `[dihapus]` value, while an
  unredacted order still produces the same hashed fields as before (golden values); (4) the demo seed
  yields, per demo store, one published landing page, one booked fake shipment with at least one
  tracking event and one active feed token, and a re-run is idempotent; (5) `.env.example` lists the
  four variables named above (a script test checks for them); (6) store A cannot export or redact
  store B's shipment rows under the RLS role.

## Goal Mode execution ledger — 2026-10-28 (owner: "lanjutkan development task keseluruhan")

Owner instruction (2026-10-28): continue the whole queue; build everything that needs no further owner decision, completing it on the orchestrator's recommendation; defer anything that needs an owner decision into this queue as an explicit blocked item. Rules of this run: tasks run in dependency order; each editing child runs isolated and its patch is inspected and integrated one at a time; sensitive work (RLS and roles, money, migrations, concurrency, authorization) gets a separate reviewer agent (this repository has no `.delivery/` ledger, so the reviewer record in `BUILD-LOG.md` is the boundary evidence); nothing is committed or pushed unless the owner asks; live provider calls, deployment, DNS, secrets and production grants stay out of scope.

Defaults taken on the orchestrator's recommendation (recorded as DECISIONS D-22, revisable by the owner): OPEN-F3 allow a COD booking with a `pending` shipping debit; OPEN-F6 net a returned prepaid parcel's carried debit against the next released sale of the same store; refund and subscription defaults of D-20; every numeric policy value that has no owner-decided figure is a named setting with a conservative default, never a literal rate.

Wave 1 result (2026-10-28, working tree): T-59 expand, T-60 and T-74 integrated into ONE migration `0011_chain_a_foundation.sql`; reviewed by two separate read-only agents (security-reviewer on RLS/roles/migration: 1 P1, 5 P2, 3 P3; reviewer on capabilities and jobs: 6 P2, 2 P3); every P1/P2 fixed in the tree except the items listed as DEFERRED on T-59, T-60 and T-74; regression tests in `packages/db/test/review-findings.test.ts`.

Parked state (2026-10-28, after commits `302cfa4` and `2ddf5d2`): hosting direction D-23 recorded (Vultr + Coolify + Cloudflare, no Supabase, deploy after local polish); UI/UX polish of Seller Admin, Owner console and public pages done by three review passes (`docs/tracks/ux-*.md`; the external design review of public pages is still open); old 'Partial' task statuses re-audited (`docs/tracks/audit-partial.md`). Current actionable follow-ups (2026-11-04): T-59b/T-59c and decision-free per-task fixes; T-80/T-81 stock and store-write protection, T-82/T-83 auth hardening, T-76/T-77 runtime/migration guards, T-84 container checks and T-85 verification. T-59 contract is NOT decision-free: it needs upgraded consumers and explicit owner approval. Feature continuations T-53 to T-55 and T-71/T-66 still obey their own policy/dependency gates. T-86/T-87 own outstanding spec and research reconciliation; T-88 to T-94 are policy/evidence-gated.

Wave 4 and 5 result (2026-10-28, working tree): T-46, T-48, T-68 (migration 0015) and T-45, T-47, T-52 plus the T-48 review fixes (migration 0016) integrated; independent reviews of T-37 finish, T-46/T-68 and T-48 found 1 P1 (0015 not applicable to a populated database), 4 P2 and 15 P3, all P1/P2 fixed with named tests; the step-up code limiter counts only failed codes. At this wave checkpoint T-52 and T-45/T-47 had not yet been independently reviewed; later reviews are recorded in their task Status lines and BUILD-LOG. This is historical, not the current review state. Evidence: DB suite 73 files, 1384 tests passed; lint, typecheck, `map:check`, `check-spec.py` and the traceability checker clean; populated-database upgrade, build, `verify:docker` and Playwright are recorded in BUILD-LOG.

Wave 3 result (2026-10-28, working tree): T-57, T-37, T-63 and T-50 integrated into migration `0013_chain_a_wave3.sql` (sections T-57, T-37, T-63, T-50) plus `0014_t37_finish.sql` (the T-37 completion and review fixes; it replaces nine guard definitions of 0013 with `CREATE OR REPLACE`); T-37 was delivered in two builds because the first stopped at its working budget. Two independent read-only reviews (T-37 money: 1 P1, 1 P2, 6 P3; T-50/T-57/T-63: 0 P1, 2 P2, 6 P3). All P1/P2 and the cheap P3s are fixed with named tests (`review-wave3.test.ts`, `t37b-review.test.ts`, additions to `t50-*`); the rest is DEFERRED on each task. Evidence: DB suite 57 files, 1005 tests passed; `pnpm lint`, `pnpm typecheck`, `pnpm map:check`, `check-spec.py` and the traceability checker (0 findings) clean; build, `verify:docker` and the full Playwright suite are recorded in BUILD-LOG after the last run.

Wave 2 result (2026-10-28, working tree): T-62, T-49, T-65 and T-73 integrated into ONE migration `0012_chain_a_wave2.sql` (sections T-73, T-65, T-49, T-62; the T-62 definition of `retention_set_period` is the last one and keeps the audit_log/access_event refusal); two separate read-only security reviews (payments: 1 P1, 2 P2, 4 P3; console/mail/tax: 0 P1, 3 P2, 10 P3); all P1/P2 and the cheap P3 fixed with named regression tests, the rest listed as DEFERRED on each task. Evidence: DB suite 39 files, 622 tests passed; `pnpm lint`, `pnpm typecheck`, `pnpm map:check` clean; build, `verify:docker` (70 tables, 38/38 policies, 0 registry differences) and Playwright 127 passed on the integrated tree BEFORE the review fixes (rerun after wave 3).

Wave plan (a wave starts only when the previous one is integrated and verified): wave 1 T-59 (expand step), T-60, T-74; wave 2 T-62, T-49, T-65, T-73 mailer interface; wave 3 T-37, T-57; wave 4 T-48, T-50, T-44/T-45/T-47; later waves follow the build order below. A task that finishes only partly keeps its own Status and lists the deferred slices in its Notes.

Deferred to later development (each needs an owner decision, an external fact or a production step; do not build before it is recorded):
- T-59b (operator tables as `restricted` plus an own Better Auth instance, after T-62) and T-59c (definer function for the store-less audit write and buyer identifiers, with T-57): planned follow-ups of the wave 1 review, no owner decision missing.
- T-59 contract migration (revoking the old table-wide grants) and the production role bootstrap: needs the new web version deployed first (expand/contract) and a production database change, so it needs explicit owner approval at deploy time.
- Operator identity in separate operator tables with its own Better Auth instance (T-59 follow-up "T-59b"): scheduled after T-62 because it rewrites the Owner surface sign-in; no owner decision missing.
- Live-provider behaviour: Q-17 legal review of holding seller COD funds, OPEN-F7 SPX free-return terms, OPEN-F8 provider reconciliation signal, OPEN-F9 Partner API settlement and cashback sweep, Mengantar write test, the Partner Secret rotation, AutoLaris sandbox evidence and vendor status codes, ad-platform test events: everything stays behind its existing gate and uses fake adapters.
- Retention periods for raw callbacks, clicks, logs and audit (OPEN, purge stays OFF), the email provider and sender domain (Q-16), VPS and DNS, tax rates and tax activation (OPEN-T*, dormant), PPN activation, compliance activation: owner or advisor decisions.
- Custom domains (T-15, Q-8 provider), marketplace listing (T-7), MCP builder (T-11, T-20), external affiliate sources (T-56): not accepted for development.

## M3 chains A and B — 2026-10-27 (owner decisions: hybrid shipping, subscription, platform affiliate, global buyer, restructure)

Build order (canonical: 02-PRD, 03-TECHNICAL-DESIGN and 04-SYSTEM-ARCHITECTURE link to this paragraph and do not restate it). It is derived from the `Dependencies:` lines below; whoever changes a dependency updates this paragraph in the same edit. Tasks on one step may run in parallel; a task starts only after every task it depends on has finished.

1. T-51 (restructure, move only). T-44, T-45 and T-47 depend only on T-51 plus finished M2 tasks, so they may run from step 2 on.
2. T-59 (RLS framework and narrow platform grants), T-60 (platform capability grants), T-61 (variant weight).
3. T-57 (buyer identity core), T-65 (tax foundation), T-70 (host dispatch, per-surface sessions, reserved labels), T-73 (real mailer and `mail_outbox` hardening), T-74 (periodic enqueuer, job hardening, retention framework).
4. T-49 (AutoLaris adapter contract), T-58 (buyer portal), T-62 (Owner console shell and approvals).
5. T-50 (subscription billing), T-37 (ledger, COD remittance, payouts, refunds; needs T-60 and T-62 for the approval path), T-63 (store and seller-team account governance), T-68 (issue reports queue), T-69 (Update Log, optional).
6. T-46 (promotions), T-48 (unified Partner Mengantar shipping accounts).
7. T-52 (affiliate data model and attribution).
8. T-53 (affiliate wallet and payouts).
9. T-54 (affiliate portal and Owner console affiliate administration), T-71 (earnings statements and invoice exports).
10. T-55 (affiliate storefront), T-66 (startup tax UI), T-72 (affiliate and buyer account governance).

Deferred and outside the order: T-56 (external affiliate sources), T-64 (Compliance center, after Compliance activation), T-67 (Phase 2 tax, after Tax activation), T-75 (PPN activation readiness). Chain names used elsewhere: Chain A = T-51, T-49, T-50, T-37, T-48 (with T-46); Chain B = T-52 → T-53 → T-54 → T-55; buyer identity = T-57 → T-58. T-59, T-60, T-61 and T-70 were review follow-ups and are accepted by the owner (2026-10-28, DECISIONS D-20); T-73 is still Proposed (pending owner confirmation) as a task contract, although it was built locally on 2026-10-28 except the provider adapter (see its Status). Accepted does not mean built: see each task's Status. Blocks whose Status is not Done or Delivered (including "Slices … delivered locally" and "Expand step delivered locally") are Proposed specifications, not implementation evidence; a delivered block names its evidence in its Status line.

### T-48 — Unified Partner Mengantar shipping accounts and account-scoped reconciliation
- Direction change 2026-11-14 (D-27, ADR-0013): sellers connect their own Mengantar key (T-104, T-105); Partner provisioning is unused for those stores. The Partner path stays closed until a credential of its own exists (ADR-0018).
- Status: Delivered, unused since D-31: sellers connect their own Mengantar account (ADR-0013). Removing the code is T-118. Checked against the code on 2026-12-31.
- Status before 2026-12-31: Delivered locally 2026-10-28 against fake adapters (committed in `302cfa4` on `main`; migrations 0015 section T-48 and 0016; `packages/db/src/shipping/**`, SA-07, SA-53, SC-22; reports `docs/tracks/t48.md`, `t48-fix.md`; 25 + 24 mutation checks). Independent review done; fixed: the 0015 migration failed on any database that already had orders (the account foreign keys are now `NOT VALID` and validated after the backfill; proven on a populated copy of the dev database), tracking stopped for good and a shipped parcel showed `awaiting_account` while the account was being recovered (status kept, tracking re-queued), the platform shipping discount was partly paid by the seller on a courier price rise (frozen `platform_shipping_discount_idr`, one funding formula, `verify:ledger` recomputes it), COD policy per service, hex keys in the key-purpose check, copy gaps with a repo-wide copy-guard test, the Partner client gate checks identity and the test config no longer opens it, stale pending reconciliation batches can be voided, margin approvals are bound to a revision, production sweeps are no-ops without a live adapter and the 409 retry is capped with a daily registration budget. DEFERRED: live Partner transport (owner rotation of the Partner Secret, OPEN-F9, provider documentation or one sanitized sandbox response), live partner booking, COD settlement and cashback sweep (OPEN-F9, write-test approval), effective shipping cashback (owner split rule and rate), partner-terms consent table (notice text), owner prompt for a fresh e-mail after repeated 409 (mailer, Q-16), routing e-mail domain (Q-16), OPEN-F7 and OPEN-F8 gates, SA-35 per-account health, browser specs for the batch-void button. Partner routing defaults OFF (`shipping_control.prefer_partner = false`) until OPEN-F9.
- Primary requirement: PR-27
- Constraints: PR-5, PR-23, BILL-4, BILL-5, BILL-6, DATA-9, UX-17, TD-7, TEN-1, TEN-3, Q-2, Q-12, Q-17, ADR-0006, ADR-0007
- Dependencies: T-34, T-39, T-37, T-51, T-61
- Notes: T-51 because the shipping files move there (CRMON-08 and CRMON-12 are fixed here); T-61 because live booking needs the real parcel weight instead of one kilogram per cart line (CRMON-10).
- Entry gate: before the first provider call the owner has a new Partner credential, kept only in the secret store, and the earlier one no longer works (ADR-0018).
- Done when: existing ARCH-5 SA-07 (`/admin/shipping`) and SC-22
  (`/seller/shipping`) are extended rather than duplicated. Owner console shipping
  setup (`SA-07`) centrally manages Partner Mengantar account provisioning,
  shows Partner API credential health without secret values, configures
  `courier_service_policy` (`cod_allowed`, `return_free`), and sets platform
  shipping discounts, margin rules, and shipping cashback split rules
  (`cashback_rule`, basis points / integer IDR). Bukalaris automatically
  provisions a new Partner-managed Mengantar seller account (`kind = 'partner_managed'`) for every store — even sellers who previously had
  an older external Mengantar account must use the new Bukalaris-generated
  account (using a Bukalaris-controlled per-store routing email or fresh email
  if the address is already known; `own_key` / pasting external keys is
  not supported) — with `platform_master` as fallback. The selected
  `order.shipping_account_id` and immutable `shipping_account_kind`
  (`partner_managed` | `platform_master`) are snapshotted on `order` and
  `order_financials` (DATA-9), alongside `shipping_cashback_gross_idr`,
  `platform_cashback_idr`, and `seller_cashback_idr`; booking, balance reads and
  status polling use that snapshotted account only, with visible
  `awaiting_account` / `awaiting_balance` recovery and no silent account failover.
  The worker-only client keeps to one budget shared in the database
  (`RL-PARTNER-MENGANTAR`). Provisioned `partner_managed` keys are sealed with
  AES-256-GCM under the `shipping_credentials` keyring with a `key_id` in each
  envelope and a re-seal job (JOB-23, SEC-22), write-only and redacted from
  every credential-bearing URL/log/trace. Key recovery fetches the current
  partner key rather than re-registering;
  explicit account/key disablement
  stops retries, quotes and unbooked shipments. Proposed ARCH-5 JOB-08 runs
  bounded reconciliation within the existing worker;
  extended JOB-07 `shipment.book` / `shipment.track` use the snapshotted account
  and preserve account/store isolation and ADR-0006 status semantics. Unknown
  booking outcomes and cancellation use ADR-0006's actual Mengantar identifiers
  and reconciliation rules, never blind replay or an AWB cancellation
  assumption. The source/copy guard enforces white-label `Bukalaris Kirim`
  everywhere (allowing Mengantar only in the one-time Partner onboarding terms
  record and confirmation email if required by Partner API obligations). Vitest
  and Playwright prove Partner account provisioning (including `409` routing
  email handling), signed-body/budget handling, key lifecycle, no-failover
  snapshots, cashback allocation (`ledger_one_cashback_per_order` released on
  delivered + reconciled), and cross-store isolation. Production partner
  base/egress-IP registration, Public API rate limits, SPX free-return terms
  (`OPEN-F7`), COD reconciliation fields (`OPEN-F8`, JOB-33), and Partner API
  settlement/cashback sweep (`OPEN-F9`) remain UNVERIFIED live-use gates.

### T-49 — AutoLaris payment adapter contract and signed-reference callback
- Direction change 2026-11-14 (D-27, ADR-0013): buyer payments run on the store's own AutoLaris key (T-106); the platform account remains for subscription invoices only.
- Status: Deferred (D-79, ADR-0017): the gateway is off and AutoLaris is paused; the adapter runs only against the fake. Checked against the code on 2026-12-31.
- Entry criterion: the owner chooses a gateway. If it is AutoLaris, first a sanitized real answer that proves its paid words and callback; if not, a new adapter in the slot of ADR-0017.
- Status before 2026-12-31: Delivered locally 2026-10-28 against the FAKE AutoLaris adapter (committed in `302cfa4` on `main`; migration 0012 section T-49; `packages/db/src/payments/**`, callback route `/api/payments/autolaris/callback`; report `docs/tracks/t49.md`). Independent review done (BUILD-LOG); fixed: the demo-reset function is owner-connection only, app inserts start pending and empty, the app role cannot read callback bodies, callbacks are capped per attempt, the route checks the signature before rate limiting. DEFERRED: sandbox/real calls and vendor status codes (owner approval and a sanitized observed response), `/submit` details to confirm with AutoLaris (expiry, `callback_url` semantics, `courir_id: 1` account, IP whitelist), callback body retention period (privacy owner), QR image rendering (built since: T-78, `apps/web/src/components/qris-code.tsx`), Owner console screens for unknown instructions and refund obligations (T-37), a refund obligation when a gateway-paid order is cancelled (T-37), subscription-invoice attempts (T-50), a per-reference live adapter wiring through ONE factory shared by handlers and reconcilers (a live adapter must not implement `recoverCreate`; until then only the fake exists).
- Primary requirement: PR-5
- Constraints: PR-18, BILL-1, BILL-2, BILL-4, BILL-7, DATA-10, TD-7, TEN-1, TEN-3, Q-17, ADR-0006
- Dependencies: T-21, T-32, T-51, T-74
- Added assertions (D-21 K and the 99ribu study): the callback is verify-by-pull, so a valid signed reference only records the body digest and enqueues a verification job that calls the provider inquiry; `paid` needs `rc` `00`, status `PAID` and a provider amount equal to the attempt's `total_idr`, everything else is `unknown` or pending and a callback alone never moves money (tests: valid and invalid signature, replayed callback, callback on a terminal order quarantined, generic words such as SUCCESS or DELIVERED never settle, amount mismatch refused); `reff_id` is persisted before any provider call and a retry replays the same one; exactly one instruction field is accepted in a create response; the enabled channel list comes only from the provider's list response; the raw callback body is redacted after the retention period (the period is OPEN and not hard-coded) while its digest stays. Live settlement stays operator-confirmed until the vendor status codes are observed in production.
- Notes: T-50 now follows this task and wires subscription-invoice attempts onto this contract; T-51 because `providers.ts` and its callers move there.
- Done when: the current `PaymentAdapter.createInstruction({storeId, orderId,
  amount}) -> {reference, instructions}` in `packages/db/src/providers.ts` (since
  T-51 `packages/db/src/payments/providers.ts`) is
  replaced end-to-end, including every caller, persistence path, worker and
  payment-instruction screen, without a compatibility shim. Input carries a
  previously persisted stable `reff_id`, selected `channel_code`, customer context
  (ID/name/phone/email), local payment-attempt total and expiry context; the attempt
  contract carries an owner kind (`order` or `subscription_invoice`) and an opaque owner id
  so one adapter serves both without sharing rows. This task wires buyer-order attempts
  only; T-50 wires subscription-invoice attempts on top of this contract, and platform
  invoices are never treated as buyer orders or seller proceeds. Structured instructions
  preserve reference, provider transaction ID, virtual account, unmodified QR payload,
  payment code, URL, `expiresAt`, amount, admin fee and total as applicable instead
  of flattening them into a string. Channels and account fee configuration come
  through runtime `GET /api/h2h/list_payment` (faked locally), never a hardcoded
  availability roster or bill-creating channel probe. The `/submit` path checks
  `rc === "00"` before reading `data`, atomically persists `transaction_id` and
  instructions after the call, never also calls `/create_payment` for the same
  checkout, and leaves unknown outcomes blocked for reconciliation/manual recovery
  rather than creating another bill. The proposed non-physical `courir_id: 1`
  request uses only the account-approved schema profile, with dummy required
  route/dimensions, `cod_value: "0"` and one summary row; Bukalaris account approval
  is required before any real use. `grand_total` is the intended buyer payable;
  Tokophi-observed fee-netting remains UNVERIFIED for Bukalaris until confirmed.
  Expiry encoding uses `YYYYMMDDHHMMSS` in WIB independent of server timezone,
  with returned expiry preserved; `/submit` acceptance of an explicit expiry must
  be confirmed rather than assumed from Tokophi's `create_payment` helper.
  Proposed ARCH-5 HTTP-17 (`POST /api/payments/autolaris/callback`) verifies a
  domain-tagged HMAC signed reference in the payment's callback URL, binds it
  to the resolved local attempt and provider transaction,
  compares signatures in constant time, matches `amount` to the local attempt
  total, rejects invalid/missing configuration and does not accept a reusable
  shared-secret URL token or an assumed custom provider header. It preserves
  idempotency, late-paid quarantine/refund obligations, and paid-state monotonicity
  under ADR-0006. The fake adapter models channel discovery, customer/expiry input,
  every instruction form, logical failures, unknown creation outcome and authenticated
  paid/expired callbacks; Vitest and Playwright prove those paths, wrong-reference
  and wrong-amount refusal, missing-secret failure, no duplicate bill/credit, WIB
  expiry, unchanged QR bytes, a contract-level owner-kind separation case (an order attempt never settles an invoice reference and the reverse; the invoice path itself is T-50) and cross-store denial.
  Real callback settlement stays disabled until a sanitized observed Bukalaris
  callback and AutoLaris confirmation close the `/submit.callback_url` payment-vs-
  tracking ambiguity: Tokophi's handled `trx_id`/`transaction_id`, `reff_id`,
  `PAID`/`EXPIRED` and `amount` are not a published provider guarantee. Advice uses
  provider `transaction_id` and remains observe-only (`02/FAILED` did not prove
  failure in Tokophi); no `inquiry_payment` endpoint is invented. Production IP
  whitelisting (skill reference: maximum five) and Bukalaris account configuration
  remain live-use prerequisites; no real call or provider credential is required
  or authorised to complete the fake/local contract.
- Added assertions (second documentation pass & Tokophi/99ribu AutoLaris blueprint): (1) `parseListPayment` parses `GET /api/h2h/list_payment` where absence from `data` is the sole disabled signal (never probe channels via `create_payment`); (2) `payment_fees` declares explicit `base` per channel (`QRIS` = 0.7% of goods omset `subtotal - goods_discount`, `VABCA` = Rp6.500 flat, other VA = Rp3.000 flat, e-wallet = 3.0% of payable); (3) `/submit` sends the 24-key dummy logistics payload with `courir_id: 1` (exact spelling), `grand_total = String(buyerPayableIdr)`, and WIB `+7h` arithmetic expiry (`expiryStampWib`), and validates `rc === "00"` plus exactly one populated instruction field $\le 2048$ chars; (4) two-phase `request_state = 'in_progress'` coordination commits before network I/O and concurrent callers with the same `request_key` poll `awaitStoredResult`; (5) callback HTTP-17 (on apex host, limit `RL-AUTOLARIS-CB`) verifies domain-tagged 128-bit HMAC `?cb=<reff>.<hmac128>`, binds `boundRef === attempt.reff_id` (403 on cross-order replay), rejects empty identity or $>1$ matches with 400, checks safe-integer amount equality (logging PII-redacted `payCallbackBodyShape` on mismatch), enforces SQL monotonicity `status <> 'paid'` (late `EXPIRED` never regresses `paid`), quarantines late `PAID` on `cancelled`/`returned` orders into a buyer refund without crediting seller/affiliate ledgers, and redacts raw callback bodies after 30 days; (6) JOB-25 (`POST /api/h2h/advice` with provider `transaction_id`, `ADVICE_MAX_POLLS = 24`) treats `rc=02 ket=FAILED` as pending, maps generic words (`SUCCESS`, `DELIVERED`, `PAID`) to `unknown`, keeps `ADVICE_SETTLED = []`, and forbids dead `/inquiry_payment` (404). Every prepaid order pays through our AutoLaris gateway (D-15).

### T-50 — Platform subscription billing, invoices and seller access policy
- Status: Partial; live in production. A bank transfer now extends the period (T-195), terms and grace are set (T-197), VIP (T-198), faktur (T-202) and price notice (T-206) are built. Checked against the code on 2026-12-31.
- Left: the first real subscription payment. It needs the bank account in the settings (two people) and the reminder mails switched on.
- Closes when: on `/admin/billing` two staff members record the first transfer and the invoice shows "Lunas" with the new period; `pnpm --filter @bukalaris/db test t50-console.test.ts t197-terms.test.ts` passes.
- Status before 2026-12-31: Delivered locally 2026-10-28 against the fake AutoLaris adapter and the fake mail transport (committed in `302cfa4` on `main`; migration 0013 section T-50; `packages/db/src/billing/**`, seller `/seller/billing`, Owner `/admin/billing`; report `docs/tracks/t50.md`). Independent review done; fixed: an explicit invoice period is bounded by what is due now (one operator-created invoice for period 24 bought two years of coverage at the monthly price), a lapsed period cannot be paid by invoice id. DEFERRED: real dunning delivery (T-73 provider, Q-16), live VA/QRIS activation (T-49 gates), gateway-fee bearer (DATA-10 OPEN), annual plan and first-month promo (not decided), invoice CSV export (seller part done 2026-12-15, T-71 slice 2; the Owner register stays with T-66 TX-02), PPN tax-invoice documents (T-75), refund of duplicate or void-invoice payments (T-37), review P3s: one unique index per (store, period) across subscription and comp kinds plus the live-instruction check in `grantComp`, seller security clean-up while read-only (done 2026-12-15, D-49), `finance.payout` is refused while unpaid per BILL-7 (owner decision: allow payout requests or net the debt, recommended: allow, because the money is the seller's and the debt is a separate receivable), Local demo-operator capability scope was subsequently added in the UX pass (BUILD-LOG 2026-10-28); this does not grant production privileges. OWNER DEFAULT TAKEN: stores that exist when the migration runs start a fresh 3-day trial (nothing is deployed; reverse by editing the seed before the first production migration).
- Follow-up 2026-12-14 (`task/hardening-batch1`): review P3s closed: one unique index `subscription_invoice_period_uq` on (store, period) for any non-void kind replaces the two per-kind indexes (migration `0030_t50_t70_review.sql`); `grantComp` refuses (`attempt_live`) while an invoice it would void has a live payment instruction (shared `refuseLiveAttempt` with the operator void); `ensureSubscriptionInvoice` treats a comp'd period as covered. Tests `t50-console.test.ts` "T-50 review P3 …" (2), mutation-checked (dropping the check, and narrowing the index to one kind, each failed a named test).
- Follow-up 2026-12-15 (`task/t50-readonly-hygiene`, D-49): read-only billing no longer breaks the owner-only screens: the reads behind a write capability (provider and bank accounts, payment preferences and attempts, a buyer's payment proof file, channels, invitations, marketing destinations, health and feeds, shipping sync, the setup checklist) check the role with `requireRead` and skip the billing gate, so `/seller/payments`, `/seller/payments/transactions`, `/seller/channels`, `/seller/members`, `/seller/marketing` and `/seller/shipping/account` open instead of showing the error boundary, and a payment proof no longer answers 404. Review P3 closed: owner-only `members.remove`, `integrations.revoke` and `marketing.revoke` are in `BILLING_READ_ONLY_ALLOWED`, so removing a member, revoking an invitation, a channel or the feed token, forgetting a marketing token, and removing a bank account or the Mengantar Webhook Secret (still behind step-up) work while unpaid; adding or changing access and removing a provider key (it would stop checkout and could not be undone while unpaid; independent review P2) stay refused. Tests: `test/t50-access.test.ts` "D-49 …" and the allow-list assertion (12 mutation checks, each failed the test; list in `docs/tracks/t50.md`), `e2e/t50.spec.ts` "past due" walks every static Seller Admin screen (HTTP 200, no error boundary) and revokes an invitation.
- Direction change 2026-11-15 (documents only): unchanged and now the only use of platform-owned AutoLaris credentials (ADR-0013 decision 3); subscription is the only platform revenue (D-31).
- Primary requirement: PR-18
- Constraints: BILL-7, DATA-10, UX-17, UX-18, IAM-5, TEN-1, TEN-3, NFR-2, ADR-0008, TD-7; one all-feature Rp175.000/store/month DPP plan, global PPN default OFF, trial/grace defaults 3 days each, no annual/promo assumption; never mix platform invoices with buyer orders or seller proceeds.
- Dependencies: T-51, T-60, T-49, T-65, T-74
- Notes: the existing outbox/payment infrastructure is reused. T-49 is built first, so the `/submit` contract exists when subscription attempts are wired; live VA/QRIS activation still needs T-49 acceptance and the owner-approved provider gates. T-65 supplies the effective `vat_output` `tax_policy_version` that the PPN switch reads. Automated dunning additionally requires T-73 (real mailer) and an approved PR-21/Q-16 sender with delivery-result integration; no dev-outbox/audit-only delivery claim.
- Done when: DATA-10 plan/config versions, one `store_subscription` per store, separate subscription invoices and `subscription_payment_attempt` rows (wired to the T-49 adapter with owner kind `subscription_invoice`) and independent operator `suspended_at` are implemented; cron, seller Pay and Owner console manual-create invoke one invoice creator. Integration tests start concurrent calls from all three entry points for one billing period and assert one invoice ID, one stable payment reference and at most one live/uncertain instruction, backed by actual DB unique indexes (not check-then-insert); expired payment instructions reuse the invoice through a new controlled attempt. Billing periods follow the BILL-7 billing period formula (anchor date, calendar months, stored `period_index`); tests cover a store whose anchor is the 31st and the clamped month ends. Time-controlled tests assert trial/active expiry to `past_due`, grace expiry to billing `suspended`, and confirmed payment/explicit comp coverage to `active` exactly once under callback replay. Direct API and browser tests prove Seller Admin becomes read-only from `past_due`, billing/payment actions remain usable, and data is retained; billing-only debt/suspension does not refuse buyer checkout, while operator suspension additionally refuses it. Paying never clears the operator timestamp; lifting it never clears debt. Comp grants produce audited Rp0 `kind=comp` invoices, correct explicit coverage and no revenue/provider/seller-ledger movement; manual mark-paid records bookkeeping only and grants no entitlement. PPN OFF/ON fixtures preserve existing invoice snapshots, calculate new tax only from the effective-dated `vat_output` `tax_policy_version` value (DATA-15, delivered by T-65; there is no hard PKP gate, see the PPN assertion below) and show DPP/PPN/total separately. Store A cannot list/open/pay store B invoices; unauthorized operators/staff cannot change plan, comp, suspension or invoice records. Provider-timeout/replay/exact-amount tests exercise the T-49 `/submit` adapter through `subscription_payment_attempt`, without treating a payment return as settlement. Vitest/integration and Playwright at 320px/desktop cover status banners, invoice detail/back, payment recovery, read-only denial and keyboard flow; record executed commands/results during implementation, not in this Proposed task. Production automated dunning remains gated until actual mail delivery evidence exists.
- Added assertions (second documentation pass, owner decision D-17, & Tokophi billing blueprint): the periodic invoice job JOB-09 is enqueued by T-74 JOB-21; `createSubscriptionInvoice` uses entropy-safe numbering (`SUB-<ts9><hex3>`) and real channel codes (`VABCA`, `QRIS`, never bare `"BCA"`), reuses pending invoices backed by a partial unique index, compares settlement to the attempt's `total_idr`, and extends `store_subscription.current_period_end` under a `SELECT ... FOR UPDATE` row lock from `max(now, current_period_end)` with month-end clamping; the unique index per period excludes `void` invoices; this task provides the billing-job freeze switch used after a restore (14, RUNBOOK). PPN is OFF by default (D-17): the Owner console switch needs `tax.manage`, a confirmation dialog (stating that legal and tax documents and PKP status are the owner's responsibility) and a required reason, and is audited; it is not four-eyes, there is no `billing.ppn_toggle` capability and no hard PKP gate. A switch applies to new invoices only and never rewrites an issued invoice. The rate is an effective-dated `vat_output` policy value (T-65) and is never in code; no 11% literal is computed or stored, and COD-fee VAT is 0 while PPN is off. The company (PT) legal documents are not issued, so invoice documents and e-Faktur readiness are deferred to T-75.
- Follow-up 2026-12-16 (the 2026-12-16 batch): the Owner console e2e expected its new store on the first page of `/admin/billing`, which lists 50 stores a page by store id. Once earlier specs had created 50 stores, the store was on page two (CI run 49709376625, the only failure among 400 tests). The test now opens the list at its own store (`?after=`).

### T-51 — Restructure one Next.js app and database contexts without behavior changes
- Status: Done locally 2026-10-28 (committed in `14772b1` on `main`; nothing deployed). Move-only restructure applied: `apps/web/src/app` routes sit in surface route groups `(platform)`, `(operator)`, `(seller)`, `(storefront)`, `(checkout)`, `(identity)`, `(public-services)` with unchanged URLs; `packages/db/src` is organized into `platform/`, `seller/commerce/`, `storefront/`, `shipping/` (with `mengantar/`), `payments/`, `ops/` and `ops/jobs/`. `schema.ts`, `client.ts`, `index.ts`, `migrate.ts`, `seed.ts`, `local-roles.ts`, `worker.ts` and `cleanup.ts` stay at the root as thin entry points, so the Coolify commands, the RUNBOOK commands and the Dockerfile needed no change. No `billing/`, `buyer/`, `affiliate/`, `tax/` or `(update-log)` scaffold exists (future-only contexts stay documented). Observed evidence (2026-10-27/28): route entries 64 before (47 pages, 17 handlers) and 64 after, 0 URL differences between the before and after route manifests; `pnpm --filter @bukalaris/db generate` reports "No schema changes, nothing to migrate" and `git status` shows no new or changed file under `packages/db/drizzle`; `pnpm map:check` ok (64 route files, 72 map rows); `pnpm lint`, `pnpm typecheck`, `pnpm build` green; DB suite 22 files / 229 tests green; Playwright suite green after the T-70 work (see T-70 for the final counts). ARCH-5 locators: 208 backticked path tokens were rewritten mechanically to the real new paths (a token is rewritten only when exactly one new location exists on disk). **Gaps recorded, not hidden:** (a) a golden table of the pre-move `proxy()` was not captured before the move; the move itself changed only imports in `proxy.ts`/`host.ts` callers, and T-70 then replaced the dispatch with the DOM-5 table (`packages/db/test/host.test.ts`), so before/after identity of the old proxy is argued, not measured; (b) the `*.localhost` Playwright project was delivered with T-70 (`e2e/host-mode.spec.ts`), not before the move; (c) `pnpm verify:docker` was not run (the standalone build that Playwright runs was); (d) the narrative parts of ARCH-5, BUILD-LOG, the track reports and the AGENTS.md "Parallel tracks" table still cite pre-move flat paths in places.
- Primary requirement: PR-14
- Constraints: PR-7, PR-10, PR-11, TD-7, ARCH-5, ARCH-6, ADR-0005, ADR-0008, ADR-0010, D-2, D-3, D-4, D-9, TEN-1, TEN-3, DOM-1, DOM-3, DOM-4, IAM-3, PRIV-2; one `apps/web` application; store remains the seller tenancy root; moves do not activate proposed hosts, implement subscription/affiliate/buyer/update-log behavior or change SQL definitions; migrations stay append-only. Production target hosts are `owner` (Owner console), `app` (Seller Admin), `affiliate` (Affiliate portal), `buyer` (Buyer account portal), `logs` (public Update Log), seller slugs and the configured platform checkout origin; `berkah` and `bos` are retired/reserved-unused. The reserved platform and infrastructure labels are documented here and in 08-DOMAIN-ROUTING and are enforced by T-70, not by this move-only task; the distinct affiliate storefront subtree is retained.
  Target boundary: document the proposed `(buyer-portal)/buyer/` route group, `/buyer` exact-host dispatch and `buyer/` data context owning platform-level buyer identity tables without empty routes/tables in this move-only task; buyer identity behavior belongs to ADR-0010 and PR-7. Owner console, Seller Admin, Affiliate portal and Buyer account portal each require separate host-only cookie scopes and session audiences, never shared or parent-domain sessions; buyer sessions grant no admin capability. T-51 preserves existing behavior while recording these feature-activation gates; it does not implement new login or identity behavior.
  Update Log boundary: document `logs.bukalaris.com` (public, read-only product Update Log; not the internal Log System `/admin/logs`, PR-11), the proposed `(update-log)/updates/…` route group, exact-host dispatch to `/updates` (GET/HEAD only; `/checkout*` and `/api/…` not served), reserved label `logs`, and the `platform/updates` sub-module as route/context documentation only: no route files, tables or proxy dispatch are created in this task. The Update Log carries no session, no authentication cookie and no personal data; authoring happens only in the Owner console on `owner.bukalaris.com`. The existing `proxy.ts` nonce CSP and request-id cookie are left unchanged (a cacheable public host needs a host-specific change in its own feature).
- Dependencies: T-1, T-2, T-12, T-27
- Notes: use the current merged M2 baseline. T-37, T-44, T-45, T-47, T-48, T-49 and T-61 depend on this task because they change files that move; T-70 (host dispatch, per-surface sessions, reserved labels) and the rest of the order follow it. T-37 is not absorbed into this restructure.
- Done when: a checked before/after inventory maps every existing route entry (baseline: 47 pages and 17 handlers, 64 total) and every ARCH-5 background entry one-to-one with stable page/HTTP/job IDs; any independently approved intervening additions are explicitly reconciled, and no effective URL/method is lost or duplicated. Existing route subtrees move under surface route groups with unchanged public paths, layout inheritance (including LP outside the shop shell and checkout outside all storefront shells), auth/action/handler behavior, host/path rewrites, `/checkout*` and `/api/…` bypasses, security headers, cookies and job payloads. `packages/db/src` is organized into platform, billing, buyer, seller/commerce, storefront, shipping, payments, affiliate and ops/jobs ownership boundaries without empty feature scaffolds: existing material is mechanically moved, future-only context ownership (including `platform/updates`) is documented, and actual feature files arrive in their own tasks. All callers, package exports, tests, Drizzle discovery, command/configuration and image-tracing references point to the new locations; obsolete flat paths and broad privileged compatibility re-exports are removed, not shimmed. Owner/app/platform role separation, forced store RLS, transaction-local `app.store_id`, compound foreign keys and restricted platform-pool access remain unchanged. Schema comparison produces no schema-change SQL from moves, all pre-existing migration files/history remain unchanged, and mixed `schema.ts` declarations are moved/extracted without duplicate definitions. The implementation owner records green `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm e2e` after the complete restructure, including existing tenant-negative, checkout, host/path and background-job coverage; move steps retain the previously green affected checks. The after-inventory shows the route entry count unchanged (64, plus any reconciled additions): no `(update-log)`, `(buyer-portal)`, `(affiliate-*)` or `updates` route file exists after T-51. ARCH-5 is regenerated against the resulting checked revision with real new locators, stable IDs and preserved implementation statuses; ADR-0008/TD-7 and Domain Routing document all eight surfaces (the seven product surfaces plus the public Update Log), the buyer context, the `platform/updates` placement, retired `bos`, reserved-label collision rules (including `logs`) and separate host/session activation requirements while distinguishing moves from proposed host/affiliate/billing/buyer/update-log behavior. The target host inventory and Mermaid surface map explicitly include `owner.bukalaris.com`, `buyer.bukalaris.com` and `logs.bukalaris.com`; no buyer session is documented as granting admin authority, and the Update Log is documented as distinct from the Log System.
  Move-proof artefacts (so that "unchanged" is shown, not asserted): before and after the move the implementation owner captures (a) a golden table of today's `proxy()` results for host × path × method, including `*.localhost` host mode and the `/checkout*` and `/api/…` bypasses, and the two tables are identical; (b) a Playwright project that runs the existing host-mode scenarios on `*.localhost` (the current Playwright config covers only localhost path mode); (c) a route-manifest diff showing no URL or method lost or duplicated; and (d) an empty `drizzle-kit generate` plus unchanged hashes of the existing migration files. The Coolify start commands and the RUNBOOK paths for `worker.ts` and `cleanup.ts` are updated in the same change (or root entry points are kept), and DEPLOY-COOLIFY and RUNBOOK are listed as update targets of this task.
- Added Done-when items (second documentation pass): the context list in ADR-0008 and TD-7 also includes the `tax/` data context and the `(public)` route group; `worker.ts` and `cleanup.ts` stay as thin root entry points. The behaviour changes CRUXR-02, CRSEC-01, CRSEC-02, CRSEC-03, CRSEC-05 and CRUXR-03 are not part of this task (T-70, T-59, T-62).

### T-52 — Implement platform affiliate data model and checkout attribution
- Status: Partial; live in production. Most deferred parts were settled by later work: rates, window and hold by D-31 and T-108, link clicks on the store host by T-103 and T-108, screens by T-110, order races by D-50. The checkout takes no typed code since T-215 (D-113). The click retention period is part of T-74. Checked against the code on 2026-12-31.
- Left: blocking an affiliate answers "not found" for an unknown id and saves a known one, so a store owner can test which ids exist (`blockAffiliate` in `packages/db/src/affiliate/seller.ts`; it has a screen since T-214, and its comment says otherwise). The product list for affiliates across stores waits with T-55.
- Closes when: a test in `packages/db/test/t108-membership.test.ts` shows that an unknown affiliate id and one without a tie to the store get the same answer.
- Status before 2026-12-31: Slices 1 to 3 and the added assertions delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0016 section T-52; `packages/db/src/affiliate/**`, `GET /r/[token]`, checkout hook, JOB-20, JOB-27 registered OFF; report `docs/tracks/t52.md`; 33 mutation checks). DEFERRED: cross-origin click continuity (first-party storage and handoff decision; link attribution works on a shared origin, typed codes everywhere), window length (7 days placeholder), rate bounds (100 to 2000 bps placeholder), risk thresholds, platform fee on commission (not applied) and click retention period and notice text (owner decisions), the programme-limit writer and every screen (T-54), commission void/credit/hold/wallet (T-53), wiring the SA-18 queue to the fraud counters. Independent review done (2 P2, 5 P3): fixed: a buyer phone with no canonical Indonesian key (`+0812…`, `812…`) now suppresses and counts the commission (fail closed) instead of skipping the self-referral check, the click limiter checks the visitor's IP first and spends a link's budget only on capture-eligible navigations (HEAD, `<img>` and one noisy IP could use up a link's budget and flag its owner). DEFERRED P3s: (closed 2026-12-15, D-50: the plan/record race and the variant touch deadlock), the catalog projection keeps unpublished product data and does not react to store status changes, `blockAffiliate` reveals whether an affiliate id exists, the click retention sweep should also require `expires_at <= now()`.
- Follow-up 2026-12-15 (`task/t52-attribution-locks`, D-50): the order transaction decides the attribution once. `affiliate_resolve_core` takes a shared store eligibility lock before it reads and share-locks the chosen code or link row with its affiliate and membership. Block, unblock, membership review, programme freeze (`lockStoreEligibility`), an operator making an account active (every store where it is a member) and the automatic approval in `affiliate_apply` take the exclusive form first, so they wait for an order between its plan and its record instead of failing it (a block, revoke or freeze) or moving its attribution (an unblock, a membership or account reactivation, an automatic approval). The wait is bounded at 5 s, then `busy`. A stock count crossing zero no longer touches `affiliate_offer` inside the order (two orders on variants of one product deadlocked): `affiliate_stock_enqueue` leaves an ID-only `affiliate.offer.stock` job and the worker touches the offer after the commit. Migration `0036_t52_attribution_locks.sql` (CREATE OR REPLACE from the `0029` bodies, freeze check kept; two new definer functions in `DEFINER_FUNCTIONS`). Tests: `test/t52-race.test.ts` (a lock barrier holds an order between plan and record: block, code and link revoke, unblock, membership and account reactivation, automatic approval and freeze wait for the order itself (`pg_blocking_pids`, not the barrier; the freeze with the order paused before its line rates); a frozen store places orders without attribution (the `0029` freeze check kept); the 5 s bound refuses with `busy`; two orders on variants of one product do not deadlock and leave the stock job), `test/t52-catalog.test.ts` (the sell-out reaches the catalog through the job). Mutation checks in `docs/tracks/t52.md`. Left (same failure class, outside D-50, already on `main`): `affiliate_line_rate` share-locks only the seller policy row, so archiving a product that uses the store default rate between the plan and the record fails the order ("a line rate … does not match"); share-locking the product row too needs a deadlock review of the seller product edits first.
- Follow-up 2026-12-16 (`task/g5-product-share-lock`, D-64, docs audit G5): the remainder left by the D-50 follow-up is closed. `placeOrder` reads the cart's lines with `FOR SHARE OF product`, so an archive, retitle or kind change of an ordered product waits for the order, and `affiliate_line_rate` reads the same product at the plan and at the record. The lock is taken before the order's variant locks, in the order the seller product edits lock; D-64 records the deadlock review and the rejected alternative (locking inside `affiliate_line_rate`, which deadlocks with a kind change). No migration. The separate review (CHANGES NEEDED: 1 medium, 3 low, 1 info) found the first ceiling wrong: PostgreSQL grants a new shared lock past a waiting `FOR UPDATE`, so overlapping orders could keep a product save waiting, its connection held, without end. Every exclusive product lock of a seller write (`updateProduct`, `updateProductFeedAttributes`, the four digital access-content writers) now goes through `lockProduct` (`catalog.ts`): 5 s in all, then `busy`, as D-50 (a `statement_timeout` since the second review below). The review's other points: D-64's writer list completed (the access-content writers, `addVariant` and `duplicateProduct` shared, key-share locks through foreign keys); the lock strength pinned by a test; the variant-edit test awaits the edit; the opposite lock order of `updateVariant` and a kind change (two seller saves can deadlock, no order involved) recorded in D-64 as pre-existing. Tests in `test/t52-race.test.ts`: an archive of a product on the store default rate waits for an order between its plan and its record, and the order keeps its rate and its attribution; a kind change waits for an order that already holds a variant, without a deadlock, and is then refused; a variant edit is not queued behind an archive that waits for the order; a bare `UPDATE` of the product waits for the order (the lock is shared, not key-shared); an archive, a feed-attribute save and an access-note save behind an order held past 5 s are refused with `busy` and the order completes; every exclusive lock and write of a product row in the package comes after `lockProduct` (a source scan; fourteen pinned sites since the second review). Mutations: seven, each failing a named test and restored: without the lock the archive, variant-edit, bare-update and busy tests fail; with the lock only inside `affiliate_line_rate` the kind change fails with `deadlock detected` and the variant edit fails; `no key update` fails the variant edit; `key share` fails the bare update; `lock_timeout` 0 times the busy test out; the timeout not turned into `busy` fails it; the feed writer without `lockProduct` fails the scan and times the busy test out. Runs: `heavy-run --lock bukalaris-vitest`, first draft: 15 affected files 302/302, full suite 1826/1826; after the review fixes: 19 affected files 395/395 (445 s), the full `@bukalaris/db` suite 102 files, 1829/1829 (1515 s); e2e with the batch. Track report: `docs/tracks/t52.md`, "Follow-up 2026-12-16". Second review (separate agent, of the batch commits; CHANGES NEEDED, all fixed): (1) a lock timeout counts each wait apart, and PostgreSQL hands the shared lock from one overlapping order to the next, so `lock_timeout` 5 s did not bound a save behind a stream of orders: `lockProduct` now sets `statement_timeout` 5 s (57014 or 55P03 → `busy`), and a test holds two overlapping orders of about 3 s each: the save is refused after 5 s in all (4.9 to 5.9 s measured), the product unchanged; (2) the source scan read select chains only: it now pins every `FOR UPDATE` or `FOR NO KEY UPDATE` select of `product`, every update, delete or insert of `product_access_item` and `product_access_note` and every update or delete of `product` in `src/**`, raw SQL that writes or locks `product`, and every SQL function in `drizzle/` that updates, deletes or locks `public.product` (today `product_access_guard`), each after `lockProduct` in its function; (3) D-64 said `addVariant` never waits: its `affiliate_variant_insert_touch` trigger waits for orders holding the offer like a price change, and media writes fire `affiliate_media_touch`; recorded with the unbounded offer-touch waits (pre-existing, no lock cycle). Mutations after the review, each failing a named test and restored: the bound per wait (`lock_timeout`, PERWAIT) fails the overlapping-orders test (`saved` instead of `busy`); no bound (NOTIMEOUT) fails it, the busy test and the scan (20 s timeouts); 57014 not mapped (BUSYCODE) fails the overlapping and busy tests; the feed writer without `lockProduct` (UNWRAPPED) fails the scan, the overlapping and the busy tests. Runs after the review: `heavy-run --lock bukalaris-vitest`, the 22 affected files (`t52-race`, `t63-governance`, `t110-affiliate-helpers`, the catalog, checkout, digital, taxonomy, promotions, money-boundary, erasure and contract suites) 397/397 (403 s); the full suite and e2e with the batch. Delta review (separate agent, APPROVE WITH NOTES): `lockProduct` now puts the transaction's own `statement_timeout` back instead of `0`, tested (RESET0, NORESET); the scan also catches raw `update public.product`, `${product}` in raw SQL, a product upsert, `selectDistinct` and quoted or lowercase function headers (RAWPUBLIC, UPSERT, FNQUOTED each fail it), and D-64 now calls it textual; 57014 is also a cancelled query, recorded in D-64. Details in `docs/tracks/t52.md`.
- Follow-up 2026-12-16 (`task/variant-lock-order`, D-64): `updateVariant` took its variant for update before the product, and a kind change (`updateProduct`) takes the product before its variants, so a variant edit and a kind change of one product made at the same moment could deadlock (PostgreSQL aborted one with 40P01; recorded in D-64 as pre-existing). `updateVariant` now reads the variant's product id, takes the product shared, then the variant for update, as the order does; D-64 updated. Test in `t52-race.test.ts`: "a variant edit takes its product before its variant, as the order does: a kind change that holds the product and then locks its variants does not deadlock with it (D-64)" holds a kind change between its two locks. Mutation: the old order put back (OLDORDER) fails it with the variant edit aborted as `40P01`; restored. Runs: `pnpm --filter @bukalaris/db typecheck` exit 0; `heavy-run --lock bukalaris-vitest`, 9 affected files 153/153 (169 s); after the review, 11 files (adding the `tenant-isolation` and `shipping` callers) 175/175 (160 s). Review (separate agent): APPROVE WITH NOTES (3 low, 2 nits), all fixed: the track report (row 17), the two caller files, the test's cleanup when it fails, the variant lock also matching the product id, and D-64's wording, including the bounded wait a `lockProduct` save can now meet behind a variant edit.
- Follow-up 2026-12-14 (`task/p3-review-batch`): review P3s. Fixed: the click retention sweep also requires `expires_at <= now()`, so a retention period shorter than the attribution window cannot retire a live click (migration `0032_p3_review_batch.sql`, CREATE OR REPLACE with the same signature, owner and grants; test `t52-click.test.ts` "review P3: …", mutation-checked). Left: the block/link-revoke race between plan and record (needs a lock inside `affiliate_resolve`/`affiliate_record_attribution`), the variant touch trigger (needs an ID-only job), the catalog projection, and `blockAffiliate` revealing an id. `blockAffiliate` has no UI caller yet, so the last one is unreachable; T-54 must fix it with the screen.
- Direction change 2026-11-15 (documents only): attribution rules stand; T-108 adds the active-membership requirement and removes the commission deduction from the seller sale, and the click route moves to the store host (C-D1, T-103, T-108).
- Primary requirement: PR-28
- Constraints: PR-7, DATA-11, IAM-3, IAM-13, PRIV-2, PRIV-7, BILL-8, TD-5, TD-7, ADR-0005, ADR-0009; one store per order, platform-owned affiliate identity, seller RLS unchanged, source `bukalaris` only. Attribution window, applicable platform-fee policy and production click retention/notice require owner acceptance; no imported defaults. Because all orders (prepaid and COD) run through Bukalaris's unified shipping and payment system (D-15, D-16), all opted-in seller orders are eligible for attribution and commission.
- Dependencies: T-51, T-59, T-50, T-48, T-49, T-37, T-57, T-70, T-74
- Notes: the affiliate window and privacy decisions are recorded in ADR-0009 (the retired T-8 no longer owns them); an optional buyer account is not required. T-57 supplies the canonical phone used for self-referral.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Add the DATA-11 affiliate identity, seller settings/offers/blocks, catalog, link/click and attribution schema in the T-51 bounded contexts. Keep separate affiliate account references rather than seller-owned accounts. Add matching-store/matching-affiliate foreign keys, one `UNIQUE(order_id)` attribution, source `bukalaris`, globally unique normalized affiliate code, and immutable order-financial base/rate/commission snapshots. Outbox projection processes opt-in/change/withdrawal idempotently and ignores stale revisions without broadening seller-table RLS.
  - Slice 2 — Implement one server-side resolver shared by existing seller storefront/LP and platform checkout: valid typed code wins; otherwise last eligible server-captured click within the accepted window for the destination seller. Unknown/expired/revoked/blocked selectors do not fail an otherwise valid order; a chosen canonical-phone self-referral silently earns nothing and does not fall back to another affiliate. Opaque first-party click ids are server-timestamped and target-bound; carry them only through a validated checkout handoff, never through shared admin cookies or buyer PII in URLs. Approved retention cleanup removes raw clicks without deleting financial attribution evidence.
  - Slice 3 — In the order transaction, recheck current account, seller opt-in/block and rate bounds; reuse canonical checkout discount allocation, calculate eligible net-goods commission with integer IDR/basis points and one final floor, freeze line snapshots/total and deduct from the seller sale amount (`order_line_financials`). Non-opted-in lines earn zero; shipping/tax/gateway/platform fees are excluded. Rate changes never reprice old orders; order rollback leaves no orphan commission or deduction.
  - Execute focused Vitest policy tests plus real-PostgreSQL integration cases through `pnpm --filter @bukalaris/db test`: mixed product rates/discounts, zero base, typed/link precedence, exact window boundary, expiry, self-referral, blocked offer/account, tampered click target/time, stale/replayed outbox events and failed transaction rollback. Coordinate concurrent attempts against the same checkout/order and assert exactly one immutable attribution and deduction, including a direct duplicate insert rejected by the database. Store A cannot read/mutate B offers/blocks/order snapshots under the application RLS role; same-store success and intended cross-store public catalog discovery remain valid. Affiliate A cannot read B private attribution/click data or buyer PII.
  - Execute focused Playwright coverage through `pnpm --filter @bukalaris/web e2e`: link/code guest checkout and existing LP handoff preserve the selected seller and attribution; malformed/expired/self-referral selectors still place an order; duplicate submit does not duplicate commission. Assert affiliate-facing/public responses contain no buyer contact/order identifiers and forged cross-store click/handoff cannot change checkout authority. Record observed results only when executed; this task block claims no passing tests.
- Added assertions (second documentation pass): the click entry point is HTTP-27 `GET /r/[token]` on the apex host, captured on top-level navigation only with Sec-Fetch checks and the `__Host-bl_click` cookie, limited by `RL-CLICK` and `RL-CODE` (SEC-20). This task owns JOB-20 `affiliate.catalog.project` and JOB-27 `retention.affiliate_click` (off until the retention period is decided); a full `affiliate_catalog` rebuild command comes from T-74. The commission base is read from `order_line_financials`. Phase 1 fraud counters (click flood, self-referral, repeated code failures) feed the SA-18 risk queue; tests cover non-navigation requests, cookie stuffing and the rate limits.

### T-53 — Implement affiliate wallet, commission release and payouts
- Direction change 2026-11-14 (D-29, ADR-0015): SUPERSEDED in this form. No platform wallet or payout; replaced by T-108 and T-109. Do not start.
- Status: Superseded by T-108 and T-109 (D-29, ADR-0015): the seller pays commission outside Bukalaris
- Primary requirement: PR-28
- Constraints: BILL-8, DATA-11, IAM-13, PRIV-2, PRIV-4, PRIV-6, PRIV-7, NFR-2, ADR-0006, ADR-0009. Commission is eligible across all opted-in orders (prepaid and COD) only when the order is delivered AND the seller's sale is released (D-14), then after `affiliate_hold_days` (decided default: **3 days**, Owner-configurable in `SA-12`); pending attribution is not wallet cash. Commission platform fee and payout minimum/method remain OPEN. Tax rates are advisor-confirmed, versioned settings, never hard-coded or inferred from unverified secondary summaries.
- Dependencies: T-52, T-37, T-65, T-60, T-62, T-74
- Notes: T-65 supplies the tax tables and the payout tax hook, T-60 the `affiliate.payout.process` grant and T-62 the `approval_request` four-eyes service used when a payout is decided.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Add signed append-only `affiliate_ledger_entry`, `affiliate_payout`, immutable payout allocations from DATA-11 (tax identity, tax settings and tax policy tables belong to T-65/DATA-15, not here). `affiliate_payout` carries the always-set `tax_setting_version_id` and the nullable `tax_computation_id` with the composite foreign key to the T-65 `tax_computation` and the CHECK that `tax_computation_id IS NULL` implies `tax_idr = 0 AND net_idr = gross_idr`; a real-PostgreSQL test rejects a payout whose amounts disagree with its computation. Partial unique credit/payout/reversal indexes enforce one effect per attribution/payout (there is no `commission_void` ledger kind). Derive balances from ledger sums without an inner order join. The existing single order-status writer sets the snapshotted delivery eligibility once, handles skipped provider transitions and calls commission effects transactionally; readiness is derived from the sale's released state plus `affiliate_hold_days`, not a stored state.
  - Slice 2 — Credit exactly once only after the order is delivered, the seller sale is released and `affiliate_hold_days` (default 3 days) have passed (the release job reads the sale's released state). A return or cancellation before delivery voids the attribution as a state change with no wallet entry; there is no `commission_void` ledger kind and no `unfunded` state. Paid-out commission is never reversed automatically: a late claim after payout is an explicit manual correction (`adjustment`). Support partial payouts through immutable commission allocations; release/payout writers share the per-affiliate transaction advisory lock and consistent row-lock order. Processing transfer stays in reconciliation until a confirmed outcome, never an assumed reversal.
  - Slice 3 — Implement own-wallet payout request and restricted platform processing: acquire the affiliate advisory lock, re-read available funds, call the T-65 payout tax hook (identity gate only when `tax_identity_required_for_payout` is ON, computation only when `withholding_enabled` is ON; startup defaults give tax 0 and net = gross), snapshot bank/gross/tax/net, reserve gross with one debit and allocations in the same transaction, and enforce `gross = withheld_tax + net_transfer` (withholding liability and remittance are deferred T-67). Marking paid records verified disbursement evidence with no second debit; rejection inserts one exact opposing reversal. Unknown transfer remains processing; later bank/policy edits cannot rewrite snapshots. Do not invent a provider payout endpoint.
  - Execute Vitest policy tests and real-PostgreSQL integration cases through `pnpm --filter @bukalaris/db test`: no release at shipped/payment-only, before/exactly-at/after the hold, repeated delivery/job, return before delivery voids without a wallet entry, payout races, simultaneous withdrawals, rejection replay and no-order payout entries included in wallet sums. Assert one-writer transition outcomes and no duplicate credit, debit or reversal. With the startup defaults a payout carries tax 0 and needs no identity; the gate and computation cases (missing identity, unconfirmed policy, fixture policies, immutable snapshots, no statutory rates asserted) are proved in T-65.
  - Execute focused Playwright coverage through `pnpm --filter @bukalaris/web e2e` on the existing buyer/seller order surfaces: place an attributed guest order, advance its legal fulfillment states, and inspect authoritative test-database outcomes to prove no wallet credit at shipped or before the seller sale is released and the hold has passed, one credit after the controlled release and hold gate, and no duplicate credit after repeated completion. Use synthetic accounts/policies and a controlled clock/job test seam; no sleep, real transfer or future portal UI is required for this slice. Seller B cannot advance seller A's order or trigger its commission effects.
  - Execute authorization and service-boundary tests: affiliate A cannot read/request B wallet/bank/payout (tax identity isolation is covered by T-65); seller A cannot reach affiliate finance; narrow worker/platform grants cannot mutate unrelated records. Full bank/phone/tax values never reach an unauthorized DTO, log or export. Clock-controlled click cleanup leaves ledger/withholding reconciliation unchanged. T-54 supplies browser acceptance for these completed services; no standalone payout UI or future live-provider result is claimed here.
- Added assertions (second documentation pass and owner decisions D-16 / D-19, 2026-10-27): the affiliate lock order is the two-key form in ADR-0009 (order row, store, affiliate); bank changes use the `affiliate_payout_destination` controls (step-up, notification of the old contact, account-holder-name check, and a mandatory **72-hour hold**, default 72 hours, Owner-configurable, D-19); four-eyes sits on approve-for-transfer under `affiliate.payout.process`, mark-paid only records evidence; JOB-26 `affiliate.commission.release` is enqueued by T-74 JOB-21; the payout-job freeze switch exists for restores. All opted-in orders (prepaid and COD) are eligible; an order in transit, returned or cancelled earns no commission; a credit is booked only after the order is delivered and its seller sale is released through T-37 reconciliation (D-14), then after `affiliate_hold_days` (decided default: **3 days**, Owner-configurable); a late claim after payout is an explicit manual correction (`adjustment`), never automatic.

### T-54 — Build affiliate portal, seller opt-in and Owner console affiliate administration
- Direction change 2026-11-14 (D-29, ADR-0015): re-scoped to T-110 (store membership, shared statement, payment records, arrears queue). Do not start from this block.
- Status: Superseded by T-110 (D-29)
- Primary requirement: PR-28
- Constraints: DATA-11, BILL-8, IAM-1, IAM-3, IAM-13, PRIV-2, PRIV-6, PRIV-7, UX-19, UX-20, TD-7, ADR-0008, ADR-0009. Separate affiliate account/login/role, server-side authorization, platform ownership, aggregate-only referral outcomes and data-layer masking; no secret dashboard-link login or buyer-account substitute.
- Dependencies: T-53, T-60, T-70
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Implement the separate affiliate portal login/account and explicit role context, application/review status, own profile/link management and approved cross-store catalog discovery. Seller/Owner console sessions do not implicitly authenticate the portal; affiliate sessions cannot reach seller/Owner console powers. Show own aggregate referral outcomes, available/pending obligation totals and own wallet/payout history without individual buyer orders or raw click records. Surface pending/suspended/rejected/empty/error states and recovery per UX-19.
  - Slice 2 — Implement seller default rate, per-product explicit opt-in/override and individual affiliate block controls under own-store capabilities. Default is closed. Owner console bounds reject invalid rates; a seller cannot approve platform affiliate accounts or expose other sellers' settings. Publication/rate/withdrawal changes feed the catalog outbox and never reprice frozen commissions. Seller-account COD funding uncertainty is shown as the accepted gate, not advertised as funded earnings.
  - Slice 3 — Implement restricted Owner console affiliate review/suspension, platform rate/hold/window settings and payout processing/reconciliation views under separate grants. Advisor confirmation and open-policy decisions are real release gates, not prefilled production defaults. Provide the affiliate protected bank submission and own payout request flow using T-53 (the optional tax identity form is T-66); show missing-funding reasons, plus identity or policy reasons only when the T-65 flags are ON, without leaking protected identity. Audit approvals, blocks, policy changes and finance decisions; data-access projections mask bank/phone before HTML/RSC/JSON/export serialization.
  - Execute focused Vitest authorization/data-projection cases through `pnpm --filter @bukalaris/db test` and Playwright journeys through `pnpm --filter @bukalaris/web e2e`: affiliate application -> platform approval -> discovery of opted-in products from two seller stores -> link creation -> aggregate outcome -> own payout (no tax gate in startup mode); seller opt-in/override/block and Owner console suspension/review/payout rejection/paid bookkeeping. Prove same-context success and cross-store/cross-affiliate denied requests, stale-session revocation and insufficient-capability denial with no side effects. A seller block affects only that seller; account suspension stops new attribution without deleting earned money.
  - Inspect browser responses and authorized exports, not only visible text: no buyer name/phone/email/address/payment/order id/number or raw clicks are present in affiliate HTML, RSC/JSON or exported outcomes; no unmasked bank/phone/tax identity (where captured) reaches an unauthorized role. Direct URL/ID manipulation cannot read B storefront drafts, links, wallet or tax data (where captured). Mobile/desktop and keyboard flows expose required pending/success/error states from UX-19/UX-20. Record exercised results; UI screenshots alone do not prove RLS or masking.
- Added assertions (second documentation pass): this task owns AF-11 `/affiliate/apply` (limit `RL-AFF-SIGNUP`) and AF-01; the session cookie is `__Host-bl_aff`; affiliate MFA is offered at sign-up and step-up applies to bank and payout actions (IAM-13); after recovery or an MFA reset a payout hold applies; suspension unpublishes the affiliate storefront and deactivates its links; fraud counters feed the SA-18 risk queue.

### T-55 — Build affiliate storefront and seller-checkout handoff
- Direction change 2026-11-14 (D-29, ADR-0015): DEFERRED until the seller-run programme has run in a pilot; host decided with T-54/T-55 (D-31).
- Status: Deferred. No code exists. Checked against the code on 2026-12-31.
- Entry criterion: the seller-run affiliate programme has run in a pilot (D-29), and the owner chooses the host.
- Status before 2026-12-31: Planned (Proposed; chain B follows approved portal/admin and UX-20 contracts)
- Primary requirement: PR-29
- Constraints: PR-6, PR-28, TD-5, TD-7, DATA-11, IAM-3, IAM-13, PRIV-2, PRIV-7, BILL-3, BILL-8, UX-20, ADR-0002, ADR-0008, ADR-0009. Cross-store discovery only; source `bukalaris` only; all purchases hand off to the selected seller's one-store checkout. No multi-seller cart, split order/settlement, external connector or affiliate buyer-data entitlement.
- Dependencies: T-54, T-70
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Implement own storefront handle/presentation and ordered item selection from `affiliate_catalog`, with explicit draft/publish/unpublish and server ownership checks. Use the proposed affiliate storefront namespace from ADR-0008, normalized unique handles and reserved-label rules. Public rendering reads safe published projection DTOs only; seller product ownership and seller storefront routing do not change.
  - Slice 2 — Show opted-in products from multiple seller stores with accurate seller identity and handoff destination. Withdrawn/unpublished/blocked/ineligible items cannot be purchased or attributed even with stale outbox data. Opening a product carries a target-bound first-party click through the accepted seller/custom-origin checkout handoff, preserving typed-code priority and no-error bad/expired/self-referral behavior from T-52. Selecting another seller cannot merge into or silently reassign an existing seller order; make separate seller checkout explicit. Do not trust affiliate catalog prices or browser affiliate/rate/store ids at submit.
  - Execute Vitest projection/ownership/target-binding cases and real-PostgreSQL isolation checks through `pnpm --filter @bukalaris/db test`; execute Playwright through `pnpm --filter @bukalaris/web e2e` for affiliate A publishing a storefront containing seller A and B products, distinct seller handoffs, custom seller origin -> platform checkout continuity, code override, expired click, unavailable product and withdrawn offer. Assert each resulting order has one seller and at most one immutable commission, with no cross-store cart/order read or mutation.
  - Prove affiliate B cannot mutate or publish A drafts/items, anonymous users cannot read drafts/private portal data, seller slug and affiliate handle namespaces cannot be confused, and forged destination/click identifiers cannot acquire another store's checkout authority. Public/affiliate responses and any outcomes/export carry no buyer PII/order identifiers, tax/bank details or portal session tokens. Validate mobile/desktop and keyboard purchase/handoff/error states under UX-20. DNS/TLS and deployed custom-domain continuity need observed environment evidence; local route tests alone do not claim production readiness.
- Added gate (second documentation pass): this task ships only after a probe host `probe.affiliate.<root>` serves a trusted `*.affiliate` certificate issued through DNS-01 (DEPLOY), because a one-label wildcard does not cover `<handle>.affiliate.<root>`.

### T-56 — Add external affiliate product sources
- Status: Deferred. No connector exists. Checked against the code on 2026-12-31.
- Entry criterion: a named source whose owner agrees, with a verified API; the full list is under "Done when".
- Status before 2026-12-31: Planned (Deferred; no connector implementation, provider contract or accepted external source in phase 1)
- Primary requirement: PR-29
- Constraints: DATA-11, IAM-3, PRIV-2, BILL-3, BILL-8, ADR-0009. Phase 1 `source` is `bukalaris` only. Shopify and Etalashop/Tokophi are future candidates, not specified integrations. Reserving a source column grants no network, credential, seller-data or external checkout authority.
- Dependencies: T-55; separately accepted product/finance/security decision for the selected source
- Done when: Entry criteria are accepted before the task can be un-deferred: identify the actual source and product-rights/consent owner; verify its primary API, authorization, rate limits, revocation and webhook/reconciliation contracts; agree source/product identity and idempotent outbox/read-model mapping without weakening seller RLS; define authoritative price/availability and seller checkout handoff, attribution continuity, commission funding, refunds/returns, tax and payout reconciliation; accept privacy/processor/retention terms and threat/isolation review; define runnable Vitest contract/real-database isolation and Playwright checkout/no-PII acceptance. If multi-seller checkout is requested, close BILL-3 first. Only then revise this task into source-specific sliceable implementation work; until then no connector endpoint, credential scheme or settlement behavior is specified or claimed built.

### T-57 — Implement global buyer identity core and automatic checkout association
- Status: Partial; live in production. Every order is linked to a global buyer record; no buyer can sign in to it. Checked against the code on 2026-12-31.
- Left: everything that needs proof of a phone number or address: recycled numbers, merging, closing an account, the wording of the checkout notice. T-58 owns these.
- Closes when: T-58 is Done; `pnpm --filter @bukalaris/db test t57-buyer.test.ts t57-normalize.test.ts` passes.
- Status before 2026-12-31: Slices 1 to 4 delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0013 section T-57; `packages/db/src/buyer/**`; report `docs/tracks/t57.md`). Independent review done. DEFERRED (each needs an owner decision, listed in the report): OTP/magic-link proof and portal sessions (T-58: channel, provider, cost), recycled and shared numbers, merge UX and contested claims, global deletion and retention periods, minors, backfill of existing orders, authenticated prefill, checkout notice text, alert thresholds; review P3s: hard-code the bound-email policy flag in `buyer_resolve_order` instead of a parameter and limit platform UPDATE on `order` to named columns, rate-limit key spellings `+0812…` and bare `812…`; T-58 must grant a link only through proof of its `resolved_identifier_id` (an attacker who types a victim's phone with their own e-mail adds an observed alias). DEFAULT TAKEN: ADR-0010 step 6 `EMAIL_MATCH_REQUIRES_BOUND` = true (one constant, pinned by a test).
- Follow-up 2026-12-14 (`task/p3-review-batch`): review P3s re-assessed. Hard-coding `p_email_match_needs_bound` changes a registered definer signature, and its only caller is the trusted platform role. It stays, pinned by `EMAIL_MATCH_REQUIRES_BOUND = true` and its test, until T-58 touches the resolver. The column-limited platform UPDATE on `order` and the `+0812`/`812` rate-limit key spellings are also left for T-58, which owns the buyer surface.
- Primary requirement: PR-7
- Constraints: DATA-4, DATA-12, IAM-4, IAM-14, PRIV-2, PRIV-4, PRIV-8, SEC-19, ADR-0005, ADR-0008, ADR-0010, JOB-10. Proposed names must match ADR-0010 section 3. Association is automatic and zero-friction at checkout, but is not verification, login, prefill or merge. OTP provider/channel, recycling, merge UX, deletion, minors and backfill remain OPEN; no production data is assumed.
- Dependencies: T-51, T-59
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Add one shared pure normalization module and migrate its callers deliberately: `08…`, `628…` and `+628…` produce one canonical `628…` phone; email keeps the existing trim/lowercase/validation contract without provider-specific alias rewriting. Reconcile the existing `normalizePhone` risk/privacy lookup semantics, signal/rate-limit keys and affiliate self-referral inputs without silently changing stored order snapshots or redaction behavior. Table-driven Vitest cases cover valid/invalid formats, separators, `+`, `00`, local `08`, duplicate representations and non-ASCII/over-length rejection.
  - Slice 2 — Add the exact proposed `buyer`, `buyer_identifier`, `buyer_order_link`, `buyer_identity_event` and `buyer_address` migrations: global `UNIQUE(kind, canonical_value)`, `UNIQUE(store_id, order_id)`, compound seller-order FK, same-buyer resolving-identifier FK, binding/access/status checks, one default address per buyer and append-only event privileges. Add own-buyer `FORCE ROW LEVEL SECURITY` using transaction-local `app.buyer_id` for `bukalaris_app`; explicitly document that `buyer_order_link.store_id` is provenance rather than the generic store policy and that `bukalaris_platform` bypasses RLS. Keep owner/app/platform grants narrow and add the new tables to schema/RLS/inventory tests.
  - Slice 3 — At seller checkout, write the existing immutable order snapshot and an ID-only `buyer.resolve` outbox intent in the same app-pool order transaction; add the platform-context resolver (JOB-10) that locks canonical keys deterministically, resolves phone first then email then provisional creation, never merges, never reassigns an owned identifier, attaches only unowned submitted identifiers as `observed`, writes `buyer_order_link(access_state='unverified')` and audit events atomically, and is idempotent under retry. If phone and email map to different buyers, phone wins and `phone_email_conflict` is appended without exposing the other buyer. Failure leaves a visible retriable job, never a failed guest order or duplicate buyer.
  - Slice 4 — Preserve zero buyer-visible friction and no leakage: checkout does not add signup, password or OTP; the response and any prefill endpoint reveal no stored name, address, order count, account existence, conflict status or cross-seller activity for an unverified phone/email. Affiliate self-referral keeps using canonical submitted order phone synchronously and later agrees with the resolved identity; sync lag, email conflict or later merge cannot alter a frozen commission. Define the export/redaction inventory and rate-limit/audit rules for identity tables, add T-43 inventory entries for global buyer data without making seller redaction a global lookup, and document how asynchronous backlog is observed.
  - Execute Vitest/PostgreSQL through `pnpm --filter @bukalaris/db test`: no identifier/order match, phone-only, email-only, same buyer both keys, different buyers (phone wins, no merge, email not moved), email already owned by another buyer, concurrent same phone/email orders, concurrent phone-vs-email conflict, replay of the same order, outbox crash/retry, duplicate unique-key insert rejection, check constraints, append-only audit and rollback with no partial attachment. Under the real `bukalaris_app` role prove store A context cannot read buyer tables or another store's order links, buyer A cannot read buyer B identifier/address/link rows, missing buyer context returns zero rows, and same-buyer reads succeed. Platform-resolver tests prove target-bound allowlisted operations do not accept caller-selected buyer/store reads.
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e`: guest checkout still works with phone-only and phone+email; repeated checkouts at two seller stores create exactly one automatically linked buyer identity when the phone matches; submitting a victim phone with another email does not mutate the victim into an authenticatable alias or reveal any profile; unverified checkout/form responses are indistinguishable for existing and unknown contacts. Seller A views only A's order snapshot and cannot see another seller relationship. Use synthetic contacts only; observed results must be recorded only after execution. A backfill of existing M2/test orders is not part of this task unless the data owner accepts a separate migration with collision review.
- Added assertions (second documentation pass; ADR-0010 resolution rule): a buyer has one live phone, enforced by `buyer.primary_phone_identifier_id` and a partial unique index. When the submitted email matches a buyer that already has a different phone, a new buyer is created and `email_phone_mismatch` is logged. A test covers the victim-phone, attacker-email case and shows that the victim's later orders do not link to the attacker. OPEN, recommended, not decided: an email match accepts a first phone only when that email is `bound`.

### T-58 — Build buyer portal at buyer.bukalaris.com
- Status: Planned. No `/buyer` route exists; ADR-0010 is accepted. Checked against the code on 2026-12-31.
- Entry criterion: the owner chooses how a buyer proves a contact (e-mail link, or WhatsApp/SMS with its cost) and a privacy adviser accepts the notice and retention of the cross-store profile.
- Status before 2026-12-31: Planned (Proposed; chain requires accepted UX-21 screen contracts, selected proof channel and ADR-0008 host routing)
- Direction change 2026-11-15 (documents only): the portal shows the refund the seller recorded on the order (C-P9, T-107). Digital content is reached from the signed order-status page in the first release; a buyer member dashboard is deferred (T-119).
- Primary requirement: PR-7
- Constraints: DATA-12, IAM-14, PRIV-2, PRIV-4, PRIV-5, PRIV-8, SEC-19, TD-7, ADR-0005, ADR-0008, ADR-0010, UX-21, BA-01 through BA-06. Passwordless means no signup form/password, not no proof. Buyer host has its own host-only cookie and grants no seller/admin/affiliate capability. OTP channel/provider/cost, authenticated prefill, merge UX, recycling policy, global deletion and minor handling are OPEN and must be resolved or explicitly gated before live use.
- Dependencies: T-57, T-70, T-73
- Notes: T-70 supplies exact-host dispatch and the per-surface session framework; T-73 supplies the real mailer and the purged outbox bodies that the magic links need.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Activate the `buyer.bukalaris.com` surface on the T-70 foundation: its entry in the exact-host dispatch table (before seller-wildcard resolution), the reserved label `buyer`, and its separate buyer auth/session audience with host-only Secure HttpOnly cookie, trusted-origin/callback allowlist and CSRF protection. The passwordless proof request/verify flow is uniform for existing, unknown, observed, conflicting and revoked contacts, single-use, short-lived, attempt-bounded and shared-atomic rate-limited by identifier/operation/trusted network. The selected OTP/magic-link adapter is a bounded provider boundary with deterministic synthetic tests; no live provider is claimed verified. A new alias proof cannot unlock a phone owner's history unless account-binding and recycling/history gates in ADR-0010 pass.
  - Slice 2 — Implement BA-05 overview and BA-01 cross-seller order history/detail/tracking from confirmed own `buyer_order_link` rows through a narrow platform history projection with explicit stored store/order targets, session/link/redaction recheck on every read, buyer-scoped no-store caching and a safe DTO. Tracking reuses the existing buyer-safe status/resi/timeline contract; it exposes no seller-private, payment-secret, affiliate, other-store or global conflict data. T-36 signed links remain single-order, still work independently and never mint a buyer session.
  - Slice 3 — Implement BA-03 profile and BA-02 address book under authenticated own-buyer RLS, with fresh proof for identifier binding/removal and no automatic merge. Profile/address edits never rewrite immutable order snapshots. Any checkout prefill is a separate gated change after the OPEN decision; until then checkout remains guest-form based. Implement BA-06 own privacy export/closure request according to accepted PRIV-8 semantics, separate from seller T-43 export/redaction, with no-store/audited outputs and no raw tokens/contact values in audit logs.
  - Execute focused Vitest/PostgreSQL authorization and DTO tests through `pnpm --filter @bukalaris/db test` and Playwright through `pnpm --filter @bukalaris/web e2e`: sign in with each allowed proof method (synthetic adapter), view orders from two seller stores, open detail/tracking, edit profile/address and sign out; expired, reused, tampered, cross-purpose and wrong-identifier proofs fail uniformly; stale/revoked sessions cannot read or mutate; buyer B cannot request buyer A order/address IDs and receives not-found; seller/affiliate/admin sessions grant no buyer access and the buyer session grants none of theirs; no buyer cookie is sent to seller/custom/affiliate/Owner console hosts and no parent-domain cookie exists.
  - Prove that an attacker who checks out with a victim phone and an attacker email cannot verify that email to see the victim's orders or addresses; unconfirmed/restricted/disputed links remain hidden; seller A cannot learn the buyer also shops at seller B; T-43 store redaction is reflected in portal DTO/export; no HTML/RSC/JSON/export contains another buyer's identifiers, hashes or tokens. Verify mobile/desktop and keyboard states for login, expired proof, rate limit, empty history and restricted account under UX-21. Live OTP delivery, DNS/TLS and deployed cookie isolation need separate observed environment evidence; local route tests do not claim production readiness.
- Added assertions (second documentation pass): this task owns BA-01 to BA-06; the buyer cookie is `__Host-bl_buyer`; proof requests use `RL-OTP-REQ`, `RL-OTP-VERIFY` and per-destination delivery caps (toll-fraud protection); one-time links go through the T-73 mailer.

## Review follow-ups — 2026-10-27 (T-59, T-60 and T-61 accepted by the owner 2026-10-28, D-20)

From `docs/reviews/2026-10-27-code-vs-spec-gap-report.md`. T-59, T-60 and T-61 were confirmed by the owner on 2026-10-28 (DECISIONS D-20).

### T-59 — RLS framework and narrow platform grants for platform-owned tables
- Status: Partial; the expand step is live in production. T-59c is done (D-45, migration `0034`). Checked against the code on 2026-12-31.
- Left: (1) the contract step, `packages/db/drizzle-pending/t59-contract.sql`; its condition "new version everywhere" holds since 2026-12-31, the owner's approval is open; (2) T-59b: separate operator identity tables and staff invitation.
- Closes when: the owner approves, the contract file becomes a migration proven on a copy of the production dump with a written revert, and `pnpm --filter @bukalaris/db test rls.test.ts rls-contract.test.ts` passes; T-59b has its own migration and `t63-staff.test.ts` covers the invitation.
- Status before 2026-12-31: Expand step delivered locally 2026-10-28 (committed in `302cfa4` on `main`, nothing deployed; migration 0011 section T-59; registry `platform/isolation-registry.ts`, resolver functions `platform/resolvers.ts`, contexts `platform/tenant.ts`, tests `rls.test.ts` and `rls-contract.test.ts`; report `docs/tracks/t59-rls.md`). Independent security review done (BUILD-LOG 2026-10-28); P1/P2 findings fixed or listed below. DEFERRED: (1) the CONTRACT step `packages/db/drizzle-pending/t59-contract.sql` (needs the new web version deployed everywhere and the owner's approval, D-22 item 4; proven only on a scratch schema by `rls-contract.test.ts`); (2) T-59b: operator, approval and break-glass tables become class `restricted` behind definer functions together with their own Better Auth instance (after T-62; until then the platform login can still write them, and the definer guards plus the capability checks are the compensating controls); (3) T-59c: DONE locally 2026-12-15 (migration `0034_t59c_definer_hardening.sql`, D-45): the store-less audit GUC path (`app.audit_writer`, `app_audit_writer()`, `withAuditWriter`) is removed because it had no caller (account-level audit rows are written by the platform login), and `bukalaris_app` holds no privilege on `buyer_identifier`; a session-bound read function is left to the buyer portal (T-58); the GUC contexts are documented in ADR-0005 as protection against application bugs, not against arbitrary SQL as the app role; (4) production role bootstrap (DBA step, `docs/DEPLOY-COOLIFY.md`).
- Primary requirement: PR-28
- Constraints: ADR-0005 (and its 2026-10-27 amendment), ADR-0008, ADR-0009, ADR-0010, DATA-11, DATA-12, IAM-13, IAM-14, TEN-1, TEN-3, SEC-1, D-4, D-9
- Dependencies: T-51
- Done when: a per-table isolation registry classifies every existing table (`tenant`, `buyer`, `affiliate`, `platform`, `shared-read`) and the invariant test in `packages/db/test/rls.test.ts` asserts registry completeness and policy shape per class instead of "has `store_id` means tenant policy"; `app.buyer_id` and `app.affiliate_id` contexts with `withBuyer`/`withAffiliate` helpers fail closed and are covered by tests under the real `bukalaris_app` role (missing context returns zero rows, a foreign id is rejected, same-owner reads succeed); the `audit_log` policy admits store-less rows from defined writers; `bukalaris_platform` grants become per table and operation, restricted tables are reachable only through named resolver/worker functions and default privileges exclude future tables for the platform role; ADR-0005 decisions 2 and 4 are corrected in the same change (the `system_log` description and the resolver list); migrations are append-only (D-9) and the existing suite stays green; no fourth login role is added.
  Rollout safety (expand/contract): grants and REVOKEs that the previous web version still relies on are applied in two steps. The first migration adds the new roles, functions and policies (expand); the new web version is deployed; only then a follow-up migration revokes the old table-wide grants (contract), so the swap never leaves the running version without access. The same change updates `packages/db/docker/05-roles.sql`, the role SQL in DEPLOY-COOLIFY, the `verify:docker` policy-count assertion and the restore rehearsal's `rls_ok` check (both derived from the isolation registry, not a hard-coded count), and the rehearsal asserts per-role grants after a restore.
- Added Done-when items (second documentation pass; ADR-0005 amendment): the registry also has the classes `restricted` and `auth`; restricted tables are owned by the no-login role `bukalaris_restricted` and reached only through `SECURITY DEFINER` functions, and host, store, cart, token and handoff lookups run on the app pool through functions owned by the no-login role `bukalaris_resolver`; a test shows `bukalaris_platform` has no privilege on restricted tables and every access path is a registered function; the auth tables are classified in the registry and the operator identity uses **separate operator tables, not the seller account tables (decided by the owner 2026-10-28, D-20)**; field classification is driven by the `data_field_class` registry, not column-name heuristics; the restore rehearsal asserts grants per role and replays erasure records (SEC-23).

### T-60 — Platform capability grants for Owner console
- Status: Done (closed 2026-12-31); live in production. The staff, grant and access-review screens (SA-38, SA-39) exist. Staff invitation and the operator identity tables are T-59b.
- Status before 2026-12-31: Delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0011 section T-60; `ops/capabilities*.ts`, `ops/schema-ops.ts`, bootstrap script `bootstrap:console`, session MFA hook in `apps/web/src/lib/auth.ts`; report `docs/tracks/t60-capabilities.md`). Independent review done; findings fixed (approval payload readable by the approver via `payload_canonical`, last-holder counts standing grants only, `ops.jobs.manage` enforced, definer guards with a pinned search_path, break-glass approver check). DEFERRED: four-eyes on `shipping.margin` and the approvals inbox (T-62), the break-glass duration CHECK (PRIV-9 maximum is undecided), a DB-level test of the MFA hook through the web sign-in (covered only by the web e2e), the bootstrap test through the owner-role path.
- Primary requirement: PR-15
- Constraints: IAM-8, IAM-13, IAM-15, SEC-7, TEN-3, ADR-0008, ADR-0009
- Dependencies: T-51
- Added assertions (D-21, 99ribu study; each needs a named automated test): MFA is bound to the session (a session created before enrolment or without a verified code is refused on operator routes even when the account flag is set); the last holder of a critical capability cannot be removed, with the holders locked in a deterministic order so two simultaneous demotions abort one of them; a grant change revokes that operator's sessions in the same transaction; an approval or reauthentication proof is single-use, bound to session, action and subject, and consumed atomically with the write.
- Done when: `operator_grant` carries explicit capabilities beyond `logs.read`, with `tenants.manage` and `audit.read` named by IAM-8 and every further name taken exactly from the IAM-15 catalogue (for example `shipping.manage`, `billing.manage`, `payouts.process`, `refunds.process`, `affiliate.accounts.review`, `affiliate.payout.process`, `tax.manage`); the seller-payout grants `payouts.process` and `refunds.process` never imply `affiliate.payout.process` and the reverse, and a Vitest case asserts both directions; every Owner console action and server operation checks its capability in addition to the operator and TOTP check (store create/suspend, shipping margin, store audit reads, and later subscription and affiliate administration); Owner console can grant and revoke with an audit row; the demo operator is seeded with a documented grant set; Vitest proves a grant-less operator is refused per action and cross-capability isolation, and Playwright proves the navigation hides what the operator may not use; T-37, T-50 and T-54 consume these grants rather than defining their own.
- Added Done-when items (final policy round; IAM-15): the capability `payouts.reconcile` and the four-eyes action `cod.reconcile_release` (COD reconciliation batch approval) are seeded in `four_eyes_rule`; `ops.issues.attachments` exists but is dormant in Phase 1 (no attachment is built); `billing.ppn_toggle` is not a capability and is not in the `four_eyes_rule` seed (the PPN switch uses `tax.manage` with confirmation and reason, T-50); the batch approver is never the preparer.
- Added Done-when items (second documentation pass; IAM-15): a bootstrap script creates the first `staff.manage` and `break_glass.approve` holders and refuses to run when two or more active `staff.manage` holders exist, writing `system_bootstrap` and `system_recovery` rows to `operator_grant_event` (`source`); the `four_eyes_rule` table is seeded from the IAM-15 four-eyes matrix action keys (including `cod.manual_complete`); `ops.jobs.manage` is a capability; identities with a `platform_operator` row are excluded from `accounts.*`; a CHECK limits break-glass capabilities to the allowlist and break-glass never satisfies four-eyes.

### T-61 — Variant weight and parcel weight for quotes and bookings
- Status: Done locally 2026-10-28 (committed in `14772b1` on `main`; nothing deployed). `variant.weight_grams` (NOT NULL, CHECK > 0, no column default; migration `0010` backfills existing variants with 1000 g so old quotes keep their "1 kg per unit" meaning until a seller sets a weight), required in `variantInput` and on the seller product and variant forms ("Berat (gram)"), filled by the seed (1000 g) and the demo seed (300 g); `parcelWeightKg` in `packages/db/src/shipping/shipping.ts` (sum of quantity × weight, rounded up to whole kg, minimum 1 kg) is the only weight rule: `shippingOptions` (quote) uses it, `placeOrder` re-quotes through the same path and snapshots the result in `order.weight_kg`, and the booking reads that snapshot, so the three agree; the old "1 kg per distinct cart line" rule is gone with `CartForShipping.items` (callers: checkout page, `placeOrder`). Observed: `pnpm typecheck`, `pnpm lint`, `drizzle-kit generate` (no further diff) clean; DB suite 22 files / 232 tests passed (new "parcel weight (T-61)" cases: rounding boundaries incl. exactly 1000 g and 1001 g, empty cart, multi-unit and multi-line sums, quote and order snapshot from variant weight, a lighter variant changing the quote, service and CHECK rejection of 0, fractional and missing weights); expectations of five existing tests moved to the new rule (2 units now weigh 2 kg, fee Rp 22.500 instead of 17.500); full Playwright run: 93 passed, 8 failed before the spec updates; after updating `purchase`, `channels`, `catalog`, `admin-product` and `ui` specs (new field) and scoping one ambiguous `alert` locator in `privacy.spec`, the five affected specs passed (13 + 4 tests), but the **whole Playwright suite was not re-run end to end after those fixes**. Not done / UNVERIFIED: rounding up and the provider minimum against Mengantar (no observed estimate or booking); "cannot be published without a weight" is enforced by the weight being mandatory on every variant, not by a separate publish check; the Storefront API (`weight_grams` is in `docs/openapi.yaml`) does not expose or accept weight yet; the demo seed was not run (`db:seed:demo` has its own Vitest `demo.test.ts`, which passed in the DB suite).
- Primary requirement: PR-5
- Constraints: BILL-4, DATA-2, DATA-13, T-34, ADR-0006 decision 7, TEN-1
- Dependencies: T-34, T-51
- Done when: `variant.weight_grams` exists (positive integer, set by the seller, required before a variant can be published) with the seller product form and demo seed filling it; one pure function derives the parcel weight in kilograms as the sum of quantity times variant weight and is used by the checkout quote, the order snapshot and the booking, replacing the current "one kilogram per distinct cart line" rule, so the quote and the booking describe the same parcel; rounding and the provider minimum follow the Mengantar contract and stay UNVERIFIED until an observed estimate or booking confirms them (the documented estimate and create-order fields carry weight in kilograms only, no dimensions); Vitest covers multi-unit lines, rounding boundaries and a quote/booking weight equality assertion, and Playwright covers the seller form validation; existing orders keep their snapshotted weight.

## Owner console, tax and update-log tasks — 2026-10-27

Owner console = the renamed Owner console (host `owner.bukalaris.com`). Startup mode is relaxed: Bukalaris is an online-store platform, not a marketplace; each seller manages their own store and taxes. Tax withholding, the tax ledger and the compliance center stay dormant until Tax activation (T-67) and Compliance activation (T-64) respectively. The canonical build order is the one at the top of the "M3 chains A and B" section above; it is derived from the `Dependencies:` lines and is not repeated here. T-64 and T-67 are deferred.

### T-62 — Owner console shell, navigation, capability-gated menu and "Lapor masalah" control
- Status: Done (closed 2026-12-31); live in production. The staff and access screens (SA-38, SA-39) exist, the report queue came with T-68, `shipping.margin` was already four-eyes. Left to other tasks: staff invitation and a separate screen that asks for the code again (T-59b), the alert channel (T-9).
- Status before 2026-12-31: Delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0012 section T-62; `ops/console*.ts`, `apps/web/src/lib/console-gate.ts`, `(operator)/admin/**`; report `docs/tracks/t62-console.md`). Independent review done; fixed: every transfer approval row shown is a recorded `full` access event. DEFERRED: staff and access screens SA-38/SA-39 (need the staff account-creation path of T-59b and an operator `active` state), the SA-50 triage queue (T-68), default `ops.issues.report` grant for every staff member (belongs to staff creation), `shipping.margin` four-eyes, alert-sink notification, the step-up proof is created and used inside one request so it adds no second verification in the console (decision 3 of the report; a separate re-verify screen belongs with T-59b).
- Follow-up 2026-12-14 (`task/hardening-batch1`): `shipping.margin` four-eyes was already enforced (`setMarginRule` refuses without an approval, `applyApprovedMargin` consumes a `shipping.margin` approval bound to the rule revision; `shipping.test.ts`, `rls-contract.test.ts`); nothing left for this item.
- Primary requirement: PR-30
- Constraints: UX-22, IAM-15, IAM-5, IAM-9, IAM-10, PRIV-9, SEC-11, TEN-3, NFR-3, ARCH-5 (SA-14, SA-28, SA-34 to SA-39, SA-50 control), DATA-14, ADR-0005 (as amended by T-59), ADR-0008, ADR-0011, CRUXR-03. Naming rule: "Owner console" or "platform owner" for the platform and "store owner" for `membership.role = 'owner'`; existing ids (SA-xx, `/admin`, `platform_operator`) are not renamed. No impersonation, no password handling, no feature-flag screen. P2 and P1.5 items stay absent and not-found until activated.
- Dependencies: T-51, T-60, T-59, T-70
- Added assertions (D-21, 99ribu study): audit and issue-report viewers redact by a per-action allowlist, with an import-time assertion that no credential-like key can be allowlisted (tests with canary values); reading the audit log is itself audited and the response is `no-store`; the capability-gated menu hides empty groups.
- Notes: T-51 supplies the route groups; T-70 supplies exact-host dispatch, the per-surface session audiences and cookies and reserved-label enforcement (CRSEC-02, CRSEC-01); T-60 supplies the capability grants (IAM-8 and IAM-15 names); T-59 supplies the platform-class table registry. T-63, T-68 and T-69 follow this task.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Route registry and gate. One registry maps every `/admin` page and handler to ARCH-5 id, capability, phase and menu placement. A single server helper is the first statement of every page, action and handler: it re-reads the `platform_operator` row and `operator_grant` rows from the database on each request (never from the cookie), checks the capability and phase activation, and renders the denied state or not-found. A dead-but-valid cookie routes to sign-out, not a redirect loop. A Vitest route test derives the page list from the `admin` directory and fails when a page lacks a registry entry (unlisted routes fail closed). The helper writes a denial audit row.
  - Slice 2 — Shell and navigation. Replace the flat three-item strip with the UX-22 grouped navigation filtered by capability (groups appear only with a permitted child, P2 and P1.5 items absent), header brand "Bukalaris · Owner", context chip, `<title>` and copy changes (including the remaining "Bos" brand copy in the admin layout and the Log System pages, CRUXR-03), skip link, `aria-current`, second-row group items and a 320px layout without horizontal overflow. Move the store list (SA-02) to `/admin/stores`, add the SA-14 dashboard at `/admin` with only the cards whose sources already exist (store counts by status that sum to the total; others show "not available yet", never 0), and update the existing e2e and ARCH-5 rows when this lands (the reserved label `owner` is enforced by T-70). Badge counts show "—" on source failure.
  - Slice 3 — Session isolation and approvals. Verify the Owner session cookie is host-only on `owner`, carries its own audience and is rejected on seller, affiliate, buyer and checkout hosts, and that their sessions are rejected here (CRSEC-02, delivered by T-70; this slice adds the cross-surface denial tests). MFA is required before any console data; add the fresh-authentication check for sensitive actions with a configured window. Add `approval_request` (DATA-14) with the four-eyes service (requester cannot approve, execute once, payload-hash snapshot, expiry, grant revocation cancels pending requests, `CHECK requested_by <> decided_by`), SA-28 inbox, and JOB-12 expiry sweeper. Add the staff and access screens SA-38/SA-39 on top of T-60 (invite, assign preset or capabilities, deactivate atomically revokes grants, requests and sessions; last `staff.manage` holder protected; self-grant refused; sensitive grants via approval).
  - Slice 4 — Audit and platform screens. One mutation wrapper checks the capability and writes the audit row (actor, capability, target, case, reason code, outcome) in the same transaction and refuses the action when the audit row cannot be written. Deliver SA-37 audit viewer (masked values, bounded range, cursor paging, own reads audited, no edit or delete), SA-34 platform settings (reserved labels read-only list, rate-limit policy view, host status), SA-35 provider health (present, last sanitized result, unknown; never a secret) and the SA-36 shell with backlog and failed-job sources that exist.
  - Slice 5 — "Lapor masalah" control. Add the shared `ReportIssue` shell component (header action, dialog, fields and picker as in UX-22), the client buffer for recent request ids (read from a new `x-request-id` response header), failed server actions and client errors, the `reportIssue` server action (versioned schema validation with unknown keys dropped, `scrubText`, 16 KiB cap, server-resolved page id from the route template, server-resolved log event links, idempotency by client request id, per-staff rate limit) and the `issue_report` and `issue_report_event` migrations (DATA-14, platform class, Owner staff only, no seller or affiliate role grant). The component takes a `surface` property; only `owner` is mounted. Capability `ops.issues.report` is default for every active staff member. The queue is T-68.
  - Execute Vitest through `pnpm --filter @bukalaris/db test` and `pnpm --filter @bukalaris/web test`: per capability allowed and denied calls (no grant, wrong capability, revoked, expired, seller/affiliate/buyer/store-owner session) with no side effect and a denial audit row; grant revocation takes effect on the next request; four-eyes cases (self-approval in UI and server, concurrent approve, expired, payload changed, requester revoked); audit-failure aborts the mutation; the route-registry test; reserved label `owner` rejected as a store slug; issue-report schema tests (secrets, e-mail, phone, query strings, oversize context, client-supplied page id and event ids ignored, rate limit and recovery under an injected clock, double submit returns one report, non-staff cannot create).
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e`: a staff member with one capability sees exactly the matching groups and items and gets the denied state on every other direct URL; no-grant staff sees "no access"; the Owner cookie is not accepted on other hosts and vice versa (local host fixtures; production DNS/TLS and cookie isolation need separate observed evidence); the Lapor masalah dialog opens from two different pages (store list and Log System), submits with keyboard only at 320px, returns focus, and the stored reports carry the correct page ids and correlation ids; the existing store list, store detail, shipping and Log System journeys still pass at their new menu positions. Record only observed results.
- Added assertions (second documentation pass): the slice 3 cross-surface tests take their cells from the host and path matrix in 08 DOM-5; the Approvals screen shows the bank snapshot to the approver of an approve-for-transfer request; SA-19 has only a menu slot until T-64.
- Added assertions (owner decisions D-14 and D-15, final ids): the registered Owner console COD reconciliation id is SA-53 (COD reconciliation queue and batch detail, delivered with T-37); SA-54 is retired into SA-07 (`/admin/shipping`) because all orders run in one unified Bukalaris-managed system.

### T-63 — Account governance: stores and seller team accounts (lifecycle, optional verification, support actions, cases)
- Status: Partial; live in production. Affiliate accounts came with T-72 slice A, the store ledger with T-37. Checked against the code on 2026-12-31.
- Left: staff invitation (T-59b), the review deadline of break-glass access (PRIV-9; its longest duration is one hour since D-129), and two risk rules without data (`payout_age`, `affiliate_fraud` in `packages/db/src/ops/accounts-governance-stores.ts`).
- Closes when: T-59 is Done, the review deadline is in `docs/DECISIONS.md`, both rules are built or removed, and `pnpm --filter @bukalaris/db test t63-governance.test.ts t63-staff.test.ts` passes.
- Status before 2026-12-31: Delivered locally 2026-10-28 for stores and seller team accounts (committed in `302cfa4` on `main`; migration 0013 section T-63; `ops/accounts-governance*.ts`, `(operator)/admin/{cases,accounts,risk,staff}`, `account/support-recovery/[token]`; report `docs/tracks/t63.md`). Independent review done; fixed: the platform login has no INSERT on `support_recovery_link` (links are created by `support_recovery_create()`), `console_reset_user_mfa` needs an executed four-eyes approval for store owners and staff, a case without a subject authorises no target. DEFERRED: staff invitation and account creation (T-59b: operator identity tables and their own Better Auth instance; until then the platform login can still write approval and operator tables, the definer functions raise the bar but do not close it), SA-17 store ledger statement and SA-53 (built since, T-37; no data for `seller_owned` stores, D-27), resend verification (decision: enable Better Auth e-mail verification), break-glass duration maximum and review deadline (PRIV-9 OPEN), four SA-18 risk rules (need T-50/T-48/T-37/T-52 data), per-action fresh-code step-up (needs the SA-34 setting), affiliate and buyer kinds (T-72).
- Primary requirement: PR-30
- Constraints: IAM-15, IAM-10, PRIV-9, PRIV-2, DATA-14, UX-22, ADR-0005 (T-59 amendment), ADR-0011, SA-16 to SA-18, SA-20, SA-23, SA-24 (seller team kind). Startup relaxation: the verification record is optional and never blocks store creation, approval, activation, billing or payout; no tax gate here. No impersonation, no password or token display, no bulk personal-data export. Money, tax and break-glass specifics belong to their owning tasks.
- Dependencies: T-62, T-59, T-73
- Notes: T-73 (real mailer, purged outbox bodies) is required because support recovery links go through the outbox. SA-17 reads the store ledger when T-37 has delivered it and stays disabled with an explicit "not available yet" until then. The affiliate and buyer account kinds, SA-25 and affiliate suspension are in T-72.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — DATA-14 core. Add `support_case`, `support_case_note` (append-only, scrubbed), `account_status_event` (append-only history), `support_action` (idempotency key, approver), `account_verification` (versioned, optional), `personal_data_access_event` (append-only), `break_glass_grant` and the audit-log extension columns (capability, purpose code, case id, subject kind and id, access level, outcome). All are platform-class tables under T-59: no `bukalaris_app` or affiliate grant, written through named services, with append-only privileges where stated.
  - Slice 2 — Store governance. Deliver SA-02/SA-03 lifecycle actions (create, approve, suspend, reactivate with reason and case; concurrent transitions yield one change; lifting suspension never clears debt and paying never clears suspension), SA-16 optional verification record with immutable versions and masked contact, SA-18 risk queue with flags derived from authoritative state (subscription state, not the effective status; shipping account `needs_key` or disabled; `awaiting_balance` or `awaiting_account` orders) and acknowledge with reason and expiry, SA-20 cases and notes, SA-17 as a read-only paged statement when T-37 exists. The risk and store views carry no personal data beyond masked contact.
  - Slice 3 — Account search and masking. Implement the masked projection interface per account kind with its seller team member implementation, and SA-23 search by canonical phone, e-mail or internal id returning masked hits for seller accounts, rate-limited, with the raw query never logged or audited (a keyed fingerprint may be). The affiliate and buyer kinds plug into the same interface in T-72; no affiliate or buyer hit exists before then. Masking happens in the data layer before serialization, including RSC, JSON and exports.
  - Slice 4 — Support actions and reveal. SA-24 diagnostic view for seller team members (status and history, memberships, approval state, restricted/closed state, MFA yes or no, active session count, last sign-in, open cases, counts without lines or balances unless the viewer holds the extra capability) and actions: recovery link to the verified contact (never shown to the operator), revoke all sessions, request MFA reset (four-eyes for store-owner accounts), resend verification, suspend or restore an identity, open case. Each action needs a case and reason, writes an audit row and a `support_action` row atomically, reports the written outcome, and after suspend the stale session cannot mutate. Implement the PRIV-9 reveal flow (purpose and case required, field-level, expiring, `personal_data_access_event` row) and the approval-gated break-glass elevation with automatic expiry, notification of audit-capability holders and a review record.
  - Slice 5 — Store ownership recovery (`members.recover`, four-eyes, evidence standard OPEN) as a case-driven action. Data-subject requests are handled as cases in this phase.
  - Execute Vitest and real-PostgreSQL integration through `pnpm --filter @bukalaris/db test`: allowed and denied cases per capability (SA-23/24 actions, reveal, break-glass), no password, link, token, OTP or API key in any DTO, log, audit reason or export, masking in HTML, RSC and JSON, a reveal without purpose and case refused and an expired reveal masked again, case notes scrubbed of contact and URL shapes, append-only enforcement (UPDATE and DELETE rejected on event tables under the real role), audit-failure aborts the action, concurrent suspend yields one transition, seller and affiliate sessions denied on every `/admin` account call, a store without any verification record can be created and approved (and paid out once T-37 exists).
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e`: staff searches a seller team member by e-mail (case and spacing variants) and by internal id and reaches the same masked record; opens it, sends a recovery link (outcome text "queued, delivery not confirmed"), revokes sessions and watches the stale seller tab fail to mutate; creates, approves and suspends a store with and without a verification record; keyboard-only and 320px runs of the search and detail screens; denied direct URLs for each missing capability. Record only observed results.
- Added assertions (second documentation pass and owner decisions D-14, D-15, D-19; IAM-15): an MFA reset is four-eyes for store-owner accounts; staff accounts are reset only through `staff.manage` with four-eyes and never through `accounts.*`; buyer search and any per-store breakdown need a case and purpose; staff-executed store ownership recovery (`members.recover`) is decided disabled (returns not-found) in Phase 1 (D-19; sellers use self-service recovery). This task hosts SA-53 (queue of delivered unreconciled COD orders, batch detail with evidence references, prepare then approve by a different staff member under `cod.reconcile_release`; capability `payouts.reconcile`).
- Follow-up 2026-12-16 (`task/g3-risk-rules`, PR #78): SA-18 wires two of the four unavailable rules. `subscription_past_due` counts a store's subscription in `past_due` or `suspended` (the stored state, oldest = `past_due_at`); `shipping_account_unusable` counts shipments in `awaiting_account` while the order's own shipping account (frozen at checkout, never moved, T-48) is not active, because a provider outage or the provider switch also parks shipments there; a store-level test (any active account) would miss an order whose account was switched off while another account of the store is active, since every store keeps an active `platform_master` row. The rule counts only orders whose money the platform holds (`order_financials.money_mode` is not `seller_owned`): the D-27 direction change in 17-UX (SA-18) drops the `awaiting_account` flag for `seller_owned` stores, whose own account readiness is the seller's. `payout_age` (legacy `platform_held` only under D-27) and `affiliate_fraud` (SEC-20) stay unavailable: their thresholds are OPEN owner decisions, and the queue invents no age or ratio. Test: `packages/db/test/t63-governance.test.ts` (both flags, a suspended subscription too, the order's account `needs_key`, `pending` and `disabled`; not flagged: a booked shipment on the same account, the outage case and a `seller_owned` order; acknowledgement; the flags gone once the subscriptions are paid). E2E `apps/web/e2e/t63.spec.ts` now expects the payout-age line among the unavailable rules (the subscription line it expected is wired). Second review (separate agent, batch PR #78): CHANGES NEEDED, fixed: the t63 e2e expectation (High), the test gaps, the D-27 limit and the SA-18 row sources; open for the owner: an unpaid lapsed trial is stored `suspended` and stays flagged (an acknowledgement lasts at most 90 days), which follows the 17-UX contract ("past-due or grace expiry") but may crowd the queue; accepted ceiling: the queue reads `shipment` three times per load (no partial index). Mutations: four, each failing the new test and restored: the subscription line removed, the account rule renamed, the account-status condition dropped (the outage store is flagged too), and the join on any active account of the store instead of the order's own (the parked store is not flagged). Runs: `heavy-run --lock bukalaris-vitest`, `t63-governance`, `rls-contract`, `t50-cycle`, `t50-access` 53/53 (56 s); the platform role keeps SELECT on `order`, `shipment`, `store_shipping_account` and `store_subscription` under the T-59 contract; e2e with the batch. Mutations after the second review, each failing the rewritten test and restored: `seller_owned` orders flagged too (MONEYMODE), the shipment state ignored (NOSTATUS), only a disabled account counted (DISABLEDONLY), a suspended subscription not flagged (SUSPENDED). Runs after the review: `heavy-run --lock bukalaris-vitest`, the 22 affected files (`t52-race`, `t63-governance`, `t110-affiliate-helpers`, the catalog, checkout, digital, taxonomy, promotions, money-boundary, erasure and contract suites) 397/397 (403 s); the full suite and e2e with the batch; the platform role holds SELECT on `order_financials` (T-59 contract).

### T-72 — Account governance: affiliate and buyer accounts (search, diagnostics, suspension, buyer identifier and merge requests)
- Status: Partial. Slice A (affiliate accounts, D-72) is live in production. Checked against the code on 2026-12-31.
- Left: slice B (buyer search and view) and slice C (buyer restriction, SA-25). Both wait for T-58.
- Closes when: T-58 is Done and a buyer test beside `packages/db/test/t72-affiliate.test.ts` covers a masked buyer hit, a restriction with a case and reason, and a refused staff merge.
- Status before 2026-12-31: Partial. Slice A (the affiliate kind) merged as #84 (2026-12-17, D-72, migration 0042), not deployed. Slice B (the buyer read side) and slice C (buyer restriction and SA-25) are open. (Proposed 2026-10-27; split from T-63 so that the store and seller-team slice does not wait for the affiliate and buyer portals.)
- Direction change 2026-11-15 (documents only): re-scope before starting: affiliate membership is per store and managed by the seller (T-108, T-110); the Owner console keeps platform-level suspension plus the arrears queue and programme freeze of T-109.
- Re-scope (2026-12-17, D-72), following that direction change. The slices of the Done-when below are now cut by account kind:
  - **Slice A, the affiliate kind (delivered).**
    - The SA-11 masked list and view (`/admin/affiliates`, `/admin/affiliates/[id]`, `affiliate.accounts.read`). They replace the "SA-24 kind-specific view" of slice 1 for affiliates.
    - SA-23 hits for operators who also hold that capability.
    - The platform-wide suspension and reinstatement through a case (`affiliate.accounts.review`). It replaces `reviewAffiliate`.
    - The seller sign-in actions on the affiliate's user under a case about the affiliate.
    - A four-eyes second-factor reset, in the service and in `console_reset_user_mfa`.
  - **Slice B, the buyer read side (open).** It needs the restricted ADR-0010 resolver through owner-side definer functions.
  - **Slice C, buyer restriction and SA-25 (open).** Restriction has no effect before buyer sessions (T-58), and the status after a lift is an owner decision.
  - **Not in slice A:**
    - the PRIV-9 reveal of affiliate fields;
    - an SA-11 search by code or link token;
    - closure and the legacy `pending` decisions (D-72 ceiling).
  - **Owner question (D-72):** whether affiliate bank-detail changes wait some hours after a support second-factor reset. Today a freshly enrolled TOTP passes the step-up at once, and the notice to the address on file is the only signal.
  - **Evidence for slice A (2026-12-17, local, nothing deployed).**
    - Independent review by a separate agent, read-only: no blocker; one major, four minor and five nits, plus test gaps. All are fixed. The one item kept is the repetition in the five SA-11 actions, which t62-routes requires. Details are in BUILD-LOG.
    - Mutation checks: 19 of 19 caught by a named test, each file restored byte for byte. The broken invariants were:
      - the capability filter of the search, and its grant-use stamp;
      - the access class of the search and of the view;
      - the staff exclusion of the search and of the list;
      - the masking;
      - the case rule: the affiliate's own user, the opt-in of the sign-in actions, and canonical ids;
      - the store membership required by SA-24 and its reveal;
      - the compare-and-set, the status event and the scrubbed reason;
      - the serialised four-eyes key;
      - the four-eyes reset in the service and in 0042;
      - the D-50 locks.
    - Migration 0042 on a populated copy of the dev database:
      - 35 to 43 migrations applied, with the counts of users, stores and memberships unchanged;
      - the function's owner, definer, search_path and grants are unchanged;
      - a reset of an affiliate without an approval is refused, and the same user without the affiliate row is reset at once;
      - the copy was dropped afterwards.
    - `pnpm --filter @bukalaris/db test`: 105 files, 1919/1919. `pnpm typecheck`, `pnpm lint` and `pnpm map:check` pass, and t62-routes passes 7/7.
    - `pnpm e2e`, the console specs `t72`, `t63`, `accounts`, `capabilities`, `t62`, `t110`, `super-admin` and `ui-shell` at desktop and mobile-320: 72 passed. After the history labels were polished, `t72`, `t63` and `accounts` were run again: 28 passed.
- Primary requirement: PR-30
- Constraints: IAM-15, IAM-10, IAM-3, IAM-13, IAM-14, PRIV-9, PRIV-2, PRIV-6, DATA-14, UX-22, ADR-0009, ADR-0010, ADR-0011, SA-23 to SA-25. No impersonation, no password or token display, no direct buyer identifier edit, no bulk personal-data export. Staff-executed buyer merge (`merge.execute`) is decided disabled (returns not-found) in Phase 1 (D-19; buyers merge only via self-service possession proof of both identifiers).
- Dependencies: T-63, T-54, T-58
- Notes: T-54 provides the affiliate account services and T-58 (through T-57) the buyer resolver; this task reads both through narrow resolvers and adds no cross-store table grant.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Affiliate and buyer account kinds in the T-63 masked projection interface: affiliate through the affiliate context, buyer through the ADR-0010 platform resolver. SA-23 search by canonical phone, e-mail or internal id now returns masked hits of every kind (rate-limited, raw query never logged, masking before serialization including RSC, JSON and exports), and SA-24 shows the kind-specific diagnostic view (affiliate: approval state, status history, suspended flag, open cases; buyer: restricted or closed state, open cases, counts without order lines or balances unless the viewer holds the extra capability).
  - Slice 2 — Support actions for these kinds under the T-63 slice 4 rules: recovery link or contact request to the verified contact (never shown to the operator), revoke sessions, suspend or restore an identity, restrict or unrestrict a buyer account, open case. Each action needs a case and reason and writes an audit row and a `support_action` row atomically; after suspend the stale session cannot mutate. Affiliate suspension and reactivation use `affiliate.accounts.review` with reason (stops new attribution, never deletes earned money).
  - Slice 3 — Buyer identifier and merge requests (SA-25) via the restricted ADR-0010 recovery service: list proofs on record, require self-service proof of both identifiers; staff-executed merge stays disabled (not-found) in Phase 1 (D-19).
  - Execute Vitest and real-PostgreSQL integration through `pnpm --filter @bukalaris/db test`: allowed and denied cases per capability (SA-23/24/25 for affiliate and buyer kinds), no password, link, token, OTP or API key in any DTO, log, audit reason or export, masking in HTML, RSC and JSON for affiliate and buyer DTOs, audit-failure aborts the action, concurrent suspend yields one transition, seller, affiliate and buyer sessions denied on every `/admin` account call, staff merge execution returns not-found in Phase 1, affiliate suspension stops new attribution without deleting earned money.
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e`: staff searches a buyer phone in `08…`, `62…` and `+62…` forms and reaches the same masked record; suspends and restores an affiliate with a reason; verifies that staff merge execution is disabled; keyboard-only and 320px runs of the search and detail screens; denied direct URLs for each missing capability. Record only observed results.
- Added assertions (second documentation pass and D-19): an MFA reset is four-eyes for affiliate accounts; staff buyer merge execution is decided disabled (not-found) in Phase 1.

### T-64 — Compliance center (Phase 2, deferred): verification queue, takedown notices, complaints, privacy requests, incident register, registrations
- Status: Deferred. No screen of Phase 2 is reachable. Checked against the code on 2026-12-31.
- Entry criterion: the activation criteria (a) to (e) below, recorded in `docs/DECISIONS.md`.
- Status before 2026-12-31: Planned (Deferred, Phase 2; do not start until the activation criteria below are recorded; specification only)
- Direction change 2026-11-15 (documents only): per-product takedown of a digital listing and a `suspended` grant state belong to this task's takedown slice (C-G1, D-32); the first release uses report intake and store suspension only.
- Primary requirement: PR-30
- Constraints: ADR-0011 §3 and §5, UX-22 (P2 screens), IAM-15 (P2 capabilities), PRIV-9, PRIV-4, PRIV-5, PRIV-8, DATA-14, SA-15, SA-21, SA-22, SA-29 to SA-33, SF-13, HTTP-18 to HTTP-20, JOB-11. Bukalaris is an online-store platform, not a marketplace; these workflows exist only for when licensing alignment or the owner's choice requires them. Statutory readings (PP 80/2019 notice and takedown, complaint handling, merchant identity; UU PDP 27/2022 breach notification, erasure and consent; PSE registration) are UNVERIFIED secondary-source items; the configured response and notification periods are advisor decisions and are never hard-coded. No automatic sending of notifications, no automatic closure.
- Activation criteria (all required, recorded in `DECISIONS.md` and in an audited platform setting): (a) an owner or advisor decision that the workflows apply, because licensing alignment classifies the platform accordingly (UNVERIFIED) or the owner opts in; (b) PSE/TDPSE and related registration status recorded by the owner (OPEN, never invented); (c) intake channel, response-time policy and retention policy approved by the privacy owner with numeric values; (d) a named incident coordinator and privacy contact (PRIV-5); (e) T-63 delivered (cases, status history, audit extension).
- Dependencies: T-63, T-62, T-59, T-58, T-43, T-54, T-74
- Notes: T-58 and T-43 provide the privacy-request execution services; T-54 provides affiliate disputes and offers; T-15 provides the domain data behind SA-19 (that screen stays absent until T-15 delivers).
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Activation switch. An audited setting activates the Compliance center and records actor, time and criterion; before activation every P2 route returns not-found, menu items are absent, SF-13 and HTTP-20 are not routable and JOB-11 does nothing. Deactivation hides the screens and keeps data.
  - Slice 2 — Verification queue (SA-15) and affiliate dispute and offer directories (SA-21, SA-22): cross-store queue with age and overdue marker over `account_verification`; reasoned decisions; activation introduces no activation gating by itself.
  - Slice 3 — Takedown notices and complaints (SA-29, SA-30, SF-13, HTTP-20): public intake form with uniform acknowledgement, rate limit, body cap and no personal-data echo; triage; action on the reported item only through the owning service (disable a product or store with a seller-visible reason, seller counter-response, reinstatement); due dates from the configured policy; cannot be closed without decision and reason.
  - Slice 4 — Privacy requests (SA-31, HTTP-18): queue with verification status, request type, due date from policy, execution through the existing T-43 and T-58 services, PRIV-4 retention-conflict escalation, single-use no-store export released only with a second approver (`privacy.export.approve`).
  - Slice 5 — Incident register (SA-32) and registrations (SA-33): incident with detection and awareness timestamps, affected data classes, containment, notification checklist and drafts, countdown from the recorded awareness time to the configured notification period, review record; registrations and retention table with owner-supplied values only; JOB-11 clock sweeper marks overdue and raises console alerts from an injected clock and never closes, sends or deletes.
  - Slice 6 — Audit export and domain overview: HTTP-19 `GET /admin/audit/export` (capability `audit.export` with an executed four-eyes approval, masked fields, bounded range, single-use no-store response, the export itself audited; extends the SA-37 viewer delivered by T-62) and SA-19 `/admin/domains` (read-only domain and TLS status through the owning domain services; not-found until T-15 delivers them). Both are P2 and not routable before activation. Tests: both routes return not-found before activation, the export is refused without `audit.export` or without a second approver, exported values are masked, the export is audited, and seller, affiliate and buyer sessions are denied.
  - Execute Vitest/PostgreSQL through `pnpm --filter @bukalaris/db test` and Playwright through `pnpm --filter @bukalaris/web e2e`: pre-activation not-found for every P2 route and the public intake; overdue calculation under an injected clock; closure refused without decision and reason; export single-use, no-store, expiring and refused without a second approver; intake uniform responses for valid, invalid and throttled input; a notice acts only through the owning service and cannot edit seller data directly; incident countdown equals the recorded awareness time plus the configured period; seller, affiliate and buyer sessions denied on every P2 `/admin` route. Record only observed results; no statutory conclusion is claimed.
- Added assertions (second documentation pass): the SF-13 intake follows SEC-21 (bot friction, reporter personal-data and retention rules, reporter URLs are never fetched, protection against malicious takedown requests) and `report` is a reserved route root (T-70).

### T-65 — Tax foundation: dormant policy engine, tax settings, payout tax hook and voluntary tax identity
- Status: Partial; live in production, with withholding dormant. The company tax profile and store tax data came with T-202. Checked against the code on 2026-12-31.
- Left: a command or job that moves sealed tax ids to a new key: `resealTaxIdentity` (`packages/db/src/tax/reseal.ts`) has no caller. The rest belongs to T-67.
- Closes when: the re-seal runs from a documented command in `docs/RUNBOOK.md` and `pnpm --filter @bukalaris/db test t65-tax.test.ts` proves it with two keys.
- Status before 2026-12-31: Delivered locally 2026-10-28, slices 1 to 4 (committed in `302cfa4` on `main`; migration 0012 section T-65; `packages/db/src/tax/**`; report `docs/tracks/t65-tax.md`). Independent review done; fixed: the database stamps the confirmation time, NULL-safe bracket checks, review evidence changes only with a status change, reseal key-id format, wider numeric-literal scan. DEFERRED: `affiliate_payout` wiring and the hook call (T-53), identity review/approve/revoke services (dormant), policy authoring and activation (T-67; T-50's PPN switch authors its own owner-decision `vat_output` version), Owner screens (T-66/T-62), statements and the document sequence allocator (T-71), key values and custody (`KEYRING_TAX_IDENTITY`, `IDENTITY_FINGERPRINT_KEY`) and JOB-23 registration, the privacy notice (OPEN-T9), retention of referenced identities (OPEN-T18), a database-level lock on the withholding flags until T-67 (today only `NODE_ENV=test` plus the CHECKs; a production process must never run with `NODE_ENV=test`), `restricted` class for tax tables (T-59b).
- Primary requirement: PR-31
- Constraints: BILL-7, BILL-8, BILL-9, DATA-11, DATA-15, IAM-15, PRIV-6, PRIV-10, NFR-2, ADR-0005 (and amendment), ADR-0009, ADR-0012. Startup defaults are OFF: no withholding, no collection, no payout gate on tax identity, no PKP/e-Faktur or seller tax KYC. Integer-IDR arithmetic only; no tax rate, base fraction, bracket or deadline in source, seeds or defaults (test fixtures are arbitrary numbers, never asserted as statutory). T-53 must not create `affiliate_tax_identity` or `tax_policy`; this task owns `tax_identity` and `tax_policy_version` (DATA-15).
- Dependencies: T-59, T-60
- Notes: T-59 supplies the `platform` and `affiliate` isolation classes and T-60 the `tax.*` capability grants. T-50 and T-53 depend on this task, so it depends on neither.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Add the DATA-15 tier A tables only: `tax_setting` (migration seeds version 1 with `statements_enabled` ON and every other flag OFF; CHECKs tie `withholding_enabled` to the identity flag, an activation reference and a confirmed entity profile), `tax_entity_profile`, `tax_identity` (sealed columns not granted to `bukalaris_app`, own-subject RLS under `app.affiliate_id`, partial unique `approved`, keyed fingerprint, immutable versions), `tax_policy_version` (exclusion constraint on confirmed effective ranges; `btree_gist` through the superuser bootstrap or the documented advisory-lock fallback; no column defaults for any rate, fraction, bracket or day), `tax_computation`, `tax_document` plus `tax_document_sequence`, and append-only `tax_event`. The `affiliate_payout` columns that reference these tables (`tax_setting_version_id`, `tax_computation_id`, the composite foreign key and the CHECK) are added by T-53 slice 1, which consumes these tables. Register every table in the T-59 isolation registry (class `platform`, with the stated own-subject exceptions), REVOKE UPDATE/DELETE as specified, add no seed policy rows.
  - Slice 2 — Implement the pure computation module from the BILL-9 contract with BigInt/`numeric` intermediates: policy resolution on `as_of_date` (exactly one confirmed version or `no_effective_policy`), `floor`/`half_up`/`ceil` applied once to base and once to tax, bracket tax, `per_payment` and `cumulative_true_up` with clamp flag, `policy_invalid` refusal, and a deterministic `inputs_sha256`. Add a repository test that fails if a numeric tax parameter literal appears in non-test source under the tax module.
  - Slice 3 — Provide the payout tax hook as a service that T-53 calls inside its payout-request transaction (this task builds and tests the service against fixture payout ids; T-53 wires it to `affiliate_payout`): read the effective `tax_setting` once under the per-affiliate lock the caller holds; with defaults return tax 0, no computation and the setting-version snapshot; with `tax_identity_required_for_payout` return the refusal `tax_identity_missing` so the caller refuses before any debit; with `withholding_enabled` (fixture and test environments only) insert one `tax_computation` using the caller's pre-generated payout id and return the amounts for the payout row. Provide the transitions the caller invokes: rejection marks the computation `void`; paid marks it `recognized` (ledger accrual arrives in T-67). The setting service accepts `withholding_enabled = true` only with the recorded activation reference and a confirmed entity profile; the UI and API expose no activation control in this task (production activation is gated by the ADR-0012 section 5 criteria, not by code). T-50 reads the effective confirmed `vat_output` `tax_policy_version` through the same policy resolver.
  - Slice 4 — Voluntary identity service behind `identity_capture_enabled`: submit, replace (new version), withdraw (crypto-erase sealed columns and fingerprint when unreferenced), sealing with subject/version/kind-bound AAD and key custody outside the database, last-four mask, duplicate flag, `tax_event` per transition; no review or payout dependency in startup mode.
  - Execute Vitest through `pnpm --filter @bukalaris/db test`: fixture policy cases reproducing the BILL-9 illustration (flat, bracketed, cumulative true-up second payout), all three rounding modes at the half boundary, zero and maximum-bigint-adjacent gross, clamp, `policy_invalid`, no effective policy, the `vat_output` lookup returning exactly one confirmed version or none, concurrent hook calls serialized with correct year-to-date (the test simulates the caller's lock), replay returning one computation, and an assertion that defaults produce `tax_idr = 0` with no computation. Real PostgreSQL: overlapping confirmed ranges rejected, confirmed-row and issued-payload updates rejected, partial unique indexes, column-level grants (the app role cannot select sealed columns), RLS fail-closed without `app.affiliate_id`, no DELETE grant. Prove affiliate A cannot read affiliate B's identity. The payout composite foreign key is asserted in T-53; statement and payout-journey cases are in T-71.
- Added assertions (second documentation pass): the tax sealing keyring (`KEYRING_TAX_IDENTITY`) and the distinct fingerprint key (`IDENTITY_FINGERPRINT_KEY`) carry a `key_id`, with the tax ring covered by the JOB-23 re-seal run; the literal-scan test also covers checkout and `order_financials` code, so a VAT rate literal such as the COD-fee VAT cannot appear outside policy lookups.

### T-71 — Earnings statements, seller invoice export and Owner invoice register
- Status: Partial; live in production. The seller's invoice download is built, and the Owner console shows paid PPN invoices by month (T-202, T-222). Slice 1 (affiliate statements) moved to T-121. Checked against the code on 2026-12-31.
- Left: a download of all paid subscription invoices for the Owner; the file on `/admin/billing/faktur` holds only invoices that still need a faktur.
- Closes when: an audited export with a test beside `packages/db/test/t202-faktur.test.ts` whose totals equal the month on the screen; or the owner says the month screen is enough.
- Status before 2026-12-31: Partial (slice 2 seller half delivered locally 2026-12-15, see the follow-up below; Owner register and slice 1 open; otherwise Proposed; startup, small; ADR-0012 and BILL-9 specify the target, not implementation evidence; split from T-65 on 2026-10-27 because statements read the affiliate ledger delivered by T-53 and invoices delivered by T-50)
- Direction change 2026-11-15 (documents only): re-scope before starting: the affiliate part is deferred (C-A5, T-121); for a `seller_owned` store the seller statement is built from order and payment records, not from `ledger_entry` (T-107).
- Primary requirement: PR-31
- Constraints: BILL-7, BILL-8, BILL-9, DATA-11, DATA-15, IAM-15, PRIV-6, PRIV-10, NFR-2, ADR-0009, ADR-0012. Integer-IDR arithmetic only; statements carry no buyer data, order identifier or full tax identifier; no tax rate in source.
- Dependencies: T-65, T-53, T-50
- Notes: T-66 delivers the statement screens and downloads; this task delivers the generator, stored documents, exports and route handlers.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Earnings statements: a statement builder over `affiliate_ledger_entry` only (no order join; totals for credits, voids, payouts gross/tax/net, reversals, adjustments, opening and closing balance, pending as information), the `tax.statement.generate` job for each Asia/Jakarta month and an annual statement in January, idempotent by the unique issued-document index and equal `payload_sha256` on replay, document numbers from `tax_document_sequence` in the issuing transaction, replacement by `revision + 1`, and PDF and CSV renders produced from the stored payload.
  - Slice 2 — Add the seller own-invoice CSV export and the Owner platform invoice-register export over stored invoice snapshots, each audited.
  - Execute Vitest and real-PostgreSQL tests through `pnpm --filter @bukalaris/db test`: statement job replay producing no second row and an identical hash, monthly statements summing to the annual statement, every figure equal to an independent ledger query, own-subject RLS (affiliate A cannot read affiliate B's statements), seller export limited to the seller's own store invoices, exports audited, and the T-53 payout with default settings carrying `tax_idr = 0` and net equal to gross with no tax rows.
  - Execute route-handler tests with authenticated test requests (browser coverage belongs to T-66): an own-statement download works in PDF and CSV with identical figures and a cross-affiliate id returns not-found. Record observed results only after execution; this block claims no passing tests.
- Added assertions (second documentation pass; final policy round): this task owns JOB-14 and the services behind HTTP-22, HTTP-28 and HTTP-29, plus the AF-10 and SC-31 data; the statement pending line counts only attributions that are delivered and not yet released or inside the hold, with no `unfunded` exclusion.
- Follow-up 2026-12-15 (`task/t71-invoice-export`): slice 2, seller half delivered locally. `exportSellerInvoices` (`packages/db/src/billing/export.ts`) returns the store's own subscription invoices created (WIB date) in a range of at most 366 days as CSV with the stored values (IDR integers, period end exclusive, times in WIB), every cell through the T-68 formula neutraliser, audited as `billing.invoices.export` (range and row count); `billing.read`, so staff and a store in arrears keep it. Route HTTP-29 `GET /seller/billing/invoices/export` and screen SC-31 `/seller/billing/export` (T-66 TX-P3), linked from SC-28. The file starts with a UTF-8 byte order mark (Excel); dates from 2000 to 2099; more than 1,000 invoices are refused, never truncated; a HEAD (405) or a navigation from another site or a sibling host (back to the form) does not run it, so it causes no audit row. Tests `test/t71-invoice-export.test.ts`, `e2e/t50.spec.ts` ("invoice CSV export"); 7 mutation checks; independent review (no P1/P2, six P3 fixed, BUILD-LOG). Not done: the Owner invoice-register export, which belongs to the TX-02 register tab (T-66 slice 1, the dormant tax screens; backlog decision on the tax screens).

### T-66 — Startup tax UI: Owner tax overview, earnings statements, voluntary identity
- Status: Deferred with T-121. The seller's invoice download (TX-P3) came with T-71, the company and store tax data with T-202; what is left shows affiliate statements and identities only. Checked against the code on 2026-12-31.
- Entry criterion: the entry criteria of T-121 hold.
- Status before 2026-12-31: Planned; the seller's tax-data form was delivered by T-202, the rest is open (Proposed; startup UI only; consumes T-65 and T-71 services and accepted UX-23 screens TX-01 to TX-03 and TX-P1 to TX-P3)
- Direction change 2026-11-15 (documents only): re-scope before starting: the affiliate earnings statement and affiliate tax identity are deferred (C-A5, T-121), and a `seller_owned` store has no ledger, so seller figures come from order and payment records (T-107).
- Primary requirement: PR-31
- Constraints: UX-23, UX-22, UX-19, UX-18, BILL-9, DATA-15, IAM-15, PRIV-9, PRIV-10, ADR-0011, ADR-0012. Data-layer masking, capability-gated controls absent (not disabled) for operators without them, the Phase 2 screens stay out of navigation and return the not-activated page. No tax rate or legal conclusion in UI copy; statement wording is OPEN-T10 and notice wording is OPEN-T9.
- Dependencies: T-65, T-71, T-62, T-54, T-50
- Notes: T-62 supplies the Owner shell and capability-gated menu, T-54 the affiliate portal host, T-50 the seller billing UI.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Owner TX-01 overview and settings (flags with history, editable `statements_enabled` and `identity_capture_enabled` with reason and notice confirmation, locked flags with the unmet activation checklist, PPN link), TX-02 statements list and detail with PDF/CSV download and reasoned replacement and the invoice-register tab, TX-03 identities list (masked, read-only in startup mode). Register the routes in the Owner nav under the "Pajak" group with the `tax.*` capability gating from IAM-15.
  - Slice 2 — Counterpart screens: affiliate earnings statements (TX-P1), the optional tax identity form with notice, masked read-back and withdraw (TX-P2), seller invoice export (TX-P3). (TX-P3 done 2026-12-15 as SC-31 with the T-71 slice 2 service; TX-P1 and TX-P2 stay deferred with the affiliate re-scope.) Each follows UX-19/UX-18 shell and states.
  - Execute Vitest component/DTO tests and Playwright through `pnpm --filter @bukalaris/web e2e`: operator with only `tax.read` sees TX-01 to TX-03 without edit controls; `tax.manage` can toggle the two editable flags and the change is versioned and audited; a direct request to a dormant URL gives the not-activated page; statement download PDF and CSV carry the same figures; replacement keeps the old revision visible as replaced; affiliate sees only own statements; identity form shows only the last four characters after saving and withdraw erases the value; inspect HTML, RSC/JSON and exports to prove no full tax identifier, buyer data or order identifier appears. Mobile 320 px and keyboard-only flows cover empty, error and conflict states. Record observed results only after execution.
- Added assertions (second documentation pass): this task owns the screens AF-10 (TX-P1, download HTTP-28) and SC-31 (TX-P3, download HTTP-29) and the Owner TX screens, using the T-71 services.

### T-67 — Phase 2 tax: withholding, liability ledger, remittance, tax documents, filing pack, period close and full tax center (deferred)
- Status: Deferred. Withholding is dormant. Checked against the code on 2026-12-31.
- Entry criterion: the entry criteria below; first the owner's decision to activate.
- Status before 2026-12-31: Planned (Deferred; no implementation until the owner activates Phase 2; entry criteria below are gates, not defaults)
- Primary requirement: PR-31
- Constraints: ADR-0012 sections 3 and 5, BILL-9 W1 to W12, DATA-15 tier B, PRIV-10, IAM-15, UX-23, ADR-0005 (and amendment), ADR-0006, ADR-0009. Not legal or tax advice: every legal treatment comes from an advisor-confirmed policy version, never from code. Marketplace collection (PMK 37/2025) is out of scope; Bukalaris is not a designated collector.
- Dependencies: T-66, T-74
- Entry criteria (all required before this task is un-deferred): the owner decides to activate and records the reference; platform legal entity type, NPWP and PKP status supplied (OPEN-T1 to OPEN-T3); tax advisor and accountant named (OPEN-T4); e-Bupot/e-Faktur access evidence and the deposit procedure supplied (OPEN-T5, OPEN-T6); advisor answers for the policy-level OPEN items (OPEN-T11 to OPEN-T16); PRIV-10 notice and retention approved (OPEN-T9, OPEN-T18); payee notice period defined (OPEN-T8).
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Tier B schema and jobs: `tax_period`, `tax_ledger_entry`, `tax_remittance`, `tax_export_run` with the partial unique indexes, sign CHECKs, closed-period insert trigger and no UPDATE/DELETE grants; add `tax_period_id` to `tax_computation` and `tax_document`; jobs `tax.period.open`, `tax.reconcile`, `tax.document.issue`, `tax.deadline.alert`, all idempotent on their natural keys.
  - Slice 2 — Policy lifecycle and activation service (W2): draft, submit, advisor-confirmed confirm with a different approver for `commission_withholding`, retire, rollback by new version, `approval_request` four-eyes, and the activation action that creates the new `tax_setting` version with `effective_from` in the future and enforces every ADR-0012 criterion in the service.
  - Slice 3 — Recognition and ledger (W3, W4): on payout paid mark the computation `recognized`, assign the period and insert exactly one `accrual`; on rejection void with no ledger row; corrections, adjustments and the W10 treatments (`manual_review`, `no_tax_effect`, `reduce_base_current_period`) as signed rows referencing originals; outstanding liability derived from the ledger only.
  - Slice 4 — Remittance (W4): prepare, approve with a different operator, record paid with opaque billing code and receipt number, void and reverse, amount bounded by outstanding under the period lock; no provider or authority API.
  - Slice 5 — Documents (W5, W7, W11): withholding slips with data for e-Bupot-style filing, VAT invoices and credit notes under `pkp_gate_enabled` (PKP and non-PKP counterpart variants, UNVERIFIED formats), annual tax statements, numbering, replacement and cancellation, delivery to the payee portal, seller PKP/tax profile capture.
  - Slice 6 — Filing pack, reconciliation and period close (W6): CSV set per tax type and period revision with deterministic ordering, checks R1 to R7, close and four-eyes reopen with `revision + 1`, deadline settings from policy only, export audit with hash and purpose.
  - Slice 7 — Full tax center UI TX-04 to TX-10 and the TX-03 review actions per UX-23, hidden until activation, with masking, purpose-bound reveal and capability gating.
  - Execute Vitest and real-PostgreSQL integration through `pnpm --filter @bukalaris/db test`: replay of paid/recognition events inserts one accrual, concurrent accruals and remittances never exceed outstanding, a closed period refuses entries at the database, reopen without a second approver is refused, corrections never exceed originals, a rollback policy leaves earlier snapshots untouched, ledger sums equal recognized computations minus remittances for every period, slips equal computations by count and tax, deterministic export hashes, no inner-join balance, and no DELETE path. Use advisor-style fixture policies only; never assert statutory rates.
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e` in a test environment with fixture activation: Owner activates (four-eyes), a payout is withheld and paid, the slip appears in the payee portal, the accountant exports the filing pack, remittance evidence is recorded by two operators, the period closes and reopens; cross-role masking (no full identifier in HTML, RSC/JSON or export for anyone without the break-glass reveal); keyboard and 320 px states. Record observed results only after execution; no production or advisor-approved result is claimed by this block.
- Added assertions (second documentation pass): this task owns JOB-15 to JOB-18.

### T-68 — Issue reports queue, export and function health
- Status: Partial; live in production. Queue, export and health per page are built; attachments stay out (D-18). Checked against the code on 2026-12-31.
- Left: delivery of alerts (with T-9) and the retention period of reports (Q-11).
- Closes when: T-9 has a real alert channel and `/admin/ops` shows a period for problem reports; `pnpm --filter @bukalaris/db test t68-issues.test.ts` passes.
- Status before 2026-12-31: Slices 1, 2 and 4 and the export and sweep part of slice 3 delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0015 section T-68; `ops/console-issues*.ts`, `/admin/issues`, HTTP-23 export; report `docs/tracks/t68-issues.md`). Independent review done; fixed: the database guard also covers INSERT and the identity columns of a report, CSV neutralises a leading TAB or CR. DEFERRED: HTTP-24 and attachments (dormant by D-18), real delivery to the alert sink (OBS-6: owner chooses the sink and credentials), the `issue_report` retention period (privacy owner), related Update Log entries (T-69), default `ops.issues.report` grant for every staff member (T-59b), the resolution note also lives in append-only event and audit rows (store a digest and length instead of the text before enabling retention).
- Follow-up 2026-12-14 (`task/hardening-batch1`): the resolution note no longer reaches the append-only `issue_report_event.reason` and the audit reason: both hold `noteDigest` (`catatan sha256:<16 hex> · <n> karakter`), the text stays on `issue_report.resolution_note` where retention reaches it; test `t68-issues.test.ts` retention case, mutation-checked.
- Primary requirement: PR-30
- Constraints: UX-22 (Issue reporting), IAM-15 (`ops.issues.report`, `ops.issues.manage`), PRIV-9, SEC-11, OBS-5, DATA-14 (`issue_report`, `issue_report_event`, `issue_report_attachment`), ADR-0005 (T-59 amendment), SA-14, SA-36, SA-50, HTTP-23, HTTP-24, JOB-13. Descriptions and context render only as text; no HTML or markdown; allowlisted stored fields only. Retention period and size or rate numbers are OPEN configuration, not hard-coded.
- Dependencies: T-62, T-23, T-74
- Notes: T-62 supplies the control, the table and the submit action; T-23 (Log System) is implemented.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Queue and detail (SA-50): filters (status, category, severity, ARCH-5 page id, assignee, date range, has log link, bounded parameterised text search), counts, sort, detail with labelled context, resolved page id and its ARCH-5 title and task, links to SA-06 and SA-05 (shown as links only for `logs.read` holders), possible duplicates by `dedupe_key`, event history. Reads of list and detail are audited.
  - Slice 2 — Transitions and assignment: compare-and-swap status machine (new → triaged, duplicate, wont_fix; triaged → in_progress, resolved, duplicate, wont_fix; in_progress → triaged, resolved, wont_fix; resolved, wont_fix, duplicate → triaged), resolution note required for resolved, wont_fix and duplicate, duplicate target must exist and not be a duplicate itself (no self or cycle), assignee must hold `ops.issues.manage`, each change writes an `issue_report_event` and an audit row.
  - Slice 3 — Export and attachments: HTTP-23 CSV and JSON of the current filter, allowlisted columns, bounded row count, CSV cells starting with `=`, `+`, `-`, `@` neutralised, no-store, export audited with filter and row count; optional screenshot attachments (PNG or JPEG, size cap) re-encoded to strip metadata and served through HTTP-24 with authentication, `nosniff` and download disposition; JOB-13 retention sweep deletes or anonymises context and attachments after the configured retention.
  - Slice 4 — Function health: SA-36 table per ARCH-5 id (open by severity, oldest open age, 7-day count, 24-hour `system_log` error count for the mapped module) linking to the pre-filtered queue, an "unmapped" row, and the SA-14 "Masalah terbuka per halaman" card for `ops.issues.manage` holders only.
  - Execute Vitest/PostgreSQL through `pnpm --filter @bukalaris/db test`: transition matrix including invalid and concurrent transitions, duplicate cycle refusal, audit rows for transition, assignment, list read, detail read, export and attachment read, a staff member without `ops.issues.manage` refused on queue, export and attachment, non-staff sessions refused, CSV neutralisation of `=cmd`, stored description with `<script>` returned as inert text, per-page counts equal to an independent query on a fixture, retention sweep idempotent under an injected clock.
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e`: file two reports from two different pages with the Lapor masalah control, find both in the queue under the correct ARCH-5 ids with correct correlation ids, open the linked Log System event, assign, triage, mark one duplicate of the other with a note, export JSON and CSV, and see the SA-36 counts change; the queue and the control pass keyboard-only and 320px checks; a staff member without `ops.issues.manage` sees the control but not the queue and gets the denied state on the direct URL. Record only observed results.
- Added assertions (second documentation pass; decided by D-18 on 2026-10-27): no screenshot attachments are built in Phase 1 (the optional attachment part of slice 3 and HTTP-24 stay dormant); `scrubText` also strips NIK, NPWP and bank-number patterns, with canary tests; reports are limited by `RL-ISSUE` and a new report notifies the alert sink (OBS-6).

### T-69 — Update Log: authoring, public site at logs.bukalaris.com, feed and what's-new indicator (optional, Phase 1.5)
- Status: Deferred (optional). No code exists; sellers read platform notices in their console (T-191, T-207). Checked against the code on 2026-12-31.
- Entry criterion: the owner wants a public changelog.
- Status before 2026-12-31: Planned (Proposed 2026-10-27; specification only; optional, build only when a public changelog is wanted; no Phase 1 task depends on it)
- Primary requirement: PR-30
- Constraints: UX-22 (Update Log), IAM-15 (`updates.write`, `updates.publish`), DATA-14 (`update_log_entry`, `update_log_revision`, `update_log_entry_issue`, `update_log_public`, `update_log_seen`), ADR-0005 (T-59 amendment: public read uses only the published-only `shared-read` projection), ADR-0008 (the `logs` host label and dispatch), SA-51, SA-52, UL-01, UL-02, HTTP-25, JOB-19. This is not the internal Log System. The public host sets no cookie, runs no analytics, makes no third-party request and exposes no personal-data field, author identity, release revision or issue-report id.
- Dependencies: T-62, T-51, T-70, T-59, T-74
- Notes: T-70 supplies the `logs` host dispatch (until then the public pages are reachable only on the internal prefix in local development); T-59 supplies the published-only `shared-read` projection grants; T-68 is needed only for the optional issue-report links.
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Data and state machine. Add the DATA-14 update-log tables; states draft → scheduled or published, scheduled → draft or published, published → unpublished, unpublished → published; every edit inserts an immutable revision; an edit to a published entry leaves the previously published revision live until "Publish update"; slug immutable after first publish; the publish and unpublish transaction writes and removes the `update_log_public` row; no hard delete. `updates.write` cannot schedule, publish or unpublish; unpublish needs a reason; optional four-eyes platform setting (default off) routes publication through `approval_request`.
  - Slice 2 — Authoring screens SA-51 and SA-52: list by state, editor with title, summary, restricted-markdown body, category, audience tags, version label, entry date, pinned flag, optional release revision and issue links (staff only), server-rendered sanitised preview, revision history with restore-as-new-revision, schedule in Asia/Jakarta, publish now, publish update, unpublish, optimistic concurrency conflict that keeps the draft. JOB-19 publishes due scheduled entries exactly once and audits the system actor.
  - Slice 3 — Sanitised rendering. Use a maintained markdown parser and HTML sanitiser (no hand-written regex sanitiser): allowed headings 2 to 4, paragraphs, emphasis, lists, inline and block code, block quotes and `https:` links with `rel="noopener noreferrer nofollow"`; raw HTML is escaped, `javascript:` and `data:` links dropped, images disallowed in this phase; sanitised HTML is stored on the revision and re-sanitised on render.
  - Slice 4 — Public site and feed: UL-01 list (pinned first, Asia/Jakarta date grouping, GET filters by audience and category that work without JavaScript, fixed page size with stable next links), UL-02 entry permalink, identical not-found for unknown, draft, scheduled and unpublished slugs, HTTP-25 JSON Feed 1.1 with published entries only; response validators and revalidation on publish and unpublish within the configured staleness; strict CSP, `nosniff`, no `Set-Cookie`; semantic HTML, `<time datetime>`, 320px, keyboard and visible focus, `lang="id"`.
  - Slice 5 — Logs-host proxy profile and revalidation. The proxy gives `logs.bukalaris.com` a host-specific profile: a static CSP without per-request nonces or inline script, no `bl_rid` request-id cookie and no `Set-Cookie` of any kind, GET and HEAD only, and the `Cache-Control` for the configured staleness (the global nonce CSP and request-id cookie of the other hosts do not apply here). Next.js revalidation runs inside the web process and the worker cannot call it, so Owner console publish and unpublish actions revalidate in-process, and the scheduled publish of JOB-19 uses the authenticated internal handler HTTP-30 `POST /api/internal/updates/revalidate` (service credential, never routable on a public host); if that handler is not built, time-based staleness is the only mechanism and the unpublish delay equals the configured staleness. Tests: a golden proxy case for the logs host (no `Set-Cookie`, no nonce, no `bl_rid`), HTTP-30 refused without the credential and on any public host, and a scheduled publish becoming visible within the configured staleness.
  - Slice 6 — "Apa yang baru" indicator in the Owner console shell: count of published entries with audience `platform` newer than the staff member's `update_log_seen` time, latest five on open with links to the public site, marks seen, omitted on zero or source failure; the shell component takes an `audience` and a seen-state adapter so other surfaces can adopt it later without a shared cross-host cookie.
  - Execute Vitest/PostgreSQL through `pnpm --filter @bukalaris/db test` and `pnpm --filter @bukalaris/web test`: draft, scheduled-not-due and unpublished entries never selected by the public queries or the feed (including a direct slug request and a warm-cache case after unpublish within the configured staleness); a scheduled entry appears only at or after its time and after JOB-19, once, with a repeat run a no-op; markdown with `<script>`, `<img onerror>`, `javascript:` links and raw HTML renders inert in page, feed and preview; the feed validates as JSON Feed 1.1 and lists only published entries; a schema scan proves no personal-data column in `update_log_public`; edits create revisions, editing a published entry does not change the live page until Publish update; `updates.write` cannot publish; seller, affiliate, buyer and non-staff sessions cannot reach authoring; with four-eyes on, the publisher cannot approve their own publication; the public responses contain no `Set-Cookie`.
  - Execute Playwright through `pnpm --filter @bukalaris/web e2e`: author a draft, preview, schedule, publish, edit after publication and publish the update, unpublish and see the public page and feed drop it; filter by audience and category with JavaScript disabled; the list and entry pages pass keyboard-only and 320px checks; the Owner header indicator count changes after publishing a `platform` entry and clears after opening it. DNS/TLS and the deployed cookie-free behaviour of `logs.bukalaris.com` need separate observed environment evidence; local route tests do not claim production readiness. Record only observed results.
- Added assertions (second documentation pass): feed and permalink URLs use the configured `LOGS_ORIGIN` (canonical origin), and `/updates` answers not-found on every other host.

### T-70 — Exact-host dispatch, per-surface sessions and cookies, and reserved-label enforcement
- Status: Done (closed 2026-12-31); live in production. Slice 5 came with T-15, CSRF protection with T-82, the shared sign-in limiter with T-83, the second root domain with T-102.
- Status before 2026-12-31: Slices 1, 2, 3 and 4 delivered locally 2026-10-28 (committed in `14772b1` on `main`, nothing deployed); slice 5 is only a fail-closed seam. Observed results: `pnpm map:check` ok, `pnpm lint` and `pnpm typecheck` clean, `pnpm build` ok, DB suite 22 files / 229 tests passed (new `packages/db/test/host.test.ts`: the DOM-5 golden table of 31 host × path × method rows over 9 hosts, reserved-label, origin and cookie-name cases, 42 tests), Playwright 101 passed and 2 skipped in 11.3 min (new `e2e/host-mode.spec.ts`, 9 tests, run by the `host-mode` project against a second server whose origins are `<surface>.localhost`). **Slice 1** (reserved labels): the 16 labels of 08 DOM-5 (`owner`, `app`, `checkout`, `affiliate`, `buyer`, `logs`, `www`, `api`, `mail`, `status`, `docs`, `assets`, `cdn`, `cname`, `berkah`, `bos`) are refused by `slugFromHost`, `createStore`, the Owner console store-creation input and, as route roots including `report`, by the CMS page slug list; `app.<root>/login` never resolves as store `app`. Not done: no affiliate handle code exists yet, so T-52 must call `validClaimableLabel` (`platform/host.ts`); no store-rename path exists; there was no automated pre-activation check for existing stores that already use a reserved label at delivery (closed 2026-12-14 by CHECK `store_slug_not_reserved_chk`, migration `0030`; see the follow-up below). **Slice 2** (exact-host dispatch): `apps/web/src/proxy.ts` calls the pure `dispatchHostPath`; Owner, Seller, Checkout, Affiliate, Buyer, Logs, affiliate-store and store hosts follow the matrix, other surfaces' prefixes and every `404` cell answer a real 404, the Logs host is GET/HEAD only and sets no cookie, probes answer on every host, apex path mode is retired for a non-local `STORE_ROOT_DOMAIN` and kept on plain `localhost`. Verified both as a pure table and over HTTP with forged `Host` headers. **Slice 3** (per-surface sessions): `apps/web/src/lib/auth.ts` builds one Better Auth instance per surface with its own origin, a secret derived by HMAC domain separation (or explicit `AUTH_SECRET_<SURFACE>`), a trusted-origin list of exactly that origin and `__Host-bl_owner|seller|aff|buyer` session cookies (Secure, HttpOnly, `Path=/`, no `Domain`, asserted from `Set-Cookie`); the instance comes from the request host only. Cross-surface test: a session cookie of each of the five auth surfaces (owner, app, affiliate, buyer, plain localhost) is refused by each of the other four under its own and under the target's cookie name. Non-safe `/api/auth/*` requests need the surface's exact `Origin`, refuse `Sec-Fetch-Site: cross-site` and refuse a cookie request without `Origin`. Store preference, store cart and post-checkout cart cookies take their `__Host-` names in production. Not done: session-bound CSRF tokens (the Origin and Fetch-Metadata checks stood in at delivery, see DOM-6; built since by T-82, `apps/web/src/lib/auth-csrf.ts`), the legacy-cookie read for open carts (nothing is deployed), a separate audience claim (separation rests on secret and name), and the T-59 role design for the auth tables (T-59 is not built). The Owner console UI was not driven under host mode (operator MFA); its sessions were exercised at API level. **Slice 4** (per-host origins): `surfaceOriginsFromEnv` (`PLATFORM_ORIGIN`, `OWNER_ORIGIN`, `APP_ORIGIN`, `CHECKOUT_ORIGIN`, `AFFILIATE_ORIGIN`, `BUYER_ORIGIN`, `LOGS_ORIGIN`, each falling back to `PLATFORM_ORIGIN` then `BETTER_AUTH_URL`) now feeds feed URLs and member invitations (`APP_ORIGIN`), buyer order-status links in mails (`CHECKOUT_ORIGIN`), the checkout handoff URL (`CHECKOUT_ORIGIN`), the seller product URL (`storeBaseUrl`, the store's own host) and each surface's auth `baseURL` (so recovery links follow the surface; not separately tested); in production a missing Owner, Seller, Affiliate or Buyer origin makes that auth instance refuse to start. The worker reads the same variables, so it needs them in its environment. **Slice 5** (custom-domain resolver): `resolveHostSurface` accepts a lookup callback, fails closed on error or no match and the proxy passes none, so an unknown host is 404; the cache and its invalidation on bind, verify, unbind and primary change are not built (T-15). Owner console branding was renamed from "Bos" to "Owner" in the shell and page titles. Not run: `pnpm verify:docker`; production-mode checks beyond the standalone build.
- Follow-up 2026-12-14 (`task/hardening-batch1`): the automated pre-activation check exists: CHECK `store_slug_not_reserved_chk` (built from `RESERVED_HOST_LABEL_LIST`, migration `0030`) refuses a reserved label on insert and update for every role, and applying the migration fails, naming the constraint, while any existing store holds one. Test `t70-reserved-slug.test.ts` (list equality with the TS constant, all 16 labels refused), mutation-checked.
- Primary requirement: PR-14
- Constraints: PR-7, PR-28, PR-30, ADR-0005 (and amendment), ADR-0008, ADR-0010, ADR-0011, 08-DOMAIN-ROUTING (host and path matrix), SEC-3, SEC-9, TEN-2, DOM-1, DOM-3, DOM-4, IAM-3, IAM-5, CRSEC-01, CRSEC-02, CRSEC-05, CRUXR-01, CRUXR-02. CRSEC-03 stays with T-59, CRUXR-03 with T-62; the Meta `autoConfig` part of CRSEC-05 is a T-38 follow-up.
- Dependencies: T-51, T-59 (T-59 was **not** delivered when T-70 was implemented on 2026-10-28: the task ran ahead of the canonical order, so the T-59 role design for the auth tables, referenced by slice 3, is still open and must be applied to the per-surface auth instances when T-59 lands)
- Notes: this task blocks T-62, T-54, T-55, T-58 and T-69, which assume exact-host dispatch and per-surface sessions. The full scope text is owned by ADR-0008 section 3 and the host and path matrix in 08-DOMAIN-ROUTING; the slices below are the delivery split.
- Done when: every slice below is delivered and the Vitest and Playwright runs it lists pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded; slice 5 (custom-domain resolver cache) waits for T-15.
  - Slice 1 — Reserved labels. The reserved platform and infrastructure labels listed in 08-DOMAIN-ROUTING (including `owner` as the active Owner console label, `app`, `checkout`, `affiliate`, `buyer`, `logs`, `cname` and the retired `berkah` and `bos`) are enforced in host parsing, store creation and rename, and affiliate handle claims; a platform label is never turned into a store slug. Test: every reserved label is refused as a store slug and a handle, and `app.<root>/login` never resolves to `/s/app/login`.
  - Slice 2 — Exact-host dispatch in `proxy.ts` per ADR-0008 section 3 and the host and path matrix: each surface host rewrites to its internal prefix; other surfaces' prefixes return not-found; `/checkout*` is served only on the checkout host after activation; `/api` follows the per-host allowlist; apex `/admin`, `/seller` and `/s/…` are retired after host activation as the matrix specifies. A golden table test covers host × path × method for every row of the matrix.
  - Slice 3 — Per-surface sessions: one auth instance per surface with its own origin, secret and `__Host-` cookie name (host-only, Secure, HttpOnly), an audience checked server-side, a trusted-origin and callback allowlist and CSRF protection that does not rely on the cookie alone; the auth tables are accessed under the T-59 role design. Cross-surface denial tests: an Owner session on seller, affiliate, buyer and checkout hosts and the reverse, for every pair of surfaces.
  - Slice 4 — Per-host base origins: feed URLs, order-status links, invitations, recovery links, checkout handoff and the seller "storefront URL" displays are built from per-surface base-origin settings and no longer from `BETTER_AUTH_URL` (CRUXR-02); a feed or `/o/` link built for the `app` host works after dispatch is active.
  - Slice 5 — Custom-domain resolver for the proxy: a narrow lookup behind a cache with invalidation on bind, verify, unbind and primary change; the host parser never imports the privileged pool (ADR-0008); a lookup error fails closed. Until T-15 delivers custom domains the resolver returns no match.
  - Execute Vitest and Playwright: the golden proxy table, a Playwright `*.localhost` host-mode project covering the Owner console, Seller Admin, storefront and checkout hosts, the cross-surface session denials above, and a check that no third-party pixel script can run on a host that serves an admin surface. Record only observed results.
- Added Done-when items (second documentation pass; 08 DOM-5 and DOM-6): the reserved labels include `cname` and `report` is a reserved route root; existing store and handle claims are checked first; the golden table covers every row of the host × path matrix, with a negative case for each `404` cell (apex `/admin`, `/seller`, `/s/<store>`, `/checkout`, a surface prefix on a foreign host, `/o/` redirected from `app`, `/feeds/` on `app`, logs host GET/HEAD only, `/api/health` on every host); the cookie names are `__Host-bl_owner`, `__Host-bl_seller`, `__Host-bl_aff`, `__Host-bl_buyer`, `__Host-bl_order_cart` and `__Host-bl_click`, with CSRF tokens that are session-bound and not cookie-only; `BETTER_AUTH_URL` is retired in favour of `PLATFORM_ORIGIN`, `OWNER_ORIGIN`, `APP_ORIGIN`, `CHECKOUT_ORIGIN`, `AFFILIATE_ORIGIN`, `BUYER_ORIGIN` and `LOGS_ORIGIN` plus per-surface secrets, and production startup fails closed on a missing or duplicated secret and names the variable; `ORDER_LINK_SECRET` no longer falls back to a session secret; legacy cookie names are read once for cart carry-over and then replaced; the shared database-backed auth limiter (`RL-LOGIN`) replaces the in-memory one.

### T-73 — Real mailer delivery and `mail_outbox` hardening
- Status: Partial; live in production. Cloudflare Email Sending delivers (T-185, D-106); the first operator signed in with a mailed link on 2026-12-31, which proves one real mail. Checked against the code on 2026-12-31.
- Left: bounces that arrive later are not read back (D-106), the DNS proof of the sender is not recorded, and mail to unverified addresses needs Workers Paid.
- Closes when: the owner confirms Workers Paid; a mail to an outside inbox shows `spf=pass`, `dkim=pass` and `dmarc=pass` in its headers, recorded in `BUILD-LOG.md`; the bounce reader is built or the owner accepts going without.
- Status before 2026-12-31: Delivered locally 2026-10-28; the provider adapter followed as Cloudflare Email Sending (T-185, D-106, `platform/mail-cloudflare.ts`). Still open: one proven mail from production and the bounce webhook. Original record: delivered except the real provider adapter (committed in `302cfa4` on `main`; migration 0012 section T-73; `platform/mail-transport.ts`, `ops/jobs/mail.ts`; report `docs/tracks/t73-mailer.md`). Independent review done; fixed: local mail in production requires every surface origin on loopback, the dev outbox needs a loopback request host, recipient and subject header safety, definer scope check by role allow-list, privacy export links mails by `order_id`. DEFERRED: the provider adapter, sender domain, SPF/DKIM/DMARC evidence and bounce webhook (Q-16, owner), callers for buyer-proof and support-recovery mail (T-58, T-63), platform `DELETE` on `mail_outbox` until the T-59 contract step, a retention period for delivery rows (owner decision), delivery jobs for legacy order mails created before this migration (nothing is deployed).
- Primary requirement: PR-21
- Constraints: PR-21, NFR-4, PRIV-4, SEC-5, SEC-11, ADR-0005 (and amendment), DECISIONS D-10, Q-16
- Dependencies: T-22, T-59
- Notes: T-63 (support recovery links) and T-58 (buyer proof links) depend on this task because both put one-time URLs into the outbox; automated dunning in T-50 also needs it.
- Done when: a real mailer adapter behind the existing Mailer boundary delivers through the provider the owner selects under Q-16 (provider, sender domain and SPF/DKIM/DMARC evidence are OPEN; local tests use a fake transport); messages that carry one-time links (invitations, recovery, buyer proof, support recovery) have their bodies purged after delivery or expiry; `mail_outbox` is brought under the T-59 table registry, the table-wide `bukalaris_app` UPDATE grant (DECISIONS D-10) and any app-role SELECT of message bodies are revoked, and the buyer-data redaction of T-43 moves to a platform-side function; delivery results (accepted, bounced, failed) are recorded without storing the body. Vitest and real-PostgreSQL tests prove that the app role cannot SELECT any one-time-link body, that redaction still reaches every copy, purge idempotency and bounce recording; the e2e invitation and recovery journeys still pass with the fake transport. Record only observed results.

### T-74 — Periodic enqueuer, job-system hardening and retention framework
- Status: Partial; live in production. Scheduler, job rules and purges are built; periods can be set on the console (T-208). Checked against the code on 2026-12-31.
- Left: the periods themselves (Q-11; every purge is off without one), the setter for `audit_log` (waits for T-59b) and monthly partitions of the log tables.
- Closes when: the owner sets the periods on `/admin/ops` and the next run records a deleted count there; `audit_log` has a setter with a second person; the owner decides on partitions.
- Status before 2026-12-31: Delivered locally 2026-10-28 (committed in `302cfa4` on `main`; migration 0011 section T-74; `ops/jobs/{scheduler,manage,observability,retention}.ts`, worker loop, `scripts/db-restore-rehearsal.sh` guards; report `docs/tracks/t74-jobs.md`). Independent review done; findings fixed (`ops.jobs.manage` enforced in every management service, retention periods only through the audited `retention_set_period()` and an append-only `retention_policy_event`, scheduler uses the database clock and reports `skewed`, `effect_absent` resets the attempt budget, the worker runs `reconcileUnknownJobs`). DEFERRED: a setter for the `audit_log` retention period (refused by the database until operator identity is restricted in T-59b and the change needs four-eyes), monthly partitioning of the log tables (not additive; owner approval at deploy), the access-event class (purge built since: `retention_purge_access_event`, `packages/db/src/ops/jobs/retention.ts`), Owner console screens and alert delivery (T-62, OBS-6 sink OPEN), retention periods (owner decision; the purge stays OFF), the contract step for DELETE grants (T-59).
- Direction change 2026-11-15 (documents only): new retention classes are named by their tasks and stay inside this framework: proof-of-transfer files at 90 days after the order closes (D-33, T-113), AutoLaris callback evidence (T-106), Mengantar webhook events and status history (T-115).
- Primary requirement: PR-5
- Constraints: SEC-18, TD-3, NFR-2, NFR-5, ARCH-5 (JOB-21, JOB-22, JOB-28 to JOB-32), IAM-15 (`ops.jobs.manage`), ADR-0005 (and amendment)
- Dependencies: T-51, T-59
- Added assertions (D-21, 99ribu study; each needs a named automated test): (a) the job state set includes `unknown` and `dead` as first-class constrained values, and a job that crashed after its external call was dispatched becomes `unknown` and is reconciled, never re-dispatched, while a crash before dispatch is requeued (a `markDispatched` fence); (b) a retention purge is off by default, runs only as the table owner through a function with a fixed `search_path`, refuses a spoofed catalog (temporary-schema `pg_class` test) and, using the PostgreSQL catalog, never purges a row that a foreign key still references; (c) retention sweeps are coordinated through the database (one sweep per period via `UNIQUE(kind, key)`), not per-process memory; (d) the restore rehearsal refuses to restore onto the live cluster and verifies artifact references and decryption of escrowed credentials.
- Notes: T-59 is needed for the purge-function grants. The periodic jobs of other tasks depend on this one because nothing else enqueues them: JOB-24 `ledger.release` (T-37), JOB-25 AutoLaris advice poll (T-49), JOB-26 `affiliate.commission.release` (T-53), JOB-09 (T-50), and the sweepers of T-64, T-67, T-68 and T-69.
- Done when: every slice below is delivered and the injected-clock Vitest cases it lists pass (`pnpm --filter @bukalaris/db test`), with observed results recorded.
  - Slice 1 — Periodic enqueuer (JOB-21): one scheduled process inserts periodic jobs with the existing `UNIQUE(kind, key)` where the key is the period, so two enqueuer instances, a restart or a repeated tick create exactly one job per period, plus a liveness heartbeat that the health view and alerts read. Tests with an injected clock: two concurrent enqueuers produce one job per period, a missed tick is caught up once, and a stopped heartbeat is reported.
  - Slice 2 — Job hardening (JOB-22): per-kind lease and heartbeat, priority (money before identity before bulk, so a bulk catalog publish cannot starve payment and shipment jobs), a terminal `dead` state after the maximum attempts, an audited requeue under `ops.jobs.manage`, and a full-rebuild command for the `affiliate_catalog` projection (consumed by T-52). Tests: a long job keeps its lease through the heartbeat, priority order under load, `dead` after the maximum attempts, requeue refused without the capability and audited with it, rebuild idempotent.
  - Slice 3 — Retention framework (JOB-28 to JOB-32): monthly partitions for log-type tables (`signal_event`, `system_log`, `audit_log`, access events, `job`) and one named purge function per class with narrow grants. Every purge stays OFF until the owner decides the retention periods (OPEN; no period is hard-coded or defaulted). Tests: purge disabled by default, an enabled purge removes only partitions older than the configured period, and the app role cannot call the purge functions.
  - Observability (OBS-6, OBS-7): lag metrics and alerts per job kind, dead-letter counts and replay audit; retention jobs JOB-28 to JOB-32 are owned here and JOB-27 by T-52.

### T-76 — Runtime database identity proof at boot
- Status: Done (2026-12-03; merged to `main` as `0614b95` via PR #39, CI run `47037196876` first-try green: `verify` 46m9s, `image` 2m20s; independent R3 review Round 1 + Round 2 PASS; track report `docs/tracks/t76-t77-db-guards.md`)
- Primary requirement: PR-3
- Constraints: SEC-25, SEC-1, NFR-1, ADR-0005 (and amendment)
- Dependencies: T-59
- Done when: the web process and the worker refuse to serve when their pool connects as superuser, as a `BYPASSRLS` role or as a role other than the expected one (`bukalaris_app` / `bukalaris_platform`), with a message that names the variable and never the URL; `/api/ready` stays 503 until the proof passed; Vitest cases with the owner URL, a `BYPASSRLS` scratch role and the correct roles pass (`pnpm --filter @bukalaris/db test`), observed results recorded.
- Outcome (2026-12-03):
  - Built `packages/db/src/platform/db-identity.ts` + `client.ts` (enforces `current_user === session_user`, non-superuser, and `ROLES` `BYPASSRLS` contract from `isolation-registry.ts` — `bukalaris_app` `NOBYPASSRLS`, `bukalaris_platform` intentional `BYPASSRLS` per ADR-0005 — once per pool before any query/transaction/LISTEN/file/notify/largeObject/subscribe; `Symbol.for` cross-chunk error brand + `DrizzleQueryError.cause` unwrap; `globalThis` singleton pool sharing across Turbopack chunks), wired into `worker.ts`, `cleanup.ts`, `apps/web/src/instrumentation.ts` + `lib/boot-proof.ts` (explicit `process.exit(1)` on role mismatch), `api/ready/route.ts` (stays 503 until proof passes), and `scripts/verify-docker.sh` (`/api/ready` 200 assertion).
  - Tests & mutation check: `packages/db/test/t76-db-identity.test.ts` (owner URL, superuser, `BYPASSRLS` scratch role, swapped roles, startup `SET ROLE` spoofing, transient unverified state, real `worker.ts --once` subprocess) + `apps/web/e2e/ops.spec.ts` (standalone wrong-role boot refusal) + `security-headers.spec.ts` fix; mutation check disabling `!expectedBypassRls && identity.hasBypassRls` failed 3 named tests before restore.

### T-77 — Migration journal guard and provider fixture provenance
- Status: Done (2026-12-03; merged to `main` as `0614b95` via PR #39, CI run `47037196876` first-try green; independent R3 review PASS; track report `docs/tracks/t76-t77-db-guards.md`)
- Primary requirement: PR-14
- Constraints: DEL-2, NFR-2
- Dependencies: None
- Done when: a check run by `pnpm verify` (and CI) fails on a journal `when` that does not strictly increase, a journal entry without its `.sql` file, a `.sql` file without a journal entry, and a duplicate index or tag; every provider fixture under `packages/db/test` carries a captured-or-synthetic marker (capture date, environment, sanitized source) and a test fails for an unmarked fixture; both checks are shown failing once on a deliberately broken copy, observed results recorded.
- Outcome (2026-12-03):
  - Built `scripts/check-migrations.mjs` + `scripts/check-migrations.test.mjs` (8/8 `node:test`, 30 entries / 30 SQL files ok), wired into root `package.json` `"migrations:check"` and `"verify"` (therefore CI). Deliberately broken temp copy (non-increasing `when` + `9999_orphan.sql`) exited 1 reporting both problems.
  - Added `_provenance` metadata (`kind: "captured"`, `capturedAt: "2026-10-06"`, `environment: "mengantar-production"`, sanitized `source`) to all 5 fixtures under `packages/db/test/fixtures/mengantar/`, stripped `_provenance` in `shipping.test.ts`, and enforced provenance + secret scanning via `packages/db/test/t77-fixture-provenance.test.ts` (broken temp copy flagged all 6 injected violations including unmarked JSON and quoted JSON secrets).

### T-78 — Scannable QRIS instruction on checkout confirmation and subscription payment
- Status: Done locally 2026-12-13 (`task/t78-scannable-qris`; report `docs/tracks/t78-scannable-qris.md`) — server-rendered SVG QR (`apps/web/src/components/qris-code.tsx`, `uqr`) on SF-08, `/o/<token>` and the subscription payment panel; Playwright `t49`/`t50` 12/12 at 320 px and desktop decode the rendered image back to the stored payload and match the total; mutation check failed as expected. Real-device scan needs a sandbox payload (provider fact).
- Direction change 2026-11-15 (documents only): the QRIS instruction of a buyer order comes from the store's own AutoLaris account (T-106); the subscription part is unchanged.
- Primary requirement: PR-4
- Constraints: UX-12 (QRIS instruction contract), NFR-3, BILL-2, BILL-7, UI-10
- Dependencies: T-49, T-50
- Done when: SF-08 and the seller subscription payment panel render the QRIS payload as a server-generated QR image (no client script, payload never interpreted as markup) with a quiet zone, an accessible name with the amount, the total including the admin fee, the WIB expiry and a copy fallback; Playwright at 320 px and 1366 px decodes the rendered image back to the stored payload and checks the visible total equals `payment_attempt.total_idr` (`pnpm --filter @bukalaris/web e2e`), observed results recorded. A new dependency, if any, is justified per `native-first` in the track report.

### T-79 — Off-box monitoring, backup health and deploy proof before the pilot
- Status: Partial. In production since 2026-12-31: the probe passed 30 of 30 from outside, dumps run hourly, an encrypted copy leaves the server every hour, and one was restored (T-211).
- Left: a probe that runs by itself outside the server and tells a person, and two more copies of the offline key away from the owner's computer.
- Closes when: a stopped test target raises an alert that reaches the operator, recorded in `BUILD-LOG.md`; the owner confirms both key copies.
- Status before 2026-12-31: Partial — local half merged 2026-12-13 (PR #42, report `docs/tracks/t79-local-ops.md`): probe, backup age health and pruning, private-media restore rehearsal. Production half needs hosting (D-23); its RUNBOOK rows stay unticked
- Direction change 2026-11-15 (documents only): production now needs two DNS zones and two wildcard certificates (ADR-0014, T-102) and a private file store with backup for proof-of-transfer images (ADR-0013 decision 39, T-113). No AutoLaris egress allow-list step exists (D-33).
- Primary requirement: PR-14
- Constraints: DR-1, DR-2, OBS-6, DEL-1, D-19, D-23
- Dependencies: T-74; production half after provisioning is approved
- Done when: `scripts/bukalaris-probe.sh` exists and checks the endpoints of 14 "Off-box HTTP readiness and smoke probe" locally against `pnpm dev` and the Docker image; the backup job reports unhealthy on a stale newest dump and on a failed offsite upload, and prunes by age (Vitest or shell test on a temp directory); the restore rehearsal includes the media volume; the RUNBOOK pre-production rows added on 2026-11-01 each have a recorded command and result once the environment exists. Local parts are recorded with observed results; production parts stay unticked until executed.


## Review follow-ups — 2026-11-04 (D-24)

Planned development contracts, not execution evidence. Accepted parent requirements own technical corrections; Gated/Conditional entries cannot implement new policy before the named owner resolves it. Existing task IDs remain unchanged; T-59b/T-59c remain slices of T-59. Dependencies on partial T-59/T-70/T-74 consume already delivered expand/host/scheduler interfaces, not deferred contract/custom-domain/retention activation; production approvals remain separate.

Common contract for T-80 to T-94: Allowed Paths are scope ceilings, not instructions to create every file; update only matching contract/map sections and evidence. Canonical Contract Owners: the primary requirement and listed numbered specs. Accepted Invariants: tenant isolation, server-derived stock/money, live-provider locks and append-only migrations. Non-Scope: live calls, secrets, production writes, commit/push and unrelated features. Escalation Conditions: required out-of-scope paths, unresolved policy or data loss. Reopen Conditions: named regression failure, code/spec conflict or changed provider evidence. Protected Paths for R3/R4: existing migrations, historical money snapshots, auth/tenant boundaries; no weakening. New migrations require clean/populated isolated upgrade proof. R3/R4 completion requires independent review; auth/money invariants require failing mutation evidence. UI changes require narrow/wide real-browser proof. Record observed commands/results in BUILD-LOG and the task; no anticipated PASS.

### T-80 — Prevent stale product edits from overwriting stock
- Status: Done locally (2026-11-04, branch `task/t80-stock-safe-edit` over `70a97c1`; on `main` as `dd7511e`). Metadata writes exclude stock; creation retains initial stock and the editor links to audited inventory. Explicit stock-writing mutation failed expected 4 / received 5; exact source restored, recovery checks passed (134), then full DB PASS (74 files / 1393 tests). Final lint/typecheck/build and 18 browser checks at 320/1440 px passed. Independent code review findings fixed; independent changed-area visual PASS. Map/spec/traceability checks pass. Initial missing-fixture failures and their recovery are retained in the evidence; no migration, live call, deploy or new policy. Evidence: `docs/tracks/t80-stock-safe-edit.md`, BUILD-LOG. Full application E2E/Docker readiness remains outside this scoped acceptance.
- Primary requirement: PR-2
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-31
- Risk Level: R3
- Allowed Paths: `packages/db/src/seller/commerce/{catalog,orders}.ts`, `apps/web/src/app/(seller)/seller/products/**`, seller `actions.ts`, catalog/orders/tenant DB tests and touched catalog/orders E2E; docs 05/17
- Done when: Reuse audited `adjustStock` or tested compare-and-set for existing stock; keep initial stock on creation. A sale-versus-edit barrier test preserves the decrement; settings saves never reset stale stock. Prove non-negative, audited, authorized adjustment and cross-store denial; run DB/touched E2E and record a named failing mutation then restored pass.
- Visual Contract: Existing variants expose a clear inventory path; creation still accepts initial stock.

### T-81 — Restrict application updates on the tenant-root store row
- Status: Done (2026-11-04, local `task/t81-store-column-grants` over `dd7511e`, on `main` as `283f322`; report: `docs/tracks/t81-store-column-grants.md`). Four-column app UPDATE allowlist; protected own/foreign SQL denials, valid settings and platform lifecycle verified. Full DB 74 files/1400 tests, restored focused 4 files/82 tests, lint/typecheck, fresh Docker and populated migration/parity/idempotence PASS. Deliberate broad-grant mutation failed the named status denial; exact six-file restoration and restored pass verified. Independent R4/closure reviews clear. Technical hardening accepted in D-24/U65, not a demonstrated browser exploit; no production contract/deploy/push.
- Primary requirement: PR-1
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-59
- Risk Level: R4
- Allowed Paths: `packages/db/src/platform/{isolation-registry,platform}.ts`, `packages/db/src/storefront/content.ts`, new migration and generated metadata under `packages/db/drizzle/`, `packages/db/drizzle-pending/t59-contract.sql`, RLS/content/lifecycle tests, `scripts/_registry.sh`; docs 06/12/ADR-0005
- Done when: Inventory every store UPDATE caller and define minimum column grants/guards. Direct SQL as the app role cannot change lifecycle/security columns on its own or another store; valid seller settings and intended platform suspension still work. Prove registry parity, clean/populated migration and `pnpm verify:docker`. Explicitly plan expand/contract compatibility; do not apply T-59's production contract by implication.

### T-82 — Deliver session-bound CSRF protection for surface mutations
- Status: Done locally 2026-11-05 (committed as `cc151b0` on `main`; see Current acceptance). History: WWW prerequisite verified/reviewed/closed before safe application into this worktree. Combined gate b75bfc25b passed clean static/build and requested 320/390/1280 named regressions. Stream-close diagnostic remains OPEN. Test-only response-completion b8ce42677 FAILED: lint/types PASS, 320 timeout 90 s, 390/1280 UNRUN; whole-response waits unproven, not an accepted fix. Independent review 2d686aab P1/BLOCK on completion-wait candidate; bd86ba924 attributed 5 s failure to B addition completion (request failed before teardown, cart UI visible); bd0950ad4 failed added EOF diagnostic only; recipient quantity 1/Notice PASS, matched 200 actions exact ERR_ABORTED before cleanup. Follow-up 24d3e594 closes diagnostic P1, flags extra EOF oracle P2; corrected, minimum 320 px b6507181d PASS exact POST counts/pageerror 0/denial+recovery; same stream-close digest recurred during recipient reload, cause unattributed. Narrow b4bbcb1e3 PASS; existing Log System aggregate classifies captured error product GET. Review 22835841 closes diagnostic P1/P2/no issues with notes; exact cause retained unknown, #24 full proof resumed, no app/log-suppression changes. Original-entry guards/recovery implemented; prior cart checks PASS at 320/1440. The old WWW flag candidate passed 19 cases but was BLOCKED for normalization spillover. The approved localhost alignment now passes lint/types, 26/26 host cases and standalone/dev loopback proof in b6a8a7839, including WWW 320/390/1280 JS off/on. Post-task review 9cf4e59a found no code blocker; documentation P2 corrected and b2213c8d closure CLEAR. Combined named T-82 source/matrix b75bfc25b PASS; stream-close diagnosis OPEN, b8ce42677 completion-wait approach FAILED; review 2d686aab P1/BLOCK, bd86ba924 B-completion diagnostic FAILED; bd0950ad4 diagnostic FAILED with semantic denial/recovery PASS and exact browser abort; follow-up 24d3e594 diagnostic P1 closed/EOF-oracle P2 corrected, minimum b6507181d PASS with recurrent stream warning, b4bbcb1e3 scoped PASS, render GET observation retained; 22835841 closes diagnostic branch only; see sibling `t82-www-routing` STATUS.md. Newly requested 320/390/1280 confirmations, overall verification and final independent acceptance remain pending. Existing D-20/DOM-6 gate before non-local exposure remains closed. See [track report](tracks/t82-session-csrf.md).
- Current acceptance: ACCEPTED LOCALLY 2026-11-05 — final independent review 4d65c038 ACCEPT WITH NOTES (no P0/P1), combined verification b5a1c4326 and P2 follow-ups bf4997347 green; #31 (inherited T-70, baseline b7d3ffedc) fixed by D-25. Committed as `cc151b0` on `main`; not deployed. Earlier history: BLOCK (final review 05ebe330; gaps remained partial). Subsequent targeted passes b9705f13a, b5dfe2d1e, b70459018, b05dd1776 and b7c1f6198 cover review assertion fixes/authPost, MFA lifecycle, duplicate cookies, direct configured checkout and configured landing mutation respectively, not full acceptance. Seller-host redirect #31 is a confirmed P1 UI blocker (ba615e88b): mutation persists, session remains live, correct editor is advertised, but login renders; fresh editor GET succeeds. Source review 5e0f1649 found no safe concrete fix, corrected the unproven Host-filter hypothesis; installed/standalone framework files match. Await owner approval for bounded internal metadata proof; no framework/auth/host compensation authorized. Invalid-capability checkout refusal ba8bfbe61 and nonstandard-caller refusals bb3d917b0 (upload, finance step-up, invitation, console formAction approval, argument-only issue report) now PASS. Metadata proof b68c9673e established #31's mechanism: the post-action redirect render arrives with Host=localhost (surface local, no session) while x-forwarded-host keeps app.localhost; fix needs an owner decision. No T-83 advance, staging, commit, push or deploy.
- Primary requirement: PR-15
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-70
- Risk Level: R4
- Allowed Paths: `apps/web/src/lib/auth*.ts`, `apps/web/src/lib/context.ts`, `apps/web/src/proxy.ts`, affected mutation adapters under `apps/web/src/app/**`, `packages/db/src/platform/host.ts`, auth/host tests and E2E; docs 07/08/12
- Done when: Inventory cookie-authenticated mutation boundaries; reuse pinned framework/Better Auth controls where sufficient, add only missing session-bound validation and retain Origin/Fetch-Metadata checks. HTTP/browser tests reject missing, forged, stale-session and cross-surface tokens without mutations; valid login/recovery/server actions work. Explicitly justify signed-callback exemptions; tokens never enter URLs/logs. Run focused auth tests, lint/typecheck and affected E2E with named mutation evidence.

### T-83 — Share authentication rate limits across application instances
- Status: Done locally 2026-11-05 — T-83 accepted locally (2026-11-05): Better Auth's atomic rateLimit.customStorage now runs on the shared Postgres fixed-window counter (authRateLimitStorage over hit), keys auth:<surface>:<sha256(ip|path)>, client IP from the CLIENT_IP_HEADER-trusted header, Better Auth's numeric rules unchanged, counter failure refuses 429 with a one-window retry (D-26). Evidence: DB 76/76 (b620c9645); HTTP two independent production servers on one DB share one sign-in budget, uniform refusal, failing store → 429 then recovery, accounts/auth-csrf 30/30 at 320+desktop (bfd28462c); mutation proofs — per-process memory storage fails the two-server test (expected 429, received 401) and a fail-open store fails both the DB and HTTP refusal tests, each restored by fingerprint, rebuilt and rerun green (b12d202b1, bc3c52d2f; artifacts t83-shared-limit-mutation/, t83-failopen-mutation/); final gate b5180862b: no leftover mutant, map/lint/types, DB 87/87, clean build, host-mode 35/35, accounts+auth-csrf+t82-callers 34/34 at 320+desktop. Independent review d6365bea ACCEPT WITH NOTES (no P0/P1); notes applied: deploy gate CLIENT_IP_HEADER=cf-connecting-ip and no Traefik trustedIPs in xff mode, D-26 wording (pseudonymous digest), accepted ceilings (fixed-window 2x boundary, per-unique-path rows → T-90, hung-DB waits for timeout), window-aligned DB tests, fail-open mutation. Committed as `e6ffd7c` on `main` and `origin/main`; not deployed.
- Primary requirement: PR-15
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-70
- Risk Level: R4
- Allowed Paths: `apps/web/src/lib/auth.ts`, existing counter/storage owner under `packages/db/src/`, focused auth/rate-limit tests and accounts E2E; docs 07/16
- Done when: Verify the installed Better Auth storage interface and reuse shared DB counters. Two independent auth instances share login/reset budgets across restart with safe surface/IP keys; counter-store failure refuses unsafe auth requests with a recoverable bounded response, not a bypass. Preserve current numeric bounds and non-enumeration. Run HTTP/DB/accounts E2E and a named failing mutation; broader failure-mode changes wait for T-90.

### T-84 — Prove worker and cleanup in the Docker verification gate
- Status: Done locally 2026-11-05 — T-84 accepted locally (2026-11-05): `pnpm verify:docker` now runs the outbox worker and the one-shot cleanup from the built `migrate` image as `bukalaris_platform` on its scratch database and proves: process user `app`, one safe queued job (`approval.expire`, key verify-<id>) done and its fixture request expired, scheduler heartbeat, graceful SIGTERM (exit 0, `stopped` line, no process-level error lines), web image has no packages/db/src, `NODE_ENV=production` baked into the migrate image, and cleanup exit 0 removing exactly the idle fixture cart while keeping the fresh one, buyer-data retention off; bounded waits (30 s SQL polls, `docker stop -t 15`, `timeout 60`). Identity is logged (image ids, HEAD, dirty-tree digest). Evidence: b68113827 first green; review-fixed gate b3fb37e44 — VERIFY_BREAK=worker (effect=no heartbeat=no, 127 poll errors), effect (unregistered kind, effect=no) and cleanup (exit 1, carts 2->2) each fail with their named reason; clean run PASS (identity web=f5974cd2703f migrate=48416cc04261 tree=e6ffd7c dirty=5c7bbb617f13); 0 leftover containers/databases. Independent review f8972630 ACCEPT WITH NOTES; both P1 fixed (identity recorded; migrate stage now ENV NODE_ENV=production — previously a production worker from that stage would silently use local mail and the fake shipping partner) and P2s fixed (fixture through the real approval guard, idle-vs-fresh cart assertion, named cleanup container in the trap, stale docs). Docs corrected: worker/cleanup run from the `migrate` stage (`node src/worker.ts`), not the web image (DEPLOY-COOLIFY, a shared edit outside T-84's listed paths; RUNBOOK). Notes: the scheduler's own minute tick also expires the fixture, so only the queued-job half of the effect is shown failing on its own; job-level failures (e.g. shipping.credentials.reseal shipping_key_unavailable) are info-level and do not fail the gate; the worker does not fail-closed on missing ORDER_LINK_SECRET/INTEGRATION_TOKEN_KEY at start (pre-existing). The E2E `relation "job" does not exist` noise is a harness ordering effect: Playwright starts the worker webServer before globalSetup drops and re-migrates the schema; not a production defect; fix belongs to playwright.config/global-setup (outside T-84 paths), tracked as a follow-up.
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-74
- Risk Level: R3
- Allowed Paths: `scripts/{verify-docker.sh,_lib.sh}`, `apps/web/Dockerfile` only if required for proof, RUNBOOK and docs 15
- Done when: `pnpm verify:docker` starts the built worker on its disposable DB, proves one safe queued effect plus scheduler heartbeat, executes bounded cleanup with retention off and checks intended roles and shutdown. Deliberately failed worker/effect/cleanup fails the gate; use bounded condition waits. No live provider or non-scratch database is touched. Record image/tree identity, commands and observed effects.

### T-85 — Re-establish full verification on the current integrated tree
- Status: Done locally 2026-11-05 — run b89148283 on a clean detached worktree at 141e030 (identity: web 4961fe329cfd, migrate d0b4800bb8df; frozen install; isolated DBs bukalaris_t85_test/_e2e; dev placeholder secrets; no provider credentials, fake adapters; MAIL_MODE local): `pnpm verify` — map ok, lint, typecheck, DB 76 files / 1428 tests passed, build ok, E2E 263 = 261 passed, 2 skipped (pre-existing environment-bound cases: ops DB-unreachable page, HSTS behind a TLS proxy), 0 failed at mobile-320, desktop and host-mode; `pnpm verify:docker` passed incl. worker/cleanup. Earlier runs found and fed T-95 (unmapped WWW route), T-97 (T-82 duplicate-submit regression) and T-98 (limiter test window). The same commit then failed GitHub CI on a CI-secret-dependent fingerprint scrub (T-99). Changed-surface narrow/wide inspection is covered by the E2E viewports; the independent public design review remains open under T-28.
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-28
- Risk Level: R1
- Allowed Paths: `BUILD-LOG.md`, `STATUS.md`, `docs/TASKS.md`, `docs/evidence/ux/**`; application code read-only
- Done when: Record HEAD plus dirty-tree identity/environment/provider substitution; run `pnpm verify` and `pnpm verify:docker` on authorized isolated local databases. Record complete counts, skips and failures; skipped money/auth cases are not green. Inspect changed surfaces at narrow/wide sizes; independent public design review stays open under T-28 until done. Changes during verification invalidate affected evidence; no completion with unresolved failures. Fixes need separately scoped tasks.
- Visual Contract: Real changed-surface renders, keyboard and error states; no inference from a green build.

### T-86 — Finish ADR, specification status and OpenAPI reconciliation
- Status: Partial. ADRs and tasks were compared with the code on 2026-12-31 and carry dated notes.
- Left: the final status of PR-25 (Q-11) and PR-31 (tax); both wait for an adviser. The rest was settled on 2026-12-31 (D-130, D-131).
- Closes when: both have a final status with a line in `docs/DECISIONS.md`; `python3 docs/check-spec.py` and `pnpm map:check` pass.
- Status before 2026-12-31: Planned (Documentation remainder; owner disposition required for unaccepted ADRs)
- Direction change 2026-11-15 (documents only): includes the status lines and supersession links of ADR-0006, ADR-0007, ADR-0008 and ADR-0009 after D-27 to D-29, and the ADR folder move if T-114 is approved.
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-1, T-12
- Notes: closes T-4's documentation remainder; does not wait for T-4 to finish the same work first.
- Risk Level: R0
- Allowed Paths: `docs/02-PRD.md`, numbered docs 03 to 17, `docs/adr/ADR-*.md`, `docs/openapi.yaml`, `docs/README.md`, `docs/DECISIONS.md`
- Done when: Obtain owner disposition for ADR-0001..0003 (Accepted or explicitly superseded, never guessed), note ADR-0007's historical filename, and distinguish document proposals from accepted sections/local code. Complete T-4 order/payment/shipment state and implemented-route OpenAPI parity against actual handlers/tests without inventing HTTP wrappers for server actions. Run spec/traceability/map checks and operation-by-operation review; unresolved decisions keep that slice open.
- Follow-up 2026-12-16 (`task/t86-doc-reconciliation`, documentation only): done without an owner decision: ADR-0007 historical filename noted; ADR-0009 status line now lists the platform-approval gate superseded by D-29; ADR-0008 status line re-checked (affiliate portal routes built, buyer portal and Update Log routes not); built-locally marks with evidence in docs 03, 12 and 14. ADR-0006/0008/0009 supersession links already matched D-27, D-28, D-29. Still open (owner part): disposition of ADR-0001..0003 (Accepted or superseded), API-1/API-2, the Proposed statuses of docs 02, 03, 05, 06, 07, 09, 11, 13, 16 and 17 and the UX statuses; the doc 04 ARCH-5 Planned rows and the T-4 OpenAPI order/payment/shipment parity slice (left to avoid overlap with open PRs). Evidence: BUILD-LOG.md entry of the same date. Later on 2026-12-16: the 57 ARCH-5 Planned rows were checked against `apps/web/src/app`, by internal path and by URL: none names a route that has a file (the one glob match, `admin/affiliates/arrears`, is SA-55), so none changed; doc 17's counts now match `pnpm map:check` (121 route files, 145 current rows, 138 Implemented). The T-4 parity slice stays open.

### T-87 — Assign every remaining portfolio lesson and deferred finding
- Status: Planned. No work was found for this task. Checked against the code on 2026-12-31.
- Left: the lessons in `docs/research/2026-11-portfolio-scan/` have no list that gives each one a task or a refusal.
- Closes when: every lesson id in `SYNTHESIS-P1.md` appears once in such a list with a task number or "not taken" and a reason.
- Status before 2026-12-31: Planned (Research disposition, not blanket implementation approval)
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: None
- Risk Level: R0
- Allowed Paths: `docs/research/2026-11-portfolio-scan/**`, `docs/TASKS.md`, `docs/DECISIONS.md`, affected numbered spec sections
- Done when: Inventory every remaining U-item, source P2/P3 finding and per-task deferred review item with stable source reference, code recheck, requirement and disposition: covered with evidence, existing task, new atomic task, owner/external gate, duplicate or not applicable. Reconcile source totals; new tasks need one accepted primary and runnable acceptance. Verify search-only claims first. Route legal/consent claims through a current-official-source brief and qualified review, never customer promises. Run docs checks; no silently dropped findings or inferred runtime evidence.

### T-88 — Bound unpaid stock reservations and release them exactly once
- Status: Merged (#87), live since 2026-12-31 (2026-12-23, D-84), independently reviewed. The sweep is off without a gateway (D-79) and in live mode until the provider's paid words are verified. Open for the owner: whether an expired order gives back its voucher use.
- Direction change 2026-11-15 (documents only): a digital line with unlimited stock reserves nothing (ADR-0016 decision 19); a `bank_transfer` order expires after the store's payment window (ADR-0013 decision 37, T-113).
- Primary requirement: PR-4
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-49, T-74, T-80
- Risk Level: R4
- Allowed Paths: `packages/db/src/seller/commerce/{checkout,orders}.ts`, `packages/db/src/payments/**`, relevant jobs/worker/schema/new migrations and DB tests; docs 05/11/17
- Done when: After policy acceptance, reuse the existing order/attempt lifecycle before adding a reservation table. Expiry releases eligible unpaid stock once in the terminal-transition transaction. Barrier tests cover pay-versus-expire, replay, late-paid quarantine/refund, unrelated-store/COD exclusion and no double-restock. Run DB/concurrency tests, mutation checks and clean/populated migration proof. No guessed provider timing.
- Evidence: `test/t88-unpaid-expiry.test.ts` (21 tests: payment against expiry in both orders, replay, unknown answers, a replaced key, two paid bills, the other payment methods and the other money mode left alone). Every rule was broken on purpose once and a named test failed. Migration `0043` applied to a populated demo database and to a copy of the dev database (64 orders, row counts unchanged).
- Independent review: two major findings. A key replaced within one environment made "not paid" worthless: fixed. The voucher use is not returned: kept and recorded in D-84. Also fixed after it: the refund limit when two bills were paid, a refund of late money taken out of the collected total, checks that ended without a log line, an import cycle, and a buyer text that asked for a refund already recorded.

### T-89 — Make seller collected-money and order KPIs unambiguous
- Status: Merged (#87), live since 2026-12-31 (2026-12-23, D-82). The definitions in docs/11 follow the recommendation the owner accepted; no independent review.
- Direction change 2026-11-15 (documents only): for a `seller_owned` store, collected money is shown by method from order and payment state and labelled as paid to the seller's own accounts (T-107); sandbox test orders never count (ADR-0013 decision 11).
- Primary requirement: PR-22
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-41, T-37
- Risk Level: R3
- Allowed Paths: `packages/db/src/seller/commerce/dashboard.ts`, seller dashboard/page components and dashboard DB/E2E tests; docs 11/17
- Done when: One documented predicate per metric yields independently reconciled unpaid/paid prepaid, collected/uncollected COD, cancellation/return/refund and WIB-boundary totals. Distinguish gross order value, collected money and available ledger balance; do not silently change historical meaning. Run DB/tenant denial and narrow/wide browser checks.
- Visual Contract: Clearly labelled metrics, basis and period text, correct IDR formatting and honest unavailable states.
- Evidence: `test/t89-order-money.test.ts` compares each figure with separately written SQL on mixed data (WIB midnight, test orders, a second store); 20 mutations each failed a named test. `e2e/dashboard.spec.ts`.

### T-90 — Specify and test rate-limit dependency failure behavior
- Status: Merged (#87), live since 2026-12-31 (2026-12-23, D-81), independently reviewed. Was gated on the failure policy per bucket.
- Direction change 2026-11-15 (documents only): the register additions of D-33 (doc 16) are in scope: each new bucket needs its dependency-down behaviour.
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-30
- Notes: implements T-9's open failure-policy slice; T-9 completion is not a prerequisite for its own follow-up.
- Risk Level: R4
- Allowed Paths: Existing rate-limit owner/callers under `packages/db/src/**`, affected API routes/tests; docs 12/16
- Done when: Inventory auth, callback, checkout, click and public API buckets; injected counter failure proves each approved response and bounded signal. Signature/auth, exact amount, idempotency, stock and live-provider locks never fail open; no retry storm, identifier leak or permanent owner lockout. Run focused DB/HTTP tests and named auth/money mutation checks.
- Evidence: `test/t90-counter-failure.test.ts` takes the application role's privileges on `rate_limit` away and checks every class; seven mutations each failed a named test. Browser: `e2e/host-mode-t83-rate-limit.spec.ts` (API token, callbacks, ad signal), `e2e/t17.spec.ts` (backup codes), `e2e/t110.spec.ts` (affiliate bank details), `e2e/host-mode-two-root.spec.ts` (recovery link).
- Independent review: no blocker. Fixed after it: a recovery link opened while the counter fails was called dead; the second-factor limiters had no failure test; a missing key ring looked like a failing store in the log; sign-in blamed the user for a store failure.

### T-91 — Deliver an operator payment-anomaly queue without state overrides
- Status: Partial; live in production, read only (`/admin/money/anomalies`, D-82). Checked against the code on 2026-12-31.
- Left: a resolved state, a detail page with audited evidence, and subscription invoices in the queue. With the gateway off (D-79) only bank transfers can add rows.
- Closes when: `pnpm --filter @bukalaris/db test t91-payment-anomalies.test.ts` covers the three additions, or the owner closes the task until a gateway is chosen.
- Status before 2026-12-31: Partial: read-only slice merged (#87), not deployed (2026-12-23, D-82): `/admin/money/anomalies` (SA-56). Open: a resolved state, a detail page with audited evidence, subscription invoices.
- Direction change 2026-11-15 (documents only): a second settled attempt on one order raises the anomaly for the seller (ADR-0013 decision 27, T-106); the money is the seller's, so the operator queue shows it without any state override, as already required here.
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-49, T-50, T-62, T-37
- Risk Level: R4
- Allowed Paths: `packages/db/src/{payments,billing,ledger,ops}/**`, scoped Owner money/billing routes/tests; docs 04/11/17
- Done when: Reuse existing money/refund screens if sufficient. Otherwise bounded queue/detail covers second-paid, paid-on-void/terminal and amount mismatch with audited evidence access. Recovery reuses verification/refund services and four-eyes, never direct status edits. Replay/concurrent actions create no duplicate credit/refund; unauthorized access is denied. Run DB/E2E and mutation checks.
- Visual Contract: Evidence, unknown outcome and allowed next step; no retry button for uncertain external effects.
- Evidence: `test/t91-payment-anomalies.test.ts` (refusal without the capability in the service and at the route, each category, the filter, the 100-row limit, no buyer or provider identifier in the result); 11 mutations each failed a named test. `e2e/t107.spec.ts`. No independent review.

### T-92 — Verify parcel dimensions before changing quote and booking inputs
- Status: Done (closed 2026-12-23, no code). The official seller public API 2.4.0 has no parcel dimension anywhere: estimates and orders take a weight, and the only volume field is the vehicle class of a scheduled pickup (T-164). Dimensions are therefore not needed, and nothing was built. Revisit when a published API version adds them.
- Primary requirement: PR-4
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-61
- Risk Level: R3
- Allowed Paths: `packages/db/src/shipping/**`, affected catalog/checkout schema/adapters only after contract approval, related tests; docs 05/09/17
- Done when: First establish whether dimensions are needed; if not, close with verified rationale and no scaffolding. If needed, approve schema/backfill and use one shared quote/booking derivation with immutable snapshots and labelled captured/synthetic fixtures; old orders unchanged. Prove multi-unit/line rounding, quote/booking parity, tenant denial and populated upgrade.

### T-93 — Verify storefront activation gates before self-service onboarding
- Status: Done (closed 2026-12-31): not applicable now, which its Done-when allows. No self-service sign-up exists: only an operator creates a store (`/admin/stores/new`, D-74). Suspension and foreign hosts are refused in `lifecycle.test.ts`, `tenant-isolation.test.ts`, `super-admin.spec.ts` and `host-mode.spec.ts`. Reopen when the owner wants stores to sign up by themselves.
- Status before 2026-12-31: Planned (Conditional: U75 is search-only evidence; product/security approve any new review lifecycle first)
- Direction change 2026-11-15 (documents only): the activation gates are the readiness rules of ADR-0013 decisions 12 to 14 and ADR-0016 decision 21: one ready payment method to open, shipping ready for a physical product, a prepaid method ready for a digital product (T-104, T-111, T-113).
- Primary requirement: PR-1
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-26, T-70
- Risk Level: R3
- Allowed Paths: `packages/db/src/platform/{platform,scoped,host}.ts`, affected public read adapters/tests; docs 06/08/17
- Done when: Inspect actual creation/publishing paths; prove suspension and foreign/unknown-host denial over real routes. If no self-service/review entry exists, record not applicable now and explicit onboarding reopen condition, without speculative tables. If reachable, implement only the accepted server-side activation/cache predicate; feed/media/checkout/direct URLs cannot bypass it. Run lifecycle/host/tenant and browser negative tests.

### T-94 — Define and prove a staged HSTS rollout
- Status: Partial. The code is live in production with HSTS off. Checked against the code on 2026-12-31.
- Left: the ramp in production.
- Closes when: after some days of sign-in the owner approves the host list, `HSTS_MAX_AGE` is raised as in `docs/DEPLOY-COOLIFY.md` "HSTS", and `curl -sI https://bukalaris.com` shows the header.
- Status before 2026-12-31: Partial: local half merged (#87), not deployed (2026-12-23, D-81), independently reviewed. The production ramp stays open until the owner approves the host list and its TLS evidence.
- Direction change 2026-11-15 (documents only): the host inventory covers both registrable domains and verified custom domains; `includeSubDomains` on `bukalaris.id` covers storefronts only (ADR-0014 decision 6).
- Primary requirement: PR-14
- Constraints: D-24; TEN-1, DEL-3; existing live/approval gates stay unchanged
- Dependencies: T-29, T-70
- Risk Level: R3
- Allowed Paths: `apps/web/src/lib/security-headers.ts`, header tests/E2E, DEPLOY-COOLIFY, RUNBOOK and docs 08/12
- Done when: HTTPS-only fixtures/browser tests prove accepted short-to-long policy, explicit includeSubDomains gate, no accidental HTTP/local policy and no preload enrollment. Document that rollback cannot erase cached browser HSTS. Production ramp stays unticked until owner-approved target-host/TLS evidence exists; T-15 owns custom-domain policy.
- Evidence: `test/t94-hsts.test.ts` runs the real proxy (off by default, ramp, `0`, subdomain flag, custom domain, loopback and plain HTTP); five mutations each failed a named test. `e2e/security-headers.spec.ts`. Ramp and rollback: `docs/DEPLOY-COOLIFY.md` "HSTS", `docs/RUNBOOK.md` "Withdrawing HSTS".

### T-75 — PPN activation readiness (deferred)
- Status: Deferred. T-202 (D-108) replaced most of it: the CV is a PKP and fakturs are made by hand in Coretax; a faktur can be recorded as replaced or cancelled. Checked against the code on 2026-12-31.
- Entry criterion: the first refund or correction of a paid PPN invoice, or an accountant's answer to OPEN-T17 or OPEN-T20.
- Status before 2026-12-31: Mostly replaced by T-202 (D-108, 2026-12-25): the company is a PKP and fakturs are made by hand in Coretax. Left here: credit notes and refunds (OPEN-T17) and the accountant's confirmation (OPEN-T20)
- Primary requirement: PR-18
- Constraints: PR-18, PR-31, BILL-7, BILL-9, DATA-10, DATA-15, IAM-15, ADR-0012, DECISIONS D-17. PPN is OFF by default; no 11% or other rate is computed or hard-coded; the rate is always an effective confirmed `vat_output` policy value. Not tax advice.
- Dependencies: T-50, T-65, T-71
- Entry criteria (all required before this task is un-deferred; ADR-0012 section 9, OPEN-T20): the company (PT) legal documents are issued; platform PKP status is confirmed; an accountant is named; an invoice and e-Faktur export is built and verified with the accountant (UNVERIFIED); the `vat_output` rate policy is confirmed by the accountant or an advisor. These criteria gate this task, not the PPN switch itself: the switch needs only `tax.manage`, a confirmation and a reason (T-50, D-17).
- Done when: every slice below is delivered and its Execute bullets pass (`pnpm --filter @bukalaris/db test`, `pnpm --filter @bukalaris/web e2e`), with observed results recorded and no result claimed before it is executed.
  - Slice 1 — Readiness checklist: the Owner console shows the five entry criteria as an informational checklist next to the PPN switch (never a gate), each with the recorded reference and date; recording a criterion needs `tax.manage` and is audited. Tests: the switch still works with an empty checklist, and the checklist changes are audited.
  - Slice 2 — Invoice documents: PPN invoices (DPP, PPN, total shown separately, a tax document number from `tax_document_sequence`) and credit notes for the subscription, plus the export for the accountant, produced from stored invoice snapshots. Document format and e-Faktur compatibility stay UNVERIFIED until the accountant confirms them; nothing is sent to any tax system.
  - Execute Vitest/PostgreSQL through `pnpm --filter @bukalaris/db test` and Playwright through `pnpm --filter @bukalaris/web e2e` in a test environment with fixture policies only: toggle OFF to ON with all criteria, invoice totals equal DPP plus policy PPN under the policy's rounding, no literal rate in source (the T-65 literal-scan test covers this module), the export equals stored snapshots. Record observed results only after execution; no statutory result is claimed.

### T-95 — Map the WWW redirect route to a Log System module
- Status: Done locally 2026-11-05 (found by T-85)
- Primary requirement: PR-14
- Constraints: D-24; existing live/approval gates stay unchanged
- Dependencies: T-82 (added `/api/internal/www-redirect`, HTTP-33)
- Risk Level: R1
- Allowed Paths: `packages/db/src/ops/ops.ts` (`ROUTE_PREFIXES`, `MODULE_MAP`), BUILD-LOG/STATUS/TASKS
- Done when: `packages/db/test/ops.test.ts` "maps each page.tsx/route.ts … to a known module" passes with the WWW route mapped to HTTP-33 (not exempted); the full DB suite passes.
- Evidence: ops.test.ts 7/7 and db typecheck clean on 2026-11-05. The full suite rerun is part of the repeated T-85.

### T-96 — Close the Next.js/zod/vite audit advisories
- Status: Done locally 2026-11-05 (found by GitHub CI run 41968197087)
- Primary requirement: PR-14 (SEC-15)
- Risk Level: R3
- Change: next/eslint-config-next 16.3.8 → 16.4.5, zod 4.6.5 → 4.6.7, pnpm override vite 8.3.5 (dev peer of vitest).
- Evidence: `pnpm audit --prod --audit-level high` exit 0 (1 moderate esbuild via drizzle-kit, unchanged). Full verify on the upgraded tree (run be1f96845): map ok, lint, typecheck, DB 76 files / 1427 tests passed (notify.test.ts included; the earlier T-85 timeouts were load), build ok, E2E 259 passed / 2 skipped (pre-existing ops DB-down and HSTS proxy cases) / 2 failed — `t52.spec.ts` "a duplicate submit yields one order…" at 320 and desktop, a T-82 regression tracked as T-97, not caused by the upgrade; host-mode incl. #31/D-25 421 matrix and all T-82 cases passed on 16.4.5; verify:docker with worker passed (web 10d30b259af6, migrate 21f436ca7c32). Independent review 3ef33d6b ACCEPT WITH NOTES: lockfile consistent, D-25/#31/T-82 framework assumptions unchanged in 16.4.5 source; P1 docs applied (DECISIONS D-1 rows, D-25 re-verification, hardening.md audit-after section); P2 override removal condition recorded. Remaining full-audit highs are dev tooling only (shadcn CLI, eslint-plugin-react-hooks) and do not ship.
- Follow-up 2026-12-16 (`task/better-auth-1.7.30`): better-auth 1.7.7 → 1.7.30 for eight vendor advisories of 2026-11-03 (fixed in 1.7.16) that `pnpm audit` did not report; none applies to this configuration (no cookie cache, secondary storage, change-email, admin, organization, passkey or OAuth). Library diff read against our config and independently reviewed (BUILD-LOG): merge-ready with one should-fix, an e2e that pins the enrolment session rotation and D-21. That test is in the operator enrolment branch of `e2e/accounts.spec.ts`, and four mutations (MA to MD, BUILD-LOG) each made it fail. Two pre-existing findings are recorded as T-128 (the per-user TOTP attempt budget) and T-129 (the client `trustDevice` flag).

### T-97 — Keep the idempotent duplicate checkout submit after T-82
- Status: Done locally 2026-11-05 — `submitCheckout` accepts a duplicate submit of the same rendered form only when Origin/Host pass, the token is the MAC of this exact cart (same surface, origin, store, cart id) and this store already holds the order for this cart under the form's own idempotency key; `placeOrder` then only replays. `captureProgress` and every other cart action stay strict. Evidence: bb084acf1 lint/types, DB checkout 37/37 (new `orderForIdempotentReplay` isolation test), build, t52+auth-csrf+purchase 40/40 at 320+desktop; mutations bc216343e + b29a1201b — M1 no replay (t52 + replay assertion fail), M2 key-blind (rekey refusal fails), M3 token-blind (forged-token refusal fails), each restored by fingerprint, rebuilt, 40/40 positive. Independent review 976a47cb ACCEPT WITH NOTES (no P0/P1); P2s applied (forged-token case + M3). Known limit: a resubmit after the browser has dropped the cart cookie is still refused (correct).
- Primary requirement: PR-1 (checkout), PR-15
- Risk Level: R4 (money + CSRF)
- Dependencies: T-82
- Done when: a double submit of one rendered checkout form shows the same order confirmation (one order, one attribution, one deduction) while every T-82 checkout refusal (forged, foreign/closed cart, cross-store) still refuses; named mutation evidence and independent review.

### T-98 — Keep the fixed-window limiter tests inside one window
- Status: Done locally 2026-11-05 (found by T-85 run bd192aaff)
- Primary requirement: PR-14 (T-30, SEC-16 tests)
- Risk Level: R1 (test-only; no limiter or application change)
- Finding: `packages/db/test/checkout2.test.ts` "order submission is limited per cart … and per phone" failed once in the full T-85 run under host load (the 11th same-phone order resolved). Five isolated runs and two deliberate near-boundary starts did NOT reproduce it, so the root cause is unproven; the test is structurally exposed because it counts up to fixed-window limits (`hit`, database clock: phone 600 s, cart 60 s, IP 600 s) and a run that straddles a boundary restarts the count.
- Change: `freshDbWindow(windowSec, needSec)` waits for a fresh database window when too little of the current one remains, before the per-phone/per-cart and IP-boundary counts; the two affected tests get a 90 s timeout. No assertion relaxed.
- Evidence (t98-proof): three near-boundary starts passed; a mutant raising the per-phone limit by one (10 → 11) failed the named test; restored by fingerprint, `checkout2.test.ts` 12/12. If T-85 fails here again, the cause is something else and is investigated, not retried.

### T-99 — Show keyed search fingerprints verbatim in access evidence
- Status: Done locally 2026-11-05 (found by GitHub CI run 42001611408)
- Primary requirement: PR-14 (T-62/T-63 access evidence, DATA-14)
- Risk Level: R1
- Finding: `consoleAccessEvents` scrubbed every `target_id` that was not a UUID with `scrubText`, whose `[digits]` rule replaces 8+ digit runs. The account-search target id is a 16-hex HMAC fingerprint; whenever it happened to contain 8 consecutive digits the Owner console audit view showed it mangled (`e[digits]a7ba90`). Stored data was never affected. Present since T-63; surfaced on CI only because its secret yields different fingerprints.
- Change: `isOpaqueId` (UUID or lowercase hex 16–64) is shown verbatim; other target ids are still scrubbed.
- Evidence (t99-proof): a new deterministic test that picks a query whose fingerprint has an 8-digit run fails on the unfixed code (`'[digits]af7a394'` vs `'748121035af7a394'`) and passes on the fix; t63-accounts, ops, t62-console 57/57.

### T-100 — Make GitHub CI able to finish and diagnose its two mobile-320 failures
- Status: Done (2026-11-16): pull request #1 merged to `main` as `2b4d0a4`; CI run 43740385003 on `main` green on its second attempt (`verify` and `image`). Found by CI run 42009751259 on `daef65b`, 2026-11-05
- Primary requirement: PR-14
- Risk Level: R2
- Allowed Paths: `.github/workflows/ci.yml`; test or application files only for an evidenced root cause of the two failures
- Finding: the `verify` job has `timeout-minutes: 30`, but DB tests + build + 263 E2E need more than that on the GitHub runner (E2E alone ~27 min locally), so CI is cancelled before finishing and can never be green. In that run `content.spec.ts:44` and `feeds.spec.ts:48` failed at mobile-320 only (pass at desktop in the same run; pass at 320 and desktop locally in T-85); no error text or trace was produced because the job was cancelled.
- Done when: (1) the `verify` job timeout fits the measured suite with margin (e.g. 60 min) and Playwright traces/report upload also on failure; (2) a CI run shows the real error of the two 320 failures; (3) their root cause is fixed and proven (no retry/flaky label without evidence); (4) a green CI run on `main` incl. the `image` (`verify:docker`) job is recorded with its run id.
- Outcome 2026-11-15 (local only, nothing committed or pushed):
  - (1) Done in the branch: `verify` timeout 30 → 60 minutes (measured on the runner in run 42020996371: about 40 minutes for the whole job); traces upload on `failure() || cancelled()`.
  - (2) Done without a new run: CI run 41992056535 (`7c76402`) finished its E2E and printed the errors. `content.spec.ts:44` step `36-storefront-page`: horizontal overflow 1 px. `feeds.spec.ts:48` step `97-marketing-feeds`: horizontal overflow 4 px. Both at mobile-320 only.
  - (3) Root cause: the app uses the system font stack, and the runner's sans-serif is wider than the local one. Reproduced locally with the same numbers (1 px and 4 px) by forcing `"DejaVu Sans"` in a temporary helper override. Culprits: an unbreakable word in seller-written page text (`.prose-lite`), and the marketing card header (`Meta (Facebook/Instagram)` next to a non-shrinking badge in a non-wrapping row). Fix: `overflow-wrap: anywhere` on `.prose-lite` (`apps/web/src/app/globals.css`) and `flex-wrap` on that header row (`seller/marketing/page.tsx`). Proof: both tests fail before and pass after with the forced font, at mobile-320 and desktop. The temporary override was removed.
  - Deviation (third failure, outside the two named ones): `catalog.spec.ts:6` fails now and then with a console error `429 (Too Many Requests)` (desktop in run 41992056535, mobile-320 in the local full run). Cause: the test recorded console errors before signing in, and the login helper waits out a sign-in 429 on purpose. Fix: sign in first, then attach the listeners. Proof: with three extra sign-ins forced before the test, the old order fails with that message and the new order passes.
  - Local verification in the worktree with the CI variables and no `.env`: lint and typecheck pass; DB tests 1429/1429; build; E2E 260 passed, 2 skipped, 1 failed (the `catalog.spec.ts:6` case above, fixed afterwards and re-run alone). The full suite was not re-run after that last fix.
  - (4) Done 2026-11-16: pull request #1 (`457662f`) green in CI run 43709386002 (`verify` and `image`), merged by rebase as `2b4d0a4`. CI run 43740385003 on `main`: first attempt failed one test outside this task (`auth-csrf.spec.ts:123`, desktop, 90 s timeout: a no-JS "Tambah ke keranjang" click never navigated; 260 passed), re-run of the failed job green with `verify` and `image`. That test passed in 8 local repetitions (88/88) and is tracked as T-123; T-100 does not claim it fixed.

## Direction change 2026-11-14 — seller-owned provider accounts, two domains, seller-run affiliate, digital products (D-27 to D-30)

Source: [ADR-0013](adr/ADR-0013-seller-owned-shipping-and-payment-accounts.md), [ADR-0014](adr/ADR-0014-two-registrable-domains-and-custom-domain-target.md), [ADR-0015](adr/ADR-0015-seller-run-store-affiliate-programme.md), [ADR-0016](adr/ADR-0016-digital-products.md). All blocks below are Planned specifications, not implementation evidence. Suggested order: T-101 → T-114 (owner, 2026-11-14: documents and folder structure are tidied before any development) → T-100 (CI) → T-102 → T-103 → T-104 → T-105 and T-106 → T-115 → T-107 → T-113 → T-116 → T-111 → T-112 → T-117 → T-108 → T-109 → T-110. Deferred, outside the order: T-118 to T-121. Existing rules apply to every task: local only, fake adapters by default, no live provider call or secret access without owner approval, mutation check for each money and authorisation invariant, independent review for R3 and R4, evidence in `BUILD-LOG.md` and a track report.
- Follow-up 2026-12-16 (`task/ci-timeout-80`): the `verify` job timeout goes from 60 to 80 minutes. Green runs on 2026-12-16 took 44 to 58 minutes (#65 50m49s, #67 44m28s, #68 57m59s, #69 56m3s, #70 57m41s, #72 58m5s) as the E2E suite grew. One run (#71) was cancelled at 60 minutes, during a cascade of failures caused by a real regression. Sharding the E2E job is the upgrade path if runs keep growing.

### T-101 — Align the specification pack with D-27 to D-31
- Status: Done (2026-12-01, documents only). Initial direction-change pass committed 2026-11-15 (`a7e5601`); final post-implementation alignment pass completed after T-102..T-117 and T-126 merged on `main` (24 active files updated: `AGENTS.md`, `docs/README.md`, `docs/CONTEXT-RECORD.md`, `docs/context.json`, `docs/DEMO.md`, `docs/RUNBOOK.md`, `docs/DEPLOY-COOLIFY.md`, `docs/02-PRD.md`..`docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, `docs/openapi.yaml`; no app code, schema, spec ID or historical archive touched). All superseded sections explicitly labelled as legacy `platform_held` / Partner / ADR-0009; `docs/05-DATA-MODEL.md` indexes migrations `0018`..`0029`; `docs/04-SYSTEM-ARCHITECTURE.md` and `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md` cover `SC-30`/`SC-32`/`SC-33`/`SC-34`/`SA-55`/`AF-01`/`AF-03`/`AF-06`/`AF-09`/`AF-11` and retire `SA-13`/`AF-04`/`AF-05`; D-32 C-G1 (no per-product digital takedown), D-32 C-A5 (`T-121`), D-32 item 9 (`PRIVATE_MEDIA_DIR`, `HTTP-34`/`HTTP-35`, `JOB-02`), D-33 item 1 (AutoLaris IP allow-list note) and D-39 (`RL-AFF-STEPUP` TOTP) aligned consistently. Independent read-only review (`PASS WITH FIXES` → 5 majors, 6 minors, 2 nits fixed → confirmation `PASS`). Checks: `python3 docs/check-spec.py` PASS (50 paths, 63 operations), `pnpm map:check` PASS (19/19 tests; 118 route files, 140 rows / 133 Implemented), 0 broken relative Markdown links across 26 active docs, 0 stray superseded-term hits, `privacy.test.ts` + `t47-shipment-privacy.test.ts` + `capabilities.test.ts` doc-sync assertions passing.
- Primary requirement: PR-10
- Constraints: ADR-0013, ADR-0014, ADR-0015, ADR-0016; documents only, no code; do not change the acceptance status of ADR-0001..0003 or of any `PR-*` beyond what D-27..D-29 decide (that stays T-86)
- Dependencies: none
- Risk Level: R1
- Allowed Paths: `docs/02-PRD.md`, `docs/03-TECHNICAL-DESIGN.md`, `docs/04-SYSTEM-ARCHITECTURE.md`, `docs/05-DATA-MODEL.md`, `docs/07-IAM-RBAC-ABAC.md`, `docs/08-DOMAIN-ROUTING.md`, `docs/11-BILLING-PAYMENTS.md`, `docs/12-SECURITY-ARCHITECTURE.md`, `docs/13-COMPLIANCE-PRIVACY.md`, `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, `docs/openapi.yaml`, `docs/DEPLOY-COOLIFY.md`, `docs/RUNBOOK.md`, `docs/README.md`, `docs/CONTEXT-RECORD.md`, `docs/TASKS.md`, `STATUS.md`
- Done when: (1) PR-5, PR-23 and PR-27 describe seller-owned Mengantar and AutoLaris accounts, the filter table and the fee bearers; PR-32 describes digital products (ADR-0016); PR-18 states subscription as the only platform revenue; PR-28 and PR-29 describe the seller-run programme and the deferred storefront; PR-3 and PR-13 use `<store-slug>.bukalaris.id` and `cname.bukalaris.id`. (2) BILL-1 to BILL-6 and BILL-8 and the "Provider ownership decision" section mark what applies only to platform-held money. (3) DATA-7, DATA-9 and DATA-11 list the new and unused tables named in T-104, T-107, T-108, T-109, T-111 and T-112. (4) The 08 platform domain map, DOM-1, DOM-5 and DOM-6 carry both roots and store-host checkout. (5) UX-17 and the seller shipping, payment and affiliate screen contracts match the ADRs, including the "paid by the seller" statement. (6) Q-1, Q-2, Q-12, Q-17 and OPEN-F3/F6..F9 are re-stated as not gating a `seller_owned` store; the former OPEN-P, OPEN-D, OPEN-A and OPEN-G items are listed as decided by D-31. (7) `STATUS.md` names this direction and the task order. (8) `python3 docs/check-spec.py` and `pnpm map:check` pass, and a search for `<store-slug>.bukalaris.com`, `Bukalaris Kirim` and "never paste" finds only superseded or historical text.

### T-102 — Two root domains in host dispatch
- Status: Done (2026-11-16; merged to `main` as `8984446` through pull request #3, CI green; independent review accepted after fixes; track report [`docs/tracks/t102-two-roots.md`](tracks/t102-two-roots.md)). Local only: no DNS, no deploy
- Primary requirement: PR-3
- Constraints: ADR-0014 decisions 1 to 3 and 6; DOM-1, DOM-5, DOM-6, D-25; TEN-2; no DNS, no deploy
- Dependencies: T-101
- Risk Level: R3
- Allowed Paths: `packages/db/src/platform/host.ts`, `apps/web/src/proxy.ts`, `apps/web/src/lib/{auth,auth-csrf,security-headers}.ts`, `apps/web/src/app/(platform)/api/internal/www-redirect/**`, `packages/db/src/ops/console.ts`, `.env.example`, `packages/db/test/host.test.ts`, `apps/web/e2e/host-mode*.spec.ts`, `docs/08-DOMAIN-ROUTING.md`, `docs/DEPLOY-COOLIFY.md`
- Done when: `PLATFORM_ROOT_DOMAIN` and `STORE_ROOT_DOMAIN` are read separately, with one root still valid for local development. A platform label on the store root and a store slug on the platform root both fail closed; `cname.<store root>` is never a store; the store-root apex and `www` redirect to the platform apex for GET/HEAD. The CSRF audience and per-surface cookies are derived from the correct root. Tests: a two-root table in `host.test.ts`; host-mode E2E with two different roots at 320 px and desktop; the existing one-root suite still passes. Mutation checks: accept a platform label on the store root, and resolve `cname` as a slug; a named test fails for each.
- Outcome 2026-11-16:
  - `hostRootsFromEnv` reads `PLATFORM_ROOT_DOMAIN` and `STORE_ROOT_DOMAIN` separately (unset platform root = store root; one root keeps the T-70 behaviour). `resolveHostSurface`/`dispatchHostPath` take one root or both; new surface `store_apex`. Proxy, auth surface, cart CSRF audience and the internal apex-redirect route use the two roots.
  - Unit: `packages/db/test/host.test.ts` "T-102 two root domains" (8 tests). Mutations, each a named failing test: platform label on the store root accepted → "a platform or reserved label on the store root fails closed"; `cname` resolved as a slug → "cname on the store root is never a store"; prototype-key lookup (review finding) → "Object prototype member names are never a surface label on either root, one root or two".
  - E2E: `apps/web/e2e/host-mode-two-root.spec.ts` (own server on `E2E_PORT + 4`, roots `platform.localhost` and `store.localhost`): fail-closed table, store-root apex and `www` redirects by method, forged internal redirect header, seller sign-in on the platform root and add to cart on the store root at 320 px and 1280 px. Browser mutations: cart CSRF audience on the platform root and auth surface on the store root each fail both browser cases; control 4/4.
  - `pnpm verify` (CI variables, no `.env`): system map ok, lint, typecheck, DB 1437/1437, build, E2E 265 passed / 2 skipped.
  - Independent review: no blocker; 1 near-major (prototype-key lookup gave 500 instead of 404) and 2 minor fixed, evidence recorded, 3 nits handled or documented (track report).
  - Deviation: the two-root server is started by the spec (playwright config not in Allowed Paths); `console.ts` unchanged.

### T-103 — Checkout on the store host and link origins by link type
- Status: Done (2026-11-16; merged to `main` as `b354506` through pull request #7, CI green: `verify` 32 min and `image`; independent review findings fixed and proven by mutation; track report [`docs/tracks/t103-store-host-checkout.md`](tracks/t103-store-host-checkout.md)). Local only. Open and owned elsewhere: referral clicks on the apex `/r` are not attributable (T-108); custom-domain primary host (T-15)
- Primary requirement: PR-4
- Constraints: ADR-0014 decisions 5 and 7; DOM-4, DOM-6; PR-16 hosted hand-off unchanged; PR-20 first-party click ids; the store host serves the referral click route for its own store (C-D1) under RL-CLICK (doc 16, D-33)
- Dependencies: T-102
- Risk Level: R3
- Allowed Paths: `apps/web/src/app/(storefront)/**`, `apps/web/src/app/(checkout)/**`, `apps/web/src/lib/storefront.ts`, `packages/db/src/platform/host.ts`, `packages/db/src/storefront/feeds.ts`, `packages/db/src/ops/jobs/**` (link builders only), `packages/db/src/seller/commerce/abandoned.ts`, related tests and E2E specs
- Finding (2026-11-14): `dispatchHostPath` answers `404` on a store host for `/checkout`, `/o` and `/feeds` (`packages/db/src/platform/host.ts`, `case "store"`), and no cart hand-off to `checkout.<root>` exists, so host mode has no working buyer path to pay today.
- Done when: cart, checkout, confirmation and the signed order-status page complete on `<slug>.<store root>` with the platform root set to a different domain, without any cart cookie on another host; the store host serves only its own store on those paths and still refuses seller, operator, auth and Storefront API paths. One link-origin function serves feeds, order-status links, abandoned-checkout recovery links and e-mails; none reads the request host. `checkout.<platform root>` still serves the one-use hand-off of PR-16 and refuses a cart that was not handed off. Tests: E2E order on two roots at 320 px and desktop; link-origin unit table (with and without a primary custom domain, resolver stubbed); the T-82 CSRF cases pass on the store host. Mutation check: build a feed URL from the request host; a named test fails.
- Outcome 2026-11-16 (local only, nothing committed or pushed):
  - Store host (`dispatchHostPath` `case "store"`): passes `/checkout`, `/checkout/confirmation`, `/checkout/r/<token>`, `/checkout/h/invalid`, `/o/<token>` and `GET /r/<token>` with its `storeSlug`; `/checkout/h/<code>` (PR-16 hand-off), `/feeds`, seller, operator, auth and Storefront API paths stay 404. Own-store gate in one place, `apps/web/src/lib/storefront.ts` (`hostStoreScope`, `servesStore`, `checkoutCart`): another store's `?store=`, order link, confirmation, recovery link or referral link is refused, never served; the referral capture on a store host is rolled back for a foreign link (no click, no counter, no cookie). The checkout host reads only a cart with a consumed hand-off of a live channel and redeems no recovery link.
  - One link-origin function `storeLinks` (`packages/db/src/platform/host.ts`; primary custom domain via resolver parameter → `<slug>.<store root>` → path mode on plain `localhost`), no request host: `storeBaseUrl` (feed items, referral redirect, product preview), buyer order-status links in e-mails (`renderMail`), recovery links (`openWhatsAppRecovery`, which no longer takes an origin). Feed downloads stay on `APP_ORIGIN`.
  - Done-when: two-root order on `toko-a.store.localhost` with platform root `platform.localhost`, at 320 px and 1280 px, cart → checkout → confirmation → signed order-status page, every Bukalaris cookie host-only on the store host → `host-mode-two-root.spec.ts` "T-103 a buyer completes cart, checkout, confirmation and the signed order-status page on the store host" (also: the same link, confirmation and `?store=toko-a` refused on `toko-b`). Store host refuses seller, operator, auth, Storefront API, hand-off and feed paths → "T-103 the store host still refuses …" and `host.test.ts` "T-103 checkout on the store host". Hand-off kept and non-handed-off cart refused on `checkout.<platform root>` → "T-103 the checkout host serves the one-use hand-off of PR-16 and refuses a cart that was not handed off". Link-origin unit table with and without a primary custom domain (resolver stubbed) → `host.test.ts` "T-103 link-origin unit table (storeLinks)" (8 tests), `feeds.test.ts` and `notify.test.ts` "T-103: …". T-82 CSRF cases on the store host → `host-mode.spec.ts` "T82/T-103 store-host checkout binds the cart form to the exact configured Host and creates exactly one order" (other port, sibling store, forged token refused with no order; exact-Host control creates one). C-D1 → "T-103 C-D1 the store host serves the referral click route for its own store only".
  - Mutations (each applied alone, then reverted and re-run green): feed links built from the fetch host (`APP_ORIGIN`) → `feeds.test.ts` "T-103: feed links come from the store's link origin, never from the Seller Admin host the feed is fetched on" failed (3 failed / 8 passed); order-status page without the own-store gate → the two-root order test failed at "another store's order link on a store host" at 320 px and 1280 px (2 failed / 7 passed).
  - `pnpm verify` (CI variables, no `.env`, `E2E_PORT=3500` because 3400 is held by an unrelated dev server): system map ok, lint, typecheck, DB 1456/1456 (76 files), build, E2E 270 passed / 2 skipped. Evidence screenshots `docs/evidence/m1/host-mode-t103-two-root-{320,1280}-{checkout,confirmation,order-status}.png`.
  - Deviations: `(public-services)/o/[token]/{page,actions}.ts` and `(public-services)/r/[token]/route.ts` (the gate must sit in those handlers); `(seller)/seller/customers/carts/actions.ts` (stops passing `CHECKOUT_ORIGIN`); `getOrderForLink` returns the public `storeSlug`; `t52-policy.test.ts` HTTP-27 case updated for C-D1; ARCH-5 rows HTTP-27 and HTTP-32 in `docs/04-SYSTEM-ARCHITECTURE.md`; `proxy.ts` unchanged.
  - Independent review (separate agent, 2026-11-16): no blocker. (1) Major, fixed: a suspended store lost its `/o` page and refund form on its own host; `servesStore` now compares the proxy-set slug without requiring an active store (`checkoutCart`, recovery and `/r` keep the active-store rule). (2) Minor, fixed: tests added for a valid foreign recovery token on a store host and on the checkout host, and for a foreign-host refund POST. (3) Minor, fixed: `checkoutCart` drops a cart id whose cart row belongs to another store. (4) Minor, not changed by instruction: the apex `/r` still records clicks that can never be attributed (the cookie lands on the platform apex, checkout runs on the store host); gap owned by T-108. (5) `docs/DEPLOY-COOLIFY.md` worker paragraph corrected. (6) Nits recorded in the track report (mail loopback guard ignores `STORE_ROOT_DOMAIN`; `primaryDomain` resolver errors and values are T-15's); `noindex` metadata added to the `/o` and checkout layouts.
  - Review tests (`host-mode-two-root.spec.ts`): "T-103 review 1 and 2b: a suspended store keeps its order-status page and refund form on its own host; another store's host refuses the page and the refund post", "T-103 review 2a: a valid recovery link of another store is refused on a store host and on the checkout host, with no cart cookie", "T-103 review 3: another store's cart id in this store's cart cookie is never checked out through this host". Mutations, each alone on a rebuilt server, then reverted: m1 active store required again → review 1 test failed (own host 404); m2 refund action without the gate → failed at "refund post on another store's host stores nothing"; m3 recovery route without the store comparison → review 2a failed at the store-A case; m4 no cart-store check → review 3 failed at "no confirmation".
  - After the review fixes: `pnpm verify` exited 0 (all six steps green) on 2026-11-16; its per-step counts were not captured because a parallel stream's log overwrote the shared log file. Targeted runs after the fixes: `host-mode-two-root.spec.ts` 12/12 (incl. the 3 review tests). One earlier attempt failed only on a 10 s hook timeout in `rls.test.ts` under machine load (no DB code changed by the fixes) and was rerun.
  - Open: the full E2E run loads real Meta/TikTok pixel scripts once earlier specs enable seller pixels (pre-existing PR-20 behaviour, noted in the track report).

### T-104 — Seller provider accounts: sealed keys, environment, connection check
- Status: Done (2026-11-16; merged to `main` as `61ee430` through pull request #6, CI green; independent review (no blocker) and confirmation review done, findings fixed; track report `docs/tracks/t104-provider-accounts.md`). Fake connection check only: no provider call, no real key
- Primary requirement: PR-27
- Constraints: ADR-0013 sections 1 to 3; ADR-0005 (RLS, isolation registry); IAM step-up; SEC-3; no key in any response, log, audit row or export; no free-form provider URL; RL-PROVIDER-CHECK (doc 16, D-33)
- Dependencies: T-101
- Risk Level: R4
- Allowed Paths: `packages/db/src/shipping/{schema-accounts,accounts,credentials}.ts`, `packages/db/src/payments/**` (new `store_payment_account`), `packages/db/src/platform/isolation-registry.ts`, `packages/db/drizzle/**` (new migration), `packages/db/drizzle-pending/t59-contract.sql` (regenerated GRANT block), `apps/web/src/app/(seller)/seller/{shipping,settings}/**`, a new `apps/web/src/app/(seller)/seller/payments/**`, `packages/db/src/ops/console-routes.ts` and ARCH-5 rows for new pages, `.env.example`, tests and E2E specs
- Done when: `store_shipping_account.kind` accepts `seller_owned` and `store_payment_account` exists, both store-scoped under FORCE RLS with registry entries; each carries `environment` (`sandbox` | `production`), sealed key, `key_id`, fingerprint, last check time and result. Keys are sealed with the `shipping_credentials` keyring and a new `payment_credentials` keyring. Seller screens: connect, replace (empty field keeps the key), remove (explicit action), check now; the screen shows only state, masked hint and last check. A change needs `integrations.manage` plus fresh step-up, writes an audit row and notifies store owners. The provider origin comes only from the environment value and server configuration. Readiness functions for shipping and for QRIS/VA follow ADR-0013 decisions 12 to 14. Connection checks run against fake adapters locally. Tests: canary-key literal scan over responses, RSC payloads, logs and audit rows; cross-store read/use/replace refused under the application role; failed check keeps the previous key; no-step-up refused. Migration proven on a populated copy of the dev database. Mutation checks: return the opened key in a DTO, skip the step-up, and allow store B to open store A's key; a named test fails for each.
- Outcome (2026-11-16):
  - Built: migration `0018_t104_provider_accounts.sql` (`store_payment_account`; `store_shipping_account` kind `seller_owned` with `environment`, `key_fingerprint`, `key_hint`, `pickup_registered_at`, `step_up_ref`; FORCE RLS; app grants without any sealed-column SELECT; guard `provider_account_guard`; definer `provider_key_envelope`); keyrings `shipping_credentials` and new `payment_credentials` (`KEYRING_PAYMENT_CREDENTIALS`) in `shipping/credentials.ts`; services in `payments/provider-accounts.ts` (save/replace/environment move with an empty field keeping the key, remove, check now, AutoLaris readiness inputs, `shippingReadiness`/`paymentReadiness`/`storeReadiness`, `providerOrigin`, fake connection check over the existing fake adapters); Seller Admin SC-32 `/seller/payments` ("Akun penyedia"), linked from SC-22; registry entries and the regenerated T-59 GRANT block (+1 line); ARCH-5 row SC-32; `.env.example`.
  - Checks (after the independent review fixes): `pnpm map:check` ok (104 routes, 126 rows); `pnpm lint`, `pnpm typecheck` clean; `pnpm test` 77 files / 1443 tests passed; `pnpm build` ok; E2E `t104`, `shipping`, `content`, `ui`, `t48` at `mobile-320` and `desktop`: 29 passed, 1 failed (`[desktop] content.spec.ts` settings save, 1.4 min under load, no T-104 file on the path), re-run of `content` + `t104` at both projects 10 passed (full `pnpm e2e` not run). Named tests in `packages/db/test/t104-provider-accounts.test.ts` (14) and `apps/web/e2e/t104.spec.ts` (canary literal scan over every response body incl. RSC, audit, mail, system_log and job rows).
  - Migration proof: populated copy of the dev database (6 stores, 64 orders) migrated to 0017, then 0018: counts unchanged, every constraint validated, RLS forced, services connected two keys as `bukalaris_app`; copy dropped.
  - Independent review (2026-11-16, no blocker): (major) the fake check no longer answers in production unless `PROVIDER_CHECK_FAKE=1` (e2e only) nor for a configured origin → `provider_unavailable`, nothing stored; (minor) key fingerprint is an HMAC keyed per purpose (re-seal rewrites it; Partner rows have none); environment move refuses with `conflict` when the row changed after the key was opened; app INSERT narrowed to the columns of an empty row (0018 edited in place, re-proven on a populated copy); the guard's action and provider binding has its own test; nits done (`new-password`, capped fake call log, narrowed privacy exemption). Recorded: payment keyring rotation (no re-seal job, platform SELECT only) → T-106; app role can set `last_result`/`last_checked_at`/`pickup_registered_at` without step-up → T-105; Owner console `KIND_LABEL` for `seller_owned` not added (outside the Allowed Paths).
  - Mutations (re-run on the reviewed code; all restored, hash-verified, 14/14 green): (4) fake check re-opened in production → "the fake check never answers in production …" failed; (5a/5b) guard without the action or provider comparison → "the database binds the proof to the action and the provider …" failed; (6) no in-transaction conflict check → "an environment move with an empty key field never re-seals the old key …" failed; and (1) opened key returned in the save DTO → "connect seals each key …" and "canary-key literal scan …" failed; (2) step-up skipped in the service and the guard → "no step-up, a used or foreign proof … refused; the database refuses a key change without a consumed proof" failed; (3) `provider_key_envelope` without the `app_store_id()` comparison → "store B cannot read, use or replace store A's key under the application role" failed. Restored (hash-verified).
  - Deviations: one-line changes outside the Allowed Paths in `ledger/stepup.ts` (proof action), `index.ts` (exports), seller `layout.tsx` (nav), `demo/seed-demo.ts` (demo delete loop), test configs (payment ring), narrow exemptions in `privacy.test.ts` (two columns) and `t48-copy-guard.test.ts` (brand names only under `seller/payments`), and set comparison of column grants in `test/isolation-catalog.ts`. Open: order account snapshot and test-order marker (C-P10) left for T-105/T-106; readiness not yet consumed (T-93, T-105, T-106); dedicated-account check T-115; doc 17 screen contract and DEPLOY-COOLIFY env rows not edited (outside the Allowed Paths).

### T-105 — Mengantar on the seller's key: quotes, filters and booking
- Status: Done (2026-11-16; merged to `main` as `ecfa2c3` through pull request #9, CI green; independent review (no blocker; 2 major, 8 minor, 2 nits fixed) and confirmation review (6 follow-ups fixed) done; track report `docs/tracks/t105-mengantar-seller-key.md`). Local only: fake adapter or stubbed fetch; the opt-in sandbox run needs owner approval
- Primary requirement: PR-5
- Constraints: ADR-0013 sections 4, 5 and 7; T-34, T-39, T-61 behaviour kept where the ADR does not change it; official Mengantar documentation is the contract (skill `mengantar-api`), the reference system is not; sandbox origin UNVERIFIED until read from the official documentation (D-31: read from the official documentation in this task); the per-provider production switch of ADR-0013 decision 34 for Mengantar is built here (C-P4): an audited Owner console setting, off by default, switchable only after the recorded sandbox pass
- Dependencies: T-104
- Risk Level: R4
- Allowed Paths: `packages/db/src/shipping/**`, `packages/db/src/seller/commerce/checkout.ts` (quote and method checks only), `apps/web/src/app/(seller)/seller/{shipping,orders}/**`, `apps/web/src/app/(storefront)/**` and `(checkout)/**` (method list only), new migration for courier rules and COD province settings, isolation registry, tests and E2E specs
- Done when: quotes, pickup-address registration, booking and tracking for a `seller_owned` store use that store's sealed key through one client that strips the key from every error. Seller settings exist for courier on/off, courier COD on/off, COD-blocked provinces, COD on/off and `cod_fee_bearer`. One eligibility function produces the buyer's method list and is called again at order submit; a courier without a rule row is closed; an unresolved province refuses COD. The buyer is charged the public rate; submit re-quotes and refuses a stale price; checkout quotes never request the provider COD fee. Booking is a seller action, one at a time per store; an unknown outcome blocks rebooking until released or linked; a provider COD refusal for the seller turns that courier's COD off and tells the seller. Tests: the full filter table of ADR-0013 section 4 through the shared function, including a direct submit of a hidden courier and of COD to a blocked province; parallel booking produces one shipment; unknown-outcome block and both recovery paths; key never present in a thrown error. An opt-in sandbox E2E is specified but runs only with owner approval and a `secrets-env` test key. Mutation checks: treat a missing rule row as enabled, skip the submit-time COD check, and retry after an unknown outcome; a named test fails for each.
- Outcome (2026-11-16):
  - Built: migration `0019_t105_mengantar_seller_key.sql` (`store_courier_rule`, `store_shipping_setting` under FORCE RLS; `shipping_area` per environment and `provider_live_setting`; `store_shipping_account.pickup_address_id`; shipment status `unknown`, `pickup_type`, `shipment_provider_order_uq`; `order.test_order` with `order_test_marker_guard`; `provider_account_guard` replaced in place to narrow the T-104 readiness gap; shared four-eyes action `providers.production_on`); the one seller client `shipping/seller.ts` (key stripped from every error, Partner gate not applied to a seller key, fake / live / refused by environment, origin and the production switch; live key check without a pickup area); `shipping/rules.ts` (one eligibility function `sellerMethods` for the method list and again at submit through `chosenShippingFee`; courier rules with refusal kept unless shown, COD switch, fee bearer, COD-blocked provinces; per-environment province cache; buyer-driven provider-call limits per IP with per-store cost ceilings, a separate bucket for the seller's pickup search); booking on the seller key with pickup type, per-store lease, idempotency key, `unknown` outcome with seller release and link (own account only; a link is read on the store's key first and ships only on the provider's resi), COD refusal switching the courier's COD off and mailing the owners; Owner console SA-07 production switch (ON four-eyes `providers.production_on` bound to the recorded sandbox pass, OFF immediate, audited); SC-22, SC-13, SF-07. Registry and T-59 GRANT block (+4 lines).
  - Named tests (`packages/db/test/t105-mengantar-seller-key.test.ts`, 16), among them: "the full filter table of section 4 through the one eligibility function"; "a courier without a rule row is closed: not offered, and refused on a direct submit"; "COD is checked again at submit: …"; "the buyer is charged the public rate with no margin; checkout quotes never request the provider COD fee; submit re-quotes and refuses a stale price"; "booking runs on the store's own key one at a time per store; parallel requests of one order produce one shipment; …"; "an unknown outcome blocks every further booking until a person releases it or links the shipment the provider accepted"; "an order on a platform account keeps the T-39 rule …"; "the key is never present in a thrown error of the seller client …"; "production calls on a seller's key need the Owner console switch …"; "a new seller checks and saves the key before any pickup area …"; "the booking worker calls the provider with the order's own store key in the path …". E2E `apps/web/e2e/t105.spec.ts` (2 tests × mobile-320 and desktop); opt-in `apps/web/e2e/t105-sandbox.spec.ts` written and skipped (never run).
  - Mutations (20, each a named failing test, all restored with hashes verified, 16/16 green after): missing rule row treated as enabled; submit-time COD check skipped; retry after an unknown outcome; plus the review fixes M4 to M13 and the confirmation follow-ups M14 to M20 (track report table).
  - Migration proof: populated copy of the dev database (6 stores, 64 orders) migrated to 0018 then 0019, twice (before and after the review edited 0019): counts unchanged, 731 constraints validated, RLS forced, guards, unique index and four-eyes seed present; services as `bukalaris_app` on the copy; copy dropped.
  - Provider facts: sandbox origin `https://sandbox.mengantar.com` from the companion documentation, UNVERIFIED until the opt-in run, configured nowhere; `price` as the public rate, the `POST /address` answer id, the `GET /address` 401 on an invalid key, the scheduled-pickup `time_id` need and province spellings UNVERIFIED (track report table).
  - Checks after the confirmation follow-ups (final): T-105 file 16 passed; 14 related DB files 241 passed; `t105.spec.ts` 4/4 (mobile-320 and desktop); `pnpm verify` (private env, `bukalaris_t105*`, port 3800, under `heavy-run --lock bukalaris-env`): map ok, lint and typecheck clean, DB **78 files / 1467 tests passed**, build ok, E2E **273 passed, 4 skipped** (the opt-in sandbox spec ×2 and the two mobile skips present on main), exit 0.
  - Earlier checks: `pnpm verify` 2026-11-16 (CI variables, `bukalaris_t105*` databases, port 3800, no `.env`, under `heavy-run --lock bukalaris-env`): system map ok, lint clean, typecheck clean, DB **78 files / 1467 tests passed**, build ok, E2E **273 passed, 4 skipped** (the opt-in `t105-sandbox.spec.ts` at both projects, and the two mobile skips that exist on main: `ops.spec.ts` database-unreachable and `security-headers.spec.ts` HSTS), exit 0; `t105.spec.ts` 4/4 (mobile-320 and desktop). Earlier runs: a full verify before the review fixes had DB 78/1462 green and E2E 271 passed with the two `t105.spec.ts` journeys failing on test timing (a check made while a previous server-action navigation was still re-rendering, and a wrong product URL segment): the spec now waits for each POST and loads the page afresh; one targeted run of related files saw a `rls-contract` rate-limit window collision that passed alone and in the full suite.
  - Deviations: `payments/provider-accounts.ts` (lazy live-check map, `exec` on the check input; merge note for T-106), `schema.ts` (order kind enum, `test_order`), `checkout.ts` sets `testOrder`, `ops/schema-ops.ts` + `docs/07` + `docs/05` (shared four-eyes row `providers.production_on`), Owner console `admin/shipping/**`, doc 16 rows (proposed limits), `DECISIONS.md` D-34, test edits in `t104`, `t47`, `t48-accounts`.

### T-106 — AutoLaris on the seller's key: instruction, status check, callback evidence
- Status: Done (2026-11-16; merged to `main` as `9602bfa` and `f6a1fb3` through pull request #10, CI green after one re-run of an unrelated T-123 failure; independent review (no blocker; 3 major, 9 minor, 4 nit) and confirmation review (2 minor, 3 nit) fixed; migration renumbered `0020` on top of T-105; track report `docs/tracks/t106-autolaris-seller-key.md`). Local only: fake AutoLaris accounts; the opt-in sandbox run needs owner approval
- Primary requirement: PR-5
- Constraints: ADR-0013 sections 3, 4, 5 and 6; D-21 (callback is evidence, verify by pull); T-49 contract kept where the ADR does not change it; official AutoLaris documentation is the contract (skill `autolaris-h2h`); paid status words, fee rates and expiry time zone are UNVERIFIED until confirmed with the provider; AutoLaris has no IP allow-list (owner statement, D-33), recorded in the provider-fact table and proven by the first sandbox call; rate limits RL-AUTOLARIS-CB, RL-PROVIDER-CHECK and RL-PAY-RECHECK from doc 16 (D-33)
- Dependencies: T-104
- Risk Level: R4
- Allowed Paths: `packages/db/src/payments/**`, `apps/web/src/app/(public-services)/api/payments/autolaris/**`, `apps/web/src/app/(seller)/seller/payments/**`, `apps/web/src/app/(checkout)/**` and `(public-services)/o/**` (method list, instruction and retry only), new migration, isolation registry, tests and E2E specs
- Done when: an order of a `seller_owned` store creates its instruction on that store's key; the callback route resolves the store from the signed reference and only stores evidence; the scheduled status check uses the owning store's key and settles only on the paid code plus an allow-listed status word, covering pending attempts and those expired in the last 24 hours, newest first. Seller settings exist for AutoLaris on/off, per-channel exclusion and `payment_fee_bearer`; Owner console holds the locked channels and the versioned fee rates. Master switch, channel exclusion and lock are checked at order submit. Retry keeps the old attempt; a late payment of it settles the order; a second settled attempt raises an anomaly (T-91). The seller can confirm a payment by hand with reason and evidence, one immutable record per attempt. A provider error leaves the order pending with a retry. Subscription invoices keep using the platform account. Tests: callback alone never settles; unknown status word never settles; store A's status check never uses store B's key; excluded or locked channel refused at submit; fee-bearer amounts frozen. Mutation checks: settle from the callback, accept an unlisted status word, and check with the platform key; a named test fails for each.
- Outcome (2026-11-16):
  - Built: migration `0020_t106_autolaris_seller_key.sql` (built as `0019`, regenerated as `0020` on top of T-105's `0019` at integration; all hand-written SQL in its `-- ===== T-106` section, the generated account FK line ends `NOT VALID`): attempt number, account snapshot, environment and frozen fee decision on `payment_attempt` (retry = next attempt, old one kept; insert guard enforces the retry rules), `payment_manual_confirmation` and `payment_anomaly` (FORCE RLS, append-only, retention classes with `row_filter false`), `payment_channel_lock`, versioned `payment_fee_rate` (version 1 = UNVERIFIED starting data), `payment_production_switch` (off), `payment_observation.status_word`, seller preferences on `store_payment_account`, `order_seller_payment_guard`, four-eyes row `providers.production_on`. Services in `payments/seller.ts` (fake per-key AutoLaris accounts, no live transport): one method function for list and submit, fee plan, buyer retry and check now (RL-PAY-RECHECK), seller manual confirmation (`finance.confirm_payment`, owner), anomalies, Owner console services only (locks, fee versions copied forward, sandbox pass, production ON with four-eyes; no screen), payment-ring re-seal job. Worker: instruction, verify and the scheduled `payment.status_check` (pending + expired < 24 h, newest first) on the owning store's key; callback stays evidence only; RL-AUTOLARIS-CB per reference 10 / 10 min. Screens: SC-32 preferences, new SC-33 `/seller/payments/transactions`, checkout channel list, confirmation and `/o/<token>` payment panel. Registry entries, platform column grants modelled (`platformColumns`), T-59 GRANT block regenerated.
  - Done-when: instruction on the store's key — "an order of a seller_owned store creates its instruction on that store's key …"; callback resolves the store and only stores evidence — "callback alone never settles …"; status check on the owning key, allow-listed word, window newest first — "unknown status word never settles …", "store A's status check never uses store B's key or the platform key", "the scheduled check covers pending attempts and those expired in the last 24 hours …"; seller settings, Owner console locks and fee versions, submit checks — "excluded or locked channel refused at submit …", "fee-bearer amounts frozen …", "Owner console payment settings need providers.manage …"; retry, late payment, anomaly — "retry keeps the old attempt …"; manual confirmation — "the seller confirms a payment by hand …"; provider error — "a provider error leaves the order pending …"; subscriptions on the platform account — "subscription invoices keep using the platform account …"; E2E `apps/web/e2e/t106.spec.ts` at mobile-320 and desktop. All met (Owner console: services only).
  - Mutations (each a named failing test, restored hash-verified, control green): settle from the callback (M1), accept an unlisted status word (M2), check with the platform key (M3, M3b); review fixes M4 to M9 (unopenable key, re-seal skip, bare pay service and database, environment binding, live settlement, manual guard on a paid attempt, four-eyes); confirmation-review fixes M10 to M13 (no bare pay offered on the order page, transient instruction errors retried, per-attempt catch, approval bound to the sandbox pass). Table in the track report.
  - Integration (2026-11-16): rebased onto T-105 (80b671b); migration regenerated as `0020` on T-105's `0019` snapshot (T-106 structure only + the unchanged hand-written section; FK `NOT VALID` then `VALIDATE`; the shared `providers.production_on` seed is T-105's). Conflicts resolved keeping both tasks (checkout quote/eligibility of T-105 + payment-method function of T-106, store-host checks of T-103 on the new buyer payment actions, registry, docs 07/DECISIONS); an order is a test order when either the shipping (T-105) or the AutoLaris (T-106) account is sandbox.
  - Migration proof (after the integration): populated copy of the dev database (6 stores, 64 orders) migrated through `0019`, 24 platform attempts inserted, then `0020`: 21 migrations, counts unchanged (stores 6, orders 64, attempts 24, events 24, shipping accounts 12), 0 unvalidated constraints, RLS forced on the new tables, seeds and triggers present; copy dropped.
  - Checks: final `pnpm verify` under `heavy-run --lock bukalaris-env` (CI variables, own databases `bukalaris_t106*`, E2E_PORT 3900, no `.env`) after the confirmation-review fixes: system map ok (105 route files, 127 rows); lint and typecheck clean; DB 78 files / 1474 tests passed; build ok; E2E 272 passed / 1 failed / 2 skipped (28.8 min), `t106.spec.ts` green at mobile-320 and desktop; the one failure is `[desktop] checkout2.spec.ts` "order submission is rate limited per cart …" (COD path, untouched by T-106: the form did not reset within 5 s under load), re-run alone: `playwright test e2e/checkout2.spec.ts --project=mobile-320 --project=desktop` 8 passed (the failing case 2.1 s and 3.7 s); a load-timing flake, not a T-106 regression. The previous full run (before the confirmation fixes) was exit 0: DB 1470, E2E 273 passed / 2 skipped. Mutation runs: control 15/15 (M1–M3b), 19/19 (M4–M9), 23/23 (M10–M13). Final, after the integration on T-105: `pnpm verify` (log `verify-t106-integrated.log`): system map ok (105 route files, 127 rows); lint and typecheck clean; DB 79 files / 1509 tests passed; build ok; E2E 285 passed / 1 failed / 4 skipped (27.5 min). `t106.spec.ts` green at both projects; `checkout2.spec.ts:150` (the earlier desktop failure) passed at both projects (2.8 s, 3.3 s). The failure: `[host-mode] host-mode-two-root.spec.ts:183` (T-103, 320 px confirmation) on a CSP violation `connect-src https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6`: the real TikTok pixel script, loaded from the internet on the confirmation page, called an IPv6 enrichment host outside `connect-src`. No T-106 file touches pixels or the CSP; the spec re-run alone: 12 passed. Recorded as an open finding for the pixel/CSP owner (not a submit failure, so not T-123).
  - Provider facts (UNVERIFIED unless stated): paid words `PAID` (one allow-list `AUTOLARIS_PAID`, live settlement on a seller key additionally off until `verified`), status-word path, fee rates, gross-up and seller-borne fee, expiry time zone (sent as WIB), sandbox origin (only `https://api-h2h.autolaris.com` documented; unset), request shape (C-P8). **IP allow-list: none — owner statement (D-33), not checked against the provider; the documentation snapshot says "whitelist maksimal 5 IP" for production; to be proven at the first sandbox call.** Table in the track report.
  - Deviations: `seller/commerce/checkout.ts` (method function, in-transaction re-check, frozen plan), `seller/commerce/orders.ts` (bare pay refused), `platform/scoped.ts` (`finance.confirm_payment`), `ops/schema-ops.ts` + docs 05/07 (four-eyes row), `index.ts` (exports), `demo/seed-demo.ts`, `docs/DECISIONS.md` Ceiling T-106-1 (platform-account fallback for stores without an account until T-93/T-107), test infrastructure (`isolation-catalog.ts`, `rls.test.ts`, `t49-payments.test.ts`).
  - Open: fee bearer in `order_financials` and the order-level test marker (closed in T-107); Owner console screen for locks, fee rates, sandbox pass and four-eyes production switch (**closed 2026-12-03 on `SA-35` `/admin/settings/providers`, PR #40 `d6b61d9`, CI run `47040908748` first-try green, independent R3 review PASS, track report `docs/tracks/t106-console-autolaris.md`**); key replaced within one environment not detected for in-flight attempts (ceiling); no live transport and no sandbox run (owner approval, `secrets-env`); anomaly e-mail to owners.

### T-107 — Money boundary for stores on seller-owned accounts
- Status: Done 2026-11-23: merged through pull request #15 (CI run 45072836271: DB 81 files / 1548 tests, E2E 297 passed / 6 skipped, image ok); independent review (3 major, 7 minor, nits; `docs/reviews/2026-11-16-t107-independent-review.md`) handled, M3 at the integration (migration `0022`); evidence, mutations and the finding table in `docs/tracks/t107-money-boundary.md`
- Primary requirement: PR-23
- Constraints: ADR-0013 sections 5 and 8; ADR-0006 ledger invariants unchanged for platform-held money; BILL-4, BILL-5; no deletion of the T-37 or T-48 code (D-31)
- Dependencies: T-105, T-106
- Risk Level: R4
- Allowed Paths: `packages/db/src/seller/commerce/{checkout,orders,dashboard}.ts`, `packages/db/src/ledger/**` (guards only), `apps/web/src/app/(seller)/seller/{finance,orders,page.tsx,_dashboard}/**`, `apps/web/src/app/(operator)/admin/{money,payouts,shipping}/**` (visibility only), `scripts/verify-ledger.ts`, tests and E2E specs
- Done when: an order of a `seller_owned` store writes `order_financials` once with both fee bearers and no platform margin, cashback or affiliate deduction, and writes no `ledger_entry`; ledger release, payout, reconciliation and platform-refund actions refuse such a store by rule, not by missing data. Seller Admin shows collected amounts by method from order and payment state, labelled as paid to the seller's own accounts, and hides balance and payout screens; a refund is recorded on the order as made by the seller. Seller screens name Mengantar and AutoLaris; the copy guard is updated to the new boundary. Owner console money screens list only platform-held money. `pnpm verify:ledger` passes with mixed data. Tests: fee-bearer matrix (`buyer`/`seller` × QRIS, VA, COD); no ledger row for a `seller_owned` order; payout request refused; dashboard totals equal the sum of paid and delivered orders. Mutation checks: write a `sale` entry for a `seller_owned` order and allow a payout request; a named test fails for each.
- Outcome (2026-11-16):
  - Built: migration `0022_t107_money_boundary.sql` (generated `order_financials` columns `money_mode`, `payment_fee_bearer`, `cod_fee_bearer`, `expected_cod_fee_idr`, `buyer_fee_idr`, `fee_rate_version` with `order_financials_money_mode_chk`, table `order_seller_refund`; hand-written `-- ===== T-107` section: the rule `store_money_mode`, `money_boundary_guard` on `ledger_entry`, `payout`, `payout_destination`, `refund`, `reconciliation_batch_item`, `shipment_cost`, `late_payment_obligation`, `payment_attempt`, `order_financials_money_guard`, FORCE RLS, grants, append-only and sum guard of `order_seller_refund`, `platform_money_position` filtered to platform-held money, the `COD` fee row in every schedule version, the backfill of provably seller-paid snapshots, retention class, demo reset). Services: `ledger/boundary.ts` (the rule and the refusals), ledger guards in `ledger.ts`, `payouts.ts`, `release.ts`, `reconciliation.ts`, `console.ts`, `booking.ts`; checkout freezes both bearers and the one fee, no platform affiliate deduction, platform QRIS/VA fallback closed for a seller-owned store, COD fee terms for the page; `orders.ts` `orderMoney`, `recordSellerRefund`, `buyerOrderMoneyForLink`; `dashboard.ts` test orders excluded, `collectedIn`/`sellerCollected`; `shipping.ts` no margin or platform discount for a seller-owned store; `fulfillment.ts` COD amount with the buyer's COD fee, timeline names Mengantar. Screens: SC-13 (money record, test-order badge, "Catat refund", Mengantar named), SC-25 (collected by method, no balance or payouts), SC-01 (collected), checkout/confirmation/`/o/<token>` (COD fee, bill to the courier, seller refunds), Owner console money, payouts and shipping notes. `verify:ledger` invariant 9. Copy guard moved to every Seller Admin screen. Registry +1 table, +4 definer guards; T-59 GRANT block +1 line; ARCH-5 rows SC-13 and SC-25; `DECISIONS.md` Ceiling T-106-1 narrowed and Ceiling T-107-1.
  - Done-when: snapshot once with both bearers, no platform margin, cashback or affiliate deduction, no `ledger_entry` — "fee-bearer matrix (buyer/seller × QRIS, VA, COD) …", "no ledger row for a seller_owned order …", "the database freezes the store's mode and bearers …"; release, payout, reconciliation and platform refund refused by rule — "payout request refused: …", "the database refuses every platform money row …"; collected amounts by method, balance and payouts hidden — "dashboard totals equal the sum of paid and delivered orders …" and E2E `t107.spec.ts`; refund recorded as made by the seller — "a refund is recorded on the order as made by the seller …"; Mengantar and AutoLaris named on seller screens, copy guard updated — "seller screens name Mengantar …", `t48-copy-guard.test.ts`; Owner console platform-held only — money view and manual-completion queue filtered, E2E admin note; `pnpm verify:ledger` with mixed data — "verify:ledger passes with mixed data …" and the populated-copy run.
  - Handed items: T-105 COD fee and gross-up, test-order marker, Seller Admin brand boundary; T-106 both bearers in `order_financials`, refunds recorded by the seller; Ceiling T-106-1 closed for every store holding a seller-owned account (the platform-managed remainder is T-93). Details and open points in the track report.
  - Mutations (11, each restored with its SHA-256 verified, the named test failing for each): M1 `sale` written for a seller-owned order (`bookSale` boundary removed) → "no ledger row for a seller_owned order …"; M2 payout request allowed (`requestPayout` refusal removed) → "payout request refused: …"; M1b/M2b database guard off for order-level and store-level rows → "the database refuses every platform money row …"; M3 buyer billed the COD fee whatever the bearer and M9 no COD fee → "fee-bearer matrix …"; M5 test orders counted → "dashboard totals …"; M6/M6b refund above the bill accepted (service, database) → "a refund is recorded on the order …"; M7 platform QRIS/VA fallback re-opened → "the platform account is never used …"; M8 `verify:ledger` invariant 9 removed → "verify:ledger passes with mixed data …". Table in the track report.
  - Checks: final `pnpm verify` (private env, `bukalaris_t107*`, port 4300, under `heavy-run --lock bukalaris-env`, log `verify-t107-final.log`): map ok (105 route files, 127 rows), lint and typecheck clean, DB **80 files / 1519 tests passed**, build ok, E2E **290 passed, 4 skipped**, exit 0; `t107.spec.ts` green at mobile-320 and desktop. `pnpm verify:ledger` on the E2E database with mixed data: OK, no violation (8 stores on their own accounts, 8 seller-owned orders outside the books). Migration proven on a populated copy of the dev database (6 stores, 64 orders; backfill moved exactly the 7 own-account attempt orders; counts unchanged; 0 unvalidated constraints; copy dropped).
  - Deviations: new migration and schema (`ledger/schema-ledger.ts`, `seller/commerce/schema-orders.ts`), registry and T-59 block, `index.ts`, `payments/contract.ts` and `payments/seller.ts` (the `COD` row is no channel), `shipping/shipping.ts` and `shipping/fulfillment.ts`, buyer pages `(checkout)/checkout/page.tsx`, `confirmation/page.tsx`, `(public-services)/o/[token]/page.tsx` (C-P9), `demo/seed-demo.ts`, docs 04 and DECISIONS, test edits in `t105`, `t106`, `t48-copy-guard` and `e2e/t105.spec.ts`.
  - Open: seller shipping screen still labels `cod_fee_bearer` "Disimpan, belum diterapkan" (SC-22, outside the Allowed Paths); COD rate, minimum and VAT UNVERIFIED (Ceiling T-107-1); buyer e-mails state the COD fee (T-137) and each recorded refund (T-138, D-66); the buyer portal (T-58, not built) shows neither; the signed order page shows both (C-P9); buyer timeline text for own-account stores; legacy platform-held balance of a converted store stays frozen (Ceiling T-107-1).

### T-108 — Affiliate membership per store and commission as a seller obligation
- Status: Done (2026-11-25; squash-merged to `main` as `f3ab89c` through pull request #31; CI run 45610573281 green on re-run: DB 87 files / 1606 tests, E2E 309 passed / 6 skipped, image ok; two independent reviews, every finding fixed; owner-delegated decisions D-38 A to D; track report [`docs/tracks/t108-affiliate-membership.md`](tracks/t108-affiliate-membership.md)). Local only
- Primary requirement: PR-28
- Constraints: ADR-0015 decisions 1 to 4; T-52 attribution rules unchanged; PRIV-2, PRIV-7; rate bounds 100 to 5000 bps and window 7 days, both Owner-configurable (D-31); RL-AFF-STORE-APPLY and RL-CLICK on the store host (doc 16, D-33)
- Dependencies: T-107
- Risk Level: R4
- Allowed Paths: `packages/db/src/affiliate/**`, `packages/db/src/seller/commerce/{checkout,orders}.ts` (attribution and status hooks only), `packages/db/src/ops/jobs/**` (one release job), new migration, isolation registry, `packages/db/drizzle-pending/t59-contract.sql`, tests
- Done when: `affiliate_membership` (store, affiliate, `pending` | `active` | `rejected` | `suspended`) exists under FORCE RLS; a store-level programme switch and default rate exist with per-product override. Attribution requires an `active` membership at order time. The commission deduction from the seller sale is removed, with the frozen base, rate and commission kept on the attribution. `affiliate_commission` holds one obligation per attributed order with the states of ADR-0015 decision 4; the order status writer voids on cancel or return before delivery; a scheduled job moves delivered orders to `payable` after `affiliate_hold_days`. Sandbox test orders earn nothing. Tests: one obligation per order under concurrent submits; no attribution without active membership; void and payable transitions at the exact boundary; store A cannot read or change store B's memberships or obligations; the seller's `order_financials` proceeds are identical with and without attribution. Migration proven on a populated copy of the dev database. Mutation checks: attribute without membership, release before delivery, and deduct commission from proceeds; a named test fails for each.

### T-109 — Affiliate payment records, shared statement and arrears
- Status: Done (2026-11-30; squash-merged to `main` as `bb0f3af` through pull request #33 after a merge of `main` `b54a496` that changed only records files; CI run 46370240623 green: DB 88 files / 1625 tests, E2E 309 passed / 6 skipped, image ok; independent review CHANGES REQUIRED, every finding fixed, confirmation review APPROVE; owner-delegated decisions D-39; mutations M1–M5 and the populated-copy proof in [`docs/tracks/t109-affiliate-payments.md`](tracks/t109-affiliate-payments.md)). Release gate: the programme terms and the affiliate notice are version 1 DRAFT; production use needs owner-approved copy as a non-draft version. Local only
- Primary requirement: PR-28
- Constraints: ADR-0015 decisions 5 to 9; no provider call, no money movement; affiliate bank details shown only to the paying store's finance role (D-31)
- Dependencies: T-108
- Risk Level: R4
- Allowed Paths: `packages/db/src/affiliate/**`, `packages/db/src/ops/**` (arrears queue and freeze under `requirePlatformCap`), new migration, isolation registry, tests
- Done when: `affiliate_payment` records one seller payment to one affiliate (amount, date, method, typed bank transaction data per ADR-0015 decision 5, covered commissions; no file upload — proof upload belongs to a later complaint or ticket flow, not in this task) and is immutable; a correction is a reversing record. A payment's amount equals the sum of its covered commissions and recorded corrections, enforced in the database transaction. The affiliate can confirm or dispute. One statement query serves both the seller and the affiliate. A `payable` commission older than `affiliate_arrears_days` (default 14) is in arrears; the Owner console can freeze and unfreeze a store's programme, which stops new memberships and attributions and keeps existing obligations. Programme terms and the affiliate notice are stored with a version on acceptance. Tests: sum mismatch refused; double coverage of one commission refused under concurrency; edit and delete refused; seller and affiliate statements equal for the same data; arrears boundary; frozen store attributes nothing; no buyer contact data or order number in any affiliate projection. Mutation checks: allow a commission in two payments, allow an edit, and attribute while frozen; a named test fails for each.

### T-110 — Affiliate screens: seller, affiliate portal and Owner console queue
- Status: Done (2026-12-01; squash-merged to `main` as `538a764` through pull request #35; CI run 46599265293 green: system map 118 route files / 140 rows, DB 89 files / 1630 tests, E2E 312 passed / 6 skipped, image ok with 103/103 policies; independent review CHANGES REQUIRED, every finding fixed, confirmation review APPROVE; 12 rendered screenshots under `docs/evidence/m1/*t110*.png`; report [`docs/tracks/t110-affiliate-screens.md`](tracks/t110-affiliate-screens.md)). Release gate carried forward (D-39 E): programme terms and affiliate notice remain version 1 DRAFT until owner-approved non-draft wording is published. Local only
- Primary requirement: PR-28
- Constraints: ADR-0015 decisions 1, 2 and 5 to 8; UX-19 re-scoped by T-101; AGENTS.md UI rules (shared components, money format, 24 px targets, 320 px reflow); affiliate surface session per T-70
- Dependencies: T-109, T-102
- Risk Level: R3
- Allowed Paths: a new `apps/web/src/app/(seller)/seller/affiliates/**`, the affiliate surface route group under `apps/web/src/app/`, `apps/web/src/app/(operator)/admin/**` (arrears queue and freeze, registered in `console-routes.ts`), `apps/web/src/components/**`, ARCH-5 rows, E2E specs, `docs/evidence/**`
- Done when: the seller can switch the programme on, accept its terms, set rates, review applicants, suspend a member, see the statement and record a payment with proof. The affiliate can register once, apply to a store, get links and codes per store, read the statement across stores, and confirm or dispute a payment; the application screen and statement state that the seller pays. The Owner console shows stores in arrears and can freeze or unfreeze a programme behind the console gate. E2E at 320 px and desktop: apply → approve → attributed order → delivered → payable → payment recorded → confirmed; a dispute; arrears after the configured age; a frozen store. Responses inspected, not only visible text, for buyer data and unmasked bank details. Rendered evidence under `docs/evidence/`.
- Follow-up 2026-12-16 (`task/t110-savepoint`): a verification that loses the race for its e-mail answers `invalid` instead of a database error. `completeAffiliateVerification` caught the unique-index error (23505) of its user insert inside the transaction, but postgres.js rejects a transaction with any query error raised in it, even one the code caught; the concurrent S-1 case failed whenever both verifications passed the e-mail check before either committed. The inserts now run in a savepoint, so the transaction commits the spent token. Test: `packages/db/test/t110-affiliate-helpers.test.ts`, a deterministic case that holds the other user uncommitted until the verification waits on the index. Mutation: the inserts back in a try/catch without the savepoint fail the new test with `duplicate key value violates unique constraint "user_email_unique"` (the transaction rejects after the code caught the error); restored. Runs: `heavy-run --lock bukalaris-vitest`, `t110-affiliate-helpers`, `t108-membership`, `t109-affiliate-payments`, `t52-click` and `rls-contract` 70/70 (97 s); the S-1 race and the new test five times in a row, 2/2 each. Second review (separate agent, batch PR #78): the "token is spent" check went through `previewAffiliateVerification`, which answers the same for a kept token once the e-mail is taken, so it could not fail; the test now reads the verification row and expects it gone. Mutation: the token delete moved into the savepoint, so the losing verification keeps its token (TOKENKEPT), fails the new check; restored. Runs after the review: `heavy-run --lock bukalaris-vitest`, the 22 affected files (`t52-race`, `t63-governance`, `t110-affiliate-helpers`, the catalog, checkout, digital, taxonomy, promotions, money-boundary, erasure and contract suites) 397/397 (403 s); the full suite and e2e with the batch.

### T-111 — Product kind and checkout rules for digital and mixed orders
- Status: Done 2026-11-23: merged through pull request #23 (CI run 45157072288: DB 84 files / 1571 tests, E2E 303 passed / 6 skipped, image ok); migration `0025`; independent review (`agy`, 3-part + 2-part confirmation): APPROVE; mutations M1–M3, populated-copy proof and evidence in [`docs/tracks/t111-digital-kind.md`](tracks/t111-digital-kind.md)
- Primary requirement: PR-4
- Constraints: ADR-0016 sections 1 to 3, 5 and decisions 19 to 22; ADR-0002 (one store per order); ADR-0013 section 4 (one eligibility function); T-61 weight rule for physical lines; money stays integer IDR and server-derived
- Dependencies: T-105, T-106, T-107
- Risk Level: R4
- Allowed Paths: `packages/db/src/schema.ts` (`product`, `variant`, `order` columns and CHECKs), `packages/db/src/seller/commerce/{catalog,checkout,orders,dashboard}.ts`, `packages/db/src/storefront/{storefront,feeds,landing}.ts`, `packages/db/src/shipping/shipping.ts` (physical-lines weight only), `packages/db/src/promotions/**` (free-shipping threshold), `packages/db/src/ops/jobs/notify.ts`, new migration, isolation registry, `apps/web/src/app/(seller)/seller/products/**`, `apps/web/src/app/(storefront)/**`, `apps/web/src/app/(checkout)/**`, tests and E2E specs
- Done when: `product.kind` is `physical` | `digital`, changeable only while no order line refers to the product; a digital variant has no weight and unlimited stock unless the seller switches counting on; database CHECKs make weight mandatory for physical variants and shipping columns nullable only for orders without a physical line. Checkout quotes from physical lines only; a digital-only order skips address, courier and shipping fee and requires e-mail; a digital line removes COD from the method list and the server refuses it at submit. Free-shipping thresholds ignore digital lines. A digital-only order becomes `completed` when paid; a mixed order follows the parcel. Feeds exclude digital products. E-mails, order pages and the seller dashboard show no shipping block for an order without a parcel. Activation follows ADR-0016 decision 21. Tests: digital-only, mixed and physical-only orders through the real checkout functions; direct COD submit with a digital line refused; kind change refused after a sale; lifecycle rows of ADR-0016 section 5; existing physical suites unchanged. Migration proven on a populated copy of the dev database. Mutation checks: include a digital line in the shipping weight, allow COD with a digital line, and complete a mixed order at payment; a named test fails for each.

### T-112 — Access links, grants and digital delivery
- Status: Done 2026-11-23: merged through pull request #26 (CI run 45170321675: DB 85 files / 1576 tests, E2E 305 passed / 6 skipped, image ok); migration `0026`; independent review (`agy`, 2-part + confirmation): APPROVE; mutations M1–M3, populated-copy proof and evidence in [`docs/tracks/t112-digital-delivery.md`](tracks/t112-digital-delivery.md)
- Primary requirement: PR-2
- Constraints: ADR-0016 section 4, section 7 and decisions 18, 20, 23, 24; ADR-0013 section 6 (settlement is the only trigger); ADR-0005 (RLS, isolation registry); SEC-3; the platform stores no file and the server never requests an access link; the member area, embedded video and webinars are out of scope (direction in D-31, not scheduled); caps 10 links per product and 2,000 characters per link, no default expiry (D-31); RL-ACCESS-OPEN (doc 16, D-33); the seller's acceptance of the content-rights terms is stored by T-116
- Dependencies: T-111
- Risk Level: R4
- Allowed Paths: a new `packages/db/src/seller/commerce/digital.ts` and its schema file, `packages/db/src/payments/**` (grant in the settle transaction only), `packages/db/src/seller/commerce/orders.ts` (revoke on cancel or refund), `packages/db/src/affiliate/**` (payable trigger for digital lines), `apps/web/src/app/(public-services)/o/**`, `apps/web/src/app/(seller)/seller/{products,orders}/**`, `packages/db/src/platform/host.ts` (reserved member paths), the reserved member-area folders, new migration, isolation registry, ARCH-5 rows, tests, E2E specs, `docs/evidence/**`
- Done when: `product_access_item` (type `link` only; a CHECK or enum that refuses the reserved types `video_embed` and `live_session` until their task exists) and `digital_grant` (one per digital order line; store, order line, buyer identity, state, optional expiry) exist store-scoped under FORCE RLS. The seller can add, order and remove access links and write an access note; `https` only, no credentials, length and count caps enforced on the server; the product screen states that sharing permissions stay on the seller's host. The grant is created in the transaction that settles the order (status check or manual confirmation) and nowhere else. One function resolves a grant to its content and is the only reader. The signed order-status page shows label, destination host and link for an active grant, opening in a new tab with no referrer; nothing is shown after expiry or revocation. The seller can extend and revoke a grant, audited. Cancel or refund revokes. The payment-confirmed e-mail carries the order-status link, never an access link. Per-product takedown is not built (C-G1): while a store is suspended its access links are not shown. The member-area structure of ADR-0016 item 27 exists: module and route folders without pages or handlers, their paths reserved in the host dispatch and answering `404` on every host, absent from navigation, sitemap, feeds and the API description; a test proves each reserved path is unreachable. Tests: no grant before paid and none from a callback alone; one grant per line under concurrent and replayed settlement; access links and note absent from storefront HTML, Storefront API, feeds, e-mails and logs; invalid links refused on save; reserved types refused; no outbound request to a link; expired and revoked grants show nothing; access note with markup rendered as text; store A cannot read or revoke store B's access items and grants. A redacted order has its grants revoked (C-G3). E2E at 320 px and desktop: digital-only purchase to the access link, mixed purchase, seller grant actions. Mutation checks: grant on order creation, show the link for a revoked grant, and include an access link in the product API response; a named test fails for each.

### T-113 — Bank transfer to the seller's own account
- Status: Done 2026-11-23: merged through pull request #19 (CI run 45116778288: DB 82 files / 1560 tests, E2E 299 passed / 6 skipped, image ok); migration `0023`, D-36; mutations, populated-copy proof and the independent review (all findings handled, confirmation APPROVE) in [`docs/tracks/t113-bank-transfer.md`](tracks/t113-bank-transfer.md)
- Primary requirement: PR-5
- Constraints: ADR-0013 section 10 and decisions 14, 24; D-31; ADR-0005 (RLS, isolation registry); no provider call, no bank statement check; the buyer's proof upload is private and never changes the order by itself; the existing `manual_transfer` value keeps its meaning (provider channel)
- Dependencies: T-104, T-107
- Risk Level: R4
- Allowed Paths: `packages/db/src/schema.ts` (`payment_method` value `bank_transfer`, order CHECKs), a new store bank-account table in the payments schema file, `packages/db/src/payments/**`, `packages/db/src/seller/commerce/{checkout,orders}.ts`, `packages/db/src/ops/jobs/notify.ts`, `apps/web/src/app/(seller)/seller/{payments,orders}/**`, `apps/web/src/app/(checkout)/**`, `apps/web/src/app/(public-services)/o/**` (proof upload and private download), `apps/web/src/lib/media.ts` (private store beside the public one), `packages/db/src/cleanup.ts` (proof retention), `.env.example` (private store path), new migration, isolation registry, tests and E2E specs, `docs/evidence/**`
- Done when: a store lists up to five bank accounts (bank, number, holder) with `integrations.manage` and a fresh step-up, audited, store-scoped under FORCE RLS. The method is offered only when one account is listed and the store has it switched on; the server refuses it at submit otherwise. Confirmation page, order-status page and order e-mail show the accounts and the exact total. Stock is reserved and the order expires after the payment window. The buyer can upload up to three proof images on the signed order-status page (type checked by content, size cap, rate limited); the files are stored outside the public media directory, readable only through that page and by the store's finance role, served as an attachment with the sandbox policy, and deleted by the cleanup job 90 days after the order closes (Owner-configurable setting, D-33); uploads are limited by RL-PROOF-UPLOAD (doc 16). The seller sees the proof on the order, confirms or rejects it with a reason; a rejected proof allows a new upload. Only the seller's manual confirmation (finance capability, reason, append-only record linking the proof) makes the order paid, and it triggers the same post-payment effects as a provider status check, including digital grants (T-112) once that task exists. Tests: method absent and refused without an account; a direct submit with the method on a store that has none is refused; no path other than the confirmation sets paid, including an upload; the public media route cannot serve a proof; store A's finance role and another buyer's token cannot read it; a non-image or oversized file is refused; retention deletes the file and keeps the confirmation record; a second confirmation changes nothing; expiry releases stock; store A cannot read or change store B's accounts. E2E at 320 px and desktop: order by bank transfer, seller confirms, buyer sees paid. Mutation checks: offer the method without an account, mark paid without a confirmation record, and serve a proof from the public route; a named test fails for each.

### T-114 — Tidy the repository and documentation structure before development resumes
- Status: Done (2026-12-01, documents only). Steps 1–5 and 7 done 2026-11-15 (`a7e5601`): step 1 inventory (`docs/reviews/2026-11-15-t114-structure-inventory.md`), step 2 (`docs/adr/`, `docs/archive/BRIEF-M1.md`, `docs/archive/mockups/`, `check-spec.py`, `.pi/` ignored; `RUNBOOK.md`, `DEPLOY-COOLIFY.md` and `DEMO.md` kept in `docs/` because code/Dockerfile/CI/applied migrations cite them), step 3 (`STATUS.md` trimmed, history moved to `docs/archive/STATUS-history-2026-11-05.md`), step 4 (open-task index at top of `docs/TASKS.md`), step 5 (`docs/README.md` and `AGENTS.md` updated). Step 6 completed 2026-12-01 alongside the T-101 final pass: superseded-term scan across all non-archive active docs confirms zero unbracketed references to the superseded money, domain, affiliate or upload models as current; `python3 docs/check-spec.py` PASS, `pnpm map:check` PASS (19/19; 118 route files, 140 rows), 0 broken relative Markdown links across 26 active docs; independent read-only review + confirmation check PASS. Historical path mentions inside `BUILD-LOG.md`, `docs/tracks/`, `docs/research/`, `docs/reviews/` and `docs/archive/` remain untouched as history.
- Primary requirement: PR-10
- Constraints: owner instruction 2026-11-14 (finish the documents, then tidy folders and documents, then develop); documents and file moves only, no application code or behaviour change; no decision, requirement or task text changes meaning; IDs (PR, T, D, ADR numbers, OPEN ids) and ADR file names stay stable; history is kept (`git mv`, nothing deleted without owner approval); `~/.config/ai/policies/planning-artifacts.md` (no rival document)
- Dependencies: T-101
- Risk Level: R1
- Allowed Paths: `docs/**`, `STATUS.md`, `BUILD-LOG.md`, `REVIEW.md`, `docs/archive/BRIEF-M1.md`, `AGENTS.md`, `docs/check-spec.py` and `scripts/check-system-map*.mjs` (path constants only), `.gitignore`
- Findings (2026-11-14, read from disk): `docs/` holds 47 entries in one level, 16 ADR files beside the numbered specifications; `STATUS.md` (233 lines) carries the current checkpoint above older sections that contradict it ("What works on `main`" dated 2026-10-07, "Current outstanding work" 2026-11-04, an open-decisions paragraph that predates D-31); `docs/TASKS.md` is about 1,600 lines of done, superseded and planned tasks in one file; `docs/archive/BRIEF-M1.md` sits in the repository root; `docs/DEMO.md` is stale (precision review F-items); the "Parallel tracks (M2)" table in `AGENTS.md` uses file names that no longer exist; `.pi/` and `docs/evidence/ux/` are untracked.
- Done when: (1) An inventory lists every file under `docs/` and every root document with one verdict each (keep, move, merge, archive) and the target layout; the owner approves it before any file moves. Proposed layout to confirm: `docs/adr/` for ADR-0001 to ADR-0016, numbered specifications 02 to 17 and the contracts (`TASKS.md`, `DECISIONS.md`, `README.md`, `openapi.yaml`) stay in `docs/`, operations documents (`RUNBOOK.md`, `DEPLOY-COOLIFY.md`, `DEMO.md`) in `docs/ops/`, dated material (`reviews/`, `research/`, `tracks/`, `docs/archive/BRIEF-M1.md`, historical status sections) under `docs/archive/` or their existing dated folders. (2) Files are moved with `git mv` and every link, `AGENTS.md` path and check-script constant is updated in the same change. (3) `STATUS.md` states only the current state and the next task; older sections move to the archive unchanged. (4) `docs/TASKS.md` opens with an index of open tasks in work order; done and superseded tasks keep their IDs and text and are grouped after it, or moved to one archive file linked from the index, as the owner chooses in step 1. (5) `docs/README.md` maps the final layout; `AGENTS.md` "Layout" and "Source of truth" match it and the M2 table is marked or moved as history. (6) The T-101 search check is repeated: no document outside the archive describes the superseded money, domain, affiliate or file-upload model as current. (7) `python3 docs/check-spec.py`, `pnpm map:check` and a repository-wide broken-link search pass; `git status` shows renames and documentation edits only. Evidence in `BUILD-LOG.md`.

### T-115 — Mengantar account lock, dedicated-account check and parcel sync
- Status: Done (2026-11-25: the last Done-when item closed by pull request #29, squash-merged as `c4ca751`, CI run 45597138059 green: DB 86 files / 1585 tests, E2E 309 passed / 6 skipped, image ok). Merged to `main` 2026-11-23 through pull request #14 (squash; CI run 45052286100: DB 80 files / 1531 tests, E2E 292 passed / 6 skipped, image ok). Built locally 2026-11-16, rebased onto `main` `97665d2` (migration renumbered `0021`, screen `SC-34`); independent review done (1 merge blocker, 3 major, 6 minor, 4 nits), all handled (track report). The last open Done-when item (no documented category for "in transit" and "returning to sender") was closed on 2026-11-25 on `task/t115-status-sheet`: the official Order Status Reference Sheet was read and its middle-mile and return-leg categories mapped; problem categories stay raw on purpose (one inference: SAP/J&T `DELIVERY RETURN`); track report `docs/tracks/t115-mengantar-lock.md`
- Primary requirement: PR-5
- Constraints: ADR-0013 section 11 (decisions 40 to 45) and decisions 30, 31; C-P1; official Mengantar documentation is the contract (skill `mengantar-api`), read again on the production and sandbox hosts before any design detail is fixed; no live or sandbox call without owner approval and a `secrets-env` test key; ADR-0005 (RLS, isolation registry); the Webhook Secret is sealed and never logged; RL-MENGANTAR-WH and RL-TRACK-REFRESH (doc 16, D-33)
- Dependencies: T-105
- Risk Level: R4
- Allowed Paths: `packages/db/src/shipping/**`, `packages/db/src/ops/jobs/**` (scheduled read), `packages/db/src/seller/commerce/orders.ts` (state effects only), `packages/db/src/affiliate/**` (hold and void triggers), the Mengantar webhook route under `apps/web/src/app/(public-services)/api/`, `apps/web/src/app/(seller)/seller/{shipping,orders}/**`, `apps/web/src/app/(public-services)/o/**` (tracking display), new migration, isolation registry, ARCH-5 rows, doc 16 rate-limit register, tests and E2E specs, `docs/evidence/**`
- Done when: no provider other than Mengantar can be connected for shipping by any seller or operator path. The connection check refuses an account that already holds orders and records the seller's dedicated-account confirmation; a parcel in the account that Bukalaris did not create is listed as foreign, not imported, and marks the store's sync as not exact. Every parcel stores Mengantar's status history; the state mapping of decision 42 is one table with a default branch that keeps an unknown category raw. The webhook route resolves the store, verifies signature, timestamp and environment, stores the event and only enqueues a tracking read; the read on the store's key is the single writer of parcel state. A scheduled read covers every non-final parcel with a fair order across stores and survives a paused webhook. State effects follow decision 44. Seller Admin shows Mengantar's balance and invoices read-only with the read time, and per-parcel money figures only for fields the official documentation exposes (the task records which ones exist; none is invented). Tests: forged, stale, replayed, out-of-order and sandbox-marked webhooks change nothing by themselves; a webhook for store A cannot move store B's parcel; missed webhooks are repaired by the scheduled read; each state of decision 42 including pickup failed, return in progress, returned, cancelled and both `CANCELED` and `CANCELLED` spellings; unknown category stays raw; a non-empty account is refused; a foreign parcel is flagged and not imported; the Webhook Secret never appears in an error or log. An opt-in sandbox run (create, simulate `ON DELIVERY`, `DELIVERED`, `RTS`) is specified and runs only with owner approval. Mutation checks: let the webhook write state directly, accept an unsigned webhook, and map an unknown category to delivered; a named test fails for each.
- Outcome (2026-11-16):
  - Built: migration `0021_t115_mengantar_lock.sql` (on T-106's `0020`) with `shipment_status_event`, `shipping_webhook_event`, `shipping_foreign_parcel`, `store_shipping_sync` under FORCE RLS, three `shipment` columns, `store_shipping_sync_guard`, the `mengantar_webhook` branch of `provider_key_envelope`, webhook-address lookup `resolve_mengantar_webhook_store` (table owner, no resolver grant), the release move in `order_status_guard`, two platform job kinds; `shipping/parcel-state.ts` (the one mapping table of decision 42, default branch keeps a category raw); `shipping/sync.ts` (dedicated-account check on connection and confirmation, sealed Webhook Secret with step-up, webhook receive as a trigger only, fair scheduled read of every non-final parcel, account scan for foreign parcels and the balance and invoice mirror); the tracking read as the single writer (row lock, final parcels never move, stale `lastStatusChange` ignored, status history, documented per-parcel figures); decision 44 effects (delivered completes and marks COD paid; RTS returns; a courier cancel on the store's own account releases the booking and allows a rebook); RL-TRACK-REFRESH and RL-MENGANTAR-WH; HTTP-26 route; SC-34 `/seller/shipping/account`; SC-13 and SC-22 additions.
  - Per-parcel money fields recorded from the official documentation examples: `estimatedPrice`, `estimatedSpecialPrice`, `discount`, `COD_FEE`, `COD_AMOUNT`, `GOODS_AMOUNT` (meaning UNVERIFIED, shown with the provider's field name); courier charge as billed, COD remittance and return charges are not exposed and not mirrored. Balance and invoices: `GET /invoices` documented fields only.
  - Named tests: `packages/db/test/t115-mengantar-lock.test.ts` (21, six of them for the review fixes); `t47-shipment-privacy.test.ts` guard over every T-115 table. E2E `apps/web/e2e/t115.spec.ts` (1 test × mobile-320 and desktop); opt-in `apps/web/e2e/t115-sandbox.spec.ts` specified and skipped (never run).
  - Mutations (27 on the rebased code, each a named failing test, all restored with hashes verified, 21/21 green after): the webhook writing state itself (M1), an unsigned webhook accepted (M2), an unknown category mapped to delivered (M3), stale, sandbox, replay, dedicated check, readiness gap, foreign flag, stale read, sweep fairness and coverage, release on cancel, RL-TRACK-REFRESH, secret in the audit row, the database secret guard, a cross-store lookup (M4 to M17) and the review fixes R1 to R10 (track report table).
  - Migration proof on a populated copy of the dev database (again for `0021` on T-106's `0020`): counts unchanged, all 770 constraints validated, RLS forced, guards present, the webhook lookup owned by the table owner with no resolver grant, release move allowed only for the courier writer on a `seller_owned` order; copy dropped.
  - Verify: final `pnpm verify` exit 0 (map ok, lint and typecheck clean, DB 79 files / 1501 tests passed, build ok, E2E 284 passed, 6 skipped); two earlier full runs each had one unrelated timing flake (`auth-csrf.spec.ts:469` desktop, `t37.spec.ts:403` mobile-320), each green on rerun.
  - UNVERIFIED and open: categories for "in transit" and "returning to sender" (Order Status Reference Sheet not read; they arrive raw); `lastStatusChange` and `statusCategory` on the single-order read; whether Mengantar keeps the `?h=` query string of the webhook address; retention classes for webhook events and status history named, purge not built; Webhook Secrets not covered by the ring re-seal job; sandbox origin. Deviations and collisions (0020, D-35, SC-34, JOB-37) in the track report.

### T-116 — Seller terms, notices and privacy statements for the seller-owned model
- Status: Done 2026-11-23: merged through pull request #21 (CI run 45134272388: DB 83 files / 1565 tests, E2E 301 passed / 6 skipped, image ok); migration `0024`; independent review (`agy`): APPROVE (minors fixed); mutations, populated-copy proof and evidence in [`docs/tracks/t116-seller-terms.md`](tracks/t116-seller-terms.md); texts stay marked as draft until adviser review is recorded (gates T-105 and T-106 production switches)
- Follow-up 2026-12-15 (`task/t116-terms-console-form`): the Owner console form the track report left open. `/admin/settings` (SA-34, `settings.manage`) shows the current version and its review state, records the adviser review (name, date, note) and publishes a new version through the audited `recordSellerTermsReview` and `publishSellerTermsVersion`; the review no longer needs hand-run code. Publishing a text identical to the current version is refused (`terms_unchanged`; line breaks are normalised first, since a form posts CRLF): the form starts from the current text and a republish would only ask every store to accept again. The form carries the version it was opened on (`baseVersion`): a publish in between is refused (`terms_version_stale`), and a review is recorded for the current version only. Tests: `test/t116-seller-terms.test.ts` (CRLF and identical republish refused, stale form and stale review refused, console read gated), `e2e/t116-console.spec.ts` (review clears the seller's draft badge; a new version is a draft and asks for acceptance; identical text refused); five mutation checks in `docs/tracks/t116-seller-terms.md`. Not done: a pending production-ON approval does not name the terms version it was granted under (it is executable again once a newer version is reviewed); a failed server-side publish (stale CSRF token, stale version) does not keep the operator's edited text.
- Primary requirement: PR-27
- Constraints: ADR-0013 section 8 (financial role, shipping money) and its D-33 table; ADR-0015 decision 8; ADR-0016 decision 23; D-33 item 3 (working position, not a legal conclusion; Q-11 stays open); 13-COMPLIANCE-PRIVACY; no statement promises custody, guarantee or reconciliation that Bukalaris does not perform; texts are Indonesian UI copy, rendered as text
- Dependencies: T-104, T-107
- Risk Level: R3
- Allowed Paths: a seller-terms module and schema file under `packages/db/src/platform/` (versioned text and acceptance record), `apps/web/src/app/(seller)/seller/{settings,privacy,payments,shipping}/**` (notices only), `apps/web/src/app/(checkout)/**` and `(public-services)/o/**` (payee notice only), new migration, isolation registry, ARCH-5 rows, `docs/13-COMPLIANCE-PRIVACY.md`, `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, tests and E2E specs, `docs/evidence/**`
- Done when: one versioned seller-terms text exists and a store's owner accepts it before a provider key or bank account can be saved; the acceptance stores version, user and time and is append-only. The text states: buyer payments and COD cash go to the seller's own accounts and never pass through Bukalaris; Bukalaris keeps a written record of platform transactions and reconciles no external account; shipping money is settled between the seller and Mengantar; the seller is responsible for its provider accounts and for buyer data held there; a redaction in Bukalaris does not reach a provider's copy; the seller holds the right to sell any digital content it lists. The seller privacy screen (SC-24) shows the provider-copy notice beside the redaction action. Checkout and the order-status page name the store as the party receiving the payment. A new terms version asks for acceptance again and blocks nothing already running. The adviser review is recorded (name, date, version) before the production switch of T-105 or T-106 is turned on; without it the texts stay marked as draft. Tests: saving a key or bank account without acceptance is refused on the server; store A's acceptance does not satisfy store B; an acceptance cannot be edited or deleted; the notices render at 320 px and desktop. Mutation check: allow a key save without acceptance; a named test fails.

### T-117 — Seller setup guide and readiness checklist for provider accounts
- Status: Done (2026-11-25; squash-merged to `main` as `ebbf546` through pull request #28; CI run 45584640216 green: system map ok, DB 86 files / 1585 tests, E2E 309 passed / 6 skipped, `image` ok; independent review CHANGES REQUIRED, every finding fixed and proven by mutation; track report [`docs/tracks/t117-setup-checklist.md`](tracks/t117-setup-checklist.md)). Local only
- Notes: scope extension approved by the owner on 2026-11-23 and recorded as D-37: migration `0027`, `packages/db/src/{ledger/boundary.ts,seller/commerce/catalog.ts,payments/setup-checklist.ts,index.ts,schema.ts,seed.ts,demo/seed-demo.ts}` and the test fixtures, beyond the Allowed Paths below
- Primary requirement: PR-27
- Constraints: ADR-0013 decisions 12 to 14, 36, 41 and 43; D-31 owner answer 4 (the AutoLaris payment-only profile is requested by hand per seller; the seller enters the received key); ADR-0016 decision 21; the checklist reads the readiness functions of T-104 and never keeps its own state; AGENTS.md UI rules; no step shows or asks for a key outside the T-104 forms
- Dependencies: T-104, T-105, T-106, T-113, T-115
- Risk Level: R2
- Allowed Paths: `apps/web/src/app/(seller)/seller/{page.tsx,_dashboard,settings,shipping,payments}/**`, `apps/web/src/components/**`, `docs/RUNBOOK.md` (operator procedure), `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, ARCH-5 rows, E2E specs, `docs/evidence/**`
- Done when: Seller Admin shows one checklist with the state of each step taken from the readiness functions: open a new Mengantar account used only for this store, enter its key, register the pickup address, set the Bukalaris webhook address in Mengantar and enter the Webhook Secret; ask Bukalaris for the AutoLaris payment-only profile and enter the received key; list a bank account for bank transfer; accept the seller terms (T-116). Each step links to its screen and states what stays blocked until it is done (physical products, QRIS/VA, COD, digital products). `docs/RUNBOOK.md` gains the operator procedure for an AutoLaris profile request: who asks AutoLaris, what is sent, how the key reaches the seller without passing through chat or e-mail in clear text, and how the request is recorded. Tests: the checklist equals the readiness functions for every combination in a table test; a store with no step done can activate nothing. E2E at 320 px and desktop from an empty store to the first activatable product. Rendered evidence under `docs/evidence/`.

### T-118 — Review removal of the unused platform-managed money and Partner code (deferred)
- Status: Planned (Deferred; D-31 OPEN-P1 and ADR-0013 decision 4: reviewed after the pilot; do not start before the entry criteria hold). The Partner client, registration and recovery are already gone (T-240, D-134); what is left is the platform-held money and its tables.
- Primary requirement: PR-23
- Constraints: ADR-0006 and ADR-0007 stay as records; append-only migrations (no table is dropped without its own expand-contract plan and owner approval); subscription billing on the platform account (T-50) is not part of the removal
- Dependencies: T-107
- Risk Level: R4
- Entry criteria: the pilot on `seller_owned` accounts has run; the owner decides whether a platform-held mode will ever return.
- Done when: an inventory lists every module, table, route, job and Owner console page that only serves `partner_managed`, `platform_master`, the seller ledger, payouts, COD reconciliation and platform refunds (T-37, T-48), each with a verdict (keep, remove, keep dormant) and its callers. The owner decides per group. Only then are removal tasks created, one per bounded context, each with its own migration plan. This task removes nothing itself.

### T-119 — Member area: buyer member dashboard and seller membership management (deferred)
- Status: Planned (Deferred; ADR-0016 section 7; not scheduled; do not start before the entry criteria hold; specification only)
- Primary requirement: PR-32
- Constraints: ADR-0016 decisions 25 to 28; direction of D-31 OPEN-G7 (existing buyer portal with a per-store view and the platform buyer identity, ADR-0010) and OPEN-G8 (fixed provider allow-list, never a frame address typed by a seller); grants stay the single source of access; tenant isolation per store
- Dependencies: T-112, T-58
- Risk Level: R4
- Entry criteria: the owner schedules the member area; a new ADR decides where it lives, who signs in and which video and webinar providers may be embedded; the content-security policy change for frames is reviewed.
- Done when: defined by that ADR. Until then the reserved folders and paths of T-112 stay empty and answer `404` on every host, and the reserved access-item types `video_embed` and `live_session` stay refused.

### T-120 — Affiliate payment complaints with uploaded proof (deferred)
- Status: Planned (Deferred; D-32 item 2, owner 2026-11-15: a transaction proof is uploaded only later, in a complaint or ticket about a disputed payment; not designed)
- Primary requirement: PR-28
- Constraints: ADR-0015 decisions 5 and 6; the payment record itself stays typed bank data without a file; any upload reuses the private store and rules of ADR-0013 decision 39; Bukalaris judges no dispute and moves no money
- Dependencies: T-109, T-110, T-113
- Risk Level: R3
- Entry criteria: the seller-run programme has run in a pilot and disputes occur; the owner decides who handles a complaint (seller and affiliate only, or with the Owner console) and how long proofs are kept.
- Done when: defined after the entry criteria. Until then a disputed payment stays a state on the shared statement (T-109) with no file.

### T-121 — Affiliate earnings statement and affiliate tax identity (deferred)
- Status: Planned (Deferred; C-A5, D-32: not in the first release; the affiliate part of PR-31 waits)
- Primary requirement: PR-31
- Constraints: ADR-0015 decision 9 (Bukalaris pays no commission and withholds nothing); ADR-0012; not tax advice; no tax identity is collected from an affiliate before this task is un-deferred
- Dependencies: T-109, T-71
- Risk Level: R3
- Entry criteria: a tax adviser states whether Bukalaris, as a record keeper that pays nothing, should issue any statement to an affiliate, and what the seller as payer needs; the owner accepts the answer.
- Done when: defined after the entry criteria.

### T-122 — Precision pass on root, operations and specification documents (review 2026-11-14)
- Status: Done 2026-11-16 (documents and `.env.example` only; checked against the files at `2b4d0a4`; merged to `main` as `a78010c` through pull request #2). What remains is owner-gated and stays with the owner and T-86 (see F-15 below).
- Primary requirement: PR-14
- Risk Level: R0
- Source: [precision review 2026-11-14](reviews/2026-11-14-carbon-docs-vs-code-precision-review.md), findings F-02 and F-04 to F-17; F-01 and F-03 were re-checked only, F-18 needs no document change.
- Notes: placed at the end of the file; it is a documentation pass, not part of the direction-change build order above and not a Planned specification.
- Constraints: no application code, test, migration, CI or script change; historical records (`BUILD-LOG.md`, `docs/tracks/`, `docs/research/`, `docs/reviews/`, `docs/archive/`) get dated notes, not rewrites; no ADR or `PR-*` disposition; DOM-1 and the DOM-5 host table of doc 08 and the domain variables of `DEPLOY-COOLIFY.md` unchanged.
- Dependencies: None
- Allowed Paths: `.env.example`, `AGENTS.md`, `docs/02-PRD.md` (Status row), `docs/04-SYSTEM-ARCHITECTURE.md`, `docs/08-DOMAIN-ROUTING.md` (DOM-5 and DOM-6 Status bullets), `docs/09-API-SPECIFICATION.md`, `docs/13-COMPLIANCE-PRIVACY.md`, `docs/16-OBSERVABILITY-RATE-LIMITING.md`, `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, `docs/adr/ADR-0005-database-tenant-isolation-rls.md`, `docs/adr/ADR-0008-platform-architecture-and-routing.md` (status lines), `docs/DEMO.md`, `docs/DEPLOY-COOLIFY.md`, `docs/README.md`, `docs/RUNBOOK.md`, `docs/TASKS.md` (not the open-task index and not T-100 to T-121), `docs/tracks/t82-session-csrf.md` and `docs/tracks/audit-partial.md` (dated notes only)
- Done when: every finding is re-checked against the current files and either fixed in the document that states it, recorded as already resolved, or listed as owner-gated; `python3 docs/check-spec.py` and `node scripts/check-system-map.mjs` pass; every relative link in a changed Markdown file resolves; `git status` shows only the allowed paths.
- Outcome 2026-11-16:
  - F-01 already resolved by T-100 (`2b4d0a4`: `verify` timeout 60 min, traces uploaded on `failure() || cancelled()`, header comment rewritten in `.github/workflows/ci.yml`); not touched here; the green-run item stays with T-100.
  - F-02 fixed: `.env.example` connects `DATABASE_URL` as `bukalaris_app` and adds `PLATFORM_DATABASE_URL` and `MIGRATION_DATABASE_URL` (local password = role name, `packages/db/docker/05-roles.sql`); `TEST_DATABASE_URL`/`E2E_DATABASE_URL` stay the compose superuser on purpose (`packages/db/src/local-roles.ts`). Consumers checked: `migrate.ts:6`, `bootstrap-console.ts:10`, `demo/seed-demo.ts:511`, `scripts/db-roles.sh:14` (owner); `seed.ts:20`, `worker.ts:38`, `cleanup.ts:14`, `apps/web/src/lib/console-gate.ts:21`, `scripts/verify-ledger.ts:6` (platform); `scripts/db-backup.sh` reads only the database name. `MAIL_MODE` not added: it defaults to `local` outside production (`platform/mail-transport.ts:21`) and Playwright sets it itself.
  - F-03 already resolved by `a7e5601`: `STATUS.md` holds one current state; the contradictory sections moved unchanged to `docs/archive/STATUS-history-2026-11-05.md`.
  - F-04 fixed in `docs/08-DOMAIN-ROUTING.md`: DOM-5 Status (`/r/<token>` served since T-52, WWW redirect through HTTP-33, the D-25 `421` refusal) and DOM-6 Status (session-, MFA-challenge- and cart-bound CSRF tokens of T-82, `GET /api/auth/csrf-token`, `x-bl-csrf`; `apps/web/src/lib/auth-csrf*.ts`, `api/auth/[...all]/route.ts`).
  - F-05 fixed in `docs/16-OBSERVABILITY-RATE-LIMITING.md`: sign-in limits on the shared Postgres counter (T-83, `platform/rate-limit.ts`), checkout row paths, `CLIENT_IP_HEADER` and phone fingerprints (T-57), feeds and ops paths, one row for the other implemented limits, the inbound-callback row, the shared-limiter and register status sentences, the raw-phone sentence.
  - F-06 fixed in `docs/04-SYSTEM-ARCHITECTURE.md`: migrations `0000…0017` (schema line and JOB-03), HTTP-01 (T-82, T-83), HTTP-33 (T-95, accepted), JOB-01 (T-84 proof), SA-03 capabilities (`console-routes.ts:12-13`), SA-18 unwired rules (`RISK_RULES`), SA-35 (per-account health is on SA-07), the T-70 retirement sentence and a dated note on the T-51 planning paragraph; `map:check` passes.
  - F-07 fixed in `AGENTS.md`: auth surfaces (`seller`, `local`; `apps/web/src/lib/auth.ts:25`), every context folder under `packages/db/src/`, five roles and the Owner console naming, the omitted scripts (`db:seed:demo`, `verify:ledger`, `db:backup`, `db:restore-rehearsal`, `bootstrap:console`), `packages/db/src/platform/scoped.ts`.
  - F-08 fixed in `docs/DEPLOY-COOLIFY.md`: `seller` surface, `shipping/mengantar/` paths, the four "Not in `.env.example` yet" notes (placeholders since T-47), Planned table deduplicated (delivered rows moved or removed; `AUTH_SECRET_*` and the T-68 issue limits added to the build table), "Secrets in production" stated as a requirement with the verified gaps (`ops/jobs/notify.ts:60`, `ops/accounts-governance.ts:39`), key-loss sentence (sellers never enter a Mengantar key; SA-07 recovery, `shipping/accounts.ts:94`), client-IP topology chosen by D-23, T-70 commit `14772b1`, `BETTER_AUTH_SECRET` row. No domain variable added or renamed.
  - F-09 fixed in `docs/RUNBOOK.md`: root scripts, worktree pointer, `platform/tenant.ts`, `pnpm verify` order and durations, `verify:docker` registry comparison (`scripts/verify-docker.sh:58-60`), CI note, rotation of `BETTER_AUTH_SECRET` (per-surface secrets `auth.ts:53-59`, cart CSRF key `auth-csrf.ts:75`, TOTP and backup-code encryption read from the Better Auth 1.7.7 source, not reproduced by a test), checklist pointer to the M3 variables table.
  - F-10 fixed in `docs/DEMO.md`: landing page, feed token and booked fake shipment listed under "What exists" (`demo/seed-demo.ts:306-317,393-398,419`); only the privacy request remains unseeded; subscription screens real since T-50 (SC-28, SC-29, SA-09, SA-10).
  - F-11 fixed in `docs/09-API-SPECIFICATION.md`: eleven `x-implemented` operations, `requestShipment` as the `bookShipmentAction` server action, `catalog_id` drift recorded as fixed (only `mobile-480` remains, `openapi.yaml:4706,5758`), operational handlers HTTP-15 to HTTP-17, HTTP-23, HTTP-27, HTTP-32, HTTP-33 added.
  - F-12 fixed by a dated note at the top of `docs/tracks/t82-session-csrf.md` (final state, `cc151b0`, T-95 and T-97, external evidence paths). No new track reports for T-83 to T-85 or T-95 to T-99: their blocks above keep self-contained mutation and review outcomes.
  - F-13 fixed: T-2 and T-9 registry counts (131 tables, 96 definer entries, the same at `302cfa4`), T-11 test reference (`test/t52-affiliate.test.ts` does not exist), T-9 and T-17 closed items (T-82, T-83); dated note in `docs/tracks/audit-partial.md`.
  - F-14 fixed: the Status lines of T-37, T-45 to T-52, T-57, T-59 to T-63, T-65, T-68, T-70, T-73 and T-74 name `302cfa4` or `14772b1`; T-80 `dd7511e`, T-81 `283f322`, T-82 `cc151b0`, T-83 `e6ffd7c` (each an ancestor of `origin/main`, `git merge-base --is-ancestor`); the concatenated typos of the T-82 Status line; the M3 chains paragraph on Proposed blocks. Kept as history: the M1 evidence "no commit exists yet" and the Goal Mode ledger's "working tree" wave results.
  - F-15 partly fixed (facts only): `docs/02-PRD.md` Status row, ADR-0005 status line and amendment status (expand step in `0011`, `302cfa4`; contract step not applied), ADR-0008 status line (`14772b1`; `affiliate/` and `buyer/` contexts exist, their routes do not). Owner-gated and left open: ADR-0001..0003 disposition, `PR-*` Proposed → Accepted flips, owner acceptance of T-73, the ADR-0007 file-name note (T-86).
  - F-16 fixed in `docs/README.md`: status legend (Done locally, Delivered locally and its slice forms), counts as of 2026-11-16, T-57 no longer grouped as Owner console governance, the requirement list detached from "remain to build", task range of ADR-0013 to ADR-0016; the `D-1..D-33` range was already corrected by `a7e5601`.
  - F-17 fixed: `docs/13-COMPLIANCE-PRIVACY.md` (`seller/commerce/privacy.ts`), `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md` (`(operator)/admin/layout.tsx`, `ops/console-routes.ts`); T-21, T-39, T-41 and T-49 annotated with their post-T-51 paths, T-39's `.env.example` gap marked closed by T-47.
  - F-18 no document change: working-tree hygiene of the main checkout is reported to the owner, not recorded here.



### T-123 — Diagnose the intermittent no-JS add-to-cart timeout in `auth-csrf.spec.ts:123`
- Status: Done (2026-12-01; PR #4, #12, #32, and #37 merged as `f33faa8`, CI run `46628786943` green: `verify` 47m05s, `image` 1m50s): all CI-evidenced intermittents proven from traces/source and fixed in the test harness (zero application code changes, zero retries or flaky labels). The lone untraced 2026-11-16 unlocked local `content.spec.ts:44` settings-save timeout (1.4 min CPU starvation vs 8.7 s normal) never recurred across 30+ full CI runs or local repeated runs (`trace: "retain-on-failure"` stays on if it ever recurs).
- Primary requirement: PR-14
- Risk Level: R2
- Allowed Paths: `apps/web/e2e/auth-csrf.spec.ts`, `apps/web/e2e/helpers.ts`; application files only for an evidenced root cause
- Finding: CI run 43740385003 attempt 1 on `main` (`2b4d0a4`): "T82 anonymous cart native forms reject forged tokens and accept the current cart binding" [desktop] hit the 90 s test timeout. The page snapshot shows the product page with the "Tambah ke keranjang" button: the JavaScript-free form submit never navigated. No server error was logged; 260 tests passed. The same test passed at mobile-320 in that run, in pull request #1 (run 43709386002), in two local full runs and in 8 local repetitions of the spec on desktop (88/88). The spec sets `trace: "off"` because it handles CSRF and session values, so no trace exists.
- Done when: the hang is reproduced or its cause is shown from evidence (for example a bounded per-step timeout with a server-side request log, or a trace mode that redacts bodies and headers); the root cause is fixed or, if it is in the test harness, the harness is corrected; no retry or flaky label without that evidence.
- Outcome 2026-11-16:
  - Same symptom seen three times: a form submit that never takes effect. (1) `auth-csrf.spec.ts:123` [desktop], CI run 43740385003 attempt 1 (above). (2) `t68.spec.ts:22` [desktop], CI run 43752508707 on `main` (`74d3e76`, a documentation-only commit): "triaged" never appeared. (3) `content.spec.ts:44` [desktop] in a local T-104 run: "Tersimpan." never appeared after the settings save; passed on re-run.
  - (2) explained from its CI trace: the "Simpan penugasan" server action POST was answered, the test then selected the status and pressed Enter on "Simpan status", and no second POST was ever sent. The test's check after the first submit (`toHaveValue` of the field it had just typed) passes at once, so nothing waited for the first action. Deterministic reproduction (temporary harness, not committed): hold the assignment response until "Simpan status" has focus, release it, wait for its `?saved=assignment` redirect, then press Enter: the test fails with the same "triaged" error. Fix in `apps/web/e2e/t68.spec.ts`: wait for `?saved=assignment` before the next form; with the assignment response delayed by 1.5 s the fixed test passes. This is a test-order race, not an application defect: a person cannot press a button whose page is being replaced.
  - (4) `auth-csrf.spec.ts:307` [mobile-320], CI run 43766765394 (this task's pull request): the no-JS "Tambah ke keranjang" click waited 90 s because Playwright saw the button as "element is not stable" on every attempt (its box kept moving), with JavaScript disabled. This is very likely what happened in (1) too: the page stayed on the product page because the click never ran. Unproven hypothesis: a layout oscillation on the product page (for example a scrollbar appearing and disappearing across a container-query breakpoint such as `@3xl:`), which depends on how much content earlier specs left on the seeded product. Next step: when the click is stuck, sample the button's box over a few frames and the document width and scrollbar state, and save a screenshot.
  - (5) `packages/db/test/notify.test.ts` "signed status link …", CI run 43769182429: the tamper case replaced the first character of the signature with "A" or "B" chosen by the LAST character, so whenever the first character already was that letter the signature stayed valid (about 1 run in 64). Fixed: the choice now looks at the first character.
  - (1) and (3) have no trace (`auth-csrf.spec.ts` turns traces off; (3) was a local run). Left open: next time, keep the trace of `content.spec.ts`, and give `auth-csrf.spec.ts` a body- and header-free diagnostic (request log of the click) before guessing.
- Outcome 2026-11-16 (second pass, branch `task/t123-nojs-submit`):
  - (6) `auth-csrf.spec.ts:307` [desktop], CI run 43818833234 attempt 1 (pull request #10): in the `add` helper (`javaScriptEnabled: false`), after `getByLabel("Jumlah").fill("7")`, the "Tambah ke keranjang" click logged `attempting click action`, `2 × waiting for element to be visible, enabled and stable` / `element is not stable`, `retrying click action`, `waiting 20ms`, and then nothing until the 90 s test timeout: only two stability checks in about 88 s, so the click was stuck inside Playwright's own retry, not waiting on the server.
  - Cause, proven: in the installed Playwright 1.63.0 (`playwright-core/lib/coreBundle.js`, `_retryAction`) a pointer action that finds its target "not stable" retries after waits of 0, 20, 100, 100, 500 ms, and each non-zero wait is a `setTimeout` evaluated in Playwright's isolated utility world of the page. With JavaScript disabled, Chromium never runs `setTimeout` callbacks there, while `requestAnimationFrame` callbacks (which the stability check itself uses) still run. Measured over CDP in an isolated world of a JS-disabled page: `setTimeout(20)` and `setTimeout(0)` never fired within 3 s, `requestAnimationFrame` fired; with JS enabled all three fired. So in a JS-disabled context any click whose target is "not stable" on the first two checks hangs for ever at "waiting 20ms". Reproduced: (a) a standalone page with a CSS-animated button gives exactly the CI call log with JS disabled and stops there, while with JS enabled the same click keeps retrying (20 ms, 100 ms, ... waits); (b) a temporary spec (not committed) on the real product page, the button made permanently unstable by a CSSOM-inserted animation, JS disabled: `click()` timed out at 10 s with the CI call log word for word (4/4, desktop and mobile-320), focus plus Enter added 7 to the cart in 112 to 158 ms (4/4).
  - Inferred, not proven: (1) and (4) are the same hang (same JS-disabled add-to-cart, same "element is not stable" in (4), the page stayed on the product page in (1)). What made the real button move for two checks in CI is unknown: no smooth scrolling exists in the app; the shadcn button has `transition-all`. It no longer matters for the suite, because the fixed path never waits for stability.
  - Fix (test harness; no application change): `apps/web/e2e/helpers.ts` `activateNoJs(target)` = `target.press("Enter")`. Per the installed `Locator.press` documentation it focuses the element and presses the key, with no actionability wait (the source path is `_press` → focus → keyboard, outside `_retryAction`); keyboard activation of a submit button submits its form with that button as the submitter (checked: the POST body carried the pressed button's `name=value`, not the other button's), and Enter on a focused link follows it. Every activation of a button or link in a `javaScriptEnabled: false` context now uses it: `auth-csrf.spec.ts` (contexts at lines 10, 55, 124 and the `add` helper at 314, including its first-product link), `host-mode-two-root.spec.ts` (context at 485) and `host-mode.spec.ts` (context at 451); `chooseDestination` takes an optional `activate` argument, passed only by those two no-JS host-mode tests. Clicks in JS-enabled contexts are unchanged (their retry timers fire). `t82-callers.spec.ts` (49, 113) and `host-mode.spec.ts` (393) needed no change: their no-JS pages only read forms; the posts go through `request`.
  - Deviation: `host-mode.spec.ts` and `host-mode-two-root.spec.ts` are outside this task's Allowed Paths; changed for the same root cause.
  - Verification (worktree, CI placeholder env from `.github/workflows/ci.yml`, own databases `bukalaris_t123b*`, `E2E_PORT=4200`, all under `heavy-run --lock bukalaris-env`): `pnpm install --frozen-lockfile`, `pnpm lint` (exit 0), `pnpm typecheck` (exit 0), `pnpm build` (exit 0); `pnpm --filter @bukalaris/web e2e e2e/auth-csrf.spec.ts --project mobile-320 --project desktop --repeat-each 5`: 110 passed (11 tests x 2 projects x 5); `... e2e/host-mode.spec.ts e2e/host-mode-two-root.spec.ts --project host-mode --repeat-each 3`: 84 passed; the temporary reproduction spec above: 8 passed (4 hangs shown, 4 fixed-path submits), then deleted. No retry and no flaky label added.

- Outcome 2026-11-25 (`checkout2.spec.ts:150`, "order submission is rate limited per cart", the "form reset under load" intermittent recorded by T-106 and T-107): root cause proven, test harness only. `LIMITS.orderCart` is 5 per fixed 60 s window aligned to the clock minute (`platform/rate-limit.ts`, `floor(epoch / 60)`); the test sends six submits in up to ~8 s, so a burst that crosses a minute boundary puts the sixth submit in a fresh window and the order is placed (CI run 45610573281 on pull request #31: test 12:37:58 → 12:38:05, the field held "Budi Santoso" and then the page left the form). Reproduced deterministically by starting the burst at second 59.3: same error at the sixth submit; with the fix (wait for the next window when fewer than 25 s are left) the same forced start passes at desktop and mobile-320. The application behaves as specified. Fix on `task/t123-rate-window` (PR #32, merged as `b54a496`).
- Outcome 2026-12-01 (PR #37, squash-merged as `f33faa8`, CI run `46628786943` green: `verify` 47m05s, `image` 1m50s; test harness only, zero production changes):
  - (7) `t57.spec.ts:111` [desktop], CI run `46605630645` (`08:59:33.014Z`): returned `"Terlalu banyak percobaan. Coba lagi dalam 27 detik."` (exact seconds left in the 600 s window `08:50:00Z`–`09:00:00Z`). All 312+ E2E tests share one loopback IP (`127.0.0.1`) and one `*_e2e` DB; cumulative checkouts across 27+ specs crossed `LIMITS.orderIp` (`60 / 600 s`). Fix: `apps/web/e2e/helpers.ts` exports a Playwright `test` fixture (worker-scoped Postgres client closed on teardown + auto per-test reset) clearing only cross-test loopback-IP storefront/checkout buckets (`order:ip:%`, `cart:ip:%`, `seller-area:ip:%`, `seller-quote:ip:%`, `capture:ip:%`, `resume:ip:%`, `pay-recheck:ip:%`, `proof:ip:%`, `access-open:ip:%`, `voucher:%:ip:%`) while leaving `auth:*`, `autolaris-cb:*`, `aff-*`, `stepup:*`, `order:cart:*`, `order:phone:*` untouched and keeping every limiter active inside each test; unified across all 57 E2E specs so Playwright keeps one alphabetical worker.
  - (8) `t37.spec.ts:186,274` [desktop], CI run `46605630645`: `code(secret, -1)` was filled at `08:56:29.992Z` (8 ms before a 30 s tick) and verified at `08:56:30.083Z`, becoming step `-2` outside Better Auth's `±1` tolerance (`@better-auth/utils@0.5.0/dist/otp.mjs` `verifyTOTP`, no replay cache). Reproduced deterministically in Node (`stepMinus1: false, step0: true, stepPlus1: true`). Fix: restricted `code(secret, step: 0 | 1)` in `t37.spec.ts` (≥ 30 s / ≥ 60 s remaining validity).
  - (9) Three ordering/pagination/rate-limit assumptions exposed by PR #37 attempt 1 (`46620118392`): `content.spec.ts:65` assumed at most 2 images on `Kaos Katun Basic` (only clicked "Naikkan" once; fixed to loop until index 0, proven `18/18` under `--repeat-each 3`); `t48.spec.ts:186` only inspected page 1 of SA-07's 100-row paginated `store_shipping_account` table (fixed to follow `"Akun berikutnya"` across pages); `helpers.ts` `enrolTotpViaApi` did not wait out Better Auth's `3 / 10 s` `/two-factor/*` 429 (unlike `login` and `submitTotp`; fixed with `postTwoFactor` 11 s backoff and fresh `totp(secret)` recomputation, proven `18/18` on `t48`+`t62`+`t63`).
  - (3) The lone 2026-11-16 unlocked local `content.spec.ts:44` settings-save timeout (1.4 min CPU contention, no trace) never recurred across 30+ full CI runs or local repeats; `trace: "retain-on-failure"` remains enabled.
### T-124 — Check whether `BETTER_AUTH_SECRETS` can override the per-surface auth secrets
- Status: Done (2026-11-16; merged to `main` through pull request #5, CI green): risk confirmed from the library source, guard added and proven by mutation
- Primary requirement: PR-14
- Risk Level: R3
- Allowed Paths: `apps/web/src/lib/auth.ts`, a test under `packages/db/test/` or `apps/web/e2e/`, `docs/DEPLOY-COOLIFY.md`, `docs/RUNBOOK.md`
- Finding: Better Auth may read `BETTER_AUTH_SECRETS` before the `secret` option that `apps/web/src/lib/auth.ts` sets per surface (T-70, D-21). If so, setting that variable in an environment would give every surface the same secret and undo the per-surface separation.
- Done when: a test sets `BETTER_AUTH_SECRETS` and shows whether two surfaces then share a secret; if they do, the app refuses to start with it set (or ignores it) and DEPLOY-COOLIFY and RUNBOOK say so; mutation check: remove the guard, a named test fails.
- Outcome 2026-11-16:
  - Confirmed in the installed Better Auth 1.7.7: `context/create-context.mjs` takes `options.secrets ?? parseSecretsEnv(env.BETTER_AUTH_SECRETS)` and, when present, signs and encrypts with its first entry; the per-surface `secret` option is then only the legacy fallback. With the variable set every surface would share one secret.
  - `apps/web/src/lib/auth.ts` `createAuth` refuses to build any surface while `BETTER_AUTH_SECRETS` is set (fail closed); `docs/DEPLOY-COOLIFY.md` says never to set it.
  - Test: `apps/web/e2e/host-mode-t124-secrets.spec.ts` starts a production server with the variable set (own port, `E2E_PORT + 5`): no surface (`owner`, `app`, `affiliate`, `buyer`) signs in or issues a session cookie. Mutation (guard removed, rebuilt): the test fails with status 200 instead of >= 500. With the guard: the spec and the host-mode project pass (17/17); lint and typecheck pass.
  - Deviation: the test is an E2E spec rather than a unit test, because `auth.ts` is a server-only module of the web app and only `packages/db` has unit tests.
### T-125 — Keep the E2E browser away from the real pixel provider hosts
- Status: Done (2026-11-16; merged to `main` as `cacb98d` and `cbe2379` through pull request #11, CI green)
- Primary requirement: PR-14
- Risk Level: R1
- Allowed Paths: `apps/web/playwright.config.ts`, `apps/web/e2e/**`, `docs/TASKS.md`
- Finding: the T-106 integration run (2026-11-16) failed `[host-mode] host-mode-two-root.spec.ts:183` on a CSP violation `connect-src https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6`. `signals.spec.ts` enables TikTok and Meta pixels on `toko-a` in the shared E2E database and fulfils the provider scripts with `page.route` only inside its own pages; every later spec that opens a `toko-a` page loaded the real provider scripts from the internet, whose beacons change without notice. The result depended on the network and on the providers, locally and in CI.
- Done when: the E2E browser cannot resolve the pixel provider hosts (a spec proves it); `signals.spec.ts` (route-fulfilled scripts) and the host-mode specs pass; no application code changes.
- Outcome 2026-11-16:
  - `apps/web/playwright.config.ts`: the E2E browser starts with `--host-resolver-rules` that map the pixel provider domains (and their subdomains) to "not found": `facebook.net`, `facebook.com`, `tiktok.com`, `tiktokw.us`, `googletagmanager.com`, `google.com`, `google.co.id`, `googleadservices.com`, `doubleclick.net`, `google-analytics.com`. `page.route` runs before name resolution, so `signals.spec.ts` keeps its fulfilled scripts.
  - Test `apps/web/e2e/t125-third-party.spec.ts`: a page fetch to four provider URLs (including the TikTok IPv6 beacon that broke the run) fails, and a route-fulfilled script still loads.
  - Commands (CI-style placeholder env, databases `bukalaris_t125*`, port 4100): `pnpm build`, then `playwright test t125-third-party.spec.ts signals.spec.ts host-mode-two-root.spec.ts security-headers.spec.ts`: 25 passed, 1 skipped. Lint and typecheck pass.
  - Mutation: launch arguments emptied (`args: [] || [...]`): the first T-125 test failed (`https://analytics.tiktok.com/i18n/pixel/events.js` reached); config restored, sha256 matched.
  - CI run 43819879980 (pull request #11) then failed `[desktop] catalog.spec.ts:6`: it asserts no console errors, and with the hosts unresolvable the pixel scripts that `signals.spec.ts` [mobile-320] had switched on for `toko-a` failed to load (`net::ERR_NAME_NOT_RESOLVED`, 6 entries). Root cause, not the resolver rule: `signals.spec.ts` left the pixels on for every later spec. Fix: `signals.spec.ts` `afterAll` switches `toko-a`'s `signal_destination` rows off again (E2E database only); the resolver rule stays as the guard against real network access.
  - After the fix: `playwright test catalog.spec.ts signals.spec.ts t125-third-party.spec.ts host-mode-two-root.spec.ts`: 24 passed (desktop `catalog.spec.ts` runs after mobile-320 `signals.spec.ts`, the CI order). Mutation: `afterAll` disabled: `[desktop] catalog.spec.ts:6` failed with the same `ERR_NAME_NOT_RESOLVED` entries; file restored, sha256 matched.

### T-126 — Pin the AES-GCM tag length and remove the `ORDER_LINK_SECRET` fallback (review 2026-11-23)
- Status: Done 2026-11-23: merged through pull request #16 (CI run 45055233196: DB 79 files / 1511 tests, E2E 291 passed / 4 skipped, image ok; the first run failed `t65-literal-scan.test.ts` on the new `16` in `tax/seal.ts`, now on its allow-list as the GCM tag size)
- Primary requirement: PR-14 (SEC-11, SEC-22)
- Risk Level: R2
- Allowed Paths: `packages/db/src/storefront/signals.ts`, `packages/db/src/tax/seal.ts`, `packages/db/src/ops/jobs/notify.ts`, `packages/db/src/worker.ts`, `apps/web/src/instrumentation.ts`, the tests and test configuration that set the variable (`packages/db/vitest.config.ts`, `apps/web/playwright.config.ts`, `apps/web/e2e/**`, `packages/db/test/**`, `scripts/verify-docker.sh`), `.env.example`, `docs/DEPLOY-COOLIFY.md`, `docs/RUNBOOK.md` (including the image smoke test by hand), `docs/04-SYSTEM-ARCHITECTURE.md`, `docs/TASKS.md`, `BUILD-LOG.md`
- Finding (repository review 2026-11-23): `openToken` (`signals.ts`) and `unsealTaxValue` (`tax/seal.ts`) did not pin the GCM tag length, and Node 24 accepts a truncated tag (DEP0182 warning only); `shipping/credentials.ts` already checks 16 bytes. `ORDER_LINK_SECRET` fell back to `BETTER_AUTH_SECRET` (`notify.ts`), against SEC-22 ("no secret silently falls back to another").
- Done when: a token or tax value with a 4-byte prefix of its real tag is refused; without `ORDER_LINK_SECRET` no link is signed, the worker exits before claiming and names the variable, and a production web server answers no request; each guard removed once makes a named check fail.
- Outcome 2026-11-23:
  - `createDecipheriv(..., { authTagLength: 16 })` in both places. `notify.ts` exports `requireOrderLinkSecret()` without fallback; `worker.ts` calls it after the mail check; `instrumentation.ts` `register` throws in production without the variable (Next 16.4 then answers every request with 500, the process stays up).
  - Tests: `signals.test.ts` "token sealing (SEC-11)" and `t65-tax.test.ts` "a sealed value is bound …" (truncated tag); `notify.test.ts` two SEC-22 tests (no fallback; worker exits non-zero naming the variable); `apps/web/e2e/host-mode-t126-order-link.spec.ts` (production server on `E2E_PORT + 6` without the variable: `/api/health` and `/login` 500). Placeholders added to `vitest.config.ts`, `playwright.config.ts` and both containers of `verify-docker.sh`; the two specs that signed links with the fallback now use `ORDER_LINK_SECRET`.
  - Executed locally (this device has no Docker, so no database): the same assertions as a Node script on the real modules: 4-byte tag refused (signals and tax), unset secret refused with `BETTER_AUTH_SECRET` set; worker run with `NODE_ENV=production`, `MAIL_MODE=local`, no `ORDER_LINK_SECRET`: exit 1, "ORDER_LINK_SECRET is not set"; `pnpm build`, then `server.js` without the variable: `/api/health` 500, with it: 200.
  - Mutations (same script; files restored, `sha256sum -c` OK): `authTagLength` removed → the 4-byte tag opened both values; fallback restored → a link was signed and the worker passed the check to the database step.
  - Independent review after the merge (2026-11-23, Antigravity CLI `agy` via `ai-ask`, read-only, diff and file excerpts attached; Codex and Claude were unavailable: 401 and weekly limit): APPROVE, no weakened check. Low 1 (the "no link is verified" test never called `verifyOrderLink`): fixed in the Records pull request, a link signed with `BETTER_AUTH_SECRET` now makes `verifyOrderLink` throw. Low 2 (a whitespace-only value passes `!s`): left to the SEC-22 start-up check below. Info 3 (`host-mode-two-root.spec.ts` signs with `""` when the variable is missing): kept, the server refuses that link.
  - Left open (both done in T-131, D-61, 2026-12-16): `ACCOUNT_SEARCH_FINGERPRINT_KEY` still falls back to `BETTER_AUTH_SECRET` (`accounts-governance.ts`); start-up rejection of placeholder, short or reused secrets (SEC-22) is not built.

### T-127 — UI slice 1: admin visual foundation and shared shell (D-55)
- Status: Done 2026-12-16 on `task/ui-visual-foundation` (PR #70). The owner approved the visual direction on 2026-12-16.
- Primary requirement: PR-2 (UI-7, UI-8, UI-1)
- Constraints: UI-3, NFR-3 (320 px), UX-22 (capability-filtered navigation), D-55
- Dependencies: T-28, T-62
- Done when: admin tokens decided and recorded with measured contrast; the platform tokens never reach the storefront, landing pages or checkout (before/after proof); one shell for Seller Admin, the Owner console and the Affiliate portal with a sidebar on wide screens and a labelled drawer on narrow ones (Escape closes it, focus returns to the button), a skip link and capability filtering unchanged; the three overviews put what needs action first and show zero, failure and missing data differently; each new invariant broken once fails a named test.
- Outcome 2026-12-16:
  - Direction and tokens: D-55. `scripts/token-contrast.mjs` checks the 19 role pairs for both consoles (exit 0). Comparison of three directions: `docs/evidence/ui-visual/d55-directions.png`.
  - Code: `globals.css` (admin tokens under `:root:has(.admin-ui)`, `.storefront-tokens`, the drawer geometry, one focus outline), `admin-shell.tsx`, `console-nav.tsx` (`ShellNav` popover drawer, `ShellMenuButton`, sidebar `ConsoleNav`), `nav-link.tsx`, `page-header.tsx`, `ui/button.tsx` (outline border uses `--input`), `ui/table.tsx` (sentence-case header on canvas), `report-issue.tsx` (outlined tool button), the three layouts and overviews, the landing-page preview wrapper.
  - Tests: new `e2e/ui-shell.spec.ts` (7 tests); `e2e/helpers.ts` `inMenu` opens the drawer below 64rem; specs that read the navigation on `mobile-320` now open it first (see BUILD-LOG).
  - Verified: `pnpm --filter web typecheck`, `pnpm --filter web lint` and `pnpm map:check` clean; `node scripts/token-contrast.mjs` exit 0. On the final build (mobile-320 + desktop): `ui-shell` 16/16; `accounts`, `ops`, `dashboard`, `t117` 24 passed, 2 skipped. On the first build: `ui ops accounts content t62 t63 t68 capabilities dashboard orders t50 t37 t104 t117 t107 t110` 112 passed, 2 skipped, 2 failed (`accounts.spec.ts:151`, fixed; see BUILD-LOG). Storefront home, product page and checkout: 0 differing pixels against an origin/main build at 320 and 1440 px.
  - Mutations: M1 to M7 and the contrast script each failed a named test or check; the table is in BUILD-LOG.
  - Evidence: `docs/evidence/ui-visual/` (`d55-directions.png`, storefront before/after, seller and Owner console pages at 320/768/1440, drawers at 320/768).
  - Left open: `ui-shell.spec.ts` signs in no affiliate (the portal shell is covered by `t107` and `t110` only); build item 5 is partial (table header, card surface and outline border done; form spacing in shared components and per-page form widths not done); section pages are listed after the section list (UX-22 DOM), and nesting them needs the `t62` "first list holds the groups" assertion changed; the drawer is a non-modal popover (`<dialog>` is the upgrade path); the Owner console top bar takes three rows at 320 px; the setup checklist pushes the numbers below the fold for a new store; the "Ringkasan" section's "Dashboard" page name predates this slice; `scripts/token-contrast.mjs` is not part of `pnpm verify`.
- Follow-up 2026-12-16, UI slice 2 (D-57), on `task/ui-public-identity` (PR #72, stacked on PR #70). The owner approved the look on 2026-12-16:
  - Scope: the public Bukalaris pages wear the D-55 values under `.brand-ui` (`BrandShell`): the platform home `/` (WEB-01) and, through one auth layout `(identity)/layout.tsx`, AU-01 sign-in (TOTP and backup-code steps), AU-02 recovery and reset, AU-04 invitations, AU-05 account security, AU-06 support recovery. No storefront, landing page or checkout renders the class.
  - Done when: the identity pages share one brand layout with a clear `<h1>`, helper text, visible focus, `Notice` states, 24 px targets, 320 px reflow, correct `autocomplete` tokens and paste allowed; `/` is a minimal brand page whose copy comes from `docs/02-PRD.md` with a working "Masuk"; the storefront home and checkout are pixel-identical to PR #70; every new assertion broken once fails a named test.
  - Code: `components/brand-shell.tsx`, `components/notice-message.tsx` (`Notice` renders through it), `(identity)/layout.tsx` (replaces `(identity)/account/layout.tsx`), the AU-01 to AU-06 pages and forms, `(platform)/page.tsx`, `globals.css` (`:root:has(.brand-ui)` on the D-55 block and the focus rule), `scripts/token-contrast.mjs` (wordmark pair, scope guard).
  - Tests: new `e2e/ui-public.spec.ts` (5 tests: WEB-01 and the recovery link; autocomplete and paste on every auth field including the TOTP and backup-code steps; D-55 values on seven public URLs and not on the storefront home, a product page or checkout; the 2 px focus outline; 24 px targets and no horizontal scroll). M1 to M7 and C1 each failed a named test or check (BUILD-LOG).
  - Verified: web typecheck and lint, `pnpm -s map:check`, `node scripts/token-contrast.mjs` (exit 0), `pnpm build`; on the final build `ui-public` 10/10, `accounts t17 auth-csrf security-headers ui-shell` 57 passed and 1 skipped (desktop-only by design), `host-mode` 16/16 on its own project; storefront home and checkout 0 differing pixels against a build of 1c1aada at 320 and 1440 px.
  - Evidence: `docs/evidence/ui-visual/ui2-*.png`: before/after at 320 and 1440 px of `/login`, `/account/recovery`, an invalid `/invite/<token>`, `/account/security` (enrol step) and `/`; the sign-in error state (after only); storefront home and checkout before/after (pixel-identical).
  - Left open: the affiliate sign-in `/affiliate/login` (AF surface) is not an identity page and keeps its own frame; no show-password toggle (web.dev recommends one, but an `aria-label` containing "kata sandi" would also match the `getByLabel("Kata sandi")` sign-in helper every spec uses, so it needs that helper changed first); a pending invitation with the new-account form and the TOTP verify step were not screenshotted; the Bukalaris wordmark is text until a logo exists; `scripts/token-contrast.mjs` is still not part of `pnpm verify`.

### T-128 — Per-user attempt budget for second-factor codes on a signed-in session
- Status: Done 2026-12-16 on `task/t128-mfa-attempt-budget` (D-60). Found by the independent review of the better-auth 1.7.30 upgrade; 1.7.7 behaves the same.
- Primary requirement: AU-05, IAM-9
- Risk Level: R2
- Allowed Paths: `apps/web/src/lib/auth.ts`, `apps/web/src/app/(identity)/account/security/`, the rate-limit helpers in `packages/db/src/platform/`, and their tests.
- Finding: `/two-factor/verify-totp`, `/verify-backup-code` and `/verify-otp` on an existing session are limited only by the per-IP rule: 3 per 10 s. Someone holding a session from before enrolment can keep guessing codes from many addresses.
  - The enrolment page ends the user's other sessions once a code is verified, but it does so from the browser (`security-enrol.tsx` → `/revoke-other-sessions`). A tab closed too early leaves those sessions open.
- Done when:
  - After the budget is used up, failed codes for one user are refused with 429 from any client IP. A test proves it with two IPs set through `CLIENT_IP_HEADER`.
  - The verify hook ends the user's other sessions on the server at enrolment.
  - The enrolment e2e, run with the page's revoke request held back, sees the second device signed out.
- Outcome 2026-12-16 (D-60, `RL-MFA-VERIFY`):
  - The auth `before` hook counts every code checked over HTTP on a signed-in session against `mfa-verify:<userId>`: 5 per 300 s on the shared counter, from any address. Over the budget the request gets 429 `MFA_ATTEMPTS_EXCEEDED` before the code is read.
  - The `after` hook gives a correct code its slot back. At enrolment, where Better Auth replaces the session, it deletes every other session row of the user on the server: one statement, expired rows included, no row limit (`endOtherSessions`).
  - A code checked by a server action (no HTTP request) is refused with `MFA_NOT_ENABLED` while the user's second factor is not on, so a step-up never completes a pending enrolment.
  - The sign-in code step keeps Better Auth's own limits: 5 attempts per challenge, and an account lockout after 10 failures.
  - The enrolment page names the per-user refusal ("Terlalu banyak kode yang salah. Tunggu beberapa menit lalu coba lagi.").
- Tests:
  - `e2e/t17.spec.ts` "T-128". A fresh store owner enables TOTP and sends codes over HTTP from four addresses set through `x-forwarded-for`, so no address reaches the per-address rule:
    - 4 wrong codes, then a correct one (200, refunded);
    - another wrong code still fits (401);
    - the next is refused (429 `MFA_ATTEMPTS_EXCEEDED`);
    - a correct code from a fourth address is refused too.
  - `e2e/accounts.spec.ts`, operator enrolment:
    - setup: 150 expired session rows written first, with a positive control on the count, and the page's `/revoke-other-sessions` request held back;
    - result: after enrolment the second device's session and every stale row are gone.
  - `e2e/t17.spec.ts` "T-128: a seller step-up never completes a pending enrolment". A valid code for a pending secret, sent through the provider-key step-up:
    - the step-up shows its "belum aktif" message;
    - `two_factor_enabled` stays false.
  - D-21 for a live session without a code record stays covered by `capabilities.spec.ts`.
- Mutations, first round (before the review; each caught by a named assertion):
  - The budget never refuses: "the sixth counted code is refused" got 401.
  - No server-side revoke: "the server ended the second device's session at enrolment" got a live session id.
  - No refund: "a wrong code after a correct one still fits" got 429.
- Independent review (2026-12-16, separate agent, read-only): CHANGES NEEDED; after the fixes, APPROVE WITH NOTES.
  - Medium, fixed: the revoke went through Better Auth's `listSessions`, which returns at most 100 rows, so an account with more rows kept its newest sessions. It is now one `DELETE` (`endOtherSessions`).
  - Low, fixed: the revoke ran only for HTTP requests. The re-review traced the root cause: a server action's code check could complete a pending enrolment and replace the session under the running action. Such checks are now refused while MFA is off, and the revoke no longer needs a request.
  - Low, fixed: D-60 said "one budget per user". It now says "over HTTP" and names the three server-action budgets, whose sum is the ceiling.
  - Low, fixed: the budget test could straddle a 5-minute window edge. It now starts well inside a window.
  - Info, fixed: D-60 said the budget is "never skipped". A failed session lookup in the hook skips the count for that request.
  - Re-review notes, all done: a positive control and collision-free ids on the stale-row insert; a test for the server-action path; the page's own revoke called "narrower" in D-60.
- Mutations, second round (one mutant build; each mutation was caught by a named assertion):
  - MR2, the revoke through Better Auth's capped `listSessions`: accounts "the server ended the second device's session at enrolment"; the session was still there.
  - MN, no refusal of a server-action code check while MFA is off: t17 "the step-up names the inactive second factor"; the message did not appear.
  - MF, no refund: t17 "a wrong code after a correct one still fits", 429 instead of 401.
  - Restored and checked with `cmp`.
- Final run, after a clean build: `t17`, `accounts`, `capabilities`, `t110`, `auth-csrf`, `t82-callers` and `t104` on desktop + mobile-320, 54 passed (8.5m). Web typecheck and lint 0.


### T-129 — Decide on the client `trustDevice` flag
- Status: Done 2026-12-16 on `task/t129-no-trusted-devices` (PR #74, landed in the 2026-12-16 batch). The owner chose to remove trusted devices for everyone (D-59). Found by the independent review of the better-auth 1.7.30 upgrade; 1.7.7 behaves the same.
- Primary requirement: AU-05, IAM-9
- Risk Level: R2
- Allowed Paths: `apps/web/src/lib/auth.ts`, `apps/web/src/app/api/auth/`, the identity pages, their tests, and `docs/DECISIONS.md`.
- Finding: Better Auth accepts `trustDevice: true` from the client on `/two-factor/verify-*`. With it, sellers and affiliates skip the code for 30 days on that browser.
  - Operators gain no bypass: a trusted-device sign-in creates a session without a verified code, so D-21 sends `/admin` back to `/login`. That is a loop with no explanation.
- Done when: one of the two is true, and the choice is recorded in `docs/DECISIONS.md`.
  - The auth route strips `trustDevice`. A test shows that a verify request carrying it sets no trust cookie.
  - The owner keeps the flag for sellers and affiliates. Operators then get a clear message instead of the loop.
- Outcome 2026-12-16 (D-59):
  - The `before` hook in `lib/auth.ts` refuses any request whose body asks for `trustDevice`, with 400 `TRUST_DEVICE_DISABLED`. It does so before the endpoint reads the code.
  - Better Auth issues the trust cookie only when the verify body asks for it (`plugins/two-factor/verify-two-factor.mjs`), so no trust cookie can be created, and every sign-in of an account with MFA asks for a code.
  - Our forms never sent the flag. Nothing is deployed, so no trust cookie exists to expire.
  - The Done-when asked the route to strip the flag. It refuses it instead. The owner chose to remove trusted devices for everyone, and our forms never send the flag, so a refusal changes nothing for users, while a client that asks learns that the feature is not offered.
  - Test: `e2e/t17.spec.ts`.
    - A second browser reaches the sign-in code step, the only place Better Auth sets the trust cookie.
    - There, verify-totp with a valid code and `trustDevice: true` gets 400 `TRUST_DEVICE_DISABLED` and sets no trust cookie.
    - The code step then signs in, still without one.
  - Mutation: with the refusal removed, that request set `better-auth.trust_device` (the cookie's name in one-host path mode), and the test failed at "no trust cookie after a request that asks for one".
  - The first version of the test sent a wrong code on a signed-in session. It caught the removal only by the status (401 instead of 400), because Better Auth never sets the cookie on that path; the batch replaced it.
- Review 2026-12-16 (independent agent): APPROVE WITH NOTES.
  - Creation is fully covered: the router takes JSON bodies only, our hook runs before schema validation, and the schemas do not coerce.
  - No legitimate flow sends the flag.
  - Note: at sign-in Better Auth renews an existing trust cookie without reading the body, and skips the code while the cookie's `trust-device-*` row in `verification` exists. No such row can be created any more.
  - Fix: migration `0037_t129_trust_device_rows` deletes any row a database already holds. Proven on a populated copy of the dev database: the trust row is gone; other verification rows and the data stay (BUILD-LOG).

### T-130 — Keep the T82 refusal of repeated cookies working on Next 16.5
- Status: Done 2026-12-16 in `task/deps-minor-2026-12-16` (PR #71), before the Next 16.5.1 upgrade could merge. Found by CI run 49630156553.
- Primary requirement: PR-15 (T-82)
- Risk Level: R2
- Allowed Paths: `apps/web/src/proxy.ts`, `apps/web/src/lib/host-header.ts`, `apps/web/src/lib/auth-csrf.ts`, the E2E specs, `docs/DECISIONS.md`
- Finding: on Next 16.5.1 a server action that carried two identical copies of the session cookie changed the product (T82, `auth-csrf.spec.ts:53`).
  - Route handlers still refused, so only the cookie header that pages and actions read had lost the repeated name.
  - Bisect: Playwright 1.63 and 1.66 both fail on Next 16.5.1; Next 16.4.5, with every other upgrade, passes.
- Done when: T82 passes on Next 16.5.1. Removing the proxy's marking makes it fail.
- Outcome 2026-12-16 (D-58):
  - The proxy passes the repeated cookie names from the raw header in `x-bl-duplicate-cookies`. A list that arrives with the request is kept and extended (review follow-up below).
  - `duplicatedCookie` checks that list as well as the header it reads.
  - Mutation and runs are in BUILD-LOG.
- Review 2026-12-16 (independent agent; a static read of Next 16.5.1, better-auth 1.7.30 and better-call 1.4.6): APPROVE WITH NOTES, with two Low findings. Both are fixed in the 2026-12-16 batch.
  - Internal hops. Next re-enters the proxy for a redirect render or a forwarded action, with a cookie header already merged by name, so the recomputed list came out empty.
    - In production the proxy refuses these hops with 421. In one-host path mode they ran.
    - Fix: the proxy keeps an inbound list and adds the names it finds (`duplicateCookieList` in `lib/host-header.ts`).
    - Test: a third T82 mode, `listed`, sends one copy of each cookie together with the list header, and must be refused.
    - Mutation: with the inbound list ignored, T82 failed at "listed: ambiguous live issuer refused" (200 instead of 403).
  - The cause named in D-58 was a guess (vercel/next.js#100333). The installed code shows the real one: 16.5.1 reads draft mode before every action, and that read builds the request cookies and writes the merged header back. 16.4.5 read it only after the action. D-58 and the code comments are corrected.
  - The review also found the parsers consistent: ours sees every name that better-call, better-auth and Next parse. It over-counts only on malformed input, which refuses only the sender.
- Second review 2026-12-16 (the follow-up above): APPROVE WITH NOTES.
  - No mode sent a repeated cookie together with an unrelated inbound list, so a list that replaced the computed names would have passed. Added the T82 mode `unrelated`.
  - Mutation: with an inbound list replacing the computed names, T82 failed at "unrelated: original seller mutation did not persist".

### T-131 — Production boot guard for secrets (SEC-22)
- Status: Done 2026-12-16 on `task/p2-boot-secret-guard` (D-61), stacked on T-128 (#76).
- Primary requirement: SEC-22 (PR-14)
- Risk Level: R2
- Allowed Paths: `packages/db/src/platform/boot-secrets.ts`, `packages/db/src/index.ts`, `packages/db/src/worker.ts`, `packages/db/src/ops/accounts-governance.ts`, `apps/web/src/instrumentation.ts`, `packages/db/vitest.config.ts`, `apps/web/playwright.config.ts`, `scripts/verify-docker.sh`, the tests, `docs/`
- Finding (docs audit 2026-12-16, P2): only the presence of `ORDER_LINK_SECRET` and the length of `BETTER_AUTH_SECRET` were checked at start, and `ACCOUNT_SEARCH_FINGERPRINT_KEY` fell back to `BETTER_AUTH_SECRET` (left open by T-126).
- Done when:
  - a production worker exits, and a production web server answers every request with 500, when a required secret is missing, or a set secret is short, malformed, shared with another purpose or, outside the loopback harness, a placeholder;
  - the error names the variables and no value;
  - the account-search fingerprint has no fallback;
  - each guard removed once makes a named check fail.
- Outcome 2026-12-16 (D-61):
  - `assertProductionSecrets("web" | "worker")` runs in `instrumentation.ts` `register` and before the worker claims a job; it replaces the separate `ORDER_LINK_SECRET` check in `register`.
  - Required per process, as listed in D-61. Optional secrets are checked when set.
  - The e2e, vitest and image smoke-test environments set the new required values.
  - After the review:
    - `loopbackHarness` (`mail-transport.ts`) replaces `surfaceOriginsAreLoopback` for the guard, local mail and `PROVIDER_CHECK_FAKE`. It needs an explicit origin, loopback origins and loopback host roots.
    - `INTEGRATION_TOKEN_KEY` is required for web and worker; the worker no longer requires the buyer ring.
    - Validator failures are reported by fixed codes.
    - The reuse check trims, reads hex in either case and accepts the integration ring repeating its single key.
    - The marker words add `verify-only` and `not-a-real-secret`.
- Tests:
  - `packages/db/test/sec22-boot-secrets.test.ts`, 11 tests:
    - nothing outside production;
    - a complete distinct set passes;
    - the required lists, pinned as literals, and every required variable of each process, missing;
    - a short text secret;
    - the same secret as text twice, as hex against a ring key, and a per-surface auth secret equal to the base;
    - the same secret as upper-case hex, base64url, and hex with a trailing newline, and a text secret repeated with a newline;
    - the integration ring repeating its single key is allowed;
    - set secrets through the feature validators, reported by fixed codes;
    - a placeholder refused outside the loopback harness and accepted inside. The refused cases: a public origin, no origin set, a public store root, a public platform root. The smoke-test marker words are refused too;
    - the exact list of problem sentences, so no value can appear;
    - only the validators' eleven known codes are reported, anything else as `invalid`;
    - no account-search fallback;
    - the worker exits non-zero naming the missing variable.
  - `e2e/host-mode-t126-order-link.spec.ts` (a production server without `ORDER_LINK_SECRET` answers no request) now proves the web wiring.
  - `t73-mailer` and `t104-provider-accounts`: local mail and the fake provider check refuse a server with no origin set or with a public root.
- Mutations (each caught by a named assertion; files restored and checked with `cmp`):
  - The required check off: "names every required secret that is missing" and the worker test failed.
  - The reuse check off: "refuses one secret used for two purposes" failed.
  - The placeholder check off: "refuses a placeholder outside the loopback harness" failed.
  - The validators off: "checks optional secrets when they are set" failed.
  - The fallback restored: "the account-search fingerprint has its own key and no fallback" failed.
  - The worker call removed: "the worker exits non-zero before claiming a job" failed.
  - The web call removed: `host-mode-t126-order-link` "without ORDER_LINK_SECRET a production server answers no request" got 200 instead of 500.
  - After the review, each in its own run:
    - **Explicit-origin check off:** "no origin set" failed in `sec22` "refuses a placeholder outside the loopback harness…", in `t73` "wave 2 review: local mail in production…" and in `t104` "the fake check never answers in production…".
    - **Root check off:** "a public store root" failed in the same three tests.
    - **Validator message instead of code:** "checks every set secret with the validator its feature uses…" and "names variables and fixed check codes, never a value" failed.
    - **Case-sensitive hex:** "upper-case hex" failed in "refuses one secret used for two purposes…".
    - **No trim:** "hex and a newline" failed in the same test.
    - **No purpose map:** the integration-ring case failed in the same test.
    - **`INTEGRATION_TOKEN_KEY` dropped from the worker list:** "names every required secret that is missing…" failed.
    - **The old marker words:** "refuses a placeholder outside the loopback harness…" failed.
  - After the re-review notes, each in its own run:
    - **Any code-shaped message accepted:** "reports only the validators' known codes, never other text" failed.
    - **Untrimmed text form:** "a text secret and the same text with a newline" failed in "refuses one secret used for two purposes…".
- Runs, first pass:
  - vitest `sec22-boot-secrets`, `t63-accounts` and `notify`: 3 files, 53 tests passed.
  - After a clean build: the nine `host-mode-*` specs, `ops`, `security-headers`, `t63` and `auth-csrf` (desktop, mobile-320, host-mode): 101 passed, 3 skipped (5.4m). The three skips are the desktop-only server-spawning tests on mobile-320.
  - `pnpm verify:docker` exit 0: web health 200, ready 200, healthcheck healthy; worker effect yes, exit 0.
- Runs after the review fixes:
  - vitest `sec22-boot-secrets`, `t73-mailer`, `t104-provider-accounts`, `notify` and `t63-accounts`: 5 files, 89 tests passed.
  - After the re-review notes: `sec22-boot-secrets`, `t73-mailer` and `t104-provider-accounts`, 3 files, 47 tests passed.
  - After a clean build, the e2e subset ran on desktop, mobile-320 and host-mode: 113 passed, 3 skipped (8.7m). The subset was the same specs as the first pass plus `t104`, `t106` and `t106-console`, which use the fake provider check in the loopback harness. The three skips are the desktop-only server-spawning tests on mobile-320.
  - `pnpm verify:docker` exit 0: web health 200, ready 200, healthcheck healthy; worker effect yes, exit 0.
- Independent review (separate agent):
  - First pass: CHANGES NEEDED, six findings, all fixed (see "After the review" above):
    1. Medium: the loopback exemption covered a server with public roots and unset origins.
    2. Medium: the RUNBOOK hand smoke test lacked the new required secrets.
    3. Low-medium: `INTEGRATION_TOKEN_KEY` was required in DEPLOY but optional in code.
    4. Low: test gaps (lists read from the code, validator text unchecked, encodings).
    5. Low: reuse edge cases (a trailing newline, the integration ring migration).
    6. Low: docs said "refuses to start" and "every set secret".
  - Re-review: APPROVE WITH NOTES. Every note is applied:
    - only the eleven known validator codes are reported;
    - the text form is trimmed;
    - Playwright gives the servers specs spawn an explicit loopback `BETTER_AUTH_URL`;
    - D-61 names direct port access and T-15 custom domains;
    - DEPLOY says the worker reads the buyer ring only for the reuse check.

### T-132 — Rate-limit keys hold no client address (PRIV-1)
- Status: Done 2026-12-16 on `task/p3-keyed-ip-limits` (D-62), stacked on T-131 (#77).
- Primary requirement: PRIV-1; 16-OBSERVABILITY "Shared limiter".
- Risk Level: R2
- Allowed Paths: `packages/db/src/platform/rate-limit.ts`, `packages/db/src/buyer/fingerprint.ts`, `packages/db/src/affiliate/accounts.ts`, `packages/db/src/storefront/idempotency.ts`, `packages/db/src/seller/commerce/schema-abuse.ts` (comment), `apps/web/e2e/helpers.ts` (comment), the tests that read stored keys, and the docs listed in the outcome.
- Finding (docs audit 2026-12-16, P3):
  - Every per-IP limiter key stored the client address in `rate_limit.key`. That covered checkout, cart, voucher, capture, resume, proof, pay-recheck, access-open, seller area and quote, click, signals, affiliate sign-up and the Storefront API bad-token key.
  - The sign-in keys of T-83 and the affiliate sign-up keys held unkeyed SHA-256 digests.
- Done when:
  - no row of `rate_limit` holds a client address, for IPv4 and IPv6;
  - counting, peeking and refunding still find the same row per address;
  - the sign-in and affiliate sign-up keys are keyed, so a plain SHA-256 of the value is not in the table;
  - each change, broken once, makes a named test fail.
- Outcome (D-62):
  - `storedKey` in `hit`, `peekHits` and `refundHit` replaces the `:ip:` value with `buyerFingerprint("rate.client_ip", "ip", <scope> NUL <address>)`.
    - With the scope in the input, one client cannot be linked across limiters and stores.
    - An `ip:` dimension at the start of a key counts too.
  - `authRateLimitStorage` uses purpose `rate.auth_client`.
  - Affiliate sign-up uses `rate.aff_signup_email` and `storedKey`.
  - The bad-token key gained the `:ip:` dimension.
  - `FingerprintPurpose` and `FingerprintKind` gained the three purposes and the `ip` kind.
  - Docs: D-62, the D-26 amendment, 16-OBSERVABILITY (checkout row, shared-limiter paragraph), the 13-COMPLIANCE-PRIVACY inventory row, STATUS.
- Tests:
  - `packages/db/test/t132-rate-limit-keys.test.ts`, 6 tests. Each expected key is computed in the test from the configured ring with `createHmac`. So a test fails when the secret, the purpose or the scope is dropped:
    - No IPv4 or IPv6 address reaches the table, and each stored key is the keyed fingerprint of scope and address. Also checked:
      - one client cannot be linked across two limiters;
      - an `ip:` dimension at the start of a key is keyed;
      - keys without an address are unchanged.
    - Peek and refund find the stored row.
    - The same key id with another secret gives another stored key.
    - The sign-in key is the keyed fingerprint of `<ip>|<path>` under `rate.auth_client`, not the T-83 SHA-256.
    - With an unusable ring, the sign-in limiter refuses for one window, reports the error and writes no row.
    - The affiliate sign-up keys are keyed under `rate.aff_signup_email` and `rate.client_ip`, not the old SHA-256.
  - These tests compute the stored key instead of the raw one: `checkout2`, `t52-click`, `t45-abandoned` and `auth-rate-limit`.
- Mutations: twelve, each failing a named test and restored: the raw key stored (`STORE`), no scope prefix kept (`NOSCOPE`), a leading `ip:` not matched (`STARTIP`), an unkeyed HMAC (`NOSECRET`), the sign-in limiter on a plain hash (`AUTH`) or another purpose (`AUTHPURPOSE`), the sign-in limiter without its ring-failure catch (`AUTHTRY`), peek and refund on the raw key (`PEEK`, `REFUND`), the affiliate sign-up e-mail on a plain hash (`AFFMAIL`) or another purpose (`AFFPURPOSE`), and the storefront bad-token key without the `ip:` dimension (`BADTOKEN`).
- Runs: `heavy-run --lock bukalaris-vitest`: 8 affected files 148/148 (136 s); the full `@bukalaris/db` suite 1822/1823 (1502 s), the one failure the pre-existing S-1 race of `t110-affiliate-helpers`, fixed in this batch by the T-110 follow-up; `heavy-run --lock bukalaris-env`: clean build, 19 e2e specs on the desktop, mobile-320 and host-mode projects 91 passed (9.9 min), `pnpm verify:docker` exit 0 (health 200, ready 200, 104/104 policies, worker and cleanup).
- Independent review (separate agent): APPROVE WITH NOTES.
  - Medium: the tests checked the key format, not the secret or the purpose. Fixed: expected keys are computed in the test from the ring, and the keyed test keeps the key id but changes the secret.
  - Low: the sign-in limiter's unusable-ring path had no test. Fixed: a test with an empty ring.
  - Low: docs were stale or understated.
    - Doc 16 still described the T-83 SHA-256. Fixed in both rows.
    - D-62 understated the ring dependency outside production. It now lists the paths that need the ring there.
  - Low: an `ip:` dimension at the start of a key was stored raw. Fixed: `storedKey` matches `(^|:)ip:`. The step-up refund keeps its own SQL; its keys hold no address (D-62).
  - Nits applied:
    - the scope is part of the HMAC input;
    - `storedKey` documents that it is not idempotent;
    - D-62 records that addresses are not canonicalized;
    - the e2e helper comment says it clears every address under the prefixes.
  - Not changed: the T-57 rotation test checks only the key id (`t57-buyer.test.ts`). The new keyed test covers the shared helper.

### T-133 — Meta and TikTok server tokens on a key ring; re-seal jobs that never strand a value (SEC-22)
- Status: Done 2026-12-16 on `task/p1-integration-token-ring` (D-63); lands with T-132 in the batch PR #78.
- Primary requirement: SEC-22; DEPLOY-COOLIFY "Key ring and rotation".
- Risk Level: R3 (secrets, sealing, a migration).
- Allowed Paths:
  - `packages/db/src/storefront/signals.ts`, `packages/db/src/storefront/jobs.ts` (new), `packages/db/src/storefront/schema-signals.ts` (comment);
  - `packages/db/src/shipping/credentials.ts`, `accounts.ts`, `sync.ts`, `jobs.ts`; `packages/db/src/payments/seller.ts` (JOB-25 on the shared sweep);
  - `packages/db/src/platform/isolation-registry.ts`, `packages/db/drizzle-pending/t59-contract.sql` (the JOB-40 column grant);
  - `packages/db/src/platform/boot-secrets.ts`, `packages/db/src/buyer/fingerprint.ts`, `packages/db/src/seller/commerce/abandoned.ts`, `packages/db/src/demo/seed-demo.ts`, `packages/db/src/worker.ts`;
  - `packages/db/drizzle/0038_t133_integration_token_ring.sql` with its journal entry and snapshot;
  - `packages/db/vitest.config.ts`, `apps/web/playwright.config.ts`, `scripts/verify-docker.sh`;
  - the tests listed below and the docs listed in the outcome.
- Finding (docs audit 2026-12-16, P1):
  - Meta and TikTok server tokens were sealed under the single `INTEGRATION_TOKEN_KEY`, without a key id. Rotating that key made every stored token unreadable. `KEYRING_INTEGRATION_TOKENS` was read only as a collision check.
  - The shipping re-seal job did not cover the Webhook Secret envelopes (`store_shipping_sync`).
  - Found while building:
    - Re-sealing a seller's Mengantar key changed its fingerprint, but not the Webhook Secret and dedicated-account bindings that name it. A rotation would have stopped every seller-owned store's webhook (401).
    - The shipping sweep stopped at the first row it could not open.
  - Found by the separate review of the first draft (CHANGES NEEDED, 2 high, 3 low):
    - High: under the T-59 contract the platform role held only SELECT on `signal_destination`, so JOB-40 could not lock or update a token.
    - High: the fingerprint change cleared every seller-owned store's pickup registration (`provider_account_guard`), so checkout would refuse physical orders after a rotation.
    - Low: `setWebhookSecret` and `confirmDedicatedAccount` read the account without a lock, so a binding written during a re-seal could name the replaced fingerprint.
    - Low: a database error inside a sweep's transaction still failed the whole run (postgres.js rejects the transaction even when the code catches the query error).
    - Low: failed rows counted toward the limit of 100.
  - Found by the second separate review (CHANGES NEEDED, 1 medium, 4 low):
    - Medium: the evidence was not recorded yet (filled below and in BUILD-LOG).
    - Low: no test caught the dedicated binding moving into another store (only the webhook binding was covered).
    - Low: once a row was taken, every failure counted as that row's skip, so a failure that hits every row (a key removed too early, a missing grant, a read-only database) walked all of them each hour while the job reported success.
    - Low: the lock tests could leave a transaction open, and its locks, when the seller write failed.
    - Low: RUNBOOK sent sellers to SC-32 for a token (it is SC-23); D-63 put the Mengantar key on SC-34 (it is SC-32); DEPLOY-COOLIFY called a one-step prepend safe with one web and one worker, but they are separate services; DEMO still named `INTEGRATION_TOKEN_KEY`.
- Done when:
  - a token sealed under one ring key opens after a new key is prepended. After the re-seal job it opens with the old key removed;
  - a `v1` token opens with `INTEGRATION_TOKEN_KEY`, and the job moves it to the ring;
  - after a shipping ring rotation and JOB-23 with the old key removed, a store's webhook still verifies and its dedicated confirmation still shows;
  - a shipping rotation keeps the pickup registration, so the store stays ready to ship;
  - a binding to an earlier key, or to another store's account, is not moved;
  - each sweep skips a value that does not open under its key, or whose write the database refuses, and continues past it; only moved rows count toward the limit;
  - a key the server lacks is passed and fails the job after the other rows moved; any other failure that is not the row's own fails the job at once; JOB-23 runs its Webhook Secret sweep when the account sweep fails;
  - the sweeps run on the platform role narrowed by the T-59 contract;
  - the boot guard requires the ring;
  - each change, broken once, makes a named test fail.
- Outcome (D-63):
  - Tokens:
    - `sealToken` writes `v2.<key id>.<iv>.<ct>.<tag>` under the first key of `KEYRING_INTEGRATION_TOKENS` (`integrationKeyring`, the shared `credentialKeyring` with purpose `integration_tokens`).
    - `openToken` picks the key by id. A `v1` envelope opens with `INTEGRATION_TOKEN_KEY` while that is set.
    - A missing ring on save is the seller-facing `no_token_key`.
  - JOB-40: the hourly `integration.tokens.reseal` (`resealIntegrationTokens`, registered in the worker-only `storefront/jobs.ts`). Migration 0038 allows the platform kind and grants the platform role `UPDATE (token_ciphertext)` on `signal_destination`; the isolation registry and the T-59 contract carry the same grant.
  - JOB-23:
    - `resealShippingCredentials` moves the store's own `store_shipping_sync` webhook and dedicated fingerprints with a re-sealed seller key, where they name that key, and puts back the pickup registration that the guard trigger drops.
    - `resealWebhookSecrets` re-seals the Webhook Secrets.
    - The job runs both through `resealShippingKeys` (`shipping/sync.ts`), the second even when the first fails (third review).
  - `resealSweep` (`shipping/credentials.ts`): the one loop of JOB-23, JOB-25 and JOB-40. It catches a failure outside the row's transaction and counts moved rows toward the limit. `resealRowFailure` decides: a value that does not open under its key (`token_unreadable`, `*_envelope_invalid`) or a database refusal of the row's write (SQLSTATE class 22, 23, 40, P0) is logged with its code and skipped; a key the server lacks (`resealKeyMissing`: `*_key_unavailable`, `no_token_key`, `bad_token_key`) is logged and passed, and the sweep fails the job at its end (third review); anything else fails the job at once. The token sweep checks the key itself first, because `openToken` answers `token_unreadable` for a missing key too.
  - `setWebhookSecret` and `confirmDedicatedAccount` read the account `FOR SHARE` before binding to its fingerprint.
  - `openToken` refuses an IV that is not 12 bytes.
  - Boot guard: requires `KEYRING_INTEGRATION_TOKENS` for web and worker. It checks `INTEGRATION_TOKEN_KEY` only when set, and knows the two `integration_key_*` codes.
  - The buyer-fingerprint and resume rings refuse a key of the integration ring. The demo seed and the vitest, Playwright and Docker smoke-test configurations use the ring.
  - Docs:
    - D-63, and the D-61 amendment;
    - DEPLOY-COOLIFY: the variable rows, "Secrets in production", and "Key ring and rotation";
    - RUNBOOK: the smoke test, rotation with the one-time token move, and the go-live checklist;
    - ARCH-5: JOB-23 and JOB-40;
    - DEPLOY-COOLIFY and RUNBOOK: a two-step rotation (the new key second, then first; never one step), the `split_part` checks, `k1` as the example key id (also in `scripts/verify-docker.sh`), the job failure on a missing key, the token screen SC-23;
    - DEMO: the demo's ad signals need `KEYRING_INTEGRATION_TOKENS`;
    - the SEC-22 status line;
    - STATUS.
- Tests:
  - `packages/db/test/t133-key-rotation.test.ts`, 18 tests:
    - ring seal and open, an unlisted id, no ring;
    - a `v1` token with and without the legacy key;
    - no fallback between the `v1` and `v2` keys, and a short IV;
    - the integration ring refuses other purposes' keys and accepts its own legacy key in hex;
    - the token re-seal moves `v1` and old-key tokens, skips one whose tag was altered and continues; the skip line holds the event, store and code only; with the old ring key then removed, the unreadable token that still names it is passed and fails the job;
    - the limit counts moved tokens only, and a write the database refuses (a test trigger, SQLSTATE 23514) is skipped like an unreadable token; the same trigger raising 42501 fails the sweep;
    - a token under an unknown ring key id is passed, the tokens after it move, and the sweep then fails with `integration_key_unavailable`; a `v1` token with `INTEGRATION_TOKEN_KEY` unset the same way with `no_token_key`; each passed token is logged with its store and code (third review);
    - the classification of a re-seal failure: SQLSTATE classes 22, 23, 40 and P0 and the unreadable codes are the row's own; the five key codes are a missing key; 42501, 25006, 08006, 57P01, 53300, a lost connection and a programming error fail the job at once (third review);
    - the buyer-fingerprint and resume-link rings refuse a key of the integration ring and accept one of their own (third review);
    - JOB-40 through the worker: kind allowed, registered, scheduled hourly;
    - the worker imports every module that registers a schedule;
    - a shipping rotation through JOB-23 in the worker: with the old key removed, the webhook still verifies, the dedicated confirmation still shows, and the store stays ready to ship (pickup kept);
    - a Webhook Secret and a confirmation given for an earlier key stay unbound;
    - two stores on one key, both confirmed, one store's account skipped: each secret and each confirmation still names its own store's account;
    - the shipping sweeps skip an account and a Webhook Secret they cannot open;
    - an account, a Webhook Secret and an AutoLaris key under a key the ring lacks, on the first of two stores: JOB-23 in the worker moves the second store's key and Webhook Secret, runs its Webhook Secret sweep after the account sweep failed, and fails with `shipping_key_unavailable` for a retry; JOB-25 moves the second store's key and fails with `payment_key_unavailable` (third review);
    - `setWebhookSecret` waits for a re-seal holding the account and binds to the moved fingerprint;
    - `confirmDedicatedAccount` in the same race is refused as a conflict;
    - both lock tests release the holding transaction in `finally`, so a failed write cannot leave a lock behind.
  - `packages/db/test/rls-contract.test.ts`: the four sweeps on the platform role narrowed by `t59-contract.sql`, with the pickup and the binding kept.
  - Changed:
    - `signals.test.ts`: `v2` envelopes, and the same key id with another key;
    - `sec22-boot-secrets.test.ts`: the required lists, the integration validator code, and another ring that repeats the legacy key, written in hex or in base64 (third review);
    - `t48-accounts.test.ts`: the sweep result shape.
- Mutations (31; each broke one invariant once, a named test failed, and every file compared equal to its copy afterwards):
  - Bindings in `resealShippingCredentials`:
    - none moved (BINDING): "after JOB-23 and with the old key removed, the webhook still verifies…" and "the binding moves only within the store re-sealed…";
    - moved by store whatever key they name (BINDINGKEY): "an account or a Webhook Secret that does not open is skipped…" and "a Webhook Secret and a confirmation given for an earlier key stay unbound…";
    - the webhook binding, then the dedicated one, moved by fingerprint in any store (BINDINGSTORE, DEDSTORE): "the binding moves only within the store re-sealed…";
    - the pickup registration not put back (PICKUP): the JOB-23 rotation test and the `rls-contract` sweep test.
  - JOB-23 without the Webhook Secret sweep (WEBHOOKJOB): the JOB-23 rotation test.
  - `resealSweep` and `resealRowFailure`:
    - every failure fails the job (SKIP): 4 tests;
    - no SQLSTATE skipped, or every SQLSTATE skipped (DBSKIP, SYSTEMIC): "the limit counts moved tokens only…";
    - `shipping_key_unavailable` skipped as the row's own (SHIPKEY): "an account or a Webhook Secret under a key the ring lacks…";
    - the limit counts every row (LIMIT): "the limit counts moved tokens only…";
    - the token cursor never advances (CURSOR): "the limit counts…" and "the re-seal moves legacy and old-key tokens…";
    - the error message logged with the code (LOGCONTENT): "the re-seal moves legacy and old-key tokens…".
  - Token keys:
    - an unknown `v2` key id not checked before opening (TOKENKEY): "a key the server lacks fails the sweep…" and "the re-seal moves…";
    - a `v1` token's legacy key not checked (LEGACYKEY): "a key the server lacks fails the sweep…";
    - a `v1` token never opens (LEGACY): "a token sealed before the ring opens with INTEGRATION_TOKEN_KEY…" and "the re-seal moves…";
    - every token opened with the first ring key (KEYID): 5 tests;
    - a `v2` id missing from the ring falls back to the legacy key (FALLBACK), a `v1` token opens under the first ring key (V1RING), any non-empty IV accepted (IV): "each envelope opens with its own key only…";
    - sealing under the last ring key (SEALFIRST): "seals under the first ring key with its id…".
  - Boot guard: the ring not required (REQUIRED) and not validated (VALIDATE): the two `sec22-boot-secrets.test.ts` tests that name the required and the validated secrets.
  - Purpose separation: the ring may not repeat its own legacy key (OWNPURPOSE), or repeats any other purpose's key (PURPOSECHECK): "the integration ring refuses a key of another purpose and may repeat its own legacy key…".
  - Migration and grants:
    - the kind not allowed (JOBKIND): "JOB-40 runs hourly in the worker…";
    - the column grant left out of migration 0038 (GRANT): `rls.test.ts` "every table has the owner, forced row-level security and p…";
    - the grant left out of the T-59 contract (CONTRACT): three `rls-contract.test.ts` tests, the four sweeps on the narrowed role among them.
  - Locks: `setWebhookSecret` and `confirmDedicatedAccount` reading the account without `FOR SHARE` (LOCK, LOCKDED): "setting the Webhook Secret binds it to the fingerprint the account has when the write commits" and "the dedicated-account confirmation is refused as a conflict…".
  - The worker not importing `storefront/jobs.ts` (WORKER): "the worker imports every module that registers a schedule…".
- Runs (2026-12-16, on the reviewed code):
  - `pnpm typecheck`, `pnpm lint`: exit 0; `git diff --check` clean.
  - Target (`t133-key-rotation`, `signals`, `sec22-boot-secrets`, the T-48, T-104, T-105, T-115, T-117 shipping and payment suites, `rls`, `rls-contract` and the others the change touches): 20 files, 384/384 (357 s).
  - Full vitest suite: 103 files, 1840/1840 (1511 s).
  - The migration proof on a populated copy of the dev database, the build, the e2e specs and `pnpm verify:docker` run on the batch branch (T-132 section of the batch PR).
- Independent reviews (separate agents):
  - First draft: CHANGES NEEDED (2 high, 3 low); second: CHANGES NEEDED (1 medium, 4 low). Both lists are under "Finding" above, and every item is fixed.
  - Third review, of this code: APPROVE WITH NOTES. Sound: the loop, the savepoints, the locks, the grants, the boot guard, the procedure and the tests.
    - Medium: a key the server lacks failed the sweep at the first row that names it, so the rows after it never moved, and JOB-23 never ran its Webhook Secret sweep after the account sweep failed.
    - Low: wrong key bytes under a known key id look like success until a value fails to open.
    - Low: re-saving the same Mengantar key during a rotation window unbinds the Webhook Secret (the fingerprint is compared under the first ring key; T-104 behaviour).
    - Low: the evidence was not recorded yet (above).
    - Low: claims without a test: the payment sweep's `payment_key_unavailable`, the JOB-23 sweep order, the classification of SQLSTATE classes 22, 40, P0 and of 25006 or a lost connection, the buyer and resume rings refusing an integration key, a base64 legacy key in the boot guard's reuse exception.
    - The fixes follow in the next section ("Third review fixes").
- Third review fixes (2026-12-16):
  - Medium: `resealSweep` passes a row whose key the server lacks (`resealKeyMissing`), logs it with its code, moves the rows after it and fails the job at its end. JOB-23 runs through `resealShippingKeys` (`shipping/sync.ts`), which runs the Webhook Secret sweep even when the account sweep fails.
  - Low, wrong key bytes: recorded in D-63. DEPLOY-COOLIFY and the RUNBOOK say to compare the key with the offline backup when many values under one key id are skipped in one run, before any seller is asked to enter a value again.
  - Low, the same key saved again during a rotation: recorded in D-63; follow-up T-134.
  - Low, untested claims: the tests marked "third review" above. The JOB-23 sweep order is the worker test.
  - Mutations (seven; each broke one invariant once, a named test failed, and every file compared equal to its copy afterwards):
    - a missing key fails the sweep at once (KEYSTOP): "a key the server lacks fails the sweep after the tokens under other keys moved…" (the tokens after it stayed `v1` and `v2.testint`) and the shipping and payment test (the other store's key and Webhook Secret stayed on the old key);
    - the sweep succeeds after passing a missing key (KEYQUIET): the token test, "the re-seal moves legacy and old-key tokens…" and the shipping test (JOB-23 `done` instead of a retry);
    - JOB-23 stops after a failed account sweep (HANDLERSTOP): the shipping test (the other store's Webhook Secret stayed on the old key);
    - SQLSTATE classes 40 and P0 not the row's own (CLASS): the classification test;
    - `payment_key_unavailable` not a missing key (PAYKEY): the classification test and the shipping and payment test (the other store's AutoLaris key stayed on the old key);
    - the buyer-fingerprint or the resume-link ring not checking the integration ring (BUYERREUSE, RESUMEREUSE): "the buyer fingerprint ring and the resume-link ring refuse a key of the integration ring".
  - Runs: `pnpm typecheck` and `pnpm lint` exit 0; `heavy-run --lock bukalaris-vitest`, the 20 target files 386/386 (382 s); the full suite, the migration proof, the build, e2e and `pnpm verify:docker` on the batch branch.
- Delta review of the batch fix commits (separate agent, APPROVE WITH NOTES: 1 medium, 4 low, 3 nits; no code bug against the stated invariants):
  - Medium: nothing tested JOB-23's "then fail": the only failure test also put the Webhook Secret under the missing key, so the second sweep failed the job anyway. New test "JOB-23 still fails when only its account sweep meets a missing key, though every Webhook Secret moved".
  - Low: the skip line names no key id, though the RUNBOOK's diagnostic needs one: D-63, the RUNBOOK and DEPLOY-COOLIFY now say where the rows hold it.
  - Low: a failed run is retried about ten times in 40 minutes, each attempt walking the rows under the missing key; D-63 said once an hour. D-63 now says so; skipping those rows within a run is recorded as not done.
  - Nit: when both sweeps fail, JOB-23 reports the Webhook Secret sweep's error; D-63 now says so.
  - (The T-52 items of the same review are on T-52.)
  - Mutation: JOB-23 ending `done` after a failed account sweep (JOBTHEN) fails "JOB-23 still fails when only its account sweep meets a missing key, though every Webhook Secret moved" (`done` instead of `pending`); restored.
  - Runs: `pnpm typecheck` and `pnpm lint` exit 0; `heavy-run --lock bukalaris-vitest`, the 16 affected files (`t52-race`, `t133-key-rotation`, catalog, checkout, content, feeds, landing, digital, membership, setup-checklist, erasure, taxonomy, access and isolation suites) 233/233 (254 s); five more mutations on T-52 (track report).

### T-134 — Saving the same provider key during a ring rotation keeps what names it (SEC-22, follow-up of T-133)
- Status: Done 2026-12-16 on `task/batch-2026-12-16-3` (D-63 amended); lands in the next batch PR.
- Primary requirement: SEC-22; D-63 "Ceiling".
- Risk Level: R3 (sealed credentials, provider bindings).
- Finding: `saveProviderKey` decides `sameAccount` by comparing the stored fingerprint with one taken under the first ring key. Between a key promotion and the JOB-23 run that moves a seller's key, the stored fingerprint is keyed by the old ring key. Saving the same key again then looks like a new account: the pickup registration is dropped, the dedicated-account confirmation is asked again, and the Webhook Secret stops verifying until the seller sets it again.
- Done when:
  - saving the same key for the same environment while its envelope is under an older ring key keeps the pickup registration, the dedicated-account confirmation and the Webhook Secret binding; the fingerprint and the bindings that name it move together (amended at implementation: JOB-23 moves them, the save keeps them);
  - a different key still resets them;
  - a test covers both inside a rotation window, and the change broken once makes it fail.
- Approach (proposed): decide sameness on the key itself (open the stored envelope and compare in constant time), and move the bindings in the same transaction as `resealShippingCredentials` does. Implemented differently, see Outcome.
- Outcome: `saveProviderKey` (`payments/provider-accounts.ts`) decides `sameKey` on the same environment and either the same fingerprint or the stored key itself (`isStoredKey`: `openProviderKey`, then a constant-time comparison; a stored key that does not open, because its ring key is gone or its envelope does not open, is not the same key; any other failure, such as a database error, fails the save). The same key still sealed under an older ring key keeps its envelope, fingerprint and step-up reference instead of being re-sealed, because `provider_account_guard` moves the step-up reference only with the envelope. So nothing that names the fingerprint changes, and JOB-23 (JOB-25 for an AutoLaris key) moves them together. The step-up proof is still consumed and the save audited, under the fingerprint the account keeps. The save skips the T-115 dedicated-account check, as the same key always did. Both providers follow this rule. Simpler than moving the bindings at save time, which would repeat `resealShippingCredentials`. D-63 ceiling amended.
- Tests, in `packages/db/test/t133-key-rotation.test.ts`:
  - "the same key saved again while a rotation is under way keeps the pickup registration, the confirmation and the Webhook Secret (T-134)":
    - the account meanwhile holds a foreign order, so the save passing shows the T-115 check was not run again;
    - the envelope, key id, fingerprint and step-up reference are kept, and the save is recorded and audited under the kept fingerprint;
    - readiness, the confirmation and the webhook are unchanged;
    - JOB-23 then moves the key with them;
    - another key needs the confirmation and the pickup registration again, and its Webhook Secret is unbound.
  - "the same key whose ring key is gone cannot be compared: it is sealed again as another account (T-134, D-63)".
  - "a database failure while the stored key is opened fails the save: the account, its bindings and the step-up proof are left as they were (T-134)".
  - "the same AutoLaris key saved again during a payment ring rotation keeps its envelope until JOB-25 moves it (T-134)".
  - "another key of the same length saved while a rotation is under way is another account: every byte is compared, not the length (T-134)" (delta review).
  - "a stored envelope that does not open is not the same key: the key saved again is sealed as another account, never refused (T-134, D-63)" (delta review).
- Mutations: Seven, each failing a named test and then restored: SAMEFP (sameness by fingerprint alone) fails the shipping and AutoLaris same-key tests and the database-failure test; RESEAL (the kept path seals again) fails both same-key tests (the new key id instead of the kept one); ANYKEY (any stored key compares equal) fails "a Webhook Secret and a confirmation given for an earlier key stay unbound after the re-seal" and the shipping same-key test; STEPREF (the kept path writes `stepUpRef`, the first review's high finding) fails both same-key tests; CATCHALL (`isStoredKey` swallows every error) fails the database-failure test (`ok` instead of `57P01`); after the delta review, LENONLY (the comparison checks the length only) fails "another key of the same length saved while a rotation is under way is another account", and NOENV (`shipping_envelope_invalid` dropped from `NOT_OPENED`) fails "a stored envelope that does not open is not the same key".
- Runs: `pnpm typecheck` and `pnpm lint` exit 0; `heavy-run --lock bukalaris-vitest`, the 9 affected files (`t133-key-rotation`, `t104`, `t105`, `t106`, `t115`, `t117`, `t48`, `t116`, `rls-contract`) 138/138 (177 s), then with the delta review's two tests 140/140 (161 s).
- Independent review: two separate agents. First review: CHANGES NEEDED (1 high, 3 low, 2 nits): the kept path wrote `stepUpRef`, which `provider_account_guard` refuses, so every kept save failed; `isStoredKey` swallowed database errors; test gaps; docs. All fixed but the nit on the decrypt (below). Delta review: APPROVE WITH NOTES (2 low, 2 nits): no test covered the byte comparison (every "other key" had another length) or the `*_envelope_invalid` entry of `NOT_OPENED`; both now have a test (LENONLY, NOENV). Nits: the BUILD-LOG entry (added) and the decrypt of the stored key on every replacement by another key, kept: one AES-GCM open after a passed provider check, nothing returned or logged.

### T-135 — UI slice 3a: buyer surfaces pass WCAG; the store's name leads checkout and the order pages (D-65)
- Status: Done 2026-12-16. The open visual approval lapsed: these screens were redesigned in T-172, T-178 and T-218, and the review of T-226 accepted stages U1 and U6 on 2026-12-31 (`docs/design/UX-PROGRAM.md`).
- Status before 2026-12-31: Done 2026-12-16 on `task/ui-slice-3`; owner visual approval open.
- Primary requirement: UI-1, UI-10 (white label on the platform's buyer pages)
- Constraints: UI-3, UI-8, UI-9, NFR-3 (320 px), doc 11 (buyer screens name the payment channel), D-55, D-57
- Dependencies: T-127 (D-55), UI slice 2 (D-57)
- Finding (measured, `scripts/token-contrast.mjs` and a composite check): on the storefront, checkout and the order page the field boundary measured 1.26:1 and the focus ring 1.54:1 (3:1 needed), muted text on `--muted` 4.35:1 and error text on its tint 4.01:1 (4.5:1 needed). The platform's name led a seller's checkout ("Bukalaris Checkout"), its confirmation, the order page ("Bukalaris") and their tab titles, and the online payment option said "lewat Bukalaris Bayar" against doc 11.
- Done when:
  - the buyer tokens pass every pair the script checks, and the script exits 1 when one fails;
  - storefront, checkout and order pages show a 2 px ink focus outline and ink radios;
  - checkout, its confirmation and the order page lead with the store's name and name it in the tab title; another store's link on a store host is a 404 whose title names no store;
  - buyer words: "Bayar online", "dihitung ulang"; courier prices on their own row below 640 px;
  - rendered at 320 and 1440 px and looked at.
- Outcome 2026-12-16 (D-65):
  - Tokens: the buyer block of `globals.css` is written in hex and raises four values (`--input` `#858585`, `--ring` `#171717` as a 2 px outline, `--muted-foreground` `#666666`, `--destructive` `#c10007`). `node scripts/token-contrast.mjs` checks 12 buyer pairs, composited on the checkout canvas and the error tint, and exits 1 when any of the four old values is put back.
  - Focus and choices: `.buyer-ui` (storefront shell, `BuyerFrame`) gives every focus target a 2 px ink outline and ink radios and checkboxes. The shop navigation gained top padding so the outline is not clipped, and the product page's variant label lost its second focus ring.
  - Frame: `components/buyer-frame.tsx` is used by checkout, its confirmation, the invalid hand-off page, `/o/<token>` and its not-found. The name is the way back: the channel's registered return for a hand-off cart, the store host or `/s/<slug>` otherwise, nothing on the hosted checkout host without a channel.
  - Titles: `generateMetadata` on checkout, the confirmation and `/o/` share a per-request lookup (`cache`) with the page, so the title follows the page's host rule (T-103).
  - Words: "Bayar online" with the channels' own names; "dihitung ulang"; the voucher help and the landing-page order note no longer mention the server or "checkout Bukalaris"; the invalid hand-off title drops "— Bukalaris".
  - Courier rows: below 640 px the prices take their own row.
- Tests:
  - `e2e/ui-public.spec.ts`, "buyer pages: the store leads checkout and its tab; fields have a 3:1 boundary and a 2 px ink focus outline (UI-10, D-65)";
  - `e2e/host-mode-two-root.spec.ts`: the order page's and the confirmation's store titles, the exact fallback titles of another store's link on a store host, and the hand-off's way back (the channel's return; plain text without a channel);
  - `e2e/helpers.ts` `expectCheckout` replaces 16 checkout heading asserts in 12 specs;
  - `e2e/ui-shell.spec.ts` and `e2e/checkout2.spec.ts` follow the new values and words.
- Review: a separate agent, CHANGES NEEDED: 2 high, 1 medium, 3 low, 5 nits. Fixed: the two specs the first run failed (the old "Transfer bank" radio, and `--background`, which the admin and buyer sets now share); the store link on the hosted checkout host, which led to a 404 (medium); the entry marked Done before a run; title asserts that also passed on an empty title, now exact, plus the confirmation's own title; the nav that clipped the focus outline; the name's ellipsis; the product page's second focus ring; "checkout Bukalaris" and "oleh server" on the landing-page form and "— Bukalaris" in the invalid hand-off title; a JSDoc above the wrong function. Left: the inactive-store branch shows the name without a link, because an inactive store serves no storefront to return to.
- Runs: `pnpm typecheck`, `pnpm lint` and `pnpm map:check` exit 0; `node scripts/token-contrast.mjs` exit 0, and exit 1 with each of the four old values put back; `heavy-run --lock bukalaris-env`, a clean build, then 14 specs (`ui-public`, `ui-shell`, `purchase`, `checkout2`, `theme-mobile`, `t49`, `t113`, `fulfillment`, `orders`, `security-headers`, `t45`, `channels`, `signals`, `landing`) on desktop and mobile-320: 85 passed, 1 skipped (the HSTS proxy case on mobile-320; it runs on desktop only); `host-mode-two-root` and `host-mode` on the host-mode project: 28 passed. The run before the review fixes: 81 passed, 4 failed (the two specs above on both projects), host-mode 28 passed.
- Evidence: `docs/evidence/ui-visual/ui3-{checkout,confirmation,order-status}-{320,1440}-{before,after}.png`; the before renders come from the same specs on the main branch's buyer pages.
- Visual acceptance: UNVERIFIED until the owner looks at the evidence (the builder's own critique is not a verdict).

### T-136 — Storefront seller brand tokens: an accent from the landing-page palette, and a logo (UI-1)
- Status: Done 2026-12-17 on `task/t136-store-brand` (D-69).
- Primary requirement: UI-1 ("a seller controls approved store identity tokens: logo, name, colors within contrast-safe constraints"), UI-8 (seller brand row).
- Finding: the storefront shows the store's name only, in neutral ink; landing pages already let the seller pick a curated accent (`lp.css`: teal, emerald, amber, rose, indigo). There is no store logo.
- Proposal: a store-level accent from the same curated palette (measured, so no seller colour can fail contrast) applied to the storefront's primary action, links and focus; a logo upload on the store's media with the name as its text alternative. Checkout keeps the neutral platform layout and shows the name or logo only (UI-10).
- Needs: a migration (store accent and logo columns), the seller settings form with a preview (D-56), the storefront shell, e2e at 320 and 1440 px, measured pairs in `scripts/token-contrast.mjs`.
- Outcome (D-69):
  - **Data.** Migration 0041 adds `store.accent` (`store_accent_chk`: the `ACCENTS` palette, default `ink`) and `logo_version`, `logo_width` and `logo_height` (`store_logo_chk`), and grants the app role UPDATE on those four columns only.
    - The migration sets a 5 s lock timeout.
    - `LP_ACCENTS` is now `ACCENTS`, so a landing page and its store offer one palette.
  - **Services** (`storefront/content.ts`):
    - `updateStoreSettings` saves the accent;
    - `setStoreLogo` renders an upload like a product image, takes the next version under the store row, writes the files in its transaction and returns the previous files;
    - `removeStoreLogo` clears the logo and keeps the version;
    - `getStoreSettings` and `getStorefrontStore` return the accent and the logo.
  - **Settings (SC-10).**
    - A "Warna aksen toko" choice: each option shows the store's own button in that accent.
    - A "Logo toko" section: upload, replace and remove, owner only.
    - The logo is shown through `GET /seller/settings/logo/<version>` (HTTP-37).
  - **Storefront.**
    - The shell carries `data-store-accent`, which sets the primary action, its measured hover, the focus outline, the radio and checkbox fill and the link underlines.
    - The header draws the logo, with the name as its text.
    - `GET /s/<store>/logo/<version>` (HTTP-36) serves the current version only.
    - The proxy's `IMAGE_ROUTE` names the image routes exactly: `/s/<slug>/media|logo/<n>` and the two Seller Admin routes. They keep their own sandboxing CSP. Since the review (finding 3) the proxy matches them on the path the host serves, after a store host's rewrite, so a 404 keeps the page CSP whatever its path.
  - **Buyer frame.** Checkout, its confirmation and the order-status page draw the logo but no accent (UI-10). On the hosted checkout host the frame keeps the name.
  - **Contrast.** `scripts/token-contrast.mjs` measures five pairs per accent, 25 in all; every pair passes.
  - **Found on the way:** the seller host serves no storefront path, so "Lihat toko", the store address in Settings and the theme preview's product images break on split hosts. Recorded as T-143.
- Tests:
  - `packages/db/test/t136-store-brand.test.ts`, five tests:
    - the owner's accent: staff refused, an unknown accent refused by the service and by `store_accent_chk`, one palette with landing pages;
    - a token block per accent in `globals.css`;
    - the logo lifecycle: keys, the widths the route serves, replacement, removal, the audit trail and `store_logo_chk`;
    - owner only, non-images refused, and a failed write keeping the logo;
    - "a second upload waits for the first to commit and takes the next version".
  - `test/content.test.ts`: the storefront profile now includes the accent and the logo.
  - `apps/web/e2e/t136-brand.spec.ts`, at 320 and 1440 px: Settings → teal and a logo; the storefront shell, focus outline, primary action and its hover; checkout with the logo in neutral tokens; the logo route's 404s; removal.
  - `apps/web/e2e/host-mode-t136-logo.spec.ts`, on split hosts as in production:
    - an upload on the seller host, whose logo is served by HTTP-37, while `/s/<slug>/logo/1` answers 404 there;
    - the store host's header logo through HTTP-36;
    - both image responses carry the image CSP, and a page on the same host keeps the nonce CSP.
- Mutations: Five, each failing named T-136 tests and then restored:
  - NOCAP (`setStoreLogo` without `requireCap`): "only the owner changes the logo; …" fails, because a staff upload resolved instead of being refused.
  - NOLOCK (the version read without `FOR UPDATE`): "a second upload waits for the first …" fails, because the second upload did not wait.
  - NOSTALE (no previous files handed back): the lifecycle test and the race test fail, each with an empty stale list.
  - RESET (a removal resets the version): the lifecycle test fails, because the next upload took version 1 instead of 3 and would reuse its keys.
  - ANYACCENT (the service takes any accent string): the accent test fails, because the refusal came from the database check and not from the service.
- Runs:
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
- Independent review (a separate agent, 2026-12-17): APPROVE WITH NOTES, with four Low findings and five nits. All are fixed in the follow-up commit.
  - Finding 1: the upload action removed a failed upload's files after the transaction. The next upload takes the same version, so this cleanup could delete its files. Now `setStoreLogo` takes a `discard` callback and calls it inside its transaction, while it still holds the store row, when writing or recording fails. The action no longer cleans up, and `writeLogo` no longer tracks the written keys.
  - Finding 2: both logo services held the store row FOR UPDATE while the files were written. The foreign-key checks of the store's new carts and orders share that row, so they waited.
    - Both services now take FOR NO KEY UPDATE.
    - Every Settings write to the store row (the settings, a logo upload or a removal) waits at most 5 s (`lockProduct`), then answers busy (`STORE_BUSY`).
  - Finding 3: the proxy tested `IMAGE_ROUTE` before host dispatch. So a path shaped like an image route on a host that does not serve it answered a 404 page without any CSP: `/logo/1` or `/s/<slug>/logo/1` on the seller host, `/seller/settings/logo/1` on a store host.
    - The proxy now dispatches first and leaves the CSP to a route only on the path the host serves. The proof downloads (T-113) follow the same rule.
    - `IMAGE_ROUTE` lost its optional `/s/<slug>` prefix; a store host's path is tested after its rewrite.
  - Finding 4, test gaps: a suspended store's logo, the store preference without membership, and a refused upload. All three are now in the host-mode spec.
  - Nits:
    - The hover wording in `globals.css` and D-69: the default hover drops only the white labels below 4.5:1; amber's dark label stays at 7.03:1.
    - `scripts/token-contrast.mjs` reads the accents from the stylesheet, and the T-136 test runs it.
    - STATUS.md is updated.
    - The product card title's hover underline takes the accent (`decoration-primary`).
    - D-69 records a ceiling for per-store logo numbers (revisit with T-15).
  - Tests:
    - `t136-store-brand.test.ts` now has eight tests. New:
      - "a failed upload removes its own files while it still holds the store row";
      - "an upload holds the store row without blocking the store's new rows, whose foreign-key checks share it" (a cart insert under a 2 s lock timeout);
      - "an upload, a removal or a settings save waits at most 5 s behind an order that holds the store, then answers busy".
      - The race test now looks for `for no key update`, and the token test runs the contrast script.
    - `host-mode-t136-logo.spec.ts`:
      - the first test adds a refused SVG upload that keeps the logo, three image-shaped 404s with the page CSP, and a suspended store's logo answering 404;
      - a second test covers HTTP-37 with the store cookie: it serves the switched store while the seller is a member (404, no logo there), then the seller's own store once that membership is gone (200), and 403 without any store.
  - Mutations: six, each failing named tests, and then restored.
    - NODISCARD (no cleanup on failure) and DISCARDLATE (cleanup after the rollback): "a failed upload removes its own files …" fails. NODISCARD saw no cleanup, and DISCARDLATE saw it run with the row no longer held.
    - FORUPDATE (the upload's lock back to FOR UPDATE): the foreign-key test fails, because the cart insert hit its lock timeout. The race test fails too, because no wait `for no key update` was found.
    - UNBOUNDED (the upload's lock without the bound) and UNBOUNDEDSETTINGS (the settings save without it): the busy test fails, because the call was still waiting after 8 s.
    - BADACCENT (a lime block whose white label fails 4.5:1): the token test fails, because the contrast script exits 1.
  - Runs:
    - `pnpm lint`, `pnpm typecheck` exit 0; `pnpm map:check` ok (123 route files, 147 rows); `node scripts/token-contrast.mjs` exit 0.
    - `heavy-run --lock bukalaris-vitest`:
      - `t136-store-brand`: 8/8, then three times in a row: 8/8 each;
      - `t136-store-brand`, `content`, `rls`, `rls-contract` and `catalog`: 5 files, 95/95 in 113.1 s.
    - `heavy-run --lock bukalaris-env`:
      - Red run: the host-mode spec against the T-143 build (c7b42e9 after the batch rebase, before these fixes). The first test failed at the new CSP check: `app.<root>/s/<slug>/logo/1` answered 404 with no CSP. The second test passed, since it covers behaviour that already held. The first red attempt had stopped at two wrong button names in the spec ("Ganti logo" after an upload, "Ganti" exact), which were fixed.
      - `pnpm build` exit 0. At 320 and 1440 px, `t136-brand`, `t25-images`, `security-headers`, `t113`, `t10-theme-preview`, `ui-public` and `content`: 39 passed, 1 skipped (2.9 min).
      - The whole `host-mode` project: 54 passed and 1 failed. The new refused-upload check also matched Next's route announcer, which is an `alert` too; the locator now filters by the notice text. After that fix, `host-mode-t136-logo` passed three times in a row: 2/2 each.

### T-137 — Buyer mails state the COD fee of an own-account COD order (C-P9, docs audit P5)
- Status: Done 2026-12-16 on `task/p5-buyer-mail-money`.
- Primary requirement: ADR-0013 decision 18 (the COD fee the buyer bears); C-P9 (T-107).
- Finding (docs audit P5): for a store on its own accounts whose buyer bears the COD fee, the order page shows the fee and the amount the courier collects. The buyer's order mails showed only the order total, so the mail understated what the courier collects at the door. T-107 lists this as open.
- Done when:
  - for an own-account COD order with a buyer-borne COD fee, every order mail but a cancellation (amended: nothing is collected) shows "Biaya COD" and "Dibayar ke kurir" under the total, in text and HTML, with the order page's amounts;
  - a seller-borne fee, a prepaid order and a platform-held order add no such line;
  - a test covers each case, and the change broken once makes it fail.
- Outcome: `loadOrder` (`ops/jobs/notify.ts`) reads a COD order's bill through `orderBill` (`seller/commerce/checkout.ts`), the function the confirmation page already uses, so the mail and the pages share one rule. `renderMail` adds "Biaya COD" and "Dibayar ke kurir" under the total, in text and HTML (escaped), in the buyer's and the seller's mails of every event but a cancellation: a cancelled order is not collected (amended at implementation; the order page still shows the two lines for a cancelled order, an owner copy call). A platform-held order has no bearer and no expected COD fee (`order_financials_money_mode_chk`), so no money-mode check is needed. Review (separate agent): APPROVE WITH NOTES (3 low, 4 nits). Fixed: a third copy of the bill rule (`orderBill` reused, the new helper dropped); only the created mail was tested (now confirmed, shipped and cancelled too); the cancelled mail's "Dibayar ke kurir" (left out); the T-107 open clause, the track report line and this entry's requirement order. Left: the test filters mails by their text, as `notify.test.ts` does.
- Tests: `packages/db/test/t107-money-boundary.test.ts`, "C-P9 (T-137): the mails of an own-account COD order state the COD fee the buyer bears and the amount the courier collects, as the order page does".
- Mutations: Six, each failing the C-P9 test and then restored: BEARER (`orderBill` counts the fee whatever the bearer) and ZERO (`cod` set with no fee) put the lines in the seller-borne order's mail; NOTEXT and NOHTML (the rows left out of one format) fail the text and HTML expectations; CANCELROWS (the rows kept on a cancellation) fails the cancelled mails; CREATEDONLY (the rows on the created mail only) fails the confirmed and shipped mails. A seventh, MODE (no money-mode check), passed in the first round: the check was redundant under `order_financials_money_mode_chk` and was removed.
- Runs: `pnpm typecheck` and `pnpm lint` exit 0; `heavy-run --lock bukalaris-vitest`, the 7 affected files (`t107-money-boundary`, `notify`, `t111-digital-kind`, `t113-bank-transfer`, `t73-mailer`, `jobs`, `rls-contract`): the first run failed the new test (the shared `buyer()` fixture gives no e-mail, so only the seller's mail was sent; every order of the test now gives one), then 83/83 (100 s), 83/83 after the mode check was removed, and 83/83 (90 s) after the review fixes.

### T-138 — A buyer mail when the seller records a refund (C-P9)
- Status: Done 2026-12-16 on `task/t138-refund-mail` (D-66).
- Primary requirement: C-P9 (T-107); ADR-0013 decision 26.
- Finding: the order page lists the refunds the seller recorded (amount, day, method). No mail tells the buyer one was recorded.
- Needs:
  - a migration: `order_notification` allows the event and holds the refund id in its uniqueness, so each refund mails once;
  - `recordSellerRefund` enqueues the mail in its transaction;
  - the mail names the amount, the day and the method in the buyer's words, and never the seller's note or reference (as the page);
  - tests with a mutation check.
- Outcome (D-66):
  - **Enqueue.** `recordSellerRefund` (`seller/commerce/orders.ts`) calls `enqueueRefundNotification` (`ops/jobs/notify.ts`) in its own transaction. The job is keyed `notify:<order>:refunded:<refund>:buyer`. It is for the buyer only, and only when the order carries an e-mail.
  - **Worker.** The worker reads the refund's amount, day and method under the same store and order, and nothing else of it. The mail's lead says, in order:
    - "<toko> mencatat refund untuk pesanan Anda.";
    - `Refund Rp … · <day> · <method in the buyer's words>`;
    - the order page's sentence "Dibayar langsung oleh <toko> dan dicatat pada pesanan ini. Hubungi penjual bila belum Anda terima."

    The usual order summary and the signed link follow.
  - **Labels.** `BUYER_REFUND_METHOD_LABEL` moved from the order page into `notify.ts`, so the page and the mail share one set of words.
  - **Seller form.** When the order carries an e-mail, the refund form says the buyer gets one with the amount, the day and the method, and that the reason and the reference are not sent (review finding 3).
  - **Migration 0039.**
    - `order_notification.refund_id` is added.
    - The unique key becomes `(order_id, event, recipient, to_email, refund_id)` with `NULLS NOT DISTINCT`.
    - `refunded` joins the event check.
    - `order_notification_refund_chk` holds that a `refunded` row names its refund and goes to the buyer, and that no other row names a refund.
    - `(store_id, order_id, refund_id)` references `order_seller_refund (store_id, order_id, id)`, on delete cascade (refunds are append-only, so only the demo reset deletes one). The new unique key `order_seller_refund_order_uq` replaces `order_seller_refund_order_idx`. The key is added `NOT VALID`, then validated.
    - `bukalaris_app` keeps SELECT on `order_notification` and updates only `to_email` (the T-43 redaction); the registry names the column grant.
- Tests: "C-P9 (T-138): each refund the seller records mails the buyer once, with the amount, the day and the method in the buyer's words, never the seller's note or reference" (`packages/db/test/t107-money-boundary.test.ts`). It checks, in order:
  - two refunds on one order give two mails to the buyer;
  - each mail carries its line in the text and the HTML, with the day written out by hand as the oracle;
  - "Ke metode pembayaran Anda" for an AutoLaris refund, and no provider name;
  - neither the seller's note, nor the reference, nor the provider's name appears in any refund mail's subject, text or HTML;
  - each job's payload is the four ids and nothing else;
  - each refund has its own notification row;
  - re-running both jobs (a lost lease) sends nothing again;
  - an order without a buyer e-mail enqueues no refund job;
  - the database refuses, each by its constraint's name: a `refunded` row without a refund, another event's row with one, a `refunded` row to the seller (23514), and a row naming another order's refund (23503);
  - the app role cannot change which refund a row names (42501);
  - every order is placed before the refund day is read, so a WIB midnight during the test cannot put an order after its refund day (review finding 4).
- Mutations: Ten (the last three after the review), each failing the T-138 test with a named assertion and then restored; the first seven ran again on the reviewed test:
  - NOENQ (no enqueue in `recordSellerRefund`): "one mail, to the buyer" (`[]`).
  - ONEKEY (the job key without the refund id): the second refund's mail is missing (1 of 2).
  - OLDUQ (migration 0039 keeps the old unique key): the second refund's mail is missing (1 of 2).
  - NOCHK (no `order_notification_refund_chk`): a `refunded` row without a refund is `allowed`.
  - SELLERWORDS (the seller's method labels): the line "… · Ke metode pembayaran Anda" is missing.
  - NOTE (the worker reads the seller's note and prints it): "never the seller's note or reference".
  - NOEMAIL (no e-mail check at enqueue): the order without an e-mail gets a refund job.
  - SELLERREFUND (the check without its recipient clause): a `refunded` row to the seller is accepted.
  - NOFK (no foreign key): a row naming another order's refund is accepted.
  - APPUPDATE (the app role keeps UPDATE on the whole table): rewriting the refund id gives `23505`, not `42501`.
- Migration on a populated copy of the dev database (`create database … template bukalaris`), as `bukalaris_owner`, after the review fixes: 35 → 40 migrations applied. The 141 notification rows across 4 events are kept and `refund_id` is null on all of them. The five constraints are valid and read as intended. `order_seller_refund_order_idx` is gone. `bukalaris_app` holds SELECT on the table and UPDATE on `to_email` only. A duplicate of an existing row is still refused (23505). The dev database holds no refunds, so the new unique key was built on an empty table; it cannot fail on rows, because `id` is the primary key.
- Runs: `pnpm typecheck`, `pnpm lint` and `pnpm map:check` exit 0. `heavy-run --lock bukalaris-vitest`, the 15 affected files (`t107-money-boundary`, `notify`, `privacy`, `rls-contract`, `rls`, `fulfillment`, `jobs`, `t73-mailer`, `t111-digital-kind`, `t112-digital-delivery`, `t113-bank-transfer`, `t33-erasure-replay`, `t37b-money`, `t48-copy-guard`, `t108-membership`): 225/225 (242 s). Clean build, then `e2e/t107.spec.ts` and `e2e/notify.spec.ts` on desktop (records a refund in Seller Admin and reads it on the buyer's order page with the worker running): 3 passed. After the review fixes: `pnpm typecheck` and `pnpm lint` exit 0; the same files plus `demo` (the demo reset now cascades a refund's notifications): 16 files, 226/226 (277 s).
- Rendered evidence (batch 4): the T-107 e2e spec gives the refunded order's buyer an e-mail. It checks that the seller's refund form carries the mail note, and that the test order, with no buyer e-mail, shows none. The desktop run passed, and its screenshot of the form was looked at by the builder only (no independent visual verdict).
- Independent review (a separate agent, 2026-12-16): approve with notes; no High or Medium finding. Fixed:
  - 1: the foreign key's absence was argued wrongly (only a NO ACTION key breaks the demo reset), and "the worker is the only writer" was not enforced. Now a cascading key and the `to_email` column grant (D-66 amended).
  - 3: the seller form says the buyer is mailed.
  - 4: the test could fail around WIB midnight.
  - 5: the payload, every mail's subject, and the constraint names are checked.
  - 6: the payload and the check require the buyer as the recipient.
  - 7: the mail's day formatter keeps `tanggalIso`'s rule (a value that is not `YYYY-MM-DD` is shown as is). It is not shared, because a client bundle imports `apps/web/src/lib/format.ts`.
  - 8: the records, and the SC-13 row of ARCH-5 names `enqueueRefundNotification`.

  Finding 2 (pre-existing): the worker read the buyer's address before its transaction, so a redaction that committed in between left the address in a new notification row. It became T-141.

### T-139 — Seller saves and the worker do not wait without bound for orders that hold a product's affiliate offer (D-64 follow-up)
- Status: Done 2026-12-16 on `task/t139-offer-touch-job` (D-67).
- Primary requirement: the D-64 open note (docs audit G5, second review); no new requirement.
- Finding: a price edit, a new variant and every image write touched the product's `affiliate_offer` row inside the seller's save. An order in flight holds that row shared, so during a flash sale on a product with an affiliate offer the save could wait for as long as orders kept coming.
- Needs:
  - a migration: the three triggers leave the D-50 job instead of the synchronous touch; the product trigger keeps its touch (its writers hold the product for update);
  - the registry and the JOB-20 row follow the renamed function;
  - a race test with a mutation check.
- Outcome (D-67):
  - **Migration 0040.** `affiliate_stock_enqueue` is renamed `affiliate_offer_touch_enqueue` and reads the old row on a delete. `affiliate_variant_touch` (price), `affiliate_variant_insert_touch` and `affiliate_media_touch` call it. The stock trigger follows the rename.
  - **Registry.** The definer entry is renamed; owner-only, no EXECUTE grant.
  - **Worker (review fix).**
    - `affiliate_offer_stock_touch` now takes the offer `FOR UPDATE SKIP LOCKED` and returns whether it touched it.
    - When an order holds the offer, the handler leaves the touch as a new job 30 s later (`stock:<product>:after:<job>`). The shared worker never waits for an order, and a long sale spends no attempt.
  - **Offer writers (review fix).** `optInProduct` (re-activating an offer), `setOfferStatus` and `setOfferRate` wait at most 5 s for orders, then answer busy. They use `lockProduct`'s bound, which now takes the busy wording.
  - **Images (review fix).** The media trigger fires on an insert, a delete and a change of `position` or `product_id`. An alt edit leaves no touch: the projection reads an image's id and position only.
  - **Migration safety (review fix).** 0040 starts with `SET LOCAL lock_timeout = '5s'`, as 0034 and 0036 do.
- Tests: "a price edit, a new variant, an image move and an image removal commit while an order holds the offer; the worker skips the held offer and touches it later; the offer's own writers answer busy after 5 s (T-139, D-67)" (`packages/db/test/t52-race.test.ts`). While another transaction holds the offer `FOR SHARE`, it checks, in order:
  - a price edit, a new variant, an image move and an image removal each commit within 3 s, and leave one touch job each;
  - an alt edit leaves no touch;
  - the worker's drain returns within 3 s, the revision has not moved, and each touch is left for later once;
  - pausing the offer, changing its rate and opting the product in again each answer `busy` (all three at once, within 9 s).

  After the hold ends and the later touches are due, the drain leaves none pending and the revision has grown.
- Mutations: Ten on the reviewed test (the first four as before T-139's review, run again), each failing it with a named assertion and then restored:
  - SYNCPRICE (the price trigger back on the synchronous touch): "a price edit" reads "waiting for the order".
  - SYNCINSERT (the new-variant trigger back): "a new variant" reads "waiting for the order".
  - SYNCMEDIA (the media trigger back): "an image move" reads "waiting for the order".
  - NODELETE (the function reads the new row only): "one touch job per save" gets 3 of 4.
  - WAITTOUCH (the worker's touch without `SKIP LOCKED`): "the worker" reads "waiting for the order".
  - NOSUCCESSOR (no later job when the offer is held): "each touch left for later, once" gets none.
  - ALTJOB (the media trigger on every update): "an alt edit leaves no touch" gets 5.
  - NOBOUNDSTATUS, NOBOUNDRATE and NOBOUNDOPTIN (each offer writer without the bound): "pause, rate and opt-in" reads "waiting for the order" for that writer.
- Migration on a populated copy of the dev database (`create database … template bukalaris`), as `bukalaris_owner`, after the review fixes: 35 → 41 migrations applied.
  - `affiliate_offer_stock_touch` returns a boolean, is a security definer with `search_path=pg_catalog, pg_temp`, and is executable by its owner and `bukalaris_platform` only.
  - The media trigger fires on `INSERT OR DELETE OR UPDATE OF position, product_id`.
  - A price edit on a product given an offer left the revision at 1 and one touch job. The worker's touch on that offer, held by no order, returned true and raised the revision to 2 (rolled back).
- Runs: `pnpm typecheck` and `pnpm lint` exit 0. `heavy-run --lock bukalaris-vitest`, the 15 affected files (`t52-race`, `t52-catalog`, `t52-checkout`, `t52-click`, `t52-literal-scan`, `t52-policy`, `t52-schema`, `t108-membership`, `rls`, `rls-contract`, `catalog`, `content`, `t25-media-variants`, `demo`, `jobs`): 312/312 (222 s). After the review fixes:
  - `pnpm typecheck` and `pnpm lint` exit 0.
  - The first run failed `t52-literal-scan`: the 30 s delay was a literal in `jobs.ts`. It is now `OFFER_TOUCH_RETRY_MS` in `affiliate/settings.ts`.
  - The second run failed once in `t52-race`'s D-64 overlap test, which checks a product without an offer and which this change does not touch. The test missed its 1 s polling window for the save's second wait while the machine's load average was about 5. The rerun passed.
  - Third run: 15 files, 312/312 (236 s), then the ten mutations.
- Independent review (a separate agent, 2026-12-16): request changes. Fixed:
  - High: the first version moved the unbounded wait into the worker. The worker serves every store, so a touch waiting on a held offer would have stopped every store's jobs. Now it skips and retries later.
  - Low: 0040 had no lock timeout.
  - Low: the title and D-67 claimed more than the change gave. The offer's own writers still waited without bound; now they are bounded too.
  - Nit: the test only checked the revision. Its comment no longer claims the projection; `t52-catalog` covers what the projection writes.
  - Nit: an alt edit left a pointless touch.
  - Nit: the job and function names kept from D-50 are now stated in D-67, and the offer's revision comment is corrected.

  Kept, recorded as a ceiling in D-67: the unused branches of `affiliate_product_touch`, and no coalescing of later touches.

### T-140 — Dependency upgrades of 2026-12-16 (late): ESLint 10 and the patch releases; the remaining majors deferred with reasons (D-68)
- Status: Done 2026-12-16 on `task/t140-deps`.
- Primary requirement: none in the PRD. The owner asked on 2026-12-16 to update the system where it needs it ("update juga sistem jika ada yang perlu di update").
- Finding: `pnpm outdated -r` listed four majors (ESLint 10, TypeScript 7, postgres.js 4, @types/node 26) and three patch or minor releases (lucide-react 1.92.0, tw-animate-css 1.5.0, sharp 0.35.6). ESLint 9 reached end of life on 2026-08-06.
- Outcome (D-68):
  - **Bumped:** `eslint` 9.39.5 → 10.17.0 (apps/web); `lucide-react` 1.91.0 → 1.92.0, `tw-animate-css` 1.4.0 → 1.5.0 (apps/web); `sharp` 0.35.5 → 0.35.6 (apps/web, packages/db). Exact pins, as before.
  - **ESLint 10 checked, not assumed:**
    - The config needs no change: flat config, and lookup from the linted file's directory finds the same `apps/web/eslint.config.mjs`.
    - `pnpm peers check` reports that `eslint-plugin-import` 2.32.0, `eslint-plugin-jsx-a11y` 6.10.2 and `eslint-plugin-react` 7.37.5 do not list ESLint 10 yet, as the Next.js ESLint page says. The workspace sets no strict peers, so this is a warning.
    - A probe file with deliberate faults gave the same six findings, at the same lines and severities, under 9.39.5 and 10.17.0. The rules were typescript-eslint `no-unused-vars` twice, `react-hooks/rules-of-hooks`, `@next/next/no-img-element`, `jsx-a11y/alt-text` and `react/jsx-key`. So the bundled plugins run under 10 and are not silently skipped.
    - The whole app lints clean.
  - **Deferred, D-68:** TypeScript 7, postgres.js 4 and @types/node 26, with reasons and revisit triggers.
- Runs: `pnpm lint` (now ESLint 10.17.0) and `pnpm typecheck` exit 0. `heavy-run --lock bukalaris-vitest`, the six suites that render images through sharp (`content`, `demo`, `landing`, `t25-media-variants`, `t3-sc03`, `t46-promotions`): 65/65 (67 s). `heavy-run --lock bukalaris-env`: a clean `pnpm build` exit 0, then `e2e/ui-shell.spec.ts`, `e2e/ui-public.spec.ts` and `e2e/t25-images.spec.ts` on desktop: 16 passed (the icons, the animation utilities and the image pipeline). The full suite runs with the batch.

### T-141 — A buyer mail recorded while a redaction runs leaves no address behind (SEC-19, T-138 review finding 2)
- Status: Done 2026-12-16 on `task/t141-redaction-race`.
- Primary requirement: SEC-19 (redaction of buyer personal data, T-43).
- Finding (T-138 review, pre-existing): the order mail worker read the order, and so the buyer's address, before it opened the transaction that records the notification. A redaction that committed in between had already overwritten the order's notification rows. The worker then inserted a new row with the real address, and a later redaction skips an order it already redacted, so the address stayed. The mail itself lost its body (`mail_enqueue` drops it once `order_redaction` exists), but not the row.
- Needs: the worker reads the order inside that transaction under a lock a redaction waits for; a race test with the real redaction; a mutation check.
- Outcome:
  - **Worker (`ops/jobs/notify.ts`).** The `order.notify` handler opens its transaction first, takes `FOR SHARE` on the order row, and reads the order, the refund and the recipients through it.
  - **Why it holds.** Every redaction path (the seller's, the retention job's and the restore replay's) locks its orders for update, in id order, before it overwrites anything (`scrubOrders`, since the review). If the redaction holds the order first, the worker waits, then reads no buyer address and records no buyer row. If the worker holds the order first, the redaction waits for its commit and then finds the new row and mail. The worker's lock is `FOR SHARE`, not `FOR KEY SHARE`: it also waits for a plain update of the order, the only lock retention and the replay took before the review.
  - **Retention (review fix).** Retention reads its list of stale orders before any lock. An order a seller redaction recorded meanwhile no longer fails the store's run on the record's key (`23505`, which also skipped every later store of that run): `redactRows` records with `ON CONFLICT DO NOTHING`, leaves that order to the seller's record, and audits only the orders it recorded.
  - **Cost.** A seller's write to the same order waits for the worker's short transaction (a notification row and a mail row).
- Tests: "T-141: a buyer mail the worker sends while a redaction runs leaves no buyer address behind: the worker reads the order under a share lock" (`packages/db/test/privacy.test.ts`). It runs the real seller redaction and the real handler, and checks, in order:
  - another transaction holds the order's "created" buyer notification row, so the redaction pauses after it has updated the order, just before it overwrites that row;
  - the worker runs the buyer's "confirmed" job meanwhile and waits on the order;
  - after the hold ends, the redaction redacts one order;
  - no buyer notification row holds the address, there is no buyer row for "confirmed", and no mail of the order holds the address.

  Since the review, the test waits for the two statements it means: the redaction's overwrite of the buyer rows, then the worker's share lock (or, before T-141, its insert). Its background transactions are settled even when it fails. Three more tests (same file, retention job):
  - "T-141 review: a retention run that starts while the worker's buyer mail is still open waits for it, then strips that row and mail too". The worker's mailer stays open after the notification row and the mail exist. Retention starts, and the test sees it wait for the worker's backend. After the release, both buyer rows read `[dihapus]` and no mail of the order keeps the address.
  - "T-141 review: retention takes each order before its shipment, as a tracking read does, so the two wait in turn instead of deadlocking". A transaction takes the order `FOR SHARE`, as `applyTracking` does. Retention waits for it, and then that transaction takes the shipment `FOR UPDATE`. Both finish, and retention strips the shipment's provider text.
  - "T-141 review: an order a seller redacts while retention runs keeps the seller's record; retention goes on with the next store". A seller redaction is paused after it has locked and scrubbed the order. Retention lists the order, waits, and after the release leaves the order to the seller's record. It then redacts the next store's order; there is one audit row for the first store, the seller's.
- Mutations: Two, each failing the T-141 test with "no buyer address left behind" (the real address stayed in a buyer notification row next to the overwritten one) and then restored:
  - OUTSIDE: the handler reads the order before its transaction, as before T-141.
  - NOLOCK: it reads the order inside the transaction without `FOR SHARE`.

  After the review, OUTSIDE and NOLOCK ran again against all four T-141 tests and fail the T-141 test alone, at the same assertion. Four more, each failing and then restored:
  - KEYSHARE_NOSCRUBLOCK (the reviewer's first regression: a key-share lock in the worker, and no order lock in the scrub). The retention test fails at "every buyer row stripped, the worker's too": the worker's row kept the address. The T-141 test fails too, since no worker waits at a share lock any more. So does the lock-order test, with a deadlock.
  - REORDER_NOSCRUBLOCK (the second regression: the order update after the mail and notification overwrite, and no order lock in the scrub). The retention test fails at the same assertion. The lock-order test fails with a deadlock. The stale-list test fails because retention now waits at the notification rows instead of the order.
  - NOSCRUBLOCK (no order lock in the scrub). Only the lock-order test fails, with `deadlock detected` (40P01): retention held the shipment and waited for the order the tracking read held, which then waited for the shipment.
  - NOCONFLICT (the record without `ON CONFLICT DO NOTHING`). Only the stale-list test fails: 23505 on `order_redaction_store_id_order_id_pk`.
- Runs: `pnpm typecheck` and `pnpm lint` exit 0. `heavy-run --lock bukalaris-vitest`:
  - The T-138 set of 16 files with the new test: 226 passed. The new test failed only in its lock-wait detector: it read `pg_stat_activity` as the platform role, which cannot see the app role's wait. It now reads it as the superuser, as `t133-key-rotation` does.
  - Then `privacy` and `notify`: 20/20.
  - The T-141 test five times in a row: 5/5.
- Independent review (a separate agent, 2026-12-16, static): approve with notes. The fix holds on all three redaction paths, and the worker's share lock creates no deadlock cycle. Fixed:
  - Medium: the test covered only the seller path, which locks the order first. Two regressions would reopen the leak on retention and the replay and still pass it: a key-share lock in the worker, or the mail and notification overwrite moved above the order update. The retention test above now fails on each of them, as the mutations show.
  - Low (pre-existing): retention and the replay did not lock their orders first. A retention run and a tracking read (order shared, then the shipment) could deadlock, and the abort skipped every later store of that cleanup run. A seller redaction committed between retention's list and its write failed the run on the record's key. The scrub now locks the orders first; the record tolerates the seller's.
  - Nit: the lock-wait detector counted every waiter of the database, and the background transactions were not awaited on failure.

  Recorded as T-142: the booking job writes the provider's status and error text without the lock-check-scrub step of `applyTracking`.
- Runs after the review:
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - The first run failed the three new tests in their setup: a COD order awaiting confirmation is cancelled with `reject`, not `cancel`. The tests were fixed.
  - `heavy-run --lock bukalaris-vitest`, the 15 files that run a redaction path: 330/330 (314 s). They are `privacy`, `notify`, `t33-erasure-replay`, `t45-abandoned`, `t47-shipment-privacy`, `t108-membership`, `t111-digital-kind`, `t112-digital-delivery`, `t50-access`, `t57-buyer`, `t57-normalize`, `t73-mailer`, `rls-contract`, `fulfillment` and `jobs`.
  - The four T-141 tests three times in a row: 4/4 each.

### T-142 — Booking writes after a redaction: the booking job's provider text gets the redaction check (SEC-19, T-141 review finding 3)
- Status: Done 2026-12-17 on `task/t142-booking-redaction`.
- Primary requirement: SEC-19 (redaction of buyer personal data, T-43).
- Finding (T-141 review, pre-existing): `shipment.book` reads the buyer's contact outside any transaction (`bookingInput`). It stores the provider's status as returned (`recordBooking`), and its error text (`lastError`) outside any transaction. Neither write takes the order lock or does the check-and-scrub that `applyTracking` does. A redaction with an override that lands while a booking is in flight therefore leaves provider text written after it, and later redactions skip the order. The booking never stores the contact it read, so this is not the T-141 race. Whether booking responses or errors ever carry personal text depends on the provider.
- Needs:
  - the booking's writes of provider status and error text take the order `FOR SHARE` first and, when the order has an `order_redaction` row, store only a status code and a stripped error (`applyTracking`'s rule);
  - a race test with a mutation check.
- Outcome (`shipping/fulfillment.ts`):
  - **Guard.** `bookingGuard` takes the order `FOR SHARE`, the row every redaction locks first (T-141 review), and reads whether the order has an `order_redaction` row, as `applyTracking` does.
  - **Result.** `recordBooking` runs under the guard. On a redacted order it keeps the provider's status as `applyTracking` would: a status code stays, and free text becomes `[dihapus]`. The resi, the status mapping and the order's move to shipped are unchanged, and a status event already keeps a code only.
  - **Errors.** The three error writes after the provider call (unknown outcome, refusal or failure, retry) go through `setBookingError`, under the same guard. On a redacted order the error is kept as `[dihapus]`, which is what the redaction does to any error it finds.
  - **Why it holds.** If the redaction commits first, the booking stores no provider text. If the redaction holds the order, the booking's write waits for it and then sees the record. If the booking holds the order first, the redaction waits for its commit, and its shipment scrub then finds the text.
  - **Not changed.**
    - The booking reads the buyer's contact before the provider call and sends it to the courier, as before. This task covers only what the booking stores.
- Tests: three in `packages/db/test/fulfillment.test.ts` ("T-142: booking writes after a redaction (SEC-19)"). A booking adapter stops in `createOrder` until released:
  - "a redaction that commits while the courier books leaves no courier text on the shipment: its status is kept as a code only": the courier answers "Diterima oleh Budi Santoso", and the shipment is booked with its resi and the status `[dihapus]`;
  - "a courier error that names the buyer, answered after a redaction, is kept as [dihapus]": a 422 naming the buyer ends `failed` with the error `[dihapus]`;
  - "a courier answer that arrives while a redaction runs waits for it, then keeps no courier text": the redaction pauses after it has locked the order and run its shipment scrub (nothing to scrub yet), because another transaction holds the buyer's "created" mail row. The courier answers, the test sees the booking wait for the redaction, and after the release the status is `[dihapus]`.
- Mutations: Three, each failing named T-142 tests and then restored:
  - NOSCRUBSTATUS (the result keeps the courier's text): the first and the third test keep "Diterima oleh Budi Santoso".
  - NOSCRUBERROR (an error keeps the courier's text): the second test keeps the error naming the buyer.
  - NOLOCK (the guard without the share lock): the third test. The redaction's shipment scrub ran before the courier answered, and it found nothing to scrub, so it left the shipment row unlocked. The booking then writes the courier's text without waiting. It waits only at the order's move to shipped. After the redaction commits, the text is still there.
- Runs: `pnpm typecheck` and `pnpm lint` exit 0. `heavy-run --lock bukalaris-vitest`, the nine files that drive a booking or a redaction (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 135/135 (156 s); the three T-142 tests three times in a row: 3/3 each.
- Independent review (a separate agent, 2026-12-17): APPROVE WITH NOTES. Its four findings are fixed in the follow-up below; two older problems it found are recorded as T-144 and under "Still open".
- Review follow-up (2026-12-17, same branch):
  - **Finding 1 (Medium), three error and status writes without a failing test.** The unpaid branch of `recordBooking`, the `unknown` outcome and the 409/429 retry could each go back to keeping courier text without any test failing.
    - The catch block now makes one `setBookingError` call for every outcome. The unknown, refusal or failure, and retry patches are chosen first, so no error write can bypass the redaction check.
    - New cases: an unpaid booking (no resi) keeps no courier text; a status code (`PENDING PICKUP`) stays while free text becomes `[dihapus]`; a 429 naming the buyer ends `queued` with `[dihapus]`.
  - **Finding 2 (Low), a new deadlock between a booking error write and a tracking read.** The tracking read took the order `FOR SHARE`, then the shipment, then the order `FOR UPDATE` in `shipOrder`. A booking error write that took the order shared in between waited for the shipment, and the read's upgrade waited for the booking.
    - `applyTracking` now takes the order `FOR UPDATE` from the start, the mode its transaction needs later.
    - This also removes the older cycle between two tracking reads of one parcel (a webhook read and the sweep), which the review found by reasoning. The new test reproduced it before the fix: SHARELOCK below.
    - `bookingGuard` keeps its share lock: every other transaction that locks the order and then the shipment now takes the order `FOR UPDATE`, so it waits before it holds the shipment.
    - `test/privacy.test.ts` simulates a tracking read's locks by hand; its simulation now takes the order `FOR UPDATE` too.
  - **Finding 3 (Low), courier text in the job row.** A retried 409/429 rethrew the courier's error, so `job.last_error`, the worker's JSON log line and the Owner console's job list kept it past a redaction. The job now records `Booking deferred: HTTP <status>, nothing created; retried with backoff.`; the courier's text stays on the shipment row, where a redaction finds it. The 409 retry test asserts the new job error.
  - **Finding 4 (Nit).** The redaction-during-booking tests now settle the worker in `finally`, as the third test did.
  - Tests: `packages/db/test/fulfillment.test.ts`:
    - "T-142: booking writes after a redaction (SEC-19)": three booking answers (a resi, unpaid, a status code), two errors (422, 429), and the redaction paused at the buyer's mail row;
    - "T-142 review finding 2: booking and tracking writes on one order wait in turn": a booking error written while a tracking read holds the order and the shipment, and two tracking reads of one parcel. Each pauses the read at its status-event insert by holding `shipment_status_event` in SHARE mode.
  - Mutations, each failing named tests and then restored:
    - NOSCRUBSTATUS (the result keeps the courier's text): the resi case, the unpaid case and the paused-redaction test fail.
    - NOSCRUBERROR (an error keeps the courier's text): the 422 and 429 cases fail; the shipment keeps "Mengantar: penerima Budi Santoso 081234567890 tidak valid".
    - NOLOCK (the guard without its share lock): the paused-redaction test fails.
    - SHARELOCK (`applyTracking` takes the order `FOR SHARE` again): both deadlock tests fail with `PostgresError: deadlock detected`. This reproduces the new cycle and the older one between two reads.
    - UNPAIDBRANCH (the unpaid branch writes `r.providerStatus`): the unpaid case fails.
    - ALWAYSREDACT (a redacted order's status code is dropped as well): the status-code case fails.
    - RETHROW (a retried booking rethrows the courier's error): the 429 case and the 409 retry test fail; the job keeps "Budi Santoso 0812…".
  - Runs:
    - `pnpm typecheck` exit 0.
    - `heavy-run --lock bukalaris-vitest`, the nine files that drive a booking, a tracking read or a redaction (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 140/140 in 188.4 s.
    - The T-142 tests, the two deadlock tests and the 409 retry test, three times in a row: 9/9 each.
  - Still open (older, found by the review):
    - Upper-case free text (for example `DITERIMA OLEH BUDI SANTOSO`) passes `PROVIDER_CODE_RE`, the rule the redaction and the tracking read share, and is kept as a code. Tightening it changes the shared rule in SQL and TypeScript; not done here. Closed by T-147 (D-71).
    - With two workers, a booking error written after a concurrent tracking read booked the parcel overwrites the shipment's state: T-144.

### T-143 — Seller Admin reaches the storefront by its public address on split hosts (DOM-5, T-136 finding)
- Status: Done 2026-12-17 on `task/t136-store-brand`.
- Primary requirement: DOM-5 (exact-host dispatch, `docs/08-DOMAIN-ROUTING.md`), and its link-origin table ("Storefront pages … product URL preview in Seller Admin: the store's primary origin from `storeLinks`").
- Finding: the seller host (`app.<root>`) serves `/seller`, sign-in and a few shared paths, and answers 404 for any other path (`dispatchHostPath`, case `seller`). Seller Admin still reaches the storefront by its path, which only the one-host path mode serves:
  - "Lihat toko" in the Seller Admin top bar (`(seller)/seller/layout.tsx`) and the store address in Settings link to `/s/<slug>`;
  - the theme preview (SC-35) draws product images from `/s/<slug>/media/<id>`.

  Local runs and the desktop and phone e2e projects use the one-host path mode, where these work. The T-136 logo already uses a Seller Admin route (HTTP-37).
- Needs: the store's public address for a link (the store host on split hosts, `/s/<slug>` in path mode), the preview's product images through a Seller Admin route, and a host-mode e2e that opens both.
- Outcome:
  - **Links.** `storefrontUrl(slug, path)` (`lib/storefront.ts`) gives a store's public address from configuration (`storeLinks`): its own host on split hosts, `/s/<slug>` on the platform origin in the one-host path mode. It is used by:
    - "Lihat toko" in the Seller Admin top bar;
    - the store address in Settings, which now shows the full address;
    - the public links in the collection, page and landing-page lists and their editors;
    - the landing-page preview's store link;
    - the store link on the Owner console's store page (SA-03), whose host serves no storefront path either.
  - **Theme preview (SC-35).** `HomeView` and `ProductGrid` take an `imageBase`. The preview draws each product's images through the Seller Admin image route `/seller/products/<id>/media/<mediaId>` (HTTP-14), as the landing-page preview already did. The logo comes through HTTP-37.
  - **Found on the way, fixed:** HTTP-14 resolved the seller's first store and ignored the store switch, so after a switch the product editor's images answered 404. The preference is now read in one place (`storePreference`, `lib/context.ts`) by the pages, HTTP-14 and HTTP-37. `sellerContext` honours it only for a member of that active store, as before.
  - **Not changed:**
    - `promotions/actions.ts` revalidates `/s/<slug>/promo`, the internal route path that the store host rewrites to; it is right as it is.
    - The Storefront API's `canonical_path` (`docs/openapi.yaml`) stays the path-mode path. Whether a channel should get the store's address instead is an API contract question, left to the API's own task.
- Tests: `apps/web/e2e/host-mode-t143-seller-links.spec.ts` runs on split hosts, as production does:
  - "Lihat toko" carries the store's configured address, the old path answers 404 on the seller host, and the link opens the store; Settings links the same address;
  - the theme preview's product image is drawn through HTTP-14 on the seller host and loads;
  - a seller with two stores switches to the second one, uploads a product photo, and its thumbnail loads (HTTP-14 answers 200).
- Runs:
  - `pnpm lint`, `pnpm typecheck` exit 0; `pnpm map:check` ok.
  - `heavy-run --lock bukalaris-env`:
    - Red run first: the new spec against the T-136 build, which has no T-143 code. All three tests failed, each at its own assertion:
      - "Lihat toko" was `/s/<slug>`;
      - the preview image came from `/s/<slug>/media/1`;
      - after the store switch the image route answered 404.
    - Then `pnpm build` (exit 0). At 320 and 1440 px, 106 passed (13.4 min): `t136-brand`, `t10-theme-preview`, `content`, `landing`, `t3-pages`, `t25-images`, `capabilities`, `t116`, `t52`, `t63`, `ui`, `ui-shell`, `t37` and `t50`.
    - The whole `host-mode` project, `host-mode-t143-seller-links` included: 54 passed (1.5 min).
  - Rendered: the Settings address at 320 and 1440 px (`*-t136-seller-settings.png`, not committed). The full address wraps inside the header at 320 px; viewed by the builder.

### T-144 — A booking write never overwrites a shipment a concurrent tracking read already moved on (T-142 review, older problem)
- Status: Done 2026-12-17 on `task/t142-booking-redaction`.
- Primary requirement: the T-39 booking flow (ADR-0006 decision 7, ADR-0013 decision 43: the tracking read is the single writer of parcel state).
- Finding: with two workers, a pay of an unpaid courier order can fail (a timeout, 5xx or 422) after the courier has paid it. If a tracking read finds the resi in between, it books the parcel and ships the order; the booking job then writes `awaiting_balance` and its error over the booked shipment, which keeps its resi while the order is shipped. The success path's "paid, waiting for the resi" write can overwrite it the same way; the next read with a mapped status repairs it.
- Needs: under the order and shipment locks, a booking write applies only while the shipment is still in the state this attempt left it (`booking` for a new order, `queued` for a pay) and its attempt is current; a skipped write ends the job without its follow-ups. The T-142 review test "a booking error written while a tracking read holds the order and the shipment …" then asserts the shipment stays booked.
- Outcome (`shipping/fulfillment.ts`):
  - `bookingWrite` takes the order (`bookingGuard`), then the shipment FOR UPDATE, and writes only while the shipment is where this attempt left it (`booking` for a new order, `queued` for a pay) and the attempt is current.
  - All three writes after the provider call go through it: the error write (`setBookingError`), the "paid, waiting for the resi" write and its read-back job, and `recordBooking`.
  - A skipped write ends the job without its follow-ups: no retry, no COD refusal, no return of the reserved debit. The reservation belongs to the order: when the attempt was replaced, the next attempt holds it. After the review, a definite answer to a blocked attempt is no longer skipped (finding 2 below).
  - This commit left the move to `booking` before the call unconditional. Its reasoning was that a second worker after a lost lease finds `booking` and blocks the shipment. The independent review showed that reasoning wrong (finding 1 below), and the follow-up makes the move a claim.
- Tests (`test/fulfillment.test.ts`):
  - the T-142 review test "a booking error written while a tracking read holds the order and the shipment …" now also asserts the shipment stays booked with the resi;
  - "a pay answered (paid / busy) after a tracking read found the resi …": the shipment stays booked, the order shipped, no second read-back job, and no retry after the 409;
  - "a booking answered after a second worker blocked the shipment …": a lost lease, the second worker blocks the shipment, and the late answer with a resi changes nothing (no resi, no shipped order, no poll);
  - "an error answered for an attempt that was replaced …": the shipment keeps the next attempt queued.
- Mutations: Five, each failing named T-144 tests and then restored:
  - NOGUARD (no state or attempt check): five of the six fail. The T-142 review test "two tracking reads …" passes, because it writes no booking answer. This line first said "all six"; the review corrected it, and the run log shows 5 failed, 1 passed.
    - The T-142 review test: the 422 error was written over the read's booked parcel.
    - Both pay tests: the paid answer put the booked parcel back to `awaiting_balance`, and the 409 answer deferred the job for a retry.
    - The second-worker test: the late resi overwrote the block.
    - The replaced-attempt test: the old error was written.
  - NOATTEMPT (the state check only): "an error answered for an attempt that was replaced …" fails, because the old attempt's error was written over the next attempt's queue.
  - NOSKIPRETURN (the follow-ups run after a skipped write): "a pay answered (busy) …" fails, because the job was deferred for a retry instead of ending.
  - RECORDUNGUARDED (`recordBooking` writes unguarded): "a booking answered after a second worker blocked the shipment …" fails, because the late resi overwrote the block.
  - PAIDUNGUARDED (the paid write unguarded): "a pay answered (paid) …" fails, because the booked parcel went back to `awaiting_balance`.
- Runs:
  - `tsc --noEmit` in `packages/db` exit 0.
  - `heavy-run --lock bukalaris-vitest`:
    - the nine files that drive a booking or a tracking read (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 144/144 in 177.4 s;
    - the T-144 tests and the two T-142 review lock tests, first and then three times in a row: 6/6 each.
- Independent review (a separate agent, 2026-12-17): CHANGES REQUESTED. Two Medium findings, both reproduced against the T-144 commit (994a23c after the batch rebase), two Low findings and three nits. All are fixed in the follow-up commit (D-70).
  - Finding 1 (Medium): a worker's lease could run out during the live re-quote, before its move to `booking`. A second worker then claimed the job, moved the shipment to `booking` and called the courier. The first worker went on:
    - its move to `booking` changed nothing;
    - it then met the account's dispatch lease (409), and its retry write put the shipment back to `queued`;
    - the second worker's resi was skipped by the T-144 guard, and no job was left to book.

    The shipment stayed `queued` with the courier's order unrecorded. Fix: the move to `booking` is a claim, a compare-and-set on `queued` and the attempt (`setShipmentIf`). A worker that loses the claim stops before the provider call.
  - Finding 2 (Medium): an answer that arrived after a second worker blocked the shipment was skipped. That block is the lost-lease branch: `failed` on a platform account, `unknown` on the store's own. So the courier's order and resi were lost. On a platform account the seller could retry, which booked a second courier order, and a definite refusal no longer returned the debit.

    Fix: a definite answer of the same attempt replaces the block (`unknown` or `failed`), or the seller's release of it. A definite answer is a courier order, or a refusal that proves none was made. A retry or an uncertain answer leaves the block.
  - Finding 3 (Low): a deadlock was possible between two booking writes of one shipment: both held the order shared, and one upgraded it in `shipOrder`. It needed finding 1's double run. With the claim, one worker per attempt calls the courier, and the writes of a pay never ship the order. This is recorded on `bookingGuard`.
  - Finding 4 (Low, older): the lost-lease branch wrote without a condition. An answer that committed between its read and its write could be overwritten, for example `failed` over a booked, shipped parcel. Fix: the same compare-and-set, on `booking` and the attempt.
  - Found while fixing: the writes before the provider call were unconditional too. They cover an order no longer bookable, the COD gate and list, no pickup address, no usable account, and a refused reservation. A worker that took over after a lost lease could write `failed` over a booking the first worker had claimed meanwhile. They now go through `setShipmentIf` on `queued`.
  - Nits: the NOGUARD count (five of six, corrected above) and the reservation sentence. The review also named `requestBooking`, which no file of the repository names.
  - Tests (`test/fulfillment.test.ts`, the T-144 block):
    - "a worker whose lease ran out before it claimed the booking stops there; the worker that claimed it records the resi" (finding 1, the reviewer's reproduction);
    - "a worker that took the job after a lost lease writes nothing over the booking the first worker claimed meanwhile" (the writes before the call);
    - "a resi answered after a second worker blocked the shipment replaces the block: the courier's order is kept and never booked twice" (finding 2). It replaces the T-144 test that asserted the block stays.
    - "an answer after a second worker blocked the shipment", for three answers on a COD order whose courier costs Rp 3.000 more than the buyer pays:
      - refused (422): the refusal replaces the block, and the debit comes back as a `shipping_debit_reversal`;
      - timed out, or busy (409): the block and the debit stay, and nothing is queued again.
    - "a second worker's block is not written over an answer recorded after it read the shipment" (finding 4).
  - Mutations: six, each failing named tests, and then restored.
    - NOCLAIM (the move to `booking` without its compare-and-set): the finding 1 test fails. The first worker went on to the account's dispatch lease, and its retry wrote "account dispatch busy" over the second worker's booking.
    - PRECALLUNCONDITIONAL (the writes before the call without the compare-and-set): the "writes nothing over the booking the first worker claimed" test fails.
    - LOSTLEASEUNCONDITIONAL (the lost-lease branch without it): the finding 4 test fails, because the block overwrote the booked shipment.
    - NOBLOCKREPLACE (no answer replaces a block): the resi test and the 422 case fail, because the block stays.
    - ANYBLOCKREPLACE (any answer replaces a block): the 409 and timeout cases fail, because the uncertain answer replaced the block.
    - UNCERTAINDEFINITE (a timeout counts as definite): the timeout case fails.
  - Runs:
    - `pnpm typecheck` exit 0.
    - `heavy-run --lock bukalaris-vitest`:
      - the T-144 tests and the T-142 review finding 2 tests: 12/12, then three times in a row: 12/12 each;
      - the nine files that drive a booking, a tracking read or a redaction (`fulfillment`, `rls-contract`, `t105-mengantar-seller-key`, `t107-money-boundary`, `t111-digital-kind`, `t115-mengantar-lock`, `t47-shipment-privacy`, `t48-orders`, `privacy`): 150/150 in 223.1 s.
    - Two first runs failed on test setup, not on the code:
      - The test stores' courier re-quote equals the buyer's ongkir, so no debit was reserved and there was nothing to return. The block tests now use a COD order whose courier costs Rp 3.000 more.
      - The finding 4 test's own booked row lacked `paid`, which `shipment_resi_chk` requires.

### T-145 — Checkout: an online method disabled under COD still looks selected (UI-10, found by the T-136 visual review)
- Status: Done 2026-12-17 on `task/batch-2026-12-17` (a checkpoint commit first, then this record).
- Primary requirement: UI-10 (the buyer frame) and the checkout form's clarity (UI-9).
- Finding: with "Bayar di tempat (COD)" chosen, the nested online methods are disabled, but the default one (for example "Virtual account BCA") keeps its checked radio and its dark selected border. A buyer can read it as chosen alongside COD. Seen in `desktop-t136-checkout-choices.png`.
- Needs: a disabled method drawn without the selected state, without JavaScript (the form works without it), and the purchase e2e checking it at 320 and 1440 px.
- Outcome (`(checkout)/checkout/page.tsx`): the online methods are a sub-choice of "Bayar online".
  - They are hidden while COD or bank transfer is chosen, so none of them can read as chosen beside it. The rule is pure CSS: a `group-has-[…]/pay:hidden` variant on the online methods' fieldset.
  - A browser without `:has` shows them as before. The server reads the channel only for "Bayar online" (`checkout.ts`, `pickStorePaymentChannel`).
- Tests (`apps/web/e2e/t49.spec.ts`; `t106.spec.ts` chooses "Bayar online" before it reads the list):
  - with COD chosen, the online group is hidden;
  - "Bayar online" shows it, with its first method chosen;
  - COD hides it again.
- Runs (`heavy-run --lock bukalaris-env`):
  - `pnpm typecheck`, `pnpm lint` exit 0.
  - Red run: `t49` on the build without T-145 failed at the new check (`expect(group).toBeHidden()`, line 130).
  - After `pnpm build` (exit 0), `t49`, `t106`, `t136-brand`, `checkout2`, `purchase`, `t37`, `orders` and `fulfillment` at 320, 480 and 1440 px: 40 passed, 2 failed. The two failures were the same `t49` check at 320 and 1440 px: the group stayed visible. `host-mode-two-root`: 12 passed.
  - Cause: in a Tailwind arbitrary value `_` means a space. The class's `[value=manual_transfer]` was compiled to `[value=manual transfer]`, an invalid selector, which the minifier reduced to an empty `:has(:is())`. So the rule never matched. A probe with the app's Tailwind 4.3.5 compiler shows the escaped `manual\_transfer` compiling to `[value=manual_transfer]`.
  - After the escape fix, on the batch branch:
    - `pnpm build` exit 0. The built stylesheet has `:where(.group\/pay):has(:is(input[name=paymentMethod]:not([value=manual_transfer]):checked))`.
    - The same eight specs at 320, 480 and 1440 px: 42 passed (7.3 min).
    - `host-mode-two-root`: 12 passed.
- Rendered:
  - COD chosen: `t136-checkout-choices` at 320 and 1440 px;
  - "Bayar online" chosen: `t106-checkout-channels` at 320 and 1440 px.
  - Viewed by the builder; the PNGs are not committed.
- Independent visual review (a separate agent, 2026-12-17): PASS, with no REVISE item.
  - With COD chosen, only COD reads as chosen; the list leaves no legend, line or gap behind.
  - Under "Bayar online", the indented list with its left line reads as a sub-choice, with exactly one method chosen.
  - The hint and the legend stay as they are: the legend's "jika membayar online" keeps the no-`:has` fallback honest.
  - At 320 px nothing overflows, and every option is a whole-card target of about 64 px.

### T-146 — Close the vite advisory GHSA-p4f5-76q4-ffq7 in the production audit (found by CI on PR #81)
- Status: Done 2026-12-17 on `task/batch-2026-12-17`.
- Primary requirement: PR-14 (SEC-15)
- Risk Level: R3
- Finding:
  - CI's production audit (`pnpm audit --prod --audit-level high`) failed on PR #81 (run 49887723153) with a critical advisory, "Vite: Network-exposed development server permits remote code execution". It was published 2026-12-16 17:26 UTC, and the vulnerable range is `>=8.3.0 <8.3.7`.
  - The production tree reaches vite through `better-auth > vitest > vite`, and the T-96 override pinned 8.3.5.
  - `main` fails the same step since the advisory was published; no code of this batch is involved. Nothing in production runs vite; it is the test runner's bundler.
- Change:
  - The T-96 override `vite: 8.3.5` becomes `8.3.8`: the latest 8.3 patch, released 2026-11-11. The fix is in 8.3.7.
  - The lockfile moves vite to 8.3.8 and its `rolldown` to 1.2.19; better-auth's and vitest's entries change only in their resolved peer.
- Evidence:
  - `pnpm audit --prod --audit-level high` exit 0. Two moderate advisories remain (esbuild and semver), below the blocking level, as in the failed run.
  - `auth-csrf`, `client-ip` and `notice-token` on vite 8.3.8: 55/55.
  - The full suite and the e2e run in CI on this branch.


### T-147 — A courier status is kept only as a documented category where nothing revisits it (SEC-19, T-142 review, older finding)
- Status: Done 2026-12-17 on `task/t147-provider-codes`.
- Primary requirement: SEC-19 (redaction of buyer personal data, T-43).
- Finding (T-142 review, recorded under T-142 "Still open"): upper-case free text such as `DITERIMA OLEH BUDI SANTOSO` passed `PROVIDER_CODE_RE` (`^[A-Z]+([ /_-][A-Z]+)*$`, at most 40 characters). Three places used that rule:
  - the status history, the webhook inbox and foreign parcels (`storableCategory`). No redaction revisits these tables, and the history and the inbox are append-only by grant, so a receiver's name stayed for good;
  - the redaction's shipment scrub (`redactShipments`, SQL);
  - booking and tracking writes of a redacted order (`scrubProviderStatus`).
- Decision: D-71. It is an engineering decision that narrows ADR-0013 decision 42, for the owner to confirm.
- Outcome:
  - `shipping/parcel-state.ts`:
    - `UNMAPPED_CATEGORIES`: the 15 problem categories of the Order Status Reference Sheet that the map leaves raw;
    - `KNOWN_CATEGORIES`: the map's keys plus those;
    - `isKnownCategory`: the value, trimmed, must be printable ASCII and upper-case to an entry;
    - `displayableCategory` keeps the shape rule for the live shipment. The module no longer imports privacy.ts.
  - `seller/commerce/privacy.ts`:
    - `storableCategory` moves here. It stores a documented category trimmed and anything else as `[dihapus]`.
    - `redactShipments` keeps `provider_status` while `upper(btrim(provider_status))` is in the list.
    - `PROVIDER_CODE_RE_SOURCE` is removed.
  - `shipping/fulfillment.ts`: `scrubProviderStatus` keeps a documented category trimmed, which the redaction's SQL also keeps. `sync.ts` imports `storableCategory` from privacy.ts.
  - Unchanged: the shipment of an order that is not redacted keeps the courier's value as received, and the seller still sees an upper-case code there.
- Tests:
  - `t115-mengantar-lock`:
    - "the documented categories are the map plus every problem category of the Order Status Reference Sheet snapshot, which stay unmapped". It reads the snapshot table and checks `isKnownCategory` on edge inputs (`on hold\n`, `ON  HOLD`, `MIßING`, `pıcked up`);
    - "an unknown status category stays raw on the shipment … the history stores the redaction marker" (before: stored as received);
    - "T-147 (D-71): upper-case free text and an undocumented category are stored as the redaction marker in the status history, the webhook inbox and a foreign parcel; a documented problem category is stored as received".
  - `t47-shipment-privacy`:
    - "provider_status stays while it is a documented category and is replaced otherwise, upper-case free text and undocumented codes included". It uses five orders: `ON DELIVERY`, mixed-case free text, upper-case free text, `on hold` and `WAREHOUSE HOLD`;
    - "a redacted order read again with the courier status %j keeps %j on the shipment and in its history" (review finding 2). Four rows: upper-case free text, `WAREHOUSE HOLD`, `on hold\n` and `MIßING`. Each ends with the restore verification (`verifyReplay`, D-52), which runs the redaction's SQL again and must find the order clean.
  - `fulfillment` (the T-142 table): two new rows, upper-case free text and an undocumented code, each answered after a redaction committed.
- Mutations (second run). Each failed its named tests; then the three files were restored and compared byte for byte.
  - REGEXSTORE (`storableCategory` accepts the shape again): the unknown-category test and the T-147 test fail.
  - REGEXSQL (the redaction SQL keeps the shape again): the t47 test fails, and so does the `on hold\n` read, because the restore verification reports the order.
  - NOUPPERSQL (the SQL compares without `upper()`): the same two fail.
  - REGEXSCRUB (both writes of a redacted order keep the shape again): both new T-142 rows and two read rows fail.
  - CALLSITE (only the tracking read's call site keeps the shape, the reviewer's mutation): three read rows fail.
  - NOTRIM (a kept category is stored untrimmed): the `on hold\n` row fails.
  - NOASCII (a category may hold characters outside ASCII): the `MIßING` row and the snapshot test fail.
  - NOUNMAPPED (the problem categories leave the list): the snapshot test, the T-147 test and two t47 tests fail.
  - DROPONE (`CLOSE BY SYSTEM` leaves the list): the snapshot test fails.
- Independent review (separate agent): request changes before merge; no privacy hole. Every writer of the four status columns applies the rule, the SQL never keeps a value the TypeScript rule replaces, and no import cycle was added. Handled:
  - **Major, decision record.** D-71 understated what sellers lose. A tracking read and the account list take `statusCategory`, else `status`. The documentation of `GET /order` lists only `status`, the courier's own status text, so a courier status that is not a category name (for example JNE `RETURN PROCESS`) would be stored as `[dihapus]`. D-71 now states this ceiling, the foreign-parcel loss and the revisit trigger (the first live read). It also says that the review asked for the owner's acceptance.
  - **Minor, test gap.** The tracking read of a redacted order had no upper-case case: putting the old rule back at that call site alone passed all tests. Fix: the four-row read test above. CALLSITE now fails it.
  - **Minor, rows written before the change.** Not rewritten; nothing is provisioned and the fake adapters answer documented categories only. Recorded in D-71.
  - **Nit, SQL and TypeScript.** They disagreed on odd inputs (a tab, a non-breaking space or `ß` around or inside a category), with TypeScript keeping what SQL replaces. A redacted order could then keep a value that a restore's verification reports. Fix: writes store the category trimmed, and a category must be printable ASCII. NOTRIM and NOASCII prove both.
  - **Nit, stale docs.** Fixed: the T-115 report (items 6 and 11), the SC-13 row of ARCH-5 (`docs/04`), the T-142 open item (closed here), `docs/13`.
  - **Outside T-147.** A failed tracking read's provider message still reaches `job.last_error` and the worker's log; T-142's rule covers booking only. This becomes T-148.
- Runs:
  - `pnpm typecheck` exit 0; `pnpm map:check` exit 0.
  - `heavy-run --lock bukalaris-vitest`, first run:
    - the new and changed tests: 10/10;
    - the thirteen files that redact, track, scan or take webhooks: `fulfillment`, `privacy`, `t108-membership`, `t111-digital-kind`, `t112-digital-delivery`, `t115-mengantar-lock`, `t133-key-rotation`, `t33-erasure-replay`, `t45-abandoned`, `t47-shipment-privacy`, `t57-buyer`, `t73-mailer`, `rls-contract`. Result: 289/289 in 306.3 s;
    - the T-142 race rows three times: 5/5 each;
    - six mutations, each failing its tests.
  - After the doc edits: the privacy inventory tests and the snapshot test, 3/3.
  - After the review fixes (second run):
    - the new and changed tests: 14/14;
    - the thirteen files: 293/293 in 287.5 s;
    - the race rows and the read rows three times: 9/9 each;
    - the nine mutations above.
- Second independent review (with T-148): every finding above is resolved. The follow-up makes the redaction's SQL upper-case in ASCII only (`collate "C"`). Details and runs are under T-148.

### T-148 — A failed tracking read keeps no courier text in its job (SEC-19, T-147 review)
- Status: Done 2026-12-17 on `task/t147-provider-codes`.
- Primary requirement: SEC-19 (redaction of buyer personal data, T-43).
- Finding (T-147 review, outside that task, older): a failed tracking read throws the courier's message (`Mengantar: …`).
  - The job runner stores it in `job.last_error`; the worker logs it with the job's outcome (`worker.ts`, `log("job", o)`); the Owner console's job list shows it.
  - None of these is redacted.
  - T-142's rule (the job keeps the HTTP status only) covered the booking job only.
- Outcome (`shipping/fulfillment.ts`, the `shipment.track` handler):
  - A `MengantarError` from the read is rethrown as `Tracking read failed: <kind>, HTTP <status>.`. Since the second review the status is left out when there is none (`Tracking read failed: network.`).
  - The retry with backoff is unchanged, because the runner retries any error.
  - Other errors, such as our own account checks, keep their message.
- Tests (`fulfillment`): "a tracking read that fails with %s naming the buyer keeps no courier text in its job (T-148)". Two rows: an HTTP 404 refusal, and a refusal inside a 200 answer.
- Mutation NOWRAP (the handler rethrows the courier's error):
  - Both rows fail; the job's error reads "MengantarError: Mengantar: paket untuk Budi Santoso 081234567890 tidak ditemukan".
  - The file was then restored and compared byte for byte.
- Runs:
  - `pnpm --filter @bukalaris/db typecheck` exit 0.
  - `heavy-run --lock bukalaris-vitest`: the two rows 2/2; `fulfillment` and `t115-mengantar-lock` 57/57.
- Second independent review (separate agent; T-148 and the T-147 follow-ups): no blocker, no major.
  - Every T-147 follow-up is resolved.
  - T-148 holds on the platform path and on the live seller-key path, up to the dead state: ten attempts, the shipment stays `booked`.
  - Handled in the follow-up commit:
    - **Minor: no test ran the live seller client.** It rebuilds every courier error without the key (`scrubKey`). A rebuild that wrapped the courier's error as a `cause` would bring its text back, because `sanitizeError` prints the cause.
      - New test in `t105-mengantar-seller-key`: "a read answered with HTTP %i naming the buyer keeps no courier text in its job".
      - Two rows, 404 and 200, over a stubbed fetch.
    - **Nit: "HTTP 0".** A network failure, a timeout and the entry gate read "HTTP 0". The message now leaves the status out when there is none. A third `fulfillment` row covers it.
    - **Nit (T-147): the redaction's SQL upper-cased by the database's rules.**
      - Those rules read look-alike letters (`MIſSING`, `DELıVERED`) as documented categories, which TypeScript replaces.
      - They also depend on the locale: a Turkish one would replace `active`.
      - The SQL now upper-cases in ASCII only (`collate "C"`; D-71 decision 2). The T-47 redaction test has a `MIſSING` order.
    - **Nit (T-147): D-71's note on old rows.** It left out `shipment.provider_status` of an order redacted before T-147; that is now added.
    - **Nit (T-147): stale text.**
      - Comments still said "as received" (`parcel-state.ts`, `recordStatusEvent`).
      - `docs/tracks/t45.md` still stated the T-47 rule. It now has a pointer to D-71.
  - Recorded, not changed:
    - **`invalid_shape`.** The job keeps the kind but not our own diagnostic, the schema path. There is one rule for every courier error.
    - **Older, not T-148: the booking re-quote.** Its rethrow sends the price-estimate call's courier text to the job. That request carries only area ids, the weight and the COD amount, so no buyer data.
    - **Latent: four courier wrappers and one payment wrapper keep the provider's error as `cause`.** The courier ones are in `sync.ts`, `shipping.ts`, the tracking read of `linkUnknownBooking` in `fulfillment.ts`, and `checkout.ts`. The payment one is an AutoLaris `listChannels` error in `payments/seller.ts`. None runs inside a job today. One that did would print the provider's text through `sanitizeError`.
    - **Older, no privacy effect: `categoryKey` upper-cases by Unicode rules.** A look-alike such as `DELıVERED` would move the live shipment to `delivered`, while its history row stores `[dihapus]` without a state. No courier is known to send such a value.
- Confirmation by the same reviewer (`5ed87e0`): every item is resolved. Its own wording of the latent wrappers was corrected above.
- Runs after the second review:
  - `pnpm --filter @bukalaris/db typecheck`: exit 0.
  - The new and changed rows: 10/10.
  - The fourteen files (the thirteen of T-147 plus `t105-mengantar-seller-key`): 314/314 in 309.8 s.
  - Mutations, each failing its named tests; the files were then restored and compared byte for byte:
    - NOCOLLATE (the database's upper-casing): the T-47 redaction test, where `MIſSING` was kept;
    - NOWRAP: the three `fulfillment` rows and the two live rows;
    - WRAPCAUSE (`scrubKey` wraps the courier's error as a `cause`): the two live rows only, while the scripted rows pass;
    - HTTPZERO (the status always printed): the network row only.

### T-149 — Next.js 16.5.2 security release (PR-14, SEC-15)
- Status: Done 2026-12-17 on `task/t149-next-security`, folded into the second 2026-12-17 batch.
- Primary requirement: PR-14 (SEC-15).
- Finding: Next.js 16.5.2 (2026-12-15) fixes eight advisories that affect 16.0.0 to 16.5.1, five High and three Moderate. `pnpm audit --prod` did not list them on 2026-12-17; it showed two older Moderate advisories only (esbuild through `drizzle-kit`, semver through `styled-jsx`).
- Applicability, checked against the code:
  - GHSA-4f2j-f7g9-g3gf (High, Server Action redirect chains disclose platform credential headers): Vercel-hosted applications only. Bukalaris is self-hosted (D-23). Not affected.
  - GHSA-rq6j-fh97-5944 (High, a `distDir` inside a public root): `next.config.ts` keeps the default `.next`. Not affected.
  - GHSA-88fg-wmqf-r2vf (High, HEAD requests to a streaming Route Handler): no Route Handler streams. The one large answer, `/admin/issues/export`, is built in memory behind the console gate. Not affected.
  - GHSA-8887-pcm3-cj28 and GHSA-7v27-pfr2-q832 (High, image optimizer denial of service): `images: { unoptimized: true }` (D-54), so `/_next/image` is not used. Not affected.
  - GHSA-v7pf-f7p7-pj9g (Moderate, script through a `<Link>` whose target an attacker influences): every dynamic `<Link>` target found is a fixed path or is built from validated slugs.
    - storefront navigation: collection and page slugs;
    - the promo banner: `^/(products|collections)/[a-z0-9-]+$`;
    - `account/security`: `next` is only `/admin` or `/seller`.
    - No exploitable link was found; the upgrade closes the class.
  - GHSA-v3w4-h9c5-whmh (Moderate, proxy query matchers): the proxy matcher has no query condition, and every surface checks access in the destination. Not affected.
  - GHSA-ccxq-p9j9-rxm5 (Moderate, `next/font/google` with Turbopack): no `next/font`. Not affected.
- Change: `apps/web/package.json` pins `next` and `eslint-config-next` 16.5.2.
  - The lockfile moves `next`, `@next/env`, the `@next/swc-*` binaries, `@next/eslint-plugin-next` and `eslint-config-next`.
  - It also drops a duplicate `@napi-rs/wasm-runtime` 1.2.5; 1.2.6 stays.
- Runs (`heavy-run --lock bukalaris-env`, with 16.5.2 installed):
  - `pnpm audit --prod --audit-level high`: exit 0. Two Moderate advisories, both older: esbuild through `drizzle-kit`, semver through `styled-jsx`.
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `pnpm build`: exit 0 (Next.js 16.5.2, Turbopack).
  - Every e2e project (mobile-320, mobile-480, desktop, host-mode): 413 passed, 7 skipped, none failed (37.4 min).
    - The worker logs four `poll_failed` lines at start-up, because the e2e database is migrated after the worker starts. Earlier runs show the same lines.
- No mutation check: this is a version pin. The fixes are upstream code, and the configurations the advisories need are absent here (above).

### T-150 — postgres.js 3.4.11 and `@types/node` 24.19.5 (PR-14, SEC-15)
- Status: Done 2026-12-17 on `task/t150-pg-patch`.
- Primary requirement: PR-14 (SEC-15).
- Finding: the database driver has two patch releases after the pinned 3.4.9.
  - 3.4.10 (2026-11-30): a query that fails to build no longer breaks its connection.
  - 3.4.11 (2026-12-08): `sql()` runs a value as a tagged template only when it is an Array with a `raw` array. Before, any object with a `raw` array ran as a query. An object from request data passed to a `sql()` helper call could therefore become a query.
  - Bukalaris builds its queries through Drizzle, which sends parameters through `unsafe`. It uses the postgres.js tag directly only in the local role setup and the identity proof, never with request data. The old behaviour was not reachable here.
- The identity guard (`guardPoolClient`, SEC-25) holds any call with a `raw` array until the role proof.
  - That test stays broader than the driver's new one. This is the safe direction: every call the driver runs as a query waits for the proof.
  - A comment now says so. A guard narrower than the driver would let a query run before the proof.
- `@types/node` 24.19.5 follows the Node 24 runtime (`.nvmrc`, Dockerfile). It changes types only.
- Change: the pins in `packages/db` and `apps/web`. The lockfile moves `postgres` and `@types/node`, and the peer strings that name them.
- Runs (`heavy-run`, with 3.4.11 installed):
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - Full `@bukalaris/db` suite: 104 files, 1906/1906 (1538 s).
  - `pnpm build`: exit 0.
  - The specs that drive the database through the web app, on desktop, plus `host-mode-two-root`: 49 passed (3.6 min). The specs are `ops` (database outage and recovery), `purchase`, `checkout2`, `orders`, `fulfillment`, `auth-csrf`, `accounts`, `t82-callers`, `privacy`, `t113` and `t106`.
- No mutation check: a version pin and a comment.


### T-151 — The TikTok pixel's IPv6 beacon in the storefront CSP (SEC-14, PR-20)
- Status: Done 2026-12-17 on `task/t151-tiktok-csp`.
- Primary requirement: SEC-14 (PR-20 pixel destinations).
- Finding: the real TikTok pixel script calls `https://analytics-ipv6.tiktokw.us/ipv6/enrich_ipv6`.
  - The T-106 integration run of 2026-11-16 saw this as a `connect-src` violation (T-125). The host is not in TikTok's published snippet, so `THIRD_PARTY.connect` never listed it.
  - In production a store with the TikTok pixel on would have had the beacon blocked whenever the pixel calls it. The violation shows only in the buyer's browser console: the CSP has no report endpoint.
  - Since T-125 the E2E browser cannot resolve the provider hosts, so no spec saw this again; the 2026-12-16 docs audit kept it as an open gap.
- Change:
  - `apps/web/src/lib/security-headers.ts` adds the origin to `THIRD_PARTY.connect`, with the source of the entry in a comment.
  - `security-headers.spec.ts` builds its expected header from the same list, so it covers the new header without an edit.
  - New test in `apps/web/e2e/t125-third-party.spec.ts`. On the platform home, a fetch to the beacon raises no CSP violation (every HTML surface gets the same policy from `contentSecurityPolicy()`), while a fetch to a host outside the list raises a `connect-src` violation. The second fetch is the control: it proves the page reports violations at all. The browser still cannot reach the host (T-125), so the first fetch fails on name resolution, never on the policy.
- Runs (`heavy-run --lock bukalaris-env`, worktree databases):
  - `pnpm --filter @bukalaris/web typecheck` and `pnpm lint`: exit 0.
  - Mutation: the origin was removed from the list, the app rebuilt, and the new test run on desktop. It failed, with three entries where none were expected. The file was restored and its sha256 matched.
  - `pnpm build`: exit 0. `t125-third-party`, `security-headers`, `signals` and `host-mode-two-root` at desktop and mobile-320: 29 passed and 1 skipped. The skip is the server-level HSTS check, which runs on desktop only by design.
- Not verified: the host list against a live TikTok test event. Doing that needs a real pixel and is a production step (PR-20).

### T-152 — One terminal log line per checkout submit (OBS-2, T-9)
- Status: Done 2026-12-17 on `task/t151-tiktok-csp`, for the checkout submit. Payment and shipment lines are open; see the ceiling below.
- Primary requirement: OBS-2, under T-9.
- Finding: OBS-2 asks for one terminal checkout outcome with correlation. Before this task, nothing recorded a checkout submit.
  - An expected rejection was shown to the buyer and left no trace, for example a stale form, an area without couriers or a rate limit. Only an unexpected failure reached `onRequestError`.
  - The ops track had named the checkout submit as the first call site (`docs/tracks/ops.md`, open issues).
  - `docs/16` said only `onRequestError` and the Log System pages emitted. In fact the AutoLaris callback and the Mengantar webhook already logged their refusals.
- Change:
  - `submitCheckout` (`apps/web/src/app/(checkout)/checkout/actions.ts`) writes one `info` line per submit, with operation `checkout.submit` and module `checkout`. The line carries the store id once the store is resolved.
    - The `outcome` is `created`, `replayed` (a T-97 duplicate submit) or `rejected`. A rejection carries the `DomainError` code, `invalid_input` for a validation error, or `store_unavailable` when the store was suspended after the page was rendered or the host does not serve it. An order carries its internal `order_id`.
    - The line is built from these bounded values only, never from the buyer's input. It is written after the try block, so logging can never fail a placed order.
    - An unexpected failure is still rethrown by `userError`. Its only line is the `onRequestError` error line, with the same request id and no `outcome`.
  - `order_id` joins `LOG_FIELD_ALLOWLIST`. It is an internal reference, never the buyer's order link or token.
  - Info lines stay on stdout for a collector (OBS-6). The Log System sink keeps `warn` and above, so a buyer's normal rejections do not crowd out faults, and a rejected submit costs no sink write.
- Runs:
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `test/ops.test.ts`: 7/7. The structured-identifier test now asserts that `order_id` is kept and that an unlisted `buyer_phone` key is dropped.
  - Mutation: with `order_id` removed from the allowlist, that test failed. The file was restored and its sha256 matched.
  - `pnpm build`: exit 0. `purchase`, `checkout2` and `auth-csrf` on desktop with `DEBUG=pw:webserver`: 17 passed (1.7 min).
  - The server's `checkout.submit` lines: 22 lines, of which 9 `created`, 1 `replayed` and 12 `rejected` (6 `courier_cod`, 5 `csrf`, 1 `rate_limited`).
  - No automated test reads this line. It is safe by construction: every `DomainError` code is a fixed string. The evidence is the server output of that run. The upgrade path is the server-output capture that `startStandalone` in `e2e/ops.spec.ts` already does.
  - The keys seen across those lines: `level`, `time`, `msg`, `request_id`, `module`, `operation`, `page_id`, `store_id`, `code`, `env`, `release`, `outcome` and `order_id`. No line holds a name, phone, address or e-mail.
- Ceiling: payment and shipment reach their terminal status on several paths, and none of them writes a log line yet.
  - The paths are the verification job, the scheduled poll, the reconciler, the seller's bank-transfer confirmation, the courier webhook and the tracking job.
  - Each transition is a row in the order status history. The worker logs one line per job claim, without the business outcome.
  - A line per outcome needs a result field in the job runner's outcome, or a line after each commit. That is the next slice of OBS-2.

### T-153 — A flood of identical events cannot write the Log System sink once each (OBS-5, found while planning SA-36)
- Status: Done 2026-12-17 on `task/t151-tiktok-csp`.
- Primary requirement: OBS-5 ("diagnostic backpressure must not block commerce", `docs/16`).
- Finding: both public webhook routes logged their refusals at `warn` (an AutoLaris configuration fault at `error`), and every such event was one `system_log` insert on the app pool.
  - The routes are the AutoLaris callback (HTTP-17) and the Mengantar webhook (HTTP-26).
  - That held even for a caller with no valid signed reference or webhook id. Nothing rate-limits such a caller before the refusal; the callback checks the signature first precisely so that unsigned traffic cannot fill a shared counter.
  - A flood of unauthenticated POSTs therefore became one database write each. It competes with checkout for the app pool and grows a table whose purge is off until Q-11 is decided.
- Change:
  - `SinkThrottle` (`packages/db/src/ops/ops.ts`) bounds sink writes per event key (level, module, operation, code) in each process: at most 20 a minute.
  - Later events of that key still reach stdout. The next event of the key the sink does keep carries `suppressed`, the number it skipped. `suppressed` joins `LOG_FIELD_ALLOWLIST`.
  - Skipped events are carried into the next minute only. A key that does not come back by then is dropped with its count, so under a flood the sink is a lower bound and a key that never recurs holds no slot (review finding 1).
  - Past 500 keys held at once (this minute's and those carried from the last), a new key goes to stdout only and is not counted (a `lazy:` ceiling in the code).
  - `emit()` in `apps/web/src/lib/log.ts` asks `SinkThrottle.admit()` before each sink write, and `admit()` adds `suppressed` to the stored input. Stdout lines are unchanged.
  - `LOGGED_EVENTS` (`ops.ts`) counts a set of rows as events: each row plus its `suppressed`. The SA-36 function-health error column uses it (review finding 2), and so does the T-154 webhook table.
- Runs:
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - New unit tests in `test/ops.test.ts`:
    - the budget per key and window, the key cap and the `suppressed` count carried into the next window;
    - the carry into the next window only, which frees the slot (review);
    - `admit()` storing `suppressed` on the next kept event.
    - Result: 10/10 in the file.
  - Mutations (the file was restored after each and its sha256 matched):
    - M1: with the budget check off by one, the budget test failed.
    - M3, before the review: with `suppressed` removed from the allowlist, the stored-row test of then failed.
    - After the review, R1: with the carry kept past one window, the carry test failed.
    - R2: with `admit()` not adding `suppressed`, the stored-event test failed.
    - R3: with the function-health column counting rows, the `t68-issues` count test failed.
  - New e2e test in `e2e/ops.spec.ts` (desktop). Fifty POSTs to the Mengantar webhook without a valid id are all answered 401. The new `system_log` rows from them stay at or below 40, two windows of 20, because a burst can straddle one minute boundary. After the review the poll waits for rows to land before it compares (review finding 6).
  - Mutation M2: with the gate in `emit()` removed and the app rebuilt, that test failed (50 rows for 50 refusals, where at most 40 are allowed). The file was restored and its sha256 matched. M2 ran before the poll change and was not repeated.
  - `pnpm build`: exit 0. The specs `ops`, `t125-third-party`, `purchase`, `checkout2`, `auth-csrf` and `t115`: 53 passed and 3 skipped (3.5 min). The skips are the three desktop-only server checks of `ops` on mobile-320. Stdout held 52 `unauthorized` refusal lines: the 50 of the flood and the forged-signature call of `t115` at both widths.
  - Full `@bukalaris/db` suite: 105 files, 1920 of 1921 passed. The one failure was the new stored-row test itself: it read `system_log` as the app role, which may only insert. It now reads as the platform role. The full suite after the review fixes: 106 files, 1924 passed (22 min).
- Ceiling: the bound is per process. N web processes may write N times 20 rows a minute per key.
  - Edge rate limiting of the webhook paths belongs to the hosting work (D-23).
  - SA-36 adds `suppressed` to the row count (`LOGGED_EVENTS`). A count read under a flood is a lower bound.
- Review (independent agent, 2026-12-17), fixed in this batch:
  - Blocker: an entry with skipped events stayed until its key came back.
    - Keys that never recur could fill the 500 slots for good, for example an error digest per query and parameters during a database outage.
    - A count could also land days late inside the T-154 24-hour window.
    - Fixed by carrying skipped events into the next minute only.
  - SA-36 function health counted rows, not events. It now uses `LOGGED_EVENTS`.
  - The `suppressed` merge in `emit()` had no unit test. It moved into `SinkThrottle.admit()`, which has one.
  - The e2e poll could pass before any row landed.
  - Wording fixes: the BUILD-LOG M1 line, the docs/16 limits and the docs/16 proof column.

### T-154 — SA-36 shows webhook receipts and refusals, and names the sources it does not receive (docs/17 Operations, UX-22)
- Status: Done 2026-12-17 on `task/t151-tiktok-csp`.
- Primary requirement: the SA-36 contract in `docs/17` ("Operations"). It asks for webhook receipt and signature-failure counts, provider balance freshness, and the last backup and restore-rehearsal times from DR-1 evidence, "unknown" when not reported. ARCH-5 listed all three as missing.
- Change:
  - `consoleWebhookHealth` (`packages/db/src/ops/console.ts`, `ops.read`) counts the last 24 hours for the two public provider endpoints.
    - Accepted deliveries are the stored order and subscription callbacks for AutoLaris, which share one URL, and the stored webhook events for Mengantar. A repeated identical delivery is stored once.
    - Refusals are the routes' `system_log` rows plus their `suppressed` counts (T-153). They are split into verification failures and other refusals.
      - A verification failure is `binding` for AutoLaris: an invalid signed reference, or a body of another payment.
      - For Mengantar it is `unauthorized`: a bad signature or an unknown webhook id.
    - Both routes now log every refusal, the body-size (413) and rate-limit (429) refusals included (review).
    - A `suppressed` value that is not a number counts as the row only.
    - Counts only: no store, body or caller detail.
  - SA-36 (`/admin/ops`) has a "Webhook penyedia, 24 jam terakhir" table with its own source state. A failure reads "Sumber webhook tidak tersedia", never zero. A note says the refusal counts are a lower bound under a flood.
  - A "Belum dilaporkan ke konsol" list names the other two sources.
    - Backup and restore rehearsal run on the server (`pnpm db:backup`, `pnpm db:restore-rehearsal`) and report nothing to the console.
    - Provider balance does not apply: every store uses its own AutoLaris and Mengantar accounts (D-31), so the platform holds no provider balance.
- Runs:
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `test/t154-webhook-health.test.ts`: 2/2; with `rls-contract` and `t62-console`, 28 passed in 3 files.
    - The first test checks receipts in the window, an older event and an older refusal, the split of verification failures, `suppressed` added, a non-number `suppressed`, and that another operation or module is not counted. The second checks the `ops.read` denial.
    - `rls-contract.test.ts` runs the read on the narrowed platform role.
  - Mutations, one at a time. Each failed the first test; the file was restored after each and its sha256 matched:
    - the window filter removed from the refusal query;
    - `suppressed` not added;
    - the verification code of Mengantar swapped to `stale`;
    - after the review, R4: the window filter removed from the order callback count.
  - After the review, the first test also stores an order callback in the window and one older than it. With `ops`, `t68-issues`, `rls-contract` and `t62-console`: 100 passed in 5 files.
  - `pnpm build`: exit 0. `t62` and `t68` at desktop and mobile-320: 20 passed (1.7 min). At each width the system health test found both webhook rows and the unreported list, and the evidence step found no horizontal overflow.
  - After the review: `ops`, `t62`, `t68`, `t49`, `t106` and `t115` at both widths: 39 passed and 3 skipped (4.2 min); the skips are the desktop-only server checks of `ops`. The run's Mengantar refusals were 22 stored rows standing for 52 events (one row carried 30 skipped), and SA-36 showed 52.
- Not in this task: a reporter that sends backup and rehearsal results to the console. It is deployment work (D-23).
- Review (independent agent, 2026-12-17), fixed in this batch:
  - Order callbacks were missing from the unit test. They were added, with mutation R4.
  - The AutoLaris route answered 413 and 429 without a log line.
    - So "Ditolak lainnya" missed them, while Mengantar's 429 was counted.
    - Both routes now log every refusal.
  - The column said "Tanda tangan ditolak", but `binding` also covers a validly signed call whose body belongs to another payment.
    - The column is now "Gagal verifikasi", with its meaning under the table.
  - `docs/17` asked for provider balance freshness. A note there now points to D-31.
- Ceiling: `payment_callback` and `subscription_payment_callback` have no time index, and the `shipping_webhook_event` index starts with the store. The 24-hour counts therefore scan the tables. Add time indexes when SA-36 slows down, or before the tables are large while purges stay off (Q-11).

### T-155 — A redacted order gets no digital access when it is paid (C-G3, D-52 item 8)
- Status: Done 2026-12-17 on `task/t151-tiktok-csp`.
- Primary requirement: C-G3 in ADR-0016 ("Redacting an order revokes its grants"). D-52 item 8 recorded the gap.
  - `grantDigitalAccessInTx` did not read `order_redaction`.
  - So an order redacted with an override before payment got an active grant when it was paid.
- Change: `grantDigitalAccessInTx` (`packages/db/src/seller/commerce/digital.ts`) grants nothing to an order that has an `order_redaction` row.
  - The pay transition locks the order row before it grants, and a redaction locks the same row before it writes its row and revokes.
  - Either the payment sees the committed redaction, or the redaction waits for the payment and then revokes what it granted.
  - Unchanged: such an order still queues its Purchase signal when paid, with an empty `user` block (D-52 item 8). C-G3 covers grants only.
- Runs:
  - `test/t112-digital-delivery.test.ts`: 5/5 in the file.
    - A new step in "expired, revoked, suspended-store, refunded and redacted orders show nothing" redacts an unpaid order with an override and confirms its bank transfer.
    - It then expects no grant in the seller's view or the buyer's.
  - Mutation: with the redaction check removed, that test failed (the step found one active grant where it expects none). The file was restored and its sha256 matched.

### T-156 — The affiliate verification mail and page carry no text the applicant wrote (D-53 open item)
- Status: Done 2026-12-17 on `task/t151-tiktok-csp`.
- Primary requirement: D-53 item 3, "never free text written by another party", and its "Open, not fixed here" note.
  - The affiliate signup is anonymous, and the applicant chooses both the display name and the address.
  - The verification mail greeted with that name, and the page the link opens showed it.
- Change:
  - The mail greets with "Halo,". The page asks "Aktifkan akun afiliasi untuk <address>?".
  - `previewAffiliateVerification` no longer returns the name. The name stays in the pending payload and still becomes the account name on verification.
- Runs:
  - `test/t110-affiliate-helpers.test.ts` and `test/rls-contract.test.ts`: 5/5 and 10/10. The first also asserts that the queued mail does not contain the name.
  - Mutation: with the name back in the greeting, that test failed (the queued mail contained the name). The file was restored and its sha256 matched.
  - `e2e/t110.spec.ts` checks that the page names the address and not the name: with `t112`, `host-mode-t110` and `t62` at both widths, 21 passed (3.9 min).
- Not changed: the order mails greet the buyer by the name typed at checkout and go to the address typed there (`packages/db/src/ops/jobs/notify.ts`).
  - That is the same class at a store's checkout, bounded by the checkout rate limits (`LIMITS` in `checkout.ts`).
  - Changing the buyer's order mails is a product choice and is not made here.

### T-157 — The SA-14 overview reads subscription revenue, open cases, risk flags, stores by billing state and the job backlog (docs/17 SA-14, BILL-7, PR-18, D-73)
- Status: Done 2026-12-17 on `task/t157-audit-detail`.
- Primary requirement: the SA-14 contract in docs/17 (Owner console).
  - Before, the overview listed subscription revenue, open cases and store risk flags as "Belum tersedia", although their sources exist (T-50, T-63, SA-18).
  - The store card sliced stores by operator status only; PR-18 asks for the billing state as well, shown apart from an operator suspension.
  - The job card showed failed jobs but not the outbox backlog.
- Change (`consoleDashboard`, `(operator)/admin/page.tsx`, D-73):
  - Subscription revenue (`billing.read`): this month in WIB, invoiced and paid, DPP. PPN is shown apart and only to a holder of a `tax.*` capability. Comp, void invoices and last month's rows are not counted.
  - Open cases (`cases.read`): cases that are not resolved or closed, with the opening time of the oldest.
  - Risk flags (`tenants.read`): the SA-18 queue's unacknowledged flags, counted per rule. No store name or slug.
  - The store card adds the billing-state slices of the same stores: trial, active, past due, billing-suspended, and no subscription row. They sum to the total, like the operator-status slices.
  - The job card adds the backlog from the SA-36 lag source: pending jobs, and since when the oldest due one waits.
  - Only the seller float and the payout and refund queue stay listed as not built (legacy platform-held money, D-27).
- Runs:
  - `pnpm typecheck` and `pnpm lint`: exit 0.
  - `test/t157-dashboard.test.ts` (new) with `t62-console` and `t50-console`: first 35 passed. The first run failed on my own fixture: a past-due subscription needs a grace end.
  - Mutations, each failing its named test, restored with a matching sha256:
    - M1: the invoiced count without the month window;
    - M2: void invoices counted as invoiced;
    - M3: paid counted by issue date, not payment date;
    - M4: comp invoices counted;
    - M5: PPN shown without a `tax.*` capability;
    - M6: resolved and closed cases counted as open;
    - M7: acknowledged risk flags counted;
    - M8: the month cut at UTC midnight instead of WIB;
    - M9: no "no subscription" slice;
    - M10: an inner join that drops a store without a subscription row;
    - M11: the newest due job instead of the oldest;
    - M12: the first lag row instead of the oldest due one.
  - `test/t157-dashboard.test.ts` (3 tests) with `t62-console`: 18 passed after the store and job changes.
  - `pnpm build`: exit 0. `e2e/t62.spec.ts` at both widths: 16 passed (1.4 min).
    - It checks the new cards, the PPN line for the seed operator, that only two planned cards remain, and that the billing-state slices sum to the same total as the operator-status slices.
    - The first run after the store change failed at both widths: the old selector (`getByText(/ditangguhkan/)`) now matched both store lines. Each line has its own test id now.
  - Visual: the dashboard at 1440 and 320 px. No overflow; the cards reflow to one column at 320 px. Verdict UNVERIFIED: no independent reviewer saw the renders.

### T-158 — SA-37 opens one audit entry on its own page, and that read is audited (docs/17 SA-37, UX-22)
- Status: Done 2026-12-23 on `task/batch-2026-12-23`.
- Primary requirement: the docs/17 console page table lists `/admin/audit/[id]` for SA-37 as P1: "the read itself is audited". ARCH-5 recorded "no `[id]` detail route in T-62".
- Change:
  - `consoleAuditEntry` (`ops/console.ts`) reads one row through the same per-action allowlist as the list (`auditView`). It needs `audit.read`.
    - The read is written to the audit log in the same transaction, with the entry as its subject (`audit_log:<id>`). A miss is a read too (`count:0`).
    - Only the canonical id is read ("7", never "07", "7.0" or "7e0"); anything else returns nothing and writes nothing.
    - `pivots` says whether the shown target and case equal the stored ones. A value the scrubber changed would filter the list to nothing, and the stored value must not reach a link.
  - `/admin/audit/[id]` shows the masked entry, links to the store and the case, and offers list pivots three days either side: the same actor, the same target, the same case. "Siapa yang membuka entri ini" lists the reads of the entry in the last 7 days.
  - Each list row links to its entry from the time cell.
  - The route is registered in `console-routes.ts` (SA-37, `audit.read`) and in the ARCH-5 row.
- Runs (checkpoint 2026-12-17):
  - `pnpm typecheck`, `pnpm lint`, `pnpm map:check`: exit 0. `test/t158-audit-entry.test.ts` with `t62-audit`: 16 passed.
  - Mutations a1 to a6 (read not audited, miss not audited, raw reason, pivots always shown, loose id, no capability) each failed a named test; restored with a matching sha256. `pnpm build`: exit 0.
  - `e2e/t62.spec.ts`: 14 passed, 2 failed (both widths, line 153). After following "Siapa yang membuka entri ini (7 hari terakhir)" the list showed no `audit.read` row (expected 1).
- Fix (2026-12-23):
  - Cause, reproduced by a unit test on the old code: `readAt` was read from the JS clock before the read row was written, so a window ending at `readAt` always missed that row.
  - `readAt` is now the audit row's own `created_at`, one millisecond up: the column keeps microseconds and a `Date` does not.
  - The checkpoint's candidate, leaving `to` out of the link, does not work: the window then starts 7 days before the page was rendered and ends now, which is wider than the 7 days `consoleAudit` accepts (`range_too_wide`).
- Runs (2026-12-23):
  - `test/t158-audit-entry.test.ts`: the new window test failed on the old code (`expected [] to deeply equal [["audit.read", ...]]`) and passes on the fix; with `t62-audit`, `t62-console` and `t157-dashboard`: 36 passed.
  - `pnpm typecheck`, `pnpm lint`, `pnpm map:check`, `pnpm build`: exit 0. `e2e/t62.spec.ts` at both widths: 16 passed (1.8 min).
  - Full `@bukalaris/db` suite in 3 shards: 108 files, 1,930 tests passed (439 s).
  - Visual: `docs/evidence/m1/{desktop,mobile-320}-t62-03b-audit-entry.png`; no overflow at 320 px, protected values redacted.

### T-159 — Interface pass: Tokophi's patterns with Bukalaris content, palette benchmarked on monday.com (D-74, D-75, D-76)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: UI-7, UI-8
- Constraints: D-74; WCAG AA; 320 px reflow; capability gates and server actions unchanged; a screen shows only data the services return
- Risk Level: R1 per slice; the shipping and payments setup slice touches secret and payment settings screens (R3)
- Done: palette (D-75); navigation and frame (D-76); lists, order detail, overview, products, inventory, settings, shipping and payments setup, identity pages, storefront, cart, confirmation and order status (D-77).
- Defects fixed on the way:
  - the overview's COD count included held orders without a link to them;
  - the sticky table header sat under the top bar;
  - the billing page denied a CSV export it offers;
  - a buyer could not remove a cart line whose product was archived or set to draft;
  - a login, reset, invite or two-factor form sent before its scripts ran would have put the password or code in the URL (`method="post"`);
  - a cancelled or returned order still read "Pesanan diterima" on the confirmation page.
- Not done: promotions, marketing, members, affiliates, finance and the Owner console screens got only the shared navigation, tabs, colours and control sizes.

### T-160 — Launch configuration: mail transport, start-up check, first accounts, production stack (Q-16, SEC-22, D-78)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; the mail provider changed in T-185
- Primary requirement: SEC-22; PR-21 (mail), IAM-9 and IAM-15 (first accounts)
- Constraints: nothing deployed, no live provider call, no real secret; error text names variables, never values
- Risk Level: R4 (payments fallback, authentication accounts, deployment configuration)
- Independent review (approved by the owner on 2026-12-23, run on the source diff through `ai-ask review claude`): one high, two medium, one low. All are fixed:
  - Sending the owner invitation again read the members before it revoked the earlier invitation. It now revokes first and reads after. While checking this finding, a deadlock between that action and an acceptance in progress was found; the store row is now locked with `FOR NO KEY UPDATE`.
  - The mail transport waited for any `Retry-After`, and an absurd value became no wait at all. A wait above 10 seconds now ends the send with its reason, and a send that was already aborted no longer sleeps.
  - The start-up check read the mail key from the process instead of the environment it was given, so it could pass an empty key.
  - `check-config.ts web` could never pass in the `migrate` image, which had no `MEDIA_DIR`.
- Done:
  - simulated payment and courier providers refuse outside development, tests and the loopback harness;
  - a Resend transport with bounded retries on one idempotency key (replaced in T-185);
  - `productionConfigProblems` (`platform/production-config.ts`) at the start of web and worker, and `src/check-config.ts`;
  - `bootstrap:console --create`; owner invitation on store creation and `reinviteStoreOwner` (SA-03);
  - `PRIVATE_MEDIA_DIR` prepared in both images; `docker-compose.production.yml`; `scripts/production-env.sh`;
  - the order-status link on every confirmation.
- One command checks a set of values: the `check` service of `docker-compose.production.yml` (web and worker, no value shown).
- Not done: bounce webhook.
- Owner actions before a deploy: sender domain (T-185), server, DNS, two console holders, adviser review of the seller terms, a Mengantar sandbox pass.
- Tests: `test/t160-launch-config.test.ts`; `e2e/accounts.spec.ts`, `e2e/purchase.spec.ts`

### T-161 — Payment gateway on hold: pause AutoLaris, one gateway slot (D-79)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-4
- Constraints: ADR-0013; SEC-22; nothing deleted, no fact invented about a provider
- Risk Level: R4 (payment methods, start-up secrets)
- Done when: with no gateway set, no page, job, callback, checklist step or start-up check offers, asks for or needs one, proven in the browser and by DB tests; the paused AutoLaris suites still pass with the gateway named.

### T-162 — Shipping on the store's own Mengantar account, brought to public API 2.4.0 (D-80)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-4
- Constraints: ADR-0013; one key per store; no order is created on production by a check
- Risk Level: R4 (bookings, provider credentials)
- Done when: every request, answer, status and error the code relies on is matched to the official reference or marked as open with its reason; pickup slot, idempotency, unpaid shipments and labels follow it; the fixtures come from the reference.
- Review: independent review 2026-12-23 (Gemini Neon High), 26 findings, fixes and refusals in `BUILD-LOG.md`; the fixes have not been reviewed again.

### T-163 — Fulfilment for many COD parcels: truthful booking errors, bulk booking, packing slip
- Status: Merged (#87), live since 2026-12-31 (2026-12-23, D-83)
- Primary requirement: PR-4
- Risk Level: R3
- Done: a booking error says whether a shipment exists; up to 20 orders are booked at once with a result per order; packing slips for a selection (SC-36).
- Evidence: `test/t163-batch-fulfilment.test.ts` (refusals, unknown outcomes, partial failure, replay and parallel submit, another store, capability, billing gate, slips), `test/fulfillment.test.ts`, `e2e/fulfillment.spec.ts`.

### T-164 — First store journey: from an invitation to a delivered COD order, and a checklist that fits a COD-only store
- Status: Merged (#87), live since 2026-12-31 (2026-12-23); `e2e/first-store.spec.ts`, `docs/RUNBOOK.md` "Opening the first store"
- Primary requirement: PR-2
- Risk Level: R2

### T-165 — Repository code map (`CODEMAP.md`)
- Status: Done (2026-12-23)
- Primary requirement: PR-14
- Risk Level: R0
- Done: `CODEMAP.md` names the owner file for the things people look for, and every member of the repository with one line each. `codemap --check --expect-profile project` passes; lookups written before the map was read hit their file.
- Upkeep: after moving or adding files run `codemap --changed <base>`, fix the named entries and check again.

### T-170 — Store menus and product reviews (SC-09, SC-46)
- Status: Merged (#87), live since 2026-12-31 (2026-12-23)
- Primary requirement: PR-3
- Risk Level: R3 (public text from buyers, erasure)
- Done: the store's own header and footer menus with one sub-level, automatic until edited; one review per line of a completed order through the order link, approved, hidden and answered by the seller, average and structured data only from shown reviews. Migration 0045.
- Rules: an unpublished parent hides its sub-items; an edited review waits for approval again unless automatic showing is on, a hidden one always; an answered review is closed to the buyer; erasure clears name, text and answer and keeps the rating.
- Evidence: `test/t170-menus.test.ts`, `test/t170-reviews.test.ts`, `e2e/t170.spec.ts`.
- Known gap: no "order completed" e-mail, so a buyer reaches the form through the order link they already have.

### T-171 — One interface for the consoles, on Tokophi's patterns and shadcn (UI-7, UI-8, D-88)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: UI-7, UI-8
- Risk Level: R2
- Done when: every row of the Seller Admin menu opens a page; no page of the consoles draws a box inside a box; lists filter while typing and offer their next step in the row; the shared components, the route map and the browser specs follow.

### T-166 — Customers of a store, from its own orders (SC-39)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-3
- Risk Level: R2 (buyer contact data, own store only)
- Done when: owner and staff list, search, segment and sort the buyers of real orders; addresses carry the numeric id, never a phone number or e-mail; an erased order leaves the list; another store's customer reads as not found.
- Evidence: `e2e/t166-customers.spec.ts` and the service tests in `packages/db/test`.

### T-167 — Analytics of a store (SC-40)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-3
- Risk Level: R1
- Done when: orders, goods value, COD rates, products, couriers and areas are shown for 7, 30, 90 days or a chosen range against the period before; a rate without a denominator says so instead of 0%.
- Evidence: `e2e/t167-analytics.spec.ts` and the service tests.

### T-168 — Income per order, with a CSV download (SC-41, HTTP-39)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-3
- Risk Level: R2 (finance figures, owner only)
- Done when: an unpaid order counts as Rp 0 net; staff are refused on the page and the download; the download refuses a request from another site.
- Evidence: `e2e/t168-income.spec.ts` and the service tests.

### T-169 — Shipping queue, cancellations and returns (SC-37, SC-38)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-4
- Risk Level: R2 (reuses the booking of T-163)
- Done when: parcels wait oldest first and are booked or printed in a selection; a closed order shows the reason of the step that closed it, not a later note.
- Evidence: `e2e/t169-ship-queue.spec.ts`, `e2e/t169-returns.spec.ts`, `test/order-outcome-reasons.test.ts`.

### T-172 — Checkout on one page (D-89)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-4, UI-10
- Risk Level: R3 (order placement; the server calculation is unchanged)
- Done when: the page works from 320 px and without JavaScript; the total shown is the total ordered; typed text survives a chosen area and a refused order.
- Evidence: `e2e/checkout2.spec.ts`, `t46`, `t52`, `t110`, `t111`.

### T-173 — Two storefront themes and the Plugin page (D-90, SC-47)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-3, UI-10
- Risk Level: R2 (migration 0046, additive)
- Evidence: `test/store-template.test.ts` (staff refused, audit, mutation-checked), upgrade of a filled database, `e2e/theme-plugins.spec.ts`.

### T-174 — Demo stores with real content and pictures (`docs/DEMO.md`)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-14
- Risk Level: R1 (local only; generated pictures, no brands, no real people)
- Done when: the seed runs with no payment gateway set, runs again without a change, and rebuilds with `--reset`.

### T-175 — Flash-sale prices from the product card to the checkout
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-4
- Risk Level: R3 (prices)
- Done when: card, product page, cart and checkout show the price the order charges; a sold-out or finished sale returns to the normal price before the order.

### T-176 — Every list bounded, with page numbers, a cursor or load more (D-91)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-14
- Risk Level: R2 (reads only; Owner console queues included)
- Done when: no list reads all rows or stops without saying so; search, counts and pages agree and stay inside the store; each kind of list continues as D-91 says, also without JavaScript.

### T-177 — The console look: tinted page, clickable figures, order board, less text (D-92)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-14
- Risk Level: R2 (presentation; every status change runs the existing server actions)
- Done when: every seller, Owner console and affiliate page follows D-92 with no panel inside a panel; `e2e/t177-console-look.spec.ts` passes at 320, 480 and 1440 px; no page scrolls sideways at 320 px; `node scripts/token-contrast.mjs` exits 0; warnings about money, privacy and irreversible steps keep their meaning.

### T-178 — Etalase on TikTok Shop's patterns, phone and desktop (D-93)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: PR-3, UI-10
- Risk Level: R2 (presentation; prices, forms and the order calculation are unchanged)
- Done when: home, product, promo, collection, search and cart follow D-93 at 320, 390, 768 and 1440 px without sideways scroll; every number shown comes from the database; Butik looks as before; the pages work without JavaScript.

### T-179 — Consoles after Linear, Vercel and Shopify, calm version, and the plain ground of Etalase (D-94, D-95)
- Status: Implemented, on `main` since 2026-12-24 (#87), live since 2026-12-31; evidence in `BUILD-LOG.md`
- Primary requirement: UI-7, UI-8
- Risk Level: R2 (presentation; server actions and capability gates are unchanged)
- Done when: seller, Owner and affiliate homes have no empty halves at 1024 to 1920 px; statuses pass contrast; "Buat" offers only permitted pages; list keys are covered by `e2e/t177-console-look.spec.ts`; no console page scrolls sideways at 320 px.

### T-180 — Own visit counting, and a seller home and analytics that answer a seller's questions (D-96)
- Status: Merged (#87), live since 2026-12-31 (2026-12-24); evidence in `BUILD-LOG.md`, 2026-12-23 and 2026-12-24
- Primary requirement: PR-22
- Risk Level: R3 (migration 0047, a public counting endpoint, a column on the order; no money or permission rule changes)
- Done when: a tab session counts one visit and a reload none; two stores never see each other's figures; the sums by day, hour, source and payment equal the period's total; home and analytics read at 320, 390, 768 and 1440 px without sideways scroll, by mouse, touch and keyboard.

### T-181 — Voucher codes chosen by the seller (D-97)
- Status: Merged (#87), live since 2026-12-31 (2026-12-24); evidence in `BUILD-LOG.md`, 2026-12-23 and 2026-12-24
- Primary requirement: PR-26
- Risk Level: R3 (migration 0048, a discount that can be guessed)
- Done when: a store holds a code once whatever its letter case; a used code cannot change; the attempt limits hold for one IPv6 /64.

### T-182 — Close the confirmed gaps against the reference product, two rounds (D-98 to D-102)
- Status: Merged (#87), live since 2026-12-31 (2026-12-24); evidence in `BUILD-LOG.md`, 2026-12-23 and 2026-12-24
- Primary requirement: PR-2, PR-3, PR-15, PR-28, PR-30
- Risk Level: R3 (prices, sign-in, personal data, free periods)
- Done when: every gap of the round is built, reviewed by an agent that did not write it, and its flow passes in a browser at 320 px and on a desktop.
- Second round, built (migration 0049; D-101, D-102): net money on the order, order CSV, cancelling a booking, courier tickets and delivery proof, labels for up to 20 parcels, stores in the Owner search, orders taken by chat, the state of buyer mails, public store contact and social accounts, the store's own image library, affiliate links to a product with results per link, shared reasons and two mails to the affiliate.
- Left for later: SPX pickup windows, backup age in the console, affiliate erasure and click retention (owner decision), legal pages (owner and adviser).

### T-184 — The homes of the three consoles: the way of an order, a store and a commission (D-105)
- Status: Merged (#87), live since 2026-12-31 (2026-12-24); evidence in `BUILD-LOG.md`, 2026-12-24
- Primary requirement: PR-15
- Risk Level: R2 (reads and layout; no migration, no new write)
- Done when: the three homes, the Owner store detail and the seller affiliate detail have no empty half and no sideways scroll at 320 px, and the browser suite passes on one build.

### T-183 — The three consoles against one UI contract (D-103, D-104)
- Status: Merged (#87), live since 2026-12-31 (2026-12-24); A-01 followed in T-184; evidence in `BUILD-LOG.md`, 2026-12-24
- Primary requirement: PR-15, PR-30
- Risk Level: R3 (four-eyes steps, payout freeze, staff permissions; no migration)
- Done when: every item of `docs/design/ADMIN-UI.md` that does not wait for the owner is built, the full database and browser suites pass on one build, and no console page scrolls sideways at 320 px.
- Left on purpose: bulk booking needs a third click when the hand-over must be chosen; row menus need JavaScript (the detail page has the same actions); the two menus on Navigasi are saved separately; service messages keep "Akun kurir toko" and "Slug".

### T-185 — Send mail through Cloudflare Email Sending instead of Resend (D-106)
- Status: Implemented, on `main` since 2026-12-24 (#88), live since 2026-12-31; evidence in `BUILD-LOG.md`, 2026-12-24
- Primary requirement: Q-16
- Risk Level: R3 (sign-in and recovery mail, deployment configuration; no migration)
- Done when: the worker refuses to start without the account id and token, a message is never sent twice after an unclear answer, no log carries an address or the token, and one real message arrives from the deployed worker.
- Left: the last condition needs the deployment; later bounces are not received.

### T-186 — What the dashboards still need: research and plan (D-107)
- Status: Done (2026-12-24): `docs/design/DASHBOARD-NEEDS.md`
- Primary requirement: PR-15
- Risk Level: R0 (document)
- Done when: every need has a page, a control, a size, a stage and a source or the word inferred, and was compared with the code.

### T-187 — Dashboards, stage 1: the seller's day (D-107)
- Status: Merged (#90). Built on `task/dashboard-needs`; evidence in `BUILD-LOG.md` 2026-12-24
- Primary requirement: PR-19
- Risk Level: R3 (corrects a buyer's data and a waybill, with audit; no migration, no money changes)
- Done when: every stage 1 row of `docs/design/DASHBOARD-NEEDS.md` section 4 works at 390 and 1440 px, and the correction of a recipient is refused once a courier booking exists, proven by a test that failed when the check was removed.

### T-188 — Dashboards, stage 2: the owner's day (D-107)
- Status: Merged (#90). Built on `task/dashboard-needs`; evidence in `BUILD-LOG.md` 2026-12-24
- Primary requirement: PR-30
- Risk Level: R3 (case hand-over with audit; no migration)
- Done when: a store that cannot sell shows its first open step in the list, a broken courier key is no longer counted as healthy, and a case can be handed over with a reason in the audit.

### T-189 — Dashboards, stage 3: defects found by the comparison (D-107)
- Status: Merged (#90). Built on `task/dashboard-needs`; defect 1 was built in T-193 after the owner's decision
- Primary requirement: PR-30
- Risk Level: R3 (approval links, break-glass reveal)
- Done when: defects 2 to 23 of section 6 no longer happen; defect 1 waits for the owner (section 8) and the form says so.

### T-190 — Dashboards, stage 4: shorter ways (D-107)
- Status: Merged (#90). Built on `task/dashboard-needs`; evidence in `BUILD-LOG.md` 2026-12-24
- Primary requirement: PR-15
- Risk Level: R2 (reads, prefilled forms, a duplicate as draft; no migration)
- Done when: every stage 4 row works at 390 and 1440 px and every new figure opens the rows it counts.

### T-191 — Dashboards, stage 6: notes, cost price and margin, notice to sellers (D-107)
- Status: Merged (#90). Built on `task/dashboard-needs` (migration 0050); evidence in `BUILD-LOG.md` 2026-12-24
- Primary requirement: PR-15
- Risk Level: R3 (migration 0050, free text about buyers, cost data)
- Constraints: a note is erased with the buyer's data; cost and margin are for the owner of the store only; a line without a cost is counted, never treated as zero.
- Done when: a note does not survive erasure, staff cannot read a cost through any page or export, and a notice ends by itself.

### T-192 — Dashboards, stage 5: UI and UX needs (D-107)
- Status: Merged (#90). Built on `task/dashboard-needs`; evidence in `BUILD-LOG.md` 2026-12-24
- Primary requirement: PR-15
- Risk Level: R2 (layout, forms, streaming; no migration, no new right)
- Done when: every point of `docs/design/DASHBOARD-NEEDS.md` section 10 is built or noted as wrong with its proof, and the browser suite passes on one build.

### T-193 — The owner ends an order shipped with an own waybill
- Status: Merged (#91), migration `0051`; tests `t193-order-endings`. Owner decision 1 of `docs/design/DASHBOARD-NEEDS.md` section 8
- Primary requirement: PR-2
- Risk Level: R3 (marks COD as paid, starts the affiliate's waiting time; migration)
- Done when: only the store owner ends such an order, with a day and a reason, once; a parcel booked on the courier account still follows the courier; the database refuses the end without its record.

### T-194 — Returned goods wait for a check before they are sold again
- Status: Merged (#91), migration `0051`; tests `t193-order-endings`, browser `t169-returns`. Owner decision 2 of `docs/design/DASHBOARD-NEEDS.md` section 8
- Primary requirement: PR-2
- Risk Level: R3 (stock, migration)
- Done when: a returned order adds no stock before someone answers "Layak jual" or "Rusak", only sellable units go back, once; a cancelled order still restocks at once.

### T-195 — A subscription invoice paid by bank transfer extends the period
- Status: Merged (#91); tests `t50-console`, `t161-gateway-off`, browser `t50`. ADR-0011 amended. Corrected by the review in T-203
- Primary requirement: PR-18
- Risk Level: R3 (money, four-eyes)
- Done when: a transfer recorded by one person and approved by another settles the pending invoice and extends the store by the invoice's period, and the approver sees the amount and the period first.

### T-196 — The store owner downloads the customer list
- Status: Merged (#91); tests `t196-customers-export`, browser `t196-customers-export`
- Primary requirement: PR-2
- Risk Level: R3 (personal data in a file)
- Done when: only the owner gets the file, with a fresh 6-digit code and an audit entry without the typed search; no other store and no erased buyer is in it; it stops at 5,000 rows and says so.

### T-197 — Subscription terms of 1, 3, 6 and 12 months, PPN on, the account to transfer to
- Status: Merged (#91), migration `0054`; tests `t197-terms`, browser `t50`. ADR-0012 amended. The account is empty until the owner sets it
- Primary requirement: PR-18
- Risk Level: R3 (money, tax, migration)
- Constraints: Rp125.000 / Rp360.000 / Rp690.000 / Rp1.250.000 before PPN; PPN 11% paid by the seller; trial 14 days, grace 3 days.
- Done when: an invoice covers exactly its number of billing periods, no period has two live invoices, another term never replaces an invoice under payment, and price and account changes need a second person.

### T-198 — VIP stores, free of charge, and a longer trial for one store
- Status: Merged (#91), migration `0054`; tests `t198-vip`
- Primary requirement: PR-18
- Risk Level: R3 (free periods, four-eyes, migration)
- Done when: a VIP needs a reason and a second person, gets no invoice or reminder and counts as no revenue; afterwards the time that was left runs on; a trial never goes beyond 60 days.

### T-199 — Owner console: store identity, notes, subscription history, own requests, order flags
- Status: Merged (#91), migration `0052`; tests `t199-owner-console`. The first order flag was replaced by the 72-hour rule in T-203
- Primary requirement: PR-30
- Risk Level: R3 (store address, approvals, migration)
- Done when: a store's address changes only while it has no order; a requester can take back an own open request and nobody else's; no seller can read a note of the team; mail health shows no address.

### T-200 — Seller Admin: voucher on a chat order, bulk stop, transfer reminder, invitations, stock file
- Status: Merged (#91), migration `0053`; tests `t200-seller`
- Primary requirement: PR-2
- Risk Level: R3 (order totals, stock, member invitations, migration)
- Done when: a voucher takes off the same as at checkout; a bulk stop leaves paid orders and orders with a proof alone and answers per order; an invitation sent again leaves one working link; staff never get the cost price in the stock file.

### T-201 — Late orders at 48 and 72 hours: one rule, a bar, a filter and a mail
- Status: Merged (#91), migration `0056`; tests `t201-late-orders`, browser `w2-shell`. The job key was corrected in the review of T-203; that last fix was not reviewed again
- Primary requirement: PR-21
- Risk Level: R3 (platform job over all stores, mail, migration)
- Done when: only orders that wait for the store count; the bar, the filter and the menu use the same rule; an owner gets at most one mail per level a day, without buyer data, and a stopped worker never sends a second one.

### T-202 — Faktur pajak for subscription invoices, made by hand in Coretax (D-108)
- Status: Merged (#91). Built on `lane/ppn-faktur` (migration 0057); evidence in `BUILD-LOG.md` 2026-12-25. The billing and faktur flows (`t50`) pass in the browser at 1440 and 320 px. An independent review was done and its findings fixed; the fixes were not reviewed again. The company data and the confirmation of an accountant are open
- Primary requirement: PR-18
- Risk Level: R3 (money figures, personal tax data, migration)
- Constraints: ADR-0012 section 10, PRIV-9, PRIV-10. No connection to a tax service. NPWP, PKP date and address of the company come from the owner. Not tax advice.
- Done when: an invoice shows price, DPP nilai lain, 12% and total; the owner of a store can give its tax data and nobody else can read it; an operator sees every paid invoice with PPN that has no faktur, late ones first, and records, cancels and re-records one; the list for Coretax opens in a spreadsheet with whole numbers and leaves an access event; the seller sees number and date.

### T-203 — Gap review of both consoles, first batch, and the printable subscription invoice
- Status: Merged (#91). Built on `task/owner-decisions`; migration `0058` (billing guards, from the review); evidence in `BUILD-LOG.md` 2026-12-25. Independent review of the branch in 13 parts and of the fixes; the last two fixes were not reviewed again
- Primary requirement: PR-18
- Risk Level: R2 (text, mail, read-only screens, two risk rules); the mail sent when a transfer is recorded touches the billing write path
- Constraints: `docs/reviews/2026-12-25-admin-gap-review.md`. The invoice sheet is not a faktur pajak and says so. Company data that is not filled in stays empty.
- Done when: G-01, G-02, G-04, G-05, G-08, G-09, G-12, U-01, U-03 to U-06, U-08, U-10 and S-10 behave as the review asks; a seller prints an invoice with the stored amounts on one A4 sheet; the affected database and browser tests pass.

### T-204 — Gap review of both consoles, second batch: subscription transfers, store money, orders and pages
- Status: Merged (#93, 2026-12-26 UTC), live since 2026-12-31; migrations `0059` to `0062`; evidence in `BUILD-LOG.md`. Independent review 2026-12-26: findings and what it did not cover under T-209
- Primary requirement: PR-18
- Risk Level: R3 (subscription billing, order money, database guards, migrations)
- Constraints: `docs/reviews/2026-12-25-admin-gap-review.md`; D-27 and D-32 (Bukalaris holds no seller money): every COD payout note and unique code is information of the store and moves no money.
- Done when: G-03, G-06, G-07, G-11, U-02, U-07, U-09, S-01, S-02, S-04 to S-09 and the manual part of S-03 behave as the review asks; every new invariant fails a named test when it is broken; the migrations run on a populated copy; the full database and browser suites pass.

### T-205 — What was still missing before the first paying store
- Status: Merged (#93, 2026-12-26 UTC), live since 2026-12-31; migrations `0063` and `0066`; behaviour in D-110; evidence in `BUILD-LOG.md`. Independent review 2026-12-26: findings and what it did not cover under T-209
- Primary requirement: PR-18
- Risk Level: R3 (mail about money, sign-in pages, checkout)
- Constraints: found by three read-only studies on 2026-12-25 and checked against the code before building. Work that needs an owner decision, an adviser or an outside service is listed in `STATUS.md` and not built.
- Done when: each finding is built with a test that fails without it, or is recorded as declined with the reason; the full database and browser suites pass.

### T-206 — A subscription price increase starts at least 14 days after it is applied
- Status: Merged (#93, 2026-12-26 UTC), live since 2026-12-31; migration `0064`. Independent review 2026-12-26: findings and what it did not cover under T-209
- Primary requirement: PR-18
- Risk Level: R3 (subscription price, four-eyes payload)
- Constraints: section 12 of the public terms promises 14 calendar days. The waiting price is no plan version, so no reader of the plan sees it early. No price was changed.
- Done when: an increase of any term without a start day at least 14 full days ahead is refused by the service; the second person approves the date; a change of days or PPN neither starts nor loses the waiting price; sellers see the coming price and its date. The price on the public site is typed in `components/site/plan.ts` and is changed by hand.

### T-207 — A platform notice can also go by e-mail
- Status: Merged (#93, 2026-12-26 UTC), live since 2026-12-31; migration `0065`. Independent review 2026-12-26: findings and what it did not cover under T-209
- Primary requirement: PR-18
- Risk Level: R2 (mail to every owner)
- Constraints: the same promise. One mail per person, however many stores; owners whose stores are all suspended or demo stores get none.
- Done when: a notice is mailed from its start, never after it ended, and once per owner after a crash or a second run.

### T-208 — The console shows and sets how long data is kept
- Status: Merged (#93, 2026-12-26 UTC), live since 2026-12-31; no migration. Independent review 2026-12-26: findings and what it did not cover under T-209
- Primary requirement: PRIV-7
- Risk Level: R3 (deletes data)
- Constraints: Q-11 stays open: no period was set or suggested. The minimums protect a feature and are no advice. `audit_log` and `access_event` stay refused by the database. The privacy page must change before a period is set for affiliate clicks or system logs.
- Done when: `/admin/ops` shows every class with its period and last change; a period below the minimum is refused; the number of rows the next run takes is shown before the confirmation.

### T-209 — A suspended store is not billed, and a closed store is not advertised as in stock
- Status: Merged (#93, 2026-12-26 UTC), live since 2026-12-31; migration `0067`. Reviewed twice on 2026-12-26, the second time over the fixes of the first
- Primary requirement: PR-18
- Risk Level: R3 (subscription billing)
- Constraints: D-110 points 8 and 9. Billing never writes the store's status; a feed never changes stock.
- Done when: the billing cycle writes no invoice and no notice for a store the platform suspended and bills only the current period afterwards; both feeds and the product page say out of stock while the store is closed; each rule fails a named test when it is broken.
- Review of 2026-12-26, fixed, each with a test that fails without the fix:
  - An open transfer claim names its sender, and its invoice is voided only by a lapse (`0067`).
  - A suspension that commits while the cycle is at the store stops the invoice and the notice.
  - Turning the unique code on waits for an order that is on its way without one.
  - A repeated submit gets its own order back, also after a pause; a chat order from a cart waits for the buyer's order instead of deadlocking with it.
  - A parcel alert goes only to the owner who has not had it.
  - A redirect with a message keeps to the page it was built for (`innerPath`). The second review added schemes, control characters and encoded slashes.
- Review of 2026-12-26, not changed after checking the code:
  - Old price in the run that starts a new one: the invoice reads the plan at the clock of its own database transaction (`t206-price.test.ts`).
  - No unique code when all 999 are taken: the sale goes on without one on purpose (`t204-g-finance-code.test.ts`).
  - Returned or cancelled COD missing under the courier's money: COD is paid only on `completed`, and `order_status_guard` lets no order leave that status.
  - Hiding a variant of a planned flash sale is allowed on purpose.
  - Second review: `0067` has its journal entry; no released database holds a claim without a sender, because `0061` was never released; no login role may insert a claim directly; an order has one shipment, so one alert at a time.
  - The database does not hold an invoice that has an open approval: the console may void it on purpose. Only an open claim is held.
- Not in any review packet: `console-invoices.ts` in `billing/`; `buyer-contact.ts`, `orders-export.ts`, `privacy.ts`, `search.ts`, `ship-queue.ts` and the two schema files in `seller/commerce/`; pages and components without a server action. The fixes after the second review had no third pass.

### T-210 — UI review of the screens of #93
- Status: Merged (#94, 2026-12-28), live since 2026-12-31; no migration. Evidence in `BUILD-LOG.md`
- Primary requirement: PR-18
- Risk Level: R1 (presentation; one read in seller billing follows the gateway switch)
- Done when: no amount is cut at 320 px, every changed screen passes its browser specs at desktop and 320 px, and the affiliate link test no longer depends on row order.
- Not taken from the review: a link on the whole COD payout row (a click beside a tick would leave the page and lose the ticks), `role="status"` on the warning lists (it hides the list from a screen reader), and dropping "Belum ada data" per landing page (the line above says it only when no page has data).

### T-211 — Backups that leave the server, and documents that match the code
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; no migration. Since 2026-12-31 the hourly copy runs against the real bucket and one was restored (`docs/RUNBOOK.md` "Offsite copy")
- Primary requirement: DR-1; no recovery time is claimed until a real restore. Procedure in `docs/RUNBOOK.md` "Offsite copy"
- Risk Level: R3 (customer data leaves the server, encrypted)
- Constraints: the server holds the public key only; the private key stays offline with the owner. No bucket, token or key was made.
- Done when: `pnpm ops:check` proves encrypt, upload, a repeated upload and restore against a fake `age` target; `STATUS.md`, runbook, deploy guide and task statuses say what the code does.

### T-212 — Landing page: running flash price and video
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; no migration
- Primary requirement: PR-26
- Risk Level: R2
- Constraints: D-111. The page shows the price the checkout charges.
- Done when: a product in a running flash sale shows that price, the old price and the end time on the landing page; the video block refuses every address that is not YouTube and requests nothing before a tap; `landing.test.ts` and `e2e/t212-offers.spec.ts` pass at desktop and 320 px.

### T-213 — Quantity price ("harga grosir")
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; migration `0068`. D-112 confirmed by the owner on 2026-12-29
- Primary requirement: PR-26
- Risk Level: R3 (money)
- Constraints: D-112. Price comes from the server; cart, checkout, chat order, abandoned cart, order correction and ad signals use one function (`seller/commerce/quantity-price.ts`).
- Done when: `t213-quantity-price.test.ts` passes, and each of its rules fails a named test when it is broken; the migration runs on a filled database without changing a row.

### T-214 — Gaps found by walking every menu and page
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; no migration
- Primary requirement: PR-18
- Risk Level: R2
- Done when: every accepted finding below has its change and the browser specs of the touched screens pass.
- Changed:
  - After the transfer window the buyer no longer sees the bank account, but a warning not to transfer.
  - Dead ends lead somewhere: page not found on the checkout host or an unused name, a checkout without pickup address or payment method, an expired hand-off, an unknown order link.
  - The owner of a store can block an affiliate from that store and lift it. The service existed without a screen.
  - The Owner console shows an affiliate's own counts of 30 days (clicks, orders, voided, self-referral, refused). No threshold and no verdict.
  - A store whose subscription lapsed is not offered shortcuts it cannot use. An affiliate without a store finds the Affiliate Portal from Seller Admin; the portal is linked in the public footer.
  - Wording: "alamat jemput", "tagihan", "alamat link", "masa coba" and "langganan habis" everywhere a person reads them; no setting names or error codes in messages.
  - The privacy page names two retention periods the clean-up already applies: 30 days after a sign-in expired, 90 days for the sender's name of a transfer claim.
- Not changed: `HEAD /r/<token>` answers 404 on purpose (`docs/08-DOMAIN-ROUTING.md`).
- Waits for the owner: the effective date of the public terms; prices on the public page read from the plan; a support contact when none is set; whether "Payment gateway" stays on the plugin page as "Segera hadir" while D-79 has no date.

### T-215 — Checkout with less text, no affiliate code, and a filled demo
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; no migration
- Primary requirement: PR-5
- Risk Level: R3 (commission attribution)
- Constraints: D-113. Commission through links stays as it was; amounts and the notice about stored data stay on the page.
- Done when: a code posted by hand earns nothing and a link still does (`e2e/t52.spec.ts`, `e2e/t110.spec.ts`); the checkout specs pass at desktop and 320 px; the demo stores have landing pages with pictures, a video and a quantity price (`demo.test.ts`).
- Address in three fields (kecamatan, kelurahan, postal code): `t215-address.test.ts` and `e2e/checkout2.spec.ts`.
- The demo video is a stand-in (Big Buck Bunny, Blender Foundation). The demo pictures were generated; the person in them does not exist.

### T-216 — Phone view of the store and checkout, and variants without a price
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; no migration
- Primary requirement: PR-5
- Risk Level: R1 (presentation; amounts still come from the server)
- Constraints: D-114.
- Done when: `e2e/t216-mobile.spec.ts` (bars, menu in one place, totals equal, a focused field not covered, no sideways scroll) and the variant test in `e2e/storefront-offers.spec.ts` pass at 320 px and desktop.
- Not done: the seller's theme preview does not draw the bottom bar.

### T-217 — Landing pages without a FAQ, in a selling order
- Status: Merged (#95, `223e6e83`, 2026-12-30), live since 2026-12-31; no migration
- Primary requirement: PR-9
- Risk Level: R1
- Constraints: D-115.
- Done when: `landing.test.ts` (a FAQ is not offered, an old page with one still parses, the limits of the new lists), `demo.test.ts`, and `e2e/landing.spec.ts` at 320 px and desktop pass.
- Not done: a photo per testimonial; a picture block beside it serves meanwhile.

### T-218 — Three storefront themes with settings: Etalase, Minimalis, Galeri
- Status: Merged with #96, live since 2026-12-31
- Primary requirement: PR-9
- Risk Level: R2; migration `0069`
- Constraints: D-116 (supersedes D-90), D-56 (a draft never reaches the public shop).
- Done when: `t218-store-themes.test.ts`, `t218-theme-form.test.ts`, `store-template.test.ts`, `demo.test.ts`, `e2e/t218-wall.spec.ts`, `e2e/theme-plugins.spec.ts` and `e2e/t10-theme-preview.spec.ts` pass on the final build, and the three themes are seen at phone, tablet and desktop width.

### T-219 — A photo per testimonial, and a new block above the order section
- Status: Merged with #96, live since 2026-12-31; no migration
- Primary requirement: PR-9
- Risk Level: R1
- Constraints: D-115; a photo of a buyer needs the buyer's consent, which the form says.
- Done when: `landing.test.ts` and `e2e/landing.spec.ts` at 320 px and desktop pass.

### T-220 — Faster, clearer area search and shipping quote at checkout
- Status: Merged with #96, live since 2026-12-31; no migration, no own area database
- Primary requirement: PR-9
- Risk Level: R2
- Constraints: areas and prices come only from the store's own courier account; no live call was made.
- Done when: the shipping tests of `packages/db/test` and the checkout e2e specs pass on the final build; a live area search is made before the first store.

### T-221 — Audit of orders, shop settings, invoices, roles and the Owner console, and the repairs
- Status: Merged with #96, live since 2026-12-31; no migration. The commits carry the number T-218.
- Primary requirement: PR-9
- Risk Level: R3 (money, access and mail); an independent static review ran on 2026-12-30
- Scope: five lanes, each with its own findings: order pages and buyer order status, shop settings and roles, subscription invoices, Owner console, and the code map with the documents.
- Constraints: D-27 (Bukalaris holds no seller money), D-91, D-108, D-110.
- Done when: `t218-console.test.ts`, `t204-g-billing.test.ts` and the browser specs of the changed screens pass on the final build.
- Limits: money that arrives after an order was cancelled is recorded through "Pesan lagi", not on the cancelled order. Asking to record a transfer does not take the subscription lock, so a void in the same instant can leave a request that can no longer be carried out; its execution refuses an invoice that is no longer pending.
- Not done here: changing an order before it is shipped, a replacement shipment, and four smaller findings (ADMIN-8, INV-6, INV-7, ROLE-7); see T-222.

### T-222 — The postponed findings of T-221, and the states nobody had looked at
- Status: Done, merged with #97 (`0bd70434`), live since 2026-12-31
- Primary requirement: PR-9
- Risk Level: R3 (money, stock and tax figures); migrations `0070` and `0071`
- Scope: "Ubah pesanan" (FEAT-1, D-117); a month and a sum on the faktur register (ADMIN-8), the company on the printed invoice (INV-6, operator side only) and an invoice CSV that equals the invoice (INV-7), all D-118; a notice when a person is moved to another store (ROLE-7); a question before unsaved theme settings are left, which no longer opens under the phone's menu; store pages with many collections no longer wider than a phone.
- Constraints: D-27, D-84, D-101, D-108.
- Done when: `t222-replace-order.test.ts`, `t202-faktur.test.ts`, `t71-invoice-export.test.ts`, `lifecycle.test.ts`, `e2e/t222-replace-order.spec.ts`, `e2e/theme-plugins.spec.ts` and `e2e/w2-shell.spec.ts` pass on the final build.
- Not done: a replacement parcel after delivery (FEAT-8, waits for the return terms); the CSV separator, until one download was opened in Excel on Windows with Indonesian settings.

### T-223 — The Bukalaris logo and favicon
- Status: Done (merged with #99, 2026-12-31)
- Primary requirement: PR-9
- Risk Level: R1
- Scope: the text logo "Bukalaris" as drawn paths, a BL mark for the favicon, SVG and PNG files, and their use on the public site (header and footer with the slogan), the sign-in pages, Seller Admin, the Owner console and the affiliate portal.
- Constraints: D-57, D-69: pages of a store and checkout keep the store's own logo.
- Done when: every named surface shows the logo at 320, 390 and 1366 px, the favicon is readable at 16 px, and `e2e/ui-public.spec.ts` and `e2e/public-site.spec.ts` pass on the final build.

### T-224 — Custom themes: Custom A, Custom B and later ones
- Status: Done (merged with #99, 2026-12-31): slots, assignment, migration 0072 and tests (D-120); a design is made when a store orders one
- Primary requirement: PR-9
- Risk Level: R3 (migration, Owner console action, store isolation)
- Scope: themes made by Bukalaris for one store, beside Etalase, Minimalis and Galeri (D-116). Now only the place for them (owner, 2026-12-31): the slots Custom A and Custom B, drawn like Etalase, and the assignment. A design is made when a store asks for one. The Owner console assigns one to a store or takes it back, and the audit trail records who did it. The store's own Seller Admin shows it and edits its logo, colour, pictures and text.
- Constraints: a custom theme is never shown or offered to another store, and the server refuses it when a store that was not given it asks for it. Products, prices, promotions, checkout, payment and shipping stay the shared ones; checkout has no custom version. No free HTML or script field.
- Done when: a test proves that a store without the assignment neither sees nor can save a custom theme, a test proves that taking it back returns the store to a normal theme with its content intact, and both tests failed once when the rule was removed.

### T-225 — Seller Admin as exact as the Owner console
- Status: Done (merged with #99, 2026-12-31)
- Primary requirement: PR-9
- Risk Level: R1
- Scope: 38 seller screens and 26 console screens measured at 1366 and 390 px, then one set of measures for both: the bar for late orders is one slim line, so a title starts where it does in the Owner console; settings and forms are 56rem wide and lists use the whole page; an empty main list shows the same picture everywhere; a line in a panel starts under its title; the affiliate page's sentence stands under its title; the person in the audit list is one line.
- Constraints: D-88, D-91, D-92, T-201: the bar for late orders stays on every page.
- Done when: the measured edges of the changed screens are equal at 1366 px, nothing scrolls sideways at 390 px, and the browser specs of the changed screens pass on the final build.

### T-226 — Every surface reviewed and refined on staging
- Status: Done 2026-12-31 (owner request): stages U1 to U6 accepted, each reviewed on staging (`docs/design/UX-PROGRAM.md`)
- Primary requirement: PR-9
- Risk Level: R1 for screens; a system fix takes the level of what it touches
- Scope: storefront and themes, Seller Admin, Owner console, buyer pages and Affiliate Portal, in six stages with a benchmark each; broken or missing flows behind them; demo stores with different products and themes. Lanes, stages and state: `docs/design/UX-PROGRAM.md`.
- Constraints: staging only; the owner's rules in that page; no live provider call.
- Done when: every stage in `UX-PROGRAM.md` is Done with its findings fixed or refused with a reason, `pnpm verify` passes on the final build, and staging shows it with the demo stores.

### T-227 — Indonesian store addresses and name-based product links
- Status: Done 2026-12-31 (owner request): built, tests pass on the final build
- Primary requirement: PR-9
- Risk Level: R1
- Scope: `/produk`, `/kategori`, `/cari` and `/keranjang` on every store host and in the path mode; one 308 from the English address; product address from the name; breadcrumb data, `id_ID`, canonical of `/promo`, search results out of the index (D-121).
- Constraints: links that are already out keep working; `/promo`, `/checkout`, `/lp`, `/o`, `/r`, feeds and the Storefront API keep their paths; no invented search figures.
- Done when: `packages/db/test/host.test.ts` and `catalog.test.ts` cover the redirects and the slug, the storefront browser specs pass on the final build, and staging answers an old address with one 308.

### T-228 — Pages at the root of the store, and a store blog
- Status: Done 2026-12-31 (owner request): built, tests pass on the final build
- Primary requirement: PR-9
- Risk Level: R2 (migration 0073, a public address family)
- Scope: `/<slug>` for pages; `/blog`, `/blog/kategori/<slug>` and `/blog/<slug>`; "Blog" in Seller Admin, in the menu editor, in the automatic footer and in the sitemap; cover, one category, first day of publication; articles in the six demo stores (D-122).
- Constraints: D-48 (one draft, one live version); old addresses keep working; no tags; no invented author.
- Done when: `t228-blog.test.ts`, `host.test.ts`, `content.test.ts` and `e2e/t228-blog.spec.ts` pass on the final build, migration 0073 ran on a populated copy, and staging shows a blog in every demo store.

### T-229 — One look and everyday words for every mail
- Status: Done 2026-12-31 (owner request): built, tests pass on the final build
- Primary requirement: PR-9
- Risk Level: R2 (mails with one-time links and amounts to pay)
- Scope: one frame for the mails of accounts, orders, billing, shipping, affiliates and security; wording; a view of each mail as it is sent in the local `/dev/outbox` (D-123).
- Constraints: stored text, recipients, dedup and expiry of links stay as they are; only our own addresses become a button; no invented promise.
- Done when: `t229-mail-look.test.ts` and every test that reads a mail pass, and samples were looked at at 390 and 700 px.

### T-230 — A home page of bukalaris.com that visitors can try
- Status: Done 2026-12-31 (owner request): built by AGY in two rounds, reviewed and corrected; `public-site.spec.ts` covers the simulation and the page without JavaScript
- Primary requirement: PR-9
- Risk Level: R1
- Scope: `/` on the platform host after a study of geraiexpress.com: the visitor's own shop name on the shop, one COD order in steps, three themes, the way of the money, prices, own characters and pictures.
- Constraints: `docs/design/PUBLIC-SITE.md`; prices from `plan.ts` with PPN; no QRIS or card, no figures about customers or income; an own look, not a copy of GeraiExpress; works without JavaScript.
- Done when: the page was reviewed at 320, 390, 768 and 1366 px in every state, `public-site.spec.ts` passes, and staging shows it.

### T-231 — The buyer cancels before the seller confirms
- Status: In progress (2026-12-31): built with its tests; two independent reviews asked for changes and every finding is repaired or answered (`BUILD-LOG.md`), the last repair without a review, which the owner accepted. Merged with #102; the owner still tries it on staging
- Primary requirement: PR-4
- Risk Level: R3
- Scope: "Batalkan pesanan ini" on `/o/<token>` with five reasons, the voucher use given back (migration `0074`), the mails of both sides, and the way back to the store.
- Constraints: D-124, D-125; one status writer; the app role cannot lower a voucher counter by itself; works without JavaScript.
- Done when: `t231-buyer-cancel.test.ts` and `t231-buyer-cancel.spec.ts` pass, each invariant failed a named test when it was broken on purpose, `0074` ran on a copy with data, the review has no open finding, and the flow was tried on staging.

### T-232 — Bug sweep of Round 3
- Status: Done 2026-12-31: eight defects repaired; merged with #102 after all checks were green
- Primary requirement: PR-1
- Risk Level: R2
- Scope: a script error where a form stands in for a dialog without JavaScript (`components/no-script.tsx`); 404 in place of 500 for an address with NUL or a broken escape (`platform/host.ts`); `cursor=0` and an unknown courier in the address; a typed NUL answered in words; typed text kept when the server refuses (affiliates, order, provider settings, manual payment); the success text of a paid digital order; long titles without spaces; a readable page for a dead referral link.
- Done when: `system-sweep.spec.ts`, `host.test.ts` and all browser projects pass in CI.
- Not covered: signed webhooks, valid invite and recovery links, and the rest of the form tests of the Owner console.

### T-235 — Small findings of the bug sweep
- Status: Partly done 2027-01-01 (owner: finish the UI and text ones): (1) the review form only, (3), (7) and (8) repaired, each with a test (`t170`, `t235-long-names`, the renamed label in five specs, `notify`). Left as they are: (1) the refund account form (money), (2) reasons in dialogs (their actions decide money and access, and would have to answer in place instead of redirecting), (4) the security policy report (guard), (5) and (6) (server answers of admin pages, not text)
- Primary requirement: PR-1
- Risk Level: R2
- Scope: (1) the refund account and the review form on `/o/<token>` lose what was typed when the server refuses; (2) so do reasons asked in a dialog; (3) names of about 190 characters without a space widen `/seller/navigation`, the storefront product page and the landing preview; (4) the security policy reports a hidden `<svg>` of React on `/admin/logs` and `/seller/analytics?bagian=produk`, without visible effect; (5) `/admin/accounts` answers 500 to a search above 512 characters; (6) an unknown id in the detail of audit and logs answers 200; (7) `/admin/stores/new` says "Slug" where `docs/design/ADMIN-UI.md` says "Alamat link", which five browser tests read; (8) the page of an invalid order link has a decorative icon that the other empty pages no longer have, and no way on; (9) moved to T-237; (10) closed: the owner decided on 2027-01-01 that a cancelled order gives its flash sale quota back too (D-133), built as T-238.
- Done when: each has a test that failed before its repair, or a line that says why it stays.

### T-238 — A cancelled order gives its flash sale quota back
- Status: Done 2027-01-01 (owner decision D-133), #108; on staging, where a cancelled order gave its piece back
- Primary requirement: PR-26
- Risk Level: R3
- Scope: migration `t238_flash_quota` (`flash_sale_redemption.released_at`, its guard, the trigger that lowers `sold_count`), `releaseFlash` in both status writers, the lock order of the buyer's own cancellation, and the two sentences about quota in the promotion form. No backfill; the voucher rule stays (D-124).
- Constraints: D-133, D-117, D-124; the app role cannot lower `sold_count` or release a live order; a cancellation never fails because a price changed; locks as in checkout: promotion lock, flash sale rows by variant, voucher, stock.
- Done when: `t238-flash-quota.test.ts` and the flash sale test in `t88-unpaid-expiry.test.ts` pass, each invariant failed a named test when it was broken on purpose, the migration ran on a copy with data, and the review has no open finding.
- Review: one independent pass, changes required; the four findings are repaired, the repairs were not reviewed again (owner decision).

### T-240 — The old Partner code and its detail leave the public repository
- Status: Done 2027-01-01 (owner decision D-134), #109
- Primary requirement: PR-27
- Risk Level: R2
- Scope: the Partner client, the registration and recovery of accounts, their console menu and their tests are removed; the documents keep the decisions and lose the detail; `scripts/check-partner-exposure.mjs` stops the detail from coming back. Tables, applied migrations and orders on an old account stay. The sealed key, its re-seal and the entry gate keep their tests.
- Done when: `node scripts/check-partner-exposure.mjs` passes, `t48-*` and `t239` pass, and the browser test `t48` passes at both widths.
- Follow-up outside this repository: the same clean-up for TokoPhi, whose repository is public too. Only recorded here; nothing is changed there without the owner.

### T-242 — Staging shows a complete demo, and only that
- Status: Built 2027-01-01 (owner request: "staging isi demo aja", with sales, users, transactions and ratings, so that the live site stays clean)
- Primary requirement: PR-27
- Risk Level: R2
- Scope: `packages/db/src/demo` gets reviews on about half of the finished orders, proofs of transfer in every state, a download in two stores, an open staff invitation per store and three reported console problems. Staging no longer runs `seed.ts` (`toko-a`, `toko-b`), and its Owner console counts the demo stores (D-136).
- Not in it: buyer accounts (the platform has no buyer login), faktur and NPWP (they need real numbers), a VIP or suspended store.
- Done when: `packages/db/test/demo.test.ts` passes; staging was reset and holds only `demo-*` stores; the live database holds no store.

### T-241 — A store asks Bukalaris to open its Mengantar account
- Status: In progress (2027-01-01, ADR-0018), against a fake only. Part 1 (database, services, worker) is built and had three independent passes (the third over the repairs of the guard and the service); each asked for changes, all are repaired; the repairs of the third were not reviewed, and the owner decided to merge without a fourth pass (2027-01-01); part 2 (the consent screen, connecting again, disconnect, the owner's switch; D-135) is built and had its one independent pass: changes required, repaired, and the repairs were not reviewed again
- Primary requirement: PR-27
- Risk Level: R4
- Scope: request and consent tables with their database guards, the worker that carries a request out, the seller screen, refresh and disconnect, the owner's switch. Each change to the database or a credential gets one independent review before it is merged.
- Done when: the tests of ADR-0018 decisions 1, 4, 5, 7, 8 and 10 each failed once when the rule was broken on purpose; the seller screen works at 320 px, with the keyboard and without JavaScript.
- Part 1, built 2027-01-01: migration `0077` (consent, request, `connected_via`, the switch, the guards), `shipping/account-request.ts`, `shipping/mengantar/account-port.ts` with its fake, JOB-48, and the rule of the paste path in `payments/provider-accounts.ts`. Test `packages/db/test/t241-mengantar-request.test.ts`; the rules broken on purpose are in BUILD-LOG 2027-01-01.
- Part 2, built 2027-01-01: migration `0078`, the request on `/seller/payments` (`mengantar-account.tsx`), `reconnectMengantarAccount`, the switch in `/admin/shipping#akun-toko` (four-eyes `providers.account_requests_on`; off needs one person and a reason). Turning it on takes up the requests that waited, the owner's "Cek lagi" starts a stopped round, and the owner gets a mail when a request ends without an account. Tests: the same file and `apps/web/e2e/t241-mengantar-account.spec.ts`.
- Open: the Webhook of the partner, the private transport, a shared budget for calls, how long a consent is kept (Q-11), what happens to the account when a store closes.
- Known limit of the fake: it lives in the memory of the worker. After a restart it has forgotten its accounts, so connecting one again keeps waiting on staging.
- Before a live partner transport is installed: one full independent review of this task is repeated, over the whole feature and not only a delta (owner decision, 2027-01-01).
- Waits for the owner: the conditions of ADR-0018 before the first call.

### T-239 — No store is registered with the courier aggregator by itself
- Status: Done 2027-01-01 (owner request), #107; on staging, where the 8 waiting rows were closed and every active account stayed
- Review: two independent passes, changes required both times; every finding is repaired or answered, and the repairs of the second pass were not reviewed again (owner decision).
- Primary requirement: PR-24
- Risk Level: R3
- Scope: migration `0076` stops giving a new store a waiting Partner row and closes the rows that still wait (`disabled`, which the database never lets go back); the two schedules that registered every store and compared the list are gone. Nothing changes for a store on its own account.
- Why: the schedules did nothing only because no live connection existed. The first one installed would have registered every store without asking its owner.
- Done when: `packages/db/test/t239-no-auto-partner.test.ts` passes: it runs the migration itself; on a copy with 626 orders the migration changes no active account.

### T-237 — Courier and payment in checkout stay a pair that can be ordered
- Status: Done 2027-01-01 (owner request)
- Primary requirement: PR-9
- Risk Level: R2
- Scope: checkout only. COD stays chosen, a courier without it is locked with the reason, and choosing COD moves such a courier (D-132). The first version (#104, #105) moved the payment to bank transfer instead. The totals and what the server accepts did not change.
- Correction: T-235 said that checkout opens with such a pair. It does not: the script used on staging had clicked the row that says "Tidak melayani COD" itself. What was real: after choosing that courier, COD stayed chosen and the order was refused.
- Known limit: without JavaScript nothing is locked; the row of the courier says that it does not serve COD and the server refuses the pair.
- Repair of the first version (#104): the rule read the couriers from the totals, which are missing while the cart itself is refused (a flash sale quota that is too small). It reads the rows now; found by the trial on staging.
- Done when: the T-237 test in `apps/web/e2e/t113.spec.ts` passes; each half failed on the code before it.

### T-236 — Every page and sub page photographed once more (stage U7)
- Status: Done 2027-01-01 (owner request); built by AGY, reviewed here
- Primary requirement: PR-9
- Risk Level: R1
- Scope: stage U7 of `docs/design/UX-PROGRAM.md`: layout, target sizes and stale words; no change of behaviour.
- Done when: the browser projects pass in CI and staging shows it.

### T-233 — A mail stopped by a spent quota goes out by itself
- Status: In progress (2026-12-31): built with its test on `task/after-100`
- Primary requirement: Q-16
- Risk Level: R1
- Scope: a mail that Cloudflare refused with 429 is sent again an hour after each refusal, for two days, while its link still works (`registerReconciler` in `packages/db/src/ops/jobs/mail.ts`). Before, somebody had to press "Kirim ulang" in `/admin/ops`.
- Constraints: only a 429 proves that nothing was sent and passes by itself; 401, 403, 5xx and a lost connection still wait for a person (D-106).
- Done when: the T-233 test in `t73-mailer.test.ts` passes and fails when the 429 rule is widened.

### T-234 — A buyer whose parcel could not be delivered can answer at once
- Status: In progress (2026-12-31): built on `task/after-100`
- Primary requirement: PR-5
- Risk Level: R0
- Scope: while the courier reports that a parcel could not be handed over, the seller button on `/o/<token>` opens a chat that says on which day the buyer can receive it. Today only the seller is told; a mail to the buyer about it is not built.
- Constraints: one way to the seller per page; the message holds no name or address; the status changes only through the courier or the seller.
- Done when: a browser test finds the message on an order with a failed delivery.

### T-243 — The public pages of bukalaris.com reach the level of the owner's reference
- Status: Done 2027-01-02 (#116, built by AGY, reviewed here); the owner has not approved the look yet
- Primary requirement: PR-9
- Risk Level: R1
- Scope: `/`, `/fitur`, `/fitur/pengiriman-cod`, `/harga`, `/cara-mulai`, `/tentang`, `/kontak`, header and footer: dark hero with one name field, sticky header, white and tinted bands instead of cards, one WhatsApp link per page, real screenshots early on `/fitur`, prices in the first screen of `/harga`.
- Constraints: brand and copy stay Bukalaris; no claim that is not true; contract in `docs/design/PUBLIC-SITE.md`; consoles and storefronts unchanged.
- Done when: `public-site.spec.ts` and `ui-public.spec.ts` pass and the owner approves the pages on staging.

