import { Stars } from "@/components/review";
import { Thumb } from "@/components/thumb";
import { coverThumb } from "@/lib/media-thumb";
import type { Cover, listReviews } from "@bukalaris/db";
import Link from "next/link";
import { angka } from "./kpi";

type Review = Awaited<ReturnType<typeof listReviews>>["reviews"][number];

const ago = (min: number) => (min < 1 ? "baru saja" : min < 60 ? `${min} mnt lalu` : min < 1440 ? `${Math.floor(min / 60)} jam lalu` : `${angka(Math.floor(min / 1440))} hari lalu`);

/** The newest reviews; the row opens the list of its kind, where they are shown, hidden and answered. */
export const RecentReviews = ({ reviews, covers, now }: { reviews: readonly Review[]; covers: ReadonlyMap<number, Cover>; now: Date }) => (
  <ul className="grid content-start max-xl:divide-y xl:grid-cols-3 xl:gap-x-10" data-testid="recent-reviews">
    {reviews.map((r) => (
      <li key={r.id} className="group/review relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 text-sm max-xl:py-3 max-xl:first:pt-0 max-xl:last:pb-0 max-sm:nth-[2]:border-b-0 max-sm:nth-[n+3]:hidden">
        <Thumb seed={r.productId} src={coverThumb(r.productId, covers.get(r.productId))} className="size-16 rounded-lg" />
        <span className="grid min-w-0 content-start gap-1">
        <span className="flex min-w-0 items-center justify-between gap-3">
          <Link href={r.status === "waiting" ? "/seller/customers/reviews?status=waiting" : "/seller/customers/reviews"} className="truncate font-medium underline-offset-4 group-hover/review:underline after:absolute after:inset-0 after:rounded-md">{r.productTitle}</Link>
          
        </span>
        <Stars rating={r.rating} />
        {r.body && <span className="line-clamp-2">{r.body}</span>}
        <span className="text-xs text-muted-foreground tabular-nums">{r.buyerName ?? "Pembeli"} · {ago(Math.floor((now.getTime() - r.createdAt.getTime()) / 60_000))}{r.status === "waiting" && " · menunggu diperiksa"}</span>
        </span>
      </li>
    ))}
  </ul>
);
