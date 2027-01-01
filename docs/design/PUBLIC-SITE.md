# Bukalaris Public Site — Research & Design Direction

Written 2026-12-25 (updated 2027-01-02 for LAND-2 reference rework) for the public marketing site on `bukalaris.com` (`apps/web/src/app/(platform)`). Covers direction, composition contract, pages, audience needs, visual tokens, cast & imagery, motion, and explicit non-goals.

## Direction — Bukalaris public marketing site (`(platform)`)

- **Picked-by:** owner 2027-01-02, reference `geraiexpress.com` (read-only teardown in `~/.cache/ux/reports/U9.md`)
- **Surface/job:** Indonesian seller marketing site (`bukalaris.com`) — prove immediately that Bukalaris gives sellers their own shop (`namatoko.bukalaris.id`) with 0% sales cut, direct transfer/COD funds, transparent pricing with PPN 11%, and a calm invitation flow.
- **References:** `geraiexpress.com` (read-only structural/visual reference) — **what transfers:** full-bleed dark brand hero behind a fixed glass-morph header, single combined `[Nama tokomu | CTA]` hero bar, grounded counter illustration, alternating pure-white and soft-tint unboxed bands, real product captures promoted high on `/fitur`, above-the-fold prices on `/harga`, short `<details>` FAQ on `/`, single scalloped awning into a unified dark closing band + footer. **What does NOT transfer:** GeraiExpress branding, copy, illustrations, SVG booths, courier partnerships/discounts, or multi-link footer contact blocks.
- **Type / color / shape:** Geist Variable (`clamp(1.875rem, 4.2vw, 3.5rem)` H1, `-0.02em` max display tracking, `16px` body floor, `12px` absolute floor, `tabular-nums` for prices); marketing canvas `#ffffff` alternating with full-bleed `#f2f6fc` soft tint, `#0a2a5e` deep brand blue for hero and unified closing/footer, `#0068d6` Bukalaris primary blue, one restrained `#ffd84d` / `#0f172a` highlight marker for `potongan 0%`; `8–16px` radii; `.admin-ui` tokens (`#ecf1fa` canvas) and storefronts remain untouched.
- **Dial:** ENERGY 2 / RHYTHM 2 / MOTION 1

### Composition contract

- **C1:** Full-bleed deep brand-blue hero (`#0a2a5e`) seamlessly behind a fixed `64/68 px` header; header morphs to frosted white (`backdrop-blur <= 8px`) with blue wordmark after `scrollY > 32` (and starts frosted white on secondary/legal pages). Top scalloped awning removed from `SiteShell`.
- **C2:** On both `390×844` and `1366×900`, hero H1 (`clamp(1.875rem, 4.2vw, 3.5rem)`), 1-line offer, single combined `[Nama tokomu | Minta undangan]` bar (non-WA), category dock, and live storefront preview fit inside the first viewport.
- **C3:** Zero floating mid-torso character cutouts; hero uses one grounded shopfront scene (`home-hero-rani.webp`) with Rani standing behind a full-width light-oak counter. Zero `home-open-spark` decorative flares.
- **C4:** Marketing pages alternate pure `#ffffff` canvas with soft `#f2f6fc` full-bleed bands — zero admin `#ecf1fa` card-soup (`<= 4` bordered/shadowed boxes per secondary page, excluding real UI screenshots).
- **C5:** Maximum 1 WhatsApp CTA per page, placed strictly in the closing band `#undangan` (plain text only in footer and contact details); zero WhatsApp CTAs in header, menu, hero, or floating widgets. The shop name typed in the `/` hero reaches the `#undangan` WhatsApp invitation message.
- **C6:** `/` order: Full-bleed Hero (`#beranda`) → Soft-tint 5-step COD dual stage (`#simulasi-cod`) → Pure-white Direct-money flow + 3-category real product fit strip (`#aliran-uang`) → Soft-tint 3-theme preview (`#tiga-tema`) → Pure-white unboxed 4-term pricing + 4-item `<details>` FAQ (`#harga`) → Unified `#0a2a5e` closing band with single scalloped awning (`#undangan`) + matching dark footer.
- **C7:** `/fitur` promotes real `seller.webp` & `store.webp` screenshots to Section 2 (`<= 4200 px` total height at `390 px`). `/harga` displays all 4 Rupiah terms above the fold at `1366×900`.
- **C8:** Accessibility floor: body `>= 16 px` on phone & desktop, nothing `< 12 px`, display tracking `>= -0.02em`, `0 px` overflow at `320/390/1366` and `200%` text resize, finite interaction-triggered motion disabled under `prefers-reduced-motion`, zero inline `style=` attributes, complete without JavaScript.

## 1. What a small Indonesian seller must know before asking to join

1. **Where the money goes:** buyer bank transfers and COD proceeds go straight to the seller; Bukalaris never holds seller money and takes zero cut from sales.
2. **How shipping and COD work:** runs on the seller's own Mengantar account, with courier/province rules and a COD confirmation queue before booking to curb failed deliveries.
3. **What payment methods exist today:** bank transfer to the seller's own account (with buyer proof upload on the order status link) and COD on enabled couriers. No payment gateway (QRIS/VA) is promised yet.
4. **What the store looks like:** live on `<nama-toko>.bukalaris.id`, with three built-in themes, physical and digital products, promos, and ad landing pages.
5. **Exact price with tax:** one all-feature plan, 14-day trial, 3-day grace, four billing lengths (1/3/6/12 months), PPN 11% shown clearly alongside every base price and total, paid by bank transfer for now.
6. **How to start and who runs it:** invitation-only at first via email or WhatsApp; built and run by TEMAN (`teman.asia`, CV Teknologi Memakmurkan Negeri, Kota Malang, Jawa Timur).

## 2. Page list & one job per page

| ID | Route | One job |
|---|---|---|
| WEB-01 | `/` | Full-bleed hero with live shop simulator, 5-step COD dual stage, direct money flow + category fit strip, 3 live themes, unboxed single-plan pricing + FAQ, and unified closing CTA carrying the typed shop name. |
| WEB-02 | `/fitur` | Slim white header with jump links, Section 2 interactive real UI captures (`seller.webp` & `store.webp`), unboxed feature columns, COD spotlight (`cast-pack-order.webp`), and unified closing CTA. |
| WEB-03 | `/fitur/pengiriman-cod` | Deep dive into seller-owned Mengantar shipping with `cast-cod-handover.webp`, unboxed animated COD rail, 2×2 flow, unboxed seller controls checklist, and unified closing CTA. |
| WEB-04 | `/harga` | Compact header placing all 4 billing terms (with PPN 11%) above the fold at `1366×900`, unboxed included-features & payment guide, unboxed FAQ, and unified closing CTA. |
| WEB-05 | `/cara-mulai` | Slim header (`cast-open-shop.webp`, no hero WA link), unboxed 4-step progression rail & steps, preparation checklist, post-trial summary, and unified closing CTA. |
| WEB-06 | `/tentang` | Slim header (`cast-about-team.webp`), unboxed operator identity (TEMAN / CV Teknologi Memakmurkan Negeri, Malang, plain-text contacts), unboxed 3 principles, and unified closing CTA. |
| WEB-07 | `/kontak` | Slim header with quick message checklist, unboxed plain-text contact channels (WhatsApp & email), Seller Admin login + operator info, and unified closing CTA holding the single WhatsApp button. |

Legal pages (`/syarat-ketentuan`, `/kebijakan-privasi`, `/syarat-afiliasi`) keep their legal text unchanged and pick up the fixed header (cleared via `.brand-ui main:not(:has(#beranda))`) and unified dark footer.

## 3. Cast, imagery & motion

- **Unified cast (`docs/design/characters/`):** Rani (shop owner, royal-blue shirt over white tee), Dito (courier, light-grey jacket with royal-blue shoulders), and Sinta (buyer, terracotta knit cardigan over cream tee). Hero uses `apps/web/src/components/site/home-hero-rani.webp` (`960×720`, 31.8 KB, grounded counter scene, zero text/logos/batik/sparkles). Sub-pages keep `cast-*.webp` where they reinforce the story; product proof uses real demo captures (`seller.webp`, `store.webp`).
- **Interactive SVG icons & narrative motion:** Hand-crafted two-tone inline SVGs (`apps/web/src/components/site/icons.tsx`) animate one-shot (`220–280 ms`) on hover, keyboard focus, and tap. Flow arrows and rails stay idle on initial paint and animate only on interaction (`:hover`, `:focus-within`, `:active`, or step change), disabling cleanly under `prefers-reduced-motion: reduce`.
- **CSP & no-JS compliance:** Zero inline `style=` attributes, zero `data:`/`blob:` images, zero third-party scripts/fonts/CDNs; all content renders cleanly without JavaScript.

## 4. Decided against

- Multi-tier comparison matrices, mega-menus, floating chat widgets, top awning banners on marketing pages, card-in-card admin boxes on public pages, WhatsApp buttons inside hero sections, or decorative sparkles.
- Invented UI mockups, fake testimonials, customer counts, ratings, courier-partner claims, or unshipped features (QRIS/VA, custom domains).
