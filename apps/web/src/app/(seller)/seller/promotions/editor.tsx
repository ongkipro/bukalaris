"use client";

import { CsrfField } from "@/lib/auth-csrf-form";
import { useActionState, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Panel } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { SaveBar } from "@/components/save-bar";
import { rupiah } from "@/lib/format";
import Link from "next/link";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { checkboxClass, checkRowClass } from "@/lib/ui";
import type { PickerImage } from "@/lib/media-thumb";
import { ImagePicker } from "../media/image-picker";
import { savePromotionAction, type PromotionFormState } from "./actions";
import { FlashItems, type FlashItem, type FlashVariant } from "./flash-items";

type Choice = { value: string; label: string };
type Props = {
  type: "voucher" | "flash" | "hub";
  initial: Record<string, string>;
  id?: number;
  products: Choice[];
  collections: Choice[];
  variants: FlashVariant[];
  images?: PickerImage[];
  items?: FlashItem[];
  featured?: number[];
  /** What the banner's button of the promo page can open. */
  targets?: { label: string; options: Choice[] }[];
  vouchers?: ReactNode;
};
type FieldOptions = { type?: "text" | "number" | "datetime-local"; step?: "any"; options?: Choice[]; groups?: { label: string; options: Choice[] }[]; help?: string; onPick?: (value: string) => void; input?: ComponentProps<typeof Input> };

const FORM = {
  voucher: { name: "Aturan voucher", submit: "Simpan voucher" },
  flash: { name: "Aturan flash sale", submit: "Simpan flash sale" },
  hub: { name: "Pengaturan halaman promo", submit: "Simpan" },
} as const;
const ROUNDING: Choice[] = [{ value: "floor", label: "Ke bawah" }, { value: "half_up", label: "Setengah ke atas" }, { value: "ceil", label: "Ke atas" }];
const STATUS: Choice[] = [
  { value: "active", label: "Aktif sesuai jadwal" },
  { value: "disabled", label: "Nonaktif" },
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid min-w-0 gap-3 pt-2">
      <legend className="float-left mb-1 w-full text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

export function PromotionEditor(p: Props) {
  const [state, action, pending] = useActionState(savePromotionAction, {} as PromotionFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.error && !Object.keys(state.errors ?? {}).length) return;
    const form = formRef.current;
    if (!form) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = reduce ? "auto" : "smooth";
    const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    const alert = form.querySelector<HTMLElement>('[role="alert"]');
    if (invalid) {
      invalid.focus({ preventScroll: true });
      invalid.scrollIntoView({ block: "center", behavior });
    } else if (alert) {
      alert.scrollIntoView({ block: "center", behavior });
    }
  }, [state]);
  const initial = { ...p.initial, ...state.values };
  const featured = state.values?.featuredCollectionIds?.split(",") ?? p.featured?.map(String);
  const [kind, setKind] = useState(p.initial.kind);
  const [target, setTarget] = useState(p.initial.scope);
  const inPanel = p.type !== "hub";
  const Body = inPanel ? PanelBody : "div";
  const prefix = `${p.type}-${p.id ?? "new"}`;
  const field = (name: string, label: string, { type = "text", step, options, groups, help, onPick, input }: FieldOptions = {}) => {
    const id = `${prefix}-${name}`;
    const error = state.errors?.[name];
    const aria = { "aria-invalid": Boolean(error), "aria-describedby": [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") || undefined };
    return (
      <div className="grid min-w-0 content-start gap-2" key={name}>
        <Label htmlFor={id}>{label}</Label>
        {options ? (
          <NativeSelect key={initial[name]} id={id} name={name} defaultValue={initial[name] ?? ""} onChange={onPick && ((e) => onPick(e.target.value))} {...aria}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            {groups?.map((g) => g.options.length > 0 && <optgroup key={g.label} label={g.label}>{g.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}
          </NativeSelect>
        ) : (
          <Input id={id} name={name} type={type} defaultValue={initial[name] ?? ""} min={type === "number" ? 0 : undefined} step={type === "number" ? (step ?? 1) : undefined} {...input} {...aria} />
        )}
        {help && <p id={`${id}-help`} className="text-xs text-muted-foreground">{help}</p>}
        {error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}
      </div>
    );
  };
  const check = (name: string, label: string) => (
    <label className={checkRowClass}>
      <input type="checkbox" name={name} defaultChecked={state.values ? name in state.values : initial[name] === "true"} className={`${checkboxClass} mt-0.5`} />
      <span>{label}</span>
    </label>
  );
  const schedule = (
    <Group title="Jadwal dan status">
      <div className="grid gap-4 sm:grid-cols-2">
        {field("startsAt", "Mulai (WIB)", { type: "datetime-local" })}
        {field("endsAt", "Selesai (WIB)", { type: "datetime-local" })}
        {field("status", "Status", { options: STATUS })}
      </div>
    </Group>
  );

  return (
    <form ref={formRef} action={action} className={inPanel ? `group/promo ${panelFormClass}` : "flex flex-col gap-6 text-sm"} aria-label={FORM[p.type].name}>
      <Body className={inPanel ? undefined : "grid gap-6"}>
      <CsrfField />
      <input type="hidden" name="type" value={p.type} />
      {p.id && <input type="hidden" name="id" value={p.id} />}
      {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
      {state.saved && (
        <NoticeMessage tone="success" toast={!inPanel}>
          Promo disimpan.{state.code && <> Kode: <strong className="font-mono break-all">{state.code}</strong></>}
        </NoticeMessage>
      )}

      {p.type === "voucher" && (
        <>
          {!p.id && field("code", "Kode voucher", { help: "4 sampai 20 huruf atau angka, tidak bisa diganti nanti. Kosongkan untuk kode acak.", input: { placeholder: "Mis. HEMAT10", minLength: 4, maxLength: 20, pattern: "[A-Za-z0-9]*", title: "Huruf dan angka saja, tanpa spasi", autoCapitalize: "characters", autoComplete: "off", spellCheck: false, className: "font-mono uppercase placeholder:font-sans placeholder:normal-case" } })}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("kind", "Jenis voucher", { options: [{ value: "percent", label: "Persen" }, { value: "fixed", label: "Potongan tetap (Rp)" }, { value: "free_shipping", label: "Gratis ongkir kurir" }], onPick: setKind })}
            {kind !== "free_shipping" && field("value", kind === "fixed" ? "Nilai (Rp)" : "Nilai (%)", { type: "number", step: "any", help: kind === "fixed" ? undefined : "Boleh desimal, misalnya 12,5." })}
          </div>
          <Group title="Berlaku untuk">
            <div className="grid gap-4 sm:grid-cols-2">
              {field("scope", "Cakupan", { options: [{ value: "all", label: "Semua barang" }, { value: "collection", label: "Koleksi" }, { value: "product", label: "Produk" }], onPick: setTarget })}
              {field("minPurchaseIdr", "Minimum belanja (Rp)", { type: "number", help: "Dari barang dalam cakupan." })}
              {target === "product" && field("productId", "Target produk", { options: [{ value: "", label: "Pilih produk" }, ...p.products] })}
              {target === "collection" && field("collectionId", "Target koleksi", { options: [{ value: "", label: "Pilih koleksi" }, ...p.collections] })}
            </div>
          </Group>
          <Group title="Batas (kosong = tanpa batas)">
            <div className="grid gap-4 sm:grid-cols-3">
              {field("maxDiscountIdr", "Maksimum potongan (Rp)", { type: "number" })}
              {field("usageLimit", "Kuota voucher", { type: "number", input: { placeholder: "Tanpa batas" } })}
              {field("buyerUsageLimit", "Kuota per nomor HP", { type: "number" })}
            </div>
            {/* CSS only, so it also works without JavaScript: shown while a code is typed and no quota is. */}
            {!p.id && <p data-testid="short-code-hint" className="hidden text-warning group-has-[[name=code]:not(:placeholder-shown)]/promo:group-has-[[name=usageLimit]:placeholder-shown]/promo:block">Kode pilihan sendiri lebih mudah ditebak orang lain. Isi kuota supaya potongannya terbatas.</p>}
            <p className="text-xs text-muted-foreground">Kuota kembali hanya kalau pembeli sendiri yang membatalkan pesanan.</p>
          </Group>
          {schedule}
          {check("public", "Tampilkan kode di halaman promo saat aktif")}
        </>
      )}

      {p.type === "flash" && (
        <>
          {field("title", "Judul flash sale")}
          {schedule}
          <Group title="Varian dan kuota flash sale">
            <FlashItems prefix={prefix} variants={p.variants} items={p.items} state={state} />
            <p className="text-xs text-muted-foreground">Jumlah terjual tidak bisa direset. Kuota kembali kalau pesanan dibatalkan, tapi tidak kalau paketnya diretur.</p>
          </Group>
        </>
      )}

      {p.type === "hub" && (
        <>
          <Panel>
            {check("enabled", "Tampilkan halaman promo di toko")}
          </Panel>
          <Panel>
            <h2 className="text-base font-semibold">Banner</h2>
            <ImagePicker id={`${prefix}-bannerMediaId`} name="bannerMediaId" label="Gambar" value={initial.bannerMediaId ?? ""} images={p.images ?? []} upload />
            <div className="grid gap-4 sm:grid-cols-2">
              {field("bannerCtaLabel", "Tulisan tombol")}
              {field("bannerCtaHref", "Tombol membuka", { groups: p.targets ?? [], options: [{ value: "", label: "Tanpa tombol" }] })}
            </div>
          </Panel>
          <Panel>
            <h2 className="text-base font-semibold">Isi</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("title", "Judul")}
              {field("subtitle", "Keterangan")}
            </div>
            <Group title="Koleksi unggulan">
              {p.collections.length ? (
                <div className="grid gap-x-4 sm:grid-cols-2">
                  {p.collections.map((c) => (
                    <label key={c.value} className="flex min-h-11 min-w-0 items-center gap-2 sm:min-h-8">
                      <input type="checkbox" name="featuredCollectionIds" value={c.value} defaultChecked={featured?.includes(c.value)} className={checkboxClass} />
                      <span className="min-w-0 break-words">{c.label}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <Link href="/seller/collections/new" className="inline-flex min-h-6 w-fit items-center underline underline-offset-4 max-sm:min-h-11">Buat koleksi</Link>
              )}
            </Group>
            {p.vouchers}
          </Panel>
          <Panel className="gap-1">
            <div id="ongkir" className="scroll-mt-24">
              <Disclosure title="Gratis ongkir otomatis" meta={p.initial.freeShipEnabled === "true" ? `mulai ${rupiah(Number(p.initial.freeShipThresholdIdr))}` : "mati"} open={Boolean(state.errors?.freeShipThresholdIdr)}>
                {check("freeShipEnabled", "Gratiskan ongkir kurir")}
                <p className="text-xs text-muted-foreground">Tidak berlaku kalau ongkirnya lebih besar dari harga barang.</p>
                <div className="grid gap-4 sm:grid-cols-2">{field("freeShipThresholdIdr", "Minimum belanja (Rp)", { type: "number" })}</div>
              </Disclosure>
            </div>
            <div id="pembulatan" className="scroll-mt-24">
              <Disclosure title="Pembulatan diskon persen" meta={ROUNDING.find((r) => r.value === p.initial.percentRounding)?.label.toLowerCase()}>
                <div className="grid gap-4 sm:grid-cols-2">{field("percentRounding", "Arah pembulatan", { options: ROUNDING })}</div>
              </Disclosure>
            </div>
          </Panel>
        </>
      )}

      </Body>
      {inPanel ? (
        <PanelFooter>
          <Button type="submit" disabled={pending} aria-busy={pending || undefined} className="max-sm:h-11 max-sm:w-full">{pending ? "Menyimpan…" : FORM[p.type].submit}</Button>
        </PanelFooter>
      ) : <SaveBar>{FORM.hub.submit}</SaveBar>}
    </form>
  );
}
