"use server";

import { requirePortalCsrf } from "@/lib/auth-csrf";
import { innerPath } from "@/lib/notice-token.mts";

import { authForHost } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export async function signOut(csrfInput: unknown) {
  await requirePortalCsrf(csrfInput, "/login");
  const h = await headers();
  await authForHost(h.get("host"))?.auth.api.signOut({ headers: h });
  const raw = csrfInput instanceof FormData ? csrfInput.get("next") : undefined;
  const next = typeof raw === "string" && raw ? innerPath(raw) : "/";
  redirect(next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login");
}
