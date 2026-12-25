import { LATE_HOURS, VERY_LATE_HOURS, type OrderStatus } from "@bukalaris/db";

const HOUR = 3_600_000;
type Standing = { status: OrderStatus; statusSince: Date; /** Since when the order waits for the store; null when its next step is not the store's. */ waitingSince: Date | null };

/** "nunggu 2 hari": how long an order waits for the store, whatever the store did meanwhile (T-201); any other open order counts from its present step and is never late. Nothing for a closed order, and nothing in the first hour. */
export function ageOf({ status, statusSince, waitingSince }: Standing, now = Date.now()): { text: string; late: 0 | 1 | 2 } | undefined {
  const hours = Math.floor((now - (waitingSince ?? statusSince).getTime()) / HOUR);
  if (hours < 1 || ["completed", "cancelled", "returned"].includes(status)) return undefined;
  const long = hours < 24 ? `${hours} jam` : `${Math.floor(hours / 24)} hari`;
  return { text: status === "shipped" ? `${long} di jalan` : `nunggu ${long}`, late: !waitingSince || hours < LATE_HOURS ? 0 : hours < VERY_LATE_HOURS ? 1 : 2 };
}

const INK = ["text-muted-foreground", "font-medium text-warning", "font-bold text-destructive"] as const;
export function Age({ of }: { of: Standing }) {
  const age = ageOf(of);
  return age && <span data-testid="order-age" className={`text-xs ${INK[age.late]}`}>{age.text}</span>;
}
