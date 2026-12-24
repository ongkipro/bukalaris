"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useLinkStatus } from "next/link";

/** Inside a `next/link` of a menu, a strip of tabs or a list: a small ring while the page it asked for is on its way (after a moment, globals.css), so a press is never silent. */
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return pending && <span aria-hidden data-link-pending className={className}><LoaderCircleIcon className="size-3.5 motion-safe:animate-spin" /></span>;
}
