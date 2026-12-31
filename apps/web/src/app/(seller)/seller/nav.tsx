import type { PaletteAction, PaletteSetting } from "@/components/command-palette";
import type { ConsoleNavGroup } from "@/components/console-nav";
import { MotionIcon } from "@/components/motion-icon";
import { can, gatewayEnabled, type Capability, type SellerScope, type SellerWaiting } from "@bukalaris/db";
import { FilePlusIcon, FolderPlusIcon, MegaphoneIcon, MessageSquarePlusIcon, PanelsTopLeftIcon, PlusIcon, TicketPercentIcon, UserPlusIcon, ZapIcon } from "lucide-react";
import type { ReactNode } from "react";
import { helpTopics } from "./help/topics";

type Row = { href: string; label: string; /** Shown only to a member who may open the page; the page itself refuses too. */ cap?: Capability };
type Section = { label: string; icon: ReactNode; block?: string; foot?: boolean; rows: Row[] };

/**
 * The seller's menu (D-88): sections named after the work a seller comes to do. A first page named like its section is the section link itself.
 * "Toko online" is what the buyer sees; the last part is the settings done once, and help stays at the foot. Every row opens a page that exists.
 */
const SECTIONS: Section[] = [
  { label: "Ringkasan", icon: <MotionIcon name="home" />, rows: [{ href: "/seller", label: "Ringkasan" }] }, // T-41 (exact-match active state)
  { label: "Pesanan", icon: <MotionIcon name="orders" />, rows: [
    { href: "/seller/orders", label: "Pesanan" },
    { href: "/seller/orders/ship", label: "Pengiriman massal", cap: "orders.fulfill" }, // T-169
    { href: "/seller/orders/returns", label: "Pembatalan & retur" },
  ] },
  { label: "Produk", icon: <MotionIcon name="products" />, rows: [
    { href: "/seller/products", label: "Produk" },
    { href: "/seller/inventory", label: "Inventaris" },
    { href: "/seller/collections", label: "Koleksi" },
  ] },
  { label: "Pelanggan", icon: <MotionIcon name="customers" />, rows: [
    { href: "/seller/customers", label: "Pelanggan" }, // T-166
    { href: "/seller/customers/carts", label: "Keranjang tertinggal" }, // T-45 (SC-26)
    { href: "/seller/customers/reviews", label: "Ulasan" }, // T-170
    { href: "/seller/affiliates", label: "Afiliasi" }, // T-110 (SC-30)
  ] },
  { label: "Promosi", icon: <MotionIcon name="promo" />, rows: [
    { href: "/seller/promotions", label: "Voucher" }, // T-46 (SC-27)
    { href: "/seller/promotions/flash-sales", label: "Flash sale" },
    { href: "/seller/promotions/hub", label: "Halaman promo" },
    { href: "/seller/landing-pages", label: "Landing page" }, // T-42
  ] },
  { label: "Keuangan", icon: <MotionIcon name="finance" />, rows: [
    { href: "/seller/finance", label: "Keuangan", cap: "finance.read" }, // T-37 (SC-25); owner only
    { href: "/seller/finance/income", label: "Penghasilan", cap: "finance.read" }, // T-168
    { href: "/seller/finance/cod", label: "COD di kurir", cap: "finance.read" }, // T-204
  ] },
  { label: "Analitik", icon: <MotionIcon name="analytics" />, rows: [{ href: "/seller/analytics", label: "Analitik" }] }, // T-167
  { label: "Pemasaran", icon: <MotionIcon name="marketing" />, rows: [
    { href: "/seller/marketing", label: "Pemasaran", cap: "marketing.manage" },
    { href: "/seller/channels", label: "Channel", cap: "integrations.manage" },
  ] },
  { label: "Tema", icon: <MotionIcon name="theme" />, block: "Toko online", rows: [
    { href: "/seller/theme", label: "Pilih tema" },
    { href: "/seller/theme/atur", label: "Atur tema" }, // T-218 (SC-53)
  ] },
  { label: "Halaman & blog", icon: <MotionIcon name="pages" />, block: "Toko online", rows: [
    { href: "/seller/pages", label: "Halaman" },
    { href: "/seller/blog", label: "Blog" }, // T-228 (SC-54)
  ] },
  { label: "Gambar", icon: <MotionIcon name="images" />, block: "Toko online", rows: [{ href: "/seller/media", label: "Gambar" }] }, // T-182
  { label: "Navigasi", icon: <MotionIcon name="navigation" />, block: "Toko online", rows: [{ href: "/seller/navigation", label: "Navigasi" }] }, // T-170
  { label: "Plugin", icon: <MotionIcon name="plugin" />, block: "Toko online", rows: [{ href: "/seller/plugins", label: "Plugin" }] }, // SC-47
  { label: "Pengaturan", icon: <MotionIcon name="settings" />, block: "", rows: [
    { href: "/seller/settings", label: "Pengaturan" },
    { href: "/seller/shipping", label: "Pengiriman" },
    { href: "/seller/payments", label: "Akun & rekening", cap: "integrations.manage" }, // T-104 (SC-32); owner only
    { href: "/seller/settings/domains", label: "Domain", cap: "domains.manage" }, // T-15 (SC-18); owner only
    { href: "/seller/members", label: "Anggota" },
    { href: "/seller/billing", label: "Langganan" }, // T-50 (UX-18)
    { href: "/seller/privacy", label: "Data pembeli", cap: "privacy.manage" }, // T-43; owner only
  ] },
  { label: "Bantuan", icon: <MotionIcon name="help" />, foot: true, rows: [{ href: "/seller/help", label: "Bantuan" }] },
];

/** The work waiting behind a row, by its address: rendered with the menu, then asked again by an open console (`GET /seller/waiting`). */
export const waitingRows = ({ orders, affiliates }: SellerWaiting): Record<string, number> => ({ ...(orders !== undefined && { "/seller/orders": orders }), ...(affiliates !== undefined && { "/seller/affiliates": affiliates }) });
const WAITS: Record<string, string> = { "/seller/orders": "pesanan perlu tindakan", "/seller/affiliates": "pendaftaran afiliasi menunggu" };

/** The menu one member sees, with the work waiting behind each row. A section without an allowed page disappears. */
export function sellerNav(scope: SellerScope, waiting: SellerWaiting): ConsoleNavGroup[] {
  const counts = waitingRows(waiting);
  return SECTIONS.map(({ rows, ...section }) => ({ ...section, items: rows.filter((r) => !r.cap || can(scope, r.cap)).map(({ href, label }) => ({ href, label, badge: counts[href] === undefined ? undefined : { count: counts[href], what: WAITS[href]! } })) })).filter((g) => g.items.length > 0);
}

/** What a seller starts most often: the "Buat" menu, and first in the search. Nothing while the subscription has lapsed: each would open a page that refuses to save. */
export const sellerActions = (scope: SellerScope): PaletteAction[] => {
  if (!scope.billing.writable) return [];
  const catalog = can(scope, "catalog.write");
  const promotions = can(scope, "promotions.manage");
  return [
    ...(catalog ? [{ href: "/seller/products/new", label: "Tambah produk", create: "Produk", icon: <PlusIcon /> }] : []),
    ...(can(scope, "orders.fulfill") ? [{ href: "/seller/orders/new", label: "Buat pesanan chat", create: "Pesanan chat", icon: <MessageSquarePlusIcon /> }] : []),
    ...(promotions ? [
      { href: "/seller/promotions?panel=baru", label: "Buat voucher", create: "Voucher", icon: <TicketPercentIcon /> },
      { href: "/seller/promotions/flash-sales?panel=baru", label: "Buat flash sale", create: "Flash sale", icon: <ZapIcon /> },
      { href: "/seller/promotions/hub", label: "Atur halaman promo", create: "Halaman promo", icon: <MegaphoneIcon /> },
    ] : []),
    ...(catalog ? [
      { href: "/seller/landing-pages/new", label: "Buat landing page", create: "Landing page", icon: <PanelsTopLeftIcon /> },
      { href: "/seller/collections/new", label: "Buat koleksi", create: "Koleksi", icon: <FolderPlusIcon /> },
      { href: "/seller/pages/new", label: "Buat halaman", create: "Halaman", icon: <FilePlusIcon /> },
    ] : []),
    ...(can(scope, "members.manage") ? [{ href: "/seller/members?panel=undang", label: "Undang anggota", create: "Anggota", icon: <UserPlusIcon /> }] : []),
  ];
};

/** Single settings by name, found by Ctrl/⌘ K; each opens at its own part of the page. `cap` as in the menu; `gateway`: only while it is on. */
const SETTINGS: (PaletteSetting & { cap?: Capability; gateway?: true })[] = [
  { href: "/seller/settings#profile", label: "Nama dan WhatsApp toko", note: "Pengaturan", words: "profil alamat deskripsi" },
  { href: "/seller/settings#contact", label: "Kontak publik", note: "Pengaturan", words: "email alamat instagram tiktok" },
  { href: "/seller/settings#tutup", label: "Tutup sementara", note: "Pengaturan", words: "libur buka toko" },
  { href: "/seller/settings#terms", label: "Syarat penjual", note: "Pengaturan" },
  { href: "/seller/settings/domains?panel=baru", label: "Pakai domain sendiri", note: "Domain", words: "alamat toko www dns cname utama", cap: "domains.manage" },
  { href: "/seller/members", label: "Anggota dan perannya", note: "Anggota", words: "staf karyawan pemilik undang" },
  { href: "/seller/privacy", label: "Unduh atau hapus data pembeli", note: "Data pembeli", words: "privasi", cap: "privacy.manage" },
  { href: "/seller/theme/atur#beranda", label: "Susunan beranda", note: "Atur tema", words: "banner voucher flash sale urutan tampilan" },
  { href: "/seller/theme/atur#gaya", label: "Huruf, sudut, dan warna latar", note: "Atur tema", words: "font gaya" },
  { href: "/seller/theme/atur#kartu", label: "Kartu produk", note: "Atur tema", words: "foto kolom rating" },
  { href: "/seller/theme/atur#accent", label: "Warna aksen", note: "Atur tema" },
  { href: "/seller/theme/atur#logo", label: "Logo toko", note: "Atur tema", words: "gambar" },
  { href: "/seller/theme/atur#layout", label: "Tata letak", note: "Atur tema", words: "responsif mobile" },
  { href: "/seller/theme/atur#isi", label: "Pengumuman dan cerita toko", note: "Atur tema", words: "koleksi pilihan" },
  { href: "/seller/shipping#account", label: "Akun Mengantar", note: "Pengiriman", words: "kurir ekspedisi" },
  { href: "/seller/shipping#pickup", label: "Alamat jemput", note: "Pengiriman", words: "penjemputan gudang asal" },
  { href: "/seller/shipping#couriers", label: "Kurir yang dipakai", note: "Pengiriman", words: "jne jnt ekspedisi" },
  { href: "/seller/shipping#cod", label: "Bayar di tempat (COD)", note: "Pengiriman", words: "biaya provinsi batas" },
  { href: "/seller/promotions/hub#ongkir", label: "Gratis ongkir otomatis", note: "Halaman promo", words: "minimum belanja", cap: "promotions.manage" },
  { href: "/seller/shipping/account", label: "Webhook dan cek akun Mengantar", note: "Pengiriman", words: "kurir secret", cap: "shipping.manage" },
  { href: "/seller/payments#rekening", label: "Rekening transfer bank", note: "Akun & rekening", words: "bca mandiri pembayaran kode unik batas waktu bayar", cap: "integrations.manage" },
  { href: "/seller/payments#mengantar", label: "Kunci Mengantar", note: "Akun & rekening", words: "api key kurir", cap: "integrations.manage" },
  { href: "/seller/payments#autolaris", label: "Kunci AutoLaris", note: "Akun & rekening", words: "qris virtual account pembayaran", cap: "integrations.manage", gateway: true },
  { href: "/seller/payments/transactions", label: "Transaksi pembayaran", note: "Akun & rekening", words: "konfirmasi manual", cap: "integrations.manage", gateway: true },
  { href: "/seller/marketing?panel=meta", label: "Meta Pixel", note: "Pemasaran", words: "facebook instagram conversions api", cap: "marketing.manage" },
  { href: "/seller/marketing?panel=tiktok", label: "TikTok Pixel", note: "Pemasaran", words: "events api", cap: "marketing.manage" },
  { href: "/seller/marketing?panel=google", label: "Google Ads", note: "Pemasaran", words: "tag konversi", cap: "marketing.manage" },
  { href: "/seller/marketing#feed", label: "Feed katalog", note: "Pemasaran", words: "merchant center commerce manager", cap: "marketing.manage" },
  { href: "/account/security", label: "Kata sandi dan verifikasi dua langkah", note: "Keamanan akun", words: "2fa totp password" },
];
/** The settings and the questions of Bantuan. */
export const sellerSettings = (scope: SellerScope): PaletteSetting[] => [
  ...SETTINGS.filter((s) => (!s.cap || can(scope, s.cap)) && (!s.gateway || gatewayEnabled())).map(({ href, label, note, words }) => ({ href, label, note, words })),
  ...helpTopics(scope).flatMap((t) => t.answers.map((a) => ({ href: `/seller/help#${a.id}`, label: a.q, note: "Bantuan", words: t.title }))),
];
