import type { Hue } from "@/lib/status";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";

const SHAPE = {
  first: "[clip-path:polygon(0_0,calc(100%-9px)_0,calc(100%-3px)_50%,calc(100%-9px)_100%,0_100%)]",
  mid: "[clip-path:polygon(0_0,calc(100%-9px)_0,calc(100%-3px)_50%,calc(100%-9px)_100%,0_100%,6px_50%)]",
  last: "[clip-path:polygon(0_0,100%_0,100%_100%,0_100%,6px_50%)]",
};
/** The coloured arrow under one stage of `of`; its parent carries `data-hue`. */
export const RibbonPart = ({ i, of, className }: { i: number; of: number; className?: string }) => <div aria-hidden className={cn("h-2 bg-(--hue)", SHAPE[i === 0 ? "first" : i === of - 1 ? "last" : "mid"], className)} />;

export type RibbonStage = { key: string; label: string; value: ReactNode; /** One short line under the label. */ note?: ReactNode; hue: Hue; /** The rows behind the number; the whole stage opens them. */ href?: string | undefined; quiet?: boolean };
/** The road something travels, one number per stage, in the order it goes (D-105). The stages of orders on the seller's home are `FlowBoard`. */
export function StageRibbon({ id, title, action, stages, ...props }: { id: string; title: string; action?: ReactNode; stages: readonly RibbonStage[]; "data-testid"?: string }) {
  return (
    <section aria-labelledby={id} data-panel className="overflow-hidden rounded-xl bg-card" {...props}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-4 sm:px-6">
        <h2 id={id} className="scroll-mt-24 text-base font-semibold">{title}</h2>
        {action}
      </div>
      {/* An amount never breaks: a stage it does not fit in takes a line of its own. */}
      <ol className="@container flex flex-wrap gap-y-2 pt-1 pb-4">
        {stages.map((s, i) => (
          <li key={s.key} data-hue={s.hue} className={cn("relative grid min-w-min flex-[1_1_40%] grid-rows-[1fr_auto] gap-2 transition-colors lg:flex-[1_1_0%]", s.href && "hover:bg-muted")}>
            <div className="grid content-start gap-0.5 px-4 pt-3 sm:max-lg:px-6 @min-[60rem]:px-6">
              <span data-value className={cn("text-lg font-bold tracking-tight whitespace-nowrap tabular-nums @min-[60rem]:text-xl @min-[78rem]:text-2xl", s.quiet && "text-muted-foreground")}>{s.value}</span>
              <span className="text-sm font-medium">{s.href ? <Link href={s.href} className="underline-offset-4 after:absolute after:inset-0 hover:underline">{s.label}</Link> : s.label}</span>
              {s.note && <span className="text-xs text-muted-foreground tabular-nums">{s.note}</span>}
            </div>
            <RibbonPart i={i} of={stages.length} />
          </li>
        ))}
      </ol>
    </section>
  );
}
