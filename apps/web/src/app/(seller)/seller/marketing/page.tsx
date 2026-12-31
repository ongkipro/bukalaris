import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts, Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PlainActions } from "@/components/plain-actions";
import { Disclosure } from "@/components/disclosure";
import { PanelBody, PanelFooter, keepPanelClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { angka, tanggal } from "@/lib/format";
import {
  can,
  destinationHealth,
  feedSettings,
  listDestinations,
  liveMode,
  SIGNAL_PROVIDERS,
  type DestinationView,
  type FeedSettings,
  type ProductGap,
  type SignalProvider,
} from "@bukalaris/db";
import { cn } from "cn";
import { Trash2Icon } from "lucide-react";
import Link from "next/link";
import { clearTokenAction, revokeFeedTokenAction, saveDestinationAction } from "./actions";
import { FeedTokenForm } from "./feed-token-form";

export const metadata = { title: "Pemasaran — Bukalaris" };

const COPY: Record<SignalProvider, { title: string; idLabel: string; idHint: string; tokenLabel: string | null; tokenHint: string }> = {
  meta: {
    title: "Meta (Facebook/Instagram)",
    idLabel: "Pixel ID",
    idHint: "5–20 digit dari Events Manager.",
    tokenLabel: "Access token Conversions API",
    tokenHint: "Dari Events Manager → Settings → Conversions API; tidak ditampilkan lagi.",
  },
  tiktok: {
    title: "TikTok",
    idLabel: "Pixel Code",
    idHint: "Dari TikTok Events Manager.",
    tokenLabel: "Access token Events API",
    tokenHint: "Dari Events Manager → Settings → Generate Access Token; tidak ditampilkan lagi.",
  },
  google: {
    title: "Google Ads",
    idLabel: "Google tag ID",
    idHint: "Format AW-1234567890.",
    tokenLabel: null,
    tokenHint: "Konversi COD setelah pengiriman belum dikirim ke Google.",
  },
};

const brandOf = (p: SignalProvider) => COPY[p].title.split(" ")[0]!;

export default async function MarketingPage({ searchParams }: PageProps<"/seller/marketing">) {
  const { error, saved, panel } = await searchParams;
  const scope = await sellerScope();
  if (!can(scope, "marketing.manage")) {
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader title="Pemasaran" />
        <p role="note" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa mengatur pixel iklan.</p>
      </section>
    );
  }
  const [destinations, health, feeds] = await Promise.all([listDestinations(scope), destinationHealth(scope), feedSettings(scope)]);
  const byProvider = new Map(destinations.map((d) => [d.provider, d]));
  const healthBy = new Map(health.map((h) => [h.provider, h]));
  const missing = SIGNAL_PROVIDERS.filter((p) => !byProvider.has(p));
  const opened = SIGNAL_PROVIDERS.find((p) => p === panel);
  const connect = (p: SignalProvider) => <Link key={p} href={`?panel=${p}`} scroll={false} className={buttonVariants({ variant: "outline" })}>Hubungkan {brandOf(p)}</Link>;
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Pemasaran"
        badge={!liveMode() && <StatusBadge label="Simulasi, belum dikirim ke penyedia" tone="secondary" data-testid="signals-mode" />}
        action={destinations.length > 0 && missing.length > 0 && missing.map(connect)}
      />
      <Notice error={error} saved={saved} />
      {destinations.length === 0 ? (
        <EmptyState title="Belum ada platform iklan" action={missing.map(connect)}>Hubungkan supaya iklanmu tahu pesanan mana yang jadi.</EmptyState>
      ) : (
        <Table cards>
          <caption className="sr-only">Platform iklan, angka 7 hari terakhir</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Platform</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Event terakhir</TableHead>
              <TableHead numeric>7 hari</TableHead>
              <TableHead numeric>Gagal</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SIGNAL_PROVIDERS.flatMap((p) => {
              const d = byProvider.get(p), h = healthBy.get(p), c = COPY[p];
              if (!d) return [];
              const last = h?.lastSentAt ? tanggal(h.lastSentAt) : "–";
              const reason = h?.lastError && (h.failed > 0 || h.pending > 0) ? h.lastError : null;
              // Zeros say nothing: only what happened is written.
              const done = [h?.sent && `${angka(h.sent)} terkirim`, h?.simulated && `${angka(h.simulated)} simulasi`, h?.pending && `${angka(h.pending)} menunggu`].filter(Boolean).join(", ") || "–";
              return [
                <TableRow key={p} href={`?panel=${p}`} current={panel === p} data-testid={`destination-${p}`}>
                  <TableCell place="name">
                    <Link href={`?panel=${p}`} scroll={false} aria-label={`Atur ${brandOf(p)}`} className="block font-medium underline-offset-4 hover:underline">{c.title}</Link>
                    <span className="block text-xs text-muted-foreground">{d.pixelId}</span>
                  </TableCell>
                  <TableCell place="state"><StatusBadge label={d.enabled ? "Aktif" : "Nonaktif"} tone={d.enabled ? "success" : "secondary"} /></TableCell>
                  <TableCell className="text-muted-foreground">{last}</TableCell>
                  <TableCell numeric data-testid={`health-${p}`}>{done}</TableCell>
                  <TableCell numeric className={cn("whitespace-normal", h?.failed && "text-destructive")}>
                    {h?.failed ? angka(h.failed) : "–"}
                    {reason && <span className="block max-w-72 text-xs [overflow-wrap:anywhere]">{reason}</span>}
                  </TableCell>
                  <TableCell place="step" className="grid gap-0.5 text-xs whitespace-normal text-muted-foreground tabular-nums sm:hidden">
                    {h && <span>{done} dalam 7 hari{h.lastSentAt && `, terakhir ${last}`}</span>}
                    {(h?.failed || reason) && <span className="text-destructive [overflow-wrap:anywhere]">{h?.failed ? `${angka(h.failed)} gagal` : ""}{h?.failed && reason ? ": " : ""}{reason}</span>}
                  </TableCell>
                  <TableCell place="menu" className="text-right">
                    <RowMenu
                      label={`Aksi untuk ${c.title}`}
                      items={[d.hasToken && { label: "Hapus token server", icon: <Trash2Icon />, danger: true, action: clearTokenAction.bind(null, p), confirm: { title: `Hapus token server ${c.title}?`, message: `Pengiriman event dari server ke ${c.title} berhenti sampai token baru diisi.`, label: "Hapus token" } }]}
                    />
                  </TableCell>
                </TableRow>,
              ];
            })}
          </TableBody>
        </Table>
      )}
      {opened && <DestinationPanel provider={opened} current={byProvider.get(opened)} />}
      <EventTimes />
      <FeedSection feeds={feeds} />
    </section>
  );
}

/** When each event leaves (N-10): `recordOrderSignals` and `enqueuePurchase` in storefront/signals.ts, `SignalEvent` on the pages. A paid Purchase has a server leg only. */
const EventTimes = () => (
  <Panel id="waktu-event" data-testid="event-times" className="gap-0 py-2 sm:py-3">
    <Disclosure title="Kapan event dikirim">
      <p className="text-muted-foreground">Nilai Purchase adalah harga barang, sebelum potongan dan tanpa ongkir.</p>
      <Facts
        items={[
          ["ViewContent", "Pembeli membuka halaman produk, atau landing page yang menjual produk."],
          ["AddToCart", "Produk masuk keranjang."],
          ["InitiateCheckout", "Checkout dibuka, sekali per keranjang."],
          ["Purchase, COD", "Begitu pesanan dibuat, sebelum kamu konfirmasi. Pesanan yang kemudian batal tetap terhitung. Google Ads perlu label konversi."],
          ["Purchase, transfer", "Setelah pembayarannya tercatat lunas. Hanya ke Meta dan TikTok, dan hanya kalau access token-nya diisi."],
          ["Pesanan dari chat", "Pesanan yang kamu buat sendiri tidak dikirim sebagai Purchase."],
        ]}
      />
    </Disclosure>
  </Panel>
);

/** T-40: token-protected catalog feeds for Meta Commerce Manager and Google Merchant Center. */
function FeedSection({ feeds }: { feeds: FeedSettings }) {
  const lacking = (gap: ProductGap, n: number, what: string) => <Link href={`/seller/products?kelengkapan=${gap}`} aria-label={`${angka(n)} ${what}`} className="inline-flex min-h-6 min-w-6 items-center justify-end text-primary underline underline-offset-4 max-sm:min-h-11 max-sm:min-w-11">{angka(n)}</Link>;
  return (
    <ConsoleSection
      id="feed"
      title="Feed katalog"
      split
      data-testid="feed-section"
    >
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm tabular-nums" data-testid="feed-stats">
        <dt className="text-muted-foreground">Produk aktif dalam feed</dt>
        <dd className="text-right font-medium">{angka(feeds.activeProducts - feeds.withoutImage)}</dd>
        {feeds.withoutImage > 0 && (
          <>
            <dt className="text-muted-foreground">Dilewati karena tanpa foto</dt>
            <dd className="text-right font-medium">{lacking("foto", feeds.withoutImage, "produk tanpa foto")}</dd>
          </>
        )}
        {feeds.incomplete > 0 && (
          <>
            <dt className="text-muted-foreground">Perlu dilengkapi (foto atau kategori)</dt>
            <dd className="text-right font-medium">{lacking("perlu", feeds.incomplete, "produk yang perlu dilengkapi")}</dd>
          </>
        )}
      </dl>
      {feeds.token ? (
        <p className="text-sm" data-testid="feed-token-state">
          Token aktif <code className="rounded bg-canvas px-1.5 py-0.5 text-xs">blfd_{feeds.token.prefix}_…</code> dibuat{" "}
          <time dateTime={feeds.token.createdAt.toISOString()}>{tanggal(feeds.token.createdAt)}</time>. URL hanya tampil sekali, saat dibuat.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="feed-token-state">Belum ada token feed.</p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <FeedTokenForm hasToken={feeds.token !== null} />
        {feeds.token && (
          <form action={revokeFeedTokenAction}>
            <CsrfField />
            <ConfirmSubmit variant="outline" message="Cabut token feed? Meta dan Google tidak bisa lagi mengambil katalog sampai token baru dipasang.">
              Cabut token feed
            </ConfirmSubmit>
          </form>
        )}
      </div>
    </ConsoleSection>
  );
}

function DestinationPanel({ provider, current }: { provider: SignalProvider; current: DestinationView | undefined }) {
  const c = COPY[provider];
  return (
    <SidePanel name={provider} title={c.title}>
      {current?.hasToken && <PlainActions items={[{ label: "Hapus token server", action: clearTokenAction.bind(null, provider) }]} />}
      <KeepForm action={saveDestinationAction.bind(null, provider)} className={keepPanelClass} aria-label={c.title}>
        <PanelBody>
          <div className="grid gap-2">
            <Label htmlFor={`${provider}-pixelId`}>{c.idLabel}</Label>
            <Input id={`${provider}-pixelId`} name="pixelId" defaultValue={current?.pixelId ?? ""} required maxLength={40} autoComplete="off" aria-describedby={`${provider}-id-hint`} />
            <p id={`${provider}-id-hint`} className="text-xs text-muted-foreground">{c.idHint}</p>
          </div>
          {provider === "google" && (
            <div className="grid gap-2">
              <Label htmlFor="google-label">Label konversi Purchase</Label>
              <Input id="google-label" name="conversionLabel" defaultValue={current?.conversionLabel ?? ""} maxLength={60} autoComplete="off" />
            </div>
          )}
          {c.tokenLabel && (
            <div className="grid gap-2">
              <Label htmlFor={`${provider}-token`}>{c.tokenLabel}</Label>
              <Input
                id={`${provider}-token`}
                name="token"
                type="password"
                autoComplete="new-password"
                maxLength={512}
                placeholder={current?.hasToken ? "Tersimpan, isi untuk mengganti" : "Tempel token"}
                aria-describedby={`${provider}-token-hint`}
              />
              <p id={`${provider}-token-hint`} className="text-xs text-muted-foreground">{current?.tokenSetAt && `Terakhir disimpan ${tanggal(current.tokenSetAt)}. `}{c.tokenHint}</p>
            </div>
          )}
          {provider !== "google" && (
            <div className="grid gap-2">
              <Label htmlFor={`${provider}-test`}>Kode test event (opsional)</Label>
              <Input id={`${provider}-test`} name="testEventCode" defaultValue={current?.testEventCode ?? ""} maxLength={40} autoComplete="off" />
            </div>
          )}
          {!c.tokenLabel && <p className="text-xs text-muted-foreground">{c.tokenHint}</p>}
          <label className="flex min-h-11 items-center gap-2.5 text-sm sm:min-h-6">
            <Switch name="enabled" defaultChecked={current?.enabled ?? false} />
            <span>Aktifkan pengiriman event</span>
          </label>
        </PanelBody>
        <PanelFooter>
          <SubmitButton>Simpan {brandOf(provider)}</SubmitButton>
        </PanelFooter>
      </KeepForm>
    </SidePanel>
  );
}
