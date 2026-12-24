# Benchmark: Shopify

Seen 2026-12-23. The public description of the 2026 admin, developer documentation, the Polaris 2.0 release candidate, the archived Polaris React repository and help pages. The signed-in admin was not opened.
Links and our own words only. Choices are summed up in [README.md](README.md) and become rules in [ADMIN-UI.md](../ADMIN-UI.md).

## What its admin does well

Of the four, Shopify is the only one with our subject: orders, products, stock, payouts. It separates the state of an order from the state of its money, and it keeps the work on the left and the facts on the right.
Its writing rules fit shop owners: plain words, one word per thing, the verb first.

## Patterns

| # | Pattern | What they do | Why it works | What we take, and where |
|---|---|---|---|---|
| 1 | Order page in two parts | Items and shipment left; customer, notes and tags right | The packer and the caller both find their half | **Adopt.** `/seller/orders/[id]`: one side column; under 64rem one column with the next step first |
| 2 | Previous and next order | Known from earlier use of the product; no public page read here shows it | A queue is worked without returning | **Adopt** for its use, not for the source. Plain links that follow the tab and filters |
| 3 | Colour for open work, grey for settled facts | Known from earlier use; not confirmed by a page read here | The unfinished stands out | **Not now.** The owner chose the hue of "Selesai"; shown to the owner first |
| 4 | Separate status axes | Fulfilment and payment are two values | "Sent" never means "paid" | **Adopt.** Chip for the order step, text for the payment; COD is never "lunas" because it was delivered |
| 5 | One bar for search, filter and view | One place to narrow a list | Same habit on every list | **Adopt.** `ListToolbar` on every list |
| 6 | Saved views | Named filters as tabs | Pays off with many staff | **Skip for now.** Needs a table; fixed tabs first |
| 7 | Bulk action with an exact scope | The page or all results: the choice is stated | No surprise on 200 orders | **Adapt.** "25 di halaman ini". Naming the rows that failed is our own rule |
| 8 | Quiet row actions | The row is a link, the rest is in a menu | The list stays calm | **Adapt.** Orders keep one visible next step, other lists only the menu |
| 9 | Table becomes labelled rows on a phone | Title, state and amount keep fixed places | Readable at 320 px | **Adopt.** One phone row with named places for all lists |
| 10 | Save bar only after a change | Appears with the first edit, also guards leaving | Nothing is lost, nothing is asked needlessly | **Adapt.** Sticky "Belum disimpan · Batalkan · Simpan"; without JavaScript the normal "Simpan" stays |
| 11 | Product editor | Facts left, status and grouping right, variants in place | The order of describing a product | **Adopt.** `/seller/products/[id]` and `/new` |
| 12 | Stock is set or adjusted, with a trace | "Set to" or "adjust by"; source, destination, person and time are recorded | A wrong count can be explained | **Adapt.** `/seller/inventory`: "12 jadi 9" shown after saving, with a chosen reason (the reason is ours). The history keeps the change only, not old and new |
| 13 | Home: what waits, how it goes | Tasks before figures | A shop owner opens it to act | **Adopt.** "Perlu dikerjakan" first, then recent orders and money |
| 14 | Metric card with an explicit way to the report | A control in the card's head opens the report, not the whole card | People find it | **Adapt.** As a text link, "Lihat laporan", not an icon |
| 15 | One comparison per chart | The period before, named | One question, one answer | **Adopt.** "dibanding 1–30 Nov"; no second axis |
| 16 | Date range: presets and typed dates | The button prints the dates in force | No doubt about the period | **Adopt.** `DateRange` in all three consoles |
| 17 | Events marked on the chart | Changes to products, theme, apps and the system are marks on the line | Explains a jump | **Adapt.** Ours marks start and end of a promo, which theirs does not list |
| 18 | Product funnel | Seen but not bought | Points to a product to fix | **Adopt.** A rate appears only from 20 views |
| 19 | Payouts list with the breakdown beside it | The sum is taken apart without leaving | Trust in the amount | **Adapt.** `/seller/finance/income`; the Owner console keeps a full page because of its approval steps |
| 20 | Activity log | Who, what, when, also as a file | Answers a dispute | **Adopt.** Links "Semua audit toko ini" from Owner console details |
| 21 | [Timeline](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/timeline) with staff comments | Events and notes in one line | One history to read | **Adapt.** Order and parcel history joined; an internal note needs a table |
| 22 | Setup guide | Few steps that unfold, with progress | A start without a manual | **Adopt.** "x dari y langkah wajib beres" on the seller home; only the next step open is our own rule |
| 23 | Settings in named groups | Name left, panel right | Scanned by name | **Adapt.** `SettingRow`, one panel, no box inside |
| 24 | Plain words | One word per thing, verb first | Support questions drop | **Adopt.** The word list of the contract |
| 25 | Fewer containers | The new look removes boxes | The page breathes | **Adopt.** More than four panels under each other means merge or tabs |

## Numbers

| What | Value | Source | Ours |
|---|---|---|---|
| Body / section / title | 13 on 20 / 15 on 22 / 13 on 28 | [Polaris 2.0 script](https://cdn.shopify.com/shopifycloud/polaris-2.0.js), measured on a local page | 14 on 20 / 16 on 24 / 24 on 32 |
| Table head / row | 31 / 32 to 33 px | Same | 40 / 52 px |
| Phone row, stacked | 96 to 97 px | Same | 88 to 112 px |
| Button / field | 28 / 30 px | Same | 36 / 36 px, 44 px on phones |
| Panel | radius 20, padding 16 | Same | radius 11, padding 16, 24 from 40rem |
| Spacing step | 4 px | Same | 4 px |
| Breakpoints | 490, 768, 1040, 1440 px | [Polaris React](https://github.com/Shopify/polaris-react-archive) (archived) | 640, 768, 1024, 1280 px |
| Rows per page | 50, read from the text on selecting a page | [Bulk actions help](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/bulk-actions) | 25 (D-91) |
| Setup guide | 5 steps or fewer | [App home page](https://shopify.dev/docs/apps/design/user-experience/app-home-page); form in the [setup guide pattern](https://shopify.dev/docs/api/app-home/latest/patterns/compositions/setup-guide) | The required steps of the store, one open |
| Text contrast | 4.5:1 | [Visual design](https://shopify.dev/docs/apps/design/visual-design) | 4.5:1, measured by script |

## What we do not take, and why

- The black sidebar, the floating assistant, 3D pictures and gradient task cards: decoration, and against D-94.
- 28 px buttons and 12 px tables: too small for phone-first sellers.
- Letter sequences for the whole page: WCAG 2.1.4.
- Typed filter syntax and a dashboard that is dragged together: more to learn than it gives back.
- Shortened amounts in finance: "Rp 13,5 jt" cannot be checked against a bank statement.
- Two buttons named Save on one page: one merchant in the public thread reports that Save stored the table view and not the stock. One voice, but the risk is plain. One save bar per page.
- App promotion on the home page.

## Sources (all seen 2026-12-23)

- New look: [article](https://www.shopify.com/blog/admin-new-look), [changelog](https://changelog.shopify.com/posts/see-the-shopify-admin-s-new-look), [metric cards](https://changelog.shopify.com/posts/metric-cards-have-a-new-look-and-a-new-way-to-open-reports), [Polaris 2.0](https://shopify.dev/changelog/posts/polaris-2-0-release-candidate)
- Lists and orders: [search, filter and saved views](https://changelog.shopify.com/posts/search-filter-and-saved-views-for-orders-products-and-more), [line item hierarchy](https://changelog.shopify.com/posts/improved-visual-hierarchy-for-line-items-in-orders-and-returns), [fulfil in batches](https://changelog.shopify.com/posts/fulfill-orders-in-batches), [order status](https://help.shopify.com/en/manual/fulfillment/managing-orders/order-status)
- Products and stock: [variants on the product page](https://changelog.shopify.com/posts/variants-are-now-managed-on-the-product-page), [inventory adjustment](https://changelog.shopify.com/posts/inventory-adjustment-workflow-now-with-full-change-tracking)
- Money and analytics: [payouts redesign](https://changelog.shopify.com/posts/payouts-page-redesign-see-all-your-payouts-in-one-view), [balance wording](https://changelog.shopify.com/posts/clearer-payout-balance-and-reserve-information-in-shopify-payments), [product funnel](https://changelog.shopify.com/posts/see-how-shoppers-interact-with-each-product-in-shopify-analytics), [annotations](https://changelog.shopify.com/posts/annotations-bring-store-event-context-directly-to-your-analytics), [new analytics](https://www.shopify.com/blog/new-analytics)
- Home and history: [home](https://help.shopify.com/en/manual/shopify-admin/shopify-home), [timeline](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/timeline)
- Activity: [store activity log](https://changelog.shopify.com/posts/review-store-changes-in-the-new-store-activity-log), [export](https://changelog.shopify.com/posts/export-your-store-activity-log-as-a-csv-file)
- Design rules: [layout](https://shopify.dev/docs/apps/design/layout), [content](https://shopify.dev/docs/apps/design/content), [forms](https://shopify.dev/docs/apps/design/user-experience/forms), [alerts](https://shopify.dev/docs/apps/design/user-experience/alerts), [home page](https://shopify.dev/docs/apps/design/user-experience/app-home-page), [requirements](https://shopify.dev/docs/apps/launch/built-for-shopify/requirements)
- Merchants' opinions, self-selected: [community thread on the 2026 design](https://community.shopify.com/t/what-do-you-think-of-the-new-2026-shopify-admin-design/694862)

## Not verified

- The signed-in admin: the 2026 home, order list, analytics, payouts, product editor, bulk bar and save bar.
- The help centre began to refuse requests during the reading; the reading stopped there and was not forced.
- The sizes come from the component script on a local page, not from the admin, and were not measured again in the check of this page.
- Patterns 2 and 3: no public page confirms them.
