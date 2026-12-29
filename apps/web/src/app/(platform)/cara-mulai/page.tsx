import { ArrowRightIcon, ChatIcon, CheckIcon } from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import { formatIdr, PLAN_TRIAL_DAYS, STARTING_TERM, VAT_NOTE } from "@/components/site/plan";
import sceneOpenShop from "@/components/site/scene-open-shop.webp";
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
    title: "Minta undangan",
    body: `Hubungi kami lewat WhatsApp (${SITE.contact.whatsappDisplay}) atau email (${SITE.contact.email}). Sebutkan nama tokomu dan jenis barang yang kamu jual.`,
  },
  {
    number: "02",
    title: "Aktifkan akun & tata tokomu",
    body: `Setelah undangan dikirim, masuk ke Seller Admin. Unggah produk, pilih tema bawaan, dan cek tampilan tokomu di ${SITE.storeDomainPattern}.`,
  },
  {
    number: "03",
    title: "Pasang rekening & akun Mengantar",
    body: "Tambahkan nomor rekening tokomu untuk menerima transfer bank pembeli. Bila menjual barang fisik, hubungkan akun Mengantar milikmu untuk ongkir dan COD.",
  },
  {
    number: "04",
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
    <div className="flex flex-col gap-14 pt-10 sm:gap-16 sm:pt-14">
      <section className="mx-auto grid w-full max-w-6xl items-center gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
        <div className="grid gap-4">
          <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            Dari undangan sampai pesanan pertama
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            Pada tahap awal, pembukaan toko baru dilakukan lewat undangan. Begitu tokomu dibuat, masa coba{" "}
            {PLAN_TRIAL_DAYS} hari langsung berjalan dengan semua fitur terbuka.
          </p>
          <a
            href={SITE.contact.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ size: "lg" }), "min-h-11 w-fit px-5 text-sm font-semibold")}
          >
            <ChatIcon className="size-4" />
            Chat WhatsApp
          </a>
        </div>

        <div className="overflow-hidden rounded-xl shadow-xs">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
          <img
            src={sceneOpenShop.src}
            width={sceneOpenShop.width}
            height={sceneOpenShop.height}
            alt="Ilustrasi pemilik toko membuka butik pakaian kasual modern sambil memegang tablet"
            className="block aspect-4/3 h-auto w-full object-cover"
          />
        </div>
      </section>

      <section aria-labelledby="langkah-mulai" className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
        <h2 id="langkah-mulai" className="text-2xl font-bold tracking-tight sm:text-3xl">
          Empat langkah membuka toko
        </h2>
        <ol className="grid gap-4 md:grid-cols-2">
          {STEPS.map((step) => (
            <li key={step.number} className="grid content-start gap-2 rounded-xl bg-white p-6 shadow-xs">
              <span className="text-sm font-bold text-primary tabular-nums">Langkah {step.number}</span>
              <h3 className="text-lg font-semibold tracking-tight text-foreground">{step.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="yang-disiapkan" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid gap-6 rounded-xl bg-white p-6 shadow-xs sm:p-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="grid gap-4">
            <h2 id="yang-disiapkan" className="text-2xl font-bold tracking-tight">
              Yang perlu kamu siapkan
            </h2>
            <ul className="grid gap-3">
              {CHECKLIST.map((item) => (
                <li key={item} className="flex items-start gap-3 text-sm leading-relaxed text-foreground sm:text-base">
                  <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="grid content-start gap-3 border-t border-border pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <h3 className="text-lg font-semibold text-foreground">Setelah masa coba {PLAN_TRIAL_DAYS} hari</h3>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Kamu bisa memilih durasi langganan mulai {formatIdr(STARTING_TERM.baseIdr)}/bulan ({VAT_NOTE}), dibayar
              lewat transfer bank tanpa potongan penjualan.
            </p>
            <Link
              href="/harga"
              className="inline-flex min-h-9 w-fit items-center gap-1.5 text-sm font-semibold text-primary hover:text-(--primary-hover)"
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
