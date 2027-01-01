"use server";

import type { KeepFormState } from "@/components/keep-form";
import { cancelByBuyer, db, defaultProviders, DomainError, getOrderForLink, PROOF_MAX_BYTES, PROOF_MAX_FILES, requestPaymentCheck, resolveBuyerOrder, retryOrderPayment, submitRefundDestination, submitReview, unlinkProofFile, uploadPaymentProof, writeProofFile } from "@bukalaris/db";
import { savedAt, userError, withError } from "@/lib/errors";
import { clientIp, servesStore } from "@/lib/storefront";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/**
 * The buyer supplies (or corrects) the refund destination on the signed one-order page (D-20, OPEN-F4). The signed link is the only authority: the order is resolved from
 * the verified token, a typed phone or e-mail authorises nothing, and the database accepts nothing but the destination columns of a still-pending refund.
 */
export async function submitRefundDestinationAction(token: string, f: FormData) {
  const back = `/o/${token}`;
  let error: string | undefined;
  try {
    // A store host accepts only its own store's link (T-103), with the same answer as an invalid link.
    const o = await getOrderForLink(db(), token);
    if (!o || !(await servesStore(o.storeSlug))) throw new DomainError("not_found", "Tautan tidak valid atau sudah kedaluwarsa.");
    await submitRefundDestination(db(), token, { bank: text(f, "bank"), account: text(f, "account"), holder: text(f, "holder") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : savedAt(back, "refund"));
}

/** One buyer action on the signed one-order page. The verified link is the only authority (as for the refund destination). `done` and `failed`: where on the page the answer shows. */
async function byLink(token: string, op: (ref: { storeId: number; orderId: number }, ip: string | undefined) => Promise<unknown>, done: () => string, failed = "") {
  const error = await refusal(token, op);
  redirect(error ? withError(`/o/${token}${failed}`, error) : done());
}
/** The same action without the redirect: what it refused with, for a form that keeps what was typed. */
async function refusal(token: string, op: (ref: { storeId: number; orderId: number }, ip: string | undefined) => Promise<unknown>) {
  try {
    // A store host accepts only its own store's link (T-103), with the same answer as an invalid link.
    const o = await getOrderForLink(db(), token);
    const ref = o && (await servesStore(o.storeSlug)) ? await resolveBuyerOrder(db(), { token }) : null;
    if (!ref) throw new DomainError("not_found", "Tautan tidak valid atau sudah kedaluwarsa.");
    await op(ref, await clientIp());
  } catch (err) {
    return userError(err);
  }
}
/**
 * T-106: "check now" and "new instruction". The services re-check the order state, RL-PAY-RECHECK and the method rules, and never call the
 * provider from this request except through the queued jobs.
 */
export async function recheckPaymentByLinkAction(token: string) {
  await byLink(token, (ref, ip) => requestPaymentCheck(db(), ref, { clientIp: ip }), () => savedAt(`/o/${token}`, "payment", "recheck"));
}
export async function retryPaymentByLinkAction(token: string) {
  await byLink(token, (ref, ip) => retryOrderPayment(db(), ref, defaultProviders().payment, { clientIp: ip }), () => savedAt(`/o/${token}`, "payment", "retry"));
}

/** D-124: the buyer ends an order nobody confirmed or paid yet. The answer stands at the status: once the order moved on, the form is gone. */
export async function cancelByLinkAction(token: string, f: FormData) {
  await byLink(token, (ref) => cancelByBuyer(db(), ref, f.get("reason")), () => savedAt(`/o/${token}`, "status-heading", "batal"), "?untuk=batal#status-heading");
}

/** T-170: the buyer's review of one line. The service checks RL-REVIEW, that the order is completed and real, and that the line belongs to it. */
export async function reviewByLinkAction(token: string, variantId: number, _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  const error = await refusal(token, (ref, ip) => submitReview(db(), ref, { variantId, rating: f.get("rating"), body: text(f, "body") }, { clientIp: ip }));
  if (error) return { error };
  redirect(savedAt(`/o/${token}`, "ulasan").replace("?", "?untuk=ulasan&"));
}

/**
 * T-113 (ADR-0013 decision 37, D-32): the buyer's proof of transfer, up to three images, on the signed one-order page only. The verified link is
 * the only authority (a store host accepts only its own store's link); the service checks RL-PROOF-UPLOAD, each file's content and size, and
 * writes the files to the private store under keys it chooses. The order does not change.
 */
export async function uploadProofByLinkAction(token: string, f: FormData) {
  const back = `/o/${encodeURIComponent(token)}`;
  let error: string | undefined;
  try {
    const o = await getOrderForLink(db(), token);
    const ref = o && (await servesStore(o.storeSlug)) ? await resolveBuyerOrder(db(), { token }) : null;
    if (!ref) throw new DomainError("not_found", "Tautan tidak valid atau sudah kedaluwarsa.");
    // Count and size are checked before any file is read into memory; the service checks them again with the content.
    const parts = f.getAll("proof").filter((v): v is File => v instanceof File && v.size > 0);
    if (parts.length > PROOF_MAX_FILES) throw new DomainError("too_many_files", `Maksimal ${PROOF_MAX_FILES} foto bukti transfer.`);
    if (parts.some((file) => file.size > PROOF_MAX_BYTES)) throw new DomainError("too_large", "Ukuran tiap foto bukti maksimal 3 MB.");
    const files = await Promise.all(parts.map(async (file) => new Uint8Array(await file.arrayBuffer())));
    await uploadPaymentProof(db(), ref, files, writeProofFile, { clientIp: await clientIp(), remove: unlinkProofFile });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : savedAt(back, "bank-transfer", "proof"));
}
