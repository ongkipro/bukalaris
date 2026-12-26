"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { userError, withError, withSaved } from "@/lib/errors";
import { closeFaktur, correctApprovedTransfer, endTransferClaim, failUnknownAttemptAsOperator, markApprovedInvoicePaid, recordFaktur, requestMarkPaidApproval, requestTransferCorrection, sendInvoiceReminder, voidInvoiceAsOperator } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { invoiceFrom } from "../../list-filter";

// SA-10 actions (T-50). Gate first, capability re-checked by the service. Mark-paid is four-eyes and extends the period (T-195); the store id comes
// from the invoice row the operator is looking at, passed as a bound argument, never typed into the form.

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const TEMPLATE = "/admin/billing/invoices/[id]";
const leave = (id: string, from: string, error: string | undefined, saved = "1"): never => {
  const here = invoiceFrom(from).to(`/admin/billing/invoices/${id}`);
  redirect(error ? withError(here, error) : withSaved(here, saved));
};

export async function requestMarkPaidAction(invoiceId: string, from: string, storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await requestMarkPaidApproval(op, { invoiceId, storeId, evidence: text(f, "evidence"), transferDate: text(f, "transferDate"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error, "asked");
}

/** Runs exactly the transfer and the reason that were approved: the form carries neither. */
export async function markPaidAction(invoiceId: string, from: string, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await markApprovedInvoicePaid(op, { invoiceId, approvalId });
  } catch (err) {
    error = userError(err);
  }
  leave(invoiceId, from, error);
}

/** T-204: the answer to "Saya sudah transfer" when there is no transfer to record; the seller reads the reason. */
export async function endTransferClaimAction(invoiceId: string, from: string, claimId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await endTransferClaim(op, { invoiceId, claimId, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error, "answered");
}

export async function sendReminderAction(invoiceId: string, from: string, storeId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await sendInvoiceReminder(op, { invoiceId, storeId });
  } catch (err) {
    error = userError(err);
  }
  leave(invoiceId, from, error, "reminded");
}

export async function requestCorrectionAction(invoiceId: string, from: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await requestTransferCorrection(op, { invoiceId, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error, "asked");
}

export async function correctTransferAction(invoiceId: string, from: string, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await correctApprovedTransfer(op, { invoiceId, approvalId });
  } catch (err) {
    error = userError(err);
  }
  leave(invoiceId, from, error, "corrected");
}

export async function voidInvoiceAction(invoiceId: string, from: string, storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await voidInvoiceAsOperator(op, { invoiceId, storeId, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error);
}

export async function failUnknownAttemptAction(invoiceId: string, from: string, storeId: number, attemptId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "billing.manage");
    await requirePortalCsrf(f);
    await failUnknownAttemptAsOperator(op, { attemptId, storeId, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error);
}

/** T-202: the number and date Coretax gave. `identityId` is the store's tax data the page showed; other data sent since is refused by the service. */
export async function recordFakturAction(invoiceId: string, from: string, identityId: number | null, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "tax.manage");
    await requirePortalCsrf(f);
    await recordFaktur(op, { invoiceId, fakturNumber: text(f, "fakturNumber"), fakturDate: text(f, "fakturDate"), identityId });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error);
}

export async function closeFakturAction(invoiceId: string, from: string, fakturId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(TEMPLATE, "tax.manage");
    await requirePortalCsrf(f);
    await closeFaktur(op, { fakturId, outcome: text(f, "outcome"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(invoiceId, from, error);
}
