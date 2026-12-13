import { encode } from "uqr";
import { CopyButton } from "@/components/copy-button";
import { rupiah } from "@/lib/format";

/**
 * QRIS payload drawn as a server-rendered SVG (UX-12, T-78): no client script, and the payload only
 * becomes module geometry, never markup. Four-module quiet zone, black on a white plate so the code
 * still scans in dark mode; the raw payload stays below as the copy fallback.
 */
export function QrisCode({ payload, totalIdr, testId }: { payload: string; totalIdr: number; testId: string }) {
  let qr: ReturnType<typeof encode> | null = null;
  try {
    qr = encode(payload, { ecc: "M", border: 4 });
  } catch {
    // A provider payload too long for any QR version: no image, the copy fallback below still works (never a page error).
  }
  // One sub-path per horizontal run of dark modules keeps the markup small.
  let d = "";
  qr?.data.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x++;
      d += `M${start} ${y}h${x - start + 1}v1H${start}z`;
    }
  });
  const size = qr?.size ?? 0;
  const name = `Kode QRIS untuk membayar ${rupiah(totalIdr)}`;
  return (
    <figure className="grid justify-items-start gap-2">
      {qr && <svg
        role="img"
        aria-label={name}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="size-60 max-w-full rounded-md border"
        data-testid={`${testId}-image`}
      >
        <rect width={size} height={size} fill="#fff" />
        <path d={d} fill="#000" />
      </svg>}
      <figcaption className="text-sm">{qr ? "Pindai dengan aplikasi bank atau e-wallet" : "Kode QR tidak dapat ditampilkan; salin kode QRIS di bawah ke aplikasi pembayaran"} · total <strong className="tabular-nums">{rupiah(totalIdr)}</strong></figcaption>
      <details className="w-full text-sm" open={!qr}>
        <summary className="inline-flex min-h-6 cursor-pointer items-center underline underline-offset-4">Tidak bisa memindai? Salin kode QRIS</summary>
        <div className="mt-1 grid gap-1">
          <textarea readOnly rows={3} defaultValue={payload} aria-label="Isi kode QRIS" className="w-full rounded-md border bg-muted/40 p-2 font-mono text-base md:text-xs" data-testid={testId} />
          <CopyButton value={payload} label="kode QRIS" />
        </div>
      </details>
    </figure>
  );
}
