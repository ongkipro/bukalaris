import { signOut } from "@/app/(identity)/login/actions";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { CsrfProvider } from "@/lib/auth-csrf-form";
import { AdminShell, ShellNotice } from "@/components/admin-shell";
import { operator } from "@/lib/context";
import { ShieldCheckIcon } from "lucide-react";
import { reportIssueAction } from "./issue-actions";
import { adminActions, adminNav, adminSettings } from "./nav";

export const metadata = { title: { default: "Owner Console — Bukalaris", template: "%s — Bukalaris Owner" } };

// The navigation is derived from the route registry (docs/04 ARCH-5, `packages/db/src/ops/console-routes.ts`) and the
// operator's capabilities, re-read on every request: a group appears only with a permitted child, and dormant (P2, P1.5)
// items never appear. It decides only what is shown; every page and action runs the console gate itself.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { user, op, caps } = await operator();
  const csrfToken = await portalCsrfToken();
  const groups = op ? await adminNav(op, caps) : [];
  return (
    <CsrfProvider token={csrfToken}>
    <AdminShell
      tone="platform"
      brand="Owner"
      home="/admin"
      navLabel="Owner console"
      search={op ? { ...(caps.includes("tenants.read") ? { placeholder: "Cari halaman atau toko", href: "/admin/search" } : { placeholder: "Cari halaman console" }), actions: adminActions(caps), settings: adminSettings(caps) } : undefined}
      account={{ email: user.email, role: op ? "Staf Owner console" : undefined, signOut: signOut.bind(null, csrfToken), links: [{ href: "/account/security", label: "Keamanan akun", icon: <ShieldCheckIcon /> }] }}
      groups={groups}
      // Asked only when a row has a count: every refusal of the route is a denial row in the audit.
      live={groups.some((g) => g.items.some((i) => i.badge)) ? { from: "/admin/waiting", store: 0 } : undefined}
      report={op && caps.includes("ops.issues.report") ? reportIssueAction.bind(null, csrfToken) : undefined}
    >
      {op ? children : <ShellNotice title="Akses ditolak.">Halaman ini khusus staf Owner console.</ShellNotice>}
    </AdminShell>
    </CsrfProvider>
  );
}
