import { ResetView } from "@/app/(identity)/account/recovery/views";

export const metadata = { title: "Atur ulang kata sandi — Portal Afiliasi" };

export default async function ResetPage({ searchParams }: PageProps<"/affiliate/recovery/reset">) {
  const { token, error } = await searchParams;
  return <ResetView token={token} error={error} recoveryPath="/affiliate/recovery" loginPath="/affiliate/login" />;
}
