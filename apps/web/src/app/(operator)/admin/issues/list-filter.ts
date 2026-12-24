import { dayEnd, dayStart } from "@/lib/format";
import { ISSUE_LIST_PARAMS } from "@/lib/governance";

/** What the address of the report queue holds, and the same as a filter for `consoleIssues` and `issueNeighbours` (days become times). */
export function issueListFilter(sp: Record<string, unknown>) {
  const values: Record<string, string> = Object.fromEntries(Object.entries(sp).filter((pair): pair is [string, string] => ISSUE_LIST_PARAMS.includes(pair[0]) && typeof pair[1] === "string" && pair[1] !== ""));
  const filter: Record<string, string> = { ...values, ...(values.from && { from: dayStart(values.from) }), ...(values.to && { to: dayEnd(values.to) }) };
  return { values, filter };
}
