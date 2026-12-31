"use client";

import { Disclosure } from "@/components/disclosure";
import { NoticeMessage } from "@/components/notice-message";
import { Panel } from "@/components/console-section";
import { SaveBar } from "@/components/save-bar";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { productStatusLabel } from "@/lib/status";
import { useActionState, useEffect, useRef, useState } from "react";
import { createProductAction, type NewProductState } from "../../actions";
import { PriceRule } from "../price-rule";

/** Five fields sell a product; everything else has a value already and stands folded under "Lainnya" (P-06). */
export function ProductForm({ digitalHelp }: { digitalHelp: string }) {
  const [state, action] = useActionState<NewProductState, FormData>(createProductAction, {});
  const { error, typed = {} } = state;
  const [touched, setTouched] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    sending.current = false;
    if (!state.error) return;
    const form = formRef.current;
    if (!form) return;
    const alert = form.querySelector<HTMLElement>('[role="alert"]');
    if (alert) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      alert.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    }
    form.dispatchEvent(new Event("input", { bubbles: true }));
  }, [state]); // the same message twice is still a new answer
  const digital = typed.kind === "digital";
  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={() => { sending.current = true; }}
      onReset={(e) => { if (sending.current) e.preventDefault(); }}
      className="flex flex-col gap-6"
    >
      <CsrfField />
      <PriceRule field="variant_price" />
      {error && <NoticeMessage tone="error">{error}</NoticeMessage>}
      <Panel className="gap-5">
        <div className="grid gap-2">
          <Label htmlFor="title">Judul produk</Label>
          <Input id="title" name="title" required maxLength={200} defaultValue={typed.title} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid content-start gap-2">
            <Label htmlFor="variant_price">Harga (Rp)</Label>
            <Input id="variant_price" name="variant_price" type="number" inputMode="numeric" min={0} step={1} required defaultValue={typed.variant_price} className="tabular-nums" />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="variant_stock">Stok</Label>
            <Input id="variant_stock" name="variant_stock" type="number" inputMode="numeric" min={0} step={1} defaultValue={typed.variant_stock ?? 0} className="tabular-nums" />
          </div>
          <div className="grid content-start gap-2">
            <Label htmlFor="variant_weightGrams">Berat (gram)</Label>
            <Input id="variant_weightGrams" name="variant_weightGrams" type="number" inputMode="numeric" min={1} step={1} defaultValue={typed.variant_weightGrams} className="tabular-nums" />
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="description">Deskripsi</Label>
          <Textarea id="description" name="description" rows={6} maxLength={5000} defaultValue={typed.description} />
        </div>
        <Disclosure title="Lainnya" meta={typed.title === undefined && !touched ? "Draf, produk fisik, alamat link otomatis" : undefined} open={typed.title !== undefined}>
          <div className="grid gap-4 sm:grid-cols-2" onChange={() => setTouched(true)}>
            <div className="grid content-start gap-2">
              <Label htmlFor="kind">Jenis produk</Label>
              <NativeSelect key={typed.kind} id="kind" name="kind" defaultValue={typed.kind ?? "physical"}>
                <option value="physical">Produk fisik</option>
                <option value="digital">Produk digital</option>
              </NativeSelect>
              <label className="flex min-h-9 items-center gap-2 text-xs sm:min-h-6">
                <Checkbox key={typed.variant_trackStock} name="variant_trackStock" defaultChecked={digital && typed.variant_trackStock === "on"} />
                <span>Batasi jumlah produk digital</span>
              </label>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="status">Status</Label>
              <NativeSelect key={typed.status} id="status" name="status" defaultValue={typed.status ?? "draft"} aria-describedby="status-help">
                <option value="draft">{productStatusLabel.draft}</option>
                <option value="active">{productStatusLabel.active}</option>
                <option value="archived">{productStatusLabel.archived}</option>
              </NativeSelect>
              <p id="status-help" className="text-xs text-muted-foreground">{digitalHelp}</p>
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="slug">Alamat link</Label>
              <Input id="slug" name="slug" maxLength={80} defaultValue={typed.slug} placeholder="Otomatis dari nama produk" />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="variant_title">Nama varian</Label>
              <Input id="variant_title" name="variant_title" maxLength={120} defaultValue={typed.variant_title ?? "Default"} />
            </div>
            <div className="grid content-start gap-2">
              <Label htmlFor="variant_sku">SKU</Label>
              <Input id="variant_sku" name="variant_sku" maxLength={64} defaultValue={typed.variant_sku} />
            </div>
          </div>
        </Disclosure>
      </Panel>
      <SaveBar>Simpan produk</SaveBar>
    </form>
  );
}
