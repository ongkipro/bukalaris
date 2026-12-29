import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { templateLabel, themeLabel } from "@/lib/status";
import { can, getStoreSettings, TEMPLATES, themeOf } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { saveThemeAction } from "../../theme/actions";
import { StorePreview } from "../../theme/store-preview";

// SC-10 theme preview before publish (T-10, D-56). Owner only (`settings.manage`, the same capability that saves the theme).
// The store comes from the seller scope, never from the URL; `?theme=` and `?template=` pick only built-in presentation options.
// The public storefront has no such input: it always renders the saved theme and template.
export const metadata: Metadata = { title: "Pratinjau tema — Bukalaris", robots: { index: false, follow: false } };

const themes = ["responsive", "mobile"] as const;

export default async function ThemePreviewPage({ searchParams }: PageProps<"/seller/settings/preview">) {
  const scope = await sellerScope();
  if (!can(scope, "settings.manage"))
    return (
      <section className="grid max-w-2xl gap-6">
        <PageHeader title="Pratinjau tema" />
        <p role="note" data-testid="preview-denied" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa melihat pratinjau tema.</p>
      </section>
    );
  const { slug, accent, theme: savedTheme, template: savedTemplate, themeConfig } = await getStoreSettings(scope);
  const sp = await searchParams;
  const theme = themes.find((t) => t === sp.theme) ?? themes.find((t) => t === savedTheme) ?? "responsive";
  const template = TEMPLATES.find((t) => t === sp.template) ?? TEMPLATES.find((t) => t === savedTemplate) ?? "etalase";
  const isCurrent = theme === savedTheme && template === savedTemplate;
  const themeHref = (t: (typeof themes)[number]) => (sp.template ? `/seller/settings/preview?template=${template}&theme=${t}` : `/seller/settings/preview?theme=${t}`);
  const templateHref = (tpl: (typeof TEMPLATES)[number]) => (sp.theme ? `/seller/settings/preview?template=${tpl}&theme=${theme}` : `/seller/settings/preview?template=${tpl}`);
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Pratinjau tema"
        description={isCurrent ? "Tampilan ini sedang dipakai." : "Belum disimpan: pembeli masih melihat tampilan yang aktif."}
        back={{ href: "/seller/theme", label: "Kembali ke tema" }}
        action={!isCurrent && (
          <form action={saveThemeAction}>
            <CsrfField />
            <input type="hidden" name="template" value={template} />
            <input type="hidden" name="theme" value={theme} />
            <input type="hidden" name="accent" value={accent} />
            <SubmitButton>Pakai</SubmitButton>
          </form>
        )}
      />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <nav aria-label="Pilih tema pratinjau" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Tema</span>
          {TEMPLATES.map((tpl) => (
            <Link
              key={tpl}
              href={templateHref(tpl)}
              aria-current={tpl === template ? "page" : undefined}
              data-testid={`preview-template-${tpl}`}
              className={buttonVariants({ variant: tpl === template ? "default" : "outline" })}
            >
              {templateLabel[tpl]}
            </Link>
          ))}
        </nav>
        <nav aria-label="Pilih tata letak pratinjau" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Tata letak</span>
          {themes.map((t) => (
            <Link
              key={t}
              href={themeHref(t)}
              aria-current={t === theme ? "page" : undefined}
              data-testid={`preview-theme-${t}`}
              className={buttonVariants({ variant: t === theme ? "default" : "outline" })}
            >
              {themeLabel[t]}
            </Link>
          ))}
        </nav>
      </div>
      <StorePreview slug={slug} theme={theme} accent={accent} view={{ template, ...themeOf(template, themeConfig) }} />
    </section>
  );
}
