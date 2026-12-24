import { cn } from "cn";
import Link from "next/link";
import { biggestLoss, full, funnelRates, share } from "./geometry.mts";

export type FunnelRow = { key: string; label: string; /** What this step counts, in the sentence about the loss: "12 dari 40 yang mengisi keranjang". */ noun: string; count: number; href?: string | undefined };

/**
 * From visit to order (D-96): each step with its count, how many of the step before went on, and how many left. The largest loss is said once in words.
 * A step that outnumbers the one before was partly not recorded, so it has no rate.
 */
export function FunnelChart({ steps, ...props }: { steps: readonly FunnelRow[]; "data-testid"?: string }) {
  const rates = funnelRates(steps.map((s) => s.count));
  const worst = biggestLoss(rates);
  const max = Math.max(0, ...steps.map((s) => s.count));
  return (
    <div className="@container grid min-w-0 grid-rows-[1fr_auto] gap-4" {...props}>
      <ol className="grid auto-rows-fr gap-1 text-sm">
        {steps.map((s, i) => {
          const { rate, lost } = rates[i]!;
          return (
            <li key={s.key} className={cn("group/step relative -mx-2 grid min-h-11 content-center items-center gap-x-4 gap-y-1.5 rounded-md px-2 py-1.5 transition-colors", "grid-cols-[minmax(0,1fr)_auto] @lg:grid-cols-[8.5rem_minmax(0,1fr)_4rem_9.5rem]", s.href && "outline-ring hover:bg-muted has-focus-visible:bg-muted has-focus-visible:outline-2")}>
              <span className="min-w-0 truncate">{s.href ? <Link href={s.href} className="outline-none! underline-offset-4 group-hover/step:underline after:absolute after:inset-0 after:rounded-md">{s.label}</Link> : s.label}</span>
              <span className="text-right font-semibold tabular-nums @lg:order-3">{full(s.count, "angka")}</span>
              <svg aria-hidden className="h-3 w-full @lg:order-2 @max-lg:order-3">
                {s.count > 0 && <rect width={`${Math.max(0.8, (s.count / max) * 100)}%`} height="100%" rx="3" className="fill-primary" />}
              </svg>
              <span className="text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums order-4 @max-lg:w-32">
                {rate !== null && <>{share(s.count, steps[i - 1]!.count)} lanjut{lost! > 0 && <> · <span className={cn(i === worst && "font-semibold text-foreground")}>−{full(lost!, "angka")}</span></>}</>}
              </span>
            </li>
          );
        })}
      </ol>
      {worst > 0 && (
        <p className="text-sm text-muted-foreground text-pretty" data-testid="funnel-loss">
          Paling banyak berhenti sebelum <strong className="font-semibold text-foreground">{steps[worst]!.label.toLowerCase()}</strong>: {full(rates[worst]!.lost, "angka")} dari {full(steps[worst - 1]!.count, "angka")} {steps[worst - 1]!.noun}.
        </p>
      )}
    </div>
  );
}
