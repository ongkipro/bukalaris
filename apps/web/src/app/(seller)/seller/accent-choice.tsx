import { accentLabel } from "./landing-pages/labels";
import { ACCENTS } from "@bukalaris/db";
import { cn } from "cn";

/** One choice of a few beside each other: a radio button drawn as a pill. */
export const CHOICE_PILL =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-full border bg-background py-1.5 pr-3 pl-2 text-sm has-checked:border-primary has-checked:bg-accent has-checked:font-semibold has-disabled:cursor-not-allowed has-focus-visible:ring-3 has-focus-visible:ring-ring/50 sm:min-h-9";

/** The accent colours of a store or of a landing page as radio buttons, each in the very colour the buyer sees there. */
export const AccentChoice = ({ value, of, className }: { value: string; of: "store" | "landing"; className?: string }) => (
  <div className={cn("flex flex-wrap gap-2", className)}>
    {ACCENTS.map((a) => (
      <label key={a} className={CHOICE_PILL}>
        <input type="radio" name="accent" value={a} defaultChecked={value === a} className="sr-only" />
        {of === "landing" ? (
          <span className="lp lp-swatch" data-accent={a} aria-hidden />
        ) : (
          <span className="storefront-tokens contents" data-store-accent={a === "ink" ? undefined : a} aria-hidden><span data-swatch className="size-6 rounded-full bg-primary" /></span>
        )}
        {accentLabel[a]}
      </label>
    ))}
  </div>
);
