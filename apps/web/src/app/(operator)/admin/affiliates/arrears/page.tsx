import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { consoleGate } from "@/lib/console-gate";
import { rupiah, tanggal } from "@/lib/format";
import { affiliateFreezeState, listAffiliateArrears, type FrozenProgramme } from "@bukalaris/db";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "../../access-denied";
import { freezeProgrammeAction, setArrearsDaysAction, unfreezeProgrammeAction } from "./actions";

export const metadata = { title: "Tunggakan afiliasi" };

const SAVED: Record<string, string> = {
  frozen: "Program afiliasi toko dibekukan.",
  unfrozen: "Pembekuan program afiliasi dicabut.",
  days: "Batas tunggakan disimpan.",
};
/** Whole days since `d` (the age of the oldest payable commission). */
const ageDays = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));

function Figure({ term, children, testId }: { term: string; children: ReactNode; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="text-right font-medium tabular-nums" data-testid={testId}>{children}</dd>
    </div>
  );
}

/** When and why the open freeze was set (the operator's recorded reason; never personal data by the reason rules of the freeze). */
function FreezeNote({ freeze }: { freeze?: FrozenProgramme }) {
  if (!freeze) return null;
  return (
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="freeze-reason">
      Dibekukan sejak <time dateTime={freeze.frozenAt.toISOString()}>{tanggal(freeze.frozenAt)}</time> · {freeze.reason}
    </p>
  );
}

/** Reason plus a confirmed submit: freeze (destructive) or lift. One form per store; the server re-checks the capability and the reason. */
function FreezeForm({ storeId, storeName, frozen }: { storeId: number; storeName: string; frozen: boolean }) {
  const id = `alasan-${frozen ? "cabut" : "beku"}-${storeId}`;
  return (
    <form
      action={(frozen ? unfreezeProgrammeAction : freezeProgrammeAction).bind(null, storeId)}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
      aria-label={`${frozen ? "Cabut pembekuan" : "Bekukan program"} ${storeName}`}
    >
      <CsrfField />
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{frozen ? "Alasan pencabutan" : "Alasan pembekuan"}</Label>
        <Input id={id} name="reason" required minLength={5} maxLength={300} />
      </div>
      <ConfirmSubmit
        variant={frozen ? "outline" : "destructive"}
        message={frozen ? `Cabut pembekuan program afiliasi ${storeName}? Toko ini bisa menerima anggota dan atribusi baru lagi.` : `Bekukan program afiliasi ${storeName}? Tidak ada anggota atau atribusi baru sampai dicabut; kewajiban yang sudah ada tetap harus dibayar.`}
      >
        {frozen ? "Cabut pembekuan" : "Bekukan program"}
      </ConfirmSubmit>
    </form>
  );
}

export default async function AffiliateArrearsPage({ searchParams }: PageProps<"/admin/affiliates/arrears">) {
  const g = await consoleGate("/admin/affiliates/arrears");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved } = await searchParams;
  const [rows, state] = await Promise.all([listAffiliateArrears(g.op), affiliateFreezeState(g.op)]);
  const canFreeze = g.caps.includes("affiliate.programme.freeze");
  const canPolicy = g.caps.includes("affiliate.policy.manage");
  const canStores = g.caps.includes("tenants.read");
  const queued = new Set(rows.map((r) => r.storeId));
  const frozenOnly = state.frozen.filter((f) => !queued.has(f.storeId));
  const freezeOf = new Map(state.frozen.map((f) => [f.storeId, f]));
  const storeLink = (id: number, name: string) => (canStores ? <Link href={`/admin/stores/${id}`} className="font-semibold underline underline-offset-4">{name}</Link> : <span className="font-semibold">{name}</span>);
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Tunggakan afiliasi"
        description={<>Toko yang punya komisi afiliasi berstatus dapat dibayar lebih lama dari {state.arrearsDays} hari dan sisa utangnya (setelah koreksi) di atas nol. Angka dihitung saat halaman dibuka. Tidak ada data pembeli atau rekening di layar ini.</>}
      />
      <Notice error={error} saved={typeof saved === "string" ? saved : undefined} savedText={typeof saved === "string" ? SAVED[saved] : undefined} />
      <p role="note" className="rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground" data-testid="console-pays-nothing">
        Seller yang membayar komisi afiliasinya sendiri. Owner console tidak membayar, tidak menyetujui keanggotaan dan tidak mengubah komisi. Pembekuan hanya menghentikan anggota dan atribusi baru di toko itu; kewajiban yang sudah ada tetap harus dibayar dan semua pencatatan pembayaran tetap berjalan.
      </p>

      <section aria-labelledby="batas" className="grid gap-2 rounded-lg border p-4 text-sm">
        <h2 id="batas" className="text-base font-semibold">Batas tunggakan</h2>
        <p>
          Komisi dianggap menunggak setelah <strong className="tabular-nums" data-testid="arrears-days">{state.arrearsDays} hari</strong> berstatus dapat dibayar (tepat di batas belum menunggak). Berlaku untuk semua toko sejak dibaca berikutnya; tidak ada data yang ditulis ulang.
        </p>
        {canPolicy ? (
          <form action={setArrearsDaysAction} className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-end" aria-label="Ubah batas tunggakan">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="days">Hari (1–365)</Label>
              <Input id="days" name="days" type="number" inputMode="numeric" min={1} max={365} step={1} defaultValue={state.arrearsDays} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="days-reason">Alasan perubahan</Label>
              <Input id="days-reason" name="reason" required minLength={5} maxLength={300} />
            </div>
            <SubmitButton variant="outline">Simpan batas</SubmitButton>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Mengubah batas butuh izin <code>affiliate.policy.manage</code>.</p>
        )}
      </section>

      {!canFreeze && (
        <p className="text-sm text-muted-foreground" data-testid="read-only">
          Hanya baca: membekukan atau mencabut pembekuan butuh izin <code>affiliate.programme.freeze</code>.
        </p>
      )}

      <section aria-labelledby="antrean" className="grid gap-3">
        <h2 id="antrean" className="text-lg font-semibold">Toko menunggak</h2>
        {rows.length === 0 ? (
          <EmptyState title="Tidak ada toko yang menunggak" data-testid="arrears-empty">Antrean terisi saat komisi dapat dibayar sebuah toko melewati batas {state.arrearsDays} hari dan sisa utangnya di atas nol.</EmptyState>
        ) : (
          <ul className="grid gap-3" aria-label="Toko menunggak">
            {rows.map((r) => (
              <li key={r.storeId} className={`grid gap-3 rounded-lg border p-4 text-sm ${r.frozen ? "border-destructive/50 bg-destructive/5" : ""}`} data-testid={`arrears-${r.storeSlug}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
                    {storeLink(r.storeId, r.storeName)}
                    <span className="text-xs text-muted-foreground">{r.storeSlug}</span>
                  </div>
                  <StatusBadge label={r.frozen ? "Dibekukan" : "Program berjalan"} tone={r.frozen ? "destructive" : "warning"} data-testid="freeze-state" />
                </div>
                <dl className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
                  <Figure term="Afiliasi yang belum dibayar" testId="affiliates">{r.affiliates}</Figure>
                  <Figure term="Komisi menunggak" testId="overdue-count">{r.overdueCount}</Figure>
                  <Figure term="Nilai menunggak" testId="overdue-idr">{rupiah(r.overdueIdr)}</Figure>
                  <Figure term="Semua dapat dibayar" testId="payable-idr">{rupiah(r.payableIdr)}</Figure>
                  <Figure term="Koreksi terbuka" testId="corrections-idr">{rupiah(r.openCorrectionsIdr)}</Figure>
                  <Figure term="Sisa utang" testId="net-idr">{rupiah(r.netOwedIdr)}</Figure>
                </dl>
                <p className="text-xs text-muted-foreground">
                  Tertua dapat dibayar sejak <time dateTime={r.oldestPayableAt.toISOString()}>{tanggal(r.oldestPayableAt)}</time> (<span data-testid="oldest-age">{ageDays(r.oldestPayableAt)} hari</span>)
                </p>
                <FreezeNote freeze={freezeOf.get(r.storeId)} />
                {canFreeze && <FreezeForm storeId={r.storeId} storeName={r.storeName} frozen={r.frozen} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {frozenOnly.length > 0 && (
        <section aria-labelledby="beku" className="grid gap-3">
          <h2 id="beku" className="text-lg font-semibold">Dibekukan, tidak lagi menunggak</h2>
          <ul className="grid gap-3" aria-label="Program dibekukan">
            {frozenOnly.map((f) => (
              <li key={f.storeId} className="grid gap-2 rounded-lg border p-4 text-sm" data-testid={`frozen-${f.storeSlug}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 [overflow-wrap:anywhere]">{storeLink(f.storeId, f.storeName)}</div>
                  <StatusBadge label="Dibekukan" tone="destructive" />
                </div>
                <FreezeNote freeze={f} />
                {canFreeze && <FreezeForm storeId={f.storeId} storeName={f.storeName} frozen />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
