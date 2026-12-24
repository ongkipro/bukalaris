"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError, withError } from "@/lib/errors";
import { saveShippingRules, SELLER_COURIERS, setPickupAddress, setPickupArea } from "@bukalaris/db";
import { redirect } from "next/navigation";

const PAGE = "/seller/shipping";
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

async function run(section: string, op: () => Promise<unknown>) {
  let error: string | undefined;
  try {
    await op();
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(PAGE, error) : savedAt(PAGE, section));
}

export async function setPickupAreaAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("pickup", () => setPickupArea(scope, { areaId: text(f, "areaId"), areaLabel: text(f, "areaLabel") }));
}

export async function setPickupAddressAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  // T-105: a store on its own courier account also sends the pickup contact (registered with that account).
  const contact = f.has("contactName") ? { contactName: text(f, "contactName"), contactPhone: text(f, "contactPhone") } : {};
  await run("pickup", () => setPickupAddress(scope, { addressText: text(f, "addressText"), ...contact }));
}

/** The couriers, their COD and the COD settings in one save; every known courier is sent, an unchecked box is off. */
export async function saveShippingRulesAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run("couriers", () => saveShippingRules(scope, {
    couriers: SELLER_COURIERS.map((courierCode) => ({ courierCode, enabled: f.get(`enabled:${courierCode}`) === "on", codEnabled: f.get(`cod:${courierCode}`) === "on", refusalSeen: f.get(`refused:${courierCode}`) === "1" })),
    settings: { codEnabled: f.get("codEnabled") === "on", codFeeBearer: text(f, "codFeeBearer"), codBlockedProvinces: f.getAll("blocked").map(String), revision: text(f, "revision") },
  }));
}
