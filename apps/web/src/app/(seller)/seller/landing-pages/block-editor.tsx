import { ConfirmSubmit } from "@/components/confirm-submit";
import { KeepForm } from "@/components/keep-form";
import { keepPanelClass, PanelBody, PanelFooter } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { ADDABLE_BLOCKS, type LandingBlock } from "@bukalaris/db";
import type { PickerImage } from "@/lib/media-thumb";
import { ArrowDownIcon, ArrowUpIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ImagePicker } from "../media/image-picker";
import { addBlockAction, moveBlockAction, removeBlockAction, saveBlockAction } from "./actions";
import { blockLabel } from "./labels";

type Ctx = { pageId: number; expectedRevisionId: number; media: PickerImage[]; products: { id: number; title: string; status: string }[]; write: boolean };

const Hidden = ({ block, ctx }: { block: LandingBlock; ctx: Ctx }) => (
  <>
    <input type="hidden" name="expectedRevisionId" value={ctx.expectedRevisionId} />
    <input type="hidden" name="blockId" value={block.id} />
  </>
);

/** What the seller typed in this block, in one line of the list. */
function summary(b: LandingBlock, ctx: Ctx): string {
  switch (b.type) {
    case "hero": return b.headline;
    case "text": return b.body;
    case "image": return b.caption || ctx.media.find((m) => m.id === b.mediaId)?.label || "";
    case "video": return b.videoId ? b.title || `youtu.be/${b.videoId}` : "Link belum diisi";
    case "signs":
    case "benefits":
    case "steps":
    case "guarantee":
    case "testimonials":
    case "faq": return [b.title, `${b.items.length} item`].filter(Boolean).join(" · ");
    case "cta": return b.label;
    case "order": return ctx.products.find((p) => p.id === b.productId)?.title ?? "";
  }
}

/**
 * One line per block (D-92): what it is, what it says, its order and "Ubah", which opens `BlockForm` in the side panel. Up, down and remove are separate
 * forms, so they work by keyboard. Every form carries the expected revision id, so a stale tab is refused.
 */
export function BlockRow({ block: b, index, count, ctx }: { block: LandingBlock; index: number; count: number; ctx: Ctx }) {
  const text = summary(b, ctx);
  return (
    <article id={`blok-${b.id}`} aria-labelledby={`blok-h-${b.id}`} className="relative -mx-2 flex min-w-0 scroll-mt-24 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg px-2 py-3 transition-colors hover:bg-muted/60" data-testid={`block-${b.type}`}>
      <div className="min-w-0 flex-1 basis-48">
        <h3 id={`blok-h-${b.id}`} className="text-sm font-semibold">
          <span className="text-muted-foreground tabular-nums">{index + 1}.</span>{" "}
          <Link href={`/seller/landing-pages/${ctx.pageId}?panel=blok-${b.id}`} scroll={false} aria-label={`${ctx.write ? "Ubah" : "Buka"} blok ${index + 1}, ${blockLabel[b.type]}`} className="underline-offset-4 after:absolute after:inset-0 after:rounded-lg hover:underline">{blockLabel[b.type]}</Link>
        </h3>
        {text && <p className="truncate text-sm text-muted-foreground">{text}</p>}
      </div>
      <div className="relative z-10 flex flex-wrap items-center gap-1">
        {ctx.write && (
          <>
            <form action={moveBlockAction.bind(null, ctx.pageId)}>
              <CsrfField />
              <Hidden block={b} ctx={ctx} />
              <input type="hidden" name="dir" value="up" />
              <Button type="submit" variant="ghost" size="icon-sm" disabled={index === 0} aria-label={`Naikkan blok ${index + 1}`} className="max-md:size-11"><ArrowUpIcon aria-hidden /></Button>
            </form>
            <form action={moveBlockAction.bind(null, ctx.pageId)}>
              <CsrfField />
              <Hidden block={b} ctx={ctx} />
              <input type="hidden" name="dir" value="down" />
              <Button type="submit" variant="ghost" size="icon-sm" disabled={index === count - 1} aria-label={`Turunkan blok ${index + 1}`} className="max-md:size-11"><ArrowDownIcon aria-hidden /></Button>
            </form>
            <form action={removeBlockAction.bind(null, ctx.pageId)}>
              <CsrfField />
              <Hidden block={b} ctx={ctx} />
              <ConfirmSubmit variant="ghost" size="icon-sm" message={`Hapus blok ${index + 1} (${blockLabel[b.type]})?`} aria-label={`Hapus blok ${index + 1}`} className="max-md:size-11"><Trash2Icon aria-hidden /></ConfirmSubmit>
            </form>
          </>
        )}
      </div>
    </article>
  );
}

/** The fields of one block, inside its side panel. */
export function BlockForm({ block: b, index, ctx }: { block: LandingBlock; index: number; ctx: Ctx }) {
  return (
    <KeepForm action={saveBlockAction.bind(null, ctx.pageId)} className={keepPanelClass}>
      <Hidden block={b} ctx={ctx} />
      <PanelBody>
        <fieldset disabled={!ctx.write} className="grid min-w-0 gap-4">
          <Fields block={b} f={(name) => `${b.id}-${name}`} ctx={ctx} />
        </fieldset>
      </PanelBody>
      {ctx.write && (
        <PanelFooter>
          <SubmitButton>Simpan blok {index + 1}</SubmitButton>
        </PanelFooter>
      )}
    </KeepForm>
  );
}

function Field({ id, label, children, help }: { id: string; label: string; children: ReactNode; help?: string }) {
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

/** Existing rows plus one blank row (up to `max`); a row is kept when its first field is filled. */
function Rows<T>({ items, max, f, render }: { items: T[]; max: number; f: (n: string) => string; render: (i: number, item: T | undefined, name: (k: string) => string, id: (k: string) => string) => ReactNode }) {
  const n = Math.min(items.length + 1, max);
  return (
    <ol className="grid gap-6">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="grid gap-2">
          <p className="text-sm font-semibold">Item {i + 1}{i >= items.length ? " (baru)" : ""}</p>
          {render(i, items[i], (k) => `items.${i}.${k}`, (k) => f(`items-${i}-${k}`))}
        </li>
      ))}
    </ol>
  );
}

const pointLabel = { signs: "Masalah", benefits: "Judul manfaat", steps: "Langkah", guarantee: "Jaminan" };

function Fields({ block: b, f, ctx }: { block: LandingBlock; f: (n: string) => string; ctx: Ctx }) {
  switch (b.type) {
    case "hero":
      return (
        <>
          <Field id={f("headline")} label="Judul utama"><Input id={f("headline")} name="headline" required maxLength={160} defaultValue={b.headline} /></Field>
          <Field id={f("subheadline")} label="Kalimat pendukung"><Textarea id={f("subheadline")} name="subheadline" rows={2} maxLength={400} defaultValue={b.subheadline} /></Field>
          <ImagePicker id={f("mediaId")} name="mediaId" label="Gambar utama" value={String(b.mediaId ?? "")} images={ctx.media} upload={ctx.write} />
        </>
      );
    case "text":
      return (
        <Field id={f("body")} label="Isi" help="# Judul, - daftar, **tebal**, [tautan](https://…)">
          <Textarea id={f("body")} name="body" rows={8} maxLength={20000} defaultValue={b.body} className="font-mono text-sm" />
        </Field>
      );
    case "image":
      return (
        <>
          <Field id={f("caption")} label="Keterangan"><Input id={f("caption")} name="caption" maxLength={300} defaultValue={b.caption} /></Field>
          <ImagePicker id={f("mediaId")} name="mediaId" label="Gambar" value={String(b.mediaId ?? "")} images={ctx.media} upload={ctx.write} />
        </>
      );
    case "video":
      return (
        <>
          <Field id={f("videoId")} label="Link YouTube" help="Video biasa atau Shorts. Video harus publik atau tidak publik (unlisted), bukan privat."><Input id={f("videoId")} name="videoId" inputMode="url" required maxLength={300} placeholder="https://youtu.be/…" defaultValue={b.videoId && `https://youtu.be/${b.videoId}`} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={f("title")} label="Judul video"><Input id={f("title")} name="title" maxLength={120} defaultValue={b.title} /></Field>
            <Field id={f("portrait")} label="Bentuk">
              <NativeSelect id={f("portrait")} name="portrait" defaultValue={b.portrait ? "1" : "0"}>
                <option value="0">Mendatar</option>
                <option value="1">Tegak (Shorts)</option>
              </NativeSelect>
            </Field>
          </div>
          <ImagePicker id={f("mediaId")} name="mediaId" label="Gambar sampul (disarankan)" value={String(b.mediaId ?? "")} images={ctx.media} upload={ctx.write} />
          <p className="text-xs text-muted-foreground">Tanpa sampul, pembeli cuma melihat kotak polos dengan tombol putar.</p>
        </>
      );
    case "signs":
    case "benefits":
    case "steps":
    case "guarantee":
      return (
        <>
          <Field id={f("title")} label="Judul bagian"><Input id={f("title")} name="title" maxLength={120} defaultValue={b.title} /></Field>
          <Rows items={b.items} max={b.type === "guarantee" ? 4 : 8} f={f} render={(i, it, name, id) => (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field id={id("title")} label={pointLabel[b.type]}><Input id={id("title")} name={name("title")} maxLength={120} defaultValue={it?.title} /></Field>
              <Field id={id("body")} label="Penjelasan"><Input id={id("body")} name={name("body")} maxLength={400} defaultValue={it?.body} /></Field>
            </div>
          )} />
        </>
      );
    case "testimonials":
      return (
        <>
          <Field id={f("title")} label="Judul bagian"><Input id={f("title")} name="title" maxLength={120} defaultValue={b.title} /></Field>
          <Rows items={b.items} max={8} f={f} render={(i, it, name, id) => (
            <>
              <Field id={id("quote")} label="Kutipan"><Textarea id={id("quote")} name={name("quote")} rows={2} maxLength={600} defaultValue={it?.quote} /></Field>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field id={id("name")} label="Nama"><Input id={id("name")} name={name("name")} maxLength={80} defaultValue={it?.name} /></Field>
                <Field id={id("note")} label="Keterangan (kota, profesi)"><Input id={id("note")} name={name("note")} maxLength={80} defaultValue={it?.note} /></Field>
              </div>
              <details className="group" open={it?.mediaId != null}>
                <summary className="flex min-h-8 w-fit cursor-pointer items-center text-sm font-medium underline-offset-4 hover:underline">Foto (opsional)</summary>
                <div className="grid gap-2 pt-2">
                  <p className="text-xs text-muted-foreground">Pakai foto pembeli hanya kalau orangnya sudah mengizinkan.</p>
                  <ImagePicker id={id("mediaId")} name={name("mediaId")} label={`Foto testimoni ${i + 1}`} value={String(it?.mediaId ?? "")} images={ctx.media} upload={ctx.write} />
                </div>
              </details>
            </>
          )} />
        </>
      );
    case "faq":
      return (
        <>
          <Field id={f("title")} label="Judul bagian"><Input id={f("title")} name="title" maxLength={120} defaultValue={b.title} /></Field>
          <Rows items={b.items} max={12} f={f} render={(i, it, name, id) => (
            <>
              <Field id={id("q")} label="Pertanyaan"><Input id={id("q")} name={name("q")} maxLength={200} defaultValue={it?.q} /></Field>
              <Field id={id("a")} label="Jawaban"><Textarea id={id("a")} name={name("a")} rows={2} maxLength={2000} defaultValue={it?.a} /></Field>
            </>
          )} />
        </>
      );
    case "cta":
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={f("label")} label="Label tombol"><Input id={f("label")} name="label" required maxLength={60} defaultValue={b.label} /></Field>
          <Field id={f("note")} label="Kalimat pengantar"><Input id={f("note")} name="note" maxLength={200} defaultValue={b.note} /></Field>
        </div>
      );
    case "order":
      return (
        <>
          <Field id={f("productId")} label="Produk" help="Produk harus aktif saat halaman terbit.">
            <NativeSelect id={f("productId")} name="productId" required defaultValue={b.productId}>
              {ctx.products.map((p) => (
                <option key={p.id} value={p.id}>{p.title}{p.status !== "active" ? " (draf)" : ""}</option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={f("title")} label="Judul bagian"><Input id={f("title")} name="title" maxLength={120} defaultValue={b.title} /></Field>
            <Field id={f("note")} label="Catatan singkat"><Input id={f("note")} name="note" maxLength={300} defaultValue={b.note} /></Field>
          </div>
        </>
      );
  }
}

export function AddBlockForm({ pageId, expectedRevisionId, hasOrder }: { pageId: number; expectedRevisionId: number; hasOrder: boolean }) {
  return (
    <form action={addBlockAction.bind(null, pageId)} className="grid gap-3 pt-2 sm:flex sm:items-end">
      <CsrfField />
      <input type="hidden" name="expectedRevisionId" value={expectedRevisionId} />
      <div className="grid flex-1 gap-1.5">
        <Label htmlFor="add-type">Tambah blok</Label>
        <NativeSelect id="add-type" name="type" defaultValue={hasOrder ? "text" : "order"}>
          {ADDABLE_BLOCKS.filter((t) => !(hasOrder && t === "order")).map((t) => (
            <option key={t} value={t}>{blockLabel[t]}</option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton pendingText="Menambahkan…">Tambah blok</SubmitButton>
    </form>
  );
}
