import type { BlockType, LpAccent, LpFontScale } from "@bukalaris/db";

// Indonesian labels for the builder's enums (one place, like lib/status.ts for the admin enums).
export const blockLabel: Record<BlockType, string> = {
  hero: "Hero (judul utama)",
  text: "Teks",
  image: "Gambar",
  video: "Video YouTube",
  benefits: "Daftar manfaat",
  testimonials: "Testimoni",
  faq: "Pertanyaan umum (FAQ)",
  cta: "Tombol ajakan",
  order: "Bagian pemesanan",
};
export const accentLabel: Record<LpAccent, string> = { ink: "Hitam", teal: "Toska", emerald: "Hijau", amber: "Kuning", rose: "Merah muda", indigo: "Biru" };
export const fontScaleLabel: Record<LpFontScale, string> = { compact: "Ringkas", regular: "Normal", large: "Besar" };
