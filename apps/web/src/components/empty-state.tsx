import { CircleCheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Mascot, type MascotPose } from "./mascot";
import { RequestCode } from "./request-code";

const TITLE = { new: undefined, none: undefined, done: "Beres. Tidak ada yang menunggu.", failed: "Gagal dibaca. Ini bukan berarti 0." } as const;

/**
 * Why a list holds nothing, and what to do next (ADMIN-UI section 6). `new`: never used, the only form with the mascot, and only as a whole page or the
 * main list (inside a panel the picture is left out, globals.css). `none`, the same as `filtered`: this search or filter matched nothing, so `action`
 * widens it; also for a page the reader may not open. `done`: a queue that is empty because the work is finished, one line. `failed`: the source did
 * not answer, which is never a zero. Paragraphs, not headings, so the page keeps exactly one h1.
 */
export function EmptyState({ title, children, action, filtered = false, kind = filtered ? "none" : "new", pose = "empty", ...props }: { title?: string; children?: ReactNode; action?: ReactNode; filtered?: boolean; kind?: keyof typeof TITLE; pose?: MascotPose } & ComponentProps<"div">) {
  const text = title ?? TITLE[kind];
  if (kind === "done") return (
    <div data-empty {...props} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl bg-card px-4 py-4 text-sm sm:px-6">
      <div className="flex min-w-0 items-start gap-2.5">
        <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
        <div className="grid gap-0.5">
          <p className="font-medium text-foreground">{text}</p>
          {children && <p className="text-muted-foreground">{children}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
  return (
    <div data-empty role={kind === "failed" ? "alert" : undefined} {...props} className="grid justify-items-center gap-2 px-4 py-10 text-center">
      {kind === "new" && <Mascot pose={pose} className="mb-2 size-30" />}
      <p className="text-base font-semibold">{text}</p>
      {children && <p className="max-w-prose text-sm text-muted-foreground text-pretty">{children}</p>}
      {kind === "failed" && <RequestCode />}
      {/* An empty address is this page with its own query: a plain reload, also without JavaScript. */}
      {(action || kind === "failed") && <div className="mt-4 flex flex-wrap justify-center gap-2">{action ?? <a href="" className="inline-flex min-h-9 items-center font-medium text-primary underline-offset-4 hover:underline max-sm:min-h-11">Coba lagi</a>}</div>}
    </div>
  );
}
