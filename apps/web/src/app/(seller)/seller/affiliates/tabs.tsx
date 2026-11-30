import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";

const TABS = [
  { href: "/seller/affiliates", label: "Program" },
  { href: "/seller/affiliates/members", label: "Afiliator" },
  { href: "/seller/affiliates/statement", label: "Tagihan komisi" },
] as const;

/** The three affiliate screens as one URL-addressable strip (same pattern as the order status filter). */
export function AffiliateTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Menu afiliasi" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined} className={buttonVariants({ variant: t.href === current ? "default" : "outline", size: "sm" })}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** Stated on every money screen of the programme (ADR-0015 decision 1, C-A5). */
export function SellerPaysNote() {
  return (
    <p role="note" data-testid="seller-pays" className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
      Komisi afiliasi adalah kewajiban toko Anda kepada afiliator. Toko membayarnya sendiri lewat transfer bank di luar Bukalaris, lalu mencatat transfernya di sini.
      Bukalaris tidak memegang, tidak menjamin dan tidak menalangi komisi.
    </p>
  );
}
