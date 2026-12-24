import { RecoveryView } from "./views";

export const metadata = { title: "Lupa kata sandi — Bukalaris" };

export default function RecoveryPage() {
  return <RecoveryView recoveryPath="/account/recovery" loginPath="/login" />;
}
