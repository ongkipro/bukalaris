"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { adjustStock, DomainError, saveStockCount } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { run } from "../orders/run";

const LIST = "/seller/inventory";

type StockAnswer = { before: number; after: number } | { error: string; /** The stock now, when it moved since the seller looked. */ stock?: number };

/** "Jadi" is a count: it holds only while the stock is still the one the seller saw. "Tambah" and "Kurang" are changes: they count on top of whatever came in between. */
async function changeStock(variantId: number, f: FormData): Promise<StockAnswer> {
  const scope = await sellerScope();
  const way = String(f.get("way") ?? ""), typed = String(f.get("amount") ?? "").trim(), seen = Number(f.get("seen"));
  if (!/^\d{1,7}$/.test(typed)) return { error: "Isi jumlah dengan angka." };
  const amount = Number(typed);
  const reason = f.get("reason") === "lain" ? String(f.get("other") ?? "") : String(f.get("reason") ?? "");
  if (way === "jadi") {
    const { refused } = await saveStockCount(scope, { reason, rows: [{ variantId, seen, counted: amount }] });
    return refused[0] ? { error: `Stok sudah berubah jadi ${refused[0].stock}. Isi lagi.`, stock: refused[0].stock } : { before: seen, after: amount };
  }
  const delta = way === "tambah" ? amount : -amount;
  const after = await adjustStock(scope, variantId, { delta, reason });
  return { before: after - delta, after };
}

/** From the row itself. `keep`: the list is not drawn again, so a row that no longer belongs to its tab can still show what became of it. */
export async function saveStockAction(variantId: number, keep: boolean, f: FormData): Promise<StockAnswer> {
  try {
    await requirePortalCsrf(f);
    const answer = await changeStock(variantId, f);
    if (!keep) revalidatePath(LIST);
    return answer;
  } catch (err) {
    return { error: userError(err) };
  }
}

/** The same form as a page, for a browser without JavaScript. */
export async function adjustStockAction(variantId: number, back: string, f: FormData) {
  const list = listReturn(back, LIST);
  await requirePortalCsrf(f, list);
  await run(list, (r) => { const { before, after } = r as { before: number; after: number }; return `${list}${list.includes("?") ? "&" : "?"}saved=${before}-${after}`; }, async () => {
    const answer = await changeStock(variantId, f);
    if ("error" in answer) throw new DomainError("stock", answer.error);
    return answer;
  });
}

export type StockCountState = {
  error?: string;
  saved?: number;
  refused?: number;
  reason?: string;
  /** Per variant: the stock the next save compares with, the number still in the field, and the count that was refused and must be repeated. */
  rows?: Record<number, { stock: number; typed: string; was?: string }>;
};

/** "Hitung stok" (C31): only the filled-in rows are sent on; what was typed survives an error. A refused row comes back
 * empty, so saving again without a new count cannot write the old number over the order that came in between. */
export async function saveStockCountAction(previous: StockCountState, f: FormData): Promise<StockCountState> {
  const reason = String(f.get("reason") ?? "");
  const form = f.getAll("variantId").map((v) => ({ variantId: Number(v), seen: Number(f.get(`seen_${v}`)), typed: String(f.get(`count_${v}`) ?? "").trim(), was: previous.rows?.[Number(v)]?.was }));
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    const { saved, refused } = await saveStockCount(scope, { reason, rows: form.filter((r) => r.typed !== "").map((r) => ({ variantId: r.variantId, seen: r.seen, counted: Number(r.typed) })) });
    revalidatePath(LIST);
    const changed = new Map(refused.map((r) => [r.variantId, r.stock]));
    return {
      saved,
      refused: refused.length,
      reason,
      rows: Object.fromEntries(form.map((r) => {
        const stock = changed.get(r.variantId);
        return [r.variantId, stock !== undefined ? { stock, typed: "", was: r.typed } : r.typed === "" ? { stock: r.seen, typed: "", was: r.was } : { stock: Number(r.typed), typed: "" }];
      })),
    };
  } catch (err) {
    return { error: userError(err), reason, rows: Object.fromEntries(form.map((r) => [r.variantId, { stock: r.seen, typed: r.typed, was: r.was }])) };
  }
}
