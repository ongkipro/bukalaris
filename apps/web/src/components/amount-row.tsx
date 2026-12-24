import type { ComponentProps, ReactNode } from "react";

/**
 * One line of a money list (balance entries, payouts, invoices, commissions): what it is on the left; the amount above its status on the
 * right, so the amounts form one right-aligned column at every width and nothing scrolls sideways at 320 px.
 */
export function AmountRow({ title, children, amount, badge, ...props }: { title: ReactNode; children?: ReactNode; amount: ReactNode; badge?: ReactNode } & Omit<ComponentProps<"li">, "title">) {
  return (
    <li {...props} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 py-3 text-sm">
      <div className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
        <div className="font-medium">{title}</div>
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
      <div className="grid max-w-40 justify-items-end gap-1 text-right sm:max-w-none">
        <span className="font-medium whitespace-nowrap tabular-nums">{amount}</span>
        {badge}
      </div>
    </li>
  );
}
