import { Facts } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Disclosure } from "@/components/disclosure";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PlainActions } from "@/components/plain-actions";
import { RowMenu } from "@/components/row-menu";
import { SaveBar } from "@/components/save-bar";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { sellerScope } from "@/lib/context";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { can, getPage, getStoreSettings } from "@bukalaris/db";
import { ExternalLinkIcon, EyeOffIcon, Undo2Icon } from "lucide-react";
import { notFound } from "next/navigation";
import { discardPageDraftAction, unpublishPageAction, updatePageAction } from "../actions";
import { PageFields, SlugField } from "../page-fields";
import { PagePreview } from "../page-preview";

const SAVED_TEXT: Record<string, string> = {
  published: "Halaman terbit.",
  discarded: "Perubahan dibatalkan. Draf kembali ke versi terbit terakhir.",
  unpublished: "Halaman ditarik dari toko. Draf dan versi terbit terakhir tetap tersimpan.",
};

export default async function PageEditor({ params, searchParams }: PageProps<"/seller/pages/[id]">) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const pageId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const [p, { template }] = await Promise.all([Number.isSafeInteger(pageId) ? getPage(scope, pageId) : null, getStoreSettings(scope)]);
  if (!p) notFound();
  const write = can(scope, "catalog.write");
  const url = await storefrontUrl(scope.storeSlug, `/pages/${p.slug}`);
  const live = p.status === "published";
  const savedKey = typeof saved === "string" ? saved : undefined;
  const savedText =
    savedKey === "draft"
      ? live
        ? "Draf tersimpan. Judul dan isi di toko belum berubah sampai diterbitkan."
        : "Draf tersimpan."
      : ((savedKey && SAVED_TEXT[savedKey]) ?? "Tersimpan.");
  // Every action on this screen carries the version it was rendered from: a save from a stale tab is refused (D-48, as SC-03 in D-44).
  const version = p.updatedAt.toISOString();

  const discard = p.draftAhead && { label: "Batalkan perubahan", action: discardPageDraftAction.bind(null, p.id, version) };
  const unpublish = live && { label: "Tarik dari toko", action: unpublishPageAction.bind(null, p.id, version) };

  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        back={{ href: "/seller/pages", label: "Semua halaman" }}
        title={p.title}
        badge={
          <span className="flex flex-wrap gap-1.5">
            <StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />
            {live && p.draftAhead && <StatusBadge label="Perubahan belum terbit" tone="warning" data-testid="page-draft-ahead" />}
          </span>
        }
        action={
          <>
            {live && (
              <a href={url} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}>
                <ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat di toko
              </a>
            )}
            {write && (p.draftAhead || live) && (
              <RowMenu
                text="Lainnya"
                label={`Aksi lain untuk ${p.title}`}
                items={[
                  discard && { ...discard, icon: <Undo2Icon />, confirm: { title: "Batalkan perubahan?", message: "Draf kembali ke versi yang terbit terakhir." } },
                  unpublish && { ...unpublish, icon: <EyeOffIcon />, danger: true, confirm: { title: `Tarik “${p.publishedTitle ?? p.title}” dari toko?`, message: "Draf dan versi terbit terakhir tetap tersimpan." } },
                ]}
              />
            )}
          </>
        }
      />
      <Notice error={error} saved={saved} savedText={savedText} />
      {write && <PlainActions items={[discard, unpublish]} />}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        {/* Keyed on the version: after any change (publish, discard, unpublish, or another tab's save that made this tab stale)
            the fields remount with the server's latest text; an uncontrolled textarea ignores a new defaultValue once edited.
            A stale refusal therefore shows the newer version and the seller redoes the change (as SC-03, D-44). */}
        <form key={version} action={updatePageAction.bind(null, p.id)} className="flex min-w-0 flex-col gap-6">
          <CsrfField />
          <input type="hidden" name="expectedUpdatedAt" value={version} />
          <PageFields d={p} isNew={false} disabled={!write}>
            <Disclosure title="Lainnya" meta={`/pages/${p.slug}`}>
              <SlugField value={p.slug} note={live ? "Alamat baru langsung berlaku saat disimpan, dan yang lama tidak bisa dibuka lagi." : undefined} />
              <Facts
                columns={2}
                items={[
                  [
                    "Alamat halaman",
                    <span key="url" className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="break-all">{url}</span>
                      <CopyButton value={url} label="alamat halaman" />
                    </span>,
                  ],
                  [
                    "ID halaman",
                    <span key="id" className="inline-flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums" data-testid="page-id">{p.id}</span>
                      <CopyButton value={String(p.id)} label="ID halaman" />
                    </span>,
                  ],
                ]}
              />
            </Disclosure>
          </PageFields>
          {write && <SaveBar after={<SubmitButton name="intent" value="publish" variant="outline" pendingText="Menerbitkan…">Simpan &amp; terbitkan</SubmitButton>}>Simpan draf</SaveBar>}
        </form>
        <PagePreview title={p.title} body={p.body} template={template} />
      </div>
    </section>
  );
}
