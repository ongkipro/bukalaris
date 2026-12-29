// T-117 (PR-27, ADR-0013 decisions 12 to 14 and 36, ADR-0016 decision 21, D-37): the seller setup checklist. It reads the readiness
// functions of T-104/T-113/T-115/T-116 and keeps no state of its own; a step never shows or asks for a key — it links to the
// screen that owns the form (SC-32 `/seller/payments` with the T-116 terms section, SC-34 `/seller/shipping/account`, SC-22 `/seller/shipping`).
// T-164: a store is set up once the terms are accepted, shipping is ready and ONE way to be paid works, and COD is one. That decides what the
// checklist asks for; what a store may activate (`can`) is the catalog gate's rule and does not change with it.

import { and, eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { digitalPrepaidReady, hasOwnAccountSql, physicalActivationAllowed, storeMoneyMode, type MoneyMode } from "../ledger/boundary.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { DomainError, requireCap, requireRead, type OperatorScope, type SellerScope } from "../platform/scoped.ts";
import { openOwnerInvitation, type OwnerInvitation } from "../platform/accounts.ts";
import { inStore } from "../platform/tenant.ts";
import { membership, product, sellerTermsVersion, store, storeTermsAcceptance } from "../schema.ts";
import { courierSwitches } from "../shipping/rules.ts";
import { webhookSecretStores } from "../shipping/sync.ts";
import { gatewayEnabled } from "./gateway.ts";
import { storesReadiness, type Readiness, type ReadinessGap } from "./provider-accounts.ts";

export type SetupStepId = "terms" | "mengantar_account" | "pickup" | "couriers" | "webhook" | "autolaris" | "bank_account";
/** What stays blocked while the step is open. */
export type SetupLock = "physical" | "cod" | "qrisVa" | "bankTransfer" | "keys" | "digital";
export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** "disarankan": the webhook always, a way to be paid once another one works. Never gates the checklist away. */
  recommended: boolean;
  href: string;
  /** What stays blocked while this step is open AND nothing else has unlocked it already (never a lock the footer lists as activatable). */
  blocks: SetupLock[];
}
export interface SetupChecklist {
  steps: SetupStep[];
  can: { physical: boolean; digital: boolean; cod: boolean; qrisVa: boolean; bankTransfer: boolean };
  /** Every required step done: the card leaves (an open webhook, and a store with nothing on sale yet, keep one small note). */
  complete: boolean;
  productOnSale: boolean;
  /** A pre-0027 store still on the platform model (D-37): saving its own key or bank account moves it to its own accounts for good. */
  legacyPlatformModel: boolean;
}
export interface SetupChecklistInput {
  shipping: Readiness;
  qrisVa: Readiness;
  bankTransfer: boolean;
  termsAccepted: boolean;
  webhookSecretSet: boolean;
  /** D-79: this deployment names a payment gateway. Without one no step and no lock speaks of QRIS or virtual accounts. */
  gateway: boolean;
  /** What the store's courier switches let a buyer choose: no courier at all (how every new store starts), couriers without COD, or COD too. */
  couriers: "off" | "on" | "cod";
  productOnSale: boolean;
  legacyPlatformShipping: boolean;
  moneyMode: MoneyMode;
}

const has = (r: Readiness, ...gaps: ReadinessGap[]) => !gaps.some((g) => r.missing.includes(g));

/** The pure rule: steps in checklist order, then what each state unlocks. `can` uses the same predicates as the catalog activation gate. */
export function setupChecklist(input: SetupChecklistInput): SetupChecklist {
  const physical = physicalActivationAllowed({ moneyMode: input.moneyMode, legacyPlatformShipping: input.legacyPlatformShipping, shippingReady: input.shipping.ready });
  const can = {
    physical,
    digital: digitalPrepaidReady({ qrisVaReady: input.qrisVa.ready, bankTransferReady: input.bankTransfer }),
    cod: physical,
    qrisVa: input.qrisVa.ready,
    bankTransfer: input.bankTransfer,
  };
  const step = (id: SetupStepId, done: boolean, href: string, blocks: SetupLock[], recommended = false): SetupStep => ({
    id,
    done,
    recommended,
    href,
    blocks: done ? [] : blocks.filter((l) => l === "keys" || !can[l]),
  });
  // The ways to be paid that work now. A stored gateway key is none while the deployment has no gateway.
  const cod = input.shipping.ready && input.couriers === "cod";
  const qrisVa = input.gateway && input.qrisVa.ready;
  const steps = [
    step("terms", input.termsAccepted, "/seller/payments#syarat-penjual", ["keys", "bankTransfer"]),
    // Without a key the account screen only points back to the key form, so the step links straight to it.
    step("mengantar_account", has(input.shipping, "key", "check", "dedicated"), has(input.shipping, "key") ? "/seller/shipping/account" : "/seller/payments#mengantar", ["physical", "cod"]),
    step("pickup", has(input.shipping, "pickup_area", "pickup_registered"), "/seller/shipping", ["physical", "cod"]),
    // Couriers without COD are enough only for a store that is paid another way.
    step("couriers", input.couriers === "cod" || (input.couriers === "on" && (qrisVa || input.bankTransfer)), has(input.shipping, "key") ? "/seller/shipping#couriers" : "/seller/payments#mengantar", []),
    step("webhook", input.webhookSecretSet, "/seller/shipping/account", [], true),
    ...(input.gateway ? [step("autolaris", input.qrisVa.ready, "/seller/payments#autolaris", ["qrisVa", "digital"], cod || input.bankTransfer)] : []),
    step("bank_account", input.bankTransfer, "/seller/payments#rekening", ["bankTransfer", "digital"], cod || qrisVa),
  ];
  return {
    steps,
    can,
    complete: steps.every((st) => st.recommended || st.done),
    productOnSale: input.productOnSale,
    legacyPlatformModel: input.legacyPlatformShipping && input.moneyMode === "platform_held",
  };
}

/** The facts of these stores behind the pure rule, the same reads for one store as for many. No capability check here: every caller below makes its own first. */
async function setupInputs(exec: Executor, storeIds: number[]): Promise<Map<number, SetupChecklistInput>> {
  if (storeIds.length === 0) return new Map();
  const outer = sql`"store"."id"`; // drizzle writes `store.id` without its table here, which a subquery would read as its own id
  const [ready, webhooks, couriers, stores] = await Promise.all([
    storesReadiness(exec, storeIds),
    webhookSecretStores(exec, storeIds),
    courierSwitches(exec, storeIds),
    exec
      .select({
        id: store.id,
        legacy: store.legacyPlatformShipping,
        productOnSale: sql<boolean>`exists (select 1 from ${product} where ${product.storeId} = ${outer} and ${product.status} = 'active')`,
        termsAccepted: sql<boolean>`exists (select 1 from ${storeTermsAcceptance} where ${storeTermsAcceptance.storeId} = ${outer} and ${storeTermsAcceptance.version} = (select max(${sellerTermsVersion.version}) from ${sellerTermsVersion}))`,
        ownAccount: hasOwnAccountSql(outer),
      })
      .from(store)
      .where(inArray(store.id, storeIds)),
  ]);
  return new Map(stores.map((s) => [s.id, {
    ...ready.get(s.id)!,
    termsAccepted: s.termsAccepted,
    webhookSecretSet: webhooks.has(s.id),
    gateway: gatewayEnabled(),
    couriers: couriers.get(s.id)!,
    productOnSale: s.productOnSale,
    legacyPlatformShipping: s.legacy,
    moneyMode: s.ownAccount ? "seller_owned" : "platform_held",
  }]));
}
async function storeSetup(exec: Executor, storeId: number): Promise<SetupChecklist> {
  const input = (await setupInputs(exec, [storeId])).get(storeId);
  if (!input) throw new DomainError("not_found", "Toko tidak ditemukan.");
  return setupChecklist(input);
}

/** SC-01 "Persiapan toko" (owner only): the checklist of one store. Never a key, a hint, a fingerprint or a webhook secret. Needs `integrations.manage` and `shipping.manage`. */
export async function sellerSetupChecklist(scope: SellerScope): Promise<SetupChecklist> {
  requireRead(scope, "integrations.manage"); // D-49: a read (the dashboard still hides the card while billing is read-only)
  requireRead(scope, "shipping.manage");
  return inStore(scope, ({ exec }) => storeSetup(exec, scope.storeId));
}

/** SA-03 (C17): the same checklist for an operator with `tenants.read`: which step is open, never a key, a bank number or a contact. */
export async function operatorSetupChecklist(op: OperatorScope, storeId: number): Promise<SetupChecklist> {
  await requirePlatformCap(op, "tenants.read");
  return storeSetup(op.exec, storeId);
}

/** Nobody belongs to the store yet, by what became of the invitation of its owner. */
export type OwnerBlocker = `owner_${OwnerInvitation["state"] | "none"}`;
export type SellingBlocker = SetupStepId | "product";
/** What keeps a store from selling: its first open required step, and after those a product on sale. Null: it can sell. */
export const sellingBlocker = (c: SetupChecklist): SellingBlocker | null => c.steps.find((st) => !st.done && !st.recommended)?.id ?? (c.productOnSale ? null : "product");
/**
 * T-188: the active stores that cannot sell yet with what blocks each, of `among` or of all. Without a member no setup step can be taken, so the owner's invitation comes first. The tile, the group and the row of the store list all read
 * this, so a count is the rows it opens. A suspended store is another matter and is left out.
 * lazy: without `among` this reads the setup rows of every active store in about ten queries; keep a stored flag when there are thousands of stores.
 */
export async function sellingBlockers(op: OperatorScope, among?: number[]): Promise<Map<number, SellingBlocker | OwnerBlocker>> {
  await requirePlatformCap(op, "tenants.read");
  const active = await op.exec.select({ id: store.id }).from(store).where(and(eq(store.status, "active"), among && inArray(store.id, among)));
  const inputs = await setupInputs(op.exec, active.map((s) => s.id));
  const manned = new Set((await op.exec.selectDistinct({ id: membership.storeId }).from(membership).where(inArray(membership.storeId, active.map((s) => s.id)))).map((m) => m.id));
  const owners = new Map<number, OwnerBlocker>();
  // lazy: one query per store without a member, which is none or a few; join them when many invitations are open at once.
  for (const { id } of active) if (!manned.has(id)) owners.set(id, `owner_${(await openOwnerInvitation(op.exec, id))?.state ?? "none"}`);
  return new Map([...inputs].flatMap(([id, input]) => {
    const blocker = owners.get(id) ?? sellingBlocker(setupChecklist(input));
    return blocker ? [[id, blocker] as const] : [];
  }));
}

/** T-164: true while the store still ships on the Bukalaris account, which only a pre-0027 store does (D-37). Every other store ships on its own Mengantar account or not at all. Owner and staff. */
export async function shipsOnPlatformAccount(scope: SellerScope): Promise<boolean> {
  requireCap(scope, "shipping.read");
  return inStore(scope, async ({ exec }) => {
    const [s] = await exec.select({ legacy: store.legacyPlatformShipping }).from(store).where(eq(store.id, scope.storeId));
    return (s?.legacy ?? false) && (await storeMoneyMode(exec, scope.storeId)) === "platform_held";
  });
}
