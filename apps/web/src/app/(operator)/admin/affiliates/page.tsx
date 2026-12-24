import { OlderPager } from "@/components/pager";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone } from "@/lib/affiliate";
import { consoleGate } from "@/lib/console-gate";
import { angka, rupiah, tanggalSaja } from "@/lib/format";
import { listAffiliateAccounts } from "@bukalaris/db";
import { SearchIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccessDenied } from "../access-denied";
import { openedAt } from "../opened-from";

export const metadata = { title: "Akun afiliator" };

const FILTERS = [["", "Semua"], ["active", "Aktif"], ["suspended", "Ditangguhkan"], ["closed", "Ditutup"]] as const;

/**
 * A contact, or one being typed: an "@" anywhere, or only digits and separators that start with 0 or +, or count seven or more. An account ID starts
 * with 1 to 9 and is shorter. The browser reads it too (as a `pattern`, so the escapes in the class stay), before anything is sent.
 */
const CONTACT = String.raw`.*@.*|[\s\(]*[0+][\d\s\(\)\.\-\+]*|\(?(?:\d[\s\(\)\.\-]*){7,}`;

/** SA-11 (T-72 slice A): masked platform affiliate accounts, newest first. Memberships are each store's; only the platform-wide status is set here. */
export default async function AdminAffiliatesPage({ searchParams }: PageProps<"/admin/affiliates">) {
  const g = await consoleGate("/admin/affiliates");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const sp = await searchParams;
  const status = FILTERS.find(([s]) => s !== "" && s === sp.status)?.[0] || undefined;
  const cursor = typeof sp.cursor === "string" && /^[1-9]\d{0,14}$/.test(sp.cursor) ? sp.cursor : undefined;
  const typed = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  // A contact is never searched here: that search is a recorded form on /admin/accounts. The toolbar does not send one; this is for an address typed by hand.
  if (new RegExp(`^(?:${CONTACT})$`).test(typed)) redirect(status ? `/admin/affiliates?status=${status}&contact=1` : "/admin/affiliates?contact=1");
  const q = typed;
  const { items: shown, nextCursor, counts } = await listAffiliateAccounts(g.op, { status, cursor, q });
  const href = (s: string, c?: number) => {
    const p = new URLSearchParams({ ...(s && { status: s }), ...(q && { q }), ...(c && { cursor: String(c) }) });
    return p.size ? `/admin/affiliates?${p}` : "/admin/affiliates";
  };
  const here = href(status ?? "", cursor ? Number(cursor) : undefined);
  const narrowed = !!(status || q);

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Akun afiliator"
        action={
          g.caps.includes("accounts.read") && (
            <Link href="/admin/accounts" className={buttonVariants({ variant: "outline" })}>
              <SearchIcon data-icon="inline-start" aria-hidden />Cari lewat kontak
            </Link>
          )
        }
      />
      <div className="grid gap-4">
        <FilterTabs label="Saring status" current={status ?? ""} items={FILTERS.map(([s, label]) => ({ value: s, label, href: href(s), count: counts[s || "all"] }))} />
        {(shown.length > 0 || q || sp.contact) && (
          <ListToolbar
            key={status ?? "all"}
            action="/admin/affiliates"
            keep={{ status }}
            found={{ count: counts[status ?? "all"], noun: "akun" }}
            search={{
              value: q,
              label: "Cari akun afiliator",
              placeholder: "Cari ID, kode, atau nama toko",
              refuse: {
                pattern: CONTACT,
                title: "Email dan nomor ponsel dicari di Cari akun, bukan di sini.",
                hint: <>Email dan nomor ponsel dicari di <Link href="/admin/accounts" className="underline underline-offset-4">Cari akun</Link>, bukan di sini.</>,
                shown: sp.contact === "1",
              },
            }}
          />
        )}
      </div>
      {shown.length === 0 ? (
        narrowed ? (
          <EmptyState filtered title={q ? `Tidak ada akun yang cocok dengan “${q}”` : "Tidak ada akun dengan status ini"} action={<Link href="/admin/affiliates" className={buttonVariants({ variant: "outline" })}>Lihat semua akun</Link>} />
        ) : (
          <EmptyState title="Belum ada afiliator" />
        )
      ) : (
        <Table stickyHeader cards aria-label="Akun afiliator">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[40%]">Akun</TableHead>
              <TableHead>Status</TableHead>
              <TableHead numeric>Toko</TableHead>
              <TableHead numeric>Komisi 30 hari</TableHead>
              <TableHead>Aktivitas terakhir</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((a) => (
              <TableRow key={a.id} href={openedAt(`/admin/affiliates/${a.id}`, here)} data-testid={`afiliasi-${a.id}`}>
                <TableCell place="name">
                  <Link href={openedAt(`/admin/affiliates/${a.id}`, here)} className="font-medium underline-offset-4 hover:underline">{a.maskedName}</Link>
                  <span className="block text-xs text-muted-foreground max-sm:hidden">{a.maskedEmail} · #{a.id}</span>
                </TableCell>
                <TableCell place="state"><StatusBadge label={affiliateAccountStatusLabel[a.status] ?? a.status} tone={affiliateAccountStatusTone[a.status] ?? "outline"} /></TableCell>
                <TableCell numeric>{angka(a.memberships)}</TableCell>
                <TableCell numeric place="amount">{rupiah(a.commission30Idr)}</TableCell>
                <TableCell place="fact" className="text-muted-foreground">
                  {a.lastActivityAt ? <><span className="sm:hidden">Aktif </span><time dateTime={a.lastActivityAt.toISOString()}>{tanggalSaja(a.lastActivityAt)}</time></> : <>–<span className="sr-only">Belum ada aktivitas</span></>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <OlderPager newest={cursor ? href(status ?? "") : undefined} older={nextCursor !== null ? href(status ?? "", nextCursor) : undefined} noun="akun afiliator" />
    </section>
  );
}
