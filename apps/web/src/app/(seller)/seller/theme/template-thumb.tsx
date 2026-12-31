import type { Template } from "@bukalaris/db";

const card = "fill-muted";
const ink = "fill-foreground";

type Photo = (at: { i: number; x: number; y: number; w: number; h: number; r?: number }) => React.ReactNode;

const DRAWING: Partial<Record<Template, (photo: Photo) => React.ReactNode>> = {
  // Name and search on the left, a line of offers, a dense grid of square photos.
  etalase: (photo) => (
    <>
      <rect x="12" y="10" width="44" height="6" rx="2" className={ink} />
      <rect x="150" y="9" width="46" height="8" rx="4" className={card} />
      <rect x="202" y="9" width="26" height="8" rx="4" className="fill-primary" />
      <line x1="0" y1="24" x2="240" y2="24" className="stroke-border" />
      <rect x="12" y="31" width="216" height="26" rx="4" className="fill-primary/15" />
      <rect x="20" y="38" width="52" height="5" rx="2" className={ink} />
      <rect x="20" y="47" width="30" height="4" rx="2" className="fill-primary" />
      {[12, 68, 124, 180].map((x, i) => (
        <g key={x}>
          {photo({ i, x, y: 65, w: 48, h: 48, r: 4 })}
          <rect x={x} y="118" width="38" height="4" rx="1.5" className="fill-foreground/70" />
          <rect x={x} y="126" width="26" height="5" rx="1.5" className={ink} />
          {photo({ i: i + 4, x, y: 139, w: 48, h: 48, r: 4 })}
        </g>
      ))}
    </>
  ),
  // The name in the middle, one large picture, tall photos with air around them.
  minimalis: (photo) => (
    <>
      <rect x="94" y="8" width="52" height="6" rx="1" className={ink} />
      <rect x="12" y="9" width="12" height="4" className={card} />
      <rect x="216" y="9" width="12" height="4" className={card} />
      <line x1="0" y1="22" x2="240" y2="22" className="stroke-border" />
      <rect x="0" y="22" width="240" height="66" className={card} />
      {photo({ i: 0, x: 148, y: 22, w: 92, h: 66 })}
      <rect x="20" y="44" width="76" height="6" className={ink} />
      <rect x="20" y="58" width="36" height="9" className="fill-primary" />
      {[20, 90, 160].map((x, i) => (
        <g key={x}>
          {photo({ i: i + 1, x, y: 102, w: 60, h: 54 })}
          <rect x={x} y="160" width="40" height="3.5" className="fill-foreground/70" />
        </g>
      ))}
    </>
  ),
  // A wide search field over a wall of photos in their own height.
  galeri: (photo) => (
    <>
      <circle cx="19" cy="13" r="7" className="fill-primary" />
      <rect x="36" y="6" width="168" height="14" rx="7" className={card} />
      <circle cx="221" cy="13" r="6" className={card} />
      {[[12, 34], [50, 28], [82, 40], [126, 30]].map(([x, w]) => <rect key={x} x={x} y="27" width={w} height="9" rx="4.5" className={x === 12 ? ink : card} />)}
      {([[12, [[43, 58], [107, 70]]], [68, [[43, 82], [131, 46]]], [124, [[43, 44], [93, 84]]], [180, [[43, 70], [119, 58]]]] as const).flatMap(([x, tiles], col) => tiles.map(([y, h], row) => <g key={`${x} ${y}`}>{photo({ i: col + row * 4, x, y, w: 48, h, r: 8 })}</g>))}
    </>
  ),
};

/** A theme drawn in few lines, in the buyer's tokens and the store's accent, with the store's own product photos (`photos`, small ones) where the theme shows products. */
export const TemplateThumb = ({ template, accent, photos }: { template: Template; accent: string; photos: readonly string[] }) => (
  <div aria-hidden data-store-accent={accent === "ink" ? undefined : accent} className="storefront-tokens overflow-hidden rounded-lg border bg-background">
    <svg viewBox="0 0 240 168" className="block w-full">{(DRAWING[template] ?? DRAWING.etalase)!(({ i, x, y, w, h, r = 0 }) => (
      <>
        <rect x={x} y={y} width={w} height={h} rx={r} className={card} />
        {photos.length > 0 && <image href={photos[i % photos.length]} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid slice" className={r === 8 ? "[clip-path:inset(0_round_8px)]" : r ? "[clip-path:inset(0_round_4px)]" : undefined} />}
      </>
    ))}</svg>
  </div>
);
