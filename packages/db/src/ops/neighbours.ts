// Previous and next on a console record (U16): the ids beside it in the list it was opened from. Ids only, so no person is read and nothing is recorded.
import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Executor } from "../client.ts";
import type { TransferKind } from "../ledger/transfer.ts";
import type { OperatorScope } from "../platform/scoped.ts";
import { requirePlatformCap } from "./capabilities.ts";

export type Neighbours = { previous: number | null; next: number | null };

/** The rows right above and below `own` under the filter and order of its list. The record itself always counts, so one that a step just moved out of the filter keeps its neighbours. */
export async function neighboursOf(exec: Executor, list: { id: AnyColumn | SQL; from: SQL; found: SQL | undefined; order: SQL[] }, own: number): Promise<Neighbours> {
  const [r] = await exec.execute<{ previous: string | null; next: string | null }>(sql`
    select previous, next from (
      select ${list.id} as id, lag(${list.id}) over w as previous, lead(${list.id}) over w as next
        from ${list.from} where (${list.found ?? sql`true`}) or ${list.id} = ${own}
      window w as (order by ${sql.join(list.order, sql`, `)})) t
     where t.id = ${own}`);
  const id = (v: string | null | undefined) => (v == null ? null : Number(v));
  return { previous: id(r?.previous), next: id(r?.next) };
}

/** Payouts or refunds of one queue. `transferQueue` itself records a read of bank digits on every call, which a link does not need. */
export async function transferNeighbours(op: OperatorScope, kind: TransferKind, own: number, queue: { statuses: readonly string[]; oldestFirst: boolean }): Promise<Neighbours> {
  await requirePlatformCap(op, kind === "payout" ? "payouts.process" : "refunds.process");
  return neighboursOf(op.exec, { id: sql`t0.id`, from: sql`${sql.identifier(kind)} t0`, found: sql`t0.status in (${sql.join(queue.statuses.map((s) => sql`${s}`), sql`, `)})`, order: [queue.oldestFirst ? sql`t0.id asc` : sql`t0.id desc`] }, own);
}
