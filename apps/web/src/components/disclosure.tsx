import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

/** A block that stays out of the way until needed. `meta` is its value now, so the closed line answers without opening: "Batas COD" · "Rp 500.000". Native `details`, so it works without JavaScript; its fields are submitted whether it is open or not. */
export function Disclosure({ title, meta, open, children }: { title: ReactNode; meta?: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group min-w-0 text-sm">
      <summary className="-mx-2 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-2 font-medium hover:bg-muted [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {title}
          {meta && <span className="min-w-0 font-normal text-muted-foreground [overflow-wrap:anywhere]">{meta}</span>}
        </span>
      </summary>
      <div className="mt-2 grid gap-3 sm:pl-6">{children}</div>
    </details>
  );
}
