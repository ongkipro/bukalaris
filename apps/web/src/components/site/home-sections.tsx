import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import Link from "next/link";
import homeBuyer from "./home-buyer.webp";
import homeCourier from "./home-courier.webp";
import { buildInviteWhatsappHref, HOME_CATEGORIES, sanitizeShopName } from "./home-data";
import homeOwner from "./home-owner.webp";
import {
  ArrowRightIcon,
  BankTransferIcon,
  ChatIcon,
  CodTruckIcon,
  DirectMoneyIcon,
  StoreIcon,
} from "./icons";
import {
  BILLING_TERMS,
  formatIdr,
  HARGA_FAQ,
  PLAN_GRACE_DAYS,
  PLAN_TRIAL_DAYS,
  VAT_NOTE,
} from "./plan";
import { AnimatedFlowArrow } from "./site-diagrams";

const SHOP_FIT_STRIP = [
  {
    id: "fashion",
    title: "Fashion & aksesoris",
    desc: "Atur varian warna, ukuran, dan stok per SKU.",
    product: HOME_CATEGORIES[0]!.products[2],
  },
  {
    id: "makanan",
    title: "Makanan & camilan",
    desc: "Harga grosir bertingkat dan ongkir otomatis.",
    product: HOME_CATEGORIES[1]!.products[2],
  },
  {
    id: "skincare",
    title: "Skincare & perawatan",
    desc: "Promo paket, flash sale, dan tautan produk digital.",
    product: HOME_CATEGORIES[2]!.products[2],
  },
] as const;

/** Section 3: Unboxed direct-money 2-lane diagram + compact 3-category real product strip on pure white. */
export function HomeMoneySection() {
  return (
    <section
      id="aliran-uang"
      aria-labelledby="money-heading"
      className="w-full bg-white py-12 sm:py-16"
    >
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 sm:gap-10 sm:px-8">
        <div className="grid gap-2">
          <h2 id="money-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
            Uang penjualan masuk langsung ke kamu
          </h2>
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
            Bukalaris tidak memegang uangmu dan tidak memotong hasil jualanmu.
          </p>
        </div>

        <div className="site-flow-host grid gap-6">
          {/* Lane 1: Transfer Bank */}
          <div className="grid gap-3 border-b border-border pb-6">
            <div className="site-icon-host flex items-center gap-2 text-sm font-bold text-slate-900">
              <BankTransferIcon className="size-5 text-primary" />
              <span>Transfer bank</span>
            </div>
            <div className="flex flex-col items-center gap-2.5 sm:flex-row sm:justify-between sm:gap-3">
              <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--site-tint) px-4 py-3 sm:w-auto sm:flex-1">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs">
                  <StoreIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">Pembeli</span>
                  <span className="block text-xs text-muted-foreground">Transfer sesuai total</span>
                </div>
              </div>

              <AnimatedFlowArrow tone="primary" />

              <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--accent) px-4 py-3 sm:w-auto sm:flex-1">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs">
                  <BankTransferIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-bold text-(--accent-foreground)">Rekening tokomu</span>
                  <span className="block text-xs font-medium text-primary">Bukti transfer dicek penjual</span>
                </div>
              </div>

              <AnimatedFlowArrow tone="success" />

              <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--success-soft) px-4 py-3 sm:w-auto sm:flex-1">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-(--success) shadow-2xs">
                  <DirectMoneyIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">Kamu</span>
                  <span className="block text-xs font-bold text-(--success)">Potongan 0%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Lane 2: COD */}
          <div className="grid gap-3">
            <div className="site-icon-host flex items-center gap-2 text-sm font-bold text-slate-900">
              <CodTruckIcon className="size-5 text-primary" />
              <span>Bayar di tempat (COD)</span>
            </div>
            <div className="flex flex-col items-center gap-2.5 sm:flex-row sm:justify-between sm:gap-3">
              <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--site-tint) px-4 py-3 sm:w-auto sm:flex-1">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs">
                  <StoreIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">Pembeli</span>
                  <span className="block text-xs text-muted-foreground">Bayar tunai saat tiba</span>
                </div>
              </div>

              <AnimatedFlowArrow tone="primary" />

              <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--accent) px-4 py-3 sm:w-auto sm:flex-1">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs">
                  <CodTruckIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-bold text-(--accent-foreground)">Akun Mengantar</span>
                  <span className="block text-xs font-medium text-primary">Ongkir &amp; biaya ikut kurir</span>
                </div>
              </div>

              <AnimatedFlowArrow tone="success" />

              <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--success-soft) px-4 py-3 sm:w-auto sm:flex-1">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-(--success) shadow-2xs">
                  <DirectMoneyIcon className="size-5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900">Kamu</span>
                  <span className="block text-xs font-bold text-(--success)">Potongan 0%</span>
                </div>
              </div>
            </div>
          </div>

          <p className="border-l-2 border-primary pl-4 text-sm leading-relaxed text-muted-foreground">
            <strong className="font-semibold text-slate-900">Bukalaris berada di luar jalur uang.</strong>{" "}
            Hanya mencatat pesanan dan menyiapkan toko. Saat ini melayani transfer bank dan COD.
          </p>
        </div>

        {/* Compact real-category fit strip directly on white */}
        <div className="grid gap-4 border-t border-border pt-8">
          <h3 className="text-lg font-bold tracking-[-0.02em] text-slate-900 sm:text-xl">
            Cocok untuk jualan harianmu
          </h3>
          <ul className="grid gap-4 sm:grid-cols-3 sm:gap-6">
            {SHOP_FIT_STRIP.map((item) => (
              <li key={item.id} className="flex min-w-0 items-center gap-3.5">
                <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-(--site-tint)">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                  <img
                    src={item.product.image.src}
                    width={item.product.image.width}
                    height={item.product.image.height}
                    alt={item.product.alt}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{item.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** Section 5: Unboxed 4-term pricing directly on white + concise 4-item FAQ below it. */
export function HomePriceSection() {
  return (
    <section
      id="harga"
      aria-labelledby="price-heading"
      className="w-full bg-white py-12 sm:py-16"
    >
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 sm:gap-12 sm:px-8">
        <div className="grid gap-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid gap-1.5">
              <h2 id="price-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
                Satu paket, semua fitur terbuka
              </h2>
              <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
                Coba {PLAN_TRIAL_DAYS} hari dengan {PLAN_GRACE_DAYS} hari masa tenggang,{" "}
                <mark className="site-marker font-semibold">potongan 0%</mark> dari setiap penjualan.
              </p>
            </div>
            <Link
              href="/harga"
              className="site-icon-host inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:text-(--primary-hover)"
            >
              Lihat rincian harga &amp; PPN
              <ArrowRightIcon className="size-4" />
            </Link>
          </div>

          <ul className="grid divide-y divide-border border-y border-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-border">
            {BILLING_TERMS.map((term) => {
              const isAnnual = term.months === 12;
              return (
                <li
                  key={term.months}
                  className={cn(
                    "grid content-start gap-2.5 py-5 sm:px-5 sm:py-6",
                    isAnnual && "bg-(--site-tint) px-4 sm:px-5",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{term.label}</span>
                    {term.highlight && (
                      <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-primary shadow-2xs">
                        Hemat 2 bulan
                      </span>
                    )}
                  </div>
                  <div className="grid gap-0.5 tabular-nums">
                    <span className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">
                      {formatIdr(term.baseIdr)}
                    </span>
                    <span className="text-xs text-muted-foreground sm:text-sm">
                      per toko · {VAT_NOTE}
                    </span>
                  </div>
                  <p className="border-t border-border/80 pt-2.5 text-xs leading-snug text-muted-foreground tabular-nums sm:text-sm">
                    Termasuk PPN 11%:{" "}
                    <strong className="font-semibold whitespace-nowrap text-slate-900">
                      {formatIdr(term.totalWithVatIdr)}
                    </strong>
                    {term.monthlyEquivalentIdr && (
                      <span className="block pt-0.5">
                        Setara {formatIdr(term.monthlyEquivalentIdr)}/bln ({VAT_NOTE})
                      </span>
                    )}
                    {term.highlight && (
                      <span className="block pt-0.5 font-medium text-primary">
                        {term.highlight}
                      </span>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Concise FAQ directly on white, hairline dividers only */}
        <div className="grid gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xl font-bold tracking-[-0.02em] text-slate-900 sm:text-2xl">
              Masih ragu soal biaya?
            </h3>
            <Link
              href="/harga#tanya-jawab"
              className="site-icon-host inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:text-(--primary-hover)"
            >
              Semua pertanyaan harga
              <ArrowRightIcon className="size-4" />
            </Link>
          </div>
          <div className="divide-y divide-border border-y border-border">
            {HARGA_FAQ.map((item) => (
              <details key={item.q} className="group py-3.5 sm:py-4">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-slate-900">
                  <span>{item.q}</span>
                  <span aria-hidden="true" className="shrink-0 text-xl leading-none font-normal text-primary">
                    <span className="group-open:hidden">+</span>
                    <span className="hidden group-open:inline">&minus;</span>
                  </span>
                </summary>
                <p className="max-w-3xl pt-2 pb-1 text-base leading-relaxed text-muted-foreground">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Section 6: Unified deep brand-blue closing band with single scalloped awning and dynamic WhatsApp invitation CTA. */
export function HomeClosingSection({ shopName = "" }: { shopName?: string }) {
  const cleanShop = sanitizeShopName(shopName);
  const whatsappHref = buildInviteWhatsappHref(cleanShop);

  return (
    <section
      id="undangan"
      aria-labelledby="closing-heading"
      className="w-full bg-(--site-deep) text-white"
    >
      <div aria-hidden="true" className="home-closing-awning" />
      <div className="mx-auto grid w-full max-w-6xl items-end gap-6 px-4 pt-10 pb-0 sm:gap-8 sm:px-8 sm:pt-14 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="grid justify-items-center gap-3 pb-2 text-center md:justify-items-start md:pb-12 md:text-left">
          <h2 id="closing-heading" className="text-2xl font-bold tracking-[-0.02em] text-balance sm:text-4xl">
            Siap buka tokomu sendiri?
          </h2>
          <p className="max-w-md text-base leading-relaxed text-(--shell-muted)">
            {cleanShop
              ? `Undangan untuk "${cleanShop}" siap dikirim. Mulai masa coba ${PLAN_TRIAL_DAYS} hari dengan semua fitur terbuka.`
              : `Kirim pesan lewat WhatsApp untuk meminta undangan dan mulai masa coba ${PLAN_TRIAL_DAYS} hari.`}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2 md:justify-start">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ size: "lg" }),
                "site-icon-host min-h-11 bg-white px-5 text-sm font-semibold text-(--site-deep) hover:bg-(--accent) sm:px-6 sm:text-base",
              )}
            >
              <ChatIcon className="size-4" />
              Chat WhatsApp
            </a>
            <Link
              href="/cara-mulai"
              className="site-icon-host inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/25 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10"
            >
              Cara mulai
              <ArrowRightIcon className="size-4" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-3 items-end gap-1 sm:gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP cutout grounded on bottom edge */}
          <img
            src={homeOwner.src}
            width={homeOwner.width}
            height={homeOwner.height}
            alt="Rani, pemilik toko online"
            loading="lazy"
            className="mx-auto block h-32 w-auto object-contain object-bottom sm:h-52 md:h-60"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP cutout grounded on bottom edge */}
          <img
            src={homeCourier.src}
            width={homeCourier.width}
            height={homeCourier.height}
            alt="Dito, kurir paket"
            loading="lazy"
            className="mx-auto block h-32 w-auto object-contain object-bottom sm:h-52 md:h-60"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP cutout grounded on bottom edge */}
          <img
            src={homeBuyer.src}
            width={homeBuyer.width}
            height={homeBuyer.height}
            alt="Sinta, pembeli toko online"
            loading="lazy"
            className="mx-auto block h-32 w-auto object-contain object-bottom sm:h-52 md:h-60"
          />
        </div>
      </div>
    </section>
  );
}
