// BILL-7 billing period formula and the access-state arithmetic. Pure functions: no clock, no database. Dates are Asia/Jakarta
// calendar dates as `YYYY-MM-DD` strings; Indonesia has no DST, so Jakarta is a fixed UTC+7 and instants convert exactly.
// The same formula is a database invariant (the `subscription_invoice_guard` trigger computes `anchor + k months` in SQL).

export const JAKARTA_OFFSET_MS = 7 * 3_600_000;
export const DAY_MS = 86_400_000;

export type BillingState = "trial" | "active" | "past_due" | "suspended" | "vip";

/** Asia/Jakarta calendar date of an instant. */
export const jakartaDate = (at: Date): string => new Date(at.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 10);
/** The instant a Jakarta calendar date starts (00:00 WIB). */
export const jakartaMidnight = (date: string): Date => new Date(Date.parse(`${date}T00:00:00Z`) - JAKARTA_OFFSET_MS);

/** A calendar month `YYYY-MM` as an address carries it; anything that is no month is null. */
export const monthOf = (v: unknown): string | null => (typeof v === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v) ? v : null);
/** The last day of a period from its stored end, which is the first day after it. */
export const lastDay = (end: string): string => new Date(Date.parse(`${end}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

const parts = (date: string): [number, number, number] => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError(`invalid date ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};
const daysInMonth = (year: number, month1: number) => new Date(Date.UTC(year, month1, 0)).getUTCDate();
const iso = (y: number, m1: number, d: number) => `${String(y).padStart(4, "0")}-${String(m1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** `anchor + months` with the day clamped to the month's last day (31 Oct + 1 = 30 Nov, + 4 = 28 Feb). Always computed from the anchor, never from a previous end. */
export function addMonthsClamped(anchor: string, months: number): string {
  if (!Number.isInteger(months)) throw new RangeError("months must be an integer");
  const [y, m, d] = parts(anchor);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month1 = (total % 12) + 1;
  return iso(year, month1, Math.min(d, daysInMonth(year, month1)));
}

/** `months` periods from period `k` on: `[anchor + k months, anchor + (k + months) months)`, end exclusive. */
export function periodBounds(anchor: string, index: number, months = 1): { start: string; end: string } {
  if (!Number.isInteger(index) || index < 0) throw new RangeError("period index must be a non-negative integer");
  return { start: addMonthsClamped(anchor, index), end: addMonthsClamped(anchor, index + months) };
}

/** Index of the period containing a Jakarta date, or -1 before the anchor (still in the trial). */
export function periodIndexAt(anchor: string, date: string): number {
  if (date < anchor) return -1;
  const [ay, am] = parts(anchor);
  const [y, m] = parts(date);
  let k = Math.max(0, (y - ay) * 12 + (m - am));
  while (k > 0 && addMonthsClamped(anchor, k) > date) k--;
  while (addMonthsClamped(anchor, k + 1) <= date) k++;
  return k;
}

/**
 * The next period to invoice: the first one from the running period on (period 0 before the anchor) that `covered` does not reach. `due` from `leadMs`
 * before it starts, so it can be paid before the covered time ends.
 */
export function nextPeriod(anchor: string, covered: Date | null, now: Date, leadMs: number): { index: number; due: boolean; opensAt: Date } {
  let index = Math.max(0, periodIndexAt(anchor, jakartaDate(now)));
  while (covered && covered >= jakartaMidnight(periodBounds(anchor, index).end)) index++;
  const opensAt = new Date(jakartaMidnight(periodBounds(anchor, index).start).getTime() - leadMs);
  return { index, due: now >= opensAt, opensAt };
}

/** T-197: an unpaid invoice lapses with its FIRST period, whatever its term: nothing is billed backwards (D-20) and the next one starts in the period that runs. */
export const invoiceLapsed = (anchor: string, periodIndex: number, now: Date): boolean => periodIndex < periodIndexAt(anchor, jakartaDate(now));

/** The open VIP row of a store: until when it is free, and until when it stays covered after that (both null: until somebody ends it). */
export type VipFacts = { endsAt: Date | null; resumeUntil: Date | null };
export const vipRuns = (vip: VipFacts | null, now: Date): boolean => vip !== null && (vip.endsAt === null || now < vip.endsAt);
/** The end of what covers the store besides its trial: the billed or comped time, or the time given back by a VIP that ran out and is not closed yet. */
export function coveredThrough(currentPeriodEnd: Date | null, vip: VipFacts | null, now: Date): Date | null {
  const resumed = vip && !vipRuns(vip, now) ? vip.resumeUntil : null;
  return resumed && (!currentPeriodEnd || resumed > currentPeriodEnd) ? resumed : currentPeriodEnd;
}
/**
 * T-198: how long a store stays covered when its VIP ends at `end`. The covered time it had left when it became VIP (`leftMs`) runs again from there, at
 * least the grace, rounded up to the end of that billing period: writes never stop on the day the VIP ends, no VIP day is billed and the next invoice
 * starts on a period boundary.
 */
export function vipResume(anchor: string, end: Date, leftMs: number, graceDays: number): Date {
  const at = new Date(end.getTime() + Math.max(leftMs, graceDays * DAY_MS));
  const { start, end: next } = periodBounds(anchor, Math.max(0, periodIndexAt(anchor, jakartaDate(at))));
  return at <= jakartaMidnight(start) ? jakartaMidnight(start) : jakartaMidnight(next);
}

/** Trial end = creation instant plus the trial days; the billing anchor is the Jakarta date of that instant. */
export function trialSchedule(createdAt: Date, trialDays: number): { trialEndsAt: Date; anchor: string } {
  const trialEndsAt = new Date(createdAt.getTime() + trialDays * DAY_MS);
  return { trialEndsAt, anchor: jakartaDate(trialEndsAt) };
}

export type DerivedState = {
  state: BillingState;
  /** Writes are allowed while covered (trial, paid period or VIP running) and during the grace; they stop when the grace ends (owner, 2026-12-25). */
  writable: boolean;
  /** The instant coverage ends: the later of the trial end and the covered period end, or the end of a dated VIP. For a VIP without an end it is what the store had before. */
  coveredUntil: Date;
  pastDueAt: Date | null;
  graceEndsAt: Date | null;
};

/**
 * The billing state at `now` from the stored facts alone, so access never depends on a cron run having happened:
 * `vip` while a VIP runs, whatever else is true; trial until `trialEndsAt`; `active` while a paid or comp period covers `now`; otherwise `past_due` from the instant coverage
 * ended until `graceDays` later, then `suspended`. `graceDays` is the plan value in force when coverage ended.
 */
export function deriveBillingState(input: { trialEndsAt: Date; coveredThrough: Date | null; graceDays: number; now: Date; vip?: VipFacts | null }): DerivedState {
  const { trialEndsAt, coveredThrough, graceDays, now, vip = null } = input;
  const coveredUntil = coveredThrough && coveredThrough > trialEndsAt ? coveredThrough : trialEndsAt;
  if (vipRuns(vip, now)) return { state: "vip", writable: true, coveredUntil: vip!.endsAt ?? coveredUntil, pastDueAt: null, graceEndsAt: null };
  if (coveredThrough && now < coveredThrough) return { state: "active", writable: true, coveredUntil, pastDueAt: null, graceEndsAt: null };
  if (now < trialEndsAt) return { state: "trial", writable: true, coveredUntil, pastDueAt: null, graceEndsAt: null };
  const pastDueAt = coveredUntil;
  const graceEndsAt = new Date(pastDueAt.getTime() + graceDays * DAY_MS);
  const inGrace = now < graceEndsAt;
  return { state: inGrace ? "past_due" : "suspended", writable: inGrace, coveredUntil, pastDueAt, graceEndsAt };
}
