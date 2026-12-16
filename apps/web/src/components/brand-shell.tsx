import { cn } from "cn";
import type { ReactNode } from "react";

/**
 * Frame of the public Bukalaris pages (D-57): the platform home `/` and the identity pages AU-01..AU-06 (`(identity)/layout.tsx`).
 * `.brand-ui` switches on the D-55 values (`:root:has(.brand-ui)` in globals.css). A storefront, landing page or checkout never
 * renders it, so the platform brand cannot reach a seller's surface (UI-1, UI-8). The page supplies its own `<main>`; `column` is
 * the width of the page's content column, so the wordmark and the brand line align with it.
 */
export function BrandShell({ column, children }: { column: string; children: ReactNode }) {
  return (
    <div className="brand-ui flex flex-1 flex-col bg-canvas text-foreground">
      <header className="px-4 pt-6 pb-4 sm:pt-10 sm:pb-6">
        <p className={cn("mx-auto w-full text-xl leading-none font-bold tracking-tight text-primary", column)}>Bukalaris</p>
      </header>
      {children}
      <footer className="px-4 pt-8 pb-8">
        <p className={cn("mx-auto w-full text-sm text-muted-foreground", column)}>bukalaris.com | Buka toko langsung laris</p>
      </footer>
    </div>
  );
}
