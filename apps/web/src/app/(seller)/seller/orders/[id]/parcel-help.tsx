"use client";

import { SubmitButton } from "@/components/submit-button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { rupiah, tanggal } from "@/lib/format";
import { useActionState } from "react";
import { parcelHelpAction, type ParcelHelpState } from "./actions";

const file = "inline-flex min-h-6 items-center underline underline-offset-4";

/** The courier's tickets and proof of delivery of this parcel, read from the store's own account when asked for and kept nowhere. Stands in the row of shipment actions; the answer takes a line of its own. */
export function ParcelHelp({ orderId }: { orderId: number }) {
  const [state, action] = useActionState<ParcelHelpState, FormData>(parcelHelpAction.bind(null, orderId), null);
  const help = state?.help;
  return (
    <div className="contents text-sm" data-testid="parcel-help">
      <form action={action} aria-label="Tiket dan bukti antar">
        <CsrfField />
        <SubmitButton variant="outline" pendingText="Membaca…">{help ? "Baca ulang tiket dan bukti antar" : "Lihat tiket dan bukti antar"}</SubmitButton>
      </form>
      {state?.error && <p role="alert" className="basis-full text-destructive">{state.error}</p>}
      {help && (
        <div role="status" className="grid min-w-0 basis-full gap-4 pt-2">
          <section className="grid gap-1.5" aria-label="Tiket kurir" data-testid="parcel-tickets">
            <h3 className="font-medium">Tiket kurir</h3>
            {help.tickets === null ? (
              <p className="text-destructive">Tiket tidak bisa dibaca. {help.problem}</p>
            ) : help.tickets.length === 0 ? (
              <p className="text-muted-foreground">Tidak ada tiket dalam 6 bulan terakhir. Tiket yang sudah diarsipkan tidak ikut terbaca.</p>
            ) : (
              <ul className="divide-y">
                {help.tickets.map((t) => (
                  <li key={t.id} className="grid gap-1 py-3">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium break-words">{t.subject}</span>
                      <span>{t.status}</span>
                    </span>
                    <span className="break-words text-muted-foreground">
                      <span className="font-mono">{t.id}</span>
                      {t.updatedAt && <> · {tanggal(t.updatedAt)}</>}
                      {t.claim && <> · Klaim {t.claimAmountIdr !== null && `${rupiah(t.claimAmountIdr)} `}{t.claim.toLowerCase()}</>}
                    </span>
                    {t.messages.length > 0 && (
                      <details>
                        <summary className="w-fit cursor-pointer py-1 font-medium underline-offset-4 hover:underline">{t.messages.length} pesan</summary>
                        <ol className="grid gap-3 pt-2">
                          {t.messages.map((m, i) => (
                            <li key={i} className="grid gap-0.5">
                              <span className="text-muted-foreground">{m.from}{m.at && <> · {tanggal(m.at)}</>}</span>
                              <span className="break-words">{m.text}</span>
                              {m.files.map((url, n) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className={`${file} w-fit`}>Lampiran {n + 1}</a>)}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="grid gap-1.5" aria-label="Bukti antar" data-testid="parcel-proof">
            <h3 className="font-medium">Bukti antar</h3>
            {help.proofs === null ? (
              <p className="text-destructive">Bukti antar tidak bisa dibaca. {help.problem}</p>
            ) : help.proofs.length === 0 ? (
              <p className="text-muted-foreground">Kurir belum mengirim foto atau video untuk paket ini.</p>
            ) : (
              <ul className="grid gap-1">
                {help.proofs.map((p, i) => (
                  <li key={`${p.url}${i}`} className="flex flex-wrap items-center gap-x-2">
                    <a href={p.url} target="_blank" rel="noopener noreferrer" className={file}>{p.video ? "Video" : "Foto"} {i + 1}</a>
                    {p.at && <span className="text-muted-foreground">{tanggal(p.at)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
