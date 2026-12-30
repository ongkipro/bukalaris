# Deploy plan — Vultr VPS + Coolify + Cloudflare (in preparation, site not deployed)

**Direction (owner, 2026-10-28, DECISIONS D-23):** Vultr (Singapore, the closest region to Indonesia) for the VPS, Coolify v4 on it for deploys and
Postgres, Cloudflare in front for DNS, proxy, WAF and TLS. **No Supabase**: the database is the Coolify-managed PostgreSQL 17 below, sign-in is
Better Auth in the app, media sits on a volume (object storage later). `bukalaris.com` and `bukalaris.id` are registered and
both zones are in Cloudflare (checked 2026-12-24).

> **Current model (D-27 to D-39, ADR-0013 to ADR-0016; implemented locally on `main` through T-102..T-117, T-126, nothing deployed):**
> - **Two registrable domains (`T-102`, `T-103`):** platform surfaces on `bukalaris.com`, native storefronts and their checkout/order-status pages on `<store-slug>.bukalaris.id`, and seller custom domains as a CNAME to `cname.bukalaris.id`.
> - **Seller-owned provider accounts (`T-104`..`T-107`, `T-113`, `T-115`..`T-117`):** shipping and buyer payments run on each store's own sealed Mengantar and AutoLaris keys (`KEYRING_SHIPPING_CREDENTIALS`, `KEYRING_PAYMENT_CREDENTIALS`), plus seller bank transfer (`PRIVATE_MEDIA_DIR`). The platform keeps one provider credential in use: its own AutoLaris account for subscription invoices. Legacy platform Mengantar keys, Partner credentials and platform payouts remain dormant in code for legacy `platform_held` stores only.

Status 2026-12-24: the server with Coolify exists and shares nothing with the other project on it. Done: PostgreSQL 17.11 (internal only, roles and
migrations applied), hourly backups on the server, the application with `docker-compose.production.yml` and its runtime settings, the sender domain.
The application does not run there yet. Done on 2026-12-30: mail token, certificates, proxy file, Full (strict). Open: the first deploy, then DNS ("First public deploy"). Every further live step needs the owner's approval. Coolify behaviour quoted below was read on 2026-10-06
unless a line says otherwise; what was seen on the real server (4.7.13) is in "What the real server showed".

## What the real server showed (2026-12-24, Coolify 4.7.13)

- **Compose file.** A new application takes `docker-compose.yml`, the development file. Set `docker_compose_location` to `/docker-compose.production.yml` before the first deploy.
- **Settings.** Send every value with `is_buildtime: false`. The default passes it to the image build as well.
- **Network.** Turn on "Connect to predefined network"; without it the stack cannot reach the Coolify database.
- **Labels.** Coolify escapes `$` in labels, so a label cannot use a variable. The stack therefore names only its service, and the proxy file below holds the hosts.
- **Backups.** Coolify's scheduled dump keeps owners and grants. A restore into a throwaway container took 8 seconds and gave the same migrations, owners, grants, policies and functions. The copies stay on the server until an encrypted off-server copy is set up.

## Artifacts (exist and are locally verified)

| Image | Build (repo root) | Local proof |
|---|---|---|
| Web | `docker build -f apps/web/Dockerfile -t bukalaris-web .` (final stage `runner`) | 301 MB; non-root `app`; `/api/health` 200, storefront, host mode and sign-in against Postgres on the compose network (BUILD-LOG) |
| Migrate | `docker build -f apps/web/Dockerfile --target migrate -t bukalaris-migrate .` | 273 MB (node:24-alpine + `packages/db` + 27 MB prod deps); applied all migrations to a fresh database and is safe to re-run (BUILD-LOG) |

## Chosen edge topology (D-23, D-28; implemented locally in T-102/T-103, nothing deployed)

- **Cloudflare proxied (orange cloud) + Cloudflare Origin CA certificate on the origin, SSL mode Full (strict).** Traefik in Coolify serves the Origin
  certificate (valid only for Cloudflare, so a direct hit on the origin IP shows an untrusted certificate: intended). WAF and DDoS rules apply at the edge across both zones (`bukalaris.com` and `bukalaris.id`).
- **Client IP:** trust exactly one header, `CF-Connecting-IP`, and only because the Vultr Firewall group allows 80/443 from the published Cloudflare IP ranges
  alone (re-fetch the ranges when creating the rule and on a schedule; they change). Without that firewall rule the header is forgeable and every per-IP limit
  (checkout, click, step-up, sign-in) collapses. The app reads it when `CLIENT_IP_HEADER=cf-connecting-ip` (default stays the last `x-forwarded-for` hop).
- **Certificates (two zones):** Cloudflare Universal SSL covers apex + one label per zone: exact platform hosts on `bukalaris.com` (`owner`, `app`, `checkout`, `affiliate`, `buyer`, `logs`) and native storefronts on `*.bukalaris.id` (`<slug>.bukalaris.id`). Seller custom domains (subdomains only) each get their own certificate from Cloudflare for SaaS (T-15, "Seller domains" below). `*.affiliate.bukalaris.com` (two labels deep) concerns deferred T-55 only and is not needed for the current Affiliate Portal (`affiliate.bukalaris.com`, T-110).
- **Origin ports:** 22 (SSH keys only), 80/443 (Cloudflare ranges only), and 8000/6001/6002 only while reaching the Coolify dashboard by IP; close them at the Vultr
  Firewall once the dashboard has its own proxied domain (Docker-published ports bypass UFW).
- **Secrets stay local:** the Vultr token is `VULTR_DOTFILES_API_KEY` and the Coolify token `COOLIFY_TOKEN` in `~/.config/ai-local/secrets.env` (names only here); a
  Cloudflare API token (scoped: DNS edit for the zone) is added the same way when the zone exists.

## Pre-deploy hardening list (build locally first; each item gets a test)

1. DONE locally: `CLIENT_IP_HEADER=cf-connecting-ip` makes `CF-Connecting-IP` the only trusted client-IP header (`packages/db/src/platform/client-ip.ts`, test `client-ip.test.ts`); it must be set in production together with the Cloudflare-only origin firewall.
2. DONE locally (T-185, D-106): the Cloudflare Email Sending transport. The sender domain is enabled with `wrangler email sending enable <domain>`, which adds its SPF, DKIM and DMARC records. Without `MAIL_PROVIDER` and `MAIL_FROM` web and worker refuse to start; the worker also needs `CLOUDFLARE_EMAIL_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN`.
3. The contract step of T-59 and the T-59b/T-59c follow-ups, so the platform login is no longer table-wide (D-22 item 4).
4. Worker and cleanup as Coolify applications with a heartbeat alert (see "Worker and cleanup"); the cleanup schedule must run at least every 15 minutes (T-45).
5. Off-host encrypted backups (script built in T-211; needs the R2 bucket, its token and the key pair) and a restore rehearsal on the target Postgres (DR-1), including the freeze of payouts (`payout_control.frozen`) before the app starts.
6. Production values for every key ring below, generated on the server side of the secret store, with the offline key backup rehearsed.

## Quick path: one Compose stack (T-160, D-78)

`docker-compose.production.yml` holds migrate, web, worker and cleanup. The sections below stay the reference for each part.

1. Create PostgreSQL 17 and the five roles ("Database roles").
2. `scripts/production-env.sh <new file outside the repository>` generates every secret. Fill in the domains, sender, Cloudflare e-mail account and token, and database host. Keep an offline copy of the `KEYRING_` lines.
3. Check the values: `docker compose -f docker-compose.production.yml --env-file <that file> --profile check run --rm check`. It lists everything web or worker would refuse to start on, without showing a value or opening a database; exit 0 means both would start.
4. In Coolify: build pack Docker Compose, this file, the values as secrets, and no domain on the service: the proxy file in "Domains, DNS and TLS" routes it. Compose has no rolling update: expect a short interruption per deploy.
5. First operators, three people in one run (D-85): run `node src/bootstrap-console.ts --holder <a> --holder <b> --holder <c> --runbook "<entry>" --create` in the `migrate` service. Each sets a password through "Lupa kata sandi" on the Owner host, then enrols the authenticator.
6. Create each store in `/admin/stores/new`; a seller without an account receives an owner invitation.

## First public deploy

The order matters: each step needs the one before it. Every step that changes something outside the repository waits for the owner's approval.

1. **Mail token.** Workers Paid on the Cloudflare account of the sender domain, then `CLOUDFLARE_EMAIL_API_TOKEN` in Coolify. Without it the deploy stops: the Compose file requires it.
2. **Commit.** Choose a commit of `main` whose eight checks are green. Read which migrations the server lacks: the journal (`packages/db/drizzle/meta/_journal.json`) against `select count(*) from drizzle.__drizzle_migrations`.
3. **Backup.** Take a dump now and see that it opens (`docs/RUNBOOK.md` "Backup"). Set up the offsite copy before the first real store ("Offsite copy").
4. **Settings.** Run the `check` service ("Quick path", step 3). It must exit 0.
5. **Certificates and proxy.** The two Origin CA certificates and the proxy file of "Domains, DNS and TLS" on the server, SSL mode Full (strict) on both zones.
6. **Firewall.** 80 and 443 open to Cloudflare's published ranges only. From another network, a direct request to the server's address must fail.
7. **Deploy.** `migrate` runs first; web, worker and cleanup start only when it succeeded. Read its log and compare the migration count again.
8. **DNS.** Proxied records for the apex and `*` of both zones. Only now can anyone reach the site.
9. **Look.** `scripts/bukalaris-probe.sh --mode host` from outside the server, the heartbeat on `/admin/ops`, and the log check in `docs/RUNBOOK.md` "One-time links and access logs".
10. **People and one real mail.** "Quick path" step 5. The password mail to the first of the three proves delivery; look at SPF, DKIM and DMARC in its headers. Once it arrived,
    switch on "Jadwalkan pengingat email" on `/admin/billing?tab=paket` ("Atur penjadwal"): until then no invoice, reminder or trial mail goes out.
11. Continue with `docs/RUNBOOK.md` "Opening the first store" and write date, commit and results in `BUILD-LOG.md`.

If step 7 or 9 fails, take the DNS records out of the way again or go to "Rollback".

## Staging

`docker-compose.staging.yml` runs the production images on demo data on the server, beside production. Use it to see a commit run on the real machine before it is deployed.

- **Start or update:** `scripts/staging.sh up` in a checkout of the commit on the server. `reset` starts over with fresh demo data, `down` stops it and keeps the data. Secrets are made once in `~/.config/bukalaris-staging.env`; none is shared with production.
- **Address.** With `STAGING_HOST=stag-on.bukalaris.com scripts/staging.sh up` a small gateway (`scripts/staging-gateway.mjs`) opens it at that name: user `staging`, password `STAGING_PASSWORD` in the secrets file, hidden from search engines. Without `STAGING_HOST` it answers only on `127.0.0.1:3630` of the server.
- **Proxy file.** `/data/coolify/proxy/dynamic/bukalaris-staging.yaml`: router with the rule ``Host(`stag-on.bukalaris.com`)``, entry point `https`, `tls: {}`, service `bukalaris-staging@docker` and priority 200, above the production rule, which also matches the name.
- **Nothing real leaves it.** The application itself only knows localhost, and that alone switches on the simulated couriers and payments and the local mailbox (`/dev/outbox`). Keep it so: with a public name in its own settings it would refuse to start. The demo passwords are public, so the gateway's password is what protects it.
- **What it does not prove:** hosts per surface, certificates, Cloudflare, real mail, and the production roles' passwords. Those are the steps of "First public deploy". It shows every surface on one host (`/seller`, `/admin`, `/s/<store>`); separate hosts would need a certificate for two-label names, which Universal SSL does not cover.

## One server, and what a second one needs

Read on 2026-12-30; a recommendation, not yet a decision of the owner.

- **Load balancing.** Traefik of Coolify is the only proxy needed. A load balancer helps when there is a second origin, and one is not enough: product images and transfer proofs are on a disk of this server and the database has no replica. Order when traffic asks for it: a larger server, then shared media storage and a database replica, then a second web server with Cloudflare Load Balancing (a paid add-on).
- **When the server is lost.** The way back is a new server from this document, the encrypted offsite copy (`docs/RUNBOOK.md` "Offsite copy") and changed DNS records. Until that copy runs, losing the server loses the data: the hourly dumps are on the same disk. Cloudflare Always Online stays off: it shows old static copies and cannot take an order.
- **Backups through Coolify's own S3 target** are not used: its documentation does not mention encryption, and the dumps hold buyers' data.
- **Ahrefs.** `robots.txt` of the platform and of the stores already lets AhrefsBot in, and Cloudflare lists it as a verified bot. After launch: verify `bukalaris.com` in Ahrefs Webmaster Tools with a DNS record and submit the sitemap. AhrefsBot respects `Crawl-delay`; add one only when its load shows.

## HSTS (T-94, D-81)

A browser that has seen the header refuses plain HTTP, and any certificate error, on that host until `max-age` ends. The server cannot take that back, so the value goes up in steps:

1. Leave `HSTS_MAX_AGE` empty until every host in use answers over valid TLS: the platform hosts, the store hosts and each verified custom domain.
2. Set `300` and check sign-in, checkout and one store page. Then `86400`, `2592000` and `31536000`, each after a quiet period of at least the previous value.
3. `HSTS_INCLUDE_SUBDOMAINS=1` is a separate decision: it binds every name under both roots, also names nobody uses today and names other services will use later. Set it only when all of them serve TLS.
4. No `preload`: leaving that list takes months and binds the whole domain.

**Rollback.** Removing the setting or redeploying an older version does not clear what a browser stored. Serve `HSTS_MAX_AGE=0` over working HTTPS; a browser forgets the policy at its next visit. A host whose TLS is broken cannot be rolled back this way: repair the certificate.

## Proxy access log (C52)

One-time links carry their token in the address (list: `docs/RUNBOOK.md` "One-time links and access logs"), so no log in front of the app may keep a path, a query or a `Referer`. Nothing is deployed; the settings below were tried on local Traefik 3.7 and 3.8 containers on 2026-12-23.

1. **Leave the access log off.** Traefik writes none unless it is asked to, and Coolify's default proxy configuration does not ask ([Coolify source](https://github.com/coollabsio/coolify/blob/v4.x/bootstrap/helpers/proxy.php), read 2026-12-23).
2. **Keep Coolify's Traffic Analytics off** (Servers > the server > Analytics; [off by default](https://coolify.io/docs/core/observability/monitoring/traffic-analytics)). It replaces every `--accesslog` flag of yours with its own set, which keeps the path and the `Referer` in `/traefik/access.log` and in its rotated copies.
3. **When a proxy log is needed for a while**, add exactly these flags under Servers > the server > Proxy > Configuration and restart the proxy. Everything not named is dropped, so a field a later Traefik version adds stays out too:

```yaml
- '--accesslog=true'
- '--accesslog.format=json'
- '--accesslog.fields.defaultmode=drop'
- '--accesslog.fields.headers.defaultmode=drop'
- '--accesslog.fields.queryparameters.defaultmode=drop'
- '--accesslog.fields.names.StartUTC=keep'
- '--accesslog.fields.names.Duration=keep'
- '--accesslog.fields.names.RequestMethod=keep'
- '--accesslog.fields.names.RequestHost=keep'
- '--accesslog.fields.names.RouterName=keep'
- '--accesslog.fields.names.DownstreamStatus=keep'
- '--accesslog.fields.names.OriginStatus=keep'
- '--accesslog.fields.names.OriginDuration=keep'
- '--accesslog.fields.names.RetryAttempts=keep'
```

`--accesslog=true` alone writes the whole path: the default format is `common` and the default mode of a field is `keep` ([Traefik, Logs and access logs](https://doc.traefik.io/traefik/reference/install-configuration/observability/logs-and-accesslogs/)). `RequestPath` is the field that holds the path and query. Header fields are dropped by default; never keep `Referer`.

4. **Cloudflare sees every address too.** Do not turn on Logpush or another log export with a request path, query or referer field.

The check at the first deploy is in `docs/RUNBOOK.md` "One-time links and access logs"; it is a go-live gate.

## Required environment variables

Values live only in Coolify secrets; never in the repository or image. The
table is the complete list of `process.env.*` reads in `apps/web` and
`packages/db` on `main` (2026-10-07; grep `process\.env\.` and the
`env.MENGANTAR_*` reads in `packages/db/src/shipping/mengantar/adapter.ts` and
`booking.ts`, before T-51 under `packages/db/src/mengantar/`; re-checked after the
wave 4 merge at `c1adf27`), together with the M3 table below (re-checked
2026-11-16). Two images
from one Dockerfile: **Web** (`runner` stage, `node apps/web/server.js`), and the `migrate` stage, which runs
**Migrate** (`node src/migrate.ts`), the **Worker** (`node src/worker.ts`) and **Cleanup** (`node src/cleanup.ts`);
the web image carries no `packages/db/src` (checked by `verify:docker` since T-84).

Variables that only planned tasks will read are listed separately under
"Planned variables" below; they do not exist in the current build.

> **Current build summary (D-27, D-28, ADR-0013, ADR-0014; T-102..T-117 & T-126 merged on `main`, 2026-12-01):**
> - `PLATFORM_ROOT_DOMAIN` (`bukalaris.com`) and `STORE_ROOT_DOMAIN` (`bukalaris.id`) are both read by the build (T-102).
> - Buyer order-status links (`/o/…`), abandoned-checkout recovery links, affiliate referral links and feed item links use the store's primary host (`primaryStoreLinks`: `<slug>.<STORE_ROOT_DOMAIN>`, or its primary custom domain, T-15), not `CHECKOUT_ORIGIN`; `CHECKOUT_ORIGIN` serves PR-16 independent-storefront hand-offs only (T-103). Feed downloads stay on `APP_ORIGIN`.
> - `MENGANTAR_API_KEY`, `MENGANTAR_PICKUP_ADDRESS_ID`, `MENGANTAR_PICKUP_TIME_ID`, `MENGANTAR_BASE_URL`, `MENGANTAR_WRITE_ENABLED`, and `ALLOW_COD_BOOKING` apply **only to legacy `platform_held` stores** (T-39). `seller_owned` stores use their own sealed Mengantar and AutoLaris keys (`KEYRING_SHIPPING_CREDENTIALS`, `KEYRING_PAYMENT_CREDENTIALS`), fixed environment origins (`MENGANTAR_{SANDBOX,PRODUCTION}_ORIGIN`, `AUTOLARIS_{SANDBOX,PRODUCTION}_ORIGIN`), and per-provider Owner console production switches (`SA-07` for Mengantar; AutoLaris switch implemented in `payments/seller.ts` T-106, Owner console screen follow-up; ADR-0013 decision 34).
> - HSTS is staged (T-94, D-81): `HSTS_MAX_AGE` and, separately, `HSTS_INCLUDE_SUBDOMAINS`; see "HSTS" below.

| Variable | Web | Worker / Cleanup | Migrate | Notes |
|---|---|---|---|---|
| `DATABASE_URL` | required | — | — | Postgres URL on the private network **as role `bukalaris_app`** (NOBYPASSRLS; row-level security applies to every request, ADR-0005). Never the owner or a superuser |
| `PLATFORM_DATABASE_URL` | required | required | — | Same database **as role `bukalaris_platform`** (BYPASSRLS): the Owner console, the cross-store resolvers, the outbox worker and cleanup. Worker and cleanup use only this one |
| `MIGRATION_DATABASE_URL` | — | — | required | Same database **as role `bukalaris_owner`** (schema owner). The migrator has no fallback to `DATABASE_URL`: the app role may not alter the schema |
| `DATABASE_POOL_MAX` | optional | optional | — | Default 10 (per pool) |
| `BETTER_AUTH_SECRET` | required | — | — | Session cookie signing, and the base of every per-surface auth secret, which also encrypts stored TOTP secrets and backup codes (rotation: `docs/RUNBOOK.md` "Rotating `BETTER_AUTH_SECRET`"). Generate per environment (`openssl rand -base64 32`); never reuse the `.env.example` placeholder. Never set Better Auth's versioned `BETTER_AUTH_SECRETS`: the library would use its first entry for every surface, so the web app refuses to sign anyone in while it is set (T-124) |
| `BETTER_AUTH_URL` | required | required | — | Origin of the one-host **local path mode** (plain `localhost`: `/admin`, `/seller`, `/s/<slug>` on one host) and the development fallback for every per-surface origin below. Since T-70 the web app has one Better Auth instance **per surface** (`owner`, `seller` on the `app` host, `affiliate`, `buyer`, plus `local` for the one-host path mode; `apps/web/src/lib/auth.ts`), chosen from the request host, each with its own origin, derived secret and `__Host-` cookie names; with a non-local `STORE_ROOT_DOMAIN` the apex path mode is retired and this variable is no longer the sign-in origin. The worker still reads it for order and seller links only when the per-surface origins below are unset. Local-only behavior verified; nothing here is deployed |
| `PLATFORM_ORIGIN`, `OWNER_ORIGIN`, `APP_ORIGIN`, `CHECKOUT_ORIGIN`, `AFFILIATE_ORIGIN`, `BUYER_ORIGIN`, `LOGS_ORIGIN` | optional locally, **required in production per active surface** | required for e-mail links | — | Exact public origin of each surface without a trailing slash (08 DOM-5 "Base origin by link type"): `OWNER_ORIGIN` Owner console links and the Owner auth origin; `APP_ORIGIN` Seller Admin, member invitations (`seller/actions.ts`), catalog feed URLs and the Seller auth origin; `CHECKOUT_ORIGIN` the checkout handoff URL of independent storefronts (PR-16) and the target of the legacy `/o/…` redirect on the Seller host (buyer order-status and recovery links use the store's own host since T-103); `PLATFORM_ORIGIN` the apex and the local path-mode storefront base; `AFFILIATE_ORIGIN` the Affiliate Portal auth and signup-verification origin (T-110); `BUYER_ORIGIN` the future Buyer Portal auth origin; `LOGS_ORIGIN` the Update Log (not read yet, T-69). In production a missing `OWNER_ORIGIN`, `APP_ORIGIN`, `AFFILIATE_ORIGIN` or `BUYER_ORIGIN` makes that surface's auth instance refuse to start (fail closed); the other origins fall back to `PLATFORM_ORIGIN`, then `BETTER_AUTH_URL`. Storefront, feed-item, order-status, referral and recovery URLs come from the store's own host (`primaryStoreLinks`, from `STORE_ROOT_DOMAIN` and, on a `*.localhost` root, the scheme and port of `PLATFORM_ORIGIN`), never from a request host |
| `ORDER_LINK_SECRET` | required | required | — | HMAC-SHA256 key for buyer order-status links in e-mails (`/o/<id>.<expiry>.<hmac>`, 30-day expiry). Generate per environment (`openssl rand -base64 32`); rotating it invalidates every link already sent. **No fallback since T-126**: the worker exits before claiming and a production web server fails closed (`500`) when unset (see "Secrets in production") |
| `STORE_ROOT_DOMAIN` | required | — | — | Root of the native storefronts: `<slug>.<STORE_ROOT_DOMAIN>` serves store `<slug>` (`apps/web/src/proxy.ts`); `cname.<STORE_ROOT_DOMAIN>` is the custom-domain target and never a store. Target `bukalaris.id` (D-28, ADR-0014). With `PLATFORM_ROOT_DOMAIN` set to another root, platform and reserved labels on this root answer 404 and its apex and `www` redirect `GET`/`HEAD` to the platform apex (T-102). Default `localhost`. The target needs a second zone and wildcard certificate (`*.bukalaris.id`) beside the platform ones. Reserved platform labels (`owner`, `app`, `checkout`, `affiliate`, `buyer`, `logs`, `www`, `api`, `mail`, `status`, `docs`, `assets`, `cdn`, `cname`, `berkah`, `bos`) are refused as store slugs and never resolve as a store; exact platform hosts are matched before the store subtree and the host × path matrix of 08 DOM-5 decides what each host serves (T-70, T-102, `packages/db/src/platform/host.ts`, golden tables `packages/db/test/host.test.ts`). The CRSEC-01 blocker is closed in code; DNS, TLS and wildcard certificates for these hosts remain UNVERIFIED, and an existing store already using a reserved label must be migrated by the owner before activation (there is no automatic reassignment) |
| `PLATFORM_ROOT_DOMAIN` | required for the two-root layout (ADR-0014) | — | — | Root of the platform surfaces (`owner.`, `app.`, `checkout.`, `affiliate.`, `buyer.`, `logs.` and the apex); target `bukalaris.com` (T-102, ADR-0014 decision 2). Unset: the platform uses `STORE_ROOT_DOMAIN` too (one root, local development and the pre-T-102 layout); a store slug on the platform root then still resolves as a store. The per-surface `*_ORIGIN` values must be hosts on this root. Neither root may be a platform-labelled host of the other (for example a store root `app.bukalaris.com` would shadow the Seller host); since T-160 a root under the other one is refused at start-up |
| `INTEGRATION_TOKEN_KEY` | optional (legacy) | optional (legacy) | — | 32 bytes, base64 (`openssl rand -base64 32`) or 64 hex chars. The single key that sealed the per-store Meta/TikTok server tokens before T-133 (`v1` envelopes, no key id). New tokens are sealed under `KEYRING_INTEGRATION_TOKENS`. While this key is set, `v1` envelopes still open and the hourly re-seal job (JOB-40) moves them to the ring. Remove it once no `v1` envelope is left ("Key ring and rotation"). Checked by the boot guard when set. Never reuse the `.env.example` placeholder |
| `SIGNALS_LIVE` | optional | optional (worker) | — | `1` lets the outbox worker call Meta Conversions API / TikTok Events API for real; the web app reads it only to label delivery mode on `/seller/marketing`. Unset = simulation (events recorded as `simulated`, nothing leaves the host). Enable only after the owner approves a test-event call and the provider contract is verified (docs/tracks/signals.md) |
| `PROVIDER_CHECK_FAKE` | never | never | — | E2E harness only (`apps/web/playwright.config.ts`): lets the provider-key connection check (T-104) use the fake adapter in a production build. It is ignored outside the loopback harness, so setting it on a real deployment does nothing; do not set it anyway. The harness needs `PLATFORM_ORIGIN` or `BETTER_AUTH_URL` set, every surface origin on a loopback host, and both host roots `localhost` or under it (T-131) |
| `MENGANTAR_API_KEY` | optional | optional (worker) | — | When set, checkout area search and courier quotes call the real Mengantar API (read-only operations); unset = `fakeMengantar` fixture adapter. The worker's shipment booking/tracking (T-39) uses the real adapter only when this **and** `MENGANTAR_PICKUP_ADDRESS_ID` are set, else the fake booking adapter. Pass only through the secret store, never files or logs |
| `MENGANTAR_BASE_URL` | optional | optional (worker) | — | Overrides the Mengantar base URL (default in `packages/db/src/shipping/mengantar/client.ts`) |
| `MENGANTAR_WRITE_ENABLED` | never in production until approved | never until approved (worker) | — | `1` unlocks Mengantar write operations (create order, `payUnpaid`, upsert origin, …) in the client; shipment booking runs in the worker, so that is where it would take effect. Stays unset until the owner approves a write test (T-39 request/response shapes are unverified); with credentials but no flag a booking fails with a "booking disabled" message and no request is sent (`test/fulfillment.test.ts`) |
| `MENGANTAR_PICKUP_ADDRESS_ID` | — | optional (worker) | — | Platform's registered Mengantar pickup address id used for every booking (T-39). Required together with `MENGANTAR_API_KEY` for the real booking adapter; unset = fake booking adapter. In `.env.example` as a commented-out placeholder (T-47) |
| `MENGANTAR_PICKUP_TIME_ID` | — | optional (worker) | — | Optional pickup time slot id sent with bookings. In `.env.example` as a commented-out placeholder (T-47) |
| `ALLOW_COD_BOOKING` | never until Q-17 is decided | never until Q-17 is decided | — | `1` allows Mengantar booking of COD orders; unset = refused in the seller action and re-checked by the worker, the UI shows the Q-17 notice. In `.env.example` as a commented-out placeholder (T-47) |
| `MEDIA_DIR` | preset | — | — | Image default `/data/media`; mount a persistent volume there (see "Media volume") |
| `PRIVATE_MEDIA_DIR` | preset | preset (cleanup) | — | Both images default to `/data/private-media` (T-160); mount one shared volume there. T-113: buyer proof-of-transfer images (personal data), never under `MEDIA_DIR` and never served by the public media route. One absolute path on a persistent volume shared by the web app and the cleanup command, which deletes the files 90 days after the order closes (retention class `payment_proof`, D-33). Unset in production = a proof upload fails closed (see "Media volume" in `docs/RUNBOOK.md`) |
| `PAYMENT_GATEWAY` | optional | same value as web | — | Names the payment gateway of the deployment (D-79, ADR-0017). Unset or `none` = COD and bank transfer only, and none of the gateway settings is needed. A reserved or unknown name stops the start |
| `HSTS_MAX_AGE` | optional | — | — | Whole seconds, 0 to 63072000. Unset or empty = no header. Sent only on requests that arrived as HTTPS, never for a loopback host and never with `preload`. Ramp and rollback: "HSTS" below |
| `HSTS_INCLUDE_SUBDOMAINS` | optional | — | — | `1` adds `includeSubDomains` on the platform and store roots and the hosts under them; a custom domain gets the max-age only. Needs `HSTS_MAX_AGE`. A leftover `ENABLE_HSTS` is refused at the start |
| `TRUST_PROXY_REQUEST_ID` | optional | — | — | `1` only when the reverse proxy sets or overwrites `x-request-id` on every forwarded request (Traefik/Coolify do not by default — verify before enabling). With it, a well-formed inbound id (`^[A-Za-z0-9_-]{8,64}$`) is kept for log correlation; without it the app always mints its own, so a client cannot choose the id its log lines carry. Unset by default |
| `APP_ENV` | optional | — | — | Environment label in every log line and `system_log` row (`lib/log.ts`); default `production` when `NODE_ENV=production`, else `development` |
| `RELEASE_REVISION` (or `SOURCE_COMMIT`) | recommended | — | — | Release revision recorded on every log event for the Log System's attribution (`lib/log.ts`); set it to the deployed commit in the build/deploy configuration (either name is read; unset → `null`) |
| `WORKER_POLL_MS`, `WORKER_BATCH` | — | optional (worker) | — | Poll interval (default 2000, clamped 100–30000 ms; `pg_notify` wakes it earlier) and claim batch (default 10, 1–100) |
| `CART_IDLE_HOURS` | — | optional (cleanup) | — | Idle-cart age for `cleanup.ts` (default 168, integer ≥ 1) |
| `BUYER_DATA_RETENTION_DAYS` | — | optional (cleanup) | — | Enables the buyer-data retention step of `cleanup.ts` (T-43): redacts contact data of `completed`/`cancelled` orders not updated for this many days (integer ≥ 1; junk fails loudly). Unset = disabled; set only with the privacy owner's approved period (Q-11). In `.env.example` as a commented-out placeholder (T-47) |
| `DEV_OUTBOX` | never in production | — | — | `1` exposes `/dev/outbox` (stored dev mail) in a production build. Leave unset |
| `NODE_ENV` | preset | preset | preset | `production` in both images (`runner` and, since T-84, `migrate`, so the worker never silently falls back to local mail or the fake shipping partner); guards `seed.ts`, `local-roles.ts`, cookie `secure`, CSP dev allowances |
| `PORT`, `HOSTNAME` | preset | — | — | Image defaults `3000`, `0.0.0.0` |

Test-only variables (never set in a deployment): `TEST_DATABASE_URL`,
`E2E_DATABASE_URL`, `E2E_APP_DATABASE_URL`, `E2E_PLATFORM_DATABASE_URL`,
`E2E_OWNER_DATABASE_URL`, `E2E_PORT`, `E2E_DB`.

Secrets to generate per environment (never shared between staging and
production): three database passwords (`bukalaris_owner`, `bukalaris_app`,
`bukalaris_platform`), `BETTER_AUTH_SECRET`, `ORDER_LINK_SECRET`, every key ring
(`KEYRING_INTEGRATION_TOKENS` among them), and `MENGANTAR_API_KEY` (issued by the provider).

## Variables read by the build since M3 chain A and T-104..T-115 (verified against `apps/web/src` and `packages/db/src`, 2026-12-01)

All of these fail closed in production when required and missing; values only in Coolify secrets.

> **Current model notes (D-27, D-31, ADR-0013; implemented in T-104..T-106, T-115):** `KEYRING_SHIPPING_CREDENTIALS` seals each store's own Mengantar key and Webhook Secret, and `KEYRING_PAYMENT_CREDENTIALS` seals each store's own AutoLaris key. `MENGANTAR_PARTNER_SECRET_ROTATED_AT`, `MENGANTAR_PARTNER_OLD_SECRET_REVOKED`, and `MENGANTAR_ROUTING_EMAIL_DOMAIN` are legacy T-48 Partner variables unused for `seller_owned` stores (stay unset per D-31). `AUTOLARIS_CALLBACK_SECRET` keeps its role; a callback stays evidence only.

| Variable | Used by | Notes |
|---|---|---|
| `AUTOLARIS_CALLBACK_SECRET` | Web, Worker | HMAC of the signed AutoLaris callback reference (T-49, T-106), at least 32 bytes. Without it the instruction job and every callback fail closed |
| `KEYRING_BUYER_FINGERPRINT` | Web | Key ring `<id>:<base64 of 32 bytes>[,...]` for the keyed buyer contact fingerprints (T-57, T-46 voucher caps, rate-limit keys). The web server requires it at start (T-131). The worker reads it only to refuse a shipping or payment key that repeats it |
| `KEYRING_SHIPPING_CREDENTIALS` | Web, Worker | Seals each store's own Mengantar API key (`T-104`, `T-105`) and per-store Webhook Secret (`T-115`), plus legacy Partner rows (`T-48`); must differ from every other ring (checked at use) |
| `KEYRING_PAYMENT_CREDENTIALS` | Web, Worker | Seals each store's own AutoLaris H2H API key (`T-104`, `T-106`); must differ from every other ring (`packages/db/src/shipping/credentials.ts`) |
| `MENGANTAR_SANDBOX_ORIGIN`, `MENGANTAR_PRODUCTION_ORIGIN`, `AUTOLARIS_SANDBOX_ORIGIN`, `AUTOLARIS_PRODUCTION_ORIGIN` | Web, Worker | Fixed provider origins selected by each store account's `environment` (`sandbox` \| `production`, `packages/db/src/payments/provider-accounts.ts`, ADR-0013 decision 10; no free-form URL per store). Unset = fake adapter locally / fails closed in production |
| `KEYRING_INTEGRATION_TOKENS` | Web, Worker | Required (T-133, D-63). The ring of the Meta/TikTok server tokens, `<key_id>:<base64 of 32 bytes>[,...]`. The first entry seals `v2.<key id>.…` envelopes and every entry opens them (`packages/db/src/storefront/signals.ts`). The hourly `integration.tokens.reseal` (JOB-40) moves every envelope to the first entry, `v1` ones included. It may repeat `INTEGRATION_TOKEN_KEY`, its own legacy key; any other purpose's key is refused |
| `KEYRING_TAX_IDENTITY`, `IDENTITY_FINGERPRINT_KEY` | Web, Worker | Sealing of tax data and its distinct fingerprint key (T-65). Set both before sellers use Langganan: the start check does not ask for them, but the tax data form (T-202) and the faktur download fail without them |
| `KEYRING_CHECKOUT_RESUME` | Web | Signs the 7-day abandoned-checkout resume links (T-45) |
| `ACCOUNT_SEARCH_FINGERPRINT_KEY` | Web (Owner console) | Keyed digest of account-search queries in audit rows (T-63); required in production since T-131, with no fallback to `BETTER_AUTH_SECRET` |
| `ACCOUNT_SEARCH_LIMIT`, `ACCOUNT_SEARCH_WINDOW_SECONDS` | Web | Optional account-search rate limit (defaults 30 per window) |
| `AUTH_SECRET_OWNER`, `AUTH_SECRET_SELLER`, `AUTH_SECRET_AFFILIATE`, `AUTH_SECRET_BUYER` | Web | Optional per-surface auth secrets (T-70). When unset each surface derives its secret from `BETTER_AUTH_SECRET` by HMAC domain separation (`bukalaris-auth-surface:<surface>`), so a cookie of one surface never verifies on another; set explicit values to rotate one surface independently and to keep its encrypted TOTP enrolments readable when `BETTER_AUTH_SECRET` rotates |
| `ISSUE_REPORT_BURST_LIMIT`, `ISSUE_REPORT_HOURLY_LIMIT`, `ISSUE_EXPORT_MAX_ROWS` | Web (Owner console) | Optional "Lapor masalah" limits per staff member (defaults 3 per minute and 10 per hour, RL-ISSUE) and the issue export row cap (default 1000, at most 10000) (T-68) |
| `REVEAL_WINDOW_SECONDS`, `SUPPORT_RECOVERY_TTL_SECONDS` | Web | Optional: how long a protected reveal stays open (default 300) and how long a support recovery link lives (default 3600, minimum 60) |
| `MAIL_MODE`, `MAIL_PROVIDER`, `MAIL_FROM`, `MAIL_TRANSPORT_TIMEOUT_MS` | Web, Worker | Production requires `MAIL_PROVIDER` and `MAIL_FROM` and an installed matching transport; `MAIL_MODE=local` is refused in production outside the loopback harness (T-73). Since T-131 the harness also needs an explicit origin and loopback host roots; see `PROVIDER_CHECK_FAKE`. `MAIL_PROVIDER=cloudflare` is the built-in transport (T-185) |
| `CLOUDFLARE_EMAIL_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_API_TOKEN` | Worker | Required with `MAIL_PROVIDER=cloudflare` (T-185): the account that holds the sender domain, and a token with "Email Sending Write" only. The web server never needs them |
| `CUSTOM_DOMAIN_PROVIDER` | Web, Worker | `cloudflare` switches seller domains on (T-15); empty = off. Any other value refuses to start |
| `CUSTOM_DOMAIN_CNAME_TARGET` | Web, Worker | What a seller's CNAME points at; empty = `cname.<STORE_ROOT_DOMAIN>` (T-15) |
| `CLOUDFLARE_SAAS_ZONE_ID`, `CLOUDFLARE_SAAS_API_TOKEN` | Worker | Required with `CUSTOM_DOMAIN_PROVIDER=cloudflare`, refused without it (T-15): the store root's zone, and a token with "SSL and Certificates: Edit" on that zone only. The web server never needs them |
| `CLIENT_IP_HEADER` | Web | `x-forwarded-for` (default: last hop set by Traefik) or `cf-connecting-ip` (behind Cloudflare, only with the Cloudflare-only origin firewall of D-23). One header is trusted, never a mix; a typo refuses the request path loudly. Set `cf-connecting-ip` in production |
| `SUPPORT_WHATSAPP`, `SUPPORT_EMAIL` | Web | How a seller reaches the platform: a number as digits starting with `62`, and one e-mail address. Shown on Bantuan, on the suspended notices and beside the subscription note. Either may be empty; with both empty no contact is shown and the start-up check reports it without refusing. A malformed value refuses to start |
| `SCHEDULER_TICK_MS` | Worker | Periodic enqueuer tick (default 30000, 1000 to 300000); any replica may run it |
| `MENGANTAR_PARTNER_SECRET_ROTATED_AT`, `MENGANTAR_PARTNER_OLD_SECRET_REVOKED` | Worker *(legacy T-48 only)* | Legacy Partner entry gate (unused for `seller_owned` stores; stays unset per D-31) |
| `MENGANTAR_ROUTING_EMAIL_DOMAIN` | Worker *(legacy T-48 only)* | Legacy Partner routing e-mail domain (unused for `seller_owned` stores) |
| `LIVE_SYSTEM_IDENTIFIER` | restore script only | `select system_identifier from pg_control_system()` of production; makes `scripts/db-restore-rehearsal.sh` refuse to restore onto the live cluster |

## Planned variables (not read by the current build)

No variable in this table is read by the current build or listed in
`.env.example` (re-checked 2026-12-01); rows whose task delivered the variable were
moved to the tables above. Each row names the task that introduces it; that task
adds the row to the table above in the same change. Names are proposals until
then. Values live only in Coolify secrets.

> **Direction notes (D-27 to D-32; updated 2026-12-01):** `KEYRING_PAYMENT_CREDENTIALS` and the provider origins moved to the active table above (`T-104`..`T-106`). Per-store Mengantar Webhook Secrets are sealed in `store_shipping_sync` under `KEYRING_SHIPPING_CREDENTIALS` (`T-115`), so no single `MENGANTAR_WEBHOOK_SECRET` env var is used for `seller_owned` stores. `AFFILIATE_ROOT_DOMAIN` concerns deferred `T-55`, `MENGANTAR_PARTNER_*` are legacy/unused (`D-27`), and AutoLaris platform credentials are for subscription invoices only (`T-50`).

| Variable | Used by | Task | Notes |
|---|---|---|---|
| `AFFILIATE_ROOT_DOMAIN` | Web | T-55 (deferred) | Root of `<handle>.<root>` if public affiliate storefronts are built later |
| `INTERNAL_ORIGIN`, `INTERNAL_REVALIDATE_SECRET` | Web, Worker | T-69 (optional, HTTP-30) | Internal service URL of the web process, not routed publicly, and a purpose-separated secret; unused when Update Log freshness is time-based |
| `MENGANTAR_PARTNER_ID`, `MENGANTAR_PARTNER_SECRET`, `MENGANTAR_PARTNER_BASE_URL` | Worker only *(legacy)* | T-48 (unused for `seller_owned`) | Legacy Partner API credentials (ADR-0007). Unused for `seller_owned` stores (D-27, D-31) |
| AutoLaris platform credentials (names fixed with the live adapter) | Web, Worker | T-50 (subscriptions only) | Platform AutoLaris credentials for subscription invoices only (`AUTOLARIS_CALLBACK_SECRET` is in the active table above). Buyer payments use each store's own sealed key (`T-106`). Live adapter gated on owner approval |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `BACKUP_ENCRYPTION_RECIPIENT` | Backup job only | T-18 follow-up (DR-1) | Offsite dump upload (14). The recipient is a public key (the private key stays offline); never present in the web or worker environment |

### Secrets in production (fail closed)

Requirement (SEC-22 in 12-SECURITY-ARCHITECTURE; T-70 Done-when): in production
(`NODE_ENV=production`) the web, worker and migrate processes refuse to start when
a required secret is missing, empty, a `.env.example` placeholder, shorter than 32
bytes of entropy or identical to the secret of another purpose, and the error
names the variable, never the value. There is no fallback between purposes:
`ORDER_LINK_SECRET` must not fall back to a session secret, each surface has its
own session secret, and the sealing rings and the fingerprint key are distinct.
Owners: T-70 for session and link secrets, T-48 and T-65 for the rings. Test:
start each process with each required variable removed and assert a non-zero exit
that names that variable.

Current build (T-131, D-61, 2026-12-16): **met for the worker. The web server serves nothing but does
not exit.** `assertProductionSecrets` (`packages/db/src/platform/boot-secrets.ts`) runs before either
process serves or claims anything (`apps/web/src/instrumentation.ts`, `packages/db/src/worker.ts`). It
throws one error that names every problem, never a value.
- The worker then exits non-zero.
- Next keeps the web server's failed `register()`. The server stays up and answers every request with
  500 (`/api/health` included), so its health check fails.
- Required for the web server: `BETTER_AUTH_SECRET`, `ORDER_LINK_SECRET`,
  `ACCOUNT_SEARCH_FINGERPRINT_KEY`, `KEYRING_BUYER_FINGERPRINT`, `KEYRING_SHIPPING_CREDENTIALS`,
  `KEYRING_INTEGRATION_TOKENS` (T-133). The configuration check (T-160)
  also requires `KEYRING_CHECKOUT_RESUME`: the seller's recovery link of an abandoned checkout is signed with it.
- Required for the worker: `ORDER_LINK_SECRET`, `KEYRING_SHIPPING_CREDENTIALS`, `KEYRING_INTEGRATION_TOKENS`.
- With `PAYMENT_GATEWAY=autolaris` (D-79) both also need `AUTOLARIS_CALLBACK_SECRET` and `KEYRING_PAYMENT_CREDENTIALS`.
- The migrate process reads no application secret.
- The secrets the guard lists are checked when set. These are the required ones, plus
  `AUTH_SECRET_<SURFACE>`, `KEYRING_CHECKOUT_RESUME`, `KEYRING_TAX_IDENTITY`,
  `IDENTITY_FINGERPRINT_KEY` and the legacy `INTEGRATION_TOKEN_KEY`.
  - Text secrets need at least 32 characters.
  - Keys and rings go through the validators their features use.
  - No two variables may hold the same secret, whether written as text, hex or base64. The exception is
    an entry of `KEYRING_INTEGRATION_TOKENS` that repeats `INTEGRATION_TOKEN_KEY` (one purpose, D-63).
- Not checked by the guard: provider keys such as `MENGANTAR_API_KEY`, the database passwords, and
  `BETTER_AUTH_SECRETS`, which `apps/web/src/lib/auth.ts` refuses on its own.
- Outside the loopback harness (see `PROVIDER_CHECK_FAKE`), a value that carries a marker word of the
  committed development, test, CI or smoke-test values is refused: `placeholder`, `not-a-secret`,
  `not-a-real-secret`, `change-me`, `example`, or `dev-only`, `test-only`, `e2e-only`, `ci-only`,
  `verify-only`.
- `ACCOUNT_SEARCH_FINGERPRINT_KEY` no longer falls back to `BETTER_AUTH_SECRET`.
- Not covered:
  - a placeholder without a marker word;
  - entropy (only the length is checked);
  - `.env.example`, which the guard does not read.
What does fail closed: the worker does not start without a valid mail
configuration (production needs `MAIL_PROVIDER` and `MAIL_FROM`;
`packages/db/src/worker.ts`, T-73) or without `ORDER_LINK_SECRET`, which no longer
falls back to `BETTER_AUTH_SECRET` (T-126); a production web server without
`ORDER_LINK_SECRET` answers every request, `/api/health` included, with 500
(`apps/web/src/instrumentation.ts`, T-126); a host-mode auth surface without its origin
refuses to create its auth instance on first use (`apps/web/src/lib/auth.ts`); the
payment callback, checkout fingerprints and resume links refuse when their key is
missing or malformed (the "fail closed" notes in `.env.example`), and the
buyer-fingerprint, shipping and tax rings also refuse a key reused from another
purpose (`*_key_purpose_reused`), each when the key is used, not at process start.
Per-surface session secrets are distinct by derivation when no
`AUTH_SECRET_<SURFACE>` is set.

### Key ring and rotation

The sealing purposes `shipping_credentials`, `payment_credentials`,
`integration_tokens` (Meta/TikTok, T-133) and `tax_identity` each have their own
ring (implemented across T-48, T-65, T-104, T-106, T-115, T-133), so rotating one
cannot strand another. A ring is a comma-separated list of
`<key_id>:<base64 of 32 bytes>`; the first entry is the current key. Every sealed
envelope stores the `key_id`: in a column beside the ciphertext, or, for the
Meta/TikTok tokens, in the envelope itself (`v2.<key id>.…`). Decryption selects
the key by that id, and an unknown id fails closed (the credential is unusable,
never guessed). Meta and TikTok tokens sealed before T-133 (`v1.…`, no key id) open
with `INTEGRATION_TOKEN_KEY` while it is set. Rotation:

1. Generate a key and add it with a new id as the ring's second entry; deploy web
   and worker. Every instance can now open what the new key seals, and none seals
   with it yet.
2. Move the new entry to the front and deploy web and worker again; new seals use
   it, old envelopes still open. Do not prepend in one step: web and worker are
   separate services and do not switch at the same moment, and an instance still on
   the old ring cannot open what an updated one sealed (an ad event sealed so fails
   for good).
3. The hourly re-seal jobs rewrite envelopes under the current id, up to 100 per run:
   - `shipping.credentials.reseal` / JOB-23: the Mengantar keys, then the Webhook
     Secrets in `store_shipping_sync`. A seller key's fingerprint is keyed by the
     ring key, so it moves with the envelope, and so do the Webhook Secret and
     dedicated-account bindings that name it and the store's pickup registration
     (T-133).
   - `payment.credentials.reseal` / JOB-25: the AutoLaris keys.
   - `integration.tokens.reseal` / JOB-40: the Meta/TikTok tokens, `v1` ones included.
   A value that does not open under its key, or whose write the database refuses, is
   skipped and logged as `*.reseal_skipped` with its code; the sweep goes on past it
   and tries it again on the next run. A key the ring lacks is logged the same way
   with its code (`shipping_key_unavailable`, `payment_key_unavailable`,
   `integration_key_unavailable`, or `no_token_key` for a `v1` token), the sweep goes
   on past it, and the job then fails: put the key back from the offline backup, or
   have the seller enter the value again. Many values skipped as unreadable under one
   key id in one run point to wrong key bytes under that id (a typo, the wrong
   backup), not to the sellers' values: compare the key with the offline backup
   before asking any seller to enter a value again. The line names the store and
   the code; the key id is in the rows (`key_id`, `webhook_key_id`, the
   `v2.<key id>.` prefix of a token). A failed run is retried with backoff (about
   ten attempts in 40 minutes), each walking the rows still under a missing key.
4. Verify that no envelope carries the old id: `key_id` in `store_shipping_account`
   and `store_payment_account`, `webhook_key_id` in `store_shipping_sync`, and for the
   tokens `split_part(token_ciphertext, '.', 1) = 'v1'` or
   `split_part(token_ciphertext, '.', 2) = '<old id>'` in `signal_destination`; and
   that the worker logged no `*.reseal_skipped` line since the last run.
5. Remove the old entry from the ring (for the tokens, also unset
   `INTEGRATION_TOKEN_KEY` once no `v1.` envelope is left), but keep the old key in the offline backup
   until every retained database backup (14 days on-box, 30 days offsite) that
   holds envelopes under it has expired, because restoring such a backup needs it.

Losing a ring without an offline backup makes its envelopes unreadable: affected
sellers must re-enter their Meta/TikTok tokens, Mengantar keys/Webhook Secrets, or
AutoLaris keys (`SC-32`, `SC-34`). *(Legacy T-48 Partner rows, unused for
`seller_owned` stores, had operator recovery via `queueShippingAccountRecovery` on
SA-07 behind the Partner rotation gate.)* The offline key backup and its rehearsal
are in `14-SLA-DISASTER-RECOVERY.md`.

### Partner calls: egress IP and budget (legacy T-48 only — unused for `seller_owned` stores)

> **Superseded for `seller_owned` stores (D-27, D-31, D-33; implemented in T-105, T-106):** Partner calls are not made for `seller_owned` stores, so the allow-list and shared `partner:mengantar` budget below are not a launch requirement. Per D-33 item 1 (owner statement), AutoLaris has no IP allow-list (confirm on first sandbox call). The bullets below remain only for the dormant legacy Partner path.

- Production Partner API calls are accepted only from an allow-listed source IP
  (ADR-0007). Production egress IP: **not recorded.** The server exists since
  2026-12-24; before this path is ever used, record the public IPv4 here (an address is not a secret) and in
  the DR runbook (14, "Host replaced"), and have Mengantar allow it before the
  first call. A replacement host changes the IP.
- Partner calls are made by the worker only. A seller-connect action enqueues a
  job instead of calling the API from the web process, because an in-process
  serializer cannot enforce a budget shared by two processes or by replicas. A DB
  token bucket keyed `partner:mengantar` (a `rate_limit`-style row shared by every
  process) enforces the shared budget (60 requests per minute, ADR-0007,
  UNVERIFIED) and a job that cannot get budget reschedules itself with
  `next_attempt_at` instead of waiting out the 60 s lease.

## Worker and cleanup (services in `docker-compose.production.yml`)

> **Current build (D-27, D-28, ADR-0013, ADR-0014; implemented in T-103..T-106, T-113, T-115):** for `seller_owned` stores, the worker opens each store's sealed Mengantar and AutoLaris keys via `KEYRING_SHIPPING_CREDENTIALS` and `KEYRING_PAYMENT_CREDENTIALS` (booking is a seller action on the order), runs parcel tracking/sync (`JOB-37`), payment status checks (`JOB-25`), affiliate payable release (`JOB-38`), and bank-transfer expiry; cleanup also purges expired `PRIVATE_MEDIA_DIR` proof files after 90 days (`T-113`). Buyer order-status e-mail links use the store's primary host (`primaryStoreLinks`, `T-103`, T-15). `MENGANTAR_API_KEY` / `MENGANTAR_PICKUP_ADDRESS_ID` / `ALLOW_COD_BOOKING` apply only to legacy `platform_held` stores.

The outbox worker is a long-running second process (`packages/db/src/worker.ts`, T-32). It runs from the
**`migrate` image stage**, not the web image: the web image holds only the Next.js standalone output and has no
`packages/db/src` (T-84 runs the worker and cleanup this way in `pnpm verify:docker`, with `NODE_ENV=production` coming from the image). One Coolify application or
service from the same Dockerfile, target stage `migrate`, with the command overridden to `node src/worker.ts`, no domain, exactly one replica (claims use
`FOR UPDATE SKIP LOCKED`, so more replicas are safe but unnecessary), env
`PLATFORM_DATABASE_URL`, the per-surface origins (`OWNER_ORIGIN`, `APP_ORIGIN`, `CHECKOUT_ORIGIN`; `BETTER_AUTH_URL` only as the local fallback), `STORE_ROOT_DOMAIN` (buyer e-mail links name the store host, T-103), `ORDER_LINK_SECRET`,
`KEYRING_INTEGRATION_TOKENS` (and, until its tokens are moved, the legacy `INTEGRATION_TOKEN_KEY`), optional `SIGNALS_LIVE`, `WORKER_POLL_MS`,
`WORKER_BATCH`, and for shipment booking/tracking (T-39) `MENGANTAR_API_KEY`,
`MENGANTAR_PICKUP_ADDRESS_ID`, optional `MENGANTAR_PICKUP_TIME_ID` (writes stay
locked without `MENGANTAR_WRITE_ENABLED=1`; COD needs `ALLOW_COD_BOOKING=1`). It logs JSON lines, stops gracefully on SIGTERM and retries
while the database is unreachable. Without it, transfer orders never receive a
payment instruction, no order e-mail is sent and no ad signal is delivered, and no shipment is booked or tracked.

Cleanup (`node src/cleanup.ts` in the `migrate` image, T-30/T-38) runs once and exits:
schedule it at least every 15 minutes (Coolify scheduled task or cron; T-45) with
`PLATFORM_DATABASE_URL` and optional `CART_IDLE_HOURS`; the buyer-data
retention step runs only when `BUYER_DATA_RETENTION_DAYS` is set. The worker and
cleanup command paths do not move when T-51 reorganises `packages/db/src`
(ADR-0008 keeps `worker.ts` and `cleanup.ts` as root entry points). The worker now runs JOB-21's periodic enqueuer and scheduler heartbeat (T-74) in its normal loop; `--once` does not tick it. Only imported registrations run: ARCH-5 lists actual handlers and disabled/stub boundaries. Future Compliance, statement and Update Log jobs do not exist merely because a scheduler exists. Cleanup stays an external one-shot; each run records its result and `/admin/ops` shows the last good and the last failed one (T-205), late after 20 minutes without a good run. Nothing sends an alert yet (T-79). Since T-84, `pnpm verify:docker` runs both processes from the built `migrate` image as `bukalaris_platform` on its scratch database: the worker must complete one safe queued job (`approval.expire` on an expired fixture request), record the scheduler heartbeat and stop on SIGTERM with exit 0 and no process-level error lines (individual job outcomes are info-level, so this does not mean every scheduled job succeeded); cleanup must exit 0, delete exactly the one idle fixture cart and report buyer-data retention disabled. `VERIFY_BREAK=worker|effect|cleanup` proves each check fails.

## Database roles (once per database, before the first migration)

Five roles (ADR-0005 and its 2026-10-28 amendment, `docs/tracks/rls.md`, `docs/tracks/t59-rls.md`). `BYPASSRLS`
can only be granted by a superuser, so this is a DBA step on the Coolify Postgres (as the `postgres` user), not a
migration. Generate three passwords (`openssl rand -base64 32`), store them in Coolify secrets only, and make the
application database owned by the owner role. Only three roles can log in; the two `NOLOGIN` roles own database
objects and never hold a connection:

```sql
CREATE ROLE bukalaris_owner LOGIN BYPASSRLS PASSWORD '<owner secret>';
CREATE ROLE bukalaris_app LOGIN NOBYPASSRLS PASSWORD '<app secret>';
CREATE ROLE bukalaris_platform LOGIN BYPASSRLS PASSWORD '<platform secret>';
CREATE ROLE bukalaris_restricted NOLOGIN NOBYPASSRLS;   -- owns restricted tables; reached only through definer functions
CREATE ROLE bukalaris_resolver NOLOGIN BYPASSRLS;       -- owns the narrow cross-store resolver functions (SELECT only)
GRANT bukalaris_restricted TO bukalaris_owner;          -- the migrator must be able to create objects owned by them
GRANT bukalaris_resolver TO bukalaris_owner;
ALTER DATABASE bukalaris OWNER TO bukalaris_owner;      -- or CREATE DATABASE … OWNER bukalaris_owner
```

`bukalaris_restricted` MUST stay `NOBYPASSRLS`: only the resolver reads across stores. Migration 0011 refuses to run
when the roles are missing, when the owner is not a member of both, or when `bukalaris_restricted` bypasses RLS. The
role names are fixed (migrations grant to them by name). Local development uses the same statements with
placeholder passwords equal to the role names (`packages/db/docker/05-roles.sql`).

Public host and store lookups run on the app pool through the resolver functions, so `PLATFORM_DATABASE_URL`
serves only the Owner console and the worker. Because restricted tables and the definer functions are owned by the
no-login roles, every backup and restore keeps owners and ACLs (14 restore rules); `scripts/db-restore-rehearsal.sh`
and `pnpm verify:docker` compare the result with the isolation registry. Migration 0011 is the **expand** step: it
leaves the platform login's old table-wide grants in place so the previous web version keeps working during a rolling
deploy. The **contract** step (`packages/db/drizzle-pending/t59-contract.sql`) is NOT part of the migrations and
needs the owner's approval (D-22 item 4, TASKS T-59). A `REVOKE` that the previous web version still needs is always
a contract migration that runs after the new version is serving (15 DEL-2).

## Migration step (before the new web version)

> **In use: the Compose stack.** `docker-compose.production.yml` runs `migrate` first and starts web, worker and cleanup only when it succeeded. The separate application below is the alternative for a setup without Compose.

Command (runs `node src/migrate.ts` as the schema owner, idempotent):

```bash
docker run --rm --network <coolify-private-network> -e MIGRATION_DATABASE_URL=… bukalaris-migrate
```

Why not Coolify's "Pre-deployment command" field: per the Coolify docs it runs
in the **current (old)** application container before replacement and is
**skipped on the first deployment**, so it would run the old code's
migrations. "Post-deployment" runs in the new container only **after** the
deployment is marked complete (traffic already on the new version) and its
failure does not fail the deploy. Plan instead:

1. A second Coolify application from this repository, Dockerfile build pack,
   target stage `migrate` (Coolify supports a Dockerfile target build stage),
   no domain, `MIGRATION_DATABASE_URL` only. Run/deploy it first; it exits after
   "migrations applied".
2. Then deploy the web application. Gate (2) on (1) succeeding.
3. Migrations follow expand/contract (15-DELIVERY-MIGRATIONS DEL-2) so the old
   web version keeps working between (1) and (2); grant `REVOKE`s are contract
   migrations applied after the new web version serves traffic.

## Web application

- Build pack: Dockerfile, file `apps/web/Dockerfile`, build context = repo
  root, final stage (`runner`). Exposed port 3000.
- Health check: path `/api/health` (liveness, no DB call). The image also has
  a Dockerfile `HEALTHCHECK` using busybox `wget` on `127.0.0.1:3000/api/health`.
- Zero-downtime swap (adopted from Etalashop ADR 0017; **not** with the Compose stack in use, which
  stops for a moment at each deploy): keep consistent
  container naming and configure `start_interval: 2s` on the container
  healthcheck so Traefik cuts traffic over as soon as the new container answers
  `/api/health` (reducing the swap window to ~7–8 s), while `migrate` runs as a
  separate pre-deploy step rather than blocking routed app startup.
- Never run migrations from the web container on boot.

## Domains, DNS and TLS (Q-8 open; needs DNS approval)

- **Target host map (D-28, ADR-0014; implemented locally in T-70, T-102, T-103, T-110; nothing deployed):**
  - Platform root `PLATFORM_ROOT_DOMAIN` = `bukalaris.com`: exact platform hosts `owner.bukalaris.com` (Owner console; `berkah` and `bos` retired, reserved-unused), `app.bukalaris.com` (Seller Admin), `affiliate.bukalaris.com` (Affiliate Portal, T-110), `buyer.bukalaris.com` (future Buyer Portal), `checkout.bukalaris.com` (PR-16 independent-storefront hand-off only), `logs.bukalaris.com` (public product Update Log, T-69).
  - Storefront root `STORE_ROOT_DOMAIN` = `bukalaris.id`: native storefronts `<slug>.bukalaris.id` (including their cart, checkout, confirmation, `/o/<token>`, and `/r/<token>`, T-103); `cname.bukalaris.id` is the single CNAME target for seller custom domains (subdomains only) and never resolves to a store; apex and `www` of `bukalaris.id` redirect `GET`/`HEAD` to `https://bukalaris.com` (T-102).
  - Reserved platform labels (never claimable as store slugs or affiliate handles on either root): `owner`, `berkah`, `bos`, `app`, `affiliate`, `buyer`, `logs`, `checkout`, `cname`, `www`, `api`, `mail`, `status`, `docs`, `assets`, `cdn`. Both domains are registered per owner statement (D-31); DNS records, zones and TLS certificates stay UNVERIFIED until provisioned.
- **Admin + checkout:** one auth host per surface (`OWNER_ORIGIN`, `APP_ORIGIN`, `AFFILIATE_ORIGIN`, `BUYER_ORIGIN`, `CHECKOUT_ORIGIN`); apex path mode (`/admin`, `/seller`, `/s/<store>`, `/checkout`) answers 404 whenever the platform root is not a local domain.
- **Storefronts (`*.bukalaris.id`):** wildcard `*.<STORE_ROOT_DOMAIN>` points to the server and is attached to the web application; `src/proxy.ts` maps the subdomain to a store. Needs its own zone and wildcard certificate (Cloudflare Universal SSL or DNS-01). HSTS `includeSubDomains` is scoped per registrable domain; custom domains get HSTS without it (T-94).
- **Affiliate storefronts (deferred, T-55):** no host reserved yet (`D-29`, `D-31`). If built later as `<handle>.affiliate.<root>`, note two-label depth requires Cloudflare Advanced Certificate Manager or DNS-01 wildcard `*.affiliate.<root>`.
- **Exact platform hosts (`bukalaris.com`):** each exact host (`owner`, `app`, `checkout`, `affiliate`, `buyer`, `logs`, apex) is served by the shared rule below; `www.bukalaris.com` redirects to the apex (`HTTP-33`).
- **Client IP topology (chosen by D-23: Cloudflare in front, see "Chosen edge topology"):** trust `CF-Connecting-IP` (`CLIENT_IP_HEADER=cf-connecting-ip`) only when the Vultr Firewall accepts 80/443 from Cloudflare ranges alone. Record allowed Cloudflare ranges here once provisioned: **not recorded; the server exists, its firewall must be read and set before DNS points at it ("First public deploy", step 6).**

- **One proxy rule (replaces a router per host; tried on a local Traefik 3.7 on 2026-12-24).** File `/data/coolify/proxy/dynamic/bukalaris.yaml`. It takes the apex and one label below each root; the app then answers 421 or 404 for a name it does not know. The two Origin CA certificates cover the same names. Install the file and the certificates before DNS points at the server.

```yaml
tls:
  certificates:
    - { certFile: /traefik/certs/bukalaris.com.pem, keyFile: /traefik/certs/bukalaris.com.key }
    - { certFile: /traefik/certs/bukalaris.id.pem, keyFile: /traefik/certs/bukalaris.id.key }
http:
  routers:
    bukalaris:
      entryPoints: [https]
      rule: 'HostRegexp(`^([a-z0-9-]+[.])?bukalaris[.](com|id)$`)'
      priority: 100
      service: bukalaris-web@docker
      tls: {}
```

### Seller domains (T-15; off until these steps are done)

Provider: Cloudflare for SaaS custom hostnames on the `bukalaris.id` zone. The
seller creates one record, a CNAME from `www.<their domain>` to
`cname.bukalaris.id`; the worker creates the hostname and Cloudflare issues the
certificate buyers see. Nothing of this exists live yet.

What the server needs. A request for a seller's domain arrives with that domain as
Host and as SNI, so the rule above, which knows our two roots only, answers 404. Add
a second router and a default certificate to the same file (written from the Traefik
documentation, not tried yet):

```yaml
tls:
  stores:
    default:
      defaultCertificate: { certFile: /traefik/certs/bukalaris.id.pem, keyFile: /traefik/certs/bukalaris.id.key }
http:
  routers:
    seller-domains:
      entryPoints: [https]
      rule: 'PathPrefix(`/`)'
      priority: 1
      service: bukalaris-web@docker
      tls: {}
```

Priority 1 is below every rule that names a host, so the Coolify panel and other
applications keep theirs. The web application answers 404 for a host no store is
served on. Keep the firewall open to Cloudflare's ranges only: this rule accepts any
Host header.

Certificate at the origin, UNVERIFIED: under Full (strict) the origin certificate
must be valid and [name the requested or the target hostname](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-526/).
The Origin CA certificate for `*.bukalaris.id` names the CNAME target, so it should be
accepted when Traefik presents it for an SNI it does not know, but Cloudflare's pages
do not say so for custom hostnames. Step 6 proves it. A 526 there means it is not
accepted: stop, and do not lower the SSL mode of the zone.

Owner steps, in this order:

1. Cloudflare, `bukalaris.id` → SSL/TLS → Custom Hostnames: enable Cloudflare for
   SaaS (asks for a payment method).
2. DNS of `bukalaris.id`: a proxied `A` record `fallback` to the server, and a
   proxied `CNAME` record `cname` to `fallback.bukalaris.id`.
3. Custom Hostnames → Fallback Origin: `fallback.bukalaris.id`; wait for Active.
4. API token: permission "SSL and Certificates: Edit" ("Write" in the API), zone
   `bukalaris.id` only. Not the mail token: the worker does not start when they are
   equal.
5. Server: add the router and the default certificate above. Coolify: set
   `CUSTOM_DOMAIN_PROVIDER=cloudflare`, `CLOUDFLARE_SAAS_ZONE_ID` and
   `CLOUDFLARE_SAAS_API_TOKEN`, then redeploy.
6. Connect one domain of your own under Seller Admin → Pengaturan → Domain, wait for
   Aktif, open it, and place a test order before telling sellers.

To switch it off, empty the three variables: sellers can no longer add or check a
domain; domains that are already served stay served.

Price: 100 custom hostnames are included on the Free, Pro and Business plans, each
further one is USD 0.10, at most 50,000
([plans](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/),
read 2026-12-25; the page does not state the billing period). A hostname counts until
it is deleted, waiting ones included; hence 5 per store and the 7-day limit on
waiting claims.

## Media volumes (product images and private buyer proofs)

> **Storage boundaries (D-30, D-32, D-36; implemented in T-111, T-112, T-113):** digital products store no files on Bukalaris (seller-hosted access links only). Two distinct persistent volumes are required on the web application:
> 1. **Public product images (`MEDIA_DIR`, default `/data/media`):** owned by fixed uid/gid `10001:10001` (`app`), served via public media routes.
> 2. **Private buyer proof-of-transfer images (`PRIVATE_MEDIA_DIR`, T-113):** required in production, mounted on **both** the web container and the cleanup task at the same path (never under `MEDIA_DIR`), owned by `10001:10001`, served only through authenticated/signed attachment routes (`HTTP-34`, `HTTP-35`), purged 90 days after order close, and backed up as personal data.

- Coolify: add persistent storage entries for `/data/media` (web) and the separate `PRIVATE_MEDIA_DIR` path (shared by web and cleanup). For host bind mounts run `chown 10001:10001 <host dir>` once.
- One web replica only while media is on local disk (no shared storage);
  the upgrade path is an object-store adapter behind the same media key.
- Back up both volumes together with the database (`docs/RUNBOOK.md` "Backup").
- Local proof: `pnpm verify:docker` mounts a throwaway volume at `/data/media`
  and writes to it as `app`.

## PostgreSQL and backups

- Coolify-managed PostgreSQL 17, private network only, no public port.
- Scheduled backups to Cloudflare R2 with `scripts/backup-offsite.sh` (setup:
  `docs/RUNBOOK.md` "Offsite copy"). Startup baseline decided
  by D-19: 99.5 % availability target, hourly encrypted `pg_dump` (RPO 1 hour), RTO
  4 hours proven by a restore rehearsal; these are internal targets, no SLA is
  promised to sellers unless the owner publishes one. Retention durations remain
  Q-11. A restore rehearsal into a scratch database is required before a pilot
  (14-SLA-DISASTER-RECOVERY DR-1).
- Local tooling exists and was rehearsed on a dev database (`docs/RUNBOOK.md`
  "Backup" / "Restore rehearsal"): `scripts/db-backup.sh` (pg_dump custom
  format; **owners and ACLs are kept on purpose**, because the role grants are
  part of tenant isolation and a dump without them restores a database the app
  role cannot read) and `scripts/db-restore-rehearsal.sh` (restore into a scratch
  DB, per-table row-count comparison, orphan check, RLS check, drop). Never add
  `--no-owner` or `--no-acl`. The same two commands run against the Coolify
  Postgres container with `DB_CONTAINER=<container name>`; production restores
  need explicit approval and never go into a shared test environment (DR-1).
  The restore rules (grants per role, erasure replay, payout freeze and
  reconciliation) are in 14-SLA-DISASTER-RECOVERY, and the roles must exist on
  the target cluster before a restore (see "Database roles"). Offsite copies are
  encrypted before upload (decided, D8 / D-19); the R2 variables are in
  "Planned variables".

## Pre-go-live gates (updated 2026-12-01 for D-27 to D-39)

- **Providers (`seller_owned` stores, T-104..T-106, T-115):** production calls on seller keys are switched on per provider (`SA-07` `/admin/shipping` for Mengantar; `SA-35` `/admin/settings/providers` for AutoLaris) only after (a) a recorded sandbox pass with owner approval (ADR-0013 decision 34) and (b) recorded legal/privacy adviser review of seller terms (`T-116`). Each store's AutoLaris payment-only profile is requested by hand and confirmed per store (`D-31`, `RUNBOOK.md`). Per `D-33` item 1 (owner statement), AutoLaris needs no IP allow-list (confirm on first sandbox call).
- **One-time links (C52):** the proxy log check of `docs/RUNBOOK.md` "One-time links and access logs" has passed on the real server.
- **Legal/policy wording:** adviser review of seller terms and D-33 privacy position (`T-116`, currently DRAFT v1) before switching provider production calls on; owner-approved non-draft affiliate programme terms and affiliate notice (`D-39 E`, currently DRAFT v1) before live affiliate use.
- **Repository visibility (`D-31`):** GitHub repository stays public for now; re-confirm with owner before adding any production secret, customer data or deployment configuration.
- **Q-10 & recovery objectives:** checkout defaults and unpaid-order expiry decided (`D-5`, `T-35`, `D-84`); recovery objectives decided (`D-19`: RPO 1 h, RTO 4 h; retention durations stay `Q-11`); `scripts/db-restore-rehearsal.sh` must be repeated against the target Coolify Postgres, covering `MEDIA_DIR` and `PRIVATE_MEDIA_DIR` volumes as well.
- **Auth & host forwarding:** per-surface origins, secrets and `__Host-` cookies (`T-70`, `T-102`, `T-103`, `T-110`, `T-124`) and shared Postgres rate limits (`T-83`, `D-26`) are built locally; production needs `CLIENT_IP_HEADER=cf-connecting-ip` behind the Cloudflare-only origin firewall (`D-23`) and `GET /api/health` returning `200` (not `421`, `D-25`) on every surface host.
- **Database roles & T-59 contract:** create the five roles by hand before first migration (see "Database roles"); apply `t59-contract.sql` after initial rollout with owner approval (`D-22`).
- **Logging, worker, cleanup & e-mail:** external log sink/alerting (`16-OBSERVABILITY`), worker (`node src/worker.ts`) with JOB-21 heartbeat alert, cleanup (`node src/cleanup.ts`, ≥ every 15 min), and real mail transport with SPF/DKIM/DMARC (`Q-16`, `T-73`).
- **Secrets & key rings:** generate fresh production values for every ring (`KEYRING_SHIPPING_CREDENTIALS`, `KEYRING_PAYMENT_CREDENTIALS`, `KEYRING_BUYER_FINGERPRINT`, `KEYRING_CHECKOUT_RESUME`, `KEYRING_INTEGRATION_TOKENS`, `ORDER_LINK_SECRET` — no fallback since `T-126`, `BETTER_AUTH_SECRET`, `AUTOLARIS_CALLBACK_SECRET`) and rehearse the offline key backup before storing any live seller key.
- **Two DNS zones & TLS (`D-28`):** `bukalaris.com` (exact platform hosts) and `*.bukalaris.id` (native storefronts) provisioned and verified before routing live traffic. (`*.affiliate` cert concerns deferred `T-55` only.)
- **Legacy `platform_held` / Partner gates (NOT launch gates for `seller_owned` stores):** `Q-17` COD custody, Mengantar Partner Secret rotation (`D-31` accepted exposure; dormant Partner gate keeps path closed), Partner egress IP allow-list, and post-restore seller payout freeze (`payout_control.frozen`) apply only if a legacy platform-held mode ever returns.

## Rollback

1. Choose the last good commit. It must work with the schema as it is now: migrations are not undone. Migrations here only add, so the previous
   release normally does; read the migrations in between, and fix forward when one of them removes or tightens something.
2. Redeploy that commit in Coolify. Web, worker and cleanup go back together: they share the commit, and a new worker beside an old web version was never tested.
3. Run the probe, sign in, open one store and one order, and look at failed jobs on `/admin/ops`.
4. Write down what failed. A repair goes through a pull request like any other change.

A code rollback never reverts data; fix
forward with a new migration. Contract migrations (grant `REVOKE`s, drops) only
run after the new version is serving, so they are never undone by redeploying
the old image.
