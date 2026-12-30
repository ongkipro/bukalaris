"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Puts each card in the shortest column, in the order of the list, so a card that is added later moves none before it. All cards share one grid row;
 * the distance from its top is a margin, and the row is as high as the longest column. It is also sent to the browser as text (below): it may use
 * nothing from outside itself.
 */
export function layWall(list: HTMLElement) {
  if (CSS.supports("display", "grid-lanes")) return;
  const style = getComputedStyle(list);
  const gap = parseFloat(style.rowGap) || 0;
  // `--cols`, not the tracks: a card still in the fifth column of a page that now has four makes a track of its own.
  const columns = Array.from({ length: Number(style.getPropertyValue("--cols")) || 1 }, () => 0);
  const cards = Array.from(list.children) as HTMLElement[];
  const heights = cards.map((card) => card.getBoundingClientRect().height);
  cards.forEach((card, i) => {
    // Columns as good as level (16 px, as `flow-tolerance` has it) are filled from the left.
    const shortest = Math.min(...columns);
    const c = columns.findIndex((h) => h <= shortest + 16);
    card.style.gridArea = `1 / ${c + 1}`;
    card.style.marginTop = `${columns[c]}px`;
    columns[c]! += heights[i]! + gap;
  });
}

/**
 * D-116: a wall of photos in their own height (`.sf-wall`, galeri.css). Browsers with `display: grid-lanes` lay it out themselves; for the others the
 * script right behind the list does it before the first paint, and the effects after "Muat lagi", a client navigation or a new width. Without
 * JavaScript it is a plain grid.
 */
export function Wall({ nonce, children }: { nonce?: string; children: ReactNode }) {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const ul = list.current!;
    layWall(ul);
    if (CSS.supports("display", "grid-lanes")) return;
    const sizes = new ResizeObserver(() => layWall(ul));
    for (const card of ul.children) sizes.observe(card);
    return () => sizes.disconnect();
  }, [children]); // the list may be longer
  return (
    <>
      <ul ref={list} className="sf-grid sf-wall grid gap-x-(--sf-gap-x) gap-y-(--sf-gap-y)" data-testid="product-grid">{children}</ul>
      {/* React runs no script it renders in the browser and warns of one; there it is plain text. */}
      <script nonce={nonce} type={typeof window === "undefined" ? undefined : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `(${layWall})(document.currentScript.previousElementSibling)` }} />
    </>
  );
}
