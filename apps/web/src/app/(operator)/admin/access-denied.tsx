import { ShellNotice } from "@/components/admin-shell";
import { capabilityLabel } from "@/lib/console-labels";
import type { PlatformCapability } from "@bukalaris/db";
import Link from "next/link";

/**
 * Denied state of an Owner console page (IAM-15): the operator is signed in but lacks the capability this page needs. `open` names the pages
 * they can open: every sign-in lands on the overview, also that of the first access managers, who start without `dashboard.read`.
 */
export function AccessDenied({ capability, open = [] }: { capability: PlatformCapability; open?: { href: string; label: string }[] }) {
  return (
    <ShellNotice title="Akses ditolak.">
      Butuh izin {capabilityLabel(capability)} (<code>{capability}</code>). Minta ke staf pengelola akses.
      {open.length > 0 && (
        <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          Yang bisa kamu buka:
          {open.map((page) => <Link key={page.href} href={page.href} className="inline-flex min-h-6 items-center text-foreground underline underline-offset-4">{page.label}</Link>)}
        </span>
      )}
    </ShellNotice>
  );
}
