import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { CopyButton } from "@/components/copy-button";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { rateLabel } from "@/lib/affiliate";
import { affiliateSession, listPublicStoreOffers } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { db, listOwnCodes, listOwnLinks, listOwnMemberships, type StoreAffiliateOffer } from "@bukalaris/db";
import { storeLinks } from "@bukalaris/db/host";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createCodeAction, createLinkAction, revokeCodeAction, revokeLinkAction } from "../../actions";

export const metadata = { title: "Tautan & Kode — Portal Afiliasi" };

const SAVED_LABEL: Record<string, string> = {
  link_created: "Tautan afiliasi berhasil dibuat.",
  link_revoked: "Tautan afiliasi dicabut.",
  code_created: "Kode afiliasi berhasil dibuat.",
  code_revoked: "Kode afiliasi dicabut.",
};

export default async function AffiliateLinksPage({ searchParams }: PageProps<"/affiliate/links">) {
  const s = await affiliateSession();
  if (!s) redirect("/affiliate/login");
  if (!s.ctx.ok) redirect("/affiliate");
  const { affiliate } = s.ctx;
  const { error, saved } = await searchParams;
  const savedKey = typeof saved === "string" ? saved : undefined;

  const [memberships, links, codes] = await Promise.all([
    listOwnMemberships(db(), affiliate.id),
    listOwnLinks(db(), affiliate.id),
    listOwnCodes(db(), affiliate.id),
  ]);

  const activeMemberships = memberships.filter((m) => m.status === "active");
  const offersByStore = new Map<number, StoreAffiliateOffer[]>();
  await Promise.all(
    activeMemberships.map(async (m) => {
      offersByStore.set(m.storeId, await listPublicStoreOffers(m.storeId));
    }),
  );
  const storeMeta = new Map(memberships.map((m) => [m.storeId, { slug: m.storeSlug, name: m.storeName }]));

  return (
    <section className="grid max-w-5xl gap-6">
      <PageHeader
        title="Tautan dan kode afiliasi"
        description="Buat tautan promosi untuk setiap toko yang menyetujui Anda, atau kode afiliasi yang dapat diketik pembeli saat checkout."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED_LABEL[savedKey] : undefined} />

      {/* 1. Tautan per toko */}
      <section aria-labelledby="links-heading" className="grid gap-4 rounded-lg border p-4 text-sm" data-testid="affiliate-links-section">
        <h2 id="links-heading" className="text-base font-semibold">Tautan promosi per toko</h2>
        {affiliate.status !== "active" ? (
          <p className="text-xs text-muted-foreground">Akun afiliasi Anda sedang tidak aktif sehingga pembuatan tautan baru dinonaktifkan.</p>
        ) : activeMemberships.length === 0 ? (
          <EmptyState title="Belum ada keanggotaan toko yang aktif">
            Ajukan bergabung ke toko di halaman{" "}
            <Link href="/affiliate" className="underline underline-offset-4">Laporan &amp; toko</Link> dan tunggu persetujuan penjual sebelum membuat tautan.
          </EmptyState>
        ) : (
          <div className="grid gap-3">
            {activeMemberships.map((m) => {
              const storeOffers = offersByStore.get(m.storeId) ?? [];
              return (
                <form
                  key={m.storeId}
                  action={createLinkAction}
                  className="grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
                  aria-label={`Buat tautan untuk ${m.storeName}`}
                  data-testid={`create-link-form-${m.storeId}`}
                >
                  <CsrfField />
                  <input type="hidden" name="storeId" value={m.storeId} />
                  <div className="grid gap-1.5">
                    <Label htmlFor={`offer-select-${m.storeId}`} className="block">
                      {m.storeName} <span className="font-mono text-xs text-muted-foreground">({m.storeSlug})</span> — tujuan tautan
                    </Label>
                    <NativeSelect id={`offer-select-${m.storeId}`} name="offerId" defaultValue="">
                      <option value="">Beranda toko (berlaku untuk semua produk yang ikut program)</option>
                      {storeOffers.map((o) => (
                        <option key={o.offerId} value={o.offerId}>
                          Produk: {o.productTitle} ({rateLabel(o.rateBps)})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <SubmitButton pendingText="Membuat…">Buat tautan</SubmitButton>
                </form>
              );
            })}
          </div>
        )}

        {links.length === 0 ? (
          <p className="text-xs text-muted-foreground">Belum ada tautan yang dibuat.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {links.map((l) => {
              const meta = storeMeta.get(l.storeId);
              const url = meta ? `${storeLinks(meta.slug).origin}/r/${l.token}` : `/r/${l.token}`;
              return (
                <li key={l.id} className="grid gap-2 p-3" data-testid={`own-link-${l.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{meta?.name ?? `Toko #${l.storeId}`}</span>
                    <StatusBadge label={l.status === "active" ? "Aktif" : "Dicabut"} tone={l.status === "active" ? "success" : "outline"} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="break-all rounded bg-muted px-2 py-1 text-xs" data-testid={`own-link-url-${l.id}`}>
                      {url}
                    </code>
                    <div className="flex flex-wrap items-center gap-2">
                      {l.status === "active" && <CopyButton value={url} label="tautan promosi" />}
                      {l.status === "active" && (
                        <form action={revokeLinkAction}>
                          <CsrfField />
                          <input type="hidden" name="linkId" value={l.id} />
                          <ConfirmSubmit variant="outline" size="sm" message="Cabut tautan ini? Klik baru tidak akan dicatat lagi.">Cabut</ConfirmSubmit>
                        </form>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 2. Kode afiliasi ketik */}
      <section aria-labelledby="codes-heading" className="grid gap-4 rounded-lg border p-4 text-sm" data-testid="affiliate-codes-section">
        <h2 id="codes-heading" className="text-base font-semibold">Kode afiliasi</h2>
        <p className="text-xs text-muted-foreground">
          Kode dapat diketik pembeli di halaman checkout dan hanya diatribusikan pada toko tempat keanggotaan Anda aktif. Kode 4–24 huruf atau angka (tanpa spasi/simbol).
        </p>
        {affiliate.status === "active" && (
          <form action={createCodeAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-label="Buat kode afiliasi">
            <CsrfField />
            <div className="grid gap-1.5">
              <Label htmlFor="aff-code-input">Kode baru</Label>
              <Input id="aff-code-input" name="code" required minLength={4} maxLength={24} pattern="[A-Za-z0-9 -]{4,32}" placeholder="Misal PROMO2026" autoComplete="off" />
            </div>
            <SubmitButton pendingText="Membuat…">Buat kode</SubmitButton>
          </form>
        )}
        {codes.length === 0 ? (
          <p className="text-xs text-muted-foreground">Belum ada kode afiliasi yang dibuat.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {codes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3" data-testid={`own-code-${c.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-muted px-2 py-1 font-mono text-sm font-semibold" data-testid={`own-code-value-${c.id}`}>
                    {c.code}
                  </code>
                  <StatusBadge label={c.status === "active" ? "Aktif" : "Dicabut"} tone={c.status === "active" ? "success" : "outline"} />
                  <span className="text-xs text-muted-foreground">Dibuat {tanggal(c.createdAt)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {c.status === "active" && <CopyButton value={c.code} label="kode afiliasi" />}
                  {c.status === "active" && (
                    <form action={revokeCodeAction}>
                      <CsrfField />
                      <input type="hidden" name="codeId" value={c.id} />
                      <ConfirmSubmit variant="outline" size="sm" message={`Cabut kode ${c.code}?`}>Cabut</ConfirmSubmit>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
