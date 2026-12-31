import { ConfirmSubmit } from "@/components/confirm-submit";
import { Facts } from "@/components/console-section";
import { StatusBadge } from "@/components/status-badge";
import { CsrfField } from "@/lib/auth-csrf-form";
import type { LiveApproval } from "@bukalaris/db";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/**
 * One four-eyes step on the page of its subject: ask, wait for a second person, run. `request` is `liveApproval(op, subject)`: the server finds it by
 * action and subject, so no number is typed, and only the reader's own approved request gets the button. `run` receives its id and must run the stored
 * payload (`approvedRequest`, then `consumeApproval`), never values from the form. `ask` is the way to ask: shown while nothing is open, or when `again`.
 * `facts` says in words what was asked. `children`: fields the run itself needs, such as a receipt.
 */
export function ApprovalStep({ request, ask, again = false, facts = [], run, runLabel, runVariant, confirm, children }: {
  request: Pick<LiveApproval, "id" | "step" | "status"> | null;
  ask: ReactNode;
  again?: boolean;
  facts?: readonly (readonly [label: string, value: ReactNode])[];
  run: (approvalId: number, form: FormData) => Promise<void>;
  runLabel: string;
  runVariant?: ComponentProps<typeof ConfirmSubmit>["variant"];
  confirm: { title: string; message: string };
  children?: ReactNode;
}) {
  if (!request) return ask;
  const { id, step, status } = request;
  const statusLabel = step === "ready" ? "Siap dijalankan" : step === "waiting" ? "Menunggu orang kedua" : status === "pending" ? "Diajukan orang lain" : "Sudah disetujui";
  const statusTone = step === "ready" ? "success" : step === "waiting" ? "warning" : "secondary";
  const href = step !== "others" ? `/admin/approvals?tab=${step === "ready" ? "ready" : "mine"}` : status === "pending" ? "/admin/approvals" : "/admin/approvals?tab=decided";
  const linkLabel = step === "waiting" ? `Buka Persetujuan (#${id})` : step === "others" && status === "pending" ? `Tinjau di Persetujuan (#${id})` : `Lihat persetujuan #${id}`;
  const hint = step === "ready"
    ? "Sudah disetujui orang kedua. Periksa rinciannya lalu jalankan."
    : step === "waiting"
      ? "Staf kedua perlu menyetujuinya di Persetujuan sebelum bisa dijalankan."
      : status === "pending"
        ? "Diajukan staf lain. Kamu bisa memutuskannya di halaman Persetujuan."
        : "Dijalankan oleh yang mengajukan.";
  return (
    <div className="grid gap-3 rounded-lg bg-canvas p-4 text-sm" data-testid="approval-step" data-step={step}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusBadge label={statusLabel} tone={statusTone} />
        <Link href={href} className="inline-flex min-h-6 items-center text-xs font-medium text-primary tabular-nums underline-offset-4 hover:underline max-sm:min-h-11">{linkLabel}</Link>
      </div>
      <p className="text-muted-foreground">{hint}</p>
      {facts.length > 0 && <Facts items={facts} />}
      {step === "ready" && (
        <form action={run.bind(null, id)} className="grid justify-items-start gap-3" aria-label={runLabel}>
          <CsrfField />
          {children}
          <ConfirmSubmit variant={runVariant} className="max-sm:h-11" {...confirm}>{runLabel}</ConfirmSubmit>
        </form>
      )}
      {again && ask}
    </div>
  );
}
