import { eq, sql } from "drizzle-orm";
import { issueSellerStepUp } from "../src/ledger/stepup.ts";
import { runOnce } from "../src/ops/jobs/jobs.ts";
import { saveProviderKey } from "../src/payments/provider-accounts.ts";
import { bindSession, type SellerScope } from "../src/platform/scoped.ts";
import { acceptSellerTerms } from "../src/platform/terms.ts";
import { job, shipment } from "../src/schema.ts";
import { placeOrder, searchDestinationAreas } from "../src/seller/commerce/checkout.ts";
import { transitionOrder } from "../src/seller/commerce/orders.ts";
import { bookShipment } from "../src/shipping/fulfillment.ts";
import { formatShippingQuote, saveCourierRules } from "../src/shipping/rules.ts";
import { setPickupAddress, shippingOptions } from "../src/shipping/shipping.ts";
import { confirmDedicatedAccount } from "../src/shipping/sync.ts";
import { setCartLine } from "../src/storefront/storefront.ts";
import { buyer, db, DESTINATION, makeStore, platform } from "./helpers.ts";
import { sessionOf } from "./t37-fixtures.ts";

// A store that ships on its own (sandbox) courier account, shared by the wave 3 order tests. The caller sets a `FakeProviderCheck` first.

export type Own = Awaited<ReturnType<typeof makeStore>> & { me: SellerScope };
export const saveKey = async (me: SellerScope, apiKey: string) =>
  saveProviderKey(me, { provider: "mengantar", environment: "sandbox", apiKey, proofId: await issueSellerStepUp(me, { action: "integrations.provider_key", subjectId: "mengantar" }) });
export async function ownStore(slug: string): Promise<Own> {
  const s = await makeStore(slug, { stock: 200 });
  const me = bindSession(s.owner, await sessionOf(s.ownerId));
  await acceptSellerTerms(me, { version: 1, agreed: true });
  await saveKey(me, `API-W3-canary-0123456789-${slug}`);
  await confirmDedicatedAccount(me, { confirmed: true });
  await setPickupAddress(me, { addressText: "Jl. Braga No. 10, Bandung", contactName: "Budi Pemilik", contactPhone: "081234567890" });
  await saveCourierRules(me, { couriers: [{ courierCode: "JNE", enabled: true, codEnabled: true }] });
  await searchDestinationAreas("menteng", undefined, s.sf);
  return { ...s, me };
}
let seq = 0;
/** A COD order on the store's own account. */
export async function codOrder(s: Own, over: Record<string, unknown> = {}) {
  const { options } = await shippingOptions(s.sf, DESTINATION.destinationAreaId, { lines: [{ quantity: 1, weightGrams: 1000 }], subtotal: 100_000 });
  const cart = await setCartLine(s.sf, undefined, { variantId: s.variantId, quantity: 1 }, "add");
  return (await placeOrder(db, cart, buyer({ shippingQuote: formatShippingQuote(options), buyerPhone: `0817${String(++seq).padStart(8, "0")}`, ...over }))).orderId;
}
export const run = () => runOnce(platform, { workerId: "W3", batch: 50 });
export const ship = async (orderId: number) => (await platform.select().from(shipment).where(eq(shipment.orderId, orderId)))[0]!;
export const makeDue = (orderId: number) => platform.update(job).set({ nextAttemptAt: sql`now() - interval '1 second'` }).where(sql`${job.payload}->>'orderId' = ${String(orderId)} and ${job.status} = 'pending'`);
/** Confirmed and booked, with the waybill of the adapter in use. */
export async function booked(s: Own, over: Record<string, unknown> = {}) {
  const orderId = await codOrder(s, over);
  await transitionOrder(s.owner, orderId, "confirm");
  await bookShipment(s.me, orderId, { pickupType: "drop_off" });
  await run();
  return orderId;
}
