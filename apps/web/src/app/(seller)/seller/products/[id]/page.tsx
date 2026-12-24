import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts, Nothing, Panel } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PlainActions } from "@/components/plain-actions";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SaveBar } from "@/components/save-bar";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, rupiah } from "@/lib/format";
import { productStatusLabel, productStatusTone } from "@/lib/status";
import {
  ACCESS_LINKS_MAX,
  can,
  canonicalSlug,
  getProduct,
  getProductAccessContent,
  getTaxonomy,
  listCatalogHistory,
  listProductCollections,
  listProductMedia,
  mediaWidths,
  storeBaseUrl,
  suggestGoogleCategory,
  VARIANT_BATCH_MAX,
} from "@bukalaris/db";
import { ArchiveIcon, ChevronDownIcon, CopyPlusIcon, ExternalLinkIcon, EyeIcon, EyeOffIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addVariantAction, duplicateProductAction, productDetailStatusAction, updateProductAction, updateVariantAction } from "../../actions";
import { addVariantsAction } from "../batch-actions";
import { CategoryPicker } from "../category-picker";
import { CellEdit } from "../cell-edit";
import { addAccessLinkAction, removeAccessLinkAction, reorderAccessLinkAction, saveAccessNoteAction } from "../digital-actions";
import { updateMediaAltAction } from "../media-actions";
import { VariantFields } from "../product-fields";
import { ProductHistory } from "../product-history";
import { ProductImages, ProductPhotoForm } from "../product-images";
import { updateFeedAttributesAction } from "../taxonomy-actions";
import { VariantBatch } from "../variant-batch";
import { undoAction } from "../../undo";

const SAVED_TEXT: Record<string, string> = {
  "varian-banyak": "Varian ditambahkan. Kombinasi yang sudah ada dilewati.",
  duplicate: "Salinan dibuat sebagai draf. Cek judul, stok, dan SKU sebelum diaktifkan.",
  active: "Produk sekarang tampil di toko.",
  draft: "Produk disembunyikan dari toko.",
  archived: "Produk diarsipkan.",
  urung: "Perubahan diurungkan.",
};

export default async function ProductPage({ params, searchParams }: PageProps<"/seller/products/[id]">) {
  const { id } = await params;
  const { error, saved, panel, open } = await searchParams;
  const scope = await sellerScope();
  const productId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const p = Number.isSafeInteger(productId) ? await getProduct(scope, productId) : null;
  if (!p) notFound();
  const write = can(scope, "catalog.write");
  const [images, history, access, suggestion, category, collections] = await Promise.all([
    listProductMedia(scope, p.id),
    listCatalogHistory(scope, p.id),
    p.kind === "digital" ? getProductAccessContent(scope, p.id) : Promise.resolve(null),
    p.kind === "physical" ? suggestGoogleCategory(scope, p.title) : Promise.resolve(null),
    // The current taxonomy path (a refresh may rename it; the product keeps the id and the path it was saved with).
    p.kind === "physical" && p.googleCategoryId ? getTaxonomy(scope, p.googleCategoryId) : Promise.resolve(null),
    listProductCollections(scope, p.id),
  ]);
  const url = `${storeBaseUrl(scope.storeSlug)}/products/${canonicalSlug(p)}`;
  // Shown as a path; the link and the copy button carry the absolute URL (host mode or path mode, DOM-3).
  const path = new URL(url).pathname;
  const editingVariant = write && typeof panel === "string" ? p.variants.find((v) => `varian-${v.id}` === panel) : undefined;
  const editingMediaIndex = write && typeof panel === "string" ? images.findIndex((img) => `alt-${img.id}` === panel) : -1;
  const editingMedia = editingMediaIndex >= 0 ? images[editingMediaIndex] : undefined;
  const hasFeedAttributes = Boolean(p.googleCategoryId || p.brand || p.gtin || p.mpn || p.gender || p.ageGroup);
  const openFeedAttributes = hasFeedAttributes || saved === "atribut" || open === "atribut";
  const minPrice = p.status === "active" ? 1 : 0;
  const totalStock = p.variants.some((v) => !v.trackStock) ? "Tak terbatas" : angka(p.variants.reduce((n, v) => n + v.stock, 0));

  const statusItems = [
    p.status !== "active" && { label: "Tampilkan di toko", icon: <EyeIcon />, action: productDetailStatusAction.bind(null, p.id, "active"), separated: true },
    p.status === "active" && { label: "Sembunyikan (draf)", icon: <EyeOffIcon />, action: productDetailStatusAction.bind(null, p.id, "draft"), separated: true },
    p.status !== "archived" && {
      label: "Arsipkan",
      icon: <ArchiveIcon />,
      action: productDetailStatusAction.bind(null, p.id, "archived"),
      danger: true,
      confirm: {
        title: `Arsipkan ${p.title}?`,
        message: "Produk hilang dari toko. Pesanan lama tetap utuh, dan produk bisa ditampilkan lagi kapan saja.",
      },
    },
  ];

  const stockWrite = can(scope, "inventory.write");
  const here = `/seller/products/${p.id}`;

  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        back={{ href: "/seller/products", label: "Semua produk" }}
        title={p.title}
        badge={
          <span className="flex flex-wrap gap-1.5">
            {write ? (
              <RowMenu
                label={`${productStatusLabel[p.status]}, ubah tampilan di toko`}
                status={<StatusBadge label={productStatusLabel[p.status]} tone={productStatusTone[p.status]} />}
                items={statusItems}
              />
            ) : (
              <StatusBadge label={productStatusLabel[p.status]} tone={productStatusTone[p.status]} />
            )}
            {p.kind === "digital" && <StatusBadge label="Produk digital" tone="secondary" data-testid="product-kind-badge" />}
          </span>
        }
        action={
          (p.status === "active" || write) && (
            <>
              {p.status === "active" && (
                <a href={url} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}>
                  <ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat di toko
                </a>
              )}
              {write && (
                <RowMenu
                  label={`Aksi untuk ${p.title}`}
                  items={[
                    { label: "Duplikat produk", icon: <CopyPlusIcon />, action: duplicateProductAction.bind(null, p.id) },
                  ]}
                />
              )}
            </>
          )
        }
      />
      <Notice error={error} saved={saved} savedText={typeof saved === "string" ? SAVED_TEXT[saved] : undefined} undo={undoAction} />
      {write && <PlainActions items={statusItems} />}

      <form action={updateProductAction.bind(null, p.id)} className="flex flex-col gap-6">
        <CsrfField />
        {/* SC-03 revision conflict: the save is refused when the product changed after this page was rendered. */}
        <input type="hidden" name="expectedUpdatedAt" value={p.updatedAt.toISOString()} />
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 gap-6">
            <Panel className="gap-6">
              <div className="grid gap-2">
                <Label htmlFor="title">Judul produk</Label>
                <Input id="title" name="title" required maxLength={200} defaultValue={p.title} disabled={!write} />
              </div>
              <ProductImages productId={p.id} images={images} write={write} />
            </Panel>

            <ConsoleSection
              id="varian"
              title="Harga dan stok"
              action={
                write && (
                  <span className="flex flex-wrap items-center gap-2">
                    {p.kind === "physical" && <Link href={`${here}?panel=varian-banyak`} scroll={false} className={buttonVariants({ variant: "ghost" })}>Tambah banyak</Link>}
                    <Link href={`${here}?panel=varian-baru`} scroll={false} className={buttonVariants({ variant: "outline" })}><PlusIcon data-icon="inline-start" aria-hidden />Tambah varian</Link>
                  </span>
                )
              }
            >
              <Table cards>
                <caption className="sr-only">Daftar varian produk</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Varian</TableHead>
                    <TableHead numeric>Harga</TableHead>
                    <TableHead numeric>Stok</TableHead>
                    {p.kind === "physical" && <TableHead numeric>Berat</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {p.variants.map((v) => {
                    const soldOut = v.trackStock && v.stock === 0;
                    const name = p.variants.length > 1 ? `${p.title} ${v.title}` : p.title;
                    return (
                      <TableRow key={v.id} current={v.id === editingVariant?.id} data-testid="variant-row">
                        <TableCell place="name" className="w-full max-w-0">
                          {write ? <Link href={`${here}?panel=varian-${v.id}`} scroll={false} aria-label={`Ubah varian ${v.title}`} title={v.title} className="block truncate font-medium underline-offset-4 hover:underline">{v.title}</Link> : <span className="block truncate font-medium">{v.title}</span>}
                          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="min-w-0 truncate">{[v.color, v.size, v.sku && `SKU ${v.sku}`].filter(Boolean).map((t) => `${t} · `)}<span className="tabular-nums" data-testid="variant-catalog-id">{v.catalogId}</span></span>
                            <CopyButton value={v.catalogId} label={`ID varian ${v.title}`} />
                          </span>
                        </TableCell>
                        <TableCell place="amount" numeric>{write ? <CellEdit field="price" name={name} productId={p.id} variantId={v.id} value={v.price} /> : rupiah(v.price)}</TableCell>
                        <TableCell place="state" numeric className={soldOut ? "text-destructive" : undefined}>
                          <span className="text-xs text-muted-foreground sm:hidden">Stok </span>
                          <span data-testid="variant-stock">{!v.trackStock ? "Tak terbatas" : write && stockWrite ? <CellEdit field="stock" name={name} productId={p.id} variantId={v.id} value={v.stock} /> : angka(v.stock)}</span>
                          {soldOut && <StatusBadge label="Habis" tone="destructive" className="ml-1.5" />}
                        </TableCell>
                        {p.kind === "physical" && <TableCell numeric className="text-muted-foreground">{v.weightGrams ? `${angka(v.weightGrams)} g` : "–"}</TableCell>}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </ConsoleSection>

            <Panel>
              <div className="grid gap-2">
                <Label htmlFor="description">Deskripsi</Label>
                <Textarea id="description" name="description" rows={8} maxLength={5000} defaultValue={p.description} disabled={!write} />
              </div>
            </Panel>
          </div>

          <Panel className="gap-6">
            <Facts
              items={[
                ["Status", productStatusLabel[p.status]],
                ["Stok", <span key="stock" className="tabular-nums">{totalStock}</span>],
                [
                  "Koleksi",
                  collections.length ? (
                    <span key="collections" className="flex flex-wrap gap-x-3 gap-y-1">
                      {collections.map((c) => <Link key={c.id} href={`/seller/collections/${c.id}`} className="inline-flex min-h-6 items-center underline underline-offset-4">{c.title}</Link>)}
                    </span>
                  ) : "Belum masuk koleksi",
                ],
                // PR-12: the catalog id and the address stay visible and copyable; the id changes with nothing.
                [
                  "ID produk",
                  <span key="id" className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="tabular-nums" data-testid="product-id">{p.catalogId}</span>
                    <CopyButton value={p.catalogId} label="ID produk" />
                  </span>,
                ],
              ]}
            />
            <div className="grid gap-2">
              <Label htmlFor="slug">Alamat link</Label>
              <Input id="slug" name="slug" placeholder={p.catalogId} defaultValue={p.slug ?? ""} disabled={!write} aria-describedby="slug-help" />
              <div id="slug-help" className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                {p.status === "active" ? (
                  <a href={url} className="min-w-0 break-all underline underline-offset-4" data-testid="product-url">{path}</a>
                ) : (
                  <span className="min-w-0 break-all" data-testid="product-url">{path} (belum aktif)</span>
                )}
                <CopyButton value={url} label="alamat produk" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="kind">Jenis produk</Label>
              <NativeSelect key={p.kind} id="kind" name="kind" defaultValue={p.kind} disabled={!write || p.kindLocked} aria-describedby={p.kindLocked ? "kind-help" : undefined}>
                <option value="physical">Produk fisik</option>
                <option value="digital">Produk digital</option>
              </NativeSelect>
              {p.kindLocked && <p id="kind-help" className="text-xs text-muted-foreground">Dikunci karena sudah ada pesanan.</p>}
            </div>
          </Panel>
        </div>
        {write && <SaveBar>Simpan produk</SaveBar>}
      </form>
      {write && <ProductPhotoForm productId={p.id} />}

      {p.kind === "digital" && access && (
        <ConsoleSection
          id="akses-digital"
          title="Tautan & catatan akses produk digital"
          description="Tampil ke pembeli setelah pembayaran terverifikasi. Izin filenya tetap diatur di tempat penyimpananmu."
          data-testid="digital-access-section"
        >
          {access.items.length > 0 ? (
            <ol className="divide-y" data-testid="access-links-list">
              {access.items.map((item, idx) => (
                <li key={item.id} className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{item.label}</p>
                    <p className="line-clamp-2 font-mono text-xs break-all text-muted-foreground">{item.host} · {item.url}</p>
                  </div>
                  {write && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {idx > 0 && (
                        <form action={reorderAccessLinkAction.bind(null, p.id, item.id, "up")}>
                          <CsrfField />
                          <SubmitButton variant="outline" size="sm" aria-label={`Naikkan ${item.label}`}>Naik</SubmitButton>
                        </form>
                      )}
                      {idx < access.items.length - 1 && (
                        <form action={reorderAccessLinkAction.bind(null, p.id, item.id, "down")}>
                          <CsrfField />
                          <SubmitButton variant="outline" size="sm" aria-label={`Turunkan ${item.label}`}>Turun</SubmitButton>
                        </form>
                      )}
                      <form action={removeAccessLinkAction.bind(null, p.id, item.id)}>
                        <CsrfField />
                        <ConfirmSubmit variant="destructive" size="sm" title={`Hapus tautan “${item.label}”?`} message="Tautan ini tidak lagi tampil di pesanan digital baru.">
                          Hapus
                        </ConfirmSubmit>
                      </form>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <div data-testid="access-links-empty">
              <Nothing>Belum ada tautan. Isi minimal satu tautan atau catatan supaya produk bisa diaktifkan.</Nothing>
            </div>
          )}
          {write && access.items.length < ACCESS_LINKS_MAX && (
            <form action={addAccessLinkAction.bind(null, p.id)} className="grid gap-3" aria-label="Tambah tautan akses">
              <CsrfField />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="access-label">Label tautan</Label>
                  <Input id="access-label" name="label" required maxLength={120} placeholder="mis. Unduh E-Book (PDF)" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="access-url">Tautan https://</Label>
                  <Input id="access-url" name="url" type="url" required maxLength={2000} placeholder="https://drive.google.com/..." />
                </div>
              </div>
              <SubmitButton variant="outline" size="sm" className="justify-self-start" pendingText="Menambahkan…">Tambah tautan</SubmitButton>
            </form>
          )}
          <form action={saveAccessNoteAction.bind(null, p.id)} className="grid gap-2 pt-2" aria-label="Catatan akses produk digital">
            <CsrfField />
            <Label htmlFor="access-note">Catatan akses (opsional, teks polos)</Label>
            <Textarea id="access-note" name="note" rows={3} maxLength={5000} disabled={!write} defaultValue={access.note} placeholder="Petunjuk membuka file atau kontennya." />
            {write && <SubmitButton variant="outline" size="sm" className="justify-self-start" pendingText="Menyimpan…">Simpan catatan akses</SubmitButton>}
          </form>
        </ConsoleSection>
      )}

      {p.kind === "physical" && (
        <details id="atribut-katalog" open={openFeedAttributes} data-panel className="group scroll-mt-20 rounded-xl bg-card p-4 sm:p-5" data-testid="feed-attributes-section">
          <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <span className="text-base font-semibold">Atribut katalog iklan</span>
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="mt-4 grid gap-4">
            <form action={updateFeedAttributesAction.bind(null, p.id)} className="grid gap-4">
              <CsrfField />
              <fieldset disabled={!write} className="grid gap-4">
                <CategoryPicker initial={category ? { id: category.id, path: category.path } : null} suggestion={suggestion} />
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="grid content-start gap-2">
                    <Label htmlFor="brand">Merek</Label>
                    <Input id="brand" name="brand" maxLength={70} defaultValue={p.brand ?? ""} placeholder={scope.storeName} aria-describedby="brand-help" />
                    <p id="brand-help" className="text-xs text-muted-foreground">Kosong: nama toko.</p>
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor="gtin">GTIN / barcode</Label>
                    <Input id="gtin" name="gtin" inputMode="numeric" maxLength={20} defaultValue={p.gtin ?? ""} aria-describedby="gtin-help" className="tabular-nums" />
                    <p id="gtin-help" className="text-xs text-muted-foreground">8, 12, 13, atau 14 digit resmi GS1, bukan kode internal toko.</p>
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor="mpn">MPN</Label>
                    <Input id="mpn" name="mpn" maxLength={70} defaultValue={p.mpn ?? ""} aria-describedby="mpn-help" />
                    <p id="mpn-help" className="text-xs text-muted-foreground">Nomor part dari produsen.</p>
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor="gender">Gender</Label>
                    <NativeSelect id="gender" name="gender" defaultValue={p.gender ?? ""}>
                      <option value="">Tidak diisi</option>
                      <option value="female">Wanita</option>
                      <option value="male">Pria</option>
                      <option value="unisex">Unisex</option>
                    </NativeSelect>
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor="ageGroup">Kelompok usia</Label>
                    <NativeSelect id="ageGroup" name="ageGroup" defaultValue={p.ageGroup ?? ""}>
                      <option value="">Tidak diisi</option>
                      <option value="adult">Dewasa</option>
                      <option value="kids">Anak</option>
                      <option value="toddler">Balita</option>
                      <option value="infant">Bayi</option>
                      <option value="newborn">Bayi baru lahir</option>
                    </NativeSelect>
                  </div>
                </div>
              </fieldset>
              {write && (
                <div>
                  <SubmitButton variant="outline" size="sm">Simpan atribut katalog</SubmitButton>
                </div>
              )}
            </form>
          </div>
        </details>
      )}

      <ProductHistory rows={history} />

      {write && panel === "varian-banyak" && p.kind === "physical" && (
        <SidePanel name="varian-banyak" title="Tambah banyak varian" wide>
          <VariantBatch action={addVariantsAction.bind(null, p.id)} existing={p.variants.map((v) => ({ color: v.color, size: v.size }))} max={VARIANT_BATCH_MAX} minPrice={minPrice} />
        </SidePanel>
      )}
      {write && panel === "varian-baru" && (
        <SidePanel name="varian-baru" title="Tambah varian">
          <form action={addVariantAction.bind(null, p.id)} className={panelFormClass}>
            <CsrfField />
            <PanelBody>
              <VariantFields prefix="new_" productKind={p.kind} minPrice={minPrice} />
            </PanelBody>
            <PanelFooter>
              <SubmitButton pendingText="Menambahkan…">Tambah varian</SubmitButton>
            </PanelFooter>
          </form>
        </SidePanel>
      )}

      {editingVariant && (
        <SidePanel
          name={`varian-${editingVariant.id}`}
          title={`Ubah varian ${editingVariant.title}`}
        >
          <form key={editingVariant.id} action={updateVariantAction.bind(null, p.id, editingVariant.id)} className={panelFormClass}>
            <CsrfField />
            <PanelBody>
              <p className="text-xs text-muted-foreground">
                ID varian <span className="font-mono tabular-nums text-foreground">{editingVariant.catalogId}</span>
              </p>
              <VariantFields prefix={`v${editingVariant.id}_`} productKind={p.kind} d={editingVariant} minPrice={minPrice} />
            </PanelBody>
            <PanelFooter>
              <SubmitButton>Simpan varian</SubmitButton>
            </PanelFooter>
          </form>
        </SidePanel>
      )}

      {editingMedia && (
        <SidePanel
          name={`alt-${editingMedia.id}`}
          title={`Teks alternatif gambar ${editingMediaIndex + 1}`}
        >
          <form key={editingMedia.id} action={updateMediaAltAction.bind(null, p.id, editingMedia.id)} className={panelFormClass}>
            <CsrfField />
            <PanelBody>
              {/* eslint-disable-next-line @next/next/no-img-element -- seller preview from local disk */}
              <img
                src={`/seller/products/${p.id}/media/${editingMedia.id}?w=${mediaWidths(editingMedia.width)[0]}`}
                alt={editingMedia.alt || `Gambar ${editingMediaIndex + 1}`}
                width={editingMedia.width}
                height={editingMedia.height}
                className="size-24 rounded-md bg-muted object-cover"
              />
              <div className="grid gap-2">
                <Label htmlFor={`alt_${editingMedia.id}`}>Teks alternatif</Label>
                <Input id={`alt_${editingMedia.id}`} name={`alt_${editingMedia.id}`} maxLength={300} defaultValue={editingMedia.alt} placeholder="mis. Kaos hitam tampak depan" />
              </div>
            </PanelBody>
            <PanelFooter>
              <SubmitButton>Simpan</SubmitButton>
            </PanelFooter>
          </form>
        </SidePanel>
      )}
    </section>
  );
}
