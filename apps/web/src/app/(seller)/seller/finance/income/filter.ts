import { COD_STAGES, INCOME_METHODS, MONEY_STATES, type IncomeFilter } from "@bukalaris/db";

/** The filter in the address; the page and its CSV read it the same way. An unknown part counts as not set. */
export function incomeFilterOf(sp: Record<string, unknown>) {
  const state = (["open", ...MONEY_STATES] as const).find((s) => s === sp.state);
  const method = INCOME_METHODS.find((m) => m === sp.method);
  const stage = COD_STAGES.find((s) => s === sp.stage);
  return {
    ...(state && { state }),
    ...(stage && { stage }),
    ...(method && { method }),
    ...(typeof sp.courier === "string" && /^[\w-]{1,40}$/.test(sp.courier) && { courier: sp.courier }),
    ...(sp.basis === "paid" && { basis: "paid" as const }),
  } satisfies IncomeFilter;
}
