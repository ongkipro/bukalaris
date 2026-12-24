"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** COD of a courier can only be set while that courier is on. Without JavaScript both stay free and the server refuses the pair. */
export function CodFollows({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const form = box.current?.closest("form");
    const follow = () => box.current?.querySelectorAll<HTMLInputElement>('input[name^="cod:"]').forEach((cod) => {
      const courier = form?.elements.namedItem(cod.name.replace("cod:", "enabled:"));
      cod.disabled = courier instanceof HTMLInputElement && !courier.checked;
    });
    const later = () => setTimeout(follow); // a reset event comes before the fields change
    follow();
    form?.addEventListener("change", follow);
    form?.addEventListener("reset", later);
    return () => {
      form?.removeEventListener("change", follow);
      form?.removeEventListener("reset", later);
    };
  });
  return <div ref={box}>{children}</div>;
}
