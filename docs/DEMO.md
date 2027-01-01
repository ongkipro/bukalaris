# Demo data (local only)

`pnpm db:seed:demo` fills a **local** database with six fictional Indonesian
stores that differ in trade, theme, age and subscription, all in the launch
seller-owned model (COD + seller bank transfer, no payment gateway required).
They have product photos, logos, pages, menus, a landing page, vouchers, flash
sales, reviews, orders in every status, past orders with visits that fit them,
costs, COD payouts, notes and booked fake shipments. Beside them stand four
affiliates and two operators with cases and approvals in the Owner console. A
full run takes about two minutes.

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

Code: `packages/db/src/demo/` (`data.ts` content, `history.ts` past orders and visits, `affiliate.ts` affiliates,
`platform.ts` subscriptions and Owner console work, `reviews.ts` the words of most reviews, `images/` committed WebP assets, `png.ts` fast-test fallback, `seed-demo.ts` seed + CLI). Test:
`packages/db/test/demo.test.ts`.

The seed refuses to run when:

- `NODE_ENV=production`;
- `MENGANTAR_PRODUCTION_ORIGIN` is set (demo shipments must stay on the local fake adapter);
- any configured database host is not loopback (`localhost`, `127.0.0.1`, `::1`) or a Unix socket;
- the database name does not start with `bukalaris`;
- the database name ends in `_e2e` (the Playwright database must hold exactly `seed.ts`).

It uses the real role split (ADR-0005): `PLATFORM_DATABASE_URL`
(`bukalaris_platform`) for platform setup and outbox draining, `DATABASE_URL`
(`bukalaris_app`) for store-scoped services (`updateStoreProfile`,
`saveStoreTheme`, `setStoreLogo`, `createProduct`, `addProductMedia`, `saveVoucher`,
`saveFlashSale`, `savePromoHub`, `saveMenu`, `submitReview`, `setReviewStatus`,
`answerReview`, `placeOrder`, `transitionOrder`, `confirmBankTransfer`,
`bookShipment`, …), and `MIGRATION_DATABASE_URL` (`bukalaris_owner`) for
owner-only reset erasures. Raw SQL is limited to what no service owns:
credential users, staff memberships, temporary seed sessions, back-dating
(orders, reviews, commissions, paid subscription terms) and `--reset` cleanup.
Back-dating rows with a guard lifts that guard inside one owner transaction, for
`demo-*` stores only.

Idempotence: a complete demo (6 `demo-*` stores plus its `demo: …` log events)
is skipped; an interrupted partial run is wiped and rebuilt automatically. Reset
markers: store slug `demo-*`, e-mail `@demo.bukalaris.local`, log message
`demo: …`.

## Logins

**Quick logins (staging only), password `bukalaris123`:** `demo@bukalaris.com` owns all demo stores; `demo1@bukalaris.com` to `demo6@bukalaris.com` own one each, in the order of the table below; `owner@bukalaris.com` opens the Owner console, which asks for its own TOTP on the first visit. `node src/demo/demo-login.ts` makes them; the server's staging does that by itself. It does nothing without demo stores and refuses `NODE_ENV=production`.

Password for every other demo login: `bukalaris-demo-123` (local-only placeholder).

| E-mail | Role | Where |
|---|---|---|
| `admin@demo.bukalaris.local` | Operator, approves (enrols TOTP on first login before `/admin` opens) | Owner console |
| `keuangan@demo.bukalaris.local` | Operator, billing and cases; asks for what `admin@` approves (own TOTP) | Owner console |
| `owner-mode@demo.bukalaris.local` / `staff-mode@demo.bukalaris.local` | Owner / staff | Mode Harian |
| `owner-dapur@demo.bukalaris.local` / `staff-dapur@demo.bukalaris.local` | Owner / staff | Dapur Bunda Frozen |
| `owner-glow@demo.bukalaris.local` / `staff-glow@demo.bukalaris.local` | Owner / staff | Glow Skin Lokal |
| `owner-gadget@demo.bukalaris.local` / `staff-gadget@demo.bukalaris.local` | Owner / staff | Gadget Hub Aksesoris |
| `owner-omah@demo.bukalaris.local` / `staff-omah@demo.bukalaris.local` | Owner / staff | Omah Serambi |
| `owner-kebun@demo.bukalaris.local` / `staff-kebun@demo.bukalaris.local` | Owner / staff | Kebun Sudut |
| `afiliasi@demo.bukalaris.local` (Nadia) | Affiliate, `/affiliate/login` | Mode Harian: one payment confirmed, one waiting for an answer. Application waiting at Glow Skin |
| `afiliasi-raka@demo.bukalaris.local` | Affiliate | Glow Skin: a disputed payment with a correction in it. Application waiting at Omah Serambi |
| `afiliasi-sinta@demo.bukalaris.local` | Affiliate | Mode Harian (paid) and Gadget Hub (never paid: in arrears) |
| `afiliasi-bayu@demo.bukalaris.local` | Affiliate | No store yet: waiting at Mode Harian, turned down by Gadget Hub |

Sign-in is rate limited (3 per 10 s per IP) on a production build.

## The stores

| Store (slug) | Trade | Theme / accent | Subscription | Orders | Good for showing |
|---|---|---|---|---|---|
| Mode Harian (`demo-mode-harian`) | Clothes, Bandung | Etalase / `ink` | Paid for 12 months | 147 | The full seller side: busiest store, all ad sources, size guide, flash sale of six variants, affiliates that are paid |
| Dapur Bunda Frozen (`demo-dapur-bunda`) | Frozen food, Bandung | Etalase, layout `mobile` / `amber` | Paid monthly, renews in 12 days | 134 | A store for phones: big picture of the kitchen, cheap products, quantity price |
| Glow Skin Lokal (`demo-glow-skin`) | Skincare, Jakarta | Minimalis, logo in the middle / `rose` | Paid per 3 months, 60 days left | 87 | Sets, order of use, an affiliate that disputes a payment |
| Gadget Hub Aksesoris (`demo-gadget-hub`) | Cables and chargers, Surabaya | Galeri, five in a row / `indigo` | **Past due since yesterday**, the seller says it transferred | 77 | Billing trouble, warranty page, an affiliate in arrears |
| Omah Serambi (`demo-omah-serambi`) | Baskets, linen, ceramics, Surabaya | Minimalis, serif, three in a row / `teal` | Paid monthly, ends in 2 days; the transfer waits for the second person | 57 | A calm brand store without a flash sale: story, collections beside each other in the menu |
| Kebun Sudut (`demo-kebun-sudut`) | Plants and pots, Bandung | Galeri, serif, round corners / `emerald` | **Trial**, ends in 2 days | 45 | A new store: twelve days old, few orders, first invoice |

The subscription states are true on the day of the seed and move on with the
clock: after two days the Seller Admin of Gadget Hub is read-only (its storefront
stays open) and Kebun Sudut is past due. Run `--reset` on the morning of a presentation.

| Store | Products (active + draft) | Voucher | Free shipping from | Flash sale |
|---|---|---|---|---|
| Mode Harian | 12 (11 + 1) | `HARIAN10`, 10%, min Rp 150.000 | Rp 250.000 | 6 variants |
| Dapur Bunda Frozen | 13 (12 + 1) | `HEMAT10RB`, Rp 10.000, min Rp 75.000 | Rp 120.000 | 3 variants |
| Glow Skin Lokal | 13 (12 + 1) | `GLOW15`, 15%, min Rp 120.000 | Rp 200.000 | 3 variants |
| Gadget Hub Aksesoris | 14 (13 + 1) | `GADGET15RB`, Rp 15.000, min Rp 100.000 | Rp 200.000 | 3 variants |
| Omah Serambi | 12 (11 + 1) | `SERAMBI20`, Rp 20.000, min Rp 250.000 | Rp 400.000 | none |
| Kebun Sudut | 14 (13 + 1) | `TANAM10`, 10%, min Rp 100.000 | Rp 300.000 | 2 variants |

## What exists

- **Pictures:** `1000 × 1000` photos for every active product, a second angle
  (`-2.webp`) for the first three of a store, a `1500 × 500` banner, a `512 × 512`
  logo, and the pictures of the landing page and the story (`1200 × 900`,
  `1280 × 720`); every file is at most 120 KB. Drafts have none. The covers of
  the two Galeri stores are cut into different shapes while seeding (`crop` in
  `data.ts`). A missing file, or `imageSize` in a fast test, falls back to `png.ts`.
- **Look and words:** each store has its own theme choices, announcement, featured
  collection, story, menu labels, four pages (the last one belongs to the trade:
  size guide, storage, order of use, warranty, care) and a landing page of its
  best seller. The video there is a stand-in (Big Buck Bunny, Blender Foundation).
- **Seller-owned setup:** accepted seller terms, a fake Mengantar account, pickup
  address, courier rules (`JNE` with COD, `SiCepat` prepaid) and a fictional bank
  account. `sellerSetupChecklist` is complete with `PAYMENT_GATEWAY` unset.
- **Orders:** 17 per store in the last month for the work lists, in every status,
  with the COD risk signals (repeat buyer with a rejected order, incomplete
  address) and an area without COD (Wamena). One paid transfer order has a booked
  fake shipment. The rest are past orders (`DemoStore.history`), up to 112 days
  back but never before the store opened, with repeat buyers, returns, voucher
  orders and, in the older stores, an ended flash sale.
- **Visits:** up to 120 days that fit the orders (visits ≥ product ≥ cart ≥
  checkout ≥ orders, for every day, source and device). One product is viewed and
  never sold, two are nearly out of stock.
- **Money and desk:** cost of every product but one per store, COD payouts of all
  but the last week, notes on orders and customers, two checkouts left half-way.
- **Reviews:** about half of the completed orders carry one, dated after the parcel
  came: stars from one to five, about four in ten without words, bad ones with an answer of
  the seller. Three per store wait for moderation. The written ones about a
  named product are in `data.ts`, the others in `reviews.ts`.
- **Transfers:** six of ten buyers who paid by transfer sent a picture of it. Every
  store has one proof that waits for the seller; in half of them an earlier one was
  refused. The picture says that it is an example.
- **Downloads:** Dapur Bunda and Kebun Sudut sell a PDF. Paid orders of it are
  finished and open the link (a reserved `example.com` address, so nothing is
  behind it); one per store still waits with its proof.
- **Staff:** one open invitation per store.
- **Ad destinations:** Mode Harian (Meta, TikTok, Google) and Gadget Hub (Meta)
  keep made-up ids and the simulated signals of their past orders. The
  destinations are switched **off** at the end of the seed: a storefront would
  otherwise load the real ad scripts, which refuse these ids. Switch one on at
  `/seller/marketing` to show the consent banner and a new signal.
- **Owner console:** five cases (new, in progress, waiting, resolved), notes on three stores, one
  open approval and one open transfer claim, 13 executed payments, a notice that
  is over, three reported problems (new, in progress, solved) and 8 `demo:` Log System events. A receiving bank account for
  subscriptions is set only when the database has none. The figures on `/admin`
  leave `demo-*` stores out on purpose, except with `DEMO_IN_FIGURES=1` (staging); the lists show them.

All people, phones (`0812-0000-xxxx`), addresses (`Jl. Contoh …`), bank numbers
(`0000xxxxxx`), store names, e-mails (`@demo.bukalaris.local`) and provider keys
are fictional.

## Walkthrough for showing an invited seller

A 10-minute demo script using **Mode Harian** (`demo-mode-harian`) after
running `pnpm db:seed:demo` and `pnpm dev`:

### 1. Buyer side (no login)

1. Open `/s/demo-mode-harian` to show the storefront: logo, custom header
   menu with collection submenu, product grid with product pictures and flash-sale
   badges. Open `/s/demo-omah-serambi` and `/s/demo-gadget-hub` in other tabs: same
   platform, theme Minimalis and theme Galeri.
2. Open `/s/demo-mode-harian/produk/kaos-oversize-heavy-cotton`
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
   - `/seller/products` — 11 active products with photos plus 1 draft; a product shows its cost.
   - `/seller/promotions`, `/seller/promotions/flash-sales`, and
     `/seller/promotions/hub` — live voucher, 7-day flash sale with stock cap,
     and banner/free-shipping settings.
   - `/seller/customers/reviews` — approved reviews with answers, and one that
     waits: approve and answer it live.
   - `/seller/navigation`, `/seller/landing-pages`, `/seller/theme`,
     `/seller/shipping`, and `/seller/payments` (store BCA account).
4. Optional: sign in as `staff-mode@demo.bukalaris.local` to show staff access
   boundaries (operational work allowed; owner-only finance/settings blocked).
5. Billing: `/seller/billing` as `owner-mode@` (paid), `owner-gadget@` (past due, claim
   sent) and `owner-kebun@` (trial). `/seller/affiliates` as `owner-glow@` shows the dispute.

### 3. Owner / Operator side (`admin@demo.bukalaris.local`)

1. Sign in at `/login` with `admin@demo.bukalaris.local` / `bukalaris-demo-123`
   and finish the one-time local TOTP setup.
2. `/admin/stores`: six demo stores in different states; open one for its notes.
3. `/admin/approvals`: approve the transfer of Omah Serambi, then sign in as
   `keuangan@demo.bukalaris.local` to run it. `/admin/billing` has the claim of Gadget Hub.
4. `/admin/cases`: five cases, one about an affiliate.
5. `/admin/logs` (8 recent `demo:` events), `/admin/ops` (outbox health) and
   `/admin/audit` (the audit trail of the seed).

## Not seeded

Still exercised manually through the UI if needed:

- tax identity of a store and faktur pajak (they need a real NPWP);
- a store that is suspended or VIP;
- buyer accounts: the platform has no buyer login yet (buyers order as guests, several more than once);
- buyer data export / redaction requests (`/seller/privacy`).

## Mockups (static, archived history)

Historical HTML mockups in `docs/archive/mockups/` predate the current
subscription (T-50) and seller-run affiliate (T-110) implementations and are
kept only as archived reference, not as current UI evidence.
