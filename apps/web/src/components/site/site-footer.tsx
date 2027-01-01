import { Logo } from "@/components/brand/logo";
import Link from "next/link";
import { LEGAL_NAV, SITE } from "./site-config";

const PRODUCT_LINKS = [
  { href: "/fitur", label: "Fitur" },
  { href: "/fitur/pengiriman-cod", label: "Pengiriman & COD" },
  { href: "/harga", label: "Harga" },
  { href: "/cara-mulai", label: "Cara Mulai" },
] as const;

const COMPANY_LINKS = [
  { href: "/tentang", label: "Tentang" },
  { href: "/kontak", label: "Kontak" },
] as const;

export function SiteFooter({ loginUrl, affiliateUrl }: { loginUrl: string; affiliateUrl: string }) {
  return (
    <footer className="mt-auto border-t border-white/12 bg-(--site-deep) py-8 text-white sm:py-11">
      <div className="mx-auto grid w-full max-w-6xl gap-7 px-4 sm:px-8 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)]">
        <div className="grid content-start gap-2.5">
          <Logo className="h-6 text-white" />
          <p className="text-base font-semibold text-white">{SITE.slogan}</p>
          <p className="max-w-sm text-sm leading-relaxed text-(--shell-muted)">
            Platform toko online untuk penjual di Indonesia. Dikembangkan dan dijalankan oleh{" "}
            <a
              href={SITE.company.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block py-0.5 font-medium text-white underline decoration-white/35 underline-offset-4 hover:decoration-white"
            >
              {SITE.company.brand}
            </a>{" "}
            ({SITE.company.legalName}), {SITE.company.location}.
          </p>
          <p className="text-xs leading-relaxed text-(--shell-muted) tabular-nums">
            Email: {SITE.contact.email} · WhatsApp: {SITE.contact.whatsappDisplay}
          </p>
        </div>

        {/* Two compact columns even on phones so the footer stays short and scannable */}
        <div className="grid grid-cols-2 gap-6 sm:gap-8">
          <nav aria-label="Tautan produk" className="grid content-start gap-0.5">
            <p className="mb-1 text-xs font-semibold text-white/80">Produk</p>
            {PRODUCT_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-9 w-fit items-center text-sm text-(--shell-muted) transition-colors hover:text-white"
              >
                {item.label}
              </Link>
            ))}
            <a
              href={loginUrl}
              className="inline-flex min-h-9 w-fit items-center text-sm text-(--shell-muted) transition-colors hover:text-white"
            >
              Masuk penjual
            </a>
            <a
              href={affiliateUrl}
              className="inline-flex min-h-9 w-fit items-center text-sm text-(--shell-muted) transition-colors hover:text-white"
            >
              Masuk afiliator
            </a>
          </nav>

          <nav aria-label="Perusahaan dan ketentuan" className="grid content-start gap-0.5">
            <p className="mb-1 text-xs font-semibold text-white/80">Perusahaan &amp; Legal</p>
            {COMPANY_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-9 w-fit items-center text-sm text-(--shell-muted) transition-colors hover:text-white"
              >
                {item.label}
              </Link>
            ))}
            {LEGAL_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-9 w-fit items-center text-sm text-(--shell-muted) transition-colors hover:text-white"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}
