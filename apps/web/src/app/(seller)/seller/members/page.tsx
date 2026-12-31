import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection, Facts, Panel } from "@/components/console-section";
import { Disclosure } from "@/components/disclosure";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, keepPanelClass } from "@/components/panel-form";
import { RowMenu } from "@/components/row-menu";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { invitationStatusLabel, invitationStatusTone, roleLabel } from "@/lib/status";
import { can, listInvitations, listMembers } from "@bukalaris/db";
import { ShieldIcon, UserIcon, UserMinusIcon, UserPlusIcon } from "lucide-react";
import { changeMemberAction, inviteMemberAction, resendInvitationAction, revokeInvitationAction } from "../actions";

export const metadata = { title: "Anggota toko — Bukalaris" };

const ROLES = { owner: "semua halaman, termasuk uang, pengaturan, dan anggota.", staff: "pesanan, produk, stok, halaman toko, dan ulasan. Bisa melihat angka penjualan dan nomor HP pelanggan. Tidak bisa membuka Keuangan atau mengubah rekening, promo, pengaturan, dan anggota. Email pesanan baru juga sampai ke staf; email lain hanya ke pemilik." };

/** The mail server's word, never the invitee's inbox. */
const MAIL = { waiting: "Undangan menunggu dikirim", sent: "Undangan diterima server email", failed: "Undangan gagal dikirim" } as const;

export default async function MembersPage({ searchParams }: PageProps<"/seller/members">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const manage = can(scope, "members.manage");
  const [members, invitations] = await Promise.all([listMembers(scope), manage ? listInvitations(scope) : Promise.resolve([])]);
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Anggota toko"
        description={manage ? undefined : "Hanya pemilik yang bisa mengubah anggota."}
        action={
          manage && (
            <SidePanel
              name="undang"
              title="Undang anggota"
              description="Tautan dikirim ke email, berlaku 7 hari dan sekali pakai."
              trigger={<><UserPlusIcon data-icon="inline-start" aria-hidden />Undang anggota</>}
            >
              <KeepForm key={invitations.length} action={inviteMemberAction} className={keepPanelClass} aria-label="Undang anggota">
                <PanelBody>
                  <div className="grid gap-2">
                    <Label htmlFor="invite-email">Email</Label>
                    <Input id="invite-email" name="email" type="email" autoComplete="off" required />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="invite-role">Peran</Label>
                    <NativeSelect id="invite-role" name="role" defaultValue="staff" aria-describedby="invite-role-help">
                      <option value="staff">{roleLabel.staff}</option>
                      <option value="owner">{roleLabel.owner}</option>
                    </NativeSelect>
                    <p id="invite-role-help" className="text-xs text-muted-foreground">
                      {roleLabel.staff}: {ROLES.staff}<br />{roleLabel.owner}: {ROLES.owner}
                    </p>
                  </div>
                </PanelBody>
                <PanelFooter>
                  <SubmitButton pendingText="Mengirim…">Kirim undangan</SubmitButton>
                </PanelFooter>
              </KeepForm>
            </SidePanel>
          )
        }
      />
      <Notice error={error} saved={saved} />

      <div id="anggota" className="grid min-w-0 gap-3">
        <Table cards>
          <caption className="sr-only">Anggota toko</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Anggota</TableHead>
              <TableHead>Peran</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => (
              <TableRow key={m.userId}>
                <TableCell place="name" className="whitespace-normal">
                  <span className="block font-medium">{m.name}</span>
                  <span className="block break-all text-xs text-muted-foreground">{m.email}</span>
                </TableCell>
                <TableCell place="state">
                  {manage ? (
                    <RowMenu
                      label={`Ubah peran ${m.name}: ${roleLabel[m.role]}`}
                      status={<StatusBadge label={roleLabel[m.role]} tone={m.role === "owner" ? "default" : "secondary"} />}
                      items={[
                        m.role === "staff" && {
                          label: "Jadikan pemilik",
                          icon: <ShieldIcon />,
                          action: changeMemberAction.bind(null, m.userId),
                          fields: { role: "owner" },
                          confirm: {
                            title: `Jadikan ${m.name} pemilik toko?`,
                            message: "Pemilik bisa mengelola pengaturan, pembayaran, dan anggota toko.",
                            label: "Jadikan pemilik",
                          },
                        },
                        m.role === "owner" && {
                          label: "Jadikan staf",
                          icon: <UserIcon />,
                          action: changeMemberAction.bind(null, m.userId),
                          fields: { role: "staff" },
                          confirm: {
                            title: `Ubah ${m.name} menjadi staf?`,
                            message: `Staf mengurus ${ROLES.staff}`,
                            label: "Jadikan staf",
                          },
                        },
                        {
                          label: "Hapus dari toko",
                          icon: <UserMinusIcon />,
                          action: changeMemberAction.bind(null, m.userId),
                          fields: { role: "remove" },
                          danger: true,
                          separated: true,
                          confirm: {
                            title: `Hapus ${m.name} dari toko?`,
                            message: `Akses ${m.email} ke Seller Admin toko ini dicabut saat itu juga.`,
                            label: "Hapus dari toko",
                          },
                        },
                      ]}
                    />
                  ) : (
                    <StatusBadge label={roleLabel[m.role]} tone={m.role === "owner" ? "default" : "secondary"} />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Panel className="gap-0 py-2 sm:py-3">
          <Disclosure title="Hak akses Pemilik dan Staf">
            <Facts columns={2} items={[[roleLabel.owner, ROLES.owner], [roleLabel.staff, ROLES.staff]]} />
          </Disclosure>
        </Panel>
      </div>

      {invitations.length > 0 && (
        <ConsoleSection id="undangan" title="Undangan tertunda">
            <Table cards>
              <caption className="sr-only">Undangan tertunda</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Peran &amp; status</TableHead>
                  <TableHead><span className="sr-only">Tindakan</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell place="name" className="font-medium whitespace-normal"><span className="break-all">{i.email}</span></TableCell>
                    <TableCell place="state" className="whitespace-normal">
                      <span className="flex flex-wrap items-center gap-2">
                        <span>{roleLabel[i.role]}</span>
                        <StatusBadge label={invitationStatusLabel[i.status]} tone={invitationStatusTone[i.status]} />
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Berlaku sampai <time dateTime={i.expiresAt.toISOString()}>{tanggal(i.expiresAt)}</time>
                      </span>
                      {i.mail && <span className={`block text-xs ${i.mail === "failed" ? "text-destructive" : "text-muted-foreground"}`} data-testid="invitation-mail">{MAIL[i.mail]}</span>}
                    </TableCell>
                    <TableCell place="step" className="text-right">
                      <span className="flex flex-wrap justify-end gap-2">
                        <form action={resendInvitationAction.bind(null, i.id)}>
                          <CsrfField />
                          <SubmitButton size="sm" variant="outline" pendingText="Mengirim…" className="max-sm:h-11">Kirim ulang<span className="sr-only"> undangan {i.email}</span></SubmitButton>
                        </form>
                        <form action={revokeInvitationAction.bind(null, i.id)}>
                          <CsrfField />
                          <ConfirmSubmit
                            size="sm"
                            variant="outline"
                            className="max-sm:h-11"
                            aria-label={`Batalkan undangan ${i.email}`}
                            title={`Batalkan undangan untuk ${i.email}?`}
                            message="Tautan undangan langsung tidak berlaku."
                            confirmLabel="Batalkan undangan"
                          >
                            Batalkan
                          </ConfirmSubmit>
                        </form>
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
        </ConsoleSection>
      )}
    </section>
  );
}
