"use client";

import { Button } from "@/components/ui/button";
import { angka } from "@/lib/format";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

const EVERY = 60_000;

/**
 * Asks once a minute, only while the tab is visible, whether orders newer than `latestId` came in. It says so on a button over the page; rows move only when
 * the seller presses it, and then the first stage of the flow gets the focus.
 */
export function NewOrders({ latestId }: { latestId: number }) {
  const router = useRouter();
  const [found, setFound] = useState({ since: latestId, count: 0 });
  const [loading, start] = useTransition();
  const pressed = useRef(false);
  const count = found.since === latestId ? found.count : 0;

  useEffect(() => {
    if (pressed.current) {
      pressed.current = false;
      document.querySelector<HTMLElement>("[data-flow] a")?.focus();
    }
    let [alive, asking, last] = [true, false, Date.now()];
    const ask = async () => {
      if (document.hidden || asking || Date.now() - last < EVERY - 500) return;
      [asking, last] = [true, Date.now()];
      // No connection or a server that is restarting: the page stays as it is and the next minute asks again.
      const res = await fetch(`/seller/pulse?since=${latestId}`, { redirect: "manual" }).catch(() => null);
      const body: unknown = res?.ok ? await res.json().catch(() => null) : null;
      asking = false;
      if (res?.type === "opaqueredirect") stop(); // signed out, or no longer in this store
      else if (alive && body && typeof body === "object" && "newOrders" in body && typeof body.newOrders === "number") setFound({ since: latestId, count: body.newOrders });
    };
    const timer = setInterval(ask, EVERY);
    const stop = () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
    document.addEventListener("visibilitychange", ask);
    return stop;
  }, [latestId]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-4">
      {count > 0 && (
        <Button className="pointer-events-auto shadow-lg max-sm:h-11" disabled={loading} aria-busy={loading || undefined} data-testid="new-orders" onClick={() => { pressed.current = true; start(() => router.refresh()); }}>
          {loading ? "Memuat…" : `${count >= 99 ? "99+" : angka(count)} pesanan baru, muat ulang`}
        </Button>
      )}
    </div>
  );
}
