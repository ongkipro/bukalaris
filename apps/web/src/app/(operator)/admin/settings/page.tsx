import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { tanggal, tanggalIso } from "@/lib/format";
import { consoleSellerTerms, consoleSettings } from "@bukalaris/db";
import { RESERVED_HOST_LABEL_LIST } from "@bukalaris/db/host";
import { AccessDenied } from "../access-denied";
import { publishTermsVersionAction, recordTermsReviewAction } from "./actions";

export const metadata = { title: "Pengaturan platform" };

/** Labels that are reserved for the platform. `berkah` and `bos` are retired, kept reserved so no store can claim them (T-70). */
const RETIRED = new Set(["berkah", "bos"]);
const ACTIVE_SURFACE = new Set(["owner", "app", "checkout", "affiliate", "buyer", "logs"]);

export default async function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  const g = await consoleGate("/admin/settings");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const [s, terms] = await Promise.all([consoleSettings(g.op), consoleSellerTerms(g.op)]);
  const { error, saved, version } = await searchParams;
  const savedText =
    saved === "terms_review" ? "Tinjauan penasihat tercatat. Syarat penjual versi ini tidak lagi berstatus draf."
    : saved === "terms_published" && typeof version === "string" && /^\d{1,15}$/.test(version) ? `Syarat penjual versi ${version} terbit sebagai draf. Setiap toko diminta menyetujuinya; yang sudah berjalan tidak terhenti.`
    : undefined;
  const todayWib = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  return (
    <section className="grid max-w-3xl gap-6">
      <PageHeader title="Pengaturan platform" description="Host, domain, dan label diubah lewat deployment; tidak ada saklar fitur di sini. Syarat penjual diterbitkan dan ditinjau di halaman ini." />
      <Notice error={typeof error === "string" ? error : undefined} saved={savedText ? "1" : undefined} savedText={savedText} />
      <section aria-labelledby="host" className="grid gap-2">
        <h2 id="host" className="text-lg font-semibold">Host</h2>
        <p className="rounded-lg border p-4 text-sm">Domain induk toko: <span className="font-mono font-medium">{s.rootDomain ?? "belum dikonfigurasi"}</span>. Status DNS dan TLS tidak diperiksa dari konsol ini.</p>
      </section>
      <section aria-labelledby="labels" className="grid gap-2">
        <h2 id="labels" className="text-lg font-semibold">Label host yang dicadangkan</h2>
        <ul className="grid gap-2 rounded-lg border p-4 text-sm sm:grid-cols-2">
          {RESERVED_HOST_LABEL_LIST.map((label) => (
            <li key={label} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-1.5">
              <span className="font-mono font-medium">{label}</span>
              <Badge variant={RETIRED.has(label) ? "secondary" : ACTIVE_SURFACE.has(label) ? "default" : "outline"}>
                {RETIRED.has(label) ? "dipensiunkan, tetap dicadangkan" : ACTIVE_SURFACE.has(label) ? "permukaan aktif" : "infrastruktur"}
              </Badge>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="rate" className="grid gap-2">
        <h2 id="rate" className="text-lg font-semibold">Batas laju</h2>
        <dl className="divide-y rounded-lg border text-sm">
          {s.rateLimits.map((r) => (
            <div key={r.key} className="grid gap-1 p-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:gap-4">
              <dt className="font-mono font-medium">{r.key}</dt>
              <dd className="text-muted-foreground">{r.policy}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* T-116 (PR-27): the adviser review lifts the draft status that gates the Mengantar/AutoLaris production switches on seller keys. */}
      <section aria-labelledby="terms" className="grid gap-3">
        <h2 id="terms" className="text-lg font-semibold">Syarat penjual</h2>
        <div className="grid gap-2 rounded-lg border p-4 text-sm" data-testid="console-terms">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 font-medium [overflow-wrap:anywhere]">Versi {terms.version}: {terms.title}</p>
            {terms.isDraft ? (
              <StatusBadge label="Draf — belum ditinjau penasihat" tone="warning" data-testid="console-terms-draft" />
            ) : (
              <StatusBadge label="Sudah ditinjau" tone="success" data-testid="console-terms-reviewed" />
            )}
          </div>
          <p className="text-muted-foreground">Terbit {tanggal(terms.publishedAt)}.</p>
          {terms.review ? (
            <p className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
              Ditinjau oleh <span className="font-medium text-foreground">{terms.review.adviserName}</span> pada {tanggalIso(terms.review.reviewedOn)}: {terms.review.note}
            </p>
          ) : (
            <p className="text-muted-foreground">Selama berstatus draf, mode produksi Mengantar dan AutoLaris pada akun milik penjual tidak bisa dibuka.</p>
          )}
        </div>

        <form action={recordTermsReviewAction} className="grid gap-3 rounded-lg border p-4" aria-label={`Catat tinjauan penasihat untuk versi ${terms.version}`}>
          <h3 className="font-medium">Catat tinjauan penasihat untuk versi {terms.version}</h3>
          <CsrfField />
          <input type="hidden" name="version" value={terms.version} />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="terms-adviser">Nama penasihat privasi/hukum</Label>
              <Input id="terms-adviser" name="adviserName" required minLength={2} maxLength={200} autoComplete="off" />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="terms-reviewed-on">Tanggal tinjauan</Label>
              <Input id="terms-reviewed-on" name="reviewedOn" type="date" required max={todayWib} />
            </div>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="terms-note">Catatan tinjauan</Label>
            <Input id="terms-note" name="note" required minLength={5} maxLength={500} placeholder="mis. Ditinjau tanpa perubahan; berlaku untuk pilot" />
          </div>
          <div>
            <SubmitButton pendingText="Mencatat…">Catat tinjauan</SubmitButton>
          </div>
        </form>

        <form action={publishTermsVersionAction} className="grid gap-3 rounded-lg border p-4" aria-label="Terbitkan versi syarat penjual baru">
          <h3 className="font-medium">Terbitkan versi baru</h3>
          <p className="text-sm text-muted-foreground">
            Versi yang sudah terbit tidak bisa diubah. Versi baru berstatus draf sampai tinjauannya dicatat: selama itu mode produksi Mengantar dan AutoLaris
            pada akun milik penjual tidak bisa dibuka (termasuk persetujuan yang sedang menunggu). Setiap pemilik toko diminta menyetujuinya sebelum menyimpan
            kunci penyedia atau rekening bank berikutnya; yang sudah berjalan tidak terhenti.
          </p>
          <CsrfField />
          <input type="hidden" name="baseVersion" value={terms.version} />
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="terms-title">Judul</Label>
            <Input id="terms-title" name="title" required minLength={5} maxLength={200} defaultValue={terms.title} />
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="terms-body">Isi syarat (teks biasa)</Label>
            <Textarea id="terms-body" name="body" required minLength={50} maxLength={20000} rows={12} defaultValue={terms.body} />
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="terms-reason">Alasan penerbitan</Label>
            <Input id="terms-reason" name="reason" required minLength={5} maxLength={500} placeholder="mis. Pembaruan ketentuan rekening bank" />
          </div>
          <div>
            <ConfirmSubmit message={`Terbitkan versi ${terms.version + 1}? Versi ini berstatus draf sampai ditinjau: mode produksi penyedia tertutup selama itu, dan setiap toko diminta menyetujuinya.`}>Terbitkan versi {terms.version + 1}</ConfirmSubmit>
          </div>
        </form>
      </section>
    </section>
  );
}
