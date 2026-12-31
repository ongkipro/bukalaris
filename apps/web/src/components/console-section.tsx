import { cn } from "cn";
import { useId, type ComponentProps, type ReactNode } from "react";

/**
 * One titled part of a console page (D-88): h2, one line of context, an optional action on the right, then content on one white
 * panel without an outline: the tinted page sets it apart (D-92). `split` puts the title beside the fields (settings). `danger` marks the part whose
 * action stops a store, an account or money: it stays at the end of the page, on a tinted ground with its own wording, never beside routine work.
 * `empty`: the sentence for a part without content; the part folds to that one line and leaves its children out.
 */
export function ConsoleSection({ id, title, description, action, danger = false, split = false, empty, className, children, ...props }: { id: string; title: ReactNode; description?: ReactNode; action?: ReactNode; danger?: boolean; split?: boolean; empty?: ReactNode; className?: string; children?: ReactNode; "data-testid"?: string }) {
  return (
    <section
      aria-labelledby={id}
      className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4", empty ? "rounded-xl px-4 py-3 sm:px-6 sm:py-4" : "rounded-xl p-4 sm:p-6", danger ? "bg-danger-soft" : "bg-card", split && "lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-x-10", className)}
      data-panel
      {...props}
    >
      <div className={cn("flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2", split && "lg:flex-col lg:justify-start")}>
        <div className={cn("min-w-0", empty ? "flex flex-wrap items-baseline gap-x-3 gap-y-1" : "grid gap-1")}>
          <h2 id={id} className={cn("min-w-0 scroll-mt-24 text-base font-semibold", danger && "text-destructive")}>{title}</h2>
          {empty && <p className="text-sm text-muted-foreground">{empty}</p>}
          {description && !empty && <p className="max-w-prose text-sm text-muted-foreground text-pretty">{description}</p>}
        </div>
        {action && <div className="flex max-w-full flex-wrap gap-2 sm:shrink-0">{action}</div>}
      </div>
      {!empty && (split ? <div className="grid min-w-0 content-start gap-4">{children}</div> : children)}
    </section>
  );
}

/** The same white surface for a part that names itself (a form, a detail beside a list). Never inside another panel. */
export const Panel = ({ className, ...props }: ComponentProps<"div">) => <div data-panel className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4 rounded-xl bg-card p-4 sm:p-6", className)} {...props} />;

/** Label and value pairs of one record; `columns` only from `sm` up. */
export const Facts = ({ items, columns = 1, className }: { items: readonly (readonly [label: ReactNode, value: ReactNode] | null | false | undefined)[]; columns?: 1 | 2 | 3; className?: string }) => (
  <dl className={cn("grid gap-x-8 gap-y-3 text-sm", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-2 lg:grid-cols-3", className)}>
    {items.map((item, i) => item && (
      <div key={i} className="grid min-w-0 content-start gap-0.5">
        <dt className="text-xs text-muted-foreground">{item[0]}</dt>
        <dd className="min-w-0 [overflow-wrap:anywhere]">{item[1]}</dd>
      </div>
    ))}
  </dl>
);

/**
 * The figures a page opens with: label, value, one line of comparison. One row with hairlines between them, no box and no icon (the label names it).
 * With `href` the whole cell is one link, named by its label and value.
 */
export function KpiStrip({ items, label }: { label: string; items: readonly { label: ReactNode; value: ReactNode; note?: ReactNode; href?: string | undefined; testId?: string }[] }) {
  const id = useId();
  const wide = items.length === 5;
  const many = items.length >= 6;
  return (
    <dl aria-label={label} data-kpis className={cn("grid grid-cols-1 gap-x-6 gap-y-5 min-[22.5rem]:grid-cols-2 min-[22.5rem]:gap-y-6", many ? "lg:grid-cols-3 xl:grid-cols-4" : wide ? "lg:grid-cols-3 xl:flex xl:gap-x-0 xl:divide-x" : "lg:flex lg:gap-x-0 lg:divide-x")}>
      {items.map((item, i) => (
        <div key={i} data-testid={item.testId} className={cn("relative grid min-w-0 content-start gap-1", many ? undefined : wide ? "xl:flex-1 xl:px-6 xl:first:pl-0 xl:last:pr-0" : "lg:flex-1 lg:px-6 lg:first:pl-0 lg:last:pr-0")}>
          <dt id={`${id}l${i}`} className="text-sm text-muted-foreground">
            {item.href ? <a href={item.href} aria-labelledby={`${id}l${i} ${id}v${i}`} className={cn("text-primary outline-none! underline-offset-4 after:absolute after:-inset-2 after:rounded-lg after:transition-colors hover:underline hover:after:bg-primary/5 focus-visible:after:outline-2 focus-visible:after:outline-ring", many ? undefined : wide ? "xl:after:inset-x-2" : "lg:after:inset-x-2")}>{item.label}</a> : item.label}
          </dt>
          <dd id={`${id}v${i}`} className={cn("text-xl font-semibold tabular-nums sm:text-2xl", !wide && !many && "lg:max-xl:text-xl")}>{item.value}</dd>
          {item.note && <dd className="text-xs text-muted-foreground">{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** One setting on a page of settings: its name and one line on the left, its control (a switch, a button, a link) on the right. Stack them in a `divide-y` box. */
export const SettingRow = ({ title, note, htmlFor, children }: { title: ReactNode; note?: ReactNode; /** The control's id, when the name is its label. */ htmlFor?: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5 first:pt-0 last:pb-0">
    <div className="grid min-w-0 flex-1 basis-60 gap-0.5 text-sm">
      {htmlFor ? <label htmlFor={htmlFor} className="font-medium">{title}</label> : <p className="font-medium">{title}</p>}
      {note && <p className="text-muted-foreground text-pretty">{note}</p>}
    </div>
    <div className="flex max-w-full flex-wrap items-center gap-2 sm:shrink-0">{children}</div>
  </div>
);

/** The stored code behind an Indonesian label: an operator quotes it in a log search or a case, so it stays on the page and breaks at 320 px. */
export const Code = ({ children }: { children: ReactNode }) => <code className="font-mono text-xs break-all text-muted-foreground">{children}</code>;

/** Quiet one-line empty state inside a section (a whole empty page uses `EmptyState`). */
export const Nothing = ({ children }: { children: ReactNode }) => <p className="py-2 text-sm text-muted-foreground">{children}</p>;

/** Jump links of a long console page, in page order; an entry the operator has no section for is left out by the caller. */
export const SectionNav = ({ items }: { items: readonly (readonly [id: string, label: string])[] }) => (
  <nav aria-label="Bagian halaman ini" className="-mx-2 flex flex-wrap items-center gap-1 text-sm">
    {items.map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex min-h-8 items-center rounded-md px-2 font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-sm:min-h-11">{label}</a>)}
  </nav>
);
