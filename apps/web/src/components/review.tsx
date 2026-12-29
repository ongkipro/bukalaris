import { StarIcon } from "lucide-react";

/** The one colour of stars and rating bars (T-170): 3:1 on the ground of the page, less on --muted, so a star never sits on a tinted part. */
export const STAR = "fill-(--star) text-(--star)";

/** One rating out of five drawn stars: solid per point, outlined for the rest, and the value as text (`bare`: for screen readers only). */
export function Stars({ rating, bare = false }: { rating: number; bare?: boolean }) {
  return (
    <span className="relative inline-flex items-center gap-1.5 text-sm">
      <span className="inline-flex" aria-hidden>
        {Array.from({ length: 5 }, (_, i) => <StarIcon key={i} className={`size-4 ${i < rating ? STAR : "text-muted-foreground/60"}`} />)}
      </span>
      <span className={bare ? "sr-only" : "whitespace-nowrap tabular-nums"}>{rating} dari 5<span className="sr-only"> bintang</span></span>
    </span>
  );
}

/** The buyer's words and the seller's answer, as plain text. */
export function ReviewText({ body, reply, replyLabel = "Balasan penjual" }: { body: string; reply: string | null; replyLabel?: string }) {
  return (
    <>
      {body && <p className="text-sm leading-relaxed break-words whitespace-pre-line">{body}</p>}
      {reply && (
        <div className="grid gap-0.5 border-l-2 pl-3 text-sm leading-relaxed">
          <p className="font-medium">{replyLabel}</p>
          <p className="break-words whitespace-pre-line text-muted-foreground">{reply}</p>
        </div>
      )}
    </>
  );
}
