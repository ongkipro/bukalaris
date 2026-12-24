import type { OrderStatus } from "@bukalaris/db";
import { CheckIcon } from "lucide-react";
import { cn } from "cn";

type Step = { label: string; at: readonly OrderStatus[] };

/** Where the order stands, from its status and payment method alone: one line over the page, one sentence on phones. A cancelled or returned order has left this path, so it shows none. */
export function OrderSteps({ status, paymentMethod, hasPhysical }: { status: OrderStatus; paymentMethod: string; hasPhysical: boolean }) {
  if (status === "cancelled" || status === "returned") return null;
  const steps: Step[] = [
    paymentMethod === "cod" ? { label: "Konfirmasi", at: ["awaiting_confirmation", "on_hold"] } : { label: "Pembayaran", at: ["awaiting_payment"] },
    { label: "Siap diproses", at: ["placed"] },
    { label: "Diproses", at: ["processing"] },
    ...(hasPhysical ? [{ label: "Dikirim", at: ["shipped"] } satisfies Step] : []),
    { label: "Selesai", at: ["completed"] },
  ];
  const here = steps.findIndex((s) => s.at.includes(status));
  const done = (i: number) => i < here || status === "completed";
  return (
    <div data-testid="order-steps" className="text-sm">
      <p className="text-muted-foreground sm:hidden">Langkah {here + 1} dari {steps.length}: <span className="font-semibold text-foreground">{steps[here]?.label}</span></p>
      <ol aria-label="Progres pesanan" className="flex items-center gap-3 max-sm:hidden">
        {steps.map((s, i) => (
          <li key={s.label} aria-current={i === here ? "step" : undefined} className={cn("flex items-center gap-2 whitespace-nowrap text-muted-foreground not-last:flex-1 not-last:after:ml-1 not-last:after:h-px not-last:after:min-w-2 not-last:after:flex-1 not-last:after:bg-input/40", i === here && "font-semibold text-foreground")}>
            <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full border border-input text-xs tabular-nums", i === here && "border-primary bg-primary text-primary-foreground", done(i) && "border-success bg-success text-white")}>
              {done(i) ? <CheckIcon className="size-3.5" /> : i + 1}
            </span>
            {s.label}
            {done(i) && <span className="sr-only">(sudah)</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
