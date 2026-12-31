# What the dashboards still need

2026-12-24, T-186. What each console must let its user do, checked against our own code, and the order in which the gaps are closed. How a screen looks is decided in
[ADMIN-UI.md](ADMIN-UI.md); this page decides what is on it. Where the two differ on looks, ADMIN-UI wins.

## 1. How this list was made

| Step | Result |
|---|---|
| Public help pages of commerce admins, marketplaces, Indonesian COD tools and SaaS operator consoles | 171 needs with a source, a user and a reason |
| Two inventories of our own pages | 92 routes: what each can do and what it cannot |
| Every need compared with the code, same needs merged | 122 needs: 19 met, 11 built now, 74 later, 18 rejected |
| Defects found on the way, by reading the code | 23, listed in section 6 |

Limits: no product was signed in to, so sources show what a tool offers, not how well it works. One help centre began to refuse automated reading and was left alone.
No public source describes a platform operator of a few COD stores or an affiliate portal, so those needs are inferred from section 2. Items marked *inferred* have no source.

## 2. Who opens which console, and the question they bring

| Console | User | First question of the day | Answered by |
|---|---|---|---|
| Seller Admin | Owner or staff of a small store, mostly on a phone; COD and bank transfer; orders from ads and chat | What do I confirm, pack and rescue today? | Home: Alur pesanan, then the problem rows |
| Owner console | One to three people running the first stores | Which store cannot sell, and what blocks it? | Home: stores that are not ready, courier trouble, cases |
| Affiliate Portal | Reseller on a phone | How much will I get, from whom, and when? | Home: Perjalanan komisi |

Rules for every item below:

1. An item must shorten a job done daily or prevent a loss of money. "Others have it" is not a reason.
2. A figure opens the rows behind it. A figure without rows is not built.
3. One visible next step per row; the rest goes in the row menu.
4. No new text to explain a control. If it needs a paragraph, the control is wrong.
5. Nothing claims what we do not know: no "sent" for a chat that was only opened, no "received" for COD that is still with the courier.

## 3. Menu

The menus stay complete (D-88). Two proposals from the review were rejected: folding products, stock and collections into one page, and removing the board view. Both take
away a page that works. Changes:

| Console | Change | Reason |
|---|---|---|
| Seller | "Gambar" moves from Promosi to Toko online | Pages, themes and landing pages use the images; a promotion uses one banner |
| Seller | "Pengiriman" shows the state of the courier account and links to the key | The key is on "Akun & rekening", the rest of the courier on "Pengiriman" |
| Seller | Search entries that lead to a hidden part or a 404 disappear with that part | Section 6, defects 3 and 4 |
| Owner | "Ongkir" leaves Keuangan for its own group "Pengiriman", called "Kurir dan ongkir" | It holds courier accounts and their health, not money |
| Owner | Payouts, COD reconciliation and payment anomalies leave the menu while no gateway is set; search still finds them | They handle money the platform holds, and it holds none (D-79) |

Built differently from the first plan: search entries for the courier and COD parts stay and lead to the panel that connects the account.

## 4. Needs per page

Stage = section 5. S, M, L = size. Letters in brackets are sources in section 9.

### Seller Admin

| Page | Need | Control or figure | Size | Stage |
|---|---|---|---|---|
| Home | See parcels that need rescue [A] | Rows "Balik ke toko" and "Tidak bergerak" with count and oldest age; each opens its tab | S | 1 |
| Home | Know which transfers can be checked now [B] | "Transfer perlu dicek" counts orders with a proof; those without one are "Menunggu transfer" | S | 1 |
| Pesanan | See COD risk before confirming [C] | A mark on the row while it waits; the reasons in words; earlier returned parcels count | S | 1 |
| Pesanan | Start with transfers that have a proof [B] | Mark "Bukti masuk", those rows first in "Belum dibayar" | S | 1 |
| Pesanan | Find several orders or a SKU at once [D] | Search takes SKU and a pasted list of numbers | S | 4 |
| Detail pesanan | Correct name, phone or street before booking [E] | "Ubah data penerima"; area, courier and price stay; audit row | M | 1 |
| Detail pesanan | Open the other orders of the same phone [C] | The risk line is a link | S | 1 |
| Detail pesanan | Correct a mistyped own waybill | "Ubah resi" on a shipped order without a courier booking; audit row | S | 1 |
| Detail pesanan | Give a reason without typing [F] | Ready reasons for Tolak and Batalkan, plus free text | S | 4 |
| Detail pesanan | Leave a note for a colleague [G] | "Catatan toko", never shown to the buyer, erased with the buyer's data | M | 6 |
| Buat pesanan chat | Serve a repeat buyer [H] | "Buat pesanan" on a customer and "Pesan lagi" on an order fill the form; prices are read again | S | 4 |
| Pengiriman massal | Watch parcels on the way [A] | Tabs "Balik ke toko" and "Tidak bergerak"; age since the last courier update | M | 1 |
| Pengiriman massal | Ask the buyer about a failed delivery [A] | WhatsApp text with courier and waybill, asking when to receive | S | 1 |
| Cetak | Walk to the shelf once [I] | First sheet "Daftar ambil barang": quantity per variant; SKU on each slip | S | 1 |
| Keranjang tertinggal | Contact many buyers in a row [J] | WhatsApp opens beside the console; an error keeps tab, filter and page | S | 1 |
| Pelanggan | Remember an agreement or a problem [G] | Note on the customer, same rules as on an order | M | 6 |
| Produk | Find products that lack a photo or category [K] | Filter "Perlu dilengkapi", opened from the count on Pemasaran | S | 4 |
| Inventaris | Count the shelf correctly [L] | Column "Dipesan": sold but not sent | S | 4 |
| Varian | Know the margin [M] | "Harga modal" with the margin beside the price; owner only; copied to the order line at sale | M | 6 |
| Landing page | Test a second angle *(inferred)* | "Duplikat" as a draft with its own address | S | 4 |
| Keuangan | See where COD money is [N] | "COD belum masuk" split: not sent, on the way, in trouble | S | 4 |
| Keuangan | See what was really earned [M] | Paid sales − discount − cost of goods, with the count of lines without a cost | M | 6 |
| Penghasilan | Reconcile sales with money [O] | Gross, discount, shipping, refund as lines above the table | S | 4 |
| Analitik: Pengiriman | See where parcels come back [P] | Return rate per courier and per city, shown from 10 finished parcels | S | 4 |
| Tema | Recognise the store in a browser tab *(inferred)* | The logo is the tab icon | S | 4 |

### Owner console

| Page | Need | Control or figure | Size | Stage |
|---|---|---|---|---|
| Home | Know which stores cannot sell yet [Q] | Tile "Belum siap jualan" that opens the list | S | 2 |
| Daftar toko | See what blocks each store [Q] | Group "Belum siap jualan"; the first open step on the row | M | 2 |
| Daftar toko | Notice a store that went quiet [Q] | Group "Sepi 14 hari": it sold before, and not since | S | 4 |
| Detail toko | Know the true state of the invitation [Q] | Waiting until a date, expired, mail failed or bounced; "Kirim ulang" beside it | S | 2 |
| Detail toko | Follow the way to the first sale [Q] | "Produk dijual" and "Pesanan pertama" as steps | S | 2 |
| Kurir dan ongkir | Tell a broken key from a courier failure [R] | Last good read, last error in words, last webhook per store; "X dari Y toko" | S | 2 |
| Kasus | Hand work over [S] | Ambil, Oper, Lepas; change priority and due date with a reason | M | 2 |
| Kasus | See my work [S] | Filters "Kasusku" and "Belum ada petugas" | S | 2 |
| Kasus | Open a case that can be used | "Buka kasus baru" asks for the store | S | 2 |
| Audit | Look at one store [T] | Store filter in the toolbar | S | 4 |
| Semua konsol seller | Tell every store about a fault [U] | One notice: text, kind, start and end; a slim bar in Seller Admin | M | 6 |

### Affiliate Portal

| Page | Need | Control or figure | Size | Stage |
|---|---|---|---|---|
| Home | Reach the store about a payment *(inferred)* | Store name opens the storefront; its public WhatsApp beside it | S | 4 |
| Tautan | Share a code as easily as a link *(inferred)* | The same share button on a code | S | 4 |

## 5. Stages

Each stage ends with its own tests, a look at 390 and 1440 px, and one review.

| Stage | Task | Content | Database change |
|---|---|---|---|
| 1 | T-187 | Seller's day: rescue parcels, COD risk, transfers, picking list, corrections, carts | None |
| 2 | T-188 | Owner's day: stores that are stuck, invitations, courier health, cases; menu changes | None |
| 3 | T-189 | The defects of section 6 | None |
| 4 | T-190 | Shorter ways: reasons, repeat orders, stock, reports, duplicate landing page, portal links | None |
| 5 | T-192 | The UI and UX needs of section 10 | None |
| 6 | T-191 | Notes, cost price and margin, notice to sellers | Migration 0050 |

## 6. Defects found

Defect 1 was fixed in T-193, defects 2 to 23 in T-189. The table says what was found.

| # | Where | Defect |
|---|---|---|
| 1 | Seller, order | Fixed (T-193): an order shipped with an own waybill could not reach "Selesai" in a store with its own courier account; section 8, decision 1 |
| 2 | Seller, order | A mistyped own waybill cannot be corrected |
| 3 | Seller, search | "Transaksi pembayaran" and "Kunci AutoLaris" are offered while the gateway is off; the first is a 404 |
| 4 | Seller, search | "Kurir yang dipakai" and "Bayar di tempat" lead nowhere before the courier account is connected |
| 5 | Seller, carts | WhatsApp replaces the console; an error loses tab, search, filter and page |
| 6 | Seller, products | The search also finds a SKU but does not say so |
| 7 | Seller, theme | "Lihat toko" replaces the console and can drop unsaved choices |
| 8 | Owner, approvals | A 2FA reset for an affiliate-only account opens "not found" |
| 9 | Owner, accounts | An approved break-glass grant to reveal a contact cannot be used |
| 10 | Owner, problem reports | The link to the log opens the last hour, so an older event is missing |
| 11 | Owner, log | "Lihat di daftar" misses an event older than 24 hours |
| 12 | Owner, system health | Staff with only the job permission see the menu row and are refused |
| 13 | Owner, cases | A case opened without a subject can never authorise anything |
| 14 | Owner, cases | A case cannot be handed over |
| 15 | Owner, store | The invitation is called valid after it expired |
| 16 | Owner, store | "Tanda risiko" opens the list without this store |
| 17 | Owner, store | Member links are shown to staff who may not open them |
| 18 | Owner, payouts | The same for the ledger link |
| 19 | Owner, invoice | A free period reads "Lunas" on the detail and "Masa gratis" in the list |
| 20 | Owner, approvals | Search, page and a typed reason are lost after a decision or an error |
| 21 | Owner, new store | An error empties the form |
| 22 | Affiliate, sign-up | An error empties the form |
| 23 | Owner, COD batch | Preparer and approver are shown as ids |

## 7. Later, and why

| Need | Waits for |
|---|---|
| Work shared among customer service staff, printed state of labels, roles per job, sound for a new order | A store with a team |
| A switch per member for order mail (today only owners get it, and the members page says so) | A store with staff that asks for it |
| Redelivery requests and answers to courier tickets from the console | The owner's approval to write to a store's courier account (D-80) |
| Automatic WhatsApp messages | A paid official channel and a consent rule |
| Message texts edited by the seller | Fixed texts that prove too stiff |
| COD refused per phone number, limit per order value | A store that reports repeated abuse |
| Return requests by buyers (sellable or damaged on arrival is built, T-194) | The return terms (T-182) |
| Ad spend, UTM, profit per campaign (cost price is built, T-191) | Stores that fill in cost prices, and a privacy decision |
| Purchases from suppliers, stock value | Stores that fill in cost prices |
| Recurring revenue and what moved it, invoice age, promised dates | Stores that pay; a bank transfer already extends the period (T-195) and income counts per month (D-118) |
| Case thread with the seller, sign-up of new stores (T-93), AI access (T-11, T-20) | More stores than a chat group can serve |
| Staff invitations | The separate operator identity (T-59b) |
| Own domain of a store | Built and switched off (T-15): the worker's token, the second proxy rule and the owner's approval |
| Backup age on the console | A choice how the web app learns it; the server's own check runs since the deployment of 2026-12-31 |

**Compared with other shops on 2026-12-29** (T-212, T-213): public pages of [OrderOnline](https://orderonline.id/features/), [Scalev](https://tutorial.scalev.com/order-shield/), [Berdu](https://berdu.id/fitur) and [Shopify](https://help.shopify.com/en/manual/discounts/discount-types/buy-x-get-y). These are claims of the makers; none was tried with an account, and none shows that a feature sells more.

| What they have and we lacked | Choice |
|---|---|
| Sale price and end time on the landing page | Built (T-212) |
| Lower price from a number of pieces | Built (T-213) |
| Video on the landing page | Built (T-212) |
| One extra product offered at checkout | After the first stores use the quantity price |
| Order form inside the landing page | Measure first how many visitors go from the page to checkout and order |
| Captcha at checkout | Real abuse; there are limits per address, cart and phone already |
| Google Tag Manager | Not planned: it runs any script beside the checkout |
| Reseller levels, loyalty points, sales pop-ups, Android app | Not planned: no first-store problem behind them |

Refusing COD per phone and results per campaign stay in the table above: both need a privacy decision.

## 8. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| 1 | Who may finish an order sent with an own waybill? It marks COD as paid and starts the affiliate's waiting time | The store owner, with date and reason, written to the audit. Approved and built (T-193) |
| 2 | Do returned goods go back on sale by themselves? Before T-194 yes, damaged ones too | Ask "Layak jual" or "Rusak" when the parcel arrives. Approved and built (T-194) |
| 3 | May a subscription paid by bank transfer extend the period? Today the console records the money or gives the period, not both | Yes, with a second person. While no gateway is set it is the only way a store can pay. Approved and built (T-195) |
| 4 | May a seller download customers with phone numbers? | Owner of the store only, with 2FA and an audit row. Approved and built (T-196) |

## 9. Sources

Read 2026-12-24. Links and our own words only.

| | Source |
|---|---|
| A | [KiriminAja: COD bermasalah](https://help.kiriminaja.com/article/apa-itu-cod-bermasalah), [undelivery](https://help.kiriminaja.com/article/cara-menggunakan-fitur-undelivery-di-dashboard-baru) |
| B | [OrderOnline: pembatalan otomatis](https://help.orderonline.id/pengaturan-aktivasi-fitur-pembatalan-otomatis), [Scalev: order list](https://dev.scalev.com/reference/listorders) |
| C | [KiriminAja: performa penerima](https://help.kiriminaja.com/article/cara-memeriksa-performa-penerima) |
| D | [Tokopedia seller: orders](https://seller-id.tokopedia.com/university/essay?knowledge_id=7753823779440385) |
| E | [Shopify: address validation](https://help.shopify.com/en/manual/fulfillment/managing-orders/validating-order-address) |
| F | [Shopify: cancelling orders](https://help.shopify.com/en/manual/fulfillment/managing-orders/canceling-orders) |
| G | [Shopify: timeline](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/timeline), [KiriminAja: data pelanggan](https://help.kiriminaja.com/article/panduan-laporan-data-pelanggan-di-dashboard-baru) |
| H | [Shopify: draft orders](https://help.shopify.com/en/manual/fulfillment/managing-orders/create-orders/create-draft) |
| I | [Shopify: printing orders](https://help.shopify.com/en/manual/fulfillment/managing-orders/printing-orders) |
| J | [OrderOnline: abandoned cart](https://help.orderonline.id/abandoned-cart) |
| K | [Shopee seller: first order](https://seller.shopee.co.id/edu/article/11968/Menyelesaikan-Pesanan-Pertama-Anda) |
| L | [Shopify: inventory states](https://help.shopify.com/en/manual/inventory-and-locations/fundamentals/inventory-states) |
| M | [OrderOnline: statistik produk](https://help.orderonline.id/membaca-laporan-statistik-produk) |
| N | [KiriminAja: beranda](https://help.kiriminaja.com/article/panduan-beranda-dashboard-baru-kiriminaja), [Mengantar: saldo](https://help.mengantar.com/id/articles/13238561-panduan-singkat-baca-balance-and-saldo-mengantar) |
| O | [Shopify: reports](https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports) |
| P | [KiriminAja: performa ekspedisi](https://help.kiriminaja.com/article/panduan-laporan-performa-ekspedisi-di-dashboard-baru) |
| Q | [Stripe: connected accounts](https://docs.stripe.com/connect/dashboard/viewing-all-accounts), [one account](https://docs.stripe.com/connect/dashboard/managing-individual-accounts) |
| R | [Stripe: health](https://docs.stripe.com/workbench/health) |
| S | [Zendesk: views](https://support.zendesk.com/hc/en-us/articles/4408888828570-Creating-views-to-build-customized-lists-of-tickets) |
| T | [Zendesk: audit log](https://support.zendesk.com/hc/en-us/articles/4408828001434-Viewing-the-audit-log-for-changes-to-your-account) |
| U | [Statuspage: incident](https://support.atlassian.com/statuspage/docs/create-an-incident/) |

## 10. UI and UX needs

From a second reading of every console page against ADMIN-UI, by another reviewer. Each point is checked in the code again before it is changed; one that proves wrong is dropped
and noted in the task.

| # | Console | Struggle today | Change |
|---|---|---|---|
| U1 | Seller | On a phone the order page puts "Konfirmasi" at the top and the buyer's number far below | Call, WhatsApp and the next step together, within reach of the thumb |
| U2 | Seller | Mixed rows ticked: the bulk step disappears or takes rows that cannot follow | One button per step with its own count: "Konfirmasi (5)", "Booking (8)" |
| U3 | Seller | Courier labels print from one tab only | "Label kurir (N)" wherever booked parcels can be ticked, and in the row menu |
| U4 | Seller | A courier label replaces the console | Opens beside the console |
| U5 | All | The Back button of a phone drops an edited form without asking | The question "Tinggalkan halaman ini?" also for Back |
| U6 | Owner, affiliate | An error closes a panel and empties it | The panel stays open, keeps the text and names the error |
| U7 | Seller | A transfer order has no next step in the list | "Cek transfer" |
| U8 | Seller | Chat order: a pasted number with spaces is refused; COD can be chosen with a courier without COD; the total is not shown | Number cleaned, impossible choices off, total above the button |
| U9 | All | A failed search says "Tidak ada hasil" | "Gagal mencari" with a retry |
| U10 | Seller | A figure opens orders without a total to compare; courier is hidden below 1280 px | "Total filter ini" inside a period; courier and waybill on every width |
| U11 | Seller | "Pengiriman massal" opens on everything; previous and next are missing there | Opens on what waits; previous and next follow the filter |
| U12 | Affiliate | "Sudah dibayar toko" shows a payment without a way to confirm it | Confirm and dispute in the same panel |
| U13 | Affiliate | Copy and share, the daily task, are the smallest buttons | 44 px on a phone; the form to create moves into a panel; search |
| U14 | Owner | A decision loses filter and page; ten filled buttons in one list | Place kept, the next request offered, one filled button |
| U16 | Owner, seller | Back from a detail drops the filter; no previous and next | Both, on every list with a queue |
| U18 | All | Heavy pages show nothing on a slow phone; quick ones flash an empty panel | Header at once, body streamed, skeleton only after 200 ms |
| U19 | Affiliate, owner | A failed read leaves the portal or gives no code | Error inside the shell, with code and retry |
| U20 | All | The keys named in "Pintasan" work on few lists; a bar covers the focused row | Same keys on every list; room kept for the bars |
| U21 | All | On a phone active filters are hidden and a cleared search comes back | One row of removable chips; the field follows the address |
| U22 | All | Top bar buttons of 40 px; "Urungkan" covers the save bar | 44 px; one bar above the other |
| U23 | Owner | Some four-eyes steps still ask to type an approval number | The same step component everywhere, except AutoLaris (gateway off) |
| U24 | Seller | Figures stand above the queue in carts; rows are full of filled buttons; a known bank account is typed again | Queue first, one filled button, account filled in |
| U25 | Seller | Two save buttons in the product and menu editors; one drops what the other holds | One form, one save bar |
| U26 | Owner | One courier failure means one form per store in risk; a store stands twice in arrears | Acknowledge several; one row per store |
| U27 | Seller | Returns lack courier and WhatsApp; income has no search | Added, with the same toolbar as the order list |
| U28 | All | Some tables become tall blocks on a phone; the amounts in the stage ribbon break | The compact phone row everywhere; amounts never break |
| U29 | All | Homes repeat what a report has; some figures open nothing | At most five regions and one trend; every figure opens its rows |
| U30 | Owner | Search finds stores only | Cases, invoices and problem reports by number |

U15 and U17 of that reading are in stage 2. Rejected from it: a confirm dialog on every approval, because the reason and the second factor already stand between.
