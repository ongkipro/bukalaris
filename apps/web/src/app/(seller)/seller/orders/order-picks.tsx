"use client";

import { BulkAction, BulkBar, useListSelection } from "@/components/list-selection";
import { NoticeMessage } from "@/components/notice-message";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { CsrfField } from "@/lib/auth-csrf-form";
import { CheckIcon, FileTextIcon, PrinterIcon, TruckIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, type ReactNode } from "react";
import { LabelRun, type LabelFormats } from "./label-run";
import { bulkBookAction, bulkStepAction, type BulkBookState, type BulkStepState } from "./actions";

type BulkState = BulkBookState | BulkStepState;
/** What can be done with the ticked orders: how it is offered and how the answer reads. The steps are the ones of `BULK_STEPS`. */
const JOBS = {
  book: { title: "Booking", about: "Resi terbit otomatis, lalu pesanan pindah ke Dikirim.", submit: "Booking sekarang", pending: "Mengantre…", form: "Booking pesanan terpilih", result: "masuk antrean booking", next: "Cek hasilnya di status pesanan sebentar lagi.", refused: "Tidak dibooking" },
  confirm: { title: "Konfirmasi", about: "Pastikan semua pembelinya jadi pesan.", submit: "Konfirmasi sekarang", pending: "Menyimpan…", form: "Konfirmasi pesanan terpilih", result: "dikonfirmasi", next: "", refused: "Tidak dikonfirmasi" },
  process: { title: "Proses", about: "Pesanan pindah ke Diproses.", submit: "Proses sekarang", pending: "Menyimpan…", form: "Proses pesanan terpilih", result: "mulai diproses", next: "", refused: "Tidak diproses" },
} as const;
type Job = keyof typeof JOBS;
type Step = Exclude<Job, "book">;
type BulkAct = (prev: BulkState, f: FormData) => Promise<BulkState>;
/** The run took this order. */
const taken = (outcome: BulkState["results"][number]["outcome"]) => outcome !== "refused" && outcome !== "error";
const OUTCOME = { queued: "Masuk antrean", already_queued: "Sudah berjalan", done: "Berhasil", error: "Perlu dicek" } as const;
/**
 * Work on several orders at once (D-88): tick rows and a bar appears at the bottom of the screen; booking them asks for the hand-over in a side panel
 * and answers there per order. A step (confirm, process) is offered only while every ticked order has it as its next one. The rows are the page's own
 * (`children`), so the list stays a server component. `toBook`: the rows of this page that need a booking; one press ticks them, and a row's own
 * `data-row-book` link opens the panel for that order alone. `handOver` holds the fields of `PickupChoice` when the store books on its own courier account.
 */
export function OrderPicks({ max, handOver, labelFormats, toBook = [], children }: { max: number; toBook?: readonly number[]; handOver?: ReactNode; labelFormats?: LabelFormats; children: ReactNode }) {
  const { listProps, picks, every, setAll, keep } = useListSelection();
  /** The orders the panel was opened for: the list below may change while it stands open. */
  const [panel, setPanel] = useState<{ open: boolean; job: Job | "labels"; ids: string[] }>({ open: false, job: "book", ids: [] });
  /** The orders a run could not take: they stay ticked when the panel closes, the others are let go. */
  const failed = useRef<string[] | null>(null);
  const router = useRouter();
  const ids = picks.map((p) => p.id);
  const tooMany = ids.length > max;
  // A checkbox names the row's next step (`data-step`) and says when it is no parcel to book and print a slip for (`data-no-parcel`).
  const step = picks.every((p) => p.data.step === picks[0]?.data.step) ? (picks[0]?.data.step as Step | undefined) : undefined;
  const parcels = picks.some((p) => p.data.noParcel === undefined);
  const job = panel.job === "labels" ? { title: "Label kurir", about: "Satu PDF per paket, langsung dari akun Mengantar toko." } : JOBS[panel.job];
  const open = (next: Job | "labels") => setPanel({ open: true, job: next, ids });
  const close = () => setPanel((p) => ({ ...p, open: false }));
  const answered = (results: BulkState["results"]) => { if (results.length) failed.current = results.filter((r) => !taken(r.outcome)).map((r) => String(r.orderId)); };
  return (
    <div
      {...listProps}
      onClickCapture={(e) => {
        const id = (e.target as Element).closest<HTMLElement>("[data-row-book]")?.dataset.rowBook;
        if (!id || e.metaKey || e.ctrlKey || e.shiftKey) return listProps.onClickCapture(e);
        e.preventDefault();
        e.stopPropagation(); // the link is the way without this panel
        setPanel({ open: true, job: "book", ids: [id] });
      }}
      className="[&_tr[data-href]]:scroll-mt-28 [&_tr[data-href]]:scroll-mb-24 [&_tr[data-href]]:hover:bg-accent/70 [&_tr[data-href]:has(a:focus-visible)]:bg-accent"
    >
      {toBook.length > 0 && <Button variant="outline" className="mb-3 noscript:hidden max-sm:w-full" onClick={() => keep(toBook.slice(0, max).map(String))}><CheckIcon data-icon="inline-start" aria-hidden />Pilih semua yang perlu booking</Button>}
      {children}
      <BulkBar noun="pesanan" count={ids.length} max={max} every={every} onAll={() => setAll(true)} onClear={() => setAll(false)}>
        {step && <BulkAction disabled={tooMany} onClick={() => open(step)}><CheckIcon data-icon="inline-start" aria-hidden /> {JOBS[step].title}</BulkAction>}
        {parcels && (
          <>
            <BulkAction disabled={tooMany} onClick={() => open("book")}><TruckIcon data-icon="inline-start" aria-hidden /> Booking</BulkAction>
            <BulkAction disabled={tooMany} onClick={() => router.push(`/seller/orders/print?ids=${ids.join(",")}`)}><PrinterIcon data-icon="inline-start" aria-hidden /> Cetak slip</BulkAction>
            {labelFormats && <BulkAction disabled={tooMany} onClick={() => open("labels")}><FileTextIcon data-icon="inline-start" aria-hidden /> Label kurir</BulkAction>}
          </>
        )}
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
            ? labelFormats && <LabelRun ids={panel.ids} formats={labelFormats} onDone={close} />
            : panel.job === "book"
            ? <BulkForm key="book" job="book" ids={panel.ids} action={bulkBookAction as BulkAct} onAnswer={answered} onDone={close}>{handOver}</BulkForm>
            : <BulkForm key={panel.job} job={panel.job} ids={panel.ids} action={bulkStepAction as BulkAct} onAnswer={answered} onDone={close}><input type="hidden" name="step" value={panel.job} /></BulkForm>}
        </SheetContent>
      </Sheet>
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
  const text = JOBS[job];
  const good = state.results.filter((r) => taken(r.outcome)).length;
  const done = state.results.length > 0;
  return (
    <form action={action} className={panelFormClass} aria-label={text.form}>
      <CsrfField />
      {ids.map((id) => <input key={id} type="hidden" name="orderId" value={id} />)}
      <PanelBody>
        {state.error && <NoticeMessage tone="error">{state.error}</NoticeMessage>}
        {done ? (
          <>
            <NoticeMessage tone={good === state.results.length ? "success" : good > 0 ? "warning" : "error"}>
              {good} dari {state.results.length} pesanan {text.result}. {good > 0 && text.next ? text.next : good < state.results.length && "Alasannya ada di bawah."}
            </NoticeMessage>
            <ul className="divide-y" aria-label="Hasil per pesanan" data-testid="bulk-results">
              {state.results.map((r) => (
                <li key={r.orderId} className="grid gap-0.5 py-3">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <Link href={`/seller/orders/${r.orderId}`} className="font-medium tabular-nums underline underline-offset-4">#{r.orderId}</Link>
                    <span className="font-medium">{r.outcome === "refused" ? text.refused : OUTCOME[r.outcome]}</span>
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
        {done ? <Button type="button" onClick={onDone}>Selesai</Button> : <SubmitButton pendingText={text.pending}>{text.submit}</SubmitButton>}
      </PanelFooter>
    </form>
  );
}
