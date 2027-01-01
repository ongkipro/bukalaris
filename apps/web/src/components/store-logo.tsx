import { LOGO_CLASS, type LogoImage } from "@/lib/media";

// How wide the mark is against its height, for the name beside it (globals.css). Classes, not a style attribute: the security policy refuses one.
const RATIO = ["[--logo-ratio:0.5]", "[--logo-ratio:0.75]", "[--logo-ratio:1]", "[--logo-ratio:1.25]", "[--logo-ratio:1.5]"];

/**
 * A store's logo where the store is named (D-69). A logo about as wide as it is high is a mark without a readable name, so the name stands
 * beside it; a wide one is taken to carry the name itself. The image keeps the name as its text, the visible copy is hidden from readers.
 */
export function StoreLogo({ logo, storeName, testId, priority = false, logoClass = LOGO_CLASS }: { logo: LogoImage; storeName?: string; testId: string; priority?: boolean; logoClass?: string }) {
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-2 sm:[--logo-h:2.5rem] ${RATIO[Math.min(4, Math.max(0, Math.round((logo.width / logo.height) * 4) - 2))]}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off */}
      <img {...logo} alt={storeName} className={`${logoClass} shrink-0`} decoding="async" fetchPriority={priority ? "high" : undefined} data-testid={testId} />
      {logo.width < logo.height * 1.6 && <span aria-hidden className="truncate">{storeName}</span>}
    </span>
  );
}
