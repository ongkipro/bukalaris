import { StoreLogo } from "@/components/store-logo";
import type { LogoImage } from "@/lib/media";
import type { ReactNode } from "react";

/**
 * Frame of the platform-owned buyer pages: checkout, its confirmation and the signed order-status link (UI-10, D-65). The store's
 * name leads, because the buyer is buying from the store (UI-1: approved store identity may identify the seller); Bukalaris shows
 * only as the quiet "Ditenagai Bukalaris" line, as in the storefront footer. Without a store (an invalid link) there is no top bar.
 * `home` makes the name a way back to the store. Its link sends no referrer: the address of an order page holds the signed token, and the store's
 * pages may carry the pixels of an ad network.
 * T-136 (UI-10, D-69): the store's logo may stand for its name (the name is its text); the frame keeps the neutral buyer tokens, so a
 * store's accent never restyles checkout.
 */
export function BuyerFrame({ storeName, home, logo, narrow = false, children }: { storeName?: string; home?: string; logo?: LogoImage; narrow?: boolean; children: ReactNode }) {
  const wrap = `mx-auto w-full px-4 ${narrow ? "max-w-2xl" : "max-w-4xl"}`;
  const name = "min-w-0 truncate text-lg font-semibold tracking-tight";
  const identity = logo ? <StoreLogo logo={logo} storeName={storeName} testId="buyer-store-logo" /> : storeName;
  return (
    <div className="buyer-ui flex flex-1 flex-col bg-background">
      {storeName && (
        <header className="border-b bg-background">
          <div className={`${wrap} flex min-h-14 items-center py-2.5`}>
            {home ? (
              <a href={home} referrerPolicy="no-referrer" className={`${name} inline-flex min-h-11 items-center rounded-sm sm:min-h-9`} data-testid="buyer-store">{identity}</a>
            ) : (
              <p className={name} data-testid="buyer-store">{identity}</p>
            )}
          </div>
        </header>
      )}
      <main className={`${wrap} flex-1 py-5 sm:py-8`}>{children}</main>
      <footer className={`${wrap} border-t border-border/60 py-5 text-xs text-muted-foreground`}>Ditenagai Bukalaris</footer>
    </div>
  );
}
