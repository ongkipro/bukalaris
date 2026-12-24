"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError, withError } from "@/lib/errors";
import { DomainError, resetMenu, saveMenu } from "@bukalaris/db";
import { redirect } from "next/navigation";
import { run, text } from "../_run";

const PAGE = "/seller/navigation";

/** The whole menu at once; a refusal is answered in place, so the seller's changes stay on the page. */
export async function saveMenuAction(menu: string, expectedUpdatedAt: string, _prev: { error?: string }, f: FormData): Promise<{ error?: string }> {
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    let items: unknown;
    try {
      items = JSON.parse(text(f, "items"));
    } catch {
      throw new DomainError("invalid_input", "Isi menu tidak terbaca. Muat ulang halaman, lalu coba lagi.");
    }
    await saveMenu(scope, menu, items, { expectedUpdatedAt });
  } catch (err) {
    const error = userError(err);
    if (err instanceof DomainError && err.code === "stale_edit") redirect(withError(PAGE, error)); // the message says that the newest menu is on the page
    return { error };
  }
  redirect(`${PAGE}?saved=${menu === "footer" ? "footer" : "header"}`);
}

export async function resetMenuAction(menu: string, expectedUpdatedAt: string, f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, () => `${PAGE}?saved=reset`, () => resetMenu(scope, menu, { expectedUpdatedAt }));
}
