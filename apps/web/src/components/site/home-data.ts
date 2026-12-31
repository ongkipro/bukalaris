import pFashion1 from "./home-p-fashion-1.webp";
import pFashion2 from "./home-p-fashion-2.webp";
import pFashion3 from "./home-p-fashion-3.webp";
import pFood1 from "./home-p-food-1.webp";
import pFood2 from "./home-p-food-2.webp";
import pFood3 from "./home-p-food-3.webp";
import pSkincare1 from "./home-p-skincare-1.webp";
import pSkincare2 from "./home-p-skincare-2.webp";
import pSkincare3 from "./home-p-skincare-3.webp";
import { SITE } from "./site-config";

export type HomeCategoryId = "fashion" | "makanan" | "skincare";
export type HomeThemeId = "etalase" | "minimalis" | "galeri";

export type HomeImage = { src: string; width: number; height: number };

export type HomeProduct = {
  title: string;
  variant: string;
  priceIdr: number;
  image: HomeImage;
  alt: string;
};

export type HomeCategory = {
  id: HomeCategoryId;
  label: string;
  defaultShop: string;
  promoLabel: string;
  promoSub: string;
  products: readonly [HomeProduct, HomeProduct, HomeProduct];
  shippingExampleIdr: number;
  codFeeExampleIdr: number;
  filterChips: readonly [string, string, string];
};

export const HOME_CATEGORIES: readonly HomeCategory[] = [
  {
    id: "fashion",
    label: "Fashion",
    defaultShop: "Mode Harian",
    promoLabel: "Diskon 10% beli 2 item",
    promoSub: "Berlaku untuk koleksi rajut & linen harian.",
    products: [
      {
        title: "Kardigan Rajut Krem",
        variant: "All Size",
        priceIdr: 145_000,
        image: pFashion1,
        alt: "Kardigan rajut krem lipat rapi",
      },
      {
        title: "Tote Bag Kanvas",
        variant: "Biru Batu",
        priceIdr: 89_000,
        image: pFashion2,
        alt: "Tote bag kanvas tebal warna biru batu",
      },
      {
        title: "Kemeja Linen Putih",
        variant: "Ukuran L",
        priceIdr: 129_000,
        image: pFashion3,
        alt: "Kemeja linen putih polos lipat rapi",
      },
    ],
    shippingExampleIdr: 14_000,
    codFeeExampleIdr: 4_500,
    filterChips: ["Atasan", "Tas", "Linen"],
  },
  {
    id: "makanan",
    label: "Makanan",
    defaultShop: "Dapur Rapi",
    promoLabel: "Hemat Rp10.000 beli 3 toples",
    promoSub: "Camilan panggang harian siap kirim.",
    products: [
      {
        title: "Cookies Cokelat Toples",
        variant: "Toples 300 g",
        priceIdr: 65_000,
        image: pFood1,
        alt: "Toples kaca berisi cookies cokelat tutup kayu",
      },
      {
        title: "Brownies Panggang Kotak",
        variant: "Isi 6 Potong",
        priceIdr: 52_000,
        image: pFood2,
        alt: "Kotak kraft berisi enam potong brownies cokelat",
      },
      {
        title: "Kacang Panggang Toples",
        variant: "Toples 250 g",
        priceIdr: 38_000,
        image: pFood3,
        alt: "Toples kaca berisi kacang mede panggang tutup kayu",
      },
    ],
    shippingExampleIdr: 12_000,
    codFeeExampleIdr: 3_500,
    filterChips: ["Kue Kering", "Brownies", "Kacang"],
  },
  {
    id: "skincare",
    label: "Skincare",
    defaultShop: "Glow Lokal",
    promoLabel: "Diskon 10% paket harian",
    promoSub: "Rangkaian pagi dan malam tanpa ribet.",
    products: [
      {
        title: "Serum Amber 20 ml",
        variant: "Botol Pipet",
        priceIdr: 118_000,
        image: pSkincare1,
        alt: "Botol pipet serum kaca amber polos",
      },
      {
        title: "Krim Pelembap Jar",
        variant: "Jar 30 g",
        priceIdr: 95_000,
        image: pSkincare2,
        alt: "Jar kaca buram krim pelembap tutup putih",
      },
      {
        title: "Sabun Wajah Pump",
        variant: "100 ml",
        priceIdr: 54_000,
        image: pSkincare3,
        alt: "Botol pump sabun wajah buram putih polos",
      },
    ],
    shippingExampleIdr: 12_000,
    codFeeExampleIdr: 3_800,
    filterChips: ["Serum", "Pelembap", "Pembersih"],
  },
] as const;

export const COD_STEPS = [
  {
    id: 0,
    short: "Pesan",
    moveLabel: "Pesanan #104 masuk",
    moveDir: "right" as const,
    caption: "Pembeli melihat ongkir, biaya COD, dan total sebelum memesan.",
  },
  {
    id: 1,
    short: "Konfirmasi",
    moveLabel: "Status diperbarui",
    moveDir: "left" as const,
    caption: "Penjual memastikan pesanannya benar, supaya paket tidak kembali sia-sia.",
  },
  {
    id: 2,
    short: "Cetak label",
    moveLabel: "Resi muncul di HP pembeli",
    moveDir: "left" as const,
    caption: "Label dicetak, nomor resi langsung muncul di HP pembeli.",
  },
  {
    id: 3,
    short: "Kurir antar",
    moveLabel: "Paket menuju Sinta",
    moveDir: "left" as const,
    caption: "Kurir menyerahkan paket dan pembeli membayar tunai pas.",
  },
  {
    id: 4,
    short: "Uang tercatat",
    moveLabel: "Uang COD dicatat",
    moveDir: "right" as const,
    caption: "Ongkir dan biaya COD ikut kurir. Bukalaris tidak memotong apa pun.",
  },
] as const;

export const HOME_THEMES = [
  {
    id: "etalase" as const,
    name: "Etalase",
    desc: "Untuk banyak produk, dengan promo di depan.",
  },
  {
    id: "minimalis" as const,
    name: "Minimalis",
    desc: "Untuk sedikit produk pilihan, dengan satu gambar besar.",
  },
  {
    id: "galeri" as const,
    name: "Galeri",
    desc: "Untuk produk yang dipilih dari fotonya.",
  },
] as const;

export function sanitizeShopName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 30);
}

export function toShopSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  return cleaned || "tokokamu";
}

export function buildInviteWhatsappHref(rawName: string): string {
  const name = sanitizeShopName(rawName);
  if (!name) return SITE.contact.whatsappHref;
  const digits = `62${SITE.contact.whatsappDisplay.replace(/\D/g, "").replace(/^0/, "")}`;
  const text = `Halo tim Bukalaris, saya ingin meminta undangan buka toko untuk "${name}".`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
