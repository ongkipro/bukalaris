import { Notice } from "@/components/notice";
import { SupportContact } from "@/components/support-contact";
import { signInHome } from "@/lib/context";
import { LoginForm } from "./login-form";

export const metadata = { title: "Masuk — Bukalaris" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error, created } = await searchParams;
  // Only internal destinations (no open redirect).
  const home = await signInHome();
  const target =
    typeof next === "string" && /^\/(seller|admin|account\/security|invite\/[A-Za-z0-9_-]+)(\/[a-z0-9/-]*)?$/.test(next) ? next : home;
  return (
    <>
      <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">Masuk ke Bukalaris</h1>
      <Notice error={error} saved={created} savedText="Akunmu sudah dibuat. Masuk dengan email dan kata sandi yang baru saja kamu buat." />
      <LoginForm next={target} supported={home === "/seller"} />
      {/* A suspended account gets no session, so this is where it finds the contact. For everyone: it says nothing about an account. Not on the staff host. */}
      {home === "/seller" && <SupportContact />}
    </>
  );
}
