"use client";

import { Button } from "@/components/ui/button";
import { Share2Icon } from "lucide-react";
import { useSyncExternalStore } from "react";

const never = () => () => {};

/** The phone's own share sheet beside a copy button; drawn only where the browser has one. */
export function ShareSheet({ title, url, text, label }: { title: string; url?: string; /** For what has no address of its own, such as a code. */ text?: string; /** Names what is shared for a screen reader. */ label: string }) {
  const has = useSyncExternalStore(never, () => typeof navigator.share === "function", () => false);
  if (!has) return null;
  return (
    <Button type="button" size="xs" variant="ghost" aria-label={`Bagikan ${label}`} className="text-muted-foreground hover:text-foreground" onClick={() => void navigator.share({ title, ...(url && { url }), ...(text && { text }) }).catch(() => {}) /* closing the sheet is not an error */}>
      <Share2Icon data-icon="inline-start" aria-hidden /><span className="max-sm:sr-only">Bagikan</span>
    </Button>
  );
}
