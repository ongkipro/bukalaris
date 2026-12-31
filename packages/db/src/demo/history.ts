// The months behind a demo store (T-180): which orders it had and how many visits led to them. Pure planning from a seeded random source, no database;
// `seed-demo.ts` places the orders through the real services and stores the visit totals. Fictional like the rest of the demo: names are common Indonesian
// given and family names, phones sit in the 0812-0000-xxxx test range.
import { jakartaDate } from "../billing/period.ts";
import type { TrafficDevice, TrafficSource } from "../schema.ts";
import { FAKE_AREAS } from "../payments/providers.ts";
import { DEMO_BUYERS, NO_COD_AREA_INDEX, type DemoBuyer, type DemoStore } from "./data.ts";

const DAY_MS = 86_400_000;
/** Days with visits at most, today included; the oldest order is younger, so a store has visits before its first sale. */
export const TRAFFIC_DAYS = 120;
const ORDER_DAYS = 112;

type Rng = () => number;
const between = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
function weighted<T>(rng: Rng, options: readonly (readonly [T, number])[]): T {
  let r = rng() * options.reduce((n, [, w]) => n + w, 0);
  for (const [value, w] of options) if ((r -= w) < 0) return value;
  return options.at(-1)![0];
}

/** Share of visits per source, and how readily such a visit buys. Ad sources only where the store has that ad destination; the affiliate of the demo earns through its typed code, which is no visit source. */
function sources(s: DemoStore): { source: TrafficSource; share: number; buys: number }[] {
  return [
    { source: "direct", share: 18, buys: 1.2 },
    { source: "search", share: 14, buys: 1 },
    { source: "social", share: 24, buys: 0.6 },
    { source: "whatsapp", share: 16, buys: 1.9 },
    { source: "other", share: 4, buys: 0.5 },
    ...(s.signals?.meta ? [{ source: "meta_ads" as const, share: 17, buys: 0.9 }] : []),
    ...(s.signals?.tiktok ? [{ source: "tiktok_ads" as const, share: 9, buys: 0.6 }] : []),
    ...(s.signals?.google ? [{ source: "google_ads" as const, share: 6, buys: 1.1 }] : []),
  ];
}
const DEVICES: readonly (readonly [TrafficDevice, number])[] = [["phone", 0.82], ["desktop", 0.14], ["tablet", 0.04]];
/** Lunch and above all the evening. */
const HOURS: readonly (readonly [number, number])[] = [1, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 9, 7, 5, 5, 6, 8, 11, 15, 16, 13, 8, 4].map((w, h) => [h, w] as const);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** Fri to Sun busier, and a store that slowly grows. */
const dayWeight = (day: string, daysAgo: number) => [1.35, 0.85, 0.85, 0.9, 1, 1.2, 1.4][weekday(day)]! * (1.15 - (0.6 * daysAgo) / TRAFFIC_DAYS);

export const pickOrigin = (rng: Rng, s: DemoStore) => ({ source: weighted(rng, sources(s).map((x) => [x.source, x.share * x.buys] as const)), device: weighted(rng, DEVICES) });
export type Origin = ReturnType<typeof pickOrigin>;

const GIVEN = ["Adi", "Ayu", "Bagus", "Citra", "Dian", "Fajar", "Galih", "Hana", "Intan", "Joko", "Kartika", "Lukman", "Maya", "Nanda", "Oki", "Ratna", "Slamet", "Tari", "Umar", "Vina", "Yani", "Zaki"];
const FAMILY = ["Nugroho", "Lestari", "Wijaya", "Puspita", "Saputra", "Rahmawati", "Hakim", "Kusuma"];
const STREETS = ["Melati", "Dahlia", "Teratai", "Kamboja", "Seroja", "Cempaka", "Flamboyan", "Kenanga"];

export type HistoryProduct = { prices: number[] };
export type HistoryOrder = {
  createdAt: Date;
  target: "completed" | "returned" | "cancelled" | "rejected" | "shipped";
  buyer: DemoBuyer;
  cod: boolean;
  lines: { product: number; variant: number; quantity: number }[];
  origin: Origin;
};

/** Oldest first, none before the store was `ageDays` old. `products` are the products that sell, best seller first. */
export function planHistory(rng: Rng, s: DemoStore, storeIndex: number, products: HistoryProduct[], count: number, ageDays: number, now = Date.now()): HistoryOrder[] {
  const times: Date[] = [];
  while (times.length < count) {
    const daysAgo = between(rng, 3, Math.min(ORDER_DAYS, ageDays - 1));
    const day = jakartaDate(new Date(now - daysAgo * DAY_MS));
    if (rng() * 1.65 < dayWeight(day, daysAgo)) times.push(new Date(Date.parse(`${day}T00:00:00+07:00`) + weighted(rng, HOURS) * 3_600_000 + between(rng, 0, 59) * 60_000));
  }
  times.sort((a, b) => a.getTime() - b.getTime());
  const known: DemoBuyer[] = DEMO_BUYERS.slice(1, 6);
  let made = 0;
  return times.map((createdAt, i) => {
    const old = now - createdAt.getTime() > 7 * DAY_MS;
    const target = !old ? "shipped" : i % 16 === 3 ? "returned" : i % 16 === 7 ? "cancelled" : i % 16 === 11 ? "rejected" : "completed";
    let buyer: DemoBuyer;
    // About a third of the orders come from someone who bought before.
    if (rng() < 0.35) buyer = known[Math.floor(rng() * known.length)]!;
    else {
      const n = made++;
      const areaIndex = weighted(rng, [[0, 4], [1, 2], [2, 4], [3, 3], [NO_COD_AREA_INDEX, 0.4]] as const);
      buyer = {
        name: `${GIVEN[(n * 5 + storeIndex) % GIVEN.length]!} ${FAMILY[(n * 3 + storeIndex + Math.floor(n / GIVEN.length)) % FAMILY.length]!}`,
        phone: `08120000${2 + storeIndex}${String(n).padStart(3, "0")}`,
        address: `Jl. Contoh ${STREETS[n % STREETS.length]!} No. ${between(rng, 1, 180)}, RT 0${between(rng, 1, 9)}, ${FAKE_AREAS[areaIndex]!.label.split(",")[1]!.trim()}`,
        areaIndex,
      };
      known.push(buyer);
    }
    // A refused COD order needs an area with COD.
    if (target === "rejected" && buyer.areaIndex === NO_COD_AREA_INDEX) buyer = DEMO_BUYERS[1]!;
    const cod = target === "rejected" || (buyer.areaIndex !== NO_COD_AREA_INDEX && target !== "cancelled" && rng() < 0.58);
    const chosen = new Set<number>();
    const size = weighted(rng, [[1, 6], [2, 3], [3, 1]] as const);
    while (chosen.size < Math.min(size, products.length)) chosen.add(weighted(rng, products.map((_, p) => [p, 1 / (p + 1.5)] as const)));
    const lines = [...chosen].map((product) => {
      const variant = between(rng, 0, products[product]!.prices.length - 1);
      return { product, variant, quantity: products[product]!.prices[variant]! < 60_000 ? between(rng, 1, 3) : rng() < 0.15 ? 2 : 1 };
    });
    return { createdAt, target, buyer, cod, lines, origin: pickOrigin(rng, s) };
  });
}

export type StoreDay = { day: string; source: TrafficSource; device: TrafficDevice; visits: number; productVisits: number; cartVisits: number; checkoutVisits: number };
export type ProductDay = { day: string; productId: number; views: number; cartAdds: number };

/**
 * Visit totals that contain the given orders: per day, source and device visits >= product >= cart >= checkout >= orders, and per product and day
 * views >= additions >= orders with that product. `products` with the interest each draws; one that never sells may still draw views.
 */
export function planTraffic(
  rng: Rng,
  s: DemoStore,
  orders: { createdAt: Date; origin: Origin; productIds: number[] }[],
  products: { id: number; interest: number; sells: boolean }[],
  ageDays: number,
  now = Date.now(),
): { days: StoreDay[]; products: ProductDay[] } {
  const share = sources(s);
  const all = share.reduce((n, x) => n + x.share, 0);
  const days: StoreDay[] = [];
  const perProduct: ProductDay[] = [];
  const round = (x: number) => Math.floor(x + rng()); // keeps the average of small numbers
  const passed = (now - Date.parse(`${jakartaDate(new Date(now))}T00:00:00+07:00`)) / DAY_MS;
  for (let ago = Math.min(TRAFFIC_DAYS - 1, ageDays); ago >= 0; ago--) {
    const day = jakartaDate(new Date(now - ago * DAY_MS));
    const sold = orders.filter((o) => jakartaDate(o.createdAt) === day);
    const size = 85 * (0.5 + s.history / 280) * dayWeight(day, ago) * (0.85 + rng() * 0.3) * (ago === 0 ? passed : 1);
    let productVisits = 0;
    let cartVisits = 0;
    for (const { source, share: part, buys } of share)
      for (const [device, deviceShare] of DEVICES) {
        const bought = sold.filter((o) => o.origin.source === source && o.origin.device === device).length;
        const visits = round((size * part * deviceShare) / all);
        const product = round(visits * 0.6);
        const cart = round(product * 0.14 * buys);
        const checkoutVisits = bought + round(cart * 0.3);
        const row = { day, source, device, visits: 0, productVisits: 0, cartVisits: Math.max(cart, checkoutVisits), checkoutVisits };
        row.productVisits = Math.max(product, row.cartVisits);
        row.visits = Math.max(visits, row.productVisits);
        if (row.visits === 0) continue;
        days.push(row);
        productVisits += row.productVisits;
        cartVisits += row.cartVisits;
      }
    if (productVisits === 0) continue;
    const interest = products.reduce((n, p) => n + p.interest, 0);
    const selling = products.filter((p) => p.sells).reduce((n, p) => n + p.interest, 0);
    const rows = products.map((p) => {
      const cartAdds = sold.filter((o) => o.productIds.includes(p.id)).length + (p.sells ? round((cartVisits * 0.6 * p.interest) / selling) : 0);
      return { day, productId: p.id, cartAdds, views: Math.max(cartAdds, round((productVisits * 1.4 * p.interest) / interest)) };
    });
    // Every visit that opened a product or filled a cart did so with at least one.
    rows[0]!.cartAdds += Math.max(0, cartVisits - rows.reduce((n, r) => n + r.cartAdds, 0));
    rows[0]!.views = Math.max(rows[0]!.views, rows[0]!.cartAdds);
    rows[0]!.views += Math.max(0, productVisits - rows.reduce((n, r) => n + r.views, 0));
    perProduct.push(...rows.filter((r) => r.views > 0));
  }
  return { days, products: perProduct };
}
