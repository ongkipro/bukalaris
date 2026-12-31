import { CheckIcon } from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import {
  BILLING_TERMS,
  formatIdr,
  PLAN_GRACE_DAYS,
  PLAN_TRIAL_DAYS,
  PLAN_VAT_PERCENT,
  VAT_NOTE,
} from "@/components/site/plan";
import { SITE, siteMetadata } from "@/components/site/site-config";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/harga",
    title: "Harga — Bukalaris",
    description: `Satu paket semua fitur mulai Rp125.000/bulan per toko (${VAT_NOTE}), masa coba ${PLAN_TRIAL_DAYS} hari, tanpa potongan penjualan.`,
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

const FAQ = [
  {
    q: "Apakah Bukalaris mengambil potongan dari setiap pesanan?",
    a: "Tidak. Kamu hanya membayar biaya langganan sesuai durasi yang dipilih. Uang transfer pembeli dan uang COD masuk langsung ke rekening dan akun pengiriman milik kamu.",
  },
  {
    q: "Bagaimana cara kerja masa coba 14 hari dan masa tenggang 3 hari?",
    a: `Sejak tokomu dibuat, kamu punya ${PLAN_TRIAL_DAYS} hari untuk menyusun produk, mengatur rekening, dan mencoba alur toko. Jika tagihan belum dibayar saat masa aktif berakhir, kamu masih bisa memakai Seller Admin seperti biasa selama ${PLAN_GRACE_DAYS} hari masa tenggang. Setelah itu Seller Admin hanya bisa dibaca sampai kamu membayar. Toko dan checkout tetap berjalan.`,
  },
  {
    q: "Bagaimana cara bayar langganan saat ini?",
    a: "Saat ini pembayaran langganan dilakukan lewat transfer bank sesuai tagihan yang terbit di Seller Admin. Kamu cukup memilih durasi 1, 3, 6, atau 12 bulan.",
  },
  {
    q: "Kenapa ada PPN 11% di luar harga dasar?",
    a: `Harga dasar langganan ${VAT_NOTE}. Pajak pertambahan nilai sebesar ${PLAN_VAT_PERCENT}% ditambahkan di atas harga dasar dan ditanggung oleh penjual, seperti total yang tertera di tabel di atas. Pengelola Bukalaris (CV Teknologi Memakmurkan Negeri) berstatus PKP. Pemilik toko dapat mengisi data pajak di halaman Langganan Seller Admin agar faktur pajak dapat diterbitkan.`,
  },
] as const;

export default function HargaPage() {
  return (
    <div className="flex flex-col gap-12 pt-10 sm:gap-16 sm:pt-14">
      <section className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
        <h1 className="max-w-3xl text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
          Satu paket, semua fitur. Tanpa potongan penjualan.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
          Tidak ada tingkatan paket yang membatasi fitur. Pilih durasi bayar yang paling pas untuk tokomu, dengan masa
          coba {PLAN_TRIAL_DAYS} hari dan masa tenggang {PLAN_GRACE_DAYS} hari.
        </p>
      </section>

      <section aria-labelledby="pilihan-durasi" className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="pilihan-durasi" className="text-xl font-bold tracking-tight sm:text-2xl">
            Pilihan durasi langganan
          </h2>
          <p className="text-sm text-muted-foreground">
            Semua harga dasar per toko, {VAT_NOTE}. PPN {PLAN_VAT_PERCENT}% ditanggung penjual.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {BILLING_TERMS.map((term) => {
            const isAnnual = term.months === 12;
            return (
              <div
                key={term.months}
                className={
                  isAnnual
                    ? "grid content-between gap-5 rounded-xl bg-white p-6 shadow-xs ring-2 ring-primary"
                    : "grid content-between gap-5 rounded-xl bg-white p-6 shadow-xs"
                }
              >
                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-foreground">{term.label}</h3>
                    {isAnnual && (
                      <span className="rounded-md bg-(--accent) px-2.5 py-1 text-xs font-semibold text-(--accent-foreground)">
                        Hemat 2 bulan
                      </span>
                    )}
                  </div>
                  <p className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
                    {formatIdr(term.baseIdr)}
                  </p>
                  <p className="text-xs text-muted-foreground">{VAT_NOTE}</p>
                  {term.monthlyEquivalentIdr && (
                    <p className="text-sm font-medium text-foreground tabular-nums">
                      Setara {formatIdr(term.monthlyEquivalentIdr)}/bulan
                    </p>
                  )}
                  {term.highlight && <p className="text-sm font-medium text-primary">{term.highlight}</p>}
                </div>

                <div className="border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground">Total termasuk PPN {PLAN_VAT_PERCENT}%</p>
                  <p className="mt-0.5 text-lg font-bold text-foreground tabular-nums">
                    {formatIdr(term.totalWithVatIdr)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="termasuk" className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5 rounded-xl bg-white p-6 shadow-xs sm:p-8">
          <div className="grid gap-1">
            <h2 id="termasuk" className="text-xl font-bold tracking-tight sm:text-2xl">
              Yang termasuk di setiap durasi
            </h2>
            <p className="text-sm text-muted-foreground">
              Baik memilih 1 bulan maupun 12 bulan, semua fitur di bawah ini langsung terbuka.
            </p>
          </div>
          <ul className="grid gap-3">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm leading-relaxed text-foreground sm:text-base">
                <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid content-start gap-5 rounded-xl bg-white p-6 shadow-xs sm:p-8">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Cara bayar saat ini</h2>
          <dl className="grid gap-4 text-sm leading-relaxed">
            <div className="grid gap-1 border-b border-border pb-4">
              <dt className="font-semibold text-foreground">Metode pembayaran langganan</dt>
              <dd className="text-muted-foreground">
                Transfer bank. Tagihan dan cara bayarnya ada di halaman Langganan tokomu.
              </dd>
            </div>
            <div className="grid gap-1 border-b border-border pb-4">
              <dt className="font-semibold text-foreground">Masa coba dan masa tenggang</dt>
              <dd className="text-muted-foreground">
                Masa coba {PLAN_TRIAL_DAYS} hari sejak toko dibuat. Bila belum dibayar saat jatuh tempo, Seller Admin tetap
                bisa dipakai selama masa tenggang {PLAN_GRACE_DAYS} hari, lalu hanya bisa dibaca sampai dibayar. Toko tetap berjalan.
              </dd>
            </div>
            <div className="grid gap-1">
              <dt className="font-semibold text-foreground">Uang hasil jualanmu</dt>
              <dd className="text-muted-foreground">
                Tetap milikmu sepenuhnya. Transfer pembeli masuk ke rekeningmu sendiri dan uang COD masuk lewat akun
                Mengantar milikmu.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section aria-labelledby="tanya-jawab" className="mx-auto grid w-full max-w-6xl gap-5 px-4 sm:px-8">
        <h2 id="tanya-jawab" className="text-xl font-bold tracking-tight sm:text-2xl">
          Pertanyaan singkat soal harga
        </h2>
        <div className="divide-y divide-border rounded-xl bg-white px-6 shadow-xs sm:px-8">
          {FAQ.map((item) => (
            <details key={item.q} className="group py-4">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-foreground">
                <span>{item.q}</span>
                <span aria-hidden="true" className="shrink-0 text-xl leading-none font-normal text-muted-foreground">
                  <span className="group-open:hidden">+</span>
                  <span className="hidden group-open:inline">&minus;</span>
                </span>
              </summary>
              <p className="max-w-3xl pt-2 pb-2 text-sm leading-relaxed text-muted-foreground sm:text-base">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <InviteCta
        title="Ingin coba dulu selama 14 hari?"
        body="Kirim pesan ke tim kami lewat WhatsApp atau email. Setelah menerima undangan, kamu bisa menata toko dan mencoba semua fiturnya."
        showHowLink
      />
    </div>
  );
}
