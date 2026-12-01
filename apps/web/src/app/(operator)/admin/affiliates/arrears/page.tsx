import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rateLabel } from "@/lib/affiliate";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { rupiah, tanggal } from "@/lib/format";
import {
  affiliateArrearsPolicy,
  hasPlatformCap,
  listAffiliateArrears,
  listFrozenAffiliateProgrammes,
} from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../../access-denied";
import {
  freezeAffiliateProgrammeAction,
  setAffiliateArrearsDaysAction,
  unfreezeAffiliateProgrammeAction,
} from "./actions";

export const metadata = { title: "Tunggakan afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  frozen: "Program afiliasi toko dibekukan. Pendaftaran dan atribusi baru dihentikan; kewajiban lama tetap terbuka.",
  unfrozen: "Pembekuan program afiliasi toko dicabut.",
  arrears_days: "Batas hari tunggakan diperbarui dan langsung berlaku pada pembacaan berikutnya.",
};

export default async function AdminAffiliateArrearsPage({ searchParams }: PageProps<"/admin/affiliates/arrears">) {
  const g = await consoleGate("/admin/affiliates/arrears");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;

  const [canRead, canFreeze, canPolicy] = await Promise.all([
    hasPlatformCap(g.op, "affiliate.arrears.read"),
    hasPlatformCap(g.op, "affiliate.programme.freeze"),
    hasPlatformCap(g.op, "affiliate.policy.manage"),
  ]);

  const [queue, frozen, policy] = await Promise.all([
    canRead ? allowed(listAffiliateArrears(g.op)) : Promise.resolve(undefined),
    canRead || canFreeze ? allowed(listFrozenAffiliateProgrammes(g.op)) : Promise.resolve(undefined),
    allowed(affiliateArrearsPolicy(g.op)),
  ]);

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Tunggakan komisi afiliasi"
        description="Toko yang memiliki komisi siap bayar melewati batas hari tunggakan dengan saldo net terutang positif. Tidak ada data pribadi pembeli atau afiliator di layar ini."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {/* 1. Antrean toko menunggak */}
      {canRead && queue !== undefined && (
        <section aria-labelledby="arrears-queue-heading" className="grid gap-3" data-testid="arrears-queue-section">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="arrears-queue-heading" className="text-base font-semibold">Toko dalam tunggakan</h2>
            {policy && (
              <span className="text-xs text-muted-foreground">
                Batas tunggakan aktif: {policy.arrearsDays} hari dari status siap bayar
              </span>
            )}
          </div>
          {queue.length === 0 ? (
            <EmptyState title="Tidak ada toko yang menunggak komisi afiliasi">
              Toko muncul di sini bila ada komisi siap bayar yang melewati batas hari tunggakan dan net terutangnya positif.
            </EmptyState>
          ) : (
            <ul className="grid gap-3">
              {queue.map((row) => (
                <li key={row.storeId} className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`arrears-store-${row.storeId}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <Link href={`/admin/stores/${row.storeId}`} className="font-semibold underline underline-offset-4">
                        {row.storeName}
                      </Link>
                      <span className="font-mono text-xs text-muted-foreground">{row.storeSlug}</span>
                      <span className="text-xs text-muted-foreground">· {row.affiliates} afiliator menunggak</span>
                    </div>
                    <StatusBadge
                      label={row.frozen ? "Program dibekukan" : "Program aktif"}
                      tone={row.frozen ? "destructive" : "warning"}
                      data-testid={`arrears-frozen-status-${row.storeId}`}
                    />
                  </div>
                  <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-md border bg-muted/20 p-2.5">
                      <dt className="text-xs text-muted-foreground">Lewat batas ({row.overdueCount})</dt>
                      <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(row.overdueIdr)}</dd>
                    </div>
                    <div className="rounded-md border bg-muted/20 p-2.5">
                      <dt className="text-xs text-muted-foreground">Total siap bayar</dt>
                      <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(row.payableIdr)}</dd>
                    </div>
                    <div className="rounded-md border bg-muted/20 p-2.5">
                      <dt className="text-xs text-muted-foreground">Koreksi terbuka</dt>
                      <dd className="mt-1 text-right font-medium tabular-nums">{rupiah(row.openCorrectionsIdr)}</dd>
                    </div>
                    <div className="rounded-md border bg-muted/20 p-2.5">
                      <dt className="text-xs text-muted-foreground">Net terutang</dt>
                      <dd className="mt-1 text-right font-semibold tabular-nums">{rupiah(row.netOwedIdr)}</dd>
                    </div>
                  </dl>
                  <p className="text-xs text-muted-foreground">
                    Komisi siap bayar tertua: <time dateTime={row.oldestPayableAt.toISOString()}>{tanggal(row.oldestPayableAt)}</time>
                  </p>
                  {canFreeze && !row.frozen && (
                    <form
                      action={freezeAffiliateProgrammeAction.bind(null, row.storeId)}
                      className="grid gap-2 border-t pt-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
                      aria-label={`Bekukan program afiliasi ${row.storeName}`}
                    >
                      <CsrfField />
                      <div className="grid gap-1">
                        <Label htmlFor={`freeze-reason-${row.storeId}`} className="text-xs">Alasan pembekuan (minimal 5 karakter)</Label>
                        <Input id={`freeze-reason-${row.storeId}`} name="reason" required minLength={5} maxLength={300} placeholder="Tunggakan komisi melewati batas hari" />
                      </div>
                      <ConfirmSubmit variant="destructive" message={`Bekukan program afiliasi ${row.storeName}? Pengajuan dan atribusi baru berhenti; kewajiban komisi yang ada tetap harus dibayar.`}>
                        Bekukan program
                      </ConfirmSubmit>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 2. Daftar program afiliasi yang sedang dibekukan (agar bisa dicabut walau tunggakan sudah dibayar) */}
      {(canRead || canFreeze) && frozen !== undefined && (
        <section aria-labelledby="frozen-list-heading" className="grid gap-3" data-testid="frozen-programmes-section">
          <h2 id="frozen-list-heading" className="text-base font-semibold">Program afiliasi yang sedang dibekukan</h2>
          {frozen.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ada program afiliasi toko yang sedang dibekukan.</p>
          ) : (
            <ul className="grid gap-3">
              {frozen.map((f) => (
                <li key={f.freezeId} className="grid gap-3 rounded-lg border p-4 text-sm" data-testid={`frozen-store-${f.storeId}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <Link href={`/admin/stores/${f.storeId}`} className="font-semibold underline underline-offset-4">
                        {f.storeName}
                      </Link>
                      <span className="font-mono text-xs text-muted-foreground">{f.storeSlug}</span>
                    </div>
                    <StatusBadge label="Dibekukan" tone="destructive" />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dibekukan sejak <time dateTime={f.frozenAt.toISOString()}>{tanggal(f.frozenAt)}</time> · alasan: {f.reason}
                  </p>
                  {canFreeze && (
                    <form
                      action={unfreezeAffiliateProgrammeAction.bind(null, f.storeId)}
                      className="grid gap-2 border-t pt-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
                      aria-label={`Cabut pembekuan program afiliasi ${f.storeName}`}
                    >
                      <CsrfField />
                      <div className="grid gap-1">
                        <Label htmlFor={`unfreeze-reason-${f.storeId}`} className="text-xs">Alasan pencabutan pembekuan (minimal 5 karakter)</Label>
                        <Input id={`unfreeze-reason-${f.storeId}`} name="reason" required minLength={5} maxLength={300} placeholder="Tunggakan sudah diselesaikan penjual" />
                      </div>
                      <ConfirmSubmit variant="outline" message={`Cabut pembekuan program afiliasi ${f.storeName}?`}>
                        Cabut pembekuan
                      </ConfirmSubmit>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 3. Kebijakan batas tunggakan (affiliate.policy.manage) */}
      {policy && (
        <section aria-labelledby="policy-heading" className="grid gap-3 rounded-lg border p-4 text-sm" data-testid="arrears-policy-section">
          <h2 id="policy-heading" className="text-base font-semibold">Pengaturan batas tunggakan dan parameter program</h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">Batas tunggakan</dt>
              <dd className="font-medium tabular-nums" data-testid="policy-arrears-days">{policy.arrearsDays} hari</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Masa tahan komisi</dt>
              <dd className="font-medium tabular-nums">{policy.holdDays} hari</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Jendela atribusi</dt>
              <dd className="font-medium tabular-nums">{policy.attributionWindowDays} hari</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Batas tarif</dt>
              <dd className="font-medium tabular-nums">{rateLabel(policy.minRateBps)}–{rateLabel(policy.maxRateBps)}</dd>
            </div>
          </dl>
          {canPolicy && (
            <form action={setAffiliateArrearsDaysAction} className="grid gap-3 border-t pt-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end" aria-label="Ubah batas hari tunggakan">
              <CsrfField />
              <div className="grid gap-1">
                <Label htmlFor="arrears-days-input" className="text-xs">Batas hari (1–365)</Label>
                <Input id="arrears-days-input" name="days" type="number" min={1} max={365} defaultValue={policy.arrearsDays} required />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="arrears-days-reason" className="text-xs">Alasan perubahan (minimal 5 karakter)</Label>
                <Input id="arrears-days-reason" name="reason" required minLength={5} maxLength={300} placeholder="Penyesuaian kebijakan batas tunggakan" />
              </div>
              <SubmitButton variant="outline" pendingText="Menyimpan…">Simpan batas hari</SubmitButton>
            </form>
          )}
        </section>
      )}
    </section>
  );
}
