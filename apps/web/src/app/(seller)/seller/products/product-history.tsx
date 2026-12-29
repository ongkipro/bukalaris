import { Nothing } from "@/components/console-section";
import { rupiah, tanggal } from "@/lib/format";
import { productStatusLabel } from "@/lib/status";
import type { listCatalogHistory } from "@bukalaris/db";
import type { CatalogSnapshot } from "@bukalaris/db/schema";
import { ChevronDownIcon, HistoryIcon } from "lucide-react";

type Row = Awaited<ReturnType<typeof listCatalogHistory>>[number];

const actionLabel: Record<Row["action"], string> = {
  "product.create": "Produk dibuat",
  "product.update": "Produk diubah",
  "variant.create": "Varian ditambahkan",
  "variant.update": "Varian diubah",
};
// Display order (jsonb does not keep key order).
const fieldLabel: Record<string, string> = { title: "judul", slug: "slug", kind: "jenis", status: "status", sku: "SKU", price: "harga", bulkMinQuantity: "grosir mulai", bulkPrice: "harga grosir", stock: "stok", trackStock: "hitung stok", hidden: "disembunyikan", weightGrams: "berat",
  // T-44 feed attributes (the category id travels with its path, which is shown instead).
  googleCategoryPath: "kategori Google", brand: "merek", gtin: "GTIN", mpn: "MPN", gender: "gender", ageGroup: "kelompok usia", color: "warna", size: "ukuran" };
const HIDDEN = new Set(["googleCategoryId"]);
/** Left out of a creation entry while empty: the optional T-44 and T-213 fields, and `hidden` of a variant that shows. */
const OPTIONAL = new Set(["color", "size", "hidden", "bulkMinQuantity", "bulkPrice"]);
const FIELDS = Object.keys(fieldLabel);
const statusLabel: Record<string, string> = productStatusLabel;
const kindLabel: Record<string, string> = { physical: "Produk fisik", digital: "Produk digital" };

function show(field: string, v: string | number | boolean | null | undefined) {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Ya" : "Tidak";
  if (field === "bulkMinQuantity") return `${v} pcs`;
  if (field === "price" || field === "bulkPrice") return rupiah(Number(v));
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
    .filter((k) => !HIDDEN.has(k) && (before ? before[k] !== after?.[k] : !(OPTIONAL.has(k) && !after?.[k])))
    .sort((a, b) => FIELDS.indexOf(a) - FIELDS.indexOf(b));
  return keys.map((k) => ({ k, text: before ? `${fieldLabel[k] ?? k}: ${show(k, before[k])} → ${show(k, after?.[k])}` : `${fieldLabel[k] ?? k}: ${show(k, after?.[k])}` }));
}

/** Store-scoped change history of this product and its variants (T-31, SEC-17). Collapsible secondary section (D-88). */
export function ProductHistory({ rows }: { rows: Row[] }) {
  return (
    <details id="riwayat" data-panel className="group rounded-xl bg-card p-4 sm:p-5" data-testid="product-history">
      <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 text-base font-semibold">
          <HistoryIcon aria-hidden className="size-4 shrink-0 text-primary" />
          Riwayat perubahan
          <span className="text-sm font-normal text-muted-foreground tabular-nums">({rows.length})</span>
        </span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="mt-4 grid gap-3">
        {rows.length === 0 ? (
          <Nothing>Belum ada perubahan.</Nothing>
        ) : (
          <ol className="divide-y text-sm">
            {rows.map((r) => (
              <li key={r.id} className="grid gap-1 py-3 last:pb-0 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                <div className="text-xs text-muted-foreground">
                  <time dateTime={r.createdAt.toISOString()}>{tanggal(r.createdAt)}</time>
                  <div>{r.actorName ?? "—"}</div>
                </div>
                <div className="min-w-0">
                  <p className="font-medium">
                    {actionLabel[r.action]}
                    {r.variantId != null && <span className="font-normal text-muted-foreground"> · {r.variantTitle ?? `varian #${r.variantId}`}</span>}
                  </p>
                  <ul className="mt-0.5 text-muted-foreground">
                    {changes(r.before, r.after).map((c) => (
                      <li key={c.k} className="[overflow-wrap:anywhere] tabular-nums">{c.text}</li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
