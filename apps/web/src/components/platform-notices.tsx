"use client";

import { Button } from "@/components/ui/button";
import { noticeAwayCookie } from "@/lib/notice-away";
import type { SellerNotice } from "@bukalaris/db";
import { cn } from "cn";
import { InfoIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useState } from "react";

const TONE = { info: { icon: InfoIcon, word: "Info", ink: "text-primary" }, warning: { icon: TriangleAlertIcon, word: "Peringatan", ink: "text-warning" } } as const;

/** Plain text: line breaks stand, an address in it is not a link. */
function Line({ notice, onAway }: { notice: SellerNotice; onAway?: (() => void) | undefined }) {
  const { icon: Icon, word, ink } = TONE[notice.tone];
  return (
    <div className="flex items-start gap-2.5" data-testid="platform-notice">
      <Icon className={cn("mt-0.5 size-4 shrink-0", ink)} aria-hidden />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="font-semibold"><span className="sr-only">{word}: </span>{notice.title}</p>
        <p className="max-w-prose whitespace-pre-line">{notice.body}</p>
      </div>
      {onAway && (
        <Button type="button" variant="ghost" size="icon-sm" className="-my-1.5 -mr-2 shrink-0 max-sm:-my-2.5 max-sm:size-11 noscript:hidden" aria-label={`Sembunyikan pengumuman: ${notice.title}`} onClick={onAway}>
          <XIcon aria-hidden />
        </Button>
      )}
    </div>
  );
}

/**
 * T-191: what the platform says to every seller, as one band over the page: the first notice (warnings lead) and the rest behind "1 lainnya".
 * Putting one away is remembered by this browser; without JavaScript it stays. `preview`: the same band in the Owner console, nothing to put away.
 */
export function PlatformNotices({ notices, preview = false }: { notices: readonly SellerNotice[]; preview?: boolean }) {
  const [away, setAway] = useState<readonly number[]>([]);
  const [first, ...rest] = notices.filter((n) => !away.includes(n.id));
  if (!first) return null;
  const putAway = (id: number) => () => {
    document.cookie = noticeAwayCookie(document.cookie, id, window.location.protocol === "https:");
    setAway((ids) => [...ids, id]);
    document.getElementById("main")?.focus({ preventScroll: true }); // the button is gone
  };
  return (
    <aside aria-label={preview ? "Pratinjau pengumuman" : "Pengumuman Bukalaris"} className={cn("rounded-lg px-4 py-3 text-sm print:hidden", !preview && "mb-6", first.tone === "warning" ? "bg-warning-soft" : "bg-accent")}>
      <Line key={first.id} notice={first} onAway={preview ? undefined : putAway(first.id)} />
      {rest.length > 0 && (
        <details>
          <summary className="ml-6.5 inline-flex min-h-6 cursor-pointer items-center font-medium underline underline-offset-4 max-sm:min-h-11">{rest.length} lainnya</summary>
          <div className="mt-2 grid gap-3">{rest.map((n) => <Line key={n.id} notice={n} onAway={putAway(n.id)} />)}</div>
        </details>
      )}
    </aside>
  );
}
