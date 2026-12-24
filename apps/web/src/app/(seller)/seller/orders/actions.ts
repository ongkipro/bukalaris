"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { advanceOrders, bookShipments, DomainError, labelStep, openPickupTimes, stopOrders, transitionOrder, type LabelStep, type PickupTimes, type BulkBookResult, type BulkStepResult, type OrderAction } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { handOver, orderPage, run, saved } from "./run";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export type BulkBookState = { results: BulkBookResult[]; error?: string };
/** Book the orders ticked in the list: one result per order, from the same service as the single booking. */
export async function bulkBookAction(_prev: BulkBookState, f: FormData): Promise<BulkBookState> {
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    const results = await bookShipments(scope, { orderIds: f.getAll("orderId"), ...handOver(f) });
    revalidatePath("/seller/orders");
    revalidatePath("/seller/orders/ship");
    return { results };
  } catch (err) {
    return { results: [], error: userError(err) };
  }
}

/** The pickup hours the courier of these orders has open now, asked once by an opened booking form; null keeps the hours the form already shows. */
export async function openPickupTimesAction(f: FormData): Promise<PickupTimes | null> {
  try {
    await requirePortalCsrf(f);
    return await openPickupTimes(await sellerScope(), f.getAll("orderId"));
  } catch (err) {
    userError(err); // an unexpected failure is thrown on into the server log; the form reads both the same
    return null;
  }
}

/** One label of a run from the shipping queue. The address of the file travels only in this answer. */
export async function labelStepAction(orderId: number, f: FormData): Promise<LabelStep> {
  try {
    await requirePortalCsrf(f);
    return await labelStep(await sellerScope(), orderId, f.has("generationId") ? { generationId: f.get("generationId") } : { format: f.get("format") });
  } catch (err) {
    return { orderId, outcome: "failed", message: userError(err) };
  }
}

export type BulkStepState = { results: BulkStepResult[]; error?: string };
/** Take the same next step for the orders ticked in the list. The list is read again by the page once the results are closed: on a tab that empties, a refresh here would take the results away. */
export async function bulkStepAction(_prev: BulkStepState, f: FormData): Promise<BulkStepState> {
  try {
    await requirePortalCsrf(f);
    return { results: await advanceOrders(await sellerScope(), { orderIds: f.getAll("orderId"), step: text(f, "step") }) };
  } catch (err) {
    return { results: [], error: userError(err) };
  }
}

/** Reject or cancel the orders ticked in the list with one reason; answered per order like `bulkStepAction`. */
export async function bulkStopAction(_prev: BulkStepState, f: FormData): Promise<BulkStepState> {
  try {
    await requirePortalCsrf(f);
    return { results: await stopOrders(await sellerScope(), { orderIds: f.getAll("orderId"), step: text(f, "step"), reason: text(f, "reason") }) };
  } catch (err) {
    return { results: [], error: userError(err) };
  }
}

export async function orderAction(orderId: number, action: OrderAction, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => saved(back, "1"), () =>
    transitionOrder(scope, orderId, action, action === "ship" ? { trackingNumber: text(f, "trackingNumber") } : f.has("reason") ? { reason: text(f, "reason") } : {}),
  );
}

const LIST = "/seller/orders";
const LIST_ACTIONS = ["confirm", "process", "hold", "reject", "cancel"] as const satisfies readonly OrderAction[];
export type ListOrderAction = (typeof LIST_ACTIONS)[number];
/**
 * One step taken from the list (D-88): the steps that need nothing but, at most, a reason. The list comes back as it was (`back` is the browser's own
 * address of it, so only a query of this page is accepted), with a message naming the order.
 */
export async function listOrderAction(orderId: number, action: ListOrderAction, back: string, f: FormData) {
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${LIST}?`) ? back.slice(LIST.length + 1) : "");
  for (const key of ["saved", "error"]) query.delete(key);
  const here = query.size ? `${LIST}?${query}` : LIST;
  await requirePortalCsrf(f, here);
  const scope = await sellerScope();
  await run(here, () => `${here}${query.size ? "&" : "?"}saved=${action}-${orderId}`, async () => {
    if (!LIST_ACTIONS.includes(action)) throw new DomainError("invalid_input", "Tindakan tidak dikenal.");
    await transitionOrder(scope, orderId, action, f.has("reason") ? { reason: text(f, "reason") } : {});
  });
}
