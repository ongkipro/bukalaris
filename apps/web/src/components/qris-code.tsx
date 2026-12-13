import { encode } from "uqr";
import { CopyButton } from "@/components/copy-button";
import { rupiah } from "@/lib/format";

/**
 * QRIS payload drawn as a server-rendered SVG (UX-12, T-78): no client script, and the payload only
 * becomes module geometry, never markup. Four-module quiet zone, black on a white plate so the code
 * still scans in dark mode; the raw payload stays below as the copy fallback.
 */
export function QrisCode({ payload, totalIdr, testId }: { payload: string; totalIdr: number; testId: string }) {
  const { data, size } = encode(payload, { ecc: "M", border: 4 });
  let d = "";
  data.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x} ${y}h1v1h-1z`; }));
  const name = `Kode QRIS untuk membayar ${rupiah(totalIdr)}`;
  return (
    <figure className="grid justify-items-start gap-2">
      <svg
        role="img"
        aria-label={name}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="size-60 max-w-full rounded-md border"
        data-testid={`${testId}-image`}
      >
        <rect width={size} height={size} fill="#fff" />
        <path d={d} fill="#000" />
      </svg>
      <figcaption className="text-sm">Pindai dengan aplikasi bank atau e-wallet · total <strong className="tabular-nums">{rupiah(totalIdr)}</strong></figcaption>
      <details className="w-full text-sm">
        <summary className="inline-flex min-h-6 cursor-pointer items-center underline underline-offset-4">Tidak bisa memindai? Salin kode QRIS</summary>
        <div className="mt-1 grid gap-1">
          <textarea readOnly rows={3} defaultValue={payload} aria-label="Isi kode QRIS" className="w-full rounded-md border bg-muted/40 p-2 font-mono text-base md:text-xs" data-testid={testId} />
          <CopyButton value={payload} label="kode QRIS" />
        </div>
      </details>
    </figure>
  );
}
