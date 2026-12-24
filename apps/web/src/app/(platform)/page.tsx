import sellerHome from "@/components/landing/seller.webp";
import storeHome from "@/components/landing/store.webp";
import { buttonVariants } from "@/components/ui/button";
import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { cn } from "cn";

// The sign-in link points at the Seller Admin origin (APP_ORIGIN), read per request: the apex itself serves no `/login` (DOM-5).
export const dynamic = "force-dynamic";

/** WEB-01 (D-57): the brand, what Bukalaris is in the words of docs/02-PRD.md, the sellers' way in, and the product itself: two captures of the
 * fictional demo store (docs/DEMO.md). Nothing else is claimed. */
export default function Home() {
  const login = `${surfaceOriginsFromEnv(process.env).appOrigin}/login`;
  return (
    <div className="brand-ui flex flex-1 flex-col overflow-x-clip bg-canvas text-foreground">
      <header className="bg-(--shell) px-4 py-5 text-white sm:px-8">
        <p className="mx-auto w-full max-w-6xl text-xl leading-none font-bold tracking-tight">Bukalaris</p>
      </header>
      <div aria-hidden className="drop-shadow-sm"><div className="awning" /></div>
      <main className="mx-auto grid w-full max-w-[76rem] flex-1 content-center items-center gap-10 px-4 py-10 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <div className="grid gap-5">
          <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">Buka toko langsung laris</h1>
          <p className="max-w-prose text-base text-pretty text-muted-foreground sm:text-lg">
            Bukalaris adalah tempat penjual di Indonesia membuka toko online. Uang pembeli dan uang COD masuk langsung ke penjual.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={login} className={cn(buttonVariants({ size: "lg" }), "h-11 px-6 text-base font-semibold")}>
              Masuk
            </a>
            <p className="text-sm text-muted-foreground">Untuk penjual yang sudah punya akun.</p>
          </div>
        </div>
        <div className="relative pr-6 pb-10 sm:pr-10">
          {/* eslint-disable-next-line @next/next/no-img-element -- our own build; next/image writes a style attribute, which the CSP refuses */}
          <img src={sellerHome.src} width={sellerHome.width} height={sellerHome.height} alt="Ringkasan penjualan di Bukalaris, data toko contoh" className="h-auto w-full rounded-xl shadow-lg" />
          {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
          <img src={storeHome.src} width={storeHome.width} height={storeHome.height} alt="Toko contoh dilihat dari HP" className="absolute right-0 bottom-0 h-auto w-1/4 max-w-44 rounded-xl shadow-xl ring-4 ring-white" />
        </div>
      </main>
      <footer className="px-4 pt-4 pb-8 sm:px-8">
        <p className="mx-auto w-full max-w-6xl text-sm text-muted-foreground">bukalaris.com | Buka toko langsung laris</p>
      </footer>
    </div>
  );
}
