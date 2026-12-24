"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { updateStoreProfile } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { KeepFormState } from "@/components/keep-form";
import { text } from "../_run";

export async function updateSettingsAction(_: KeepFormState, f: FormData): Promise<KeepFormState> {
  const fields = ["name", "description", "whatsapp", "publicAddress", "publicCity", "publicEmail", "instagram", "tiktok"];
  try {
    await requirePortalCsrf(f);
    await updateStoreProfile(await sellerScope(), Object.fromEntries(fields.map((k) => [k, text(f, k)])));
  } catch (err) {
    return { error: userError(err) };
  }
  redirect("/seller/settings?saved=1");
}
