import { KeepForm } from "@/components/keep-form";
import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { AskButton } from "@/components/ask-button";
import { ConsoleSection, Facts } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
import { keepPanelClass } from "../../cases/open-case-panel";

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
  // A store in arrears whose programme is frozen is one row, not two.
  const frozenOf = new Map((frozen ?? []).map((f) => [f.storeId, f]));
  const owing = queue ?? [];
  const stores = [
    ...owing.map((owed) => ({ storeId: owed.storeId, storeName: owed.storeName, storeSlug: owed.storeSlug, owed, freeze: frozenOf.get(owed.storeId) })),
    ...(frozen ?? []).filter((f) => !owing.some((o) => o.storeId === f.storeId)).map((f) => ({ storeId: f.storeId, storeName: f.storeName, storeSlug: f.storeSlug, owed: undefined, freeze: f })),
  ];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const found = stores.filter((s) => `${s.storeName} ${s.storeSlug} ${s.storeId}`.toLowerCase().includes(q.toLowerCase()));
  const tabs = { "": found, owed: found.filter((s) => s.owed), frozen: found.filter((s) => s.freeze) };
  const status = sp.status === "owed" || sp.status === "frozen" ? sp.status : "";
  const list = pageOf(tabs[status], parsePage(sp.page));
  const href = (page: number, tab: string = status) => {
    const query = new URLSearchParams({ ...(tab && { status: tab }), ...(q && { q }), ...(page > 1 && { page: String(page) }) });
    return `/admin/affiliates/arrears${query.size ? `?${query}` : ""}`;
  };
  const here = href(list.page);

  return (
    <section className="grid gap-6">
      <PageHeader title="Tunggakan komisi" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {(queue !== undefined || frozen !== undefined) && (
        <ConsoleSection id="arrears-queue-heading" title="Toko" description={policy && queue ? `Menunggak: lewat ${policy.arrearsDays} hari sejak komisi siap bayar.` : undefined} data-testid="arrears-queue-section">
          {stores.length > 0 && (
            <div className="grid gap-3">
              {queue && <FilterTabs label="Status program" current={status} items={[{ value: "", label: "Semua", href: href(1, ""), count: found.length }, { value: "owed", label: "Menunggak", href: href(1, "owed"), count: tabs.owed.length }, { value: "frozen", label: "Dibekukan", href: href(1, "frozen"), count: tabs.frozen.length }]} />}
              <ListToolbar action="/admin/affiliates/arrears" keep={{ status: status || undefined }} search={{ value: q, label: "Cari toko", placeholder: "Nama, alamat link, atau ID toko" }} />
            </div>
          )}
          {list.rows.length === 0 ? (
            q || status
              ? <EmptyState filtered title="Tidak ada toko yang cocok" action={<Link href="/admin/affiliates/arrears" className={buttonVariants({ variant: "outline" })}>Hapus filter</Link>} />
              : <EmptyState kind="done" title={queue ? "Tidak ada toko yang menunggak." : "Tidak ada program yang dibekukan."} />
          ) : (
            <Table cards stickyHeader aria-label="Toko yang menunggak atau dibekukan">
              <TableHeader>
                <TableRow>
                  <TableHead>Toko</TableHead>
                  <TableHead>Program</TableHead>
                  {queue && <><TableHead numeric>Lewat batas</TableHead><TableHead numeric>Siap dibayar</TableHead><TableHead numeric>Koreksi terbuka</TableHead><TableHead numeric>Harus dibayar</TableHead><TableHead>Tertua</TableHead></>}
                  {canFreeze && <TableHead><span className="sr-only">Tindakan</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rows.map(({ storeId, storeName, storeSlug, owed, freeze }) => (
                  <TableRow key={storeId} data-testid={`arrears-store-${storeId}`}>
                    <TableCell place="name" className="align-top whitespace-normal [overflow-wrap:anywhere]">
                      <Link href={`/admin/stores/${storeId}`} className="inline-flex min-h-6 items-center font-medium underline-offset-4 hover:underline">{storeName}</Link>
                      <span className="block text-xs text-muted-foreground">{storeSlug}{owed && ` · ${owed.affiliates} afiliator`}</span>
                      {freeze && <span className="block text-xs text-muted-foreground">Sejak <time dateTime={freeze.frozenAt.toISOString()}>{tanggal(freeze.frozenAt)}</time>: {freeze.reason}</span>}
                    </TableCell>
                    <TableCell place="state" className="align-top"><StatusBadge label={freeze ? "Dibekukan" : "Aktif"} tone={freeze ? "destructive" : "warning"} data-testid={`arrears-frozen-status-${storeId}`} /></TableCell>
                    {queue && (owed ? (
                      <>
                        <TableCell place="fact" numeric className="align-top max-sm:text-left">{rupiah(owed.overdueIdr)}<span className="sm:hidden"> lewat batas, sejak {tanggal(owed.oldestPayableAt)}</span></TableCell>
                        <TableCell numeric className="align-top">{rupiah(owed.payableIdr)}</TableCell>
                        <TableCell numeric className="align-top">{rupiah(owed.openCorrectionsIdr)}</TableCell>
                        <TableCell place="amount" numeric className="align-top font-medium">{rupiah(owed.netOwedIdr)}</TableCell>
                        <TableCell className="align-top"><time dateTime={owed.oldestPayableAt.toISOString()}>{tanggal(owed.oldestPayableAt)}</time></TableCell>
                      </>
                    ) : <TableCell colSpan={5} className="align-top text-muted-foreground">Tidak menunggak</TableCell>)}
                    {canFreeze && (
                      <TableCell place="step" className="text-right align-top">
                        {freeze ? (
                          <AskButton
                            action={unfreezeAffiliateProgrammeAction.bind(null, storeId, here)}
                            label="Cabut pembekuan"
                            title={`Cabut pembekuan program afiliasi ${storeName}?`}
                            ask={{ name: "reason", label: "Alasan pencabutan pembekuan (minimal 5 karakter)", placeholder: "Tunggakan sudah diselesaikan penjual", maxLength: 300 }}
                          />
                        ) : (
                          <AskButton
                            danger
                            action={freezeAffiliateProgrammeAction.bind(null, storeId, here)}
                            label="Bekukan program"
                            title={`Bekukan program afiliasi ${storeName}?`}
                            message="Pengajuan dan atribusi baru berhenti; komisi lama tetap harus dibayar."
                            ask={{ name: "reason", label: "Alasan pembekuan (minimal 5 karakter)", placeholder: "Tunggakan komisi melewati batas hari", maxLength: 300 }}
                          />
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <Pager page={list.page} pages={list.pages} total={list.total} noun="toko" href={(n) => href(n)} />
        </ConsoleSection>
      )}

      {policy && (
        <ConsoleSection
          id="policy-heading"
          title="Aturan komisi"
          action={canPolicy && (
            <SidePanel name="batas" title="Ubah batas tunggakan" description="Langsung berlaku untuk semua toko." trigger="Ubah batas" triggerVariant="outline" triggerSize="sm">
              <KeepForm action={setAffiliateArrearsDaysAction} className={keepPanelClass} aria-label="Ubah batas hari tunggakan">
                <PanelBody>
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
              </KeepForm>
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
