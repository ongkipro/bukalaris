// T-117 (PR-27, ADR-0013 decisions 12 to 14 and 36, ADR-0016 decision 21, D-37): the seller setup checklist. It reads the readiness
// functions of T-104/T-113/T-115/T-116 and keeps no state of its own; a step never shows or asks for a key — it links to the
// screen that owns the form (SC-32 `/seller/payments` with the T-116 terms section, SC-34 `/seller/shipping/account`, SC-22 `/seller/shipping`).
// T-164: a store is set up once the terms are accepted, shipping is ready and ONE way to be paid works, and COD is one. That decides what the
// checklist asks for; what a store may activate (`can`) is the catalog gate's rule and does not change with it.

import { eq, sql } from "drizzle-orm";
import { digitalPrepaidReady, physicalActivationAllowed, storeMoneyMode, type MoneyMode } from "../ledger/boundary.ts";
import { sellerTermsStatus } from "../platform/terms.ts";
import { requirePlatformCap } from "../ops/capabilities.ts";
import { requireCap, requireRead, type OperatorScope, type SellerScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { product, store } from "../schema.ts";
import { courierSwitches } from "../shipping/rules.ts";
import { webhookSecretSet } from "../shipping/sync.ts";
import { gatewayEnabled } from "./gateway.ts";
import { storeReadiness, type Readiness, type ReadinessGap } from "./provider-accounts.ts";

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

/** The facts of one store behind the pure rule. No capability check here: both callers below make their own first. */
async function setupInput(scope: Pick<SellerScope, "exec" | "storeId">): Promise<SetupChecklistInput> {
  const [ready, webhook, terms, couriers, [s], moneyMode] = await Promise.all([
    storeReadiness(scope),
    webhookSecretSet(scope),
    sellerTermsStatus(scope),
    courierSwitches(scope),
    inStore(scope, ({ exec }) =>
      exec
        .select({ legacy: store.legacyPlatformShipping, productOnSale: sql<boolean>`exists (select 1 from ${product} where ${product.storeId} = ${scope.storeId} and ${product.status} = 'active')` })
        .from(store)
        .where(eq(store.id, scope.storeId)),
    ),
    inStore(scope, ({ exec }) => storeMoneyMode(exec, scope.storeId)),
  ]);
  return {
    shipping: ready.shipping,
    qrisVa: ready.qrisVa,
    bankTransfer: ready.bankTransfer,
    termsAccepted: terms.acceptedCurrent,
    webhookSecretSet: webhook,
    gateway: gatewayEnabled(),
    couriers,
    productOnSale: s?.productOnSale ?? false,
    legacyPlatformShipping: s?.legacy ?? false,
    moneyMode,
  };
}

/** SC-01 "Persiapan toko" (owner only): the checklist of one store. Never a key, a hint, a fingerprint or a webhook secret. Needs `integrations.manage` and `shipping.manage`. */
export async function sellerSetupChecklist(scope: SellerScope): Promise<SetupChecklist> {
  requireRead(scope, "integrations.manage"); // D-49: a read (the dashboard still hides the card while billing is read-only)
  requireRead(scope, "shipping.manage");
  return setupChecklist(await setupInput(scope));
}

/** SA-03 (C17): the same checklist for an operator with `tenants.read`: which step is open, never a key, a bank number or a contact. */
export async function operatorSetupChecklist(op: OperatorScope, storeId: number): Promise<SetupChecklist> {
  await requirePlatformCap(op, "tenants.read");
  return setupChecklist(await setupInput({ exec: op.exec, storeId }));
}

/** T-164: true while the store still ships on the Bukalaris account, which only a pre-0027 store does (D-37). Every other store ships on its own Mengantar account or not at all. Owner and staff. */
export async function shipsOnPlatformAccount(scope: SellerScope): Promise<boolean> {
  requireCap(scope, "shipping.read");
  return inStore(scope, async ({ exec }) => {
    const [s] = await exec.select({ legacy: store.legacyPlatformShipping }).from(store).where(eq(store.id, scope.storeId));
    return (s?.legacy ?? false) && (await storeMoneyMode(exec, scope.storeId)) === "platform_held";
  });
}
