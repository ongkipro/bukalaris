"use client";

import { useEffect, useRef } from "react";

const EDGE = 24;

/** Inside a strip or a menu that scrolls: brings the link of the current page into it, without moving the page itself. */
export function CurrentInView({ current }: { current: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const strip = mark.current?.parentElement;
    if (!strip) return;
    const show = () => {
      const row = strip.querySelector<HTMLElement>("[aria-current=page]");
      if (!row) return;
      const a = strip.getBoundingClientRect();
      const b = row.getBoundingClientRect();
      if (strip.scrollWidth > strip.clientWidth && (b.left < a.left + 16 || b.right > a.right - 16)) strip.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
      if (strip.scrollHeight > strip.clientHeight && (b.top < a.top || b.bottom > a.bottom - EDGE)) strip.scrollTop += b.top - a.top - (a.height - b.height) / 2;
    };
    show();
    // A menu in a drawer has no size until it is open.
    const drawer = strip.closest("[popover]");
    drawer?.addEventListener("toggle", show);
    return () => drawer?.removeEventListener("toggle", show);
  }, [current]);
  return <span ref={mark} hidden />;
}
