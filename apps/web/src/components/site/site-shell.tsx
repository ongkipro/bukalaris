import type { ReactNode } from "react";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { affiliateLoginUrl, sellerLoginUrl } from "./site-config";

export function SiteShell({ children }: { children: ReactNode }) {
  const loginUrl = sellerLoginUrl();
  const affiliateUrl = affiliateLoginUrl();
  return (
    <div className="brand-ui flex min-h-full flex-1 flex-col bg-canvas text-foreground">
      <a
        href="#konten"
        className="fixed -top-20 left-2 z-50 inline-flex min-h-11 items-center rounded-lg bg-white px-4 text-sm font-semibold text-primary shadow-md transition-[top] focus:top-2"
      >
        Langsung ke konten
      </a>
      <SiteHeader loginUrl={loginUrl} />
      <div aria-hidden="true" className="drop-shadow-sm">
        <div className="awning" />
      </div>
      <main id="konten" tabIndex={-1} className="min-w-0 flex-1">
        {children}
      </main>
      <SiteFooter loginUrl={loginUrl} affiliateUrl={affiliateUrl} />
    </div>
  );
}
