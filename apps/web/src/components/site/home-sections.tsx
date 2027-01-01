import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import Link from "next/link";
import homeBuyer from "./home-buyer.webp";
import homeCourier from "./home-courier.webp";
import homeOwner from "./home-owner.webp";
import { ArrowRightIcon, BankTransferIcon, ChatIcon, CodTruckIcon, StoreIcon } from "./icons";
import {
  BILLING_TERMS,
  formatIdr,
  PLAN_GRACE_DAYS,
  PLAN_TRIAL_DAYS,
  VAT_NOTE,
} from "./plan";
import { SITE } from "./site-config";
import { AnimatedFlowArrow } from "./site-diagrams";

/** Section 3: animated 2-lane diagram showing buyer funds go straight to the seller, with Bukalaris outside the money path. */
export function HomeMoneySection() {
  return (
    <section
      id="aliran-uang"
      aria-labelledby="money-heading"
      className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-8 sm:gap-5 sm:px-8 sm:py-12"
    >
      <div className="grid gap-1.5">
        <h2 id="money-heading" className="text-2xl font-bold tracking-tight sm:text-3xl">
          Uang penjualan masuk langsung ke kamu
        </h2>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          Bukalaris tidak memegang uangmu dan tidak memotong hasil jualanmu.
        </p>
      </div>

      <div className="site-flow-host grid gap-5 rounded-2xl bg-white p-4 shadow-xs sm:gap-6 sm:p-7">
        {/* Lane 1: Transfer Bank */}
        <div className="grid gap-3 border-b border-border pb-5 sm:pb-6">
          <div className="site-icon-host flex items-center gap-2 text-sm font-bold text-foreground">
            <BankTransferIcon className="size-4.5 text-primary" />
            <span>Transfer bank</span>
          </div>
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between sm:gap-3">
            <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-canvas/70 px-3.5 py-2.5 sm:w-auto sm:flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
              <img
                src={homeBuyer.src}
                width={homeBuyer.width}
                height={homeBuyer.height}
                alt="Sinta sebagai pembeli"
                loading="lazy"
                className="size-11 shrink-0 rounded-full bg-white object-cover object-top"
              />
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">Pembeli</span>
                <span className="block text-xs text-muted-foreground">Transfer sesuai total</span>
              </div>
            </div>

            <AnimatedFlowArrow tone="primary" />

            <div className="flex w-full min-w-0 flex-col justify-center rounded-xl bg-(--accent) px-3.5 py-2.5 text-center sm:w-auto sm:flex-1">
              <span className="text-sm font-bold text-(--accent-foreground)">
                Rekening tokomu
              </span>
              <span className="text-xs font-medium text-primary">Bukti transfer dicek penjual</span>
            </div>

            <AnimatedFlowArrow tone="success" />

            <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--success-soft)/75 px-3.5 py-2.5 sm:w-auto sm:flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
              <img
                src={homeOwner.src}
                width={homeOwner.width}
                height={homeOwner.height}
                alt="Rani sebagai pemilik toko"
                loading="lazy"
                className="size-11 shrink-0 rounded-full bg-white object-cover object-top"
              />
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">Kamu</span>
                <span className="block text-xs font-bold text-(--success)">Potongan 0%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Lane 2: COD */}
        <div className="grid gap-3">
          <div className="site-icon-host flex items-center gap-2 text-sm font-bold text-foreground">
            <CodTruckIcon className="size-4.5 text-primary" />
            <span>Bayar di tempat (COD)</span>
          </div>
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between sm:gap-3">
            <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-canvas/70 px-3.5 py-2.5 sm:w-auto sm:flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
              <img
                src={homeBuyer.src}
                width={homeBuyer.width}
                height={homeBuyer.height}
                alt="Sinta membayar COD ke kurir"
                loading="lazy"
                className="size-11 shrink-0 rounded-full bg-white object-cover object-top"
              />
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">Pembeli</span>
                <span className="block text-xs text-muted-foreground">Bayar tunai saat tiba</span>
              </div>
            </div>

            <AnimatedFlowArrow tone="primary" />

            <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--accent) px-3.5 py-2.5 sm:w-auto sm:flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
              <img
                src={homeCourier.src}
                width={homeCourier.width}
                height={homeCourier.height}
                alt="Dito sebagai kurir pengiriman"
                loading="lazy"
                className="size-11 shrink-0 rounded-full bg-white object-cover object-top"
              />
              <div className="min-w-0">
                <span className="block text-sm font-bold text-(--accent-foreground)">
                  Akun Mengantar
                </span>
                <span className="block text-xs font-medium text-primary">Ongkir &amp; biaya ikut kurir</span>
              </div>
            </div>

            <AnimatedFlowArrow tone="success" />

            <div className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-(--success-soft)/75 px-3.5 py-2.5 sm:w-auto sm:flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
              <img
                src={homeOwner.src}
                width={homeOwner.width}
                height={homeOwner.height}
                alt="Rani menerima dana COD lewat akun pengirimannya sendiri"
                loading="lazy"
                className="size-11 shrink-0 rounded-full bg-white object-cover object-top"
              />
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">Kamu</span>
                <span className="block text-xs font-bold text-(--success)">Potongan 0%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Visual separation showing Bukalaris sits outside the money path */}
        <div className="site-icon-host flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border bg-canvas/50 px-4 py-2.5 text-sm">
          <div className="flex items-center gap-2 text-foreground">
            <StoreIcon className="size-4 text-primary" />
            <span className="font-semibold">Bukalaris berada di luar jalur uang</span>
          </div>
          <span className="text-xs text-muted-foreground sm:text-sm">
            Hanya mencatat pesanan &amp; menyiapkan toko · Saat ini melayani transfer bank dan COD.
          </span>
        </div>
      </div>
    </section>
  );
}

/** Section 5: single all-feature plan pricing from plan.ts with PPN 11% beside every figure. */
export function HomePriceSection() {
  return (
    <section
      id="harga"
      aria-labelledby="price-heading"
      className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-8 sm:gap-5 sm:px-8 sm:py-12"
    >
      <div className="grid gap-1.5">
        <h2 id="price-heading" className="text-2xl font-bold tracking-tight sm:text-3xl">
          Satu paket, semua fitur terbuka
        </h2>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          Coba {PLAN_TRIAL_DAYS} hari dengan {PLAN_GRACE_DAYS} hari masa tenggang, tanpa potongan penjualan.
        </p>
      </div>

      <div className="grid gap-4 rounded-2xl bg-white p-4 shadow-xs sm:gap-5 sm:p-7">
        <ul className="grid divide-y divide-border sm:grid-cols-2 sm:gap-y-5 sm:divide-y-0 lg:grid-cols-4 lg:gap-y-0 lg:divide-x lg:divide-border">
          {BILLING_TERMS.map((term) => {
            const isAnnual = term.months === 12;
            return (
              <li
                key={term.months}
                className={cn(
                  "grid content-start gap-2 py-3.5 max-sm:first:pt-1 max-sm:last:pb-1 sm:px-4 sm:py-3 lg:px-5",
                  isAnnual && "rounded-xl bg-(--accent)/55 px-3.5 sm:mx-1 lg:mx-2",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-foreground">{term.label}</span>
                  {term.highlight && (
                    <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-primary">
                      Hemat 2 bulan
                    </span>
                  )}
                </div>
                <div className="grid gap-0.5 tabular-nums">
                  <span className="text-2xl font-bold tracking-tight text-foreground sm:text-[1.65rem]">
                    {formatIdr(term.baseIdr)}
                  </span>
                  <span className="text-xs text-muted-foreground sm:text-sm">
                    per toko · {VAT_NOTE}
                  </span>
                </div>
                <p className="border-t border-border/70 pt-2 text-xs leading-snug text-muted-foreground tabular-nums sm:text-sm">
                  Termasuk PPN 11%:{" "}
                  <strong className="font-semibold whitespace-nowrap text-foreground">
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3.5 text-sm">
          <span className="text-muted-foreground">
            Pembukaan toko lewat undangan · Tanpa potongan penjualan
          </span>
          <Link
            href="/harga"
            className="site-icon-host inline-flex min-h-10 items-center gap-1.5 font-semibold text-primary hover:text-(--primary-hover)"
          >
            Lihat rincian harga &amp; PPN
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Section 6: Bukalaris closing band with the recurring cast standing directly on brand blue. */
export function HomeClosingSection() {
  return (
    <section
      aria-labelledby="closing-heading"
      className="mt-4 w-full bg-(--shell) text-white"
    >
      <div aria-hidden="true" className="home-closing-awning" />
      <div className="mx-auto grid w-full max-w-6xl items-end gap-6 px-4 pt-10 pb-0 sm:gap-8 sm:px-8 sm:pt-14 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="grid justify-items-center gap-2.5 pb-2 text-center md:justify-items-start md:pb-12 md:text-left">
          <h2 id="closing-heading" className="text-2xl font-bold tracking-tight text-balance sm:text-4xl">
            Siap buka tokomu sendiri?
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-(--shell-muted) sm:text-base">
            Kirim pesan untuk meminta undangan dan mulai masa coba {PLAN_TRIAL_DAYS} hari.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-2 md:justify-start">
            <a
              href={SITE.contact.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ size: "lg" }),
                "site-icon-host min-h-11 bg-white px-5 text-sm font-semibold text-(--shell) hover:bg-(--accent) sm:px-6 sm:text-base",
              )}
            >
              <ChatIcon className="size-4" />
              Chat WhatsApp
            </a>
            <Link
              href="/cara-mulai"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-white underline underline-offset-4 hover:text-(--shell-muted)"
            >
              Cara mulai
            </Link>
          </div>
          <a
            href={SITE.contact.emailHref}
            className="inline-flex min-h-10 items-center text-sm text-(--shell-muted) underline underline-offset-4 hover:text-white"
          >
            Email: {SITE.contact.email}
          </a>
        </div>

        <div className="grid grid-cols-3 items-end gap-1 sm:gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP, zero-rim cutout on #005bbf */}
          <img
            src={homeOwner.src}
            width={homeOwner.width}
            height={homeOwner.height}
            alt="Rani, pemilik toko online"
            loading="lazy"
            className="mx-auto block h-32 w-auto object-contain object-bottom sm:h-52 md:h-60"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP, zero-rim cutout on #005bbf */}
          <img
            src={homeCourier.src}
            width={homeCourier.width}
            height={homeCourier.height}
            alt="Dito, kurir paket"
            loading="lazy"
            className="mx-auto block h-32 w-auto object-contain object-bottom sm:h-52 md:h-60"
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP, zero-rim cutout on #005bbf */}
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
