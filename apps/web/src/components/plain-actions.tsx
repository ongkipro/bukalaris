import { Button } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";

/** The state changes of a `RowMenu` as plain buttons, seen only without JavaScript, where the menu cannot open. Not inside another form. */
export const PlainActions = ({ items }: { items: readonly (false | { label: string; action: (form: FormData) => Promise<void> })[] }) => (
  <div className="hidden flex-wrap gap-2 noscript:flex">
    {items.map((item) => item && (
      <form key={item.label} action={item.action}>
        <CsrfField />
        <Button type="submit" variant="outline">{item.label}</Button>
      </form>
    ))}
  </div>
);
