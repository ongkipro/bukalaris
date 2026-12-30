// Demo content (Indonesian, fictional). No real brands, no real people or addresses: names are
// common Indonesian given/family names, streets are `Jl. Contoh …` (area labels are the fake
// shipping provider's fixtures), phones are in the 0812-0000-xxxx test range, e-mails end in
// `@demo.bukalaris.local`, and bank numbers use synthetic 0000xxxxxx patterns. Prices are integer IDR.
import { FAKE_AREAS } from "../payments/providers.ts";
import type { Accent, Template } from "../schema.ts";
import type { Theme } from "../storefront/content.ts";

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
    kind: "percent" | "fixed";
    value: number;
    minPurchaseIdr: number;
    maxDiscountIdr: number | null;
    usageLimit: number;
    buyerUsageLimit: number;
  };
  flash: {
    title: string;
    items: DemoFlashItem[];
  };
};
export type DemoLanding = {
  title: string;
  slug: string;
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
  rating: number;
  body: string;
  /** Shown on the product page unless `waiting` is set (keeps one pending review in Seller Admin). */
  waiting?: boolean;
  /** Optional seller answer written through `answerReview` (at least one per store). */
  reply?: string;
};
export type DemoStore = {
  slug: string;
  name: string;
  description: string;
  whatsapp: string;
  theme: Theme;
  template: Template;
  accent: Accent;
  /** Base hue for fallback placeholder images (`png.ts`). */
  hue: number;
  pickup: { areaId: string; areaLabel: string; addressText: string };
  bank: { bankCode: string; accountNumber: string; holderName: string };
  owner: { email: string; name: string };
  staff: { email: string; name: string };
  products: DemoProduct[];
  collections: DemoCollection[];
  promo: DemoPromo;
  landing: DemoLanding;
  reviews: DemoReview[];
  /** Ad destinations with obviously fake ids; tokens are placeholders, delivery stays simulated. */
  signals?: { meta?: string; tiktok?: string; google?: { tagId: string; label: string } };
};

const area = (i: number) => ({ areaId: FAKE_AREAS[i]!.id, areaLabel: FAKE_AREAS[i]!.label });

export const DEMO_ADMIN = { email: `admin@${DEMO_EMAIL_DOMAIN}`, name: "Operator Demo Bukalaris" };

/** "Big Buck Bunny", the open film of the Blender Foundation: a stand-in until a store has its own product video. */
export const DEMO_VIDEO_ID = "aqz-KE-bpKQ";

export const DEMO_STORES: DemoStore[] = [
  {
    slug: "demo-mode-harian",
    name: "Mode Harian",
    description: "Fashion kasual untuk dipakai setiap hari: kaos oversize, hoodie, dress, denim, sampai sneakers. Stok siap kirim dari Bandung dan bisa bayar di tempat.",
    whatsapp: "0812-0000-0101",
    theme: "responsive",
    template: "etalase",
    accent: "rose",
    hue: 8,
    pickup: { ...area(0), addressText: "Jl. Contoh Kenanga No. 21, Sumur Bandung, Bandung 40111" },
    bank: { bankCode: "BCA", accountNumber: "0000100101", holderName: "Dewi Larasati" },
    owner: { email: `owner-mode@${DEMO_EMAIL_DOMAIN}`, name: "Dewi Larasati" },
    staff: { email: `staff-mode@${DEMO_EMAIL_DOMAIN}`, name: "Rudi Hartono" },
    signals: { meta: "100000000000001", tiktok: "DEMOPIXEL000000001", google: { tagId: "AW-000000001", label: "demo_purchase" } },
    collections: [
      { key: "atasan", title: "Atasan & Outer", slug: "atasan-outer", description: "Kaos, hoodie, kemeja, cardigan, dan jaket untuk gaya santai." },
      { key: "bawahan", title: "Bawahan & Dress", slug: "bawahan-dress", description: "Celana cargo, jeans, dan dress yang gampang dipadukan." },
      { key: "aksesori", title: "Sepatu & Aksesori", slug: "sepatu-aksesori", description: "Sneakers, tas selempang, dan topi pelengkap outfit." },
    ],
    promo: {
      hubTitle: "Promo Mode Harian",
      hubSubtitle: "Flash sale outfit favorit, voucher belanja, dan gratis ongkir otomatis untuk pesanan mulai Rp 250.000.",
      bannerCtaLabel: "Lihat semua outfit",
      freeShipThresholdIdr: 250_000,
      voucher: { code: "HARIAN10", kind: "percent", value: 1000, minPurchaseIdr: 150_000, maxDiscountIdr: 30_000, usageLimit: 100, buyerUsageLimit: 2 },
      flash: {
        title: "Flash Sale Outfit Favorit",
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
      title: "Promo Kaos Oversize",
      slug: "promo-pekan-ini",
      headline: "Kaos Oversize Heavy Cotton",
      subheadline: "Tebal, adem, dan jatuhnya rapi. Satu kaos untuk kuliah, nongkrong, sampai kerja. Bisa bayar di tempat (COD).",
      signsTitle: "Pernah punya kaos seperti ini?",
      signs: [
        { title: "Menerawang saat kena cahaya", body: "" },
        { title: "Kerahnya melar setelah beberapa kali cuci", body: "" },
        { title: "Badannya pas, tapi bahunya sempit", body: "" },
      ],
      benefitsTitle: "Kenapa banyak yang balik lagi",
      detailCaption: "Kerah rib tebal dan jahitan rapi, tidak mudah melar.",
      benefits: [
        { title: "Katun tebal yang tetap adem", body: "100% katun 240 gsm, tidak menerawang dan nyaman dipakai seharian." },
        { title: "Potongan boxy", body: "Bahu jatuh dan badan longgar, enak dipakai sendiri atau jadi lapisan outer." },
        { title: "Kerah rib tebal", body: "Jahitannya rapi dan bentuk leher tidak mudah melar." },
        { title: "Ukuran yang jelas", body: "Lebar dada M 56 cm, L 58 cm, XL 61 cm. Ambil ukuran biasamu." },
      ],
      testimonialsTitle: "Kata pembeli sebelumnya",
      testimonials: [
        { quote: "Bahannya tebal tapi tidak gerah. Potongannya pas, bukan sekadar kebesaran.", name: "Budi S.", note: "Bandung" },
        { quote: "Pesan ukuran L lewat COD, konfirmasinya cepat dan paket datang dalam dua hari.", name: "Hendra G.", note: "Jakarta Pusat" },
      ],
      stepsTitle: "Cara merawatnya",
      steps: [
        { title: "Cuci dengan air dingin", body: "Pisahkan dari pakaian yang mudah luntur." },
        { title: "Balik, lalu jemur", body: "Bagian luar menghadap ke dalam supaya warnanya awet." },
        { title: "Setrika suhu sedang", body: "Cukup sebentar, katunnya mudah rapi." },
      ],
      guarantee: [
        { title: "Bisa COD", body: "Untuk area yang dijangkau kurir." },
        { title: "Tukar ukuran 7 hari", body: "Selama label masih terpasang." },
        { title: "Dikirim dari Bandung", body: "Ongkir dihitung di checkout." },
      ],
      orderTitle: "Pilih ukuran dan pesan",
      orderNote: "Stok dan ongkir dihitung otomatis di checkout.",
    },
    reviews: [
      {
        rating: 5,
        body: "Bahannya tebal, jahitan rapi, dan potongannya enak dilihat. Sudah dicuci beberapa kali kerahnya tetap bagus.",
        reply: "Makasih banyak, Kak! Biar awet, cuci pakai air dingin dan jemur terbalik ya.",
      },
      { rating: 5, body: "Pengiriman cepat dari Bandung, kemasan rapi. Warnanya sama seperti di foto." },
      { rating: 4, body: "Ukuran L pas, bahan nyaman. Konfirmasi COD-nya juga ramah." },
      { rating: 5, body: "Beli kedua kalinya, kualitasnya sama bagusnya. Cocok buat harian.", waiting: true },
    ],
    products: [
      { title: "Kaos Oversize Heavy Cotton", slug: "kaos-oversize-heavy-cotton", tags: ["atasan"], description: "Kaos boxy dengan bahu jatuh dari katun tebal 240 gsm. Tidak menerawang, tetap adem, dan gampang dipadukan.\n\n- Bahan: 100% katun\n- Potongan: oversize unisex\n- Perawatan: cuci air dingin, jemur terbalik", variants: [{ title: "M", price: 89_000, stock: 28, sku: "KOS-HVY-M" }, { title: "L", price: 89_000, stock: 30, sku: "KOS-HVY-L", bulkMinQuantity: 4, bulkPrice: 79_000 }, { title: "XL", price: 95_000, stock: 18, sku: "KOS-HVY-XL", bulkMinQuantity: 4, bulkPrice: 85_000 }] },
      { title: "Hoodie Fleece Basic", slug: "hoodie-fleece-basic", tags: ["atasan"], description: "Hoodie fleece lembut di bagian dalam dengan kantong kanguru dan tali serut. Hangat untuk pagi atau ruangan ber-AC.", variants: [{ title: "M", price: 169_000, stock: 14 }, { title: "L", price: 169_000, stock: 16 }, { title: "XL", price: 179_000, stock: 9 }] },
      { title: "Dress Midi Linen Tali Pinggang", slug: "dress-midi-linen", tags: ["bawahan"], description: "Dress midi tanpa lengan dari campuran linen yang ringan. Tali pinggangnya bisa dilepas untuk tampilan lebih santai.", variants: [{ title: "S", price: 159_000, stock: 10 }, { title: "M", price: 159_000, stock: 16 }, { title: "L", price: 159_000, stock: 12 }] },
      { title: "Celana Cargo Loose", slug: "celana-cargo-loose", tags: ["bawahan"], description: "Celana cargo longgar dari kanvas ringan dengan enam kantong. Pinggang belakang karet, nyaman dipakai bergerak.", variants: [{ title: "Khaki", price: 149_000, stock: 24, sku: "CRG-KHK" }, { title: "Hitam", price: 149_000, stock: 20, sku: "CRG-BLK" }, { title: "Olive", price: 149_000, stock: 12, sku: "CRG-OLV" }] },
      { title: "Sneakers Kasual Putih", slug: "sneakers-kasual-putih", tags: ["aksesori"], description: "Sneakers putih polos dengan sol karet yang ringan dan tidak licin. Pas untuk kuliah, kerja, maupun jalan-jalan.", variants: [{ title: "39", price: 189_000, stock: 18 }, { title: "41", price: 189_000, stock: 20 }, { title: "43", price: 189_000, stock: 10 }] },
      { title: "Jaket Denim Oversize", slug: "jaket-denim-oversize", tags: ["atasan"], description: "Jaket denim biru muda berpotongan longgar dengan dua kantong dada. Tebalnya pas, tidak kaku.", variants: [{ title: "M", price: 219_000, stock: 10 }, { title: "L", price: 219_000, stock: 9 }] },
      { title: "Kemeja Flanel Kotak", slug: "kemeja-flanel-kotak", tags: ["atasan"], description: "Kemeja flanel motif kotak merah dan navy. Lembut di kulit dan enak dipakai terbuka sebagai outer.", variants: [{ title: "M", price: 129_000, stock: 14 }, { title: "L", price: 129_000, stock: 13 }] },
      { title: "Jeans Wide Leg High Waist", slug: "jeans-wide-leg-high-waist", tags: ["bawahan"], description: "Jeans pinggang tinggi dengan potongan lebar yang membuat kaki terlihat jenjang. Bahan denim lembut dan sedikit elastis.", variants: [{ title: "27", price: 179_000, stock: 10 }, { title: "29", price: 179_000, stock: 12 }, { title: "31", price: 179_000, stock: 8 }] },
      { title: "Cardigan Rajut Kancing", slug: "cardigan-rajut", tags: ["atasan"], description: "Cardigan rajut lembut dengan kancing besar. Satu ukuran longgar, nyaman untuk S sampai L.", variants: [{ title: "Krem", price: 119_000, stock: 15 }, { title: "Hitam", price: 119_000, stock: 13 }] },
      { title: "Tas Selempang Mini", slug: "tas-selempang-mini", tags: ["aksesori"], description: "Tas selempang kulit sintetis dengan tali yang bisa diatur. Muat ponsel, dompet, dan kosmetik kecil.", variants: [{ title: "Karamel", price: 99_000, stock: 25 }] },
      { title: "Topi Baseball Polos", slug: "topi-baseball-polos", tags: ["aksesori"], description: "Topi katun polos dengan pengait belakang yang bisa diatur. Ringan dan cepat kering.", variants: [{ title: "Navy", price: 49_000, stock: 30 }] },
      { title: "Sandal Slide Empuk", slug: "sandal-slide-empuk", tags: ["aksesori"], draft: true, description: "Sandal slide bersol tebal yang empuk. Masih menunggu foto produk.", variants: [{ title: "40", price: 79_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-dapur-bunda",
    name: "Dapur Bunda Frozen",
    description: "Makanan beku rumahan tanpa pengawet: dimsum, risol, bakso, pempek, hingga bumbu siap masak. Dibuat segar setiap hari dan dikemas rapi dengan ice gel.",
    whatsapp: "0812-0000-0202",
    theme: "mobile",
    template: "etalase",
    accent: "emerald",
    hue: 8,
    pickup: { ...area(1), addressText: "Jl. Contoh Cempaka No. 8, Bandung Wetan, Bandung 40114" },
    bank: { bankCode: "BRI", accountNumber: "0000200202", holderName: "Siti Rahayu" },
    owner: { email: `owner-dapur@${DEMO_EMAIL_DOMAIN}`, name: "Siti Rahayu" },
    staff: { email: `staff-dapur@${DEMO_EMAIL_DOMAIN}`, name: "Andi Pratama" },
    collections: [
      { key: "frozen", title: "Frozen Favorit", slug: "frozen-favorit", description: "Camilan beku paling laris, praktis tinggal goreng atau kukus." },
      { key: "bumbu", title: "Bumbu & Sambal", slug: "bumbu-sambal", description: "Sambal botol dan bumbu siap masak racikan dapur sendiri." },
      { key: "hemat", title: "Paket Hemat Keluarga", slug: "paket-hemat", description: "Kemasan isi lebih banyak untuk stok lauk dan camilan seminggu." },
    ],
    promo: {
      hubTitle: "Promo Dapur Bunda",
      hubSubtitle: "Stok lauk dan camilan freezer lebih hemat dengan flash sale mingguan, voucher potongan, dan gratis ongkir mulai Rp 120.000.",
      bannerCtaLabel: "Lihat frozen favorit",
      freeShipThresholdIdr: 120_000,
      voucher: { code: "HEMAT10RB", kind: "fixed", value: 10_000, minPurchaseIdr: 75_000, maxDiscountIdr: null, usageLimit: 100, buyerUsageLimit: 2 },
      flash: {
        title: "Flash Sale Stok Freezer Hemat",
        items: [
          { productSlug: "dimsum-ayam-udang", variantIndex: 0, salePriceIdr: 28_000, stockCap: 15 },
          { productSlug: "risol-mayo", variantIndex: 0, salePriceIdr: 24_000, stockCap: 15 },
          { productSlug: "sambal-bawang-botol", variantIndex: 0, salePriceIdr: 22_000, stockCap: 12 },
        ],
      },
    },
    landing: {
      title: "Promo Dimsum Ayam Udang",
      slug: "promo-pekan-ini",
      headline: "Dimsum Ayam Udang Rumahan Tanpa Pengawet",
      subheadline: "Daging ayam dan udang segar terasa penuh di setiap gigitan. Cukup kukus 10 menit dari freezer, cocok untuk sarapan dan bekal keluarga.",
      signsTitle: "Pagi di rumah sering begini?",
      signs: [
        { title: "Belum sempat masak, anak sudah harus berangkat", body: "" },
        { title: "Lauk beku yang dibeli kebanyakan tepung", body: "" },
        { title: "Stok lauk habis di tengah minggu", body: "" },
      ],
      benefitsTitle: "Kenapa keluarga suka Dapur Bunda",
      detailCaption: "Isi ayam dan udang terasa penuh di setiap gigitan.",
      benefits: [
        { title: "Tanpa pengawet & MSG tambahan", body: "Dibuat segar setiap hari dengan bumbu dapur alami." },
        { title: "Isi ayam dan udang terasa", body: "Dagingnya padat, bukan sekadar kulit." },
        { title: "Sudah dengan saus", body: "Setiap kemasan dilengkapi saus sambal cocolan terpisah." },
        { title: "Isi 10 atau isi 20", body: "Pilih yang kecil untuk mencoba, yang besar untuk stok rumah." },
      ],
      testimonialsTitle: "Cerita pelanggan Dapur Bunda",
      testimonials: [
        { quote: "Dimsumnya padat daging, udangnya kerasa, bukan cuma tepung. Anak-anak di rumah selalu minta tambah.", name: "Rina W.", note: "Bandung" },
        { quote: "Dikirim pakai ice gel jadi sampai masih dingin. Risol mayonya juga lumer pas digoreng.", name: "Fitri H.", note: "Bandung" },
      ],
      stepsTitle: "Siap dalam 10 menit",
      steps: [
        { title: "Ambil dari freezer", body: "Tidak perlu dicairkan lebih dulu." },
        { title: "Kukus 10 menit", body: "Masukkan setelah airnya mendidih." },
        { title: "Sajikan dengan saus", body: "Sisanya simpan lagi di freezer, tahan hingga 1 bulan." },
      ],
      guarantee: [
        { title: "Dikirim dengan ice gel", body: "Kemasan vakum, tetap dingin di jalan." },
        { title: "Bisa COD", body: "Atau transfer bank ke rekening toko." },
        { title: "Kirim hari yang sama", body: "Pesanan sebelum 14.00 WIB, Senin–Sabtu." },
      ],
      orderTitle: "Pilih paket dimsum",
      orderNote: "Tersedia kemasan isi 10 dan isi 20 yang lebih hemat untuk stok rumah.",
    },
    reviews: [
      {
        rating: 5,
        body: "Dimsumnya gurih dan daging ayam udangnya terasa banget, kulitnya tipis tidak keras. Dikukus 10 menit langsung empuk.",
        reply: "Terima kasih, Bunda! Senang sekali dimsumnya cocok di lidah keluarga. Jangan lupa simpan sisanya di freezer supaya tetap segar ya.",
      },
      { rating: 5, body: "Risol mayonya penuh isian smoked beef dan telur, mayonesnya pas tidak bikin eneg. Paket datang masih dingin." },
      { rating: 4, body: "Sambal bawangnya harum dan pedasnya mantap. Botol dibungkus bubble wrap tebal jadi aman tanpa bocor." },
      { rating: 5, body: "Pempek campurnya enak, cukonya kental dan pas manis asam pedasnya. Bakal langganan untuk stok rumah.", waiting: true },
    ],
    products: [
      { title: "Dimsum Ayam Udang Frozen", slug: "dimsum-ayam-udang", tags: ["frozen", "hemat"], description: "Dimsum isi daging ayam dan udang segar dengan kulit tipis yang lembut. Cukup kukus 10 menit langsung dari freezer.\n\n- Tanpa pengawet dan tanpa MSG tambahan\n- Dilengkapi saus cocolan terpisah\n- Tahan hingga 1 bulan di freezer", variants: [{ title: "Isi 10", price: 35_000, stock: 40 }, { title: "Isi 20", price: 65_000, stock: 25, bulkMinQuantity: 4, bulkPrice: 60_000 }] },
      { title: "Risol Mayo Frozen", slug: "risol-mayo", tags: ["frozen", "hemat"], description: "Risol isi smoked beef, telur rebus, dan saus mayones creamy yang gurih. Goreng dengan api sedang hingga kuning keemasan.", variants: [{ title: "Isi 10", price: 30_000, stock: 35 }, { title: "Isi 20", price: 55_000, stock: 20 }] },
      { title: "Nugget Ayam Homemade 500 g", slug: "nugget-ayam-homemade", tags: ["frozen"], description: "Nugget dari daging dada ayam pilihan tanpa tepung berlebih, renyah di luar dan lembut di dalam. Praktis untuk bekal sekolah anak.", variants: [{ title: "500 g", price: 42_000, stock: 25 }] },
      { title: "Bakso Sapi Urat 500 g", slug: "bakso-sapi-urat", tags: ["frozen"], description: "Bakso daging sapi dengan potongan urat kenyal, isi sekitar 25 butir per kemasan. Rebus 5 menit dari beku.", variants: [{ title: "500 g", price: 58_000, stock: 20 }] },
      { title: "Siomay Bandung Frozen", slug: "siomay-bandung", tags: ["frozen", "hemat"], description: "Siomay ikan tenggiri asli yang gurih, lengkap dengan bumbu kacang terpisah dalam kemasan vakum.", variants: [{ title: "Isi 10", price: 32_000, stock: 25 }, { title: "Isi 25", price: 75_000, stock: 12 }] },
      { title: "Pempek Palembang Campur", slug: "pempek-palembang-campur", tags: ["frozen", "hemat"], description: "Paket pempek ikan tenggiri berisi lenjer, kapal selam kecil, dan adaan, lengkap dengan cuko kental khas Palembang.", variants: [{ title: "Paket kecil", price: 45_000, stock: 18 }, { title: "Paket keluarga", price: 95_000, stock: 10 }] },
      { title: "Kebab Mini Frozen", slug: "kebab-mini", tags: ["frozen"], description: "Kebab mini berisi daging sapi cincang berbumbu dan sayuran segar dalam kulit tortilla lembut. Panggang 3 menit tiap sisi di teflon.", variants: [{ title: "Isi 10", price: 38_000, stock: 20 }] },
      { title: "Cireng Isi Ayam Suwir", slug: "cireng-isi-ayam-suwir", tags: ["frozen"], description: "Cireng renyah di luar dan kenyal di dalam, berisi ayam suwir bumbu pedas manis.", variants: [{ title: "Isi 15", price: 25_000, stock: 35 }] },
      { title: "Sambal Bawang Botol 200 g", slug: "sambal-bawang-botol", tags: ["bumbu"], description: "Sambal bawang goreng dalam botol kaca yang dimasak dengan minyak kelapa. Tahan hingga 3 bulan di kulkas setelah dibuka.", variants: [{ title: "Level 1 (sedang)", price: 28_000, stock: 28 }, { title: "Level 3 (pedas)", price: 28_000, stock: 22 }] },
      { title: "Bumbu Rendang Siap Masak 250 g", slug: "bumbu-rendang-siap-masak", tags: ["bumbu"], description: "Bumbu rendang halus racikan rempah utuh untuk 1 kg daging sapi. Tinggal tumis sebentar lalu masak bersama santan.", variants: [{ title: "250 g", price: 24_000, stock: 30 }] },
      { title: "Bumbu Soto Ayam 150 g", slug: "bumbu-soto-ayam", tags: ["bumbu"], description: "Bumbu soto kuning harum lengkap dengan serai dan daun jeruk kering. Cukup untuk 1 panci keluarga.", variants: [{ title: "150 g", price: 18_000, stock: 26 }] },
      { title: "Donat Kentang Frozen", slug: "donat-kentang", tags: ["frozen"], draft: true, description: "Adonan donat kentang beku yang empuk, tinggal goreng dan taburi gula halus. Segera hadir.", variants: [{ title: "Isi 12", price: 35_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-glow-skin",
    name: "Glow Skin Lokal",
    description: "Perawatan kulit buatan lokal berformula ringan yang nyaman untuk iklim tropis. Semua produk adalah kosmetik perawatan harian, bukan obat; sesuaikan dengan kebutuhan kulit Anda.",
    whatsapp: "0812-0000-0303",
    theme: "responsive",
    template: "minimalis",
    accent: "rose",
    hue: 325,
    pickup: { ...area(2), addressText: "Jl. Contoh Anggrek No. 45, Menteng, Jakarta Pusat 10330" },
    bank: { bankCode: "MANDIRI", accountNumber: "0000300303", holderName: "Maya Putri" },
    owner: { email: `owner-glow@${DEMO_EMAIL_DOMAIN}`, name: "Maya Putri" },
    staff: { email: `staff-glow@${DEMO_EMAIL_DOMAIN}`, name: "Fajar Nugroho" },
    collections: [
      { key: "wajah", title: "Perawatan Wajah", slug: "perawatan-wajah", description: "Rangkaian pembersih, toner, serum, pelembap, dan tabir surya harian." },
      { key: "tubuh", title: "Perawatan Tubuh", slug: "perawatan-tubuh", description: "Lotion dan lulur badan untuk kulit terasa lembut setiap hari." },
      { key: "paket", title: "Paket Hemat", slug: "paket-hemat", description: "Paket bundling lebih hemat dibanding membeli satuan." },
    ],
    promo: {
      hubTitle: "Promo Glow Skin Lokal",
      hubSubtitle: "Hemat untuk rangkaian perawatan kulit harian, lengkap dengan voucher diskon 15% dan gratis ongkir mulai Rp 200.000.",
      bannerCtaLabel: "Lihat perawatan wajah",
      freeShipThresholdIdr: 200_000,
      voucher: { code: "GLOW15", kind: "percent", value: 1500, minPurchaseIdr: 120_000, maxDiscountIdr: 25_000, usageLimit: 80, buyerUsageLimit: 2 },
      flash: {
        title: "Flash Sale Perawatan Harian",
        items: [
          { productSlug: "facial-wash-gentle-foam", variantIndex: 0, salePriceIdr: 47_000, stockCap: 15 },
          { productSlug: "serum-niacinamide-5", variantIndex: 0, salePriceIdr: 72_000, stockCap: 12 },
          { productSlug: "sunscreen-daily-spf30", variantIndex: 0, salePriceIdr: 69_000, stockCap: 15 },
        ],
      },
    },
    landing: {
      title: "Promo Facial Wash Gentle Foam",
      slug: "promo-pekan-ini",
      headline: "Pembersih Wajah Busa Lembut pH Seimbang",
      subheadline: "Membersihkan minyak dan debu harian tanpa membuat kulit terasa ketarik. Ringan, bebas pewangi menyengat, dan nyaman dipakai pagi maupun malam.",
      signsTitle: "Terasa begini setelah cuci muka?",
      signs: [
        { title: "Kulit ketarik dan kering", body: "" },
        { title: "Wajah masih terasa berminyak", body: "" },
        { title: "Wangi sabunnya terlalu menyengat", body: "" },
      ],
      benefitsTitle: "Dirancang untuk kulit di iklim tropis",
      detailCaption: "Busa lembut, tidak membuat kulit terasa ketarik.",
      benefits: [
        { title: "Busa halus tanpa rasa ketarik", body: "Formula pH seimbang menjaga kulit tetap terasa lembap setelah dibilas." },
        { title: "Tanpa pewangi kuat", body: "Nyaman dipakai pagi maupun malam." },
        { title: "Untuk banyak jenis kulit", body: "Kulit normal, kombinasi, berminyak, sampai yang cenderung kering." },
        { title: "Botol pump 100 ml", body: "Sekali tekan keluar busa siap pakai, hemat hingga 2 bulan pemakaian." },
      ],
      testimonialsTitle: "Pengalaman pengguna Glow Skin Lokal",
      testimonials: [
        { quote: "Setelah cuci muka kulit tidak kering sama sekali. Busanya lembut dan gampang dibilas.", name: "Lina M.", note: "Jakarta Pusat" },
        { quote: "Dipakai bareng toner mawarnya bikin kulit terasa segar sebelum pakai sunscreen.", name: "Sari D.", note: "Surabaya" },
      ],
      stepsTitle: "Cara pakai, pagi dan malam",
      steps: [
        { title: "Basahi wajah", body: "Pakai air biasa, tidak perlu air panas." },
        { title: "Pijat 1–2 pump", body: "Perlahan ke seluruh wajah, hindari area mata." },
        { title: "Bilas sampai bersih", body: "Lanjutkan dengan pelembap, dan sunscreen di pagi hari." },
      ],
      guarantee: [
        { title: "Botol disegel", body: "Dibungkus pelindung sebelum dikirim." },
        { title: "Bisa COD", body: "Atau transfer bank ke rekening toko." },
        { title: "Dikirim dari Jakarta", body: "Setiap hari kerja." },
      ],
      orderTitle: "Pesan Facial Wash Gentle Foam",
      orderNote: "Stok tersedia dan dikirim setiap hari kerja dari Jakarta Pusat.",
    },
    reviews: [
      {
        rating: 5,
        body: "Sabun wajahnya lembut banget, habis dibilas kulit tetap kenyal dan tidak terasa kering. Botol pump-nya juga kokoh tidak bocor.",
        reply: "Terima kasih ulasannya, Kak! Senang formulanya cocok di kulit Kakak. Jangan lupa lanjutkan dengan pelembap dan sunscreen di pagi hari ya.",
      },
      { rating: 5, body: "Toner mawarnya ringan dan cepat meresap, wanginya lembut alami. Pengemasan rapi pakai bubble wrap tebal." },
      { rating: 4, body: "Baru pakai seminggu dan kulit terasa lebih halus. Wanginya tidak menyengat, pengiriman juga cepat." },
      { rating: 5, body: "Sunscreen-nya beneran ringan tanpa white cast, enak dipakai di bawah bedak.", waiting: true },
    ],
    products: [
      { title: "Facial Wash Gentle Foam 100 ml", slug: "facial-wash-gentle-foam", tags: ["wajah"], description: "Sabun wajah berbusa lembut dengan pH seimbang yang membersihkan kotoran tanpa rasa ketarik. Nyaman digunakan setiap hari untuk semua jenis kulit.", variants: [{ title: "100 ml", price: 59_000, stock: 45, bulkMinQuantity: 6, bulkPrice: 53_000 }] },
      { title: "Toner Hydrating Rose", slug: "toner-hydrating-rose", tags: ["wajah"], description: "Toner ringan dengan air mawar dan gliserin agar kulit terasa segar dan lembap setelah mencuci wajah.", variants: [{ title: "100 ml", price: 69_000, stock: 34 }, { title: "250 ml", price: 139_000, stock: 16 }] },
      { title: "Serum Niacinamide 5%", slug: "serum-niacinamide-5", tags: ["wajah"], description: "Serum bertekstur cair ringan dengan niacinamide 5% dan zinc untuk membantu tampilan kulit tampak lebih cerah dan merata. Gunakan pagi dan malam sebelum pelembap.", variants: [{ title: "20 ml", price: 89_000, stock: 30 }, { title: "30 ml", price: 119_000, stock: 18 }] },
      { title: "Moisturizer Gel Aloe 50 g", slug: "moisturizer-gel-aloe", tags: ["wajah"], description: "Pelembap bertekstur gel bening dengan ekstrak lidah buaya, cepat meresap dan tidak meninggalkan rasa lengket.", variants: [{ title: "50 g", price: 79_000, stock: 28 }] },
      { title: "Sunscreen Daily SPF 30 PA++ 40 ml", slug: "sunscreen-daily-spf30", tags: ["wajah"], description: "Tabir surya harian bertekstur ringan tanpa white cast. Oleskan ulang setiap 2–3 jam saat beraktivitas di luar ruangan.", variants: [{ title: "40 ml", price: 85_000, stock: 35 }] },
      { title: "Lip Balm Tinted", slug: "lip-balm-tinted", tags: ["wajah"], description: "Lip balm lembut dengan shea butter dan sentuhan warna tipis yang tampak natural di bibir.", variants: [{ title: "Cherry", price: 35_000, stock: 20 }, { title: "Peach", price: 35_000, stock: 17 }, { title: "Nude", price: 35_000, stock: 22 }] },
      { title: "Sheet Mask Set", slug: "sheet-mask-set", tags: ["wajah", "paket"], description: "Masker lembar dengan esens hyaluronic agar kulit terasa lembap dan segar. Gunakan 15 menit, 2–3 kali seminggu.", variants: [{ title: "Isi 5", price: 55_000, stock: 24 }, { title: "Isi 10", price: 99_000, stock: 11 }] },
      { title: "Body Lotion Vanilla 250 ml", slug: "body-lotion-vanilla", tags: ["tubuh"], description: "Lotion tubuh beraroma vanila lembut yang cepat meresap dan membantu menjaga kelembapan kulit seharian.", variants: [{ title: "250 ml", price: 65_000, stock: 26 }] },
      { title: "Face Mist Green Tea 60 ml", slug: "face-mist-green-tea", tags: ["wajah"], description: "Semprotan penyegar wajah dengan ekstrak teh hijau dan butiran mist halus; nyaman dipakai di atas riasan.", variants: [{ title: "60 ml", price: 49_000, stock: 30 }] },
      { title: "Scrub Kopi Body 200 g", slug: "scrub-kopi-body", tags: ["tubuh"], description: "Lulur kopi dengan minyak kelapa untuk membantu mengangkat sel kulit mati dan menghaluskan kulit tubuh. Gunakan 1–2 kali seminggu.", variants: [{ title: "200 g", price: 52_000, stock: 21 }] },
      { title: "Paket Rangkaian Dasar", slug: "paket-rangkaian-dasar", tags: ["paket", "wajah"], description: "Berisi Facial Wash Gentle Foam, Toner Hydrating Rose 100 ml, dan Moisturizer Gel Aloe. Lebih hemat Rp 18.000 dibanding beli satuan.", variants: [{ title: "3 produk", price: 189_000, stock: 12 }] },
      { title: "Paket Perawatan Tubuh", slug: "paket-perawatan-tubuh", tags: ["paket", "tubuh"], description: "Kombinasi Body Lotion Vanilla 250 ml dan Scrub Kopi Body 200 g. Lebih hemat Rp 12.000.", variants: [{ title: "2 produk", price: 105_000, stock: 10 }] },
      { title: "Hair Oil Kemiri 50 ml", slug: "hair-oil-kemiri", tags: ["tubuh"], draft: true, description: "Minyak rambut kemiri untuk perawatan harian. Masih menunggu label final.", variants: [{ title: "50 ml", price: 45_000, stock: 0 }] },
    ],
  },
  {
    slug: "demo-gadget-hub",
    name: "Gadget Hub Aksesoris",
    description: "Aksesori gawai pilihan untuk harian dan meja kerja: kabel, charger, power bank, audio, hingga dudukan laptop. Garansi tukar 7 hari untuk barang cacat fungsi.",
    whatsapp: "0812-0000-0404",
    theme: "responsive",
    template: "galeri",
    accent: "indigo",
    hue: 215,
    pickup: { ...area(3), addressText: "Jl. Contoh Flamboyan No. 112, Gubeng, Surabaya 60281" },
    bank: { bankCode: "BNI", accountNumber: "0000400404", holderName: "Bayu Saputra" },
    owner: { email: `owner-gadget@${DEMO_EMAIL_DOMAIN}`, name: "Bayu Saputra" },
    staff: { email: `staff-gadget@${DEMO_EMAIL_DOMAIN}`, name: "Nina Kurnia" },
    signals: { meta: "100000000000004" },
    collections: [
      { key: "daya", title: "Pengisian Daya", slug: "pengisian-daya", description: "Kabel data, adaptor cepat, dan power bank ringkas." },
      { key: "audio", title: "Audio", slug: "audio", description: "Earphone dan perangkat suara nirkabel." },
      { key: "meja", title: "Aksesori Meja Kerja", slug: "aksesori-meja-kerja", description: "Perlengkapan kerja dari rumah dan pembuatan konten." },
    ],
    promo: {
      hubTitle: "Promo Gadget Hub",
      hubSubtitle: "Harga khusus kabel USB-C, adaptor 20 W, dan audio nirkabel, plus voucher potongan Rp 15.000 dan gratis ongkir mulai Rp 200.000.",
      bannerCtaLabel: "Lihat pengisian daya",
      freeShipThresholdIdr: 200_000,
      voucher: { code: "GADGET15RB", kind: "fixed", value: 15_000, minPurchaseIdr: 100_000, maxDiscountIdr: null, usageLimit: 100, buyerUsageLimit: 2 },
      flash: {
        title: "Flash Sale Aksesori Harian",
        items: [
          { productSlug: "kabel-usb-c-fast-charging", variantIndex: 0, salePriceIdr: 27_000, stockCap: 20 },
          { productSlug: "charger-adaptor-20w", variantIndex: 0, salePriceIdr: 74_000, stockCap: 12 },
          { productSlug: "earphone-tws-bluetooth-53", variantIndex: 0, salePriceIdr: 169_000, stockCap: 10 },
        ],
      },
    },
    landing: {
      title: "Promo Kabel USB-C 60 W",
      slug: "promo-pekan-ini",
      headline: "Kabel USB-C Anyam Nilon 60 W Tahan Tekuk",
      subheadline: "Pengisian cepat untuk ponsel, tablet, dan laptop ringan. Jaket anyaman nilon tidak mudah kusut, konektor aluminium kokoh, dan bergaransi tukar 7 hari.",
      signsTitle: "Kabel lamamu mulai begini?",
      signs: [
        { title: "Harus digoyang dulu supaya mengisi", body: "" },
        { title: "Terkelupas di dekat konektor", body: "" },
        { title: "Mengisi daya terasa lama", body: "" },
      ],
      benefitsTitle: "Keunggulan Kabel USB-C Gadget Hub",
      detailCaption: "Konektor aluminium dan jaket nilon anyam yang rapat.",
      benefits: [
        { title: "Pengisian cepat hingga 60 W", body: "Untuk ponsel, tablet, dan laptop ringan." },
        { title: "Jaket nilon anyam", body: "Lentur, tidak mudah terbelit di dalam tas, dan tahan tarikan harian." },
        { title: "Pilihan 1 m dan 2 m", body: "Untuk meja kerja ringkas atau stopkontak yang agak jauh." },
        { title: "Bisa untuk transfer data", body: "USB 2.0 hingga 480 Mbps ke laptop." },
      ],
      testimonialsTitle: "Ulasan pembeli Gadget Hub",
      testimonials: [
        { quote: "Kabelnya tebal tapi tetap lentur, fast charging jalan normal di ponsel maupun tablet.", name: "Yusuf H.", note: "Surabaya" },
        { quote: "Sudah dipakai sebulan bolak-balik masuk tas kerja masih rapi, konektornya pas tidak goyang.", name: "Dimas S.", note: "Surabaya" },
      ],
      stepsTitle: "Supaya pengisian cepatnya aktif",
      steps: [
        { title: "Pakai adaptor yang sesuai", body: "Power Delivery 20 W hingga 60 W." },
        { title: "Colok sampai rapat", body: "Di adaptor dan di perangkat." },
        { title: "Gulung longgar saat disimpan", body: "Jangan ditekuk tajam di dekat konektor." },
      ],
      guarantee: [
        { title: "Garansi tukar 7 hari", body: "Kirim video saat paket dibuka lewat WhatsApp toko." },
        { title: "Dicek sebelum dikirim", body: "Setiap unit dicoba dulu." },
        { title: "Bisa COD", body: "Atau transfer bank ke rekening toko." },
      ],
      orderTitle: "Pilih panjang kabel",
      orderNote: "Tersedia ukuran 1 m dan 2 m. Bisa bayar COD atau transfer bank.",
    },
    reviews: [
      {
        rating: 5,
        body: "Kabel nilonnya tebal tapi tidak kaku, ujung konektornya pas saat dicolok dan pengisian cepat langsung aktif.",
        reply: "Terima kasih, Kak! Senang kabelnya bekerja optimal. Kalau ada kendala dalam 7 hari pertama, langsung kabari kami lewat WhatsApp ya.",
      },
      { rating: 5, body: "Adaptor 20 W ringkas dan tidak cepat panas saat dipakai mengisi daya. Pengiriman dari Surabaya cepat." },
      { rating: 4, body: "Power bank tipis dan ringan masuk saku tas, indikator baterainya jelas terlihat." },
      { rating: 5, body: "Stand laptop aluminiumnya kokoh, tidak goyang saat dipakai mengetik. Lipatannya juga rapi.", waiting: true },
    ],
    products: [
      { title: "Kabel Data USB-C Fast Charging", slug: "kabel-usb-c-fast-charging", crop: [60, 140, 880, 740], tags: ["daya"], description: "Kabel USB-C ke USB-C berdaya hingga 60 W dengan balutan nilon anyam yang tidak mudah kusut. Mendukung transfer data hingga 480 Mbps.", variants: [{ title: "1 m", price: 35_000, stock: 65, sku: "CB-C-1M" }, { title: "2 m", price: 49_000, stock: 45, sku: "CB-C-2M", bulkMinQuantity: 5, bulkPrice: 42_000 }] },
      { title: "Charger Adaptor 20 W USB-C", slug: "charger-adaptor-20w", crop: [80, 180, 840, 700], tags: ["daya"], description: "Adaptor dinding 20 W Power Delivery berdimensi ringkas dengan proteksi arus berlebih dan colokan standar Indonesia.", variants: [{ title: "Putih", price: 89_000, stock: 30 }, { title: "Hitam", price: 89_000, stock: 25 }] },
      { title: "Power Bank 10.000 mAh Slim", slug: "power-bank-10000-slim", crop: [40, 220, 920, 613], tags: ["daya"], description: "Power bank tipis berkapasitas 10.000 mAh dengan port USB-C dan USB-A serta lampu indikator LED. Berat hanya 190 g, praktis dibawa bepergian.", variants: [{ title: "Hitam", price: 169_000, stock: 20 }, { title: "Biru", price: 169_000, stock: 12 }, { title: "Putih", price: 169_000, stock: 14 }] },
      { title: "Earphone TWS Bluetooth 5.3", slug: "earphone-tws-bluetooth-53", crop: [120, 60, 760, 920], tags: ["audio"], description: "Earphone nirkabel dengan kotak pengisi daya ringkas, total pemakaian hingga 24 jam, dan kontrol sentuh responsif.", variants: [{ title: "Hitam", price: 199_000, stock: 22 }, { title: "Putih", price: 199_000, stock: 16 }] },
      { title: "Casing Silikon Bening", slug: "casing-silikon-bening", crop: [230, 20, 540, 960], tags: ["meja"], description: "Casing TPU bening dengan bumper pelindung di keempat sudut. Pilih sesuai ukuran layar ponsel Anda.", variants: [{ title: "6,1 inci", price: 29_000, stock: 50 }, { title: "6,7 inci", price: 29_000, stock: 45 }] },
      { title: "Tempered Glass Full Cover", slug: "tempered-glass-full-cover", tags: ["meja"], description: "Pelindung layar kaca 9H bertepi hitam tipis dengan lapisan anti sidik jari. Sudah termasuk kain pembersih.", variants: [{ title: "6,1 inci", price: 25_000, stock: 70 }, { title: "6,7 inci", price: 25_000, stock: 55 }] },
      { title: "Holder HP Mobil Magnetik", slug: "holder-hp-mobil-magnetik", crop: [110, 170, 820, 660], tags: ["meja"], description: "Dudukan ponsel magnet kuat untuk kisi AC mobil dengan sambungan putar 360 derajat agar sudut layar mudah diatur.", variants: [{ title: "Hitam", price: 55_000, stock: 30 }] },
      { title: "Tripod Mini Fleksibel", slug: "tripod-mini-fleksibel", crop: [235, 60, 580, 900], tags: ["meja"], description: "Tripod berkaki lentur yang mudah ditekuk di berbagai permukaan, lengkap dengan penjepit ponsel dan tombol rana Bluetooth.", variants: [{ title: "Hitam", price: 45_000, stock: 24 }] },
      { title: "Mouse Wireless Silent Click", slug: "mouse-wireless-silent-click", crop: [80, 200, 860, 650], tags: ["meja"], description: "Mouse nirkabel 2,4 GHz dengan tombol klik senyap dan pilihan kecepatan kursor DPI 800/1200/1600.", variants: [{ title: "Hitam", price: 79_000, stock: 22 }, { title: "Abu-abu", price: 79_000, stock: 16 }] },
      { title: "Keyboard Bluetooth Mini", slug: "keyboard-bluetooth-mini", crop: [20, 250, 960, 540], tags: ["meja"], description: "Keyboard Bluetooth ringkas ukuran 65% dengan baterai isi ulang yang dapat terhubung bergantian hingga ke 3 perangkat.", variants: [{ title: "Putih", price: 189_000, stock: 12 }] },
      { title: "Stand Laptop Aluminium Lipat", slug: "stand-laptop-aluminium-lipat", crop: [40, 180, 920, 700], tags: ["meja"], description: "Penyangga laptop berbahan aluminium kokoh dengan 6 tingkat kemiringan, pas untuk laptop 11–17 inci.", variants: [{ title: "Silver", price: 149_000, stock: 15 }] },
      { title: "Ring Light 10 Inci", slug: "ring-light-10-inci", crop: [180, 20, 660, 960], tags: ["meja"], description: "Lampu ring LED 10 inci dengan 3 mode warna cahaya, 10 tingkat kecerahan, tripod meja, dan penjepit ponsel.", variants: [{ title: "Hitam", price: 125_000, stock: 12 }] },
      { title: "Strap Smartwatch Silikon 22 mm", slug: "strap-smartwatch-silikon-22", crop: [170, 10, 660, 980], tags: ["meja"], description: "Tali jam pintar silikon lembut lebar 22 mm dengan pin lepas-pasang cepat (quick release).", variants: [{ title: "Hitam", price: 39_000, stock: 30 }, { title: "Navy", price: 39_000, stock: 25 }, { title: "Merah", price: 39_000, stock: 18 }] },
      { title: "Speaker Bluetooth Mini", slug: "speaker-bluetooth-mini", tags: ["audio"], draft: true, description: "Speaker portabel 5 W yang tahan cipratan air. Menunggu stok masuk.", variants: [{ title: "Hitam", price: 149_000, stock: 0 }] },
    ],
  },
];

/** CMS pages every demo store publishes (markdown-lite). The page draws its title and the footer the store's description, so no body repeats them. */
export function demoPages(store: DemoStore): { title: string; slug: string; body: string }[] {
  return [
    {
      title: "Tentang Kami",
      slug: "tentang-kami",
      body: `Kami usaha lokal yang mengurus sendiri seluruh prosesnya: memilih bahan, mengecek kualitas, mengemas pesanan, hingga membalas pertanyaan Anda. Setiap paket dikirim dari ${store.pickup.areaLabel.split(",").slice(-2).join(",").trim()}.\n\n## Hubungi kami\n\n- WhatsApp: ${store.whatsapp} (jam 09.00–20.00 WIB)\n- Email: halo@${store.slug}.demo.bukalaris.local`,
    },
    {
      title: "Cara Belanja",
      slug: "cara-belanja",
      body: `1. Pilih produk dan varian yang diinginkan, lalu klik **Tambah ke keranjang**.\n2. Buka keranjang dan lanjutkan ke **Checkout**.\n3. Isi nama, nomor HP aktif, dan alamat lengkap, lalu pilih kelurahan tujuan.\n4. Pilih kurir dan metode bayar: **COD** (bayar saat barang tiba) atau **transfer bank**.\n5. Untuk pesanan COD, tim kami akan mengonfirmasi lewat telepon atau WhatsApp sebelum paket dikirim.\n6. Nomor resi dikirim ke email (jika diisi) dan selalu dapat dipantau melalui tautan status pesanan.\n\n## Jadwal pengiriman\n\nPesanan yang terkonfirmasi sebelum pukul 14.00 WIB dikirim di hari yang sama (Senin–Sabtu).`,
    },
    {
      title: "Kebijakan Pengembalian",
      slug: "kebijakan-pengembalian",
      body: `Kami menerima pengajuan pengembalian dalam **7 hari** sejak paket diterima untuk kondisi berikut:\n\n- Barang rusak atau cacat produksi saat diterima\n- Barang atau varian yang dikirim tidak sesuai pesanan\n\n## Cara mengajukan\n\n1. Rekam video saat membuka paket (unboxing) tanpa jeda sebagai bukti.\n2. Hubungi kami lewat WhatsApp ${store.whatsapp} dengan menyertakan nomor pesanan Anda.\n3. Kami kirimkan panduan pengembalian; ongkir kirim balik kami tanggung apabila kesalahan berasal dari kami.\n\nBarang yang sudah dipakai atau segelnya dibuka tidak dapat dikembalikan, kecuali terdapat cacat produksi.`,
    },
  ];
}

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
