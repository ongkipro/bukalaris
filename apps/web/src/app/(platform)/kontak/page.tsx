import { ArrowRightIcon, ChatIcon, MailIcon } from "@/components/site/icons";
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

export default function KontakPage() {
  const loginUrl = sellerLoginUrl();

  return (
    <div className="flex flex-col gap-12 pt-10 pb-16 sm:gap-14 sm:pt-14 sm:pb-20">
      <section className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8">
        <h1 className="max-w-3xl text-3xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
          Hubungi tim Bukalaris
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
          Pembukaan toko baru saat ini dilakukan lewat undangan. Kirim pesan lewat WhatsApp atau email, lalu sebutkan
          nama toko dan jenis barang yang kamu jual.
        </p>
      </section>

      <section aria-label="Saluran kontak" className="mx-auto grid w-full max-w-6xl gap-4 px-4 sm:px-8 md:grid-cols-2">
        <article className="grid content-between gap-6 rounded-xl bg-white p-6 shadow-xs sm:p-8">
          <div className="grid gap-3">
            <div className="inline-flex size-11 items-center justify-center rounded-lg bg-(--accent) text-primary">
              <ChatIcon className="size-5" />
            </div>
            <h2 className="text-xl font-bold tracking-tight">WhatsApp</h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Cara paling cepat untuk meminta undangan buka toko atau menanyakan kesiapan pengiriman dan pembayaran.
            </p>
            <p className="text-lg font-semibold text-foreground tabular-nums">{SITE.contact.whatsappDisplay}</p>
          </div>
          <div>
            <a
              href={SITE.contact.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: "lg" }), "min-h-11 px-5 text-sm font-semibold")}
            >
              Chat lewat WhatsApp
              <ArrowRightIcon className="size-4" />
            </a>
          </div>
        </article>

        <article className="grid content-between gap-6 rounded-xl bg-white p-6 shadow-xs sm:p-8">
          <div className="grid gap-3">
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
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
            >
              Kirim email
              <ArrowRightIcon className="size-4" />
            </a>
          </div>
        </article>
      </section>

      <section aria-labelledby="info-tambahan" className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        <div className="grid gap-6 rounded-xl bg-white p-6 shadow-xs sm:p-8 md:grid-cols-2 md:gap-8">
          <div className="grid content-start gap-2">
            <h2 id="info-tambahan" className="text-lg font-bold tracking-tight">
              Sudah punya akun penjual?
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              Jika tokomu sudah aktif, kamu bisa langsung masuk ke Seller Admin untuk mengelola produk, pesanan, dan
              pengiriman.
            </p>
            <div className="pt-2">
              <a
                href={loginUrl}
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
              >
                Masuk ke Seller Admin
                <ArrowRightIcon className="size-4" />
              </a>
            </div>
          </div>

          <div className="grid content-start gap-2 border-t border-border pt-6 md:border-t-0 md:border-l md:pt-0 md:pl-8">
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
