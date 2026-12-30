import { listReturn } from "@/lib/paging";
import type { Neighbours } from "@bukalaris/db";

/** A record's address as a list links to it: with the list's own address when that holds a filter or page, so Back and the rows beside it are those of that list. */
export const openedAt = (path: string, list: string) => (list.includes("?") ? `${path}?back=${encodeURIComponent(list)}` : path);

/** What `?back=` of a record says: the list's address, its parameters, and the links to the records beside this one. `known`: the parameters of that list. */
export function openedFrom(back: unknown, list: string, known: readonly string[]) {
  const href = listReturn(back, list, known);
  const to = (path: string) => openedAt(path, href);
  return {
    href,
    sp: Object.fromEntries(new URLSearchParams(href.split("?")[1])) as Record<string, string>,
    /** This record again, after an action. */
    to,
    /** For `PageHeader`. `at` is the address of one record. */
    beside: ({ previous, next }: { [K in keyof Neighbours]: number | string | null }, at: (id: number | string) => string) => ({ previous: previous === null ? undefined : to(at(previous)), next: next === null ? undefined : to(at(next)) }),
  };
}

/** The rows beside one record on the page of the list it was opened from. lazy: an end of that page is an end; ask the database (`neighboursOf`) when people work through these lists page after page. */
export function besideOn<T extends number | string>(rows: readonly { id: T }[], own: T) {
  const at = rows.findIndex((r) => r.id === own);
  return { previous: (at > 0 && rows[at - 1]?.id) || null, next: (at >= 0 && rows[at + 1]?.id) || null };
}

export const LIST_PARAMS = {
  cases: ["status", "petugas", "q", "cursor"],
  affiliates: ["status", "q", "cursor"],
  faktur: ["view", "bulan", "page"],
  invoices: ["status", "store", "q", "page"],
  payouts: ["kind", "view", "q", "from", "to", "page"],
  stores: ["status", "q", "billing", "group", "days", "sort", "page"],
} as const;
