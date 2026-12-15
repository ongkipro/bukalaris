import { CsrfField } from "@/lib/auth-csrf-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { invitationStatusLabel, invitationStatusTone, roleLabel } from "@/lib/status";
import { can, listInvitations, listMembers } from "@bukalaris/db";
import { changeMemberAction, inviteMemberAction, revokeInvitationAction } from "../actions";

export const metadata = { title: "Anggota toko — Bukalaris" };

export default async function MembersPage({ searchParams }: PageProps<"/seller/members">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const members = await listMembers(scope);
  const manage = can(scope, "members.manage");
  const invitations = manage ? await listInvitations(scope) : [];
  return (
    <section className="grid gap-8">
      <div className="grid gap-6">
        <PageHeader
          title="Anggota toko"
          description={manage ? "Pemilik mengelola toko dan anggotanya; staf mengelola katalog, stok dan pesanan. Toko wajib punya minimal satu pemilik." : "Hanya pemilik yang dapat mengubah anggota."}
        />
        <Notice error={error} saved={saved} />
        <Table>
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
                <TableCell className="whitespace-normal">
                  {/* Name over e-mail in one cell: at 320 px a separate e-mail column left a few characters per line and pushed the role form out of view. */}
                  <span className="block font-medium">{m.name}</span>
                  <span className="block break-all text-xs text-muted-foreground">{m.email}</span>
                </TableCell>
                <TableCell>
                  {manage ? (
                    <form action={changeMemberAction.bind(null, m.userId)} className="flex flex-wrap items-center gap-2">
        <CsrfField />
                      <label htmlFor={`role-${m.userId}`} className="sr-only">Peran {m.name}</label>
                      <NativeSelect id={`role-${m.userId}`} name="role" defaultValue={m.role} className="w-32 sm:w-44">
                        <option value="owner">{roleLabel.owner}</option>
                        <option value="staff">{roleLabel.staff}</option>
                        <option value="remove">Hapus dari toko</option>
                      </NativeSelect>
                      <ConfirmSubmit
                        size="sm"
                        variant="outline"
                        message={`Hapus ${m.name} (${m.email}) dari toko? Akses ke Seller Admin toko ini dicabut saat itu juga.`}
                        onlyWhen={{ field: "role", equals: "remove" }}
                      >
                        Terapkan
                      </ConfirmSubmit>
                    </form>
                  ) : (
                    roleLabel[m.role]
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {manage && (
        <section aria-labelledby="undang" className="grid gap-4">
          <div>
            <h2 id="undang" className="text-lg font-semibold">Undang anggota</h2>
            <p className="text-sm text-muted-foreground">Tautan undangan dikirim ke email, berlaku 7 hari dan hanya bisa dipakai sekali.</p>
          </div>
          <form action={inviteMemberAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
        <CsrfField />
            <div className="grid gap-2">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" name="email" type="email" autoComplete="off" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="invite-role">Peran</Label>
              <NativeSelect id="invite-role" name="role" defaultValue="staff" className="sm:w-36">
                <option value="staff">{roleLabel.staff}</option>
                <option value="owner">{roleLabel.owner}</option>
              </NativeSelect>
            </div>
            <SubmitButton pendingText="Mengirim…">Kirim undangan</SubmitButton>
          </form>

          <h3 className="text-sm font-medium">Undangan tertunda</h3>
          {invitations.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Tidak ada undangan tertunda.</p>
          ) : (
            <Table>
              <caption className="sr-only">Undangan tertunda</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Peran dan status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((i) => (
                  <TableRow key={i.id}>
                    {/* Two columns, like the member rows: at 320 px five columns pushed "Batalkan" out of view. */}
                    <TableCell className="whitespace-normal break-all">{i.email}</TableCell>
                    <TableCell className="whitespace-normal">
                      <span className="flex flex-wrap items-center gap-2">
                        {roleLabel[i.role]}
                        <StatusBadge label={invitationStatusLabel[i.status]} tone={invitationStatusTone[i.status]} />
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Berlaku sampai <time dateTime={i.expiresAt.toISOString()}>{tanggal(i.expiresAt)}</time>
                      </span>
                      <form action={revokeInvitationAction.bind(null, i.id)} className="mt-2">
        <CsrfField />
                        <SubmitButton size="sm" variant="outline" aria-label={`Batalkan undangan ${i.email}`} pendingText="Membatalkan…">Batalkan</SubmitButton>
                      </form>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}
    </section>
  );
}
