import type { Hue } from "@/lib/status";
import type { OrderStatus } from "@bukalaris/db";

/** The order list by what has to be done next (D-88), in the order a parcel travels. Links with one exact `?status=` (the dashboard) open the tab it belongs to. */
export const ORDER_TABS = [
  { value: "", label: "Semua", statuses: [] },
  { value: "konfirmasi", label: "Perlu konfirmasi", statuses: ["awaiting_confirmation", "on_hold"] },
  { value: "belum-bayar", label: "Belum dibayar", statuses: ["awaiting_payment"] },
  { value: "perlu-dikirim", label: "Perlu dikirim", statuses: ["placed", "processing"] },
  { value: "dikirim", label: "Dikirim", statuses: ["shipped"] },
  { value: "selesai", label: "Selesai", statuses: ["completed"] },
  { value: "batal", label: "Batal & retur", statuses: ["cancelled", "returned"] },
] as const satisfies readonly { value: string; label: string; statuses: readonly OrderStatus[] }[];

/** The orders that ended without a sale; `only` keeps the ones the store still has to do something for. */
export const RETURN_TABS = [
  { value: "", label: "Semua", statuses: ["cancelled", "returned"] },
  { value: "refund", label: "Perlu refund", statuses: ["cancelled", "returned"], only: "refund" },
  { value: "dicek", label: "Perlu dicek", statuses: ["returned"], only: "retur" },
  { value: "cancelled", label: "Dibatalkan", statuses: ["cancelled"] },
  { value: "returned", label: "Diretur", statuses: ["returned"] },
] as const satisfies readonly ReturnTab[];
type ReturnTab = { value: string; label: string; statuses: readonly OrderStatus[]; only?: "refund" | "retur" };
export const returnTab = (value: unknown): ReturnTab => RETURN_TABS.find((t) => t.value === value) ?? RETURN_TABS[0];
/** What a tab asks of the order list. */
export const returnTabFilter = ({ statuses, only }: ReturnTab) => ({ status: statuses, ...(only && { [only]: true }) });

export const tabOf = (status: OrderStatus) => ORDER_TABS.find((t) => (t.statuses as readonly OrderStatus[]).includes(status)) ?? ORDER_TABS[0];

type BoardColumn = { id: string; label: string; statuses: readonly OrderStatus[]; hue: Hue; /** The column a card's own next step leads to. */ next?: string; /** The same orders in the list. */ list: { tab?: string; status?: OrderStatus } };
/** The columns of work on the board, in the order a parcel travels. */
export const BOARD_WORK: readonly BoardColumn[] = [
  { id: "konfirmasi", label: "Perlu konfirmasi", statuses: ["awaiting_confirmation", "on_hold"], hue: "confirm", next: "baru", list: { tab: "konfirmasi" } },
  { id: "baru", label: "Siap diproses", statuses: ["placed"], hue: "new", next: "proses", list: { status: "placed" } },
  { id: "proses", label: "Siap dikirim", statuses: ["processing"], hue: "process", next: "kirim", list: { status: "processing" } },
  { id: "kirim", label: "Dikirim", statuses: ["shipped"], hue: "ship", list: { tab: "dikirim" } },
];
/** Where nothing waits for the seller: only a heading with its number. */
export const BOARD_ENDS: readonly BoardColumn[] = [
  { id: "bayar", label: "Belum dibayar", statuses: ["awaiting_payment"], hue: "unpaid", list: { tab: "belum-bayar" } },
  { id: "selesai", label: "Selesai", statuses: ["completed"], hue: "done", list: { tab: "selesai" } },
];
