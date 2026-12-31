import { HomePlayground } from "@/components/site/home-playground";
import {
  HomeClosingSection,
  HomeMoneySection,
  HomePriceSection,
} from "@/components/site/home-sections";
import { sellerLoginUrl, siteMetadata } from "@/components/site/site-config";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/",
    title: "Bukalaris — Buka toko langsung laris",
    description:
      "Platform toko online untuk penjual di Indonesia. Uang pembeli dan uang COD masuk langsung ke penjual, satu paket semua fitur tanpa potongan penjualan.",
  });
}

/** WEB-01: Interactive home page for bukalaris.com. */
export default function HomePage() {
  const loginUrl = sellerLoginUrl();
  return (
    <div className="flex flex-col">
      <HomePlayground loginUrl={loginUrl} moneySection={<HomeMoneySection />} />
      <HomePriceSection />
      <HomeClosingSection />
    </div>
  );
}
