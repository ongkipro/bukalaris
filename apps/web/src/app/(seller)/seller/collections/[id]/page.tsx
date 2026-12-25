import { Facts } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { publishStatusLabel, publishStatusTone } from "@/lib/status";
import { storefrontUrl } from "@/lib/storefront";
import { getCollection } from "@bukalaris/db";
import { ExternalLinkIcon } from "lucide-react";
import { notFound } from "next/navigation";
import { undoAction } from "../../undo";
import { updateCollectionAction } from "../actions";
import { CollectionForm } from "../collection-fields";

export default async function CollectionPage({ params, searchParams }: PageProps<"/seller/collections/[id]">) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const scope = await sellerScope();
  const collectionId = /^[0-9]{1,15}$/.test(id) ? Number(id) : NaN;
  const c = Number.isSafeInteger(collectionId) ? await getCollection(scope, collectionId) : null;
  if (!c) notFound();
  const url = await storefrontUrl(scope.storeSlug, `/collections/${c.slug}`);
  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader
        back={{ href: "/seller/collections", label: "Semua koleksi" }}
        title={c.title}
        badge={<StatusBadge label={publishStatusLabel[c.status]} tone={publishStatusTone[c.status]} />}
        action={
          c.status === "published" && (
            <a href={url} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline" })}>
              <ExternalLinkIcon data-icon="inline-start" aria-hidden />Lihat di toko
            </a>
          )
        }
      />
      <Notice error={error} saved={saved} savedText={saved === "urung" ? "Perubahan diurungkan." : undefined} undo={undoAction} />
      <CollectionForm
        d={c}
        scope={scope}
        action={updateCollectionAction.bind(null, c.id)}
        aside={
          <Facts
            items={[
              [
                "Alamat di toko",
                <span key="url" className="flex min-w-0 items-center gap-1.5">
                  <span className="min-w-0 break-all">{new URL(url).pathname}</span>
                  <CopyButton value={url} label="alamat koleksi" />
                </span>,
              ],
              [
                "ID koleksi",
                <span key="id" className="inline-flex items-center gap-1.5">
                  <span className="tabular-nums" data-testid="collection-id">{c.id}</span>
                  <CopyButton value={String(c.id)} label="ID koleksi" />
                </span>,
              ],
            ]}
          />
        }
      />
    </section>
  );
}
