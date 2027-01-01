// Demo content (Indonesian, fictional). No real brands, no real people or addresses: names are
// common Indonesian given/family names, streets are `Jl. Contoh …` (area labels are the fake
// shipping provider's fixtures), phones are in the 0812-0000-xxxx test range, e-mails end in
// `@demo.bukalaris.local`, and bank numbers use synthetic 0000xxxxxx patterns. Prices are integer IDR.
import { FAKE_AREAS } from "../payments/providers.ts";
import type { Accent, Template } from "../schema.ts";
import type { Theme } from "../storefront/content.ts";
import type { HomePart, Look } from "../storefront/theme.ts";

export const DEMO_EMAIL_DOMAIN = "demo.bukalaris.local";
/** Shared local-only password for every demo login (documented in docs/DEMO.md). */
export const DEMO_PASSWORD = "bukalaris-demo-123";
/** Every demo store slug starts with this; it is the marker the seed uses to detect and reset itself. */
export const DEMO_SLUG_PREFIX = "demo-";

export type DemoVariant = { title: string; price: number; stock: number; sku?: string; weightGrams?: number; /** T-213: from this many pieces each costs `bulkPrice`. */ bulkMinQuantity?: number; bulkPrice?: number };
export type DemoProduct = {
  title: string;
  slug: string;
  description: string;
  variants: DemoVariant[];
  /** Collection keys this product belongs to. */
  tags: string[];
  draft?: boolean;
  /** Grams of every variant that names no weight of its own; 300 when left out. */
  weight?: number;
  /** Left, top, width and height cut from the square cover, for a wall of photos in different shapes (theme Galeri). */
  crop?: [number, number, number, number];
};
export type DemoCollection = { key: string; title: string; slug: string; description: string; status?: "draft" | "published" };
export type DemoFlashItem = { productSlug: string; variantIndex: number; salePriceIdr: number; stockCap: number };
export type DemoPromo = {
  hubTitle: string;
  hubSubtitle: string;
  bannerCtaLabel: string;
  freeShipThresholdIdr: number;
  voucher: {
    code: string;
    kind: "percent" | "fixed" | "free_shipping";
    value: number;
    minPurchaseIdr: number;
    maxDiscountIdr: number | null;
    usageLimit: number;
    buyerUsageLimit: number;
  };
  /** A store without one never runs a flash sale: its theme shows other parts. */
  flash?: {
    title: string;
    items: DemoFlashItem[];
  };
};
export type DemoLanding = {
  title: string;
  slug: string;
  fontScale: "compact" | "regular" | "large";
  headline: string;
  subheadline: string;
  benefitsTitle: string;
  /** Under the close-up `lp-detail.webp`. */
  detailCaption: string;
  benefits: { title: string; body: string }[];
  testimonialsTitle: string;
  testimonials: { quote: string; name: string; note: string }[];
  signsTitle: string;
  signs: { title: string; body: string }[];
  stepsTitle: string;
  steps: { title: string; body: string }[];
  guarantee: { title: string; body: string }[];
  orderTitle: string;
  orderNote: string;
};
export type DemoReview = {
  /** Slug of the product the review is about: it hangs on a completed order that holds it. */
  product: string;
  rating: number;
  body: string;
  /** Shown on the product page unless `waiting` is set (keeps one pending review in Seller Admin). */
  waiting?: boolean;
  /** Optional seller answer written through `answerReview` (at least one per store). */
  reply?: string;
};
/** `reviews` are written by its own buyers, one each. */
export type DemoDigital = { title: string; slug: string; description: string; price: number; link: { label: string; url: string }; note: string; reviews: { rating: number; body: string }[] };
export type DemoPage = { title: string; slug: string; body: string };
/** An article of the store's blog; `picture` is a file of the store's `images` folder. */
export type DemoPost = DemoPage & { category: string; picture: string; alt: string; daysAgo: number };
/** Where a store stands with its Bukalaris subscription (`platform.ts`): how many terms it paid, and when the covered time ends, in days from today. */
export type DemoBilling = { termMonths: 1 | 3 | 12; paidTerms: number; endsInDays: number };
export type DemoStore = {
  slug: string;
  name: string;
  description: string;
  whatsapp: string;
  /** What the footer shows besides the number. No social accounts: a made-up name can belong to somebody. */
  contact: { publicAddress: string; publicCity: string; publicEmail: string };
  theme: Theme;
  template: Template;
  accent: Accent;
  /** What differs from the theme's own look. */
  look: Partial<Omit<Look, "parts">> & { parts: HomePart[] };
  /** Line above the header, the collection of the part "pilihan", and the story with its picture (a file of the store's `images` folder). */
  announcement: string;
  featured: string;
  story: { image: string; title: string; text: string };
  /** Labels of the header menu; the collections stand under `group`, or beside each other when it is left out. */
  menu: { group?: string; landing: string; guide: string };
  /** Base hue for fallback placeholder images (`png.ts`). */
  hue: number;
  pickup: { areaId: string; areaLabel: string; addressText: string };
  bank: { bankCode: string; accountNumber: string; holderName: string };
  owner: { email: string; name: string };
  staff: { email: string; name: string };
  billing: DemoBilling;
  /** Past orders besides the 17 of the plan: a busy store has more of them than a new one. */
  history: number;
  /** What the goods cost the store, as a share of the price. */
  costShare: number;
  products: DemoProduct[];
  collections: DemoCollection[];
  /** About the store, how to order, returns, and one page of the trade itself (the last one, `menu.guide`). */
  pages: DemoPage[];
  /** Newest first. */
  posts: DemoPost[];
  promo: DemoPromo;
  landing: DemoLanding;
  reviews: DemoReview[];
  /** Something to download besides the goods (`<slug>.webp` is its cover): orders of it finish when the transfer is confirmed. */
  digital?: DemoDigital;
  /** Ad destinations with obviously fake ids; tokens are placeholders, delivery stays simulated. */
  signals?: { meta?: string; tiktok?: string; google?: { tagId: string; label: string } };
};

const area = (i: number) => ({ areaId: FAKE_AREAS[i]!.id, areaLabel: FAKE_AREAS[i]!.label });

export const DEMO_ADMIN = { email: `admin@${DEMO_EMAIL_DOMAIN}`, name: "Operator Demo Bukalaris" };
/** The second person of every four-eyes step: asks for what `admin@` approves. */
export const DEMO_FINANCE = { email: `keuangan@${DEMO_EMAIL_DOMAIN}`, name: "Ratih Kumala" };

/** "Big Buck Bunny", the open film of the Blender Foundation: a stand-in until a store has its own product video. */
export const DEMO_VIDEO_ID = "aqz-KE-bpKQ";

export const DEMO_STORES: DemoStore[] = [
  {
    slug: "demo-mode-harian",
    name: "Mode Harian",
    description: "Kaos, hoodie, jeans, dan sneakers polos untuk dipakai sehari-hari. Semua stok ada di Bandung.",
    whatsapp: "0812-0000-0101",
    contact: { publicAddress: "Jl. Contoh Kenanga No. 21, Sumur Bandung", publicCity: "Bandung", publicEmail: `halo.mode@${DEMO_EMAIL_DOMAIN}` },
    theme: "responsive",
    template: "etalase",
    accent: "ink",
    look: { corner: "siku", ground: "putih", photo: "kotak", wide: "4", rating: true, parts: ["banner", "flash", "voucher", "produk", "ulasan"] },
    announcement: "Salah ukuran? Bisa ditukar dalam 7 hari.",
    featured: "atasan",
    story: { image: "lp-detail", title: "", text: "" },
    menu: { group: "Kategori", landing: "Kaos Heavy Cotton", guide: "Panduan Ukuran" },
    hue: 8,
    pickup: { ...area(0), addressText: "Jl. Contoh Kenanga No. 21, Sumur Bandung, Bandung 40111" },
    bank: { bankCode: "BCA", accountNumber: "0000100101", holderName: "Dewi Larasati" },
    owner: { email: `owner-mode@${DEMO_EMAIL_DOMAIN}`, name: "Dewi Larasati" },
    staff: { email: `staff-mode@${DEMO_EMAIL_DOMAIN}`, name: "Rudi Hartono" },
    billing: { termMonths: 12, paidTerms: 1, endsInDays: 250 },
    history: 130,
    costShare: 0.55,
    signals: { meta: "100000000000001", tiktok: "DEMOPIXEL000000001", google: { tagId: "AW-000000001", label: "demo_purchase" } },
    collections: [
      { key: "atasan", title: "Atasan & Outer", slug: "atasan-outer", description: "Kaos, hoodie, kemeja, cardigan, dan jaket." },
      { key: "bawahan", title: "Bawahan & Dress", slug: "bawahan-dress", description: "Cargo, jeans, dan dress midi." },
      { key: "aksesori", title: "Sepatu & Aksesori", slug: "sepatu-aksesori", description: "Sneakers, tas selempang, dan topi." },
    ],
    pages: [
      {
        title: "Tentang Kami",
        slug: "tentang-kami",
        body: `Mode Harian mulai dari kios kecil di Bandung tahun 2021, jualan kaos polos ke teman kampus. Sekarang ada dua belas model, tetap polos semua, karena itu yang paling sering dipakai orang.\n\nKami sengaja tidak punya banyak model. Kalau satu ukuran habis, kami jahit lagi, bukan ganti barang.\n\n## Jam balas chat\n\nSenin sampai Sabtu, 09.00–18.00 WIB, di WhatsApp 0812-0000-0101. Minggu libur, pesanan tetap masuk dan dikirim hari Senin.`,
      },
      {
        title: "Cara Belanja",
        slug: "cara-belanja",
        body: `1. Pilih barang dan ukurannya, lalu masukkan ke keranjang.\n2. Isi nama, nomor HP, dan alamat. Kelurahan dipilih dari daftar supaya ongkirnya pas.\n3. Pilih COD atau transfer bank.\n4. Pesanan COD kami konfirmasi dulu lewat WhatsApp. Kalau dua hari tidak ada jawaban, pesanan kami batalkan.\n\nPesanan yang masuk sebelum jam 14.00 dikirim hari itu juga, kecuali Minggu.`,
      },
      {
        title: "Tukar Ukuran dan Pengembalian",
        slug: "kebijakan-pengembalian",
        body: `Ukuran tidak pas boleh ditukar dalam **7 hari** sejak paket sampai, selama belum dicuci dan labelnya masih ada.\n\n- Ongkir ke Bandung ditanggung pembeli, ongkir balik kami yang bayar.\n- Barang cacat atau salah kirim: dua-duanya kami yang bayar.\n- Topi tidak bisa ditukar.\n\nCaranya, chat 0812-0000-0101 dengan nomor pesanan dan ukuran yang diminta. Kami cek stoknya dulu sebelum kamu kirim barangnya.`,
      },
      {
        title: "Panduan Ukuran",
        slug: "panduan-ukuran",
        body: `Ukur baju yang biasa kamu pakai, bukan badan. Taruh rata di lantai, lalu ukur dari ketiak ke ketiak.\n\n## Kaos oversize\n\n- M: lebar 56 cm, panjang 70 cm\n- L: lebar 58 cm, panjang 72 cm\n- XL: lebar 61 cm, panjang 74 cm\n\n## Hoodie\n\n- M: lebar 58 cm, panjang 67 cm\n- L: lebar 61 cm, panjang 69 cm\n- XL: lebar 64 cm, panjang 71 cm\n\n## Jeans\n\n- 27: lingkar pinggang 68 cm\n- 29: lingkar pinggang 73 cm\n- 31: lingkar pinggang 78 cm\n\nSelisih 1–2 cm wajar karena dijahit satu per satu. Kalau ragu di antara dua ukuran, ambil yang kecil untuk kaos dan yang besar untuk jeans.`,
      },
    ],
    posts: [
      {
        title: "Kenapa Kaos Menciut, dan Cara Mencucinya",
        slug: "kenapa-kaos-menciut",
        category: "Perawatan",
        picture: "kaos-oversize-heavy-cotton",
        alt: "Kaos hitam polos",
        daysAgo: 6,
        body: `Katun menciut paling banyak di cucian pertama. Penyebabnya hampir selalu panas: air panas, atau mesin pengering.\n\n## Yang kami lakukan di rumah\n\n1. Balik dulu kaosnya, supaya warnanya tidak cepat pudar.\n2. Pakai air biasa, jangan air hangat.\n3. Jemur di tempat teduh. Jangan digantung di bahunya, nanti melar. Lipat dua di atas tali.\n4. Kalau perlu disetrika, setrika dari dalam.\n\n## Sudah telanjur menciut?\n\nRendam sebentar dengan air dan sedikit kondisioner rambut, lalu tarik pelan-pelan ke ukuran semula waktu masih basah. Tidak selalu berhasil, tapi lumayan untuk kaos yang selisihnya satu dua senti.`,
      },
      {
        title: "Satu Kemeja Flanel untuk Tiga Acara",
        slug: "satu-flanel-tiga-acara",
        category: "Padu padan",
        picture: "kemeja-flanel-kotak",
        alt: "Kemeja flanel kotak merah navy",
        daysAgo: 19,
        body: `Flanel sering cuma keluar waktu naik gunung. Padahal gampang dipakai di hari biasa.\n\n## Ke kampus\n\nJadikan luaran. Kancingnya dibuka semua, dalamnya kaos putih atau hitam polos.\n\n## Ngopi malam\n\nKancingkan sampai atas dan masukkan bagian depannya saja ke jeans. Lengannya digulung dua kali.\n\n## Di jalan\n\nIkat di pinggang. Kalau bus atau keretanya dingin, tinggal dipakai.\n\nYang perlu dijaga cuma satu: kalau kemejanya sudah ramai, sisanya polos.`,
      },
    ],
    promo: {
      hubTitle: "Gratis ongkir mulai Rp 250.000",
      hubSubtitle: "Biasanya cukup satu kaos dan satu hoodie. Potongannya langsung muncul di checkout.",
      bannerCtaLabel: "Lihat atasan",
      freeShipThresholdIdr: 250_000,
      voucher: { code: "HARIAN10", kind: "percent", value: 1000, minPurchaseIdr: 150_000, maxDiscountIdr: 30_000, usageLimit: 100, buyerUsageLimit: 2 },
      flash: {
        title: "Flash Sale Mingguan",
        items: [
          { productSlug: "kaos-oversize-heavy-cotton", variantIndex: 0, salePriceIdr: 69_000, stockCap: 10 },
          { productSlug: "hoodie-fleece-basic", variantIndex: 1, salePriceIdr: 139_000, stockCap: 10 },
          { productSlug: "sneakers-kasual-putih", variantIndex: 0, salePriceIdr: 159_000, stockCap: 15 },
          { productSlug: "tas-selempang-mini", variantIndex: 0, salePriceIdr: 79_000, stockCap: 12 },
          { productSlug: "jaket-denim-oversize", variantIndex: 0, salePriceIdr: 179_000, stockCap: 8 },
          { productSlug: "celana-cargo-loose", variantIndex: 0, salePriceIdr: 125_000, stockCap: 10 },
        ],
      },
    },
    landing: {
      title: "Kaos Oversize Heavy Cotton",
      slug: "promo-pekan-ini",
      fontScale: "large",
      headline: "Kaos hitam yang tidak menerawang",
      subheadline: "Katun 240 gsm, potongan oversize, kerah tebal. Rp 89.000 dan bisa COD.",
      signsTitle: "Kaos lamamu begini?",
      signs: [
        { title: "Tipis, kelihatan dalamannya kalau kena matahari", body: "" },
        { title: "Kerahnya bergelombang setelah sebulan", body: "" },
        { title: "Badannya melar, panjangnya malah menyusut", body: "" },
      ],
      benefitsTitle: "Yang kami kerjakan di kaos ini",
      detailCaption: "Rib kerahnya 2,5 cm dan dijahit dua kali.",
      benefits: [
        { title: "Katun 240 gsm", body: "Lebih tebal dari kaos distro biasa yang rata-rata 180 gsm. Tetap menyerap keringat." },
        { title: "Bahu jatuh", body: "Lengan sampai dekat siku. Kalau suka lebih pas, turun satu ukuran." },
        { title: "Sudah dicuci sebelum dijahit", body: "Kainnya sudah menyusut duluan, jadi ukurannya tidak berubah di rumah." },
      ],
      testimonialsTitle: "Dari yang sudah beli",
      testimonials: [
        { quote: "Awalnya beli satu buat coba. Dua minggu kemudian pesan tiga lagi, sekalian buat adik.", name: "Budi S.", note: "Bandung, ukuran L" },
        { quote: "Badan saya 74 kg, L sudah longgar. Kainnya memang tebal, siang bolong agak hangat.", name: "Hendra G.", note: "Bandung, ukuran L" },
      ],
      stepsTitle: "Supaya hitamnya awet",
      steps: [
        { title: "Balik sebelum dicuci", body: "Bagian luar di dalam, pakai air biasa." },
        { title: "Jemur di tempat teduh", body: "Matahari langsung bikin hitamnya cepat pudar." },
        { title: "Lipat, jangan digantung", body: "Kaos berat bisa turun bahunya kalau digantung lama." },
      ],
      guarantee: [
        { title: "Bisa COD", body: "Untuk daerah yang dilayani kurirnya." },
        { title: "Tukar ukuran 7 hari", body: "Selama belum dicuci." },
        { title: "Dari Bandung", body: "Jakarta biasanya 1–2 hari." },
      ],
      orderTitle: "Pilih ukuran",
      orderNote: "Ambil 4 potong ukuran L atau XL, harganya turun Rp 10.000 per potong.",
    },
    reviews: [
      { product: "kaos-oversize-heavy-cotton", rating: 5, body: "Tebal beneran, dan kerahnya masih rapi setelah dicuci lima kali.", reply: "Mantap, Kak. Jemurnya dibalik ya biar hitamnya awet." },
      { product: "hoodie-fleece-basic", rating: 5, body: "Dipakai kerja di ruangan yang AC-nya kelewat dingin. Pas. Hijaunya sama dengan foto." },
      { product: "dress-midi-linen", rating: 4, body: "Warnanya cakep. Kainnya gampang kusut, namanya juga linen, jadi harus disetrika dulu." },
      { product: "kaos-oversize-heavy-cotton", rating: 3, body: "Kaosnya oke tapi M ternyata masih kebesaran buat saya yang 52 kg.", reply: "Maaf ya Kak, memang potongannya oversize. Boleh ditukar ukuran lain kalau belum dicuci, chat kami saja." },
      { product: "celana-cargo-loose", rating: 5, body: "Kantongnya kepakai semua. Suami pesan warna hitam juga." },
      { product: "sneakers-kasual-putih", rating: 4, body: "Biasa pakai 41, di sini 41 juga pas. Solnya agak keras dua hari pertama." },
      { product: "hoodie-fleece-basic", rating: 5, body: "Paketnya sampai sehari setelah pesan. Hoodienya sudah dipakai anak saya tiap hari.", waiting: true },
    ],
    products: [
      { title: "Kaos Oversize Heavy Cotton", slug: "kaos-oversize-heavy-cotton", tags: ["atasan"], weight: 280, description: "Kaos hitam polos dari katun 240 gsm. Tebal, tidak menerawang, bahunya jatuh.\n\n- 100% katun combed\n- Lebar dada M 56 cm, L 58 cm, XL 61 cm\n- Unisex", variants: [{ title: "M", price: 89_000, stock: 28, sku: "KOS-HVY-M" }, { title: "L", price: 89_000, stock: 30, sku: "KOS-HVY-L", bulkMinQuantity: 4, bulkPrice: 79_000 }, { title: "XL", price: 95_000, stock: 18, sku: "KOS-HVY-XL", bulkMinQuantity: 4, bulkPrice: 85_000 }] },
      { title: "Hoodie Fleece Basic", slug: "hoodie-fleece-basic", tags: ["atasan"], weight: 620, description: "Hoodie hijau sage dengan kantong depan. Bagian dalamnya fleece yang disikat, jadi lembut dan hangat.\n\nCocok untuk ruangan ber-AC atau naik motor pagi. Lebar dada M 58 cm, L 61 cm, XL 64 cm.", variants: [{ title: "M", price: 169_000, stock: 14 }, { title: "L", price: 169_000, stock: 16 }, { title: "XL", price: 179_000, stock: 9 }] },
      { title: "Dress Midi Linen", slug: "dress-midi-linen", tags: ["bawahan"], weight: 340, description: "Dress tanpa lengan warna terakota, panjangnya di bawah lutut. Tali pinggangnya bisa dilepas.\n\nCampuran linen dan rayon: adem, tapi perlu disetrika. Panjang 108 cm.", variants: [{ title: "S", price: 159_000, stock: 10 }, { title: "M", price: 159_000, stock: 16 }, { title: "L", price: 159_000, stock: 12 }] },
      { title: "Celana Cargo Loose", slug: "celana-cargo-loose", tags: ["bawahan"], weight: 540, description: "Celana cargo kanvas ringan, enam kantong. Pinggang belakangnya karet, muat untuk ukuran 28 sampai 34.", variants: [{ title: "Khaki", price: 149_000, stock: 24, sku: "CRG-KHK" }, { title: "Hitam", price: 149_000, stock: 20, sku: "CRG-BLK" }, { title: "Olive", price: 149_000, stock: 12, sku: "CRG-OLV" }] },
      { title: "Sneakers Putih Polos", slug: "sneakers-kasual-putih", tags: ["aksesori"], weight: 850, description: "Sneakers kulit sintetis putih dengan sol karet cokelat. Bisa dilap kalau kotor.\n\nPanjang telapak: 39 = 24,5 cm, 41 = 26 cm, 43 = 27,5 cm.", variants: [{ title: "39", price: 189_000, stock: 18 }, { title: "41", price: 189_000, stock: 20 }, { title: "43", price: 189_000, stock: 10 }] },
      { title: "Jaket Denim Oversize", slug: "jaket-denim-oversize", tags: ["atasan"], weight: 780, description: "Denim biru muda yang sudah dicuci, jadi langsung lentur waktu dipakai pertama. Dua kantong dada, dua kantong samping.", variants: [{ title: "M", price: 219_000, stock: 10 }, { title: "L", price: 219_000, stock: 9 }] },
      { title: "Kemeja Flanel Kotak", slug: "kemeja-flanel-kotak", tags: ["atasan"], weight: 330, description: "Flanel kotak merah navy. Bisa dikancing, bisa juga dibuka buat luaran kaos.", variants: [{ title: "M", price: 129_000, stock: 14 }, { title: "L", price: 129_000, stock: 13 }] },
      { title: "Jeans Wide Leg High Waist", slug: "jeans-wide-leg-high-waist", tags: ["bawahan"], weight: 640, description: "Jeans pinggang tinggi, kakinya lebar lurus sampai bawah. Ada sedikit stretch, jadi enak dipakai duduk lama.\n\nPanjang kaki 76 cm.", variants: [{ title: "27", price: 179_000, stock: 10 }, { title: "29", price: 179_000, stock: 12 }, { title: "31", price: 179_000, stock: 8 }] },
      { title: "Cardigan Rajut Kancing", slug: "cardigan-rajut", tags: ["atasan"], weight: 420, description: "Rajut tebal dengan lima kancing cokelat. Satu ukuran, muat untuk S sampai L.", variants: [{ title: "Krem", price: 119_000, stock: 15 }, { title: "Hitam", price: 119_000, stock: 13 }] },
      { title: "Tas Selempang Mini", slug: "tas-selempang-mini", tags: ["aksesori"], weight: 380, description: "Kulit sintetis warna karamel, 20 × 15 × 7 cm. Masuk HP, dompet, dan kunci. Botol minum tidak muat.", variants: [{ title: "Karamel", price: 99_000, stock: 25 }] },
      { title: "Topi Baseball Polos", slug: "topi-baseball-polos", tags: ["aksesori"], weight: 120, description: "Katun twill navy, belakangnya pakai pengait logam. Lingkar kepala 54–60 cm.", variants: [{ title: "Navy", price: 49_000, stock: 30 }] },
      { title: "Sandal Slide Empuk", slug: "sandal-slide-empuk", tags: ["aksesori"], draft: true, description: "Sandal sol tebal. Fotonya menyusul.", variants: [{ title: "40", price: 79_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-dapur-bunda",
    name: "Dapur Bunda Frozen",
    description: "Lauk dan camilan beku buatan rumah di Bandung. Tinggal goreng atau kukus.",
    whatsapp: "0812-0000-0202",
    contact: { publicAddress: "Jl. Contoh Cempaka No. 8, Bandung Wetan", publicCity: "Bandung", publicEmail: `halo.dapur@${DEMO_EMAIL_DOMAIN}` },
    theme: "mobile",
    template: "etalase",
    accent: "amber",
    look: { corner: "bulat", ground: "hangat", photo: "kotak", rating: true, parts: ["banner", "voucher", "flash", "produk", "cerita", "ulasan"] },
    announcement: "Kirim Senin sampai Kamis, supaya paket tidak menginap di gudang kurir.",
    featured: "hemat",
    story: { image: "lp-video", title: "Dimasak Bu Siti dan dua tetangganya", text: "Pagi melipat dimsum, siang menggoreng isian risol, sore masuk freezer. Sehari paling banyak 60 bungkus, jadi kadang ada yang habis duluan." },
    menu: { group: "Menu", landing: "Dimsum Ayam Udang", guide: "Cara Simpan & Masak" },
    hue: 24,
    pickup: { ...area(1), addressText: "Jl. Contoh Cempaka No. 8, Bandung Wetan, Bandung 40114" },
    bank: { bankCode: "BRI", accountNumber: "0000200202", holderName: "Siti Rahayu" },
    owner: { email: `owner-dapur@${DEMO_EMAIL_DOMAIN}`, name: "Siti Rahayu" },
    staff: { email: `staff-dapur@${DEMO_EMAIL_DOMAIN}`, name: "Andi Pratama" },
    billing: { termMonths: 1, paidTerms: 4, endsInDays: 12 },
    history: 110,
    costShare: 0.6,
    collections: [
      { key: "frozen", title: "Camilan & Lauk", slug: "frozen-favorit", description: "Dimsum, risol, nugget, bakso, dan kawan-kawannya." },
      { key: "bumbu", title: "Bumbu & Sambal", slug: "bumbu-sambal", description: "Bumbu halus dan sambal botol." },
      { key: "hemat", title: "Bungkus Besar", slug: "paket-hemat", description: "Isi lebih banyak, harga per biji lebih murah." },
    ],
    pages: [
      {
        title: "Tentang Kami",
        slug: "tentang-kami",
        body: `Awalnya cuma titip risol di warung sebelah. Karena sering ada yang minta dibekukan buat stok, akhirnya jadi usaha sendiri.\n\nSemua dimasak di dapur rumah di Bandung oleh tiga orang. Kalau stok habis, tunggu dua atau tiga hari, kami masak lagi.\n\nTanya apa saja ke WhatsApp 0812-0000-0202. Balasnya biasanya setelah jam 10, karena paginya masih di dapur.`,
      },
      {
        title: "Cara Pesan",
        slug: "cara-belanja",
        body: `1. Pilih menu dan ukurannya.\n2. Isi alamat lengkap. Tulis patokan rumah kalau ada, supaya kurir tidak muter-muter.\n3. Bayar di tempat (COD) atau transfer.\n4. Tunggu WhatsApp dari kami untuk jadwal kirimnya.\n\nPesanan sebelum jam 12 siang dikirim sore itu juga, Senin sampai Kamis. Pesanan hari Jumat sampai Minggu berangkat hari Senin.\n\nUntuk luar Jawa Barat dan Jakarta, chat dulu sebelum pesan. Kami jujur saja kalau perjalanannya terlalu lama.`,
      },
      {
        title: "Kalau Paket Bermasalah",
        slug: "kebijakan-pengembalian",
        body: `Makanan tidak bisa dikembalikan, tapi kami ganti kalau:\n\n- isinya kurang atau salah menu\n- bungkusnya sobek\n- sampai dalam keadaan tidak dingin sama sekali\n\nFoto isi paketnya di hari yang sama, lalu kirim ke WhatsApp 0812-0000-0202 dengan nomor pesanan. Penggantinya ikut jadwal kirim berikutnya, atau uangnya kami transfer balik.`,
      },
      {
        title: "Cara Simpan & Masak",
        slug: "cara-simpan-masak",
        body: `Begitu paket sampai, langsung masukkan freezer. Ice gel-nya boleh dipakai lagi.\n\n## Kukus\n\n- Dimsum dan siomay: 10–12 menit setelah air mendidih\n\n## Goreng\n\n- Risol dan nugget: dari beku, api kecil, minyaknya banyak\n- Cireng: jangan ditinggal, kadang meletup\n- Pempek: rebus dulu 5 menit, tiriskan, baru goreng\n\n## Rebus\n\n- Bakso: 5 menit sampai mengapung\n\nYang sudah dicairkan jangan dibekukan lagi.`,
      },
    ],
    posts: [
      {
        title: "Isi Freezer untuk Bekal Seminggu",
        slug: "isi-freezer-bekal-seminggu",
        category: "Bekal",
        picture: "nugget-ayam-homemade",
        alt: "Nugget ayam goreng",
        daysAgo: 4,
        body: `Pagi hari sekolah itu sempit. Yang menolong biasanya bukan resep baru, tapi isi freezer yang sudah dibagi.\n\n## Bagi per hari\n\nBegitu paket datang, pindahkan ke plastik kecil sesuai porsi satu kali makan. Tulis harinya di plastik. Jadi yang keluar dari freezer cukup untuk hari itu saja.\n\n## Contoh seminggu\n\n- Senin: nugget dan tumis buncis\n- Selasa: siomay kukus\n- Rabu: bakso kuah\n- Kamis: risol dan potongan buah\n- Jumat: dimsum kukus\n\nSiomay dan dimsum bisa dikukus sambil menanak nasi, jadi tidak perlu panci tambahan.`,
      },
      {
        title: "Rendang Pertama Tanpa Panik",
        slug: "rendang-pertama",
        category: "Resep",
        picture: "bumbu-rendang-siap-masak",
        alt: "Bumbu rendang halus",
        daysAgo: 16,
        body: `Satu bungkus bumbu kami untuk 1 kg daging. Sisanya cuma santan dan waktu.\n\n## Bahan\n\n- 1 kg daging sapi, potong agak besar\n- 1 bungkus bumbu rendang\n- 1 liter santan\n- Garam secukupnya\n\n## Langkah\n\n1. Tumis bumbu dengan sedikit minyak sampai wangi.\n2. Masukkan daging, aduk sampai berubah warna.\n3. Tuang santan. Aduk terus sampai mendidih supaya tidak pecah.\n4. Kecilkan api. Aduk sesekali, lebih sering kalau kuahnya sudah kental.\n5. Cicipi garamnya di akhir, karena kuahnya menyusut dan makin asin.\n\nLamanya tergantung daging. Biasanya tiga jam lebih. Kalau kuahnya sudah habis tapi dagingnya masih keras, tambah air panas, bukan santan.`,
      },
    ],
    promo: {
      hubTitle: "Isi freezer untuk seminggu",
      hubSubtitle: "Belanja Rp 120.000 ke atas ongkirnya gratis. Kira-kira tiga atau empat bungkus.",
      bannerCtaLabel: "Lihat semua menu",
      freeShipThresholdIdr: 120_000,
      voucher: { code: "HEMAT10RB", kind: "fixed", value: 10_000, minPurchaseIdr: 75_000, maxDiscountIdr: null, usageLimit: 100, buyerUsageLimit: 2 },
      flash: {
        title: "Harga Minggu Ini",
        items: [
          { productSlug: "dimsum-ayam-udang", variantIndex: 0, salePriceIdr: 28_000, stockCap: 15 },
          { productSlug: "risol-mayo", variantIndex: 0, salePriceIdr: 24_000, stockCap: 15 },
          { productSlug: "sambal-bawang-botol", variantIndex: 0, salePriceIdr: 22_000, stockCap: 12 },
        ],
      },
    },
    landing: {
      title: "Dimsum Ayam Udang",
      slug: "promo-pekan-ini",
      fontScale: "regular",
      headline: "Dimsum yang udangnya kelihatan",
      subheadline: "Udangnya dicincang kasar, bukan digiling halus. Kukus 10 menit dari freezer. Isi 10 Rp 35.000, isi 20 Rp 65.000.",
      signsTitle: "Pagi di rumah sering begini?",
      signs: [
        { title: "Anak sudah pakai sepatu, bekalnya belum ada", body: "" },
        { title: "Lauk semalam habis, warung belum buka", body: "" },
        { title: "Punya dimsum beku, tapi rasanya tepung", body: "" },
      ],
      benefitsTitle: "Isinya apa saja",
      detailCaption: "Dibelah setelah dikukus. Yang putih kemerahan itu udangnya.",
      benefits: [
        { title: "Paha ayam dan udang", body: "Paha lebih gurih dan tidak kering waktu dikukus." },
        { title: "Kulitnya tipis", body: "Tidak keras di pinggir walau dipanaskan dua kali." },
        { title: "Sudah ada saus cocolnya", body: "Dibungkus terpisah. Agak pedas, buat anak pakai kecap saja." },
      ],
      testimonialsTitle: "Kata yang sudah pesan",
      testimonials: [
        { quote: "Yang isi 20 habis dalam tiga hari. Anak saya bawa buat bekal terus.", name: "Rina W.", note: "Bandung" },
        { quote: "Sampai Jakarta sore, masih beku. Sausnya enak, tapi buat saya kurang banyak.", name: "Agus S.", note: "Jakarta Pusat" },
      ],
      stepsTitle: "Masaknya",
      steps: [
        { title: "Didihkan air dulu", body: "Alasi kukusan dengan daun pisang atau kertas roti supaya tidak lengket." },
        { title: "Kukus 10 menit", body: "Langsung dari freezer, tidak usah dicairkan." },
        { title: "Diamkan dua menit", body: "Isinya panas sekali waktu baru matang." },
      ],
      guarantee: [
        { title: "Pakai ice gel", body: "Dibungkus dua lapis." },
        { title: "Bisa COD", body: "Atau transfer ke rekening toko." },
        { title: "Kirim Senin–Kamis", body: "Pesan sebelum jam 12, berangkat sore." },
      ],
      orderTitle: "Isi 10 atau isi 20?",
      orderNote: "Ambil empat bungkus isi 20, harganya jadi Rp 60.000 per bungkus.",
    },
    digital: {
      title: "Buku Resep Bekal Seminggu (PDF)",
      slug: "buku-resep-bekal-seminggu",
      description: "Lima hari bekal sekolah dari isi freezer, lengkap dengan daftar belanja.\n\n- 24 halaman, bisa dicetak di kertas A4\n- Tiap menu paling lama 20 menit\n- Tautan unduh muncul di halaman pesanan begitu pembayaranmu dikonfirmasi",
      price: 35_000,
      link: { label: "Unduh buku resep (PDF, 24 halaman)", url: "https://example.com/demo/buku-resep-bekal-seminggu.pdf" },
      note: "Simpan filenya di HP supaya bisa dibuka tanpa internet. Kalau tautannya bermasalah, balas lewat WhatsApp toko.",
      reviews: [
        { rating: 5, body: "Daftar belanjanya yang paling kepakai. Hari Minggu sekali jalan, seminggu beres." },
        { rating: 4, body: "Resepnya gampang. Fotonya kurang banyak." },
        { rating: 5, body: "Selesai bayar langsung bisa diunduh." },
      ],
    },
    reviews: [
      { product: "dimsum-ayam-udang", rating: 5, body: "Udangnya kerasa, tidak cuma nama. Sausnya diminta anak-anak terus.", reply: "Alhamdulillah kalau cocok, Bun. Lain kali kami lebihkan sausnya ya." },
      { product: "risol-mayo", rating: 5, body: "Isinya penuh sampai ujung. Goreng apinya kecil saja, kalau tidak luarnya duluan gosong." },
      { product: "nugget-ayam-homemade", rating: 4, body: "Rasanya enak, ayamnya berasa. Bentuknya macam-macam, tapi ya namanya buatan rumah." },
      { product: "dimsum-ayam-udang", rating: 4, body: "Enak. Dua biji kulitnya sobek waktu sampai, sisanya bagus." },
      { product: "sambal-bawang-botol", rating: 5, body: "Level 3 pedas betulan. Buat teman nasi dan telur ceplok saja sudah cukup." },
      { product: "risol-mayo", rating: 2, body: "Pesan hari Kamis, baru sampai Sabtu dan sudah setengah cair.", reply: "Mohon maaf, Bu. Sudah kami kirim gantinya hari Senin. Sejak itu pengiriman Kamis kami tutup jam 12." },
      { product: "pempek-palembang-campur", rating: 5, body: "Cukonya kental dan pedasnya pas. Suami asli Palembang, katanya lumayan.", waiting: true },
    ],
    products: [
      { title: "Dimsum Ayam Udang", slug: "dimsum-ayam-udang", tags: ["frozen", "hemat"], weight: 350, description: "Paha ayam dan udang cincang kasar, dibungkus kulit tipis. Kukus 10 menit langsung dari freezer.\n\n- Saus cocol dibungkus terpisah\n- Berat per biji kira-kira 25 gram\n- Mengandung udang, telur, dan gandum", variants: [{ title: "Isi 10", price: 35_000, stock: 40 }, { title: "Isi 20", price: 65_000, stock: 25, weightGrams: 650, bulkMinQuantity: 4, bulkPrice: 60_000 }] },
      { title: "Risol Mayo", slug: "risol-mayo", tags: ["frozen", "hemat"], weight: 550, description: "Isinya smoked beef, telur rebus, dan mayones. Goreng dari beku dengan api kecil, kira-kira 6 menit.", variants: [{ title: "Isi 10", price: 30_000, stock: 35 }, { title: "Isi 20", price: 55_000, stock: 20, weightGrams: 1_050 }] },
      { title: "Nugget Ayam", slug: "nugget-ayam-homemade", tags: ["frozen"], weight: 550, description: "Dada ayam giling dengan wortel parut sedikit. Sebungkus kira-kira 22 biji, bentuknya tidak seragam karena dipotong tangan.", variants: [{ title: "500 g", price: 42_000, stock: 25 }] },
      { title: "Bakso Sapi Urat", slug: "bakso-sapi-urat", tags: ["frozen"], weight: 550, description: "Bakso sapi dengan urat yang masih terasa digigit. Isi sekitar 25 butir, tanpa kuah.", variants: [{ title: "500 g", price: 58_000, stock: 20 }] },
      { title: "Siomay Bandung", slug: "siomay-bandung", tags: ["frozen", "hemat"], weight: 450, description: "Siomay tenggiri dengan bumbu kacang. Bumbunya kental, tambah air hangat sedikit sebelum disajikan.", variants: [{ title: "Isi 10", price: 32_000, stock: 25 }, { title: "Isi 25", price: 75_000, stock: 12, weightGrams: 1_000 }] },
      { title: "Pempek Campur", slug: "pempek-palembang-campur", tags: ["frozen", "hemat"], weight: 700, description: "Lenjer, kapal selam kecil, dan adaan, dengan cuko satu botol kecil.\n\n- Paket kecil: 8 biji\n- Paket keluarga: 18 biji, cukonya dua botol", variants: [{ title: "Paket kecil", price: 45_000, stock: 18 }, { title: "Paket keluarga", price: 95_000, stock: 10, weightGrams: 1_500 }] },
      { title: "Kebab Mini", slug: "kebab-mini", tags: ["frozen"], weight: 500, description: "Tortilla kecil isi daging sapi cincang. Panaskan di teflon tanpa minyak, 3 menit tiap sisi. Selada dan sausnya tambah sendiri.", variants: [{ title: "Isi 10", price: 38_000, stock: 20 }] },
      { title: "Cireng Isi Ayam Suwir", slug: "cireng-isi-ayam-suwir", tags: ["frozen"], weight: 450, description: "Cireng isi ayam suwir pedas manis. Paling enak begitu diangkat, kalau sudah dingin jadi alot.", variants: [{ title: "Isi 15", price: 25_000, stock: 35 }] },
      { title: "Sambal Bawang Botol", slug: "sambal-bawang-botol", tags: ["bumbu"], weight: 350, description: "Bawang merah, bawang putih, dan rawit yang digoreng pelan. Botol kaca 200 gram. Setelah dibuka simpan di kulkas.", variants: [{ title: "Level 1 (sedang)", price: 28_000, stock: 28 }, { title: "Level 3 (pedas)", price: 28_000, stock: 22 }] },
      { title: "Bumbu Rendang", slug: "bumbu-rendang-siap-masak", tags: ["bumbu"], weight: 280, description: "Bumbu halus untuk 1 kg daging. Tumis sampai harum, masukkan daging dan santan, lalu sabar tiga jam.", variants: [{ title: "250 g", price: 24_000, stock: 30 }] },
      { title: "Bumbu Soto Ayam", slug: "bumbu-soto-ayam", tags: ["bumbu"], weight: 180, description: "Bumbu kuning untuk satu ekor ayam, sudah dengan serai dan daun jeruk. Garamnya sedikit, tambah sesuai selera.", variants: [{ title: "150 g", price: 18_000, stock: 26 }] },
      { title: "Donat Kentang", slug: "donat-kentang", tags: ["frozen"], draft: true, description: "Masih coba resep. Kalau sudah pas, baru dijual.", variants: [{ title: "Isi 12", price: 35_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-glow-skin",
    name: "Glow Skin Lokal",
    description: "Perawatan kulit harian buatan Jakarta. Dua belas produk, wanginya tipis, dan daftar bahannya ditulis lengkap di kemasan.",
    whatsapp: "0812-0000-0303",
    contact: { publicAddress: "", publicCity: "Jakarta Pusat", publicEmail: `halo.glow@${DEMO_EMAIL_DOMAIN}` },
    theme: "responsive",
    template: "minimalis",
    accent: "rose",
    look: { corner: "halus", ground: "putih", photo: "tegak", wide: "4", logo: "tengah", rating: false, parts: ["banner", "koleksi", "cerita", "produk", "ulasan"] },
    announcement: "Gratis ongkir untuk belanja mulai Rp 200.000",
    featured: "wajah",
    story: { image: "lp-hero", title: "Tiga langkah saja dulu", text: "Cuci muka, pelembap, tabir surya. Kalau tiga itu sudah rutin, baru tambah yang lain. Kami lebih senang kamu beli sedikit dan habis dipakai." },
    menu: { group: "Koleksi", landing: "Facial Wash", guide: "Urutan Pemakaian" },
    hue: 325,
    pickup: { ...area(2), addressText: "Jl. Contoh Anggrek No. 45, Menteng, Jakarta Pusat 10330" },
    bank: { bankCode: "MANDIRI", accountNumber: "0000300303", holderName: "Maya Putri" },
    owner: { email: `owner-glow@${DEMO_EMAIL_DOMAIN}`, name: "Maya Putri" },
    staff: { email: `staff-glow@${DEMO_EMAIL_DOMAIN}`, name: "Fajar Nugroho" },
    billing: { termMonths: 3, paidTerms: 2, endsInDays: 60 },
    history: 70,
    costShare: 0.4,
    collections: [
      { key: "wajah", title: "Wajah", slug: "perawatan-wajah", description: "Dari cuci muka sampai tabir surya." },
      { key: "tubuh", title: "Tubuh", slug: "perawatan-tubuh", description: "Lotion dan lulur." },
      { key: "paket", title: "Paket", slug: "paket-hemat", description: "Beberapa produk sekaligus, lebih murah daripada satuan." },
    ],
    pages: [
      {
        title: "Tentang Kami",
        slug: "tentang-kami",
        body: `Glow Skin Lokal dijalankan Maya dan Fajar dari Jakarta. Kami mulai dari satu sabun muka, karena waktu itu susah mencari yang wanginya tidak menusuk.\n\nSampai sekarang produknya dua belas. Kami tidak menambah produk baru setiap bulan.\n\nProduk kami kosmetik untuk perawatan harian, bukan obat. Kalau kulitmu sedang bermasalah, periksakan dulu ke dokter kulit.\n\nWhatsApp 0812-0000-0303, setiap hari kerja jam 09.00–17.00 WIB.`,
      },
      {
        title: "Cara Belanja",
        slug: "cara-belanja",
        body: `1. Masukkan produk ke keranjang, lalu lanjut ke checkout.\n2. Isi alamat dan pilih kurir.\n3. Bayar dengan transfer bank atau COD.\n4. Setelah dikirim, nomor resi ada di halaman status pesanan. Tautannya muncul begitu kamu selesai memesan, jadi simpan ya.\n\nDikirim setiap hari kerja dari Jakarta Pusat. Batas pesanan jam 13.00.`,
      },
      {
        title: "Pengembalian",
        slug: "kebijakan-pengembalian",
        body: `Kami terima pengembalian dalam **7 hari** kalau:\n\n- botolnya bocor atau pecah di jalan\n- produknya salah\n- segelnya sudah terbuka waktu sampai\n\nKirim fotonya ke 0812-0000-0303. Kamu tidak perlu mengirim balik botol yang pecah.\n\nProduk yang sudah dipakai tidak bisa dikembalikan. Kalau ternyata tidak cocok di kulitmu, hentikan pemakaian dan ceritakan ke kami.`,
      },
      {
        title: "Urutan Pemakaian",
        slug: "urutan-pemakaian",
        body: `Mulai dari yang paling cair.\n\n## Pagi\n\n1. Facial wash\n2. Toner\n3. Serum\n4. Pelembap\n5. Sunscreen, dua ruas jari untuk wajah dan leher\n\n## Malam\n\n1. Facial wash, dua kali kalau tadi pakai riasan\n2. Toner\n3. Serum\n4. Pelembap\n\n## Produk baru\n\nCoba satu per satu, jarak seminggu. Oles dulu di belakang telinga dan tunggu sehari. Jadi kalau ada yang tidak cocok, kamu tahu yang mana.`,
      },
    ],
    posts: [
      {
        title: "Berapa Banyak Sunscreen yang Cukup?",
        slug: "takaran-sunscreen",
        category: "Pemakaian",
        picture: "sunscreen-daily-spf30",
        alt: "Tabung sunscreen harian",
        daysAgo: 5,
        body: `Paling sering keliru di takaran, bukan di merek. Kalau dioles terlalu tipis, perlindungannya jauh di bawah angka yang tertulis di kemasan.\n\n## Takarannya\n\nDua ruas jari, telunjuk dan jari tengah, untuk wajah dan leher. Kalau terasa banyak sekali, oleskan dua kali tipis-tipis.\n\n## Kapan diulang\n\nKalau seharian di luar, ulangi kira-kira tiap dua jam, juga setelah berkeringat atau wudu. Kalau di dalam ruangan jauh dari jendela, sekali di pagi hari biasanya cukup.\n\n## Yang sering terlewat\n\nTelinga, belakang leher, dan punggung tangan.`,
      },
      {
        title: "Mulai dari Tiga Produk Dulu",
        slug: "mulai-tiga-produk",
        category: "Kenalan",
        picture: "paket-rangkaian-dasar",
        alt: "Tiga botol rangkaian dasar",
        daysAgo: 21,
        body: `Banyak yang chat kami minta rangkaian lengkap. Biasanya kami sarankan tiga saja: sabun muka, pelembap, dan sunscreen.\n\nAlasannya sederhana. Kalau langsung pakai tujuh produk lalu kulitmu gatal, kamu tidak tahu yang mana penyebabnya.\n\n## Urutannya\n\n1. Dua minggu pertama, tiga produk itu saja.\n2. Kalau kulitmu baik-baik saja, tambah satu, misalnya toner.\n3. Beri jarak seminggu sebelum menambah lagi.\n\nKalau muncul merah atau perih yang tidak hilang, hentikan dulu dan periksakan ke dokter kulit. Produk kami untuk perawatan harian, bukan obat.`,
      },
    ],
    promo: {
      hubTitle: "Rangkaian dasar, tiga botol",
      hubSubtitle: "Facial wash, toner, dan pelembap dalam satu paket Rp 189.000.",
      bannerCtaLabel: "Lihat perawatan wajah",
      freeShipThresholdIdr: 200_000,
      voucher: { code: "GLOW15", kind: "percent", value: 1500, minPurchaseIdr: 120_000, maxDiscountIdr: 25_000, usageLimit: 80, buyerUsageLimit: 2 },
      flash: {
        title: "Potongan Awal Bulan",
        items: [
          { productSlug: "facial-wash-gentle-foam", variantIndex: 0, salePriceIdr: 47_000, stockCap: 15 },
          { productSlug: "serum-niacinamide-5", variantIndex: 0, salePriceIdr: 72_000, stockCap: 12 },
          { productSlug: "sunscreen-daily-spf30", variantIndex: 0, salePriceIdr: 69_000, stockCap: 15 },
        ],
      },
    },
    landing: {
      title: "Facial Wash Gentle Foam",
      slug: "promo-pekan-ini",
      fontScale: "regular",
      headline: "Sabun muka yang tidak bikin ketarik",
      subheadline: "Keluar sebagai busa, hampir tidak berbau, 100 ml. Rp 59.000.",
      signsTitle: "Habis cuci muka, biasanya…",
      signs: [
        { title: "Kulit terasa ketarik sampai pakai pelembap", body: "" },
        { title: "Wanginya masih tertinggal lama", body: "" },
        { title: "Busanya susah hilang, dibilas berkali-kali", body: "" },
      ],
      benefitsTitle: "Bedanya di sini",
      detailCaption: "Dua kali tekan cukup untuk seluruh wajah.",
      benefits: [
        { title: "Langsung jadi busa", body: "Pompanya yang membuat busa, jadi tidak perlu digosok lama." },
        { title: "Tanpa pewangi tambahan", body: "Bau aslinya samar, seperti sabun bayi." },
        { title: "Satu botol kira-kira dua bulan", body: "Untuk satu orang, dipakai pagi dan malam." },
      ],
      testimonialsTitle: "Cerita pemakai",
      testimonials: [
        { quote: "Yang saya suka, tidak ada wanginya. Busanya juga cepat hilang waktu dibilas.", name: "Lina M.", note: "Jakarta Pusat" },
        { quote: "Riasan tebal tetap harus dua kali cuci. Buat harian tanpa riasan, sudah cukup.", name: "Sari D.", note: "Surabaya" },
      ],
      stepsTitle: "Cara pakai",
      steps: [
        { title: "Basahi wajah", body: "Air biasa saja, jangan panas." },
        { title: "Usap 30 detik", body: "Dua pompa. Hindari mata." },
        { title: "Bilas dan tepuk kering", body: "Lanjut pelembap selagi kulit masih lembap." },
      ],
      guarantee: [
        { title: "Botol disegel", body: "Kalau segelnya rusak, kami ganti." },
        { title: "COD atau transfer", body: "Transfer ke rekening toko." },
        { title: "Dari Jakarta", body: "Berangkat setiap hari kerja." },
      ],
      orderTitle: "Pesan facial wash",
      orderNote: "Beli enam botol, harganya jadi Rp 53.000 per botol.",
    },
    reviews: [
      { product: "facial-wash-gentle-foam", rating: 5, body: "Akhirnya nemu sabun muka yang tidak wangi. Sudah botol kedua.", reply: "Makasih, Kak. Kalau pakai riasan tebal, ulangi sekali lagi ya cucinya." },
      { product: "toner-hydrating-rose", rating: 5, body: "Teksturnya seperti air dan cepat meresap. Wangi mawarnya tipis, sebentar juga hilang." },
      { product: "serum-niacinamide-5", rating: 4, body: "Ringan, tidak lengket. Pipetnya agak seret kalau isinya tinggal sedikit." },
      { product: "facial-wash-gentle-foam", rating: 4, body: "Enak dipakai. Semoga ada ukuran isi ulangnya." },
      { product: "sunscreen-daily-spf30", rating: 5, body: "Tidak bikin putih di kulit saya yang sawo matang." },
      { product: "toner-hydrating-rose", rating: 3, body: "Produknya bagus, tapi tutup botolnya longgar dan bocor sedikit di jalan.", reply: "Maaf ya, Kak. Sejak bulan ini tutupnya kami selotip. Botol gantinya sudah dikirim." },
      { product: "serum-niacinamide-5", rating: 5, body: "Baru seminggu, belum bisa cerita banyak. Sejauh ini cocok.", waiting: true },
    ],
    products: [
      { title: "Facial Wash Gentle Foam", slug: "facial-wash-gentle-foam", tags: ["wajah"], weight: 180, description: "Sabun muka yang keluar sebagai busa. Tidak pakai pewangi tambahan dan gampang dibilas.\n\nDua pompa untuk sekali cuci, pagi dan malam.", variants: [{ title: "100 ml", price: 59_000, stock: 45, bulkMinQuantity: 6, bulkPrice: 53_000 }] },
      { title: "Toner Hydrating Rose", slug: "toner-hydrating-rose", tags: ["wajah"], weight: 190, description: "Air mawar dan gliserin. Teksturnya seperti air, ditepuk pakai tangan saja supaya hemat.", variants: [{ title: "100 ml", price: 69_000, stock: 34 }, { title: "250 ml", price: 139_000, stock: 16, weightGrams: 380 }] },
      { title: "Serum Niacinamide 5%", slug: "serum-niacinamide-5", tags: ["wajah"], weight: 110, description: "Serum cair dengan niacinamide 5% dan zinc. Tiga tetes sebelum pelembap.\n\nKalau baru pertama pakai niacinamide, mulai dari dua hari sekali.", variants: [{ title: "20 ml", price: 89_000, stock: 30 }, { title: "30 ml", price: 119_000, stock: 18, weightGrams: 130 }] },
      { title: "Moisturizer Gel Aloe", slug: "moisturizer-gel-aloe", tags: ["wajah"], weight: 160, description: "Pelembap gel dengan lidah buaya. Dingin waktu dioles dan tidak mengilap.", variants: [{ title: "50 g", price: 79_000, stock: 28 }] },
      { title: "Sunscreen Daily SPF 30 PA++", slug: "sunscreen-daily-spf30", tags: ["wajah"], weight: 90, description: "Tabir surya harian yang tidak meninggalkan warna putih. Pakai dua ruas jari, ulangi tiap 2–3 jam kalau di luar.", variants: [{ title: "40 ml", price: 85_000, stock: 35 }] },
      { title: "Lip Balm Tinted", slug: "lip-balm-tinted", tags: ["wajah"], weight: 40, description: "Shea butter dengan sedikit warna. Cherry paling merah, Nude hampir tidak kelihatan.", variants: [{ title: "Cherry", price: 35_000, stock: 20 }, { title: "Peach", price: 35_000, stock: 17 }, { title: "Nude", price: 35_000, stock: 22 }] },
      { title: "Sheet Mask", slug: "sheet-mask-set", tags: ["wajah", "paket"], weight: 160, description: "Masker lembar dengan hyaluronic acid. Tempel 15 menit, jangan sampai kering. Sisa cairannya bisa untuk leher.", variants: [{ title: "Isi 5", price: 55_000, stock: 24 }, { title: "Isi 10", price: 99_000, stock: 11, weightGrams: 310 }] },
      { title: "Body Lotion Vanilla", slug: "body-lotion-vanilla", tags: ["tubuh"], weight: 310, description: "Lotion wangi vanila yang tidak terlalu manis. Cepat kering, jadi bisa langsung pakai baju.", variants: [{ title: "250 ml", price: 65_000, stock: 26 }] },
      { title: "Face Mist Green Tea", slug: "face-mist-green-tea", tags: ["wajah"], weight: 120, description: "Semprotan teh hijau untuk tengah hari. Bisa di atas riasan, semprot dari jarak sejengkal.", variants: [{ title: "60 ml", price: 49_000, stock: 30 }] },
      { title: "Scrub Kopi", slug: "scrub-kopi-body", tags: ["tubuh"], weight: 290, description: "Ampas kopi dan minyak kelapa untuk badan, jangan untuk wajah. Seminggu sekali cukup. Lantai kamar mandi jadi licin, siram setelahnya.", variants: [{ title: "200 g", price: 52_000, stock: 21 }] },
      { title: "Paket Rangkaian Dasar", slug: "paket-rangkaian-dasar", tags: ["paket", "wajah"], weight: 520, description: "Facial Wash 100 ml, Toner Rose 100 ml, dan Moisturizer Gel 50 g. Kalau beli satuan Rp 207.000.", variants: [{ title: "3 produk", price: 189_000, stock: 12 }] },
      { title: "Paket Badan", slug: "paket-perawatan-tubuh", tags: ["paket", "tubuh"], weight: 600, description: "Body Lotion 250 ml dan Scrub Kopi 200 g. Kalau beli satuan Rp 117.000.", variants: [{ title: "2 produk", price: 105_000, stock: 10 }] },
      { title: "Hair Oil Kemiri", slug: "hair-oil-kemiri", tags: ["tubuh"], draft: true, description: "Menunggu label dari percetakan.", variants: [{ title: "50 ml", price: 45_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-gadget-hub",
    name: "Gadget Hub Aksesoris",
    description: "Kabel, charger, power bank, dan perlengkapan meja kerja. Semua dicoba dulu sebelum dikirim dari Surabaya.",
    whatsapp: "0812-0000-0404",
    contact: { publicAddress: "Jl. Contoh Flamboyan No. 112, Gubeng", publicCity: "Surabaya", publicEmail: `halo.gadget@${DEMO_EMAIL_DOMAIN}` },
    theme: "responsive",
    template: "galeri",
    accent: "indigo",
    look: { corner: "halus", ground: "abu", photo: "asli", wide: "5", rating: true, bar: true, parts: ["flash", "voucher", "produk"] },
    announcement: "Rusak dalam 7 hari? Kirim videonya, kami tukar.",
    featured: "daya",
    story: { image: "lp-hero", title: "", text: "" },
    menu: { group: "Kategori", landing: "Kabel 60 W", guide: "Klaim Garansi" },
    hue: 215,
    pickup: { ...area(3), addressText: "Jl. Contoh Flamboyan No. 112, Gubeng, Surabaya 60281" },
    bank: { bankCode: "BNI", accountNumber: "0000400404", holderName: "Bayu Saputra" },
    owner: { email: `owner-gadget@${DEMO_EMAIL_DOMAIN}`, name: "Bayu Saputra" },
    staff: { email: `staff-gadget@${DEMO_EMAIL_DOMAIN}`, name: "Nina Kurnia" },
    billing: { termMonths: 1, paidTerms: 4, endsInDays: -1 },
    history: 60,
    costShare: 0.65,
    signals: { meta: "100000000000004" },
    collections: [
      { key: "daya", title: "Kabel & Charger", slug: "pengisian-daya", description: "Kabel, adaptor, dan power bank." },
      { key: "meja", title: "Meja Kerja", slug: "aksesori-meja-kerja", description: "Mouse, keyboard, dudukan, dan lampu." },
      { key: "hp", title: "Aksesori HP & Audio", slug: "audio", description: "Casing, pelindung layar, holder, dan earphone." },
    ],
    pages: [
      {
        title: "Tentang Kami",
        slug: "tentang-kami",
        body: `Gadget Hub dijalankan Bayu dan Nina dari ruko kecil di Gubeng, Surabaya. Dulu servis HP, jadi tahu kabel mana yang sering balik.\n\nTiap barang dicolok dulu sebelum dibungkus. Yang tidak lolos kami kembalikan ke pemasok.\n\n- Buka: Senin–Sabtu, 10.00–19.00 WIB\n- WhatsApp: 0812-0000-0404\n- Bisa ambil sendiri di ruko, kabari dulu`,
      },
      {
        title: "Cara Belanja",
        slug: "cara-belanja",
        body: `1. Pilih barang. Untuk casing dan tempered glass, cocokkan ukuran layar HP-nya dulu.\n2. Checkout, isi alamat, pilih kurir.\n3. Bayar COD atau transfer.\n4. Resi muncul di halaman status pesanan.\n\nPesanan sebelum jam 15.00 dikirim hari itu, Senin sampai Sabtu.`,
      },
      {
        title: "Pengembalian Barang",
        slug: "kebijakan-pengembalian",
        body: `**Salah beli.** Boleh dikembalikan dalam 7 hari kalau segelnya belum dibuka. Ongkir dua arah ditanggung pembeli.\n\n**Barang cacat atau salah kirim.** Lihat halaman Klaim Garansi. Ongkirnya kami yang tanggung.\n\nUang kembali lewat transfer, paling lama 3 hari kerja setelah barangnya sampai di kami.`,
      },
      {
        title: "Klaim Garansi",
        slug: "klaim-garansi",
        body: `Garansinya **7 hari** sejak paket sampai, tukar unit baru.\n\n## Yang ditanggung\n\n- Mati total atau tidak mengisi\n- Tombol tidak berfungsi\n- Salah satu sisi earphone tidak bunyi\n\n## Yang tidak ditanggung\n\n- Kena air\n- Kabel putus karena terjepit atau digigit kucing\n- Tempered glass retak setelah dipasang\n\n## Caranya\n\n1. Kirim nomor pesanan dan video masalahnya ke 0812-0000-0404.\n2. Kami balas di hari kerja yang sama.\n3. Kirim barangnya, unit pengganti berangkat begitu paketmu sampai.`,
      },
    ],
    posts: [
      {
        title: "Kenapa HP Lama Penuhnya Padahal Charger 20 W",
        slug: "hp-lama-penuh",
        category: "Pengisian daya",
        picture: "charger-adaptor-20w",
        alt: "Charger 20 watt USB-C",
        daysAgo: 3,
        body: `Angka di charger itu batas atas. Yang menentukan tetap HP-nya, dan kabelnya ikut berpengaruh.\n\n## Cek tiga hal ini\n\n1. **Batas HP-nya.** Lihat di kotak atau situs pabriknya. Kalau HP-mu cuma menerima 10 W, charger 60 W pun hasilnya sama.\n2. **Kabelnya.** Kabel lama yang sudah bengkok di pangkal sering turun arusnya. Coba tukar kabel dulu sebelum beli charger.\n3. **Suhunya.** HP yang panas sengaja memperlambat pengisian. Lepas casing-nya, jangan dipakai main game.\n\nSatu lagi: di atas 80 persen pengisian memang melambat. Itu normal, untuk menjaga baterainya.`,
      },
      {
        title: "Meja Kerja Sempit, Leher Tidak Pegal",
        slug: "meja-kerja-sempit",
        category: "Meja kerja",
        picture: "stand-laptop-aluminium-lipat",
        alt: "Stand laptop aluminium",
        daysAgo: 17,
        body: `Laptop di atas meja membuat kita menunduk. Yang perlu diubah cuma tinggi layarnya.\n\n## Aturannya\n\n- Tepi atas layar kira-kira sejajar mata.\n- Siku menekuk sekitar 90 derajat waktu mengetik.\n- Layar sejauh satu lengan.\n\nBegitu laptopnya naik, keyboard bawaannya jadi terlalu tinggi. Jadi stand hampir selalu butuh keyboard dan mouse terpisah.\n\n## Kalau belum mau beli apa-apa\n\nGanjal dengan dua buku tebal dan coba seminggu. Kalau terasa bedanya, baru beli.`,
      },
    ],
    promo: {
      hubTitle: "Kabel dan charger lagi turun harga",
      hubSubtitle: "Sampai stok promonya habis. Belanja Rp 200.000 ongkirnya gratis.",
      bannerCtaLabel: "Lihat kabel & charger",
      freeShipThresholdIdr: 200_000,
      voucher: { code: "GADGET15RB", kind: "fixed", value: 15_000, minPurchaseIdr: 100_000, maxDiscountIdr: null, usageLimit: 100, buyerUsageLimit: 2 },
      flash: {
        title: "Turun Harga Seminggu",
        items: [
          { productSlug: "kabel-usb-c-fast-charging", variantIndex: 0, salePriceIdr: 27_000, stockCap: 20 },
          { productSlug: "charger-adaptor-20w", variantIndex: 0, salePriceIdr: 74_000, stockCap: 12 },
          { productSlug: "earphone-tws-bluetooth-53", variantIndex: 0, salePriceIdr: 169_000, stockCap: 10 },
        ],
      },
    },
    landing: {
      title: "Kabel USB-C 60 W",
      slug: "promo-pekan-ini",
      fontScale: "compact",
      headline: "Kabel USB-C 60 W, anyaman nilon",
      subheadline: "Kuat untuk HP, tablet, dan laptop tipis. Panjang 1 m Rp 35.000, 2 m Rp 49.000.",
      signsTitle: "Tanda kabel minta diganti",
      signs: [
        { title: "Harus digoyang dulu baru mengisi", body: "" },
        { title: "Karetnya sobek di dekat colokan", body: "" },
        { title: "Semalaman dicas, paginya belum penuh", body: "" },
      ],
      benefitsTitle: "Spesifikasi",
      detailCaption: "Kepala aluminium. Bagian yang paling sering patah diberi pelindung lebih panjang.",
      benefits: [
        { title: "60 W (20 V, 3 A)", body: "Kecepatannya mengikuti charger. Pakai charger 20 W, jalannya ya 20 W." },
        { title: "Data 480 Mbps", body: "Bisa untuk pindah foto ke laptop. Tidak bisa untuk monitor." },
        { title: "USB-C di dua ujung", body: "Tidak cocok untuk charger lama yang lubangnya kotak." },
      ],
      testimonialsTitle: "Dari pembeli",
      testimonials: [
        { quote: "Beli yang 2 meter, akhirnya bisa main HP sambil dicas di kasur.", name: "Yusuf H.", note: "Surabaya" },
        { quote: "Tiga bulan keluar masuk tas kerja, anyamannya belum ada yang lepas.", name: "Dimas S.", note: "Surabaya" },
      ],
      stepsTitle: "Kalau mengisinya lambat",
      steps: [
        { title: "Cek tulisan di charger", body: "Cari tulisan PD atau 20 W ke atas." },
        { title: "Bersihkan lubang HP", body: "Debu saku sering bikin colokannya tidak masuk penuh." },
        { title: "Masih lambat juga?", body: "Kirim videonya ke WhatsApp kami." },
      ],
      guarantee: [
        { title: "Tukar 7 hari", body: "Kalau tidak mengisi atau longgar." },
        { title: "Sudah dicoba", body: "Tiap kabel dicolok sebelum dikirim." },
        { title: "COD bisa", body: "Transfer juga bisa." },
      ],
      orderTitle: "1 meter atau 2 meter?",
      orderNote: "Beli lima kabel 2 m, harganya jadi Rp 42.000 per kabel.",
    },
    reviews: [
      { product: "kabel-usb-c-fast-charging", rating: 5, body: "Ngecas laptop kantor bisa. Kabelnya agak kaku waktu baru.", reply: "Betul, Kak. Dipakai beberapa hari nanti lemas sendiri." },
      { product: "charger-adaptor-20w", rating: 5, body: "Kecil, tidak menutupi colokan sebelahnya. Hangat sedikit waktu dipakai, wajar." },
      { product: "power-bank-10000-slim", rating: 4, body: "Tipis dan enteng. HP saya terisi dua kali kurang sedikit." },
      { product: "kabel-usb-c-fast-charging", rating: 4, body: "Pesan 2 m, panjangnya pas. Bungkusnya cuma plastik klip, tapi tidak masalah." },
      { product: "earphone-tws-bluetooth-53", rating: 3, body: "Suaranya lumayan untuk harga segini. Mikrofonnya kurang jelas kalau di jalan.", reply: "Terima kasih sudah jujur, Kak. Memang lebih cocok untuk dengar musik daripada telepon di luar." },
      { product: "charger-adaptor-20w", rating: 5, body: "Barang sampai besoknya. Sudah saya coba di dua HP, aman.", waiting: true },
    ],
    products: [
      { title: "Kabel USB-C 60 W Nilon", slug: "kabel-usb-c-fast-charging", crop: [60, 140, 880, 740], tags: ["daya"], weight: 80, description: "USB-C ke USB-C, anyaman nilon abu-abu tua.\n\n- Daya sampai 60 W\n- Data 480 Mbps\n- Tidak untuk sambungan monitor", variants: [{ title: "1 m", price: 35_000, stock: 65, sku: "CB-C-1M" }, { title: "2 m", price: 49_000, stock: 45, sku: "CB-C-2M", bulkMinQuantity: 5, bulkPrice: 42_000 }] },
      { title: "Charger 20 W USB-C", slug: "charger-adaptor-20w", crop: [80, 180, 840, 700], tags: ["daya"], weight: 110, description: "Kepala charger satu lubang USB-C, 20 W PD. Kabelnya dijual terpisah.", variants: [{ title: "Putih", price: 89_000, stock: 30 }, { title: "Hitam", price: 89_000, stock: 25 }] },
      { title: "Power Bank Slim 10.000 mAh", slug: "power-bank-10000-slim", crop: [40, 220, 920, 613], tags: ["daya"], weight: 260, description: "Tebal 1,5 cm, berat 190 gram. Satu USB-C dan satu USB-A, bisa dipakai bareng.\n\nBoleh dibawa ke kabin pesawat, jangan ditaruh di bagasi.", variants: [{ title: "Hitam", price: 169_000, stock: 20 }, { title: "Biru", price: 169_000, stock: 12 }, { title: "Putih", price: 169_000, stock: 14 }] },
      { title: "Earphone TWS Bluetooth 5.3", slug: "earphone-tws-bluetooth-53", crop: [120, 60, 760, 920], tags: ["hp"], weight: 120, description: "Tahan 5 jam sekali pakai, 24 jam dengan kotaknya. Karet telinga tiga ukuran.", variants: [{ title: "Hitam", price: 199_000, stock: 22 }, { title: "Putih", price: 199_000, stock: 16 }] },
      { title: "Casing Bening Anti Bentur", slug: "casing-silikon-bening", crop: [230, 20, 540, 960], tags: ["hp"], weight: 60, description: "TPU bening, sudutnya lebih tebal. Lama-lama agak menguning, itu sifat bahannya.\n\nCocokkan ukuran layar dan letak kameranya lewat chat dulu.", variants: [{ title: "6,1 inci", price: 29_000, stock: 50 }, { title: "6,7 inci", price: 29_000, stock: 45 }] },
      { title: "Tempered Glass Full Cover", slug: "tempered-glass-full-cover", tags: ["hp"], weight: 90, description: "Kaca 0,3 mm dengan tepi hitam. Dapat kain lap dan stiker pengangkat debu.", variants: [{ title: "6,1 inci", price: 25_000, stock: 70 }, { title: "6,7 inci", price: 25_000, stock: 55 }] },
      { title: "Holder HP Magnet untuk AC Mobil", slug: "holder-hp-mobil-magnetik", crop: [110, 170, 820, 660], tags: ["hp"], weight: 130, description: "Dijepit di kisi AC. Dapat dua pelat besi tipis untuk ditempel di casing. Kisi AC bulat tidak bisa.", variants: [{ title: "Hitam", price: 55_000, stock: 30 }] },
      { title: "Tripod Mini Kaki Lentur", slug: "tripod-mini-fleksibel", crop: [235, 60, 580, 900], tags: ["meja"], weight: 240, description: "Kakinya bisa dililit ke pagar atau dahan. Tinggi 25 cm, dengan remote Bluetooth.", variants: [{ title: "Hitam", price: 45_000, stock: 24 }] },
      { title: "Mouse Wireless Silent", slug: "mouse-wireless-silent-click", crop: [80, 200, 860, 650], tags: ["meja"], weight: 140, description: "Kliknya hampir tidak bunyi, aman untuk kerja malam. DPI 800, 1200, 1600. Baterai AA satu, belum termasuk.", variants: [{ title: "Hitam", price: 79_000, stock: 22 }, { title: "Abu-abu", price: 79_000, stock: 16 }] },
      { title: "Keyboard Bluetooth 65%", slug: "keyboard-bluetooth-mini", crop: [20, 250, 960, 540], tags: ["meja"], weight: 620, description: "Bisa pindah antara tiga perangkat. Tombol panah ada, angka di kanan tidak ada. Isi ulang lewat USB-C.", variants: [{ title: "Putih", price: 189_000, stock: 12 }] },
      { title: "Stand Laptop Aluminium", slug: "stand-laptop-aluminium-lipat", crop: [40, 180, 920, 700], tags: ["meja"], weight: 480, description: "Enam tingkat tinggi, muat laptop 11 sampai 17 inci. Dilipat jadi seukuran payung kecil.", variants: [{ title: "Silver", price: 149_000, stock: 15 }] },
      { title: "Ring Light 10 Inci", slug: "ring-light-10-inci", crop: [180, 20, 660, 960], tags: ["meja"], weight: 900, description: "Lampu bulat untuk foto produk atau rapat online. Tiga warna cahaya, colok ke USB. Tripodnya tripod meja, tingginya 20 cm.", variants: [{ title: "Hitam", price: 125_000, stock: 12 }] },
      { title: "Strap Smartwatch 22 mm", slug: "strap-smartwatch-silikon-22", crop: [170, 10, 660, 980], tags: ["hp"], weight: 50, description: "Silikon lembut. Hanya untuk jam dengan lebar tali 22 mm, ukur dulu sebelum pesan.", variants: [{ title: "Hitam", price: 39_000, stock: 30 }, { title: "Navy", price: 39_000, stock: 25 }, { title: "Merah", price: 39_000, stock: 18 }] },
      { title: "Speaker Bluetooth Mini", slug: "speaker-bluetooth-mini", tags: ["hp"], draft: true, description: "Barangnya masih di jalan dari pemasok.", variants: [{ title: "Hitam", price: 149_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-omah-serambi",
    name: "Omah Serambi",
    description: "Perabot kecil dari serat, kayu, dan tanah liat. Dikerjakan perajin di Jawa Timur, dikirim dari Surabaya.",
    whatsapp: "0812-0000-0505",
    contact: { publicAddress: "", publicCity: "Surabaya", publicEmail: `halo.omah@${DEMO_EMAIL_DOMAIN}` },
    theme: "responsive",
    template: "minimalis",
    accent: "teal",
    look: { heading: "serif", corner: "siku", ground: "hangat", photo: "kotak", wide: "3", logo: "kiri", rating: false, parts: ["banner", "cerita", "pilihan", "koleksi", "produk"] },
    announcement: "",
    featured: "anyaman",
    story: { image: "cerita", title: "Satu keranjang, satu hari", text: "Keranjang kami dianyam di rumah-rumah perajin di sekitar Tulungagung. Ukuran besar selesai dalam satu hari penuh, jadi tidak ada dua yang persis sama.\n\nKalau warnanya sedikit berbeda dari foto, itu warna seratnya sendiri. Kami tidak mengecatnya." },
    menu: { landing: "Keranjang Seagrass", guide: "Merawat Bahan Alami" },
    hue: 175,
    pickup: { ...area(3), addressText: "Jl. Contoh Wijaya Kusuma No. 6, Gubeng, Surabaya 60281" },
    bank: { bankCode: "BCA", accountNumber: "0000500505", holderName: "Laras Ayuningtyas" },
    owner: { email: `owner-omah@${DEMO_EMAIL_DOMAIN}`, name: "Laras Ayuningtyas" },
    staff: { email: `staff-omah@${DEMO_EMAIL_DOMAIN}`, name: "Seno Wibowo" },
    billing: { termMonths: 1, paidTerms: 2, endsInDays: 2 },
    history: 40,
    costShare: 0.5,
    collections: [
      { key: "anyaman", title: "Anyaman", slug: "anyaman", description: "Seagrass, rotan, dan sabut kelapa." },
      { key: "kain", title: "Kain", slug: "kain", description: "Linen dan katun yang boleh kusut." },
      { key: "meja", title: "Meja Makan", slug: "meja-makan", description: "Mug, nampan, tatakan, dan taplak." },
      { key: "dinding", title: "Dinding & Sudut", slug: "dinding-sudut", description: "Cermin, ambalan, dan vas." },
    ],
    pages: [
      {
        title: "Tentang Omah Serambi",
        slug: "tentang-kami",
        body: `Serambi itu bagian rumah yang paling sering dipakai duduk. Barang yang kami jual kurang lebih untuk itu: dipakai, bukan dipajang.\n\nLaras memilih barangnya, Seno yang membungkus dan mengirim. Kami bekerja dengan sebelas perajin, kebanyakan ibu-ibu yang menganyam di sela pekerjaan rumah.\n\nJumlahnya memang sedikit. Kalau sebuah barang habis, biasanya ada lagi dua sampai tiga minggu kemudian.\n\nWhatsApp 0812-0000-0505, Senin sampai Jumat.`,
      },
      {
        title: "Pemesanan dan Pengiriman",
        slug: "cara-belanja",
        body: `Pesan lewat situs ini, bayar dengan transfer atau COD.\n\nBarang pecah belah kami bungkus dengan kertas sarang lebah dan kardus dobel. Karena itu perlu satu hari tambahan sebelum dikirim.\n\nKeranjang besar dan cermin dihitung dari ukurannya, bukan beratnya. Ongkirnya sudah terlihat sebelum kamu memesan.\n\nPengiriman hari Senin, Rabu, dan Jumat.`,
      },
      {
        title: "Pengembalian",
        slug: "kebijakan-pengembalian",
        body: `Kalau ada yang pecah di jalan, foto barang dan kardusnya dalam **2 hari** sejak diterima. Kami kirim gantinya, atau uangnya kembali kalau stoknya habis.\n\nBerubah pikiran juga boleh, sampai 7 hari, selama barangnya belum dipakai. Ongkir baliknya ditanggung pembeli.\n\nPerbedaan warna serat, bintik glasir, dan ukuran yang selisih satu dua senti bukan cacat.`,
      },
      {
        title: "Merawat Bahan Alami",
        slug: "merawat-bahan-alami",
        body: `## Seagrass dan rotan\n\nJauhkan dari kamar mandi. Kalau lembap, jemur sebentar di tempat teduh. Debunya cukup disikat kering.\n\n## Linen\n\nCuci dengan air dingin, jangan diperas kuat. Tidak perlu disetrika, lipatannya memang begitu.\n\n## Kayu\n\nLap, jangan direndam. Sebulan sekali oles minyak kelapa tipis-tipis supaya tidak kering.\n\n## Keramik\n\nDicuci biasa. Dasarnya tidak diglasir, jadi pakai tatakan di meja kayu.`,
      },
    ],
    posts: [
      {
        title: "Seharian di Rumah Perajin Seagrass",
        slug: "seharian-di-rumah-perajin",
        category: "Cerita perajin",
        picture: "cerita",
        alt: "Tangan perajin menganyam keranjang",
        daysAgo: 8,
        body: `Seagrass datang dalam keadaan kering dan kaku. Sebelum dianyam harus dibasahi dulu, kalau tidak, patah.\n\nDari situ alasnya dibuat, lalu dindingnya naik memutar. Bagian yang paling lama justru bibirnya: ujung-ujung serat dilipat ke dalam supaya tidak menusuk tangan.\n\nSatu keranjang kira-kira satu hari, di sela memasak dan menjemput anak. Karena itu lingkarnya bisa beda satu dua senti antara satu keranjang dan yang lain.\n\nKalau kamu membeli dua dan ingin yang mirip, tulis di catatan pesanan. Kami pilihkan yang ukurannya paling dekat.`,
      },
      {
        title: "Linen Memang Kusut",
        slug: "linen-memang-kusut",
        category: "Merawat barang",
        picture: "taplak-meja-linen",
        alt: "Taplak meja linen di meja makan",
        daysAgo: 23,
        body: `Pertanyaan yang paling sering masuk: kok kusut? Jawabannya, karena memang linen.\n\nSeratnya tidak lentur seperti katun, jadi lipatannya tinggal. Makin sering dicuci makin lembut, dan kusutnya jadi lebih halus.\n\n## Kalau mau lebih rapi\n\n- Kibaskan waktu masih basah, lalu jemur rata.\n- Setrika selagi lembap, dari sisi belakang.\n- Jangan dilipat terlalu lama di lemari. Digulung lebih baik.\n\nNoda teh atau kopi sebaiknya langsung dibilas air dingin. Kalau sudah kering, rendam sebentar dengan sabun cuci piring sebelum dicuci.`,
      },
    ],
    promo: {
      hubTitle: "Barang kecil untuk rumah yang dipakai",
      hubSubtitle: "Anyaman seagrass, linen, dan keramik dari perajin Jawa Timur.",
      bannerCtaLabel: "Lihat anyaman",
      freeShipThresholdIdr: 400_000,
      voucher: { code: "SERAMBI20", kind: "fixed", value: 20_000, minPurchaseIdr: 250_000, maxDiscountIdr: null, usageLimit: 50, buyerUsageLimit: 1 },
    },
    landing: {
      title: "Keranjang Seagrass",
      slug: "keranjang-seagrass",
      fontScale: "large",
      headline: "Keranjang untuk selimut, mainan, atau cucian",
      subheadline: "Seagrass anyam tangan, tiga ukuran. Mulai Rp 95.000.",
      signsTitle: "Ada yang begini di rumah?",
      signs: [
        { title: "Selimut menumpuk di ujung sofa", body: "" },
        { title: "Mainan anak tercecer sampai dapur", body: "" },
        { title: "Tanaman bagus, potnya masih plastik hitam", body: "" },
      ],
      benefitsTitle: "Tentang keranjangnya",
      detailCaption: "Pegangannya menyatu dengan anyaman, bukan ditempel.",
      benefits: [
        { title: "Berdiri sendiri", body: "Dasarnya dianyam rapat, jadi tidak rebah waktu kosong." },
        { title: "Kuat diangkat", body: "Ukuran besar aman untuk isi sekitar 8 kg." },
        { title: "Tidak dicat", body: "Warnanya akan menua jadi lebih cokelat setelah beberapa bulan." },
      ],
      testimonialsTitle: "Dari rumah pembeli",
      testimonials: [
        { quote: "Yang besar muat dua selimut tebal. Bau rumput keringnya hilang setelah seminggu.", name: "Ayu P.", note: "Surabaya" },
        { quote: "Datangnya agak penyok karena dilipat, tapi balik bentuk setelah diisi.", name: "Citra W.", note: "Jakarta Pusat" },
      ],
      stepsTitle: "Waktu baru sampai",
      steps: [
        { title: "Keluarkan isian kertasnya", body: "Kertas itu menjaga bentuknya di jalan." },
        { title: "Angin-anginkan semalam", body: "Supaya bau seratnya berkurang." },
        { title: "Rapikan bibirnya", body: "Tekan pelan dengan tangan, seratnya masih lentur." },
      ],
      guarantee: [
        { title: "Diganti kalau rusak", body: "Kabari dalam 2 hari dengan foto." },
        { title: "COD atau transfer", body: "Transfer ke rekening toko." },
        { title: "Dari Surabaya", body: "Berangkat Senin, Rabu, Jumat." },
      ],
      orderTitle: "Pilih ukuran",
      orderNote: "Diameter: kecil 22 cm, sedang 30 cm, besar 38 cm.",
    },
    reviews: [
      { product: "keranjang-seagrass", rating: 5, body: "Dipakai untuk mainan anak. Sudah ditarik ke mana-mana, anyamannya masih rapat.", reply: "Senang dengarnya. Kalau bibirnya mulai turun, isi penuh semalam, nanti tegak lagi." },
      { product: "sarung-bantal-linen", rating: 5, body: "Warna terakotanya persis seperti di foto. Kainnya tebal, ritsletingnya di bawah jadi tidak kelihatan." },
      { product: "mug-keramik-bintik", rating: 4, body: "Bintiknya beda-beda tiap mug. Pegangannya agak kecil untuk jari saya." },
      { product: "keranjang-seagrass", rating: 4, body: "Bagus, cuma minggu pertama bau jerami. Sekarang sudah tidak." },
      { product: "mug-keramik-bintik", rating: 2, body: "Satu dari empat mug retak di pegangannya.", reply: "Mohon maaf. Mug penggantinya sudah berangkat kemarin, yang retak tidak perlu dikirim balik." },
      { product: "sarung-bantal-linen", rating: 5, body: "Beli dua krem dua hijau. Isinya beli sendiri ya, saya sempat kelewat bacanya.", waiting: true },
    ],
    products: [
      { title: "Keranjang Seagrass", slug: "keranjang-seagrass", tags: ["anyaman"], weight: 900, description: "Keranjang bulat anyam tangan dengan dua pegangan.\n\n- Kecil: diameter 22 cm, tinggi 20 cm\n- Sedang: diameter 30 cm, tinggi 27 cm\n- Besar: diameter 38 cm, tinggi 34 cm", variants: [{ title: "Kecil", price: 95_000, stock: 16, weightGrams: 500 }, { title: "Sedang", price: 145_000, stock: 14 }, { title: "Besar", price: 195_000, stock: 9, weightGrams: 1_500 }] },
      { title: "Sarung Bantal Linen", slug: "sarung-bantal-linen", tags: ["kain"], weight: 180, description: "Untuk bantal 45 × 45 cm. Ritsleting di sisi bawah.\n\nIsinya tidak termasuk.", variants: [{ title: "Terakota", price: 89_000, stock: 20 }, { title: "Krem", price: 89_000, stock: 24 }, { title: "Hijau sage", price: 89_000, stock: 15 }] },
      { title: "Mug Keramik Bintik", slug: "mug-keramik-bintik", tags: ["meja"], weight: 420, description: "Isi 300 ml, dasarnya tidak diglasir. Bintik cokelatnya muncul sendiri waktu dibakar, jadi tiap mug berbeda.", variants: [{ title: "Satuan", price: 65_000, stock: 26 }, { title: "Isi 4", price: 239_000, stock: 8, weightGrams: 1_700 }] },
      { title: "Vas Keramik Doff", slug: "vas-keramik-doff", tags: ["dinding"], weight: 1_100, description: "Putih tulang, permukaannya kasar halus. Cocok untuk bunga kering, tapi kedap air juga.\n\nTinggi 18 cm atau 26 cm. Bunganya tidak termasuk.", variants: [{ title: "18 cm", price: 119_000, stock: 12 }, { title: "26 cm", price: 175_000, stock: 7, weightGrams: 1_900 }] },
      { title: "Selimut Rajut Katun", slug: "selimut-rajut-katun", tags: ["kain"], weight: 1_300, description: "Rajutan besar warna gandum, 130 × 170 cm. Cukup untuk satu orang di sofa. Jangan digantung waktu dijemur, nanti memanjang.", variants: [{ title: "130 × 170 cm", price: 285_000, stock: 9 }] },
      { title: "Nampan Kayu Mahoni", slug: "nampan-kayu-mahoni", tags: ["meja"], weight: 950, description: "Kayu mahoni 40 × 25 cm, pinggirnya 4 cm supaya gelas tidak meluncur. Dua lubang untuk pegangan. Tidak dipernis, hanya dioles minyak.", variants: [{ title: "40 × 25 cm", price: 135_000, stock: 13 }] },
      { title: "Cermin Bingkai Rotan", slug: "cermin-rotan-bulat", tags: ["dinding", "anyaman"], weight: 2_200, description: "Diameter luar 50 cm, cerminnya 36 cm. Ada kait di belakang. Pakunya siapkan sendiri.", variants: [{ title: "50 cm", price: 245_000, stock: 6 }] },
      { title: "Ambalan Kayu Gantung", slug: "ambalan-kayu-tali", tags: ["dinding"], weight: 1_200, description: "Papan jati belanda 40 × 14 cm dengan tali katun. Kuat untuk pot kecil dan beberapa buku, jangan lebih dari 4 kg.", variants: [{ title: "Satu tingkat", price: 98_000, stock: 14 }] },
      { title: "Tatakan Gelas Rotan", slug: "tatakan-gelas-rotan", tags: ["anyaman", "meja"], weight: 160, description: "Diameter 10 cm. Kalau kena tumpahan kopi, lap saja selagi basah.", variants: [{ title: "Isi 4", price: 48_000, stock: 30 }, { title: "Isi 6", price: 68_000, stock: 18, weightGrams: 230 }] },
      { title: "Taplak Meja Linen", slug: "taplak-meja-linen", tags: ["kain", "meja"], weight: 480, description: "Hijau sage, pinggirnya dijahit lipat. Ukuran kecil untuk meja empat kursi, besar untuk enam kursi.", variants: [{ title: "130 × 130 cm", price: 169_000, stock: 10 }, { title: "140 × 200 cm", price: 229_000, stock: 8, weightGrams: 720 }] },
      { title: "Keset Sabut Kelapa", slug: "keset-sabut-kelapa", tags: ["anyaman"], weight: 1_400, description: "Polos, 60 × 40 cm. Minggu pertama serabutnya rontok sedikit, itu biasa. Taruh di tempat yang tidak kena hujan.", variants: [{ title: "60 × 40 cm", price: 79_000, stock: 17 }] },
      { title: "Bangku Rotan Pendek", slug: "bangku-rotan-pendek", tags: ["anyaman"], draft: true, description: "Contoh pertamanya masih goyang. Menunggu perbaikan dari perajin.", variants: [{ title: "Tinggi 35 cm", price: 320_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-kebun-sudut",
    name: "Kebun Sudut",
    description: "Tanaman dalam pot, media tanam, dan alat berkebun kecil dari Bandung. Tiap tanaman difoto dulu sebelum dikirim.",
    whatsapp: "0812-0000-0606",
    contact: { publicAddress: "Jl. Contoh Trembesi No. 17, Bandung Wetan", publicCity: "Bandung", publicEmail: `halo.kebun@${DEMO_EMAIL_DOMAIN}` },
    theme: "responsive",
    template: "galeri",
    accent: "emerald",
    look: { heading: "serif", corner: "bulat", ground: "putih", photo: "asli", wide: "4", rating: false, bar: true, parts: ["banner", "pilihan", "cerita", "produk", "ulasan"] },
    announcement: "Baru pindah ke sini. Pelanggan lama, kode TANAM10 masih berlaku.",
    featured: "mudah",
    story: { image: "cerita", title: "Kebunnya di belakang rumah", text: "Luasnya cuma 6 × 9 meter, sebagian di rak bertingkat. Tanaman yang baru dipindah pot kami simpan dulu dua minggu, supaya akarnya sudah pegang waktu sampai di rumahmu." },
    menu: { group: "Belanja", landing: "Monstera", guide: "Tanaman Baru Sampai" },
    hue: 140,
    pickup: { ...area(1), addressText: "Jl. Contoh Trembesi No. 17, Bandung Wetan, Bandung 40114" },
    bank: { bankCode: "BRI", accountNumber: "0000600606", holderName: "Galang Mahesa" },
    owner: { email: `owner-kebun@${DEMO_EMAIL_DOMAIN}`, name: "Galang Mahesa" },
    staff: { email: `staff-kebun@${DEMO_EMAIL_DOMAIN}`, name: "Wulan Sari" },
    billing: { termMonths: 1, paidTerms: 0, endsInDays: 2 },
    history: 24,
    costShare: 0.45,
    collections: [
      { key: "tanaman", title: "Tanaman", slug: "tanaman", description: "Semua sudah di dalam pot." },
      { key: "mudah", title: "Susah Mati", slug: "susah-mati", description: "Untuk yang sering lupa menyiram." },
      { key: "alat", title: "Pot & Alat", slug: "pot-alat", description: "Pot, media tanam, dan perkakas kecil." },
    ],
    pages: [
      {
        title: "Tentang Kebun Sudut",
        slug: "tentang-kami",
        body: `Halo, saya Galang. Awalnya koleksi sendiri, lalu istri bilang halamannya sudah tidak bisa dilewati. Jadi mulai dijual.\n\nDua tahun jualan di marketplace, sekarang pindah ke toko sendiri. Wulan yang membalas chat, saya yang mengurus tanamannya.\n\nMau lihat langsung juga boleh, Sabtu pagi, janjian dulu di WhatsApp 0812-0000-0606.`,
      },
      {
        title: "Cara Pesan",
        slug: "cara-belanja",
        body: `1. Pilih tanaman dan ukurannya, checkout seperti biasa.\n2. Sebelum dikirim, kami foto tanaman yang akan kamu terima dan kirim lewat WhatsApp.\n3. Kalau kurang cocok, bilang saja. Kami carikan yang lain.\n4. Tanaman dikirim Senin sampai Rabu. Pot dan alat bisa setiap hari.\n\nKaktus dan pot aman sampai mana saja. Untuk tanaman berdaun lebar, sebaiknya yang perjalanannya paling lama tiga hari.`,
      },
      {
        title: "Kalau Tanamannya Rusak",
        slug: "kebijakan-pengembalian",
        body: `Daun yang layu atau patah satu dua itu biasa setelah di jalan. Tunggu seminggu, biasanya segar lagi.\n\nKami ganti kalau:\n\n- batang utamanya patah\n- daunnya menghitam semua waktu dibuka\n- potnya pecah\n\nFoto di hari paket sampai dan kirim ke 0812-0000-0606. Tanaman pengganti dikirim di jadwal berikutnya, ongkirnya dari kami.`,
      },
      {
        title: "Tanaman Baru Sampai",
        slug: "tanaman-baru-sampai",
        body: `1. Buka kardusnya hari itu juga.\n2. Lepas plastik dan spons di permukaan tanahnya.\n3. Siram sampai air keluar dari lubang pot.\n4. Taruh di tempat teduh yang terang, jangan langsung kena matahari.\n5. Biarkan seminggu. Jangan dipindah pot dulu, jangan dipupuk dulu.\n\n## Setelah itu\n\nColok jari ke tanah sedalam satu ruas. Kalau kering, siram. Kalau masih lembap, tunggu. Lebih banyak tanaman mati karena kebanyakan air daripada kekurangan.`,
      },
    ],
    posts: [
      {
        title: "Daun Kuning Itu Biasanya Kebanyakan Air",
        slug: "daun-kuning",
        category: "Masalah tanaman",
        picture: "monstera-deliciosa",
        alt: "Monstera di pot terakota",
        daysAgo: 2,
        body: `Kalau daun menguning, orang biasanya menyiram lebih banyak. Seringnya justru itu masalahnya.\n\n## Cara membedakannya\n\n- **Kebanyakan air:** daun bawah menguning dan lembek, tanahnya masih basah setelah beberapa hari.\n- **Kurang air:** ujung daun kering dan renyah, potnya terasa ringan.\n- **Daun tua:** cuma satu dua daun paling bawah, yang lain segar. Potong saja.\n\n## Kalau kebanyakan air\n\nBerhenti menyiram dulu dan pindahkan ke tempat yang lebih terang. Kalau seminggu tidak membaik, keluarkan dari potnya. Akar yang cokelat dan lembek dipotong, lalu ganti media tanamnya.`,
      },
      {
        title: "Tanaman untuk Kamar yang Kurang Cahaya",
        slug: "tanaman-kamar-kurang-cahaya",
        category: "Pilih tanaman",
        picture: "zz-plant",
        alt: "ZZ plant di pot",
        daysAgo: 14,
        body: `Tidak ada tanaman yang suka gelap. Yang ada, tanaman yang tahan. Dari yang kami jual, ada tiga.\n\n## Lidah mertua\n\nPaling tahan. Siram dua kali sebulan.\n\n## ZZ plant\n\nMenyimpan air di batangnya. Lupa dua minggu pun masih hidup.\n\n## Sirih gading\n\nTumbuh paling cepat dari ketiganya. Kalau warna hijaunya makin polos, artinya kurang cahaya.\n\nPatokannya mudah: kalau siang hari kamu bisa membaca tanpa lampu di situ, ketiganya bisa hidup. Kalau tidak, gilir seminggu sekali dengan tanaman di teras.`,
      },
    ],
    promo: {
      hubTitle: "Mulai dari yang susah mati",
      hubSubtitle: "Lidah mertua, ZZ, dan sirih gading. Lupa disiram dua minggu juga masih hidup.",
      bannerCtaLabel: "Lihat pilihannya",
      freeShipThresholdIdr: 300_000,
      voucher: { code: "TANAM10", kind: "percent", value: 1000, minPurchaseIdr: 100_000, maxDiscountIdr: 25_000, usageLimit: 60, buyerUsageLimit: 1 },
      flash: {
        title: "Kebanyakan Stok",
        items: [
          { productSlug: "kaktus-mini-campur", variantIndex: 0, salePriceIdr: 45_000, stockCap: 10 },
          { productSlug: "calathea-orbifolia", variantIndex: 0, salePriceIdr: 95_000, stockCap: 5 },
        ],
      },
    },
    landing: {
      title: "Monstera Deliciosa",
      slug: "monstera",
      fontScale: "regular",
      headline: "Monstera yang daunnya sudah sobek",
      subheadline: "Bukan bibit. Minimal tiga daun dewasa, sudah di pot terakota. Mulai Rp 95.000.",
      signsTitle: "Pernah beli yang begini?",
      signs: [
        { title: "Setahun dirawat, daunnya bulat terus", body: "" },
        { title: "Yang datang jauh lebih kecil dari fotonya", body: "" },
        { title: "Akarnya belum tumbuh, seminggu sudah layu", body: "" },
      ],
      benefitsTitle: "Yang kamu terima",
      detailCaption: "Sobekannya muncul sendiri begitu daunnya cukup besar.",
      benefits: [
        { title: "Tanaman yang ada di foto WhatsApp", body: "Kami kirim fotonya dulu, baru dibungkus." },
        { title: "Pot terakota dengan tatakan", body: "Lubang airnya sudah ada." },
        { title: "Akarnya sudah pegang", body: "Dua minggu di pot itu sebelum dijual." },
      ],
      testimonialsTitle: "Pelanggan lama kami",
      testimonials: [
        { quote: "Beli yang kecil tahun lalu, sekarang sudah setinggi meja. Daun barunya sobek semua.", name: "Putri M.", note: "Bandung" },
        { quote: "Sempat layu tiga hari setelah sampai. Saya ikuti petunjuknya, seminggu kemudian tegak lagi.", name: "Eko P.", note: "Jakarta Pusat" },
      ],
      stepsTitle: "Rawatnya",
      steps: [
        { title: "Siram seminggu sekali", body: "Cek dulu tanahnya, kalau masih basah jangan." },
        { title: "Lap daunnya", body: "Sebulan sekali pakai kain basah, supaya tidak berdebu." },
        { title: "Putar potnya", body: "Tanaman condong ke arah cahaya, jadi putar sedikit tiap minggu." },
      ],
      guarantee: [
        { title: "Diganti kalau batangnya patah", body: "Kirim fotonya di hari paket sampai." },
        { title: "Kirim Senin–Rabu", body: "Supaya tidak terjebak akhir pekan." },
        { title: "COD atau transfer", body: "Tergantung kurir di daerahmu." },
      ],
      orderTitle: "Pilih ukuran pot",
      orderNote: "Pot 15 cm tingginya kira-kira 35 cm, pot 20 cm kira-kira 55 cm.",
    },
    digital: {
      title: "Panduan Tanaman Dalam Rumah (PDF)",
      slug: "panduan-tanaman-dalam-rumah",
      description: "Kapan disiram, ditaruh di mana, dan tanda-tanda tanaman minta tolong.\n\n- 18 halaman, satu halaman per tanaman\n- Jadwal siram yang bisa ditempel di kulkas\n- Tautan unduh muncul di halaman pesanan begitu pembayaranmu dikonfirmasi",
      price: 29_000,
      link: { label: "Unduh panduan (PDF, 18 halaman)", url: "https://example.com/demo/panduan-tanaman-dalam-rumah.pdf" },
      note: "Jadwal siramnya ada di halaman terakhir.",
      reviews: [{ rating: 5, body: "Jadwal siramnya sudah ditempel di kulkas. Calathea saya akhirnya tidak kering lagi." }],
    },
    reviews: [
      { product: "monstera-deliciosa", rating: 5, body: "Dikirimi foto dulu sebelum berangkat, dan yang datang memang itu. Bungkusnya rapi.", reply: "Terima kasih! Seminggu pertama jangan dipindah pot dulu ya." },
      { product: "kaktus-mini-campur", rating: 5, body: "Tiga-tiganya beda jenis. Satu copot dari pot, tinggal ditancap lagi." },
      { product: "sirih-gading-gantung", rating: 4, body: "Subur. Dua daun kuning waktu dibuka, sudah saya potong." },
      { product: "monstera-deliciosa", rating: 4, body: "Tanamannya sehat, tanahnya agak tumpah di kardus.", waiting: true },
    ],
    products: [
      { title: "Monstera Deliciosa", slug: "monstera-deliciosa", crop: [130, 60, 740, 900], tags: ["tanaman"], weight: 2_200, description: "Monstera dewasa di pot terakota.\n\n- Pot 15 cm: 3–4 daun, tinggi sekitar 35 cm\n- Pot 20 cm: 5–6 daun, tinggi sekitar 55 cm\n\nTempat terang tanpa matahari langsung. Getahnya bisa bikin gatal, jauhkan dari anak kecil dan kucing.", variants: [{ title: "Pot 15 cm", price: 95_000, stock: 14 }, { title: "Pot 20 cm", price: 165_000, stock: 8, weightGrams: 3_800 }] },
      { title: "Kaktus Mini Campur", slug: "kaktus-mini-campur", crop: [40, 220, 920, 640], tags: ["tanaman", "mudah"], weight: 700, description: "Kaktus dan sukulen kecil di pot terakota 6 cm. Jenisnya kami pilihkan, yang pasti tidak ada yang kembar.\n\nSiram dua minggu sekali.", variants: [{ title: "Isi 3", price: 55_000, stock: 22 }, { title: "Isi 5", price: 85_000, stock: 13, weightGrams: 1_100 }] },
      { title: "Sirih Gading Gantung", slug: "sirih-gading-gantung", crop: [200, 0, 600, 1000], tags: ["tanaman", "mudah"], weight: 900, description: "Sulurnya sudah 30–40 cm. Pot putih dan talinya termasuk. Kalau kepanjangan, potong saja dan tancapkan di air.", variants: [{ title: "Pot 14 cm", price: 65_000, stock: 18 }] },
      { title: "Lidah Mertua", slug: "lidah-mertua", crop: [230, 20, 540, 960], tags: ["tanaman", "mudah"], weight: 1_800, description: "Tinggi sekitar 40 cm, pot semen abu-abu. Tahan di ruangan yang agak gelap. Siram sebulan dua kali.", variants: [{ title: "Pot 15 cm", price: 78_000, stock: 16 }] },
      { title: "Calathea Orbifolia", slug: "calathea-orbifolia", crop: [80, 80, 840, 860], tags: ["tanaman"], weight: 1_300, description: "Daun bulat bergaris perak. Agak rewel: tidak suka matahari langsung dan tidak suka tanah kering. Kalau baru mulai, ambil lidah mertua saja dulu.", variants: [{ title: "Pot 14 cm", price: 115_000, stock: 9 }] },
      { title: "ZZ Plant", slug: "zz-plant", crop: [130, 40, 740, 920], tags: ["tanaman", "mudah"], weight: 1_500, description: "Orang sini menyebutnya pohon dolar. Daunnya tebal dan mengilap, menyimpan air sendiri. Dua minggu tidak disiram pun aman.", variants: [{ title: "Pot 15 cm", price: 88_000, stock: 12 }] },
      { title: "Pot Terakota dan Tatakan", slug: "pot-terakota-tatakan", crop: [30, 250, 940, 560], tags: ["alat"], weight: 900, description: "Tanah liat polos, ada lubang airnya. Setelah lama dipakai muncul bercak putih, itu mineral dari air.", variants: [{ title: "12 cm", price: 22_000, stock: 40, weightGrams: 600, bulkMinQuantity: 6, bulkPrice: 18_000 }, { title: "15 cm", price: 32_000, stock: 35 }, { title: "20 cm", price: 49_000, stock: 20, weightGrams: 1_700 }] },
      { title: "Media Tanam Siap Pakai", slug: "media-tanam-siap-pakai", tags: ["alat"], weight: 2_500, description: "Tanah, sekam bakar, kompos, dan perlit. Sudah diayak. Satu bungkus 5 liter cukup untuk dua pot 15 cm.", variants: [{ title: "5 liter", price: 28_000, stock: 45, bulkMinQuantity: 4, bulkPrice: 24_000 }] },
      { title: "Penyiram Besi 1,5 Liter", slug: "penyiram-tanaman-besi", crop: [20, 180, 960, 680], tags: ["alat"], weight: 700, description: "Leher panjang, airnya keluar kecil dan tidak muncrat ke lantai. Kosongkan setelah dipakai supaya tidak berkarat.", variants: [{ title: "1,5 liter", price: 95_000, stock: 11 }] },
      { title: "Sekop Mini Isi 3", slug: "set-sekop-mini", crop: [40, 160, 920, 700], tags: ["alat"], weight: 350, description: "Sekop, garpu, dan cakar kecil bergagang kayu. Panjang 20 cm, untuk pot, bukan untuk mencangkul halaman.", variants: [{ title: "Isi 3", price: 42_000, stock: 24 }] },
      { title: "Gantungan Pot Makrame", slug: "gantungan-pot-makrame", crop: [240, 0, 520, 1000], tags: ["alat"], weight: 250, description: "Tali katun krem, panjang 90 cm. Untuk pot diameter 12–18 cm. Pot dan tanamannya tidak termasuk.", variants: [{ title: "90 cm", price: 58_000, stock: 19 }] },
      { title: "Botol Semprot Kaca", slug: "botol-semprot-kaca", crop: [220, 40, 560, 920], tags: ["alat"], weight: 420, description: "Kaca cokelat 500 ml. Semprotannya halus, enak untuk calathea.", variants: [{ title: "500 ml", price: 45_000, stock: 21 }] },
      { title: "Philodendron Birkin", slug: "philodendron-birkin", tags: ["tanaman"], draft: true, description: "Baru dipindah pot, belum siap dijual.", variants: [{ title: "Pot 14 cm", price: 98_000, stock: 0 }] },
    ],
  },
];

export type DemoBuyer = { name: string; phone: string; address: string; email?: string; areaIndex: number };
/** Fictional buyers; `areaIndex` points into FAKE_AREAS (4 = Wamena: no COD). */
export const DEMO_BUYERS: DemoBuyer[] = [
  { name: "Budi Santoso", phone: "081200001001", address: "Jl. Contoh Melati No. 12, RT 03/RW 05, Bandung 40111", email: `budi.santoso@${DEMO_EMAIL_DOMAIN}`, areaIndex: 0 },
  { name: "Rina Wulandari", phone: "081200001002", address: "Jl. Contoh Dahlia No. 88, Bandung 40131", areaIndex: 1 },
  { name: "Agus Setiawan", phone: "081200001003", address: "Jl. Contoh Teratai No. 5, Jakarta Pusat 10310", email: `agus.setiawan@${DEMO_EMAIL_DOMAIN}`, areaIndex: 2 },
  { name: "Dewi Anggraini", phone: "081200001004", address: "Jl. Contoh Kamboja No. 27, Gubeng, Surabaya 60271", areaIndex: 3 },
  { name: "Hendra Gunawan", phone: "081200001005", address: "Jl. Contoh Seroja No. 14, Bandung 40115", email: `hendra.gunawan@${DEMO_EMAIL_DOMAIN}`, areaIndex: 0 },
  { name: "Lina Marlina", phone: "081200001006", address: "Jl. Contoh Bougenville No. 70, Jakarta Pusat 10330", areaIndex: 2 },
  { name: "Yusuf Hidayat", phone: "081200001007", address: "Jl. Contoh Asoka No. 9, Surabaya 60286", email: `yusuf.hidayat@${DEMO_EMAIL_DOMAIN}`, areaIndex: 3 },
  { name: "Putri Maharani", phone: "081200001008", address: "Jl. Contoh Tanjung No. 150, Bandung 40135", areaIndex: 0 },
  { name: "Eko Prasetyo", phone: "081200001009", address: "Jl. Contoh Cendana Kav. 25, Jakarta Pusat 10220", email: `eko.prasetyo@${DEMO_EMAIL_DOMAIN}`, areaIndex: 2 },
  { name: "Sari Dewi", phone: "081200001010", address: "Jl. Contoh Akasia No. 33, Surabaya 60234", areaIndex: 3 },
  { name: "Fitri Handayani", phone: "081200001011", address: "Jl. Contoh Kenari No. 60, Bandung 40111", email: `fitri.handayani@${DEMO_EMAIL_DOMAIN}`, areaIndex: 0 },
  { name: "Rizky Ramadhan", phone: "081200001012", address: "Jl. Contoh Sirih No. 18, Jakarta Pusat 10340", areaIndex: 2 },
  { name: "Wahyu Kurniawan", phone: "081200001013", address: "Jl. Contoh Matoa No. 4, Wamena 99511", email: `wahyu.kurniawan@${DEMO_EMAIL_DOMAIN}`, areaIndex: 4 },
  { name: "Nurul Aini", phone: "081200001014", address: "Jl. Contoh Palem No. 201, Bandung 40141", areaIndex: 1 },
  { name: "Dimas Saputra", phone: "081200001015", address: "Jl. Contoh Beringin No. 77, Surabaya 60282", areaIndex: 3 },
  // Deliberately short and without a house number: trips the COD "address incomplete" risk signal.
  { name: "Indah Permata", phone: "081200001016", address: "Jl. Contoh Mawar", areaIndex: 2 },
];
/** Index of the buyer whose address is incomplete (used once per store on a pending COD order). */
export const INCOMPLETE_ADDRESS_BUYER = DEMO_BUYERS.length - 1;
/** FAKE_AREAS index where no courier offers COD; buyers there always pay by transfer. */
export const NO_COD_AREA_INDEX = 4;
