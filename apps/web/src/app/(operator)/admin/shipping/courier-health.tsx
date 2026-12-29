import { Code } from "@/components/console-section";
import { StatusBadge } from "@/components/status-badge";
import { angka, tanggal } from "@/lib/format";
import type { shippingAccountHealth } from "@bukalaris/db";

type Account = Awaited<ReturnType<typeof shippingAccountHealth>>["accounts"][number];

export const STATUS_LABEL: Record<string, string> = { pending: "Menunggu pembuatan", active: "Aktif", needs_key: "Perlu pemulihan kunci", disabled: "Dinonaktifkan" };
const STATUS_TONE: Record<string, "success" | "warning" | "destructive" | "secondary"> = { pending: "warning", active: "success", needs_key: "warning", disabled: "destructive" };
const RESULT_LABEL: Record<string, string> = {
  ready: "Siap dipakai",
  EMAIL_ALREADY_REGISTERED: "Email sudah terdaftar di penyedia",
  AUTH_FAILED: "Kunci ditolak penyedia",
  PROVIDER_UNAVAILABLE: "Penyedia tidak bisa dihubungi",
  INVALID_RESPONSE: "Jawaban penyedia tidak terbaca",
};
export const KIND_LABEL: Record<string, string> = { partner_managed: "Akun mitra toko", platform_master: "Akun induk", seller_owned: "Akun milik penjual" };

/** The accounts a store ships on: its own, and the platform ones only for a store from before own accounts. */
export const usedAccounts = (s: { legacy: boolean; accounts: Account[] }) => s.accounts.filter((a) => s.legacy || a.kind === "seller_owned");
export const UNCONNECTED = "Penjual belum menghubungkan akun Mengantar.";

/** An active account that failed its last check or read never says "Aktif". */
export const AccountBadge = ({ account: a }: { account: Account }) => <StatusBadge label={a.failing ? "Perlu perhatian" : (STATUS_LABEL[a.status] ?? a.status)} tone={a.failing ? "warning" : (STATUS_TONE[a.status] ?? "secondary")} />;

const When = ({ at, never }: { at: Date | null | undefined; never: string }) => (at ? <time dateTime={at.toISOString()}>{tanggal(at)}</time> : never);

/** What the last check said and, for the store's own account, its last good read, last error and last webhook. */
export function AccountReads({ account: a }: { account: Account }) {
  return (
    <span className="grid basis-full gap-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
      <span>
        {a.lastResult ? (RESULT_LABEL[a.lastResult] ?? <Code>{a.lastResult}</Code>) : "Belum pernah dicek"}
        {a.registrationAttempts > 0 && ` · gagal ${angka(a.registrationAttempts)} kali`}
        {a.lastCheckedAt && ` · ${tanggal(new Date(a.lastCheckedAt))}`}
      </span>
      {a.kind === "seller_owned" && (
        <>
          <span>Terakhir berhasil dibaca: <When at={a.reads?.lastReadAt} never="belum pernah" /></span>
          {a.reads?.scanError && <span className="text-destructive">Gagal dibaca{a.reads.lastScanAt && <> <When at={a.reads.lastScanAt} never="" /></>}: {a.reads.scanError}</span>}
          <span>Webhook terakhir: <When at={a.reads?.lastWebhookAt} never="belum ada" /></span>
        </>
      )}
    </span>
  );
}
