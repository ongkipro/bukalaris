"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { clientIp } from "@/lib/storefront";
import { placeChatOrder } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { cleanPhone, itemsOf } from "./items";

const FIELDS = ["idempotencyKey", "buyerName", "buyerPhone", "buyerEmail", "shippingAddress", "destinationAreaId", "destinationAreaLabel", "courier", "shippingQuote", "paymentMethod", "voucherCode"] as const;
export type ChatOrderState = { error?: string; /** What was typed, for a browser without JavaScript: there the page comes back empty. */ typed?: Partial<Record<(typeof FIELDS)[number], string>> };

/** C49: only these fields and the variant ids with their quantities cross; every amount is worked out on the server. */
export async function createChatOrderAction(_prev: ChatOrderState, f: FormData): Promise<ChatOrderState> {
  const typed = Object.fromEntries(FIELDS.map((k) => [k, String(f.get(k) ?? "")]));
  let orderId: number;
  try {
    await requirePortalCsrf(f);
    const items = itemsOf(Object.fromEntries(f));
    ({ orderId } = await placeChatOrder(await sellerScope(), { ...typed, buyerPhone: cleanPhone(typed.buyerPhone!), voucherCode: typed.voucherCode || undefined, items }, undefined, { clientIp: await clientIp() }));
  } catch (err) {
    return { error: userError(err), typed };
  }
  redirect(`/seller/orders/${orderId}?saved=chat`);
}
