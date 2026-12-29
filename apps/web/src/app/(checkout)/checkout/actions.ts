"use server";

import { requireCartCsrf } from "@/lib/auth-csrf";

import { captureCheckoutSession, checkoutPromotionPreview, db, defaultProviders, DomainError, getBuyerOrder, placeOrder, areaPlace, type AreaPlace, requestPaymentCheck, resolveBuyerOrder, retryOrderPayment, searchDestinationAreas, storefrontScope, type CheckoutTotal } from "@bukalaris/db";
import { userError, withError } from "@/lib/errors";
import { log } from "@/lib/log";
import { referralContext } from "@/lib/referral";
import { requestSignalContext } from "@/lib/signals";
import { cartCookie, checkoutCart, clientIp, cookieOpts, ORDER_COOKIE, servesStore } from "@/lib/storefront";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const FIELDS = ["idempotencyKey", "buyerName", "buyerPhone", "buyerEmail", "shippingAddress", "destinationAreaId", "destinationAreaLabel", "courier", "paymentMethod", "paymentChannel", "voucherCode", "shippingQuote"] as const;

export type VoucherPreview = { error: string } | CheckoutTotal;
/** Areas for the destination field while the buyer types: the page's own search, with the same limits per store and per address. */
export async function searchAreas(store: string, q: string): Promise<{ areas: ({ id: string } & AreaPlace)[] } | { error: string }> {
  const ctx = typeof q === "string" ? await checkoutCart(store) : null;
  if (!ctx?.cartId) return { error: "Keranjang tidak ditemukan. Muat ulang halaman ini." };
  try {
    const areas = await searchDestinationAreas(q.slice(0, 100), undefined, ctx.scope, { clientIp: await clientIp() });
    return { areas: areas.map(({ id, label }) => ({ id, ...areaPlace(label) })) };
  } catch (err) {
    return { error: userError(err) };
  }
}

/** Read-only: same rules and quote as submit, no stock or quota reservation, and the cart is never changed. */
export async function previewVoucher(f: FormData): Promise<VoucherPreview> {
  const ctx = await checkoutCart(f.get("store"));
  if (!ctx) return { error: "Toko tidak tersedia." };
  const { cartId } = ctx;
  try {
    const r = await checkoutPromotionPreview(db(), cartId, Object.fromEntries(["buyerPhone", "voucherCode", "destinationAreaId", "courier", "paymentMethod"].map((k) => [k, String(f.get(k) ?? "")])), { clientIp: await clientIp() });
    // T-107 review minor 1: a COD fee the buyer bears is in the total shown, as on the confirmation and the order-status page.
    return { goodsDiscount: r.goodsDiscount, shippingDiscount: r.shippingDiscount, shipping: r.shippingCharged, codFee: r.codFeeIdr, total: r.payable + r.codFeeIdr, subtotal: r.subtotal };
  } catch (err) {
    return { error: userError(err) };
  }
}

/**
 * T-45: debounced progress of the contact fields (PR-25). Best effort and silent: a refused, limited or failed capture never blocks the buyer,
 * and nothing but the four contact fields is read from the form (price, store and cart come from the server).
 */
export async function captureProgress(f: FormData): Promise<void> {
  if (!(f instanceof FormData)) return;
  try {
    const ctx = await checkoutCart(f.get("store"));
    if (!ctx) return;
    const { scope, cartId } = ctx;
    await requireCartCsrf(scope, f);
    await captureCheckoutSession(db(), cartId, Object.fromEntries(["buyerName", "buyerPhone", "buyerEmail", "shippingAddress"].map((k) => [k, String(f.get(k) ?? "")])), { clientIp: await clientIp() });
  } catch {
    // Capture is optional; the order flow does not depend on it.
  }
}

export async function submitCheckout(f: FormData) {
  if (!(f instanceof FormData)) redirect("/checkout");
  const jar = await cookies();
  const ctx = await checkoutCart(f.get("store"));
  if (!ctx) {
    // The store was suspended after the page was rendered, or the host does not serve it: still one terminal line (OBS-2, T-152).
    void log("info", "checkout rejected", { module: "checkout", operation: "checkout.submit", outcome: "rejected", code: "store_unavailable" });
    redirect("/checkout");
  }
  const { scope, cartId } = ctx;
  // On failure the buyer lands back on the same step: chosen area kept via the search params.
  const params = new URLSearchParams({ store: scope.storeSlug });
  for (const k of ["q", "kec", "destinationAreaId"] as const) if (f.get(k)) params.set(k === "destinationAreaId" ? "area" : k, String(f.get(k)));
  const back = `/checkout?${params}`;
  const cart = cartCookie(scope.storeId);
  // Only the whitelisted fields cross the boundary; any price/total in the form is ignored.
  const input = Object.fromEntries(FIELDS.map((k) => [k, String(f.get(k) ?? "")]));
  let placed: { orderId: number; replayed: boolean } | undefined;
  let error: string | undefined;
  let code: string | undefined;
  try {
    // T-97: a duplicate submit of this same rendered form after the order was created is accepted only as an idempotent replay.
    await requireCartCsrf(scope, f, { idempotentCheckout: true });
    placed = await placeOrder(db(), cartId, input, undefined, { clientIp: await clientIp(), signal: await requestSignalContext(), referral: await referralContext() });
  } catch (err) {
    error = userError(err);
    code = err instanceof DomainError ? err.code : "invalid_input";
  }
  // OBS-2 (T-152): one terminal line per submit, from bounded values only, never from the buyer's input. It goes to stdout for a collector:
  // the Log System keeps faults, and an unexpected failure is rethrown by `userError` above and recorded by `onRequestError`.
  const outcome = !placed ? "rejected" : placed.replayed ? "replayed" : "created";
  void log("info", `checkout ${outcome}`, { module: "checkout", operation: "checkout.submit", store_id: scope.storeId, outcome, order_id: placed?.orderId, code });
  if (error || !placed) redirect(withError(back, error ?? "Checkout gagal."));
  jar.set(ORDER_COOKIE, cartId!, cookieOpts);
  jar.delete(cart);
  redirect(`/checkout/confirmation?order=${placed.orderId}`);
}

/**
 * T-106: "check now" and "new instruction" on the confirmation page. The authority is the order cookie of the cart the order came from (the
 * same check as the page itself) plus the cart CSRF token of the store; the services re-check the order, the limits and the method rules.
 */
async function confirmationPayment(orderId: number, f: FormData, op: (ref: { storeId: number; orderId: number }, ip: string | undefined) => Promise<unknown>, saved: string) {
  const back = `/checkout/confirmation?order=${orderId}`;
  let target = `${back}&saved=${saved}`;
  try {
    const cartId = (await cookies()).get(ORDER_COOKIE)?.value;
    const o = cartId ? await getBuyerOrder(db(), orderId, cartId) : null;
    const scope = o ? await storefrontScope(db(), o.storeSlug) : null;
    const ref = cartId ? await resolveBuyerOrder(db(), { orderId, cartId }) : null;
    // A store host acts only for its own store's order (T-103).
    if (!o || !scope || !ref || !(await servesStore(o.storeSlug))) throw new DomainError("not_found", "Pesanan tidak ditemukan.");
    await requireCartCsrf(scope, f);
    await op(ref, await clientIp());
  } catch (err) {
    target = withError(back, userError(err));
  }
  redirect(target);
}
export async function recheckPaymentAction(orderId: number, f: FormData) {
  await confirmationPayment(orderId, f, (ref, ip) => requestPaymentCheck(db(), ref, { clientIp: ip }), "recheck");
}
export async function retryPaymentAction(orderId: number, f: FormData) {
  await confirmationPayment(orderId, f, (ref, ip) => retryOrderPayment(db(), ref, defaultProviders().payment, { clientIp: ip }), "retry");
}
