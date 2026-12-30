import { StatusBadge } from "@/components/status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { angka } from "@/lib/format";
import Link from "next/link";

export function VariantFields({
  prefix = "",
  productKind,
  d,
  minPrice = 0,
  cost = false,
}: {
  prefix?: string;
  productKind: "physical" | "digital";
  d?: { title: string; sku: string | null; price: number; stock: number; trackStock: boolean; weightGrams: number | null; color?: string | null; size?: string | null; bulkMinQuantity: number | null; bulkPrice: number | null };
  /** 1 for a product on sale: it may not cost Rp0. A draft may. */
  minPrice?: 0 | 1;
  /** Also ask what the new variant costs the store; the owner only. */
  cost?: boolean;
}) {
  const id = (k: string) => `${prefix}${k}`;
  const isDigital = productKind === "digital";
  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2 sm:col-span-2">
          <Label htmlFor={id("title")}>{d || isDigital ? "Nama varian" : "Nama varian (opsional)"}</Label>
          <Input id={id("title")} name={id("title")} required={!!d || isDigital} maxLength={120} defaultValue={d?.title} placeholder={d || isDigital ? undefined : "Otomatis dari warna dan ukuran"} />
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor={id("price")}>Harga (Rp)</Label>
          <Input id={id("price")} name={id("price")} type="number" inputMode="numeric" min={minPrice} step={1} required defaultValue={d?.price} className="tabular-nums" />
        </div>
        {cost && (
          <div className="grid content-start gap-2">
            <Label htmlFor={id("cost")}>Harga modal (Rp, opsional)</Label>
            <Input id={id("cost")} name={id("cost")} inputMode="numeric" autoComplete="off" maxLength={17} className="tabular-nums" />
          </div>
        )}
        <div className="grid content-start gap-2">
          {d ? (
            <>
              <span className="text-sm font-medium">Stok saat ini</span>
              <div className="flex flex-wrap items-center gap-2">
                <p className={`text-lg leading-6 font-semibold tabular-nums ${d.trackStock && d.stock === 0 ? "text-destructive" : ""}`} data-testid="variant-panel-stock">{d.trackStock ? angka(d.stock) : "Tak terbatas"}</p>
                {d.trackStock && d.stock === 0 && <StatusBadge label="Habis" tone="destructive" />}
              </div>
              {d.trackStock && <Link href="/seller/inventory" className="inline-flex min-h-6 w-fit items-center text-xs underline underline-offset-4">Ubah di Inventaris</Link>}
              {isDigital ? (
                <label className="flex min-h-9 items-center gap-2 text-xs sm:min-h-6">
                  <Checkbox name={id("trackStock")} defaultChecked={d.trackStock} />
                  <span>Batasi jumlah (edisi terbatas)</span>
                </label>
              ) : (
                <input type="hidden" name={id("trackStock")} value="on" />
              )}
            </>
          ) : (
            <>
              <Label htmlFor={id("stock")}>Stok</Label>
              <Input id={id("stock")} name={id("stock")} type="number" inputMode="numeric" min={0} step={1} required={!isDigital} defaultValue={0} aria-describedby={id("stock-help")} className="tabular-nums" />
              <p id={id("stock-help")} className="text-xs text-muted-foreground">{isDigital ? "Dipakai kalau jumlahnya dibatasi." : "Stok awal. Selanjutnya ubah di Inventaris."}</p>
              {isDigital ? (
                <label className="flex min-h-9 items-center gap-2 text-xs sm:min-h-6">
                  <Checkbox name={id("trackStock")} defaultChecked={false} />
                  <span>Batasi jumlah (edisi terbatas)</span>
                </label>
              ) : (
                <input type="hidden" name={id("trackStock")} value="on" />
              )}
            </>
          )}
        </div>
        <div className="grid content-start gap-2">
          <Label htmlFor={id("sku")}>SKU (opsional)</Label>
          <Input id={id("sku")} name={id("sku")} maxLength={64} defaultValue={d?.sku ?? ""} />
        </div>
        {!isDigital && (
          <div className="grid content-start gap-2">
            <Label htmlFor={id("weightGrams")}>Berat (gram)</Label>
            <Input id={id("weightGrams")} name={id("weightGrams")} type="number" inputMode="numeric" min={1} step={1} required aria-describedby={id("weight-help")} defaultValue={d?.weightGrams ?? undefined} className="tabular-nums" />
            <p id={id("weight-help")} className="text-xs text-muted-foreground">Per satuan; dasar ongkir.</p>
          </div>
        )}
        {!isDigital && (
          <>
            <div className="grid content-start gap-2">
              <Label htmlFor={id("color")}>Warna (opsional)</Label>
              <Input id={id("color")} name={id("color")} maxLength={100} defaultValue={d?.color ?? ""} placeholder="mis. Merah/Hitam" />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor={id("size")}>Ukuran (opsional)</Label>
              <Input id={id("size")} name={id("size")} maxLength={100} defaultValue={d?.size ?? ""} placeholder="mis. L atau 42" />
            </div>
          </>
        )}
        <fieldset className="grid min-w-0 gap-4 border-t pt-4 sm:col-span-2 sm:grid-cols-2" aria-describedby={id("bulk-help")}>
          <legend className="float-left text-sm font-medium sm:col-span-2">Harga grosir (opsional)</legend>
          <div className="grid content-start gap-2">
            <Label htmlFor={id("bulkMinQuantity")}>Mulai beli (pcs)</Label>
            <Input id={id("bulkMinQuantity")} name={id("bulkMinQuantity")} type="number" inputMode="numeric" min={2} max={99} step={1} defaultValue={d?.bulkMinQuantity ?? undefined} className="tabular-nums" />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor={id("bulkPrice")}>Harga grosir per pcs (Rp)</Label>
            <Input id={id("bulkPrice")} name={id("bulkPrice")} type="number" inputMode="numeric" min={1} step={1} defaultValue={d?.bulkPrice ?? undefined} className="tabular-nums" />
          </div>
          <p id={id("bulk-help")} className="text-xs text-muted-foreground sm:col-span-2">Berlaku kalau varian ini dibeli sejumlah itu dalam satu pesanan. Saat ada flash sale, pembeli dapat harga yang paling murah.</p>
        </fieldset>
      </div>
  );
}
