"use server";

import type { KeepFormState } from "@/components/keep-form";
import { requirePortalCsrf } from "@/lib/auth-csrf";
import { sellerScope } from "@/lib/context";
import { savedAt, userError } from "@/lib/errors";
import { addCustomerNote, addOrderNote, deleteNote, type NoteSubject } from "@bukalaris/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { customerBack, customerHref } from "../customers/segments";
import { orderPage, run } from "./run";

/** The page the form stood on, still tied to the list it was opened from. */
async function pageOf(about: NoteSubject, id: number) {
  if (about === "order") return orderPage(id);
  const from = (await headers()).get("referer");
  return customerHref(id, customerBack(from && URL.canParse(from) ? new URL(from).searchParams.get("back") : null));
}

export async function addNoteAction(about: NoteSubject, id: number, _prev: KeepFormState, f: FormData): Promise<KeepFormState> {
  try {
    await requirePortalCsrf(f);
    const scope = await sellerScope();
    await (about === "order" ? addOrderNote : addCustomerNote)(scope, id, { body: String(f.get("body") ?? "") });
  } catch (err) {
    return { error: userError(err) };
  }
  redirect(savedAt(await pageOf(about, id), "catatan", "note"));
}

export async function deleteNoteAction(about: NoteSubject, id: number, noteId: number, f: FormData) {
  await requirePortalCsrf(f, about === "order" ? `/seller/orders/${id}` : `/seller/customers/${id}`);
  const scope = await sellerScope();
  const back = await pageOf(about, id);
  await run(back, () => savedAt(back, "catatan", "note_gone"), () => deleteNote(scope, noteId));
}
