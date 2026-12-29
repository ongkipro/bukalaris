import { EmptyState } from "@/components/empty-state";
import { KeepForm } from "@/components/keep-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { tanggal } from "@/lib/format";
import { consoleNotices, NOTICES_OVER_SHOWN, type ConsoleNotice } from "@bukalaris/db";
import { AccessDenied } from "../access-denied";
import { keepPanelClass } from "../cases/open-case-panel";
import { createNoticeAction, endNoticeAction } from "./actions";
import { NoticeFields } from "./notice-fields";

export const metadata = { title: "Pengumuman" };

/** What became of the mails: they start with the notice, and stop with it. */
const mailText = ({ state, mail }: ConsoleNotice) => {
  if (!mail) return null;
  if (state === "scheduled") return "Juga lewat email, saat mulai";
  if (state === "over" && mail.queued === 0) return "Email tidak dikirim";
  const count = `Email masuk antrean kirim: ${mail.queued.toLocaleString("id-ID")} pemilik toko`;
  return mail.done ? count : state === "over" ? `${count}, sisanya batal` : `${count}, masih berjalan`;
};

const STATE = { running: ["Berjalan", "success"], scheduled: ["Terjadwal", "default"], over: ["Selesai", "outline"] } as const;

export default async function NoticesPage({ searchParams }: PageProps<"/admin/notices">) {
  const g = await consoleGate("/admin/notices", "settings.manage");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const notices = await consoleNotices(g.op);
  const { error, saved } = await searchParams;
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Pengumuman"
        action={
          <SidePanel name="baru" title="Pengumuman baru" trigger="Buat pengumuman" description="Tampil di Seller Admin semua toko.">
            <KeepForm action={createNoticeAction} className={keepPanelClass} aria-label="Pengumuman baru">
              <PanelBody><NoticeFields /></PanelBody>
              <PanelFooter><ConfirmSubmit title="Terbitkan ke semua toko?" message="Tampil sesuai waktu mulai, atau sekarang bila dikosongkan. Isinya tidak bisa diubah lagi, dan email yang sudah terkirim tidak bisa ditarik.">Terbitkan</ConfirmSubmit></PanelFooter>
            </KeepForm>
          </SidePanel>
        }
      />
      <Notice error={error} saved={saved} savedText={saved === "ended" ? "Pengumuman diakhiri." : "Pengumuman diterbitkan."} />
      <div id="daftar" className="min-w-0 scroll-mt-24">
        {notices.length === 0 ? (
          <EmptyState title="Belum ada pengumuman" />
        ) : (
          <Table stickyHeader cards aria-label="Pengumuman">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[70%]">Pengumuman</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Tindakan</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {notices.map((n) => (
                <TableRow key={n.id} data-testid="notice-row">
                  <TableCell place="name" className="whitespace-normal [overflow-wrap:anywhere]">
                    <details>
                      <summary className="min-h-6 cursor-pointer font-medium max-sm:min-h-11">{n.title}</summary>
                      <p className="max-w-prose pt-1 whitespace-pre-line text-muted-foreground">{n.body}</p>
                    </details>
                    <p className="text-xs text-muted-foreground tabular-nums">{n.until <= n.startsAt ? "Dibatalkan sebelum mulai" : <>{tanggal(n.startsAt)} sampai {tanggal(n.until)}</>}</p>
                    {n.mail && <p className="text-xs text-muted-foreground tabular-nums">{mailText(n)}</p>}
                  </TableCell>
                  <TableCell place="state">
                    <StatusBadge label={STATE[n.state][0]} tone={STATE[n.state][1]} />
                    {n.tone === "warning" && <span className="ml-2 text-xs text-muted-foreground">Peringatan</span>}
                  </TableCell>
                  <TableCell place="step" className="text-right">
                    {n.state !== "over" && (
                      <form action={endNoticeAction}>
                        <CsrfField />
                        <input type="hidden" name="id" value={n.id} />
                        <ConfirmSubmit variant="outline" size="sm" className="max-sm:h-11" title="Akhiri pengumuman ini?" message={`"${n.title}" tidak tampil lagi ke penjual.${n.mail && !n.mail.done ? " Email yang belum masuk antrean tidak dikirim." : ""}`}>Akhiri</ConfirmSubmit>
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {notices.filter((n) => n.state === "over").length === NOTICES_OVER_SHOWN && <p className="mt-3 text-xs text-muted-foreground">Yang sudah selesai: {NOTICES_OVER_SHOWN} terakhir.</p>}
      </div>
    </section>
  );
}
