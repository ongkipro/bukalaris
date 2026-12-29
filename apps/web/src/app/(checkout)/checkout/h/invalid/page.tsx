import { BuyerFrame } from "@/components/buyer-frame";
import { HostStoreWayOut } from "@/components/store-way-out";
import { Link2OffIcon } from "lucide-react";

const DEAD = { title: "Tautan checkout tidak berlaku", text: "Tautan ini sudah dipakai, kedaluwarsa, atau keranjangnya sudah di-checkout. Kembali ke toko dan mulai checkout lagi." };
/** `?nanti`: the link was not checked (T-90), so nothing here may call it dead. */
const LATER = { title: "Tautan belum bisa dibuka", text: "Layanan sedang sibuk. Buka lagi tautan yang sama beberapa menit lagi." };
const copy = async (q: Promise<Record<string, unknown>>) => ("nanti" in (await q) ? LATER : DEAD);

export const generateMetadata = async ({ searchParams }: PageProps<"/checkout/h/invalid">) => ({ title: (await copy(searchParams)).title });

/** Safe landing for an unknown, expired or already-used checkout handoff: no cart, no session. */
export default async function InvalidHandoffPage({ searchParams }: PageProps<"/checkout/h/invalid">) {
  const { title, text } = await copy(searchParams);
  return (
    <BuyerFrame narrow>
      <section role="alert" className="grid justify-items-center gap-3 rounded-xl border bg-background p-6 text-center sm:p-8">
        <span aria-hidden className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
          <Link2OffIcon className="size-6" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{text}</p>
        <HostStoreWayOut />
      </section>
    </BuyerFrame>
  );
}
