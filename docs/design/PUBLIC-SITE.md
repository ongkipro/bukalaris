# Bukalaris Public Site — Research & Design Direction

Written 2026-12-25 for the public marketing site on `bukalaris.com` (`apps/web/src/app/(platform)`). Covers pages, audience needs, visual direction, imagery, and explicit non-goals.

## 1. Research notes (8 public sites)

Inspected live public pages on 2026-12-25 (structure, navigation, pricing clarity, Indonesian seller framing; no text or visuals copied):

- **Calm SaaS benchmarks:** [linear.app](https://linear.app/), [vercel.com](https://vercel.com/), [basecamp.com](https://basecamp.com/), [shopify.com/id](https://www.shopify.com/id).
  - *What transfers:* compact top nav (5–6 links + sign-in), restrained monochrome/tinted canvas with one brand accent, generous vertical rhythm, real product captures instead of invented mockups, and plain flat-rate pricing (Basecamp) that answers objections directly instead of hiding conditions in footnotes.
- **Indonesian shop platforms:** [berdu.id](https://berdu.id/), [scalev.id](https://scalev.id/), [orderonline.id](https://orderonline.id/), [plugo.co](https://plugo.co/).
  - *What transfers:* Indonesian UMKM and social/ad sellers look immediately for COD handling, shipping automation, bank transfer support, landing pages, trial terms, and whether the platform takes a percentage cut or holds COD funds. Most local tools split features across 3–5 tiers with order/staff caps and percentage transaction fees, which creates friction.

## 2. What a small Indonesian seller must know before asking to join

1. **Where the money goes:** buyer bank transfers and COD proceeds go straight to the seller; Bukalaris never holds seller money and takes zero cut from sales.
2. **How shipping and COD work:** runs on the seller's own Mengantar account, with courier/province rules and a COD confirmation queue before booking to curb failed deliveries.
3. **What payment methods exist today:** bank transfer to the seller's own account (with buyer proof upload on the order status link) and COD on enabled couriers. No payment gateway (QRIS/VA) is promised yet.
4. **What the store looks like:** live on `<nama-toko>.bukalaris.id`, with three built-in themes, physical and digital products, promos, and ad landing pages.
5. **Exact price with tax:** one all-feature plan, 14-day trial, 3-day grace, four billing lengths (1/3/6/12 months), PPN 11% shown clearly alongside every base price and total, paid by bank transfer for now.
6. **How to start and who runs it:** invitation-only at first via email or WhatsApp; built and run by TEMAN (`teman.asia`, CV Teknologi Memakmurkan Negeri, Kota Malang, Jawa Timur).

## 3. Page list & one job per page

| ID | Route | One job |
|---|---|---|
| WEB-01 | `/` | Explain what Bukalaris is, show real product captures, state direct money + single plan, and guide sellers to request an invite or sign in. |
| WEB-02 | `/fitur` | Map every built capability (storefront, checkout, direct payment, shipping/COD, promos/affiliate, analytics) without hype. |
| WEB-03 | `/fitur/pengiriman-cod` | Deep dive into seller-owned Mengantar shipping, COD confirmation before booking, courier rules, tracking, and direct COD settlement. |
| WEB-04 | `/harga` | Show the single all-feature plan, all four durations with base + PPN 11% totals, included features, bank-transfer billing, and short pricing FAQ. |
| WEB-05 | `/cara-mulai` | Walk a seller through four concrete steps from requesting an invitation to taking the first order on `<nama-toko>.bukalaris.id`. |
| WEB-06 | `/tentang` | Establish trust by naming TEMAN (CV Teknologi Memakmurkan Negeri, Malang) and the plain operating principles behind Bukalaris. |
| WEB-07 | `/kontak` | Give direct channels (email & WhatsApp) to request an invitation or ask questions, plus the sign-in link for existing sellers. |

Footer also links to the three legal pages owned elsewhere: `/syarat-ketentuan`, `/kebijakan-privasi`, `/syarat-afiliasi`.

## 4. Sections per page (in reading order)

- **`/` (Beranda), rebuilt with T-230:** (1) Hero: the visitor types a shop name and picks what is sold; sign, shelves, phone and example address follow, and the sign "Buka toko" lights the shop; (2) one COD order in five steps on the buyer's phone and the seller's screen; (3) the way of the money for bank transfer and COD; (4) the three themes on the same shop; (5) four billing lengths from `plan.ts`, each with PPN; (6) closing with the invitation. Cast: Rani (owner), Dito (courier), Sinta (buyer). One mark "Data contoh" per scene. Everything is there without JavaScript, only the controls are hidden; nothing typed is stored or sent, except as text in the WhatsApp message the visitor opens.
- **`/fitur`:** (1) Page intro `<h1>` + quick jump links; (2) Five focused capability groups (Toko & Katalog, Checkout & Transfer Bank, Pengiriman & COD with link to `/fitur/pengiriman-cod`, Promosi & Afiliasi, Operasional & Analitik) using custom inline SVG icons; (3) Real demo storefront/admin visual reminder; (4) Closing CTA to `/harga` and `/cara-mulai`.
- **`/fitur/pengiriman-cod`:** (1) Hero with COD parcel illustration; (2) Four-step COD & shipping flow (cek ongkir di checkout → konfirmasi COD sebelum booking → booking & cetak label Mengantar → lacak status & uang COD langsung ke penjual); (3) Seller controls list (aturan kurir & provinsi, catatan paket retur, akun Mengantar milik sendiri); (4) Closing CTA.
- **`/harga`:** (1) Page intro `<h1>` ("Satu paket, semua fitur", 14 hari masa coba, 3 hari tenggang, tanpa potongan); (2) Four billing-length options (1, 3, 6, 12 bulan) from `plan.ts`, each showing base price, `"belum termasuk PPN 11%"`, monthly equivalent where relevant, and total with PPN 11%; (3) Included features list + how bank-transfer payment works today; (4) Short FAQ (`<details>`); (5) Closing CTA.
- **`/cara-mulai`:** (1) Page intro `<h1>` with opening-shop illustration; (2) Four numbered steps (minta undangan → atur toko & rekening selama 14 hari masa coba → hubungkan akun Mengantar → bagikan link toko & terima pesanan); (3) What to prepare checklist; (4) Direct contact CTA (WhatsApp & email).
- **`/tentang`:** (1) Page intro `<h1>` naming Bukalaris and TEMAN; (2) Company facts panel (TEMAN / `teman.asia`, CV Teknologi Memakmurkan Negeri, Kota Malang, Jawa Timur); (3) Three product principles (tidak menahan uang penjual, harga datar tanpa potongan, jujur soal fitur yang ada); (4) Contact link.
- **`/kontak`:** (1) Page intro `<h1>`; (2) Two primary channels (WhatsApp `0821-3609-3430`, Email `agent@teman.asia`) with clear guidance on what to include when requesting an invitation; (3) Existing seller sign-in card pointing to `APP_ORIGIN/login`.

## 5. Visual direction

- **Palette (existing `.brand-ui` tokens, D-55/D-57):** page ground `--canvas` `#ecf1fa`, white panels `--card` `#ffffff` (one level deep, never card-in-card), primary ink `--foreground` `#323338`, quiet ink `--muted-foreground` `#62647a`, single accent `--primary` `#0068d6` (hover `#0060b9`, soft tint `#e5f1ff`), brand top bar `--shell` `#005bbf` with the signature scalloped `.awning` below it. All text pairs meet WCAG AA (verified via `scripts/token-contrast.mjs`).
- **Typography:** Geist Variable (self-hosted), sentence case, tight display tracking (`-0.02em`), tabular numerals (`tabular-nums`) for all prices and billing numbers, `60–72ch` prose measure, minimum `14px` body (`16px` preferred on marketing copy), `12px` absolute floor.
- **Shape & spacing:** `11px` panel radius (`rounded-xl`), `8px` controls (`rounded-lg`), generous vertical padding, hierarchy built from whitespace, scale, and white panels on the tinted canvas rather than heavy borders.
- **Imagery & icons:** One friendly, modestly dressed invented Indonesian shopkeeper character in a consistent soft-3D/clean editorial illustration style across 4 scenes (opening shop with modern fashion goods, packing an order, COD parcel arriving, reviewing daily sales) — modern casual fashion items, never batik, zero text/logos inside generated art, exported as WebP ≤ 120 KB with explicit `width`/`height`. Matching feature icons as hand-written inline SVGs (`stroke="currentColor"`, `1.75px`). Product proof uses only the real demo captures (`seller.webp`, `store.webp`).
- **Motion:** Restrained hover/focus transitions (`100–200ms`), smooth disclosure/menu transitions, zero auto-playing carousels or scroll-jacking, all motion disabled under `prefers-reduced-motion: reduce`.
- **CSP compliance:** Zero inline `style=` attributes, zero `data:`/`blob:` images, zero third-party scripts or fonts; standard `<img>` elements for local WebP imports.

## 6. Decided against

- Multi-tier comparison matrices (Bukalaris has one all-feature plan).
- Mega-menus, sticky floating chat widgets, announcement banners, or stacked sticky bars.
- Invented UI mockups, fake testimonials, customer counts, ratings, badges, or competitor names.
- Promising payment gateways (QRIS/VA), custom domains, or MCP/drag-and-drop builders before they ship.
- Dark mode toggle or decorative gradients/blobs/glassmorphism that break `.brand-ui` calm.
