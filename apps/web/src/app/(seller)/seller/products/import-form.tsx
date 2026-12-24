"use client";

import { FileField } from "@/components/file-field";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { rupiah } from "@/lib/format";
import { useActionState, useState } from "react";
import { importProductsAction, type ImportState } from "./batch-actions";

/** Choose a file, see what it would create with the problems of each row, then save everything as drafts. */
export function ImportForm({ maxRows, maxBytes, template }: { maxRows: number; maxBytes: number; template: string }) {
  const [state, action] = useActionState<ImportState, FormData>(importProductsAction, {});
  const [dropped, setDropped] = useState<ImportState>(); // the answer the seller turned away from, to choose another file
  const preview = state === dropped ? undefined : state.preview;
  const error = state === dropped ? undefined : state.error;
  const bad = preview?.rows.filter((r) => r.errors.length).length ?? 0;
  return (
    <form action={action} className={panelFormClass}>
      <CsrfField />
      <PanelBody>
        {error && <NoticeMessage tone="error">{error}</NoticeMessage>}
        {preview ? (
          <>
            {!bad && <input type="hidden" name="csv" value={state.csv} />}
            <NoticeMessage tone={bad ? "error" : "success"}>{bad ? `${bad} dari ${preview.rows.length} baris perlu diperbaiki. Belum ada yang disimpan.` : `${preview.products} produk, ${preview.rows.length} varian. Semua masuk sebagai draf.`}</NoticeMessage>
            {!bad && preview.existing.length > 0 && <p className="break-words text-muted-foreground">Nama ini sudah ada di tokomu dan akan jadi produk baru: {preview.existing.join(", ")}.</p>}
            <ol className="divide-y" aria-label="Isi file">
              {preview.rows.map((r) => (
                <li key={r.line} data-testid="import-row" className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] gap-x-2 py-2.5">
                  <span className="text-xs leading-5 text-muted-foreground tabular-nums"><span className="sr-only">Baris </span>{r.line}</span>
                  <span className="min-w-0 break-words"><span className="font-medium">{r.title || "Tanpa nama"}</span> <span className="text-muted-foreground">{r.variant}</span></span>
                  <span className="text-right tabular-nums">{rupiah(r.price)}<span className="block text-xs text-muted-foreground">Stok {r.stock ?? "–"}</span></span>
                  {r.errors.map((e) => <span key={e} className="col-span-2 col-start-2 break-words text-destructive">{e}</span>)}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <>
            <FileField name="file" label="File CSV" button="Pilih file" accept=".csv,text/csv" required hint={`Maksimal ${maxRows} baris dan ${maxBytes / 1024} KB. Baris dengan nama yang sama jadi varian satu produk.`} />
            <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download="contoh-produk.csv" className="inline-flex min-h-6 w-fit items-center underline underline-offset-4">Unduh contoh file</a>
          </>
        )}
      </PanelBody>
      <PanelFooter>
        {preview ? (
          <>
            {!bad && <SubmitButton>Simpan sebagai draf</SubmitButton>}
            <Button variant="outline" onClick={() => setDropped(state)}>Pilih file lain</Button>
          </>
        ) : (
          <SubmitButton pendingText="Membaca…">Periksa file</SubmitButton>
        )}
      </PanelFooter>
    </form>
  );
}
