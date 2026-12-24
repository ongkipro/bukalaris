import { angka } from "@/lib/format";
import type { getPublishedProduct } from "@bukalaris/db";

type Product = NonNullable<Awaited<ReturnType<typeof getPublishedProduct>>>;

const GENDER = { female: "Wanita", male: "Pria", unisex: "Unisex" };
const AGE = { newborn: "Bayi baru lahir", infant: "Bayi", toddler: "Balita", kids: "Anak", adult: "Dewasa" };
const weight = (g: number) => (g >= 1000 ? `${angka(g / 1000)} kg` : `${angka(g)} g`);

/** C37: what the seller filled in for the ad feeds and shipping, as label and value; nothing is assumed. Colour, size and weight follow the variants.
 * No category: the only one a product has is the Google taxonomy, whose names are English. */
export function productSpecs(p: Product): [string, string][] {
  const each = (key: "color" | "size") => [...new Set(p.variants.map((v) => v[key]).filter(Boolean))].join(", ");
  const grams = p.variants.flatMap((v) => v.weightGrams ?? []);
  const [light, heavy] = [Math.min(...grams), Math.max(...grams)];
  const rows: [string, string | null | undefined][] = [
    ["Merek", p.brand],
    ["Warna", each("color")],
    ["Ukuran", each("size")],
    ["Gender", p.gender && GENDER[p.gender]],
    ["Usia", p.ageGroup && AGE[p.ageGroup]],
    ["Berat", grams.length > 0 ? (light === heavy ? weight(light) : `${weight(light)} – ${weight(heavy)}`) : null],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}

export function ProductSpecs({ specs }: { specs: [string, string][] }) {
  return (
    <dl className="grid max-w-prose grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm leading-relaxed" data-testid="product-specs">
      {specs.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
