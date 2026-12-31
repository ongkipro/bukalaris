import { RouteNotFound } from "@/components/route-not-found";

export const metadata = { title: "Halaman tidak ditemukan" };

export default function NotFound() {
  return (
    <RouteNotFound
      home="/seller"
      lists={[
        ["/seller/orders", "daftar pesanan"],
        ["/seller/orders/returns", "pembatalan dan retur"],
        ["/seller/products", "daftar produk"],
        ["/seller/collections", "daftar koleksi"],
        ["/seller/customers", "daftar pelanggan"],
        ["/seller/affiliates", "daftar afiliator"],
        ["/seller/promotions", "daftar voucher"],
        ["/seller/landing-pages", "daftar landing page"],
        ["/seller/pages", "daftar halaman"],
        ["/seller/blog", "daftar artikel"],
        ["/seller/finance", "keuangan"],
        ["/seller/billing", "langganan"],
        ["/seller/settings", "pengaturan"],
      ]}
    />
  );
}
