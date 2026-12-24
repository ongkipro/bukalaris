import { INVENTORY_SORTS, type InventoryFilter, type InventorySort } from "@bukalaris/db";

/** Which way a sort runs when the address does not say. */
export const usual = (sort: InventorySort) => (sort === "sold" ? "desc" : "asc");
const STATUSES = ["active", "draft", "archived"] as const;

/** The filter in the address; the page and its CSV read it the same way. An unknown part counts as not set. */
export function inventoryFilterOf(sp: Record<string, unknown>) {
  const tab = sp.tab === "habis" || sp.tab === "menipis" ? sp.tab : "";
  const first: InventorySort = tab === "menipis" ? "cover" : "name";
  const sort = INVENTORY_SORTS.find((s) => s === sp.sort) ?? first;
  const filter = {
    q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
    status: STATUSES.find((s) => s === sp.status),
    level: tab === "habis" ? "out" : tab === "menipis" ? "low" : undefined,
    sort,
    dir: sp.dir === "asc" || sp.dir === "desc" ? sp.dir : usual(sort),
  } satisfies InventoryFilter;
  return { tab, first, filter };
}
