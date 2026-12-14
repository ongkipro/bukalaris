import { rupiah, tanggal } from "@/lib/format";
import { productStatusLabel } from "@/lib/status";
import type { listCatalogHistory } from "@bukalaris/db";
import type { CatalogSnapshot } from "@bukalaris/db/schema";

type Row = Awaited<ReturnType<typeof listCatalogHistory>>[number];

const actionLabel: Record<Row["action"], string> = {
  "product.create": "Produk dibuat",
  "product.update": "Produk diubah",
  "variant.create": "Varian ditambahkan",
  "variant.update": "Varian diubah",
};
// Display order (jsonb does not keep key order).
const fieldLabel: Record<string, string> = { title: "judul", slug: "slug", kind: "jenis", status: "status", sku: "SKU", price: "harga", stock: "stok", trackStock: "hitung stok", weightGrams: "berat",
  // T-44 feed attributes (the category id travels with its path, which is shown instead).
  googleCategoryPath: "kategori Google", brand: "merek", gtin: "GTIN", mpn: "MPN", gender: "gender", ageGroup: "kelompok usia", color: "warna", size: "ukuran" };
const HIDDEN = new Set(["googleCategoryId"]);
/** Optional T-44 fields are left out of a creation entry while empty. */
const OPTIONAL = new Set(["color", "size"]);
const FIELDS = Object.keys(fieldLabel);
const statusLabel: Record<string, string> = productStatusLabel;
const kindLabel: Record<string, string> = { physical: "Produk fisik", digital: "Produk digital" };

function show(field: string, v: string | number | boolean | null | undefined) {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Ya" : "Tidak";
  if (field === "price") return rupiah(Number(v));
  if (field === "weightGrams") return `${v} gram`;
  if (field === "status") return statusLabel[String(v)] ?? String(v);
  if (field === "kind") return kindLabel[String(v)] ?? String(v);
  if (field === "gender") return ({ female: "Wanita", male: "Pria", unisex: "Unisex" } as Record<string, string>)[String(v)] ?? String(v);
  if (field === "ageGroup") return ({ adult: "Dewasa", kids: "Anak", toddler: "Balita", infant: "Bayi", newborn: "Bayi baru lahir" } as Record<string, string>)[String(v)] ?? String(v);
  return String(v);
}

/** Changed fields of one audit row as "field: before → after" lines; creations list the initial values. */
function changes(before: CatalogSnapshot | null, after: CatalogSnapshot | null) {
  const keys = Object.keys(after ?? before ?? {})
    .filter((k) => !HIDDEN.has(k) && (before ? before[k] !== after?.[k] : !(OPTIONAL.has(k) && after?.[k] == null)))
    .sort((a, b) => FIELDS.indexOf(a) - FIELDS.indexOf(b));
  return keys.map((k) => ({ k, text: before ? `${fieldLabel[k] ?? k}: ${show(k, before[k])} → ${show(k, after?.[k])}` : `${fieldLabel[k] ?? k}: ${show(k, after?.[k])}` }));
}

/** Store-scoped change history of this product and its variants (T-31, SEC-17). */
export function ProductHistory({ rows }: { rows: Row[] }) {
  return (
    <section aria-labelledby="riwayat" className="grid gap-3" data-testid="product-history">
      <div>
        <h2 id="riwayat" className="text-lg font-semibold">Riwayat perubahan</h2>
        <p className="text-sm text-muted-foreground">Setiap perubahan harga, stok, status dan data produk dicatat bersama siapa yang mengubah.</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Belum ada riwayat. Perubahan pertama akan tercatat di sini.</p>
      ) : (
        <ol className="divide-y rounded-lg border text-sm">
          {rows.map((r) => (
            <li key={r.id} className="grid gap-1 p-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
              <div className="text-xs text-muted-foreground">
                <time dateTime={r.createdAt.toISOString()}>{tanggal(r.createdAt)}</time>
                <div>{r.actorName ?? "—"}</div>
              </div>
              <div>
                <p className="font-medium">
                  {actionLabel[r.action]}
                  {r.variantId != null && <span className="font-normal text-muted-foreground"> · {r.variantTitle ?? `varian #${r.variantId}`}</span>}
                </p>
                <ul className="mt-0.5 text-muted-foreground">
                  {changes(r.before, r.after).map((c) => (
                    <li key={c.k} className="tabular-nums">{c.text}</li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
