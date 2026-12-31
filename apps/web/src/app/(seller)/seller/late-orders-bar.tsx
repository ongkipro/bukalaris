"use client";

import { LIVE_ANSWER } from "@/components/console-nav";
import type { LateOrders } from "@bukalaris/db";
import { ClockIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** The focus outline takes the colour of the text: the blue one cannot be seen on the red bar. */
const link = "inline-flex min-h-6 items-center whitespace-nowrap underline underline-offset-4 focus-visible:outline-current! max-sm:min-h-11";

/**
 * T-201: orders that wait for the store for 2 days (calm) or 3 (red), over every page of Seller Admin. It cannot be put away; it leaves when the orders are
 * handled, within the minute of the menu's own question (`LIVE_ANSWER`). Every number is the length of the list its link opens. `renew`: the subscription lapsed,
 * so nothing can be handled before it is extended, and the red bar leads there.
 */
export function LateOrdersBar({ late: rendered, hrefs, renew }: { late: LateOrders; hrefs: { late: string; veryLate: string }; renew: boolean }) {
  const [answer, setAnswer] = useState<{ rendered: LateOrders; late: LateOrders }>();
  useEffect(() => {
    const take = (e: Event) => {
      const { late } = (e as CustomEvent<{ late?: LateOrders }>).detail;
      if (late) setAnswer({ rendered, late });
    };
    window.addEventListener(LIVE_ANSWER, take);
    return () => window.removeEventListener(LIVE_ANSWER, take);
  }, [rendered]);
  const { late, veryLate } = answer?.rendered === rendered ? answer.late : rendered; // a page the server renders again brings its own numbers
  const [shownLate, shownVery] = [late.toLocaleString("id-ID"), veryLate.toLocaleString("id-ID")];
  // Always there, so that a bar that appears or changes is read out once; the same numbers a minute later change nothing. No role="status": each page keeps its one.
  return (
    <div aria-live="polite" aria-atomic="true" className="print:hidden">
      {veryLate > 0 ? (
        <aside aria-label="Pesanan telat" data-testid="late-orders" data-level="72" className="mb-4 flex items-start gap-2 rounded-lg bg-destructive px-3 py-2.5 text-sm text-white sm:gap-2.5 sm:px-4 sm:py-3">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 sm:size-5" />
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="font-bold leading-snug sm:text-base">{shownVery} pesanan menunggu lebih dari 3 hari</p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.8125rem] sm:gap-x-4 sm:text-sm">
              {late > veryLate && <Link href={hrefs.late} className={link}>{shownLate} pesanan lebih dari 2 hari</Link>}
              <Link href={renew ? "/seller/billing" : hrefs.veryLate} className={`${link} font-bold`}>{renew ? "Perpanjang langganan" : "Proses sekarang"}</Link>
            </p>
          </div>
        </aside>
      ) : late > 0 ? (
        <aside aria-label="Pesanan telat" data-testid="late-orders" data-level="48" className="mb-4 flex items-center gap-2 rounded-lg bg-warning-soft px-3 text-sm sm:gap-2.5 sm:px-4 sm:py-1.5">
          <ClockIcon aria-hidden className="size-4 shrink-0 text-warning" />
          <div className="flex min-w-0 flex-1 items-center justify-between gap-x-3">
            <p className="py-1 leading-snug">{shownLate} pesanan menunggu lebih dari 2 hari</p>
            <Link href={hrefs.late} className={`${link} text-[0.8125rem] font-medium sm:text-sm`}>Lihat<span className="whitespace-pre max-sm:sr-only"> pesanan</span></Link>
          </div>
        </aside>
      ) : null}
    </div>
  );
}

/** Hides the redundant "Lihat langganan" link when the seller is already on `/seller/billing`. */
export function BillingBannerLink({ label }: { label: string }) {
  if (usePathname() === "/seller/billing") return null;
  return (
    <Link href="/seller/billing" className="inline-flex min-h-6 shrink-0 items-center font-medium underline underline-offset-4 max-sm:min-h-11">
      {label}
    </Link>
  );
}
