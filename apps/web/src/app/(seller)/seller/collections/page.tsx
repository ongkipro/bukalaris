import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { RowMenu } from "@/components/row-menu";
import { Thumb } from "@/components/thumb";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { coverThumb } from "@/lib/media-thumb";
import { angka } from "@/lib/format";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { storefrontHome } from "@/lib/storefront";
import { can, coverImages, listCollections } from "@bukalaris/db";
import { CopyIcon, ExternalLinkIcon, EyeIcon, EyeOffIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { collectionStatusAction } from "./actions";

export const metadata = { title: "Koleksi — Bukalaris" };

const LIST = "/seller/collections";
type Collection = Awaited<ReturnType<typeof listCollections>>[number];
const TABS = [
  { value: "", label: "Semua", has: () => true },
  { value: "published", label: publishStatusLabel.published, has: (c: Collection) => c.status === "published" },
  { value: "draft", label: publishStatusLabel.draft, has: (c: Collection) => c.status === "draft" },
] as const;
const SAVED: Record<string, string> = {
  published: "Koleksi tampil di toko.",
  draft: "Koleksi disembunyikan sebagai draf.",
};

export default async function CollectionsPage({ searchParams }: PageProps<"/seller/collections">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const all = await listCollections(scope);
  const home = await storefrontHome(scope.storeSlug);
  const tab = TABS.find((t) => t.value === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const needle = q.toLowerCase();
  const found = needle ? all.filter((c) => c.title.toLowerCase().includes(needle) || c.slug.toLowerCase().includes(needle)) : all;
  const list = pageOf(found.filter(tab.has), parsePage(sp.page));
  const collections = list.rows;
  const covers = await coverImages(scope, collections.flatMap((c) => c.firstProductId ?? []));
  const write = can(scope, "catalog.write");
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  const href = (over: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ tab: tab.value || undefined, q: q || undefined, ...over }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const toPage = (n: number) => href({ page: n > 1 ? String(n) : undefined });
  const here = toPage(list.page);
  const statusItem = (c: Collection) =>
    c.status === "published"
      ? { label: "Sembunyikan (draf)", icon: <EyeOffIcon />, action: collectionStatusAction.bind(null, c.id, "draft", here), separated: true, confirm: { title: `Sembunyikan koleksi ${c.title}?`, message: "Koleksi tidak tampil di toko sampai dipublikasikan lagi." } }
      : { label: "Terbitkan", icon: <EyeIcon />, action: collectionStatusAction.bind(null, c.id, "published", here), separated: true };
  const add = (
    <Link href="/seller/collections/new" className={buttonVariants()}>
      <PlusIcon data-icon="inline-start" aria-hidden />Tambah koleksi
    </Link>
  );

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Koleksi"
        action={write && all.length > 0 && add}
      />
      <Notice error={sp.error} saved={saved && "1"} savedText={saved} />
      {all.length > 0 && (
        <div className="grid gap-4">
          <FilterTabs
            label="Filter status koleksi"
            current={tab.value}
            items={TABS.map((t) => ({ value: t.value, label: t.label, href: href({ tab: t.value || undefined }), count: found.filter(t.has).length }))}
          />
          <ListToolbar
            key={tab.value}
            action={LIST}
            keep={{ tab: tab.value || undefined }}
            search={{ value: q, label: "Cari koleksi", placeholder: "Cari judul atau alamat link" }}
          />
        </div>
      )}
      {all.length === 0 ? (
        <EmptyState title="Belum ada koleksi" action={write && add}>
          Kelompokkan produk, misalnya Terlaris atau Promo.
        </EmptyState>
      ) : collections.length === 0 ? (
        <EmptyState
          filtered
          title={q ? `Tidak ada koleksi yang cocok dengan “${q}”` : `Tidak ada koleksi berstatus “${tab.label}”`}
          action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua koleksi</Link>}
        >
          {q ? "Coba kata lain." : "Coba tab lain."}
        </EmptyState>
      ) : (
        <Table stickyHeader cards>
          <caption className="sr-only">Daftar koleksi</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Koleksi</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Produk</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {collections.map((c) => (
              <TableRow key={c.id} href={`/seller/collections/${c.id}`} data-testid="collection-row">
                <TableCell place="name" className="w-full max-w-0">
                  <div className="flex items-center gap-3">
                    <Thumb seed={c.firstProductId ?? c.id} src={c.firstProductId ? coverThumb(c.firstProductId, covers.get(c.firstProductId)) : null} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/seller/collections/${c.id}`} title={c.title} className="block truncate font-medium underline-offset-4 hover:underline">{c.title}</Link>
                      <span className="block truncate text-xs text-muted-foreground">/collections/{c.slug}</span>
                    </div>
                  </div>
                </TableCell>
                <TableCell place="state">
                  {write ? (
                    <RowMenu
                      label={`Ubah status ${c.title}: ${publishStatusLabel[c.status]}`}
                      status={<StatusBadge label={publishStatusLabel[c.status]} tone={publishStatusTone[c.status]} />}
                      items={[statusItem(c)]}
                    />
                  ) : (
                    <StatusBadge label={publishStatusLabel[c.status]} tone={publishStatusTone[c.status]} />
                  )}
                </TableCell>
                <TableCell place="amount" numeric>{angka(c.products)}<span className="text-xs text-muted-foreground sm:hidden"> produk</span></TableCell>
                <TableCell place="menu" className="text-right">
                  <RowMenu
                    label={`Aksi untuk ${c.title}`}
                    items={[
                      c.status === "published" && { label: "Lihat di toko", icon: <ExternalLinkIcon />, href: `${home}/collections/${c.slug}`, external: true },
                      { label: "Salin alamat", icon: <CopyIcon />, copy: `${home}/collections/${c.slug}` },
                      write && statusItem(c),
                    ]}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="koleksi" href={toPage} />
    </section>
  );
}
