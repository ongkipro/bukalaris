"use client";

import { OPEN_POPUP } from "@/components/command-palette";
import { useEffect, useRef, type ReactNode } from "react";

/** A checkbox that ticks one row; the box in the table head that ticks them all has the value "all". */
export const ROW_PICK = 'input[data-row-pick]:not([data-row-pick="all"])';
export const ROWS = "tr[data-href]";

/**
 * A list by keyboard: up and down walk the rows, Shift with them ticks a range, X ticks one, Esc lets go. The row in hand is the one whose own link has the
 * focus, so Enter opens it and a screen reader reads it without anything added. The keys are listed at the foot of the search dialog. The arrows start from
 * the page itself; the letters work only inside the list (WCAG 2.1.4). `onRange` gets every row and the span that is ticked now.
 */
export function useRowKeys(list: () => HTMLElement | null, { onEscape, onRange }: { onEscape?: () => void; onRange?: (rows: HTMLElement[], from: HTMLElement, left: HTMLElement, to: HTMLElement) => void }) {
  const latest = useRef({ list, onEscape, onRange });
  useEffect(() => { latest.current = { list, onEscape, onRange }; });
  useEffect(() => {
    /** Where the range began; any other key ends it. */
    let from: HTMLElement | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Shift") return;
      const root = latest.current.list();
      const at = document.activeElement;
      const range = e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp") && !!latest.current.onRange;
      if (!range) from = null;
      if (!root || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && !range) || document.querySelector(OPEN_POPUP)) return;
      const inside = !!at && root.contains(at);
      if (!inside && (range || (at && at !== document.body && at.id !== "main"))) return;
      if (at?.matches("input:not([type=checkbox]),textarea,select,[contenteditable]")) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const row = inside ? at.closest<HTMLElement>(ROWS) : null;
      const step = key === "ArrowDown" || (inside && key === "j") ? 1 : key === "ArrowUp" || (inside && key === "k") ? -1 : 0;
      if (step) {
        if (at?.matches("[aria-haspopup]")) return; // the arrows open that menu
        const rows = [...root.querySelectorAll<HTMLElement>(ROWS)];
        const next = row ? rows[rows.indexOf(row) + step] : step > 0 ? rows[0] : undefined;
        if (!next) return;
        e.preventDefault();
        focusRow(next);
        if (range && row) latest.current.onRange?.(rows, (from ??= row), row, next);
      } else if (key === "x" && row && !e.repeat) {
        const box = row.querySelector<HTMLInputElement>(ROW_PICK);
        if (!box) return;
        e.preventDefault();
        box.click();
      } else if (key === "Escape") {
        latest.current.onEscape?.();
        if (row) (at as HTMLElement).blur();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

/** The keys for one table by name. Not needed inside `AdminShell`: `RowLinks` gives them to every table. */
export function RowKeys({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  useRowKeys(() => list.current, {});
  return <div ref={list}>{children}</div>;
}

/** Puts the focus on the row's own link and brings the row into view. */
export function focusRow(row: HTMLElement) {
  (row.querySelector<HTMLElement>(`a[href="${CSS.escape(row.dataset.href ?? "")}"]`) ?? row.querySelector<HTMLElement>("a[href]"))?.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}
