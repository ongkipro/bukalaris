import { ArrowRightIcon, ChatIcon, CheckIcon, MailIcon, StoreIcon } from "@/components/site/icons";
import { InviteCta } from "@/components/site/invite-cta";
import { sellerLoginUrl, SITE, siteMetadata } from "@/components/site/site-config";
import { SitePageHeader } from "@/components/site/site-page-header";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import type { Metadata } from "next";

export function generateMetadata(): Metadata {
  return siteMetadata({
    path: "/kontak",
    title: "Kontak Bukalaris - Minta Undangan Buka Toko Online Sekarang",
    description:
      "Hubungi tim Bukalaris lewat WhatsApp 0821-3609-3430 atau email agent@teman.asia untuk meminta undangan buka toko online dan mulai masa coba 14 hari.",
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
    <div className="flex flex-col">
      {/* Slim white header without forced split hero photo */}
      <SitePageHeader
        crumbs={[{ label: "Kontak" }]}
        title="Hubungi tim Bukalaris"
        lead="Pembukaan toko baru saat ini dilakukan lewat undangan. Sebutkan nama toko, jenis barang, dan kebutuhan pengiriman saat menghubungi kami."
      >
        <ul className="grid gap-2 pt-1 text-base text-slate-900 sm:grid-cols-3 sm:gap-4">
          {MESSAGE_TIPS.map((tip) => (
            <li key={tip} className="site-icon-host flex items-start gap-2">
              <CheckIcon className="mt-1 size-4.5 shrink-0 text-primary" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>
      </SitePageHeader>

      {/* Full-bleed soft tint band: unboxed contact details (plain channels so closing band holds the single WA CTA) */}
      <section aria-label="Saluran kontak" className="w-full bg-(--site-tint) py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 sm:px-8 md:grid-cols-2 md:gap-12">
          <article className="site-icon-host grid content-start gap-2.5">
            <div className="flex items-center gap-2.5 text-primary">
              <ChatIcon className="size-5" />
              <h2 className="text-xl font-bold tracking-[-0.02em] text-slate-900">WhatsApp</h2>
            </div>
            <p className="text-base leading-relaxed text-muted-foreground">
              Untuk meminta undangan buka toko atau menanyakan kesiapan pengiriman dan pembayaran.
            </p>
            <p className="text-lg font-bold text-slate-900 tabular-nums">{SITE.contact.whatsappDisplay}</p>
          </article>

          <article className="site-icon-host grid content-start gap-2.5 border-t border-border pt-8 md:border-t-0 md:border-l md:pt-0 md:pl-12">
            <div className="flex items-center gap-2.5 text-primary">
              <MailIcon className="size-5" />
              <h2 className="text-xl font-bold tracking-[-0.02em] text-slate-900">Email</h2>
            </div>
            <p className="text-base leading-relaxed text-muted-foreground">
              Cocok untuk permintaan undangan, pertanyaan soal tagihan langganan, atau keperluan administratif lainnya.
            </p>
            <p className="text-lg font-bold text-slate-900 [overflow-wrap:anywhere]">{SITE.contact.email}</p>
          </article>
        </div>
      </section>

      {/* Pure white band: existing seller login + operator details */}
      <section aria-labelledby="info-tambahan" className="w-full bg-white py-10 sm:py-14">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 sm:px-8 md:grid-cols-2 md:gap-12">
          <div className="site-icon-host grid content-start gap-3">
            <div className="flex items-center gap-2 text-primary">
              <StoreIcon className="size-5" />
              <h2 id="info-tambahan" className="text-xl font-bold tracking-[-0.02em] text-slate-900">
                Sudah punya akun penjual?
              </h2>
            </div>
            <p className="text-base leading-relaxed text-muted-foreground">
              Jika tokomu sudah aktif, kamu bisa langsung masuk ke Seller Admin untuk mengelola produk, pesanan, dan
              pengiriman.
            </p>
            <div className="pt-1">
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

          <div className="grid content-start gap-3 border-t border-border pt-8 md:border-t-0 md:border-l md:pt-0 md:pl-12">
            <h2 className="text-xl font-bold tracking-[-0.02em] text-slate-900">Pengelola</h2>
            <p className="text-base leading-relaxed text-muted-foreground">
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

      {/* Single WhatsApp CTA in closing band consistent with all public pages */}
      <InviteCta
        title="Siap kirim permintaan undangan sekarang?"
        body="Klik tombol di bawah untuk langsung menyapa tim Bukalaris lewat WhatsApp."
        showHowLink
      />
    </div>
  );
}
