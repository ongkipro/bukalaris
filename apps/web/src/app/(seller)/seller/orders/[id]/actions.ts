"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { savedAt, userError } from "@/lib/errors";
import { bookShipment, buyerStatusLink, cancelBooking, checkReturn, confirmBankTransfer, correctRecipient, correctVariant, correctWaybill, endOwnWaybill, extendBankTransfer, extendDigitalGrant, linkUnknownBooking, parcelHelp, printCourierLabel, type ParcelHelp, recordSellerRefund, refreshTracking, rejectPaymentProof, releaseUnknownBooking, revokeDigitalGrant } from "@bukalaris/db";
import type { KeepFormState } from "@/components/keep-form";
import { redirect } from "next/navigation";
import { keep } from "../../_run";
import { handOver, orderPage, run, saved } from "../run";

/** "Kirim lewat Mengantar" / "Coba lagi": enqueue the booking (T-39); the worker does the provider call. */
export async function bookShipmentAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => saved(back, "booking"), () => bookShipment(scope, orderId, handOver(f)));
}

/** T-105: an unknown booking outcome, checked in the courier account: no order there → release (booking may be repeated). */
export async function releaseUnknownBookingAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => saved(back, "released"), () => releaseUnknownBooking(scope, orderId, { reason: String(f.get("reason") ?? "") }));
}

/** T-105: an unknown booking outcome, checked in the courier account: the order exists → link it (no second booking). */
export async function linkUnknownBookingAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => saved(back, "linked"), () => linkUnknownBooking(scope, orderId, { providerOrderId: String(f.get("providerOrderId") ?? "") }));
}

export type CourierLabelState = { url?: string; /** A label asked for that needs more time: the next press reads it, never makes a second one. */ waiting?: string; error?: string } | null;
/** T-162: "Cetak label". The file opens beside the console, and its address travels only in this answer. */
export async function courierLabelAction(orderId: number, _previous: CourierLabelState, f: FormData): Promise<CourierLabelState> {
  try {
    await requirePortalCsrf(f);
    const label = await printCourierLabel(await sellerScope(), orderId, f.has("generationId") ? { generationId: f.get("generationId") } : { format: f.get("format") });
    return "url" in label ? { url: label.url } : { waiting: label.generationId };
  } catch (err) {
    return { error: userError(err) };
  }
}

/** "Batalkan booking": the worker asks the courier account; the page says what came of it. A second press changes nothing. */
export async function cancelBookingAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => saved(back, "cancel"), () => cancelBooking(scope, orderId));
}

export type ParcelHelpState = { help?: ParcelHelp; error?: string } | null;
/** Tickets and proof of delivery travel only in the action result: they can show the receiver, and a page that is merely opened asks the courier nothing. */
export async function parcelHelpAction(orderId: number, _previous: ParcelHelpState, f: FormData): Promise<ParcelHelpState> {
  try {
    await requirePortalCsrf(f);
    return { help: await parcelHelp(await sellerScope(), orderId) };
  } catch (err) {
    return { error: userError(err) };
  }
}

/** "Perbarui status": one bounded, read-only tracking poll through the outbox. */
export async function refreshTrackingAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => saved(back, "tracking"), () => refreshTracking(scope, orderId));
}

export type StatusLinkState = { link?: { url: string; chat: string }; error?: string } | null;
/** BUY-01: the link opens the buyer's page, so it travels only in the action result and never in a page that was merely opened. */
export async function statusLinkAction(orderId: number, _previous: StatusLinkState, f: FormData): Promise<StatusLinkState> {
  try {
    await requirePortalCsrf(f);
    const link = await buyerStatusLink(await sellerScope(), orderId);
    return link ? { link } : { error: "Tautan tidak bisa dibuat untuk pesanan ini." };
  } catch (err) {
    return { error: userError(err) };
  }
}

/** T-107 (ADR-0013 decision 26): the owner records a refund made outside Bukalaris; nothing is paid or moved by this action. */
export async function recordRefundAction(orderId: number, _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  const text = (k: string) => String(f.get(k) ?? "");
  return keep(() => saved(back, "refund"), () =>
    recordSellerRefund(scope, orderId, { amountIdr: text("amountIdr").replace(/[^0-9]/g, ""), refundedOn: text("refundedOn"), method: text("method"), reference: text("reference"), reason: text("reason") }),
  );
}

/** T-113 (decision 38): the seller confirms a bank transfer after checking their own bank statement (reason, the proof looked at or none). */
export async function confirmBankTransferAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => savedAt(back, "actions", "bank_confirmed"), () => confirmBankTransfer(scope, { orderId, reason: String(f.get("reason") ?? ""), proofId: String(f.get("proofId") ?? "") }));
}

/** T-204 (S-08): more time for an unpaid transfer. The form carries the deadline it showed, so a second press adds nothing. */
export async function extendBankTransferAction(orderId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => savedAt(back, "bank-transfer", "bank_extended"), () => extendBankTransfer(scope, { orderId, days: String(f.get("days") ?? ""), from: String(f.get("from") ?? "") }));
}

/** T-113: reject a proof with a reason the buyer reads; the buyer may send a new one. */
export async function rejectProofAction(orderId: number, proofId: string, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => savedAt(back, "bank-transfer", "proof_rejected"), () => rejectPaymentProof(scope, { orderId, proofId, reason: String(f.get("reason") ?? "") }));
}

/** T-112: extend or clear expiry of an active digital grant, audited. */
export async function extendDigitalGrantAction(orderId: number, grantId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => savedAt(back, "akses-digital", "grant_extended"), () =>
    extendDigitalGrant(scope, grantId, { days: String(f.get("days") ?? ""), reason: String(f.get("reason") ?? "") }),
  );
}

/** T-112: revoke a digital grant with a reason, audited. */
export async function revokeDigitalGrantAction(orderId: number, grantId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/orders/${orderId}`);
  const scope = await sellerScope();
  const back = await orderPage(orderId);
  await run(back, () => savedAt(back, "akses-digital", "grant_revoked"), () =>
    revokeDigitalGrant(scope, grantId, { reason: String(f.get("reason") ?? "") }),
  );
}

/** `typed`: for a browser without JavaScript, where the page comes back with the stored values. */
export type CorrectionState = { error?: string; typed?: Record<string, string> };
async function correct(orderId: number, f: FormData, names: readonly string[], what: string, op: (typed: Record<string, string>) => Promise<void>): Promise<CorrectionState> {
  const typed = Object.fromEntries(names.map((k) => [k, String(f.get(k) ?? "")]));
  try {
    await requirePortalCsrf(f);
    await op(typed);
  } catch (err) {
    return { error: userError(err), typed };
  }
  redirect(saved(await orderPage(orderId), what));
}
export async function correctRecipientAction(orderId: number, _prev: CorrectionState, f: FormData): Promise<CorrectionState> {
  return correct(orderId, f, ["buyerName", "buyerPhone", "shippingAddress"], "recipient", async (typed) => correctRecipient(await sellerScope(), orderId, typed));
}
export async function correctWaybillAction(orderId: number, _prev: CorrectionState, f: FormData): Promise<CorrectionState> {
  return correct(orderId, f, ["trackingNumber"], "waybill", async (typed) => correctWaybill(await sellerScope(), orderId, typed));
}

/** T-193, T-194: a refusal stays beside what was typed; the saved page says what happened. */
async function keep(orderId: number, f: FormData, what: string, op: () => Promise<unknown>): Promise<KeepFormState> {
  try {
    await requirePortalCsrf(f);
    await op();
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(saved(await orderPage(orderId), what));
}
/** S-07: another variant of the same product on one line. */
export async function correctVariantAction(orderId: number, from: number, _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  return keep(orderId, f, "variant", async () => correctVariant(await sellerScope(), orderId, { from, to: f.get("to") ?? undefined }));
}
/** T-193: the owner ends an order shipped with an own waybill. */
export async function endOwnWaybillAction(orderId: number, _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  return keep(orderId, f, "ended", async () => endOwnWaybill(await sellerScope(), orderId, { outcome: f.get("outcome"), happenedOn: f.get("happenedOn"), reason: String(f.get("reason") ?? "") }));
}
/** T-194: how many of the returned goods can be sold again. One field `layak-<variant>` per line; a line nobody filled in is refused by the service. */
export async function checkReturnAction(orderId: number, variantIds: number[], _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  return keep(orderId, f, "checked", async () => checkReturn(await sellerScope(), orderId, {
    lines: variantIds.map((variantId) => {
      const typed = f.get(`layak-${variantId}`);
      return { variantId, sellable: typeof typed === "string" && typed.trim() ? Number(typed) : undefined };
    }),
  }));
}
