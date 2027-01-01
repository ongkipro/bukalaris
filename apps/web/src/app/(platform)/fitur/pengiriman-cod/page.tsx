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
import type { Metadata } from "next";
import Link from "next/link";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/fitur/pengiriman-cod",
    title: "Pengiriman & COD — Bukalaris",
    description:
      "Pengiriman dan COD di Bukalaris berjalan lewat akun Mengantar milik penjual sendiri, dengan konfirmasi COD sebelum booking dan dana COD langsung ke penjual.",
  });
}

const FLOW = [
  {
    step: "01",
    icon: CodTruckIcon,
    title: "Cek ongkir otomatis di checkout",
    body: "Saat pembeli memilih kecamatan tujuan, checkout menghitung ongkir dari kurir yang kamu aktifkan, lewat akun Mengantar milikmu.",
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
    body: "Pesanan yang sudah siap langsung dibooking ke akun Mengantar milikmu. Label pengiriman bisa dicetak dari Seller Admin tanpa salin ulang data alamat.",
  },
  {
    step: "04",
    icon: DirectMoneyIcon,
    title: "Status terpantau, uang COD langsung ke kamu",
    body: "Pembaruan status pengiriman masuk otomatis dan disinkronkan berkala. Pembeli melacak paket di tautan pesanannya, dan pencairan COD masuk ke akun pengirimanmu sendiri.",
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
    <div className="flex flex-col gap-10 pt-7 sm:gap-14 sm:pt-11">
      <section className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-10">
        <div className="grid gap-3.5">
          <Link
            href="/fitur"
            className="inline-flex min-h-10 w-fit items-center text-sm font-medium text-primary hover:text-(--primary-hover)"
          >
            &larr; Kembali ke semua fitur
          </Link>
          <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            Pengiriman dan COD lewat akun Mengantar milikmu sendiri
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            Kendali ongkir, pemilihan kurir, penyaringan pesanan COD, sampai pencairan dana COD tetap berada di tanganmu.
            Bukalaris membantu alur kerjanya tetap rapi dari checkout sampai paket diterima.
          </p>
        </div>

        <div className="overflow-hidden rounded-2xl bg-white shadow-xs">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
          <img
            src={castCodHandover.src}
            width={castCodHandover.width}
            height={castCodHandover.height}
            alt="Dito, kurir, menyerahkan paket kardus polos kepada Sinta yang membayar tunai di depan rumah"
            className="block aspect-4/3 h-auto w-full object-cover"
          />
        </div>
      </section>

      <section aria-labelledby="alur-cod" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:gap-5 sm:px-8">
        <h2 id="alur-cod" className="text-2xl font-bold tracking-tight sm:text-3xl">
          Alur pengiriman dari checkout sampai paket tiba
        </h2>

        <CodLifecycleTrack />

        <div className="grid gap-3.5 md:grid-cols-2">
          {FLOW.map((item) => {
            const Icon = item.icon;
            return (
              <article key={item.step} className="site-icon-host grid content-start gap-2.5 rounded-2xl bg-white p-5 shadow-xs sm:p-6">
                <div className="flex items-center justify-between">
                  <div className="inline-flex size-10 items-center justify-center rounded-lg bg-(--accent) text-primary">
                    <Icon className="size-5" />
                  </div>
                  <span className="text-sm font-bold text-primary tabular-nums">{item.step}</span>
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{item.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{item.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="kendali-penjual" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid gap-4 rounded-2xl bg-white p-5 shadow-xs sm:p-8">
          <div className="grid gap-1">
            <h2 id="kendali-penjual" className="text-xl font-bold tracking-tight sm:text-2xl">
              Kendali yang tetap ada di pihak penjual
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              Setiap toko memakai akun pengirimannya sendiri sehingga aturan kurir dan pencairan COD mengikuti akun
              tokomu.
            </p>
          </div>
          <ul className="grid gap-2.5 md:grid-cols-2 md:gap-x-8">
            {CONTROLS.map((item) => (
              <li key={item} className="site-icon-host flex items-start gap-2.5 text-sm leading-relaxed text-foreground sm:text-base">
                <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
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
