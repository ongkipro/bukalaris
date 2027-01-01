import castPackOrder from "@/components/site/cast-pack-order.webp";
import { FiturScreensShowcase } from "@/components/site/fitur-showcase";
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
import { SitePageHeader } from "@/components/site/site-page-header";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { Metadata } from "next";
import Link from "next/link";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/fitur",
    title: "Fitur Toko Online Bukalaris - Etalase, Transfer dan COD",
    description:
      "Semua fitur toko online dalam satu paket: tiga tema responsif, produk fisik dan digital, checkout cepat, transfer bank, COD Mengantar, promo, dan afiliasi.",
  });
}

const JUMP_LINKS = [
  { href: "#tampilan-asli", label: "Tampilan Asli" },
  { href: "#toko-dan-pembayaran", label: "Toko & Transfer" },
  { href: "#sorotan-cod", label: "Pengiriman & COD" },
  { href: "#promosi-dan-analitik", label: "Promosi & Afiliasi" },
] as const;

const SHOP_GROUPS = [
  {
    icon: StoreIcon,
    title: "Toko online & tema",
    points: [
      `Alamat siap pakai di ${SITE.storeDomainPattern}.`,
      "Tiga tema bawaan (Etalase, Minimalis, Galeri) responsif untuk HP & desktop.",
      "Pratinjau tema, halaman informasi, dan menu navigasi yang bisa kamu atur.",
    ],
  },
  {
    icon: DigitalProductIcon,
    title: "Produk fisik & digital",
    points: [
      "Kelola produk, varian, foto, stok, koleksi, dan harga grosir bertingkat.",
      "Produk digital prabayar dikirim lewat tautan akses setelah bayar.",
      "Pesanan campuran menghitung ongkir hanya untuk barang fisik.",
    ],
  },
  {
    icon: BankTransferIcon,
    title: "Checkout & transfer bank",
    points: [
      "Pembeli memesan tanpa wajib daftar akun terlebih dahulu.",
      "Transfer masuk langsung ke rekeningmu; pembeli unggah bukti di tautan pesanan.",
      "Tautan status memuat rincian belanja, bukti transfer, resi, atau akses digital.",
    ],
  },
] as const;

const GROWTH_GROUPS = [
  {
    icon: PromoTagIcon,
    title: "Promosi & landing page",
    points: [
      "Atur voucher, diskon, flash sale, gratis ongkir, dan halaman promo toko.",
      "Landing page iklan mandiri dengan video YouTube langsung ke checkout.",
      "Pengingat keranjang tertinggal via WhatsApp, piksel iklan (Meta, TikTok, Google), dan feed katalog.",
    ],
  },
  {
    icon: AffiliateUsersIcon,
    title: "Program afiliasi toko",
    points: [
      "Buka program afiliasi sendiri dengan aturan komisi yang kamu tentukan.",
      "Portal afiliator terpisah tanpa membuka data pribadi pembeli.",
      "Komisi kamu catat dan bayarkan langsung ke afiliator tanpa potongan platform.",
    ],
  },
  {
    icon: AnalyticsIcon,
    title: "Analitik, keuangan & staf",
    points: [
      "Pantau nilai barang, pesanan, kunjungan toko, dan produk yang sering dilihat.",
      "Pisahkan uang masuk, COD belum masuk, dan harga modal untuk baca margin.",
      "Undang anggota staf dengan peran terpisah dan unduh laporan CSV.",
    ],
  },
] as const;

export default function FiturPage() {
  return (
    <div className="flex flex-col">
      <SitePageHeader
        crumbs={[{ label: "Fitur" }]}
        title="Semua fitur toko online dalam satu paket"
        lead="Tidak ada biaya tambahan per fitur atau potongan penjualan. Begitu toko aktif, semua perangkat di halaman ini langsung terbuka."
      >
        <nav aria-label="Lompat ke bagian fitur" className="flex flex-wrap gap-2 pt-1">
          {JUMP_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-3.5 text-sm font-semibold text-slate-900 transition-colors hover:border-primary/40 hover:bg-(--accent) hover:text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </SitePageHeader>

      {/* Section 2: Real product screenshots promoted high on soft full-bleed blue tint */}
      <section id="tampilan-asli" aria-labelledby="tampilan-heading" className="w-full bg-(--site-tint) py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid gap-1">
              <h2 id="tampilan-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
                Ini tampilan aslinya
              </h2>
              <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
                Tangkapan layar nyata dari toko contoh Mode Harian di Seller Admin dan ponsel pembeli.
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

          <FiturScreensShowcase />
        </div>
      </section>

      {/* Section 3: Unboxed 3-column typographic grid on pure white */}
      <section id="toko-dan-pembayaran" aria-labelledby="toko-heading" className="w-full bg-white py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
          <h2 id="toko-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
            Toko, katalog, dan pembayaran langsung
          </h2>
          <div className="grid gap-8 lg:grid-cols-3 lg:gap-10">
            {SHOP_GROUPS.map((group) => {
              const Icon = group.icon;
              return (
                <article key={group.title} className="site-icon-host grid content-start gap-3">
                  <div className="flex items-center gap-2.5 text-primary">
                    <Icon className="size-5" />
                    <h3 className="text-lg font-semibold tracking-[-0.02em] text-slate-900">{group.title}</h3>
                  </div>
                  <ul className="grid gap-2 text-base leading-relaxed text-muted-foreground">
                    {group.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: Unboxed COD spotlight on soft full-bleed blue tint */}
      <section id="sorotan-cod" aria-labelledby="cod-heading" className="w-full bg-(--site-tint) py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.9fr)] lg:gap-10">
          <div className="grid gap-3.5">
            <div className="site-icon-host flex items-center gap-2 text-primary">
              <CodTruckIcon className="size-5" />
              <CodCheckIcon className="size-5" />
              <span className="text-sm font-semibold">Pengiriman &amp; COD</span>
            </div>
            <h2 id="cod-heading" className="text-2xl font-bold tracking-[-0.02em] text-balance text-slate-900 sm:text-3xl">
              Kirim barang dan atur COD lewat akun Mengantar milikmu sendiri
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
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

          <div className="overflow-hidden rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
            <img
              src={castPackOrder.src}
              width={castPackOrder.width}
              height={castPackOrder.height}
              alt="Rani, pemilik toko, mengemas pesanan kardigan ke dalam kardus pengiriman polos"
              loading="lazy"
              className="block aspect-4/3 h-auto w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Section 5: Unboxed 3-column typographic grid on pure white */}
      <section id="promosi-dan-analitik" aria-labelledby="promosi-heading" className="w-full bg-white py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
          <h2 id="promosi-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
            Promosi, afiliasi, dan pengelolaan harian
          </h2>
          <div className="grid gap-8 lg:grid-cols-3 lg:gap-10">
            {GROWTH_GROUPS.map((group) => {
              const Icon = group.icon;
              return (
                <article key={group.title} className="site-icon-host grid content-start gap-3">
                  <div className="flex items-center gap-2.5 text-primary">
                    <Icon className="size-5" />
                    <h3 className="text-lg font-semibold tracking-[-0.02em] text-slate-900">{group.title}</h3>
                  </div>
                  <ul className="grid gap-2 text-base leading-relaxed text-muted-foreground">
                    {group.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <InviteCta showHowLink />
    </div>
  );
}
