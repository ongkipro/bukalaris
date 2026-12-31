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
import { storefrontHome } from "@/lib/storefront";
import { can, listPages, type PageKind } from "@bukalaris/db";
import { ExternalLinkIcon, EyeIcon, EyeOffIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { listPageStatusAction } from "./actions";
import { KIND } from "./kind";

type PageItem = Awaited<ReturnType<typeof listPages>>[number];
const TABS = [
  { value: "", label: "Semua", has: () => true },
  { value: "published", label: publishStatusLabel.published, has: (p: PageItem) => p.status === "published" },
  { value: "draft", label: publishStatusLabel.draft, has: (p: PageItem) => p.status === "draft" },
] as const;
const savedText = (kind: PageKind): Record<string, string> => ({
  published: `${KIND[kind].Noun} diterbitkan ke toko.`,
  unpublished: `${KIND[kind].Noun} ditarik dari toko. Draf tetap tersimpan.`,
});

/** The status badge; for a member who may write it is the menu that publishes or withdraws the page (D-92). */
function PublishStatus({ p, kind, noun, here, write }: { p: PageItem; kind: PageKind; noun: string; here: string; write: boolean }) {
  const badge = <StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />;
  if (!write) return badge;
  const live = p.status === "published";
  return (
    <RowMenu
      label={`Ubah status ${noun} ${p.title}: ${publishStatusLabel[p.status]}`}
      status={badge}
      items={[
        (!live || p.draftAhead) && { label: live ? "Terbitkan perubahan" : "Terbitkan", icon: <EyeIcon />, action: listPageStatusAction.bind(null, kind, p.id, "publish", p.updatedAt.toISOString(), here) },
        live && {
          label: "Tarik dari toko",
          icon: <EyeOffIcon />,
          action: listPageStatusAction.bind(null, kind, p.id, "unpublish", p.updatedAt.toISOString(), here),
          danger: true,
          confirm: { title: `Tarik ${noun} “${p.title}” dari toko?`, message: "Draf dan versi terbit terakhir tetap tersimpan." },
        },
      ]}
    />
  );
}

/** SC-07 and SC-54: the store's pages, or the articles of its blog. */
export async function PagesScreen({ kind, sp }: { kind: PageKind; sp: Record<string, string | string[] | undefined> }) {
  const { base: LIST, noun, Noun, path } = KIND[kind];
  const scope = await sellerScope();
  const all = await listPages(scope, kind);
  const home = await storefrontHome(scope.storeSlug);
  const tab = TABS.find((t) => t.value === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const needle = q.toLowerCase();
  const found = needle ? all.filter((p) => p.title.toLowerCase().includes(needle) || p.slug.toLowerCase().includes(needle) || p.category?.toLowerCase().includes(needle)) : all;
  const list = pageOf(found.filter(tab.has), parsePage(sp.page));
  const pages = list.rows;
  const write = can(scope, "catalog.write");
  const saved = typeof sp.saved === "string" ? savedText(kind)[sp.saved] : undefined;

  const href = (over: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ tab: tab.value || undefined, q: q || undefined, ...over }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const toPage = (n: number) => href({ page: n > 1 ? String(n) : undefined });
  const here = toPage(list.page);
  const add = (
    <Link href={`${LIST}/new`} className={buttonVariants()}>
      <PlusIcon data-icon="inline-start" aria-hidden />{kind === "post" ? "Tulis artikel" : "Tambah halaman"}
    </Link>
  );

  return (
    <section className="grid gap-6">
      <PageHeader
        title={kind === "post" ? "Blog" : "Halaman"}
        action={write && all.length > 0 && add}
      />
      <Notice error={sp.error} saved={saved && "1"} savedText={saved} />
      {all.length > 0 && (
        <div className="grid gap-4">
          <FilterTabs
            label={`Filter status ${noun}`}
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
        <EmptyState title={`Belum ada ${noun}`} action={write && add}>
          {kind === "post" ? "Mulai dari pertanyaan yang sering ditanyakan pembeli." : "Mulai dari “Tentang kami” atau “Cara pemesanan”."}
        </EmptyState>
      ) : pages.length === 0 ? (
        <EmptyState
          filtered
          title={q ? `Tidak ada ${noun} yang cocok dengan “${q}”` : `Tidak ada ${noun} berstatus “${tab.label}”`}
          action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua {noun}</Link>}
        />
      ) : (
        <Table cards stickyHeader>
          <caption className="sr-only">Daftar {noun}</caption>
          <TableHeader>
            <TableRow>
              <TableHead>{Noun}</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Diubah</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.map((p) => (
              <TableRow
                key={p.id}
                href={`${LIST}/${p.id}`}
                data-testid="page-row"
              >
                <TableCell place="name" className="whitespace-normal sm:[overflow-wrap:anywhere]">
                  <Link href={`${LIST}/${p.id}`} className="font-medium underline-offset-4 hover:underline">{p.title}</Link>
                  <span className="mt-0.5 block font-mono text-xs break-all text-muted-foreground">{path(p.slug)}</span>
                  {p.category && <span className="mt-0.5 block text-xs text-muted-foreground">{p.category}</span>}
                </TableCell>
                <TableCell place="state" className="whitespace-normal">
                  <span className="flex flex-wrap gap-1">
                    <PublishStatus p={p} kind={kind} noun={noun} here={here} write={write} />
                    {p.status === "published" && p.draftAhead && <StatusBadge label="Perubahan belum terbit" tone="warning" />}
                  </span>
                </TableCell>
                <TableCell place="amount" numeric className="text-muted-foreground max-sm:text-xs">
                  <span className="sm:hidden">Diubah </span>
                  <time dateTime={p.updatedAt.toISOString()}>{tanggalSaja(p.updatedAt)}</time>
                </TableCell>
                <TableCell place="menu" className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    {p.status === "published" && (
                      <a href={`${home}${path(p.slug)}`} target="_blank" rel="noopener" title="Lihat di toko" className={buttonVariants({ variant: "ghost", size: "icon", className: "text-muted-foreground max-sm:size-11" })}>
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
      <Pager page={list.page} pages={list.pages} total={list.total} noun={noun} href={toPage} />
    </section>
  );
}
