import { ConfirmSubmit } from "@/components/confirm-submit";
import { ConsoleSection } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { channelStateLabel, channelStateTone } from "@/lib/status";
import { can, listChannels } from "@bukalaris/db";
import { PlusIcon } from "lucide-react";
import { revokeChannelAction } from "./actions";
import { CreateChannelForm } from "./create-channel-form";

export const metadata = { title: "Channel — Bukalaris" };

/** SC-21: headless channels and their private tokens (owner only, IAM-11). */
export default async function ChannelsPage({ searchParams }: PageProps<"/seller/channels">) {
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  if (!can(scope, "integrations.manage")) {
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader title="Channel" />
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm">
          Hanya pemilik toko yang bisa mengelola channel.
        </p>
      </section>
    );
  }
  const channels = await listChannels(scope);
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Channel"
        description="Jual produk toko ini di website lain milikmu."
        action={
          <SidePanel name="baru" title="Channel baru" description="Token hanya tampil sekali." trigger={<><PlusIcon data-icon="inline-start" aria-hidden />Tambah channel</>}>
            <CreateChannelForm />
          </SidePanel>
        }
      />
      <Notice error={error} saved={saved} />

      <ConsoleSection id="daftar-channel" title="Daftar channel">
        {channels.length === 0 ? (
          <EmptyState title="Belum ada channel">Satu channel untuk satu website.</EmptyState>
        ) : (
          <Table className="max-md:block">
            <caption className="sr-only">Daftar channel</caption>
            <TableHeader className="max-md:sr-only">
              <TableRow>
                <TableHead>Channel</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Tindakan</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {channels.map((c) => (
                <TableRow key={c.id} className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-start max-md:gap-y-1.5 max-md:py-3 max-md:*:px-3 max-md:*:py-0" data-testid={`channel-${c.id}`}>
                  <TableCell className="align-top whitespace-normal max-md:col-start-1 max-md:row-start-1">
                    <span className="block font-medium [overflow-wrap:anywhere]">{c.name}</span>
                    <span className="mt-0.5 block font-mono text-xs break-all">{c.origin}{c.returnPath}</span>
                    <span className="mt-0.5 block font-mono text-xs break-all text-muted-foreground">blsk_{c.tokenPrefix}_…</span>
                  </TableCell>
                  <TableCell className="align-top whitespace-normal max-md:col-start-1 max-md:row-start-2">
                    <StatusBadge label={channelStateLabel[c.state]} tone={channelStateTone[c.state]} />
                    {c.state !== "revoked" && c.expiresAt && <span className="mt-1 block text-xs text-muted-foreground">sampai {tanggal(c.expiresAt)}</span>}
                    {c.revokedAt && <span className="mt-1 block text-xs text-muted-foreground">{tanggal(c.revokedAt)}</span>}
                  </TableCell>
                  <TableCell className="text-right align-top max-md:col-start-2 max-md:row-span-2 max-md:row-start-1">
                    {c.state !== "revoked" && (
                      <form action={revokeChannelAction.bind(null, c.id)}>
                        <CsrfField />
                        <ConfirmSubmit
                          size="sm"
                          variant="outline"
                          className="max-md:h-11"
                          aria-label={`Cabut ${c.name}`}
                          message={`Cabut channel "${c.name}"? Website yang memakainya langsung berhenti, dan token tidak bisa dipulihkan.`}
                        >
                          Cabut
                        </ConfirmSubmit>
                      </form>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ConsoleSection>
    </section>
  );
}
