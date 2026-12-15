import { Notice } from "@/components/notice";
import { LoginForm } from "./login-form";

export const metadata = { title: "Masuk — Bukalaris" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  // Only internal destinations (no open redirect).
  const target =
    typeof next === "string" && /^\/(seller|admin|account\/security|invite\/[A-Za-z0-9_-]+)(\/[a-z0-9/-]*)?$/.test(next) ? next : "/seller";
  return (
    <>
      <div>
        <h1 className="text-xl font-semibold">Masuk ke Bukalaris</h1>
        <p className="mt-1 text-sm text-muted-foreground">Gunakan email dan kata sandi akun Anda.</p>
      </div>
      <Notice error={error} />
      <LoginForm next={target} />
    </>
  );
}
