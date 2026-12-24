import { RouteNotFound } from "@/components/route-not-found";

export const metadata = { title: "Halaman tidak ditemukan" };

export default function NotFound() {
  return (
    <RouteNotFound
      home="/affiliate"
      lists={[
        ["/affiliate/commissions", "daftar komisi"],
        ["/affiliate/links", "tautan dan kode"],
        ["/affiliate/profile", "profil"],
      ]}
    />
  );
}
