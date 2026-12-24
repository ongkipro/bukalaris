import { Notice } from "@/components/notice";
import Link from "next/link";

export const metadata = { title: "Tautan tidak berlaku — Bukalaris", robots: { index: false, follow: false } };

export default function SupportRecoveryInvalidPage() {
  return (
    <>
      <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Tautan tidak berlaku</h1>
      <Notice alert="Tautan ini sudah dipakai, sudah kedaluwarsa, atau tidak berlaku untuk akun ini. Hubungi tim dukungan untuk tautan baru." />
      <Link href="/login" className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50">Kembali ke halaman masuk</Link>
    </>
  );
}
