import { LIST_PARAMS, openedFrom } from "../opened-from";

export const INVOICE_STATUS = [["pending", "Menunggu"], ["claimed", "Menunggu dicek"], ["paid", "Dibayar"], ["void", "Dibatalkan"]] as const;

/** The filter in an address of the invoice list, as `consoleInvoices` takes it. */
export const invoiceListFilter = (sp: Record<string, unknown>) => ({
  status: INVOICE_STATUS.find(([s]) => s === sp.status)?.[0],
  q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
  storeId: typeof sp.store === "string" && /^[1-9]\d{0,14}$/.test(sp.store) ? Number(sp.store) : undefined,
});

/** An invoice opens from the invoice list or from the faktur register; Back goes to the one it came from. */
export const invoiceFrom = (back: unknown) => {
  const faktur = typeof back === "string" && /^\/admin\/billing\/faktur(\?|$)/.test(back);
  if (!faktur) return { faktur, ...openedFrom(back, "/admin/billing", LIST_PARAMS.invoices) };
  const from = openedFrom(back, "/admin/billing/faktur", LIST_PARAMS.faktur);
  // `openedAt` leaves a list without parameters out of the address, which would lead back to the invoice list.
  return { faktur, ...from, to: (path: string) => `${path}?back=${encodeURIComponent(from.href)}` };
};
