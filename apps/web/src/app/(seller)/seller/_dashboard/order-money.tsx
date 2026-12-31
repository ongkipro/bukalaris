import type { SharePart } from "@/components/charts/share-bar";
import type { MoneyRow } from "@/components/money-rows";
import { rupiah } from "@/lib/format";
import type { MoneyState, OrderMoneyStates } from "@bukalaris/db";
import { ordersHref } from "../analytics/range.mts";
import { angka } from "./kpi";

/** What a seller asks about an order's money: it reached the store (paid ahead, or COD the store marked as paid out), the courier took it and still has to pay it out, the courier still has to collect it, the buyer still has to pay, or the parcel came back (T-204 S-01). */
const GROUPS: readonly { key: string; label: string; hue: NonNullable<SharePart["hue"]>; states: readonly MoneyState[] }[] = [
  { key: "paid", hue: "done", label: "Sudah dibayar", states: ["prepaid_paid", "cod_paid_out"] },
  { key: "cod_collected", hue: "ship", label: "COD ditagih kurir", states: ["cod_collected"] },
  { key: "cod_outstanding", hue: "confirm", label: "COD belum ditagih", states: ["cod_outstanding"] },
  { key: "prepaid_unpaid", hue: "unpaid", label: "Belum dibayar", states: ["prepaid_unpaid"] },
  { key: "returned", hue: "return", label: "Diretur", states: ["returned"] },
];

/** Who holds the money, only while the platform still holds some of it: otherwise the income above says it. */
export const held = (m: OrderMoneyStates) => (m.platformHeldOrders === 0 ? null : m.platformHeldOrders === m.orderValue.orders ? "Uangnya diterima lewat Bukalaris; saldonya ada di Keuangan." : `${angka(m.platformHeldOrders)} pesanan lama dibayar lewat Bukalaris; sisanya langsung ke akun tokomu.`);

/**
 * T-89, T-180: what the orders made in the period are worth to the buyer (goods, shipping and fees) and where that money is; the parts add up to the
 * total. Cancelled orders are left out, so the number of orders is the one of the sales panel. Null without any.
 */
export function orderMoney(m: OrderMoneyStates, days?: { fromDay: string; toDay: string }): { orders: number; total: number; parts: SharePart[] } | null {
  const orders = GROUPS.reduce((n, g) => n + g.states.reduce((k, s) => k + m.states[s].orders, 0), 0);
  const hrefOf = (key: string) => {
    if (!days) return undefined;
    if (key === "prepaid_unpaid") return ordersHref(days, { status: "awaiting_payment" });
    if (key === "returned") return ordersHref(days, { status: "returned" });
    return undefined;
  };
  const parts = GROUPS.map((g) => ({ key: g.key, label: g.label, hue: g.hue, href: hrefOf(g.key), value: g.states.reduce((n, s) => n + m.states[s].amountIdr, 0) })).filter((p) => p.value > 0);
  return orders > 0 ? { orders, total: parts.reduce((n, p) => n + p.value, 0), parts } : null;
}

/** Refunds paid back in the period, whatever the day of the order; beside the income, never netted. */
export const refundRows = ({ refunded }: OrderMoneyStates): MoneyRow[] =>
  refunded.refunds > 0 ? [{ key: "refund", label: "Refund", count: `${angka(refunded.refunds)} refund`, value: <>−{rupiah(refunded.amountIdr)}</>, testId: "money-refunded" }] : [];
