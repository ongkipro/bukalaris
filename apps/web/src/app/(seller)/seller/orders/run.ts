import "server-only";
import { userError, withError } from "@/lib/errors";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { openedFrom, orderHref } from "./narrowing";

/** The fields of `PickupChoice` as the booking services take them; a platform account has none. */
export const handOver = (f: FormData): Record<string, string> =>
  Object.fromEntries(["pickupType", "pickupAt", "pickupVolume"].flatMap((k) => { const v = f.get(k); return typeof v === "string" ? [[k, v]] : []; }));

/** Run a mutation; on an expected failure go back with a message, otherwise to `done` (same pattern as seller/actions.ts). */
export async function run<T>(back: string, done: (result: T) => string, op: () => Promise<T>) {
  let result: T | undefined;
  let error: string | undefined;
  try {
    result = await op();
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : done(result as T));
}

/** The page of one order as it stood when its form was sent, still tied to the list it was opened from. */
export async function orderPage(orderId: number) {
  const from = (await headers()).get("referer");
  return orderHref(orderId, openedFrom(from && URL.canParse(from) ? new URL(from).searchParams.get("back") : null).href);
}
/** That page with the result of the action. */
export const saved = (page: string, what: string) => `${page}${page.includes("?") ? "&" : "?"}saved=${what}`;
