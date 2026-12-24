# UX Flows, Benchmark, and Ranked Findings (2026-12)

Walked live on 2026-12-25 against `/home/ongki/Projects/bukalaris-wt/l-pages` (branch `lane/agy-ux`, local preview port `3198`, demo DB `bukalaris_l_pages_dev`, 4 demo stores, 624 orders). Viewports: `360x800` and `1440x900`, plus `320x740` overflow probe. Reference screenshots live outside the repo in `~/Documents/work/research/bukalaris-ux/`.

Settled rules respected (not reopened): complete menus, order board stays, four-eyes stays, blue/ink top bar + shop awning + greeting row on home pages, one accent (`--primary`), white panels one level deep on `--canvas`, no nested cards, no icon tiles, checkout section order and layout (D-89).

---

## 1. Audit of Earlier 25 Seller Items Against Code

The earlier 25-item list was written without reading the repo. Checked directly against `apps/web/src/app/(seller)/seller/` and `packages/db/`:

| # | Earlier item | Status | Evidence in repo |
|---|---|---|---|
| 1 | Home cash strip (paid / COD open / checking transfer) | `partly` | Home shows `Alur pesanan`, `Menunggu transfer`, and `Uang masuk` below; split cash strip sits on `/seller/finance` (`finance/page.tsx`) |
| 2 | Home critical queues (failed COD, unconfirmed, unprinted) | `partly` | `_dashboard/flow.tsx` has `Balik ke toko`, `Tidak bergerak`, `Paket bermasalah`, `Retur perlu dicek`, oldest age; no separate `belum dicetak` queue |
| 3 | Home low-stock critical card with days left | `partly` | `_dashboard/flow.tsx` counts `Stok habis` linking to `/seller/inventory?tab=habis&status=active`; per-variant days left is on `/seller/inventory` (`coverDays`) |
| 4 | Transfer unique 3-digit code + proof review | `partly` | Proof upload (`/o/[token]`), `Bukti masuk` priority, `Unduh foto`, `Tolak bukti`, and `Konfirmasi` exist on `orders/[id]/page.tsx`; automatic 3-digit unique code is **missing** (needs service/DB) |
| 5 | Chat order paste-parser + WA summary copy | `partly` | `/seller/orders/new` exists with product search, live courier/COD/transfer total, repeat-order `?from=`; regex address paste-parser and post-save WA summary copy are **missing** |
| 6 | COD risk badges (repeat RTS/cancel, incomplete address) | `exists` | `orders/page.tsx` and `orders/[id]/page.tsx` show `COD · alamat kurang`, `COD · pernah batal`, risk section, and linked history |
| 7 | WA operational templates + logged timeline | `partly` | Prefilled WA links exist (`orders/page.tsx`, `flow.tsx`, `carts/`); logging WA opens as timeline entries is **rejected** by D-99 (never claim a message was sent) |
| 8 | Staff assignment chip & claim/handover on orders | `missing` | Deferred to team phase (`DASHBOARD-NEEDS.md` §7 "Work shared among customer service staff") |
| 9 | Picking list + print status + A6 thermal label | `partly` | `orders/print/page.tsx` already renders `Daftar ambil barang` per variant and SKU on slips; printed-state tracking per row is **missing** (`DASHBOARD-NEEDS.md` §7) |
| 10 | Courier pickup handover manifest per expedition | `missing` | No manifest/handover-batch state exists in `orders/ship/page.tsx` |
| 11 | Rescue failed delivery + physical RTS condition check | `partly` | `orders/ship` has `Balik ke toko` / `Tidak bergerak` + WA; physical check `Layak jual` / `Rusak` exists (T-194, `DASHBOARD-NEEDS.md` §8); actual RTS return-fee input is **missing** |
| 12 | Weight (g) + Cost price (HPP) + live gross margin | `exists` | `products/cost-field.tsx`, `products/variant-batch.tsx`, `products/[id]/page.tsx` (owner only), copied at sale; margin shown on `orders/[id]` |
| 13 | Inline stock count, `Dipesan` reserved column, low filter | `partly` | `inventory/page.tsx` has `count-form.tsx`, `stock-edit.tsx`, `Dipesan` column, `Menipis` (`LOW_STOCK_LIMIT = 5`) & `Stok habis` tabs; per-variant custom threshold is **missing** (D-98 fixes one limit) |
| 14 | Duplicate product + Copy WA product info | `partly` | `Duplikat` exists in `products/page.tsx` row menu and `products/[id]/page.tsx`; `Salin info WA` is **missing** |
| 15 | Customer segments (Repeat, Risky, Dormant) + paid spend | `exists` | `customers/segments.ts` (`new`, `repeat`, `risky`, `dormant`), `customers/page.tsx` shows `paidIdr`, `openIdr`, `returned`/`cancelled` counts |
| 16 | Block COD per phone + internal staff notes | `partly` | `StoreNotes` (`orders/notes.tsx`) exists on both orders and customers (`customers/[id]/page.tsx`); per-phone COD block is **missing** (`DASHBOARD-NEEDS.md` §7) |
| 17 | Abandoned carts WA recovery + convert to order | `partly` | `customers/carts/page.tsx` has `Belum dihubungi`/`WA dibuka` tabs, WA link, `contact-form.tsx`; 1-tap `Ubah jadi pesanan` prefill to `/orders/new` is **missing** |
| 18 | Auto bank-transfer discount / bundle qty / subsidy total | `partly` | Free shipping threshold exists in `promotions/hub`, `discountGivenIdr` shown on `promotions/page.tsx`; no-code bank-transfer discount & qty bundle tiers are **missing** |
| 19 | LP duplicate, CVR %, pixel status indicator | `partly` | `Duplikat` exists in `landing-pages/page.tsx` row menu; per-LP CVR % and pixel-active badge are **missing** |
| 20 | COD settlement reconciliation (`Menunggu cair COD`, CSV) | `missing` | No bank/courier payout batch reconciliation exists in Seller Admin; `finance/income` tracks `cod_outstanding` by order status only |
| 21 | Profit waterfall + manual ad/ops expense entry | `partly` | `finance/income/page.tsx` shows gross/discount/shipping/refund/margin lines; manual expense entry (`Iklan Meta`, `TikTok`, `Packing`) is **missing** (`DASHBOARD-NEEDS.md` §7) |
| 22 | Income filter by bank destination account | `partly` | `finance/income/page.tsx` filters by `method`, `courier`, `state`, `basis`; bank-account-level foot totals are **missing** |
| 23 | Analytics RTS by courier & city | `exists` | `analytics/shipping.tsx` shows `couriers` and `areas` return rates from `RETURN_RATE_MIN_PARCELS = 10` finished parcels |
| 24 | Analytics order source, COD vs prepaid, staff perf | `partly` | `analytics/visitors.tsx` shows sources with orders & conversion; COD vs transfer exists in `overview.tsx`/`shipping.tsx`; staff perf is **missing** (no assignment) |
| 25 | Analytics product margin, RTS %, stock cover days | `partly` | `analytics/products.tsx` has `value`, `units`, `views`, `conversion`, `returned`, `stock`, `daysLeft`; product-level gross margin column is **missing** |

Summary: **4 `exists`**, **17 `partly`**, **3 `missing`**, **1 `rejected`** (WA sent-log contradicts D-99). Menu-folding and board-removal proposals from the earlier note were **rejected** (D-88, D-107).

---

## 2. Flows Walked Live (360 px & 1440 px)

All counts reflect actual UI steps on `lane/agy-ux` (login excluded except where stated). `ov`/`ov320` = horizontal overflow in px. Zero overflow (`ov=0`, `ov320=0`) on every page audited across all 4 surfaces.

| # | Surface | Flow | Route(s) | Taps | Loads | Fields | Live friction & measurements (360px / 1440px) |
|---|---|---|---|---|---|---|---|
| 1 | Seller | First login to first sellable product | `/login` -> `/seller` -> `/seller/products/new` | 6 | 3 | 5 | `seller_home` height `3302px`/`2110px` (target `2700`/`1700`); `products` `Impor CSV` pushed outside `Lainnya`, row 1 at `y=348` (`>340`). `products_new` clean (`h=826`). |
| 2 | Seller | New COD order to handed over | `/seller/orders` -> `/[id]` -> `/ship` -> `/print` | 6 | 3 | 1 | At `360px`, `seller_orders` `Konfirmasi` overlaps `COD · alamat kurang +1` (`state` chip 172px overflows col 2 into `amount`); `FilterTabs` `36px`. |
| 3 | Seller | Bank transfer to verified | `/seller/orders?tab=bayar` -> `/[id]` | 4 | 2 | 0 | Proof photo download + `Konfirmasi` / `Tolak bukti` live inside `[id]`; `orders` off-limits this phase. |
| 4 | Seller | Chat order | `/seller/orders/new` | 7 | 2 | 6 | Clean single-column picker at `360px` (`h=1788`), **but** consecutive variant `+` buttons touch with `0px` vertical gap. |
| 5 | Seller | Failed delivery to return checked | `/seller/orders/ship` -> `/orders/returns` -> `/[id]` | 5 | 3 | 1 | `ship` `small=13`, `returns` `small=18` (`h=2736`, sum link `291x38`). `Layak jual` / `Rusak` prompt present. |
| 6 | Seller | Restock | `/seller/inventory` | 4 | 1 | 2 | `h=4381` at `360px`, `small=40` (`FilterTabs` `36px`, compact row links). Off-limits this phase. |
| 7 | Seller | Start a promo | `/seller/promotions` -> `?panel=baru` / `flash-sales` | 4 | 2 | 4 | `promotions` `h=800` (`rowY=220`), `flash-sales` `h=800` (`tabsSmall=5`). Clean panel editor. |
| 8 | Seller | Read yesterday's money | `/seller/finance` -> `/finance/income` -> `/analytics` | 4 | 3 | 0 | **`finance` repeats `Sudah masuk Rp 12.331.098` twice inside one card** (`KpiStrip` + `TrendChart`); missing comparison basis beside `PeriodPicker`; `TrendChart` legend clips `"Periode ini"` at `360px`. `income` uses outline button `"Keuangan"` instead of `back` link (`rowY=704` at `360px`). |
| 9 | Seller | Invite staff | `/seller/members` | 4 | 1 | 2 | `h=800`, `rowY=152`, `ov=0`. Off-limits this phase. |
| 10 | Buyer | Ad/LP to order placed (COD & transfer) | `/lp/promo-pekan-ini` -> `/checkout` | 6 | 2 | 6 | `lp` `Jumlah` uses bare `<input>` instead of `− / +` stepper; `sf_dapur_360` clips card titles to 1 line (`Dimsum Ayam Uda...`); `checkout` clean (`h=1350`, `ov=0`), keeps D-89 order, contains `"Anda"` (`capture-notice`, `order-totals`). |
| 11 | Buyer | Upload transfer proof | `/o/[token]` | 3 | 1 | 1 | Uses formal `"Anda"` across `page.tsx`, `reviews.tsx`, `not-found.tsx`, `progress.tsx` (checkout confirmation too). Code read; not live-submitted to avoid polluting demo orders. |
| 12 | Buyer | Track an order | `/o/[token]` | 1 | 1 | 0 | Timeline + courier link + `"Anda"` wording; code-verified alongside #11. |
| 13 | Owner | New shop to selling | `/login` -> TOTP -> `/admin/stores/new` -> `/stores/[id]` | 7 | 4 | 6 | Owner top bar clips `"Bukalaris O..."` at `360px`. `/admin/stores` search placeholder says `"slug"` (banned by `ADMIN-UI.md` §9). Mandatory 2FA enrolment works smoothly. |
| 14 | Owner | Subscription transfer to paid | `/admin/billing` | 3 | 1 | 0 | `h=800`, `ov=0`, `tabsSmall` (`36px`). Off-limits this phase. |
| 15 | Owner | Seller asks for help | `/admin/cases`, `/admin/issues` | 3 | 2 | 0 | Both render cleanly empty (`h=800`, `ov=0`, `FilterTabs` `36px`). |
| 16 | Owner | Failed job | `/admin/ops` -> `/admin/logs` | 3 | 2 | 0 | `/admin/ops` `h=2056`/`1836`, `small=9` (`Job gagal` `18px`, `Antrean menunggu` `18px`). **`/admin/logs` says `"Log System"` instead of `"Log sistem"`** (`ADMIN-UI.md` §9). |
| 17 | Affiliate | Join to first commission seen | `/affiliate/join/demo-mode-harian` -> `/apply` -> `/affiliate` -> `/commissions` -> `/links` | 5 | 4 | 4 | Zero errors, zero `"Anda"`. `commissions` puts `Batal` tab **before** `Siap dibayar` on `360px` (`small=27`); `Filter` sits alone on an orphan row; `links` `small=11`. |

Also audited: public site (`/`, `/fitur`, `/fitur/pengiriman-cod`, `/cara-mulai`, `/tentang`, `/kontak`) — `ov=0` / `ov320=0` everywhere; `/` renders `"Rp125.000"` without space (`ADMIN-UI.md` §9 uses `Rp 125.000`); `/admin/staff/access-reviews` renders `h=4144px` for **1** staff member; `/admin/audit` renders `h=4772px`.

---

## 3. Benchmark Per Flow

Public docs and existing benchmark files (`docs/design/benchmark/`, `DASHBOARD-NEEDS.md` §9) only; no signed-in competitor session was opened. Anything not opened directly is marked `unverified`. No invented statistics.

| Flow | Reference | Direct URL | What transfers | Status |
|---|---|---|---|---|
| Seller home & daily queues | Shopify Home | https://help.shopify.com/en/manual/shopify-admin/shopify-home | Tasks before figures; every figure opens its filtered list | Verified (benchmark doc) |
| Order list, filters, bulk | Tokopedia / TikTok Shop Seller | https://seller-id.tokopedia.com/university/essay?knowledge_id=7753823779440385 | Action-needed default tab; search by order ID, waybill, SKU | Search snippet verified; live UI `unverified` |
| Order list & returns | Shopee Seller Centre | https://seller.shopee.co.id/edu | Clear tab order (to confirm / ship / return) and return-check deadlines | Search snippet verified; live UI `unverified` |
| Status hues & row anatomy | monday.com Vibe / Linear | https://linear.app/changelog/2024-03-20-new-linear-ui | Muted inactive nav, strong current row, compact row density, soft status chips with dots | Verified (benchmark doc) |
| Period charts & states | Vercel Dashboard | https://docs.stripe.com/workbench/health (paired with `benchmark/vercel.md`) | Single `TrendChart` without duplicated KPIs above it; dashed running day; honest empty/failed states | Verified (benchmark doc + Stripe doc) |
| Owner console ops & webhooks | Stripe Workbench | https://docs.stripe.com/connect/dashboard/viewing-all-accounts | Stuck-account queue, explicit HTTP/error detail on failed events, direct action links | Verified (search doc) |
| Mobile checkout & tracking | Chamjo | https://chamjo.design/ | Single-scroll localized checkout with clear COD/transfer cost breakdown and visual status timeline | Summary verified; individual app screens `unverified` |

---

## 4. Ranked Findings (`frequency × friction cost`)

| Rank | Route / Component | Evidence in running app | Smallest fix | Size | Scope | Track |
|---|---|---|---|---|---|---|
| 1 | `components/ui/table.tsx`, `row-menu.tsx`, `globals.css` (`.table-cards`) | `seller_orders_360.png`: wide `Menunggu konfirmasi` chip (`172px`) overflows col 2 into `amount`, clipping `COD · alamat kurang +1` behind `Konfirmasi` | Give `.table-cards` `state` non-overlapping track + remove negative `max-sm:-mt-2.5 max-sm:-mb-1.5` in `row-menu.tsx` + add `row-gap` above `step` | S | UI-only | **Free** |
| 2 | `components/filter-tabs.tsx` | 36px (`max-sm:min-h-9`) tabs hit on ~20+ mobile list/report pages (`orders`, `products`, `customers`, `income`, `analytics`, `admin/*`, `affiliate/*`) | Raise to `max-sm:min-h-11` (44px) | S | UI-only | **Free** |
| 3 | `components/list-toolbar.tsx`, `page-header.tsx`, `date-range.tsx`, `empty-state.tsx`, `timeline.tsx`, `charts/share-bar.tsx` | Clear `X` `size-7` (28px), `PageHeader` back link `min-h-6` (24px), `BackTo`/retry/`ShowNumbers` `min-h-9` (36px); `customers_360` search clips to `"Cari nam..."` | Raise phone tap targets to 44px; give search `min-w-44` so placeholder stays readable | S | UI-only | **Free** |
| 4 | `components/admin-shell.tsx` | Owner console top bar clips `"Bukalaris O..."` at `360px` on all 23 `/admin` screens | Hide `"Owner"` subtitle below `min-[400px]` or tighten mobile header padding/gap | S | UI-only | **Free** |
| 5 | `/seller/finance` (`finance/page.tsx`) & `charts/trend-chart.tsx` | `Sudah masuk Rp 12.331.098` printed twice back-to-back in one card; no comparison basis text beside `PeriodPicker`; legend clips `"Periode ini"` at `360px` | Keep linked `KpiStrip` without repeating total in `TrendChart` (or fold KPI into chart tabs); add basis text; wrap chart legend cleanly | M | UI-only | **Free** |
| 6 | `/seller/finance/income` (`income/page.tsx`) | Header uses outline button `"Keuangan"` pushing row 1 to `y=704` at `360px`; `Bersih toko` vs `Sudah masuk` needs clear basis | Move `"Keuangan"` to `PageHeader` `back` link | S | UI-only | **Free** |
| 7 | `/seller/products` (`products/page.tsx`) | `Impor CSV` sits outside `"Lainnya"`, pushing row 1 to `y=348` (`>340`); stock `3` (`<=5`) renders plain ink | Move `Impor CSV` into `more` menu (`?panel=impor`); apply `text-warning` for `1..LOW_STOCK_LIMIT` | S | UI-only | **Free** |
| 8 | Storefront cards & LP order block | `sf_dapur_360` clips card titles to 1 line (`Dimsum Ayam Uda...`, `Bumbu Soto Ayam 15...`); `sf_lp_360` `Jumlah` lacks `− / +` stepper | Use `line-clamp-2` on storefront card titles; reuse `QuantityInput` in LP order block | S | UI-only | **Free** |
| 9 | `/checkout/**`, `/o/[token]/**` | Formal `"Anda"` across buyer flow (not legal pages); keep D-89 section order intact | Replace `"Anda"` with natural `"kamu"` (check `e2e` impacts) | S | UI-only | **Free** |
| 10 | `/admin/logs` & `/admin/stores` | `"Log System"` (should be `"Log sistem"`); `"slug"` in placeholder (should be `"alamat link"`) per `ADMIN-UI.md` §9 | Copy fix in both pages (log `e2e` specs) | S | UI-only | **Free** |
| 11 | `/affiliate/commissions` | Tab order puts `Batal` before `Siap dibayar` on `360px`; orphan `Filter` row | Put `Siap dibayar` and `Sudah dibayar toko` immediately after `Semua`, `Batal` last | S | UI-only | **Free** |
| 12 | `/seller/analytics` | Tight spacing between `"59 pesanan"` and `"Lihat angka"`; `24px`/`18px` link targets on `360px` | Separate with `gap-4` / subtle divider and bump phone touch target height | S | UI-only | **Free** |
| 13 | `/admin/staff/access-reviews` | Renders `4,144px` tall at `360px` for 1 staff member | Compact capability list / fold details neatly inside `Disclosure` | S | UI-only | **Free** |
| 14 | `/` (`(platform)/page.tsx`) | Pricing band displays `Rp125.000` without space | Format via `rupiah()` or `Rp 125.000` (never touch `/harga`) | S | UI-only | **Free** |
| 15 | `/seller/orders/new` | Consecutive variant `+` buttons touch vertically with `0px` gap at `360px` | Add row gap (`gap-2` or `py-2`) between variant rows | S | UI-only | Off-limits (Phase 3) |
| 16 | `/seller/orders` | Multiple filled blue `Konfirmasi` buttons in one panel (`ADMIN-UI.md` §1.5) | Keep primary fill on first waiting order or outline secondary rows | S | UI-only | Off-limits (Phase 3) |
| 17 | `/seller/inventory` | `4,381px` tall at `360px` (`small=40`) | Tighter compact phone rows after `FilterTabs` fix | M | UI-only | Off-limits (Phase 3) |
| 18 | `/seller` home | `3,302px` / `2,110px` (target `2,700` / `1,700`) | Trim vertical spacing / secondary panels into compact summaries | M | UI-only | **Free** (after A/B) |

---

## 5. Needs a Service (Ordered by Value)

None of these are imitated in the client. All require `packages/db` queries, columns, or server rules:

1. **COD settlement reconciliation (`Menunggu cair COD`)** — Seller Finance (`/seller/finance/income`): add nullable courier settlement batch table (`settlement_ref`, `settled_at`, `actual_payout_idr`, `cod_fee_idr`, `return_fee_idr`), query aging `>7d` delivered COD orders, and CSV matcher UI with expected-vs-actual variance.
2. **Unique 3-digit bank-transfer code** — Checkout & `/seller/orders`: optional per-store toggle adding `1..999` deterministic unique code to `bank_transfer` totals (stored on `orders.unique_code_idr`), surfaced in `/o/[token]` and `orders/[id]` transfer-check panel.
3. **1-tap abandoned cart -> chat order prefill** — `/seller/customers/carts`: server route/param passing cart variant IDs (re-priced server-side) into `/seller/orders/new` without putting buyer PII in URLs.
4. **Per-LP conversion & pixel-active health** — `/seller/landing-pages`: query `store_traffic_daily` / `orders` by landing page slug for CVR %, plus flag whether an active Meta/TikTok/Google destination is wired.
5. **Product-level gross margin & RTS % in Analytics** — `/seller/analytics?bagian=produk`: include sold-line `margin_idr`, `uncosted_lines`, and return rate per product in `sellerProducts`.
6. **Manual ad/ops expense ledger & profit waterfall** — `/seller/finance`: `store_expenses` table (`date`, `category`, `amount_idr`, `note`) feeding net profit waterfall (`paid sales - discount - HPP - COD/RTS fees - affiliate - expenses`).
7. **Chat order paste-parser & WA summary copy** — `/seller/orders/new`: server-side deterministic regex + local area matcher endpoint (no AI) returning candidate name/phone/area ID without writing PII to logs.
8. **Per-phone COD block** — `/seller/customers/[id]` & checkout: `store_cod_blocks` check inside `storeTakesCod` / checkout validation so repeat abusive phones see transfer-only.
9. **Courier pickup handover manifest** — `/seller/orders/ship`: `handover_batches` table grouping booked shipments by courier with timestamp + parcel count.
10. **Staff assignment & claim/handover on orders** — `/seller/orders`: `assigned_member_id` column + filter (`Belum diambil`, `Milik saya`) once stores operate multi-CS teams (`DASHBOARD-NEEDS.md` §7).
