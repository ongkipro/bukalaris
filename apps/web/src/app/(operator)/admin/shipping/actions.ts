"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";

import { queueShippingAccountRecovery, recordMengantarSandboxPass, requestMarginRule, requestMengantarProductionOn, requestShippingSettings, runApprovedMargin, runApprovedMengantarProduction, runApprovedShippingSettings, saveCashbackRule, setCourierPolicy, setMengantarProductionCalls, marginRuleInput } from "@bukalaris/db";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { redirect } from "next/navigation";

// Every SA-07 write starts with the console gate (T-62) and the service re-checks the capability; a refusal or a validation error keeps the prior setting effective.
const PAGE = "/admin/shipping";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const flag = (f: FormData, k: string) => f.get(k) === "on";
const percentBps = (f: FormData, k: string) => {
  const percent = Number(text(f, k).replace(",", "."));
  return Number.isFinite(percent) ? Math.round(percent * 100) : Number.NaN;
};
const TAB: Record<string, string> = { margin: "?tab=tarif", kebijakan: "?tab=tarif", cashback: "?tab=tarif", layanan: "?tab=kurir", akun: "?tab=kurir", produksi: "?tab=akses" };
const done = (error: string | undefined, section: string, saved: string) => (error ? withError(`${PAGE}${TAB[section]}`, error) : savedAt(`${PAGE}${TAB[section]}`, section, saved));
const margin = (f: FormData) => marginRuleInput.parse({ fixedIdr: text(f, "fixedIdr"), percentBps: percentBps(f, "percent"), roundTo: text(f, "roundTo") });
const settings = (f: FormData) => ({
  revision: text(f, "revision"),
  preferPartner: flag(f, "preferPartner"),
  discountIdr: text(f, "discountIdr"),
  discountBps: percentBps(f, "discountPercent"),
  reason: text(f, "reason"),
});

export async function requestMarginAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await requestMarginRule(op, margin(f));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "margin", "requested"));
}

export async function runMarginAction(approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await runApprovedMargin(op, approvalId);
  } catch (err) {
    error = userError(err);
  }
  redirect(done(error, "margin", "applied"));
}

export async function requestSettingsAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await requestShippingSettings(op, settings(f));
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "kebijakan", "requested"));
}

export async function runSettingsAction(approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await runApprovedShippingSettings(op, approvalId);
  } catch (err) {
    error = userError(err);
  }
  redirect(done(error, "kebijakan", "applied"));
}

export async function saveCashbackRuleAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await saveCashbackRule(op, { courierCode: text(f, "courierCode"), serviceCode: text(f, "serviceCode"), sellerShareBps: percentBps(f, "sellerSharePercent"), fixedSellerBonusIdr: text(f, "fixedSellerBonusIdr"), revision: text(f, "revision") || "0", reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "cashback", "cashback_saved"));
}

export async function setCourierPolicyAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await setCourierPolicy(op, { courierCode: text(f, "courierCode"), serviceCode: text(f, "serviceCode"), codAllowed: flag(f, "codAllowed"), returnFree: flag(f, "returnFree"), status: text(f, "status") || "active", reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "layanan", "courier_saved"));
}

export async function recoverAccountAction(f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await queueShippingAccountRecovery(op, { accountId: text(f, "accountId"), revision: text(f, "revision"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  redirect(done(error, "akun", "recovery_queued"));
}

/** T-105 (ADR-0013 decision 34): record the sandbox pass that allows the production switch. */
export async function recordSandboxPassAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await recordMengantarSandboxPass(op, { revision: text(f, "revision"), note: text(f, "note") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "produksi", "sandbox_pass"));
}

/** Closing needs no second person: it is the safe direction and works at once. */
export async function closeProductionAction(revision: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await setMengantarProductionCalls(op, { revision, enabled: false, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  redirect(done(error, "produksi", "production_switch"));
}

/** Opening: the requester's own approved request, with the revision and reason that were approved. */
export async function runProductionAction(approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await runApprovedMengantarProduction(op, approvalId);
  } catch (err) {
    error = userError(err);
  }
  redirect(done(error, "produksi", "production_switch"));
}

/** T-105 review: switching production calls ON is four-eyes; this files the request a second operator approves (SA-28). */
export async function requestProductionAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/shipping", "shipping.manage");
    await requirePortalCsrf(f);
    await requestMengantarProductionOn(op, { revision: text(f, "revision"), reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(done(error, "produksi", "requested"));
}
