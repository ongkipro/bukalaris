"use client";

import { Button, buttonVariants } from "@/components/ui/button";
import { Share2Icon } from "lucide-react";
import { useSyncExternalStore } from "react";

const never = () => () => {};
const look = "border-primary/35 text-primary hover:bg-primary/5 hover:text-primary max-sm:h-11 max-sm:font-medium";

/** The phone's own share sheet beside a copy button. A browser without one, or without JavaScript, gets a link that opens WhatsApp with the same text. */
export function ShareSheet({ title, url, text, label }: { title: string; url?: string; /** For what has no address of its own, such as a code. */ text?: string; /** Names what is shared for a screen reader. */ label: string }) {
  const has = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);
  const inside = <><Share2Icon data-icon="inline-start" aria-hidden />Bagikan</>;
  if (!has) {
    return <a href={`https://wa.me/?text=${encodeURIComponent([text, url].filter(Boolean).join(" "))}`} target="_blank" rel="noopener noreferrer" aria-label={`Bagikan ${label} lewat WhatsApp`} className={buttonVariants({ size: "sm", variant: "outline", className: look })}>{inside}</a>;
  }
  return (
    <Button type="button" size="sm" variant="outline" aria-label={`Bagikan ${label}`} className={look} onClick={() => void navigator.share({ title, ...(url && { url }), ...(text && { text }) }).catch(() => {}) /* closing the sheet is not an error */}>
      {inside}
    </Button>
  );
}
