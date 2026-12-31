# UX program: every surface on staging

Owner request, 2026-12-31. Task: T-226. This page says who does what, in which order, and what is done. The screen rules stay in `ADMIN-UI.md` (consoles), `PUBLIC-SITE.md` (public site) and `docs/DECISIONS.md`; this page does not repeat them.

Everything here ends on staging. Production is a separate step with its own approval.

## Lanes

| Lane | Who | Owns | Does not touch |
|---|---|---|---|
| U: UI and UX | AGY in panel 2, one stage at a time | `apps/web/src/app/**` pages and their local components, `apps/web/src/components/**`, `globals.css` | `packages/db`, `apps/web/e2e`, server actions, auth, checkout totals, copy with legal or money meaning |
| S: system | Claude agent | Broken or missing flows: services, actions, route handlers, their tests | Page layout, `packages/db/src/demo` |
| D: demo | Claude agent | `packages/db/src/demo/**`, `docs/DEMO.md`, `packages/db/test/demo.test.ts` | Everything else |
| R: review and integration | Claude, main session | Reads every diff, runs checks, looks at the screens, updates this page and staging | |

Each lane works in its own worktree on the same snapshot. Nothing enters the main worktree before lane R has read it and its checks pass.

## Stages of lane U

| Stage | Surface | Routes | Status |
|---|---|---|---|
| U1 | Storefront in its three themes, promo page, landing page, checkout look | `/s/<slug>/**`, `/checkout/**` | Accepted 2026-12-31 |
| U2 | Theme settings and the online-shop editors | `/seller/theme/**`, `/seller/settings/preview`, `/seller/pages/**`, `/seller/landing-pages/**`, `/seller/navigation`, `/seller/media` | In progress |
| U3 | Seller Admin: daily work | `/seller`, orders, products, inventory, customers, promotions | Waiting |
| U4 | Seller Admin: money, reports, settings | finance, analytics, payments, shipping, affiliates, marketing, members, billing, settings, help | Waiting |
| U5 | Owner console | `/admin/**` | Waiting |
| U6 | Buyer pages and Affiliate Portal | `/o/<token>`, sign-in and recovery pages, `/affiliate/**` | Waiting |

## What every stage delivers

1. **Look first.** Open every route of the stage on staging at 390, 768 and 1366 px with demo data, also empty, error and long-text states.
2. **Benchmark.** Compare with our own 99ribu (`~/Projects/99ribu-cf`, read only) where it has the same screen, and with two or three products that do the same job. Write what was seen, where, and what transfers. A reference that was not opened is not named.
3. **List.** At most 15 findings per stage, ordered by harm to the user, each with route, width and what is wrong. No finding, no change.
4. **Fix.** The smallest change that solves the finding, in existing components.
5. **Prove.** Typecheck, lint and before and after screenshots of each changed route.

## Rules the owner has already set

- Interactive means function: open, sort, compare, filter, undo, see the result at once. No decoration for its own sake, no counting numbers, no invented figures.
- One accent colour, white panels one level deep, no card in a card, no icon beside a title, no sparkle icons, no gradient or glow.
- Short everyday Indonesian. A sentence that explains the page is removed, not shortened. A warning about money, privacy or a step that cannot be undone keeps its meaning.
- Checkout has little text and no affiliate code. Landing pages have no FAQ and no button under the subheadline; their pictures are full width. The product page shows variants without a price each.
- Three public themes: Etalase, Minimalis (calm like Dawn), Galeri (a wall like Pinterest). Custom A and B stay hidden from other stores (D-120).
- The awning on the home pages, the order ribbon and the mascot on empty main lists stay.
- Another product is a reference for how a job is done, never a source of its brand, text or pictures.

## Log

| Date | Lane | Result |
|---|---|---|
| 2026-12-31 | R | Program written. Before it: logo (T-223), custom theme slots (T-224), one set of measures for both consoles (T-225). |
| 2026-12-31 | U, R | U1: 13 findings fixed; two parts refused (icon disc and filler sentence in the empty cart). Open for lane S: placeholder pixel ids of the demo stores hold back `window.load`. |
