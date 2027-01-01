"use client";

import { fieldDiffers } from "@/components/form-guard";
import { Button } from "@/components/ui/button";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const EVERY = 3_000;
const MAX = 10;

/**
 * Reads the page again every 3 seconds, at most 10 times, while the courier's answer is on its way: the server stops rendering this, or gives another
 * `stamp`, once the answer is in. It waits while the tab is hidden or something typed is not sent yet, because an answer can take that form off the page.
 */
export function ResultWatch({ stamp, waiting = "Menunggu jawaban kurir. Halaman ini diperbarui otomatis.", late = "Belum ada jawaban dari kurir." }: { stamp: string; waiting?: string; late?: string }) {
  const router = useRouter();
  const [asked] = useState(stamp);
  const [round, setRound] = useState(0);
  const [stopped, setStopped] = useState(false);
  const left = useRef(MAX);
  const done = stamp !== asked;
  useEffect(() => {
    if (done || stopped) return;
    const timer = setInterval(() => {
      if (document.hidden || [...document.querySelectorAll("input, select, textarea")].some(fieldDiffers)) return;
      if (left.current === 0) return setStopped(true);
      left.current -= 1;
      router.refresh();
    }, EVERY);
    return () => clearInterval(timer);
  }, [done, stopped, round, router]);
  if (done) return null;
  return (
    <div aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground" data-testid="result-watch">
      {stopped ? (
        <>
          {late}
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => { left.current = MAX; setRound(round + 1); setStopped(false); router.refresh(); }}>Cek lagi</Button>
        </>
      ) : <span className="noscript:hidden">{waiting}</span>}
      <noscript>Masih diproses. Muat ulang halaman ini sebentar lagi.</noscript>
    </div>
  );
}
