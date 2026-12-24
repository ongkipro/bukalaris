import type { SellingBlocker } from "@bukalaris/db";

/** The setup steps with the words the seller reads on Beranda (`(seller)/seller/_dashboard/setup-checklist.tsx`), so both speak of the same step. */
export const SETUP_STEP_LABEL: Record<SellingBlocker, string> = {
  terms: "Setujui Ketentuan Penjual",
  mengantar_account: "Hubungkan akun Mengantar khusus toko ini",
  pickup: "Isi alamat pickup",
  couriers: "Nyalakan kurir dan COD",
  webhook: "Pasang webhook Mengantar",
  autolaris: "Hubungkan akun AutoLaris",
  bank_account: "Isi rekening bank",
  product: "Produk dijual",
};
