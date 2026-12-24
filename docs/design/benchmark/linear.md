# Benchmark: Linear

Seen 2026-12-23. Public pages, changelog and documentation from 2024-03 to 2026-12, plus the product mock on the public home page. The signed-in app was not opened.
Links and our own words only: no screenshot and no copied text is stored here. Choices are summed up in [README.md](README.md) and become rules in [ADMIN-UI.md](../ADMIN-UI.md).

## What its admin does well

Linear keeps one screen shape everywhere: the same header anatomy, the same row, the same keys. Navigation fades once you have arrived, so the work is the strongest thing on the page.
Its lists answer questions without being left: filter, group, change a property and move on. Age in a status is shown, so waiting work is visible before anyone complains.

## Patterns

| # | Pattern | What they do | Why it works | What we take, and where |
|---|---|---|---|---|
| 1 | Navigation recedes | Inactive rows and icons are muted; only the current row has full contrast | The eye goes to the page, not to the menu | **Adopt.** `console-nav.tsx`, inactive text at 4.5:1 or more |
| 2 | Structure felt, not seen | Separators removed or softened, spacing does the grouping | Less to read around the data | **Adopt.** One hairline between rows, none between sections (D-88, D-92) |
| 3 | One header anatomy | Title and action, then views, then filter left and display right | Learned once, used on every page | **Adopt.** The list anatomy of all three consoles |
| 4 | Fewer, smaller, plain icons | Coloured icon tiles were taken out | Icons stop competing with status | **Adopt.** Confirms D-94 |
| 5 | One strong text per row | Identity left, state beside it, meta quiet on the right | A row is scanned in one pass | **Adapt.** Two lines at most, no property pills |
| 6 | Group header with a count | The header stays in view and says how many | The place in a long list is never lost | **Adapt.** Day header sticks on `/seller/orders`; the count appears only when the whole day is loaded |
| 7 | Filter as a chip | A chip states field and value and is removed by itself | One filter goes without losing the others | **Adapt.** "Kurir: JNE" with its own remove button; no operators, no AND/OR |
| 8 | Filters in the address | The view is a link | Shareable, survives reload | **Adopt.** Already ours (D-88) |
| 9 | Calendar-day filters | Today, yesterday, ranges | Matches how people recall work | **Adopt.** Hari ini, Kemarin, 7 hari, 30 hari, own dates, always WIB |
| 10 | One display menu | Sorting, grouping and fields in one place | The toolbar stays short | **Skip.** Our lists have at most six columns; sorting sits in the column head |
| 11 | List and board share data | Same filters and actions in both | Switching view costs nothing | **Adapt.** `/seller/orders`: same filter, same card actions, age on the card |
| 12 | Peek without leaving | Space opens a preview | Quick check, place kept | **Skip** ([custom views](https://linear.app/docs/custom-views)). One next step per row plus Sebelumnya/Berikutnya on the detail covers it; a third way to see an order is one too many |
| 13 | Keyboard on rows | Move, select, extend a selection, clear it ([selecting](https://linear.app/docs/creating-issues)) | Fast repeated work | **Adapt.** One shared hook with Shift ranges, only inside a list (D-94) |
| 14 | Actions on a selection | Several selected rows are changed together; where the bar stands is not described on a page we read | One step instead of twenty | **Adopt.** The bar itself follows monday.com's [batch actions](monday.md): one shared bar, four actions at most, never for approvals or payouts |
| 15 | Row menu changes a property | A property is changed from the row's own menu | No detour through a form | **Adapt.** Status of orders, products, vouchers and cases |
| 16 | Command menu knows the place | Recent items, exact identifiers | The next jump is usually a recent one | **Adapt.** "Terakhir dibuka" and exact order number in Ctrl/⌘ K |
| 17 | Search inside a list | A temporary filter, Escape clears it | Cheap to try | **Adopt.** Escape clears the toolbar search |
| 18 | Time in status | Age in the current state | Late work shows itself | **Adapt.** "nunggu 2 hari" and "Terlama dulu", read from the status history, not from the order date |
| 19 | Triage | Facts and few decisions, then the next item | Throughput without thinking about navigation | **Adapt.** Order detail and cases go to the next item in the same filter |
| 20 | Priority inbox | What needs you first, news after | No hunting | **Adapt.** "Perlu dikerjakan" first on every home; no notification centre |
| 21 | Record page with a properties column | Content left, facts right | Both are visible while deciding | **Adapt.** Next step, items and history left; Pembeli, Pembayaran, Rincian biaya right |
| 22 | Chart and table as one instrument | A part of the chart leads to its rows | A figure can be checked | **Adapt.** Every bar, point and total links to a list with the same filter |
| 23 | One filter for the whole dashboard | A filter applies to every chart; the data can be refreshed | Nobody argues about two numbers | **Adapt.** One period control per page. The line "Sampai pukul 14.20 WIB" is our own rule, not theirs |
| 24 | Settings as rows | Label left, control right, current state visible | Read without opening | **Adapt.** `SettingRow` in our settings pages |
| 25 | Audit list | Who, what, when | An answer in one line | **Adapt.** `/admin/audit`: Waktu, Aktor, Tindakan, Hasil |
| 26 | Undo | A time-limited way back | Fewer confirmation dialogs | **Adapt.** "Urungkan" only for steps without an outside effect |
| 27 | Saved views, favourites | Personal filters in the menu | Pays off for large teams | **Skip.** Needs a table; fixed tabs answer today's questions |

## Numbers

| What | Value | Source | Ours |
|---|---|---|---|
| Sidebar row / text | 28 px / 13 on 16 | Measured on the home-page mock at 1440 | 32 px / 14, 44 px below 64rem |
| Sidebar width | 240 px | Same mock | 256 px |
| Header bar | 48 px | Same mock | 64 px blue bar, 56 px below 64rem (D-94) |
| View tabs | 28 px, 12 px text | Same mock | 36 px, 14 px text |
| Title / section / text | 24 on 32 / 19 on 24 / 15 on 24 | Same mock | 24 on 32 / 16 on 24 / 14 on 20 |
| Theme inputs | 3 instead of 98 variables | [Redesign article](https://linear.app/now/how-we-redesigned-the-linear-ui) | One accent, fixed tokens |
| Restore window / audit window | 30 days / 90 days | [Delete and archive](https://linear.app/docs/delete-archive-issues), [audit log](https://linear.app/docs/audit-log) | No restore bin; audit window is ours |

The mock is marketing material. It shows proportions, not the app's real sizes.

## What we do not take, and why

- Dark chrome, violet, themes and 13 px text: our users read money on phones in daylight; the owner chose the blue bar.
- Single-letter shortcuts for the whole page and number keys: WCAG 2.1.4, and a stray key must never touch money (D-94).
- Snooze, AND/OR filters, view builders: more concepts than a shop owner needs.
- Automatic closing: an order never changes state because nobody looked.
- Right-click or hover as the only way: does not exist on a phone.
- A count on a half-loaded group: it would be a wrong number.

## Sources (all seen 2026-12-23)

- Articles: [behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh), [how we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui), [home page](https://linear.app/)
- Changelog: [UI refresh 2026-03-12](https://linear.app/changelog/2026-03-12-ui-refresh), [new UI 2024-03-20](https://linear.app/changelog/2024-03-20-new-linear-ui), [personalised sidebar](https://linear.app/changelog/2024-12-18-personalized-sidebar), [time in status](https://linear.app/changelog/2026-01-29-time-in-status), [priority inbox](https://linear.app/changelog/2026-09-03-priority-inbox), [initiative properties](https://linear.app/changelog/2026-07-02-initiative-properties), [issue view layout](https://linear.app/changelog/2021-06-03-issue-view-layout), [menus and view options](https://linear.app/changelog/2020-08-26-better-menus-and-view-options)
- Documentation: [display options](https://linear.app/docs/display-options), [filters](https://linear.app/docs/filters), [board](https://linear.app/docs/board-layout), [custom views](https://linear.app/docs/custom-views), [inbox](https://linear.app/docs/inbox), [triage](https://linear.app/docs/triage), [search](https://linear.app/docs/search), [insights](https://linear.app/docs/insights), [dashboards](https://linear.app/docs/dashboards), [customer requests](https://linear.app/docs/customer-requests), [preferences](https://linear.app/docs/account-preferences), [favourites](https://linear.app/docs/favorites), [selecting issues](https://linear.app/docs/creating-issues)

## Not verified

- The signed-in app: real row height, radii, motion, command menu, bulk bar, undo and settings.
- The sizes measured on the home-page mock were taken once and not measured again in the check of this page.
- Light mode, the phone web app and the videos.
- Pictures in the documentation are of different ages and may not match the current interface.
