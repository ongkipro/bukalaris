import { buttonVariants } from "@/components/ui/button";
import { rupiah } from "@/lib/format";
import { canonicalSlug, type Cover } from "@bukalaris/db";
import { InfoIcon } from "lucide-react";
import Link from "next/link";
import { StoreImage } from "./store-image";

export type CardProduct = { id: number; catalogId: string; title: string; slug: string | null; minPrice: number | null };

/** Card width in the responsive theme: 2 columns, 3 from a 672px container (704px viewport), 4 from 1024px (1072px), capped by the 72rem wrap. */
const CARD_SIZES = "(min-width: 1072px) 261px, (min-width: 704px) 33vw, 50vw";

/** Container-query grid: 2 columns in the 480px mobile theme, up to 4 in the responsive theme. */
/** `imageBase`: where a product's images are served, when not under `base` (the seller theme preview: Seller Admin's own image route, T-143). */
export function ProductGrid({ base, products, covers, priorityCount = 4, imageBase }: {
  base: string;
  products: CardProduct[];
  covers: Map<number, Cover>;
  priorityCount?: number;
  imageBase?: (productId: number) => string;
}) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-6 @2xl:grid-cols-3 @2xl:gap-x-5 @5xl:grid-cols-4" data-testid="product-grid">
      {products.map((p, i) => (
        <li key={p.id}>
          <Link
            href={`${base}/products/${canonicalSlug(p)}`}
            className="group block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <StoreImage base={imageBase?.(p.id) ?? base} image={covers.get(p.id)} sizes={CARD_SIZES} priority={i < priorityCount} className="aspect-square w-full rounded-lg" />
            <h3 className="mt-3 line-clamp-2 text-sm leading-snug font-medium text-balance decoration-primary group-hover:underline @2xl:text-base">{p.title}</h3>
            <p className="mt-1 text-sm tabular-nums text-foreground/80">{rupiah(p.minPrice)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** D-51: a refused or used-up cursor shows page one with this note. Information, not an error: a neutral `role="status"`. */
export function GridNotice({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

/** D-51 grid paging: plain links, so it works without JavaScript and crawlers reach every page; "first" only past page one. */
export function GridPager({ first, next }: { first?: string; next?: string }) {
  if (!first && !next) return null;
  return (
    <nav aria-label="Halaman produk" className="flex flex-wrap items-center gap-3">
      {first && <Link href={first} className={buttonVariants({ variant: "outline", size: "lg" })}>Kembali ke awal</Link>}
      {next && <Link href={next} rel="next" className={`${buttonVariants({ variant: "outline", size: "lg" })} ml-auto`}>Produk berikutnya</Link>}
    </nav>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
