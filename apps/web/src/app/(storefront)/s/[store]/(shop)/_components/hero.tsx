import { buttonVariants } from "@/components/ui/button";
import type { Cover } from "@bukalaris/db";
import Link from "next/link";
import { StoreImage } from "./store-image";

/**
 * Etalase: the store's promo picture with its own words beside it (under it on a phone), on the home and the promo page. The picture is cut to 9:4
 * at its right end, because a wide promo picture usually keeps the left for a text. `imageBase`: see ProductGrid; `linked`: the picture opens the promo page.
 */
export function Hero({ base, imageBase = base, image, title, subtitle, ctaLabel, ctaHref, as: Heading, linked, className = "" }: {
  base: string;
  imageBase?: string;
  image: Cover | null;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  as: "h1" | "h2";
  linked?: boolean;
  className?: string;
}) {
  const picture = image && <StoreImage base={imageBase} image={image} sizes="(min-width: 1152px) 720px, (min-width: 816px) 65vw, 100vw" priority className="aspect-[9/4] w-full object-right @2xl:rounded-lg" />;
  return (
    <div className={`grid gap-4 ${image ? "@3xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @3xl:items-center @3xl:gap-10" : ""} ${className}`}>
      {picture && (
        <div className="-mx-4 @2xl:mx-0 @3xl:order-last">
          {linked ? <Link href={`${base}/promo`} aria-label={title} data-testid="promo-strip" className="block -outline-offset-2!">{picture}</Link> : picture}
        </div>
      )}
      <div className="grid justify-items-start gap-2">
        <Heading className="text-xl leading-tight font-semibold tracking-tight text-balance wrap-anywhere @3xl:text-3xl">{title}</Heading>
        {subtitle && <p className="max-w-prose text-sm leading-relaxed text-pretty wrap-anywhere text-muted-foreground">{subtitle}</p>}
        {ctaLabel && ctaHref && <Link href={`${base}${ctaHref}`} className={buttonVariants({ className: "mt-2 h-11 px-5" })}>{ctaLabel}</Link>}
      </div>
    </div>
  );
}
