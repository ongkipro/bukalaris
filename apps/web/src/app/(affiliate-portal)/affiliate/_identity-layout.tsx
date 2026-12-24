import { IdentityFrame } from "@/components/identity-frame";
import type { ReactNode } from "react";

/** How a commission comes about, in the words of the affiliate portal. */
const STEPS = [
  { title: "Daftar sekali", text: "Satu akun untuk semua toko." },
  { title: "Ajukan ke toko", text: "Tunggu persetujuan penjual." },
  { title: "Bagikan tautan atau kode", text: "Pesanannya tercatat di laporan." },
  { title: "Terima komisi dari penjual", text: "Langsung ke rekeningmu, lalu kamu konfirmasi." },
];

/** Frame of the sign-up, e-mail verification and recruiting pages; sign-in and recovery show only their form. */
export default function AffiliateIdentityLayout({ children }: { children: ReactNode }) {
  return <IdentityFrame stepsTitle="Alur program afiliasi" steps={STEPS}>{children}</IdentityFrame>;
}
