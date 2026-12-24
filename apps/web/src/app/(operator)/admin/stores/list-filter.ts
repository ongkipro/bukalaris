import { parsePage } from "@/lib/paging";
import { STORE_BILLING_STATES, STORE_GROUPS, STORE_SORTS } from "@bukalaris/db";

const BILLING_ONLY: readonly string[] = ["paying", "comp", "ending"];

/** The filter in an address of the store list, as `listStores` takes it. What is about the subscription counts only for staff who read billing. */
export function storeListFilter(sp: Record<string, unknown>, canBilling: boolean) {
  const groups = STORE_GROUPS.filter((x) => canBilling || !BILLING_ONLY.includes(x));
  return {
    groups,
    filter: {
      q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
      status: sp.status === "active" || sp.status === "suspended" ? (sp.status as "active" | "suspended") : undefined,
      billing: canBilling ? STORE_BILLING_STATES.find((b) => b === sp.billing) : undefined,
      group: groups.find((x) => x === sp.group),
      days: sp.days === "7" ? (7 as const) : (30 as const),
      sort: STORE_SORTS.find((s) => s === sp.sort && (s !== "ends" || canBilling)) ?? ("last" as const),
      page: parsePage(sp.page),
    },
  };
}
