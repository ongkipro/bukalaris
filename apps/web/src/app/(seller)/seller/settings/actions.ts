"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { DomainError, pauseStore, reopenStore, updateStoreProfile } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { KeepFormState } from "@/components/keep-form";
import { text } from "../_run";

export async function updateSettingsAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  // By redirect, not as an answer in the form: after a switch of store the page is drawn anew for the other one, and an answer in the form would vanish with it (F-11).
  await requirePortalCsrf(f, "/seller/settings");
  const scope = await sellerScope();
  const fields = ["name", "description", "whatsapp", "publicAddress", "publicCity", "publicEmail", "instagram", "tiktok"];
  try {
    let shown: unknown;
    try {
      shown = JSON.parse(text(f, "shown"));
    } catch {
      throw new DomainError("invalid_input", "Formulir tidak lengkap. Muat ulang halaman, lalu simpan lagi.");
    }
    await updateStoreProfile(scope, Object.fromEntries(fields.map((k) => [k, text(f, k)])), shown);
  } catch (err) {
    return { error: userError(err) };
  }
  redirect("/seller/settings?saved=1");
}

/** R-05: closes the store through a WIB day, or changes the day or message of a running pause. */
export async function pauseStoreAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, "/seller/settings");
  const scope = await sellerScope();
  try {
    await pauseStore(scope, { until: text(f, "until"), message: text(f, "message") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt("/seller/settings", "tutup", "tutup"));
}

export async function reopenStoreAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/settings");
  const scope = await sellerScope();
  let error: string | undefined;
  try {
    await reopenStore(scope);
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError("/seller/settings", error) : savedAt("/seller/settings", "tutup", "buka"));
}
