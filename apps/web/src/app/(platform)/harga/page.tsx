import {
  BankTransferIcon,
  CalendarPlanIcon,
  CheckIcon,
  DirectMoneyIcon,
} from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import {
  BILLING_TERMS,
  formatIdr,
  HARGA_FAQ,
  PLAN_GRACE_DAYS,
  PLAN_TRIAL_DAYS,
  PLAN_VAT_PERCENT,
  VAT_NOTE,
} from "@/components/site/plan";
import { SITE, siteMetadata } from "@/components/site/site-config";
import { SitePageHeader } from "@/components/site/site-page-header";
import { cn } from "cn";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/harga",
    title: "Harga Paket Toko Online Bukalaris - Mulai Rp125.000/Bln",
    description:
      "Satu paket semua fitur mulai Rp125.000/bulan belum termasuk PPN 11%, masa coba 14 hari dan 3 hari tenggang, tanpa potongan dari setiap penjualan.",
  });
}

const INCLUDED = [
  `Toko online di ${SITE.storeDomainPattern} dengan tiga pilihan tema bawaan: Etalase, Minimalis, dan Galeri`,
  "Katalog produk fisik dan digital, varian, stok, koleksi, serta halaman informasi",
  "Checkout satu toko tanpa pembeli wajib daftar akun terlebih dahulu",
  "Transfer bank langsung ke rekening kamu dan COD lewat akun Mengantar milik sendiri",
  "Antrean konfirmasi COD, pilihan kurir, batas COD per provinsi, booking, dan pelacakan paket",
  "Halaman promo, voucher, flash sale, dan landing page siap pakai",
  "Program afiliasi toko yang kamu kelola sendiri tanpa potongan platform",
  "Analitik penjualan, ringkasan keuangan, manajemen staf, piksel iklan, dan feed katalog",
] as const;

export default function HargaPage() {
  return (
    <div className="flex flex-col">
      {/* Compact header so all four Rupiah billing terms appear above the fold at 1366x900 */}
      <SitePageHeader
        crumbs={[{ label: "Harga" }]}
        title="Satu paket, semua fitur. Tanpa potongan penjualan."
        lead={`Tidak ada tingkatan paket yang membatasi fitur. Pilih durasi bayar yang paling pas, dengan masa coba ${PLAN_TRIAL_DAYS} hari dan masa tenggang ${PLAN_GRACE_DAYS} hari.`}
      >
        <p className="text-sm font-medium text-slate-800">
          <mark className="site-marker font-semibold">0% potongan penjualan</mark> · Masa coba {PLAN_TRIAL_DAYS} hari + {PLAN_GRACE_DAYS} hari tenggang · PPN {PLAN_VAT_PERCENT}% tertulis jelas di tiap harga.
        </p>
      </SitePageHeader>

      {/* Above-the-fold 4-term pricing band on soft full-bleed blue tint */}
      <section aria-labelledby="pilihan-durasi" className="w-full bg-(--site-tint) py-8 sm:py-11">
        <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="pilihan-durasi" className="text-xl font-bold tracking-[-0.02em] text-slate-900 sm:text-2xl">
              Pilihan durasi langganan
            </h2>
            <p className="text-sm text-muted-foreground">
              Semua harga dasar per toko, {VAT_NOTE}. PPN {PLAN_VAT_PERCENT}% ditanggung penjual.
            </p>
          </div>

          <ul className="grid divide-y divide-border border-y border-border bg-white/60 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-border">
            {BILLING_TERMS.map((term) => {
              const isAnnual = term.months === 12;
              return (
                <li
                  key={term.months}
                  className={cn(
                    "grid content-between gap-4 px-4 py-5 sm:px-5 sm:py-6",
                    isAnnual && "bg-white ring-2 ring-primary ring-inset",
                  )}
                >
                  <div className="grid gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900">{term.label}</h3>
                      {isAnnual && (
                        <span className="rounded-md bg-(--accent) px-2.5 py-0.5 text-xs font-semibold text-(--accent-foreground)">
                          Hemat 2 bulan
                        </span>
                      )}
                    </div>
                    <p className="text-2xl font-bold tracking-[-0.02em] text-slate-900 tabular-nums sm:text-3xl">
                      {formatIdr(term.baseIdr)}
                    </p>
                    <p className="text-xs text-muted-foreground sm:text-sm">{VAT_NOTE}</p>
                    {term.monthlyEquivalentIdr && (
                      <p className="text-sm font-medium text-slate-800 tabular-nums">
                        Setara {formatIdr(term.monthlyEquivalentIdr)}/bulan
                      </p>
                    )}
                    {term.highlight && (
                      <p className="text-sm font-medium text-primary">{term.highlight}</p>
                    )}
                  </div>

                  <div className="border-t border-border pt-3">
                    <p className="text-xs text-muted-foreground sm:text-sm">Total termasuk PPN {PLAN_VAT_PERCENT}%</p>
                    <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                      {formatIdr(term.totalWithVatIdr)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Unboxed 2-column included features + payment guide on pure white */}
      <section aria-labelledby="termasuk" className="w-full bg-white py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-4">
            <div className="grid gap-1">
              <h2 id="termasuk" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
                Yang termasuk di setiap durasi
              </h2>
              <p className="text-base text-muted-foreground">
                Baik memilih 1 bulan maupun 12 bulan, semua fitur di bawah ini langsung terbuka.
              </p>
            </div>
            <ul className="grid gap-3">
              {INCLUDED.map((item) => (
                <li key={item} className="site-icon-host flex items-start gap-2.5 text-base leading-relaxed text-slate-900">
                  <CheckIcon className="mt-1 size-5 shrink-0 text-primary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid content-start gap-5 border-t border-border pt-8 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
            <h2 className="text-2xl font-bold tracking-[-0.02em] text-slate-900">Cara bayar saat ini</h2>
            <dl className="grid gap-5 text-base leading-relaxed">
              <div className="site-icon-host grid gap-1 border-b border-border pb-5">
                <dt className="flex items-center gap-2 font-semibold text-slate-900">
                  <BankTransferIcon className="size-5 text-primary" />
                  Metode pembayaran langganan
                </dt>
                <dd className="text-muted-foreground">
                  Transfer bank. Tagihan dan cara bayarnya ada di halaman Langganan tokomu.
                </dd>
              </div>
              <div className="site-icon-host grid gap-1 border-b border-border pb-5">
                <dt className="flex items-center gap-2 font-semibold text-slate-900">
                  <CalendarPlanIcon className="size-5 text-primary" />
                  Masa coba dan masa tenggang
                </dt>
                <dd className="text-muted-foreground">
                  Masa coba {PLAN_TRIAL_DAYS} hari sejak toko dibuat. Bila belum dibayar saat jatuh tempo, Seller Admin tetap
                  bisa dipakai selama masa tenggang {PLAN_GRACE_DAYS} hari, lalu hanya bisa dibaca sampai dibayar. Toko tetap berjalan.
                </dd>
              </div>
              <div className="site-icon-host grid gap-1">
                <dt className="flex items-center gap-2 font-semibold text-slate-900">
                  <DirectMoneyIcon className="size-5 text-(--success)" />
                  Uang hasil jualanmu
                </dt>
                <dd className="text-muted-foreground">
                  Tetap milikmu sepenuhnya. Transfer pembeli masuk ke rekeningmu sendiri dan uang COD masuk lewat akun
                  Mengantar milikmu.
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Unboxed FAQ on soft full-bleed blue tint */}
      <section aria-labelledby="tanya-jawab" className="w-full bg-(--site-tint) py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
          <h2 id="tanya-jawab" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
            Pertanyaan singkat soal harga
          </h2>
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
                <p className="max-w-3xl pt-2 pb-1 text-base leading-relaxed text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <InviteCta
        title="Ingin coba dulu selama 14 hari?"
        body="Kirim pesan ke tim kami lewat WhatsApp. Setelah menerima undangan, kamu bisa menata toko dan mencoba semua fiturnya."
        showHowLink
      />
    </div>
  );
}
