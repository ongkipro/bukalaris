import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The banner `Notice` renders, for client forms that hold their own result (the auth forms). It imports nothing from the server,
 * so it can ship to the browser; `Notice` reads `?error=` / `?saved=` and renders through it.
 */
export function NoticeMessage({ tone, id, children }: { tone: "error" | "success"; id?: string; children: ReactNode }) {
  if (tone === "error")
    return (
      <p id={id} role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
        <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="min-w-0 break-words">{children}</span>
      </p>
    );
  return (
    <p id={id} role="status" className="flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-600/5 px-3 py-2.5 text-sm text-emerald-800 dark:text-emerald-300">
      <CircleCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
