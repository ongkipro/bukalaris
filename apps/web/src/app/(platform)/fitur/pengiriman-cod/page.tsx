import castCodHandover from "@/components/site/cast-cod-handover.webp";
import {
  BoxParcelIcon,
  CheckIcon,
  CodCheckIcon,
  CodTruckIcon,
  DirectMoneyIcon,
} from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import { siteMetadata } from "@/components/site/site-config";
import { CodLifecycleTrack } from "@/components/site/site-diagrams";
import { SitePageHeader } from "@/components/site/site-page-header";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/fitur/pengiriman-cod",
    title: "Pengiriman & COD Akun Mengantar Sendiri - Fitur Bukalaris",
    description:
      "Kelola ongkir otomatis, antrean konfirmasi COD sebelum booking, cetak label, dan pencairan dana COD langsung ke akun Mengantar milik tokomu sendiri.",
  });
}

const FLOW = [
  {
    step: "01",
    icon: CodTruckIcon,
    title: "Cek ongkir otomatis di checkout",
    body: "Saat pembeli memilih kecamatan tujuan, checkout menghitung ongkir dari kurir yang kamu aktifkan lewat akun Mengantar milikmu.",
  },
  {
    step: "02",
    icon: CodCheckIcon,
    title: "Konfirmasi COD sebelum booking",
    body: "Pesanan COD masuk antrean konfirmasi lebih dulu. Kamu bisa memastikan alamat dan niat pembeli, lalu pilih konfirmasi, tahan, atau tolak sebelum kurir dipesan.",
  },
  {
    step: "03",
    icon: BoxParcelIcon,
    title: "Booking kurir & cetak label",
    body: "Pesanan yang siap langsung dibooking ke akun Mengantar milikmu. Label pengiriman dicetak dari Seller Admin tanpa salin ulang alamat.",
  },
  {
    step: "04",
    icon: DirectMoneyIcon,
    title: "Status terpantau, uang COD langsung ke kamu",
    body: "Pembaruan status pengiriman masuk otomatis dan disinkronkan berkala. Pembeli melacak paket di tautan pesanannya, dan dana COD masuk ke akunmu sendiri.",
  },
] as const;

const CONTROLS = [
  "Atur kurir mana saja yang tampil di checkout dan kurir mana yang boleh dipakai untuk COD.",
  "Batasi layanan COD berdasarkan provinsi tujuan bila wilayah tertentu rawan paket kembali.",
  "Kunci akun Mengantar milikmu disimpan terenkripsi di server dan hanya dipakai untuk tokomu.",
  "Catat paket kembali (retur) agar pesanan yang tidak jadi dibayar terpisah dari penghasilan toko.",
  "Jika pesanan berisi produk digital saja, ongkir dan opsi COD otomatis dilewati.",
  "Bukalaris tidak menambahkan margin ongkir dan tidak menahan pencairan dana COD.",
] as const;

export default function PengirimanCodPage() {
  return (
    <div className="flex flex-col">
      <SitePageHeader
        crumbs={[
          { label: "Fitur", href: "/fitur" },
          { label: "Pengiriman & COD" },
        ]}
        title="Pengiriman dan COD lewat akun Mengantar milikmu sendiri"
        lead="Kendali ongkir, pemilihan kurir, penyaringan pesanan COD, sampai pencairan dana COD tetap berada di tanganmu."
        aside={
          <div className="overflow-hidden rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
            <img
              src={castCodHandover.src}
              width={castCodHandover.width}
              height={castCodHandover.height}
              alt="Dito, kurir, menyerahkan paket kardus polos kepada Sinta yang membayar tunai di depan rumah"
              className="block aspect-4/3 h-auto w-full object-cover"
            />
          </div>
        }
      />

      {/* Full-bleed soft tint band: unboxed lifecycle rail + unboxed 2x2 flow */}
      <section aria-labelledby="alur-cod" className="w-full bg-(--site-tint) py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 sm:px-8">
          <h2 id="alur-cod" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
            Alur pengiriman dari checkout sampai paket tiba
          </h2>

          <CodLifecycleTrack />

          <div className="grid gap-8 border-t border-border pt-8 md:grid-cols-2 md:gap-x-12 md:gap-y-8">
            {FLOW.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.step} className="site-icon-host grid content-start gap-2.5">
                  <div className="flex items-center gap-2.5 text-primary">
                    <Icon className="size-5" />
                    <span className="text-sm font-bold tabular-nums">{item.step}</span>
                    <h3 className="text-lg font-semibold tracking-[-0.02em] text-slate-900">{item.title}</h3>
                  </div>
                  <p className="text-base leading-relaxed text-muted-foreground">{item.body}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pure white band: unboxed 2-col checklist */}
      <section aria-labelledby="kendali-penjual" className="w-full bg-white py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
          <div className="grid gap-1.5">
            <h2 id="kendali-penjual" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
              Kendali yang tetap ada di pihak penjual
            </h2>
            <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
              Setiap toko memakai akun pengirimannya sendiri sehingga aturan kurir dan pencairan COD mengikuti akun
              tokomu.
            </p>
          </div>
          <ul className="grid gap-3 md:grid-cols-2 md:gap-x-10">
            {CONTROLS.map((item) => (
              <li key={item} className="site-icon-host flex items-start gap-2.5 text-base leading-relaxed text-slate-900">
                <CheckIcon className="mt-1 size-5 shrink-0 text-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <InviteCta
        title="Siap atur toko dengan akun Mengantar milikmu?"
        body="Minta undangan untuk mencoba alur checkout, antrean konfirmasi COD, dan booking pengiriman selama 14 hari."
        showHowLink
      />
    </div>
  );
}
