# Benchmark: Vercel

Seen 2026-12-23. Public documentation, changelog, the Geist design system and the published interface guidelines. The signed-in dashboard was not opened.
Links and our own words only. Choices are summed up in [README.md](README.md) and become rules in [ADMIN-UI.md](../ADMIN-UI.md).

## What its admin does well

Vercel ties figures to evidence. A metric is a tab on one chart, a breakdown row is a filter, and a spike leads to the logs behind it.
Its written guidelines are the most concrete of the four on states: when to show loading, how to word an error, how to name a confirmation.

## Patterns

| # | Pattern | What they do | Why it works | What we take, and where |
|---|---|---|---|---|
| 1 | Metric tabs on one chart | The figure is the switch; the running period is dashed | One chart answers several questions, unfinished data is honest | **Adopt.** `TrendChart` is the only trend shape in all three consoles; `/admin` drops its own copy |
| 2 | A breakdown row filters | Clicking a source narrows the page | The next question is one click away | **Adapt.** A source on Pengunjung opens the orders of that source |
| 3 | Zoom by dragging | Select a range on the chart | Good for incident hunting | **Skip.** A day on the chart is already a link; a day is the smallest unit a seller acts on |
| 4 | Volume strip above logs | A small time chart over the list | Shows when it started before reading a row | **Adopt.** `/admin/logs`, 48 px high, each bar sets the time range |
| 5 | Removable filter chips | Every active filter is visible | Nothing is filtered in secret | **Adapt.** Logs, audit and issues move to `ListToolbar` |
| 6 | Status filter shows its choice while closed | The state is readable without opening | One step less | **Adopt.** The closed filter prints field and value |
| 7 | Dense list, grouped facts | Status with time, name with context | More rows without more columns | **Adapt.** Two lines per row, 52 px or more, never a third line |
| 8 | Quiet table | Rows 40 px, numbers right, dash for unknown, sortable head, hover tint, no stripes | The data is the only pattern | **Adopt.** `ui/table.tsx`; rows stay 52 px because ours hold a chip or a photo |
| 9 | Bar inside a number cell | A light bar behind the sorted value | Comparison without a chart | **Adapt.** Only the sorted column of an analytics table, two rows or more (D-94 item 4) |
| 10 | Work grouped by needed action | Projects are grouped by what has to be done about them | Tells where to start | **Adapt.** `/admin` home and `/admin/risk` |
| 11 | Preview panel leads to the report | A small panel with one link | A home page stays short | **Adopt.** One text link per home panel, same period, same total |
| 12 | Cost by a chosen axis | The total stays, the split changes | One page instead of three | **Adapt.** `/seller/finance`: per hari, cara bayar, kurir |
| 13 | Same page after switching context | Changing project keeps the page | No lost place | **Adapt.** `StoreSwitcher` keeps a list page, drops a record page |
| 14 | Search holds settings too | One field for pages, records, settings | Nobody learns the menu tree | **Adapt.** Single settings as entries in Ctrl/⌘ K |
| 15 | Empty by reason | Never used, nothing found, nothing left to do, failed | Each needs another next step | **Adopt.** Four forms in `EmptyState` and `Nothing` |
| 16 | Loading without flicker | Wait briefly, then keep the skeleton a moment; same shape as the content | Fast pages do not blink | **Adapt.** Fade in after 200 ms, three shapes: list, form, dashboard |
| 17 | Feedback where it belongs | Field, area, page or toast, by reach | The message is found where the eye is | **Adopt.** The message table of the contract |
| 18 | Confirmation names act and result | The button repeats the verb of the title | No guess about "OK" | **Adapt.** "Batalkan pesanan", never "Ya". Their title is a statement, ours asks ("Batalkan pesanan?") because a question is the common form in Indonesian |
| 19 | Row menu grammar | Open, change, copy, line, dangerous; "…" when a dialog follows | The place of an action is predictable | **Adopt.** All row menus |
| 20 | Timeline beside evidence | Events next to the graph that shows them | Cause and effect together | **Adapt.** One timeline on orders and cases |
| 21 | Activity as sentences | Who did what to what | Read, not decoded | **Adapt.** `/admin/audit`: "Rina menangguhkan toko Melati"; entries are never merged into one record |
| 22 | Relative time while fresh | "3 h ago", later a date | Recent work feels recent | **Adapt.** Queues only, up to 7 days as in the design system (the dashboard changelog says three); money, audit and logs always show the exact WIB time |
| 23 | Snapshots shared by link | A chart as a public page | Useful between companies | **Skip.** Turnover must not leave the console by a link |
| 24 | Black and grey look, floating bottom bar | Hairline boxes, black buttons | Their brand | **Skip.** Ours is the blue accent on a tinted page |

## Numbers

| What | Value | Source | Ours |
|---|---|---|---|
| Table row / head | 40 / 36 px, 14 on 20 | [Geist table](https://vercel.com/geist/table) | 52 / 40 px, 14 on 20 |
| Buttons and inputs | 32, 36, 40 px | [Button](https://vercel.com/geist/button), [input](https://vercel.com/geist/input) | 32, 36, 40 px; 44 px on phones |
| Headings | 32 on 40, 24 on 32, 20 on 26, 16 on 24, 14 on 20 | [Typography](https://vercel.com/geist/typography) | 24 on 32, 16 on 24, 14 on 20 |
| Popover / overlay | 0.2 s / 0.3 s | The stylesheet published with [Geist](https://vercel.com/geist/modal), read as code, not stated as a rule | 100 ms / 200 ms |
| Loading | Show after 150 to 300 ms, keep 300 to 500 ms | [Guidelines](https://vercel.com/design/guidelines) | Show after 200 ms |
| Pointer target | 24 px, 44 px on phones; phone input text 16 px or more | [Guidelines](https://vercel.com/design/guidelines) | Same |
| Undo window | 5 to 10 s | [Toast](https://vercel.com/geist/toast) | Stays until the next page |
| Tabs at once | 5 to 7, 3 to 4 on phones | [Tabs](https://vercel.com/geist/tabs) | 7, scrolling on phones |
| Rows before "show more" | 5 to 10 | [Show more](https://vercel.com/geist/show-more) | 5 on home pages |

## What we do not take, and why

- Outlined panels and black buttons: against D-92 and D-94.
- A search that guesses filters from sentences: no such service here, and a wrong guess on money is worse than one more click.
- A bare letter that opens the filter: WCAG 2.1.4.
- A sidebar that is replaced by a sub-menu: the full menu is a rule (D-88).
- Gauges, maps and coloured product dots: decoration without a decision behind it.
- A time visible only on hover: phones have no hover.
- Undo on anything that moves money.

## Sources (all seen 2026-12-23)

- Design: [interface guidelines](https://vercel.com/design/guidelines); Geist [table](https://vercel.com/geist/table), [typography](https://vercel.com/geist/typography), [colours](https://vercel.com/geist/colors), [badge](https://vercel.com/geist/badge), [menu](https://vercel.com/geist/menu), [modal](https://vercel.com/geist/modal), [empty state](https://vercel.com/geist/empty-state), [skeleton](https://vercel.com/geist/skeleton), [toast](https://vercel.com/geist/toast), [note](https://vercel.com/geist/note), [project banner](https://vercel.com/geist/project-banner), [command menu](https://vercel.com/geist/command-menu), [relative time](https://vercel.com/geist/relative-time-card)
- Documentation: [deployments](https://vercel.com/docs/deployments/managing-deployments), [observability](https://vercel.com/docs/observability), [analytics](https://vercel.com/docs/analytics), [analytics filtering](https://vercel.com/docs/analytics/filtering), [runtime logs](https://vercel.com/docs/logs/runtime), [activity log](https://vercel.com/docs/activity-log), [alerts](https://vercel.com/docs/alerts), [spend management](https://vercel.com/docs/spend-management), [project settings](https://vercel.com/docs/project-configuration/project-settings)
- Changelog: [navigation redesign](https://vercel.com/changelog/dashboard-navigation-redesign-rollout), [deployments list](https://vercel.com/changelog/redesigned-deployments-list), [deployment filters](https://vercel.com/changelog/find-deployments-faster-with-redesigned-filters), [log search and filters](https://vercel.com/changelog/redesigned-search-and-filtering-for-runtime-logs), [logs over time](https://vercel.com/changelog/view-logs-over-time-with-new-time-series-chart), [alert timelines](https://vercel.com/changelog/timelines-and-audit-logs-for-vercel-alerts), [security actions](https://vercel.com/changelog/unified-security-actions-dashboard), [usage dashboard](https://vercel.com/changelog/new-usage-dashboard-for-pro-customers), [searchable settings](https://vercel.com/changelog/project-settings-are-now-searchable), [universal search](https://vercel.com/changelog/dashboard-universal-search), [dates](https://vercel.com/changelog/improvement-to-how-dates-display-in-the-dashboard)

## Not verified

- The signed-in dashboard: the current overview, deployments list and settings.
- Some documentation pictures are old (the activity log picture is from 2023); the video of the log redesign could not be read.
- Row 40 and head 36 px of the table were taken once and not measured again in the check of this page.
- Contrast and phone behaviour were not measured.
