import type { MengantarRequestStatus, Provider, ReadinessGap } from "@bukalaris/db";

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
  pickup_area: "Alamat jemput belum diatur di menu Pengiriman.",
  pickup_registered: "Alamat jemput belum terdaftar di akun Mengantar ini.",
  order_fields: "Data akun AutoLaris belum lengkap.",
  sender_address: "Alamat pengirim belum diisi.",
  payment_only: "Profil khusus pembayaran dari AutoLaris belum dikonfirmasi.",
  production_off: "Pembayaran produksi belum diaktifkan Bukalaris; pakai sandbox dulu.",
};
/** The screen that settles a gap (N-08); a gap without one is settled in the same step of this page. */
export const gapHref: Partial<Record<ReadinessGap, string>> = { dedicated: "/seller/shipping/account", pickup_area: "/seller/shipping#pickup", pickup_registered: "/seller/shipping#pickup" };
/** T-241: a request for a Mengantar account, in the owner's words. */
export const requestStateText: Partial<Record<MengantarRequestStatus["state"], string>> = {
  queued: "Permintaanmu masuk antrean. Biasanya selesai dalam beberapa menit.",
  unknown: "Permintaan sudah dikirim. Kami memastikan dulu hasilnya ke Mengantar supaya tidak ada akun ganda.",
  key_pending: "Akunmu sudah ada. Kami sedang mengambil kuncinya.",
  restricted: "Permintaan ini perlu dicek tim Bukalaris. Hubungi kami, atau tempel kunci dari akun Mengantar milikmu.",
};
export const requestStopText: Record<string, string> = {
  store_inactive: "Tokomu sedang tidak aktif. Permintaan dilanjutkan setelah toko aktif lagi.",
  busy: "Mengantar sedang sibuk. Kami coba lagi otomatis.",
  owner_changed: "Pemilik toko atau email masuknya berubah, jadi permintaan akun dihentikan.",
};
export const requestFieldLabel = { name: "nama", email: "email", phone: "nomor HP" } as const;
export const savedLabel: Record<string, string> = {
  requested: "Permintaan terkirim. Kami kirim email kalau akunnya sudah terhubung.",
  request_cancelled: "Permintaan dibatalkan. Tidak ada data yang dikirim ke Mengantar.",
  request_woken: "Kami cek lagi sekarang.",
  reconnecting: "Kunci terbaru sedang diambil.",
  key: "Kunci lolos pengecekan dan tersimpan. Semua pemilik toko diberi tahu lewat email.",
  removed: "Kunci dihapus. Semua pemilik toko diberi tahu lewat email.",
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
