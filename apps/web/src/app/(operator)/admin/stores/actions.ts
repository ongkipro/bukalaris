"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import type { KeepFormState } from "@/components/keep-form";
import { consoleActionOp } from "@/lib/console-gate";
import { savedAt, userError, withError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { addStoreNote, createStoreForOwnerEmail, endVip, extendTrial, grantApprovedComp, grantApprovedVip, reinviteStoreOwner, requestNextComp, requestVip, requirePlatformCap, revealStoreOwner, setStoreCustomTheme, setStoreStatus, updateStoreIdentity, vipInput } from "@bukalaris/db";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { redirect } from "next/navigation";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const vipAsk = (f: FormData) => ({ endsOn: text(f, "endsOn") || null, reason: text(f, "vipReason") });
/** A store member signs in on the Seller host, so the invitation opens there. */
const acceptUrl = (token: string) => `${surfaceOriginsFromEnv(process.env).appOrigin}/invite/${token}`;

export async function createStoreAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  let id: number;
  let vipError: string | undefined;
  const vip = f.get("vip") === "on" ? vipAsk(f) : null;
  try {
    const { op } = await consoleActionOp("/admin/stores/new", "tenants.manage");
    await requirePortalCsrf(f);
    if (vip) {
      await requirePlatformCap(op, "billing.manage");
      vipInput.omit({ storeId: true }).parse(vip); // before the store exists: a bad date or reason must not leave a store without its request
    }
    id = await createStoreForOwnerEmail(op, { slug: text(f, "slug"), name: text(f, "name"), ownerEmail: text(f, "ownerEmail") }, acceptUrl);
    if (vip) await requestVip(op, { ...vip, storeId: id }).catch((err: unknown) => { vipError = `Toko sudah dibuat, tapi VIP belum diajukan. ${userError(err)}`; });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(vipError ? withError(`/admin/stores/${id}`, vipError) : `/admin/stores/${id}?saved=created`);
}

/** T-160: the owner invitation of a store without members, sent again: to the address of the open one, which stays on the server, or to a typed one. */
export async function reinviteOwnerAction(storeId: number, to: "last" | "typed", _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "tenants.manage");
    await requirePortalCsrf(f);
    await reinviteStoreOwner(op, storeId, to === "last" ? null : text(f, "ownerEmail"), acceptUrl);
  } catch (err) {
    error = userError(err);
  }
  const back = `/admin/stores/${storeId}`;
  if (error) return { error };
  redirect(savedAt(back, "anggota"));
}

/** "Hubungi pemilik" (T-204 G-11). The e-mail is never carried in the redirect: the page shows it from the open reveal window. */
export async function contactOwnerAction(storeId: number, userId: string, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "accounts.reveal");
    await requirePortalCsrf(f);
    await revealStoreOwner(op, storeId, userId, { caseRef: text(f, "caseRef").trim(), reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(`/admin/stores/${storeId}`, "anggota", "reveal"));
}

/** Suspend or reactivate from the store's own page (SA-03). `storeName` is what the operator typed: suspending needs the store's exact name. */
export async function setStoreStatusDetailAction(storeId: number, status: "active" | "suspended", _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "tenants.manage");
    await requirePortalCsrf(f);
    await setStoreStatus(op, storeId, { status, storeName: text(f, "storeName"), ...(status === "suspended" && { ownerMessage: text(f, "ownerMessage") }), reason: text(f, "reason"), reasonCode: text(f, "reasonCode") || "operator_decision", caseId: text(f, "caseId").trim() || undefined });
  } catch (err) {
    error = userError(err);
  }
  const back = `/admin/stores/${storeId}`;
  if (error) return { error };
  redirect(savedAt(back, "riwayat"));
}

/** Reactivate from the store list (SA-02). Suspending is asked on the store's own page. */
export async function reactivateStoreAction(storeId: number, back: string, f: FormData) {
  const list = listReturn(back, "/admin/stores");
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/stores", "tenants.manage");
    await requirePortalCsrf(f);
    await setStoreStatus(op, storeId, { status: "active", reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(list, error) : `${list}${list.includes("?") ? "&" : "?"}saved=1`);
}

/** Where a free period is asked for: the store's own page or the panel on `/admin/billing`, each behind its own gate. */
type CompFrom = "store" | "billing";
const COMP_PAGE = { store: "/admin/stores/[id]", billing: "/admin/billing" } as const;
const compBack = (from: CompFrom, storeId: number, saved: string) =>
  from === "store" ? savedAt(`/admin/stores/${storeId}`, "kesiapan", saved) : `/admin/billing?saved=${saved}&toko=${storeId}&t=${Date.now().toString(36)}`;
const compFailed = (from: CompFrom, storeId: number, error: string) => withError(from === "store" ? `/admin/stores/${storeId}` : `/admin/billing?toko=${storeId}`, error);

/**
 * C18: a free period (four-eyes `billing.comp`) for a store that is chosen, never typed. The store and the shown period are bound by the page and
 * checked again by the service.
 */
export async function requestStoreCompAction(from: CompFrom, storeId: number, shownPeriod: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(COMP_PAGE[from], "billing.manage");
    await requirePortalCsrf(f);
    await requestNextComp(op, { storeId, shownPeriod, reason: text(f, "reason") });
  } catch (err) {
    error = userError(err);
  }
  if (error) return { error };
  redirect(compBack(from, storeId, "comp_asked"));
}
export async function runStoreCompAction(from: CompFrom, storeId: number, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp(COMP_PAGE[from], "billing.manage");
    await requirePortalCsrf(f);
    await grantApprovedComp(op, { storeId, approvalId });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? compFailed(from, storeId, error) : compBack(from, storeId, "comp_granted"));
}

/** T-199: correct the name, and the address of a store without orders. `was` is what the form showed; a store with orders sends no address. */
export async function updateStoreIdentityAction(storeId: number, was: { name: string; slug: string }, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "tenants.manage");
    await requirePortalCsrf(f);
    await updateStoreIdentity(op, storeId, { name: text(f, "name"), slug: f.has("slug") ? text(f, "slug") : was.slug, was, reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(`/admin/stores/${storeId}`, "identitas"));
}

/** D-120: "" takes the custom theme back. */
export async function setCustomThemeAction(storeId: number, was: string | null, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "tenants.manage");
    await requirePortalCsrf(f);
    await setStoreCustomTheme(op, storeId, { template: text(f, "template") || null, was, reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(`/admin/stores/${storeId}`, "tema-custom"));
}

export async function addStoreNoteAction(storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "tenants.manage");
    await requirePortalCsrf(f);
    await addStoreNote(op, storeId, text(f, "body"));
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(`/admin/stores/${storeId}`, "catatan", "note_added"));
}

/** T-198: VIP and a longer trial, on the store's own page. A grant is four-eyes `billing.vip`; ending one and a longer trial need one person and a reason. */
const vipBack = (storeId: number, saved: string) => savedAt(`/admin/stores/${storeId}`, "kesiapan", saved);
export async function requestVipAction(storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "billing.manage");
    await requirePortalCsrf(f);
    await requestVip(op, { ...vipAsk(f), storeId });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(vipBack(storeId, "vip_asked"));
}
export async function runVipAction(storeId: number, approvalId: number, f: FormData) {
  let error: string | undefined;
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "billing.manage");
    await requirePortalCsrf(f);
    await grantApprovedVip(op, { storeId, approvalId });
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(`/admin/stores/${storeId}`, error) : vipBack(storeId, "vip_granted"));
}
export async function endVipAction(storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "billing.manage");
    await requirePortalCsrf(f);
    await endVip(op, { storeId, reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(vipBack(storeId, "vip_ended"));
}
export async function extendTrialAction(storeId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  const days = Number(text(f, "days") || NaN);
  try {
    const { op } = await consoleActionOp("/admin/stores/[id]", "billing.manage");
    await requirePortalCsrf(f);
    await extendTrial(op, { storeId, days, reason: text(f, "reason") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(vipBack(storeId, `trial_extended.${days}`));
}
