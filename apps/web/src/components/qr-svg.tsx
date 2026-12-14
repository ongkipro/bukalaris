import { encode } from "uqr";

/**
 * A QR code as plain SVG (T-78, T-17): no canvas, no image request, the value only becomes module geometry, never markup. Four-module quiet
 * zone, black on a white plate so it still scans in dark mode. Returns null when the value is too long for any QR version; callers always
 * show a copyable text fallback next to it. Pure, so it renders on the server (QRIS) and in client components (TOTP enrolment).
 */
export function QrSvg({ value, label, testId, className = "size-60 max-w-full rounded-md border" }: { value: string; label: string; testId?: string; className?: string }) {
  let qr: ReturnType<typeof encode>;
  try {
    qr = encode(value, { ecc: "M", border: 4 });
  } catch {
    return null;
  }
  // One sub-path per horizontal run of dark modules keeps the markup small.
  let d = "";
  qr.data.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const start = x;
      while (row[x + 1]) x++;
      d += `M${start} ${y}h${x - start + 1}v1H${start}z`;
    }
  });
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" className={className} data-testid={testId}>
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
