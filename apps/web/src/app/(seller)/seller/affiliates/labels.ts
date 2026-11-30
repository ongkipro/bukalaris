import type { CommissionStatus, MembershipStatus } from "@bukalaris/db";
import type { Tone } from "@/lib/status";

// SC-30, SC-35 to SC-37 (T-110): labels and tones of the affiliate enums. Pages never print a raw enum; a new value gets its row here first.

export const membershipLabel: Record<MembershipStatus, string> = { pending: "Menunggu tinjauan", active: "Aktif", rejected: "Ditolak", suspended: "Ditangguhkan" };
export const membershipTone: Record<MembershipStatus, Tone> = { pending: "warning", active: "success", rejected: "destructive", suspended: "secondary" };

export const commissionLabel: Record<CommissionStatus, string> = {
  pending: "Menunggu pesanan diterima",
  void: "Batal",
  payable: "Siap dibayar",
  paid: "Sudah dibayar",
  confirmed: "Dikonfirmasi afiliator",
  disputed: "Disanggah afiliator",
};
export const commissionTone: Record<CommissionStatus, Tone> = { pending: "secondary", void: "outline", payable: "warning", paid: "default", confirmed: "success", disputed: "destructive" };

export const offerLabel: Record<"active" | "paused" | "withdrawn", string> = { active: "Tarif khusus", paused: "Dikecualikan sementara", withdrawn: "Dikecualikan" };
export const offerTone: Record<"active" | "paused" | "withdrawn", Tone> = { active: "default", paused: "secondary", withdrawn: "outline" };

/** Basis points as an Indonesian percentage: 1000 → "10 %", 1250 → "12,5 %". */
export const persen = (bps: number) => `${(bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })} %`;

export const SAVED: Record<string, string> = {
  terms: "Syarat program afiliasi disetujui. Program sekarang bisa dibuka.",
  policy: "Pengaturan program afiliasi tersimpan.",
  offer: "Aturan produk tersimpan.",
  block: "Afiliator diblokir untuk toko ini. Komisi yang sudah tercatat tidak berubah.",
  unblock: "Blokir dicabut.",
  active: "Afiliator disetujui dan sekarang aktif.",
  rejected: "Pengajuan ditolak.",
  suspended: "Keanggotaan ditangguhkan. Komisi yang sudah tercatat tetap menjadi kewajiban toko.",
  payment: "Pembayaran tercatat. Komisi yang dibayar menunggu konfirmasi afiliator.",
  correction: "Koreksi tercatat dan ikut dihitung pada pembayaran berikutnya.",
  reversal: "Pembayaran dibatalkan. Komisinya kembali siap dibayar.",
};
