import { Pager } from "@/components/pager";
import { pageOf, parsePage } from "@/lib/paging";
import { ConsoleSection, KpiStrip } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { FilterTabs } from "@/components/filter-tabs";
import { ListToolbar } from "@/components/list-toolbar";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { allowed, sellerScope } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { can, getAbandonedCarts, REDACTED, type AbandonedCart } from "@bukalaris/db";
import { MessageCircleIcon, PhoneIcon } from "lucide-react";
import Link from "next/link";
import { ContactForm } from "./contact-form";

export const metadata = { title: "Keranjang tertinggal — Bukalaris" };

const LIST = "/seller/customers/carts";
const percent = (bps: number | null) => (bps === null ? "–" : `${(bps / 100).toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`);
const TABS = [
  { value: "", label: "Semua", has: () => true },
  { value: "belum", label: "Belum dihubungi", has: (c: AbandonedCart) => !c.waOpenedAt },
  { value: "wa", label: "WA dibuka", has: (c: AbandonedCart) => !!c.waOpenedAt },
] as const;
const CONTACTS = [
  { value: "hp", label: "Ada nomor HP" },
  { value: "tanpa", label: "Tanpa nomor HP" },
] as const;

// T-45 (SC-26, UX-15): who left checkout after typing contact details, ranked by phone presence and time-decayed value. Both roles read it (it is the
// contact the order screens already show); opening WhatsApp stamps the row, so it is a write and follows the subscription's read-only state.
export default async function AbandonedCartsPage({ searchParams }: PageProps<"/seller/customers/carts">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const view = await allowed(getAbandonedCarts(scope));
  if (!view) return <p role="alert" className="rounded-lg bg-danger-soft px-3.5 py-3 text-sm text-destructive">Akses ditolak.</p>;
  const canRecover = can(scope, "carts.recover") && scope.billing.writable;
  const canOrder = can(scope, "orders.fulfill") && scope.billing.writable;
  const { counts, rates } = view;

  const tab = TABS.find((t) => t.value === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const kontak = CONTACTS.some((k) => k.value === sp.kontak) ? String(sp.kontak) : "";
  const needle = q.toLowerCase();
  const found = view.queue.filter((c) => {
    if (kontak === "hp" && !c.hasPhone) return false;
    if (kontak === "tanpa" && c.hasPhone) return false;
    if (!needle) return true;
    return (
      (c.buyerName?.toLowerCase().includes(needle) ?? false) ||
      (c.buyerPhone?.toLowerCase().includes(needle) ?? false) ||
      (c.buyerEmail?.toLowerCase().includes(needle) ?? false) ||
      c.items.some((i) => i.title.toLowerCase().includes(needle) || i.variant.toLowerCase().includes(needle))
    );
  });
  const list = pageOf(found.filter(tab.has), parsePage(sp.page));
  const rows = list.rows;
  /** The queue is in order of worth, so one row leads. */
  const first = canRecover ? rows.find((c) => c.hasPhone && !c.waOpenedAt) : undefined;

  const href = (over: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams(Object.entries({ tab: tab.value || undefined, q: q || undefined, kontak: kontak || undefined, ...over }).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return query.size ? `${LIST}?${query}` : LIST;
  };

  return (
    <section className="grid gap-6">
      <PageHeader
        title="Keranjang tertinggal"
      />
      <Notice error={sp.error} />
      {!canRecover && (
        <p role="note" className="text-sm text-muted-foreground">
          {can(scope, "carts.recover") ? "Langganan belum aktif, jadi belum bisa menghubungi pembeli dari sini." : "Akun ini tidak bisa menghubungi pembeli."}
        </p>
      )}

      <section aria-label="Perlu dihubungi" className="grid min-w-0 gap-6">
        {view.queue.length > 0 && (
          <div className="grid gap-4">
            <FilterTabs
              label="Filter status keranjang"
              current={tab.value}
              items={TABS.map((t) => ({ value: t.value, label: t.label, href: href({ tab: t.value || undefined }), count: found.filter(t.has).length }))}
            />
            <ListToolbar
              key={tab.value}
              action={LIST}
              keep={{ tab: tab.value || undefined }}
              search={{ value: q, label: "Cari pembeli, nomor HP, atau produk", placeholder: "Cari pembeli, nomor HP, atau produk" }}
              filters={[{ name: "kontak", label: "Kontak", icon: <PhoneIcon />, value: kontak, options: CONTACTS }]}
            />
          </div>
        )}
        {view.queue.length === 0 ? (
          <EmptyState title="Belum ada keranjang tertinggal">
            Checkout yang berhenti 60 menit muncul di sini.
          </EmptyState>
        ) : rows.length === 0 ? (
          !q && !kontak && tab.value === "belum" ? (
            <EmptyState
              kind="done"
              title="Tidak ada keranjang yang belum dihubungi"
              action={<Link href={LIST} className={buttonVariants({ variant: "outline", size: "sm", className: "max-sm:h-11" })}>Lihat semua keranjang</Link>}
            />
          ) : (
            <EmptyState
              filtered
              title={q ? `Tidak ada keranjang yang cocok dengan “${q}”` : `Tidak ada keranjang di tab “${tab.label}”`}
              action={<Link href={LIST} className={buttonVariants({ variant: "outline" })}>Lihat semua keranjang</Link>}
            >
              {q ? "Coba nama pembeli, nomor HP, atau produk." : "Coba tab atau filter kontak lain."}
            </EmptyState>
          )
        ) : (
          <Table cards stickyHeader data-testid="queue">
            <caption className="sr-only">Daftar keranjang tertinggal</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Pembeli</TableHead>
                <TableHead>Barang</TableHead>
                <TableHead numeric>Subtotal</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Tindakan</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => {
                const redacted = c.buyerName === REDACTED || c.buyerPhone === REDACTED;
                return (
                  <TableRow key={c.id} data-testid="queue-row">
                    <TableCell place="name" className="whitespace-normal *:whitespace-normal">
                      <strong className="font-medium [overflow-wrap:anywhere]">{redacted ? "Data dihapus" : (c.buyerName ?? "Tanpa nama")}</strong>
                      <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {c.hasPhone ? c.buyerPhone : redacted ? "Nomor dihapus atas permintaan pembeli" : (c.buyerEmail ?? "Belum mengisi nomor HP")}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground sm:hidden">{c.items.map((i) => `${i.title} × ${i.quantity}`).join("; ")}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Terakhir aktif <time dateTime={c.lastActivityAt.toISOString()}>{tanggal(c.lastActivityAt)}</time>
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-normal text-muted-foreground [overflow-wrap:anywhere]">
                      {c.items.map((i) => `${i.title} · ${i.variant} × ${i.quantity}`).join("; ")}
                    </TableCell>
                    <TableCell numeric place="amount" className="font-medium">
                      {rupiah(c.subtotalIdr)}
                    </TableCell>
                    <TableCell place="state" className="whitespace-normal">
                      {c.waOpenedAt ? (
                        <StatusBadge label={`WA dibuka ${tanggal(c.waOpenedAt)}`} tone="secondary" />
                      ) : !c.hasPhone ? (
                        <StatusBadge label="Nomor HP belum valid" tone="outline" />
                      ) : (
                        <StatusBadge label="Belum dihubungi" tone="warning" />
                      )}
                    </TableCell>
                    <TableCell place="step" className="text-right">
                      <ContactForm className="grid gap-1 sm:justify-items-end">
                        <CsrfField />
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="back" value={href({ page: list.page > 1 ? String(list.page) : undefined })} />
                        <Button
                          type="submit"
                          size="sm"
                          variant={c === first ? "default" : "outline"}
                          className="max-sm:h-11"
                          disabled={!c.hasPhone || !canRecover}
                        >
                          <MessageCircleIcon data-icon="inline-start" aria-hidden />
                          {c.waOpenedAt ? "Hubungi lagi" : "Hubungi lewat WhatsApp"}
                        </Button>
                      </ContactForm>
                      {canOrder && c.items.length > 0 && (
                        <Link href={`/seller/orders/new?cart=${c.id}`} aria-label={`Buat pesanan dari keranjang ${redacted ? "ini" : (c.buyerName ?? "tanpa nama")}`} className={buttonVariants({ variant: "link", size: "sm", className: "mt-1 max-sm:h-11" })}>Buat pesanan</Link>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager page={list.page} pages={list.pages} total={list.total} noun="keranjang" href={(n) => href({ page: n > 1 ? String(n) : undefined })} />
        {view.truncated && <p className="text-xs text-muted-foreground">Menampilkan {view.queue.length} keranjang dengan prioritas tertinggi.</p>}
      </section>

      {counts.abandoned + counts.rescued > 0 && <ConsoleSection
        id="ringkasan"
        title={`${view.sinceDays} hari terakhir`}
      >
        <KpiStrip
          label={`Ringkasan ${view.sinceDays} hari terakhir`}
          items={[
            {
              testId: "abandon-rate",
              label: "Keranjang ditinggal",
              value: percent(rates.abandonBps),
              note: `${angka(counts.abandoned)} dari ${angka(counts.abandoned + counts.orders)} keranjang dan pesanan`,
            },
            {
              testId: "recovery-rate",
              label: "Jadi pesanan",
              value: percent(rates.recoveryBps),
              note: `${angka(counts.rescued)} dari ${angka(counts.rescued + counts.abandoned)} keranjang jadi pesanan`,
            },
          ]}
        />
      </ConsoleSection>}
    </section>
  );
}
