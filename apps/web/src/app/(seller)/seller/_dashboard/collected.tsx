import { rupiah } from "@/lib/format";
import type { MoneyRow } from "@/components/money-rows";
import { COLLECTED_METHOD_LABEL, type Collected } from "@bukalaris/db";
import { angka } from "./kpi";

/**
 * T-107 (ADR-0013 section 8): money a store on its own accounts received in the period, from order and payment state. It went straight into the
 * seller's AutoLaris and Mengantar accounts; Bukalaris shows a record, never a balance it holds. T-204 S-01: COD the courier took from the buyer is not in the
 * store yet, so it stands on its own row and never in "Uang masuk". The methods follow only when there are at least two. No links: the order list goes by the day of the order, this by the day of the payment.
 */
export function collectedRows(c: Collected): MoneyRow[] {
  const { withCourier } = c, orders = c.orders - withCourier.orders;
  const methods = c.byMethod.map((m) => (m.method === "cod" ? { ...m, orders: m.orders - withCourier.orders, amountIdr: m.amountIdr - withCourier.amountIdr } : m)).filter((m) => m.orders > 0);
  const held: MoneyRow[] = withCourier.orders > 0 ? [{ key: "courier", label: "COD ditagih kurir", count: `${angka(withCourier.orders)} pesanan`, value: rupiah(withCourier.amountIdr), testId: "collected-period-courier" }] : [];
  const row = (m: Collected["byMethod"][number]) => ({ key: m.method, count: `${angka(m.orders)} pesanan`, testId: `collected-period-${m.method}` });
  const total = <strong className="font-semibold" data-testid="collected-period-total">{rupiah(c.totalIdr - withCourier.amountIdr)}</strong>;
  const [only, ...more] = methods;
  if (only && more.length === 0) return [{ ...row(only), label: "Uang masuk", value: total }, ...held];
  return [
    { key: "in", label: "Uang masuk", count: orders > 0 ? `${angka(orders)} pesanan` : undefined, value: total },
    ...methods.map((m) => ({ ...row(m), label: COLLECTED_METHOD_LABEL[m.method], count: angka(m.orders), value: rupiah(m.amountIdr), part: true })),
    ...held,
  ];
}
