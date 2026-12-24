import { MotionIcon, type MotionIconName } from "@/components/motion-icon";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Opens a home page (D-92): the shop awning under the top bar, the page's h1, today's date and the things started most often. The awning hangs
 * from the top bar over the whole work area, also when a notice of the shell stands above the title (globals.css). The awning is decoration.
 */
export function HomeBand({ title, note, shortcuts = [] }: { title: ReactNode; note: ReactNode; shortcuts?: readonly { href: string; label: string; icon: ReactNode }[] }) {
  return (
    <header className="-mx-4 grid gap-5 sm:-mx-6 lg:-mx-8">
      <div aria-hidden className="absolute inset-x-0 top-0 drop-shadow-sm"><div className="awning" /></div>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-4 sm:px-6 lg:px-8">
        <div className="grid min-w-0 gap-0.5">
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-balance [overflow-wrap:anywhere]">{title}</h1>
          <p className="text-sm text-muted-foreground">{note}</p>
        </div>
        {shortcuts.length > 0 && (
          <nav aria-label="Pintasan" className="max-sm:w-full">
            <ul className="flex gap-1 max-sm:justify-between">
              {shortcuts.map((s, i) => (
                <li key={s.href} className="max-sm:min-w-0 max-sm:flex-1">
                  <Link href={s.href} className="micon-host group/short grid w-20 justify-items-center gap-1.5 rounded-xl py-1.5 text-center text-xs font-medium max-sm:w-full">
                    <span aria-hidden className={cn("micon-spot grid size-11 place-items-center rounded-full transition-transform group-hover/short:-translate-y-0.5 motion-reduce:transition-none [&_svg]:size-5", TONES[i % TONES.length])}>{MOVING[s.href] ? <MotionIcon name={MOVING[s.href]!} /> : s.icon}</span>
                    {s.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}

/** Shortcuts whose icon moves with its own drawing; any other keeps the icon it was given. */
const MOVING: Record<string, MotionIconName> = {
  "/seller/products/new": "plus",
  "/seller/promotions?panel=baru": "promo",
  "/seller/orders": "orders",
  "/seller/theme": "store",
  "/admin/stores/new": "plus",
  "/admin/stores": "store",
  "/admin/billing": "payment",
  "/affiliate/links#new-link-heading": "affiliate",
  "/affiliate?panel=ajukan": "store",
};

/** Each shortcut keeps its own colour, so it is found by place and colour, with the label naming it. */
const TONES = ["bg-primary text-primary-foreground", "bg-[#ffcb00] text-[#323338]", "bg-[#00854d] text-white", "bg-[#7b4bc9] text-white"] as const;
