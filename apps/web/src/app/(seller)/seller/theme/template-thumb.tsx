import type { Template } from "@bukalaris/db";

const card = "fill-muted";
const ink = "fill-foreground";

const DRAWING: Record<Template, React.ReactNode> = {
  // Name and search on the left, a line of offers, a dense grid of square photos.
  etalase: (
    <>
      <rect x="12" y="10" width="44" height="6" rx="2" className={ink} />
      <rect x="150" y="9" width="46" height="8" rx="4" className={card} />
      <rect x="202" y="9" width="26" height="8" rx="4" className="fill-primary" />
      <line x1="0" y1="24" x2="240" y2="24" className="stroke-border" />
      <rect x="12" y="31" width="216" height="26" rx="4" className="fill-primary/15" />
      <rect x="20" y="38" width="52" height="5" rx="2" className={ink} />
      <rect x="20" y="47" width="30" height="4" rx="2" className="fill-primary" />
      {[12, 68, 124, 180].map((x) => (
        <g key={x}>
          <rect x={x} y="65" width="48" height="48" rx="4" className={card} />
          <rect x={x} y="118" width="38" height="4" rx="1.5" className="fill-foreground/70" />
          <rect x={x} y="126" width="26" height="5" rx="1.5" className={ink} />
          <rect x={x} y="139" width="48" height="40" rx="4" className={card} />
        </g>
      ))}
    </>
  ),
  // The name in the middle, one large picture, tall photos with air around them.
  minimalis: (
    <>
      <rect x="94" y="8" width="52" height="6" rx="1" className={ink} />
      <rect x="12" y="9" width="12" height="4" className={card} />
      <rect x="216" y="9" width="12" height="4" className={card} />
      <line x1="0" y1="22" x2="240" y2="22" className="stroke-border" />
      <rect x="0" y="22" width="240" height="66" className={card} />
      <rect x="82" y="44" width="76" height="6" className={ink} />
      <rect x="102" y="58" width="36" height="9" className="fill-primary" />
      {[20, 90, 160].map((x) => (
        <g key={x}>
          <rect x={x} y="102" width="60" height="54" className={card} />
          <rect x={x} y="160" width="40" height="3.5" className="fill-foreground/70" />
        </g>
      ))}
    </>
  ),
  // A wide search field over a wall of photos in their own height.
  galeri: (
    <>
      <circle cx="19" cy="13" r="7" className="fill-primary" />
      <rect x="36" y="6" width="168" height="14" rx="7" className={card} />
      <circle cx="221" cy="13" r="6" className={card} />
      {[[12, 34], [50, 28], [82, 40], [126, 30]].map(([x, w]) => <rect key={x} x={x} y="27" width={w} height="9" rx="4.5" className={x === 12 ? ink : card} />)}
      {([[12, [[43, 58], [107, 70]]], [68, [[43, 82], [131, 46]]], [124, [[43, 44], [93, 84]]], [180, [[43, 70], [119, 58]]]] as const).flatMap(([x, tiles]) => tiles.map(([y, h]) => <rect key={`${x} ${y}`} x={x} y={y} width="48" height={h} rx="8" className={card} />))}
    </>
  ),
};

/** A theme drawn in few lines, in the buyer's tokens and the store's accent. */
export const TemplateThumb = ({ template, accent }: { template: Template; accent: string }) => (
  <div aria-hidden data-store-accent={accent === "ink" ? undefined : accent} className="storefront-tokens overflow-hidden rounded-lg border bg-background">
    <svg viewBox="0 0 240 168" className="block w-full">{DRAWING[template]}</svg>
  </div>
);
