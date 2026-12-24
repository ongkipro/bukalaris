import { cn } from "cn";
import { DummyImage } from "./dummy-image";

/** A product's cover beside its name. `src` is one of our own image routes; the name stands next to it, so the picture itself is decoration. `seed`: the product id, for the drawing of a product without a photo. */
export function Thumb({ src, seed, className }: { src: string | null | undefined; seed?: number; className?: string }) {
  const box = cn("size-10 shrink-0 rounded-md bg-muted", className);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- served by our own media route at the needed width
    <img src={src} alt="" width={40} height={40} loading="lazy" className={cn(box, "object-cover")} />
  ) : (
    <DummyImage seed={seed} className={cn("size-10 shrink-0 rounded-md", className)} />
  );
}
