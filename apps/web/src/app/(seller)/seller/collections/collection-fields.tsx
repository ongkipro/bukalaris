import { ConsoleSection, Panel } from "@/components/console-section";
import { SaveBar } from "@/components/save-bar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { coverThumb } from "@/lib/media-thumb";
import { productStatusLabel, publishStatusLabel } from "@/lib/status";
import { can, coverImages, listProducts, type SellerScope } from "@bukalaris/db";
import type { ReactNode } from "react";
import { ProductOrder } from "./product-order";

type Defaults = { title?: string; slug?: string; description?: string; status?: string; productIds?: number[]; updatedAt?: Date };

/** The whole editor of a collection, new or not; `aside` holds what only a saved one has. */
export async function CollectionForm({ d = {}, scope, action, aside }: { d?: Defaults; scope: SellerScope; action: (f: FormData) => Promise<void>; aside?: ReactNode }) {
  const write = can(scope, "catalog.write");
  const products = await listProducts(scope);
  const covers = await coverImages(scope, products.map((p) => p.id));
  return (
    <form action={action} className="flex flex-col gap-6">
      <CsrfField />
      {/* The first submit button of a form answers the Enter key, and without JavaScript that would move a product. */}
      <button type="submit" tabIndex={-1} aria-hidden className="hidden" />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <Panel>
            <div className="grid gap-2">
              <Label htmlFor="title">Judul koleksi</Label>
              <Input id="title" name="title" required maxLength={200} defaultValue={d.title} disabled={!write} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="description">Deskripsi</Label>
              <Textarea id="description" name="description" rows={2} maxLength={2000} defaultValue={d.description} disabled={!write} />
            </div>
          </Panel>
          <ConsoleSection id="produk" title="Produk">
            <ProductOrder
              key={d.updatedAt?.getTime()}
              initial={d.productIds ?? []}
              write={write}
              products={products.map((p) => ({ id: p.id, title: p.title, note: p.status === "active" ? null : productStatusLabel[p.status].toLowerCase(), cover: coverThumb(p.id, covers.get(p.id)) }))}
            />
          </ConsoleSection>
        </div>
        <Panel>
          <div className="grid gap-2">
            <Label htmlFor="status">Status</Label>
            <NativeSelect key={d.status} id="status" name="status" defaultValue={d.status ?? "draft"} disabled={!write}>
              <option value="draft">{publishStatusLabel.draft}</option>
              <option value="published">{publishStatusLabel.published}</option>
            </NativeSelect>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="slug">Alamat link</Label>
            <Input id="slug" name="slug" required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Huruf kecil, angka, dan tanda hubung" placeholder="kaos-pria" defaultValue={d.slug} disabled={!write} />
          </div>
          {aside}
        </Panel>
      </div>
      {write && <SaveBar>Simpan koleksi</SaveBar>}
    </form>
  );
}
