import sellerHome from "@/components/landing/seller.webp";
import storeHome from "@/components/landing/store.webp";
import {
  ArrowRightIcon,
  ChatIcon,
  CodTruckIcon,
  DirectMoneyIcon,
  StoreIcon,
} from "@/components/site/icons";
import {
  ANNUAL_TERM,
  formatIdr,
  PLAN_GRACE_DAYS,
  PLAN_TRIAL_DAYS,
  STARTING_TERM,
  VAT_NOTE,
} from "@/components/site/plan";
import sceneCheckSales from "@/components/site/scene-check-sales.webp";
import sceneCodParcel from "@/components/site/scene-cod-parcel.webp";
import sceneOpenShop from "@/components/site/scene-open-shop.webp";
import scenePackOrder from "@/components/site/scene-pack-order.webp";
import { sellerLoginUrl, SITE, siteMetadata } from "@/components/site/site-config";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { Metadata } from "next";
import Link from "next/link";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/",
    title: "Bukalaris — Buka toko langsung laris",
    description:
      "Platform toko online untuk penjual di Indonesia. Uang pembeli dan uang COD masuk langsung ke penjual, satu paket semua fitur tanpa potongan penjualan.",
  });
}

const PILLARS = [
  {
    icon: DirectMoneyIcon,
    title: "Uang langsung ke kamu",
    body: "Transfer pembeli masuk ke rekening tokomu sendiri. Uang COD mengalir lewat akun pengirimanmu. Bukalaris tidak menahan dana penjualan.",
  },
  {
    icon: CodTruckIcon,
    title: "Pengiriman & COD lewat akunmu",
    body: "Hubungkan akun Mengantar milikmu sendiri. Atur kurir, wilayah COD per provinsi, dan konfirmasi pesanan COD sebelum booking.",
  },
  {
    icon: StoreIcon,
    title: "Satu paket tanpa potongan",
    body: `Semua fitur langsung terbuka dengan masa coba ${PLAN_TRIAL_DAYS} hari. Mulai ${formatIdr(STARTING_TERM.baseIdr)}/bulan per toko (${VAT_NOTE}), tanpa potongan dari penjualan.`,
  },
] as const;

const SCENES = [
  {
    image: sceneOpenShop,
    alt: "Ilustrasi pemilik toko menata pakaian kasual modern di rak kayu sambil memegang tablet",
    title: "Buka toko dengan alamat sendiri",
    body: `Pajang produk fisik atau digital di ${SITE.storeDomainPattern} dengan dua pilihan tema bawaan.`,
  },
  {
    image: scenePackOrder,
    alt: "Ilustrasi pemilik toko mengemas hoodie hijau ke dalam kardus pengiriman di meja kayu",
    title: "Kemas pesanan lebih tenang",
    body: "Periksa bukti transfer atau konfirmasi pesanan COD lebih dulu sebelum mencetak label dan memesan kurir.",
  },
  {
    image: sceneCodParcel,
    alt: "Ilustrasi kurir menyerahkan paket COD kepada pembeli di depan pintu rumah",
    title: "Paket COD sampai, dana tetap milikmu",
    body: "Pengiriman berjalan di akun Mengantar milikmu dengan pembaruan status paket yang bisa dilacak pembeli.",
  },
  {
    image: sceneCheckSales,
    alt: "Ilustrasi pemilik toko memeriksa ringkasan penjualan harian di laptop",
    title: "Pantau penjualan hari ini",
    body: "Lihat nilai barang, jumlah pesanan, kunjungan, serta catatan uang masuk dan COD dari satu halaman ringkasan.",
  },
] as const;

/** WEB-01: Platform home page for bukalaris.com. */
export default function HomePage() {
  const loginUrl = sellerLoginUrl();

  return (
    <div className="flex flex-col gap-14 pt-10 sm:gap-20 sm:pt-14">
      <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
        <div className="grid gap-5">
          <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            {SITE.tagline}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            Bukalaris adalah tempat penjual di Indonesia membuka toko online di{" "}
            <span className="font-medium text-foreground">{SITE.storeDomainPattern}</span>. Uang pembeli dan uang COD
            masuk langsung ke penjual.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/cara-mulai"
              className={cn(buttonVariants({ size: "lg" }), "min-h-11 px-6 text-base font-semibold")}
            >
              Minta undangan
              <ArrowRightIcon className="size-4" />
            </Link>
            <Link
              href="/harga"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-6 text-base font-semibold")}
            >
              Lihat harga
            </Link>
          </div>
          <p className="text-sm text-muted-foreground">
            Pembukaan toko dibuka lewat undangan. Sudah punya akun?{" "}
            <a
              href={loginUrl}
              className="inline-block py-1 font-medium text-primary underline underline-offset-4 hover:text-(--primary-hover)"
            >
              Masuk ke Seller Admin
            </a>
            .
          </p>
        </div>

        <div className="relative pr-6 pb-10 sm:pr-10">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static import; next/image emits inline style attributes refused by CSP */}
          <img
            src={sellerHome.src}
            width={sellerHome.width}
            height={sellerHome.height}
            alt="Ringkasan alur pesanan di Seller Admin Bukalaris dengan data toko contoh Mode Harian"
            className="h-auto w-full rounded-xl shadow-lg"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
          <img
            src={storeHome.src}
            width={storeHome.width}
            height={storeHome.height}
            alt="Tampilan toko contoh Mode Harian di layar ponsel"
            className="absolute right-0 bottom-0 h-auto w-1/4 max-w-44 rounded-xl shadow-xl ring-4 ring-white"
          />
        </div>
      </section>

      <section aria-labelledby="inti-bukalaris" className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
        <div className="grid gap-1">
          <h2 id="inti-bukalaris" className="text-2xl font-bold tracking-tight sm:text-3xl">
            Tokomu, rekeningmu, akun pengirimanmu
          </h2>
          <p className="max-w-2xl text-base text-muted-foreground">
            Bukalaris menyediakan etalase, checkout, dan pengelolaan pesanan tanpa ikut menahan hasil jualanmu.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <article key={pillar.title} className="grid content-start gap-3 rounded-xl bg-white p-6 shadow-xs">
                <div className="inline-flex size-10 items-center justify-center rounded-lg bg-(--accent) text-primary">
                  <Icon className="size-5" />
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{pillar.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{pillar.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="alur-harian" className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-1">
            <h2 id="alur-harian" className="text-2xl font-bold tracking-tight sm:text-3xl">
              Alur harian yang rapi dari awal sampai paket tiba
            </h2>
            <p className="max-w-2xl text-base text-muted-foreground">
              Dirancang untuk pekerjaan nyata penjual: menata produk, menyaring COD, mengirim paket, dan mengecek hasil
              harian.
            </p>
          </div>
          <Link
            href="/fitur"
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:text-(--primary-hover)"
          >
            Lihat semua fitur
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {SCENES.map((scene) => (
            <article key={scene.title} className="overflow-hidden rounded-xl bg-white shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import; CSP forbids inline style */}
              <img
                src={scene.image.src}
                width={scene.image.width}
                height={scene.image.height}
                alt={scene.alt}
                loading="lazy"
                className="aspect-4/3 h-auto w-full object-cover"
              />
              <div className="grid gap-1.5 p-5 sm:p-6">
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{scene.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{scene.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="ringkasan-harga" className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-8 sm:pb-20">
        <div className="grid items-center gap-8 rounded-xl bg-white p-6 shadow-xs sm:p-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="grid gap-3">
            <h2 id="ringkasan-harga" className="text-2xl font-bold tracking-tight sm:text-3xl">
              Satu paket untuk semua fitur
            </h2>
            <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
              Coba {PLAN_TRIAL_DAYS} hari terlebih dahulu, dengan {PLAN_GRACE_DAYS} hari masa tenggang dan tanpa
              potongan penjualan. Pembukaan toko dibuka lewat undangan.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={SITE.contact.whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
              >
                <ChatIcon className="size-4" />
                Chat WhatsApp
              </a>
              <Link
                href="/harga"
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
              >
                Lihat harga &amp; PPN
                <ArrowRightIcon className="size-4" />
              </Link>
            </div>
          </div>

          <dl className="grid gap-4 border-t border-border pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <div className="grid gap-0.5">
              <dt className="text-xs font-medium text-muted-foreground">Mulai dari paket 1 bulan</dt>
              <dd className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
                {formatIdr(STARTING_TERM.baseIdr)}
                <span className="text-base font-normal text-muted-foreground"> / bulan per toko</span>
              </dd>
              <dd className="text-xs text-muted-foreground">
                {VAT_NOTE} · Total termasuk PPN 11%: {formatIdr(STARTING_TERM.totalWithVatIdr)}
              </dd>
            </div>
            <div className="grid gap-0.5 border-t border-border pt-4">
              <dt className="text-xs font-medium text-muted-foreground">Hemat dengan paket 12 bulan (per toko)</dt>
              <dd className="text-lg font-bold text-foreground tabular-nums">
                {formatIdr(ANNUAL_TERM.baseIdr)}{" "}
                <span className="text-sm font-medium text-primary">({ANNUAL_TERM.highlight})</span>
              </dd>
              <dd className="text-xs text-muted-foreground">
                {VAT_NOTE} · Total termasuk PPN 11%: {formatIdr(ANNUAL_TERM.totalWithVatIdr)}
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}
