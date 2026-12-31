"use client";

import { ROW_PICK, useRowKeys } from "@/components/list-keys";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type ComponentProps, type MouseEvent, type ReactNode } from "react";

/** A ticked row: the value of its checkbox and the `data-` facts the page put on it. */
export type Pick = { id: string; data: Readonly<Record<string, string | undefined>> };
const CONTROL = "a,button,input,label,select,textarea,summary";

/**
 * Ticking rows of a list that the server drew. Spread `listProps` on the element around the list; each row carries
 * `<Checkbox data-row-pick="" value={id} />` and the head may carry `<Checkbox data-row-pick="all" />`. Shift with a click or an arrow ticks a range.
 * `keep(ids)`: after a run, only the rows that failed stay ticked. Show `<BulkBar>` while `picks` is not empty.
 */
export function useListSelection() {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ picks: Pick[]; every: boolean }>({ picks: [], every: false });
  const last = useRef<HTMLInputElement | null>(null);
  const shift = useRef(false);
  const boxes = () => [...(ref.current?.querySelectorAll<HTMLInputElement>(ROW_PICK) ?? [])];
  const sync = () => {
    const all = boxes();
    const ticked = all.filter((b) => b.checked);
    const every = ticked.length > 0 && ticked.length === all.length;
    const head = ref.current?.querySelector<HTMLInputElement>('input[data-row-pick="all"]');
    if (head) {
      head.checked = every;
      head.indeterminate = ticked.length > 0 && !every;
    }
    const next = { picks: ticked.map((b) => ({ id: b.value, data: { ...b.dataset } })), every };
    setState((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  };
  const tick = (on: (box: HTMLInputElement) => boolean) => {
    for (const b of boxes()) b.checked = on(b);
    last.current = null; // a new range starts at the next box
    sync();
  };
  const setAll = (on: boolean) => tick(() => on);
  /** Ticks (or lets go) every box from the last one touched to this one. */
  const span = (to: HTMLInputElement, on: boolean) => {
    const all = boxes();
    const [a, b] = [last.current ? all.indexOf(last.current) : -1, all.indexOf(to)];
    if (a >= 0) for (const box of all.slice(Math.min(a, b), Math.max(a, b) + 1)) box.checked = on;
    to.checked = on;
    last.current = to;
    sync();
  };

  useRowKeys(() => ref.current, {
    onEscape: () => { if (state.picks.length) setAll(false); },
    onRange: (rows, from, left, to) => {
      const [a, b] = [rows.indexOf(from), rows.indexOf(to)];
      const within = rows.slice(Math.min(a, b), Math.max(a, b) + 1);
      for (const row of new Set([...within, left])) {
        const box = row.querySelector<HTMLInputElement>(ROW_PICK);
        if (box) box.checked = within.includes(row);
      }
      last.current = to.querySelector<HTMLInputElement>(ROW_PICK); // a Shift click goes on from here
      sync();
    },
  });
  // The rows are the server's: after a refresh a ticked one may be gone or stand at another step.
  const latest = useRef(sync);
  useEffect(() => { latest.current = sync; });
  useEffect(() => {
    const seen = new MutationObserver(() => latest.current());
    seen.observe(ref.current!, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-step"] });
    return () => seen.disconnect();
  }, []);

  const listProps = {
    ref,
    onChange: (e: ChangeEvent<HTMLElement>) => {
      const box = e.target;
      if (!(box instanceof HTMLInputElement) || box.dataset.rowPick === undefined) return;
      const range = shift.current;
      shift.current = false;
      if (box.dataset.rowPick === "all") return setAll(box.checked);
      if (range) return span(box, box.checked);
      last.current = box;
      sync();
    },
    // Shift with a press would select text across the rows.
    onMouseDown: (e: MouseEvent<HTMLElement>) => { if (e.shiftKey && (e.target as Element).closest("tr")?.querySelector(ROW_PICK) && !(e.target as Element).closest("a")) e.preventDefault(); },
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      const at = e.target as Element;
      // A click on the label around a box is followed by one on the box itself, which not every browser gives the Shift key.
      shift.current = at.matches("input[data-row-pick]") ? e.shiftKey || shift.current : e.shiftKey && !!at.closest("label");
      const box = e.shiftKey && !at.closest(CONTROL) ? at.closest("tr")?.querySelector<HTMLInputElement>(ROW_PICK) : null;
      if (!box) return;
      e.preventDefault(); // else the click opens the row
      span(box, true);
    },
  };
  return { listProps, picks: state.picks, every: state.every, setAll, keep: (ids: readonly string[]) => tick((b) => ids.includes(b.value)) };
}

/**
 * What can be done with the ticked rows, at the bottom of the list. At most four `BulkAction`s; the server still checks every row and the limit. Never for
 * approvals, payouts or refunds.
 */
export function BulkBar({ noun, count, max, every, onAll, onClear, busy = false, children }: { /** "pesanan", "produk". */ noun: string; count: number; /** Most rows the server takes at once. */ max?: number; every: boolean; onAll: () => void; onClear: () => void; busy?: boolean; children: ReactNode }) {
  if (!count) return null;
  return (
    <div role="region" aria-label={`${noun[0]!.toUpperCase()}${noun.slice(1)} terpilih`} data-bulk-bar data-testid="bulk-bar" className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-xl bg-foreground p-1.5 text-sm text-background shadow-xl max-sm:w-full animate-in fade-in-0 slide-in-from-bottom-4 duration-(--motion-panel) ease-(--ease-in-view)">
      <span className="flex items-center gap-1.5 px-1.5 font-medium max-sm:flex-1" aria-live="polite">
        <span className="min-w-7 rounded-lg bg-primary px-2 py-1 text-center text-primary-foreground tabular-nums">{count}</span> {busy ? "Menyimpan…" : `dipilih di halaman ini${max && count > max ? ` (maksimal ${max})` : ""}`}
      </span>
      {/* The box that ticks every row is in the table head, which phones and tablets do not show. */}
      {!every && <BulkAction aria-label={`Pilih semua ${noun} di halaman ini`} onClick={onAll} className="bg-transparent hover:bg-background/15 lg:hidden">Semua</BulkAction>}
      <div className="flex flex-wrap items-center justify-center gap-1.5 max-sm:order-last max-sm:w-full">{children}</div>
      <BulkAction size="icon" aria-label="Batal pilih" onClick={onClear} className="bg-transparent hover:bg-background/15 max-sm:size-11"><XIcon aria-hidden /></BulkAction>
    </div>
  );
}

const BULK_TONE = {
  default: "bg-background/12 text-background hover:bg-background/20 hover:text-background",
  primary: "bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground",
  danger: "bg-destructive text-white hover:bg-destructive/90 hover:text-white",
} as const;

export const BulkAction = ({ className, tone = "default", ...props }: Omit<ComponentProps<typeof Button>, "className"> & { className?: string; tone?: keyof typeof BULK_TONE }) => <Button variant="ghost" className={cn(BULK_TONE[tone], "aria-disabled:opacity-60 max-sm:min-h-11", className)} {...props} />;
