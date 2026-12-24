"use client";

import { useEffect, useRef } from "react";

/**
 * On the form where the status is chosen together with the price, a product on sale may not cost Rp0: the browser says so before the form is sent (the
 * server refuses it as well).
 */
export function PriceRule({ field }: { field: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = mark.current?.closest("form");
    if (!form) return;
    const check = () => {
      const price = form.elements.namedItem(field);
      const status = form.elements.namedItem("status");
      if (price instanceof HTMLInputElement && status instanceof HTMLSelectElement) price.min = status.value === "active" ? "1" : "0";
    };
    form.addEventListener("input", check);
    check(); // chosen before the scripts were ready
    return () => form.removeEventListener("input", check);
  }, [field]);
  return <span ref={mark} hidden />;
}
