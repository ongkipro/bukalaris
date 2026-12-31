import { buttonVariants } from "@/components/ui/button";
import type { Cover } from "@bukalaris/db";
import Link from "next/link";
import { StoreImage } from "./store-image";

/**
 * Etalase: the store's promo picture with its own words beside it (under it on a phone), on the home and the promo page. The picture is cut to 9:4
 * at its right end, because a wide promo picture usually keeps the left for a text. `imageBase`: see ProductGrid; `linked`: the picture opens the promo page.
 */
export function Hero({ base, imageBase = base, image, title, subtitle, ctaLabel, ctaHref, as: Heading, linked, sizes = "(min-width: 1152px) 720px, (min-width: 816px) 60vw, 100vw", className = "" }: {
  base: string;
  imageBase?: string;
  image: Cover | null;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  as: "h1" | "h2";
  linked?: boolean;
  sizes?: string;
  className?: string;
}) {
  const picture = image && <StoreImage base={imageBase} image={image} sizes={sizes} priority className="aspect-[12/5] w-full object-right @2xl:rounded-lg @3xl:aspect-[9/4]" />;
  return (
    <div className={`grid gap-4 ${image ? "@3xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] @3xl:items-center @3xl:gap-8 @5xl:gap-12" : ""} ${className}`}>
      {picture && (
        <div className="-mx-(--sf-gutter) @2xl:mx-0 @3xl:order-last">
          {linked ? <Link href={`${base}/promo`} aria-label={title} data-testid="promo-strip" className="block -outline-offset-2!">{picture}</Link> : picture}
        </div>
      )}
      <div className="grid justify-items-start gap-2.5">
        <Heading className="text-2xl leading-[1.15] font-semibold tracking-tight text-balance wrap-anywhere @5xl:text-3xl">{title}</Heading>
        {subtitle && <p className="max-w-prose text-sm leading-relaxed text-pretty wrap-anywhere text-muted-foreground @5xl:text-[0.9375rem]">{subtitle}</p>}
        {ctaLabel && ctaHref && <Link href={`${base}${ctaHref}`} className={buttonVariants({ className: "mt-1 h-11 px-6" })}>{ctaLabel}</Link>}
      </div>
    </div>
  );
}
