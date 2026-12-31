"use server";

import { requireCartCsrf } from "@/lib/auth-csrf";

import { db, limitCartMutation, setCartLine, storefrontScope } from "@bukalaris/db";
import { userError, withError } from "@/lib/errors";
import { HOST_STORE_HEADER } from "@/lib/host-header";
import { cartCookie, clientIp, cookieOpts } from "@/lib/storefront";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

async function cartMutation(storeSlug: string, back: string, f: FormData, mode: "add" | "set") {
  const scope = await storefrontScope(db(), storeSlug);
  if (!scope) notFound();
  const base = (await headers()).get(HOST_STORE_HEADER) === storeSlug ? "" : `/s/${storeSlug}`;
  const jar = await cookies();
  let error: string | undefined;
  // "Beli sekarang" orders the quantity on screen: pressed again after going back, it must not add up.
  const buy = mode === "add" && f.get("intent") === "buy";
  try {
    const current = jar.get(cartCookie(scope.storeId))?.value;
    await requireCartCsrf(scope, f);
    await limitCartMutation(db(), { clientIp: await clientIp(), cartId: current }); // T-30
    const cartId = await setCartLine(scope, current, { variantId: f.get("variantId"), quantity: f.get("quantity") }, buy ? "set" : mode, f.get("source"));
    jar.set(cartCookie(scope.storeId), cartId, cookieOpts);
  } catch (err) {
    error = userError(err);
  }
  // `added` lets the cart page fire the AddToCart signal for exactly this line (T-38); display only.
  const added = mode === "add" && !error ? `?added=${Number(f.get("variantId"))}:${Number(f.get("quantity"))}` : "";
  if (error) redirect(withError(`${base}${back}`, error));
  // "Beli sekarang" goes straight to the checkout of this cart, by the same link as the cart page.
  if (buy) redirect(`/checkout?store=${scope.storeSlug}${added.replace("?", "&")}`);
  redirect(`${base}/keranjang${added}`);
}

export async function addToCart(storeSlug: string, productPath: string, f: FormData) {
  await cartMutation(storeSlug, productPath, f, "add");
}

/** One form per line, two buttons: "Hapus" (`intent=remove`) is the same guarded mutation with quantity 0. */
export async function updateCart(storeSlug: string, f: FormData) {
  if (f.get("intent") === "remove") f.set("quantity", "0");
  await cartMutation(storeSlug, "/keranjang", f, "set");
}
