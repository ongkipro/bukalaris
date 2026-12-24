import { Pager } from "@/components/pager";
import { listPages } from "@/lib/paging";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Nothing } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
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
import { angka, rupiah, tanggal } from "@/lib/format";
import { db, listOwnCodes, listOwnLinks, linkConversion, listOwnMemberships, ownLinkResults, type LinkResult } from "@bukalaris/db";
import { storeLinks } from "@bukalaris/db/host";
import { cn } from "cn";
import { PencilIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment } from "react";
import { createCodeAction, createLinkAction, renameLinkAction, revokeCodeAction, revokeLinkAction } from "../../actions";

export const metadata = { title: "Tautan & Kode — Portal Afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  link_created: "Tautan afiliasi dibuat.",
  link_renamed: "Nama tautan disimpan.",
  link_revoked: "Tautan afiliasi dicabut.",
  code_created: "Kode afiliasi dibuat.",
  code_revoked: "Kode afiliasi dicabut.",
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

  const [memberships, links, codes, results] = await Promise.all([
    listOwnMemberships(db(), affiliate.id),
    listOwnLinks(db(), affiliate.id),
    listOwnCodes(db(), affiliate.id),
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
  const unlinked = byLink.get(null);
  const sort: Sort = typeof sp.urut === "string" && Object.hasOwn(SORTS, sp.urut) ? (sp.urut as Sort) : "baru";
  // The list comes newest first; what is not known stands after everything that is.
  const sorted = sort === "baru" ? links : [...links].sort((a, b) => (figure(byLink.get(b.id), sort) ?? -1) - (figure(byLink.get(a.id), sort) ?? -1));
  const linkClicks = links.map((l) => byLink.get(l.id)?.clicks ?? null);
  const clicks = linkClicks.includes(null) ? null : linkClicks.reduce<number>((n, c) => n + c!, 0);
  const total = { clicks, orders: results.reduce((n, r) => n + r.orders, 0), commissionIdr: results.reduce((n, r) => n + r.commissionIdr, 0) };
  const viewHref = (over: { hari?: string; urut?: Sort }) => {
    const at = { hari: days as string, urut: sort, ...over };
    const query = new URLSearchParams({ ...(at.hari !== DEFAULT_DAYS && { hari: at.hari }), ...(at.urut !== "baru" && { urut: at.urut }) });
    return `/affiliate/links${query.size ? `?${query}` : ""}`;
  };
  const head = (by: Sort, label: string) => <SortHead numeric href={viewHref({ urut: sort === by ? "baru" : by })} active={sort === by && "descending"}>{label}</SortHead>;
  const keep: Record<string, string> = { ...(days !== DEFAULT_DAYS && { hari: days }), ...(sort !== "baru" && { urut: sort }) };
  const at = listPages("/affiliate/links", ["tautan", "kode"], sp, keep);
  const linkPage = at("tautan", sorted, "links-heading");
  const codePage = at("kode", codes, "codes-heading");
  const panelHref = (panel: string) => `/affiliate/links?${new URLSearchParams({ ...keep, ...(linkPage.page > 1 && { tautan: String(linkPage.page) }), panel })}`;
  const renaming = links.find((l) => sp.panel === `tautan-${l.id}`);
  const storeMeta = new Map(memberships.map((m) => [m.storeId, { slug: m.storeSlug, name: m.storeName }]));

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader title="Tautan dan kode" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {/* 1. Tautan baru per toko */}
      <ConsoleSection id="new-link-heading" title="Buat tautan" className="text-sm" data-testid="affiliate-new-link-section">
        {affiliate.status !== "active" ? (
          <p className="text-muted-foreground">Akun afiliasi sedang tidak aktif, jadi tautan baru belum bisa dibuat.</p>
        ) : activeMemberships.length === 0 ? (
          <EmptyState
            title="Belum ada toko yang menyetujui"
            action={<Link href="/affiliate?panel=ajukan" className={buttonVariants({ variant: "outline" })}>Ajukan ke toko</Link>}
          />
        ) : (
          <form action={createLinkAction} className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-end" aria-label="Buat tautan" data-testid="create-link-form">
            <CsrfField />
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
            <SubmitButton pendingText="Membuat…">Buat tautan</SubmitButton>
          </form>
        )}
      </ConsoleSection>

      {/* 2. Tautan dan hasilnya */}
      <ConsoleSection id="links-heading" title="Tautan dan hasilnya" className="text-sm" data-testid="affiliate-links-section">
        {(links.length > 0 || codes.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterTabs label="Periode hasil tautan" current={days} items={PERIODS.map((p) => ({ ...p, href: viewHref({ hari: p.value }) }))} />
            {links.length > 1 && <div className="sm:hidden"><SortMenu value={sort} options={(Object.keys(SORTS) as Sort[]).map((value) => ({ value, label: SORTS[value], href: viewHref({ urut: value }) }))} /></div>}
          </div>
        )}
        {links.length === 0 && !unlinked ? (
          <Nothing>Belum ada tautan.</Nothing>
        ) : (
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
                const meta = storeMeta.get(l.storeId), live = l.status === "active", res = byLink.get(l.id);
                const url = meta ? `${storeLinks(meta.slug).origin}/r/${l.token}` : `/r/${l.token}`;
                const storeName = meta?.name ?? `Toko #${l.storeId}`, name = l.label ?? destination(l);
                return (
                  <TableRow key={l.id} data-testid={`own-link-${l.id}`} current={l === renaming} className={cn(!live && "text-muted-foreground")}>
                    <TableCell place="name" className="whitespace-normal">
                      <span className="grid gap-1 whitespace-normal">
                        <span className="flex flex-wrap items-center gap-2 font-medium [overflow-wrap:anywhere]">{name}{!live && <StatusBadge label="Dicabut" tone="outline" />}</span>
                        <span className="text-xs text-muted-foreground">{l.label ? `${storeName} · ${destination(l)}` : storeName}</span>
                        <code className="text-xs break-all select-all" data-testid={`own-link-url-${l.id}`}>{url}</code>
                      </span>
                    </TableCell>
                    <TableCell place="fact" numeric className={PHONE_FACT}><span data-testid={`link-clicks-${l.id}`}>{count(res?.clicks)}</span><span className="sm:hidden"> klik · {angka(res?.orders ?? 0)} pesanan · konversi {rate(res ? linkConversion(res) : null)}</span></TableCell>
                    <TableCell numeric>{angka(res?.orders ?? 0)}</TableCell>
                    <TableCell numeric>{rate(res ? linkConversion(res) : null)}</TableCell>
                    <TableCell numeric place="amount" className="font-medium">{rupiah(res?.commissionIdr ?? 0)}</TableCell>
                    <TableCell place="menu">
                      <span className="flex items-center justify-end gap-1">
                        {live && <CopyButton value={url} label={`tautan ${name}`} />}
                        {live && <ShareSheet title={storeName} url={url} label={`tautan ${name}`} />}
                        <Link href={panelHref(`tautan-${l.id}`)} scroll={false} aria-label={`Ubah ${name}`} className={buttonVariants({ variant: "ghost", size: "icon", className: "text-muted-foreground" })}><PencilIcon aria-hidden /></Link>
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
              {unlinked && (
                <TableRow data-testid="link-result-none">
                  <TableCell place="name" className="whitespace-normal">
                    <span className="block font-medium">Tanpa tautan</span>
                    <span className="block text-xs whitespace-normal text-muted-foreground">Dari kode afiliasi, atau dari klik yang sudah tidak disimpan.</span>
                  </TableCell>
                  <TableCell place="fact" numeric className={PHONE_FACT}><span className="max-sm:hidden">{count(unlinked.clicks)}</span><span className="sm:hidden">{angka(unlinked.orders)} pesanan</span></TableCell>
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
        )}
        <Pager page={linkPage.page} pages={linkPage.pages} total={linkPage.total} noun="tautan" href={linkPage.href} />
      </ConsoleSection>

      {/* 3. Kode afiliasi ketik */}
      <ConsoleSection
        id="codes-heading"
        title="Kode afiliasi"
        className="text-sm"
        data-testid="affiliate-codes-section"
      >
        {affiliate.status === "active" && (
          <form action={createCodeAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-label="Buat kode afiliasi">
            <CsrfField />
            <div className="grid min-w-0 gap-2">
              <Label htmlFor="aff-code-input">Kode baru (4–24 huruf atau angka)</Label>
              <Input id="aff-code-input" name="code" required minLength={4} maxLength={24} pattern="[A-Za-z0-9 \-]{4,32}" placeholder="Misal PROMO2026" autoComplete="off" />
            </div>
            <SubmitButton pendingText="Membuat…">Buat kode</SubmitButton>
          </form>
        )}
        {codes.length === 0 ? (
          <p className="text-muted-foreground">Belum ada kode.</p>
        ) : (
          <ul className="divide-y">
            {codePage.rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid={`own-code-${c.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-canvas px-2 py-1 font-mono text-sm font-semibold" data-testid={`own-code-value-${c.id}`}>
                    {c.code}
                  </code>
                  <StatusBadge label={c.status === "active" ? "Aktif" : "Dicabut"} tone={c.status === "active" ? "success" : "outline"} />
                  <span className="text-xs text-muted-foreground">Dibuat {tanggal(c.createdAt)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {c.status === "active" && <CopyButton value={c.code} label="kode afiliasi" />}
                  {c.status === "active" && <ShareSheet title="Kode afiliasi" text={`Isi kode afiliasi ${c.code} saat checkout.`} label={`kode ${c.code}`} />}
                  {c.status === "active" && (
                    <form action={revokeCodeAction}>
                      <CsrfField />
                      <input type="hidden" name="codeId" value={c.id} />
                      <ConfirmSubmit variant="outline" size="sm" className="max-sm:h-11" message={`Cabut kode ${c.code}?`}>Cabut</ConfirmSubmit>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager page={codePage.page} pages={codePage.pages} total={codePage.total} noun="kode" href={codePage.href} />
      </ConsoleSection>

      {renaming && (
        <SidePanel name={`tautan-${renaming.id}`} title="Ubah tautan">
          <PanelBody>
            <form key={renaming.id} action={renameLinkAction.bind(null, renaming.id)} className="grid gap-2" aria-label="Ubah nama tautan">
              <CsrfField />
              <Label htmlFor="rename-link">Nama tautan</Label>
              <Input id="rename-link" name="label" maxLength={60} defaultValue={renaming.label ?? ""} placeholder="Misal Bio Instagram" autoComplete="off" />
              <SubmitButton pendingText="Menyimpan…" className="justify-self-start">Simpan nama</SubmitButton>
            </form>
            {renaming.status === "active" && (
              <form action={revokeLinkAction} className="grid justify-items-start gap-2 border-t pt-5" aria-label="Cabut tautan">
                <CsrfField />
                <input type="hidden" name="linkId" value={renaming.id} />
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
