import { CASE_KIND_LABEL } from "@/lib/console-labels";
import { CASE_KINDS, CASE_STATUSES } from "@bukalaris/db";

const PETUGAS = { saya: "me", kosong: "none" } as const;

/** The filter in an address of the case list, as `listCases` and `caseNeighbours` take it. A part that is not a known value counts as not set. */
export function caseListFilter(sp: Record<string, unknown>) {
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  return {
    status: sp.status === "all" ? undefined : (CASE_STATUSES.find((s) => s === sp.status) ?? ("live" as const)),
    assignee: sp.petugas === "saya" || sp.petugas === "kosong" ? PETUGAS[sp.petugas] : undefined,
    q,
    kinds: q ? CASE_KINDS.filter((k) => (CASE_KIND_LABEL[k] ?? "").toLowerCase().includes(q.toLowerCase())) : [],
  };
}
