import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { sellerScope } from "@/lib/context";
import { createCollectionAction } from "../actions";
import { CollectionForm } from "../collection-fields";

export const metadata = { title: "Tambah koleksi — Bukalaris" };

export default async function NewCollectionPage({ searchParams }: PageProps<"/seller/collections/new">) {
  const { error } = await searchParams;
  const scope = await sellerScope();
  return (
    <section className="grid max-w-6xl gap-6">
      <PageHeader back={{ href: "/seller/collections", label: "Semua koleksi" }} title="Tambah koleksi" />
      <Notice error={error} />
      <CollectionForm scope={scope} action={createCollectionAction} />
    </section>
  );
}
