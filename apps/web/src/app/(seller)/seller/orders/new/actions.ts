"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { rupiah } from "@/lib/format";
import { clientIp } from "@/lib/storefront";
import { DomainError, placeChatOrder, previewChatOrder, type CheckoutTotal } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { choiceKey, cleanPhone, itemsOf } from "./items";

const FIELDS = ["idempotencyKey", "buyerName", "buyerPhone", "buyerEmail", "shippingAddress", "destinationAreaId", "destinationAreaLabel", "courier", "shippingQuote", "paymentMethod", "voucherCode"] as const;
export type ChatOrderState = { error?: string; /** What was typed, for a browser without JavaScript: there the page comes back empty. */ typed?: Partial<Record<(typeof FIELDS)[number], string>>; /** The server's calculation and the choices it was made for. */ quote?: { of: string; total: CheckoutTotal } };

/**
 * C49: only these fields and the variant ids with their quantities cross; every amount is worked out on the server. `shownTotal` is the total the member had
 * in view: nothing is saved without one, and nothing when the order would cost something else (S-06). The new calculation comes back instead.
 */
export async function createChatOrderAction(_prev: ChatOrderState, f: FormData): Promise<ChatOrderState> {
  const typed = Object.fromEntries(FIELDS.map((k) => [k, String(f.get(k) ?? "")]));
  const [shown, session, replaces, seenAt] = ["shownTotal", "cartSession", "replaces", "seenAt"].map((k) => String(f.get(k) ?? "")) as [string, string, string, string];
  const save = replaces ? "simpan" : "catat";
  let orderId: number;
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    const input = { ...typed, buyerPhone: cleanPhone(typed.buyerPhone!), voucherCode: typed.voucherCode || undefined, items: itemsOf(Object.fromEntries(f)) };
    const ctx = { clientIp: await clientIp() };
    const quote = async () => ({ of: choiceKey({ courier: typed.courier!, method: typed.paymentMethod!, voucher: typed.voucherCode!, items: input.items }), total: await previewChatOrder(scope, input, undefined, ctx) });
    if (f.get("step") === "hitung") return { typed, quote: await quote() };
    if (!/^\d{1,15}$/.test(shown)) return { typed, quote: await quote(), error: `Cek totalnya dulu, lalu ${save}.` };
    try {
      ({ orderId } = await placeChatOrder(scope, input, undefined, ctx, { shownTotal: Number(shown), cartSession: session ? Number(session) : undefined, replaces: replaces ? { id: Number(replaces), seenAt: Number(seenAt) } : undefined }));
    } catch (err) {
      if (!(err instanceof DomainError && err.code === "total_changed")) throw err;
      const now = await quote();
      return { typed, quote: now, error: `Totalnya sekarang ${rupiah(now.total.total)}. Cek lagi, lalu ${save}.` };
    }
  } catch (err) {
    return { error: userError(err), typed };
  }
  redirect(`/seller/orders/${orderId}?saved=${replaces ? "diubah" : "chat"}`);
}
