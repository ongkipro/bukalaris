export const INVOICE_STATUS = [["pending", "Menunggu"], ["paid", "Dibayar"], ["void", "Dibatalkan"]] as const;

/** The filter in an address of the invoice list, as `consoleInvoices` takes it. */
export const invoiceListFilter = (sp: Record<string, unknown>) => ({
  status: INVOICE_STATUS.find(([s]) => s === sp.status)?.[0],
  q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
  storeId: typeof sp.store === "string" && /^[1-9]\d{0,14}$/.test(sp.store) ? Number(sp.store) : undefined,
});
