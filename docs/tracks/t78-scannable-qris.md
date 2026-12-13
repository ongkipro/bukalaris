# T-78 — Scannable QRIS instruction (2026-12-13)

Branch `task/t78-scannable-qris`. Primary requirement PR-4; constraints UX-12, NFR-3, BILL-2, BILL-7, UI-10.

## What changed

- `apps/web/src/components/qris-code.tsx` (new, server component): encodes the stored QRIS payload with `uqr` (`ecc: "M"`, `border: 4` = four-module quiet zone) and draws the module matrix as one SVG `<path>`. The payload becomes geometry only, never markup or `dangerouslySetInnerHTML`; no client script for the image. Black on a white plate so it scans in dark mode; `role="img"` with the accessible name `Kode QRIS untuk membayar <total>`; a caption repeats the total; the raw payload stays as a copy fallback (read-only textarea + `CopyButton`) behind a `<details>` disclosure.
- Used on SF-08 `/checkout/confirmation`, the signed order-status page `/o/<token>` (own-account AutoLaris orders, T-106) and the seller subscription payment panel (`/seller/billing/...`, `_payment.tsx`). The surrounding sections already show the total including the admin fee and the WIB expiry; they are unchanged.

## Dependencies (native-first)

- `uqr` 0.1.3 (runtime, zero dependencies): no platform API renders a QR code; a hand-written encoder (Reed-Solomon, masking, version selection) is several hundred lines of money-adjacent code with no benefit. Only `encode()` is used; the SVG is drawn in React so the library never emits markup.
- `jsqr` 1.4.0 and `pngjs` 7.0.0 (+ `@types/pngjs`), dev only: the E2E decodes an element screenshot (what a phone camera sees) back to text. Chromium on Linux has no `BarcodeDetector`.

## Evidence (observed 2026-12-13)

- `pnpm lint`, `pnpm typecheck`, `pnpm build`: clean.
- Playwright `e2e/t49.spec.ts e2e/t50.spec.ts` on `mobile-320` and `desktop` (1440 px; the config's wide project): 12/12 passed. New assertions: the confirmation QR image (`payment-qr-image`) and the billing QR image (`billing-qr-image`) decode to the stored payload byte for byte (`"000201010212\n  QRIS-BYTES-UNCHANGED-6304ABCD "`, newline and trailing space included); the accessible name carries the total shown in `payment-total` (which the existing test ties to `payment_attempt.total_idr`) and `Rp 175.000` on the invoice (`subscription_payment_attempt.total_idr = 175000`); no horizontal scroll at 320 px.
- Mutation check: encoding `payload.trim()` instead of `payload` made `t49.spec.ts:41 [desktop]` fail on the decode assertion (Expected/Received differ); restored, passes.
- Screenshots: `docs/evidence/t78/` (confirmation and invoice, 320 px and desktop), reviewed by eye: quiet zone visible, caption with total, disclosure for the copy fallback.

## Self-review fixes (2026-12-14)

- `encode()` throws `RangeError` on a payload too long for any QR version (checked: 5 000 characters). The payload comes from the provider, so that would have turned the confirmation, order-status and invoice pages into an error page. Now the image is omitted, the caption says so and the copy fallback opens by default.
- The SVG path drew one square per dark module; it now draws one sub-path per horizontal run, which keeps the server HTML small for large versions. The decode assertions still pass, so the geometry is unchanged.

## Not covered

- `/o/<token>` uses the same component, but no E2E places a QRIS order on an own-account AutoLaris store (t106 uses `VABCA`); that render is covered at component level only.
- Real-device scanning with a banking app needs a real QRIS payload from a sandbox account (provider fact, open).
