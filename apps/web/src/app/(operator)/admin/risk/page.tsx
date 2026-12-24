import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { angka, tanggal } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { pageOf, parsePage } from "@/lib/paging";
import { inlineLinkClass } from "@/lib/ui";
import { riskQueue } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { acknowledgeRiskAction } from "./actions";

export const metadata = { title: "Risiko toko" };

/** Where a person looks meanwhile: no limit was decided for these yet, so nothing is flagged. */
const LOOK_AT: Record<string, readonly [href: string, label: string]> = {
  payout_age: ["/admin/payouts", "Pencairan"],
  affiliate_fraud: ["/admin/affiliates", "Afiliator"],
};

export default async function RiskPage({ searchParams }: PageProps<"/admin/risk">) {
  const g = await consoleGate("/admin/risk");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, ack, q: rawQ, page: rawPage, panel } = await searchParams;
  const showAck = ack === "1";
  const text = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  const queue = await allowed(riskQueue(g.op, { showAcknowledged: true }));
  if (queue === undefined) return <AccessDenied capability="tenants.read" />;
  const canAck = g.caps.includes("tenants.manage");
  const ruleOf = (key: string) => queue.rules.find((r) => r.key === key)?.rule ?? key;
  const found = queue.flags
    .filter((f) => [f.storeName, String(f.storeId), f.key, ruleOf(f.key)].join(" ").toLowerCase().includes(text.toLowerCase()))
    .sort((a, b) => (a.oldestAt?.getTime() ?? Infinity) - (b.oldestAt?.getTime() ?? Infinity));
  const open = found.filter((f) => !f.acknowledged);
  const list = pageOf(showAck ? found : open, parsePage(rawPage));
  const href = (over: { page?: number; panel?: string } = {}) => {
    const query = new URLSearchParams({ ...(showAck && { ack: "1" }), ...(text && { q: text }), ...(over.page && over.page > 1 && { page: String(over.page) }), ...(over.panel && { panel: over.panel }) });
    return query.size ? `/admin/risk?${query}` : "/admin/risk";
  };
  const panelOf = (f: { storeId: number; key: string }) => `akui-${f.storeId}-${f.key}`;
  const asked = canAck ? list.rows.find((f) => !f.acknowledged && panelOf(f) === panel) : undefined;

  return (
    <section className="grid gap-6">
      <PageHeader title="Risiko toko" description={<>Data per {tanggal(queue.asOf)}</>} />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <div className="grid gap-4">
        <FilterTabs
          label="Tampilan tanda risiko"
          current={showAck ? "1" : ""}
          items={[
            { value: "", label: "Perlu tinjauan", href: text ? `/admin/risk?q=${encodeURIComponent(text)}` : "/admin/risk", count: open.length },
            { value: "1", label: "Termasuk yang diakui", href: `/admin/risk?${new URLSearchParams({ ack: "1", ...(text && { q: text }) })}`, count: found.length },
          ]}
        />
        {(queue.flags.length > 0 || text) && (
          <ListToolbar
            action="/admin/risk"
            keep={{ ack: showAck ? "1" : undefined }}
            search={{ value: text, label: "Cari tanda risiko", placeholder: "Nama toko atau tanda" }}
          />
        )}
      </div>
      {list.rows.length === 0 ? (
        text ? (
          <EmptyState kind="none" title={`Tidak ada tanda risiko yang cocok dengan “${text}”`} action={<Link href={showAck ? "/admin/risk?ack=1" : "/admin/risk"} className={buttonVariants({ variant: "outline" })}>Hapus pencarian</Link>} />
        ) : (
          <EmptyState kind="done" />
        )
      ) : (
        <Table stickyHeader cards aria-label="Tanda risiko">
          <TableHeader>
            <TableRow>
              <TableHead>Toko</TableHead>
              <TableHead>Tanda</TableHead>
              <TableHead>Sejak</TableHead>
              <TableHead numeric>Jumlah</TableHead>
              {canAck && <TableHead><span className="sr-only">Tindakan</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.rows.map((f) => (
              <TableRow key={panelOf(f)} href={`/admin/stores/${f.storeId}`} current={asked === f} data-testid={`risk-${f.storeId}-${f.key}`}>
                <TableCell place="name"><Link href={`/admin/stores/${f.storeId}`} className="font-medium underline-offset-4 hover:underline">{f.storeName}</Link></TableCell>
                <TableCell place="state" className="whitespace-normal">
                  {ruleOf(f.key)}
                  {f.acknowledged && <span className="block text-xs text-muted-foreground">Diakui sampai {tanggal(f.acknowledged.until)}</span>}
                </TableCell>
                <TableCell place="fact" className="text-muted-foreground">{f.oldestAt ? <><span className="sm:hidden">Sejak </span><time dateTime={f.oldestAt.toISOString()}>{tanggal(f.oldestAt)}</time></> : "–"}</TableCell>
                <TableCell place="amount" numeric>{angka(f.count)}<span className="sm:hidden"> kasus</span></TableCell>
                {canAck && (
                  <TableCell place="menu" className="text-right">
                    {!f.acknowledged && <Link href={href({ page: list.page, panel: panelOf(f) })} scroll={false} aria-haspopup="dialog" className={buttonVariants({ variant: "outline", size: "sm" })}>Akui<span className="sr-only"> {ruleOf(f.key)}, {f.storeName}</span></Link>}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="tanda" href={(page) => href({ page })} />
      {asked && (
        <SidePanel name={panelOf(asked)} title={`Akui tanda di ${asked.storeName}`} description={`${ruleOf(asked.key)}. Tanda kembali kalau belum beres saat waktunya habis.`}>
          <form action={acknowledgeRiskAction.bind(null, asked.storeId, asked.key, href({ page: list.page }))} className={panelFormClass}>
            <PanelBody>
              <CsrfField />
              <fieldset className="grid gap-2">
                <legend className="mb-2 font-medium">Sembunyikan selama</legend>
                <div className="flex gap-5">
                  {[1, 7, 30].map((d) => <label key={d} className="inline-flex min-h-9 items-center gap-2 max-sm:min-h-11"><input type="radio" name="days" value={d} defaultChecked={d === 7} className="size-4 accent-primary" />{d} hari</label>)}
                </div>
              </fieldset>
              <div className="grid gap-2">
                <Label htmlFor="risk-reason">Alasan</Label>
                <Input id="risk-reason" name="reason" required minLength={5} maxLength={500} />
              </div>
            </PanelBody>
            <PanelFooter><SubmitButton>Akui</SubmitButton></PanelFooter>
          </form>
        </SidePanel>
      )}
      <Disclosure title="Belum dipantau otomatis" meta={`${queue.unavailableRules.length} hal`}>
        <p className="mb-2 text-sm text-muted-foreground">Batasnya belum ditetapkan, jadi tidak ada tanda yang muncul.</p>
        <ul className="grid gap-2">
          {queue.unavailableRules.map((r) => (
            <li key={r.key}>{r.rule}{LOOK_AT[r.key] && <>. Cek di <Link href={LOOK_AT[r.key]![0]} className={inlineLinkClass}>{LOOK_AT[r.key]![1]}</Link></>}</li>
          ))}
        </ul>
      </Disclosure>
    </section>
  );
}
