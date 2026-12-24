"use client";

import { FileField } from "@/components/file-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCsrfToken } from "@/lib/auth-csrf-form";
import type { PickerImage } from "@/lib/media-thumb";
import { CheckIcon, ChevronDownIcon, ImageOffIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { uploadPickedImageAction } from "./actions";

const MAX_BYTES = 5 * 1024 * 1024; // the server decides (MEDIA_MAX_BYTES); this only spares a long upload
const subscribe = () => () => {};
const GRID = "grid grid-cols-3 gap-2 sm:grid-cols-4";
const FOLD = <ChevronDownIcon aria-hidden className="size-4 transition-transform group-open:rotate-180" />;
const SUMMARY = "flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 text-sm font-medium underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden";

/**
 * Picks one image of the store inside a form (C56): its own images, then the product photos, folded. Plain radio buttons under `name`, so it works by
 * keyboard and without JavaScript. With `upload` a new image is stored right away and chosen; the rest of the form keeps what was typed.
 */
// lazy: every product photo is a radio button here, loaded lazily; add a search on the server when stores hold thousands of photos.
export function ImagePicker({ id, name, label, value, images, upload = false }: { id: string; name: string; label: string; value: string; images: PickerImage[]; upload?: boolean }) {
  const csrf = useCsrfToken();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [added, setAdded] = useState<PickerImage[]>([]);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const fresh = useRef(0);
  const file = useRef<File>(null);
  const alt = useRef<HTMLInputElement>(null);

  const all = [...added.filter((a) => !images.some((i) => i.id === a.id)), ...images];
  const own = all.filter((i) => i.product === null);
  const photos = all.filter((i) => i.product !== null);

  const send = () => {
    const chosen = file.current;
    if (busy) return;
    if (!chosen) return setMessage({ error: true, text: "Pilih foto dulu." });
    if (chosen.size > MAX_BYTES) return setMessage({ error: true, text: "Ukuran gambar maksimal 5 MB." });
    const form = new FormData();
    form.set("file", chosen);
    form.set("alt", alt.current?.value ?? "");
    if (csrf) form.set("_csrf", csrf);
    setMessage(null);
    start(async () => {
      const result = await uploadPickedImageAction(form).catch(() => ({ error: "Gambar gagal diunggah. Coba lagi." }));
      if ("error" in result) return setMessage({ error: true, text: result.error });
      fresh.current = result.image.id;
      setAdded((before) => [result.image, ...before]);
      setMessage({ error: false, text: "Gambar terunggah dan dipilih." });
      file.current = null;
      if (alt.current) alt.current.value = "";
    });
  };

  const option = (image: PickerImage | null) => (
    <label key={image?.id ?? "none"} className="relative grid cursor-pointer content-start gap-1 rounded-md has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed">
      <input
        type="radio"
        name={name}
        value={image?.id ?? ""}
        defaultChecked={value === String(image?.id ?? "")}
        className="peer sr-only"
        ref={(el) => {
          // The image just uploaded is the one the seller wants; every other choice stays the browser's own.
          if (!el || !image || fresh.current !== image.id) return;
          fresh.current = 0;
          el.checked = true;
          queueMicrotask(() => el.dispatchEvent(new Event("input", { bubbles: true }))); // for the save bar
        }}
      />
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- our own media route at the smallest stored width
        <img src={image.src} alt="" width={160} height={120} loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-md border-2 border-transparent bg-muted object-cover peer-checked:border-primary" />
      ) : (
        <span aria-hidden className="grid aspect-[4/3] w-full place-items-center rounded-md border-2 border-transparent bg-muted text-muted-foreground peer-checked:border-primary"><ImageOffIcon className="size-5" /></span>
      )}
      <CheckIcon aria-hidden className="absolute top-1.5 right-1.5 hidden size-5 rounded-full bg-primary p-0.5 text-primary-foreground peer-checked:block" />
      <span className="line-clamp-2 text-xs wrap-anywhere">{image?.label ?? "Tanpa gambar"}</span>
    </label>
  );

  return (
    <fieldset id={id} className="grid min-w-0 gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className={GRID}>{[null, ...own].map(option)}</div>
      {photos.length > 0 && (
        <details className="group" open={photos.some((p) => String(p.id) === value)}>
          <summary className={SUMMARY}>Foto produk ({photos.length}){FOLD}</summary>
          <div className={`${GRID} max-h-80 overflow-y-auto p-1`}>{photos.map(option)}</div>
        </details>
      )}
      {upload && !hydrated && <Link href="/seller/media" className={SUMMARY}>Unggah gambar baru</Link>}
      {upload && hydrated && (
        <details className="group">
          <summary className={SUMMARY}>Unggah gambar baru{FOLD}</summary>
          <div
            className="grid gap-3 pt-2 sm:grid-cols-2"
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement) || e.target.type === "file") return;
              e.preventDefault(); // Enter would save the form around this one
              send();
            }}
          >
            <div className="min-w-0" onChange={(e) => { if (e.target instanceof HTMLInputElement) file.current = e.target.files?.[0] ?? null; }}>
              {/* An empty `form` keeps the file out of the form around this one. */}
              <FileField key={added.length} form="" name="file" label="Gambar baru" hint="JPG, PNG, atau WebP, maks. 5 MB." />
            </div>
            <div className="grid min-w-0 content-start gap-2">
              <Label htmlFor={`${id}-alt`}>Teks alternatif</Label>
              <Input ref={alt} id={`${id}-alt`} maxLength={300} placeholder="Apa yang terlihat di gambar" />
            </div>
            <div><Button type="button" variant="outline" onClick={send} disabled={busy} aria-busy={busy || undefined}>{busy ? "Mengunggah…" : "Unggah gambar"}</Button></div>
          </div>
        </details>
      )}
      <p aria-live="polite" className={message ? (message.error ? "text-sm text-destructive" : "text-sm text-muted-foreground") : "sr-only"}>{message?.text}</p>
    </fieldset>
  );
}
