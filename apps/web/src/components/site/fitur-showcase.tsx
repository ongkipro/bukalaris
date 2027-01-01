"use client";

import sellerHome from "@/components/landing/seller.webp";
import storeHome from "@/components/landing/store.webp";
import { cn } from "cn";
import { useState } from "react";
import { LayoutGridIcon, StoreIcon } from "./icons";

type ScreenTab = "seller" | "store";

/** Interactive 2-tab real product screenshot switcher promoted to Section 2 of /fitur; renders both cleanly without JS. */
export function FiturScreensShowcase() {
  const [tab, setTab] = useState<ScreenTab>("seller");

  return (
    <div className="grid gap-5">
      <div
        role="tablist"
        aria-label="Pilih tampilan produk"
        className="flex flex-wrap gap-2 [@media(scripting:none)]:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "seller"}
          onClick={() => setTab("seller")}
          className={cn(
            "site-icon-host inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors duration-200",
            tab === "seller"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-white text-slate-900 hover:bg-(--accent)",
          )}
        >
          <LayoutGridIcon className="size-4" />
          Seller Admin
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "store"}
          onClick={() => setTab("store")}
          className={cn(
            "site-icon-host inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors duration-200",
            tab === "store"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-white text-slate-900 hover:bg-(--accent)",
          )}
        >
          <StoreIcon className="size-4" />
          Toko Pembeli
        </button>
      </div>

      <div className="grid gap-6">
        <figure
          className={cn(
            "grid gap-3",
            tab !== "seller" && "hidden [@media(scripting:none)]:grid",
          )}
        >
          <div className="overflow-hidden rounded-2xl bg-white p-2 shadow-md ring-1 ring-slate-900/6 sm:p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP capture */}
            <img
              src={sellerHome.src}
              width={sellerHome.width}
              height={sellerHome.height}
              alt="Tangkapan layar ringkasan Seller Admin Bukalaris untuk toko contoh Mode Harian"
              className="block h-auto w-full rounded-xl"
            />
          </div>
          <figcaption className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            Ringkasan Seller Admin toko contoh Mode Harian: pantau antrean konfirmasi COD, pesanan perlu dikirim, dan ringkasan harian dalam satu layar.
          </figcaption>
        </figure>

        <figure
          className={cn(
            "grid gap-3",
            tab !== "store" && "hidden [@media(scripting:none)]:grid",
          )}
        >
          <div className="mx-auto w-full max-w-xs overflow-hidden rounded-2xl bg-white p-2 shadow-md ring-1 ring-slate-900/6 sm:p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP capture */}
            <img
              src={storeHome.src}
              width={storeHome.width}
              height={storeHome.height}
              alt="Tangkapan layar etalase ponsel toko contoh Mode Harian"
              loading="lazy"
              className="block h-auto w-full rounded-xl"
            />
          </div>
          <figcaption className="text-center text-sm leading-relaxed text-muted-foreground sm:text-base">
            Etalase toko di layar ponsel pembeli: lengkap dengan promo, voucher, flash sale, dan checkout tanpa wajib daftar akun.
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
