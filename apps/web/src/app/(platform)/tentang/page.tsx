import castAboutTeam from "@/components/site/cast-about-team.webp";
import {
  CalendarPlanIcon,
  CompassHonestIcon,
  DirectMoneyIcon,
} from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import { PLAN_TRIAL_DAYS } from "@/components/site/plan";
import { SITE, siteMetadata } from "@/components/site/site-config";
import { SitePageHeader } from "@/components/site/site-page-header";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/tentang",
    title: "Tentang Bukalaris - Platform Toko Online Indonesia oleh TEMAN",
    description:
      "Bukalaris dikembangkan dan dijalankan oleh TEMAN (CV Teknologi Memakmurkan Negeri) di Kota Malang agar penjual memegang kendali penuh atas tokonya.",
  });
}

const PRINCIPLES = [
  {
    icon: DirectMoneyIcon,
    title: "Tidak menahan uang penjual",
    body: "Uang transfer pembeli masuk ke rekeningmu sendiri. Uang COD berjalan lewat akun Mengantar milikmu. Bukalaris hanya menyediakan perangkat toko, bukan penampung dana.",
  },
  {
    icon: CalendarPlanIcon,
    title: "Satu paket yang jelas",
    body: `Kami memilih satu paket semua fitur tanpa potongan penjualan dan masa coba ${PLAN_TRIAL_DAYS} hari, supaya penjual bisa menghitung biaya bulanan sejak awal tanpa kejutan.`,
  },
  {
    icon: CompassHonestIcon,
    title: "Jujur soal yang sudah ada",
    body: "Kami hanya menuliskan fitur yang memang sudah berjalan. Saat ini pembayaran pembeli memakai transfer bank ke rekening penjual dan COD lewat akun Mengantar milik penjual.",
  },
] as const;

export default function TentangPage() {
  return (
    <div className="flex flex-col">
      <SitePageHeader
        crumbs={[{ label: "Tentang" }]}
        title="Dibuat untuk penjual Indonesia yang ingin pegang kendali tokonya sendiri"
        lead={`Bukalaris (${SITE.domain}) adalah platform toko online dengan alamat ${SITE.storeDomainPattern}, agar penjual berjualan langsung tanpa menitipkan dana ke platform.`}
        aside={
          <div className="overflow-hidden rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
            <img
              src={castAboutTeam.src}
              width={castAboutTeam.width}
              height={castAboutTeam.height}
              alt="Rani sebagai pemilik toko, Dito sebagai kurir pengiriman, dan Sinta sebagai pembeli berjualan langsung tanpa perantara penampung dana"
              className="block aspect-4/3 h-auto w-full object-cover"
            />
          </div>
        }
      />

      {/* Full-bleed soft tint band: unboxed operator identity with plain-text official contact */}
      <section aria-labelledby="pengelola" className="w-full bg-(--site-tint) py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="grid content-start gap-2">
            <h2 id="pengelola" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
              Siapa yang menjalankan Bukalaris
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              Bukalaris dikembangkan dan dijalankan oleh {SITE.company.brand}. Pada tahap awal, pembukaan toko
              dilakukan lewat undangan agar pendampingan penjual baru tetap terjaga.
            </p>
          </div>
          <dl className="grid grid-cols-1 gap-5 border-t border-border pt-6 text-base sm:grid-cols-2 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Pengembang &amp; pengelola</dt>
              <dd className="font-semibold text-slate-900">
                <a
                  href={SITE.company.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-8 items-center text-primary underline underline-offset-4 hover:text-(--primary-hover)"
                >
                  {SITE.company.brand} (teman.asia)
                </a>
              </dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Badan usaha</dt>
              <dd className="font-semibold text-slate-900">{SITE.company.legalName}</dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Domisili</dt>
              <dd className="font-semibold text-slate-900">{SITE.company.location}</dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-xs font-medium text-muted-foreground">Kontak resmi</dt>
              <dd className="grid gap-0.5 text-sm font-medium text-slate-900 tabular-nums">
                <span>Email: {SITE.contact.email}</span>
                <span>WhatsApp: {SITE.contact.whatsappDisplay}</span>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Pure white band: unboxed 3-column principles */}
      <section aria-labelledby="prinsip" className="w-full bg-white py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-8">
          <h2 id="prinsip" className="text-2xl font-bold tracking-[-0.02em] text-slate-900 sm:text-3xl">
            Cara kerja yang kami pegang
          </h2>
          <div className="grid gap-8 md:grid-cols-3 md:gap-10">
            {PRINCIPLES.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="site-icon-host grid content-start gap-3">
                  <div className="flex items-center gap-2.5 text-primary">
                    <Icon className="size-5" />
                    <h3 className="text-lg font-semibold tracking-[-0.02em] text-slate-900">{item.title}</h3>
                  </div>
                  <p className="text-base leading-relaxed text-muted-foreground">{item.body}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <InviteCta
        title="Punya pertanyaan tentang Bukalaris?"
        body="Kamu bisa langsung menyapa tim kami lewat WhatsApp untuk berdiskusi maupun meminta undangan buka toko."
        secondaryHref="/kontak"
        secondaryLabel="Lihat halaman kontak"
      />
    </div>
  );
}
