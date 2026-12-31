import { cn } from "cn";
import { WORDMARK } from "./wordmark-path";

/** The Bukalaris logo (D-119) in the colour of the text around it. Set the height; the width follows. Never on a page of a store: that shows the store's own logo (D-69). */
export function Logo({ className }: { className?: string }) {
  return (
    <svg role="img" aria-label="Bukalaris" viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`} className={cn("h-4.5 w-auto shrink-0", className)}>
      <path fill="currentColor" d={WORDMARK.path} />
    </svg>
  );
}
