import { cn } from "cn";
import { LayoutGridIcon, ListIcon, SquareKanbanIcon } from "lucide-react";
import Link from "next/link";

const VIEW = { list: { label: "Daftar", icon: ListIcon }, board: { label: "Papan", icon: SquareKanbanIcon }, grid: { label: "Galeri", icon: LayoutGridIcon } } as const;
export type ListView = keyof typeof VIEW;

/** The same records in another shape (D-92). The choice lives in the address, like every filter. */
export const ViewSwitch = ({ current, items }: { current: ListView; items: readonly { view: ListView; href: string }[] }) => (
  <nav aria-label="Tampilan" className="flex rounded-lg bg-foreground/[0.06] p-1 text-sm">
    {items.map(({ view, href }) => {
      const { label, icon: Icon } = VIEW[view];
      return (
        <Link key={view} href={href} aria-current={view === current ? "true" : undefined} className={cn("inline-flex min-h-7 items-center gap-1.5 rounded-md px-2.5 font-medium text-muted-foreground transition-colors hover:text-foreground max-sm:min-h-11", view === current && "bg-card text-foreground shadow-xs")}>
          <Icon aria-hidden className="size-4" />
          <span className="max-[22rem]:sr-only">{label}</span>
        </Link>
      );
    })}
  </nav>
);
