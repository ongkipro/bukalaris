import { ReviewText, STAR, Stars } from "@/components/review";
import { buttonVariants } from "@/components/ui/button";
import { angka, nilai, tanggalSaja } from "@/lib/format";
import type { ProductReviews } from "@bukalaris/db";
import { StarIcon } from "lucide-react";
import Link from "next/link";

/** Average and count beside the title, leading to the reviews (T-170). Drawn only when shown reviews exist. */
export function RatingLink({ average, count }: ProductReviews) {
  return (
    <a href="#ulasan" className="inline-flex min-h-8 w-fit items-center gap-1.5 rounded-sm text-sm underline-offset-4 hover:underline" data-testid="rating-link">
      <StarIcon className={`size-4 ${STAR}`} aria-hidden />
      <span className="font-semibold tabular-nums"><span className="sr-only">Nilai rata-rata </span>{nilai(average)}<span className="sr-only"> dari 5</span></span>
      <span className="text-muted-foreground">({angka(count)} ulasan)</span>
    </a>
  );
}

/** Etalase draws the distribution from this many reviews on; under it the bars compare nothing. */
const ENOUGH = 10;

/** SF-05 reviews (T-170): average, distribution and one page of the newest shown reviews. `path`: the product page, for the page links. */
export function ReviewSection({ average, count, distribution, reviews, page, pages, path, butik = false }: ProductReviews & { path: string; butik?: boolean }) {
  const pageHref = (n: number) => `${path}${n > 1 ? `?ulasan=${n}` : ""}#ulasan`;
  const pageLink = buttonVariants({ variant: "outline", size: "lg", className: "h-11" });
  return (
    <section id="ulasan" aria-labelledby="ulasan-heading" className={`grid scroll-mt-28 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @3xl:gap-10 @5xl:gap-12 ${butik ? "gap-6 border-t pt-6 @3xl:pt-8" : "gap-6 border-t border-border pt-(--sf-section)"}`} data-testid="product-reviews">
      <div className={`grid content-start ${butik ? "gap-4" : "gap-2"}`}>
        <h2 id="ulasan-heading" className={`font-semibold tracking-tight ${butik ? "text-lg @2xl:text-xl" : "text-lg @3xl:text-xl"}`}>Ulasan pembeli</h2>
        <p className="flex items-center gap-2">
          <StarIcon className={`${butik ? "size-7" : "size-5"} ${STAR}`} aria-hidden />
          <span className={`tracking-tight tabular-nums ${butik ? "text-3xl font-bold" : "text-2xl font-semibold"}`} data-testid="rating-average">{nilai(average)}</span>
          <span className="text-sm text-muted-foreground">dari 5{butik ? " · " : ", "}{angka(count)} ulasan</span>
        </p>
        {(butik || count >= ENOUGH) && (
          <ul className="grid max-w-sm gap-1.5 text-sm tabular-nums" aria-label="Sebaran nilai">
            {distribution.map((d) => (
              <li key={d.rating} className="grid grid-cols-[4.25rem_minmax(0,1fr)_minmax(1.5rem,auto)] items-center gap-2">
                <span className="text-muted-foreground">{d.rating} bintang</span>
                {/* An SVG width is an attribute, not an inline style, which the CSP refuses. */}
                <svg aria-hidden viewBox="0 0 100 1" preserveAspectRatio="none" className="h-2 w-full rounded-full bg-muted">
                  <rect width={(d.count / count) * 100} height="1" className={STAR} />
                </svg>
                <span className="text-right">{angka(d.count)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="grid content-start gap-5">
        <ul className="divide-y">
          {reviews.map((r, i) => (
            <li key={i} className="grid gap-2 py-5 first:pt-0" data-testid="product-review">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Stars rating={r.rating} bare={!butik} />
                <span className="min-w-0 font-medium break-words">{r.buyerName ?? "Pembeli"}</span>
                <time dateTime={r.createdAt.toISOString()} className={`text-muted-foreground ${butik ? "text-xs" : ""}`}>{tanggalSaja(r.createdAt)}</time>
              </p>
              <ReviewText body={r.body} reply={r.reply} />
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Halaman ulasan" className="flex flex-wrap items-center gap-3 text-sm">
            {page > 1 && <Link href={pageHref(page - 1)} rel="prev" className={pageLink}>Lebih baru</Link>}
            <span className="tabular-nums text-muted-foreground">Halaman {page} dari {pages}</span>
            {page < pages && <Link href={pageHref(page + 1)} rel="next" className={pageLink}>Lebih lama</Link>}
          </nav>
        )}
      </div>
    </section>
  );
}

/** schema.org properties of the shown reviews, for the product's structured data: what the page shows, and nothing when it shows no review. */
export function reviewJsonLd({ average, count, reviews }: ProductReviews) {
  const named = reviews.filter((r) => r.buyerName);
  return {
    aggregateRating: { "@type": "AggregateRating", ratingValue: average, reviewCount: count },
    ...(named.length > 0 && {
      review: named.map((r) => ({
        "@type": "Review",
        author: { "@type": "Person", name: r.buyerName },
        datePublished: r.createdAt.toISOString().slice(0, 10),
        reviewRating: { "@type": "Rating", ratingValue: r.rating },
        ...(r.body && { reviewBody: r.body }),
      })),
    }),
  };
}
