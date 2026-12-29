import { LegalLinks } from "@/components/site/legal-links";
import { StoreLogo } from "@/components/store-logo";
import type { LogoImage } from "@/lib/media";
import { ShoppingCartIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The checkout page's own frame (D-89): a white form column beside a recessed summary that runs the full height; on phones the summary is a bar
 * on top. Only the store's logo or name varies per store; the blue is the checkout's, not the store's accent (`.checkout-ui`, UI-10). Two ways
 * out are offered on purpose, the store and its cart; no menu.
 */
export function CheckoutFrame({ storeName, home, cart, cartCount, logo, summary, children }: { storeName: string; home?: string; cart?: string; cartCount: number; logo?: LogoImage; summary: ReactNode; children: ReactNode }) {
  const identity = logo ? <StoreLogo logo={logo} storeName={storeName} testId="buyer-store-logo" /> : storeName;
  const name = "min-w-0 truncate text-xl font-semibold tracking-tight";
  const column = "mx-auto w-full max-w-[628px] px-4 sm:px-6 lg:mx-0 lg:max-w-none lg:pr-10";
  return (
    <div className="buyer-ui checkout-ui flex flex-1 flex-col overflow-x-clip bg-background" data-buyer-checkout>
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-[628px] items-center gap-4 px-4 py-3 sm:px-6 lg:max-w-[1080px]">
          {home ? <a href={home} className={`${name} inline-flex min-h-11 items-center rounded-sm`} data-testid="buyer-store">{identity}</a> : <p className={`${name} py-2`} data-testid="buyer-store">{identity}</p>}
          {cart && (
            <a href={cart} aria-label={`Kembali ke keranjang, ${cartCount} barang`} className="relative ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-primary">
              <ShoppingCartIcon aria-hidden className="size-5" />
              <span aria-hidden className="absolute top-0.5 right-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold tabular-nums text-primary-foreground">{cartCount}</span>
            </a>
          )}
        </div>
      </header>
      <main className="mx-auto flex w-full flex-1 flex-col lg:grid lg:max-w-[1080px] lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        {/* The tint runs on to the edge of the screen; the frame clips what goes past it. */}
        <aside aria-label="Ringkasan pesanan" className="border-b bg-muted lg:col-start-2 lg:row-start-1 lg:border-b-0 lg:relative lg:border-l lg:after:absolute lg:after:inset-y-0 lg:after:left-full lg:after:w-screen lg:after:bg-muted">
          <div className="mx-auto w-full max-w-[628px] px-4 sm:px-6 lg:sticky lg:top-0 lg:max-h-dvh lg:overflow-y-auto lg:px-10 lg:py-10">{summary}</div>
        </aside>
        <div className={`${column} py-8 lg:col-start-1 lg:row-start-1 lg:py-10`}>{children}</div>
      </main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-[628px] px-4 py-6 text-xs text-muted-foreground sm:px-6 lg:max-w-[1080px]">
          <p>Ditenagai Bukalaris</p>
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
