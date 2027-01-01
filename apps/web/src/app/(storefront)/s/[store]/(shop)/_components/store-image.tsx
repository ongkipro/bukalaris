import { mediaSrcSet, mediaUrl } from "@/lib/media";
import type { Cover } from "@bukalaris/db";
import { NoPhoto } from "@/components/dummy-image";

/** `sizes`: the image's rendered width per layout, so the browser picks the smallest stored width that covers it. */
type Props = { base: string; image: Cover | null | undefined; sizes: string; priority?: boolean; eager?: boolean; className?: string; fallbackLabel?: string };

/**
 * Product image with reserved space (the stored upright width/height) or an honest placeholder.
 * Plain <img> over the widths rendered at upload (D-54): WebP candidates in `srcset`, the JPEG
 * at the top width as `src`. The Next.js image optimizer is switched off (`images.unoptimized`).
 */
export function StoreImage({ base, image, sizes, priority = false, eager = false, className = "", fallbackLabel = "Belum ada foto" }: Props) {
  if (!image) {
    return (
      <div role="img" aria-label={fallbackLabel} className={`flex items-center justify-center bg-muted text-muted-foreground ${className}`}>
        <NoPhoto className="size-1/2 max-w-40 opacity-50" />
      </div>
    );
  }
  const src = mediaUrl(base, image.id);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off
    <img
      src={src}
      srcSet={mediaSrcSet(src, image.width)}
      sizes={sizes}
      alt={image.alt}
      width={image.width}
      height={image.height}
      loading={priority || eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      className={`bg-muted object-cover ${className}`}
    />
  );
}
