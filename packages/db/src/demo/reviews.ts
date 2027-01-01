// What buyers of a demo store write besides the reviews of `data.ts`: words that fit any product of its trade, because they hang on whichever line the order
// holds. Each is used once per store; when they run out, or for a third of the buyers anyway, only stars are left. Fictional like the rest of the demo.
import type { DemoStore } from "./data.ts";

type Words = { good: string[]; fine: string[]; poor: string[]; thanks: string[]; sorry: string[] };

const WORDS: Record<string, Words> = {
  "demo-mode-harian": {
    good: [
      "Jahitannya rapi, tidak ada benang yang keluar.",
      "Sudah dua kali dicuci, warnanya masih sama.",
      "Ukurannya cocok dengan tabel, jadi tidak perlu tukar.",
      "Ini pesanan ketiga saya di sini. Belum pernah kecewa.",
      "Bahannya enak dipakai seharian, tidak bikin gerah.",
      "Adik saya langsung minta satu lagi.",
      "Datangnya cepat, pesan malam besok sorenya sudah dikirim.",
      "Dipakai kondangan santai masih pantas.",
      "Warnanya sama seperti di foto, tidak lebih pucat.",
      "Tanya ukuran lewat WhatsApp dijawab sabar, hasilnya pas.",
      "Potongannya enak, tidak bikin kelihatan gemuk.",
      "Buat kado suami, katanya nyaman.",
      "Dilipat rapi dan dibungkus plastik tebal. Kemarin hujan, isinya aman.",
      "Harganya masuk akal untuk bahan seperti ini.",
    ],
    fine: [
      "Bagus, cuma lebih panjang sedikit dari perkiraan saya.",
      "Bahannya oke. Perlu disetrika dulu waktu baru dibuka.",
      "Warna aslinya sedikit lebih gelap, tapi saya tetap suka.",
      "Sesuai harga. Kancingnya perlu dikencangkan sendiri.",
      "Kirimnya dua hari baru jalan, barangnya sendiri bagus.",
    ],
    poor: [
      "Ukurannya kekecilan padahal sudah lihat tabel.",
      "Ada noda kecil di bagian dalam. Tidak kelihatan kalau dipakai.",
      "Yang datang warna lain dari yang saya pesan.",
    ],
    thanks: ["Terima kasih sudah mampir lagi, Kak.", "Senang dengarnya. Ditunggu foto pakainya ya, Kak.", "Makasih, Kak. Cucinya dibalik biar awet."],
    sorry: ["Maaf ya, Kak. Boleh ditukar, ongkir baliknya dari kami. Kami WA sekarang.", "Maaf, Kak, ini salah kami. Gantinya kami kirim besok pagi."],
  },
  "demo-dapur-bunda": {
    good: [
      "Masih beku keras waktu sampai. Langsung masuk freezer.",
      "Anak saya yang susah makan habis lima biji.",
      "Rasanya seperti buatan rumah, tidak terlalu asin.",
      "Stok wajib buat bekal sekolah.",
      "Sudah langganan dari bulan puasa kemarin.",
      "Digoreng tidak menyerap banyak minyak.",
      "Praktis untuk tamu mendadak, 10 menit jadi.",
      "Es keringnya masih ada waktu kotak dibuka.",
      "Porsinya pas untuk berempat.",
      "Ibu mertua minta nomor tokonya.",
      "Bumbunya kerasa sampai dalam.",
      "Bungkusnya ada tanggal produksi, jadi tenang.",
      "Pesan banyak untuk arisan, semuanya habis.",
    ],
    fine: [
      "Enak, tapi buat lidah saya kurang pedas.",
      "Rasanya oke. Beberapa bentuknya penyok kena tumpukan.",
      "Enak, sayang isinya cuma sedikit untuk keluarga besar.",
      "Agak lama mencairnya, selebihnya bagus.",
      "Kemasannya susah dibuka tanpa gunting.",
    ],
    poor: [
      "Sampai sudah lembek semua, padahal satu kota.",
      "Terlalu asin untuk anak kecil.",
      "Kurang satu bungkus dari yang saya bayar.",
    ],
    thanks: ["Alhamdulillah, terima kasih ya Bun.", "Senang kalau cocok. Simpan di freezer tahan dua bulan ya, Bun.", "Makasih sudah langganan, Bun."],
    sorry: ["Mohon maaf, Bun. Kami kirim gantinya besok pagi pakai es dua kali lipat.", "Maaf ya, Bun. Sudah kami catat dan kekurangannya kami susulkan hari ini."],
  },
  "demo-glow-skin": {
    good: [
      "Cocok di kulit saya yang gampang merah.",
      "Dipakai pagi dan malam, sebotol cukup sebulan lebih.",
      "Tidak lengket, jadi bisa langsung pakai bedak.",
      "Segelnya utuh dan tanggal kedaluwarsanya masih jauh.",
      "Wanginya lembut, tidak bikin pusing.",
      "Dibeli berdua dengan kakak, dua-duanya cocok.",
      "Beli lagi sebelum yang lama habis.",
      "Dibungkus gelembung tebal, tidak ada yang bocor.",
      "Ukurannya enak dibawa bepergian.",
      "Penjelasan cara pakainya gampang diikuti.",
    ],
    fine: [
      "Lumayan. Di kulit saya perlu waktu agak lama meresap.",
      "Produknya bagus, pompanya agak macet di awal.",
      "Cocok, cuma ukurannya kecil.",
      "Biasa saja di saya, tapi tidak bikin perih.",
    ],
    poor: ["Di kulit saya terasa kering, jadi saya berhenti.", "Kotaknya penyok waktu sampai, isinya aman."],
    thanks: ["Makasih, Kak. Jangan lupa tabir surya paginya ya.", "Senang kalau cocok, Kak."],
    sorry: ["Maaf ya, Kak. Kalau terasa kering, pakai dua hari sekali dulu. Kami bantu lewat WA.", "Maaf atas kotaknya, Kak. Kardusnya sudah kami ganti yang lebih tebal."],
  },
  "demo-gadget-hub": {
    good: [
      "Langsung terbaca di HP dan laptop.",
      "Sudah dua minggu dipakai tiap hari, aman.",
      "Lebih kokoh dari perkiraan saya.",
      "Dicek dulu sebelum dikirim, ada videonya lewat WhatsApp.",
      "Pas di meja kerja saya yang sempit.",
      "Kartu garansinya ada di dalam kotak.",
      "Beli dua, satu buat di kantor.",
      "Pesan siang, lusa sudah sampai Jakarta.",
    ],
    fine: [
      "Fungsinya bagus. Buku petunjuknya cuma bahasa Inggris.",
      "Sesuai harga. Warnanya sedikit beda dengan foto.",
      "Oke, cuma kabelnya kurang panjang untuk saya.",
    ],
    poor: ["Seminggu dipakai sudah kadang putus sambungannya.", "Salah kirim warna, tapi berfungsi."],
    thanks: ["Terima kasih, Kak. Garansinya tujuh hari tukar baru ya.", "Siap, Kak. Kalau ada kendala chat saja."],
    sorry: ["Maaf, Kak. Kirim balik saja, kami tukar baru dan ongkirnya dari kami.", "Maaf ya, Kak, kami yang keliru ambil. Mau ditukar juga boleh."],
  },
  "demo-omah-serambi": {
    good: [
      "Lebih bagus aslinya daripada di foto.",
      "Ruang tamu jadi kelihatan lebih hangat.",
      "Dibungkus berlapis-lapis, sampai tanpa cacat.",
      "Kelihatan buatan tangan, tiap sisi tidak persis sama. Justru itu yang saya cari.",
      "Kado rumah baru untuk teman, dia suka sekali.",
      "Ukurannya sesuai dengan yang ditulis.",
    ],
    fine: ["Cantik. Warnanya sedikit lebih tua dari foto.", "Bagus, hanya pengirimannya agak lama.", "Ada serat kecil yang mencuat, saya rapikan sendiri."],
    poor: ["Ukurannya lebih kecil dari bayangan saya. Salah saya tidak mengukur dulu."],
    thanks: ["Terima kasih. Semoga betah di rumahnya.", "Terima kasih, kami teruskan ke perajinnya."],
    sorry: ["Maaf kalau kurang pas. Masih bisa dikembalikan sampai tujuh hari, kami bantu lewat WA."],
  },
  "demo-kebun-sudut": {
    good: ["Sampai dalam keadaan segar, tanahnya masih lembap.", "Dikasih kertas cara merawatnya. Membantu sekali buat pemula.", "Kardusnya ada lubang udara, kelihatan dipikirkan."],
    fine: ["Bagus, tapi lebih kecil dari perkiraan saya.", "Sehat. Ada tanah yang tumpah di kardus."],
    poor: ["Satu batang patah di jalan."],
    thanks: ["Terima kasih! Kabari ya kalau sudah keluar daun baru."],
    sorry: ["Maaf ya. Kirim fotonya, kami ganti minggu depan."],
  },
};

export type PlannedReview = { rating: number; body: string; reply?: string };

/** The next review each time it is called; `rng` decides the stars, the words and whether the seller answers. A bad one always gets an answer. */
export function reviewWriter(rng: () => number, s: Pick<DemoStore, "slug">): () => PlannedReview {
  const words = WORDS[s.slug];
  const left = { good: [...(words?.good ?? [])], fine: [...(words?.fine ?? [])], poor: [...(words?.poor ?? [])] };
  const pick = (xs: readonly string[]) => xs[Math.floor(rng() * xs.length)];
  return () => {
    const r = rng();
    const rating = r < 0.64 ? 5 : r < 0.88 ? 4 : r < 0.95 ? 3 : r < 0.985 ? 2 : 1;
    const pool = left[rating === 5 ? "good" : rating >= 3 ? "fine" : "poor"];
    const silent = rng() < 0.3 && rating > 2;
    const body = silent || pool.length === 0 ? "" : pool.splice(Math.floor(rng() * pool.length), 1)[0]!;
    const answer = rating <= 2 ? pick(words?.sorry ?? []) : body && rng() < 0.3 ? (rating >= 4 ? pick(words?.thanks ?? []) : undefined) : undefined;
    return answer && body ? { rating, body, reply: answer } : { rating, body };
  };
}
/** Every text `reviewWriter` may use for a store, for the test. */
export const reviewTexts = (slug: string): string[] => Object.values(WORDS[slug] ?? {}).flat();
