import { angka } from "@/lib/format";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";

export type ActionTile = { key: string; label: string; /** What the link does; the cell itself shows only the label and the number. */ action: string; href: string; testId?: string; /** One short line under the number, for example how long the oldest waits. */ note?: ReactNode; /** A word instead of the number, for a step that is not a queue. */ value?: string } & ({ count: number; error?: undefined } | { count?: undefined; error: string });

/**
 * The work that waits, first on a home page: one number per queue, the whole cell opens it. A finished queue is quiet; a source that could not be read
 * says so and shows no number (zero and "unavailable" never look alike).
 */
export const ActionTiles = ({ items }: { items: readonly ActionTile[] }) => (
  <section aria-label="Perlu tindakan" data-panel className="overflow-hidden rounded-xl bg-border">
    <dl className="flex flex-wrap gap-px">
      {items.map((t) => (
        <div key={t.key} data-testid={t.testId} className="relative grid min-w-0 flex-1 basis-32 content-start gap-1 bg-card p-4 transition-colors hover:bg-muted sm:basis-44 sm:px-6">
          <dt className="text-sm text-muted-foreground">{t.label}</dt>
          {t.error === undefined ? (
            <dd className={cn("text-2xl font-semibold tabular-nums", !t.count && "text-muted-foreground")}>{t.value ?? angka(t.count)}</dd>
          ) : (
            <dd className="text-sm font-medium text-destructive">{t.error}</dd>
          )}
          {!!t.count && t.note && <dd className="text-xs text-muted-foreground">{t.note}</dd>}
          <dd>
            <Link href={t.href} className="absolute inset-0 -outline-offset-2!">
              <span className="sr-only">{t.count || t.error ? t.action : `Beres, buka ${t.label}`}</span>
            </Link>
          </dd>
        </div>
      ))}
    </dl>
  </section>
);
