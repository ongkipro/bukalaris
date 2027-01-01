import sellerHome from "@/components/landing/seller.webp";
import storeHome from "@/components/landing/store.webp";
import castPackOrder from "@/components/site/cast-pack-order.webp";
import {
  AffiliateUsersIcon,
  AnalyticsIcon,
  ArrowRightIcon,
  BankTransferIcon,
  CodCheckIcon,
  CodTruckIcon,
  DigitalProductIcon,
  PromoTagIcon,
  StoreIcon,
} from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import { SITE, siteMetadata } from "@/components/site/site-config";
import { FiturEcosystemVisual } from "@/components/site/site-diagrams";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { Metadata } from "next";
import Link from "next/link";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/fitur",
    title: "Fitur — Bukalaris",
    description:
      "Fitur toko online Bukalaris: etalase, produk fisik dan digital, checkout tanpa daftar, transfer bank, pengiriman dan COD Mengantar, promosi, afiliasi, serta analitik.",
  });
}

const JUMP_LINKS = [
  { href: "#toko-dan-pembayaran", label: "Toko & Transfer" },
  { href: "#sorotan-cod", label: "Pengiriman & COD" },
  { href: "#promosi-dan-analitik", label: "Promosi & Afiliasi" },
  { href: "#tampilan-asli", label: "Tampilan Asli" },
] as const;

const SHOP_GROUPS = [
  {
    icon: StoreIcon,
    title: "Toko online & tema",
    points: [
      `Alamat toko siap pakai di ${SITE.storeDomainPattern}.`,
      "Tiga tema bawaan (Etalase, Minimalis, dan Galeri) yang responsif untuk desktop dan HP.",
      "Pratinjau tema dan halaman informasi sebelum terbit, serta menu navigasi yang bisa kamu atur.",
    ],
  },
  {
    icon: DigitalProductIcon,
    title: "Produk fisik & digital",
    points: [
      "Kelola produk, varian, foto, stok, koleksi, dan nomor katalog yang tetap stabil.",
      "Pasang harga grosir per varian: makin banyak yang dibeli, makin murah harga satuannya.",
      "Produk digital prabayar dikirim lewat tautan akses atau catatan akses setelah bayar, tanpa simpan file di Bukalaris.",
      "Pesanan campuran otomatis menghitung ongkir hanya untuk barang fisik.",
    ],
  },
  {
    icon: BankTransferIcon,
    title: "Checkout & transfer bank",
    points: [
      "Pembeli memesan dari satu toko tanpa harus mendaftar akun terlebih dahulu.",
      "Transfer bank masuk langsung ke rekeningmu; pembeli mengunggah bukti transfer di tautan status pesanan untuk kamu cek.",
      "Tautan status pesanan khusus pembeli memuat rincian belanja, bukti transfer, resi, atau akses produk digital.",
    ],
  },
] as const;

const GROWTH_GROUPS = [
  {
    icon: PromoTagIcon,
    title: "Promosi & landing page",
    points: [
      "Atur voucher, diskon, flash sale, syarat gratis ongkir, dan halaman promo toko.",
      "Buat landing page khusus iklan yang tampil mandiri dari tema toko dan terhubung ke checkout, lengkap dengan video YouTube dan harga flash sale.",
      "Pengingat keranjang tertinggal yang kamu kirim sendiri via WhatsApp, piksel iklan (Meta, TikTok, Google), dan feed katalog.",
    ],
  },
  {
    icon: AffiliateUsersIcon,
    title: "Program afiliasi toko",
    points: [
      "Buka program afiliasi untuk tokomu sendiri dengan aturan komisi yang kamu tentukan.",
      "Afiliator punya portal sendiri untuk mengambil tautan dan melihat komisi tanpa data pribadi pembeli.",
      "Komisi kamu catat dan bayarkan langsung ke afiliator tanpa potongan platform.",
    ],
  },
  {
    icon: AnalyticsIcon,
    title: "Analitik, keuangan & staf",
    points: [
      "Pantau nilai barang, pesanan, kunjungan toko, dan produk yang sering dilihat.",
      "Pisahkan catatan uang masuk, COD belum masuk, dan harga modal untuk membaca margin.",
      "Undang anggota staf dengan peran terpisah dan unduh laporan CSV saat dibutuhkan.",
    ],
  },
] as const;

export default function FiturPage() {
  return (
    <div className="flex flex-col gap-10 pt-8 sm:gap-14 sm:pt-12">
      {/* Split hero with purposeful ecosystem visual and quick jump links */}
      <section className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-10">
        <div className="grid gap-4">
          <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            Semua yang kamu butuhkan untuk menjalankan toko online
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            Setiap fitur di halaman ini sudah tersedia dalam satu paket langganan, tanpa tambahan biaya per fitur atau
            potongan penjualan.
          </p>
          <nav aria-label="Lompat ke bagian fitur" className="flex flex-wrap gap-2 pt-1">
            {JUMP_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-3.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-(--accent) hover:text-primary"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>

        <FiturEcosystemVisual />
      </section>

      <section aria-labelledby="toko-dan-pembayaran" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
        <h2 id="toko-dan-pembayaran" className="text-xl font-bold tracking-tight sm:text-2xl">
          Toko, katalog, dan pembayaran langsung
        </h2>
        <div className="grid divide-y divide-border rounded-2xl bg-white shadow-xs lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {SHOP_GROUPS.map((group) => {
            const Icon = group.icon;
            return (
              <article key={group.title} className="site-icon-host grid content-start gap-3.5 p-5 sm:p-7">
                <div className="inline-flex size-10 items-center justify-center rounded-lg bg-(--accent) text-primary">
                  <Icon className="size-5" />
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{group.title}</h3>
                <ul className="grid gap-2 text-sm leading-relaxed text-muted-foreground">
                  {group.points.map((point) => (
                    <li key={point} className="flex items-start gap-2.5">
                      <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="sorotan-cod" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid items-center gap-6 overflow-hidden rounded-2xl bg-white p-5 shadow-xs sm:p-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-8">
          <div className="grid gap-3.5">
            <div className="site-icon-host flex items-center gap-2 text-primary">
              <CodTruckIcon className="size-5" />
              <CodCheckIcon className="size-5" />
              <span className="text-sm font-semibold">Pengiriman &amp; COD</span>
            </div>
            <h2 id="sorotan-cod" className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">
              Kirim barang dan atur COD lewat akun Mengantar milikmu sendiri
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Cek ongkir otomatis di checkout, saring pesanan COD sebelum booking agar paket kembali lebih terkendali,
              cetak label pengiriman, dan pantau status paket dari Seller Admin. Uang COD mengalir langsung ke akun
              pengirimanmu.
            </p>
            <div className="pt-1">
              <Link
                href="/fitur/pengiriman-cod"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "site-icon-host min-h-11 px-5 text-center text-sm font-semibold whitespace-normal",
                )}
              >
                Alur pengiriman &amp; COD
                <ArrowRightIcon className="size-4" />
              </Link>
            </div>
          </div>
          <div className="overflow-hidden rounded-xl bg-canvas/60">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
            <img
              src={castPackOrder.src}
              width={castPackOrder.width}
              height={castPackOrder.height}
              alt="Rani, pemilik toko, mengemas pesanan kardigan ke dalam kardus pengiriman polos"
              loading="lazy"
              className="aspect-4/3 h-auto w-full object-cover"
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="promosi-dan-analitik" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
        <h2 id="promosi-dan-analitik" className="text-xl font-bold tracking-tight sm:text-2xl">
          Promosi, afiliasi, dan pengelolaan harian
        </h2>
        <div className="grid divide-y divide-border rounded-2xl bg-white shadow-xs lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {GROWTH_GROUPS.map((group) => {
            const Icon = group.icon;
            return (
              <article key={group.title} className="site-icon-host grid content-start gap-3.5 p-5 sm:p-7">
                <div className="inline-flex size-10 items-center justify-center rounded-lg bg-(--accent) text-primary">
                  <Icon className="size-5" />
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{group.title}</h3>
                <ul className="grid gap-2 text-sm leading-relaxed text-muted-foreground">
                  {group.points.map((point) => (
                    <li key={point} className="flex items-start gap-2.5">
                      <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="tampilan-asli" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1">
            <h2 id="tampilan-asli" className="text-xl font-bold tracking-tight sm:text-2xl">
              Tampilan Seller Admin dan toko contoh
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              Tangkapan layar dari toko contoh Mode Harian: ringkasan pesanan di Seller Admin dan etalase toko di layar
              ponsel pembeli.
            </p>
          </div>
          <Link
            href="/harga"
            className="site-icon-host inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:text-(--primary-hover)"
          >
            Lihat harga &amp; PPN
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>

        <div className="grid items-start gap-5 rounded-2xl bg-white p-5 shadow-xs sm:p-8 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
          <figure className="grid content-start gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
            <img
              src={sellerHome.src}
              width={sellerHome.width}
              height={sellerHome.height}
              alt="Tangkapan layar ringkasan Seller Admin Bukalaris untuk toko contoh Mode Harian"
              loading="lazy"
              className="h-auto w-full rounded-lg border border-border"
            />
            <figcaption className="text-sm leading-relaxed text-muted-foreground">
              Ringkasan Seller Admin: alur pesanan dari konfirmasi sampai selesai, dan pesanan yang perlu ditangani lebih dulu.
            </figcaption>
          </figure>

          <figure className="grid content-start gap-2.5 border-t border-border pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <div className="mx-auto w-full max-w-48">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
              <img
                src={storeHome.src}
                width={storeHome.width}
                height={storeHome.height}
                alt="Tangkapan layar etalase ponsel toko contoh Mode Harian"
                loading="lazy"
                className="h-auto w-full rounded-lg border border-border"
              />
            </div>
            <figcaption className="text-sm leading-relaxed text-muted-foreground">
              Etalase toko di layar ponsel dengan halaman promo, voucher, dan flash sale.
            </figcaption>
          </figure>
        </div>
      </section>

      <InviteCta showHowLink />
    </div>
  );
}
