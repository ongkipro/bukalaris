"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import type { KeepFormState } from "@/components/keep-form";
import { chooseTerm, claimSubscriptionTransfer, paySubscription, submitStoreTaxData } from "@bukalaris/db";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/**
 * Seller Pay (SC-28/SC-29). The store comes from the seller scope (membership), never from the form; the owner role (`billing.pay`) is
 * checked by the service and stays usable while Seller Admin is read-only. Double clicks and concurrent tabs get the same invoice and
 * the same live instruction (database unique indexes). The return page says "menunggu verifikasi": a browser returning is never settlement.
 */
export async function payAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/billing");
  const scope = await sellerScope();
  const invoiceId = text(f, "invoiceId");
  const back = invoiceId ? `/seller/billing/invoices/${encodeURIComponent(invoiceId)}` : "/seller/billing";
  let to: string | undefined;
  let error: string | undefined;
  try {
    const r = await paySubscription(scope, { channel: text(f, "channel"), ...(invoiceId ? { invoiceId } : {}) });
    to = `/seller/billing/invoices/${r.invoice.id}?returned=1`;
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : to!);
}

/** T-197: the seller chooses how many months to pay for; an unpaid invoice of another term is replaced. Same owner check as Pay, in the service. */
export async function chooseTermAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, "/seller/billing");
  const scope = await sellerScope();
  try {
    await chooseTerm(scope, { termMonths: Number(text(f, "termMonths")) });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(`/seller/billing?saved=1&t=${Date.now().toString(36)}#langganan-status`);
}

/** T-204: "Saya sudah transfer". A statement only: the service takes the owner of the store and settles nothing. */
export async function claimTransferAction(invoiceId: string, on: "list" | "invoice", _: KeepFormState, f: FormData): Promise<KeepFormState> {
  const scope = await sellerScope();
  try {
    await requirePortalCsrf(f);
    await claimSubscriptionTransfer(scope, { invoiceId, transferDate: text(f, "transferDate"), senderName: text(f, "senderName") });
  } catch (err) {
    return { error: userError(err) };
  }
  const t = Date.now().toString(36);
  redirect(on === "invoice" ? `/seller/billing/invoices/${encodeURIComponent(invoiceId)}?saved=1&t=${t}#tagihan-bayar` : `/seller/billing?saved=1&t=${t}#langganan-bayar`);
}

/** T-202: the store's data for its faktur pajak. The service takes the owner only, also while Seller Admin is read-only. */
export async function submitTaxDataAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const scope = await sellerScope();
  const [payeeClass, idKind] = text(f, "kind").split(":");
  try {
    await requirePortalCsrf(f); // refused in the panel, so the name and address typed there stay
    await submitStoreTaxData(scope, { requestKey: text(f, "requestKey"), payeeClass, idKind, identifier: text(f, "identifier"), registeredName: text(f, "registeredName"), registeredAddress: text(f, "registeredAddress") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(`/seller/billing?saved=1&t=${Date.now().toString(36)}#data-pajak`);
}
