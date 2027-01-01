"use client";

import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";
import { type ReactNode, useState } from "react";
import {
  buildInviteWhatsappHref,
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
import homeOwner from "./home-owner.webp";
import {
  ArrowRightIcon,
  ChatIcon,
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
import { formatIdr, PLAN_TRIAL_DAYS } from "./plan";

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

/** Directional animated bridge arrow between buyer phone and Seller Admin; re-plays one-shot on each step change. */
function MoveArrow({ dir, stepKey }: { dir: "left" | "right"; stepKey: number }) {
  return (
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
  );
}

/** Compact visual COD journey track above the dual simulation stage, showing the active actor/channel. */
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
    <div aria-hidden="true" className="hidden rounded-xl bg-white/90 px-4 py-3 shadow-2xs md:block">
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
          className="transition-all duration-300"
        />
        {stops.map((st, idx) => {
          const passed = idx <= activeIndex;
          const isCurrent = idx === activeIndex;
          return (
            <g key={st.x}>
              <circle
                cx={st.x}
                cy="14"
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
      <div className="mt-0.5 grid grid-cols-5 text-center text-xs font-medium">
        {stops.map((st, idx) => (
          <span
            key={st.actor}
            className={cn(
              idx === activeIndex ? "font-bold text-primary" : idx < activeIndex ? "text-foreground" : "text-muted-foreground",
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
          fontSize="11"
          fontWeight="700"
          letterSpacing="1"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          RESI CONTOH-8421
        </text>

        <line x1="14" y1="112" x2="286" y2="112" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="3 3" />

        <text x="14" y="131" fill="#64748b" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, monospace">
          PENGIRIM
        </text>
        <text x="82" y="131" fill="#0f172a" fontSize="10.5" fontWeight="700" fontFamily="ui-monospace, SFMono-Regular, monospace">
          {shopName.slice(0, 26)}
        </text>

        <text x="14" y="149" fill="#64748b" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, monospace">
          PENERIMA
        </text>
        <text x="82" y="149" fill="#0f172a" fontSize="10.5" fontWeight="700" fontFamily="ui-monospace, SFMono-Regular, monospace">
          Sinta · Bandung
        </text>

        <text x="14" y="167" fill="#64748b" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, monospace">
          PAKET
        </text>
        <text x="82" y="167" fill="#334155" fontSize="10" fontFamily="ui-monospace, SFMono-Regular, monospace">
          {itemTitle.slice(0, 28)} x1
        </text>
      </svg>
    </div>
  );
}

export function HomePlayground({
  loginUrl,
  moneySection,
}: {
  loginUrl: string;
  moneySection: ReactNode;
}) {
  const [rawName, setRawName] = useState("");
  const [catId, setCatId] = useState<HomeCategoryId>("fashion");
  const [shopOpen, setShopOpen] = useState(false);
  const [step, setStep] = useState<number>(0);
  const [theme, setTheme] = useState<HomeThemeId>("etalase");

  const cat = HOME_CATEGORIES.find((c) => c.id === catId) ?? HOME_CATEGORIES[0]!;
  const typedName = sanitizeShopName(rawName);
  const displayShop = typedName || cat.defaultShop;
  const slug = typedName ? toShopSlug(typedName) : toShopSlug(cat.defaultShop);
  const inviteHref = buildInviteWhatsappHref(rawName);

  const featured = cat.products[0];
  const orderSubtotal = featured.priceIdr;
  const orderTotal = orderSubtotal + cat.shippingExampleIdr;
  const codBill = orderTotal + cat.codFeeExampleIdr;
  const activeStep = COD_STEPS[step] ?? COD_STEPS[0]!;
  const activeTheme = HOME_THEMES.find((t) => t.id === theme) ?? HOME_THEMES[0]!;
  const shopInitial = (displayShop.trim()[0] ?? "B").toUpperCase();

  return (
    <>
      {/* Section 1: Hero */}
      <section
        id="beranda"
        data-home-cat={catId}
        className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-6 px-4 pt-5 pb-7 sm:px-8 sm:pt-8 sm:pb-12 lg:grid-cols-[minmax(0,4.8fr)_minmax(0,7.2fr)] lg:gap-10"
      >
        {/* Left column: tight, balanced copy + shop simulator controls + grounded 3-fact bar */}
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid gap-2">
            <h1 className="text-[2rem] leading-[1.08] font-bold tracking-tight text-balance sm:text-[2.75rem] lg:text-[3rem]">
              Buka toko langsung laris
            </h1>
            <p className="max-w-prose text-base leading-relaxed text-pretty text-muted-foreground">
              Ketik nama tokomu, pilih jualannya, lalu tekan papan &quot;Buka toko&quot; untuk melihat etalase hidup.
            </p>
          </div>

          <div className="grid gap-2 rounded-2xl bg-white p-4 shadow-xs sm:p-5">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Label htmlFor="home-shop-name" className="text-sm font-semibold text-foreground">
                  Nama toko
                </Label>
                <span className="text-xs text-muted-foreground">Contoh alamat</span>
              </div>
              <Input
                id="home-shop-name"
                type="text"
                value={rawName}
                maxLength={30}
                onChange={(e) => setRawName(e.target.value.slice(0, 30))}
                placeholder={`Misal: ${cat.defaultShop}`}
                autoComplete="off"
                className="h-11 bg-white text-base"
              />
              <p className="truncate rounded-lg bg-(--accent)/65 px-3 py-1.5 text-sm font-semibold text-primary">
                {slug}.bukalaris.id
              </p>
            </div>

            <div
              role="group"
              aria-label="Pilih kategori toko"
              className="flex flex-wrap gap-1.5 pt-1 sm:gap-2 [@media(scripting:none)]:hidden"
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
                      "site-icon-host inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors sm:px-3.5 sm:text-sm",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-white text-foreground hover:bg-(--accent)",
                    )}
                  >
                    <CatIcon className="size-3.5 sm:size-4" />
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p aria-live="polite" className="sr-only">
            Kategori {cat.label} dipilih. Toko {shopOpen ? "buka dengan satu pesanan baru" : "siap dibuka"}.
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a
              href={inviteHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ size: "lg" }),
                "site-icon-host h-auto min-h-11 w-full px-4 py-2.5 text-center text-sm font-semibold whitespace-normal sm:w-auto sm:px-5 sm:text-base",
              )}
            >
              <ChatIcon className="size-4" />
              Minta undangan lewat WhatsApp
              <ArrowRightIcon className="size-4" />
            </a>
            <a
              href={loginUrl}
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4 hover:text-(--primary-hover)"
            >
              Sudah punya akun? Masuk
            </a>
          </div>

          {/* Grounded real-fact bar anchoring the left column */}
          <dl className="grid grid-cols-3 gap-2 border-t border-border/90 pt-3.5 text-xs sm:text-sm">
            <div className="grid gap-0.5">
              <dt className="font-bold text-foreground">Potongan 0%</dt>
              <dd className="text-muted-foreground">Uang ke kamu</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="font-bold text-foreground">Coba {PLAN_TRIAL_DAYS} hari</dt>
              <dd className="text-muted-foreground">Semua fitur</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="font-bold text-foreground">Transfer &amp; COD</dt>
              <dd className="text-muted-foreground">Akun sendiri</dd>
            </div>
          </dl>
        </div>

        {/* Right column: Uncluttered shopfront stage where Rani stands unobstructed beside the live storefront phone */}
        <div
          className="relative min-w-0 overflow-hidden rounded-[1.5rem] bg-(--home-wall) shadow-lg"
          data-shop-open={shopOpen ? "true" : "false"}
        >
          {/* Fascia sign board above the awning */}
          <div className="relative bg-(--home-awning) px-4 pt-3.5 pb-2.5 text-center text-white transition-colors duration-200 sm:px-6 sm:pt-4 sm:pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/95 sm:text-sm">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 rounded-full transition-colors",
                    shopOpen ? "bg-emerald-300" : "bg-white/60",
                  )}
                />
                {cat.label} · {shopOpen ? "Toko buka" : "Siap dibuka"}
              </span>
              <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-semibold text-slate-900 sm:text-sm">
                Data contoh
              </span>
            </div>
            <div className="mx-auto max-w-md rounded-xl bg-white px-4 py-2 shadow-sm">
              <p className="truncate text-lg font-bold tracking-tight text-slate-900 sm:text-2xl">
                {displayShop}
              </p>
              <p className="truncate text-xs font-semibold text-(--home-accent) sm:text-sm">
                {slug}.bukalaris.id
              </p>
            </div>
          </div>

          {/* Signature scalloped Bukalaris awning */}
          <div aria-hidden="true" className="home-hero-awning transition-colors duration-200" />

          {/* Shop interior room: uncluttered, Rani fully visible (never sliced by a counter), compact on phones */}
          <div className="relative grid grid-cols-1 gap-3 px-3.5 pt-3 pb-0 sm:grid-cols-[minmax(0,1fr)_14.25rem] sm:items-end sm:gap-4 sm:px-5 sm:pt-4">
            {/* Warm lamp glow when toggled open */}
            <div
              aria-hidden="true"
              className={cn(
                "home-lamp-glow pointer-events-none absolute inset-0 transition-opacity duration-300",
                shopOpen ? "opacity-100" : "opacity-0",
              )}
            />

            {/* Two clean pendant lights sitting cleanly in the ceiling zone above the sign and shelf */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-0 hidden justify-start gap-28 pl-16 sm:flex"
            >
              {[0, 1].map((lampIdx) => (
                <div key={lampIdx} className="flex flex-col items-center">
                  <span className="block h-1.5 w-0.5 bg-slate-500/65" />
                  <span className="block h-2 w-5 rounded-t-full bg-slate-700" />
                  <span
                    className={cn(
                      "block size-2.5 -mt-0.5 rounded-full transition-colors duration-200",
                      shopOpen
                        ? "bg-amber-300 shadow-[0_6px_18px_rgba(251,191,36,0.95)]"
                        : "bg-slate-200",
                    )}
                  />
                </div>
              ))}
            </div>

            {/* Shopkeeper & hanging interactive sign column */}
            <div className="relative z-10 flex min-w-0 flex-col justify-between gap-2.5 sm:pt-7">
              {/* Top row: hanging sign toggle + subtle open-status spark (and desktop shelf) */}
              <div className="flex flex-wrap items-center justify-between gap-2 sm:items-start">
                <button
                  type="button"
                  aria-pressed={shopOpen}
                  onClick={() => setShopOpen((prev) => !prev)}
                  className={cn(
                    "site-icon-host relative inline-flex min-h-11 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-bold shadow-md transition-colors [@media(scripting:none)]:hidden",
                    shopOpen
                      ? "home-sign-swing bg-emerald-700 text-white hover:bg-emerald-800"
                      : "bg-amber-900 text-amber-50 hover:bg-amber-950",
                  )}
                >
                  <span aria-hidden="true" className="hidden sm:block sm:absolute sm:-top-3 sm:left-1/2 sm:h-3 sm:w-0.5 sm:-translate-x-1/2 sm:bg-slate-700/75" />
                  <span
                    aria-hidden="true"
                    className={cn("size-2.5 rounded-full", shopOpen ? "bg-emerald-200" : "bg-amber-300")}
                  />
                  <span className="whitespace-nowrap">{shopOpen ? "Toko buka" : "Buka toko"}</span>
                </button>

                {/* Desktop wall shelf with 3 product thumbnails (hidden on small phones to keep hero tight) */}
                <div className="hidden min-w-0 flex-1 flex-col gap-1 sm:flex">
                  <div className="grid grid-cols-3 gap-1.5">
                    {cat.products.map((prod) => (
                      <div
                        key={prod.title}
                        className="overflow-hidden rounded-lg bg-white/90 p-0.5 shadow-2xs"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={prod.image.src}
                          width={prod.image.width}
                          height={prod.image.height}
                          alt={prod.alt}
                          className="aspect-square h-auto w-full rounded-md object-cover"
                        />
                      </div>
                    ))}
                  </div>
                  <div aria-hidden="true" className="h-1.5 w-full rounded-full bg-amber-800/65" />
                </div>
              </div>

              {/* Rani standing unobstructed — cleanly grounded on the bottom frame, never cut by a counter */}
              <div className="relative flex items-end justify-between gap-2 sm:justify-center">
                {/* Mobile-only compact status bubble beside Rani */}
                <div className="grid gap-1 pb-3 sm:hidden">
                  <span className="text-xs font-bold text-slate-900">
                    {shopOpen ? "Etalase aktif" : "Tekan papan untuk buka"}
                  </span>
                  <span className="text-xs leading-snug text-slate-600">
                    {shopOpen ? "1 pesanan contoh masuk di HP." : "Rani siap menerima pesanan."}
                  </span>
                </div>

                {/* Shop-open celebratory SVG sparkle behind Rani on desktop */}
                {shopOpen && (
                  <svg
                    key="spark"
                    viewBox="0 0 64 64"
                    aria-hidden="true"
                    className="home-open-spark pointer-events-none absolute top-1 right-2 hidden size-10 text-amber-500 sm:block"
                  >
                    <path
                      d="M32 6v10M32 48v10M6 32h10M48 32h10M14 14l7 7M43 43l7 7M50 14l-7 7M21 43l-7 7"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </svg>
                )}

                {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP cutout */}
                <img
                  src={homeOwner.src}
                  width={homeOwner.width}
                  height={homeOwner.height}
                  alt="Rani, pemilik toko online Bukalaris, menyambut pembeli dengan ramah"
                  className="relative z-10 block h-32 w-auto shrink-0 object-contain object-bottom sm:h-56"
                />
              </div>
            </div>

            {/* Right side: Realistic smartphone preview displaying live storefront */}
            <div className="relative z-20 mx-auto w-full max-w-[16rem] pb-3.5 sm:mx-0 sm:max-w-[14.25rem] sm:pb-5">
              <div
                aria-label={`Pratinjau toko ${displayShop} di layar HP`}
                className="overflow-hidden rounded-[1.5rem] border-[5px] border-[#1e293b] bg-white shadow-xl"
              >
                <div className="flex items-center justify-between bg-[#1e293b] px-3 py-1 text-[11px] font-medium text-slate-200">
                  <span>9:41</span>
                  <span aria-hidden="true" className="h-2 w-10 rounded-full bg-slate-700" />
                  <span>4G</span>
                </div>

                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-2.5 py-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="grid size-5 shrink-0 place-items-center rounded-md bg-(--home-accent) text-[11px] font-bold text-white"
                    >
                      {shopInitial}
                    </span>
                    <span className="truncate text-xs font-bold text-slate-900">
                      {displayShop}
                    </span>
                  </div>
                  <div className="relative shrink-0 text-slate-700">
                    <MiniBagIcon className="size-4" />
                    {shopOpen && (
                      <span className="home-open-spark absolute -top-1.5 -right-1.5 grid size-3.5 place-items-center rounded-full bg-rose-600 text-[9px] font-bold text-white tabular-nums">
                        1
                      </span>
                    )}
                  </div>
                </div>

                {shopOpen && (
                  <p className="home-open-spark bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                    Toko buka · 1 pesanan baru
                  </p>
                )}

                <div className="mx-2 mt-2 rounded-lg bg-(--home-accent) px-2.5 py-1.5 text-white">
                  <p className="text-xs leading-tight font-bold">
                    {cat.promoLabel}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 p-2 pb-2.5">
                  {cat.products.slice(0, 2).map((prod) => (
                    <div key={prod.title} className="grid min-w-0 gap-1">
                      <div className="overflow-hidden rounded-lg bg-(--home-wall)">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={prod.image.src}
                          width={prod.image.width}
                          height={prod.image.height}
                          alt={prod.alt}
                          className="aspect-square h-auto w-full object-cover"
                        />
                      </div>
                      <p className="line-clamp-2 text-xs leading-tight font-semibold text-slate-900">
                        {prod.title}
                      </p>
                      <p className="text-xs font-bold text-(--home-accent) tabular-nums">
                        {formatIdr(prod.priceIdr)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: 5-step COD Simulation */}
      <section
        id="simulasi-cod"
        data-home-cat={catId}
        aria-labelledby="sim-cod-heading"
        className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 px-4 py-8 sm:gap-5 sm:px-8 sm:py-12"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid min-w-0 gap-1.5">
            <h2 id="sim-cod-heading" className="text-2xl font-bold tracking-tight sm:text-3xl">
              Lihat satu pesanan COD berjalan
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
              Tekan tiap tahap. HP pembeli dan layar penjual berubah bersama.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-(--accent) px-3 py-1 text-sm font-semibold text-primary">
            Data contoh
          </span>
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
                onClick={() => setStep(idx)}
                className={cn(
                  "site-icon-host inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors sm:px-3.5",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-white text-foreground hover:bg-(--accent)",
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

        {/* Dual stage: Buyer Phone | Animated Movement Bridge | Faithful Seller Admin /seller/orders */}
        <div className="grid min-w-0 grid-cols-1 items-center gap-3.5 lg:grid-cols-[minmax(0,21rem)_minmax(0,8.5rem)_minmax(0,1fr)]">
          {/* Buyer Smartphone Frame */}
          <article className="mx-auto flex w-full max-w-[21rem] min-w-0 flex-col overflow-hidden rounded-[1.85rem] border-[6px] border-[#1e293b] bg-white shadow-xl lg:h-[25.5rem]">
            <div className="flex items-center justify-between bg-[#1e293b] px-4 py-1.5 text-xs font-medium text-slate-200">
              <span>9:41</span>
              <span aria-hidden="true" className="h-2.5 w-14 rounded-full bg-slate-700" />
              <span>COD</span>
            </div>

            <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-slate-900">{displayShop}</p>
                <p className="truncate text-xs text-primary">{slug}.bukalaris.id</p>
              </div>
              <span className="shrink-0 text-xs font-semibold text-slate-500">Pembeli</span>
            </header>

            <div className="home-step-panel flex flex-1 flex-col justify-between gap-3 p-3.5 sm:p-4">
              {step === 0 && (
                <>
                  <div className="grid gap-2.5">
                    <p className="text-xs font-bold text-slate-900">Ringkasan checkout</p>
                    <div className="flex min-w-0 items-center gap-2.5 rounded-xl bg-(--home-wall) p-2">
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
                  <p className="text-xs text-slate-600">
                    Pembeli bisa cek status tanpa login.
                  </p>
                </>
              )}

              {step === 2 && (
                <>
                  <div className="grid gap-2.5">
                    <p className="rounded-lg bg-(--accent) px-3 py-2 text-xs font-semibold text-(--accent-foreground)">
                      Status: Sedang disiapkan
                    </p>
                    <div className="grid gap-1 rounded-xl bg-(--home-wall) p-3.5">
                      <span className="text-xs text-slate-600">Nomor resi</span>
                      <span className="text-lg font-bold tracking-tight text-slate-900">
                        CONTOH-8421
                      </span>
                      <span className="text-xs text-slate-600">
                        Pakai nomor ini untuk melacak paket.
                      </span>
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
                  <p className="text-xs text-slate-600">
                    Dikirim lewat akun Mengantar {displayShop}.
                  </p>
                </>
              )}

              {step === 3 && (
                <>
                  <div className="flex flex-1 flex-col justify-between gap-2">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1 rounded-xl bg-(--home-wall) px-2 pt-3">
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
                        className="mb-10 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white"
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
                    <p className="text-xs text-slate-700">
                      Kurir sampai di rumah Sinta.
                    </p>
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
                    <div className="flex items-center gap-2.5 rounded-xl bg-(--home-wall) p-2.5">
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
                    <p className="text-xs leading-relaxed text-slate-600">
                      Sinta membayar tunai ke kurir.
                    </p>
                  </div>
                  <p className="text-xs text-slate-600">
                    Riwayat pesanan tetap bisa dibuka di sini.
                  </p>
                </>
              )}
            </div>
          </article>

          {/* Animated movement bridge */}
          <div className="flex flex-row items-center justify-center gap-2 lg:flex-col lg:text-center">
            <MoveArrow dir={activeStep.moveDir} stepKey={step} />
            <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-primary shadow-sm sm:text-sm">
              {activeStep.moveLabel}
            </span>
          </div>

          {/* Faithful Seller Admin /seller/orders mockup */}
          <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-xl lg:h-[25.5rem]">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-(--shell) px-4 py-2.5 text-white">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 text-sm font-bold tracking-tight">Bukalaris Seller</span>
                <span className="hidden text-sm text-white/60 sm:inline">·</span>
                <span className="truncate text-sm font-medium text-white/95">
                  {displayShop} · Pemilik
                </span>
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
                    tab.active
                      ? "bg-white font-semibold text-foreground shadow-xs"
                      : "text-muted-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  <span className={cn("tabular-nums", tab.active ? "text-primary" : "text-slate-400")}>
                    {tab.count}
                  </span>
                </span>
              ))}
            </div>

            <div className="home-step-panel flex flex-1 flex-col justify-between gap-3.5 p-4 sm:p-5">
              {step === 0 && (
                <>
                  <div className="grid gap-3">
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
                          <p className="truncate font-bold text-foreground">
                            #104 {featured.title}
                          </p>
                          <p className="text-muted-foreground">
                            Sinta · Sumur Bandung, Bandung
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-0.5 text-sm tabular-nums sm:justify-items-end sm:text-right">
                        <span className="font-bold text-foreground">{formatIdr(codBill)}</span>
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
                        onClick={() => setStep(1)}
                        className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-(--primary-hover) [@media(scripting:none)]:hidden"
                      >
                        Konfirmasi
                      </button>
                    </div>
                  </div>

                  <div className="flex items-end gap-3 rounded-xl bg-(--home-wall) px-3 pt-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                    <img
                      src={homeOwner.src}
                      width={homeOwner.width}
                      height={homeOwner.height}
                      alt="Rani memeriksa antrean konfirmasi COD di Seller Admin"
                      loading="lazy"
                      className="h-24 w-auto shrink-0 object-contain object-bottom sm:h-28"
                    />
                    <p className="pb-3 text-sm leading-relaxed text-slate-700">
                      Tanya pembelinya dulu, baru panggil kurir.
                    </p>
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <div className="grid gap-3">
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
                          <p className="truncate font-bold text-foreground">
                            #104 {featured.title}
                          </p>
                          <p className="text-muted-foreground">
                            Sinta · Sumur Bandung, Bandung
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-0.5 text-sm tabular-nums sm:justify-items-end sm:text-right">
                        <span className="font-bold text-foreground">{formatIdr(codBill)}</span>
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
                        onClick={() => setStep(2)}
                        className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-(--primary-hover) [@media(scripting:none)]:hidden"
                      >
                        Proses
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl bg-(--home-wall) p-4 text-sm text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Siap dikirim lewat akun Mengantar {displayShop}
                    </p>
                    <p className="mt-1">
                      Pembeli sudah oke lewat WhatsApp. Sekarang barangnya bisa disiapkan.
                    </p>
                  </div>
                </>
              )}

              {step === 2 && (
                <div className="flex flex-1 flex-col items-center justify-center gap-2.5">
                  <ThermalPrinterWithLabel
                    shopName={displayShop}
                    itemTitle={featured.title}
                    codTotal={codBill}
                  />
                  <p className="text-center text-sm text-muted-foreground">
                    Tempel di paket, lalu serahkan ke kurir.
                  </p>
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
                      <li className="font-semibold text-foreground">
                        Kurir menuju alamat Sinta di Bandung
                      </li>
                      <li className="text-muted-foreground">
                        Paket dijemput dari {displayShop}
                      </li>
                      <li className="text-muted-foreground">
                        Label resi CONTOH-8421 terbit
                      </li>
                    </ol>
                  </div>

                  <div className="flex items-end justify-between gap-3 rounded-xl bg-(--home-wall) px-3 pt-2">
                    <div className="pb-3 text-sm">
                      <p className="font-bold text-slate-900 tabular-nums">{formatIdr(codBill)}</p>
                      <p className="text-slate-700">COD · bayar saat terima</p>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                    <img
                      src={homeCourier.src}
                      width={homeCourier.width}
                      height={homeCourier.height}
                      alt="Dito mengantarkan paket pesanan"
                      loading="lazy"
                      className="h-24 w-auto shrink-0 object-contain object-bottom sm:h-28"
                    />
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
                    <dd className="text-right font-semibold text-foreground">{formatIdr(orderSubtotal)}</dd>
                    <dt className="text-muted-foreground">Ongkir &amp; biaya COD kurir</dt>
                    <dd className="text-right text-muted-foreground">
                      {formatIdr(cat.shippingExampleIdr + cat.codFeeExampleIdr)}
                    </dd>
                    <dt className="border-t border-border pt-2 text-base font-bold text-foreground">
                      Potongan Bukalaris
                    </dt>
                    <dd className="border-t border-border pt-2 text-right text-base font-bold text-(--success)">
                      Rp0 (0%)
                    </dd>
                  </dl>

                  <p className="rounded-xl bg-(--home-wall) px-4 py-3 text-sm text-slate-700">
                    Uang COD masuk ke akun Mengantar milikmu. Biaya kurir ikut layanan yang kamu pilih.
                  </p>
                </>
              )}
            </div>
          </article>
        </div>

        {/* Stepper controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p aria-live="polite" className="text-sm font-medium text-foreground">
            <span className="font-semibold text-primary">
              Tahap {step + 1}/5:
            </span>{" "}
            {activeStep.caption}
          </p>
          <div className="flex flex-wrap items-center gap-2 [@media(scripting:none)]:hidden">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className={cn(
                buttonVariants({ variant: "outline" }),
                "min-h-11 px-4 text-sm font-semibold disabled:opacity-45",
              )}
            >
              Sebelumnya
            </button>
            <button
              type="button"
              onClick={() => setStep((s) => (s === COD_STEPS.length - 1 ? 0 : s + 1))}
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
      </section>

      {/* Section 3: Server-rendered money flow */}
      {moneySection}

      {/* Section 4: Three faithful miniature themes */}
      <section
        id="tiga-tema"
        data-home-cat={catId}
        aria-labelledby="themes-heading"
        className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 px-4 py-8 sm:gap-5 sm:px-8 sm:py-12"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid min-w-0 gap-1.5">
            <h2 id="themes-heading" className="text-2xl font-bold tracking-tight sm:text-3xl">
              Tiga tema siap pakai di tokomu
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
              Ganti temanya dan lihat {displayShop} berubah.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-full bg-(--accent) px-3 py-1 text-sm font-semibold text-primary">
              Data contoh
            </span>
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
                      "site-icon-host inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-semibold transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-white text-foreground hover:bg-(--accent)",
                    )}
                  >
                    <LayoutGridIcon className="size-4" />
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <p aria-live="polite" className="sr-only">
          Tema {activeTheme.name} aktif: {activeTheme.desc}
        </p>

        {/* Miniature browser frame */}
        <div className="home-theme-stage overflow-hidden rounded-2xl bg-white shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-100 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <span aria-hidden="true" className="flex gap-1.5">
                <span className="size-2.5 rounded-full bg-slate-300" />
                <span className="size-2.5 rounded-full bg-slate-300" />
                <span className="size-2.5 rounded-full bg-slate-300" />
              </span>
              <span className="truncate text-sm font-semibold text-primary">
                {slug}.bukalaris.id
              </span>
            </div>
            <span className="text-xs font-medium text-muted-foreground sm:text-sm">
              {activeTheme.name} — {activeTheme.desc}
            </span>
          </div>

          <div className="overflow-hidden md:h-[31rem]">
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
                      <span className="truncate text-base font-bold text-slate-900">
                        {displayShop}
                      </span>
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
                    <h3 className="text-lg font-bold tracking-tight text-slate-900 sm:text-2xl">
                      Promo {displayShop}
                    </h3>
                    <p className="max-w-md text-sm leading-relaxed text-slate-600">
                      {cat.promoSub}
                    </p>
                    <span className="mt-1 inline-flex w-fit items-center rounded-lg bg-(--home-accent) px-3.5 py-1.5 text-sm font-semibold text-white">
                      Lihat semua produk
                    </span>
                  </div>
                  <div className="hidden overflow-hidden rounded-xl sm:block">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                    <img
                      src={cat.products[0].image.src}
                      width={cat.products[0].image.width}
                      height={cat.products[0].image.height}
                      alt={cat.products[0].alt}
                      loading="lazy"
                      className="size-32 object-cover"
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
                      <div key={prod.title} className="flex items-center gap-3">
                        <div className="size-16 shrink-0 overflow-hidden rounded-xl sm:size-24">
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
                  <span className="border-b border-slate-900 pb-0.5 font-medium text-slate-900">
                    Beranda
                  </span>
                  <span className="text-slate-600">Koleksi</span>
                  <span className="text-slate-600">Promo</span>
                </nav>

                <div className="relative grid min-h-[11rem] items-center overflow-hidden bg-(--home-wall) px-4 py-4 sm:px-8">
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
                    <h3 className="text-lg font-normal tracking-tight text-slate-900 sm:text-xl">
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
                      <div key={prod.title} className="flex items-center gap-3 sm:flex-col sm:items-start sm:gap-2">
                        <div className="size-16 shrink-0 overflow-hidden sm:size-32">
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
                    <figure key={prod.title} className="grid content-start gap-1.5">
                      <div className="overflow-hidden rounded-xl bg-(--home-wall)">
                        {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP */}
                        <img
                          src={prod.image.src}
                          width={prod.image.width}
                          height={prod.image.height}
                          alt={prod.alt}
                          loading="lazy"
                          className="aspect-square w-full object-cover sm:h-72 sm:aspect-auto"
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
      </section>
    </>
  );
}
