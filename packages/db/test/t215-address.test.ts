import { afterEach, describe, expect, test, vi } from "vitest";
import { type Area, fakeMengantar, type ShippingAdapter } from "../src/payments/providers.ts";
import { DomainError, type StorefrontScope } from "../src/platform/scoped.ts";
import { areaPlace, districtAreas } from "../src/seller/commerce/checkout.ts";

// T-215: kecamatan, then its kelurahan, then the postal code. The provider's search is cut off at 50 rows.
vi.mock("../src/platform/tenant.ts", async (load) => ({ ...(await load<object>()), withStore: async () => null }));
let store = 0;
const scope = () => ({ storeId: ++store }) as unknown as StorefrontScope;
const area = (id: number, label: string): Area => ({ id: id.toString(16).padStart(24, "0"), label });
const adapter = (searchArea: ShippingAdapter["searchArea"]) => ({ ...fakeMengantar, searchArea });
afterEach(() => vi.restoreAllMocks());

describe("address in three steps (T-215)", () => {
  test("a label is read in parts; one with a missing part stays whole", () => {
    expect(areaPlace("CITARUM, BANDUNG WETAN, BANDUNG, JAWA BARAT 40115")).toEqual({ kelurahan: "CITARUM", kecamatan: "BANDUNG WETAN", city: "BANDUNG", province: "JAWA BARAT", zip: "40115" });
    expect(areaPlace("Bandung Wetan, Bandung 40115")).toMatchObject({ kecamatan: "Bandung Wetan, Bandung 40115", zip: "" });
  });

  test("all kelurahan of the kecamatan, none of a namesake in another city", async () => {
    const mine = [area(1, "A, Sukajadi, Bandung, Jawa Barat 40161"), area(2, "B, Sukajadi, Bandung, Jawa Barat 40162")];
    const other = area(3, "C, Sukajadi, Pekanbaru, Riau 28121");
    const search = vi.fn(async () => [...mine, other]);
    const s = scope();
    expect(await districtAreas(mine[0]!, [mine[0]!, other], s, {}, adapter(search))).toEqual({ areas: mine, complete: true });
    await districtAreas(mine[1]!, [mine[1]!], s, {}, adapter(search));
    expect(search).toHaveBeenCalledTimes(1); // remembered for the next page load
  });

  test("a cut-off answer is completed by the postal prefix", async () => {
    const anchor = area(1, "Sayang, Cianjur, Cianjur, Jawa Barat 43213");
    const late = area(99, "Pamoyanan, Cianjur, Cianjur, Jawa Barat 43211");
    const many = Array.from({ length: 50 }, (_, i) => area(200 + i, `D${i}, Cipanas, Cianjur, Jawa Barat 43253`));
    const search = vi.fn(async (k: string) => (k === "4321 Cianjur" ? [anchor, late] : many));
    expect(await districtAreas(anchor, [anchor], scope(), {}, adapter(search))).toEqual({ areas: [late, anchor], complete: true });
  });

  test("a refused search keeps what was found and does not call it the whole kecamatan", async () => {
    const anchor = area(1, "Citarum, Bandung Wetan, Bandung, Jawa Barat 40115");
    const refused = adapter(async () => { throw new DomainError("rate_limited", "Coba lagi."); });
    expect(await districtAreas(anchor, [anchor], scope(), {}, refused)).toEqual({ areas: [anchor], complete: false });
  });
});
