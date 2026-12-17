import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { REASON_CODES } from "@/lib/governance";
import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";

type OpenCase = { id: number; caseNumber: string; title: string };

/**
 * The case, reason code and reason fields every Owner console account action shares (UX-22: each action needs a case and a reason),
 * plus a fresh idempotency key per render. Server-rendered only: the key comes from `node:crypto`.
 */
export function CaseReasonFields({ openCases, prefix, reasonLabel = "Alasan", reasonHelp }: { openCases: readonly OpenCase[]; prefix: string; reasonLabel?: string; reasonHelp?: string }) {
  return (
    <>
      <input type="hidden" name="idempotencyKey" value={randomUUID()} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${prefix}-case`}>Kasus terbuka</Label>
        {openCases.length > 0 ? (
          <NativeSelect id={`${prefix}-case`} name="caseRef" required>{openCases.map((c) => <option key={c.id} value={c.caseNumber}>{c.caseNumber} · {c.title}</option>)}</NativeSelect>
        ) : (
          <Input id={`${prefix}-case`} name="caseRef" required placeholder="C-000123" pattern="C-\d{6,}" aria-describedby={`${prefix}-case-help`} />
        )}
        {openCases.length === 0 && <p id={`${prefix}-case-help`} className="text-xs text-muted-foreground">Belum ada kasus terbuka untuk akun ini. Buka kasus dulu di bagian Kasus terbuka.</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${prefix}-code`}>Kode alasan</Label>
        <NativeSelect id={`${prefix}-code`} name="reasonCode">{REASON_CODES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</NativeSelect>
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor={`${prefix}-reason`}>{reasonLabel}</Label>
        <Input id={`${prefix}-reason`} name="reason" required minLength={5} maxLength={500} aria-describedby={reasonHelp ? `${prefix}-reason-help` : undefined} />
        {reasonHelp && <p id={`${prefix}-reason-help`} className="text-xs text-muted-foreground">{reasonHelp}</p>}
      </div>
    </>
  );
}

/** One titled action panel of an account page. */
export const ActionCard = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="grid gap-3 rounded-lg border p-4">
    <h2 id={id} className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);
