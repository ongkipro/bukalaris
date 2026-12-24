# Benchmark of four admin products

Seen 2026-12-23: [Linear](linear.md), [Vercel](vercel.md), [Shopify](shopify.md), [monday.com](monday.md).
This page makes one choice per area. The rules that follow from it are in [ADMIN-UI.md](../ADMIN-UI.md), which wins where the two differ.

## How to read it

- The four were read from public material. **No signed-in product was opened**, so each page ends with what was not verified.
- Links and our own words only. Screenshots and texts of others do not enter this repository.
- Every link was requested on the day; none is dead. monday.com's help centre, npm and two Shopify help pages refuse a script (18 links), so those open in a browser only.
- The claims were then compared with their sources by a second reader. What a source does not say is marked as our own rule or stands under "Not verified". Measured sizes were not measured again.
- A pattern is taken for what it does for a shop owner, never for its look. The look is decided: blue top bar, shop awning, tinted page, white panels one level deep, one accent (D-92, D-94).
- Order of preference when they disagree (D-94): Linear for order, Vercel for figures and states, Shopify for commerce, monday.com for working inside a table and for status hues.

## One choice per area

| Area | Linear | Vercel | Shopify | monday.com | Bukalaris takes | Reason |
|---|---|---|---|---|---|---|
| Navigation | Muted rows, one strong current row | Sidebar with search over pages, records, settings | Black sidebar | Workspace tree | **Linear.** The full menu stays, inactive rows are muted, the current row is blue | The page must be stronger than the menu; a complete menu is a rule (D-88) |
| Home | Inbox by priority | Panels that lead to reports | Tasks, then figures | Widgets to arrange | **Shopify.** Work that waits, recent orders beside money, one trend, one attention list | A shop owner opens it to act. Analysis has its own page |
| Lists | One row anatomy, sticky groups | Dense and quiet, sortable heads | Row is a link, the rest in a menu | Cells to edit, totals below | **Vercel's quiet table**, with one visible next step on orders | Fewest marks around the data; sorting on the server keeps D-91 |
| Totals | Count per group | Usage total above | Report total above | Sum at the foot | **monday.com.** "Total filter ini" at the foot of money lists, on history inside a period | The next question after a filter is "how much" |
| Filters | Field, operator, value | Removable chips | One bar with search and views | Values with counts | **Shopify's one bar with Vercel's chips:** search, two or three filters, each with field, value and remove | No operators to learn, nothing hidden; state in the address |
| Detail | Content and a properties column | Evidence with a timeline | Work left, facts right | Panel beside the board | **Shopify.** Next step, items, history left; buyer, payment, cost right | It is the same object: an order with money and a parcel |
| Moving through a queue | Triage goes to the next | none | Previous and next (not confirmed) | none | **Linear's idea as two plain links** that follow the filter | Works without JavaScript and on a phone |
| Forms | Properties in place | One area, one save | Save bar after a change | Edit in the cell | **Shopify's save bar** for editors and settings; cells to edit only for price and stock | One way to save per page; the two fields changed daily get the short way |
| Status | Small coloured glyph | Dot and word | Badges per axis | Solid cell | **Our chip (D-94) with Shopify's two axes:** order step as a chip, payment as text | Readable at 4.5:1 and never says "paid" for a delivered COD parcel |
| Charts | Insight with its table | Metric tabs on one trend, running day dashed | One comparison, marked events | Battery, chart opens rows | **Vercel.** `TrendChart` everywhere, `ShareBar` for a whole in parts; every part opens its rows | One shape learned once; no figure without evidence |
| Bulk | Ranges by keyboard | Few bulk actions | Exact scope | Bar at the bottom with count and X, value for all | **monday.com's bar with Shopify's scope and Linear's ranges.** Naming the failed rows is our own rule | Bulk is where a small mistake becomes large |
| Keyboard | Everything has a key | Search and few keys | Letter sequences | Shortcut list | **Linear inside a list only,** Ctrl/⌘ K everywhere, one "Pintasan" list | WCAG 2.1.4 and D-94 |
| States | Quiet | Written rules per state | Messages in place | Messages by reach | **Vercel.** Never used, nothing found, done, failed; skeleton after 200 ms | The only one that defines the difference |
| Danger and undo | Restore for a time | Dialog names the result; undo in a message | Dialog names the result | Undo button for a minute | **Vercel's dialog** for steps with an effect outside, **its undo in the message** for the rest | A dialog for everything is not read any more |
| Phone | App of its own | Bottom bar | Stacked labelled rows | App of its own | **Shopify.** One phone row with named places, one "Filter" sheet | Most sellers work on a phone; a table that scrolls sideways hides the amount |
| Type and density | 13 px | 14 px, rows 40 | 13 px, rows 32 | 14 px, rows 40 | **Vercel's 14 on 20** with rows of 52 px, 44 px targets on phones | 12 px is the floor; a row holds a photo or a chip |
| Motion | Short | 200 to 300 ms | Short | 70 to 150 ms for work | **monday.com's two speeds:** 100 ms for a press, 200 ms for a panel | Feedback, not a show; none with reduced motion |
| Copy | Terse | Verb and object, no blame | Plain, one word per thing | Friendly | **Shopify,** in everyday Indonesian with "kamu" | Same reader. Longest sentence about 90 characters (D-92) |

## Left out on purpose

| Pattern | Seen at | Why not |
|---|---|---|
| Saved views per person | Linear, Shopify, monday.com | Needs a table and a settings page; fixed tabs cover today's questions. Open question for the owner |
| Arranging one's own dashboard | Shopify, monday.com | Support and training get harder when each home is different |
| Peek, display menu | Linear | A third way to see an order; six columns need no menu |
| Dark sidebar, black buttons, solid status cells | Shopify, Vercel, monday.com | Against the owner's look; solid cells fail contrast |
| Letter shortcuts for the page | Linear, Shopify | WCAG 2.1.4 |
| Assistants, celebration, pictures as decoration | Shopify, monday.com | Rejected by the owner (D-94) |
| Notification centre | Linear, monday.com | The queue on the home page is the list of what is new; a second list would disagree with it |

## What the four agree on

1. A figure leads to its rows.
2. The filter is visible and removable.
3. One main action per region.
4. The place in a list survives opening a row.
5. The message says what happened and what comes next.
6. Colour is for state.
