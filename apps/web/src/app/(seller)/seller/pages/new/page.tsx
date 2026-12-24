import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SaveBar } from "@/components/save-bar";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { can, freeSlug, getStoreSettings, isPageStarter, listPages, PAGE_STARTERS } from "@bukalaris/db";
import { createPageAction } from "../actions";
import { PageFields } from "../page-fields";
import { PagePreview } from "../page-preview";

export const metadata = { title: "Tambah halaman — Bukalaris" };

export default async function NewPagePage({ searchParams }: PageProps<"/seller/pages/new">) {
  const { error, mulai } = await searchParams;
  const scope = await sellerScope();
  const write = can(scope, "catalog.write");
  const key = isPageStarter(mulai) ? mulai : "";
  const starter = key ? PAGE_STARTERS[key] : undefined;
  const filled = starter && { title: starter.label, slug: freeSlug(starter.slug, (await listPages(scope)).map((p) => p.slug)), body: starter.body(scope.storeName) };
  const { template } = await getStoreSettings(scope);
  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        back={{ href: "/seller/pages", label: "Semua halaman" }}
        title="Tambah halaman"
      />
      <Notice error={error} />
      {write && (
        <FilterTabs
          label="Mulai dari"
          current={key}
          items={[{ value: "", label: "Kosong", href: "/seller/pages/new" }, ...Object.entries(PAGE_STARTERS).map(([value, s]) => ({ value, label: s.label, href: `/seller/pages/new?mulai=${value}` }))]}
        />
      )}
      <div className={filled && "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]"}>
        {/* Keyed on the choice, so another starter replaces the fields. */}
        <form key={key} action={createPageAction} className="flex min-w-0 flex-col gap-6">
          <CsrfField />
          {key && <input type="hidden" name="mulai" value={key} />}
          <PageFields d={filled} isNew withStatus={!starter} bodyNote={starter && "Ganti setiap [ISI: …] sebelum menerbitkan."} disabled={!write} />
          {write && <SaveBar>{starter ? "Simpan draf" : "Simpan halaman"}</SaveBar>}
        </form>
        {filled && <PagePreview title={filled.title} body={filled.body} template={template} />}
      </div>
    </section>
  );
}
