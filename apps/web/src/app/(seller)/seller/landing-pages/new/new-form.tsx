"use client";

import { Panel } from "@/components/console-section";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createLandingPageAction } from "../actions";

const subscribe = () => () => {};

/** One form for both beginnings: a chosen product brings its own title and address, an empty page asks for them. */
export function NewLandingForm({ products }: { products: { id: number; title: string; status: string }[] }) {
  const [product, setProduct] = useState("");
  const select = useRef<HTMLSelectElement>(null);
  // The browser keeps the choice, not React: a product chosen before the script was ready would otherwise fall back to the empty page.
  useEffect(() => setProduct(select.current?.value ?? ""), []);
  // Without JavaScript both fields stay in sight, also when a product is chosen; then only the server can say whether they are missing.
  const scripts = useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <form action={createLandingPageAction} onReset={() => setProduct("")}>
      <CsrfField />
      <Panel>
        {products.length > 0 && (
          <div className="grid gap-2">
            <Label htmlFor="productId">Mulai dari</Label>
            <NativeSelect id="productId" name="productId" ref={select} onChange={(e) => setProduct(e.target.value)}>
              <option value="">Halaman kosong</option>
              <optgroup label="Isi dari produk">
                {products.map((p) => <option key={p.id} value={p.id}>{p.title}{p.status === "draft" ? " (draf)" : ""}</option>)}
              </optgroup>
            </NativeSelect>
          </div>
        )}
        {!product && (
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="title">Judul</Label>
              <Input id="title" name="title" required={scripts} maxLength={200} placeholder="Promo Kaos Katun" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="slug">Alamat link</Label>
              <Input id="slug" name="slug" required={scripts} maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Huruf kecil, angka, dan tanda hubung" placeholder="promo-kaos" />
            </div>
          </div>
        )}
        <SubmitButton className="justify-self-start" pendingText="Membuat…">Buat dan lanjut mengedit</SubmitButton>
      </Panel>
    </form>
  );
}
