import { and, asc, eq, ilike, sql } from "drizzle-orm";
import { z } from "zod";
import { catalogAudit, product, PRODUCT_AGE_GROUPS, PRODUCT_GENDERS, productTaxonomy } from "../../schema.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { lockProduct } from "./catalog.ts";

// T-44 (PR-24, DATA-8, UX-10): the Google category of a product and its optional feed attributes. Three layers stay separate:
// store collections (storefront), the seller's free text, and the platform-wide `product_taxonomy` reference (feeds only).

// ── Deterministic Indonesian keyword suggester ──────────────────────────────
// Indonesian noun phrases put the head first ("mug kopi" is a mug, "kaos kaki" a sock), so the keyword that starts earliest in the
// title wins, and at the same position the longer phrase wins. A title with no keyword gets no suggestion: a guess would put a
// wrong category into an ad feed, so ambiguous words ("tas", "sabun", "masker", "hp", "lampu", "jam", "notebook", "toner") are left out.
// lazy: a hand-kept table (~150 keywords); upgrade path is a seller-confirmed mapping learned from accepted suggestions.
const RULES: ReadonlyArray<readonly [id: number, keywords: string]> = [
  [212, "kaos|kaus|t shirt|tshirt|kemeja|blus|blouse|atasan|tunik|polo shirt"], // Clothing > Shirts & Tops
  [209, "kaos kaki|kaus kaki"], // Underwear & Socks > Socks
  [204, "celana|celana panjang|jeans|jogger|chino"], // Clothing > Pants
  [207, "celana pendek"], // Clothing > Shorts
  [2271, "dress|gaun|gamis"], // Clothing > Dresses
  [1581, "rok"], // Clothing > Skirts
  [5598, "jaket|jacket|mantel"], // Outerwear > Coats & Jackets
  [208, "piyama|piyamas|baju tidur"], // Clothing > Sleepwear & Loungewear
  [5388, "kebaya"], // Clothing > Traditional & Ceremonial Clothing
  [214, "bra"], // Underwear & Socks > Bras
  [187, "sepatu|sneaker|sneakers|sandal|sendal|heels|loafer"], // Apparel & Accessories > Shoes
  [3032, "tas tangan|tas selempang|tas wanita|handbag"], // Handbags, Wallets & Cases > Handbags
  [100, "ransel|tas ransel|tas punggung|backpack"], // Luggage & Bags > Backpacks
  [2668, "dompet"], // Handbags, Wallets & Cases > Wallets & Money Clips
  [173, "topi"], // Clothing Accessories > Hats
  [177, "syal|scarf"], // Clothing Accessories > Scarves & Shawls
  [169, "ikat pinggang|sabuk"], // Clothing Accessories > Belts
  [178, "kacamata hitam|sunglasses"], // Clothing Accessories > Sunglasses
  [201, "jam tangan"], // Jewelry > Watches
  [200, "cincin"], // Jewelry > Rings
  [196, "kalung"], // Jewelry > Necklaces
  [194, "anting"], // Jewelry > Earrings
  [191, "gelang"], // Jewelry > Bracelets
  [267, "smartphone|handphone"], // Telephony > Mobile Phones
  [2353, "case hp|casing hp|case handphone|casing handphone|softcase"], // Mobile Phone Accessories > Mobile Phone Cases
  [505295, "charger|kepala charger"], // Power > Power Adapters & Chargers
  [505771, "headset|headphone|earphone|earbuds"], // Audio Components > Headphones & Headsets
  [249, "speaker|speaker bluetooth"], // Audio Components > Speakers
  [328, "laptop"], // Computers > Laptops
  [304, "mouse"], // Input Devices > Mice & Trackballs
  [303, "keyboard"], // Input Devices > Keyboards
  [259, "kabel"], // Electronics Accessories > Cables
  [2592, "lotion|losion|body lotion|pelembab|moisturizer"], // Skin Care > Lotion & Moisturizer
  [2526, "sabun muka|sabun wajah|facial wash|face wash|cleanser"], // Skin Care > Facial Cleansers
  [2844, "sunscreen|sunblock|tabir surya"], // Skin Care > Sunscreen
  [6262, "masker wajah|masker muka|sheet mask"], // Skin Care > Skin Care Masks & Peels
  [567, "serum|skincare"], // Cosmetics > Skin Care
  [2765, "foundation|concealer"], // Face Makeup > Foundations & Concealers
  [3021, "lipstik|lipstick"], // Lip Makeup > Lipstick
  [479, "parfum|perfume|minyak wangi|cologne"], // Cosmetics > Perfume & Cologne
  [2441, "sampo|shampoo|kondisioner|conditioner"], // Hair Care > Shampoo & Conditioner
  [2747, "sabun cair|sabun mandi cair|body wash"], // Bath & Body > Body Wash
  [2503, "sabun batang"], // Bath & Body > Bar Soap
  [525, "vitamin|suplemen|supplement"], // Fitness & Nutrition > Vitamins & Supplements
  [1868, "kopi|coffee"], // Beverages > Coffee
  [2073, "teh"], // Beverages > Tea & Infusions
  [2392, "keripik|kripik|chips"], // Snack Foods > Chips
  [4614, "sambal|saus pedas"], // Condiments & Sauces > Hot Sauce
  [4947, "madu"], // Condiments & Sauces > Honey
  [2229, "kue kering|cookies|nastar|kastengel"], // Bakery > Cookies
  [4682, "beras"], // Grains, Rice & Cereal > Rice
  [2169, "mug"], // Drinkware > Mugs
  [3809, "tumbler|botol minum"], // Food & Beverage Carriers > Water Bottles
  [662, "wajan|teflon|frying pan"], // Cookware > Skillets & Frying Pans
  [2700, "bantal"], // Bedding > Pillows
  [2927, "sarung bantal"], // Bedding > Pillowcases & Shams
  [2314, "sprei|seprai"], // Bedding > Bed Sheets
  [576, "handuk"], // Towels > Bath Towels & Washcloths
  [602, "vas|vas bunga"], // Decor > Vases
  [3890, "jam dinding|jam meja"], // Decor > Clocks
  [588, "lilin"], // Home Fragrances > Candles
  [4636, "lampu meja|lampu tidur"], // Lighting > Lamps
  [443, "kursi"], // Furniture > Chairs
  [6392, "meja"], // Furniture > Tables
  [551, "popok|diapers"], // Diapering > Diapers
  [1257, "boneka"], // Dolls, Playsets & Toy Figures > Dolls
  [3867, "puzzle"], // Toys & Games > Puzzles
  [784, "buku|novel"], // Media > Books
  [961, "buku tulis|buku catatan"], // Paper Products > Notebooks & Notepads
  [982, "pulpen|pena|bolpoin"], // Pens & Pencils > Pens
  [3367, "makanan kucing|cat food"], // Cat Supplies > Cat Food
  [3530, "makanan anjing|dog food"], // Dog Supplies > Dog Food
  [3640, "matras yoga|yoga mat"], // Yoga & Pilates > Yoga & Pilates Mats
  [80, "gitar|guitar"], // String Instruments > Guitars
];

const PHRASES: ReadonlyArray<{ words: string[]; id: number }> = RULES.flatMap(([id, keywords]) => keywords.split("|").map((k) => ({ words: k.split(" "), id })));
/** Every Google id the suggester can return (test/t44-taxonomy.test.ts checks each exists in the seeded taxonomy). */
export const SUGGESTER_CATEGORY_IDS: readonly number[] = [...new Set(RULES.map(([id]) => id))];

const tokens = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** The Google category id for an Indonesian product title, or null when no keyword matches. Pure and deterministic. */
export function suggestGoogleCategoryId(title: string): number | null {
  const t = tokens(title);
  for (let i = 0; i < t.length; i++) {
    let best: { len: number; id: number } | null = null;
    for (const p of PHRASES) {
      if (p.words.length > (best?.len ?? 0) && p.words.every((w, k) => t[i + k] === w)) best = { len: p.words.length, id: p.id };
    }
    if (best) return best.id;
  }
  return null;
}

// ── Reads ───────────────────────────────────────────────────────────────────

export type TaxonomyHit = { id: number; path: string; isLeaf: boolean };

/** Search the reference taxonomy by path words (every word must appear) or by numeric id; at most `limit` rows, shortest path first. */
export async function searchTaxonomy(scope: SellerScope, query: string, limit = 30): Promise<TaxonomyHit[]> {
  requireCap(scope, "catalog.read");
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const cols = { id: productTaxonomy.id, path: productTaxonomy.path, isLeaf: productTaxonomy.isLeaf };
  if (/^[0-9]{1,9}$/.test(q)) return scope.exec.select(cols).from(productTaxonomy).where(eq(productTaxonomy.id, Number(q)));
  const words = q.split(/\s+/).slice(0, 6).map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return scope.exec
    .select(cols)
    .from(productTaxonomy)
    .where(and(...words.map((w) => ilike(productTaxonomy.path, w))))
    .orderBy(asc(sql`char_length(${productTaxonomy.path})`), asc(productTaxonomy.id))
    .limit(Math.min(Math.max(limit, 1), 50));
}

export async function getTaxonomy(scope: SellerScope, id: number): Promise<TaxonomyHit | null> {
  requireCap(scope, "catalog.read");
  const [row] = await scope.exec
    .select({ id: productTaxonomy.id, path: productTaxonomy.path, isLeaf: productTaxonomy.isLeaf })
    .from(productTaxonomy)
    .where(eq(productTaxonomy.id, id));
  return row ?? null;
}

/** The suggestion for a title with its path, or null. */
export async function suggestGoogleCategory(scope: SellerScope, title: string): Promise<TaxonomyHit | null> {
  const id = suggestGoogleCategoryId(title);
  return id === null ? null : getTaxonomy(scope, id);
}

// ── Writes ──────────────────────────────────────────────────────────────────

/** GS1 check digit over GTIN-8/12/13/14 (rightmost digit; weights 3,1 from the right of the body). */
export function gtinValid(digits: string): boolean {
  if (!/^([0-9]{8}|[0-9]{12,14})$/.test(digits)) return false;
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

/**
 * Google Merchant Center does not accept GTINs in the restricted-circulation ranges (prefixes 02, 04, 2) or the coupon ranges
 * (05, 98, 99; help articles 6324461 and 160161, read 2026-12-15, which do not say per length). The prefix is read in GS1's
 * GTIN-13 form: a GTIN-12 (UPC) gains a leading 0, a GTIN-14 drops its packaging indicator, a GTIN-8 is read as it is (D-42 item 3).
 */
export function gtinRestricted(digits: string): boolean {
  const gs1 = digits.length === 12 ? `0${digits}` : digits.length === 14 ? digits.slice(1) : digits;
  return /^(?:0[245]|2|9[89])/.test(gs1);
}

/** Forms send every field: blank or missing means "none". */
const blankToNull = (v: unknown) => (v === undefined ? null : typeof v === "string" ? v.trim() || null : v);
const optionalText = (max: number, label: string) => z.preprocess(blankToNull, z.string().max(max, `${label} maksimal ${max} karakter.`).nullable());

export const feedAttributesInput = z.strictObject({
  googleCategoryId: z.preprocess(
    (v) => (typeof v === "number" ? String(v) : blankToNull(v)),
    z.string().regex(/^[1-9][0-9]{0,8}$/, "Kategori Google tidak valid. Pilih dari daftar.").transform(Number).nullable(),
  ),
  brand: optionalText(70, "Merek"),
  // Google ignores spaces and dashes; Meta wants digits only, so they are stripped before the check.
  gtin: z.preprocess(
    (v) => (v === undefined ? null : typeof v === "string" ? v.replace(/[\s-]/g, "") || null : v),
    z
      .string()
      .refine(gtinValid, "GTIN harus 8, 12, 13 atau 14 digit dengan digit pemeriksa yang benar.")
      .refine((d) => !gtinRestricted(d), "GTIN ini termasuk rentang pemakaian internal toko atau kupon (awalan GS1 02, 04, 2, 05, 98, 99) yang tidak diterima Google. Pakai GTIN resmi dari GS1, atau kosongkan dan isi MPN.")
      .nullable(),
  ),
  mpn: optionalText(70, "MPN"),
  gender: z.preprocess(blankToNull, z.enum(PRODUCT_GENDERS).nullable()),
  ageGroup: z.preprocess(blankToNull, z.enum(PRODUCT_AGE_GROUPS).nullable()),
});

/** Set the Google category and feed attributes of one product (owner or staff with catalog.write); the path is read from the taxonomy, never from the form. */
export async function updateProductFeedAttributes(scope: SellerScope, productId: number, raw: unknown): Promise<void> {
  requireCap(scope, "catalog.write");
  const input = feedAttributesInput.parse(raw);
  await inStore(scope, async ({ exec: tx }) => {
    const cols = {
      googleCategoryId: product.googleCategoryId,
      googleCategoryPath: product.googleCategoryPath,
      brand: product.brand,
      gtin: product.gtin,
      mpn: product.mpn,
      gender: product.gender,
      ageGroup: product.ageGroup,
    };
    const [before] = await lockProduct(tx, () => tx.select(cols).from(product).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId))).for("update"));
    if (!before) throw new DomainError("not_found", "Produk tidak ditemukan.");
    let googleCategoryPath: string | null = null;
    if (input.googleCategoryId !== null) {
      const [cat] = await tx.select({ path: productTaxonomy.path }).from(productTaxonomy).where(eq(productTaxonomy.id, input.googleCategoryId));
      if (!cat) throw new DomainError("unknown_category", "Kategori Google tidak ditemukan. Pilih dari daftar.");
      googleCategoryPath = cat.path;
    }
    const after = { ...input, googleCategoryPath };
    if (Object.entries(after).every(([k, v]) => before[k as keyof typeof before] === v)) return;
    await tx.update(product).set({ ...after, updatedAt: new Date() }).where(and(eq(product.storeId, scope.storeId), eq(product.id, productId)));
    await tx.insert(catalogAudit).values({ storeId: scope.storeId, productId, actorUserId: scope.userId, action: "product.update", before, after });
  });
}
