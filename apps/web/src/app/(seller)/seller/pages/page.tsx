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
import { tanggalSaja } from "@/lib/format";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { can, listPages } from "@bukalaris/db";
import { ExternalLinkIcon, EyeIcon, EyeOffIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { listPageStatusAction } from "./actions";

export const metadata = { title: "Halaman — Bukalaris" };

const LIST = "/seller/pages";
type PageItem = Awaited<ReturnType<typeof listPages>>[number];
const TABS = [
  { value: "", label: "Semua", has: () => true },
  { value: "published", label: publishStatusLabel.published, has: (p: PageItem) => p.status === "published" },
  { value: "draft", label: publishStatusLabel.draft, has: (p: PageItem) => p.status === "draft" },
] as const;
const SAVED: Record<string, string> = {
  published: "Halaman diterbitkan ke toko.",
  unpublished: "Halaman ditarik dari toko. Draf tetap tersimpan.",
};

/** The status badge; for a member who may write it is the menu that publishes or withdraws the page (D-92). */
function PublishStatus({ p, here, write }: { p: PageItem; here: string; write: boolean }) {
  const badge = <StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />;
  if (!write) return badge;
  const live = p.status === "published";
  return (
    <RowMenu
      label={`Ubah status halaman ${p.title}: ${publishStatusLabel[p.status]}`}
      status={badge}
      items={[
        (!live || p.draftAhead) && { label: live ? "Terbitkan perubahan" : "Terbitkan", icon: <EyeIcon />, action: listPageStatusAction.bind(null, p.id, "publish", p.updatedAt.toISOString(), here) },
        live && {
          label: "Tarik dari toko",
          icon: <EyeOffIcon />,
          action: listPageStatusAction.bind(null, p.id, "unpublish", p.updatedAt.toISOString(), here),
          danger: true,
          confirm: { title: `Tarik halaman “${p.title}” dari toko?`, message: "Draf dan versi terbit terakhir tetap tersimpan." },
        },
      ]}
    />
  );
}

export default async function PagesPage({ searchParams }: PageProps<"/seller/pages">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const all = await listPages(scope);
  const tab = TABS.find((t) => t.value === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const needle = q.toLowerCase();
  const found = needle ? all.filter((p) => p.title.toLowerCase().includes(needle) || p.slug.toLowerCase().includes(needle)) : all;
  const list = pageOf(found.filter(tab.has), parsePage(sp.page));
  const pages = list.rows;
  const write = can(scope, "catalog.write");
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  const href = (over: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ tab: tab.value || undefined, q: q || undefined, ...over }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const toPage = (n: number) => href({ page: n > 1 ? String(n) : undefined });
  const here = toPage(list.page);
  const add = (
    <Link href="/seller/pages/new" className={buttonVariants()}>
      <PlusIcon data-icon="inline-start" aria-hidden />Tambah halaman
    </Link>
  );

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Halaman"
        action={write && all.length > 0 && add}
      />
      <Notice error={sp.error} saved={saved && "1"} savedText={saved} />
      {all.length > 0 && (
        <div className="grid gap-4">
          <FilterTabs
            label="Filter status halaman"
            current={tab.value}
            items={TABS.map((t) => ({ value: t.value, label: t.label, href: href({ tab: t.value || undefined }), count: found.filter(t.has).length }))}
          />
          <ListToolbar
            key={tab.value}
            action={LIST}
            keep={{ tab: tab.value || undefined }}
            search={{ value: q, label: "Cari judul atau alamat", placeholder: "Cari judul atau alamat" }}
          />
        </div>
      )}
      {all.length === 0 ? (
        <EmptyState title="Belum ada halaman" action={write && add}>
          Mulai dari “Tentang kami” atau “Cara pemesanan”.
        </EmptyState>
      ) : pages.length === 0 ? (
        <EmptyState
          filtered
          title={q ? `Tidak ada halaman yang cocok dengan “${q}”` : `Tidak ada halaman berstatus “${tab.label}”`}
          action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua halaman</Link>}
        />
      ) : (
        <Table stickyHeader className="max-md:block">
          <caption className="sr-only">Daftar halaman</caption>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead>Halaman</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Diubah</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block">
            {pages.map((p) => (
              <TableRow
                key={p.id}
                href={`/seller/pages/${p.id}`}
                className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1.5 max-md:py-3 max-md:*:px-3 max-md:*:py-0"
                data-testid="page-row"
              >
                <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                  <Link href={`/seller/pages/${p.id}`} className="font-medium underline-offset-4 hover:underline">{p.title}</Link>
                  <span className="mt-0.5 block font-mono text-xs break-all text-muted-foreground">/pages/{p.slug}</span>
                </TableCell>
                <TableCell className="whitespace-normal max-md:col-span-2">
                  <span className="flex flex-wrap gap-1">
                    <PublishStatus p={p} here={here} write={write} />
                    {p.status === "published" && p.draftAhead && <StatusBadge label="Perubahan belum terbit" tone="warning" />}
                  </span>
                </TableCell>
                <TableCell numeric className="text-muted-foreground max-md:col-span-2 max-md:text-left">
                  <span className="text-xs md:hidden">Diubah </span>
                  <time dateTime={p.updatedAt.toISOString()}>{tanggalSaja(p.updatedAt)}</time>
                </TableCell>
                <TableCell className="text-right max-md:col-start-2 max-md:row-start-1">
                  <div className="flex items-center justify-end gap-1">
                    {p.status === "published" && (
                      <a href={storefrontUrl(scope.storeSlug, `/pages/${p.slug}`)} target="_blank" rel="noopener" title="Lihat di toko" className={buttonVariants({ variant: "ghost", size: "icon", className: "text-muted-foreground max-md:size-11" })}>
                        <ExternalLinkIcon aria-hidden /><span className="sr-only">Lihat {p.title} di toko</span>
                      </a>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="halaman" href={toPage} />
    </section>
  );
}
