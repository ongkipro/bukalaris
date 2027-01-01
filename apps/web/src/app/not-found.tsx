import { CopyButton } from "@/components/copy-button";
import { buttonVariants } from "@/components/ui/button";
import { REQUEST_ID_HEADER } from "@/lib/request-id";
import { hostStoreScope } from "@/lib/storefront";
import { hostRootsFromEnv, resolveHostSurface, surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { headers } from "next/headers";
import Link from "next/link";

export const metadata = { title: "Halaman tidak ditemukan — Bukalaris" };

/** Root 404 for unmatched URLs and `notFound()` (unknown/suspended store, missing product). */
export default async function NotFound() {
  const h = await headers();
  const requestId = h.get(REQUEST_ID_HEADER);
  // "/" of these hosts is this very page: the checkout host, a name nobody uses, and a store that is not open.
  const { kind } = resolveHostSurface(h.get("host"), hostRootsFromEnv());
  const noHome = kind === "checkout" || kind === "unknown" || kind === "reserved_unused" || (await hostStoreScope().catch(() => undefined)) === null;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Halaman tidak ditemukan</h1>
      <p className="text-muted-foreground">Alamat ini tidak ada, sudah dipindahkan, atau toko ini sedang tidak tersedia.</p>
      <dl className="rounded-lg border p-4 text-sm">
        <dt className="text-muted-foreground">Kode permintaan</dt>
        <dd className="mt-0.5 flex flex-wrap items-center gap-2">
          <span className="font-mono break-all" data-testid="request-id">{requestId ?? "—"}</span>
          {requestId && <CopyButton value={requestId} label="kode permintaan" daily />}
        </dd>
      </dl>
      {noHome
        ? <a href={surfaceOriginsFromEnv().platformOrigin} className={buttonVariants({ variant: "outline" }) + " w-fit"}>Ke Bukalaris</a>
        : <Link href="/" className={buttonVariants({ variant: "outline" }) + " w-fit"}>Ke beranda</Link>}
    </main>
  );
}
