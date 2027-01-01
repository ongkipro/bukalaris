import castContactWave from "@/components/site/cast-contact-wave.webp";
import { ArrowRightIcon, ChatIcon, CheckIcon, MailIcon, StoreIcon } from "@/components/site/icons";
import { sellerLoginUrl, SITE, siteMetadata } from "@/components/site/site-config";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/kontak",
    title: "Kontak — Bukalaris",
    description: `Hubungi tim Bukalaris lewat WhatsApp ${SITE.contact.whatsappDisplay} atau email ${SITE.contact.email} untuk meminta undangan buka toko.`,
  });
}

const MESSAGE_TIPS = [
  "Nama toko yang ingin kamu pakai",
  "Jenis produk yang dijual (fisik atau digital)",
  "Kebutuhan pengiriman (transfer bank saja atau juga COD)",
] as const;

export default function KontakPage() {
  const loginUrl = sellerLoginUrl();

  return (
    <div className="flex flex-col gap-10 pt-8 pb-12 sm:gap-12 sm:pt-12 sm:pb-16">
      {/* Split hero with Rani welcoming new sellers + quick checklist of what to mention */}
      <section className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10">
        <div className="grid gap-4">
          <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
            Hubungi tim Bukalaris
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            Pembukaan toko baru saat ini dilakukan lewat undangan. Kirim pesan lewat WhatsApp atau email, lalu sebutkan
            nama toko dan jenis barang yang kamu jual.
          </p>
          <ul className="grid gap-2 border-t border-border pt-3.5 text-sm text-foreground">
            {MESSAGE_TIPS.map((tip) => (
              <li key={tip} className="site-icon-host flex items-center gap-2">
                <CheckIcon className="size-4.5 shrink-0 text-primary" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="overflow-hidden rounded-2xl bg-white shadow-xs">
          {/* eslint-disable-next-line @next/next/no-img-element -- local static WebP import */}
          <img
            src={castContactWave.src}
            width={castContactWave.width}
            height={castContactWave.height}
            alt="Rani melambaikan tangan dengan ramah sambil memegang ponsel"
            className="block aspect-4/3 h-auto w-full object-cover"
          />
        </div>
      </section>

      <section aria-label="Saluran kontak" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8 md:grid-cols-2">
        <article className="site-icon-host grid content-between gap-5 rounded-2xl bg-white p-5 shadow-xs sm:p-7">
          <div className="grid gap-2.5">
            <div className="inline-flex size-11 items-center justify-center rounded-lg bg-(--accent) text-primary">
              <ChatIcon className="size-5" />
            </div>
            <h2 className="text-xl font-bold tracking-tight">WhatsApp</h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Untuk meminta undangan buka toko atau menanyakan kesiapan pengiriman dan pembayaran.
            </p>
            <p className="text-lg font-semibold text-foreground tabular-nums">{SITE.contact.whatsappDisplay}</p>
          </div>
          <div>
            <a
              href={SITE.contact.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: "lg" }), "site-icon-host min-h-11 px-5 text-sm font-semibold")}
            >
              Chat lewat WhatsApp
              <ArrowRightIcon className="size-4" />
            </a>
          </div>
        </article>

        <article className="site-icon-host grid content-between gap-5 rounded-2xl bg-white p-5 shadow-xs sm:p-7">
          <div className="grid gap-2.5">
            <div className="inline-flex size-11 items-center justify-center rounded-lg bg-(--accent) text-primary">
              <MailIcon className="size-5" />
            </div>
            <h2 className="text-xl font-bold tracking-tight">Email</h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Cocok untuk permintaan undangan, pertanyaan soal tagihan langganan, atau keperluan administratif lainnya.
            </p>
            <p className="text-lg font-semibold text-foreground">{SITE.contact.email}</p>
          </div>
          <div>
            <a
              href={SITE.contact.emailHref}
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "site-icon-host min-h-11 px-5 text-center text-sm font-semibold whitespace-normal",
              )}
            >
              Kirim email
              <ArrowRightIcon className="size-4" />
            </a>
          </div>
        </article>
      </section>

      <section aria-labelledby="info-tambahan" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid gap-5 rounded-2xl bg-white p-5 shadow-xs sm:p-8 md:grid-cols-2 md:gap-8">
          <div className="site-icon-host grid content-start gap-2">
            <div className="flex items-center gap-2 text-primary">
              <StoreIcon className="size-5" />
              <h2 id="info-tambahan" className="text-lg font-bold tracking-tight text-foreground">
                Sudah punya akun penjual?
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Jika tokomu sudah aktif, kamu bisa langsung masuk ke Seller Admin untuk mengelola produk, pesanan, dan
              pengiriman.
            </p>
            <div className="pt-2">
              <a
                href={loginUrl}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "site-icon-host min-h-11 px-5 text-center text-sm font-semibold whitespace-normal",
                )}
              >
                Masuk ke Seller Admin
                <ArrowRightIcon className="size-4" />
              </a>
            </div>
          </div>

          <div className="grid content-start gap-2 border-t border-border pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-8">
            <h2 className="text-lg font-bold tracking-tight">Pengelola</h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              {SITE.name} dikembangkan dan dijalankan oleh{" "}
              <a
                href={SITE.company.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block py-1 font-medium text-primary underline underline-offset-4"
              >
                {SITE.company.brand}
              </a>{" "}
              ({SITE.company.legalName}), {SITE.company.location}.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
