import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { KeepForm } from "@/components/keep-form";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { ShareSheet } from "@/components/share-sheet";
import { SortHead } from "@/components/sort-head";
import { SortMenu } from "@/components/sort-menu";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { rateLabel } from "@/lib/affiliate";
import { bpsPercent } from "@/lib/billing";
import { CsrfField } from "@/lib/auth-csrf-form";
import { affiliateSession, listPublicStoreProducts, toAffiliateLogin } from "@/lib/context";
import { angka, rupiah } from "@/lib/format";
import { db, listOwnLinks, linkConversion, listOwnMemberships, ownLinkResults, primaryStoreLinks, type LinkResult } from "@bukalaris/db";
import { cn } from "cn";
import { PlusIcon, StoreIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment } from "react";
import { createLinkAction, renameLinkAction, revokeLinkAction } from "../../actions";
import { keepPanelClass } from "../_panel";

export const metadata = { title: "Tautan — Portal Afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  link_created: "Tautan afiliasi dibuat.",
  link_renamed: "Nama tautan disimpan.",
  link_revoked: "Tautan afiliasi dicabut.",
};

const PERIODS = [
  { value: "1", label: "Hari ini" },
  { value: "7", label: "7 hari" },
  { value: "30", label: "30 hari" },
  { value: "90", label: "90 hari" },
] as const;
const DEFAULT_DAYS = "30";

const SORTS = { baru: "Terbaru", klik: "Klik terbanyak", pesanan: "Pesanan terbanyak", konversi: "Konversi tertinggi", komisi: "Komisi terbesar" } as const;
type Sort = keyof typeof SORTS;
const figure = (r: LinkResult | undefined, by: Sort): number | null => (!r || by === "baru" ? null : by === "klik" ? r.clicks : by === "pesanan" ? r.orders : by === "komisi" ? r.commissionIdr : linkConversion(r));
/** A dash for what is not known, never a false zero. */
const count = (n: number | null | undefined) => (n == null ? <span className="text-muted-foreground"><span aria-hidden>—</span><span className="sr-only">tidak diketahui</span></span> : angka(n));
/** On a phone the four figures stand in one line under the name. */
const PHONE_FACT = "max-sm:text-left max-sm:text-xs max-sm:text-muted-foreground";
const rate = (bps: number | null) => (bps === null ? count(null) : bpsPercent(bps));

export default async function AffiliateLinksPage({ searchParams }: PageProps<"/affiliate/links">) {
  const s = await affiliateSession();
  if (!s) return toAffiliateLogin();
  if (!s.ctx.ok) redirect("/affiliate");
  const { affiliate } = s.ctx;
  const sp = await searchParams;
  const { error, saved } = sp;
  const savedKey = typeof saved === "string" ? saved : undefined;

  const days = PERIODS.find((p) => p.value === sp.hari)?.value ?? DEFAULT_DAYS;

  const [memberships, links, results] = await Promise.all([
    listOwnMemberships(db(), affiliate.id),
    listOwnLinks(db(), affiliate.id),
    ownLinkResults(db(), affiliate.id, Number(days)),
  ]);

  const activeMemberships = memberships.filter((m) => m.status === "active");
  const productsByStore = new Map(await Promise.all(memberships.map(async (m) => [m.storeId, await listPublicStoreProducts(m.storeId)] as const)));
  const destination = (l: (typeof links)[number]) => {
    if (l.productId === null && l.offerId === null) return "Beranda toko";
    const product = productsByStore.get(l.storeId)?.find((p) => (l.productId === null ? p.offerId === l.offerId : p.productId === l.productId));
    return product?.productTitle ?? "Produk yang tidak lagi ikut program";
  };
  const byLink = new Map(results.map((r) => [r.linkId, r]));
  const sort: Sort = typeof sp.urut === "string" && Object.hasOwn(SORTS, sp.urut) ? (sp.urut as Sort) : "baru";
  // The list comes newest first; what is not known stands after everything that is.
  const sorted = sort === "baru" ? links : [...links].sort((a, b) => (figure(byLink.get(b.id), sort) ?? -1) - (figure(byLink.get(a.id), sort) ?? -1));
  // Search and store narrow the links and with them the total; what came without a link belongs to neither.
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const storeMeta = new Map(memberships.map((m) => [m.storeId, { slug: m.storeSlug, name: m.storeName }]));
  const storeName = (id: number) => storeMeta.get(id)?.name ?? `Toko #${id}`;
  const linkStores = [...new Set(links.map((l) => l.storeId))];
  const store = linkStores.find((id) => String(id) === sp.toko);
  const filtering = q !== "" || store !== undefined;
  const found = sorted.filter((l) => (store === undefined || l.storeId === store) && [l.label ?? "", destination(l), storeName(l.storeId), l.token].some((x) => x.toLowerCase().includes(q.toLowerCase())));
  const unlinked = filtering ? undefined : byLink.get(null);
  const linkClicks = found.map((l) => byLink.get(l.id)?.clicks ?? null);
  const clicks = linkClicks.includes(null) ? null : linkClicks.reduce<number>((n, c) => n + c!, 0);
  const counted = [...found.map((l) => byLink.get(l.id)), unlinked];
  const total = { clicks, orders: counted.reduce((n, r) => n + (r?.orders ?? 0), 0), commissionIdr: counted.reduce((n, r) => n + (r?.commissionIdr ?? 0), 0) };
  const view = (over: { hari?: string; urut?: Sort } = {}): Record<string, string> => {
    const at = { hari: days as string, urut: sort, ...over };
    return { ...(at.hari !== DEFAULT_DAYS && { hari: at.hari }), ...(at.urut !== "baru" && { urut: at.urut }) };
  };
  const narrowed = { ...(q && { q }), ...(store !== undefined && { toko: String(store) }) };
  const keep = { ...view(), ...narrowed };
  const viewHref = (over: { hari?: string; urut?: Sort }) => {
    const query = new URLSearchParams({ ...view(over), ...narrowed });
    return `/affiliate/links${query.size ? `?${query}` : ""}`;
  };
  const head = (by: Sort, label: string) => <SortHead numeric href={viewHref({ urut: sort === by ? "baru" : by })} active={sort === by && "descending"}>{label}</SortHead>;
  const at = listPages("/affiliate/links", ["tautan"], sp, keep);
  const linkPage = at("tautan", found, "links-heading");
  const here = new URLSearchParams({ ...keep, ...(linkPage.page > 1 && { tautan: String(linkPage.page) }) });
  const back = `/affiliate/links?${here}`;
  const panelHref = (panel: string) => `/affiliate/links?${new URLSearchParams([...here, ["panel", panel]])}`;
  const origins = new Map(await Promise.all(memberships.map(async (m) => [m.storeId, (await primaryStoreLinks(db(), m.storeSlug)).origin] as const)));
  const linkUrl = (l: (typeof links)[number]) => `${origins.get(l.storeId) ?? ""}/r/${l.token}`;
  const renaming = links.find((l) => sp.panel === `tautan-${l.id}`);
  const canCreate = affiliate.status === "active" && activeMemberships.length > 0;
  const showEmptyCreate = links.length === 0 && !unlinked && canCreate;
  const createPanel = canCreate && (
    <SidePanel name="baru" title="Buat tautan" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Buat tautan</>}>
      <KeepForm action={createLinkAction} className={keepPanelClass} aria-label="Buat tautan" data-testid="create-link-form">
        <PanelBody>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="link-target">Tujuan</Label>
            <NativeSelect id="link-target" name="target">
              {activeMemberships.map((m) => {
                const options = (
                  <>
                    <option value={m.storeId}>Beranda toko</option>
                    {productsByStore.get(m.storeId)!.map((p) => <option key={p.productId} value={`${m.storeId}-${p.productId}`}>{p.productTitle} ({rateLabel(p.rateBps)})</option>)}
                  </>
                );
                // The store is named only where there is a choice.
                return activeMemberships.length > 1 ? <optgroup key={m.storeId} label={m.storeName}>{options}</optgroup> : <Fragment key={m.storeId}>{options}</Fragment>;
              })}
            </NativeSelect>
          </div>
          <div className="grid min-w-0 gap-2">
            <Label htmlFor="link-label">Nama tautan (opsional)</Label>
            <Input id="link-label" name="label" maxLength={60} placeholder="Misal Bio Instagram" autoComplete="off" />
          </div>
        </PanelBody>
        <PanelFooter><SubmitButton pendingText="Membuat…">Buat tautan</SubmitButton></PanelFooter>
      </KeepForm>
    </SidePanel>
  );

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Tautan"
        description={affiliate.status !== "active" && "Akun sedang tidak aktif. Tautan baru belum bisa dibuat."}
        action={showEmptyCreate ? undefined : createPanel}
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      <ConsoleSection id="links-heading" title="Tautan dan hasilnya" className="text-sm" data-testid="affiliate-links-section">
        {links.length > 0 && <FilterTabs label="Periode hasil tautan" current={days} items={PERIODS.map((p) => ({ ...p, href: viewHref({ hari: p.value }) }))} />}
        {links.length > 1 && (
          <ListToolbar
            action="/affiliate/links"
            search={{ value: q, label: "Cari tautan", placeholder: "Nama, produk, atau toko" }}
            keep={view()}
            filters={linkStores.length > 1 ? [{ name: "toko", label: "Toko", icon: <StoreIcon />, value: store === undefined ? "" : String(store), options: linkStores.map((id) => ({ value: String(id), label: storeName(id) })) }] : []}
            found={{ count: found.length, noun: "tautan" }}
          >
            <div className="sm:hidden"><SortMenu value={sort} options={(Object.keys(SORTS) as Sort[]).map((value) => ({ value, label: SORTS[value], href: viewHref({ urut: value }) }))} /></div>
          </ListToolbar>
        )}
        {found.length === 0 && filtering ? (
          <EmptyState filtered title={q ? `Tidak ada tautan dengan “${q}”.` : "Tidak ada tautan di toko ini."} action={<Link href={`/affiliate/links?${new URLSearchParams(view())}`} className={buttonVariants({ variant: "outline" })}>Lihat semua tautan</Link>} />
        ) : links.length === 0 && affiliate.status === "active" && activeMemberships.length === 0 && !unlinked ? (
          <EmptyState title="Belum ada toko yang menyetujui" action={<Link href="/affiliate?panel=ajukan" className={buttonVariants({ variant: "outline" })}>Ajukan ke toko</Link>} />
        ) : links.length === 0 && !unlinked ? (
          <EmptyState title="Belum ada tautan" action={canCreate ? createPanel : undefined}>
            Buat tautan lalu bagikan ke bio atau WhatsApp untuk mulai mencatat klik.
          </EmptyState>
        ) : (
          <>
          {links.length > 0 && !filtering && total.clicks === 0 && total.orders === 0 && (
            <p className="rounded-lg bg-muted/60 px-3.5 py-2.5 text-sm text-muted-foreground">
              Belum ada klik. Salin atau bagikan tautan di bawah ke bio atau WhatsApp.
            </p>
          )}
          <Table cards aria-label="Tautan dan hasilnya">
            <TableHeader>
              <TableRow>
                <TableHead>Tautan</TableHead>
                {head("klik", "Klik")}
                {head("pesanan", "Pesanan")}
                {head("konversi", "Konversi")}
                {head("komisi", "Komisi")}
                <TableHead><span className="sr-only">Aksi</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {linkPage.rows.map((l) => {
                const live = l.status === "active", res = byLink.get(l.id), url = linkUrl(l), name = l.label ?? destination(l), href = panelHref(`tautan-${l.id}`);
                return (
                  <TableRow key={l.id} data-testid={`own-link-${l.id}`} href={href} current={l === renaming} className={cn(!live && "text-muted-foreground")}>
                    <TableCell place="name" className="whitespace-normal">
                      <Link href={href} scroll={false} className="font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline">{name}</Link>
                      <span className="block text-xs text-muted-foreground">{!live && "Dicabut · "}{l.label ? `${storeName(l.storeId)} · ${destination(l)}` : storeName(l.storeId)}</span>
                      <code className="block text-xs break-all text-muted-foreground select-all max-sm:hidden" data-testid={`own-link-url-${l.id}`}>{url}</code>
                    </TableCell>
                    <TableCell place="state" numeric className={PHONE_FACT}><span data-testid={`link-clicks-${l.id}`}>{count(res?.clicks)}</span><span className="sm:hidden"> klik · {angka(res?.orders ?? 0)} pesanan · konversi {rate(res ? linkConversion(res) : null)}</span></TableCell>
                    <TableCell numeric>{angka(res?.orders ?? 0)}</TableCell>
                    <TableCell numeric>{rate(res ? linkConversion(res) : null)}</TableCell>
                    <TableCell numeric place="amount" className="font-medium">{rupiah(res?.commissionIdr ?? 0)}</TableCell>
                    <TableCell place="step">
                      {live && (
                        <span className="flex justify-end gap-1 max-sm:grid max-sm:grid-cols-2 max-sm:gap-2">
                          <CopyButton daily value={url} label={`tautan ${name}`} />
                          <ShareSheet title={storeName(l.storeId)} url={url} label={`tautan ${name}`} />
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {unlinked && (
                <TableRow data-testid="link-result-none">
                  <TableCell place="name" className="whitespace-normal">
                    <span className="block font-medium">Tanpa tautan</span>
                    <span className="block text-xs whitespace-normal text-muted-foreground">Klik asalnya sudah tidak disimpan.</span>
                  </TableCell>
                  <TableCell place="state" numeric className={PHONE_FACT}><span className="max-sm:hidden">{count(unlinked.clicks)}</span><span className="sm:hidden">{angka(unlinked.orders)} pesanan</span></TableCell>
                  <TableCell numeric>{angka(unlinked.orders)}</TableCell>
                  <TableCell numeric>{rate(null)}</TableCell>
                  <TableCell numeric place="amount" className="font-medium">{rupiah(unlinked.commissionIdr)}</TableCell>
                  <TableCell />
                </TableRow>
              )}
            </TableBody>
            <TableFooter className="bg-transparent max-sm:block" data-testid="links-total">
              <TableRow className="hover:bg-transparent max-sm:grid max-sm:grid-cols-2">
                <TableCell className="max-sm:col-span-2">Total</TableCell>
                <TableCell numeric className="max-sm:text-left"><span className="text-xs font-normal text-muted-foreground sm:hidden">Klik </span>{count(total.clicks)}</TableCell>
                <TableCell numeric><span className="text-xs font-normal text-muted-foreground sm:hidden">Pesanan </span>{angka(total.orders)}</TableCell>
                {/* Orders without a link have no clicks to be held against. */}
                <TableCell numeric className="max-sm:text-left"><span className="text-xs font-normal text-muted-foreground sm:hidden">Konversi </span>{rate(unlinked?.orders ? null : linkConversion(total))}</TableCell>
                <TableCell numeric>{rupiah(total.commissionIdr)}</TableCell>
                <TableCell className="max-sm:hidden" />
              </TableRow>
            </TableFooter>
          </Table>
          </>
        )}
        <Pager page={linkPage.page} pages={linkPage.pages} total={linkPage.total} noun="tautan" href={linkPage.href} />
      </ConsoleSection>

      {renaming && (
        <SidePanel name={`tautan-${renaming.id}`} title="Ubah tautan">
          <PanelBody>
            <div className="grid gap-1 text-sm">
              <span className="font-medium">{storeName(renaming.storeId)} · {destination(renaming)}</span>
              <code className="text-xs break-all text-muted-foreground select-all">{linkUrl(renaming)}</code>
            </div>
            <KeepForm key={renaming.id} action={renameLinkAction.bind(null, renaming.id, back)} className="grid gap-2" aria-label="Ubah nama tautan">
              <Label htmlFor="rename-link">Nama tautan</Label>
              <Input id="rename-link" name="label" maxLength={60} defaultValue={renaming.label ?? ""} placeholder="Misal Bio Instagram" autoComplete="off" />
              <SubmitButton pendingText="Menyimpan…" className="justify-self-start">Simpan nama</SubmitButton>
            </KeepForm>
            {renaming.status === "active" && (
              <form action={revokeLinkAction} className="grid justify-items-start gap-2 border-t pt-5" aria-label="Cabut tautan">
                <CsrfField />
                <input type="hidden" name="linkId" value={renaming.id} />
                <input type="hidden" name="back" value={back} />
                <p className="text-sm text-muted-foreground">Setelah dicabut, klik baru tidak dicatat lagi.</p>
                <ConfirmSubmit variant="outline" title="Cabut tautan ini?" message="Klik baru tidak dicatat lagi.">Cabut tautan</ConfirmSubmit>
              </form>
            )}
          </PanelBody>
        </SidePanel>
      )}
    </section>
  );
}
