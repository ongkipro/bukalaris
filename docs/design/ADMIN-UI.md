# Admin UI contract

Written 2026-12-23 for the three consoles: Seller Admin `/seller`, Owner console `/admin`, Affiliate Portal `/affiliate`. Not for the storefront or the checkout.

- **Why:** [benchmark/README.md](benchmark/README.md) holds the comparison with four products. This page holds what we do.
- **Standing:** code and checks win over this page. The owner's decisions in [DECISIONS.md](../DECISIONS.md) win over it too; section 13 says where it refines them.
- **Neighbours:** [design system and white label](../10-DESIGN-SYSTEM-WHITELABEL.md) (UI-1 to UI-10) and [screen contracts](../17-UX-FLOWS-SCREEN-CONTRACTS.md) keep their subjects. This page does not repeat them.
- **Status:** a rule describes the target. "Now" and "change" are named where they differ. Item numbers such as `O-06` are the work in section 12.

## 1. Principles

1. **Work first, figures second, settings last.** A page opens on what the reader came to do.
2. **A figure leads to its rows.** It links to a list with the same filter, period and definition, and the list's total equals the figure. Where no list can hold that definition, the figure is plain text.
3. **One surface.** Tinted page, white panels one level deep, nothing boxed inside a panel, one hairline between rows at most.
4. **One accent.** Blue is the current place and the action. Any other hue is a state, always with a word.
5. **One main action per region.** One filled button per page header and one per panel; everything else is outline, a link or in a menu.
6. **The place is kept.** Tab, filter, page, open panel and marked row live in the address. Coming back returns to the same row.
7. **Say it once, in everyday words.** No sentence repeats a title. "Kamu" only where a pronoun is needed.
8. **Never claim more than the data.** Unknown is a dash, a failed read says so, a delivered COD parcel is not "lunas", an unfinished day is dashed.

## 2. Tokens

They live in `apps/web/src/app/globals.css` under `:root:has(.admin-ui)`. `node scripts/token-contrast.mjs` measures the pairs.

### Colour (stays as it is)

| Role | Token and value | Use |
|---|---|---|
| Page / panel | `--canvas` #ecf1fa / `--card` #ffffff | The only two surfaces |
| Text / quiet text | `--foreground` #323338 / `--muted-foreground` #62647a | Quiet text is 5.80:1 on white, 5.11:1 on the page |
| Accent / hover / tint | `--primary` #0068d6 / #0060b9 / `--accent` #e5f1ff | Action, link, current place, selection |
| Lines | `--border` #e4e7f0, `--button-border` #cbcfdf, `--input` #7f8299 | Row hairline, outline button, field edge (3.78:1 on white) |
| Danger | `--destructive` #b63546, soft #fdecef | Irreversible step, failure |
| Success / warning / transit | #006b3a on #e0f6ec / #7a4b00 on #fff4d1 / #5f35ae on #f0eafc | State only |
| Order steps | nine hues, each dot, soft tint and ink (`--hue-*`) | Status chip and board column only |
| Shell | `--shell` #005bbf; Owner console #292f4c | Top bar only |
| Chart series | primary, #d27a00, #00958f, #7b4bc9, #d1477a | In this order, five at most |

No new colour is added. A grey chip means "not set or not started", never "done".

### Type

Geist Variable, tabular figures for every number in a column.

| Use | Size on line | Weight |
|---|---|---|
| Page title | 24 on 32, 20 on 28 below 40rem | 700 |
| Figure in a strip or tile | 24 on 32, 20 on 28 below 40rem | 600 |
| Panel title | 16 on 24 | 600 |
| Text, table cell, button, field | 14 on 20 (fields 16 px on phones) | 400, 500 for the row's name and for buttons |
| Table head, help, meta | 12 on 16 | 500 or 400 |

12 px is the floor. No capitals for style, no letter spacing except the title's.

### Space, size and shape (stays as it is)

- Step 4 px. Between sections 24, between title and content 16, inside a field group 8, between label and field 8.
- Panel padding 16, 24 from 40rem. Radius: panel 11, control 8, chip 6.
- Controls 36, small 32, large 40; 44 on phones and coarse pointers. Smallest target 24.
- Table head 40, row at least 52. A row has two lines at most.
- Page width: 90rem at most. A list uses all of it. Work plus side column is `minmax(0,1fr) 20rem` from 64rem. A settings form is 48rem. Running text is 65 characters.

### Motion (change, F-01)

Durations are 100, 150 and 200 ms today, written in each component. They become two tokens and two curves. `:root` keeps today's values, so the storefront and the checkout, which use the same components, do not change; the values below stand under `:root:has(.admin-ui)`.

| Token | Value | For |
|---|---|---|
| `--motion-fast` | 100 ms | Hover, press, tick, menu, popover, tooltip, dialog |
| `--motion-panel` | 200 ms | Side panel, sheet, save bar, bulk bar |
| `--ease-in-view` | `cubic-bezier(0,0,.35,1)` | Entering |
| `--ease-out-view` | `cubic-bezier(.4,0,1,1)` | Leaving |

Data never animates in: no counting up, no bars that grow. The short movement of a menu icon on hover stays (D-94). With reduced motion nothing moves.

## 3. Page skeleton

Reading order on every page, top to bottom:

1. Blue top bar: brand, store, search, "Buat", account. Ink in the Owner console.
2. A store-wide or platform-wide stop, if there is one: one line under the bar with one link.
3. Header: back link, title, status chip, at most one line of text, one filled action, then "Lainnya".
4. Message of the last action.
5. Content by screen type.

The menu recedes (F-11): inactive rows in quiet text, icons grey, the current row tinted blue with its marker. The current row is scrolled into view when the menu is longer than the screen. A group with one child is a plain link.

## 4. Anatomy by screen type

### Home (`/seller`, `/admin`, `/affiliate`)

1. Awning with greeting and round shortcuts. Homes only.
2. **What waits.** Seller: "Alur pesanan", five stages with the open order below. Owner and affiliate: only queues that are not empty, each with count and age of the oldest. All empty: one line "Beres. Tidak ada yang menunggu."
3. **The road** (`StageRibbon`, D-105): stores by subscription for the Owner, money by state for the affiliate.
4. **One trend** with its metric buttons and the period control, money beside it. A chart without data gives its room back.
5. **Goods or rows,** five at most, with photos where there are products.

Five regions at most after the awning. Each panel has one text link to its report, with the same period and the same total. Analysis is not repeated here.

### List

1. Tabs with counts: the state of the thing.
2. One toolbar: search, two or three filters, active filters as chips, sort for phones. Export and import sit in "Lainnya" of the header.
3. Table: tick, name, state, facts, amount on the right, age or date, one next step or the row menu.
4. "Total filter ini" at the foot when the column is money.
5. Pages with a total, or "… lebih lama" (D-91). A list with a cursor has a sum only inside a period, from one query over that period.

The row's name is the link and the whole row opens it. There is no "Buka", "Detail" or "Ubah" button in a row. A visible button in a row is a step in the work (Konfirmasi, Booking, Balas), never a way to look.

### Detail

- Header: back to the list with its filter, title, state, "Sebelumnya" and "Berikutnya" inside the same filter, one next step, "Lainnya".
- Left: the next step in words, then the content (items, shipment), then one timeline.
- Right, 20rem: who (with copy and WhatsApp), money broken down, then technical facts under "Detail teknis".
- Below 64rem one column: next step, content, who, money, timeline, technical.
- Empty fields are left out, except an absence that matters: "Resi belum ada".

### Editor (product, landing page, page, theme, promo)

- Left: what the buyer sees first. For a product: photos and name, price and stock, description, variants. Right: state, grouping, address link.
- A preview at phone width stands right from 64rem where the result is a page. The server draws it inside the page in an `inert` box with the storefront's own renderer, as `/seller/settings/preview` does. Never a frame: the policy forbids it. It shows the saved state, and refreshes after saving.
- Technical fields (address link, SKU, SEO) are folded under "Lainnya" with their values shown.
- One save bar for the whole page (section 5). State changes stay in the header menu, not in the form.

### Settings

- One white panel per subject, 48rem wide, rows with name and one line left, control right (`SettingRow`).
- The current value is readable without opening anything.
- A subject that is finished folds to one line with its value and "Ubah".
- One save bar per page. A dangerous step stands last, alone, behind a dialog.

### Report (`/seller/analytics`, `/seller/finance`, `/admin/money`)

1. Period control with the dates in force and what it is compared with: "1–30 Des, dibanding 1–30 Nov. Sampai pukul 14.20 WIB".
2. Three to five figures that switch the one trend.
3. One question per panel, answered by a sorted table or a bar list, each row a link.
4. The basis of a money figure in words: "dibayar 30 hari terakhir" or "dari pesanan 30 hari terakhir".
5. Export of exactly what is shown.

### Queue (ship, approvals, cases, payouts, jobs)

- Oldest or overdue first, with the age in the present step. The default tab holds what is waiting for this reader.
- A row states what is asked, by whom, since when and what happens next, in a sentence.
- After a decision the next item is offered. Nothing is decided in bulk where a second person or money is involved.

## 5. Components

| Component | Rule | Item |
|---|---|---|
| `PageHeader` | One filled action. Extra actions in "Lainnya", also on wide screens from the third on. `neighbours` prints Sebelumnya and Berikutnya as links, or nothing at an end | F-05 |
| `FilterTabs` | A state or a kind, never both. Counts on all tabs or on none. A count equals the rows it opens. Scrolls sideways on phones, current tab in view. Left and right arrow keys move between tabs | F-04 |
| `ListToolbar` | Filters while typing, state in the address, Escape clears the search. A closed filter prints "Kurir: JNE" and has its own remove button of 24 px or more. "Hapus filter" when two or more are active. Without JavaScript it is a GET form with "Terapkan" | F-04 |
| `DateRange` | One control instead of today's two (`date-range.tsx`, `period-control.tsx`). Each page names its presets, then two native date fields. The button prints the dates in force at every width. WIB | F-04 |
| `Table` | 40 head, 52 row, hairline, hover tint, no stripes, no vertical lines. Numbers right, unknown "–". Head sticks from 64rem. The name stays on one line and ends in "…"; the full name is the link's title and the first thing on the detail page | F-02 |
| `SortHead` | A link in the head with an arrow and `aria-sort`, taken from the product table in Analitik that has it already. Sorting happens in the database. Cursor lists keep time order and offer only "Terbaru" and "Terlama dulu" | F-02 |
| Row menu | Open, change, copy, line, dangerous. "…" when a dialog follows. A step not allowed by state is shown disabled with its reason; one not allowed by role is absent | F-02 |
| Bulk bar | At the bottom of the list after the first tick. "3 dipilih di halaman ini", four actions at most, X clears. A partial failure names the rows. Never for approvals, payouts, refunds | F-03 |
| Status chip | As wide as its words, soft tint, dark text, one dot (D-94). Order step is a chip; payment is text beside the amount | F-12 |
| Status menu | The chip opens the allowed steps, each with one quiet line: "Dikirim: pembeli dapat resi" | O-17 |
| `KpiStrip` | Label, figure, comparison. The whole cell is the link when it leads somewhere: label in the link colour, tint on hover. No icon, no arrow, no bar | F-10 |
| `TrendChart` | The only trend. Metric buttons, one comparison, running day dashed, point tooltip, arrow keys. A day opens the same page for that day by the hour (D-96); the orders figure there leads to that day's orders. "Lihat angka" beside the title opens the table | F-09 |
| `RankBars`, `ShareBar`, `FunnelChart` | A bar is drawn only for two values or more and on the same base as the percentage printed beside it. A rate of return or a loss has no bar. Every row or part links | F-09 |
| `SidePanel` | For adding and for editing one row. Own address, the row stays marked. Closing with typed text asks "Buang isian?" with "Lanjut isi" and "Buang" | F-06 |
| Dialog | Only before a step that cannot be undone or that reaches someone else. Title asks, body says the effect, the button repeats the verb: "Batalkan pesanan". Typed name only for suspending or closing a store. Without JavaScript the same form stands in a closed native `<details>` | F-07 |
| Save bar | Appears with the first change: "Belum disimpan · Batalkan · Simpan". Leaving asks. Without JavaScript the normal "Simpan" stays at the end of the form. Exactly one per page | F-06 |
| File field | "Pilih foto" button in Indonesian, several at once where allowed, limits in one line. Thumbnails before sending are drawn on a canvas, because the policy allows no `blob:` or `data:` image; when that fails, name and size stand | F-06 |
| `ApprovalStep` | "Ajukan", then "Menunggu orang kedua (#12)", then "Siap dijalankan" with one button. Nobody types an approval number. The server finds the reader's own live request by action and subject and reads the approved payload, as the free period on a store page does already; four-eyes, step-up and audit stay as they are | F-13 |
| Pickers | A store or a staff member is chosen by name. The internal number is a copyable detail | F-13 |
| `Disclosure` | Its closed line shows the value: "6 kurir nyala, COD di 3" | F-10 |
| Timeline | One list, newest first, five shown, exact WIB time, actor, what, old and new value where they are stored. "Sistem" when no person did it | F-10 |
| Message | See the table below | F-15 |

**Where a message goes**

| Reach | Form | Example |
|---|---|---|
| One field | Text under the field, focus on it | "Harga minimal Rp 1." |
| One region | Line at the top of the panel | "3 dari 20 pesanan gagal dibooking." followed by the numbers |
| The page's last action | Notice, 90 characters at most, with "Urungkan" where allowed. A notice with a button does not fade | "Voucher HEMAT10 dihentikan. Urungkan" |
| The whole store | One line under the top bar | "Masa coba habis 3 hari lagi. Pilih paket" |

**Urungkan** exists for: archiving a product, hiding a review, stopping a voucher, removing a product from a collection. Never for money, messages, bookings, stock that was already sold or an Owner console decision. What to undo is composed on the server and travels in the sealed notice (D-53), never as an open address.

## 6. States

| State | What it shows |
|---|---|
| Never used | Mascot, one sentence on what appears here, one button. Whole page or main list only |
| Nothing found | "Tidak ada pesanan dengan “budi”." and "Hapus pencarian" or "Cari di semua pesanan". No mascot |
| Nothing left to do | One line without a picture: "Beres. Tidak ada yang menunggu." |
| Empty part of a page | One quiet line, or the part is left out |
| Failed read | "Gagal dibaca. Ini bukan berarti 0." with "Coba lagi" and the request code |
| No access | What is missing and who can give it. No dead button |
| Not found | Page inside the shell, menu still there, link to the list |
| Loading | Nothing for 200 ms, then a grey shape of the coming page: list, form or dashboard. The header is never replaced |
| Sending | The pressed button is disabled and says "Menyimpan…". The rest stays usable |
| Not connected, not counted | A dash and the reason, never a zero |

A route that can answer "not found" or redirect has no `loading.tsx` above it, because a streamed page has already answered 200. None is left in the consoles (T-192): `Streamed` keeps the header and streams only the slow part under it.

## 7. Phone rules

- 320 px without sideways scrolling, except the tab line.
- Before the first row: title, tabs and one line with search and "Filter (2)". The first row of a list starts within 340 px at 390 wide.
- **One phone row** for every table (F-02), with named places:

  | | Left | Middle | Right |
  |---|---|---|---|
  | Line 1 | tick or photo | name (link) | menu |
  | Line 2 | | state and age | amount |
  | Line 3 | | at most one more fact, or the next step at full width | |

  112 px high at most, 160 px when the row carries a next step of 44 px at full width. Two controls never touch or cover each other. A column left out on the phone is on the detail page.
- Filters open as a sheet with "Tampilkan 24 pesanan". The bulk bar and the save bar stay above the system bar.
- Side panels are full width. The next step of a detail page is the first thing under the title.

## 8. Keyboard and focus

| Key | Where | Effect |
|---|---|---|
| Ctrl/⌘ K | Everywhere | Search: pages, records, single settings, "Terakhir dibuka", exact order number |
| Arrow up and down, Enter | Page with a list, nothing else open | Move the row, open it |
| J, K | Focus inside the list | Same as the arrows |
| X, Shift with a move or click | Focus inside the list | Tick, tick a range |
| Escape | Search field, bulk bar, menu, panel | Clear or close the nearest one |
| Arrow left and right | Chart, tabs | Previous and next day or tab |

- No single letter acts outside a list (WCAG 2.1.4). No key confirms, pays, approves or sends.
- The keys are listed under "Pintasan" in the account menu.
- Focus is a 2 px blue ring with 2 px distance, never covered by a sticky bar. After a panel or dialog closes, focus returns to the row that opened it.
- "Terakhir dibuka" keeps kind, number and address in the tab's session only. No buyer name, no phone number.

## 9. Words

| Rule | Write | Not |
|---|---|---|
| Verb first, name the thing | "Konfirmasi pesanan" | "Proses", "OK", "Submit" |
| Say what happened | "Pesanan #1024 dikonfirmasi." | "Berhasil!" |
| Say what to do | "Nomor WhatsApp kurang 2 angka." | "Input tidak valid" |
| Say the effect before the step | "Stok 3 barang kembali. Pembeli dapat email." | "Yakin?" |
| No blame, no apology chain | "Belum tersimpan. Coba lagi." | "Maaf, terjadi kesalahan pada sistem kami" |
| Honest about others' work | "Kurir belum kirim kabar sejak 20 Des." | "Paket bermasalah" |

- A sentence has about 90 characters at most (D-92). Warnings before an irreversible step, privacy, whose money it is, approvals and versioned terms keep their full meaning.
- Sentence case. No exclamation mark, no "silakan", no "berhasil".
- Time: "nunggu 2 hari" in queues; dates up to 7 days old may read "kemarin 14.20" in work lists. Money, audit and logs always print the exact date and WIB time.
- Money: `Rp 1.234.567`, never shortened in finance, a table or a dialog. An axis may say "1,2 jt".

**Money words, one meaning each**

| Word | Means |
|---|---|
| Nilai barang | Goods after discount, without shipping and fees |
| Tagihan | What the buyer pays in total |
| Dibayar pembeli | What buyers paid, by the day they paid it; COD at the courier included |
| Sudah masuk | The part of it that reached the store's own account. COD the courier still holds is never in it |
| COD ditagih kurir | Delivered COD: the courier took the cash and still has to pay it out to the store |
| COD sudah cair | COD the store marked as paid out by the courier; part of Sudah masuk |
| COD belum ditagih | COD orders the courier has not delivered yet, so nobody has the money |
| Belum dibayar | Transfer, QRIS or virtual account orders still waiting |
| Bersih toko | What is left for the store after shipping and fees |
| Harga modal | What one unit costs the store; empty = not known, never Rp 0. Owner of the store only |
| Margin kotor | Bersih toko minus the cost at the sale; only paid orders with every cost filled in |
| Harus dibayar | Commission that is ready and not recorded as paid, after open corrections. An open correction is named beside it |
| Sudah dibayar toko | Payment the store recorded; the affiliate has not confirmed it yet |

**One word per thing**

| Use | Instead of |
|---|---|
| Unduh | Ekspor, Download |
| Alamat link | Slug, handle |
| Terbit, Draf | Published, Live, Aktif (for a page) |
| Sembunyikan | Nonaktifkan (for a review or a page) |
| Halaman promo | Promo hub, `/promo` |
| Afiliator | Affiliate, partner |
| Penjual, staf, penyedia, toko online | Seller, operator, provider, storefront |
| Masa coba, masa gratis | Trial, comp |
| Log sistem | Log System |

Commission states have one name in all consoles: Belum siap dibayar, Siap dibayar, Sudah dibayar toko, Dikonfirmasi (in the portal "Sudah kamu terima"), Disengketakan, Batal. "Menunggu", "Dicatat bayar" and "Sudah diterima" written by hand on two portal pages go.

## 10. Technical limits

- The production policy blocks `style=` in server markup and `next/image`. A variable width is an SVG attribute or a class. It also blocks `blob:` and `data:` images and any frame of our own pages.
- The filter menus, the row menu and the dialogs of today need JavaScript. Each gets a plain form or link beside it (F-02, F-04, F-07).
- Reading, filtering, sorting, paging and saving work without JavaScript. Drag, live preview and keys are additions.
- WCAG 2.2 AA: text 4.5:1, controls and focus 3:1, target 24 px, dragging always has a button.
- A service change in this contract needs no migration. What needs one is an open question, not a hidden task.
- A change to approvals, payouts, refunds, billing, access or audit keeps its capability check, step-up, second person and audit row, and gets its own review and a mutation check as `AGENTS.md` asks.

## 11. Check a page against this

**Content**
- [ ] The first thing after the header is what the reader came to do.
- [ ] Every figure opens a list, and the totals are equal.
- [ ] No fact stands twice. No sentence repeats a title. No sentence is over 90 characters without a reason from section 9.
- [ ] Words are from section 9.

**Look**
- [ ] One filled button in the header, one per panel.
- [ ] No box in a panel, no icon beside a title, no colour without a state.
- [ ] A row has two lines at most, all rows of a table are equally high within 8 px.
- [ ] No bar for one value, and every bar has the base of its percentage.

**Work**
- [ ] Filter, sort, page and panel survive reload and the back button.
- [ ] After a step in a row, the reader is at the same row and sees the result.
- [ ] Typed text is not lost by leaving, closing or an error.
- [ ] Every state of section 6 that can happen has been seen in a browser.

**Reach**
- [ ] 320, 390, 768, 1366 and 1440 px without sideways scrolling, controls not overlapping.
- [ ] The whole task is done by keyboard, focus always visible.
- [ ] Reading and saving work without JavaScript.
- [ ] `node scripts/token-contrast.mjs` passes and axe finds nothing serious.

## 12. Pages: type and change

Work comes in two steps: the shared parts first (`F`), one after the other because several touch the same file, then five groups of pages. A group edits only its own pages and services: seller home and analytics (`A`), orders, shipping and customers (`O`), products, promotions and content (`P`), seller money, settings, team and affiliates (`M`), Owner console (`C`) with the Affiliate Portal (`G`). A file that more groups read (`orders/run.ts`, `orders/status.ts`, `seller/_run.ts`, `settings/actions.ts`, `media/image-picker.tsx`) keeps its exports. P1 is noticed every day or is wrong today, P2 saves clicks, P3 rounds off.

### Shared parts

| Item | Change |
|---|---|
| F-01 | Motion tokens, loading shape after 200 ms, notice with a button does not fade |
| F-02 | `SortHead` and `SortMenu` as shared parts, marked row, one phone row with named places, row menu order |
| F-03 | Row keys, Shift ranges and bulk bar as shared parts |
| F-04 | Filter that prints its value and is removed by itself, phone sheet, form without JavaScript; one date control. Live search, address and current tab in view exist |
| F-05 | Header with neighbours and "Lainnya" |
| F-06 | Leaving guard, save bar, file field, panel asks before discarding |
| F-07 | Reason and case fields only inside the step that needs them, also without JavaScript |
| F-08 | Empty, done, failed and not-found forms; three loading shapes, none above a route that can answer 404 |
| F-09 | Bars on the base of their percentage, funnel wording, "Lihat angka" beside the title, event marks |
| F-10 | Hover tint on linked figures, setting rows, disclosure with value, timeline, commission summary with the common labels |
| F-11 | Receding menu, order of the Owner console menu, "Terakhir dibuka", settings in search, "Pintasan" |
| F-12 | One label per state and code, four state groups |
| F-13 | Approval step, made from the three places that read the approved payload already; store and staff pickers |
| F-14 | Bill, age, source and voucher for orders, and a filter with the definition of the figures (no test order, none cancelled); sales and cover for products and stock; one rule for "habis" and one for "menipis" |
| F-15 | "Urungkan" and the store-wide line |

### Seller Admin

| Page | Type | Changes |
|---|---|---|
| `/seller` | Home | A-01, A-02, A-03, A-10 |
| `/seller/analytics` Ringkasan | Report | A-05, A-08, A-09 |
| ... Pengunjung | Report | A-04, A-08 |
| ... Produk | Report | A-06, A-08, A-10 |
| ... Pengiriman | Report | A-07, A-08, A-10 |
| ... Pelanggan, Promosi | Report | A-08, A-10 |
| `/seller/orders` list | List | O-01, O-02, O-03, O-04, O-17, O-18 |
| `/seller/orders` board | Queue | O-01, O-02, O-05 |
| `/seller/orders/[id]` | Detail | O-06, O-07, O-08 |
| `/seller/orders/new` | Editor | O-16 |
| `/seller/orders/ship` | Queue | O-09, O-18 |
| `/seller/orders/returns` | List | O-01, O-10 |
| `/seller/orders/print` | Print sheet | O-18 |
| `/seller/customers` | List | O-11, O-18 |
| `/seller/customers/[id]` | Detail | O-12, O-18 |
| `/seller/customers/carts` | List | O-18 |
| `/seller/customers/reviews` | Queue | O-13 |
| `/seller/shipping` | Settings | O-14 |
| `/seller/shipping/account` | Settings | O-15, O-18 |
| `/seller/search` (answers Ctrl/⌘ K) | Data route | O-01 |
| `/seller/products` | List | P-01, P-02, P-03, P-17, P-18 |
| `/seller/products/[id]` | Editor | P-04, P-05 |
| `/seller/products/new` | Editor | P-06 |
| `/seller/inventory` | List | P-02, P-03, P-07, P-08 |
| `/seller/collections`, `/new`, `/[id]` | List, editor | P-09, P-18 |
| `/seller/media` | List | P-18 |
| `/seller/promotions` | List | P-10, P-17 |
| `/seller/promotions/flash-sales` | List | P-11 |
| `/seller/promotions/hub` | Editor | P-12, P-18 |
| `/seller/marketing` | Settings | P-13 |
| `/seller/channels` | Settings | P-18 |
| `/seller/landing-pages`, `/new`, `/[id]`, preview | List, editor | P-14, P-18 |
| `/seller/pages`, `/new`, `/[id]` | List, editor | P-15, P-18 |
| `/seller/theme`, `/seller/settings/preview` | Editor | P-16, P-18 |
| `/seller/navigation` | Editor | P-18 |
| `/seller/finance` | Report | M-01, M-02 |
| `/seller/finance/income` | List | M-02, M-03, M-11 |
| `/seller/payments` | Settings | M-04, M-11 |
| `/seller/payments/transactions` | List | M-10 |
| `/seller/billing`, invoices, export | Detail | M-05, M-11 |
| `/seller/affiliates` | List | M-06, M-07 |
| `/seller/affiliates/[affiliateId]` | Detail | M-08 |
| `/seller/settings` | Settings | M-09, M-11 |
| `/seller/members`, `/privacy`, `/plugins`, `/help` | Settings, reading | M-11 |

### Owner console

| Page | Type | Changes |
|---|---|---|
| `/admin` | Home | C-01, C-02, C-03, C-28 |
| `/admin/stores` | List | C-04, C-28 |
| `/admin/stores/new` | Editor | C-28 |
| `/admin/stores/[id]`, `/ledger` | Detail | C-05, C-06, C-28 |
| `/admin/stores/[id]/verification` | Queue | C-07 |
| `/admin/accounts`, `/[kind]/[id]` | Detail | C-06, C-07, C-28 |
| `/admin/affiliates`, `/[id]`, `/arrears` | List, detail | C-06, C-08, C-28 |
| `/admin/billing` | List | C-09, C-10 |
| `/admin/billing/invoices/[id]` | Detail | C-11 |
| `/admin/payouts`, `/[kind]/[id]` | Queue, detail | C-12 |
| `/admin/money`, `/anomalies` | Report | C-13, C-28 |
| `/admin/money/cod-reconciliation`, `/[batchId]` | Queue | C-14 |
| `/admin/risk` | Queue | C-15, C-28 |
| `/admin/shipping` | Settings | C-16, C-28 |
| `/admin/ops` | Report | C-17, C-28 |
| `/admin/issues`, `/[id]` | Queue | C-18 |
| `/admin/logs`, `/[id]` | List | C-19 |
| `/admin/audit`, `/[id]` | List | C-20 |
| `/admin/cases`, `/[id]` | Queue, detail | C-21, C-22 |
| `/admin/approvals` | Queue | C-23 |
| `/admin/staff`, `/[id]` | List, detail | C-24, C-06 |
| `/admin/staff/access-reviews` | Queue | C-25 |
| `/admin/staff/break-glass` | Detail | C-26 |
| `/admin/settings`, `/providers` | Settings | C-27 |

### Affiliate Portal

| Page | Type | Changes |
|---|---|---|
| `/affiliate` | Home | G-01, G-02, G-03, G-04, G-07 |
| `/affiliate/commissions` | List | G-01, G-04 |
| `/affiliate/links` | List | G-05, G-07 |
| `/affiliate/profile` | Settings | G-06, G-07 |
| `/affiliate/login`, `/recovery`, `/apply`, `/join` | Form | G-07 |

### Limits the main pages must reach

| Page | Now | Target |
|---|---|---|
| `/seller` at 1440 wide, main demo store | 2,633 px, 12 panels after the queue | 1,700 px, 5 regions after the awning |
| `/seller` at 390 wide | 4,768 px | 2,700 px |
| `/seller/orders` first row at 390 wide | about 420 px down | 340 px |
| `/admin/shipping` at 1440 / 390 | 3,741 / 8,125 px | 1,400 / 2,800 px per tab |
| `/admin/staff/access-reviews` | 188 forms | One form per staff member |

## 13. Agreement with the owner's decisions

| Decision | This contract follows | It refines |
|---|---|---|
| D-88 | Work in the list, side panel with its own address, full menu, Ctrl/⌘ K, native checkbox and switch | Item 3: a click outside still never discards; now Escape, the X and the back button ask first when something was typed. **Changes documented behaviour of `SidePanel`; record it as a new decision with F-06.** Its item 4 on title icons stays replaced by D-94 |
| D-91 | 25 rows with a total for work, a cursor for history, first rows on homes, nothing cut silently | Cursor lists get one second order, "Terlama dulu", which reads the same cursor backwards. Column sorting is for numbered lists only. Cases stay a cursor list; the cursor follows the due time, then the number. A sum over a cursor list needs a period |
| D-92 | Tinted page, white panels one level deep, awning on homes, figures as controls, list and board, badge as menu, short text | The seller home keeps all of it with fewer panels: funnel, sources and delivery stay complete in Analitik, one link away. Item 2 (work as tiles) stays, empty queues are left out |
| D-94 | One accent, no icon beside a title, soft chip with a dot, "Buat" in the bar, keys inside the list only, mascot only on an empty list | Item 4: a bar also needs the same base as the percentage beside it. Item 6: Shift ticks a range |
| D-96 | "Kunjungan", never "pengunjung unik"; `order.source` for reading only; unknown is a dash | A day keeps opening the same page by the hour. A source links to its orders. A rate needs 20 views (`VIEWED_NOT_SOLD_MIN`). No source per product, because it is not counted |

Also kept: D-74 (only what the code supports), D-98 and D-99 (what may run in bulk and how many), D-101 (who may export), D-102 (what an affiliate may see). `/seller/affiliates` opens on the affiliates and its settings get `?tab=program`; old links to the other tabs keep working.

## 14. Audit findings that are not carried out

Every other finding of the audit of 2026-12-23 is in an item above. Those of low weight are gathered per group in A-10, O-18, P-18, M-11, C-28 and G-07, so none is left to chance.

| Finding | Weight | Decision | Reason |
|---|---|---|---|
| Returns cannot say why a parcel was lost | Medium | Half: courier, date and value are in O-10. A reason category is not | No column holds a reason category; it needs a migration |
| Commission rows in the portal lead nowhere | Medium | Half: payment, state and dates open in a panel (G-04). Product and link are not shown | The rows come from a database function that does not return them. Changing it is a migration, and what an affiliate sees is an owner decision (D-102) |
| Stock history shows no old and new number | Medium | Half: signed change, reason, person and the result right after saving (P-08) | `stock_adjustment` holds only the change and a sale writes no row; old and new need a migration |
| Products without a photo look alike | Low | Half: "Tambah foto" in the row menu (P-18). The illustration stays | The owner chose it (D-92 item 7) |
| Customer list has few actions: export | Medium | Rejected for now; the open bill and sorting are in O-11 | A file with buyers' names and numbers needs a decision under the privacy rules first |
| Finished states should be quieter in lists | Benchmark | Rejected for now | The owner chose the hue of "Selesai" |
| Saved views, internal note on an order, own notes and targets on charts | Benchmark | Rejected for now | Each needs a table |
| Weekly steps in long trends | Benchmark | Rejected | A day is what a seller acts on; up to 30 days a daily line is readable |
| Drag to zoom, peek, display menu, own dashboard, dark sidebar, solid status cells | Benchmark | Rejected | Reasons in [benchmark/README.md](benchmark/README.md) |
