import { CircleAlertIcon, CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";

const LOOK = {
  error: { icon: CircleAlertIcon, className: "bg-destructive/8 text-destructive" },
  warning: { icon: TriangleAlertIcon, className: "bg-amber-500/12 text-amber-900 dark:text-amber-200" },
  success: { icon: CircleCheckIcon, className: "bg-emerald-600/8 text-emerald-800 dark:text-emerald-300" },
} as const;

/**
 * The message `Notice` renders, for client forms that hold their own result (the auth forms, a side panel). It imports nothing from the server,
 * so it can ship to the browser; `Notice` reads `?error=` / `?saved=` and renders through it. An error interrupts (`alert`); a success and a partial
 * result (`warning`) are read politely (`status`). `toast`: in the consoles a short success floats over the page and fades (globals.css,
 * `data-notice`); everywhere else, and for the other tones, the message stays in the page.
 */
export function NoticeMessage({ tone, id, toast = false, children }: { tone: keyof typeof LOOK; id?: string; toast?: boolean; children: ReactNode }) {
  const { icon: Icon, className } = LOOK[tone];
  return (
    <p id={id} role={tone === "error" ? "alert" : "status"} data-notice={toast && tone === "success" ? "toast" : undefined} className={`col-span-full flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-sm ${className}`}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
