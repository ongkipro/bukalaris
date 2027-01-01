import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { ReviewText, STAR, Stars } from "@/components/review";
import { SubmitButton } from "@/components/submit-button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { REVIEW_TEXT_MAX, type BuyerReviewLine, type ReviewStatus } from "@bukalaris/db";
import { StarIcon } from "lucide-react";
import { reviewByLinkAction } from "./actions";

const STATE: Record<ReviewStatus, string> = {
  waiting: "Menunggu persetujuan penjual sebelum tampil di halaman produk.",
  shown: "Tampil di halaman produk.",
  hidden: "Tidak ditampilkan penjual di halaman produk.",
};

/**
 * T-170: the buyer's reviews on the signed page of a completed order, one per line. Plain forms that work without scripts; a review stays open for
 * changes until the seller answers it. `notice`: the result of this section's own form.
 */
export function OrderReviews({ token, lines, notice, className }: { token: string; lines: BuyerReviewLine[]; notice: { error?: string | string[]; saved?: string | string[] }; className: string }) {
  const first = lines.find((l) => !l.review)?.variantId;
  return (
    <section id="ulasan" aria-labelledby="ulasan-heading" className={className} data-testid="review-section">
      <div className="grid gap-1">
        <h2 id="ulasan-heading" className="text-base font-semibold">Ulasan produk</h2>
        <p className="text-muted-foreground">Ceritakan barang yang kamu terima. Di halaman produk namamu disingkat, misalnya “Budi S.”.</p>
      </div>
      <Notice {...notice} savedText="Ulasanmu tersimpan." />
      <ul className="divide-y">
        {lines.map(({ variantId, productTitle, variantTitle, review }) => (
          <li key={variantId} className="grid grid-cols-1 gap-3 py-4 first:pt-0 last:pb-0" data-testid="review-line">
            <p className="font-medium break-words">{productTitle} · {variantTitle}</p>
            {review && (
              <div className="grid gap-2">
                <Stars rating={review.rating} />
                <ReviewText body={review.body} reply={review.reply} />
                <p className="text-xs text-muted-foreground" data-testid="review-state">{STATE[review.status]}</p>
              </div>
            )}
            {!review?.reply && (
              <details open={variantId === first}>
                <summary className="inline-flex min-h-11 w-fit cursor-pointer list-none items-center rounded-lg border border-(--button-border) bg-background px-3.5 text-sm font-medium hover:bg-muted sm:min-h-9">{review ? "Ubah ulasan" : "Tulis ulasan"}</summary>
                <KeepForm action={reviewByLinkAction.bind(null, token, variantId)} className="grid grid-cols-1 gap-4 pt-3" aria-label={`Ulasan ${productTitle} ${variantTitle}`}>
                  <fieldset>
                    <legend className="mb-2 font-medium">Nilai <span className="font-normal text-muted-foreground">(1 buruk, 5 sangat bagus)</span></legend>
                    <div className="grid max-w-xs grid-cols-5 gap-2">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <label key={n} className="relative flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-input tabular-nums has-checked:border-foreground has-checked:font-bold has-checked:ring-1 has-checked:ring-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
                          <input type="radio" name="rating" value={n} required defaultChecked={review?.rating === n} className="sr-only" />
                          <StarIcon className={`size-4 ${STAR}`} aria-hidden />
                          {n}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`ulasan-${variantId}`}>Ceritamu (opsional)</Label>
                    <Textarea id={`ulasan-${variantId}`} name="body" rows={3} maxLength={REVIEW_TEXT_MAX} defaultValue={review?.body} aria-describedby={`ulasan-${variantId}-help`} />
                    <p id={`ulasan-${variantId}-help`} className="text-xs text-muted-foreground">Maksimal 1.000 karakter. Jangan tulis nomor HP atau alamat: ulasan dibaca semua orang.</p>
                  </div>
                  <SubmitButton className="w-full sm:w-fit" pendingText="Mengirim…">{review ? "Simpan ulasan" : "Kirim ulasan"}</SubmitButton>
                </KeepForm>
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
