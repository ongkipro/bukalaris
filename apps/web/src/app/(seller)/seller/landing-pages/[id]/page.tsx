import { LandingRenderer } from "@/app/(storefront)/s/[store]/lp/_components/landing-renderer";
import { ConsoleSection, Facts, Nothing, Panel } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Disclosure } from "@/components/disclosure";
import { FormGuard } from "@/components/form-guard";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PlainActions } from "@/components/plain-actions";
import { RowMenu } from "@/components/row-menu";
import { StatusBadge } from "@/components/status-badge";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { logoImage } from "@/lib/media";
import { pickerImage } from "@/lib/media-thumb";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { can, getDraftLandingPage, getLandingPage, getStoreSettings, listOrderableProducts, listStoreMedia, LP_FONT_SCALES } from "@bukalaris/db";
import { CopyPlusIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { duplicateLandingPageAction, publishAction, unpublishAction, updateSettingsAction } from "../actions";
import { AddBlockForm, BlockForm, BlockRow } from "../block-editor";
import { AccentChoice } from "../../accent-choice";
import { accentLabel, blockLabel, fontScaleLabel } from "../labels";

const savedText: Record<string, string> = { "1": "Tersimpan.", duplicate: "Salinan ini masih draf.", published: "Landing page terbit.", unpublished: "Landing page ditarik dari toko. Draf tetap tersimpan." };

/** SC-15: Landing Page Builder editor — settings, ordered blocks, preview, publish/unpublish. */
export default async function LandingPageEditor({ params, searchParams }: PageProps<"/seller/landing-pages/[id]">) {
  const { id } = await params;
  const { error, saved, panel } = await searchParams;
  const scope = await sellerScope();
  const pageId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const p = Number.isSafeInteger(pageId) ? await getLandingPage(scope, pageId) : null;
  if (!p) notFound();
  const write = can(scope, "catalog.write");
  const [media, products, drawn, settings] = await Promise.all([listStoreMedia(scope), listOrderableProducts(scope), getDraftLandingPage(scope, p.id), getStoreSettings(scope)]);
  const logo = settings.logo ? logoImage("/seller/settings", settings.logo) : null;
  const url = await storefrontUrl(scope.storeSlug, `/lp/${p.slug}`);
  const live = p.status === "published";
  const upToDate = live && p.publishedRevisionId === p.draftRevisionId;
  const ctx = { pageId: p.id, expectedRevisionId: p.draft.id, media: media.map(pickerImage), products, write };
  const hasOrder = p.draft.document.blocks.some((b) => b.type === "order");
  const editingIndex = typeof panel === "string" ? p.draft.document.blocks.findIndex((b) => `blok-${b.id}` === panel) : -1;
  const editing = p.draft.document.blocks[editingIndex];
  const order = p.draft.document.blocks.find((b) => b.type === "order");
  /** Why "Terbitkan" would do nothing or be refused now. */
  const blocked = upToDate ? "Sudah terbit" : !p.draft.document.blocks.length ? "Belum ada blok" : order && products.find((x) => x.id === order.productId)?.status !== "active" ? "Produknya belum aktif" : null;
  const savedKey = typeof saved === "string" ? saved : undefined;

  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        back={{ href: "/seller/landing-pages", label: "Semua landing page" }}
        title={p.title}
        badge={
          <span className="flex flex-wrap gap-1.5">
            <StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />
            {live && !upToDate && <StatusBadge label="Draf belum terbit" tone="warning" />}
          </span>
        }
        description={
          live && (
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5" data-testid="lp-live-link">
              <a href={url} className="inline-flex min-h-6 min-w-0 items-center text-foreground underline underline-offset-4">{url}</a>
              <CopyButton value={url} label="alamat landing page" />
            </span>
          )
        }
        action={
          <>
            <Link href={`/seller/landing-pages/${p.id}/preview`} className={buttonVariants({ variant: "outline" })}>
              <EyeIcon data-icon="inline-start" aria-hidden />Pratinjau draf
            </Link>
            {write && (
              <RowMenu
                text="Lainnya"
                label={`Aksi lain untuk ${p.title}`}
                items={[{ label: "Duplikat", icon: <CopyPlusIcon />, action: duplicateLandingPageAction.bind(null, p.id) }, live && { label: "Tarik dari toko", icon: <EyeOffIcon />, danger: true, action: unpublishAction.bind(null, p.id), confirm: { title: `Tarik “${p.title}” dari toko?`, message: "Alamatnya tidak bisa dibuka lagi. Draf tetap tersimpan.", label: "Tarik dari toko" } }]}
              />
            )}
            {write && (
              <form action={publishAction.bind(null, p.id)} className="flex flex-wrap items-center gap-2">
                <CsrfField />
                <input type="hidden" name="expectedRevisionId" value={p.draft.id} />
                {blocked && <span id="publish-why" className="text-sm text-muted-foreground">{blocked}</span>}
                <SubmitButton pendingText="Menerbitkan…" disabled={blocked !== null} aria-describedby={blocked ? "publish-why" : undefined}>Terbitkan</SubmitButton>
              </form>
            )}
          </>
        }
      />
      <Notice error={error} saved={savedKey} savedText={savedText[savedKey ?? "1"] ?? "Tersimpan."} />
      {write && <PlainActions items={[{ label: "Duplikat", action: duplicateLandingPageAction.bind(null, p.id) }, live && { label: "Tarik dari toko", action: unpublishAction.bind(null, p.id) }]} />}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 gap-6">
          <ConsoleSection id="blok" title={`Blok (${p.draft.document.blocks.length})`}>
            {p.draft.document.blocks.length === 0 ? (
              <Nothing>Belum ada blok. Mulai dari judul utama dan bagian pemesanan.</Nothing>
            ) : (
              <div className="-mt-3 divide-y">
                {p.draft.document.blocks.map((b, i) => (
                  <BlockRow key={b.id} block={b} index={i} count={p.draft.document.blocks.length} ctx={ctx} />
                ))}
              </div>
            )}
            {write && <AddBlockForm pageId={p.id} expectedRevisionId={p.draft.id} hasOrder={hasOrder} />}
            {!hasOrder && <p className="text-xs text-muted-foreground">Tombol baru tampil setelah ada bagian pemesanan.</p>}
          </ConsoleSection>
          <Panel id="pengaturan" className="scroll-mt-24">
            <Disclosure title="Pengaturan halaman" meta={`${accentLabel[p.draft.document.design.accent]}, huruf ${fontScaleLabel[p.draft.document.design.fontScale].toLowerCase()}, /lp/${p.slug}`}>
              <KeepForm action={updateSettingsAction.bind(null, p.id)} className="grid gap-4">
                <input type="hidden" name="expectedRevisionId" value={p.draft.id} />
                <fieldset disabled={!write} className="grid gap-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="title">Judul</Label>
                      <Input id="title" name="title" required maxLength={200} defaultValue={p.title} />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="slug">Alamat link</Label>
                      <Input id="slug" name="slug" required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={p.slug} readOnly={live} aria-describedby={live ? "slug-help" : undefined} />
                      {live && <p id="slug-help" className="text-xs text-muted-foreground">Dikunci selama terbit, supaya link iklan tidak mati. Untuk alamat lain, pakai Duplikat lalu ubah alamat salinannya.</p>}
                    </div>
                  </div>
                  <fieldset className="grid gap-2">
                    <legend className="mb-1 text-sm font-medium">Warna aksen</legend>
                    <AccentChoice value={p.draft.document.design.accent} of="landing" />
                  </fieldset>
                  <div className="grid gap-2 sm:max-w-xs">
                    <Label htmlFor="fontScale">Ukuran huruf</Label>
                    <NativeSelect key={p.draft.document.design.fontScale} id="fontScale" name="fontScale" defaultValue={p.draft.document.design.fontScale}>
                      {LP_FONT_SCALES.map((s) => (
                        <option key={s} value={s}>{fontScaleLabel[s]}</option>
                      ))}
                    </NativeSelect>
                  </div>
                </fieldset>
                {write && (
                  <div>
                    <SubmitButton variant="outline">Simpan pengaturan</SubmitButton>
                    <FormGuard />
                  </div>
                )}
              </KeepForm>
              <Facts
                columns={2}
                items={[
                  !live && ["Alamat setelah terbit", <span key="url" className="break-all">{url}</span>],
                  [
                    "ID halaman",
                    <span key="id" className="inline-flex items-center gap-1.5">
                      <span className="tabular-nums" data-testid="lp-id">{p.id}</span>
                      <CopyButton value={String(p.id)} label="ID landing page" />
                    </span>,
                  ],
                ]}
              />
            </Disclosure>
          </Panel>
          <p className="text-xs text-muted-foreground tabular-nums">
            Draf revisi <span data-testid="draft-revision">{p.draft.revisionNumber}</span>, {tanggal(p.draft.createdAt)}{p.published && `. Yang terbit revisi ${p.published.revisionNumber}.`}
          </p>
        </div>
        {/* The saved draft as a phone shows it: the storefront's own renderer, drawn by the server in the page. `inert` makes it a picture; the frame scrolls. */}
        {drawn && (
          <aside className="sticky top-20 hidden gap-3 lg:grid">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">Pratinjau di HP</h2>
              {live && !upToDate && <StatusBadge label="Draf belum terbit" tone="warning" />}
              <Link href={`/seller/landing-pages/${p.id}/preview`} className="ml-auto text-sm font-medium text-primary underline-offset-4 hover:underline">Layar penuh</Link>
            </div>
            <div role="region" aria-label="Pratinjau di HP" tabIndex={0} className="storefront-tokens max-h-[calc(100dvh-9rem)] overflow-y-auto rounded-2xl border bg-background text-foreground">
              <div inert data-testid="lp-phone" className="flex">
                <LandingRenderer
                  lp={drawn}
                  storeName={scope.storeName}
                  storeHome={await storefrontUrl(scope.storeSlug)}
                  logo={logo}
                  imageSrc={(m) => (m.productId === null ? `/seller/media/${m.id}` : `/seller/products/${m.productId}/media/${m.id}`)}
                  order={{ store: scope.storeSlug, signals: null, preview: true }}
                />
              </div>
            </div>
          </aside>
        )}
      </div>

      {editing && (
        <SidePanel name={`blok-${editing.id}`} wide title={`${write ? "Ubah" : "Isi"} blok ${editingIndex + 1}: ${blockLabel[editing.type]}`}>
          <BlockForm key={editing.id} block={editing} index={editingIndex} ctx={ctx} />
        </SidePanel>
      )}
    </section>
  );
}
