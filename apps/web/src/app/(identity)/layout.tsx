import { IdentityFrame } from "@/components/identity-frame";
import type { ReactNode } from "react";

/** What a seller does with an order, in the words of Seller Admin (`seller/orders`). */
const STEPS = [
  { title: "Pesanan masuk", text: "Pesanan baru dari tokomu tampil di Seller Admin." },
  { title: "Konfirmasi", text: "Pesanan COD dicek dulu ke pembeli sebelum diproses." },
  { title: "Proses", text: "Siapkan dan kemas barang yang dipesan." },
  { title: "Kirim dengan resi", text: "Nomor resi tersimpan di pesanan dan terlihat oleh pembeli." },
];

export default function IdentityLayout({ children }: { children: ReactNode }) {
  return <IdentityFrame stepsTitle="Alur pesanan di tokomu" steps={STEPS}>{children}</IdentityFrame>;
}
