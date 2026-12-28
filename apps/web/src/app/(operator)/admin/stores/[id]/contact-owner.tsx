import { CaseSelect } from "@/components/case-reason-fields";
import { CopyButton } from "@/components/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { jam } from "@/lib/format";
import { inlineLinkClass } from "@/lib/ui";
import { AccountStep } from "../../accounts/account-action";
import { contactOwnerAction } from "../actions";

/** "Hubungi pemilik" (T-204 G-11): asks for the case and the reason, then the page shows the owner's e-mail for the reveal window. */
export const ContactOwner = ({ storeId, userId, name, panel, openCases, openCaseHref }: { storeId: number; userId: string; name: string; panel: string; openCases: readonly { id: number; caseNumber: string; title: string }[]; openCaseHref: string | false }) => (
  <AccountStep
    name={panel}
    title="Hubungi pemilik"
    note={`Email ${name} tampil 5 menit dan tercatat atas namamu.`}
    trigger={<>Hubungi pemilik<span className="sr-only"> {name}</span></>}
    action={contactOwnerAction.bind(null, storeId, userId)}
    submit={<SubmitButton pendingText="Membuka…">Tampilkan email</SubmitButton>}
  >
    <div className="grid gap-1.5 sm:col-span-2"><CaseSelect id={`${panel}-case`} openCases={openCases} openCaseHref={openCaseHref} about="toko ini" /></div>
    <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor={`${panel}-reason`}>Alasan</Label><Input id={`${panel}-reason`} name="reason" required minLength={5} maxLength={500} autoComplete="off" /></div>
  </AccountStep>
);

/** The e-mail while its window is open. The account holds no phone number, so there is no WhatsApp link here. */
export const OwnerEmail = ({ email, expiresAt }: { email: string; expiresAt: Date }) => (
  <span className="grid gap-0.5" data-testid="owner-email">
    <span className="flex flex-wrap items-center gap-x-2"><a href={`mailto:${email}`} className={inlineLinkClass}>{email}</a><CopyButton value={email} label="email pemilik" /></span>
    <span className="text-xs text-muted-foreground">Tampil sampai <time dateTime={expiresAt.toISOString()}>{jam(expiresAt)} WIB</time></span>
  </span>
);
