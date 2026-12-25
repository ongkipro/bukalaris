"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError, withError, withSaved } from "@/lib/errors";
import { markCodPaidOut, undoCodPayout } from "@bukalaris/db";
import { redirect } from "next/navigation";

const BACK = "/seller/finance/cod";

/** T-204 S-03: "Sudah cair" for the ticked orders. The service checks the right, the store and every order; the form only names order numbers, a day and a reference. */
export async function markCodPaidOutAction(_prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, BACK);
  let marked: number;
  try {
    ({ marked } = await markCodPaidOut(await sellerScope(), { orderIds: f.getAll("order").map(String), receivedOn: String(f.get("receivedOn") ?? ""), courierRef: String(f.get("courierRef") ?? "") }));
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(withSaved(BACK, marked > 0 ? "marked" : "already"));
}

/** Takes the note of one order back, with a reason; the order waits for its payout again. */
export async function undoCodPayoutAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, BACK);
  let error: string | undefined;
  try {
    await undoCodPayout(await sellerScope(), { orderId, reason: String(f.get("reason") ?? "") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(`${BACK}?view=received`, error) : withSaved(BACK, "undone"));
}
