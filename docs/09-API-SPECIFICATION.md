# Bukalaris API Contract Scope

[openapi.yaml](openapi.yaml) is the machine-readable OpenAPI 3.1 contract.
Every operation still carries `x-status: proposed` (the checker requires it);
the eleven operations that exist on `main` additionally carry an `x-implemented`
note with the real route or server action (counted 2026-11-16, re-checked 2026-12-15); the
implemented order, payment-attempt and shipment state machines are transcribed as
component schemas with an `x-state-machine` extension (2026-12-15). All other paths, the proposed
`owner.`/`app.`/`checkout.bukalaris.com` origins and the `/api/v1` prefix are
design proposals, not implemented endpoints (one app serves everything,
DECISIONS D-2). HTTP schema ownership stays in that file; this document
explains boundaries, provider gaps, and acceptance. Do not create a competing
route specification.

> **Direction change (D-27 to D-39, 2026-11-14, ADR-0013 to ADR-0016):** `openapi.yaml` predates these decisions. Seller provider accounts (connect, replace, remove, check; T-104..T-107, T-115), seller bank transfer and payment proofs (T-113), store affiliate membership, statements and seller payment records (T-108..T-110), digital products, access links and grants (T-111, T-112), seller terms (T-116) and setup checklist (T-117) are implemented locally on `main` as Next.js server components/actions plus operational HTTP handlers (ARCH-5) rather than public `/api/v1` HTTP endpoints. The proposed `owner.`/`app.`/`checkout.bukalaris.com` origins stay on the platform domain; native storefronts serve cart, checkout, confirmation and order status on `<store-slug>.bukalaris.id` (implemented locally T-102, T-103). Sections affected below carry their own note.

## Implemented versus proposed (re-checked against `main`, 2026-12-15)

| Contract area | OpenAPI operations | On `main` |
|---|---|---|
| Storefront API v1 (headless) | `listStorefrontProducts`, `getStorefrontProduct`, `createCart`, `getCart`, `addCartItem`, `updateCartItem`, `createCheckoutHandoff` | Implemented as route handlers under `/api/storefront/v1/**` (`apps/web/src/app/api/storefront/v1/**`), bearer channel token, JSON errors `{code, message, correlation_id}`; `listStorefrontProducts` pages by product id (`limit` 1..100, default 25, `cursor`, optional `q` and `collection`, `next_cursor`; 400 `invalid_query`; T-16, D-47); optional `Idempotency-Key` with `Idempotent-Replayed: true` replay on `createCart` and `addCartItem` only, and RL-STOREFRONT-API (300 requests a minute per channel, 20 failed tokens per 10 minutes per IP, 429 `rate_limited` with `Retry-After`) on every operation (T-16/T-19, D-41; ARCH-5 HTTP-05..HTTP-11). `getStorefrontConfig`, `listStorefrontCollections`, `getStorefrontPage`, `getOrderOutcome`: not implemented |
| Channel lifecycle | `listStorefrontChannels`, `createStorefrontChannel`, `revokeStorefrontChannel` | Implemented as Seller Admin page + server actions (`/seller/channels`), not as HTTP routes |
| Hosted checkout | `quoteCheckout`, `submitCheckout`, `getHostedCheckout` | Behaviour exists as the `/checkout` server component and `submitCheckout` server action plus the handoff exchange `GET /checkout/h/{code}` (HTTP-12, an operational redirect handler, see below); no checkout-session HTTP endpoints |
| Seller catalog/inventory/content/settings/orders | `listSellerProducts` … `requestShipment`, `getStoreSettings`, `updateTheme`, … | Behaviour exists as server components/actions under `/seller/**` (functions listed in 04-SYSTEM-ARCHITECTURE "Development function map"); no HTTP routes. `requestShipment` carries `x-implemented`: the Seller Admin server action `bookShipmentAction` (T-39, T-48). Not implemented at all: `changeProductSlug` (slug edit happens through `editProduct`/`updateProduct`), `publishProduct`/`archiveProduct` (status field), `duplicateProduct`, menus (`*Menu`), domains (`*Domain`, `getRoutingSettings`, `setPrimaryDomain`) |
| Owner console (formerly Super Admin) | `listAdminStores`, `createStore`, `getAdminStore`, `transitionStore`, `listSystemLogs`, `getSystemLog` | Behaviour exists as `/admin`, `/admin/stores/**`, `/admin/logs/**` server components/actions; no HTTP routes |
| `/session` | `getSession` | Not implemented; seller context comes from `sellerContext` inside the app |
| Operational handlers (not in OpenAPI) | — | `GET /api/health`, `GET /api/ready`, `POST /api/signals`, `POST /api/visits`, `GET/POST /api/auth/*` (Better Auth, with `GET /api/auth/csrf-token`), media `GET /s/{store}/media/{id}` and `GET /seller/products/{id}/media/{mediaId}`, catalog feeds `GET /feeds/{token}/meta.csv` and `google.xml`, buyer-data export `GET /seller/privacy/export`, AutoLaris callback `POST /api/payments/autolaris/callback`, Mengantar store webhook `POST /api/shipping/mengantar/webhook?h={webhookId}` (T-115, `HTTP-26`), bank-transfer payment-proof downloads `GET /o/{token}/proof/{proofId}/{n}` (`HTTP-34`, buyer) and `GET /seller/orders/{id}/proof/{proofId}/{n}` (`HTTP-35`, seller finance role; T-113), issue export `GET /admin/issues/export`, referral link `GET`/`HEAD /r/{token}`, checkout hand-off exchange `GET /checkout/h/{code}`, abandoned-checkout resume `GET /checkout/r/{token}` and the internal WWW redirect `/api/internal/www-redirect` (ARCH-5 HTTP-01..HTTP-04, HTTP-12 to HTTP-17, HTTP-23, HTTP-26, HTTP-27, HTTP-32 to HTTP-35; list re-checked against every `route.ts` 2026-12-15). Deliberately kept out of `openapi.yaml` (its `info.description` says so): they are browser redirects, downloads, provider-facing endpoints whose live payloads are unverified (API-2), or infrastructure, not the `/api/v1` contract |
| Order, payment and shipment state | `OrderStatus`, `PaymentAttemptRequestState`, `PaymentAttemptStatus`, `ShipmentStatus` (component schemas, `x-state-machine`) | Transcribed from code on 2026-12-15 (`ORDER_STATUSES`, `TRANSITIONS`, `applyProviderTransition`, `order_status_guard`; `payment_attempt` request state and status; `SHIPMENT_STATUSES`, `PARCEL_STATE_MAP`). Not yet served by any HTTP operation; the proposed `Order` enums are marked as proposed |

The `Theme` enum is `responsive` | `mobile` in code and in `openapi.yaml`
(the old `mobile-480` spelling was aligned on 2026-12-14, T-10). The earlier `catalog_id` drift is fixed: the
`PublicProductSummary`, `PublicProduct` and `PublicVariant` schemas carry
`catalog_id`, and the `getStorefrontProduct` note names the catalog id (checked
2026-11-16).

| API domain | Consumer | Contract requirements |
|---|---|---|
| Seller CMS | Seller browser | Membership scope, pagination, validation, optimistic conflict handling |
| Storefront commerce | Storefront/browser | Host/store binding, public catalog, server-authoritative cart/checkout |
| Owner console | Platform operators | Platform role, audit reason for sensitive changes, target tenant visibility |
| Provider adapters | Trusted backend only | Timeout, idempotency, stable local/provider references, sanitized errors. Direction change (D-27, 2026-11-14, ADR-0013): each call runs on the owning store's sealed key against a fixed origin per `environment`; the key is stripped from every error. Implemented locally on `main` with fake adapters (T-104 to T-106, T-115) |
| Webhook/callback | Provider to backend | Verified authenticity before parse/side effect, durable deduplication |
| Future connector | Seller system | Explicit data ownership, sync cursor, conflict/delete semantics, scoped credential |

## API-1 — Common envelope

- Owner: Bukalaris API owner
- Status: Accepted (2026-12-31, DECISIONS D-131). An operation without `x-implemented` in `openapi.yaml` is still a proposal.
- Contract: `openapi.yaml`.

Every implemented operation must specify an operation ID, request schema,
success state, expected validation/authorization/not-found/conflict/rate-limit
errors, idempotency behavior where it mutates money/stock/provider state, and
no-secret error format. Authentication and tenant source must be declared per
operation, not inferred from tag name.

## API-2 — Provider rules

> **Direction change (D-27, D-30, D-31, 2026-11-14, ADR-0013, ADR-0016):** provider calls run on the store's own Mengantar and AutoLaris keys. AutoLaris is used as a payment gateway only, in its payment-only profile confirmed per store; one payment instruction is created per attempt with a reference unique per attempt, a retry keeps the old attempt, and a callback is evidence only: an order becomes paid by a status check on the store's key or by the seller's manual confirmation. Mengantar estimation applies the seller's courier, COD and province filters through one function that is called again at order submit, which re-quotes and refuses a stale price. A digital line removes COD and shipping; bank transfer to the seller's own account uses no provider. Implemented locally on `main` with fake adapters (T-104 to T-107, T-111, T-113, T-115; no live provider call).

- Status: Accepted (2026-12-31, DECISIONS D-131)
- Owner: Bukalaris integration owner

AutoLaris creation persists local `reff_id` before request and reconciles with
provider `transaction_id`; it must not pair `/submit` with another payment
creation for the same checkout. Mengantar estimation must evaluate route and
COD eligibility fields before displaying a method. Current provider docs and a
sanitized observed sandbox response override this planning statement.

## API-3 — Future landing-page MCP boundary

- Status: Proposed
- Owner: Bukalaris API owner
- Source: PR-9.
- Statement: Specify an MCP adapter for the independent landing-page builder using
  the same store-scoped content operations as Seller CMS. Tool names, protocol
  version, transport, authentication, and SDK are Unknown until contract design
  verifies current official MCP documentation and the repository stack.
- Acceptance: The contract defines discovery of supported sections, draft
  creation/editing, validation, preview, and the publication boundary. Each
  operation checks authenticated store membership and capability server-side;
  a supplied store/page identifier alone grants no authority. Invalid section
  configuration, cross-store references, stale edits, retries, and access
  revocation have explicit outcomes. Mutations retain actor/store audit context.
  Proposed form protection applies equally to visual and MCP edits: neither
  path may rewrite protected form fields, validation, or submission behavior.
  T-11 must define which form properties are protected and which are editable.
- Proposal: MCP edits create or update drafts; publication is a separate
  capability and explicit action. MCP publication follows API-9 and requires human approval bound to the
  exact object and revision; LP form policy remains under T-11.
- Constraints: API-1, IAM-2, IAM-7, TEN-1, UI-4, SEC-2.
- Evidence: Contract planning only; no MCP endpoint or tool is implemented.
- Change history: 2026-09-18 — added the future integration boundary.

## API-4 — Advertising content identity contract

- Status: Proposed
- Owner: Bukalaris integration owner
- Source: PR-12 and DATA-5.
- Statement: Catalog exports and browser/server commerce events share one
  identity mapper scoped to the store and configured catalog granularity.
- Acceptance: For the same sellable item, exported catalog ID, browser
  content_ids, and server content_ids/contents IDs agree exactly as strings.
  Product-group events, if used, require a separately verified content_type
  contract. LP events identify the actual referenced/selected product or variant,
  never the LP ID or an invented default. Multi-item events use actual items.
- Constraints: DATA-5, TEN-1, NFR-4.
- Evidence: Contract fixtures and Meta Test Events/catalog matching pending.
- Change history: 2026-09-18 — proposed shared identity mapping.

Product content identity is distinct from event_id (one event occurrence for
browser/server deduplication) and external_id (customer/visitor identity).
Keep seller Pixel/catalog configuration store-scoped and credentials server-only.
Test create, duplicate, variants, slug rename, domain switch, storefront and LP
purchase paths against the same catalog fixtures, not isolated expected IDs.

Source review on 2026-09-18: [Shopify Product](https://shopify.dev/docs/api/admin-graphql/latest/objects/Product)
exposes separate handle, GraphQL ID, and numeric legacyResourceId fields;
[productByHandle](https://shopify.dev/docs/api/admin-graphql/latest/queries/productbyhandle)
describes title-derived handles. Bukalaris's short numeric default slug is its
own proposal, not a claim about Shopify's default URLs.
Meta [custom data](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/custom-data)
and [Pixel reference](https://developers.facebook.com/docs/meta-pixel/reference)
returned HTTP 429 during this research. Reverify the current official item/group
mapping and payload contract before implementation; no Graph API version is
selected here and provider acceptance is not established.

## API-5 — Proposed product authoring operations

- Status: Proposed
- Owner: Bukalaris API owner
- Source: PR-12, DATA-5, UX-10.
- Statement: Product authoring separates draft creation, editing, publication,
  and duplication. The operation names below are logical contracts, not shipped
  HTTP endpoints or a versioned OpenAPI specification.
- Acceptance: Concurrent/retried creation does not duplicate a logical product;
  slug edits cannot hijack another product or lose redirects; stale edits and
  cross-store references are rejected without overwriting valid data.
- Constraints: PR-2, DATA-1, DATA-5, API-1, IAM-2.
- Evidence: Behavioral checks below are planned, not executed.
- Change history: 2026-09-18 — detailed product authoring contract.

| Operation | Input / guard | Result and atomicity |
|---|---|---|
| Create draft | Title; explicit store-scoped catalog capability; client creation key | Allocate numeric ID, claim default numeric slug, persist draft and creation result in one transaction; return ID/slug/revision |
| Edit product | Product ID, allowed changes, expected revision | Validate ownership and typed fields; stale revision returns conflict; IDs and store ownership are immutable |
| Change slug | Product ID, normalized candidate, expected revision | Claim new route and retain previous route as alias atomically; collision returns field error with no partial rename |
| Publish product | Product ID, expected revision | Validate required content, prices and inventory policy under PR-2; change publication state only on success |
| Duplicate product | Source ID, creation key | Create a new draft with fresh product/variant identities and numeric slug; never copy publication state or catalog identity |

Creation keys are scoped to store, actor, and operation. Same key/same input
returns the original result; same key/different input conflicts. A database
constraint arbitrates concurrent retries. Key expiry and retry guarantees must
be specified before implementation. Transport loss is retried with the same
key, not a new product request. Sequence gaps are allowed.

Proposed errors distinguish validation, permission/not-found, conflict, rate
limit, and dependency failure under API-1. Public product queries derive store
from verified host and return only sellable/published content; seller read APIs
may include drafts only with capability checks.

## API-6 — Seller domain operations

> **Direction change (D-28, D-31, 2026-11-14, ADR-0014):** the "safe DNS instructions" returned by Read status are exactly one record, a CNAME from the seller's host to `cname.bukalaris.id`. Add domain accepts a subdomain only; an apex domain is refused and the refusal names the `www` address.

- Status: Implemented locally as services, without public endpoints (T-15): `addDomain`, `sellerDomains`, `checkDomain`, `setPrimaryDomain`, `removeDomain`
- Owner: Bukalaris API owner
- Source: PR-13, DOM-2, UX-11.
- Statement: Domain operations persist a local intent and reconcile provider
  state through trusted backend work. Never hold a database transaction open
  while waiting for a DNS/TLS provider.
- Acceptance: Unknown provider outcomes do not create duplicate hostname
  resources; removed/reassigned domains cannot be reactivated by stale work.
  Only verified ready domains can become primary.
- Constraints: DOM-1, DOM-2, DOM-3, DATA-1, IAM-2, SEC-3.
- Evidence: `test/t15-domains.test.ts`, `test/t15-domain-provider.test.ts` (local
  stub; no live provider call yet).
- Change history: 2026-09-18 — detailed domain operation contract. 2026-12-25 —
  T-15: the unique live claim per host replaces the creation key; a row lock, the
  current state and the final removal request replace the expected revision and the
  intent generation of the table below.

| Operation | Input / guard | Result and recovery |
|---|---|---|
| Add domain | Hostname, creation key; domain-management capability | Normalize hostname; reserve unique claim; persist provisioning intent; return local ID and truthful pending state |
| Read status | Local domain ID; same-store permission | Return safe DNS instructions, separate verification/TLS/routing states, and last checked time |
| Refresh verification | Domain ID; bounded rate | Reconcile provider resource; repeated clicks do not create a new resource |
| Set primary | Domain ID and expected store routing revision | Require active ownership, TLS, and routing; atomically replace primary reference and record route-cache invalidation work |
| Remove domain | Domain ID and expected revision | Switch primary if needed; disable local routing and invalidate caches; reconcile provider cleanup before releasing hostname claim |

Persist provider resource ID when known and local intent generation for each
operation. Timeout means pending/unknown, not success or immediate recreation.
Reconcile the hostname with the provider before retrying a create. Jobs verify
current store, desired state, and intent generation before applying responses;
stale jobs cannot attach a domain to a different store. Authoritative routing
must reject removed/suspended bindings even if cleanup is still pending.

## API-7 — Versioned headless HTTP contract
- Status: Proposed
- Owner: Bukalaris API owner
- Source: PR-14.
- Statement: openapi.yaml owns proposed HTTP operations and JSON schemas for
  native/external storefronts, hosted checkout, Seller Admin and the Owner console.
  Use a versioned /api/v1 boundary with consistent errors and pagination.
- Acceptance: OpenAPI lint and local-reference checks pass; implementations
  must later pass request/response, permission, idempotency and concurrency
  conformance. Additive compatible changes stay within the version; breaking
  changes require a migration/deprecation plan and consumer verification.
- Constraints: ARCH-6, TEN-1, API-1, NFR-4.

Initial contract gaps remain explicit: identity-provider login/recovery/invites,
media upload, address lookup, provider callbacks/signatures, exact tax/refund/COD
policy, and future LP/MCP operations. A valid schema does not prove these flows
exist. No GraphQL layer or public SDK is required merely to resemble Shopify.

## API-8 — External storefront to hosted checkout

> **Direction change (D-28, 2026-11-14, ADR-0014):** this hand-off is the path for independent storefronts only (PR-16). A native store or a verified custom domain serves cart, checkout, confirmation and order status on its own host and requests no `checkout_url`. The contract below stands for the hand-off. Implemented locally on `main` (T-19 for hand-off; T-103 for store-host checkout).

- Status: Proposed
- Owner: Bukalaris API owner
- Source: PR-16.
- Statement: Channel tokens and cart capabilities authorize storefront/cart
  calls. A checkout-handoff operation returns a server-issued checkout_url.
  Hosted checkout quote/submit operations require the separate checkout session;
  the external storefront never submits payment through a Seller/Admin API.
- Acceptance: An independent client can read catalog, create/edit its cart,
  request a handoff, navigate to /checkout and receive a platform-owned result.
  Token-store mismatch, stale cart, revoked grant, tampered return origin and
  repeated submit fail safely. Browser/server tracking preserves catalog identity.
- Constraints: IAM-11, DOM-4, SEC-13, DATA-5, UX-12.

Proposed developer flow: create channel in Seller Settings; store private token
in Cloudflare server secrets; call the published API with normal HTTP; retain
cart capability in the storefront backend session; request checkout_url at buyer
handoff; redirect browser; consume only an authorized outcome. Never send the
private token to browser JavaScript or construct the checkout URL manually.
Cross-origin tracking/consent continuity requires an explicit reviewed handoff;
do not assume storefront cookies exist on the checkout origin.

## API-9 — MCP catalog and content contract

- Status: Proposed
- Owner: Bukalaris API owner
- Source: PR-17, TD-6, IAM-12.
- Statement: Expose capability-filtered read resources, draft tools and guided
  prompts through one future MCP adapter over the same core services as Seller Admin.
  Resolve actor, store and revocable grant before discovery or execution. Inputs
  use validated schemas, stable object IDs and expected revisions; URLs and
  media references are constrained to authorized content.
- Acceptance: Foreign-store IDs, missing grants and revoked sessions fail closed.
  Stale revisions return conflicts without overwriting changes. Draft retries
  do not create duplicate content. Publishing requires a separate capability
  and human approval bound to object, revision and operation; editing invalidates
  earlier approval. Content grants cannot mutate price, inventory, financial
  state, customer records, credentials or platform configuration.
- Constraints: DATA-6, IAM-12, TEN-1, SEC-9, UX-13.
- Evidence: Documentation contract only. Protocol version, SDK, transport, tool
  schemas and approval transport require verification before the MCP milestone.

MCP is later scope and is not represented as a deployed endpoint in OpenAPI.
Published HTTP contracts remain owned by `openapi.yaml`.

## HTTP host ownership

> **Direction change (D-28, 2026-11-14, ADR-0014):** the surface origins below stay on `bukalaris.com`. Native storefront cart and checkout endpoints are same-origin on `<store-slug>.bukalaris.id` or the verified custom domain, and the store host still refuses seller, operator, auth and Storefront API paths. Provider callbacks stay on the platform origin (08 DOM-5 "Base origin by link type") and remain evidence only (ADR-0013 decision 22). Implemented locally on `main` (T-102, T-103, T-106, T-115).

Proposal: Path-level OpenAPI servers declare each proposed surface origin.
Seller Admin serves `/seller/*` and `/storefront/*`; the Owner console serves `/admin/*`; the
checkout surface (a route group of the one Next.js app on its own origin, ADR-0008) serves `/checkout/*`. Route groups must not be mounted on
other hosts by a wildcard proxy rule. Same-origin cookies authenticate each
admin surface; external storefronts use scoped server-side channel tokens on
Seller Admin. Native storefront cart endpoints are thin same-origin adapters, not
an alternative commerce API. Document provider callback origins only after
verified provider contracts establish the necessary paths and signatures.


Proposal: `/session` belongs to Seller Admin and returns seller memberships. Owner console
operator login/session lifecycle remains an auth-adapter contract to specify
under T-17; do not reuse seller membership responses as platform authority.
