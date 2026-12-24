import { HOST_STORE_HEADER } from "@/lib/host-header";
import { headers } from "next/headers";
import { StoreHomeLink } from "./_components/store-home-link";

/** Inside the store shell: a missing product/collection/page keeps the store navigation. */
export default async function StoreNotFound() {
  const viaHost = (await headers()).has(HOST_STORE_HEADER);
  return (
    <section className="mx-auto grid max-w-md justify-items-center gap-2 py-12 text-center @2xl:py-20">
      <h1 className="text-2xl font-semibold tracking-tight">Halaman tidak ditemukan</h1>
      <p className="text-pretty text-muted-foreground">Mungkin sudah dihapus, atau alamatnya salah ketik.</p>
      <StoreHomeLink viaHost={viaHost} />
    </section>
  );
}
