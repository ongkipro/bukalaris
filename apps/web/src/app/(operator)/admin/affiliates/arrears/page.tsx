import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { AskButton } from "@/components/ask-button";
import { ConsoleSection, Facts } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rateLabel } from "@/lib/affiliate";
import { CsrfField } from "@/lib/auth-csrf-form";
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
  frozen: "Program afiliasi toko dibekukan. Komisi lama tetap harus dibayar.",
  unfrozen: "Pembekuan program afiliasi toko dicabut.",
  arrears_days: "Batas hari tunggakan diperbarui dan langsung berlaku.",
};

export default async function AdminAffiliateArrearsPage({ searchParams }: PageProps<"/admin/affiliates/arrears">) {
  const g = await consoleGate("/admin/affiliates/arrears");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const { error, saved } = sp;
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
  const at = listPages("/admin/affiliates/arrears", ["tunggakan", "beku"], sp);
  const queuePage = at("tunggakan", queue ?? [], "arrears-queue-heading");
  const frozenPage = at("beku", frozen ?? [], "frozen-list-heading");

  return (
    <section className="grid gap-6">
      <PageHeader title="Tunggakan komisi" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {canRead && queue !== undefined && (
        <ConsoleSection
          id="arrears-queue-heading"
          title="Toko dalam tunggakan"
          description={policy ? `Lewat ${policy.arrearsDays} hari sejak komisi siap bayar.` : undefined}
          data-testid="arrears-queue-section"
          empty={queue.length === 0 && "Tidak ada toko yang menunggak."}
        >
            <ul className="divide-y text-sm">
              {queuePage.rows.map((row) => (
                <li key={row.storeId} className="grid gap-3.5 py-5 first:pt-1" data-testid={`arrears-store-${row.storeId}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <Link href={`/admin/stores/${row.storeId}`} className="inline-flex min-h-6 items-center font-semibold [overflow-wrap:anywhere] underline underline-offset-4">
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
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-4">
                    <div className="grid gap-0.5">
                      <dt className="text-xs text-muted-foreground">Lewat batas ({row.overdueCount})</dt>
                      <dd className="font-medium tabular-nums">{rupiah(row.overdueIdr)}</dd>
                    </div>
                    <div className="grid gap-0.5">
                      <dt className="text-xs text-muted-foreground">Siap dibayar</dt>
                      <dd className="font-medium tabular-nums">{rupiah(row.payableIdr)}</dd>
                    </div>
                    <div className="grid gap-0.5">
                      <dt className="text-xs text-muted-foreground">Koreksi terbuka</dt>
                      <dd className="font-medium tabular-nums">{rupiah(row.openCorrectionsIdr)}</dd>
                    </div>
                    <div className="grid gap-0.5">
                      <dt className="text-xs text-muted-foreground">Harus dibayar</dt>
                      <dd className="font-semibold tabular-nums">{rupiah(row.netOwedIdr)}</dd>
                    </div>
                  </dl>
                  <p className="text-xs text-muted-foreground">
                    Komisi siap bayar tertua: <time dateTime={row.oldestPayableAt.toISOString()}>{tanggal(row.oldestPayableAt)}</time>
                  </p>
                  {canFreeze && !row.frozen && (
                    <div role="group" aria-label={`Bekukan program afiliasi ${row.storeName}`}>
                      <AskButton
                        danger
                        action={freezeAffiliateProgrammeAction.bind(null, row.storeId)}
                        label="Bekukan program"
                        title={`Bekukan program afiliasi ${row.storeName}?`}
                        message="Pengajuan dan atribusi baru berhenti; komisi lama tetap harus dibayar."
                        ask={{ name: "reason", label: "Alasan pembekuan (minimal 5 karakter)", placeholder: "Tunggakan komisi melewati batas hari", maxLength: 300 }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          <Pager page={queuePage.page} pages={queuePage.pages} total={queuePage.total} noun="toko" name="toko menunggak" href={queuePage.href} />
        </ConsoleSection>
      )}

      {(canRead || canFreeze) && frozen !== undefined && (
        <ConsoleSection
          id="frozen-list-heading"
          title="Program yang dibekukan"
          data-testid="frozen-programmes-section"
          empty={frozen.length === 0 && "Tidak ada."}
        >
            <ul className="divide-y text-sm">
              {frozenPage.rows.map((f) => (
                <li key={f.freezeId} className="grid gap-3 py-5 first:pt-1" data-testid={`frozen-store-${f.storeId}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <Link href={`/admin/stores/${f.storeId}`} className="inline-flex min-h-6 items-center font-semibold [overflow-wrap:anywhere] underline underline-offset-4">
                        {f.storeName}
                      </Link>
                      <span className="font-mono text-xs text-muted-foreground">{f.storeSlug}</span>
                    </div>
                    <StatusBadge label="Dibekukan" tone="destructive" />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Dibekukan sejak <time dateTime={f.frozenAt.toISOString()}>{tanggal(f.frozenAt)}</time>: {f.reason}
                  </p>
                  {canFreeze && (
                    <div role="group" aria-label={`Cabut pembekuan program afiliasi ${f.storeName}`}>
                      <AskButton
                        action={unfreezeAffiliateProgrammeAction.bind(null, f.storeId)}
                        label="Cabut pembekuan"
                        title={`Cabut pembekuan program afiliasi ${f.storeName}?`}
                        ask={{ name: "reason", label: "Alasan pencabutan pembekuan (minimal 5 karakter)", placeholder: "Tunggakan sudah diselesaikan penjual", maxLength: 300 }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          <Pager page={frozenPage.page} pages={frozenPage.pages} total={frozenPage.total} noun="toko" name="program dibekukan" href={frozenPage.href} />
        </ConsoleSection>
      )}

      {policy && (
        <ConsoleSection
          id="policy-heading"
          title="Aturan komisi"
          action={canPolicy && (
            <SidePanel name="batas" title="Ubah batas tunggakan" description="Langsung berlaku untuk semua toko." trigger="Ubah batas" triggerVariant="outline" triggerSize="sm">
              <form action={setAffiliateArrearsDaysAction} className={panelFormClass} aria-label="Ubah batas hari tunggakan">
                <PanelBody>
                  <CsrfField />
                  <div className="grid gap-2">
                    <Label htmlFor="arrears-days-input">Batas hari (1–365)</Label>
                    <Input key={policy.arrearsDays} id="arrears-days-input" name="days" type="number" min={1} max={365} defaultValue={policy.arrearsDays} required className="max-w-32" />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="arrears-days-reason">Alasan perubahan</Label>
                    <Input id="arrears-days-reason" name="reason" required minLength={5} maxLength={300} />
                  </div>
                </PanelBody>
                <PanelFooter><SubmitButton>Simpan batas hari</SubmitButton></PanelFooter>
              </form>
            </SidePanel>
          )}
          data-testid="arrears-policy-section"
        >
          <Facts
            columns={3}
            items={[
              ["Batas tunggakan", <span key="v" data-testid="policy-arrears-days">{policy.arrearsDays} hari</span>],
              ["Masa tahan komisi", `${policy.holdDays} hari`],
              ["Jendela atribusi", `${policy.attributionWindowDays} hari`],
              ["Batas tarif", `${rateLabel(policy.minRateBps)}–${rateLabel(policy.maxRateBps)}`],
            ]}
          />
        </ConsoleSection>
      )}
    </section>
  );
}
