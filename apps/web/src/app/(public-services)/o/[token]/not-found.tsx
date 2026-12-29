import { BuyerFrame } from "@/components/buyer-frame";
import { HostStoreWayOut } from "@/components/store-way-out";
import { Link2OffIcon } from "lucide-react";

/** Expired, tampered or unknown order link (T-36): a plain 404 with a safe message, no detail about why. */
export default function OrderLinkNotFound() {
  return (
    <BuyerFrame narrow>
      <section className="grid justify-items-center gap-3 rounded-xl border bg-background p-6 text-center sm:p-8" aria-labelledby="link-invalid">
        <span aria-hidden className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <Link2OffIcon className="size-6" />
        </span>
        <h1 id="link-invalid" className="text-2xl font-semibold tracking-tight">Tautan tidak berlaku</h1>
        <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
          Tautan status pesanan ini tidak valid atau sudah kedaluwarsa. Gunakan tautan dari email terbarumu, atau hubungi penjual.
        </p>
        <HostStoreWayOut />
      </section>
    </BuyerFrame>
  );
}
