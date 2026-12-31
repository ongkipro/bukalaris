import { ConsoleSection } from "@/components/console-section";
import { StatusBadge } from "@/components/status-badge";
import type { SetupChecklist, SetupLock, SetupStepId } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

// T-117 (SC-01): the owner-only "Persiapan toko" card. Steps and unlocks come from `sellerSetupChecklist` — it never carries a
// key, a hint or a secret, so this card only links to the screens that own the forms.

const TITLE: Record<SetupStepId, string> = {
  terms: "Setujui syarat penjual",
  mengantar_account: "Hubungkan akun Mengantar khusus toko ini",
  pickup: "Isi alamat jemput",
  couriers: "Nyalakan kurir dan COD",
  webhook: "Aktifkan pembaruan status paket Mengantar",
  autolaris: "Hubungkan akun AutoLaris",
  bank_account: "Isi rekening bank",
};
const WEBHOOK_NOTE = "Tanpa pembaruan otomatis, status paket telat diperbarui.";
/** What a seller needs to know about a step that is still open. */
const NOTE: Partial<Record<SetupStepId, string>> = {
  couriers: "Nyalakan Terima COD dan COD di kurirnya.",
  webhook: WEBHOOK_NOTE,
  autolaris: "Boleh nanti kalau sudah pakai COD atau transfer bank.",
  bank_account: "Boleh nanti kalau pakai COD.",
};
const LOCK_LABEL: Record<SetupLock, string> = {
  keys: "memasukkan kunci akun dan rekening bank",
  physical: "produk fisik",
  cod: "COD",
  qrisVa: "QRIS/VA",
  bankTransfer: "transfer bank",
  digital: "produk digital",
};
const CAN_LABEL = { physical: "produk fisik", digital: "produk digital", cod: "COD", qrisVa: "QRIS/VA", bankTransfer: "transfer bank" } as const;
const TEXT_LINK = "inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4 max-sm:min-h-11";

export function SetupChecklistCard({ checklist }: { checklist: SetupChecklist }) {
  const webhookStep = checklist.steps.find((s) => s.id === "webhook")!;
  if (checklist.complete) {
    // Everything required is done; the steps leave, but a store with nothing on sale and an open webhook still deserve one line each.
    if (webhookStep.done && checklist.productOnSale) return null;
    return (
      <ConsoleSection
        id="setup-heading"
        title="Siapkan toko"
        empty={
          <span className="flex flex-wrap gap-x-6 gap-y-1">
            {!checklist.productOnSale && <span data-testid="setup-product-note">Toko sudah siap, tinggal pasang produk. <Link href="/seller/products" className={TEXT_LINK}>Buka Produk</Link></span>}
            {!webhookStep.done && <span data-testid="setup-webhook-note">{WEBHOOK_NOTE} <Link href={webhookStep.href} className={TEXT_LINK}>Aktifkan pembaruan</Link></span>}
          </span>
        }
      />
    );
  }
  // D-79: a deployment without a payment gateway has no AutoLaris step, and then nothing here speaks of QRIS or virtual accounts.
  const gateway = checklist.steps.some((s) => s.id === "autolaris");
  const unlocked = (Object.keys(CAN_LABEL) as (keyof typeof CAN_LABEL)[]).filter((k) => checklist.can[k] && (k !== "qrisVa" || gateway)).map((k) => CAN_LABEL[k]);
  const required = checklist.steps.filter((s) => !s.recommended);
  const doneCount = required.filter((s) => s.done).length;
  const next = checklist.steps.find((s) => !s.done && !s.recommended)?.id;
  return (
    <ConsoleSection id="setup-checklist-heading" title="Siapkan toko" className="text-sm" data-testid="setup-checklist">
        <div className="flex items-center gap-3">
          <progress max={required.length} value={doneCount} aria-label="Langkah wajib selesai" className="h-2 w-40 appearance-none overflow-hidden rounded-full bg-border [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:bg-primary" />
          <span className="text-xs text-muted-foreground tabular-nums">{doneCount} dari {required.length} langkah wajib beres</span>
        </div>
      {checklist.legacyPlatformModel && (
        <p role="note" className="rounded-lg bg-warning-soft px-4 py-3 text-sm" data-testid="setup-legacy-warning">
          Begitu kamu simpan akun atau rekening sendiri, toko pindah ke sana dan tidak bisa balik. Produk fisik berhenti dijual sampai akun
          Mengantar toko siap.
        </p>
      )}
      {/* Only the next step stands open; the others answer with their status and open on a click. */}
      <ol className="-mx-2 grid">
        {checklist.steps.map((s, i) => (
          <li key={s.id} data-testid={`setup-step-${s.id}`}>
            <details open={s.id === next}>
              <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-2 py-2 hover:bg-muted [&::-webkit-details-marker]:hidden">
                <span className={cn("min-w-0 font-medium", s.done && "text-muted-foreground")}><span className="text-muted-foreground tabular-nums">{i + 1}.</span> {TITLE[s.id]}</span>
                <StatusBadge
                  label={s.done ? "Selesai" : s.recommended ? "Disarankan" : "Belum"}
                  tone={s.done ? "success" : s.recommended ? "warning" : "secondary"}
                  data-testid={`setup-step-${s.id}-status`}
                />
              </summary>
              <div className="grid justify-items-start gap-2 px-2 pt-1 pb-4 text-muted-foreground">
                {!s.done && NOTE[s.id] && <p>{NOTE[s.id]}</p>}
                {s.blocks.length > 0 && (
                  <p className="text-xs" data-testid={`setup-step-${s.id}-locks`}>
                    Yang masih terkunci: {s.blocks.map((b) => LOCK_LABEL[b]).join(", ")}.
                  </p>
                )}
                <Link href={s.href} aria-label={`Buka pengaturan: ${TITLE[s.id]}`} className={s.id === next ? buttonVariants({ size: "sm" }) : TEXT_LINK} data-testid={`setup-step-${s.id}-link`}>
                  Buka pengaturan
                </Link>
              </div>
            </details>
          </li>
        ))}
      </ol>
      <div className="grid gap-1 text-muted-foreground">
        <p data-testid="setup-unlocked">{unlocked.length > 0 ? `Bisa diaktifkan sekarang: ${unlocked.join(", ")}.` : "Belum ada yang bisa diaktifkan."}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="setup-also">
          Bisa disiapkan kapan saja:
          <Link href="/seller/settings" className={TEXT_LINK}>
            Profil toko
          </Link>
          {!checklist.productOnSale && (
            <Link href="/seller/products/new" className={TEXT_LINK}>
              Produk pertama
            </Link>
          )}
        </p>
      </div>
    </ConsoleSection>
  );
}
