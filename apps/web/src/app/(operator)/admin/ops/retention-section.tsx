import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { NoticeMessage } from "@/components/notice-message";
import { keepPanelClass, PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { userError } from "@/lib/errors";
import { angka, tanggal } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { retentionPreview, type RetentionRow, type SettableRetentionClass, type ShownRetentionClass } from "@bukalaris/db";
import Link from "next/link";
import { setRetentionAction } from "./actions";

/** `gone`: what the purge does to a row that is too old. `policy`: the privacy policy says of this data that it is not deleted by itself. */
const CLASS: Record<ShownRetentionClass, { name: string; holds: string; gone?: "blank"; policy?: boolean; fixed?: string }> = {
  signal_event: { name: "Event iklan", holds: "Kunjungan produk, keranjang, dan pembelian yang dikirim ke Meta, TikTok, atau Google. Dipakai juga di statistik toko." },
  system_log: { name: "Log sistem", holds: "Error dan kejadian teknis di halaman Log.", policy: true },
  job: { name: "Job selesai", holds: "Catatan pekerjaan latar belakang yang sudah beres." },
  job_dead: { name: "Job gagal permanen", holds: "Pekerjaan yang berhenti dicoba. Setelah dihapus tidak bisa dijalankan ulang." },
  issue_report: { name: "Laporan masalah", holds: "Isi, konteks, dan catatan penyelesaian laporan tim. Berlaku juga untuk laporan yang belum selesai.", gone: "blank" },
  affiliate_click: { name: "Klik afiliasi", holds: "Klik ke tautan afiliasi. Komisi yang sudah tercatat tetap ada, tapi tidak lagi terhitung per tautan.", policy: true },
  payment_callback: { name: "Isi callback pembayaran", holds: "Pesan mentah dari penyedia pembayaran pesanan. Sidik dan bentuk pesannya tetap ada.", gone: "blank" },
  payment_proof: { name: "Foto bukti transfer", holds: "Dihitung sejak pesanan ditutup.", fixed: "Tertulis di kebijakan privasi" },
  transfer_claim_sender: { name: "Nama pengirim transfer langganan", holds: "Dihitung sejak kabar transfer dijawab.", fixed: "Mengikuti foto bukti transfer" },
  audit_log: { name: "Riwayat audit", holds: "Siapa melakukan apa di konsol dan toko.", fixed: "Belum bisa diatur" },
  access_event: { name: "Riwayat akses data pribadi", holds: "Siapa membuka data pribadi dan untuk apa.", fixed: "Belum bisa diatur" },
};
const PAGE = "/admin/ops";
const panelOf = (c: string) => `simpan-${c}`;
const period = (days: number | null) => (days === null ? "Tidak dihapus" : `${angka(days)} hari`);

/** T-208: how long each kind of data is kept. No period is suggested: which one is right is the owner's decision (Q-11). */
export function RetentionSection({ rows, panel }: { rows: RetentionRow[]; panel?: unknown }) {
  return (
    <ConsoleSection id="retention" title="Masa simpan data" description="Data yang lebih tua dari masa simpannya dihapus permanen sekali sehari. Tanpa masa simpan, tidak ada yang dihapus.">
      <Table cards data-testid="retention">
        <caption className="sr-only">Masa simpan tiap jenis data</caption>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[45%]">Data</TableHead>
            <TableHead>Masa simpan</TableHead>
            <TableHead>Terakhir diubah</TableHead>
            <TableHead><span className="sr-only">Tindakan</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const c = CLASS[r.dataClass];
            const last = r.last ? <><time dateTime={r.last.at.toISOString()}>{tanggal(r.last.at)}</time><span className="block text-xs text-muted-foreground">{r.last.by ?? "Bawaan sistem"}{r.last.by && `: ${r.last.reason}`}</span></> : "Belum pernah";
            return (
              <TableRow key={r.dataClass} current={panel === panelOf(r.dataClass)} data-testid={`retention-${r.dataClass}`}>
                <TableCell place="name" className="align-top whitespace-normal"><span className="block font-medium">{c.name}</span><span className="block text-xs text-muted-foreground text-pretty">{c.holds}</span></TableCell>
                <TableCell place="state" className="align-top whitespace-normal [overflow-wrap:anywhere]">
                  {period(r.days)}
                  {c.fixed && <span className="block text-xs text-muted-foreground">{c.fixed}</span>}
                  {/* The phone row has one place for the date and the button. */}
                  {r.last && <span className="mt-1 block text-xs text-muted-foreground sm:hidden">Diubah {last}</span>}
                </TableCell>
                <TableCell className="align-top whitespace-normal [overflow-wrap:anywhere]">{last}</TableCell>
                <TableCell place="step" className="text-right align-top whitespace-normal">{r.settable && <Link href={`${PAGE}?panel=${panelOf(r.dataClass)}`} scroll={false} aria-label={`Atur masa simpan ${c.name}`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>Atur</Link>}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </ConsoleSection>
  );
}

/** First the number of days, then what that would delete with the reason: the count belongs to one number, so changing the number starts over. */
export async function RetentionPanel({ op, rows, panel, asked }: { op: Parameters<typeof retentionPreview>[0]; rows: RetentionRow[]; panel: unknown; asked: unknown }) {
  const r = rows.find((x) => x.settable && panelOf(x.dataClass) === panel);
  if (!r) return null;
  const c = CLASS[r.dataClass];
  const typed = typeof asked === "string" && asked.trim() ? asked.trim() : null;
  const days = Number(typed);
  let refused: string | undefined;
  let found: Awaited<ReturnType<typeof retentionPreview>> = null;
  if (typed) try {
    found = await retentionPreview(op, { dataClass: r.dataClass as SettableRetentionClass, days });
  } catch (err) {
    refused = userError(err);
  }
  const blank = c.gone === "blank";
  const verb = blank ? "dikosongkan" : "dihapus";
  return (
    <SidePanel name={panelOf(r.dataClass)} title={`Masa simpan: ${c.name}`} description={c.holds}>
      {typed && !refused ? (
        <KeepForm action={setRetentionAction} className={keepPanelClass} aria-label={`Masa simpan ${c.name}`}>
          <PanelBody>
            <input type="hidden" name="dataClass" value={r.dataClass} />
            <input type="hidden" name="days" value={days} />
            <Facts items={[
              ["Sekarang", period(r.days)],
              ["Menjadi", <span key="to">{period(days)} <Link href={`${PAGE}?panel=${panelOf(r.dataClass)}`} scroll={false} className={`${inlineLinkClass} ml-2`}>Ganti</Link></span>],
              [`Yang ${verb} di penghapusan berikutnya`, <span key="n" data-testid="retention-count">{found === null ? "Tidak terhitung, datanya terlalu banyak untuk dihitung cepat" : found.more ? `Lebih dari ${angka(found.rows)} baris, bertahap tiap hari` : found.rows === 0 ? "Belum ada" : `Paling banyak ${angka(found.rows)} baris`}</span>],
            ]} />
            <NoticeMessage tone="warning">Baris yang lebih tua dari {angka(days)} hari {verb} permanen, dan ini berulang tiap hari. Tidak bisa dikembalikan dari konsol.</NoticeMessage>
            {c.policy && <p className="text-muted-foreground text-pretty">Kebijakan privasi masih menulis bahwa data ini belum dihapus otomatis. Halaman itu perlu ikut diubah.</p>}
            <Reason id="retention-reason" />
          </PanelBody>
          <PanelFooter>
            <ConfirmSubmit variant="destructive" title={`Simpan ${c.name} hanya ${angka(days)} hari?`} message={`Baris yang lebih tua dari ${angka(days)} hari ${verb} permanen, mulai penghapusan berikutnya dan seterusnya tiap hari.`}>Simpan masa simpan</ConfirmSubmit>
          </PanelFooter>
        </KeepForm>
      ) : (
        <div className={panelFormClass}>
          <PanelBody>
            {refused && <NoticeMessage tone="error">{refused}</NoticeMessage>}
            <Facts items={[["Sekarang", period(r.days)]]} />
            <form action={PAGE} method="get" aria-label="Jumlah hari" className="grid gap-3">
              <input type="hidden" name="panel" value={panelOf(r.dataClass)} />
              <div className="grid gap-1.5">
                <Label htmlFor="retention-days">Simpan berapa hari</Label>
                <Input id="retention-days" name="hari" type="number" inputMode="numeric" step={1} min={r.minimum?.days ?? 1} max={36500} required defaultValue={typed ?? r.days ?? ""} aria-describedby={r.minimum ? "retention-min" : undefined} />
                {r.minimum && <p id="retention-min" className="text-xs text-muted-foreground text-pretty">Paling pendek {angka(r.minimum.days)} hari. {r.minimum.why}</p>}
              </div>
              <Button type="submit" className="justify-self-start">Lanjut</Button>
              <p className="text-xs text-muted-foreground">Belum ada yang disimpan. Jumlah baris yang kena tampil dulu.</p>
            </form>
            {r.days !== null && (
              <KeepForm action={setRetentionAction} aria-label="Berhenti menghapus" className="grid gap-3 border-t pt-5">
                <input type="hidden" name="dataClass" value={r.dataClass} />
                <p className="font-medium">Berhenti menghapus</p>
                <Reason id="retention-stop" />
                <SubmitButton variant="outline" className="justify-self-start" pendingText="Menyimpan…">Jangan hapus lagi</SubmitButton>
              </KeepForm>
            )}
          </PanelBody>
        </div>
      )}
    </SidePanel>
  );
}

const Reason = ({ id }: { id: string }) => (
  <div className="grid gap-1.5">
    <Label htmlFor={id}>Alasan</Label>
    <Input id={id} name="reason" required minLength={3} maxLength={400} autoComplete="off" placeholder="Tercatat di audit" />
  </div>
);
