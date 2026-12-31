import { buttonVariants } from "@/components/ui/button";
import { FilterTabs } from "@/components/filter-tabs";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SaveBar } from "@/components/save-bar";
import { sellerScope } from "@/lib/context";
import { can, freeSlug, getStoreSettings, isPageStarter, listPages, PAGE_STARTERS, type PageKind } from "@bukalaris/db";
import { createPageAction } from "./actions";
import { KIND } from "./kind";
import { PageFields } from "./page-fields";
import { postChoices } from "./post-choices";
import { PagePreview } from "./page-preview";

export async function NewPageScreen({ kind, sp: { error, mulai } }: { kind: PageKind; sp: Record<string, string | string[] | undefined> }) {
  const { base, noun } = KIND[kind];
  const post = kind === "post";
  const scope = await sellerScope();
  const write = can(scope, "catalog.write");
  const key = !post && isPageStarter(mulai) ? mulai : "";
  const starter = key ? PAGE_STARTERS[key] : undefined;
  const filled = starter && { title: starter.label, slug: freeSlug(starter.slug, [...(await listPages(scope)), ...(await listPages(scope, "post"))].map((p) => p.slug)), body: starter.body(scope.storeName) };
  const { template } = await getStoreSettings(scope);
  const choices = post ? await postChoices(scope, write) : undefined;
  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        back={{ href: base, label: `Semua ${noun}` }}
        title={post ? "Tulis artikel" : "Tambah halaman"}
        action={write && <a href="#pratinjau" className={buttonVariants({ variant: "outline", className: "lg:hidden max-sm:min-h-11" })}>Lihat pratinjau</a>}
      />
      <Notice error={error} />
      {write && !post && (
        <FilterTabs
          label="Mulai dari"
          current={key}
          items={[{ value: "", label: "Kosong", href: "/seller/pages/new" }, ...Object.entries(PAGE_STARTERS).map(([value, s]) => ({ value, label: s.label, href: `/seller/pages/new?mulai=${value}` }))]}
        />
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        {/* Keyed on the choice, so another starter replaces the fields. */}
        <KeepForm key={key} id="form-halaman" action={createPageAction.bind(null, kind)} className="scroll-mt-20 flex min-w-0 flex-col gap-6">
          {key && <input type="hidden" name="mulai" value={key} />}
          <PageFields noun={noun} post={choices} d={filled} isNew withStatus={!starter} bodyNote={starter && "Ganti setiap [ISI: …] sebelum menerbitkan."} disabled={!write} />
          {write && <SaveBar>{starter ? "Simpan draf" : `Simpan ${noun}`}</SaveBar>}
        </KeepForm>
        <PagePreview noun={noun} form="form-halaman" title={filled?.title ?? ""} body={filled?.body ?? ""} template={template} />
      </div>
    </section>
  );
}
