import { listReturn } from "@/lib/paging";
import { paymentShortLabel } from "@/lib/status";
import { LATE_HOURS, ORDER_SEARCH_MAX, ORDER_SOURCES, ORDER_STATUSES, orderDays, SHIP_QUEUE_STATES, VERY_LATE_HOURS, type LateHours, type OrderSort, type OrderStatus, type ShipQueueState } from "@bukalaris/db";
import { BOARD_WORK, ORDER_TABS, returnTab, returnTabFilter, tabOf } from "./tabs";

/** What narrows the list and the board besides the tab; `""` for a part that is not set. It lives in the address. */
export type Narrowing = { q: string; payment: string; courier: string; period: string; source: string; voucher?: number; /** What a report counted: `counted` = no test order and none cancelled, `real` = no test order. */ counted?: boolean; real?: boolean; /** Unpaid transfers with a proof to check. */ bukti?: boolean; /** Returned orders whose goods wait for a check. */ retur?: boolean; /** Orders that wait for the store for at least this many hours (T-201). */ telat?: LateHours; /** The other orders with the phone number of this order. */ sameBuyer?: number };
const isStatus = (s: unknown): s is OrderStatus => typeof s === "string" && (ORDER_STATUSES as readonly string[]).includes(s);

/** The filter in an address of the order list; the list and its CSV read it the same way. A part that is not a known value counts as not set. */
export function narrowingOf(sp: Record<string, unknown>) {
  const status = isStatus(sp.status) ? sp.status : undefined;
  const tab = status ? tabOf(status) : (ORDER_TABS.find((t) => t.value === sp.tab) ?? ORDER_TABS[0]);
  const own = typeof sp.from === "string" && typeof sp.to === "string" ? `${sp.from}..${sp.to}` : undefined; // the two date fields
  const period = own ?? sp.period;
  const narrowing: Narrowing = {
    q: typeof sp.q === "string" ? sp.q.trim().slice(0, ORDER_SEARCH_MAX) : "",
    payment: typeof sp.payment === "string" && Object.hasOwn(paymentShortLabel, sp.payment) ? sp.payment : "",
    courier: typeof sp.courier === "string" ? sp.courier.trim().slice(0, 40) : "",
    period: typeof period === "string" && orderDays(period) ? period : "",
    source: typeof sp.source === "string" && ([...ORDER_SOURCES, "unknown"] as string[]).includes(sp.source) ? sp.source : "",
    ...(typeof sp.voucher === "string" && /^[1-9]\d{0,14}$/.test(sp.voucher) && { voucher: Number(sp.voucher) }),
    ...(sp.counted === "1" && { counted: true }),
    ...(sp.real === "1" && { real: true }),
    ...(sp.bukti === "1" && { bukti: true }),
    ...(sp.retur === "1" && { retur: true }),
    ...(sp.telat === String(LATE_HOURS) && { telat: LATE_HOURS }),
    ...(sp.telat === String(VERY_LATE_HOURS) && { telat: VERY_LATE_HOURS }),
    ...(typeof sp.sameBuyer === "string" && /^[1-9]\d{0,14}$/.test(sp.sameBuyer) && { sameBuyer: Number(sp.sameBuyer) }),
  };
  const sort: OrderSort | undefined = sp.sort === "oldest" ? "oldest" : undefined;
  return { status, tab, narrowing, sort, /** "Pilih tanggal" was chosen, or the days typed cannot be used. */ pickDays: (sp.period === PICK_DAYS || own !== undefined) && !narrowing.period, badDays: own !== undefined && !narrowing.period };
}
export const PICK_DAYS = "pilih";
export const queryOf = (params: Record<string, string | number | boolean | undefined>) => new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v ? [[k, v === true ? "1" : String(v)]] : [])));
/** The same list view as an address query: `status` wins over the tab it belongs to. */
export const viewOf = ({ status, tab, narrowing, sort }: Pick<ReturnType<typeof narrowingOf>, "status" | "tab" | "narrowing" | "sort">) => ({ tab: status ? undefined : tab.value, status, ...narrowing, sort });

export const LIST = "/seller/orders";
/** The orders behind a count of `sellerWaiting().late`, the oldest first. */
export const lateHref = (telat: LateHours) => `${LIST}?telat=${telat}&sort=oldest`;
/** One order, opened from `here`: the detail reads the list's filter back from the address (`listReturn`). */
export const orderHref = (id: number, here: string, anchor?: string) => `${LIST}/${id}${here === LIST ? "" : `?back=${encodeURIComponent(here)}`}${anchor ? `#${anchor}` : ""}`;
const KNOWN = ["tab", "status", "q", "payment", "courier", "period", "source", "voucher", "counted", "real", "bukti", "retur", "telat", "sameBuyer", "sort", "cursor", "view", "kolom"];
/** The filter in an address of the shipping queue. No `state` is every parcel. */
export const shipView = (sp: Record<string, unknown>) => ({
  state: (SHIP_QUEUE_STATES as readonly unknown[]).includes(sp.state) ? (sp.state as ShipQueueState) : undefined,
  courier: typeof sp.courier === "string" && sp.courier.trim() ? sp.courier.trim().slice(0, 40) : undefined,
  q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
});
/** The list an order was opened from (`?back=` of `orderHref`), and that list's filter when its neighbours can be read; nothing else in the value is followed. */
export function openedFrom(back: unknown) {
  const path = typeof back === "string" ? back.split("?")[0] : "";
  const queryAt = (href: string) => Object.fromEntries(new URLSearchParams(href.split("?")[1]));
  if (path === `${LIST}/ship`) {
    const href = listReturn(back, path);
    return { href, label: "Pengiriman massal", queue: shipView(queryAt(href)) };
  }
  if (path === `${LIST}/returns`) {
    const href = listReturn(back, path);
    const asked = queryAt(href);
    const { narrowing, sort } = narrowingOf(asked);
    return { href, label: "Retur", list: { ...narrowing, ...returnTabFilter(returnTab(asked.tab)), sort } };
  }
  if (path === "/seller/finance/income") return { href: listReturn(back, path), label: "Penghasilan" };
  const href = listReturn(back, LIST, KNOWN);
  const sp = queryAt(href);
  const { status, tab, narrowing, sort } = narrowingOf(sp);
  const column = sp.view === "board" ? BOARD_WORK.find((c) => c.id === sp.kolom) : undefined;
  return { href, label: sp.view === "board" ? "Papan pesanan" : "Semua pesanan", list: { ...narrowing, status: column?.statuses ?? status ?? tab.statuses, sort: column ? ("oldest" as const) : sort } };
}
