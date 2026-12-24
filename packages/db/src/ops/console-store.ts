import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { billingAccess } from "../billing/access.ts";
import { compState } from "../billing/console.ts";
import { vipState } from "../billing/vip.ts";
import { operatorSetupChecklist } from "../payments/setup-checklist.ts";
import type { OperatorScope } from "../platform/scoped.ts";
import { shippingAccountHealth } from "../shipping/accounts.ts";
import { order, store } from "../schema.ts";
import { containing, searchText } from "../seller/commerce/search.ts";
import { riskQueue } from "./accounts-governance-stores.ts";
import { operatorCapabilities, requirePlatformCap } from "./capabilities.ts";
import { card } from "./console-card.ts";
import type { PlatformCapability } from "./schema-ops.ts";

/**
 * SA-03 "Kesiapan dan langganan" (C17): where one store stands, each part from its own source, so a part that cannot be read says so instead of
 * showing 0 and a part this operator may not read is `hidden`. No key, bank number, contact or score: only which step is open.
 */
export async function consoleStorePanel(op: OperatorScope, storeId: number) {
  await requirePlatformCap(op, "tenants.read");
  const caps = await operatorCapabilities(op.exec, op.userId);
  const [subscription, setup, lastOrder, risk, comp, courier, vip] = await Promise.all([
    card(caps.includes("billing.read"), async () => {
      const { state, coveredUntil, vip } = await billingAccess({ exec: op.exec, storeId });
      return { state, coveredUntil: vip ? vip.until : coveredUntil };
    }),
    card(true, () => operatorSetupChecklist(op, storeId)),
    // The same orders as the last-order column of the store list: no test order, no cancelled one.
    card(true, async () => {
      const [row] = await op.exec
        .select({ id: order.id, createdAt: order.createdAt })
        .from(order)
        .where(and(eq(order.storeId, storeId), sql`not ${order.testOrder}`, sql`${order.status} <> 'cancelled'`))
        .orderBy(desc(order.id))
        .limit(1);
      return row ?? null;
    }),
    card(true, async () => {
      const { flags, rules } = await riskQueue(op, { storeId });
      return flags.map((f) => ({ key: f.key, count: f.count, rule: rules.find((r) => r.key === f.key)?.rule ?? f.key }));
    }),
    card(caps.includes("billing.manage"), () => compState(op, storeId)),
    card(caps.includes("shipping.manage"), async () => (await shippingAccountHealth(op, { storeId })).stores[0] ?? null),
    card(caps.includes("billing.manage"), () => vipState(op, storeId)),
  ]);
  return { subscription, setup, lastOrder, risk, comp, courier, vip };
}
export type ConsoleStorePanel = Awaited<ReturnType<typeof consoleStorePanel>>;

export type StoreChoice = { id: number; name: string; slug: string; status: "active" | "suspended" };
export const STORE_CHOICES = 8;
/** What a form about one store offers instead of an id field: the chosen store by its name, or the first matches of a search by name, address or id. `capability` is the one of the form. */
export async function storeChoices(op: OperatorScope, capability: PlatformCapability, { id, q = "" }: { id?: number | undefined; q?: string | undefined }): Promise<{ chosen: StoreChoice | null; matches: StoreChoice[]; total: number }> {
  await requirePlatformCap(op, capability);
  const columns = { id: store.id, name: store.name, slug: store.slug, status: store.status };
  if (id) {
    const [chosen] = await op.exec.select(columns).from(store).where(eq(store.id, id));
    if (chosen) return { chosen, matches: [], total: 0 };
  }
  const text = searchText(q);
  const found = text ? or(ilike(store.name, containing(text)), ilike(store.slug, containing(text)), sql`${store.id}::text = ${text}`) : undefined;
  const rows = await op.exec.select({ ...columns, total: sql<number>`(count(*) over ())::int` }).from(store).where(found).orderBy(asc(sql`lower(${store.name})`), asc(store.id)).limit(STORE_CHOICES);
  return { chosen: null, matches: rows.map(({ total: _, ...s }) => s), total: rows[0]?.total ?? 0 };
}
