import { InviteCta } from "@/components/site/invite-cta";
import { PLAN_TRIAL_DAYS } from "@/components/site/plan";
import { SITE, siteMetadata } from "@/components/site/site-config";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/tentang",
    title: "Tentang — Bukalaris",
    description: "Bukalaris dikembangkan dan dijalankan oleh TEMAN (CV Teknologi Memakmurkan Negeri) di Kota Malang, Jawa Timur.",
  });
}

const PRINCIPLES = [
  {
    title: "Tidak menahan uang penjual",
    body: "Uang transfer pembeli masuk ke rekeningmu sendiri. Uang COD berjalan lewat akun Mengantar milikmu. Bukalaris hanya menyediakan perangkat toko, bukan penampung dana.",
  },
  {
    title: "Satu paket yang jelas",
    body: `Kami memilih satu paket semua fitur tanpa potongan penjualan dan masa coba ${PLAN_TRIAL_DAYS} hari, supaya penjual bisa menghitung biaya bulanan sejak awal tanpa kejutan.`,
  },
  {
    title: "Jujur soal yang sudah ada",
    body: "Kami hanya menuliskan fitur yang memang sudah berjalan. Saat ini pembayaran pembeli memakai transfer bank ke rekening penjual dan COD lewat akun Mengantar milik penjual.",
  },
] as const;

export default function TentangPage() {
  return (
    <div className="flex flex-col gap-12 pt-10 sm:gap-16 sm:pt-14">
      <section className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
        <h1 className="max-w-3xl text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
          Dibuat untuk penjual Indonesia yang ingin pegang kendali tokonya sendiri.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
          Bukalaris ({SITE.domain}) adalah platform toko online dengan alamat toko{" "}
          <span className="font-medium text-foreground">{SITE.storeDomainPattern}</span>. Kami membangunnya agar
          penjual bisa berjualan langsung ke pembeli tanpa harus menitipkan dana penjualan ke platform.
        </p>
      </section>

      <section aria-labelledby="pengelola" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid gap-6 rounded-xl bg-white p-6 shadow-xs sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="grid content-start gap-2">
            <h2 id="pengelola" className="text-xl font-bold tracking-tight sm:text-2xl">
              Siapa yang menjalankan Bukalaris
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Bukalaris dikembangkan dan dijalankan oleh {SITE.company.brand}. Pada tahap awal, pembukaan toko
              dilakukan lewat undangan agar pendampingan penjual baru tetap terjaga.
            </p>
          </div>
          <dl className="grid gap-5 border-t border-border pt-6 text-sm sm:grid-cols-2 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Pengembang &amp; pengelola</dt>
              <dd className="font-semibold text-foreground">
                <a
                  href={SITE.company.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-7 items-center text-primary underline underline-offset-4 hover:text-(--primary-hover)"
                >
                  {SITE.company.brand} (teman.asia)
                </a>
              </dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Badan usaha</dt>
              <dd className="font-semibold text-foreground">{SITE.company.legalName}</dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Domisili</dt>
              <dd className="font-semibold text-foreground">{SITE.company.location}</dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Kontak resmi</dt>
              <dd className="grid gap-0.5 font-medium text-foreground">
                <a href={`mailto:${SITE.contact.email}`} className="inline-flex min-h-7 w-fit items-center text-primary underline underline-offset-4">
                  {SITE.contact.email}
                </a>
                <a
                  href={SITE.contact.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-7 w-fit items-center text-primary underline underline-offset-4 tabular-nums"
                >
                  WhatsApp {SITE.contact.whatsappDisplay}
                </a>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section aria-labelledby="prinsip" className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
        <h2 id="prinsip" className="text-xl font-bold tracking-tight sm:text-2xl">
          Cara kerja yang kami pegang
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {PRINCIPLES.map((item) => (
            <article key={item.title} className="grid content-start gap-2 rounded-xl bg-white p-6 shadow-xs">
              <h3 className="text-lg font-semibold tracking-tight text-foreground">{item.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      <InviteCta
        title="Punya pertanyaan tentang Bukalaris?"
        body="Kamu bisa langsung menyapa tim kami lewat WhatsApp atau email untuk berdiskusi maupun meminta undangan buka toko."
      />
    </div>
  );
}
