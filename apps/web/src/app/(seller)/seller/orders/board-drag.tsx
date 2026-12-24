"use client";

import { useRef, type DragEvent, type ReactNode } from "react";

/**
 * Lets a card be dragged to the column its next step leads to (D-92). Dropping presses the card's own button or link (`data-next-step`), so a move by mouse
 * and one by keyboard are the same action with the same checks. Any other column refuses the card.
 */
export function BoardDrag({ children }: { children: ReactNode }) {
  const card = useRef<HTMLElement | null>(null);
  const column = (e: DragEvent) => {
    const el = (e.target as Element).closest<HTMLElement>("[data-column]");
    return el && card.current?.dataset.next === el.dataset.column ? el : null;
  };
  const clear = (root: HTMLElement) => root.querySelectorAll("[data-drop]").forEach((el) => el.removeAttribute("data-drop"));
  return (
    <div
      className="min-w-0"
      onDragStart={(e) => {
        card.current = (e.target as Element).closest<HTMLElement>("[data-next]");
        if (!card.current) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", card.current.dataset.card ?? "");
        e.currentTarget.querySelector(`[data-column="${card.current.dataset.next}"]`)?.setAttribute("data-drop", "target");
      }}
      onDragOver={(e) => {
        const to = column(e);
        if (!to) return;
        e.preventDefault();
        to.setAttribute("data-drop", "over");
      }}
      onDragLeave={(e) => {
        const to = column(e);
        if (to && !to.contains(e.relatedTarget as Node | null)) to.setAttribute("data-drop", "target");
      }}
      onDrop={(e) => {
        if (!column(e)) return;
        e.preventDefault();
        const step = card.current?.querySelector<HTMLElement>("[data-next-step] :is(button[type=submit], a)");
        clear(e.currentTarget);
        step?.click();
      }}
      onDragEnd={(e) => {
        clear(e.currentTarget);
        card.current = null;
      }}
    >
      {children}
    </div>
  );
}
