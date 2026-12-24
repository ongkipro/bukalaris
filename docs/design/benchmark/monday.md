# Benchmark: monday.com

Seen 2026-12-23. Public help centre, engineering article and the open-source Vibe design system. The signed-in product was not opened.
Links and our own words only. Choices are summed up in [README.md](README.md) and become rules in [ADMIN-UI.md](../ADMIN-UI.md).

## What its admin does well

monday.com makes a table a place to work: a value changes in its cell, several rows change together, the foot of the table adds up, and every change leaves old and new behind.
Its state colours are recognised at a glance, which is why our status hues come from it (D-75, D-94).

## Patterns

| # | Pattern | What they do | Why it works | What we take, and where |
|---|---|---|---|---|
| 1 | [Column summary](https://support.monday.com/hc/en-us/articles/115005466609-The-basics-of-columns) at the foot | Sum, count or spread per group | The question after the list is "how much" | **Adopt.** `TableFooter` "Total filter ini", computed over the whole filter; on a growing list only inside the chosen period |
| 2 | Groups by due time | Past dates, today, this week, next week, later | Order of work without sorting | **Adapt.** `/admin/cases` "Lewat tenggat", from the real due time only |
| 3 | Batch bar at the bottom | Count, named actions, an X | The scope is clear | **Adopt.** The shared bulk bar; an action that does not fit says why |
| 4 | Change one cell for all selected | One value spreads over the selection | Saves many clicks | **Adapt.** "Ubah 12 varian" in the side panel, with before and after, never silently |
| 5 | Undo for a short time | A button at the top for one minute; not for a changed column value | No confirmation needed first | **Adapt.** "Urungkan" inside our notice, as a real button that does not fade. The place in the message is ours; the [toast](https://vercel.com/geist/toast) of Vercel has it too |
| 6 | [Item panel](https://support.monday.com/hc/en-us/articles/360017143959-The-Item-Card) beside the list | The row stays marked | The place is never lost | **Adapt.** The edited row is marked; focus returns to it. An order stays a page |
| 7 | Hide empty fields | A detail shows what exists | Less to read | **Adopt.** Except a meaningful absence: "Resi belum ada" |
| 8 | Activity with old and new value | Time, person, field, before, after | A dispute is settled by reading | **Adapt.** `/admin/audit/[id]` and product history. The stock history stores the change and the reason only |
| 9 | Quick filter with counts | Values with how many rows each has | No click that ends in nothing | **Adapt.** Optional counts in `ListToolbar`; on a phone one "Filter (2)" button |
| 10 | No result explains the scope | Says where it looked | The way out is offered | **Adopt.** "Cari di semua pesanan" and "Hapus pencarian" |
| 11 | Saved views | Tabs a team makes itself | Useful for free-form boards | **Skip.** Our lists have a fixed subject |
| 12 | Board with many stages | An overview above the board jumps to a stage; empty groups can be hidden | Six columns do not fit | **Adapt.** `/seller/orders` board: "Baru 8, Diproses 3" as jump links under 64rem; using it for phones is ours |
| 13 | Battery | One bar split by state | How far along, in one line | **Adapt.** `ShareBar` on COD batches, subscriptions and commissions |
| 14 | A chart point opens its rows | On a board's [data over time](https://support.monday.com/hc/en-us/articles/38160284476050-The-Data-Over-Time-Widget) chart a point lists its items | Figures get trusted | **Adopt.** Every chart part links to a filtered list |
| 15 | Fold a group with its summary | Closed, but not silent | Long settings stay short | **Adopt.** `Disclosure` shows its value: "6 kurir nyala, COD di 3" |
| 16 | Edit in place | The cell is the field | A price takes two clicks | **Adapt.** Price and stock on `/seller/products`, stock on `/seller/inventory`; Enter saves, Escape restores |
| 17 | One list of shortcuts | All keys in one place | They get used | **Adapt.** "Pintasan" in the account menu; no "?" key |
| 18 | Named states | Grey is not set; "done" is defined once | One meaning per colour | **Adopt.** Four state groups in `lib/status.ts`: menunggu, berjalan, selesai, gagal |
| 19 | Description behind a label | What the state means | New staff choose right | **Adapt.** A quiet line in the status menu: "Dikirim: pembeli dapat resi" |
| 20 | Productive motion | 70 to 150 ms for work, longer only for entrance | Feedback without waiting | **Adopt.** Two durations, 100 and 200 ms |
| 21 | Messages by reach | Field, area, page, passing note | Nothing shouts without need | **Adopt.** The message table of the contract |
| 22 | First-step pointers | Bubbles over the page | They cover the work | **Skip.** The setup list on the home page leads to the real place |
| 23 | Solid status cells and coloured groups | A field full of colour | Recognised far away | **Skip.** White on the green measures 2.21:1 and on the orange 1.90:1; D-94 keeps the soft chip |
| 24 | Dashboard of draggable widgets | Every team builds its own | The same page is then different for everyone | **Skip.** Fixed pages answer fixed questions |

## Numbers

| What | Value | Source | Ours |
|---|---|---|---|
| Table row | 32, 40, 48 px; cell 9 by 16 | [Vibe table](https://github.com/mondaycom/vibe/tree/master/packages/docs/src/pages) | 52 px; cell 8 by 12 |
| Text | 16 on 22, 14 on 20, 12 on 16 | [@vibe/style 4.4.0](https://www.npmjs.com/package/@vibe/style) | 14 on 20, 12 on 16 |
| Headings | 32 on 40, 24 on 30, 18 on 24 | Same | 24 on 32, 16 on 24 |
| Motion, work | 70, 100, 150 ms | [Vibe motion page](https://github.com/mondaycom/vibe/tree/master/packages/docs/src/pages) | 100 ms |
| Motion, entrance | 250, 400 ms | Same | 200 ms |
| Primary blue | #0073ea: 4.53:1 on white, 4.23:1 on its grey page | Computed from the published tokens | #0068d6, passes on the tinted page |
| Control border | #c3c6d4: 1.70:1 | Computed | #7f8299 for fields, 3:1 or more |
| Undo | 1 minute, some steps 7 days; bin 30 days | [Undo help](https://support.monday.com/hc/en-us/articles/360011810600-How-to-undo-something) | Until the next page |

## What we do not take, and why

- Solid status slabs, a colour per group, cell grid lines, centred values: the owner rejected this look, and it fails contrast.
- Icons before every value, reactions, celebration: noise in a tool for money.
- Free statuses: an order has a state machine, not labels.
- A change that spreads over a selection without showing before and after.
- Undo for steps with an outside effect: a sent message or a booked parcel cannot be called back.
- A filter that hides a new row without a word: after adding, our list says so and offers "Tampilkan".
- "?" as a page-wide key: WCAG 2.1.4.

## Sources (all seen 2026-12-23)

- Help centre: [batch actions](https://support.monday.com/hc/en-us/articles/115005335049-Batch-Actions), [status column](https://support.monday.com/hc/en-us/articles/360001269685-The-Status-Column), [item page](https://support.monday.com/hc/en-us/articles/41302171908242-The-Item-Page), [activity log](https://support.monday.com/hc/en-us/articles/115005310745-The-Activity-Log), [undo](https://support.monday.com/hc/en-us/articles/360011810600-How-to-undo-something), [board filters](https://support.monday.com/hc/en-us/articles/360003624660-The-Board-Filters), [views](https://support.monday.com/hc/en-us/articles/360001267945-The-board-views), [groups](https://support.monday.com/hc/en-us/articles/360011472320-The-basics-of-groups), [Kanban](https://support.monday.com/hc/en-us/articles/360000661379-The-Kanban-View), [my work](https://support.monday.com/hc/en-us/articles/360019300579-My-Work), [dashboards](https://support.monday.com/hc/en-us/articles/360002187819-The-Dashboards), [battery](https://support.monday.com/hc/en-us/articles/360002159360-The-Battery-Widget), [shortcuts](https://support.monday.com/hc/en-us/articles/115005339905-monday-com-Shortcuts), [screen readers](https://support.monday.com/hc/en-us/articles/33660661840530-Using-monday-com-boards-with-screen-readers)
- Engineering: [board accessibility without a rewrite](https://engineering.monday.com/how-we-fixed-monday-coms-board-a11y-without-a-table-rewrite/)
- Vibe: [documentation pages](https://github.com/mondaycom/vibe/tree/master/packages/docs/src/pages) (motion, table, skeleton, toast, attention box, alert banner, editable text, writing handbook), [table stories](https://vibe.monday.com/iframe.html?viewMode=docs&id=components-table--docs), [@vibe/style](https://www.npmjs.com/package/@vibe/style) 4.4.0, [@vibe/core](https://www.npmjs.com/package/@vibe/core) 4.5.56

## Not verified

- The signed-in product, including the real height of a board row and any timing of its motion.
- Phone screens, the Kanban bar and label descriptions are known from help text only.
- The engineering article was read as a summary.
