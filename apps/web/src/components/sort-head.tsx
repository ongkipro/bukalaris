import { TableHead } from "@/components/ui/table";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";

/** A column head that sorts (F-02): a link, so it works without JavaScript. `active` is the direction the rows have now, only on the column they are sorted by. */
export function SortHead({ href, active, children, ...props }: Omit<ComponentProps<typeof TableHead>, "aria-sort"> & { href: string; active?: "ascending" | "descending" | false | undefined }) {
  return (
    <TableHead {...props} aria-sort={active || undefined}>
      <Link href={href} scroll={false} className={cn("inline-flex min-h-6 min-w-6 items-center gap-0.5 underline-offset-4 hover:text-foreground hover:underline", props.numeric && "justify-end", active && "text-foreground")}>
        {children}
        {active && <ChevronDownIcon aria-hidden className={cn("size-3.5", active === "ascending" && "rotate-180")} />}
      </Link>
    </TableHead>
  );
}
