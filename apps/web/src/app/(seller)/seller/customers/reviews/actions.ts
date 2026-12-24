"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError, withSaved, withUndo } from "@/lib/errors";
import { answerReview, DomainError, setReviewsAutoShow, setReviewStatus } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { run, text } from "../../_run";

const LIST = "/seller/customers/reviews";
/** `back` is the browser's own address of the list, so only a query of this page is accepted; `row`: the review the reader comes back to. */
function listAt(back: unknown, row?: number) {
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${LIST}?`) ? back.slice(LIST.length + 1) : "");
  for (const key of ["saved", "error", "panel"]) query.delete(key);
  return `${LIST}${query.size ? `?${query}` : ""}${Number.isSafeInteger(row) ? `#ulasan-${row}` : ""}`;
}

export async function reviewStatusAction(id: number, status: "shown" | "hidden", expectedUpdatedAt: string, back: string, row: number, f: FormData) {
  const list = listAt(back, row);
  await requirePortalCsrf(f, list);
  const scope = await sellerScope();
  const taken = (former: unknown) => withUndo({ message: status === "shown" ? "Ulasan ditampilkan di halaman produk." : "Ulasan disembunyikan dari halaman produk.", kind: "review.status", target: id, former: String(former), left: status, store: scope.storeId, back: list });
  await run(list, taken, async () => {
    if (status !== "shown" && status !== "hidden") throw new DomainError("invalid_input", "Tindakan tidak dikenal.");
    return setReviewStatus(scope, id, status, { expectedUpdatedAt });
  });
}

/** The answer is refused in place, so nothing typed is lost. */
export async function answerReviewAction(id: number, expectedUpdatedAt: string, back: string, _prev: { error?: string }, f: FormData): Promise<{ error?: string }> {
  try {
    await requirePortalCsrf(f);
    await answerReview(await sellerScope(), id, text(f, "reply"), { expectedUpdatedAt });
  } catch (err) {
    revalidatePath(LIST); // the words may have changed: they are shown beside the typed answer, which stays
    return { error: userError(err) };
  }
  redirect(withSaved(listAt(back, id), "reply"));
}

export async function reviewsAutoShowAction(on: boolean, back: string, f: FormData) {
  await requirePortalCsrf(f, listAt(back));
  const scope = await sellerScope();
  await run(listAt(back), () => withSaved(listAt(back), on ? "auto-on" : "auto-off"), () => setReviewsAutoShow(scope, on === true));
}
