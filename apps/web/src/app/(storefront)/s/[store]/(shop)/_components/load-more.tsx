"use client";

import { buttonVariants } from "@/components/ui/button";
import { LoaderCircleIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/**
 * "Muat lagi" under a product grid (D-91). The link itself is the next page, for a browser without JavaScript and for crawlers (D-51); with
 * JavaScript a click asks for the same list with more products (`more`) in place. The longer list is in the address, so the back button from a
 * product returns to it. Without `more` (the list is as long as it gets) the link is an ordinary one.
 */
export function LoadMore({ next, more, shown }: { next?: string; more?: string; shown: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const clicked = useRef(false);
  const end = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!next && clicked.current) end.current?.focus(); // the button is gone: the keyboard stays here instead of returning to the top
  }, [next]);
  return (
    <div className="grid justify-items-center gap-2 pt-2">
      <p ref={end} tabIndex={-1} role="status" className="text-sm text-muted-foreground tabular-nums outline-none">
        {next ? `${shown} produk ditampilkan` : `Semua ${shown} produk sudah ditampilkan`}
      </p>
      {next && (
        <Link
          href={next}
          rel="next"
          aria-disabled={pending || undefined}
          className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 min-w-44" })}
          onClick={(e) => {
            if (!more || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            if (pending) return;
            clicked.current = true;
            start(() => router.replace(more, { scroll: false }));
          }}
        >
          {pending && <LoaderCircleIcon data-icon="inline-start" aria-hidden className="motion-safe:animate-spin" />}
          {more ? "Muat lagi" : "Produk berikutnya"}
        </Link>
      )}
    </div>
  );
}
