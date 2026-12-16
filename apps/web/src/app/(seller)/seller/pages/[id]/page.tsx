import { CsrfField } from "@/lib/auth-csrf-form";
import { storefrontUrl } from "@/lib/storefront";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { sellerScope } from "@/lib/context";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { getPage } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { MarkdownLite } from "@/app/(storefront)/s/[store]/(shop)/_components/markdown-lite";
import { discardPageDraftAction, unpublishPageAction, updatePageAction } from "../actions";
import { PageFields } from "../page-fields";

const SAVED_TEXT: Record<string, string> = {
  published: "Halaman diterbitkan. Toko sekarang menampilkan versi ini.",
  discarded: "Perubahan dibatalkan. Draf kembali ke versi terbit terakhir.",
  unpublished: "Halaman ditarik dari toko. Draf dan versi terbit terakhir tetap tersimpan.",
};

export default async function PageEditor({ params, searchParams }: PageProps<"/seller/pages/[id]">) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const pageId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const p = Number.isSafeInteger(pageId) ? await getPage(scope, pageId) : null;
  if (!p) notFound();
  const url = storefrontUrl(scope.storeSlug, `/pages/${p.slug}`);
  const live = p.status === "published";
  const savedKey = typeof saved === "string" ? saved : undefined;
  const savedText =
    savedKey === "draft"
      ? live
        ? "Draf tersimpan. Judul dan isi halaman live belum berubah sampai Anda menerbitkannya."
        : "Draf tersimpan."
      : ((savedKey && SAVED_TEXT[savedKey]) ?? "Tersimpan.");
  // Every form on this screen carries the version it was rendered from: a save from a stale tab is refused (D-48, as SC-03 in D-44).
  const version = <input type="hidden" name="expectedUpdatedAt" value={p.updatedAt.toISOString()} />;
  return (
    <section className="grid max-w-3xl gap-6">
      <PageHeader
        back={{ href: "/seller/pages", label: "Semua halaman" }}
        title={p.title}
        badge={
          <span className="flex flex-wrap gap-2">
            <StatusBadge label={publishStatusLabel[p.status]} tone={publishStatusTone[p.status]} />
            {live && p.draftAhead && <StatusBadge label="Perubahan belum terbit" tone="warning" data-testid="page-draft-ahead" />}
          </span>
        }
        description={
          <>
            ID halaman <span className="font-mono" data-testid="page-id">{p.id}</span> ·{" "}
            {live ? <a href={url} className="break-words underline underline-offset-4">{url}</a> : <span className="break-words">{url} (draf, belum tampil)</span>}
          </>
        }
      />
      <Notice error={error} saved={saved} savedText={savedText} />
      {/* Keyed on the version: after any change (publish, discard, unpublish, or another tab's save that made this tab stale)
          the fields remount with the server's latest text; an uncontrolled textarea ignores a new defaultValue once edited.
          A stale refusal therefore shows the newer version and the seller redoes the change (as SC-03, D-44). */}
      <form key={p.updatedAt.toISOString()} action={updatePageAction.bind(null, p.id)} className="grid gap-6">
        <CsrfField />
        {version}
        <PageFields d={p} withStatus={false} slugNote={live ? "Halaman ini sedang tampil: slug baru langsung berlaku saat disimpan, alamat lama tidak bisa dibuka lagi." : undefined} />
        <p className="text-sm text-muted-foreground">
          {live
            ? "“Simpan draf” tidak mengubah judul dan isi yang dilihat pembeli. Pembeli melihat perubahan itu setelah Anda menekan “Simpan & terbitkan”."
            : "Halaman ini belum tampil di toko. “Simpan & terbitkan” menampilkannya di navigasi dan footer toko."}
        </p>
        <div className="flex flex-wrap gap-3">
          <SubmitButton name="intent" value="save" variant="outline">Simpan draf</SubmitButton>
          <SubmitButton name="intent" value="publish" pendingText="Menerbitkan…">Simpan &amp; terbitkan</SubmitButton>
        </div>
      </form>
      {(p.draftAhead || live) && (
        <div className="flex flex-wrap gap-3 border-t pt-4">
          {p.draftAhead && (
            <form action={discardPageDraftAction.bind(null, p.id)}>
              <CsrfField />
              {version}
              <ConfirmSubmit variant="outline" message={`Buang perubahan draf "${p.title}" dan kembali ke versi terbit terakhir?`}>Batalkan perubahan</ConfirmSubmit>
            </form>
          )}
          {live && (
            <form action={unpublishPageAction.bind(null, p.id)}>
              <CsrfField />
              {version}
              <ConfirmSubmit variant="destructive" message={`Tarik halaman "${p.publishedTitle ?? p.title}" dari toko? Draf dan versi terbit terakhir tetap tersimpan.`}>Tarik dari toko</ConfirmSubmit>
            </form>
          )}
        </div>
      )}
      {p.body && (
        <section aria-labelledby="preview" className="grid gap-3 rounded-lg border bg-muted/30 p-4">
          <h2 id="preview" className="text-sm font-medium text-muted-foreground">
            {live ? (p.draftAhead ? "Pratinjau draf (belum terbit)" : "Pratinjau (sama dengan versi live)") : "Pratinjau draf"}
          </h2>
          <MarkdownLite body={p.body} className="min-w-0 rounded-md bg-background p-4 [overflow-wrap:anywhere]" />
        </section>
      )}
    </section>
  );
}
