import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { SubmitButton } from "@/components/submit-button";
import { Timeline } from "@/components/timeline";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { NOTE_MAX, type NoteSubject, type StoreNote } from "@bukalaris/db";
import { addNoteAction, deleteNoteAction } from "./note-actions";

export const noteSaved = { note: "Catatan disimpan.", note_gone: "Catatan dihapus." };

/** "Catatan toko" (T-191) on the page of an order or a customer: for colleagues only. An order also shows the notes about its customer, marked as such. */
export function StoreNotes({ about, id, notes, canAdd }: { about: NoteSubject; id: number; notes: readonly StoreNote[]; canAdd: boolean }) {
  if (!canAdd && notes.length === 0) return null;
  return (
    <ConsoleSection id="catatan" title="Catatan toko" data-testid="store-notes">
      {notes.length > 0 && (
        <Timeline
          label="Isi catatan toko"
          items={notes.map((n) => ({
            key: String(n.id),
            at: n.createdAt,
            text: <span className="whitespace-pre-line">{n.body}</span>,
            note: (
              <div className="flex flex-wrap items-center justify-between gap-x-3 text-muted-foreground">
                <span>{n.author ?? "–"}{n.subject !== about && " · Tentang pelanggan"}</span>
                {n.canDelete && (
                  <form action={deleteNoteAction.bind(null, about, id, n.id)}>
                    <CsrfField />
                    <ConfirmSubmit variant="ghost" size="xs" title="Hapus catatan ini?" message="Catatan tidak bisa dikembalikan." confirmLabel="Hapus catatan">Hapus<span className="sr-only"> catatan {n.author}</span></ConfirmSubmit>
                  </form>
                )}
              </div>
            ),
          }))}
        />
      )}
      {canAdd && (
        // A new key after each saved note, so the field is empty again.
        <KeepForm key={notes[0]?.id ?? 0} action={addNoteAction.bind(null, about, id)} aria-label="Tambah catatan toko" className="grid gap-2">
          <Textarea name="body" rows={2} required maxLength={NOTE_MAX} autoComplete="off" aria-labelledby="catatan" placeholder="Untuk tim toko, tidak dilihat pembeli" />
          <SubmitButton variant="outline" className="justify-self-start max-sm:h-11">Simpan catatan</SubmitButton>
        </KeepForm>
      )}
    </ConsoleSection>
  );
}
