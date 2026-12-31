"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { UploadIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB`);

/**
 * A native file field with an Indonesian button; the chosen files stand below it with a small picture, name and size. `label` names the field for
 * everybody, `hint` holds the limits in one line. The server decides what it takes; with `maxFiles` and `maxBytes` the form is not sent with a choice it would refuse. Without JavaScript the browser's own field shows.
 */
export function FileField({ name, label, button = "Pilih foto", accept = "image/jpeg,image/png,image/webp", multiple = false, required = false, hint, form, maxFiles = Infinity, maxBytes = Infinity }: { name: string; label: string; button?: string; accept?: string; multiple?: boolean; required?: boolean; hint?: string; /** The id of the form it belongs to, when it stands inside another one. */ form?: string; /** Said before a large upload is sent off; the server checks again. */ maxFiles?: number; maxBytes?: number }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  useEffect(() => {
    const form = input.current?.form;
    // After a refused save the form keeps its fields (`KeepForm`), the file too; whether it does is known once the event is over.
    const empty = (e: Event) => void setTimeout(() => { if (!e.defaultPrevented) { setFiles([]); input.current?.setCustomValidity(""); } });
    form?.addEventListener("reset", empty);
    return () => form?.removeEventListener("reset", empty);
  }, []);
  const refusal = (chosen: File[]) => (chosen.length > maxFiles ? `Maksimal ${maxFiles} foto.` : chosen.some((f) => f.size > maxBytes) ? `Ukuran tiap foto maksimal ${size(maxBytes)}.` : "");
  const problem = refusal(files);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] justify-items-start gap-2 text-sm">
      <span id={id} className="font-medium">{label}</span>
      <label className={cn(buttonVariants({ variant: "outline" }), "relative max-w-full cursor-pointer max-sm:min-h-11 max-sm:w-full has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring noscript:h-auto")}>
        <input ref={input} type="file" name={name} form={form} accept={accept} multiple={multiple} required={required} aria-labelledby={`${id} ${id}button`} aria-describedby={[hint && `${id}hint`, problem && `${id}problem`].filter(Boolean).join(" ") || undefined} aria-invalid={!!problem || undefined} onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.setCustomValidity(refusal(chosen)); setFiles(chosen); }} className="sr-only noscript:not-sr-only noscript:min-w-0" />
        <UploadIcon data-icon="inline-start" aria-hidden className="noscript:hidden" />
        <span id={`${id}button`} className="noscript:hidden">{files.length ? "Ganti pilihan" : button}</span>
      </label>
      {hint && <p id={`${id}hint`} className="text-xs text-muted-foreground">{hint}</p>}
      {problem && <p id={`${id}problem`} role="alert" className="text-destructive">{problem} Pilih lagi.</p>}
      {files.length > 0 && (
        <ul aria-label="File dipilih" className="grid w-full gap-2">
          {files.map((f, i) => (
            <li key={`${i}${f.name}${f.lastModified}`} className="flex min-w-0 items-center gap-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
              <Picture file={f} />
              <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{size(f.size)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SIDE = 96;
/** Drawn on a canvas: the content policy allows no `blob:` or `data:` image. A file the browser cannot read leaves nothing; name and size stand. */
function Picture({ file }: { file: File }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    createImageBitmap(file).then(
      (image) => {
        const [w, h] = [image.width, image.height];
        const side = Math.min(w, h);
        if (!gone) canvas.current?.getContext("2d")?.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIDE, SIDE);
        image.close();
      },
      () => { if (!gone) setFailed(true); },
    );
    return () => { gone = true; };
  }, [file]);
  return failed ? null : <canvas ref={canvas} width={SIDE} height={SIDE} aria-hidden className="size-12 shrink-0 rounded-md bg-muted" />;
}
