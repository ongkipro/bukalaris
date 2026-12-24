"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";

/**
 * A link to a part of a page (`#pickup`) that arrives after the page itself: the router has looked for it already, so this scrolls to it once it stands.
 * A folded part is opened, also when the link was followed on the page itself (Ctrl K): the router hands out new search params for every new address.
 */
export function HashTarget() {
  const address = useSearchParams();
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const el = id ? document.getElementById(id) : null;
    if (el instanceof HTMLDetailsElement) el.open = true;
    el?.scrollIntoView();
  }, [address]);
  return null;
}
