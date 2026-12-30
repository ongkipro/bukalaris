import { KeepForm } from "@/components/keep-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Code, ConsoleSection, Facts, Panel } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { consoleGate } from "@/lib/console-gate";
import { tanggal, tanggalIso } from "@/lib/format";
import { billingOverview, companyTaxProfile, consoleSellerTerms, consoleSettings, gatewayEnabled, transferAccount } from "@bukalaris/db";
import { RESERVED_HOST_LABEL_LIST, RESERVED_LOOKALIKE_LABEL_LIST } from "@bukalaris/db/host";
import Link from "next/link";
import { AccessDenied } from "../access-denied";
import { CompanyPanel, companyFacts, NotFilled } from "../billing/company-data";
import { publishTermsVersionAction, recordTermsReviewAction } from "./actions";
import { keepPanelClass } from "../cases/open-case-panel";

export const metadata = { title: "Pengaturan platform" };

/** Labels that are reserved for the platform. `berkah` and `bos` are retired, kept reserved so no store can claim them (T-70). */
const RETIRED = new Set(["berkah", "bos"]);
const LOOKALIKE = new Set<string>(RESERVED_LOOKALIKE_LABEL_LIST);
const ACTIVE_SURFACE = new Set(["owner", "app", "checkout", "affiliate", "buyer", "logs"]);

export default async function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  const g = await consoleGate("/admin/settings");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const billing = g.caps.includes("billing.read");
  const [s, terms, company, account, plan] = await Promise.all([consoleSettings(g.op), consoleSellerTerms(g.op), billing ? companyTaxProfile(g.op) : null, billing ? transferAccount(g.op.exec) : null, billing ? billingOverview(g.op) : null]);
  const noFaktur = company && companyFacts(company).filter(([, value]) => !value).map(([label]) => label);
  const { error, saved, version } = await searchParams;
  const savedText =
    saved === "terms_review"
      ? "Tinjauan penasihat tercatat. Versi ini bukan draf lagi."
      : saved === "terms_published" && typeof version === "string" && /^\d{1,15}$/.test(version)
        ? `Syarat penjual versi ${version} terbit sebagai draf. Setiap toko diminta menyetujuinya.`
        : saved === "company"
          ? "Data perusahaan tersimpan."
          : undefined;
  const todayWib = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const productionProviders = gatewayEnabled() ? "Mengantar dan AutoLaris" : "Mengantar";

  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Pengaturan platform" />
      <Notice error={typeof error === "string" ? error : undefined} saved={savedText ? "1" : undefined} savedText={savedText} />

      {company && (
        <ConsoleSection id="perusahaan" title="Data perusahaan" description="Dipakai untuk faktur pajak dan pembayaran langganan. Nama dan alamat tercetak di tagihan penjual." action={g.caps.includes("tax.manage") && <CompanyPanel company={company} from="settings" />}>
          <div data-testid="settings-company" className="grid gap-4">
            <Facts
              columns={2}
              items={[
                ...companyFacts(company).map(([label, value]) => [label, value || <NotFilled key={label} />] as const),
                ["Rekening tujuan langganan", <span key="a" className="flex flex-wrap items-center gap-x-3">
                  {account ? `${account.bank} ${account.accountNumber}, atas nama ${account.holder}` : <NotFilled />}
                  {g.caps.includes("billing.manage") && <Link href="/admin/billing?tab=paket#rekening" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4">{account ? "Ubah rekening" : "Isi rekening"}</Link>}
                </span>],
              ]}
            />
            {(!account || (plan!.plan.ppnEnabled && noFaktur!.length > 0)) && (
              <ul className="grid gap-1 rounded-lg bg-warning-soft px-3 py-2.5 text-sm" data-testid="settings-company-missing">
                {plan!.plan.ppnEnabled && noFaktur!.length > 0 && <li>PPN menyala, tapi data untuk faktur pajak belum lengkap: {noFaktur!.join(", ")}.</li>}
                {!account && <li>Rekening tujuan belum ada, jadi penjual belum bisa mentransfer langganan.</li>}
              </ul>
            )}
          </div>
        </ConsoleSection>
      )}

      {/* T-116 (PR-27): the adviser review lifts the draft status that gates the Mengantar/AutoLaris production switches on seller keys. */}
      <ConsoleSection
        id="terms"
        title="Syarat penjual"
        action={
          terms.isDraft ? (
            <StatusBadge label="Draf, belum ditinjau penasihat" tone="warning" data-testid="console-terms-draft" />
          ) : (
            <StatusBadge label="Sudah ditinjau" tone="success" data-testid="console-terms-reviewed" />
          )
        }
      >
        <div className="grid gap-1.5 text-sm" data-testid="console-terms">
          <p className="min-w-0 font-medium [overflow-wrap:anywhere]">Versi {terms.version}: {terms.title}</p>
          <p className="text-muted-foreground">Terbit {tanggal(terms.publishedAt)}.</p>
          {terms.review ? (
            <p className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
              Ditinjau oleh <span className="font-medium text-foreground">{terms.review.adviserName}</span> pada {tanggalIso(terms.review.reviewedOn)}: {terms.review.note}
            </p>
          ) : (
            <p className="text-muted-foreground">Selama masih draf, mode produksi {productionProviders} di akun penjual tidak bisa dibuka.</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <SidePanel name="tinjauan" title={`Tinjauan penasihat versi ${terms.version}`} trigger="Catat tinjauan penasihat" triggerVariant="outline">
            <KeepForm action={recordTermsReviewAction} className={keepPanelClass} aria-label={`Catat tinjauan penasihat untuk versi ${terms.version}`}>
              <PanelBody>
                <input type="hidden" name="version" value={terms.version} />
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor="terms-adviser">Nama penasihat privasi/hukum</Label>
                  <Input id="terms-adviser" name="adviserName" required minLength={2} maxLength={200} autoComplete="off" />
                </div>
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor="terms-reviewed-on">Tanggal tinjauan</Label>
                  <Input id="terms-reviewed-on" name="reviewedOn" type="date" required max={todayWib} />
                </div>
                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor="terms-note">Catatan tinjauan</Label>
                  <Input id="terms-note" name="note" required minLength={5} maxLength={500} placeholder="mis. Ditinjau tanpa perubahan; berlaku untuk pilot" />
                </div>
              </PanelBody>
              <PanelFooter><SubmitButton pendingText="Mencatat…">Catat tinjauan</SubmitButton></PanelFooter>
            </KeepForm>
          </SidePanel>
          <SidePanel
            name="versi-baru"
            title="Terbitkan syarat versi baru"
            wide
            trigger="Terbitkan versi baru"
            triggerVariant="outline"
            description="Versi yang sudah terbit tidak bisa diubah. Toko harus menyetujuinya sebelum menyimpan kunci atau rekening baru."
          >
            <KeepForm action={publishTermsVersionAction} className={keepPanelClass} aria-label="Terbitkan versi syarat penjual baru">
              <PanelBody>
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
              </PanelBody>
              <PanelFooter>
                <ConfirmSubmit
                  title={`Terbitkan versi ${terms.version + 1}?`}
                  message="Setiap toko diminta menyetujui versi ini. Mode produksi yang sudah terbuka tetap jalan; membukanya, termasuk persetujuan yang menunggu, harus menunggu versi ini ditinjau."
                >
                  Terbitkan versi {terms.version + 1}
                </ConfirmSubmit>
              </PanelFooter>
            </KeepForm>
          </SidePanel>
        </div>
      </ConsoleSection>

      <Panel id="referensi">
        <Disclosure title="Referensi teknis">
          <div className="grid gap-6">
            <Facts items={[["Domain induk toko", <Code key="d">{s.rootDomain ?? "belum dikonfigurasi"}</Code>], ...s.rateLimits.map((x) => [x.key, x.policy] as const)]} />
            <div className="grid gap-2">
              <h2 className="text-xs font-medium text-muted-foreground">Alamat yang dicadangkan</h2>
              <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                {[...RESERVED_HOST_LABEL_LIST, ...RESERVED_LOOKALIKE_LABEL_LIST].map((label) => (
                  <li key={label} className="flex flex-wrap items-center justify-between gap-2">
                    <Code>{label}</Code>
                    <span className="text-xs text-muted-foreground">{RETIRED.has(label) ? "Tidak dipakai, tetap dicadangkan" : ACTIVE_SURFACE.has(label) ? "Aktif" : LOOKALIKE.has(label) ? "Mirip halaman Bukalaris" : "Infrastruktur"}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Disclosure>
      </Panel>
    </section>
  );
}
