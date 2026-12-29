import "server-only";
import type { KeepFormState } from "@/components/keep-form";
import { userError, withError } from "@/lib/errors";
import { redirect } from "next/navigation";

export const text = (f: FormData, k: string) => String(f.get(k) ?? "");

/** Run a mutation; on an expected failure go back with a message, otherwise to `done`. */
export async function run(back: string, done: (result: unknown) => string, op: () => Promise<unknown>) {
  let result: unknown;
  let error: string | undefined;
  try {
    result = await op();
  } catch (err) {
    error = userError(err);
  }
  redirect(error ? withError(back, error) : done(result));
}

/** The same for a `KeepForm`: the refusal is answered in the form, which keeps what was typed. */
export async function keep<T>(done: (result: T) => string, op: () => Promise<T>): Promise<KeepFormState> {
  let result: T;
  try {
    result = await op();
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(done(result));
}

/** The `?saved=` of new variants when the variant "Default" was in play (`replacingDefault`). */
export const addedNote = (first: "hidden" | "in_flash_sale" | null) => first && (first === "hidden" ? "varian-ganti" : "varian-promo");
