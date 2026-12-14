"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { openWhatsAppRecovery } from "@bukalaris/db";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { redirect } from "next/navigation";
import { text } from "../../_run";

const PAGE = "/seller/customers/carts";

/**
 * "Hubungi lewat WhatsApp" (SC-26): stamp "WA dibuka" on this store's abandoned session and send the seller to `wa.me` with the prefilled message and a
 * signed resume link valid for 7 days or until the session's 30-day purge, whichever is sooner on the store's own host (`storeLinks`, ADR-0014 decision 7). The session id is a row id of THIS store (RLS); another store's id is simply not found.
 */
export async function openWhatsApp(f: FormData) {
  await requirePortalCsrf(f, "/seller/customers/carts");
  const scope = await sellerScope();
  let url: string | undefined;
  let error: string | undefined;
  try {
    url = (await openWhatsAppRecovery(scope, Number(text(f, "id")))).url;
  } catch (err) {
    error = userError(err);
  }
  redirect(url && !error ? url : withError(PAGE, error ?? "Gagal membuka WhatsApp."));
}
