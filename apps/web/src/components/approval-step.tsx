import { ConfirmSubmit } from "@/components/confirm-submit";
import { Facts } from "@/components/console-section";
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
  const number = (
    <Link href={step !== "others" ? `/admin/approvals?tab=${step === "ready" ? "ready" : "mine"}` : status === "pending" ? "/admin/approvals" : "/admin/approvals?tab=decided"} className="inline-flex min-h-6 items-center tabular-nums underline underline-offset-4">#{id}</Link>
  );
  return (
    <div className="grid gap-3 text-sm" data-testid="approval-step" data-step={step}>
      <p className="font-medium">
        {step === "ready" ? <>Siap dijalankan ({number})</> : step === "waiting" ? <>Menunggu orang kedua ({number})</> : status === "pending" ? <>Diajukan orang lain ({number})</> : <>Sudah disetujui ({number})</>}
      </p>
      {facts.length > 0 && <Facts items={facts} />}
      {step === "others" && status === "approved" && <p className="text-muted-foreground">Dijalankan oleh yang mengajukan.</p>}
      {step === "ready" && (
        <form action={run.bind(null, id)} className="grid justify-items-start gap-3" aria-label={runLabel}>
          <CsrfField />
          {children}
          <ConfirmSubmit variant={runVariant} {...confirm}>{runLabel}</ConfirmSubmit>
        </form>
      )}
      {again && ask}
    </div>
  );
}
