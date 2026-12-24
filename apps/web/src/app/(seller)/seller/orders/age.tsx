import { LATE_DAYS, type OrderStatus } from "@bukalaris/db";

const HOUR = 3_600_000;
/** What waits for the seller: only these turn late. */
const WORK: readonly OrderStatus[] = ["awaiting_confirmation", "on_hold", "placed", "processing"];

/** "nunggu 2 hari": how long an open order stands at its present step. Nothing for a closed order, and nothing in the first hour. */
export function ageOf(status: OrderStatus, since: Date, now = Date.now()): { text: string; late: boolean } | undefined {
  const hours = Math.floor((now - since.getTime()) / HOUR);
  if (hours < 1 || ["completed", "cancelled", "returned"].includes(status)) return undefined;
  const long = hours < 24 ? `${hours} jam` : `${Math.floor(hours / 24)} hari`;
  return { text: status === "shipped" ? `${long} di jalan` : `nunggu ${long}`, late: WORK.includes(status) && hours >= LATE_DAYS * 24 };
}

export function Age({ status, since }: { status: OrderStatus; since: Date }) {
  const age = ageOf(status, since);
  return age && <span data-testid="order-age" className={`text-xs ${age.late ? "font-medium text-warning" : "text-muted-foreground"}`}>{age.text}</span>;
}
