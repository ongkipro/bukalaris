"use client";

import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLinkItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "cn";
import { ArrowUpDownIcon, CheckIcon, ChevronDownIcon } from "lucide-react";
import Link from "next/link";

export type SortOption = { value: string; label: string; href: string };

/**
 * URL-addressable sort menu matching `ListToolbar`'s filter triggers, without a "Semua" row.
 * Rendered inside `ListToolbar`'s right-hand slot so sorting stays in the address and survives reload. Without JavaScript the options are links in a `<details>`.
 */
export function SortMenu({ value, options }: { value: string; options: readonly SortOption[] }) {
  const current = options.find((o) => o.value === value) ?? options[0]!;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              aria-label={`Urutkan: ${current.label}`}
              className={cn("noscript:hidden", value !== options[0]?.value && "border-primary/40 bg-accent text-accent-foreground hover:bg-accent")}
            />
          }
        >
          <ArrowUpDownIcon data-icon="inline-start" aria-hidden />
          <span className="truncate">{current.label}</span>
          <ChevronDownIcon data-icon="inline-end" aria-hidden className="opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-72">
          {options.map((o) => (
            <DropdownMenuLinkItem key={o.value} render={<Link href={o.href} scroll={false} />} aria-current={o.value === current.value ? "true" : undefined}>
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.value === current.value && <CheckIcon aria-hidden />}
            </DropdownMenuLinkItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <noscript>
        <details className="relative">
          <summary className={buttonVariants({ variant: "outline", className: "cursor-pointer" })}>Urutkan: {current.label}</summary>
          <ul className="absolute top-full right-0 z-20 mt-1 w-max max-w-[min(18rem,80vw)] rounded-lg bg-popover p-1 text-sm shadow-md ring-1 ring-foreground/10">
            {options.map((o) => (
              <li key={o.value}><a href={o.href} aria-current={o.value === current.value ? "true" : undefined} className="flex min-h-11 items-center rounded-md px-2 hover:bg-accent aria-[current=true]:font-medium">{o.label}</a></li>
            ))}
          </ul>
        </details>
      </noscript>
    </>
  );
}
