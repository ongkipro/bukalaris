import { RecoveryView } from "@/app/(identity)/account/recovery/views";

export const metadata = { title: "Lupa kata sandi — Portal Afiliasi" };

export default function RecoveryPage() {
  return <RecoveryView recoveryPath="/affiliate/recovery" loginPath="/affiliate/login" />;
}
