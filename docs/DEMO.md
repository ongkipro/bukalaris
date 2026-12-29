# Demo data (local only)

`pnpm db:seed:demo` fills a **local** database with four fictional Indonesian
merchants configured in the launch seller-owned model (COD + seller bank
transfer, no payment gateway required), complete with generated WebP product
photos, store logos, promo banners, collections, CMS pages, custom navigation
menus, published landing pages (picture, video, quantity price), live vouchers, running 7-day flash sales,
approved product reviews with seller replies, ad destinations, real orders in
every status, about four months of past orders and visit totals, booked fake
shipments and Log System events. A full run takes about a minute and a half.

It is for local development and seller presentations. It does not touch the e2e
fixture (`pnpm db:seed`), and both can live in the same database.

## Run

```bash
docker compose up -d db
pnpm db:migrate
pnpm db:seed:demo            # works with no payment gateway configured; no-op when already seeded
pnpm db:seed:demo --reset    # delete every demo row and media folder, then seed again
pnpm dev                     # storefront: /s/demo-mode-harian or http://demo-mode-harian.localhost:3000
```

Code: `packages/db/src/demo/` (`data.ts` content, `history.ts` past orders and visits, `images/` committed WebP
assets, `png.ts` fast-test fallback, `seed-demo.ts` seed + CLI). Test:
`packages/db/test/demo.test.ts`.

The seed refuses to run when:

- `NODE_ENV=production`;
- `MENGANTAR_PRODUCTION_ORIGIN` is set (demo shipments must stay on the local fake adapter);
- any configured database host is not loopback (`localhost`, `127.0.0.1`, `::1`) or a Unix socket;
- the database name does not start with `bukalaris`;
- the database name ends in `_e2e` (the Playwright database must hold exactly `seed.ts`).

It uses the real role split (ADR-0005): `PLATFORM_DATABASE_URL`
(`bukalaris_platform`) for platform setup and outbox draining, `DATABASE_URL`
(`bukalaris_app`) for store-scoped services (`updateStoreSettings`,
`setStoreLogo`, `createProduct`, `addProductMedia`, `saveVoucher`,
`saveFlashSale`, `savePromoHub`, `saveMenu`, `submitReview`, `setReviewStatus`,
`answerReview`, `placeOrder`, `transitionOrder`, `confirmBankTransfer`,
`bookShipment`, …), and `MIGRATION_DATABASE_URL` (`bukalaris_owner`) for
owner-only reset erasures. Raw SQL is limited to what no service owns:
credential users, staff memberships, temporary seed sessions, back-dating order
timestamps and `--reset` cleanup.

Idempotence: a complete demo (4 `demo-*` stores plus its `demo: …` log events)
is skipped; an interrupted partial run is wiped and rebuilt automatically. Reset
markers: store slug `demo-*`, e-mail `@demo.bukalaris.local`, log message
`demo: …`.

## Logins

Password for every demo login: `bukalaris-demo-123` (local-only placeholder).

| E-mail | Role | Store |
|---|---|---|
| `admin@demo.bukalaris.local` | Platform operator (`logs.read` + local console caps; enrols TOTP on first login before `/admin` opens) | Platform |
| `owner-mode@demo.bukalaris.local` / `staff-mode@demo.bukalaris.local` | Owner / staff | Mode Harian |
| `owner-dapur@demo.bukalaris.local` / `staff-dapur@demo.bukalaris.local` | Owner / staff | Dapur Bunda Frozen |
| `owner-glow@demo.bukalaris.local` / `staff-glow@demo.bukalaris.local` | Owner / staff | Glow Skin Lokal |
| `owner-gadget@demo.bukalaris.local` / `staff-gadget@demo.bukalaris.local` | Owner / staff | Gadget Hub Aksesoris |
| `afiliasi@demo.bukalaris.local` (signs in at `/affiliate/login`) | Affiliate with links | member of Mode Harian, application waiting at Glow Skin Lokal |

Sign-in is rate limited (3 per 10 s per IP) on a production build.

## What exists

| Store (slug) | Theme / Accent | Products (active + draft) | WebP assets (media + logo) | Voucher (public) | Free shipping | Ad destinations |
|---|---|---|---|---|---|---|
| Mode Harian (`demo-mode-harian`) | `responsive` / `rose` | 12 (11 + 1) | 18 + 1 | 10% (min Rp 150.000, max Rp 30.000) | ≥ Rp 250.000 | Meta, TikTok, Google |
| Dapur Bunda Frozen (`demo-dapur-bunda`) | `mobile` / `emerald` | 12 (11 + 1) | 18 + 1 | Rp 10.000 (min Rp 75.000) | ≥ Rp 120.000 | — |
| Glow Skin Lokal (`demo-glow-skin`) | `responsive` / `rose` | 13 (12 + 1) | 19 + 1 | 15% (min Rp 120.000, max Rp 25.000) | ≥ Rp 200.000 | — |
| Gadget Hub Aksesoris (`demo-gadget-hub`) | `responsive`, theme Galeri / `indigo` | 14 (13 + 1) | 20 + 1 | Rp 15.000 (min Rp 100.000) | ≥ Rp 200.000 | Meta |

Totals across all 4 stores: **51 products** (47 active, 4 drafts), **86 variants**,
**79 committed WebP files** (`2.3 MB` total in `packages/db/src/demo/images/`,
all ≤ 120 KB; 75 `media` rows + 4 store logos uploaded into `MEDIA_DIR`, default
`apps/web/var/media`), **12 collections**, **12 CMS pages**, **8 custom menus**
(header with collection submenu + footer per store), **4 published landing pages**,
**4 live vouchers**, **4 running 7-day flash sales** (plus an ended one with sales per store), **4 enabled promo hubs**,
**16 product reviews** (12 shown with 4 seller answers, 4 waiting moderation),
**624 real orders** across 9 statuses, **480 days of visit totals** (120 per store), **4 booked fake shipments**, **4 feed
tokens**, and **8 Log System events**.

- **Pictures:** Square `1000 × 1000` product photos for every active product, a
  second angle (`-2.webp`) for the first three active products per store, a
  `1500 × 500` (3:1) promo hub banner, and a `512 × 512` store logo. Draft
  products have no photos. All uploads pass through `addProductMedia` and
  `setStoreLogo`. When an asset file is missing or `imageSize` is passed (for
  fast tests), the seed falls back to `png.ts`. The covers of Gadget Hub are
  cut into different shapes while seeding (`crop` in `data.ts`), so its theme Galeri
  shows a wall.
- **Seller-owned launch setup (no gateway required):** Each store has accepted
  current seller terms, configured a local fake Mengantar account, pickup area
  (Bandung, Jakarta Pusat, Surabaya), pickup address, courier rules (`JNE` with
  COD, `SiCepat` prepaid), and a fictional store bank account (`BCA`, `BRI`,
  `MANDIRI`, `BNI`). `sellerSetupChecklist` reports complete with `PAYMENT_GATEWAY`
  unset.
- **Promotions & reviews:** Every store has one active public voucher (auto-generated
  code shown on `/s/<slug>/promo` and `/seller/promotions`), one running 7-day
  flash sale on 3 variants (6 in Mode Harian) with stock caps, an enabled promo hub featuring its
  3:1 banner and automatic free-shipping threshold, and 4 reviews submitted from
  completed demo orders (3 approved including 1 seller reply, plus 1 waiting for
  moderation in Seller Admin).
- **Content & navigation:** 3 published CMS pages (`Tentang Kami`, `Cara Belanja`,
  `Kebijakan Pengembalian`), 3 collections, custom header (with collection
  submenu) and footer menus, and 1 published landing page (`promo-pekan-ini`)
  tailored to each store's flagship product and accent colour, with a hero and a detail picture
  (`1200 × 900`), a video with its own cover (`1280 × 720`, the video is a stand-in: Big Buck Bunny of the
  Blender Foundation) and a quantity price on the flagship product.
- **Orders & shipping:** 16 real (`testOrder = false`) COD and bank-transfer
  orders per store in the last 30 days (WIB) for the work lists, covering `completed`,
  `shipped`, `processing`, `placed`, `awaiting_confirmation`, `on_hold`,
  `cancelled` (including COD rejected) and `awaiting_payment`. Covers COD risk
  signals (repeat buyer with an earlier rejected order, incomplete address) and
  a no-COD area (Wamena, transfer only). One paid `placed` bank-transfer order
  per store has a booked fake shipment with initial tracking events.
- **Past orders and visits (`history.ts`, T-180):** 140 more orders per store over
  112 days, busier in the evening and at the weekend, with repeat buyers, both
  couriers, returned and cancelled parcels, voucher orders and an ended flash
  sale. Each order names its source. 120 days of `store_traffic_daily` and
  `product_traffic_daily` fit them: visits ≥ product ≥ cart ≥ checkout ≥ orders
  for every day, source and device. One product is viewed and never sold, two
  are down to 3 or fewer per variant. These visits are invented, like the orders.
  Ads open the store's landing page: those visits and the orders of its product
  from them fill the results on `/seller/landing-pages` (T-204).
- **Outbox & logs:** Outbox jobs settle once during seeding (dev mail outbox
  entries, simulated ad signals when `KEYRING_INTEGRATION_TOKENS` is set, fake
  shipment bookings). 8 `demo:` warn/error events populate `/admin/logs`.

All people, phones (`0812-0000-xxxx`), addresses (`Jl. Contoh …`), bank numbers
(`0000xxxxxx`), store names, e-mails (`@demo.bukalaris.local`) and provider keys
are fictional.

## Walkthrough for showing an invited seller

A 10-minute demo script using **Mode Harian** (`demo-mode-harian`) after
running `pnpm db:seed:demo` and `pnpm dev`:

### 1. Buyer side (no login)

1. Open `/s/demo-mode-harian` to show the storefront: logo, custom header
   menu with collection submenu, product grid with product pictures and flash-sale
   badges. Open `/s/demo-dapur-bunda` in another tab (or narrow viewport) to
   contrast the `mobile` theme and `emerald` accent.
2. Open `/s/demo-mode-harian/products/kaos-oversize-heavy-cotton`
   to show two product angles, variant selector, live flash-sale price with
   remaining stock cap, and approved buyer reviews with the seller's reply.
3. Open `/s/demo-mode-harian/promo` to show the 3:1 promo banner, live
   7-day flash-sale countdown and stock bar, automatic free-shipping threshold,
   and a public voucher ready to copy.
4. Open `/s/demo-mode-harian/lp/promo-pekan-ini` to show a single-product
   campaign landing page (pictures, benefits, video, steps, testimonials, guarantee, flash sale and quantity price in the order block).
5. Add a product to cart, open `/checkout`, choose a Bandung address (shows COD
   and bank transfer; switch to Wamena to show transfer-only fallback), apply
   the copied voucher, place the order, then show the buyer status link
   (`/o/<token>`) and dev mail outbox (`/dev/outbox`).

### 2. Seller side (`owner-mode@demo.bukalaris.local`)

1. Sign in at `/login` with `owner-mode@demo.bukalaris.local` /
   `bukalaris-demo-123` and open `/seller`. Show real 30-day figures, pending
   COD actions, and the completed setup checklist (no payment gateway needed).
2. Open `/seller/orders`: filter by status, open a pending COD order to point
   out the risk indicators (repeat cancelled buyer, incomplete address), open a
   bank-transfer order waiting for confirmation, and open the `placed` transfer
   order with its booked fake shipment and tracking history.
3. Walk through store management:
   - `/seller/products` — 11 active products with photos plus 1 draft.
   - `/seller/promotions`, `/seller/promotions/flash-sales`, and
     `/seller/promotions/hub` — live voucher, 7-day flash sale with stock cap,
     and banner/free-shipping settings.
   - `/seller/customers/reviews` — 3 approved reviews (1 answered) plus 1
     waiting review you can approve and reply to live.
   - `/seller/navigation`, `/seller/landing-pages`, `/seller/theme`,
     `/seller/shipping`, and `/seller/payments` (store BCA account).
4. Optional: sign in as `staff-mode@demo.bukalaris.local` to show staff access
   boundaries (operational work allowed; owner-only finance/settings blocked).

### 3. Owner / Operator side (`admin@demo.bukalaris.local`)

1. Sign in at `/login` with `admin@demo.bukalaris.local` / `bukalaris-demo-123`
   and finish the one-time local TOTP setup.
2. Open `/admin` and `/admin/stores` to show all four demo stores, then open a
   store detail view (`/admin/stores/<id>`).
3. Open `/admin/logs` (8 recent `demo:` warn/error events), `/admin/ops`
   (worker/outbox health), and `/admin/audit` (real audit trail recorded by the
   seed).

## Not seeded

Still exercised manually through the UI if needed:

- digital products and access grants (T-105);
- affiliate arrears past the limit, disputes and corrections (T-110, `/admin/affiliates/arrears`); memberships, commissions and two payments are seeded;
- buyer data export / redaction requests (`/seller/privacy`).

## Mockups (static, archived history)

Historical HTML mockups in `docs/archive/mockups/` predate the current
subscription (T-50) and seller-run affiliate (T-110) implementations and are
kept only as archived reference, not as current UI evidence.
