# Bukalaris Observability and Rate Limiting

Telemetry answers operator decisions; it does not replace audit records or
authorize a user. External sink/vendor and retention duration are still
Unknown; the limits and the diagnostic sink that exist on `main` are listed in
"Implemented" below, everything else in this document is a proposal.

## Implemented on `main` (re-checked 2026-12-01)

> **Direction change (D-27, D-28, 2026-11-14, ADR-0013, ADR-0014):** implemented locally on `main` (T-103, T-105, T-115). Shipment booking for `seller_owned` stores runs per store on the store's own Mengantar key, and an unknown outcome blocks rebooking until a person releases or links it (ADR-0013 decisions 29 and 30; T-105); checkout and cart limits apply on the store host, where checkout is served (T-103). See also the D-33/T-104..T-115 rate-limit rows below.

Re-checked against the code on 2026-11-16 (T-122): the sign-in, checkout and feed rows and the paths were corrected, and the other abuse limits were added as one row.

| Control | Implementation | Numbers | Proof |
|---|---|---|---|
| Correlation id | `apps/web/src/proxy.ts` mints `x-request-id` (UUID) per request, sets it on the response and in cookie `bl_rid` (5 min, readable by the client error boundary); an inbound id is kept only with `TRUST_PROXY_REQUEST_ID=1` and shape `^[A-Za-z0-9_-]{8,64}$` (`lib/request-id.ts`). Never identity or authorization | — | `e2e/ops.spec.ts` ("every response carries a request id"), `e2e/security-headers.spec.ts` (trust flag) |
| Structured logs | `apps/web/src/lib/log.ts` `log()`/`emit()`: one JSON line per event on stdout from an allowlist (`LOG_FIELD_ALLOWLIST`, `scrubText` in `packages/db/src/ops/ops.ts`); fields `level, time, msg, request_id, module, operation, page_id, store_id, code, env (APP_ENV), release (RELEASE_REVISION/SOURCE_COMMIT)`. `instrumentation.ts` `onRequestError` reports every uncaught server error with route template and method only. Business lines (T-152, OBS-2): the checkout submit writes one `info` line `checkout.submit` per submit with `outcome` (`created`, `replayed` or `rejected`), the internal `order_id` when an order exists and the rejection's error `code` (`store_unavailable` when the store no longer resolves); an unexpected failure is only the `onRequestError` line with the same request id. The AutoLaris callback and the Mengantar webhook log every refusal (413 and 429 included, T-154 review) at `warn`, an AutoLaris configuration fault at `error` | sink timeout 2 s, non-fatal | `test/ops.test.ts` ("drops forbidden keys and scrubs free text", "caps text, defaults unknown levels/modules", "keeps structured identifiers verbatim"); the `checkout.submit` lines of an e2e run (`BUILD-LOG.md`, T-152) |
| Diagnostic sink (OBS-5) | `system_log` table (`schema-ops.ts`) receives `warn`/`error`/`fatal` events via `recordLogEvent`; worker/cleanup log to stdout only. Backpressure (T-153): `SinkThrottle` keeps at most 20 events a minute per key (level, module, operation, code) in each web process; later ones reach stdout only and the next stored event of the key carries `suppressed`, so a flood of unauthenticated webhook refusals is not one database write each. Skipped events are carried into the next minute only, so under a flood the sink is a lower bound; readers count events with `LOGGED_EVENTS` (each row plus its `suppressed`) | 20 per key per minute per process; at most 500 keys held at once | `test/ops.test.ts`, `e2e/ops.spec.ts` (DB-outage event visible after recovery; "sink bound": 50 refused webhook calls write at most 40 rows) |
| Log System query | `listSystemLogs`/`getSystemLog` (`ops/ops.ts`) behind `logs.read` (`operator_grant`); filters level, module, request id, store id, from/to; cursor `(time desc, id desc)`; every list/detail read writes an `audit_log` row (`logs.list`, `logs.read`); detail returns up to 50 related events by request id and the `MODULE_MAP` page mapping or null | default range 1 h, max 24 h; page 50, max 200 | `test/ops.test.ts` ("denies operators without logs.read and sellers entirely", "lists with filters, pages by cursor, and audits every read") |
| Sign-in / recovery limits | Better Auth built-in limiter rules (`lib/auth.ts`, active in production builds), counted since T-83 on the shared Postgres `rate_limit` table through `rateLimit.customStorage` = `authRateLimitStorage` (`packages/db/src/platform/rate-limit.ts`, D-26): one budget per surface across processes and restarts, key holds a keyed fingerprint of client IP and path (purpose `rate.auth_client`, T-132, D-62), never the plain IP; counter failure → 429 with a one-window retry | `/sign-in*` 3 per 10 s per IP; password-reset request 3 per 60 s | 429 observed (BUILD-LOG 2026-10-06); `docs/tracks/accounts.md`; `test/auth-rate-limit.test.ts`, `e2e/host-mode-t83-rate-limit.spec.ts` (two servers share one budget) |
| Checkout and cart limits | Postgres fixed-window counters in `rate_limit` (`hit` in `packages/db/src/platform/rate-limit.ts`; `enforceLimits`, `LIMITS` in `packages/db/src/seller/commerce/checkout.ts`); IP from the one header `CLIENT_IP_HEADER` selects (default the last `x-forwarded-for` hop, else `x-real-ip`; `cf-connecting-ip` behind Cloudflare; `packages/db/src/platform/client-ip.ts`, `lib/storefront.ts` `clientIp`, D-23), dimension skipped when absent; the per-phone key is a keyed fingerprint since T-57 and the per-IP key since T-132 (D-62); retryable Indonesian message with seconds to wait | order submit: 60 / 10 min per IP, 5 / min per cart, 10 / 10 min per phone; cart add/update: 300 / 10 min per IP, 60 / 10 min per cart; cart cap 30 distinct variants, qty ≤ 99 per line | `test/checkout2.test.ts` ("abuse controls"), `e2e/checkout2.spec.ts` ("order submission is rate limited per cart") |
| Browser funnel endpoint | `POST /api/signals` | 600 / 10 min per IP, body ≤ 8 KB | `test/signals.test.ts`, `e2e/signals.spec.ts` |
| Store visit counters (T-180) | `POST /api/visits`; over the limit the step is not counted and the answer stays 204 | 600 / 10 min per IP, body ≤ 512 bytes | `test/t180-traffic.test.ts`, `e2e/t180-visits.spec.ts` |
| Storefront API v1 | RL-STOREFRONT-API on the shared counter (below); `Idempotency-Key` replay on createCart/addCartItem (`storefront_idempotency`, 24 h) | 429 + `Retry-After` | T-16/T-19, implemented locally 2026-12-14 |
| Catalog feeds (T-40) | `limitFeedFetch` (`packages/db/src/storefront/feeds.ts`) on the same `rate_limit` counter, key `feed:store:<id>`, counted only for a valid token; 429 + `Retry-After` | 60 fetches / store / hour; unknown tokens not counted | `test/feeds.test.ts` ("fetch budget is per store") |
| Other abuse limits (delivered locally 2026-10-28, commit `302cfa4`; updated 2026-12-01 for T-106) | On the same `rate_limit` counter: RL-CLICK (`affiliate/click.ts`; over the limit the buyer is redirected without a click), RL-CODE (`affiliate/referral.ts`; over the limit the typed code is ignored), RL-AUTOLARIS-CB (callback route, after the signature check; tightened in T-106), voucher redemption (limits in `promotions/checkout.ts`, applied in `seller/commerce/checkout.ts`; per-phone key fingerprinted), abandoned-checkout capture and resume (`seller/commerce/abandoned.ts`), step-up attempts (`ledger/stepup.ts`, failed attempts only). Counted elsewhere: RL-ACCT-SEARCH from the search's audit rows (`ops/accounts-governance-accounts.ts`), RL-ISSUE from the stored reports (`ops/console-issues.ts`), RL-PARTNER-MENGANTAR as the token bucket row `partner:mengantar` (`shipping/mengantar/partner.ts`) | RL-CLICK 120 / 10 min per IP, 600 / 10 min per link; RL-CODE 10 invalid / 10 min per cart; RL-AUTOLARIS-CB 120 / min per IP, 10 / 10 min per signed reference (T-106); voucher 20 / 10 min per IP, 10 / 10 min per phone; capture 60 / 10 min per cart, 300 / 10 min per IP; resume 60 / 10 min per IP; step-up 5 / 15 min per user, 20 / 15 min per store; RL-ACCT-SEARCH 30 / 10 min per staff member; RL-ISSUE 3 / min and 10 / hour per staff member; Partner budget 60 per minute | `test/t52-click.test.ts`, `test/t52-checkout.test.ts`, `test/t46-promotions.test.ts`, `test/t45-abandoned.test.ts`, `test/review-wave3.test.ts` (step-up), `test/t63-accounts.test.ts`, `test/t62-issues.test.ts`, `test/t48-fix.test.ts`, `e2e/t106.spec.ts` (RL-AUTOLARIS-CB 429) |
| Shipment booking (T-39) | outbox jobs `shipment.book`/`shipment.track` (`fulfillment.ts`); one shipment per order (unique), one job per attempt; provider writes serialised per platform account with `pg_advisory_xact_lock`; only 409/429 retry a write, timeouts/5xx fail closed | tracking polls 15 min doubling to 6 h, max 60 per shipment; manual refresh max 50 | `test/fulfillment.test.ts` |
| Outbox and jobs (OBS-3) | `job` rows with `attempts`, `next_attempt_at`, `last_error` (sanitized by `sanitizeError`); worker logs one JSON `job` outcome per claim | lease 60 s, 10 attempts with exponential backoff, payload ≤ 4 KB | `test/jobs.test.ts` |
| Cleanup | `cleanup.ts`: idle open carts, counters older than a day, signal click context older than 30 days; buyer-data retention redaction only when `BUYER_DATA_RETENTION_DAYS` is set (off by default, T-43) | `CART_IDLE_HOURS` default 168; retention max 1000 orders per run | `test/checkout2.test.ts`, `test/signals.test.ts`, `test/privacy.test.ts` |
| Readiness | `GET /api/ready` one `select 1` with 2 s timeout → 503; `GET /api/health` liveness without DB | — | `e2e/ops.spec.ts`, `scripts/verify-docker.sh` |

Not implemented: metrics/traces, external sink or alerting, configured retention
periods (the retention jobs `JOB-27`..`JOB-32` exist locally in `ops/jobs/retention.ts`
from T-74 and stay OFF until Q-11 periods are decided), stale/partial source states in the viewer
(same-DB sink, no ingestion delay), a log line for the terminal payment and
shipment outcomes (the order status history records each transition durably, and the
worker logs one line per job claim without the business outcome; T-152 covers the
checkout submit only), per-store
framing allowances. Mengantar booking is serialised (see "Shipment booking"
above) but only exercised against the fake adapter; the provider's concurrency
rule is unverified until an approved write test.

| ID | Owner | Operator question | Required terminal signal |
|---|---|---|---|
| OBS-1 | Bukalaris operations owner | Can sellers publish and buyers browse the intended store? | Host resolution and publish outcome, safe tenant identifier |
| OBS-2 | Bukalaris operations owner | Is checkout/payment/shipping completing for buyers? | One terminal checkout/payment/shipment outcome with correlation |
| OBS-3 | Bukalaris operations owner | Is a provider failure/retry causing duplicate money or booking work? | Idempotency outcome, provider stage, retry/age metric |
| OBS-4 | Bukalaris security owner | Is tenant isolation or privileged access failing? | Security/audit outcome; no sensitive payload |

## Signal contract

> **Direction change (D-27, D-30, 2026-11-14, ADR-0013, ADR-0016):** implemented locally on `main` (T-104 to T-106, T-112, T-115). Two additions to the "never contain" list below: (1) A seller's Mengantar key, Mengantar Webhook Secret or AutoLaris key — the Mengantar key travels in the URL path of every call, so the provider client strips the raw and the URL-encoded key from every error, log entry and trace before it leaves the function; an audit entry holds the key fingerprint, never the key. (2) Digital access links and access notes never appear in logs. The contract below is otherwise unchanged.

Metrics use bounded operation/outcome/provider/environment labels only. Logs and
traces may contain an internal tenant/order correlation reference only under
restricted access and approved retention; they never contain credentials,
cookies, tokens, raw payment/provider payloads, address bodies, or arbitrary
user input. Inbound trace/baggage values are untrusted and are never identity.

## Initial rate-limit policy

> **Direction change (D-27, 2026-11-14, ADR-0013):** implemented locally on `main` (T-105, T-106, T-115; fake adapters). In the "Mengantar order booking" row the queue is per store on the store's own key: one booking at a time per store, a claimed order cannot be booked twice, and a timeout, dropped connection, provider 5xx or unreadable success is an unknown outcome that blocks every further attempt until a person resolves it. In the "Provider webhook/job" row a payment callback is evidence only and never changes state, and the per-store Mengantar webhook (`HTTP-26`, T-115) verifies the store's sealed secret and triggers a tracking read.

| Operation | Key hierarchy | Policy | On `main` |
|---|---|---|---|
| Login/recovery | Trusted network + identity candidate + account | Numeric limit requires threat/capacity evidence; shared store, RL-LOGIN below | Better Auth defaults (3/10 s sign-in, 3/60 s reset, two-factor 3/10 s) per surface + trusted client IP, on the shared Postgres counter since T-83 (D-26) |
| Seller mutation | Session identity + store + operation | Serialize/conflict-detect sensitive edits | No limiter; slug changes serialised with `pg_advisory_xact_lock(store_id)`, order transitions row-locked |
| Checkout/create payment | Cart/order idempotency + store + network | One logical attempt; bounded retries | Idempotency key + request hash per store; counters per IP/cart/phone (see "Implemented") |
| Provider webhook/job | Provider identity + event/reference | Verify then durable-deduplicate | Outbox `(kind, key)` unique; AutoLaris callback (`HTTP-17`, T-49/T-106): signature first, then `RL-AUTOLARIS-CB`, recorded as evidence for a verification pull (D-21); Mengantar store webhook (`HTTP-26`, T-115): store's sealed Webhook Secret first, then `RL-MENGANTAR-WH`, enqueues tracking read |
| Mengantar order booking | Store/provider queue | No unsafe parallel creation; follow verified provider rule | Outbox job per attempt; for `seller_owned` stores (T-105/T-115), per-store lock and unknown-outcome lock on the store's key (production switch in `SA-07`); for legacy platform accounts (T-39), per-account advisory lock and `MENGANTAR_WRITE_ENABLED=1` |

Before a pilot, run a safe synthetic success and expected-rejection journey to
prove terminal event, trace/log correlation, metric change, redaction, and
provider/job stage behavior at the configured sink.

## Rate-limit register (proposed, 2026-10-27)

> **Direction change (D-27, D-29, 2026-11-14, ADR-0013, ADR-0015):** implemented locally on `main` (T-104 to T-115). `RL-PARTNER-MENGANTAR` is unused for a `seller_owned` store, the only mode in the first release; outbound calls run on each store's own key. `RL-AUTOLARIS-CB` stands, with the callback as evidence only: the route resolves the store from the signed reference and settlement comes from a status check on that store's key. `RL-AFF-SIGNUP` (T-110) covers the one platform registration; per-store applications are limited by `RL-AFF-STORE-APPLY` (T-108), and affiliate bank-detail step-up by `RL-AFF-STEPUP` (T-110). Limits for provider checks and the other D-33 actions are in "Rate-limit register additions (D-33)" below.

Status: Active starting values (checked 2026-12-01; numbers remain configurable
after a pilot). Source: ADR-0009 §8, ADR-0010 §5, 12-SECURITY SEC-20/SEC-21;
audit of 2026-10-27 (SPV-19, OPS-12) and D-33. Implemented locally on `main`:
`RL-LOGIN` (IP dimension, T-83), `RL-AFF-SIGNUP` and `RL-AFF-STEPUP` (T-110), `RL-MFA-VERIFY` (T-128),
`RL-CLICK` and `RL-CODE` (T-52/T-103), `RL-ACCT-SEARCH` (T-63), `RL-ISSUE` (T-68),
`RL-FEED-CATALOG` (T-40), `RL-PARTNER-MENGANTAR` (legacy T-48), `RL-AUTOLARIS-CB`
(T-49/T-106: 120 / min per IP, 10 / 10 min per signed reference), `RL-MENGANTAR-WH`
(T-115), and every D-33 addition below (T-104..T-115).

**Shared limiter.** Every limit below uses one shared, DB-backed counter
(extending the existing `rate_limit` fixed-window table), so limits hold across
web replicas and the worker. The in-memory Better Auth limiter (per process,
reset on restart) is not accepted for login, recovery, OTP or sign-up: use the
auth library's database or custom storage option once verified against the
pinned version, or the same `rate_limit` table. Done for sign-in and recovery by
T-83 (D-26): Better Auth 1.7.7's `customStorage` on the `rate_limit` table. Keys
never hold a raw phone, email or IP: they use a keyed fingerprint (purpose key,
SEC-22).
Evaluate every dimension of the key hierarchy; the request is refused when any
one is exhausted. When the client IP is unavailable the request falls into a
tight shared `unknown-ip` bucket instead of skipping the dimension. If the
limiter store is unavailable, each bucket does what its class says: see "When
the counter store fails" below.

**Client-IP rule per deployment topology.** The source is chosen by
configuration, never inferred from request headers: (a) direct behind the
Coolify/Traefik proxy: the last hop appended by the trusted proxy in
`X-Forwarded-For` (current behaviour); (b) behind Cloudflare (recommended in 08):
`CF-Connecting-IP`, trusted only when the origin accepts traffic from Cloudflare
ranges alone (otherwise the header is attacker-controlled and is ignored). With
Cloudflare in front, per-IP limits otherwise collapse onto edge addresses. The
deployment document records the chosen topology and the trusted-proxy list.

| ID | Operation | Key hierarchy (coarse → fine) | Behaviour on refusal | Proposed starting value (OPEN) |
|---|---|---|---|---|
| RL-LOGIN | Sign-in and recovery request, all surfaces | IP → identity candidate (fingerprint) → account | 429 with `Retry-After`; uniform response | Better Auth defaults (3 / 10 s sign-in, 3 / 60 s reset); shared store implemented by T-83 (D-26): fixed window on `rate_limit`, key `auth:<surface>:<key id>.<hmac>`, a keyed fingerprint of `<ip>|<path>` since T-132 (D-62); counter failure → 429 with one-window retry. Identity-candidate and account dimensions remain proposed |
| RL-OTP-REQ | Buyer OTP or magic-link request and resend | Global provider budget → IP → destination (fingerprint) → destination per day | Uniform "if this contact exists…" response, nothing sent; circuit breaker when the provider budget is spent | per destination 3 / 10 min and 10 / day; per IP 20 / 10 min |
| RL-OTP-VERIFY | OTP or magic-link verification | Challenge (attempt count) → destination → IP | The challenge is invalidated after the attempt cap; account never locked | 5 attempts per challenge |
| RL-AFF-SIGNUP | Affiliate application (AF-11 `/affiliate/apply`) | IP → email fingerprint → day | 429; no account-existence hint | 5 / hour per IP, 3 / day per email (implemented locally, T-110) |
| RL-AFF-LOGIN | Affiliate sign-in and recovery | as RL-LOGIN on the affiliate audience | as RL-LOGIN | as RL-LOGIN |
| RL-CLICK | Referral click `GET /r/[token]` (HTTP-27) | IP → link token → affiliate → IP + link | **Redirect without capturing a click** (the buyer is never blocked) | per IP 120 / 10 min; per link 600 / 10 min |
| RL-CODE (not reached since D-113: the checkout takes no code) | Affiliate code resolution at checkout | IP → cart → store; invalid guesses counted separately | Same "unknown code" result and checkout continues (a code never fails checkout) | 10 invalid / 10 min per cart |
| RL-ACCT-SEARCH | Owner console account search (SA-23) | Staff → case → global | 429 "rate limited"; counted without query text | 30 / 10 min per staff |
| RL-ISSUE | "Lapor masalah" submit (SA-50) | Staff → page id | Refusal creates no record, text kept for retry | 10 / hour, burst 3 / min (UX-22) |
| RL-PUBLIC-REPORT | Public content report (SF-13, HTTP-20, Phase 2) | IP → target store/product → day, plus challenge | 429 or challenge; never an automatic takedown | OPEN until activation |
| RL-FEED-UPDATE | Public Update Log pages and `/feed.json` (UL-01, UL-02, HTTP-25) | IP | 429 + `Retry-After`; cached responses cost no DB | 120 / 10 min per IP |
| RL-FEED-CATALOG | Catalog feeds (T-40) | Store (valid token only) | 429 + `Retry-After` | 60 / store / hour (implemented) |
| RL-AUTOLARIS-CB | AutoLaris payment callback | Signature check first (before DB) → source IP → provider reference | Invalid signature: 401, no side effect, counted; replay: harmless duplicate | OPEN until provider facts are verified |
| RL-MENGANTAR-WH | Mengantar webhook (HTTP-26) | Signature check first → source IP → event key | as above | OPEN |
| RL-PARTNER-MENGANTAR | Outbound partner calls (Mengantar) | One token bucket `partner:mengantar` (DB-backed), calls from the worker only | The job waits outside its lease and retries; never holds the lease while waiting | 60 / min shared (ADR-0007, UNVERIFIED) |
| RL-PRIVACY-EXPORT | Privacy export (HTTP-18) | Subject → staff | 429 | OPEN |

### Rate-limit register additions (D-33, 2026-11-15)

Status: **Implemented locally on `main`** across T-103 to T-115 (decided as starting values in D-33; each number remains configurable after a pilot; nothing is deployed). These rows replace "OPEN" for `RL-AUTOLARIS-CB` and `RL-MENGANTAR-WH` and add the T-104..T-115 limits. AutoLaris has no IP allow-list (D-33), so the source IP is a rate-limit dimension only, never an authentication check.

| ID | Action | Dimensions | On limit | Starting value | Owning task / status |
|---|---|---|---|---|---|
| RL-AUTOLARIS-CB | AutoLaris payment callback | Signature check first (before DB) → source IP → provider reference | Invalid signature: 401, no side effect, counted; a valid repeat is a harmless duplicate | 120 / min per IP; 10 / 10 min per provider reference | T-106 — implemented locally |
| RL-MENGANTAR-WH | Mengantar webhook | Signature check first → store → event key | as above; a dropped update is recovered by the scheduled tracking read | 600 / 10 min per store | T-115 — implemented locally: store from webhook id (`?h=`), sealed Webhook Secret checked first, then 600 / 10 min per store (`mengantar-wh:store:<id>`, 429); event key = signature (unique per store); one tracking read per parcel and minute (`shipping/sync.ts`) |
| RL-PROVIDER-CHECK | Seller saves or tests a Mengantar or AutoLaris key | Store → staff | 429 with `Retry-After`; nothing saved | 5 / 10 min per store | T-104 — implemented locally |
| RL-PAY-RECHECK | Buyer or seller asks for a payment status check now | Order → IP | The page shows the last known status; the scheduled check still runs | 6 / min per order; 30 / 10 min per IP | T-106 — implemented locally |
| RL-STOREFRONT-API | Storefront API v1 request (`/api/storefront/v1/**`) | IP (failed token checks only, checked before the token lookup) → channel | 429 `rate_limited` + `Retry-After`; nothing runs | 20 failed tokens / 10 min per IP; 300 requests / min per channel (engineering default, D-41) | T-16/T-19 — implemented locally |
| RL-TRACK-REFRESH | Seller asks for a tracking read now | Parcel → store | Last known state shown; the scheduled read still runs | 1 / 5 min per parcel; 60 / 10 min per store | T-115 — implemented locally for a parcel on the store's own account (`refreshTracking`, `TRACK_REFRESH_LIMITS`); legacy platform-account parcels keep the T-39 cap of 50 manual reads |
| RL-ACCOUNT-SCAN | Seller asks for an account scan now (foreign parcels, Mengantar balance and invoices) | Store | No second scan is queued; the page says one is pending and shows the last read time | 1 / 10 min per store (`scan:<store>:m:<10-min bucket>`); scheduled scan reads every store at most every 6 hours | T-115 — implemented locally |
| RL-PARCEL-SWEEP | Scheduled tracking read of non-final parcels on stores' own accounts | Parcel (staleness window) → run | Next run | a parcel is read again after 30 min without a read; 100 reads per minute, stalest parcel per store first | T-115 — implemented locally |
| RL-REVIEW | Buyer writes or edits a product review through the order link | Order → IP | 429; nothing stored | 30 / hour per order; 60 / hour per IP; fails closed | T-170 — implemented locally (`REVIEW_LIMITS`) |
| RL-LABEL | Seller asks the courier account for a label file | Store | refusal before the provider call; a label already asked for can still be opened | 8 / 60 s per store; the provider's own 429 has the last word | T-162 — implemented locally (`LABEL_LIMIT`) |
| RL-PROOF-UPLOAD | Buyer uploads a proof of transfer (order-status page) | Order → IP | 429; nothing stored | 6 uploads / hour per order (three images each at most); 20 / hour per IP | T-113 — implemented locally |
| RL-ORDER-CANCEL | Buyer ends an order (order-status page) | Order | the page says when to try again; nothing changes | 10 / hour per order | T-231 — `BUYER_CANCEL_LIMIT` in `seller/commerce/buyer-cancel.ts` |
| RL-SELLER-AREA | Buyer area search at checkout on a store's own Mengantar key | Client IP (trusted header) first; store as a cost ceiling | refusal before the provider call; nothing sent | 120 / 10 min per IP (raised from 60 with the search while typing, D-89); ceiling 3000 / 10 min per store (never shared with `RL-SELLER-PICKUP`) | T-105 — implemented locally |
| RL-SELLER-QUOTE | Courier quote (method list, voucher preview, submit) on a store's own Mengantar key | Client IP (trusted header) first; store as a cost ceiling | refusal before the provider call; the order is not created | 120 / 10 min per IP; ceiling 6000 / 10 min per store | T-105 — implemented locally |
| RL-SELLER-PICKUP | Store owner's pickup-area search, and the open pickup hours of a booking form (over the limit the form keeps its fixed hours), on the store's own key (authenticated seller action) | Store, own bucket | refusal before the provider call | 120 / 10 min per store | T-105 — implemented locally |
| RL-ACCESS-OPEN | Buyer opens a digital access link from the order-status page or portal | Order → IP | 429 with `Retry-After` | 60 / 10 min per order; 120 / 10 min per IP | T-112 — implemented locally |
| RL-AFF-STORE-APPLY | Affiliate applies to one store's programme | Affiliate → store → day | 429; no hint about the store's decision | 20 stores / day per affiliate; 1 open application per affiliate and store | T-108 — implemented locally (`applyToStore`, `affiliate/membership.ts`) |
| RL-AFF-DECISION-MAIL | Mail to the affiliate about a store's decision on the membership | Membership → day | the decision stands; its mail is skipped and logged (`affiliate_decision_mail_skipped`, no address) | 5 / day per membership | implemented locally (`reviewMembership`, `affiliate/membership.ts`) |
| RL-MFA-MANAGE | AU-05 second-factor attempts for regenerating backup codes or switching MFA off (the Better Auth HTTP limiter does not see these server-side calls) | User (`mfa-manage:<userId>`) | refused with retry message; a successful verification refunds the attempt | 5 attempts / 300 s (5 min) per user | T-17 — implemented locally (`(identity)/account/security/actions.ts`, `platform/accounts.ts`) |
| RL-MFA-VERIFY | Second-factor code checked over HTTP on a signed-in session: enrolment, step-up, or any client that posts `/two-factor/verify-*` with a session (the sign-in code step has no session and keeps Better Auth's own limits: 5 attempts per challenge, account lockout after 10 failures) | User (`mfa-verify:<userId>`), from any client address; server actions keep their own budgets (RL-MFA-MANAGE, step-up, RL-AFF-STEPUP) | 429 `MFA_ATTEMPTS_EXCEEDED` before the code is read; a correct code refunds its attempt | 5 codes / 300 s (5 min) per user | T-128 — implemented locally (`lib/auth.ts` hooks, `platform/accounts.ts`; D-60) |
| RL-PASSWORD-CHANGE | Tries at the current password when a signed-in user changes it (AU-05, AF-06) | User (`password-change:<userId>`), from any session, surface or address | refused with retry message before the password is looked at; a successful change refunds the attempt | 5 attempts / 300 s (5 min) per user; fails closed | C51 — implemented locally (hooks in `lib/auth.ts`, `platform/accounts.ts`) |
| RL-SESSION-END | A user ends own sign-ins (AU-05, AF-06) | User (`session-end:<userId>`) | refused with retry message | 30 requests / 300 s (5 min) per user; fails closed | C51 — implemented locally (`lib/context.ts`, `platform/accounts.ts`) |
| RL-AFF-STEPUP | Affiliate step-up TOTP verification for changing own bank details (`AF-06`) | Affiliate user (`aff-stepup:<userId>`) | 429 / refused with retry message; successful verification refunds the attempt | 5 failed attempts / 300 s (5 min) per affiliate user | T-110 — implemented locally (`lib/step-up.ts` `verifyAffiliateStepUp`, `affiliate/settings.ts`) |
| RL-CLICK (store host) | Referral click `GET /r/<token>` on the store host (C-D1) | as RL-CLICK | as RL-CLICK: redirect without capturing a click | as RL-CLICK | T-103, T-108 — implemented locally (`HTTP-27`) |

No rate limit is added for the seller's manual payment confirmation (`finance.confirm_payment`) or for recording an affiliate payment (`affiliate.payments.manage`, no step-up required per D-39 item 6): both are authenticated store-owner finance actions, append-only and audited. Step-up applies to provider keys, store bank accounts, the customer list as a file (T-196, `customers.export`; 5 failed codes per user and 20 per store in 15 minutes) and affiliate bank details (`RL-AFF-STEPUP` above).

Existing limits on `main` (checkout, cart, signals, feeds) are unchanged. Their
phone keys are keyed fingerprints since T-57. Since T-132 (D-62) no key holds a
client address (`rate_limit.key`, PRIV-1):
- `hit`, `peekHits` and `refundHit` store the `:ip:` dimension as a keyed
  fingerprint of the limiter scope and the address: `<key id>.<hmac>` under
  `KEYRING_BUYER_FINGERPRINT`, purpose `rate.client_ip`. One client gets
  unrelated values in different limiters and stores.
- The sign-in keys of T-83 (D-26) use the same ring, purpose `rate.auth_client`,
  instead of an unkeyed SHA-256 of IP and path.
- Affiliate sign-up keys its e-mail dimension under purpose
  `rate.aff_signup_email`, instead of an unkeyed SHA-256.

### When the counter store fails (T-90, D-81)

A failing `rate_limit` read or write never decides silently. Every bucket has a class; a bucket nobody classified is **closed**.

| Class | Buckets | What the caller gets |
|---|---|---|
| Closed, sign-in | RL-LOGIN and recovery on every surface | 429 and a retry after one window; also `Retry-After` |
| Closed, second factor and password | RL-MFA-VERIFY, RL-MFA-MANAGE, RL-PASSWORD-CHANGE, RL-SESSION-END, the seller step-up, RL-AFF-STEPUP | a temporary error before the code is looked at; a slot that cannot be given back is logged and ends with its window |
| Closed, guesses | Storefront API failed tokens, RL-CODE, checkout recovery links | no answer to the guess: 503 for the API, "coba lagi" for a code, and a page that says the link could not be opened yet |
| Closed, sign-up | RL-AFF-SIGNUP, RL-AFF-STORE-APPLY | a temporary error; nothing is created |
| Closed, checkout and paid calls | cart, order, voucher, Storefront API writes, RL-SELLER-AREA, RL-SELLER-QUOTE, RL-SELLER-PICKUP, RL-PAY-RECHECK, RL-PROOF-UPLOAD, the provider check, RL-TRACK-REFRESH | "Layanan sedang sibuk. Coba lagi dalam 30 detik."; stock, amount and idempotency are untouched, and the replay of an order that exists is answered before counting |
| Closed, mail only | RL-AFF-DECISION-MAIL | the decision is saved; its mail is skipped and logged |
| Closed, reduced page | abandoned-checkout capture; RL-ACCESS-OPEN | the capture is dropped; access links stay hidden while the rest of the page renders |
| Closed, callbacks | RL-AUTOLARIS-CB, RL-MENGANTAR-WH | the signature is checked first (403 / 401), then 503 with `Retry-After`; nothing is stored, and the scheduled reads still run |
| Open | Storefront API reads, RL-FEED-CATALOG, RL-CLICK, `/api/signals`, `/api/visits` | the request passes uncounted |

- RL-ACCT-SEARCH and RL-ISSUE count their own rows in the database before the work they guard, so they cannot pass uncounted. An invitation link has no bucket: its token is random, stored hashed and valid for 7 days.
- Log event `rate_limit_store_failed`: `bucket` (for sign-in with its surface), `outcome` (`refused`, `allowed`, `not_refunded`), a `code` and `suppressed`; at most one line per bucket and outcome per minute and process. It holds no key, address or query text.
- A missing key ring or a wrong database role is a configuration error, not a failing store, and stays its own error.
- Ceiling: a database that hangs instead of failing still makes a request wait for the driver.

## OBS-5 — Owner console Log System contract

- Status: Proposed
- Owner: Bukalaris operations owner
- Source: PR-11 and PR-10.
- Statement: A restricted server-side log query service provides sanitized
  diagnostic events to the Owner console; the browser never receives sink credentials
  or unrestricted query access. This view diagnoses failures and does not
  replace the authoritative business/security audit store.
- Acceptance: A synthetic success and controlled failure appear at the actual
  configured sink and in the authorized UI, with safe correlation and page/module
  attribution. Unauthorized access is denied; synthetic sensitive canaries are
  absent. Unavailable/stale/partial results are distinguished from zero events.
- Constraints: OBS-1, OBS-2, OBS-3, OBS-4, IAM-1, NFR-4, ARCH-5.
- Evidence: Implemented on `main` 2026-10-07 (T-23): `system_log` sink,
  `/admin/logs` list and `/admin/logs/[id]` detail behind `logs.read`, redaction
  before the sink, read audit, denied access and DB-outage proof
  (`test/ops.test.ts`, `e2e/ops.spec.ts`). Not yet: external sink, retention,
  stale/partial source states, synthetic canaries at a deployed sink.
- Change history: 2026-09-18 — specified the log viewer and discovery links.
  2026-10-07 — evidence from the ops track.

Proposed event projection: event ID, timestamp, severity, environment,
service/module, stable event name, safe summary/error code, request/trace/job
correlation as available, trusted internal store context when needed, optional
Page ID, and release revision. HTTP route templates replace raw URLs/query
strings. Browser page hints are untrusted context and never authorization.
Backend jobs may have no Page ID. Correlation identifiers do not grant access.

Operator questions: Which operation failed? Which store/environment is affected?
What related events explain it? Which page/module and released code own it?
The detail view links to authorized related events and the page/module map;
source-repository links are visible only to authorized engineering users.

Queries use allowlisted filters, bounded time ranges, cursor pagination, and
server-side limits. Record privileged log access under the existing audit policy.
Retention, numeric query limits, sink, ingestion delay, and source-code link
provider remain Unknown until stack/capacity decisions. Do not expose raw
request/response bodies, customer details, credentials, form submissions, or
payment/provider payloads. A diagnostic outage must not break commerce.

The shared text scrubber (`scrubText`) is extended beyond URLs, e-mail, phone and
token shapes with NIK, NPWP and bank-account-number shapes (13-COMPLIANCE-PRIVACY
PRIV-9 "Scrubbing classes"); the Log System, case notes, audit reasons and issue
reports use the same function, and synthetic canaries of each class are tested.

## Headless and hosted-checkout signal extension

> **Direction change (D-28, 2026-11-14, ADR-0014):** implemented locally on `main` (T-103). The hand-off events below concern independent storefronts only (PR-16). A native store or a verified custom domain checks out on its own host with no hand-off, so its checkout keeps the first-party advertising cookies and has no cross-origin step.

Source: PR-16, API-8 and SEC-13. Proposed events cover channel issue/revoke,
cart mutation, handoff issued/exchanged/expired/rejected, checkout submit,
provider pending and final outcome. Never log channel secrets, cart capability,
checkout cookies, handoff URL/code or raw query strings. Correlate with safe
internal request/store/channel/checkout references under restricted access;
these references are not metric labels or access credentials.

The Log System must distinguish failed handoff from payment failure. A handoff
or checkout page view is not a Purchase. Measure actual terminal order/payment
policy separately; cross-origin consent and attribution remain an explicit
integration contract before live advertising verification.

## Function attribution and diagnostic query behavior

Scope: OBS-5. Proposed operation identity uses the OpenAPI `operationId` when
an event comes from HTTP; internal jobs use a stable registered operation name.
Record `service`, `environment`, `release_revision`, `operation_id`, outcome,
and elapsed duration where they answer the operator question. Missing source
mapping remains null; never infer function names from stack text. Trace and
correlation IDs locate related events but do not authorize access.

The API currently bounds each request to 24 hours; retain its shared pagination
limit. The viewer defaults to one hour and manual refresh. Require `from < to`,
allowlisted filter values and a cursor bound to normalized filters, environment
and authorized scope. Reject changed-filter cursors. Read stable event ordering
by timestamp plus unique ID so equal timestamps do not lose or duplicate rows.

Responses identify source state as complete, partial or stale, and carry the
last-observed ingestion time when available. A wholly unavailable source returns
503, not an empty successful list. The 200 empty envelope contains `items: []`
and `next_cursor: null`. Unknown freshness is explicit. Retention and stale-age
threshold remain deployment gates; the UI cannot claim retained completeness
without sink evidence. Keep the audit of log reads separate from diagnostic
query results so opening the viewer does not recursively generate its own list.

Proof before delivery: Emit one synthetic successful operation and one bounded
failure from the actual application/worker boundary. Confirm safe operation,
release and correlation attribution at the sink, query API and Owner console viewer.
Inject synthetic sensitive canaries only in controlled fixtures and confirm
redaction before sink ingestion and again in API projection. Test denied seller
and operator access, cursor-scope changes, 24-hour overflow, partial/stale data,
and sink outage. Diagnostic backpressure must not block commerce; privileged
read-audit failure follows the separately documented audit policy.


## OBS-6 — Service-level objectives, alerts and probes

> **Direction change (D-27, D-28, D-29, 2026-11-14, ADR-0013 to ADR-0015):** implemented locally for host routing and jobs (T-102 to T-115; external alert sink stays Planned / T-79). Read the table and probe below with these changes: "Per-host TLS" covers `*.bukalaris.id` for storefronts (`*.affiliate.bukalaris.com` belongs to deferred T-55); "Partner budget" and "Payout age" apply only to legacy `platform_held` code; "Webhook signature failures" treats AutoLaris callbacks as evidence only. The host-aware probe takes its sample storefront on `<store-slug>.bukalaris.id` and platform hosts on `bukalaris.com`. Additional pilot alert candidates for `seller_owned` stores: failed connection checks per store, pending payment attempts not yet settled by pull, bookings blocked by an `unknown` outcome, and affiliate commissions in arrears (`SA-55`).

- Status: Proposed
- Owner: Bukalaris operations owner
- Source: OBS-1 to OBS-5, 14-SLA-DISASTER-RECOVERY, ADR-0006, ADR-0007, ADR-0009; audit of 2026-10-27 (OPS-14).
- Statement: Each signal below has a measured indicator, a configured alert
  threshold and a named action. Numbers are OPEN (set from measurement before a
  pilot); the list and the indicators are the contract. An alert needs an external
  sink (email or chat webhook; vendor OPEN): the in-database `system_log` is a
  diagnostic view, not an alerting channel.

| Signal | Indicator | Alert when | Action |
|---|---|---|---|
| Outbox lag | Age of the oldest runnable job per kind and priority (OBS-7) | Oldest due job older than the kind's configured bound | Check worker, replay safely |
| Scheduler liveness | Heartbeat of the periodic enqueuer (JOB-21) | Heartbeat older than two intervals | Restart scheduler; periodic jobs (billing, release, expiry) are late |
| Webhook signature failures | Rejected signatures per provider (Mengantar HTTP-26, AutoLaris callback) | Failure rate above the configured bound in a window | Suspect wrong or leaked secret; rotate (SEC-22) |
| Partner budget *(legacy `platform_held` only)* | Token-bucket use and 429 count of `partner:mengantar` | Use above the configured share, any sustained 429 | Reduce polling; check egress IP (unused for `seller_owned` stores) |
| Payout age *(legacy `platform_held` only)* | Oldest payout or refund in `requested` or `processing` | Older than the accepted age (SA-18, numbers OPEN) | Operator follow-up (unused for `seller_owned` stores) |
| Per-host TLS | Days to certificate expiry per host (apex `bukalaris.com`, `owner`, `app`, `checkout`, `affiliate`, `buyer`, `logs`, `*.bukalaris.id` for storefronts, each custom domain; `*.affiliate` deferred with T-55) | Under the configured days | Renew; DNS-01 wildcard check |
| Issue-report notification | New `issue_report` rows | Any `high` or `blocking` report immediately, others in a digest | Engineer triages in SA-50; a report that cannot reach the sink is itself an alert |
| Dead-letter jobs | Count of jobs in state `dead` per kind | Above zero for money kinds, above the bound for others | Triage; audited replay (OBS-7) |
| Limiter health | Failed writes to the shared limiter store | Any sustained failure | Auth, OTP and sign-up are failing closed |
| Backup and restore rehearsal | Age of the last backup and rehearsal (DR-1) | Older than the configured bound | Run the rehearsal; it asserts grants and erasure replay (12-SECURITY SEC-23) |

**Host-aware probe.** The synthetic probe tests by host and path, not by
path-mode URLs that stop working once host dispatch lands: apex `/`, `owner`
`/login`, `app` `/login`, `affiliate` `/login`, `buyer` `/login`, `logs` `/` and a
sample storefront host `/`; it also asserts that checkout answers 404 on the
`owner` and `app` hosts (12-SECURITY SEC-3 rule) and that `/api/health` and
`/api/ready` answer per host. A probe never writes (no checkout, no order).

Proof: induce each condition in a test environment (stop the scheduler, send a
bad signature, expire a certificate in a fixture, file a `blocking` report) and
confirm the alert reaches the sink once, with no secret in the payload.

## OBS-7 — Job leases, priority, dead letters, replay and lag

> **Direction change (D-27, D-29, 2026-11-14, ADR-0013, ADR-0015):** implemented locally on `main` (T-105, T-106, T-108, T-113, T-115). In the money priority class, ledger and payout jobs exist only for legacy `platform_held` money; a `seller_owned` store has none. Shipment booking for such a store is never requeued blindly after an `unknown` outcome (ADR-0013 decision 30), matching the rule below that money kinds are not blindly requeued. Scheduled jobs added by the ADRs: payment status checks on each store's key (`JOB-25`, T-106), Mengantar parcel sweep/account scan (`JOB-37`, T-115), proof retention purge (`JOB-02` `cleanup.ts`, T-113) and moving delivered/granted commissions to `payable` after the hold (`JOB-38`, T-108). The statement below is otherwise unchanged.

- Status: Proposed
- Owner: Bukalaris operations owner
- Source: OBS-3, ADR-0009 (catalog projection), ADR-0010 (`buyer.resolve`); ARCH-5 JOB-20 to JOB-22; audit of 2026-10-27 (OPS-07).
- Statement: The single 60-second lease and one retry policy for every job kind
  (implemented) are replaced by per-kind settings: (1) **lease and heartbeat**: each kind
  declares its lease length and extends it by heartbeat while it works; a job
  never waits for a rate-limit budget while holding its lease; (2)
  **priority classes**: money (payment, shipment booking, ledger, payout) before
  identity and notification, before bulk (catalog publish, projection rebuild,
  exports, cleanup); claim order is priority then due time, with per-kind
  concurrency caps and reserved capacity so a bulk publish cannot starve money
  jobs; (3) **dead letter**: after the maximum attempts a job becomes `dead`
  (kept, with its sanitized error), never deleted, listed in the Owner console
  health view and alerted (OBS-6); (4) **audited replay**: requeueing or
  cancelling a dead job needs the capability `ops.jobs.manage` (IAM-15), writes an
  audit row, and is allowed only for kinds flagged replay-safe (idempotent);
  money kinds are reconciled by their owning service, never blindly requeued;
  (5) **rebuild**: the `affiliate_catalog` projection (JOB-20) has a full,
  resumable rebuild command under the same capability; a projection job that
  fails terminally must not leave a withdrawn offer purchasable, because the
  read path rechecks seller opt-in and offer status (stale projection data is not
  authority, IAM-13) and the dead job raises an alert; (6) **lag metrics and SLO**:
  oldest due age, attempts and dead count per kind and priority, with provisional
  completion targets that are OPEN (recommended, not decided: money jobs
  oldest-due under 2 minutes, identity and notification under 15 minutes, bulk
  under 1 hour; ADR-0010 `buyer.resolve` completion target uses the identity class).
- Acceptance: A bulk catalog publish of many items leaves money-job lag within
  its bound; a job that exceeds its lease without a heartbeat is reclaimed once; a
  poison job lands in `dead` after the cap and appears in the health view and the
  alert; replay of a replay-safe kind runs once and is audited; replay of a money
  kind is refused; a withdrawn offer whose projection job is dead is not
  purchasable.
