"use client";

import { cn } from "cn";
import Link from "next/link";
import { useState } from "react";
import { foldParts, full, segments, share, type Unit } from "./geometry.mts";

/** An order status keeps its own hue (globals.css, the same as its badge). */
type StatusHue = "unpaid" | "confirm" | "hold" | "new" | "process" | "ship" | "done" | "stop" | "return";
export type SharePart = { key: string; label: string; value: number; href?: string | undefined; hue?: StatusHue | undefined; /** Its row waits behind "Semua" on a phone; the bar always has it. */ minor?: boolean | undefined; /** Fixed colour 1–5 of this part, so it keeps it when others are absent; else its place in the list. */ tone?: 1 | 2 | 3 | 4 | 5 | undefined };

const HUE: Record<StatusHue, string> = { unpaid: "fill-(--hue-unpaid)", confirm: "fill-(--hue-confirm)", hold: "fill-(--hue-hold)", new: "fill-(--hue-new)", process: "fill-(--hue-process)", ship: "fill-(--hue-ship)", done: "fill-(--hue-done)", stop: "fill-(--hue-stop)", return: "fill-(--hue-return)" };
/** The categorical set on white, in fixed order: every neighbour stays apart for colour-blind readers (ΔE ≥ 13) and each has 3:1 on the surface. */
const TONES = "[--chart-1:var(--primary)] [--chart-2:#d27a00] [--chart-3:#00958f] [--chart-4:#7b4bc9] [--chart-5:#d1477a]";
const TONE = ["fill-chart-1", "fill-chart-2", "fill-chart-3", "fill-chart-4", "fill-chart-5"] as const;
const REST = "fill-muted-foreground/50";

/**
 * What a total is made of (D-96): one bar, and a legend with value and share. Pointing at a part marks its row and the other way round; with `href` both
 * open it. At most `max` parts (6), the smallest beyond that become "Lainnya". Give the parts in a fixed order, not by size: the colour goes with it.
 */
export function ShareBar({ parts, unit, label, more, columns = false, max = 6, ...props }: { parts: readonly SharePart[]; unit: Unit; /** Names the bar for a screen reader. */ label: string; /** The button that shows the `minor` rows on a phone. */ more?: string; /** The legend in two columns where the panel is wide. */ columns?: boolean; max?: number; "data-testid"?: string }) {
  const [on, setOn] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const { kept, rest } = foldParts(parts.map((p, i) => ({ ...p, fill: p.hue ? HUE[p.hue] : (TONE[p.tone ? p.tone - 1 : i] ?? REST) })), max);
  const all = rest.length ? [...kept, { key: "rest", label: "Lainnya", value: rest.reduce((sum, p) => sum + p.value, 0), fill: REST, href: undefined, minor: false }] : kept;
  const total = all.reduce((sum, p) => sum + p.value, 0);
  const place = segments(all.map((p) => p.value));
  const mark = (key: string) => ({ onPointerEnter: () => setOn(key), onPointerLeave: () => setOn(null), onFocus: () => setOn(key), onBlur: () => setOn(null) });
  if (total <= 0) return null;
  return (
    <div className={cn("@container grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3", TONES)} {...props}>
      {/* The rows below say it all and hold the links for the keyboard. */}
      {all.length > 1 && (
        <svg aria-hidden className="h-6 w-full">
          {all.map((p, i) => {
            const at = { x: `${place[i]!.x}%`, width: `${place[i]!.width}%` };
            const shape = (
              <g {...mark(p.key)}>
                <title>{`${p.label}, ${full(p.value, unit)}`}</title>
                <rect {...at} height="24" fill="transparent" />
                <rect {...at} y={on === p.key ? 4 : 6} height={on === p.key ? 16 : 12} className={cn(p.fill, "transition-opacity", on !== null && on !== p.key && "opacity-35")} />
              </g>
            );
            return p.href ? <Link key={p.key} href={p.href} tabIndex={-1}>{shape}</Link> : <g key={p.key}>{shape}</g>;
          })}
          {/* The gap between two parts is the surface itself. */}
          {place.slice(1).map((s, i) => <line key={all[i + 1]!.key} x1={`${s.x}%`} x2={`${s.x}%`} y1="0" y2="24" strokeWidth="2" className="pointer-events-none stroke-card" />)}
        </svg>
      )}
      <ul aria-label={label} className={cn("grid grid-cols-[minmax(0,1fr)] text-sm", columns && "@lg:grid-cols-2 @lg:gap-x-10")}>
        {all.map((p) => (
          <li key={p.key} {...mark(p.key)} className={cn("group/part relative -mx-2 flex min-h-9 items-center gap-2.5 rounded-md px-2 outline-ring transition-colors has-focus-visible:outline-2 max-sm:min-h-11", on === p.key && p.href && "bg-muted", more && p.minor && !open && "max-sm:hidden")}>
            <svg aria-hidden width="10" height="10" className="shrink-0"><rect width="10" height="10" rx="3" className={p.fill} /></svg>
            <span className="min-w-0 flex-1 truncate">{p.href ? <Link href={p.href} className="outline-none! underline-offset-4 group-hover/part:underline after:absolute after:inset-0 after:rounded-md">{p.label}</Link> : p.label}</span>
            <span className="shrink-0 font-medium tabular-nums">{full(p.value, unit)}</span>
            <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums @max-[17rem]:hidden">{share(p.value, total)}</span>
          </li>
        ))}
      </ul>
      {more && all.some((p) => p.minor) && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-fit min-h-9 text-sm font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11 sm:hidden">{open ? "Lebih sedikit" : more}</button>}
    </div>
  );
}
