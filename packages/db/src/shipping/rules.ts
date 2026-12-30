import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "../client.ts";
import { DomainError, requireCap, type SellerScope, type StorefrontScope } from "../platform/scoped.ts";
import { inStore } from "../platform/tenant.ts";
import { hit } from "../platform/rate-limit.ts";
import { COD_FEE_CODE, isPricedChannel, paymentFee, type FeeSchedule } from "../payments/contract.ts";
import { auditLog, courierServicePolicy } from "../schema.ts";
import { codFits, goodsValueFits, weightFits } from "./courier-rules.ts";
import { COURIER_LABELS, routeUnsupported } from "./mengantar/adapter.ts";
import { CREATE_ORDER_COURIER } from "./mengantar/booking.ts";
import { deliveryTime, type CourierRate } from "./mengantar/schemas.ts";
import { PROVINCE_CODES, provinceCode, type ProvinceCode } from "./provinces.ts";
import { storeShippingAccount, type ProviderEnvironment } from "./schema-accounts.ts";
import { shippingArea, storeCourierRule, storeShippingSetting } from "./schema-shipping.ts";
import { courierLabel, sellerMengantar, sellerTransport, type SellerArea } from "./seller.ts";

// T-105 (ADR-0013 section 4): the seller's own filters and the ONE eligibility function behind the buyer's method list and the check at order
// submit (`shippingOptions` → `sellerShippingOptions` → `sellerMethods`, then `chosenShippingFee` in `placeOrder`). Every row of the section 4
// table that belongs to shipping is enforced here:
//   courier enabled (a courier WITHOUT a rule row is closed) · courier COD enabled · provider: unsupported route, COD unsupported on the route ·
//   cargo services dropped · missing or zero price dropped · COD-blocked provinces, and an unresolved province refuses COD · store COD switch ·
//   the provider's COD refusal for the seller (the worker switches that courier's COD off, `fulfillment.ts`) · T-162: a weight or goods value the
//   courier does not carry drops the service, and a COD amount outside its limits refuses COD (`courier-rules.ts`; the estimate checks few of them).
// C-P2: the platform per-service policy (`courier_service_policy`) is a ceiling the Owner console lowers (a row that is disabled or refuses COD);
// it never widens the seller's choice, and the free-return condition of the platform-managed model is dropped (decision 32).
// Prices (decisions 15 to 17): the buyer pays the provider's public rate (`price`), no margin, and the quote never asks for the provider's COD fee.

/** Loaded on use: `payments/provider-accounts.ts` pulls in checkout and the payment jobs; a static import would load them (and their schedules) with every shipping module. */
const providerAccounts = () => import("../payments/provider-accounts.ts");

/** Services a seller can switch on: every named estimate key except the cargo services (dropped by the platform, decision table row 5). */
export const isCargoService = (key: string) => /cargo/i.test(key) || CREATE_ORDER_COURIER[key]?.cargo === true;
export const SELLER_COURIERS = Object.keys(COURIER_LABELS).filter((k) => !isCargoService(k));

export type CourierRule = { courierCode: string; enabled: boolean; codEnabled: boolean; codRefusedAt: Date | null };
export type ShippingSettings = { codEnabled: boolean; codFeeBearer: "buyer" | "seller"; codBlockedProvinces: ProvinceCode[]; revision: number };
/** Before the seller saves anything: COD on (once shipping is ready), buyer bears the COD fee, no province blocked (OPEN-P4). */
export const SHIPPING_SETTINGS_DEFAULTS: ShippingSettings = { codEnabled: true, codFeeBearer: "buyer", codBlockedProvinces: [], revision: 0 };

export type DropReason = "no_rule" | "courier_off" | "unsupported" | "cargo" | "no_price" | "weight" | "goods_value";
export type CodRefusal = "store_cod_off" | "courier_cod_off" | "route_no_cod" | "platform_ceiling" | "province_unresolved" | "province_blocked" | "cod_limit";
export type SellerMethod = { courier: string; label: string; etd: string | undefined; fee: number; cod: boolean; codRefusal: CodRefusal | null };
export type MethodContext = {
  rules: ReadonlyMap<string, { enabled: boolean; codEnabled: boolean }>;
  settings: { codEnabled: boolean; codBlockedProvinces: readonly string[] };
  /** C-P2 ceiling: false when the platform lowered COD for this service. */
  codCeiling: (courier: string) => boolean;
  /** The destination's province code, or null when it could not be resolved. */
  province: ProvinceCode | null;
  /** The parcel being quoted; `codDue`: what the courier would collect with this shipping fee (goods, shipping and the COD fee the buyer bears). */
  parcel: { weightKg: number; goodsValue: number; codDue: (fee: number) => number };
};

/** The public tariff of an estimate entry: `price`, else the undiscounted estimate without any COD fee. Null when missing. */
export function publicRate(rate: CourierRate): number | null {
  const v = rate.price ?? (rate.estimatedPrice !== undefined ? rate.estimatedPrice - (rate.codFee ?? 0) : undefined);
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;
}

/**
 * THE eligibility function (pure). Every estimate entry is either offered (with its COD verdict) or dropped with its reason; nothing is offered
 * by default. Cheapest first.
 */
export function sellerMethods(rates: Readonly<Record<string, CourierRate>>, ctx: MethodContext): { methods: SellerMethod[]; dropped: { courier: string; reason: DropReason }[] } {
  const methods: SellerMethod[] = [];
  const dropped: { courier: string; reason: DropReason }[] = [];
  for (const [courier, rate] of Object.entries(rates)) {
    const rule = ctx.rules.get(courier);
    const fee = publicRate(rate);
    const reason: DropReason | null = isCargoService(courier) ? "cargo" : !rule ? "no_rule" : !rule.enabled ? "courier_off" : routeUnsupported(rate) ? "unsupported" : fee === null || fee <= 0 ? "no_price" : !weightFits(courier, ctx.parcel.weightKg) ? "weight" : !goodsValueFits(courier, ctx.parcel.goodsValue) ? "goods_value" : null;
    if (reason) {
      dropped.push({ courier, reason });
      continue;
    }
    const codRefusal: CodRefusal | null = !ctx.settings.codEnabled
      ? "store_cod_off"
      : !rule!.codEnabled
        ? "courier_cod_off"
        : rate.unsupported_cod === true
          ? "route_no_cod"
          : !ctx.codCeiling(courier)
            ? "platform_ceiling"
            : ctx.province === null
              ? "province_unresolved"
              : ctx.settings.codBlockedProvinces.includes(ctx.province)
                ? "province_blocked"
                : !codFits(courier, ctx.parcel.codDue(fee!))
                  ? "cod_limit"
                  : null;
    methods.push({ courier, label: courierLabel(courier), etd: deliveryTime(rate), fee: fee!, cod: codRefusal === null, codRefusal });
  }
  methods.sort((a, b) => a.fee - b.fee || a.courier.localeCompare(b.courier));
  return { methods, dropped };
}

/** C-P2: the platform ceiling. A service row wins over the courier row; a disabled row or one that refuses COD lowers it; no row does not. */
export async function codCeiling(exec: Executor): Promise<(courier: string) => boolean> {
  const rows = await exec.select({ courier: courierServicePolicy.courierCode, service: courierServicePolicy.serviceCode, status: courierServicePolicy.status, cod: courierServicePolicy.codAllowed }).from(courierServicePolicy);
  const services = new Map<string, boolean>();
  const couriers = new Map<string, boolean>();
  for (const r of rows) {
    const allowed = r.status === "active" && r.cod;
    if (r.service) services.set(r.service.toLowerCase(), (services.get(r.service.toLowerCase()) ?? true) && allowed);
    else couriers.set(r.courier.toLowerCase(), allowed);
  }
  return (key) => services.get(key.toLowerCase()) ?? couriers.get(key.toLowerCase()) ?? true;
}

// ── Reads ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const RULE_COLUMNS = { courierCode: storeCourierRule.courierCode, enabled: storeCourierRule.enabled, codEnabled: storeCourierRule.codEnabled, codRefusedAt: storeCourierRule.codRefusedAt };
async function readRules(exec: Executor, storeId: number): Promise<CourierRule[]> {
  return exec.select(RULE_COLUMNS).from(storeCourierRule).where(eq(storeCourierRule.storeId, storeId));
}
async function readSettings(exec: Executor, storeId: number): Promise<ShippingSettings> {
  const [row] = await exec
    .select({ codEnabled: storeShippingSetting.codEnabled, codFeeBearer: storeShippingSetting.codFeeBearer, codBlockedProvinces: storeShippingSetting.codBlockedProvinces, revision: storeShippingSetting.revision })
    .from(storeShippingSetting)
    .where(eq(storeShippingSetting.storeId, storeId));
  return row ? { ...row, codBlockedProvinces: row.codBlockedProvinces as ProvinceCode[] } : SHIPPING_SETTINGS_DEFAULTS;
}

/** The store's own Mengantar account row (non-secret columns), or null when the store never connected one (it then runs on the T-48 accounts). */
export async function sellerAccount(exec: Executor, storeId: number) {
  const [a] = await exec
    .select({ id: storeShippingAccount.id, status: storeShippingAccount.status, environment: storeShippingAccount.environment, pickupAddressId: storeShippingAccount.pickupAddressId, pickupRegisteredAt: storeShippingAccount.pickupRegisteredAt, lastResult: storeShippingAccount.lastResult, revision: storeShippingAccount.revision })
    .from(storeShippingAccount)
    .where(and(eq(storeShippingAccount.storeId, storeId), eq(storeShippingAccount.kind, "seller_owned")));
  return a ? { ...a, environment: a.environment as ProviderEnvironment } : null;
}

/** What each store's switches let a buyer choose: no courier, couriers without COD, or COD too (the setup checklist of the seller and of the Owner console). */
export async function courierSwitches(exec: Executor, storeIds: number[]): Promise<Map<number, "off" | "on" | "cod">> {
  const [rules, settings] = await Promise.all([
    exec.select({ storeId: storeCourierRule.storeId, cod: storeCourierRule.codEnabled }).from(storeCourierRule).where(and(inArray(storeCourierRule.storeId, storeIds), eq(storeCourierRule.enabled, true), inArray(storeCourierRule.courierCode, SELLER_COURIERS))),
    exec.select({ storeId: storeShippingSetting.storeId, cod: storeShippingSetting.codEnabled }).from(storeShippingSetting).where(inArray(storeShippingSetting.storeId, storeIds)),
  ]);
  return new Map(storeIds.map((id) => {
    const on = rules.filter((r) => r.storeId === id);
    const cod = settings.find((r) => r.storeId === id)?.cod ?? SHIPPING_SETTINGS_DEFAULTS.codEnabled;
    return [id, on.length === 0 ? "off" : cod && on.some((r) => r.cod) ? "cod" : "on"];
  }));
}

/** The seller's shipping-rules screen (owner and staff read; the owner changes). */
export async function sellerShippingRules(scope: SellerScope) {
  requireCap(scope, "shipping.read");
  return inStore(scope, async ({ exec }) => {
    const [rules, settings, account] = await Promise.all([readRules(exec, scope.storeId), readSettings(exec, scope.storeId), sellerAccount(exec, scope.storeId)]);
    const byCode = new Map(rules.map((r) => [r.courierCode, r]));
    return {
      ownAccount: account !== null,
      couriers: SELLER_COURIERS.map((code) => ({ courierCode: code, label: courierLabel(code), enabled: byCode.get(code)?.enabled ?? false, codEnabled: byCode.get(code)?.codEnabled ?? false, codRefusedAt: byCode.get(code)?.codRefusedAt ?? null })),
      settings,
    };
  });
}

/** What the courier would collect for these goods, by shipping fee: the COD fee is in it only where the buyer bears it. */
const codDueFor = (settings: Pick<ShippingSettings, "codFeeBearer">, fees: FeeSchedule, goods: number) => {
  const buyerPaysCodFee = settings.codFeeBearer === "buyer" && isPricedChannel(fees, COD_FEE_CODE);
  return (fee: number) => goods + fee + (buyerPaysCodFee ? paymentFee(fees, COD_FEE_CODE, goods, goods + fee) : 0);
};

// lazy: a guessed shipping fee per started kg, on the high side; it only decides how far below a courier's COD limit the product page goes silent.
const COD_SHIPPING_ALLOWANCE_PER_KG = 50_000;
/**
 * May a product page say "Bisa COD"? Every condition of `sellerMethods` that is known before the buyer names an address: shipping ready and open on this
 * server, the store's COD switch, a courier switched on with COD that the platform allows and that takes a parcel of this price and weight (with
 * room under its COD limit for shipping and the COD fee), and a province left to send to. The route itself is decided at checkout.
 */
export async function storeTakesCod(scope: StorefrontScope, p: { kind: "physical" | "digital"; price: number; weightGrams: number | null }): Promise<boolean> {
  if (p.kind === "digital" || !p.weightGrams) return false; // an order with a digital product is never COD (ADR-0016)
  const { shippingReadiness } = await providerAccounts();
  if (!(await shippingReadiness(scope)).ready) return false;
  const { currentFeeSchedule } = await import("../payments/seller.ts"); // loaded on use, as above
  const [account, rules, settings, ceiling, fees] = await inStore(scope, ({ exec }) =>
    Promise.all([sellerAccount(exec, scope.storeId), readRules(exec, scope.storeId), readSettings(exec, scope.storeId), codCeiling(exec), currentFeeSchedule(exec)]),
  );
  if (!account || !settings.codEnabled || settings.codBlockedProvinces.length >= PROVINCE_CODES.length) return false;
  const kg = Math.ceil(p.weightGrams / 1000);
  const due = codDueFor(settings, fees, p.price)(kg * COD_SHIPPING_ALLOWANCE_PER_KG);
  const takes = ({ courierCode: c, ...r }: CourierRule) =>
    r.enabled && r.codEnabled && !isCargoService(c) && ceiling(c) && weightFits(c, kg) && goodsValueFits(c, p.price) && codFits(c, p.price) && codFits(c, due);
  if (!rules.some(takes)) return false;
  // The same refusal the quote would meet: no provider on this server, or production calls not opened yet.
  return sellerTransport(scope.exec, account.environment).then(
    () => true,
    (err: unknown) => {
      if (err instanceof DomainError) return false;
      throw err;
    },
  );
}

// ── Seller changes (capability `shipping.manage`, C-P6) ──────────────────────────────────────────────────────────────────────

const courierCode = z.string().refine((c) => SELLER_COURIERS.includes(c), "Kurir tidak dikenal.");
const rulesInput = z.strictObject({
  couriers: z.array(z.strictObject({ courierCode, enabled: z.boolean(), codEnabled: z.boolean(), refusalSeen: z.boolean().default(false) })).max(SELLER_COURIERS.length),
});
/**
 * Saves the courier switches. A courier left out of the form keeps its row. A provider COD refusal is lifted only by a form that SHOWED it
 * (`refusalSeen`, review minor 4): a stale form never switches a refused courier's COD back on.
 */
export async function saveCourierRules(scope: SellerScope, raw: unknown): Promise<void> {
  requireCap(scope, "shipping.manage");
  const { couriers } = rulesInput.parse(raw);
  if (new Set(couriers.map((c) => c.courierCode)).size !== couriers.length) throw new DomainError("invalid", "Setiap kurir hanya boleh muncul sekali.");
  const off = couriers.find((c) => c.codEnabled && !c.enabled);
  if (off) throw new DomainError("cod_courier_off", `COD ${courierLabel(off.courierCode)} butuh kurirnya aktif. Aktifkan kurirnya atau matikan COD-nya.`);
  await inStore(scope, async ({ exec }) => {
    const current = new Map((await exec.select(RULE_COLUMNS).from(storeCourierRule).where(eq(storeCourierRule.storeId, scope.storeId)).for("update")).map((r) => [r.courierCode, r]));
    for (const c of couriers) {
      const refusedAt = current.get(c.courierCode)?.codRefusedAt ?? null;
      const keepRefusal = refusedAt !== null && !c.refusalSeen;
      const codEnabled = keepRefusal ? false : c.codEnabled;
      const values = { enabled: c.enabled, codEnabled, codRefusedAt: keepRefusal || !codEnabled ? refusedAt : null, updatedBy: scope.userId, updatedAt: new Date() };
      await exec.insert(storeCourierRule).values({ storeId: scope.storeId, courierCode: c.courierCode, ...values }).onConflictDoUpdate({ target: [storeCourierRule.storeId, storeCourierRule.courierCode], set: values });
    }
    const summary = couriers.filter((c) => c.enabled).map((c) => `${c.courierCode}${c.codEnabled ? "+cod" : ""}`).join(",") || "none";
    await exec.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "shipping.manage", action: "shipping.courier_rules.update", subjectKind: "store", subjectId: String(scope.storeId), accessLevel: "write", outcome: "allowed", reason: `enabled=${summary}`.slice(0, 500) });
  });
}

const settingsInput = z.strictObject({
  codEnabled: z.boolean(),
  codFeeBearer: z.enum(["buyer", "seller"], { error: "Pilih siapa yang menanggung biaya COD." }),
  codBlockedProvinces: z.array(z.enum(PROVINCE_CODES as [ProvinceCode, ...ProvinceCode[]], { error: "Provinsi tidak dikenal." })).max(PROVINCE_CODES.length),
  revision: z.coerce.number().int().nonnegative(),
});
/** COD on/off, the COD fee bearer and the COD-blocked provinces of the store; the revision read with the form must still be current. */
export async function saveShippingSettings(scope: SellerScope, raw: unknown): Promise<ShippingSettings> {
  requireCap(scope, "shipping.manage");
  const input = settingsInput.parse(raw);
  const provinces = [...new Set(input.codBlockedProvinces)].sort();
  return inStore(scope, async ({ exec }) => {
    const values = { codEnabled: input.codEnabled, codFeeBearer: input.codFeeBearer, codBlockedProvinces: provinces, updatedBy: scope.userId, updatedAt: new Date() };
    const saved = input.revision === 0
      ? await exec.insert(storeShippingSetting).values({ storeId: scope.storeId, ...values, revision: 1 }).onConflictDoNothing().returning({ revision: storeShippingSetting.revision })
      : await exec.update(storeShippingSetting).set({ ...values, revision: input.revision + 1 }).where(and(eq(storeShippingSetting.storeId, scope.storeId), eq(storeShippingSetting.revision, input.revision))).returning({ revision: storeShippingSetting.revision });
    if (saved.length === 0) throw new DomainError("conflict", "Pengaturan baru saja diubah di sesi lain. Muat ulang halaman lalu simpan lagi.");
    await exec.insert(auditLog).values({ storeId: scope.storeId, actorUserId: scope.userId, actorCapability: "shipping.manage", action: "shipping.settings.update", subjectKind: "store", subjectId: String(scope.storeId), accessLevel: "write", outcome: "allowed", reason: `cod=${input.codEnabled}; bearer=${input.codFeeBearer}; blocked=${provinces.join(",") || "none"}`.slice(0, 500) });
    return { codEnabled: input.codEnabled, codFeeBearer: input.codFeeBearer, codBlockedProvinces: provinces, revision: saved[0]!.revision };
  });
}

/** The whole form of the shipping page: the couriers and the COD settings are saved together or not at all. */
export const saveShippingRules = (scope: SellerScope, raw: { couriers: unknown; settings: unknown }): Promise<ShippingSettings> =>
  inStore(scope, async (scoped) => {
    await saveCourierRules(scoped, { couriers: raw.couriers });
    return saveShippingSettings(scoped, raw.settings);
  });

// ── Provider areas and their province ─────────────────────────────────────────────────────────────────────────────────────

/** Records the province name each searched area carries (provider answers only), per environment: sandbox never overwrites production (review minor 5). */
export async function rememberAreas(exec: Executor, areas: readonly SellerArea[], environment: ProviderEnvironment): Promise<void> {
  // One row per id (one statement cannot change a row twice), in the order of the ids: two searches at the same time then never wait for each other in a circle.
  const names = new Map(areas.filter((a) => /^[a-f0-9]{24}$/.test(a.id)).map((a) => [a.id, a.province?.slice(0, 80) ?? null]));
  if (names.size === 0) return;
  await exec
    .insert(shippingArea)
    .values([...names].sort(([a], [b]) => (a < b ? -1 : 1)).map(([areaId, provinceName]) => ({ areaId, environment, provinceName })))
    .onConflictDoUpdate({
      target: [shippingArea.areaId, shippingArea.environment],
      set: { provinceName: sql`excluded.province_name`, updatedAt: new Date() },
      setWhere: sql`${shippingArea.provinceName} is distinct from excluded.province_name`,
    });
}
/** The destination's province code in this environment; null when the area was never seen in a provider answer there or its province name is unknown. */
export async function areaProvince(exec: Executor, areaId: string, environment: ProviderEnvironment): Promise<ProvinceCode | null> {
  const [row] = await exec.select({ name: shippingArea.provinceName }).from(shippingArea).where(and(eq(shippingArea.areaId, areaId), eq(shippingArea.environment, environment)));
  return provinceCode(row?.name);
}

/**
 * Provider calls on a seller's own key, counted before the call (a refusal makes no provider call). Buyer-driven calls (review minor 6): the
 * per-client-IP limit is the primary limit; the per-store bucket is only a cost ceiling, sized well above normal traffic, because a few IPs
 * filling it block every buyer of that store (the lockout trade-off recorded in doc 16, RL-SELLER-AREA / RL-SELLER-QUOTE). The seller's own
 * pickup-area search (an authenticated owner action) has its own bucket and never shares the buyer one (confirmation review 2).
 */
export const SELLER_PROVIDER_LIMITS = {
  area: { store: { limit: 3000, windowSec: 600 }, ip: { limit: 120, windowSec: 600 } }, // the checkout searches while the buyer types (D-89): a few searches per buyer
  quote: { store: { limit: 6000, windowSec: 600 }, ip: { limit: 120, windowSec: 600 } },
  pickup: { store: { limit: 120, windowSec: 600 }, ip: { limit: 120, windowSec: 600 } },
} as const;
export async function limitSellerProviderUse(exec: Executor, kind: keyof typeof SELLER_PROVIDER_LIMITS, storeId: number, clientIp?: string): Promise<void> {
  const rules = SELLER_PROVIDER_LIMITS[kind];
  const hits = [{ key: `seller-${kind}:store:${storeId}`, rule: rules.store }, ...(clientIp && kind !== "pickup" ? [{ key: `seller-${kind}:ip:${clientIp}`, rule: rules.ip }] : [])];
  const results = await Promise.all(hits.map((h) => hit(exec, h.key, h.rule)));
  const over = results.filter((r, i) => r.count > hits[i]!.rule.limit);
  if (over.length) throw new DomainError("rate_limited", `Terlalu banyak percobaan. Coba lagi dalam ${Math.max(...over.map((r) => r.retryAfterSec))} detik.`);
}

/** Area search on the store's own key (destination at checkout, pickup area in Seller Admin); the provinces are remembered for the COD filter. */
export async function searchSellerAreas(scope: Pick<SellerScope | StorefrontScope, "exec" | "storeId">, keyword: string, environment: ProviderEnvironment, clientIp?: string, bucket: "area" | "pickup" = "area"): Promise<SellerArea[]> {
  await limitSellerProviderUse(scope.exec, bucket, scope.storeId, clientIp);
  const client = await sellerMengantar(scope.exec, await (await providerAccounts()).openProviderKey(scope, "mengantar"), environment);
  const areas = await client.searchArea(keyword);
  await rememberAreas(scope.exec, areas, environment);
  return areas;
}

// ── The buyer's method list (and the same at submit) ──────────────────────────────────────────────────────────────────────

export type SellerOption = { courier: string; label: string; etd?: string | undefined; fee: number; cod: boolean };
/**
 * The method list of a `seller_owned` store. A store whose shipping is not ready shows no method (decision 13: never shown and then failed).
 * The provider call runs outside any transaction; the store's filters are read in its store context.
 */
export async function sellerShippingOptions(scope: StorefrontScope, account: { environment: ProviderEnvironment }, route: { originAreaId: string; destinationAreaId: string; weightKg: number }, subtotal: number, clientIp?: string): Promise<SellerOption[]> {
  const { openProviderKey, shippingReadiness } = await providerAccounts();
  const readiness = await shippingReadiness(scope);
  if (!readiness.ready) throw new DomainError("shipping_not_ready", "Toko ini belum siap mengirim pesanan. Hubungi penjual.");
  await limitSellerProviderUse(scope.exec, "quote", scope.storeId, clientIp);
  const client = await sellerMengantar(scope.exec, await openProviderKey(scope, "mengantar"), account.environment);
  const rates = await client.estimate(route);
  const { currentFeeSchedule } = await import("../payments/seller.ts"); // loaded on use, as above
  const ctx = await inStore(scope, async ({ exec }) => {
    const [rules, settings, ceiling, province, fees] = await Promise.all([readRules(exec, scope.storeId), readSettings(exec, scope.storeId), codCeiling(exec), areaProvince(exec, route.destinationAreaId, account.environment), currentFeeSchedule(exec)]);
    // lazy: the goods before any voucher, which is typed after this list; `placeOrder` checks the exact amount.
    const codDue = codDueFor(settings, fees, subtotal);
    return { rules: new Map(rules.map((r) => [r.courierCode, r])), settings, codCeiling: ceiling, province, parcel: { weightKg: route.weightKg, goodsValue: subtotal, codDue } } satisfies MethodContext;
  });
  return sellerMethods(rates, ctx).methods.map((m) => ({ courier: m.courier, label: m.label, etd: m.etd, fee: m.fee, cod: m.cod }));
}

// ── The check at submit ──────────────────────────────────────────────────────────────────────────────────────────────────

type Fee = { buyerFee: number };
type QuotedOption<F extends Fee> = { courier: string; label: string; prepaid: F; cod: F | null };
/** What the buyer saw, sent back with the order form: `courier:prepaid:cod` per option (`-` when COD was not offered). */
export const formatShippingQuote = (options: readonly QuotedOption<Fee>[]) => options.map((o) => `${o.courier}:${o.prepaid.buyerFee}:${o.cod ? o.cod.buyerFee : "-"}`).join(",");
export const SHIPPING_QUOTE_RE = /^[A-Za-z0-9_-]{1,40}:\d{1,9}:(?:\d{1,9}|-)(?:,[A-Za-z0-9_-]{1,40}:\d{1,9}:(?:\d{1,9}|-)){0,39}$/;
function parseShippingQuote(s: string): Map<string, { prepaid: number; cod: number | null }> {
  return new Map(s.split(",").map((part) => {
    const [courier, prepaid, cod] = part.split(":");
    return [courier!, { prepaid: Number(prepaid), cod: cod === "-" ? null : Number(cod) }];
  }));
}

/**
 * The submit-time check (decisions 16 and section 4): the courier must be in the re-quoted method list, COD must be allowed for it on this
 * route, and — when the form carried the quote the buyer saw — the fee must not have changed. Never priced from the request.
 */
export function chosenShippingFee<F extends Fee>(options: readonly QuotedOption<F>[], courier: string, paymentMethod: "cod" | "manual_transfer" | "bank_transfer", seenQuote?: string, requireSeen = false): F {
  const option = options.find((o) => o.courier === courier);
  if (!option) throw new DomainError("courier", "Pilihan kurir tidak tersedia untuk area tujuan ini. Pilih kurir lain dari daftar terbaru.");
  const fee = paymentMethod === "cod" ? option.cod : option.prepaid;
  if (!fee) throw new DomainError("courier_cod", `${option.label} tidak melayani COD untuk pesanan ini. Pilih kurir lain atau bayar transfer.`);
  // Review minor 2: a store on its own account always compares (the buyer's public rate can change at the provider at any time).
  if (requireSeen && !seenQuote) throw new DomainError("quote_changed", "Muat ulang halaman checkout: daftar kurir yang kamu lihat tidak ikut terkirim.");
  if (seenQuote) {
    const seen = parseShippingQuote(seenQuote).get(courier);
    const seenFee = seen ? (paymentMethod === "cod" ? seen.cod : seen.prepaid) : undefined;
    if (seenFee !== fee.buyerFee) throw new DomainError("quote_changed", `Ongkir ${option.label} berubah menjadi Rp ${fee.buyerFee.toLocaleString("id-ID")}. Periksa daftar kurir terbaru lalu buat pesanan lagi.`);
  }
  return fee;
}
