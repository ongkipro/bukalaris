# System flow review, 2026-12-31 (T-226, lane S)

Every flow was driven in a real browser (Chrome through Playwright) against `next dev` on its own database with the demo stores, fake couriers and local mail. The width is 1366 px unless a row says 390 px.

## Flows

| Flow | Person | Result | Evidence |
|---|---|---|---|
| Public site and four demo storefronts: every link | Visitor | Pass: 69 pages, no 404, no server error | Crawl of all internal links |
| Search with and without a hit; product; cart quantity, above stock, zero, remove | Buyer | Pass, one defect (S-1) | Page |
| Checkout with COD, double click on the order button | Buyer | Pass: one order | Order 625, `awaiting_confirmation` |
| Checkout with bank transfer, double click | Buyer | Pass: one order, 24 hour limit shown | Order 626, `awaiting_payment` |
| Checkout errors: no area, bad phone, bad voucher, last piece sold meanwhile, store closed meanwhile | Buyer | Pass: message, typed data kept | Page |
| Voucher | Buyer | Pass: 10% of Rp 179.000 | Order 628, `goods_discount` 17900 |
| Area without COD | Buyer | Pass: only transfer is offered | Page |
| Order page, proof upload (wrong file, good file, double click), bad link | Buyer | Pass: one proof; a bad link answers 404 | Order 627, one `payment_proof` |
| Review of a finished order, without a rating, double click | Buyer | Pass: one review, waiting for the seller | Order 139 |
| Order from new to shipped: confirm, process, book a courier, courier status | Seller owner | Pass, also with a double click | Order 625, one booking |
| Reject a proof, give more time, confirm the transfer, own waybill, record a refund (too much, right, double click) | Seller owner | Pass: one refund row | Order 627 |
| Parcel comes back, returned goods checked | Seller owner | Pass: 2 of 3 pieces go back to stock | Order 627, stock 27 to 29 |
| Chat order from "Pesan lagi", with a wrong phone number first | Seller owner | Pass: input kept, one order | Order 630 |
| Change an open order | Seller owner | Pass: the old order closes, one new order | Orders 630 and 631 |
| Cancel an order | Seller owner | Pass: stock returns | Order 626 |
| New product: address already used, double click, picture (wrong file, good file), variant, show in store with a variant at Rp0 | Seller owner | Pass: input kept, one product, Rp0 refused (D-98) | Product 57 |
| Archive and "Urungkan", duplicate (double click), stock change and count | Seller owner | Pass: one copy, stock as entered | Products 57 and 61, `stock_adjustment` |
| Import: a bad file, then a good one with a double click; export | Seller owner | Pass: the bad row is named, the good file counts once | Page, database |
| Voucher: code already used, wrong dates, then right | Seller owner | Pass: input kept, one voucher | `UJIALUR20` |
| Own page: address already used, then published | Seller owner | Pass: visible in the store | Page |
| Picture upload; theme change | Seller owner | Pass: the store shows the new theme at once | Store page |
| Subscription invoice for 3 months, double click | Seller owner | Pass: one invoice. No company bank account is set, so the page tells the seller to contact Bukalaris | `SUB-0MYB60CWRA63` |
| Tax data, wrong and right | Seller owner | Pass | Page |
| Invite: person already in the team, new person, accept at 390 px with passwords that differ, double click, link used again | Seller owner, new staff | Pass: the name stays, one membership, the used link explains itself | `store_invitation`, `membership` |
| Two-step sign-in with a wrong password and a wrong code; bank account | Seller owner | Pass | `store_bank_account` |
| Privacy request: search, removal of an open order | Seller owner | Pass, two defects (S-4, S-5) | Order 626 shows `[dihapus]` |
| Every link of the Seller Admin, Owner console, Affiliate Portal, and the Seller Admin as staff | All | Pass: no dead link. At most two pages of each kind were opened | Crawls of 260, 260, 46 and 200 pages |
| Company bank account: a wrong number, request, second person approves, first person puts it in use | Two operators | Pass at 1366 px: input kept, no self-approval, one account | `approval_request` 1, `billing_transfer_account` |
| Subscription transfer: seller reports it (390 px, double click), operator asks for payment to be recorded, second person must sign in again after 5 minutes, approves, first person marks it paid | Seller owner, two operators | Pass at 390 px: one claim, store active until 14 Apr 2027 | `SUB-0MYB60CWRA63` |
| Tax invoice (faktur): wrong number, right one with a double click | Operator | Pass: input kept, one row | `subscription_faktur` |
| Create a store: address already used, then right with a double click | Operator | Pass: input kept, one store, owner invited | Store 8 |
| Suspend a store (wrong name typed first) and open it again | Operator, seller, buyer | Pass at 390 px: seller sees why, storefront answers 404, both open again | Store 2 |
| Longer trial, free period (approved), VIP (rejected), store address, custom theme given and taken back | Operator | Pass; the store falls back to Etalase when the theme is taken away | Store 2 and 3 |
| Case opened, moved on; seller account suspended and restored | Operator | Pass | Case 1 |
| Staff permission taken away and given back; company data; notice shown to sellers and ended | Operator | Pass; refusals keep the input | `operator_grant`, `platform_notice` |
| Affiliate account: passwords that differ, sign up with a double click, mail link, link used again, sign in and back to the store that invited | New affiliate | Pass at 390 px | rani@uji.local |
| Apply to a store, seller approves | Affiliate, seller owner | Pass at 390 px | `affiliate_membership` |
| Share link, dispute, two-step sign-in, bank account with a wrong code | Affiliate | Pass at 390 px: input kept, one row each | `affiliate_link`, `affiliate_bank_account` |
| Commission payment: wrong amount, right amount with a double click, affiliate confirms | Seller owner, affiliate | Pass at 390 px: one payment | `affiliate_payment` |
| COD and transfer orders, order page, back button, wrong proof file | Buyer | Pass at 390 px | Orders 637 and 638 |
| Digital product: create, access link, show in store, buyer pays by transfer, seller confirms, buyer opens the link | Seller owner, buyer | Pass at 390 px: one order, no delivery step | Product 64, order 636 |
| Flash sale: price above the normal price, then right with a double click, change | Seller owner | Pass at 390 px: input kept, one sale | Flash sale 10 |
| Menu item, theme settings, change of theme, collection (address already used, new one) | Seller owner | Pass at 390 px | `store_menu_item`, `collection` |
| Landing page taken out of the store and published again | Seller owner | Pass at 390 px: 404, then 200 | Landing page 1 |
| Courier rules, pickup contact, store settings (wrong number first), close the store for some days and open it | Seller owner | Pass at 390 px | `store_courier_rule`, store page |
| Domain: wrong, right, removed | Seller owner | Pass at 390 px up to the DNS record; the DNS check itself needs a real domain | `store_domain` |
| Members: invite again, withdraw, remove, last owner cannot become staff | Seller owner | Pass at 390 px | `membership` |
| Customer page, review shown and answered, Meta pixel | Seller owner | Pass at 390 px | `product_review` |
| Downloads: stock, orders, income, analytics, one buyer, customers (needs a code), subscription invoices | Seller owner | Pass | Files opened |
| New sales channel | Seller owner | One defect (S-6) | Page |
| Confirm, book, cancel the booking, cancel an order; end an order sent with an own waybill | Staff, seller owner | Pass at 390 px | Orders 150, 155, 141 |
| Pages closed to staff: finance, accounts, privacy, settings, members, promotions | Staff | Pass at 390 px: each page says it is for the owner | Page |

## Defects

| No. | Defect | Cause | Fix | Test |
|---|---|---|---|---|
| S-1 | A cart above the stock still led to checkout; the buyer filled in the whole form before the refusal. A sold-out line said "Stok tersisa 0; kurangi jumlah" | The cart page checked only whether a product is on sale | Such a cart shows what to change in place of the Checkout link; stock 0 says "Stok habis. Hapus dari keranjang." | `e2e/t226-system-flows.spec.ts` |
| S-2 | A refused landing page (address in use), block (wrong video link) or page setting lost everything typed, and the block panel closed. The same for a refused access link of a digital product | The actions answered with a redirect, which empties the form | The existing `KeepForm` and `keep` answer in the form | `e2e/t226-system-flows.spec.ts` |
| S-3 | The field is called "Alamat link", its refusal spoke of a "Slug" | Older words in the checks of products, collections, pages and landing pages | The message uses the words of the field (T-214) | `packages/db/test/content.test.ts` |
| S-4 | A refused removal of buyer data lost the ticked orders and the typed reason | Same cause as S-2 | `KeepForm` and `keep` | `e2e/t226-system-flows.spec.ts` |
| S-5 | A double click on the red button of a confirm dialog sent the form twice. The second answer replaced the first: "Tidak ada yang dihapus" after a removal that had worked, or an error after a block was deleted | The dialog stays clickable while it closes | One line in the shared `ConfirmDialog`: no action once it is closing. Checked by taking the line out: the test then counts 2 requests | `e2e/t226-system-flows.spec.ts` |
| S-6 | A refused sales channel lost everything typed, and the message spoke of "Origin" where the field is "Alamat website" | React empties a form after its action; older words in the check | The form keeps its fields; the message uses the words of the field | `e2e/t226-system-flows.spec.ts` |

Each test was also run without its fix and failed. The spec passes at 1440 and at 390 px on the development server.

## Found, not fixed

| Finding | Why it is left |
|---|---|
| `/admin/shipping` opened directly on a side panel (`?panel=`) logs "Cannot read properties of null (reading 'parentNode')", from React's own streaming script. The page is complete and the forms save | No effect seen. Not known whether a production build does the same |
| `/seller/finance/income?state=cod_outstanding&stage=unsent` logged a React warning once | Did not come back in two more visits |
| These forms still answer with a redirect and lose their fields when the server refuses: affiliate correction, longer digital access, buyer's refund account and review on `/o/`, manual gateway payment, provider settings of the operator | The browser checks most of the same rules first, so a refusal should be rare (read from the code, not driven). `KeepForm` is the fix when wanted |
| After the transfer of a digital order is confirmed, the message says it "bisa diproses", but the order is already finished | Wording only |
| A landing page block row with text but no first field is dropped without a word | Documented behaviour |

## Does a buyer have an account?

No. A buyer uses only the signed link `/o/<token>` (30 days, T-36): one order, no login, no list of orders. The buyer identity behind it exists (T-57, ADR-0010, `packages/db/src/buyer`) and is linked after checkout, but it has no page. The portal is planned in T-58 and the member dashboard in T-119; both are deferred on purpose. So "reorder" exists only for the seller ("Pesan lagi").

## Open points for the owner

1. A buyer cannot cancel an order alone; the order page offers WhatsApp only. Keep it so, or allow it before the seller confirms?
2. The order page has no link back to the store (rule T-36), so a buyer cannot go from an order to a new purchase. Keep the rule?
3. The Meta Pixel's fallback by form and iframe is blocked by our content security policy. Opening it is a security decision.

## Not checked

| Flow | Reason |
|---|---|
| Real DNS, courier, payment and mail providers | Fakes only on this server |
| Payment gateway, seller payouts, tax withholding | Postponed or dormant |
| Reset of two-step sign-in and recovery link of another account, emergency access, access review decision, correction of a recorded transfer | Pages open and their forms are present; the actions were not carried out |
| Faktur download by the operator, media delete, replacing the Mengantar key | Not carried out |
| Sold-out and closed store, voucher, product creation, import, refund and return at 390 px | Checked at 1366 px only |
| Operator pages at 1366 and 390 px both | Each flow was driven at one of the two widths |
| Production build and the rest of the e2e suite | Left to the coordinator |
