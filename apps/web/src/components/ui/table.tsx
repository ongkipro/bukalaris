"use client"

import * as React from "react"
import { cn } from "cn"

const RULE = "relative after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-px after:bg-border"

/**
 * Rows on the page's own surface without a frame. One hairline under the header and between rows, from the first text edge to the last one: `RULE` draws it
 * inset by the cell padding, at every width and also when a row is laid out as a card. The container reaches 12 px past the text on both sides, so the
 * first column lines up with the page title while a hovered row still has room. Wide tables scroll inside it on narrow screens (never the page). From 85rem
 * the container stops clipping so a `stickyHeader` can pin to the viewport while the operator scrolls a long list; below that a wide row would push the page.
 * `cards` (opt-in): the phone form below 40rem. A row whose cells name their `place` (`TableCell`) becomes one compact row of two or three lines:
 * tick or photo, name, menu / state, amount / one fact or the next step at full width; a cell without a place is left out there. A row without places
 * keeps the older form, one line per cell named by its `data-label`. The header row stays for screen readers. Rules: `.table-cards` in globals.css.
 */
function Table({
  className,
  stickyHeader = false,
  cards = false,
  ...props
}: React.ComponentProps<"table"> & { stickyHeader?: boolean; cards?: boolean }) {
  return (
    <div
      data-slot="table-container"
      className={cn("relative -mx-3 w-[calc(100%+1.5rem)] overflow-x-auto [scrollbar-width:thin]", stickyHeader && "min-[85rem]:overflow-visible")}
    >
      <table
        data-slot="table"
        className={cn(
          "w-full caption-bottom text-sm",
          cards && "table-cards",
          stickyHeader && "min-[85rem]:[&_thead]:sticky min-[85rem]:[&_thead]:top-16 min-[85rem]:[&_thead]:z-10 min-[85rem]:[&_thead]:bg-background",
          className
        )}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:hover:bg-transparent", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:after:hidden", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:after:hidden",
        className
      )}
      {...props}
    />
  )
}

/** `href`: a mouse click anywhere on the row opens it (`RowLinks`); the row must still contain a link to the same place. `current`: the row whose panel is open. */
function TableRow({ className, href, current, ...props }: React.ComponentProps<"tr"> & { href?: string; current?: boolean }) {
  return (
    <tr
      data-slot="table-row"
      data-href={href}
      aria-current={current || undefined}
      className={cn(
        RULE,
        "transition-colors hover:bg-canvas has-aria-expanded:bg-canvas [tbody_&]:has-[input[data-row-pick]:checked]:bg-accent/60 has-[a:focus-visible]:bg-accent has-[input[data-row-pick]:focus-visible]:bg-accent aria-[current=true]:bg-accent",
        href && "cursor-pointer",
        className
      )}
      {...props}
    />
  )
}

function TableHead({
  className,
  numeric = false,
  ...props
}: React.ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-3 text-left align-middle text-xs font-medium whitespace-nowrap text-muted-foreground",
        numeric && "text-right",
        className
      )}
      {...props}
    />
  )
}

/** `place`: where the cell stands in the phone row of `<Table cards>`. */
function TableCell({
  className,
  numeric = false,
  place,
  ...props
}: React.ComponentProps<"td"> & { numeric?: boolean; place?: "tick" | "photo" | "name" | "menu" | "state" | "amount" | "fact" | "step" }) {
  return (
    <td
      data-slot="table-cell"
      data-place={place}
      className={cn(
        "px-3 py-2 align-middle whitespace-nowrap max-md:py-3 md:h-13",
        numeric && "text-right tabular-nums",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
