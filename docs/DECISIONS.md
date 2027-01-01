# Bukalaris implementation decisions

Repository-level decisions taken while implementing. Costly-to-reverse
architecture choices get an ADR (`docs/adr/ADR-*.md`); this file records the rest,
including deliberate ceilings. Newest last.

## D-1 — M1 stack and pinned versions (2026-10-06, T-1)

Decision: pnpm workspace (`pnpm@11.22.0`), Node 24 (engines `>=22` since 2026-12-16, `cn` 0.5 requires it; was `>=20.9.0`, Next 16
minimum). Exact pins, checked against the npm registry on 2026-10-06:

| Package | Version | Note |
|---|---|---|
| next / eslint-config-next | 16.5.1 | App Router, Turbopack default, `proxy.ts` replaces middleware. Security bump from 16.3.8 on 2026-11-05 (T-96: GHSA critical RCE in Image Optimization/`use cache`, high Server Actions DoS; vulnerable >=16.0.0 <=16.4.0). Bumped 2026-12-16 (minor/patch, no advisory). |
| react / react-dom | 19.3.1 | Version paired by `create-next-app@16.3.8`. Bumped 2026-12-16 (minor/patch, no advisory). |
| typescript | 6.0.3 | 7.x (native) only exposes an `unstable/*` API; typescript-eslint 8.71 supports `<6.1` |
| eslint | 9.39.5 | eslint-config-next plugins not yet verified on ESLint 10 |
| tailwindcss / @tailwindcss/postcss | 4.3.5 | Bumped 2026-12-16 (minor/patch, no advisory). |
| shadcn (+ @base-ui/react 1.9.0, cn 0.5.2) | 4.24.1 | `base-nova` style from `shadcn init -d`. Bumped 2026-12-16 (minor/patch, no advisory). |
| drizzle-orm / drizzle-kit | 0.45.4 / 0.31.11 | Stable lines; 1.0 is still RC. Bumped 2026-12-16 (minor/patch, no advisory). |
| postgres (postgres.js) | 3.4.9 | Pure JS driver, no native build |
| better-auth | 1.7.30 | See ADR-0004. Security bump from 1.7.7 on 2026-12-16: eight vendor advisories of 2026-11-03, fixed in 1.7.16; none applies to this configuration (no cookie cache, secondary storage, change-email, admin, organization, passkey or OAuth); HTTP endpoint set unchanged (126) |
| zod | 4.6.7 | Security bump from 4.6.5 on 2026-11-05 (T-96: high, memory exhaustion on oversized constrained collections, fixed in 4.6.6) |
| vitest | 5.1.2 | Bumped 2026-12-16 (minor/patch, no advisory). |
| @playwright/test | 1.66.0 | Bumped 2026-12-16 (minor/patch, no advisory). |
| PostgreSQL (compose) | 17-alpine | Local dev; host port 5442 |

Telemetry is disabled for Next (`NEXT_TELEMETRY_DISABLED=1` in scripts and
Dockerfile) and Better Auth (`telemetry.enabled: false`). Fonts use the system
stack instead of `next/font/google`, so builds need no external font fetch.

## D-2 — One Next.js app for M1; Astro storefront deferred (deliberate ceiling)

Superseded in part (2026-10-27): the separate-apps proposal below and the ceiling "no separate origins/cookie namespaces per surface" are replaced by [ADR-0008](adr/ADR-0008-platform-architecture-and-routing.md) and TD-7: one Next.js application with exact-host dispatch and a separate host-only cookie and session audience per surface (delivered by T-70). The Astro recommendation is superseded by the owner direction recorded in 02-PRD ("Stack and named surfaces"). The text below is kept as history.

Context: Architecture proposes `apps/bos`, `apps/app`, `apps/checkout`,
`apps/storefront` (Astro) and `apps/worker`.

Decision for M1: a single Next.js app `apps/web` hosts the Owner console (`/admin`, formerly Super Admin),
Seller Admin (`/seller`), a minimal storefront (`/s/<slug>`, also reachable via
`<slug>.<STORE_ROOT_DOMAIN>` host rewrite in `src/proxy.ts`) and hosted
`/checkout`. Shared business rules live in `packages/db` so a later split
reuses them unchanged.

Ceiling and upgrade path: no separate origins/cookie namespaces per surface
(IAM "separate operator and merchant session namespaces" is not met), no Astro
renderer, no checkout handoff/session (ARCH-7), single responsive theme. Split
surfaces into their own apps when M2 introduces custom domains, the external
channel handoff or the second theme; the core services move with no rule fork.

## D-3 — Store is the tenant root in M1

The data model shows TENANT ||--o{ STORE. M1 has exactly one store per seller
organisation and no tenant-level data, so `store` is the tenant root and
`store_id` is the ownership key on every seller-owned row. Upgrade path: add a
`tenant` table and `store.tenant_id` when a seller needs more than one store
under one billing/ownership root.

## D-4 — Tenant enforcement in M1: scoped data access + compound FKs; RLS deferred

Superseded (2026-10-07, T-27): row-level security with the three roles `bukalaris_owner`, `bukalaris_app` and `bukalaris_platform` is implemented; [ADR-0005](adr/ADR-0005-database-tenant-isolation-rls.md) and its 2026-10-27 amendment (T-59) are the current tenant-enforcement decision. The text below records the M1 ceiling as history.

Decision: Every store-owned query lives in `packages/db/src/*.ts` and takes a
scope object (`SellerScope`, `StorefrontScope`, `OperatorScope`) produced only
by `packages/db/src/scoped.ts`: from verified membership (`sellerContext`),
from active-store host/slug resolution (`storefrontScope`), or from a
`platform_operator` row (`operatorScope`). Queries filter by `scope.storeId`.
Child rows use compound `(store_id, parent_id)` foreign keys, so a write that
mixes stores fails in PostgreSQL even if application code is wrong.

Ceiling: no PostgreSQL row-level security and a single DB role for app and
migrations (05-DATA-MODEL recommends both). Upgrade path: add a non-owner
runtime role, `SET LOCAL app.store_id` per transaction inside the scope
helpers, RLS policies on store-owned tables, and run the existing isolation
tests under that role.

## D-5 — Checkout stock and payment policy defaults (Q-10 closed by D-84)

Safe reversible defaults of M1. D-84 (2026-12-23) decides Q-10: expiry with restock on proof, no backorder, no revival by a late payment. No cart reservation still holds.
- No cart reservation; stock is decremented atomically at order submit
  (`UPDATE … WHERE stock >= qty` in the order transaction). No expiry,
  cancellation or restock flow exists in M1.
- COD orders are `placed`; manual transfer orders are `awaiting_payment` and
  get a payment instruction from the (fake) AutoLaris adapter after commit. A
  failed instruction leaves the order `awaiting_payment` with no reference
  (explicit pending state, NFR-5). Nothing marks an order paid in M1.
- Shipping fee comes from the server-side (fake) Mengantar quote; the client
  only names the courier option.

## D-6 — Cart, idempotency and order-outcome access

- The cart is a server row keyed by a random UUID kept in an HttpOnly cookie
  named per store (`bl_cart_<storeId>`, REVIEW R-8); the UUID is the buyer's
  capability. Carts of different stores coexist in path mode; in host mode the
  host-only cookie is already per store. A cart belongs to one store
  (FK-enforced); a foreign-store or checked-out cart id is never reused.
- `/checkout?store=<slug>` only selects which store's cart cookie to read; the
  store must be active and the cart row must belong to it, otherwise checkout
  shows nothing.
- `order.cart_id` is unique (one order per checked-out cart); idempotency key
  is unique per store and stored with a SHA-256 request hash. A replay with the
  same key and payload returns the same order; a different payload is rejected.
- The confirmation page requires the checked-out cart id cookie
  (`bl_order_cart`); an order number alone shows nothing.
- Ceiling: same-origin cookies only — no checkout handoff/session for external
  storefronts (ARCH-7, T-19).

## D-7 — Test databases

Integration tests use `bukalaris_test` (truncated per test). Playwright uses
`bukalaris_e2e`, which `apps/web/e2e/global-setup.ts` wipes, migrates and
seeds on every run, and runs against the standalone server build. Neither
touches the dev database `bukalaris`. Guards refuse URLs without `_test` /
`_e2e` before truncating or wiping.

## D-8 — External catalog identity, URL segment and slug aliases (2026-10-07, T-14)

Decision: `product.catalog_id` and `variant.catalog_id` are `bigint NOT NULL UNIQUE`
columns defaulted from one dedicated sequence `catalog_id_seq` (START 10000) shared by
both tables, separate from the identity primary keys, backfilled for existing rows by
the `ADD COLUMN … DEFAULT nextval()` rewrite (distinct per row), and frozen by a
`BEFORE UPDATE OF catalog_id` trigger (`catalog_id_immutable`, migration 0003).
TypeScript reads the column through a `customType` as a **string**; the Storefront API,
order-line snapshot (`order_line.variant_catalog_id text`) and future feeds/events carry
it as a string too (PR-12, PR-20 content ids: variant id = item, product id = group).

Why bigint + sequence over text/random: the sequence is collision-free under concurrency
without MAX+1 or retries, is cheap to index, and the shared sequence guarantees an item id
never equals a group id. Why ≥ 10000: the memory rule asks for at least five digits with
no zero padding; starting the sequence there gives that for free and makes a numeric URL
segment unambiguous — ≥ 5 digits is a catalog id, fewer digits is a legacy database id.

URL (path word renamed by D-121): the canonical product path is `/produk/<slug ?? catalog_id>`. The database id no
longer appears in storefront URLs; a legacy `/products/<db id>` (only ever generated
locally — nothing is deployed) still resolves and 308s to the canonical path. The seller
editor keeps `/seller/products/<db id>` (short, routine navigation) and displays the
catalog id as "ID produk" with a copy button.

Slug aliases: renaming a product's readable slug inserts the old slug into
`product_slug_alias (store_id, slug) → product_id`. An alias resolves straight to its
product, so one 308 reaches the canonical URL (no chains); a slug that is an alias of
another product cannot be taken (`slug_taken`), and a product reclaiming its own old slug
deletes the alias. Slug changes within a store are serialised with
`pg_advisory_xact_lock(store_id)` so the alias check and the unique index cannot race.

Ceilings: no alias for the numeric canonical (ids never change, so none is needed); no
feed export yet (granularity frozen as variant item / product group per Q-7); the
hand-written trigger and backfill live in `0003_catalog_guards.sql` and must be kept
verbatim when migrations are consolidated.

## D-9 — Migrations are append-only from 2026-10-07

Until wave 2a, post-M1 migrations were regenerated into one file at each merge
because nothing was deployed. `0003_catalog_guards.sql` is hand-written
(immutability trigger, backfill), so from now on migrations are append-only:
a branch's generated migrations are dropped at merge only when they contain no
hand-written SQL, and the merged schema is regenerated as the next number on
top of `main`. From the first deployment on, adding a NOT NULL column to a
populated table follows expand → backfill → contract (15-DELIVERY-MIGRATIONS
DEL-2); `0004` adds NOT NULL order columns without defaults, which is only
acceptable because no database with orders exists yet (dev DB checked: 0 orders).

## D-10 — App role may update the store-less `mail_outbox` for redaction (2026-10-07, T-43) — SUPERSEDED 2026-10-28 by T-73

Superseded: migration 0012 revokes every `bukalaris_app` privilege on `mail_outbox`; the app reaches it only through the SECURITY DEFINER functions `mail_enqueue`, `mail_privacy_export`, `mail_privacy_redact` and one more (all store-bound, registered in `DEFINER_FUNCTIONS`). The text below is the historical ceiling.

Decision (accepted ceiling): `0009_wave4_rls.sql` grants `UPDATE ON mail_outbox
TO bukalaris_app` so a seller's buyer-data redaction (`redactOrders` in
`packages/db/src/privacy.ts`) can strip the body, and for buyer copies the
address, of mails already written to the dev mail sink. `mail_outbox` has no
`store_id` and no RLS policy, so this grant is table-wide, wider than the tenant
boundary. The code only touches rows matched through the store's RLS-protected
`order_notification` records and platform-wide order ids, inside the store's
`inStore` context; no other app code updates `mail_outbox`.

Why acceptable now: `mail_outbox` is the local/dev sink (OPS-01 `/dev/outbox`),
no real mail provider exists, nothing is deployed, and redaction must reach
every copy of the buyer's contact data (SEC-19, PRIV-4).

Revisit when a real mail provider is chosen: add `store_id` + `FORCE ROW LEVEL
SECURITY` to `mail_outbox` (or its replacement), or move the body redaction to
the platform role, then revoke the table-wide app `UPDATE`.

## D-11 — COD release H+1 and M3 ledger ceilings (2026-10-27, ADR-0006)

Superseded (2026-10-27, later the same day): the H+1 release rule below is replaced by D-14 (release at delivered and reconciled). The ceilings list at the end of this entry stays valid.

Decision (owner, 2026-10-27): COD merchandise proceeds are booked `pending` when
the order reaches `completed` (delivered) and released to `available` 24 hours
later (`cod_release_delay_hours`, default 24; "H+1"). Prepaid proceeds release at
`completed`. Nothing releases at `shipped`.

Why acceptable now: the delay is a return-window buffer, not proof of remittance.
The platform still advances COD cash for the Mengantar remittance lag, and no
Mengantar COD settlement mechanism or report is verified. This stays a Q-17
legal and finance gate before the first real COD shipment, and it is sized by
`min_payout_idr` plus the delay, not by seller convenience.

Ceilings accepted for M3 (revisit when a real Mengantar booking exists):
- One booking per order (`shipment_order_uq`): rebooking after a cancelled or
  failed booking is unsupported until an immutable booking-attempt record exists;
  the ledger enforces one `shipping_debit` and one reversal per order.
- The buyer COD handling fee is OFF by default because Mengantar's COD fee is
  already inside the quoted courier cost; enabling it needs a re-pricing check.
- Provider facts in ADR-0006 decision 10 (status code mapping, COD settlement,
  COD fee floor and VAT, reference-length limits, cancellation semantics, IP
  allow-list) are unverified and gate live use only.

## D-12 — Startup posture, Owner console naming, Update Log host and issue-report button (2026-10-27, ADR-0008, ADR-0011, ADR-0012)

Decision (owner, 2026-10-27):
- **Posture.** Bukalaris is an online-store platform (Shopify-like), not a marketplace.
  Each store is run by its own seller, who handles their own taxes; affiliates handle
  tax on their own commission. Licensing and permit alignment will be adjusted later.
  For the startup phase obligations are relaxed on tax, KYC and compliance: seller
  verification is an optional record that never gates store activation, no tax gate,
  withholding or collection runs, and the Compliance center and tax liability
  machinery are dormant Phase 2 (T-64, T-67 deferred). Security, audit, masking, MFA
  and four-eyes for money are not relaxed.
- **Naming.** The platform operator surface (the **Owner console**, formerly
  "Super Admin" / "Bos"; the interim host label `berkah` was never deployed) lives at
  `owner.bukalaris.com`. Existing ids (`SA-nn`, `/admin`,
  `platform_operator`) are not renamed. The store-level role `owner` ("Pemilik toko")
  is a different thing; ADR-0011 holds the disambiguation rule.
- **Update Log host.** `logs.bukalaris.com` is the public product Update Log
  (ADR-0008), not the internal Log System (OBS-5, `/admin/logs`). `owner` (active) and
  `logs` join the reserved platform labels; `berkah` and `bos` stay reserved-unused.
- **Issue report.** A persistent "Lapor masalah" button in every Owner console page
  header files an issue report into an internal queue (DATA-14 `issue_report`,
  SA-50, T-68).

Why acceptable now: nothing is deployed and no real seller, affiliate, buyer or money
exists; the applicability of PP 80/2019, UU PDP and PSE registration is UNVERIFIED and
an advisor item, not a startup blocker; the dormant designs (ADR-0011 Phase 2,
ADR-0012) keep the later switch-on a configuration and acceptance exercise, and the
rename touches copy only.

Revisit when: licensing or permit alignment completes, or an advisor or the authority
classifies the platform as a marketplace or electronic-system operator; before the first
real seller or affiliate payout and before the first real users' personal data is
processed in production; a complaint, takedown or privacy request arrives that ordinary
cases cannot handle; the platform grows beyond what a single small operator team can
review.

## D-13 — Tax identity before the first payout becomes a policy flag (2026-10-27, ADR-0012)

Superseded rule: the earlier owner wording of the same day, "NPWP/KTP tax identity is
required before the FIRST affiliate payout" with the platform as withholding agent
(ADR-0009, BILL-8, PRIV-6, T-53).

Decision (owner, 2026-10-27): for the startup phase this is no longer a rule. It
survives only as the effective-dated policy flag `tax_identity_required_for_payout`
(default OFF) in `tax_setting` (DATA-15); `withholding_enabled` is also OFF. A payout
is not gated on tax identity, carries `tax_idr = 0` and `net = gross`, and affiliates
see earnings statements; tax identity capture is optional and voluntary once
`identity_capture_enabled` is switched ON after the PRIV-10 notice is approved. The
earlier behaviour stays fully specified as the Phase 2 mode that the platform owner activates (Tax activation), with approval by a second operator holding `tax.approve`,
under the ADR-0012 section 5 criteria.

Why acceptable now: affiliates handle their own tax, the platform is not a designated
marketplace collector (ADR-0012 F1), and no live payout exists; the statutory
treatment of commission withholding is UNVERIFIED (ADR-0012 F2, F3) and an advisor
item.

Revisit when: the owner decides to activate withholding or the payout gate; a named
tax advisor confirms the policy facts; the tax authority designates Bukalaris or
licensing alignment changes its classification (a new ADR, ADR-0012 section 6); or
payout volume makes statements alone insufficient.

## D-14 — Seller money is credited only for delivered and reconciled parcels (2026-10-27, ADR-0006)

Supersedes: the H+1 (24 hours after delivery) release rule of D-11.

Decision (owner, 2026-10-27): a sale is released to the seller's `available` balance only when the order is delivered AND the delivery is reconciled (`reconciled_at`, `reconciliation_source`). Nothing is credited for a parcel that is in transit, returned or cancelled, so there is no negative balance by construction (the earlier negative-balance question, OPEN-F1, falls away). Returns after delivery are outside the ledger scope in M3. Whether and how the provider reports delivered-and-settled status is UNVERIFIED, so until it is verified reconciliation is a batch run in the Owner console (four-eyes) against provider evidence.

Why acceptable now: no real seller or money exists and the reconciliation signal is unverified; a manual batch is the safe default.

Revisit when: the provider's settlement signal is verified and an automatic source can replace the batch (the `reconciliation_source` column already distinguishes them).

## D-15 — Unified Bukalaris-managed shipping: Partner API seller generation, shipping discounts and cashback in our hands (2026-10-27, ADR-0006, ADR-0007)

Supersedes: the interim hybrid / `own_key` / System A vs System B split drafted earlier on 2026-10-27.

Decision (owner, 2026-10-27): 100% of shipping, payments, discounts, margin, and shipping cashback are managed by Bukalaris under **one unified system**. Sellers never paste an external Mengantar API key (`own_key` is deleted) and there is no two-system split (`SA-54` is retired into `SA-07`). Instead, Bukalaris generates a new Partner-managed Mengantar seller account (`partner_managed`) for every store — even sellers who previously had an older external Mengantar account must use the new Bukalaris-generated account (using a platform-managed store routing email or fresh email if the address is already known) — with the platform master Mengantar account (`platform_master`) as fallback. The Owner console (`SA-07`) controls courier service eligibility (`courier_service_policy`), shipping discounts, platform margin, and shipping cashback split rules (`cashback_rule`, booked as `ledger_entry.kind = 'cashback'` and released only when delivered and reconciled). COD is offered only for courier services with `cod_allowed` and `return_free` (currently SPX, data-driven, never hard-coded; UNVERIFIED live gate `OPEN-F7`). Prepaid orders always pay through our AutoLaris gateway.

Why acceptable now: keeps all money, discounts, cashback, COD reconciliation, and affiliate commissions under one unified ledger and operator control; partner settlement/cashback sweep mechanics with Mengantar are gated on `OPEN-F9` before switching live COD from `platform_master` to `partner_managed`.

Revisit when: Mengantar confirms partner settlement/cashback sweep (`OPEN-F9`) and SPX free-return terms (`OPEN-F7`) in writing/sandbox.

## D-16 — Affiliate commission only for delivered parcels across all opted-in orders, 3-day hold default (2026-10-27, ADR-0009)

Decision (owner, 2026-10-27): an order in transit, returned or cancelled earns no commission. Because all orders (prepaid and COD) run through Bukalaris's single unified system (D-15), **all opted-in seller orders are eligible for affiliate commission**. Commission is credited only when the order is delivered AND its seller sale is released (D-14), then held for `affiliate_hold_days` (decided default: **3 days**, Owner-configurable in `SA-12`). There is no `unfunded` state and no `commission_void` ledger kind: a return before delivery voids the attribution as a state change. Precedent (99ribu): commission matures after verified receipt + hold, is voided on in-transit return, and a late claim after payout is an explicit manual finance correction.

Why acceptable now: unified shipping eliminates the seller-account COD funding gap and removes exposure to in-transit returns.

Revisit when: real delivery/return rates warrant adjusting `affiliate_hold_days` in the Owner console.

## D-17 — PPN off by default and Owner-switchable (2026-10-27, ADR-0012, BILL-7)

Decision (owner, 2026-10-27): PPN is OFF by default. The Owner console can switch it with the capability `tax.manage`, a confirmation dialog and a required reason, audited and applying to new invoices only; it is not four-eyes and has no hard PKP gate. The rate is always an effective-dated `vat_output` policy value; no 11% is computed or hard-coded in the startup phase. The company (PT) legal documents are not issued yet, so no PPN invoice document or e-Faktur is produced. Readiness (PT documents, PKP status, accountant, invoice/e-Faktur export, confirmed rate policy; ADR-0012 OPEN-T20) is the deferred task T-75 and gates that task, not the switch.

Why acceptable now: Rp0 PPN on every invoice is the honest state until the entity, PKP status and an accountant exist.

Revisit when: the PT documents, PKP status and an accountant are in place (T-75 entry criteria). Changed by D-108 (2026-12-25).

## D-18 — Issue-report screenshots: none in Phase 1 (2026-10-27, UX-22)

Decision (owner, 2026-10-27): the "Lapor masalah" control stores text and captured technical context only; no screenshot attachment is built in Phase 1. The dormant attachment table stays unused.

Why acceptable now: screenshots can show revealed personal data, and scrubbing images is not specified.

Revisit when: an attachment design with size caps, re-encoding, access control and PRIV-9 purpose rules is accepted.

## D-19 — Decided payout anti-fraud controls, self-service recovery, and startup SLA/DR baseline (2026-10-27, ADR-0006, ADR-0010, ADR-0011, DR-1)

Decision (owner, 2026-10-27, "sisanya kamu sesuaikan"):
1. **Bank-destination payout controls (closes OPEN-F5):** Mandatory for all seller and affiliate payouts: step-up authentication, notification to the previous verified contact, a **72-hour hold** on any new or changed bank destination (default 72 hours, Owner-configurable; also applied after credential recovery or MFA reset), and account-holder-name check shown to the four-eyes approver.
2. **Staff ownership recovery & buyer merge disabled in Phase 1 (closes D6):** Staff-executed store-ownership recovery (`members.recover`) and staff-executed buyer merge (`merge.execute`) remain disabled (404) in Phase 1. Locked-out sellers use self-service recovery (registered email or phone OTP, MFA recovery codes); buyers merge accounts only via self-service proof of possession of both identifiers.
3. **Startup SLA/DR baseline (closes D8):** Option B with client-side encryption in `14-SLA-DISASTER-RECOVERY.md`: **99.5 % availability target** (~3.6 hours/month budget), **hourly `pg_dump -Fc` (RPO 1 hour)**, **RTO 4 hours** proven by `scripts/db-restore-rehearsal.sh` before pilot, and **client-side encrypted offsite dumps** to Cloudflare R2 before live customer or bank data is stored.

## D-20 — Owner confirmations before Chain A implementation, and the quality bar versus Tokophi (2026-10-28, ADR-0005, ADR-0006..ADR-0010, T-59, T-60, T-61, T-70)

Decision (owner, 2026-10-28, "mengikuti keputusanmu", i.e. every recommendation of the 2026-10-28 decision list is accepted):
1. **T-59 accepted** (RLS framework and narrow platform grants; amends ADR-0005, so that amendment is accepted too). Not started.
2. **T-60 accepted** (platform capability grants for the Owner console). Not started.
3. **T-61 accepted** (variant weight and parcel weight). Implemented locally 2026-10-28. Accepted behaviour change: parcel weight is quantity × variant weight rounded up to whole kg (minimum 1 kg), so two 1 kg units now quote as 2 kg. Mengantar rounding and minimum weight stay UNVERIFIED.
4. **T-70 accepted** (exact-host dispatch, per-surface sessions, reserved labels), implemented locally ahead of its T-59 dependency. Conditions that stay open: the T-59 role design for the auth tables is applied when T-59 lands, and session-bound CSRF tokens (DOM-6) are built before any non-local exposure; until then the exact-`Origin` and Fetch-Metadata checks are the only CSRF control.
5. **Existing local code is kept** (T-51, T-61, T-70). Nothing is committed or branched unless the owner asks for that specific action; a patch and tarball backup sits outside the repository.
6. **Operator identity uses separate operator tables**, not the seller account tables (closes the T-59 "operator auth instance" OPEN). Details belong to the T-59 slice that owns the auth tables.
7. **OPEN-F4 (buyer refund) decided:** refund the full `payable`, including the gateway admin fee; disburse by manual transfer to a destination the buyer supplies on the signed order-status page, verified by an operator under the refund capability. Applies before the first refund.
8. **OPEN-B1 (lapsed subscription periods) decided:** do not back-bill. Close each lapsed period `void` with reason `lapsed`, invoice the current period and keep the billing anchor.
9. **ADR-0006, ADR-0007, ADR-0008, ADR-0009 and ADR-0010 are Accepted** as decisions (not as implementation evidence; their implementation status stays in `TASKS.md`). **ADR-0011 and ADR-0012 stay Proposed** until the owner re-reads them (Owner console governance and tax workflows). ADR-0001..ADR-0003 are unchanged.
10. **Mechanical documentation update authorised:** rename `CRSEC-nn` review ids so the traceability checker no longer reads them as `SEC-nn`, repair the five malformed tables, and give each task with nested Done-when bullets a one-line summary on the `Done when:` line. No meaning changes.

Quality bar (owner, 2026-10-28: "the system we build will be better than Tokophi"): Tokophi and 99ribu are sources of proven invariants and recorded incidents, not templates. Where the research found a Tokophi weakness (callback accepted without a valid signed reference, a state machine that silently drops legal-looking transitions, ledger balances computed through joins that lose rows, gateway fee mixed into seller money, tracking-id length traps, fee bases that ignore the transaction), Bukalaris must be stricter, and each such lesson must exist as a named automated test, not only as prose. Obligation recorded here, not yet fulfilled: a lesson-to-test map (lesson, ADR/BILL id, test file and case) that the owner can read, created with the first money task (T-37 or T-49).

Why acceptable now: all live gates are unchanged (Q-17 legal review, OPEN-F8, OPEN-F9, Mengantar write test, partner secret rotation); this decision only releases local implementation against fake adapters.
Revisit when: any accepted ADR changes. (Item 9 was partly superseded the same day: ADR-0011 and ADR-0012 became Accepted under D-21.)

## D-21 — Document alignment approved, ledger shape kept, callback = verify-by-pull, ADR-0011/0012 accepted (2026-10-28, ADR-0006, ADR-0011, ADR-0012, T-37, T-49, T-74)

Decision (owner, 2026-10-28, "A-K setuju | L accept aja"), after a study of 99ribu (`/home/ongki/Projects/99ribu`, single-tenant, no RLS, Mengantar unimplemented) by four read-only surveys:
1. **A:** PR-1, PR-2, PR-4, PR-15 and PR-28 are Accepted.
2. **B, C, D, E, F, G, H, I:** stale text is aligned to existing decisions: the unified Partner Mengantar model of D-15 and D-16 replaces every active hybrid / `own_key` / System A-B / seller-account-COD-exclusion statement; T-48 is renamed "Unified Partner Mengantar shipping accounts"; the SLA baseline is the one decided in D-19; the multi-app and Astro text is marked superseded by D-2 and ADR-0008; production origins are per surface and `BETTER_AUTH_URL` is only the local one-host and development fallback; "Super Admin", "Bos" and "Tenant Admin" are replaced by "Owner console" and "Seller Admin" as active names; `mail_outbox` is documented in the data model; the context record and the `ARCH-1` review metadata are corrected.
3. **J — the ledger stays single-entry append-only (ADR-0006).** A double-entry ledger as in 99ribu is not adopted. Instead the contract gains ledger consistency invariants: balances are derived by `SUM` and never stored; a read-only `pnpm verify:ledger` command and an automated test recompute every store and prove one `sale` per order, at most one `return_reversal` per order, `available` never negative, every payout and payout reversal paired with a payout row, every released entry carrying `released_at` and `release_basis`, and no balance query joining `order`. T-37 builds the command and the test.
4. **K — AutoLaris callback = verify-by-pull.** A callback with a valid signed reference is only a trigger: it records the body digest and enqueues a verification job that calls the provider inquiry; a payment becomes `paid` only when the inquiry returns `rc` `00` and status `PAID` and the provider amount equals the attempt's `total_idr`; anything else is `unknown` or pending and never settles; a callback never moves money by itself. All existing live gates stay (settlement of live money remains operator-confirmed until the vendor status codes are observed in production). T-49 builds it.
5. **L — ADR-0011 and ADR-0012 are Accepted** as decisions, not as implementation evidence.
6. **Patterns adopted from the 99ribu study** (as acceptance criteria of the named tasks, each needing a named automated test): `unknown` outcome state for jobs and payouts with no re-dispatch before a reconciliation proves "no effect" and a `markDispatched` fence (T-74, T-37, T-49); bank-transfer evidence that cannot be reused across payouts (T-37); payout claim lease and single-use step-up proof consumed atomically in the write transaction (T-37, T-60, T-62); MFA bound to the session, last-owner protection with deterministic row locks and session revocation on role change (T-60); allowlist-based audit redaction (T-62); retention purge that is off by default, pinned to the table owner with a fixed `search_path`, with a catalog-driven check that no row referenced by a foreign key is purged (T-74); restore rehearsal that refuses to restore onto the live cluster (T-74). Not adopted: shared user table for operators and buyers, array-typed permissions, a global dedup key space, a missing `dead` status, per-process retention sweeping, hard-coded ledger account CHECKs, and the `/create_payment` endpoint (ADR-0006 keeps `/submit`).
7. **Where 99ribu has nothing,** Bukalaris must exceed it by design: row-level security with registry-driven isolation classes (T-59), asynchronous four-eyes approvals and break-glass (T-60, T-62), the 72-hour payout-destination hold (D-19), a periodic enqueuer with per-kind priority so bulk jobs cannot starve payments (T-74), per-store Partner Mengantar accounts (T-48).

Why acceptable now: this changes documents only; code is released for T-59 and T-60 by D-20.
Revisit when: any accepted ADR changes, or the first live provider test shows the verify-by-pull inquiry cannot confirm a payment within the unknown-outcome window.

## D-22 — Goal Mode defaults taken on the orchestrator's recommendation (2026-10-28, ADR-0006, T-37, T-48, T-49, T-59, T-60, T-74)

Decision (owner instruction 2026-10-28: build what needs no further owner decision, complete it on the orchestrator's recommendation, defer the rest into the task queue). These are defaults for LOCAL implementation against fake adapters. They are not owner decisions of substance and the owner may reverse any of them; reversing one is a small change because each is a named setting or a single code path.
1. **OPEN-F3:** a COD booking is allowed when the available balance cannot cover the shipping debit; the debit is inserted `pending` and settles with the delivered sale (ADR-0006 recommended default).
2. **OPEN-F6:** the carried courier debit of a prepaid parcel returned or cancelled in transit is netted against the next released sale of the same store, never taking `available` below zero; a four-eyes `adjustment` handles the unrecoverable remainder.
3. **No invented numbers:** where no owner-decided figure exists (retention periods, minimum payout, COD fee minimum, claim lease lengths beyond the 30-minute lease of the study, dunning timings) the value is a named platform setting with a conservative default and an Owner-console audit trail, never a literal in business code.
4. **Expand before contract:** database role and grant changes ship as the expand step only (D-9, ADR-0005 amendment). The contract step that revokes the old table-wide grants waits for the new web version to be deployed and for explicit owner approval.
5. **Live gates unchanged:** Q-17, OPEN-F7, OPEN-F8, OPEN-F9, the Mengantar write test, the Partner Secret rotation, AutoLaris sandbox evidence and ad-platform test events are not touched; every provider is a fake adapter and every live flag defaults to off.
6. **Retention setters (T-74, T-62):** `ops.jobs.manage` sets the period of a class through the audited owner-side `retention_set_period()`. The `audit_log` and `access_event` classes have NO setter until operator identity is restricted (T-59b) and the change needs four-eyes.
7. **Subscription (T-50):** stores that exist when the migration runs start a fresh 3-day trial; `finance.payout` is refused while the subscription is unpaid (BILL-7 read-only), and netting the debt against a payout is not built (recommended: allow payout requests, the debt is a separate receivable).
8. **Buyer identity (T-57):** an e-mail match accepts a first phone only when it is `bound` (`EMAIL_MATCH_REQUIRES_BOUND` = true); `buyer.resolve` runs at bulk priority.
9. **Account governance (T-63):** no invented break-glass duration maximum (one hour since D-129); the audit and access-event retention periods stay unset.

Why acceptable now: all of it is local, uncommitted unless the owner asks, and behind existing gates.
Revisit when: the owner reviews the Goal Mode report, or any item above blocks a live gate.

## D-23 — Hosting direction: Vultr + Coolify + Cloudflare, no Supabase; deploy after local polish (2026-10-28)

Decision (owner): production will run on a Vultr VPS (Singapore) with Coolify v4 (deploys, Coolify-managed PostgreSQL 17) behind Cloudflare (DNS, proxy, WAF,
TLS). Supabase is not used. Edge pattern chosen: Cloudflare proxied with an Origin CA certificate, SSL Full (strict), `CF-Connecting-IP` trusted only behind a
Cloudflare-only origin firewall. The owner chose NOT to start the migration now: the local build is polished first, and the domain `bukalaris.com` is not bought yet.
Nothing is provisioned. The plan, the pre-deploy hardening list and the variable inventory are in `docs/DEPLOY-COOLIFY.md`; every live step still needs explicit approval.
Why acceptable now: documentation only. Revisit when: the domain is bought and the owner asks to provision staging, or Cloudflare plan limits (two-label wildcard for T-55) change the host shape.

## D-24 — Review disposition and development backlog (2026-11-04)

Owner direction: apply the review recommendations, turn missing work into development tasks, and improve the system map. This pass aligns documentation and records work; it does not implement application behavior or approve a release. Existing accepted requirements own technical corrections; disputed product, financial, legal and infrastructure choices remain gated. The D1 to D10 labels below are local research candidate labels, not decision IDs.

| Research candidate / review item | Disposition and recommendation | Execution owner |
|---|---|---|
| D1 origin exposure | Keep D-23 for the currently chosen Cloudflare-proxied hosts. Before custom domains, prove the certificate/ACME and trusted-IP boundary for each host class; scope exceptions rather than opening the origin globally. No firewall change in this pass. | T-15, T-79; platform owner approval before provisioning |
| D2 reservation expiry and gateway fee truth | Recommend expiry aligned to the actual payment instruction and one transactional stock release; choose expiry/backorder policy first. Preserve immutable, exact fee/total snapshots; do not infer provider fees. | T-88, Q-10; T-49 live fixture gates |
| D3 stock and store grants | Accept as technical correction scope under PR-2 and PR-1: prevent stale-form stock overwrite and narrow app-role store writes. Reuse `adjustStock` where suitable; preserve audited tenant settings. DB-level grant exposure is not a proven browser exploit. | T-80, T-81; independent security/concurrency review required during implementation |
| D4 release gate | A current green local `pnpm verify` is necessary while CI evidence is absent, not a substitute for deployment approval or target-runtime proof. Record a reproducible artifact/revision and no claim that CI ran. | T-18, T-85, T-79 |
| D5 collected-money KPI | Recommend a separately labelled collected metric, not silently changing historical goods/order KPIs. Decide recognition, refunds and time basis first. | T-89; product + finance |
| D6 rate-limit availability | Reject blanket fail-open as an adopted default. Decide behavior per bucket and dependency failure; signature/auth, exact amount, stock and replay controls never fail open. Shared auth storage is independently actionable. | T-90 policy; T-83 storage; security owner |
| D7 legal/consent | Claims in research require current official sources and qualified legal review; do not copy statutory assertions into customer promises. Existing Q-17 and privacy gates remain. | T-87 legal disposition; Q-11/Q-14/Q-17 and T-33/T-45/T-64 as applicable |
| D8 parcel dimensions | Evaluate real Mengantar requirements and parcel packing/units first; no mandatory dimensions or speculative helper is accepted by this record. | T-92; integration + product |
| D9 unreviewed stores | Verify reachability first; no speculative review queue while self-service signup is disabled. Activation/suspension rules must be server-derived if onboarding is introduced. | T-93; product + security |
| D10 HSTS | Plan a reversible short-max-age rollout before a long-lived policy; exact hosts, duration and `includeSubDomains` need platform approval and TLS inventory. D-23 itself is not replaced. | T-94; platform owner |
| Payment anomaly queue | Investigate and specify a bounded operator queue over recorded anomalies; no direct payment-state override or duplicate settlement/refund path. Product scope and capabilities need approval first. | T-91; finance + product |
| Authentication and runtime verification | Existing D-20 CSRF gate, shared auth limiter, worker/cleanup container proof and a fresh baseline need explicit tracked work. | T-82 to T-85; T-76 to T-79 remain |
| Documentation and research | Align current status without rewriting append-only evidence. Reconcile remaining ADR/spec/OpenAPI drift and classify every remaining lesson as covered, task-owned, gated, duplicate or not applicable. A search no-hit is not proof of a defect. | T-86, T-87; system-map maintenance T-12 |

Technical corrections are planned, not completed. T-59 contract still requires all consumers upgraded and explicit owner approval; T-59b/T-59c remain T-59 follow-ups. Public-page independent design review remains T-28. No new business rates, retention periods, provider behavior, ADR-0001..0003 acceptance, credential access, commit/push, deployment or production DB changes are authorised here.

Revisit when: a task's focused verification disproves a research claim, the owner resolves a gated policy, or real provider evidence changes the contract. Track execution in TASKS.md and BUILD-LOG.md, not in the research reports.

## D-25 — Misdirected internal renders are refused, not re-targeted (2026-11-05, T-82, T-70, DOM-5, DOM-6)

Context: after a successful hydrated Server Action that redirects, Next (16.3.8) renders the target through an internal fetch to its listener origin. On a multi-host deployment that request reaches the app with the listener `Host` (locally `localhost`, surface `local`) while the browser's real host survives only in `x-forwarded-host`. Auth and CSRF are selected from `Host` (DOM-6), so the render used the wrong surface: no session, login rendered, wrong CSRF binding (proof: T-82 track, runs ba615e88b and b68c9673e).

Baseline 283f322 (pre-T-82) reproduces the same symptom (probe b7d3ffedc), so this is an inherited T-70 defect surfaced by T-82.

Re-verified on Next 16.4.5 (T-96, source review 3ef33d6b): `x-forwarded-host ??= host` (base-server.js:601), `initURL` from `fetchHostname:port` (next-server.js:1304), `createRedirectRenderResult` internal fetch with only `text/x-component` streamed and anything else returning EMPTY (action-handler.js:266-338), and the client hard navigation without Flight data (server-action-reducer.js:268-274) are unchanged; runtime proof in the T-96 verification.

Decision (owner-approved): `proxy.ts` answers `421` (no-store, empty) when the first `x-forwarded-host` value resolves to a different surface than `Host`. Next then returns the redirect without Flight data and the browser performs a hard navigation with its real `Host`. `x-forwarded-host` is used only to refuse; it never selects a surface or grants authority, so a forged value can only deny the forger's own request.

Rejected: a server-signed internal surface header (adds an authority-bearing channel and a key); `__NEXT_PRIVATE_ORIGIN` (private, single origin); `trustHostHeader` (inactive while a hostname is configured); framework patch or upgrade; trusting `x-forwarded-host` to choose identity.

Cost: one extra browser round trip after a successful redirecting action on non-local surfaces; one-host path mode is unaffected. Next's cross-bundle action forwarding (`createForwardedActionResponse`) makes the same kind of internal fetch and is refused too; before this rule it already arrived on the wrong surface without a session, so this is not a regression, and no current action is known to take that path. Independent review 089b6b7e: ACCEPT WITH NOTES (no P0/P1). Revisit when: a custom-domain resolver is wired into `proxy.ts` (pass the same resolver to both sides of this comparison, otherwise two `unknown` surfaces match and the symptom returns on custom domains); the reverse proxy in front (Coolify/Traefik, Cloudflare) is configured, to confirm it forwards the original `Host` and does not set a differing `X-Forwarded-Host`; or when Next changes how it renders action redirects.

## D-26 — Authentication rate limits on the shared Postgres counter (2026-11-05, T-83, RL-LOGIN, D-23)

Context: Better Auth 1.7.7 kept its sign-in/reset/two-factor counters in per-process memory, so each web replica and each restart had its own budget, and it trusted a single client-supplied `x-forwarded-for` value for the client key.

Decision: Better Auth's atomic `rateLimit.customStorage.consume` is implemented on the existing `rate_limit` fixed-window counter (`packages/db/src/platform/rate-limit.ts`, `hit`). Better Auth's own numeric rules are unchanged. Keys are `auth:<surface>:<sha256(<ip>|<path>)>`: no plain IP is stored (the digest is pseudonymous, not anonymous: an unsalted hash of the small IPv4 space is reversible, comparable to the raw IPs checkout keys already hold) and budgets stay separate per surface. The client IP comes from the one header `CLIENT_IP_HEADER` trusts (D-23), the same as the checkout counters; in the default `x-forwarded-for` mode this changes nothing (Better Auth already read only that header); in `cf-connecting-ip` mode auth and `session.ip_address` (`internal-adapter.mjs`) now follow the trusted header. Better Auth accepts only a single-value `x-forwarded-for` (no trusted-proxy list is configured); a multi-value header yields no IP and the limiter uses its shared `no-trusted-ip` bucket per path, now one bucket across replicas. Production therefore sets `CLIENT_IP_HEADER=cf-connecting-ip` (DEPLOY-COOLIFY). A counter-store failure refuses with a 429 and a one-window retry (never a bypass) and logs `auth_rate_limit_store_failed` without the key. Old rows are swept by the existing cleanup (`rate_limit` older than one day).

Accepted ceilings: a fixed window allows up to twice the limit across a window boundary, where Better Auth's in-memory store used a rolling window; the bound per window is unchanged. The limiter runs before routing and its key includes the path, so an anonymous client can create one counter row per unique `/api/auth/<path>` (swept after a day; the memory store was capped at 100k entries); bounding unknown paths is T-90. A hung database makes auth requests wait for the pool/driver timeout rather than refuse immediately. Independent review d6365bea: ACCEPT WITH NOTES (no P0/P1). Rejected: `storage: "database"` (needs a new Better Auth table and migration for the same effect), Redis or another secondary store (new service), per-process memory (does not meet RL-LOGIN).

Revisit when: T-90 sets per-bucket failure behaviour; identity-candidate or account dimensions of RL-LOGIN are activated; the hosting topology changes the trusted client-IP header.

Amended by D-62 (2026-12-16, T-132): the key is now `auth:<surface>:<key id>.<hmac>`, a keyed fingerprint under `KEYRING_BUYER_FINGERPRINT` (purpose `rate.auth_client`). An unkeyed SHA-256 of an IPv4 address and a known path can be reversed by enumerating the addresses.

Amended by D-81 (2026-12-23, T-90): a counter failure is now logged as `rate_limit_store_failed` with the surface in its bucket (`auth_rate_limit_store_failed` no longer exists), the 429 also sends `Retry-After`, and paths that are not auth endpoints share one budget per client.

## D-27 — Sellers connect their own Mengantar and AutoLaris accounts; Bukalaris holds no seller money (2026-11-14, ADR-0013)

Supersedes: D-15 and D-14 for stores on seller-owned accounts; the "platform-managed providers" decision of ADR-0006 and the Partner-provisioning decisions of ADR-0007.

Decision (owner, 2026-11-14): every store connects its own Mengantar API key and its own AutoLaris H2H key ([ADR-0013](adr/ADR-0013-seller-owned-shipping-and-payment-accounts.md)). Buyer payments and COD cash go straight to the seller. Bukalaris earns the subscription only (PR-18): no shipping margin, no cashback split, no fee on buyer payments. Keys are sealed per store, changed only by the store owner with step-up, never echoed, and each account has a fixed `sandbox`/`production` environment instead of a free-form URL. Courier, COD, province and payment-channel filters are seller settings enforced on the server at order submit. Behaviour is taken from the running AdsBookCMS system as a reference, with its plain-text keys, free-form provider URL and unenforced COD switch deliberately not copied.

Why acceptable now: it removes the custody review (Q-17), the Partner settlement and return-term gates (OPEN-F7, OPEN-F8, OPEN-F9) and the platform payment contract (Q-1) from the path to a first real order.

Accepted cost: the delivered seller ledger and payouts (T-37) and Partner accounts (T-48) are unused for these stores and stay in the code, unused (D-31: removal reviewed after the pilot); sellers must hold two provider accounts.

The gate keeps blocking every call made with platform Mengantar credentials. The Partner path stays closed until a credential of its own exists (ADR-0018).

Revisit when: the pilot shows whether sellers can open provider accounts without support; or a seller needs a platform-held account (D-31 keeps one mode for the first release).

## D-28 — Platform on `bukalaris.com`, storefronts on `<slug>.bukalaris.id`, custom domains point at `cname.bukalaris.id` (2026-11-14, ADR-0014)

Supersedes: the `<store-slug>.bukalaris.com` rows of ADR-0008 and of the 08-DOMAIN-ROUTING platform domain map.

Decision (owner, 2026-11-14): platform surfaces stay on `bukalaris.com`; every native storefront is `<store-slug>.bukalaris.id`; a seller's custom domain is a CNAME to `cname.bukalaris.id` ([ADR-0014](adr/ADR-0014-two-registrable-domains-and-custom-domain-target.md)). Cart, checkout and confirmation run on the store host; `checkout.bukalaris.com` remains for the hosted hand-off of independent storefronts (PR-16). The single root setting becomes a platform root and a store root.

Why acceptable now: nothing is deployed and the root domain is configuration, so no stored data changes.

Answered by D-31: `bukalaris.com` and `bukalaris.id` are registered (owner statement, 2026-11-14; DNS records wait for the deployment work); custom domains are subdomains only until T-15 verifies apex support; the host of a later cross-store affiliate storefront is decided with T-54/T-55.

## D-29 — Store affiliate programme run by the seller: one platform affiliate account, membership per store, commission paid by the seller (2026-11-14, ADR-0015)

Supersedes: the platform wallet, platform payouts and commission deduction of ADR-0009 and BILL-8; the premise of D-16 that every order settles through Bukalaris. D-16's delivered-only rule and 3-day hold stand.

Decision (owner, 2026-11-14): an affiliate registers once on the platform and applies to individual stores; each seller approves memberships of their own store and sets the commission rate ([ADR-0015](adr/ADR-0015-seller-run-store-affiliate-programme.md)). The system attributes orders and computes commission; a commission is the seller's obligation, becomes payable after delivery plus the hold, and is paid by the seller outside Bukalaris and recorded with proof. Seller and affiliate read the same statement. A payable commission older than 14 days (default) is in arrears, and the Owner console can freeze that store's programme. Affiliates are told on the application screen that the seller, not Bukalaris, pays.

Why acceptable now: with D-27 Bukalaris holds no money to deduct a commission from, and the identity and attribution delivered in T-52 are reused.

Accepted cost: an affiliate's payment depends on the seller. T-53 is superseded in its current form; the cross-store affiliate storefront (T-55) is deferred.

Revisit when: a platform-held payment account returns (D-31 excludes it from the first release), or arrears data shows the freeze is not enough.

## D-30 — Digital products beside physical ones: prepaid only, no shipment, access granted on payment (2026-11-14, ADR-0016)

Decision (owner, 2026-11-14): a product is `physical` or `digital`; a store may sell both and a cart may mix them ([ADR-0016](adr/ADR-0016-digital-products.md)). Shipping is computed from physical lines only; an order with no physical line has no address, courier or shipping fee. Any digital line makes the order prepaid (no COD) and requires the buyer's e-mail. Payment runs on the store's own AutoLaris account in its payment-only profile, confirmed per account. Access is granted in the transaction that settles the order, delivered through the signed order-status page as access links to content the seller hosts elsewhere (for example Google Drive) plus an optional access note. Bukalaris stores, proxies and scans no file (owner refinement, same day). A digital-only order completes when paid. A per-store member area with embedded video and webinars is a later stage: access items are typed and grants are bound to store and buyer identity so it can be added without migration; nothing of it is built.

Why acceptable now: it reuses the catalog, cart, checkout and payment state machine; the new parts are the product kind, access links and grants; no storage provider is needed.

Accepted cost: every weight, address and courier assumption needs a physical-lines-only path; Bukalaris cannot count downloads or close a link the buyer already copied; protection of the content depends on the seller's sharing settings.

Revisit when: the member area is scheduled (direction in D-31), or sellers ask for platform-hosted files, licence-key pools or subscriptions.

## D-31 — Owner accepted the recommended defaults for the open items of ADR-0013 to ADR-0016 (2026-11-14)

Decision (owner, 2026-11-14): every recommendation in [reviews/2026-11-14-open-decisions-recommendations.md](reviews/2026-11-14-open-decisions-recommendations.md) is accepted. The decisions are recorded in the "Owner decisions on the former open items" table of each ADR:

1. **Payments (ADR-0013):** `seller_owned` is the only mode in the first release; bank transfer to the seller's own account is a payment method (`bank_transfer`, seller confirms by hand, ADR-0013 section 10, T-113); no waiting period after a key change; the COD-blocked province list is a suggestion the seller confirms; no per-courier province exclusion; no per-order platform charge.
2. **Domains (ADR-0014):** custom domains are subdomains only until T-15 verifies apex support; `bukalaris.id` is registered by the owner now, without DNS records; the cross-store affiliate storefront host stays deferred.
3. **Affiliate (ADR-0015):** rate bounds 100 to 5000 bps; attribution window 7 days; no platform fee on commission; affiliate bank details stored and shown only to the paying store's finance role; auto-approval off by default.
4. **Digital products (ADR-0016):** 10 access links per product, 2,000 characters each; no default grant expiry; digital products excluded from catalog feeds; no licence-key pools; the later member area goes on the existing buyer portal with a per-store view, with a fixed embed allow-list.

Why acceptable now: each default is the smallest option that lets T-104 to T-113 start, and each bound is an Owner-console setting, so changing it later is configuration, not a rewrite.

Accepted cost: the unused platform-managed money code stays in the repository until the post-pilot review; a seller with an apex-only domain cannot connect it yet; bank transfer depends on the seller checking their own bank statement.

Owner answers on the five actions (2026-11-14, later the same day):

1. **Mengantar Partner credential:** not used, because ADR-0013 superseded the Partner model; the entry gate in the code refuses the path. Superseded on 2027-01-01 by D-134: a new credential of its own comes before any use.
2. **GitHub repository visibility:** stays public for now; asked again before any production secret, customer data or deployment configuration is added.
3. **Domains:** `bukalaris.com` and `bukalaris.id` are registered (owner statement; not checked by an agent). No DNS record is created until the deployment work.
4. **AutoLaris payment-only profile:** requested by hand from AutoLaris for each seller; the seller receives the API key from AutoLaris and enters it in Seller Admin (ADR-0013 decision 13). Bukalaris automates no part of that request.
5. **Evidence screenshots:** the 240 rewritten baseline PNGs under `docs/evidence/` were restored from Git on 2026-11-14; untracked `docs/evidence/ux/` was not touched.

Revisit when: pilot data questions a default, or the member area is scheduled.

## D-32 — Clarifications to ADR-0013 to ADR-0016 found by the document alignment (2026-11-15, accepted by the owner)

Decision (owner, 2026-11-15): accepted. The alignment of the specification pack (T-101) surfaced questions the four ADRs did not answer. Each ADR has a "Clarifications" table (C-P1 to C-P10, C-D1, C-A1 to C-A8, C-G1 to C-G4) with the smallest answer consistent with D-27 to D-31; the owner accepted every row, changed C-A2, and added items 5 to 10 below during the same day. Decided, not implemented.

The rows that change something already written:

1. **C-D1 / C-A1:** store affiliate links point at the store host and the click cookie is set there. Without this, attribution by click cannot work once checkout runs on `<slug>.bukalaris.id` (D-28), because a host-only cookie on `bukalaris.com` is not sent to the store host.
2. **C-A2 — decided by the owner on 2026-11-15:** a recorded affiliate payment carries bank transaction data typed by the seller (bank, account name, transaction reference, date and time), not a file. A transaction proof is uploaded only later, in a complaint or ticket about a disputed payment; that flow is a future feature and is not designed.
3. **C-A5:** no affiliate earnings statement and no affiliate tax identity in the first release; the affiliate part of PR-31 is deferred.
4. **C-G1:** per-product takedown and a `suspended` grant state move to Phase 2 moderation; the first release uses report intake and store suspension.

5. **C-P1 and C-P7 — decided by the owner on 2026-11-15:** shipping money is a matter between the seller and their aggregator. Bukalaris keeps no shipping ledger and reconciles nothing: courier charges, balance, COD remittance, COD fees and their tax, return costs and cashback are settled outside Bukalaris. A COD order's paid status is information for the seller.
6. **Financial role — stated by the owner on 2026-11-15:** Bukalaris is a written record (a backup for the seller) of purchases and transactions made on the platform: orders and totals, payment status with evidence, manual confirmations, recorded refunds, affiliate obligations and payment records. It holds and moves no order money and reconciles no external account (ADR-0013, end of section 8).
7. **Mengantar mandatory, locked and in sync — decided by the owner on 2026-11-15 (ADR-0013 section 11, T-115):** Mengantar is the only shipping aggregator and no other can be connected; AutoLaris is never used for shipping. Each store uses a new Mengantar account dedicated to that store, so both systems describe the same parcels. Parcel state follows Mengantar from creation through pickup, delivery and return; a verified webhook triggers a tracking read and the read is the only writer (C-P3). Mengantar's balance and invoices are mirrored read-only; per-parcel money figures only if the official documentation exposes them (UNVERIFIED).
8. **Digital product scope — restated by the owner on 2026-11-15:** digital products are built in the first release with download through the seller's link (Google Drive or similar). No digital-product dashboard exists yet for the buyer or the seller; a buyer member dashboard and a seller dashboard for managing digital-product membership come later (ADR-0016 section 7).

9. **Bank-transfer proof — decided by the owner on 2026-11-15:** the buyer uploads a proof of transfer on the signed order-status page; it is stored privately and deleted after a retention period; the seller still confirms the payment by hand and the upload alone changes nothing (ADR-0013 section 10, T-113). This is the only buyer upload on the platform; affiliate payments stay with typed bank data (item 2).
10. **Member-area structure — decided by the owner on 2026-11-15:** the module and route folders for the later buyer member dashboard and seller membership management are prepared by T-112, empty and not reachable from any host (ADR-0016 item 27).

Accepted cost: private file storage returns for one narrow use (proof images), so a production store is needed before launch; click attribution needs the click route on the store host (T-103).

These four points were answered by the owner on 2026-11-15: see D-33.

## D-33 — AutoLaris needs no IP allow-list; remaining open points of D-32 closed (2026-11-15, owner)

The owner answered the four points D-32 left open. Decided, not implemented; documents only.

1. **AutoLaris has no IP allow-list (owner statement, 2026-11-15).** AutoLaris is used as a payment gateway only (QRIS/VA on the seller's own account), and AutoLaris does not restrict calls by source IP for that use. No egress-IP registration with AutoLaris is a launch step, a restore step or a deployment gate. The statement comes from the owner and was not checked by an agent against the provider's documentation; T-106 records it in the provider-fact table and proves it with the first sandbox call. The allow-list sentence in ADR-0006 section "AutoLaris" belongs to the superseded platform-managed H2H model. Consequence: the callback route cannot rely on a source-IP check either; it rests on the signature and on the status check (D-21), as already decided.
2. **Proof-of-transfer retention: 90 days after the order closes** (completed, cancelled or expired). The cleanup job deletes the files; the manual confirmation record stays. The value is an Owner-configurable platform setting (accepted recommendation).
3. **Privacy role for buyer data in a seller's provider account (working position, accepted recommendation).** The seller is the party responsible for its store's buyer data, including the copy held in the seller's own Mengantar and AutoLaris accounts; the relationship with each provider (terms, retention, deletion) is the seller's. Bukalaris sends buyer data to a provider only on the seller's instruction and with the seller's key, and answers for the copy it stores on the platform. A redaction in Bukalaris does not reach the provider's copy; the seller privacy screen and the seller terms say so. This is a product position, not a legal conclusion: a privacy adviser confirms it before real buyer data is processed (Q-11 stays open for that).
4. **Rate limits for the new actions (starting values, accepted recommendation).** Listed in `16-OBSERVABILITY-RATE-LIMITING.md` "Rate-limit register additions (D-33)". They are Owner-configurable settings, measured again after the pilot.
5. **Sandbox origins** stay as decided in D-31 (OPEN-P7): read from each provider's official documentation in T-105 and T-106.

## D-34 — Seller-account readiness columns stay written by the application role (2026-11-16, T-105, deliberate ceiling)

Context: T-104 left the readiness columns of a store's own Mengantar account (`last_result`, `last_checked_at`, `pickup_registered_at`, now `pickup_address_id`) writable by the application role without a step-up. The provider call that proves them (connection check, pickup registration) runs in the seller's request.

Decision: the writes stay app-side. `provider_account_guard` (migration 0019) narrows them: a check time and a registration carry the statement's own time, a passed check carries its check time, a registration needs a connected key whose last check passed and a provider pickup id, and a key or environment change clears the registration for every role. This narrows the gap; it does not close it: code running as `bukalaris_app` can still record `last_result = 'ready'` with `now()` for its own store without having called the provider.

Accepted cost: a compromised application process can make its own store look ready; the next real provider call (quote, registration, booking) on that key still fails, so no order can be booked on an unchecked key, and nothing crosses stores (FORCE RLS, the envelope function).

Upgrade path: move the connection check and the pickup registration to worker jobs on the platform role (asynchronous "check now"), and revoke the application role's UPDATE on the readiness columns.

Revisit when: a second tenant-facing writer of these columns appears, or the review of the hosting threat model asks for it.

## Ceiling T-106-1 — Stores without their own AutoLaris account keep the platform account for QRIS/VA (2026-11-16, T-106; engineering ceiling, not an owner decision)

Recorded by T-106 (independent review finding). D-27 and ADR-0013 (D-31: `seller_owned` is the only mode) say every store pays through its own AutoLaris account. T-106 routes a store through its own key as soon as it has a `store_payment_account` row (attempts, status checks and settlement on that key only; a store with a row that is not ready offers no QRIS/VA and never falls back). A store WITHOUT a row still offers QRIS/VA on the platform account of T-49 (one attempt per order, observe-only poll, ledger booking), because removing that path changes store opening and readiness, which T-93 and T-107 own.

Why acceptable now: local build on fake adapters, no live AutoLaris transport exists, and the platform path is the T-49 behaviour the tests already prove. Contradicts D-27 until T-107 (money boundary) or T-93 (readiness at store opening) removes the platform path for buyer orders. Subscription invoices (T-50) keep the platform account by design (ADR-0013 decision 3).
Revisit when: T-93 or T-107 starts, or before any live payment.

Narrowed by T-107 (2026-11-16): the money boundary defines a store as `seller_owned` as soon as it holds a seller-owned account of either provider (`store_money_mode`, migration 0022). For such a store the platform-account fallback is closed: the checkout method list offers no QRIS/VA without the store's own AutoLaris account, the submit refuses it (`payment_channel`), and the database refuses a platform-account payment attempt for its orders (`money_boundary_guard`). The fallback remains only for a store with no seller-owned account at all, which is the platform-managed model D-31 keeps in the code unused (T-37/T-49 tests run on it). Removing that last path is a store-opening rule (a store opens only with a ready payment method of its own), owned by T-93.
Revisit when: T-93 starts, or the post-pilot review of the platform-managed code (D-31).

## Ceiling T-107-1 — The money boundary is a store rule, with three accepted ceilings (2026-11-16, T-107; engineering ceiling, not an owner decision)

Rule (ADR-0013 section 8, D-27): a store holding a seller-owned Mengantar or AutoLaris account is `seller_owned`; each order freezes the mode in `order_financials.money_mode`. The services refuse payout, payout destination, release, reconciliation, manual completion, ledger adjustment and platform refund for it by rule, and `money_boundary_guard` refuses the same rows in the database for every role. Ceilings accepted with it:

1. **Legacy platform-held money of a converted store.** A store that held platform-held ledger entries before it connected an own account keeps them; payout and release are refused store-wide, so such a balance would stay frozen. Acceptable because nothing is deployed and no real seller money exists (D-31 single mode); the migration backfill moves only snapshots whose money provably went to the seller (own-account attempt or own-account COD) and never touched the platform books. Upgrade path: an Owner-console settlement of the residual balance before the account switch, if a platform-held mode ever returns.
2. **COD fee starting value.** The provider COD fee is a row `COD` of the versioned `payment_fee_rate` schedule (decision 19): 3% of the order total before the fee, no minimum, no VAT modelled (C-P7: Bukalaris books no VAT of its own). The value comes from the reference system and is UNVERIFIED with Mengantar; the fee the buyer pays is computed from it, frozen per order, and the courier collects the total plus that fee when the buyer bears it. Revisit when the Mengantar COD fee and its floor are read from the official documentation (T-115) or the first sandbox booking.
3. **Platform affiliate programme off for seller-owned orders.** A seller-owned order records no T-52 attribution and no commission deduction (the snapshot check refuses an affiliate on it); the store-run programme with membership and the commission frozen on the attribution is T-108.

Revisit when: T-108 or T-115 starts, or a platform-held payment mode returns.

## D-35 — Mengantar account sync: bounded reads, one webhook address per store (2026-11-16, T-115, deliberate ceilings)

Context: ADR-0013 section 11 asks for a dedicated account (decision 41), webhooks as triggers with the tracking read as the single writer (decision 43) and Mengantar's money figures mirrored read-only (decision 45). Every read runs on the store's own key and costs the seller's provider budget.

Decision:

1. The dedicated-account check reads ONE page of the account's order list (the newest 100, archive included) when a new key or environment is connected and again when the seller confirms the account. Any order Bukalaris did not create for this store refuses the account.
2. The account scan reads at most three pages of 100 (newest first, stopping where the last scan already looked), every store at most every six hours plus a seller's own request at most every ten minutes; an order younger than ten minutes waits for the next scan. Foreign parcels are recorded, never imported.
3. The scheduled tracking read takes 100 non-final parcels per minute (a parcel at most every 30 minutes), the stalest parcel of each store first.
4. The Mengantar webhook address of a store is the platform route with an opaque per-store id in the query (`/api/shipping/mengantar/webhook?h=<id>`): the host dispatch (DOM-5) passes that exact path only.

Accepted cost: an account rotated to a new key with more than 100 of its own parcels has its older orders checked by the scan, not at connection; a busy account may need several scans before an old foreign parcel is found; parcel state lags by up to about 30 minutes when no webhook arrives; whether Mengantar's settings keep a query string in the webhook URL is UNVERIFIED (read in the opt-in sandbox run).

Upgrade path: page through the whole order list with the cursor in a worker job when the owner wants a full audit; switch the address to a path segment (one prefix rule in `platform/host.ts`) if Mengantar drops query strings; tune the numbers from pilot load (doc 16 RL-ACCOUNT-SCAN, RL-PARCEL-SWEEP).

Revisit when: the opt-in sandbox run shows how a delivery and the order list behave, or the pilot shows provider rate limits.


## D-36 — Bank transfer: a listed bank account is a seller-owned money account; proofs, expiry and retention (2026-11-23, T-113, engineering decisions)

Context: ADR-0013 section 10 (decisions 35 to 39) adds bank transfer to the seller's own bank account. The T-107 money rule names only provider accounts.

Decision:

1. A listed bank account (`store_bank_account`) makes the store `seller_owned` (`store_money_mode` and `storeMoneyMode` count every row; a removal is a stamp, never a DELETE, so the mode never goes back) and obeys the clean cut-over of T-107 (`money_cutover_guard` on its first row). Money paid by bank transfer is the seller's; a platform-held store could otherwise freeze an order as `platform_held` whose money never reached the platform.
2. The order freezes the destination accounts and the end of the payment window (`order_bank_transfer`); a later change of the list never alters an order.
3. The expiry sweep (`bank_transfer.expire`, every minute) cancels an unpaid bank-transfer order past its window and returns the stock, except while a proof waits for the seller's decision: the buyer acted within the window and only the seller can judge the transfer.
4. Proof files live in a private directory (`PRIVATE_MEDIA_DIR`), apart from the public media store, under keys of store id and random UUID; downloads are attachments with a sandboxing CSP. Up to three images of at most 3 MB each (three of them stay under the 11 MB Server Action body limit). The retention period is the retention setting of class `payment_proof`, seeded to 90 days (D-33); "closed" is read from `order.updated_at` of a completed, cancelled or returned order.

Accepted cost: an order whose proof is never decided stays awaiting payment until the seller acts; a file written in an upload transaction that then fails to commit stays on disk without a row (no reader can reach it; the private directory is not listed anywhere); "closed" by `updated_at` can move later if a closed order is touched again.

Upgrade path: an object store with the same keys (T-79); an orphan-file sweep comparing the directory with `payment_proof` rows; a closing timestamp on the order if retention needs to be exact to the day.

Revisit when: the hosting work picks the production file store, or the pilot shows undecided proofs piling up.


## D-37 — New stores ship only on their own Mengantar account; existing stores keep the platform model (2026-11-23, T-117, owner decision)

Context: ADR-0013 decision 14 gates physical-product activation on shipping readiness, but only while the store's money mode is `seller_owned`. The store-insert trigger gives every store an active `platform_master` shipping row, so the data cannot tell a store that existed before this task from a store created after it — and a brand-new store could otherwise activate physical products on the platform account the rule was meant to retire.

Decision:

1. `store.legacy_platform_shipping boolean NOT NULL DEFAULT false` (migration `0027_t117_setup_gate`) marks the stores that existed when the migration ran: the backfill sets it `true` for every pre-existing row; every store created after it is `false` — fail closed.
2. The activation gate (`assertCanActivate`, `seller/commerce/catalog.ts`) requires a ready own Mengantar account when `money_mode = 'seller_owned'` OR the store is not legacy. The digital rule is unchanged (a ready prepaid method plus delivery content).
3. The flag is set by the migration and by the platform role only: it is deliberately absent from the app role's `appColumns` of `store` in the isolation registry, so a seller can never flip it; no exported production service writes it. Fixtures (test helpers, dev and demo seeds) set it through the platform executor to model the pre-0027 stores.

Consequence: a store created after 0027 cannot sell a physical product until it opens its own Mengantar account — the intended first-release model; legacy stores keep the platform model until T-118 decides their removal.

4. Review follow-up (2026-11-25): one predicate, `physicalActivationAllowed` (`ledger/boundary.ts`), is called by both the activation gate and the setup checklist, so the checklist cannot promise what the gate refuses. A legacy store moves to the seller-owned model for good as soon as it saves its own provider key or lists a bank account (`storeMoneyMode`, T-107/T-113; removed rows still count); from then on physical activation needs its own ready Mengantar account. The setup checklist therefore warns a legacy, still platform-held store before that move instead of hiding the steps (working default taken without an owner answer; nothing is deployed, so only local and demo stores are legacy today).

Revisit when: T-118 decides the removal of the platform model, or a production database holds stores created before 0027.

## D-38 — Affiliate membership and the seller's commission obligation: the points ADR-0015 left open (2026-11-25, T-108; items A to D owner-delegated, the rest engineering decisions)

Context: T-108 builds ADR-0015 decisions 1 to 4 on the T-52 tables (C-A6). The ADR settles who pays and the obligation states; it does not say what happens to stores on the platform-held money model, what "delivered" means for a digital-only order, where the order hook lives, what a sandbox order is, how the two sides read a membership, which products earn the default rate, or how an affiliate account comes to exist. The independent review of 2026-11-25 (CHANGES REQUIRED) raised the open ones; the owner delegated them ("use your recommendation"). Items A to D below are owner-delegated decisions of 2026-11-25 and final.

Owner-delegated (2026-11-25):

- **A. No void after delivery (review M-1).** ADR-0015 decision 4 read literally: `void` only when the order is cancelled or returned BEFORE delivery, set by the order status writer. `affiliate_commission_guard` refuses `pending → void` once delivery is stamped; the T-112 trigger that voided a commission when the last access grant of a digital-only order was revoked inside the hold is dropped (`digital_grant_affiliate_sync`, migration `0028`). A grant revocation, any recorded refund (partial or full) and a privacy redaction never void a commission; the hold still runs to `payable`. A mistake after delivery is a manual correction against the affiliate's next payment (T-109).
- **B. The store default applies to every product (ADR-0015 decision 2 read literally, the store-wide commission of marketplace affiliate programmes).** While the store's programme is open with a default rate, every published product of the active store earns the default; an `affiliate_offer` row is now the per-product override (its `rate_bps`) or an exclusion (`paused` / `withdrawn` earn 0). `affiliate_line_rate` is redefined in `0028` (0016 untouched) and mirrored by `effectiveOfferRate` (offer may be absent), with a parity test over one corpus. The `affiliate_catalog` discovery projection keeps listing offer rows only: cross-store discovery is deferred (ADR-0015 non-goals), so its semantics are left alone until it is scheduled. Consequence for a store already open under the T-52 opt-in rule: from migration `0028` every published product of that store earns the default, not only the opted-in ones (nothing is deployed, so only local and demo stores are affected; T-110's seller copy states the rule). A new override offer locks the programme row first, so it waits for in-flight checkouts instead of failing them (review follow-up).
- **C. C-A3: an affiliate account is created only after e-mail verification and is then `active`.** No Owner review step and no new `pending` account: `registerAffiliate` refuses an unverified user (`email_unverified`), the account guard refuses any insert that is not `active` for a verified e-mail, and the column default is `active`. Existing T-52 `pending` rows are untouched (the update transitions and the Owner console review of such a row are unchanged).
- **D. Ceiling: legacy pre-`0028` attributions with a deduction have no payment path.** Their commission left the seller's sale into platform-held money, but the platform payout path of T-53 is superseded and JOB-26 is retired, so nothing pays them out; they get no obligation (that would charge the seller twice). Acceptable because nothing is deployed and no real affiliate money exists; T-118 decides the platform-held legacy model, including these rows.

Engineering decisions (T-108):

1. **No deduction in either money mode.** From migration `0028` no order deducts a commission from the seller's sale, whether its snapshot is `seller_owned` or `platform_held`: `order_financials.affiliate_id` stays NULL and `affiliate_commission_idr` 0, the line rates stay frozen on `order_line_financials`, and the obligation is one `affiliate_commission` row equal to the attribution (`affiliate_financial_check` refuses a deducting snapshot at COMMIT for every role). The deduction helper (`withAffiliateCommission`) and the finance engine's commission input are deleted. T-52's rule that a commission must leave the sale at least the store-funded shipping discount is dropped with the deduction it protected.
2. **Delivery is the order reaching `completed`.** A physical or mixed order completes on the courier's DELIVERED or the four-eyes manual completion; a digital-only order completes when it is paid, in the transaction that issues its access grants (ADR-0016 decision 20). The hook is a database trigger on the order's status (`affiliate_commission_order_sync`), so every status writer (seller actions, courier status, manual completion, payment settlement, the bank-transfer expiry sweep) is covered: `completed` stamps `delivered_at` and `payable_at` = delivery + the hold the order froze; `cancelled` and `returned` before delivery void. At `payable_at` exactly the obligation is payable.
3. **A sandbox order is `order.test_order`** (T-105 decision 11: a sandbox shipping or AutoLaris account). The resolver selects nobody for it and the attribution guard refuses it.
4. **Membership is a store record.** `affiliate_membership` and `affiliate_commission` carry the store policy (`tenant`); the affiliate reads its own rows through `affiliate_own_memberships()` and `affiliate_own_commissions()` (no order id) and applies through `affiliate_apply()`, all in its own `app.affiliate_id` context. The application snapshots the display name, channels and note (the whole C-A4 projection), so the seller never reads the affiliate account. Reviewing uses the owner's existing affiliate capability (`affiliate.blocks.manage`); no new capability. A rejected applicant may apply again and is reviewed again (`pending`, even with auto-approval on); a suspended member cannot. A `system:` reviewer is written only by the owner-side insert of automatic approval; a seller's review cannot claim one. Every refusal of an application is one answer (`unavailable`). RL-AFF-STORE-APPLY counts every application call per affiliate and day.
5. **Membership gates attribution only.** A code or click of an affiliate without an active membership is ineligible and falls back like a blocked one (a self-referral still never falls back); the membership row is share-locked in the order transaction, so a suspension committed while a checkout waits on it wins. Link creation and click capture are unchanged.
6. **Bounds** are the decided 100 to 5000 bps (migration `0028` moves the seeded maximum from the 2000 placeholder; a value already changed is left alone).

Accepted cost: on a platform-held store the platform still holds the full sale while the seller owes the commission outside Bukalaris; nothing after delivery reverses an obligation automatically (ADR-0015 decision 4); an affiliate's existing T-52 relation to a store does not carry over (it applies like anyone else); legacy deducted attributions stay unpaid (ceiling D).

Revisit when: T-109 adds the payment states, the manual correction and the frozen programme; cross-store discovery is scheduled (the catalog projection then follows item B); T-118 decides the platform-held legacy model (ceiling D).

## D-39 — Affiliate payment records, statement, arrears and the frozen programme: the points ADR-0015 left open (2026-11-25, T-109; owner-delegated, 2026-11-25)

Context: T-109 builds ADR-0015 decisions 4 to 9 with clarifications C-A2, C-A5, C-A7 and C-A8 on top of T-108 (migration `0029_t109_affiliate_payments`). The ADR fixes who pays, the six obligation states, typed bank data instead of a file, one shared statement, arrears with a freeze, versioned terms and where bank details may be seen. It does not say how a correction meets a payment, what a reversal undoes, whether the affiliate answers per payment or per commission, which capability records a payment, how "older than" is measured, what exactly a freeze stops, or how the texts are versioned. The owner delegated these ("use your recommendation"); each item below is the conservative reading and is owner-delegated, 2026-11-25.

1. **A payment is one immutable record per seller transfer to one affiliate of one store** (`affiliate_payment`): amount, method, the typed bank data of decision 5 (paying bank, payer account name, receiving bank and account number, bank transaction reference, transfer date and time; the "date" of the ADR is the transfer date of that timestamp), the recording owner and time. No file (C-A2). Method is `bank_transfer` only in the first release: the decision-5 data describes a bank transfer, another method is a later decision (the CHECK lists one value). The transfer time may not lie in the future. The receiving account number is stored as typed and masked (`••••` + last four) in every projection, for both sides. Never updated or deleted by any role (guard; the owner-side demo reset aside).
2. **What a payment covers is a list of items** (`affiliate_payment_item`): whole commissions at their full amount (no partial payment of one commission) and corrections at their amount. The amount equals the sum of the items, checked at COMMIT (deferred constraint trigger, SQLSTATE `BKAP1`). Recording moves each covered commission `payable → paid` and points it at the payment (`affiliate_commission.payment_id`). A commission must be `payable` at that moment under a row lock (SQLSTATE `BKAP2`), so it is covered by at most one non-reversed payment also under concurrency; payments and corrections of one affiliate and store are additionally serialised on the membership row.
3. **Corrections** (`affiliate_correction`, decision 4 and D-38 A): a signed amount (negative deducts, for example an order returned after its commission became payable; positive adds, for example an earlier underpayment) with a reason, optionally naming a delivered, not voided obligation of the same affiliate. Every open correction of the pair applies to the NEXT payment: the service adds them all and the database refuses at COMMIT a payment that leaves one open (SQLSTATE `BKAP3`). A payment's total must stay above zero, so a deduction larger than what is owed waits for later commissions. Visible to both sides in the statement. The reason is free text the seller types; T-110 must tell the seller not to put buyer data in it (accepted ceiling: the database cannot tell a buyer's name from any other words).
4. **A reversal undoes one whole payment** (`kind = 'reversal'`, the exact negative amount, a reason, no bank data, at most one per payment): its commissions go back to `payable` and its corrections are open again, so the next payment covers them. There is no partial reversal and no edit. A payment the affiliate confirmed is not reversed (SQLSTATE `BKAP4`): the confirmation closes it.
5. **The affiliate answers per payment, once** (`affiliate_payment_response`, through `affiliate_respond_payment()`): `confirmed`, or `disputed` with a short reason; all `paid` commissions of that payment take the answer (`paid → confirmed | disputed`). The answer is final; a reversed payment cannot be answered. A dispute is resolved by the seller's reversal and a new payment, or later in the complaint or ticket flow of C-A2 (not built). Per payment rather than per commission because the affiliate checks a bank transfer, not single orders.
6. **Seller capability `affiliate.payments.manage`, owner only** (like every `finance.*` money capability): record a payment, a correction or a reversal, and see the affiliate's bank details unmasked. No step-up for recording: it moves no money, is fixed by a reversal and is audited; T-113's step-up protects the store's own receiving accounts, which buyers pay into. It stays usable while the subscription is read-only (review follow-up B: recording what the store paid is a duty to a third party, like `privacy.manage`). Both roles read the statement (`affiliate.read`).
7. **One statement, the same SQL for both sides** (`affiliate_statement()`, `_lines()`, `_payments()`, `_corrections()`): the transaction context selects the side (store context: every member affiliate of the store; affiliate context: every store the affiliate is a member of; both or neither: nothing). Per pair: count and amount per state (`pending`, `payable`, `paid`, `confirmed`, `disputed`), the oldest `payable_at` and its age, arrears, open corrections and the freeze. No line carries an order id, an order number or buyer data, on either side (the seller keeps the order id in its own commission list). It is a record of seller-recorded payments, not an earnings or tax document (C-A5).
8. **Arrears**: a `payable` commission is overdue when `payable_at + affiliate_arrears_days < now()` (strictly older; at exactly the configured age it is not yet). An affiliate and store pair is IN ARREARS only when something is overdue AND its net owed (the payable commissions plus the open corrections, signed) is above zero (review follow-up A): a deduction that cancels what is payable is no arrears. Statement and console queue show the gross overdue and payable amounts, the open corrections and the net owed side by side. `affiliate_arrears_days` is the column `affiliate_policy.arrears_days` (default 14, 1 to 365), set by one operator with a reason under the programme-policy capability `affiliate.policy.manage` (C-A8: not four-eyes). Arrears are computed when read; there is no job.
9. **Freeze** (C-A8): capabilities `affiliate.arrears.read` (the queue of stores in arrears: store and figures, no personal data) and `affiliate.programme.freeze` (freeze and unfreeze one store, one operator, a recorded reason, audited in the same transaction). One open freeze per store; lifting stamps it once. While frozen: no application is accepted (the same `unavailable` as every refusal), no membership becomes active (approval of a waiting application and reactivation of a suspended one included), no attribution (the selection finds nobody, a typed code is not usable, and the attribution guard refuses for every writer). Delivery, release, payment, answer, correction and reversal keep working: existing obligations stay payable. Freezing and lifting take the store's programme row `FOR UPDATE` and every activation of a membership takes it `FOR SHARE`, so a freeze and an approval serialise: an approval committed first stands, one after the freeze is refused (review follow-up F; the membership case is closed). Ceiling kept: attribution takes no lock against the freeze, so an order whose attribution statement started before the freeze committed may still be attributed (READ COMMITTED); such an order was placed before the freeze took effect and is a legitimate obligation.
10. **Terms and notice** (decision 8): `affiliate_terms_version` holds versioned texts of two kinds, `programme` (the seller's) and `notice` (the affiliate's), append-only, version 1 of each seeded as a DRAFT (`draft = true`) until owner-approved copy is published as a new version (no publish service yet: a new version is a migration until the console screen exists). The owner accepts the current programme version before switching the programme on (`affiliate_terms_acceptance`, append-only, owner only, current version only); a store that was already open is not stopped by a newer version and accepts again the next time it opens. The affiliate's application records the notice version it accepted (`affiliate_membership.notice_version`, required on every new application; a stale version is refused with SQLSTATE `BKAF2` so the portal can show the current text).
11. **Bank details** (decision 9, C-A7, D-31 OPEN-A4): `affiliate_bank_account`, the affiliate's own append-only rows (the newest is current). A change is accepted only when the affiliate's own live session verified a second factor within 300 seconds and after the previous change (one change per verification), and the same statement writes the audit entry and an e-mail notice with the masked number; there is no 72-hour hold because Bukalaris pays nothing. A store sees the details at all only while the membership is `active` or `suspended` and the pair has commission history (a `pending` or `rejected` applicant shows nothing, review follow-up D). The owner (`affiliate.payments.manage`) sees bank and number unmasked while the store owes the affiliate a `payable` commission, whatever the membership state, a suspended member included (review follow-up C); every unmasked read is audited; otherwise the number and the holder name are masked. The affiliate's own view is masked too. The step-up needs a TOTP-verified session, so an affiliate must enrol TOTP before entering bank details (T-110 shows that step).

Review follow-up (independent review of `bcacdd9`, CHANGES REQUIRED; owner-delegated, 2026-11-25, final):

- **M-1 (major):** the sum check ran only for the payment row, so after `SET CONSTRAINTS ALL IMMEDIATE` an extra item could be added unchecked. The same check now runs as a deferred constraint trigger on every item row too, and the item guard accepts an item only when the payment row's `xmin` is the current transaction id (`pg_current_xact_id()::xid`), replacing the timestamp heuristic; a payment written inside a savepoint is refused (fail closed; the services write payment and items in one top-level transaction).
- **A** net arrears (item 8), **B** `affiliate.payments.manage` usable while billing is read-only (item 6), **C** and **D** bank-detail visibility (item 11), **F** freeze and approval serialise (item 9).
- **E:** the programme terms and the affiliate notice stay version 1 DRAFT. Release gate (no code gate now): production use needs owner-approved copy published as a non-draft version, like the adviser gate of T-116.
- Nits: a correction can never be attached to a reversed payment; the recorder of a payment and of a correction must be an owner of the store (database, like the terms acceptance); memberships active before `0029` carry no notice acceptance (`notice_version` NULL) until they apply again; `LOCAL_SEED_OPERATOR_CAPABILITIES` lacks `affiliate.arrears.read` and `affiliate.programme.freeze` until T-110 adds the console page.

Accepted cost: payments and corrections of one affiliate and store are serialised; a large deduction can delay the next payment; a confirmed payment cannot be undone in Bukalaris; free-text reasons rely on the seller; terms versions beyond 1 need a migration until T-110.

Revisit when: T-110 builds the screens (copy for the terms and the correction reason), the owner approves the terms wording, the complaint or ticket flow for disputed payments is designed, or another payment method is asked for.

## D-40 — Hardening batch 1: comp versus a concurrent seller payment, and issue-note digests (2026-12-14, T-50 and T-68 review follow-ups, engineering decisions)

1. **Comp versus a concurrent seller payment (T-50, deliberate ceiling).** `grantComp` and the operator void refuse (`attempt_live`) while an invoice they would void has a live payment attempt. The seller's payment path runs as `bukalaris_app`, which holds only SELECT and INSERT on the billing tables and so cannot take a row lock that would serialise with the comp. Two fences stay: the `subscription.instruction` worker re-reads the invoice and marks the attempt `failed` without calling the provider when the invoice is no longer `pending`; and a comp that starts after the attempt committed sees it and refuses. What is left is a window of milliseconds: the comp checks before the attempt commits, and the worker reads the invoice before the comp commits. An instruction can then exist for a voided invoice, and a payment on it reaches the existing late-payment handling. Upgrade path if this ever matters: make `subscription_attempt_insert_guard` a registered `SECURITY DEFINER` function that takes `FOR UPDATE` on the invoice, and have the comp lock its invoices before the check.
2. **Issue resolution notes are digested, not kept (T-68).** A transition stores `catatan sha256:<16 hex> · <n> karakter` in `issue_report_event.reason` and in the audit reason, so retention erasure leaves no note text in append-only rows. The digest is unsalted, so a very short note can be confirmed by guessing; it is a reference, not a secret. Event rows written before 2026-12-14 still hold the text, and once an issue goes back to `triaged` the earlier note is readable nowhere. Accepted: the note is operator working text, and the current note stays on the issue until retention.

Revisit when: billing runs on a live provider, or issue notes start carrying buyer data that must stay readable after a re-triage.

## D-41 — Storefront API: replay and rate limits (2026-12-14, T-16/T-19, engineering decisions)

1. **`Idempotency-Key` is optional and covers createCart and addCartItem.** A key is scoped by store, channel and operation (addCartItem also by cart). The claim row, the mutation and the stored response commit in one store transaction (`storefront_idempotency`, tenant RLS), so a failed mutation leaves nothing and a concurrent duplicate waits on the primary key and then replays. Records live 24 hours (the openapi minimum) and are purged by the cleanup command. The request digest is over the raw body bytes, so equivalent JSON with different whitespace or key order is a 409 (errs safe; retries resend the same bytes). A duplicate waits at most 5 s (`lock_timeout`) on an unfinished first request, then gets 409 `idempotency_in_progress`, so a burst of retries cannot hold the connection pool. The addCartItem cart id must be a UUID and is lower-cased. It is optional so existing channel backends keep working; making it required is a contract change for a later version.
2. **No replay for updateCartItem or createCheckoutHandoff.** updateCartItem sets a quantity, so a retry is already harmless. A handoff code is stored only as a SHA-256 hash; replaying the response would mean keeping the bearer code in plain text for the replay window. A retried handoff instead mints a new one-use, 10-minute code, and the unused one expires. Neither creates an order or moves money.
3. **RL-STOREFRONT-API starting values** (no capacity evidence yet, like the other rows of docs/16): 300 requests a minute per channel, and 20 failed token checks per 10 minutes per client IP. An IP over the second budget gets 429 for every further failed token, so guessing gets no answer, while a valid token still passes from that IP: channel backends often share a NAT or serverless egress IP with strangers, and a block that refused valid tokens would let anyone on that IP lock a channel out (independent review W1). The peek-then-count check can let a parallel burst go slightly past 20. The fixed-window ceiling recorded for the shared counter applies (up to twice the limit across a window boundary). A request without a resolvable client IP skips the IP dimension (`CLIENT_IP_HEADER`, D-23).

Revisit when: a pilot channel shows real traffic, or a channel backend asks for a required key or a handoff replay.


## D-42 — Product taxonomy and feed attributes (2026-12-14, T-44, engineering decisions)

1. **Source and language.** The seed is Google's `taxonomy-with-ids.en-US.txt`, version 2021-09-21 (5 595 rows), committed as `packages/db/data/google-product-taxonomy.en-US.txt`. Google publishes no `id-ID` file (HTTP 404 on 2026-12-14), so paths stay English; the seller searches in English or by id, and the Indonesian keywords live in the suggester. A refresh is a new migration holding `taxonomySeedSql()` of the new file: the numeric id is the key, rows are upserted only when they differ, and no row is deleted, so stored `google_category_id` values survive.
2. **Suggester.** A hand-kept keyword table, Indonesian head-first: the keyword that starts earliest in the title wins, and the longer phrase wins at the same position. Words that name several categories ("tas", "sabun", "masker", "hp", "lampu", "jam", "notebook", "toner", "hijab", "power bank") give no suggestion instead of a guess. The seller always confirms; nothing is set automatically.
3. **Feed rules.** `identifier_exists = no` whenever the product has neither GTIN nor MPN (PR-24), in both feeds. GTIN is digits only (spaces and dashes stripped) with a valid GS1 check digit; Google's restricted-circulation (02, 04, 2) and coupon (05, 98, 99) ranges are refused at save since 2026-12-15, read in the GS1 GTIN-13 form (a GTIN-12 gains a leading 0, a GTIN-14 drops its indicator digit; Google does not say per length). `gender` and `age_group` accept only the values both Google and Meta accept (Meta's extra `all ages` and `teen` are left out). The brand is the product's own brand, else the store name as before. Colour and size are per variant, free text up to 100 characters; several colours are written with "/" as Google asks.
4. **Stored path.** `product.google_category_path` keeps the path the seller saved (history and audit); the product page shows the current taxonomy path read by id, and feeds send only the id, so a refresh that renames a category needs no product update (a migration could not update `product` anyway: it is under FORCE row-level security).
5. **Scope.** Digital products get no taxonomy section (feeds exclude them, ADR-0016 decision 22). The Storefront API does not expose the new fields.

Revisit when: Google publishes a newer taxonomy version, a feed is uploaded to Meta or Google and an attribute is rejected, or sellers ask for Indonesian category names.

## D-43 — AU-05 MFA self-service (2026-12-15, T-17, engineering decisions)

1. **Two proofs.** Regenerating backup codes and switching MFA off need the account password AND a current second factor (an authenticator code, or one backup code, which is used up). The password is checked first, so a wrong password never uses up a backup code. A stolen password plus an open session is not enough.
2. **Server actions only.** Better Auth's `/two-factor/disable`, `/two-factor/generate-backup-codes` and `/two-factor/get-totp-uri` (which returns the TOTP secret itself, so a stolen password + session could mint codes forever; found by the independent review, open on `main` before this change) ask for the password alone, so a `before` hook in `lib/auth.ts` answers them not-found over HTTP (matched on the resolved endpoint path, so no URL spelling gets through); `(identity)/account/security/actions.ts` calls them through `auth.api` after its own checks. Those calls bypass Better Auth's HTTP limiter, so the actions have their own per-user limit `RL-MFA-MANAGE` (5 attempts / 300 s, a success refunds its attempt). Ceiling: with a session Better Auth does not lock the account after wrong codes (it does only at sign-in), so the fixed window allows about ten guesses across a window edge, each also needing the password.
3. **Staff keep MFA.** An identity with any `platform_operator` row, also a deactivated one, cannot switch MFA off itself (IAM-9, D-21); a lost device goes through the four-eyes staff MFA reset on SA-38. Staff may regenerate backup codes.
4. **Evidence and notice.** Each change writes an account-level `audit_log` row (`mfa.disable`, `mfa.backup_codes.regenerate`); switching off also e-mails the account address. Better Auth replaces the session on switch-off, so the user stays signed in; a later step-up (seller money settings, affiliate bank details) asks them to enrol again.
5. **QR code.** The enrolment shows the otpauth URI as an SVG QR code drawn by the same `uqr` encoder as QRIS (`components/qr-svg.tsx`), with the manual key and the URI kept as fallbacks. No new dependency.

Revisit when: passkeys or a second MFA method are added, or the operator identity moves to its own auth tables (T-59b).

## D-44 — SC-03 product duplicate and stale-save refusal (2026-12-15, T-3, engineering decisions)

1. **Duplicate.** "Duplikat produk" makes a new DRAFT product of the same store with the description, kind, feed category, brand, gender, age group, every variant (title, price, weight, stock tracking, colour, size) and every image (row and file, same order and alt text), in one transaction; the file copy runs inside it and the action removes copied files if it fails. Not copied: the slug (the new catalog id is the URL), GTIN and MPN (they identify one specific item), SKUs, stock (0), collection membership, digital access links and notes, and the history. The copy's history starts with its own `product.create`/`variant.create` rows. Title gets " (salinan)" (cut to fit 200 characters).
2. **Stale save.** The product form carries the `updated_at` it was rendered with; `updateProduct` refuses (`stale_edit`) when the row changed since, instead of overwriting a teammate's or another tab's change. Millisecond precision on both sides; callers that pass no expectation keep the old behaviour. Ceiling: variants have no `updated_at`, so two variant edits still last-write-wins; the seller's typed values are not kept after the refusal (they reload and redo).

Revisit when: sellers ask to copy collections or access links, or variant edits by several staff collide.

## D-45 — T-59c: remove the app-role GUC paths instead of wrapping them (2026-12-15, T-59, engineering decisions)

1. **Store-less audit rows.** The `app.audit_writer` setting (any app-role SQL can set it) let the app role insert store-less `audit_log` rows; no code used it, because account-level rows are written by the platform login (`lib/auth.ts`, `lib/context.ts`). Migration 0034 sets the `audit_log` policy to the plain store policy and drops `app_audit_writer()`; `withAuditWriter` and `AUDIT_STORELESS_WRITERS` are gone. A definer insert function is not added: nothing would call it (YAGNI).
2. **Buyer identifiers.** `bukalaris_app` had SELECT on `buyer_identifier` under the own-buyer policy, and `app.buyer_id` is also a chosen setting, so an injected statement could walk every buyer's phone and e-mail. No app-pool code reads the table, so the grant is revoked. The buyer portal (T-58) adds a read function bound to a verified buyer session, not to the setting alone.
3. **Not in this slice.** `buyer`, `buyer_order_link` and `buyer_address` keep their own-buyer SELECT (no contact identifiers; the address table is the portal's own data). The operator tables (T-59b) and the contract step are unchanged.

Revisit when: the buyer portal (T-58) is built, or a store-less app-role audit write becomes necessary.

Changes or refines: [ADR-0005](adr/ADR-0005-database-tenant-isolation-rls.md) (noted there on 2026-12-31).

## D-46 — Seller overview custom range and storefront sort (2026-12-15, T-3 SC-01/SF-03/SF-04, engineering decisions)

1. **Custom range.** `/seller?from=YYYY-MM-DD&to=YYYY-MM-DD` takes inclusive Asia/Jakarta calendar days (`customRange` in `seller/commerce/dashboard.ts`), at most 366 days, never after today; a malformed, impossible (`2026-02-30`), reversed or future range falls back to today with a visible reason. Plain GET form with native date inputs: no date-picker dependency.
2. **Sort.** Collection and search pages take `?sort=default|price_asc|price_desc|newest` (`toProductSort`, an allow-list; anything else is `default`). Price is the lowest variant price; ties break on the product id so the order is stable. `default` keeps the seller's collection order, and A–Z in search.
3. **Not in this slice.** Collection filters (price band, variant attributes) wait for a seller request: catalogs are small and the search is bounded at 24 results.

Revisit when: a store's collection grows past one screen of products, or sellers ask for filters.

## D-47 — Storefront API product list pages (2026-12-15, T-16 HTTP-05, engineering decisions)

1. **Keyset on the product id.** `GET /api/storefront/v1/products` returns `{items, next_cursor}`: ascending product id, `limit` 1..100 (default 25, the shared `Limit` parameter of `openapi.yaml`), `cursor` = the id of the last item of the previous page. An id cursor stays valid when a product is archived or added, and needs no signed or opaque token: it reveals nothing the item list does not already show. `next_cursor` is null on the last page, also when that page is exactly full (the query reads `limit + 1` rows).
2. **Filters reuse the storefront.** `q` is the SF-03 search match (`matchesText`, ILIKE with LIKE wildcards escaped); `collection` is the slug of a published collection, membership only, still id order so the cursor holds; an unknown or draft collection is 404 `not_found`. The storefront collection order and `sort` stay on the HTML pages (D-46): a headless consumer sorts its page itself.
3. **Query errors are 400.** Only the four known keys are read (others are ignored, so cache-busting parameters do no harm); an invalid value is 400 `invalid_query` with `field_errors`, not the 422 used for bodies.
4. **Breaking for v1 callers that expected every product.** Nothing is deployed and no channel exists outside local tests, so the default page size applies from now on.

## D-48 — CMS page drafts and live snapshot (2026-12-15, T-3 SC-07/SC-08/SF-05, engineering decisions)

1. **Two versions, no history table.** `page.title`/`page.body` are the seller's working draft; `published_title`, `published_body` and `published_at` are the last published version, which the storefront and its navigation render while `status = 'published'` (`getPublishedPage`, `listPublishedPages`). `page_published_snapshot_chk` requires the snapshot while published and keeps it after an unpublish. Migration `0035` backfills the snapshot of every page published before it from its current text, so nothing a buyer sees changes on deploy.
2. **Explicit publication.** On SC-08 “Simpan draf” saves without touching the live page, “Simpan & terbitkan” copies the draft to the snapshot, “Batalkan perubahan” restores the draft from the snapshot (also after an unpublish), “Tarik dari toko” takes the page off the storefront and keeps both the draft and the snapshot (independent review P2: clearing the snapshot on unpublish lost the live text for good when a half-written draft was ahead). A failed save or publish changes nothing live (the UX contract's “failed publish preserves live content”). The new-page form keeps its status select: a page can be published when it is created.
3. **The slug applies on save.** It is the page's address (like a product slug) and is not part of the snapshot; changing it on a published page moves the live page at once, and the editor says so under the slug field (review P2).
4. **Stale save refused.** Every SC-08 form carries the `updated_at` it was rendered with and the service refuses (`stale_edit`) when the row changed since, the same rule as SC-03 (D-44). The editor form is keyed on that version, so after a refusal or any other change it shows the newest text and the seller redoes the edit.
5. **Preview stays inline.** The editor renders the saved draft with the storefront's Markdown-lite renderer; there is no storefront-chrome preview route.
6. **Deploy together.** A web build older than `0035` writes no snapshot (its `createPage` with status published fails the CHECK) and would show drafts as live: the migration and the new web build go out together, the old web stopped first (nothing is deployed yet).

Revisit when: sellers ask to restore an older version (then add an append-only revision table like `landing_page_revision`).

## D-49 — Read-only billing: screens stay readable, access can be taken away (2026-12-15, T-50 BILL-7, engineering decisions)

1. **Reads are not writes.** A read behind a write capability (an owner-only screen such as payment accounts, a buyer's payment proof, channels, invitations, marketing destinations and feeds, shipping sync, the setup checklist) uses `requireRead`: the role check of `requireCap` without the billing gate. BILL-7 makes Seller Admin read-only, not partly unreachable; before this, six screens failed with `billing_read_only` and showed the error boundary, and a payment proof answered 404. Staff still get `forbidden` on every owner-only read. The pickup-area search stays `shipping.manage` (it calls the provider and serves only a setting that cannot be saved while read-only); the page shows the refusal inline.
2. **Taking access away is never gated by a debt.** New owner-only capabilities in `BILLING_READ_ONLY_ALLOWED`: `members.remove` (remove a member, revoke an invitation), `integrations.revoke` (revoke a storefront channel; remove a bank account, which also stops buyers paying into a closed or compromised account; remove the Mengantar Webhook Secret, after which parcels keep updating by polling; both with a fresh step-up) and `marketing.revoke` (forget a marketing server token, revoke the feed token). Adding or changing access (invite, role change, new channel, key, account, token or secret) stays `members.manage` / `integrations.manage` / `marketing.manage` and is refused. This closes the T-50 review P3.
3. **Removing a provider key is not part of it** (independent review P2). It stops checkout or payments for the store, and while unpaid the key could not be added back, which would take the storefront offline against BILL-7; a leaked key is revoked at the provider, and Bukalaris never shows it. It stays `integrations.manage`.
4. **Not decided here.** Blocking or suspending an affiliate and the other duties BILL-7 still refuses (fulfilment, confirming a transfer, payouts) are the owner's call (backlog B4).

Revisit when: a new owner-only screen is added (its read uses `requireRead`), or the owner decides which duties stay usable while unpaid.

Changes or refines: [ADR-0013](adr/ADR-0013-seller-owned-shipping-and-payment-accounts.md) (noted there on 2026-12-31).

## D-50 — One attribution decision per order transaction (2026-12-15, T-52 deferred review P3s, engineering decisions)

1. **What went wrong.** The order transaction runs `affiliate_resolve_core` twice: at the plan (rates for the frozen line financials) and at the record, which re-runs the selection as its guard. Under READ COMMITTED each statement sees new commits. A suspension of the chosen affiliate or membership already waited (the resolver share-locked both rows). But a store block, a code or link revoke or a programme freeze committed in between left the record with no selector: it raised and the buyer's order failed. An activation that made another candidate eligible (an unblock, a membership or account reactivation, an automatic approval) did not fail the order but moved the attribution and its commission to that candidate's newer click (or failed it, when that candidate is the buyer: self-referral).
2. **Store eligibility lock.** `affiliate_resolve_core` takes `pg_advisory_xact_lock_shared(hashtextextended('affiliate_eligibility', store))` before it reads and holds it to the commit. Every writer that changes who is eligible in a store takes the exclusive form first: `blockAffiliate`, `unblockAffiliate`, `reviewMembership`, `freezeAffiliateProgramme` (`lockStoreEligibility`), `reviewAffiliate` moving an account to `active` (every store where it has a membership, in ascending store id), and the automatic approval in `affiliate_apply` (an insert of an active membership, a row nobody could have locked). A lift of a freeze needs none: a frozen store's order plans no attribution, so there is no record to contradict. The seller-policy row lock alone does not cover a freeze: the resolver reads the freeze before the first line rate share-locks that row. Orders share the lock and never wait for each other. A writer waits for the store's in-flight orders, at most 5 s (`lock_timeout`), then it is refused with `busy` ("coba lagi"); the bound also caps how long new orders queue behind a waiting writer.
3. **Row locks for revokes.** The chosen code or link row is share-locked with its affiliate and membership (`FOR SHARE OF c|l, a, m`), so an affiliate's revoke waits for the order the same way.
4. **The stock touch leaves the order.** The catalog projection reads stock live but only runs when the offer's revision grows, so a stock count crossing zero must still touch `affiliate_offer`. Done inside the order (the old `affiliate_variant_touch` condition), it locked the offer row between two variant updates and deadlocked two orders on variants of one product (`40P01`). Now `affiliate_variant_touch` fires on a price change only (a seller edit). A stock change crossing zero inserts an ID-only `affiliate.offer.stock` job instead (`affiliate_stock_enqueue`, keyed per product and transaction, only when the product has an offer). The worker calls `affiliate_offer_stock_touch` (definer, platform only) after the commit. Replay only bumps the revision again. Since T-139 (D-67), a price change, a new variant, and an image insert, move or removal leave the same job (`affiliate_offer_touch_enqueue`). The worker's touch skips an offer an order holds and tries again 30 s later.

Revisit when: checkout moves to a stricter isolation level (the record's second selection could then go), an eligibility writer has to run while a store has long-running orders (the 5 s bound refuses it with `busy`), or affiliates come to belong to many stores (an account reactivation takes the stores' locks one by one, each wait bounded by 5 s, so in the worst case the orders of the stores already taken queue for up to N × 5 s; then take them in one statement under `statement_timeout`).

## D-51 — Storefront home and collection pages bounded (2026-12-15, SF-01/SF-02, T-16 follow-up, engineering decisions)

1. **24 products a page.** The home (SF-01) and collection (SF-02) grids show 24 products a page: whole rows at 2, 3 and 4 columns, the same bound as the search, inside D-47's `limit` 1..100. The web layer passes the limit; the Storefront API default stays 25. A page reads `limit + 1` rows, so the last page has no next link, also when it is exactly full.
2. **One service, two cursors.** Both pages read `listPublishedProductPage` (`storefront/content.ts`), like the Storefront API, which keeps D-47's order and bare id cursor unchanged. The storefront pages always pass a sort: the home `newest`, the collection its D-46 sort. The keyset is (sort key, catalog id): the collection position, the lowest variant price, or `created_at` in exact microseconds (a JS `Date` keeps milliseconds only); ties break on the public catalog id (D-8), ascending, except `newest`, where it descends with the time; the bounded search (SF-03) shares the order and its ties, which D-46 put on the id (catalog ids follow creation order like ids, so no visible order changes). The cursor is base64url of `<sort>.<collection slug, empty on the home>.<key>.<catalog id>`, bound to the sort and the collection slug (a slug never contains a dot): a cursor of another sort or collection, a bare id, or a malformed key is refused. It is not signed: it carries no authority (the store comes from the scope), so a forged well-formed value, or one from the same slug in another store, only picks a starting point in this store's list. Values are compared as `bigint` and limited to 18 digits, so an out-of-range key gives an empty page, not a database error. Every keyset condition also carries the plain bound `key >= K` (`<= K` descending) next to the exact OR, so an index can seek to the page instead of filtering every earlier row (independent review; the API's id list shows `id >= K` in the index condition again).
3. **Bad cursor.** The service refuses a cursor with the same `ZodError` that the API maps to 400 `invalid_query`. The HTML pages show page one with a neutral notice instead (“Tautan halaman ini sudah tidak berlaku …”, `role="status"`: information, not an error), also when a valid cursor finds no product (everything after it was archived): never an error page and never another store's products. A cursor stays valid when the product it ends on is archived, because it carries the values, not a reference. A repeated `?cursor=` counts as none. A collection that is unknown, unpublished (also between two reads of one request) or asked for in another letter case is a 404.
4. **Plain links.** “Produk berikutnya” (`rel="next"`) and “Kembali ke awal” are links, so paging works without JavaScript; collection links keep `?sort=`, while the default sort and the first page stay out of the URL, and the sort form carries no cursor, so a new sort opens at its page one. Keyset pages know no total: the first page says “24+ produk” like the search, and later pages show no count (no `count(*)` per view). With JavaScript every pager click is a client navigation, so labelled fields on these pages (search, sort) carry fixed ids: `useId()` in a Server Component counts per RSC request and repeated the header search field's id.
5. **SEO.** Neither page sets a canonical (the storefront convention so far) and none is added: a cursor page of the home or of a collection in its own order is its own crawlable URL, reached through a `rel="next"` link, with the same title, and is indexable (canonicalising it to page one would hide its products). Pages that repeat other content say `noindex, follow`: a refused or used-up cursor's page one, and a collection in any sort other than its own (`?sort=`), on every page. `generateMetadata` and the page share one `cache()`d loader, so the robots decision costs no extra query.
6. **Engineering defaults.** The home lists the newest products first: with pages, an id order would put a seller's newest products on the last page; revisit if sellers want a per-store home order. No database id appears in a storefront cursor (D-8): the tiebreak is the catalog id and the collection is named by its slug.
7. **`listPublishedProducts` removed.** The store home was its last caller; the tests read `listPublishedProductPage`, which also returns the collection header it looked up. `getPublishedCollection` returns the header only.

Revisit when: a store needs numbered pages or a total; a catalog grows to where sorting every active product by `created_at` per home view shows in the request time (then index the `newest` key); or a sort needs a key that is not an integer (then give the cursor format a new tag).

## D-52 — Restore replay of erasures: match before writing, three classes, verify what was planned (2026-12-15, T-33, SEC-23, PRIV-4, engineering decisions)

`packages/db/src/erasure-replay.ts` with `readErasures`, `planReplay`, `applyReplay` and `verifyReplay` in `seller/commerce/privacy.ts`, after an independent review of the first version and a second one of the rework (items 9 to 12).

1. **Three classes, read from the source at restore time.** `order_redaction` records (seller redaction and the retention job); seller session erasures (`privacy.redact_sessions` audit rows keep only the 16-hex SHA-256 prefix of the normalised key, so the copy's sessions are matched again by the same digest in SQL, `buyer_phone_key` for a phone and `lower(e-mail)` for an e-mail: exactly the sessions the original matched, plus at worst a 64-bit collision, which over-erases); and checkout sessions that hold no contact in the source and were not completed by an order. The third class is the only witness for another session of a buyer whose order was placed after the dump (the order is not in the copy and its contact is redacted in the source), and an e-mail-only session ends all NULL after a redaction; a session the buyer emptied is emptied in the copy as well, which loses nothing the source still holds. The cart session of an order placed after the dump is found by the source order's `cart_id`.
2. **Match before writing.** `planReplay` reads both databases and lists every mismatch first; `applyReplay` refuses a plan with one and the entry point writes nothing and exits 1. A mismatch is: a shared store with another creation time, no shared store at all, a source record about an order here with another cart, creation time or request hash (a re-seeded or wrong source reuses ids), a record of the copy that the source lacks or holds differently, an order placed after the dump whose cart belongs to another order here, a session under the same id with another cart, public id or creation time, and a session-erasure audit row that cannot be read. Timestamps cross databases as UTC text with microseconds. Item 10 adds the checks for direction.
3. **Verify what was planned.** The sessions an order redaction matches by the buyer's contact are read from the copy before the overwrite (the order's contact is gone after it), kept in the plan and checked one by one. Every planned order gets the overwrite once more in a transaction that is rolled back: one run per slice of 1000 orders, and one per order only when the slice changes something, so each failure names its order. `RedactionCounts.grants` counts revoked digital grants, so an active grant fails the check.
4. **Connections.** Both pools are `PLATFORM_DATABASE_URL` with the database passed as an option. postgres.js lets a `database` URL parameter override that option, so the parameter is refused, and `current_database()` is checked on both pools; the source runs with `default_transaction_read_only`, which is checked too. Pools are built inside the error handler, and nothing printed holds a URL, a session handle or buyer data.
5. **Fail closed without the source.** No source and no `--source-lost` is a usage error (exit 2); the rehearsal fails with `erasure_replayed=no_source`. `--source-lost` replays the copy's own records, says `source=none` and warns.
6. **Audit rows.** One `privacy.redact_replay` row as `system:restore` per original batch that changed something, one per replayed session erasure (always: it names the erasure's actor, time and digest reason, so a later replay into this database sees it as applied), and one per store for sessions reached only through their empty state in the source. Copied records keep the original actor and time to the microsecond.
7. **Ceiling.** Every id list goes out in slices of 1000, below the 65,534 parameters postgres.js allows per statement (tested with 70,000 records). `readErasures` holds all records and empty sessions of both databases in memory and the plan reads one session match per batch. That is fine to a few hundred thousand records. Upgrade path: page through the records, and compare only those newer than the copy's newest record plus totals.
8. **Known limits (open).**
   - Not found: (a) a contact-matched session of an order placed after the dump that the source has since purged (30 days; the copy's next cleanup run purges it as well, same `created_at`); (b) one that the buyer typed again after the erasure.
   - A record already in the dump does change something, and then adds one `audit_log` row the source lacks, when buyer data came back after the redaction and before the dump. An order redacted with an override before payment gets an active digital grant (`grantDigitalAccessInTx`, `digital.ts:279`, called from `orders.ts:341` with no redaction check) and, in a store with an ad destination, a purchase signal with an empty `user` block when it is paid. The replay revokes and strips them; the grant path itself was a gap in the C-G3 redaction contract until T-155 (2026-12-17): `grantDigitalAccessInTx` now grants nothing to an order with an `order_redaction` row. A late mail bounce no longer does this: `recordMailDeliveryResult` keeps the `[dihapus]` body.
   - Not redacted and not in the inventory, left for the privacy owner (Q-11):
     - `order.destination_area_label` (`schema.ts:358`: kelurahan, kecamatan, city, province, postal code). It is kept as courier/route data with `destination_area_id`, which names the same place, is bound by `order_area_chk` and is needed to ship an order redacted with an override while still open.
     - `order.request_hash` (`checkout.ts:336`: unsalted SHA-256 over the cart id and the typed checkout fields, stored next to `cart_id`). It confirms a guessed exact input and is the order identity of item 2.
   - Erasures made after the dump when the source is lost: owner decision (T-33).

9. **Named arguments.** `--restored <db>` with `--source <db>` or `--source-lost`, each exactly once, parsed strictly (`util.parseArgs`). A positional argument, an unknown option, both source forms, the same database twice or a name outside `bukalaris*` is a usage error (exit 2). The restored copy is the only database written. The old positional form put the written database one swap away from the old one.
10. **The copy must not be past its source.** Two more mismatches. (a) A session erasure of the copy that the source lacks, in a store both hold: the two-way check that records already had. (b) A copy newer than its source: a newer order, a newer audit row other than the replay's own `system:restore` rows, or a higher last checkout session id. Orders and audit rows are never deleted, so their creation times are compared. Checkout sessions are purged after 30 days, so for them the identity sequence's last value is compared: pg_dump restores it and a purge does not lower it, whereas a creation-time check would refuse a platform with no checkout for 30 days. The replay writes none of these rows, so a rerun passes. A swapped run fails on them before it writes: the old database named as the restored copy, the dump as the source.
11. **One snapshot; only the replay's own rows.** Given a pool, `readErasures` runs in one repeatable-read, read-only transaction, so its reads cannot straddle a concurrent write; a caller's transaction is its own snapshot. A session erasure counts as applied only through a `privacy.redact_replay` row written by `system:restore`. A look-alike row by any other actor does not count, and in item 10 it counts as a write after the restore.
12. **After a failed check; runbook order.** Only a mismatch writes nothing. Each batch and session erasure is applied in its own transaction before the check, so after a failed check (exit 1) they stay committed. A rerun is idempotent: what holds is not rewritten; copied records are the copy's own from then on and are checked again; a session erasure marked applied is not replayed twice, and its sessions, empty in the source, are checked again as such. After a real restore, the web application and the worker stay stopped until the replay has exited 0. Billing and provider-write freezes are an option only after that (RUNBOOK "After any real restore", step 1). Before the replay, the storefront and Seller Admin would serve erased data, and the worker could send mails that were pending in the dump.

Revisit when: the privacy owner decides Q-11 or the lost-source journal, or `order_redaction` grows past a few hundred thousand rows.

## D-53 — Sealed result notices (2026-12-15, SEC-29, T-29 follow-up, engineering decisions)

1. **Seal instead of codes.** Redirect-based actions put their message in `?error=`, and 64 pages rendered it, so any link could make a page say anything in its alert box. Replacing messages with codes would need a code for every `DomainError` and Zod message; a seal keeps every message and changes the writers (`withError`, plus three handlers that built `?error=` themselves: the invitation accept, the catalog-attribute save and the invoice export) and two readers (`Notice`, the landing renderer). A scan test refuses a new handler that writes `?error=` itself, since its message would only ever show the fixed line.
2. **Format.** `v1.<base64url message>.<base-36 expiry seconds>.<HMAC-SHA256>` over `["bukalaris:notice", 1, message, expiry]`, at most 500 code points, `timingSafeEqual`. The key is derived from `BETTER_AUTH_SECRET` with the label `bukalaris-notice` (the `surfaceSecret` pattern), so no new secret is configured; a rotation only turns the notices in flight into the fixed line. `withError` composes the link with `noticeHref` (`notice-token.mts`), the one writer of `?error=`: the query goes before a `#fragment`. Without a key base of at least 32 characters every `?error=` page would be a 500, so the server refuses to serve at boot (`instrumentation.ts`).
3. **30 minutes; what the seal does not bind.** A notice is read right after its redirect; a page reloaded later shows the fixed line. The seal is not bound to the viewer, the page or the host, and anyone who can make an action fail can have a fresh one minted, so a sealed link can be passed on and opened by someone else, on another page or host, within its 30 minutes. What holds is that only messages the server wrote show, and they interpolate only bounded values (numbers, enum and status labels, fixed labels, identifiers the courier provider issues), never free text written by another party. The two checkout refusals that named the seller's product and variant title now say "Salah satu produk di keranjang tidak lagi dijual. Periksa keranjang Anda." and "Stok salah satu produk di keranjang tidak cukup. Periksa jumlahnya di keranjang." (review round, 2026-12-15).
4. **Fixed line, not nothing.** A value that is present but not sealed still shows one alert ("Permintaan tidak dapat diproses. Ulangi langkah terakhir."): the page keeps its alert box, and a buyer who followed a damaged link learns the request failed.

Revisit when: a notice has to survive longer than 30 minutes (then use a flash record instead of the URL), messages move to codes, or a message needs text from another party (it must not be sealed into the URL). Known limit: a fixed message can be moved to another page or host (a Seller Admin refusal shown on `/login`, one store's checkout refusal on another store's page), since the seal names neither. Upgrade path: bind the seal to the host and path (an async `withError` that reads the request headers) or move notices to flash cookies.

Open, not fixed here (same class, not a notice): the affiliate verify page shows the applicant's chosen `displayName` (at most 80 characters) to whoever opens the e-mailed link (`apps/web/src/app/(affiliate-portal)/affiliate/apply/verify/[token]/page.tsx:31`), and the verification e-mail greets with it (`Halo ${input.displayName},` in `startAffiliateSignup`, `packages/db/src/affiliate/accounts.ts:250`). The applicant also chooses the address the e-mail goes to.

Closed by T-156 (2026-12-17): the e-mail greets with "Halo," and the page names only the address the link was sent to; `previewAffiliateVerification` no longer returns the name. Not changed, same class: the order e-mails greet the buyer by the name typed at checkout and go to the address typed there (`packages/db/src/ops/jobs/notify.ts`), bounded by the checkout rate limits (`LIMITS` in `checkout.ts`); changing the buyer's order e-mails is a product choice not made here.


## D-54 — Product images are resized once, at upload (2026-12-15, T-25 "resizing", engineering decisions)

1. **Resize at upload with sharp, not the Next.js image optimizer.** Before, `store-image.tsx` served the stored original byte for byte: a 5 MB phone photo went whole to every grid, product page and catalog feed (`image_link`), with its EXIF (camera, GPS position) intact. Compared:
   - (a) sharp at upload: the decode runs once, for a signed-in seller with `catalog.write`, after sniffing and every cap; buyers only read files; the original is not kept, so its metadata exists neither at rest nor in transit; one immutable file per URL, the same in path and host mode.
   - (b) `next/image`: decodes at request time for anonymous callers; its cache key (`getHash([CACHE_VERSION, href, width, quality, mimeType])` in `next/dist/server/image-optimizer.js`) has no host, so two stores' relative `/media/<id>` URLs on store hosts would share one entry; a per-instance disk cache (`.next/cache/images`, up to half the free disk by default); the original stays reachable at `/media/<id>`; and it is the component of T-96's critical RCE (D-1).
   Chosen: (a). Without `images.localPatterns` the optimizer accepted any local URL, so it was live on `main` though no page used it: with the setting removed (mutation E1), `/_next/image?url=/api/health` fetched that URL internally, and the proxy refused the fetch with 421. `images: { unoptimized: true }` makes `/_next/image` answer 404 (`e2e/t25-images.spec.ts`).
2. **What is stored.** WebP (quality 80) at 320, 640, 960, 1280 and 1920 px wide, never enlarged: the steps below the image's width plus its own width, capped at 1920 (`mediaWidths`). One JPEG (quality 80, flattened on white) at the top width: the default URL, which is the `src` of every `<img>` and the `image_link` of both feeds (Meta's catalog takes JPEG or PNG only; Google recommends at least 1500 px). Keys `<storeId>/<id>-<width>.webp|jpg`; `GET …/media/<id>?w=<width>` serves one of the row's widths and anything else is a 404 (`mediaFile`, used by HTTP-13 and HTTP-14). The row keeps the upload's type and size and stores the upright dimensions. `<img>` gets `srcset` (WebP candidates) and a `sizes` per layout (grid card, product image and thumbnails, cart, promo banner, landing page); the seller preview asks for the smallest width.
3. **Metadata.** Every stored file is encoded from decoded pixels, so EXIF (GPS), XMP, IPTC and the ICC profile are gone (colours are converted to sRGB first) and the EXIF orientation is applied before the resize.
4. **Bounds, in order.** Sniffing (`bad_type`) → 5 MB → 10000 px per side → 2^26 pixels (`too_many_pixels`) → the product's owner and the 10-image count (a read transaction, again inside the write) → a place in the render line → from the header that libvips reads first, 2^24 pixels for a progressive or multi-scan JPEG or an interlaced PNG (libvips `interlaced`, `too_many_pixels` with its own message) → render.
   - The pixel cap, an 8192 × 8192 square, takes 12 MP (4032 × 3024), 48 MP (8064 × 6048), 50 MP (8160 × 6120) and 64 MP (9248 × 6936, the high-resolution mode of many mid-range phones sold in Indonesia) photos and refuses 108 MP (12000 × 9000). Phone cameras write baseline JPEG, which libvips shrinks while decoding.
   - Progressive and interlaced files are decoded as a whole frame before any shrink, up to 8 bytes per pixel. At 2^26 pixels, crafted files under 3 MB (found by the independent review) raised the process by 413 MB (4:4:4 progressive JPEG) and 618 MB in 5.3 s (16-bit RGBA interlaced PNG). Their cap of 2^24 (4096 × 4096) keeps them at 125 to 178 MB and still takes a 12 MP progressive export.
   - sharp runs with `limitInputPixels` at 2^26 (for a caller that skipped the header check), `failOn` at its default `warning` (the level sharp's documentation advises for untrusted input: a truncated or corrupt file is refused with `bad_image` and the seller saves it again), a 30 s timeout per pipeline, only the JPEG, PNG and WebP buffer loaders unblocked (`sharp.block`/`unblock`), `sharp.cache(false)` and `sharp.concurrency(1)`.
   - Only decoding maps to the seller's codes (`bad_image`, `too_many_pixels`). An encoder failure works on pixels this module produced, so it propagates as an internal error.
   - The line: one render at a time per process. At most 8 uploads wait or render, at most 2 of them from one store; the rest are refused at once (`busy`, "Gambar lain masih diproses"), so a burst cannot hold every upload's bytes or delay other stores without end.
   - Measured on the dev machine through `renderVariants` (one decode, then every width from the decoded pixels): 0.7 to 1.7 s per photo (2.4 s for the worst capped interlaced PNG). The process grows by about 50 MB for a 12 MP JPEG, 100 MB for a rotated 48 MP JPEG, 120 MB for a 50 MP PNG, 140 MB for a 16-bit RGBA 8192 × 8192 PNG that is not interlaced and at most 178 MB for a capped progressive or interlaced file. Rendering every width from the source instead took 4.6 s for the 50 MP PNG.
5. **Dependency.** `sharp` 0.35.5, exact pin: a runtime dependency of `apps/web` (Next keeps it external and resolves it from the app) and a dev dependency of `packages/db` (tests, demo seed). It is loaded with the first upload: the worker, cleanup and migrations import `content.ts` but never load it, and the migrate image (a `--prod` deploy of `packages/db`) does not contain it. The prebuilt `@img/*` packages need no install script, so `allowBuilds: sharp: false` stays; the Alpine web image carries the musl build (`pnpm verify:docker` checks that it loads and encodes).
6. **Existing rows: no backfill.** Nothing is deployed, so no environment holds a media row except local demo data (59 rows in the dev database, all in `demo-*` stores) and e2e data, which is wiped per run. A row from before this decision has no width files and shows no image until `pnpm db:seed:demo --reset`; removing it also unlinks its old original (`removeProductMedia` returns that key too). The restore rehearsal checks every stored file of each row.
7. **Ceilings.** The original is gone, so no width above 1920 px can be produced later without a new upload. The width ladder is part of the stored layout: changing `MEDIA_WIDTHS` needs a re-render of the stored rows (and the ladder in `scripts/db-restore-rehearsal.sh`). Uploads beyond the line's 8 places are refused, not queued. sharp checks its timeout between libvips work units, so it bounds a slow pipeline but not one long decoder call; the pixel caps bound those. The line is per process: two web replicas render two at a time. Files stay on the local `MEDIA_DIR` volume (object storage is still open in T-25). Buyer transfer proofs (T-113) are outside this decision and are still stored as uploaded.

Revisit when: a theme needs images wider than 1920 px or another format (AVIF); sellers meet `busy`, or upload latency shows the per-process line (then a render worker with its own memory limit); object storage replaces `MEDIA_DIR`; or an environment holds media rows from before D-54 that cannot be seeded again (then a one-shot backfill from the originals).

## D-55 — Admin visual foundation: petrol tokens scoped to the admin shell, one sidebar shell (2026-12-16, UI-7, UI-8, UI slice 1, design decisions)

1. **Direction A "Petrol", of three rendered.** The three directions were applied to the same two real screens, the seller overview and the orders table (`docs/evidence/ui-visual/d55-directions.png`): A petrol `#0a6170` with neutral ink, B cobalt `#1f4fbf`, C ink buttons with a turmeric `#d89a00` location marker. A was picked because it is not the signature colour of a large Indonesian marketplace (Tokopedia's green, Shopee's orange, Lazada's navy and pink, Bukalapak's crimson, Blibli's blue). B sits next to the blues of Blibli and Traveloka and is also the default of most generated SaaS dashboards. C's turmeric clashes with the amber warning status, its marker reaches only 2.2:1 on its tint, and ink buttons do not stand out from ink text. A muted dark cyan looks calm next to money (a seller confirming COD orders on a phone) and leaves red, amber and green to status. Colour has three jobs only: the primary action, the current location and status, and status always carries text.
2. **Palette as roles** (admin only; `node scripts/token-contrast.mjs` checks every pair below and exits 1 on a failure; text needs 4.5:1, boundaries, focus and markers 3:1):

   | Role | Token | Seller Admin / Affiliate portal | Owner console | Measured |
   |---|---|---|---|---|
   | Surface (work area, tables, forms) | `--background`, `--card` | `#ffffff` | same | — |
   | Canvas (sidebar frame, grouped panels, table header) | `--canvas` | `#f4f6f6` | `#eef1f5` | text 14.98 / 14.35 |
   | Text | `--foreground` | `#142321` | same | 16.25 on surface |
   | Muted text | `--muted-foreground` | `#566462` | same | 6.19 surface, 5.70 / 5.46 canvas, 5.53 warning tint |
   | Border (dividers only) | `--border` | `#dde3e2` | same | decorative |
   | Control boundary | `--input` | `#7e8c8a` | same | 3.50 surface, 3.22 / 3.09 canvas |
   | Primary action | `--primary` / `--primary-foreground` | `#0a6170` / `#ffffff` | same | 7.10 |
   | Focus | `--ring` (2 px outline, 2 px offset) | `#0a6170` | same; top bar uses its text colour | 7.10 surface, 6.55 / 6.27 canvas |
   | Current location | `--nav-current`, `--nav-current-foreground`, `--nav-marker` | `#e3eff0`, `#0a4e5a`, `#0a6170` | `#e2e7ef`, `#1b2330`, `#1b2330` | label 7.94 / 12.72, marker 6.04 / 12.72 |
   | Top bar | `--shell`, `--shell-foreground`, `--shell-muted` | `#ffffff`, `#142321`, `#566462` | `#1b2330`, `#ffffff`, `#b9c3d0` | 16.25 / 6.19; 15.79 / 8.86 |
   | Success | `--success` on `--success-soft` | `#136c3e` on `#e7f4ec` | same | 5.72 |
   | Warning | `--warning` on `--warning-soft` | `#8a4a00` on `#fdf1da` | same | 6.13 |
   | Error | `--destructive` on `--danger-soft` | `#b3261e` on `#fcebea` | same | 6.54 surface, 5.67 tint |

3. **Type, shape, density, widths.** The system UI stack stays, with no webfont: Android phones (where most sellers work) get Roboto, Apple and Windows get their own faces, and there are no bytes and no licence file to ship. The storefront already uses the same stack. Scale: page title 24 px bold (20 px on narrow screens), section title 16 px semibold, body and table cells 14 px, meta and table headers 12 px in sentence case (no longer uppercase), KPI values 24 px bold with tabular numerals. Radius 8 px (`--radius: 0.5rem`, was 10 px). Rows: sidebar items 36 px (44 px in the drawer, for touch), table header 40 px, top bar 64 px (56 px or more on narrow screens, where it wraps). Widths: the work area is no longer capped at 72rem. Tables may use up to 96rem beside the 16rem sidebar; forms and prose keep their own measure (`max-w-3xl` or less, `max-w-prose`).
4. **Scope.** The tokens sit in `:root:has(.admin-ui)`, so only a document that renders the admin shell gets them, dialogs portalled to `<body>` included. Storefront, landing pages and checkout keep the `:root` values unchanged. The standing proof is `e2e/ui-shell.spec.ts`, which compares the computed root tokens on the home page, a product page and checkout. A one-off pixel comparison of those three pages against an origin/main build found 0 differing pixels at 320 and 1440 px (`docs/evidence/ui-visual/storefront-*-before.png` / `-after.png`, 1440 px). The seller's landing-page preview inside Seller Admin re-applies the storefront values with `.storefront-tokens`. The shared primitives change only where the storefront renders the same either way: the outline button now draws `--input`, which equals `--border` under `:root`.
5. **One shell for the three surfaces** (`AdminShell`). Top bar: the menu button below 64rem, the brand, the store or platform context, tools ("Lapor masalah", outlined), then the account (e-mail from 768 px, and a quiet "Keluar" that shows only its icon below 640 px; its accessible name stays). From 64rem the navigation is a sidebar; below that it is a drawer. The Owner console has a dark top bar, a cooler canvas, an ink location marker and the "Owner console" chip; Seller Admin has a white top bar, a petrol marker and the store name and role. Navigation is still filtered by capability exactly as before, and the UX-22 DOM is kept (the section list first, then the active section's pages), so keyboard order and the existing assertions hold. Ceiling: showing a section's pages directly under it needs that order changed, and with it the `t62` "first list holds the groups" assertion. The drawer is `popover="auto"` on the `<nav>` itself. The browser closes it on Escape or a click outside and returns focus to the menu button, with or without JavaScript (the menu button opens it through `popovertarget`, so no script is needed; `ui-shell.spec.ts` checks this with JavaScript off); with JavaScript it also closes when a link inside it is followed. Without Popover API support the navigation renders as a plain block under the top bar. The drawer is not modal, so the page behind stays reachable. Chrome's navigation-drawer guidance prefers a modal `<dialog>`, but that needs JavaScript (or invoker commands) to open; it is the upgrade path if an inert background is ever required.
6. **Focus.** Admin pages show one 2 px `--ring` outline with a 2 px offset on `:focus-visible`. The rule is unlayered so it beats `outline-none`, and it replaces the 50 % ring, which measured below 3:1. In the top bar the outline takes the bar's text colour. `<main>` after the skip link gets no outline.
7. **Overviews: action first, then numbers.** The Seller, Owner console and Affiliate overviews open with "Perlu tindakan": the COD confirmation queue and the setup checklist; pending approvals, failed jobs and open issue reports; payments waiting for the affiliate's response. A tile is tinted only when there is work in it. The rest uses three different looks, so nothing missing can be read as a number. Zero is a number with a sentence. A failed source is an alert-coloured sentence ("… tidak dapat dibaca. Ini bukan berarti 0."). A source with no overview number yet is a quiet list of links, not a card. Open issue reports show the page name (`issuePageIdentity`) and the count instead of the ARCH-5 code; an unmapped page keeps its code in brackets. No metric or chart was added (UI-7).

Revisit when: the owner replaces the direction (the owner approved Direction A "Petrol" on 2026-12-16, together with D-57), a brand face is chosen (then `next/font/local` for admin surfaces only, licence file included), a dark theme is designed, or the storefront slice defines its own tokens on top of these.

## D-56 — Theme preview before saving: a seller-only route, not a public input (2026-12-16, SC-10, T-10, engineering decisions)

1. **A seller route that draws the home in a chosen theme.** `/seller/settings/preview?theme=responsive|mobile` (ARCH-5 SC-35) renders the store's real home (header, description, collections, first grid page, footer) inside `data-theme=<chosen>`. The settings page links to it from the theme choice. Chosen over a pane inside the settings form (needs client state and a second render path) and over a draft cookie on the storefront (a public input; the storefront must have none).
2. **Same components, no fork.** The shell header and footer left `(shop)/layout.tsx` for `_components/shell.tsx`, and the home body left `(shop)/page.tsx` for `_components/home-view.tsx`; the layout, the page and the preview all use them. Data comes from the same `storeShell` / `homeGrid` / `coverImages`, so the preview shows the catalog a buyer would see, not a mock.
3. **Who and which store.** Owner only (`settings.manage`, the capability that saves the theme). Staff see the same denied note as on `/seller/settings` actions, a signed-out visitor goes to login, a member of another store sees their own store. The store comes from the seller session (`sellerScope`, then the slug of that store); the URL carries only the theme, and an unknown value falls back to the saved theme.
4. **The public storefront reads no preview input.** The shop layout renders `store.theme` from the database and nothing else. A negative e2e sends `?theme=`, `?preview=`, cookies and headers to `/s/<slug>`; the mutation M2 (layout reads a header) fails it.
5. **Nothing in the preview can be used.** The frame is `inert`: links, the search box, the cart link and checkout are not focusable or clickable, so a seller cannot check out as a buyer from it. The page is `noindex, nofollow`, is linked only from `/seller/settings`, and is not in any sitemap or public nav.
6. **Known limits.** It previews the saved profile (name, description) with the chosen theme, not unsaved edits to those fields. It draws the home only, not product or collection pages; the container queries follow the frame's width inside the admin shell, so the responsive theme at a 320 px viewport shows its narrow layout, as it does for a buyer. Upgrade path: a preview route per page type, or an unsaved-form draft stored server-side with an expiry.

## D-57 — Public Bukalaris pages: the D-55 values under `.brand-ui`, one auth layout (2026-12-16, UI-1, UI-3, UI-8, WEB-01, AU-01 to AU-06, UI slice 2, design decisions)

D-56 is taken by PR #67.

1. **Scope.** `BrandShell` (`apps/web/src/components/brand-shell.tsx`) renders `.brand-ui` on the platform home `/` (WEB-01) and, through `(identity)/layout.tsx`, on every identity page: AU-01 sign-in with its TOTP and backup-code steps, AU-02 recovery and reset, AU-04 invitations, AU-05 account security, AU-06 support recovery. `globals.css` adds `:root:has(.brand-ui)` to the D-55 block and to the focus rule, so these pages get the Seller Admin values exactly (petrol primary, canvas, ink text, control boundary, focus ring) and the 2 px focus outline. No colour was added. The one new pair, the wordmark (`--primary` on `--canvas`), measures 6.55:1. `scripts/token-contrast.mjs` checks it and exits 1 if `.brand-ui` stops sharing the D-55 block.
2. **Why this scope.**
   - These pages belong to Bukalaris, not to a seller (UI-1): sign-in, invitations and recovery are platform security messaging.
   - A separate public palette would be a second brand to keep in step. With the same values, sign-in looks like the product the seller lands in.
   - The mechanism is the one D-55 already proved: a seller's storefront, landing page or checkout never renders the class, so it never gets the values. The proof is `e2e/ui-public.spec.ts`, which reads the root tokens on seven public pages and on the storefront home, a product page and checkout, plus a one-off pixel comparison of the storefront home and checkout against a build of PR #70 (BUILD-LOG).
   - The scope is a class on the rendered frame rather than a URL list: `/` sits in `(platform)` and the identity pages in `(identity)`, and either can move host without the scope changing.
3. **Layout.**
   - A text wordmark "Bukalaris" in petrol, with no image or logo file. It is not a link, because on the seller and owner hosts `/` is the console, not the home.
   - One card, at most 28rem wide, with 20 px padding on narrow screens and 32 px from 640 px. Its first element is the page's `<h1>`; the sign-in title was a `<div>` before.
   - A footer with the brand line "bukalaris.com | Buka toko langsung laris" (docs/10).
   - The account-only layout was removed; its card moved into the identity layout.
4. **States and fields.**
   - Errors and results go through `Notice`. The client forms use `NoticeMessage` (`components/notice-message.tsx`), which has the same markup and no server imports. `Notice` now renders through it and its DOM is unchanged.
   - `autocomplete` tokens:
     - The sign-in identifier is `username`, which pairs with `current-password` for password managers; the field stays `type="email"`.
     - Recovery uses `email`, new passwords `new-password`, and TOTP and backup codes `one-time-code`.
     - The read-only e-mail on the invitation form is `username`, so a password manager saves the new credential under it. That field has no `name` and is not submitted.
   - Paste is never blocked (WCAG 2.2 SC 3.3.8). Every target is at least 24 × 24 px, and the pages reflow at 320 px.
   - The recovery link on the sign-in page already existed and was kept.
5. **WEB-01.**
   - The page shows the name in the header, the tagline as `<h1>`, two sentences and one "Masuk" link.
   - The sentences come from `docs/02-PRD.md`: line 8 (market Indonesia), lines 53–54 (what a seller sets up and manages) and line 34 (D-27: buyer money and COD go to the seller; Bukalaris holds no seller money and earns the subscription only).
   - "Masuk" goes to the Seller Admin `${APP_ORIGIN}/login`, because the apex serves no `/login` (DOM-5). The page is `force-dynamic` so that a build never bakes in an origin.
   - No numbers, prices, testimonials, other logos, images or gradient. It is still not a marketing site (D-2).

Revisit when: the owner replaces the look (the owner approved it on 2026-12-16, together with D-55), a logo is drawn, a marketing site is planned (D-2), or self-service sign-up opens (the home then needs a second way in).

## D-58 — The proxy reports repeated cookie names; pages and actions can no longer see them (2026-12-16)

Decision: `src/proxy.ts` reads the raw `cookie` header and passes the names that occur more than once in `x-bl-duplicate-cookies`. A list that arrives with the request is kept and the proxy adds the names it finds (`duplicateCookieList` in `lib/host-header.ts`). The T82 checks in `lib/auth-csrf.ts` treat a session, pending-MFA or cart cookie as ambiguous if it is in that list or repeated in the header they read.

Why: on Next 16.5.1 the `cookie` header that pages and server actions read from `headers()` no longer repeats a name. A server action with two copies of the session cookie was accepted; T82 caught it in CI (T-130).
- Route handlers still receive the raw header.
- The cause, found by the independent review and checked in the installed code:
  - When anything reads the request cookies, Next merges them with the cookies the proxy sets, keyed by name, and writes the result back to the request's `cookie` header. Our proxy sets the request-id cookie on most responses.
  - 16.5.1 reads draft mode before every action (`executeActionAndPrepareForRender` in `action-handler.js`), and that read builds the cookies first. 16.4.5 read it only after the action.
  - Pages were already exposed in 16.4.5 whenever a `cookies()` call ran before the check. The list covers them too.
- Internal hops. Next re-enters the app for a redirect render or a forwarded action, with a cookie header rebuilt from the merged cookies.
  - In production the proxy refuses these hops with 421, because their Host is the listener (DOM-5).
  - In one-host path mode they run. They keep the first pass's list, because an inbound list is kept (review finding, 2026-12-16).

Ceiling: the list exists only for requests that pass the proxy. Its matcher skips only `_next/static`, `_next/image` and `favicon.ico`, none of which reach these checks. A list sent by the client can only add names, so it can only refuse that client's own request.

## D-59 — No trusted devices: every sign-in of an account with MFA asks for a code (2026-12-16, AU-05, IAM-9, T-129, owner decision)

Decision (owner, 2026-12-16): the 30-day "trusted device" of Better Auth's two-factor plugin is off for every surface. The `before` hook in `lib/auth.ts` refuses a request whose body carries `trustDevice` with 400 `TRUST_DEVICE_DISABLED`.

Why:
- With the flag, sellers and affiliates skipped the code for 30 days on that browser.
- Operators gained nothing from it: D-21 sends a session without a verified code back to `/login`, which only made a loop.
- Our forms never sent it, so nobody loses a feature they used.

Ceiling: the refusal reads the parsed body, so it covers `/two-factor/verify-totp`, `/verify-backup-code` and `/verify-otp` alike. If a later Better Auth version reads trust from somewhere else (a query or a header), the trust cookie would need its own guard. The upgrade notes are the place to check this.

Renewal (independent review, 2026-12-16): at sign-in Better Auth also renews an existing trust cookie without reading the body (`plugins/two-factor/index.mjs`), and skips the code while the cookie's `trust-device-*` row in `verification` exists. No such row can be created any more. Migration 0037 deletes any row a database already holds, and an older dump that is restored runs 0037 again at its next migration.

Changes or refines: [ADR-0004](adr/ADR-0004-operator-auth-better-auth.md) (noted there on 2026-12-31).

## D-60 — Second-factor codes on a signed-in session: one budget per user over HTTP; enrolment ends the other sessions on the server (2026-12-16, AU-05, IAM-9, T-128, engineering decision)

Decision:
- **One budget per user over HTTP.** The auth `before` hook counts every code checked over HTTP on a signed-in session (`/two-factor/verify-totp`, `/verify-backup-code`, `/verify-otp`) against `mfa-verify:<userId>` on the shared Postgres counter: 5 per 300 s, from any client address (`RL-MFA-VERIFY`).
  - A code over the budget gets 429 `MFA_ATTEMPTS_EXCEEDED` before it is read.
  - A correct code gives its slot back (`refundHit` in the `after` hook), so enrolment and step-up by the account's owner do not run out.
- **What is not counted here.**
  - The sign-in code step has no session yet. Better Auth 1.7.30 limits each challenge there to 5 attempts and locks the account after 10 consecutive failures.
  - Server actions that call `auth.api` without a request keep their own per-user budgets and are not counted here: `RL-MFA-MANAGE` (5 / 300 s), the seller step-up (`stepup:user`, 5 / 900 s) and `RL-AFF-STEPUP` (5 / 300 s).
- **Enrolment ends the other sessions on the server.** Enrolment replaces the session (Better Auth `replaceSession`). The `after` hook then deletes every other session row of the user in one statement (`endOtherSessions`), expired rows included.
  - It does not go through Better Auth's `listSessions`, which returns at most 100 rows. On an account with more rows than that, the newest sessions could be left open (independent review).
  - It does not depend on an HTTP request.
  - The enrolment page's own `/revoke-other-sessions` request is narrower: Better Auth ends only live sessions among at most 100 listed rows.
- **A server action never completes an enrolment.**
  - A code checked without an HTTP request is refused with `MFA_NOT_ENABLED` while the user's second factor is not on. This covers the seller and affiliate step-ups and the AU-05 manage actions.
  - Without the refusal, Better Auth would complete a pending enrolment and replace the session under the running action (independent re-review).
  - The step-up then shows its own message ("… verifikasi dua langkah belum aktif …"). Enrolment stays on the security page.

Why:
- On a signed-in session Better Auth applies no attempt limit of its own; the only limit was the per-address rule (3 per 10 s). Someone holding a session from before enrolment could guess codes from many addresses.
- The revoke at enrolment ran only in the browser, so a tab closed too early left the older sessions open (found by the review of the better-auth 1.7.30 upgrade).

Ceiling:
- A fixed window, as `RL-LOGIN` (D-26): up to twice the limit across a window boundary.
- The budgets add up. A user's codes in 5 minutes are bounded by the sum of the budgets on the paths open to them, not by 5.
- Someone who already holds the user's session can use up the budget and keep the user from enrolling or stepping up for up to 5 minutes.
- If the counter fails, the request fails. If the session lookup in the hook fails, that one request is not counted; the endpoint then reads the session again.
- A double submit of the enrolment code can end the session the browser keeps: each request deletes the other's new session. The user then signs in again.

Revisit when: Better Auth adds an attempt limit for codes on a signed-in session, a step-up flow moves to the HTTP routes, or the server actions' code checks should share this budget (count them in the same hook).

Changes or refines: [ADR-0004](adr/ADR-0004-operator-auth-better-auth.md) (noted there on 2026-12-31).

## D-61 — Production boot guard for secrets: required per process, one secret per purpose, no placeholders outside loopback (2026-12-16, SEC-22, T-131, engineering decision)

Decision:
- `assertProductionSecrets(role)` (`packages/db/src/platform/boot-secrets.ts`) runs when a production web server or worker starts. It throws one error that names every problem and never a value.
- **What a failed check does.**
  - The worker exits non-zero before it claims a job.
  - The web server is not exited. Next keeps the failed `register()`, so the server stays up, answers every request with 500 (`/api/health` included), and its health check fails. This is the T-126 behaviour, tested by `host-mode-t126-order-link`.
- **Required per process.** These are the secrets the core paths cannot serve without.
  - Web: `BETTER_AUTH_SECRET`, `ORDER_LINK_SECRET`, `AUTOLARIS_CALLBACK_SECRET`, `ACCOUNT_SEARCH_FINGERPRINT_KEY`, `KEYRING_BUYER_FINGERPRINT`, `KEYRING_SHIPPING_CREDENTIALS`, `KEYRING_PAYMENT_CREDENTIALS`, `INTEGRATION_TOKEN_KEY`.
  - Worker: `ORDER_LINK_SECRET`, `AUTOLARIS_CALLBACK_SECRET`, `KEYRING_SHIPPING_CREDENTIALS`, `KEYRING_PAYMENT_CREDENTIALS`, `INTEGRATION_TOKEN_KEY`. No worker job reads the buyer fingerprint ring.
  - `INTEGRATION_TOKEN_KEY` is required in both, as DEPLOY-COOLIFY already listed it: the web server seals the ad server tokens and the worker opens them.
  - Optional features still fail closed at use when their secret is absent:
    - `KEYRING_CHECKOUT_RESUME` (resume links);
    - `KEYRING_TAX_IDENTITY` and `IDENTITY_FINGERPRINT_KEY` (the dormant tax identity);
    - `AUTH_SECRET_<SURFACE>`, which is derived from `BETTER_AUTH_SECRET` when unset.
- **The secrets the guard lists are checked when set.** These are the required ones, the optional ones above, and `KEYRING_INTEGRATION_TOKENS`.
  - Text secrets need at least 32 characters.
  - Keys and rings go through the validators their features use (`tokenKey`, `buyerFingerprintKeyring`, `credentialKeyring`, `resumeKeyring`, `taxKeyring`, `fingerprintKey`), with those validators' own purpose rules. A failure is reported by one of the validators' eleven known codes, or as `invalid`, never by its message.
  - Not checked here: provider keys such as `MENGANTAR_API_KEY`, the database passwords, and `BETTER_AUTH_SECRETS`, which `apps/web/src/lib/auth.ts` refuses on its own.
- **One secret, one purpose.** No two variables may hold the same secret.
  - Each value is compared as text and, when it reads as 32 bytes, as those bytes. Hex is read in either case and base64 in either alphabet. Surrounding whitespace is ignored in both forms.
  - Ring entries are compared by their keys.
  - One exception: an entry of `KEYRING_INTEGRATION_TOKENS` may repeat `INTEGRATION_TOKEN_KEY`. This is the documented migration to that ring.
- **Placeholders.** Outside the loopback harness, a value is refused when it carries a marker word of the committed development, test, CI or smoke-test values: `placeholder`, `not-a-secret`, `not-a-real-secret`, `change-me`, `example`, or `dev-only`, `test-only`, `e2e-only`, `ci-only`, `verify-only`.
- **The loopback harness** is `loopbackHarness` (`packages/db/src/platform/mail-transport.ts`). Local mail and `PROVIDER_CHECK_FAKE` use the same function. It needs three things:
  - `PLATFORM_ORIGIN` or `BETTER_AUTH_URL` is set;
  - every surface origin is on a loopback host;
  - both host roots are `localhost` or under it.
  Before the T-131 review the harness checked only the origins. An unset origin defaults to localhost, so a server with public roots and unset origins counted as local.
- `ACCOUNT_SEARCH_FINGERPRINT_KEY` no longer falls back to `BETTER_AUTH_SECRET`. Outside production, without the key, the audit row records `unkeyed`.

Why:
- SEC-22 asks production processes to fail closed at start.
- Before T-131 only the presence of `ORDER_LINK_SECRET` and the length of `BETTER_AUTH_SECRET` were checked at start. Every other secret failed at its first use, and the account-search key silently reused the auth secret.

Ceiling:
- Placeholders are found by marker words: a placeholder without one passes.
- `.env.example` was neither changed nor read here. Its values should carry a marker word; the owner has not confirmed this yet.
- The length is checked, not the entropy: a 32-character text with little entropy passes.
- The loopback exemption trusts configuration. A deployment that sets loopback origins and loopback roots counts as local. It answers only a loopback Host, but any client that reaches its port directly, or through a proxy that rewrites Host, can send one.
- The web server answers 500 instead of exiting. The SEC-22 test asks for a non-zero exit: the worker meets it, and the web server meets its intent, since nothing is served.
- Rotation and the `integration_tokens` key ring remain open (SEC-22).

Revisit when: the `integration_tokens` ring lands, a new secret is introduced (add it to the lists in `boot-secrets.ts`), an optional feature becomes a core path, or T-15 wires custom-domain routing (`customDomainStore`), which serves hosts outside the roots.

Amended by D-63 (2026-12-16, T-133): the `integration_tokens` ring landed. Web and worker require `KEYRING_INTEGRATION_TOKENS` instead of `INTEGRATION_TOKEN_KEY`, which is now the ring's legacy key and is checked only when set. `integration_key_unavailable` and `integration_key_purpose_reused` join the known validator codes.

Amended by D-79 and D-81 (2026-12-23): `AUTOLARIS_CALLBACK_SECRET` and `KEYRING_PAYMENT_CREDENTIALS` are required only while `PAYMENT_GATEWAY=autolaris`, and `KEYRING_CHECKOUT_RESUME` is required by the start-up configuration check (T-160), not by this guard.

## D-62 — Rate-limit keys hold no client address: keyed fingerprints for the `:ip:` dimension, the sign-in limiter and affiliate sign-up (2026-12-16, PRIV-1, T-132, engineering decision)

Decision:
- `hit`, `peekHits` and `refundHit` (`packages/db/src/platform/rate-limit.ts`) store each key through `storedKey`.
  - Callers still pass `<scope>:ip:<address>`. The table holds `<scope>:ip:<key id>.<hmac>`. An `ip:` dimension at the start of a key counts too.
  - The HMAC is `buyerFingerprint("rate.client_ip", "ip", <scope> NUL <address>)`: the current key of `KEYRING_BUYER_FINGERPRINT`, with the purpose and the kind in the HMAC input (T-57).
  - The scope is part of the input, so one client gets unrelated fingerprints in different limiters and stores. A reader of the table cannot link them.
  - Every limiter that counts per address already used the `:ip:` dimension, except the Storefront API bad-token key. That key is now `sfapi:badtoken:ip:<address>`.
- The sign-in limiter (`authRateLimitStorage`, D-26) stores `auth:<surface>:<key id>.<hmac>` of Better Auth's `<ip>|<path>`, purpose `rate.auth_client`. It no longer stores an unkeyed SHA-256.
- Affiliate sign-up keys its e-mail dimension with `buyerFingerprint("rate.aff_signup_email", "email", …)`, and its address through `storedKey`. The unkeyed SHA-256 prefix is gone.
- The ring is the buyer-fingerprint ring for two reasons:
  - T-57 already keys the phone dimensions of the same counters with it.
  - The web server requires it at start (D-61).
  A purpose label separates each use, and no new secret is added.

Why:
- PRIV-1 and 16-OBSERVABILITY "Shared limiter" say that a key never holds a raw phone number, e-mail address or IP.
- An unkeyed SHA-256 of an IPv4 address, with or without a known path, can be reversed by enumerating the 2^32 addresses. A keyed HMAC cannot be reversed without the key, which lives outside the database.

Ceiling:
- A key rotation starts new counters. The stored key carries the key id, so fingerprints under the new key miss the old windows. A window lasts at most a day and older rows are swept, so a rotation can reset the budgets once. Accepted.
- Rows written before T-132 keep the raw address until the daily sweep removes them. Nothing is deployed, so no deployed data holds them.
- The rule depends on a convention: an address goes only in the `:ip:` dimension. A future limiter that puts an address elsewhere in its key would store it raw. The module comment states the rule; no code enforces it.
- Without `KEYRING_BUYER_FINGERPRINT`, a `hit` on an `:ip:` key throws `buyer_key_unavailable`.
  - In production the web server serves nothing without the ring (D-61).
  - Outside production, Next fills `x-forwarded-for` from the socket. So every path that counts per address needs the ring: referral clicks, digital-grant pages, cart actions, signals, the Storefront API and affiliate apply. Before T-132 only checkout and vouchers needed it.
  - Without the ring those paths answer 500. The doc-16 policy says browsing and checkout reads fail open. That matches how a counter-store failure behaves today: per-bucket failure behaviour is T-90.
  - Amended by D-81 (2026-12-23, T-90): a failing counter store now has a class per bucket. A missing ring is still its own error and is never treated as a store failure.
  - The vitest and e2e configurations set the ring. A development `.env` must set it too; `.env.example` was not read here.
- `storedKey` is not idempotent. Callers pass the key as they build it, never a key read back from the table.
- `refundStepUpAttempt` (`ledger/stepup.ts`, called only by a test) still refunds with its own SQL. Its `stepup:*` keys hold no address.
- Addresses are not canonicalized. This predates T-132:
  - an upper-case and a lower-case IPv6 address count separately;
  - so do an IPv4-mapped IPv6 address and its IPv4 form, and an address with a port;
  - an IPv6 client can rotate within its /64.
  `storedKey` is now the one place where they could be normalized.

Revisit when: a limiter needs an address outside the `:ip:` dimension, or the buyer-fingerprint ring is split by purpose.

## D-63 — Meta and TikTok server tokens on a key ring; re-seal jobs that never strand a value (2026-12-16, SEC-22, T-133, engineering decision)

Decision:
- `KEYRING_INTEGRATION_TOKENS` is the ring of the Meta and TikTok server tokens. It is purpose `integration_tokens` of the shared ring parser (`credentialKeyring`, `packages/db/src/shipping/credentials.ts`): format, duplicate ids and other purposes' keys are checked like the shipping and payment rings.
  - The envelope is `v2.<key id>.<iv>.<ct>.<tag>` in `signal_destination.token_ciphertext`. The key id is in the envelope, not in a new column, so the table is unchanged. The additional data stays `<store id>:<provider>`.
  - The first entry seals; every entry opens. An unknown key id, a missing ring, an IV that is not 12 bytes or a tampered envelope is `token_unreadable`. A `v2` id never falls back to the legacy key, and a `v1` token never to a ring key.
  - A token sealed before T-133 (`v1.<iv>.<ct>.<tag>`, no key id) opens with `INTEGRATION_TOKEN_KEY` while that is set. That key no longer seals anything.
  - The ring may repeat `INTEGRATION_TOKEN_KEY`, its own legacy key: one purpose (D-61). Any other purpose's key is refused.
- JOB-40, the hourly `integration.tokens.reseal` (`storefront/jobs.ts`, loaded by the worker only), moves every token that is not under the first ring key to it, `v1` tokens included. Migration 0038 allows the platform job kind and grants the platform role `UPDATE (token_ciphertext)` on `signal_destination`, the one column the job writes (also in the isolation registry and the T-59 contract).
- JOB-23 also re-seals the Webhook Secrets (`resealWebhookSecrets`, `shipping/sync.ts`), with the additional data they were sealed with.
- A seller's Mengantar key fingerprint is keyed by the current ring key (T-104), so it changes when JOB-23 re-seals the key. In the same transaction:
  - the Webhook Secret and dedicated-account bindings in `store_shipping_sync` move with it, only in the store re-sealed and only where they name the key being re-sealed (a binding to an earlier key stays unbound);
  - the pickup registration, which `provider_account_guard` drops on any fingerprint change, is put back: the provider account is the same.
- `setWebhookSecret` and `confirmDedicatedAccount` share-lock the account row while they bind to its fingerprint. A binding written during a re-seal therefore names the fingerprint the account has when it commits; a confirmation that read the fingerprint before the re-seal fails as a conflict and the seller confirms again.
- The four sweeps (two in JOB-23, JOB-25, JOB-40) share `resealSweep` (`shipping/credentials.ts`).
  - A row's own failure is skipped, its code logged (`*.reseal_skipped`, never a message or a value), and the sweep goes on past it. That is a value that does not open under the key it names, or a write the database refuses for this row (SQLSTATE class 22, 23, 40 or P0, `resealRowFailure`).
  - A key the server lacks for a row (removed too early, or `INTEGRATION_TOKEN_KEY` unset or malformed while a `v1` token remains; `resealKeyMissing`) is logged the same way and passed, and the sweep fails the job once it has walked the other rows. A row under a removed key holds back no row under another key, and the failure still shows each hour.
  - Any other failure fails the job at once, which the job system retries: a lost connection, a missing grant, a read-only database. Such a failure hits every row the same way.
  - JOB-23 runs its Webhook Secret sweep even when the account sweep fails, then fails: with the Webhook Secret sweep's error when that sweep fails too, otherwise with the account sweep's (`resealShippingKeys`).
  - The failure is caught outside the transaction: postgres.js rejects a transaction with any query error raised in it, even one the code caught. The limit counts moved rows only.
  - Before T-133 the shipping sweep threw at the first row that did not open, so the rows after it never moved.
- The boot guard requires `KEYRING_INTEGRATION_TOKENS` for web and worker. It checks `INTEGRATION_TOKEN_KEY` only when set (amends D-61).

Why:
- SEC-22: sealed values carry a key version, the ring decrypts with every listed version, and a re-seal job rotates stored values, so a rotation never makes a stored token unreadable. Before T-133, rotating `INTEGRATION_TOKEN_KEY` made every stored Meta and TikTok token unreadable.
- The shipping re-seal had two defects that a rotation would have exposed:
  - The bindings still named the old fingerprint after the re-seal. Every seller-owned store's Webhook Secret then stopped verifying (401), and its dedicated-account confirmation stopped showing.
  - The Webhook Secrets themselves were never re-sealed, so the old shipping key could never be removed.
- The separate review of the first draft found two more:
  - Under the narrowed T-59 grants the platform role could not lock or update `signal_destination`, so JOB-40 would have failed on every run.
  - The fingerprint change cleared every seller-owned store's pickup registration through `provider_account_guard`, so after a rotation checkout refused physical orders until each seller saved the pickup address again.
- The third review found that a key the server lacks stopped the sweep at the first row that names it: the rows after it never moved, even under a key the server has, and JOB-23 never reached its Webhook Secret sweep.
- The second review found that every failure after a row was taken counted as that row's skip. A failure that hits every row (a key removed too early, a missing grant, a read-only database) would have walked all of them each hour, one transaction and one warn line per row, while the job reported success.

Ceiling:
- The token's key id is in the envelope text. The re-seal query compares `split_part` of that text, not an indexed column. The table holds one row per store and provider. Accepted.
- A value that does not open stays as it is and is tried again each hour: each run spends one transaction on it and logs it. For a token, the delivery fails with "Token tersimpan tidak terbaca" and the seller enters the token again (SC-23). A Mengantar key is entered again on SC-32, a Webhook Secret on SC-34.
- A key the server lacks is tried on every attempt for every row that names it, one transaction and one warn line per row: the job system retries the failed job with backoff (from 5 s, doubling to 15 minutes, ten attempts, about 40 minutes), and the next hourly run starts again, until the key is back (the offline backup keeps it) or the seller enters the value again. Skipping, within a run, the rows of a key already found missing would save that work; not done here.
- Wrong key bytes under a listed key id are not a missing key: every value under that id is skipped as unreadable each hour, and the job succeeds. Many skips under one key id in one run point to the key, not to the sellers' values; DEPLOY-COOLIFY and the RUNBOOK say to compare it with the offline backup before any seller is asked to enter a value again. The warn line names the store and the code, not the key id: the key id is in the rows (`store_shipping_account.key_id`, `store_shipping_sync.webhook_key_id`, `store_payment_account.key_id`, the `v2.<key id>.` prefix of `signal_destination.token_ciphertext`). A check value sealed per key id would catch it at boot; not done here.
- The fingerprint is keyed by the ring key, so every rotation rewrites what names it. A stable per-purpose fingerprint key would remove that coupling; not done here. Until JOB-23 has moved a seller's key, `saveProviderKey` compares a fingerprint taken under the new key with the stored one. Since T-134 a seller who saves the same key again in that window keeps the stored envelope and fingerprint, so the pickup registration, the dedicated-account confirmation and the Webhook Secret stay bound, and JOB-23 moves them together. The fingerprint decides first; when it differs, the stored key is opened and compared in constant time. A stored key that does not open here (its ring key is gone, or its envelope does not open) is not the same key, and saving it again starts over as before; a database failure while it is opened fails the save instead. AutoLaris keys follow the same rule, and JOB-25 moves them.
- The pickup registration time put back comes from a JavaScript `Date`, so it loses its sub-millisecond digits. Nothing compares it.
- The legacy `v1` path (the `legacy` branch of `openToken`, `INTEGRATION_TOKEN_KEY` in the boot guard) stays until every deployed database has no `v1.` token (the RUNBOOK check). Nothing is deployed yet, so no deployed database holds one; the path exists for development databases and for the documented migration.
- `webhook_sealed_at` keeps the time the seller set the secret. An account's `sealed_at` changes on re-seal, as before.
- `.env.example` was not read or changed here. It should gain `KEYRING_INTEGRATION_TOKENS` with a marker word, as D-61 notes for the other secrets. Until a developer's `.env` sets it, saving a token in development shows the "not set" message, and existing `v1` tokens still open with `INTEGRATION_TOKEN_KEY`.

Revisit when: another sealed field joins `signal_destination`, a report needs the token key id as a column, the payment ring gains a binding like the shipping one, a fingerprint must survive a rotation unchanged, or production has no `v1.` token left (remove the legacy path).

## D-64 — The order transaction share-locks the cart's products before its stock updates (2026-12-16, T-52 follow-up, G5, engineering decision)

Decision:
- `placeOrder` reads the cart's lines with `FOR SHARE OF product` (`cartLines(..., lock = true)`, `packages/db/src/seller/commerce/checkout.ts`).
  - The lock is taken in the statement that reads the product's status, so the status the order checks is the status it commits with. A change committed first is seen, and the order is refused as "no longer sold", as before.
  - From then until the order commits, a product edit (archive, retitle, kind change, feed attributes, digital access content) waits for the order.
  - So `affiliate_line_rate` reads the same product at the plan and at the record. An archive between them no longer fails the order.
- That wait is bounded. Every exclusive product lock of a seller write goes through `lockProduct` (`catalog.ts`): the lock statement runs under `statement_timeout` 5 s, then the write is refused with `busy` ("Produk ini sedang dipesan pembeli…").
  - PostgreSQL grants a new shared lock past a waiting `FOR UPDATE`, so orders that overlap (a flash sale) could otherwise keep a save waiting, and its connection held, for as long as they keep coming.
  - `lock_timeout`, which D-50 uses for its advisory lock, would not bound this: it counts each wait apart, and the save waits for one order after another.
- No migration: `affiliate_line_rate` keeps its locks. The product is already locked when it runs.

Deadlock review (the lock order):
- The order transaction locks in this order:
  1. the store row, shared;
  2. the cart's products, shared (D-64);
  3. promotion rows;
  4. the order row;
  5. its variants, for the stock updates, in ascending variant id;
  6. the eligibility lock (D-50), with the chosen code or link, the affiliate and the membership;
  7. the seller policy, then each product's offer, shared and in ascending product id.
- Seller and worker writers:
  - Product edit (`updateProduct`): the product for update. On a kind change, then its variants. The update fires `affiliate_product_touch`, which updates its offer.
  - Feed attributes (`updateProductFeedAttributes`): the product for update only.
  - Digital access content (`addAccessLink`, `reorderAccessLink`, `removeAccessLink`, `saveAccessNote`): the product for update, first; `product_access_guard` locks it again inside its trigger, which then waits for nothing.
  - Variant edit (`updateVariant`): the product shared, then the variant for update. Since T-139 (D-67) a price change leaves a touch job instead of updating the offer, so the edit no longer waits for orders that hold that offer shared (step 7).
  - `addVariant` and `duplicateProduct`: the product shared, which never waits for an order. A new variant fires `affiliate_variant_insert_touch`, which since T-139 leaves the same job.
  - Offer writers: the offer, waiting at most 5 s for orders since T-139 (D-67), then answering busy. Creating an offer also locks the seller policy for update. Creating an offer, a media row or a flash-sale item key-share-locks the product through its foreign key, which does not conflict with the order's shared lock. Every media write fires `affiliate_media_touch`, which since T-139 leaves the same job.
  - The touch job (`affiliate.offer.stock`, JOB-20): the offer, after the order or the seller's save committed, and never waiting. It skips an offer an order holds and tries again 30 s later (D-67).
- Why there is no cycle:
  - Each writer that locks a product exclusively locks it first. Either it waits for the order at the product, or it holds the product before the order reaches it. In that second case the order holds only the store row, shared, which no product writer needs exclusively.
  - The variant edit takes the product shared, which does not conflict with the order's shared lock. It takes the product before its variant, so a kind change, which holds the product and then locks its variants, either waits for the edit or makes it wait, never both.
  - PostgreSQL grants a shared lock on a row that only shared locks hold without queuing it behind a waiting exclusive request. So an archive that waits for the order does not chain a variant edit behind it.
  - The tests show this rather than assume it. One also pins the strength: a bare `UPDATE` of the product, with no lock taken first, waits for the order, which a key-share lock would not make it do.
- The rejected alternative: the product lock inside `affiliate_line_rate`.
  - It would come after the stock updates. A kind change holds the product and waits for the variants, so it would deadlock with an order that holds a variant and waits for the product.
  - When the product is already archived, its row does not match, so the function would not lock it at all.

Why:
- The same failure class as D-50: anything the plan reads must not change before the record. The product row was the one unlocked input of `affiliate_line_rate`:
  - the store row is shared from the start;
  - the seller policy and an existing offer are shared by the plan;
  - a new offer waits for the policy;
  - the programme bounds are written only by migrations.
- The separate review found the first draft's ceiling wrong. It said a product edit waits at most one order's bounds. Overlapping orders keep the shared lock with no gap, so an archive during a flash sale could wait without end while the seller's repeated saves each held a connection. The bound above replaces that claim.
- A second review found the first bound per wait: `lock_timeout` started again at each order the save waited for, so overlapping orders that each held the product less than 5 s still held the save without end. The bound is now on the statement. A test holds two overlapping orders for 3 s each and the save is refused at 5 s.

Ceiling:
- A product save made while an order for that product is in flight waits up to 5 s, then answers `busy`; during a flash sale the seller may need to save again after the burst. Accepted: the save is interactive, and the order must not wait for it.
- Until the follow-up of 2026-12-16 (`task/variant-lock-order`), `updateVariant` locked its variant before the product, so a variant edit and a kind change of one product made at the same moment could deadlock (PostgreSQL aborted one). It now takes the product first, shared, as the order does; a test holds a kind change between its product and variant locks.
- Since then a variant edit holds the product shared while it waits for its variant (behind `adjustStock`, or a cart add's key-share lock on the variant), so a `lockProduct` save in that moment waits for it too; the 5 s bound covers that wait like any other.
- Writes that touch a product's affiliate offer waited, with no bound, for orders that hold that offer shared: a new variant, a price edit and every media write (`affiliate_product_touch`, migration 0016). This predates D-64 and forms no cycle with the order; the second review traced it. During a flash sale on a product with an affiliate offer such a save could wait for as long as the orders kept coming. Closed by T-139 (D-67): those writes leave the touch job, which never waits for an order either, and the offer's own writers answer busy after 5 s.
- A future writer that locks a variant or an offer exclusively and then the product exclusively would close a cycle with the order. Any new product writer must lock the product first. This file and the `cartLines` comment state the rule. A test scans the TypeScript sources and the migrations for the forms a product lock or write takes: Drizzle selects of `product` locked `for update` (`select`, `selectDistinct`, `selectDistinctOn`), updates and deletes of the product tables, an upsert into `product`, raw SQL that updates, deletes or locks `product` (with or without its schema, or as `${product}`), and SQL functions that do (any header case, quoted or unqualified names, every dollar-quote tag). A new one fails it until its place in this lock order is decided. The scan is textual: a form it does not know, or a `lockProduct` call in a branch, passes it, so a new product writer still needs this review.
- `lockProduct` covers the lock statement only and puts the transaction's own `statement_timeout` back after it (a role or session may set one). SQLSTATE 57014 is also the code of a query an operator cancels (`pg_cancel_backend`); the seller then reads it as busy and saves again. Accepted.
- The programme bounds (`affiliate_policy.min_rate_bps`, `max_rate_bps`) are not locked by the order. A runtime writer of them must take the eligibility lock of every store first, or accept failed orders.

Revisit when: a product writer locks its variants or its offer before the product, a product writer is added outside `lockProduct`, or the programme bounds get a runtime writer.

## D-65 — Buyer surfaces: neutral tokens that pass WCAG; the store's name leads checkout and the order pages (2026-12-16, UI-1, UI-3, UI-8, UI-9, UI-10, UI slice 3a, design decisions)

Decision:
1. **Tokens.** The buyer surfaces keep the neutral values of `:root, .storefront-tokens`: the storefront, landing pages, checkout with its confirmation, and the signed order-status page. A seller's brand is not a platform colour, and D-55 and D-57 keep the petrol values off these pages. The values that measured below WCAG are raised; nothing else changes. `node scripts/token-contrast.mjs` now checks the buyer block as well.

   | Role | Was | Now | Measured now |
   |---|---|---|---|
   | Control boundary `--input` | `#e5e5e5`, 1.26:1 on white | `#858585` | 3.69 white, 3.57 checkout canvas, 3.38 `--muted` |
   | Focus `--ring` | `#a1a1a1` at 50 % (1.54:1) | `#171717`, a 2 px outline | 17.93 white, 17.32 canvas |
   | Muted text `--muted-foreground` | `#737373`, 4.35:1 on `--muted` | `#666666` | 5.74 white, 5.55 canvas, 5.27 `--muted` |
   | Error `--destructive` | `#e7000b`, 4.01:1 on its 10 % tint | `#c10007` | 6.42 white, 5.35 tint |

   The block is written in hex instead of oklch, with the same colours as before, so the script can measure it; the old ratios above are the script's, on those hex values. Each old value, put back once, makes the script exit 1.
2. **Focus and choices.** The 2 px outline of D-55 §6 also applies under `.buyer-ui`, in ink. `.buyer-ui` is set on the storefront shell and on the buyer frame. Radios and checkboxes use the ink action colour (`accent-color`) instead of the browser's blue. Landing pages keep their own accent focus (`lp.css`).
3. **Frame.** `BuyerFrame` (`components/buyer-frame.tsx`) puts the store's name in the top bar; a long name ends in an ellipsis. "Ditenagai Bukalaris" is a quiet footer line, as in the storefront footer.
   - In checkout and its confirmation the name is the way back. A cart handed off by a channel (PR-16) returns to the channel's registered return, as the confirmation's "Kembali ke toko" already did. Otherwise it returns to the store's own host or its `/s/<slug>` path.
   - The hosted checkout host serves no storefront, so there, without a channel, the name is plain text and the empty cart offers no "Kembali ke toko".
   - On the order-status page the name is plain text, because that page offers no navigation (T-36). Since D-125 it is the way back to the store.
   - It replaces the bar "Bukalaris Checkout · Harga dan stok dicek ulang oleh server" and the bar "Bukalaris · Status pesanan".
   - A page without a store has no top bar: an unavailable store, an invalid hand-off, an invalid order link.
   - The checkout heading is "Checkout", because the bar already names the store. The order-status page drops the store-name line above its heading.
4. **Titles.** The browser tab names the store, not the platform: "Checkout — Toko Ayu", "Pesanan diterima — Toko Ayu", "Pesanan #15 — Toko Ayu". The storefront pages have done this since PR #62.
   - The title follows the same host rule as the page (T-103): another store's link on a store host is a 404, and its title names no store.
   - `checkoutCart` and the two order lookups are cached per request, so the title costs no extra query.
5. **Words.**
   - Buyer screens name payment channels by their own names (doc 11). The online option now reads "Bayar online", with its channels listed under it.
   - It no longer says "lewat Bukalaris Bayar (simulasi, tanpa transaksi nyata)". That text was hard-coded in the page, so a checkout on a live provider would also have claimed a simulation. The fake adapter's channel names carry "(simulasi)" themselves, so the local and e2e builds still say so.
   - Legacy `platform_held` stores get the same label. The white-label line of doc 17 (buyer screens show `Bukalaris Bayar` rather than a provider brand) belongs to that legacy path; doc 11 and D-27 replaced it for `seller_owned` stores, yet the page showed it to every store. "Bayar online" names no provider brand either.
   - "dicek ulang oleh server" becomes "dihitung ulang" in checkout and on the landing-page order form, which also stops calling it "halaman checkout Bukalaris". The voucher help says "voucher dicek ulang" instead of "server memeriksa ulang".
   - The invalid hand-off page's title no longer ends in "— Bukalaris".
   - With no online channel, the option says why in its own line; the separate note under the list is gone.
6. **Courier choice below 640 px.** A courier's prices take their own row under its name instead of a narrow right column. At 320 px the right column had wrapped a courier name onto three lines.

Why:
- **WCAG.** The pages every buyer uses failed it; D-55 had fixed the same pairs on the admin pages only:
  - 1.4.11 for field boundaries and the focus indicator;
  - 1.4.3 for muted text on `--muted` and error text on its tint.
- **White label (UI-1, UI-10).** Approved store identity may identify the seller on the platform's checkout. Instead the platform's name led a seller's checkout, its confirmation, the order page and every one of their tab titles.
- **Doc 11.** Buyer screens show the payment channel by its own name.

Ceiling:
- Seller brand tokens are not built: the logo and the colours within contrast limits that UI-1 gives the seller. The storefront still has no colour of the seller's. Landing pages already offer a curated accent palette (`lp.css`); reusing it for the storefront is T-136. Built 2026-12-17 (D-69).
- The composition of the storefront pages (home, product, cart) is unchanged apart from these tokens.
- The order-status page links back to no store (T-36). Changed by D-125.
- The landing-page accent focus (`lp.css`) was not measured here.

Revisit when: the storefront gets seller brand tokens (T-136), a buyer dark theme is designed, or the owner replaces the look.

## D-66 — A buyer mail for each refund the seller records; the refund id in the notification key (2026-12-16, T-138, C-P9, ADR-0013 decision 26)

Decision:
1. **Event.** `refunded` joins the order mail events. `recordSellerRefund` enqueues it in the seller's own transaction, keyed `notify:<order>:refunded:<refund>:buyer`. It goes to the buyer only, and only when the order carries an e-mail. The seller recorded the refund, so no seller copy is sent.
2. **Once per refund.** `order_notification` gains `refund_id` (migration 0039).
   - The unique key becomes `(order_id, event, recipient, to_email, refund_id)` with `NULLS NOT DISTINCT`. Every other event keeps one row per address, and each refund gets its own row.
   - A check holds that a `refunded` row names its refund, goes to the buyer, and that no other row names a refund.
   - The refund is a key: `(store_id, order_id, refund_id)` references `order_seller_refund (store_id, order_id, id)`, a new unique key that also serves the per-order reads. A row cannot name another order's refund. It cascades on delete: refunds are append-only (`payment_evidence_guard`), so only the demo reset (`reset_demo_payments`) deletes one.
   - The app role updates only `to_email` (the T-43 redaction). The worker alone writes the event, the recipient and the refund.
3. **Words.** The mail states what the order page states:
   - the amount;
   - the day, a WIB calendar day;
   - the method in the buyer's words. `BUYER_REFUND_METHOD_LABEL` is now shared by the page and the mail.
   - "Dibayar langsung oleh <toko> dan dicatat pada pesanan ini. Hubungi penjual bila belum Anda terima."

   The worker reads only those three columns of the refund, so the seller's note and reference cannot reach the mail.
Revisit when: a refund can be edited or voided (the key acts on delete only), or a seller copy is asked for (the check allows the buyer only).

## D-67 — Neither a seller save nor the worker waits without bound for orders that hold an affiliate offer (2026-12-16, T-139, D-64 follow-up, engineering decision)

Context: the catalog projection runs only when an offer's revision grows, so every write that changes what an affiliate sees touches the product's `affiliate_offer` row. A price edit, a new variant and every media write touched it inside the seller's transaction (`affiliate_product_touch`, migration 0016). An order in flight holds that row shared (D-64 step 7), and PostgreSQL lets a new shared lock pass a waiting update, so during a flash sale such a save could wait for as long as orders kept coming (the D-64 open note). The first version of T-139 moved that wait into the worker; the review found it. The worker serves every store, so an update there waiting on a held offer would have stopped every store's jobs (payment instructions, mails, shipments).

Decision:
1. **The job D-50 made for stock.**
   - Three triggers call `affiliate_offer_touch_enqueue` (renamed from `affiliate_stock_enqueue`, migration 0040): `affiliate_variant_touch` (price), `affiliate_variant_insert_touch` and `affiliate_media_touch`.
   - The function leaves the ID-only `affiliate.offer.stock` job, keyed per product and transaction, and only when the product has an offer. On a delete it reads the old row.
   - The media trigger fires on an insert, a delete and a change of `position` or `product_id`. The projection reads an image's id and position, never its alt text.
2. **The worker never waits.**
   - `affiliate_offer_stock_touch` takes the offer `FOR UPDATE SKIP LOCKED` and returns false when an order holds it.
   - The handler then leaves the touch as a new job 30 s later (`stock:<product>:after:<job>`, `OFFER_TOUCH_RETRY_MS` in `affiliate/settings.ts`). So a long sale spends no attempt and never kills a touch.
   - The job kind, the function and the `stock:` key keep their D-50 names, so pending rows stay valid.
3. **The product keeps its touch.** `affiliate_product_touch` stays synchronous for a title, slug or status change. Its writers hold the product for update first (`lockProduct`, bounded at 5 s), and an order holds the offer only while it holds the product shared, so that touch never waits for an order.
4. **The offer's own writers are bounded.** `optInProduct` (when it re-activates an offer), `setOfferStatus` and `setOfferRate` update the offer row itself. They wait at most 5 s for orders (`lockProduct`'s bound), then answer busy, as a product save does.
5. **What changes for a reader.**
   - The projection sees a price, a new variant or an image one worker cycle later than before. That is how a stock count crossing zero already reaches it.
   - During a sale that keeps the offer held, the touch is retried every 30 s and lands in the first gap between orders.
   - The seller's own pages read the product live and do not change.
6. **Migration 0040 sets `lock_timeout` to 5 s,** as 0034 and 0036 do. Its trigger changes take `variant` and `media` exclusively, and a long transaction on either then fails the deploy instead of queueing every storefront read behind it.

Ceilings:
- **No coalescing.** Each held touch leaves one later job. A burst of saves during a sale leaves one pending touch per save, each a cheap skip every 30 s. Upgrade path: skip a touch when a later one for the product is pending.
- **Dead code kept.** `affiliate_product_touch` keeps its variant and media branches, unused since 0040.

Revisit when:
- a write that touches the offer is added (it leaves the job unless it holds the product for update);
- the projection needs a price the moment the seller saves it.

## D-68 — ESLint 10 now; TypeScript 7, postgres.js 4 and @types/node 26 wait (2026-12-16, T-140, engineering decision)

Context: `pnpm outdated -r` on 2026-12-16 listed four majors. ESLint 9 reached end of life on 2026-08-06.

Decision:
1. **ESLint 10 now (10.17.0).** The Next.js ESLint page lists ESLint 10 for `eslint-config-next` 16.4 and later. The flat config needs no change. Three plugins that `eslint-config-next` bundles do not list ESLint 10 in their peers yet (`eslint-plugin-import` 2.32.0, `eslint-plugin-jsx-a11y` 6.10.2, `eslint-plugin-react` 7.37.5, still the latest releases). A probe with deliberate faults gave the same findings under 9.39.5 and 10.17.0, so they run under 10.
2. **TypeScript 7 waits.** 7.0 (7.0.2 is the latest release) ships without the compiler API that typescript-eslint's type-aware rules and other tools load. The TypeScript team says 7.1 brings it back; on 2026-12-16 the registry has 7.1.0-beta.
3. **postgres.js 4 waits.** 4.x (4.3.0 is current) is a rewrite in which the server decides parameter types. That changes how a JavaScript `Date` is written to `timestamp` and `date` columns outside UTC, and the code writes WIB calendar days. It needs its own task: an audit of every `Date` written to a `date` or `timestamp` column, then the full suite.
4. **@types/node 26 waits.** The runtime is Node 24. Types for 26 would accept APIs the runtime lacks.

Sources: nextjs.org/docs/app/api-reference/config/eslint; eslint.org/docs/latest/use/migrate-to-10.0.0; devblogs.microsoft.com/typescript/announcing-typescript-7-0/; the postgres.js v4.0.0 and v4.2.0 release notes and the 4.1.1 README; the npm registry's dist-tags on 2026-12-16.

Revisit when: TypeScript 7.1 is the latest release, the three plugins list ESLint 10, the runtime moves past Node 24, or a task takes on the postgres.js 4 audit.

## D-69 — Seller brand tokens: the landing palette as the store accent and a logo rendered like a product image; checkout keeps the neutral tokens (2026-12-17, UI-1, UI-8, UI-10, T-136, engineering decision)

Decision:
1. **One palette.** `ACCENTS` (`schema.ts`) is the landing pages' palette: `ink` (the default, the neutral look of D-65), teal, emerald, amber, rose and indigo. `store.accent` holds one of them (`store_accent_chk`), and `LP_ACCENTS` is the same list. The seller picks it in Settings, next to the theme. Each option is drawn as the store's own button in that accent with the buyer tokens, so the unsaved choice is previewed without a script.
2. **Where it shows.** The storefront shell sets `data-store-accent` (none for `ink`). The accent restyles:
   - the primary action (`--primary`, `--primary-foreground`) and its hover. An accent store takes its measured `--primary-hover`, because the default lighter mix (`hover:bg-primary/80`) drops the white label of every accent but amber below 4.5:1 (3.54 to 4.11:1);
   - the focus outline (`--ring`), and the fill of radios and checkboxes;
   - link underlines. Link text stays ink, so no accent can make a link unreadable.

   Checkout, its confirmation and the order-status page never carry the attribute (UI-10): they keep the D-65 tokens.
3. **Measured.** The accents are the landing colours (`lp.css`) in sRGB hex, in `globals.css`. `node scripts/token-contrast.mjs` measures every accent block it finds there, and the T-136 test runs it:
   - the label on the action and on its hover colour, at 4.5:1;
   - the fill and the focus outline on white and on `--muted`, at 3:1.

   The lowest results are rose's label (4.74:1) and amber's outline on `--muted` (3.44:1). Amber is the light one: it has a dark label and a hover that lightens it.
4. **Logo.** An upload is sniffed, bounded and rendered like a product image (SEC-8, D-54): WebP at the stored widths plus one JPEG. The upload itself is not kept, and SVG is never accepted.
   - The files live under `<storeId>/logo-<version>-<w>`.
   - `store.logo_version` only grows, and a removal keeps it. It is taken under the store row, so no two uploads write the same files at the same time. The lock is `FOR NO KEY UPDATE`: the store's new carts and orders, whose foreign-key checks share the row, do not wait for the file writes.
   - When writing or recording an upload fails, its own files are removed while the row is still held. The upload that takes that version next cannot have written yet, so this cleanup never removes its files.
   - The previous logo's files are removed after the commit, so a failed upload keeps the logo buyers see.
   - A Settings write to the store row (the settings, a logo upload or a removal) waits at most 5 s for it, like a product save (`lockProduct`), then answers busy (`STORE_BUSY`). Every order holds the row shared while it is placed.
5. **Serving.**
   - `GET /s/<store>/logo/<version>` (HTTP-36) serves only the store's current version, immutable and sandboxed like a product image. A replaced or removed logo answers 404.
   - The seller host serves no storefront path, so Seller Admin reads its own logo through `GET /seller/settings/logo/<version>` (HTTP-37, membership, no cache).
   - The proxy leaves the CSP to these routes only on the path the host serves, after a store host's rewrite. A path shaped like one on a host that does not serve it, such as `/logo/1` on the seller host, is a 404 page with the page CSP.
6. **Drawing.** The logo stands for the name in the storefront header and in the buyer frame (checkout, confirmation, order status), with the name as its text alternative.
   - Size: 32 px high on a phone and 40 px from 40rem, at most 160 or 240 px wide.
   - The footer keeps the name.
   - The hosted checkout host (PR-16) serves no storefront, so its frame keeps the name.

Ceilings:
- The theme preview (SC-35) draws the saved accent. Only the per-option buttons in Settings show an unsaved one.
- A logo is one image for every background. The shell is white, so a light logo on a transparent background can be faint; there is no dark variant.
- The composition and type of the storefront are unchanged; only these tokens are new.
- Logo URLs are numbered per store and cached as immutable. If an address (a slug, or later a custom domain) ever passes to another store, a browser or a cache can still hold the earlier store's logo under the same URL. Revisit with T-15 (custom domains): a version from one global sequence.

Revisit when: a seller asks for a colour outside the palette (it must pass the same pairs), the storefront gets a dark theme, or a logo is needed in mails or feeds.

## D-70 — The courier's answer to a blocked booking attempt settles the block (2026-12-17, ADR-0006 decision 7, ADR-0013 decision 30, T-144 review, engineering decision)

Context: when a worker's lease runs out during a provider call, a second worker blocks the shipment, because the courier may hold an order. On the store's own account the block is `unknown` (ADR-0013 decision 30); on a platform account it is `failed` with "ask Bukalaris first" (T-39). The first worker can still be inside that call and receive the courier's answer.

Decision:
1. **A definite answer of the same attempt settles the block.**
   - A courier order is recorded as any booking is: the parcel is booked or unpaid, and the order ships with its resi.
   - A refusal that proves no order was made (a 4xx other than 409/429, or 409/429 after the last retry) makes the shipment `failed` with the reason, and on a platform account the reserved debit comes back.
   - This also holds when the seller released the block in the meantime. The courier's answer is what the seller's check would have found, and ADR-0006 decision 7 keeps a returned order instead of booking a second one.
2. **An answer that proves nothing leaves the block for a person**, as decision 30 says: a 409/429 that would be retried, a timeout, a dropped connection, a 5xx, an unreadable success.
3. **An answer for a replaced attempt is never written.** Once the seller has booked again, that new attempt has its own answer.
4. **One worker per attempt calls the courier.** The move to `booking` is a compare-and-set on `queued` and the attempt. Every other write of the booking job is conditional on the status and attempt it was decided from (`setShipmentIf`), so a worker that took over after a lost lease never writes over the first worker's progress.

Ceiling: a courier order answered for an attempt the seller already replaced is not recorded. On the store's own account the scan finds it as a foreign parcel (T-115); on a platform account Bukalaris finds it in its courier account.

Revisit when: the courier offers a lookup by idempotency key, which would let any worker settle an unknown outcome by itself.

## D-71 — Only a documented courier status category is stored where nothing revisits it (2026-12-17, ADR-0013 decision 42, SEC-19, T-147, engineering decision)

Context: a courier status can be free text that names the receiver.
- T-47 kept a status when it had the shape of an upper-case code: `^[A-Z]+([ /_-][A-Z]+)*$`, at most 40 characters. Upper-case free text such as `DITERIMA OLEH BUDI SANTOSO` has that shape too.
- Three places store a status that no redaction ever reaches: the status history (`shipment_status_event`), the webhook inbox (`shipping_webhook_event`) and foreign parcels (`shipping_foreign_parcel`). The history and the inbox are append-only by grant.
- A redacted order's shipment kept such a status as well.

Decision:
1. **Documented categories only.** The three places store a category the documentation names. Any other value is stored as `[dihapus]`.
   - The list is the keys of `PARCEL_STATE_MAP` plus the 15 problem categories that the Order Status Reference Sheet lists and the map leaves raw (`UNMAPPED_CATEGORIES`).
   - A test checks the list against the sheet snapshot in `docs/tracks/t115-mengantar-lock.md`.
   - A value matches when, trimmed, it is printable ASCII and upper-cases to an entry. It is stored trimmed.
2. **A redacted order keeps documented categories only.** The same rule applies to every booking or tracking write of a redacted order, which stores the category trimmed.
   - The redaction's shipment scrub applies the rule in SQL. It trims spaces only and upper-cases in ASCII only (`collate "C"`). Every value the TypeScript rule keeps is therefore kept by the SQL too, so a restore's verification (D-52) finds the order clean.
   - With the database's own upper-casing (second review), the SQL kept look-alike letters that TypeScript replaces, such as `MIſSING`. Under a Turkish locale it would replace `active`, which TypeScript keeps. The C collation makes the answer independent of the database's locale.
   - Around an odd input, such as a category followed by a tab on a live order, the SQL replaces what TypeScript would keep. It never keeps a value that is not a documented category.
3. **The live shipment is unchanged.** While its order is not redacted, `shipment.provider_status` keeps the courier's value as received. The seller still sees an undocumented upper-case code there. That seller already holds the buyer's details.
4. **This narrows decision 42.** "A status category Bukalaris does not know is stored as received" now holds for the live shipment only. The history, the webhook inbox and foreign parcels store such a value as `[dihapus]`.

Rejected:
- *Scrubbing the history and the inbox at redaction.* The app role would need UPDATE on append-only evidence tables.
- *A stricter shape rule.* A name can have the shape of any code.

Ceiling:
- **The read may carry the courier's own status, not the category.** A tracking read and the account list take `statusCategory`, else `status`. Which one the live answers carry is UNVERIFIED (T-115). The documentation of `GET /order` lists only `status`, "the status text of the courier", which the Order Status Reference Sheet groups into categories.
  - If reads carry it, a courier status that is not itself a category name is stored as `[dihapus]` in the history and shows no status on a foreign parcel. An example is JNE `RETURN PROCESS`, a status inside category RTS.
  - Before T-147 an upper-case one was stored as received. The live shipment still shows it raw.
  - The same reads would already miss the parcel-state mapping, which keys on categories (T-115, UNVERIFIED).
- **A category the courier adds after the snapshot** is stored without its name until someone adds it to the list. Until then the history shows it as "Belum dikenal Bukalaris" and a foreign parcel shows no status.
- **Rows written before T-147 are not rewritten.** Nothing is provisioned, so no deployed database holds any, and the fake adapters only answer documented categories.
  - This includes `shipment.provider_status` of an order redacted before T-147. Under the T-47 rule it kept an upper-case name. A redaction never revisits a redacted order, and a restore's verification (D-52) would now report such an order.
  - A database that ran the T-115 code against the live courier would need a one-off scrub of the three tables and of those shipments.

Revisit when:
- the first live read shows which field carries what: if reads carry the courier's status, add the sheet's statuses to the list, with the snapshot;
- or Mengantar publishes a machine-readable category list, or a field that keeps the category apart from free text.

For the owner: this narrows the storage wording of an owner-accepted ADR decision; the independent review asked for the owner's acceptance. Reverting it brings back the T-47 shape rule and with it upper-case names in tables that are never redacted.

## D-72 — Affiliate accounts in the Owner console: SA-11 holds the view, a suspension cites a case, a second-factor reset is four-eyes (2026-12-17, T-72 slice A, ADR-0015, IAM-15, engineering decision)

Context:
- After the direction change of 2026-11-15 (D-29), each store's seller decides its affiliate memberships. The Owner console keeps the platform-wide suspension of an affiliate account, and the arrears queue and programme freeze (SA-55, T-110).
- Before T-72 the console's only affiliate write was `reviewAffiliate` (T-52). No page called it. It cited no case, wrote no account status event and had no idempotency key. SA-11 was Planned, and SA-23 searched seller team accounts only.
- The IAM table (docs/07) sets the rules for an affiliate account:
  - the masked detail needs `affiliate.accounts.read`;
  - a suspension needs `affiliate.accounts.review` and a reason;
  - the recovery link and the session revocation need `accounts.support`;
  - a second-factor reset is four-eyes (`mfa.reset`), "then the payout and bank hold of IAM-9".

Decision:
1. **The view is SA-11, not SA-24.**
   - `/admin/affiliates` is a masked list, newest first, 50 a page, filtered by status. `/admin/affiliates/[id]` is the masked view. Both need `affiliate.accounts.read`.
   - The SA-23 search shows affiliate hits only to an operator who also holds `affiliate.accounts.read`, and links them to SA-11.
  - SA-24 stays the seller team view. It answers not-found for the affiliate kind and for a user without a store membership, as the search already did, so an affiliate-only user opens only on SA-11. The SA-24 reveal answers not-found for such a user too.
   - A search finds an affiliate by the sign-in e-mail, the canonical contact phone or the user id, which is the reference both kinds share. The numeric affiliate id is the SA-11 address.
2. **A suspension and a reinstatement go through the audited path of the other account actions.** `setAffiliateSuspension` needs:
   - an open case about this affiliate;
   - a reason code, a reason and an idempotency key.

   It changes `affiliate.status` only from the expected state (active to suspended, or back). In one transaction it writes one `account_status_event` (subject `affiliate`), one `support_action` and one audit row (`affiliate.account.suspended` or `affiliate.account.active`).
   - A reinstatement first waits for the D-50 eligibility locks of the account's stores.
   - The suspension reason is the one the affiliate reads in the portal. It is stored scrubbed, like the audit copy: an address or a number in it becomes a placeholder. A reinstatement clears it.
   - `reviewAffiliate` is removed. The console has no action to approve or reject a `pending` row written before 0028, and none to close an account: no deployed database holds such rows, and the IAM table gives the console no closure.
3. **The sign-in support actions are the seller ones, applied to the affiliate's user.**
   - A case about an affiliate authorises these three actions for that affiliate's own user, as a store case does for the store's members. No other action accepts it: a reveal, a break-glass grant or an identity suspension of that user needs a case about the user.
   - The recovery link lands on the app host at `/account/support-recovery/<token>`, as a seller's does. The password belongs to the same account, so the affiliate then signs in on the affiliate portal.
4. **An affiliate's second-factor reset is four-eyes.** Both the service and `console_reset_user_mfa` (migration 0042) enforce it.
   - The IAM table adds "the payout and bank hold of IAM-9". D-29 superseded that hold: Bukalaris pays no affiliate commission. The affiliate's bank details still exist, because sellers pay to them; changing them needs TOTP enrolment and a fresh step-up, and mails a notice to the address on file (IAM-9 note). The reset adds no hold of its own.

Rejected:
- *The affiliate kind inside SA-24.* The SA-24 view and its actions serve the seller team: store roles and identity suspension. An affiliate has its own status machine, its store memberships and a reason that the affiliate reads, and the docs name SA-11 for it.
- *Keeping `reviewAffiliate` beside the new path.* A second write path without a case or a status event breaks DATA-14.

Ceiling:
- **The view is masked only.** The PRIV-9 reveal (`accounts.reveal`) of an affiliate's e-mail, name or phone is a later slice.
- **The list has no search of its own.** A store's abuse report would cite a code or a link token, and SA-11 cannot look either up yet; SA-23 finds the account by contact or id.
- **Cases are exact.** A store case authorises no affiliate action. A case about the affiliate's user does not authorise the suspension; only a case about the affiliate does. A case id is read only in its canonical form ("7", never "07").
- **No hold after a reset (open risk for the owner).** After an approved reset, a freshly enrolled TOTP passes the bank-detail step-up. Someone who got through the four-eyes reset could therefore change the bank details that sellers pay to at once. The notice to the address on file is the remaining signal. A hold on bank-detail changes for some hours after a support reset would close this; it is not built.

Revisit when the owner decides on closing affiliate accounts from the console or on a bank-detail hold after a reset, or when the reveal slice is scheduled.

For the owner: this is an engineering decision within the accepted IAM table. Nothing changes for sellers. An affiliate keeps the sign-in and the statement while suspended. Links, codes and new attribution stop in every store, and recorded commissions stay as they are.

## D-73 — The SA-14 overview: subscription revenue is this month in WIB, and every other card reads the source its own page reads (2026-12-17, T-157, BILL-7, PR-18, engineering decision)

Context: the SA-14 contract (docs/17, Owner console) lists the overview's KPIs:
- subscription revenue, "invoiced and paid, DPP and PPN shown separately per BILL-7, comp excluded from revenue";
- open cases with the age of the oldest;
- store counts by lifecycle status where slices sum to the total, with operator suspension shown separately from billing state (PR-18);
- the outbox backlog and the failed-job count;
- the top risk flags.

It names no period for the revenue, and it says "No tax KPI appears without a `tax.*` capability".

Decision:
1. **Revenue is the current calendar month in WIB**, from midnight of the 1st in Asia/Jakarta. The card names the start date.
   - Invoiced: subscription invoices created in the month and not void, whatever their state now.
   - Paid: subscription invoices paid in the month, whenever they were issued.
   - A manual bookkeeping mark-paid (T-50) counts as paid. It records money received by another route; it grants no entitlement, and it is still money.
   - Comp is never revenue. A comp grant is its own Rp0 `comp` invoice, and a subscription invoice cannot be settled by comp (`subscription_invoice_subscription_chk`).
   - DPP needs `billing.read`. PPN is shown apart, and only to a viewer who also holds a `tax.*` capability; a `tax.*` capability alone opens no billing data.
2. **The other cards read the sources their pages read.**
   - Open cases are cases that are not resolved or closed (`cases.read`), with the opening time of the oldest.
   - Risk flags are the SA-18 queue's unacknowledged flags (`tenants.read`), counted per rule. No store name or slug reaches the overview.
   - The store card keeps the operator-status slices and adds the billing-state slices of the same stores (trial, active, past due, billing-suspended, and no subscription row when one is missing). Both sum to the total. The risk queue already shows subscription state to `tenants.read`, so the card needs no second capability.
   - The job card adds the outbox backlog from the SA-36 lag source: the pending jobs, and since when the oldest due one waits.
3. **The seller float and the payout and refund queue stay listed as not built.** They are legacy platform-held money (D-27), and provider balance freshness does not apply (D-31).

Ceiling: the revenue card scans `subscription_invoice`, which has one row per store and month and no index on `created_at` or `paid_at`. Add those indexes when the table outgrows a dashboard read.

Revisit when the owner wants a rolling 30-day or a per-billing-period revenue figure, or a split of paid revenue by settlement source.

For the owner: the overview now shows this month's subscription revenue, open cases, risk flags, the stores by billing state and the job backlog. Nothing changes for sellers.

## D-74 — Finish Bukalaris for a few invited stores; the interface follows Tokophi's patterns (2026-12-23, owner decision)

Context: the owner needs Bukalaris live as soon as possible with a few stores, and weighed launching a copy of Tokophi, a product of the owner's other company, instead.

Decision:
1. Work continues in this repository. No copy of Tokophi is launched.
2. The interface adopts Tokophi's layout, navigation and component patterns. Labels, data, states and rules stay those of Bukalaris: a screen shows only what this code supports.
3. Bukalaris keeps its own name, logo and colours. No Tokophi brand, content, data, account or internal document enters this repository.
4. Existing boundaries stand: tenant isolation, capabilities, WCAG contrast, 320 px reflow and the money model.

Revisit when the first launch needs open seller sign-up.

## D-75 — The admin and public Bukalaris palette is benchmarked on monday.com (2026-12-23, owner direction; replaces the petrol values of D-55)

1. **Source.** The published light theme of monday.com's open design system (`@vibe/style` 4.4.0, MIT): a white work area, a cool light canvas, one blue for actions and location, and solid status colours. No package, logo, font or asset is added.
2. **Adjusted for WCAG AA.** The primary is `#006edf` instead of `#0073ea`, so it also passes as text on the canvas. Status fills keep monday's green `#00c875` with a dark label, because white on it fails. Control boundaries are darker than Vibe's. `node scripts/token-contrast.mjs` measures every pair, the new status and hover pairs included.
3. **Scope as in D-55 and D-57.** Seller Admin, Owner console, Affiliate portal, the identity pages and the platform home. The storefront, landing pages and checkout keep the seller's own accent. The Owner console keeps a dark top bar and an ink marker, so an operator still sees which surface they are on.
4. The rest of D-55 stands: roles, type scale, focus outline and one shell. A status is still read from its words; colour only reinforces it.

Revisit when Bukalaris gets its own brand colours.

## D-76 — Admin navigation nests pages under their section, and one frame holds the white work area (2026-12-23, D-74, replaces the section list of D-55 item 5)

1. **Nested navigation.** The active section lists its pages directly below itself instead of in a second list at the bottom, and every section has an icon. Sections stay plain links, so the menu still works without JavaScript. Exactly one row carries the location marker.
2. **Seller sections use the seller's words**: Ringkasan, Pesanan, Produk, Promosi, Toko online, Pengiriman, Keuangan, Pengaturan. No route changed. A first page named like its section is the section link itself. A section with no page the viewer may open is dropped, so staff without `finance.read` do not see Keuangan. Page and action gates are unchanged; the menu only decides what is shown.
3. **One frame.** In Seller Admin the top bar and the sidebar share the canvas; the work area is a white sheet with a rounded corner. The Owner console keeps its dark top bar.
4. The Owner console sections still come from the route registry; the icons live in the web app.

## D-77 — Screen layouts after the interface pass (2026-12-23, D-74, T-159; changes D-57 item 3 and D-65)

1. **Lists.** Every URL filter uses one `FilterTabs` strip. Order tabs count what the list shows, test orders included. A row's next step links to the order's "Tindakan" section; nothing changes status from a list.
2. **Order detail and product editor** use a work column and a side column from 64rem. Progress steps come from status and payment method only and carry no dates.
3. **Overview.** The work queue shows four numbers (confirm, held, to process, to ship); each is the length of the list its link opens.
4. **Identity pages** use a split frame (form on white, the seller's four steps on the brand colour) instead of one card. The platform home keeps `BrandShell`.
5. **Setup screens.** Accepted terms and the replace/remove key forms are folded in a native `details` that opens again on an error. Actions, step-up, masking and field names did not change.
6. **Storefront.** The store name is the h1 of the home page. A product whose every variant tracks stock and has none is marked "Stok habis" in listings. The storefront still wears the seller's accent only.
7. **Cart.** A line can always be removed, also after its product was archived or set to draft; checkout is offered only when every line is still sold.
8. **Control sizes.** Default 36 px, small 32 px, large 40 px; 44 px on phones in the admin work area and on buyer and identity forms.

## D-78 — Launch configuration (2026-12-23, T-160; resolves the provider half of Q-16)

The owner asked to have the recommended configuration checked, completed and built. Nothing is deployed.

1. **Mail provider: Resend** (replaced by Cloudflare Email Sending, D-106), over its HTTP API, without an SDK. It honours an idempotency key for 24 hours, so a retry cannot send twice. `MAIL_PROVIDER` selects it and only the worker holds `RESEND_API_KEY`. The account, the sender domain and its SPF/DKIM/DMARC records are owner actions. Bounce webhooks are not built: a bounced address still shows as accepted.
2. **A simulation never serves a real deployment.** Outside development, tests and the loopback harness the platform's own payment and courier providers offer nothing and refuse every write. Before, a production store without its own keys, and every subscription payment, would have shown simulated channels, bills and quotes.
   - Consequence: no subscription can be paid online until the platform AutoLaris transport exists. Until then an operator grants the period (comp invoice).
3. **A wrong setting stops the start.** Web and worker check the public hosts, databases and mail settings; the web server also checks the client-IP header and both upload folders. The two root domains may not be under one another. `node src/check-config.ts web|worker` prints the same list beforehand.
4. **First accounts.** `bootstrap:console --create` makes a holder's account without a password; the holder sets one through recovery. Creating a store for an address without an account sends an owner invitation. While a store has no member the operator can send it again, which ends every earlier one.
5. **Deployment shape for the first stores: one Compose stack** (`docker-compose.production.yml`), because migrations must finish before web and worker start and because web and cleanup share the private proof volume. Coolify does no rolling update for Compose, so a deploy interrupts the site briefly. Separate Coolify applications remain the path to zero downtime.
6. **Order-status link** on the confirmation page of every order, not only a bank transfer. The page already requires the order cookie, and a COD buyer without e-mail had no way back.

## D-79 — The payment gateway is on hold: launch with COD and bank transfer (2026-12-23, owner; pauses the AutoLaris parts of D-31 and ADR-0013)

The owner decided that AutoLaris cannot be used yet and that the gateway waits. The next one is not chosen. The owner confirmed on 2026-12-28 that the launch uses bank transfer, with no new date for the gateway.

1. **One setting names the gateway:** `PAYMENT_GATEWAY`. Absent or `none` means no gateway. `autolaris` keeps the paused integration working for its tests. Any other name stops the start, because no adapter exists.
2. **Without a gateway nothing mentions one.** Checkout, order status, Seller Admin, the setup checklist and the Owner console neither offer nor ask for QRIS, virtual accounts or AutoLaris. The callback route answers 404, the gateway jobs do nothing, and production needs none of its settings.
3. **Nothing is deleted.** The paused code, tables and tests stay, and an order that already carries a gateway payment stays readable.
4. **The next gateway is prepared as a slot, not as an integration.** No provider is chosen and none has issued a merchant API contract, so no request, signature, status or fee is written down as fact. Prepared are the port every gateway fills and the list of facts needed before work starts.
5. **Consequences.** A digital product needs bank transfer to be sold. A subscription is granted by an operator until a gateway exists.

## D-80 — Shipping runs on each store's own Mengantar account through the public API (2026-12-23, owner; confirms D-31 and ADR-0013)

1. The contract is the official public API reference, version 2.4.0 of 2026-12-19. Where the code still marks a provider fact as unverified and the reference answers it, the reference decides.
2. The platform's partner account (T-48) stays dormant.
3. Before launch only reads are made against the real API: area search and shipping estimates, by hand, with the owner's key. Creating, paying or cancelling a shipment on production needs the owner's approval each time.

## D-81 — What a rate limit does when its counter fails, and a staged HSTS (2026-12-23, T-90, T-94; closes a ceiling of D-26, narrows D-61 and D-62)

1. **Closed is the default.** A bucket is refused when it cannot be counted unless its caller asks for `open`. Open are only Storefront API reads, catalog feeds, referral clicks and ad signals, where a refusal costs the buyer more than an uncounted request. The list per bucket is in `docs/16` "When the counter store fails".
2. **Affiliate code guesses are closed too.** The order gets a temporary error instead of silently losing the affiliate's commission.
3. **One temporary answer**, 30 seconds, without a cause. A recovery link that was not looked at is never called dead.
4. **Giving back a slot never fails the action.** The code was already right; the slot ends with its window.
5. **Sign-in keeps 429** (D-26) and now also sends `Retry-After`. A path that is not an auth endpoint shares one budget per client, so made-up paths and reset tokens cannot fill the table.
6. **`HSTS_MAX_AGE` and `HSTS_INCLUDE_SUBDOMAINS` replace `ENABLE_HSTS`**, whose one value meant a year with every subdomain. A leftover `ENABLE_HSTS` is refused. `0` is allowed, because it is the only way to withdraw a policy. No `preload`. The production ramp needs the owner's approval of the host list and its TLS evidence.
7. **`KEYRING_CHECKOUT_RESUME` is required** by the start-up configuration check, not by the secrets guard, which also runs in the loopback harness.

Ceiling: a database that hangs still waits for the driver timeout.

## D-82 — Seller money figures by payment state, and one read-only payment anomaly list (2026-12-23, T-89, T-91)

1. **Each order has one money state**, so the six states add up to the order value. Cancelled and returned win over paid, because that money is owed back or never arrived. Definitions: `docs/11` "Seller overview money figures".
2. **Three clocks, each named on the screen:** the states count by the day the order was created, "Dibayar pembeli" by the day the money came in, refunds by the day they were paid. Refunds are never subtracted.
3. Existing tiles keep their numbers. Three labels that read as money received were renamed.
4. **The anomaly list (SA-56) has no action.** It derives everything from recorded payments, sits under `finance.read` and links to the screens that own the next step.
5. Limits: an anomaly has no resolved state, the provider's amount is not stored, and a bank transfer that arrives late is invisible to the system.

## D-83 — Fulfilling many parcels (2026-12-23, T-163)

1. **Bulk booking adds no second booking path.** `bookShipments` calls `bookShipment` once per order in its own transaction. At most 20 orders per run, one page of the list; a longer selection is refused as a whole.
2. **Only orders never booked before.** That makes a repeated submit safe even after the worker has finished. Failed bookings are retried one by one from their own page, after the reason was read.
3. **What cannot be proven is unknown**: a timeout, an answer cut off, HTTP 408 or 5xx, an unreadable answer, or an error that names a shipment. An unknown booking blocks the next one. On a legacy platform account it also keeps the reserved debit, as a timeout already did.
4. **The packing slip is ours and says so.** It carries no barcode, e-mail or price, so it cannot pass for a courier label.

## D-84 — An unpaid order expires only on proof (2026-12-23, T-88; closes Q-10)

1. **Which orders:** orders paid through the gateway on the store's own account that still wait for payment 24 hours after their newest bill ran out, or 24 hours after the order when no bill was made. A COD order never expires. A bank transfer keeps its own window (ADR-0013 decision 37).
2. **Proof means a fresh "not paid" for every bill the order ever had**, from the account that made it. After the store saved another key, "not paid" from the present key proves nothing; a paid answer still counts. A lost, unknown or impossible check keeps the order. After 12 checks (5 minutes, doubling to 6 hours) the sweep stops, logs the order once, and the seller decides.
3. **Cancellation and restock happen once, in one transaction**, under the row lock that a settlement takes.
4. **A late payment never revives the order.** It becomes an anomaly, the owner gets a mail, and the seller may record refunds up to what came in, also when the buyer paid two bills.
5. **No backorder.** A submit without enough stock is refused, as in D-5.
6. **Off** without a gateway (D-79), and in live mode until the provider's paid words are verified (`AUTOLARIS_PAID.verified`).
7. **The voucher or promotion use is not given back**, as with every other cancellation (T-46 report, decision 3). The task text asked for the opposite. The rule against abuse was kept because it is the safer default; the owner may decide otherwise. Decided on 2026-12-31 for an order its buyer ends (D-124).
   Changed on 2027-01-01 for the flash sale quota, which comes back with every cancellation before delivery: D-133.

## D-85 — A store can open on cash on delivery alone (2026-12-23, T-164)

1. **A store is set up when** the terms are accepted, shipping is ready and one way to be paid works. COD is one. Another way to be paid is then only recommended, and so is the courier webhook.
2. **A payment step that no gateway can serve is not shown** (D-79).
3. **Checkout shows the full amount before the order is placed**, COD fee included, and a courier without COD cannot be chosen for a COD order.
4. **An invited owner starts in Seller Admin.** When the automatic sign-in after creating the account is throttled, the sign-in page says that the account exists.
5. **A free period needs three console people.** `billing.manage` is given with four eyes, and the two starting holders cannot give it to each other, so a third person receives it.

Changes or refines: [ADR-0013](adr/ADR-0013-seller-owned-shipping-and-payment-accounts.md) (noted there on 2026-12-31).

## D-86 — Input errors are Indonesian, and a voucher percent is typed as a percent (2026-12-23, T-46)

1. The seller types `10` or `2,5`. The stored value stays in basis points, so no saved voucher changes.
2. A validation rule without its own text answers in plain Indonesian from one place (`platform/zod-messages.ts`). A rule with its own text keeps it.
3. Voucher codes stay random (T-46 report, decision 6). Codes chosen by the seller need a migration and a decision.

## D-87 — Writing to a store's Mengantar account follows the documented answers (2026-12-23, T-162)

1. **One key per booking.** An unanswered request goes once more with the same body and the same idempotency key. After that only a booking ends the doubt; a refusal, a busy account or an unresolved key stays unknown and blocks the next booking (D-83).
2. **A pickup names a day, an hour and a vehicle**, at least 90 minutes ahead and inside the courier's own hours. Drop-off is offered only where the courier takes it.
3. **The courier's documented limits hold twice**, at checkout and before a booking: COD amount, weight, goods value, phone length.
4. **An order the courier refused is not a booking.** It is never paid and is booked again under a new key.
5. **JT and SiCepat pause after an unknown outcome**, because they number waybills per account.
6. **The courier's label is fetched on request and stored nowhere.** Its address goes to the seller who asked.
7. Every write in a check runs against the local fake, whose answers come from the reference. Nothing was created, paid or cancelled on production (D-80, item 3).

Changes or refines: [ADR-0013](adr/ADR-0013-seller-owned-shipping-and-payment-accounts.md) (noted there on 2026-12-31).

## D-88 — The consoles use one white surface, and work happens in the list (2026-12-23, owner; replaces the framed cards of D-76 and D-77; its item 1 is replaced by D-92)

The owner found the consoles over-bordered, static and without icons, and asked for the patterns of Tokophi, a product of the same owner, on shadcn/ui.

1. **One surface.** Space and a heading separate sections, with at most one hairline. A box never holds a box. Tables have no frame.
2. **Lists do the work.** Tabs with counts, one toolbar that filters while typing and keeps its state in the address, one next step per row, the rest in a row menu. A click on a row opens it; the row still holds a real link.
3. **Adding and editing open beside the list** in a side panel with its own address. A click outside does not discard typed text.
4. **Icons have a job.** The page title repeats its menu icon, a status is a glyph and a word. No icon tiles and no decorative glyphs.
5. **The menu is complete.** Every area a seller looks for has a row, and Ctrl/⌘ K finds pages, orders and products.
6. The components are our own source on Base UI. Inline styles in server markup are not possible under the production CSP, so checkbox and switch are native controls.

## D-89 — The checkout is one page in the layout of Tokophi's checkout (2026-12-23, owner; replaces the two numbered steps and, for checkout only, the neutral accent of D-65 and D-69)

The owner asked for the checkout of Tokophi, a product of the same owner, instead of a design of our own. Layout and interaction follow it; every amount, courier and COD rule stays Bukalaris's own server calculation.

1. **Order of the page:** contact, address with the destination area, courier, payment, total, button. The summary is a recessed column beside it, and on phones a bar with the total that opens it.
2. **The destination is searched while typing** and chosen in place, so nothing typed is lost. The same step works without JavaScript through a separate GET form; no personal data enters the address. The search limit per client address rose from 60 to 120 in 10 minutes.
3. **Checkout has its own blue**, the same for every store. The store shows its logo or name only (UI-10). Order confirmation and order status keep the neutral tokens.
4. **A refused order keeps what the buyer typed**, in the memory of the open page only.
5. From the fourth courier on, the chosen and the cheapest one lead and the rest open on demand.

## D-90 — Two storefront themes, and a Plugin page without plugins (2026-12-23, owner)

Superseded in part (2026-12-29): the two themes are replaced by the three of D-116; the Plugin page stands.

The owner asked for two themes a seller can pick and a Plugin page marked as coming soon, in the manner of Tokophi.

1. **A theme changes presentation only.** *Etalase* (the default) is a dense catalogue with square photos, under the promo banner when the promo page is on. *Butik* has a centred header, tall photos, at most three columns and the promo banner on top. Products, collections, prices, addresses and the checkout are the same in both.
2. **Theme and layout are two settings.** `store.template` holds the theme; `store.theme` keeps meaning the layout (wide or phone column, D-56), and the accent stays its own choice (D-69). Migration 0046 gives every existing store *Etalase*.
3. **The preview takes the theme from the address, the public storefront never does** (D-56). Only the owner can preview or change it; the change is audited.
4. **The Plugin page is honest.** It lists what already works and links to it, and names planned work as "Segera hadir" without a switch, a button, a date or a third-party name. There is no plugin runtime, table or API until a first plugin is decided.

## D-91 — Every list is bounded: page numbers for work, a cursor for history, load more for shopping (2026-12-23, owner)

The owner asked for a review of every list, with a choice between page navigation and load more for each. Before this, most console lists read all rows or stopped silently at a fixed number.

| Kind of list | How it continues | Why |
|---|---|---|
| Work: products, stock, stores, vouchers, collections, pages, affiliates, carts, approvals, failed jobs, transfers | Numbered pages, 25 rows (approvals 10, because each shows its payload), with the total | One looks for a row, comes back to it and needs to know how much is left |
| History that only grows: orders, returns, income, reviews, cases, logs, audit, ledger | A cursor: "… lebih lama" and "Kembali ke terbaru" | New rows would shift numbered pages, and a total over a growing table is expensive |
| Shopping: store home, collection, search | "Muat lagi" in place, 24 at a time up to 96, then the next page (search asks for a narrower word) | A buyer compares; the page stays light on a phone |
| Dashboards | The first few rows and a link to the full list | A dashboard points to work |

1. **The database does the bounding.** Search, tabs, counts and pages describe the same rows, so a search finds a row on any page.
2. **The address holds the place.** A page, tab and search can be shared, survive a reload and work without JavaScript. An action in a row returns to the same place. A page past the end shows the last page.
3. **Nothing is cut silently.** Where a short list stays capped, the page says how many it shows.
4. **"Muat lagi" is a real link** to the next page by cursor (D-51), for browsers without JavaScript and for crawlers. The longer list is `noindex, follow`.
5. **No infinite scroll:** it hides the footer, and the back button loses the place.

## D-92 — The consoles stand on a tinted page, say less and answer to the hand (2026-12-23, owner; replaces item 1 of D-88 and the pale top bar of D-76)

The owner still found the consoles plain white, wordy and stiff, and asked for the owner's Volum admin template as the base, refined with patterns of well-known products.

1. **A tinted page with white panels, one level deep.** Tone separates them: no outline, no line between sections, and nothing inside a panel gets a second surface. The top bar is the brand blue, ink in the Owner console.
2. **A home page opens under a shop awning**: greeting, shortcuts, then the work that waits as tiles that open their queue. The awning belongs to home pages only.
3. **Figures are controls.** Each figure of the seller's home draws its own line, and a day under the pointer or the arrow keys turns the figures into that day's. What a total is made of is one bar with a legend.
4. **Orders have two shapes**, a list grouped by day and a board. A card can be dragged only to the column its next step leads to, and dropping presses the card's own button, so mouse and keyboard run the same server action. The status badge is a menu of the allowed steps.
5. **Text earns its place.** No description under a title that says it already. Short everyday Indonesian, "kamu" only where a pronoun is needed. Warnings before an irreversible step, statements about whose money it is, privacy, approval rules and versioned terms keep their meaning. A sentence on a console page is about 90 characters at most; a list row shows a status, and the reason is on the detail page.
6. **Colour never stands alone:** a status has a glyph and a word, a chart has labels and a table for screen readers. `node scripts/token-contrast.mjs` measures the pairs; the primary became `#0068d6` so it passes on the tinted page.
7. **A product without a photo shows an illustration**, the same one for the same product everywhere. It must read as an illustration, never as the product's photo. The demo's main store sells everyday fashion in the marketplace manner.

## D-93 — Etalase follows the shopping patterns of TikTok Shop, with a desktop view of its own (2026-12-23, owner; extends item 1 of D-90)

The owner asked for TikTok Shop as the reference for the storefront, broken down to a desktop view as well. The patterns are taken, never the name, logo, colours or texts.

1. **Offers come first.** The home page opens with the banner, the running flash sale and the public vouchers, then the collections and the product grid. A part without real content is left out.
2. **Only true numbers.** A sold bar appears only on a flash sale with a stock cap, a rating only from shown reviews. There is no sales count, viewer count or purchase notice.
3. **Desktop is composed, not stretched.** The header is one line with logo, menu, search and cart where the menu fits, and two lines below that. Wide containers get more columns, a gallery with a buy column that stays in view, and a cart summary at the side; offers stand beside the banner only when they fill that place. On a phone the menu is a drawer, and search and cart stay in view while scrolling. The layout follows the container, so the phone-column layout (D-56) keeps the phone composition on any screen.
4. **White surfaces on a tinted page, no box inside a box** (as D-92 for the consoles).
5. **Butik and the checkout stay as they are** (D-90, D-89).

## D-94 — The consoles follow Linear, Vercel and Shopify in order, monday.com in the hues of a status, and stay calm (2026-12-23, owner; extends D-92)

The owner asked for this combination and kept the blue top bar, the shop awning, the greeting and the round shortcuts of D-92. A first version with coloured menu icons, solid status slabs, icon discs and a mascot in the header was rejected the same day as untidy. The rules below are what stayed.

1. **One accent.** Blue marks the current place and the action. Other colour only shows a state.
2. **No icon beside a title and none in a tinted disc.** Menu icons are grey, the current row is blue; they make one short movement on hover, none with reduced motion.
3. **A status is a chip as wide as its words:** soft tint, dark text, one dot in the monday.com hue. The word always stays.
4. **A bar only where at least two values are compared.** Money and funnel are plain rows.
5. **"Buat" in the top bar** starts something new, with only what the viewer may do.
6. **Lists answer to the keyboard:** arrows move the row, Enter opens it; J, K and X work only while the focus is inside the list, and no single letter acts on the whole page (WCAG 2.1.4). Search is Ctrl/⌘ K.
7. **The mascot appears only on an empty list.** Its pictures are generated for this project; the menu icons are the project's own drawings.

## D-95 — Theme Etalase: photos on a plain ground instead of boxes (2026-12-23, owner; changes items of D-93)

Offers first, true numbers only and a composed desktop of D-93 stay. Changed after the owner's verdict on the first version:

1. The ground is white and sections are separated by air. Only the flash sale has a tinted band. Product cards have no box.
2. The header is one quiet line. On a phone: menu, name, search, cart.
3. The home page has no store panel and no shortcut icons, because they repeated the menu. The store's description is in the footer.
4. Prices on sale are red text with the percent beside them, and the countdown is plain text.
5. WhatsApp appears once on the product page and once in the footer, never in the header or a sticky bar.
6. "Semua" shows products outside the flash sale first and ends on a full row.

## D-96 — A store counts its own visits, as daily totals without a visitor (2026-12-23, owner asked for complete seller analytics)

1. Until now the funnel came from the ad events, so a store without an ad destination saw no visits at all. Every storefront now counts visits, product
   views, additions to the cart and opened checkouts itself, whether or not ads are connected. The ad events are unchanged.
2. Stored are daily totals per store by source and device, and per product (`store_traffic_daily`, `product_traffic_daily`). No visitor id, address,
   browser string, referrer or page address is stored. A visit is one browser tab session; it is called "kunjungan", never "pengunjung unik".
3. The source is one word from a fixed list, chosen in the browser at the start of the visit. It goes to the cart and is copied to the order
   (`order.source`). It is for reading only: money and affiliate commission never use it. An older order has no source and is shown as unknown.
4. The counting endpoint is public and can be abused within its limits, so these figures are never a basis for billing or payment.
5. Seller home and analytics show only counted figures: no source means a dash, a period before with zero has no percent.

## D-97 — A seller may choose a voucher code; replaces D-86 item 3 (2026-12-23, T-181, engineering decision on the owner's "complete everything")

1. A seller may choose a code of 4 to 20 characters A-Z 0-9 (`HEMAT10`). Left empty it is still 24 random hexadecimal characters. Letter case and outer
   spaces never matter; a code is unique per store for ever and never changes after creation (migration 0048).
2. A chosen code is not protected by its randomness. The attempt limits slow guessing and the voucher's quota bounds the loss when a code is found. Per
   store in 10 minutes, preview and submit together, right or wrong: 20 per IPv4 address or IPv6 /64 (`clientNetwork`), 10 per cart, 10 per phone. There
   is no ceiling per store, because one guesser could then block the vouchers of every buyer. A short private code without a quota is the seller's risk.
3. This amends the ceiling of D-62 (a client can rotate inside its /64) for vouchers only.
4. "Total diskon" of a voucher counts orders that stand: cancelled, returned and test orders are left out, although their use stays counted.

## D-98 — Nothing on sale costs Rp0, and stock and catalogue change in batches (2026-12-23, T-182)

1. An active product (digital included) never has a variant at Rp0; a draft or archived one may. Seller services refuse it, and `checkoutPromotions` refuses
   a line whose list or flash price is 0. Goods made free by a voucher stay allowed. A price edit reads the status under the shared product lock and an
   activation takes it exclusively; keep both. Open for the owner: whether free products are ever wanted.
2. Variant batch: at most 100, all or none, one colour and size pair once per product. CSV import: only new drafts, physical, 200 rows and 512 KB, all or
   none; it never changes a product that exists. A bulk status change is one product after another by the editor's rules.
3. Low stock is one limit for all stores (`LOW_STOCK_LIMIT` = 5). A stock count refuses a row whose stock moved since the page was opened and saves the rest.

## D-99 — What the seller, the buyer and the operator may do with an order (2026-12-23, T-182)

1. WhatsApp opens a prepared chat; nothing is stored and nothing says that a message was sent.
2. A seller may make a fresh order-status link for the buyer. It is audited (`order.status_link.issue`), marked in its signature, valid for 30 days, and can
   never set or change where a refund goes. Known limit: whoever holds it can still write a review or upload a transfer proof as the buyer.
3. Bulk steps are only confirm and start processing, at most 20 orders, each through `transitionOrder` with its own result; an order on hold is never
   released in bulk.
4. The storefront says "Bisa COD" only from `storeTakesCod`; a new COD rule in checkout belongs there too. A shop filter compares the price shown now.
5. The Owner home may name stores in its order volume (replaces D-73 item 2 there): no buyers, addresses or cities; the value is labelled as the sellers'
   money; stores with a `demo-` address are left out. A free period from the store page keeps the four-eyes rule and is refused when the period moved.

## D-100 — Sign-ins, support contact and starter pages (2026-12-23, T-182)

1. A changed password ends every other session of the account on every surface and sends a notice without a link. The rules live in the auth hooks. After the
   change is committed, a failed notice is logged and never shown as a failed change; sessions that could not be ended are reported to the user.
2. A session id starts with its surface, so a portal lists and ends only its own sign-ins. The native Better Auth routes for this answer 404.
3. `RESERVED_LOOKALIKE_LABEL_LIST` (admin, seller, login, panduan, bantuan, changelog) is refused by the application; the database check covers the older
   list only.
4. The platform's contact is configuration (`SUPPORT_WHATSAPP`, `SUPPORT_EMAIL`). Unset shows nothing anywhere.
5. Starter pages hold questions, never answers. A page that still contains `[ISI: …]` cannot be published.
6. An affiliate's ledger is its own page with a cursor. The recruiting link and the verification mail lead only to a programme that is open at that moment.

Changes or refines: [ADR-0004](adr/ADR-0004-operator-auth-better-auth.md) (noted there on 2026-12-31).

## D-101 — Cancelling a booking, chat orders and exports (2026-12-23, T-182)

1. A cancel request blocks the shipment before anything is sent. Only the courier account's own answer or a later tracking read ends that; until then no new
   booking, label, manual release or link. "Nothing matched" on a delete is unknown, never success. An empty read releases the order only if no courier key was
   saved since the booking.
2. Courier tickets and proof of delivery are read live and stored nowhere. A part that could not be read says so; it is never shown as empty.
3. A chat order goes through `placeOrder`, so it takes no typed amount, voucher, online channel or affiliate code. `chat` is an order source only, never a
   cart source. It counts as a sale, sends no ad signal and stays out of every conversion rate. Owner and staff may enter one; the history names the member.
4. The order CSV is for the owner only: newest 5,000 of the current filter, audited, without erased buyers. Typed search goes into the audit log as a digest.
5. A buyer mail reads "Diterima server email" when the provider took it, never "delivered".

## D-102 — Public store contact, store images and what an affiliate sees (2026-12-23, T-182)

1. The public address, e-mail and social accounts of a store are empty until the owner fills them. Only the account name is stored; the link is built in code on
   the network's own host.
2. A store image is `media` without a product: at most 50, public only while a switched-on promo page or a published landing revision shows it, cached for five
   minutes in the browser only, and not deletable while a banner, draft or published revision uses it.
3. An affiliate link may lead to any active product that earns; its destination never changes, its name may. Clicks that may already be deleted show a dash.
4. An affiliate reads the reason of a refusal or suspension only when it was written in a form that says so; older reasons stay hidden.
5. A membership decision and a recorded payment each write one mail in the same transaction. It holds no reason and no bank data, and the store never gets the
   address. Known limit: a store that switches one member on and off writes a mail each time.

## D-103 — How the consoles behave: one contract for every page (2026-12-24, T-183)

The contract is `docs/design/ADMIN-UI.md`; the comparison behind it is `docs/design/benchmark/`. What it changes in earlier decisions, and what it adds:

1. A side panel with typed text asks before it closes, also for the browser's back button (refines D-88 item 3). The listener is registered in
   `instrumentation-client.ts`, because the router would otherwise change the page first.
2. A change that is easy to take back runs at once and offers "Urungkan" (archive a product, stop a voucher, change a collection, show or hide a review). Undo
   calls the seller's own service again and refuses when the record has changed since.
3. The badge of "Pesanan" is the sum of the order tiles: COD to confirm, on hold, to process, to ship, transfers to check.
4. A product's conversion rate is shown only from 20 views in the period; a link's only when clicks are known and not fewer than its orders.
5. The amount of an order in Seller Admin is always "Tagihan", what the buyer pays with the fee the buyer bears. The order step is the only coloured chip.
6. COD of a courier can be on only while that courier is on; both are saved together or not at all.
7. The product editor sends no state; the state changes only from the header menu. Theme, layout, accent and logo are saved by one action with one audit row.
   Store profile and public contact are saved together.
8. "Akun penyedia" is called "Akun & rekening" for sellers.

## D-105 — The three homes show the road something travels (2026-12-24, T-184)

The owner chose the direction from mockups: the way of an order plus the goods on a shelf.

1. Seller home: **Alur pesanan** has five stages: Konfirmasi, Proses, Kirim, Di jalan, Selesai. Confirming and processing are separate steps. Up to four orders
   per stage (`FLOW_MAX`), oldest first, open in place below the ribbon with the next step of that order; Selesai shows the newest first. Each stage links to its list,
   so the page works without JavaScript.
2. Every order in the flow comes from `listOrders`, so a stage shows only orders its list also shows: first name and area, never phone or address as text. "Chat pembeli" is the same WhatsApp link as in the
   order list, for the same right (`orders.read`), and so carries the number. When both COD and transfers wait, the stage names both lists.
3. **Etalase** shows product photos: what sold in the period (30 days when the period sold nothing) and what needs a look.
4. Left the home because Analitik or the order list has it: latest orders, order states, latest sales, sales sources, visit funnel, shipping panel.
5. A money panel shows only when money counts. Test orders stand in the flow but are never money.
6. Owner home: **Perjalanan toko** (Masa coba, Berlangganan, Telat bayar, Langganan mati). Affiliate home: **Perjalanan komisi** (Belum siap dibayar, Siap dibayar,
   Sudah dibayar toko, Sudah kamu terima; Disengketakan only when there is one). Both replace a share bar and use `components/stage-ribbon.tsx`.
7. A chart with nothing in either period gives its room back; the figures stay.

## D-104 — Owner console: steps that need a second person run from the stored request (2026-12-24, T-183)

1. The page sends only the subject and the request id. The server checks action, subject, requester and hash, and uses the approval in the transaction of the
   write. This now also covers plan price, marking an invoice paid, ledger adjustment, manual COD completion, shipping margin and settings, Mengantar
   production and sensitive grants. Only the requester can run it, once. The AutoLaris production form still takes a typed approval number (gateway off).
2. Suspending a store asks for its name; the server compares it.
3. A ticked COD order means "paid in full in the courier report". One wrong line stops the batch.
4. A route opened without anybody using a right (the badge counts, an unknown address) is `passive`: it leaves no last use for the access review.
5. Withdrawing a permission writes its own audit row with the reason; one reason may cover several permissions of one person.
6. The form token is bound to the session and to the chosen store. A form opened for one store cannot save into another after switching.

Changes or refines: [ADR-0011](adr/ADR-0011-owner-console-scope-and-account-governance.md) (noted there on 2026-12-31).

## D-106 — Mail goes through Cloudflare Email Sending (2026-12-24, owner; replaces D-78 item 1, T-185)

1. **One provider.** The owner chose Cloudflare over Resend. The Resend code is gone. The worker makes one REST request per message, without an SDK, and is the only process with the account id and the token ("Email Sending Write").
2. **No blind second try.** The API documents no idempotency key. Only answers that prove nothing was sent are tried again (429, 409 `10206`, 503 `10100`). After any other server error or a lost connection the job turns `unknown` and an operator decides, so nobody gets a message twice.
3. **Bounces.** An address the provider bounces or suppresses in its answer is recorded as bounced. A bounce that comes later is not received yet.
4. **Needs.** The sender domain is enabled for Email Sending in the account that holds its zone. Sending to any address needs the Workers Paid plan; the free plan reaches verified addresses only. New accounts start with a daily quota Cloudflare does not publish. The product is in beta.

## D-107 — What the dashboards hold follows from checked needs (2026-12-24, T-186)

The owner asked to finish the consoles locally before Cloudflare, from research. `docs/design/DASHBOARD-NEEDS.md` is the list and the order of work.

1. A need is built only when the code lacks it and it shortens a daily job or prevents a loss. 122 needs were compared with the code.
2. The menus stay complete. Folding products, stock and collections together, and removing the board view, were proposed and rejected.
3. The four-eyes steps stay, also for a team of one to three. A review proposed to drop them.
4. A mark in the order list never carries a phone number or a proof file; it only says that something waits.
5. What needs a decision on money or a write to a courier account is a question in section 8 of that page, not code.
6. Margin is what stays with the store minus the cost at the sale. It is shown only for a paid order that was not cancelled or returned and whose lines all have a cost; other orders are counted beside the sum, never treated as zero. The cost is copied at the sale, so filling it in later does not change earlier orders.
7. A note about a customer hangs on one order and goes when that order is erased. The buyer's data export holds the text without its author.
8. A published notice cannot be reworded, only ended, so every seller read the same words.
9. Ceiling: which stores cannot sell yet is read from the setup rows of every active store on each load, not stored; keep a flag when there are thousands of stores.

## D-108 — The company is a PKP; fakturs are made by hand in Coretax (2026-12-25, owner; T-202, ADR-0012 section 10)

1. The operator, CV Teknologi Memakmurkan Negeri, is a PKP. Its NPWP, PKP date and address were not given; the console shows them as "belum diisi" and nobody fills them in by guess.
2. A person makes every faktur in Coretax and records number and date in the Owner console. No connection to Coretax and no file upload.
3. A seller may give its tax data and may pay without it. Reason: asking must not stop a payment. The operator asks for it before making the faktur, because a wrong buyer cannot be repaired by a replacement (PER-11/PJ/2025 Pasal 48 and 49).
4. Plan prices are whole hundreds of rupiah, so the legal form of the PPN never differs from the stored amount.
5. The faktur records are a table of their own, not `tax_document` (ADR-0012 section 10).
6. The list with full tax data needs `tax.manage` and a reason, not a second person.
7. Our reading, not confirmed by an accountant: one faktur per payment for the whole term, dated when the money arrived; no faktur without a buyer.

Ceilings: at most 1,000 invoices per file; the due date ignores holidays.
Revisit when: an accountant answers `docs/legal/README.md` section 5, or there are too many fakturs to type.

## D-109 — Public pages may name Mengantar; a lapsed store is led to its subscription (2026-12-25, owner)

1. The public pages for a future seller (home, Fitur, Harga, Cara mulai, Tentang) and the legal pages (terms, privacy) may name Mengantar. Reason: the seller must bring its own account, and the privacy page has to say who receives the data. Before this only Seller Admin named it (ADR-0013 section 8).
2. Everything a buyer sees still names no provider, and so do the affiliate terms, the contact page and the shared public layout. AutoLaris is named on no public page. `t48-copy-guard.test.ts` lists the pages one by one.
3. In a store whose subscription lapsed, the red bar about orders that wait more than 3 days says "Perpanjang langganan" and opens Langganan. "Proses sekarang" led to a list where nothing could be changed.

## D-110 — Behaviour chosen while closing the launch gaps (2026-12-26, T-205 to T-209; confirmed by the owner on 2026-12-26)

1. **A dearer subscription starts later.** An increase of any term starts at 00:00 WIB of a day at least 14 full days after it is applied (section 12 of the public terms). The waiting price is not a plan version. A lower price may start at once.
2. **Notices by e-mail** go once to each owner of an active store that is not a demo store. An owner whose stores are all suspended gets none.
3. **Mail to a store.** Parcel problems are gathered for 10 minutes into one mail per store. "Stok habis" goes at most once per product and WIB day, and only for a product on a published landing page.
4. **"Perlu refund"** lists a cancelled or returned order of a store that holds its own money, while what the buyer paid is more than the refunds noted. It is information; Bukalaris moves no money (D-27, D-32).
5. **Hiding a variant** replaces deleting it: orders keep their history. The last visible variant and one in a running flash sale cannot be hidden. Hidden stock counts for nothing a buyer or an alert sees.
6. **Closing for a holiday** is a WIB date (at most 90 days ahead) compared with the database clock when read; no job reopens the store. Buyer orders are refused under the store lock; chat orders entered by the seller continue.
7. **Retention periods** have minimums that keep a feature working. No period was set: Q-11 stays with the owner and an adviser.

8. **A store the platform suspended gets no new subscription invoice and no billing notice** (T-209; the owner asked for it on 2026-12-26). An invoice that was already unpaid stays until its period ends and then lapses. Its billing state still follows the dates, and time already paid for keeps running. After the suspension only the current period is billed.
9. **A store closed for a holiday is out of stock** in both product feeds and in the product page's structured data until it opens again (T-209; the owner asked for it on 2026-12-26). Stock itself does not change.

10. **Time already paid for, and the grace, are not given back after a suspension** (the owner, 2026-12-26). The owner decides any exception case by case; nothing is built for it.

## D-111 — A landing page may show a YouTube video, loaded only after a tap (2026-12-29, T-212)

1. The only new outside address of the content security policy is `https://www.youtube-nocookie.com`, for frames. No script of YouTube runs on our pages.
2. Nothing is requested from Google before the buyer taps the video; without JavaScript it is a plain link. The privacy page names YouTube for this case.
3. The seller pastes a link; only the video id is stored. Any other address is refused, so the block cannot frame another site.
4. Uploading video files is not offered: storage and bandwidth would grow with the ads of one store.

## D-112 — Quantity price: one step per variant, and the lowest price wins (2026-12-29, T-213)

The owner asked to complete validated gaps from research. This rule was chosen while building; the owner confirmed it on 2026-12-29.

1. A variant may have one step: from N pieces (2 to 99) every piece costs the lower price. It counts the pieces of that variant in one cart line, not a mix of variants.
2. It never stacks with a flash sale: the buyer pays the lower of the two. A voucher works on what remains.
3. The server decides the price from the quantity, at checkout as in the cart. A step that is not lower than the normal price is ignored, for example after the normal price was cut.
4. Correcting an order to another variant compares the price at the ordered quantity, in the service and in the database.

Ceiling: one step. Move it to a table when a seller needs more steps.

## D-113 — No affiliate code at checkout, and a checkout with less text (owner, 2026-12-29, T-215)

The owner found the checkout too wordy and said the affiliate code does not belong there.

1. Commission comes from affiliate links only. The checkout has no code field and ignores a code posted by hand; the portal no longer makes or shows codes. This replaces "a valid typed code wins" in ADR-0009 and ADR-0015.
2. The window, self-referral, blocks and the frozen commission stay as they were. The table and the services for codes stay too, unused, so nothing recorded before is lost.
3. Every line on the checkout must change what the buyer does. What stays: the total with the COD fee, what to hand the courier, who is paid, that a courier does not take COD, and how long unfinished data is kept.
4. The address is asked as on the owner's other shop: the kecamatan is searched, its kelurahan are picked from a list, and the postal code follows from the kelurahan and cannot be typed. A kecamatan with one kelurahan, or a search for one kelurahan or postal code, fills all three at once. Typing another kecamatan drops the earlier choice and its couriers.
5. The courier's search answers at most 50 rows and has no next page. When the list of a kecamatan may be cut off, a second search on the postal prefix completes it, and one single row is never chosen for the buyer.

## D-114 — The phone view follows the owner's other shop, in a calm look (owner, 2026-12-29, T-216; extends D-93, D-95 and D-89)

The owner asked for the mobile layout of their other shop with the visual calm of Shopify's Dawn theme. The patterns are taken, not its colours, texts or decoration. It applies to the theme Etalase and to the checkout below the two-column width; Butik keeps its own header, and a wide screen stays as it was.

1. A bar at the bottom leads to Beranda, Kategori, Promo (when the promo page is on) and Menu. A page with a bar of its own (buy, cart, order) shows that one instead: never two bars. A store with an empty header menu has none.
2. The home page shows the search field in the header. Elsewhere the icon stays.
3. "Kategori" is the search page without a word searched for: the collections, then the newest products.
4. A product page starts with the photo; the way back lies on it.
5. The variants carry no price, in both themes. The price and the flash sale above them follow the chosen variant, and the cheapest available one is chosen at the start, because the product's card names its price. Without JavaScript each variant names its own price.
6. In the cart the total and "Checkout" share one line. In the checkout the total and "Buat pesanan" stay at the bottom of the screen for the whole form, and "Rincian pembayaran" lists the parts of the total.

Left out on purpose: WhatsApp in the bar (D-95), a cart button on the product cards and a sheet for the variant choice.

## D-115 — Landing pages have no FAQ and follow a selling order (owner, 2026-12-29, T-217; extends D-111)

The owner wants landing pages without a FAQ and pointed to another shop's pages as the pattern. The order of the sections is taken, not its texts, colours or decoration.

1. "Tambah blok" no longer offers a FAQ. A page that already has one still opens, saves and renders: nothing a seller wrote is removed.
2. Three blocks are new: the signs of the problem, steps to use the product, and a guarantee strip of at most four. They hold the same data as the benefits.
3. The blocks are offered in the usual order of a selling page: opening, problem, benefits, picture, video, steps, testimonials, guarantee, order.
4. Left out on purpose: notices of other people's purchases, "verified" marks and stars without a review behind them, and invented chats (D-93).
5. A new testimonial starts with "Tulis kata pembeli di sini." instead of a made-up quote.
6. The opening has no button under its subheadline (owner, 2026-12-30). "Pesan" in the header and the block "Tombol ajakan" lead to the order section.
7. Pictures and the video cover run edge to edge (owner, 2026-12-30). The page is one column of at most 44rem on a tinted ground, so on a wide screen a picture fills the column: a 4:3 photo across 1280 px would be 960 px high. A portrait video stops at 26rem.
8. Sections alternate white and neutral grey; the seller's accent marks the buttons, the ticks and the chosen variant only. The order section has no box around it.
9. The landing page asks for the variant and the quantity. Address, courier and payment are asked on `/checkout`, the same page the store uses (owner, 2026-12-30).

## D-116 — Three themes, each with its own settings (owner, 2026-12-29, T-218; supersedes D-90)

The owner asked for a "Tema" menu with exactly three themes and settings inside each: the present one, a clean minimal one in the manner of Shopify's Dawn, and one in the manner of Pinterest. Only layout patterns are taken: no name, logo, text or code.

1. **Etalase** (many products, offers first), **Minimalis** (one large picture, few words; it replaces Butik, and stores on Butik move to it) and **Galeri** (a wall of photos in their own height).
2. Every theme keeps its own look while another is in use. The content (announcement, chosen collection, story) belongs to the store and shows in every theme that shows its part.
3. A theme offers only choices that suit it: headings, corners, ground, photo shape, columns, logo, rating, bottom bar, and the order of the home parts. The product list cannot be left out.
4. The home part "Ulasan pembeli" shows the newest reviews whatever their rating (D-93).
5. The public shop reads the saved theme only. A draft shows in the seller's preview and nowhere else (D-56).

Changes or refines: [ADR-0003](adr/ADR-0003-curated-store-builder-boundary.md) (noted there on 2026-12-31).

## D-117 — Changing an open order replaces it (2026-12-30, T-222; confirmed by the owner)

"Ubah pesanan" lets a store member change the area, courier, quantity, items or payment of an order nobody has confirmed, paid or booked. The amounts of an existing order stay frozen; the change ends that order and places a new one in one transaction, and the new one names the old one (`order.replaces_order_id`, migration `0070`).

1. Offered for COD orders that wait for confirmation or are on hold, and for unpaid transfers without a proof that waits to be checked. Confirmed, paid and booked orders stay as they are.
2. Every price is computed again from today's prices. The form shows the old total beside the new one before it is saved.
3. The use of a voucher or a flash sale is not given back (D-84), and no affiliate or ad source moves to the new order (D-101 point 3). The form says so for a voucher, a flash sale and an affiliate.
4. A replaced order is `cancelled`, but counts as no cancellation: not in the COD risk of a phone number, nor in any figure or message. The buyer gets one mail, about the change; when the new order has another e-mail address or none, the old address is told that the old order is cancelled.
5. The buyer's old status page names the number of the new order and does not link to it: whoever holds the old link does not thereby get the new one.
6. A change starts from what the member saw. When a colleague corrected the order in between, the change is refused.
7. Ceiling: the Purchase signal already sent to an ad platform keeps the value of the old order.

A replacement parcel after delivery (FEAT-8) is not built; it waits for the return terms. "Bantuan" says how a store sends one today.

## D-118 — Subscription income of a month, and the company on the invoice (2026-12-30, T-222; point 1 confirmed by the owner)

1. A month of subscription income and PPN counts by the WIB day the money arrived: the recorded transfer date, else the day of settlement. The faktur register and the Owner home use the same rule. The home also counts paid invoices without PPN, which the register does not hold.
2. The printed invoice shows the newest company name and registered address, read at that moment, so a reprint of an old invoice shows them too. It never shows the NPWP. Where nothing is filled in, the fixed text of the site stands.
3. The seller's invoice CSV carries the amounts of the invoice page under the column names of the faktur CSV. Its headers are now Indonesian.

Changes or refines: [ADR-0012](adr/ADR-0012-platform-tax-workflows.md) (noted there on 2026-12-31).

## D-119 — The Bukalaris logo: the name, with one awning scallop, and BL as its icon (owner, 2026-12-31, T-223)

1. The logo stays the word "Bukalaris" (D-57 §3), now drawn from the outlined letters of Geist Bold, so it looks the same without the font. The dot of the "i" is one scallop of the shop awning. One colour at a time: blue, white or ink.
2. The icon is "BL" from the same letters, white on the brand blue: browser tab, phone home screen. The slogan is "Buka Toko Langsung Laris" and stands under the logo in the public footer and on the share picture.
3. It stands on the public site, the sign-in pages, the three consoles and the subscription invoice. A page of a store and the checkout keep the store's own logo (D-69); a store without a logo shows the BL icon in the browser tab, where the framework's icon stood before.
4. `components/brand/logo.tsx` draws it. `docs/brand/` holds the SVG and PNG files to hand out.

Revisit when: the owner commissions another logo, or the name is registered as a trademark in another form.

## D-120 — A custom theme belongs to one store (owner, 2026-12-31, T-224)

1. Beside the three themes of D-116 there are two places, Custom A and Custom B, for a theme Bukalaris makes for one store. Until a store orders a design they draw Etalase.
2. Only the Owner console gives or takes one (`tenants.manage`, with a reason, in the audit trail). Giving it only offers it; the seller puts it in use. A store without it does not see it, and the server answers "not found" when it asks for it.
3. The database holds the same rule: `store.template` is one of the three public themes or equals `store.custom_template`, and the app role may not write that column.
4. Taking back a theme that is in use returns the store to Etalase in the same step. Settings and content stay, so giving it again brings the look back.
5. Products, prices, promotions, checkout, payment and shipping are the shared ones. There is no free HTML or script field.

Revisit when: a store orders a design, or more than two different designs are in use at once.

Changes or refines: [ADR-0003](adr/ADR-0003-curated-store-builder-boundary.md) (noted there on 2026-12-31).

## D-121 — The store's addresses are Indonesian (owner, 2026-12-31, T-227)

1. A store page is `/produk/<slug>`, `/kategori/<slug>`, `/cari` or `/keranjang`; pages stand at the root (D-122). `/promo`, `/checkout`, `/lp/<slug>`, `/o/<token>` and `/r/<token>` stay: the first two are the words buyers use, the others are short links in ads, mails and chats. Consoles, feeds and the Storefront API keep their paths.
2. The English addresses of before answer one 308 that keeps the query and, where a store has its own domain, goes to that domain in the same step (`currentStorePath` in `packages/db/src/platform/host.ts`). They are kept without an end date. A stored promo button with an old address is read as the new one; no row is rewritten.
3. A product whose address is left empty gets it from its name, also in an import; `-2`, `-3` follow when the store uses or used it. Before, it was the catalog id. Existing products without one keep the catalog id until they are saved in the editor; the catalog id keeps leading to the product (D-8).
4. For search engines: product and category pages carry a `BreadcrumbList`, share previews say `id_ID` and the store's name, `/promo` has a canonical, and search results (`/cari?q=…`) are `noindex, follow`. There is no `hreflang`: a store has one language.

Ceiling: a renamed product reached through an old English address takes two redirects.

Changes or refines: [ADR-0008](adr/ADR-0008-platform-architecture-and-routing.md), [ADR-0014](adr/ADR-0014-two-registrable-domains-and-custom-domain-target.md) (noted there on 2026-12-31).

## D-122 — Pages at the root of the store, and a blog (owner, 2026-12-31, T-228)

1. A page of a store is `/<slug>`, without a word before it. `/pages/<slug>` answers one 308 to it. A page may not take the first word of another address (`RESERVED_PAGE_SLUGS` in `packages/db/src/platform/host.ts`: the reserved roots, `produk`, `kategori`, `cari`, `keranjang`, `promo`, `blog`, `logo`). A new word at the root of a store has to be checked against the pages that exist before it is added.
2. Articles are at `/blog`, `/blog/kategori/<slug>` and `/blog/<slug>`. An article is a row of `page` with kind `post`, so draft, live version, stale-save refusal and preview are the ones of pages (D-48). It adds a cover from the store's pictures, one category and the day it was first published. Pages and articles share one set of slugs per store.
3. One category for each article, optional, typed by the seller with the ones in use offered. No tags: a store has few articles, and a tag page with one or two of them is a thin page that nobody maintains.
4. The blog appears in the automatic footer and in the sitemap once an article is live. An empty blog is a 404. Articles carry `BlogPosting` data with the store as author; there is no author field, because naming a person is the seller's choice and nothing asks for it yet.

Ceiling: no comments, no feed, no scheduled publishing, no product block inside an article.

Changes or refines: [ADR-0008](adr/ADR-0008-platform-architecture-and-routing.md), [ADR-0014](adr/ADR-0014-two-registrable-domains-and-custom-domain-target.md) (noted there on 2026-12-31).

## D-123 — How the mails look and speak (owner, 2026-12-31, T-229)

1. A mail is written and stored as plain text. Its HTML is made from that text when it is sent (`packages/db/src/ops/jobs/mail-html.ts`), so every mail has one look, no sender builds markup, and a one-time link is stored once. Mails about an order also carry a table of what was bought.
2. One frame: logo, one white panel with a title, short sentences, facts as rows, one button with its address under it, and a quiet last line. A mail to a buyer carries the store's name instead of the Bukalaris logo (D-57). The logo is a PNG at `/brand/bukalaris-email.png`, because mail programs do not show SVG.
3. A button is made only for an address of our own surfaces or for the support WhatsApp number. An address in a store name or a note stays plain text. A list of parcels has a link for each and no button that would favour one.
4. Words are everyday Indonesian: say what happened, then what to do. The meaning of a warning about money, access or safety is never shortened away. The last day of an invoice period is written as the last day that is paid for.
5. Mails come from an address nobody reads. Every one says so, and names the support contact once it is set.

Ceiling: light colours only; no picture of a product; no unsubscribe link, because all mails are about an account or an order.

## D-124 — The buyer may end an order until the seller confirms it (owner, 2026-12-31, T-231)

The owner: only while the order is not confirmed and not processed, and the voucher use comes back.

1. On the order-status page a buyer can cancel an order that waits for confirmation, is on hold or waits for payment. The form refuses an order that is paid, confirmed, booked with a courier or closed, one with a transfer proof the seller has not answered, and one that ever had an online bill.
2. It runs through the one status writer under the order's row lock: stock returns once, the seller and the buyer are told, and a second press changes nothing. If the seller confirms at the same moment, one of the two wins. The history says `buyer:order-link` and one of five fixed reasons; nothing a buyer types reaches the seller.
3. **The voucher use is given back in the same transaction, for the store's limit and for the buyer's own.** This is new for this path only: a cancellation by the seller, an expired order and a replaced order keep the use (D-84 item 7 stands for them). The redemption row stays as evidence with `released_at`; the database lets it be set once, and only for an order its buyer ended. An ended voucher gets its use back but stays ended.
4. The limit is RL-ORDER-CANCEL in `docs/16-OBSERVABILITY-RATE-LIMITING.md`.

Ceilings: the quota of a flash sale stays used, because the decision names the voucher. After the seller corrected the phone of the order, only the store's limit gets the use back and the buyer's own does not (accepted by the owner, 2026-12-31): the number it was counted under is no longer known, and taking one from the new number would be somebody else's. A buyer can hold and release stock again and again within the limits of checkout.
The ceiling about the flash sale quota ended on 2027-01-01: D-133.

Changes or refines: D-84 item 7.

## D-125 — The order-status page leads back to its store (owner, 2026-12-31, T-231)

1. The page links to the store it belongs to, in the head and below the order, while the store is open. This replaces the rule of T-36 (D-53) that it offers no navigation.
2. The reason for that rule stays: the address of the page opens the order. Every link from it to the store carries `no-referrer`, so the store's ad scripts never read that address.

## D-126 — No Meta Pixel without JavaScript (owner, 2026-12-31)

The `<noscript>` image of the Meta Pixel is not added. It would send a visit without the checks the script makes first (where the store may send, which page, which event) and cannot carry the event id that joins it with the server's event. Purchases are sent by the server and do not depend on it.

## D-127 — A store that is behind with its subscription may end a promotion (engineering, 2026-12-31, T-46)

Taken by the engineering side on the owner's instruction of 2026-12-31 to run the best recommendation.

1. The store owner can disable a voucher or a flash sale while Seller Admin is read-only. Making one, changing one and switching one on again stay refused until the subscription is paid.
2. Reason: a debt must never force a store to keep giving a discount.
3. It is a capability of its own, `promotions.stop` (store owner only, in `BILLING_READ_ONLY_ALLOWED`), as D-49 did for taking access away.

Ceiling: the promo page itself (its texts, banner and featured collections) stays closed while read-only.
To reverse: take `promotions.stop` out of `BILLING_READ_ONLY_ALLOWED` in `packages/db/src/platform/scoped.ts`.

## D-128 — Revoking a channel does not take a cart from a buyer who already holds it (engineering, 2026-12-31, T-19, IAM-11)

Taken by the engineering side on the owner's instruction of 2026-12-31 to run the best recommendation.

A revoked channel makes no new calls and its unused hand-offs are refused. A cart that was already handed to a buyer can still be ordered until it expires. The buyer did nothing wrong, and price, stock and promotions are read again when the order is placed. This is how the code already worked; a test holds it now.
To reverse: refuse at checkout a cart whose hand-off belongs to a revoked channel.

## D-129 — Emergency access lasts one hour at most (engineering, 2026-12-31, T-63, PRIV-9)

Taken by the engineering side on the owner's instruction of 2026-12-31 to run the best recommendation.

A request for emergency access names 1 to 60 minutes; the service refuses more. Longer work is a new request with a new approval. One hour is long enough to repair something and short enough not to be forgotten.
Ceiling: the limit is in the service, not in a database check, and an approval given before this change keeps its length.
To reverse: change `BREAK_GLASS_MAX_SECONDS` in `packages/db/src/ops/accounts-governance-reveal.ts` and the field on `/admin/staff/break-glass`.

Changes: the part of the account governance decision (T-63) that said no maximum is invented.

## D-130 — ADR-0001, ADR-0002 and ADR-0003 are accepted (engineering, 2026-12-31, T-4, T-86)

Taken by the engineering side on the owner's instruction of 2026-12-31 to run the best recommendation. One commerce core for many stores, one store per checkout, and a store builder with fixed parts are what the code has done since M1. Accepted as decisions, not as proof that every sentence is built.
To reverse: a new ADR that supersedes the one concerned.

## D-131 — The requirements that are built are accepted, the others say what they are (engineering, 2026-12-31, T-4, T-86)

Taken by the engineering side on the owner's instruction of 2026-12-31 to run the best recommendation. Only the status lines change; no text of a requirement does.

1. Accepted, because the code follows them: PR-3, PR-7, PR-18, PR-24, PR-26, PR-30, API-1 and API-2. An operation without `x-implemented` in `docs/openapi.yaml` stays a proposal.
2. Deferred, because nobody asked for them now: PR-6 (marketplace approval) and PR-29 (storefront of an affiliate).
3. Superseded for stores on their own accounts: PR-23 (D-27).
4. Left open, because they need an outside answer: PR-25 (legal basis for saving contact data before an order, Q-11) and PR-31 (tax, the adviser).

To reverse: change the status line of the one concerned and note it here.

## D-132 — COD stays chosen; couriers without it are locked (owner, 2027-01-01, T-237)

The owner wants COD to stay what the buyer chose. Replaces the first rule of T-237, where the payment followed the courier.

1. While COD is chosen, a courier without COD is shown with the reason and cannot be picked. Paying by bank transfer or online unlocks it, and a line above the couriers says so.
2. Choosing COD beside such a courier moves the courier to the one checkout opens with, and says why. The payment method never changes by itself.
3. The lock needs JavaScript. Without it nothing is locked, because nothing could unlock it; the server refuses the pair as before. Totals and server rules did not change.

This is a choice for this product, not a convention: in the platforms with public documentation (WooCommerce, Berdu, COD apps for Shopify) the courier decides whether COD is offered. No usable source was found for the large marketplaces.

To reverse: `settle` and `CourierRadio` in `order-totals.tsx`.

## D-133 — A cancelled order gives its flash sale quota back (owner, 2027-01-01, T-238)

The owner said yes to the recommendation of T-235 item 10.

1. **The flash sale quota follows the stock: it comes back whenever an order becomes `cancelled` before delivery.** That is a cancellation by the buyer, a rejection or cancellation by the seller, an unpaid bank transfer or gateway order that expires, and a courier cancellation that ends the order. It happens in the same transaction, once per order line, and gives back exactly the pieces that were taken.
2. **It does not come back** for a returned parcel or a failed delivery, for a courier booking that is only released, or for an order that another one replaced (D-117): the new order takes its pieces before the old one ends.
3. The voucher rule does not change: only the buyer's own cancellation gives a voucher use back (D-124).
4. A sale that ended or is switched off only counts down; nobody gets its price again. A sold-out sale that still runs opens again at its price. A normal price that fell to or below the flash price since does not stop a cancellation.
5. The redemption row stays as evidence with `released_at`. The database sets it once and only for a cancelled order without a replacement, and lowers `sold_count` itself; the app and the worker cannot lower it.
6. Quota lost before this decision stays lost. The seller can raise the quota of the sale.

Why: keeping the quota was never decided on its merits. A flash sale has no limit per buyer, so a fake order used the quota up for good, also after the seller rejected it. That hurt the shop and honest buyers, not the one who placed it. The storefront also prints "Terjual N dari M" from this counter, and only true numbers are shown (D-93).

Ceilings: a buyer can hold quota and let it go again, within the limits of checkout, as with stock. A fake COD order that nobody handles keeps its quota. The app's own database login could still write a redemption row for a cancelled order and release it; no service does that, and that login may already raise the quota of a sale, so it gains nothing. The voucher tables have the same limit. The answer to both is a flash sale limit per buyer, which is not built.
To reverse: take the two calls of `releaseFlash` out of `packages/db/src/seller/commerce/orders.ts` and `lockOrderFlash` out of `buyer-cancel.ts`, and put the sentence in the flash sale form back. The column and triggers can stay unused; quota already given back is not taken again.

Changes: D-84 item 7 and the ceiling about the flash sale quota in D-124.

## D-134 — A Mengantar account on request, and no partner detail in public (owner, 2027-01-01, T-239 to T-241)

The owner said yes to the recommendation of the Round 4 research.

1. A store may ask Bukalaris to open its Mengantar account, with consent first; pasting an own key stays. The rules are [ADR-0018](adr/ADR-0018-optional-mengantar-account-creation.md).
2. Nothing registers a store by itself (T-239), and the code of the old Partner model is removed (T-240). Tables and applied migrations stay; orders made on an old account keep it.
3. The detail of Mengantar's partner programme is taken out of the current documents and code. The history is not rewritten.
4. No call is made until a new credential of Bukalaris's own exists. This ends D-31 item 1.

Changes: D-31 item 1; D-80 item 2 for this feature only; T-118 becomes "remove the old model, keep the narrow new connection".
To reverse: do not build or switch on the onboarding. The removed code is in the history; ADR-0007 says why it should not return.

## D-135 — How a store asks for, leaves and reconnects its Mengantar account (2027-01-01, T-241 part 2)

Product choices inside ADR-0018, taken on the standing instruction to choose and record.

1. A store without a key sees two equal ways on `/seller/payments`: ask Bukalaris to open an account, or paste its own key. The second never depends on the switch.
2. The consent has two parts that are both ticked: which data is sent, and the terms. The words are pinned to their version by a test; new words need a new version.
3. Disconnecting removes the key here and leaves the account at Mengantar. Connecting it again is for the owner who asked, while the login e-mail is still the same. It takes one step-up for the request and one for the key. Any other owner pastes the key.
4. An owner who already had an account opened for this address is sent to "Sambungkan lagi" instead of getting a second one, also when a pasted key closed that request. The database refuses the second request as well.
5. Opening accounts is turned on by two operators and turned off by one, with a reason. Turning it on takes up the requests that waited.
6. The e-mail of a request is shown to the owner who gave it, not to another owner of the store.

Why: a second account for one address splits the seller's balance and history, and a switch that stops something must be quick while one that starts it must not.
To reverse: leave the switch off. The rule of item 3 is one block in `mengantar_request_guard` (migration `0078`); a later migration can take it out, and the store then pastes its key.

## D-136 — Staging holds demo data only, and counts it (T-242, 2027-01-01)

1. Staging runs the demo seed alone. The plain test stores of `seed.ts` belong to the browser tests.
2. The Owner console leaves `demo-*` stores out of its figures everywhere, except where `DEMO_IN_FIGURES=1` is set. Only `docker-compose.staging.yml` sets it. Mails and alerts to demo stores stay off there too.
3. The live site gets no demo data. `seed-demo.ts` refuses `NODE_ENV=production` and a database that is not local.

Why: a staging with only demo stores would otherwise show an Owner console full of zeros.
To reverse: remove the variable from the compose file, and put `node src/seed.ts &&` back in front of the seed command.
