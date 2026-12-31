import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { templateLabel } from "@/lib/status";
import { can, getStoreSettings, templatesOf, themeOf } from "@bukalaris/db";
import type { Metadata } from "next";
import Link from "next/link";
import { applyThemeAction } from "../../theme/actions";
import { PreviewDevice } from "../../theme/atur/live-preview";
import { StorePreview } from "../../theme/store-preview";

// SC-35 the three themes in full size before one is used (T-10, D-56, D-116), each in the look it had last; unsaved changes show on `/seller/theme/atur`.
// Owner only (`settings.manage`). The store comes from the seller scope, never from the URL; `?template=` picks only a built-in theme.
export const metadata: Metadata = { title: "Pratinjau tema — Bukalaris", robots: { index: false, follow: false } };

export default async function ThemePreviewPage({ searchParams }: PageProps<"/seller/settings/preview">) {
  const scope = await sellerScope();
  if (!can(scope, "settings.manage"))
    return (
      <section className="grid max-w-2xl gap-6">
        <PageHeader title="Pratinjau tema" />
        <p role="note" data-testid="preview-denied" className="text-sm text-muted-foreground">Hanya pemilik toko yang bisa melihat pratinjau tema.</p>
      </section>
    );
  const s = await getStoreSettings(scope);
  const sp = await searchParams;
  const templates = templatesOf(s.customTemplate);
  const template = templates.find((t) => t === sp.template) ?? s.template;
  const used = template === s.template;
  return (
    <section className="grid gap-6">
      <PageHeader
        title="Pratinjau tema"
        badge={used ? <StatusBadge label="Dipakai" tone="success" /> : <StatusBadge label="Belum dipakai" tone="secondary" />}
        description={used ? "Tema ini sedang dipakai." : `Belum dipakai: pembeli masih melihat tema ${templateLabel[s.template]}.`}
        back={{ href: "/seller/theme", label: "Pilih tema" }}
        action={
          <>
            <Link href={`/seller/theme/atur?tema=${template}`} className={buttonVariants({ variant: "outline", className: "max-sm:min-h-11" })}>Atur</Link>
            {!used && scope.billing.writable && (
              <form action={applyThemeAction}>
                <CsrfField />
                <input type="hidden" name="template" value={template} />
                <SubmitButton className="max-sm:min-h-11" pendingText="Mengganti…">Pakai tema ini</SubmitButton>
              </form>
            )}
          </>
        }
      />
      <nav aria-label="Pilih tema pratinjau" className="flex flex-wrap items-center gap-2">
        {templates.map((t) => (
          <Link key={t} href={`/seller/settings/preview?template=${t}`} aria-current={t === template ? "page" : undefined} data-testid={`preview-template-${t}`} className={buttonVariants({ variant: t === template ? "default" : "outline", className: "max-sm:min-h-11" })}>
            {templateLabel[t]}
          </Link>
        ))}
      </nav>
      {/* A box of its own around it: the store's header sticks to that, not to the console. */}
      <PreviewDevice defaultDevice="desktop">
        <div className="min-w-0 overflow-hidden rounded-xl">
          <StorePreview slug={s.slug} theme={s.theme} accent={s.accent} view={{ template, ...themeOf(template, s.themeConfig) }} />
        </div>
      </PreviewDevice>
    </section>
  );
}
