import { BrandShell } from "@/components/brand-shell";
import { buttonVariants } from "@/components/ui/button";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { cn } from "cn";

// The sign-in link points at the Seller Admin origin (APP_ORIGIN), read per request: the apex itself serves no `/login` (DOM-5).
export const dynamic = "force-dynamic";

/** WEB-01 (D-57): the brand, what Bukalaris is in two sentences from docs/02-PRD.md, and the sellers' way in. Nothing else is claimed. */
export default function Home() {
  const login = `${surfaceOriginsFromEnv(process.env).appOrigin}/login`;
  return (
    <BrandShell column="max-w-3xl">
      <main className="flex flex-1 flex-col justify-center px-4 py-10">
        <div className="mx-auto grid w-full max-w-3xl gap-6">
          <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">Buka toko langsung laris</h1>
          <div className="grid max-w-prose gap-3 text-base text-pretty text-muted-foreground sm:text-lg">
            <p>
              Bukalaris adalah tempat penjual di Indonesia membuka toko online: profil toko, katalog dan stok, halaman toko, metode
              pengiriman dan pembayaran, sampai pengelolaan pesanan.
            </p>
            <p>Uang pembeli dan uang COD masuk ke penjual. Bukalaris tidak memegang uang penjual dan hanya menarik biaya langganan.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={login} className={cn(buttonVariants({ size: "lg" }), "h-10 px-5 text-base")}>
              Masuk
            </a>
            <p className="text-sm text-muted-foreground">Untuk penjual yang sudah punya akun.</p>
          </div>
        </div>
      </main>
    </BrandShell>
  );
}
