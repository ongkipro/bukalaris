"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * T-216: what belongs to the variant the buyer chose (its price, its flash sale), out of the pieces the server rendered for each. The choice stays a
 * plain radio of the order form; this only follows it. Without JavaScript the first piece stays and every variant names its own price.
 */
export function VariantShown({ initial, items }: { initial: number; items: Record<number, ReactNode> }) {
  const [id, setId] = useState(initial);
  useEffect(() => {
    // Also once at the start: a browser may bring an earlier choice back.
    const sync = () => {
      const chosen = document.querySelector<HTMLInputElement>('#sf-main input[name="variantId"]:checked');
      if (chosen) setId(Number(chosen.value));
    };
    sync();
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);
  return items[id in items ? id : initial]; // a variant without a sale has an empty piece, and that is what shows
}
