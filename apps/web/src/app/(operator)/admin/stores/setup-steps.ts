import type { OwnerBlocker, SellingBlocker } from "@bukalaris/db";

/** The setup steps with the words the seller reads on Beranda (`(seller)/seller/_dashboard/setup-checklist.tsx`), so both speak of the same step. */
export const SETUP_STEP_LABEL: Record<SellingBlocker, string> = {
  terms: "Setujui Ketentuan Penjual",
  mengantar_account: "Hubungkan akun Mengantar khusus toko ini",
  pickup: "Isi alamat jemput",
  couriers: "Nyalakan kurir dan COD",
  webhook: "Pasang webhook Mengantar",
  autolaris: "Hubungkan akun AutoLaris",
  bank_account: "Isi rekening bank",
  product: "Produk dijual",
};

const OWNER_LABEL: Record<OwnerBlocker, string> = {
  owner_undelivered: "Undangan pemilik ditolak",
  owner_expired: "Undangan pemilik kedaluwarsa",
  owner_waiting: "Menunggu pemilik menerima undangan",
  owner_none: "Belum ada undangan pemilik",
};
/** What keeps a store from selling, in one line. `stuck`: nothing happens until the operator invites the owner again. */
export const blockerText = (b: SellingBlocker | OwnerBlocker): { text: string; stuck: boolean } =>
  b in OWNER_LABEL ? { text: OWNER_LABEL[b as OwnerBlocker], stuck: b === "owner_undelivered" || b === "owner_expired" } : { text: `Belum: ${SETUP_STEP_LABEL[b as SellingBlocker]}`, stuck: false };
