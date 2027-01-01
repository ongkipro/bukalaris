"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { type ReactNode, useState } from "react";
import {
  COD_STEPS,
  HOME_CATEGORIES,
  HOME_THEMES,
  sanitizeShopName,
  toShopSlug,
  type HomeCategoryId,
  type HomeThemeId,
} from "./home-data";
import homeBuyer from "./home-buyer.webp";
import homeCourier from "./home-courier.webp";
import homeHeroRani from "./home-hero-rani.webp";
import { HomeClosingSection } from "./home-sections";
import {
  ArrowRightIcon,
  CodCheckIcon,
  CodTruckIcon,
  DirectMoneyIcon,
  FashionIcon,
  FoodIcon,
  LabelPrintIcon,
  LayoutGridIcon,
  SkincareIcon,
  StoreIcon,
} from "./icons";
import { formatIdr, PLAN_TRIAL_DAYS, STARTING_TERM } from "./plan";

const CATEGORY_ICONS = {
  fashion: FashionIcon,
  makanan: FoodIcon,
  skincare: SkincareIcon,
} as const;

const STEP_ICONS = [
  StoreIcon,
  CodCheckIcon,
  LabelPrintIcon,
  CodTruckIcon,
  DirectMoneyIcon,
] as const;

function MiniSearchIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={className}>
      <circle cx="9" cy="9" r="5.5" />
      <path d="m13.5 13.5 3.5 3.5" strokeLinecap="round" />
    </svg>
  );
}

function MiniBagIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className={className}>
      <path d="M5 7h10l1 9.5H4L5 7Z" strokeLinejoin="round" />
      <path d="M7.5 7V5.5a2.5 2.5 0 0 1 5 0V7" strokeLinecap="round" />
    </svg>
  );
}

/** Directional bridge arrow between buyer phone and Seller Admin; animates only on step interaction or hover. */
function MoveArrow({ dir, stepKey, active }: { dir: "left" | "right"; stepKey: number; active: boolean }) {
  return (
    <span className={active ? "site-flow-active inline-flex" : "inline-flex"}>
      <svg
        key={stepKey}
        viewBox="0 0 56 20"
        aria-hidden="true"
        className={cn(
          "h-5 w-12 shrink-0 text-primary transition-transform duration-200 sm:w-14",
          dir === "left" ? "-rotate-90 lg:rotate-180" : "rotate-90 lg:rotate-0",
        )}
      >
        <path d="M4 10h42" fill="none" stroke="currentColor" strokeOpacity="0.24" strokeWidth="2.5" strokeLinecap="round" />
        <path
          d="M4 10h42"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="site-flow-dash site-flow-dash-run"
        />
        <path
          d="m40 4.5 6.5 5.5-6.5 5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="10" r="3.4" fill="currentColor" className="site-flow-pulse-sm" />
      </svg>
    </span>
  );
}

/** Unboxed COD journey track directly on the soft tint band. */
function CodProgressRail({ activeIndex }: { activeIndex: number }) {
  const stops = [
    { x: 100, actor: "HP Pembeli" },
    { x: 300, actor: "Seller Admin" },
    { x: 500, actor: "Label Resi" },
    { x: 700, actor: "Kurir Dito" },
    { x: 900, actor: "Dana Penjual" },
  ] as const;
  const activeX = stops[activeIndex]?.x ?? stops[0].x;

  return (
    <div aria-hidden="true" className="hidden py-1 md:block">
      <svg viewBox="0 0 1000 28" className="block h-7 w-full text-primary">
        <line x1="100" y1="14" x2="900" y2="14" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" strokeLinecap="round" />
        <line
          x1="100"
          y1="14"
          x2={activeX}
          y2="14"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          className="transition-all duration-200"
        />
        {stops.map((st, idx) => {
          const passed = idx <= activeIndex;
          const isCurrent = idx === activeIndex;
          return (
            <g key={st.x}>
              <circle
                cx={st.x}
                cy={st.x === activeX ? 14 : 14}
                r={isCurrent ? 8 : 5.5}
                fill={passed ? "currentColor" : "#ffffff"}
                stroke="currentColor"
                strokeWidth={isCurrent ? 2.5 : 2}
              />
              {isCurrent && <circle cx={st.x} cy="14" r="3" fill="#ffffff" />}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 grid grid-cols-5 text-center text-xs font-medium">
        {stops.map((st, idx) => (
          <span
            key={st.actor}
            className={cn(
              idx === activeIndex ? "font-bold text-primary" : idx < activeIndex ? "text-slate-900" : "text-muted-foreground",
            )}
          >
            {st.actor}
          </span>
        ))}
      </div>
    </div>
  );
}

function ThermalPrinterWithLabel({
  shopName,
  itemTitle,
  codTotal,
}: {
  shopName: string;
  itemTitle: string;
  codTotal: number;
}) {
  const widths = [3, 2, 5, 2, 4, 2, 3, 2, 5, 2, 3, 3, 4, 2, 2, 4, 3, 2, 5, 2, 3, 2, 4, 2, 3];
  const gap = 2.6;
  const bars: { x: number; w: number; dark: boolean }[] = [];
  let totalW = 0;
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i]!;
    bars.push({ x: totalW, w, dark: i % 2 === 0 });
    totalW += w + (i < widths.length - 1 ? gap : 0);
  }
  const startX = (300 - totalW) / 2;

  return (
    <div className="mx-auto grid w-full max-w-[20rem] justify-items-center">
      <svg viewBox="0 0 320 68" aria-hidden="true" className="relative z-10 block h-auto w-full">
        <rect x="18" y="4" width="284" height="54" rx="14" fill="#1e293b" />
        <rect x="30" y="12" width="260" height="22" rx="6" fill="#334155" />
        <circle cx="272" cy="23" r="4" fill="#22c55e" />
        <rect x="50" y="21" width="120" height="4" rx="2" fill="#475569" />
        <rect x="28" y="46" width="264" height="16" rx="4" fill="#0f172a" />
        <rect x="44" y="52" width="232" height="5" rx="2" fill="#020617" />
      </svg>

      <svg
        viewBox="0 0 300 182"
        role="img"
        aria-label={`Label pengiriman COD untuk ${shopName} dengan nomor resi CONTOH-8421`}
        className="home-label-slide -mt-3 block h-auto w-[86%] rounded-b-lg border border-t-0 border-slate-300 bg-white shadow-md"
      >
        <rect x="0" y="0" width="300" height="34" fill="#0f172a" />
        <text
          x="14"
          y="22"
          fill="#ffffff"
          fontSize="12.5"
          fontWeight="700"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          COD · LABEL RESI
        </text>
        <text
          x="286"
          y="22"
          textAnchor="end"
          fill="#e2e8f0"
          fontSize="12"
          fontWeight="700"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          {formatIdr(codTotal)}
        </text>

        {bars.map((bar, idx) =>
          bar.dark ? (
            <rect key={idx} x={startX + bar.x} y="48" width={bar.w} height="38" fill="#0f172a" />
          ) : null,
        )}
        <text
          x="150"
          y="102"
          textAnchor="middle"
          fill="#0f172a"
          fontSize="12"
          fontWeight="700"
          letterSpacing="1"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          RESI CONTOH-8421
        </text>

        <line x1="14" y1="112" x2="286" y2="112" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="3 3" />

        <text x="14" y="131" fill="#475569" fontSize="11" fontFamily="ui-monospace, SFMono-Regular, monospace">
          PENGIRIM
        </text>
        <text x="84" y="131" fill="#0f172a" fontSize="11" fontWeight="700" fontFamily="ui-monospace, SFMono-Regular, monospace">
          {shopName.slice(0, 24)}
        </text>

        <text x="14" y="149" fill="#475569" fontSize="11" fontFamily="ui-monospace, SFMono-Regular, monospace">
          PENERIMA
        </text>
        <text x="84" y="149" fill="#0f172a" fontSize="11" fontWeight="700" fontFamily="ui-monospace, SFMono-Regular, monospace">
          Sinta · Bandung
        </text>

        <text x="14" y="167" fill="#475569" fontSize="11" fontFamily="ui-monospace, SFMono-Regular, monospace">
          PAKET
        </text>
        <text x="84" y="167" fill="#334155" fontSize="11" fontFamily="ui-monospace, SFMono-Regular, monospace">
          {itemTitle.slice(0, 26)} x1
        </text>
      </svg>
    </div>
  );
}

export function HomePlayground({
  loginUrl,
  moneySection,
  priceSection,
}: {
  loginUrl: string;
  moneySection: ReactNode;
  priceSection: ReactNode;
}) {
  const [rawName, setRawName] = useState("");
  const [catId, setCatId] = useState<HomeCategoryId>("fashion");
  const [shopOpen, setShopOpen] = useState(false);
  const [step, setStep] = useState<number>(0);
  const [hasStepped, setHasStepped] = useState(false);
  const [theme, setTheme] = useState<HomeThemeId>("etalase");

  const cat = HOME_CATEGORIES.find((c) => c.id === catId) ?? HOME_CATEGORIES[0]!;
  const typedName = sanitizeShopName(rawName);
  const displayShop = typedName || cat.defaultShop;
  const slug = typedName ? toShopSlug(typedName) : toShopSlug(cat.defaultShop);

  const featured = cat.products[0];
  const orderSubtotal = featured.priceIdr;
  const orderTotal = orderSubtotal + cat.shippingExampleIdr;
  const codBill = orderTotal + cat.codFeeExampleIdr;
  const activeStep = COD_STEPS[step] ?? COD_STEPS[0]!;
  const activeTheme = HOME_THEMES.find((t) => t.id === theme) ?? HOME_THEMES[0]!;
  const shopInitial = (displayShop.trim()[0] ?? "B").toUpperCase();

  const goStep = (next: number) => {
    setHasStepped(true);
    setStep(next);
  };

  return (
    <>
      {/* Section 1: Full-bleed deep brand-blue atmospheric hero (fits 390x844 and 1366x900) */}
      <section
        id="beranda"
        data-home-cat={catId}
        className="relative w-full bg-(--site-deep) pt-16 pb-5 text-white lg:flex lg:min-h-[min(100svh,54rem)] lg:flex-col lg:justify-center lg:pt-[5rem] lg:pb-8"
      >
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-3.5 px-4 sm:px-8 lg:grid-cols-[minmax(0,5.2fr)_minmax(0,6.8fr)] lg:items-center lg:gap-x-10 lg:gap-y-6">
          {/* Headline + 1-line offer (top on both phone and desktop) */}
          <div className="order-1 grid min-w-0 gap-2 lg:col-start-1 lg:row-start-1 lg:self-end">
            <h1 className="text-[clamp(1.875rem,4.2vw,3.5rem)] leading-[1.06] font-bold tracking-[-0.02em] text-balance text-white">
              Buka toko langsung laris
            </h1>
            <p className="max-w-lg text-base leading-snug text-pretty text-(--shell-muted) sm:text-lg">
              Toko online siap pakai dengan{" "}
              <mark className="site-marker font-bold">potongan 0%</mark>. Transfer bank dan COD langsung ke kamu.
            </p>
          </div>

          {/* Grounded shopfront visual stage (2nd on phone so it stays inside 390x844; right column spanning rows 1–2 on desktop) */}
          <div
            className="order-2 min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2"
            data-shop-open={shopOpen ? "true" : "false"}
          >
            <div className="relative overflow-hidden rounded-2xl bg-[#eef4fc] shadow-xl ring-1 ring-white/15">
              {/* Store fascia board above scalloped awning */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-(--home-awning) px-3.5 py-2.5 text-white transition-colors duration-200 sm:px-5 sm:py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-bold tracking-[-0.02em] text-white sm:text-xl">
                    {displayShop}
                  </p>
                  <p className="truncate text-xs font-medium text-white/90 [overflow-wrap:anywhere]">
                    {slug}.bukalaris.id
                  </p>
                </div>
                <button
                  type="button"
                  aria-pressed={shopOpen}
                  onClick={() => setShopOpen((prev) => !prev)}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold shadow-xs transition-colors duration-200 sm:min-h-11 sm:px-3.5 sm:text-sm [@media(scripting:none)]:hidden",
                    shopOpen
                      ? "bg-emerald-700 text-white hover:bg-emerald-800"
                      : "bg-white text-slate-900 hover:bg-slate-100",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2 rounded-full",
                      shopOpen ? "bg-emerald-300" : "bg-amber-500",
                    )}
                  />
                  <span>{shopOpen ? "Toko buka" : "Buka toko"}</span>
                </button>
              </div>

              {/* Scalloped shop awning */}
              <div aria-hidden="true" className="home-hero-awning transition-colors duration-200" />

              {/* Grounded scene: Rani behind oak counter + live compact storefront phone on right side */}
              <div className="relative overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP, grounded counter scene */}
                <img
                  src={homeHeroRani.src}
                  width={homeHeroRani.width}
                  height={homeHeroRani.height}
                  alt="Rani, pemilik toko online Bukalaris, berdiri siap melayani di balik meja kasir kayu bersama paket pengiriman"
                  className="block h-[13.5rem] w-full object-cover object-[28%_center] sm:h-[21rem] lg:h-[22.5rem]"
                />

                {/* Subtle warm lamp glow overlay when toggled open */}
                <div
                  aria-hidden="true"
                  className={cn(
                    "home-lamp-glow pointer-events-none absolute inset-0 transition-opacity duration-200",
                    shopOpen ? "opacity-100" : "opacity-0",
                  )}
                />

                {/* Live compact smartphone preview docked cleanly on the right counter zone */}
                <div className="absolute right-2.5 bottom-2.5 z-10 w-[8.75rem] sm:right-4 sm:bottom-3.5 sm:w-[11.75rem]">
                  <div
                    aria-label={`Pratinjau toko ${displayShop} di layar HP`}
                    className="overflow-hidden rounded-[1.15rem] border-[3px] border-[#1e293b] bg-white text-slate-900 shadow-lg sm:rounded-[1.35rem] sm:border-[4px]"
                  >
                    <div className="flex items-center justify-between bg-[#1e293b] px-2.5 py-0.5 text-xs font-medium text-slate-200">
                      <span>9:41</span>
                      <span>4G</span>
                    </div>

                    <div className="flex items-center justify-between gap-1 border-b border-slate-100 px-2 py-1">
                      <div className="flex min-w-0 items-center gap-1">
                        <span
                          aria-hidden="true"
                          className="grid size-4 shrink-0 place-items-center rounded bg-(--home-accent) text-xs font-bold text-white"
                        >
                          {shopInitial}
                        </span>
                        <span className="truncate text-xs font-bold text-slate-900">{displayShop}</span>
                      </div>
                      <MiniBagIcon className="size-3.5 shrink-0 text-slate-700" />
                    </div>

                    {shopOpen ? (
                      <p className="bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">
                        1 pesanan baru
                      </p>
                    ) : (
                      <div className="mx-1.5 mt-1.5 rounded-md bg-(--home-accent) px-2 py-1 text-white">
                        <p className="truncate text-xs font-semibold">{cat.promoLabel}</p>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 p-1.5 sm:p-2">
                      {cat.products.slice(0, 2).map((prod) => (
                        <div key={prod.title} className="grid min-w-0 gap-0.5">
                          <div className="overflow-hidden rounded-md bg-(--home-wall)">
                            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                            <img
                              src={prod.image.src}
                              width={prod.image.width}
                              height={prod.image.height}
                              alt={prod.alt}
                              className="aspect-square h-auto w-full object-cover"
                            />
                          </div>
                          <p className="truncate text-xs font-bold text-(--home-accent) tabular-nums">
                            {formatIdr(prod.priceIdr)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Combined input + non-WA primary CTA bar + 1-line cost note (3rd on phone, below headline on desktop) */}
          <div className="order-3 grid min-w-0 gap-2.5 lg:col-start-1 lg:row-start-2 lg:self-start">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white p-1.5 shadow-md">
              <label htmlFor="home-shop-name" className="sr-only">
                Nama toko
              </label>
              <input
                id="home-shop-name"
                type="text"
                value={rawName}
                maxLength={30}
                onChange={(e) => setRawName(e.target.value.slice(0, 30))}
                placeholder={`Nama tokomu (mis. ${cat.defaultShop})`}
                autoComplete="off"
                className="h-11 min-w-[9.5rem] flex-1 rounded-lg bg-transparent px-3 text-base text-slate-900 placeholder:text-slate-500 focus:outline-none"
              />
              <a
                href="#undangan"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "site-icon-host h-11 min-h-11 shrink-0 rounded-lg px-4 text-sm font-semibold sm:px-5",
                )}
              >
                Minta undangan
                <ArrowRightIcon className="size-4" />
              </a>
            </div>

            <p className="text-xs leading-relaxed text-(--shell-muted) sm:text-sm">
              Coba {PLAN_TRIAL_DAYS} hari · Mulai {formatIdr(STARTING_TERM.baseIdr)}/bln (belum PPN 11%) ·{" "}
              <a href={loginUrl} className="font-semibold text-white underline underline-offset-4 hover:text-(--shell-muted)">
                Masuk
              </a>
            </p>
          </div>

          {/* Category dock bar anchored at bottom of hero (4th on phone, full-width bottom dock on desktop) */}
          <div className="order-4 min-w-0 lg:col-span-2 lg:row-start-3 [@media(scripting:none)]:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/10 p-1.5 ring-1 ring-white/15">
              <div
                role="group"
                aria-label="Pilih kategori toko"
                className="grid flex-1 grid-cols-3 gap-1 sm:flex sm:flex-none sm:gap-1.5"
              >
                {HOME_CATEGORIES.map((c) => {
                  const selected = c.id === catId;
                  const CatIcon = CATEGORY_ICONS[c.id];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setCatId(c.id)}
                      className={cn(
                        "site-icon-host inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors duration-200 sm:min-h-11 sm:px-4 sm:text-sm",
                        selected
                          ? "bg-white text-(--site-deep) shadow-xs"
                          : "text-white/90 hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <CatIcon className="size-4" />
                      <span className="truncate">{c.label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="hidden pr-3 text-sm text-(--shell-muted) sm:block">
                Data contoh · {cat.label} ({shopOpen ? "Toko buka" : "Siap dibuka"})
              </p>
            </div>
          </div>

          <p aria-live="polite" className="sr-only">
            Kategori {cat.label} dipilih. Toko {shopOpen ? "buka dengan satu pesanan baru" : "siap dibuka"}.
          </p>
        </div>
      </section>

      {/* Section 2: 5-step COD Simulation on soft full-bleed blue tint band */}
      <section
        id="simulasi-cod"
        data-home-cat={catId}
        aria-labelledby="sim-cod-heading"
        className="w-full bg-(--site-tint) py-12 sm:py-16"
      >
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-5 px-4 sm:gap-6 sm:px-8">
          <div className="grid min-w-0 gap-1.5">
            <h2 id="sim-cod-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
              Lihat satu pesanan COD berjalan
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
              Tekan tiap tahap. HP pembeli dan layar penjual berubah bersama.
            </p>
          </div>

          <div
            role="group"
            aria-label="Tahap simulasi pesanan COD"
            className="flex flex-wrap gap-2 [@media(scripting:none)]:hidden"
          >
            {COD_STEPS.map((s, idx) => {
              const active = step === idx;
              const StepIcon = STEP_ICONS[idx] ?? StoreIcon;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={active ? "step" : undefined}
                  aria-pressed={active}
                  onClick={() => goStep(idx)}
                  className={cn(
                    "site-icon-host inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors duration-200 sm:px-3.5",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-white text-slate-900 hover:bg-(--accent)",
                  )}
                >
                  <StepIcon className="size-4" />
                  <span className="tabular-nums">{idx + 1}.</span>
                  <span>{s.short}</span>
                </button>
              );
            })}
          </div>

          <CodProgressRail activeIndex={step} />

          {/* Dual stage: Buyer Phone | Movement Bridge | Pure Software Seller Admin mockup */}
          <div className="grid min-w-0 grid-cols-1 items-center gap-4 lg:grid-cols-[minmax(0,20.5rem)_minmax(0,8.5rem)_minmax(0,1fr)]">
            {/* Buyer Smartphone Frame */}
            <article className="mx-auto flex w-full max-w-[20.5rem] min-w-0 flex-col overflow-hidden rounded-[1.75rem] border-[5px] border-[#1e293b] bg-white shadow-md lg:h-[25rem]">
              <div className="flex items-center justify-between bg-[#1e293b] px-4 py-1.5 text-xs font-medium text-slate-200">
                <span>9:41</span>
                <span aria-hidden="true" className="h-2 w-12 rounded-full bg-slate-700" />
                <span>COD</span>
              </div>

              <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-900">{displayShop}</p>
                  <p className="truncate text-xs text-primary">{slug}.bukalaris.id</p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-slate-600">Pembeli</span>
              </header>

              <div className="home-step-panel flex flex-1 flex-col justify-between gap-3 p-3.5 sm:p-4">
                {step === 0 && (
                  <>
                    <div className="grid gap-2.5">
                      <p className="text-xs font-bold text-slate-900">Ringkasan checkout</p>
                      <div className="flex min-w-0 items-center gap-2.5 rounded-xl bg-(--site-tint) p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={featured.image.src}
                          width={featured.image.width}
                          height={featured.image.height}
                          alt={featured.alt}
                          loading="lazy"
                          className="size-12 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-900">{featured.title}</p>
                          <p className="truncate text-xs text-slate-600">{featured.variant} · Bayar COD</p>
                          <p className="text-xs font-bold text-slate-900 tabular-nums">{formatIdr(orderSubtotal)}</p>
                        </div>
                      </div>
                      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 px-1 text-xs text-slate-600 tabular-nums">
                        <dt>Ongkir</dt>
                        <dd className="text-right">{formatIdr(cat.shippingExampleIdr)}</dd>
                        <dt>Biaya COD kurir</dt>
                        <dd className="text-right">{formatIdr(cat.codFeeExampleIdr)}</dd>
                        <dt className="border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                          Dibayar ke kurir
                        </dt>
                        <dd className="border-t border-slate-200 pt-1.5 text-right text-sm font-bold text-slate-900">
                          {formatIdr(codBill)}
                        </dd>
                      </dl>
                    </div>
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                      Status: Menunggu konfirmasi
                    </p>
                  </>
                )}

                {step === 1 && (
                  <>
                    <div className="grid gap-2.5">
                      <p className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-semibold text-(--accent-foreground)">
                        Status: Dikonfirmasi penjual
                      </p>
                      <div className="grid gap-1 rounded-xl bg-amber-50 p-3.5 text-amber-950">
                        <span className="text-xs font-medium text-amber-900">Siapkan uang tunai pas</span>
                        <span className="text-2xl font-bold tabular-nums">{formatIdr(codBill)}</span>
                        <span className="text-xs leading-relaxed text-amber-900">
                          Dibayar langsung ke kurir saat paket tiba.
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 px-1">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={featured.image.src}
                          width={featured.image.width}
                          height={featured.image.height}
                          alt={featured.alt}
                          loading="lazy"
                          className="size-11 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 text-xs">
                          <p className="truncate font-semibold text-slate-900">{featured.title}</p>
                          <p className="text-slate-600">Pesanan #104 · {featured.variant}</p>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600">Pembeli bisa cek status tanpa login.</p>
                  </>
                )}

                {step === 2 && (
                  <>
                    <div className="grid gap-2.5">
                      <p className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-semibold text-(--accent-foreground)">
                        Status: Sedang disiapkan
                      </p>
                      <div className="grid gap-1 rounded-xl bg-(--site-tint) p-3.5">
                        <span className="text-xs text-slate-600">Nomor resi</span>
                        <span className="text-lg font-bold tracking-[-0.02em] text-slate-900">CONTOH-8421</span>
                        <span className="text-xs text-slate-600">Pakai nomor ini untuk melacak paket.</span>
                      </div>
                      <div className="flex items-center gap-2.5 border-t border-slate-100 pt-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={featured.image.src}
                          width={featured.image.width}
                          height={featured.image.height}
                          alt={featured.alt}
                          loading="lazy"
                          className="size-11 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 text-xs">
                          <p className="truncate font-semibold text-slate-900">{featured.title}</p>
                          <p className="font-semibold text-slate-700 tabular-nums">{formatIdr(codBill)}</p>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600">Dikirim lewat akun Mengantar {displayShop}.</p>
                  </>
                )}

                {step === 3 && (
                  <>
                    <div className="flex flex-1 flex-col justify-between gap-2">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1 rounded-xl bg-(--site-tint) px-2 pt-3">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={homeCourier.src}
                          width={homeCourier.width}
                          height={homeCourier.height}
                          alt="Dito, kurir, menyerahkan paket kardus polos"
                          loading="lazy"
                          className="mx-auto h-32 w-auto object-contain object-bottom"
                        />
                        <span
                          aria-hidden="true"
                          className="mb-10 rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-white"
                        >
                          COD
                        </span>
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={homeBuyer.src}
                          width={homeBuyer.width}
                          height={homeBuyer.height}
                          alt="Sinta, pembeli, menerima paket pesanan"
                          loading="lazy"
                          className="mx-auto h-32 w-auto object-contain object-bottom"
                        />
                      </div>
                      <p className="text-xs text-slate-700">Kurir sampai di rumah Sinta.</p>
                    </div>
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 tabular-nums">
                      Dalam pengantaran · Siapkan {formatIdr(codBill)}
                    </p>
                  </>
                )}

                {step === 4 && (
                  <>
                    <div className="grid gap-2.5">
                      <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800">
                        <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-emerald-700 text-xs font-bold text-white">
                          ✓
                        </span>
                        <span className="text-xs font-bold">Status: Pesanan selesai</span>
                      </div>
                      <div className="flex items-center gap-2.5 rounded-xl bg-(--site-tint) p-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={featured.image.src}
                          width={featured.image.width}
                          height={featured.image.height}
                          alt={featured.alt}
                          loading="lazy"
                          className="size-11 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 text-xs">
                          <p className="truncate font-bold text-slate-900">{featured.title}</p>
                          <p className="text-slate-600">Diterima oleh Sinta</p>
                          <p className="font-bold text-slate-900 tabular-nums">{formatIdr(codBill)}</p>
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600">Sinta membayar tunai ke kurir.</p>
                    </div>
                    <p className="text-xs text-slate-600">Riwayat pesanan tetap bisa dibuka di sini.</p>
                  </>
                )}
              </div>
            </article>

            {/* Movement bridge */}
            <div className="site-flow-host flex flex-row items-center justify-center gap-2 lg:flex-col lg:text-center">
              <MoveArrow dir={activeStep.moveDir} stepKey={step} active={hasStepped} />
              <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-xs sm:text-sm">
                {activeStep.moveLabel}
              </span>
            </div>

            {/* Pure authentic Seller Admin /seller/orders mockup (no nested character cutout boxes) */}
            <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-slate-900/6 lg:h-[25rem]">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-(--shell) px-4 py-2.5 text-white">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 text-sm font-bold tracking-[-0.02em]">Bukalaris Seller</span>
                  <span className="hidden text-sm text-white/60 sm:inline">·</span>
                  <span className="truncate text-sm font-medium text-white/95">{displayShop} · Pemilik</span>
                </div>
                <span className="text-sm font-medium text-white/90 max-sm:hidden">Pesanan</span>
              </div>

              <div
                aria-hidden="true"
                className="flex flex-wrap items-center gap-1 border-b border-border bg-slate-50 px-3 py-2 text-xs sm:text-sm"
              >
                {[
                  { label: "Perlu konfirmasi", active: step === 0, count: step === 0 ? "1" : "0" },
                  { label: "Perlu dikirim", active: step === 1 || step === 2, count: step === 1 || step === 2 ? "1" : "0" },
                  { label: "Dikirim", active: step === 3, count: step === 3 ? "1" : "0" },
                  { label: "Selesai", active: step === 4, count: step === 4 ? "1" : "0" },
                ].map((tab) => (
                  <span
                    key={tab.label}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium whitespace-nowrap sm:px-2.5",
                      tab.active ? "bg-white font-semibold text-slate-900 shadow-2xs" : "text-muted-foreground",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className={cn("tabular-nums", tab.active ? "text-primary" : "text-slate-400")}>
                      {tab.count}
                    </span>
                  </span>
                ))}
              </div>

              <div className="home-step-panel flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                {step === 0 && (
                  <>
                    <div className="grid gap-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3.5">
                        <div className="flex min-w-0 items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                          <img
                            src={featured.image.src}
                            width={featured.image.width}
                            height={featured.image.height}
                            alt={featured.alt}
                            loading="lazy"
                            className="size-12 shrink-0 rounded-lg object-cover"
                          />
                          <div className="min-w-0 text-sm">
                            <p className="truncate font-bold text-slate-900">#104 {featured.title}</p>
                            <p className="text-muted-foreground">Sinta · Sumur Bandung, Bandung</p>
                          </div>
                        </div>
                        <div className="grid gap-0.5 text-sm tabular-nums sm:justify-items-end sm:text-right">
                          <span className="font-bold text-slate-900">{formatIdr(codBill)}</span>
                          <span className="text-muted-foreground">COD · bayar saat terima</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-900">
                          <span aria-hidden="true" className="size-2 rounded-full bg-amber-500" />
                          Menunggu konfirmasi
                        </span>
                        <button
                          type="button"
                          onClick={() => goStep(1)}
                          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-(--primary-hover) [@media(scripting:none)]:hidden"
                        >
                          Konfirmasi
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-border pt-3.5 text-sm leading-relaxed text-muted-foreground">
                      <p className="font-semibold text-slate-900">Antrean konfirmasi COD</p>
                      <p className="mt-0.5">
                        Tanya pembelinya dulu sebelum memanggil kurir, agar risiko paket kembali lebih terkendali.
                      </p>
                    </div>
                  </>
                )}

                {step === 1 && (
                  <>
                    <div className="grid gap-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3.5">
                        <div className="flex min-w-0 items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                          <img
                            src={featured.image.src}
                            width={featured.image.width}
                            height={featured.image.height}
                            alt={featured.alt}
                            loading="lazy"
                            className="size-12 shrink-0 rounded-lg object-cover"
                          />
                          <div className="min-w-0 text-sm">
                            <p className="truncate font-bold text-slate-900">#104 {featured.title}</p>
                            <p className="text-muted-foreground">Sinta · Sumur Bandung, Bandung</p>
                          </div>
                        </div>
                        <div className="grid gap-0.5 text-sm tabular-nums sm:justify-items-end sm:text-right">
                          <span className="font-bold text-slate-900">{formatIdr(codBill)}</span>
                          <span className="text-muted-foreground">COD · bayar saat terima</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-2 rounded-full bg-(--accent) px-3 py-1 text-sm font-semibold text-primary">
                          <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                          Baru
                        </span>
                        <button
                          type="button"
                          onClick={() => goStep(2)}
                          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-(--primary-hover) [@media(scripting:none)]:hidden"
                        >
                          Proses
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-border pt-3.5 text-sm text-muted-foreground">
                      <p className="font-semibold text-slate-900">Siap dikirim lewat akun Mengantar {displayShop}</p>
                      <p className="mt-0.5">Pembeli sudah oke lewat WhatsApp. Sekarang barangnya bisa disiapkan.</p>
                    </div>
                  </>
                )}

                {step === 2 && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2.5">
                    <ThermalPrinterWithLabel shopName={displayShop} itemTitle={featured.title} codTotal={codBill} />
                    <p className="text-center text-sm text-muted-foreground">Tempel di paket, lalu serahkan ke kurir.</p>
                  </div>
                )}

                {step === 3 && (
                  <>
                    <div className="grid gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                        <span className="inline-flex items-center gap-2 rounded-full bg-purple-50 px-3 py-1 text-sm font-semibold text-purple-900">
                          <span aria-hidden="true" className="size-2 rounded-full bg-purple-600" />
                          Dikirim · 1 jam di jalan
                        </span>
                        <span className="text-sm font-semibold text-muted-foreground">
                          #104 · {featured.variant}
                        </span>
                      </div>

                      <ol className="grid gap-2.5 border-l-2 border-primary/30 pl-4 text-sm">
                        <li className="font-semibold text-slate-900">Kurir menuju alamat Sinta di Bandung</li>
                        <li className="text-muted-foreground">Paket dijemput dari {displayShop}</li>
                        <li className="text-muted-foreground">Label resi CONTOH-8421 terbit</li>
                      </ol>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-3.5 text-sm">
                      <span className="text-muted-foreground">Tagihan COD saat tiba</span>
                      <span className="font-bold text-slate-900 tabular-nums">{formatIdr(codBill)}</span>
                    </div>
                  </>
                )}

                {step === 4 && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                      <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-800">
                        <span aria-hidden="true" className="size-2 rounded-full bg-emerald-600" />
                        Selesai
                      </span>
                      <span className="text-sm font-semibold text-muted-foreground">
                        #104 · COD · bayar saat terima
                      </span>
                    </div>

                    <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-sm tabular-nums">
                      <dt className="text-muted-foreground">Harga barang</dt>
                      <dd className="text-right font-semibold text-slate-900">{formatIdr(orderSubtotal)}</dd>
                      <dt className="text-muted-foreground">Ongkir &amp; biaya COD kurir</dt>
                      <dd className="text-right text-muted-foreground">
                        {formatIdr(cat.shippingExampleIdr + cat.codFeeExampleIdr)}
                      </dd>
                      <dt className="border-t border-border pt-2 text-base font-bold text-slate-900">
                        Potongan Bukalaris
                      </dt>
                      <dd className="border-t border-border pt-2 text-right text-base font-bold text-(--success)">
                        Rp0 (0%)
                      </dd>
                    </dl>

                    <p className="border-t border-border pt-3 text-sm text-muted-foreground">
                      Uang COD masuk ke akun Mengantar milikmu. Biaya kurir ikut layanan yang kamu pilih.
                    </p>
                  </>
                )}
              </div>
            </article>
          </div>

          {/* Stepper controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p aria-live="polite" className="text-sm font-medium text-slate-900">
              <span className="font-semibold text-primary">Tahap {step + 1}/5:</span> {activeStep.caption}
            </p>
            <div className="flex flex-wrap items-center gap-2 [@media(scripting:none)]:hidden">
              <button
                type="button"
                disabled={step === 0}
                onClick={() => goStep(Math.max(0, step - 1))}
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "min-h-11 bg-white px-4 text-sm font-semibold disabled:opacity-45",
                )}
              >
                Sebelumnya
              </button>
              <button
                type="button"
                onClick={() => goStep(step === COD_STEPS.length - 1 ? 0 : step + 1)}
                className={cn(
                  buttonVariants({ variant: "default" }),
                  "site-icon-host min-h-11 px-5 text-sm font-semibold",
                )}
              >
                {step === COD_STEPS.length - 1 ? "Ulangi simulasi" : "Tahap berikutnya"}
                <ArrowRightIcon className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Server-rendered direct-money flow + fit strip on pure white */}
      {moneySection}

      {/* Section 4: Three faithful miniature themes on soft full-bleed blue tint band */}
      <section
        id="tiga-tema"
        data-home-cat={catId}
        aria-labelledby="themes-heading"
        className="w-full bg-(--site-tint) py-12 sm:py-16"
      >
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-5 px-4 sm:gap-6 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid min-w-0 gap-1.5">
              <h2 id="themes-heading" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
                Tiga tema siap pakai di tokomu
              </h2>
              <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
                Ganti temanya dan lihat {displayShop} berubah.
              </p>
            </div>

            <div
              role="group"
              aria-label="Pilih tema toko"
              className="flex flex-wrap gap-2 [@media(scripting:none)]:hidden"
            >
              {HOME_THEMES.map((t) => {
                const selected = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setTheme(t.id)}
                    className={cn(
                      "site-icon-host inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-semibold transition-colors duration-200",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-white text-slate-900 hover:bg-(--accent)",
                    )}
                  >
                    <LayoutGridIcon className="size-4" />
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>

          <p aria-live="polite" className="sr-only">
            Tema {activeTheme.name} aktif: {activeTheme.desc}
          </p>

          {/* Miniature browser frame */}
          <div className="home-theme-stage overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-slate-900/6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-100 px-4 py-2.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden="true" className="flex gap-1.5">
                  <span className="size-2.5 rounded-full bg-slate-300" />
                  <span className="size-2.5 rounded-full bg-slate-300" />
                  <span className="size-2.5 rounded-full bg-slate-300" />
                </span>
                <span className="truncate text-sm font-semibold text-primary [overflow-wrap:anywhere]">
                  {slug}.bukalaris.id
                </span>
              </div>
              <span className="text-xs font-medium text-muted-foreground sm:text-sm">
                {activeTheme.name} · {activeTheme.desc}
              </span>
            </div>

            <div className="overflow-hidden md:h-[29.5rem]">
              {/* Theme 1: Etalase */}
              {theme === "etalase" && (
                <div className="flex h-full flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="grid size-7 shrink-0 place-items-center rounded-lg bg-(--home-accent) text-sm font-bold text-white"
                        >
                          {shopInitial}
                        </span>
                        <span className="truncate text-base font-bold text-slate-900">{displayShop}</span>
                      </div>
                      <nav aria-hidden="true" className="hidden items-center gap-4 text-sm md:flex">
                        <span className="border-b-2 border-(--home-accent) pb-0.5 font-semibold text-slate-900">
                          Beranda
                        </span>
                        <span className="text-slate-600">Koleksi</span>
                        <span className="text-slate-600">Promo</span>
                      </nav>
                    </div>
                    <div className="flex items-center gap-2.5 text-slate-600">
                      <span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-sm sm:inline-flex">
                        <MiniSearchIcon className="size-4" />
                        Cari produk
                      </span>
                      <MiniBagIcon className="size-5 text-slate-900" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 items-center gap-3 bg-white px-4 pt-4 pb-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6">
                    <div className="grid gap-1.5">
                      <h3 className="text-lg font-bold tracking-[-0.02em] text-slate-900 sm:text-2xl">
                        Promo {displayShop}
                      </h3>
                      <p className="max-w-md text-sm leading-relaxed text-slate-600">{cat.promoSub}</p>
                      <span className="mt-1 inline-flex w-fit items-center rounded-lg bg-(--home-accent) px-3.5 py-1.5 text-sm font-semibold text-white">
                        Lihat semua produk
                      </span>
                    </div>
                    <div className="hidden overflow-hidden rounded-xl sm:block">
                      {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                      <img
                        src={cat.products[1].image.src}
                        width={cat.products[1].image.width}
                        height={cat.products[1].image.height}
                        alt={cat.products[1].alt}
                        loading="lazy"
                        className="size-28 object-cover"
                      />
                    </div>
                  </div>

                  <div className="border-y border-slate-100 bg-slate-50/70 px-4 py-2 text-sm font-medium text-slate-800 sm:px-6">
                    Voucher toko: <strong className="font-bold text-slate-900">{cat.promoLabel}</strong>
                  </div>

                  <div className="grid flex-1 content-start gap-3 px-4 py-4 sm:px-6">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-base font-bold text-slate-900">Pilihan hari ini</span>
                      <span className="text-sm font-medium text-slate-600">Lihat semua</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                      {cat.products.map((prod) => (
                        <div key={prod.title} className="flex min-w-0 items-center gap-3">
                          <div className="size-16 shrink-0 overflow-hidden rounded-xl sm:size-20">
                            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                            <img
                              src={prod.image.src}
                              width={prod.image.width}
                              height={prod.image.height}
                              alt={prod.alt}
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 text-sm">
                            <p className="line-clamp-2 font-semibold text-slate-900">{prod.title}</p>
                            <p className="text-xs text-slate-600 sm:text-sm">{prod.variant}</p>
                            <p className="mt-0.5 font-bold text-(--home-accent) tabular-nums">{formatIdr(prod.priceIdr)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Theme 2: Minimalis */}
              {theme === "minimalis" && (
                <div className="flex h-full flex-col">
                  <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 px-4 pt-3 pb-1.5 sm:px-6">
                    <span aria-hidden="true" />
                    <p className="flex min-w-0 items-center justify-center gap-2 text-base font-bold text-slate-900">
                      <span aria-hidden="true" className="size-3 shrink-0 rounded-full bg-(--home-accent)" />
                      <span className="truncate">{displayShop}</span>
                    </p>
                    <div className="flex items-center gap-3 text-slate-800">
                      <MiniSearchIcon className="size-4" />
                      <MiniBagIcon className="size-4" />
                    </div>
                  </div>
                  <nav
                    aria-hidden="true"
                    className="flex items-center justify-center gap-5 border-b border-slate-100 pb-2.5 text-sm"
                  >
                    <span className="border-b border-slate-900 pb-0.5 font-medium text-slate-900">Beranda</span>
                    <span className="text-slate-600">Koleksi</span>
                    <span className="text-slate-600">Promo</span>
                  </nav>

                  <div className="relative grid min-h-[10.5rem] items-center overflow-hidden bg-(--home-wall) px-4 py-4 sm:px-8">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP editorial backdrop */}
                    <img
                      src={cat.products[1].image.src}
                      width={cat.products[1].image.width}
                      height={cat.products[1].image.height}
                      alt={cat.products[1].alt}
                      loading="lazy"
                      className="pointer-events-none absolute top-0 right-4 hidden h-full w-48 object-cover sm:block md:right-12"
                    />
                    <div className="relative z-10 max-w-xs rounded-md bg-white px-5 py-3.5 shadow-sm">
                      <h3 className="text-lg font-normal tracking-[-0.02em] text-slate-900 sm:text-xl">
                        Promo {displayShop}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        {cat.promoLabel}. {cat.promoSub}
                      </p>
                      <span className="mt-2.5 inline-flex items-center rounded-sm bg-(--home-accent) px-4 py-1.5 text-sm font-medium text-white">
                        Lihat koleksi
                      </span>
                    </div>
                  </div>

                  <div className="grid flex-1 content-start gap-3 px-4 py-4 sm:px-8">
                    <p className="text-base font-medium text-slate-900">Koleksi</p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-6">
                      {cat.products.map((prod) => (
                        <div key={prod.title} className="flex min-w-0 items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
                          <div className="size-16 shrink-0 overflow-hidden sm:size-28">
                            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                            <img
                              src={prod.image.src}
                              width={prod.image.width}
                              height={prod.image.height}
                              alt={prod.alt}
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 text-sm">
                            <p className="truncate font-normal text-slate-900">{prod.title}</p>
                            <p className="font-semibold text-slate-900 tabular-nums">{formatIdr(prod.priceIdr)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Theme 3: Galeri */}
              {theme === "galeri" && (
                <div className="flex h-full flex-col">
                  <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 shrink-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-slate-900 text-sm font-bold text-slate-900"
                      >
                        {shopInitial}
                      </span>
                      <span className="max-w-[9rem] truncate text-base font-bold text-slate-900 sm:max-w-none">
                        {displayShop}
                      </span>
                    </div>
                    <div className="hidden flex-1 items-center gap-2 rounded-full bg-slate-100 px-4 py-1.5 text-sm text-slate-500 sm:flex">
                      <MiniSearchIcon className="size-4" />
                      <span>Cari produk di {displayShop}</span>
                    </div>
                    <MiniBagIcon className="ml-auto size-5 shrink-0 text-slate-900 sm:ml-0" />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 px-4 pt-3.5 pb-3 sm:px-6">
                    <span className="rounded-full bg-slate-900 px-3.5 py-1 text-xs font-semibold text-white sm:text-sm">
                      Semua
                    </span>
                    {cat.filterChips.map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full bg-slate-100 px-3.5 py-1 text-xs font-medium text-slate-700 sm:text-sm"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>

                  <div className="grid flex-1 grid-cols-3 gap-2.5 px-4 pb-4 sm:gap-3 sm:px-6">
                    {cat.products.map((prod) => (
                      <figure key={prod.title} className="grid min-w-0 content-start gap-1.5">
                        <div className="overflow-hidden rounded-xl bg-(--home-wall)">
                          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                          <img
                            src={prod.image.src}
                            width={prod.image.width}
                            height={prod.image.height}
                            alt={prod.alt}
                            loading="lazy"
                            className="aspect-square w-full object-cover sm:h-64 sm:aspect-auto"
                          />
                        </div>
                        <figcaption className="min-w-0 text-xs sm:text-sm">
                          <span className="block truncate font-normal text-slate-800">{prod.title}</span>
                          <span className="block font-bold text-slate-900 tabular-nums">{formatIdr(prod.priceIdr)}</span>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <p className="text-xs text-muted-foreground sm:text-sm">
            Contoh tampilan toko. Semua tema sudah termasuk di paket yang sama dan otomatis menyesuaikan layar HP.
          </p>
        </div>
      </section>

      {/* Section 5: Server-rendered pricing + FAQ on pure white */}
      {priceSection}

      {/* Section 6: Unified deep brand-blue closing band receiving typed shopName */}
      <HomeClosingSection shopName={rawName} />
    </>
  );
}
