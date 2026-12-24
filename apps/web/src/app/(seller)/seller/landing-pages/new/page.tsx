import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { sellerScope } from "@/lib/context";
import { can, listOrderableProducts } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { NewLandingForm } from "./new-form";

export const metadata = { title: "Buat landing page — Bukalaris" };

export default async function NewLandingPagePage({ searchParams }: PageProps<"/seller/landing-pages/new">) {
  const { error } = await searchParams;
  const scope = await sellerScope();
  if (!can(scope, "catalog.write")) notFound();
  const products = (await listOrderableProducts(scope)).map(({ id, title, status }) => ({ id, title, status }));
  return (
    <section className="grid gap-6">
      <PageHeader width="form" back={{ href: "/seller/landing-pages", label: "Semua landing page" }} title="Buat landing page" />
      <Notice error={error} />
      <NewLandingForm products={products} />
    </section>
  );
}
