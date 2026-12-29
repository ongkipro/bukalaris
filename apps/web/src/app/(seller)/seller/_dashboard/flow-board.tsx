"use client";

import { RibbonPart } from "@/components/stage-ribbon";
import { Thumb } from "@/components/thumb";
import { buttonVariants } from "@/components/ui/button";
import { angka } from "@/lib/format";
import type { Hue } from "@/lib/status";
import type { FlowStage } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

export type BoardOrder = { id: number; name: string; state: string; age: string; amount: string; seed: number; src: string | null; /** The opened order, rendered on the server. */ panel: ReactNode };
export type BoardStage = { key: FlowStage; label: string; count: number; /** The lists that hold these orders, each with its number of rows. */ lists: readonly { count: number; label: string; href: string }[]; hue: Hue; /** All its orders. */ href: string; orders: readonly BoardOrder[] };

/** A stage is as wide as what stands in it. */
const GROW = ["lg:grow-[1.5]", "lg:grow-[1.5]", "lg:grow-[2.1]", "lg:grow-[2.8]", "lg:grow-[3.6]"] as const;
/** Only photos that fit are shown; the number above them counts all. */
const FIT = "@max-[9.75rem]:nth-[n+2]:hidden @max-[14.25rem]:nth-[n+3]:hidden @max-[18.75rem]:nth-[n+4]:hidden";

/**
 * The way of an order (D-105): five stages on one ribbon, the products that wait stand on it, and one order is open below. A stage or a photo opens in
 * place; without JavaScript, or with a new tab, the same links open the list and the order. After a step the next order of the same stage opens.
 */
export function FlowBoard({ stages, start, empty }: { stages: readonly BoardStage[]; start: FlowStage; /** Said when the open stage has no order. */ empty: Record<FlowStage, ReactNode> }) {
  const [open, setOpen] = useState<{ stage: FlowStage; id: number | null }>({ stage: start, id: null });
  const at = stages.findIndex((s) => s.key === open.stage);
  const stage = stages[at]!;
  const order = stage.orders.find((o) => o.id === open.id) ?? stage.orders[0];
  /** No order on the whole way: the row of photos and the height kept for an order would only be empty. */
  const bare = stages.every((s) => s.orders.length === 0);
  const next = stages.find((s, i) => i < 3 && i !== at && s.count > 0);

  // The button that was pressed leaves with its order: the focus goes on to the next one, never to the top of the page.
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef(order?.id);
  useEffect(() => {
    if (shown.current !== order?.id && (!document.activeElement || document.activeElement === document.body)) (box.current?.querySelector<HTMLElement>("button, a") ?? box.current)?.focus({ preventScroll: true });
    shown.current = order?.id;
  }, [order?.id]);

  const pick = (to: FlowStage, id: number | null) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setOpen({ stage: to, id });
  };

  return (
    <>
      <ol className="grid grid-cols-6 lg:flex" data-flow>
        {stages.map((s, i) => {
          const on = s.key === stage.key;
          return (
            <li key={s.key} data-hue={s.hue} data-testid={`flow-${s.key}`} className={cn("@container min-w-0 transition-colors lg:min-w-28 lg:shrink lg:basis-0", GROW[s.orders.length], i < 3 ? "col-span-2" : "col-span-3", on ? "bg-(--hue-soft)" : "hover:bg-muted")}>
              <Link href={s.href} onClick={pick(s.key, null)} aria-current={on || undefined} className={cn("grid gap-x-2.5 px-3 pt-3 pb-2 -outline-offset-2! lg:px-5 2xl:flex 2xl:items-baseline", i > 2 && "max-lg:flex max-lg:items-baseline")}>
                <span className={cn("text-2xl font-bold tracking-tight tabular-nums lg:text-4xl", s.count === 0 && "text-muted-foreground")}>{angka(s.count)}</span>{" "}
                <span className={cn("truncate text-xs font-medium sm:text-sm", on && "text-(--hue-ink)")}>{s.label}</span>
              </Link>
              <div className="relative">
                <RibbonPart i={i} of={stages.length} className={bare ? "lg:h-3" : "lg:absolute lg:inset-x-0 lg:top-18 lg:h-3"} />
                {!bare && <ul className="flex h-36 gap-2 px-5 max-lg:hidden">
                  {s.orders.map((o) => (
                    <li key={o.id} className={cn("w-16 shrink-0", FIT)}>
                      <Link href={`/seller/orders/${o.id}`} onClick={pick(s.key, o.id)} aria-current={(on && o.id === order?.id) || undefined} className="group/pic grid rounded-md text-xs">
                        <span className="flex h-18 items-end overflow-hidden">
                          <Thumb seed={o.seed} src={o.src} className={cn("size-16 rounded-b-none transition-transform group-hover/pic:scale-y-105 origin-bottom motion-reduce:transition-none", on && o.id === order?.id && "h-18 ring-2 ring-(--hue) ring-inset")} />
                        </span>
                        <span className="mt-4.5 truncate font-medium">{o.name}<span className="sr-only">, pesanan #{o.id}</span></span>
                        <span className={cn("truncate", on ? "text-(--hue-ink)" : "text-muted-foreground")}>{o.state}</span>
                        <span className={cn("truncate tabular-nums", on ? "text-(--hue-ink)" : "text-muted-foreground")}>{o.age}</span>
                      </Link>
                    </li>
                  ))}
                </ul>}
              </div>
            </li>
          );
        })}
      </ol>
      <div ref={box} tabIndex={-1} data-hue={stage.hue} className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 bg-(--hue-soft) p-4 sm:p-6", !bare && "lg:min-h-52")} data-testid="flow-open">
        {order ? <div key={order.id}>{order.panel}</div> : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 self-center text-sm">
            {empty[stage.key]}
            {next && <Link href={next.href} onClick={pick(next.key, null)} className={buttonVariants({ size: "sm", variant: "outline", className: "max-sm:h-11" })}>{next.label}: {angka(next.count)} pesanan</Link>}
          </div>
        )}
        {stage.orders.length > 1 && (
          <ul className="grid border-t border-(--hue)/40 pt-2 text-sm lg:hidden">
            {stage.orders.filter((o) => o.id !== order?.id).map((o) => (
              <li key={o.id}>
                <Link href={`/seller/orders/${o.id}`} onClick={pick(stage.key, o.id)} className="grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-md py-1.5">
                  <Thumb seed={o.seed} src={o.src} />
                  <span className="grid min-w-0"><span className="truncate font-medium">{o.name}<span className="sr-only">, pesanan #{o.id}</span></span><span className="truncate text-xs text-(--hue-ink)">{o.state} · {o.age}</span></span>
                  <span className="font-medium tabular-nums">{o.amount}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {stage.count > 1 && (
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium text-(--hue-ink)">
            {stage.lists.map((l) => <Link key={l.href} href={l.href} className="inline-flex min-h-6 items-center underline-offset-4 hover:underline max-sm:min-h-11">Lihat {angka(l.count)} {l.label}</Link>)}
          </p>
        )}
      </div>
    </>
  );
}
