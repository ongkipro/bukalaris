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
import { can, listLandingPages } from "@bukalaris/db";
import { CopyIcon, CopyPlusIcon, ExternalLinkIcon, EyeIcon, EyeOffIcon, PencilIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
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

/** SC-14: list of the store's landing pages with draft/published state. */
export default async function LandingPagesPage({ searchParams }: PageProps<"/seller/landing-pages">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const all = await listLandingPages(scope);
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
      <Notice error={sp.error} saved={saved && "1"} savedText={saved} />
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
            keep={{ tab: tab.value || undefined }}
            search={{ value: q, label: "Cari judul atau alamat", placeholder: "Cari judul atau alamat" }}
          />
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
        <Table stickyHeader className="max-md:block">
          <caption className="sr-only">Daftar landing page</caption>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead>Landing page</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Diubah</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block">
            {pages.map((p) => (
              <TableRow
                key={p.id}
                href={`/seller/landing-pages/${p.id}`}
                className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-y-1.5 max-md:py-3 max-md:*:px-3 max-md:*:py-0"
                data-testid="landing-page-row"
              >
                <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                  <Link href={`/seller/landing-pages/${p.id}`} className="font-medium underline-offset-4 hover:underline">{p.title}</Link>
                  <span className="mt-0.5 block font-mono text-xs break-all text-muted-foreground">/lp/{p.slug}</span>
                </TableCell>
                <TableCell className="whitespace-normal max-md:col-span-2">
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
                <TableCell numeric className="text-muted-foreground max-md:col-span-2 max-md:text-left">
                  <span className="text-xs md:hidden">Diubah </span>
                  <time dateTime={p.updatedAt.toISOString()}>{tanggalSaja(p.updatedAt)}</time>
                </TableCell>
                <TableCell className="text-right max-md:col-start-2 max-md:row-start-1">
                  <div className="flex items-center justify-end gap-1">
                    {write && (
                      <Link href={`/seller/landing-pages/${p.id}`} className={buttonVariants({ variant: "outline", size: "sm", className: "max-md:hidden" })}>
                        <PencilIcon data-icon="inline-start" aria-hidden />Ubah<span className="sr-only"> {p.title}</span>
                      </Link>
                    )}
                    <RowMenu
                      label={`Aksi untuk ${p.title}`}
                      items={[
                        { label: write ? "Ubah landing page" : "Buka landing page", icon: write ? <PencilIcon /> : <EyeIcon />, href: `/seller/landing-pages/${p.id}` },
                        { label: "Pratinjau draf", icon: <EyeIcon />, href: `/seller/landing-pages/${p.id}/preview` },
                        write && { label: "Duplikat", icon: <CopyPlusIcon />, action: duplicateLandingPageAction.bind(null, p.id) },
                        p.status === "published" && { label: "Lihat di toko", icon: <ExternalLinkIcon />, href: storefrontUrl(scope.storeSlug, `/lp/${p.slug}`), external: true },
                        p.status === "published" && { label: "Salin tautan", icon: <CopyIcon />, copy: storefrontUrl(scope.storeSlug, `/lp/${p.slug}`) },
                        write && p.status === "published" && takeDown(p),
                      ]}
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager page={list.page} pages={list.pages} total={list.total} noun="landing page" href={toPage} />
    </section>
  );
}
