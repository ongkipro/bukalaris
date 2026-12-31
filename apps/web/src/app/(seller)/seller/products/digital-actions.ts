"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { addAccessLink, removeAccessLink, reorderAccessLink } from "@bukalaris/db";
import { redirect } from "next/navigation";
import type { KeepFormState } from "@/components/keep-form";
import { keep, text } from "../_run";

async function run(productId: number, op: () => Promise<unknown>) {
  const back = `/seller/products/${productId}`;
  let error: string | undefined;
  try {
    await op();
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : savedAt(back, "akses-digital"));
}

export async function addAccessLinkAction(productId: number, _: KeepFormState, f: FormData): Promise<KeepFormState> {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  return keep(() => savedAt(`/seller/products/${productId}`, "akses-digital"), () => addAccessLink(scope, productId, { label: text(f, "label"), url: text(f, "url") }));
}

export async function reorderAccessLinkAction(productId: number, itemId: number, direction: "up" | "down", f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  await run(productId, () => reorderAccessLink(scope, productId, itemId, direction));
}

export async function removeAccessLinkAction(productId: number, itemId: number, f: FormData) {
  await requirePortalCsrf(f, `/seller/products/${productId}`);
  const scope = await sellerScope();
  await run(productId, () => removeAccessLink(scope, productId, itemId));
}
