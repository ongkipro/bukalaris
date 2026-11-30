import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { can, listMemberships, type Applicant, type MembershipStatus } from "@bukalaris/db";
import { reviewAction } from "../actions";
import { membershipLabel, membershipTone, SAVED } from "../labels";
import { AffiliateTabs } from "../tabs";

export const metadata = { title: "Afiliator — Bukalaris" };

const ORDER: Record<MembershipStatus, number> = { pending: 0, active: 1, suspended: 2, rejected: 3 };

/** SC-35 (T-110, ADR-0015 decision 1, C-A4): applicants and members of this store. The seller sees the display name, channels and note only (no contact data). */
export default async function AffiliateMembersPage({ searchParams }: PageProps<"/seller/affiliates/members">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const rows = (await listMemberships(scope)).sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.membershipId - b.membershipId);
  const manage = can(scope, "affiliate.blocks.manage");
  const savedKey = typeof saved === "string" ? saved : undefined;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Afiliator" description="Pengajuan menunggu tinjauan ada di atas. Setujui afiliator yang cocok dengan toko Anda; tangguhkan bila perlu. Penangguhan menghentikan komisi baru, komisi yang sudah tercatat tetap dibayar." />
      <AffiliateTabs current="/seller/affiliates/members" />
      <Notice error={error} saved={savedKey} savedText={savedKey ? SAVED[savedKey] : undefined} />
      {!manage && <p role="note" className="text-sm text-muted-foreground" data-testid="read-only-note">Hanya pemilik toko yang dapat menyetujui, menolak atau menangguhkan afiliator.</p>}
      {rows.length === 0 ? (
        <EmptyState title="Belum ada pengajuan">Afiliator yang mengajukan diri ke toko Anda muncul di sini setelah program dibuka.</EmptyState>
      ) : (
        <ul className="divide-y rounded-lg border" aria-label="Daftar afiliator">
          {rows.map((m) => (
            <li key={m.membershipId} className="grid gap-3 p-4 text-sm" data-testid={`membership-${m.affiliateId}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium break-words">{m.displayName}</span>
                <span className="text-muted-foreground">#{m.affiliateId}</span>
                <StatusBadge label={membershipLabel[m.status]} tone={membershipTone[m.status]} />
              </div>
              <dl className="grid gap-1 text-muted-foreground">
                <div className="flex flex-wrap gap-x-1">
                  <dt>Diajukan</dt>
                  <dd><time dateTime={m.appliedAt.toISOString()}>{tanggal(m.appliedAt)}</time></dd>
                </div>
                {m.channels.length > 0 && (
                  <div className="grid gap-0.5">
                    <dt>Kanal promosi</dt>
                    <dd>
                      <ul className="grid gap-0.5 text-foreground">
                        {m.channels.map((c, i) => <li key={i} className="[overflow-wrap:anywhere]">{c}</li>)}
                      </ul>
                    </dd>
                  </div>
                )}
                {m.applicationNote && (
                  <div className="grid gap-0.5">
                    <dt>Catatan pengajuan</dt>
                    <dd className="whitespace-pre-line text-foreground [overflow-wrap:anywhere]">{m.applicationNote}</dd>
                  </div>
                )}
                {m.statusReason && (
                  <div className="flex flex-wrap gap-x-1">
                    <dt>Alasan</dt>
                    <dd className="[overflow-wrap:anywhere]">{m.statusReason}</dd>
                  </div>
                )}
              </dl>
              {manage && <ReviewForms m={m} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The moves the membership guard allows from each state: pending → active | rejected, active → suspended, suspended → active. */
function ReviewForms({ m }: { m: Applicant }) {
  const approve = (label: string) => (
    <form action={reviewAction}>
      <CsrfField />
      <input type="hidden" name="membershipId" value={m.membershipId} />
      <input type="hidden" name="to" value="active" />
      <SubmitButton size="sm">{label}</SubmitButton>
    </form>
  );
  const withReason = (to: "rejected" | "suspended", label: string, confirm: string) => (
    <form action={reviewAction} className="flex flex-wrap items-end gap-2" aria-label={`${label} ${m.displayName}`}>
      <CsrfField />
      <input type="hidden" name="membershipId" value={m.membershipId} />
      <input type="hidden" name="to" value={to} />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <Label htmlFor={`reason-${to}-${m.membershipId}`}>Alasan {label.toLowerCase()}</Label>
        <Input id={`reason-${to}-${m.membershipId}`} name="reason" required maxLength={300} autoComplete="off" className="min-w-40" />
      </div>
      <ConfirmSubmit size="sm" variant="outline" message={confirm}>{label}</ConfirmSubmit>
    </form>
  );
  if (m.status === "pending")
    return (
      <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-end">
        {approve("Setujui")}
        {withReason("rejected", "Tolak", `Tolak pengajuan ${m.displayName}?`)}
      </div>
    );
  if (m.status === "active") return withReason("suspended", "Tangguhkan", `Tangguhkan ${m.displayName}? Tautan dan kodenya berhenti menghasilkan komisi baru di toko ini.`);
  if (m.status === "suspended") return approve("Aktifkan lagi");
  return null;
}
