"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { DomainError, MENUS, resetMenu, saveMenus, type MenuId } from "@bukalaris/db";
import type { KeepFormState } from "@/components/keep-form";
import { redirect } from "next/navigation";
import { run, text } from "../_run";

const PAGE = "/seller/navigation";

/** The changed menus at once (`items-<menu>` is only sent for those); a refusal is answered in place, so the seller's changes stay on the page. */
export async function saveMenusAction(expected: Record<MenuId, string>, _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    const read = (menu: MenuId): unknown => {
      try {
        return JSON.parse(text(f, `items-${menu}`));
      } catch {
        throw new DomainError("invalid_input", "Isi menu tidak terbaca. Muat ulang halaman, lalu coba lagi.");
      }
    };
    await saveMenus(scope, Object.fromEntries(MENUS.filter((m) => f.has(`items-${m}`)).map((m) => [m, { items: read(m), expectedUpdatedAt: expected[m] }])));
  } catch (err) {
    const error = userError(err);
    if (err instanceof DomainError && err.code === "stale_edit") redirect(withError(PAGE, error)); // the message says that the newest menu is on the page
    return { error };
  }
  redirect(`${PAGE}?saved=menu`);
}

export async function resetMenuAction(menu: string, expectedUpdatedAt: string, f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, () => `${PAGE}?saved=reset`, () => resetMenu(scope, menu, { expectedUpdatedAt }));
}
