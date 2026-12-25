import { tanggal } from "@/lib/format";
import type { ReactNode } from "react";

export type TimelineItem = { key: string; at: Date; text: ReactNode; /** A second line: who, a stored code, a reason. */ note?: ReactNode };

/** What happened to one record, newest first; five are shown and the rest opens in a native `details`, so it works without JavaScript. */
export function Timeline({ items, label, shown = 5, ...props }: { items: readonly TimelineItem[]; /** Names the list for a screen reader. */ label: string; shown?: number; "data-testid"?: string }) {
  const sorted = [...items].sort((a, b) => b.at.getTime() - a.at.getTime());
  const older = sorted.slice(shown);
  return (
    <div className="grid min-w-0 text-sm" {...props}>
      <Entries label={label} items={sorted.slice(0, shown)} />
      {older.length > 0 && (
        <details>
          <summary className="flex min-h-9 w-fit cursor-pointer items-center font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11">{older.length} sebelumnya</summary>
          <Entries label={`${label} sebelumnya`} items={older} />
        </details>
      )}
    </div>
  );
}

const Entries = ({ label, items }: { label: string; items: readonly TimelineItem[] }) => (
  <ol aria-label={label}>
    {items.map((item) => (
      <li key={item.key} className="relative grid gap-0.5 pb-4 pl-5 [overflow-wrap:anywhere] before:absolute before:top-1.5 before:left-0 before:size-2 before:rounded-full before:bg-input after:absolute after:top-4 after:bottom-0 after:left-[3.5px] after:w-px after:bg-border last:after:hidden">
        <span>{item.text}</span>
        {item.note}
        <time dateTime={item.at.toISOString()} className="text-xs text-muted-foreground">{tanggal(item.at)}</time>
      </li>
    ))}
  </ol>
);
