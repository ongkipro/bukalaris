import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { REASON_CODES } from "@/lib/governance";
import { randomUUID } from "node:crypto";
import Link from "next/link";

type OpenCase = { id: number; caseNumber: string; title: string };

/** The open case an action cites, chosen by its number and title. Without one the form cannot be sent, and "Buka kasus" (`openCaseHref`, for staff who may) stands under it. */
export const CaseSelect = ({ id, openCases, openCaseHref, about = "akun ini" }: { id: string; openCases: readonly OpenCase[]; openCaseHref?: string | false; about?: string }) => (
  <>
    <Label htmlFor={id}>Kasus terbuka</Label>
    <NativeSelect id={id} name="caseRef" required aria-describedby={openCases.length ? undefined : `${id}-help`}>
      {openCases.length ? openCases.map((c) => <option key={c.id} value={c.caseNumber}>{c.caseNumber} · {c.title}</option>) : <option value="">Belum ada</option>}
    </NativeSelect>
    {openCases.length === 0 && (
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        Butuh kasus terbuka tentang {about}.{openCaseHref && <> <Link href={openCaseHref} scroll={false} className="inline-flex min-h-6 items-center font-medium text-primary underline underline-offset-4">Buka kasus</Link></>}
      </p>
    )}
  </>
);

/**
 * The case, reason code and reason fields every Owner console account action shares (UX-22: each action needs a case and a reason),
 * plus a fresh idempotency key per render. They stand inside the step that needs them, never on the page itself.
 * Server-rendered only: the key comes from `node:crypto`.
 */
export function CaseReasonFields({ openCases, openCaseHref, prefix, reasonLabel = "Alasan", reasonHelp }: { openCases: readonly OpenCase[]; openCaseHref?: string | false; prefix: string; reasonLabel?: string; reasonHelp?: string }) {
  return (
    <>
      <input type="hidden" name="idempotencyKey" value={randomUUID()} />
      <div className="grid gap-1.5"><CaseSelect id={`${prefix}-case`} openCases={openCases} {...(openCaseHref && { openCaseHref })} /></div>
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
