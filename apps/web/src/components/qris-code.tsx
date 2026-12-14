import { CopyButton } from "@/components/copy-button";
import { QrSvg } from "@/components/qr-svg";
import { rupiah } from "@/lib/format";

/** QRIS payload as a scannable code (UX-12, T-78) drawn by `QrSvg`; the raw payload stays below as the copy fallback. */
export function QrisCode({ payload, totalIdr, testId }: { payload: string; totalIdr: number; testId: string }) {
  const name = `Kode QRIS untuk membayar ${rupiah(totalIdr)}`;
  const image = QrSvg({ value: payload, label: name, testId: `${testId}-image` });
  const qr = image !== null;
  return (
    <figure className="grid justify-items-start gap-2">
      {image}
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
