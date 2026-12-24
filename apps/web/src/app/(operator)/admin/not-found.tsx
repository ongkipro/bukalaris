import { RouteNotFound } from "@/components/route-not-found";

export const metadata = { title: "Halaman tidak ditemukan" };

export default function NotFound() {
  return (
    <RouteNotFound
      home="/admin"
      lists={[
        ["/admin/stores", "daftar toko"],
        ["/admin/affiliates", "akun afiliator"],
        ["/admin/accounts", "akun pengguna"],
        ["/admin/billing", "langganan"],
        ["/admin/payouts", "pencairan"],
        ["/admin/money", "ringkasan keuangan"],
        ["/admin/money/cod-reconciliation", "rekonsiliasi COD"],
        ["/admin/cases", "daftar kasus"],
        ["/admin/issues", "laporan masalah"],
        ["/admin/logs", "log sistem"],
        ["/admin/audit", "audit"],
        ["/admin/staff", "daftar staf"],
        ["/admin/settings", "pengaturan platform"],
      ]}
    />
  );
}
