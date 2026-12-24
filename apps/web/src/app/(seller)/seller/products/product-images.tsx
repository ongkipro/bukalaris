import { Nothing } from "@/components/console-section";
import { RowMenu } from "@/components/row-menu";
import { CsrfField } from "@/lib/auth-csrf-form";
import { MEDIA_MAX_PER_PRODUCT, mediaWidths } from "@bukalaris/db";
import { ArrowUpIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { PhotoUpload } from "./photo-upload";
import { moveMediaUpAction, removeMediaAction, uploadMediaAction } from "./media-actions";

type Img = { id: number; alt: string; width: number; height: number; position: number };

export function ProductImages({ productId, images, write = true }: { productId: number; images: Img[]; write?: boolean }) {
  return (
    <div id="gambar" className="grid scroll-mt-24 gap-4">
      {images.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4" data-testid="product-images">
          {images.map((img, i) => (
            <li key={img.id} className="grid content-start gap-1.5">
              <div className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- seller preview from local disk */}
                <img
                  src={`/seller/products/${productId}/media/${img.id}?w=${mediaWidths(img.width)[0]}`}
                  alt={img.alt || `Gambar ${i + 1}`}
                  width={img.width}
                  height={img.height}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />
                {i === 0 && (
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-foreground/80 px-1.5 py-0.5 text-xs font-medium text-background">
                    Sampul
                  </span>
                )}
              </div>
              <div className="flex items-start justify-between gap-1">
                <p className="line-clamp-2 min-w-0 flex-1 pt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]" title={img.alt || undefined}>{img.alt}</p>
                {write && (
                  <RowMenu
                    label={`Aksi gambar ${i + 1}`}
                    items={[
                      { label: img.alt ? "Ubah teks alternatif" : "Tulis teks alternatif", icon: <PencilIcon />, href: `/seller/products/${productId}?panel=alt-${img.id}` },
                      i > 0 && { label: "Naikkan urutan", icon: <ArrowUpIcon />, action: moveMediaUpAction.bind(null, productId, img.id) },
                      {
                        label: "Hapus gambar",
                        icon: <Trash2Icon />,
                        action: removeMediaAction.bind(null, productId, img.id),
                        danger: true,
                        separated: true,
                        confirm: {
                          title: `Hapus gambar ${i + 1}?`,
                          message: `Gambar${img.alt ? ` (${img.alt})` : ""} hilang dari toko dan tidak bisa dikembalikan.`,
                          label: "Hapus gambar",
                        },
                      },
                    ]}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div data-testid="product-images">
          <Nothing>Belum ada foto.</Nothing>
        </div>
      )}
      {write && images.length < MEDIA_MAX_PER_PRODUCT && <PhotoUpload productId={productId} left={MEDIA_MAX_PER_PRODUCT - images.length} />}
    </div>
  );
}

/** The form of `PhotoUpload`; it stands outside the product's own form. */
export const ProductPhotoForm = ({ productId }: { productId: number }) => <form id="unggah-foto" action={uploadMediaAction.bind(null, productId)}><CsrfField /></form>;
