import { Panel } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { coverThumb } from "@/lib/media-thumb";
import { templateLabel } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { can, coverImages, getStoreSettings, productPage, templatesOf, type Template } from "@bukalaris/db";
import { ExternalLinkIcon } from "lucide-react";
import Link from "next/link";
import { applyThemeAction } from "./actions";
import { TemplateThumb } from "./template-thumb";

export const metadata = { title: "Pilih tema — Bukalaris" };

const SUITS: Record<Template, string> = {
  etalase: "Untuk banyak produk, dengan promo di depan.",
  minimalis: "Untuk sedikit produk pilihan, dengan satu gambar besar.",
  galeri: "Untuk produk yang dipilih dari fotonya.",
  "custom-a": "Dibuat khusus untuk tokomu.",
  "custom-b": "Dibuat khusus untuk tokomu.",
};

/** The three themes of the storefront (D-116) and the store's own custom one, if it has one (D-120); how the chosen one looks is set on `/seller/theme/atur`. */
export default async function ThemesPage({ searchParams }: PageProps<"/seller/theme">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const s = await getStoreSettings(scope);
  const [home, { products }] = await Promise.all([storefrontUrl(s.slug), productPage(scope, { tab: "active", sort: "sold" })]);
  const covers = await coverImages(scope, products.map((p) => p.id));
  const photos = products.flatMap((p) => coverThumb(p.id, covers.get(p.id)) ?? []).slice(0, 8);
  const owner = can(scope, "settings.manage");
  const changed = saved === s.template && `Toko sekarang memakai tema ${templateLabel[s.template]}. Produk, warna, dan logo tetap sama.`;
  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        title="Pilih tema"
        description={owner ? undefined : "Hanya pemilik toko yang bisa mengubah tema."}
        action={<a href={home} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}><ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat toko</a>}
      />
      <Notice error={error} saved={changed || undefined} {...(changed && { savedText: changed })} />
      <ul id="template" aria-label="Tema toko" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templatesOf(s.customTemplate).map((t) => {
          const used = t === s.template;
          const name = <span className="sr-only"> {templateLabel[t]}</span>;
          return (
            <li key={t} data-testid={`template-option-${t}`} className="grid min-w-0">
              <Panel className="grid-rows-[auto_1fr_auto]">
                {owner ? (
                  // The picture opens what the button below opens; that button is the one for the keyboard.
                  <Link href={`/seller/settings/preview?template=${t}`} tabIndex={-1} aria-hidden className="rounded-lg transition-shadow hover:shadow-lg hover:ring-2 hover:ring-primary/40"><TemplateThumb template={t} accent={s.accent} photos={photos} /></Link>
                ) : <TemplateThumb template={t} accent={s.accent} photos={photos} />}
                <div className="grid content-start gap-1">
                  <div className="flex min-h-6 flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold">{templateLabel[t]}</h2>
                    {used && <StatusBadge label="Dipakai" tone="success" data-testid={`template-active-${t}`} />}
                  </div>
                  <p className="text-sm text-pretty text-muted-foreground">{SUITS[t]}</p>
                </div>
                {owner && (
                  <div className="flex flex-wrap gap-2">
                    {!used && scope.billing.writable && (
                      <form action={applyThemeAction}>
                        <CsrfField />
                        <input type="hidden" name="template" value={t} />
                        <SubmitButton variant="outline" className="max-sm:min-h-11" pendingText="Mengganti…">Pakai tema ini{name}</SubmitButton>
                      </form>
                    )}
                    <Link href={`/seller/theme/atur?tema=${t}`} className={buttonVariants({ variant: used ? "default" : "ghost", className: "max-sm:min-h-11" })}>Atur{name}</Link>
                    <Link href={`/seller/settings/preview?template=${t}`} className={buttonVariants({ variant: "ghost", className: "max-sm:min-h-11" })}>Pratinjau{name}</Link>
                  </div>
                )}
              </Panel>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
