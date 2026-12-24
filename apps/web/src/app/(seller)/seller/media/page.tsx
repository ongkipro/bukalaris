import { Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FileField } from "@/components/file-field";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { pickerImage } from "@/lib/media-thumb";
import { can, listStoreImages, MEDIA_MAX_PER_STORE, type ImageUse } from "@bukalaris/db";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { removeImageAction, updateImageAltAction, uploadImageAction } from "./actions";

export const metadata = { title: "Gambar — Bukalaris" };

const usedIn = (uses: ImageUse[]) => (uses.length ? `Dipakai di ${uses.map((u) => (u.kind === "promo" ? "Halaman promo" : u.title)).join(", ")}` : "Belum dipakai");

/** SC-49 (C56): images that belong to the store, not to a product: banners and landing page pictures. */
export default async function StoreImagesPage({ searchParams }: PageProps<"/seller/media">) {
  const { error, saved, panel } = await searchParams;
  const scope = await sellerScope();
  const images = (await listStoreImages(scope)).map((i) => ({ ...i, src: pickerImage({ ...i, productTitle: null }).src }));
  const write = can(scope, "catalog.write");
  const editing = write ? images.find((i) => panel === `alt-${i.id}`) : undefined;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Gambar" description="Untuk banner dan landing page. Foto produk diatur di produknya." />
      <Notice error={error} saved={saved} />
      <Panel id="gambar" className="scroll-mt-24">
        {images.length === 0 ? (
          <EmptyState title="Belum ada gambar">Dipakai untuk banner dan landing page.</EmptyState>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4" data-testid="store-images">
            {images.map((i) => (
              <li key={i.id} className="grid min-w-0 content-start gap-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element -- our own media route at the smallest stored width */}
                <img src={i.src} alt={i.alt || `Gambar ${i.id}`} width={i.width} height={i.height} loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-lg bg-muted object-cover" />
                <div className="flex items-start justify-between gap-1">
                  <div className="grid min-w-0 flex-1 gap-0.5 pt-1 text-xs">
                    <p className="line-clamp-2 wrap-anywhere">{i.alt || <span className="italic text-muted-foreground">Tanpa teks alternatif</span>}</p>
                    <p className="wrap-anywhere text-muted-foreground">{usedIn(i.uses)}</p>
                  </div>
                  {write && (
                    <RowMenu
                      label={`Aksi ${i.alt || `gambar ${i.id}`}`}
                      items={[
                        { label: "Ubah teks alternatif", icon: <PencilIcon />, href: `/seller/media?panel=alt-${i.id}` },
                        i.uses.length === 0 && {
                          label: "Hapus gambar",
                          icon: <Trash2Icon />,
                          action: removeImageAction.bind(null, i.id),
                          danger: true,
                          separated: true,
                          confirm: { title: "Hapus gambar ini?", message: "Gambar yang dihapus tidak bisa dikembalikan.", label: "Hapus gambar" },
                        },
                      ]}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {write && images.length < MEDIA_MAX_PER_STORE && (
          <form action={uploadImageAction} className="grid gap-4 sm:max-w-md">
            <CsrfField />
            <FileField name="file" label="Gambar baru" required hint={`JPG, PNG, atau WebP, maks. 5 MB. ${images.length} dari ${MEDIA_MAX_PER_STORE} gambar.`} />
            <div className="grid min-w-0 gap-2">
              <Label htmlFor="alt">Teks alternatif</Label>
              <Input id="alt" name="alt" maxLength={300} placeholder="Apa yang terlihat di gambar" />
            </div>
            <SubmitButton variant="outline" className="justify-self-start" pendingText="Mengunggah…">Unggah gambar</SubmitButton>
          </form>
        )}
      </Panel>
      {editing && (
        <SidePanel name={`alt-${editing.id}`} title="Teks alternatif">
          <form key={editing.id} action={updateImageAltAction.bind(null, editing.id)} className={panelFormClass}>
            <CsrfField />
            <PanelBody>
              {/* eslint-disable-next-line @next/next/no-img-element -- our own media route at the smallest stored width */}
              <img src={editing.src} alt="" width={editing.width} height={editing.height} className="aspect-[4/3] w-40 rounded-md bg-muted object-cover" />
              <div className="grid gap-2">
                <Label htmlFor="edit-alt">Teks alternatif</Label>
                <Input id="edit-alt" name="alt" maxLength={300} defaultValue={editing.alt} placeholder="Apa yang terlihat di gambar" />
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
