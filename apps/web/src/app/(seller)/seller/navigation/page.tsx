import { ConsoleSection } from "@/components/console-section";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SaveBar } from "@/components/save-bar";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { storefrontUrl } from "@/lib/storefront";
import { can, getMenus, hasPublishedPosts, listCollections, listLandingPages, listPages, MENU_LABEL_MAX, MENU_MAX_CHILDREN, MENU_MAX_ITEMS, MENUS, promoHubTitle, type MenuId } from "@bukalaris/db";
import { ExternalLinkIcon, RotateCcwIcon } from "lucide-react";
import { resetMenuAction, saveMenusAction } from "./actions";
import { MenuEditor, type Targets } from "./menu-editor";

export const metadata = { title: "Navigasi — Bukalaris" };

const SAVED: Record<string, string> = { menu: "Menu tersimpan.", reset: "Menu kembali mengikuti koleksi dan halaman toko." };
const SECTION: Record<MenuId, { title: string }> = {
  header: { title: "Menu header" },
  footer: { title: "Menu footer" },
};

const resetForm = (id: MenuId) => `reset-${id}`;

/** SC-09 (T-170): the two menus of the storefront, one form. */
export default async function NavigationPage({ searchParams }: PageProps<"/seller/navigation">) {
  const sp = await searchParams;
  const scope = await sellerScope();
  const [menus, collections, pages, landings, promo, blog] = await Promise.all([getMenus(scope), listCollections(scope), listPages(scope), listLandingPages(scope), promoHubTitle(scope), hasPublishedPosts(scope)]);
  const option = ({ id, title, status }: { id: number; title: string; status: string }) => ({ id, title, live: status === "published" });
  const targets: Targets = { collection: collections.map(option), page: pages.map(option), landing: landings.map(option), promo: promo !== null, blog };
  const write = can(scope, "catalog.write");
  const saved = typeof sp.saved === "string" ? SAVED[sp.saved] : undefined;
  const home = await storefrontUrl(scope.storeSlug);
  return (
    <section className="grid gap-6">
      <PageHeader
        width="form"
        title="Navigasi"
        action={<a href={home} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}><ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat toko</a>}
      />
      <Notice error={sp.error} saved={saved && "1"} savedText={saved} />
      <KeepForm key={`${menus.header.updatedAt} ${menus.footer.updatedAt}`} action={saveMenusAction.bind(null, { header: menus.header.updatedAt, footer: menus.footer.updatedAt })} aria-label="Menu toko" className="flex flex-col gap-6">
        {MENUS.map((id) => {
          const { custom, items } = menus[id];
          return (
            <ConsoleSection
              key={id}
              id={`menu-${id}`}
              title={SECTION[id].title}
              description={custom ? "Diatur sendiri." : "Otomatis berisi koleksi dan halaman yang terbit."}
              data-testid={`menu-${id}`}
              action={custom && write && (
                <ConfirmSubmit form={resetForm(id)} variant="outline" title={`Kembalikan ${SECTION[id].title.toLowerCase()} ke otomatis?`} message="Susunan sekarang dihapus, menu kembali mengikuti koleksi dan halaman yang terbit." confirmLabel="Kembalikan">
                  <RotateCcwIcon data-icon="inline-start" aria-hidden />Kembalikan ke otomatis
                </ConfirmSubmit>
              )}
            >
              <MenuEditor
                menu={id}
                title={SECTION[id].title}
                initial={items}
                targets={targets}
                write={write}
                limits={{ items: MENU_MAX_ITEMS, children: MENU_MAX_CHILDREN, label: MENU_LABEL_MAX }}
              />
            </ConsoleSection>
          );
        })}
        {write && <SaveBar>Simpan menu</SaveBar>}
      </KeepForm>
      {/* Outside the form above: a form cannot hold another one. */}
      {write && MENUS.map((id) => menus[id].custom && <form key={id} id={resetForm(id)} hidden action={resetMenuAction.bind(null, id, menus[id].updatedAt)}><CsrfField /></form>)}
    </section>
  );
}
