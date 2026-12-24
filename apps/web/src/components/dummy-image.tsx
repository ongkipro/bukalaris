import { cn } from "cn";
import shirt from "./dummy/1.webp";
import bag from "./dummy/2.webp";
import shoe from "./dummy/3.webp";
import parcel from "./dummy/4.webp";
import hoodie from "./dummy/5.webp";
import cap from "./dummy/6.webp";

const ART = [parcel, shirt, bag, shoe, hoodie, cap];

/** Stands in for a product without a photo in the consoles. `seed` (the product id) keeps the same illustration for the same product on every page. */
export function DummyImage({ seed = 0, className }: { seed?: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a few KB from our own build, no resizing needed
  return <img src={ART[Math.abs(seed) % ART.length]!.src} alt="" width={480} height={480} loading="lazy" decoding="async" data-testid="dummy-image" className={cn("block object-cover", className)} />;
}

/** The storefront's stand-in, in the store's own colour: one neutral bag, so a buyer never takes it for the product's photo. */
export function NoPhoto({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden data-testid="dummy-image" className={cn("block", className)}>
      <circle cx="32" cy="32" r="25" fill="currentColor" opacity=".12" />
      <path d="M15 24h34l3 27H12l3-27Zm8 0v-2a9 9 0 0 1 18 0v2h-4v-2a5 5 0 0 0-10 0v2h-4Z" fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
