import { AccentChoice } from "../accent-choice";
import { ConsoleSection } from "@/components/console-section";
import { FileField } from "@/components/file-field";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SaveBar } from "@/components/save-bar";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { LOGO_CLASS, logoImage } from "@/lib/media";
import { templateLabel, themeLabel } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { getStoreSettings, type Template, themeOf } from "@bukalaris/db";
import { ExternalLinkIcon, EyeIcon } from "lucide-react";
import { cn } from "cn";
import Link from "next/link";
import { saveThemeAction } from "./actions";
import { StorePreview } from "./store-preview";

export const metadata = { title: "Tema toko — Bukalaris" };

const templates: readonly { value: Template; label: string; hint: string }[] = [
  { value: "etalase", label: templateLabel.etalase, hint: "Cocok untuk banyak produk." },
  { value: "minimalis", label: templateLabel.minimalis, hint: "Cocok untuk sedikit produk pilihan." },
  { value: "galeri", label: templateLabel.galeri, hint: "Cocok untuk produk yang dipilih dari fotonya." },
];
const themes = [
  { value: "responsive", label: themeLabel.responsive, hint: "Lebar di komputer, rapi di HP." },
  { value: "mobile", label: themeLabel.mobile, hint: "Satu kolom 480 px, juga di layar lebar." },
] as const;
const OPTION =
  "relative grid cursor-pointer content-start gap-2 rounded-lg p-3 transition-colors hover:bg-canvas has-checked:bg-accent has-disabled:cursor-not-allowed has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

/** Schematic preview of a storefront template drawn with buyer tokens (no screenshots, no inline styles under CSP). */
function TemplateThumb({ template, accent }: { template: Template; accent: string }) {
  return (
    <div aria-hidden data-store-accent={accent === "ink" ? undefined : accent} className="storefront-tokens overflow-hidden rounded-lg border bg-background">
      {template === "etalase" ? (
        <svg viewBox="0 0 240 168" className="block w-full">
          {/* Header: left brand, right search and cart */}
          <rect x="12" y="10" width="44" height="6" rx="2" className="fill-foreground" />
          <rect x="150" y="9" width="46" height="8" rx="4" className="fill-muted" />
          <rect x="202" y="9" width="26" height="8" rx="4" className="fill-primary" />
          <line x1="0" y1="24" x2="240" y2="24" className="stroke-border" strokeWidth="1" />
          {/* Collection pills */}
          <rect x="12" y="32" width="32" height="10" rx="5" className="fill-muted" />
          <rect x="48" y="32" width="38" height="10" rx="5" className="fill-muted" />
          <rect x="90" y="32" width="30" height="10" rx="5" className="fill-muted" />
          {/* Dense 4-column square product grid */}
          {[12, 68, 124, 180].map((x) => (
            <g key={x}>
              <rect x={x} y="50" width="48" height="48" rx="4" className="fill-muted" />
              <rect x={x} y="103" width="38" height="4" rx="1.5" className="fill-foreground/80" />
              <rect x={x} y="111" width="26" height="5" rx="1.5" className="fill-foreground" />
              <rect x={x} y="124" width="48" height="40" rx="4" className="fill-muted" />
            </g>
          ))}
        </svg>
      ) : (
        <svg viewBox="0 0 240 168" className="block w-full">
          {/* Header: centered brand and centered nav underneath */}
          <rect x="94" y="7" width="52" height="6" rx="2" className="fill-foreground" />
          <rect x="12" y="8" width="12" height="5" rx="2" className="fill-muted" />
          <rect x="216" y="8" width="12" height="5" rx="2" className="fill-muted" />
          <rect x="74" y="18" width="18" height="3" rx="1.5" className="fill-muted-foreground/50" />
          <rect x="98" y="18" width="20" height="3" rx="1.5" className="fill-muted-foreground/50" />
          <rect x="124" y="18" width="18" height="3" rx="1.5" className="fill-muted-foreground/50" />
          <rect x="148" y="18" width="18" height="3" rx="1.5" className="fill-muted-foreground/50" />
          <line x1="0" y1="26" x2="240" y2="26" className="stroke-border" strokeWidth="1" />
          {/* Editorial hero banner */}
          <rect x="16" y="33" width="208" height="34" rx="2" className="fill-muted" />
          <rect x="84" y="43" width="72" height="5" rx="2" className="fill-foreground/80" />
          <rect x="104" y="53" width="32" height="6" rx="3" className="fill-primary" />
          {/* 3-column portrait 4:5 product grid with generous space */}
          {[16, 90, 164].map((x) => (
            <g key={x}>
              <rect x={x} y="75" width="60" height="75" rx="2" className="fill-muted" />
              <rect x={x} y="155" width="44" height="3.5" rx="1.5" className="fill-foreground/75" />
              <rect x={x} y="161" width="26" height="2.5" rx="1" className="fill-muted-foreground/60" />
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

/** What the buyer sees, apart from the products and pages: theme, logo, accent colour and layout of the store (D-69, D-88). */
export default async function ThemePage({ searchParams }: PageProps<"/seller/theme">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const s = await getStoreSettings(scope);
  const owner = scope.role === "owner";
  const home = await storefrontUrl(s.slug);
  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        title="Tema"
        description={owner ? undefined : "Hanya pemilik toko yang bisa mengubah tema."}
        action={<a href={home} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}><ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat toko</a>}
      />
      <Notice error={error} saved={saved} />
      <div className={cn("grid items-start gap-6", owner && "lg:grid-cols-[minmax(0,1fr)_24rem]")}>
        {/* Keyed on what is saved: a radio keeps the seller's last click otherwise. */}
        <form key={`${s.template} ${s.theme} ${s.accent} ${s.logo?.version}`} action={saveThemeAction} aria-label="Tampilan toko" className="flex min-w-0 flex-col gap-6">
          <CsrfField />
          <ConsoleSection id="template" title="Tema">
            <fieldset disabled={!owner} aria-label="Tema toko" className="-m-3 grid gap-1 sm:grid-cols-2">
              {templates.map((t) => (
                <div key={t.value} data-testid={`template-option-${t.value}`} className="grid content-start">
                  <label className={OPTION}>
                    <TemplateThumb template={t.value} accent={s.accent} />
                    <span className="flex min-h-6 flex-wrap items-center gap-2 text-sm font-medium">
                      <input type="radio" name="template" value={t.value} defaultChecked={s.template === t.value} className="accent-primary" />
                      {t.label}
                      {s.template === t.value && <StatusBadge label="Dipakai" tone="success" data-testid={`template-active-${t.value}`} />}
                    </span>
                    <span className="pl-5 text-sm text-muted-foreground text-pretty">{t.hint}</span>
                  </label>
                  {owner && <PreviewLink query={`template=${t.value}`} testId={`settings-preview-template-${t.value}`} name={t.label} />}
                </div>
              ))}
            </fieldset>
          </ConsoleSection>
          <ConsoleSection id="layout" title="Tata letak">
            <fieldset disabled={!owner} aria-label="Tata letak toko" className="-m-3 grid gap-1 sm:grid-cols-2">
              {themes.map((t) => (
                <div key={t.value} className="grid content-start">
                  <label className={`${OPTION} text-sm`}>
                    <span className="flex items-center gap-2 font-medium">
                      <input type="radio" name="theme" value={t.value} defaultChecked={s.theme === t.value} className="accent-primary" />
                      {t.label}
                    </span>
                    <span className="pl-5 text-muted-foreground">{t.hint}</span>
                  </label>
                  {owner && <PreviewLink query={`theme=${t.value}`} testId={`settings-preview-${t.value}`} name={t.label} />}
                </div>
              ))}
            </fieldset>
          </ConsoleSection>
          <ConsoleSection id="accent" title="Warna">
            <fieldset disabled={!owner} aria-label="Warna aksen toko"><AccentChoice value={s.accent} of="store" /></fieldset>
          </ConsoleSection>
          <ConsoleSection id="logo" title="Logo" data-testid="settings-logo">
            {s.logo ? (
              <div className="storefront-tokens flex min-h-16 items-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off */}
                <img {...logoImage("/seller/settings", s.logo)} alt={`Logo ${s.name}`} className={LOGO_CLASS} data-testid="settings-logo-image" />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Belum ada logo, jadi nama toko yang tampil.</p>
            )}
            {owner && <FileField name="logo" label={s.logo ? "Ganti logo" : "Logo baru"} button="Pilih gambar" hint="PNG, JPG, atau WebP, maksimal 5 MB." />}
            {owner && s.logo && (
              <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-6"><Checkbox name="removeLogo" />Hapus logo</label>
            )}
          </ConsoleSection>
          {owner && <SaveBar />}
        </form>
        {/* The saved look as a phone shows it: the narrow layout is the same for both choices of "Tata letak". */}
        {owner && (
          <div role="region" aria-label="Pratinjau toko" tabIndex={0} className="min-w-0 rounded-xl lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
            <StorePreview slug={s.slug} theme="mobile" accent={s.accent} view={{ template: s.template, ...themeOf(s.template, s.themeConfig) }} />
          </div>
        )}
      </div>
    </section>
  );
}

const PreviewLink = ({ query, testId, name }: { query: string; testId: string; name: string }) => (
  <Link href={`/seller/settings/preview?${query}`} data-testid={testId} className={buttonVariants({ variant: "ghost", className: "ml-3 justify-self-start" })}>
    <EyeIcon data-icon="inline-start" aria-hidden />Pratinjau<span className="sr-only"> {name}</span>
  </Link>
);
