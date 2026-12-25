"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt } from "@/lib/errors";
import { addDomain, checkDomain, removeDomain, setPrimaryDomain } from "@bukalaris/db";
import { run, text } from "../../_run";

const PAGE = "/seller/settings/domains";

export async function addDomainAction(f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(`${PAGE}?panel=baru`, () => savedAt(PAGE, "domain", "baru"), () => addDomain(scope, text(f, "host")));
}

export async function checkDomainAction(id: number, f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, (answered) => savedAt(PAGE, "domain", answered ? "dicek" : "nanti"), () => checkDomain(scope, id));
}

/** `null`: back to the store's address at Bukalaris. */
export async function setPrimaryDomainAction(id: number | null, f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, () => savedAt(PAGE, "domain"), () => setPrimaryDomain(scope, id));
}

export async function removeDomainAction(id: number, f: FormData) {
  await requirePortalCsrf(f, PAGE);
  const scope = await sellerScope();
  await run(PAGE, () => savedAt(PAGE, "domain"), () => removeDomain(scope, id));
}
