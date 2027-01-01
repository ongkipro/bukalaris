import castOpenShop from "@/components/site/cast-open-shop.webp";
import {
  ArrowRightIcon,
  BankTransferIcon,
  ChatIcon,
  CheckIcon,
  LinkShareIcon,
  StoreIcon,
} from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import { formatIdr, PLAN_TRIAL_DAYS, STARTING_TERM, VAT_NOTE } from "@/components/site/plan";
import { SITE, siteMetadata } from "@/components/site/site-config";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { Metadata } from "next";
import Link from "next/link";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/cara-mulai",
    title: "Cara Mulai — Bukalaris",
    description: `Langkah membuka toko online di Bukalaris: minta undangan lewat WhatsApp atau email, coba gratis ${PLAN_TRIAL_DAYS} hari, pasang rekening dan akun Mengantar.`,
  });
}

const STEPS = [
  {
    number: "01",
    icon: ChatIcon,
    title: "Minta undangan",
    body: `Hubungi kami lewat WhatsApp (${SITE.contact.whatsappDisplay}) atau email (${SITE.contact.email}). Sebutkan nama tokomu dan jenis barang yang kamu jual.`,
  },
  {
    number: "02",
    icon: StoreIcon,
    title: "Aktifkan akun & tata tokomu",
    body: `Setelah undangan dikirim, masuk ke Seller Admin. Unggah produk, pilih tema bawaan, dan cek tampilan tokomu di ${SITE.storeDomainPattern}.`,
  },
  {
    number: "03",
    icon: BankTransferIcon,
    title: "Pasang rekening & akun Mengantar",
    body: "Tambahkan nomor rekening tokomu untuk menerima transfer bank pembeli. Bila menjual barang fisik, hubungkan akun Mengantar milikmu untuk ongkir dan COD.",
  },
  {
    number: "04",
    icon: LinkShareIcon,
    title: "Bagikan link toko & mulai jualan",
    body: `Bagikan alamat tokomu atau halaman landing page ke pembeli. Kamu punya ${PLAN_TRIAL_DAYS} hari masa coba sebelum memilih durasi langganan.`,
  },
] as const;

const CHECKLIST = [
  "Alamat email aktif untuk akun pemilik toko di Seller Admin.",
  "Nama toko yang ingin dipakai pada alamat " + SITE.storeDomainPattern + ".",
  "Foto, harga, dan stok awal produk fisik atau tautan akses untuk produk digital.",
  "Nomor rekening bank milik toko untuk pembayaran transfer bank dari pembeli.",
  "Akun Mengantar milikmu sendiri bila kamu menjual barang fisik (wajib untuk ongkir dan pengiriman, dengan atau tanpa COD).",
] as const;

export default function CaraMulaiPage() {
  return (
    <div className="flex flex-col gap-10 pt-8 sm:gap-14 sm:pt-12">
      <section className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-10">
        <div className="grid gap-4">
          <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            Dari undangan sampai pesanan pertama
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            Pada tahap awal, pembukaan toko baru dilakukan lewat undangan. Begitu tokomu dibuat, masa coba{" "}
            {PLAN_TRIAL_DAYS} hari langsung berjalan dengan semua fitur terbuka.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={SITE.contact.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: "lg" }), "site-icon-host min-h-11 w-fit px-5 text-sm font-semibold")}
            >
              <ChatIcon className="size-4" />
              Chat WhatsApp
              <ArrowRightIcon className="size-4" />
            </a>
            <Link
              href="/harga"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4 hover:text-(--primary-hover)"
            >
              Lihat harga &amp; PPN
            </Link>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl bg-white shadow-xs">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
          <img
            src={castOpenShop.src}
            width={castOpenShop.width}
            height={castOpenShop.height}
            alt="Rani membuka toko pakaian kasual modern sambil memegang tablet di sebelah rak kayu"
            className="block aspect-4/3 h-auto w-full object-cover"
          />
        </div>
      </section>

      <section aria-labelledby="langkah-mulai" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:gap-5 sm:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="langkah-mulai" className="text-2xl font-bold tracking-tight sm:text-3xl">
            Empat langkah membuka toko
          </h2>
          <span className="text-sm font-medium text-muted-foreground">Masa coba {PLAN_TRIAL_DAYS} hari langsung aktif</span>
        </div>

        {/* Animated shop-opening progression bar aligned to 4 step stops (desktop) */}
        <div className="site-flow-host hidden rounded-2xl bg-white px-5 py-3.5 shadow-2xs md:block" aria-hidden="true">
          <svg viewBox="0 0 1000 28" className="block h-7 w-full text-primary">
            <line x1="125" y1="14" x2="875" y2="14" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" strokeLinecap="round" />
            <line
              x1="125"
              y1="14"
              x2="875"
              y2="14"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              className="site-flow-dash site-flow-dash-run"
            />
            {[125, 375, 625, 875].map((cx) => (
              <circle key={cx} cx={cx} cy="14" r="7" fill="#ffffff" stroke="currentColor" strokeWidth="3" />
            ))}
            <circle cx="125" cy="14" r="5" fill="currentColor" className="site-flow-pulse-lg" />
          </svg>
          <div className="mt-1 grid grid-cols-4 text-center text-xs font-semibold text-muted-foreground">
            <span>01 Undangan</span>
            <span>02 Tata toko</span>
            <span>03 Rekening &amp; Mengantar</span>
            <span>04 Mulai jualan</span>
          </div>
        </div>

        <ol className="grid gap-3.5 md:grid-cols-2">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <li key={step.number} className="site-icon-host grid content-start gap-2.5 rounded-2xl bg-white p-5 shadow-xs sm:p-6">
                <div className="flex items-center justify-between">
                  <div className="inline-flex size-10 items-center justify-center rounded-lg bg-(--accent) text-primary">
                    <Icon className="size-5" />
                  </div>
                  <span className="text-sm font-bold text-primary tabular-nums">Langkah {step.number}</span>
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{step.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{step.body}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="yang-disiapkan" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid gap-5 rounded-2xl bg-white p-5 shadow-xs sm:p-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="grid gap-3.5">
            <h2 id="yang-disiapkan" className="text-xl font-bold tracking-tight sm:text-2xl">
              Yang perlu kamu siapkan
            </h2>
            <ul className="grid gap-2.5">
              {CHECKLIST.map((item) => (
                <li key={item} className="site-icon-host flex items-start gap-2.5 text-sm leading-relaxed text-foreground sm:text-base">
                  <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid content-start gap-3 border-t border-border pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <h3 className="text-lg font-semibold text-foreground">Setelah masa coba {PLAN_TRIAL_DAYS} hari</h3>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Kamu bisa memilih durasi langganan mulai {formatIdr(STARTING_TERM.baseIdr)}/bulan ({VAT_NOTE}), dibayar
              lewat transfer bank tanpa potongan penjualan.
            </p>
            <Link
              href="/harga"
              className="site-icon-host inline-flex min-h-10 w-fit items-center gap-1.5 text-sm font-semibold text-primary hover:text-(--primary-hover)"
            >
              Lihat daftar harga lengkap
              <ArrowRightIcon className="size-4" />
            </Link>
          </div>
        </div>
      </section>

      <InviteCta
        title="Mau mulai dengan masa coba 14 hari?"
        body="Kirim pesan ke tim kami lewat WhatsApp atau email untuk meminta undangan pembukaan toko."
      />
    </div>
  );
}
