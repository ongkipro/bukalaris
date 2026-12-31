import { Thumb } from "@/components/thumb";
import { rupiah } from "@/lib/format";
import { coverSrc } from "@/lib/media-thumb";
import type { Cover, ProductInsight, ProductSignals } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";
import { angka } from "./kpi";

type Item = { key: number; productId: number; title: string; cover: Cover | null; facts: ReactNode; rank?: number };
/** The best seller stands tallest. Whole class names, because the CSP refuses `style=`. */
const TALL = ["h-full", "h-[88%]", "h-[77%]", "h-[67%]"] as const;
const COLUMNS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-3 sm:grid-cols-4" };

/** One board of the shelf: photos stand on it, their names hang under it. */
function Board({ id, title, action, items, falling = false, testId }: { id: string; title: string; action: ReactNode; items: readonly Item[]; falling?: boolean; testId: string }) {
  return (
    <section aria-labelledby={id} className="grid min-w-0 grid-rows-[auto_auto_1fr]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pb-4 sm:px-6">
        <h2 id={id} className="scroll-mt-24 text-base font-semibold">{title}</h2>
        <div className="flex flex-wrap gap-x-4 text-sm font-medium text-primary [&_a]:inline-flex [&_a]:min-h-6 [&_a]:items-center [&_a]:underline-offset-4 [&_a:hover]:underline max-sm:[&_a]:min-h-11">{action}</div>
      </div>
      <ul data-testid={testId} className={cn("relative grid gap-x-3 px-4 sm:gap-x-4 sm:px-6", COLUMNS[items.length])}>
        <li aria-hidden className="absolute inset-x-0 top-28 h-2 bg-[#cce5ff] sm:top-40 lg:top-52" />
        {items.map((p, i) => (
          <li key={p.key} className={cn("group/good relative grid min-w-0 content-start", i === 3 && "max-sm:hidden")}>
            <span className="flex h-28 items-end sm:h-40 lg:h-52"><Thumb seed={p.productId} src={coverSrc(p.productId, p.cover, 480)} className={cn("w-full max-w-72 rounded-t-lg rounded-b-none transition-transform origin-bottom group-hover/good:scale-[1.02] motion-reduce:transition-none", falling ? TALL[i] : "h-[77%] max-w-24 sm:max-w-40")} /></span>
            <span className="mt-4.5 grid min-w-0 content-start gap-0.5 text-sm">
              <Link href={`/seller/products/${p.productId}`} className="line-clamp-2 font-medium underline-offset-4 group-hover/good:underline after:absolute after:inset-0 after:rounded-md">{p.rank && <span className="text-muted-foreground tabular-nums">{p.rank} </span>}{p.title}</Link>
              {p.facts}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What sells and what asks for attention, on one shelf (D-105). */
export function Goods({ best, period, signals, analytics }: { best: readonly ProductInsight[]; /** "hari ini", "30 hari" */ period: string; signals: ProductSignals; analytics: string }) {
  const low: Item[] = signals.lowStock.map((v) => ({ key: v.variantId, productId: v.productId, title: v.title, cover: v.cover, facts: <span className="tabular-nums"><strong className="font-semibold text-warning">Sisa {angka(v.stock)}</strong><span className="block text-xs text-muted-foreground">{v.variantTitle}{v.daysLeft !== null && ` · ${v.daysLeft ? `±${angka(v.daysLeft)} hari` : "habis hari ini"}`}</span></span> }));
  const idle: Item[] = signals.viewedNotSold.map((p) => ({ key: -p.productId, productId: p.productId, title: p.title, cover: p.cover, facts: <span className="tabular-nums">Belum laku<span className="block text-xs text-muted-foreground">{angka(p.views)} dilihat</span></span> }));
  // One of each when both have one.
  const check = idle.length && low.length ? [low[0]!, idle[0]!] : [...low, ...idle].slice(0, 2);
  if (best.length + check.length === 0) return null;
  return (
    <div data-panel className={cn("grid gap-y-8 overflow-hidden rounded-xl bg-card py-4 sm:py-6", best.length > 0 && check.length > 0 && "xl:grid-cols-[minmax(0,1fr)_24rem]")}>
      {best.length > 0 && (
        <Board id="top-heading" title={`Paling laku ${period}`} testId="best-sellers" falling action={<Link href={analytics}>Semua produk</Link>} items={best.slice(0, 4).map((p, i) => ({
          key: p.productId, productId: p.productId, title: p.title, cover: p.cover, rank: i + 1,
          facts: <span className="tabular-nums">{rupiah(p.valueIdr)}<span className="block text-xs text-muted-foreground">{angka(p.units)} terjual{p.stock !== null && `, sisa ${angka(p.stock)}`}</span></span>,
        }))} />
      )}
      {check.length > 0 && (
        <Board id="check-heading" title="Perlu dicek" testId="goods-to-check" items={check} action={<>
          {signals.lowStockCount > 0 && <Link href="/seller/inventory?tab=menipis">Stok menipis {angka(signals.lowStockCount)}</Link>}
          {signals.viewedNotSoldCount > 0 && <Link href="/seller/analytics?bagian=produk&tampil=belum-laku">Belum laku {angka(signals.viewedNotSoldCount)}</Link>}
        </>} />
      )}
    </div>
  );
}
