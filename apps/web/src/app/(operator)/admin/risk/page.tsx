import { Disclosure } from "@/components/disclosure";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { SidePanel } from "@/components/side-panel";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { consoleGate } from "@/lib/console-gate";
import { allowed } from "@/lib/context";
import { angka, tanggal } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { pageOf, parsePage } from "@/lib/paging";
import { inlineLinkClass } from "@/lib/ui";
import { RISK_ACK_MAX, riskQueue } from "@bukalaris/db";
import { FlagIcon } from "lucide-react";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { AckForm, RiskPicks } from "./risk-picks";

export const metadata = { title: "Risiko toko" };

/** Where a person looks meanwhile: no limit was decided for these yet, so nothing is flagged. */
const LOOK_AT: Record<string, readonly [href: string, label: string]> = {
  payout_age: ["/admin/payouts", "Pencairan"],
  affiliate_fraud: ["/admin/affiliates", "Afiliator"],
};

export default async function RiskPage({ searchParams }: PageProps<"/admin/risk">) {
  const g = await consoleGate("/admin/risk");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error, saved, ack, tanda, q: rawQ, page: rawPage, panel } = await searchParams;
  const showAck = ack === "1";
  const text = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
  const queue = await allowed(riskQueue(g.op, { showAcknowledged: true }));
  if (queue === undefined) return <AccessDenied capability="tenants.read" />;
  const canAck = g.caps.includes("tenants.manage");
  const ruleOf = (key: string) => queue.rules.find((r) => r.key === key)?.rule ?? key;
  const rule = queue.rules.find((r) => r.key === tanda)?.key;
  const matching = queue.flags
    .filter((f) => [f.storeName, String(f.storeId), f.key, ruleOf(f.key)].join(" ").toLowerCase().includes(text.toLowerCase()))
    .sort((a, b) => (a.oldestAt?.getTime() ?? Infinity) - (b.oldestAt?.getTime() ?? Infinity));
  const inTab = (f: (typeof matching)[number]) => showAck || !f.acknowledged;
  const found = matching.filter((f) => !rule || f.key === rule);
  const open = found.filter((f) => !f.acknowledged);
  const list = pageOf(showAck ? found : open, parsePage(rawPage));
  const href = (over: { page?: number; panel?: string; ack?: boolean } = {}) => {
    const query = new URLSearchParams({ ...((over.ack ?? showAck) && { ack: "1" }), ...(rule && { tanda: rule }), ...(text && { q: text }), ...(over.page && over.page > 1 && { page: String(over.page) }), ...(over.panel && { panel: over.panel }) });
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
            { value: "", label: "Perlu tinjauan", href: href({ ack: false }), count: open.length },
            { value: "1", label: "Termasuk yang diakui", href: href({ ack: true }), count: found.length },
          ]}
        />
        {(queue.flags.length > 0 || text) && (
          <ListToolbar
            action="/admin/risk"
            keep={{ ack: showAck ? "1" : undefined }}
            search={{ value: text, label: "Cari tanda risiko", placeholder: "Nama toko atau tanda" }}
            filters={[{ name: "tanda", label: "Tanda", icon: <FlagIcon />, value: rule ?? "", options: queue.rules.filter((r) => r.key === rule || matching.some((f) => f.key === r.key)).map((r) => ({ value: r.key, label: r.rule, count: matching.filter((f) => f.key === r.key && inTab(f)).length })) }]}
            found={{ count: list.total, noun: "tanda" }}
          />
        )}
      </div>
      {list.rows.length === 0 ? (
        text || rule ? (
          <EmptyState kind="none" title={text ? `Tidak ada tanda risiko yang cocok dengan “${text}”` : "Tidak ada tanda risiko yang cocok"} action={<Link href={showAck ? "/admin/risk?ack=1" : "/admin/risk"} className={buttonVariants({ variant: "outline" })}>Hapus filter</Link>} />
        ) : (
          <EmptyState kind="done" />
        )
      ) : (
        <RiskPicks max={RISK_ACK_MAX} from={href({ page: list.page })}>
        <Table stickyHeader cards aria-label="Tanda risiko">
          <TableHeader>
            <TableRow>
              {canAck && <TableHead className="w-8 pr-0"><Checkbox data-row-pick="all" aria-label="Pilih semua tanda di halaman ini" className="align-middle" /></TableHead>}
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
                {canAck && <TableCell place="tick" className="w-8 pr-0">{!f.acknowledged && <label className="-m-2 inline-flex p-2 align-middle"><Checkbox data-row-pick="" value={`${f.storeId}:${f.key}`} aria-label={`Pilih ${ruleOf(f.key)}, ${f.storeName}`} /></label>}</TableCell>}
                <TableCell place="name"><Link href={`/admin/stores/${f.storeId}`} className="font-medium underline-offset-4 hover:underline">{f.storeName}</Link></TableCell>
                <TableCell place="state" className="whitespace-normal">
                  {ruleOf(f.key)}
                  {f.acknowledged && <span className="block text-xs text-muted-foreground">Diakui sampai {tanggal(f.acknowledged.until)}</span>}
                </TableCell>
                <TableCell place="fact" className="text-muted-foreground">{f.oldestAt ? <><span className="sm:hidden">Sejak </span><time dateTime={f.oldestAt.toISOString()}>{tanggal(f.oldestAt)}</time></> : "–"}</TableCell>
                <TableCell place="amount" numeric>{angka(f.count)}<span className="sm:hidden"> kejadian</span></TableCell>
                {canAck && (
                  <TableCell place="menu" className="text-right">
                    {!f.acknowledged && <Link href={href({ page: list.page, panel: panelOf(f) })} scroll={false} aria-haspopup="dialog" className={buttonVariants({ variant: "outline", size: "sm" })}>Akui<span className="sr-only"> {ruleOf(f.key)}, {f.storeName}</span></Link>}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </RiskPicks>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="tanda" href={(page) => href({ page })} />
      {asked && (
        <SidePanel name={panelOf(asked)} title={`Akui tanda di ${asked.storeName}`} description={`${ruleOf(asked.key)}. Tanda kembali kalau belum beres saat waktunya habis.`}>
          <AckForm flags={[`${asked.storeId}:${asked.key}`]} from={href({ page: list.page })} />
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
