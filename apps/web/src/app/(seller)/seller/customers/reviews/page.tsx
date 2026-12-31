import { OlderPager } from "@/components/pager";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { HashTarget } from "@/components/hash-target";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { ReviewText, Stars } from "@/components/review";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { SortMenu } from "@/components/sort-menu";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, nilai, tanggal } from "@/lib/format";
import { can, listReviews, REVIEW_STATUSES, REVIEW_TEXT_MAX, type ReviewStatus } from "@bukalaris/db";
import { EyeIcon, EyeOffIcon, ListChecksIcon, StarIcon } from "lucide-react";
import Link from "next/link";
import { parseId } from "../../orders/status";
import { undoAction } from "../../undo";
import { answerReviewAction, reviewsAutoShowAction, reviewStatusAction } from "./actions";
import { ReplyForm } from "./reply-form";

export const metadata = { title: "Ulasan — Bukalaris" };

const LIST = "/seller/customers/reviews";
const STATUS: Record<ReviewStatus, { label: string; tone: "warning" | "success" | "outline" }> = {
  waiting: { label: "Menunggu", tone: "warning" },
  shown: { label: "Tampil", tone: "success" },
  hidden: { label: "Disembunyikan", tone: "outline" },
};
const SAVED: Record<string, string> = {
  urung: "Perubahan diurungkan.",
  reply: "Balasan tersimpan.",
  "auto-on": "Ulasan baru langsung tampil.",
  "auto-off": "Ulasan baru menunggu persetujuanmu.",
};
const RATINGS = ["5", "4", "3", "2", "1"].map((value) => ({ value, label: `${value} bintang` }));
const isStatus = (s: unknown): s is ReviewStatus => typeof s === "string" && (REVIEW_STATUSES as readonly string[]).includes(s);

/** Product reviews (T-170): show, hide and answer. The buyer's rating and words are only read here. */
export default async function ReviewsPage({ searchParams }: PageProps<"/seller/customers/reviews">) {
  const sp = await searchParams;
  const status = isStatus(sp.status) ? sp.status : undefined;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const rating = RATINGS.some((x) => x.value === sp.rating) ? String(sp.rating) : "";
  const cursor = typeof sp.cursor === "string" ? parseId(sp.cursor) : NaN;
  const before = Number.isSafeInteger(cursor) ? cursor : undefined;
  const sort = sp.sort === "oldest" ? "oldest" : undefined;
  const scope = await sellerScope();
  const { reviews, nextCursor, counts, autoShow, found, average } = await listReviews(scope, { status, q, rating: rating ? Number(rating) : undefined, before, oldest: !!sort });
  const write = can(scope, "catalog.write");
  const total = counts.waiting + counts.shown + counts.hidden;
  const href = (over: Record<string, string | number | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ status, q, rating, sort, ...over }).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };
  const narrowed = !!(status || q || rating);
  const firstWaiting = reviews.find((r) => r.status === "waiting");
  const here = href({ cursor: before });
  const answering = write ? reviews.find((r) => sp.panel === `balas-${r.id}`) : undefined;
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;

  return (
    <section className="grid gap-6">
      <HashTarget />
      <PageHeader
        title="Ulasan"
        more={[
          write && {
            label: autoShow ? "Cek ulasan baru dulu" : "Langsung tampilkan ulasan baru",
            icon: autoShow ? <ListChecksIcon /> : <EyeIcon />,
            note: autoShow ? "Sekarang langsung tampil" : "Sekarang menunggu persetujuanmu",
            action: reviewsAutoShowAction.bind(null, !autoShow, here),
          },
        ]}
      />
      <Notice error={sp.error} saved={saved ? "1" : sp.saved} savedText={saved} undo={undoAction} />
      {(total > 0 || narrowed) && (
        <div className="grid gap-4">
          <FilterTabs
            label="Filter status ulasan"
            current={status ?? ""}
            items={[{ value: "", label: "Semua", href: href({ status: undefined }), count: total }, ...REVIEW_STATUSES.map((s) => ({ value: s, label: STATUS[s].label, href: href({ status: s }), count: counts[s] }))]}
          />
          <ListToolbar key={status} action={LIST} keep={{ status, sort }} found={{ count: found, noun: "ulasan" }} search={{ value: q, label: "Cari ulasan", placeholder: "Cari isi, produk, nama, atau nomor pesanan" }} filters={[{ name: "rating", label: "Bintang", icon: <StarIcon />, value: rating, options: RATINGS }]}>
            <SortMenu value={sort ?? ""} options={[{ value: "", label: "Terbaru dulu", href: href({ sort: undefined }) }, { value: "oldest", label: "Terlama dulu", href: href({ sort: "oldest" }) }]} />
          </ListToolbar>
          {average !== null && <p className="text-sm text-muted-foreground" data-testid="review-average">Rata-rata <strong className="font-semibold text-foreground tabular-nums">{nilai(average)}</strong> dari {angka(found)} ulasan</p>}
        </div>
      )}
      {reviews.length === 0 ? (
        total > 0 && !q && !rating && status === "waiting" ? (
          <EmptyState
            kind="done"
            title="Tidak ada ulasan yang menunggu"
            action={<Link href={LIST} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>Lihat semua ulasan</Link>}
          />
        ) : total > 0 || narrowed ? (
          <EmptyState filtered title={q ? `Tidak ada ulasan yang cocok dengan “${q}”` : status === "waiting" ? "Tidak ada ulasan yang menunggu" : "Tidak ada ulasan di sini"} action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua ulasan</Link>} />
        ) : (
          <EmptyState pose="people" title="Belum ada ulasan">Pembeli bisa menulis ulasan setelah pesanannya selesai.</EmptyState>
        )
      ) : (
        <Table cards>
          <caption className="sr-only">Daftar ulasan</caption>
          <TableHeader>
            <TableRow>
              <TableHead className="w-2/3 min-w-56">Ulasan</TableHead>
              <TableHead className="w-1/3 min-w-40">Produk</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Langkah berikutnya</span></TableHead>
              <TableHead><span className="sr-only">Tindakan lain</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reviews.map((r, i) => {
              // Out of this tab the row is gone, so the reader comes back to the one that takes its place.
              const decide = (to: "shown" | "hidden") => reviewStatusAction.bind(null, r.id, to, r.updatedAt.toISOString(), here, !status || status === to ? r.id : ((reviews[i + 1] ?? reviews[i - 1])?.id ?? NaN));
              return (
                <TableRow key={r.id} id={`ulasan-${r.id}`} className="scroll-mt-28" data-testid="review-row">
                  <TableCell place="name" className="align-top whitespace-normal">
                    <div className="grid max-w-prose gap-1.5 font-normal whitespace-normal">
                      <Stars rating={r.rating} />
                      <ReviewText body={r.body} reply={r.reply} replyLabel="Balasan toko" />
                      <p className="text-xs text-muted-foreground">
                        {r.buyerName ?? "Pembeli"} · <time dateTime={r.createdAt.toISOString()}>{tanggal(r.createdAt)}</time>
                        <span className="sm:hidden"> · <Link href={`/seller/products/${r.productId}`} className="inline! underline underline-offset-4">{r.productTitle}</Link> · <Link href={`/seller/orders/${r.orderId}`} className="inline! underline underline-offset-4">#{r.orderId}</Link></span>
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">
                    <Link href={`/seller/products/${r.productId}`} className="font-medium break-words underline-offset-4 hover:underline">{r.productTitle}</Link>
                    <span className="block text-xs text-muted-foreground">{r.variantTitle} · <Link href={`/seller/orders/${r.orderId}`} className="tabular-nums underline-offset-4 hover:underline">Pesanan #{r.orderId}</Link></span>
                  </TableCell>
                  <TableCell place="state" className="align-top"><StatusBadge {...STATUS[r.status]} data-testid="review-status" /></TableCell>
                  <TableCell place="step" className="text-right align-top">
                    {write && <div className="flex flex-wrap justify-end gap-2 max-sm:*:flex-1 md:flex-nowrap">
                    {r.status === "waiting" && (
                      <form action={decide("shown")}>
                        <CsrfField />
                        <SubmitButton size="sm" variant={r === firstWaiting ? "default" : "outline"} className="max-sm:h-11 max-sm:w-full">Tampilkan<span className="sr-only"> ulasan pesanan #{r.orderId}</span></SubmitButton>
                      </form>
                    )}
                    <Link href={href({ cursor: before, panel: `balas-${r.id}` })} scroll={false} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>{r.reply ? "Ubah balasan" : "Balas"}<span className="sr-only"> ulasan pesanan #{r.orderId}</span></Link>
                    </div>}
                  </TableCell>
                  <TableCell place="menu" className="pl-0 text-right align-top">
                    {write && (
                      <RowMenu
                        label={`Aksi lain untuk ulasan ${r.productTitle} ${r.variantTitle}, pesanan #${r.orderId}`}
                        items={[
                          r.status === "hidden" && { label: "Tampilkan", icon: <EyeIcon />, action: decide("shown") },
                          r.status !== "hidden" && { label: "Sembunyikan", icon: <EyeOffIcon />, action: decide("hidden") },
                        ]}
                      />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {answering && (
        <SidePanel name={`balas-${answering.id}`} title={answering.reply ? "Ubah balasan" : "Balas ulasan"} description="Balasan tampil publik, dan pembeli tidak bisa mengubah ulasannya lagi.">
          <ReplyForm key={answering.id} action={answerReviewAction.bind(null, answering.id, answering.updatedAt.toISOString(), here)} reply={answering.reply} max={REVIEW_TEXT_MAX}>
            <div className="grid gap-2">
              <Stars rating={answering.rating} />
              <ReviewText body={answering.body} reply={null} />
              <p className="text-xs text-muted-foreground">{answering.buyerName ?? "Pembeli"} · {answering.productTitle}</p>
            </div>
          </ReplyForm>
        </SidePanel>
      )}
      <OlderPager newest={before ? href() : undefined} older={nextCursor ? href({ cursor: nextCursor }) : undefined} noun="ulasan" {...(sort && { labels: ["Kembali ke terlama", "Ulasan lebih baru"] as const })} />
    </section>
  );
}
