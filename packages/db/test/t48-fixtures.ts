import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../src/client.ts";
import { decideApproval } from "../src/ops/capabilities-approvals.ts";
import { sealShippingKey } from "../src/shipping/credentials.ts";
import { applyShippingSettings, requestMarginRule, requestShippingSettings } from "../src/shipping/policy.ts";
import { setMarginRule } from "../src/shipping/shipping.ts";
import { order, orderFinancials } from "../src/schema.ts";
import { storeShippingAccount } from "../src/shipping/schema-accounts.ts";
import type { OperatorScope } from "../src/platform/scoped.ts";
import { admin, makeOperator, platform } from "./helpers.ts";

/** The real margin flow (request, second operator approves, requester applies). */
export async function setMargin(op: OperatorScope, rule: { fixedIdr: number | string; percentBps: number; roundTo: number | string }) {
  const { approvalId } = await requestMarginRule(op, rule);
  await decideApproval(await makeOperator(["shipping.manage"]), approvalId, "approve");
  return setMarginRule(op, rule, approvalId);
}

export async function setSettings(op: OperatorScope, input: { preferPartner: boolean; discountIdr: number; discountBps: number }, reason = "pengaturan uji") {
  const [row] = await platform.execute<{ revision: number }>(sql`select revision from shipping_control where key = 'default'`);
  const body = { ...input, revision: Number(row!.revision), reason };
  const { approvalId } = await requestShippingSettings(op, body);
  await decideApproval(await makeOperator(["shipping.manage"]), approvalId, "approve");
  await applyShippingSettings(op, approvalId, body);
}

export const KNOWN_SECRET_CANARY = "sk-canary-partner-key-0123456789";
/** The account of a store from before ADR-0013. No code makes one any more (T-239, ADR-0018); orders made on it keep it, so the tests of those orders write it. */
export async function partnerRow(storeId: number) {
  await admin.execute(sql`insert into store_shipping_account (store_id, kind, status, external_user_id) values (${storeId}, 'partner_managed', 'pending', ${`store:${storeId}`}) on conflict (store_id, kind) do nothing`);
}
export async function provision(storeId: number, db: Db = platform, apiKey = `fake-${randomUUID()}`) {
  await partnerRow(storeId);
  const row = (await accountsOf(storeId)).find((a) => a.kind === "partner_managed")!;
  await db.update(storeShippingAccount).set({ ...sealShippingKey(apiKey, storeId, row.id), mengantarSellerId: `fake-${storeId}`, status: "active", lastResult: "ready", lastCheckedAt: new Date(), revision: row.revision + 1 }).where(eq(storeShippingAccount.id, row.id));
  return { accountId: row.id, outcome: "active" as const };
}
export async function accountsOf(storeId: number) {
  return platform.select().from(storeShippingAccount).where(eq(storeShippingAccount.storeId, storeId)).orderBy(storeShippingAccount.id);
}
export async function orderAccount(orderId: number) {
  const [o] = await platform.select({ id: order.shippingAccountId, kind: order.shippingAccountKind }).from(order).where(eq(order.id, orderId));
  const [f] = await platform.select({ id: orderFinancials.shippingAccountId, kind: orderFinancials.shippingAccountKind }).from(orderFinancials).where(eq(orderFinancials.orderId, orderId));
  return { order: o!, financials: f! };
}
export const newToken = () => randomUUID();
export { admin };
