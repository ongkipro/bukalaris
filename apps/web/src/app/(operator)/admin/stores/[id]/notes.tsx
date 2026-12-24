import { ConsoleSection, Nothing } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { KeepForm } from "@/components/keep-form";
import { SubmitButton } from "@/components/submit-button";
import { Timeline } from "@/components/timeline";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { angka } from "@/lib/format";
import type { ConsoleStorePanel } from "@bukalaris/db";
import { addStoreNoteAction } from "../actions";

/** What the team keeps about a store for itself (T-199): added, never changed, never shown to the seller. */
export function StoreNotes({ storeId, notes, canWrite }: { storeId: number; notes: ConsoleStorePanel["notes"]; canWrite: boolean }) {
  const total = notes.state === "ok" ? notes.data.total : 0;
  return (
    <ConsoleSection id="catatan" title="Catatan tim" description={total > 0 ? `${angka(total)} catatan · Hanya untuk tim. Penjual tidak melihatnya.` : "Hanya untuk tim. Penjual tidak melihatnya."} data-testid="store-notes">
      {canWrite && (
        // A new key after each saved note, so the field is empty again and the same note is not saved twice.
        <KeepForm key={notes.state === "ok" ? (notes.data.notes[0]?.id ?? 0) : 0} action={addStoreNoteAction.bind(null, storeId)} className="grid gap-2">
          <Label htmlFor="note-body">Tambah catatan</Label>
          <Textarea id="note-body" name="body" required maxLength={2000} rows={2} aria-describedby="note-help" />
          <p id="note-help" className="text-xs text-muted-foreground">Tidak bisa diubah. Kontak, tautan dan nomor panjang dibuang saat disimpan, termasuk tanggal seperti 28-12-2026 dan jumlah mulai Rp 1.000.000. Tulis 28/12/2026 atau Rp 1,25 juta.</p>
          <div><SubmitButton size="sm" variant="outline" className="max-sm:h-11" pendingText="Menyimpan…">Simpan catatan</SubmitButton></div>
        </KeepForm>
      )}
      {notes.state !== "ok" ? <EmptyState kind="failed" /> : notes.data.notes.length === 0 ? <Nothing>Belum ada catatan.</Nothing> : (
        <Timeline label="Catatan tim" items={notes.data.notes.map((n) => ({ key: String(n.id), at: n.createdAt, text: n.body, note: <span className="text-xs text-muted-foreground">{n.author}</span> }))} />
      )}
      {notes.state === "ok" && notes.data.total > notes.data.notes.length && <p className="text-xs text-muted-foreground">{angka(notes.data.notes.length)} catatan terbaru dari {angka(notes.data.total)}.</p>}
    </ConsoleSection>
  );
}
