/**
 * C08: starter texts for the pages a new store needs. They hold questions, never answers: every period, cost and promise is the seller's to
 * write, so each is a visible blank. A page with a blank left is refused at publishing (`createPage`, `updatePage`).
 */
/** Capitals only: "[isi: 3 pcs]" is ordinary seller text about the contents of a package. */
const BLANK = /\[\s*ISI\s*:[^\]\n]*\]?/;
/** The first blank still in the text, as the seller sees it. */
export const firstBlank = (text: string): string | undefined => BLANK.exec(text)?.[0];

export const PAGE_STARTERS = {
  tentang: {
    label: "Tentang kami",
    slug: "tentang-kami",
    body: (store: string) => `${store} menjual [ISI: jenis produk yang dijual].

# Cerita toko

[ISI: siapa yang menjalankan toko ini dan bagaimana mulainya]

# Lokasi dan jam layanan

- Dikirim dari: [ISI: kota asal pengiriman]
- Jam balas pesan: [ISI: hari dan jam]`,
  },
  pengembalian: {
    label: "Pengembalian barang",
    slug: "kebijakan-pengembalian",
    body: (store: string) => `Aturan pengembalian untuk pesanan di ${store}.

# Kapan barang bisa dikembalikan

- Barang rusak atau salah kirim: [ISI: bisa atau tidak, dan syaratnya]
- Ukuran tidak pas atau berubah pikiran: [ISI: bisa atau tidak, dan syaratnya]
- Batas waktu pengajuan: [ISI: berapa hari sejak paket diterima]
- Barang yang tidak bisa dikembalikan: [ISI: jenis barang, atau tulis tidak ada]

# Cara mengajukan

- Hubungi toko lewat: [ISI: nomor WhatsApp atau e-mail]
- Sertakan nomor pesanan dan [ISI: bukti yang diminta, misalnya foto barang]

# Ongkos kirim dan penggantian

- Ongkos kirim pengembalian ditanggung: [ISI: toko atau pembeli]
- Bentuk penggantian: [ISI: tukar barang atau uang kembali]
- Uang pesanan COD dikembalikan lewat: [ISI: caranya]
- Lama proses: [ISI: berapa hari setelah barang diterima toko]`,
  },
  kontak: {
    label: "Kontak",
    slug: "kontak",
    body: (store: string) => `Cara menghubungi ${store}.

- WhatsApp: [ISI: nomor WhatsApp toko]
- E-mail: [ISI: alamat e-mail, atau hapus baris ini]
- Alamat: [ISI: alamat toko, atau hapus baris ini]
- Jam layanan: [ISI: hari dan jam]

Untuk pertanyaan tentang pesanan, sertakan nomor pesanan.`,
  },
} as const satisfies Record<string, { label: string; slug: string; body: (store: string) => string }>;
export type PageStarter = keyof typeof PAGE_STARTERS;
export const isPageStarter = (v: unknown): v is PageStarter => typeof v === "string" && Object.hasOwn(PAGE_STARTERS, v);

/** `base`, or `base-2`, `base-3`… when the store already uses it. */
export function freeSlug(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base.slice(0, 74).replace(/-+$/, "")}-${n}`;
    if (!used.has(slug)) return slug;
  }
}
