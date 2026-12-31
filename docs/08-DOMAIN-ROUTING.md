# Bukalaris Domain Routing

Decision, 2026-09-25: `bukalaris.com` is the selected primary product domain.
The routing rules below are specifications; DNS and deployment are unverified.

Decision, 2026-11-14 (D-28, [ADR-0014](adr/ADR-0014-two-registrable-domains-and-custom-domain-target.md)):
platform surfaces stay on `bukalaris.com`; native storefronts move to
`<store-slug>.bukalaris.id`; a seller custom domain is a CNAME to
`cname.bukalaris.id`; cart, checkout, confirmation and order status are served on
the store host. The single root setting becomes `PLATFORM_ROOT_DOMAIN` and
`STORE_ROOT_DOMAIN`. Both `bukalaris.com` and `bukalaris.id` are owned by the
platform owner (D-31), but neither domain is provisioned yet (no DNS, no
certificate). Since T-102 (2026-11-16, local, merged on `main`) host dispatch
reads both roots; since T-103 (2026-11-16, local, merged on `main`) the store
host serves checkout, confirmation, the recovery link, the signed order-status
page and its own referral links. DOM-5 and DOM-6 below reflect the implemented
two-root rules (where any older sentence describes the earlier one-root design,
ADR-0014 and the T-102/T-103 implementation notes govern).

## DOM-1 — Host resolution

- Owner: Bukalaris platform owner

`<store-slug>.bukalaris.id` is the Phase 1 storefront shape (D-28; it was
`<store-slug>.bukalaris.com` until 2026-11-14). The platform
normalizes a received host, rejects reserved/platform labels on the store domain
too, and resolves it to one active store before any storefront data is fetched.
`cname.bukalaris.id` is the custom-domain CNAME target and never a store. `bukalaris.com` is
reserved for the platform front door (Bukalaris is an online-store platform, not
a marketplace; any future discovery surface is a separate feature).

## DOM-2 — Custom domain lifecycle

- Owner: Bukalaris platform owner

Custom domains require a separate domain record, not a `stores.custom_domain`
text field. The record needs normalized host, store, verification state,
provider reference, certificate state, failure reason, and check time.
`store_domain.is_primary` owns the primary choice (see Data Model). One host belongs to one store; one store has at most one primary host.

Host binding resolver (T-70, T-15). The proxy decides what a host means before
any storefront data is fetched, but the host parser (`host.ts`) stays a pure
function with no database import (ADR-0008 section 5). A custom-domain lookup is
done by one narrow, read-only resolver that takes the normalized host and returns
only the store slug, store status and domain state of an active verified binding.
It reads through the minimal resolver grant of T-59, never through the generic
platform pool. It keeps a bounded in-process cache with positive and negative
entries. As built (T-15, `platform/custom-host.ts`): an answer lives 5 s, a
mutation clears the cache of its own process, and every other process follows
within those 5 s, so there is no routing version. That is the longest a removed
domain, an old primary or a suspended store can still be served. A database
error fails closed (503 without store data), never to a default store, and an
error is never cached as "not found". DOM-3 cache partitioning by resolved host
and store still applies.

## DOM-3 — Canonical and safety behavior

- Owner: Bukalaris platform owner

- Until an active custom primary exists, the store subdomain is primary.
- A secondary active host redirects `GET`/`HEAD` storefront HTML to primary;
  unsafe methods and API paths are not silently transformed. As built (T-15): one
  308 with `Cache-Control: no-store` (the owner may choose again), path and query
  kept, for pages, landing pages and `/r/<token>`. `/keranjang`, `/checkout`, `/o`,
  `/media`, `/logo` and the API answer on the host that was asked, because the cart
  cookie lives on one host. `<slug>.<store root>` counts as a host of the store.
- Storefront canonical URL, OpenGraph URL, sitemap and cache partitioning use
  the resolved primary origin. Checkout origin and registered return destinations
  follow DOM-4; they are not rewritten as storefront URLs.
- A host becomes primary only after ownership and browser-trusted TLS are
  verified through the provider (Cloudflare for SaaS, T-15).

## Seller domain workflow

Decision: PR-13 confirms custom domains for each seller, covering both themes
and independent LP routes. Provider implementation remains a Bukalaris
architecture decision.

Implemented locally (T-15): Seller Settings → Domains → add hostname → receive provider-specific
DNS instructions → verify ownership → wait for TLS → activate → set primary.
Show pending DNS, ownership failure, certificate pending/failure, active, and
removed states separately, with safe retry. Do not invent DNS targets before
choosing the provider. Authorize domain mutations against store membership.

Reject reserved/platform hosts and duplicate claims; domain reassignment needs
fresh ownership proof and invalidation of prior tenant routing/caches. Existing
primary routing remains unchanged when a candidate domain fails verification.
Removal of a primary requires an atomic switch to an eligible verified domain
or the platform subdomain, followed by routing/cache invalidation.

Custom-domain changes affect origin/canonical links, not product IDs, variant
IDs, landing-page revisions, or catalog content identity. Update feed destination
URLs and permitted checkout returns to the active primary origin. Cookie/session
continuity across unrelated domains is not assumed; define cross-origin handoff
separately before launch. DNS/TLS changes require explicit deployment authority.

## Proposed lifecycle and provider evaluation

Owner: Bukalaris platform owner. Status: Implemented locally (T-15). Source: PR-13 and API-6.

As built: the provider is Cloudflare for SaaS, asked by the worker only; a fake
stands in locally. A domain is served when hostname and certificate are both
active. A host that once served another store also needs a TXT record made for the
new claim. A claim without DNS is given back after 7 days. A served domain is
checked every hour; a renewal under way keeps it, a lost host or certificate
returns the store to its own subdomain. An unreachable provider changes nothing. A host the
provider answers it does not have is lost, also when it cannot be made again. A host
whose check failed goes behind the others in the next sweep.
Removal stops serving at once and frees the host only after the provider let it go.

| Local desired/observed condition | Seller message | Allowed transition |
|---|---|---|
| Provisioning requested, no confirmed provider resource | Setting up domain | Reconcile; never imply the domain is live |
| Resource known, ownership or DNS incomplete | Waiting for DNS/verification | Show exact records and retry status check |
| Ownership ready, certificate pending | Preparing certificate | Wait/reconcile; primary selection unavailable |
| Ownership, TLS and routing ready | Connected | Eligible to set primary |
| Check failed or observations stale | Needs attention / last checked | Preserve known data and previous primary; retry without duplicating resource |
| Removal requested | Disconnecting | Disable local serving; reconcile cleanup |
| Cleanup confirmed | Disconnected | Archive record; fresh claim requires fresh verification |

Primary is a separate store relationship, not a domain lifecycle state. Pending
or failed candidate setup does not replace a working primary. Revalidate target
eligibility under the same transaction/concurrency boundary as primary switching.
If an existing primary loses eligibility, stop serving through the invalid
binding and use the platform subdomain for future canonical links. A host with
broken TLS cannot be promised a working HTTP redirect; show recovery status.

Evidence reviewed 2026-09-18:

- [Cloudflare custom hostnames](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/)
  supports SaaS customer hostnames.
- [Cloudflare setup and readiness](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/)
  separates hostname activation from certificate activation and requires DNS
  pointing at the SaaS target. A successful TLS handshake alone is not the
  onboarding source of truth.
- [Hostname validation](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/)
  supplies ownership-validation approaches.
- [Apex proxying](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/advanced-settings/apex-proxying/)
  is a separate path to assess when a customer's DNS needs A-record routing.

Recommendation (inference): Evaluate Cloudflare for SaaS as the first candidate
for centralized custom-hostname/TLS management. This does not choose Workers,
require per-seller deployments, or approve a subscription. Verify hosting/origin
compatibility, plan entitlements, cost, and apex-domain DNS support before
selection. Do not assume every DNS host supports a CNAME at the zone apex.

### Operational guardrails adopted from Etalashop (`CUSTOM_DOMAIN.md`, 2026-10-26)

Implemented with `T-15` on Cloudflare for SaaS:

1. **Single authoritative CNAME target (`CUSTOM_DOMAIN_CNAME_TARGET`):** Read the
   fallback CNAME target from runtime configuration (`CUSTOM_DOMAIN_CNAME_TARGET`,
   `cname.bukalaris.id` per D-28 / ADR-0014) and reserve `cname` in
   the platform's reserved-slug list so no store can ever claim it.
2. **Never verify a custom domain by comparing IP addresses:** Because the
   fallback target sits behind Cloudflare's proxy, its `A`/`AAAA` records are
   Cloudflare shared anycast IPs. A merchant who copies those IPs into `A` records
   instead of creating a `CNAME` will resolve to identical IPs while remaining
   completely unservable by Cloudflare for SaaS. Verification (`domainServable`)
   must check actual DNS `CNAME` resolution (or Cloudflare Custom Hostname
   `status === "active"` **and** `ssl.status === "active"`), never IP equality.
3. **Separate the domain state from the primary choice:** A store may attach
   both `www.toko.com` and `shop.toko.com`. Only a domain whose ownership and
   TLS are both `active` may be primary (`store_domain.is_primary`). Secondary
   active hosts and `<slug>.<STORE_ROOT_DOMAIN>` issue a `308` redirect on
   `GET`/`HEAD` storefront and LP routes to the active primary origin while
   leaving `/checkout`, `/api/*`, and `/feeds/*` untouched.
4. **Dynamic per-request canonical and sitemap origin:** Storefront canonical
   tags, `og:url`, `og:image`, and `/sitemap.xml` resolve their base URL from the
   store's primary active origin (never a hardcoded build-time site URL).

## DOM-4 — Checkout and external storefront origins
- Owner: Bukalaris platform owner
- Source: PR-16 and ARCH-7.
- Contract: Configure one trusted checkout origin independently from native
  storefront primary hosts. `/checkout` and confirmation use platform layouts
  and host-only sessions; they are not wrapped in either storefront theme.
  Headless channel origins are registered return destinations, not native host
  routes. Native-domain primary redirects must not redirect checkout/API traffic
  into an external storefront or transform unsafe methods.
- Acceptance: External origin → Bukalaris checkout → registered return path
  works without cross-domain cookie assumptions; host spoofing and arbitrary
  return URLs cannot select another tenant or create an open redirect.

Proposal: A short-lived one-use handoff code is exchanged at `/checkout`,
followed by a redirect to a clean URL. Redact that code at the CDN/proxy as well
as the application. Since D-28 this hand-off serves independent storefronts only (PR-16): a native store or a seller custom domain runs its own checkout on the store host (ADR-0014 decision 5). The recommended checkout origin for the hand-off is `https://checkout.bukalaris.com`;
its provisioning and handoff lifetime require deployment verification and are
not seller-editable input. Proposed lifetime:
five minutes; final value must be tested against buyer handoff/retry behavior.

## Platform domain map

| Host | Ownership and routing | Status |
|---|---|---|
| `bukalaris.com` | Public product site (front door), referral links `/r/…` and public report intake; no session surface; future discovery is a separate feature | User decision |
| `owner.bukalaris.com` | Owner console (formerly Super Admin / Bos); platform identities and operator APIs only | User decision, 2026-10-27; deployment UNVERIFIED |
| `berkah.bukalaris.com`, `bos.bukalaris.com` | Retired/reserved-unused; interim names, never deployed, kept reserved so nobody can claim them; no active Owner console alias and not claimable by sellers or affiliates | User decision, 2026-10-27 |
| `app.bukalaris.com` | Tenant admin; active store derived from membership; central commerce APIs | User decision for admin, API placement recommendation |
| `checkout.bukalaris.com` | `/checkout` hand-off (`HTTP-12`), confirmation and checkout-session API for independent storefronts only (PR-16; native storefronts serve checkout on the store host since T-103) | Architecture recommendation; implemented locally (T-70, T-103); DNS/TLS UNVERIFIED |
| `<store-slug>.bukalaris.id` | Native tenant storefront, with its own cart, checkout, confirmation, order status (`/o/<token>`) and store referral links (`/r/<token>`) | Owner decision 2026-11-14 (D-28); domain owned (D-31); implemented locally (T-102, T-103); DNS/TLS not provisioned |
| `cname.bukalaris.id` | CNAME target for seller custom domains; never resolves to a store | Owner decision 2026-11-14 (D-28); reserved in T-102; DNS/TLS not provisioned |
| `bukalaris.id`, `www.bukalaris.id` | Redirect to `https://bukalaris.com` for GET/HEAD; no session surface | ADR-0014; implemented locally (T-102); DNS/TLS not provisioned |
| Verified seller custom domain | Same tenant renderer, published content, cart, checkout and order status | Implemented locally (T-15); no live hostname yet |
| `affiliate.bukalaris.com` | Separate affiliate portal/login/account role; host root rewrites to `/affiliate/…`, not seller admin | ADR-0008, PR-28, ADR-0015, UX-19; implemented locally (T-70, T-110); DNS/TLS UNVERIFIED |
| `buyer.bukalaris.com` | Separate Buyer account portal; `/buyer/…`; platform-level buyer identity under ADR-0010 and PR-7 | User decision, 2026-10-27; host dispatch in T-70, portal pages Planned (T-58); DNS/TLS UNVERIFIED |
| `logs.bukalaris.com` | Public product Update Log (release notes, what's new); read-only; rewrites to `/updates/…`. **Not** the internal Log System (`/admin/logs`, PR-11). Authored only in the Owner console on `owner.bukalaris.com` | User decision, 2026-10-27 ("if needed"); Planned (T-69); DNS/TLS UNVERIFIED |
| `<handle>.affiliate.bukalaris.com` | DEFERRED by D-29 (ADR-0015); host decided with T-55 (D-31). Earlier proposal: platform-owned affiliate storefront (`/a/<handle>/…`) | Deferred — PR-29, T-55 not scheduled; nested wildcard DNS/TLS UNVERIFIED |

Reserve `owner`, `app`, `checkout`, `affiliate`, `buyer`, `logs`,
`www`, `api`, `mail`, `status`, `docs`, `assets`, `cdn`, `cname` (the custom-domain
fallback CNAME target label, DOM-3 guardrail 1) and the retired `berkah` and `bos` from
seller claims and proposed affiliate handles. `owner` is the active Owner console host
label and is not claimable as a store slug or affiliate handle; `berkah` and `bos` are
retired/reserved-unused (interim names, never deployed, kept reserved so nobody can claim
them); `logs` is reserved for the Update Log. `admin`, `seller`, `login`, `panduan`,
`bantuan` and `changelog` are reserved because such a store address could pass for
Bukalaris itself (`RESERVED_LOOKALIKE_LABEL_LIST`; refused by the application, not yet by
the database check). Reserve each new platform label before use.
Exact platform hosts are matched before affiliate/store subdomain resolution.
Proposal: Redirect `www.bukalaris.com` to the apex for public GET/HEAD only.
No host in this table is claimed to be registered, provisioned or live.

The Owner console, Seller Admin, Affiliate portal, Buyer account portal and checkout
cookies are Secure, HttpOnly and host-only; do not set a parent-domain session
cookie on `.bukalaris.com`. Buyer, seller-admin, Owner console and affiliate-portal
surfaces use separate cookie scopes and session audiences with server-side access
policy, never a shared session. A buyer session must never grant any admin
capability. Storefronts must not receive these portal/admin sessions. Allowlisted
CORS is not authorization; exact-origin and CSRF checks apply to
cookie-authenticated writes. Admin/portal surfaces and checkout are noindex;
authenticated responses are private/no-store. Session, CSRF and capability
cookies follow DOM-6 (`__Host-` prefix, per-surface names); which paths each host
serves is DOM-5.

The Update Log host (`logs`) is public and read-only: no login, session or
session audience; no session or authentication cookie; no personal data. It
serves only `GET`/`HEAD`; writes, `/checkout*` and every `/api/…` path except the
infrastructure probes are not served there (DOM-5). Content is platform-owned
published entries. It needs its own proxy profile (T-69): a static CSP without a
per-request nonce, no per-request cookie (no request-id cookie) and stable
validators, because the current proxy's nonce CSP and request-id cookie would
prevent shared caching. Freshness after publish or unpublish comes from
time-based staleness, or from the authenticated internal handler HTTP-30, never
from a public or cookie-authenticated route. UNVERIFIED until implemented.
Authoring requires the Owner console on `owner`.
Indexing policy is a product decision, not asserted here. This host is unrelated
to the Log System: it never exposes `system_log` or operator telemetry.

### Proposed affiliate and buyer namespaces and one-app dispatch

- Status: ADR-0008 and ADR-0010 accepted 2026-10-28 (D-20); host dispatch implemented locally by T-70, the rest proposed — [ADR-0008](adr/ADR-0008-platform-architecture-and-routing.md),
  ADR-0010, PR-7, TD-7, T-51, T-54 and T-55; not evidence of implemented hosts.
- Normalize store slugs and affiliate handles to lowercase ASCII DNS labels
  (letters/digits with internal hyphens; no dots, leading/trailing hyphens or
  empty labels), maximum 63 characters. Enforce case-insensitive uniqueness
  atomically within each namespace. Check existing claims before reserving or
  activating a new label; a conflict requires owner-approved migration, never
  silent reassignment.
- Store and affiliate namespaces are distinct: the same normalized text can
  identify `<slug>.bukalaris.id` (D-28 / ADR-0014) and a future affiliate storefront handle without
  ambiguity. An affiliate handle cannot claim a seller host or platform host.
  Seller custom-domain bindings cannot claim the platform-controlled affiliate
  subtree. Affiliate custom domains are not specified.
- `apps/web/src/proxy.ts` remains the single proxy (no second middleware).
  Exact platform hosts (`owner`, `app`, `affiliate`, `buyer`, `logs`, `checkout` and
  other platform reservations) precede the one-label affiliate subtree, then the
  one-label seller subtree/verified custom-domain lookup. `berkah` and `bos` remain
  unused reserved labels.
  Derive and overwrite
  internal routing headers; never trust browser-supplied store/affiliate scope.
  Unknown hosts, malformed nested labels and inactive bindings fail closed.
- Rewrite the Owner console (`owner`) to `/admin`, Seller Admin (`app`) to `/seller`,
  the affiliate portal to `/affiliate`, the buyer portal to `/buyer`, the
  affiliate storefront to `/a/<handle>` and seller storefronts to `/s/<store>`
  without double prefixes. Route groups do not appear in URLs. Buyer identity
  behavior belongs to ADR-0010 and PR-7, not this routing specification.
  Keep `/checkout`, `/checkout/…`, `/api` and `/api/…` un-rewritten (never
  surface-prefixed) on every surface. Whether such a path is served at all on a given
  host is decided by DOM-5 (implemented locally by T-70, extended for two roots
  and store-host checkout by T-102 and T-103): checkout runs on the store host for
  native storefronts and on `checkout.bukalaris.com` for PR-16 independent-storefront
  hand-offs, with a per-host `/api` allowlist and 404 elsewhere. Platform auth/recovery routes
  retain their intended surface. A host guard can refuse an invalid origin but
  cannot redirect an API/checkout write into storefront content.
- Affiliate product actions hand off to the selected seller's checkout at the
  configured platform origin; one store per order (TD-5), with attribution
  carried but no buyer identity or login authority in a referral selector.
  A multi-seller cart/split checkout remains deferred pending BILL-3.
- Affiliate and buyer portal cookies follow the separate host-only scopes and
  session audiences above, with independent server-side role checks.
  Portal/authenticated responses are noindex and private/no-store. Neither
  seller nor affiliate storefront receives an admin/portal session through
  a parent-domain cookie. Public affiliate storefront reads expose approved
  profile/catalog data only, never buyer PII.
- The `logs` host rewrites to `/updates` (read-only route group
  `(update-log)/updates/…`), serves only `GET`/`HEAD`, and 404s `/checkout*` and
  every `/api/…` path except the probes (DOM-5). T-51 documents this group without
  scaffolding it; T-69 owns its proxy profile.
- Existing DOM-1 through DOM-6 rules, primary-host safety and custom-domain
  ownership/TLS gates remain in force. T-51 moves existing entries without
  activating proposed hosts; T-70 activates exact-host dispatch, DOM-5 and DOM-6;
  feature changes supply host/header/origin and cross-store isolation evidence.
  Production DNS, TLS, nested wildcard support and deployed cookie/proxy
  configuration remain **UNVERIFIED**.


## DOM-5 — Host × path matrix and link origins

Implementation 2026-11-16 (T-102, local only): `resolveHostSurface` and `dispatchHostPath` (`packages/db/src/platform/host.ts`) take the platform root and the store root (`hostRootsFromEnv`: `PLATFORM_ROOT_DOMAIN`, `STORE_ROOT_DOMAIN`; an unset one falls back to the other, then to `localhost`, so one root keeps every row below). With two roots: platform hosts match only on the platform root; `<label>.<store root>` is a store only for a claimable label, and a platform or reserved label there (`owner.`, `app.`, `cname.`, ...) is a 404; a store slug on the platform root is a 404; the store-root apex and `www.<store root>` answer `GET`/`HEAD` with a `308` to the platform apex and 404 otherwise. The auth surface (`apps/web/src/lib/auth.ts`) and the cart CSRF audience (`apps/web/src/lib/auth-csrf.ts`, `<slug>.<store root>`) use the same roots. One-host path mode needs a local platform root. Evidence: `packages/db/test/host.test.ts` "T-102 two root domains", `apps/web/e2e/host-mode-two-root.spec.ts`, `docs/tracks/t102-two-roots.md`.

Implementation 2026-11-16 (T-103, local only): the Store column serves `/checkout`, `/checkout/confirmation`, `/checkout/r/<token>`, `/checkout/h/invalid`, `/o/<token>` (any method) and `/r/<token>` (`GET`) and names its store to the application (`x-bl-host-store`); the application serves only that store on those paths (`hostStoreScope`, `servesStore`, `checkoutCart` in `apps/web/src/lib/storefront.ts`). The PR-16 hand-off `/checkout/h/<code>` and `/feeds` stay 404 on the store host. The hosted checkout host keeps the hand-off and reads only a handed-off cart. Store-owned links come from one function, `storeLinks` (`packages/db/src/platform/host.ts`): verified primary custom domain (`primaryStoreLinks`, T-15), else `<slug>.<store root>`, else one-host path mode on plain `localhost`; it never reads a request host. Feed downloads stay on the Seller host (`APP_ORIGIN`). Evidence: `packages/db/test/host.test.ts` "T-103 …", `apps/web/e2e/host-mode-two-root.spec.ts`, `docs/tracks/t103-store-host-checkout.md`.

Amendment 2026-11-14 (D-28, ADR-0014 decisions 2, 5 and 7): the Storefront column becomes hosts on the store root `bukalaris.id` and verified custom domains, and gains `/checkout`, the confirmation and `/o/<token>` for its own store; platform columns stay on the platform root. Storefront, landing-page, feed, order-status and recovery links use the store's primary host; seller, operator, buyer-portal, affiliate-portal and account links use the platform host. The matrix below is the implementation (T-70, with the T-102 and T-103 changes noted above and in the Store column).

- Owner: Bukalaris platform owner
- Status: Proposed as a product contract; **implemented locally 2026-10-28 by T-70**
  (`packages/db/src/platform/host.ts` `dispatchHostPath`, `apps/web/src/proxy.ts`; golden
  table `packages/db/test/host.test.ts`; live-server checks `apps/web/e2e/host-mode.spec.ts`).
  Apex path mode (`/admin`, `/seller`, `/s/<store>`, `/checkout` on one host) now exists only
  on plain `localhost` with a local `STORE_ROOT_DOMAIN`; any other root domain answers 404
  for those prefixes on the apex. `/r/<token>` (HTTP-27) is served on the apex since T-52
  (`apps/web/src/app/(public-services)/r/[token]/route.ts`), and the `www` redirect runs
  through `/api/internal/www-redirect` (HTTP-33, T-82). Independently of this table, the
  proxy answers `421` when the first `x-forwarded-host` value names another surface than
  `Host` (a misdirected internal render; D-25, T-82); it only refuses, never routes. Not
  covered yet: the `/report` and Compliance rows serve no route (404 or Next's own 404
  until SF-13 and HTTP-20 exist), the custom-domain column asks the T-15 resolver (a host
  no store is served on is 404), the Update Log host rewrites to `/updates` which has no route
  until T-69. Nothing is deployed; DNS and TLS are UNVERIFIED.
- Source: ADR-0008 sections 2 and 3; SEC-3, SEC-9, SEC-13; DOM-1, DOM-3, DOM-4.
- Contract: the table is the single answer to "does this host serve this path".
  A cell is `pass` (served as written, never surface-prefixed), `→ /x` (rewritten
  to that internal prefix; a request already carrying its surface's prefix is not
  double-prefixed), `308` (redirect) or `404` (not found, indistinguishable from
  an unknown route and with no store or account lookup). A surface's explicit
  prefix (`/admin`, `/seller`, `/affiliate`, `/buyer`, `/updates`, `/a`, `/s`) is
  served only on its own host and is 404 on every other host, the apex included.
  Unknown, inactive and reserved-but-unserved hosts (`www`, `api`, `mail`,
  `status`, `docs`, `assets`, `cdn`, `cname`, `berkah`, `bos`, and the look-alike names
  `admin`, `seller`, `login`, `panduan`, `bantuan`, `changelog`) return 404 for
  everything except the probes; `www` redirects `GET`/`HEAD` to the apex.
- Acceptance: T-70 ships a golden table of host × path × method derived from
  this section and a negative case for every `404` cell of a privileged or
  checkout path (ADR-0008 section 7); a change to this table and to that golden
  file land together.

Columns: Apex = `bukalaris.com`; Owner = `owner`; Seller = `app`; Checkout =
`checkout`; Aff = `affiliate`; Buyer = `buyer`; Logs = `logs`; AffStore =
`<handle>.affiliate`; Store = `<store-slug>` or a verified custom host.

| Path as requested (ARCH-5 id) | Apex | Owner | Seller | Checkout | Aff | Buyer | Logs | AffStore | Store |
|---|---|---|---|---|---|---|---|---|---|
| `/` | pass (WEB-01) | → `/admin` | → `/seller` | 404 | → `/affiliate` | → `/buyer` | → `/updates` | → `/a/<handle>` | → `/s/<store>` |
| `/robots.txt`, `/sitemap.xml` (HTTP-58, HTTP-59; store: HTTP-45, HTTP-46) | pass (`GET`/`HEAD`) | 404 | 404 | 404 | 404 | 404 | 404 | → `/a/<handle>/…` | → `/s/<store>/…` |
| `/login` (AU-01) | 404 | pass (operator instance) | pass (seller instance) | 404 | → `/affiliate/login` (AF-09) | → `/buyer/login` (BA-04) | 404 | 404 | 404 |
| `/account/*` (AU-02, AU-05) | 404 | pass | pass | 404 | 404 | 404 | 404 | 404 | 404 |
| `/invite/[token]` (AU-04) | 404 | 404 | pass | 404 | 404 | 404 | 404 | 404 | 404 |
| `/o/[token]` (SF-11) | 404 | 404 | 308 → Checkout origin (`GET`/`HEAD`; only for links mailed before T-70, until their 30-day lifetime ends, then 404) | pass | 404 | 404 | 404 | 404 | pass (T-103; only this store's orders, another store's link is the invalid-link 404) |
| `/feeds/[token]/*` (HTTP-15) | 404 | 404 | pass | 404 | 404 | 404 | 404 | 404 | 404 |
| `/dev/outbox` (OPS-01) | 404 | pass only when `DEV_OUTBOX=1`, never in production | 404 | 404 | 404 | 404 | 404 | 404 | 404 |
| `/api/auth/*` (HTTP-01) | 404 | pass (operator instance) | pass (seller instance) | 404 | pass (affiliate instance) | pass (buyer instance) | 404 | 404 | 404 |
| `/api/health`, `/api/ready` (HTTP-02, HTTP-03) | pass | pass | pass | pass | pass | pass | pass | pass | pass (also on unknown and internal hosts; no data) |
| `/api/signals` (HTTP-04) | 404 | 404 | 404 | pass | 404 | 404 | 404 | 404 | pass |
| `/api/visits` (HTTP-40) | 404 | 404 | 404 | pass | 404 | 404 | 404 | 404 | pass |
| `/api/storefront/v1/*` (HTTP-05 to HTTP-11) | 404 | 404 | pass | 404 | 404 | 404 | 404 | 404 | 404 |
| `/api/payments/autolaris/callback` (HTTP-17), `/api/shipping/mengantar/webhook` (HTTP-26) | pass (`POST` only) | 404 | 404 | 404 | 404 | 404 | 404 | 404 | 404 |
| `/api/public/reports` (HTTP-20; 404 until the Compliance center is activated) | pass | 404 | 404 | 404 | 404 | 404 | 404 | 404 | 404 |
| `/api/internal/*` (HTTP-30) | 404 | 404 | 404 | 404 | 404 | 404 | 404 | 404 | 404 (served only on the internal service host, which no public router targets) |
| `/checkout`, `/checkout/confirmation`, `/checkout/r/*` (SF-07, SF-08, HTTP-32) | 404 | 404 | 404 | pass (the hosted checkout reads only a cart that arrived through HTTP-12; HTTP-32 always lands on SF-10) | 404 | 404 | 404 | 404 | pass (T-103; only this store: a `?store=`, order or recovery link of another store is refused) |
| `/checkout/h/[code]` (HTTP-12, PR-16 hand-off) | 404 | 404 | 404 | pass | 404 | 404 | 404 | 404 | 404 (`/checkout/h/invalid`, SF-10, passes) |
| `/r/[token]` (HTTP-27) | pass (`GET` only) | 404 | 404 | 404 | 404 | 404 | 404 | 404 | pass (`GET` only, C-D1, RL-CLICK; only this store's links, another store's link is the unknown-link 404 with no click) |
| `/report` (SF-13; 404 until activation) | pass | 404 | 404 | 404 | 404 | 404 | 404 | 404 | 404 |
| `/admin/*` | 404 | pass | 404 | 404 | 404 | 404 | 404 | 404 | 404 |
| `/seller/*` | 404 | 404 | pass | 404 | 404 | 404 | 404 | 404 | 404 |
| `/affiliate/*` | 404 | 404 | 404 | 404 | pass | 404 | 404 | 404 | 404 |
| `/buyer/*` | 404 | 404 | 404 | 404 | 404 | pass | 404 | 404 | 404 |
| `/updates/*` | 404 | 404 | 404 | 404 | 404 | 404 | pass (`GET`/`HEAD`) | 404 | 404 |
| `/a/*` | 404 | 404 | 404 | 404 | 404 | 404 | 404 | pass | 404 |
| `/s/<store>/*` | 404 | 404 | 404 | 404 | 404 | 404 | 404 | 404 | `308` strip when the prefix names this host's store (`GET`/`HEAD`), 404 for another store |
| any other path | 404 | surface 404 | surface 404 | 404 | surface 404 | surface 404 | surface 404 | surface 404 | storefront 404 |

Rules that apply to every cell:

- Framework static assets (`/_next/*` and the existing static exclusions) pass on
  every host. `robots` and indexing follow the surface: Owner, Seller, Checkout,
  Aff and Buyer are noindex.
- Only `Logs` and `AffStore` are `GET`/`HEAD` only (other methods are refused,
  not rewritten); `/r/[token]` is `GET` only; the two provider endpoints are
  `POST` only.
- `/api/auth/*` selects the auth instance, cookie name and session audience from
  the host's surface, never from a header, query or body value a browser sends.
- Seller-chosen third-party scripts (pixels) run only on `Store` and `Checkout`
  pages, never on an origin that carries an Owner, Seller, Aff or Buyer session,
  and not on `/o/`. Because `Checkout` hosts pixels it carries no portal or admin
  session either (it sets only the cart capability cookies of DOM-6).
- Apex path mode retirement: one-host path mode (`/admin`, `/seller`,
  `/s/<store>`, `/checkout` on one host) exists for local development, tests
  and the M1 single-host deployment. T-70 retires it for every deployment where
  `NODE_ENV=production` and the platform root (`PLATFORM_ROOT_DOMAIN`, else
  `STORE_ROOT_DOMAIN`) is not a local domain: the apex
  then answers 404 for those prefixes. Local development keeps path mode on
  `localhost`; host mode is exercised on `*.localhost` (T-70, T-102, T-103 evidence).
  Both `PLATFORM_ROOT_DOMAIN` and `STORE_ROOT_DOMAIN` are configured in `DEPLOY-COOLIFY.md`.
- A request whose path store and host store differ, or whose host is a store
  label that is also reserved, never reaches a store lookup (ADR-0008 section 3).

### Base origin by link type

No link is built from the request's own origin or from one shared auth URL. T-70
replaces the single `BETTER_AUTH_URL` with the per-surface origins below
(DEPLOY-COOLIFY planned variables); a link built for the wrong surface is a 404
under the matrix above.

| Link or URL | Base origin | Setting |
|---|---|---|
| Owner console links, operator recovery links | Owner console origin | `OWNER_ORIGIN` |
| Seller Admin links, member invitations (`/invite/…`), seller recovery links, catalog feed URLs (`/feeds/…`) | Seller Admin origin | `APP_ORIGIN` |
| Buyer order-status links (`/o/…`) in e-mails and notifications, abandoned-checkout recovery links (`/checkout/r/…`) | The store's primary origin from `primaryStoreLinks` (`platform/custom-host.ts`) | derived per store |
| Checkout handoff (`/checkout/h/…`) for an independent storefront (PR-16) | Checkout origin (absolute URL, never relative) | `CHECKOUT_ORIGIN` |
| `/checkout?store=` from a storefront cart or landing page | Relative: the store's own host (T-103) | — |
| Storefront pages, canonical, sitemap, feed item links, referral redirects, product URL preview in Seller Admin | The store's primary origin from `primaryStoreLinks` (`platform/custom-host.ts`), in web pages `storefrontHome` / `storefrontUrl` (`lib/storefront.ts`) (DOM-3), never `storeLinks` alone, a request host or `BETTER_AUTH_URL` | derived per store |
| Store affiliate links (`/r/<token>`, C-D1) | The store's primary origin (`primaryStoreLinks`) | derived per store |
| Provider callbacks (HTTP-17, HTTP-26), public report intake; cross-store referral links (deferred) | Platform origin (apex) | `PLATFORM_ORIGIN` |
| Affiliate portal links and affiliate recovery | Affiliate portal origin | `AFFILIATE_ORIGIN` |
| Affiliate storefront | `https://<handle>.<AFFILIATE_ROOT_DOMAIN>` | `AFFILIATE_ROOT_DOMAIN` |
| Buyer portal links and buyer proof links | Buyer portal origin | `BUYER_ORIGIN` |
| Update Log permalinks and `feed.json` | Update Log origin | `LOGS_ORIGIN` |

## DOM-6 — Cookie and origin rules

Amendment 2026-11-14 (D-28, ADR-0014 decision 6): no cookie is set on `.bukalaris.id` or `.bukalaris.com`; storefronts are cross-site to every platform surface; `includeSubDomains` on `bukalaris.id` covers storefronts only and a custom domain gets HSTS on its own host without it (T-94: `HSTS_MAX_AGE` and, as a separate decision, `HSTS_INCLUDE_SUBDOMAINS`).

- Owner: Bukalaris platform owner
- Status: Proposed as a product contract; **implemented locally 2026-10-28 by T-70** for the
  Owner, Seller, Affiliate and Buyer session cookies, the store-switch preference, store carts
  and the post-checkout cart (`surfaceCookieNames` in `host.ts`, one Better Auth instance per
  surface in `apps/web/src/lib/auth.ts`). Over plain HTTP in development and tests the names
  are unprefixed (`bl_owner`, …) as the contract allows; production uses `__Host-`. Browser
  behaviour of `__Host-` cookies on deployed hosts is UNVERIFIED (the e2e server is a
  production build over `http://*.localhost`, where Chrome accepted them). Session-bound
  CSRF tokens are built (T-82, accepted locally 2026-11-05, commit `cc151b0`; D-20 item 4
  required them before any non-local exposure): a token is an HMAC bound to the surface,
  its exact origin and the session, a pending MFA challenge or a store cart
  (`apps/web/src/lib/auth-csrf-token.mts`), sent in a form field or header, never in a URL.
  Cookie-authenticated writes to `/api/auth/*` keep Better Auth's trusted-origin check, the
  exact-`Origin` match, the `Sec-Fetch-Site: cross-site` refusal and the refusal of a cookie
  request without `Origin`, and also need the `x-bl-csrf` token once a session or MFA
  challenge exists; `GET /api/auth/csrf-token` issues it (`api/auth/[...all]/route.ts`).
  Portal server actions check the session-bound token (`_csrf` form field or a bound
  argument), and cart, landing-page and checkout actions the cart-bound one
  (`requirePortalCsrf`, `requireCartCsrf` in `apps/web/src/lib/auth-csrf.ts`), on top of
  Next's own Origin/Host check; T-97 keeps the idempotent duplicate checkout submit.
  Nothing is exposed beyond local hosts. The
  legacy-cookie read for open carts is not built because nothing is deployed.
- Source: ADR-0008 section 1; SEC-9; IAM-14.
- Contract:
  - Every session, CSRF and capability cookie uses the `__Host-` prefix: `Secure`,
    `Path=/`, **no `Domain` attribute**, `HttpOnly` for sessions. Names are per
    surface and a server reads only its own surface's names and ignores any
    other cookie: Owner console `__Host-bl_owner`; Seller Admin `__Host-bl_seller`
    and the store-switch preference `__Host-bl_store`; Affiliate portal
    `__Host-bl_aff`; Buyer portal `__Host-bl_buyer`; store cart
    `__Host-bl_cart_<storeId>`; post-checkout cart `__Host-bl_order_cart`; referral
    click continuity `__Host-bl_click` (`SameSite=Lax`, set only on a top-level
    `GET` navigation, ADR-0009). The Update Log host sets none.
  - Cookie tossing: scripts that run on a storefront subdomain (seller pixels,
    themes) can write `Domain=.bukalaris.com` cookies that every sibling host
    receives. A cookie carrying a `Domain` attribute can never satisfy the
    `__Host-` prefix, so a tossed value cannot replace a session, CSRF or cart
    cookie, and the server ignores non-prefixed names.
  - CSRF tokens are not cookie-only: each is bound to the session (a keyed MAC of
    the session id) and sent in a header or form field, and every
    cookie-authenticated write also passes an exact `Origin` check and rejects
    `Sec-Fetch-Site: cross-site`. A tossed cookie cannot supply both halves.
  - Local development and `*.localhost` tests over plain HTTP may use unprefixed
    names when `NODE_ENV` is not `production`; production never accepts them.
  - Cookie renames are a T-70 behaviour change: a legacy name is read once to
    carry an open cart across, then the new name is set and the old one is never
    written again.
- Residual risk: the `__Host-` prefix blocks tossing but all hosts under one
  registrable domain stay the same site, so `SameSite` does not separate a
  storefront script from the consoles. **OPEN:** whether seller and affiliate
  storefronts move to a separate registrable domain. Decided 2026-11-14 (D-28,
  ADR-0014): storefronts on `bukalaris.id`, platform on `bukalaris.com`; host
  dispatch reads the two roots since T-102. The controls above stay regardless.
