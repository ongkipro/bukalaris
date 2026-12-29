"use client";

import { FileField } from "@/components/file-field";
import { NoticeMessage } from "@/components/notice-message";
import { Button } from "@/components/ui/button";
import { useCsrfToken } from "@/lib/auth-csrf-form";
import { PHOTO_HINT, photoToSend } from "@/lib/shrink-photo";
import { useEffect, useRef, useState } from "react";
import { uploadPhotoAction } from "./media-actions";

/** The form these fields belong to stands outside the product's own form (`ProductPhotoForm`), because a form cannot hold another one. */
const FORM = "unggah-foto";

/**
 * Photos are uploaded as soon as they are chosen, one request each, so a refused one costs none of the others (P-05). Without JavaScript the same field and
 * its button send a plain form.
 */
export function PhotoUpload({ productId, left }: { productId: number; /** How many more this product may have. */ left: number }) {
  const csrf = useCsrfToken();
  const box = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState("");
  const [refused, setRefused] = useState<{ name: string; reason: string }[]>([]);
  // Refs, not state: a file chosen while the page becomes interactive comes twice in one moment, from the effect below and from the change event.
  const seen = useRef(new WeakSet<File>());
  const busy = useRef(false);
  const send = async (chosen: File[]) => {
    const files = chosen.filter((f) => !seen.current.has(f));
    if (!files.length) return;
    files.forEach((f) => seen.current.add(f));
    if (busy.current) {
      setRefused((r) => [...r, ...files.map((f) => ({ name: f.name, reason: "Tunggu unggahan sebelumnya selesai, lalu pilih lagi." }))]);
      return;
    }
    busy.current = true;
    const failed: typeof refused = files.slice(left).map((f) => ({ name: f.name, reason: "Batas jumlah foto tercapai." }));
    setRefused([]);
    const taken = files.slice(0, left);
    for (const [i, file] of taken.entries()) {
      setProgress(`Mengunggah ${i + 1} dari ${taken.length}…`);
      const photo = await photoToSend(file);
      if (photo.error !== undefined) {
        failed.push({ name: file.name, reason: photo.error });
        continue;
      }
      const form = new FormData();
      if (csrf) form.set("_csrf", csrf);
      form.set("file", photo.file);
      const { error } = await uploadPhotoAction(productId, form).catch(() => ({ error: "Belum terunggah. Coba lagi." }));
      if (error) failed.push({ name: file.name, reason: error });
    }
    setRefused((r) => [...failed, ...r]); // with what was chosen meanwhile
    setProgress("");
    busy.current = false;
    (document.getElementById(FORM) as HTMLFormElement | null)?.reset(); // empties the field
  };
  const latest = useRef(send);
  useEffect(() => { latest.current = send; });
  useEffect(() => { void latest.current([...(box.current?.querySelector("input")?.files ?? [])]); }, []); // chosen before the scripts were ready
  return (
    <div ref={box} className="grid gap-3" onChange={(e) => { if (e.target instanceof HTMLInputElement && e.target.type === "file") void send([...(e.target.files ?? [])]); }}>
      <FileField name="file" form={FORM} label="Tambah foto" multiple hint={`${PHOTO_HINT} Bisa ${left} foto lagi.`} />
      <Button type="submit" form={FORM} variant="outline" className="hidden justify-self-start noscript:inline-flex">Unggah foto</Button>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">{progress}</p>
      {refused.length > 0 && (
        <NoticeMessage tone="error">
          {refused.map((r, i) => <span key={i} className="block [overflow-wrap:anywhere]">{r.name}: {r.reason}</span>)}
        </NoticeMessage>
      )}
    </div>
  );
}
