import type { Provider, ReadinessGap } from "@bukalaris/db";

// One Indonesian label per value of the provider-account screen (SC-32). The screen names Mengantar and AutoLaris on purpose: the seller
// connects their OWN accounts (ADR-0013 section 8).

export const providerName: Record<Provider, string> = { mengantar: "Mengantar", autolaris: "AutoLaris" };
export const environmentLabel = { sandbox: "Sandbox (uji coba)", production: "Produksi" } as const;
export const checkLabel: Record<string, string> = {
  ready: "Berhasil",
  AUTH_FAILED: "Kunci ditolak penyedia",
  PROVIDER_UNAVAILABLE: "Penyedia tidak bisa dihubungi",
  INVALID_RESPONSE: "Jawaban penyedia tidak terbaca",
};
export const gapLabel: Record<ReadinessGap, string> = {
  key: "Kunci API belum dihubungkan.",
  check: "Pengecekan terakhir gagal. Tekan Cek sekarang setelah masalahnya beres.",
  dedicated: "Akun Mengantar belum dikonfirmasi khusus toko ini (Pengiriman → Akun Mengantar).",
  pickup_area: "Area pickup belum diatur di menu Pengiriman.",
  pickup_registered: "Alamat pickup belum terdaftar di akun Mengantar ini.",
  order_fields: "Data akun AutoLaris belum lengkap.",
  sender_address: "Alamat pengirim belum diisi.",
  payment_only: "Profil khusus pembayaran dari AutoLaris belum dikonfirmasi.",
  production_off: "Pembayaran produksi belum diaktifkan Bukalaris; pakai sandbox dulu.",
};
/** The screen that settles a gap (N-08); a gap without one is settled in the same step of this page. */
export const gapHref: Partial<Record<ReadinessGap, string>> = { dedicated: "/seller/shipping/account", pickup_area: "/seller/shipping#pickup", pickup_registered: "/seller/shipping#pickup" };
export const savedLabel: Record<string, string> = {
  key: "Kunci lolos pengecekan dan tersimpan. Semua pemilik toko diberi tahu lewat e-mail.",
  removed: "Kunci dihapus. Semua pemilik toko diberi tahu lewat e-mail.",
  check: "Pengecekan berhasil: kunci tersimpan bisa dipakai.",
  details: "Data akun AutoLaris tersimpan.",
  preferences: "Pengaturan pembayaran tersimpan.",
  confirmed: "Pembayaran dikonfirmasi manual dan tercatat. Catatan ini tidak bisa diubah.",
  recheck: "Pengecekan status dijadwalkan. Muat ulang halaman sebentar lagi.",
  bank_added: "Rekening ditambahkan.",
  bank_removed: "Rekening dihapus. Pesanan lama tetap menampilkan rekening itu.",
  bank_settings: "Pengaturan transfer bank tersimpan.",
  terms_accepted: "Persetujuan syarat penjual tercatat.",
};
export const feeBearerLabel = { buyer: "Pembeli (tagihan = total pesanan + biaya)", seller: "Penjual (tagihan = total pesanan)" } as const;
export const attemptStateLabel = (a: { status: string; requestState: string; expiresAt: Date; manual: unknown }, now = new Date()): { label: string; tone: "success" | "warning" | "secondary" | "destructive" } => {
  if (a.status === "paid") return { label: "Lunas (AutoLaris)", tone: "success" };
  if (a.manual) return { label: "Dikonfirmasi manual", tone: "success" };
  if (a.requestState === "failed") return { label: "Tagihan gagal dibuat", tone: "destructive" };
  if (a.requestState === "unknown") return { label: "Sedang diperiksa", tone: "warning" };
  if (a.requestState === "in_progress") return { label: "Sedang disiapkan", tone: "secondary" };
  return a.expiresAt <= now ? { label: "Kedaluwarsa", tone: "secondary" } : { label: "Menunggu pembayaran", tone: "warning" };
};
export const anomalyLabel = { second_settled: "Pembeli membayar dua kali. Kembalikan kelebihannya ke pembeli dari akunmu.", paid_after_close: "Dibayar setelah pesanan ditutup. Kembalikan dana ke pembeli dari akunmu." } as const;
