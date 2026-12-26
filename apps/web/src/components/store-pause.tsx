import { tanggalIso } from "@/lib/format";
import { reopensOn } from "@bukalaris/db";

/** What a buyer reads where the order buttons were while the store is paused (R-05). */
export const pausedText = (closedUntil: string) => `Belum bisa dipesan. Toko buka lagi ${tanggalIso(reopensOn(closedUntil))}.`;

/** The holiday pause at the top of the store's own pages. The seller's message is their plain text, marked as theirs; platform pages show the date only (D-53). */
export const PauseNotice = ({ until, message, className }: { until: string; message: string | null; className: string }) => (
  <div role="status" className={className} data-testid="store-paused">
    <p className="font-semibold">Toko tutup sampai {tanggalIso(until)}, buka lagi {tanggalIso(reopensOn(until))}.</p>
    {message && <p className="[overflow-wrap:anywhere]">Pesan penjual: {message}</p>}
  </div>
);
