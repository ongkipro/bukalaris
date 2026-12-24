import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

const control =
  "peer block w-full rounded-lg border border-input bg-background px-3 pt-5 pb-1.5 text-base leading-5 text-foreground outline-none transition-colors focus:border-ring focus:ring-1 focus:ring-ring";
const floating =
  "pointer-events-none absolute top-3.5 left-3 max-w-[calc(100%-1.5rem)] origin-top-left truncate text-base leading-5 text-muted-foreground transition-transform motion-reduce:transition-none peer-focus:-translate-y-2 peer-focus:scale-75 peer-[:not(:placeholder-shown)]:-translate-y-2 peer-[:not(:placeholder-shown)]:scale-75";

type Common = { id: string; label: string; optional?: boolean; hint?: ReactNode; end?: ReactNode; className?: string };

/** A checkout field whose label sits in the empty field and moves up once it is used. The label is a real one; the star is drawn only. */
export function Field({ label, optional, hint, end, className, rows, ...props }: Common & (({ rows: number } & ComponentProps<"textarea">) | ({ rows?: undefined } & ComponentProps<"input">))) {
  const described = hint ? `${props.id}-help` : undefined;
  return (
    <div className={className}>
      <div className="relative">
        {rows ? (
          <textarea {...(props as ComponentProps<"textarea">)} rows={rows} placeholder=" " aria-describedby={described} className={cn(control, "min-h-20 resize-y")} />
        ) : (
          <input {...(props as ComponentProps<"input">)} placeholder=" " aria-describedby={described} className={cn(control, "h-12", end && "pr-12")} />
        )}
        <label htmlFor={props.id} className={cn(floating, props.required && "after:text-destructive after:content-['_*'/'']")}>
          {label}
          {optional && " (opsional)"}
        </label>
        {end}
      </div>
      {hint && <div id={described} className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{hint}</div>}
    </div>
  );
}
