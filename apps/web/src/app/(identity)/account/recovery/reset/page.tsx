import { ResetView } from "../views";

export const metadata = { title: "Atur ulang kata sandi — Bukalaris" };

export default async function ResetPage({ searchParams }: PageProps<"/account/recovery/reset">) {
  const { token, error } = await searchParams;
  return <ResetView token={token} error={error} recoveryPath="/account/recovery" loginPath="/login" />;
}
