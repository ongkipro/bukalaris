import { ConsoleSection } from "@/components/console-section";
import { StatusBadge } from "@/components/status-badge";
import { billingStateTone, lockedLabel, storeBillingLabel } from "@/lib/billing";
import { capabilityLabel } from "@/lib/console-labels";
import { angka, tanggal } from "@/lib/format";
import type { ConsoleStorePanel } from "@bukalaris/db";
import { CheckIcon, CircleIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccountBadge, AccountReads, KIND_LABEL, UNCONNECTED, usedAccounts } from "../../shipping/courier-health";
import { FreePeriod } from "../free-period";
import { StoreVip } from "../store-vip";
import { SETUP_STEP_LABEL } from "../setup-steps";

const link = "inline-flex min-h-6 items-center underline underline-offset-4 max-sm:min-h-11";
const Unread = () => <p className="text-sm font-medium text-destructive">Gagal dibaca. <a href="" className="inline-flex min-h-6 items-center underline underline-offset-4">Coba lagi</a></p>;
const Needs = ({ capability }: { capability: string }) => <p className="text-sm text-muted-foreground">Butuh izin {capabilityLabel(capability)} (<code>{capability}</code>).</p>;
const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="grid gap-2 py-4 first:pt-0 last:pb-0">
    <h3 className="text-sm font-medium">{title}</h3>
    {children}
  </div>
);
/** SA-03 "Kesiapan dan langganan" (C17). A part that failed says so, and a part behind another permission names it; neither ever reads as 0. */
export function StoreReadiness({ storeId, storeName, panel }: { storeId: number; storeName: string; panel: ConsoleStorePanel }) {
  const { subscription, setup, lastOrder, risk, comp, vip, courier } = panel;
  const isVip = subscription.state === "ok" && subscription.data.state === "vip";
  const setupSteps = setup.state === "ok" ? [...setup.data.steps.map((s) => ({ ...s, label: SETUP_STEP_LABEL[s.id] })), { id: "product", label: SETUP_STEP_LABEL.product, done: setup.data.productOnSale, recommended: false }] : [];
  const open = setupSteps.filter((s) => !s.done).length;
  // The first order is not something to set up, so it is a step without being counted as unfinished work.
  const steps = [...setupSteps, ...(lastOrder.state === "ok" ? [{ id: "first_order", label: "Pesanan pertama", done: !!lastOrder.data, recommended: false }] : [])];
  return (
    <ConsoleSection id="kesiapan" title="Kesiapan dan langganan" data-testid="store-readiness">
      <div className="divide-y">
        <Part title="Langganan">
          {subscription.state === "hidden" ? <Needs capability="billing.read" /> : subscription.state === "error" ? <Unread /> : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <StatusBadge label={storeBillingLabel[subscription.data.state]} tone={billingStateTone[subscription.data.state]} />
              <span>{subscription.data.graceEndsAt ? <>{lockedLabel(subscription.data.state)} <time dateTime={subscription.data.graceEndsAt.toISOString()}>{tanggal(subscription.data.graceEndsAt)}</time> (hanya bisa dibaca)</> : !subscription.data.coveredUntil ? "Tanpa batas waktu" : <>Sampai <time dateTime={subscription.data.coveredUntil.toISOString()}>{tanggal(subscription.data.coveredUntil)}</time></>}</span>
              <Link href={`/admin/billing?store=${storeId}#tagihan`} className={link}>Lihat tagihan</Link>
            </div>
          )}
          <div className="grid gap-3 pt-1">
            {vip.state === "error" ? <Unread /> : vip.state === "ok" && <StoreVip storeId={storeId} storeName={storeName} vip={vip.data} />}
            {isVip ? null : comp.state === "error" ? <Unread /> : comp.state === "ok" && <FreePeriod from="store" storeId={storeId} storeName={storeName} comp={comp.data} />}
          </div>
        </Part>
        <Part title={setup.state !== "ok" ? "Persiapan toko" : open ? `Persiapan toko, ${angka(open)} belum selesai` : "Persiapan toko selesai"}>
          {setup.state !== "ok" ? <Unread /> : (
            <ul className="grid gap-1.5 text-sm">
              {steps.map((s) => (
                <li key={s.id} className="flex items-start gap-2" data-testid={`step-${s.id}`}>
                  {s.done ? <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span className={s.done ? "text-muted-foreground" : undefined}>{s.label}<span className="sr-only">: {s.done ? "sudah" : "belum"}</span>{!s.done && s.recommended && <span className="text-muted-foreground"> (disarankan)</span>}</span>
                </li>
              ))}
            </ul>
          )}
        </Part>
        <Part title="Pesanan terakhir">
          {lastOrder.state !== "ok" ? <Unread /> : <p className="text-sm">{lastOrder.data ? <time dateTime={lastOrder.data.createdAt.toISOString()}>{tanggal(lastOrder.data.createdAt)}</time> : "Belum pernah"}</p>}
        </Part>
        {courier.state !== "hidden" && (
          <Part title="Kurir">
            {courier.state === "error" ? <Unread /> : !courier.data || courier.data.state === "unconnected" ? <p className="text-sm text-muted-foreground">{UNCONNECTED}</p> : (
              <ul className="grid gap-3 text-sm" data-testid="store-courier">
                {usedAccounts(courier.data).map((a) => <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{KIND_LABEL[a.kind] ?? a.kind}</span><AccountBadge account={a} /><AccountReads account={a} /></li>)}
              </ul>
            )}
          </Part>
        )}
        <Part title="Tanda risiko">
          {risk.state !== "ok" ? <Unread /> : risk.data.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada.</p> : (
            <ul className="grid gap-1 text-sm">
              {risk.data.map((f) => (
                <li key={f.key} className="flex items-start justify-between gap-3">
                  <Link href={`/admin/risk?q=${encodeURIComponent(storeName)}`} className={link}>{f.rule}</Link>
                  <span className="tabular-nums text-muted-foreground">{angka(f.count)}</span>
                </li>
              ))}
            </ul>
          )}
        </Part>
      </div>
    </ConsoleSection>
  );
}
