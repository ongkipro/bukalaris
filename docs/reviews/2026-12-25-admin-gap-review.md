# What the Owner console and Seller Admin still lack (2026-12-25)

Status: the owner asked on 2026-12-25 to build the recommendations. Built as T-203: G-01, G-02, G-04, G-05, G-08, G-09, G-12, U-01, U-03 to U-06, U-08, U-10, S-10, and of G-03
only the message a seller sends with the proof (amount and invoice number filled in). The other rows are still a proposal; those of step 4 wait for a decision.
Base: branch `task/owner-decisions` at `d7230528` plus the uncommitted company-data and late-orders changes of the same day.
Earlier lists: `docs/design/DASHBOARD-NEEDS.md` (§7 deferred items), `docs/design/UX-FLOWS-2026-12.md` (§5). The rules a page must meet: `docs/design/ADMIN-UI.md`.

Paths: `admin/` = `apps/web/src/app/(operator)/admin/`, `seller/` = `apps/web/src/app/(seller)/seller/`, `db/` = `packages/db/src/`.
Size: S = one small change, M = one slice with tests, L = more than one slice. "Sensitive" = money, personal data or a migration on such a table: strict lane.

## 1. Conclusion

Both consoles cover the daily work. The weak spot is one flow: **a store paying its subscription by bank transfer**. The money arrives, but the
product does not know it, does not tell the seller, and cannot correct a mistake. This is the only way to pay while the gateway is off.

Recommended order:

| Step | Items | Why now |
|---|---|---|
| 1. Before launch, small | G-01, G-02, G-04, G-05, U-01, U-02 | A store can get stuck, or be billed wrongly, without anyone seeing it |
| 2. Before launch, one slice | G-03 | Matches a transfer to an invoice without searching a chat |
| 3. First weeks | G-07, G-08, G-09, S-01, S-02, U-03 to U-07 | Daily work of real stores; mostly S |
| 4. After a decision | G-06, S-03 to S-08 | Need a migration, a money rule or a privacy decision |

Owner work, not code: three separate people with their own login (G-10), the transfer account, the support contact, and the company data.

## 2. Subscription and Owner console

| ID | What is missing | Smallest fix | Size | Sensitive |
|---|---|---|---|---|
| G-01 | **A dead end when payment details are missing.** Without a transfer account the seller reads "diatur langsung bersama tim Bukalaris"; without `SUPPORT_WHATSAPP` and `SUPPORT_EMAIL` the contact under it is empty. Production start only notes it. (`seller/billing/_terms.tsx`, `db/platform/production-config.ts`) | Warn on the console home while either is empty. `/admin/settings` already warns about the account | S | no |
| G-02 | **The seller is not told that the payment was recorded.** `markInvoicePaidByTransfer` writes an event and the period, no mail. (`db/billing/console.ts`) | One mail to the owners: amount, invoice, active until. Not behind the reminder switch | S | no |
| G-03 | **No "Saya sudah transfer".** Proof goes through chat; the invoice list cannot tell "transferred, waiting for us" from "not paid". A missed chat lets a paying store lapse. (`seller/billing/_terms.tsx`, `admin/billing/page.tsx`) | First: put invoice number and amount in the WhatsApp text (S). Then: a seller action with a date and a sender name, a "Menunggu dicek" filter, and a count on the console home. No file upload in the first version | S, then M | yes |
| G-04 | **Errors of the hourly billing run are thrown away.** `runBillingCycle` returns `summary.errors`; the job ignores it. With PPN on and no valid PPN policy a store gets no invoice, and no screen or log says so. (`db/billing/cycle.ts`, `db/billing/jobs.ts`) | One log line per store error; the job fails when there is any, after all stores were tried | S | no |
| G-05 | **An existing user made owner of a new store gets no mail.** Only a new address is mailed. The trial starts unnoticed. (`createStoreForOwnerEmail` in `db/storefront/content.ts`) | One mail in that branch | S | no |
| G-06 | **A wrongly recorded payment cannot be undone.** Void works on unpaid invoices only, and the trigger `subscription_invoice_immutable` refuses every change from `paid`. So this needs a migration, not only a button | A correction record with two people, allowed only while no faktur number exists. Refund after a faktur waits for the accountant (OPEN-T17) | M to L | yes |
| G-07 | **Reminders: all or nothing, and no trace.** One switch, off by default. `subscription_notice` is written and never read | Show sent notices in "Riwayat langganan"; a "Kirim pengingat" button on an unpaid invoice | M | no |
| G-08 | **The operator's late-order flag has another rule than the seller's.** Seller: every order waiting for the store, 48 h and 72 h. Console: only unconfirmed orders, from 3. Paid but unshipped orders never flag a store. (`riskQueue` in `db/ops/accounts-governance-stores.ts`, `db/seller/commerce/waiting.ts`) | Use the seller's rule (`lateBy`) in the console | S | no |
| G-09 | **A refused courier key is visible on `/admin/shipping` only.** No risk flag, nothing on the home | One more risk rule from the same source | S | no |
| G-10 | **The first recorded payment needs three operators**, and no screen adds the third (D-85, `docs/RUNBOOK.md`) | No code for launch: name the three people and run the bootstrap | owner | yes |
| G-11 | **No quick way to reach a store's owner.** Members are masked, and the public contact is empty exactly for new stores | "Hubungi pemilik" on the store page through the existing audited reveal | M | yes |
| G-12 | Search does not find an invoice by its transfer reference or faktur number | Add both to the search of `consoleInvoices` | S | no |

Not a defect: `setPpnSwitch` does not check the PKP date. D-17 decided "no PKP gate". Since the company data page exists, `/admin/settings` warns when PPN is on
and the data for a faktur is incomplete. Turning the warning into a refusal would replace D-17.

## 3. Seller Admin

| ID | What is missing | Smallest fix | Size | Sensitive |
|---|---|---|---|---|
| S-01 | **COD counts as "Sudah masuk" when the parcel is delivered**, not when the courier pays the store: completion sets `paidAt`. (`db/seller/commerce/orders.ts`, `seller/finance/`) | Words first: "COD ditagih kurir", apart from confirmed transfers | S | yes |
| S-02 | **No hand-over list for the courier.** Nothing to count or sign when 30 parcels are picked up | A third sheet on the print page: waybill, recipient, COD amount, signature line. `packingSlips` has the data | S | no |
| S-03 | **COD payouts are not reconciled.** A parcel the courier never paid for stays invisible | A "sudah cair" mark per order, later a CSV import. Needs real courier payout files as input | L | yes |
| S-04 | **Transfers of buyers are matched by eye.** Two orders of the same amount look the same on a bank statement, and a confirmation is final | A unique three-digit addition to the amount. Decide first who keeps it and how it shows in reports | M | yes |
| S-05 | **An abandoned cart cannot become a chat order.** The buyer who says yes is typed in again | "Buat pesanan" on the cart row: goods first, recipient second | S, then M | no |
| S-06 | **A voucher on a chat order is priced only after saving.** The page shows "sebelum voucher" | Show the server's calculation before "Catat pesanan" | M | yes |
| S-07 | **Size or colour cannot be changed before booking.** The order must be rejected and entered again | Swap to a variant of the same product at the same price, with both stock moves | M | yes |
| S-08 | **An unpaid transfer order cannot get more time.** The deadline is frozen per order and `order_bank_transfer` is immutable (no UPDATE right), so this needs a migration | A separate extension record that the expiry job reads | M | yes |
| S-09 | **Landing pages show no result.** The visit counter stores no page address on purpose (D-96) | Orders per landing page first; visits need a new column and a change of D-96 | M | privacy |
| S-10 | **Help says nothing about the subscription** | Three answers: how to pay, how long recording takes, what still works when read-only | S | no |

## 4. UI and UX

Seen in screenshots of the browser suites of 2026-12-25 (1440 and 320 px), then checked in the code.

| ID | Seen | Suggestion | Size |
|---|---|---|---|
| U-01 | **A read-only store still gets a form that looks editable.** `/seller/settings` shows every field and a blue "Simpan" under the banner "hanya bisa dibaca". The server refuses the save. Only promotions, carts, the home and finance look at `billing.writable` | One shared rule in the form and button components: fields read-only, "Simpan" replaced by "Perpanjang untuk mengubah" | M |
| U-02 | **The payment page has no next step after the transfer.** It ends in a sentence and two links | With G-03: one main button "Saya sudah transfer", then the state "Sedang dicek tim" on the same page | in G-03 |
| U-03 | **On a phone the "Tersimpan" message covers the main button** ("Proses pesanan" at 320 px) and the text below it on other pages | Place it above the bottom action bar when there is one | S |
| U-04 | **One state, two names.** The seller reads "Ditangguhkan (tagihan)", the console "Langganan mati". "Ditangguhkan" is also the word for a store closed by an operator, which is another situation | Seller: "Langganan habis". Keep "Ditangguhkan" for the operator's action | S |
| U-05 | **"DPP" means two amounts.** Home and plan call Rp 125.000 "DPP"; the invoice calls Rp 114.583 "DPP nilai lain" and Rp 125.000 "Harga" | "Harga sebelum PPN" for Rp 125.000 everywhere; "DPP" only for the tax figure. Let the accountant confirm the words | S |
| U-06 | **Code in the history.** The invoice shows `invoice_marked_paid · <user id>`, the store page `— → active (store_created)` | Show who did it by name; move the code to "Detail teknis" | S |
| U-07 | **The console home does not show billing work first.** An unpaid invoice stands in the middle of a table; the top row has only "Belum siap jualan" and "Laporan baru" | Add to the top row, only when above zero: transfers to check, fakturs near their deadline, missing payment details | S |
| U-08 | **An empty "Percobaan pembayaran" panel** on invoices paid by bank transfer while the gateway is off | Show it only when there is an attempt | S |
| U-09 | **Store page: the contact is far down on the right**, below the subscription, the setup steps and the courier | Put contact and subscription first, history last | S |
| U-10 | Small words: "Percobaan / tenggang" beside "Masa coba"; "surel" beside "e-mail" | "Masa coba / tenggang"; one word for e-mail | S |

Good and to be kept: the order list (one next step per row, clear tabs with counts), the price choice with total and saving, copy buttons on the transfer details,
and no sideways scrolling on the 320 px screens that were viewed.

## 5. Built already, no work needed

Older lists still name these as missing:

- **Owner console:** trial extension, cancelling one's own approval request, mail health, subscription history, team notes, rename and address of a store, risk flags for old orders and COD returns.
- **Seller Admin:** voucher field on chat orders, bulk reject and cancel, WhatsApp payment reminder, printable receipt, resending a staff invitation, stock CSV.

Added on this branch: company data in `/admin/settings` (name, NPWP, PKP date, address, link to the transfer account), and a late-orders mail that tells a lapsed store to renew first.

## 6. Leave for later

The reasons in `DASHBOARD-NEEDS.md` §7 still hold: work shared among staff, expense ledger, automatic WhatsApp, COD block per phone number, staff invitations from the
console, revenue trend. Build them when real stores ask.

## 7. Decisions for the owner

1. Start with steps 1 and 2? Recommended: yes, before the first paying store.
2. S-04: who keeps the extra rupiah of a unique amount? Recommended: the store, shown as its own line, never as product revenue.
3. G-08: does the console flag a store from the first late order or from the third? Recommended: from the first at 72 h.
4. S-09: may the visit counter store which landing page was opened? Recommended: only the page's id in the daily totals, nothing about the visitor.
5. For the accountant: the words of U-05, refund after a faktur (G-06), and the open questions in `docs/legal/README.md` §5.

## 8. How this was checked, and what was not

- Two code audits (Owner console, Seller Admin). The findings that decide the order were read again in the code, which changed two sizes: G-06 and S-08 need a migration.
- The planned separate UI audit did not finish. Section 4 rests on about a dozen screenshots, not on every page.
- Not judged: theme, pages, navigation, domains, media, collections and channels in Seller Admin; logs, audit, issues, cases, staff detail and affiliates in the console.
- Not done: tests with real sellers, screen reader, 390, 768 and 1366 px.
- Whether production has a transfer account and a support contact was not looked up; environment files were not opened.
