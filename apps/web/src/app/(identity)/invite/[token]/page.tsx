import { Notice } from "@/components/notice";
import { portalCsrfToken } from "@/lib/auth-csrf";
import { CsrfField } from "@/lib/auth-csrf-form";
import { SubmitButton } from "@/components/submit-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { currentUser } from "@/lib/context";
import { db, previewInvitation } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import { signOut } from "../../login/actions";
import { acceptAsCurrentUser } from "../actions";
import { NewAccountForm } from "./new-account-form";

export const metadata = { title: "Undangan toko — Bukalaris" };

const closed: Record<"invalid" | "accepted" | "revoked" | "expired", string> = {
  invalid: "Tautan undangan tidak dikenal. Periksa kembali tautan dari emailmu.",
  accepted: "Undangan ini sudah dipakai. Jika itu kamu, silakan masuk.",
  // The sender is the store's owner, or Bukalaris for the owner's own invitation; sending it again also closes the earlier link.
  revoked: "Undangan ini sudah dibatalkan atau diganti. Buka tautan di email undangan terbaru, atau minta undangan baru ke pengirimnya.",
  expired: "Undangan ini sudah kedaluwarsa. Minta undangan baru ke pengirimnya.",
};

export default async function InvitePage({ params, searchParams }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const { error } = await searchParams;
  const inv = await previewInvitation(db(), token);
  const user = await currentUser();
  const csrfToken = user ? await portalCsrfToken() : null;
  const roleLabel = inv.status === "pending" && inv.role === "owner" ? "pemilik" : "staf";

  return (
    <>
      <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Undangan toko</h1>
      {inv.status !== "pending" ? (
        <>
          <Notice alert={closed[inv.status]} />
          <Link href="/login" className="inline-flex min-h-6 w-fit items-center rounded-sm py-1 text-sm text-primary underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50">Ke halaman masuk</Link>
        </>
      ) : (
        <>
          <p className="text-sm">
            Kamu diundang menjadi <span className="font-medium">{roleLabel}</span> toko{" "}
            <span className="font-medium">{inv.storeName}</span> untuk alamat <span className="font-medium">{inv.email}</span>.
          </p>
          <Notice error={error} />
          {user ? (
            user.email.toLowerCase() === inv.email ? (
              <form action={acceptAsCurrentUser.bind(null, token)}>
                <CsrfField token={csrfToken} />
                <SubmitButton pendingText="Bergabung…" className="h-auto min-h-11 w-full py-2 whitespace-normal">Gabung ke {inv.storeName}</SubmitButton>
              </form>
            ) : (
              <>
                <Notice alert={`Kamu sedang masuk sebagai ${user.email}. Undangan ini ditujukan ke ${inv.email}; keluar dulu lalu masuk dengan alamat tersebut.`} />
                <form action={signOut}>
                  <CsrfField token={csrfToken} />
                  <input type="hidden" name="next" value={`/invite/${encodeURIComponent(token)}`} />
                  <Button type="submit" className="h-11 w-full" variant="outline">Keluar</Button>
                </form>
              </>
            )
          ) : inv.hasAccount ? (
            <>
              <p className="text-sm text-muted-foreground">Alamat ini sudah punya akun Bukalaris. Masuk untuk menerima undangan.</p>
              <Link href={`/login?next=/invite/${encodeURIComponent(token)}`} className={cn(buttonVariants(), "h-11 w-full")}>Masuk untuk menerima</Link>
            </>
          ) : (
            <NewAccountForm token={token} email={inv.email} />
          )}
        </>
      )}
    </>
  );
}
