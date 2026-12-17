import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone } from "@/lib/affiliate";
import { consoleGate } from "@/lib/console-gate";
import { tanggal } from "@/lib/format";
import { listAffiliateAccounts } from "@bukalaris/db";
import Link from "next/link";
import { AccessDenied } from "../access-denied";

export const metadata = { title: "Akun afiliasi" };

const FILTERS = [["", "Semua"], ["active", "Aktif"], ["suspended", "Ditangguhkan"], ["closed", "Ditutup"]] as const;

/** SA-11 (T-72 slice A): masked platform affiliate accounts, newest first. Memberships are each store's; only the platform-wide status is set here. */
export default async function AdminAffiliatesPage({ searchParams }: PageProps<"/admin/affiliates">) {
  const g = await consoleGate("/admin/affiliates");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const status = FILTERS.find(([s]) => s !== "" && s === sp.status)?.[0] || undefined;
  const cursor = typeof sp.cursor === "string" && /^[1-9]\d{0,14}$/.test(sp.cursor) ? sp.cursor : undefined;
  const { items, nextCursor } = await listAffiliateAccounts(g.op, { status, cursor });
  const href = (s: string, c?: number) => `/admin/affiliates${s || c ? `?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(c ? { cursor: String(c) } : {}) })}` : ""}`;
  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Akun afiliasi"
        description="Akun afiliasi platform, dengan nama dan email disamarkan. Keanggotaan di tiap toko dikelola seller toko itu; di sini hanya penangguhan untuk seluruh platform, dengan kasus dan alasan. Cari lewat email atau nomor ponsel di Cari akun."
      />
      <nav aria-label="Saring status" className="flex flex-wrap gap-2 text-sm">
        {FILTERS.map(([s, label]) => (
          <Link key={s || "all"} href={href(s)} aria-current={(status ?? "") === s ? "page" : undefined} className="inline-flex min-h-9 items-center rounded-md border px-3 aria-[current=page]:border-foreground aria-[current=page]:font-semibold">
            {label}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <EmptyState title={status ? "Tidak ada akun afiliasi dengan status ini" : "Belum ada akun afiliasi"}>Akun dibuat sendiri oleh afiliator lewat portal afiliasi setelah emailnya terverifikasi.</EmptyState>
      ) : (
        <ul className="divide-y rounded-lg border text-sm" aria-label="Akun afiliasi">
          {items.map((a) => (
            <li key={a.id} className="grid gap-1 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:gap-4" data-testid={`afiliasi-${a.id}`}>
              <span className="min-w-0 break-words">
                {a.maskedName} <span className="text-muted-foreground">· {a.maskedEmail} · {a.memberships} toko · sejak <time dateTime={a.createdAt.toISOString()}>{tanggal(a.createdAt)}</time></span>
              </span>
              <StatusBadge label={affiliateAccountStatusLabel[a.status] ?? a.status} tone={affiliateAccountStatusTone[a.status] ?? "outline"} className="w-fit" />
              <Link href={`/admin/affiliates/${a.id}`} className="font-medium underline underline-offset-4">Buka akun<span className="sr-only"> #{a.id}</span></Link>
            </li>
          ))}
        </ul>
      )}
      {nextCursor !== null && (
        <Link href={href(status ?? "", nextCursor)} className="w-fit text-sm font-medium underline underline-offset-4">Akun berikutnya</Link>
      )}
    </section>
  );
}
