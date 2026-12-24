// T-202: how one stored amount is written on a bill and typed into Coretax. PMK 131/2024 Pasal 3: 12% of "DPP nilai lain", which is 11/12 of the price. The stored amounts
// come from the effective policy (vat.ts) and never from here: these numbers only take the stored rate apart, and a bill they do not fit keeps its plain form.
const EFFECTIVE = 1100; // basis points, the stored rate this form stands for
const PART = 11, WHOLE = 12, STATED = 12, PERCENT = 100;
/** Half up to a whole rupiah, on integers. */
const share = (amount: number, part: number, whole: number) => Math.floor((amount * part * 2 + whole) / (whole * 2));
export const PRICE_STEP_IDR = 100;

export type InvoiceBreakdown = {
  priceIdr: number; ppnIdr: number; totalIdr: number;
  /** The base the rate is applied to: DPP nilai lain in the legal form, otherwise the price itself. */
  baseIdr: number;
  /** The rate as it is written beside that base, in basis points; null when the bill carries none. */
  rateBps: number | null;
  /** DPP nilai lain applies. */
  legal: boolean;
};

export function invoiceBreakdown(i: { dppIdr: number; ppnIdr: number; totalIdr: number; ppnRateBps: number | null }): InvoiceBreakdown {
  const amounts = { priceIdr: i.dppIdr, ppnIdr: i.ppnIdr, totalIdr: i.totalIdr };
  const baseIdr = share(i.dppIdr, PART, WHOLE);
  const legal = i.ppnRateBps === EFFECTIVE && share(baseIdr, STATED, PERCENT) === i.ppnIdr;
  return legal ? { ...amounts, baseIdr, rateBps: STATED * PERCENT, legal } : { ...amounts, baseIdr: i.dppIdr, rateBps: i.ppnRateBps, legal };
}
