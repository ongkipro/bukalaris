import { BrandShell } from "@/components/brand-shell";
import type { ReactNode } from "react";

/**
 * One Bukalaris auth layout for login, account recovery, invitations, account security and support recovery (AU-01..AU-06, D-57):
 * the brand frame, then one card whose first element is the page's `<h1>`.
 */
export default function IdentityLayout({ children }: { children: ReactNode }) {
  return (
    <BrandShell column="max-w-md">
      <main className="flex flex-1 items-start justify-center px-4">
        <div className="grid w-full max-w-md gap-4 rounded-xl border bg-card p-5 text-sm text-card-foreground shadow-xs sm:p-8">{children}</div>
      </main>
    </BrandShell>
  );
}
