import { SiteShell } from "@/components/site/site-shell";
import type { ReactNode } from "react";

// Sign-in links point at APP_ORIGIN and canonicals at PLATFORM_ORIGIN, read per request (DOM-5).
export const dynamic = "force-dynamic";

export default function PlatformSiteLayout({ children }: { children: ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
