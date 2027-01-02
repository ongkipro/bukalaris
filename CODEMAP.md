# Code Map — Bukalaris

The table of contents of this repository: where each surface, screen, bounded
context, data table group, background job, and operations script lives, and the
rule that holds there. Development records ([STATUS.md](STATUS.md),
[docs/TASKS.md](docs/TASKS.md), [docs/DECISIONS.md](docs/DECISIONS.md),
[BUILD-LOG.md](BUILD-LOG.md)) keep their own files, indexed by
[AGENTS.md](AGENTS.md); this map links them and never copies them.

- **Find before scanning:** `codemap --find <terms>` (from anywhere in the repository) ranks the entries below; open the named path instead of searching the tree.
- **Rules a change reaches:** `rg -lw <symbol> | codemap --owners` prints the entry covering each file that uses the symbol, edited or not.
- **Keep it current:** after a task, `codemap --changed <base>` lists the entries whose paths changed (re-read their notes) and the changed paths no entry covers (add one). `codemap --check --expect-profile project` fails on an unlinked member, a broken link, or an entry without a note. A new file counts without staging; `codemap` then refreshes the inventory block below.
- **Entry shape:** a list item whose link text and target are the path (parentheses and brackets percent-encoded in the target), then a colon and what it is for and the rule that holds there. Link a directory when its files share one purpose; link a file when it is an entry point or owns a rule. The lookup prints only the first 119 characters of a note, so the rule comes first. Describe only what the code does today; dormant or deferred modules say so explicitly.
- **Companion map:** [docs/04-SYSTEM-ARCHITECTURE.md](docs/04-SYSTEM-ARCHITECTURE.md#arch-5--canonical-system-and-page-map) (ARCH-5) is the drift-checked route-by-route map enforced by `pnpm map:check`; this file links owning folders and services without restating ARCH-5 rows.

<!-- codemap:coverage
# Every path a pattern selects must be linked below. `*` is one segment, `**` any depth,
# `!pattern` excludes a path and everything under it. A pattern that selects nothing costs
# nothing; add deeper ones as modules appear. Never copy the inventory markers.
*
apps/*
apps/web/*
apps/web/src/*
apps/web/src/lib/*
apps/web/src/components/*
apps/web/src/app/(seller)/seller/*
apps/web/src/app/(operator)/admin/*
apps/web/src/app/(affiliate-portal)/affiliate/*
apps/web/src/app/(affiliate-portal)/affiliate/(portal)/*
apps/web/src/app/(identity)/*
apps/web/src/app/(identity)/account/*
apps/web/src/app/(checkout)/checkout/*
apps/web/src/app/(public-services)/*
apps/web/src/app/(public-services)/api/*
apps/web/src/app/(storefront)/s/*/*
apps/web/src/app/(storefront)/s/*/(shop)/*
apps/web/src/app/api/*
apps/web/src/app/(platform)/*
apps/web/src/app/(buyer)/buyer/*
packages/*
packages/db/*
packages/db/src/*
packages/db/src/*/*
packages/db/src/*/*/*.ts
packages/db/docker/*
scripts/*
docs/*
!**/.*
!**/CODEMAP.md
!**/*.lock
!**/pnpm-lock.yaml
!**/package-lock.json
!apps/web/next-env.d.ts
!apps/web/CLAUDE.md
!docs/evidence
!docs/archive
!packages/db/drizzle/meta
!packages/db/drizzle/*.sql
-->

<!-- codemap:inventory:start (rendered by codemap; do not edit) -->

| Coverage pattern | Members |
|---|---|
| `*` | 13 |
| `apps/*` | 1 |
| `apps/web/*` | 12 |
| `apps/web/src/*` | 6 |
| `apps/web/src/lib/*` | 40 |
| `apps/web/src/components/*` | 87 |
| `apps/web/src/app/(seller)/seller/*` | 41 |
| `apps/web/src/app/(operator)/admin/*` | 29 |
| `apps/web/src/app/(affiliate-portal)/affiliate/*` | 7 |
| `apps/web/src/app/(affiliate-portal)/affiliate/(portal)/*` | 11 |
| `apps/web/src/app/(identity)/*` | 4 |
| `apps/web/src/app/(identity)/account/*` | 3 |
| `apps/web/src/app/(checkout)/checkout/*` | 14 |
| `apps/web/src/app/(public-services)/*` | 5 |
| `apps/web/src/app/(public-services)/api/*` | 2 |
| `apps/web/src/app/(storefront)/s/*/*` | 6 |
| `apps/web/src/app/(storefront)/s/*/(shop)/*` | 14 |
| `apps/web/src/app/api/*` | 6 |
| `apps/web/src/app/(platform)/*` | 13 |
| `packages/*` | 1 |
| `packages/db/*` | 9 |
| `packages/db/src/*` | 26 |
| `packages/db/src/*/*` | 212 |
| `packages/db/src/*/*/*.ts` | 60 |
| `packages/db/docker/*` | 3 |
| `scripts/*` | 24 |
| `docs/*` | 33 |

<!-- codemap:inventory:end -->

## Quick find

- Place an order and compute checkout totals: [packages/db/src/seller/commerce/checkout.ts](packages/db/src/seller/commerce/checkout.ts) — derives price, promotion and stock server-side in one idempotent store transaction; the courier quote runs before it, because no remote call may happen while rows are locked.
- Add or change a product and its variants (tambah produk, ubah produk, varian, harga produk): [packages/db/src/seller/commerce/catalog.ts](packages/db/src/seller/commerce/catalog.ts) — locks the product before its variants; the kind is fixed after the first order. The form is `(seller)/seller/products`.
- Set or change a quantity price (harga grosir, diskon beli banyak): [packages/db/src/seller/commerce/quantity-price.ts](packages/db/src/seller/commerce/quantity-price.ts) — `unitPriceAt` is the one rule for cart, checkout, chat order, landing page and ad signals; SQL repeats it in `order_line_change_variant`, so change both.
- Change or count product stock, inspect the stock ledger (ubah stok, stok opname): [packages/db/src/seller/commerce/orders.ts](packages/db/src/seller/commerce/orders.ts) — manual stock adjustments (`apps/web/src/app/(seller)/seller/inventory`) change only the variant row, never below zero, and append `stock_adjustment` history; counts lock variants in id order, like checkout.
- Cancel or expire an unpaid order and restock, or read why it ended (batalkan pesanan, alasan batal): [packages/db/src/seller/commerce/orders.ts](packages/db/src/seller/commerce/orders.ts) — locks the order row, enforces `order_status_guard`, restocks lines once; bank-transfer expiry lives in `payments/bank-transfer.ts`.
- Let the buyer end an order from the status page, and give the voucher use back (pembeli batal sendiri): [packages/db/src/seller/commerce/buyer-cancel.ts](packages/db/src/seller/commerce/buyer-cancel.ts) — until the seller confirms; `lockOrderFlash`, `lockOrderVoucher` and `releaseVoucher` are in `promotions/checkout.ts`.
- Give the flash sale quota of a cancelled order back (kuota flash sale kembali): [packages/db/src/promotions/checkout.ts](packages/db/src/promotions/checkout.ts) — `releaseFlash`, called by both status writers in `seller/commerce/orders.ts`; the trigger `promotion_flash_release` lowers `sold_count`.
- Reject, cancel or book several orders at once (tolak, batalkan, kirim massal banyak pesanan): [packages/db/src/shipping/batch.ts](packages/db/src/shipping/batch.ts) — each order goes through the single-order service; a bulk cancel refuses an order that is paid or has a transfer proof to check.
- Finish an order sent with an own waybill, or check returned goods (selesaikan pesanan resi sendiri, barang retur layak jual atau rusak): [packages/db/src/seller/commerce/order-endings.ts](packages/db/src/seller/commerce/order-endings.ts) — owner-only ending of a `seller_owned` order; a return restocks only what `checkReturn` marks sellable.
- See which COD the courier still has to pay out, or note that it arrived (COD belum cair, tandai sudah cair, uang COD di kurir): [packages/db/src/seller/commerce/cod-payout.ts](packages/db/src/seller/commerce/cod-payout.ts) — the store's own append-only note; it moves no money, status, commission or ledger entry.
- Check returned goods or close an order without courier reports (retur, barang kembali, RTS): [packages/db/src/seller/commerce/order-endings.ts](packages/db/src/seller/commerce/order-endings.ts) — sellable units go back to stock, damaged ones never; closing by hand is for the owner and own waybills only.
- Correct a recipient, waybill or the variant of a line (ubah alamat penerima, ubah resi, ganti varian): [packages/db/src/seller/commerce/order-corrections.ts](packages/db/src/seller/commerce/order-corrections.ts) — locks the order row like booking does; the waybill of a running courier booking never changes. The line itself moves in SQL: `order_line_change_variant`, in force since migration `0068`, which repeats the quantity price.
- Write a store note on an order or customer (catatan pesanan, catatan pelanggan): [packages/db/src/seller/commerce/notes.ts](packages/db/src/seller/commerce/notes.ts) — internal to the store; written under the order row lock and refused on an erased order.
- Erase or export a buyer's data (hapus data pelanggan): [packages/db/src/seller/commerce/privacy.ts](packages/db/src/seller/commerce/privacy.ts) — owner only and cannot be undone; an order that still runs needs an override with a reason.
- Decide which orders are late (pesanan telat, menunggu 2 atau 3 hari): [packages/db/src/seller/commerce/waiting.ts](packages/db/src/seller/commerce/waiting.ts) — `lateBy` and `WAITING_SINCE` are the one rule for the bar, the list filter, the age of a row and the owner mail.
- Sales report and statistics (laporan penjualan, statistik): [packages/db/src/seller/commerce/insights.ts](packages/db/src/seller/commerce/insights.ts) — home and analytics; COD, courier and area figures and the CSV in `analytics.ts`, money per order in `income.ts`.
- Mail store owners about late orders (email pesanan telat): [packages/db/src/ops/jobs/late-orders.ts](packages/db/src/ops/jobs/late-orders.ts) — hourly sweep at 48 and 72 hours; the rule itself is `lateBy` in `seller/commerce/waiting.ts`.
- Mail store owners about a failed booking or a stuck or returning parcel: [packages/db/src/shipping/alerts.ts](packages/db/src/shipping/alerts.ts) — one mail per store for everything of ten minutes, once per order and state.
- Mail store owners when a landing page product sells out (stok habis): [packages/db/src/ops/jobs/sold-out.ts](packages/db/src/ops/jobs/sold-out.ts) — noted by checkout, decided by the worker.
- Mail the buyer and the store about an order: new, confirmed, sent, cancelled, transfer accepted or refused (notifikasi email pesanan baru): [packages/db/src/ops/jobs/notify.ts](packages/db/src/ops/jobs/notify.ts) — `enqueueOrderNotifications`, in the transaction of the event; the buyer is mailed only when the order carries an e-mail; the decision on a transfer goes through `enqueueTransferNotification`.
- Write to a buyer on WhatsApp (pesan WhatsApp ke pembeli): [packages/db/src/seller/commerce/buyer-contact.ts](packages/db/src/seller/commerce/buyer-contact.ts) — prepared text only: the seller sends it, the platform sends nothing.
- Show the buyer the status of an order (halaman status pesanan pembeli, link pesanan): [apps/web/src/app/(public-services)/o](apps/web/src/app/%28public-services%29/o) — signed link from `ops/jobs/notify.ts`, valid 30 days; no phone and no street address.
- Export customers, stock or orders as CSV (ekspor, export CSV pelanggan, stok, pesanan): [packages/db/src/seller/commerce/customers-export.ts](packages/db/src/seller/commerce/customers-export.ts), [packages/db/src/seller/commerce/orders-export.ts](packages/db/src/seller/commerce/orders-export.ts), [packages/db/src/seller/commerce/inventory-export.ts](packages/db/src/seller/commerce/inventory-export.ts) — customers and orders need the owner, customers also a fresh 6-digit code; stock needs only catalog access; each download leaves an audit row; income is in `income.ts`.
- Confirm, hold, or reject a COD order (konfirmasi COD, tolak COD): [packages/db/src/seller/commerce/orders.ts](packages/db/src/seller/commerce/orders.ts) — checks buyer COD risk signals and transitions `awaiting_confirmation` (`apps/web/src/app/(seller)/seller/orders`) with mandatory hold or reject reasons.
- Book a courier shipment or refresh parcel tracking (kirim paket, lacak paket, lacak resi): [packages/db/src/shipping/fulfillment.ts](packages/db/src/shipping/fulfillment.ts) — enqueues `shipment.book`, `shipment.track` or `shipment.cancel` in the order transaction; worker calls the store's Mengantar key outside locks.
- Print the courier label of a parcel (cetak label, cetak resi): [packages/db/src/shipping/label.ts](packages/db/src/shipping/label.ts) — at most 8 prints a minute per courier account; the short-lived address never reaches a row or log.
- Shipping fee, couriers and COD of a store (ubah ongkir, tambah kurir, biaya COD): [packages/db/src/shipping/rules.ts](packages/db/src/shipping/rules.ts) — `sellerMethods` decides what a buyer is offered and what `placeOrder` accepts; the buyer pays the courier's public rate. Courier limits: `courier-rules.ts`; the COD fee: `codFeeTerms` in `checkout.ts`.
- Pickup address of a store (ganti alamat pickup, alamat jemput): [packages/db/src/shipping/shipping.ts](packages/db/src/shipping/shipping.ts) — `setPickupAddress` registers it with the store's own Mengantar account first; when that refuses, nothing is saved.
- Receive a courier Mengantar webhook: [apps/web/src/app/(public-services)/api/shipping/mengantar/webhook/route.ts](apps/web/src/app/%28public-services%29/api/shipping/mengantar/webhook/route.ts) — verifies per-store HMAC signature and timestamp (`packages/db/src/shipping/sync.ts`), then enqueues tracking reads without mutating orders directly.
- Receive an AutoLaris payment callback: [apps/web/src/app/(public-services)/api/payments/autolaris/callback/route.ts](apps/web/src/app/%28public-services%29/api/payments/autolaris/callback/route.ts) — verifies domain-tagged HMAC reference first (`packages/db/src/payments/callback.ts`), then triggers verify-by-pull inquiry; never settles from callback body.
- Upload, view, or confirm bank transfer payment proof (bukti transfer): [packages/db/src/payments/bank-transfer.ts](packages/db/src/payments/bank-transfer.ts) — stores proof files privately (`payments/proof-store.ts`) outside public media; only `confirmBankTransfer` marks an order with a bill paid.
- Unique code on a bank transfer (kode unik, cocokkan mutasi): [packages/db/src/payments/bank-transfer.ts](packages/db/src/payments/bank-transfer.ts) — `pickUniqueCode` at checkout, the switch in `setBankTransferSettings`; readers use `UNIQUE_CODE_IDR` (`seller/commerce/search.ts`).
- Give the buyer of an unpaid bank transfer more time (perpanjang batas bayar, batas waktu transfer): [packages/db/src/payments/bank-transfer.ts](packages/db/src/payments/bank-transfer.ts) — `extendBankTransfer`, append-only; the deadline in force is `bankTransferDeadline` (`payments/transfer-deadline.ts`).
- Record a seller refund or process legacy buyer refunds: [packages/db/src/seller/commerce/orders.ts](packages/db/src/seller/commerce/orders.ts) — `seller_owned` stores record off-platform refunds, owner only, up to `orderMoney().refundableIdr` (the larger of the bill with its fee and the money received, less earlier refunds); legacy platform-held refunds live in `ledger/refunds.ts` and `ledger/transfer.ts`.
- Find orders that still owe the buyer money (perlu refund, antrean refund): [packages/db/src/seller/commerce/waiting.ts](packages/db/src/seller/commerce/waiting.ts) — `REFUND_OWED` is the one rule for the count on the seller home, the tab on `/seller/orders/returns` and the mark on a row.
- Create or apply a voucher, free shipping, flash sale, or promo hub (voucher, gratis ongkir): [packages/db/src/promotions/checkout.ts](packages/db/src/promotions/checkout.ts) — reserves discount quotas inside the order transaction using Jakarta wall-clock windows; seller configuration lives in `promotions/manage.ts`.
- Calculate affiliate commission and store membership obligations (komisi afiliasi): [packages/db/src/affiliate/commission.ts](packages/db/src/affiliate/commission.ts) — pure BigInt arithmetic with one floor over line totals; store membership state machines live in `affiliate/membership.ts`.
- Sign up as an affiliate or join a store programme (daftar afiliasi): [packages/db/src/affiliate/accounts.ts](packages/db/src/affiliate/accounts.ts) — platform affiliate account with a verified email; store applications live in `affiliate/membership.ts` and the recruiting page in `(affiliate-portal)/affiliate/join`.
- Record an affiliate payout or seller payout request: [packages/db/src/affiliate/payments.ts](packages/db/src/affiliate/payments.ts) — seller-run affiliate payments record off-platform transfers with shared statements; legacy seller payouts live in `ledger/payouts.ts`.
- Issue, pay, or export a store subscription invoice (tagihan langganan): [packages/db/src/billing/invoices.ts](packages/db/src/billing/invoices.ts) — one creator for cron, seller and Owner console; payment attempts and CSV export live in `billing/attempts.ts` and `billing/export.ts`, settlement by bank transfer in `billing/console.ts`.
- Make a store VIP (gratis) or extend its trial (perpanjang trial toko): [packages/db/src/billing/vip.ts](packages/db/src/billing/vip.ts) — VIP is four-eyes, a longer trial takes one person; the state itself is derived in `billing/period.ts`, the screen is `(operator)/admin/stores/store-vip.tsx`.
- Mark a subscription invoice paid by bank transfer (tagihan langganan lunas): [packages/db/src/billing/console.ts](packages/db/src/billing/console.ts) — four-eyes; `applyCoverage` in `billing/state.ts` then extends the store's period once.
- Print a subscription invoice (cetak tagihan, invoice PDF): [apps/web/src/app/(seller)/seller/billing](apps/web/src/app/%28seller%29/seller/billing) — `invoices/[id]/cetak`, an A4 page that the browser prints or saves as PDF.
- Change the billed subscription price (harga langganan), its 3, 6 or 12 month terms (bulan) or PPN: [packages/db/src/billing/console.ts](packages/db/src/billing/console.ts) — each change is a new `subscription_plan` version for later invoices only; the public pages show their own constants (`components/site/plan.ts`).
- Change the price shown on the public site (harga paket di halaman depan): [apps/web/src/components/site/plan.ts](apps/web/src/components/site/plan.ts) — constants for the public pages only; the billed price is the `subscription_plan` version, and both must be changed.
- Set the bank account for subscription transfers (nomor rekening transfer langganan): [packages/db/src/billing/transfer-account.ts](packages/db/src/billing/transfer-account.ts) — four-eyes, append-only versions, empty until the owner sets one.
- Record a faktur pajak from Coretax for a paid subscription invoice (nomor faktur, daftar faktur, unduh CSV): [packages/db/src/billing/faktur.ts](packages/db/src/billing/faktur.ts) — made by hand, never sent by the platform; the seller's NPWP or NIK is in `billing/tax-data.ts`, the company's own NPWP, PKP date and address in `tax/entity-profile.ts` (Billing in the Owner console).
- Check a seller's "Saya sudah transfer" (kabar transfer, menunggu dicek), or take back a transfer recorded by mistake (koreksi, salah catat): [packages/db/src/billing/transfer-claim.ts](packages/db/src/billing/transfer-claim.ts), [packages/db/src/billing/transfer-correction.ts](packages/db/src/billing/transfer-correction.ts) — a claim settles nothing; a correction is four-eyes and only for the latest covered period without a faktur.
- When Seller Admin turns read-only: past due, grace, suspended (masa tenggang): [packages/db/src/billing/access.ts](packages/db/src/billing/access.ts) — writes stop when the grace ends, storefront and checkout keep running; the guard is `requireCap` in `platform/scoped.ts`.
- Open a store, suspend or reopen it (buka toko baru, tangguhkan toko, aktifkan toko): [packages/db/src/platform/platform.ts](packages/db/src/platform/platform.ts) — Owner console only: `createStore` and `setStoreStatus`; the screen is `(operator)/admin/stores`, the steps are in `docs/RUNBOOK.md`.
- Invite a store owner or team member (undang pemilik, undangan penjual, tambah staf, karyawan toko): [packages/db/src/platform/accounts.ts](packages/db/src/platform/accounts.ts) — commits expiring invitation and mail intent atomically; acceptance route `apps/web/src/app/(identity)/invite` checks the invited email.
- What a role of a store may do (hak akses staf, role permission): [packages/db/src/platform/scoped.ts](packages/db/src/platform/scoped.ts) — the capability table of owner and staff and its guard `requireCap`; members change in `membership.ts`.
- Handle login, password change and recovery, TOTP MFA, and step-up (ganti password, lupa password, two factor, 2FA): [apps/web/src/lib/auth.ts](apps/web/src/lib/auth.ts) — browser auth screens (`(identity)/login`, `(identity)/account/security`) post through `/api/auth/*` with origin, CSRF, and rate checks.
- Separate Better Auth sessions and cookies per surface: [apps/web/src/lib/auth.ts](apps/web/src/lib/auth.ts) — host selects the exact surface instance (`owner`, `seller`, `affiliate`, `buyer`, or local path mode via `platform/host.ts`).
- Enforce rate limits and trusted client IP extraction: [packages/db/src/platform/rate-limit.ts](packages/db/src/platform/rate-limit.ts) — Postgres fixed-window counters keyed by HMAC fingerprints using one configured `CLIENT_IP_HEADER` (`platform/client-ip.ts`).
- Dispatch hostnames and surface paths: [packages/db/src/platform/host.ts](packages/db/src/platform/host.ts) — enforces two root domains, fails closed on unknown hosts, lists the public apex pages (`APEX_PUBLIC_PATHS`), and is applied in `apps/web/src/proxy.ts`.
- Connect a seller's own custom domain (domain sendiri toko, CNAME, domain utama), its certificate and primary address: [packages/db/src/platform/domains.ts](packages/db/src/platform/domains.ts) — the seller's claim (`(seller)/seller/settings/domains`) queues `domain.sync`; only the worker speaks to the provider (`platform/domain-provider.ts`, off in production until configured).
- Build a public store link or redirect to the primary host: [packages/db/src/platform/custom-host.ts](packages/db/src/platform/custom-host.ts) — `primaryStoreLinks` is the one way to make a store link; web pages use `storefrontHome` in `apps/web/src/lib/storefront.ts`.
- Add or change a public marketing page of bukalaris.com (halaman publik, beranda, fitur, tentang, kontak, header, menu, footer): [apps/web/src/components/site](apps/web/src/components/site) — shell, navigation, contacts and metadata; pages live in `apps/web/src/app/(platform)`, and a new path must be added to `APEX_PUBLIC_PATHS` in `platform/host.ts` or it answers 404.
- Change the simulation on the home page (simulasi landing page, karakter Rani Dito Sinta): [apps/web/src/components/site/home-playground.tsx](apps/web/src/components/site/home-playground.tsx) — example products and step texts are in `home-data.ts` beside it.
- Change the Bukalaris logo, slogan or browser icon (logo, favicon, ikon, gambar share): [apps/web/src/components/brand/logo.tsx](apps/web/src/components/brand/logo.tsx) — one drawing for every Bukalaris surface, never on a page of a store; icons and share picture lie beside it, `public/favicon.ico` and `docs/brand/` are made from the same paths.
- Edit the public legal pages, terms and privacy policy (syarat ketentuan, kebijakan privasi, syarat afiliasi): [apps/web/src/components/legal-shell.tsx](apps/web/src/components/legal-shell.tsx) — shared frame, version and effective date; texts live in `apps/web/src/app/(platform)`, claims are checked in `docs/legal`, and accepted seller terms are separate in `platform/terms.ts`.
- Correct a store's name or address (ganti nama atau alamat toko, slug): [packages/db/src/storefront/content.ts](packages/db/src/storefront/content.ts) — `updateStoreIdentity` needs `tenants.manage` and a reason; the address changes only while the store has no order.
- Close a store for a while (toko libur, tutup sementara): [packages/db/src/storefront/pause.ts](packages/db/src/storefront/pause.ts) — read against the database clock, so it reopens without a job; buyers cannot order, the seller can still enter a chat order.
- Set CSP nonces, HSTS, and response security headers: [apps/web/src/lib/security-headers.ts](apps/web/src/lib/security-headers.ts) — mints per-request CSP nonces on HTML routes in `apps/web/src/proxy.ts` and sends HSTS over HTTPS only when `HSTS_MAX_AGE` is set.
- Enforce tenant isolation with row level security (RLS) and definer resolvers: [packages/db/src/platform/scoped.ts](packages/db/src/platform/scoped.ts) — every store query binds transaction-local `app_store_id()` (`platform/tenant.ts`) under policies tracked in `platform/isolation-registry.ts`.
- Inspect the Log System or operator audit trail: [packages/db/src/ops/ops.ts](packages/db/src/ops/ops.ts) — allowlist-only field redaction (`ops/console-redaction.ts`) with `logs.read` and `audit.read` gates on `/admin/logs` and `/admin/audit`.
- Request, approve, and consume a four-eyes approval: [packages/db/src/ops/capabilities-approvals.ts](packages/db/src/ops/capabilities-approvals.ts) — binds second-person approval (`/admin/approvals`) to canonical payload SHA-256 and fresh MFA verification.
- Add an Owner console page or a row in a side menu (new admin page, tambah halaman admin, tambah menu sidebar): [packages/db/src/ops/console-routes.ts](packages/db/src/ops/console-routes.ts), [apps/web/src/app/(seller)/seller/nav.tsx](apps/web/src/app/%28seller%29/seller/nav.tsx) — an `/admin` page needs its exact path and capability there, `consoleGate` as the first call and an ARCH-5 row; the seller menu only hides a row, the page and its service still check.
- Mask customer phone and other personal data, and log who may see it: [packages/db/src/ops/accounts-governance.ts](packages/db/src/ops/accounts-governance.ts) — masks PII in the data layer; time-bounded reveals (`ops/accounts-governance-reveal.ts`, `ops/console-access.ts`) require an open case, purpose, and audit row.
- Enqueue, claim, schedule, or recover outbox background jobs: [packages/db/src/ops/jobs/jobs.ts](packages/db/src/ops/jobs/jobs.ts) — priority-ordered `FOR UPDATE SKIP LOCKED` claims with leases and dispatch fencing run by `packages/db/src/worker.ts` and `ops/jobs/scheduler.ts`.
- Add a scheduled job (cron job, tambah job terjadwal): [packages/db/src/ops/jobs/scheduler.ts](packages/db/src/ops/jobs/scheduler.ts) — `registerSchedule` in the job's module, its import in `worker.ts`, and a `platform_job_kind` row by migration: without that row the whole tick fails and no schedule runs.
- Send transactional email or inspect the local mail outbox: [packages/db/src/ops/jobs/mail.ts](packages/db/src/ops/jobs/mail.ts) — writes durable mail intent in-transaction; worker delivers via Cloudflare Email Sending (`platform/mail-cloudflare.ts`) or local `/dev/outbox`.
- Change how a mail looks (tampilan email, template email, desain email): [packages/db/src/ops/jobs/mail-html.ts](packages/db/src/ops/jobs/mail-html.ts) — made from the stored text when it is sent; look at one in `/dev/outbox/<id>`.
- Upload, resize, strip metadata, and serve product media or logos: [packages/db/src/storefront/media-variants.ts](packages/db/src/storefront/media-variants.ts) — libvips re-encodes fixed sRGB widths without EXIF; stored and served with sandboxing CSP by `apps/web/src/lib/media.ts`.
- Write or change a blog article of a store (blog, artikel, kategori artikel, sampul): [packages/db/src/storefront/content.ts](packages/db/src/storefront/content.ts) — `createPage`, `updatePage` with kind `post`, `listPublishedPosts`; screens in `apps/web/src/app/(seller)/seller/pages`.
- Change a store address or add a word at its root (URL toko, alamat halaman, redirect lama): [packages/db/src/platform/host.ts](packages/db/src/platform/host.ts) — `RENAMED_STORE_PATHS`, `currentStorePath`, `RESERVED_PAGE_SLUGS` (D-121, D-122).
- Choose or set up a storefront theme (tema toko, ganti tema, pilih tema, warna, logo toko): [packages/db/src/storefront/theme.ts](packages/db/src/storefront/theme.ts) — what each theme offers and how a saved look is checked; `content.ts` saves it, `(seller)/seller/theme` is the screen.
- Draw a storefront theme or add a new one (tambah tema baru, desain tema): [apps/web/src/app/(storefront)/s/[store]/(shop)/_themes](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/_themes) — one file and stylesheet per theme; a new name also needs `TEMPLATES` in `schema.ts`, its database check, `THEMES` and `templateLabel`. Custom A and B (tema custom, tema khusus satu toko): `CUSTOM_TEMPLATES` in schema.ts, `setStoreCustomTheme` in content.ts, `custom-theme.tsx` on the store page of the Owner console (D-120).
- Header, footer and menu of a store (navigasi toko, menu toko): [packages/db/src/storefront/menus.ts](packages/db/src/storefront/menus.ts) — without a saved menu the navigation comes from published collections and pages.
- Submit, show, hide or answer a product review (ulasan produk pembeli): [packages/db/src/storefront/reviews.ts](packages/db/src/storefront/reviews.ts) — a buyer writes through the signed `/o/[token]` link; the seller can show, hide and answer but never edit the rating or words.
- Build, version, preview, and publish a store landing page: [packages/db/src/storefront/landing.ts](packages/db/src/storefront/landing.ts) — stores immutable block-document revisions (`(seller)/seller/landing-pages`) and routes order forms through hosted checkout.
- Generate token-protected Meta CSV and Google XML product feeds: [packages/db/src/storefront/feeds.ts](packages/db/src/storefront/feeds.ts) — emits one row per active variant (`/feeds/[token]`) using stable catalog IDs matching ad signals.
- Configure and deliver browser and server ad conversion signals: [packages/db/src/storefront/signals.ts](packages/db/src/storefront/signals.ts) — shares one `event_id` across Meta, TikTok, and Google (`components/pixels`, `/api/signals`) with AES-256-GCM sealed server tokens.
- Grant and read digital product access links after payment: [packages/db/src/seller/commerce/digital.ts](packages/db/src/seller/commerce/digital.ts) — issues per-line grants only inside settlement and validates HTTPS-only untrusted seller links.
- Capture abandoned checkouts and generate WhatsApp recovery resume links: [packages/db/src/seller/commerce/abandoned.ts](packages/db/src/seller/commerce/abandoned.ts) — debounced contact capture under FORCE RLS, 60-minute idle sweep in `cleanup.ts`, and resume route `/checkout/r/[token]`.
- Author, validate, or run append-only PostgreSQL migrations: [packages/db/drizzle](packages/db/drizzle) — a later migration replaces a SQL function whole, so start from its newest body (`grep -lE '^ *CREATE (OR REPLACE )?FUNCTION .*\b<name>\b' packages/db/drizzle/*.sql | tail -1`); applied strictly as `bukalaris_owner` (`packages/db/src/migrate.ts`) and guarded by `scripts/check-migrations.mjs`.
- Add a new database table with RLS and grants (tambah tabel baru): [packages/db/src/platform/isolation-registry.ts](packages/db/src/platform/isolation-registry.ts) — every table and every `SECURITY DEFINER` function needs an entry; then regenerate the GRANT block of `packages/db/drizzle-pending/t59-contract.sql`.
- Deploy to production (deploy, rilis, Coolify): [docs/DEPLOY-COOLIFY.md](docs/DEPLOY-COOLIFY.md) — a deploy is started by hand after the owner agrees; automatic deploy stays off.
- Start or refresh the staging site (staging, uji coba sebelum produksi): [scripts/staging.sh](scripts/staging.sh) — demo data open to everybody, the Owner console behind a secret link, with every provider simulated; never give it a real key.
- Bring the staging demo data to another computer (pindah data demo staging ke device lain, tanpa akses server bagi penerima): [scripts/staging-data.sh](scripts/staging-data.sh) — `export` over SSH into one bundle, `load` into a new local database; never overwrites.
- Check production secrets, environment configuration, and compose stack: [packages/db/src/platform/production-config.ts](packages/db/src/platform/production-config.ts) — paired with `platform/boot-secrets.ts` and `docker-compose.production.yml` to refuse startup on invalid secrets, hosts, mail, or upload paths.
- Run database backups, health checks, and restore rehearsals with erasure replay (cadangan database, pulihkan data): [scripts/db-restore-rehearsal.sh](scripts/db-restore-rehearsal.sh) — restores atomic `scripts/db-backup.sh` dumps, replays privacy erasures, and verifies the isolation registry.
- Run unit, RLS integration, migration, map, and browser E2E tests: [packages/db/test](packages/db/test) — `pnpm verify` in `package.json` chains ops, migration, map, lint, typecheck, Vitest, build, and Playwright (`apps/web/e2e`).
- See what CI runs and why a check failed (CI workflow, GitHub Actions): [.github/workflows/ci.yml](.github/workflows/ci.yml) — the parts of `pnpm verify` in parallel, plus the image smoke test.

## System and development

- [AGENTS.md](AGENTS.md): repository layout, local commands, tenant isolation rules, money invariants, and Owner console conventions every contributor must follow.
- [STATUS.md](STATUS.md): current implementation status on `main` and active owner decisions; authoritative over design docs when code has moved ahead.
- [BUILD-LOG.md](BUILD-LOG.md): append-only chronological build log recording phase changes, executed verification commands, review findings, and open issues.
- [REVIEW.md](REVIEW.md): senior reviewer notes and unresolved findings read at the start of every phase before taking new work.
- [docs](docs): full Bukalaris design pack, ADRs, OpenAPI contract, runbooks, track reports, and dated code-versus-spec reviews.
- [docs/README.md](docs/README.md): documentation entry point, ownership matrix, task status legend, and historical validation records.
- [docs/02-PRD.md](docs/02-PRD.md): product requirements, phase boundaries, open decisions (`Q-*`), and owner-accepted scope across all surfaces.
- [docs/03-TECHNICAL-DESIGN.md](docs/03-TECHNICAL-DESIGN.md): component flow designs, builder trade-offs, and phase-one technical boundaries (draft; code wins on divergence).
- [docs/04-SYSTEM-ARCHITECTURE.md](docs/04-SYSTEM-ARCHITECTURE.md): trust boundaries, module ownership, and the ARCH-5 canonical system and page map checked by `pnpm map:check`.
- [docs/05-DATA-MODEL.md](docs/05-DATA-MODEL.md): logical data model, entity identity rules, foreign-key boundaries, and transaction invariants across contexts.
- [docs/06-TENANT-ISOLATION.md](docs/06-TENANT-ISOLATION.md): tenant isolation contract (`TEN-*`) covering server-derived store scopes, host resolution, and PostgreSQL RLS classes.
- [docs/07-IAM-RBAC-ABAC.md](docs/07-IAM-RBAC-ABAC.md): identity separation across surfaces, store roles, Owner console capabilities (`IAM-*`), and headless channel permissions.
- [docs/08-DOMAIN-ROUTING.md](docs/08-DOMAIN-ROUTING.md): two-root hostname topology (`bukalaris.com` and `bukalaris.id`), custom-domain CNAME rules, cookie isolation, and DOM-5 dispatch matrix.
- [docs/09-API-SPECIFICATION.md](docs/09-API-SPECIFICATION.md): HTTP contract rationale, implemented Storefront API v1 subset versus proposed endpoints, and provider integration gaps.
- [docs/10-DESIGN-SYSTEM-WHITELABEL.md](docs/10-DESIGN-SYSTEM-WHITELABEL.md): Bukalaris brand baseline, storefront white-label boundaries, landing page presentation, and hosted checkout visual separation.
- [docs/11-BILLING-PAYMENTS.md](docs/11-BILLING-PAYMENTS.md): seller-owned money boundary, AutoLaris/bank-transfer payment rules, subscription billing, and legacy platform-held ledger context.
- [docs/12-SECURITY-ARCHITECTURE.md](docs/12-SECURITY-ARCHITECTURE.md): threat model, fail-closed authorization controls (`SEC-*`), secret management, CSRF, headers, and verification gates.
- [docs/13-COMPLIANCE-PRIVACY.md](docs/13-COMPLIANCE-PRIVACY.md): engineering privacy controls, data lifecycle, retention classes, and unresolved legal/compliance applicability boundaries.
- [docs/14-SLA-DISASTER-RECOVERY.md](docs/14-SLA-DISASTER-RECOVERY.md): startup reliability objectives, backup retention, post-restore payout freeze, and restore-rehearsal acceptance rules.
- [docs/15-DELIVERY-MIGRATIONS.md](docs/15-DELIVERY-MIGRATIONS.md): append-only migration policy, verification pipeline, release gates, and local-versus-production deployment boundaries.
- [docs/16-OBSERVABILITY-RATE-LIMITING.md](docs/16-OBSERVABILITY-RATE-LIMITING.md): structured telemetry contract, internal Log System (`OBS-5`), job health queries, and abuse rate-limiting rules.
- [docs/17-UX-FLOWS-SCREEN-CONTRACTS.md](docs/17-UX-FLOWS-SCREEN-CONTRACTS.md): screen workflows, state contracts (`SC-*`, `SA-*`, `SF-*`, `AU-*`), and acceptance criteria across surfaces.
- [docs/CONTEXT-RECORD.md](docs/CONTEXT-RECORD.md): engineering context record and candidate regulatory applicability notes; explicitly not legal, tax, or compliance advice.
- [docs/context.json](docs/context.json): machine-readable context facts (`CTX-*`) used by documentation traceability checks.
- [docs/DECISIONS.md](docs/DECISIONS.md): repository-level implementation decisions (`D-1` onward), deliberate ceilings, and gated review dispositions.
- [docs/DEMO.md](docs/DEMO.md): local demo-store seed guide the six fictional Indonesian stores, their logins and what each one shows.
- [docs/DEPLOY-COOLIFY.md](docs/DEPLOY-COOLIFY.md): deployment of the site on Vultr, Coolify v4 and Cloudflare. The server is prepared since 2026-12-24, the first public deploy has not happened: its steps, the gates before it, what the real server showed, and how to switch seller domains on.
- [docs/RUNBOOK.md](docs/RUNBOOK.md): local operations runbook covering database roles, console bootstrap, backups, restore drills, container smoke tests, and the upgrade to migration 0051, before which every old worker must be stopped or returned goods are counted into stock twice.
- [docs/TASKS.md](docs/TASKS.md): sole execution queue tracking numbered tasks with scoped status lines and verification evidence.
- [docs/openapi.yaml](docs/openapi.yaml): draft OpenAPI 3.1 contract; only operations marked `x-implemented` exist under `/api/storefront/v1`.
- [docs/check-spec.py](docs/check-spec.py): Python validator checking OpenAPI local references, operation IDs, auth boundaries, and doc links without runtime calls.
- [docs/adr](docs/adr): architecture decision records (`ADR-0001` through `ADR-0018`) documenting accepted, proposed, and superseded platform decisions; read the status line of each, accepted does not mean built.
- [docs/tracks](docs/tracks): read-only per-track implementation reports recording delivered scope, verification commands, mutation checks, and open issues.
- [docs/reviews](docs/reviews): dated code-versus-specification gap reports and independent technical reviews kept as evidence, not specifications.
- [docs/research](docs/research): dated portfolio and market research notes with source citations; reference only unless adopted into specs.
- [docs/brand](docs/brand): the logo and icon files to hand out, SVG and PNG, in blue, white and ink.
- [docs/design](docs/design): `ADMIN-UI.md`, the contract of every console page and the winner on looks; `DASHBOARD-NEEDS.md`, what each console must let its user do; `PUBLIC-SITE.md`, the direction of the marketing site; `characters/`, the locked Rani/Dito/Sinta cast sheets; `UX-FLOWS-2026-12.md`, a dated walk through the flows; `benchmark/`, the pages of the products it was compared with.
- [docs/legal](docs/legal): sources, the check of each legal-page claim against the code, and the questions for the adviser, plus the draft of seller terms version 2. Not reviewed by a legal adviser: do not make a migration of the draft before that review.

## Entry points

- [apps](apps): deployable application workspaces; contains the single unified Next.js application `apps/web`.
- [apps/web](apps/web): unified Next.js App Router web app serving Owner console, Seller Admin, Affiliate Portal, storefronts, checkout, and APIs.
- [apps/web/src](apps/web/src): web application source tree holding App Router surfaces, shared UI components, request proxy, instrumentation, and libraries.
- [apps/web/src/proxy.ts](apps/web/src/proxy.ts): Next.js request proxy: resolves the host surface, looks up custom domains and a store's primary host in the database, rewrites store hosts, refuses misdirected internal renders, and stamps CSP, HSTS and request IDs. A failed lookup is a 503, never another store; `/api/health` and `/api/ready` skip it. Redirects to the primary host are sent `no-store`, because the owner can change it back.
- [apps/web/src/instrumentation-client.ts](apps/web/src/instrumentation-client.ts): registers the back-button guard before the router's own listener.
- [apps/web/src/instrumentation.ts](apps/web/src/instrumentation.ts): Node-only boot guard asserting production secrets, config, notice key, and DB role identities, plus sanitized `onRequestError` reporting.
- [apps/web/src/app](apps/web/src/app): Next.js App Router route groups separating platform, operator, seller, affiliate, buyer, checkout, storefront, identity, public services, and APIs.
- [packages](packages): workspace libraries; currently holds the single commerce core and database package `packages/db`.
- [packages/db](packages/db): PostgreSQL/Drizzle commerce core, bounded-context services, RLS migrations, outbox worker, maintenance cleanup, and integration tests.
- [packages/db/src](packages/db/src): source root for bounded-context services, database client pools, Drizzle schemas, and CLI entry points.
- [packages/db/src/index.ts](packages/db/src/index.ts): public barrel exporting vetted `@bukalaris/db` services and types while keeping opened provider keys and transports server-internal.
- [packages/db/src/worker.ts](packages/db/src/worker.ts): outbox worker. Import every new job module here, or its handlers and schedules never run. `node src/worker.ts [--once]`; wakes on `pg_notify`, runs the scheduler ticks, drains on SIGTERM.
- [packages/db/src/cleanup.ts](packages/db/src/cleanup.ts): maintenance command, every 10 minutes in production: checkout sessions, idle carts, old rate-limit windows, idempotency records, signal context, sign-ins that expired over 30 days ago; after 90 days the proof files of closed orders and the sender's name of ended transfer claims. Old buyer data goes only with `BUYER_DATA_RETENTION_DAYS`. Writes its last good and failed run (`recordCleanupRun`).
- [packages/db/src/migrate.ts](packages/db/src/migrate.ts): schema migration runner connecting strictly as `bukalaris_owner` via `MIGRATION_DATABASE_URL` with no app-role fallback.
- [packages/db/src/bootstrap-console.ts](packages/db/src/bootstrap-console.ts): out-of-band DBA CLI granting initial `staff.manage` and `break_glass.approve` capabilities via `MIGRATION_DATABASE_URL`, never exposed on web.
- [packages/db/src/check-config.ts](packages/db/src/check-config.ts): preflight CLI (`node src/check-config.ts web worker`, the `check` service of `docker-compose.production.yml`) reporting missing or invalid production secrets and config without printing values.
- [packages/db/src/erasure-replay.ts](packages/db/src/erasure-replay.ts): restore-rehearsal CLI replaying recorded buyer privacy erasures onto a restored database before it can serve traffic.
- [packages/db/src/isolation-print.ts](packages/db/src/isolation-print.ts): CLI printing the isolation registry as SQL `VALUES` rows for shell verification in `verify:docker` and restore drills.

## Features and modules

### Platform core

- [packages/db/src/platform](packages/db/src/platform): foundational tenant scoping, host dispatch, seller domains, RLS context helpers, invitations, rate limits, boot guards, mail transport, and seller terms.
- [packages/db/src/platform/scoped.ts](packages/db/src/platform/scoped.ts): sole factory for `SellerScope`, `StorefrontScope`, and `OperatorScope` plus seller role capabilities and billing read-only guards.
- [packages/db/src/platform/page.ts](packages/db/src/platform/page.ts): `pageAt`, the one place that turns a total and a page number into an offset (D-91).
- [packages/db/src/platform/tenant.ts](packages/db/src/platform/tenant.ts): transaction-local RLS wrappers (`withStore`, `inStore`, `withBuyer`, `withAffiliate`) binding `app_*_id()` settings safely on pooled connections.
- [packages/db/src/platform/zod-messages.ts](packages/db/src/platform/zod-messages.ts): Bahasa Indonesia for every validation check without a message of its own, set once for all schemas; `scoped.ts` loads it.
- [packages/db/src/platform/resolvers.ts](packages/db/src/platform/resolvers.ts): app-pool wrappers calling `bukalaris_resolver` `SECURITY DEFINER` functions to resolve slugs, tokens, orders, and attempts without `BYPASSRLS`.
- [packages/db/src/platform/host.ts](packages/db/src/platform/host.ts): a public page must be in `APEX_PUBLIC_PATHS` or it answers 404: the apex serves only those pages, `/r` and the provider callbacks. Pure, no database: which surface a host, path and method reach (DOM-5), the two roots, reserved labels, origins and cookies per surface. Storefront reads go 308 to the store's primary host, except cart, media, logo, checkout and order-status paths. `currentStorePath` maps the English store addresses of before to today's (D-121).
- [packages/db/src/platform/domains.ts](packages/db/src/platform/domains.ts): a store's own domains (T-15): add, check, make primary and remove for the seller (`domains.manage`, at most 5), the read-only Owner console list, and the worker's `syncDomain` / `sweepDomains`. The seller's half only writes the wish and queues `domain.sync`; `syncDomain` alone speaks to the provider and marks a domain active, with a lease and no open transaction during the call. A claim that waits 7 days gives the host back.
- [packages/db/src/platform/custom-host.ts](packages/db/src/platform/custom-host.ts): every public store link outside `host.ts` must use `primaryStoreLinks`, so it carries the store's primary domain. Also the proxy's lookup of the store behind a host outside both roots, cached per process for 5 seconds; a failed lookup throws and is never remembered as "no such host".
- [packages/db/src/platform/domain-name.ts](packages/db/src/platform/domain-name.ts): which host a seller may claim, without database or DNS: subdomains only (the record is a CNAME), at most 64 ASCII characters, no punycode, no local name, nothing under a platform root. `customHostCandidate` is the cheap test before any lookup; the apex test is a short rule, not the Public Suffix List.
- [packages/db/src/platform/domain-provider.ts](packages/db/src/platform/domain-provider.ts): the certificate provider of seller domains: a Cloudflare for SaaS client and an in-memory fake. `CUSTOM_DOMAIN_PROVIDER` unset means the fake in development and tests and off in production; not live anywhere yet. Only the worker calls it; the token must differ from the mail token, and errors carry a status and code, never the provider's text.
- [packages/db/src/platform/support.ts](packages/db/src/platform/support.ts): the platform's support contact from configuration; absent while unset.
- [packages/db/src/platform/accounts.ts](packages/db/src/platform/accounts.ts): store owner and staff invitations (create, resend, list with the state of their mail) plus header-safe durable `dbMailer` writing mail intent in the caller's transaction. A resend closes the old link; invitations of one store take turns under an advisory lock, so two links never work at once. Also the sign-ins of an account: list, end, and `purgeExpiredSessions` for the cleanup.
- [packages/db/src/platform/membership.ts](packages/db/src/platform/membership.ts): members of a store: list, change role, remove; locks membership rows first so concurrent edits never remove the last owner. Invitations are in `accounts.ts`.
- [packages/db/src/platform/platform.ts](packages/db/src/platform/platform.ts): Owner console store list, store creation, and suspending or reactivating a shop with a reason; the change, its status event, the audit row and the mail to the owners are one transaction.
- [packages/db/src/platform/rate-limit.ts](packages/db/src/platform/rate-limit.ts): Postgres fixed-window abuse counter and Better Auth rate-limit storage keyed only by opaque IDs or keyed HMAC fingerprints.
- [packages/db/src/platform/client-ip.ts](packages/db/src/platform/client-ip.ts): extracts client IP for abuse counters from exactly one configured `CLIENT_IP_HEADER`, never mixing proxy headers or authorizing requests.
- [packages/db/src/platform/boot-secrets.ts](packages/db/src/platform/boot-secrets.ts): production startup secret validator refusing missing, short, malformed, reused, or placeholder secrets for `web` and `worker` roles.
- [packages/db/src/platform/production-config.ts](packages/db/src/platform/production-config.ts): production startup validator checking public origins, mail config, client-IP header, the seller-domain provider, and writable upload folders for `web` and `worker`; a worker with a half-set domain provider does not start.
- [packages/db/src/platform/db-identity.ts](packages/db/src/platform/db-identity.ts): runtime PostgreSQL role identity guard proving `bukalaris_app` has `NOBYPASSRLS` and neither pool masquerades as superuser or owner.
- [packages/db/src/platform/mail-transport.ts](packages/db/src/platform/mail-transport.ts): provider-agnostic mail transport interface, timeout defaults, idempotency contract, and loopback harness rules for worker email delivery.
- [packages/db/src/platform/mail-cloudflare.ts](packages/db/src/platform/mail-cloudflare.ts): Cloudflare Email Sending transport used only by the worker process; tries again only when nothing was sent (D-106).
- [packages/db/src/platform/terms.ts](packages/db/src/platform/terms.ts): versioned seller-terms lifecycle, adviser-review gate for live provider switches, and append-only store owner acceptance checks.

### Seller commerce

- [packages/db/src/seller](packages/db/src/seller): seller bounded-context container housing the `commerce` domain services and schemas.
- [packages/db/src/seller/commerce](packages/db/src/seller/commerce): store-scoped catalog, checkout, orders, digital delivery, abandoned carts, dashboard aggregates, taxonomy, and buyer privacy services.
- [packages/db/src/seller/commerce/buyer-cancel.ts](packages/db/src/seller/commerce/buyer-cancel.ts): `buyerCanCancel` and `cancelByBuyer` for `/o/<token>`: what refuses it, the five reasons, the limit per order.
- [packages/db/src/seller/commerce/catalog.ts](packages/db/src/seller/commerce/catalog.ts): store-scoped product and variant CRUD locking product before variants, locking kind after first order, and recording `catalog_audit` rows.
- [packages/db/src/seller/commerce/checkout.ts](packages/db/src/seller/commerce/checkout.ts): server-authoritative `placeOrder` enforcing abuse limits, pre-lock shipping quotes, product-then-variant lock order, stock deduction, promotions, and payment attempts.
- [packages/db/src/seller/commerce/quantity-price.ts](packages/db/src/seller/commerce/quantity-price.ts): the one quantity-price rule (harga grosir, D-112): unit price of a variant at a quantity, for cart, checkout, chat order, landing page and ad signals. SQL repeats it once, in `order_line_change_variant` (migration 0068): change both.
- [packages/db/src/seller/commerce/orders.ts](packages/db/src/seller/commerce/orders.ts): order lifecycle transitions (`confirm`, `hold`, `reject`, `cancel`), COD risk checks, list filters, manual stock adjustments and counts, and off-platform seller refund records. Every move locks the order row; only `applyProviderTransition` reaches `completed` or `returned`, except that a digital-only order completes when it is paid; a cancellation restocks once, a return waits for the check in `order-endings.ts`.
- [packages/db/src/seller/commerce/cod-payout.ts](packages/db/src/seller/commerce/cod-payout.ts): delivered COD the courier holds, oldest first (`codPayouts`), the owner's note that it was paid out (`markCodPaidOut`, `undoCodPayout`, append-only) and the SQL for that state (`COD_PAID_OUT`) (T-204).
- [packages/db/src/seller/commerce/order-endings.ts](packages/db/src/seller/commerce/order-endings.ts): the end of an order no courier account reports on (`endOwnWaybill`, T-193: owner only, `seller_owned` orders only) and the check of returned goods (`checkReturn`, T-194: sellable units go back to stock, damaged ones never do, once per order).
- [packages/db/src/seller/commerce/order-corrections.ts](packages/db/src/seller/commerce/order-corrections.ts): correct a recipient or change a line to another variant of the same product at the same price (both before a courier booking), or a waybill the store typed itself; same row lock as booking, with audit. The waybill of a running courier booking stays; that of an ended booking is refused as the new value.
- [packages/db/src/seller/commerce/chat-order.ts](packages/db/src/seller/commerce/chat-order.ts): an order a member took by chat: builds a cart of the own store and hands it to `placeOrder`; source `chat`, no ad signal or commission (D-101).
- [packages/db/src/seller/commerce/order-replace.ts](packages/db/src/seller/commerce/order-replace.ts): which orders "Ubah pesanan" may replace (D-117), and the SQL for "replaced by" that every figure uses.
- [packages/db/src/seller/commerce/orders-export.ts](packages/db/src/seller/commerce/orders-export.ts): owner-only CSV of the filtered orders, newest 5,000, audited as `order.export`.
- [packages/db/src/seller/commerce/customers-export.ts](packages/db/src/seller/commerce/customers-export.ts): CSV of the filtered customer list, first 5,000: owner only, spends a fresh single-use second-factor proof, and writes the `customer.export` audit row in the same transaction; search text is logged as a digest.
- [packages/db/src/seller/commerce/inventory-export.ts](packages/db/src/seller/commerce/inventory-export.ts): CSV of the filtered stock list, first 5,000, from the page's own `stockList`; the cost column exists only for `finance.read`, unlimited stock is an empty cell, audited as `inventory.export`.
- [packages/db/src/seller/commerce/digital.ts](packages/db/src/seller/commerce/digital.ts): seller-hosted HTTPS access links and notes for digital products, per-line grants issued inside settlement, and single grant reader.
- [packages/db/src/seller/commerce/abandoned.ts](packages/db/src/seller/commerce/abandoned.ts): abandoned checkout contact capture under FORCE RLS, 60-minute idle sweep, signed resume links, and WhatsApp recovery queue.
- [packages/db/src/seller/commerce/dashboard.ts](packages/db/src/seller/commerce/dashboard.ts): read-only Seller Admin KPI, funnel, and top-product aggregates over Jakarta calendar periods reconciled against raw order rows.
- [packages/db/src/seller/commerce/analytics.ts](packages/db/src/seller/commerce/analytics.ts): analytics per period (T-167), on the dashboard's own definitions.
- [packages/db/src/seller/commerce/customers.ts](packages/db/src/seller/commerce/customers.ts): customers derived from the store's own orders by phone (T-166): segments, sorting, one customer's orders. `firstCustomers` is for `customers-export.ts` only, which adds the second factor and the audit row.
- [packages/db/src/seller/commerce/income.ts](packages/db/src/seller/commerce/income.ts): income per order and its CSV export (T-168), owner only, every download leaves an `income.export` audit row; definitions reconcile with the order's money.
- [packages/db/src/seller/commerce/search.ts](packages/db/src/seller/commerce/search.ts): store-scoped search and list-filter conditions of the console (plain `ilike`).
- [packages/db/src/seller/commerce/ship-queue.ts](packages/db/src/seller/commerce/ship-queue.ts): orders waiting to be booked or handed over (T-169), with the state each is in.
- [packages/db/src/seller/commerce/notes.ts](packages/db/src/seller/commerce/notes.ts): T-191 store notes on an order or a customer; written under the order row lock, refused on an erased order, erased and exported by `privacy.ts`.
- [packages/db/src/seller/commerce/cost.ts](packages/db/src/seller/commerce/cost.ts): T-191 cost price per variant, owner only (`finance.read`); the cost at the sale is copied to `order_line_cost` by a database trigger.
- [packages/db/src/seller/commerce/schema-notes.ts](packages/db/src/seller/commerce/schema-notes.ts): `order_note`, `variant_cost`, `order_line_cost`.
- [packages/db/src/seller/commerce/product-form.ts](packages/db/src/seller/commerce/product-form.ts): `saveProduct`: the product editor's one form (product, catalog attributes, access note, costs) in one transaction.
- [packages/db/src/seller/commerce/insights.ts](packages/db/src/seller/commerce/insights.ts): every figure of the seller home and the analytics page (T-180): trend by day or hour, funnel, sources, products, customers, fulfilment, promotions, work queues; definitions at the top.
- [packages/db/src/seller/commerce/waiting.ts](packages/db/src/seller/commerce/waiting.ts): the one rule for what waits for the store: counts behind menu rows, late orders at 48 and 72 hours (`lateBy`, `WAITING_SINCE`, T-201), transfer proofs to check, returned goods to check (`RETURN_TO_CHECK`) and refunds the store still owes (`REFUND_OWED`, agrees with `orderMoney().refundableIdr`). Counts only, no buyer data.
- [packages/db/src/seller/commerce/buyer-contact.ts](packages/db/src/seller/commerce/buyer-contact.ts): prepared WhatsApp chats from the seller to a buyer (order, parcel to rescue, unpaid bank transfer) and the buyer's signed status link. A chat records nothing; issuing the status link writes an audit row; for an unpaid transfer that message also says how to pay.
- [packages/db/src/seller/commerce/low-stock.ts](packages/db/src/seller/commerce/low-stock.ts): the one rule for "habis" and for "menipis": at most 5 pieces, or at most 14 days of stock at the pace of the last 30 days; a hidden variant is neither.
- [packages/db/src/seller/commerce/product-import.ts](packages/db/src/seller/commerce/product-import.ts): CSV import of new draft products: parsing, limits and errors per row.
- [packages/db/src/seller/commerce/privacy.ts](packages/db/src/seller/commerce/privacy.ts): store-owner buyer data lookup, JSON export, and irreversible contact redaction per order or by retention; an order that is not closed needs an override with a reason.
- [packages/db/src/seller/commerce/taxonomy.ts](packages/db/src/seller/commerce/taxonomy.ts): Google Product Taxonomy search, deterministic Indonesian category suggestions, GTIN validation, and optional feed attributes separate from store collections.
- [packages/db/src/seller/commerce/taxonomy-seed.ts](packages/db/src/seller/commerce/taxonomy-seed.ts): parser and idempotent SQL upserter for the bundled Google Product Taxonomy text file verified against migration `0033`.

### Storefront and promotions

- [packages/db/src/storefront](packages/db/src/storefront): public storefront queries, store settings/CMS/media, landing page revisions, headless channels, catalog feeds, and ad conversion signals.
- [packages/db/src/storefront/storefront.ts](packages/db/src/storefront/storefront.ts): public host-resolved storefront reads for active products and server-side cart mutations running inside `inStore` RLS transactions.
- [packages/db/src/storefront/theme.ts](packages/db/src/storefront/theme.ts): the three themes (D-116): what each offers the seller, its own look and home parts; `themeOf` reads `store.theme_config` and never fails, `parseLook` and `parseContent` guard the save. No database, so the editor uses it too.
- [packages/db/src/storefront/home.ts](packages/db/src/storefront/home.ts): reads for the parts of a home page: collection covers, the story's picture, the newest reviews.
- [packages/db/src/storefront/content.ts](packages/db/src/storefront/content.ts): store settings, theme, logo, collections, CMS pages, product media metadata, product search and sitemap, filtered by `scope.storeId`. It also holds Owner console services: create a store, invite its owner again, and correct its name or address (`updateStoreIdentity`); the address can change only while the store has no order, and the old one does not redirect.
- [packages/db/src/storefront/menus.ts](packages/db/src/storefront/menus.ts): header and footer menus; without a saved menu the navigation is derived from published collections and pages.
- [packages/db/src/storefront/reviews.ts](packages/db/src/storefront/reviews.ts): buyer reviews through the signed order link, seller show/hide and answer. The seller never edits a rating or its words; the buyer may, until the seller has answered.
- [packages/db/src/storefront/schema-menus.ts](packages/db/src/storefront/schema-menus.ts): `store_menu` and items; targets are compound store foreign keys, so an item never points into another store.
- [packages/db/src/storefront/schema-reviews.ts](packages/db/src/storefront/schema-reviews.ts): `product_review` table: one row per order line; name, words and answer are buyer data.
- [packages/db/src/storefront/media-variants.ts](packages/db/src/storefront/media-variants.ts): upload-time libvips image resizing into fixed sRGB widths that strips EXIF/XMP/IPTC/ICC metadata and enforces pixel caps.
- [packages/db/src/storefront/landing.ts](packages/db/src/storefront/landing.ts): landing pages as immutable revisions of typed blocks. Never remove a type from `blockSchemas`: every stored revision is parsed when read, so old pages would fail. `ADDABLE_BLOCKS` is what the editor offers (no FAQ, D-115); the address of a published page is fixed.
- [packages/db/src/storefront/channels.ts](packages/db/src/storefront/channels.ts): headless storefront channel token lifecycle (SHA-256 hash stored, plaintext shown once) and one-use checkout handoff codes.
- [packages/db/src/storefront/idempotency.ts](packages/db/src/storefront/idempotency.ts): 24-hour Storefront API idempotency replay store committed with the mutation plus channel and bad-token rate limiters.
- [packages/db/src/storefront/pause.ts](packages/db/src/storefront/pause.ts): a store closed for a holiday through a WIB day (`pauseStore`, `reopenStore`, `pauseColumns`, `storeClosed`); read against the database clock, so it reopens without a job (R-05).
- [packages/db/src/storefront/feeds.ts](packages/db/src/storefront/feeds.ts): per-store feed token lifecycle and Meta CSV / Google XML catalog feed builders using stable variant catalog IDs; product links use the store's primary domain (`primaryStoreLinks`); a store closed for a holiday is out of stock (T-209).
- [packages/db/src/storefront/signals.ts](packages/db/src/storefront/signals.ts): Meta, TikTok, and Google conversion signal settings (AES-256-GCM tokens), shared `event_id` deduplication, and server delivery handlers.
- [packages/db/src/storefront/traffic.ts](packages/db/src/storefront/traffic.ts): the store's own visit counters (D-96): one step adds one to a daily total; device class, robots and the fixed list of sources.
- [packages/db/src/storefront/schema-traffic.ts](packages/db/src/storefront/schema-traffic.ts): `store_traffic_daily`, `product_traffic_daily` and `landing_traffic_daily`: daily totals without a visitor.
- [packages/db/src/storefront/page-starters.ts](packages/db/src/storefront/page-starters.ts): starter texts for the returns, about and contact pages, with blanks the seller fills before publishing.
- [packages/db/src/promotions](packages/db/src/promotions): store-owned vouchers, flash sales, promo hub configuration, and checkout discount/quota enforcement.
- [packages/db/src/promotions/manage.ts](packages/db/src/promotions/manage.ts): seller CRUD for vouchers, flash sales, and promo hub using Jakarta wall-clock parsing and shared promotion locks.
- [packages/db/src/promotions/checkout.ts](packages/db/src/promotions/checkout.ts): server-clock voucher and flash-sale evaluation and counter reservation inside the order transaction with integer basis-point rounding; `releaseVoucher` and `releaseFlash` give a use or the quota back.
- [packages/db/src/promotions/storefront.ts](packages/db/src/promotions/storefront.ts): public promo-hub projection exposing only live usable vouchers, active flash sales, and featured collections without buyer counters.

### Payments and shipping

- [packages/db/src/payments](packages/db/src/payments): seller-owned AutoLaris connections, bank transfer accounts and proofs, payment attempts, signed callbacks, setup checklist, and fake adapters.
- [packages/db/src/payments/provider-accounts.ts](packages/db/src/payments/provider-accounts.ts): store-owned Mengantar and AutoLaris API key onboarding requiring step-up, AES-256-GCM sealing, and server-internal credential checks.
- [packages/db/src/payments/seller.ts](packages/db/src/payments/seller.ts): AutoLaris client operating strictly on a store's own sealed key so buyer payments never fall back to platform credentials.
- [packages/db/src/payments/attempts.ts](packages/db/src/payments/attempts.ts): checkout payment attempt creation persisting immutable `reff_id` and amounts before remote calls and quarantining late payments on cancelled orders.
- [packages/db/src/payments/callback.ts](packages/db/src/payments/callback.ts): app-pool AutoLaris callback trigger resolving store via signed reference and enqueuing verify-by-pull inquiry without changing order state.
- [packages/db/src/payments/signature.ts](packages/db/src/payments/signature.ts): constant-time domain-tagged HMAC-SHA256 signing and verification of AutoLaris callback tokens, failing closed when secret is missing.
- [packages/db/src/payments/bank-transfer.ts](packages/db/src/payments/bank-transfer.ts): manual bank-transfer accounts, proof uploads and expiry sweeps. Only `confirmBankTransfer` marks an order with a bill paid; `settleZeroBill` settles a bill of Rp0 inside the order transaction. An upload changes no order status.
- [packages/db/src/payments/transfer-deadline.ts](packages/db/src/payments/transfer-deadline.ts): the one deadline of an unpaid bank transfer in SQL, extensions included (`bankTransferDeadline`, T-204). Every reader uses it, never `order_bank_transfer.expires_at` alone.
- [packages/db/src/payments/proof-store.ts](packages/db/src/payments/proof-store.ts): private on-disk proof-of-transfer image storage isolated from `MEDIA_DIR`, served only behind signed order link or finance role with sandboxing CSP.
- [packages/db/src/payments/setup-checklist.ts](packages/db/src/payments/setup-checklist.ts): stateless seller readiness checklist aggregating terms, shipping, payment, and bank-transfer gates without exposing provider keys.
- [packages/db/src/payments/view.ts](packages/db/src/payments/view.ts): safe buyer and seller payment-attempt DTO stripping provider transaction IDs, provider fees, and raw callback payloads.
- [packages/db/src/payments/contract.ts](packages/db/src/payments/contract.ts): AutoLaris payment adapter types, submit profile shapes, advice response classifiers, and integer IDR validation helpers.
- [packages/db/src/payments/gateway.ts](packages/db/src/payments/gateway.ts): the one payment gateway switch (`PAYMENT_GATEWAY`), read by web, worker and the start-up check. Unset means `none`, the decision in force (D-79): COD and bank transfer only, no screen, job or callback of a gateway works. `autolaris` is the paused integration; any other name stops the start.
- [packages/db/src/payments/anomalies.ts](packages/db/src/payments/anomalies.ts): read-only operator queue of buyer payments that need a person (SA-56): paid twice, paid after close, amount mismatch.
- [packages/db/src/payments/settings.ts](packages/db/src/payments/settings.ts): conservative local AutoLaris polling intervals, callback size/count caps, and intentionally empty production channel allowlist defaults.
- [packages/db/src/payments/providers.ts](packages/db/src/payments/providers.ts): local offline `fakeMengantar` and `fakeProviders` shipping/payment adapters making zero network calls for dev and tests.
- [packages/db/src/payments/fake.ts](packages/db/src/payments/fake.ts): `FakeAutoLaris` test double with deterministic channel lists and fault injection (rejections, timeouts, lost post-create replies).
- [packages/db/src/shipping](packages/db/src/shipping): seller-owned Mengantar shipping accounts, courier/COD rules, parcel sync webhooks, shipment booking, credentials keyring, and legacy Partner code.
- [packages/db/src/shipping/seller.ts](packages/db/src/shipping/seller.ts): server-only Mengantar client for a store's own key covering quotes, area search, pickup registration, booking, and URL-key scrubbing.
- [packages/db/src/shipping/rules.ts](packages/db/src/shipping/rules.ts): single seller courier/COD/cargo eligibility filter shared by checkout shipping options and `placeOrder` validation.
- [packages/db/src/shipping/courier-rules.ts](packages/db/src/shipping/courier-rules.ts): what each Mengantar courier takes (pickup, drop-off, COD, weight, goods value), one table for checkout, booking and seller forms.
- [packages/db/src/shipping/fulfillment.ts](packages/db/src/shipping/fulfillment.ts): a booking with an unknown outcome is never repeated until the seller releases or links it; a cancelled booking never removes a waybill the seller typed. Enqueues `shipment.book`, `shipment.track` and `shipment.cancel` in the order transaction and holds their handlers, COD booking gates and refresh limits.
- [packages/db/src/shipping/batch.ts](packages/db/src/shipping/batch.ts): up to 20 orders at once: book, confirm or process, and reject or cancel with one reason, each through its single-order service and answered per order; a bulk cancel refuses an order that is paid or has a proof to check. Also courier state for the order list and packing slips.
- [packages/db/src/shipping/label.ts](packages/db/src/shipping/label.ts): the courier's own PDF label of a booked parcel; its short-lived address goes only to the browser that asked, never to a row or log.
- [packages/db/src/shipping/pickup-slots.ts](packages/db/src/shipping/pickup-slots.ts): the pickup times a booking form offers, narrowed to the slots the courier has open now.
- [packages/db/src/shipping/parcel-help.ts](packages/db/src/shipping/parcel-help.ts): courier tickets and proof of delivery of one parcel, read live and stored nowhere.
- [packages/db/src/shipping/sync.ts](packages/db/src/shipping/sync.ts): Mengantar-only lock, dedicated-account scan, per-store HMAC webhook receiver, and stale-parcel sync sweep.
- [packages/db/src/shipping/parcel-state.ts](packages/db/src/shipping/parcel-state.ts): rewording a message here changes which stored orders count as late: `waiting.ts` matches the exact text. Mengantar `status_category` mapped to our parcel and shipment statuses, plus the messages of a shipment that waits for its waybill.
- [packages/db/src/shipping/alerts.ts](packages/db/src/shipping/alerts.ts): `shipment.alert`, the mail to store owners about failed, unknown or unpaid courier bookings and problem, returning or returned parcels (`shipmentAlertOf`): one mail per store for all orders of ten minutes, recorded in `order_notification` once per order, state and owner, so each owner reads only what is new to them; no buyer data or courier text.
- [packages/db/src/shipping/credentials.ts](packages/db/src/shipping/credentials.ts): AES-256-GCM keyring sealing and key-rotation reseal sweep for `shipping_credentials`, `payment_credentials`, and `integration_tokens`.
- [packages/db/src/shipping/dispatch.ts](packages/db/src/shipping/dispatch.ts): durable per-provider-account dispatch lease serializing remote shipping writes without holding an open database transaction.
- [packages/db/src/shipping/live-setting.ts](packages/db/src/shipping/live-setting.ts): Owner console production-call switch for seller Mengantar accounts; off by default and gated by recorded sandbox pass and audit reason; and the four-eyes switch for opening accounts for stores (T-241).
- [packages/db/src/shipping/provinces.ts](packages/db/src/shipping/provinces.ts): internal Indonesian province slugs and area-label resolution used for seller COD province blocks.
- [packages/db/src/shipping/copy.ts](packages/db/src/shipping/copy.ts): white-label scrubbing replacing provider vendor names and unknown raw statuses with safe Indonesian "Bukalaris Kirim" copy.
- [packages/db/src/shipping/shipping.ts](packages/db/src/shipping/shipping.ts): shipping of every store: `shippingOptions` quotes the couriers at checkout, `parcelWeightKg` is the one parcel weight (physical lines, rounded up, at least 1 kg). `setPickupAddress` registers the address with the store's own active Mengantar account before saving it; `setPickupArea` saves at once, and a new area cancels that registration until the address is saved again. Only the platform margin (`applyMargin`) is legacy: a store on its own account has none.
- [packages/db/src/shipping/accounts.ts](packages/db/src/shipping/accounts.ts): allowlisted shipping-account DTOs, the choice of the account an order ships on, the console's account list and the re-seal of stored keys. Nothing here opens an account (T-240, ADR-0018).
- [packages/db/src/shipping/policy.ts](packages/db/src/shipping/policy.ts): Owner console shipping discount, disabled cashback drafts, and courier service policy management gated by `shipping.manage` and four-eyes.
- [packages/db/src/shipping/reconciliation.ts](packages/db/src/shipping/reconciliation.ts): Owner console COD reconciliation counts grouped by frozen provider account (legacy platform-held flow, gated by `payouts.reconcile`).
- [packages/db/src/shipping/account-request.ts](packages/db/src/shipping/account-request.ts): a store owner's request for a Mengantar account (T-241, ADR-0018): `requestMengantarAccount`, `mengantarAccountRequest`, `cancelMengantarRequest`, the paste path's `closeForPaste`, `reconnectMengantarAccount`, `wakeMengantarRequest`, the consent text `MENGANTAR_CONSENT_TEXT`, and the worker round `runMengantarRequest`.
- [packages/db/src/shipping/mengantar/account-port.ts](packages/db/src/shipping/mengantar/account-port.ts): neutral port for opening an account, and its in-memory fake, which refuses to run in production. The real adapter is not in this repository.
- [packages/db/src/shipping/mengantar](packages/db/src/shipping/mengantar): server-only Mengantar HTTP client, schemas, entry gate, and legacy platform/Partner adapters; never import in browser code.
- [packages/db/src/shipping/mengantar/fake.ts](packages/db/src/shipping/mengantar/fake.ts): documented provider error answers given through the real client and adapter, for local runs and tests.
- [packages/db/src/shipping/mengantar/index.ts](packages/db/src/shipping/mengantar/index.ts): server-only barrel re-exporting Mengantar client, adapter, booking, gate, and partner modules.
- [packages/db/src/shipping/mengantar/client.ts](packages/db/src/shipping/mengantar/client.ts): server-only Mengantar HTTP client redacting URL-path API keys from errors/logs and gating write calls behind `MENGANTAR_WRITE_ENABLED=1`.
- [packages/db/src/shipping/mengantar/adapter.ts](packages/db/src/shipping/mengantar/adapter.ts): `ShippingAdapter` over the platform Mengantar account using account-level `/order/estimate` rates (legacy platform-held flow).
- [packages/db/src/shipping/mengantar/booking.ts](packages/db/src/shipping/mengantar/booking.ts): shipment `createOrder`, `payUnpaid`, and tracking parsers for platform Mengantar booking, refusing writes unless explicitly enabled.
- [packages/db/src/shipping/mengantar/gate.ts](packages/db/src/shipping/mengantar/gate.ts): T-48 entry gate requiring recorded key-rotation evidence before any real platform Mengantar read or sandbox call.
- [packages/db/src/shipping/mengantar/schemas.ts](packages/db/src/shipping/mengantar/schemas.ts): loose Zod response schemas observed against Mengantar area, pickup, courier rate, and receiver score endpoints.

### Billing and ledger

- [packages/db/src/billing](packages/db/src/billing): platform-owned store subscription: versioned plan with terms of 1, 3, 6 and 12 months, access policy, VIP and longer trial, invoices, bank-transfer settlement, hourly cycle, dunning intents and CSV export. Online payment through AutoLaris is off unless `PAYMENT_GATEWAY` names it.
- [packages/db/src/billing/access.ts](packages/db/src/billing/access.ts): the read-only rule stands twice in this file, in TypeScript and in `billingStateSql` (Owner console lists): change both together. Seller access from stored facts and the clock, never from a cron run: writes stay allowed in trial, paid period, VIP and grace (`past_due`); Seller Admin turns read-only when the grace ends (`suspended`); storefront and checkout keep running.
- [packages/db/src/billing/period.ts](packages/db/src/billing/period.ts): pure Asia/Jakarta billing dates and `deriveBillingState` (trial, active, past_due, suspended, vip), the next period to invoice, when an invoice lapses, how long a store stays covered after a VIP (`vipResume`), and the month helpers (`monthOf`, `lastDay`). Periods count from the anchor; the `subscription_invoice_guard` trigger repeats the period formula in SQL.
- [packages/db/src/billing/plan.ts](packages/db/src/billing/plan.ts): the `subscription_plan` version in force at an instant, the price of each term (`planPrice`) and the four offers with PPN and saving (`termOffers`), empty when PPN is on without an effective policy.
- [packages/db/src/billing/price-schedule.ts](packages/db/src/billing/price-schedule.ts): writes plan versions (`appendPlan`) and holds the one subscription price that waits for its date (harga terjadwal): a dearer term starts at least 14 full days after it is run (`priceStart`), and the hourly billing run makes it a version (`startDuePrice`). Until then no reader of the plan sees it.
- [packages/db/src/billing/vip.ts](packages/db/src/billing/vip.ts): free period without billing: a VIP store (gratis) and a longer trial (perpanjang trial), gated by `billing.manage`. Granting VIP is four-eyes (`billing.vip`) and voids unpaid invoices, refused while a payment is under way; ending a VIP or extending a running, never paid trial takes one person and a reason. Covered time left before the VIP runs again after it.
- [packages/db/src/billing/transfer-account.ts](packages/db/src/billing/transfer-account.ts): the bank account (rekening tujuan langganan) sellers transfer the subscription to. A change is four-eyes (`billing.transfer_account`) and adds a version, never an edit; nothing is seeded, so without one the seller is told to contact the team. Not the store's own buyer accounts.
- [packages/db/src/billing/state.ts](packages/db/src/billing/state.ts): per-store `lockSubscription`, taken first by every state change, settlement and comp; persists the derived state, closes a VIP (`closeVip`), logs append-only events. Only `applyCoverage` gives an invoice's paid period, once per invoice.
- [packages/db/src/billing/invoices.ts](packages/db/src/billing/invoices.ts): `ensureSubscriptionInvoice`, the one invoice creator for cron, seller and Owner console, for the next uncovered period and a term of 1, 3, 6 or 12 months; a VIP store gets none, nor does the cron bill a store the platform suspended (`platformSuspended`). Another term voids and replaces the unpaid invoice, refused while a payment or a recorded transfer is open. An unpaid invoice lapses with its first period; nothing is billed backwards.
- [packages/db/src/billing/attempts.ts](packages/db/src/billing/attempts.ts): seller side of paying a subscription (`billing.pay`): `chooseTerm` picks the months, `paySubscription` makes the one live online attempt per invoice. Dormant without `PAYMENT_GATEWAY`: no channel is offered and the seller pays by bank transfer. Only a provider inquiry settles an attempt, never a callback body.
- [packages/db/src/billing/callback.ts](packages/db/src/billing/callback.ts): app-pool AutoLaris callback dispatcher routing signed references to order or subscription verify-by-pull jobs without mutating money.
- [packages/db/src/billing/cycle.ts](packages/db/src/billing/cycle.ts): hourly platform-pool `billing.cycle` evaluator lapsing unpaid invoices, syncing store billing states, and scheduling upcoming invoices/dunning; a store the platform suspended gets no new invoice or notice (`platformSuspended`, T-209).
- [packages/db/src/billing/dunning.ts](packages/db/src/billing/dunning.ts): the five subscription reminder mails (trial ending, invoice ready, past due, grace ending, suspended), once per store and reference, off until `billing_control.dunning_enabled`; `cycle.ts` decides when. That switch does not stop the texts sent because a person acted: the invoice reminder (`reminder.ts`), transfer recorded, not found, corrected, faktur recorded.
- [packages/db/src/billing/reminder.ts](packages/db/src/billing/reminder.ts): "Kirim pengingat": one mail about one unpaid invoice asked for by an operator, once per invoice and WIB day, also with the dunning switch off.
- [packages/db/src/billing/transfer-claim.ts](packages/db/src/billing/transfer-claim.ts): "Saya sudah transfer": the store owner states a transfer, the team answers it or records it. An open claim holds the invoice against a change by hand, never against the hourly cycle. The sender name is personal data, erased by `eraseClaimSenders`.
- [packages/db/src/billing/transfer-correction.ts](packages/db/src/billing/transfer-correction.ts): four-eyes undo of a wrongly recorded bank transfer: the invoice ends void and the covered time goes back. The conditions and the undo itself are the triggers of `subscription_transfer_correction` (migration 0061).
- [packages/db/src/billing/vat.ts](packages/db/src/billing/vat.ts): reads confirmed subscription PPN rate strictly through `billing_effective_vat(date)` resolver with zero hardcoded tax rates.
- [packages/db/src/billing/breakdown.ts](packages/db/src/billing/breakdown.ts): pure `invoiceBreakdown`: the stored amount in the legal form (12% of 11/12 of the price) when it fits exactly, else as stored. `PRICE_STEP_IDR` keeps new plan prices in whole hundreds so it always fits.
- [packages/db/src/billing/faktur.ts](packages/db/src/billing/faktur.ts): register of fakturs made by hand in Coretax: open and late list, one month and its sums (`paidOnSql`: the WIB day the money arrived, D-118), `recordFaktur` (one in force per invoice, a number once), `closeFaktur` (cancelled or replaced, the record stays), the seller's view, and the CSV to type from. The CSV opens sealed tax data, so it needs `tax.manage` and a reason and is logged.
- [packages/db/src/billing/tax-data.ts](packages/db/src/billing/tax-data.ts): who a store's faktur is made out to, given by the store owner (`billing.pay`) in versions; sealed, only the last four digits come back, reached through functions bound to the store.
- [packages/db/src/billing/export.ts](packages/db/src/billing/export.ts): bounded one-year seller subscription invoice CSV export preserving stored integer IDR amounts and WIB timestamps.
- [packages/db/src/billing/console.ts](packages/db/src/billing/console.ts): Owner console billing actions: mark an invoice paid by bank transfer (extends coverage; one transfer reference per invoice, oldest invoice first), comp one month, void, prices of the four terms, trial and grace days, PPN switch, billing controls. Mark-paid, comp and prices are four-eyes; the PPN switch needs `tax.manage`, one person and an effective VAT policy.
- [packages/db/src/billing/console-invoices.ts](packages/db/src/billing/console-invoices.ts): the invoice list of all stores for the Owner console.
- [packages/db/src/billing/settings.ts](packages/db/src/billing/settings.ts): named billing constants: the terms and their price columns, invoice lead time, instruction lifetime, callback limits, dunning leads, limits of trial, grace and trial extension. Prices, trial days, grace days and PPN are `subscription_plan` versions, not constants.
- [packages/db/src/ledger](packages/db/src/ledger): money-mode boundary enforcement plus legacy platform-held seller ledger, payouts, refunds, COD reconciliation, and invariant verification.
- [packages/db/src/ledger/boundary.ts](packages/db/src/ledger/boundary.ts): enforces the `seller_owned` versus `platform_held` money boundary and store activation checks mirrored by SQL `store_money_mode`.
- [packages/db/src/ledger/finance.ts](packages/db/src/ledger/finance.ts): pure integer largest-remainder order financial allocation engine frozen onto `order_financials` at checkout time.
- [packages/db/src/ledger/ledger.ts](packages/db/src/ledger/ledger.ts): append-only single-entry seller ledger computing balances strictly by `SUM(amount_idr)` (legacy platform-held flow, blocked for `seller_owned` orders).
- [packages/db/src/ledger/booking.ts](packages/db/src/ledger/booking.ts): pre-lock live shipping re-quote and shipping cost reservation/reversal for legacy platform-held shipment booking.
- [packages/db/src/ledger/release.ts](packages/db/src/ledger/release.ts): `ledger.release` job releasing pending prepaid and reconciled COD ledger entries to available balance (legacy platform-held flow).
- [packages/db/src/ledger/payouts.ts](packages/db/src/ledger/payouts.ts): store-owner payout destination management (72-hour hold, step-up) and withdrawal requests under per-store lock (legacy platform-held flow).
- [packages/db/src/ledger/refunds.ts](packages/db/src/ledger/refunds.ts): buyer refund destination submission behind signed order links and late-payment obligation conversion (legacy platform-held flow).
- [packages/db/src/ledger/reconciliation.ts](packages/db/src/ledger/reconciliation.ts): where COD money settles for legacy platform-held stores: the Owner console COD reconciliation batch workflow, gated by `payouts.reconcile` and four-eyes (legacy platform-held flow).
- [packages/db/src/ledger/transfer.ts](packages/db/src/ledger/transfer.ts): Owner console manual bank transfer lifecycle for legacy payouts and refunds with four-eyes approval, claim leases, and receipt sniffing.
- [packages/db/src/ledger/stepup.ts](packages/db/src/ledger/stepup.ts): session-bound single-use seller MFA step-up proof issuer and consumer via `issue_store_step_up` with rate limits.
- [packages/db/src/ledger/control.ts](packages/db/src/ledger/control.ts): post-restore `payout_control.frozen` kill switch blocking payout requests, transfers, and COD releases until reconciled.
- [packages/db/src/ledger/console.ts](packages/db/src/ledger/console.ts): Owner console money position, reconciliation queues, and four-eyes ledger adjustment services selecting only masked last-4 bank digits.
- [packages/db/src/ledger/verify.ts](packages/db/src/ledger/verify.ts): read-only repeatable-read ledger invariant verifier checking all nine balance, booking, payout, reconciliation, and `seller_owned` boundary rules.
- [packages/db/src/ledger/settings.ts](packages/db/src/ledger/settings.ts): named local constants for legacy ledger minimums, 72-hour payout destination hold, claim leases, and receipt byte limits.
- [packages/db/src/ledger/fixtures.ts](packages/db/src/ledger/fixtures.ts): local-only test/seed helper seeding fake COD-capable courier policies; never called in production.

### Affiliate, buyer, tax, and reserved member area

- [packages/db/src/affiliate](packages/db/src/affiliate): seller-run store affiliate programme: platform affiliate identities, store memberships, links, referral attribution, commissions, payment records, and fraud counters. Typed codes are unused since D-113.
- [packages/db/src/affiliate/accounts.ts](packages/db/src/affiliate/accounts.ts): platform affiliate signup (verified email only), own-affiliate context, and referral links. The functions for typed codes have no screen since D-113 and stay for old records.
- [packages/db/src/affiliate/membership.ts](packages/db/src/affiliate/membership.ts): store affiliate membership applications, seller approval/suspension, and commission obligation queries backed by SQL state-machine triggers.
- [packages/db/src/affiliate/notify.ts](packages/db/src/affiliate/notify.ts): one mail per membership decision or recorded payment through `affiliate_notify()`; the store never gets the address.
- [packages/db/src/affiliate/seller.ts](packages/db/src/affiliate/seller.ts): store-scoped affiliate programme settings (closed by default), per-product opt-in rate overrides, and per-store affiliate blocks.
- [packages/db/src/affiliate/ledger.ts](packages/db/src/affiliate/ledger.ts): an affiliate's own commission ledger: filter, sums and CSV.
- [packages/db/src/affiliate/terms.ts](packages/db/src/affiliate/terms.ts): versioned append-only affiliate programme terms accepted by sellers on activation and by affiliates on store application.
- [packages/db/src/affiliate/code.ts](packages/db/src/affiliate/code.ts): pure parsers for click IDs, the continuity cookie and click requests. Typed codes are parsed too, but no screen asks for one since D-113.
- [packages/db/src/affiliate/click.ts](packages/db/src/affiliate/click.ts): `GET /r/[token]` referral click capture resolving target store and product strictly from the link record, never caller input.
- [packages/db/src/affiliate/referral.ts](packages/db/src/affiliate/referral.ts): shared checkout referral resolver, commission planner, store eligibility lock, and attribution recorder used by `placeOrder`.
- [packages/db/src/affiliate/commission.ts](packages/db/src/affiliate/commission.ts): pure BigInt affiliate commission calculator applying one floor across the full weighted line sum with zero floats.
- [packages/db/src/affiliate/payments.ts](packages/db/src/affiliate/payments.ts): off-platform affiliate payment records, corrections, reversals, affiliate confirmation answers, bank details, and shared seller/affiliate statements.
- [packages/db/src/affiliate/catalog.ts](packages/db/src/affiliate/catalog.ts): platform-pool affiliate catalog projection read model and `effectiveOfferRate` helper; checkout always re-checks live rows.
- [packages/db/src/affiliate/risk.ts](packages/db/src/affiliate/risk.ts): read-only phase-1 affiliate fraud counters and risk-queue flags computed from database observation counters without browser fingerprinting.
- [packages/db/src/affiliate/settings.ts](packages/db/src/affiliate/settings.ts): named default affiliate attribution window, hold days, basis-point bounds, and click/code/apply rate-limit constants pinned to migrations.
- [packages/db/src/buyer](packages/db/src/buyer): global buyer identity core: phone/email normalization, keyed contact fingerprints, and post-checkout buyer resolution (portal UI unbuilt).
- [packages/db/src/buyer/normalize.ts](packages/db/src/buyer/normalize.ts): canonical pure Indonesian phone and email normalizer shared by risk checks, privacy lookups, ad signals, and rate limits.
- [packages/db/src/buyer/normalize-sql.ts](packages/db/src/buyer/normalize-sql.ts): Drizzle SQL fragments calling `buyer_phone_key` to compare stored unrewritten phone snapshots against typed queries.
- [packages/db/src/buyer/fingerprint.ts](packages/db/src/buyer/fingerprint.ts): keyed HMAC contact and client-IP fingerprinter keeping raw phone numbers, emails, and IPs out of rate-limit keys and logs.
- [packages/db/src/buyer/resolve.ts](packages/db/src/buyer/resolve.ts): sole worker caller of `SECURITY DEFINER` `buyer_resolve_order` linking completed checkouts to global buyer identities.
- [packages/db/src/tax](packages/db/src/tax): tax arithmetic and sealed tax numbers. Live: `compute.ts` works out the PPN of every subscription invoice, `seal.ts` protects the NPWP or NIK of stores and of the company, `entity-profile.ts` holds the company's data. Dormant, no screen or job calls it: withholding on affiliate payouts (`payout.ts`, `settings.ts`, `identity.ts`); switching it on is refused outside tests.
- [packages/db/src/tax/compute.ts](packages/db/src/tax/compute.ts): live: works out the PPN of every subscription invoice; `subscription_invoice_guard` repeats the sum in SQL: change both, or no invoice can be written. Pure BigInt, called by `billing/vat.ts`: the one confirmed policy on a date, base, brackets, rounding, input hash.
- [packages/db/src/tax/settings.ts](packages/db/src/tax/settings.ts): versioned prospective `tax_setting` reader and writer refusing phase-2 withholding/PKP activation outside test runtimes.
- [packages/db/src/tax/identity.ts](packages/db/src/tax/identity.ts): voluntary NPWP/NIK tax identity submission, masked listing, and withdrawal for authenticated affiliate scopes (dormant until enabled).
- [packages/db/src/tax/seal.ts](packages/db/src/tax/seal.ts): AES-256-GCM sealing and keyed fingerprints of tax numbers, names and addresses. Plaintext leaves only in the faktur CSV (`billing/faktur.ts`: `tax.manage`, a reason, logged); screens get the last four digits. A key taken out of `KEYRING_TAX_IDENTITY` makes what it sealed unreadable.
- [packages/db/src/tax/entity-profile.ts](packages/db/src/tax/entity-profile.ts): the operator company's own legal name, NPWP (sealed), PKP date and address, in versions set with `tax.manage`; an empty field is unknown and shown as such. `invoiceIssuer`: the newest name and address a printed invoice shows.
- [packages/db/src/tax/reseal.ts](packages/db/src/tax/reseal.ts): key-rotation helper re-sealing one tax identity under the current keyring version without exposing plaintext.
- [packages/db/src/tax/payout.ts](packages/db/src/tax/payout.ts): dormant payout tax computation hook running inside payout transactions with advisory locking once tax activation occurs.
- [packages/db/src/member-area](packages/db/src/member-area): reserved non-public member-area module placeholder (deferred); contains no tables, pages, or live handlers.
- [packages/db/src/member-area/index.ts](packages/db/src/member-area/index.ts): exports `RESERVED_MEMBER_AREA_PATHS` blocked with 404 in `platform/host.ts` until deferred task T-119 is scheduled.

### Owner console operations and governance

- [packages/db/src/ops](packages/db/src/ops): Owner console services: capability checks, four-eyes approvals, Log System, issue reports, account governance, PII reveals, staff management, and affiliate arrears.
- [packages/db/src/ops/capabilities.ts](packages/db/src/ops/capabilities.ts): live database `operator_grant` capability checker (`requirePlatformCap`, `hasPlatformCap`) refusing cookies, caches, or seller memberships.
- [packages/db/src/ops/capabilities-approvals.ts](packages/db/src/ops/capabilities-approvals.ts): four-eyes approval request/decision/consume workflow, canonical payload SHA-256 hashing, session MFA markers, and single-use step-up proofs.
- [packages/db/src/ops/capabilities-grants.ts](packages/db/src/ops/capabilities-grants.ts): operator capability grant and revocation writing `operator_grant_event` and revoking the target operator's sessions in one transaction.
- [packages/db/src/ops/capabilities-bootstrap.ts](packages/db/src/ops/capabilities-bootstrap.ts): DBA-only console bootstrap logic creating or granting initial `staff.manage` and `break_glass.approve` holders with runbook citation.
- [packages/db/src/ops/console.ts](packages/db/src/ops/console.ts): Owner console request authorization, audited `consoleMutation` wrapper, dashboard counts, job, webhook, outgoing-mail and provider health, and platform settings reads.
- [packages/db/src/ops/console-card.ts](packages/db/src/ops/console-card.ts): one part of a console page with its own source: hidden, failed or read.
- [packages/db/src/ops/console-figures.ts](packages/db/src/ops/console-figures.ts): order volume and subscription figures over all stores. Comp and VIP never enter a money figure; monthly recurring takes one month's share of a longer term.
- [packages/db/src/ops/console-store.ts](packages/db/src/ops/console-store.ts): the panel of one store in the Owner console: readiness, subscription and its history, last order, risk, comp, VIP and team notes. Each part is its own card with its own capability, so one failed source does not hide the others.
- [packages/db/src/ops/console-routes.ts](packages/db/src/ops/console-routes.ts): closed-by-default Owner console route registry mapping exact path templates to required capabilities and sidebar navigation.
- [packages/db/src/ops/console-access.ts](packages/db/src/ops/console-access.ts): `withPersonalDataAccess` wrapper enforcing capability-to-purpose mapping and writing immutable `personal_data_access_event` audit records before returning data.
- [packages/db/src/ops/console-approvals.ts](packages/db/src/ops/console-approvals.ts): Owner console approvals inbox (`waiting`, `ready`, `mine`, `decided`), the second person's decision with fresh MFA, and `cancelOwnApproval`: the requester takes back an own request until it has run, without MFA. A new four-eyes action that replaces a value adds its current value to `currentValues`.
- [packages/db/src/ops/console-redaction.ts](packages/db/src/ops/console-redaction.ts): strict per-action allowlist redaction for audit-log and issue-context viewers preventing unallowlisted or credential-like keys from rendering.
- [packages/db/src/ops/console-issues.ts](packages/db/src/ops/console-issues.ts): in-product "Lapor masalah" issue report sanitization, bounded context storage, filtering, assignment, and status transitions.
- [packages/db/src/ops/notices.ts](packages/db/src/ops/notices.ts): T-191 notices from the platform to every seller: publish, also by e-mail (T-207), end, and the running ones for Seller Admin.
- [packages/db/src/ops/neighbours.ts](packages/db/src/ops/neighbours.ts): previous and next of a console record in the list it was opened from; ids only.
- [packages/db/src/ops/console-issue-health.ts](packages/db/src/ops/console-issue-health.ts): per-module error health aggregation accounting for throttled log events plus the durable issue alert sink boundary.
- [packages/db/src/ops/ops.ts](packages/db/src/ops/ops.ts): internal Log System sink, allowlist field sanitizer, route-to-module mapper, sink throttle, and `logs.read`-gated log queries.
- [packages/db/src/ops/accounts-governance.ts](packages/db/src/ops/accounts-governance.ts): shared Owner console governance masking (`maskEmail`, `maskPhone`, `maskName`), query fingerprints, reason/idempotency schemas, and governed transactions.
- [packages/db/src/ops/accounts-governance-cases.ts](packages/db/src/ops/accounts-governance-cases.ts): support case lifecycle (`openCase`, `addCaseNote`, `moveCase`) with append-only notes scrubbed of contacts, URLs, and tokens.
- [packages/db/src/ops/accounts-governance-accounts.ts](packages/db/src/ops/accounts-governance-accounts.ts): masked account search (`SA-23`) and seller team diagnostic projection (`SA-24`) masking personal data in the data layer.
- [packages/db/src/ops/accounts-governance-affiliate.ts](packages/db/src/ops/accounts-governance-affiliate.ts): Owner console masked list and diagnostic view (`SA-11`) for platform-wide affiliate accounts.
- [packages/db/src/ops/accounts-governance-stores.ts](packages/db/src/ops/accounts-governance-stores.ts): store status history, optional verification records (`SA-16`), the derived risk queue (`SA-18`, limits of the stale-order and COD-return rules are constants here) and the team's append-only store notes, scrubbed of contacts and never readable by the seller.
- [packages/db/src/ops/accounts-governance-support.ts](packages/db/src/ops/accounts-governance-support.ts): governed support actions for session revocation, support recovery links, identity/affiliate suspension, and four-eyes MFA resets.
- [packages/db/src/ops/accounts-governance-reveal.ts](packages/db/src/ops/accounts-governance-reveal.ts): time-bounded personal data field reveal (`PRIV-9`), also "Hubungi pemilik" on the store page (`revealStoreOwner`, `openOwnerEmails`), and approval-gated break-glass elevation requiring an open case and purpose.
- [packages/db/src/ops/accounts-governance-staff.ts](packages/db/src/ops/accounts-governance-staff.ts): Owner console staff administration (`staff.manage` only) and access reviews protecting the last active `staff.manage` holder.
- [packages/db/src/ops/affiliate-arrears.ts](packages/db/src/ops/affiliate-arrears.ts): Owner console overdue affiliate commission arrears queue, arrears-day threshold policy, and store affiliate programme freeze/unfreeze controls.

### Web libraries and shared UI components

- [apps/web/src/lib](apps/web/src/lib): server and client helpers for Better Auth, CSRF, request context, security headers, media storage, formatting, labels, and logging.
- [apps/web/src/lib/auth.ts](apps/web/src/lib/auth.ts): per-surface Better Auth instances (`owner`, `seller`, `affiliate`, `buyer`, `local`) with host-bound cookies, TOTP/MFA hooks, and closed secret-leak endpoints.
- [apps/web/src/lib/area-search.ts](apps/web/src/lib/area-search.ts): `findAreas`, the destination search of the checkout and the hand-entered order; one answer per store and keyword is kept for ten minutes.
- [apps/web/src/lib/auth-client.ts](apps/web/src/lib/auth-client.ts): browser POST helper routing security-relevant auth actions through `/api/auth/*` so origin, CSRF, and rate checks apply.
- [apps/web/src/lib/auth-csrf.ts](apps/web/src/lib/auth-csrf.ts): server-side portal and cart CSRF tokens; refuses ambiguous duplicate session or cart cookies. On a store's own domain the store comes from the header the proxy sets, which a client cannot send.
- [apps/web/src/lib/auth-csrf-token.mts](apps/web/src/lib/auth-csrf-token.mts): pure Node HMAC CSRF token primitive and strict exact-origin validator with no Referer or sibling-host fallback.
- [apps/web/src/lib/auth-csrf-form.ts](apps/web/src/lib/auth-csrf-form.ts): React context provider and hidden `<CsrfField>` carrying request-rendered CSRF tokens to Server Action forms.
- [apps/web/src/lib/context.ts](apps/web/src/lib/context.ts): request-scoped session, store-switch cookie (`__Host-bl_store`), `sellerScope`, `isOperator`, and MFA audit helpers.
- [apps/web/src/lib/support.ts](apps/web/src/lib/support.ts): links to the support contact with the store name filled in.
- [apps/web/src/lib/device.mts](apps/web/src/lib/device.mts): browser and system names for the list of signed-in devices.
- [apps/web/src/lib/console-gate.ts](apps/web/src/lib/console-gate.ts): single Owner console entry gate (`consoleGate`, `consoleActionOp`) enforced as the first call on every `/admin` page and action.
- [apps/web/src/lib/step-up.ts](apps/web/src/lib/step-up.ts): fresh 6-digit TOTP verification against the active surface session for seller and affiliate step-up actions.
- [apps/web/src/lib/storefront.ts](apps/web/src/lib/storefront.ts): build a public store link with `storefrontHome` or `storefrontUrl` (async): they use the store's primary domain, never the request host. Also per-store cart cookies (`__Host-bl_cart_<storeId>`), host-resolved `storeOr404` / `hostStoreScope`, and buyer logo lookup.
- [apps/web/src/lib/host-header.ts](apps/web/src/lib/host-header.ts): internal proxy header names (`HOST_STORE_HEADER`, `WWW_REDIRECT_HEADER`, `DUPLICATE_COOKIES_HEADER`) and raw duplicate-cookie detector.
- [apps/web/src/lib/security-headers.ts](apps/web/src/lib/security-headers.ts): edge-safe CSP nonce builder, HSTS header constants, and static security headers shared by `proxy.ts` and `next.config.ts`.
- [apps/web/src/lib/request-id.ts](apps/web/src/lib/request-id.ts): edge-safe request correlation ID header/cookie names and validator shared across proxy, logger, and error pages.
- [apps/web/src/lib/use-request-id.ts](apps/web/src/lib/use-request-id.ts): client hook reading the short-lived correlation ID cookie so error boundaries show a support reference after failed renders.
- [apps/web/src/lib/log.ts](apps/web/src/lib/log.ts): structured JSON stdout logger and `reportRequestError` sink writer filtering fields strictly through `LOG_FIELD_ALLOWLIST`.
- [apps/web/src/lib/boot-proof.ts](apps/web/src/lib/boot-proof.ts): Node-only boot wrapper proving web database pool role identities once at server start and exiting on mismatch.
- [apps/web/src/lib/media.ts](apps/web/src/lib/media.ts): local-disk `MEDIA_DIR` file storage, responsive `srcSet` URL builders, logo component, and sandboxing-CSP `imageResponse`.
- [apps/web/src/lib/media-thumb.ts](apps/web/src/lib/media-thumb.ts): address of the smallest copy of a product cover through the seller's own media route.
- [apps/web/src/lib/shrink-photo.ts](apps/web/src/lib/shrink-photo.ts): makes a large phone JPEG smaller in the browser before upload; other formats over 5 MB are refused there (`photoToSend`, `PHOTO_HINT`).
- [apps/web/src/lib/signals.ts](apps/web/src/lib/signals.ts): server helpers extracting enabled public pixel IDs (never tokens), request signal context, and SHA-256 hashed advanced-matching payloads.
- [apps/web/src/lib/referral.ts](apps/web/src/lib/referral.ts): reads well-formed affiliate click IDs from `__Host-bl_click` continuity cookie to hand to `placeOrder` as non-authoritative selectors.
- [apps/web/src/lib/errors.ts](apps/web/src/lib/errors.ts): maps expected `DomainError` failures to user-safe Indonesian messages, builds every redirect after an action (`withError`, `savedAt`, `withSaved`, `withUndo`, each through `innerPath`), and rethrows unexpected faults.
- [apps/web/src/lib/back-guard.mts](apps/web/src/lib/back-guard.mts): who is asked first when the back button is pressed while a panel holds typed text.
- [apps/web/src/lib/list-path.mts](apps/web/src/lib/list-path.mts): the list page a record page belongs to, from its address.
- [apps/web/src/lib/list-return.mts](apps/web/src/lib/list-return.mts): the way back to a list with its filters; tested in `t183-list-return.test.ts`.
- [apps/web/src/lib/notice-token.mts](apps/web/src/lib/notice-token.mts): HMAC-SHA256 sealing and verification of `?error=` redirect notices so arbitrary query strings cannot spoof error banners; `innerPath` turns a redirect target that leaves its page or the site into `/` (T-209).
- [apps/web/src/lib/format.ts](apps/web/src/lib/format.ts): IDR money (`Rp 1.234.567`), integer counts, and explicit Asia/Jakarta WIB date/time formatters used across admin surfaces.
- [apps/web/src/lib/paging.ts](apps/web/src/lib/paging.ts): `?page=` parsing, several paged lists on one page (`listPages`), and the address a row action returns to (`listReturn`).
- [apps/web/src/lib/status.ts](apps/web/src/lib/status.ts): canonical Indonesian display labels and badge tones for order, payment, product, and job status enums.
- [apps/web/src/lib/affiliate.ts](apps/web/src/lib/affiliate.ts): Indonesian display labels and semantic badge tones for seller-run affiliate membership, commission, account, and offer statuses.
- [apps/web/src/lib/billing.ts](apps/web/src/lib/billing.ts): Indonesian display labels and tones for subscription billing states, invoice statuses, and truthful payment-source kinds.
- [apps/web/src/lib/finance.ts](apps/web/src/lib/finance.ts): Indonesian labels, tones, and bank code lists for legacy seller ledger, payout, refund, and release-basis enums.
- [apps/web/src/lib/governance.ts](apps/web/src/lib/governance.ts): bounded governance reason-code select options and Indonesian labels for Owner console account and affiliate history entries.
- [apps/web/src/lib/console-labels.ts](apps/web/src/lib/console-labels.ts): Indonesian labels paired with stored machine codes for Owner console cases, approvals, targets, and audit rows.
- [apps/web/src/lib/seller-notices.ts](apps/web/src/lib/seller-notices.ts): the running platform notices of a request, without the ones this browser put away (`notice-away.ts`).
- [apps/web/src/lib/notice-away.ts](apps/web/src/lib/notice-away.ts): the cookie `bl_notice_away`: ids only.
- [apps/web/src/lib/ui.ts](apps/web/src/lib/ui.ts): shared Tailwind class constants enforcing consistent admin cards, 44 px mobile touch rows, and 24 px minimum inline links.
- [apps/web/src/lib/utils.ts](apps/web/src/lib/utils.ts): thin re-export of the `cn` class-name merging utility used by shadcn/ui primitives.
- [apps/web/src/components](apps/web/src/components): shared React UI components for admin shells, buyer frames, identity forms, money rows, QR codes, pixels, and primitives.
- [apps/web/src/components/ui](apps/web/src/components/ui): shadcn/ui primitives with no business rules; look here before writing a control.
- [apps/web/src/components/pixels](apps/web/src/components/pixels): storefront and hosted-checkout ad pixel mount (`pixels.tsx`) and single-init browser event runtime (`runtime.tsx`); never loaded on admin surfaces.
- [apps/web/src/components/visit-counter.tsx](apps/web/src/components/visit-counter.tsx): the browser's half of the visit counters: once per tab session, no ad event involved.
- [apps/web/src/components/traffic-source.mts](apps/web/src/components/traffic-source.mts): one word for where a visit came from, out of click ids, utm and the referrer.
- [apps/web/src/components/admin-shell.tsx](apps/web/src/components/admin-shell.tsx): shared layout shell for Seller Admin, Affiliate Portal, and dark-bar Owner console with responsive navigation and shell notices.
- [apps/web/src/components/console-nav.tsx](apps/web/src/components/console-nav.tsx): grouped sidebar and mobile drawer navigation for admin surfaces with 32 px desktop and 44 px touch rows. It asks for the live badge counts and sends the whole answer on as a `LIVE_ANSWER` window event (used by the late-orders bar); an answer for another store than the one on screen is ignored.
- [apps/web/src/components/console-section.tsx](apps/web/src/components/console-section.tsx): the white panels of all three consoles: `ConsoleSection` (titled, `danger` zone), `Panel`, `Facts`, `KpiStrip`, `SettingRow`, `Nothing`, `SectionNav`, `Code`. Never a panel in a panel (D-91).
- [apps/web/src/components/buyer-frame.tsx](apps/web/src/components/buyer-frame.tsx): platform-owned neutral buyer frame for checkout, confirmation, and `/o/[token]` status pages leading with the store's name.
- [apps/web/src/components/brand](apps/web/src/components/brand): the Bukalaris logo as paths (D-119), the BL icon, the phone icon and the share picture; the root layout and `site-config.ts` name them.
- [apps/web/src/components/identity-frame.tsx](apps/web/src/components/identity-frame.tsx): shared authentication frame for login, password recovery, invitations, MFA security, support recovery, and affiliate auth pages; its footer names the operator and links the terms and privacy policy on the platform host.
- [apps/web/src/components/site](apps/web/src/components/site): a price change must be made here and in `subscription_plan`: `plan.ts` holds the shown prices, trial, grace, PPN and shared `HARGA_FAQ` as constants. The public bukalaris.com site kit: `SiteShell` (fixed morphing header, unified dark footer), `SitePageHeader`, `InviteCta` (unified dark closing band), `FiturScreensShowcase`, interactive inline SVG `icons.tsx`, interaction-triggered CSS/SVG `site-diagrams.tsx`, unified cast scenes (`home-hero-rani.webp`, `cast-*.webp` & `home-*.webp`), and `site-config.ts` with navigation, contacts and metadata; never on a tenant storefront. `LegalLinks` also stands on login and checkout.
- [apps/web/src/components/legal-shell.tsx](apps/web/src/components/legal-shell.tsx): shared frame of the three public legal pages: table of contents, operator, contact, version and effective date. `LEGAL_EFFECTIVE_DATE` is still a placeholder sentence; set it at launch, after the legal review ([docs/legal/README.md](docs/legal/README.md)).
- [apps/web/src/components/page-header.tsx](apps/web/src/components/page-header.tsx): admin page header enforcing one `h1`, optional back link, status badge, description, and single primary action button.
- [apps/web/src/components/amount-row.tsx](apps/web/src/components/amount-row.tsx): tabular right-aligned IDR money row keeping balance, payout, invoice, and commission lists aligned without horizontal scroll.
- [apps/web/src/components/bank-transfer.tsx](apps/web/src/components/bank-transfer.tsx): the amount to transfer is the order total plus the unique code (`BuyerBankTransfer.totalIdr`), never `order.total`. The buyer's bank-transfer card: frozen destination accounts, the deadline in force, proof status labels; past the deadline it shows no account number.
- [apps/web/src/components/store-way-out.tsx](apps/web/src/components/store-way-out.tsx): the way back to the store and its WhatsApp on buyer pages that cannot go on.
- [apps/web/src/components/commission-summary.tsx](apps/web/src/components/commission-summary.tsx): shared store-affiliate commission summary card rendered identically for sellers and affiliates from one shared statement.
- [apps/web/src/components/case-reason-fields.tsx](apps/web/src/components/case-reason-fields.tsx): server-rendered Owner console case reference, reason code, reason text, and per-render UUID idempotency fields.
- [apps/web/src/components/confirm-submit.tsx](apps/web/src/components/confirm-submit.tsx): submit button of a destructive form: opens our own `ConfirmDialog` naming the affected object (no browser dialog, so a test clicks the button in it), optionally only for one branch value.
- [apps/web/src/components/copy-button.tsx](apps/web/src/components/copy-button.tsx): clipboard copy button announcing copy status politely without colliding with the page's primary status region.
- [apps/web/src/components/empty-state.tsx](apps/web/src/components/empty-state.tsx): accessible empty-list panel rendered with paragraphs rather than headings so each page keeps one `h1`.
- [apps/web/src/components/filter-tabs.tsx](apps/web/src/components/filter-tabs.tsx): bookmarkable URL-driven link tab strip working without JavaScript and distinguishing the active tab by weight and underline.
- [apps/web/src/components/current-in-view.tsx](apps/web/src/components/current-in-view.tsx): scrolls the current tab of a sideways strip into view.
- [apps/web/src/components/dummy-image.tsx](apps/web/src/components/dummy-image.tsx): the illustration that stands in for a product without a photo, the same one for the same product everywhere.
- [apps/web/src/components/dummy](apps/web/src/components/dummy): the six generated illustrations `dummy-image.tsx` picks from.
- [apps/web/src/components/thumb.tsx](apps/web/src/components/thumb.tsx): a product's cover beside its name in console lists; decoration only, the name carries the text.
- [apps/web/src/components/charts](apps/web/src/components/charts): the chart kit (T-180): trend with compare and drill down, ranked bars, share bar, heatmap, funnel; plain SVG without a library.
- [apps/web/src/components/support-contact.tsx](apps/web/src/components/support-contact.tsx): WhatsApp and e-mail of the platform where a seller may need them.
- [apps/web/src/components/account-menu.tsx](apps/web/src/components/account-menu.tsx): who is signed in, account pages and sign-out.
- [apps/web/src/components/ask-button.tsx](apps/web/src/components/ask-button.tsx): an action that needs a sentence with it, asked in a dialog.
- [apps/web/src/components/command-palette.tsx](apps/web/src/components/command-palette.tsx): Ctrl/Cmd+K search over pages, actions and records.
- [apps/web/src/components/confirm-dialog.tsx](apps/web/src/components/confirm-dialog.tsx): one question before an action that is hard to undo.
- [apps/web/src/components/list-toolbar.tsx](apps/web/src/components/list-toolbar.tsx): search and filter menus above a list, all state in the address.
- [apps/web/src/components/pager.tsx](apps/web/src/components/pager.tsx): `Pager` (numbered work lists), `OlderPager` (histories by cursor) and `Capped` (says how many rows a short list shows); D-91 says which list uses which.
- [apps/web/src/components/order-contact.tsx](apps/web/src/components/order-contact.tsx): the seller's WhatsApp with the order number filled in, on the buyer's order pages.
- [apps/web/src/components/panel-form.tsx](apps/web/src/components/panel-form.tsx): inside of a `SidePanel`: fields scroll, buttons stay.
- [apps/web/src/components/quantity-input.tsx](apps/web/src/components/quantity-input.tsx): number field with minus/plus buttons; works without JavaScript, optional auto-submit for cart lines.
- [apps/web/src/components/review.tsx](apps/web/src/components/review.tsx): stars, rating bars and the text of a product review.
- [apps/web/src/components/row-links.tsx](apps/web/src/components/row-links.tsx): mouse shortcut: a click anywhere on a table row opens it; the row keeps its real link.
- [apps/web/src/components/row-menu.tsx](apps/web/src/components/row-menu.tsx): the other actions of one list row (D-88); with `status` the row's badge is the button that changes it (D-92).
- [apps/web/src/components/home-band.tsx](apps/web/src/components/home-band.tsx): the opening of a home page: shop awning, title and round shortcuts (D-92).
- [apps/web/src/components/action-tiles.tsx](apps/web/src/components/action-tiles.tsx): the queues that wait on a home page, one number each; an unreadable source says so instead of 0.
- [apps/web/src/components/stage-ribbon.tsx](apps/web/src/components/stage-ribbon.tsx): the road something travels on a home page, one number per stage on a coloured arrow; the arrow part is shared with the order flow of the seller home (D-105).
- [apps/web/src/components/date-range.tsx](apps/web/src/components/date-range.tsx): the "Rentang tanggal" control of the home page: a button-like disclosure with two date fields.
- [apps/web/src/components/mascot](apps/web/src/components/mascot): the pictures of the mascot.
- [apps/web/src/components/mascot.tsx](apps/web/src/components/mascot.tsx): the shopping-bag mascot of empty lists (D-94); decoration only, pictures in `mascot/`.
- [apps/web/src/components/money-rows.tsx](apps/web/src/components/money-rows.tsx): plain rows of label and amount used by the home, finance and Owner panels.
- [apps/web/src/components/motion-icon.tsx](apps/web/src/components/motion-icon.tsx): the project's own menu icons with one short movement on hover (D-94); CSS in `globals.css`.
- [apps/web/src/components/view-switch.tsx](apps/web/src/components/view-switch.tsx): the same records as list, board or gallery; the choice is in the address.
- [apps/web/src/components/side-panel.tsx](apps/web/src/components/side-panel.tsx): add/edit panel beside a list, open state in the address (`?panel=`).
- [apps/web/src/components/approval-step.tsx](apps/web/src/components/approval-step.tsx): one four-eyes step on the page of its subject: ask, wait for a second person, run the stored approved payload.
- [apps/web/src/components/disclosure.tsx](apps/web/src/components/disclosure.tsx): a folded block whose closed line shows its present value; native `details`.
- [apps/web/src/components/file-field.tsx](apps/web/src/components/file-field.tsx): native file field with Indonesian words and a preview of the chosen files.
- [apps/web/src/components/form-guard.tsx](apps/web/src/components/form-guard.tsx): asks before unsaved input is left behind; `differs` compares a form with what the server rendered.
- [apps/web/src/components/hash-target.tsx](apps/web/src/components/hash-target.tsx): scrolls to `#part` once streamed content stands, and opens a folded part.
- [apps/web/src/components/keep-form.tsx](apps/web/src/components/keep-form.tsx): a form that keeps what was typed when its action answers `{ error }`.
- [apps/web/src/components/link-pending.tsx](apps/web/src/components/link-pending.tsx): a small ring on a link while its page is on the way.
- [apps/web/src/components/list-keys.tsx](apps/web/src/components/list-keys.tsx): keyboard use of a list: move between rows, open, tick.
- [apps/web/src/components/list-selection.tsx](apps/web/src/components/list-selection.tsx): the ticked rows of a list and the bar with what can be done to them.
- [apps/web/src/components/plain-actions.tsx](apps/web/src/components/plain-actions.tsx): the actions of a row menu as buttons for a browser without JavaScript.
- [apps/web/src/components/request-code.tsx](apps/web/src/components/request-code.tsx): the code support asks for on an error page.
- [apps/web/src/components/route-not-found.tsx](apps/web/src/components/route-not-found.tsx): not found inside a console: the menu stays and the way out is the list of that address.
- [apps/web/src/components/save-bar.tsx](apps/web/src/components/save-bar.tsx): the one save button of a form (tombol simpan form), a bar at the bottom of the screen once something changed.
- [apps/web/src/components/read-only.tsx](apps/web/src/components/read-only.tsx): a store whose subscription lapsed (langganan habis, read-only): the save button becomes a link to extend it.
- [apps/web/src/components/share-sheet.tsx](apps/web/src/components/share-sheet.tsx): the phone's own share sheet beside a copy button.
- [apps/web/src/components/sort-head.tsx](apps/web/src/components/sort-head.tsx): a column head that sorts through a link.
- [apps/web/src/components/sort-menu.tsx](apps/web/src/components/sort-menu.tsx): the sort choice in a list toolbar, kept in the address.
- [apps/web/src/components/staff-picker.tsx](apps/web/src/components/staff-picker.tsx): a console staff member chosen by name.
- [apps/web/src/components/store-picker.tsx](apps/web/src/components/store-picker.tsx): a store chosen by name before a form about it, through plain GET steps.
- [apps/web/src/components/ticked.tsx](apps/web/src/components/ticked.tsx): the number of ticked boxes on a submit button.
- [apps/web/src/components/timeline.tsx](apps/web/src/components/timeline.tsx): events in time order, with who and why under each.
- [apps/web/src/components/store-switcher.tsx](apps/web/src/components/store-switcher.tsx): menu of the stores an account manages; the server honours the choice only for a member.
- [apps/web/src/components/store-pause.tsx](apps/web/src/components/store-pause.tsx): what a buyer reads while a store is closed for a holiday: the notice and the line in place of the order button.
- [apps/web/src/components/store-logo.tsx](apps/web/src/components/store-logo.tsx): a store's logo in the storefront, checkout and buyer frames; a square mark shows the store name beside it, a wide logo carries the name itself.
- [apps/web/src/components/notice.tsx](apps/web/src/components/notice.tsx): server-verified `?error=` / `?saved=` redirect result banner guaranteeing at most one alert or status region per page.
- [apps/web/src/components/platform-notices.tsx](apps/web/src/components/platform-notices.tsx): the band of platform notices in Seller Admin, also the preview in the console.
- [apps/web/src/components/no-script.tsx](apps/web/src/components/no-script.tsx): what a browser without JavaScript sees in place of a dialog, a menu or a panel; never a `<noscript>` around a form.
- [apps/web/src/components/notice-message.tsx](apps/web/src/components/notice-message.tsx): browser-safe alert/status banner component shared by `Notice` and client-side Better Auth forms.
- [apps/web/src/components/password-input.tsx](apps/web/src/components/password-input.tsx): password input adding a hydrated show/hide toggle (`aria-pressed`) without leaving a dead button when JavaScript is off.
- [apps/web/src/components/qr-svg.tsx](apps/web/src/components/qr-svg.tsx): pure inline SVG QR code renderer with a 4-module quiet zone on a white plate for dark-mode scanning.
- [apps/web/src/components/qris-code.tsx](apps/web/src/components/qris-code.tsx): scannable QRIS payment display rendered via `QrSvg` paired with a copyable raw payload fallback.
- [apps/web/src/components/report-issue.tsx](apps/web/src/components/report-issue.tsx): Owner console "Lapor masalah" dialog listing every submitted field transparently before posting to `reportConsoleIssue`.
- [apps/web/src/components/route-error.tsx](apps/web/src/components/route-error.tsx): in-shell error boundary for admin segments displaying request ID, digest, and retry without exposing internals.
- [apps/web/src/components/route-loading.tsx](apps/web/src/components/route-loading.tsx): `Streamed`, the slow part of a console page under a header that already stands, with the grey shape after 200 ms; no `loading.tsx` is used.
- [apps/web/src/components/status-badge.tsx](apps/web/src/components/status-badge.tsx): semantic status badge wrapping safely on 320 px screens and accepting only mapped labels and tones.
- [apps/web/src/components/submit-button.tsx](apps/web/src/components/submit-button.tsx): form submit button disabling itself and setting `aria-busy` while its Server Action is pending.
- [apps/web/src/components/landing](apps/web/src/components/landing): the two demo-store pictures (Seller Admin, storefront) on the public home and `/fitur` pages; not related to store landing pages.

## Data

- [packages/db/src/client.ts](packages/db/src/client.ts): Drizzle/postgres-js connection pool factories (`db`, `platformDb`, `createDb`) with once-per-pool role identity proof (`SEC-25`).
- [packages/db/src/schema.ts](packages/db/src/schema.ts): core Drizzle tables (users, Better Auth auth tables, stores, products, variants, carts, orders, audit log) re-exporting all context schemas.
- [packages/db/src/platform/isolation-registry.ts](packages/db/src/platform/isolation-registry.ts): authoritative per-table RLS class, login-role privilege, and `SECURITY DEFINER` function registry enforced by tests and container drills.
- [packages/db/src/platform/schema-accounts.ts](packages/db/src/platform/schema-accounts.ts): durable `mail_outbox` (body-free outcome boundary) and `store_invitation` tables re-exported by `schema.ts`.
- [packages/db/src/platform/schema-terms.ts](packages/db/src/platform/schema-terms.ts): versioned `seller_terms_version`, adviser `seller_terms_review`, and append-only per-store `store_terms_acceptance` schema tables.
- [packages/db/src/platform/schema-domains.ts](packages/db/src/platform/schema-domains.ts): `store_domain`: one claim of one host by one store. A host has one live claim, a removed claim never comes back (claim again as a new row), and a primary domain must be active. A trigger sets `proof_token` when another store was served on the host before, so a TXT record must prove the new claim.
- [packages/db/src/seller/commerce/schema-catalog.ts](packages/db/src/seller/commerce/schema-catalog.ts): historical `product_slug_alias` 308-redirect claims and append-only `catalog_audit` snapshot tables.
- [packages/db/src/seller/commerce/schema-orders.ts](packages/db/src/seller/commerce/schema-orders.ts): store-scoped `order_status_history`, `stock_adjustment`, append-only off-platform `order_seller_refund`, `order_own_waybill_end` (append-only, one per order), `order_cod_payout` (append-only; the last row says whether the courier paid the store) and `order_return_line` (written by a trigger when an order becomes `returned`, decided once).
- [packages/db/src/seller/commerce/schema-digital.ts](packages/db/src/seller/commerce/schema-digital.ts): FORCE-RLS `product_access_item`, `product_access_note`, and per-line `digital_grant` tables kept separate from `product`.
- [packages/db/src/seller/commerce/schema-abandoned.ts](packages/db/src/seller/commerce/schema-abandoned.ts): store-scoped `checkout_session` table recording debounced buyer contact capture and abandoned-cart states.
- [packages/db/src/seller/commerce/schema-abuse.ts](packages/db/src/seller/commerce/schema-abuse.ts): Postgres-backed fixed-window `rate_limit` counter table keyed by scope, dimension, and opaque/fingerprinted value.
- [packages/db/src/seller/commerce/schema-privacy.ts](packages/db/src/seller/commerce/schema-privacy.ts): irreversible per-order `order_redaction` record written atomically alongside buyer contact erasure.
- [packages/db/src/storefront/schema-content.ts](packages/db/src/storefront/schema-content.ts): store-scoped `collection`, `collection_product`, `page` (pages and blog articles by `kind`), and `media` tables with compound `(store_id, parent_id)` foreign keys.
- [packages/db/src/storefront/schema-landing.ts](packages/db/src/storefront/schema-landing.ts): `landing_page` and immutable `landing_page_revision` tables carrying draft and published pointers.
- [packages/db/src/storefront/schema-channels.ts](packages/db/src/storefront/schema-channels.ts): `storefront_channel`, one-use `checkout_handoff`, and 24-hour `storefront_idempotency` tables for headless storefronts.
- [packages/db/src/storefront/schema-feeds.ts](packages/db/src/storefront/schema-feeds.ts): `feed_token` table storing SHA-256 hashes of per-store catalog feed secrets.
- [packages/db/src/storefront/schema-signals.ts](packages/db/src/storefront/schema-signals.ts): `signal_destination`, `signal_event`, and delayed-purchase `order_signal_context` tables for ad conversion tracking.
- [packages/db/src/promotions/schema-promotions.ts](packages/db/src/promotions/schema-promotions.ts): `discount`, buyer usage counters, `flash_sale`, `flash_sale_item`, `promo_hub`, and immutable redemption tables.
- [packages/db/src/payments/schema-payments.ts](packages/db/src/payments/schema-payments.ts): `store_payment_account`, `payment_attempt`, callbacks, observations, bank-transfer accounts/confirmations/proofs, and anomaly tables.
- [packages/db/src/shipping/schema-shipping.ts](packages/db/src/shipping/schema-shipping.ts): `shipping_margin_rule`, `store_pickup_area`, `store_courier_rule`, `store_shipping_setting`, `shipping_area`, and `provider_live_setting` tables.
- [packages/db/src/shipping/schema-accounts.ts](packages/db/src/shipping/schema-accounts.ts): `store_shipping_account` (seller-owned and legacy Partner bindings), `store_mengantar_consent` and `store_mengantar_request` (T-241), `shipping_control`, `cashback_rule`, partner budget, and dispatch lease tables.
- [packages/db/src/shipping/schema-fulfillment.ts](packages/db/src/shipping/schema-fulfillment.ts): `shipment` and `shipment_status_event` (booking state, waybill, provider figures, parcel timeline), `shipping_webhook_event` (a verified delivery is stored, never applied: it only asks for a tracking read), `shipping_foreign_parcel` (parcels Bukalaris did not create, listed and never imported) and `store_shipping_sync` (the store's link with its Mengantar account).
- [packages/db/src/billing/schema-billing.ts](packages/db/src/billing/schema-billing.ts): tables of the store subscription. One live invoice per period across terms is an exclusion constraint in migration 0054, not in this file. `subscription_plan` (prices of the four terms), `store_subscription`, `subscription_invoice`, payment attempt, callback, event, notice and control tables, `store_vip`, `subscription_transfer_claim`, `subscription_transfer_correction`, `subscription_faktur`, the append-only `billing_transfer_account` and `subscription_price_schedule`.
- [packages/db/src/ledger/schema-ledger.ts](packages/db/src/ledger/schema-ledger.ts): `order_financials`, append-only `ledger_entry`, `payout`, `refund`, reconciliation batch, and `payout_control` tables (legacy platform-held flow).
- [packages/db/src/affiliate/schema-affiliate.ts](packages/db/src/affiliate/schema-affiliate.ts): `affiliate`, links, codes, offers, store memberships, attributions, commissions, off-platform payment records, and `affiliate_catalog` tables across three isolation classes.
- [packages/db/src/buyer/schema-buyer.ts](packages/db/src/buyer/schema-buyer.ts): platform-owned global `buyer`, `buyer_identifier`, `buyer_order_link`, `buyer_identity_event`, and `buyer_address` tables.
- [packages/db/src/tax/schema-tax.ts](packages/db/src/tax/schema-tax.ts): tables of the tax module. In use: `tax_policy_version` (the PPN rate of subscription invoices), `tax_identity` (sealed, of stores), `tax_entity_profile` (the company) and `tax_event` (who saved a store's tax data, append-only). Dormant, for withholding: `tax_setting`, `tax_computation` and the document tables.
- [packages/db/src/ops/schema-ops.ts](packages/db/src/ops/schema-ops.ts): `system_log`, capability catalogue, `operator_grant`, `approval_request`, and four-eyes matrix definitions.
- [packages/db/src/ops/schema-console.ts](packages/db/src/ops/schema-console.ts): Owner console `personal_data_access_event`, `issue_report`, `issue_report_event`, and durable metadata-only `issue_notification` tables.
- [packages/db/src/ops/schema-notice.ts](packages/db/src/ops/schema-notice.ts): `platform_notice`; the words of a published notice cannot change.
- [packages/db/src/ops/schema-governance.ts](packages/db/src/ops/schema-governance.ts): platform-class `support_case`, append-only `support_case_note`, verification, risk acknowledgment and governance decision history tables, plus the tenant table `store_note` (append-only, no grant to the seller's role).
- [packages/db/src/ops/jobs/schema-jobs.ts](packages/db/src/ops/jobs/schema-jobs.ts): durable outbox `job`, `platform_job_kind`, `scheduler_heartbeat`, `scheduler_cursor`, and `retention_policy` tables.
- [packages/db/src/ops/jobs/schema-notify.ts](packages/db/src/ops/jobs/schema-notify.ts): `order_notification` deduplication table guaranteeing at most one email per order, event, refund, and address.
- [packages/db/drizzle](packages/db/drizzle): append-only SQL migrations (`0000` onward) combining Drizzle DDL with hand-written RLS, grant, trigger, and definer-function sections.
- [packages/db/drizzle-pending](packages/db/drizzle-pending): holds unapplied contract SQL awaiting explicit owner approval before execution.
- [packages/db/drizzle-pending/t59-contract.sql](packages/db/drizzle-pending/t59-contract.sql): unapplied T-59 contract-step SQL whose GRANT block is regenerated from `isolation-registry.ts`; never auto-run.
- [packages/db/docker](packages/db/docker): local Postgres Compose init scripts creating the five isolation roles and local databases on fresh volumes.
- [packages/db/docker/05-roles.sql](packages/db/docker/05-roles.sql): idempotent cluster-level creation of `bukalaris_owner`, `bukalaris_app`, `bukalaris_platform`, `bukalaris_restricted`, and `bukalaris_resolver` (local dev passwords only).
- [packages/db/docker/10-dbs.sql](packages/db/docker/10-dbs.sql): fresh-volume database creation granting ownership of local databases to `bukalaris_owner`.
- [packages/db/docker/staging-owner.sql](packages/db/docker/staging-owner.sql): makes the migration role the owner of the staging database.
- [packages/db/data](packages/db/data): static reference datasets committed to the repository, currently the Google Product Taxonomy text list.
- [packages/db/src/local-roles.ts](packages/db/src/local-roles.ts): local-dev and test-only helper deriving role URLs and preparing/wiping disposable local databases; never used in production.
- [packages/db/src/seed.ts](packages/db/src/seed.ts): idempotent local dev/E2E seed creating two demo stores, operator, owners, and staff with documented dev password.
- [packages/db/src/demo](packages/db/src/demo): optional local presentation seed of six fictional stores (`pnpm db:seed:demo`) separate from the E2E fixture.
- [packages/db/src/demo/seed-demo.ts](packages/db/src/demo/seed-demo.ts): a new store-owned table that no login role may delete from needs an owner-side delete here and its name in `OWNER_CLEARED_TABLES` (or in the `reset_demo_*` function and table list of its area); every other table with a `store_id` is cleared by itself. Fills four fictional stores with generated images, collections, pages, ad pixels, and orders over 112 days with 120 days of visit totals (`history.ts`).
- [packages/db/src/demo/history.ts](packages/db/src/demo/history.ts): plans the past orders and visits of a demo store; pure, seeded random.
- [packages/db/src/demo/affiliate.ts](packages/db/src/demo/affiliate.ts): the four affiliates of the demo: programmes, memberships, commissions in every state and payments through the real services.
- [packages/db/src/demo/platform.ts](packages/db/src/demo/platform.ts): the Bukalaris side of the demo: subscriptions, invoices, approvals, support cases, notes and notices; it moves dates as the tables' owner, for `demo-*` stores only.
- [packages/db/src/demo/reviews.ts](packages/db/src/demo/reviews.ts): the words, stars and seller answers of most demo reviews, per trade; each text is used once per store.
- [packages/db/src/demo/images](packages/db/src/demo/images): generated WebP pictures of the six fictional demo stores; no real brand or person.
- [packages/db/src/demo/data.ts](packages/db/src/demo/data.ts): fictional Indonesian merchant catalog, customer, and order seed definitions using synthetic test phone and email ranges.
- [packages/db/src/demo/demo-login.ts](packages/db/src/demo/demo-login.ts): easy logins of a staging: `demo@`, `demo1@` and so on, and `owner@bukalaris.com`.
- [packages/db/src/demo/png.ts](packages/db/src/demo/png.ts): dependency-free placeholder PNG generator whose output passes through `validateImage` like real seller uploads.

## API and routes

Route-by-route inventory, service links, capabilities, and status live in the companion map [docs/04-SYSTEM-ARCHITECTURE.md](docs/04-SYSTEM-ARCHITECTURE.md#arch-5--canonical-system-and-page-map) (`pnpm map:check`).

### Platform and core API

- [apps/web/src/app/(platform)/page.tsx](apps/web/src/app/%28platform%29/page.tsx): public home page of bukalaris.com (T-230): shop name simulator, one COD order in steps, three themes, way of the money, prices from `components/site/plan.ts`. Its parts are `components/site/home-playground.tsx` (interactive), `home-sections.tsx` and `home-data.ts` (example data and texts).
- [apps/web/src/app/(platform)/layout.tsx](apps/web/src/app/%28platform%29/layout.tsx): wraps every public platform page in `SiteShell`; `force-dynamic`, because sign-in links and canonicals read the configured origins per request. A new page also needs its exact path in `APEX_PUBLIC_PATHS` (`packages/db/src/platform/host.ts`).
- [apps/web/src/app/(platform)/robots.txt](apps/web/src/app/%28platform%29/robots.txt): what crawlers leave alone on bukalaris.com, and where its sitemap is.
- [apps/web/src/app/(platform)/sitemap.xml](apps/web/src/app/%28platform%29/sitemap.xml): the public pages of bukalaris.com, taken from `APEX_PUBLIC_PATHS`.
- [apps/web/src/app/(platform)/fitur](apps/web/src/app/%28platform%29/fitur): public feature list and the shipping and COD page (`pengiriman-cod`); the text says every listed feature already exists, so list only what is built.
- [apps/web/src/app/(platform)/harga](apps/web/src/app/%28platform%29/harga): public pricing page: one plan, four terms with and without PPN, and a FAQ. Figures come from `components/site/plan.ts`, not the database; the meta description and some FAQ questions repeat numbers as plain text.
- [apps/web/src/app/(platform)/cara-mulai](apps/web/src/app/%28platform%29/cara-mulai): how to start: four steps and a checklist. Stores open by invitation through WhatsApp or email; there is no sign-up form.
- [apps/web/src/app/(platform)/tentang](apps/web/src/app/%28platform%29/tentang): about page: the operator, its principles and official contacts, read from `components/site/site-config.ts`.
- [apps/web/src/app/(platform)/kontak](apps/web/src/app/%28platform%29/kontak): contact page: WhatsApp and email links from `site-config.ts` plus the seller sign-in link; it has no form and stores nothing.
- [apps/web/src/app/(platform)/syarat-ketentuan](apps/web/src/app/%28platform%29/syarat-ketentuan): public terms of use. The price table reads `components/site/plan.ts`; trial and grace days are plain text. Not the versioned seller terms an owner accepts (`packages/db/src/platform/terms.ts`).
- [apps/web/src/app/(platform)/kebijakan-privasi](apps/web/src/app/%28platform%29/kebijakan-privasi): public privacy policy in plain text: a change to a cookie, a cleanup period or a data recipient in the code must be repeated here.
- [apps/web/src/app/(platform)/syarat-afiliasi](apps/web/src/app/%28platform%29/syarat-afiliasi): public affiliate programme terms; attribution window, hold days and arrears days are plain text, while the defaults live in `packages/db/src/affiliate`. The versioned terms that are accepted live in `affiliate/terms.ts`.
- [apps/web/src/app/(platform)/api](apps/web/src/app/%28platform%29/api): internal platform-only route handlers, currently `/api/internal/www-redirect` emitting apex redirects for `proxy.ts`.
- [apps/web/src/app/api/auth](apps/web/src/app/api/auth): Better Auth HTTP catch-all (`/api/auth/[...all]`) selecting auth instance by Host and enforcing exact-origin, `Sec-Fetch-Site`, and portal CSRF checks.
- [apps/web/src/app/api/health](apps/web/src/app/api/health): process liveness probe (`/api/health`) answering without touching Postgres so DB outages do not restart-loop containers.
- [apps/web/src/app/api/ready](apps/web/src/app/api/ready): readiness probe (`/api/ready`) returning 503 until both web DB pools pass role identity proof and a bounded query succeeds.
- [apps/web/src/app/api/signals](apps/web/src/app/api/signals): server-leg funnel event intake (`/api/signals`) deduplicating browser pixel events by `event_id` with rate limits.
- [apps/web/src/app/api/visits](apps/web/src/app/api/visits): `POST /api/visits`: one step of a buyer's visit; quiet 204 for everything that is not counted.
- [apps/web/src/app/api/storefront](apps/web/src/app/api/storefront): versioned headless Storefront API (`/api/storefront/v1`) authenticating private channel tokens with 24-hour idempotency and rate limits.

### Public storefront

- [apps/web/src/app/(storefront)/s/<store>/(shop)/_themes](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/_themes): how each theme draws the home and product page (D-116): shared home parts and their data in `parts.tsx`, one file and stylesheet per theme, `index.tsx` picks. The settings a page only wears are attributes from `themeAttrs` and rules in globals.css.
- [apps/web/src/app/(storefront)/s/<store>/(shop)](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29): host-rewritten or `/s/<store>` storefront route group enforcing active-store scope and the `responsive` or 480 px `mobile` shell.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/layout.tsx](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/layout.tsx): storefront layout applying seller theme presentation (`responsive` or `mobile`) and loading public navigation and pixels.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/page.tsx](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/page.tsx): storefront home product grid (`SF-01`) cursor-paginated newest first with cover images and sort controls.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/actions.ts](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/actions.ts): storefront cart mutations (`setCartLine`) enforcing per-store cart cookies, CSRF, and cart rate limits.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/_lib.ts](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/_lib.ts): server-only storefront loader helpers resolving store scope, published navigation, collections, pages, and cart state.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/_components](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/_components): storefront-only presentation components (home view, product grid, markdown renderer, search/sort forms, shell, responsive images).
- [apps/web/src/app/(storefront)/s/<store>/(shop)/_components/breadcrumb-json-ld.tsx](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/_components/breadcrumb-json-ld.tsx): breadcrumb data of product and category pages for search engines (D-121).
- [apps/web/src/app/(storefront)/s/<store>/(shop)/not-found.tsx](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/not-found.tsx): storefront 404 view for missing products, collections, pages, or inactive stores.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/keranjang](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/keranjang): server-backed shopping cart page (`SF-06`) showing line quantities, totals, and checkout handoff for the resolved store.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/produk](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/produk): product detail page (`SF-04`) resolving active products, 308 slug aliases, variants, and add-to-cart actions.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/kategori](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/kategori): published collection listing page (`SF-02`) displaying ordered products for one store collection slug.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/<slug>](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/%5Bslug%5D): a published page of the store at its root (`SF-05`, D-122), safe markdown and no raw HTML.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/blog](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/blog): the store blog: list with categories (`SF-14`) and one article with its data for search engines (`SF-15`).
- [apps/web/src/app/(storefront)/s/<store>/(shop)/_components/post-list.tsx](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/_components/post-list.tsx): the articles of a blog as a list, and the line with date and category.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/promo](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/promo): public promo hub showing active store vouchers, flash-sale countdowns, and featured collections when enabled.
- [apps/web/src/app/(storefront)/s/<store>/(shop)/cari](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/%28shop%29/cari): bounded store-scoped product search page (`SF-03`) with sort options and cursor pagination.
- [apps/web/src/app/(storefront)/s/<store>/sitemap.xml](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/sitemap.xml): the published addresses of one store, on its own origin.
- [apps/web/src/app/(storefront)/s/<store>/robots.txt](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/robots.txt): what crawlers leave alone on a store host.
- [apps/web/src/app/(storefront)/s/<store>/lp](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/lp): published independent landing pages (`/s/<store>/lp/<slug>`) routing order sections into the store cart and hosted checkout.
- [apps/web/src/app/(storefront)/s/<store>/media](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/media): public store product image endpoint serving resized sRGB variants with sandboxing CSP headers.
- [apps/web/src/app/(storefront)/s/<store>/logo](apps/web/src/app/%28storefront%29/s/%5Bstore%5D/logo): versioned public store logo image endpoint serving immutable cached logo variants with sandboxing CSP headers.

### Hosted checkout

- [apps/web/src/app/(checkout)/checkout/layout.tsx](apps/web/src/app/%28checkout%29/checkout/layout.tsx): platform-owned checkout layout isolating checkout from storefront themes, headers, and custom scripts.
- [apps/web/src/app/(checkout)/checkout/page.tsx](apps/web/src/app/%28checkout%29/checkout/page.tsx): hosted checkout page (`SF-07`) loading cart summary, shipping options, payment methods, and COD fee disclosures server-side.
- [apps/web/src/app/(checkout)/checkout/actions.ts](apps/web/src/app/%28checkout%29/checkout/actions.ts): checkout Server Actions for voucher previews, abandoned-session capture, shipping quotes, `placeOrder`, and payment status checks.
- [apps/web/src/app/(checkout)/checkout/capture-progress.tsx](apps/web/src/app/%28checkout%29/checkout/capture-progress.tsx): debounced client listener sending non-empty buyer contact fields to `captureProgress` for abandoned-cart recovery.
- [apps/web/src/app/(checkout)/checkout/payment-actions.tsx](apps/web/src/app/%28checkout%29/checkout/payment-actions.tsx): QRIS/VA payment instruction display, manual status re-check, and retry controls shared by confirmation and `/o/[token]`.
- [apps/web/src/app/(checkout)/checkout/order-totals.tsx](apps/web/src/app/%28checkout%29/checkout/order-totals.tsx): the one server-calculated total shared by the checkout summary and the end of the form (`Summary`, `OrderEnd`); the browser never adds an order up.
- [apps/web/src/app/(checkout)/checkout/forms.ts](apps/web/src/app/%28checkout%29/checkout/forms.ts): ids of the two forms of the page (area search, order), so every step works without JavaScript.
- [apps/web/src/app/(checkout)/checkout/field.tsx](apps/web/src/app/%28checkout%29/checkout/field.tsx): checkout field with a real label that moves up once the field is used.
- [apps/web/src/app/(checkout)/checkout/checkout-frame.tsx](apps/web/src/app/%28checkout%29/checkout/checkout-frame.tsx): the checkout page's own frame (D-89): form column beside a recessed summary, a bar on top on phones; the footer links the terms and privacy policy on the platform host, which the checkout host does not serve.
- [apps/web/src/app/(checkout)/checkout/retry-quote.tsx](apps/web/src/app/%28checkout%29/checkout/retry-quote.tsx): "Coba lagi" beside a failed shipping quote; asks again in place.
- [apps/web/src/app/(checkout)/checkout/area-picker.tsx](apps/web/src/app/%28checkout%29/checkout/area-picker.tsx): kecamatan search, kelurahan list and postal code; each choice loads the page again in place, so what is typed in the other fields stays.
- [apps/web/src/app/(checkout)/checkout/confirmation](apps/web/src/app/%28checkout%29/checkout/confirmation): order confirmation page (`SF-08`) displaying payment/bank-transfer instructions, headless return link, and deduplicated Purchase signal.
- [apps/web/src/app/(checkout)/checkout/h](apps/web/src/app/%28checkout%29/checkout/h): one-use headless handoff exchange (`/checkout/h/[code]`) binding the API cart cookie before redirecting to `/checkout`.
- [apps/web/src/app/(checkout)/checkout/r](apps/web/src/app/%28checkout%29/checkout/r): signed abandoned-checkout resume handler (`/checkout/r/[token]`) restoring the cart cookie on the serving store host.

### Seller Admin

- [apps/web/src/app/(seller)/seller/layout.tsx](apps/web/src/app/%28seller%29/seller/layout.tsx): Seller Admin shell deriving store context from verified membership, gating nav items by capability, and showing the late-order bar, platform notices and the billing banner (grace period, then read-only). It reads `sellerWaiting` once for the menu and the bar.
- [apps/web/src/app/(seller)/seller/nav.tsx](apps/web/src/app/%28seller%29/seller/nav.tsx): the seller's side menu (D-88), grouped by the work a seller comes to do, and the pages, actions and settings of the search palette; a row with a `cap` is hidden from a member without it, but the page and its service must still check.
- [apps/web/src/app/(seller)/seller/late-orders-bar.tsx](apps/web/src/app/%28seller%29/seller/late-orders-bar.tsx): the late-order bar over every Seller Admin page (T-201): calm at 48 hours, red at 72, cannot be put away; it refreshes from the menu's live answer and asks nothing itself.
- [apps/web/src/app/(seller)/seller/_lib](apps/web/src/app/%28seller%29/seller/_lib): seller-only helpers; `period.tsx` is the shared period picker, `courier-balance.tsx` the last read balance of the store's own Mengantar account (owner only).
- [apps/web/src/app/(seller)/seller/analytics](apps/web/src/app/%28seller%29/seller/analytics): store analytics (SC-40): revenue, orders, top products and areas per period.
- [apps/web/src/app/(seller)/seller/help](apps/web/src/app/%28seller%29/seller/help): seller help: first steps and answers, linking to pages that exist.
- [apps/web/src/app/(seller)/seller/navigation](apps/web/src/app/%28seller%29/seller/navigation): header and footer menu editor (SC-09).
- [apps/web/src/app/(seller)/seller/plugins](apps/web/src/app/%28seller%29/seller/plugins): Plugin page (SC-47): what a store can switch on today, and planned items marked as not available.
- [apps/web/src/app/(seller)/seller/search](apps/web/src/app/%28seller%29/seller/search): `/seller/search` route handler behind the console's search field: orders, products and customers of the store.
- [apps/web/src/app/(seller)/seller/pulse](apps/web/src/app/%28seller%29/seller/pulse): `/seller/pulse`: how many orders came in since the newest one on the seller home.
- [apps/web/src/app/(seller)/seller/waiting](apps/web/src/app/%28seller%29/seller/waiting): the counts beside the menu rows and the late-order numbers of the bar, asked once a minute; numbers only, with the store id because another tab may have switched store.
- [apps/web/src/app/(seller)/seller/theme](apps/web/src/app/%28seller%29/seller/theme): the three storefront themes (Etalase, Minimalis, Galeri), accent, logo and the preview before saving (D-116).
- [apps/web/src/app/(seller)/seller/page.tsx](apps/web/src/app/%28seller%29/seller/page.tsx): seller home (`SC-01`): order flow with the next order to handle, setup checklist, then for one period sales trend, money and goods, and the newest reviews.
- [apps/web/src/app/(seller)/seller/_dashboard](apps/web/src/app/%28seller%29/seller/_dashboard): parts of the seller home: order flow (`flow.tsx`, `flow-board.tsx`), goods, new orders, collected money, recent reviews, setup checklist. The chart is `components/charts/trend-chart.tsx`, the period `components/date-range.tsx`.
- [apps/web/src/app/(seller)/seller/<...rest>](apps/web/src/app/%28seller%29/seller/%5B...rest%5D): an unknown Seller Admin address, answered 404 inside the shell.
- [apps/web/src/app/(seller)/seller/not-found.tsx](apps/web/src/app/%28seller%29/seller/not-found.tsx): the not-found page of Seller Admin.
- [apps/web/src/app/(seller)/seller/accent-choice.tsx](apps/web/src/app/%28seller%29/seller/accent-choice.tsx): the accent colours of a store or landing page as radio buttons.
- [apps/web/src/app/(seller)/seller/undo.ts](apps/web/src/app/%28seller%29/seller/undo.ts): what "Urungkan" can take back; each calls the seller's own service, so its rules apply again.
- [apps/web/src/app/(seller)/seller/actions.ts](apps/web/src/app/%28seller%29/seller/actions.ts): shared Seller Admin Server Actions for store switching, product/variant mutations, and team member/invitation actions with CSRF checks.
- [apps/web/src/app/(seller)/seller/_run.ts](apps/web/src/app/%28seller%29/seller/_run.ts): server-only helper normalizing Seller Admin FormData and redirecting expected failures through sealed error notices.
- [apps/web/src/app/(seller)/seller/error.tsx](apps/web/src/app/%28seller%29/seller/error.tsx): in-shell Seller Admin error boundary preserving navigation and showing correlation ID for support.
- [apps/web/src/app/(seller)/seller/products](apps/web/src/app/%28seller%29/seller/products): seller product catalog list, editor, media uploads, Google category picker, history, and digital access-link actions.
- [apps/web/src/app/(seller)/seller/inventory](apps/web/src/app/%28seller%29/seller/inventory): variant stock table, manual adjustment and stock count writing `stock_adjustment` entries, and the CSV (`export`). A count is refused when the stock moved since the seller looked; `filter.ts` reads the filter for page and CSV alike.
- [apps/web/src/app/(seller)/seller/orders](apps/web/src/app/%28seller%29/seller/orders): order list, board (dragging in `board-drag.tsx`) and detail (`[id]`) with every order action, from COD confirmation to own-waybill endings, returned-goods checks and store notes; also chat orders (`new`), the shipping queue (`ship`), cancelled and returned orders (`returns`), packing slips (`print`), the CSV (`export`) and a printable note (`[id]/receipt`, cetak nota). `narrowing.ts` is the one reader of the list filter.
- [apps/web/src/app/(seller)/seller/collections](apps/web/src/app/%28seller%29/seller/collections): store collection list, create, and edit screens managing ordered product assignments.
- [apps/web/src/app/(seller)/seller/pages](apps/web/src/app/%28seller%29/seller/pages): list, new and edit screens of pages with draft, publish, unpublish and discard; `kind.ts` holds what differs for an article, so the blog uses the same screens.
- [apps/web/src/app/(seller)/seller/blog](apps/web/src/app/%28seller%29/seller/blog): the articles of the store (`SC-54`, `SC-55`), thin routes over the screens in `seller/pages`.
- [apps/web/src/app/(seller)/seller/landing-pages](apps/web/src/app/%28seller%29/seller/landing-pages): typed-block landing page list with results per page (`sellerLandingResults`), draft revision editor, preview, and publish workflow (`SC-14`/`SC-15`).
- [apps/web/src/app/(seller)/seller/media](apps/web/src/app/%28seller%29/seller/media): the store's own images (`SC-49`) and the image picker used by the banner and landing editors.
- [apps/web/src/app/(seller)/seller/promotions](apps/web/src/app/%28seller%29/seller/promotions): seller vouchers, flash sales, and promo-hub configuration showing live effective buyer availability.
- [apps/web/src/app/(seller)/seller/marketing](apps/web/src/app/%28seller%29/seller/marketing): Meta/TikTok/Google ad pixel destination setup, when each event is sent, and one-time catalog feed token generation/revocation.
- [apps/web/src/app/(seller)/seller/customers](apps/web/src/app/%28seller%29/seller/customers): customer list with segments, one customer (`[id]`), product reviews (`reviews`), abandoned checkout carts with WhatsApp resume links (`carts`), and the owner-only CSV (`export`), a POST with a fresh 6-digit code so no link can start it.
- [apps/web/src/app/(seller)/seller/affiliates](apps/web/src/app/%28seller%29/seller/affiliates): seller-run affiliate programme: terms acceptance, policy and rates, applicant approvals, blocking an affiliate from this store, statements, and off-platform payment recording.
- [apps/web/src/app/(seller)/seller/shipping](apps/web/src/app/%28seller%29/seller/shipping): seller pickup area, courier/COD rules, readiness blockers, and store-owned Mengantar account configuration (`account/`).
- [apps/web/src/app/(seller)/seller/payments](apps/web/src/app/%28seller%29/seller/payments): store-owned Mengantar/AutoLaris API key setup (`SC-32`), bank transfer accounts, seller terms acceptance, and transaction confirmations; `mengantar-account.tsx` holds the request for a Mengantar account (T-241).
- [apps/web/src/app/(seller)/seller/finance](apps/web/src/app/%28seller%29/seller/finance): money that reached the store's own accounts per period and what is still open, income per order with its CSV (`income`), COD the courier still holds (`cod`), and, for legacy platform-held stores, the ledger statement, payout destination and step-up payout request.
- [apps/web/src/app/(seller)/seller/billing](apps/web/src/app/%28seller%29/seller/billing): subscription status, choice of the term to pay for, invoice detail and CSV export (`SC-28`..`SC-31`), with the platform's transfer account; online payment (`billing.pay`) shows only when the gateway is enabled. Usable while Seller Admin is read-only.
- [apps/web/src/app/(seller)/seller/channels](apps/web/src/app/%28seller%29/seller/channels): owner-only headless storefront channel registration returning private API tokens once in action results (`SC-21`).
- [apps/web/src/app/(seller)/seller/members](apps/web/src/app/%28seller%29/seller/members): store team membership list, role changes, removals, and pending invitations with their mail state, resend and cancel.
- [apps/web/src/app/(seller)/seller/privacy](apps/web/src/app/%28seller%29/seller/privacy): owner-only buyer personal data lookup, JSON export route, and irreversible order/abandoned-session redaction screen.
- [apps/web/src/app/(seller)/seller/settings](apps/web/src/app/%28seller%29/seller/settings): store profile, public contact and social accounts, and seller terms status; `domains` (`SC-18`, owner only) adds, checks, makes primary and removes the store's own domains. Also the theme preview page and the versioned logo route; theme, accent and logo are edited in `(seller)/seller/theme`.
- [apps/web/src/app/(seller)/seller/memberships](apps/web/src/app/%28seller%29/seller/memberships): reserved non-public member-area seller path placeholder (deferred; returns 404 via host dispatch).

### Owner console

- [apps/web/src/app/(operator)/admin/layout.tsx](apps/web/src/app/%28operator%29/admin/layout.tsx): Owner console shell: session, capabilities, search and issue report. The menu itself is made in `nav.tsx` from the route registry; it only hides rows, every page and action runs the console gate.
- [apps/web/src/app/(operator)/admin/search](apps/web/src/app/%28operator%29/admin/search): stores by name, slug or ID for the console search dialog (`HTTP-48`); no people.
- [apps/web/src/app/(operator)/admin/nav.tsx](apps/web/src/app/%28operator%29/admin/nav.tsx): Owner console menu derived from the route registry and the operator's capabilities, with the group icons.
- [apps/web/src/app/(operator)/admin/page.tsx](apps/web/src/app/%28operator%29/admin/page.tsx): Owner console home: warnings, the work that waits as tiles, stores by subscription state, orders of all stores, subscription money, new stores; each part only with its capability.
- [apps/web/src/app/(operator)/admin/<...rest>](apps/web/src/app/%28operator%29/admin/%5B...rest%5D): an unknown Owner console address, answered 404 inside the shell.
- [apps/web/src/app/(operator)/admin/not-found.tsx](apps/web/src/app/%28operator%29/admin/not-found.tsx): the not-found page of the Owner console.
- [apps/web/src/app/(operator)/admin/waiting](apps/web/src/app/%28operator%29/admin/waiting): the counts of the Owner menu badges, polled by the shell.
- [apps/web/src/app/(operator)/admin/access-denied.tsx](apps/web/src/app/%28operator%29/admin/access-denied.tsx): standardized Owner console access-denied screen naming the missing platform capability for signed-in staff.
- [apps/web/src/app/(operator)/admin/error.tsx](apps/web/src/app/%28operator%29/admin/error.tsx): in-shell Owner console error boundary keeping navigation usable and showing support correlation ID.
- [apps/web/src/app/(operator)/admin/issue-actions.ts](apps/web/src/app/%28operator%29/admin/issue-actions.ts): Owner console Server Action receiving "Lapor masalah" issue submissions with CSRF and `consoleActionOp` checks.
- [apps/web/src/app/(operator)/admin/stores](apps/web/src/app/%28operator%29/admin/stores): tenant store directory, creation (`new`), status transitions, owner re-invite, name and address correction (the address only before the first order), VIP, longer trial and free month, team notes, subscription history, optional verification, and legacy ledger inspection.
- [apps/web/src/app/(operator)/admin/domains](apps/web/src/app/%28operator%29/admin/domains): custom domains of all stores (domain toko, `SA-19`, `tenants.manage`) with the last provider status and check time. Read-only: the store's owner adds and removes a domain.
- [apps/web/src/app/(operator)/admin/accounts](apps/web/src/app/%28operator%29/admin/accounts): masked account search (`SA-23`), seller diagnostics (`[kind]/[id]`), PII reveal, session revocation, support recovery, and MFA resets.
- [apps/web/src/app/(operator)/admin/affiliates](apps/web/src/app/%28operator%29/admin/affiliates): masked platform affiliate list (`SA-11`), platform suspension, MFA/recovery support, and overdue commission arrears freeze queue (`arrears/`).
- [apps/web/src/app/(operator)/admin/approvals](apps/web/src/app/%28operator%29/admin/approvals): a new four-eyes action needs its page in `approvalPage` and labels for its payload fields, both in `shared.tsx`. Four-eyes approvals inbox (persetujuan, `SA-28`): another capability holder approves or rejects with fresh MFA, the requester runs or cancels it.
- [apps/web/src/app/(operator)/admin/audit](apps/web/src/app/%28operator%29/admin/audit): allowlist-redacted platform audit trail and personal data access event viewer (`audit.read`).
- [apps/web/src/app/(operator)/admin/billing](apps/web/src/app/%28operator%29/admin/billing): Owner console subscription billing (langganan, `SA-09`): stores, invoices and their transfer payment, comp grants, prices of the four terms, the account sellers transfer to, trial and grace days, PPN switch and billing controls. VIP is granted on the store page.
- [apps/web/src/app/(operator)/admin/cases](apps/web/src/app/%28operator%29/admin/cases): support case tracker (`SA-20`) required as the container for every governed account action and PII reveal.
- [apps/web/src/app/(operator)/admin/issues](apps/web/src/app/%28operator%29/admin/issues): internal reported issues queue, triage transitions, assignment, and redacted export route.
- [apps/web/src/app/(operator)/admin/logs](apps/web/src/app/%28operator%29/admin/logs): internal Log System list and event detail (`OBS-5`, `logs.read`) with frozen time-window pagination.
- [apps/web/src/app/(operator)/admin/money](apps/web/src/app/%28operator%29/admin/money): legacy platform money position (`SA-26`), late obligations, four-eyes ledger adjustments, and COD reconciliation batches (`cod-reconciliation/`).
- [apps/web/src/app/(operator)/admin/ops](apps/web/src/app/%28operator%29/admin/ops): scheduler and cleanup state, job lag, dead-letter requeue, unknown-job resolution, function error health, webhook refusals and outgoing mail of the last 24 hours. Opens with `ops.read` or `ops.jobs.manage`; the mail table needs `ops.read` and shows kinds and counts, never an address. `retention-section.tsx` (T-208) shows and sets how long each kind of data is kept, with the count first.
- [apps/web/src/app/(operator)/admin/notices](apps/web/src/app/%28operator%29/admin/notices): SA-57 Pengumuman: publish with a live preview, end a notice.
- [apps/web/src/app/(operator)/admin/opened-from.ts](apps/web/src/app/%28operator%29/admin/opened-from.ts): Back, previous and next of a console record keep the filter of the list it was opened from.
- [apps/web/src/app/(operator)/admin/payouts](apps/web/src/app/%28operator%29/admin/payouts): legacy manual payout/refund transfer queue (`SA-08`), detail actions, and post-restore payout freeze toggle.
- [apps/web/src/app/(operator)/admin/risk](apps/web/src/app/%28operator%29/admin/risk): derived risk queue (`SA-18`) displaying store and affiliate fraud flags with expiring audited acknowledgments.
- [apps/web/src/app/(operator)/admin/settings](apps/web/src/app/%28operator%29/admin/settings): platform configuration view, reserved host labels, versioned seller terms management, and live provider switches (`providers/`).
- [apps/web/src/app/(operator)/admin/shipping](apps/web/src/app/%28operator%29/admin/shipping): platform shipping margin preview, courier policy, Mengantar sandbox/production live switch, and legacy Partner recovery actions.
- [apps/web/src/app/(operator)/admin/staff](apps/web/src/app/%28operator%29/admin/staff): Owner console staff directory, capability grant/revoke, deactivation, access reviews (`access-reviews/`), and break-glass management (`break-glass/`).

### Affiliate Portal

- [apps/web/src/app/(affiliate-portal)/affiliate/actions.ts](apps/web/src/app/%28affiliate-portal%29/affiliate/actions.ts): Affiliate Portal Server Actions for store applications, links, payment confirmations, and step-up-gated bank details.
- [apps/web/src/app/(affiliate-portal)/affiliate/_identity-layout.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/_identity-layout.tsx): branded auth layout framing affiliate sign-in and signup screens with commission steps.
- [apps/web/src/app/(affiliate-portal)/affiliate/apply](apps/web/src/app/%28affiliate-portal%29/affiliate/apply): affiliate registration and email verification flow (`verify/[token]`) creating active platform affiliate accounts.
- [apps/web/src/app/(affiliate-portal)/affiliate/login](apps/web/src/app/%28affiliate-portal%29/affiliate/login): affiliate-surface sign-in screen restricting post-login redirects strictly to internal `/affiliate` paths.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29): authenticated affiliate portal route group scoped strictly to the signed-in affiliate account.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/layout.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/layout.tsx): authenticated affiliate portal shell enforcing affiliate session context and navigation links.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/page.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/page.tsx): affiliate dashboard displaying store memberships, shared commission statements, and payment confirmation actions.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/<...rest>](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/%5B...rest%5D): an unknown portal address, answered 404 inside the shell.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/not-found.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/not-found.tsx): the not-found page of the Affiliate Portal.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/_commission.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/_commission.tsx): the amount and state of one commission, the same on every portal page.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/_payment-answer.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/_payment-answer.tsx): confirm or dispute a recorded payment, on the home and in the commission panel.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/_panel.ts](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/_panel.ts): class of a form that fills a side panel.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/error.tsx](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/error.tsx): a failed portal page inside the shell, with the request code and retry.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/links](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/links): affiliate links to a store or a product, with clicks, orders and commission per link; no typed codes (D-113).
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/profile](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/profile): affiliate bank-account details and profile settings protected by MFA step-up.
- [apps/web/src/app/(affiliate-portal)/affiliate/(portal)/commissions](apps/web/src/app/%28affiliate-portal%29/affiliate/%28portal%29/commissions): the commission ledger with filters and its CSV download.
- [apps/web/src/app/(affiliate-portal)/affiliate/join](apps/web/src/app/%28affiliate-portal%29/affiliate/join): the page behind a store's recruiting link.
- [apps/web/src/app/(affiliate-portal)/affiliate/recovery](apps/web/src/app/%28affiliate-portal%29/affiliate/recovery): password recovery on the affiliate host.

### Identity, public services, and reserved buyer surface

- [apps/web/src/app/(identity)/layout.tsx](apps/web/src/app/%28identity%29/layout.tsx): split Bukalaris authentication shell shared by login, invitations, recovery, and account security pages.
- [apps/web/src/app/(identity)/login](apps/web/src/app/%28identity%29/login): surface-aware email/password and TOTP login screen enforcing internal-only post-login redirects.
- [apps/web/src/app/(identity)/invite](apps/web/src/app/%28identity%29/invite): store invitation acceptance flow (`/invite/[token]`) supporting existing users and new account onboarding.
- [apps/web/src/app/(identity)/account](apps/web/src/app/%28identity%29/account): account self-service and recovery container holding password reset, MFA security, and support-recovery routes.
- [apps/web/src/app/(identity)/account/recovery](apps/web/src/app/%28identity%29/account/recovery): self-service password reset request and token reset forms (`reset/`) posting via `/api/auth/*`.
- [apps/web/src/app/(identity)/account/security](apps/web/src/app/%28identity%29/account/security): password change, signed-in devices, and TOTP: enrolment, backup codes, and switching it off with password plus active second factor.
- [apps/web/src/app/(identity)/account/support-recovery](apps/web/src/app/%28identity%29/account/support-recovery): operator-issued support recovery link landing (`[token]`, `invalid/`) for locked-out accounts.
- [apps/web/src/app/(public-services)/api](apps/web/src/app/%28public-services%29/api): unauthenticated external provider callback and webhook routes restricted by DOM-5 to POST on platform apex.
- [apps/web/src/app/(public-services)/api/payments](apps/web/src/app/%28public-services%29/api/payments): AutoLaris payment callback route (`autolaris/callback/route.ts`) verifying signed `?cb=` tokens before rate limits and queuing inquiry.
- [apps/web/src/app/(public-services)/api/shipping](apps/web/src/app/%28public-services%29/api/shipping): Mengantar parcel webhook route (`mengantar/webhook/route.ts`) verifying per-store HMAC signatures and enqueuing tracking reads.
- [apps/web/src/app/(public-services)/feeds](apps/web/src/app/%28public-services%29/feeds): token-protected catalog feed endpoints (`/feeds/[token]/google.xml` and `meta.csv`) using hash-verified store feed tokens.
- [apps/web/src/app/(public-services)/o](apps/web/src/app/%28public-services%29/o): buyer order status link: signed, expiring page (`/o/[token]`) showing order progress, payment/proof actions, digital grants, and refund destination without PII.
- [apps/web/src/app/(public-services)/r](apps/web/src/app/%28public-services%29/r): affiliate click redirector: records the click, sets `__Host-bl_click`, and redirects only to the link's stored store or product at the store's primary domain; on a store host, a link of another store is 404.
- [apps/web/src/app/(public-services)/dev](apps/web/src/app/%28public-services%29/dev): local-only `/dev/outbox` viewer inspecting queued transactional emails when `DEV_OUTBOX=1` outside production.
- [apps/web/src/app/(buyer)/buyer/members](apps/web/src/app/%28buyer%29/buyer/members): reserved non-public buyer member-area route placeholder (deferred; returns 404 via host dispatch).

## Jobs and integrations

- [packages/db/src/ops/jobs](packages/db/src/ops/jobs): durable PostgreSQL outbox engine, periodic scheduler, mail delivery, order notifications, retention framework, and operator job management.
- [packages/db/src/ops/jobs/jobs.ts](packages/db/src/ops/jobs/jobs.ts): transactional `enqueue(tx)` outbox, priority-ordered `FOR UPDATE SKIP LOCKED` claiming, lease heartbeats, dispatch fencing (`unknown`), and handler registry.
- [packages/db/src/ops/jobs/scheduler.ts](packages/db/src/ops/jobs/scheduler.ts): periodic enqueuer: one job per kind and period (`UNIQUE(kind, key)`) under the lock of `scheduler_heartbeat`. One tick is one transaction: a kind without a `platform_job_kind` row (by migration) fails it for every schedule. Also the last good and failed run of the cleanup command (`recordCleanupRun`, `cleanupHealth`).
- [packages/db/src/ops/jobs/manage.ts](packages/db/src/ops/jobs/manage.ts): `ops.jobs.manage`-gated dead-letter requeue, unknown-job reconciliation, and projection rebuild services writing audit rows atomically.
- [packages/db/src/ops/jobs/observability.ts](packages/db/src/ops/jobs/observability.ts): platform-role query helpers returning per-kind job lag, dead-letter rows, and replay audit history for Owner console health views.
- [packages/db/src/ops/jobs/mail.ts](packages/db/src/ops/jobs/mail.ts): `mail.deliver` worker handler, body-free delivery/bounce outcome recorder, and expired mail-body purge job preserving redaction placeholders.
- [packages/db/src/ops/jobs/mail-html.ts](packages/db/src/ops/jobs/mail-html.ts): the look of every mail (D-123): plain text to blocks, one frame, one button, only our own addresses as links; `renderMail` in `notify.ts` uses the same frame.
- [packages/db/src/ops/jobs/notify.ts](packages/db/src/ops/jobs/notify.ts): order and refund email enqueuing, Indonesian email rendering, plain mails to store owners (`notifyOwners`), and HMAC-signed `/o/<token>` buyer order links; links in buyer mails use the store's primary address (`platform/custom-host.ts`).
- [packages/db/src/ops/jobs/late-orders.ts](packages/db/src/ops/jobs/late-orders.ts): hourly `order.late_sweep` that mails store owners about late orders (pesanan telat) at 48 and 72 hours: at most one mail per store, level and day, no buyer data, demo and inactive stores skipped. The `job` rows are the only record of what was mailed, so a `job` retention period under 72 hours could repeat a mail.
- [packages/db/src/ops/jobs/sold-out.ts](packages/db/src/ops/jobs/sold-out.ts): `landing.sold_out_check` (queued by checkout when it took the last piece of a variant) and `landing.sold_out`, the mail to store owners when a product on a published landing page sold out: once per product and WIB day.
- [packages/db/src/ops/jobs/notice-mail.ts](packages/db/src/ops/jobs/notice-mail.ts): `notice.mail` (T-207): mails a platform notice (email pengumuman) once to each owner of an active store, in batches from the moment it starts; stops when the notice ends.
- [packages/db/src/ops/jobs/retention.ts](packages/db/src/ops/jobs/retention.ts): how long each kind of data is kept. Two are deleted from the first day, 90 days set by migration: `payment_proof` files and `transfer_claim_sender` names, both by `cleanup.ts`. The other classes delete nothing until an operator sets a period on `/admin/ops`, never under `retentionMinimum`; `audit_log` and `access_event` cannot get one.
- [packages/db/src/payments/jobs.ts](packages/db/src/payments/jobs.ts): worker-only registration of AutoLaris instruction creation, verify-by-pull, advice polling, callback redaction, and payment-credential reseal schedules.
- [packages/db/src/shipping/jobs.ts](packages/db/src/shipping/jobs.ts): worker-only registration of shipping credential reseal, Mengantar parcel/account sync, and the job of one account request (T-241).
- [packages/db/src/billing/jobs.ts](packages/db/src/billing/jobs.ts): worker-only registration of subscription payment instruction/verify handlers and the hourly `billing.cycle` periodic schedule.
- [packages/db/src/affiliate/jobs.ts](packages/db/src/affiliate/jobs.ts): worker-only registration of `affiliate.catalog.project`, offer stock sync, and payable commission release jobs.
- [packages/db/src/buyer/jobs.ts](packages/db/src/buyer/jobs.ts): `buyer.resolve` outbox kind enqueued at checkout and consumed on the platform pool to link global buyer identities.
- [packages/db/src/storefront/jobs.ts](packages/db/src/storefront/jobs.ts): worker-only hourly job re-sealing Meta and TikTok integration tokens onto the active key of the integration keyring.
- [packages/db/src/platform/domain-jobs.ts](packages/db/src/platform/domain-jobs.ts): worker-only registration of `domain.sync` and the minute `domain.sweep`; the sweep is not scheduled while seller domains are off.

## Configuration and build

- [package.json](package.json): root workspace scripts orchestrating lint, typecheck, DB migrations/seeds, backups, map/migration guards, tests, and `pnpm verify`.
- [pnpm-workspace.yaml](pnpm-workspace.yaml): pnpm monorepo workspace discovery (`apps/*`, `packages/*`) and patched `vite` security override.
- [.github/workflows/ci.yml](.github/workflows/ci.yml): CI workflow (GitHub Actions) on pull requests and pushes to `main`: the gates of `pnpm verify` in parallel parts plus the image smoke test. Read-only token, no secrets, no deploy; actions are pinned to full commit SHAs.
- [docker-compose.yml](docker-compose.yml): local-dev PostgreSQL 17 service on `127.0.0.1:5442` with fixed project name `bukalaris` and role/DB init mounts.
- [docker-compose.production.yml](docker-compose.production.yml): production Compose stack for Coolify, not public yet: `migrate` runs before `web`, `worker` and `cleanup` (every 10 minutes). Seller domains stay off until `CUSTOM_DOMAIN_PROVIDER` is set; the provider's zone and token are never given to `web`.
- [docker-compose.staging.yml](docker-compose.staging.yml): staging on a server: the production images on demo data, open to everybody except the Owner console, everything simulated; started with `scripts/staging.sh`.
- [apps/web/Dockerfile](apps/web/Dockerfile): multi-stage Docker build producing both `bukalaris-web` (Next.js standalone) and `bukalaris-migrate` (DB/worker/cleanup) images.
- [apps/web/public](apps/web/public): files served as they are; holds only `favicon.ico`, the BL icon of pages without a store logo.
- [apps/web/package.json](apps/web/package.json): web package scripts (`dev`, `build`, `lint`, `typecheck`, `e2e`) and Next.js/React/Better Auth dependencies.
- [apps/web/next.config.ts](apps/web/next.config.ts): Next.js standalone build, tracing for `packages/db`, `no-store` on `/admin`, static security headers, and the 11 MB body limit of Server Actions (10 MB receipts); a product image is limited to 5 MB in `storefront/content.ts`.
- [apps/web/tsconfig.json](apps/web/tsconfig.json): TypeScript compiler settings and `@/*` path alias for `apps/web`.
- [apps/web/eslint.config.mjs](apps/web/eslint.config.mjs): ESLint flat config wrapping `eslint-config-next` with build-output ignore overrides.
- [apps/web/postcss.config.mjs](apps/web/postcss.config.mjs): PostCSS build plugin configuration enabling Tailwind CSS v4 processing for `apps/web`.
- [apps/web/components.json](apps/web/components.json): shadcn/ui CLI registry and alias configuration for `apps/web/src/components/ui`.
- [apps/web/AGENTS.md](apps/web/AGENTS.md): Next.js version-specific agent reminder pointing contributors at installed Next.js docs before using App Router APIs.
- [packages/db/package.json](packages/db/package.json): `@bukalaris/db` package exports, Drizzle CLI scripts, worker/cleanup/seed/bootstrap entrypoints, and Vitest test script.
- [packages/db/drizzle.config.ts](packages/db/drizzle.config.ts): Drizzle Kit configuration targeting `src/schema.ts` and `drizzle/` output via `MIGRATION_DATABASE_URL`.
- [packages/db/tsconfig.json](packages/db/tsconfig.json): TypeScript compiler settings and strict checks for the `@bukalaris/db` workspace package.
- [scripts](scripts): operational, release-gate, backup/restore, migration, map-drift, contrast, and ledger-verification scripts.
- [scripts/_lib.sh](scripts/_lib.sh): shared Bash helpers sourced by `scripts/*.sh` routing `psql`/`pg_dump`/`pg_restore` through the local compose container by default.
- [scripts/_registry.sh](scripts/_registry.sh): shared Bash assertion helper checking live database tables, RLS policies, grants, and definer functions against `isolation-registry.ts`.
- [scripts/db-roles.sh](scripts/db-roles.sh): local-only helper upgrading an existing compose database to the five ADR-0005 roles.
- [scripts/production-env.sh](scripts/production-env.sh): generates fresh production secrets into a new `0600` file outside Git without printing any secret values.
- [scripts/staging-gateway.mjs](scripts/staging-gateway.mjs): the public door of the staging stack: open to everybody, except the Owner console and the mailbox, which need the 30-day cookie of the secret link; passes requests on as localhost, so the simulations stay on; puts the public address in pages and counts the length of React's long text rows again.
- [scripts/staging-gateway.test.mjs](scripts/staging-gateway.test.mjs): the door of staging: what is open, what needs the link, expired and forged cookies, that the app never sees the gateway's cookie, and that the rows of a page stay readable after the address is replaced.
- [scripts/staging-data.sh](scripts/staging-data.sh): `export` writes the staging database and uploaded files into one bundle; `load` restores a bundle into a new database of the compose Postgres.
- [scripts/staging.sh](scripts/staging.sh): `up`, `reset`, `down` and `link` (the secret sign-in link) of the staging stack; makes its secrets once, outside the checkout.
- [scripts/db-backup.sh](scripts/db-backup.sh): atomic `pg_dump -Fc` backup into `var/backups/`, readability proof via `pg_restore --list`, and age-based retention pruning.
- [scripts/db-backup-health.sh](scripts/db-backup-health.sh): self-contained Bash monitor checking latest backup age, offsite marker, and retention pruning status.
- [scripts/backup-offsite.sh](scripts/backup-offsite.sh): encrypts the newest dump (hourly) and file folders (daily) with `age` and stores them in Cloudflare R2, create-only, writing the marker `db-backup-health.sh` reads.
- [scripts/db-restore-rehearsal.sh](scripts/db-restore-rehearsal.sh): DR restore drill restoring a dump into a scratch DB, replaying erasures, comparing row counts, and verifying isolation registry.
- [scripts/bukalaris-probe.sh](scripts/bukalaris-probe.sh): read-only off-box HTTP readiness, retired-host redirect, and TLS certificate expiry probe using `bash`, `curl`, and `openssl`.
- [scripts/check-migrations.mjs](scripts/check-migrations.mjs): read-only Drizzle migration journal guard asserting strictly increasing timestamps and 1:1 journal-to-SQL integrity.
- [scripts/check-system-map.mjs](scripts/check-system-map.mjs): read-only ARCH-5 drift guard verifying every route file has a row in `docs/04-SYSTEM-ARCHITECTURE.md` with no ghost entries.
- [scripts/token-contrast.mjs](scripts/token-contrast.mjs): WCAG 2.x color-contrast verifier checking Seller Admin, Owner console, and `.brand-ui` token pairs in `globals.css`.
- [scripts/verify-docker.sh](scripts/verify-docker.sh): container release gate building web and migrate images, migrating a throwaway DB, and smoke-testing health, RLS, and non-root execution.
- [scripts/verify-ledger.ts](scripts/verify-ledger.ts): CLI runner for `pnpm verify:ledger` executing read-only ledger invariant verification as `bukalaris_platform`.

## Tests

- [packages/db/vitest.config.ts](packages/db/vitest.config.ts): sequential Vitest configuration against a shared `bukalaris_test` database truncated per test with dev/test placeholder env values.
- [packages/db/test](packages/db/test): Vitest unit and Postgres integration suites covering RLS contracts, checkout, orders, payments, shipping, billing, affiliate, governance, and jobs.
- [apps/web/playwright.config.ts](apps/web/playwright.config.ts): Playwright E2E configuration running against a built production server and disposable `bukalaris_e2e` database with `E2E_PORT` isolation. The file name picks the project: `host-mode*` and `first-store` run on split hosts, `GATEWAY_SPECS` against a server with the paused AutoLaris gateway switched on, the rest at 320 px and on desktop.
- [apps/web/e2e](apps/web/e2e): Playwright browser E2E suites verifying host routing, CSRF, security headers, storefront, checkout, Seller Admin, Owner console, and Affiliate Portal.
- [scripts/bukalaris-probe.test.mjs](scripts/bukalaris-probe.test.mjs): Node test suite exercising `bukalaris-probe.sh` readiness, redirect, and failure paths against local mock servers.
- [scripts/check-migrations.test.mjs](scripts/check-migrations.test.mjs): Node test suite validating `check-migrations.mjs` against valid and corrupted disposable migration journals.
- [scripts/check-system-map.test.mjs](scripts/check-system-map.test.mjs): Node test suite verifying `check-system-map.mjs` route coverage and ghost-file detection on disposable fixtures.
- [scripts/check-partner-exposure.mjs](scripts/check-partner-exposure.mjs): fails when private detail of a provider's partner programme appears in a public file; the words are kept as hashes (T-240, part of `pnpm map:check`).
- [scripts/backup-offsite.test.mjs](scripts/backup-offsite.test.mjs): runs `backup-offsite.sh` against a local S3 stand-in that checks the signature, then opens the stored copy; needs `age`.
- [scripts/db-backup-health.test.mjs](scripts/db-backup-health.test.mjs): Node test suite verifying `db-backup-health.sh` age thresholds, offsite checks, and retention pruning logic.
