# Bukalaris Public Site — Research & Design Direction

Written 2026-12-25 (updated 2027-01-02 for LAND-1 polish) for the public marketing site on `bukalaris.com` (`apps/web/src/app/(platform)`). Covers pages, audience needs, visual direction, cast & imagery, motion, and explicit non-goals.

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
| WEB-01 | `/` | Explain what Bukalaris is through an interactive shop simulator, animated COD journey, direct money flow, three live themes, single plan, and direct invitation CTA. |
| WEB-02 | `/fitur` | Map every built capability (storefront, checkout, direct payment, shipping/COD, promos/affiliate, analytics) with an ecosystem overview visual and real product captures. |
| WEB-03 | `/fitur/pengiriman-cod` | Deep dive into seller-owned Mengantar shipping, animated COD journey rail, COD confirmation before booking, courier rules, tracking, and direct COD settlement. |
| WEB-04 | `/harga` | Show the single all-feature plan, all four durations with base + PPN 11% totals, included features, bank-transfer billing, and short pricing FAQ. |
| WEB-05 | `/cara-mulai` | Walk a seller through four concrete steps with an opening-shop progression rail from requesting an invitation to taking the first order on `<nama-toko>.bukalaris.id`. |
| WEB-06 | `/tentang` | Establish trust by naming TEMAN (CV Teknologi Memakmurkan Negeri, Malang), showing the commerce cast, and stating the plain operating principles behind Bukalaris. |
| WEB-07 | `/kontak` | Give direct channels (email & WhatsApp) with a quick message checklist to request an invitation, plus the sign-in link for existing sellers. |

Footer also links to the three legal pages owned elsewhere: `/syarat-ketentuan`, `/kebijakan-privasi`, `/syarat-afiliasi`, arranged in a compact two-column link grid on phones to keep mobile length tight.

## 4. Sections per page (in reading order)

- **`/` (Beranda):** (1) Hero: left column pairs the shop-name input, live `<slug>.bukalaris.id` preview, interactive category buttons (`Fashion`, `Makanan`, `Skincare` with inline SVG icons), WhatsApp invite CTA, and a 3-fact strip (`Potongan 0%`, `Coba 14 hari`, `Transfer & COD`); right shopfront stage puts Rani cleanly unobstructed beside the live smartphone preview, with an animated swinging "Buka toko" hanging sign, warm lamp glow, and shop-open sparkle (tightened on phones); (2) 5-step COD simulation with a desktop progress rail, interactive step icons, and a directional animated bridge between the buyer's phone and Seller Admin; (3) animated 2-lane direct money diagram for bank transfer and COD showing Bukalaris sits outside the money path; (4) three live themes (`Etalase`, `Minimalis`, `Galeri`) updating with the visitor's shop name; (5) four billing lengths from `plan.ts`, each with PPN 11%; (6) brand-blue closing band with Rani, Dito, and Sinta. Everything renders without JavaScript; only interactive controls hide under `scripting: none`.
- **`/fitur`:** (1) Split hero with `<h1>`, quick anchor jump links, and the `FiturEcosystemVisual` diagram; (2) Toko, katalog, dan pembayaran langsung (3 groups with interactive SVG icons); (3) COD spotlight with `cast-pack-order.webp` (Rani packing a parcel) and link to `/fitur/pengiriman-cod`; (4) Promosi, afiliasi, dan pengelolaan harian (3 groups with interactive SVG icons); (5) Real demo storefront/admin captures (`seller.webp`, `store.webp`); (6) Closing CTA.
- **`/fitur/pengiriman-cod`:** (1) Split hero with `cast-cod-handover.webp` (Dito handing a kraft parcel to Sinta at her doorway); (2) Animated `CodLifecycleTrack` rail plus four-step COD & shipping cards with interactive SVG icons; (3) Seller controls checklist; (4) Closing CTA.
- **`/harga`:** (1) Split hero with `<h1>`, 3-fact bar (`0% potongan`, `14 hari coba`, `PPN 11% jelas`), and `cast-pricing-desk.webp` (Rani calmly checking her shop on a laptop); (2) Four billing-length cards (1, 3, 6, 12 bulan) from `plan.ts`, each showing base price, `"belum termasuk PPN 11%"`, monthly equivalent where relevant, and total with PPN 11%; (3) Included features list + bank-transfer payment guide with interactive SVG icons; (4) Short FAQ (`<details>`); (5) Closing CTA.
- **`/cara-mulai`:** (1) Split hero with `<h1>`, WhatsApp & pricing links, and `cast-open-shop.webp` (Rani opening her casual-fashion shop); (2) Animated progression bar + four numbered step cards with interactive SVG icons; (3) What to prepare checklist + post-trial summary; (4) Closing CTA.
- **`/tentang`:** (1) Split hero naming Bukalaris with `cast-about-team.webp` (Rani, Dito, and Sinta together); (2) Company facts panel (TEMAN / `teman.asia`, CV Teknologi Memakmurkan Negeri, Kota Malang, Jawa Timur); (3) Three product principle cards with interactive SVG icons; (4) Closing CTA.
- **`/kontak`:** (1) Split hero with `<h1>`, quick message-checklist, and `cast-contact-wave.webp` (Rani waving with her smartphone); (2) Two primary channels (WhatsApp `0821-3609-3430`, Email `agent@teman.asia`) with interactive SVG icons; (3) Existing seller sign-in (`APP_ORIGIN/login`) and operator info panel.

## 5. Visual direction, cast & motion

- **Palette (existing `.brand-ui` tokens, D-55/D-57):** page ground `--canvas` `#ecf1fa`, white panels `--card` `#ffffff` (one level deep, never card-in-card), primary ink `--foreground` `#323338`, quiet ink `--muted-foreground` `#62647a`, single accent `--primary` `#0068d6` (hover `#0060b9`, soft tint `#e5f1ff`), brand top bar `--shell` `#005bbf` with the signature scalloped `.awning` below it. All text pairs meet WCAG AA (`node scripts/token-contrast.mjs`).
- **Typography:** Geist Variable (self-hosted), sentence case, tight display tracking (`-0.02em`), tabular numerals (`tabular-nums`) for all prices and billing numbers, `60–72ch` prose measure, minimum `14px` body (`16px` preferred on marketing copy), `12px` absolute floor.
- **Shape & spacing:** `11–16px` panel radius (`rounded-xl` / `rounded-2xl`), `8px` controls (`rounded-lg`), tightened vertical rhythm on mobile so pages stay compact without losing clarity.
- **Unified cast & character sheets (`docs/design/characters/`):** All public illustrations keep one locked cast — **Rani** (pemilik toko, royal-blue rolled-cuff shirt over white tee), **Dito** (kurir, light-grey zip jacket with royal-blue shoulder panels), and **Sinta** (pembeli, terracotta knit cardigan over cream tee) — documented with pose sheets under `docs/design/characters/` (`README.md`, `rani-sheet.webp`, `dito-sheet.webp`, `sinta-sheet.webp`). Page scenes (`cast-open-shop.webp`, `cast-pack-order.webp`, `cast-cod-handover.webp`, `cast-pricing-desk.webp`, `cast-about-team.webp`, `cast-contact-wave.webp`) contain zero text, logos, brands, or batik, exported as static WebP `<= 120 KB` with explicit `width`/`height` and Indonesian `alt` text. Product proof uses real demo captures (`seller.webp`, `store.webp`).
- **Interactive SVG icons & narrative motion:** Hand-crafted two-tone inline SVGs (`apps/web/src/components/site/icons.tsx`, `stroke="currentColor"`, `1.75px`) animate on hover, keyboard focus (`:focus-visible`), and tap (`:active`) via CSS (`site-icon-host`), always playing one-shot and ending at rest. Narrative flow animations (`site-diagrams.tsx`, hero shop-opening sign/glow/spark, COD bridge & progress rail, direct money lane pulses) use CSS/SVG only, run finitely (`<= 3.6 s` on view, replayable on interaction — never an unpaused loop over `5 s`), never hijack scroll, and disable cleanly under `prefers-reduced-motion: reduce`.
- **CSP compliance:** Zero inline `style=` attributes, zero `data:`/`blob:` images, zero third-party scripts or fonts; standard `<img>` elements for local static WebP imports.

## 6. Decided against

- Multi-tier comparison matrices (Bukalaris has one all-feature plan).
- Mega-menus, sticky floating chat widgets, announcement banners, or stacked sticky bars.
- Invented UI mockups, fake testimonials, customer counts, ratings, badges, or competitor names.
- Promising payment gateways (QRIS/VA), custom domains, or MCP/drag-and-drop builders before they ship.
- Dark mode toggle or decorative gradients/blobs/glassmorphism that break `.brand-ui` calm.
