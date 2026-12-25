/**
 * Single source of truth for Bukalaris public plan pricing, trial, grace period, and PPN 11%.
 * The lead connects these figures to the billing plan (`packages/db/src/billing/`).
 */

export const PLAN_TRIAL_DAYS = 14;
export const PLAN_GRACE_DAYS = 3;
export const PLAN_SALES_CUT_PERCENT = 0;
export const PLAN_VAT_RATE = 0.11;
export const PLAN_VAT_PERCENT = 11;

export type BillingTerm = {
  months: 1 | 3 | 6 | 12;
  label: string;
  baseIdr: number;
  monthlyEquivalentIdr?: number;
  totalWithVatIdr: number;
  highlight?: string;
};

export const BILLING_TERMS: readonly BillingTerm[] = [
  {
    months: 1,
    label: "1 bulan",
    baseIdr: 125_000,
    totalWithVatIdr: 138_750,
  },
  {
    months: 3,
    label: "3 bulan",
    baseIdr: 360_000,
    monthlyEquivalentIdr: 120_000,
    totalWithVatIdr: 399_600,
  },
  {
    months: 6,
    label: "6 bulan",
    baseIdr: 690_000,
    monthlyEquivalentIdr: 115_000,
    totalWithVatIdr: 765_900,
  },
  {
    months: 12,
    label: "12 bulan",
    baseIdr: 1_250_000,
    totalWithVatIdr: 1_387_500,
    highlight: "Bayar 10 bulan, pakai 12 bulan",
  },
] as const;

export const STARTING_TERM = BILLING_TERMS[0]!;
export const ANNUAL_TERM = BILLING_TERMS[3]!;

/** Format integer IDR in EYD V marketing form, e.g. `Rp125.000`. */
export function formatIdr(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString("id-ID")}`;
}

export const VAT_NOTE = "belum termasuk PPN 11%";
