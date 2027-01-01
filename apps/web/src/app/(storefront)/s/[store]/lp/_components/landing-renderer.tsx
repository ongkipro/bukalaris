import { MarkdownLite } from "@/app/(storefront)/s/[store]/(shop)/_components/markdown-lite";
import { Countdown } from "@/app/(storefront)/s/[store]/(shop)/promo/countdown";
import { tanggal } from "@/lib/format";
import { mediaSrcSet, type LogoImage } from "@/lib/media";
import type { BrowserSignals, LandingBlock, ResolvedLanding, StoreMedia } from "@bukalaris/db";
import { PauseNotice, pausedText } from "@/components/store-pause";
import { NoPhoto } from "@/components/dummy-image";
import { StoreLogo } from "@/components/store-logo";
import { CheckIcon, XIcon, ZapIcon } from "lucide-react";
import Link from "next/link";
import "../lp.css";
import { OrderForm } from "./order-form";
import { LandingVideo } from "./video";

/**
 * Independent LP renderer (ARCH-4 "Independent LP Renderer", UI-6): one reading column, its
 * own tokens from the document's design settings, no storefront header/footer/theme. Used by
 * the public route (published revision) and the seller preview (draft) with different image
 * resolvers and order-form modes, so what the seller previews is what buyers get.
 */
export function LandingRenderer({
  lp,
  storeName,
  storeHome,
  logo,
  imageSrc,
  order,
  paused,
  error,
}: {
  lp: ResolvedLanding;
  storeName: string;
  /** Link back to the store (host root or /s/<slug>). */
  storeHome: string;
  logo?: LogoImage | null;
  imageSrc: (m: StoreMedia) => string;
  order: { store: string; signals: BrowserSignals | null } & ({ action: (f: FormData) => Promise<void>; preview?: false } | { action?: undefined; preview: true });
  /** R-05: the store takes no orders now; the page stays readable. */
  paused?: { until: string; message: string | null };
  error?: string;
}) {
  const { design, blocks } = lp.document;
  const hasOrder = blocks.some((b) => b.type === "order") && lp.product !== null;
  const img = (id: number | null) => (id ? lp.media.get(id) : undefined);
  const Img: ImgFn = ({ media, label, priority, half }) =>
    media ? (
      // eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off
      <img src={imageSrc(media)} srcSet={mediaSrcSet(imageSrc(media), media.width)} sizes={half ? "(min-width: 44rem) 296px, 100vw" : "(min-width: 44rem) 704px, 100vw"} alt={media.alt} width={media.width} height={media.height} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : "auto"} className="lp-img block" />
    ) : (
      <div role="img" aria-label={label} className="lp-img flex aspect-[4/3] items-center justify-center">
        <NoPhoto className="size-24 opacity-40" />
      </div>
    );

  return (
    <div className="lp flex min-w-0 flex-1 flex-col wrap-anywhere" data-accent={design.accent} data-scale={design.fontScale} data-testid="lp-root">
      <a href="#lp-main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2">Langsung ke konten</a>
      <div className="lp-page">
      <header className="sticky top-0 z-20 border-b border-black/10 bg-white/95 backdrop-blur supports-backdrop-filter:bg-white/85">
        <div className="lp-wrap flex items-center justify-between gap-3 py-3">
          <Link href={storeHome} className="lp-brand lp-sm inline-flex min-h-11 min-w-0 items-center truncate py-1 font-semibold">
            {logo ? <StoreLogo logo={logo} storeName={storeName} testId="lp-store-logo" priority logoClass="h-8 w-auto max-w-36 rounded-md object-contain" /> : <span className="truncate">{storeName}</span>}
          </Link>
          {!paused && hasOrder && <a href="#order" className="lp-btn lp-sm shrink-0">Pesan</a>}
        </div>
      </header>
      <main id="lp-main" tabIndex={-1} className="flex-1">
        {paused && <PauseNotice {...paused} className="lp-wrap lp-sm lp-soft grid gap-0.5 py-3" />}
        {error && !blocks.some((b) => b.type === "order") && <div className="lp-wrap py-4"><OrderError>{error}</OrderError></div>}
        {blocks.map((b, i) => (
          <Block key={b.id} block={b} first={i === 0} hasOrder={hasOrder} img={img} Img={Img} imageSrc={imageSrc} lp={lp} order={order} error={error} paused={paused && pausedText(paused.until)} storeHome={storeHome} />
        ))}
      </main>
      <footer className="lp-wrap lp-xs lp-muted flex flex-wrap items-center justify-between gap-2 border-t py-6">
        <Link href={storeHome} className="lp-link inline-flex min-h-6 items-center py-1">{storeName}</Link>
        <span>Ditenagai Bukalaris</span>
      </footer>
      </div>
    </div>
  );
}

const OrderError = ({ children }: { children: string }) => <p role="alert" className="lp-sm rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-red-800">{children}</p>;

/** The flash sale that ends first, said once above the choices; each choice shows its own price. */
function FlashNote({ variants }: { variants: NonNullable<ResolvedLanding["product"]>["variants"] }) {
  const sales = variants.flatMap((v) => (v.sale ? [v.sale] : [])).sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime());
  const next = sales[0];
  return next && (
    <p className="lp-sm group flex flex-wrap items-center gap-x-1.5 gap-y-1" data-testid="lp-flash">
      <ZapIcon aria-hidden className="lp-accent-text size-4 shrink-0 fill-current" />
      {/* The end as a date until the countdown runs, and for good without JavaScript. Once the sale is over the countdown says so alone. */}
      <span className="group-has-[[data-testid=countdown]:not([role=timer])]:hidden"><strong>Flash sale</strong> berakhir</span>
      <span className="group-has-[[data-testid=countdown]]:hidden">{tanggal(next.endsAt)}</span>
      <Countdown endsAtIso={next.endsAt.toISOString()} />
    </p>
  );
}

/** One line of a list block: its mark, what it says and, when the seller wrote one, the explanation. */
const Point = ({ title, body, mark }: { title: string; body: string; mark: React.ReactNode }) => (
  <li className="flex items-start gap-3">
    {mark}
    <div className="grid min-w-0 gap-1">
      <strong className={body ? "font-semibold" : "font-medium"}>{title}</strong>
      {body && <p className="lp-sm lp-muted">{body}</p>}
    </div>
  </li>
);

/** `half`: in one of two columns on a wide page. */
type ImgFn = (p: { media: StoreMedia | undefined; label: string; priority?: boolean; half?: boolean }) => React.ReactNode;

function Block({
  block: b,
  first,
  hasOrder,
  img,
  Img,
  imageSrc,
  lp,
  order,
  error,
  paused,
  storeHome,
}: {
  block: LandingBlock;
  first: boolean;
  hasOrder: boolean;
  img: (id: number | null) => StoreMedia | undefined;
  Img: ImgFn;
  imageSrc: (m: StoreMedia) => string;
  lp: ResolvedLanding;
  order: Parameters<typeof LandingRenderer>[0]["order"];
  /** Why the last try to order failed; said where the buyer is sent back to. */
  error: string | undefined;
  paused: string | undefined;
  storeHome: string;
}) {
  switch (b.type) {
    case "hero":
      return (
        <section className={b.mediaId ? "lp-sec lp-sec-media" : "lp-sec"} aria-labelledby={`h-${b.id}`}>
          <div className="lp-wrap grid gap-3">
            <h1 id={`h-${b.id}`} className="lp-h1">{b.headline}</h1>
            {b.subheadline && <p className="lp-lead">{b.subheadline}</p>}
          </div>
          {b.mediaId && <Img media={img(b.mediaId)} label="Gambar utama belum tersedia" priority={first} />}
        </section>
      );
    case "text":
      return (
        <section className="lp-sec">
          <div className="lp-wrap"><MarkdownLite body={b.body} /></div>
        </section>
      );
    case "image":
      return (
        <figure className="lp-media">
          <Img media={img(b.mediaId)} label={b.caption || "Gambar belum tersedia"} />
          {b.caption && <figcaption className="lp-wrap lp-sm lp-muted">{b.caption}</figcaption>}
        </figure>
      );
    case "video": {
      const cover = img(b.mediaId);
      return b.videoId && (
        <section className="lp-media">
          <LandingVideo id={b.videoId} title={b.title} portrait={b.portrait} cover={cover && { src: imageSrc(cover), srcSet: mediaSrcSet(imageSrc(cover), cover.width), width: cover.width, height: cover.height }} />
        </section>
      );
    }
    case "signs":
      return (
        <section className="lp-sec lp-tint" aria-labelledby={b.title ? `h-${b.id}` : undefined}>
          <div className="lp-wrap grid gap-5">
            {b.title && <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>}
            <ul className="grid gap-4">
              {b.items.map((it, i) => <Point key={i} {...it} mark={<XIcon aria-hidden className="lp-muted mt-0.5 size-5 shrink-0" />} />)}
            </ul>
          </div>
        </section>
      );
    case "steps":
      return (
        <section className="lp-sec" aria-labelledby={b.title ? `h-${b.id}` : undefined}>
          <div className="lp-wrap grid gap-5">
            {b.title && <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>}
            {/* role: Safari drops list semantics from a list without markers. */}
            <ol role="list" className="grid gap-5">
              {b.items.map((it, i) => <Point key={i} {...it} mark={<span className="lp-step">{i + 1}</span>} />)}
            </ol>
          </div>
        </section>
      );
    case "guarantee":
      return (
        <section className="lp-sec" aria-labelledby={b.title ? `h-${b.id}` : undefined}>
          <div className="lp-wrap grid gap-5">
            {b.title && <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>}
            <ul className="lp-guarantee">
              {b.items.map((it, i) => (
                <li key={i}>
                  <strong className="font-semibold">{it.title}</strong>
                  {it.body && <p className="lp-sm lp-muted">{it.body}</p>}
                </li>
              ))}
            </ul>
          </div>
        </section>
      );
    case "benefits":
      return (
        <section className="lp-sec" aria-labelledby={b.title ? `h-${b.id}` : undefined}>
          <div className="lp-wrap grid gap-5">
            {b.title && <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>}
            <ul className="grid gap-x-8 gap-y-5 @[40rem]:grid-cols-2">
              {b.items.map((it, i) => <Point key={i} {...it} mark={<CheckIcon aria-hidden className="lp-accent-text mt-0.5 size-5 shrink-0" />} />)}
            </ul>
          </div>
        </section>
      );
    case "testimonials":
      return (
        <section className="lp-sec lp-tint" aria-labelledby={b.title ? `h-${b.id}` : undefined}>
          <div className="lp-wrap grid gap-5">
            {b.title && <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>}
            <ul className={`grid gap-6 ${b.items.length > 1 ? "@[40rem]:grid-cols-2 @[40rem]:gap-8" : ""}`}>
              {b.items.map((it, i) => (
                <li key={i} className="grid content-start gap-1">
                  {img(it.mediaId) && <div className="lp-face"><Img media={img(it.mediaId)} label="" half={b.items.length > 1} /></div>}
                  <blockquote className="text-pretty">“{it.quote}”</blockquote>
                  {(it.name || it.note) && (
                    <p className="lp-sm">
                      {it.name && <strong className="font-semibold">{it.name}</strong>}
                      {it.note && <span className="lp-muted">{it.name && " · "}{it.note}</span>}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      );
    case "faq":
      return (
        <section className="lp-sec" aria-labelledby={b.title ? `h-${b.id}` : undefined}>
          <div className="lp-wrap grid gap-5">
            {b.title && <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>}
            <div className="lp-faq">
              {b.items.map((it, i) => (
                <details key={i}>
                  <summary>{it.q}</summary>
                  <MarkdownLite body={it.a} className="lp-sm" />
                </details>
              ))}
            </div>
          </div>
        </section>
      );
    case "cta":
      return (
        <section className="lp-sec">
          <div className="lp-wrap grid justify-items-start gap-3">
            {b.note && <p className="lp-lead">{b.note}</p>}
            {!paused && (hasOrder ? <a href="#order" className="lp-btn">{b.label}</a> : <span className="lp-btn" aria-disabled="true">{b.label}</span>)}
          </div>
        </section>
      );
    case "order": {
      const p = lp.product;
      return (
        <section id="order" className="lp-sec scroll-mt-20" aria-labelledby={`h-${b.id}`}>
          <div className="lp-wrap grid gap-5">
            <div className="grid gap-1">
              <h2 id={`h-${b.id}`} className="lp-h2">{b.title}</h2>
              {p && <p className="lp-muted">{p.title}</p>}
              {p?.status === "active" && <FlashNote variants={p.variants} />}
              {b.note && <p className="lp-sm lp-muted">{b.note}</p>}
            </div>
            {error && <OrderError>{error}</OrderError>}
            {!p || p.status !== "active" ? (
              <div role="status" className="lp-soft grid gap-2 rounded-xl p-4">
                <p className="font-medium">Produk ini sedang tidak tersedia.</p>
                {!order.preview && (
                  <Link href={storeHome} className="lp-link lp-sm inline-flex min-h-8 w-fit items-center">Lihat produk lain di toko</Link>
                )}
              </div>
            ) : order.preview ? (
              <>
                <OrderForm store={order.store} productKind={p.kind} variants={p.variants} signals={null} preview />
                <p id="lp-preview-note" className="lp-xs lp-muted">Pratinjau: tombol pemesanan nonaktif.</p>
              </>
            ) : (
              <OrderForm action={order.action} store={order.store} storeHome={storeHome} product={p.catalogId} productKind={p.kind} variants={p.variants} signals={order.signals} paused={paused} />
            )}
          </div>
        </section>
      );
    }
  }
}
