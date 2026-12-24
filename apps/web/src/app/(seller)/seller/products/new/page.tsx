import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { sellerScope } from "@/lib/context";
import { can, gatewayEnabled } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { ProductForm } from "./product-form";

export const metadata = { title: "Tambah produk — Bukalaris" };

export default async function NewProductPage({ searchParams }: PageProps<"/seller/products/new">) {
  const { error } = await searchParams;
  if (!can(await sellerScope(), "catalog.write")) notFound();
  return (
    <section className="grid max-w-3xl gap-6">
      <PageHeader width="form" back={{ href: "/seller/products", label: "Semua produk" }} title="Tambah produk" />
      <Notice error={error} />
      <ProductForm digitalHelp={gatewayEnabled() ? "Produk digital aktif setelah ada pembayaran di muka." : "Produk digital aktif setelah transfer bank siap."} />
    </section>
  );
}
