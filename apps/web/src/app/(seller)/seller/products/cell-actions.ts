"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { userError } from "@/lib/errors";
import { listReturn } from "@/lib/paging";
import { DomainError, saveStockCount, saveVariantPrices } from "@bukalaris/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { text } from "../_run";

/** `moved`: what somebody else changed since the seller looked. It was left alone, and this is its present number. */
export type CellState = { error?: string; moved?: { variantId: number; price?: number; stock?: number }[]; /** What was sent, to fill the fields again. */ typed?: Record<string, string> };

/** "75000" or "75.000"; anything else is refused, so a comma never turns a price into another one. */
function whole(value: string, name: string): number {
  const typed = value.trim();
  if (!/^(?:\d{1,12}|\d{1,3}(?:\.\d{3}){1,3})$/.test(typed)) throw new DomainError("invalid_input", `Isi ${name} dengan angka, misalnya ${name === "harga" ? "75.000" : "12"}.`);
  return Number(typed.replaceAll(".", ""));
}

/** The changed `price_<id>` and `stock_<id>` of one product, each beside the number the seller saw (`seen_…`). All of them are read before anything is saved. */
async function saveCells(productId: number, f: FormData): Promise<NonNullable<CellState["moved"]>> {
  const scope = await sellerScope();
  const changed = (field: "price" | "stock") =>
    f.getAll("variantId").flatMap((id) => {
      if (!f.has(`${field}_${id}`)) return [];
      const seen = Number(text(f, `seen_${field}_${id}`));
      const next = whole(text(f, `${field}_${id}`), field === "price" ? "harga" : "stok");
      return next === seen ? [] : [{ variantId: Number(id), seen, next }];
    });
  const prices = changed("price"), stocks = changed("stock");
  if (prices.some((p) => p.next === 0)) throw new DomainError("price_required", "Harga minimal Rp 1.");
  const moved: NonNullable<CellState["moved"]> = [];
  const STEP = 25; // what both services take at once
  for (let i = 0; i < prices.length; i += STEP) moved.push(...(await saveVariantPrices(scope, productId, prices.slice(i, i + STEP).map((p) => ({ variantId: p.variantId, seen: p.seen, price: p.next })))).refused);
  for (let i = 0; i < stocks.length; i += STEP) moved.push(...(await saveStockCount(scope, { reason: "Diubah di daftar produk", rows: stocks.slice(i, i + STEP).map((s) => ({ variantId: s.variantId, seen: s.seen, counted: s.next })) })).refused);
  return moved;
}

/** One cell of a list (P-03). */
export async function saveCellAction(productId: number, f: FormData): Promise<CellState> {
  try {
    await requirePortalCsrf(f);
    const moved = await saveCells(productId, f);
    for (const path of ["/seller/products", `/seller/products/${productId}`, "/seller/inventory"]) revalidatePath(path);
    return { moved };
  } catch (err) {
    return { error: userError(err) };
  }
}

/** Every variant of one product, from the panel beside the list. */
export async function saveVariantCellsAction(productId: number, back: string, _prev: CellState, f: FormData): Promise<CellState> {
  const typed = Object.fromEntries([...f.entries()].filter((e): e is [string, string] => /^(price|stock)_\d+$/.test(e[0]) && typeof e[1] === "string"));
  let moved: CellState["moved"];
  try {
    await requirePortalCsrf(f);
    moved = await saveCells(productId, f);
  } catch (err) {
    revalidatePath("/seller/products"); // the prices may be saved already when the stock is refused
    return { error: userError(err), typed };
  }
  if (moved.length) {
    revalidatePath("/seller/products"); // the rows that were saved stand with their new numbers
    return { moved, typed };
  }
  const list = listReturn(back, "/seller/products");
  redirect(`${list}${list.includes("?") ? "&" : "?"}saved=varian`);
}
