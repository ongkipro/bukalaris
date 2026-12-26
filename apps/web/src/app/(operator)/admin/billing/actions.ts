"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { changeApprovedPlanPrice, changePlanDays, createInvoiceAsOperator, DomainError, requestPlanPriceApproval, requestTransferAccount, setApprovedTransferAccount, setBillingControls, setCompanyTaxProfile, setPpnSwitch, withdrawScheduledPrice } from "@bukalaris/db";
import { redirect } from "next/navigation";

// SA-09 actions (T-50). Every action runs the console gate first with the capability its service needs (billing.manage; tax.manage for the PPN
// switch), and the service re-checks it (IAM-15). A price change is four-eyes: this page asks, a second operator decides in Persetujuan, and the
// requester runs the approved price here. A free period has the same steps in `../stores/actions.ts`.

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const BACK = "/admin/billing";

const prices = (f: FormData) => Object.fromEntries(["monthlyDppIdr", "dpp3mIdr", "dpp6mIdr", "dpp12mIdr"].map((k) => [k, Number(text(f, k))]));

/** Back to a row of the tab Paket. */
const leave = (error: string | undefined, section: string): never =>
  redirect(error ? withError(`${BACK}?tab=paket`, error) : `${BACK}?tab=paket&saved=1&t=${Date.now().toString(36)}#${section}`);

/** The store was chosen by name and is bound by the page; the period is the server's next one, the form chooses how many months. */
export async function createInvoiceAction(storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  let query = "";
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    const r = await createInvoiceAsOperator(op, { storeId, termMonths: Number(text(f, "termMonths")), reason: text(f, "reason") });
    if (r.kind !== "invoice") throw new DomainError("conflict", r.kind === "vip" ? "Toko ini VIP, jadi tidak ditagih." : "Periode ini sudah tercakup. Tidak ada tagihan baru.");
    query = `invoice=${r.invoice.id}&created=${r.created ? 1 : 0}`;
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(`${BACK}?${query}`);
}

/** The PPN switch (D-17): tax.manage, the confirmation tick and a reason; not four-eyes, no PKP gate. */
export async function setPpnAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "tax.manage");
    await requirePortalCsrf(f);
    await setPpnSwitch(op, { enabled: text(f, "enabled") === "1", confirmed: f.get("confirmed") === "on", reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(error, "ppn");
}

/** T-202: the company as the seller side of the faktur; an empty field stays unknown. `from`: the page the panel was opened on. */
export async function setCompanyTaxAction(from: "settings" | "billing", _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "tax.manage");
    await requirePortalCsrf(f);
    await setCompanyTaxProfile(op, Object.fromEntries(["legalName", "npwp", "pkpSince", "registeredAddress", "reason"].map((k) => [k, text(f, k)])));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  if (from === "settings") redirect(savedAt("/admin/settings", "perusahaan", "company"));
  return leave(error, "perusahaan");
}

export async function changeDaysAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await changePlanDays(op, { trialDays: Number(text(f, "trialDays")), graceDays: Number(text(f, "graceDays")), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(error, "harga");
}

export async function setControlsAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await setBillingControls(op, { jobsFrozen: f.get("jobsFrozen") === "on", dunningEnabled: f.get("dunningEnabled") === "on", reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(error, "kontrol");
}

export async function requestPriceAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await requestPlanPriceApproval(op, { ...prices(f), startsOn: text(f, "startsOn") || null, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(error, "harga");
}

/** Runs exactly the price and the reason that were approved. */
export async function changePriceAction(approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await changeApprovedPlanPrice(op, { approvalId });
  } catch (err) {
    error = userError(err);
  }
  leave(error, "harga");
}

/** T-206: the price that waits for its date is taken back; the present one stays. */
export async function withdrawPriceAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await withdrawScheduledPrice(op, { reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(error, "harga");
}

/** The bank account sellers transfer to (T-197): asked here, decided by a second person, then run here exactly as approved. */
export async function requestAccountAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await requestTransferAccount(op, { bank: text(f, "bank"), bankAccountNumber: text(f, "bankAccountNumber").replace(/[\s.-]/g, ""), bankAccountHolder: text(f, "bankAccountHolder"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  return leave(error, "rekening");
}
export async function setAccountAction(approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(BACK, "billing.manage");
    await requirePortalCsrf(f);
    await setApprovedTransferAccount(op, { approvalId });
  } catch (err) {
    error = userError(err);
  }
  leave(error, "rekening");
}
