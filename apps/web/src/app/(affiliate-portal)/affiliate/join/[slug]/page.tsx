import { Facts } from "@/components/console-section";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { joinPath, membershipStatusLabel, membershipStatusTone, rateLabel, SELLER_PAYS_DISCLOSURE, withNext } from "@/lib/affiliate";
import { affiliateSession, publicAffiliateProgramme } from "@/lib/context";
import { angka } from "@/lib/format";
import { db, listOwnMemberships } from "@bukalaris/db";
import Link from "next/link";
import { notFound } from "next/navigation";

export async function generateMetadata({ params }: PageProps<"/affiliate/join/[slug]">) {
  const programme = await publicAffiliateProgramme((await params).slug);
  return { title: programme ? `Program afiliasi ${programme.name} — Bukalaris` : "Halaman tidak ditemukan — Bukalaris" };
}

/** Behind the link a seller sends to recruit affiliates (AF-13): what the store pays, then sign up, sign in or apply to this store. */
export default async function JoinProgrammePage({ params }: PageProps<"/affiliate/join/[slug]">) {
  const programme = await publicAffiliateProgramme((await params).slug);
  if (!programme) notFound();
  const session = await affiliateSession();
  const affiliate = session?.ctx.ok ? session.ctx.affiliate : null; // a seller's or operator's session is no affiliate account
  const member = affiliate && (await listOwnMemberships(db(), affiliate.id)).find((m) => m.storeId === programme.storeId);
  const here = joinPath(programme.slug);
  const primary = buttonVariants({ className: "h-11 w-full font-semibold" });

  return (
    <>
      <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Program afiliasi {programme.name}</h1>
      <div className="rounded-xl border border-border bg-muted/40 p-4">
        <Facts
          columns={2}
          items={[
            ["Komisi standar", !programme.paysCommission ? "Belum ditentukan" : programme.defaultRateBps === null ? "Berbeda per produk" : `${rateLabel(programme.defaultRateBps)} dari harga barang bersih, setelah diskon`],
            ["Siap dibayar", programme.holdDays === 0 ? "Begitu pesanan diterima" : `${angka(programme.holdDays)} hari setelah pesanan diterima`],
          ]}
        />
      </div>
      <p role="note" data-testid="join-seller-pays-notice" className="text-sm text-muted-foreground">{SELLER_PAYS_DISCLOSURE}</p>
      {!affiliate ? (
        <>
          <Link href={withNext("/affiliate/apply", here)} className={primary}>Daftar akun afiliasi</Link>
          <p className="text-sm text-muted-foreground">
            Sudah punya akun?{" "}
            <Link href={withNext("/affiliate/login", here)} className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-6">
              Masuk di sini
            </Link>
          </p>
        </>
      ) : member && member.status !== "rejected" ? (
        <>
          <p className="flex flex-wrap items-center gap-2">
            Statusmu di toko ini
            <StatusBadge label={membershipStatusLabel[member.status] ?? member.status} tone={membershipStatusTone[member.status] ?? "outline"} data-testid="join-status" />
          </p>
          <Link href={member.status === "active" ? "/affiliate/links" : "/affiliate"} className={primary}>{member.status === "active" ? "Buat tautan promosi" : "Buka portal afiliasi"}</Link>
        </>
      ) : affiliate.status === "active" ? (
        <Link href={`/affiliate?panel=ajukan&toko=${programme.slug}`} className={primary}>Ajukan ke toko ini</Link>
      ) : (
        <Link href="/affiliate" className={primary}>Buka portal afiliasi</Link>
      )}
    </>
  );
}
