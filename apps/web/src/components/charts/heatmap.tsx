"use client";

import { cn } from "cn";
import { useState, type KeyboardEvent } from "react";
import { busiestBlocks, full, hours, level } from "./geometry.mts";

type Cell = { /** 1 = Monday .. 7 = Sunday. */ weekday: number; hour: number; orders: number; value: number };
const DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
/** One hue from pale to full; nothing sold is grey, not a pale blue. */
const FILL = ["bg-muted", "bg-primary/20", "bg-primary/45", "bg-primary/70", "bg-primary"];
const pad = (h: number) => String(h).padStart(2, "0");

/** Busy hours of the week (D-96). Reading a cell with the mouse, a finger or the arrow keys puts it into words above the grid; a phone gets blocks of three hours. At rest the line names the busiest three hours, the same at every width. */
export function Heatmap({ cells, ...props }: { cells: readonly Cell[]; "data-testid"?: string }) {
  const { blocks, orders } = busiestBlocks(cells);
  const [first, ...ties] = blocks;
  if (!first) return null;
  const top = { ...first, text: `${DAYS[first.weekday - 1]} ${hours(first.hour, 3)}, ${full(orders, "angka")} pesanan${ties.length ? ` · ${ties.length} lagi sama ramai` : ""}` };
  return (
    <div className="@container min-w-0" {...props}>
      <Grid cells={cells} top={top} span={3} className="@xl:hidden" />
      <Grid cells={cells} top={top} span={1} className="hidden @xl:grid" />
      <div className="sr-only" data-chart-table>
        <table className="w-full text-xs tabular-nums [&_td]:px-2 [&_td]:py-1.5 [&_td]:text-right [&_th]:px-2 [&_th]:py-1.5 [&_th]:font-medium [&_th]:text-left [&_th[scope=col]:not(:first-child)]:text-right [&_tr]:border-b">
          <caption className="sr-only">Pesanan per hari dan jam (WIB)</caption>
          <thead className="text-muted-foreground"><tr><th scope="col">Hari</th>{Array.from({ length: 24 }, (_, h) => <th key={h} scope="col">{pad(h)}.00</th>)}</tr></thead>
          <tbody>{DAYS.map((day, d) => <tr key={day}><th scope="row">{day}</th>{Array.from({ length: 24 }, (_, h) => <td key={h}>{cells.find((c) => c.weekday === d + 1 && c.hour === h)?.orders ?? 0}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function Grid({ cells, top, span, className }: { cells: readonly Cell[]; top: { weekday: number; hour: number; text: string }; span: 1 | 3; className: string }) {
  const [at, setAt] = useState<{ d: number; c: number; key: boolean } | null>(null);
  const columns = 24 / span;
  const sums = DAYS.map(() => Array.from({ length: columns }, () => ({ orders: 0, value: 0 })));
  for (const cell of cells) {
    const sum = sums[cell.weekday - 1]?.[Math.floor(cell.hour / span)];
    if (sum) { sum.orders += cell.orders; sum.value += cell.value; }
  }
  const max = Math.max(...sums.flat().map((s) => s.orders));
  const start = { d: top.weekday - 1, c: top.hour / span };
  const say = (d: number, c: number) => `${DAYS[d]} ${span === 1 ? `${pad(c)}.00` : hours(c * span, span)}, ${full(sums[d]![c]!.orders, "angka")} pesanan`;
  const keys = (e: KeyboardEvent) => {
    const from = at ?? start;
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (e.key === "Escape" && at) setAt(null);
    else if (move) setAt({ d: Math.max(0, Math.min(6, from.d + (at ? move[0]! : 0))), c: Math.max(0, Math.min(columns - 1, from.c + (at ? move[1]! : 0))), key: true });
    else return;
    e.preventDefault();
  };
  return (
    <div className={cn("grid min-w-0 gap-3", className)}>
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        <p className="tabular-nums">
          {at ? <>{say(at.d, at.c)}{sums[at.d]![at.c]!.orders > 0 && <span className="text-muted-foreground"> · {full(sums[at.d]![at.c]!.value, "rupiah")}</span>}</> : <><span className="text-muted-foreground">Paling ramai</span> {top.text}</>}
        </p>
        <span aria-hidden className="flex items-center gap-1 text-xs text-muted-foreground">Sepi{FILL.map((f) => <span key={f} className={cn("size-3 rounded-[3px]", f)} />)}Ramai</span>
      </div>
      <div
        role="img"
        tabIndex={0}
        aria-label={`Jam ramai. Paling ramai ${top.text}. Tombol panah membaca tiap jam.`}
        onKeyDown={keys}
        onBlur={() => setAt(null)}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setAt(null); }}
        className={cn("grid min-w-0 rounded-sm text-xs text-muted-foreground outline-offset-4", span === 1 ? "grid-cols-[2.25rem_repeat(24,minmax(0,1fr))]" : "grid-cols-[2.25rem_repeat(8,minmax(0,1fr))]")}
      >
        {DAYS.map((day, d) => (
          <div key={day} className="contents">
            <span className={cn("self-center", at?.d === d && "font-semibold text-foreground")}>{day.slice(0, 3)}</span>
            {sums[d]!.map((s, c) => (
              // The padding is part of the target, so there is no dead gap between two cells.
              <span key={c} className="p-px" onPointerEnter={() => setAt({ d, c, key: false })} onPointerDown={() => setAt({ d, c, key: false })}>
                <span className={cn("block h-7 rounded-[3px] @xl:h-6", FILL[level(s.orders, max)], at?.d === d && at.c === c && "ring-2 ring-foreground")} />
              </span>
            ))}
          </div>
        ))}
        <span />
        {Array.from({ length: 8 }, (_, k) => <span key={k} className={cn("pt-1 tabular-nums", span === 1 && "col-span-3", at && Math.floor((at.c * span) / 3) === k && "font-semibold text-foreground")}>{pad(k * 3)}</span>)}
      </div>
      <p className="sr-only" aria-live="polite">{at?.key && say(at.d, at.c)}</p>
    </div>
  );
}
