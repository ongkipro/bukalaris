import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { angka, rupiah, tanggalIso, tanggalSaja } from "@/lib/format";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { storefrontHome } from "@/lib/storefront";
import { can, listLandingPages, sellerLandingResults, type LandingResult } from "@bukalaris/db";
import { CopyIcon, CopyPlusIcon, ExternalLinkIcon, EyeIcon, EyeOffIcon, PencilIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { persen } from "../analytics/parts";
import { PeriodPicker, resolveReportRange } from "../_lib/period";
import { duplicateLandingPageAction, listUnpublishLandingPageAction } from "./actions";

export const metadata = { title: "Landing page — Bukalaris" };

const LIST = "/seller/landing-pages";
type LandingPageItem = Awaited<ReturnType<typeof listLandingPages>>[number];
const TABS = [
  { value: "", label: "Semua", has: () => true },
  { value: "published", label: publishStatusLabel.published, has: (p: LandingPageItem) => p.status === "published" },
  { value: "draft", label: publishStatusLabel.draft, has: (p: LandingPageItem) => p.status === "draft" },
] as const;
const SAVED: Record<string, string> = {
  unpublished: "Landing page ditarik dari toko. Draf tetap tersimpan.",
};

const NONE: LandingResult = { orders: 0, valueIdr: 0, visits: 0, conversionBps: null };

/** SC-14: list of the store's landing pages with draft/published state and, for who may read orders, what each brought in the chosen period (T-204 S-09). */
export default async function LandingPagesPage({ searchParams }: PageProps<"/seller/landing-pages">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const all = await listLandingPages(scope);
  const period = resolveReportRange(sp);
  const results = all.length > 0 && can(scope, "orders.read") ? await sellerLandingResults(scope, period.input) : null;
  const inPeriod: Record<string, string | undefined> = period.period === "custom" ? { from: period.fromDay, to: period.toDay } : { period: period.period === "30d" ? undefined : period.period };
  const home = await storefrontHome(scope.storeSlug);
  const tab = TABS.find((t) => t.value === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const needle = q.toLowerCase();
  const found = needle ? all.filter((p) => p.title.toLowerCase().includes(needle) || p.slug.toLowerCase().includes(needle)) : all;
  const list = pageOf(found.filter(tab.has), parsePage(sp.page));
  const pages = list.rows;
  const write = can(scope, "catalog.write");
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  const href = (over: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ tab: tab.value || undefined, q: q || undefined, ...inPeriod, ...over }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const toPage = (n: number) => href({ page: n > 1 ? String(n) : undefined });
  const here = toPage(list.page);
  const takeDown = (p: LandingPageItem) => ({
    label: "Tarik dari toko",
    icon: <EyeOffIcon />,
    action: listUnpublishLandingPageAction.bind(null, p.id, here),
    danger: true,
    separated: true,
    confirm: { title: `Tarik “${p.title}” dari toko?`, message: "Alamatnya tidak bisa dibuka lagi. Draf tetap tersimpan." },
  });
  const add = (
    <Link href="/seller/landing-pages/new" className={buttonVariants()}>
      <PlusIcon data-icon="inline-start" aria-hidden />Buat landing page
    </Link>
  );

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Landing page"
        action={write && all.length > 0 && add}
      />
      <Notice error={sp.error} alert={results ? period.rangeError : undefined} saved={saved && "1"} savedText={saved} />
      {all.length > 0 && (
        <div className="grid gap-4">
          <FilterTabs
            label="Filter status landing page"
            current={tab.value}
            items={TABS.map((t) => ({ value: t.value, label: t.label, href: href({ tab: t.value || undefined }), count: found.filter(t.has).length }))}
          />
          <ListToolbar
            key={tab.value}
            action={LIST}
            keep={{ tab: tab.value || undefined, ...inPeriod }}
            search={{ value: q, label: "Cari judul atau alamat", placeholder: "Cari judul atau alamat" }}
          />
          {results && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <PeriodPicker action={LIST} period={period.period} today={period.todayWib} range={period.range} keep={{ tab: tab.value || undefined, q: q || undefined }} />
              <p className="text-sm text-muted-foreground" data-testid="landing-basis">
                {!results.counted ? "Belum ada data kunjungan dan pesanan di periode ini." : <>{results.since && `Tercatat sejak ${tanggalIso(results.since)}. `}Tanpa pesanan batal dan pesanan uji.</>}
              </p>
            </div>
          )}
        </div>
      )}
      {all.length === 0 ? (
        <EmptyState title="Belum ada landing page" action={write && add}>
          Halaman promosi satu produk, cocok untuk iklan.
        </EmptyState>
      ) : pages.length === 0 ? (
        <EmptyState
          filtered
          title={q ? `Tidak ada landing page yang cocok dengan “${q}”` : `Tidak ada landing page berstatus “${tab.label}”`}
          action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua landing page</Link>}
        />
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Daftar landing page</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Landing page</TableHead>
              <TableHead>Status</TableHead>
              {results && (
                <>
                  <TableHead numeric>Kunjungan</TableHead>
                  <TableHead numeric>Pesanan</TableHead>
                  <TableHead numeric title="Pesanan dibanding kunjungan ke halaman ini">Konversi</TableHead>
                  <TableHead numeric>Nilai pesanan</TableHead>
                </>
              )}
              <TableHead numeric className={results ? "max-xl:hidden" : undefined}>Diubah</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.map((p) => {
              const r = results?.counted ? (results.pages.get(p.id) ?? NONE) : null;
              return (
              <TableRow
                key={p.id}
                href={`/seller/landing-pages/${p.id}`}
                data-testid="landing-page-row"
              >
                <TableCell place="name" className="whitespace-normal sm:[overflow-wrap:anywhere]">
                  <Link href={`/seller/landing-pages/${p.id}`} className="font-medium underline-offset-4 hover:underline">{p.title}</Link>
                  <span className="mt-0.5 block font-mono text-xs break-all text-muted-foreground">/lp/{p.slug}</span>
                </TableCell>
                <TableCell place="state" className="whitespace-normal">
                  <span className="flex flex-wrap gap-1">
                    {write && p.status === "published" ? (
                      <RowMenu
                        label={`Ubah status ${p.title}: ${publishStatusLabel[p.status]}`}
                        status={<StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />}
                        items={[takeDown(p)]}
                      />
                    ) : (
                      <StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />
                    )}
                    {p.status === "published" && p.publishedRevisionId !== p.draftRevisionId && (
                      <StatusBadge label="Draf belum terbit" tone="warning" />
                    )}
                  </span>
                </TableCell>
                {results && (
                  <>
                    <TableCell numeric>{r ? angka(r.visits) : "—"}</TableCell>
                    <TableCell numeric>{r ? angka(r.orders) : "—"}</TableCell>
                    <TableCell numeric>{persen(r?.conversionBps ?? null)}</TableCell>
                    <TableCell place="amount" numeric className="font-medium">{r ? rupiah(r.valueIdr) : "—"}</TableCell>
                    {/* The phone's line for the three figures that have no column there. */}
                    <TableCell place="fact" className="text-xs text-muted-foreground whitespace-normal! sm:hidden">
                      {r ? `${angka(r.visits)} kunjungan · ${angka(r.orders)} pesanan · konversi ${persen(r.conversionBps)}` : "Belum ada data"}
                    </TableCell>
                  </>
                )}
                <TableCell place={results ? undefined : "amount"} numeric className={results ? "text-muted-foreground max-xl:hidden" : "text-muted-foreground max-sm:text-xs"}>
                  {!results && <span className="sm:hidden">Diubah </span>}
                  <time dateTime={p.updatedAt.toISOString()}>{tanggalSaja(p.updatedAt)}</time>
                </TableCell>
                <TableCell place="menu" className="text-right">
                  <RowMenu
                    label={`Aksi untuk ${p.title}`}
                    items={[
                      { label: write ? "Ubah landing page" : "Buka landing page", icon: write ? <PencilIcon /> : <EyeIcon />, href: `/seller/landing-pages/${p.id}` },
                      { label: "Pratinjau draf", icon: <EyeIcon />, href: `/seller/landing-pages/${p.id}/preview` },
                      write && { label: "Duplikat", icon: <CopyPlusIcon />, action: duplicateLandingPageAction.bind(null, p.id) },
                      p.status === "published" && { label: "Lihat di toko", icon: <ExternalLinkIcon />, href: `${home}/lp/${p.slug}`, external: true },
                      p.status === "published" && { label: "Salin tautan", icon: <CopyIcon />, copy: `${home}/lp/${p.slug}` },
                      write && p.status === "published" && takeDown(p),
                    ]}
                  />
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="landing page" href={toPage} />
    </section>
  );
}
