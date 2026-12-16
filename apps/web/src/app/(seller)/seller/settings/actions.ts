"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";

import { sellerScope } from "@/lib/context";
import { unlinkMedia, writeLogo } from "@/lib/media";
import { removeStoreLogo, setStoreLogo, updateStoreSettings } from "@bukalaris/db";
import { run, text } from "../_run";

export async function updateSettingsAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/settings");
  const scope = await sellerScope();
  await run("/seller/settings", () => "/seller/settings?saved=1", () =>
    updateStoreSettings(scope, {
      name: text(f, "name"),
      description: text(f, "description"),
      whatsapp: text(f, "whatsapp"),
      theme: text(f, "theme"),
      accent: text(f, "accent"),
    }),
  );
}

const unlinkAll = async (keys: string[]) => void (await Promise.all(keys.map(unlinkMedia)));

/**
 * T-136 (D-69): the logo is sniffed and rendered in packages/db; its files are written inside the transaction that records it, and
 * `setStoreLogo` removes them again, while it still holds the store row, if writing or recording fails (review finding 1). The previous
 * logo's files go only after the commit, so a failed upload keeps the logo the buyers see.
 */
export async function uploadLogoAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/settings");
  const scope = await sellerScope();
  await run("/seller/settings", () => "/seller/settings?saved=1#logo", async () => {
    const file = f.get("logo");
    const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
    const { stale } = await setStoreLogo(scope, bytes, writeLogo, unlinkAll);
    await unlinkAll(stale);
  });
}


export async function removeLogoAction(f: FormData) {
  await requirePortalCsrf(f, "/seller/settings");
  const scope = await sellerScope();
  await run("/seller/settings", () => "/seller/settings?saved=1#logo", async () => {
    await unlinkAll(await removeStoreLogo(scope));
  });
}
