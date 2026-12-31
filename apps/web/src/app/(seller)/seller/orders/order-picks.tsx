"use client";

import { ReadyAnswers } from "@/components/confirm-dialog";
import { BulkAction, BulkBar, useListSelection } from "@/components/list-selection";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { BanIcon, CheckIcon, FileTextIcon, PrinterIcon, TruckIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { LabelRun, type LabelFormats } from "./label-run";
import { bulkBookAction, bulkStepAction, bulkStopAction, type BulkBookState, type BulkStepState } from "./actions";
import type { BulkJob } from "./jobs";
import { CANCEL_REASONS, REJECT_REASONS } from "./reasons";

type BulkState = BulkBookState | BulkStepState;
/** What can be done with the ticked orders: how it is offered and how the answer reads. The steps are the ones of `BULK_STEPS` and `BULK_STOPS`. */
const JOBS = {
  book: { title: "Booking", about: "Resi terbit otomatis, lalu pesanan pindah ke Dikirim.", submit: "Booking sekarang", pending: "Mengantre…", form: "Booking pesanan terpilih", result: "masuk antrean booking", next: "Cek hasilnya di status pesanan sebentar lagi.", refused: "Tidak dibooking" },
  confirm: { title: "Konfirmasi", about: "Pastikan semua pembelinya jadi pesan.", submit: "Konfirmasi sekarang", pending: "Menyimpan…", form: "Konfirmasi pesanan terpilih", result: "dikonfirmasi", next: "", refused: "Tidak dikonfirmasi" },
  process: { title: "Proses", about: "Pesanan pindah ke Diproses.", submit: "Proses sekarang", pending: "Menyimpan…", form: "Proses pesanan terpilih", result: "mulai diproses", next: "", refused: "Tidak diproses" },
  reject: { title: "Tolak", about: "Stok kembali, pesanan ditutup. Tidak bisa dibuka lagi.", submit: "Tolak sekarang", pending: "Menyimpan…", form: "Tolak pesanan terpilih", result: "ditolak", next: "", refused: "Tidak ditolak" },
  cancel: { title: "Batalkan", about: "Stok kembali, pesanan ditutup. Tidak bisa dibuka lagi.", submit: "Batalkan sekarang", pending: "Menyimpan…", form: "Batalkan pesanan terpilih", result: "dibatalkan", next: "", refused: "Tidak dibatalkan" },
} as const;
type Job = keyof typeof JOBS;
/** The bar, in the order of the work; what ends an order stands last. */
const BAR = [
  { job: "confirm", title: "Konfirmasi", icon: CheckIcon },
  { job: "process", title: "Proses", icon: CheckIcon },
  { job: "book", title: "Booking", icon: TruckIcon },
  { job: "labels", title: "Label kurir", icon: FileTextIcon },
  { job: "slips", title: "Cetak slip", icon: PrinterIcon },
  { job: "reject", title: "Tolak", icon: BanIcon },
  { job: "cancel", title: "Batalkan", icon: BanIcon },
] as const satisfies readonly { job: BulkJob; title: string; icon: unknown }[];
type BulkAct = (prev: BulkState, f: FormData) => Promise<BulkState>;
/** The run took this order. */
const taken = (outcome: BulkState["results"][number]["outcome"]) => outcome !== "refused" && outcome !== "error";
const OUTCOME = { queued: "Masuk antrean", already_queued: "Sudah berjalan", done: "Berhasil", error: "Perlu dicek" } as const;
/**
 * Work on several orders at once (D-88): tick rows and a bar appears at the bottom of the screen; booking them asks for the hand-over in a side panel
 * and answers there per order. Every job (`jobsOf`, on the checkbox as `data-step`) has its own button with the number of ticked orders that can follow, and takes
 * only those. The rows are the page's own (`children`), so the list stays a server component. `toBook`: the rows of this page that need a booking; one press ticks them, and a row's own
 * `data-row-book` link opens the panel for that order alone. `handOver` holds the fields of `PickupChoice` when the store books on its own courier account.
 */
export function OrderPicks({ max, handOver, labelFormats, toBook = [], children }: { max: number; toBook?: readonly number[]; handOver?: ReactNode; labelFormats: LabelFormats; children: ReactNode }) {
  const { listProps, picks, every, setAll, keep } = useListSelection();
  /** The orders the panel was opened for: the list below may change while it stands open. */
  const [panel, setPanel] = useState<{ open: boolean; job: Job | "labels"; ids: string[] }>({ open: false, job: "book", ids: [] });
  /** The orders a run could not take: they stay ticked when the panel closes, the others are let go. */
  const failed = useRef<string[] | null>(null);
  const router = useRouter();
  const ids = picks.map((p) => p.id);
  // Four buttons at most: a choice of many kinds of order at once loses the last ones, which end an order.
  const offers = BAR.map((b) => ({ ...b, ids: picks.filter((p) => p.data.step?.split(" ").includes(b.job)).map((p) => p.id) })).filter((b) => b.ids.length > 0).slice(0, 4);
  const job = panel.job === "labels" ? { title: "Label kurir", about: "Satu PDF per paket, langsung dari akun Mengantar toko." } : JOBS[panel.job];
  const close = () => setPanel((p) => ({ ...p, open: false }));
  const answered = (results: BulkState["results"]) => { if (results.length) failed.current = results.filter((r) => !taken(r.outcome)).map((r) => String(r.orderId)); };
  return (
    <div
      {...listProps}
      onClickCapture={(e) => {
        const target = e.target as Element;
        const bookId = target.closest<HTMLElement>("[data-row-book]")?.dataset.rowBook;
        const labelId = target.closest<HTMLElement>("[data-row-label]")?.dataset.rowLabel;
        if ((!bookId && !labelId) || e.metaKey || e.ctrlKey || e.shiftKey) return listProps.onClickCapture(e);
        e.preventDefault();
        e.stopPropagation(); // the link is the way without this panel
        setPanel(bookId ? { open: true, job: "book", ids: [bookId] } : { open: true, job: "labels", ids: [labelId!] });
      }}
      className="[&_tr[data-href]]:hover:bg-accent/70"
    >
      {toBook.length > 0 && <Button variant="outline" className="mb-3 noscript:hidden max-sm:h-11 max-sm:w-full" onClick={() => keep(toBook.slice(0, max).map(String))}><CheckIcon data-icon="inline-start" aria-hidden />Pilih semua yang perlu booking</Button>}
      {children}
      <BulkBar noun="pesanan" count={ids.length} max={max} every={every} onAll={() => setAll(true)} onClear={() => setAll(false)}>
        {offers.map(({ job, title, icon: Icon, ids }, i) => (
          <BulkAction key={job} tone={job === "reject" || job === "cancel" ? "danger" : i === 0 ? "primary" : "default"} disabled={ids.length > max} onClick={() => (job === "slips" ? router.push(`/seller/orders/print?ids=${ids.join(",")}`) : setPanel({ open: true, job, ids }))}>
            <Icon data-icon="inline-start" aria-hidden /> {title} ({ids.length})
          </BulkAction>
        ))}
      </BulkBar>
      <Sheet
        open={panel.open}
        onOpenChange={(open) => setPanel((p) => ({ ...p, open }))}
        onOpenChangeComplete={(open) => {
          if (open) return;
          if (failed.current) keep([...ids.filter((id) => !panel.ids.includes(id)), ...failed.current]);
          failed.current = null;
          router.refresh();
        }}
      >
        <SheetContent showCloseButton={false} className="gap-0">
          <header className="flex items-start gap-3 border-b px-5 py-4">
            <div className="grid flex-1 gap-1">
              <SheetTitle className="text-lg font-semibold">{job.title} {panel.ids.length} pesanan</SheetTitle>
              <SheetDescription>{job.about}</SheetDescription>
            </div>
            <SheetClose render={<Button variant="ghost" size="icon" className="-mr-2 shrink-0 max-sm:size-11" />}><XIcon aria-hidden /><span className="sr-only">Tutup</span></SheetClose>
          </header>
          {panel.job === "labels"
            ? <LabelRun ids={panel.ids} formats={labelFormats} onDone={close} />
            : panel.job === "book"
            ? <BulkForm key="book" job="book" ids={panel.ids} action={bulkBookAction as BulkAct} onAnswer={answered} onDone={close}>{handOver}</BulkForm>
            : panel.job === "reject" || panel.job === "cancel"
            ? <BulkForm key={panel.job} job={panel.job} ids={panel.ids} action={bulkStopAction as BulkAct} onAnswer={answered} onDone={close}><input type="hidden" name="step" value={panel.job} /><StopReason choices={panel.job === "reject" ? REJECT_REASONS : CANCEL_REASONS} /></BulkForm>
            : <BulkForm key={panel.job} job={panel.job} ids={panel.ids} action={bulkStepAction as BulkAct} onAnswer={answered} onDone={close}><input type="hidden" name="step" value={panel.job} /></BulkForm>}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** One reason for all of them, kept in the history of each order. */
function StopReason({ choices }: { choices: readonly string[] }) {
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="grid gap-2">
      <Label htmlFor="bulk-reason">Alasan untuk semuanya</Label>
      <ReadyAnswers choices={choices} field={field} />
      <Textarea ref={field} id="bulk-reason" name="reason" rows={3} required minLength={5} maxLength={500} placeholder="Tercatat di riwayat pesanan" />
    </div>
  );
}

/** `children` are the job's own fields; they give way to the result of every order. */
function BulkForm({ job, ids, action: act, onAnswer, onDone, children }: { job: Job; ids: string[]; action: BulkAct; onAnswer: (results: BulkState["results"]) => void; onDone: () => void; children?: ReactNode }) {
  const [state, action] = useActionState(async (prev: BulkState, f: FormData) => {
    const next = await act(prev, f);
    onAnswer(next.results);
    return next;
  }, { results: [] });
  const sending = useRef(false);
  useEffect(() => { sending.current = false; }, [state]);
  const text = JOBS[job];
  const good = state.results.filter((r) => taken(r.outcome)).length;
  const failedCount = state.results.length - good;
  const done = state.results.length > 0;
  const shownResults = [...state.results].sort((a, b) => Number(taken(a.outcome)) - Number(taken(b.outcome)));
  return (
    <form
      action={action}
      className={panelFormClass}
      aria-label={text.form}
      onSubmit={() => { sending.current = true; }}
      onReset={(e) => { if (sending.current) e.preventDefault(); }} // as in KeepForm: a refused run keeps the reason and the hand-over
    >
      <CsrfField />
      {ids.map((id) => <input key={id} type="hidden" name="orderId" value={id} />)}
      <PanelBody>
        {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
        {done ? (
          <>
            <NoticeMessage tone={good === state.results.length ? "success" : good > 0 ? "warning" : "error"}>
              {good === state.results.length
                ? `${good} dari ${state.results.length} pesanan ${text.result}.${text.next ? ` ${text.next}` : ""}`
                : good > 0
                  ? `${good} dari ${state.results.length} pesanan ${text.result}. ${failedCount} lainnya tetap terpilih setelah ditutup; cek alasannya di bawah.${text.next ? ` ${text.next}` : ""}`
                  : `0 dari ${state.results.length} pesanan ${text.result}. Semuanya tetap terpilih setelah ditutup; cek alasannya di bawah.`}
            </NoticeMessage>
            <ul className="divide-y" aria-label="Hasil per pesanan" data-testid="bulk-results">
              {shownResults.map((r) => (
                <li key={r.orderId} className="grid gap-0.5 py-3">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <Link href={`/seller/orders/${r.orderId}`} className="font-medium tabular-nums underline underline-offset-4">#{r.orderId}</Link>
                    <span className={taken(r.outcome) ? "font-medium text-success" : "font-medium text-destructive"}>{r.outcome === "refused" ? text.refused : OUTCOME[r.outcome]}</span>
                  </span>
                  <span className="break-words text-muted-foreground">{r.message}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          children
        )}
      </PanelBody>
      <PanelFooter>
        {done ? <Button type="button" onClick={onDone} className="max-sm:h-11 max-sm:w-full">Selesai</Button> : <SubmitButton variant={job === "reject" || job === "cancel" ? "destructive" : "default"} pendingText={text.pending} className="max-sm:h-11 max-sm:w-full">{text.submit}</SubmitButton>}
      </PanelFooter>
    </form>
  );
}
