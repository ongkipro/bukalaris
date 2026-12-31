import { rupiah, tanggal } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { can, shippingSync, type SellerScope } from "@bukalaris/db";
import Link from "next/link";

/**
 * R-07, N-09: the balance of the store's own Mengantar account as Bukalaris read it last, with the time of that reading. Only for who manages that
 * account; nothing without one. A reading from before the present account was confirmed may be of another account, so it counts as none.
 */
export async function CourierBalance({ scope }: { scope: SellerScope }) {
  if (!can(scope, "shipping.manage")) return null;
  const { connected, dedicated, mirror } = await shippingSync(scope);
  if (!connected) return null;
  const read = mirror.readAt && mirror.balanceIdr !== null && dedicated.confirmedAt && mirror.readAt >= dedicated.confirmedAt ? mirror.readAt : null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="courier-balance">
      Saldo Mengantar{" "}
      {read ? <><strong className="font-semibold text-foreground tabular-nums">{rupiah(mirror.balanceIdr!)}</strong>, dibaca <time dateTime={read.toISOString()}>{tanggal(read)}</time></> : "belum dibaca"}.{" "}
      <Link href="/seller/shipping/account#money" className={`${inlineLinkClass} max-sm:min-h-11`}>{read ? "Rincian" : "Periksa akun"}</Link>
    </p>
  );
}
