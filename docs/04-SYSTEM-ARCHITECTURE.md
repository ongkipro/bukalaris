# Bukalaris System Architecture

| ID | Statement | Status | Owner | Review owner |
|---|---|---|---|---|
| ARCH-1 | Bukalaris initially delivers the Owner console, Seller Admin (Seller CMS), and Storefront; Buyer Account, Marketplace, and Affiliate surfaces are later scope. | Superseded (2026-10-27) by ADR-0008, PR-7, PR-28 | Architecture owner | Architecture owner; self-review by the author on 2026-10-28 against ADR-0008 and the repository, no independent reviewer yet; runtime and diagram approval not claimed |
| ARCH-2 | A trusted commerce core owns authorization, tenant context, catalog/order state, provider orchestration, jobs, and audit records. | Proposed | Architecture owner | Architecture owner; self-review 2026-10-28, no independent reviewer yet |
| ARCH-3 | Public hosts resolve to a single store or to the Bukalaris marketplace before content/data access. | Superseded (2026-10-27) by ADR-0008 section 3 and 08 DOM-5 | Platform owner | Architecture owner; self-review 2026-10-28, no independent reviewer yet |

ARCH-1 and ARCH-3 above, the first diagram and the "Stack and application
boundaries" section below are **historical** (the 2026-09 recommendation, kept
for traceability). The current target is one Next.js application with surface
routing (ADR-0008, TD-7, D-2 as refined, D-12): Owner console `owner`, Seller
Admin `app`, Affiliate portal and storefront, Buyer portal, checkout, Update Log
and seller storefronts, all in `apps/web`, with the worker as a second process of
the same image. There is no marketplace host: Bukalaris is an online-store
platform, not a marketplace (D-12). `apps/bos`, `apps/app`, `apps/storefront`,
`apps/checkout` and `apps/worker` as separate applications and the Astro
rendering recommendation are superseded; the three-role database isolation
(ADR-0005) is implemented. ARCH-2 still holds.

> **Direction change (D-28, 2026-11-14, ADR-0014):** platform surfaces stay on `bukalaris.com` (`PLATFORM_ROOT_DOMAIN`); native storefronts move to `<store-slug>.bukalaris.id` (`STORE_ROOT_DOMAIN`), and a seller custom domain is a CNAME to `cname.bukalaris.id`. Cart, checkout, confirmation and order status are served on the store host; `checkout.bukalaris.com` remains for the hand-off from independent storefronts. Host statements in this document that put storefronts under `bukalaris.com` describe the earlier single-root model. Status (2026-11-23): T-102 and T-103 merged.

> **Direction change (D-27, 2026-11-14, ADR-0013):** the commerce core calls Mengantar and AutoLaris with each store's own sealed key; buyer money and COD cash go to the seller's own provider accounts and Bukalaris holds no order money. The platform's own AutoLaris account is used for subscription invoices only. Money-flow statements in this document that describe a seller ledger, payouts, Partner accounts, margin or cashback describe the earlier model, whose code stays, unused (D-31). Status (2026-11-23): T-104..T-107 merged.

```mermaid
flowchart TB
  SA[Owner console] --> Core[Commerce Core]
  Seller[Seller CMS] --> Core
  Buyer[Storefront and Buyer Account] --> Core
  Core --> DB[(Canonical Commerce Data)]
  Core --> Queue[Idempotent Jobs]
  Core --> Mengantar[Mengantar]
  Core --> AutoLaris[AutoLaris H2H]
  Core --> Audit[Audit Store]
  Marketplace[bukalaris.com Marketplace] --> Core
```

## Trust boundaries

| Boundary | Trusted input | Required control |
|---|---|---|
| Browser to application | Request identity, host, cart intent | Validate schema; derive store, price, stock, total, entitlement server-side |
| Storefront host resolution | Host header through known proxy chain | Normalize/allowlist host, resolve exactly once, cache by host and tenant safely |
| Seller CMS | Session and active membership | Server-side membership/capability checks; no client tenant selector trust |
| Provider calls | Server-only credentials and approved response contract | Timeouts, idempotency, redaction, reconciliation, least privilege |
| Jobs/webhooks | Provider/queue event | Authenticate before parse/side effect; deduplicate durable event/reference |
| Admin operations | Operator identity and declared reason | Confirmation where risk warrants; immutable audit record |

> **Direction change (D-27, 2026-11-14, ADR-0013 decisions 5 to 10):** the "Provider calls" boundary uses per-store credentials. A store's Mengantar key is sealed under the `shipping_credentials` keyring and its AutoLaris key under a new `payment_credentials` keyring (AES-256-GCM, `key_id` versioning); a sealed key is opened only inside the server-side provider client and never reaches a page, DTO, log line or export. The Mengantar key travels in the URL path, so the client strips the raw and URL-encoded key from every error, log entry and trace. The provider origin comes from the account's `environment` (`sandbox` or `production`) and server configuration, never from seller input. Status (2026-11-23): T-104..T-107 merged.

> **Direction change (D-28, 2026-11-14, ADR-0014 decision 2):** "Storefront host resolution" works on two roots: exact platform hosts on the platform root first, then `<label>.<STORE_ROOT_DOMAIN>`, then a verified custom domain; anything else fails closed (D-25), and `cname.<STORE_ROOT_DOMAIN>` is never a store. Status (2026-11-23): T-102 and T-103 merged.

> **Direction change (D-30, 2026-11-14, ADR-0016 decisions 14 and 15):** access links to seller-hosted content are untrusted seller input: `https` only, no credentials, never requested by the server, never present in storefront HTML, the Storefront API, feeds, e-mails or logs, and read only through a valid grant. Status (2026-11-23): T-111 merged; T-112 remains Planned.

## Deliberate boundaries

- A storefront has no ability to query cross-tenant administration.
- A seller cannot configure platform credentials or access another seller's
  buyer/order data.
- Marketplace discovery does not make an approved listing a platform-owned
  product, payment, or settlement obligation.
- A future connector ingests normalized records; it does not receive database
  superuser/network access.

> **Direction change (D-27, 2026-11-14, ADR-0013):** a seller still cannot configure platform credentials, but the store owner now configures the store's own Mengantar and AutoLaris keys (`integrations.manage` plus a fresh step-up); store A cannot read, use or replace store B's key. Status (2026-11-23): T-104..T-107 merged.

## Stack and application boundaries

Status: **Historical**, superseded 2026-10-27 by ADR-0008 and TD-7; not the build
target. Kept for traceability.

Decision, 2026-09-25: Next.js App Router, TypeScript with strict checking,
shadcn/ui, and Tailwind CSS are selected for the admin applications.
Recommendation: Use the following monorepo layout, with one commerce core and
one PostgreSQL database. Paths are proposed locators. What exists on `main`
(2026-10-07) is a single Next.js app `apps/web` serving every surface and one
package `packages/db` (DECISIONS D-2, deliberate ceiling); the worker and the
maintenance command are `packages/db/src/worker.ts` and `cleanup.ts` run from
the same image with a different command. The row-by-row route map is ARCH-5.

**Superseded (history kept):** the multi-application table below (`apps/bos`,
`apps/app`, the Astro `apps/web` and `apps/storefront`, `apps/checkout`,
`apps/worker`) is superseded by DECISIONS D-2, ADR-0008 and T-51: one Next.js app
`apps/web` with route groups serves every surface, the worker runs from
`packages/db` (T-51 is implemented locally and uncommitted; nothing is deployed).
No Astro application exists and none is planned; the rows remain as the original
rationale only.

| Application | Framework and rendering | Host / role |
|---|---|---|
| `apps/bos` (superseded) | Next.js; Server Components with small interactive client leaves | Owner console (formerly Super Admin / Bos), `owner.bukalaris.com` (the interim `berkah` and `bos` labels are retired); platform operators, own privileged HTTP handlers |
| `apps/app` (superseded) | Next.js; server-first admin and Route Handlers | `app.bukalaris.com`; Seller Admin and central commerce HTTP API |
| `apps/web` (Astro, superseded; the real `apps/web` is the single Next.js app) | Astro; static marketing pages | `bukalaris.com`; product front door, future marketplace requires its own release |
| `apps/storefront` (superseded) | Astro on-demand rendering with a Node adapter | Store subdomains/custom domains; one runtime for every tenant |
| `apps/checkout` (superseded) | Next.js; dynamic, private, platform-owned layout | Recommended `checkout.bukalaris.com`; checkout and confirmation |
| `apps/worker` (superseded; now `packages/db/src/worker.ts`) | Node.js background process; no public browser UI | Durable provider reconciliation and outbox jobs |

Recommendation: Use TypeScript throughout, Tailwind CSS v4 for styling,
PostgreSQL with Drizzle for persistence, and a Node LTS runtime. Pin compatible
versions and the package manager in the first repository baseline; this pack
makes no installed-version claim. Use a single workspace lockfile.

Proposed shared boundaries: `packages/core` owns authorized business operations;
`packages/db` owns Drizzle schema, migrations and tenant-aware transactions;
`packages/contracts` owns reusable validation/types; `packages/ui` owns React
admin primitives; `packages/tokens` owns CSS design tokens. Browser bundles
cannot import database, provider or credential code. Astro uses native semantic
markup and shared tokens; React/shadcn islands are limited to interactions that
need them. A consistent appearance does not require whole-page hydration.

Next.js Server Components/Actions invoke core services directly; they do not
call their own HTTP endpoints. External clients use the versioned HTTP adapter.
First-party Astro server rendering invokes the same scoped core read services;
its minimal same-origin cart adapter invokes the same cart service. No commerce
rules are reimplemented in Astro. External storefront tokens are server-only.
Checkout alone hosts checkout-session handlers and final submission.

Recommendation: Begin with a PostgreSQL outbox and bounded worker retries rather
than a separate broker. Commit business changes and durable job intent together;
claim jobs safely, use idempotent operations, and reconcile uncertain provider
outcomes. Media uses private S3-compatible object storage with validated uploads
and an explicit public-delivery policy. Choose providers before provisioning.

## Remaining deployment choices

Hosting vendor, region, storage vendor, email/auth adapter, observability sink,
package versions and recovery capacity remain to be validated before build and
release. Prefer supported Node deployments initially; do not assume the Next.js
server can run unchanged on an edge runtime. No resources are provisioned here.

## ARCH-4 — Independent landing-page module

- Status: Proposed
- Owner: Bukalaris architecture owner
- Source: PR-9; Paduka Ongki's architecture request on 2026-09-18.
- Statement: Start with the monorepo applications above, bounded commerce modules and one
  canonical database. Landing-page independence is a rendering/content boundary,
  not a requirement for a separate deployment, database, or commerce backend.
  Seller CMS hosts Landing Page Builder. Visual editing and an MCP adapter call
  the same authorized content service. Storefront routing chooses either the
  active store theme renderer or the independent landing-page renderer.
- Acceptance: A theme switch cannot alter an LP revision or its presentation;
  UI and MCP operations enforce the same ownership, revision, and form rules.
  Public rendering reads only the published revision and excludes editor code.
- Constraints: PR-9, TD-4, API-3, UI-6, UX-7, TEN-1, DATA-1.
- Evidence: Landing pages v1 merged on `main` 2026-10-07 (T-42, `c0816b6`):
  `packages/db/src/storefront/landing.ts` (versioned typed-block document, immutable
  `landing_page_revision` rows, draft/published pointers enforced by FKs in
  `0009_wave4_rls.sql`), Seller builder SC-14..SC-16 and the independent public
  renderer SF-09 at `/s/[store]/lp/[slug]`, which sits outside the storefront
  shell (storefront routes moved into the `s/[store]/(shop)/` route group).
  `e2e/landing.spec.ts` proves the LP is unchanged when the store theme is
  switched and that the order section hands off to hosted checkout. Not done:
  visual/drag-and-drop editor, locked-form contract beyond the v1 order block,
  and the MCP adapter (T-11, T-20), so the Status stays Proposed.
- Change history: 2026-09-18 — proposed module ownership and render separation.
  2026-10-07 — T-42 scope noted; landing pages v1 merged (`c0816b6`).

```mermaid
flowchart TB
  Editor[Landing Page Builder] --> Content[Content Service]
  AI[MCP Client] --> MCP[MCP Adapter]
  MCP --> Content
  Content --> Pages[(Pages and Revisions)]
  Visitor[Store Visitor] --> Router[Host and Route Resolver]
  Router --> Theme[Store Theme Renderer]
  Router --> LP[Independent LP Renderer]
  LP --> Pages
  LP --> Form[Platform Form]
  Theme --> Commerce[Commerce Core]
  Form --> Commerce
```

### Module ownership

| Module | Owns | Must not own |
|---|---|---|
| Tenant/host resolution | Trusted store context and domain mapping | Page appearance |
| Store themes | Theme choice and standard catalog/store page presentation | LP layout or LP style defaults at render time |
| Landing pages | Page documents, independent appearance, draft/revision/publish lifecycle | Alternative price, payment, or order truth |
| Visual builder | Canvas, content/layout controls, undo/redo, draft editing | Direct database writes or published-state authority |
| MCP adapter | AI-facing schemas and delegation to content operations | Separate page format or authorization bypass |
| Platform forms | Versioned form contract, validation and allowed configuration | Overall LP composition |
| Commerce core | Catalog, cart, checkout, order and provider behavior | Editor-specific layout data |

### Proposed route and render boundary

Use the current store origin for both page types. A reserved `/lp/<slug>`
namespace is the initial proposal; it avoids collisions with product,
collection, cart, account, and checkout routes. This is not a final route API.
Resolve host and store status before looking up the LP by store and slug.

The LP route loads its own root layout, styles, and document settings. It does
not nest inside the active store theme's layout. Shared infrastructure may
include locale, consent, and commerce context without injecting theme CSS.
The public page is rendered directly; the editor's preview iframe does not
imply a public iframe. LP form submission derives store context server-side.

### Proposed save, publish, and cache boundary

1. Visual editor or MCP submits a validated document with an expected revision.
2. Content service checks membership, capabilities, schema, product/media
   ownership, protected form configuration, and revision conflicts.
3. Save creates a new draft revision; it does not change the published pointer.
4. Publish validates the chosen revision and atomically changes the published
   pointer. Failed publication leaves the previous live revision intact.
5. Public rendering uses the store-scoped published pointer. Unpublish and
   publish invalidate route/pointer caches; use no public HTML caching until
   this freshness behavior is proven. Immutable content can be cached by store,
   page, revision, and renderer version. Private previews are not publicly cached.

Editor and MCP concurrent changes return a conflict and preserve the stored
revision; never silently overwrite. Undo/redo inside the editor and persisted
page revisions are different mechanisms. Dynamic price/stock and submission
validity remain commerce-owned, regardless of cached editorial content.

### Proposed form boundary

A page stores a typed reference to a platform form and allowlisted settings,
not the form's implementation or submission code. The seller controls where
it appears and the surrounding design. Proposed protected properties are
required fields, validation, and submission behavior. Form type (order, lead,
or another purpose), optional fields, styling controls, and whether the form
can be omitted are still product decisions under T-11. Only an order form
would use the order/checkout service; do not route all forms into commerce.

For commerce forms, server validation owns product/variant eligibility,
price, stock, shipping/payment eligibility, and totals. Neither a document
nor an MCP call can override those values. The browser component provides UI
feedback; its apparent lock is not a security boundary.

### Deployment and implementation sequence

Use the proposed application boundaries above once a repository exists;
replace proposed locators with verified repository paths during implementation. Puck remains a React-dependent
editor candidate, not a mandatory rendering architecture. Use its document
shape directly if sufficient; avoid a second intermediate AST without a proven
need. Persist a schema version for controlled upgrades.

Implement in this order once authorized: independent LP route and document
renderer; content draft/revision/publish service; visual editor; defined locked
form integration; MCP adapter over those same operations. Verify theme-switch
invariance, visual/MCP round trips, cross-tenant denial, publication recovery,
and form contract enforcement before claiming this architecture implemented.

## ARCH-5 — Canonical system and page map

- Status: Current implementation index reconciled 2026-11-04 against the dirty working tree on `main` over `2ddf5d2`. Structural checks are executable; this is not runtime evidence or production acceptance.
- Owner: Bukalaris architecture owner
- Source: PR-10.
- Statement: This section owns the page implementation index. UX owns behavior,
  data contracts own entities, and TASKS.md owns execution status. Link to those
  owners instead of duplicating their details. Page IDs remain stable when a
  title or route changes; removed pages retain a replacement/retirement note.
- Acceptance: Before any page is marked implemented, its map entry has verified
  repository-relative route/layout/component, service/API, schema/query, test,
  and task links plus a checked code revision. No fabricated code paths.
- Constraints: PR-10, UX-8, DATA-1.
- Evidence: Initial M2 inventory was checked at `13f388f` / `c1adf27`. The 2026-11-04 reconciliation checks route ownership, exact entry paths, concrete test/command locators and task IDs, and reads current worker/cleanup registrations. Service descriptions remain navigation leads, not an exhaustive exported-symbol audit. Historical application gates stay in BUILD-LOG; T-85 owns fresh runtime proof.
- Change history: 2026-09-18 — initial page discovery index. 2026-10-06 — M1
  locators. 2026-10-07 — M2 wave 1–3 locators; one consolidated table replaces
  the per-wave locator sections; handlers and jobs get `HTTP-`/`JOB-` ids.
  2026-10-07 — wave 4 merged: Pending rows flipped to Implemented, storefront
  paths moved under `s/[store]/(shop)/`, HTTP-16 and JOB-07 added.
  2026-10-27 — documentation audit pass on the Planned register: owners
  corrected (BA rows, AF-01, JOB-15 to JOB-18, SA-19), `(update-log)` and
  `platform/updates` aligned with ADR-0008, new ids AF-10, AF-11, SC-31, HTTP-26 to
  HTTP-30 and JOB-20 to JOB-23 (audit TRC-5/6/7/11/12/14, OPS-06/07/11/21/22).
  2026-10-27 — T-51 move-only restructure applied: `apps/web/src/app` routes
  moved into surface route groups (`(platform)`, `(operator)`, `(seller)`,
  `(storefront)`, `(checkout)`, `(identity)`, `(public-services)`) and
  `packages/db/src` organized into bounded contexts (`platform/`,
  `seller/commerce/`, `storefront/`, `shipping/`, `payments/`, `ops/`, `ops/jobs/`). T-112 adds the reserved `member-area/` module (no tables, pages or handlers): `/member`, `/members`, `/buyer/members`, `/seller/memberships` and `/s/<store>/member(s)` answer 404 on every host (`platform/host.ts`, case-insensitive; `test/t112-digital-delivery.test.ts`), so the empty `(buyer)/buyer/members/` and `(seller)/seller/memberships/` folders get no ARCH-5 row until T-119.

> **Direction change (D-27 to D-31, 2026-11-14, ADR-0013 to ADR-0016):** the ARCH-5 tables below describe the code as it exists and no code has changed, so no row was added, removed or edited for these decisions. The rows for the seller ledger and payouts (SA-08, SA-17, SA-26, SA-53, SC-25, JOB-24, JOB-33, JOB-36), Partner accounts and margin (SA-07, SC-22, JOB-08), checkout and order status (SF-07, SF-08, SF-11), bookings (SC-13, JOB-07) and the payment jobs (HTTP-17, JOB-25) describe the earlier platform-managed, single-root, physical-only model. Each task from T-102 to T-113 edits or adds its own rows together with its code. Status (2026-11-23): T-102..T-107, T-111..T-113, T-115, T-116 merged (their ARCH-5 rows are updated below); T-108..T-110 remain Planned.

### Map conventions

One row per route or background entry point. **Route** is the path served by
`apps/web` on `main` (one Next.js app, DECISIONS D-2); where the planning pack
proposed a different path it is quoted as "proposed …" and the Page ID is kept.
Storefront routes are `/s/<slug>/…` in path mode and `<slug>.<STORE_ROOT_DOMAIN>/…`
in host mode (`apps/web/src/proxy.ts` rewrites the host form, DOM-1 subset).
**Server operations** are exported symbols of `packages/db/src/<context>/<file>.ts`
(verified with grep); Next.js server actions live in the listed `actions.ts`.
**Permission** names the capability from `packages/db/src/platform/scoped.ts`
(`catalog.read|write`, `members.manage`, `orders.read|fulfill`,
`inventory.write`, `integrations.manage`, `shipping.manage`,
`marketing.manage`, `privacy.manage`; owner-only where stated), the platform grant `logs.read`
(`ops/schema-ops.ts`), or "operator" = `platform_operator` row + verified TOTP
(`apps/web/src/lib/context.ts`). Every store-owned query runs inside the
store's RLS context (`packages/db/src/platform/tenant.ts`, ADR-0005). **Tests** are
`packages/db/test/*.test.ts` (Vitest) and `apps/web/e2e/*.spec.ts`
(Playwright). **Status**: Implemented = code exists in the inspected local tree; tests are locators, not a claim they ran during this map pass. Qualifiers name partial, fake-only, disabled or stub scope, never production acceptance. Pending = active track not integrated (none currently); Planned = future scope, not route coverage; Retired = replaced with successor named. Registration of a disabled stub is not provider implementation. Execution status belongs to TASKS.md.

Shared code that is not a page: auth `apps/web/src/lib/auth.ts`; request
context and scopes `apps/web/src/lib/context.ts`; storefront helpers
`apps/web/src/lib/storefront.ts`; media store `apps/web/src/lib/media.ts`;
logging `apps/web/src/lib/log.ts`, `apps/web/src/instrumentation.ts` (also the
production start-up check for `ORDER_LINK_SECRET`, T-126);
security headers `apps/web/src/lib/security-headers.ts`; host rewrite,
correlation id and CSP `apps/web/src/proxy.ts`; shells and shared components
`apps/web/src/components/**` (`admin-shell.tsx`, `pixels/**`); error pages
`apps/web/src/app/{error,global-error,not-found}.tsx`, `(operator)/admin/error.tsx`,
`(seller)/seller/error.tsx`, `(storefront)/s/[store]/(shop)/not-found.tsx`, `(public-services)/o/[token]/not-found.tsx`;
schema `packages/db/src/schema.ts` and `packages/db/src/**/schema-*.ts`; migrations `packages/db/drizzle/0000…0029`; `packages/db/drizzle-pending/t59-contract.sql` is NOT applied migration evidence.
Services without a page yet (T-109, screens in T-110; no new job: arrears are computed at read time): Owner console `packages/db/src/ops/affiliate-arrears.ts` — `listAffiliateArrears` (capability `affiliate.arrears.read`), `freezeAffiliateProgramme` / `unfreezeAffiliateProgramme` (`affiliate.programme.freeze`, one operator with a reason, `consoleMutation` audit), `setAffiliateArrearsDays` (`affiliate.policy.manage`); seller and affiliate `packages/db/src/affiliate/payments.ts` — `recordAffiliatePayment`, `recordAffiliateCorrection`, `reverseAffiliatePayment`, `payeeBankDetails` (seller `affiliate.payments.manage`), `sellerAffiliateStatement` / `ownAffiliateStatement` (one set of DB functions `affiliate_statement*()`), `respondToAffiliatePayment`, `setOwnBankDetails`, `ownBankDetails`; `packages/db/src/affiliate/terms.ts` — `currentAffiliateTerms`, `acceptAffiliateProgrammeTerms`; tests `packages/db/test/t109-affiliate-payments.test.ts`.
Storefront pages live in the route group `apps/web/src/app/(storefront)/s/[store]/(shop)/`
(URLs unchanged); only `(storefront)/s/[store]/lp/**` (SF-09) and the media handler
`(storefront)/s/[store]/media/[id]` sit outside `(shop)`, so the LP renders without the store
shell. New storefront routes go under `(shop)`.

### Pages

| Page ID | Route on `main` | Entry files (`apps/web/src/app/…`) | Server operations (`packages/db/src/…`) | Data | Permission | Tests | Task | Status |
|---|---|---|---|---|---|---|---|---|
| AU-01 | `/login` | `(identity)/login/page.tsx`, `(identity)/login/login-form.tsx`, `(identity)/login/actions.ts` (`signOut`) | Better Auth `POST /api/auth/sign-in/email`, `/api/auth/two-factor/verify-totp` (HTTP-01); `lib/auth.ts` (sign-up disabled) | `user`, `session`, `account`, `two_factor` | none; built-in limiter 3 sign-ins / 10 s / IP | `e2e/accounts.spec.ts` (MFA login), sign-in helper in every spec | T-17, T-22 | Implemented |
| AU-02 | `/account/recovery`, `/account/recovery/reset` | `(identity)/account/layout.tsx`, `(identity)/account/recovery/page.tsx`, `recovery-form.tsx`, `(identity)/account/recovery/reset/page.tsx`, `reset-form.tsx` | Better Auth `request-password-reset` / `reset-password` via `lib/auth-client.ts`; `dbMailer` (`platform/accounts.ts`); `onPasswordReset` audit in `lib/auth.ts` | `verification`, `mail_outbox`, `audit_log` | none; limiter 3 requests / 60 s | `e2e/accounts.spec.ts` (no enumeration, reset via mailed link) | T-22 | Implemented |
| AU-03 | proposed `/select-store` — no page | store switcher in `(seller)/seller/layout.tsx` → `switchStore` (`(seller)/seller/actions.ts`) | `sellerContext` (`platform/scoped.ts`; cookie `bl_store` is a membership-checked preference) | `membership`, `store` | active membership | `test/tenant-isolation.test.ts` ("requested store id is honoured only with membership"), `test/lifecycle.test.ts` | T-17 | Retired — header switcher replaces the page |
| AU-04 | `/invite/[token]` | `(identity)/invite/[token]/page.tsx`, `new-account-form.tsx`, `(identity)/invite/actions.ts` (`acceptAsCurrentUser`, `acceptAsNewAccount`) | `previewInvitation`, `acceptInvitation` (`platform/accounts.ts`) | `store_invitation`, `user`, `account`, `membership`, `audit_log` | hashed single-use token, e-mail bound, 7-day TTL | `test/accounts.test.ts`, `e2e/accounts.spec.ts` | T-22 | Implemented |
| AU-05 | `/account/security` | `(identity)/account/security/page.tsx`, `security-enrol.tsx` | Better Auth `two-factor/enable`, `verify-totp`; `currentUser`, `isOperator` (`lib/context.ts`) | `two_factor`, `session` | signed-in user; operators are redirected here until TOTP is enabled | `e2e/accounts.spec.ts` ("operator must enrol TOTP before Super Admin opens") | T-22 | Implemented |
| AU-06 | `/account/support-recovery/[token]`, `/account/support-recovery/invalid` | `(identity)/account/support-recovery/[token]/page.tsx`, `(identity)/account/support-recovery/[token]/actions.ts`, `(identity)/account/support-recovery/invalid/page.tsx` | `redeemSupportRecovery` (`ops/accounts-governance-support.ts`) through `support_recovery_redeem()`; Better Auth reset token minted through the surface auth context | `support_recovery_link`, `verification` | single-use hashed token sent to the contact on file; opening the page consumes nothing | One redemption under concurrency, expiry, suspended and staff identities refused (`test/t63-accounts.test.ts`) | T-63 | Implemented |
| SA-01 | proposed `/admin` overview | — | — | — | — | — | T-3 | Retired — `/admin` renders the store list (SA-02); the overview is now SA-14 (T-62) |
| SA-02 | `/admin/stores` (moved from `/admin` by T-62) | `(operator)/admin/layout.tsx`, `(operator)/admin/stores/page.tsx`, `(operator)/admin/stores/actions.ts` (`setStoreStatusAction`) | `listStores`, `setStoreStatus` (`platform/platform.ts`); `operatorScope` on the platform pool | `store`, `platform_operator`, `audit_log` | operator (TOTP enforced in `lib/context.ts`); capability `tenants.read` through the console gate (`lib/console-gate.ts`) | `test/lifecycle.test.ts`, `e2e/super-admin.spec.ts`, `e2e/ui.spec.ts` | T-3, T-62 | Implemented |
| SA-03 | `/admin/stores/[id]`, `/admin/stores/new` | `(operator)/admin/stores/[id]/page.tsx`, `(operator)/admin/stores/new/page.tsx`, `(operator)/admin/stores/actions.ts` (`createStoreAction`, `setStoreStatusDetailAction`) | `getStoreDetail`, `createStoreForOwnerEmail` (`storefront/content.ts`); `setStoreStatus` (`platform/platform.ts`) | `store`, `membership`, `user`, `product`, `order`, `audit_log` | console gate: `tenants.read` (detail; store audit rows also need `audit.read`), `tenants.manage` (create, status change) | `test/content.test.ts` ("Super Admin store detail and creation"), `e2e/content.spec.ts`, `e2e/ui.spec.ts` | T-26 | Implemented |
| SA-14 | `/admin` (takes over the overview; SA-02 moved to `/admin/stores`) | `(operator)/admin/page.tsx` | `ops/console.ts` `consoleDashboard` | DATA-7, DATA-10, DATA-11, DATA-14 | `dashboard.read`; each card gated by its own capability (the open-issues-per-page card needs `ops.issues.manage`) | `test/t62-console.test.ts`, `e2e/t62.spec.ts`; Store slices sum to total, a failing source is its own error card, planned cards read "Belum tersedia" never 0, no personal data | T-62, T-68, UX-22 | Implemented (partial: store, approval, job and open-issue cards; subscription, float, queue, case and risk cards wait for their sources) |
| SA-28 | `/admin/approvals` | `(operator)/admin/approvals/page.tsx`, `(operator)/admin/approvals/actions.ts` | `ops/console-approvals.ts` | DATA-14 `approval_request` | Any four-eyes capability; approver differs from requester | `test/t62-approvals.test.ts`, `e2e/t62.spec.ts`; Requester cannot approve, step-up proof consumed with the decision, bank snapshot view logged as an access event, exact canonical payload shown, expired never waiting, JOB-12 sweeper | T-62, UX-22; IAM-15 | Implemented |
| SA-34 | `/admin/settings` | `(operator)/admin/settings/page.tsx` | `ops/console.ts` `consoleSettings` | DATA-14, DOM-3, TD-7 | `settings.manage` | `test/t62-console.test.ts`, `e2e/t62.spec.ts`; Read-only: reserved labels list, effective rate-limit policy, host status; no feature-flag screen, nothing is saved here | T-62, UX-22 | Implemented (partial: read-only; audited reserved-label additions are later) |
| SA-35 | `/admin/settings/providers` | `(operator)/admin/settings/providers/page.tsx` | `ops/console.ts` `consoleProviderHealth` | DATA-9, OBS-5 | `providers.read` | `test/t62-console.test.ts`, `e2e/t62.spec.ts`; No secret in HTML, RSC, JSON or logs; last sanitized result from Log System events, "unknown" without events; credentials are not read | T-62, T-48, UX-22 | Implemented (partial: last result and read-only live gates; the per-account shipping health delivered by T-48 is on SA-07 `/admin/shipping` (`shippingAccountHealth`), not on this page) |
| SA-36 | `/admin/ops` | `(operator)/admin/ops/page.tsx`, `(operator)/admin/ops/actions.ts` | `ops/console.ts` `consoleJobHealth`; `ops/console-issue-health.ts` `consoleFunctionHealth` | JOB-01, OBS-5, DR-1, DATA-14 `issue_report`, `system_log` | `ops.read`; function-health table additionally `ops.issues.manage`; requeue and resolve `ops.jobs.manage`, replay history `audit.read` | `test/t68-issues.test.ts`, `test/jobs-hardening.test.ts`, `e2e/t68.spec.ts`; Source failure never zero; per-page open severity, oldest age, 7-day count and 24-hour mapped-module errors with prefiltered queue links | T-62, T-68, T-74, UX-22 | Implemented (partial: webhook, backup and provider-balance sources not yet reported) |
| SA-37 | `/admin/audit` (no `[id]` detail route in T-62) | `(operator)/admin/audit/page.tsx` | `ops/console.ts` `consoleAudit`, `consoleAccessEvents` | DATA-14 audit extension, `personal_data_access_event` | `audit.read`; export `audit.export` (P2) | `test/t62-audit.test.ts`, `e2e/t62.spec.ts`; Per-action redaction allowlist, bounded range, cursor paging, own reads audited, `no-store`, no edit or delete | T-62, T-63, UX-22 | Implemented (partial: list viewer; detail and export are later) |
| SA-09 | `/admin/billing` | `(operator)/admin/billing/page.tsx`, `(operator)/admin/billing/actions.ts` | `billing/console.ts` `billingOverview`, `createInvoiceAsOperator`, `requestCompApproval` / `grantComp`, `requestPlanPriceApproval` / `changePlanPrice`, `changePlanDays`, `setPpnSwitch`, `setBillingControls` | DATA-10 `subscription_plan`, `store_subscription`, `subscription_invoice`, `billing_control`, `audit_log`, `approval_request` | `billing.read` to view; `billing.manage` to change (comp and price are four-eyes); the PPN switch needs `tax.manage` (not four-eyes, no PKP gate) | `test/t50-console.test.ts`, `test/t50-invoices.test.ts`, `e2e/t50.spec.ts` | T-50, UX-17 | Implemented |
| SA-08 | `/admin/payouts`, `/admin/payouts/[kind]/[id]` | `(operator)/admin/payouts/page.tsx`, `(operator)/admin/payouts/actions.ts` (`setFreezeAction`), `(operator)/admin/payouts/[kind]/[id]/page.tsx`, `(operator)/admin/payouts/[kind]/[id]/actions.ts` | `ledger/payouts.ts` `transferQueue` (last four digits, access event `masked`), `transferDetail` (bank snapshot and approval text, one `full` access event through `withPersonalDataAccess`); `ledger/transfer.ts` `requestTransferApproval`, `approveForTransfer`, `claimTransfer`, `recordTransferUnknown`, `completeTransfer`, `requestRejectApproval`, `rejectTransfer`; `ledger/refunds.ts` `reopenFailedRefund`; `ledger/control.ts` `payoutFreeze`, `setPayoutFreeze` | DATA-7 `payout`, `refund`, `payout_control`, `transfer_evidence_*`, `approval_request`, `personal_data_access_event` | `payouts.process` (payouts) / `refunds.process` (refunds) through the console gate; approve-for-transfer, rejection from `processing` and refund failure are four-eyes; bank values only through `withPersonalDataAccess` | `test/t37-payouts.test.ts`, `test/t37b-review.test.ts`, `test/t37b-money.test.ts`, `e2e/t37.spec.ts` | T-37, UX-14, IAM-15 | Implemented |
| SA-17 | `/admin/stores/[id]/ledger` | `(operator)/admin/stores/[id]/ledger/page.tsx`; linked from SA-03 | `ledger/console.ts` `storeLedger` (keyset-paged `ledger_entry` plus `ledgerBalance`) | DATA-7 `ledger_entry` | `finance.read`; no bank values; no write control | `test/t37b-money.test.ts`, `e2e/t37.spec.ts` | T-63, T-37, UX-22 | Implemented |
| SA-26 | `/admin/money` | `(operator)/admin/money/page.tsx`, `(operator)/admin/money/actions.ts` (`requestAdjustmentAction`, `applyAdjustmentAction`) | `ledger/console.ts` `consoleMoneyPosition` (`platform_money_position`), `unknownTransfers`, `latePaymentObligations`, `requestLedgerAdjustment`, `applyLedgerAdjustment` | DATA-7 `platform_money_position` view, `payout`, `refund`, `late_payment_obligation`, `ledger_entry` | `finance.read` to view; `ledger.adjust` (four-eyes) for an adjustment | `test/t37b-money.test.ts`, `e2e/t37.spec.ts` | T-37, T-62, UX-22 | Implemented (partial: no provider balance freshness yet, source unreported) |
| SA-53 | `/admin/money/cod-reconciliation`, `/admin/money/cod-reconciliation/[batchId]` | `(operator)/admin/money/cod-reconciliation/page.tsx`, `actions.ts`, `(operator)/admin/money/cod-reconciliation/[batchId]/page.tsx`, `actions.ts` | `ledger/console.ts` `codAwaitingReconciliation`, `reconciliationBatches`, `reconciliationBatchDetail`, `manualCompletionCandidates`; `ledger/reconciliation.ts` `prepareReconciliationBatch`, `submitReconciliationBatch`, `applyReconciliationBatch`, `voidReconciliationItem`, `voidReconciliationBatch`, `requestManualCompletion`, `applyManualCompletion` | DATA-7 `reconciliation_batch`, `reconciliation_batch_item`, `approval_request` | `payouts.reconcile` (batch, four-eyes `cod.reconcile_release`); `payouts.process` for `cod.manual_complete` | `test/t37-ledger.test.ts`, `e2e/t37.spec.ts` | T-37, UX-22 | Implemented (partial: HTTP-31 export not built) |
| SC-25 | `/seller/finance` | `(seller)/seller/finance/page.tsx`, `(seller)/seller/finance/actions.ts` (`setDestinationAction`, `requestPayoutAction`); nav in `(seller)/seller/layout.tsx`; `lib/step-up.ts` | `ledger/payouts.ts` `sellerFinance`, `ledgerStatement`, `setPayoutDestination`, `requestPayout`; `ledger/stepup.ts`; T-107 `sellerCollected` (`seller/commerce/dashboard.ts`), `assertPlatformHeldStore` (`ledger/boundary.ts`) | DATA-7 `ledger_entry`, `payout`, `payout_destination`, `refund`, `store_step_up_proof`, `payout_control`; T-107 `order_financials.money_mode`, `order_seller_refund` | verified store member; `finance.read` and `finance.payout` are owner-only (staff see a denied note); payouts also need a paid subscription (T-50); T-107: a `seller_owned` store sees collected amounts by method instead of balance, statement and payouts, and every payout path refuses it by rule (`money_boundary_guard`) | `test/t37-payouts.test.ts`, `test/t37b-review.test.ts`, `test/t107-money-boundary.test.ts`, `e2e/t37.spec.ts`, `e2e/t107.spec.ts` | T-37, UX-14, T-107 | Implemented |
| SA-10 | `/admin/billing/invoices/[id]` | `(operator)/admin/billing/invoices/[id]/page.tsx`, `(operator)/admin/billing/invoices/[id]/actions.ts` | `billing/console.ts` `billingInvoiceDetail`, `requestMarkPaidApproval` / `markInvoicePaidBookkeeping` (bookkeeping only, no coverage), `voidInvoiceAsOperator`, `failUnknownAttemptAsOperator` | `subscription_invoice`, `subscription_payment_attempt`, `subscription_event` | `billing.read`; changes `billing.manage` (mark-paid is four-eyes) | `test/t50-console.test.ts`, `e2e/t50.spec.ts` | T-50, UX-17 | Implemented |
| SA-50 | `/admin/issues`, `/admin/issues/[id]` | `(operator)/admin/issues/page.tsx`, `(operator)/admin/issues/[id]/page.tsx`, `(operator)/admin/issues/actions.ts` | `ops/console-issues.ts` `consoleIssues`, `transitionIssue`, `assignIssue`; shell control `reportIssueAction` | DATA-14 `issue_report`, `issue_report_event`, `issue_notification`; no attachment table (D-18) | `ops.issues.report` to file, `ops.issues.manage` queue, assignment and transition; log links only `logs.read` | `test/t68-issues.test.ts`, `e2e/t68.spec.ts`; Bounded parameterised filters, status counts, CAS exact matrix, duplicate graph refusal, event history, masked access evidence and audit, inert text, keyboard/320px | T-62, T-68, UX-22 | Implemented |
| HTTP-23 | `GET /admin/issues/export` | `(operator)/admin/issues/export/route.ts` | `ops/console-issues.ts` `exportIssues` | DATA-14 `issue_report`, `issue_report_event`, `audit_log` | `ops.issues.manage`, T-62 gate | `test/t68-issues.test.ts`, `e2e/t68.spec.ts`; Current filters, allowlisted CSV/JSON, named row bound, formula neutralisation, no-store, audited filter and row count | T-68, UX-22 | Implemented |
| SA-16 | `/admin/stores/[id]/verification` | `(operator)/admin/stores/[id]/verification/page.tsx`, `(operator)/admin/stores/[id]/verification/actions.ts` | `ops/accounts-governance-stores.ts` (`submitVerification`, `reviewVerification`, `listVerifications`, `revealVerificationField`, `activeVerificationReveals`) | DATA-14 `account_verification`, `personal_data_access_event` | `tenants.verify`; field reveal needs `accounts.reveal`, an open case and purpose `verification_review` | Optional record never blocks create, approve, activation or payout (no foreign key references it); versions immutable; masked contact in every DTO; reveal evidence before the value (`test/t63-governance.test.ts`) | T-63, UX-22 | Implemented |
| SA-18 | `/admin/risk` | `(operator)/admin/risk/page.tsx`, `(operator)/admin/risk/actions.ts` | `ops/accounts-governance-stores.ts` (`riskQueue`, `acknowledgeRisk`) | DATA-14 `store_risk_ack`; derived from `shipment`, `payment_attempt`, `late_payment_obligation` | `tenants.read`; acknowledge needs `tenants.manage` | Flags derived at read time; four rules (subscription, shipping account, payout age, affiliate counters) are listed as unavailable, never 0; acknowledge hides until its expiry (`test/t63-governance.test.ts`) | T-63, UX-22 | Implemented (partial: four rules wired; the other four stay unwired (`available: false` in `RISK_RULES`) although their source tasks T-50, T-48, T-37 and T-52 are delivered locally) |
| SA-55 | `/admin/affiliates/arrears` | `(operator)/admin/affiliates/arrears/page.tsx`, `(operator)/admin/affiliates/arrears/actions.ts` (`freezeProgrammeAction`, `unfreezeProgrammeAction`, `setArrearsDaysAction`) | `ops/affiliate-arrears.ts` (`listAffiliateArrears`, `affiliateFreezeState`, `freezeAffiliateProgramme`, `unfreezeAffiliateProgramme`, `setAffiliateArrearsDays`) | DATA-11 `affiliate_commission`, `affiliate_correction`, `affiliate_programme_freeze`, `affiliate_policy.arrears_days`; read-time arrears (D-39 items 8 and 9) | `affiliate.arrears.read`; freeze and unfreeze `affiliate.programme.freeze` (one operator, reason, `consoleMutation` audit; not four-eyes); arrears days `affiliate.policy.manage`; the console pays nothing and approves no membership | `test/t109-affiliate-payments.test.ts` (boundary, net arrears, freeze), `test/t62-routes.test.ts`, `e2e/t110-console.spec.ts` (past-boundary store, freeze and unfreeze with a reason, read-only and denied views, no buyer data in the response) | T-110, T-109 | Implemented |
| SA-20 | `/admin/cases`, `/admin/cases/[id]` | `(operator)/admin/cases/page.tsx`, `(operator)/admin/cases/[id]/page.tsx`, `(operator)/admin/cases/actions.ts` | `ops/accounts-governance-cases.ts` | DATA-14 `support_case`, `support_case_note` | `cases.read` / `cases.write` | Append-only notes scrubbed of contact, URL and number shapes; legal status moves as a compare-and-swap; closed never changes (`test/t63-governance.test.ts`) | T-63, UX-22 | Implemented |
| SA-23 | `/admin/accounts` | `(operator)/admin/accounts/page.tsx` | `ops/accounts-governance-accounts.ts` (`searchAccounts`, `ACCOUNT_PROJECTIONS`) | DATA-4, DATA-14 `personal_data_access_event` | `accounts.read`; masked hits only | Canonical e-mail and id match, raw query never logged (keyed fingerprint), RL-ACCT-SEARCH per staff, staff never listed, buyer note (`test/t63-accounts.test.ts`) | T-63 (seller team kind), T-72 (affiliate and buyer kinds), UX-22 | Implemented (partial: seller team kind) |
| SA-24 | `/admin/accounts/[kind]/[id]` | `(operator)/admin/accounts/[kind]/[id]/page.tsx`, `(operator)/admin/accounts/actions.ts` | `ops/accounts-governance-accounts.ts` (`accountDiagnostics`), `ops/accounts-governance-support.ts`, `ops/accounts-governance-reveal.ts` | DATA-14 `support_action`, `account_status_event`, `support_recovery_link`, `personal_data_access_event` | `accounts.read`, `accounts.support`, `accounts.suspend`, `accounts.reveal` | Case and reason required, idempotent, outcome as written; no password, link or token shown; suspend ends sessions and the seller scope refuses the identity; four-eyes MFA reset for store owners; reveal expires (`test/t63-accounts.test.ts`) | T-63 (seller team kind), T-72 (affiliate and buyer kinds), UX-22; IAM-15, PRIV-9 | Implemented (partial: seller team kind; resend verification waits for an e-mail verification flow) |
| SA-38 | `/admin/staff`, `/admin/staff/[id]`, `/admin/staff/break-glass` | `(operator)/admin/staff/page.tsx`, `(operator)/admin/staff/[id]/page.tsx`, `(operator)/admin/staff/break-glass/page.tsx`, `(operator)/admin/staff/actions.ts`, `(operator)/admin/staff/break-glass/actions.ts` | `ops/accounts-governance-staff.ts`, `ops/accounts-governance-reveal.ts` (break-glass), `ops/capabilities-grants.ts` | `platform_operator`, `operator_grant`, DATA-14 `break_glass_grant`, `support_action` | `staff.read` / `staff.manage`; sensitive grants and staff MFA reset four-eyes; `break_glass.approve` for the elevation | Last holder protected, self-change refused, deactivation revokes grants, requests and sessions atomically, break-glass allowlisted and expiring (`test/t63-staff.test.ts`, `test/t63-accounts.test.ts`) | T-60, T-62, T-63, UX-22; IAM-15 | Implemented (partial: staff invitation and account creation wait for T-59b) |
| SA-39 | `/admin/staff/access-reviews` | `(operator)/admin/staff/access-reviews/page.tsx`, `(operator)/admin/staff/access-reviews/actions.ts` | `ops/accounts-governance-staff.ts` (`accessReviewList`, `reviewGrant`) | `operator_grant.last_used_at`, DATA-14 `access_review_decision`, `break_glass_grant` | `access.review`; revoke also needs `staff.manage` | Each grant with its real last use, confirm or revoke audited, reviewer never reviews their own access (`test/t63-staff.test.ts`) | T-62, T-63, UX-22 | Implemented |
| SA-04 | proposed `/admin/marketplace` | — | — | Marketplace Listing (not modelled) | — | — | T-7 | Planned (later scope) |
| SA-05 | `/admin/logs` | `(operator)/admin/logs/page.tsx`, `(operator)/admin/logs/loading.tsx`, `(operator)/admin/logs/shared.tsx` | `listSystemLogs`, `LOG_LEVELS`, `MODULE_MAP`, `requirePlatformCap` (`ops/ops.ts`) | `system_log`, `operator_grant`, `audit_log` (every read audited) | operator + `logs.read` grant | `test/ops.test.ts`, `e2e/ops.spec.ts`, `e2e/ui.spec.ts` | T-23 (T-13) | Implemented |
| SA-06 | `/admin/logs/[id]` | `(operator)/admin/logs/[id]/page.tsx` | `getSystemLog` (`ops/ops.ts`; related events by request id, page/module mapping) | `system_log`, `audit_log` | operator + `logs.read` | `test/ops.test.ts`, `e2e/ops.spec.ts` | T-23 (T-13) | Implemented |
| SA-07 (added 2026-10-07, extended T-48, T-105) | `/admin/shipping` | `(operator)/admin/shipping/page.tsx`, `(operator)/admin/shipping/loading.tsx`, `(operator)/admin/shipping/actions.ts` (`requestMarginAction`, `applyMarginAction`, `requestSettingsAction`, `applySettingsAction`, `saveCashbackRuleAction`, `setCourierPolicyAction`, `recoverAccountAction`, `recordSandboxPassAction`, `setProductionCallsAction`) | `shipping/shipping.ts` (`getMarginRule`, `setMarginRule`, `applyMargin`, `marginRuleAudit`); `shipping/policy.ts` (`shippingPolicyOverview`, `requestShippingSettings`, `applyShippingSettings`, `requestMarginRule`, `applyApprovedMargin`, `saveCashbackRule`, `setCourierPolicy`, `applyShippingDiscount`); `shipping/accounts.ts` (`shippingAccountHealth`, `queueShippingAccountRecovery`, JOB-08 `syncShippingAccounts`, `sweepPendingAccounts`, JOB-23 `resealShippingCredentials`); `shipping/mengantar/gate.ts`; T-105 `shipping/live-setting.ts` (`mengantarLiveSetting`, `recordMengantarSandboxPass`, `setMengantarProductionCalls`: the ADR-0013 decision 34 production switch for sellers' own Mengantar keys) | DATA-9 `store_shipping_account` (no sealed column is ever selected by a view), `shipping_control`, `cashback_rule`, `courier_service_policy`, `shipping_margin_rule`, `shipping_partner_budget`, `provider_live_setting`, `audit_log` | `shipping.manage`; margin, discount and routing changes are four-eyes (`shipping.margin`: request, second operator approves in SA-28, requester applies); the production switch is an audited console mutation with a reason, off by default, on only after a recorded sandbox pass (service and database check) | `test/t48-accounts.test.ts`, `test/t48-orders.test.ts`, `test/shipping.test.ts`, `test/t105-mengantar-seller-key.test.ts`, `e2e/t48.spec.ts`, `e2e/shipping.spec.ts`, `e2e/t105.spec.ts` | T-34, T-48, T-105 | Implemented (fake adapter only: the entry gate keeps every provider call locked until the Partner Secret rotation is recorded; cashback is drafted but never effective, OPEN-F9) |
| SC-01 | `/seller` | `(seller)/seller/layout.tsx`, `(seller)/seller/page.tsx`, `seller/_dashboard/{kpi,bar,period-switcher,collected,setup-checklist}.tsx`; `components/nav-link.tsx` (exact match for `/seller`) | `sellerDashboard`, `periodRange`, `startOfJakartaDay`, `PERIODS` (`seller/commerce/dashboard.ts`; today / 7d / 30d in Asia/Jakarta); T-117 `sellerSetupChecklist`, `setupChecklist` (`payments/setup-checklist.ts`: the owner-only checklist, read from the readiness functions, never a key/hint/secret) | `order`, `order_line`, `variant`, `product`, `signal_event`, `signal_destination`, T-117 `store` | `orders.read` (owner + staff); the checklist `integrations.manage` and `shipping.manage` (owner only) | `test/dashboard.test.ts`, `test/t117-setup-checklist.test.ts`, `e2e/dashboard.spec.ts`, `e2e/t117.spec.ts`, `e2e/ui.spec.ts` (shell) | T-41, T-117 | Implemented |
| SC-02 | `/seller/products` | `(seller)/seller/products/page.tsx` | `listProducts` (`seller/commerce/catalog.ts`; T-111 kind & unlimited-stock projection) | `product`, `variant` | `catalog.read` | `test/tenant-isolation.test.ts`, `test/t111-digital-kind.test.ts`, `e2e/admin-product.spec.ts`, `e2e/ui.spec.ts`, `e2e/t111.spec.ts` | T-3, T-111 | Implemented |
| SC-03 | `/seller/products/[id]` | `(seller)/seller/products/[id]/page.tsx`, `product-fields.tsx`, `product-history.tsx`, `product-images.tsx`, `digital-actions.ts`, `(seller)/seller/actions.ts` (`updateProductAction`, `addVariantAction`, `updateVariantAction`), `(seller)/seller/products/media-actions.ts` | `getProduct`, `updateProduct`, `addVariant`, `updateVariant` (metadata only; existing stock changes via SC-04; T-111 product kind, kind lock after sale, digital no-weight & optional `trackStock`, ADR-0016 decision 21 & 3 activation gate; T-117 (D-37): a physical product on a non-legacy store (`store.legacy_platform_shipping`, migration 0027) also needs a ready own Mengantar account), `listCatalogHistory`, `canonicalSlug` (`seller/commerce/catalog.ts`); T-112 `getProductAccessContent`, `addAccessLink`, `reorderAccessLink`, `removeAccessLink`, `saveAccessNote` (`seller/commerce/digital.ts`); `listProductMedia`, `addProductMedia`, `updateMediaAlt`, `moveMediaUp`, `removeProductMedia` (`storefront/content.ts`) | `product`, `variant`, `product_slug_alias`, `catalog_audit`, `media`, T-112 `product_access_item`, `product_access_note` | `catalog.write` | `test/tenant-isolation.test.ts`, `test/catalog.test.ts`, `test/content.test.ts` ("product media"), `test/t111-digital-kind.test.ts`, `test/t112-digital-delivery.test.ts`, `test/t117-setup-checklist.test.ts`, `e2e/catalog.spec.ts`, `e2e/content.spec.ts`, `e2e/ui.spec.ts`, `e2e/t111.spec.ts`, `e2e/t112.spec.ts`, `e2e/t117.spec.ts` | T-14, T-25, T-31, T-80, T-111, T-112, T-117 | Implemented |
| SC-04 | `/seller/inventory` | `(seller)/seller/inventory/page.tsx`, `loading.tsx`, `(seller)/seller/inventory/actions.ts` (`adjustStockAction`) | `listInventory`, `listStockAdjustments`, `adjustStock` (`seller/commerce/orders.ts`) | `variant`, `stock_adjustment` | `catalog.read` to view, `inventory.write` to adjust | `test/orders.test.ts` ("inventory"), `e2e/orders.spec.ts`, `e2e/catalog.spec.ts` (T-80 inventory link), `e2e/ui.spec.ts` | T-21, T-80 | Implemented |
| SC-05 | `/seller/collections`, `/seller/collections/new` | `(seller)/seller/collections/page.tsx`, `(seller)/seller/collections/new/page.tsx`, `collection-fields.tsx`, `(seller)/seller/collections/actions.ts` (`createCollectionAction`) | `listCollections`, `createCollection` (`storefront/content.ts`); `listProducts` | `collection`, `collection_product` | `catalog.read` / `catalog.write` | `test/content.test.ts` ("collections"), `e2e/content.spec.ts`, `e2e/ui.spec.ts` | T-25 | Implemented |
| SC-06 | `/seller/collections/[id]` | `(seller)/seller/collections/[id]/page.tsx`, `actions.ts` (`updateCollectionAction`) | `getCollection`, `updateCollection` (`storefront/content.ts`) | `collection`, `collection_product` | `catalog.write` | `test/content.test.ts` | T-25 | Implemented |
| SC-07 | `/seller/pages`, `/seller/pages/new` | `(seller)/seller/pages/page.tsx`, `(seller)/seller/pages/new/page.tsx`, `page-fields.tsx`, `(seller)/seller/pages/actions.ts` (`createPageAction`) | `listPages`, `createPage`, `RESERVED_PAGE_SLUGS` (`storefront/content.ts`) | `page` | `catalog.read` / `catalog.write` | `test/content.test.ts` ("CMS pages"), `e2e/content.spec.ts`, `e2e/ui.spec.ts` | T-25 | Implemented |
| SC-08 | `/seller/pages/[id]` | `(seller)/seller/pages/[id]/page.tsx`, `actions.ts` (`updatePageAction`) | `getPage`, `updatePage` (`storefront/content.ts`) | `page` | `catalog.write` | `test/content.test.ts` | T-25 | Implemented |
| SC-09 | proposed `/seller/menus` | — | storefront navigation is derived from published collections and pages (`(storefront)/s/[store]/(shop)/_lib.ts`) | no `menu` table | — | — | T-3 | Planned — no menu entity; derived navigation is the ceiling |
| SC-10 | `/seller/settings` | `(seller)/seller/settings/page.tsx`, `loading.tsx`, `(seller)/seller/settings/actions.ts` (`updateSettingsAction`) | `getStoreSettings`, `updateStoreSettings` (`storefront/content.ts`); T-116 `sellerTermsStatus` (`platform/terms.ts`, seller-terms status notice linking to SC-32) | `store` (profile, WhatsApp, `theme`), T-116 `seller_terms_version`, `seller_terms_review`, `store_terms_acceptance` | owner only (`content.ts:46`) | `test/content.test.ts` ("store settings and theme"), `e2e/content.spec.ts`, `e2e/ui.spec.ts`, `e2e/t116.spec.ts` | T-24, T-116 | Implemented |
| SC-11 | proposed `/seller/themes` | theme field inside SC-10; rendering `(storefront)/s/[store]/(shop)/layout.tsx` (`data-theme`, container queries in `globals.css`) | `updateStoreSettings` (`Theme` = `responsive` \| `mobile`) | `store.theme` | owner only | `e2e/content.spec.ts` (both themes, no overflow at 320px) | T-24 | Retired — merged into SC-10 |
| SC-12 | `/seller/orders` | `(seller)/seller/orders/page.tsx`, `(seller)/seller/orders/run.ts`, `(seller)/seller/orders/status.ts` | `listOrders`, `ORDER_STATUSES` (`seller/commerce/orders.ts`) | `order` | `orders.read` | `test/orders.test.ts`, `e2e/orders.spec.ts`, `e2e/ui.spec.ts` | T-21 | Implemented |
| SC-13 | `/seller/orders/[id]` | `(seller)/seller/orders/[id]/page.tsx`, `(seller)/seller/orders/actions.ts` (`orderAction`), `(seller)/seller/orders/[id]/actions.ts` (`bookShipmentAction`, `refreshTrackingAction`, T-105 `releaseUnknownBookingAction`, `linkUnknownBookingAction`, T-107 `recordRefundAction`, T-113 `confirmBankTransferAction`, `rejectProofAction`) | `getOrder`, `transitionOrder`, `allowedActions`, `codRiskReasons`, T-107 `orderMoney`, `recordSellerRefund` (`seller/commerce/orders.ts`); `bookShipment` (T-105: pickup type for a store on its own account), `refreshTracking`, `getShipment`, `shipmentTimeline`, `codBookingAllowed`, `BOOKABLE`, `RETRYABLE`, T-105 `releaseUnknownBooking`, `linkUnknownBooking` (`shipping/fulfillment.ts`); T-115 `shipmentStatusHistory` (`shipping/sync.ts`), `parcelStateOf`, `PARCEL_STATE_LABEL`, `displayableCategory` (`shipping/parcel-state.ts`): the parcel state of decision 42 (an unknown category shown as received), Mengantar's status history and the documented per-parcel figures with their read time; a parcel cancelled in the store's own account releases the booking (rebook allowed); a `seller_owned` order books and tracks on the store's own key through `shipping/seller.ts`; hooks `enqueueOrderNotifications` (`ops/jobs/notify.ts`), `enqueuePurchase` (`storefront/signals.ts`); T-113 `sellerBankTransferOrder`, `confirmBankTransfer`, `rejectPaymentProof` (`payments/bank-transfer.ts`): the frozen destinations, the buyer's proofs (finance role only) and the confirmation record; the bare "pay" is refused for a bank-transfer order | `order`, `order_line`, `order_status_history`, `variant` (restock), `job`, `order_notification`, `signal_event`, `shipment`, T-107 `order_financials`, `order_seller_refund`, `shipment_status_event` (T-115), `rate_limit` (RL-TRACK-REFRESH, T-115), T-113 `order_bank_transfer`, `payment_proof`, `bank_transfer_confirmation` | `orders.read` / `orders.fulfill`; T-107: a refund made by the seller is recorded with `finance.confirm_payment` (owner) on a paid `seller_owned` order, never above the buyer's bill; seller screens name Mengantar and AutoLaris; COD booking on a platform account refused unless `ALLOW_COD_BOOKING=1` (Q-17; not for a store on its own account, ADR-0013 section 8); an unknown booking outcome blocks rebooking until released or linked (ADR-0013 decision 30) | `test/orders.test.ts`, `test/checkout2.test.ts` ("COD confirmation and risk"), `test/notify.test.ts`, `test/signals.test.ts`, `test/fulfillment.test.ts`, `test/t105-mengantar-seller-key.test.ts`, `test/t115-mengantar-lock.test.ts`, `test/t107-money-boundary.test.ts`, `e2e/orders.spec.ts`, `e2e/checkout2.spec.ts`, `e2e/notify.spec.ts`, `e2e/fulfillment.spec.ts`, `e2e/t105.spec.ts`, `e2e/t115.spec.ts`, `e2e/t107.spec.ts`, `test/t113-bank-transfer.test.ts`, `e2e/t113.spec.ts` | T-21, T-35, T-36, T-38, T-39, T-105, T-115, T-107, T-113 | Implemented (Mengantar booking runs on the fake adapter; writes locked until `MENGANTAR_WRITE_ENABLED=1` is approved) |
| SC-14 | `/seller/landing-pages`, `/seller/landing-pages/new` | `(seller)/seller/landing-pages/page.tsx`, `(seller)/seller/landing-pages/new/page.tsx`, `labels.ts`, `(seller)/seller/landing-pages/actions.ts` (`createLandingPageAction`) | `listLandingPages`, `createLandingPage` (`storefront/landing.ts`; revision 1 as draft, reserved slugs `RESERVED_LANDING_SLUGS`) | `landing_page`, `landing_page_revision` | `catalog.read` / `catalog.write` | `test/landing.test.ts`, `e2e/landing.spec.ts` | T-42 | Implemented |
| SC-15 | `/seller/landing-pages/[id]` | `(seller)/seller/landing-pages/[id]/page.tsx`, `block-editor.tsx`, `actions.ts` (`updateSettingsAction`, `addBlockAction`, `moveBlockAction`, `removeBlockAction`, `saveBlockAction`, `publishAction`, `unpublishAction`) | `getLandingPage`, `updateLandingPageMeta`, `saveDraft` (compare-and-set → `stale_revision`), `publishLandingPage`, `unpublishLandingPage`, `listStoreMedia`, `listOrderableProducts`, `landingDocument`, `moveBlock`, `appendBlock`, `removeBlock`, `replaceBlock` (`storefront/landing.ts`) | `landing_page`, `landing_page_revision` (immutable), `media`, `product`, `variant`, `audit_log` | `catalog.write` | `test/landing.test.ts`, `e2e/landing.spec.ts` | T-42 | Implemented (up/down buttons, no drag-and-drop or MCP — T-11, T-20) |
| SC-16 | `/seller/landing-pages/[id]/preview` | `(seller)/seller/landing-pages/[id]/preview/page.tsx` (reuses `(storefront)/s/[store]/lp/_components/landing-renderer.tsx`, order form disabled) | `getDraftLandingPage` (`storefront/landing.ts`) | `landing_page_revision` (draft), `media`, `product`, `variant` | `catalog.read` | `e2e/landing.spec.ts` | T-42 | Implemented |
| SC-17 | `/seller/products/new` | `(seller)/seller/products/new/page.tsx`, `product-fields.tsx`, `(seller)/seller/actions.ts` (`createProductAction`) | `createProduct` (`seller/commerce/catalog.ts`; product + first variant in one transaction, `catalog_id` from `catalog_id_seq`) | `product`, `variant`, `catalog_audit` | `catalog.write` | `e2e/admin-product.spec.ts`, `e2e/ui.spec.ts` (keyboard-only), `test/catalog.test.ts` | T-14 | Implemented |
| SC-18 | proposed `/seller/settings/domains` | — | — | no domain table | — | — | T-15 | Planned (Q-8 provider open) |
| SC-19 | `/seller/members` (proposed `/seller/settings/members`) | `(seller)/seller/members/page.tsx`, `loading.tsx`, `(seller)/seller/actions.ts` (`changeMemberAction`, `inviteMemberAction`, `revokeInvitationAction`) | `listMembers`, `changeMember` (`platform/membership.ts`); `listInvitations`, `createInvitation`, `revokeInvitation`, `dbMailer` (`platform/accounts.ts`) | `membership`, `store_invitation`, `mail_outbox`, `audit_log`, `session` (revoked when orphaned) | `members.manage` (owner) | `test/lifecycle.test.ts` (last owner, concurrent removal, staff denied), `test/accounts.test.ts`, `e2e/accounts.spec.ts`, `e2e/ui.spec.ts` | T-17, T-22 | Implemented |
| SC-20 | proposed `/seller/settings/members/:memberId` | — | — | — | — | — | T-17 | Retired — members and invitations are managed inline on SC-19 |
| SC-21 | `/seller/channels` (proposed `/seller/settings/storefront-channels`) | `(seller)/seller/channels/page.tsx`, `loading.tsx`, `create-channel-form.tsx`, `(seller)/seller/channels/actions.ts` (`createChannelAction`, `revokeChannelAction`) | `listChannels`, `createChannel`, `revokeChannel` (`storefront/channels.ts`) | `storefront_channel` (SHA-256 token hash + prefix) | `integrations.manage` (owner) | `test/channels.test.ts`, `e2e/channels.spec.ts` | T-16, T-19 | Implemented |
| SC-22 (added 2026-10-07, extended T-48, T-105) | `/seller/shipping` | `(seller)/seller/shipping/page.tsx`, `loading.tsx`, `(seller)/seller/shipping/actions.ts` (`setPickupAreaAction`, `setPickupAddressAction`, T-105 `saveCourierRulesAction`, `saveShippingSettingsAction`) | `getPickupArea`, `searchPickupAreas`, `setPickupArea`, `setPickupAddress` (`shipping/shipping.ts`; T-105: on a store's own account the address is registered with that account first); `sellerShippingAccounts` (`shipping/accounts.ts`); T-105 `sellerShippingRules`, `saveCourierRules`, `saveShippingSettings` (`shipping/rules.ts`), `shippingReadiness` (`payments/provider-accounts.ts`; T-115: the dedicated-account gap, decision 41); T-116 shipping-money notice; link to SC-33; provider via `defaultShippingAdapter` or the store's own key (`shipping/seller.ts`) | `store_pickup_area`, `store_shipping_account` (column grant without any credential column), `store_courier_rule`, `store_shipping_setting`, `shipping_area`, `audit_log` | `shipping.read` (owner and staff) to view; `shipping.manage` (owner) to change the pickup, the couriers, COD and the COD-blocked provinces (C-P6) | `test/shipping.test.ts`, `test/t48-orders.test.ts`, `test/t105-mengantar-seller-key.test.ts`, `e2e/shipping.spec.ts`, `e2e/t48.spec.ts`, `e2e/t105.spec.ts`, `e2e/t115.spec.ts` | T-34, T-48, T-105, T-115, T-116 | Implemented (T-105 seller-account parts on the fake seller client locally) |
| SC-32 (added T-104) | `/seller/payments` | `(seller)/seller/payments/page.tsx`, `loading.tsx`, `labels.ts`, `(seller)/seller/payments/actions.ts` (`saveProviderKeyAction`, `removeProviderKeyAction`, `checkProviderNowAction`, `savePaymentDetailsAction`, T-113 `addBankAccountAction`, `removeBankAccountAction`, `saveBankTransferSettingsAction`, T-116 `acceptSellerTermsAction`); nav in `(seller)/seller/layout.tsx`; linked from SC-22; `lib/step-up.ts` | `payments/provider-accounts.ts` `sellerProviderAccounts`, `saveProviderKey`, `removeProviderKey`, `checkProviderNow`, `setPaymentAccountDetails`, `shippingReadiness`, `paymentReadiness`, `storeReadiness`, `providerOrigin`; `openProviderKey` (server-internal, through `provider_key_envelope()`); `shipping/credentials.ts` keyrings `shipping_credentials` and `payment_credentials`; `ledger/stepup.ts`; T-113 `payments/bank-transfer.ts` `sellerBankTransfer`, `addBankAccount`, `removeBankAccount`, `setBankTransferSettings`, `bankTransferState`; T-116 `platform/terms.ts` `sellerTermsStatus`, `acceptSellerTerms`, `assertSellerTermsAccepted` (gates provider key and bank account saves) | `store_shipping_account` (kind `seller_owned`), `store_payment_account`, `store_step_up_proof`, `audit_log`, `mail_outbox`, `rate_limit` (RL-PROVIDER-CHECK), T-113 `store_bank_account`, `store_bank_transfer`, T-116 `seller_terms_version`, `seller_terms_review`, `store_terms_acceptance` | owner only: `integrations.manage` to view and change; T-116 current seller terms must be accepted before saving a key or bank account; connect, replace and remove also need a fresh step-up proof consumed in the writing transaction (`provider_account_guard`); the application role holds no SELECT on a sealed column | `test/t104-provider-accounts.test.ts`, `e2e/t104.spec.ts`; Canary-key literal scan over returned values, errors, logs, audit rows, mail, jobs and (E2E) HTML and RSC payloads; cross-store read/use/replace refused under the application role; failed check keeps the previous key; no step-up refused; no URL field or column, `test/t113-bank-transfer.test.ts`, `e2e/t113.spec.ts`, `test/t116-seller-terms.test.ts`, `e2e/t116.spec.ts` | T-104, T-113, T-116 | Implemented (fake connection check only; readiness consumed by T-93, T-105, T-106; terms stay draft until adviser review recorded) |
| SC-33 (added T-106) | `/seller/payments/transactions` | `(seller)/seller/payments/transactions/page.tsx`, `(seller)/seller/payments/labels.ts`, `(seller)/seller/payments/actions.ts` (`confirmPaymentAction`, `sellerRecheckAction`); linked from SC-32 (which gains `savePaymentPreferencesAction`: AutoLaris on/off, excluded channels, `payment_fee_bearer`) | `payments/seller.ts` `sellerPaymentAttempts`, `confirmPaymentByHand`, `sellerRequestPaymentCheck`, `sellerPaymentPreferences`, `setPaymentPreferences`; the pull runs in the worker (`payment.verify`, `payment.status_check`) on the store's own key | `payment_attempt` (attempt number, account snapshot, environment, frozen fee bearer and rate version), `payment_manual_confirmation` (append-only, one per attempt), `payment_anomaly`, `store_payment_account` (preferences), `job`, `rate_limit` (RL-PAY-RECHECK), `audit_log` | owner only: `finance.confirm_payment` for the list, check now and manual confirmation; `integrations.manage` for the preferences on SC-32 | `test/t106-autolaris-seller-key.test.ts`, `e2e/t106.spec.ts` | T-106 | Implemented (fake AutoLaris accounts only; no live transport) |
| SC-34 (added T-115) | `/seller/shipping/account` | `(seller)/seller/shipping/account/page.tsx`, `(seller)/seller/shipping/account/actions.ts` (`confirmDedicatedAction`, `setWebhookSecretAction`, `removeWebhookSecretAction`, `requestAccountScanAction`, `resolveForeignParcelAction`); linked from SC-22; `lib/step-up.ts` | `shipping/sync.ts` `shippingSync`, `confirmDedicatedAccount` (re-reads the account's order list on the store's key first, decision 41), `setWebhookSecret` / `removeWebhookSecret` (sealed under `shipping_credentials`, kind `seller_owned_webhook`, bound to the connected key and environment), `requestAccountScan`, `resolveForeignParcel`, `webhookUrl` (platform origin, DOM-5) | `store_shipping_sync` (no SELECT on the sealed secret, its key id or step-up reference), `shipping_foreign_parcel`, `store_shipping_account` (non-secret columns), `store_step_up_proof`, `job` (`shipping.account_scan`), `audit_log`, `mail_outbox`, `rate_limit` (RL-PROVIDER-CHECK) | `shipping.manage` (owner) to view, scan and resolve foreign parcels; `integrations.manage` (owner) to confirm the account and to enter or remove the Webhook Secret, the secret also with a fresh step-up proof (subject `mengantar_webhook`) consumed in the writing transaction (`store_shipping_sync_guard`) | `test/t115-mengantar-lock.test.ts`, `e2e/t115.spec.ts`; canary-secret literal scan over every table, console, errors and the view | T-115 | Implemented (fake seller client locally; balance and invoices mirrored read-only with the read time) |
| SC-23 (added 2026-10-07) | `/seller/marketing` | `(seller)/seller/marketing/page.tsx`, `feed-token-form.tsx`, `(seller)/seller/marketing/actions.ts` (`saveDestinationAction`, `clearTokenAction`, `createFeedTokenAction`, `revokeFeedTokenAction`) | `listDestinations`, `saveDestination`, `clearDestinationToken`, `destinationHealth`, `liveMode`, `SIGNAL_PROVIDERS` (`storefront/signals.ts`); `feedSettings`, `createFeedToken`, `revokeFeedToken`, `feedUrls` (`storefront/feeds.ts`) | `signal_destination` (AES-256-GCM sealed token), `signal_event`, `feed_token` (SHA-256 hash + prefix), `audit_log` | `marketing.manage` (owner) | `test/signals.test.ts` ("destinations"), `test/feeds.test.ts` ("feed tokens"), `e2e/signals.spec.ts`, `e2e/feeds.spec.ts` | T-38, T-40 | Implemented |
| SC-24 (added 2026-10-07) | `/seller/privacy` | `(seller)/seller/privacy/page.tsx`, `loading.tsx`, `(seller)/seller/privacy/actions.ts` (`redactAction`, `redactSessionsAction`); export handler HTTP-16; T-116 provider-copy notice beside redaction | `findBuyerOrders`, `exportBuyerData`, `redactOrders`, `redactCheckoutSessions`, `normalizeBuyerKey`, `BUYER_DATA_INVENTORY`, `REDACTED` (`seller/commerce/privacy.ts`) | `order`, `order_line`, `order_status_history`, `order_signal_context`, `signal_event`, `order_notification`, `mail_outbox`, `shipment` (T-47), `checkout_session` (T-45), `order_redaction`, `audit_log` | `privacy.manage` (owner; staff see a read-only notice) | `test/privacy.test.ts`, `test/t47-shipment-privacy.test.ts`, `test/t45-abandoned.test.ts`, `e2e/privacy.spec.ts`, `e2e/t116.spec.ts` | T-43, T-45, T-47, T-116 | Implemented |
| SC-26 | `/seller/customers/carts` | `(seller)/seller/customers/carts/page.tsx`, `(seller)/seller/customers/carts/actions.ts` (`openWhatsApp`); nav in `(seller)/seller/layout.tsx` | `seller/commerce/abandoned.ts` `getAbandonedCarts`, `openWhatsAppRecovery`, `abandonRates`, `rankAbandoned`, `signResumeToken` | DATA-8 `checkout_session`, `cart_line`, `variant`, `product`, `order` (count only) | `carts.read` (owner, staff; stays open while the subscription is unpaid); `carts.recover` (owner, staff; refused while unpaid); store RLS: another store's session id is not found | `test/t45-abandoned.test.ts`, `e2e/t45.spec.ts` | T-45, UX-15 | Implemented |
| SC-28 | `/seller/billing` | `(seller)/seller/billing/page.tsx`, `(seller)/seller/billing/actions.ts` (`payAction`), `(seller)/seller/billing/_payment.tsx`; banner and nav in `(seller)/seller/layout.tsx` | `billing/attempts.ts` `paySubscription`, `subscriptionChannels`; `billing/invoices.ts` `ensureSubscriptionInvoice`, `listInvoices`; `SellerScope.billing` from `billing/access.ts` | DATA-10 `store_subscription`, `subscription_invoice`, `subscription_payment_attempt`, `subscription_plan` | Active store membership (`billing.read`); Pay needs `billing.pay` (owner) and stays usable while Seller Admin is read-only | `test/t50-access.test.ts`, `test/t50-payments.test.ts`, `e2e/t50.spec.ts` | T-50, UX-18 | Implemented |
| SC-29 | `/seller/billing/invoices/[id]` | `(seller)/seller/billing/invoices/[id]/page.tsx` | `billing/invoices.ts` `getInvoice`; `billing/attempts.ts` `invoiceAttempts`, `paymentView` | `subscription_invoice`, `subscription_payment_attempt` | Invoice store derived from the scope and re-checked (another store's id is not found) | `test/t50-invoices.test.ts`, `e2e/t50.spec.ts` | T-50, UX-18 | Implemented |
| SC-27 | `/seller/promotions` | `(seller)/seller/promotions/page.tsx`, `(seller)/seller/promotions/actions.ts` (`savePromotionAction`), `(seller)/seller/promotions/editor.tsx`; nav in `(seller)/seller/layout.tsx` | `promotions/manage.ts` `saveVoucher`, `saveFlashSale`, `savePromoHub`, `sellerPromotions`, `jakartaInstant` | DATA-8 `discount`, `discount_buyer_usage`, `discount_redemption`, `flash_sale`, `flash_sale_item`, `flash_sale_redemption`, `promo_hub`, `promo_hub_collection` | `promotions.read` (owner, staff); `promotions.manage` (owner only, refused while the subscription is unpaid) | `test/t46-promotions.test.ts`, `test/t46-allocation.test.ts`, `e2e/t46.spec.ts` | T-46, UX-16 | Implemented |
| SC-30 (T-110; proposed `/seller/affiliate`) | `/seller/affiliates` | `(seller)/seller/affiliates/page.tsx`, `(seller)/seller/affiliates/actions.ts` (`acceptTermsAction`, `savePolicyAction`, `productRuleAction`, `offerRateAction`, `offerStatusAction`, `blockAction`, `unblockAction`), `labels.ts`, `tabs.tsx`; nav "Afiliasi" in `(seller)/seller/layout.tsx` | `affiliate/seller.ts` `affiliateSettings` (bounds, current-terms acceptance, open freeze), `saveAffiliatePolicy`, `listOffers`, `optInProduct`, `setOfferStatus`, `setOfferRate`, `listBlocks`, `blockAffiliate`, `unblockAffiliate`; `affiliate/terms.ts` `currentAffiliateTerms`, `acceptAffiliateProgrammeTerms`; `seller/commerce/catalog.ts` `listProducts` | DATA-11 `affiliate_seller_policy`, `affiliate_offer`, `affiliate_block`, `affiliate_policy`, `affiliate_terms_version`, `affiliate_terms_acceptance`, `affiliate_programme_freeze` | `affiliate.read` (owner, staff) to view; `affiliate.offers.manage` (terms, programme, product rules) and `affiliate.blocks.manage` (blocks) owner only; opening needs the current terms accepted; the programme terms are shown with a DRAFT notice while `draft` | `test/t110-seller-settings.test.ts`, `test/t108-membership.test.ts`, `test/t109-affiliate-payments.test.ts`, `e2e/t110-seller.spec.ts`; Staff sees no write control; seller-pays statement | T-110, UX-20, T-108, T-109 | Implemented |
| SC-35 (added T-110) | `/seller/affiliates/members` | `(seller)/seller/affiliates/members/page.tsx`, `(seller)/seller/affiliates/actions.ts` (`reviewAction`) | `affiliate/membership.ts` `listMemberships`, `reviewMembership` | DATA-11 `affiliate_membership` (display name, channels, note; no contact data, C-A4) | `affiliate.read` to view; approve, reject (reason), suspend (reason) and reactivate need `affiliate.blocks.manage` (owner); approval refused while the programme is frozen | `test/t110-seller-settings.test.ts`, `test/t108-membership.test.ts`, `test/t109-affiliate-payments.test.ts`, `e2e/t110-seller.spec.ts` | T-110, UX-20 | Implemented |
| SC-36 (added T-110) | `/seller/affiliates/statement` | `(seller)/seller/affiliates/statement/page.tsx` | `affiliate/payments.ts` `sellerAffiliateStatement` | DATA-11 `affiliate_statement()` per pair: pending, payable, paid, confirmed, disputed, oldest payable age, overdue, open corrections, net owed, arrears, freeze | `affiliate.read` (owner, staff); no order id or buyer data in any line | `test/t110-seller-settings.test.ts`, `test/t108-membership.test.ts`, `test/t109-affiliate-payments.test.ts`, `e2e/t110-seller.spec.ts` | T-110, UX-20 | Implemented |
| SC-37 (added T-110) | `/seller/affiliates/statement/[affiliateId]` | `(seller)/seller/affiliates/statement/[affiliateId]/page.tsx`, `commission-picker.tsx`, `(seller)/seller/affiliates/actions.ts` (`recordPaymentAction`, `correctionAction`, `reversePaymentAction`) | `affiliate/payments.ts` `sellerAffiliateStatement`, `payeeBankDetails`, `recordAffiliatePayment`, `recordAffiliateCorrection`, `reverseAffiliatePayment` | DATA-11 `affiliate_payment`, `affiliate_payment_item`, `affiliate_correction`, `affiliate_payment_response`, `affiliate_bank_account` through `affiliate_payee_account()`, `audit_log` | `affiliate.read` to view (bank details masked); record a payment (typed bank transaction data, no file, D-39 item 1), a correction (warning not to type buyer data) or a reversal (`ConfirmSubmit`) and see the payee account unmasked while a commission is payable need `affiliate.payments.manage` (owner; usable while billing is read-only) | `test/t110-seller-settings.test.ts`, `test/t108-membership.test.ts`, `test/t109-affiliate-payments.test.ts`, `e2e/t110-seller.spec.ts`; Amount equals commissions plus corrections (DB `BKAP1`); HTML and RSC inspected for buyer data and the unmasked number | T-110, UX-20, T-109 | Implemented |
| SF-12 | `/s/[store]/promo` | `(storefront)/s/[store]/(shop)/promo/page.tsx`; link in `(storefront)/s/[store]/(shop)/layout.tsx` | `promotions/storefront.ts` `storefrontPromotions`, `promoHubTitle`; `coverImages` (`storefront/content.ts`) | `promo_hub`, `discount`, `flash_sale`, `flash_sale_item`, `collection` | Public active store; only live, usable, public offers; disabled hub is not found | `test/t46-promotions.test.ts` ("storefront projection"), `e2e/t46.spec.ts` | T-46, UX-16 | Implemented |
| SF-01 | `/s/[store]` · host mode `/` | `(storefront)/s/[store]/(shop)/layout.tsx`, `(storefront)/s/[store]/(shop)/page.tsx`, `(storefront)/s/[store]/(shop)/_lib.ts` (`storeShell`), `s/[store]/(shop)/_components/*`, `(storefront)/s/[store]/(shop)/not-found.tsx` | `storefrontScope` (`platform/scoped.ts`); `getStorefrontStore`, `listPublishedCollections`, `listPublishedPages`, `coverImages` (`storefront/content.ts`); `listPublishedProducts` (`storefront/storefront.ts`); `slugFromHost` (`platform/host.ts`) | `store`, `product`, `variant`, `media`, `collection`, `page` | active store only; unknown/suspended → 404 | `test/tenant-isolation.test.ts`, `test/lifecycle.test.ts`, `e2e/purchase.spec.ts`, `e2e/content.spec.ts`, `e2e/security-headers.spec.ts` | T-2, T-24 | Implemented |
| SF-02 | `/s/[store]/collections/[slug]` | `(storefront)/s/[store]/(shop)/collections/[slug]/page.tsx` | `getPublishedCollection`, `coverImages` (`storefront/content.ts`) | `collection`, `collection_product`, `product` | published + active only | `test/content.test.ts`, `e2e/content.spec.ts` | T-25 | Implemented |
| SF-03 | `/s/[store]/search?q=` | `(storefront)/s/[store]/(shop)/search/page.tsx`, `_components/search-form.tsx` | `searchPublishedProducts`, `SEARCH_LIMIT` (`storefront/content.ts`; ILIKE, 24 results) | `product`, `variant` | active products of that store | `test/content.test.ts` ("storefront search"), `e2e/content.spec.ts` | T-25 | Implemented |
| SF-04 | `/s/[store]/products/[slug]` (slug or catalog id; legacy db id and aliases 308) | `(storefront)/s/[store]/(shop)/products/[slug]/page.tsx`, `(storefront)/s/[store]/(shop)/actions.ts` (`addToCart`) | `getPublishedProduct`, `setCartLine` (`storefront/storefront.ts`; T-111 digital badge, delivery note and unlimited-stock variants), `publishedProductImages` (`storefront/content.ts`), `canonicalSlug` (`seller/commerce/catalog.ts`); `limitCartMutation` (`seller/commerce/checkout.ts`) | `product`, `variant`, `product_slug_alias`, `media`, `cart`, `cart_line`, `rate_limit` | public; cart cookie `bl_cart_<storeId>` | `test/catalog.test.ts`, `e2e/purchase.spec.ts`, `e2e/catalog.spec.ts`, `e2e/signals.spec.ts`, `e2e/t111.spec.ts` | T-2, T-14, T-111 | Implemented |
| SF-05 | `/s/[store]/pages/[slug]` | `(storefront)/s/[store]/(shop)/pages/[slug]/page.tsx`, `_components/markdown-lite.tsx` | `getPublishedPage` (`storefront/content.ts`) | `page` | published only | `test/content.test.ts`, `e2e/content.spec.ts` | T-25 | Implemented |
| SF-06 | `/s/[store]/cart` | `(storefront)/s/[store]/(shop)/cart/page.tsx`, `(storefront)/s/[store]/(shop)/actions.ts` (`updateCart`) | `getCart`, `setCartLine` (`storefront/storefront.ts`; T-111 digital tag & unlimited stock); `limitCartMutation`, `CART_MAX_LINES` (`seller/commerce/checkout.ts`); `coverImages`, `variantCatalogIds` | `cart`, `cart_line`, `rate_limit` | cart cookie = capability (D-6) | `test/tenant-isolation.test.ts`, `test/checkout2.test.ts` ("abuse controls"), `e2e/purchase.spec.ts`, `e2e/t111.spec.ts` | T-2, T-30, T-111 | Implemented |
| SF-07 | `/checkout?store=<slug>` | `(checkout)/checkout/layout.tsx` (platform-owned, no theme), `(checkout)/checkout/page.tsx`, `(checkout)/checkout/actions.ts` (`submitCheckout`) | `checkoutSummary`, `checkoutPaymentChannels`, `checkoutShippingOptions`, `searchDestinationAreas`, `placeOrder` (`seller/commerce/checkout.ts`; T-111 digital-only skips shipping & requires e-mail, mixed quotes physical lines only & forbids COD, free-shipping threshold ignores digital lines); T-105: for a store on its own account the one eligibility function `sellerShippingOptions`/`sellerMethods` and the submit check `chosenShippingFee` (stale price via the shown `shippingQuote`) in `shipping/rules.ts`; T-116 payee notice naming the store; promotion validation in `promotions/checkout.ts`, attribution in `affiliate/referral.ts`, payment attempts in `payments/attempts.ts`, financial snapshots in `ledger/finance.ts`; session capture in `seller/commerce/abandoned.ts` | `cart`, `order`, `order_line`, `variant.stock`, `store_pickup_area`, `shipping_margin_rule`, `store_courier_rule`, `store_shipping_setting`, `shipping_area`, `rate_limit`, `job`, `order_notification`, `signal_event`, `order_signal_context` | cart cookie; idempotency key + request hash; limits 60/10 min per IP, 5/min per cart, 10/10 min per phone | `test/checkout.test.ts`, `test/checkout2.test.ts`, `test/t105-mengantar-seller-key.test.ts`, `test/t111-digital-kind.test.ts`, `e2e/purchase.spec.ts`, `e2e/checkout2.spec.ts`, `e2e/channels.spec.ts`, `e2e/t105.spec.ts`, `e2e/t111.spec.ts`, `e2e/t116.spec.ts` | T-19, T-30, T-34, T-35, T-37, T-45, T-46, T-49, T-52, T-105, T-111, T-116 | Implemented locally; fake payment, gated shipping; reservation policy T-88 and capture consent open |
| SF-08 | `/checkout/confirmation?order=` | `(checkout)/checkout/confirmation/page.tsx` | `getBuyerOrder` (`seller/commerce/checkout.ts`), `channelReturnTarget` (`storefront/channels.ts`), `purchaseEventId` (`storefront/signals.ts`); `browserMatch`, `signalsFor` (`lib/signals.ts`); T-113 `buyerBankTransfer` (`payments/bank-transfer.ts`), `signOrderLink`: a bank-transfer order shows the seller's frozen accounts, the exact total and the link to the order-status page for the proof; T-116 payee notice naming the store; T-111 omits shipping block for digital-only orders | `order`, `order_line`, `payment_attempt`, `checkout_handoff`, `storefront_channel` | checked-out cart cookie `bl_order_cart` | `test/checkout.test.ts`, `e2e/purchase.spec.ts`, `e2e/channels.spec.ts`, `e2e/signals.spec.ts`, `e2e/t111.spec.ts`, `e2e/t113.spec.ts`, `e2e/t116.spec.ts` | T-19, T-38, T-49, T-78, T-111, T-113, T-116 | Implemented locally; raw QRIS payload/copy only; image remains T-78 |
| SF-09 | `/s/[store]/lp/[slug]` (proposed `/lp/:slug`) | `(storefront)/s/[store]/lp/[slug]/page.tsx`, `lp/_components/landing-renderer.tsx`, `lp/_components/order-form.tsx`, `lp/lp.css`, `(storefront)/s/[store]/lp/actions.ts` (`orderFromLanding` → `/checkout?store=<slug>`); outside the `(shop)` shell; pixels via `components/pixels/**` | `storefrontScope` (`platform/scoped.ts`); `getPublishedLandingPage` (`storefront/landing.ts`; published pointer only); `setCartLine` (`storefront/storefront.ts`), `limitCartMutation` (`seller/commerce/checkout.ts`) | `landing_page`, `landing_page_revision`, `product`, `variant`, `media`, `cart`, `cart_line`, `rate_limit` | public; active store, published page only, else 404; cart cookie `bl_cart_<storeId>` | `test/landing.test.ts`, `e2e/landing.spec.ts` (theme switch leaves the LP unchanged; hand-off to hosted checkout) | T-42 | Implemented |
| SF-10 (added 2026-10-07) | `/checkout/h/invalid` | `(checkout)/checkout/h/invalid/page.tsx` | — (landing for unknown/expired/used handoff codes from HTTP-12) | — | public | `e2e/channels.spec.ts` (replayed handoff) | T-19 | Implemented |
| SF-11 (added 2026-10-07) | `/o/[token]` | `(public-services)/o/layout.tsx`, `(public-services)/o/[token]/page.tsx`, `(public-services)/o/[token]/actions.ts` (`submitRefundDestinationAction`, T-37; T-113 `uploadProofByLinkAction`), `(public-services)/o/[token]/not-found.tsx` | `getOrderForLink`, `getRefundForLink`, `submitRefundDestination` (`ledger/refunds.ts`, T-37: the buyer supplies the refund destination on the signed page), `verifyOrderLink`, `BUYER_STATUS_LABEL` (`ops/jobs/notify.ts`); `getShipmentForLink`, `shipmentTimeline`, `providerStatusLabel` (`shipping/fulfillment.ts`; status, resi and courier timeline only); T-113 `buyerBankTransfer`, `uploadPaymentProof` (`payments/bank-transfer.ts`, RL-PROOF-UPLOAD, content-sniffed images, private store `payments/proof-store.ts`); T-112 `resolveOrderDigitalGrants` (`seller/commerce/digital.ts`, single reader, RL-ACCESS-OPEN, no-referrer links, plain-text note, hidden on expiry/revocation/store suspension); T-116 payee notice naming the store | `order`, `order_line`, `shipment`, T-113 `order_bank_transfer`, `payment_proof`, T-112 `digital_grant`, `product_access_item`, `product_access_note`, `rate_limit` | HMAC-SHA256 signed link, 30-day TTL (`ORDER_LINK_SECRET`) | `test/notify.test.ts`, `test/fulfillment.test.ts` ("signed buyer link"), `e2e/notify.spec.ts`, `e2e/fulfillment.spec.ts`, `test/t113-bank-transfer.test.ts`, `e2e/t113.spec.ts`, `e2e/t116.spec.ts`, `test/t112-digital-delivery.test.ts`, `e2e/t112.spec.ts` | T-36, T-39, T-112, T-113, T-116 | Implemented |
| WEB-01 (added 2026-10-07) | `/` | `(platform)/page.tsx` (brand placeholder), `layout.tsx` | — | — | public | `e2e/security-headers.spec.ts` (headers only) | T-1 | Implemented as placeholder; marketing site not planned on `apps/web` (D-2) |
| OPS-01 (added 2026-10-07) | `/dev/outbox` | `(public-services)/dev/outbox/page.tsx` | `listOutbox` (`platform/accounts.ts`) | `mail_outbox` | Dev-only; production needs DEV_OUTBOX=1 AND a loopback request host | `e2e/accounts.spec.ts` ("dev outbox is hidden in production"), `e2e/notify.spec.ts` | T-22, T-36, T-73 | Implemented (dev tool) |

### HTTP handlers (no browser page)

| ID | Method and route | Entry file | Server operations | Data | Auth / limits | Tests | Task | Status |
|---|---|---|---|---|---|---|---|---|
| HTTP-01 | `GET`/`POST /api/auth/[...all]` | `api/auth/[...all]/route.ts` → `lib/auth.ts` | Better Auth handler (email+password, `twoFactor` TOTP, reset); `dbMailer`; `auditLog` on `password.reset`; `GET /api/auth/csrf-token` issues the session- or MFA-challenge-bound CSRF token (T-82) | `user`, `session`, `account`, `verification`, `two_factor`, `mail_outbox`, `audit_log`, `rate_limit` | Better Auth built-in limiter: 3 / 10 s on `/sign-in*`, 3 / 60 s on reset requests, counted on the shared Postgres `rate_limit` table (`authRateLimitStorage`, T-83, D-26); non-safe methods need the exact surface `Origin`, no `Sec-Fetch-Site: cross-site`, and the `x-bl-csrf` token once a session or MFA challenge exists (T-82) | `e2e/accounts.spec.ts`, `e2e/auth-csrf.spec.ts`, `e2e/host-mode-t83-rate-limit.spec.ts`, `test/auth-rate-limit.test.ts`; 429 observed (BUILD-LOG) | T-17, T-22, T-82, T-83 | Implemented |
| HTTP-02 | `GET /api/health` | `api/health/route.ts` | none (liveness, no DB) | — | public | `scripts/verify-docker.sh`, Dockerfile `HEALTHCHECK` | T-18 | Implemented |
| HTTP-33 | `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE`/`OPTIONS /api/internal/www-redirect` | `(platform)/api/internal/www-redirect/route.ts` | WWW-only proxy transport: GET/HEAD emit the dispatcher's absolute apex Location with 308; other methods/direct foreign requests return 404 | — | verified WWW Host and proxy-overwritten internal header; HTTP(S), same apex, no credentials; no-store; no mutation/auth authority | `e2e/host-mode-www.spec.ts`, `e2e/host-mode.spec.ts` | T-70, T-82, T-95 | Implemented (T-82 accepted locally 2026-11-05; Log System module mapped by T-95; full suite green in T-85) |
| HTTP-03 | `GET /api/ready` | `api/ready/route.ts` | `db().execute("select 1")` with 2 s timeout → 503 | — | public, `no-store` | `e2e/ops.spec.ts` (DB unreachable → 503) | T-23 | Implemented |
| HTTP-04 | `POST /api/signals` | `api/signals/route.ts` | `collectFunnelEvent`, `CLICK_COOKIE` (`storefront/signals.ts`), `enforceLimits` (`seller/commerce/checkout.ts`), `storefrontScope`; `clientIp` (`lib/storefront.ts`) | `signal_event`, `rate_limit` | anonymous; 8 KB body; 600 / 10 min per IP | `test/signals.test.ts` ("browser funnel events"), `e2e/signals.spec.ts` | T-38 | Implemented |
| HTTP-05 | `GET /api/storefront/v1/products` | `api/storefront/v1/products/route.ts`, `_lib.ts` (`withChannel`, `apiError`, `cartJson`, `canonicalPath`) | `authenticateChannel` (`storefront/channels.ts` via `resolveChannelStore` in `platform/resolvers.ts`, T-59), `listPublishedProducts` (`storefront/storefront.ts`) | `storefront_channel`, `product`, `variant` | bearer channel token (`blsk_…`); served on `app` host in host mode (DOM-5, T-70); returns `catalog_id` (T-14); no pagination, no rate limit | `test/channels.test.ts`, `test/rls-contract.test.ts`, `test/host.test.ts`, `e2e/channels.spec.ts` | T-16 | Implemented (`openapi.yaml` `listStorefrontProducts` `x-implemented`) |
| HTTP-06 | `GET /api/storefront/v1/products/[slug]` | `api/storefront/v1/products/[slug]/route.ts` | `authenticateChannel` (`storefront/channels.ts`), `getPublishedProduct` (`storefront/storefront.ts`; resolves slug, `catalog_id`, legacy id and `product_slug_alias`) | `storefront_channel`, `product`, `variant`, `product_slug_alias` | channel token; served on `app` host in host mode (DOM-5, T-70) | `test/channels.test.ts`, `test/catalog.test.ts`, `e2e/channels.spec.ts` | T-16 | Implemented (`getStorefrontProduct`) |
| HTTP-07 | `POST /api/storefront/v1/carts` | `api/storefront/v1/carts/route.ts` | `createEmptyCart` (`storefront/channels.ts`), `setCartLine` (enforces `assertCartHasRoom` 30-line cap, T-30), `getCart` (`storefront/storefront.ts`) | `cart`, `cart_line` | channel token; cart id = capability; max 50 initial items, 30 distinct lines, qty ≤ 99; no HTTP rate limit | `test/channels.test.ts`, `e2e/channels.spec.ts` | T-16 | Implemented (`createCart`) |
| HTTP-08 | `GET /api/storefront/v1/carts/[cartId]` | `api/storefront/v1/carts/[cartId]/route.ts` | `ownsOpenCart` (`storefront/channels.ts`), `getCart` (`storefront/storefront.ts`) | `cart`, `cart_line` | channel token; foreign/checked-out → 404; no HTTP rate limit | `test/channels.test.ts`, `e2e/channels.spec.ts` | T-16 | Implemented (`getCart`) |
| HTTP-09 | `POST /api/storefront/v1/carts/[cartId]/items` | `api/storefront/v1/carts/[cartId]/items/route.ts` | `ownsOpenCart` (`storefront/channels.ts`), `setCartLine` (`assertCartHasRoom` 30-line cap), `getCart` (`storefront/storefront.ts`) | `cart_line` | channel token; qty ≤ 99, 30-line cap; no HTTP rate limit | `test/channels.test.ts`, `e2e/channels.spec.ts` | T-16 | Implemented (`addCartItem`) |
| HTTP-10 | `PATCH /api/storefront/v1/carts/[cartId]/items/[variantId]` | `api/storefront/v1/carts/[cartId]/items/[variantId]/route.ts` | `ownsOpenCart` (`storefront/channels.ts`), `setCartLine`, `getCart` (`storefront/storefront.ts`) | `cart_line` | channel token; qty 0 removes; no HTTP rate limit | `test/channels.test.ts` | T-16 | Implemented (`updateCartItem`) |
| HTTP-11 | `POST /api/storefront/v1/carts/[cartId]/checkout-handoffs` | `api/storefront/v1/carts/[cartId]/checkout-handoffs/route.ts` | `createHandoff` (`storefront/channels.ts`); `surfaceOriginsFromEnv` (`platform/host.ts`: `CHECKOUT_ORIGIN` → `PLATFORM_ORIGIN` → `BETTER_AUTH_URL` fallback, never request origin, T-70) | `checkout_handoff`, `cart_line` | channel token; 10-minute one-use code | `test/channels.test.ts`, `e2e/channels.spec.ts` | T-19 | Implemented (`createCheckoutHandoff`) |
| HTTP-12 | `GET /checkout/h/[code]` | `(checkout)/checkout/h/[code]/route.ts` | `exchangeHandoff` (`storefront/channels.ts` via `resolveHandoffStore` in `platform/resolvers.ts`, T-59); sets `cartCookie(storeId)` (`lib/storefront.ts`) and 303-redirects to `/checkout?store=`; failure → SF-10 | `checkout_handoff`, `storefront_channel`, `store`, `cart` | one-use code, consumed atomically; served on `checkout` host in host mode (DOM-5, T-70) | `test/channels.test.ts` ("consumed exactly once"), `test/host.test.ts`, `e2e/channels.spec.ts` | T-19 | Implemented |
| HTTP-32 | `GET /checkout/r/[token]` (WhatsApp recovery resume link) | `(checkout)/checkout/r/[token]/route.ts` | `resumeCheckout`, `verifyResumeToken` (`seller/commerce/abandoned.ts`); sets `bl_cart_<storeId>` and redirects to `/checkout?store=`; every failure → SF-10; redeemed on the store host for its own store only, never on the checkout host (T-103) | `checkout_session`, `cart`, `cart_line`, `store`, `rate_limit` | HMAC token `v1.<key_id>.<store_id>.<public_id>.<expiry>.<mac>` under `KEYRING_CHECKOUT_RESUME` (constant-time; bound to the store and one session; 7 days; dead once the session is recovered); 60 / IP / 10 min; carries no buyer data and never the session's primary key | `test/t45-abandoned.test.ts` ("signed resume link"), `e2e/t45.spec.ts` | T-45 | Implemented |
| HTTP-13 | `GET /s/[store]/media/[id]` | `(storefront)/s/[store]/media/[id]/route.ts` | `getPublicMedia` (`storefront/content.ts`); `readMedia`, `imageResponse` (`lib/media.ts`) | `media` (files under `MEDIA_DIR`) | public for active products of the store; sandboxing CSP, `nosniff` | `test/content.test.ts`, `e2e/security-headers.spec.ts` ("served product image") | T-25 | Implemented |
| HTTP-14 | `GET /seller/products/[id]/media/[mediaId]` | `(seller)/seller/products/[id]/media/[mediaId]/route.ts` | `sellerContext`, `listProductMedia`, `mediaKey` (`storefront/content.ts`); `readMedia` | `media` | active membership (`catalog.read`) | `test/content.test.ts`, `e2e/content.spec.ts` | T-25 | Implemented |
| HTTP-15 | `GET /feeds/[token]/meta.csv`, `GET /feeds/[token]/google.xml` (Meta CSV / Google Merchant RSS 2.0) | `(public-services)/feeds/[token]/meta.csv/route.ts`, `(public-services)/feeds/[token]/google.xml/route.ts`, `(public-services)/feeds/_response.ts` (`feedResponse`) | `resolveFeedToken`, `limitFeedFetch`, `FEED_FETCH_LIMIT`, `feedItems`, `renderMetaCsv`, `renderGoogleRss`, `storeBaseUrl` (`storefront/feeds.ts`) | `feed_token`, `product`, `variant`, `media`, `store`, `rate_limit` | feed token in the URL (`blfd_…`, hash + constant-time compare, one active per store); 404 for unknown/revoked/suspended; 60 fetches / store / hour → 429 | `test/feeds.test.ts`, `e2e/feeds.spec.ts` | T-40 | Implemented (no upload to Meta/Google; acceptance unverified) |
| HTTP-16 (added 2026-10-07) | `GET /seller/privacy/export?q=<phone or e-mail>` | `(seller)/seller/privacy/export/route.ts` | `sellerScope` (`lib/context.ts`); `exportBuyerData`, `normalizeBuyerKey` (`seller/commerce/privacy.ts`; audited `privacy.export` with a hashed key prefix) | `order`, `order_line`, `order_status_history`, `order_notification`, `shipment`, `checkout_session`, `mail_outbox` (definer export), `audit_log` | `privacy.manage` (owner; others 403); invalid key 400; `Content-Disposition: attachment`, `no-store` | `test/privacy.test.ts` ("export"), `e2e/privacy.spec.ts` | T-43, T-45, T-47, T-73 | Implemented |
| HTTP-17 | `POST /api/payments/autolaris/callback` | `(public-services)/api/payments/autolaris/callback/route.ts` | `acceptPaymentCallback`, `callbackBodyShape` (`payments/callback.ts`), `verifyCallbackToken` (`payments/signature.ts`), `resolvePaymentAttemptStore` (`platform/resolvers.ts`), `enforceLimits`; the route only maps `PaymentContractError.code` to a status | `payment_attempt`, `payment_callback`, `order`, `job`, `rate_limit` | domain-tagged HMAC reference `?cb=<reff>.<hmac128>` bound to the attempt (constant-time compare; no signing secret → 503); 16 KB body; 120 / min per IP; a trigger only: records the body digest and enqueues the `payment.verify` inquiry, never changes a payment, an order or money | `test/t49-payments.test.ts`, `e2e/t49.spec.ts` | T-49 | Implemented (fake adapter only; live settlement stays operator-confirmed until the vendor codes are observed) |
| HTTP-26 | `POST /api/shipping/mengantar/webhook?h=<store webhook id>` | `(public-services)/api/shipping/mengantar/webhook/route.ts` | `receiveMengantarWebhook`, `verifyMengantarSignature`, `mengantarWebhookSignature` (`shipping/sync.ts`); store through `resolve_mengantar_webhook_store` (definer, app pool), the sealed secret through `provider_key_envelope(store, 'mengantar_webhook')` | `store_shipping_sync`, `store_shipping_account` (non-secret columns), `shipping_webhook_event`, `shipment` (read only), `job` (`shipment.track`), `rate_limit` | the store's own Webhook Secret: HMAC-SHA256 of `{x-timestamp}.{raw body}`, constant time; timestamp within 5 minutes; `x-environment: sandbox` refused for a production account; 4 KB body; signature unique per store (replay = duplicate); RL-MENGANTAR-WH 600 / 10 min per store after the signature; a trigger only: stores the event and enqueues one tracking read per parcel and minute, never writes a parcel or an order (ADR-0013 decision 43) | `test/t115-mengantar-lock.test.ts`, `e2e/t115.spec.ts` | T-115 | Implemented (local; the documented test vector passes; no delivery from Mengantar observed) |
| HTTP-27 | `GET /r/[token]` (referral link and click capture; `HEAD` redirects and never captures) | `(public-services)/r/[token]/route.ts` | `captureReferralClick` (`affiliate/click.ts`; DB function `affiliate_capture_click`), `classifyClickRequest`, `addReferralClick` (`affiliate/code.ts`), `storeBaseUrl` (`storefront/feeds.ts`), `clientIp` | `affiliate_link`, `affiliate_click`, `affiliate_counter`, `rate_limit` | public on the apex host and, for its own store's links only, on the store host (DOM-5, GET only; C-D1, T-103: another store's link is the unknown-link not-found, the capture is rolled back); destination from the link record, never a parameter; click only for a top-level navigation (Sec-Fetch-Mode navigate and Dest document, no prefetch); RL-CLICK 120 / 10 min per IP and 600 / 10 min per link, over the limit redirects without a click; unknown, revoked, expired, blocked and suspended answer one identical not-found; cookie `bl_click` (`__Host-bl_click` in production), HttpOnly, SameSite=Lax, host-only | `test/t52-click.test.ts`, `test/t52-policy.test.ts`, `e2e/t52.spec.ts` | T-52 | Implemented locally 2026-10-28 (same-origin continuity; the cross-origin handoff is deferred, `docs/tracks/t52.md`) |
| HTTP-34 | `GET /o/[token]/proof/[proofId]/[n]` | `(public-services)/o/[token]/proof/[proofId]/[n]/route.ts` | `getOrderForLink`, `resolveBuyerOrder`, `buyerProofFile` (`payments/bank-transfer.ts`), `readProofFile`, `proofResponse` (`payments/proof-store.ts`) | `payment_proof`; files under `PRIVATE_MEDIA_DIR` | the signed order-status link of the proof's own order only (a store host serves only its own store's link); attachment, `default-src 'none'; sandbox`, `no-store`; never the public media route | `test/t113-bank-transfer.test.ts`, `e2e/t113.spec.ts` | T-113 | Implemented |
| HTTP-35 | `GET /seller/orders/[id]/proof/[proofId]/[n]` | `(seller)/seller/orders/[id]/proof/[proofId]/[n]/route.ts` | `sellerContext`, `sellerProofFile` (`payments/bank-transfer.ts`), `readProofFile`, `proofResponse` (`payments/proof-store.ts`) | `payment_proof`; files under `PRIVATE_MEDIA_DIR` | the store's finance role (`finance.confirm_payment`, owner) in its own store context; another store's proof or another order's proof is a 404; attachment, sandboxed, `no-store` | `test/t113-bank-transfer.test.ts`, `e2e/t113.spec.ts` | T-113 | Implemented |

Not implemented as HTTP: every `/seller/*` and `/admin/*` operation in
`openapi.yaml` (server actions and server components only — see
09-API-SPECIFICATION "Implemented versus proposed"),
`/session`, `/storefront/config`, collections/pages over the Storefront API,
`getOrderOutcome`, hosted-checkout session endpoints (AutoLaris HTTP-17 and
Mengantar webhook HTTP-26 exist locally).

### Background entry points (`packages/db/src/`)

| ID | Command (repo root) | Entry file | Operations and handlers | Data | Role / env | Tests | Task | Status |
|---|---|---|---|---|---|---|---|---|
| JOB-01 | `pnpm --filter @bukalaris/db worker [-- --once]` | `worker.ts` | `runOnce` and claim/lease/priority in `ops/jobs/jobs.ts`; tick in `ops/jobs/scheduler.ts`; unknown reconciliation in `ops/jobs/manage.ts`; worker imports shipment, shipping-account, buyer, affiliate, billing, payment, ledger and mail registrations (JOB-07 to JOB-38); T-113 `bank_transfer.expire` (`payments/bank-transfer.ts` `expireBankTransferOrders`, every minute): an unpaid bank-transfer order past its payment window is cancelled and restocked unless a proof waits for the seller | `job`, `order`, `order_notification`, `mail_outbox`, `signal_event`, `signal_destination`, `shipment` | `bukalaris_platform` via `PLATFORM_DATABASE_URL`; `WORKER_POLL_MS`, `WORKER_BATCH`, `SCHEDULER_TICK_MS`, `SIGNALS_LIVE`, `ORDER_LINK_SECRET` (required: the worker exits before claiming without it, T-126), `INTEGRATION_TOKEN_KEY`, per-surface origins `OWNER_ORIGIN`, `APP_ORIGIN`, `CHECKOUT_ORIGIN` for links (`BETTER_AUTH_URL` is only the local one-host and development fallback) | `test/jobs.test.ts`, `test/notify.test.ts`, `test/signals.test.ts`, `test/checkout.test.ts`, `test/fulfillment.test.ts`; runs as second `webServer` in `apps/web/playwright.config.ts` | T-32, T-74, T-84, T-113 | Implemented locally; worker command documented, not provisioned; container proof in `pnpm verify:docker` since T-84 (`scripts/verify-docker.sh`, 2026-11-05) |
| JOB-02 | `pnpm --filter @bukalaris/db cleanup` | `cleanup.ts` | `sweepCheckoutSessions` (`seller/commerce/abandoned.ts`): idle 60 min, purge 30 days; `cleanupIdleCarts`, `purgeSignalContext`, optional `redactStaleOrders` via `retentionDays`; T-113 `purgeProofFiles` (`payments/bank-transfer.ts`) deletes proof files of orders closed longer than the `payment_proof` retention period (90 days, D-33) and keeps the rows | `cart`, `cart_line`, `checkout_handoff` (cascade), `rate_limit`, `order_signal_context`, `signal_event`; with retention on: `order`, `order_notification`, `mail_outbox`, `order_redaction`, `audit_log` | `bukalaris_platform`; `CART_IDLE_HOURS`, `BUYER_DATA_RETENTION_DAYS` | `test/checkout2.test.ts` ("cleanup deletes only open carts…"), `test/signals.test.ts` ("retention"), `test/privacy.test.ts` ("retention job") | T-30, T-38, T-43, T-45, T-113 | Implemented locally; external schedule at least every 15 min pending; buyer retention OFF; no cleanup heartbeat implemented |
| JOB-03 | `pnpm db:migrate` | `migrate.ts` | Drizzle `migrate()` over journaled migrations `0000` through `0029`; pending T-59 contract is not part of this command | Whole schema plus append-only handwritten grants/guards; runtime/journal guards remain T-76/T-77 | `bukalaris_owner` via `MIGRATION_DATABASE_URL` only (no fallback) | `scripts/verify-docker.sh`, Docker target `migrate`, `scripts/db-restore-rehearsal.sh` | T-18, T-27 | Implemented |
| JOB-04 | `pnpm db:seed` | `seed.ts` | Seed stores/catalog/pickup plus local operator capabilities from `ops/capabilities-bootstrap.ts` (`LOCAL_SEED_OPERATOR_CAPABILITIES`); not a production bootstrap | two stores, operator, owners, staff, `recovery-a@` | `bukalaris_platform`; refuses `NODE_ENV=production`; idempotent | `e2e/global-setup.ts` (fixture setup), `test/tenant-isolation.test.ts`, `e2e/accounts.spec.ts` | T-1 | Implemented (dev only) |
| JOB-05 | `node packages/db/src/local-roles.ts <admin url>` | `local-roles.ts` | `prepareLocalDatabase`, `wipeLocalDatabase`, `localRoleUrl` (placeholder passwords = role names) | `*_test` / `*_e2e` databases only | compose superuser; refuses production | `test/global-setup.ts`, `e2e/global-setup.ts` (guarded fixtures), `test/rls.test.ts` | T-27 | Implemented (local/test only) |
| JOB-06 | `pnpm db:seed:demo [-- --reset]` | `demo/seed-demo.ts`, `demo/data.ts`, `demo/png.ts` (generated placeholder PNGs, `node:zlib` only) | `seedDemo` (stores via `createStore`, catalog via `seller/commerce/catalog.ts`/`addProductMedia`, orders via cart → `placeOrder` → `transitionOrder`, outbox settled with `runOnce`) | four fictional stores, owners/staff, demo operator, products, variants, media files under `MEDIA_DIR`, collections, pages, orders, jobs, signal events, mails | `bukalaris_platform`; refuses `NODE_ENV=production`, non-loopback hosts and `*_e2e` databases; skips when complete | `test/demo.test.ts` | T-47 (demo extension; initial owner-directed seed) | Implemented (local only) |
| JOB-07 (added 2026-10-07) | worker handlers `shipment.book`, `shipment.track` (run inside JOB-01) | `shipping/fulfillment.ts`, `shipping/mengantar/booking.ts` (`mengantarBookingFromEnv`, `fakeMengantarBooking` in `shipping/fulfillment.ts`) | `SHIPMENT_BOOK`, `SHIPMENT_TRACK`, `isRetryableBookingError` (only 409/429 retry; timeout/5xx fail closed), `mapProviderStatus` (T-115: the one table of `shipping/parcel-state.ts`; `shipment.track` is the single writer of parcel state, re-reads the row under lock, ignores an answer older than the applied `lastStatusChange` and never moves a final parcel; records `shipment_status_event` and the documented figures), `trackDelayMs` (15 min doubling to 6 h, `MAX_TRACK_POLLS` 60); order shipped/completed through `applyTransition` (`seller/commerce/orders.ts`); provider writes serialised with `pg_advisory_xact_lock` | `shipment`, `order`, `order_status_history`, `order_notification`, `job` | platform role, results written in `withStore`; real adapter only with `MENGANTAR_API_KEY` + `MENGANTAR_PICKUP_ADDRESS_ID` (optional `MENGANTAR_PICKUP_TIME_ID`), every write refused unless `MENGANTAR_WRITE_ENABLED=1`; COD refused unless `ALLOW_COD_BOOKING=1` | `test/fulfillment.test.ts`, `test/t115-mengantar-lock.test.ts`, `e2e/fulfillment.spec.ts` | T-39, T-115 | Implemented on the fake adapter; provider shapes UNVERIFIED until an approved write test |

| JOB-08 | `Partner account provision/sweep/sync` | `shipping/jobs.ts` | `provisionShippingAccount`, `sweepPendingAccounts`, `syncShippingAccounts` (`shipping/accounts.ts`); minute sweep, hourly sync (registrations in `shipping/jobs.ts` are shared with JOB-23 and JOB-37) | `store_shipping_account`, `shipping_partner_budget` | Platform worker; live Partner schedules no-op without adapter; rotation/write gates remain | `test/t48-accounts.test.ts` | T-48 | Implemented locally (fake transport; live semantics gated) |
| JOB-09 | `Hourly billing.cycle` | `billing/jobs.ts` | Billing cycle and instruction/verification handlers; shared invoice creator in `billing/invoices.ts` | `store_subscription`, `subscription_invoice`, `subscription_payment_attempt` | Platform worker; fake payment/mail only | `test/t50-cycle.test.ts` | T-50 | Implemented locally (local; real dunning/payment gated) |
| JOB-10 | `buyer.resolve` | `buyer/jobs.ts` | ID-only order intent resolves identity through `buyer/resolve.ts` | `buyer`, `buyer_identifier`, `buyer_order_link`, `order` | Platform worker; no buyer portal proof is implied | `test/t57-buyer.test.ts` | T-57 | Implemented locally (identity core only; portal T-58 unbuilt) |
| JOB-12 | `Minute approval.expire` | `ops/console-approvals.ts` | `expireApprovals` (`ops/capabilities-approvals.ts`); no action execution | `approval_request` | Platform worker; this handler expires approvals, not a proven general temporary-grant sweep | `test/t62-console.test.ts` | T-62 | Implemented locally (approval expiry only) |
| JOB-13 | `Daily retention.issue_report` | `ops/jobs/retention.ts` | `purgeClass` / `retention_purge_issue_report` | `issue_report`, `retention_policy` | Platform worker; owner-side purge; OFF until period set | `test/retention.test.ts` | T-68 | Implemented locally (period gate; append-only note/audit-text issue remains T-68) |
| JOB-20 | `affiliate.catalog.project` | `affiliate/jobs.ts` | Projection handler plus rebuild adapter in `affiliate/catalog.ts` | `affiliate_offer`, `affiliate_catalog` | Store-scoped ID intent; no buyer PII | `test/t52-catalog.test.ts` | T-52 | Implemented locally (local; deferred projection/race findings remain T-52) |
| JOB-21 | `Scheduler tick (JOB-01 loop)` | `ops/jobs/scheduler.ts` | `schedulerTick`, `registeredSchedules`, `schedulerHealth`; DB clock and unique kind/period | `job`, `scheduler_cursor`, `scheduler_heartbeat` | Platform worker; `--once` does not tick; cleanup remains external | `test/scheduler.test.ts` | T-74 | Implemented locally (local scheduler; no cleanup heartbeat is claimed) |
| JOB-22 | `Claim/lease/unknown/requeue in JOB-01` | `ops/jobs/manage.ts` | `reconcileUnknownJobs`; claim/lease machinery in `ops/jobs/jobs.ts`, health in `ops/jobs/observability.ts` | `job`, `audit_log` | Platform worker; management requires ops.jobs.manage; unknown effects never blindly redispatched | `test/jobs-hardening.test.ts` | T-74 | Implemented locally (framework, not a separate daemon) |
| JOB-23 | `Hourly shipping credential reseal` | `shipping/jobs.ts` | `resealShippingCredentials` (`shipping/accounts.ts`) | `store_shipping_account` | Platform worker; shipping ring implemented; generic integration/tax reseal schedule not claimed | `test/t48-accounts.test.ts` | T-48 | Implemented locally (shipping only; tax registration remains T-65) |
| JOB-24 | `Minute ledger.release` | `ledger/release.ts` | `releaseAll`, `releaseStore`; delivered/reconciled COD, delivered prepaid; locks and pagination | `ledger_entry`, `reconciliation_batch_item` | Platform worker; local reconciliation evidence, no live transfers | `test/t37-ledger.test.ts` | T-37 | Implemented locally (local money release; live provider gates unchanged) |
| JOB-25 | `Minute payment.advice_poll`, `payment.status_check` (minute, T-106), `payment.credentials.reseal` (hourly, T-106), daily `payment.callback_redact` | `payments/jobs.ts` | `pollAdvice` is observe-only; `checkSellerPayments` (`payment.status_check`, minute, T-106), `resealPaymentCredentials` (`payment.credentials.reseal`, hourly, T-106), instruction/verify and callback-redaction handlers registered here too | `payment_attempt`, `payment_observation`, `payment_callback`, `store_payment_account`, `job` | Platform worker; authoritative verification separate from poll; fake AutoLaris | `test/t49-payments.test.ts`, `test/t106-autolaris-seller-key.test.ts` | T-49, T-106 | Implemented locally (vendor codes/transport unverified) |
| JOB-27 | `Daily retention.affiliate_click` | `ops/jobs/retention.ts` | `purgeClass` / `retention_purge_affiliate_click` | `affiliate_click`, `retention_policy` | Platform worker; policy OFF; financial attribution retained | `test/retention.test.ts` | T-52 | Implemented locally (expiry-condition review remains T-52) |
| JOB-28 | `Daily retention.signal_event` | `ops/jobs/retention.ts` | `purgeClass` / `retention_purge_signal_event` | `signal_event`, `retention_policy` | Platform worker; owner-side purge; period unset | `test/retention.test.ts` | T-74 | Implemented locally (OFF; monthly partitioning deferred) |
| JOB-29 | `Daily retention.system_log` | `ops/jobs/retention.ts` | `purgeClass` / `retention_purge_system_log` | `system_log`, `retention_policy` | Platform worker; period unset; external sink unchosen | `test/retention.test.ts` | T-74 | Implemented locally (OFF; partitioning deferred) |
| JOB-30 | `Daily retention.audit_log` | `ops/jobs/retention.ts` | `purgeClass` / `retention_purge_audit_log` | `audit_log`, `retention_policy` | Platform worker; no setter until T-59b and four-eyes | `test/retention.test.ts` | T-74 | Implemented locally (OFF; partitioning deferred) |
| JOB-31 | `Daily retention.access_event` | `ops/jobs/retention.ts` | `purgeClass` / `retention_purge_access_event` | `personal_data_access_event`, `retention_policy` | Platform worker; no setter until T-59b and four-eyes | `test/retention.test.ts` | T-74 | Implemented locally (OFF; partitioning deferred) |
| JOB-32 | `Daily retention.job` | `ops/jobs/retention.ts` | `purgeClass` for job and job_dead; bounded batches, skip referenced rows | `job`, `retention_policy` | Platform worker; no default period | `test/retention.test.ts` | T-74 | Implemented locally (OFF; partitioning deferred) |
| JOB-33 | `Hourly cod.reconciliation.poll` | `ledger/reconciliation.ts` | `runProviderReconciliationPoll` registration only: disabled returns skipped; enabled throws because provider semantics are not implemented | `job`; no provider/reconciliation rows touched by disabled stub | Platform worker; OPEN-F8/F9 and observed provider implementation required | `test/t37-ledger.test.ts` | T-37, T-48 | Implemented locally (disabled stub only; NOT provider reconciliation) |
| JOB-34 | `mail.deliver / minute mail.purge` | `ops/jobs/mail.ts` | `deliverMailJob`, `purgeExpiredMailBodies`, `recordMailDeliveryResult` | `mail_outbox`, `job` | Platform worker; configured local/fake transport and loopback guard; real provider absent | `test/t73-mailer.test.ts` | T-73 | Implemented locally (local; provider/sender gates remain) |
| JOB-35 | `pnpm --filter @bukalaris/db bootstrap:console` | `bootstrap-console.ts` | Audited console bootstrap through platform capability services | `platform_operator`, `operator_grant` | Explicit operator-bootstrap context; never web-exposed | `test/capabilities.test.ts` | T-60 | Implemented locally (command exists; owner-path proof remains T-60) |
| JOB-36 | `pnpm verify:ledger` | `scripts/verify-ledger.ts` | Read-only `verifyLedger` (`ledger/verify.ts`) | `ledger_entry`, `payout`, `refund`, `order_financials` | Platform DB read; no balance writes | `test/t37-ledger.test.ts` | T-37 | Implemented locally (read-only verifier, not settlement) |
| JOB-37 (added T-115) | minute `shipping.parcel_sweep`, hour `shipping.account_scan_sweep`, store job `shipping.account_scan` | `shipping/sync.ts`, `shipping/jobs.ts` | `sweepParcels` (every non-final parcel on a store's own account not read for 30 minutes, the stalest of each store first, 100 per run, enqueues `shipment.track`), `sweepAccountScans` (stores least recently scanned first, every 6 hours), `scanAccount` (up to 3 × 100 newest orders on the store's key: unknown ones recorded as foreign parcels, never imported; balance and 20 newest invoices mirrored with the read time) | `shipment`, `order`, `job`, `store_shipping_account`, `store_shipping_sync`, `shipping_foreign_parcel`, `shipment_status_event` | platform worker; the store's key opened by `openSellerKeyAsWorker`; production keys only with the Owner console switch (T-105) | `test/t115-mengantar-lock.test.ts` | T-115 | Implemented on the fake seller client |
| JOB-38 (added T-108) | minute `affiliate.commission.release` | `affiliate/jobs.ts` | `releasePayableCommissions`: pending obligations whose `payable_at` (delivery plus the hold the order froze, default 3 days) has passed become `payable`, 500 per run, oldest first, `FOR UPDATE SKIP LOCKED`, replay-safe; delivery and the void before delivery are stamped by the order status trigger `affiliate_commission_order_sync` (migration 0028), not by the job; `affiliate_commission_guard` refuses `payable` before `payable_at` for every role | `affiliate_commission`, `job` | platform worker (`bukalaris_platform`, SELECT/UPDATE on `affiliate_commission`); no money moves (ADR-0015 decision 4, D-38) | `test/t108-membership.test.ts` | T-108 | Implemented locally |

### How to keep this map current

1. A task that adds, moves or removes a route under `apps/web/src/app/**` or an
   entry point under `packages/db/src/` edits its row here in the same change
   (AGENTS.md: "Each page-changing task includes map maintenance"). Keep the
   Page ID; update the route and add a "(proposed …)" note when it differs.
2. Verify, do not infer: every file path must exist (`test -e`), every server
   operation must be an exported symbol (`grep -n "^export .* <name>" packages/db/src/*.ts`),
   every test must be a real `describe`/`test` title.
3. New unplanned pages take the next free number of their surface prefix
   (`AU-`, `SA-`, `SC-`, `SF-`); handlers take `HTTP-nn`, background commands
   `JOB-nn`. Never renumber.
4. `Pending` rows name their track; flip them to `Implemented` only with existing entry and test locators. Distinguish local/dirty-tree delivery from merge/deploy acceptance.
5. Re-run the docs validators after editing (`cd docs && python3 check-spec.py`;
   `check-traceability.py docs`) and note the checked revision in "Evidence".
   Run `pnpm map:check` (`scripts/check-system-map.mjs`): every page/handler needs exactly one implemented owner with an exact app-relative entry; valid status vocabulary (`Implemented`/`Planned`/`Pending`/`Retired`), no URL/suffix fallback, planned-row coverage, duplicate IDs, unknown task, missing service-module `.ts` file, missing or empty test file, or missing background file. Future register IDs/shape/status are checked but never cover code. `node --test scripts/check-system-map.test.mjs` mutation-tests the guard; both run through `map:check` in `pnpm verify`. This is structural evidence, not runtime/provider/exported-symbol proof.
6. `packages/db/src/ops/ops.ts` `MODULE_MAP` is the runtime subset of this map used
   by the Log System; a new page that should resolve in log detail adds a
   `ROUTE_PREFIXES` entry there and references this table, not a second route list.

Engineering navigation is: page ID or URL → code entry → service → schema/query
→ test/task. Incident navigation is: event/correlation → page/module ID → this
map → actual code at the event's release revision (`RELEASE_REVISION`). No full
source code or local filesystem paths are exposed in the public storefront.

## Planned surfaces (not implemented)

- Status: Proposed — owner direction recorded on 2026-10-27; this is not part
  of the implemented ARCH-5 route rows above.
- Owner: Bukalaris architecture owner
- Source: PR-7, PR-18, PR-27, PR-28, PR-29; [ADR-0008](adr/ADR-0008-platform-architecture-and-routing.md);
  ADR-0010; TD-7; DOM-1 through DOM-6.
- Statement: Keep one Next.js application, `apps/web`, with route groups per
  surface and host dispatch in `src/proxy.ts`. This is the current target,
  refining D-2's old split trigger and replacing the historical multi-app/Astro
  recommendation as the next build plan; independent apps wait for demonstrated
  deploy/runtime/security isolation needs. Existing route rows remain unchanged
  until implementation moves their real entry points and regenerates ARCH-5.
- Acceptance: T-51 records a one-to-one before/after route and background-entry
  inventory, unchanged URLs/layout/auth behavior and green implementation gates.
  New affiliate/subscription/buyer pages get actual locators only in their feature task.
- Constraints: D-2, D-3, D-9, ADR-0005, TD-5, TD-7, BILL-3, IAM-3, PRIV-2.

> **Direction change (D-28, 2026-11-14, ADR-0014):** in the table below, the Seller Storefront host is `<store-slug>.bukalaris.id` or a verified custom domain (a CNAME to `cname.bukalaris.id`), and that host also serves the store's cart, `/checkout`, confirmation and `/o/<token>`. The Checkout row (`checkout.bukalaris.com`) applies only to the hosted hand-off from independent storefronts. `bukalaris.id` and `www.bukalaris.id` redirect to `https://bukalaris.com` for `GET`/`HEAD` and hold no session surface. The other platform hosts are unchanged. Status (2026-11-23): T-102 and T-103 merged; the Seller Storefront and Checkout rows were rewritten to the built model on 2026-11-25.

> **Direction change (D-27, 2026-11-14, ADR-0013):** the Owner console row's "Partner Mengantar shipping" administration is not used for `seller_owned` stores; Seller Admin gains the store's own provider accounts, filters and, under D-31, bank accounts. Status (2026-11-23): T-104..T-107 and T-113 merged.

> **Direction change (D-29, 2026-11-14, ADR-0015):** the Affiliate portal row is delivered by T-110 (memberships, links per store, shared statement), not T-54 in its earlier scope; Seller Admin gains membership approval and payment records. The Affiliate Storefront row is deferred: T-55 is not scheduled and its host is not decided (D-31). Status (2026-11-23): T-108..T-110 remain Planned.

| Planned surface | Proposed host / internal route | Delivery boundary |
|---|---|---|
| Platform front door | `bukalaris.com` → `/`, `/r/<token>`, `/report` | Existing WEB-01 plus HTTP-27 (referral link and click capture, T-52) and SF-13 (public report page, dormant); also hosts the provider callbacks HTTP-17 and HTTP-26 and the public report intake HTTP-20. No session surface; apex path mode (`/admin`, `/seller`, `/s/<store>`) was retired by T-70 (delivered locally 2026-10-28; kept only on plain `localhost`, 08 DOM-5) |
| Owner console (formerly Super Admin / Bos) | `owner.bukalaris.com` → `/admin/…` | Existing surface; the interim `berkah` and `bos` labels are retired/reserved-unused; the UI brand becomes "Owner" (PR-30, ADR-0011, UX-22); subscription, Partner Mengantar shipping, affiliate and account administration extend it. Not the store-level role `owner` |
| Seller Admin | `app.bukalaris.com` → `/seller/…` | Existing surface; subscription screens and seller affiliate opt-in settings extend it |
| Seller Storefront | `<store-slug>.bukalaris.id` (ADR-0014, T-102) or a verified custom domain with a CNAME to `cname.bukalaris.id` → `/s/<store>/…`; the same host serves cart, `/checkout`, confirmation and `/o/<token>` (T-103) | Existing surface; custom-domain activation stays gated (T-15, Q-8) |
| Checkout | On the store host for Bukalaris storefronts (T-103); `checkout.bukalaris.com` `/checkout/…` only for the hosted hand-off from independent storefronts | One store per order; never wrapped in a seller or affiliate storefront layout |
| Affiliate portal | `affiliate.bukalaris.com` → `/affiliate/…` | New, separate affiliate account/login/role; T-54 |
| Buyer account portal | `buyer.bukalaris.com` → `/buyer/…` | New platform-level buyer identity surface; identity behavior belongs to ADR-0010 and PR-7 |
| Affiliate Storefront | `<handle>.affiliate.bukalaris.com` → `/a/<handle>/…` | New platform-owned discovery; seller checkout handoff with attribution; T-55 |
| Update Log (public changelog, optional Phase 1.5) | `logs.bukalaris.com` → `/updates/…` (proposed; host owned by ADR-0008) | Read-only, cookie-free, published entries only; not the internal Log System; T-69, UL-01, UL-02, HTTP-25 |

All new host dispatch, origin/session isolation and nested affiliate DNS/TLS are
**UNVERIFIED**, not implemented behavior. `/checkout` and `/api` are never
surface-prefixed; which host serves which path is the 08 DOM-5 matrix, activated
by T-70. Store slugs and affiliate handles occupy separate namespaces; reserved
platform labels and exact-host precedence are specified in Domain Routing and
ADR-0008.

Reserve `owner` (active Owner console label), `app`, `affiliate`, `buyer`, `checkout`, `logs` and `cname`, plus the retired `berkah` and `bos`, in addition
to the existing infrastructure reservations; none is claimable as a store slug
or affiliate handle. Buyer, seller-admin, Owner console and affiliate-portal
sessions use separate host-only cookie scopes and audiences with `__Host-` cookie
names (08 DOM-6), never a shared parent-domain session. A buyer session grants no admin capability. The proposed
`(buyer-portal)/buyer/` route group and `packages/db/src/buyer/` context own the
buyer surface and platform-level buyer identity tables; ADR-0010 and PR-7 own
identity behavior. T-51 documents these future boundaries without scaffolding
or implementing buyer behavior.

Build order follows the TASKS.md dependency graph (its header and each task's
`Dependencies:` line), not a sequence restated here. Chain A (T-51, then T-70 host
activation and per-surface auth, T-50, T-48/T-49; T-37 is planned separately)
precedes Chain B (T-52 → T-53 → T-54 → T-55); T-56 external connectors are
deferred. Affiliate account/catalog/attribution/wallet data belongs to the
platform; affiliate discovery uses the outbox-fed `affiliate_catalog` projection,
not a seller-RLS bypass. Product eligibility settings remain store-scoped.
See ADR-0008 for the two-chain diagram, target route/context trees, three-role
access boundary and move-only migration plan.

> **Direction change (D-28, 2026-11-14, ADR-0014 decisions 3, 5 and 6):** the reserved labels above (plus `cname`, `www`, `api`, `mail`, `status`, `docs`, `assets`, `cdn`) are unclaimable as store slugs on the store root `bukalaris.id`. Sessions stay host-only; no cookie is set on `.bukalaris.id` or `.bukalaris.com`. `/checkout` is served on the store host for that store's own cart, in addition to the checkout host for hand-offs. Status (2026-11-23): T-102 and T-103 merged.

> **Direction change (D-27 and D-29, 2026-11-14, ADR-0013, ADR-0015):** the build order above is replaced in TASKS.md by T-101 to T-113. T-48, T-49 and T-37 describe platform-managed money that `seller_owned` stores do not use; T-53 is superseded, T-54 is re-scoped to T-110 and T-55 is deferred. Affiliate identity, links, clicks and attribution stay platform data; memberships, commission obligations and payment records are store-scoped, and no affiliate wallet exists. Status (2026-11-23): T-104..T-107 merged (plus T-111, T-113, T-115, T-116); T-108..T-110 remain Planned.

### Proposed page register — stable ARCH-5 IDs

All rows here are **Planned**, not executable route or file evidence. Paths and
entry locators are proposed under `apps/web/src/app/`; service folders refer to
the ADR-0008 target under `packages/db/src/`. No function, test file or table
implementation is asserted by a target locator. Before a row becomes Implemented,
replace intended locators with real files/exports/tests and a checked revision.
Review findings and implementation tasks cite these IDs rather than create a
second screen inventory.

> **Direction change (D-27 to D-30, 2026-11-14, ADR-0013 to ADR-0016):** no row of this register was edited. Under ADR-0015 the planned rows SA-13 (affiliate payouts), AF-04 (wallet) and AF-05 (payouts) have no target, SA-11, SA-12, SC-30 and AF-01 to AF-03, AF-06, AF-09 and AF-11 are re-scoped to store memberships, the shared statement and payment records, and AF-07 and AF-08 (affiliate storefront) are deferred. Under ADR-0013 the planned money rows SA-27 and HTTP-31 have no target for `seller_owned` stores. New screens (seller provider accounts, bank accounts, affiliate membership and payment records, Owner console arrears queue, digital takedown) receive their ids and rows in T-104, T-110, T-112 and T-113. Status (2026-11-23): T-104..T-107, T-111, T-113, T-115, T-116 merged (their ARCH-5 rows live above); T-108..T-110 and T-112 remain Planned.

The former Planned `BA-01..BA-03` and `AF-01` summary rows are relocated here,
not allocated again. Buyer route intent changes from `/account/{orders,addresses,profile}`
to `/buyer/{orders,addresses,profile}` under ADR-0010/PR-7; implemented AU-02/AU-05
keep their existing `/account/*` routes. Existing finance/promotion IDs from
UX-14 through UX-16 are registered without implying implementation.

| Page ID | Proposed internal route | Target entry / service context | Data contract | Permission boundary | Required proof (not existing tests) | Task / contract | Status |
|---|---|---|---|---|---|---|---|
| SA-11 | `/admin/affiliates`, `/admin/affiliates/[id]` | `(operator)/admin/affiliates/…`; `affiliate/` | DATA-11, ADR-0009 | Operator affiliate-review capability | Reasoned approval/suspension, denied direct calls, no buyer PII | T-54, UX-20 | Planned |
| SA-12 | `/admin/affiliates/settings` | `(operator)/admin/affiliates/settings/page.tsx`; `affiliate/` | DATA-11, BILL-8 | Operator policy capability; tax-policy version confirmation only under the `tax.*` family when withholding is enabled (policy-controlled, ADR-0012) | Rate bounds and versioned policy audit; OPEN fields never invented | T-54, UX-20 | Planned |
| SA-13 | `/admin/affiliates/payouts`, `/admin/affiliates/payouts/[id]` | `(operator)/admin/affiliates/payouts/…`; `affiliate/` | DATA-11, BILL-8, DATA-15 | Operator payout capability (`affiliate.payout.process`; tax capabilities per `tax.*`, IAM-15); data-layer masking | Immutable gross/tax/net/destination snapshots (tax 0 while withholding is OFF), tax-policy-controlled blocked reasons only when the T-65 flags are ON, paid-return flag review | T-53, T-54, UX-20 | Planned |
| SA-15 | `/admin/verification` | `(operator)/admin/verification/page.tsx`; `platform/` | DATA-14 `account_verification` | `tenants.verify`; Compliance center active | Queue, overdue marker, reasoned decision, absent before activation | T-64, UX-22 | Planned (P2, dormant) |
| SA-19 | `/admin/domains` | `(operator)/admin/domains/page.tsx`; domain services | DOM-2, DATA-14 | `tenants.manage`; Compliance center active (ADR-0011 section 3) | Later, with the T-15 domain data; ownership and TLS states honest | T-64 (screen), T-15 (data and provider); T-62 reserves only the menu slot | Planned (P2, dormant) |
| SA-21 | `/admin/affiliates/disputes`, `/admin/affiliates/disputes/[id]` | `(operator)/admin/affiliates/disputes/…`; `affiliate/` | DATA-11, DATA-14 | `affiliate.disputes.manage` | Reasoned decision, no buyer PII, earned money untouched on suspension | T-64, UX-22 | Planned (P2) |
| SA-22 | `/admin/affiliates/offers` | `(operator)/admin/affiliates/offers/page.tsx`; `affiliate/` read | DATA-11 | `affiliate.accounts.read` | Read-only; no seller-table bypass; projection only | T-64, UX-22 | Planned (P2) |
| SA-25 | `/admin/accounts/merge-requests`, `…/[id]` | `(operator)/admin/accounts/merge-requests/…`; `buyer/` restricted recovery service | DATA-12, DATA-14 | `accounts.identifiers.review`; execution four-eyes | Proof of both identifiers; no automatic merge; second approver required | T-72, T-58, UX-22; ADR-0010 | Planned (P1) |
| SA-27 | `/admin/money/reconciliation` | `(operator)/admin/money/reconciliation/page.tsx`; `payments/`, `shipping/` | BILL-2, BILL-4, DATA-7 | `finance.read` | Breaks never auto-closed; late payment and COD gap listed | T-37, T-49, UX-22 | Planned (P1) |
| SA-54 | — | — | — | — | — | T-37, T-48, UX-22 | Retired — folded into SA-07 (`/admin/shipping`, Partner Mengantar provisioning, shipping discounts, margin, and cashback rules) when the owner deleted `own_key` and the System A / System B split in favour of one unified Bukalaris-managed system (ADR-0007, D-15) |
| SA-29 | `/admin/moderation`, `/admin/moderation/[id]` | `(operator)/admin/moderation/…`; `platform/` | DATA-14 `takedown_item` | `moderation.manage` | Reasoned action via owning service, seller response path, overdue by injected clock | T-64, UX-22 | Planned (P2, dormant) |
| SA-30 | `/admin/complaints`, `/admin/complaints/[id]` | `(operator)/admin/complaints/…`; `platform/` | DATA-14 `complaint` | `complaints.manage` | Due date from policy, decision required to close | T-64, UX-22 | Planned (P2, dormant) |
| SA-31 | `/admin/compliance/privacy`, `…/[id]` | `(operator)/admin/compliance/privacy/…`; `platform/` | DATA-14 `privacy_request`, PRIV-4, PRIV-8 | `privacy.requests.manage`; export `privacy.export.approve` | Verified subject, second approver for export, single-use no-store output | T-64, UX-22; PRIV-9 | Planned (P2, dormant) |
| SA-32 | `/admin/compliance/incidents`, `…/[id]` | `(operator)/admin/compliance/incidents/…`; `platform/` | DATA-14 `incident` | `incidents.manage` | Countdown from recorded awareness time and configured period (UNVERIFIED), overdue visible, drafts only | T-64, UX-22 | Planned (P2, dormant) |
| SA-33 | `/admin/compliance/registrations` | `(operator)/admin/compliance/registrations/page.tsx`; `platform/` | DATA-14 `platform_registration` | `compliance.read` | Owner-supplied values only; unknown shown as not supplied | T-64, UX-22 | Planned (P2, dormant) |
| SA-40 | `/admin/tax` | `(operator)/admin/tax/page.tsx`; `tax/` | DATA-15, ADR-0012 | `tax.read`; group hidden without a `tax.*` capability | TX-01 overview and settings; startup subset per UX-23; dormant children not routable | T-62, T-66, UX-23 | Planned (startup subset) |
| SA-41 | `/admin/tax/statements` | `(operator)/admin/tax/statements/page.tsx`; `tax/` | DATA-15 | `tax.read` | TX-02 earnings statements; scope per UX-23 | T-71, T-66, UX-23 | Planned (startup subset) |
| SA-42 | `/admin/tax/identities` | `(operator)/admin/tax/identities/page.tsx`; `tax/` | DATA-15, PRIV-10 | `tax.read`; review `tax.identity.review`; full value only by PRIV-9 break-glass | TX-03 voluntary identity list; review dormant | T-65, T-66, UX-23 | Planned (list startup; review P2) |
| SA-43 | `/admin/tax/policy` | `(operator)/admin/tax/policy/page.tsx`; `tax/` | DATA-15 | `tax.manage`; activation `tax.approve` four-eyes | TX-04 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-44 | `/admin/tax/withholding` | `(operator)/admin/tax/withholding/page.tsx`; `tax/` | DATA-15 | `tax.read` | TX-05 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-45 | `/admin/tax/liabilities` | `(operator)/admin/tax/liabilities/page.tsx`; `tax/` | DATA-15 | `tax.read` | TX-06 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-46 | `/admin/tax/remittance` | `(operator)/admin/tax/remittance/page.tsx`; `tax/` | DATA-15 | `tax.remit`; approval `tax.approve` | TX-07 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-47 | `/admin/tax/documents` | `(operator)/admin/tax/documents/page.tsx`; `tax/` | DATA-15 | `tax.documents.issue` | TX-08 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-48 | `/admin/tax/filings` | `(operator)/admin/tax/filings/page.tsx`; `tax/` | DATA-15 | `tax.read` | TX-09 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-49 | `/admin/tax/periods` | `(operator)/admin/tax/periods/page.tsx`; `tax/` | DATA-15 | `tax.period.close`; reopen `tax.approve` | TX-10 dormant | T-67, UX-23 | Planned (P2, dormant) |
| SA-51 | `/admin/updates` | `(operator)/admin/updates/page.tsx`; `platform/updates` | DATA-14 `update_log_entry` | `updates.write` / `updates.publish` | List by state; draft and scheduled visible to staff only | T-69, UX-22 | Planned (P1.5, optional) |
| SA-52 | `/admin/updates/new`, `/admin/updates/[id]` | `(operator)/admin/updates/…`; `platform/updates` | DATA-14 `update_log_entry`, `update_log_revision`, `update_log_public` | `updates.write` drafts; `updates.publish` schedule, publish, publish update, unpublish; optional four-eyes | Revision per edit; live revision unchanged until publish update; sanitised preview; self-approval refused when four-eyes is on | T-69, UX-22 | Planned (P1.5, optional) |
| HTTP-31 | `GET /admin/money/cod-reconciliation/[batchId]/export` | `(operator)/admin/money/cod-reconciliation/[batchId]/export/route.ts`; `payments/` | One COD reconciliation batch (SA-53), read-only; masked identifiers only (order reference, store, amounts, no buyer data) | Capability `finance.read`; bounded to one batch; no-store; export audited | Refused without `finance.read`; one batch only; CSV cells starting with `=`, `+`, `-` or `@` neutralised; no buyer data in the file; the export is audited (proof to be written by T-37) | T-37; SA-53 | Planned (P1) |
| UL-01 | `logs.bukalaris.com` `/` → proposed internal `(update-log)/updates/page.tsx` | `platform/updates` public read of `update_log_public` | DATA-14 `update_log_public` | Public, read-only, no cookies, no personal data | Only published entries, filters by audience and category without JavaScript, 320px and keyboard, same not-found for unpublished | T-69, UX-22; ADR-0008 (host) | Planned (P1.5, optional) |
| UL-02 | `logs.bukalaris.com` `/[slug]` → proposed `(update-log)/updates/[slug]/page.tsx` | `platform/updates` public read | DATA-14 `update_log_public` | Public, read-only, no cookies | Draft, scheduled and unpublished slugs give one identical not-found; HTML sanitised | T-69, UX-22; ADR-0008 (host) | Planned (P1.5, optional) |
| SC-31 | `/seller/billing/export` | `(seller)/seller/billing/export/page.tsx`; `billing/` | DATA-10, BILL-7 | Active store membership with the billing view capability; own store only | Date-range form; CSV equals the stored invoice snapshots; another store's invoices never appear; download is HTTP-29 | T-71 (export service), T-66 (screen); UX-18, UX-23 (TX-P3) | Planned (startup subset) |
| SF-13 | `/report` on the platform origin (reachable from storefront and affiliate-storefront footers) | `(public)/report/page.tsx`; HTTP-20 | DATA-14 `takedown_item`, `complaint` | Public; no authentication; not routable before the Compliance center is activated | Uniform acknowledgement, rate limit, body cap, no personal-data echo, 320px and keyboard rendering | T-64, UX-22 | Planned (P2, dormant) |
| AF-01 | `/affiliate` | `(affiliate-portal)/affiliate/page.tsx`; `affiliate/` | DATA-11, ADR-0009 | Authenticated affiliate's own approval state and aggregate outcomes | Pending/rejected/suspended states, independent audience, no buyer PII | T-54; UX-19 | Planned |
| AF-02 | `/affiliate/catalog`, `/affiliate/catalog/[id]` | `(affiliate-portal)/affiliate/catalog/…`; authorized projection reads | `affiliate_catalog`, DATA-11 | Approved affiliate; platform projection only | Multi-store offers, stale/withdrawn/blocked offer handling, source limited to Bukalaris | T-52, T-54, UX-19 | Planned |
| AF-03 | `/affiliate/links` | `(affiliate-portal)/affiliate/links/page.tsx`; `affiliate/` | DATA-11 attribution/link contract | Approved affiliate; own links only | Server-issued link/code, foreign-link denial, aggregate outcomes without buyer PII | T-52, T-54, UX-19 | Planned |
| AF-04 | `/affiliate/wallet` | `(affiliate-portal)/affiliate/wallet/page.tsx`; `affiliate/` | DATA-11, BILL-8 | Authenticated affiliate; own append-only statement | Pending versus released money, eligibility derivation, no fabricated available balance | T-53, T-54, UX-19 | Planned |
| AF-05 | `/affiliate/payouts`, `/affiliate/payouts/[id]` | `(affiliate-portal)/affiliate/payouts/…`; `affiliate/` | DATA-11, BILL-8, DATA-15 | Authenticated affiliate; own payout snapshots | Tax treatment policy-controlled (default: tax 0, no identity required; identity and policy blocked reasons only when the T-65 flags are ON), concurrent request safety, uncertain transfer not blind resend | T-53, T-54, T-65, UX-19 | Planned |
| AF-06 | `/affiliate/profile` | `(affiliate-portal)/affiliate/profile/page.tsx`; `affiliate/` | DATA-11, BILL-8, DATA-15 | Authenticated affiliate; own bank/tax data; masking in data layer | Cross-account denial, masked DTOs, voluntary tax identity (TX-P2); identity is required before payout only when the policy flag `tax_identity_required_for_payout` is ON (default OFF) | T-53, T-54, T-65, UX-19 | Planned |
| AF-07 | `/affiliate/storefront`, `/affiliate/storefront/preview` | `(affiliate-portal)/affiliate/storefront/…`; `affiliate/` | DATA-11 storefront/revision contract | Authenticated affiliate; own draft and private preview | Add/remove/reorder, explicit publish, failed publish retains live revision | T-55, UX-20 | Planned |
| AF-08 | `/a/[handle]` · proposed affiliate-host `/` | `(affiliate-storefront)/a/[handle]/page.tsx`; public affiliate projection reads | DATA-11; PR-29 | Public approved/published profile and offers only | Two sellers yield separate single-store checkouts; attribution retained; no portal cookies or buyer PII | T-55, UX-20 | Planned |
| AF-09 | `/affiliate/login` | `(affiliate-portal)/affiliate/login/page.tsx`; authorized affiliate identity boundary | ADR-0009, IAM-13 | Separate affiliate account/login/audience, not seller membership | Seller/buyer/operator session cannot silently become affiliate session | T-54, UX-19 | Planned |
| AF-10 | `/affiliate/statements`, `/affiliate/statements/[id]` | `(affiliate-portal)/affiliate/statements/…`; `tax/` | DATA-15, ADR-0012 | Authenticated affiliate; own statements only | Figures equal the ledger query, months sum to the year, another affiliate's id is not-found, no buyer data or order id, revision labelled; download is HTTP-28 | T-71 (service), T-66 (screen); UX-23 (TX-P1) | Planned (startup subset) |
| AF-11 | `/affiliate/apply` | `(affiliate-portal)/affiliate/apply/page.tsx`; `affiliate/` application service | DATA-11, ADR-0009 | Public form on the affiliate host; creates a pending application and an affiliate-audience account; seller, buyer and Owner sessions are never reused | Uniform acknowledgement without account enumeration, body cap, limit RL-AFF-SIGNUP (16-OBSERVABILITY-RATE-LIMITING), submission grants nothing, canonical phone normalised once | T-54; UX-19 | Planned |
| BA-01 | `/buyer/orders`, `/buyer/orders/[id]` | `(buyer-portal)/buyer/orders/…`; `buyer/` authorized read boundary | ADR-0010, PR-7 | Buyer authorization as defined by ADR-0010; not admin membership | Foreign-buyer denial and order-read proof defined by ADR-0010; preserve store isolation | T-58 (T-57 data), UX-21 | Planned |
| BA-02 | `/buyer/addresses` | `(buyer-portal)/buyer/addresses/page.tsx`; `buyer/` | ADR-0010, PR-7 | Buyer-owned access under ADR-0010 | Other buyer denied; session and data-layer privacy proof | T-58 (T-57 data), UX-21 | Planned |
| BA-03 | `/buyer/profile` | `(buyer-portal)/buyer/profile/page.tsx`; `buyer/` | ADR-0010, PR-7 | Buyer-owned access under ADR-0010 | Unauthorized edit denied; no buyer session grants admin capability | T-58 (T-57 data), UX-21 | Planned |
| BA-04 | `/buyer/login` | `(buyer-portal)/buyer/login/page.tsx`; `buyer/` identity boundary | ADR-0010, PR-7 | Separate buyer login/session/audience | Authentication and ownership-proof cases specified only by ADR-0010 | T-58 (T-57 data), UX-21 | Planned |
| BA-05 | `/buyer` | `(buyer-portal)/buyer/page.tsx`; `buyer/` | ADR-0010, PR-7 | Authenticated buyer; no admin/affiliate session sharing | Host-only audience, direct role-denial and authorized navigation | T-58 (T-57 data), UX-21 | Planned |
| BA-06 | `/buyer/privacy` | `(buyer-portal)/buyer/privacy/page.tsx`; `buyer/` | ADR-0010, PR-7 | Verified own-account access; fresh authorization for export/delete-request actions | No cross-buyer/store disclosure, no-store export, deletion policy remains OPEN under ADR-0010; T-43 store redaction stays separate | T-58 (T-57 data), UX-21 | Planned |

Existing IDs with **planned feature extensions**, not new implemented coverage:
SA-07/SC-22 gain Partner Mengantar account provisioning and status in T-48 (UX-17);
SF-07/SF-08 gain subscription-independent checkout guards, affiliate attribution
and buyer integration only in the owning feature tasks. JOB-07 (`shipment.book`)
is reworked by T-37 and T-48: the provider call moves outside any open
transaction or lock and the single-key advisory lock gives way to the two-key lock
order of ADR-0006 decision 4. After T-70, which host serves each existing route
(for example `/o/[token]` on the checkout host and `/feeds/…` on the Seller Admin
host) is the 08 DOM-5 matrix; the rows' internal routes do not change. Their
implemented rows above continue to describe the current baseline, not these
proposed deltas. T-51 relocates existing entries without changing any page ID.
Note 2026-11-16 (T-122): T-51 and T-70 (commit `14772b1`) and T-37, T-48 and
T-52 (commit `302cfa4`) were delivered locally on 2026-10-28 and are on `main`;
this paragraph is the original plan, and each task's Status line in
`docs/TASKS.md` says what was built.

SA-14 through SA-39, SA-50 through SA-52 and the money rows SA-53 and SA-54 are specified by UX-22 and IAM-15; SA-40 through SA-49 by
UX-23 (the row detail there prevails; `TX-nn` ids map to these rows). Route
changes to implemented rows (SA-02 `/admin` → `/admin/stores`) take effect and
update the implemented rows only when T-62 lands. P2 rows are absent from the
menu and return not-found until the Compliance center or tax workflows are
activated (ADR-0011 §3). P1.5 rows (SA-51, SA-52, UL-01, UL-02) are optional
and ship only with T-69. The `logs` host label is reserved for the public Update
Log, which is not the internal Log System (SA-05); the host dispatch is owned by
ADR-0008 and Domain Routing.

> **Direction change (D-27, 2026-11-14, ADR-0013):** the planned extensions named above no longer apply to `seller_owned` stores: SA-07 and SC-22 do not gain Partner provisioning (SC-22 keeps the pickup area and address; the store's own accounts get new screens in T-104), and JOB-07 is not reworked for a platform ledger. Booking becomes a seller action on the store's own key, one at a time per store, with an unknown outcome blocking rebooking (T-105). Status (2026-11-23): T-104..T-107 merged.

> **Direction change (D-28, 2026-11-14, ADR-0014 decisions 5 and 7):** `/o/[token]` and `/checkout` are served on the store host for that store, and feed links are built on the store's primary host, which replaces the example above (`/o/[token]` on the checkout host, `/feeds/…` on the Seller Admin host). The amended host matrix is 08 DOM-5. Status (2026-11-23): T-102 and T-103 merged.

### Proposed handler and job register

These remaining entries are future contracts, not existing route coverage. Implemented registrations and partial/stub boundaries have moved into ARCH-5 with actual files and evidence locators. Keep each stable ID in exactly one register. Future rows never cover code in `map:check`.

> **Direction change (D-27 and D-29, 2026-11-14, ADR-0013, ADR-0015):** no row below was edited. JOB-26 (`affiliate.commission.release` into an affiliate ledger) is replaced by a scheduled job that moves a commission obligation to `payable` after delivery plus `affiliate_hold_days` (T-108); its row is written with that task. HTTP-26 (Mengantar webhook) is specified for platform accounts; ADR-0013 does not say how a `seller_owned` account delivers webhooks, which is an open question (answered by T-115: one webhook address per store, see the ARCH-5 row HTTP-26). Status (2026-11-23): T-104..T-107 and T-115 merged; T-108..T-110 remain Planned.

| ID | Proposed entry | Target owner / data | Authorization and required proof | Task / source | Status |
|---|---|---|---|---|---|
| HTTP-18 | `GET /admin/compliance/privacy/[id]/export` | `(operator)/admin/compliance/privacy/[id]/export/route.ts`; `platform/` | Capability `privacy.export.approve` with an executed four-eyes approval; single-use, no-store, short-lived, audited without contact values; not routable before activation | T-64; PRIV-9, SA-31 | Planned (P2) |
| HTTP-19 | `GET /admin/audit/export` | `(operator)/admin/audit/export/route.ts`; `ops/` | Capability `audit.export` with an executed four-eyes approval; masked fields; bounded range; export itself audited | T-64; SA-37, IAM-15 | Planned (P2) |
| HTTP-20 | `POST /api/public/reports` | `api/public/reports/route.ts`; `platform/`; public page SF-13 proposed `/report` on the platform origin | Unauthenticated, rate-limited, body-capped; returns a uniform acknowledgement with no echo of personal data or case existence; not routable before activation | T-64; SA-29, SA-30 | Planned (P2) |
| HTTP-21 | `GET /admin/tax/filings/[id]/export` | `(operator)/admin/tax/filings/[id]/export/route.ts`; `tax/` | Dormant filing export; capability and approval per UX-23; no-store, audited | T-67; UX-23, SA-48 | Planned (P2, dormant) |
| HTTP-22 | `GET /admin/tax/statements/[id]/export` | `(operator)/admin/tax/statements/[id]/export/route.ts`; `tax/` | Earnings-statement download for staff under `tax.read`; masked identity fields; no-store, audited. Affiliate and seller downloads are HTTP-28 and HTTP-29 | T-71, T-66; UX-23, SA-41 | Planned (startup subset) |
| JOB-11 | Compliance clock sweeper in the platform worker | `platform/` handler; DATA-14 `takedown_item`, `complaint`, `privacy_request`, `incident` | Platform worker only; enqueued per period by JOB-21; marks overdue and raises console alerts from the injected clock and configured periods; never closes, sends or deletes; absent before activation | T-64; SA-29 to SA-32 | Planned (P2) |
| JOB-14 | `tax.statement.generate` monthly earnings statements | `tax/` handler | Platform worker only; enqueued per period by JOB-21; idempotent per period and subject; behavior owned by UX-23 and ADR-0012 | T-71; DATA-15 | Planned (startup subset) |
| JOB-15 to JOB-18 | `tax.period.open`, `tax.reconcile`, `tax.document.issue`, `tax.deadline.alert` | `tax/` handlers | Dormant until tax workflows are activated; enqueued per period by JOB-21 only when active; owned by UX-23 and ADR-0012 | T-67; DATA-15 | Planned (P2, dormant) |
| HTTP-24 | `GET /admin/issues/[id]/attachments/[attachmentId]` | `(operator)/admin/issues/[id]/attachments/[attachmentId]/route.ts`; `ops/` | Capability `ops.issues.attachments`, a separate Phase 2 grant, dormant: issue-report attachments (screenshots) are not accepted in Phase 1 (owner decision D-18, accepted), so this route returns not-found until the owner enables attachments; then authenticated only; `nosniff`, download disposition, images re-encoded to strip metadata; read audited | T-68; SA-50, UX-22 | Planned (P2, dormant) |
| HTTP-25 | `GET logs.bukalaris.com/feed.json` → proposed `(update-log)/updates/feed.json/route.ts` (JSON Feed 1.1) | `platform/updates` public read of `update_log_public` | Public, no cookies; published entries only (never a draft, scheduled or unpublished entry); optional `audience` and `category` filters; no author, e-mail, revision, release-revision or issue fields; validators; freshness after publish and unpublish by time-based staleness or HTTP-30 | T-69; UL-01, UX-22 | Planned (P1.5, optional) |
| JOB-19 | Update Log scheduler in the platform worker | `platform/updates` handler; DATA-14 `update_log_entry`, `update_log_public` | Platform worker only; the JOB-21 enqueuer runs it each minute (key = the due minute) and it publishes `scheduled` entries whose time is due exactly once, audited as the system actor, refreshes the projection and requests revalidation (HTTP-30 or time-based staleness); never publishes an entry that is not `scheduled` | T-69; UL-01, SA-52 | Planned (P1.5, optional) |
| HTTP-28 | `GET /affiliate/statements/[id]/export?format=pdf\|csv` | `(affiliate-portal)/affiliate/statements/[id]/export/route.ts`; `tax/` | Authenticated affiliate's own statement only (another affiliate's id is not-found); rendered from the stored statement payload; no buyer data, order id or full tax identifier; no-store, attachment disposition, download audited | T-71 (service), T-66 (screen); UX-23 (TX-P1), AF-10 | Planned (startup subset) |
| HTTP-29 | `GET /seller/billing/invoices/export?from=&to=` | `(seller)/seller/billing/invoices/export/route.ts`; `billing/` | Active store member with the billing view capability; own store's invoices only, from stored snapshots, bounded date range; CSV cells starting with `=`, `+`, `-` or `@` neutralised; no other store data; no-store, attachment, audited | T-71 (export service), T-66 (screen); T-50 data; UX-23 (TX-P3), SC-31, UX-18 | Planned (startup subset) |
| HTTP-30 | `POST /api/internal/updates/revalidate` | `api/internal/updates/revalidate/route.ts`; `platform/updates` | Optional alternative to time-based staleness. Served only on the internal service host and 404 on every public host (DOM-5); authenticated by a purpose-separated secret compared in constant time; carries no content, only a path allowlist limited to Update Log paths; idempotent; called after commit by the publish and unpublish actions and by the JOB-19 worker run (the worker cannot revalidate by itself) | T-69; ADR-0008 section 6 | Planned (P1.5, optional) |
| JOB-26 | `affiliate.commission.release` in JOB-01 | `affiliate/` handler; `affiliate_attribution`, `affiliate_ledger_entry` | Platform worker only; for any opted-in order (prepaid or COD) that is delivered AND whose seller sale is released (by JOB-24; reconciled where applicable), then once `eligible_at` (that instant plus the snapshotted `affiliate_hold_days`, default 3 days) has passed, inserts one available `commission_credit` and moves the attribution to credited atomically; duplicate jobs or deliveries cannot move it twice; never releases at shipped, in transit or before the hold; takes the order row then affiliate lock; enqueued per period by JOB-21 | T-53; ADR-0009, BILL-8 | Retired: superseded by JOB-38 (T-108, ADR-0015: the commission is the seller's obligation; no wallet, ledger entry or credit) |

## ARCH-6 — Headless modular application and future seams

> **Direction change (D-27, 2026-11-14, ADR-0013):** in the module table below, "Providers" also owns the per-store provider accounts (`store_shipping_account` kind `seller_owned`, `store_payment_account`) with sealed keys under the `shipping_credentials` and `payment_credentials` keyrings; adapters take the store's key per call. No seller ledger, payout or reconciliation module is on the path of a `seller_owned` order; `order_financials` is still written once per order. Status (2026-11-23): T-104..T-107 merged.

> **Direction change (D-30, 2026-11-14, ADR-0016):** "Catalog" gains the product kind and access items, and "Checkout and orders" gains digital grants (one per digital order line, created in the settling transaction, read through one function). The platform stores no file. Status (2026-11-23): T-111 merged; T-112 remains Planned.

> **Direction change (D-29, 2026-11-14, ADR-0015):** the sentence below against commission engines and wallets holds for wallets: the affiliate module records attributions, seller-owed commission obligations and seller-recorded payments, and moves no money. Status (2026-11-23): T-108..T-110 remain Planned.

- Status: Proposed
- Owner: Bukalaris architecture owner
- Source: PR-14.
- Statement: Start with a modular application and canonical database. HTTP
  handlers, first-party server rendering, and future MCP adapters invoke shared
  application services; domain services do not import frontend components.
  Server-rendered first-party pages may call those services directly rather than
  make a network round trip through their own HTTP API.
- Acceptance: Every module has a data owner and authorized entry boundary;
  API and first-party UI conform to the same business rules. Independent clients
  can use the documented HTTP contract with scoped credentials. Future modules
  integrate through references/projections rather than duplicate transactions.
- Constraints: PR-14, API-7, DATA-1, TEN-1, IAM-1, ARCH-5.
- Evidence: Module boundaries exist on `main` as `packages/db/src/*.ts` service
  files behind scope objects (`platform/scoped.ts`) with RLS (ADR-0005); HTTP adapter
  `apps/web/src/app/api/storefront/v1/**`; first-party pages call the services
  directly (ARCH-5). Future seams (MCP, feeds, marketplace) remain proposals.
- Change history: 2026-09-18 — headless boundaries and deployment shape.
  2026-10-07 — evidence updated to the implemented module layout.

| Module | Authoritative data | Initial interfaces | Later seam |
|---|---|---|---|
| Identity and tenancy | Operator identity, membership, store status | Login/context, seller/admin authorization | Scoped connector/MCP identity |
| Catalog | Product, variant, inventory, collections, media ownership | Seller management, published storefront reads | Feed projection and marketplace eligibility |
| Content | CMS pages, menus, theme configuration | Seller publication, store rendering | Independent LP revisions and builder |
| Domains | Verified store-host binding and primary reference | Seller domain setup, trusted host resolution | More hosts subject to policy |
| Checkout and orders | Cart, quote, order snapshot, stock reservations | Guest cart/checkout and seller order operations | Buyer account linkage after verified ownership |
| Providers | Payment attempts, shipment attempts, references | Server-only adapters and reconciliation jobs | Provider replacement behind accepted contracts |
| Operations | Audit evidence, diagnostic query projection | Owner console tenant actions and Log System | Correlated incident analysis |

Proposal for repository organization (not existing code): framework route/layout
entry points plus domain folders for the modules above, provider adapters, and
shared validated contracts. Keep one deployable application initially; extract
workers or services only for measured runtime/security/scale needs. No monorepo
packages per module, event bus, or universal provider factory is required.

Runtime jobs may share the codebase but run in a dedicated process/platform job
entry. Use a durable pending-work/outbox record for external side effects when
needed; business writes and intent creation are atomic, remote I/O is outside
transactions, and retries reconcile stable references.

Future readiness is bounded: retain immutable IDs, store ownership, revisioned
content, order snapshots, and documented service interfaces now. Do not create
unused marketplace settlement tables, commission engines, plugin runtimes,
wallets, or cross-seller carts during the initial milestone.

Stack status (2026-10-07): repository established with pinned versions
(DECISIONS D-1: Next.js 16.3.8, React 19.2.8, Drizzle 0.45.3, PostgreSQL 17,
Better Auth 1.7.7); RLS implemented (ADR-0005); jobs via a PostgreSQL outbox
(T-32). No deployment exists (DEPLOY-COOLIFY is a draft). React remains the
editor candidate because Puck requires React (T-42 landing pages v1 does not use it).

## ARCH-7 — External headless channel and hosted checkout

> **Direction change (D-28, 2026-11-14, ADR-0014 decision 5):** this section now covers external (independent) storefronts only. The acceptance "all storefront types hand off the same canonical server cart to hosted checkout" is superseded for native themes, the LP and verified custom domains, which run checkout on the store host with the host-only cart cookie. The hosted checkout origin for hand-offs is `checkout.bukalaris.com` on the platform root; the checkout layout stays platform-owned on both paths. In the diagram below, the "Native Theme or LP" path does not pass through "Checkout Handoff". Status (2026-11-23): T-102 and T-103 merged.

- Status: Proposed
- Owner: Bukalaris architecture owner
- Source: PR-16; supersedes any earlier implication that checkout belongs to a storefront theme.
- Statement: A developer-operated storefront backend calls Bukalaris's central
  Storefront API using a private store/channel token. Its frontend may be hosted
  on Cloudflare or another supported runtime. Bukalaris hosts checkout in a
  separate root layout and session context at a platform-controlled origin.
- Acceptance: All storefront types hand off the same canonical server cart to
  hosted checkout. No storefront-controlled script, theme stylesheet, seller
  API token, or arbitrary redirect origin enters that checkout context.
- Constraints: API-8, IAM-11, DOM-4, SEC-13, UX-12.
- Evidence: Implemented subset on `main` (2026-10-07, updated 2026-10-28): channel tokens (hash
  only, resolved on the app pool via `resolve_channel_store` under `FORCE ROW LEVEL SECURITY`, T-59),
  Storefront API v1 (`apps/web/src/app/api/storefront/v1/**`), one-use 10-minute handoff (`resolve_handoff_store`, T-59)
  into the platform-owned `/checkout` layout at the dedicated checkout origin (`surfaceOriginsFromEnv(process.env).checkoutOrigin`
  and exact-host dispatch in `packages/db/src/platform/host.ts`, T-70), allowlisted return origin;
  `test/channels.test.ts`, `test/rls-contract.test.ts`, `test/host.test.ts`, `e2e/channels.spec.ts`, `e2e/host-mode.spec.ts`.
  Open: revocation of an already-exchanged checkout session (IAM-11), Storefront API rate limits, and `Idempotency-Key` replay on cart/handoff mutations.
- Change history: 2026-09-18 — incorporated independent checkout requirement.
  2026-10-07 — evidence from the channels track. 2026-10-28 — updated for T-59 app-pool resolvers and T-70 checkout origin dispatch.

```mermaid
flowchart LR
  Buyer[Buyer] --> External[External Storefront]
  External --> Edge[Storefront Backend]
  Edge -->|Scoped token| API[Bukalaris Storefront API]
  Native[Native Theme or LP] --> API
  API --> Cart[Canonical Cart]
  Cart --> Handoff[Checkout Handoff]
  Handoff --> Checkout[Bukalaris Hosted Checkout]
  Checkout --> Core[Order and Payment Core]
```

Headless storefront and checkout origins are separate configuration values.
An external storefront domain points to its own host, not automatically to the
Bukalaris native theme renderer. Registered channel origin enables allowlisted
return links; it does not become a trusted tenant selector. Native custom-domain
routing under DOM-2 remains a separate capability. Checkout hostname remains
an explicit infrastructure decision; this pack does not invent a deployed host.

Shopify reference, reviewed 2026-09-18: [Storefront API](https://shopify.dev/docs/storefronts/headless/building-with-the-storefront-api)
separates public/private access; [bring your own stack](https://shopify.dev/docs/storefronts/headless/bring-your-own-stack)
uses API tokens; [Oxygen](https://shopify.dev/docs/storefronts/headless/hydrogen/deployments/oxygen-runtime)
is Shopify's worker-based hosting. Bukalaris borrows the responsibility split,
not Shopify APIs, tokens, checkout, plan entitlements, or Hydrogen compatibility.
A Bukalaris-specific SDK/runtime is not required for the first integration.

Page map entries for this requirement live in ARCH-5 only: SC-21
(`/seller/channels`), HTTP-05..HTTP-11 (Storefront API v1), HTTP-12 (handoff
exchange) and SF-10 (invalid handoff). Implemented on `main` 2026-10-07
(T-16/T-19 subset); open items in TASKS.md T-19.

Storefront native custom domains and external channel origins must be distinct
in UI and data. Neither mode changes product/variant advertising identity.

## Storefront evaluation: Astro versus Next.js

Status: **Historical, superseded 2026-10-27** by ADR-0008 and D-2 (one Next.js application; Astro is not the build target). Kept for traceability: architecture recommendation, reviewed 2026-09-25 against official
framework documentation. Recommend **Astro on-demand rendering** for the native
storefront. This is a fit assessment, not a comparative performance benchmark.

| Bukalaris requirement | Astro | Next.js | Assessment |
|---|---|---|---|
| Product, collection, content and SEO pages | Server-rendered HTML; hydrate selected islands | Server Components with interactive client leaves | Both fit; Astro makes the content-first boundary explicit |
| Tenant host and custom domains | Request middleware and locals on on-demand routes | Request-time server routing and data access | Both require verified host resolution, scoped data and cache keys |
| Cart, variant selection and filters | Small client controls plus same-origin server adapters | Integrated React client state and server mutations | Astro is sufficient for the current bounded interactions |
| Separate hosted checkout | One-use handoff to Next.js checkout | Same handoff contract | Shared core services avoid a commerce-rule fork |
| Two storefront themes | Shared data contract with separate layouts/tokens | Shared data contract with separate React layouts | Neither framework dictates the design or 480px ceiling |
| Future visual/LP builder | Shared typed document; Astro renderer or server-rendered React components | Direct React editor/renderer reuse | Next.js reduces React rendering friction; Astro needs explicit editor/public-render parity tests |
| Complex persistent React UI | Cross-island coordination needs deliberate ownership | A single React tree simplifies rich shared state | Prefer Next.js if this becomes the storefront's dominant workload |
| Maintenance | Two framework toolchains alongside the admin | One primary React framework across surfaces | Astro's bundle boundary must justify this ongoing cost |

Proposal: Keep Astro cart/variant controls small and give each shared interaction
state one owner. Do not connect unrelated islands through ad-hoc global stores.
Future LP renderer fixtures must prove editor-to-published parity; using React
for server rendering does not require hydrating the whole page. If the builder
requires a large hydrated React tree on every public page, reassess Next.js
before committing to that implementation.

Evidence sources inspected on 2026-09-25:
- [Astro islands](https://docs.astro.build/en/concepts/islands/)
- [Astro on-demand rendering](https://docs.astro.build/en/guides/on-demand-rendering/)
- [Astro request middleware](https://docs.astro.build/en/guides/middleware/)
- [Astro endpoints](https://docs.astro.build/en/guides/endpoints/)
- [Astro React integration](https://docs.astro.build/en/guides/integrations-guide/react/)
- [Next.js Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)

Implementation acceptance: Measure built production fixtures for home, collection,
product, cart and checkout handoff with representative media and data at mobile
and desktop sizes. Record transferred/hydrated JS, server response time, LCP,
CLS and observed interaction latency under a declared device/network profile.
Separate cold and warm cache results; exercise slow/failed dependencies and
cross-tenant cache isolation. Use real-user p75 LCP <= 2.5s, INP <= 200ms and
CLS <= 0.1 as proposed launch targets, not results from synthetic runs. Build a
matched Next.js fixture only if Astro fails the journey or performance targets,
or React state/rendering complexity changes the maintenance decision. Do not
claim Astro is faster solely from framework choice.

## Development function map

Status: **Historical snapshot** from 2026-10-07 (verified against `main` at `13f388f`; wave 4 rows re-checked at `c1adf27`; see ARCH-5 rows above for current implementation). This extended ARCH-5:
the OpenAPI `operationId`s are HTTP contract identifiers; the TypeScript symbols
mapped the functions in `packages/db/src/**/*.ts`. Where the two
differ the page is served by a Next.js server component/action, not by the
proposed HTTP route (09-API-SPECIFICATION "Implemented versus proposed").

> **Direction change (D-27 to D-30, 2026-11-14, ADR-0013 to ADR-0016):** this table lists functions that exist in the code and was not edited. The margin functions of the SA-07 row and the checkout row (SF-07 / SF-08 / HTTP-12, served only on the checkout origin) describe the earlier model; T-102 to T-113 update the rows they change. Status (2026-11-23): T-102..T-107, T-111, T-113, T-115, T-116 merged (see ARCH-5 above for current rows); T-108..T-110 and T-112 remain Planned.

| Page / job | Application entry on `main` | Contract operations (`openapi.yaml`) | Implemented functions (`packages/db/src/`) | Core owner / data | Permission and proof | Task |
|---|---|---|---|---|---|---|
| SA-02 / SA-03 tenant lifecycle | `/admin`, `/admin/stores/new`, `/admin/stores/[id]` (server actions) | `listAdminStores`, `createStore`, `getAdminStore`, `transitionStore` (proposed) | `listStores`, `setStoreStatus`, `createStore` (`platform/platform.ts`); `createStoreForOwnerEmail`, `getStoreDetail` (`storefront/content.ts`) | Tenancy; `store`, `membership`, `audit_log` | operator + TOTP; `test/lifecycle.test.ts`, `test/content.test.ts`, `e2e/super-admin.spec.ts`, `e2e/content.spec.ts` | T-3, T-26 |
| SA-05 / SA-06 diagnostics | `/admin/logs`, `/admin/logs/[id]` | `listSystemLogs`, `getSystemLog` (proposed as HTTP) | `listSystemLogs`, `getSystemLog`, `recordLogEvent`, `sanitizeEvent`, `moduleForRoute` (`ops/ops.ts`); `emit`, `reportRequestError` (`apps/web/src/lib/log.ts`) | Operations; `system_log`, `operator_grant`, read audit in `audit_log` | `logs.read`; 24 h range cap, 50/200 page, denied seller/operator-without-grant, sink failure non-fatal: `test/ops.test.ts`, `e2e/ops.spec.ts` | T-23 |
| SA-07 platform shipping margin | `/admin/shipping` | — (not in OpenAPI) | `getMarginRule`, `setMarginRule`, `applyMargin`, `quoteWithMargin`, `marginRuleAudit` (`shipping/shipping.ts`) | Shipping; `shipping_margin_rule`, `audit_log` | operator; `test/shipping.test.ts`, `e2e/shipping.spec.ts` | T-34 |
| SC-02 / SC-03 / SC-17 catalog | `/seller/products, /seller/products/new, /seller/products/[id]` (server actions) | `listSellerProducts`, `createProduct`, `getSellerProduct`, `editProduct`, `createVariant`, `editVariant` (proposed); `changeProductSlug`, `publishProduct`, `archiveProduct`, `duplicateProduct` have no implementation | `listProducts`, `getProduct`, `createProduct`, `updateProduct`, `addVariant`, `updateVariant`, `listCatalogHistory`, `canonicalSlug`, `isCatalogId` (`seller/commerce/catalog.ts`); media functions in `storefront/content.ts` | Catalog; `product`, `variant`, `product_slug_alias`, `catalog_audit`, `media` | `catalog.read` / `catalog.write`; cross-store denial, immutable `catalog_id`, alias without chains, audit rows: `test/tenant-isolation.test.ts`, `test/catalog.test.ts`, `test/content.test.ts` | T-14, T-25, T-31 |
| SC-04 inventory | `/seller/inventory` | `getInventory`, `adjustInventory` (proposed) | `listInventory`, `listStockAdjustments`, `adjustStock` (`seller/commerce/orders.ts`) | Inventory; `variant.stock`, `stock_adjustment` | `inventory.write`; never negative under concurrency: `test/orders.test.ts` | T-21 |
| SC-05..SC-08 content | `/seller/collections/**`, `/seller/pages/**` | `listSellerCollections`, `createCollection`, `getSellerCollection`, `replaceCollection`, `listSellerPages`, `createPage`, `getSellerPage`, `replacePage` (proposed); menus (`*Menu`) have no implementation | `listCollections`, `getCollection`, `createCollection`, `updateCollection`, `listPages`, `getPage`, `createPage`, `updatePage` (`storefront/content.ts`) | Content; `collection`, `collection_product`, `page` | `catalog.read` / `catalog.write`; foreign product denied at service and FK level, reserved slugs: `test/content.test.ts` | T-25 |
| SC-10 / SC-11 settings and theme | `/seller/settings` | `getStoreSettings`, `updateStoreSettings`, `getTheme`, `updateTheme` (proposed) | `getStoreSettings`, `updateStoreSettings` (`storefront/content.ts`; `Theme` = `responsive` \| `mobile`) | Content; `store` | owner only; `test/content.test.ts`, `e2e/content.spec.ts` (both themes at 320px) | T-24 |
| SC-12 / SC-13 orders | `/seller/orders`, `/seller/orders/[id]` | `listSellerOrders`, `getSellerOrder`, `applyOrderAction` (proposed); `requestShipment` (proposed; implemented as server action `bookShipmentAction`) | `listOrders`, `getOrder`, `transitionOrder`, `applyTransition`, `allowedActions`, `codRiskReasons`, `TRANSITIONS` (`seller/commerce/orders.ts`); `bookShipment`, `refreshTracking`, `getShipment` (`shipping/fulfillment.ts`) | Orders/Fulfillment; `order`, `order_line`, `order_status_history`, `shipment`, restock on cancel/reject | `orders.read` / `orders.fulfill`; transition matrix, single restock under concurrency, COD states, store-scoped risk, exactly-once booking under duplicate clicks and retries: `test/orders.test.ts`, `test/checkout2.test.ts`, `test/fulfillment.test.ts` | T-21, T-35, T-39 |
| SC-01 dashboard | `/seller` | — (not in OpenAPI) | `sellerDashboard`, `periodRange`, `startOfJakartaDay` (`seller/commerce/dashboard.ts`) | Orders/Signals; read-only aggregates over `order`, `order_line`, `signal_event` | `orders.read`; KPIs reconciled with raw order rows, WIB boundaries, RLS isolation: `test/dashboard.test.ts`, `e2e/dashboard.spec.ts` | T-41 |
| SC-14..SC-16 / SF-09 landing pages | `/seller/landing-pages/**`, `/s/[store]/lp/[slug]` | — (not in OpenAPI) | `listLandingPages`, `getLandingPage`, `createLandingPage`, `updateLandingPageMeta`, `saveDraft`, `publishLandingPage`, `unpublishLandingPage`, `getDraftLandingPage`, `getPublishedLandingPage` (`storefront/landing.ts`) | Content; `landing_page`, `landing_page_revision` | `catalog.read` / `catalog.write`; immutable revisions, stale-draft rejection, pointer FKs, cross-store denial, theme independence: `test/landing.test.ts`, `e2e/landing.spec.ts` | T-42 |
| SC-24 / HTTP-16 buyer data | `/seller/privacy`, `/seller/privacy/export` | — (not in OpenAPI) | `findBuyerOrders`, `exportBuyerData`, `redactOrders`, `redactStaleOrders`, `retentionDays` (`seller/commerce/privacy.ts`) | Privacy; `order_redaction`, redacted fields on `order`, `order_notification`, `mail_outbox`, `signal_event` | `privacy.manage` (owner); money and lines intact, idempotent, override needs a reason, audited: `test/privacy.test.ts`, `e2e/privacy.spec.ts` | T-43 |
| SC-18 domains | — | `listDomains`, `createDomain`, `getDomain`, `refreshDomain`, `removeDomain`, `getRoutingSettings`, `setPrimaryDomain` (proposed) | none | Routing; no table | — | T-15 (Planned) |
| SC-19 members and invitations | `/seller/members` | `/session` (proposed); no member/invitation operations in OpenAPI | `listMembers`, `changeMember` (`platform/membership.ts`); `createInvitation`, `listInvitations`, `revokeInvitation`, `previewInvitation`, `acceptInvitation`, `revokeSessionsIfOrphaned` (`platform/accounts.ts`) | Identity; `membership`, `store_invitation`, `session` | `members.manage`; last-owner, concurrent removal, single-use invite, orphan session revocation: `test/lifecycle.test.ts`, `test/accounts.test.ts` | T-17, T-22 |
| SC-21 headless channel | `/seller/channels` | `listStorefrontChannels`, `createStorefrontChannel`, `revokeStorefrontChannel` (`x-implemented` as server actions) | `listChannels`, `createChannel`, `revokeChannel`, `authenticateChannel` (`storefront/channels.ts`) | IAM; `storefront_channel` | `integrations.manage`; hash-only storage, revoked/expired denied: `test/channels.test.ts`, `e2e/channels.spec.ts` | T-16, T-19 |
| SC-22 seller pickup origin | `/seller/shipping` | — | `getPickupArea`, `searchPickupAreas`, `setPickupArea`, `setPickupAddress` (`shipping/shipping.ts`); `MengantarClient` reads (`shipping/mengantar/client.ts`) | Shipping; `store_pickup_area` | `shipping.manage`; writes refuse without `MENGANTAR_WRITE_ENABLED=1`: `test/shipping.test.ts` | T-34 |
| SC-23 ad destinations and feeds | `/seller/marketing`, `/feeds/[token]/{meta.csv,google.xml}` | — | `listDestinations`, `saveDestination`, `clearDestinationToken`, `destinationHealth`, `sealToken`, `openToken` (`storefront/signals.ts`); `createFeedToken`, `revokeFeedToken`, `resolveFeedToken`, `feedItems`, `renderMetaCsv`, `renderGoogleRss` (`storefront/feeds.ts`) | Signals/Catalog; `signal_destination`, `signal_event`, `feed_token` | `marketing.manage`; AES-GCM with AAD, staff denied, variant item id / product group id, token revocation, per-store fetch budget: `test/signals.test.ts`, `test/feeds.test.ts`, `e2e/feeds.spec.ts` | T-38, T-40 |
| SF-01..SF-06 browse/cart (native) | `/s/[store]/**` server components + actions | `getStorefrontConfig`, `listStorefrontCollections`, `getStorefrontPage` (proposed, not over HTTP) | `storefrontScope` (`platform/scoped.ts`); `listPublishedProducts`, `getPublishedProduct`, `setCartLine`, `getCart` (`storefront/storefront.ts`); `getStorefrontStore`, `listPublishedCollections`, `getPublishedCollection`, `listPublishedPages`, `getPublishedPage`, `searchPublishedProducts`, `coverImages`, `publishedProductImages`, `getPublicMedia` (`storefront/content.ts`); `limitCartMutation`, `assertCartHasRoom` (`seller/commerce/checkout.ts`) | Storefront; store-scoped public reads, `cart`, `cart_line` | active store only; cross-tenant denial, cart per store, 30-line cap, 300/10 min per IP: `test/tenant-isolation.test.ts`, `test/content.test.ts`, `test/checkout2.test.ts`, `e2e/purchase.spec.ts`, `e2e/content.spec.ts` | T-2, T-24, T-25, T-30 |
| HTTP-05..HTTP-11 Storefront API v1 | `/api/storefront/v1/**` route handlers | `listStorefrontProducts`, `getStorefrontProduct`, `createCart`, `getCart`, `addCartItem`, `updateCartItem`, `createCheckoutHandoff` (`x-implemented`) | `authenticateChannel`, `createEmptyCart`, `ownsOpenCart`, `createHandoff` (`storefront/channels.ts`) + storefront reads above | Channels; `storefront_channel`, `cart`, `checkout_handoff` | bearer channel token; channel A cannot read store B: `test/channels.test.ts`, `e2e/channels.spec.ts` (external backend via `request`) | T-16, T-19 |
| SF-07 / SF-08 / HTTP-12 checkout | `/checkout`, `/checkout/confirmation`, `/checkout/h/[code]` | `quoteCheckout`, `submitCheckout`, `getHostedCheckout`, `getOrderOutcome` (proposed; implemented as server component/action, not as session endpoints) | `checkoutSummary`, `searchDestinationAreas`, `checkoutShippingOptions`, `placeOrder`, `getBuyerOrder`, `enforceLimits`, `LIMITS` (`seller/commerce/checkout.ts`); `shippingOptions` (`shipping/shipping.ts`); `exchangeHandoff`, `channelReturnTarget` (`storefront/channels.ts`) | Checkout; `order`, `order_line`, stock decrement, fee snapshot `CHECK fee = cost + margin` | cart cookie + idempotency key; tampered totals ignored, no oversell (12 parallel on stock 3), whole-order rollback, replay denied, handoff consumed once: `test/checkout.test.ts`, `test/checkout2.test.ts`, `test/channels.test.ts`, `e2e/purchase.spec.ts`, `e2e/checkout2.spec.ts`, `e2e/channels.spec.ts` | T-19, T-30, T-34, T-35 |
| SF-11 buyer order status | `/o/[token]` | — | `signOrderLink`, `verifyOrderLink`, `getOrderForLink` (`ops/jobs/notify.ts`); `getShipmentForLink`, `shipmentTimeline` (`shipping/fulfillment.ts`) | Notify/Fulfillment; `order` projection without address/phone, `shipment` status/resi/timeline | signed link, 30-day TTL, constant-time check: `test/notify.test.ts`, `test/fulfillment.test.ts`, `e2e/notify.spec.ts`, `e2e/fulfillment.spec.ts` | T-36, T-39 |
| JOB-01 / JOB-07 outbox worker | `packages/db/src/worker.ts` (no Page ID) | Internal; provider callbacks still require verification | `enqueue` (optional `runAt`), `claimBatch`, `runOnce`, `completeJob`, `failJob` (`ops/jobs/jobs.ts`); handlers `payment.instruction`, `order.notify`, `signal.deliver`, `shipment.book`, `shipment.track` | Jobs; `job`, `order_notification`, `mail_outbox`, `signal_event`, `shipment` | platform role; commit-or-rollback with the business write, duplicate claim impossible, lease recovery, backoff to terminal failure, booking fails closed on uncertain provider results: `test/jobs.test.ts`, `test/notify.test.ts`, `test/signals.test.ts`, `test/fulfillment.test.ts` | T-32, T-36, T-38, T-39 |
| JOB-02 cleanup | `packages/db/src/cleanup.ts` | — | `cleanupIdleCarts` (`seller/commerce/checkout.ts`), `purgeSignalContext` (`storefront/signals.ts`), `redactStaleOrders` (`seller/commerce/privacy.ts`, only with `BUYER_DATA_RETENTION_DAYS`) | Checkout/Signals/Privacy; `cart`, `rate_limit`, `order_signal_context`, `order_redaction` | platform role; checked-out carts untouched, retention off by default: `test/checkout2.test.ts`, `test/signals.test.ts`, `test/privacy.test.ts` | T-30, T-38, T-43 |
| JOB-06 demo seed | `packages/db/src/demo/seed-demo.ts` | — | `seedDemo` | Local demo data through the owning services | local-only guards: `test/demo.test.ts` | — (`docs/DEMO.md`) |
| Future MCP content | — | API-9; final tool names pending | none | Shared content operations and revisions | IAM-12; human-approved publication, grant revocation | T-20 (Planned) |

Engineering lookup is Page ID -> route on `main` -> function -> core owner ->
data/permission -> test/task. Job operations use a module/operation identity and
nullable Page ID; do not invent a page for them.

Log detail resolves `module` and `page_id` against `MODULE_MAP` in
`packages/db/src/ops/ops.ts` (the runtime subset of this map). Since 2026-10-07 it
covers every `page.tsx`/`route.ts` under `apps/web/src/app` except the marketing
root `/` and the dev-only `/dev/outbox`, including the wave 4 routes (SC-14,
SC-24, SF-09, HTTP-15); `moduleForRoute` strips route groups such as `(shop)`
before matching (`test/landing.test.ts`); `test/ops.test.ts` "page/module map covers every
route" walks the app directory and fails on an unmapped route. Seller sub-pages
and handlers resolve to their surface (`/seller/products/[id]/media/[mediaId]`
→ SC-02, `/api/storefront/v1/*` → HTTP-05 as the API module); an unknown mapping
shows "Mapping
unavailable". `release` comes from `RELEASE_REVISION` or `SOURCE_COMMIT`.
Never build source URLs from arbitrary log text, assume the current branch
matches an older release, or read local files based on an event field. Public
storefronts and seller accounts never receive private source links.
