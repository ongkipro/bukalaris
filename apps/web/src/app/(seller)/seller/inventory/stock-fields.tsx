import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

export const STOCK_REASONS = ["Barang masuk", "Hitung ulang", "Barang rusak", "Barang hilang", "Barang kembali", "Dipakai sendiri"] as const;
const WAYS = [["jadi", "Jadi"], ["tambah", "Tambah"], ["kurang", "Kurang"]] as const;

/** How the stock of one variant changes and why (P-08). Plain fields: the popover of the row and the page without JavaScript show the same ones. */
export function StockFields({ id, name, aside = 0 }: { id: string; name: string; /** Pieces on the shelf that are not for sale: promised to an order, or returned and unchecked. */ aside?: number }) {
  return (
    <div className="group/stock grid gap-4">
      <div className="grid gap-2">
        <div role="radiogroup" aria-label={`Cara mengubah stok ${name}`} className="grid grid-cols-3 rounded-lg bg-muted p-1">
          {WAYS.map(([value, label], i) => (
            <label key={value} className="relative flex min-h-8 cursor-pointer items-center justify-center rounded-md font-medium text-muted-foreground transition-colors has-checked:bg-background has-checked:text-foreground has-checked:shadow-xs has-focus-visible:outline-2 has-focus-visible:outline-ring max-sm:min-h-10">
              <input type="radio" name="way" value={value} defaultChecked={i === 0} className="sr-only" />{label}
            </label>
          ))}
        </div>
        <Label htmlFor={`${id}-amount`} className="sr-only">Jumlah stok {name}</Label>
        <Input id={`${id}-amount`} name="amount" inputMode="numeric" pattern="[0-9]*" title="Angka saja" maxLength={7} required autoComplete="off" placeholder="Jumlah" className="tabular-nums" />
        {/* Only a count includes them; "Tambah" and "Kurang" are differences. */}
        {aside > 0 && <p className="hidden text-xs text-muted-foreground group-has-[input[value=jadi]:checked]/stock:block">{aside} barang di rak sudah dipesan atau barang retur yang belum dicek. Jangan ikut dihitung.</p>}
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-reason`}>Alasan</Label>
        <NativeSelect id={`${id}-reason`} name="reason" defaultValue="" required>
          <option value="" disabled>Pilih alasan</option>
          {STOCK_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          <option value="lain">Alasan lain</option>
        </NativeSelect>
        {/* CSS only, so it works without JavaScript. */}
        <Input name="other" aria-label="Alasan lain" maxLength={300} placeholder="Tulis alasannya" className="hidden group-has-[option[value=lain]:checked]/stock:block" />
      </div>
    </div>
  );
}
