import { ConsoleSection, Facts } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { domainReason, domainStatus } from "@/lib/status";
import { can, sellerDomains, STORE_DOMAIN_LIMIT } from "@bukalaris/db";
import { storeLinks } from "@bukalaris/db/host";
import { ExternalLinkIcon, PlusIcon, StarIcon, Trash2Icon } from "lucide-react";
import { addDomainAction, checkDomainAction, removeDomainAction, setPrimaryDomainAction } from "./actions";

export const metadata = { title: "Domain — Bukalaris" };

const SAVED: Record<string, string> = {
  baru: "Domain ditambahkan. Buat record DNS di bawah ini.",
  dicek: "Sudah dicek.",
  nanti: "Masih dicek. Muat ulang halaman ini sebentar lagi.",
};

/** One DNS record as the seller's DNS panel asks for it. */
const Record = ({ type, name, value }: { type: string; name: string; value: string }) => (
  <Facts
    className="sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,2fr)]"
    items={[
      ["Jenis", type],
      ["Nama", <span key="n" className="flex flex-wrap items-center gap-2"><code>{name}</code><CopyButton value={name} label={`nama record ${type}`} /></span>],
      ["Tujuan", <span key="v" className="flex flex-wrap items-center gap-2"><code>{value}</code><CopyButton value={value} label={`tujuan record ${type}`} /></span>],
    ]}
  />
);

/** SC-18: the addresses of the store. Its address at Bukalaris always works; a domain of its own works once its DNS record does (owner only, T-15). */
export default async function DomainsPage({ searchParams }: PageProps<"/seller/settings/domains">) {
  const { error, saved, panel } = await searchParams;
  const scope = await sellerScope();
  if (!can(scope, "domains.manage")) {
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader title="Domain" />
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm">Hanya pemilik toko yang bisa mengatur domain.</p>
      </section>
    );
  }
  const { target, domains } = await sellerDomains(scope);
  const own = storeLinks(scope.storeSlug).storefront;
  const address = own.replace(/^https?:\/\//, "");
  const primary = domains.some((d) => d.primary);
  const waiting = target ? domains.filter((d) => d.state === "waiting" || d.state === "lost") : [];
  const main = { label: "Jadikan utama", icon: <StarIcon />, note: "Tautan toko memakai alamat ini" };
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Domain"
        description={target ? undefined : "Domain sendiri belum tersedia."}
        action={
          target && domains.length < STORE_DOMAIN_LIMIT && (
            <SidePanel name="baru" title="Tambah domain" trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Tambah domain</>}>
              <form key={domains.length} action={addDomainAction} className={panelFormClass} aria-label="Tambah domain">
                <CsrfField />
                <PanelBody>
                  {panel === "baru" && <Notice error={error} />}
                  <div className="grid gap-2">
                    <Label htmlFor="host">Domain</Label>
                    <Input id="host" name="host" required maxLength={100} placeholder="www.tokomu.com" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="host-help" />
                    <p id="host-help" className="text-xs text-muted-foreground">Domain yang sudah kamu beli, dengan awalan seperti www atau shop.</p>
                  </div>
                </PanelBody>
                <PanelFooter>
                  <SubmitButton className="max-sm:h-11" pendingText="Menambahkan…">Tambah domain</SubmitButton>
                </PanelFooter>
              </form>
            </SidePanel>
          )
        }
      />
      <Notice error={panel === "baru" ? undefined : error} saved={saved} savedText={SAVED[String(saved)]} />

      <div id="domain" className="min-w-0 scroll-mt-24">
        <Table cards>
          <caption className="sr-only">Alamat toko</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Alamat</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Tindakan</span></TableHead>
              <TableHead className="w-8"><span className="sr-only">Menu</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow data-testid="domain-default">
              <TableCell place="name" className="font-medium whitespace-normal"><span className="[overflow-wrap:anywhere]">{address}</span></TableCell>
              <TableCell place="state" className="whitespace-normal">
                <StatusBadge {...domainStatus({ state: "active", primary: !primary })} />
                {!primary && <span className="mt-1 block text-xs text-muted-foreground">Dipakai sebagai alamat utama toko.</span>}
              </TableCell>
              <TableCell />
              <TableCell place="menu" className="text-right">
                <RowMenu
                  label={`Aksi lain untuk ${address}`}
                  items={[
                    { label: "Buka toko", icon: <ExternalLinkIcon />, href: own, external: true },
                    primary && { ...main, action: setPrimaryDomainAction.bind(null, null) },
                  ]}
                />
              </TableCell>
            </TableRow>
            {domains.map((d) => (
              <TableRow key={d.id} data-testid={`domain-${d.host}`}>
                <TableCell place="name" className="whitespace-normal">
                  <span className="block font-medium [overflow-wrap:anywhere]">{d.host}</span>
                  {d.state !== "active" && d.state !== "removing" && d.reason && <span className={`block text-xs ${d.state === "lost" ? "font-medium text-destructive" : "text-muted-foreground"}`}>{domainReason[d.reason]}</span>}
                </TableCell>
                <TableCell place="state" className="whitespace-normal">
                  <StatusBadge {...domainStatus(d)} />
                  {d.state === "active" && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {d.primary ? "Dipakai sebagai alamat utama toko." : "Sudah aktif. Pilih Jadikan utama di menu aksi untuk memakainya sebagai alamat utama toko."}
                    </span>
                  )}
                  {d.state !== "removing" && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {d.checkedAt ? <>Dicek <time dateTime={d.checkedAt.toISOString()}>{tanggal(d.checkedAt)}</time></> : "Belum dicek."}
                    </span>
                  )}
                </TableCell>
                <TableCell place="step" className="text-right">
                  {target && (d.state === "waiting" || d.state === "lost") && (
                    <form action={checkDomainAction.bind(null, d.id)}>
                      <CsrfField />
                      <SubmitButton size="sm" variant="outline" className="max-sm:h-11" pendingText="Mengecek…" aria-label={`Cek sekarang ${d.host}`}>Cek sekarang</SubmitButton>
                    </form>
                  )}
                </TableCell>
                <TableCell place="menu" className="text-right">
                  {d.state !== "removing" && (
                    <RowMenu
                      label={`Aksi lain untuk ${d.host}`}
                      items={[
                        d.state === "active" && { label: "Buka toko", icon: <ExternalLinkIcon />, href: `https://${d.host}`, external: true },
                        d.state === "active" && !d.primary && { ...main, action: setPrimaryDomainAction.bind(null, d.id) },
                        {
                          label: "Hapus domain",
                          icon: <Trash2Icon />,
                          action: removeDomainAction.bind(null, d.id),
                          danger: true,
                          separated: true,
                          confirm: { title: `Hapus ${d.host}?`, message: `Tautan dengan domain ini langsung mati. Toko tetap buka di ${address}.`, label: "Hapus domain" },
                        },
                      ]}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {target && domains.length === 0 && (
        <ConsoleSection id="panduan" title="Cara menyambungkan domain sendiri">
          <ol className="grid list-decimal gap-2 pl-5 text-sm">
            <li>Tekan <strong>Tambah domain</strong>, lalu masukkan alamat dengan awalan seperti <code>www.tokomu.com</code>.</li>
            <li>Salin record DNS yang muncul ke pengaturan DNS di tempat kamu membeli domain.</li>
            <li>Kembali ke halaman ini, lalu tekan <strong>Cek sekarang</strong> sampai status berubah menjadi <strong>Aktif</strong>.</li>
          </ol>
        </ConsoleSection>
      )}

      {waiting.map((d) => (
        <ConsoleSection
          key={d.id}
          id={`dns-${d.id}`}
          title={`Record DNS untuk ${d.host}`}
          description={
            d.state === "lost"
              ? `Sambungan domain terputus.${d.reason ? ` ${domainReason[d.reason]}.` : ""} Periksa lagi record DNS di bawah di tempat kamu membeli domain, lalu tekan Cek sekarang.`
              : d.reason
                ? `Belum terhubung: ${domainReason[d.reason]}.`
                : "Ikuti dua langkah ini agar domain tersambung."
          }
          data-testid={`dns-${d.host}`}
        >
          {d.state === "waiting" && (
            <ol className="grid list-decimal gap-1.5 pl-5 text-sm text-muted-foreground">
              <li>Masuk ke pengaturan DNS di tempat kamu membeli domain, lalu buat record di bawah ini.</li>
              <li>Setelah disimpan di sana, kembali ke halaman ini lalu tekan <strong>Cek sekarang</strong>.</li>
            </ol>
          )}
          <div className="grid gap-4 divide-y [&>*+*]:pt-4">
            <Record type="CNAME" name={d.record} value={target!} />
            {d.proof && <Record type="TXT" name={d.proof.record} value={d.proof.value} />}
          </div>
          <p className="text-xs text-muted-foreground">
            {d.checkedAt ? <>Terakhir dicek <time dateTime={d.checkedAt.toISOString()}>{tanggal(d.checkedAt)}</time>.</> : "Belum dicek."}
          </p>
        </ConsoleSection>
      ))}
    </section>
  );
}
